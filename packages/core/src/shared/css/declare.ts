import {
    type DesignTokens,
    type Input,
    type Permutation,
    PermutationError,
    type Token,
} from "@sugarcube-sh/dtcg";
import { type CSSDeclarations, type CSSWriter, createCSSWriter } from "@sugarcube-sh/dtcg/css";
import type { PermutationConfig, InternalConfig } from "../../types/config.js";
import { type ListedPermutation, listPermutations } from "../combinations.js";
import type { AnyDiagnostic } from "../../types/diagnostics.js";
import {
    type TokenProblem,
    createTokenProblem,
    createDiagnostic,
    locateProblems,
} from "../diagnostics.js";
import { findGroupProblems, getPathsInGroup } from "./groups.js";
import { findFallbacks } from "./polyfill.js";
import { getRedeclare, needsDefaults } from "./redeclare.js";
import { findTextZoomProblems } from "./text-zoom.js";
import { createCSSWriterOptions } from "./writer-options.js";

export interface DeclaredPermutation extends ListedPermutation {
    permutation: Permutation;
    path: string;
    declared: CSSDeclarations;
    pathsInGroup?: ReadonlySet<string>;
}

/**
 * The CSS variables each permutation in the config declares.
 *
 * `entries` are in the config's order, with each one's selector and file.
 * `diagnostics` has the problems from reading the tokens and from declaring the variables.
 */
export interface Declarations {
    tokens: DesignTokens;
    writer: CSSWriter;
    entries: DeclaredPermutation[];
    diagnostics: AnyDiagnostic[];
}

/**
 * Finds the CSS variables each permutation in the config declares.
 *
 * Both `emitCSS` and `getUtilityTokens` use the result.
 * A modifier with no default and no `permutations` in the config declares nothing. Nor does a
 * resolver with no tokens and no other error, which is a `no-tokens` error.
 * An entry whose input doesn't fit the resolver declares nothing; the read reports it.
 *
 * @param tokens - The design tokens read with `createReadOptions`.
 * @param config - The config with its defaults.
 *
 * @example
 * declare(tokens, config).entries.map(({ selector }) => selector)
 * // => [":root", '[data-mode="dark"]']
 */
export function declare(tokens: DesignTokens, config: InternalConfig): Declarations {
    const polyfill = config.variables.transforms.colorFallbackStrategy === "polyfill";
    const deprecated = polyfill
        ? [createDiagnostic("option-deprecated", { option: 'colorFallbackStrategy: "polyfill"' })]
        : [];
    const { options, writer } = getWriter(tokens, config);
    const empty = findNoTokens(tokens);
    if (empty) {
        return {
            tokens,
            writer,
            entries: [],
            diagnostics: [...tokens.diagnostics, empty, ...deprecated],
        };
    }
    const configured = config.variables.permutations ?? [];
    const required =
        configured.length === 0 || needsDefaults(config) ? findDefaultRequired(tokens) : undefined;
    if (required) {
        return {
            tokens,
            writer,
            entries: [],
            diagnostics: [
                ...tokens.diagnostics.filter((each) => !isAboutAddedInput(each, configured)),
                required,
                ...deprecated,
            ],
        };
    }

    const entries = getDeclaredPermutations(tokens, config, configured, writer);
    const permutations = [...new Set(entries.map(({ permutation }) => permutation))];
    const declarations = permutations.map((permutation) => writer.getDeclarations(permutation));

    return {
        tokens,
        writer,
        entries,
        diagnostics: [
            ...tokens.diagnostics,
            ...deprecated,
            ...findDefaultsNotFirst(entries),
            ...findGroupProblems(entries, findPermutation(tokens, {})),
            ...locateProblems(tokens, [
                ...findTextZoomProblems(
                    permutations,
                    config.variables.transforms.fluid,
                    tokens.parseOptions,
                ),
                ...(polyfill ? findMissingHex(declarations, options.skip) : []),
                ...findSameVariableNames(declarations),
            ]),
        ],
    };
}

interface ConfigWriter {
    options: ReturnType<typeof createCSSWriterOptions>;
    writer: CSSWriter;
}

const writers = new WeakMap<InternalConfig, ConfigWriter>();

function getWriter(tokens: DesignTokens, config: InternalConfig): ConfigWriter {
    const existing = writers.get(config);
    if (existing) return existing;
    const options = createCSSWriterOptions(tokens, config);
    const created = { options, writer: createCSSWriter(options) };
    writers.set(config, created);
    return created;
}

