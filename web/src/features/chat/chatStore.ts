import { useMemo, useSyncExternalStore } from 'react'
import { QUIET, doc, newId, transact } from '../../shared/sync'
import { getMe, type Person } from '../../shared/me'
import { addItem, dropPoint, FILLS } from '../plan/store'

/**
 * 채팅. 캔버스마다 따로 저장한다(메시지에 캔버스 ID가 붙는다).
 * `v2.chat`: [{ id, canvas, author, text, image?, at }]  — 캔버스당 최근 500개만 남긴다.
 */

export interface ChatMessage {
  id: string
  canvas: string
  author: Person
  text: string
  /** 서버에 올린 사진의 file_id */
  image?: string
  at: number
}

const KEEP = 500
const chat = doc.getArray<ChatMessage>('v2.chat')

let list: ChatMessage[] = chat.toArray()
const listeners = new Set<() => void>()
chat.observe(() => {
  list = chat.toArray()
  listeners.forEach((l) => l())
})
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** 모든 캔버스의 채팅. 기능 명세를 만들 때 읽는다. */
export const allMessages = (): ChatMessage[] => list

export function useChat(canvas: string): ChatMessage[] {
  const all = useSyncExternalStore(subscribe, () => list)
  return useMemo(() => all.filter((m) => m.canvas === canvas), [all, canvas])
}

export function sendMessage(canvas: string, text: string, image?: string): void {
  const trimmed = text.trim().slice(0, 2000)
  if (!trimmed && !image) return
  transact(() => {
    chat.push([{ id: newId(), canvas, author: getMe(), text: trimmed, image, at: Date.now() }])
    // 오래된 것부터 지운다.
    const mine: number[] = []
    chat.forEach((m, index) => {
      if (m.canvas === canvas) mine.push(index)
    })
    const extra = mine.slice(0, Math.max(0, mine.length - KEEP))
    for (let i = extra.length - 1; i >= 0; i--) chat.delete(extra[i], 1)
  }, QUIET)
}

/** 캔버스를 지울 때 그 캔버스의 채팅도 지운다. 이미 열린 transact 안에서 부른다. */
export function deleteChatOf(canvas: string): void {
  for (let i = chat.length - 1; i >= 0; i--) {
    if (chat.get(i).canvas === canvas) chat.delete(i, 1)
  }
}

/** 채팅 메시지를 캔버스에 올린다. 글은 코멘트로, 사진은 사진 항목으로. 쓴 사람과 시간이 그대로 붙는다. */
export function promote(message: ChatMessage): void {
  const point = dropPoint(message.canvas)
  if (message.image) {
    addItem({ canvas: message.canvas, type: 'image', ...point, w: 280, h: 200, image: message.image })
  }
  if (message.text) {
    addItem({
      canvas: message.canvas,
      type: 'comment',
      x: point.x + (message.image ? 300 : 0),
      y: point.y,
      w: 260,
      h: 0,
      color: FILLS[0],
      text: message.text,
      author: message.author,
      at: message.at,
      replies: [],
    })
  }
}

// ---------- 안 읽은 수 ----------
// 캔버스마다 마지막으로 읽은 시각을 이 브라우저에 기억한다.
const READ_KEY = 'studio-bridge.chatRead'
function readMarks(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(READ_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}
let marks = readMarks()
const markListeners = new Set<() => void>()

export function markRead(canvas: string, at: number): void {
  if ((marks[canvas] ?? 0) >= at) return
  marks = { ...marks, [canvas]: at }
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(marks))
  } catch {
    // 기억하지 못해도 이번 화면에서는 반영된다.
  }
  markListeners.forEach((l) => l())
}

export function useUnread(canvas: string, messages: ChatMessage[], myName: string): number {
  const current = useSyncExternalStore(
    (l) => {
      markListeners.add(l)
      return () => {
        markListeners.delete(l)
      }
    },
    () => marks,
  )
  const since = current[canvas] ?? 0
  return messages.filter((m) => m.at > since && m.author.name !== myName).length
}
