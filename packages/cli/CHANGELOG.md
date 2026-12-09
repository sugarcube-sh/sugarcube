# @sugarcube-sh/cli

## 0.2.0

### Minor Changes

This PR was opened by the [Changesets release](https://github.com/changesets/action) GitHub action. When you're ready to do a release, you can merge this and publish to npm yourself or [setup this action to publish automatically](https://github.com/changesets/action#with-publishing). If you're not ready to do a release yet, that's fine, whenever you add more changesets to main, this PR will be updated.


# Releases
## @sugarcube-sh/cli@0.2.0

### Minor Changes

Sugarcube 0.2 is a rebuild. Both the CLI and the Vite plugin move onto a new engine: `@sugarcube-sh/dtcg`.

Most projects upgrade without changing anything. The new engine is stricter about the DTCG spec, though, so a few mistakes older versions let through are now errors. Start by checking your tokens: the steps below take you through it.

### ✅ Upgrading

Both `@sugarcube-sh/cli` and `@sugarcube-sh/vite` now require Node 22.14 or later (and Vite 7 or 8 if you use `@sugarcube-sh/vite`).

1. Save a copy of the CSS sugarcube writes now, so you can compare it afterwards.
2. Update the packages you use:

   ```sh
   npm install -D @sugarcube-sh/cli@latest
   npm install -D @sugarcube-sh/vite@latest
   ```

3. Check your tokens:

   ```sh
   npx sugarcube validate
   ```

   It lists every problem at once, along with the file and line it's on.

4. Build, and compare the CSS with your copy. The rest of these notes explain each kind of difference you might see.

### 🔧 What might need a change from you

#### Mistakes that used to slip through are now errors

The last version of sugarcube caught most but not all mistakes. Now each one is an error: the CLI writes no CSS, and `vite build` fails. (Your last good CSS stays on the page.)

Every error says what's wrong and where:

```text
base.json:6:7  error[misspelt-property]
  `$descripton` is not a token property
  6 |       "$descripton": "body text"
    |       ^^^^^^^^^^^^^ did you mean `$description`?
```

These are the ones you're most likely to see after upgrading.

##### A typography token without all five parts

The spec says a typography token has a `fontFamily`, `fontSize`, `fontWeight`, `letterSpacing` and `lineHeight`. Sugarcube used to write whichever parts you'd given as separate variables. Now a token with parts missing is an error because without all five it isn't a typography token (according to the spec), and other tools reading the same file would reject it.

##### A modifier with no `default`

The spec lets a modifier leave out `default`, but then whatever reads your tokens has to be told which context to use. sugarcube writes every context at once so it needs the `default` to know which context goes in `:root`. It used to pick the first context without telling you. Now it asks you to choose:

```json
{
  "type": "modifier",
  "name": "mode",
  "default": "light",
  "contexts": {
    "light": [],
    "dark": [{ "$ref": "./dark.json" }]
  }
}
```

You don't need one if your config lists `variables.permutations`, because those say where each context goes.

##### A token file listed straight in `resolutionOrder`

The spec only allows sets and modifiers in `resolutionOrder`. Sugarcube used to skip a token file listed there, so its tokens were missing from your CSS. Now it's an error. Put the file in a set's `sources` instead.

##### A colour's `hex` that isn't six digits

The spec says a colour's `hex` is a six-digit fallback. Sugarcube used to ignore the `hex` completely, so a short one didn't matter. Now it's checked, so write `"#fff"` as `"#ffffff"`. Transparency goes in `alpha`, so `"#0000000D"` becomes `"#000000"` with an `alpha` of `0.05`.

##### Two tokens that make the same CSS variable

`color.brand-primary` and `color.brand.primary` both become `--color-brand-primary`. sugarcube used to write both, so the second replaced the first. Now it's an error. Rename one of them.

##### A misspelt `$ref` in your resolver's `sources`

A source written as `{ "$re": "./base.json" }` used to be read as tokens written in the resolver, with an unknown key that was ignored. So the file was never read, and its tokens were missing from your CSS. Now it's an error that asks "did you mean `$ref`?".

Some values used to finish the build but write CSS that didn't work. They now error, too. For example, a reference where only a plain value is allowed, an empty font list, or a reference to a token of the wrong type. There are also some rarer forms the spec doesn't allow, such as a name starting with `$`, `$extends` without braces, or a key the spec doesn't define (put your own data in `$extensions`). The error tells you what to write for each one. A resolver with no tokens at all is an error too. It used to write empty CSS.

#### Gradient variables only contain their stops

A gradient token used to come out as a whole `linear-gradient()`. But a gradient token doesn't say whether it's linear, radial or conic, or which way it goes. So now its variable just has the colours and their positions, and you choose the gradient:

```css
/* Before */
--fade: linear-gradient(#ffffff 0%, #000000 100%);

/* Now */
--fade: #ffffff 0%, #000000 100%;
```

Wrap each place you use it:

```css
.hero {
  background-image: linear-gradient(to right, var(--fade));
}
```

#### Some utility classes are no longer made

- **`background-image` classes from gradient tokens,** for the same reason: sugarcube can't know which gradient you want. Write the class manually, such as `.bg-fade { background-image: linear-gradient(to right, var(--fade)); }`.
- **`text-shadow` classes.** A DTCG shadow always has a `spread`, which `text-shadow` doesn't accept, so browsers ignored every one of these classes anyway.
- **Typography classes.**

In each case, sugarcube warns you, so you'll know which entry in your config makes nothing.

#### Theme blocks might be longer

A theme block used to list only the variables the theme changes, unless you turned on `propagateDependents`. Now `propagateDependents`'s behaviour is the default, under a new name, `redeclareDependents`. Each theme block also lists the variables that refer to the ones it changes. For example, if `color.text` refers to `color.neutral.900`, and dark mode changes `color.neutral.900`:

```css
/* Before */
[data-mode="dark"] {
  --color-neutral-900: rgb(255 255 255);
}

/* Now */
[data-mode="dark"] {
  --color-neutral-900: rgb(255 255 255);
  --color-text: var(--color-neutral-900);
}
```

This is what makes a theme work on nested elements.

If you only put themes on `<html>`, the extra lines change nothing, and you can turn them off:

```ts
export default defineConfig({
  variables: { redeclareDependents: false },
});
```

If you'd already turned on `propagateDependents`, your CSS is the same as before. Rename the setting to `redeclareDependents`, or remove it, since it's now the default.

#### Three flags were removed or renamed

- `generate --force` is gone. It never did anything, so remove it from your scripts.
- `components --overwrite` is now `components --force`, and `-o` is short for `--output`, as on `cube`.
- `cube -f` is gone. Use `cube --force`.

#### Your config is checked more closely

- A setting sugarcube doesn't know is now an error, such as `` `varibles` is not a setting ``. Before, a misspelt setting was ignored, and you got its default maybe without knowing.
- A `sugarcube.config.ts` that exports nothing is an error.
- `--fluid-min` and `--fluid-max` must be numbers.
- In TypeScript configs, `VariableNameFn` is now `VariableNameFunction`.

#### A colour object is written from its numbers

A colour written as an object, with `components` and a `hex`, is written to CSS from its `components`, even if the `hex` says something different. The spec calls the `hex` a fallback, not the colour. If yours disagree, fix the `hex`. Colours written as a hex string, such as `"#e11d48"`, are written exactly as before. Note, this latter is sugarcube behaviour only. The spec does not allow plain hex strings as colour tokens.

#### `validate` asks for a resolver when you give it several token files

`sugarcube validate tokens/` with several token files and no resolver now asks you for a resolver because only a resolver says which file wins when two write the same token. Before, it read them together in path order.

#### A resolver in a hidden folder isn't found on its own

Sugarcube no longer looks inside hidden folders when it searches for your resolver. You can still put it in one but you'll have to name it explicitly in your config with the `resolver` key.

#### If a script reads sugarcube's output

- Every message is worded differently, so check any patterns your scripts match.
- `analyze` exits with code 1 when your tokens have errors, as `lint` does. With `--json`, problems go to stderr.
- `analyze impact --json`: `type` is replaced by `definitions`, one entry per place the token is written, and `consumers` is now `uses`.
- `analyze unused --json`: `scanned.forVarReferences` and `scanned.forUtilityClasses` are now `scanned.stylesheets` and `scanned.markup`.
- `lint --json`: `noFallback` and `fallback` are now `withoutFallback` and `withFallback`.

### 👀 Highlights

#### Every mistake and better diagnostics

When something's wrong, sugarcube lists every problem at once. Each one starts with the file, line and column, which most terminals and editors let you click. It shows the line from your file, marks the problem, and suggests a fix when there's a clear one.

```text
base.json:5:17  error[invalid-value]
  a dimension can't be a string
  5 |       "$value": "16px"
    |                 ^^^^^^ write `{ "value": 16, "unit": "px" }`
```

A problem that only affects some of your themes says which ones, such as "in mode: dark". And a mistake in `sugarcube.config.ts` names the setting and what it should be, where previously it simply used to say "Invalid input".

#### Watch mode and Vite keep going through mistakes

`generate --watch` and the Vite plugin no longer stop when a file is broken, even when it's broken at start-up. They show the problem, keep your last good CSS (or write none, if there wasn't any yet), and build again as soon as you fix it, saying `✓ Generated in 5ms` so you can see the fix worked. They also pick up changes to `sugarcube.config.ts` without a restart, and watch exactly the token files your resolver uses. New tokens get their utility classes in Vite without a restart.

