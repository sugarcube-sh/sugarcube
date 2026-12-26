import { describe, expect, it } from "vitest";
import {
    type CSSBlock,
    type CSSBlockInput,
    type CSSWriterOptions,
    getCSSBlocks,
    toCSS,
    createCSSWriter,
} from "../../src/css.js";
import { PermutationError } from "../../src/index.js";
import { color, px, read, themed } from "./css-tokens.js";

const palette = {
    color: {
        $type: "color",
        ink: { $value: "#111111" },
        paper: { $value: "#ffffff" },
        text: { $value: "{color.ink}" },
        quote: { $value: "{color.text}" },
    },
    gap: { $type: "dimension", $value: px(8) },
};
const tokens = themed(palette, { color: { ink: { $value: "#eeeeee" } } });

const root = { input: {}, selector: ":root" };
const dark = { input: { mode: "dark" }, selector: '[data-mode="dark"]' };

function written(block: CSSBlock | undefined): string[] {
    return block?.ruleDeclarations.map(({ name, value }) => `${name}: ${value}`) ?? [];
}

describe("getCSSBlocks", () => {
    it("writes a first block in full", () => {
        const [first] = getCSSBlocks(tokens, [root]);
        expect(written(first)).toStrictEqual([
            "--color-ink: #111111",
            "--color-paper: #ffffff",
            "--color-text: var(--color-ink)",
            "--color-quote: var(--color-text)",
            "--gap: 8px",
        ]);
    });

    it("writes only what differs from an earlier block reaching it, then what refers to that, through every step", () => {
        const [, later] = getCSSBlocks(tokens, [root, dark]);
        expect(written(later)).toStrictEqual([
            "--color-ink: #eeeeee",
            "--color-text: var(--color-ink)",
            "--color-quote: var(--color-text)",
        ]);
    });

    it("writes only what differs when told not to write what refers to it again", () => {
        const [, later] = getCSSBlocks(tokens, [root, { ...dark, redeclare: false }]);
        expect(written(later)).toStrictEqual(["--color-ink: #eeeeee"]);
    });

    it("writes again what a value names through write, not only through a reference", () => {
        const mixed = themed(
            { ...palette, shade: color("#000000") },
            { color: { ink: { $value: "#eeeeee" } } },
        );
        const ink = mixed.getPermutation().getToken("color.ink");
        const writer = createCSSWriter({
            writeValue: (token, { value, write }) =>
                token.path === "shade" && ink
                    ? write`color-mix(in oklch, ${ink} 50%, black)`
                    : value,
        });
        const [, later] = getCSSBlocks(mixed, [root, dark], { writer });
        expect(written(later)).toContain(
            "--shade: color-mix(in oklch, var(--color-ink) 50%, black)",
        );
    });

    it("gives each block the declarations of the theme its input names, from the writer", () => {
        const writer = createCSSWriter();
        const [, later] = getCSSBlocks(tokens, [root, dark], { writer });
        expect(later?.declarations).toBe(
            writer.getDeclarations(tokens.getPermutation({ mode: "dark" })).declarations,
        );
    });

    it("throws the read's PermutationError for an input naming a theme the tokens don't have", () => {
        expect(() => getCSSBlocks(tokens, [{ input: { mode: "dim" }, selector: ".dim" }])).toThrow(
            PermutationError,
        );
    });

    describe("which earlier blocks reach a later one", () => {
        const inFull = createCSSWriter().getDeclarations(tokens.getPermutation(dark.input))
            .declarations.length;
        const reachedBy = (earlier: Partial<CSSBlockInput>, later: Partial<CSSBlockInput>) => {
            const [, block] = getCSSBlocks(tokens, [
                { ...root, ...earlier },
                { ...dark, selector: ".later", ...later },
            ]);
            return written(block).length < inFull;
        };

        it("is reached by :root, since custom properties inherit from it", () => {
            expect(reachedBy({ selector: ":root" }, { selector: ".theme" })).toBe(true);
        });

        it("is reached by html, the same element as :root", () => {
            expect(reachedBy({ selector: "html" }, { selector: ".theme" })).toBe(true);
            expect(reachedBy({ selector: "html.light" }, { selector: ".theme" })).toBe(false);
        });

        it("is reached by a block naming every selector it has", () => {
            expect(reachedBy({ selector: [".a", ".b"] }, { selector: ".a" })).toBe(true);
            expect(reachedBy({ selector: ".a" }, { selector: [".a", ".b"] })).toBe(false);
        });

        it("is not reached by another selector, so it is written in full", () => {
            expect(reachedBy({ selector: ".a" }, { selector: ".b" })).toBe(false);
        });

        it("is reached by a block with no at-rule, or the same ones", () => {
            expect(reachedBy({}, { atRules: ["@media (min-width: 640px)"] })).toBe(true);
            expect(
                reachedBy(
                    { atRules: ["@media print"] },
                    { selector: ":root", atRules: ["@media print"] },
                ),
            ).toBe(true);
        });

        it("is reached by a media query every screen it covers also matches", () => {
            const min = (width: number) => [`@media (min-width: ${width}px)`];
            expect(reachedBy({ atRules: min(640) }, { atRules: min(1024) })).toBe(true);
            expect(reachedBy({ atRules: min(1024) }, { atRules: min(640) })).toBe(false);
            expect(reachedBy({ atRules: min(640) }, {})).toBe(false);
        });

        it("is not reached when it cannot be sure, so it is written in full", () => {
            expect(reachedBy({ atRules: ["@media print"] }, { atRules: ["@media screen"] })).toBe(
                false,
            );
            expect(
                reachedBy(
                    { atRules: ["@media (min-width: 640px)", "@supports (color: red)"] },
                    { atRules: ["@media (min-width: 1024px)"] },
                ),
            ).toBe(false);
        });
    });

    describe("@supports", () => {
        const p3 = { colorSpace: "display-p3", components: [1, 0, 0], hex: "#ff0000" };
        const writeFallback: CSSWriterOptions["writeFallback"] = (token, { rewrite }) => {
            const hex = token.type === "color" ? rewrite({ colors: "hex" }) : undefined;
            return hex && { value: hex, condition: "(color: color(display-p3 1 1 1))" };
        };
        const wide = themed(
            { brand: color(p3) },
            { brand: color({ ...p3, components: [0, 1, 0], hex: "#ff0000" }) },
        );

        it("writes a line again only under @supports when only what is supported changes", () => {
            const [first, later] = getCSSBlocks(wide, [root, dark], {
                writer: createCSSWriter({ writeFallback }),
            });
            expect(first?.supportsDeclarations.map(({ name }) => name)).toStrictEqual(["--brand"]);
            expect(written(later)).toStrictEqual([]);
            expect(later?.supportsDeclarations.map(({ supports }) => supports)).toStrictEqual([
                [
                    {
                        condition: "(color: color(display-p3 1 1 1))",
                        value: "color(display-p3 0 1 0)",
                    },
                ],
            ]);
        });
    });
});

