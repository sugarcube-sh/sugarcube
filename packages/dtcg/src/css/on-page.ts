import type { Permutation } from "../model/permutation.js";
import { tokenPath } from "../path.js";
import type { CSSBlockInput } from "./blocks.js";
import { canStack } from "./can-stack.js";
import { getOrCompute } from "./get-or-compute.js";
import type { CSSDeclaration } from "./writer.js";

export interface BlockEntry {
    readonly given: CSSBlockInput;
    readonly permutation: Permutation;
    readonly declarations: readonly CSSDeclaration[];
    readonly inGroup: readonly CSSDeclaration[];
}

export interface LineOnPage {
    readonly line: CSSDeclaration;
    readonly declarations: readonly CSSDeclaration[];
}

export interface PageBefore {
    readonly blocks: readonly BlockEntry[];
    getLines(name: string): readonly LineOnPage[];
}

export function createPageLookup(
    entries: readonly BlockEntry[],
    getDefaults: () => readonly CSSDeclaration[],
): (entry: BlockEntry) => PageBefore {
    const defaultBlocks = findDefaultBlocks(entries);
    return (entry) => {
        const earlier = entries
            .slice(0, entries.indexOf(entry))
            .filter((each) => isSureToApply(each, entry));
        if (!isOnTopOfDefaults(entry.given)) {
            return { blocks: earlier, getLines: createLatestLookup(earlier) };
        }

        const { isDefault } = entry.permutation;
        const position = defaultBlocks.indexOf(entry);
        const withDefaults = position === -1 ? defaultBlocks : defaultBlocks.slice(0, position);
        const declarations = getDefaults();
        const defaults = indexByName(
            isDefault ? withDefaults.flatMap(({ inGroup }) => inGroup) : declarations,
        );
        const changes = earlier.filter(({ permutation }) => !permutation.isDefault);
        const getLatestChange = createLatestLookup(changes);
        const onPage = new Set([...withDefaults, ...changes]);
        return {
            blocks: entries.filter((each) => onPage.has(each)),
            getLines: (name) => {
                const line = defaults.get(name);
                return line ? [{ line, declarations }, ...getLatestChange(name)] : [];
            },
        };
    };
}

export function isOnTopOfDefaults({ input, redeclare }: CSSBlockInput): boolean {
    return (redeclare === "none" || redeclare === "dependents") && !isEmpty(input);
}

export function isSureToApply({ given: one }: BlockEntry, { given: other }: BlockEntry): boolean {
    const standsAlone = typeof other.redeclare === "string" && !isOnTopOfDefaults(other);
    return !standsAlone && one.file === other.file && covers(one, other);
}

export function getLinesInGroup(
    declarations: readonly CSSDeclaration[],
    { group }: CSSBlockInput,
): readonly CSSDeclaration[] {
    if (group === undefined) return declarations;
    const groups = [group].flat();
    return declarations.filter(({ token }) =>
        groups.some((each) => tokenPath.relative(each, token.path) !== undefined),
    );
}

const linesByName = new WeakMap<readonly CSSDeclaration[], ReadonlyMap<string, CSSDeclaration>>();

export function indexByName(lines: readonly CSSDeclaration[]): ReadonlyMap<string, CSSDeclaration> {
    return getOrCompute(linesByName, lines, () => new Map(lines.map((line) => [line.name, line])));
}

function findDefaultBlocks(entries: readonly BlockEntry[]): readonly BlockEntry[] {
    const withoutInput = entries.filter(({ given }) => isEmpty(given.input));
    if (withoutInput.length > 0) return withoutInput;
    const written = new Set<string>();
    return entries.filter(({ permutation, inGroup }) => {
        if (!permutation.isDefault) return false;
        const before = written.size;
        for (const { name } of inGroup) written.add(name);
        return written.size > before;
    });
}

function createLatestLookup(entries: readonly BlockEntry[]): PageBefore["getLines"] {
    const latestFirst = entries
        .toReversed()
        .map(({ inGroup, declarations }) => ({ byName: indexByName(inGroup), declarations }));
    return (name) => {
        for (const { byName, declarations } of latestFirst) {
            const line = byName.get(name);
            if (line) return [{ line, declarations }];
        }
        return [];
    };
}

function covers(one: CSSBlockInput, other: CSSBlockInput): boolean {
    const selectors = [one.selector].flat();
    const reachesEveryElement =
        selectors.includes(":root") ||
        selectors.includes("html") ||
        [other.selector].flat().every((each) => selectors.includes(each));
    return reachesEveryElement && coversAtRules(one.atRules ?? [], other.atRules ?? []);
}

function coversAtRules(one: readonly string[], other: readonly string[]): boolean {
    if (one.length === 0) return true;
    if (one.length === other.length && one.every((each, index) => each === other[index])) {
        return true;
    }
    return one.length === 1 && other.length === 1 && canStack(one[0], other[0]);
}

function isEmpty(input: CSSBlockInput["input"]): boolean {
    return Object.keys(input).length === 0;
}
