import type { On, TurnUsage } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import type { CacheMeter } from '../types'
import {
  handoffPrompt,
  handoffConfig,
  handoffDraft,
  isColdAndLarge,
  renderHandoff,
  thresholdOf,
  withExclude,
} from './handoff'
import { KEEP_PROMPT } from './keep'
import { EMPTY, record } from './meter'

const MIN = 60_000
const HOUR = 60 * MIN
const step = { at: 0, model: 'opus', toolsKey: 'k', input: 10, output: 500, read: 0, write: 160_000 }
const PROGRESS = (session: string, at: number) => renderHandoff('HANDOFF: 修好登入\n下一步：跑測試', session, at, 'x')

describe('handoff', () => {
  test('reads the options and the threshold', () => {
    expect(handoffConfig({})).toEqual({ isAwayOn: false })
    expect(handoffConfig({ away_handoff: true })).toEqual({ isAwayOn: true })
    expect(thresholdOf(undefined)).toBe(150_000)
    expect(thresholdOf('80000')).toBe(80_000)
    expect(thresholdOf('x')).toBe(150_000)
  })

  test('the drafts lead with the summary', () => {
    const away = handoffDraft('away', 'HANDOFF: x', '繼續', [], 'zh-TW')
    expect(handoffDraft('away', 'HANDOFF: x', '繼續', [])).toMatch(/cache of the previous conversation expired/)
    expect(away).toMatch(/快取已過期/)
    expect(away).toMatch(/HANDOFF: x\n\n---\n\n繼續$/)
    expect(handoffDraft('manual', 'HANDOFF: x', '', [], 'zh-TW')).toMatch(/HANDOFF: x$/)
  })

  test('the cache is cold only past its TTL, under a large context of this session', () => {
    const m: CacheMeter = { ...record({ ...EMPTY, sessionId: 's1' }, step), ttl: '1h' }
    expect(isColdAndLarge(m, 's1', 61 * MIN, 150_000)).toBe(true)
    expect(isColdAndLarge(m, 's1', 59 * MIN, 150_000)).toBe(false)
    expect(isColdAndLarge(m, 's2', 61 * MIN, 150_000)).toBe(false)
    expect(isColdAndLarge({ ...m, ttl: null }, 's1', 61 * MIN, 150_000)).toBe(false)
    expect(isColdAndLarge(m, 's1', 61 * MIN, 200_000)).toBe(false)
  })

  test('lists the progress file in .git/info/exclude once', () => {
    expect(withExclude('')).toBe('# session-keeper\n/.claude/progress.md\n')
    expect(withExclude('# project-memory\n/.claude/progress.md\n')).toBeUndefined()
  })
})

// ---------- the flows, through the engine ----------

// The test environment has timers; the hooks' type library does not declare them.
declare function setTimeout(callback: () => void, ms: number): unknown

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100 } } as const
const LARGE: TurnUsage = { model: 'opus', input_tokens: 10, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 160_000 }

type World = {
  clock: ReturnType<typeof mock.clock>
  sid: { value: string }
  files: Map<string, string>
  forks: string[]
  fills: string[]
  sent: string[]
  commands: string[]
  toasts: string[]
  // Set before session.start to have the command registration refused.
  refuse: { value: string | undefined }
  contexts: (readonly string[] | undefined)[]
  // Holds the summary fork back until resolved.
  hold: { value: Promise<void> | undefined }
  // Set to have the summary fork come back without an answer, for this reason.
  forkFails: { value: string | undefined }
}

// The suite asserts the zh-TW wording, so the user settings file says zh-TW unless a test gives another.
const ZH = '{"*":{"language":"zh-TW"}}'

