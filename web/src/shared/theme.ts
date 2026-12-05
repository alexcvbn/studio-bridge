import { useSyncExternalStore } from 'react'

/** 화면 테마. 어두운 쪽이 기본이고, 고른 값은 이 브라우저에만 기억한다. */
export type Theme = 'dark' | 'light'

const KEY = 'studio-bridge.theme'
const listeners = new Set<() => void>()

function read(): Theme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

let theme: Theme = read()
document.documentElement.dataset.theme = theme

export function setTheme(next: Theme): void {
  theme = next
  document.documentElement.dataset.theme = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // 기억하지 못해도 이번 화면에서는 바뀐다.
  }
  listeners.forEach((fn) => fn())
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => theme,
  )
}