#### See what a change would affect

`sugarcube analyze impact color.neutral.900` shows every token that refers to it, as a tree, and every CSS and markup file that uses each one:

```text
color.neutral.900                      0
├─ color.neutral.on.loud               7   css/badge.css  react/badge.css  +5 more
│  └─ color.on.loud                    8   css/badge.css  react/badge.css  +6 more
└─ color.neutral.text.normal           0
   └─ color.text.normal               28   accordion.css  dropdown-menu.css  +9 more
```

#### More of the spec, and more control over names

- Every DTCG colour space is written to CSS, from `oklch()` and `lab()` to Display P3 and Rec 2020.
- New `variables.case` and `variables.delimiter` settings, for names like `--color_brandPrimary`.
- Comments and trailing commas are allowed in your resolver.

#### A smaller install

Installing the CLI now puts 59 packages in `node_modules` instead of 81, at about half the size. `zod` and `execa` are gone. The Vite plugin, not counting Vite itself, is about a third smaller.

### 👉 Everything else

#### Fixes

- A shadow list that refers to a shadow token, a gradient that refers to another gradient, a whole typography reference, and a line height of `0` all write working CSS now.
- A dash pattern is written as `dashed`.
- Font names that start with a digit, match a CSS keyword, or contain a quote are quoted correctly.
- Numbers come out as you wrote them, with no `30.000000000000004%`.
- Gradient stops stay between 0% and 100%.
- Variable names browsers would drop are escaped, such as `--space-1\/2`, in your variables and utility classes.
- Tokens come out in the order you wrote them. Whole-number names like `space.100` no longer jump to the top of their group.
- A token that refers to a private composite token keeps the `var()`s inside it.
- A theme block whose selector isn't `:root` no longer misses variables it shares with the first block.
- Fluid sizes are worked out the same way as Utopia's calculator, and a size that shrinks as the screen gets wider works.
- A token that refers to a private fluid size is fluid too, and a fluid size with its own range keeps it when its value is a reference.
- With the `polyfill` colour fallback: transparency is kept, every colour space except sRGB and HSL gets a fallback (inside shadows and gradients too), and a later theme only writes what changed.
- Utility classes come in your config's order, each shorthand before its longhands, so `px-4 pl-0` really has no left padding.
- Two utility entries with the same prefix both keep their directions.
- Removing the last utility class from your markup empties your utilities file. Before, the old classes stayed in it.
- More tokens get utility classes: paths that mix hyphens and dots, tokens only some themes define, `$root` tokens, names with spaces, `line-height` from dimension tokens and `font-weight` from number tokens.
- A utility entry without a `prefix` can use `directions` and `stripDuplicates`.
- With `stripDuplicates`, a class written in full, such as `.text-text-primary`, uses the token it names. It used to use the token with the shorter path, `color.primary`.
- A utility `source` without `*` gives you the tokens under it, as `.*` does. A `source` naming a single token, such as `"space.gutter"`, now makes no classes and warns. It used to give every class that one token's value.
- Settings beside a `$ref` in your resolver work, so `"default": "dark"` there makes dark the default.
- A group written across several files is merged setting by setting, instead of the last file replacing the others.
- A reference with no type takes the type of the token it points to.
- `$extensions` next to `$extends` are merged with the ones it brings in. And a token's `$ref` takes only the value it points to, not the other token's `$description` and `$extensions`.
- Marking a set private keeps all of its files out of your CSS.
- Permutation inputs in your config match whatever their case.
- A token file that can't be read is one problem, not one for every reference into it.
- A mistake in your tokens no longer brings warnings about utility classes as well, such as `padding` making no classes, since the missing tokens may be why.
- A problem in a token file that your resolver names by its full path shows the right file.
- `generate --resolver` wins when several resolvers could be found.
- `validate` with no paths checks what `generate` builds. It also reads `.tokens` files, skips `node_modules` and hidden folders, and no longer mistakes `package.json` for a token file.
- A save that lands while a file is being read no longer leaves watch mode or Vite stuck with a half-written file.
- On Linux, each save is built and reloaded once, not twice.
- Deleting `sugarcube.config.ts` while watching is reported, and it's read again when it's back. Before, watch mode wrote CSS to the default paths.
- An edit to `sugarcube.config.js` is picked up while watching, and a mistake in it is reported.
- The Vite plugin finds `sugarcube.config.ts` in Vite's root, so it works from the top of a monorepo. Tools that only load your Vite config, such as Vitest, no longer trigger a read.
- `lint` no longer flags variables your utility classes set.
- `components` runs your package manager once, and writes each file once.

