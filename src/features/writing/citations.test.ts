import { expect, it } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { parseBibliography } from '../library/bibliography'
import { addCandidates, pairPdf } from '../library/records'
import { citationKeys } from '../library/keys'
import { makeSnapshot, restoreDraft } from './shared'
import { asTex, asBib } from './texWriter'

it('BibTeX 键随全文配对、文稿、版本和导出保持一致', () => {
  const p = createProject('项目'),
    d = currentDraft(p)
  const rows = parseBibliography('@article{Lin:2018_a, title={A paper},author={Lin},year={2018}}')
  addCandidates(p, rows)
  pairPdf(p, p.candidates![0].id, { id: 'abcdef', size: 100, name: 'a.pdf' })
  d.blocks[0].source = { paperId: 'abcdef', quote: '文献', page: 3 }
  const restored = restoreDraft(makeSnapshot(d, p))
  p.papers[0].bibKey = 'NewKey'
  expect(asBib(p, d)).toContain('@article{NewKey,')
  expect(asBib(p, restored)).toContain('@article{Lin:2018_a,')
  expect(asTex(p, restored)).toContain('\\cite[p.~3]{Lin:2018_a}')
  expect(asTex(p, restored)).toContain('\\bibitem{Lin:2018_a}')
})
it('避免命令进入键值并稳定处理冲突，保留已占用的数字后缀', () => {
  const entries = [
    { id: 'c', bibKey: 'LIN' },
    { id: 'a', bibKey: 'Lin' },
    { id: 'b', bibKey: 'Lin-2' },
    { id: 'd', bibKey: '\\input{abc}' },
  ]
  const keys = citationKeys(entries)
  expect([...keys.values()]).toEqual(['Lin', 'Lin-2', 'LIN-3', 'refd'])
  expect(citationKeys(entries.reverse())).toEqual(keys)
  expect(parseBibliography('@book{a%bad,title={Bad}}')[0].bibKey).toBeUndefined()
})
