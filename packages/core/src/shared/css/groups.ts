import type { Permutation, Token } from "@sugarcube-sh/dtcg";
import type { CSSDeclaration } from "@sugarcube-sh/dtcg/css";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import { createDiagnostic } from "../diagnostics.js";
import type { DeclaredPermutation } from "./declare.js";
import { isOnTopOfDefaults } from "./redeclare.js";

export function getPathsInGroup(
    permutation: Permutation,
    group: string | readonly string[],
): ReadonlySet<string> {
    const tokens = [group].flat().flatMap((name) => permutation.getGroup(name)?.tokens ?? []);
    return new Set(tokens.map(({ path }) => path));
}

export function writesToken(
    { permutation, pathsInGroup }: DeclaredPermutation,
    path: string,
): boolean {
    return pathsInGroup ? pathsInGroup.has(path) : permutation.getToken(path) !== undefined;
}

export function findGroupProblems(
    entries: readonly DeclaredPermutation[],
    defaults: Permutation | undefined,
): AnyDiagnostic[] {
    const byGroups = new Map<string, { group: string[]; withGroup: DeclaredPermutation[] }>();
    for (const entry of entries) {
        if (entry.group === undefined) continue;
        const group = [entry.group].flat();
        const found = byGroups.get(JSON.stringify(group));
        if (found) found.withGroup.push(entry);
        else byGroups.set(JSON.stringify(group), { group, withGroup: [entry] });
    }
    const named = new Set([...byGroups.values()].flatMap(({ group }) => group));
    const missing = [...named].filter(
        (name) => !entries.some(({ permutation }) => permutation.getGroup(name)),
    );
    return [
        ...missing.map((group) => createDiagnostic("group-not-found", { group })),
        ...[...byGroups.values()].flatMap(({ group, withGroup }) => {
            const [first, ...others] = new Set(
                withGroup.flatMap((entry) => findLeftOut(entry, entries, defaults)),
            );
            if (first === undefined) return [];
            return [createDiagnostic("group-incomplete", { group, paths: [first, ...others] })];
        }),
    ];
}

function findLeftOut(
    entry: DeclaredPermutation,
    entries: readonly DeclaredPermutation[],
    defaults: Permutation | undefined,
): string[] {
    const { permutation, declared, redeclare = true } = entry;
    const isInGroup = ({ path }: { path: string }) => writesToken(entry, path);
    const applied = entries
        .filter((each) =>
            redeclare === "all" ? hasSameInput(each, entry) : appliesWith(each, entry),
        )
        .map((each) => ({
            each,
            changed: new Set(permutation.getTokensDifferentFrom(each.permutation)),
        }));
    const changedFromDefaults =
        defaults && isOnTopOfDefaults(redeclare)
            ? new Set(permutation.getTokensDifferentFrom(defaults))
            : undefined;
    const isUpToDate = (token: Token) =>
        changedFromDefaults?.has(token) === false ||
        applied.some(({ each, changed }) => !changed.has(token) && writesToken(each, token.path));
    const leftOut = [...new Set(declared.declarations.map(({ token }) => token))].filter(
        (token) => !isInGroup(token) && !isUpToDate(token),
    );
    if (leftOut.length === 0) return [];

    const needed = findNeeded(declared.declarations, isInGroup);
    const isOutdated = ({ path }: Token) =>
        (redeclare === true || redeclare === "dependents") &&
        entries.some((each) => writesToken(each, path)) &&
        permutation.getDependencies(path, { chained: true }).some(isInGroup);
    return leftOut
        .filter((token) => needed.has(token) || isOutdated(token))
        .map(({ path }) => path);
}

function findNeeded(
    declarations: readonly CSSDeclaration[],
    isInGroup: (token: Token) => boolean,
): Set<Token> {
    const dependenciesByToken = new Map<Token, Token[]>();
    for (const { token, dependencies } of declarations) {
        const found = dependenciesByToken.get(token);
        if (found) found.push(...dependencies);
        else dependenciesByToken.set(token, [...dependencies]);
    }
    const needed = new Set<Token>();
    const waiting = [...dependenciesByToken.keys()].filter(isInGroup);
    for (const token of waiting) {
        for (const dependency of dependenciesByToken.get(token) ?? []) {
            if (needed.has(dependency)) continue;
            needed.add(dependency);
            waiting.push(dependency);
        }
    }
    return needed;
}

function hasSameInput(entry: DeclaredPermutation, other: DeclaredPermutation): boolean {
    const named = Object.keys(entry.input);
    return (
        entry.path === other.path &&
        entry.permutation === other.permutation &&
        named.length === Object.keys(other.input).length &&
        named.every((modifier) => modifier in other.input)
    );
}

function appliesWith(entry: DeclaredPermutation, on: DeclaredPermutation): boolean {
    return Object.entries(entry.permutation.changedInput).every(
        ([modifier, context]) => on.permutation.input[modifier] === context,
    );
}
