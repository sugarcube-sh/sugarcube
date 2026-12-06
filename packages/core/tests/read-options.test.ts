import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFromMemory } from "@sugarcube-sh/dtcg";
import { describe, expect, it, vi } from "vitest";
import { fillDefaults } from "../src/node/config/normalize.js";
import { createReadOptions } from "../src/shared/read-options.js";

const resolver = JSON.stringify({
    version: "2025.10",
    sets: { base: { sources: [{ $ref: "base.json" }] } },
    modifiers: {
        theme: { contexts: { light: [], dark: [{ $ref: "dark.json" }] }, default: "light" },
        brand: { contexts: { house: [], ocean: [] }, default: "house" },
    },
    resolutionOrder: [
        { $ref: "#/sets/base" },
        { $ref: "#/modifiers/theme" },
        { $ref: "#/modifiers/brand" },
    ],
});

const files = {
    "tokens.resolver.json": resolver,
    "base.json": JSON.stringify({ color: { $type: "color", brand: { $value: "#e11d48" } } }),
    "dark.json": JSON.stringify({ color: { brand: { $value: "#fb7185" } } }),
};

function readWith(variables?: Parameters<typeof fillDefaults>[0]["variables"]) {
    const config = fillDefaults({
        resolver: "tokens.resolver.json",
        ...(variables && { variables }),
    });
    const tokens = readFromMemory(
        { files, entryFile: "tokens.resolver.json" },
        createReadOptions(config),
    );
    return { tokens, inputs: tokens.permutations.map(({ input }) => input) };
}

describe("createReadOptions", () => {
    it("reads the default and each context on its own when the config lists no permutations", () => {
        expect(readWith().inputs).toStrictEqual([
            { theme: "light", brand: "house" },
            { theme: "dark", brand: "house" },
            { theme: "light", brand: "ocean" },
        ]);
    });

    it("reads exactly the permutations the config lists, a combined one included", () => {
        const { inputs } = readWith({
            permutations: [
                { input: {}, selector: ":root" },
                { input: { theme: "dark", brand: "ocean" }, selector: ".dark.ocean" },
            ],
        });
        expect(inputs).toStrictEqual([
            { theme: "light", brand: "house" },
            { theme: "dark", brand: "ocean" },
        ]);
    });

    it('reads every context of a modifier an input gives as "*"', () => {
        const { inputs } = readWith({
            permutations: [
                { input: {}, selector: ":root" },
                { input: { theme: "*", brand: "*" }, selector: ".{theme}.{brand}" },
            ],
        });
        expect(inputs).toStrictEqual([
            { theme: "light", brand: "house" },
            { theme: "light", brand: "ocean" },
            { theme: "dark", brand: "house" },
            { theme: "dark", brand: "ocean" },
        ]);
    });

    it("reads without calling a selector function", () => {
        const selector = vi.fn(() => ".brand");
        readWith({
            permutations: [
                { input: {}, selector: ":root" },
                { input: { brand: "*" }, selector },
            ],
        });
        expect(selector).not.toHaveBeenCalled();
    });

    it("reads a hex-string color as sRGB, keeping the hex", () => {
        const brand = readWith().tokens.permutations[0]?.tokens[0];
        expect(brand?.resolvedValue).toMatchObject({ colorSpace: "srgb", hex: "#e11d48" });
    });

    it("makes the steps a scale recipe asks for", () => {
        const recipe = readFileSync(
            join(import.meta.dirname, "../../../apps/www/registry/tokens/recipes/size-demo.json"),
            "utf8",
        );
        const config = fillDefaults({ resolver: "size-demo.json" });
        const tokens = readFromMemory(
            { files: { "size-demo.json": recipe } },
            createReadOptions(config),
        );
        const made = tokens.permutations[0]?.tokens.filter(({ generatedFrom }) => generatedFrom);
        expect(made?.length).toBe(13);
        expect(made?.every(({ generatedFrom }) => generatedFrom?.path === "size.step")).toBe(true);
    });
});
