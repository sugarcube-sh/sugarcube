import { describe, expect, it } from "vitest";
import { PermutationError } from "@sugarcube-sh/dtcg";
import {
    type CSSBlock,
    type CSSBlockInput,
    getCSSBlocks,
} from "../src/shared/css/blocks/blocks.js";
import { read } from "./css-tokens.js";

const files = {
    "tokens.resolver.json": {
        version: "2025.10",
        resolutionOrder: [
            {
                type: "set",
                name: "base",
                sources: [
                    {
                        color: {
                            $type: "color",
                            background: { $value: "#ffffff" },
                            accent: { $value: "#0000ff" },
                            button: { $value: "{color.accent}" },
                        },
                        font: { $type: "fontFamily", body: { $value: "Georgia" } },
                    },
                ],
            },
            {
                type: "modifier",
                name: "mode",
                default: "light",
                contexts: { light: [], dark: [{ color: { background: { $value: "#000000" } } }] },
            },
            {
                type: "modifier",
                name: "brand",
                default: "plain",
                contexts: {
                    plain: [],
                    ocean: [{ color: { accent: { $value: "#00ffff" } } }],
                    forest: [{ color: { accent: { $value: "#008000" } } }],
                },
            },
        ],
    },
};
const tokens = read(files);

const base = { input: {}, selector: ".app" };
const dark = { input: { mode: "dark" }, selector: ".dark" };
const ocean = { input: { brand: "ocean" }, selector: ".ocean" };
const everything = ["--color-background", "--color-accent", "--color-button", "--font-body"];

function names(block: CSSBlock | undefined): string[] {
    return block?.declarations.map(({ name }) => name) ?? [];
}

function lastOf(blocks: CSSBlockInput[]): string[] {
    return names(getCSSBlocks(tokens, blocks).at(-1));
}

describe("redeclare", () => {
    it("writes everything when left out and the defaults may not be on the page", () => {
        expect(lastOf([base, dark, ocean])).toStrictEqual(everything);
    });

    it('writes only what the context changes with "none"', () => {
        expect(lastOf([base, dark, { ...ocean, redeclare: "none" }])).toStrictEqual([
            "--color-accent",
        ]);
    });

    it.each([".app", ":where(:root)", ":root, .light", ":host", "body"])(
        'adds what refers to it with "dependents", with the defaults on %s',
        (selector) => {
            const blocks = [{ ...base, selector }, dark, { ...ocean, redeclare: "dependents" }];
            expect(lastOf(blocks as CSSBlockInput[])).toStrictEqual([
                "--color-accent",
                "--color-button",
            ]);
        },
    );

    it('writes everything with "all", even after :root', () => {
        const root = { ...base, selector: ":root" };
        expect(lastOf([root, { ...ocean, redeclare: "all" }])).toStrictEqual(everything);
    });

    it("counts a block naming a default context as the defaults", () => {
        const light = { input: { mode: "light" }, selector: ".app" };
        expect(lastOf([light, { ...ocean, redeclare: "dependents" }])).toStrictEqual([
            "--color-accent",
            "--color-button",
        ]);
    });

    it.each([
        ["before it", (block: CSSBlockInput) => [base, block]],
        ["after it", (block: CSSBlockInput) => [block, base]],
        ["in another file", (block: CSSBlockInput) => [{ ...base, file: "base.css" }, block]],
        [
            "in a media query",
            (block: CSSBlockInput) => [{ ...base, atRules: ["@media print"] }, block],
        ],
        ["only for some groups", (block: CSSBlockInput) => [{ ...base, group: "font" }, block]],
        ["not listed", (block: CSSBlockInput) => [block]],
    ])("compares with the tokens' defaults, with the default block %s", (_, list) => {
        const written = (redeclare: "none" | "dependents") => {
            const block = { ...ocean, redeclare };
            const blocks = list(block);
            return names(getCSSBlocks(tokens, blocks)[blocks.indexOf(block)]);
        };
        expect(written("none")).toStrictEqual(["--color-accent"]);
        expect(written("dependents")).toStrictEqual(["--color-accent", "--color-button"]);
    });

    it.each(["none", "dependents"] as const)(
        'writes everything in the block of the defaults, even with "%s"',
        (redeclare) => {
            const light = { input: { mode: "light" }, selector: ".light", redeclare };
            for (const blocks of [
                [{ ...base, redeclare }, ocean],
                [light, { ...base, redeclare }],
                [light, ocean],
            ]) {
                const defaults = blocks.find(({ selector }) => selector === ".app") ?? light;
                const written = getCSSBlocks(tokens, blocks)[blocks.indexOf(defaults)];
                expect(names(written)).toStrictEqual(everything);
            }
        },
    );

    it("writes every group of the defaults when they're in a block each", () => {
        const light = { input: { mode: "light" }, selector: ":root", redeclare: "none" } as const;
        const blocks = getCSSBlocks(tokens, [
            { ...light, group: "color" },
            { ...light, group: "font" },
        ]);
        expect(blocks.flatMap(names)).toStrictEqual(everything);
    });

    it("writes a value that differs from the defaults, even when an earlier block has it", () => {
        const darkOcean = { input: { mode: "dark", brand: "ocean" }, selector: ".x" };
        expect(
            lastOf([base, { ...dark, selector: ":root" }, { ...darkOcean, redeclare: "none" }]),
        ).toStrictEqual(["--color-background", "--color-accent"]);
    });

    it("throws when the read didn't build the defaults", () => {
        const onlyOcean = read(files, { inputs: [{ brand: "ocean" }] });
        expect(() => getCSSBlocks(onlyOcean, [{ ...ocean, redeclare: "none" }])).toThrow(
            PermutationError,
        );
        expect(names(getCSSBlocks(onlyOcean, [ocean])[0])).toStrictEqual(everything);
    });

    it("restores a default another block changes", () => {
        const light = { input: { mode: "light" }, selector: ".light" };
        expect(lastOf([base, dark, ocean, { ...light, redeclare: "dependents" }])).toStrictEqual([
            "--color-background",
        ]);
    });
});

