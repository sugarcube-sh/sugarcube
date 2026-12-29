import { describe, expect, it } from "vitest";
import { type ReadOptions, readFromMemory } from "../../src/index.js";

const number = (value: number | string) => ({ $type: "number", $value: value });

const resolver = {
    version: "2025.10",
    resolutionOrder: [
        { type: "set", name: "base", sources: [{ gap: number(8), inset: number("{gap}") }] },
        {
            type: "modifier",
            name: "brand",
            default: "plain",
            contexts: { plain: [], ocean: [{ gap: number(6) }], forest: [{ logo: number(1) }] },
        },
        {
            type: "modifier",
            name: "density",
            default: "roomy",
            contexts: { roomy: [], compact: [{ gap: number(4) }], tight: [{ gap: number(2) }] },
        },
    ],
};

function definingContexts(path: string, options?: ReadOptions): string[] {
    const files = { "tokens.resolver.json": JSON.stringify(resolver) };
    return readFromMemory({ files }, options)
        .getDefiningContexts(path)
        .map(({ modifier, name }) => `${modifier.name}: ${name}`);
}

describe("getDefiningContexts", () => {
    it("lists the contexts whose files define the token, in the resolver's order", () => {
        expect(definingContexts("gap")).toStrictEqual([
            "brand: ocean",
            "density: compact",
            "density: tight",
        ]);
    });

    it("lists a context that adds a token the sets don't have", () => {
        expect(definingContexts("logo")).toStrictEqual(["brand: forest"]);
    });

    it("lists none for a token that only refers to one a context writes", () => {
        expect(definingContexts("inset")).toStrictEqual([]);
    });

    it("lists none for a token there isn't", () => {
        expect(definingContexts("nowhere")).toStrictEqual([]);
    });

    it("knows only the permutations the read built", () => {
        expect(definingContexts("gap", { inputs: [{ density: "compact" }] })).toStrictEqual([
            "density: compact",
        ]);
    });
});
