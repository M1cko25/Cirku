export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  /** A part id or name in backticks: a link that selects and frames the part. */
  | { kind: 'part'; text: string; partId: string }

export type Block =
  { kind: 'prose'; parts: Inline[] } | { kind: 'code'; language: string; text: string }

function inline(text: string, findPart: (name: string) => string | null): Inline[] {
  const out: Inline[] = []
  const re = /`([^`\n]+)`/g
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ kind: 'text', text: text.slice(last, m.index) })
    const name = m[1] ?? ''
    const partId = findPart(name)
    out.push(partId ? { kind: 'part', text: name, partId } : { kind: 'code', text: name })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  return out
}

/** Splits a reply into prose and fenced code blocks. An unfinished fence (still streaming) is code. */
export function parseMessage(text: string, findPart: (name: string) => string | null): Block[] {
  const blocks: Block[] = []
  const re = /```([\w+-]*)\n?([\s\S]*?)(```|$)/g
  let last = 0
  for (let m = re.exec(text); m && m[0] !== ''; m = re.exec(text)) {
    if (m.index > last)
      blocks.push({ kind: 'prose', parts: inline(text.slice(last, m.index), findPart) })
    blocks.push({ kind: 'code', language: m[1] ?? '', text: (m[2] ?? '').replace(/\n$/, '') })
    last = m.index + m[0].length
  }
  if (last < text.length) blocks.push({ kind: 'prose', parts: inline(text.slice(last), findPart) })
  return blocks
}
