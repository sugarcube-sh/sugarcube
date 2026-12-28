import { exceptionMessages } from "../error-messages.js";
import type { Permutation } from "../model/permutation.js";
import type { Reference } from "../model/reference.js";
import type { Token } from "../model/token.js";
import { type CSSValueOptions, type Replacement, type TypographyCSS, toCSSValue } from "./value.js";
import { type CSSNaming, toCustomPropertyName } from "./custom-property.js";
import { findDifferent } from "./different-from.js";
import { getOrCompute } from "./get-or-compute.js";

/** A value written as CSS, with the tokens it uses. */
export interface CSSResult {
    readonly css: string | TypographyCSS;
    readonly dependencies: readonly Token[];
}

/**
 * Writes CSS that uses tokens.
 *
 * Each token placed in it becomes a `var()`, and goes in `dependencies`.
 *
 * Only place tokens you reach from the token being written, such as
 * `token.getReferenceAt()?.pointsToWholeToken`. A token from one permutation's `getToken` would
 * carry that permutation's value over into the others.
 *
 * @example
 * // Mix the token's value with white
 * write`color-mix(in oklch, ${value} 80%, white)`
 */
export type CSSTemplate = (
    strings: TemplateStringsArray,
    ...parts: readonly (CSSResult | Token | string | number)[]
) => CSSResult;

/**
 * What to declare for browsers that lack a feature.
 *
 * `condition` is the `@supports` condition for the feature, such as `"(color: oklch(0 0 0))"`.
 */
export interface CSSFallback {
    readonly value: CSSResult;
    readonly condition: string;
}

/**
 * How a CSS writer writes tokens.
 *
 * With none, every token gets a custom property, and references are written as `var()`.
 */
export interface CSSWriterOptions {
    /** How each token's custom property is named. */
    naming?: CSSNaming;
    /**
     * Writes a token's value your own way.
     *
     * It gets the value as it would be written, and `write` for CSS that uses other tokens. What it
     * returns is used everywhere the token's value is.
     *
     * @example
     * // Wrap a gradient's stops in linear-gradient()
     * writeValue: (token, { value, write }) =>
     *     token.type === "gradient" && !token.getReferenceAt()
     *         ? write`linear-gradient(${value})`
     *         : value
     */
    writeValue?: (
        token: Token,
        tools: { readonly value: CSSResult; readonly write: CSSTemplate },
    ) => CSSResult | string | undefined;
    /**
     * Adds a fallback for browsers that lack a feature.
     *
     * The fallback is declared, and the usual value goes under `@supports`. `rewrite` writes the
     * value with other color settings.
     *
     * @example
     * // A hex fallback for browsers without oklch()
     * writeFallback: (token, { rewrite }) => {
     *     const hex = rewrite({ colors: "hex" });
     *     return hex && { value: hex, condition: "(color: oklch(0 0 0))" };
     * }
     */
    writeFallback?: (
        token: Token,
        tools: {
            readonly value: CSSResult;
            rewrite(options: Pick<CSSValueOptions, "colors">): CSSResult | undefined;
        },
    ) => CSSFallback | undefined;
    /**
     * Leaves a token out.
     *
     * It gets no custom property, and references to it are written as its value.
     */
    skip?: (token: Token) => boolean;
    /**
     * How references are written.
     *
     * `"custom-properties"` writes them as `var()`.
     * `"values"` writes the value they point to, as a page would compute it.
     *
     * @default "custom-properties"
     */
    references?: "custom-properties" | "values";
}

/** One custom property a token declares. */
export interface CSSDeclaration {
    readonly token: Token;
    readonly name: string;
    /** For a typography token, which CSS property this custom property holds. */
    readonly cssProperty?: keyof TypographyCSS;
    readonly value: string;
    /** What to declare instead where a browser supports `condition`. */
    readonly supports?: readonly { readonly condition: string; readonly value: string }[];
    /** The tokens its values refer to with `var()`. */
    readonly dependencies: readonly Token[];
}

/**
 * A token that declares nothing, and why.
 *
 * `"skipped"` means `skip` left it out.
 * `"no value"` means it has none, or `writeValue` returned `undefined`.
 */
