import { readFromMemory } from "@sugarcube-sh/dtcg";
import { describe, expect, it } from "vitest";
import { fillDefaults } from "../src/node/config/normalize.js";
import { generateCSS } from "../src/shared/css-from.js";
import { createReadOptions } from "../src/shared/read-options.js";

type Variables = NonNullable<Parameters<typeof fillDefaults>[0]["variables"]>;
type Permutations = NonNullable<Variables["permutations"]>;

const color = (value: string) => ({ $type: "color", $value: value });
const mode = {
    type: "modifier",
    name: "mode",
    default: "light",
    contexts: { light: [], dark: [{ background: color("#000000") }] },
};
const brand = {
    type: "modifier",
    name: "brand",
    default: "plain",
    contexts: {
        plain: [],
        ocean: [{ accent: color("#00ffff") }],
        forest: [{ accent: color("#008000") }],
    },
};

function build(variables: Variables, modifiers: unknown[] = [mode, brand]) {
    const config = fillDefaults({ variables: { path: "all.css", ...variables } });
    const base = {
        background: color("#ffffff"),
        accent: color("#0000ff"),
        button: color("{accent}"),
    };
    const resolver = {
        version: "2025.10",
        resolutionOrder: [{ type: "set", name: "base", sources: [base] }, ...modifiers],
    };
    const tokens = readFromMemory(
        { files: { "tokens.resolver.json": JSON.stringify(resolver) } },
        createReadOptions(config),
    );
    const { variables: files, diagnostics } = generateCSS(tokens, config, { utilities: false });
    return {
        blocks: files.flatMap(({ path, css }) =>
            [...css.matchAll(/^(\S.*) \{\n([^}]*)\}/gm)].map(([, selector, lines = ""]) => [
                path,
                selector,
                [...lines.matchAll(/--(\w+):/g)].map(([, name]) => name).join(" "),
            ]),
        ),
        problems: diagnostics.map(({ severity, message, help }) => [severity, message, help]),
    };
}

const app = { input: {}, selector: ".app" };
const dark = { input: { mode: "dark" }, selector: ".dark" };
const ocean = { input: { brand: "ocean" }, selector: ".ocean" };
const everything = "background accent button";

describe("redeclare", () => {
    it("applies to every permutation when it's set for the project", () => {
        const { blocks, problems } = build({
            redeclare: "dependents",
            permutations: [app, dark, ocean],
        });
        expect(blocks).toStrictEqual([
            ["all.css", ".app", everything],
            ["all.css", ".dark", "background"],
            ["all.css", ".ocean", "accent button"],
        ]);
        expect(problems).toStrictEqual([]);
    });

    it("on a permutation, wins over the project's", () => {
        const { blocks } = build({
            redeclare: "none",
            permutations: [app, { ...dark, redeclare: "all" }, ocean],
        });
        expect(blocks).toStrictEqual([
            ["all.css", ".app", everything],
            ["all.css", ".dark", everything],
            ["all.css", ".ocean", "accent"],
        ]);
    });

    it("applies to the blocks written when no permutations are listed", () => {
        expect(build({ redeclare: "none" }).blocks).toStrictEqual([
            ["all.css", ":root", everything],
            ["all.css", '[data-mode="dark"]', "background"],
            ["all.css", '[data-brand="ocean"]', "accent"],
            ["all.css", '[data-brand="forest"]', "accent"],
        ]);
    });

    it('applies to every block an entry with "*" becomes', () => {
        const { blocks } = build({
            permutations: [
                app,
                { input: { brand: "*" }, selector: ".{brand}", redeclare: "dependents" },
            ],
        });
        expect(blocks.slice(1)).toStrictEqual([
            ["all.css", ".plain", "accent button"],
            ["all.css", ".ocean", "accent button"],
            ["all.css", ".forest", "accent button"],
        ]);
    });

    it("puts a file on top of the defaults in another file", () => {
        const { blocks, problems } = build({
            permutations: [
                { ...app, selector: ":root" },
                { ...ocean, path: "ocean.css", redeclare: "dependents" },
            ],
        });
        expect(blocks).toStrictEqual([
            ["all.css", ":root", everything],
            ["ocean.css", ".ocean", "accent button"],
        ]);
        expect(problems).toStrictEqual([]);
    });

    it("wins over its old names, which are still pointed out", () => {
        const { blocks, problems } = build({
            redeclare: "none",
            redeclareDependents: true,
            permutations: [app, ocean],
        });
        expect(blocks[1]).toStrictEqual(["all.css", ".ocean", "accent"]);
        expect(problems).toStrictEqual([
            [
                "warning",
                "`redeclareDependents` is now `redeclare`",
                "leave it out: `true` is the default",
            ],
        ]);
    });
});

