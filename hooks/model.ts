import type { AgentInfo } from 'claude-code'

import type { AgentRec, HistoryPoint, MainRec, Snapshot, SpawnMeta } from '../types'

// ---------- Papéis (função de cada agente) ----------

export type RoleDef = { role: string; color: string; re: RegExp }

export const ROLES: RoleDef[] = [
  { role: 'implementador', color: '#c75bd1', re: /implement|coder|builder|construt|escrev/i },
  { role: 'revisor', color: '#d9a520', re: /revis|review/i },
  { role: 'crítico', color: '#de5246', re: /cr[ií]tic|critic|judge|juiz/i },
  { role: 'portão', color: '#4a8fe0', re: /port[aã]o|gate|aprova|valida|verif/i },
  { role: 'testador', color: '#2fae8f', re: /test|qa\b/i },
  { role: 'Explore', color: '#2bb3d4', re: /explor/i },
  { role: 'Plan', color: '#6f9f5f', re: /\bplan/i },
  { role: 'pesquisa', color: '#8b7fe0', re: /pesquis|research|search|busca/i },
  { role: 'fork', color: '#9a8f80', re: /^fork$/i },
]

export const WORKFLOW_COLOR = '#e3b23c'
const OTHER_COLOR = '#8a8f98'

/** A função de um agente: pelo tipo, depois pelo nome, depois pela descrição. */
export function roleOf(type: string, name: string | undefined, description: string): string {
  for (const text of [type, name ?? '', description]) {
    const hit = ROLES.find(r => r.re.test(text))
    if (hit) return hit.role
  }

  return type === 'general-purpose' ? 'geral' : type
}

export function roleColor(role: string): string {
  return ROLES.find(r => r.role === role)?.color ?? OTHER_COLOR
}

// ---------- Formatação ----------

export function fmtK(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`

  return String(Math.round(n))
}

export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}`

  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
}

export function fmtUsd(n: number | undefined): string {
  return n === undefined ? '—' : `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`
}

/** "250k", "1.2m", "300000" → número; undefined se não entender. */
export function parseTokens(text: string): number | undefined {
  const m = /^\s*([\d.,]+)\s*([km]?)\s*$/i.exec(text)
  if (!m) return undefined
  const base = Number((m[1] ?? '').replace(',', '.'))
  if (!Number.isFinite(base)) return undefined
  const unit = (m[2] ?? '').toLowerCase()
  const mult = unit === 'm' ? 1_000_000 : unit === 'k' ? 1000 : 1

  return Math.round(base * mult)
}

export const isActive = (status: string) =>
  status === 'running' || status === 'pending' || status === 'waiting'

// ---------- Snapshot ----------

export const EMPTY: Snapshot = {
  at: 0,
  main: { tokens: 0, window: 0, percent: 0, peakPercent: 0 },
  agents: [],
  history: [],
}

export type MainReading = { tokens: number; window: number; percent: number; costUsd?: number }

/**
 * Junta a leitura nova ao snapshot anterior. Agentes que somem da lista
 * continuam no histórico com o último estado visto.
 */
export function merge(
  prev: Snapshot,
  list: readonly AgentInfo[],
  reading: MainReading,
  meta: SpawnMeta,
  now: number,
): Snapshot {
  const byId = new Map(prev.agents.map(a => [a.id, a]))

  for (const info of list) {
    const old = byId.get(info.id)
    const extra = meta[info.id] ?? {}
    const output = (info.usage ?? []).reduce((n, u) => n + u.output_tokens, 0)
    const ended = !isActive(info.status)
    const rec: AgentRec = {
      id: info.id,
      parentId: info.parentId ?? extra.parentId,
      workflowId: extra.workflowId ?? old?.workflowId,
      description: info.description,
      type: info.type,
      name: info.name,
      role: roleOf(info.type, info.name, info.description),
      status: info.status,
      model: info.model,
      tokens: Math.max(info.tokenCount, 0),
      window: info.contextWindowSize,
      output: Math.max(output, old?.output ?? 0),
      costUsd: info.cost?.usd ?? old?.costUsd,
      startTime: info.startTime,
      endTime: ended ? (old?.endTime ?? now) : undefined,
      samples: info.tokenSamples.slice(-16),
    }
    byId.set(info.id, rec)
  }

  const agents = [...byId.values()]
    .sort((a, b) => a.startTime - b.startTime)
    .slice(-300)

  const main: MainRec = {
    tokens: reading.tokens,
    window: reading.window,
    percent: reading.percent,
    peakPercent: Math.max(prev.main.peakPercent, reading.percent),
    costUsd: reading.costUsd,
  }

  const total = main.tokens + agents.reduce((n, a) => n + a.tokens, 0)
  const last = prev.history[prev.history.length - 1]
  let history: HistoryPoint[] = prev.history
  if (!last || last.main !== main.tokens || last.total !== total || now - last.t > 60_000) {
    history = [...prev.history, { t: now, main: main.tokens, total }].slice(-180)
  }

  return { at: now, main, agents, history }
}

