import { apiFetch } from '../../shared/connection'

const BASE = '/api/projects/studio-bridge/spec'

// 기획방을 글로 푼 것(plan)은 서버가 AI에게 넘긴다. 서버는 명세를 저장하지 않는다.

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export interface ExistingFeature {
  id: string
  title: string
  summary: string
  rules: string[]
  decided: string[]
  open: string[]
  edited: boolean
}

export interface SpecRequest {
  plan: string
  overview: string
  existing: ExistingFeature[]
}

export interface SpecEstimate {
  input_tokens: number
  estimated_usd: number
}

export interface SuggestedFeature {
  /** 이미 있는 기능이면 그 ID, 새 기능이면 빈 문자열 */
  id: string
  title: string
  summary: string
  rules: string[]
  decided: string[]
  open: string[]
  /** 근거가 된 항목 번호 (planText의 `c1-7`) */
  sources: string[]
}

export interface SpecSuggestion {
  overview: string
  features: SuggestedFeature[]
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

/** 서버에 AI 키가 있는지 */
export async function aiConfigured(): Promise<boolean> {
  const res = await apiFetch(`${BASE}/status`)
  if (!res.ok) throw new ApiError('error', `요청에 실패했습니다. (${res.status})`)
  return (await res.json()).configured === true
}

export const specEstimate = (request: SpecRequest): Promise<SpecEstimate> => postJson('/estimate', request)
export const specSuggest = (request: SpecRequest): Promise<SpecSuggestion> => postJson('/suggest', request)
