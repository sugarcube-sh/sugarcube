import type { DesignTokens, Input } from "@sugarcube-sh/dtcg";
import type { PermutationConfig, Redeclare } from "../types/config.js";

export const EVERY_CONTEXT = "*";

const NAMED_MODIFIER = /\{([^{}]+)\}/g;

/**
 * The modifiers a selector, at-rule or path names in braces.
 *
 * @example
 * findNamedModifiers('[data-mode="{brand}-{mode}"]')
 * // => ["brand", "mode"]
 */
export function findNamedModifiers(template: string): string[] {
    return [...template.matchAll(NAMED_MODIFIER)].map(([, name = ""]) => name);
}

/** One permutation the config lists, with its input, selector, at-rule and path filled in. */
export interface ListedPermutation {
    readonly input: Input;
    readonly selector: string | readonly string[];
    readonly atRule?: string;
    readonly path?: string;
    readonly group?: string | readonly string[];
    readonly redeclare?: Redeclare | boolean;
}

/**
 * Turns the config's permutations into the blocks to write.
 *
 * An entry with `"*"` becomes one block for each input it stands for, as `tokens.expandInput` lists
 * them. A modifier's name in braces, such as `{mode}`, is replaced with its context in the selector,
 * at-rule and path.
 *
 * @param configured - `variables.permutations`.
 * @param tokens - The design tokens.
 *
 * @example
 * listPermutations([{ input: { mode: "*" }, selector: '[data-mode="{mode}"]' }], tokens)
 * // => [
 * //   { input: { mode: "light" }, selector: '[data-mode="light"]' },
 * //   { input: { mode: "dark" }, selector: '[data-mode="dark"]' },
 * // ]
 */
export function listPermutations(
    configured: readonly PermutationConfig[],
    tokens: DesignTokens,
): ListedPermutation[] {
    return configured.flatMap((entry) =>
        tokens.expandInput(entry.input).map((input) => fillIn(entry, input)),
    );
}

function fillIn(
    { selector, atRule, path, group, redeclare }: PermutationConfig,
    input: Input,
): ListedPermutation {
    const fill = (template: string) =>
        template.replaceAll(NAMED_MODIFIER, (named, name: string) => input[name] ?? named);
    return {
        input,
        selector: typeof selector === "string" ? fill(selector) : selector.map(fill),
        atRule: atRule && fill(atRule),
        path: path && fill(path),
        group,
        redeclare,
    };
}