describe("a block that may be on top of the defaults", () => {
    const warningsFor = (permutations: Permutations, modifiers?: unknown[]) =>
        build({ permutations }, modifiers).problems;
    const help =
        'use `redeclare: "dependents"` if `.app` is always on the page, or `"all"` if it isn\'t';

    it("is warned about once, when it writes values another modifier changes", () => {
        expect(warningsFor([app, dark, ocean])).toStrictEqual([
            ["warning", "`.dark` and 1 more write every variable", help],
        ]);
        expect(warningsFor([app, { ...dark, redeclare: "all" }, ocean])).toStrictEqual([
            ["warning", "`.ocean` writes every variable", help],
        ]);
    });

    it("is warned about when it's listed before the defaults", () => {
        expect(warningsFor([{ ...ocean, path: "ocean.css" }, app, dark])).toStrictEqual([
            ["warning", "`.ocean` and 1 more write every variable", help],
        ]);
    });

    it("is warned about with the block of the defaults, not a section that goes back to them", () => {
        const light = { input: { mode: "light" }, selector: ".light" };
        expect(warningsFor([{ ...light, path: "light.css" }, app, dark, ocean])).toStrictEqual([
            ["warning", "`.light` and 2 more write every variable", help],
        ]);
    });

    it("is warned about in a file of its own", () => {
        expect(
            warningsFor([{ ...app, selector: ":root" }, dark, { ...ocean, path: "ocean.css" }]),
        ).toStrictEqual([
            ["warning", "`.ocean` writes every variable", help.replace(".app", ":root")],
        ]);
    });

    it("isn't warned about when it's clear", () => {
        const root = { ...app, selector: ":root" };
        expect(warningsFor([root, dark, ocean])).toStrictEqual([]);
        expect(warningsFor([ocean])).toStrictEqual([]);
        expect(
            warningsFor([
                { ...app, redeclare: "dependents" },
                { ...dark, redeclare: "dependents" },
                { ...ocean, redeclare: "all" },
            ]),
        ).toStrictEqual([]);
    });

    it("isn't warned about with one modifier, where it can't undo another", () => {
        expect(warningsFor([app, dark], [mode])).toStrictEqual([]);
    });

    it("isn't warned about when its file takes the place of the defaults", () => {
        expect(
            warningsFor([
                { ...app, path: "base.css" },
                { ...ocean, selector: ".app", path: "ocean.css" },
            ]),
        ).toStrictEqual([]);
    });
});

describe("a permutation on top of the defaults", () => {
    const onTop = { ...ocean, redeclare: "dependents" } as const;
    const { default: _, ...noDefault } = brand;
    const plain = { input: { brand: "plain" }, selector: ":root" };

    it.each([
        ["listed after it", [onTop, { ...app, path: "app.css" }]],
        ["in a media query", [{ ...app, atRule: "@media print" }, onTop]],
        ["not listed", [onTop]],
    ])("is compared with the tokens' defaults when their block is %s", (_where, permutations) => {
        const { blocks, problems } = build({ permutations });
        expect(blocks.filter(([, selector]) => selector === ".ocean")).toStrictEqual([
            ["all.css", ".ocean", "accent button"],
        ]);
        expect(problems).toStrictEqual([]);
    });

    it("needs every modifier to have a default", () => {
        const needsDefault = {
            blocks: [],
            problems: [["error", "`brand` has no default", undefined]],
        };
        expect(build({ permutations: [plain, onTop] }, [mode, noDefault])).toStrictEqual(
            needsDefault,
        );
        expect(
            build({ redeclare: "none", permutations: [plain, ocean] }, [mode, noDefault]),
        ).toStrictEqual(needsDefault);
    });

    it("needs no default when it writes everything, or when redeclare is left out", () => {
        const all = { ...ocean, redeclare: "all" } as const;
        expect(build({ permutations: [plain, all] }, [mode, noDefault])).toStrictEqual({
            blocks: [
                ["all.css", ":root", everything],
                ["all.css", ".ocean", everything],
            ],
            problems: [],
        });
        expect(
            build({ redeclare: "none", permutations: [{ ...plain, redeclare: "all" }, all] }, [
                mode,
                noDefault,
            ]).problems,
        ).toStrictEqual([]);
        expect(build({ permutations: [plain, ocean] }, [mode, noDefault]).problems).toStrictEqual(
            [],
        );
    });
});
