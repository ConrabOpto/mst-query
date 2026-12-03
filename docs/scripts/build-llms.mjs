import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_URL = 'https://conrabopto.github.io/mst-query';

const CURATED_SECTIONS = [
    {
        heading: 'Getting started',
        pages: [
            {
                path: 'index.md',
                title: 'Overview',
                description:
                    'What mst-query is and how fetching, normalization, and MobX observation fit together.',
            },
            {
                path: 'guide/first-query.md',
                title: 'Quick start',
                description:
                    'Install the v5 alpha, define a model store and query, and render it with useQuery.',
            },
            {
                path: 'guide/react-query.md',
                title: 'Coming from React Query',
                description:
                    'Comparison of cache keys vs. normalized MST models and concept mapping.',
            },
        ],
    },
    {
        heading: 'Guides',
        pages: [
            {
                path: 'guide/models.md',
                title: 'Models and references',
                description:
                    'Normalized model stores, references, observing fields, list membership, and garbage collection.',
            },
            {
                path: 'guide/sharing.md',
                title: 'Sharing queries',
                description:
                    'Singleton queries, query maps, scopes, imperative fetching, and cache expiration.',
            },
            {
                path: 'guide/freshness.md',
                title: 'Freshness and errors',
                description:
                    'Status flags, staleTime, refetching, retries, Suspense, and QueryErrorResetBoundary.',
            },
            {
                path: 'guide/mutations.md',
                title: 'Mutations',
                description:
                    'Defining and running mutations, global isMutating, updating lists, and optimistic updates.',
            },
            {
                path: 'guide/pagination.md',
                title: 'Pagination',
                description:
                    'Page-by-page query maps, infinite queries, queryMore, and refetching.',
            },
            {
                path: 'guide/imperative.md',
                title: 'Imperative API',
                description:
                    'Running query and mutate directly on regular MST stores, query map methods, client.query, and rootStore.getQueries.',
            },
            {
                path: 'guide/server-rendering.md',
                title: 'Server rendering',
                description:
                    'Per-request QueryClient, SSR prefetching, streaming with Suspense, and client metadata.',
            },
        ],
    },
    {
        heading: 'Reference',
        pages: [
            {
                path: 'reference/index.md',
                title: 'API overview',
                description: 'Public exports grouped by area.',
            },
            {
                path: 'migration.md',
                title: 'Migrating from v4 to v5',
                description:
                    'Breaking changes, peer versions, renamed flags, singleton hook rules, and automatic GC.',
            },
        ],
    },
];

const API_DIRS = ['classes', 'functions', 'variables', 'type-aliases'];

function toPosix(p) {
    return p.split(path.sep).join('/');
}

function extractSummary(markdown) {
    const lines = markdown.split(/\r?\n/);
    let inCode = false;
    for (const raw of lines) {
        const line = raw.trim();
        if (line.startsWith('```')) {
            inCode = !inCode;
            continue;
        }
        if (inCode || !line) continue;
        if (line.startsWith('# ')) continue;
        if (line.startsWith('## ')) break;
        if (line.startsWith('Defined in:')) continue;
        return line;
    }
    return '';
}

function collectApiPages(docsDir) {
    const apiRoot = path.join(docsDir, 'reference', 'api');
    const pages = [];
    const indexPath = path.join(apiRoot, 'index.md');
    if (fs.existsSync(indexPath)) {
        pages.push({
            path: 'reference/api/index.md',
            title: 'All exports',
            description: 'Generated TypeDoc index of classes, functions, type aliases, and variables.',
        });
    }
    for (const dir of API_DIRS) {
        const fullDir = path.join(apiRoot, dir);
        if (!fs.existsSync(fullDir)) continue;
        const files = fs
            .readdirSync(fullDir)
            .filter((name) => name.endsWith('.md'))
            .sort((a, b) => a.localeCompare(b));
        for (const file of files) {
            const rel = `reference/api/${dir}/${file}`;
            const content = fs.readFileSync(path.join(fullDir, file), 'utf8');
            pages.push({
                path: rel,
                title: file.replace(/\.md$/, ''),
                description: extractSummary(content),
            });
        }
    }
    return pages;
}

export function generateLlmsFiles(docsDir) {
    const apiPages = collectApiPages(docsDir);

    const indexLines = [
        '# mst-query',
        '',
        '> Query and caching library for MobX-State-Tree and React. Queries track request state (fetching, freshness, retries, pagination) while identified entities are normalized into MST model stores and observed through MobX.',
        '',
        `Full documentation in a single file: ${SITE_URL}/llms-full.txt`,
        'Every documentation page is also served as raw Markdown by replacing `.html` with `.md` (or appending `index.md` for directory URLs).',
        '',
    ];

    const orderedPaths = [];

    for (const section of CURATED_SECTIONS) {
        indexLines.push(`## ${section.heading}`, '');
        for (const page of section.pages) {
            if (!fs.existsSync(path.join(docsDir, page.path))) continue;
            orderedPaths.push(page.path);
            indexLines.push(`- [${page.title}](${SITE_URL}/${page.path}): ${page.description}`);
        }
        indexLines.push('');
    }

    if (apiPages.length > 0) {
        indexLines.push('## API exports', '');
        for (const page of apiPages) {
            orderedPaths.push(page.path);
            const suffix = page.description ? `: ${page.description}` : '';
            indexLines.push(`- [${page.title}](${SITE_URL}/${page.path})${suffix}`);
        }
        indexLines.push('');
    }

    const fullParts = [
        '# mst-query Documentation',
        '',
        `Index: ${SITE_URL}/llms.txt`,
    ];

    for (const rel of orderedPaths) {
        const content = fs.readFileSync(path.join(docsDir, rel), 'utf8').trim();
        fullParts.push('', '---', '', `Source: ${SITE_URL}/${rel}`, '', content);
    }

    return {
        llmsTxt: indexLines.join('\n'),
        llmsFullTxt: fullParts.join('\n') + '\n',
        markdownPaths: orderedPaths,
    };
}

export function writeLlmsToDist(docsDir, outDir) {
    const { llmsTxt, llmsFullTxt, markdownPaths } = generateLlmsFiles(docsDir);
    fs.writeFileSync(path.join(outDir, 'llms.txt'), llmsTxt, 'utf8');
    fs.writeFileSync(path.join(outDir, 'llms-full.txt'), llmsFullTxt, 'utf8');

    for (const rel of markdownPaths) {
        const src = path.join(docsDir, rel);
        const dest = path.join(outDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
    }

    // Also mirror any remaining markdown files under docs/ (excluding docs/README.md)
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'public') {
                continue;
            }
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full);
            } else if (entry.name.endsWith('.md')) {
                const rel = toPosix(path.relative(docsDir, full));
                if (rel === 'README.md') continue;
                const dest = path.join(outDir, rel);
                if (!fs.existsSync(dest)) {
                    fs.mkdirSync(path.dirname(dest), { recursive: true });
                    fs.copyFileSync(full, dest);
                }
            }
        }
    };
    walk(docsDir);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const docsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const outDir = path.join(docsDir, '.vitepress', 'dist');
    writeLlmsToDist(docsDir, outDir);
}
