import type { ApiBlock, ApiMessage } from '@/types/assistant'

/** Datasheets dropped on the assistant input (step 6.8): a PDF is read by the model as a document. */
export const MAX_DATASHEET_BYTES = 10 * 1024 * 1024

export function datasheetBlock(name: string, base64: string): ApiBlock {
  return {
    type: 'document',
    source: { type: 'base64', media_type: 'application/pdf', data: base64 },
    title: name,
  }
}

/**
 * Replace document blocks in older messages with a short note, so a big PDF is sent once (the turn
 * it came with) and not again on every later request. The draft the model made from it stays.
 */
export function stripDocuments(messages: ApiMessage[]): ApiMessage[] {
  return messages.map((m) => {
    if (typeof m.content === 'string' || !m.content.some((b) => b.type === 'document')) return m
    return {
      ...m,
      content: m.content.map((b) =>
        b.type === 'document'
          ? {
              type: 'text',
              text: `[The user attached the datasheet "${String(b.title ?? 'datasheet.pdf')}"; it is no longer included.]`,
            }
          : b,
      ),
    }
  })
}

export type DroppedDatasheet =
  | { kind: 'pdf'; name: string; base64: string }
  | { kind: 'link'; url: string }
  | { kind: 'error'; message: string }

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** What was dropped on the input: a PDF file (read as a datasheet), a link, or something we can't use. */
export async function readDroppedDatasheet(data: {
  files?: ArrayLike<File>
  getData?: (type: string) => string
}): Promise<DroppedDatasheet> {
  const file = data.files?.[0]
  if (file) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (!isPdf)
      return { kind: 'error', message: 'Only PDF datasheets can be read. Paste the text instead.' }
    if (file.size > MAX_DATASHEET_BYTES) {
      return {
        kind: 'error',
        message: 'That PDF is bigger than 10 MB. Paste the pin table as text instead.',
      }
    }
    return {
      kind: 'pdf',
      name: file.name,
      base64: toBase64(new Uint8Array(await file.arrayBuffer())),
    }
  }
  const url = (data.getData?.('text/uri-list') || data.getData?.('text/plain') || '').trim()
  if (/^https?:\/\/\S+$/.test(url)) return { kind: 'link', url }
  return { kind: 'error', message: 'Drop a PDF datasheet here.' }
}