describe("standsAlone", () => {
    const root = { ...base, selector: ":root" };
    const standAlone = (blocks: CSSBlockInput[]) =>
        getCSSBlocks(tokens, blocks).map((block) => block.standsAlone);

    it("is true for a block that writes everything, as no other is sure to be on the page", () => {
        expect(standAlone([base, ocean])).toStrictEqual([true, true]);
        expect(standAlone([root, { ...ocean, redeclare: "all" }])).toStrictEqual([true, true]);
    });

    it("is false for a block that leaves out what an earlier one has", () => {
        expect(standAlone([root, ocean])).toStrictEqual([true, false]);
        expect(standAlone([base, { ...ocean, redeclare: "none" }])).toStrictEqual([true, false]);
    });

    it("is true when the earlier block has none of its groups", () => {
        const colors = { ...ocean, group: "color" };
        const fonts = { ...ocean, group: "font" };
        expect(standAlone([base, colors, fonts, fonts])).toStrictEqual([true, true, true, false]);
    });
});

describe("blocks in different files", () => {
    const root = { ...base, selector: ":root", file: "base.css" };
    const inOwnFile = { ...ocean, file: "ocean.css" };

    it("are each written as if the other files weren't there", () => {
        expect(lastOf([root, inOwnFile])).toStrictEqual(everything);
        const forest = { input: { brand: "forest" }, selector: ":root", file: "forest.css" };
        const alone = getCSSBlocks(tokens, [forest]);
        expect(lastOf([root, { ...inOwnFile, selector: ":root" }, forest])).toStrictEqual(
            names(alone[0]),
        );
    });

    it('go on top of the defaults in another file with "dependents"', () => {
        expect(lastOf([root, { ...inOwnFile, redeclare: "dependents" }])).toStrictEqual([
            "--color-accent",
            "--color-button",
        ]);
    });

    it('restore a default a third file changes with "dependents"', () => {
        const plain = { input: { brand: "plain" }, selector: ".plain", file: "plain.css" };
        expect(lastOf([root, inOwnFile, { ...plain, redeclare: "dependents" }])).toStrictEqual([
            "--color-accent",
            "--color-button",
        ]);
    });
});
