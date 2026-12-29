import { type Permutation, tokenPath } from "@sugarcube-sh/dtcg";
import type { CSSBlockInput } from "./blocks.js";
import { canStack } from "./can-stack.js";

export interface Page {
    readonly permutation: Permutation;
    readonly paths: ReadonlySet<string>;
}

export interface BlockEntry extends Page {
    readonly given: CSSBlockInput;
}

export function createPageLookup(
    entries: readonly BlockEntry[],
    getDefaults: () => Page,
): (entry: BlockEntry) => readonly Page[] {
    const defaultBlocks = findDefaultBlocks(entries);
    return (entry) => {
        const earlier = entries
            .slice(0, entries.indexOf(entry))
            .filter((each) => isSureToApply(each, entry));
        if (!isOnTopOfDefaults(entry.given)) return findLatest(earlier);

        const changes = findLatest(earlier.filter(({ permutation }) => !permutation.isDefault));
        const defaults = getDefaults();
        if (!entry.permutation.isDefault) return [defaults, ...changes];

        const position = defaultBlocks.indexOf(entry);
        const written = position === -1 ? defaultBlocks : defaultBlocks.slice(0, position);
        const paths = new Set(written.flatMap((each) => Array.from(each.paths)));
        const onlyWritten = ({ permutation, paths: changed }: Page): Page => ({
            permutation,
            paths: new Set([...changed].filter((path) => paths.has(path))),
        });
        return [{ permutation: defaults.permutation, paths }, ...changes.map(onlyWritten)];
    };
}

export function isOnTopOfDefaults({ input, redeclare }: CSSBlockInput): boolean {
    return (redeclare === "none" || redeclare === "dependents") && !isEmpty(input);
}

export function isSureToApply({ given: one }: BlockEntry, { given: other }: BlockEntry): boolean {
    const standsAlone = typeof other.redeclare === "string" && !isOnTopOfDefaults(other);
    return !standsAlone && one.file === other.file && covers(one, other);
}

export function isInGroup(path: string, group: string | readonly string[]): boolean {
    return [group].flat().some((each) => tokenPath.relative(each, path) !== undefined);
}

function findDefaultBlocks(entries: readonly BlockEntry[]): readonly BlockEntry[] {
    const withoutInput = entries.filter(({ given }) => isEmpty(given.input));
    if (withoutInput.length > 0) return withoutInput;
    const written = new Set<string>();
    return entries.filter(({ permutation, paths }) => {
        if (!permutation.isDefault) return false;
        const before = written.size;
        for (const path of paths) written.add(path);
        return written.size > before;
    });
}

function findLatest(entries: readonly BlockEntry[]): readonly Page[] {
    if (entries.length < 2) return entries;
    const found = new Set<string>();
    return entries.toReversed().flatMap(({ permutation, paths }) => {
        const latest =
            found.size === 0 ? paths : new Set([...paths].filter((each) => !found.has(each)));
        if (latest.size === 0) return [];
        for (const path of latest) found.add(path);
        return [{ permutation, paths: latest }];
    });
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
