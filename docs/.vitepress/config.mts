import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitepress'
import { generateLlmsFiles, writeLlmsToDist } from '../scripts/build-llms.mjs'

const base = '/mst-query/'
const docsDir = path.resolve(import.meta.dirname, '..')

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
  { text: 'Imperative API', link: '/guide/imperative' },
  { text: 'Server rendering', link: '/guide/server-rendering' },
]

export default defineConfig({
  title: 'mst-query',
  description: 'Query library for mobx-state-tree.',
  base,
  srcExclude: ['README.md'],
  ignoreDeadLinks: [/\/llms(-full)?\.txt$/],
  head: [
    ['link', { rel: 'alternate', type: 'text/markdown', title: 'llms.txt', href: `${base}llms.txt` }],
  ],
  transformHead({ pageData }) {
    if (!pageData.relativePath) return []
    return [
      ['link', { rel: 'alternate', type: 'text/markdown', href: `${base}${pageData.relativePath}` }],
    ]
  },
  transformPageData(page) {
    if (page.relativePath.startsWith('reference/api/')) {
      page.frontmatter.pageClass = 'api-symbol'
    }
  },
  buildEnd(siteConfig) {
    writeLlmsToDist(siteConfig.srcDir, siteConfig.outDir)
  },
  vite: {
    plugins: [
      {
        name: 'serve-llms-markdown',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = (req.url || '').split('?')[0]
            if (!rawUrl.startsWith(base)) return next()
            const rel = rawUrl.slice(base.length)
            if (rel === 'llms.txt' || rel === 'llms-full.txt') {
              const files = generateLlmsFiles(docsDir)
              res.setHeader('Content-Type', 'text/plain; charset=utf-8')
              res.end(rel === 'llms.txt' ? files.llmsTxt : files.llmsFullTxt)
              return
            }
            if (rel.endsWith('.md') && rel !== 'README.md') {
              const target = path.resolve(docsDir, rel)
              if (target.startsWith(docsDir + path.sep) && fs.existsSync(target)) {
                res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
                res.end(fs.readFileSync(target, 'utf8'))
                return
              }
            }
            next()
          })
        },
      },
    ],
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
