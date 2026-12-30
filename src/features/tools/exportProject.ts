import type { Project, Draft } from '../../shared/model'
import { draftFigures } from '../writing/figures'
import { figurePath } from '../writing/shared'
import { asBib, asTex } from '../writing/texWriter'
import { checkTexProject } from '../writing/texFiles'
import { download } from '../../shared/files'
import { downloadPackage } from './packages'
import { noteMarkdown } from '../notes/shared'
import { database } from '../workspace/storage'
import { packageWriter, type PutFile } from './packageWriter'
import { packageIndex, packageNoteTitle, stem } from './packageIndex'
import { originalLimit, packageScope, type PackageOptions } from './packageScope'
import {
  candidateFields,
  groupFields,
  paperFields,
  runFields,
  sourceFields,
  webFields,
} from './packageFields'

async function addDraft(
  put: PutFile,
  project: Project,
  d: Draft,
  i: number,
  folder: string,
  texOnly = false,
) {
  const prefix = folder + stem(i, d.title)
  const files = d.texProject
  const root = files && folder ? prefix + '/' : folder
  if (files) checkTexProject(files)
  const paths = new Map<number, string>()
  for (const [index, figure] of await draftFigures(d, texOnly ? 'tex' : 'original')) {
    const path = figurePath(index, i)
    paths.set(index, path)
    put(
      root + path,
      Uint8Array.from(atob(figure.data.split(',')[1]), (ch) => ch.charCodeAt(0)),
    )
  }
  put(files ? root + files.main : prefix + '.tex', asTex(project, d, paths))
  for (const file of files?.files ?? []) put(root + file.name, file.text)
  if (!texOnly) {
    let bib = prefix + '.bib'
    if (files && !folder) {
      const names = new Set(files.files.map((f) => f.name.toLowerCase().split('/')[0]))
      bib = 'vell.bib'
      for (let n = 2; names.has(bib); n++) bib = 'vell-' + n + '.bib'
    }
    put(bib, asBib(project, d))
  }
  return paths
}
export async function exportDraft(project: Project, d: Draft, texOnly = false) {
  const { put, finish } = packageWriter()
  await addDraft(put, project, d, 0, '', texOnly)
  return finish()
}

export async function exportTexSource(project: Project, draft: Draft) {
  if (!draft.texProject?.files.length && !draft.blocks.some((block) => block.figure || block.image)) {
    download(draft.texProject?.main ?? draft.title + '.tex', asTex(project, draft), 'application/x-tex')
    return
  }
  const bytes = await exportDraft(project, draft, true)
  await downloadPackage('zip', bytes, draft.title + '-TeX')
}

export async function exportProject(project: Project, options: PackageOptions | boolean) {
  const scope = packageScope(project, options)
  const { put, finish } = packageWriter()
  if (scope.originals && scope.bytes > originalLimit)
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
    const path = 'Papers/' + stem(i, f.title) + '.pdf'
    if (scope.originals) {
      const bytes = await database.readPdf(f.id)
      if (bytes.length !== f.size) throw Error('PDF 与导入时的大小不符，请重新导入。')
      put(path, bytes, f.id)
    }
    docs.push(paperFields(f, scope, path))
  }
  put('文献.json', JSON.stringify(docs, null, 2))
  if (scope.classification) put('文献归类.json', JSON.stringify(groupFields(project), null, 2))
  const candidates = (project.candidates ?? []).map((entry) => candidateFields(entry, scope))
  put('候选书目.json', JSON.stringify(candidates, null, 2))
  put(
    '实验.json',
    JSON.stringify(
      project.runs.map((run) => runFields(run, scope)),
      null,
      2,
    ),
  )
  for (const [i, n] of project.notes.entries())
    put('Notes/' + stem(i, packageNoteTitle(n)) + '.md', noteMarkdown(n, project.papers))
  const images: Map<number, string>[] = []
  for (const [i, d] of project.drafts.entries()) {
    const prefix = 'Drafts/' + stem(i, d.title)
    const paths = await addDraft(put, project, d, i, 'Drafts/')
    images.push(paths)
    put(
      prefix + '-出处.json',
      JSON.stringify(
        d.blocks.map(({ id, source, extraSources, web, runId, runIds, noteId, image }, index) => ({
          id,
          image: image && { id: image.id, kind: image.kind, size: image.size, file: paths.get(index) },
          source: sourceFields(source),
          extraSources: extraSources?.map(sourceFields),
          web: webFields(web),
          runId,
          runIds,
          noteId,
        })),
        null,
        2,
      ),
    )
  }
  return finish(packageIndex(project, scope, images))
}
