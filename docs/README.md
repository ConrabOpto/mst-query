# Editing the documentation

From the repository root, install the library dependencies and the separate documentation toolchain.

```sh
npm ci --prefix packages/mst-query
npm ci --prefix docs
npm run dev --prefix docs
```

Edit the Markdown guides under `docs/guide`. The sidebar is defined in `docs/.vitepress/config.mts`. TypeDoc reads the library’s public entry point and writes `docs/reference/api` on startup and before every production build. To update the reference while the dev server is running, run `npm run api --prefix docs`. Add descriptions or clarify types at their declaration in the library.

Run `npm run build --prefix docs` to check internal page links and generate the searchable static site under `docs/.vitepress/dist`. Generated API pages and HTML stay out of the source branch.

The Documentation workflow checks pull requests and publishes builds from `main` to the root of `gh-pages`, the repository’s Pages source. Edit the source on `main` through a pull request. The next build replaces the contents of the publishing branch.
