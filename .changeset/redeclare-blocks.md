---
"@sugarcube-sh/dtcg": patch
---

`redeclare` in `getCSSBlocks` now also takes `"none"`, `"dependents"` and `"all"`, and a block can name the `file` it goes in. Each block's `reliesOn` lists the blocks it counts on to be on the page.
