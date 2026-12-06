import { readFromMemory } from "@sugarcube-sh/dtcg";
import { describe, expect, it } from "vitest";
import { fillDefaults } from "../src/node/config/normalize.js";
import { getTokensOnDisk } from "../src/node/tokens-on-disk.js";
import { createReadOptions } from "../src/shared/read-options.js";

function loaded(variables?: Parameters<typeof fillDefaults>[0]["variables"]) {
    const resolver = "tokens/tokens.resolver.json";
    return { ...fillDefaults({ resolver, ...(variables ? { variables } : {}) }), resolver };
}

describe("getTokensOnDisk", () => {
    it("reads the config's resolver", () => {
        expect(getTokensOnDisk(loaded()).entryFile).toBe("tokens/tokens.resolver.json");
    });

    it("reads it as sugarcube reads tokens, for the permutations the config lists", () => {
        const config = loaded({ permutations: [{ input: { theme: "dark" }, selector: ".dark" }] });

        const { resolver } = readFromMemory({
            files: {
                "tokens.resolver.json": JSON.stringify({
                    version: "2025.10",
                    modifiers: { theme: { contexts: { light: [], dark: [] }, default: "light" } },
                    resolutionOrder: [{ $ref: "#/modifiers/theme" }],
                }),
            },
        });
        const { inputs, ...options } = getTokensOnDisk(config).options ?? {};
        const { inputs: _, ...expected } = createReadOptions(config);

        expect(options).toEqual(expected);
        expect(typeof inputs === "function" && resolver && inputs(resolver)).toEqual([
            { theme: "dark" },
        ]);
    });
});