function world(on: On, ttl: '1h' | '5m' = '1h', userFile = ZH, stored: Map<string, unknown> = new Map()): World {
  const w: World = {
    clock: mock.clock(on),
    sid: { value: 's1' },
    files: new Map([
      ['/t.jsonl', `{"ephemeral_5m_input_tokens":${ttl === '5m' ? 1 : 0},"ephemeral_1h_input_tokens":${ttl === '1h' ? 1 : 0}}`],
      ['/.claude/cc-mod-trimtab.json', userFile],
    ]),
    forks: [],
    fills: [],
    sent: [],
    commands: [],
    toasts: [],
    refuse: { value: undefined },
    contexts: [],
    hold: { value: undefined },
    forkFails: { value: undefined },
  }
  mock.env(on, {})
  on('store.get', ($, e) => ({ value: stored.get(e.key) }))
  on('store.set', ($, e) => (stored.set(e.key, e.value), { value: undefined }))
  on('store.delete', ($, e) => (stored.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...stored.keys()] }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: w.sid.value }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.repo', () => ({ value: { root: '/repo', remote: null, internal: false, name: null } }))
  on('session.messages', () => ({ value: [] }))
  on('tool.list', () => ({ value: [] }))
  on('command.register', ($, e) => {
    if (w.refuse.value !== undefined) {
      throw new Error(w.refuse.value)
    }

    return { value: { command: e.name } }
  })
  on('classic.Stop', () => ({}))
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', ($, e) => {
    w.toasts.push(e.text)

    return { value: undefined }
  })
  on('fs.read', ($, e) => {
    const text = w.files.get(e.path)
    if (text === undefined) {
      throw new Error('ENOENT')
    }

    return { value: text }
  })
  on('fs.write', ($, e) => {
    w.files.set(e.path, e.text)

    return { value: undefined }
  })
  on('fs.stat', () => ({ value: { kind: 'dir' } }) as never)
  on('turn.step', async function* ($, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: LARGE }
  })
  on('model.fork', async ($, e) => {
    w.forks.push(e.prompt)
    await w.hold.value
    if (w.forkFails.value !== undefined) {
      return { value: { isAnswered: false, reason: w.forkFails.value } }
    }

    return {
      value: { isAnswered: true, text: 'HANDOFF: 修好登入', usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
    }
  })
  on('command.run', ($, e) => {
    w.commands.push(e.command)
    if (e.command === 'clear') {
      w.sid.value = 's2'
    }

    return { text: '' }
  })
  on('prompt.fill', ($, e) => {
    w.fills.push(e.text)

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('prompt.submit', ($, e) => {
    w.sent.push(e.text)
    w.contexts.push(e.context)

    return { text: e.text }
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>band beneath</Text>
  })

  return w
}

async function oneTurn($: Parameters<TestBody>[0]): Promise<void> {
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 1 })) {
    // drain the stream
  }
  await $.classic.Stop({ transcript_path: '/t.jsonl' } as never)
}

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never

test('holds a prompt to a cold cache and hands off with the summary as a draft', { options: { keep_warm: true, away_handoff: true } }, async ($, on) => {
  const w = world(on, '5m')
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await w.clock.advance(10 * MIN)
  const result = await $.prompt.submit(typed('繼續'))
  expect(result).toMatchObject({ drop: expect.stringMatching(/快取已過期/) })
  expect(w.sent).toEqual([])

  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  expect(await band.find({ type: 'Text', text: /快取已過期/ })).toBeDefined()
  await band.press({ key: 'handoff' } as never)
  await band.unmount()

  expect(w.forks).toEqual([handoffPrompt('zh-TW')])
  expect(w.commands).toEqual(['clear'])
  expect(w.files.get('/repo/.claude/progress.md')).toMatch(/source: session-keeper\nsession: s1[\s\S]*HANDOFF: 修好登入/)
  expect(w.files.get('/repo/.git/info/exclude')).toMatch(/\/\.claude\/progress\.md/)
  expect(w.fills).toHaveLength(1)
  expect(w.fills[0]).toMatch(/HANDOFF: 修好登入\n\n---\n\n繼續$/)

  // The new session gets no progress note beside its prompts.
  await $.prompt.submit(typed('好'))
  expect(w.contexts.at(-1) ?? []).toEqual([])
})