export interface CSSUndeclared {
    readonly token: Token;
    readonly reason: "skipped" | "no value";
}

/** What {@link CSSWriter.getDeclarationsDifferentFrom} compares and returns. */
export interface DifferenceOptions {
    /**
     * Which tokens to compare.
     *
     * A token it returns `false` for doesn't count as different. Its custom property is still
     * returned if it refers to a token that does.
     *
     * @example
     * // Compare only the colors
     * compare: (token) => token.type === "color"
     */
    readonly compare?: (token: Token) => boolean;
    /**
     * Whether to return the custom properties that refer to a different one.
     *
     * @default true
     */
    readonly dependents?: boolean;
}

/**
 * Writes tokens as CSS custom properties.
 *
 * It writes each token once, however often you ask. You can keep one writer across reads, as it
 * doesn't keep old tokens in memory.
 */
export interface CSSWriter {
    /**
     * Returns every custom property a permutation declares, in token order.
     *
     * A token you skip, or one with no value, isn't in the list. {@link CSSWriter.getUndeclared}
     * returns those.
     *
     * @param permutation - A permutation, such as `tokens.getPermutation({ mode: "dark" })`.
     *
     * @example
     * // Everything dark declares
     * writer.getDeclarations(dark).map(({ name }) => name)
     * // => ["--color-blue-500", "--color-blue-300", "--color-primary", "--button-background"]
     */
    getDeclarations(permutation: Permutation): readonly CSSDeclaration[];
    /**
     * Returns the custom properties a permutation needs on a page that has others.
     *
     * Those are the ones whose value differs from any of the others, and the ones that refer to
     * them with `var()`. They're in token order.
     *
     * @param permutation - A permutation, such as `tokens.getPermutation({ mode: "dark" })`.
     * @param others - The permutations to compare with, such as `[light]`. If a dark section can sit
     * inside a high-contrast page too, pass both: `[light, contrast]`.
     * @param options - Which tokens to compare, and whether to include what refers to them.
     *
     * @example
     * // Dark changes color.primary, and button.background refers to it
     * writer.getDeclarationsDifferentFrom(dark, [light]).map(({ name }) => name)
     * // => ["--color-primary", "--button-background"]
     */
    getDeclarationsDifferentFrom(
        permutation: Permutation,
        others: readonly Permutation[],
        options?: DifferenceOptions,
    ): readonly CSSDeclaration[];
    /**
     * Returns the tokens in a permutation that declare nothing, and why.
     *
     * @param permutation - A permutation, such as `tokens.getPermutation({ mode: "dark" })`.
     *
     * @example
     * // skip leaves out color.primary
     * const writer = createCSSWriter({ skip: (token) => token.path === "color.primary" });
     * writer.getUndeclared(dark).map(({ token, reason }) => [token.path, reason])
     * // => [["color.primary", "skipped"]]
     */
    getUndeclared(permutation: Permutation): readonly CSSUndeclared[];
    /**
     * Returns one token's value as this writer writes it.
     *
     * It returns `undefined` for no token, or a token with no value.
     *
     * @param token - A token, such as `permutation.getToken("button.background")`.
     *
     * @example
     * // button.background refers to color.primary
     * createCSSWriter().getValue(light.getToken("button.background"))?.css
     * // => "var(--color-primary)"
     */
    getValue(token: Token | undefined): CSSResult | undefined;
}

type Colors = NonNullable<CSSValueOptions["colors"]>;

type GetWriter = (colors: Colors) => ColorModeWriter;

interface ReferenceCSS {
    readonly replacement: Replacement;
    readonly dependencies: readonly Token[];
}

interface PartCSS {
    readonly css: string;
    readonly dependencies: readonly Token[];
}

interface DeclarationFields {
    readonly token: Token;
    readonly name: string;
    readonly cssProperty: keyof TypographyCSS | undefined;
    readonly value: string;
    readonly supports: CSSDeclaration["supports"];
    readonly dependencies: readonly Token[];
}

