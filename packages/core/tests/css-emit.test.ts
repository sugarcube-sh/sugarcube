import { type DesignTokens, readFromMemory } from "@sugarcube-sh/dtcg";
import { describe, expect, it } from "vitest";
import { fillDefaults } from "../src/node/config/normalize.js";
import { declare } from "../src/shared/css/declare.js";
import { emitCSS } from "../src/shared/css/emit.js";
import { generateCSS } from "../src/shared/css-from.js";
import type { InternalConfig } from "../src/types/config.js";
import type { AnyDiagnostic } from "../src/types/diagnostics.js";
import { createReadOptions } from "../src/shared/read-options.js";

type Variables = Parameters<typeof fillDefaults>[0]["variables"];

function built(tokens: DesignTokens, config: InternalConfig) {
    const declared = declare(tokens, config);
    const { files, diagnostics } = emitCSS(declared, config);
    return { files, diagnostics: [...declared.diagnostics, ...diagnostics] };
}

function builtFor(files: Record<string, unknown>, variables: Variables = {}) {
    const config = fillDefaults({ variables: { path: "variables.css", ...variables } });
    const texts = Object.fromEntries(
        Object.entries(files).map(([path, json]) => [path, JSON.stringify(json)]),
    );
    const tokens = readFromMemory({ files: texts }, createReadOptions(config));
    return built(tokens, config);
}

function filesFor(files: Record<string, unknown>, variables: Variables = {}) {
    return builtFor(files, variables).files;
}

function cssFor(files: Record<string, unknown>, variables: Variables = {}) {
    return filesFor(files, variables)[0]?.css;
}

const color = (value: unknown) => ({ $type: "color", $value: value });

