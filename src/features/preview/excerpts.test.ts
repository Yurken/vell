import { expect, it } from 'vitest'
import { createProject, emptyWorkspace } from '../../shared/model'
import { newNote } from '../workspace/shared'
import { needsChoice, indexNotes } from '../notes/links'
import { appendExcerpt, checkExcerpts, translationPrompt, type Excerpt } from './excerpts'
import { retainAt } from './retain'

const phrase = 'Stable pH 7.0'
const selection = { paperId: 'ephemeral', page: 2, start: 0, end: phrase.length, quote: phrase }
const original = { source: selection }
const translation: Excerpt = {
  source: selection,
  translation: { language: '中文', text: '酸碱度稳定在 7.0' },
}
const pdf = { id: 'f'.repeat(64), name: 'saved.pdf', size: 122 }
const position = { page: 2, zoom: 115 }

it('keeps exact selections and their translations distinct without repeating the same note', () => {
  const list = appendExcerpt([], original)
  expect(appendExcerpt(list, { source: { ...selection } })).toBe(list)
  const both = appendExcerpt(list, translation)
  expect(both).toEqual([original, translation])
  expect(appendExcerpt(both, translation)).toBe(both)
  const other = appendExcerpt(both, { source: { ...selection, page: 3 } })
  expect(other).toHaveLength(3)
})
it('checks only selected pages, rejects changed spans and never guesses a missing anchor', async () => {
  const pages: number[] = []
  const read = async (n: number) => {
    pages.push(n)
    return phrase
  }
  await checkExcerpts([translation, original], 'ephemeral', 4, read)
  expect(pages).toEqual([2])
  for (const changed of [
    { page: 0 },
    { page: 5 },
    { start: 1 },
    { end: 100 },
    { start: undefined },
    { paperId: 'new-file' },
    { quote: 'Stable pH 7.1' },
    { textRegion: true },
    { rect: { x: 0, y: 0, w: 1, h: 1 } },
  ]) {
    await expect(
      checkExcerpts([{ source: { ...selection, ...changed } }], 'ephemeral', 4, read),
    ).rejects.toThrow('无法核对')
  }
  await expect(checkExcerpts([original], 'ephemeral', 4, async () => '')).rejects.toThrow()
})
it('retains only checked items in the chosen project with a permanent anchor and no history', () => {
  const w = emptyWorkspace()
  const before = structuredClone(w.projects[0])
  const target = createProject('目标')
  w.projects.push(target)
  retainAt(w, pdf, position, { id: target.id }, [translation])
  expect(w.active).toBe(target.id)
  expect(w.projects[0]).toEqual(before)
  expect(target.notes[0]).toMatchObject({
    text: translation.translation!.text,
    source: { ...selection, paperId: pdf.id },
  })
  expect(target.messages).toHaveLength(0)
  expect(JSON.stringify(w)).not.toContain('ephemeral')
  target.papers[0].title = '本地修订'
  retainAt(w, pdf, position, { id: target.id }, [translation, original, original])
  expect(target.notes).toHaveLength(2)
  expect(target.papers).toHaveLength(1)
  expect(target.papers[0].title).toBe('本地修订')
  expect(selection.paperId).toBe('ephemeral')
})
it('does not bind link-looking text produced by the model to local project notes', () => {
  const w = emptyWorkspace()
  const p = w.projects[0]
  p.notes.push(newNote('# 私有笔记'))
  retainAt(w, pdf, position, { id: p.id }, [
    { source: selection, translation: { language: '中文', text: '内容 [[私有笔记]]' } },
  ])
  expect(needsChoice(p.notes[0], '私有笔记')).toBe(true)
  expect(indexNotes(p.notes).resolve(p.notes[0], '私有笔记')).toEqual([])
})
it('the translation instruction contains only the chosen language and excerpt', () => {
  const prompt = translationPrompt(phrase, '西班牙语')
  expect(prompt).toContain('西班牙语')
  expect(prompt.split('\n\n').at(-1)).toBe(phrase)
  expect(prompt).not.toMatch(/ephemeral|saved.pdf/)
})