#### Newly accepted

A byte order mark at the start of a file, JSON Pointers into part of a value, `$`, `.`, `{` and `}` in set and modifier names, settings next to a set's `$ref` in a list of sources, `$deprecated` on a group, a later file changing a token's `$type`, types and `$extends` that reach across files, a `$root` token written with `$ref`, `$extends` at the top of a token file, and `directions: "x"` written as one string.

#### New warnings

None of these change your CSS:

- A property a value's type doesn't have, such as Figma's `paragraphSpacing` in a typography token. The rest of the token is written as before.
- A key written twice in the same object.
- A reference to a token marked `$deprecated`, with the reason it gives.
- A token name with a space at the start or end.
- A theme file whose default theme isn't its first block.
- Fluid text that can't be zoomed to 200%, which WCAG 1.4.4 asks for.
- A `polyfill` colour with no `hex`.
- A `$` key the spec doesn't define next to a file's tokens, such as `$metadata`. It's still ignored.
- Two tokens making the same utility class, a utility entry that makes no classes (and why), a utility entry whose classes an earlier entry already makes, and a `safelist` name that matches no token.

#### Deprecated

These still work, with a warning, and will stop working in a later release:

- `colorFallbackStrategy: "polyfill"` and `--color-fallback polyfill`
- `directions: "full"` in utilities. Use `"all"`.
- `propagateDependents`. It's now called `redeclareDependents`.

`prefersColorScheme: true` in a modifier's `$extensions` no longer warns. It already did nothing, so remove it, and use `variables.permutations` with an `atRule` for a `prefers-color-scheme` block instead.

### Patch Changes

- Updated dependencies [3dda530]
- Updated dependencies [3dda530]
  - @sugarcube-sh/core@0.3.0
  - @sugarcube-sh/dtcg@0.1.0
## @sugarcube-sh/core@0.3.0

### Minor Changes

- 3dda530: Rebuilt on `@sugarcube-sh/dtcg`. sugarcube's CLI and Vite plugin use it, so see their changelogs for what changed.

### Patch Changes

- Updated dependencies [3dda530]
  - @sugarcube-sh/dtcg@0.1.0
## @sugarcube-sh/dtcg@0.1.0

### Minor Changes

- 3dda530: First release. Read DTCG 2025.10 design tokens in any runtime, and build your own tools on them.
## @sugarcube-sh/vite@0.2.0

### Minor Changes

Sugarcube 0.2 is a rebuild. Both the CLI and the Vite plugin move onto a new engine: `@sugarcube-sh/dtcg`.

Most projects upgrade without changing anything. The new engine is stricter about the DTCG spec, though, so a few mistakes older versions let through are now errors. Start by checking your tokens: the steps below take you through it.

### ✅ Upgrading

Both `@sugarcube-sh/cli` and `@sugarcube-sh/vite` now require Node 22.14 or later (and Vite 7 or 8 if you use `@sugarcube-sh/vite`).

1. Save a copy of the CSS sugarcube writes now, so you can compare it afterwards.
2. Update the packages you use:

   ```sh
   npm install -D @sugarcube-sh/cli@latest
   npm install -D @sugarcube-sh/vite@latest
   ```

3. Check your tokens:

   ```sh
   npx sugarcube validate
   ```

   It lists every problem at once, along with the file and line it's on.

4. Build, and compare the CSS with your copy. The rest of these notes explain each kind of difference you might see.

### 🔧 What might need a change from you

#### Mistakes that used to slip through are now errors

The last version of sugarcube caught most but not all mistakes. Now each one is an error: the CLI writes no CSS, and `vite build` fails. (Your last good CSS stays on the page.)

Every error says what's wrong and where:

```text
base.json:6:7  error[misspelt-property]
  `$descripton` is not a token property
  6 |       "$descripton": "body text"
    |       ^^^^^^^^^^^^^ did you mean `$description`?
```

These are the ones you're most likely to see after upgrading.

##### A typography token without all five parts

The spec says a typography token has a `fontFamily`, `fontSize`, `fontWeight`, `letterSpacing` and `lineHeight`. Sugarcube used to write whichever parts you'd given as separate variables. Now a token with parts missing is an error because without all five it isn't a typography token (according to the spec), and other tools reading the same file would reject it.

##### A modifier with no `default`

The spec lets a modifier leave out `default`, but then whatever reads your tokens has to be told which context to use. sugarcube writes every context at once so it needs the `default` to know which context goes in `:root`. It used to pick the first context without telling you. Now it asks you to choose:

```json
{
  "type": "modifier",
  "name": "mode",
  "default": "light",
  "contexts": {
    "light": [],
    "dark": [{ "$ref": "./dark.json" }]
  }
}
```

You don't need one if your config lists `variables.permutations`, because those say where each context goes.

##### A token file listed straight in `resolutionOrder`

The spec only allows sets and modifiers in `resolutionOrder`. Sugarcube used to skip a token file listed there, so its tokens were missing from your CSS. Now it's an error. Put the file in a set's `sources` instead.

##### A colour's `hex` that isn't six digits

The spec says a colour's `hex` is a six-digit fallback. Sugarcube used to ignore the `hex` completely, so a short one didn't matter. Now it's checked, so write `"#fff"` as `"#ffffff"`. Transparency goes in `alpha`, so `"#0000000D"` becomes `"#000000"` with an `alpha` of `0.05`.

##### Two tokens that make the same CSS variable

`color.brand-primary` and `color.brand.primary` both become `--color-brand-primary`. sugarcube used to write both, so the second replaced the first. Now it's an error. Rename one of them.

##### A misspelt `$ref` in your resolver's `sources`

A source written as `{ "$re": "./base.json" }` used to be read as tokens written in the resolver, with an unknown key that was ignored. So the file was never read, and its tokens were missing from your CSS. Now it's an error that asks "did you mean `$ref`?".

