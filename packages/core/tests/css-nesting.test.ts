import { type Input, readFromMemory } from "@sugarcube-sh/dtcg";
import {
    type CSSDeclaration,
    type CSSWriterOptions,
    createCSSWriter,
} from "@sugarcube-sh/dtcg/css";
import { describe, expect, it } from "vitest";
import { fillDefaults } from "../src/node/config/normalize.js";
import { createCSSWriterOptions } from "../src/shared/css/writer-options.js";
import { generateCSS } from "../src/shared/css-from.js";
import { createReadOptions } from "../src/shared/read-options.js";
import { color } from "./css-tokens.js";
import { getPageValues, readRules } from "./page.js";
import { createRandom } from "./random-tokens.js";

type Variables = NonNullable<Parameters<typeof fillDefaults>[0]["variables"]>;
type Permutations = NonNullable<Variables["permutations"]>;
type Tokens = Record<"base" | "ocean" | "forest" | "dark", Record<string, unknown>>;
type Page = readonly Partial<typeof defaults>[];

const defaults = { brand: "default", theme: "light" };
const root = { input: {}, selector: ":root" };
const brands = { input: { brand: "*" }, selector: '[data-brand="{brand}"]' };
const themes = { input: { theme: "*" }, selector: '[data-theme="{theme}"]' };
const both = { brand: "*", theme: "*" };
const pairs = { input: both, selector: '[data-theme="{brand}-{theme}"]' };

const separate = [root, brands, themes];
const eachNesting = [
    ...separate,
    { input: both, selector: `${themes.selector} ${brands.selector}` },
    { input: both, selector: `${brands.selector} ${themes.selector}` },
    { input: both, selector: `${brands.selector}${themes.selector}` },
];
const together = [root, pairs];

function read(
    { base, ...contexts }: Tokens,
    permutations: Permutations,
    redeclare?: Variables["redeclare"],
) {
    const config = fillDefaults({ variables: { path: "all.css", permutations, redeclare } });
    const modifier = (name: keyof typeof defaults, names: (keyof typeof contexts)[]) => ({
        type: "modifier",
        name,
        default: defaults[name],
        contexts: {
            [defaults[name]]: [],
            ...Object.fromEntries(names.map((each) => [each, [contexts[each]]])),
        },
    });
    const resolver = {
        version: "2025.10",
        resolutionOrder: [
            { type: "set", name: "base", sources: [base] },
            modifier("brand", ["ocean", "forest"]),
            modifier("theme", ["dark"]),
        ],
    };
    const tokens = readFromMemory(
        { files: { "tokens.resolver.json": JSON.stringify(resolver) } },
        createReadOptions(config),
    );
    return { config, tokens };
}

function writeCSS(...given: Parameters<typeof read>): string {
    const { config, tokens } = read(...given);
    const { variables, diagnostics } = generateCSS(tokens, config, { utilities: false });
    expect(diagnostics.filter(({ severity }) => severity === "error")).toStrictEqual([]);
    return variables.map(({ css }) => css).join("\n");
}

function createLookup(given: Tokens, references: CSSWriterOptions["references"]) {
    const { config, tokens } = read(given, together);
    const writer = createCSSWriter({ ...createCSSWriterOptions(tokens, config), references });
    return (look: Input) => writer.getDeclarations(tokens.getPermutation(look));
}

function findWrong(css: string, getRight: ReturnType<typeof createLookup>, page: Page): string[] {
    const looks = page.map((_, depth) => getLook(page.slice(0, depth + 1)));
    const elements = css.includes("ocean-dark")
        ? looks.map(({ brand, theme }) => `data-theme="${brand}-${theme}"`)
        : page.map((own) =>
              Object.entries(own)
                  .map(([name, context]) => `data-${name}="${context}"`)
                  .join(" "),
          );
    const values = getPageValues(css, elements);
    return getRight(getLook(page))
        .filter(({ name, value }) => values.get(name) !== value)
        .map(({ name }) => name);
}

function getLook(page: Page): typeof defaults {
    return Object.assign({}, defaults, ...page);
}

