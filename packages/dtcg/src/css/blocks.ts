import type { DesignTokens } from "../model/design-tokens.js";
import type { Input, Permutation } from "../model/permutation.js";
import type { ResolverContext, ResolverModifier } from "../model/resolver.js";
import type { Token } from "../model/token.js";
import { tokenPath } from "../path.js";
import { findByName } from "../read/resolver/input.js";
import { canStack } from "./can-stack.js";
import { type CSSDeclaration, type CSSWriter, createCSSWriter } from "./writer.js";

/** One block of custom properties, with its input and selector. */
export interface CSSBlockInput {
    /**
     * The input naming the block's permutation, such as `{ mode: "dark" }`.
     *
     * It overrides what other blocks write for its modifiers, wherever they're listed. So a
     * `{ mode: "light" }` section inside a dark page is light.
     *
     * A token that another modifier also changes is left to that modifier, unless this block's own
     * context writes it. So a `{ brand: "b" }` card on a dark page keeps dark's accent, if brand b
     * sets none.
     *
     * @see {@link https://www.designtokens.org/TR/2025.10/resolver/#orthogonality | Resolver 2.1, Orthogonality}
     */
    readonly input: Input;
    /** The selector, such as `'[data-mode="dark"]'`, or an array of them. */
    readonly selector: string | readonly string[];
    /**
     * The at-rules around the block, outermost first.
     *
     * For example, `["@media (min-width: 640px)"]`.
     */
    readonly atRules?: readonly string[];
    /**
     * The group whose tokens the block writes, such as `"color"`, or an array of groups.
     *
     * Without it, the block writes from every group. A group the permutation doesn't have writes
     * nothing.
     *
     * A token outside the group is left out even when it refers to one inside. So if `border.card`
     * refers to `color.surface`, add `"border"` too, or write it in a block of its own.
     *
     * @see {@link https://www.designtokens.org/TR/2025.10/format/#group-structure | Format 6.1, Group Structure}
     *
     * @example
     * // Only the dark colors
     * getCSSBlocks(tokens, [{ input: { mode: "dark" }, selector: ".dark-colors", group: "color" }])
     */
    readonly group?: string | readonly string[];
    /**
     * When this block gives a custom property a new value, it also writes again the custom
     * properties that refer to it.
     *
     * Say a dark block changes `--color-primary`, and `:root` has
     * `--button-background: var(--color-primary)`. The dark block must write `--button-background`
     * again. Otherwise buttons in dark keep the light primary.
     *
     * If the block only ever matches `<html>`, such as `:root.dark`, you can turn this off.
     * Everything is already on `<html>`, so nothing needs writing again.
     *
     * @default true
     */
    readonly redeclare?: boolean;
}

/** A block, with the custom properties it writes. */
export interface CSSBlock extends CSSBlockInput {
    /** Every custom property of the block's permutation. */
    readonly declarations: readonly CSSDeclaration[];
    /** The custom properties the block writes in its rule. */
    readonly ruleDeclarations: readonly CSSDeclaration[];
    /** The custom properties whose `@supports` alternatives the block writes. */
    readonly supportsDeclarations: readonly CSSDeclaration[];
}

/**
 * Works out what each block of a stylesheet writes.
 *
 * Each block writes only the values it needs:
 *
 * - values that differ from an earlier block it always sits inside, such as `:root`;
 * - values another block changes, so it still works inside that block. A `.light` block writes the
 *   light background because `.dark` changes it, so a light section works on a dark page.
 *
 * When two blocks apply to the same element, the later one wins, so list them in the order your
 * resolver applies them.
 *
 * @param tokens - The tokens, as `read` returns them.
 * @param blocks - Each block's input and selector, such as `{ input: {}, selector: ":root" }`.
 * @param options - The writer to use, from {@link createCSSWriter}. Without one, it uses a writer
 * with no settings.
 * @throws {@link PermutationError} If a block's input names a permutation the tokens don't have.
 *
 * @see {@link https://github.com/sugarcube-sh/sugarcube/tree/main/packages/dtcg#write-a-stylesheet | Write a stylesheet, in the README}
 *
 * @example
 * // Light under :root, and only what changes in dark under [data-mode="dark"]
 * toCSS(
 *     getCSSBlocks(tokens, [
 *         { input: {}, selector: ":root" },
 *         { input: { mode: "dark" }, selector: '[data-mode="dark"]' },
 *     ]),
 * )
 * // =>
 * // :root {
 * //     --color-blue-500: rgb(51 102 204);
 * //     --color-blue-300: rgb(102 153 255);
 * //     --color-primary: var(--color-blue-500);
 * //     --button-background: var(--color-primary);
 * // }
 * //
 * // [data-mode="dark"] {
 * //     --color-primary: var(--color-blue-300);
 * //     --button-background: var(--color-primary);
 * // }
 */