test('"keep working here" sends the held prompt', { options: { keep_warm: true, away_handoff: true } }, async ($, on) => {
  const w = world(on, '5m')
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await w.clock.advance(10 * MIN)
  await $.prompt.submit(typed('繼續'))
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  await band.press({ key: 'stay' } as never)
  await band.unmount()
  expect(w.sent).toEqual(['繼續'])
  expect(w.commands).toEqual([])
})

test('session.start deletes the keys the removed gate and progress_resume left in the store', async ($, on) => {
  const stored = new Map<string, unknown>([['gate-log', [1]], ['offered:abc', true], ['keep-me', 1]])
  world(on, '1h', ZH, stored)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  expect([...stored.keys()]).toEqual(['keep-me'])
})

test('a recent progress file is not attached to the first prompt of a new session', async ($, on) => {
  const w = world(on)
  w.files.set('/repo/.claude/progress.md', PROGRESS('old', 0))
  const contexts = w.contexts
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(HOUR)
  await $.prompt.submit(typed('hi'))
  expect(contexts[0] ?? []).toEqual([])
})

test('the last keep writes the summary a cold-cache handoff then uses', { options: { keep_warm: true, away_handoff: true } }, async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await w.clock.advance(3 * 55 * MIN)
  expect(w.forks).toEqual([KEEP_PROMPT, KEEP_PROMPT, handoffPrompt('zh-TW')])
  await w.clock.advance(61 * MIN)
  expect(await $.prompt.submit(typed('繼續'))).toMatchObject({ drop: expect.stringMatching(/快取已過期/) })
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  await band.press({ key: 'handoff' } as never)
  await band.unmount()
  expect(w.forks).toHaveLength(3)
  expect(w.fills[0]).toMatch(/HANDOFF: 修好登入/)
})

test('prompts typed during the handoff go into the draft', { options: { keep_warm: true, away_handoff: true } }, async ($, on) => {
  const w = world(on, '5m')
  let release: () => void = () => {}
  w.hold.value = new Promise<void>(resolve => {
    release = resolve
  })
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await w.clock.advance(10 * MIN)
  await $.prompt.submit(typed('繼續'))
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  const pressed = band.press({ key: 'handoff' } as never)
  await w.clock.advance(1000)
  expect(await $.prompt.submit(typed('順便看一下測試'))).toMatchObject({ drop: expect.stringMatching(/交接中/) })
  expect(await $.prompt.submit(typed('順便看一下測試'))).toMatchObject({ drop: expect.stringMatching(/交接中/) })
  release()
  await pressed
  await band.unmount()
  expect(w.fills[0]).toMatch(/HANDOFF: 修好登入\n\n---\n\n繼續\n\n順便看一下測試$/)
  expect(w.sent).toEqual([])
})

test('a 5h window keeps the cache to its end, the last keep writes the summary, and the band shows no max', { options: { away_handoff: true } }, async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await oneTurn($)
  const run = async (args: string) => (await $.command.run({ command: 'session-keeper', args } as never)).text
  await run('on keep_warm 5h')
  await w.clock.advance(3 * 55 * MIN + 1)
  expect(w.forks).toHaveLength(3)
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'desktop', ...BAND } as never)
  expect(await band.find({ type: 'Text', text: 'kept 3' })).toBeDefined()
  await band.unmount()
  // Keeps at 55, 110, 165, 220 and 275 minutes; the next would be due at 330, past the end at 300.
  await w.clock.advance(6 * HOUR)
  expect(w.forks).toEqual([KEEP_PROMPT, KEEP_PROMPT, KEEP_PROMPT, KEEP_PROMPT, handoffPrompt('zh-TW')])
})