/** Assinatura do que muda na tela, para não redesenhar sem motivo. */
export function signature(s: Snapshot): string {
  return JSON.stringify([s.main, s.agents.map(a => [a.id, a.tokens, a.output, a.status, a.costUsd])])
}

// ---------- Totais ----------

export type Totals = {
  agents: number
  running: number
  windows: number
  generated: number
  over: number
  costUsd?: number
}

export function totals(s: Snapshot, alertAt: number): Totals {
  return {
    agents: s.agents.length,
    running: s.agents.filter(a => isActive(a.status)).length,
    windows: s.main.tokens + s.agents.reduce((n, a) => n + a.tokens, 0),
    generated: s.agents.reduce((n, a) => n + a.output, 0),
    over: s.agents.filter(a => a.tokens > alertAt).length,
    costUsd: s.main.costUsd,
  }
}

export type RoleSum = { role: string; color: string; count: number; tokens: number; output: number; costUsd: number }

export function byRole(s: Snapshot): RoleSum[] {
  const map = new Map<string, RoleSum>()
  for (const a of s.agents) {
    const r = map.get(a.role) ?? { role: a.role, color: roleColor(a.role), count: 0, tokens: 0, output: 0, costUsd: 0 }
    r.count += 1
    r.tokens += a.tokens
    r.output += a.output
    r.costUsd += a.costUsd ?? 0
    map.set(a.role, r)
  }

  return [...map.values()].sort((a, b) => b.tokens - a.tokens)
}

// ---------- Árvore de delegação ----------

export type TreeRow =
  | { kind: 'agent'; depth: number; agent: AgentRec }
  | { kind: 'workflow'; depth: number; id: string; tokens: number; output: number; count: number; startTime: number; endTime?: number; active: boolean }

export function tree(s: Snapshot): TreeRow[] {
  const ids = new Set(s.agents.map(a => a.id))
  const kids = new Map<string, AgentRec[]>()
  const roots: AgentRec[] = []
  for (const a of s.agents) {
    if (a.parentId && ids.has(a.parentId)) {
      kids.set(a.parentId, [...(kids.get(a.parentId) ?? []), a])
    } else {
      roots.push(a)
    }
  }

  const rows: TreeRow[] = []
  const walk = (list: AgentRec[], depth: number) => {
    const seenWf = new Set<string>()
    for (const a of list) {
      if (a.workflowId) {
        if (seenWf.has(a.workflowId)) continue
        seenWf.add(a.workflowId)
        const group = list.filter(b => b.workflowId === a.workflowId)
        const ends = group.map(b => b.endTime)
        rows.push({
          kind: 'workflow',
          depth,
          id: a.workflowId,
          tokens: group.reduce((n, b) => n + b.tokens, 0),
          output: group.reduce((n, b) => n + b.output, 0),
          count: group.length,
          startTime: Math.min(...group.map(b => b.startTime)),
          endTime: ends.every(e => e !== undefined) ? Math.max(...(ends as number[])) : undefined,
          active: group.some(b => isActive(b.status)),
        })
        for (const b of group) {
          rows.push({ kind: 'agent', depth: depth + 1, agent: b })
          walk(kids.get(b.id) ?? [], depth + 2)
        }
      } else {
        rows.push({ kind: 'agent', depth, agent: a })
        walk(kids.get(a.id) ?? [], depth + 1)
      }
    }
  }
  walk(roots, 0)

  return rows
}

// ---------- Texto (terminal) ----------

const SPARK = '▁▂▃▄▅▆▇█'