export function getCSSBlocks(
    tokens: DesignTokens,
    blocks: readonly CSSBlockInput[],
    { writer = createCSSWriter() }: { writer?: CSSWriter } = {},
): CSSBlock[] {
    const blocksWithDeclarations = blocks.map((each) => {
        const permutation = tokens.getPermutation(each.input);
        const { declarations } = writer.getDeclarations(permutation);
        return {
            ...each,
            permutation,
            declarations,
            inGroup: getDeclarationsInGroup(declarations, each.group),
        };
    });
    const pathsByModifier = allPathsByModifier(blocksWithDeclarations);
    const valuesByName = collectValuesByName(blocksWithDeclarations);
    const result: CSSBlock[] = [];
    for (const entry of blocksWithDeclarations) {
        const { permutation, inGroup, ...block } = entry;
        const inEffect = findInEffect(blocksWithDeclarations, entry);
        const isDisputed = (line: CSSDeclaration) =>
            (valuesByName.get(line.name) ?? []).some(
                ({ from, value }) => from !== entry && value !== line.value && !covers(from, entry),
            );
        const isDecidedByThisBlock = createDecidedByThisBlockCheck(
            block.input,
            permutation,
            pathsByModifier,
        );
        const ruleDeclarations = chooseRuleDeclarations(
            entry,
            inEffect,
            (line) => isDecidedByThisBlock(line.token) && isDisputed(line),
        );
        const supportsDeclarations = chooseSupportsDeclarations(
            inGroup,
            ruleDeclarations,
            inEffect,
        );
        result.push({ ...block, ruleDeclarations, supportsDeclarations });
    }
    return result;
}

type BlockWithDeclarations = CSSBlockInput & {
    readonly declarations: readonly CSSDeclaration[];
    readonly inGroup: readonly CSSDeclaration[];
};

type InEffect = Map<string, { line: CSSDeclaration; from: BlockWithDeclarations }>;

function getDeclarationsInGroup(
    declarations: readonly CSSDeclaration[],
    group: CSSBlockInput["group"],
): readonly CSSDeclaration[] {
    if (group === undefined) return declarations;
    const groups = [group].flat();
    return declarations.filter(({ token }) =>
        groups.some((each) => tokenPath.relative(each, token.path) !== undefined),
    );
}

function findInEffect(
    blocks: readonly BlockWithDeclarations[],
    block: BlockWithDeclarations,
): InEffect {
    const inEffect: InEffect = new Map();
    for (const from of blocks.slice(0, blocks.indexOf(block))) {
        if (!covers(from, block)) continue;
        for (const line of from.inGroup) inEffect.set(line.name, { line, from });
    }
    return inEffect;
}

function collectValuesByName(
    blocks: readonly BlockWithDeclarations[],
): Map<string, { from: BlockWithDeclarations; value: string }[]> {
    const valuesByName = new Map<string, { from: BlockWithDeclarations; value: string }[]>();
    for (const from of blocks) {
        for (const { name, value } of from.inGroup) {
            const values = valuesByName.get(name);
            if (values) values.push({ from, value });
            else valuesByName.set(name, [{ from, value }]);
        }
    }
    return valuesByName;
}

function chooseRuleDeclarations(
    block: BlockWithDeclarations,
    inEffect: InEffect,
    mustRestate: (line: CSSDeclaration) => boolean,
): CSSDeclaration[] {
    const changed = new Set(
        block.declarations.filter(
            (line) => hasChanged(inEffect.get(line.name)?.line, line) || mustRestate(line),
        ),
    );
    const changedInGroup = block.inGroup.filter((line) => changed.has(line));
    if (block.redeclare === false) return changedInGroup;
    const isOutdated = createOutdatedCheck(block, changed, inEffect, mustRestate);
    return [
        ...changedInGroup,
        ...block.inGroup.filter((line) => !changed.has(line) && isOutdated(line)),
    ];
}

function createOutdatedCheck(
    block: BlockWithDeclarations,
    changed: ReadonlySet<CSSDeclaration>,
    inEffect: InEffect,
    mustRestate: (line: CSSDeclaration) => boolean,
): (line: CSSDeclaration) => boolean {
    const affectedSince = new Map<BlockWithDeclarations, Set<string>>();
    const getAffectedSince = (from: BlockWithDeclarations) => {
        const found = affectedSince.get(from);
        if (found) return found;
        let earlierByName: Map<string, CSSDeclaration> | undefined;
        const hasChangedSince = (line: CSSDeclaration) => {
            if (inEffect.get(line.name)?.from === from) return changed.has(line);
            earlierByName ??= new Map(from.declarations.map((each) => [each.name, each]));
            return hasChanged(earlierByName.get(line.name), line) || mustRestate(line);
        };
        const affected = findDependents(
            block.declarations,
            block.declarations.filter(hasChangedSince),
        );
        affectedSince.set(from, affected);
        return affected;
    };
    return (line) => {
        const from = inEffect.get(line.name)?.from;
        return from !== undefined && getAffectedSince(from).has(line.token.path);
    };
}

