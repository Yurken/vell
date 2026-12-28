import { checksums, readList, sha256 } from './packageFormat'
import { directory, readPart } from './packageReader'

export type FileCheck = { path: string; status: '一致' | '缺失' | '已变更' | '损坏' | '清单外' }
export type PackageReport = { files: FileCheck[]; fingerprint: string }

export async function checkPackage(
  file: Blob,
  progress?: (done: number, total: number) => void,
): Promise<PackageReport> {
  const parts = await directory(file)
  const list = parts.get(checksums)
  if (!list) throw Error('未找到 SHA256SUMS 清单。旧版资料包请重新导出后核对。')
  const data = await readPart(file, list)
  if (!data) throw Error('SHA256SUMS 清单损坏，无法核对文件。')
  const expected = readList(data)
  const files: FileCheck[] = []
  parts.delete(checksums)
  let done = 0
  for (const [path, hash] of expected) {
    if (done % 16 === 0) progress?.(done, expected.size)
    const entry = parts.get(path)
    if (!entry) files.push({ path, status: '缺失' })
    else {
      parts.delete(path)
      const bytes = await readPart(file, entry)
      const status = !bytes ? '损坏' : (await sha256(bytes)) === hash ? '一致' : '已变更'
      files.push({ path, status })
    }
    done++
  }
  // List extras as inert filenames only, never open their data or follow links.
  for (const path of parts.keys()) files.push({ path, status: '清单外' })
  files.sort((a, b) => Number(a.status === '一致') - Number(b.status === '一致'))
  return { files, fingerprint: await sha256(data) }
}
