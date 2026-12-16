import peerDepsExternal from 'rollup-plugin-peer-deps-external'
import { defineConfig, PluginOption } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist',
    lib: {
      entry: 'src/index.ts',
      name: 'pdf-renderer',
      fileName: 'index'
    },
    minify: true,
    rollupOptions: {
      // data-model OLE Node path may touch these; keep native / Node builtins
      // out of the browser UMD/ESM bundle.
      external: ['node:module', 'node:path', '@napi-rs/canvas']
    }
  },
  plugins: [peerDepsExternal() as PluginOption]
})
