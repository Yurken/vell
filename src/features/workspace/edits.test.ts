import { expect, it } from 'vitest'
import { currentProject, currentDraft, emptyWorkspace, newBlock, type Project } from '../../shared/model'
import { WorkspaceStore } from './store'
import { readerPosition, scrollView, writeDraft, writeNote, streamingReply, editQuestion } from './edits'
import { createPaper, newNote } from './shared'
import { indexNotes } from '../notes/links'

async function setup(init: (p: Project) => void) {
  const w = emptyWorkspace()
  init(currentProject(w))
  const store = new WorkspaceStore({
    load: async () => ({ revision: 0, data: JSON.stringify(w) }),
    save: async (r) => r + 1,
    storePdf: async () => {},
    readPdf: async () => new Uint8Array(),
  })
  await store.init()
  const get = () => currentProject(store.get().data!)
  const edit = (change: (p: Project) => void) => store.editProject(w.active, change)
  return { store, get, edit }
}

it('only the edited paragraph and reopened review change, leaving both the previous state and sent round intact', async () => {
  const { store, get, edit } = await setup((p) => {
    const d = currentDraft(p)
    d.blocks = [newBlock('初稿'), newBlock('其他段落')]
    p.review = { submissionId: 's', commentId: 'c', filter: 'resolved' }
    const c = { id: 'c', text: '澄清', reply: '已改', resolved: true, blockId: d.blocks[0].id }
    const s = {
      id: 's',
      venue: 'J',
      deadline: '',
      status: '返修' as const,
      draftId: d.id,
      comments: [c],
      previousId: 'prior',
    }
    p.submissions = [{ ...s, id: 'prior', previousId: undefined }, s]
  })
  const prev = get()
  const d = currentDraft(prev)
  const input = { blockId: d.blocks[0].id, offset: 2, text: '二稿' }
  edit(writeDraft(d.id, input))
  const next = get()
  expect(prev.submissions.map((s) => s.comments[0].resolved)).toEqual([true, true])
  expect(next.submissions.map((s) => s.comments[0].resolved)).toEqual([true, false])
  expect(prev.review?.filter).toBe('resolved')
  expect(next.review?.filter).toBe('all')
  expect(next.submissions[1].comments[0].reviewed?.paragraph).toBe('初稿')
  expect(d.blocks[0].text).toBe('初稿')
  expect(currentDraft(next).blocks[0].text).toBe('二稿')
  expect(currentDraft(next).blocks[1]).toBe(d.blocks[1])
  expect(currentDraft(next).versions).toBe(d.versions)
  for (const name of ['papers', 'runs', 'notes', 'messages'] as const) expect(next[name]).toBe(prev[name])
  edit(writeDraft(d.id, { ...input, offset: 3, text: '二稿。' }))
  edit((p) => {
    store.draftHistory.travel(p, 'undo')
  })
  expect(currentDraft(get()).blocks[0].text).toBe('初稿')
  expect(currentDraft(next).blocks[0].text).toBe('二稿')
  await store.flush()
})
it('separates split, peek and normal reader positions across saves', async () => {
  const { store, get, edit } = await setup((p) => {
    p.view = 'pdf:a'
    p.papers = [createPaper('a', 'a.pdf', 100), createPaper('b', 'b.pdf', 100)]
    p.split = { paperId: 'a', page: 5, zoom: 100, scroll: 0, focus: { paperId: 'a', page: 5, quote: '标题' } }
  })
  const prev = get()
  edit(readerPosition('a', true, { page: 7 }))
  edit(readerPosition('a', false, { scroll: 0.5 }))
  edit(scrollView('write', 444))
  expect(get().split?.focus).toBeUndefined()
  expect(get().split?.page).toBe(7)
  expect(prev.split?.focus?.quote).toBe('标题')
  expect(prev.papers[0].scroll).toBe(0)
  expect(get().papers[0].scroll).toBe(0.5)
  expect(get().papers[1]).toBe(prev.papers[1])
  expect(get().drafts).toBe(prev.drafts)
  expect(prev.scrolls.write).not.toBe(444)
  edit((p) => {
    p.peek = p.split
  })
  const before = get()
  edit(readerPosition('a', false, { page: 9 }))
  expect(get().peek?.page).toBe(9)
  expect(get().split?.page).toBe(7)
  expect(before.peek?.page).toBe(7)
  await store.flush()
})
it('typing and a rename isolate backlinks and version history while indexing tags from the new body', async () => {
  const { store, get, edit } = await setup((p) => {
    p.notes = [newNote('# 旧名'), newNote('[[旧名]]'), newNote('不相关')]
  })
  const old = get(),
    first = old.notes[0]
  edit(writeNote(first.id, '# 新名\n#标签', indexNotes(old.notes), true))
  const renamed = get()
  expect(renamed.notes[1].wikiTargets?.[0].noteId).toBe(first.id)
  expect(renamed.notes[2]).toBe(old.notes[2])
  expect(first.versions).toBeUndefined()
  expect(old.notes[1].wikiTargets).toBeUndefined()
  const parse = indexNotes(renamed.notes)
  edit(writeNote(first.id, '# 新名\n新的内容', parse, false))
  expect(indexNotes(get().notes).parsed.get(first.id)?.tags.size).toBe(0)
  expect(get().notes[1]).toBe(renamed.notes[1])
  expect(get().notes[0].versions?.[0].text).toBe('# 旧名')
  await store.flush()
})
it('streaming cannot mutate unrelated chat or issue an update to another session', async () => {
  const { store, edit, get } = await setup((p) => {
    p.messages = [
      { id: 'x', question: 'q', answer: '', tools: ['t'], busy: false },
      { id: 'y', question: 'q', answer: '' },
    ]
  })
  edit((p) => {
    p.messages[0].busy = true
  })
  const before = get()
  edit(editQuestion('下一句'))
  edit(
    streamingReply('wrong', 'x', (m) => {
      m.answer = '错误'
    }),
  )
  expect(get().messages).toBe(before.messages)
  edit(
    streamingReply(before.sessionId, 'x', (m) => {
      m.answer += '回复'
      m.tools!.push('s')
    }),
  )
  expect(before.messages[0].answer).toBe('')
  expect(before.messages[0].tools).toEqual(['t'])
  expect(get().messages[1]).toBe(before.messages[1])
  expect(get().messages[0].answer).toBe('回复')
  expect(get().assistantDraft).toBe('下一句')
  await store.flush()
})