Some values used to finish the build but write CSS that didn't work. They now error, too. For example, a reference where only a plain value is allowed, an empty font list, or a reference to a token of the wrong type. There are also some rarer forms the spec doesn't allow, such as a name starting with `$`, `$extends` without braces, or a key the spec doesn't define (put your own data in `$extensions`). The error tells you what to write for each one. A resolver with no tokens at all is an error too. It used to write empty CSS.

#### Gradient variables only contain their stops

A gradient token used to come out as a whole `linear-gradient()`. But a gradient token doesn't say whether it's linear, radial or conic, or which way it goes. So now its variable just has the colours and their positions, and you choose the gradient:

```css
/* Before */
--fade: linear-gradient(#ffffff 0%, #000000 100%);

/* Now */
--fade: #ffffff 0%, #000000 100%;
```

Wrap each place you use it:

```css
.hero {
  background-image: linear-gradient(to right, var(--fade));
}
```

#### Some utility classes are no longer made

- **`background-image` classes from gradient tokens,** for the same reason: sugarcube can't know which gradient you want. Write the class manually, such as `.bg-fade { background-image: linear-gradient(to right, var(--fade)); }`.
- **`text-shadow` classes.** A DTCG shadow always has a `spread`, which `text-shadow` doesn't accept, so browsers ignored every one of these classes anyway.
- **Typography classes.**

In each case, sugarcube warns you, so you'll know which entry in your config makes nothing.

#### Theme blocks might be longer

A theme block used to list only the variables the theme changes, unless you turned on `propagateDependents`. Now `propagateDependents`'s behaviour is the default, under a new name, `redeclareDependents`. Each theme block also lists the variables that refer to the ones it changes. For example, if `color.text` refers to `color.neutral.900`, and dark mode changes `color.neutral.900`:

```css
/* Before */
[data-mode="dark"] {
  --color-neutral-900: rgb(255 255 255);
}

/* Now */
[data-mode="dark"] {
  --color-neutral-900: rgb(255 255 255);
  --color-text: var(--color-neutral-900);
}
```

This is what makes a theme work on nested elements.

If you only put themes on `<html>`, the extra lines change nothing, and you can turn them off:

```ts
export default defineConfig({
  variables: { redeclareDependents: false },
});
```

If you'd already turned on `propagateDependents`, your CSS is the same as before. Rename the setting to `redeclareDependents`, or remove it, since it's now the default.

#### Three flags were removed or renamed

- `generate --force` is gone. It never did anything, so remove it from your scripts.
- `components --overwrite` is now `components --force`, and `-o` is short for `--output`, as on `cube`.
- `cube -f` is gone. Use `cube --force`.

#### Your config is checked more closely

- A setting sugarcube doesn't know is now an error, such as `` `varibles` is not a setting ``. Before, a misspelt setting was ignored, and you got its default maybe without knowing.
- A `sugarcube.config.ts` that exports nothing is an error.
- `--fluid-min` and `--fluid-max` must be numbers.
- In TypeScript configs, `VariableNameFn` is now `VariableNameFunction`.

#### A colour object is written from its numbers

A colour written as an object, with `components` and a `hex`, is written to CSS from its `components`, even if the `hex` says something different. The spec calls the `hex` a fallback, not the colour. If yours disagree, fix the `hex`. Colours written as a hex string, such as `"#e11d48"`, are written exactly as before. Note, this latter is sugarcube behaviour only. The spec does not allow plain hex strings as colour tokens.

#### `validate` asks for a resolver when you give it several token files

`sugarcube validate tokens/` with several token files and no resolver now asks you for a resolver because only a resolver says which file wins when two write the same token. Before, it read them together in path order.

#### A resolver in a hidden folder isn't found on its own

Sugarcube no longer looks inside hidden folders when it searches for your resolver. You can still put it in one but you'll have to name it explicitly in your config with the `resolver` key.

#### If a script reads sugarcube's output

- Every message is worded differently, so check any patterns your scripts match.
- `analyze` exits with code 1 when your tokens have errors, as `lint` does. With `--json`, problems go to stderr.
- `analyze impact --json`: `type` is replaced by `definitions`, one entry per place the token is written, and `consumers` is now `uses`.
- `analyze unused --json`: `scanned.forVarReferences` and `scanned.forUtilityClasses` are now `scanned.stylesheets` and `scanned.markup`.
- `lint --json`: `noFallback` and `fallback` are now `withoutFallback` and `withFallback`.

### 👀 Highlights

#### Every mistake and better diagnostics

When something's wrong, sugarcube lists every problem at once. Each one starts with the file, line and column, which most terminals and editors let you click. It shows the line from your file, marks the problem, and suggests a fix when there's a clear one.

```text
base.json:5:17  error[invalid-value]
  a dimension can't be a string
  5 |       "$value": "16px"
    |                 ^^^^^^ write `{ "value": 16, "unit": "px" }`
```

A problem that only affects some of your themes says which ones, such as "in mode: dark". And a mistake in `sugarcube.config.ts` names the setting and what it should be, where previously it simply used to say "Invalid input".

#### Watch mode and Vite keep going through mistakes

`generate --watch` and the Vite plugin no longer stop when a file is broken, even when it's broken at start-up. They show the problem, keep your last good CSS (or write none, if there wasn't any yet), and build again as soon as you fix it, saying `✓ Generated in 5ms` so you can see the fix worked. They also pick up changes to `sugarcube.config.ts` without a restart, and watch exactly the token files your resolver uses. New tokens get their utility classes in Vite without a restart.

#### See what a change would affect

`sugarcube analyze impact color.neutral.900` shows every token that refers to it, as a tree, and every CSS and markup file that uses each one:

```text
color.neutral.900                      0
├─ color.neutral.on.loud               7   css/badge.css  react/badge.css  +5 more
│  └─ color.on.loud                    8   css/badge.css  react/badge.css  +6 more
└─ color.neutral.text.normal           0
   └─ color.text.normal               28   accordion.css  dropdown-menu.css  +9 more
```

#### More of the spec, and more control over names

- Every DTCG colour space is written to CSS, from `oklch()` and `lab()` to Display P3 and Rec 2020.
- New `variables.case` and `variables.delimiter` settings, for names like `--color_brandPrimary`.
- Comments and trailing commas are allowed in your resolver.

#### A smaller install

Installing the CLI now puts 59 packages in `node_modules` instead of 81, at about half the size. `zod` and `execa` are gone. The Vite plugin, not counting Vite itself, is about a third smaller.

### 👉 Everything else

#### Fixes

