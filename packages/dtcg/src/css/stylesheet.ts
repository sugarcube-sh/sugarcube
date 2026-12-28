import type { CSSDeclaration } from "./writer.js";

/** A rule in a stylesheet: a selector and the lines under it. */
export interface CSSRule {
    /** The selector, such as `'[data-mode="dark"]'`, or an array of them. */
    readonly selector: string | readonly string[];
    /**
     * The at-rules around the rule, outermost first.
     *
     * For example, `["@media (min-width: 640px)"]`.
     */
    readonly atRules?: readonly string[];
    /**
     * The lines the rule has.
     *
     * Take them from a {@link CSSWriter}, or write your own, such as
     * `{ name: "color-scheme", value: "dark" }`.
     */
    readonly declarations: readonly Pick<CSSDeclaration, "name" | "value" | "supports">[];
}

/**
 * Writes rules as a stylesheet.
 *
 * A rule with no lines is left out. If no rule has any, it returns `""`.
 *
 * @param rules - The rules, in the order they go in the stylesheet.
 *
 * @example
 * // Light under :root, and what dark changes under .dark
 * const writer = createCSSWriter();
 * toCSS([
 *     { selector: ":root", declarations: writer.getDeclarations(light).declarations },
 *     { selector: ".dark", declarations: writer.getDeclarationsDifferentFrom(dark, [light]) },
 * ])
 * // =>
 * // :root {
 * //     --color-blue-500: rgb(51 102 204);
 * //     --color-blue-300: rgb(102 153 255);
 * //     --color-primary: var(--color-blue-500);
 * //     --button-background: var(--color-primary);
 * // }
 * //
 * // .dark {
 * //     --color-primary: var(--color-blue-300);
 * //     --button-background: var(--color-primary);
 * // }
 */
export function toCSS(rules: readonly CSSRule[]): string {
    const written = rules.filter(({ declarations }) => declarations.length > 0).map(writeRule);
    return written.length === 0 ? "" : `${written.join("\n\n")}\n`;
}

function writeRule({ selector, atRules = [], declarations }: CSSRule): string {
    const linesByCondition = new Map<string, { name: string; value: string }[]>();
    for (const { name, supports = [] } of declarations) {
        for (const { condition, value } of supports) {
            const lines = linesByCondition.get(condition);
            if (lines) lines.push({ name, value });
            else linesByCondition.set(condition, [{ name, value }]);
        }
    }
    const css = [
        writeLines(selector, declarations),
        ...[...linesByCondition].map(
            ([condition, lines]) =>
                `@supports ${condition} {\n${indent(writeLines(selector, lines))}\n}`,
        ),
    ].join("\n\n");
    return atRules.reduceRight((inner, atRule) => `${atRule} {\n${indent(inner)}\n}`, css);
}

function writeLines(selector: CSSRule["selector"], lines: CSSRule["declarations"]): string {
    const written = lines.map(({ name, value }) => `    ${name}: ${value};`);
    return `${[selector].flat().join(",\n")} {\n${written.join("\n")}\n}`;
}

function indent(css: string): string {
    return css
        .split("\n")
        .map((line) => (line ? `    ${line}` : line))
        .join("\n");
}
