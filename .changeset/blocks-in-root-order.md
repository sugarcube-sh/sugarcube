---
"@sugarcube-sh/core": patch
"@sugarcube-sh/cli": patch
"@sugarcube-sh/vite": patch
---

Each block now writes its variables in the same order as `:root`. If you commit your CSS, you might see some lines move the next time you build. The values don't change.
