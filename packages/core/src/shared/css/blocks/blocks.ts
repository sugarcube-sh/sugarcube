import type { DesignTokens, Input, Permutation } from "@sugarcube-sh/dtcg";
import { type CSSDeclaration, type CSSWriter, createCSSWriter } from "@sugarcube-sh/dtcg/css";
import type { Redeclare } from "../../../types/config.js";
import { getOrCompute } from "../../get-or-compute.js";
import { type BlockEntry, createPageLookup, isInGroup } from "./on-page.js";
import { createNeighborLookup } from "./neighbors.js";

export interface CSSBlockInput {
    readonly input: Input;
    readonly selector: string | readonly string[];
    readonly atRules?: readonly string[];
    readonly group?: string | readonly string[];
    readonly file?: string;
    readonly redeclare?: Redeclare | boolean;
}

export interface CSSBlock extends CSSBlockInput {
    readonly declarations: readonly CSSDeclaration[];
    readonly standsAlone: boolean;
}

export function getCSSBlocks(
    tokens: DesignTokens,
    blocks: readonly CSSBlockInput[],
    { writer = createCSSWriter() }: { writer?: CSSWriter } = {},
): CSSBlock[] {
    const pathsByPermutation = new Map<Permutation, ReadonlySet<string>>();
    const getPaths = (permutation: Permutation) =>
        getOrCompute(
            pathsByPermutation,
            permutation,
            () => new Set(writer.getDeclarations(permutation).map(({ token }) => token.path)),
        );
    const getLines = ({ given, permutation, paths }: BlockEntry) => {
        const declarations = writer.getDeclarations(permutation);
        if (given.group === undefined) return declarations;
        return declarations.filter(({ token }) => paths.has(token.path));
    };
    const entries = blocks.map((given): BlockEntry => {
        const permutation = tokens.getPermutation(given.input);
        const paths = getPaths(permutation);
        const { group } = given;
        return {
            given,
            permutation,
            paths:
                group === undefined
                    ? paths
                    : new Set([...paths].filter((path) => isInGroup(path, group))),
        };
    });
    const getDefaults = () => {
        const permutation = tokens.getPermutation();
        return { permutation, paths: getPaths(permutation) };
    };
    const getPages = createPageLookup(entries, getDefaults);
    const getNeighbors = createNeighborLookup(tokens, entries, getDefaults, getPaths);

    return entries.map((entry) => {
        const { given, permutation } = entry;
        const lines = getLines(entry);
        const pages = getPages(entry);
        const neighbors = getNeighbors(entry);
        const missing = lines.filter(
            ({ token }) => !pages.some(({ paths }) => paths.has(token.path)),
        );
        const dependents = given.redeclare !== false && given.redeclare !== "none";
        const written = new Set([
            ...missing,
            ...pages.flatMap((page) =>
                writer
                    .getDeclarationsDifferentFrom(permutation, [page.permutation], { dependents })
                    .filter(({ token }) => page.paths.has(token.path)),
            ),
            ...neighbors.flatMap(({ permutations, compare }) =>
                writer.getDeclarationsDifferentFrom(permutation, permutations, {
                    dependents,
                    compare,
                }),
            ),
        ]);
        const declarations = lines.filter((line) => written.has(line));
        const standsAlone = missing.length === lines.length;
        return Object.assign({ declarations, standsAlone }, given);
    });
}
