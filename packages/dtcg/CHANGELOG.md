# @sugarcube-sh/dtcg

## 0.1.2

### Patch Changes

- aa29568: A default block on `html` now works the same as one on `:root`, so other blocks no longer repeat its values and override each other.
- 4877bc5: An input can now use `"*"` for every context of a modifier, such as `inputs: [{ mode: "*" }]`. `tokens.expandInput` lists the inputs it stands for.

## 0.1.1

### Patch Changes

- 769b936: `getChangesSince` now also reports changes to how the files write tokens. Previously it only reported changes to token values.
- 788608f: Rereading tokens now parses only the files whose text changed.

## 0.1.0

### Minor Changes

- 3dda530: First release. Read DTCG 2025.10 design tokens in any runtime, and build your own tools on them.