- A shadow list that refers to a shadow token, a gradient that refers to another gradient, a whole typography reference, and a line height of `0` all write working CSS now.
- A dash pattern is written as `dashed`.
- Font names that start with a digit, match a CSS keyword, or contain a quote are quoted correctly.
- Numbers come out as you wrote them, with no `30.000000000000004%`.
- Gradient stops stay between 0% and 100%.
- Variable names browsers would drop are escaped, such as `--space-1\/2`, in your variables and utility classes.
- Tokens come out in the order you wrote them. Whole-number names like `space.100` no longer jump to the top of their group.
- A token that refers to a private composite token keeps the `var()`s inside it.
- A theme block whose selector isn't `:root` no longer misses variables it shares with the first block.
- Fluid sizes are worked out the same way as Utopia's calculator, and a size that shrinks as the screen gets wider works.
- A token that refers to a private fluid size is fluid too, and a fluid size with its own range keeps it when its value is a reference.
- With the `polyfill` colour fallback: transparency is kept, every colour space except sRGB and HSL gets a fallback (inside shadows and gradients too), and a later theme only writes what changed.
- Utility classes come in your config's order, each shorthand before its longhands, so `px-4 pl-0` really has no left padding.
- Two utility entries with the same prefix both keep their directions.
- Removing the last utility class from your markup empties your utilities file. Before, the old classes stayed in it.
- More tokens get utility classes: paths that mix hyphens and dots, tokens only some themes define, `$root` tokens, names with spaces, `line-height` from dimension tokens and `font-weight` from number tokens.
- A utility entry without a `prefix` can use `directions` and `stripDuplicates`.
- With `stripDuplicates`, a class written in full, such as `.text-text-primary`, uses the token it names. It used to use the token with the shorter path, `color.primary`.
- A utility `source` without `*` gives you the tokens under it, as `.*` does. A `source` naming a single token, such as `"space.gutter"`, now makes no classes and warns. It used to give every class that one token's value.
- Settings beside a `$ref` in your resolver work, so `"default": "dark"` there makes dark the default.
- A group written across several files is merged setting by setting, instead of the last file replacing the others.
- A reference with no type takes the type of the token it points to.
- `$extensions` next to `$extends` are merged with the ones it brings in. And a token's `$ref` takes only the value it points to, not the other token's `$description` and `$extensions`.
- Marking a set private keeps all of its files out of your CSS.
- Permutation inputs in your config match whatever their case.
- A token file that can't be read is one problem, not one for every reference into it.
- A mistake in your tokens no longer brings warnings about utility classes as well, such as `padding` making no classes, since the missing tokens may be why.
- A problem in a token file that your resolver names by its full path shows the right file.
- `generate --resolver` wins when several resolvers could be found.
- `validate` with no paths checks what `generate` builds. It also reads `.tokens` files, skips `node_modules` and hidden folders, and no longer mistakes `package.json` for a token file.
- A save that lands while a file is being read no longer leaves watch mode or Vite stuck with a half-written file.
- On Linux, each save is built and reloaded once, not twice.
- Deleting `sugarcube.config.ts` while watching is reported, and it's read again when it's back. Before, watch mode wrote CSS to the default paths.
- An edit to `sugarcube.config.js` is picked up while watching, and a mistake in it is reported.
- The Vite plugin finds `sugarcube.config.ts` in Vite's root, so it works from the top of a monorepo. Tools that only load your Vite config, such as Vitest, no longer trigger a read.
- `lint` no longer flags variables your utility classes set.
- `components` runs your package manager once, and writes each file once.

#### Newly accepted

A byte order mark at the start of a file, JSON Pointers into part of a value, `$`, `.`, `{` and `}` in set and modifier names, settings next to a set's `$ref` in a list of sources, `$deprecated` on a group, a later file changing a token's `$type`, types and `$extends` that reach across files, a `$root` token written with `$ref`, `$extends` at the top of a token file, and `directions: "x"` written as one string.

#### New warnings

None of these change your CSS:

- A property a value's type doesn't have, such as Figma's `paragraphSpacing` in a typography token. The rest of the token is written as before.
- A key written twice in the same object.
- A reference to a token marked `$deprecated`, with the reason it gives.
- A token name with a space at the start or end.
- A theme file whose default theme isn't its first block.
- Fluid text that can't be zoomed to 200%, which WCAG 1.4.4 asks for.
- A `polyfill` colour with no `hex`.
- A `$` key the spec doesn't define next to a file's tokens, such as `$metadata`. It's still ignored.
- Two tokens making the same utility class, a utility entry that makes no classes (and why), a utility entry whose classes an earlier entry already makes, and a `safelist` name that matches no token.

#### Deprecated

These still work, with a warning, and will stop working in a later release:

- `colorFallbackStrategy: "polyfill"` and `--color-fallback polyfill`
- `directions: "full"` in utilities. Use `"all"`.
- `propagateDependents`. It's now called `redeclareDependents`.

`prefersColorScheme: true` in a modifier's `$extensions` no longer warns. It already did nothing, so remove it, and use `variables.permutations` with an `atRule` for a `prefers-color-scheme` block instead.

### Patch Changes

- Updated dependencies [3dda530]
- Updated dependencies [3dda530]
  - @sugarcube-sh/core@0.3.0
  - @sugarcube-sh/dtcg@0.1.0
## @sugarcube-sh/dtcg-vite@0.0.1

### Patch Changes

- Updated dependencies [3dda530]
  - @sugarcube-sh/dtcg@0.1.0

### Patch Changes

- Updated dependencies [3dda530]
- Updated dependencies [3dda530]
  - @sugarcube-sh/core@0.3.0
  - @sugarcube-sh/dtcg@0.1.0

## 0.1.28

### Patch Changes

- Updated dependencies [04b0b40]
  - @sugarcube-sh/core@0.2.21

## 0.1.27

### Patch Changes

- 73b36b0: Fixed a bug in the vite plugin. When you edited a token file or sugarcube.config.ts, the page didn't update until you reloaded it. The cause was a bug in UnoCSS 66.9, which the plugin uses to build the CSS. UnoCSS fixed it in 66.10.4, and the plugin now uses that version.
- 6a68085: `generate --watch` now reports watcher errors on stderr.
- 6a68085: `generate --watch` no longer loses a token change when a markup file changes within a moment of it. Both regenerate, tokens first; before, the markup change replaced the token one and `tokens.css` kept the old values until the next token edit.
- Updated dependencies [6d6514a]
  - @sugarcube-sh/core@0.2.20

## 0.1.26

### Patch Changes

- Updated dependencies [d500b1a]
  - @sugarcube-sh/core@0.2.19

## 0.1.25

### Patch Changes

- Updated dependencies [8b7b78e]
  - @sugarcube-sh/core@0.2.18

## 0.1.24

### Patch Changes

