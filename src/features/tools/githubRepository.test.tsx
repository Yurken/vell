import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { createProject, type Run } from '../../shared/model'
import { ConditionValues } from '../experiments/RunConditions'
import { outcomeDraft } from '../experiments/outcome'
import {
  githubInput,
  githubRecord,
  githubRepository,
  githubRows,
  projectRepositories,
} from './githubRepository'

const name = 'Lab-1/Project_One'
const url = 'https://github.com/' + name
const repo = { name, url, key: 'lab-1/project_one' }
const run = (id: string, repository: string): Run => ({
  id,
  repository,
  name: '同名实验',
  created: 1,
  result: '75%',
  log: 'private-log',
  config: 'private-config',
})

test('仓库地址规整为同一标识，只有工具输入接受简写，去除克隆后缀与分享参数', () => {
  for (const raw of [
    url,
    url + '/',
    url + '.git/',
    url + '.git?token=secret#files',
    ' HTTPS://GitHub.com:443/' + name + ' ',
  ]) {
    expect(githubRepository(raw)).toEqual(repo)
    expect(githubInput(raw)).toEqual({ kind: 'repository', repo })
  }
  expect(githubInput(name)).toEqual({ kind: 'repository', repo })
  expect(githubInput('github.com/' + name)).toEqual({ kind: 'repository', repo })
  expect(githubRepository(name)).toBeUndefined()
  expect(githubRepository('github.com/' + name)).toBeUndefined()
  expect(githubRepository('https://github.com/Org/.github')?.name).toBe('Org/.github')
  expect(githubInput('vision language:rust')).toEqual({ kind: 'query', term: 'vision language:rust' })
  expect(githubInput(' ')).toEqual({ kind: 'empty' })
})

test.each([
  'https://u:p@github.com/x/y',
  'https://github.com:444/x/y',
  'http://github.com/x/y',
  'https://github.com.invalid/x/y',
  'https://example.org/github.com/x/y',
  'https://github.com/org/repo/issues',
  'https://github.com/owner/repo/../other',
  'https://github.com/%2e%2e/other',
  'https://github.com/owner/%2Frepo',
  'https://github.com/X/..',
  'https://github.com/Settings/profile',
  'https://github.com/login/oauth',
  'https://github.com/owner/.git',
  'file:///Volumes/Repo',
  'git@github.com:x/y.git',
  'C:\\projects\\work',
  '/tmp/path',
  '../scratch',
  'repo//tree',
  'owner-/repo',
  'a--b/repo',
  '-owner/repo',
  'a'.repeat(40) + '/r',
  'x/' + 'a'.repeat(101),
  'keyword\nowner',
  '   ghp_example',
  'github_pat_example',
  'x'.repeat(161),
])('不识别为仓库，也不把无效地址或敏感字段转成检索词 %s', (raw) => {
  expect(githubRepository(raw)).toBeUndefined()
  expect(githubInput(raw).kind).toBe('invalid')
})

test('按项目内有效的仓库地址归组，搜索不暴露本地目录，同名实验不合并', () => {
  const runs = [
    run('first', url + '.git'),
    run('second', url.toLowerCase() + '?q=secret'),
    run('local', name),
    run('third', 'https://github.com/other/Example'),
  ]
  const index = projectRepositories(runs)
  expect([...index.keys()]).toEqual([repo.key, 'other/example'])
  const matches = githubRows(index, githubInput(name.toLowerCase()), [])
  expect(matches).toHaveLength(1)
  expect(matches[0].runs.map((r) => r.id)).toEqual(['first', 'second'])
  expect(githubRows(index, githubInput('private-log'), [])).toHaveLength(0)
  expect(githubRows(index, githubInput('同名实验'), [])).toHaveLength(2)
  expect(githubRows(projectRepositories([]), githubInput(url), [])[0].runs).toEqual([])
  expect(githubRows(index, githubInput('https://github.com/issues/1'), [])).toEqual([])
})

test('桌面结果重新核对地址与仓库名，跨大小写匹配本地记录，不透传无效地址与描述', () => {
  const index = projectRepositories([run('first', url)])
  const rows = githubRows(index, githubInput('keyword'), [
    { name, url, description: '说明' },
    { name: name.toLowerCase(), url: url.toLowerCase(), description: '最新说明' },
    { name: 'login/oauth', url: 'https://github.com/login/oauth', description: '登录' },
    { name: 'owner/mismatch', url, description: '不匹配' },
  ])
  expect(rows).toHaveLength(1)
  expect(rows[0].runs[0].id).toBe('first')
  const draft = githubRecord(rows[0], true)
  expect(draft).toEqual({
    name: name.toLowerCase(),
    repository: url.toLowerCase(),
    status: '计划中',
    log: '',
    config: '',
    result: '',
  })
  const p = createProject('项目')
  const plan = { ...draft, id: 'new', created: 1, result: '期望值' }
  expect(outcomeDraft(p, plan)).toMatchObject({
    repository: draft.repository,
    result: '',
    expected: '期望值',
  })
  expect(githubRecord(repo, false).status).toBeUndefined()
})

test('只有有效公开仓库显示打开入口，凭据、私有路径和伪装主机均不生成可点链接', () => {
  const view = (path: string) =>
    renderToStaticMarkup(
      <dl>
        <ConditionValues run={run('r', path)} />
      </dl>,
    )
  expect(view(url + '.git/?q=secret')).toContain('打开 GitHub 仓库 · ' + name)
  expect(view(url + '.git/?q=secret')).not.toContain('secret')
  for (const value of [name, '/opt/code', 'https://user:pass@github.com/u/r', 'https://github.com.evil/u/r'])
    expect(view(value)).not.toContain('<button')
})