test('on permanently, max_keeps still caps the keeps', { options: { keep_warm: true } }, async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await oneTurn($)
  await w.clock.advance(6 * HOUR)
  expect(w.forks).toEqual([KEEP_PROMPT, KEEP_PROMPT, KEEP_PROMPT])
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'desktop', ...BAND } as never)
  expect(await band.find({ type: 'Text', text: 'kept 3/3' })).toBeDefined()
  await band.unmount()
})

test('/session-keeper handoff hands off with the goal as the prompt; other words show the usage', async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)

  expect(await $.command.run({ command: 'session-keeper', args: '' } as never)).toMatchObject({ text: expect.stringMatching(/^用法/) })
  expect(w.forks).toEqual([])

  expect(await $.command.run({ command: 'session-keeper', args: 'handoff  接著修登入' } as never)).toMatchObject({ text: expect.stringMatching(/^交接中/) })
  for (let i = 0; i < 50 && w.fills.length === 0; i++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  expect(w.forks).toEqual([handoffPrompt('zh-TW')])
  expect(w.commands).toContain('clear')
  expect(w.fills).toHaveLength(1)
  expect(w.fills[0]).toMatch(/HANDOFF: 修好登入\n\n---\n\n接著修登入$/)
})

test('says so when the command name is taken', async ($, on) => {
  const w = world(on)
  w.refuse.value = "it is the user's /session-keeper"
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  expect(w.toasts).toEqual([expect.stringMatching(/\/session-keeper 指令沒有註冊成功/)])
})

test('/session-keeper set changes a setting for this session; status shows where each value comes from', async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run({ command: 'session-keeper', args } as never)).text
  expect(await run('set away_handoff on')).toMatch(/away_handoff 現在是 true（來自 session）/)
  expect(await run('status')).toMatch(/away_handoff = true {2}\[session\]/)
  expect(await run('set handoff_gate off')).not.toMatch(/現在是/)
  expect(await run('set keep_warm on --repo')).toMatch(/沒有寫入：花費類，repo 檔案只能關閉/)
  expect(await run('set keep_warm off --repo')).toMatch(/^已設定.*keep_warm 現在是 false（來自 repo）/)
  expect(JSON.parse(w.files.get('/repo/.claude/cc-mod-trimtab.json') ?? '')).toEqual({ 'session-keeper': { keep_warm: false } })
  expect(await run('set max_keeps 5 --repo')).toMatch(/沒有寫入：repo 檔案只能調低/)
})

test('the features are off by default; /session-keeper on keeps the cache for a while, then they go back', async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run({ command: 'session-keeper', args } as never)).text
  await oneTurn($)
  await w.clock.advance(55 * MIN)
  expect(w.forks).toEqual([])

  expect(await run('on')).toMatch(/要指定功能：keep_warm、away_handoff/)
  expect(await run('on keep_warm 3d')).toMatch(/看不懂「3d」/)
  expect(await run('on keep_warm 90m')).toMatch(/^keep_warm 臨時開啟 1h30m（到 \d\d:\d\d）/)
  expect(await run('status')).toMatch(/keep_warm = true {2}\[session，臨時開啟剩 1h30m\]/)
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  expect(await band.find({ type: 'Text', text: 'session-keeper on · keep_warm 1h30m' })).toBeDefined()
  expect(await band.find({ type: 'Text', text: 'band beneath' })).toBeDefined()
  await band.unmount()

  // Due right away: the idle stretch is 55 minutes old. The first keep says what it costs, once.
  await w.clock.advance(1)
  expect(w.forks).toEqual([KEEP_PROMPT])
  await w.clock.advance(55 * MIN)
  expect(w.forks).toHaveLength(2)
  expect(w.toasts).toEqual([expect.stringMatching(/^session-keeper：保持快取開始送 fork.*\/session-keeper off keep_warm$/)])

  // 90 minutes in, the keep_warm goes back to off: no third keep, no line.
  await w.clock.advance(35 * MIN)
  expect(w.forks).toHaveLength(2)
  expect(await run('status')).toMatch(/keep_warm = false {2}\[預設\]/)
  const after = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  expect(await after.find({ type: 'Text', text: /session-keeper on/ })).toBeUndefined()
  await after.unmount()
})

