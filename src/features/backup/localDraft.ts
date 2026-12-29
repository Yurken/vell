import { readAttachment } from '../attachments/files'
import { database } from '../workspace/storage'
import { decodeManifest, MAX_MANIFEST, type Archive } from './shared'
import { collectFiles, inventory, type FileEntry } from './inventory'
import { checkFile } from './archive'

// Old exports include connection profiles and machine-specific settings. Never restore them.
export async function loadDraft(file: Blob): Promise<Archive> {
  if (file.size > MAX_MANIFEST) throw Error('草稿超过 64 MiB。请使用 Vell 备份。')
  try {
    const { schema, active, projects } = JSON.parse(await file.text())
    if (schema !== 1 || !Array.isArray(projects)) throw Error()
    return decodeManifest(JSON.stringify({ ...collectFiles(projects), created: 0, active, projects }))
  } catch {
    throw Error('无法识别工作区草稿。请选择 Vell 导出的 JSON 文件。')
  }
}

async function verifyLocal(f: FileEntry) {
  if (f.kind === 'png') await readAttachment({ ...f, kind: 'png', name: '附件.png' })
  else await checkFile(new Uint8Array(await database.readPdf(f.id)), f.id, f.size)
}

export async function selectedDraft(
  archive: Archive,
  ids: string[],
  signal: AbortSignal,
  progress: (n: number, count: number) => void,
  verify = verifyLocal,
) {
  const chosen = new Set(ids)
  const projects = archive.projects.filter((p) => chosen.has(p.id))
  if (!projects.length) throw Error('请选择要恢复的项目。')
  const files = inventory(projects)
  let done = 0
  for (const file of files) {
    if (signal.aborted) return
    progress(done, files.length)
    try {
      await verify(file)
    } catch {
      if (signal.aborted) return
      const title = projects
        .flatMap((p) => [...p.papers, ...(p.removedPapers ?? []).map((x) => x.paper)])
        .find((p) => p.id === file.id)?.title
      const name = title
        ? '《' + title + '》'
        : (file.kind === 'png' ? '图片 ' : 'PDF ') + file.id.slice(0, 10)
      throw Error(name + '缺失或校验失败。请在保留原件的设备上恢复，或选择其他项目。')
    }
    done++
  }
  if (signal.aborted) return
  return { projects, active: chosen.has(archive.active) ? archive.active : projects[0].id }
}
