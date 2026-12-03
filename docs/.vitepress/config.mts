import { defineConfig } from 'vitepress'

const learn = [
  { text: 'Overview', link: '/' },
  { text: 'Quick start', link: '/guide/first-query' },
  { text: 'Coming from React Query', link: '/guide/react-query' },
]
const guides = [
  { text: 'Models and references', link: '/guide/models' },
  { text: 'Sharing queries', link: '/guide/sharing' },
  { text: 'Freshness and errors', link: '/guide/freshness' },
  { text: 'Mutations', link: '/guide/mutations' },
  { text: 'Pagination', link: '/guide/pagination' },
  { text: 'Server rendering', link: '/guide/server-rendering' },
]

export default defineConfig({
  title: 'mst-query',
  description: 'Query library for mobx-state-tree.',
  base: '/mst-query/',
  srcExclude: ['README.md'],
  transformPageData(page) {
    if (page.relativePath.startsWith('reference/api/')) {
      page.frontmatter.pageClass = 'api-symbol'
    }
  },
  themeConfig: {
    siteTitle: 'mst-query',
    nav: [
      { text: 'Guides', link: '/guide/first-query' },
      { text: 'API reference', link: '/reference/' },
      { text: 'Migration', link: '/migration' },
    ],
    sidebar: [
      { text: 'Getting started', items: learn },
      { text: 'Guides', items: guides },
      { text: 'Reference', items: [
        { text: 'API overview', link: '/reference/' },
        { text: 'All exports', link: '/reference/api/' },
        { text: 'Migrating from v4 to v5', link: '/migration' },
      ] },
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'On this page' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/ConrabOpto/mst-query' }],
  },
})
