import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { formatGenerated } from "../src/shared/generated.js";

describe("formatGenerated", () => {
    it("says the CSS was generated, and how long it took in whole milliseconds", () => {
        expect(stripVTControlCharacters(formatGenerated(4.6))).toBe(
            "[sugarcube] ✓ Generated in 5ms",
        );
    });
});
