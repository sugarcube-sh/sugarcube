import type { DesignTokens } from "../model/design-tokens.js";
import type { Input, Permutation } from "../model/permutation.js";
import type { ResolverContext, ResolverModifier } from "../model/resolver.js";
import type { Token } from "../model/token.js";
import { tokenPath } from "../path.js";
import { findByName } from "../read/resolver/input.js";
import { canStack } from "./can-stack.js";
import { getOrCompute } from "./get-or-compute.js";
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
    const blocksByNameAndValue = groupByNameAndValue(blocksWithDeclarations);
    const indexByName = createNameIndex();
    const result: CSSBlock[] = [];
    for (const [index, entry] of blocksWithDeclarations.entries()) {
        const { permutation, inGroup, ...block } = entry;
        const covering = new Set<BlockWithDeclarations>(
            blocksWithDeclarations.filter((from) => covers(from, entry)),
        );
        const earlier = blocksWithDeclarations.slice(0, index).filter((from) => covering.has(from));
        const getInEffect = createInEffectLookup(earlier, indexByName);
        const isDisputed = ({ name, value }: CSSDeclaration) => {
            for (const [other, from] of blocksByNameAndValue.get(name) ?? []) {
                if (other !== value && from.some((each) => !covering.has(each))) return true;
            }
            return false;
        };
        const isDecidedByThisBlock = createDecidedByThisBlockCheck(
            block.input,
            permutation,
            pathsByModifier,
        );
        const ruleDeclarations = chooseRuleDeclarations(
            entry,
            getInEffect,
            (line) => isDecidedByThisBlock(line.token) && isDisputed(line),
            indexByName,
        );
        const supportsDeclarations = chooseSupportsDeclarations(
            inGroup,
            ruleDeclarations,
            getInEffect,
        );
        result.push({ ...block, ruleDeclarations, supportsDeclarations });
    }
    return result;
}

type BlockWithDeclarations = CSSBlockInput & {
    readonly declarations: readonly CSSDeclaration[];
    readonly inGroup: readonly CSSDeclaration[];
};

type GetInEffect = (
    name: string,
) => { line: CSSDeclaration; from: BlockWithDeclarations } | undefined;

type IndexByName = (declarations: readonly CSSDeclaration[]) => Map<string, CSSDeclaration>;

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

function createNameIndex(): IndexByName {
    const indexes = new Map<readonly CSSDeclaration[], Map<string, CSSDeclaration>>();
    return (declarations) =>
        getOrCompute(
            indexes,
            declarations,
            () => new Map(declarations.map((line) => [line.name, line])),
        );
}

function createInEffectLookup(
    earlier: readonly BlockWithDeclarations[],
    indexByName: IndexByName,
): GetInEffect {
    const latestFirst = earlier
        .toReversed()
        .map((from) => ({ from, byName: indexByName(from.inGroup) }));
    return (name) => {
        for (const { from, byName } of latestFirst) {
            const line = byName.get(name);
            if (line) return { line, from };
        }
        return undefined;
    };
}

function groupByNameAndValue(
    blocks: readonly BlockWithDeclarations[],
): Map<string, Map<string, BlockWithDeclarations[]>> {
    const blocksByNameAndValue = new Map<string, Map<string, BlockWithDeclarations[]>>();
    for (const block of blocks) {
        for (const { name, value } of block.inGroup) {
            const byValue = blocksByNameAndValue.get(name);
            const withValue = byValue?.get(value);
            if (withValue) withValue.push(block);
            else if (byValue) byValue.set(value, [block]);
            else blocksByNameAndValue.set(name, new Map([[value, [block]]]));
        }
    }
    return blocksByNameAndValue;
}

function chooseRuleDeclarations(
    block: BlockWithDeclarations,
    getInEffect: GetInEffect,
    mustRestate: (line: CSSDeclaration) => boolean,
    indexByName: IndexByName,
): CSSDeclaration[] {
    const changed: CSSDeclaration[] = [];
    const unchanged: { line: CSSDeclaration; from: BlockWithDeclarations }[] = [];
    for (const line of block.inGroup) {
        const inEffect = getInEffect(line.name);
        if (!inEffect || hasChanged(inEffect.line, line) || mustRestate(line)) changed.push(line);
        else if (line.dependencies.length > 0) unchanged.push({ line, from: inEffect.from });
    }
    if (block.redeclare === false) return changed;
    const affectedSince = new Map<BlockWithDeclarations, Set<string>>();
    const findAffectedSince = (from: BlockWithDeclarations) => {
        const earlierByName = indexByName(from.declarations);
        const changedSince = block.declarations.filter(
            (line) => hasChanged(earlierByName.get(line.name), line) || mustRestate(line),
        );
        return findDependents(block.declarations, changedSince);
    };
    const outdated = unchanged.filter(({ line, from }) =>
        getOrCompute(affectedSince, from, () => findAffectedSince(from)).has(line.token.path),
    );
    return [...changed, ...outdated.map(({ line }) => line)];
}

function chooseSupportsDeclarations(
    inGroup: readonly CSSDeclaration[],
    ruleDeclarations: readonly CSSDeclaration[],
    getInEffect: GetInEffect,
): CSSDeclaration[] {
    const declared = new Set(ruleDeclarations.map(({ name }) => name));
    return inGroup.filter((line) => needsSupports(line, declared, getInEffect));
}

function needsSupports(
    line: CSSDeclaration,
    declared: Set<string>,
    getInEffect: GetInEffect,
): boolean {
    if (line.supports === undefined) return false;
    if (declared.has(line.name)) return true;
    return !sameSupports(getInEffect(line.name)?.line.supports, line.supports);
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
