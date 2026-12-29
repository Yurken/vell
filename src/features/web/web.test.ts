import { asTex, asBib } from '../writing/texWriter'
import { expect, it } from 'vitest'
import { emptyWorkspace, currentDraft, currentProject, type WebExcerpt } from '../../shared/model'
import { manifest, decodeManifest } from '../backup/shared'
import { newNote } from '../workspace/shared'
import { noteMarkdown } from '../notes/shared'
import { applyInsert, asMarkdown, makeSnapshot, restoreDraft, references } from '../writing/shared'
import { submittedMarkdown } from '../submission/shared'
import { links } from '../research/shared'
import { extractPage } from './extractPage'
import { publicAddress } from './address'

it('prefers article text, canonical public paths, and publication metadata', () => {
  const page = extractPage(
    '<link rel=canonical href="https://journal.example/docs?q=secret#view"><meta name=citation_title content="记录"><meta name=citation_author content="A"><meta name=citation_author content="B"><meta name=citation_date content="2024-10-20"><meta name=citation_doi content="https://doi.org/10.1/p"><nav>错误来源</nav><main><article><p>10 &gt; 5</p><form>表单</form><script>bad()</script><iframe src=foo></iframe><p hidden>bad</p><aside>X</aside><p aria-hidden=true>Y</p><p>last</p></article><footer>分享</footer></main>',
  )
  expect(page).toMatchObject({
    url: 'https://journal.example/docs',
    year: '2024',
    authors: 'A and B',
    title: '记录',
    doi: '10.1/p',
    text: '10 > 5\n\nlast',
  })
  expect(
    extractPage(
      '<link rel=canonical href="https://wrong.example"><article>hello</article>',
      'https://arxiv.org/abs/1234.12345',
    ).url,
  ).toBe('https://arxiv.org/abs/1234.12345')
  expect(() => extractPage('<body><script>nothing()</script></body>')).toThrow(/正文/)
  expect(() => extractPage('x'.repeat(2 * 1024 ** 2 + 1))).toThrow(/2 MiB/)
})
it('removes secrets and rejects credentials/local address literals', () => {
  for (const url of [
    'http://example.org/',
    'file:///Users/me',
    'https://localhost',
    'https://192.168.1.2',
    'https://[::1]/',
    'https://user:pwd@example.org',
    'https://example.org:9000',
    'javascript://example.org',
  ])
    expect(publicAddress(url)).toBe('')
  expect(publicAddress('https://openreview.net/forum?id=Ok_1&token=secret')).toBe(
    'https://openreview.net/forum?id=Ok_1',
  )
})
it('retains reviewed excerpts across editing, removing notes, archive, restore and export', () => {
  const w = emptyWorkspace(),
    p = currentProject(w),
    d = currentDraft(p)
  const web: WebExcerpt = {
    id: 'web-1234',
    title: 'A & B',
    url: 'https://journal.example/a_b',
    accessed: '2026-08-09',
    quote: '完整的初始原句',
    authors: 'Ada',
    year: '2026',
    doi: '',
  }
  const n = newNote('审阅后保留的段落')
  n.web = web
  p.notes.unshift(n)
  expect(noteMarkdown(n, [])).toContain('> 完整的初始原句')
  expect(applyInsert(p, { text: n.text, noteId: n.id }, d.blocks[0].id)).toBe(true)
  expect(links(p).filter((r) => r.web)).toHaveLength(2)
  const version = makeSnapshot(d, p)
  d.versions.unshift(version)
  web.title = '已修改'
  p.notes = []
  const saved = decodeManifest(manifest(w)).projects[0]
  const copy = restoreDraft(saved.drafts[0].versions[0])
  expect(copy.blocks[0].web?.quote).toBe('完整的初始原句')
  expect(references(saved, copy)[0]).not.toHaveProperty('quote')
  expect(asTex(saved, copy)).toContain('\\cite{refweb1234}')
  expect(asTex(saved, copy)).not.toContain('p.~')
  expect(asBib(saved, copy)).toContain('urldate = {2026-08-09}')
  for (const output of [asMarkdown(saved, copy), submittedMarkdown(version)]) {
    expect(output).toContain('A & B')
    expect(output).toContain(web.url)
    expect(output).not.toContain(web.quote)
  }
})
