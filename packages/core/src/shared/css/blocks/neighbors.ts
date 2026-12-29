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
    getPaths: (permutation: Permutation) => ReadonlySet<string>,
): (entry: BlockEntry) => readonly Neighbors[] {
    const completeByPermutation = new Map<Permutation, Map<Permutation, boolean>>();
    const writesEveryPath = (other: Permutation, permutation: Permutation) => {
        const complete = getOrCompute(completeByPermutation, permutation, () => new Map());
        return getOrCompute(complete, other, () => {
            if (other === permutation) return true;
            const otherPaths = getPaths(other);
            for (const path of getPaths(permutation)) {
                if (!otherPaths.has(path)) return false;
            }
            return true;
        });
    };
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
        const isComplete = (each: BlockEntry) =>
            writesEveryPath(each.permutation, entry.permutation);
        return groupNeighbors(mayUndo, isComplete).map(({ group, permutations, paths }) => ({
            permutations: [...permutations],
            compare: ({ path }) =>
                (paths ? paths.has(path) : group === undefined || isInGroup(path, group)) &&
                isDecided(path),
        }));
    };
}

interface NeighborGroup {
    readonly group: string | readonly string[] | undefined;
    readonly permutations: Set<Permutation>;
    readonly paths?: ReadonlySet<string>;
}

function groupNeighbors(
    neighbors: readonly BlockEntry[],
    isComplete: (entry: BlockEntry) => boolean,
): NeighborGroup[] {
    const complete = new Map<string, NeighborGroup>();
    const incomplete = new Map<ReadonlySet<string>, NeighborGroup>();
    for (const each of neighbors) {
        const { given, permutation, paths } = each;
        const { group } = given;
        if (!isComplete(each)) {
            incomplete.set(paths, { group, permutations: new Set([permutation]), paths });
            continue;
        }
        getOrCompute(complete, JSON.stringify(group ?? null), () => ({
            group,
            permutations: new Set<Permutation>(),
        })).permutations.add(permutation);
    }
    return [...complete.values(), ...incomplete.values()];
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
            .getDefiningContexts(path)
            .filter((context) => nearbyContexts.has(context));
        if (writing.some((context) => ownContexts.has(context))) return true;
        return writing.length > 0 && writing.every(({ modifier }) => ownModifiers.has(modifier));
    };
}