/**
 * Makes a CSS writer with your own settings.
 *
 * To write a stylesheet, pass its declarations to {@link toCSS}.
 *
 * @param options - How to name, write and leave out tokens, such as `{ naming: { prefix: "ds" } }`.
 *
 * @example
 * // Put "ds" before every name
 * createCSSWriter({ naming: { prefix: "ds" } }).getValue(light.getToken("button.background"))?.css
 * // => "var(--ds-color-primary)"
 */
export function createCSSWriter(options: CSSWriterOptions = {}): CSSWriter {
    const writersByColors = new Map<Colors, ColorModeWriter>();
    const getWriter: GetWriter = (colors) =>
        getOrCompute(writersByColors, colors, () => new ColorModeWriter(colors, options));
    const declaredByPermutation = new WeakMap<Permutation, DeclaredTokens>();
    const declaredByToken = new WeakMap<Token, Declared>();
    const declare = (token: Token) =>
        getOrCompute(declaredByToken, token, () => declareToken(token, options, getWriter));

    const declareTokens = (permutation: Permutation) =>
        getOrCompute(declaredByPermutation, permutation, () =>
            declarePermutation(permutation, declare),
        );
    const getDeclarations = (permutation: Permutation) => declareTokens(permutation).declarations;

    return {
        getDeclarations,
        getDeclarationsDifferentFrom: (permutation, others, differenceOptions) =>
            findDifferent(
                getDeclarations(permutation),
                others.map(getDeclarations),
                differenceOptions,
            ),
        getUndeclared: (permutation) => declareTokens(permutation).undeclared,
        getValue: (token) => (token ? getWriter("components").writeToken(token) : undefined),
    };
}

interface DeclaredTokens {
    readonly declarations: readonly CSSDeclaration[];
    readonly undeclared: readonly CSSUndeclared[];
}

type Declared =
    | { readonly declarations: readonly CSSDeclaration[] }
    | { readonly undeclared: CSSUndeclared };

function declarePermutation(
    permutation: Permutation,
    declare: (token: Token) => Declared,
): DeclaredTokens {
    const declarations: CSSDeclaration[] = [];
    const undeclared: CSSUndeclared[] = [];
    for (const token of permutation.tokens) {
        const declared = declare(token);
        if ("undeclared" in declared) undeclared.push(declared.undeclared);
        else declarations.push(...declared.declarations);
    }
    return { declarations, undeclared };
}

function declareToken(token: Token, options: CSSWriterOptions, getWriter: GetWriter): Declared {
    if (isSkipped(token, options)) return { undeclared: { token, reason: "skipped" } };
    const result = getWriter("components").writeToken(token);
    if (!result) return { undeclared: { token, reason: "no value" } };
    return { declarations: toDeclarations(token, result, options, getWriter) };
}

function toDeclarations(
    token: Token,
    result: CSSResult,
    options: CSSWriterOptions,
    getWriter: GetWriter,
): CSSDeclaration[] {
    const fallback = options.writeFallback?.(token, {
        value: result,
        rewrite: ({ colors = "components" }) => getWriter(colors).writeToken(token),
    });
    const declared = fallback?.value ?? result;
    const dependencies = fallback
        ? unique([...declared.dependencies, ...result.dependencies])
        : result.dependencies;
    const originalByProperty = new Map(splitByProperty(result.css));

    return splitByProperty(declared.css).map(([cssProperty, value]) => {
        const original = originalByProperty.get(cssProperty);
        const differs = fallback !== undefined && original !== undefined && original !== value;
        const supports = differs ? [{ condition: fallback.condition, value: original }] : undefined;
        const name = toCustomPropertyName(token.path, { ...options.naming, cssProperty });
        return toDeclaration({ token, name, cssProperty, value, supports, dependencies });
    });
}

function toDeclaration(fields: DeclarationFields): CSSDeclaration {
    const { token, name, cssProperty, value, supports, dependencies } = fields;
    return {
        token,
        name,
        ...(cssProperty && { cssProperty }),
        value,
        ...(supports && { supports }),
        dependencies,
    };
}

class ColorModeWriter {
    #colors: Colors;
    #options: CSSWriterOptions;
    #results = new WeakMap<Token, CSSResult | undefined>();

    constructor(colors: Colors, options: CSSWriterOptions) {
        this.#colors = colors;
        this.#options = options;
    }

