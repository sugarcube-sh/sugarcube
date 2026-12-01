# Working on the website

## Run the site

```bash
pnpm dev
```

To also see how long sugarcube takes each time you save a token file:

```bash
pnpm dev:debug
```

## Change the registry

`registry/` contains what the CLI installs: components (`sugarcube components`), CUBE CSS
(`sugarcube cube`) and the starter tokens (`sugarcube init`). The CLI downloads them from `public/r/`. After a registry change:

1. Rebuild that folder and commit it with your change:

   ```bash
   pnpm --filter www build:registry
   ```

2. To try it before it's deployed, run `pnpm dev` from the root. It starts the site and rebuilds
   the CLI on change. Then, in one of the examples, run the monorepo's CLI with `REGISTRY_URL`
   pointing at your local site:

   ```bash
   cd examples/astro
   REGISTRY_URL=http://localhost:4321/r pnpm exec sugarcube components button
   ```

   Without `REGISTRY_URL`, the CLI downloads from the live site. Delete the files it adds to the
   example when you're done.

Users get the change once the site is deployed.
