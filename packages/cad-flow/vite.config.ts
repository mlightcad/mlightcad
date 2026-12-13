import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import {
  examplePeerPackageAliases,
  exampleRollupOutput
} from '../vite-config/pluginRollupOutput'
import {
  LIBREDWG_CONVERTER_PACKAGE,
  LIBREDWG_PARSER_WASM_FILE,
  LIBREDWG_PARSER_WORKER_FILE,
  MTEXT_RENDERER_WORKER_FILE
} from '../../tools/worker-assets.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const realdwgRoot = resolve(__dirname, '../../../realdwg-web')
const libredwgDist = `./node_modules/${LIBREDWG_CONVERTER_PACKAGE}/dist`
const libredwgWasmSrc = resolve(
  __dirname,
  'node_modules',
  LIBREDWG_CONVERTER_PACKAGE,
  'dist',
  LIBREDWG_PARSER_WASM_FILE
)

export default defineConfig(() => ({
  base: './',
  resolve: {
    alias: [
      {
        find: /^@mlightcad\/cad-simple-viewer\/file-open-panel$/,
        replacement: resolve(
          __dirname,
          '../cad-simple-viewer/src/file-open-panel.ts'
        )
      },
      ...examplePeerPackageAliases(__dirname)
    ]
  },
  server: {
    fs: {
      allow: [resolve(__dirname, '../..'), realdwgRoot]
    }
  },
  build: {
    modulePreload: false,
    minify: true,
    rollupOptions: {
      input: resolve(__dirname, 'index.html'),
      output: exampleRollupOutput
    }
  },
  plugins: [
    vue(),
    viteStaticCopy({
      targets: [
        {
          src: `./node_modules/@mlightcad/cad-simple-viewer/dist/${MTEXT_RENDERER_WORKER_FILE}`,
          dest: 'workers',
          rename: { stripBase: true }
        },
        {
          src: `${libredwgDist}/${LIBREDWG_PARSER_WORKER_FILE}`,
          dest: 'workers',
          rename: { stripBase: true }
        },
        {
          // AcApHtmlConvertor fetches ./viewer-runtime.iife.js to inline the
          // offline viewer into exported HTML / ACEX packages.
          src: './node_modules/@mlightcad/cad-html-plugin/dist/viewer-runtime.iife.js',
          dest: '.',
          rename: { stripBase: true }
        },
        ...(libredwgWasmSrc
          ? [
              {
                src: `${libredwgDist}/${LIBREDWG_PARSER_WASM_FILE}`,
                dest: 'workers',
                rename: { stripBase: true }
              }
            ]
          : [])
      ]
    })
  ]
}))