describe("getCSSBlocks, the modifiers a block's input names", () => {
    const brands = read({
        "tokens.resolver.json": {
            version: "2025.10",
            resolutionOrder: [
                { type: "set", name: "base", sources: [{ $ref: "base.json" }] },
                {
                    type: "modifier",
                    name: "mode",
                    default: "light",
                    contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                },
                {
                    type: "modifier",
                    name: "brand",
                    default: "a",
                    contexts: { a: [], b: [{ $ref: "b.json" }] },
                },
            ],
        },
        "base.json": {
            surface: color("#ffffff"),
            primary: color("#ff0000"),
            button: color("{primary}"),
        },
        "dark.json": { surface: color("#000000"), primary: color("#880000") },
        "b.json": { primary: color("#ff0000") },
    });
    const block = (input: Record<string, string>, selector: string) => ({ input, selector });
    const rootBlock = block({}, ":root");
    const darkBlock = block({ mode: "dark" }, '[data-mode="dark"]');

    describe("a block whose input names some modifiers stacks with the others", () => {
        it.for([
            [
                "writes every token its modifiers provide a value for, even when it equals the default, when another block that might apply says otherwise, and what refers to it",
                "brand",
            ],
            ["matches its modifiers' names as inputs are matched, in any case", "Brand"],
        ] as const)("%s", ([, modifier]) => {
            const [, , brand] = getCSSBlocks(brands, [
                rootBlock,
                darkBlock,
                block({ [modifier]: "b" }, '[data-brand="b"]'),
            ]);
            expect(written(brand)).toStrictEqual([
                "--primary: #ff0000",
                "--button: var(--primary)",
            ]);
        });

        it("leaves the background to dark when the base is on html, so a brand on a dark page stays dark", () => {
            const [, , brand] = getCSSBlocks(brands, [
                block({}, "html"),
                darkBlock,
                block({ brand: "b" }, '[data-brand="b"]'),
            ]);
            expect(written(brand)).toStrictEqual([
                "--primary: #ff0000",
                "--button: var(--primary)",
            ]);
        });

        it("writes the default's values for its modifier where another block changed them, so a light section in a dark page is light", () => {
            const [, , lightBlock] = getCSSBlocks(brands, [
                rootBlock,
                darkBlock,
                block({ mode: "light" }, '[data-mode="light"]'),
            ]);
            expect(written(lightBlock)).toStrictEqual([
                "--surface: #ffffff",
                "--primary: #ff0000",
                "--button: var(--primary)",
            ]);
        });

        it("writes the default's values for its modifier when listed before the block that changed them", () => {
            const [, lightBlock] = getCSSBlocks(brands, [
                rootBlock,
                block({ mode: "light" }, '[data-mode="light"]'),
                darkBlock,
            ]);
            expect(written(lightBlock)).toStrictEqual([
                "--surface: #ffffff",
                "--primary: #ff0000",
                "--button: var(--primary)",
            ]);
        });

        it("writes what a combined block's modifiers provide values for, so it wins over either alone", () => {
            const [, , , both] = getCSSBlocks(brands, [
                rootBlock,
                darkBlock,
                block({ brand: "b" }, '[data-brand="b"]'),
                block({ mode: "dark", brand: "b" }, '[data-mode="dark"][data-brand="b"]'),
            ]);
            expect(written(both)).toStrictEqual([
                "--surface: #000000",
                "--primary: #ff0000",
                "--button: var(--primary)",
            ]);
        });
    });

    describe("a block whose input names every modifier stands alone", () => {
        it("writes every value another block that might apply contradicts", () => {
            const [, , brand] = getCSSBlocks(brands, [
                block({ mode: "light", brand: "a" }, ":root"),
                block({ mode: "dark", brand: "a" }, '[data-mode="dark"]'),
                block({ mode: "light", brand: "b" }, '[data-brand="b"]'),
            ]);
            expect(written(brand)).toStrictEqual([
                "--surface: #ffffff",
                "--primary: #ff0000",
                "--button: var(--primary)",
            ]);
        });
    });

    describe("a token that both modes and brands change", () => {
        const shared = read({
            "tokens.resolver.json": {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "base.json" }] },
                    {
                        type: "modifier",
                        name: "mode",
                        default: "light",
                        contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                    },
                    {
                        type: "modifier",
                        name: "brand",
                        default: "none",
                        contexts: {
                            none: [],
                            bold: [{ $ref: "bold.json" }],
                            plain: [{ $ref: "plain.json" }],
                        },
                    },
                ],
            },
            "base.json": {
                surface: color("#ffffff"),
                accent: color("#4444ee"),
                logo: color("#999999"),
                badge: color("#999999"),
            },
            "dark.json": { surface: color("#000000"), accent: color("#11bbdd") },
            "bold.json": {
                accent: color("#ff6600"),
                logo: color("#ff6600"),
                badge: color("#ff6600"),
            },
            "plain.json": { logo: color("#0018f0") },
        });
        const boldBlock = block({ brand: "bold" }, '[data-brand="bold"]');

        it("is left out of a brand that doesn't write it, so the brand keeps the mode's value on a dark page", () => {
            const [, , , plain] = getCSSBlocks(shared, [
                rootBlock,
                darkBlock,
                boldBlock,
                block({ brand: "plain" }, '[data-brand="plain"]'),
            ]);
            expect(written(plain)).toStrictEqual(["--logo: #0018f0", "--badge: #999999"]);
        });

        it("writes the default for a token another brand changes, when listed before that brand, so it can sit inside it", () => {
            const [, , plain] = getCSSBlocks(shared, [
                rootBlock,
                darkBlock,
                block({ brand: "plain" }, '[data-brand="plain"]'),
                boldBlock,
            ]);
            expect(written(plain)).toStrictEqual(["--logo: #0018f0", "--badge: #999999"]);
        });

        it("is left out of the default mode's block, which writes back only what modes alone change", () => {
            const [, , , light] = getCSSBlocks(shared, [
                rootBlock,
                darkBlock,
                boldBlock,
                block({ mode: "light" }, '[data-mode="light"]'),
            ]);
            expect(written(light)).toStrictEqual(["--surface: #ffffff"]);
        });
    });

    it("still skips a value a theme restates that no other block disputes", () => {
        const restating = themed(
            { surface: color("#ffffff"), gap: { $type: "dimension", $value: px(8) } },
            { surface: color("#000000"), gap: { $type: "dimension", $value: px(8) } },
        );
        const [, later] = getCSSBlocks(restating, [rootBlock, darkBlock]);
        expect(written(later)).toStrictEqual(["--surface: #000000"]);
    });
});