    writeToken(token: Token): CSSResult | undefined {
        return getOrCompute(this.#results, token, () => this.#writeTokenUncached(token));
    }

    #writeTokenUncached(token: Token): CSSResult | undefined {
        const defaultValue = this.#writeDefaultValue(token);
        const { writeValue } = this.#options;
        if (!defaultValue || !writeValue) return defaultValue;

        const custom = writeValue(token, { value: defaultValue, write: this.#template });
        return toCSSResult(custom);
    }

    #writeDefaultValue(token: Token): CSSResult | undefined {
        if (token.resolvedValue === undefined) return undefined;

        const aliasTarget = token.getReferenceAt()?.pointsToWholeToken;
        if (aliasTarget && this.#isInlined(aliasTarget)) {
            const aliased = this.writeToken(aliasTarget);
            if (aliased) return aliased;
        }

        const dependencies: Token[] = [];
        const replaceReference = (ref: Reference, cssProperty?: keyof TypographyCSS) => {
            const target = ref.pointsToWholeToken;
            if (!target) return undefined;

            const referenceCSS = this.#writeReference(target, cssProperty);
            if (!referenceCSS) return undefined;

            dependencies.push(...referenceCSS.dependencies);
            return referenceCSS.replacement;
        };

        const css = toCSSValue(token, { replaceReference, colors: this.#colors });
        if (css === undefined) return undefined;
        return { css, dependencies: unique(dependencies) };
    }

    #writeReference(target: Token, cssProperty?: keyof TypographyCSS): ReferenceCSS | undefined {
        const result = this.writeToken(target);
        if (!result) return undefined;

        if (!this.#isInlined(target)) {
            const naming = { ...this.#options.naming, cssProperty };
            const customProperty = toCustomPropertyName(target.path, naming);
            return { replacement: { customProperty }, dependencies: [target] };
        }

        if (typeof result.css !== "string") return undefined;
        return { replacement: { css: result.css }, dependencies: result.dependencies };
    }

    #template: CSSTemplate = (strings, ...parts) => {
        const dependencies: Token[] = [];
        let css = strings[0] ?? "";

        parts.forEach((part, index) => {
            const partCSS = this.#writeTemplatePart(part);
            css += partCSS.css + (strings[index + 1] ?? "");
            dependencies.push(...partCSS.dependencies);
        });

        return { css, dependencies: unique(dependencies) };
    };

    #writeTemplatePart(part: CSSResult | Token | string | number): PartCSS {
        if (typeof part === "string" || typeof part === "number") {
            return { css: String(part), dependencies: [] };
        }

        if ("css" in part) {
            if (typeof part.css !== "string")
                throw new TypeError(exceptionMessages.typographyNotPlaceable);
            return { css: part.css, dependencies: part.dependencies };
        }

        if (part.type === "typography")
            throw new TypeError(exceptionMessages.typographyNotPlaceable);

        const reference = this.#writeReference(part);
        if (reference) {
            return { css: toCSSText(reference.replacement), dependencies: reference.dependencies };
        }

        const css = toCSSValue(part, { colors: this.#colors });
        if (typeof css !== "string") throw new TypeError(exceptionMessages.typographyNotPlaceable);
        return { css, dependencies: [] };
    }

    #isInlined(token: Token): boolean {
        return this.#options.references === "values" || isSkipped(token, this.#options);
    }
}

function isSkipped(token: Token, options: CSSWriterOptions): boolean {
    return options.skip?.(token) ?? false;
}

function splitByProperty(
    css: string | TypographyCSS,
): [cssProperty: keyof TypographyCSS | undefined, value: string][] {
    if (typeof css === "string") return [[undefined, css]];
    return Object.entries(css) as [keyof TypographyCSS, string][];
}

function toCSSText(replacement: Replacement): string {
    if ("customProperty" in replacement) return `var(${replacement.customProperty})`;
    return replacement.css;
}

function toCSSResult(answer: CSSResult | string | undefined): CSSResult | undefined {
    if (typeof answer === "string") return { css: answer, dependencies: [] };
    return answer;
}

function unique(tokens: readonly Token[]): readonly Token[] {
    return tokens.length < 2 ? tokens : [...new Set(tokens)];
}
