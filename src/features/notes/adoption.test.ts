import { expect, it } from 'vitest'
import { currentDraft, createProject } from '../../shared/model'
import { usesOf, location, revise } from './adoption'
import { newNote } from '../workspace/shared'
import { applyInsert } from '../writing/insert'
function prepare() {
  const p = createProject('课题')
  const note = newNote('笔记')
  p.notes.push(note)
  const d = currentDraft(p)
  applyInsert(p, { noteId: note.id, text: note.text }, d.blocks[0].id)
  const b = d.blocks[0]
  b.text = '手写'
  b.extraSources = [{ paperId: 'paper-id', page: 4, quote: '独立引文' }]
  const [row] = usesOf(p, note)
  expect(row.status).toBe('段落有改写')
  note.text = '新措辞'
  note.modified += 20
  return { p, note, d, b }
}
it('只改目标文本，保留原始引用、额外依据和送审稿', () => {
  const { p, note, d, b } = prepare()
  p.submissions.push({
    id: 'sub',
    venue: 'Venue',
    status: '已投稿',
    deadline: '',
    draftId: d.id,
    comments: [],
    snapshot: { id: 'v', title: 'title', created: 12, blocks: [structuredClone(b)] },
  })
  const [first, sent] = usesOf(p, note)
  expect(first.status).toBe('笔记已更新')
  expect(location(sent)).toMatchObject({ submitted: true, submittedBlockId: b.id, tab: 'submission' })
  expect(revise(p, note, sent, '不应写入')).toBeTruthy()
  expect(revise(p, note, first, '手写及新措辞')).toBeUndefined()
  expect(b.extraSources?.[0].page).toBe(4)
  expect(sent.block.text).toBe('手写')
  expect(usesOf(p, note)[0].status).toBe('段落有改写')
  expect(d.versions[0].blocks[0].text).toBe('手写')
})
it('跨项目、过期段落和已删除笔记均拒绝写回', () => {
  const { p, note } = prepare()
  const [row] = usesOf(p, note)
  for (const update of [
    (copy: typeof p) => {
      copy.id = 'other'
    },
    (copy: typeof p) => {
      copy.notes = []
    },
    (copy: typeof p) => {
      copy.notes[0].text = '变动'
    },
    (copy: typeof p) => {
      currentDraft(copy).blocks[0].text = '另一个版本'
    },
  ]) {
    const copy = structuredClone(p)
    update(copy)
    const before = structuredClone(copy)
    expect(revise(copy, note, row, '新内容')).toBeTruthy()
    expect(copy).toEqual(before)
  }
})
