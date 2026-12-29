---
"@sugarcube-sh/core": patch
"@sugarcube-sh/cli": patch
"@sugarcube-sh/vite": patch
---

A new `redeclare` setting chooses how much each block writes: `"none"`, `"dependents"` or `"all"`. It replaces `redeclareDependents`, which still works, with a warning, until 1.0.
