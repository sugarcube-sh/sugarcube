# @sugarcube-sh/dtcg

## 0.2.0

### Minor Changes

- 2796392: **Breaking:** `toCSS` now takes rules with your own selectors and declarations, and `getCSSBlocks` has been removed. `getDeclarationsDifferentFrom` returns only what a permutation needs "on top of" another permutation.

  ```ts
  // Before
  toCSS(
    getCSSBlocks(tokens, [
      { input: {}, selector: ":root" },
      { input: { mode: "dark" }, selector: ".dark" },
    ])
  );

  // After
  const writer = createCSSWriter();
  const light = tokens.getPermutation();
  const dark = tokens.getPermutation({ mode: "dark" });
  toCSS([
    { selector: ":root", declarations: writer.getDeclarations(light) },
    {
      selector: ".dark",
      declarations: writer.getDeclarationsDifferentFrom(dark, [light]),
    },
  ]);
  ```

- 2796392: **Breaking:** A CSS writer's `getDeclarations` now returns a plain list. To find out which tokens were left out of the CSS, call the new `getUndeclared`.

  ```ts
  // Before
  const { declarations, undeclared } = writer.getDeclarations(dark);

  // After
  const declarations = writer.getDeclarations(dark);
  const undeclared = writer.getUndeclared(dark);
  ```

### Patch Changes

- 125e29b: Writing the CSS again after a token changes is now two to three times as fast.
- 2796392: `tokens.getDefiningContexts` lists the contexts that define a token.
- 4877bc5: An input can now use `"*"` for every context of a modifier, such as `inputs: [{ mode: "*" }]`. `tokens.expandInput` lists the inputs it stands for.

## 0.1.1

### Patch Changes

- 769b936: `getChangesSince` now also reports changes to how the files write tokens. Previously it only reported changes to token values.
- 788608f: Rereading tokens now parses only the files whose text changed.

## 0.1.0

### Minor Changes

- 3dda530: First release. Read DTCG 2025.10 design tokens in any runtime, and build your own tools on them.
