export type Access = 'full' | 'read-only'

export function readAccess(page: Document): Access {
  const content = page.querySelector('meta[name="meerkat-access"]')?.getAttribute('content')
  return content === 'read-only' ? 'read-only' : 'full'
}
