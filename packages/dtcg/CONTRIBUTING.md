# Contributing to @sugarcube-sh/dtcg

Bug reports and fixes are welcome. For a new feature or a public API change, open an
[issue](https://github.com/sugarcube-sh/sugarcube/issues) first.

## Setup

You need Node 22.14 or later and pnpm 11. From the repository's root:

```bash
pnpm install
pnpm --filter @sugarcube-sh/dtcg test         # every test, including the type tests
pnpm --filter @sugarcube-sh/dtcg type-check
pnpm --filter @sugarcube-sh/dtcg bench        # the read benchmark
pnpm lint
pnpm fmt
```

## Where code lives

- `src/index.ts`, `node.ts`, `values.ts`, `css.ts` and `editor.ts` are the entry points. They only
  re-export; inside the package, import from the file itself.
- Only `src/node.ts` and `src/node/` may use Node's APIs. Everything else must run anywhere.
  `type-check` will fail on a stray `node:` import.

## The spec

Follow the [2025.10 specifications](https://www.designtokens.org/TR/2025.10/format/) exactly. Name
the section a rule comes from in its test, such as "Format 6.4.3". Where the spec is unclear, open an
issue rather than choosing blindly.

## Adding a problem

1. Add its kind to `DiagnosticDetailByKind` in `src/model/diagnostic.ts`, with TSDoc.
2. Add its severity and message to `src/error-messages.ts`. Messages are plain, lowercase, with no
   full stop and no location: "comments aren't allowed".
3. Add an example to `tests/read/messages.test.ts`.

## Tests

- For a bug, write the failing test first.
- Tests check a problem's `kind` and `detail`, never its message.
- Most reader tests are folders in `tests/read/cases/`: an `input/` folder and an `expected.json`.
  Copy a nearby case to start.

## Pull requests

- Add a changeset (`pnpm changeset`) if users would notice the change.
- Write `Fixes #123` in the description if it fixes an issue.

By contributing, you agree that your contributions are licensed under the [MIT license](./LICENSE.md).