describe("the pages in the theming docs", () => {
    const shades = (light: string, dark: string) => ({
        palette: { 300: color(dark), 600: color(light) },
    });
    const tokens = {
        base: {
            ...shades("#e03131", "#ffa8a8"),
            primary: color("{palette.600}"),
            surface: color("#ffffff"),
            text: color("#1a1a1a"),
            heading: color("#e03131"),
        },
        ocean: { ...shades("#1971c2", "#74c0fc"), heading: color("{text}") },
        forest: shades("#2f9e44", "#8ce99a"),
        dark: {
            primary: color("{palette.300}"),
            surface: color("#1a1a1a"),
            text: color("#ffffff"),
        },
    };
    const getRight = createLookup(tokens, "values");
    const ocean = { brand: "ocean" };
    const light = { theme: "light" };
    const dark = { theme: "dark" };

    it.each([
        {
            title: "Ocean and dark on one element",
            page: [{ ...ocean, ...dark }],
            wrong: { separate: [], eachNesting: [], together: [] },
        },
        {
            title: "a light section on a dark page",
            page: [dark, light],
            wrong: { separate: [], eachNesting: [], together: [] },
        },
        {
            title: "an Ocean card on a dark page",
            page: [dark, ocean],
            wrong: { separate: ["--primary"], eachNesting: [], together: [] },
        },
        {
            title: "a dark section on an Ocean page",
            page: [ocean, dark],
            wrong: { separate: ["--heading"], eachNesting: [], together: [] },
        },
        {
            title: "an Ocean card in a light section of a dark page",
            page: [dark, light, ocean],
            wrong: {
                separate: [],
                eachNesting: ["--primary", "--surface", "--text", "--heading"],
                together: [],
            },
        },
    ])("$title", ({ page, wrong }) => {
        expect({
            separate: findWrong(writeCSS(tokens, separate), getRight, page),
            eachNesting: findWrong(writeCSS(tokens, eachNesting), getRight, page),
            together: findWrong(writeCSS(tokens, together), getRight, page),
        }).toStrictEqual(wrong);
    });
});

describe("random tokens of every type", () => {
    const seeds = Array.from({ length: 40 }, (_, index) => index + 1);
    const createSetup = (seed: number, themeFamily: string) => {
        const { chance, pick, createTokens } = createRandom(seed);
        const tokens = {
            base: { ...createTokens("a"), ...createTokens("b") },
            ocean: createTokens("a", 0.4),
            forest: createTokens("a", 0.4),
            dark: createTokens(themeFamily, 0.4),
        };
        const page = Array.from({ length: 4 }, () => ({
            ...(chance(0.6) && { brand: pick(["default", "ocean", "forest"]) }),
            ...(chance(0.6) && { theme: pick(["light", "dark"]) }),
        }));
        return { tokens, page };
    };
    const findWrongPages = (
        permutations: Permutations,
        {
            redeclare,
            themeFamily = "a",
            depths = [1, 2, 3, 4],
        }: {
            redeclare?: Variables["redeclare"];
            themeFamily?: string;
            depths?: number[];
        } = {},
    ) =>
        seeds.flatMap((seed) => {
            const { tokens, page } = createSetup(seed, themeFamily);
            const css = writeCSS(tokens, permutations, redeclare);
            const getRight = createLookup(tokens, "values");
            return depths.flatMap((depth) => {
                const wrong = findWrong(css, getRight, page.slice(0, depth));
                return wrong.length > 0 ? [{ seed, page: page.slice(0, depth), wrong }] : [];
            });
        });

    it("are right however brands and themes nest, with one attribute for both", () => {
        expect(findWrongPages(together)).toStrictEqual([]);
        expect(findWrongPages(together, { redeclare: "dependents" })).toStrictEqual([]);
        expect(findWrongPages([pairs], { redeclare: "all" })).toStrictEqual([]);
    });

    it("are right with separate attributes, when no token depends on both", () => {
        expect(findWrongPages(separate, { themeFamily: "b" })).toStrictEqual([]);
        expect(
            findWrongPages(separate, { themeFamily: "b", redeclare: "dependents" }),
        ).toStrictEqual([]);
    });

    it('are right with "none", when themes are only set on the page itself', () => {
        expect(findWrongPages(separate, { redeclare: "none", depths: [1] })).toStrictEqual([]);
        expect(findWrongPages(together, { redeclare: "none", depths: [1] })).toStrictEqual([]);
    });

    it("write only lines that change, or that refer to a token that does", () => {
        const looks = ["default", "ocean", "forest"].flatMap((brand) =>
            ["light", "dark"].map((theme) => ({ brand, theme })),
        );
        const extra = seeds.flatMap((seed) => {
            const { tokens } = createSetup(seed, "a");
            const lines = looks.map(createLookup(tokens, "custom-properties"));
            const values = looks.map(createLookup(tokens, "values"));
            const isChanged = ({ name }: CSSDeclaration) =>
                [lines, values].some((given) => {
                    const found = given.map((each) => each.find((line) => line.name === name));
                    return new Set(found.map((line) => line?.value)).size > 1;
                });
            const changed = lines.flat().filter(isChanged);
            const paths = new Set(changed.map(({ token }) => token.path));
            const dependents = lines
                .flat()
                .filter(({ dependencies }) => dependencies.some(({ path }) => paths.has(path)));
            const allowed = new Set([...changed, ...dependents].map(({ name }) => name));
            const [, ...blocks] = readRules(writeCSS(tokens, together));
            const names = blocks.flatMap((block) => block.lines.map(([name]) => name));
            return names.filter((name) => !allowed.has(name)).map((name) => ({ seed, name }));
        });
        expect(extra).toStrictEqual([]);
    });
});
