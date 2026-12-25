import type { Move } from "../model/change.js";
import type { DesignTokens } from "../model/design-tokens.js";
import type { Group } from "../model/group.js";
import type { Permutation } from "../model/permutation.js";
import type { Token } from "../model/token.js";
import { tokenPath } from "../path.js";
import { findPermutation } from "./permutation.js";

export type Pair<T> =
    | { before: T; after: T }
    | { before: T; after: undefined }
    | { before: undefined; after: T };

export type TokenOrGroupPair = Pair<Token> | Pair<Group>;

interface PairInPermutations {
    pair: TokenOrGroupPair;
    permutations: Permutation[];
}

export function findDifferentPairs(
    before: DesignTokens,
    after: DesignTokens,
    moves: Move[],
): PairInPermutations[] {
    const pairsByTokenOrGroup = new Map<Token | Group, PairInPermutations[]>();
    const addPairs = (pairs: readonly TokenOrGroupPair[], permutation: Permutation) => {
        for (const pair of pairs) {
            if (pair.before === pair.after) continue;
            const tokenOrGroup = (pair.after ?? pair.before) as Token | Group;
            const earlierPairs = pairsByTokenOrGroup.get(tokenOrGroup);
            const samePair = earlierPairs?.find((each) => each.pair.before === pair.before);
            if (samePair) samePair.permutations.push(permutation);
            else if (earlierPairs) earlierPairs.push({ pair, permutations: [permutation] });
            else pairsByTokenOrGroup.set(tokenOrGroup, [{ pair, permutations: [permutation] }]);
        }
    };
    for (const now of after.permutations) {
        const was = findPermutation(before, now.input);
        if ("reason" in was) continue;
        addPairs(pairByPath(was.groups, now.groups, moves), now);
        addPairs(pairByPath(was.tokens, now.tokens, moves), now);
    }
    return [...pairsByTokenOrGroup.values()].flat();
}

export function isGroupPair(pair: TokenOrGroupPair): pair is Pair<Group> {
    return (pair.after ?? pair.before)?.kind === "group";
}

export function pairByPath<T extends Token | Group>(
    earlier: readonly T[],
    later: readonly T[],
    moves: Move[],
): Pair<T>[] {
    const byPath = new Map<string, T>();
    for (const each of earlier) {
        const path = tokenPath.applyMoves(each.path, moves);
        if (path !== each.path || !byPath.has(path)) byPath.set(path, each);
    }
    const unmatched = new Set(earlier);
    const pairs = later.map((after): Pair<T> => {
        const before = byPath.get(after.path);
        if (!before) return { before: undefined, after };
        unmatched.delete(before);
        return { before, after };
    });
    return [...pairs, ...[...unmatched].map((before) => ({ before, after: undefined }))];
}
