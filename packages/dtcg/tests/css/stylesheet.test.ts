import { describe, expect, it } from "vitest";
import { createCSSWriter, toCSS } from "../../src/css.js";
import { themed } from "./css-tokens.js";

const tokens = themed(
    { gap: { $type: "number", $value: 8 }, inset: { $type: "number", $value: "{gap}" } },
    { gap: { $value: 4 } },
);
const { declarations } = createCSSWriter().getDeclarations(tokens.getPermutation());

describe("toCSS", () => {
    it("writes a writer's declarations as a rule, nested in its at-rules", () => {
        expect(
            toCSS([
                { selector: ":root", declarations },
                {
                    selector: ['[data-mode="dark"]', ".dark"],
                    atRules: ["@media screen", "@layer tokens"],
                    declarations,
                },
            ]),
        ).toBe(
            [
                ":root {",
                "    --gap: 8;",
                "    --inset: var(--gap);",
                "}",
                "",
                "@media screen {",
                "    @layer tokens {",
                '        [data-mode="dark"],',
                "        .dark {",
                "            --gap: 8;",
                "            --inset: var(--gap);",
                "        }",
                "    }",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("writes lines that come from no token", () => {
        const scheme = { name: "color-scheme", value: "dark" };
        expect(toCSS([{ selector: ".dark", declarations: [scheme] }])).toBe(
            ".dark {\n    color-scheme: dark;\n}\n",
        );
    });

    it("writes what a browser may support under @supports, after the rule", () => {
        const supports = [{ condition: "(color: oklch(0 0 0))", value: "oklch(0.5 0.1 200)" }];
        const line = { name: "--brand", value: "#336699", supports };
        expect(toCSS([{ selector: ":root", declarations: [line] }])).toBe(
            [
                ":root {",
                "    --brand: #336699;",
                "}",
                "",
                "@supports (color: oklch(0 0 0)) {",
                "    :root {",
                "        --brand: oklch(0.5 0.1 200);",
                "    }",
                "}",
                "",
            ].join("\n"),
        );
    });

    it("leaves out a rule with nothing to write", () => {
        expect(toCSS([{ selector: ".same", declarations: [] }])).toBe("");
        expect(toCSS([])).toBe("");
    });
});
