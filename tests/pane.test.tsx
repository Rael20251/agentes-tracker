import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'agentes-tracker',
  component: 'Pane',
  requestId: 'agentes-tracker',
  props: {
    title: 'Agentes',
    isFocused: false,
    bodyColumns: 90,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const agent = (id: string, description: string, type: string, tokenCount: number, extra: object = {}) => ({
  id,
  description,
  type,
  status: 'running' as const,
  kind: 'local_agent' as const,
  taskStatus: 'running' as const,
  label: description,
  startTime: 1_000,
  cwd: '/',
  model: 'claude-sonnet-5-5',
  contextWindowSize: 1_000_000,
  tokenCount,
  tokenSamples: [tokenCount / 4, tokenCount / 2, tokenCount],
  usage: [{ model: 'claude-sonnet-5-5', input_tokens: 10, output_tokens: 1_500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }],
  cost: { usd: 0.42 },
  hasRow: true,
  ...extra,
})

test('o painel lista agentes com função e tokens, em todas as superfícies', async ($, on) => {
  on('command.register', () => ({ value: { command: 'agentes' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 61_000 }))
  on('clock.every', () => ({ value: undefined }))
  on('agent.list', () => ({
    value: [
      agent('a1', 'Mapa do admin', 'Explore', 88_300),
      agent('a2', 'implementar login', 'general-purpose', 260_000),
      agent('a3', 'revisor t1', 'general-purpose', 40_000, { parentId: 'a2' }),
    ],
  }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { tokens: 120_000, window: 1_000_000, percent: 12 }, rateLimits: [], cost: { usd: 1.5 } },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // a primeira leitura roda sem esperar o timer
  for (let i = 0; i < 50; i++) await Promise.resolve()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: 'implementador' }))?.text).toContain('implementador')
    expect((await ui.find({ type: 'Text', text: /revisor t1/ }))?.text).toContain('revisor t1')
    expect((await ui.find({ type: 'Text', text: 'Σ janelas' }))).toBeTruthy()
    // 260k passou do alerta de 250k
    expect((await ui.find({ type: 'Text', text: 'passaram de 250k' }))).toBeTruthy()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'tab-papeis' })
  expect((await ui.find({ type: 'Text', text: /estimativas/ }))?.text).toContain('estimativas')
  await ui.unmount()
})

test('o comando muda o alerta', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const out = await $.command.run({ command: 'agentes', args: 'alerta 100k' } as Parameters<typeof $.command.run>[0])
  expect(JSON.stringify(out)).toContain('100k')
})
