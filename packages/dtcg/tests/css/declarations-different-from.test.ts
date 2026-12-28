import { describe, expect, it } from "vitest";
import { type CSSWriterOptions, createCSSWriter } from "../../src/css.js";
import type { Input } from "../../src/index.js";
import { color, px, read, themed } from "./css-tokens.js";

const tokens = read({
    "tokens.resolver.json": {
        version: "2025.10",
        resolutionOrder: [
            {
                type: "set",
                name: "base",
                sources: [
                    {
                        surface: color("#ffffff"),
                        accent: color("#ff0000"),
                        button: color("{accent}"),
                        link: color("{button}"),
                    },
                ],
            },
            {
                type: "modifier",
                name: "mode",
                default: "light",
                contexts: {
                    light: [],
                    dark: [{ surface: color("#000000") }],
                    contrast: [{ surface: color("#000000"), accent: color("#ffff00") }],
                },
            },
            {
                type: "modifier",
                name: "brand",
                default: "plain",
                contexts: { plain: [], ocean: [{ accent: color("#0000ff") }] },
            },
        ],
    },
});

function different(input: Input, ...others: Input[]): string[] {
    return createCSSWriter()
        .getDeclarationsDifferentFrom(
            tokens.getPermutation(input),
            others.map((each) => tokens.getPermutation(each)),
        )
        .map(({ name, value }) => `${name}: ${value}`);
}

describe("getDeclarationsDifferentFrom", () => {
    it("gives what differs, and what refers to it through every step, in token order", () => {
        expect(different({ brand: "ocean" }, {})).toStrictEqual([
            "--accent: #0000ff",
            "--button: var(--accent)",
            "--link: var(--button)",
        ]);
    });

    it("counts only the tokens it's told to compare, and what refers to those", () => {
        const found = createCSSWriter().getDeclarationsDifferentFrom(
            tokens.getPermutation({ mode: "contrast" }),
            [tokens.getPermutation()],
            { compare: (token) => token.path === "accent" },
        );
        expect(found.map(({ name }) => name)).toStrictEqual(["--accent", "--button", "--link"]);
    });

    it("leaves out what refers to a difference when told to", () => {
        const found = createCSSWriter().getDeclarationsDifferentFrom(
            tokens.getPermutation({ brand: "ocean" }),
            [tokens.getPermutation()],
            { dependents: false },
        );
        expect(found.map(({ name }) => name)).toStrictEqual(["--accent"]);
    });

    it("gives what differs from any of them, so the defaults can undo another permutation", () => {
        expect(different({}, { mode: "dark" }, { brand: "ocean" })).toStrictEqual([
            "--surface: #ffffff",
            "--accent: #ff0000",
            "--button: var(--accent)",
            "--link: var(--button)",
        ]);
    });

    it("compares with a permutation that isn't the default", () => {
        expect(different({ mode: "contrast" }, { mode: "dark" })).toStrictEqual([
            "--accent: #ffff00",
            "--button: var(--accent)",
            "--link: var(--button)",
        ]);
    });

    it("gives nothing for the same permutation, or none to compare with", () => {
        expect(different({}, {})).toStrictEqual([]);
        expect(different({})).toStrictEqual([]);
    });

    it("gives a token the others don't have", () => {
        const added = themed({ gap: { $type: "number", $value: 8 } }, { shade: color("#111111") });
        const dark = added.getPermutation({ mode: "dark" });
        const found = createCSSWriter().getDeclarationsDifferentFrom(dark, [
            added.getPermutation(),
        ]);
        expect(found.map(({ name }) => name)).toStrictEqual(["--shade"]);
    });

    it("gives a line whose fallback is the same but whose supported value differs", () => {
        const p3 = { colorSpace: "display-p3", components: [1, 0, 0], hex: "#ff0000" };
        const wide = themed(
            { brand: color(p3) },
            { brand: color({ ...p3, components: [0, 1, 0] }) },
        );
        const writeFallback: CSSWriterOptions["writeFallback"] = (_token, { rewrite }) => {
            const hex = rewrite({ colors: "hex" });
            return hex && { value: hex, condition: "(color: color(display-p3 1 1 1))" };
        };
        const found = createCSSWriter({ writeFallback }).getDeclarationsDifferentFrom(
            wide.getPermutation({ mode: "dark" }),
            [wide.getPermutation()],
        );
        expect(found.map(({ name }) => name)).toStrictEqual(["--brand"]);
    });

    it("gives only the parts of a typography token that differ, and every part of one that refers to it", () => {
        const heading = (size: number) => ({
            $type: "typography",
            $value: {
                fontFamily: "Georgia",
                fontSize: px(size),
                fontWeight: 700,
                letterSpacing: px(0),
                lineHeight: 1.2,
            },
        });
        const type = themed(
            { heading: heading(32), title: { $type: "typography", $value: "{heading}" } },
            { heading: heading(24) },
        );
        const names = (dependents: boolean) =>
            createCSSWriter()
                .getDeclarationsDifferentFrom(
                    type.getPermutation({ mode: "dark" }),
                    [type.getPermutation()],
                    { dependents },
                )
                .map(({ name }) => name);
        expect(names(false)).toStrictEqual(["--heading-font-size"]);
        expect(names(true)).toStrictEqual([
            "--heading-font-size",
            "--title-font-family",
            "--title-font-size",
            "--title-font-weight",
            "--title-letter-spacing",
            "--title-line-height",
        ]);
    });
});
