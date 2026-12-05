import { useSyncExternalStore } from 'react'
import { awareness } from './sync'

/** 내 이름과 색, 그리고 지금 같이 보고 있는 사람들. 이름은 이 브라우저에만 저장한다. */

export interface Person {
  name: string
  color: string
}

export interface Peer {
  clientId: number
  user: Person
  tab?: 'plan' | 'code'
  canvas?: string
  cursor?: { x: number; y: number } | null
}

const STORAGE = 'studio-bridge.me'
const COLORS = ['#d9482b', '#2e7d5b', '#2f6fb7', '#7a4fc0', '#b7791f', '#c2417a', '#0f8a8a']

function load(): Person {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') as Partial<Person> | null
    if (saved && typeof saved.name === 'string' && typeof saved.color === 'string') {
      return { name: saved.name, color: saved.color }
    }
  } catch {
    // 저장된 값을 읽지 못하면 새로 만든다.
  }
  return { name: '', color: COLORS[Math.floor(Math.random() * COLORS.length)] }
}

let me: Person = load()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

awareness.setLocalStateField('user', me)

export function getMe(): Person {
  return { name: me.name || '이름 없음', color: me.color }
}

export function setMyName(name: string): void {
  me = { ...me, name: name.trim().slice(0, 20) }
  try {
    localStorage.setItem(STORAGE, JSON.stringify(me))
  } catch {
    // 저장하지 못해도 이번 화면에서는 쓴다.
  }
  awareness.setLocalStateField('user', me)
  listeners.forEach((l) => l())
}

export const useMe = (): Person => useSyncExternalStore(subscribe, () => me)

/** 지금 어디를 보고 있는지 다른 사람에게 알린다. */
export function setWhere(tab: 'plan' | 'code', canvas: string | null): void {
  awareness.setLocalStateField('tab', tab)
  awareness.setLocalStateField('canvas', canvas)
}

let cursorTimer: ReturnType<typeof setTimeout> | undefined
let cursorNext: { x: number; y: number } | null = null
export function setCursor(point: { x: number; y: number } | null): void {
  cursorNext = point
  if (cursorTimer) return
  cursorTimer = setTimeout(() => {
    cursorTimer = undefined
    awareness.setLocalStateField('cursor', cursorNext)
  }, 50)
}

// ---------- 같이 보고 있는 사람들 ----------
let peers: Peer[] = []
const peerListeners = new Set<() => void>()
function readPeers() {
  const next: Peer[] = []
  awareness.getStates().forEach((state, clientId) => {
    if (clientId === awareness.clientID) return
    const user = state.user as Person | undefined
    if (!user || typeof user.color !== 'string') return
    next.push({
      clientId,
      user: { name: user.name || '이름 없음', color: user.color },
      tab: state.tab,
      canvas: state.canvas ?? undefined,
      cursor: state.cursor ?? null,
    })
  })
  peers = next
  peerListeners.forEach((l) => l())
}
awareness.on('change', readPeers)

export const usePeers = (): Peer[] =>
  useSyncExternalStore(
    (l) => {
      peerListeners.add(l)
      return () => {
        peerListeners.delete(l)
      }
    },
    () => peers,
  )

export function initials(name: string): string {
  const trimmed = name.trim()
  return trimmed ? [...trimmed].slice(0, 2).join('') : '?'
}

export function timeText(at: number): string {
  const d = new Date(at)
  const now = new Date()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return d.toDateString() === now.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}
