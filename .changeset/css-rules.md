---
"@sugarcube-sh/dtcg": minor
---

**Breaking:** `toCSS` now takes rules with your own selectors and declarations, and `getCSSBlocks` has been removed. `getDeclarationsDifferentFrom` returns only what a permutation needs "on top of" another permutation.

```ts
// Before
toCSS(
    getCSSBlocks(tokens, [
        { input: {}, selector: ":root" },
        { input: { mode: "dark" }, selector: ".dark" },
    ]),
);

// After
const writer = createCSSWriter();
const light = tokens.getPermutation();
const dark = tokens.getPermutation({ mode: "dark" });
toCSS([
    { selector: ":root", declarations: writer.getDeclarations(light) },
    { selector: ".dark", declarations: writer.getDeclarationsDifferentFrom(dark, [light]) },
]);
```
