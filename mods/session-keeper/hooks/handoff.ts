// Handoff to a new session: the texts and the progress file.
// Pure functions, no `$`; sending, clearing and drawing are in register.tsx.
import type { CacheMeter, HandoffKind } from '../types'
import { pick, writeIn, type Lang } from './config'
import { TTL_MS } from './meter'

// Shared with project-memory, which writes the file after each distill: session-keeper overwrites
// it with a handoff summary.
export const PROGRESS_FILE = '.claude/progress.md'
export const DEFAULT_THRESHOLD = 150_000

export type HandoffConfig = { isAwayOn: boolean }

export function handoffConfig(options: Record<string, unknown>): HandoffConfig {
  return { isAwayOn: options.away_handoff === true }
}

// The same threshold as the status line's ctx colour.
export function thresholdOf(env: string | undefined): number {
  const n = Number(env)

  return Number.isFinite(n) && n > 0 ? n : DEFAULT_THRESHOLD
}

// Sections ordered by what a successor most often gets wrong: taking unverified work for done,
// retrying what failed, missing what still runs, forgetting the person's limits.
// The prompt is English; the language the summary is written in follows the `language` setting.
export function handoffPrompt(lang: Lang = 'en'): string {
  return [
    'Write a handoff for the new conversation that takes over this work. Start the first line with "HANDOFF:" and a one-sentence goal; keep the whole under 1800 words (1800 characters in Chinese).',
    'In order:',
    '1. Goal',
    '2. Verified: checks actually run with their results seen (tests, builds, command output); give the results',
    '3. Done but unverified: changes not yet checked, or conclusions from reasoning only',
    '4. Approaches tried that failed, and why (the successor should not try them again)',
    '5. What still runs or is unfinished: background processes, dev servers, uncommitted changes and their branch, temp files',
    '6. Decisions made and why, and the limits the user gave during this work (for example no pushing, ask first)',
    '7. Relevant file paths, and the commands to re-check the current state on pickup',
    '8. Next step: one concrete action',
    '9. Questions waiting for the user',
    '10. Other: anything the list above does not cover but the successor needs to know, in any format',
    'Write only the facts the successor needs; write "none" for an empty item; no pleasantries.',
    'For content written elsewhere (spec, plan, issue, commit, diff) give the path or link; do not copy it.',
    'Never include secrets, tokens, passwords or personal data: the handoff is saved as a file in the repo.',
    `${writeIn(lang)} Keep code, commands, paths and error messages in their original form.`,
  ].join('\n')
}

// The new session's draft: what the person reviews before sending.
export function handoffDraft(kind: HandoffKind, summary: string, prompt: string, held: readonly string[], lang: Lang = 'en'): string {
  const asked = [prompt, ...held].map(s => s.trim()).filter(s => s !== '')
  const intro =
    kind === 'away'
      ? pick(lang, {
          en: '(session-keeper) The cache of the previous conversation expired; here is its handoff summary. Continue from it:',
          'zh-TW': '（session-keeper）上一段對話的快取已過期，以下是它的交接摘要，從這裡接續：',
        })
      : pick(lang, {
          en: '(session-keeper) Here is the handoff summary of the previous conversation. Continue from it:',
          'zh-TW': '（session-keeper）以下是上一段對話的交接摘要，從這裡接續：',
        })
  const tail = asked.length === 0 ? [] : ['', '---', '', ...asked.flatMap((s, i) => (i > 0 ? ['', s] : [s]))]

  return [intro, '', summary.trim(), ...tail].join('\n')
}

// Whether the cache under a large context has lapsed, so the next prompt re-writes all of it.
export function isColdAndLarge(meter: CacheMeter, sessionId: string, now: number, threshold: number): boolean {
  return (
    meter.sessionId === sessionId &&
    meter.lastInput >= threshold &&
    meter.ttl !== null &&
    now - meter.lastAt >= TTL_MS[meter.ttl]
  )
}

export function renderHandoff(summary: string, session: string, at: number, stamp: string, lang: Lang = 'en'): string {
  return [
    '---',
    'source: session-keeper',
    `session: ${session}`,
    `updated: ${new Date(at).toISOString()}`,
    '---',
    '',
    pick(lang, { en: `# Handoff (${stamp})`, 'zh-TW': `# 交接（${stamp}）` }),
    '',
    summary.trim(),
    '',
  ].join('\n')
}

// `.git/info/exclude` with the progress file listed once (project-memory adds the same line).
export function withExclude(text: string): string | undefined {
  const line = `/${PROGRESS_FILE}`
  if (text.split('\n').some(l => l.trim() === line)) {
    return undefined
  }

  return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}# session-keeper\n${line}\n`
}
