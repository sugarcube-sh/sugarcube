---
"@sugarcube-sh/dtcg": minor
---

**Breaking:** A CSS writer's `getDeclarations` now returns a plain list. To find out which tokens were left out of the CSS, and why, call the new `getUndeclared`.

```ts
// Before
const { declarations, undeclared } = writer.getDeclarations(dark);

// After
const declarations = writer.getDeclarations(dark);
const undeclared = writer.getUndeclared(dark);
```
