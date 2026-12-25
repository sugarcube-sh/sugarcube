import type { ChooseInputs, ReadOptions } from "@sugarcube-sh/dtcg";
import type { InternalConfig } from "../types/config.js";
import { listPermutations } from "./combinations.js";
import { fluidValidator } from "./fluid.js";
import { scaleGenerator } from "./scale/generator.js";

/**
 * Builds the options for reading design tokens from the config.
 *
 * With `variables.permutations`, it reads the permutations they list, each `"*"` standing for
 * every context of its modifier. Without, it reads each context on its own.
 *
 * @param config - The config with its defaults.
 *
 * @example
 * // With permutations: [{ input: { mode: "*" }, selector: '[data-mode="{mode}"]' }]
 * readFromMemory(files, createReadOptions(config)).permutations.inputs
 * // => [{ mode: "light" }, { mode: "dark" }]
 */
export function createReadOptions(config: InternalConfig): ReadOptions {
    const listed = config.variables.permutations ?? [];
    const chooseInputs: ChooseInputs = (resolver) =>
        listPermutations(listed, resolver).map(({ input }) => input);
    return {
        inputs: listed.length > 0 ? chooseInputs : "each-context",
        generators: [scaleGenerator],
        extensionValidators: [fluidValidator],
        hexStringColors: true,
        ignoreUnknownProperties: true,
    };
}
