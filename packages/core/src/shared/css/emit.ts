import type { InternalConfig } from "../../types/config.js";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import type { CSSFileOutput } from "../../types/generate.js";
import { toCSS } from "@sugarcube-sh/dtcg/css";
import { type CSSBlock, getCSSBlocks } from "./blocks/blocks.js";
import type { Declarations, DeclaredPermutation } from "./declare.js";
import { findOldRedeclareNames } from "./redeclare.js";
import { findUnsetRedeclare } from "./redeclare-problems.js";

/**
 * Writes the CSS variables files.
 *
 * Each permutation is a block under its selector, in its own file or in `variables.path`.
 * Each block writes only the values it needs, as `getCSSBlocks` decides from its `redeclare`.
 *
 * @param declared - The variables from `declare`.
 * @param config - The config with its defaults.
 *
 * @example
 * emitCSS(declare(tokens, config), config).files.map(({ path }) => path)
 * // => ["src/styles/tokens.css"]
 */
export function emitCSS(
    declared: Declarations,
    config: InternalConfig,
): { files: CSSFileOutput; diagnostics: AnyDiagnostic[] } {
    const { entries } = declared;
    const blocks = writeBlocks(declared);
    const blocksByFile = new Map<string, CSSBlock[]>();
    for (const block of blocks) {
        const path = block.file ?? config.variables.path;
        const inFile = blocksByFile.get(path);
        if (inFile) inFile.push(block);
        else blocksByFile.set(path, [block]);
    }
    const files = [...blocksByFile].flatMap(([path, inFile]) => {
        const css = toCSS(inFile);
        return css ? [{ path, css }] : [];
    });
    return {
        files,
        diagnostics: [
            ...findOldRedeclareNames(config),
            ...findUnsetRedeclare(entries, blocks, (unsure) => writeBlocks(declared, unsure)),
        ],
    };
}

function writeBlocks(
    { tokens, writer, entries }: Declarations,
    onTop?: ReadonlySet<DeclaredPermutation>,
): CSSBlock[] {
    return getCSSBlocks(
        tokens,
        entries.map((entry) => {
            const { selector, atRule, input, group, path } = entry;
            const redeclare = onTop?.has(entry) ? "dependents" : entry.redeclare;
            return {
                input,
                selector,
                file: path,
                ...(atRule && { atRules: [atRule] }),
                ...(group !== undefined && { group }),
                ...(redeclare !== undefined && { redeclare }),
            };
        }),
        { writer },
    );
}
