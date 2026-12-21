/** Tiny read-only syntax colouring for the Code tab (Arduino C++ and Python); tested in highlight.test.ts. */

export type TokenKind = 'comment' | 'string' | 'number' | 'keyword' | 'preproc' | 'plain'
export interface Token {
  kind: TokenKind
  text: string
}

const CPP_KEYWORDS = new Set(
  'if else for while do switch case break continue return void int long short unsigned signed char float double bool boolean byte word const static volatile struct class enum true false HIGH LOW INPUT OUTPUT INPUT_PULLUP setup loop sizeof new delete namespace using typedef'.split(
    ' ',
  ),
)
const PY_KEYWORDS = new Set(
  'and as assert break class continue def del elif else except finally for from global if import in is lambda None not or pass raise return True False try while with yield'.split(
    ' ',
  ),
)

/** Split one line into coloured tokens. Multi-line comments are handled by `highlightLines`. */
function tokenizeLine(line: string, python: boolean, inBlock: boolean): [Token[], boolean] {
  const tokens: Token[] = []
  const keywords = python ? PY_KEYWORDS : CPP_KEYWORDS
  let i = 0
  const push = (kind: TokenKind, text: string) => {
    if (!text) return
    const last = tokens[tokens.length - 1]
    if (last && last.kind === kind) last.text += text
    else tokens.push({ kind, text })
  }
  if (inBlock) {
    const end = line.indexOf('*/')
    if (end < 0) return [[{ kind: 'comment', text: line }], true]
    push('comment', line.slice(0, end + 2))
    i = end + 2
    inBlock = false
  }
  if (!python && /^\s*#/.test(line.slice(i)) && i === 0) {
    return [[{ kind: 'preproc', text: line }], false]
  }
  while (i < line.length) {
    const ch = line[i]!
    const rest = line.slice(i)
    if (python ? ch === '#' : rest.startsWith('//')) {
      push('comment', rest)
      break
    }
    if (!python && rest.startsWith('/*')) {
      const end = line.indexOf('*/', i + 2)
      if (end < 0) {
        push('comment', rest)
        inBlock = true
        break
      }
      push('comment', line.slice(i, end + 2))
      i = end + 2
      continue
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < line.length && line[j] !== ch) j += line[j] === '\\' ? 2 : 1
      push('string', line.slice(i, Math.min(j + 1, line.length)))
      i = j + 1
      continue
    }
    const num = /^(0x[0-9a-fA-F]+|\d+\.?\d*)/.exec(rest)
    if (num && !/[A-Za-z_]/.test(line[i - 1] ?? '')) {
      push('number', num[0])
      i += num[0].length
      continue
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest)
    if (word) {
      push(keywords.has(word[0]) ? 'keyword' : 'plain', word[0])
      i += word[0].length
      continue
    }
    push('plain', ch)
    i += 1
  }
  return [tokens, inBlock]
}

export function highlightLines(source: string, language: 'arduino' | 'micropython' | 'python') {
  const python = language !== 'arduino'
  let inBlock = false
  return source.split(/\r?\n/).map((line) => {
    const [tokens, next] = tokenizeLine(line, python, inBlock)
    inBlock = next
    return tokens
  })
}