export function spark(values: readonly number[], width = 16): string {
  const vals = values.slice(-width)
  if (vals.length === 0) return ''
  const max = Math.max(...vals, 1)

  return vals.map(v => SPARK[Math.min(7, Math.floor((v / max) * 7.99))]).join('')
}

export function textBar(value: number, max: number, width: number): string {
  const n = max <= 0 ? 0 : Math.round((Math.min(value, max) / max) * width)

  return '█'.repeat(n) + '░'.repeat(Math.max(0, width - n))
}

// ---------- SVG (desktop, VS Code, celular) ----------

const INK = '#8a8f98'
const GRID = 'rgba(138,143,152,0.22)'
const ZONE = '#5b9b6b'
const ALERT = '#de5246'
const FONT = "font-family='ui-monospace,Menlo,monospace'"

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;')

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Área do contexto do orquestrador ao longo do tempo, com a zona de genialidade. */
export function contextChart(s: Snapshot, zoneAt: number, width: number): string {
  const H = 140
  const padL = 40
  const padB = 18
  const plotW = width - padL - 8
  const plotH = H - padB - 8
  const pts: HistoryPoint[] = s.history.length > 0 ? s.history : [{ t: 0, main: s.main.tokens, total: 0 }]
  const first = pts[0]?.main ?? 0
  const maxY = Math.max(zoneAt * 1.35, ...pts.map(p => p.main)) * 1.05
  const y = (v: number) => 8 + plotH - (v / maxY) * plotH
  const x = (i: number) => padL + (pts.length === 1 ? plotW : (i / (pts.length - 1)) * plotW)

  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.main).toFixed(1)}`).join(' ')
  const area = `${padL},${y(0)} ${pts.length === 1 ? `${padL},${y(first)} ` : ''}${line} ${x(pts.length - 1)},${y(0)}`
  const zy = y(zoneAt)
  const over = s.main.tokens > zoneAt
  const ticks = [0, zoneAt / 2, zoneAt, maxY * 0.95].map(v => `
    <line x1='${padL}' x2='${width - 8}' y1='${y(v)}' y2='${y(v)}' stroke='${GRID}'/>
    <text x='${padL - 4}' y='${y(v) + 3}' text-anchor='end' font-size='9' fill='${INK}' ${FONT}>${fmtK(v)}</text>`)

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${H}' viewBox='0 0 ${width} ${H}'>
  <rect x='${padL}' y='${zy}' width='${plotW}' height='${y(0) - zy}' fill='${ZONE}' fill-opacity='0.12'/>
  <text x='${padL + 6}' y='${zy + 13}' font-size='10' fill='${ZONE}' ${FONT}>zona de genialidade</text>
  ${ticks.join('')}
  <line x1='${padL}' x2='${width - 8}' y1='${zy}' y2='${zy}' stroke='${ZONE}' stroke-dasharray='4 3'/>
  <polygon points='${area}' fill='${over ? ALERT : ZONE}' fill-opacity='0.35'/>
  <polyline points='${line}' fill='none' stroke='${over ? ALERT : ZONE}' stroke-width='2'/>
  <text x='${padL}' y='${H - 4}' font-size='9' fill='${INK}' ${FONT}>tokens do orquestrador · ${pts.length} leituras</text>
</svg>`
}

