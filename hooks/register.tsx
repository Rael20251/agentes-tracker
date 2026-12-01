import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snapshot, Tab, View } from '../types'
import {
  EMPTY,
  WORKFLOW_COLOR,
  agentBars,
  byRole,
  contextChart,
  fmtDur,
  fmtK,
  fmtUsd,
  isActive,
  merge,
  parseTokens,
  roleColor,
  roleDonut,
  signature,
  spark,
  sparkGrid,
  textBar,
  totals,
  tree,
} from './model'

const PANE = 'agentes-tracker'
const TITLE = 'Agentes'
const POLL_MS = 2500

// Mude a tag quando o formato mudar: ela recusa o que uma versão antiga guardou.
const snap = atom({ plugin: 'agentes-tracker', key: 'snap' } as const, EMPTY, { shape: 'snap-1' })
const view = atom(
  { plugin: 'agentes-tracker', key: 'view' } as const,
  { tab: 'arvore', alertAt: 250_000, zoneAt: 300_000 } as View,
  { shape: 'view-1' },
)
const meta = atom({ plugin: 'agentes-tracker', key: 'meta' } as const, {}, { shape: 'meta-1' })

const HELP = [
  '/agentes — abre o painel',
  '/agentes arvore | graficos | papeis — muda a aba',
  '/agentes alerta 250k — limite de "passaram de"',
  '/agentes zona 300k — limite da zona de genialidade',
  '/agentes limpar — zera o histórico desta sessão',
].join('\n')

