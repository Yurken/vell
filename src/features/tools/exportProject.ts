import type { Project, Draft } from '../../shared/model'
import { draftFigures } from '../writing/figures'
import { asBib, asMarkdown, asTex, figurePath } from '../writing/shared'
import { download } from '../../shared/files'
import { downloadPackage } from './packages'
import { noteMarkdown, noteTitle } from '../notes/shared'
import { database } from '../workspace/storage'
import { packageWriter, type PutFile } from './packageWriter'
import { packageIndex, stem } from './packageIndex'

async function addDraft(
  put: PutFile,
  project: Project,
  d: Draft,
  i: number,
  folder: string,
  texOnly = false,
) {
  const prefix = folder + stem(i, d.title)
  const paths = new Map<number, string>()
  for (const [index, figure] of await draftFigures(d, texOnly ? 'tex' : 'original')) {
    const path = figurePath(index, i)
    paths.set(index, path)
    put(
      folder + path,
      Uint8Array.from(atob(figure.data.split(',')[1]), (ch) => ch.charCodeAt(0)),
    )
  }
  put(prefix + '.tex', asTex(project, d, paths))
  if (!texOnly) {
    put(prefix + '.md', asMarkdown(project, d, paths))
    put(prefix + '.bib', asBib(project, d))
  }
  return paths
}
export async function exportDraft(project: Project, d: Draft, texOnly = false) {
  const { put, finish } = packageWriter()
  await addDraft(put, project, d, 0, '', texOnly)
  return finish()
}

export async function exportTexSource(project: Project, draft: Draft) {
  if (!draft.blocks.some((block) => block.figure || block.image)) {
    download(draft.title + '.tex', asTex(project, draft), 'application/x-tex')
    return
  }
  const bytes = await exportDraft(project, draft, true)
  await downloadPackage('zip', bytes, draft.title + '-TeX')
}

export async function exportProject(project: Project, files: boolean) {
  const { put, finish } = packageWriter()
  if (files && project.papers.reduce((n, f) => n + f.size, 0) > 160 * 1024 ** 2)
    throw Error('原文超过 160 MiB。请改用备份与恢复，或取消附带 PDF。')
  put(
    '研究计划.md',
    [
      '# ' + project.name,
      project.question,
      ...(project.plans ?? []).map((x) => '## ' + x.kind + '\n\n' + x.versions[0].text),
    ].join('\n\n'),
  )
  const docs = []
  for (const [i, f] of project.papers.entries()) {
    const path = '原文/' + stem(i, f.title) + '.pdf'
    if (files) {
      const bytes = await database.readPdf(f.id)
      if (bytes.length !== f.size) throw Error('PDF 与导入时的大小不符，请重新导入。')
      put(path, bytes, f.id)
    }
    docs.push({
      id: f.id,
      title: f.title,
      authors: f.authors,
      year: f.year,
      doi: f.doi,
      bibKey: f.bibKey,
      venue: f.venue,
      tags: f.tags,
      file: files ? path : undefined,
      method: f.method,
      dataset: f.dataset,
      result: f.result,
      evidence: f.evidence,
      annotations: f.annotations,
    })
  }
  put('文献.json', JSON.stringify(docs, null, 2))
  if (project.topics?.length || project.paperVersions?.length)
    put('文献归类.json', JSON.stringify({ topics: project.topics, versions: project.paperVersions }, null, 2))
  put('候选书目.json', JSON.stringify(project.candidates ?? [], null, 2))
  put(
    '实验.json',
    JSON.stringify(
      project.runs.map(
        ({
          id,
          name,
          result,
          config,
          source,
          reported,
          revision,
          dataVersion,
          environment,
          group,
          unit,
          seed,
          sampleCount,
          interpretation,
          status,
          failure,
        }) => ({
          id,
          name,
          result,
          config,
          source,
          reported,
          revision,
          dataVersion,
          environment,
          group,
          unit,
          seed,
          sampleCount,
          interpretation,
          status,
          failure,
        }),
      ),
      null,
      2,
    ),
  )
  for (const [i, n] of project.notes.entries())
    put('笔记/' + stem(i, noteTitle(n)) + '.md', noteMarkdown(n, project.papers))
  const images: Map<number, string>[] = []
  for (const [i, d] of project.drafts.entries()) {
    const prefix = '文稿/' + stem(i, d.title)
    const paths = await addDraft(put, project, d, i, '文稿/')
    images.push(paths)
    put(
      prefix + '-出处.json',
      JSON.stringify(
        d.blocks.map(({ id, source, extraSources, web, runId, runIds, noteId, image }, index) => ({
          id,
          image: image && { id: image.id, kind: image.kind, size: image.size, file: paths.get(index) },
          source,
          extraSources,
          web,
          runId,
          runIds,
          noteId,
        })),
        null,
        2,
      ),
    )
  }
  return finish(packageIndex(project, files, images))
}
