#!/usr/bin/env node
process.env.NO_UPDATE_CHECK = '1'

import { spawnSync } from 'node:child_process'

// `public/serve.json`:
// - cleanUrls:false so `*.html?query` is not redirected to an extensionless
//   path that 404s (browsers permanently cache those 301s).
// - rewrites: `/host-bridge-demo[/]` → index.html; extensionless
//   `/self-contained-html/canteen-bridge` → `.html` for stale redirect caches.
const { status, error } = spawnSync('serve', ['./public/'], {
  stdio: 'inherit',
  shell: true
})

if (error) {
  console.error(error)
  process.exit(1)
}

process.exit(status ?? 1)
