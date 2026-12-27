import type { DesignTokens } from "../model/design-tokens.js";
import type { Input } from "../model/permutation.js";
import { getOrCompute } from "./get-or-compute.js";
import {
    type BlockEntry,
    type LineOnPage,
    type PageBefore,
    createPageLookup,
    getLinesInGroup,
    indexByName,
} from "./on-page.js";
import { createRestateLookup } from "./restate.js";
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
     * The file the block goes in.
     *
     * Each file works on its own, because a page may load it without the others. So the first block
     * in `ocean.css` writes every custom property, even if `base.css` has most of them already.
     *
     * If `base.css` is always on the page too, set `redeclare: "dependents"` on the blocks in
     * `ocean.css`. They then write only what ocean changes, and anything that refers to it.
     */
    readonly file?: string;
    /**
     * How much the block writes.
     *
     * Say your defaults have `--color-primary`, and `--button-background: var(--color-primary)`. A
     * dark block changes `--color-primary`. With each setting, it writes:
     *
     * - `"none"`: only `--color-primary`. A button in a dark section keeps the light color.
     * - `"dependents"`: `--color-primary` and `--button-background`, so the button is dark too.
     * - `"all"`: every custom property, so the block works on a page without your defaults.
     *
     * Use `"none"` or `"dependents"` only if your defaults are always on the page. Every modifier
     * needs a `default` too.
     *
     * A block with the input `{}` is your defaults, so it writes every custom property with any of
     * these.
     *
     * If you leave it out, the block works like `"dependents"` when an earlier block is on `:root`,
     * `html` or the same selector. Otherwise, it writes every custom property.
     *
     * `true` is the same as leaving it out. `false` is too, but `--button-background` isn't written
     * again.
     */
    readonly redeclare?: "none" | "dependents" | "all" | boolean;
}

/** A block, with the custom properties it writes. */
export interface CSSBlock extends CSSBlockInput {
    /** Every custom property of the block's permutation. */
    readonly declarations: readonly CSSDeclaration[];
    /** The custom properties the block writes in its rule. */
    readonly ruleDeclarations: readonly CSSDeclaration[];
    /** The custom properties whose `@supports` alternatives the block writes. */
    readonly supportsDeclarations: readonly CSSDeclaration[];
    /**
     * The other blocks that have to be on the page for this one to work.
     *
     * This block leaves out the values those blocks already have. If it writes every custom
     * property, it doesn't need any other block, and the list is empty.
     *
     * With `redeclare: "none"` or `"dependents"`, your defaults have to be on the page, even if none
     * of your blocks writes them.
     *
     * @example
     * const [root, dark] = getCSSBlocks(tokens, [
     *     { input: {}, selector: ":root" },
     *     { input: { mode: "dark" }, selector: ".dark" },
     * ]);
     * dark?.reliesOn
     * // => [{ input: {}, selector: ":root" }]
     */
    readonly reliesOn: readonly CSSBlockInput[];
}

/**
 * Works out what each block of a stylesheet writes.
 *
 * Each block writes only the values it needs:
 *
 * - values that differ from an earlier block it always sits inside, such as `:root`. If your defaults
 *   are on another selector, set {@link CSSBlockInput.redeclare | redeclare};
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
 * @throws {@link PermutationError} If a block's input names a permutation the tokens don't have, or
 * if `redeclare` is `"none"` or `"dependents"` and the tokens don't have the default permutation.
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
    const entries = blocks.map((given): BlockEntry => {
        const permutation = tokens.getPermutation(given.input);
        const { declarations } = writer.getDeclarations(permutation);
        return { given, permutation, declarations, inGroup: getLinesInGroup(declarations, given) };
    });
    const getDefaults = () => writer.getDeclarations(tokens.getPermutation()).declarations;
    const getPageBefore = createPageLookup(entries, getDefaults);
    const getMustRestate = createRestateLookup(entries, getDefaults);

    return entries.map((entry) => writeBlock(entry, getPageBefore(entry), getMustRestate(entry)));
}

function writeBlock(
    entry: BlockEntry,
    page: PageBefore,
    mustRestate: (line: CSSDeclaration) => boolean,
): CSSBlock {
    const ruleDeclarations = chooseRuleDeclarations(entry, page, mustRestate);
    const reliesOn = page.blocks.filter((each) => sharesNames(each, entry));
    return {
        ...entry.given,
        declarations: entry.declarations,
        ruleDeclarations,
        supportsDeclarations: chooseSupportsDeclarations(entry, page, ruleDeclarations),
        reliesOn: reliesOn.map(({ given }) => given),
    };
}

function chooseRuleDeclarations(
    { given: { redeclare }, declarations, inGroup }: BlockEntry,
    page: PageBefore,
    mustRestate: (line: CSSDeclaration) => boolean,
): CSSDeclaration[] {
    const mustWrite = (line: CSSDeclaration, earlier: CSSDeclaration | undefined) =>
        hasChanged(earlier, line) || mustRestate(line);

    const changed: CSSDeclaration[] = [];
    const unchanged: { line: CSSDeclaration; onPage: readonly LineOnPage[] }[] = [];
    for (const line of inGroup) {
        const onPage = page.getLines(line.name);
        if (onPage.length === 0 || onPage.some((each) => mustWrite(line, each.line))) {
            changed.push(line);
        } else if (line.dependencies.length > 0) {
            unchanged.push({ line, onPage });
        }
    }
    if (redeclare === false || redeclare === "none") return changed;

    const affectedSince = new Map<readonly CSSDeclaration[], Set<string>>();
    const getAffectedSince = (earlier: readonly CSSDeclaration[]) =>
        getOrCompute(affectedSince, earlier, () => {
            const before = indexByName(earlier);
            const changes = declarations.filter((line) => mustWrite(line, before.get(line.name)));
            return findDependents(declarations, changes);
        });
    const dependents = unchanged.filter(({ line, onPage }) =>
        onPage.some((each) => getAffectedSince(each.declarations).has(line.token.path)),
    );
    return [...changed, ...dependents.map(({ line }) => line)];
}

function chooseSupportsDeclarations(
    { inGroup }: BlockEntry,
    page: PageBefore,
    ruleDeclarations: readonly CSSDeclaration[],
): CSSDeclaration[] {
    const inRule = new Set(ruleDeclarations.map(({ name }) => name));
    return inGroup.filter((line) => {
        const { name, supports } = line;
        if (!supports) return false;
        return (
            inRule.has(name) ||
            page.getLines(name).some((each) => !sameSupports(each.line.supports, supports))
        );
    });
}

function sharesNames(one: BlockEntry, other: BlockEntry): boolean {
    const names = indexByName(one.inGroup);
    return other.inGroup.some(({ name }) => names.has(name));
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
