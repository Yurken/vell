import { test, expect } from 'vitest'
import { entries, readConfig } from './config'

test('从 mcpServers 中选择单个服务，保留 Bearer、参数中的空格和环境变量', () => {
  const servers = entries(
    JSON.stringify({
      mcpServers: {
        vell: {
          type: 'http',
          url: 'http://127.0.0.1:8080/mcp',
          headers: { Authorization: 'Bearer example' },
        },
        archive: { command: 'bibliography', args: ['--folder', 'My Papers'], env: { LANG: 'zh_CN' } },
      },
    }),
  )
  expect(readConfig(...servers[0])).toEqual({
    name: 'vell',
    transport: 'http',
    url: 'http://127.0.0.1:8080/mcp',
    token: 'example',
  })
  expect(readConfig(...servers[1])).toEqual({
    name: 'archive',
    transport: 'stdio',
    command: 'bibliography',
    args: ['--folder', 'My Papers'],
    env: { LANG: 'zh_CN' },
  })
  expect(readConfig(...entries('{"url":"https://example.org/mcp"}')[0])).toEqual({
    name: '',
    transport: 'http',
    url: 'https://example.org/mcp',
  })
})
test('拒绝有歧义或不支持的配置，不把凭据放入错误信息', () => {
  const url = 'https://example.org/mcp'
  for (const config of [
    { url, command: 'program' },
    { command: 'program', args: '--help' },
    { command: 'program', env: { A: 1 } },
    { url, type: 'sse' },
    { url, headers: { Other: 'secret' } },
    { url, headers: { Authorization: 'Basic secret' } },
    { url, auth: 'secret' },
  ]) {
    expect(() => readConfig('demo', config)).toThrow(/^(?!.*secret).+$/)
  }
  expect(() => entries('secret')).toThrow('有效的 JSON')
  expect(() => entries('{"mcpServers":{}}')).toThrow('未找到')
})
