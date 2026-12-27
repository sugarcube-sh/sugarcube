import type { CSSBlock } from "@sugarcube-sh/dtcg/css";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import { createDiagnostic } from "../diagnostics.js";
import { type DeclaredPermutation, formatSelector } from "./declare.js";

export function findUnsetRedeclare(
    entries: readonly DeclaredPermutation[],
    blocks: readonly CSSBlock[],
    writeOnTop: (unsure: ReadonlySet<DeclaredPermutation>) => readonly CSSBlock[],
): AnyDiagnostic[] {
    const defaults =
        entries.find(({ input }) => Object.keys(input).length === 0) ??
        entries.find(({ permutation }) => permutation.isDefault);
    if (!defaults) return [];
    const unsure = new Set(
        entries.filter((entry, index) => {
            return (
                entry !== defaults &&
                typeof entry.redeclare !== "string" &&
                !namesEveryModifier(entry) &&
                !takesPlaceOf(entry, defaults) &&
                blocks[index]?.reliesOn.length === 0
            );
        }),
    );
    if (unsure.size === 0) return [];

    const valuesByName = new Map<string, Set<string>>();
    for (const { ruleDeclarations } of blocks) {
        for (const { name, value } of ruleDeclarations) {
            const values = valuesByName.get(name);
            if (values) values.add(value);
            else valuesByName.set(name, new Set([value]));
        }
    }
    const onTop = writeOnTop(unsure);
    const undoing = entries.filter((entry, index) => {
        if (!unsure.has(entry)) return false;
        const kept = new Set(onTop[index]?.ruleDeclarations.map(({ name }) => name));
        return blocks[index]?.ruleDeclarations.some(
            ({ name }) => !kept.has(name) && (valuesByName.get(name)?.size ?? 0) > 1,
        );
    });
    const [first, ...others] = undoing.map(({ selector }) => formatSelector(selector));
    if (first === undefined) return [];
    return [
        createDiagnostic("redeclare-unset", {
            selectors: [first, ...others],
            defaults: formatSelector(defaults.selector),
        }),
    ];
}

function namesEveryModifier({ input, permutation }: DeclaredPermutation): boolean {
    return Object.keys(input).length === permutation.contexts.length;
}

function takesPlaceOf(entry: DeclaredPermutation, defaults: DeclaredPermutation): boolean {
    return (
        entry.path !== defaults.path &&
        formatSelector(entry.selector) === formatSelector(defaults.selector)
    );
}
