import { test, expect } from 'vitest'
import { createProject } from '../../shared/model'
import { workspaceSearch } from '../search/workspaceSearch'
import { filterProjects, projectNames } from './projectNames'
import { visitRun, baseForEdit } from './edits'

test('同名课题的显示编号要避开已有的真实名称，检索和项目选择使用同一组名称', () => {
  const projects = ['光谱', '光谱（1）', '光谱', 'ＥＥＧ', 'eeg'].map((createName) =>
    createProject(createName),
  )
  const names = projectNames(projects)
  const labels = ['光谱（2）', '光谱（1）', '光谱（3）', 'ＥＥＧ（1）', 'eeg（2）']
  expect([...names.values()]).toEqual(labels)
  expect(filterProjects(projects, names, ' EEG(2) ')).toEqual([projects[4]])
  expect(filterProjects(projects, names, '光谱(1)')).toEqual([projects[1]])
  expect(projects[0].name).toBe('光谱')
  const search = workspaceSearch(projects, '').next()
  expect(search.value?.items.map((row) => row.hit.title)).toEqual(labels)
  expect(search.value?.items.map((row) => row.projectName)).toEqual(labels)
})

test('从对话查看一次实验，不复制或改动实验正文、历史和稿件', () => {
  const p = createProject('实验')
  p.runs.push({ name: '复测', id: 'one', result: '0', config: '', log: '', created: 1 })
  const change = visitRun('one')
  const next = baseForEdit(p, change)
  change(next)
  expect(next.recentRunIds).toEqual(['one'])
  expect(p.recentRunIds).toBeUndefined()
  expect(next.drafts).toBe(p.drafts)
  expect(next.runs).toBe(p.runs)
  expect(next.history).toBe(p.history)
})
