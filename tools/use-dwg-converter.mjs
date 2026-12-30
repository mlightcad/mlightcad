#!/usr/bin/env node
/**
 * Switch example apps / CLI from @mlightcad/libredwg-converter (GPL)
 * to the proprietary @mlightcad/dwg-converter (local realdwg-web path).
 * Also repoints the @mlightcad/data-model pnpm override to the local
 * realdwg-web checkout.
 *
 * Proprietary parsing runs on the **main thread** (`useWorker: false`) to
 * avoid structured-clone cost of large DWG models between worker and main.
 * LibreDWG stays on the worker path (copyleft isolation).
 *
 * `@mlightcad/cad-simple-viewer` no longer depends on or registers a DWG
 * converter — hosts (examples, CLI) own that opt-in.
 *
 * Usage (from repo root):
 *   node tools/use-dwg-converter.mjs
 *   pnpm use:dwg-converter
 *
 * Runs `pnpm install` afterwards whenever the switched hosts are not yet
 * linked to `@mlightcad/dwg-converter`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const toolsDir = dirname(fileURLToPath(import.meta.url))
const rootDir = join(toolsDir, '..')

const DWG_CONVERTER_VERSION = '../../../realdwg-web/packages/dwg-converter'

const DATA_MODEL_VERSION = '../../../realdwg-web/packages/data-model'

/**
 * Remove one named binding from an `import { ... }` list without stealing the
 * previous line's trailing comma (which produced `FOO\n  BAR` syntax errors).
 *
 * @param {string} content
 * @param {string} name
 * @returns {string}
 */
function removeNamedImportLine(content, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Middle/first item with its own trailing comma: `\n  NAME,\n` → `\n`
  let next = content.replace(
    new RegExp(`\\n[ \\t]*${escaped},[ \\t]*(?=\\n)`, 'g'),
    ''
  )
  // Last item (no trailing comma); drop preceding comma: `,\n  NAME\n` → `\n`
  next = next.replace(
    new RegExp(`,\\n[ \\t]*${escaped}[ \\t]*(?=\\n)`, 'g'),
    ''
  )
  return next
}

/**
 * Repair `FOO\n  BAR` named-import lists (including `type Foo`).
 *
 * @param {string} content
 * @returns {string}
 */
function repairMissingImportCommas(content) {
  return content.replace(/import \{([\s\S]*?)\} from/g, (_full, body) => {
    const binding = '[ \\t]*(?:type |typeof )?[A-Za-z_][\\w]*'
    let fixed = body
    let prev
    do {
      prev = fixed
      fixed = fixed.replace(
        new RegExp(`^(${binding})\\n(${binding})`, 'gm'),
        '$1,\n$2'
      )
    } while (fixed !== prev)
    return `import {${fixed}} from`
  })
}

/**
 * Force proprietary converter configs onto the main-thread parse path.
 * Safe to re-run on already-switched files that still have `useWorker: true`.
 *
 * @param {string} content
 * @returns {{ content: string, changed: boolean }}
 */
function forceMainThreadDwg(content) {
  let next = content
  let changed = false

  if (/\buseWorker:\s*true\b/.test(next)) {
    next = next.replace(/\buseWorker:\s*true\b/g, 'useWorker: false')
    changed = true
  }

  // Drop parserWorkerUrl object fields when switching to main-thread RealDWG.
  // Use horizontal whitespace only — `\s` would eat the newline before `})`.
  if (
    next.includes('@mlightcad/dwg-converter') ||
    next.includes('AcDbDwgConverter')
  ) {
    const withoutWorkerUrl = next.replace(
      /\n[ \t]*parserWorkerUrl\b[ \t]*(?::[ \t]*[^,\n]+)?,?/g,
      ''
    )
    if (withoutWorkerUrl !== next) {
      next = withoutWorkerUrl
      changed = true
    }
  }

  return { content: next, changed }
}

