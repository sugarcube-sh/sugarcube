import type { ResolverModifier } from "../model/resolver.js";
import type { Token } from "../model/token.js";
import { findByName } from "../read/resolver/input.js";
import { getOrCompute } from "./get-or-compute.js";
import { type BlockEntry, isOnTopOfDefaults, isSureToApply } from "./on-page.js";
import type { CSSDeclaration } from "./writer.js";

interface Neighbors {
    readonly entriesByNameAndValue: ReadonlyMap<string, ReadonlyMap<string, readonly BlockEntry[]>>;
    readonly modifiersByPath: ReadonlyMap<string, ReadonlySet<ResolverModifier>>;
}

export function createRestateLookup(
    entries: readonly BlockEntry[],
    getDefaults: () => readonly CSSDeclaration[],
): (entry: BlockEntry) => (line: CSSDeclaration) => boolean {
    const neighborsByFile = new Map<string | undefined, Neighbors>();
    let neighborsInEveryFile: Neighbors | undefined;
    const getNeighbors = ({ given }: BlockEntry) => {
        if (isOnTopOfDefaults(given)) {
            return (neighborsInEveryFile ??= indexNeighbors(entries, getDefaults()));
        }
        return getOrCompute(neighborsByFile, given.file, () =>
            indexNeighbors(entries.filter((each) => each.given.file === given.file)),
        );
    };

    return (entry) => {
        const { entriesByNameAndValue, modifiersByPath } = getNeighbors(entry);
        const isDecided = createDecidedCheck(entry, modifiersByPath);
        const sureToApply = new Set(entries.filter((each) => isSureToApply(each, entry)));
        const mayBeChanged = ({ name, value }: CSSDeclaration) => {
            for (const [otherValue, withValue] of entriesByNameAndValue.get(name) ?? []) {
                if (otherValue === value) continue;
                if (withValue.some((each) => !sureToApply.has(each))) return true;
            }
            return false;
        };
        return (line) => isDecided(line.token) && mayBeChanged(line);
    };
}

function indexNeighbors(
    entries: readonly BlockEntry[],
    defaults: readonly CSSDeclaration[] = [],
): Neighbors {
    return {
        entriesByNameAndValue: groupByNameAndValue(entries),
        modifiersByPath: findModifiersByPath([
            ...entries.map(({ declarations }) => declarations),
            defaults,
        ]),
    };
}

function groupByNameAndValue(entries: readonly BlockEntry[]): Neighbors["entriesByNameAndValue"] {
    const entriesByNameAndValue = new Map<string, Map<string, BlockEntry[]>>();
    for (const entry of entries) {
        for (const { name, value } of entry.inGroup) {
            const byValue = entriesByNameAndValue.get(name);
            const withValue = byValue?.get(value);
            if (withValue) withValue.push(entry);
            else if (byValue) byValue.set(value, [entry]);
            else entriesByNameAndValue.set(name, new Map([[value, [entry]]]));
        }
    }
    return entriesByNameAndValue;
}

function findModifiersByPath(
    permutations: Iterable<readonly CSSDeclaration[]>,
): Neighbors["modifiersByPath"] {
    const modifiersByPath = new Map<string, Set<ResolverModifier>>();
    for (const declarations of new Set(permutations)) {
        for (const { token } of declarations) {
            for (const { source } of token.definitions) {
                if (!source.modifier) continue;
                const modifiers = modifiersByPath.get(token.path);
                if (modifiers) modifiers.add(source.modifier);
                else modifiersByPath.set(token.path, new Set([source.modifier]));
            }
        }
    }
    return modifiersByPath;
}

function createDecidedCheck(
    { given, permutation: { contexts } }: BlockEntry,
    modifiersByPath: Neighbors["modifiersByPath"],
): (token: Token) => boolean {
    const names = Object.keys(given.input);
    const named = contexts.filter(
        ({ modifier }) => findByName(names, modifier.name, (each) => each) !== undefined,
    );
    if (named.length === contexts.length) return () => true;

    const namedModifiers = new Set(named.map(({ modifier }) => modifier));
    const isSetByNamed = ({ definitions }: Token) =>
        definitions.some(({ source }) =>
            source.contexts?.some((from) =>
                named.some(
                    ({ modifier, name }) => from.modifier === modifier && from.name === name,
                ),
            ),
        );
    return (token) => {
        if (isSetByNamed(token)) return true;
        const modifiers = modifiersByPath.get(token.path);
        if (!modifiers) return false;
        for (const modifier of modifiers) if (!namedModifiers.has(modifier)) return false;
        return true;
    };
}
