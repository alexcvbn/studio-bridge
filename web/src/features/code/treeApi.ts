import { apiFetch } from '../../shared/connection'

const BASE = '/api/projects/studio-bridge/tree'

/** [부모 번호, 이름, 클래스] 또는 스크립트면 [부모 번호, 이름, 클래스, 줄 수, 지문]. 최상위의 부모는 -1. */
export type TreeNode = [number, string, string] | [number, string, string, number, string]

export type TreeSyncMeta = {
  sync_id: string
  received_at: string
  place_name: string
  place_id: number
  node_count: number
  script_count: number
  truncated: boolean
}

export type StudioTreeData = {
  sync: TreeSyncMeta | null // 한 번도 동기화한 적이 없으면 null
  nodes: TreeNode[]
}

async function getJson<T>(url: string): Promise<T> {
  const res = await apiFetch(url)
  if (!res.ok) throw new Error(`요청 실패 (${res.status})`)
  return res.json()
}

export function fetchTree(): Promise<StudioTreeData> {
  return getJson(BASE)
}

/** 가장 최근 동기화의 ID만 가볍게 확인한다. 트리 본문은 싣지 않는다. */
export async function fetchLatestSyncId(): Promise<string | null> {
  const data = await getJson<{ syncs: TreeSyncMeta[] }>(`${BASE}/syncs`)
  return data.syncs[0]?.sync_id ?? null
}

// ---------- AI 묶기 제안 ----------
// 스크립트 내용은 서버가 AI에게 넘긴다. 트리를 받을 때는 원문이 오지 않고,
// 사람이 스크립트 하나를 눌렀을 때만 그 하나의 원문을 따로 받는다(fetchSource).

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export interface ExistingGroup {
  name: string
  summary: string
  node_ids: number[]
}

export interface Estimate {
  sync_id: string
  input_tokens: number
  estimated_usd: number
  scripts_read: number
  scripts_total: number
}

export interface Suggestion {
  sync_id: string
  groups: { name: string; summary: string; node_ids: number[] }[]
  model: string
  usage: { input_tokens: number; output_tokens: number }
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await apiFetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError('network', '서버에 연결하지 못했습니다.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(data?.detail?.code ?? 'error', data?.detail?.message ?? `요청에 실패했습니다. (${res.status})`)
  }
  return data as T
}

export async function aiConfigured(): Promise<boolean> {
  const data = await getJson<{ configured: boolean }>(`${BASE}/groups/status`)
  return data.configured === true
}

export function aiEstimate(sync_id: string, existing: ExistingGroup[]): Promise<Estimate> {
  return postJson('/groups/estimate', { sync_id, existing })
}

export function aiSuggest(sync_id: string, existing: ExistingGroup[]): Promise<Suggestion> {
  return postJson('/groups/suggest', { sync_id, existing })
}

// ---------- 스크립트 원문 (읽기 전용) ----------

export interface ScriptSource {
  sync_id: string
  node: number
  name: string
  class_name: string
  lines: number
  source: string | null // 너무 커서 플러그인이 원문을 안 보냈으면 null
}

/** 스크립트 하나의 원문. 들고 있는 트리가 옛것이면 ApiError('tree_stale')가 난다. */
export async function fetchSource(sync_id: string, node: number): Promise<ScriptSource> {
  let res: Response
  try {
    res = await apiFetch(`${BASE}/source/${node}?sync_id=${encodeURIComponent(sync_id)}`)
  } catch {
    throw new ApiError('network', '서버에 연결하지 못했습니다.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(data?.detail?.code ?? 'error', data?.detail?.message ?? `원문을 불러오지 못했습니다. (${res.status})`)
  }
  return data as ScriptSource
}