function chooseSupportsDeclarations(
    inGroup: readonly CSSDeclaration[],
    ruleDeclarations: readonly CSSDeclaration[],
    inEffect: InEffect,
): CSSDeclaration[] {
    const declared = new Set(ruleDeclarations.map(({ name }) => name));
    return inGroup.filter((line) => needsSupports(line, declared, inEffect));
}

function needsSupports(line: CSSDeclaration, declared: Set<string>, inEffect: InEffect): boolean {
    if (line.supports === undefined) return false;
    if (declared.has(line.name)) return true;
    return !sameSupports(inEffect.get(line.name)?.line.supports, line.supports);
}

function covers(earlier: CSSBlockInput, later: CSSBlockInput): boolean {
    const reach = [earlier.selector].flat();
    const target = [later.selector].flat();
    const everyElement =
        reach.includes(":root") ||
        reach.includes("html") ||
        target.every((each) => reach.includes(each));
    return everyElement && coversAtRules(earlier.atRules ?? [], later.atRules ?? []);
}

function coversAtRules(earlier: readonly string[], later: readonly string[]): boolean {
    if (earlier.length === 0) return true;
    if (earlier.length === later.length && earlier.every((each, index) => each === later[index])) {
        return true;
    }
    return earlier.length === 1 && later.length === 1 && canStack(earlier[0], later[0]);
}

function allPathsByModifier(
    blocks: readonly { declarations: readonly CSSDeclaration[] }[],
): Map<ResolverModifier, Set<string>> {
    const pathsByModifier = new Map<ResolverModifier, Set<string>>();
    for (const { declarations } of blocks) {
        for (const { token } of declarations) {
            for (const { source } of token.definitions) {
                const { modifier } = source;
                if (!modifier) continue;
                const paths = pathsByModifier.get(modifier);
                if (paths) paths.add(token.path);
                else pathsByModifier.set(modifier, new Set([token.path]));
            }
        }
    }
    return pathsByModifier;
}

function createDecidedByThisBlockCheck(
    input: Input,
    permutation: Permutation,
    pathsByModifier: Map<ResolverModifier, Set<string>>,
): (token: Token) => boolean {
    const named = Object.keys(input);
    const decided = permutation.contexts.filter(
        ({ modifier }) => findByName(named, modifier.name, (each) => each) !== undefined,
    );
    if (decided.length === permutation.contexts.length) return () => true;
    const isDecided = (modifier: ResolverModifier) =>
        decided.some((context) => context.modifier === modifier);
    const pathsChangedBy = (isIncluded: (modifier: ResolverModifier) => boolean) =>
        [...pathsByModifier].filter(([modifier]) => isIncluded(modifier)).map(([, paths]) => paths);
    const changedByOwnModifiers = pathsChangedBy(isDecided);
    const changedByOtherModifiers = pathsChangedBy((modifier) => !isDecided(modifier));
    return (token) => {
        if (isWrittenBy(token, decided)) return true;
        const { path } = token;
        return (
            changedByOwnModifiers.some((paths) => paths.has(path)) &&
            !changedByOtherModifiers.some((paths) => paths.has(path))
        );
    };
}

function isWrittenBy(token: Token, contexts: readonly ResolverContext[]): boolean {
    return token.definitions.some(({ source }) =>
        source.contexts?.some((written) =>
            contexts.some(
                ({ modifier, name }) => written.modifier === modifier && written.name === name,
            ),
        ),
    );
}

function hasChanged(earlier: CSSDeclaration | undefined, line: CSSDeclaration): boolean {
    return earlier?.value !== line.value || (earlier.supports !== undefined && !line.supports);
}

function sameSupports(
    earlier: CSSDeclaration["supports"],
    later: NonNullable<CSSDeclaration["supports"]>,
): boolean {
    return (
        earlier?.length === later.length &&
        earlier.every(
            (each, index) =>
                each.condition === later[index]?.condition && each.value === later[index]?.value,
        )
    );
}

function findDependents(
    all: readonly CSSDeclaration[],
    changed: readonly CSSDeclaration[],
): Set<string> {
    const users = new Map<string, CSSDeclaration[]>();
    for (const line of all) {
        for (const { path } of line.dependencies) {
            const found = users.get(path);
            if (found) found.push(line);
            else users.set(path, [line]);
        }
    }
    const affected = new Set<string>();
    const queue = [...new Set(changed.map(({ token }) => token.path))];
    for (const path of queue) {
        for (const { token } of users.get(path) ?? []) {
            if (affected.has(token.path)) continue;
            affected.add(token.path);
            queue.push(token.path);
        }
    }
    return affected;
}
