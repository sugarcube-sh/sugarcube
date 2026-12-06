import type { Input, Resolver } from "@sugarcube-sh/dtcg";
import type { PermutationConfig } from "../types/config.js";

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
}

/**
 * Turns the config's permutations into the blocks to write.
 *
 * An entry with `"*"` becomes one block for each of that modifier's contexts. With two, it becomes one
 * for each pair, in the resolver's order: the modifier the resolver lists first changes slowest, as
 * in `dtcg`'s `"all"`. A modifier's name in braces, such as
 * `{mode}`, is replaced with its context in the selector, at-rule and path.
 *
 * If the resolver has no such modifier, `"*"` is left as it is, and the read reports it.
 *
 * @param configured - `variables.permutations`.
 * @param resolver - The resolver the tokens are read from.
 *
 * @example
 * listPermutations([{ input: { mode: "*" }, selector: '[data-mode="{mode}"]' }], resolver)
 * // => [
 * //   { input: { mode: "light" }, selector: '[data-mode="light"]' },
 * //   { input: { mode: "dark" }, selector: '[data-mode="dark"]' },
 * // ]
 */
export function listPermutations(
    configured: readonly PermutationConfig[],
    resolver: Resolver | undefined,
): ListedPermutation[] {
    return configured.flatMap((entry) =>
        expandInput(entry.input, resolver).map((input) => fillIn(entry, input)),
    );
}

/**
 * Lists the inputs of the config's permutations, each `"*"` replaced by every context of its modifier,
 * as {@link listPermutations} does, without working out selectors.
 *
 * @param configured - `variables.permutations`.
 * @param resolver - The resolver the tokens are read from.
 *
 * @example
 * listInputs([{ input: { mode: "*" }, selector: '[data-mode="{mode}"]' }], resolver)
 * // => [{ mode: "light" }, { mode: "dark" }]
 */
export function listInputs(
    configured: readonly PermutationConfig[],
    resolver: Resolver | undefined,
): Input[] {
    return configured.flatMap((entry) => expandInput(entry.input, resolver));
}

function expandInput(input: Input, resolver: Resolver | undefined): Input[] {
    let inputs: Input[] = [{}];
    for (const [name, context] of inResolverOrder(input, resolver)) {
        const expanded: Input[] = [];
        for (const partial of inputs) {
            for (const one of contextsFor(name, context, resolver))
                expanded.push({ ...partial, [name]: one });
        }
        inputs = expanded;
    }
    return inputs;
}

function inResolverOrder(input: Input, resolver: Resolver | undefined): [string, string][] {
    const names = (resolver?.modifiers ?? []).map(({ name }) => name);
    const place = (name: string) => (names.includes(name) ? names.indexOf(name) : names.length);
    return Object.entries(input).sort(([a], [b]) => place(a) - place(b));
}

function contextsFor(name: string, context: string, resolver: Resolver | undefined): string[] {
    if (context !== EVERY_CONTEXT) return [context];
    const modifier = resolver?.modifiers.find((each) => each.name === name);
    return modifier ? modifier.contexts.map((each) => each.name) : [context];
}

function fillIn({ selector, atRule, path }: PermutationConfig, input: Input): ListedPermutation {
    const fill = (template: string) =>
        template.replaceAll(NAMED_MODIFIER, (named, name: string) => input[name] ?? named);
    const fillSelector = (written: string | readonly string[]) =>
        typeof written === "string" ? fill(written) : written.map(fill);
    return {
        input,
        selector: typeof selector === "function" ? selector(input) : fillSelector(selector),
        atRule: atRule && fill(atRule),
        path: path && fill(path),
    };
}
