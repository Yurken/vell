import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { checkPackage } from './checkPackage'
import {
  checksums,
  malformed,
  maxFiles,
  maxList,
  maxPart,
  maxZip,
  required,
  sha256,
  tooLarge,
  tooMany,
  unsafePath,
  unsupported,
} from './packageFormat'

const archive = (data: Uint8Array) => new Blob([Uint8Array.from(data)])
async function fixture(extra: string[] = []) {
  const files: Record<string, Uint8Array> = {}
  const lines: string[] = []
  for (const name of [...required, ...extra]) {
    const data = strToU8('内容 ' + name + '\n' + 'A'.repeat(8192))
    files[name] = data
    lines.push((await sha256(data)) + '  ' + name + '\n')
  }
  const list = lines.join('')
  files[checksums] = strToU8(list)
  return { files, list }
}

it('核验英文目录下的中文文件名和文稿插图', async () => {
  const paths = ['Papers/1-论文.pdf', 'Notes/1-摘录.md', 'Drafts/1-初稿.md', 'Drafts/figures/1-1.png']
  const { files } = await fixture(paths)
  const report = await checkPackage(archive(zipSync(files)))
  expect(report.files).toEqual([...required, ...paths].map((path) => ({ path, status: '一致' })))
})

function headers(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - 22
  const central = view.getUint32(end + 16, true)
  const local = view.getUint32(central + 42, true)
  function setSize(size: number) {
    view.setUint32(central + 24, size, true)
    view.setUint32(local + 22, size, true)
  }
  return { view, end, central, local, setSize }
}

it('逐项报告缺失、已变更、损坏与清单外文件', async () => {
  const { files } = await fixture()
  delete files['实验.json']
  files['候选书目.json'] = strToU8('已修改')
  files['额外.html'] = strToU8('<iframe src="https://untrusted.invalid"></iframe>')
  const zip = zipSync(files, { level: 0 })
  const data = Buffer.from(zip).indexOf(files['研究计划.md'])
  expect(data).toBeGreaterThan(0)
  zip[data] ^= 1
  const report = await checkPackage(archive(zip))
  expect(report.files.slice(0, 4)).toEqual([
    { path: '研究计划.md', status: '损坏' },
    { path: '候选书目.json', status: '已变更' },
    { path: '实验.json', status: '缺失' },
    { path: '额外.html', status: '清单外' },
  ])
  expect(report.files[4]).toEqual({ path: 'README.md', status: '一致' })
})

it('拒绝缺失、不合法、重复或损坏的清单', async () => {
  const { files, list } = await fixture()
  const zip = zipSync(files, { level: 0 })
  const data = Buffer.from(zip).indexOf(files[checksums])
  expect(data).toBeGreaterThan(0)
  zip[data] ^= 1
  await expect(checkPackage(archive(zip))).rejects.toThrow('清单损坏')
  delete files[checksums]
  await expect(checkPackage(archive(zipSync(files)))).rejects.toThrow('未找到 SHA256SUMS')
  for (const invalid of [
    list.slice(list.indexOf('\n') + 1),
    list + list,
    list.replace('实验.json', '../x'),
    list.slice(1),
    list + '1'.repeat(64) + '  unsafe.html\n',
  ]) {
    files[checksums] = strToU8(invalid)
    await expect(checkPackage(archive(zipSync(files)))).rejects.toThrow(malformed)
  }
})

it('拒绝越界、设备名、大小写或 Unicode 别名和目录冲突', async () => {
  const { files } = await fixture()
  for (const paths of [
    ['../x'],
    ['/x'],
    ['C:/x'],
    ['x\\y'],
    ['a/..'],
    ['NUL.txt'],
    ['a', 'a/b'],
    ['A/é', 'a/e\u0301'],
    ['README.MD'],
    ['a\u202e.exe'],
  ]) {
    const extra = Object.fromEntries(paths.map((path) => [path, strToU8('')]))
    await expect(checkPackage(archive(zipSync({ ...files, ...extra })))).rejects.toThrow(unsafePath)
  }
})

it('拒绝符号链接、加密、重叠、截断或头部路径不一致的 ZIP', async () => {
  const { files } = await fixture()
  const original = zipSync(files)
  const { local, central } = headers(original)
  for (const change of [
    (v: DataView) => v.setUint32(central + 38, 0xa1ff0000, true),
    (v: DataView) => v.setUint16(central + 8, 1, true),
    (v: DataView) => v.setUint32(central + 42, 1, true),
    (v: DataView) => v.setUint8(local + 30, 0x20),
    (v: DataView) => v.setUint16(local + 28, 1, true),
  ]) {
    const zip = original.slice()
    change(headers(zip).view)
    await expect(checkPackage(archive(zip))).rejects.toThrow(unsupported)
  }
  await expect(checkPackage(archive(original.slice(0, 20)))).rejects.toThrow(unsupported)
  await expect(checkPackage(archive(original.slice(0, -1)))).rejects.toThrow()
})

it('限制包体积、条目数、清单、单件声明、累积上限和实际解压字节数', async () => {
  const { files } = await fixture()
  await expect(checkPackage({ size: maxZip + 1 } as Blob)).rejects.toThrow(tooLarge)
  const original = zipSync(files)
  const many = original.slice()
  const { view, end } = headers(many)
  view.setUint16(end + 10, maxFiles + 1, true)
  await expect(checkPackage(archive(many))).rejects.toThrow(tooMany)
  const list = zipSync({ [checksums]: files[checksums] })
  headers(list).setSize(maxList + 1)
  await expect(checkPackage(archive(list))).rejects.toThrow('清单超过')
  const large = original.slice()
  headers(large).setSize(maxPart + 1)
  await expect(checkPackage(archive(large))).rejects.toThrow(tooLarge)
  const sum = original.slice()
  const h = headers(sum)
  const next = h.central + 46 + h.view.getUint16(h.central + 28, true)
  h.setSize(maxPart)
  h.view.setUint32(next + 24, maxPart, true)
  await expect(checkPackage(archive(sum))).rejects.toThrow(tooLarge)
  const small = original.slice()
  headers(small).setSize(1)
  await expect(checkPackage(archive(small))).rejects.toThrow('实际解压内容超过')
})