test('/session-keeper on leaves a feature that is on already; off turns it off for the session', { options: { keep_warm: true } }, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run({ command: 'session-keeper', args } as never)).text
  expect(await run('on keep_warm')).toMatch(/keep_warm 已經常開（true，來自 使用者）/)
  expect(await run('off keep_warm')).toMatch(/keep_warm 在這個 session 關閉（使用者 設定是開啟/)
  expect(await run('status')).toMatch(/keep_warm = false {2}\[session\]/)
  expect(await run('off away_handoff')).toBe('away_handoff 已關閉')
  expect(await run('on 2h away_handoff')).toMatch(/^away_handoff 臨時開啟 2h/)
  expect(await run('off away_handoff')).toBe('away_handoff 已關閉')
  expect(await run('status')).toMatch(/away_handoff = false {2}\[預設\]/)
})

test('/session-keeper on after an off of a feature that is on in the settings takes the off back', { options: { away_handoff: true } }, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  const run = async (args: string) => (await $.command.run({ command: 'session-keeper', args } as never)).text
  await run('off away_handoff')
  expect(await run('on away_handoff')).toMatch(/^away_handoff 取消這個 session 的關閉，回到常開（true，來自 使用者）/)
  expect(await run('status')).toMatch(/away_handoff = true {2}\[使用者\]/)
})

test('the wording is English by default; the handoff prompt names the language the summary is written in', { options: { keep_warm: true, away_handoff: true } }, async ($, on) => {
  const w = world(on, '5m', '')
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await w.clock.advance(10 * MIN)
  const held = await $.prompt.submit(typed('continue'))
  expect(held).toMatchObject({ drop: expect.stringMatching(/The cache has expired; continuing rewrites/) })
  const band = await $.ui.mount({ plugin: 'session-keeper', surface: 'terminal', ...BAND } as never)
  expect(await band.find({ type: 'Text', text: /The cache has expired; doing this here rewrites/ })).toBeDefined()
  expect(await band.find({ key: 'handoff', text: 'Hand off to a new session' })).toBeDefined()
  await band.press({ key: 'handoff' } as never)
  await band.unmount()
  expect(w.forks).toEqual([handoffPrompt('en')])
  expect(w.forks[0]).toContain('Write in English.')
  expect(w.forks[0]).not.toContain('Write in Traditional Chinese')
  expect(w.fills[0]).toMatch(/^\(session-keeper\) The cache of the previous conversation expired/)
  expect(w.files.get('/repo/.claude/progress.md')).toContain('# Handoff (')
  expect(await $.command.run({ command: 'session-keeper', args: '' } as never)).toMatchObject({ text: expect.stringMatching(/^Usage: \/session-keeper handoff \[goal\]/) })
})

test('with zh-TW the handoff prompt asks for Traditional Chinese, and the model-facing prompts stay English', async ($, on) => {
  const w = world(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await $.command.run({ command: 'session-keeper', args: 'handoff goal' } as never)
  for (let i = 0; i < 50 && w.fills.length === 0; i++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  expect(w.forks[0]).toContain('Write in Traditional Chinese (zh-TW).')
  expect(w.forks[0]).not.toContain('Write in English.')
  expect(w.forks[0]).not.toMatch(/[\u4e00-\u9fff]/)
  expect(w.files.get('/repo/.claude/progress.md')).toContain('# 交接（')
})

test('a failed handoff says so in a toast that starts with the mod', async ($, on) => {
  const w = world(on)
  w.forkFails.value = 'aborted'
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await oneTurn($)
  await $.command.run({ command: 'session-keeper', args: 'handoff 接著修登入' } as never)
  for (let i = 0; i < 50 && w.toasts.length === 0; i++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  expect(w.toasts).toEqual([expect.stringMatching(/^session-keeper：交接失敗，沒有產生摘要（aborted）/)])
})
