import { type Token, tokenPath } from "@sugarcube-sh/dtcg";
import type { CSSDeclaration } from "@sugarcube-sh/dtcg/css";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import { createDiagnostic } from "../diagnostics.js";
import type { DeclaredPermutation } from "./declare.js";

export function writesToken({ permutation, group }: DeclaredPermutation, path: string): boolean {
    if (!permutation.getToken(path)) return false;
    if (group === undefined) return true;
    return [group].flat().some((each) => tokenPath.relative(each, path) !== undefined);
}

export function findGroupProblems(
    entries: readonly DeclaredPermutation[],
    { redeclare }: { redeclare: boolean },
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
                withGroup.flatMap((entry) => findLeftOut(entry, entries, redeclare)),
            );
            if (first === undefined) return [];
            return [createDiagnostic("group-incomplete", { group, paths: [first, ...others] })];
        }),
    ];
}

function findLeftOut(
    entry: DeclaredPermutation,
    entries: readonly DeclaredPermutation[],
    redeclare: boolean,
): string[] {
    const { permutation, declared } = entry;
    const isInGroup = ({ path }: { path: string }) => writesToken(entry, path);
    const applied = entries
        .filter((each) => appliesWith(each, entry))
        .map((each) => ({
            each,
            changed: new Set(permutation.getTokensDifferentFrom(each.permutation)),
        }));
    const isUpToDate = (token: Token) =>
        applied.some(({ each, changed }) => writesToken(each, token.path) && !changed.has(token));
    const leftOut = [...new Set(declared.declarations.map(({ token }) => token))].filter(
        (token) => !isInGroup(token) && !isUpToDate(token),
    );
    if (leftOut.length === 0) return [];

    const needed = findNeeded(declared.declarations, isInGroup);
    const isOutdated = ({ path }: Token) =>
        redeclare &&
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
    const needed = new Set<Token>();
    const waiting = declarations.filter(({ token }) => isInGroup(token));
    for (const { dependencies } of waiting) {
        for (const dependency of dependencies) {
            if (needed.has(dependency)) continue;
            needed.add(dependency);
            waiting.push(...declarations.filter(({ token }) => token === dependency));
        }
    }
    return needed;
}

function appliesWith(entry: DeclaredPermutation, on: DeclaredPermutation): boolean {
    return Object.entries(entry.permutation.changedInput).every(
        ([modifier, context]) => on.permutation.input[modifier] === context,
    );
}