/** Barras horizontais: tokens por agente, cor pela função, linha no alerta. */
export function agentBars(s: Snapshot, alertAt: number, width: number, limit = 14): string {
  const list = [...s.agents].sort((a, b) => b.tokens - a.tokens).slice(0, limit)
  const row = 18
  const labelW = Math.min(170, Math.round(width * 0.42))
  const valW = 46
  const plotW = Math.max(40, width - labelW - valW - 8)
  const H = Math.max(1, list.length) * row + 22
  const max = Math.max(alertAt * 1.15, ...list.map(a => a.tokens), 1)
  const ax = labelW + (alertAt / max) * plotW

  const bars = list
    .map((a, i) => {
      const y0 = i * row + 4
      const w = Math.max(2, (a.tokens / max) * plotW)
      const label = cut(`${a.role} · ${a.description}`, Math.floor(labelW / 6.2))

      return `
    <text x='${labelW - 6}' y='${y0 + 11}' text-anchor='end' font-size='10' fill='${INK}' ${FONT}>${esc(label)}</text>
    <rect x='${labelW}' y='${y0}' width='${w.toFixed(1)}' height='${row - 6}' rx='3' fill='${roleColor(a.role)}' fill-opacity='${isActive(a.status) ? 1 : 0.7}'><title>${esc(`${a.description}\n${a.type} · ${fmtK(a.tokens)} tokens · ↑${fmtK(a.output)}`)}</title></rect>
    <text x='${labelW + w + 4}' y='${y0 + 11}' font-size='10' fill='${a.tokens > alertAt ? ALERT : INK}' ${FONT}>${fmtK(a.tokens)}</text>`
    })
    .join('')

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${H}' viewBox='0 0 ${width} ${H}'>
  ${bars}
  <line x1='${ax}' x2='${ax}' y1='0' y2='${H - 16}' stroke='${ALERT}' stroke-dasharray='3 3'/>
  <text x='${ax}' y='${H - 4}' text-anchor='middle' font-size='9' fill='${ALERT}' ${FONT}>${fmtK(alertAt)}</text>
</svg>`
}

/** Rosca: participação de cada função nos tokens, com legenda. */
export function roleDonut(roles: RoleSum[], width: number): string {
  const H = Math.max(120, roles.length * 16 + 16)
  const r = 46
  const cx = 60
  const cy = H / 2
  const total = roles.reduce((n, x) => n + x.tokens, 0) || 1
  const C = 2 * Math.PI * r
  let acc = 0
  const arcs = roles
    .map(x => {
      const len = (x.tokens / total) * C
      const arc = `<circle cx='${cx}' cy='${cy}' r='${r}' fill='none' stroke='${x.color}' stroke-width='18'
        stroke-dasharray='${len.toFixed(2)} ${(C - len).toFixed(2)}' stroke-dashoffset='${(-acc).toFixed(2)}'
        transform='rotate(-90 ${cx} ${cy})'><title>${esc(`${x.role}: ${fmtK(x.tokens)}`)}</title></circle>`
      acc += len

      return arc
    })
    .join('')
  const legend = roles
    .map((x, i) => {
      const y0 = cy - (roles.length * 16) / 2 + i * 16 + 10

      return `<rect x='130' y='${y0 - 8}' width='10' height='10' rx='2' fill='${x.color}'/>
      <text x='146' y='${y0}' font-size='10' fill='${INK}' ${FONT}>${esc(cut(x.role, 14))} · ${x.count} · ${fmtK(x.tokens)} (${Math.round((x.tokens / total) * 100)}%)</text>`
    })
    .join('')

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${H}' viewBox='0 0 ${width} ${H}'>
  <circle cx='${cx}' cy='${cy}' r='${r}' fill='none' stroke='${GRID}' stroke-width='18'/>
  ${arcs}
  <text x='${cx}' y='${cy + 4}' text-anchor='middle' font-size='12' font-weight='bold' fill='${INK}' ${FONT}>${fmtK(total)}</text>
  ${legend}
</svg>`
}

/** Linhas finas: a evolução de tokens de cada agente ativo (últimas 16 leituras). */
export function sparkGrid(s: Snapshot, width: number, limit = 8): string {
  const list = s.agents.filter(a => a.samples.length > 1).sort((a, b) => b.startTime - a.startTime).slice(0, limit)
  const row = 22
  const H = Math.max(1, list.length) * row + 4
  const labelW = Math.min(150, Math.round(width * 0.4))
  const plotW = width - labelW - 56
  const lines = list
    .map((a, i) => {
      const y0 = i * row + 2
      const max = Math.max(...a.samples, 1)
      const pts = a.samples
        .map((v, j) => `${(labelW + (j / (a.samples.length - 1)) * plotW).toFixed(1)},${(y0 + row - 4 - (v / max) * (row - 8)).toFixed(1)}`)
        .join(' ')

      return `<text x='${labelW - 6}' y='${y0 + 13}' text-anchor='end' font-size='10' fill='${INK}' ${FONT}>${esc(cut(a.description, Math.floor(labelW / 6.2)))}</text>
      <polyline points='${pts}' fill='none' stroke='${roleColor(a.role)}' stroke-width='1.6'/>
      <text x='${labelW + plotW + 6}' y='${y0 + 13}' font-size='10' fill='${INK}' ${FONT}>${fmtK(a.tokens)}</text>`
    })
    .join('')

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${H}' viewBox='0 0 ${width} ${H}'>${lines}</svg>`
}