- 65fb80f: Fix `lint` and `analyze` missing your CSS when you use the `content` option.

  Setting `content` so `generate` could find your templates used to stop `lint` and `analyze` reading stylesheets they'd found before. If those templates were a format they can't read (`.heex`, `.jsx`, …), they scanned nothing: `lint` reported a clean project, and `analyze unused` marked tokens unused while your CSS was using them.

  `content` now adds to the scan instead of replacing it. Both commands always read CSS under the directory you run from, plus anywhere `content` points. Utility generation is unchanged.

  If they find no stylesheets, they say so and list where they looked. They also warn when they only reached _part_ of your CSS — e.g. generated output outside the scan — without reading that folder for you:

  ```
  Didn't read 255 stylesheets in ../css

  Tokens used only there appear unused. Add the folder to content.
  ```

  `lint` stays quiet when you pass an explicit path. The partial-scan check now understands per-permutation output paths, so it finds the folder your tokens actually go in and excludes sugarcube's own generated variables from the scan.

  `lint` exits `1` when it found no stylesheets (was `0`, so a misconfigured `content` could green CI). A partial scan still exits `0` with a warning; `analyze` always exits `0`.

  Also: `lint` reads `<style>` blocks in `.htm` as well as `.html`, and its help now mentions directory paths (`sugarcube lint ../css`) (which it was missing before).

- a053261: Fix `analyze impact` dropping parents when a token points somewhere different in each context.

  If a shared token has one parent per brand, theme, or variant, the tree used to keep only the first parent it found. The rest looked unused — e.g. five of six variants showing `0` uses — even though each was referenced under its own context.

  Now:

  - The tree lists the token under every parent. One row carries the subtree; the others point at it, e.g. `v.on-strong (per variant, above)`.
  - The table's `References` column does the same: `color.info.on-strong (per variant)`.
  - The label names the axis that decides the parent (`per variant`, or `per context` when more than one modifier decides).
  - The subtree hangs off the **default context** (what the token resolves to at `:root`). Usage counts only break remaining ties, so a single hardcoded `var()` can't reshape the tree.
  - Default context comes from the resolver: a modifier's own `default` means `input: {}` and `input: { variant: "accent" }` count as the same permutation when `accent` is that default.

  `TokenGraph` gains `defaultContext`, and `buildTokenGraph` accepts `modifierDefaults`. It's omitted when there's no single answer.

  `analyze impact --json` now reports every hop: **`dependents[].references` is an array**, not a string. Core adds `dependentsParents` for that; `dependentsVia` still returns the first hop.

- efc9b9c: Add `sugarcube analyze`. The command reports what's true about your token system:

  - `analyze unused` lists tokens no CSS reaches, following alias chains through the new token dependency graph, so primitives consumed only via aliases are correctly counted as used.
  - `analyze impact <token>` shows everything a change would touch.

  Both subcommands support `--json`. `unused` adds `--all` for a flat, pipe-friendly list. `impact` adds `--tree` (indented chains) and `--brief` (ranked by use, pass-through tokens hidden).

  Core now exposes a reusable token dependency graph for this: `buildTokenGraph`, `reachableFrom`, `findUnusedTokens`, `directDependents`, `dependentsOf`, and `dependentsVia`.

- Updated dependencies [a053261]
- Updated dependencies [efc9b9c]
  - @sugarcube-sh/core@0.2.17

## 0.1.23

### Patch Changes

- 1cc7a8f: Speed up `generate --watch`: markup is read in parallel, regenerations no longer overlap, and token vs. markup edits only rebuild what changed.
- 845c52c: perf(watch): make `generate --watch` incremental — value-only token edits reuse cached utilities and markup edits reuse a persisted UnoCSS generator (~3–12× faster per change)
- Updated dependencies [0c49362]
- Updated dependencies [e8db9e1]
  - @sugarcube-sh/core@0.2.16

## 0.1.22

### Patch Changes

- e4fb581: Add a `content` config option that tells the CLI which source files to scan for token and utility usage. Until now, `generate` and `lint` only ever looked at the directory you ran them from and everything below it, so projects that keep sugarcube installed apart from their markup had no way to scan it. Set `content` to a list of globs and both commands read from wherever your files actually live:

  ```ts
  export default defineConfig({
    content: ["./**/*.{js,ts}", "../../templates/**/*.html"],
  });
  ```

  The globs are resolved relative to your config file rather than your working directory, so a config that sits in a subfolder can still reach files above it with ../, and you keep running sugarcube from the same place as before. generate picks up utility class names from your markup and lint picks up var() references from your CSS, each ignoring the file types it doesn't care about, so listing a folder broadly is fine. Prefix a glob with ! to exclude paths. Watch mode follows content too, regenerating when those files change. When content is omitted, scanning behaves exactly as before, so this is fully backward compatible. Only the CLI reads this option; the Vite plugin discovers usage through the bundler's module graph.

- Updated dependencies [e4fb581]
  - @sugarcube-sh/core@0.2.15

## 0.1.21

### Patch Changes

- 05a8975: Add a `lint` command that checks your CSS and `<style>` blocks (.astro, .vue, .svelte, etc.) for `var()` references to token variables that don't exist, catching typos and references to tokens you've renamed or removed. It derives your token names the same way `generate` does, so there's no build step, and `--fallback error|warn|off` controls how references with a fallback are treated.
- Updated dependencies [05a8975]
  - @sugarcube-sh/core@0.2.14

## 0.1.20

### Patch Changes

- Updated dependencies [a92b3f9]
  - @sugarcube-sh/core@0.2.13

## 0.1.19

### Patch Changes

- 6d3aee2: feat: adds non-JIT utility class generation via safelist config option.
- Updated dependencies [6d3aee2]
  - @sugarcube-sh/core@0.2.12

## 0.1.18

### Patch Changes

- 6995930: refactor: thread permutations through the pipeline as return data instead of mutating the config during loadTokens
- Updated dependencies [055f233]
- Updated dependencies [6995930]
  - @sugarcube-sh/core@0.2.11

## 0.1.17

### Patch Changes

- Updated dependencies [0d1fb4e]
- Updated dependencies [f14989c]
  - @sugarcube-sh/core@0.2.10

## 0.1.16

### Patch Changes

- Updated dependencies [f2fd182]
  - @sugarcube-sh/core@0.2.9

## 0.1.15

### Patch Changes

- 801a593: feat: add elixir/phoenix support to CLI util generation

## 0.1.14

### Patch Changes

- Updated dependencies [6bebfb6]
  - @sugarcube-sh/core@0.2.8

## 0.1.13

### Patch Changes

- eab58f5: Harden some npm practices. Make minimum release age strict. Set provenance to true (which mirrors the actual state of things already (provenance: false was misleading))
- Updated dependencies [94f379a]
- Updated dependencies [cef63ae]
- Updated dependencies [eab58f5]
  - @sugarcube-sh/core@0.2.7

