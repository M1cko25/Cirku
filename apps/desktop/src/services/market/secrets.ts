import type { ProjectDocument } from '@cirku/project-format'

/**
 * Finds real passwords and keys before a project is shared (Phase 11, 11.3). The website runs the
 * same rules for reviewers (Cirku-web, lib/market/checks.ts): change both together.
 */
const NAME = /(pass(?:word|phrase)?|pwd|psk|secret|token|api[_-]?key|auth[_-]?key|private[_-]?key)/i
/** `password = "x"`, `#define WIFI_PASS "x"`, `"token": "x"`. */
const ASSIGN =
  /([A-Za-z_][\w-]*)["'\]]*\s*(?:\[\s*\d*\s*\])?\s*(?:[:=]|\s)\s*(?:F\(|String\()?["']([^"'\n]*)["']/g
const WIFI_BEGIN =
  /WiFi(?:Multi)?\.(?:begin|addAP)\s*\(\s*["'][^"'\n]*["']\s*,\s*["']([^"'\n]*)["']/g
const KNOWN_KEYS =
  /\b(?:sk-[A-Za-z0-9_-]{20,}|sb_secret_\w+|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)?/g
const PLACEHOLDER =
  /^(|x+|\*+|\.+|<.*>|\[.*\]|your.*|my[-_ ]?(password|pass|token|key|secret).*|password|pass|secret|token|changeme|change[-_ ]?me|example.*|none|null|\{\{.*\}\})$/i

/** What a found value is replaced with. The same word everywhere, so a simulated router and the
 *  code that joins it still match. */
export const BLANK = 'secret'

export interface SecretFinding {
  value: string
  /** `main.py, line 12` or `Wi-Fi router, password`. */
  where: string
  /** The line of code, for "Show line". */
  line: string
  wifi: boolean
}

export function secretsInCode(code: string): { value: string; line: number }[] {
  const found: { value: string; line: number }[] = []
  const add = (value: string, index: number) => {
    if (PLACEHOLDER.test(value.trim())) return
    const line = code.slice(0, index).split('\n').length
    if (!found.some((f) => f.line === line && f.value === value)) found.push({ value, line })
  }
  for (const m of code.matchAll(ASSIGN)) if (NAME.test(m[1]!)) add(m[2]!, m.index + m[0].length)
  for (const m of code.matchAll(WIFI_BEGIN)) add(m[1]!, m.index + m[0].length)
  for (const m of code.matchAll(KNOWN_KEYS)) add(m[0], m.index)
  return found.sort((a, b) => a.line - b.line)
}

export function findSecrets(doc: ProjectDocument): SecretFinding[] {
  const inCode = doc.files.flatMap((f) =>
    secretsInCode(f.content).map(({ value, line }) => ({
      value,
      where: `${f.path.split('/').pop()}, line ${line}`,
      line: (f.content.split('\n')[line - 1] ?? '').trim(),
    })),
  )
  const inParts = doc.parts.flatMap((p) =>
    Object.entries(p.properties).flatMap(([key, value]) =>
      typeof value === 'string' && NAME.test(key) && !PLACEHOLDER.test(value.trim())
        ? [{ value, where: `${p.name}, ${key}`, line: '' }]
        : [],
    ),
  )
  return [...inCode, ...inParts].map((f) => ({
    ...f,
    wifi: /wi-?fi|ssid|router|WL_/i.test(`${f.line} ${f.where}`),
  }))
}

/** A copy without these values. The project that is open keeps them. */
export function blankSecrets(doc: ProjectDocument, values: readonly string[]): ProjectDocument {
  if (values.length === 0) return doc
  // Longest first, so a value inside another one does not leave a rest behind.
  const list = [...values].sort((a, b) => b.length - a.length)
  return {
    ...doc,
    files: doc.files.map((f) => ({
      ...f,
      // Only whole quoted values, or keys that are recognisable by themselves.
      content: list.reduce(
        (text, v) =>
          [`"${v}"`, `'${v}'`]
            .reduce((t, q) => t.replaceAll(q, `${q[0]}${BLANK}${q[0]}`), text)
            .replace(KNOWN_KEYS, (key) => (key === v ? BLANK : key)),
        f.content,
      ),
    })),
    parts: doc.parts.map((p) => ({
      ...p,
      properties: Object.fromEntries(
        Object.entries(p.properties).map(([k, v]) => [
          k,
          typeof v === 'string' && list.includes(v) ? BLANK : v,
        ]),
      ),
    })),
  }
}