function replaceLibreDwgParserWorkerFile(content) {
  if (!content.includes('LIBREDWG_PARSER_WORKER_FILE')) {
    // Already switched, or this file never referenced the worker (e.g.
    // cad-editor-demo main.ts after registration moved to App.vue).
    return null
  }

  return content.replaceAll(
    'LIBREDWG_PARSER_WORKER_FILE',
    'DWG_PARSER_MAIN_FILE'
  )
}

/**
 * Replace worker symbol + registerLibreDwgConverter → registerDwgConverter.
 * Also drops `dwgParser` readiness URLs (main-thread RealDWG needs none).
 */
function replaceHostRegisterAndWorker(content) {
  let next = replaceLibreDwgParserWorkerFile(content)
  if (next == null) {
    next = content
  }
  let replaced = next.replaceAll(
    'registerLibreDwgConverter',
    'registerDwgConverter'
  )

  // Hosts previously passed a worker URL; main-thread registration ignores it.
  replaced = replaced.replace(
    /registerDwgConverter\(\s*`[^`]+`\s*\)/g,
    'registerDwgConverter()'
  )
  replaced = replaced.replace(
    /registerDwgConverter\(\s*[a-zA-Z_][\w.]*\s*\)/g,
    'registerDwgConverter()'
  )

  // Drop unused DWG parser URL locals left behind after no-arg registration.
  replaced = replaced.replace(
    /\n[ \t]*const dwgParserUrl\s*=\s*`[^`]+`\s*\n/g,
    '\n'
  )

  // cad-editor-demo App.vue: drop unused DWG_PARSER_MAIN_FILE destructure.
  replaced = replaced.replace(
    /\n[ \t]*const \{\s*DWG_PARSER_MAIN_FILE\s*\}\s*=\s*\n?[ \t]*await import\([^)]+\)\s*\n/g,
    '\n'
  )

  // Drop unused DWG_PARSER_MAIN_FILE named imports after main-thread switch.
  replaced = removeNamedImportLine(replaced, 'DWG_PARSER_MAIN_FILE')
  replaced = removeNamedImportLine(replaced, 'LIBREDWG_PARSER_WORKER_FILE')

  // Remove dwgParser entries from webworkerFileUrls (readiness-only for workers).
  replaced = replaced.replace(/\n[ \t]*dwgParser:\s*[^,\n]+,?/g, '')

  const forced = forceMainThreadDwg(replaced)
  replaced = repairMissingImportCommas(forced.content)

  if (replaced === content) {
    console.log('  already switched')
    return null
  }
  return replaced
}

function replacePackageDep(content) {
  if (
    content.includes('"@mlightcad/dwg-converter"') &&
    !content.includes('"@mlightcad/libredwg-converter"')
  ) {
    console.log('  already using @mlightcad/dwg-converter')
    return null
  }

  const next = content.replace(
    /"@mlightcad\/libredwg-converter"\s*:\s*"[^"]*"/,
    `"@mlightcad/dwg-converter": "${DWG_CONVERTER_VERSION}"`
  )

  if (next === content) {
    throw new Error('Expected @mlightcad/libredwg-converter in package.json')
  }
  return next
}

