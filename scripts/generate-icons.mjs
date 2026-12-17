// Generate every PNG icon from the single source SVG at build time.
// This keeps the repository text-only for icon changes: even if an old PNG
// is still committed, the build overwrites it in public/ before Vite copies
// public assets into dist/, so the deployed icons always match the SVG.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = join(rootDir, 'public')
const svg = readFileSync(join(publicDir, 'card-icon.svg'), 'utf8')

const icons = [
  ['pwa-192.png', 192],
  ['pwa-512.png', 512],
  ['apple-touch-icon.png', 180],
  ['favicon.png', 64],
  ['favicon-48.png', 48],
  ['kh-card-icon.png', 512],
]

for (const [fileName, size] of icons) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
  })
  const png = resvg.render().asPng()
  writeFileSync(join(publicDir, fileName), png)
  console.log(`generated public/${fileName} (${size}x${size})`)
}
