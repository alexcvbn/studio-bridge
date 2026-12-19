/**
 * 단축키 안내 글자. 누르는 키는 어디서나 Ctrl 또는 ⌘(metaKey)를 같이 받지만,
 * 안내는 그 컴퓨터에 맞게 보여 준다. Mac은 ⌘, Windows·Linux는 Ctrl.
 */
const platform =
  (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || navigator.userAgent

export const IS_MAC = /mac|iphone|ipad/i.test(platform)

/** shortcut('J') → Mac "⌘J", 그 밖 "Ctrl+J". shortcut('Shift+Z') → "⇧⌘Z" / "Ctrl+Shift+Z" */
export function shortcut(keys: string): string {
  if (!IS_MAC) return `Ctrl+${keys}`
  return keys.replace(/^Shift\+/, '⇧').replace(/^(⇧?)(.*)$/, '$1⌘$2')
}
