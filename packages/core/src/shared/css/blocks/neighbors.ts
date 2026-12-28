import type { DesignTokens, Permutation, Token } from "@sugarcube-sh/dtcg";
import { getOrCompute } from "../../get-or-compute.js";
import {
    type BlockEntry,
    type Page,
    isInGroup,
    isOnTopOfDefaults,
    isSureToApply,
} from "./on-page.js";

export interface Neighbors {
    readonly permutations: readonly Permutation[];
    readonly compare: (token: Token) => boolean;
}

export function createNeighborLookup(
    tokens: DesignTokens,
    entries: readonly BlockEntry[],
    getDefaults: () => Page,
): (entry: BlockEntry) => readonly Neighbors[] {
    return (entry) => {
        const onTop = isOnTopOfDefaults(entry.given);
        const nearby = onTop
            ? entries
            : entries.filter(({ given }) => given.file === entry.given.file);
        const nearbyPermutations = nearby.map(({ permutation }) => permutation);
        const isDecided = createDecidedCheck(
            tokens,
            entry,
            onTop ? [...nearbyPermutations, getDefaults().permutation] : nearbyPermutations,
        );
        const mayUndo = nearby.filter((each) => !isSureToApply(each, entry));
        return groupByGroup(mayUndo).map(({ group, permutations }) => ({
            permutations,
            compare: ({ path }) =>
                (group === undefined || isInGroup(path, group)) && isDecided(path),
        }));
    };
}

function groupByGroup(entries: readonly BlockEntry[]) {
    const found = new Map<
        string,
        { group: string | readonly string[] | undefined; permutations: Permutation[] }
    >();
    for (const { given, permutation } of entries) {
        const { group } = given;
        getOrCompute(found, JSON.stringify(group ?? null), () => ({
            group,
            permutations: [],
        })).permutations.push(permutation);
    }
    return [...found.values()];
}

function createDecidedCheck(
    tokens: DesignTokens,
    { given, permutation }: BlockEntry,
    nearby: readonly Permutation[],
): (path: string) => boolean {
    const names = new Set(Object.keys(given.input).map((name) => name.toLowerCase()));
    const own = permutation.contexts.filter(({ modifier }) =>
        names.has(modifier.name.toLowerCase()),
    );
    if (own.length === permutation.contexts.length) return () => true;

    const ownContexts = new Set(own);
    const ownModifiers = new Set(own.map(({ modifier }) => modifier));
    const nearbyContexts = new Set(nearby.flatMap(({ contexts }) => contexts));
    return (path) => {
        const writing = tokens
            .getContextsWriting(path)
            .filter((context) => nearbyContexts.has(context));
        if (writing.some((context) => ownContexts.has(context))) return true;
        return writing.length > 0 && writing.every(({ modifier }) => ownModifiers.has(modifier));
    };
}