## 0.1.12

### Patch Changes

- 8bd47d3: Refactor: CSS rendering moved out of the token pipeline and into the CSS output step. Tokens stay generic all the way through. This makes it easy to add other output formats (Swift, JS, SCSS, Android) later without touching the token type.

  Anything called "convert"/"converter" is now "render"/"renderer". Existing imports just need a find-and-replace.

  **`@sugarcube-sh/core`**

  - **Tokens no longer carry CSS output.** The `$cssProperties` field is gone from `RenderableToken`.
  - **`$resolvedValue` removed from `RenderableToken`.** It's still on `ResolvedToken`, but nothing downstream used it on the renderable token, so we stopped duplicating it.
  - **Public type renames:**
    - `ConvertedToken` -> `RenderableToken`
    - `ConvertedTokens` -> `RenderableTokens`
    - `NormalizedConvertedTokens` -> `NormalizedRenderableTokens`
  - **Pipeline composition changed.** `convertTokens()` is gone. Compose the two steps yourself:

    ```ts
    // Before
    const tokens = await convertTokens(
      trees,
      resolved,
      config,
      validationErrors
    );

    // After
    const tokens = assignCSSNames(
      groupByContext(trees, resolved),
      config,
      validationErrors
    );
    ```

    Both `groupByContext` and `assignCSSNames` are exported from `@sugarcube-sh/core` and `/client`.

  - **New: `renderCSS(token, options)`**. Turns a single token into its CSS-shaped value. The CSS emitter calls this; future formats will get sibling functions like `renderJS` and `renderSwift`.
  - **New: `assignCSSNames(tokens, config, validationErrors?)`**. Sets `$names.css` on every token and drops any flagged invalid by validation. This is the new home for the naming work that used to live inside `convertTokens`.
  - **Directory rename**: `src/shared/converters/` -> `src/shared/renderers/css/`. Other formats will live next to it: `renderers/js/`, `renderers/swift/`, etc.
  - **Internal symbol renames:**
    - `converters` registry -> `cssRenderers`
    - 14 × `convert<Type>Token` functions -> `render<Type>` (e.g. `convertColorToken` -> `renderColor`)
    - `ConversionOptions` -> `CSSRenderOptions`
    - `TokenConverter<T>` -> `CSSRenderer<T>`
    - `convertReferenceToCSSVar` -> `substituteReferencesAsCSSVars`
  - **Pipeline step rename:** `apply-converters` -> `assign-css-names`. The step no longer runs converters; it just sets `$names.css` and drops invalid tokens.
  - **Fixture fix:** typography and shadow test fixtures had `$value` shapes that didn't match DTCG (e.g. `fontSize: "16px"` instead of `{ value: 16, unit: "px" }`). The old emitter masked this by reading a hand-written `$cssProperties` cache. The new pipeline reads `$value` directly, so the broken fixtures started failing — they're now DTCG-valid.

  **`@sugarcube-sh/cli`, `@sugarcube-sh/vite`**

  - Internal: updated to the new pipeline shape (`groupByContext` + `assignCSSNames` instead of `convertTokens`). No user-visible change.

- Updated dependencies [8bd47d3]
  - @sugarcube-sh/core@0.2.6

## 0.1.11

### Patch Changes

- Updated dependencies [59acae5]
- Updated dependencies [1ac7535]
  - @sugarcube-sh/core@0.2.5

## 0.1.10

### Patch Changes

- Updated dependencies [a1c82e0]
- Updated dependencies [a1c82e0]
  - @sugarcube-sh/core@0.2.4

## 0.1.9

### Patch Changes

- 06cd5cb: Add `variables.prefix` and `variables.variableName` config options for controlling generated CSS variable names.

  **`@sugarcube-sh/core`**

  - New `variables.prefix` option: prepends a string to every generated CSS variable name (e.g. `prefix: "ds"` → `--ds-color-brand-primary`). Flows through declarations, `var(--…)` references, and utility-class output automatically.
  - New `variables.variableName` option: `(path: string) => string` callback for full control over naming. Overrides `prefix` when both are set. Useful for kebab-casing, custom separators, etc.
  - Export `kebabCase(str)` helper. Shipped as a convenience for users.
  - Export `createVariableNameResolver(variables)` — builds a bound resolver function from a `variables` config, for consumers (Studio, external tools) that need to construct `var(--…)` strings matching emitted CSS.
  - Export `VariableNameFn` type.
  - Internal: CSS variable names are now computed once per token during the convert step and stored on `token.$names.css`. Declarations, references (`{color.primary}` -> `var(--…)`), and utility-class rules all read from this single source — eliminating a latent bug where references with camelCase path segments (e.g. `{color.brandPrimary}`) produced names that didn't match their declarations.

  **`@sugarcube-sh/cli`**

  - New `--prefix <string>` flag on `sugarcube generate`. Mirrors `variables.prefix` so users can prepend a CSS variable prefix without needing a config file. Pass the prefix without the leading `--` (e.g. `--prefix ds` produces `--ds-color-foo`). Overrides `variables.prefix` if a config file is present.
  - Re-export `kebabCase` and the `VariableNameFn` type.

  **`@sugarcube-sh/vite`**

  - Re-export `kebabCase` and the `VariableNameFn` type so users can import everything they need from whichever entry point they already use.

- Updated dependencies [06cd5cb]
  - @sugarcube-sh/core@0.2.3

## 0.1.8

### Patch Changes

- Updated dependencies [5c23423]
  - @sugarcube-sh/core@0.2.2

## 0.1.7

### Patch Changes

