import type {
    ColorFallbackStrategy,
    FluidViewport,
    PermutationConfig,
    Redeclare,
    StudioConfig,
    SugarcubeConfig,
    UtilitiesConfig,
    VariableNameFunction,
    VariablesConfig,
} from "../types/config.js";
import type { Direction, UtilityClassConfig } from "../types/utilities.js";
import {
    type Check,
    boolean,
    nonEmptyString,
    func,
    joinSetting,
    array,
    matching,
    number,
    object,
    oneOf,
    oneOrArray,
    optional,
    record,
    string,
} from "./checks.js";
import { EVERY_CONTEXT, findNamedModifiers } from "./combinations.js";

const source: Check<string> = (value, setting, issues): value is string => {
    if (!string(value, setting, issues)) return false;
    if (value === "") {
        issues.push({ reason: "empty-source", setting });
        return false;
    }
    if (value.includes("*") && !value.endsWith(".*")) {
        issues.push({ reason: "wrong-form", setting, value, form: "source" });
        return false;
    }
    return true;
};

const direction = oneOf<Direction>({
    top: true,
    right: true,
    bottom: true,
    left: true,
    x: true,
    y: true,
    full: true,
    all: true,
});

const utility = object<UtilityClassConfig>({
    source,
    directions: optional(oneOrArray(direction, array(direction))),
    prefix: optional(string),
    stripDuplicates: optional(boolean),
    safelist: optional(oneOrArray(boolean, array(string))),
});

const nonEmptyStrings = array(nonEmptyString);

const listOf =
    (reason: "no-selectors" | "no-groups"): Check<string[]> =>
    (value, setting, issues): value is string[] => {
        if (Array.isArray(value) && value.length === 0) {
            issues.push({ reason, setting });
            return false;
        }
        return nonEmptyStrings(value, setting, issues);
    };

const selectors = listOf("no-selectors");
const groups = listOf("no-groups");

const redeclare = oneOf<Redeclare>({ none: true, dependents: true, all: true });

const permutationFields = object<PermutationConfig>({
    input: record(string),
    selector: oneOrArray(nonEmptyString, selectors),
    atRule: optional(string),
    path: optional(string),
    group: optional(oneOrArray(nonEmptyString, groups)),
    redeclare: optional(redeclare),
});

const permutation: Check<PermutationConfig> = (
    value,
    setting,
    issues,
): value is PermutationConfig => {
    if (!permutationFields(value, setting, issues)) return false;
    const named = findNames(value);
    const missing = named.filter(({ modifier }) => !Object.hasOwn(value.input, modifier));
    for (const { field, modifier } of missing)
        issues.push({ reason: "not-in-input", setting: joinSetting(setting, field), modifier });
    if (missing.length > 0) return false;
    const unnamed = Object.keys(value.input).filter(
        (each) =>
            value.input[each] === EVERY_CONTEXT && !named.some(({ modifier }) => modifier === each),
    );
    for (const modifier of unnamed)
        issues.push({
            reason: "not-named",
            setting: joinSetting(joinSetting(setting, "input"), modifier),
            modifier,
        });
    return unnamed.length === 0;
};

function findNames({ selector, atRule = "", path = "" }: PermutationConfig) {
    const templates = { selector: [selector].flat(), atRule: [atRule], path: [path] };
    return Object.entries(templates).flatMap(([field, texts]) =>
        texts.flatMap(findNamedModifiers).map((modifier) => ({ field, modifier })),
    );
}

const variables = object<VariablesConfig>({
    path: optional(string),
    prefix: optional(string),
    case: optional(oneOf<"kebab">({ kebab: true })),
    delimiter: optional(string),
    variableName: optional(func<VariableNameFunction>()),
    layer: optional(string),
    transforms: optional(
        object<NonNullable<VariablesConfig["transforms"]>>({
            fluid: optional(object<FluidViewport>({ min: number, max: number })),
            colorFallbackStrategy: optional(
                oneOf<ColorFallbackStrategy>({ native: true, polyfill: true }),
            ),
        }),
    ),
    permutations: optional(array(permutation)),
    redeclare: optional(redeclare),
    redeclareDependents: optional(boolean),
    propagateDependents: optional(boolean),
});

const utilities = object<UtilitiesConfig>({
    path: optional(string),
    layer: optional(string),
    classes: optional(record(oneOrArray(utility, array(utility)))),
});

const studio = object<StudioConfig>({
    repository: optional(matching("repository", /^[\w.-]+\/[\w.-]+$/)),
    branch: optional(nonEmptyString),
    githubApp: optional(matching("app", /^[a-z0-9][a-z0-9-]*$/)),
    save: optional(boolean),
    signInPath: optional(matching("sign-in", /^\/(?!\/)/)),
});

export const checkConfig = object<SugarcubeConfig>({
    resolver: optional(string),
    variables: optional(variables),
    utilities: optional(utilities),
    content: optional(array(string)),
    components: optional(string),
    cube: optional(string),
    studio: optional(studio),
});
