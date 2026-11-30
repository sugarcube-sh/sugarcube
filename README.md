<h1 align="center">sugarcube</h1>

<p align="center">
  <strong>Tools for building with DTCG design tokens</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@sugarcube-sh/core"><img src="https://img.shields.io/npm/v/@sugarcube-sh/core.svg" alt="Latest Release"></a>
  <a href="https://www.npmjs.com/package/@sugarcube-sh/core"><img src="https://img.shields.io/npm/dt/@sugarcube-sh/core.svg" alt="Total Downloads"></a>
  <a href="https://github.com/sugarcube-sh/sugarcube/blob/main/LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License"></a>
</p>

---

sugarcube is a family of tools for [DTCG design tokens](https://www.designtokens.org/):

- **The build tool** ([`@sugarcube-sh/cli`](./packages/cli), [`@sugarcube-sh/vite`](./packages/vite)): connects your tokens to CSS variables, utility classes, CUBE CSS, and copy-to-own components.
- **[`dtcg`](./packages/dtcg)** (`@sugarcube-sh/dtcg`): reads DTCG tokens and resolvers, for building your own tools. `@sugarcube-sh/cli` and `@sugarcube-sh/vite` are built on it.

## The build tool

### Quick start

```bash
npx @sugarcube-sh/cli init
```

This walks you through setup: starter tokens, CUBE CSS, components, and Vite plugin. The CLI is installed locally, so you can use `sugarcube` going forward.

#### With the Vite plugin

```ts
// vite.config.ts
import sugarcube from "@sugarcube-sh/vite";

export default {
    plugins: [sugarcube()],
};
```

```ts
import "virtual:sugarcube.css";
```

#### Without the Vite plugin

```bash
sugarcube generate
```

Or add it to your npm scripts:

```json
{
    "scripts": {
        "styles:generate": "sugarcube generate",
        "styles:generate:watch": "sugarcube generate --watch",
        "tokens:validate": "sugarcube validate"
    }
}
```

[Read the build tool's docs](https://sugarcube.sh/docs)

## dtcg

```bash
npm install @sugarcube-sh/dtcg
```

```ts
import { read } from "@sugarcube-sh/dtcg/node";

const tokens = await read("tokens.resolver.json");
```

[Read dtcg's docs](https://sugarcube.sh/dtcg/docs/getting-started/introduction/)

## Packages

| Package                                                             | Description                                               |
| ------------------------------------------------------------------- | --------------------------------------------------------- |
| [`@sugarcube-sh/cli`](https://npmx.dev/package/@sugarcube-sh/cli)   | CLI for initialization, generation, and components        |
| [`@sugarcube-sh/vite`](https://npmx.dev/package/@sugarcube-sh/vite) | Vite plugin with HMR                                      |
| [`@sugarcube-sh/dtcg`](https://npmx.dev/package/@sugarcube-sh/dtcg) | Reads DTCG tokens; for building your own tools            |
| [`@sugarcube-sh/core`](https://npmx.dev/package/@sugarcube-sh/core) | Internals of the CLI and Vite plugin (no need to install) |

## License

MIT. See [LICENSE.md](./LICENSE.md).
