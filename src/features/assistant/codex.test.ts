import { expect, it, vi } from 'vitest'
import { emptyWorkspace } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { figureModel } from '../reader/guide/request'
import { credentialRequest, hasSystemKey, setSystemKey } from './credentials'
import {
  codexEndpoint,
  commitProfiles,
  initialProfiles,
  modelDestination,
  modelLabel,
  modelUsage,
  selectProfile,
  switchProvider,
  validateSettings,
  type Config,
} from './profiles'
import { codexSummary } from './useCodexStatus'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke }))
const local: Config = {
  provider: 'openai',
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'local',
  offline: true,
  tools: false,
}
const cli: Config = { ...switchProvider(local, 'codex'), offline: false }
const secret = 'fixture-key-never-sent'

it('切换至 Codex 保留本机限制，退出时不向 HTTP 模型沿用 CLI 地址或模型', () => {
  const restricted = switchProvider(local, 'codex')
  expect(restricted).toEqual({ ...cli, offline: true })
  expect(validateSettings(restricted)).toContain('本机')
  expect(validateSettings(cli)).toBeUndefined()
  for (const provider of ['openai', 'anthropic', 'responses'] as const) {
    expect(switchProvider(cli, provider)).toEqual({ ...cli, provider, baseUrl: '', model: '' })
    expect(validateSettings({ ...cli, provider })).toBeTruthy()
  }
  expect(modelLabel(cli)).toBe('Codex CLI')
  expect(modelLabel({ ...cli, model: 'demo-2' })).toBe('Codex CLI · demo-2')
  expect(modelDestination(cli)).toBe('远程模型 · Codex CLI')
  expect(modelDestination(local)).toContain('本机模型')
  expect(modelDestination(local)).toContain(local.baseUrl)
})

it('校验 Codex 地址和模型标识，历史配置不会放宽网络限制', () => {
  expect(validateSettings({ ...cli, baseUrl: local.baseUrl })).toBeTruthy()
  expect(validateSettings({ ...cli, model: secret }, [secret])).toBeTruthy()
  for (const model of ['', '--help', 'x y', 'a'.repeat(257), 'x"tool']) {
    expect(validateSettings({ ...cli, model })).toBeTruthy()
  }
  const profiles = commitProfiles([], local, cli, true)
  expect(selectProfile(local, profiles[0]).offline).toBe(true)
  expect(
    initialProfiles(
      {
        ...emptyWorkspace(),
        modelProfiles: [...profiles, { ...profiles[0], id: 'other', baseUrl: 'https://example.invalid' }],
      },
      '',
    ),
  ).toEqual(profiles)
})

it('检测安装、登录和授权方式，未知登录方式不能通过', () => {
  const initial = { installed: true, loggedIn: true, models: [] }
  expect(codexSummary({ ...initial, installed: false })).toContain('未检测到')
  expect(codexSummary({ ...initial, loggedIn: false })).toContain('codex login')
  expect(codexSummary({ ...initial, authMode: 'other' })).toContain('codex login')
  expect(codexSummary({ ...initial, authMode: 'chatgpt' })).toContain('ChatGPT')
  expect(codexSummary({ ...initial, authMode: 'apiKey' })).toContain('API 密钥')
})

it('系统凭据和输入的 API 密钥不会进入 CLI 对话或图解', async () => {
  invoke.mockReset().mockResolvedValue('opaque')
  await setSystemKey('use', local, '')
  try {
    expect(hasSystemKey(local)).toBe(true)
    expect(hasSystemKey(cli)).toBe(false)
    expect(credentialRequest(cli, secret)).toEqual({ apiKey: '' })
    expect(credentialRequest(cli, '')).toEqual({ apiKey: '' })
    await expect(setSystemKey('store', cli, secret)).rejects.toThrow('Codex CLI')
    await setSystemKey('session', cli, '')
    expect(hasSystemKey(local)).toBe(false)
    const diagram = figureModel(cli, secret, vi.fn())
    expect(diagram.model).toBe('Codex CLI')
    expect(diagram.baseUrl).not.toBe(codexEndpoint)
    await diagram.explain('解读', '图片', new AbortController().signal)
    expect(invoke).toHaveBeenLastCalledWith('start_figure_guide', {
      request: {
        taskId: expect.any(String),
        provider: 'codex',
        apiKey: '',
        baseUrl: codexEndpoint,
        model: 'default',
        offline: false,
        prompt: '解读',
        image: '图片',
      },
    })
    const blocked = figureModel({ ...cli, offline: true }, secret, vi.fn())
    await expect(blocked.explain('问题', '图片', new AbortController().signal)).rejects.toThrow('本机')
    expect(JSON.stringify(invoke.mock.calls)).not.toContain(secret)
  } finally {
    await setSystemKey('session', local, '')
  }
})

it('用量和备份识别 Codex 消息，服务地址和模型配置仍仅保存在本机', () => {
  const workspace = emptyWorkspace()
  workspace.settings = cli
  workspace.modelProfiles = commitProfiles([], local, cli, false)
  workspace.projects[0].messages = [
    {
      id: crypto.randomUUID(),
      provider: 'codex',
      model: 'default',
      answer: '一',
      question: '二',
      usage: { input: 1, output: 1, calls: 1 },
    },
  ]
  const raw = manifest(workspace)
  expect(raw).not.toContain(codexEndpoint)
  expect(raw).not.toContain('modelProfiles')
  expect(decodeManifest(raw).projects[0].messages[0].provider).toBe('codex')
  expect(modelUsage(workspace, undefined, 0, new Date()).models[0]).toMatchObject({
    provider: 'Codex CLI',
    model: '默认模型',
  })
})
