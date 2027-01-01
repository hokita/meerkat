import { describe, expect, it } from 'vitest'
import { readConfig } from './main.js'

describe('readConfig', () => {
  it('uses defaults', () => {
    const config = readConfig({}, '/Users/u')
    expect(config.port).toBe(4321)
    expect(config.socketPath).toBe('/Users/u/.local/state/herdr-core/default/default.sock')
    expect(config.staticDir.endsWith('/web')).toBe(true)
  })

  it('reads the port and socket from the environment', () => {
    const config = readConfig(
      { MEERKAT_PORT: '43219', MEERKAT_HC_SOCKET: '/tmp/x.sock' },
      '/Users/u'
    )
    expect(config.port).toBe(43219)
    expect(config.socketPath).toBe('/tmp/x.sock')
  })

  it('keeps the token and tickets in a private state folder', () => {
    expect(readConfig({}, '/Users/u').stateDir).toBe('/Users/u/.local/state/meerkat')
    expect(readConfig({ MEERKAT_STATE_DIR: '/tmp/mk' }, '/Users/u').stateDir).toBe('/tmp/mk')
  })

  it('reads the orchestrator folder from the environment, defaulting to the ghq checkout', () => {
    expect(readConfig({}, '/Users/u').orchDir).toBe('/Users/u/ghq/github.com/hokita/orch')
    expect(readConfig({ MEERKAT_ORCH_DIR: '/tmp/orch' }, '/Users/u').orchDir).toBe('/tmp/orch')
  })

  it('shows the projects in MEERKAT_PROJECTS on the board, every main repo by default', () => {
    expect(readConfig({}, '/Users/u').projects).toEqual([
      'aoharu',
      'meerkat',
      'mouse2',
      'hamster',
      'corgi',
      'eagle',
      'owlet',
      'pigeon',
      'gecko',
      'unslop-shrimp',
    ])
    expect(readConfig({ MEERKAT_PROJECTS: 'lynx, heron' }, '/Users/u').projects).toEqual([
      'lynx',
      'heron',
    ])
    expect(() => readConfig({ MEERKAT_PROJECTS: ' , ' }, '/Users/u')).toThrow(
      'MEERKAT_PROJECTS names no project'
    )
  })

  it('listens on a tailnet address only when MEERKAT_TAILNET_HOST names one', () => {
    expect(readConfig({}, '/Users/u').tailnetHost).toBeNull()
    expect(readConfig({ MEERKAT_TAILNET_HOST: '100.64.0.1' }, '/Users/u').tailnetHost).toBe(
      '100.64.0.1'
    )
    expect(readConfig({ MEERKAT_TAILNET_HOST: '100.127.255.254' }, '/Users/u').tailnetHost).toBe(
      '100.127.255.254'
    )
  })

  it.each([
    '0.0.0.0',
    '192.168.1.20',
    '100.128.0.1',
    '100.63.255.255',
    '100.64.0',
    'host.ts.net',
    '',
  ])('refuses %j as a tailnet address', (value) => {
    expect(() => readConfig({ MEERKAT_TAILNET_HOST: value }, '/Users/u')).toThrow(
      `MEERKAT_TAILNET_HOST must be a Tailscale address (100.64.0.0/10): ${value}`
    )
  })

  it('also answers to the MagicDNS name in MEERKAT_TAILNET_NAME', () => {
    expect(readConfig({ MEERKAT_TAILNET_HOST: '100.64.0.1' }, '/Users/u').tailnetName).toBeNull()
    expect(
      readConfig(
        { MEERKAT_TAILNET_HOST: '100.64.0.1', MEERKAT_TAILNET_NAME: 'mac-1.tail0abc.ts.net' },
        '/Users/u'
      ).tailnetName
    ).toBe('mac-1.tail0abc.ts.net')
  })

  it.each(['mac.example.com', 'ts.net', '.ts.net', 'Mac.tail0abc.ts.net', 'mac..ts.net', ''])(
    'refuses %j as a tailnet name',
    (value) => {
      expect(() =>
        readConfig({ MEERKAT_TAILNET_HOST: '100.64.0.1', MEERKAT_TAILNET_NAME: value }, '/Users/u')
      ).toThrow(`MEERKAT_TAILNET_NAME must be a Tailscale MagicDNS name (*.ts.net): ${value}`)
    }
  )

  it('refuses a tailnet name without a tailnet address', () => {
    expect(() => readConfig({ MEERKAT_TAILNET_NAME: 'mac-1.tail0abc.ts.net' }, '/Users/u')).toThrow(
      'MEERKAT_TAILNET_NAME needs MEERKAT_TAILNET_HOST'
    )
  })

  it('runs gh from PATH unless MEERKAT_GH_COMMAND names another program', () => {
    expect(readConfig({}, '/Users/u').ghCommand).toBe('gh')
    expect(readConfig({ MEERKAT_GH_COMMAND: '/tmp/fake-gh' }, '/Users/u').ghCommand).toBe(
      '/tmp/fake-gh'
    )
  })

  it('ignores the old Herdr socket variable', () => {
    const config = readConfig({ MEERKAT_HERDR_SOCKET: '/tmp/old.sock' }, '/Users/u')
    expect(config.socketPath).toBe('/Users/u/.local/state/herdr-core/default/default.sock')
  })

  it.each(['abc', '0', '70000', '12.5', '+80', '0x50', '', ' 80', '080'])(
    'rejects MEERKAT_PORT=%j',
    (value) => {
      expect(() => readConfig({ MEERKAT_PORT: value }, '/Users/u')).toThrow(
        `Invalid MEERKAT_PORT: ${value}`
      )
    }
  )
})
