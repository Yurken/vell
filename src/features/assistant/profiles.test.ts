import { describe, it, expect } from 'vitest'
import { createProject, emptyWorkspace } from '../../shared/model'
import { manifest } from '../backup/shared'
import {
  cleanSettings,
  commitProfiles,
  initialProfiles,
  modelUsage,
  selectProfile,
  validateSettings,
  type Config,
} from './profiles'

const local: Config = {
  provider: 'openai',
  baseUrl: 'http://127.0.0.1:11434/v1',
  offline: true,
  model: 'test',
  tools: false,
}
const remote: Config = {
  provider: 'anthropic',
  baseUrl: 'https://service.invalid/v1',
  offline: false,
  model: 'other',
  tools: true,
}

describe('模型配置', () => {
  it('保存仅保留白名单字段，历史和工作区备份均不带密钥', () => {
    const workspace = emptyWorkspace()
    const secret = 'not-a-real-secret'
    const input = { ...remote, apiKey: secret, headers: { Authorization: secret } }
    workspace.settings = cleanSettings(input)
    const profiles = commitProfiles([], local, input, true)
    workspace.modelProfiles = initialProfiles(
      { ...workspace, modelProfiles: [{ ...profiles[0], ...input, tools: true }] },
      secret,
    )
    expect(JSON.stringify(workspace)).not.toContain(secret)
    expect(workspace.modelProfiles).toHaveLength(1)
    expect(profiles[0]).not.toHaveProperty('allowSearch')
    expect(manifest(workspace)).not.toMatch(/service\.invalid|not-a-real-secret|modelProfiles/)
  })
  it('拦截凭据、未授权远端、错误协议及在其他字段中粘贴的密钥', () => {
    const bad = [
      'http://remote.invalid',
      'https://alice:secret@service.invalid',
      'https://service.invalid/v1?key=fake',
      'https://service.invalid/v1#secret',
      'https://service.invalid/not-a-real-secret',
      'file:///foo',
    ]
    for (const baseUrl of bad)
      expect(validateSettings({ ...remote, baseUrl }, ['not-a-real-secret'])).toBeTruthy()
    expect(validateSettings({ ...remote, offline: true })).toBeTruthy()
    expect(validateSettings({ ...remote, model: 'my-secret' }, ['my-secret'])).toBeTruthy()
    expect(validateSettings({ ...local, baseUrl: 'http://[::1]:11434' })).toBeUndefined()
    expect(validateSettings(emptyWorkspace().settings)).toBeUndefined()
  })
  it('载入配置不提升权限，不改变检索授权或重复历史条目', () => {
    const seed = commitProfiles([], local, remote, true)
    const next = selectProfile({ ...local, allowSearch: true }, seed[0])
    expect(next).toMatchObject({ offline: true, allowSearch: true, tools: false, model: 'other' })
    expect(validateSettings(next)).toBeTruthy()
    expect(commitProfiles(seed, local, remote, false)).toEqual([
      expect.objectContaining({ id: seed[0].id, favorite: true }),
    ])
    expect(commitProfiles([], local, local, false)).toEqual([])
  })
})

describe('模型用量', () => {
  it('按项目、时间和接口汇总。未知、无日期与草稿不当成零用量', () => {
    const w = emptyWorkspace()
    const now = new Date(2026, 10, 4, 10)
    const item = { id: '1', question: '提问', answer: '回复', model: 'A', created: now.getTime() }
    w.projects[0].messages = [
      { ...item, provider: 'openai', usage: { input: 12, output: 0, calls: 1 } },
      { ...item, provider: 'openai', usage: { input: 3, calls: 1, partial: true } },
      { ...item, provider: 'responses' },
      { ...item, created: undefined, usage: { calls: 1, output: 9 } },
      { id: 'draft', answer: '', question: '未发草稿' },
    ]
    const p = createProject('其他')
    p.messages = [
      {
        ...item,
        provider: 'openai',
        usage: { input: 91, output: 92, calls: 1 },
        created: new Date(2026, 9, 1).getTime(),
      },
    ]
    w.projects.push(p)
    const today = modelUsage(w, undefined, 1, now)
    expect(today.undated).toBe(1)
    expect(today.models).toHaveLength(2)
    expect(today.total).toEqual({
      rounds: 3,
      missing: 1,
      partial: 1,
      usage: { input: 15, output: 0, partial: true },
    })
    expect(today.models.find((item) => item.provider === 'Responses')?.usage).toBeUndefined()
    expect(modelUsage(w, w.active, 0, now).total.usage).toMatchObject({ input: 15, output: 9 })
    expect(modelUsage(w, undefined, 0, now).total.usage).toMatchObject({ input: 106, output: 101 })
  })
})

it('上下文容量按模型独立保存，改变容量不增加重复配置', () => {
  const a = { ...local, contextWindow: 8192 }
  const b = { ...local, model: 'large', contextWindow: 131072 }
  const profiles = initialProfiles({ settings: a }, '')
  const saved = commitProfiles(profiles, a, b, false)
  expect(selectProfile(b, profiles[0]).contextWindow).toBe(8192)
  expect(selectProfile(a, saved[0]).contextWindow).toBe(131072)
  const updated = commitProfiles(saved, b, { ...b, contextWindow: 32768 }, false)
  expect(updated).toHaveLength(2)
  expect(updated[0].contextWindow).toBe(32768)
  expect(validateSettings({ ...a, contextWindow: 1 })).toMatch(/容量/)
})