describe("getCSSBlocks, a block with a group", () => {
    const rootBlock = () => ({ input: {}, selector: ":root" });
    const looks = themed(
        {
            color: { surface: color("#112244"), text: color("#111111") },
            border: { card: color("{color.surface}") },
            size: {
                sm: { $type: "dimension", $value: px(8) },
                md: { $type: "dimension", $value: px(16) },
            },
        },
        {
            color: { surface: color("#ffccdd") },
            size: { sm: { $type: "dimension", $value: px(10) } },
        },
    );
    const only = (group: string | string[], selector = '[data-mode="dark"]') => ({
        input: { mode: "dark" },
        selector,
        group,
    });

    it("writes only the group's tokens, and all of them when no earlier block reaches it", () => {
        const [colors] = getCSSBlocks(looks, [only("color")]);
        expect(written(colors)).toStrictEqual([
            "--color-surface: #ffccdd",
            "--color-text: #111111",
        ]);
    });

    it("writes what changes in each group when given several, and what refers to it", () => {
        const [, both] = getCSSBlocks(looks, [rootBlock(), only(["color", "border"])]);
        expect(written(both)).toStrictEqual([
            "--color-surface: #ffccdd",
            "--border-card: var(--color-surface)",
        ]);
    });

    it("leaves out what refers to a change from outside the group", () => {
        const [, colors] = getCSSBlocks(looks, [rootBlock(), only("color")]);
        expect(written(colors)).toStrictEqual(["--color-surface: #ffccdd"]);
    });

    it("writes again what refers to a change another group's block makes, wherever that block is listed", () => {
        const [, , after] = getCSSBlocks(looks, [rootBlock(), only("color"), only("border")]);
        const [, before] = getCSSBlocks(looks, [rootBlock(), only("border"), only("color")]);
        expect(written(after)).toStrictEqual(["--border-card: var(--color-surface)"]);
        expect(written(before)).toStrictEqual(["--border-card: var(--color-surface)"]);
    });

    it("writes again what refers to a token outside the group that another block changes", () => {
        const [, , borders] = getCSSBlocks(looks, [
            { input: { mode: "light" }, selector: ".card", group: "border" },
            { input: { mode: "dark" }, selector: ".dark", group: "color" },
            { input: { mode: "light" }, selector: ".card", group: "border" },
        ]);
        expect(written(borders)).toStrictEqual(["--border-card: var(--color-surface)"]);
    });

    it("counts only what an earlier block with a group wrote as written", () => {
        const [, sizes] = getCSSBlocks(looks, [only("color"), only("size")]);
        expect(written(sizes)).toStrictEqual(["--size-sm: 10px", "--size-md: 16px"]);
    });

    it("writes nothing for a group the permutation doesn't have, or a token's path", () => {
        const [none, token] = getCSSBlocks(looks, [only("colour"), only("color.surface")]);
        expect(written(none)).toStrictEqual([]);
        expect(written(token)).toStrictEqual([]);
    });
});

describe("toCSS", () => {
    const blocks = getCSSBlocks(tokens, [
        root,
        {
            ...dark,
            selector: ['[data-mode="dark"]', ".dark"],
            atRules: ["@media screen", "@supports (color: red)"],
        },
    ]);

    it("writes each block as a rule, nested in its at-rules", () => {
        expect(toCSS(blocks)).toBe(
            [
                ":root {",
                "    --color-ink: #111111;",
                "    --color-paper: #ffffff;",
                "    --color-text: var(--color-ink);",
                "    --color-quote: var(--color-text);",
                "    --gap: 8px;",
                "}",
                "",
                "@media screen {",
                "    @supports (color: red) {",
                '        [data-mode="dark"],',
                "        .dark {",
                "            --color-ink: #eeeeee;",
                "            --color-text: var(--color-ink);",
                "            --color-quote: var(--color-text);",
                "        }",
                "    }",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("leaves out a block that writes nothing, and writes nothing for no blocks", () => {
        const css = toCSS(getCSSBlocks(tokens, [root, { ...root, selector: ".same" }]));
        expect(css).not.toContain(".same");
        expect(toCSS(getCSSBlocks(tokens, []))).toBe("");
    });
});
