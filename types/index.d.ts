export type AgentRec = {
  id: string
  parentId?: string
  workflowId?: string
  description: string
  type: string
  name?: string
  role: string
  status: string
  model?: string
  tokens: number
  window?: number
  output: number
  costUsd?: number
  startTime: number
  endTime?: number
  samples: number[]
}

export type MainRec = {
  tokens: number
  window: number
  percent: number
  peakPercent: number
  costUsd?: number
}

export type HistoryPoint = { t: number; main: number; total: number }

export type Snapshot = {
  at: number
  main: MainRec
  agents: AgentRec[]
  history: HistoryPoint[]
}

export type Tab = 'arvore' | 'graficos' | 'papeis'

export type View = {
  tab: Tab
  /** Agentes acima disto contam em "passaram de". */
  alertAt: number
  /** Limite da "zona de genialidade" da janela de contexto. */
  zoneAt: number
}

/** Dados que só o agent.spawn conhece, por agentId. */
export type SpawnMeta = Record<string, { workflowId?: string; parentId?: string }>

declare module 'claude-code' {
  interface PluginState {
    'agentes-tracker': {
      snap: Shaped<Snapshot>
      view: Shaped<View>
      meta: Shaped<SpawnMeta>
    }
  }
}
