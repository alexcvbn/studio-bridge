import { useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { syncParams, syncUrl } from './connection'
import { probeAccess, type AccessState } from './syncAccess'

/**
 * 실시간 동기화 연결. 앱 전체에서 문서 하나, 연결 하나만 쓴다.
 * 기획방(캔버스·항목)·채팅·코드 묶음이 모두 이 문서 안에 `v2.` 이름으로 들어 있다.
 * 옛 보드가 쓰던 이름(cards, memo, connections …)은 읽지도 쓰지도 않는다.
 */

export type SyncStatus = 'connecting' | 'connected' | 'disconnected'

const ROOM = 'studio-bridge/main'

/** 내가 한 변경. 되돌리기(Ctrl+Z)가 이것만 따라간다. */
export const LOCAL = 'local'
/** 내가 했지만 되돌리기에 넣지 않는 변경(캔버스 삭제, 자동으로 따라가기 등). */
export const QUIET = 'local-quiet'

export const doc = new Y.Doc()
const provider = new WebsocketProvider(syncUrl(), ROOM, doc, { params: syncParams() })
export const awareness = provider.awareness

export function transact(fn: () => void, origin: string = LOCAL): void {
  doc.transact(fn, origin)
}

// ---------- 연결 상태 ----------
// 브라우저는 WebSocket이 거절돼도 이유를 알 수 없다. 연결되지 않은 채 시간이 지나면 /access로 이유를 묻는다.
const PROBE_DELAY_MS = 2000
const PROBE_RETRY_MS = 5000

let status: SyncStatus = 'connecting'
let access: AccessState = { phase: 'unknown' }
let synced = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

let probing = false
let probeTimer: ReturnType<typeof setTimeout> | undefined
async function probe() {
  probeTimer = undefined
  probing = true
  const result = await probeAccess(ROOM)
  probing = false
  if (status === 'connected') {
    access = { phase: 'ok' }
  } else {
    access = result
    probeTimer = setTimeout(probe, PROBE_RETRY_MS)
  }
  emit()
}
function scheduleProbe() {
  if (!probeTimer && !probing) probeTimer = setTimeout(probe, PROBE_DELAY_MS)
}

provider.on('status', ({ status: next }: { status: SyncStatus }) => {
  status = next
  if (next === 'connected') {
    clearTimeout(probeTimer)
    probeTimer = undefined
    access = { phase: 'ok' }
  } else {
    scheduleProbe()
  }
  emit()
})
provider.on('sync', (isSynced: boolean) => {
  if (isSynced && !synced) {
    synced = true
    emit()
  }
})
scheduleProbe()

export const useSyncStatus = (): SyncStatus => useSyncExternalStore(subscribe, () => status)
export const useSyncAccess = (): AccessState => useSyncExternalStore(subscribe, () => access)
/** 서버의 문서를 한 번이라도 다 받았는지. 받기 전에는 "비어 있음"으로 단정하지 않는다. */
export const useSynced = (): boolean => useSyncExternalStore(subscribe, () => synced)
export const isSynced = (): boolean => synced
/** 서버의 문서를 다 받은 뒤 한 번 실행한다. */
export function whenSynced(fn: () => void): void {
  if (synced) return fn()
  const off = subscribe(() => {
    if (!synced) return
    off()
    fn()
  })
}

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 16)
}

/**
 * 잦은 변경을 모았다가 정해진 간격으로 한 번에 보낸다.
 * 끌기·크기 조절은 30ms, 글자 입력은 300ms 간격으로 쓴다. 바뀐 칸만 간다.
 */
export function makeQueue<T>(ms: number, apply: (pending: Map<string, Partial<T>>) => void) {
  const pending = new Map<string, Partial<T>>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    if (pending.size === 0) return
    const batch = new Map(pending)
    pending.clear()
    apply(batch)
  }
  const patch = (id: string, fields: Partial<T>) => {
    pending.set(id, { ...pending.get(id), ...fields })
    if (!timer) timer = setTimeout(flush, ms)
  }
  return { patch, flush }
}