- 3a06216: **`@sugarcube-sh/cli`**

  - Bump `chokidar` to `^5.0.0`. v4.0.3 was published without provenance, causing `pnpm install` to fail silently under `trustPolicy: no-downgrade`. ([#75](https://github.com/sugarcube-sh/sugarcube/issues/75))
  - Surface package-manager stderr when `sugarcube init` fails to install dependencies. Previously the underlying error (e.g. pnpm trust-policy rejections, network failures) was swallowed and replaced with a generic message, making install failures hard to diagnose.
  - Raise minimum Node version to `>=20.19.0`. Node 18 has been EOL since April 2025 and the effective floor was already 20.19 via transitive deps.

  **`@sugarcube-sh/core`**

  - Raise minimum Node version to `>=20.19.0` to match the CLI.

- 454cdbd: Thread Studio support through `core`, `cli`, and `vite`. Studio itself ships as separate workspace packages (`@sugarcube-sh/studio`, `-vite`, `-embed`, `-node`) that aren't published yet.

  **`@sugarcube-sh/core`**

  - Add Studio config types and schema: `StudioConfig`, `ColorScaleConfig`, `PanelSection`, `BindingSection`, `PanelBinding` (discriminated union of `ColorBinding` | `PresetBinding` |
    `ScaleBinding` | `ScaleLinkedBinding` | `PaletteSwapBinding`). Exported from both main and `/client` entries. `SugarcubeConfig.studio` is now a validated optional field.
  - Export `isResolvedToken` type guard and `ResolvedToken` type from both entries, so browser-side consumers can narrow resolved tokens without importing Node-only code.
  - Export `formatCSSVarName(path)` — the canonical path→CSS-variable-name formatter used by the pipeline, so external tools can build `var(--…)` strings guaranteed to match emitted CSS.
  - Flattened tokens now carry per-file `$source.sourcePath` attribution. Dursolution each merged source file stamps `$sourcePath` on its tokens, so resolved tokens trace back to the
    actual file that defined them rather than the root resolver document.
  - Internal: consolidate `isToken` / `isGroup` helpers into `guards/token-guards.ts`; reuse `formatCSSVarName` in `pipeline/generate.ts` in place of the duplicated local `formatCSSVarPath`.
  - Remove `PerfMonitor` / `Instrumentation` from the `/client` entry (still available from the main entry). These are Node-oriented debugging helpers not intended for browser use.

  **`@sugarcube-sh/cli`**

  - Add `sugarcube studio build`. Writes a token snapshot (`snapshot.json`) alongside the Studio SPA and embed script to an output directory (default `.sugarcube/`), ready to be served as
    static assets for an embedded Studio surface.

  **`@sugarcube-sh/vite`**

  - Widen Vite peer range to include `^8`.
  - Expose `trees` and `resolved` on the plugin context, so external tools can inspect raw token trees and resolved tokens without re-running the pipeline.
  - Add `ctx.writeTokenEdits(sourcePath, edits)` — persists JSON Pointer-style edits to a token source file using `jsonc-parser` so comments and formatting are preserved.
  - Add `ctx.rerunPipeline(modifiedResolved)` — re-runs token conversion and CSS generation against a mutated resolved-tokens object without re-reading files. Enables live-preview of edits
    before persistence.
  - New runtime dep: `jsonc-parser`.

- a74bfa1: Restructure `@sugarcube-sh/core` internals with a clearer pure/Node split and a four-function pipeline. No config, CLI, or Vite plugin API changes.

  **Internal**

  - `packages/core/src/` is now split into `shared/` (runs anywhere) and `node/` (Node-only). The Node/pure boundary is visible at the directory level.
  - `@sugarcube-sh/core/client` is now structurally pure — zero `node:` imports in the browser bundle.
  - Pipeline functions renamed to the four-function chain:
    - `loadAndResolveTokens` → `loadTokens` (Node) + `resolveTokens` (pure)
    - `processAndConvertTokens` → `convertTokens`
    - `generateCSSVariables` unchanged
  - The main entry now re-exports the full `/client` surface, so types like `ConvertedToken`, `ConvertedTokens`, and the full DTCG type set are available from both entries.
  - `utils/` junk drawer eliminated; `process-trees` + `normalize` pipeline stages merged into a single `groupByContext`.

  If you were importing `loadAndResolveTokens` or `processAndConvertTokens` directly from `@sugarcube-sh/core`, see the new four-function chain in `src/node/load-tokens.ts` and `src/shared/*-tokens.ts`.

- Updated dependencies [3a06216]
- Updated dependencies [454cdbd]
- Updated dependencies [a74bfa1]
- Updated dependencies [c59cf38]
  - @sugarcube-sh/core@0.2.1

## 0.1.6

### Patch Changes

- 170b9e3: Fix missing spacing before the permutations warning when using the `--input` flag.
- Updated dependencies [c4fec95]
- Updated dependencies [8477fd8]
- Updated dependencies [7a60f94]
- Updated dependencies [1c5833f]
  - @sugarcube-sh/core@0.2.0

## 0.1.5

### Patch Changes

- Updated dependencies [ef0695d]
  - @sugarcube-sh/core@0.1.5

## 0.1.4

### Patch Changes

- Updated dependencies [16fba95]
  - @sugarcube-sh/core@0.1.4

## 0.1.3

### Patch Changes

- Updated dependencies [a74b2ac]
  - @sugarcube-sh/core@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies [81d2e33]
  - @sugarcube-sh/core@0.1.2

## 0.1.1

### Patch Changes

- a1f3363: Release retry after npm provenance bug
- Updated dependencies [a1f3363]
  - @sugarcube-sh/core@0.1.1

## 0.1.0

### Minor Changes

- 4746a39: Redesign init as an interactive wizard @mark-tomlinson-dev

  `init` now walks you through setup step-by-step, prompting for starter kit, CUBE CSS, components, and Vite plugin. The CLI is installed locally by default, enabling the shorter `sugarcube` command.

  Init flags are now limited to directories it writes directly:

  - `--tokens-dir`, `--cube-dir`, `--components-dir`

  Removed flags that belong to CSS generation:

  - `--styles-dir`, `--variables-dir`, `--variables-filename`
  - `--utilities-dir`, `--utilities-filename`
  - `--fluid-min`, `--fluid-max`, `--color-fallback`
  - `--skip-deps`, `--kit` (now a prompt)

  Use `sugarcube.config.ts` or `generate` flags to customize CSS output.

  Also: `generate` no longer errors when the Vite plugin is installed.

### Patch Changes

- Updated dependencies [4746a39]
  - @sugarcube-sh/core@0.1.0

## 0.0.4

### Patch Changes

- 55c3e87: Use caret ranges for ecosystem dependencies (jiti, pathe, @unocss/\*) to improve compatibility when deduping with other packages in consumer projects. @mark-tomlinson-dev
- 4e8985c: Added watch mode (`--watch`) to `generate` command
- Updated dependencies [55c3e87]
- Updated dependencies [4e8985c]
  - @sugarcube-sh/core@0.0.4

## 0.0.3

### Patch Changes

- 544810b: Add CSS cascade layers support

  **Vite plugin**: Pass `outputToCssLayers` via `unoOptions` to wrap output in `@layer` blocks:

  ```ts title="vite.config.ts"
  sugarcube({
    unoOptions: {
      outputToCssLayers: {
        cssLayerName: (layer) => {
          if (layer === "preflights") return "base";
          if (layer === "default") return "utilities";
          return layer;
        },
      },
    },
  });
  ```

  CLI: Use output.layers to wrap generated CSS in @layer blocks:

  ```ts title="sugarcube.config.ts"
  defineConfig({
    output: {
      layers: {
        variables: "base",
        utilities: "utilities",
      },
    },
  });
  ```

- Updated dependencies [544810b]
  - @sugarcube-sh/core@0.0.3