it('preserves immutable reference pages, history, filters and sorting across navigation', async () => {
  const { store, get, edit } = await setup((p) => {
    p.papers = [createPaper('a', 'paper.pdf', 10)]
    p.libraryPage = { papers: 'a', left: 10 }
    p.librarySort = 'author'
    p.filter = 'paper'
    p.libraryFilter = 'full'
    p.view = 'papers'
    p.tabs = ['papers']
  })
  const { currentLocation } = await import('./shared')
  const { changeLocation, followHistory } = await import('./edits')
  const initial = get()
  edit(changeLocation({ tab: 'pdf:a', page: 6, scroll: 0.8 }, currentLocation(initial)))
  const opened = get()
  expect(opened.papers[0].page).toBe(6)
  expect(initial.papers[0].page).toBe(1)
  expect(initial.tabs).toEqual(['papers'])
  expect(initial.history).toBeUndefined()
  expect(initial.notes).toBe(opened.notes)
  edit((p) => {
    p.libraryPage = { matrix: 'a', left: 92 }
    p.filter = ''
    p.librarySort = 'default'
  })
  edit(followHistory('back', () => {}))
  const restored = get()
  expect(restored.filter).toBe('paper')
  expect(restored.librarySort).toBe('author')
  expect(restored.libraryPage).toEqual({ papers: 'a', matrix: 'a', left: 92 })
  expect(initial.libraryPage).toEqual({ papers: 'a', left: 10 })
  expect(opened.history?.back).toHaveLength(1)
  edit(followHistory('forward', () => {}))
  expect(restored.history?.forward).toHaveLength(1)
  expect(get().view).toBe('pdf:a')
  expect(get().papers[0].page).toBe(6)
  await store.flush()
})
