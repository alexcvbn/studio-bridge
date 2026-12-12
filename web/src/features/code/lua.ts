// Luau 원문을 색칠하려고 아주 단순하게 나눈다. 실행하거나 문법을 검사하는 용도가 아니다.
// 결과는 [종류, 글자] 묶음이고, 화면은 이걸 줄 단위로 잘라 span으로 그린다. (HTML로 끼워 넣지 않는다)

export type TokenKind = 'plain' | 'keyword' | 'builtin' | 'string' | 'comment' | 'number' | 'func'
export type Token = [TokenKind, string]

const KEYWORDS = new Set([
  'and', 'break', 'continue', 'do', 'else', 'elseif', 'end', 'export', 'false', 'for', 'function', 'if', 'in',
  'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'type', 'until', 'while',
])

// Roblox에서 자주 보는 전역 이름
const BUILTINS = new Set([
  'game', 'workspace', 'script', 'self', 'Instance', 'Vector3', 'Vector2', 'CFrame', 'Color3', 'UDim2', 'UDim',
  'Enum', 'task', 'math', 'string', 'table', 'os', 'print', 'warn', 'error', 'require', 'pairs', 'ipairs',
  'typeof', 'tostring', 'tonumber', 'pcall', 'wait', 'tick', 'TweenInfo', 'Ray', 'RaycastParams', 'BrickColor',
])

// 긴 괄호 [[ ]], [=[ ]=] 가 어디서 끝나는지 찾는다. 못 찾으면 끝까지.
function longEnd(text: string, start: number): number {
  const open = /^\[(=*)\[/.exec(text.slice(start, start + 64))
  if (!open) return -1
  const close = `]${open[1]}]`
  const at = text.indexOf(close, start + open[0].length)
  return at < 0 ? text.length : at + close.length
}

export function tokenize(text: string): Token[] {
  const out: Token[] = []
  let plain = ''
  const push = (kind: TokenKind, value: string) => {
    if (plain) {
      out.push(['plain', plain])
      plain = ''
    }
    out.push([kind, value])
  }

  let i = 0
  while (i < text.length) {
    const ch = text[i]

    // 주석: --[[ ... ]] 또는 줄 끝까지
    if (ch === '-' && text[i + 1] === '-') {
      const end = text[i + 2] === '[' ? longEnd(text, i + 2) : -1
      const stop = end > 0 ? end : text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i)
      push('comment', text.slice(i, stop))
      i = stop
      continue
    }

    // 긴 문자열 [[ ... ]]
    if (ch === '[' && (text[i + 1] === '[' || text[i + 1] === '=')) {
      const end = longEnd(text, i)
      if (end > 0) {
        push('string', text.slice(i, end))
        i = end
        continue
      }
    }

    // 따옴표 문자열 "..." '...' `...` (줄이 바뀌면 끝난 것으로 본다)
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1
      while (j < text.length && text[j] !== ch && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1
      const stop = Math.min(j + 1, text.length)
      push('string', text.slice(i, stop))
      i = stop
      continue
    }

    // 숫자: 10, 0.5, 0xFF, 1e3, 1_000
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(text[i + 1] ?? ''))) {
      const m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|[0-9_]*\.?[0-9_]+([eE][+-]?[0-9]+)?)/.exec(text.slice(i, i + 64))
      if (m && m[0]) {
        push('number', m[0])
        i += m[0].length
        continue
      }
    }

    // 이름
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i, i + 200))!
      const word = m[0]
      const after = text.slice(i + word.length).match(/^\s*\(/)
      if (KEYWORDS.has(word)) push('keyword', word)
      else if (BUILTINS.has(word)) push('builtin', word)
      else if (after) push('func', word)
      else plain += word
      i += word.length
      continue
    }

    plain += ch
    i++
  }
  if (plain) out.push(['plain', plain])
  return out
}

/** 토큰을 줄 단위로 자른다. 여러 줄에 걸친 주석·문자열도 줄마다 나뉜다. */
export function toLines(tokens: Token[]): Token[][] {
  const lines: Token[][] = [[]]
  for (const [kind, value] of tokens) {
    const parts = value.split('\n')
    parts.forEach((part, n) => {
      if (n > 0) lines.push([])
      if (part) lines[lines.length - 1].push([kind, part])
    })
  }
  return lines
}
