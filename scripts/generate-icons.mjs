import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

const source = 'public/icons/icon.svg'
const background = '#0b0d10'

const svg = await readFile(source, 'utf8')
// The artwork without its background plate, so the mark can be re-mounted on a
// solid canvas with no visible seam.
const artwork = svg.replace(/\s*<rect[^>]*\/>/, '')
const silouhette = artwork
  .replace(/#e23b3b/g, '#ffffff')
  .replace(/#f5c542/g, '#ffffff')
  .replace(/#f4f1e8/g, '#ffffff')

await sharp(source).resize(96, 96).png().toFile('public/icons/icon-96.png')
await sharp(source).resize(192, 192).png().toFile('public/icons/icon-192.png')
await sharp(source).resize(512, 512).png().toFile('public/icons/icon-512.png')

// Android masks maskable icons down to a circle/squircle: keep the mark inside
// the 80% safe zone or the slash gets clipped.
const size = 512
const inset = Math.round(size * 0.72)
const pad = (size - inset) / 2
await sharp(Buffer.from(artwork))
  .resize(inset, inset, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .extend({
    top: Math.round(pad),
    bottom: Math.ceil(pad),
    left: Math.round(pad),
    right: Math.ceil(pad),
    background,
  })
  .png()
  .toFile('public/icons/icon-maskable-512.png')

// Notification badges are drawn as an alpha mask, so they must be a single
// white silhouette on transparent rather than the full-colour icon.
await sharp(Buffer.from(silouhette))
  .resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile('public/icons/icon-badge-96.png')

console.log('icons written')
