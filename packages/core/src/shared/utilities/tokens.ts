import type { Token } from "@sugarcube-sh/dtcg";
import type { CSSDeclarations } from "@sugarcube-sh/dtcg/css";
import type { Declarations } from "../css/declare.js";
import { writesToken } from "../css/groups.js";

export type UtilityVariable = { property: string; name: string };

/**
 * A token utility classes can use, with its variable.
 *
 * - `name` is its variable's name, such as `"--color-primary"`.
 * - `variables` has a variable for each CSS property, for a typography token.
 * - `reason` says why a token has no variable: it's private, it has no value CSS can use, or the
 *   `group` of every permutation leaves it out.
 */
export type UtilityToken =
    | { token: Token; name: string }
    | { token: Token; variables: UtilityVariable[] }
    | { token: Token; reason: "private" | "unwritten" | "not-in-a-group" };

/**
 * Gets the tokens utility classes can use, with each one's variable.
 *
 * @param declared - The variables from `declare`.
 *
 * @example
 * getUtilityTokens(declare(tokens, config)).map(({ token }) => token.path)
 * // => ["color.blue.500", "color.blue.300", "color.primary", "button.background", "space.sm", "space.md"]
 */
export function getUtilityTokens({ entries }: Declarations): UtilityToken[] {
    const declarations = [...new Set(entries.map(({ declared }) => declared))];
    const byPath = new Map<string, UtilityToken>();
    for (const declared of declarations) {
        for (const each of getDeclaredUtilityTokens(declared)) {
            const { token } = each;
            if (byPath.has(token.path)) continue;
            const isWritten = entries.some((entry) => writesToken(entry, token.path));
            byPath.set(token.path, isWritten ? each : { token, reason: "not-in-a-group" });
        }
    }
    for (const { undeclared } of declarations) {
        for (const { token, reason } of undeclared) {
            if (byPath.has(token.path)) continue;
            byPath.set(token.path, {
                token,
                reason: reason === "skipped" ? "private" : "unwritten",
            });
        }
    }
    return [...byPath.values()];
}

function getDeclaredUtilityTokens({ declarations }: CSSDeclarations): UtilityToken[] {
    const listed: UtilityToken[] = [];
    const parts = new Map<Token, UtilityVariable[]>();
    for (const { token, name, cssProperty: property } of declarations) {
        if (property === undefined) {
            listed.push({ token, name });
            continue;
        }
        const variables = parts.get(token);
        if (variables) {
            variables.push({ property, name });
            continue;
        }
        const firstPart = [{ property, name }];
        parts.set(token, firstPart);
        listed.push({ token, variables: firstPart });
    }
    return listed;
}
