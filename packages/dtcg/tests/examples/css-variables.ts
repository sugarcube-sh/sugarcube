// Turns tokens into CSS custom properties, one rule per theme. Each rule compares with the other
// themes it can sit inside, so a dark section still works on a high-contrast page. Brands stack with
// themes: `<html data-mode="dark" data-brand="ocean">` gets dark's values and ocean's at once.
import { type DesignTokens } from "@sugarcube-sh/dtcg";
import { createCSSWriter, toCSS } from "@sugarcube-sh/dtcg/css";

declare const tokens: DesignTokens;

const writer = createCSSWriter({ naming: { prefix: "ds" } });
const defaults = tokens.getPermutation();
const dark = tokens.getPermutation({ mode: "dark" });
const contrast = tokens.getPermutation({ mode: "contrast" });
const ocean = tokens.getPermutation({ brand: "ocean" });

const css = toCSS([
    { selector: ":root", declarations: writer.getDeclarations(defaults).declarations },
    {
        selector: '[data-mode="dark"]',
        declarations: writer.getDeclarationsDifferentFrom(dark, [defaults, contrast]),
    },
    {
        selector: '[data-mode="contrast"]',
        declarations: writer.getDeclarationsDifferentFrom(contrast, [defaults, dark]),
    },
    {
        selector: '[data-brand="ocean"]',
        declarations: writer.getDeclarationsDifferentFrom(ocean, [defaults]),
    },
]);
row(css);
