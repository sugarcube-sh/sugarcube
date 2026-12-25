import type { Change, GroupProperty, Move, TokenProperty } from "../model/change.js";
import type { LocalGroup, LocalProperties } from "../model/definition.js";
import type { DesignTokens } from "../model/design-tokens.js";
import type { Group } from "../model/group.js";
import type { Permutation } from "../model/permutation.js";
import { type Permutations, makePermutations } from "../model/permutations.js";
import type { Token } from "../model/token.js";
import { tokenPath } from "../path.js";
import { isJsonObject } from "../values/json.js";
import {
    applyMovesToReference,
    applyMovesToWrittenValue,
    isReference,
} from "../values/references.js";
import { isEqualJson, hasEquivalentValue } from "../values/same-value.js";
import { DefinitionChanges } from "./definition-changes.js";
import { type Pair, findDifferentPairs, isGroupPair } from "./pairs.js";

export type ChangeEntry = Change extends infer C
    ? C extends Change
        ? Omit<C, "permutations">
        : never
    : never;

export function findChanges(before: DesignTokens, after: DesignTokens, moves: Move[]): Change[] {
    const changes = new Changes();
    const definitionChanges = new DefinitionChanges(before, after, moves);
    for (const { pair, permutations } of findDifferentPairs(before, after, moves)) {
        const change = isGroupPair(pair) ? diffGroup(pair, moves) : diffToken(pair, moves);
        if (change) changes.add({ change }, permutations);
        for (const found of definitionChanges.find(pair, change)) changes.add(found, permutations);
    }
    return changes.list(after.permutations);
}

function diffGroup({ before, after }: Pair<Group>, moves: Move[]): ChangeEntry | undefined {
    const extendedFrom = (after ?? before)?.extendedFrom;
    const flags = extendedFrom ? { extendedFrom } : {};
    if (!before)
        return { kind: "group-added", path: after.path, after: after.local ?? {}, ...flags };
    if (!after) {
        return { kind: "group-removed", path: before.path, before: before.local ?? {}, ...flags };
    }
    const properties = groupDifferences(before, after, moves);
    const { path } = after;
    const snapshots = { before: before.local ?? {}, after: after.local ?? {}, ...flags };
    if (before.path !== path) {
        return { kind: "group-renamed", from: before.path, path, properties, ...snapshots };
    }
    if (properties.length === 0) return undefined;
    return { kind: "group-changed", path, properties, ...snapshots };
}

function diffToken({ before, after }: Pair<Token>, moves: Move[]): ChangeEntry | undefined {
    const { generatedFrom, extendedFrom } = after ?? before ?? {};
    const flags = {
        ...(generatedFrom && { generatedFrom }),
        ...(extendedFrom && { extendedFrom }),
    };
    if (!before)
        return { kind: "added", path: after.path, after: after.winningDefinition.local, ...flags };
    if (!after)
        return {
            kind: "removed",
            path: before.path,
            before: before.winningDefinition.local,
            ...flags,
        };
    const properties = tokenDifferences(before, after, moves);
    const { path } = after;
    const snapshots = {
        before: before.winningDefinition.local,
        after: after.winningDefinition.local,
        ...flags,
    };
    if (before.path !== path) {
        return { kind: "renamed", from: before.path, path, properties, ...snapshots };
    }
    if (properties.length === 0) return undefined;
    return { kind: "changed", path, properties, ...snapshots };
}

function tokenDifferences(before: Token, after: Token, moves: Move[]): TokenProperty[] {
    const same: Record<TokenProperty, boolean> = {
        value: isSameValue(before, after, moves),
        type: getDeclaredType(before) === getDeclaredType(after),
        description: before.description === after.description,
        deprecated: getDeclaredDeprecation(before) === getDeclaredDeprecation(after),
        extensions: isEqualJson(before.extensions, after.extensions),
    };
    return getChangedKeys(same);
}

function groupDifferences(before: Group, after: Group, moves: Move[]): GroupProperty[] {
    const earlier: LocalGroup = before.local ?? {};
    const later: LocalGroup = after.local ?? {};
    const extended = earlier.extends;
    return getChangedKeys({
        ...compareLocalProperties(earlier, later),
        extends:
            (extended === undefined ? undefined : tokenPath.applyMoves(extended, moves)) ===
            later.extends,
    });
}

function compareLocalProperties(
    before: LocalProperties,
    after: LocalProperties,
): Record<Exclude<GroupProperty, "extends">, boolean> {
    return {
        type: before.type === after.type,
        description: before.description === after.description,
        deprecated: before.deprecated === after.deprecated,
        extensions: isEqualJson(before.extensions, after.extensions),
    };
}

function getChangedKeys<P extends string>(same: Record<P, boolean>): P[] {
    return (Object.keys(same) as P[]).filter((property) => !same[property]);
}

function getDeclaredType(token: Token): string | undefined {
    return token.generatedFrom ? token.type : token.winningDefinition.local.type;
}

function getDeclaredDeprecation(token: Token): LocalProperties["deprecated"] {
    return token.generatedFrom ? token.deprecated : token.winningDefinition.local.deprecated;
}

export interface FoundChange {
    change: ChangeEntry;
    alreadyShown?: boolean;
}

class Changes {
    readonly #entries: (FoundChange & { permutations: Permutation[] })[] = [];
    readonly #byKey = new Map<string, (FoundChange & { permutations: Permutation[] })[]>();

    add({ change, alreadyShown }: FoundChange, permutations: readonly Permutation[]): void {
        const key = `${change.kind} ${change.path ?? ""} ${"from" in change ? change.from : ""}`;
        const earlier = this.#byKey.get(key) ?? [];
        const same = earlier.find((each) => isEqualJson(each.change, change));
        if (same) {
            same.permutations.push(...permutations);
            same.alreadyShown ||= alreadyShown;
            return;
        }
        const entry = { change, alreadyShown, permutations: [...permutations] };
        earlier.push(entry);
        this.#byKey.set(key, earlier);
        this.#entries.push(entry);
    }

    list(all: Permutations): Change[] {
        return this.#entries
            .filter(({ alreadyShown }) => !alreadyShown)
            .map(
                ({ change, permutations }) =>
                    Object.assign(change, {
                        permutations: makePermutations(permutations, all),
                    }) as Change,
            );
    }
}

function isSameValue(before: Token, after: Token, moves: Move[]): boolean {
    if (before.parsedValue === undefined || after.parsedValue === undefined) {
        return (
            before.parsedValue === after.parsedValue &&
            isEqualJson(getWrittenValue(before, moves), after.winningDefinition.local.value)
        );
    }
    return hasEquivalentValue(applyMovesToValue(before.parsedValue, moves), after.parsedValue);
}

function getWrittenValue(token: Token, moves: Move[]): unknown {
    const { value } = token.winningDefinition.local;
    return value === undefined ? undefined : applyMovesToWrittenValue(value, moves);
}

function applyMovesToValue(value: unknown, moves: Move[]): unknown {
    if (isReference(value)) return applyMovesToReference(value, moves);
    if (Array.isArray(value)) return value.map((each) => applyMovesToValue(each, moves));
    if (isJsonObject(value)) {
        return Object.fromEntries(
            Object.entries(value).map(([key, each]) => [key, applyMovesToValue(each, moves)]),
        );
    }
    return value;
}