async function poll($: EngineInterface): Promise<void> {
  const [list, usage, now, prev, spawned] = await Promise.all([
    $.agent.list(),
    $.session.usage(),
    $.clock.now(),
    read($, snap),
    read($, meta),
  ])
  const ctx = usage.context
  const next = merge(
    prev,
    list,
    {
      tokens: ctx.tokens ?? 0,
      window: ctx.window,
      percent: ctx.percent ?? (ctx.window > 0 ? ((ctx.tokens ?? 0) / ctx.window) * 100 : 0),
      costUsd: usage.cost?.usd,
    },
    spawned,
    now,
  )
  const anyRunning = next.agents.some(a => isActive(a.status))
  if (!anyRunning && signature(next) === signature(prev)) return

  await update($, snap, () => next)
  const { alertAt } = await read($, view)
  const t = totals(next, alertAt)
  $.ui.status(
    t.agents === 0
      ? undefined
      : `agentes ${t.agents}${t.running > 0 ? ` (${t.running} rodando)` : ''} · Σ ${fmtK(t.windows)}${t.over > 0 ? ` · ⚠ ${t.over}>${fmtK(alertAt)}` : ''}`,
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'agentes',
      description: 'Painel de agentes e subagentes: função, tokens, contexto e gráficos',
    })
    $.clock.every(POLL_MS, () => {
      void poll($).catch(() => undefined)
    })
    void poll($).catch(() => undefined)
    void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  })

  // Guarda o que só o spawn sabe: o workflow e o agente pai.
  on('agent.spawn', async ($, e, next) => {
    const out = await next(e)
    const id = out.agentId
    if (id !== undefined && (e.workflow?.runId || e.parentAgentId)) {
      try {
        await update($, meta, m => ({
          ...m,
          [id]: { workflowId: e.workflow?.runId || undefined, parentId: e.parentAgentId },
        }))
      } catch {
        // Só observação: nunca atrapalha o agente de começar.
      }
    }
    void poll($).catch(() => undefined)

    return out
  })

  on('command.run', { command: 'agentes' }, async ($, e) => {
    const [word, value] = e.args.trim().split(/\s+/)
    const cmd = (word ?? '').toLowerCase()

    if (cmd === 'ajuda' || cmd === 'help') return { text: HELP }
    if (cmd === 'arvore' || cmd === 'árvore' || cmd === 'graficos' || cmd === 'gráficos' || cmd === 'papeis' || cmd === 'papéis') {
      const tab = cmd.normalize('NFD').replace(/[̀-ͯ]/g, '') as Tab
      await update($, view, v => ({ ...v, tab }))
    } else if (cmd === 'alerta' || cmd === 'zona') {
      const n = parseTokens(value ?? '')
      if (n === undefined || n <= 0) return { text: `Use: /agentes ${cmd} 250k` }
      await update($, view, v => (cmd === 'alerta' ? { ...v, alertAt: n } : { ...v, zoneAt: n }))
      await $.ui.open({ id: PANE, title: TITLE })

      return { text: `${cmd === 'alerta' ? 'Alerta' : 'Zona de genialidade'} em ${fmtK(n)} tokens.` }
    } else if (cmd === 'limpar') {
      await update($, snap, () => EMPTY)
      await update($, meta, () => ({}))
      void poll($).catch(() => undefined)

      return { text: 'Histórico de agentes zerado.' }
    } else if (cmd !== '') {
      return { text: HELP }
    }
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Painel de agentes aberto.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text, Button, Progress } = els
    const Svg = 'Svg' in els ? els.Svg : undefined
    const s: Snapshot = await read($, snap)
    const v: View = await read($, view)
    const cols = Math.max(30, e.props.bodyColumns)
    const px = Math.max(260, Math.min(620, cols * 7.4))
    const t = totals(s, v.alertAt)
    const now = s.at

    const stat = (value: string, label: string, color?: string) => (
      <Box borderStyle="round" borderColor={color ?? 'gray'} paddingX={1} flexDirection="column" alignItems="center">
        <Text bold color={color}>
          {value}
        </Text>
        <Text dimColor>{label}</Text>
      </Box>
    )

    const tabButton = (tab: Tab, label: string) => (
      <Button
        key={`tab-${tab}`}
        label={label}
        variant={v.tab === tab ? 'primary' : 'secondary'}
        onPress={async () => {
          await update($, view, old => ({ ...old, tab }))
        }}
      />
    )

    // ---- cabeçalho: orquestrador ----
    const mainPct = Math.round(s.main.percent)
    const header = (
      <Box flexDirection="column" gap={0}>
        <Box justifyContent="space-between">
          <Text bold>orquestrador</Text>
          <Text dimColor>pico {Math.round(s.main.peakPercent)}%</Text>
        </Box>
        <Progress
          label="janela de contexto do orquestrador"
          value={s.main.tokens}
          max={Math.max(1, s.main.window)}
          valueText={`${mainPct}% · ${fmtK(s.main.tokens)} / ${fmtK(s.main.window)}`}
          color={s.main.tokens > v.zoneAt ? '#de5246' : '#5b9b6b'}
        />
        {Svg ? (
          <Svg
            source={contextChart(s, v.zoneAt, px)}
            alt={`Contexto do orquestrador: ${fmtK(s.main.tokens)} tokens, zona de genialidade até ${fmtK(v.zoneAt)}`}
            isInteractive
          />
        ) : (
          <Text color={s.main.tokens > v.zoneAt ? 'red' : 'green'}>
            {spark(s.history.map(p => p.main), Math.min(40, cols - 4))}
          </Text>
        )}
        {s.main.tokens > v.zoneAt && (
          <Text color="red">⚠ fora da zona de genialidade ({fmtK(v.zoneAt)}): delegue para subagentes</Text>
        )}
      </Box>
    )

    // ---- números ----
    const stats = (
      <Box flexDirection="row" flexWrap="wrap" gap={1}>
        {stat(String(t.agents), 'agentes', '#8b7fe0')}
        {stat(String(t.running), 'rodando', t.running > 0 ? '#5b9b6b' : undefined)}
        {stat(fmtK(t.windows), 'Σ janelas', '#2bb3d4')}
        {stat(fmtK(t.generated), 'Σ gerados', '#5b9b6b')}
        {stat(String(t.over), `passaram de ${fmtK(v.alertAt)}`, t.over > 0 ? '#de5246' : undefined)}
        {stat(fmtUsd(t.costUsd), 'custo (estim.)')}
      </Box>
    )

    // ---- aba: árvore de delegação ----
    const descW = Math.max(8, cols - 44)
    const rows = tree(s)
    const room = Math.max(6, (e.props.scroll?.bodyRows ?? 40) - 14)
    const arvore = (
      <Box flexDirection="column">
        <Text bold>● Delegação</Text>
        {rows.length === 0 && <Text dimColor>Nenhum subagente ainda. Eles aparecem aqui assim que forem criados.</Text>}
        {rows.slice(-Math.max(room, 200)).map((r, i) => {
          const pad = '│ '.repeat(r.depth)
          if (r.kind === 'workflow') {
            return (
              <Box key={`wf-${r.id}-${i}`} flexDirection="row" gap={1}>
                <Text dimColor>{pad}</Text>
                <Text color={r.active ? 'green' : 'gray'}>●</Text>
                <Text backgroundColor={WORKFLOW_COLOR} color="black">
                  {' workflow '}
                </Text>
                <Text bold wrap="truncate">
                  {r.id.slice(0, 16)}
                </Text>
                <Box flexGrow={1} />
                <Text color={r.tokens > v.alertAt ? 'red' : 'green'} tabular>
                  {fmtK(r.tokens)}
                </Text>
                <Text dimColor tabular>
                  ↑{fmtK(r.output)}
                </Text>
                <Text dimColor tabular>
                  {fmtDur((r.endTime ?? now) - r.startTime)}
                </Text>
              </Box>
            )
          }
          const a = r.agent

          return (
            <Box key={`ag-${a.id}`} flexDirection="row" gap={1}>
              <Text dimColor>{pad}</Text>
              <Text color={isActive(a.status) ? 'green' : a.status === 'failed' || a.status === 'killed' ? 'red' : 'gray'}>●</Text>
              <Text backgroundColor={roleColor(a.role)} color="black">
                {` ${a.role} `}
              </Text>
              <Box flexGrow={1} flexShrink={1}>
                <Text wrap="truncate" dimColor={!isActive(a.status)}>
                  {a.description.slice(0, descW)}
                </Text>
              </Box>
              {cols > 70 && <Text color={roleColor(a.role)}>{spark(a.samples, 8)}</Text>}
              <Text color={a.tokens > v.alertAt ? 'red' : 'green'} tabular>
                {a.tokens > v.alertAt ? '▲' : ''}
                {fmtK(a.tokens)}
              </Text>
              <Text dimColor tabular>
                ↑{fmtK(a.output)}
              </Text>
              <Text dimColor tabular>
                {fmtDur((a.endTime ?? now) - a.startTime)}
              </Text>
            </Box>
          )
        })}
      </Box>
    )

    // ---- aba: gráficos ----
    const roles = byRole(s)
    const barW = Math.max(10, cols - 30)
    const maxTok = Math.max(v.alertAt, ...s.agents.map(a => a.tokens), 1)
    const graficos =
      s.agents.length === 0 ? (
        <Text dimColor>Sem dados ainda: os gráficos enchem conforme os subagentes trabalham.</Text>
      ) : Svg ? (
        <Box flexDirection="column" gap={1}>
          <Text bold>Tokens por agente</Text>
          <Svg source={agentBars(s, v.alertAt, px)} alt="Tokens de contexto de cada agente, coloridos pela função" isInteractive />
          <Text bold>Tokens por função</Text>
          <Svg source={roleDonut(roles, px)} alt="Participação de cada função no total de tokens" isInteractive />
          <Text bold>Evolução recente</Text>
          <Svg source={sparkGrid(s, px)} alt="Evolução dos tokens dos agentes mais recentes" />
        </Box>
      ) : (
        <Box flexDirection="column">
          <Text bold>Tokens por agente (linha = alerta {fmtK(v.alertAt)})</Text>
          {[...s.agents]
            .sort((a, b) => b.tokens - a.tokens)
            .slice(0, 15)
            .map(a => (
              <Box key={`bar-${a.id}`} flexDirection="row" gap={1}>
                <Box width={18}>
                  <Text wrap="truncate" color={roleColor(a.role)}>
                    {a.description}
                  </Text>
                </Box>
                <Text color={a.tokens > v.alertAt ? 'red' : roleColor(a.role)}>{textBar(a.tokens, maxTok, barW)}</Text>
                <Text tabular>{fmtK(a.tokens)}</Text>
              </Box>
            ))}
          <Text> </Text>
          <Text bold>Tokens por função</Text>
          {roles.map(r => (
            <Box key={`role-${r.role}`} flexDirection="row" gap={1}>
              <Box width={18}>
                <Text color={r.color}>{r.role}</Text>
              </Box>
              <Text color={r.color}>{textBar(r.tokens, roles[0]?.tokens ?? 1, barW)}</Text>
              <Text tabular>{fmtK(r.tokens)}</Text>
            </Box>
          ))}
        </Box>
      )

    // ---- aba: papéis ----
    const papeis = (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1}>
          <Box width={16}>
            <Text bold>função</Text>
          </Box>
          <Box width={6}>
            <Text bold>qtd</Text>
          </Box>
          <Box width={9}>
            <Text bold>Σ tokens</Text>
          </Box>
          <Box width={9}>
            <Text bold>média</Text>
          </Box>
          <Box width={9}>
            <Text bold>↑ gerados</Text>
          </Box>
          <Text bold>custo est.</Text>
        </Box>
        {roles.length === 0 && <Text dimColor>Nenhuma função registrada ainda.</Text>}
        {roles.map(r => (
          <Box key={`p-${r.role}`} flexDirection="row" gap={1}>
            <Box width={16}>
              <Text backgroundColor={r.color} color="black">{` ${r.role} `}</Text>
            </Box>
            <Box width={6}>
              <Text tabular>{String(r.count)}</Text>
            </Box>
            <Box width={9}>
              <Text tabular>{fmtK(r.tokens)}</Text>
            </Box>
            <Box width={9}>
              <Text tabular>{fmtK(r.tokens / r.count)}</Text>
            </Box>
            <Box width={9}>
              <Text tabular>{fmtK(r.output)}</Text>
            </Box>
            <Text tabular>{fmtUsd(r.costUsd)}</Text>
          </Box>
        ))}
        <Text dimColor>Custos são estimativas locais, não a fatura.</Text>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        {header}
        {stats}
        <Box flexDirection="row" gap={1}>
          {tabButton('arvore', 'Árvore')}
          {tabButton('graficos', 'Gráficos')}
          {tabButton('papeis', 'Funções')}
        </Box>
        {v.tab === 'graficos' ? graficos : v.tab === 'papeis' ? papeis : arvore}
      </Box>
    )
  })
}
