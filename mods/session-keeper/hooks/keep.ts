import type { CacheMeter } from '../types'
import { TTL_MS } from './meter'

// Below this much context a cold cache is cheap to re-write, so it is not kept.
export const MIN_KEEP_TOKENS = 30_000
// Sent to the model only, so always English.
export const KEEP_PROMPT = 'Reply with OK only'

// `until`: the end of a keep_warm that is on only for a while. Inside that window `maxKeeps` does not cap.
export type KeepConfig = { isOn: boolean; idleMs: number; maxKeeps: number; until?: number }

// Reads the manifest's options, clamped: past 59 minutes a 1h cache has already lapsed.
export function keepConfig(options: Record<string, unknown>): KeepConfig {
  const num = (value: unknown, fallback: number, min: number, max: number) => {
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback

    return Math.min(max, Math.max(min, n))
  }

  return {
    isOn: options.keep_warm === true,
    idleMs: num(options.idle_minutes, 55, 5, 59) * 60_000,
    maxKeeps: num(options.max_keeps, 3, 1, 10),
  }
}

const isCapped = (meter: CacheMeter, config: KeepConfig) => config.until === undefined && meter.keeps >= config.maxKeeps

// When the next keep is due, or null when none will be sent this idle stretch (or before the window ends).
export function keepDueAt(meter: CacheMeter, config: KeepConfig): number | null {
  if (!config.isOn || meter.requests === 0 || isCapped(meter, config)) {
    return null
  }
  const due = meter.lastAt + config.idleMs

  return config.until !== undefined && due >= config.until ? null : due
}

// Whether the keep sent at `now` is the last of the stretch: the keep after it would be capped, or due at or past the window end.
export function isLastKeep(meter: CacheMeter, now: number, config: KeepConfig): boolean {
  return config.until === undefined ? meter.keeps + 1 >= config.maxKeeps : now + config.idleMs >= config.until
}

// Why a due keep is not sent; undefined when it should be.
export function skipReason(meter: CacheMeter, sessionId: string, now: number, config: KeepConfig): string | undefined {
  if (meter.sessionId !== sessionId) {
    return 'another conversation'
  }
  if (meter.ttl !== '1h') {
    return `ttl ${meter.ttl ?? 'unknown'}`
  }
  if (meter.lastInput < MIN_KEEP_TOKENS) {
    return `context ${meter.lastInput} < ${MIN_KEEP_TOKENS}`
  }
  if (isCapped(meter, config)) {
    return `${meter.keeps}/${config.maxKeeps} used`
  }
  if (config.until !== undefined && now >= config.until) {
    return 'window ended'
  }
  if (now - meter.lastAt >= TTL_MS['1h']) {
    return 'already cold'
  }

  return undefined
}