function replaceViteLibreDwg(content) {
  let next = repairMissingImportCommas(content)
  let touched = next !== content

  if (
    next.includes('LIBREDWG_CONVERTER_PACKAGE') ||
    next.includes('LIBREDWG_PARSER_WORKER_FILE') ||
    next.includes('LIBREDWG_PARSER_WASM_FILE')
  ) {
    next = next.replaceAll(
      'LIBREDWG_CONVERTER_PACKAGE',
      'DWG_CONVERTER_PACKAGE'
    )
    next = next.replaceAll(
      'LIBREDWG_PARSER_WORKER_FILE',
      'DWG_PARSER_MAIN_FILE'
    )
    // Drop LibreDWG wasm sibling — RealDWG has no wasm peer.
    next = removeNamedImportLine(next, 'LIBREDWG_PARSER_WASM_FILE')
    next = next.replace(
      /\n[ \t]*const libredwgWasmSrc\s*=\s*resolve\([\s\S]*?\)\n/g,
      '\n'
    )
    next = next.replace(
      /\n[ \t]*\.\.\.\(existsSync\(libredwgWasmSrc\)\s*\?[\s\S]*?:\s*\[\]\),?/g,
      ''
    )
    // copy-runner-assets.mjs: replace wasm copyIfExists with codepage loop.
    if (
      /copyIfExists\(\s*\n\s*join\(libredwgDist,\s*LIBREDWG_PARSER_WASM_FILE\)/.test(
        next
      )
    ) {
      next = next.replace(
        /copyIfExists\(\s*\n\s*join\(libredwgDist,\s*LIBREDWG_PARSER_WASM_FILE\),\s*\n\s*join\(workersDir,\s*LIBREDWG_PARSER_WASM_FILE\)\s*\n\)/,
        `for (const name of readdirSync(libredwgDist)) {
  if (name.startsWith('dwg-codepage-') && name.endsWith('.bin')) {
    copy(join(libredwgDist, name), join(workersDir, name))
  }
}`
      )
      if (
        next.includes('readdirSync(libredwgDist)') &&
        /import \{[^}]*\} from 'node:fs'/.test(next) &&
        !/import \{[^}]*\breaddirSync\b/.test(next)
      ) {
        next = next.replace(
          /import \{([^}]+)\} from 'node:fs'/,
          (_match, names) => {
            const list = names
              .split(',')
              .map(s => s.trim())
              .filter(Boolean)
            if (!list.includes('readdirSync')) list.push('readdirSync')
            return `import { ${list.join(', ')} } from 'node:fs'`
          }
        )
      }
    }
    if (
      !next.includes('existsSync(') &&
      next.includes("import { existsSync } from 'fs'")
    ) {
      next = next.replace(/import \{ existsSync \} from 'fs'\n/, '')
    }
    touched = true
  }

  next = next.replace(
    /(DWG_PARSER_MAIN_FILE,)\s*\n\s*DWG_PARSER_MAIN_FILE,?/,
    '$1'
  )
  next = next.replace(/\{\n\n+/g, '{\n')
  next = next.replace(/,\n\n+/g, ',\n')
  next = repairMissingImportCommas(next)

  // Prefer merging into an existing exclude; never insert a duplicate key.
  if (!next.includes("'@mlightcad/dwg-converter'")) {
    if (/exclude:\s*\n?\s*command\s*===\s*'serve'\s*\n?\s*\?\s*\[/.test(next)) {
      next = next.replace(
        /(exclude:\s*\n?\s*command\s*===\s*'serve'\s*\n?\s*\?\s*\[\s*\n)/,
        `$1              '@mlightcad/dwg-converter',\n`
      )
      next = next.replace(
        /(exclude:[\s\S]*?\n\s*:\s*)\[\]/,
        `$1['@mlightcad/dwg-converter']`
      )
      touched = true
    } else if (/exclude:\s*\[/.test(next)) {
      next = next.replace(
        /exclude:\s*\[/,
        `exclude: ['@mlightcad/dwg-converter', `
      )
      touched = true
    } else if (/optimizeDeps\s*:\s*\{/.test(next)) {
      next = next.replace(
        /optimizeDeps\s*:\s*\{/,
        `optimizeDeps: {\n      // Keep dwg-parser-main.js resolvable via import.meta.url.\n      exclude: ['@mlightcad/dwg-converter'],`
      )
      touched = true
    } else if (/return\s*\{/.test(next)) {
      next = next.replace(
        /return\s*\{/,
        `return {\n    optimizeDeps: {\n      // Keep dwg-parser-main.js resolvable via import.meta.url.\n      exclude: ['@mlightcad/dwg-converter'],\n    },`
      )
      touched = true
    } else if (/export default defineConfig\(\{/.test(next)) {
      next = next.replace(
        /export default defineConfig\(\{/,
        `export default defineConfig({\n  optimizeDeps: {\n    // Keep dwg-parser-main.js resolvable via import.meta.url.\n    exclude: ['@mlightcad/dwg-converter'],\n  },`
      )
      touched = true
    }
  }

  if (
    next.includes('DWG_CONVERTER_PACKAGE') &&
    !next.includes('dwg-codepage-') &&
    next.includes('viteStaticCopy')
  ) {
    const destMatch = next.match(
      /src:\s*`\$\{libredwgDist\}\/\$\{DWG_PARSER_MAIN_FILE\}`[\s\S]*?dest:\s*'([^']+)'/
    )
    const dest = destMatch?.[1] ?? 'assets'
    const codepageTarget = `{
          src: \`\${libredwgDist}/dwg-codepage-*.bin\`,
          dest: '${dest}',
          rename: { stripBase: true }
        }`
    if (next.includes('DWG_PARSER_MAIN_FILE')) {
      next = next.replace(
        /(src:\s*`\$\{libredwgDist\}\/\$\{DWG_PARSER_MAIN_FILE\}`[\s\S]*?rename:\s*\{\s*stripBase:\s*true\s*\}\s*\})/,
        `$1,\n        ${codepageTarget}`
      )
      touched = true
    }
  }

  if (!touched) {
    if (
      content.includes('DWG_CONVERTER_PACKAGE') &&
      !content.includes('LIBREDWG_CONVERTER_PACKAGE')
    ) {
      // Still repair commas if a previous buggy run left `FOO\n  BAR`.
      const repaired = repairMissingImportCommas(content)
      if (repaired !== content) return repaired
      console.log('  already using DWG_CONVERTER_PACKAGE')
      return null
    }
    throw new Error('No LIBREDWG_* symbols found in vite.config.ts to replace')
  }
  return next
}

function replaceRegisterModule(content) {
  let next = content
  let switched = false

  if (
    content.includes('AcDbLibreDwgConverter') ||
    content.includes('@mlightcad/libredwg-converter')
  ) {
    next = next.replaceAll(
      "from '@mlightcad/libredwg-converter'",
      "from '@mlightcad/dwg-converter'"
    )
    next = next.replaceAll('AcDbLibreDwgConverter', 'AcDbDwgConverter')
    next = next.replaceAll('registerLibreDwgConverter', 'registerDwgConverter')
    next = next.replaceAll(
      'LIBREDWG_PARSER_WORKER_FILE',
      'DWG_PARSER_MAIN_FILE'
    )
    next = next.replaceAll(
      '`@mlightcad/libredwg-converter`',
      '`@mlightcad/dwg-converter`'
    )
    switched = true
  }

  // Prefer a no-arg register helper; worker URL is unused on main thread.
  next = next.replace(
    /export function registerDwgConverter\s*\(\s*parserWorkerUrl:\s*string\s*\)/,
    'export function registerDwgConverter()'
  )
  next = next.replace(
    /export function registerLibreDwgConverter\s*\(\s*parserWorkerUrl:\s*string\s*\)/,
    'export function registerDwgConverter()'
  )

  // Refresh stale LibreDWG comments / JSDoc after the switch.
  next = next.replace(
    /Opt into GPL LibreDWG DWG parsing/g,
    'Opt into proprietary RealDWG DWG parsing (main thread)'
  )
  next = next.replace(
    /Registers LibreDWG as the DWG converter for this example\./g,
    'Registers @mlightcad/dwg-converter on the main thread for this example.'
  )
  next = next.replace(
    /\n\/\*\*[\s\S]*?@param parserWorkerUrl[\s\S]*?\*\/\n(?=export function registerDwgConverter)/,
    '\n'
  )

  const forced = forceMainThreadDwg(next)
  next = forced.content

  if (!switched && !forced.changed) {
    if (
      content.includes('AcDbDwgConverter') &&
      !content.includes('AcDbLibreDwgConverter')
    ) {
      console.log('  already using AcDbDwgConverter (main thread)')
      return null
    }
    throw new Error(
      'No AcDbLibreDwgConverter / libredwg-converter found in register module'
    )
  }
  return next
}

/**
 * Shared transform for Node CLI / MCP runners that construct the converter
 * inline (no separate register module).
 *
 * @param {string} content
 * @param {string} label
 * @returns {string | null}
 */
function replaceInlineRunner(content, label) {
  if (
    content.includes('AcDbDwgConverter') &&
    !content.includes('AcDbLibreDwgConverter')
  ) {
    const forced = forceMainThreadDwg(content)
    if (!forced.changed) {
      console.log('  already using AcDbDwgConverter (main thread)')
      return null
    }
    return forced.content
  }

  let next = content
  next = next.replaceAll(
    "from '@mlightcad/libredwg-converter'",
    "from '@mlightcad/dwg-converter'"
  )
  next = next.replaceAll('AcDbLibreDwgConverter', 'AcDbDwgConverter')
  next = next.replaceAll('LIBREDWG_PARSER_WORKER_FILE', 'DWG_PARSER_MAIN_FILE')
  const forced = forceMainThreadDwg(next)
  next = forced.content

  if (next === content) {
    throw new Error(`No libredwg references found in ${label}`)
  }
  return next
}

const targets = [
  {
    path: join(rootDir, 'packages', 'cad-diff-viewer-example', 'package.json'),
    label: 'cad-diff-viewer-example/package.json',
    transform: replacePackageDep
  },
  {
    path: join(rootDir, 'packages', 'cad-simple-viewer-demo', 'package.json'),
    label: 'cad-simple-viewer-demo/package.json',
    transform: replacePackageDep
  },
  {
    path: join(rootDir, 'packages', 'cad-editor-demo', 'package.json'),
    label: 'cad-editor-demo/package.json',
    transform: replacePackageDep
  },
  {
    path: join(rootDir, 'packages', 'cad-simple-viewer-cli', 'package.json'),
    label: 'cad-simple-viewer-cli/package.json',
    transform: replacePackageDep
  },
  {
    path: join(rootDir, 'packages', 'cad-mcp-server', 'package.json'),
    label: 'cad-mcp-server/package.json',
    transform: replacePackageDep
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-diff-viewer-example',
      'vite.config.ts'
    ),
    label: 'cad-diff-viewer-example/vite.config.ts',
    transform: replaceViteLibreDwg
  },
  {
    path: join(rootDir, 'packages', 'cad-simple-viewer-demo', 'vite.config.ts'),
    label: 'cad-simple-viewer-demo/vite.config.ts',
    transform: replaceViteLibreDwg
  },
  {
    path: join(rootDir, 'packages', 'cad-editor-demo', 'vite.config.ts'),
    label: 'cad-editor-demo/vite.config.ts',
    transform: replaceViteLibreDwg
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-simple-viewer-cli',
      'scripts',
      'copy-runner-assets.mjs'
    ),
    label: 'cad-simple-viewer-cli/scripts/copy-runner-assets.mjs',
    transform: replaceViteLibreDwg
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-mcp-server',
      'scripts',
      'copy-runner-assets.mjs'
    ),
    label: 'cad-mcp-server/scripts/copy-runner-assets.mjs',
    transform: replaceViteLibreDwg
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-diff-viewer-example',
      'src',
      'registerLibreDwg.ts'
    ),
    label: 'cad-diff-viewer-example/src/registerLibreDwg.ts',
    transform: replaceRegisterModule
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-simple-viewer-demo',
      'src',
      'registerLibreDwg.ts'
    ),
    label: 'cad-simple-viewer-demo/src/registerLibreDwg.ts',
    transform: replaceRegisterModule
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-editor-demo',
      'src',
      'registerLibreDwg.ts'
    ),
    label: 'cad-editor-demo/src/registerLibreDwg.ts',
    transform: replaceRegisterModule
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-diff-viewer-example',
      'src',
      'main.ts'
    ),
    label: 'cad-diff-viewer-example/src/main.ts',
    transform: replaceHostRegisterAndWorker
  },
  {
    path: join(rootDir, 'packages', 'cad-simple-viewer-demo', 'src', 'main.ts'),
    label: 'cad-simple-viewer-demo/src/main.ts',
    transform: replaceHostRegisterAndWorker
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-simple-viewer-demo',
      'src',
      'htmlConverter.ts'
    ),
    label: 'cad-simple-viewer-demo/src/htmlConverter.ts',
    transform: replaceHostRegisterAndWorker
  },
  {
    // DWG registration lives in App.vue (lazy viewer runtime), not main.ts.
    path: join(rootDir, 'packages', 'cad-editor-demo', 'src', 'App.vue'),
    label: 'cad-editor-demo/src/App.vue',
    transform: replaceHostRegisterAndWorker
  },
  {
    path: join(
      rootDir,
      'packages',
      'cad-simple-viewer-cli',
      'runner',
      'main.ts'
    ),
    label: 'cad-simple-viewer-cli/runner/main.ts',
    transform: content => replaceInlineRunner(content, 'CLI runner/main.ts')
  },
  {
    path: join(rootDir, 'packages', 'cad-mcp-server', 'runner', 'main.ts'),
    label: 'cad-mcp-server/runner/main.ts',
    transform: content => replaceInlineRunner(content, 'MCP runner/main.ts')
  },
  {
    path: join(rootDir, 'pnpm-workspace.yaml'),
    label: 'pnpm-workspace.yaml',
    transform(content) {
      if (
        content.includes(`'@mlightcad/data-model': '${DATA_MODEL_VERSION}'`)
      ) {
        console.log('  already using local @mlightcad/data-model override')
        return null
      }

      const next = content.replace(
        /(['"]?@mlightcad\/data-model['"]?\s*:\s*)(['"]).*?\2/,
        `$1'${DATA_MODEL_VERSION}'`
      )

      if (next === content) {
        throw new Error(
          'No @mlightcad/data-model override found in pnpm-workspace.yaml'
        )
      }
      return next
    }
  }
]

function main() {
  console.log(
    'Switching example/CLI DWG path to @mlightcad/dwg-converter (main thread)…'
  )

  let changed = 0
  let depsChanged = false
  for (const target of targets) {
    console.log(`\n→ ${target.label}`)
    const raw = readFileSync(target.path, 'utf8')
    // Transforms match `\n` only; Windows checkouts (core.autocrlf) use CRLF.
    const useCrlf = raw.includes('\r\n')
    const original = raw.replace(/\r\n/g, '\n')
    const updated = target.transform(original)
    if (updated == null) {
      continue
    }
    writeFileSync(
      target.path,
      useCrlf ? updated.replace(/\n/g, '\r\n') : updated,
      'utf8'
    )
    console.log(`  updated ${target.path}`)
    changed++
    if (/(?:package\.json|pnpm-workspace\.yaml)$/.test(target.path)) {
      depsChanged = true
    }
  }

  console.log(
    changed === 0
      ? '\nNothing to change (already switched).'
      : `\nDone. Updated ${changed} file(s).`
  )

  // Without a reinstall the switched hosts cannot resolve the new dependency
  // and `pnpm build` fails with "Cannot find module '@mlightcad/dwg-converter'".
  const unlinked = targets.filter(
    target =>
      target.path.endsWith('package.json') &&
      !existsSync(
        join(
          dirname(target.path),
          'node_modules',
          '@mlightcad',
          'dwg-converter'
        )
      )
  )
  if (depsChanged || unlinked.length > 0) {
    console.log(
      depsChanged
        ? '\nDependencies changed; running pnpm install…'
        : '\n@mlightcad/dwg-converter is not linked yet; running pnpm install…'
    )
    // A single command string with `shell` resolves `pnpm.cmd` on Windows.
    const result = spawnSync('pnpm install', {
      cwd: rootDir,
      stdio: 'inherit',
      shell: true
    })
    if (result.status !== 0) {
      console.error('\npnpm install failed; run it manually before building.')
      process.exit(result.status ?? 1)
    }
  }
}

main()
