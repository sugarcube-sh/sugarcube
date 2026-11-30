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

2. To try it before it's deployed, start the site with `pnpm dev`. Then, in a project of your own,
   run the monorepo's CLI with `REGISTRY_URL` pointing at your local site:

   ```bash
   REGISTRY_URL=http://localhost:4321/r node ~/path/to/sugarcube/packages/cli/dist/index.mjs components button
   ```

   The CLI must be built first (`pnpm build` from the root). Without `REGISTRY_URL`, the CLI
   downloads from the live site.

Users get the change once the site is deployed.