describe("emitCSS", () => {
    it("keeps a set private when its settings are written beside the reference that names it", () => {
        const resolver = {
            version: "2025.10",
            sets: {
                palette: { sources: [{ $ref: "palette.json" }] },
                base: {
                    sources: [
                        {
                            $ref: "#/sets/palette",
                            $extensions: { "sh.sugarcube": { emit: false } },
                        },
                        { $ref: "semantic.json" },
                    ],
                },
            },
            resolutionOrder: [{ $ref: "#/sets/base" }],
        };
        expect(
            cssFor({
                "tokens.resolver.json": resolver,
                "palette.json": { rose: color("#e11d48") },
                "semantic.json": { brand: color("{rose}") },
            }),
        ).toBe([":root {", "    --brand: #e11d48;", "}", ""].join("\n"));
    });

    it("keeps a set private where a set around it is, unless a nearer setting says otherwise", () => {
        const resolver = {
            version: "2025.10",
            sets: {
                palette: { sources: [{ $ref: "palette.json" }] },
                accents: {
                    sources: [{ $ref: "accents.json" }],
                    $extensions: { "sh.sugarcube": { emit: true } },
                },
                base: {
                    sources: [
                        { $ref: "#/sets/palette" },
                        { $ref: "#/sets/accents" },
                        { $ref: "extras.json", $extensions: { "sh.sugarcube": { emit: true } } },
                    ],
                    $extensions: { "sh.sugarcube": { emit: false } },
                },
            },
            resolutionOrder: [
                { $ref: "#/sets/base" },
                { type: "set", name: "semantic", sources: [{ $ref: "semantic.json" }] },
            ],
        };
        expect(
            cssFor({
                "tokens.resolver.json": resolver,
                "palette.json": { rose: color("#e11d48") },
                "accents.json": { lime: color("#84cc16") },
                "extras.json": { mint: color("#10b981") },
                "semantic.json": { brand: color("{rose}"), accent: color("{lime}") },
            }),
        ).toBe(
            [
                ":root {",
                "    --lime: #84cc16;",
                "    --mint: #10b981;",
                "    --brand: #e11d48;",
                "    --accent: var(--lime);",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("writes var() for an alias to a token with a variable, and the value for one without", () => {
        const resolver = {
            version: "2025.10",
            resolutionOrder: [
                {
                    type: "set",
                    name: "palette",
                    sources: [{ $ref: "palette.json" }],
                    $extensions: { "sh.sugarcube": { emit: false } },
                },
                { type: "set", name: "semantic", sources: [{ $ref: "semantic.json" }] },
            ],
        };
        expect(
            cssFor({
                "tokens.resolver.json": resolver,
                "palette.json": { rose: color("#e11d48") },
                "semantic.json": {
                    brand: color("{rose}"),
                    danger: color("{brand}"),
                    space: { $type: "dimension", $value: { value: 4, unit: "px" } },
                },
            }),
        ).toBe(
            [
                ":root {",
                "    --brand: #e11d48;",
                "    --danger: var(--brand);",
                "    --space: 4px;",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("writes var() for a JSON Pointer to a whole value, as for a curly brace reference, and the value for one to a property", () => {
        const ink = { colorSpace: "srgb", components: [0.2, 0.2, 0.2], hex: "#333333" };
        expect(
            cssFor({
                "tokens.json": {
                    ink: color(ink),
                    text: color({ $ref: "#/ink/$value" }),
                    tint: color({
                        colorSpace: "srgb",
                        components: [{ $ref: "#/ink/$value/components/0" }, 1, 1],
                    }),
                    line: {
                        $type: "border",
                        $value: { color: ink, width: { value: 1, unit: "px" }, style: "solid" },
                    },
                    edge: {
                        $type: "border",
                        $value: {
                            color: { $ref: "#/line/$value/color" },
                            width: { value: 2, unit: "px" },
                            style: "dashed",
                        },
                    },
                },
            }),
        ).toBe(
            [
                ":root {",
                "    --ink: rgb(51 51 51);",
                "    --text: var(--ink);",
                "    --tint: rgb(51 255 255);",
                "    --line: 1px solid rgb(51 51 51);",
                "    --edge: 2px dashed rgb(51 51 51);",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("writes a color written as a hex string as that string, and a color object from its components", () => {
        const px = (value: number) => ({ value, unit: "px" });
        expect(
            cssFor({
                "tokens.json": {
                    brand: color("#E11D48"),
                    scrim: color("#00000080"),
                    converted: color({
                        colorSpace: "srgb",
                        components: [0.8824, 0.1137, 0.2824],
                        hex: "#e11d48",
                    }),
                    lift: {
                        $type: "shadow",
                        $value: {
                            color: "#00000033",
                            offsetX: px(0),
                            offsetY: px(1),
                            blur: px(2),
                            spread: px(0),
                        },
                    },
                },
            }),
        ).toBe(
            [
                ":root {",
                "    --brand: #E11D48;",
                "    --scrim: #00000080;",
                "    --converted: rgb(225.01 28.99 72.01);",
                "    --lift: 0px 1px 2px 0px #00000033;",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("hands back what reading found from declaring, not from writing", () => {
        const config = fillDefaults({ variables: { path: "variables.css" } });
        const files = { "tokens.json": JSON.stringify({ broken: color("#e11d4") }) };
        const tokens = readFromMemory({ files }, createReadOptions(config));
        const declared = declare(tokens, config);
        expect(declared.diagnostics).toStrictEqual(tokens.diagnostics);
        expect(emitCSS(declared, config).diagnostics).toStrictEqual([]);
        expect(tokens.diagnostics).not.toStrictEqual([]);
    });

    it("declares each permutation once, however many blocks write it", () => {
        const config = fillDefaults({
            variables: {
                path: "variables.css",
                permutations: [
                    {
                        input: { theme: "dark" },
                        selector: ":root",
                        atRule: "@media (prefers-color-scheme: dark)",
                    },
                    { input: { theme: "dark" }, selector: ".dark" },
                ],
            },
        });
        const files = {
            "tokens.resolver.json": JSON.stringify({
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "theme",
                        contexts: { light: [], dark: [] },
                        default: "light",
                    },
                ],
            }),
            "tokens.json": JSON.stringify({ ink: color("#111111") }),
        };
        const tokens = readFromMemory(
            { files, entryFile: "tokens.resolver.json" },
            createReadOptions(config),
        );
        const [first, second] = declare(tokens, config).entries;
        expect(first?.declarations).toHaveLength(1);
        expect(first?.declarations).toBe(second?.declarations);
    });

    describe("with a modifier that has no default and no permutations in the config", () => {
        const config = fillDefaults({ variables: { path: "variables.css" } });
        const files = {
            "tokens.resolver.json": JSON.stringify({
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "brand",
                        contexts: { house: [], ocean: [{ $ref: "ocean.json" }] },
                    },
                    {
                        type: "modifier",
                        name: "theme",
                        contexts: { light: [], dark: [] },
                        default: "light",
                    },
                ],
            }),
            "tokens.json": JSON.stringify({ brand: color("#e11d48") }),
            "ocean.json": JSON.stringify({ brand: color("#0ea5e9") }),
        };
        const tokens = readFromMemory(
            { files, entryFile: "tokens.resolver.json" },
            createReadOptions(config),
        );
        const declared = declare(tokens, config);
        const { files: written } = emitCSS(declared, config);
        const { diagnostics } = declared;

        it("declares and writes nothing, since nothing can go on :root", () => {
            expect(declared.entries).toStrictEqual([]);
            expect(written).toStrictEqual([]);
        });

        it("keeps where the read found it, the modifier in the resolver", () => {
            const [found] = diagnostics;
            expect(found?.span?.file).toBe("tokens.resolver.json");
        });

        it("says which modifier needs a default", () => {
            expect(diagnostics.map(({ kind }) => kind)).toStrictEqual(["default-required"]);
            expect(diagnostics[0]).toMatchObject({
                severity: "error",
                detail: { modifiers: ["brand"] },
                message: "`brand` has no default",
            });
        });

        it("and still says what else the config needs, so one run shows everything", () => {
            const renamed = fillDefaults({
                variables: { path: "variables.css", propagateDependents: true },
            });
            const declaredRenamed = declare(
                readFromMemory(
                    { files, entryFile: "tokens.resolver.json" },
                    createReadOptions(renamed),
                ),
                renamed,
            );
            const emitted = emitCSS(declaredRenamed, renamed);
            expect(emitted.files).toStrictEqual([]);
            expect(declaredRenamed.diagnostics.map(({ kind }) => kind)).toStrictEqual([
                "default-required",
            ]);
            expect(emitted.diagnostics.map(({ kind }) => kind)).toStrictEqual(["option-renamed"]);
        });
    });

    it("names every modifier that has no default", () => {
        const config = fillDefaults({ variables: { path: "variables.css" } });
        const modifier = (name: string) => ({ type: "modifier", name, contexts: { a: [], b: [] } });
        const files = {
            "tokens.resolver.json": JSON.stringify({
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    modifier("brand"),
                    modifier("size"),
                ],
            }),
            "tokens.json": JSON.stringify({ brand: color("#e11d48") }),
        };
        const tokens = readFromMemory(
            { files, entryFile: "tokens.resolver.json" },
            createReadOptions(config),
        );
        expect(built(tokens, config).diagnostics.map(({ message }) => message)).toStrictEqual([
            "`brand` and `size` have no default",
        ]);
    });

    it("needs a default when the only modifier has none", () => {
        const config = fillDefaults({ variables: { path: "variables.css" } });
        const files = {
            "tokens.resolver.json": JSON.stringify({
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    { type: "modifier", name: "theme", contexts: { light: [], dark: [] } },
                ],
            }),
            "tokens.json": JSON.stringify({ brand: color("#e11d48") }),
        };
        const declared = declare(
            readFromMemory({ files, entryFile: "tokens.resolver.json" }, createReadOptions(config)),
            config,
        );
        expect(declared.entries).toStrictEqual([]);
        expect(declared.diagnostics.map(({ kind }) => kind)).toStrictEqual(["default-required"]);
        expect(declared.diagnostics[0]?.span?.file).toBe("tokens.resolver.json");
    });

    it("needs no default when the config lists the permutations to write", () => {
        const config = fillDefaults({
            variables: {
                path: "variables.css",
                permutations: [
                    { input: { theme: "light" }, selector: ":root" },
                    { input: { theme: "dark" }, selector: '[data-theme="dark"]' },
                ],
            },
        });
        const files = {
            "tokens.resolver.json": JSON.stringify({
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    { type: "modifier", name: "theme", contexts: { light: [], dark: [] } },
                ],
            }),
            "tokens.json": JSON.stringify({ brand: color("#e11d48") }),
        };
        const declared = declare(
            readFromMemory({ files, entryFile: "tokens.resolver.json" }, createReadOptions(config)),
            config,
        );
        expect(declared.diagnostics).toStrictEqual([]);
        expect(declared.entries).not.toStrictEqual([]);
    });

    describe("writes a later permutation's block", () => {
        const files = {
            "tokens.resolver.json": {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "brand",
                        contexts: { house: [], ocean: [{ $ref: "ocean.json" }] },
                        default: "house",
                    },
                ],
            },
            "tokens.json": { brand: color("#e11d48"), text: color("#111111") },
            "ocean.json": { brand: color("#0ea5e9") },
        };
        const brands = (first: string) => [
            { input: { brand: "house" }, selector: first },
            { input: { brand: "ocean" }, selector: '[data-brand="ocean"]' },
        ];

        it("with only what changed when the first block reaches every element", () => {
            expect(cssFor(files, { permutations: brands(":root") })).toBe(
                [
                    ":root {",
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                    '[data-brand="ocean"] {',
                    "    --brand: #0ea5e9;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("after the default permutation's, though the resolver lists another context first", () => {
            const oceanFirst = {
                ...files,
                "tokens.resolver.json": {
                    ...files["tokens.resolver.json"],
                    resolutionOrder: [
                        files["tokens.resolver.json"].resolutionOrder[0],
                        {
                            type: "modifier",
                            name: "brand",
                            contexts: { ocean: [{ $ref: "ocean.json" }], house: [] },
                            default: "house",
                        },
                    ],
                },
            };
            expect(cssFor(oceanFirst)).toBe(
                [
                    ":root {",
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                    '[data-brand="ocean"] {',
                    "    --brand: #0ea5e9;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("with only what changed when an earlier selector list holds :root", () => {
            expect(
                cssFor(files, {
                    permutations: [
                        { input: { brand: "house" }, selector: [":root", '[data-brand="house"]'] },
                        { input: { brand: "ocean" }, selector: '[data-brand="ocean"]' },
                    ],
                }),
            ).toBe(
                [
                    ":root,",
                    '[data-brand="house"] {',
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                    '[data-brand="ocean"] {',
                    "    --brand: #0ea5e9;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("compared with every earlier block that reaches everywhere it does, later winning", () => {
            expect(
                cssFor(files, {
                    permutations: [
                        { input: { brand: "house" }, selector: ".house" },
                        { input: { brand: "ocean" }, selector: [".a", ".b"] },
                        { input: { brand: "house" }, selector: ".a" },
                    ],
                }),
            ).toBe(
                [
                    ".house {",
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                    ".a,",
                    ".b {",
                    "    --brand: #0ea5e9;",
                    "    --text: #111111;",
                    "}",
                    "",
                    ".a {",
                    "    --brand: #e11d48;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("inside its at-rule, compared with a block the at-rule does not narrow", () => {
            expect(
                cssFor(files, {
                    permutations: [
                        { input: { brand: "house" }, selector: ":root" },
                        {
                            input: { brand: "ocean" },
                            selector: ":root",
                            atRule: "@media (prefers-color-scheme: dark)",
                        },
                        { input: { brand: "ocean" }, selector: '[data-brand="ocean"]' },
                    ],
                }),
            ).toBe(
                [
                    ":root {",
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                    "@media (prefers-color-scheme: dark) {",
                    "    :root {",
                    "        --brand: #0ea5e9;",
                    "    }",
                    "}",
                    "",
                    '[data-brand="ocean"] {',
                    "    --brand: #0ea5e9;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("in full when an earlier block has an at-rule the later one does not", () => {
            expect(
                cssFor(files, {
                    permutations: [
                        {
                            input: { brand: "ocean" },
                            selector: ":root",
                            atRule: "@media (min-width: 640px)",
                        },
                        { input: { brand: "house" }, selector: ":root" },
                    ],
                }),
            ).toBe(
                [
                    "@media (min-width: 640px) {",
                    "    :root {",
                    "        --brand: #0ea5e9;",
                    "        --text: #111111;",
                    "    }",
                    "}",
                    "",
                    ":root {",
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("in its own file for a permutation with a path, whose first block is written in full", () => {
            expect(
                filesFor(files, {
                    permutations: [
                        { input: { brand: "house" }, selector: ":root" },
                        { input: { brand: "ocean" }, selector: ":root", path: "ocean.css" },
                        { input: { brand: "ocean" }, selector: '[data-brand="ocean"]' },
                    ],
                }),
            ).toStrictEqual([
                {
                    path: "variables.css",
                    css: [
                        ":root {",
                        "    --brand: #e11d48;",
                        "    --text: #111111;",
                        "}",
                        "",
                        '[data-brand="ocean"] {',
                        "    --brand: #0ea5e9;",
                        "}",
                        "",
                    ].join("\n"),
                },
                {
                    path: "ocean.css",
                    css: [":root {", "    --brand: #0ea5e9;", "    --text: #111111;", "}", ""].join(
                        "\n",
                    ),
                },
            ]);
        });

        it("in full when the first block may not apply where it does", () => {
            expect(cssFor(files, { permutations: brands('[data-brand="house"]') })).toBe(
                [
                    '[data-brand="house"] {',
                    "    --brand: #e11d48;",
                    "    --text: #111111;",
                    "}",
                    "",
                    '[data-brand="ocean"] {',
                    "    --brand: #0ea5e9;",
                    "    --text: #111111;",
                    "}",
                    "",
                ].join("\n"),
            );
        });
    });

    describe("writes every token a block's modifiers provide a value for when another block on the page might say otherwise", () => {
        const twoModifiers = {
            "tokens.resolver.json": {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "mode",
                        contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                        default: "light",
                    },
                    {
                        type: "modifier",
                        name: "brand",
                        contexts: { a: [], b: [{ $ref: "b.json" }] },
                        default: "a",
                    },
                ],
            },
            "tokens.json": {
                surface: color("#ffffff"),
                primary: color("#ff0000"),
                button: color("{primary}"),
            },
            "dark.json": { surface: color("#000000"), primary: color("#880000") },
            "b.json": { primary: color("#ff0000") },
        };

        it("in the blocks worked out with no config, so dark and brand b stack on one element", () => {
            expect(cssFor(twoModifiers)).toContain(
                [
                    '[data-brand="b"] {',
                    "    --primary: #ff0000;",
                    "    --button: var(--primary);",
                    "}",
                ].join("\n"),
            );
        });

        it("in a default context listed with its own selector, so a light section in a dark page is light", () => {
            const permutations: { input: Record<string, string>; selector: string }[] = [
                { input: {}, selector: ":root" },
                { input: { mode: "dark" }, selector: '[data-mode="dark"]' },
                { input: { mode: "light" }, selector: '[data-mode="light"]' },
            ];
            expect(cssFor(twoModifiers, { permutations })).toContain(
                [
                    '[data-mode="light"] {',
                    "    --surface: #ffffff;",
                    "    --primary: #ff0000;",
                    "    --button: var(--primary);",
                    "}",
                ].join("\n"),
            );
        });

        it("in a composed context listed beside the modifier it overrides", () => {
            const composed = {
                "tokens.resolver.json": {
                    version: "2025.10",
                    resolutionOrder: [
                        { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                        {
                            type: "modifier",
                            name: "brand",
                            contexts: { default: [], ocean: [{ $ref: "ocean.json" }] },
                            default: "default",
                        },
                        {
                            type: "modifier",
                            name: "theme",
                            contexts: {
                                "light": [],
                                "dark": [{ $ref: "dark.json" }],
                                "dark-ocean": [{ $ref: "dark.json" }, { $ref: "dark-ocean.json" }],
                            },
                            default: "light",
                        },
                    ],
                },
                "tokens.json": { primary: color("#ff0000"), surface: color("#ffffff") },
                "ocean.json": { primary: color("#0000ff") },
                "dark.json": { surface: color("#1a1a1a") },
                "dark-ocean.json": { primary: color("#ff0000"), surface: color("#0c2d3f") },
            };
            const permutations: { input: Record<string, string>; selector: string }[] = [
                { input: {}, selector: ":root" },
                { input: { brand: "ocean" }, selector: '[data-brand="ocean"]' },
                { input: { theme: "dark" }, selector: '[data-theme="dark"]' },
                { input: { theme: "dark-ocean" }, selector: '[data-theme="dark-ocean"]' },
            ];
            expect(cssFor(composed, { permutations })).toContain(
                [
                    '[data-theme="dark-ocean"] {',
                    "    --primary: #ff0000;",
                    "    --surface: #0c2d3f;",
                    "}",
                ].join("\n"),
            );
        });
    });

    describe("warns when a file's default permutation block comes after another block", () => {
        const files = {
            "tokens.resolver.json": {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "mode",
                        contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                        default: "light",
                    },
                ],
            },
            "tokens.json": { text: color("#111111") },
            "dark.json": { text: color("#eeeeee") },
        };
        const dark = { input: { mode: "dark" }, selector: '[data-mode="dark"]' };
        const light = { input: {}, selector: ":root" };
        const warned = (permutations: NonNullable<Variables>["permutations"]) =>
            builtFor(files, { permutations }).diagnostics.filter(
                ({ kind }) => kind === "default-not-first",
            );

        it("naming both blocks and the file, since the default's values would win", () => {
            expect(warned([dark, light])).toStrictEqual([
                expect.objectContaining({
                    severity: "warning",
                    detail: {
                        file: "variables.css",
                        selector: ":root",
                        after: '[data-mode="dark"]',
                    },
                    message: "the default isn't listed first",
                }),
            ]);
        });

        it("not when the default is listed first, though it is listed again later", () => {
            expect(
                warned([light, dark, { input: { mode: "light" }, selector: ".light" }]),
            ).toStrictEqual([]);
        });

        it("not when the earlier block is in another file", () => {
            expect(warned([{ ...dark, path: "dark.css" }, light])).toStrictEqual([]);
        });
    });

    describe("re-declares, in a later block, every variable referring to something it changes", () => {
        const files = {
            "tokens.resolver.json": {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "theme",
                        default: "light",
                        contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                    },
                ],
            },
            "tokens.json": {
                brand: color("#e11d48"),
                danger: color("{brand}"),
                text: color("#111111"),
                loud: color("{danger}"),
            },
            "dark.json": { brand: color("#0ea5e9") },
        };
        const root = [
            ":root {",
            "    --brand: #e11d48;",
            "    --danger: var(--brand);",
            "    --text: #111111;",
            "    --loud: var(--danger);",
            "}",
            "",
        ];
        const emitted = (variables: Variables) => {
            const config = fillDefaults({ variables: { path: "variables.css", ...variables } });
            const texts = Object.fromEntries(
                Object.entries(files).map(([path, json]) => [path, JSON.stringify(json)]),
            );
            return built(readFromMemory({ files: texts }, createReadOptions(config)), config);
        };

        it("by default, through chains, after what it changes, in file order", () => {
            expect(cssFor(files)).toBe(
                [
                    ...root,
                    '[data-theme="dark"] {',
                    "    --brand: #0ea5e9;",
                    "    --danger: var(--brand);",
                    "    --loud: var(--danger);",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("not when redeclareDependents is false", () => {
            expect(cssFor(files, { redeclareDependents: false })).toBe(
                [...root, '[data-theme="dark"] {', "    --brand: #0ea5e9;", "}", ""].join("\n"),
            );
        });

        it("adding nothing to a block written in full", () => {
            expect(
                cssFor(files, {
                    permutations: [
                        { input: {}, selector: ".light" },
                        { input: { theme: "dark" }, selector: ".dark" },
                    ],
                }),
            ).toBe(
                [
                    ...root.map((line) => (line === ":root {" ? ".light {" : line)),
                    ".dark {",
                    "    --brand: #0ea5e9;",
                    "    --danger: var(--brand);",
                    "    --text: #111111;",
                    "    --loud: var(--danger);",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it.each(["redeclareDependents", "propagateDependents"])(
            "reading the old name, %s, with a warning naming the new one",
            (name) => {
                const renamed = `\`${name}\` is now \`redeclare\``;
                const off = emitted({ [name]: false });
                expect(off.files[0]?.css).toContain(
                    '[data-theme="dark"] {\n    --brand: #0ea5e9;\n}',
                );
                expect(
                    off.diagnostics.map(({ kind, severity, message, help }) => [
                        kind,
                        severity,
                        message,
                        help,
                    ]),
                ).toStrictEqual([
                    ["option-renamed", "warning", renamed, 'use `redeclare: "none"`'],
                ]);
                const on = emitted({ [name]: true });
                expect(on.files[0]?.css).toBe(cssFor(files));
                expect(on.diagnostics.map(({ help }) => help)).toStrictEqual([
                    "leave it out: `true` is the default",
                ]);
                expect(emitted({}).diagnostics).toStrictEqual([]);
            },
        );
    });

    describe("with polyfill, writes each color a browser may lack as its hex, and the color itself where supported", () => {
        const oklch = (components: number[], hex?: string, alpha?: number) =>
            color({
                colorSpace: "oklch",
                components,
                ...(hex && { hex }),
                ...(alpha !== undefined && { alpha }),
            });
        const p3 = (components: number[], hex?: string) =>
            color({ colorSpace: "display-p3", components, ...(hex && { hex }) });
        const polyfill = { transforms: { colorFallbackStrategy: "polyfill" as const } };
        const px = (value: number) => ({ value, unit: "px" });
        const themed = (base: Record<string, unknown>, dark: Record<string, unknown>) => ({
            "tokens.resolver.json": {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "theme",
                        default: "light",
                        contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                    },
                ],
            },
            "tokens.json": base,
            "dark.json": dark,
        });

        it("for a color that points into part of another token, as that part's value is written", () => {
            const frame = {
                $type: "border",
                $value: {
                    color: p3([0.9, 0.2, 0.1], "#e63946").$value,
                    width: px(1),
                    style: "solid",
                },
            };
            const edge = {
                $type: "border",
                $value: {
                    color: { $ref: "#/frame/$value/color" },
                    width: px(2),
                    style: "solid",
                },
            };
            expect(cssFor({ "tokens.json": { frame, edge } }, polyfill)).toBe(
                [
                    ":root {",
                    "    --frame: 1px solid #e63946;",
                    "    --edge: 2px solid #e63946;",
                    "}",
                    "",
                    "@supports (color: color(display-p3 1 1 1)) {",
                    "    :root {",
                    "        --frame: 1px solid color(display-p3 0.9 0.2 0.1);",
                    "        --edge: 2px solid color(display-p3 0.9 0.2 0.1);",
                    "    }",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("grouping each color space's query, in the order first met", () => {
            expect(
                cssFor(
                    {
                        "tokens.json": {
                            brand: oklch([0.628, 0.2577, 29.23], "#ff0000"),
                            glow: p3([0.9, 0.2, 0.1], "#e63946"),
                            scrim: oklch([0.7016, 0.3225, 328.363], "#ff00ff", 0.8),
                            plain: color({ colorSpace: "srgb", components: [0.8, 0.4, 0.2] }),
                            soft: color({
                                colorSpace: "hsl",
                                components: [270, 80, 60],
                                hex: "#9933e6",
                            }),
                            ink: color("{brand}"),
                        },
                    },
                    polyfill,
                ),
            ).toBe(
                [
                    ":root {",
                    "    --brand: #ff0000;",
                    "    --glow: #e63946;",
                    "    --scrim: #ff00ffcc;",
                    "    --plain: rgb(204 102 51);",
                    "    --soft: hsl(270 80% 60%);",
                    "    --ink: var(--brand);",
                    "}",
                    "",
                    "@supports (color: oklch(0 0 0)) {",
                    "    :root {",
                    "        --brand: oklch(0.628 0.2577 29.23);",
                    "        --scrim: oklch(0.7016 0.3225 328.363 / 0.8);",
                    "    }",
                    "}",
                    "",
                    "@supports (color: color(display-p3 1 1 1)) {",
                    "    :root {",
                    "        --glow: color(display-p3 0.9 0.2 0.1);",
                    "    }",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("for every space but sRGB and HSL, a composite's condition naming each space it uses", () => {
            expect(
                cssFor(
                    {
                        "tokens.json": {
                            deep: color({
                                colorSpace: "lab",
                                components: [50, 20, -30],
                                hex: "#8a6f9e",
                            }),
                            edge: {
                                $type: "border",
                                $value: {
                                    color: {
                                        colorSpace: "oklch",
                                        components: [0.5, 0.1, 20],
                                        hex: "#aa3344",
                                    },
                                    width: px(1),
                                    style: "solid",
                                },
                            },
                            fade: {
                                $type: "gradient",
                                $value: [
                                    {
                                        color: {
                                            colorSpace: "oklch",
                                            components: [0.5, 0.1, 20],
                                            hex: "#aa3344",
                                        },
                                        position: 0,
                                    },
                                    {
                                        color: {
                                            colorSpace: "display-p3",
                                            components: [0.1, 0.2, 0.3],
                                            hex: "#1a334d",
                                        },
                                        position: 1,
                                    },
                                ],
                            },
                        },
                    },
                    polyfill,
                ),
            ).toBe(
                [
                    ":root {",
                    "    --deep: #8a6f9e;",
                    "    --edge: 1px solid #aa3344;",
                    "    --fade: #aa3344 0%, #1a334d 100%;",
                    "}",
                    "",
                    "@supports (color: lab(0 0 0)) {",
                    "    :root {",
                    "        --deep: lab(50 20 -30);",
                    "    }",
                    "}",
                    "",
                    "@supports (color: oklch(0 0 0)) {",
                    "    :root {",
                    "        --edge: 1px solid oklch(0.5 0.1 20);",
                    "    }",
                    "}",
                    "",
                    "@supports (color: oklch(0 0 0)) and (color: color(display-p3 1 1 1)) {",
                    "    :root {",
                    "        --fade: oklch(0.5 0.1 20) 0%, color(display-p3 0.1 0.2 0.3) 100%;",
                    "    }",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("writing again what refers to a color, when dark changes only the color its hex stands for", () => {
            const brand = (lightness: number) =>
                color({ colorSpace: "oklch", components: [lightness, 0.1, 30], hex: "#aa3344" });
            const css = cssFor(
                {
                    "tokens.resolver.json": {
                        version: "2025.10",
                        resolutionOrder: [
                            {
                                type: "set",
                                name: "base",
                                sources: [{ brand: brand(0.5), button: color("{brand}") }],
                            },
                            {
                                type: "modifier",
                                name: "mode",
                                default: "light",
                                contexts: { light: [], dark: [{ brand: brand(0.7) }] },
                            },
                        ],
                    },
                },
                polyfill,
            );
            expect(css).toContain(
                `[data-mode="dark"] {
    --brand: #aa3344;
    --button: var(--brand);
}`,
            );
        });

        it("warning, once, that polyfill will be removed", () => {
            const config = fillDefaults({ variables: { path: "variables.css", ...polyfill } });
            const files = { "tokens.json": JSON.stringify({ ink: color("#111111") }) };
            const { diagnostics } = built(
                readFromMemory({ files }, createReadOptions(config)),
                config,
            );
            expect(
                diagnostics.map(({ kind, severity, message }) => [kind, severity, message]),
            ).toStrictEqual([
                [
                    "option-deprecated",
                    "warning",
                    '`colorFallbackStrategy: "polyfill"` is deprecated',
                ],
            ]);
        });

        it("warning about a color with no hex to fall back to, and writing it as it is", () => {
            const config = fillDefaults({ variables: { path: "variables.css", ...polyfill } });
            const files = {
                "tokens.json": JSON.stringify({
                    deep: color({ colorSpace: "lab", components: [50, 20, -30] }),
                }),
            };
            const { files: written, diagnostics } = built(
                readFromMemory({ files }, createReadOptions(config)),
                config,
            );
            expect(written[0]?.css).toBe(":root {\n    --deep: lab(50 20 -30);\n}\n");
            expect(
                diagnostics
                    .filter(({ kind }) => kind === "fallback-missing")
                    .map(({ kind, severity, path, message, help }) => [
                        kind,
                        severity,
                        path,
                        message,
                        help,
                    ]),
            ).toStrictEqual([
                ["fallback-missing", "warning", "deep", "no `hex` fallback", undefined],
            ]);
        });

        it("in a later block, only where the color or its fallback changed", () => {
            expect(
                cssFor(
                    themed(
                        {
                            same: oklch([0.5, 0.1, 20], "#aa3344"),
                            both: oklch([0.5, 0.1, 20], "#aa3344"),
                            native: oklch([0.5, 0.1, 20], "#aa3344"),
                            fallback: oklch([0.5, 0.1, 20], "#aa3344"),
                        },
                        {
                            both: oklch([0.8, 0.1, 20], "#ee8899"),
                            native: oklch([0.6, 0.1, 20], "#aa3344"),
                            fallback: oklch([0.5, 0.1, 20], "#bb4455"),
                        },
                    ),
                    polyfill,
                ),
            ).toBe(
                [
                    ":root {",
                    "    --same: #aa3344;",
                    "    --both: #aa3344;",
                    "    --native: #aa3344;",
                    "    --fallback: #aa3344;",
                    "}",
                    "",
                    "@supports (color: oklch(0 0 0)) {",
                    "    :root {",
                    "        --same: oklch(0.5 0.1 20);",
                    "        --both: oklch(0.5 0.1 20);",
                    "        --native: oklch(0.5 0.1 20);",
                    "        --fallback: oklch(0.5 0.1 20);",
                    "    }",
                    "}",
                    "",
                    '[data-theme="dark"] {',
                    "    --both: #ee8899;",
                    "    --native: #aa3344;",
                    "    --fallback: #bb4455;",
                    "}",
                    "",
                    "@supports (color: oklch(0 0 0)) {",
                    '    [data-theme="dark"] {',
                    "        --both: oklch(0.8 0.1 20);",
                    "        --native: oklch(0.6 0.1 20);",
                    "        --fallback: oklch(0.5 0.1 20);",
                    "    }",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("in a later block whose color has no fallback, equal to an earlier color's", () => {
            expect(
                cssFor(
                    themed(
                        { brand: oklch([0.628, 0.2577, 29.23], "#ff0000") },
                        { brand: color("#ff0000") },
                    ),
                    polyfill,
                ),
            ).toBe(
                [
                    ":root {",
                    "    --brand: #ff0000;",
                    "}",
                    "",
                    "@supports (color: oklch(0 0 0)) {",
                    "    :root {",
                    "        --brand: oklch(0.628 0.2577 29.23);",
                    "    }",
                    "}",
                    "",
                    '[data-theme="dark"] {',
                    "    --brand: #ff0000;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("inside a block's at-rule, and from a private token's own fallback and color", () => {
            const resolver = {
                version: "2025.10",
                resolutionOrder: [
                    {
                        type: "set",
                        name: "palette",
                        sources: [{ $ref: "palette.json" }],
                        $extensions: { "sh.sugarcube": { emit: false } },
                    },
                    { type: "set", name: "system", sources: [{ $ref: "system.json" }] },
                ],
            };
            expect(
                cssFor(
                    {
                        "tokens.resolver.json": resolver,
                        "palette.json": { rose: oklch([0.6, 0.2, 10], "#e11d48") },
                        "system.json": {
                            brand: color("{rose}"),
                            edge: {
                                $type: "border",
                                $value: { color: "{rose}", width: px(1), style: "solid" },
                            },
                        },
                    },
                    {
                        ...polyfill,
                        permutations: [{ input: {}, selector: ":root", atRule: "@media screen" }],
                    },
                ),
            ).toBe(
                [
                    "@media screen {",
                    "    :root {",
                    "        --brand: #e11d48;",
                    "        --edge: 1px solid #e11d48;",
                    "    }",
                    "",
                    "    @supports (color: oklch(0 0 0)) {",
                    "        :root {",
                    "            --brand: oklch(0.6 0.2 10);",
                    "            --edge: 1px solid oklch(0.6 0.2 10);",
                    "        }",
                    "    }",
                    "}",
                    "",
                ].join("\n"),
            );
        });
    });

    describe("reports as an error two tokens that make the same variable name", () => {
        const clash = (first: string, later: string, name: string) =>
            `\`${first}\` and \`${later}\` are both \`${name}\``;
        const problems = (files: Record<string, unknown>, variables: Variables = {}) => {
            const config = fillDefaults({ variables: { path: "variables.css", ...variables } });
            const texts = Object.fromEntries(
                Object.entries(files).map(([path, json]) => [path, JSON.stringify(json)]),
            );
            return built(
                readFromMemory({ files: texts }, createReadOptions(config)),
                config,
            ).diagnostics.map(({ kind, severity, path, message }) => [
                kind,
                severity,
                path,
                message,
            ]);
        };
        const px = (value: number) => ({ $type: "dimension", $value: { value, unit: "px" } });

        it("on the later one, naming both", () => {
            expect(
                problems({ "tokens.json": { "a": { "b-c": px(1) }, "a-b": { c: px(2) } } }),
            ).toStrictEqual([
                ["same-variable-name", "error", "a-b.c", clash("a.b-c", "a-b.c", "--a-b-c")],
            ]);
        });

        it("including a typography token's variables, and names a naming function makes alike", () => {
            const heading = {
                $type: "typography",
                $value: {
                    fontFamily: "Inter",
                    fontSize: { value: 2, unit: "rem" },
                    fontWeight: 700,
                    letterSpacing: { value: 0, unit: "px" },
                    lineHeight: 1.2,
                },
            };
            expect(
                problems({ "tokens.json": { heading, "heading-font-size": px(32) } }),
            ).toStrictEqual([
                [
                    "same-variable-name",
                    "error",
                    "heading-font-size",
                    clash("heading", "heading-font-size", "--heading-font-size"),
                ],
            ]);
            expect(
                problems(
                    { "tokens.json": { Brand: px(1), brand: px(2) } },
                    { variableName: (path: string) => path.toLowerCase() },
                ),
            ).toStrictEqual([
                ["same-variable-name", "error", "brand", clash("Brand", "brand", "--brand")],
            ]);
        });

        it("once, however many permutations hold the pair", () => {
            const resolver = {
                version: "2025.10",
                resolutionOrder: [
                    { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                    {
                        type: "modifier",
                        name: "theme",
                        default: "light",
                        contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                    },
                ],
            };
            expect(
                problems({
                    "tokens.resolver.json": resolver,
                    "tokens.json": { "a": { "b-c": px(1) }, "a-b": { c: px(2) } },
                    "dark.json": { "a-b": { c: px(3) } },
                }),
            ).toHaveLength(1);
        });
    });

    it("stacks a media query on an earlier one that matches wherever it does", () => {
        const resolver = {
            version: "2025.10",
            resolutionOrder: [
                { type: "set", name: "base", sources: [{ $ref: "tokens.json" }] },
                {
                    type: "modifier",
                    name: "screen",
                    default: "narrow",
                    contexts: {
                        narrow: [],
                        medium: [{ $ref: "medium.json" }],
                        wide: [{ $ref: "wide.json" }],
                    },
                },
            ],
        };
        const size = (value: number) => ({ $type: "dimension", $value: { value, unit: "px" } });
        expect(
            cssFor(
                {
                    "tokens.resolver.json": resolver,
                    "tokens.json": { gap: size(4), text: size(14) },
                    "medium.json": { gap: size(8), text: size(16) },
                    "wide.json": { gap: size(8), text: size(18) },
                },
                {
                    permutations: [
                        { input: {}, selector: ":root" },
                        {
                            input: { screen: "medium" },
                            selector: ":root",
                            atRule: "@media (min-width: 640px)",
                        },
                        {
                            input: { screen: "wide" },
                            selector: ":root",
                            atRule: "@media (min-width: 1024px)",
                        },
                    ],
                },
            ),
        ).toBe(
            [
                ":root {",
                "    --gap: 4px;",
                "    --text: 14px;",
                "}",
                "",
                "@media (min-width: 640px) {",
                "    :root {",
                "        --gap: 8px;",
                "        --text: 16px;",
                "    }",
                "}",
                "",
                "@media (min-width: 1024px) {",
                "    :root {",
                "        --text: 18px;",
                "    }",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("leaves out a token whose value cannot be read, and writes the rest", () => {
        expect(cssFor({ "tokens.json": { broken: color("#e11d4"), fine: color("#e11d48") } })).toBe(
            ":root {\n    --fine: #e11d48;\n}\n",
        );
    });

    describe("names each variable from its path", () => {
        const tokens = {
            "tokens.json": {
                color: {
                    "$type": "color",
                    "accent": { $root: { $value: "#e11d48" }, soft: { $value: "#fda4af" } },
                    "on surface": { $value: "{color.accent.$root}" },
                },
            },
        };

        it("with $root standing for its group, and spaces as hyphens", () => {
            expect(cssFor(tokens)).toBe(
                [
                    ":root {",
                    "    --color-accent: #e11d48;",
                    "    --color-accent-soft: #fda4af;",
                    "    --color-on-surface: var(--color-accent);",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("with the config's prefix first, in declarations and references alike", () => {
            expect(cssFor(tokens, { prefix: "ds" })).toContain(
                "--ds-color-on-surface: var(--ds-color-accent);",
            );
        });

        it("with the config's case and delimiter, in declarations and references alike", () => {
            const named = {
                "tokens.json": {
                    color: {
                        $type: "color",
                        brandPrimary: { $value: "#e11d48" },
                        onBrand: { $value: "{color.brandPrimary}" },
                    },
                },
            };
            expect(cssFor(named, { prefix: "ds", case: "kebab", delimiter: "_" })).toBe(
                [
                    ":root {",
                    "    --ds_color_brand_primary: #e11d48;",
                    "    --ds_color_on_brand: var(--ds_color_brand_primary);",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("with the delimiter joining a typography variable's CSS property, in references too", () => {
            const type = {
                "tokens.json": {
                    body: {
                        $type: "typography",
                        $value: {
                            fontFamily: ["Inter"],
                            fontSize: { value: 1, unit: "rem" },
                            fontWeight: 400,
                            letterSpacing: { value: 0, unit: "px" },
                            lineHeight: 1.5,
                        },
                    },
                    quote: { $type: "typography", $value: "{body}" },
                },
            };
            const css = cssFor(type, { delimiter: "_" });
            expect(css).toContain("    --body_font-size: 1rem;");
            expect(css).toContain("    --quote_font-size: var(--body_font-size);");
        });

        it("with variableName winning over case and delimiter, as over prefix", () => {
            const variableName = (path: string) => path.replaceAll(".", "+");
            expect(cssFor(tokens, { variableName, case: "kebab", delimiter: "_" })).toContain(
                "--color\\+accent\\+soft: #fda4af;",
            );
        });

        it("with the config's variableName instead, given the path without $root, escaped", () => {
            const variableName = (path: string) => path.replaceAll(".", "_");
            expect(cssFor(tokens, { variableName })).toContain(
                "--color_on\\ surface: var(--color_accent);",
            );
        });
    });

    describe("writes composites part by part", () => {
        const px = (value: number) => ({ value, unit: "px" });
        const palette = {
            version: "2025.10",
            resolutionOrder: [
                {
                    type: "set",
                    name: "palette",
                    sources: [{ $ref: "palette.json" }],
                    $extensions: { "sh.sugarcube": { emit: false } },
                },
                { type: "set", name: "system", sources: [{ $ref: "system.json" }] },
            ],
        };
        const declarations = (system: Record<string, unknown>) =>
            cssFor({
                "tokens.resolver.json": palette,
                "palette.json": {
                    rose: color("#e11d48"),
                    hairline: { $type: "dimension", $value: px(1) },
                },
                "system.json": system,
            })
                ?.split("\n")
                .filter((line) => line.startsWith("    "))
                .map((line) => line.trim());

        it("setting aside a property its type does not define, such as a design tool's paragraphSpacing, with a warning", () => {
            const config = fillDefaults({ variables: { path: "variables.css" } });
            const tokens = {
                heading: {
                    $type: "typography",
                    $value: {
                        fontFamily: "Inter",
                        fontSize: { value: 2, unit: "rem" },
                        fontWeight: 700,
                        letterSpacing: px(0),
                        lineHeight: 1.2,
                        paragraphSpacing: px(16),
                    },
                },
            };
            const files = { "tokens.json": JSON.stringify(tokens) };
            const { files: written, diagnostics } = built(
                readFromMemory({ files }, createReadOptions(config)),
                config,
            );
            expect(written[0]?.css).toContain("--heading-line-height: 1.2;");
            expect(
                diagnostics.map(({ kind, severity, message }) => [kind, severity, message]),
            ).toStrictEqual([
                ["unknown-property", "warning", "`paragraphSpacing` is not a typography property"],
            ]);
        });

        it("with var() for a part referring to a token with a variable, and the value otherwise", () => {
            expect(
                declarations({
                    ink: color("#111111"),
                    edge: {
                        $type: "border",
                        $value: { color: "{ink}", width: "{hairline}", style: "solid" },
                    },
                    lift: {
                        $type: "shadow",
                        $value: {
                            color: "{rose}",
                            offsetX: px(0),
                            offsetY: px(1),
                            blur: px(2),
                            spread: px(0),
                        },
                    },
                }),
            ).toStrictEqual([
                "--ink: #111111;",
                "--edge: 1px solid var(--ink);",
                "--lift: 0px 1px 2px 0px #e11d48;",
            ]);
        });

        it("with var() for a shadow layer referring to a whole shadow token", () => {
            expect(
                declarations({
                    lift: {
                        $type: "shadow",
                        $value: {
                            color: "#000000",
                            offsetX: px(0),
                            offsetY: px(1),
                            blur: px(2),
                            spread: px(0),
                        },
                    },
                    stack: {
                        $type: "shadow",
                        $value: [
                            "{lift}",
                            {
                                color: "#000000",
                                offsetX: px(0),
                                offsetY: px(4),
                                blur: px(8),
                                spread: px(0),
                                inset: true,
                            },
                        ],
                    },
                }),
            ).toStrictEqual([
                "--lift: 0px 1px 2px 0px #000000;",
                "--stack: var(--lift), inset 0px 4px 8px 0px #000000;",
            ]);
        });

        it("with a gradient's stops written out where a stop refers to another gradient", () => {
            expect(
                declarations({
                    half: { $type: "number", $value: 0.5 },
                    start: { $type: "gradient", $value: [{ color: "#ffffff", position: 0 }] },
                    fade: {
                        $type: "gradient",
                        $value: ["{start}", { color: "{rose}", position: "{half}" }],
                    },
                }),
            ).toStrictEqual([
                "--half: 0.5;",
                "--start: #ffffff 0%;",
                "--fade: #ffffff 0%, #e11d48 clamp(0%, var(--half) * 100%, 100%);",
            ]);
        });

        it("with typography as one variable per part, each part of a referred-to style its own var()", () => {
            const body = {
                $type: "typography",
                $value: {
                    fontFamily: ["Inter", "sans-serif"],
                    fontSize: "{hairline}",
                    fontWeight: 400,
                    letterSpacing: px(0),
                    lineHeight: 0,
                },
            };
            expect(
                declarations({ body, quote: { $type: "typography", $value: "{body}" } }),
            ).toStrictEqual([
                "--body-font-family: Inter, sans-serif;",
                "--body-font-size: 1px;",
                "--body-font-weight: 400;",
                "--body-letter-spacing: 0px;",
                "--body-line-height: 0;",
                "--quote-font-family: var(--body-font-family);",
                "--quote-font-size: var(--body-font-size);",
                "--quote-font-weight: var(--body-font-weight);",
                "--quote-letter-spacing: var(--body-letter-spacing);",
                "--quote-line-height: var(--body-line-height);",
            ]);
        });
    });

    describe("writes a fluid dimension as a clamp between the config's viewport widths", () => {
        const fluid = (value: unknown) => ({
            $type: "dimension",
            $value: { value: 1, unit: "rem" },
            $extensions: { "sh.sugarcube": { fluid: value } },
        });
        const px = (value: number) => ({ value, unit: "px" });
        const read = (tokens: Record<string, unknown>) => {
            const config = fillDefaults({
                variables: {
                    path: "variables.css",
                    transforms: { fluid: { min: 320, max: 1200 } },
                },
            });
            const files = { "tokens.json": JSON.stringify(tokens) };
            return built(readFromMemory({ files }, createReadOptions(config)), config);
        };

        it("from its min and max, as Utopia works it out, the token's own value unused", () => {
            const { files } = read({
                step: fluid({ min: px(16), max: { value: 1.25, unit: "rem" } }),
                shrink: fluid({ min: px(20), max: px(16) }),
                flat: fluid({ min: px(16), max: px(16) }),
                gap: { $type: "dimension", $value: "{step}" },
            });
            expect(files[0]?.css).toBe(
                [
                    ":root {",
                    "    --step: clamp(1rem, 0.9091rem + 0.4545vw, 1.25rem);",
                    "    --shrink: clamp(1rem, 1.3409rem + -0.4545vw, 1.25rem);",
                    "    --flat: 1rem;",
                    "    --gap: var(--step);",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("wherever a token refers to a private one, which writes no variable of its own", () => {
            const resolver = {
                version: "2025.10",
                resolutionOrder: [
                    {
                        type: "set",
                        name: "palette",
                        sources: [{ $ref: "palette.json" }],
                        $extensions: { "sh.sugarcube": { emit: false } },
                    },
                    { type: "set", name: "system", sources: [{ $ref: "system.json" }] },
                ],
            };
            const clamp = "clamp(1rem, 0.9091rem + 0.4545vw, 1.25rem)";
            expect(
                cssFor(
                    {
                        "tokens.resolver.json": resolver,
                        "palette.json": {
                            step: fluid({ min: px(16), max: { value: 1.25, unit: "rem" } }),
                            alias: { $type: "dimension", $value: "{step}" },
                            type: {
                                $type: "typography",
                                $value: {
                                    fontFamily: "Inter",
                                    fontSize: "{step}",
                                    fontWeight: 700,
                                    letterSpacing: px(0),
                                    lineHeight: 1.2,
                                },
                            },
                        },
                        "system.json": {
                            gap: { $type: "dimension", $value: "{step}" },
                            through: { $type: "dimension", $value: "{alias}" },
                            edge: {
                                $type: "border",
                                $value: { color: "#000000", width: "{step}", style: "solid" },
                            },
                            body: {
                                $type: "typography",
                                $value: {
                                    fontFamily: "Inter",
                                    fontSize: "{step}",
                                    fontWeight: 400,
                                    letterSpacing: px(0),
                                    lineHeight: 1.5,
                                },
                            },
                            heading: { $type: "typography", $value: "{type}" },
                        },
                    },
                    { transforms: { fluid: { min: 320, max: 1200 } } },
                ),
            ).toBe(
                [
                    ":root {",
                    `    --gap: ${clamp};`,
                    `    --through: ${clamp};`,
                    `    --edge: ${clamp} solid #000000;`,
                    "    --body-font-family: Inter;",
                    `    --body-font-size: ${clamp};`,
                    "    --body-font-weight: 400;",
                    "    --body-letter-spacing: 0px;",
                    "    --body-line-height: 1.5;",
                    "    --heading-font-family: Inter;",
                    `    --heading-font-size: ${clamp};`,
                    "    --heading-font-weight: 700;",
                    "    --heading-letter-spacing: 0px;",
                    "    --heading-line-height: 1.2;",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        it("from its own range even when its value is a reference, as a fluid token never uses its value", () => {
            const { files } = read({
                step: fluid({ min: px(16), max: { value: 1.25, unit: "rem" } }),
                own: { ...fluid({ min: px(20), max: px(24) }), $value: "{step}" },
            });
            expect(files[0]?.css).toBe(
                [
                    ":root {",
                    "    --step: clamp(1rem, 0.9091rem + 0.4545vw, 1.25rem);",
                    "    --own: clamp(1.25rem, 1.1591rem + 0.4545vw, 1.5rem);",
                    "}",
                    "",
                ].join("\n"),
            );
        });

        describe("and warns when fluid text cannot be zoomed to 200% (WCAG 1.4.4)", () => {
            const text = (fontSize: string) => ({
                $type: "typography",
                $value: {
                    fontFamily: "Inter",
                    fontSize,
                    fontWeight: 400,
                    letterSpacing: px(0),
                    lineHeight: 1.5,
                },
            });
            const zoom = (from: number, to: number) => ({
                detail: { from, to },
                message: "won't zoom to 200%",
                help: undefined,
            });
            const warnings = (diagnostics: readonly AnyDiagnostic[]) =>
                diagnostics.map(({ kind, path, detail, message, help }) => [
                    kind,
                    path,
                    { detail, message, help },
                ]);

            it("on the fluid size a typography token uses, followed through references", () => {
                const { diagnostics } = read({
                    huge: fluid({ min: px(16), max: px(64) }),
                    calm: fluid({ min: px(16), max: px(20) }),
                    gap: fluid({ min: px(16), max: px(64) }),
                    big: fluid({ min: px(24), max: px(72) }),
                    heading: { $type: "dimension", $value: "{big}" },
                    body: text("{huge}"),
                    label: text("{calm}"),
                    title: text("{heading}"),
                });
                expect(warnings(diagnostics)).toStrictEqual([
                    ["fluid-text-zoom", "huge", zoom(760, 2480)],
                    ["fluid-text-zoom", "big", zoom(980, 2040)],
                ]);
                expect(diagnostics.every(({ severity }) => severity === "warning")).toBe(true);
            });

            it("once, however many permutations hold it", () => {
                const config = fillDefaults({
                    variables: {
                        path: "variables.css",
                        transforms: { fluid: { min: 320, max: 1200 } },
                    },
                });
                const resolver = {
                    version: "2025.10",
                    resolutionOrder: [
                        { type: "set", name: "base", sources: [{ $ref: "base.json" }] },
                        {
                            type: "modifier",
                            name: "mode",
                            default: "light",
                            contexts: { light: [], dark: [{ $ref: "dark.json" }] },
                        },
                    ],
                };
                const files = Object.fromEntries(
                    Object.entries({
                        "tokens.resolver.json": resolver,
                        "base.json": {
                            huge: fluid({ min: px(16), max: px(64) }),
                            body: text("{huge}"),
                        },
                        "dark.json": { ink: color("#eeeeee") },
                    }).map(([path, json]) => [path, JSON.stringify(json)]),
                );
                const { diagnostics } = built(
                    readFromMemory({ files }, createReadOptions(config)),
                    config,
                );
                expect(warnings(diagnostics)).toStrictEqual([
                    ["fluid-text-zoom", "huge", zoom(760, 2480)],
                ]);
            });
        });

        it("for a recipe's steps", () => {
            const { files } = read({
                space: {
                    $type: "dimension",
                    $extensions: {
                        "sh.sugarcube": {
                            scale: {
                                mode: "multipliers",
                                base: { min: px(16), max: px(20) },
                                multipliers: { sm: 0.5, md: 1 },
                            },
                        },
                    },
                },
            });
            expect(files[0]?.css).toContain(
                "--space-md: clamp(1rem, 0.9091rem + 0.4545vw, 1.25rem);",
            );
        });

        it("only for a dimension, ignoring a fluid range on any other type", () => {
            const { files, diagnostics } = read({
                tint: {
                    $type: "color",
                    $value: "#e11d48",
                    $extensions: { "sh.sugarcube": { fluid: "big" } },
                },
            });
            expect(files[0]?.css).toBe(":root {\n    --tint: #e11d48;\n}\n");
            expect(diagnostics).toStrictEqual([]);
        });

        it("setting aside a property its min or max does not define, with a warning", () => {
            const { files, diagnostics } = read({
                step: fluid({ min: { ...px(16), clamp: true }, max: px(20) }),
            });
            expect(files[0]?.css).toBe(
                ":root {\n    --step: clamp(1rem, 0.9091rem + 0.4545vw, 1.25rem);\n}\n",
            );
            expect(
                diagnostics.map(({ kind, path, message }) => [kind, path, message]),
            ).toStrictEqual([["unknown-property", "step", "`clamp` is not a dimension property"]]);
        });

        it("reading a fluid range as the design tokens' values were read", () => {
            const config = fillDefaults({
                variables: {
                    path: "variables.css",
                    transforms: { fluid: { min: 320, max: 1200 } },
                },
            });
            const files = {
                "tokens.json": JSON.stringify({
                    step: fluid({ min: { ...px(16), clamp: true }, max: px(20) }),
                }),
            };
            const strict = { ...createReadOptions(config), ignoreUnknownProperties: false };
            const { files: written } = built(readFromMemory({ files }, strict), config);
            expect(written[0]?.css ?? "").not.toContain("clamp(");
        });

        it("and reports a fluid range it cannot read, leaving that token out", () => {
            const { files, diagnostics } = read({
                word: fluid("big"),
                off: fluid(false),
                half: fluid({ min: px(16) }),
                text: fluid({ min: "16px", max: px(20) }),
                fine: { $type: "dimension", $value: px(4) },
            });
            expect(files[0]?.css).toBe(":root {\n    --fine: 4px;\n}\n");
            expect(
                diagnostics.map(({ kind, path, message }) => [kind, path, message]),
            ).toStrictEqual([
                ["extension-invalid", "word", "`fluid` must be an object"],
                ["extension-invalid", "off", "`fluid` must be an object"],
                ["extension-invalid", "half", "the fluid range needs `max`"],
                ["invalid-value", "text", "a dimension can't be a string"],
            ]);
        });
    });
});

describe("when the tokens come out empty", () => {
    const config = fillDefaults({ variables: { path: "variables.css" } });
    const black = { $type: "color", $value: { colorSpace: "srgb", components: [0, 0, 0] } };
    const resolverWith = (source: unknown) =>
        JSON.stringify({
            version: "2025.10",
            sets: { base: { sources: [source] } },
            resolutionOrder: [{ $ref: "#/sets/base" }],
        });
    const read = (files: Record<string, string>, entryFile: string) =>
        built(readFromMemory({ files, entryFile }, createReadOptions(config)), config);

    it("is an error when the resolver has no tokens, such as when its file is empty", () => {
        const { files, diagnostics } = read(
            {
                "tokens.resolver.json": resolverWith({ $ref: "./base.json" }),
                "base.json": "{}",
            },
            "tokens.resolver.json",
        );

        const empty = diagnostics.find(({ kind }) => kind === "no-tokens");
        expect(empty).toMatchObject({
            severity: "error",
            message: "the resolver has no tokens",
            span: { file: "tokens.resolver.json", start: { line: 1, column: 1 } },
        });
        expect(files).toStrictEqual([]);
    });

    it("says nothing about utility classes, since the missing tokens are why", () => {
        const withUtilities = fillDefaults({
            variables: { path: "variables.css" },
            utilities: { classes: { padding: { source: "space.*", prefix: "p" } } },
        });
        const files = {
            "tokens.resolver.json": resolverWith({ $ref: "./base.json" }),
            "base.json": "{}",
        };
        const tokens = readFromMemory(
            { files, entryFile: "tokens.resolver.json" },
            createReadOptions(withUtilities),
        );

        const { diagnostics } = generateCSS(tokens, withUtilities);

        expect(diagnostics.map(({ kind }) => kind)).toStrictEqual(["no-tokens"]);
    });

    it("isn't reported for a token file read on its own, since the spec lets it be empty", () => {
        const { diagnostics } = read({ "tokens.json": "{}" }, "tokens.json");

        expect(diagnostics).toStrictEqual([]);
    });

    it("isn't reported when the resolver has tokens", () => {
        const { diagnostics } = read(
            {
                "tokens.resolver.json": resolverWith({ $ref: "./base.json" }),
                "base.json": JSON.stringify({ ink: black }),
            },
            "tokens.resolver.json",
        );

        expect(diagnostics.map(({ kind }) => kind)).not.toContain("no-tokens");
    });

    it("isn't reported when the read already has errors, since they are why", () => {
        const { diagnostics } = read(
            {
                "tokens.resolver.json": resolverWith({ $ref: "./base.json" }),
                "base.json": '{ "ink": ',
            },
            "tokens.resolver.json",
        );

        expect(diagnostics.some(({ severity }) => severity === "error")).toBe(true);
        expect(diagnostics.map(({ kind }) => kind)).not.toContain("no-tokens");
    });
});

describe('a permutation with "*" in its input', () => {
    const files = {
        "tokens.resolver.json": {
            version: "2025.10",
            sets: { base: { sources: [{ $ref: "base.json" }] } },
            modifiers: {
                brand: {
                    contexts: { house: [], ocean: [{ $ref: "ocean.json" }] },
                    default: "house",
                },
                mode: { contexts: { light: [], dark: [{ $ref: "dark.json" }] }, default: "light" },
            },
            resolutionOrder: [
                { $ref: "#/sets/base" },
                { $ref: "#/modifiers/brand" },
                { $ref: "#/modifiers/mode" },
            ],
        },
        "base.json": { accent: color("#3b5bdb"), surface: color("#ffffff") },
        "ocean.json": { accent: color("#0e7490") },
        "dark.json": { surface: color("#111318") },
    };

    it.each([
        ["after the blocks for one modifier", ["root", "modes", "looks"]],
        ["before the blocks for one modifier", ["root", "looks", "modes"]],
        ["before the default", ["looks", "root", "modes"]],
    ])("writes every combination's block complete, listed %s", (_, order) => {
        const entries = {
            root: { input: {}, selector: ":root" },
            modes: { input: { mode: "*" }, selector: '[data-mode="{mode}"]' },
            looks: { input: { brand: "*", mode: "*" }, selector: '[data-look="{brand}-{mode}"]' },
        };
        const css = cssFor(files, {
            permutations: order.map((name) => entries[name as keyof typeof entries]),
        });
        const looks = [...(css ?? "").matchAll(/^\[data-look="([^"]+)"\] \{\n([^}]*)\}/gm)];
        expect(
            looks.map(([, look, body]) => [
                look,
                [...(body ?? "").matchAll(/--[\w-]+/g)].map(String),
            ]),
        ).toStrictEqual([
            ["house-light", ["--accent", "--surface"]],
            ["house-dark", ["--accent", "--surface"]],
            ["ocean-light", ["--accent", "--surface"]],
            ["ocean-dark", ["--accent", "--surface"]],
        ]);
    });

    it("writes a block for every combination, in the resolver's order, the first modifier changing slowest", () => {
        const css = cssFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { mode: "*", brand: "*" }, selector: '[data-look="{brand}-{mode}"]' },
            ],
        });
        expect(
            [...(css ?? "").matchAll(/^(\S.*) \{$/gm)].map(([, selector]) => selector),
        ).toStrictEqual([
            ":root",
            '[data-look="house-light"]',
            '[data-look="house-dark"]',
            '[data-look="ocean-light"]',
            '[data-look="ocean-dark"]',
        ]);
    });

    it("fills the at-rule and the path the same way", () => {
        const written = filesFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                {
                    input: { mode: "*" },
                    selector: "[data-brand]",
                    atRule: "@container style(--mode: {mode})",
                    path: "{mode}.css",
                },
            ],
        });
        expect(written.map(({ path }) => path)).toStrictEqual([
            "variables.css",
            "light.css",
            "dark.css",
        ]);
        expect(written[2]?.css).toContain("@container style(--mode: dark) {");
    });

    it("fills every selector in a list", () => {
        const css = cssFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { brand: "*" }, selector: [".{brand}", ".{brand}-card"] },
            ],
        });
        expect(css).toContain(".ocean,\n.ocean-card {");
    });

    it("writes only what each modifier changes when brands and modes are listed apart", () => {
        const css = cssFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { mode: "*" }, selector: '[data-mode="{mode}"]' },
                { input: { brand: "*" }, selector: '[data-brand="{brand}"]' },
            ],
        });
        expect(css).toBe(
            [
                ":root {",
                "    --accent: #3b5bdb;",
                "    --surface: #ffffff;",
                "}",
                "",
                '[data-mode="light"] {',
                "    --surface: #ffffff;",
                "}",
                "",
                '[data-mode="dark"] {',
                "    --surface: #111318;",
                "}",
                "",
                '[data-brand="house"] {',
                "    --accent: #3b5bdb;",
                "}",
                "",
                '[data-brand="ocean"] {',
                "    --accent: #0e7490;",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("writes a complete file for each brand, with its own dark mode", () => {
        const written = filesFor(files, {
            permutations: [
                { input: { brand: "*" }, selector: ":root", path: "{brand}.css" },
                {
                    input: { brand: "*", mode: "dark" },
                    selector: '[data-mode="dark"]',
                    path: "{brand}.css",
                },
            ],
        });
        expect(written).toStrictEqual([
            {
                path: "house.css",
                css: [
                    ":root {",
                    "    --accent: #3b5bdb;",
                    "    --surface: #ffffff;",
                    "}",
                    "",
                    '[data-mode="dark"] {',
                    "    --surface: #111318;",
                    "}",
                    "",
                ].join("\n"),
            },
            {
                path: "ocean.css",
                css: [
                    ":root {",
                    "    --accent: #0e7490;",
                    "    --surface: #ffffff;",
                    "}",
                    "",
                    '[data-mode="dark"] {',
                    "    --surface: #111318;",
                    "}",
                    "",
                ].join("\n"),
            },
        ]);
    });

    it("reports a modifier the resolver doesn't have, and writes nothing for it", () => {
        const { files: written, diagnostics } = builtFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { size: "*" }, selector: ".{size}" },
            ],
        });
        expect(written[0]?.css).not.toContain("{size}");
        expect(diagnostics.map(({ kind }) => kind)).toContain("input-invalid");
    });

    it("finds a modifier in any case, as a context named outright does", () => {
        const css = cssFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { Mode: "*" }, selector: ".{Mode}" },
            ],
        });
        expect(css).toContain(".dark {");
    });

    it("follows the order the resolver applies modifiers in, not the order it defines them in", () => {
        const resolver = files["tokens.resolver.json"];
        const reversed = {
            ...files,
            "tokens.resolver.json": {
                ...resolver,
                modifiers: { mode: resolver.modifiers.mode, brand: resolver.modifiers.brand },
            },
        };
        const variables: Variables = {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { mode: "*", brand: "*" }, selector: ".{brand}-{mode}" },
            ],
        };
        expect(cssFor(reversed, variables)).toBe(cssFor(files, variables));
    });

    it("reports a problem with an entry once, however many combinations it has", () => {
        const { diagnostics } = builtFor(files, {
            permutations: [
                { input: {}, selector: ":root" },
                { input: { brand: "*", size: "large" }, selector: ".{brand}" },
            ],
        });
        expect(diagnostics.filter(({ kind }) => kind === "input-invalid")).toHaveLength(1);
    });
});

describe("a permutation with a group", () => {
    const font = (value: string) => ({ $type: "fontFamily", $value: value });
    const files = {
        "tokens.resolver.json": {
            version: "2025.10",
            sets: { base: { sources: [{ $ref: "base.json" }] } },
            modifiers: {
                look: {
                    contexts: { corporate: [], easter: [{ $ref: "easter.json" }] },
                    default: "corporate",
                },
            },
            resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/look" }],
        },
        "base.json": {
            palette: { navy: color("#112244"), pink: color("#ffccdd") },
            color: { surface: color("{palette.navy}") },
            type: { body: font("Georgia") },
        },
        "easter.json": {
            color: { surface: color("{palette.pink}") },
            type: { body: font("Papyrus") },
        },
    };
    const palette = { input: {}, selector: ":root", group: "palette" };
    const look = (group: string | string[]) => ({
        input: { look: "*" },
        group,
        selector: `[data-look~="{look}/${[group].flat()[0]}"]`,
    });
    const leftOut = (json: Record<string, unknown>, variables: Variables) =>
        builtFor(json, variables)
            .diagnostics.filter(({ kind }) => kind === "group-incomplete")
            .map(({ severity, message, help }) => [severity, message, help]);

    it("writes a look's colors and type in blocks of their own, so a page can mix two looks", () => {
        const { files: written, diagnostics } = builtFor(files, {
            permutations: [palette, look("color"), look("type")],
        });
        expect(diagnostics).toStrictEqual([]);
        expect(written[0]?.css).toBe(
            [
                ":root {",
                "    --palette-navy: #112244;",
                "    --palette-pink: #ffccdd;",
                "}",
                "",
                '[data-look~="corporate/color"] {',
                "    --color-surface: var(--palette-navy);",
                "}",
                "",
                '[data-look~="easter/color"] {',
                "    --color-surface: var(--palette-pink);",
                "}",
                "",
                '[data-look~="corporate/type"] {',
                "    --type-body: Georgia;",
                "}",
                "",
                '[data-look~="easter/type"] {',
                "    --type-body: Papyrus;",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("says a group no permutation has isn't one, once", () => {
        const { diagnostics } = builtFor(files, {
            permutations: [{ input: {}, selector: ":root" }, look("colour")],
        });
        expect(
            diagnostics.map(({ kind, severity, message }) => [kind, severity, message]),
        ).toStrictEqual([["group-not-found", "error", "`colour` is not a group"]]);
    });

    it("warns when a group's tokens refer to a token no block writes", () => {
        expect(leftOut(files, { permutations: [look("color")] })).toStrictEqual([
            [
                "warning",
                "`group` leaves out `palette.navy` and 1 more",
                'use `group: ["color", "palette"]`',
            ],
        ]);
    });

    it("warns once when two permutations each write out the same groups", () => {
        const easter = (selector: string) => ({
            input: { look: "easter" },
            group: ["color", "type"],
            selector,
        });
        expect(
            leftOut(files, { permutations: [easter(".banner"), easter(".footer")] }),
        ).toStrictEqual([
            [
                "warning",
                "`group` leaves out `palette.pink`",
                'use `group: ["color", "type", "palette"]`',
            ],
        ]);
    });

    it("warns when a look changes a token its group refers to, and no block writes the change", () => {
        const changed = { ...files, "easter.json": { palette: { navy: color("#000088") } } };
        const message = "`group` leaves out `palette.navy`";
        expect(leftOut(changed, { permutations: [palette, look("color")] })).toStrictEqual([
            ["warning", message, 'use `group: ["color", "palette"]`'],
        ]);
        expect(
            leftOut(changed, { permutations: [palette, look("color"), look("palette")] }),
        ).toStrictEqual([]);
        expect(
            leftOut(changed, { permutations: [palette, look(["color", "palette"])] }),
        ).toStrictEqual([]);
    });

    it("warns when a token outside the group refers to a change in it, unless dependents are off", () => {
        const withBorder = {
            ...files,
            "base.json": { ...files["base.json"], border: { card: color("{color.surface}") } },
        };
        const permutations = [{ input: {}, selector: ":root" }, look("color")];
        expect(leftOut(withBorder, { permutations })).toStrictEqual([
            ["warning", "`group` leaves out `border.card`", 'use `group: ["color", "border"]`'],
        ]);
        expect(
            leftOut(withBorder, { permutations: [...permutations, look("border")] }),
        ).toStrictEqual([]);
        expect(leftOut(withBorder, { permutations, redeclareDependents: false })).toStrictEqual([]);
    });

    it("warns when a group that has to work on its own refers to a token only the defaults have", () => {
        const permutations = [{ input: {}, selector: ":root" }, look("color")];
        expect(leftOut(files, { permutations, redeclare: "dependents" })).toStrictEqual([]);
        expect(
            leftOut(files, { permutations: [look("color")], redeclare: "dependents" }),
        ).toStrictEqual([]);
        expect(leftOut(files, { permutations, redeclare: "all" })).toStrictEqual([
            [
                "warning",
                "`group` leaves out `palette.navy` and 1 more",
                'use `group: ["color", "palette"]`',
            ],
        ]);
        expect(
            leftOut(files, {
                permutations: [...permutations, look("palette")],
                redeclare: "all",
            }),
        ).toStrictEqual([]);
    });

    it("suggests the parent alone when a group leaves out a token beside it", () => {
        const nested = {
            ...files,
            "base.json": {
                ...files["base.json"],
                color: {
                    surface: color("{palette.navy}"),
                    card: { fill: color("{color.surface}") },
                },
            },
        };
        const permutations = [palette, look("color.card")];
        expect(leftOut(nested, { permutations }).map(([, , help]) => help)).toStrictEqual([
            'use `group: "color"`',
        ]);
    });

    it("says nothing about a token the group takes only part of, since its CSS has the value itself", () => {
        const red = { colorSpace: "srgb", components: [1, 0, 0] };
        const partly = {
            ...red,
            components: [{ $ref: "#/palette/red/$value/components/0" }, 0, 0],
        };
        const json = {
            "tokens.json": { palette: { red: color(red) }, color: { alert: color(partly) } },
        };
        const permutations = [{ input: {}, selector: ":root", group: "color" }];
        expect(cssFor(json, { permutations })).toContain("--color-alert: rgb(255 0 0);");
        expect(leftOut(json, { permutations })).toStrictEqual([]);
    });

    it("says nothing about a token that has nothing to do with the group", () => {
        expect(
            leftOut(files, { permutations: [{ input: {}, selector: ":root" }, look("color")] }),
        ).toStrictEqual([]);
    });

    it("makes no utility classes for tokens every group leaves out, and says so", () => {
        const config = fillDefaults({
            variables: { permutations: [palette, look(["color", "palette"])] },
            utilities: { classes: { "font-family": { source: "type.*", prefix: "font" } } },
        });
        const texts = Object.fromEntries(
            Object.entries(files).map(([path, json]) => [path, JSON.stringify(json)]),
        );
        const tokens = readFromMemory({ files: texts }, createReadOptions(config));
        const { diagnostics } = generateCSS(tokens, config);
        expect(diagnostics.map(({ message }) => message)).toStrictEqual([
            "`font-family` makes no classes: no permutation's `group` has the tokens under `type.*`",
        ]);
    });
});
