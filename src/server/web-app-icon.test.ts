import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'web')
const NAVY = '#010a31'
const PNG_SIGNATURE = '89504e470d0a1a0a'
const COLOR_TYPE_WITH_ALPHA = new Set([4, 6])

const manifestSchema = z.object({
  name: z.string(),
  short_name: z.string(),
  start_url: z.string(),
  scope: z.string(),
  display: z.string(),
  theme_color: z.string(),
  background_color: z.string(),
  icons: z.array(z.object({ src: z.string(), sizes: z.string(), type: z.string() })),
})

function publicFile(href: string): Buffer {
  const file = join(WEB_DIR, 'public', href)
  expect(existsSync(file), `${href} is in src/web/public`).toBe(true)
  return readFileSync(file)
}

function pngInfo(file: Buffer) {
  expect(file.subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE)
  const colorType = file.readUInt8(25)
  return {
    size: `${String(file.readUInt32BE(16))}x${String(file.readUInt32BE(20))}`,
    opaque: !COLOR_TYPE_WITH_ALPHA.has(colorType) && !file.includes('tRNS'),
  }
}

type Tag = Map<string, string>

function headTags(): Tag[] {
  const html = readFileSync(join(WEB_DIR, 'index.html'), 'utf8')
  return [...html.matchAll(/<(?:link|meta)\b([^>]*)>/g)].map(
    ([, attributes]) =>
      new Map(
        [...(attributes ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
          name ?? '',
          value ?? '',
        ])
      )
  )
}

function links(rel: string): Tag[] {
  return headTags().filter((tag) => tag.get('rel') === rel)
}

function meta(name: string): string | undefined {
  return headTags()
    .find((tag) => tag.get('name') === name)
    ?.get('content')
}

function readManifest() {
  const href = links('manifest')[0]?.get('href') ?? ''
  return manifestSchema.parse(JSON.parse(publicFile(href).toString('utf8')))
}

describe('the app icon in the page head', () => {
  it('links favicons whose files match their declared sizes', () => {
    const icons = links('icon')

    expect(icons.map((link) => link.get('sizes'))).toEqual(['32x32', '16x16'])
    for (const link of icons) {
      expect(link.get('type')).toBe('image/png')
      expect(pngInfo(publicFile(link.get('href') ?? '')).size).toBe(link.get('sizes'))
    }
  })

  it('links an opaque 180 px apple-touch-icon', () => {
    const href = links('apple-touch-icon')[0]?.get('href') ?? ''

    expect(pngInfo(publicFile(href))).toEqual({ size: '180x180', opaque: true })
  })

  it('names the home-screen app Meerkat in navy', () => {
    expect(meta('apple-mobile-web-app-title')).toBe('Meerkat')
    expect(meta('apple-mobile-web-app-capable')).toBe('yes')
    expect(meta('mobile-web-app-capable')).toBe('yes')
    expect(meta('apple-mobile-web-app-status-bar-style')).toBe('default')
    expect(meta('theme-color')).toBe(NAVY)
  })
})

describe('the web app manifest', () => {
  it('names Meerkat and opens the board standalone', () => {
    const manifest = readManifest()

    expect(manifest).toMatchObject({
      name: 'Meerkat',
      short_name: 'Meerkat',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: NAVY,
      background_color: NAVY,
    })
  })

  it('lists opaque 192 and 512 px icons that exist', () => {
    const { icons } = readManifest()

    expect(icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512'])
    for (const icon of icons) {
      expect(icon.type).toBe('image/png')
      expect(pngInfo(publicFile(icon.src))).toEqual({ size: icon.sizes, opaque: true })
    }
  })
})