function getDeclaredPermutations(
    tokens: DesignTokens,
    config: InternalConfig,
    configured: readonly PermutationConfig[],
    writer: CSSWriter,
): DeclaredPermutation[] {
    if (configured.length === 0) {
        const base = tokens.permutations.filter(({ isDefault }) => isDefault);
        const overrides = tokens.permutations.filter(({ isDefault }) => !isDefault);
        return [...base, ...overrides].map((permutation) => {
            const input = permutation.changedInput;
            return {
                permutation,
                selector: toSelector(input),
                input,
                path: config.variables.path,
                redeclare: getRedeclare(config),
                declared: writer.getDeclarations(permutation),
            };
        });
    }
    return listPermutations(configured, tokens).flatMap((listed) => {
        const permutation = findPermutation(tokens, listed.input);
        if (!permutation) return [];
        return [
            {
                ...listed,
                permutation,
                path: listed.path ?? config.variables.path,
                redeclare: getRedeclare(config, listed),
                declared: writer.getDeclarations(permutation),
                ...(listed.group !== undefined && {
                    pathsInGroup: getPathsInGroup(permutation, listed.group),
                }),
            },
        ];
    });
}

function findDefaultsNotFirst(toWrite: DeclaredPermutation[]): AnyDiagnostic[] {
    return [...new Set(toWrite.map(({ path }) => path))].flatMap((file) => {
        const fileEntries = toWrite.filter(({ path }) => path === file);
        const [first] = fileEntries;
        const base = fileEntries.find(({ permutation }) => permutation.isDefault);
        if (!first || !base || base === first) return [];
        const selector = formatSelector(base.selector);
        const after = formatSelector(first.selector);
        return [createDiagnostic("default-not-first", { file, selector, after })];
    });
}

export function formatSelector(selector: string | readonly string[]): string {
    return typeof selector === "string" ? selector : selector.join(", ");
}

function findPermutation(tokens: DesignTokens, input: Input): Permutation | undefined {
    try {
        return tokens.getPermutation(input);
    } catch (error) {
        if (error instanceof PermutationError) return undefined;
        throw error;
    }
}

function toSelector(input: Input): string {
    const [changed] = Object.entries(input);
    return changed ? `[data-${changed[0]}="${changed[1]}"]` : ":root";
}

function findNoTokens(tokens: DesignTokens): AnyDiagnostic | undefined {
    if (!tokens.resolver) return undefined;
    if (tokens.diagnostics.some(({ severity }) => severity === "error")) return undefined;
    if (tokens.permutations.some((permutation) => permutation.tokens.length > 0)) return undefined;
    const start = { line: 1, column: 1 };
    return {
        ...createDiagnostic("no-tokens", {}),
        span: {
            file: tokens.files[0] ?? tokens.entryFile,
            offset: 0,
            length: 0,
            start,
            end: start,
        },
    };
}

function findDefaultRequired(tokens: DesignTokens): AnyDiagnostic | undefined {
    const withoutDefault = (tokens.resolver?.modifiers ?? []).filter(
        (modifier) => modifier.default === undefined,
    );
    const [first] = withoutDefault;
    if (!first) return undefined;
    return {
        ...createDiagnostic("default-required", {
            modifiers: withoutDefault.map(({ name }) => name),
        }),
        span: first.span,
    };
}

function isAboutAddedInput(
    diagnostic: AnyDiagnostic,
    configured: readonly PermutationConfig[],
): boolean {
    return diagnostic.kind === "input-invalid" && diagnostic.detail.input >= configured.length;
}

function findMissingHex(
    declared: CSSDeclarations[],
    skip: (token: Token) => boolean,
): TokenProblem[] {
    const found = new Map<string, TokenProblem>();
    const declaredTokens = new Set(
        declared.flatMap(({ declarations }) => declarations.map(({ token }) => token)),
    );
    const missing = [...declaredTokens].flatMap((token) => findFallbacks(token, skip).missing);
    for (const { token, colorSpace } of missing) {
        const key = `${token.path}\u0000${colorSpace}`;
        if (!found.has(key))
            found.set(key, createTokenProblem(token, "fallback-missing", { colorSpace }));
    }
    return [...found.values()];
}

function findSameVariableNames(declared: CSSDeclarations[]): TokenProblem[] {
    const found = new Map<string, TokenProblem>();
    for (const { declarations: lines } of declared) {
        const first = new Map<string, string>();
        for (const { name, token } of lines) {
            const earlier = first.get(name);
            if (earlier === undefined) {
                first.set(name, token.path);
                continue;
            }
            const key = `${earlier}\u0000${token.path}`;
            if (earlier === token.path || found.has(key)) continue;
            const paths: [string, string] = [earlier, token.path];
            found.set(key, createTokenProblem(token, "same-variable-name", { name, paths }));
        }
    }
    return [...found.values()];
}
