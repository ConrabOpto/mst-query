# Documentation

From the repository root, install the library and documentation dependencies, then start the local dev server:

```sh
npm ci --prefix packages/mst-query
npm ci --prefix docs
npm run dev --prefix docs
```

Markdown guides live in `docs/guide`, and the sidebar is configured in `docs/.vitepress/config.mts`. TypeDoc generates `docs/reference/api` from the library's public entry point on startup and before each production build. To regenerate the API pages while the dev server is running, run `npm run api --prefix docs`. API descriptions and type refinements belong in the library source.

Run `npm run build --prefix docs` to validate internal links and build the static site under `docs/.vitepress/dist`. The build also generates `llms.txt`, `llms-full.txt`, and raw `.md` mirrors for every page in `docs/.vitepress/dist` (see `docs/scripts/build-llms.mjs`). Generated API pages and build output are ignored by git.

The Documentation workflow validates pull requests and publishes builds from `main` to `gh-pages` (replacing the branch contents on each deploy), so all edits should go through pull requests against `main`.
