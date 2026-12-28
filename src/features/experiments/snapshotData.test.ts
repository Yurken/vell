import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { emptyWorkspace, type CodeSnapshot } from '../../shared/model'
import { copies, decodeManifest, manifest } from '../backup/shared'
import { projectMaterials } from '../assistant/shared'
import { analysisRequest, comparisonCSV } from './comparisonData'
import { parseRunSheet, runInputs } from './shared'
import { compareFiles, fileLimit, validPath, validSnapshots } from './snapshotData'
import { compareLines } from './snapshotDiff'

const file = (path = 'src/main.py', text = 'print("local-only")\n') => ({
  path,
  text,
  sha256: createHash('sha256').update(text).digest('hex'),
})
const snapshot = (id = 'v1', files = [file()]): CodeSnapshot => ({ id, files, name: '快照' + id, created: 1 })

describe('代码快照', () => {
  it('限定相对文本路径，拒绝隐藏文件、凭据、设备、依赖及路径穿越', () => {
    expect(validPath('代码/run_01/参数 (2).yaml')).toBe(true)
    for (const path of [
      '../data.csv',
      '/root/code.py',
      'x/../code.py',
      'x//data.py',
      'C:/file.log',
      '.git/log.txt',
      'logs/.tmp.log',
      'x\\data.txt',
      'file.log:stream.md',
      'LPT1.csv',
      'config/passwords.cfg',
      'api_key.txt',
      'token.json',
      'node_modules/api.ts',
      'private/config.json',
      'a.exe',
      'a.pdf',
      'x/\u202efile.py',
      'x/'.repeat(10) + 'x.py',
    ])
      expect(validPath(path), path).toBe(false)
  })

  it('校验结构、重复路径、文件字节数及项目总量', () => {
    const limitFile = file('run.log', 'a'.repeat(fileLimit))
    expect(validSnapshots([snapshot()])).toBe(true)
    for (const value of [
      null,
      {},
      [null],
      [{ ...snapshot(), created: 'bad' }],
      [snapshot(), snapshot()],
      [snapshot('a', [file(), file('src/Main.py')])],
      [snapshot('a', [{ ...file(), sha256: 'invalid' }])],
      [snapshot('a', [file('log.txt', '测'.repeat(fileLimit / 2))])],
      [snapshot('a', [file('a.py', 'a\0b')])],
      [
        snapshot(
          'a',
          Array.from({ length: 41 }, (_, i) => file(i + '.py')),
        ),
      ],
      [
        snapshot(
          'a',
          Array.from({ length: 9 }, (_, i) => ({ ...limitFile, path: i + '.log' })),
        ),
      ],
      Array.from({ length: 65 }, (_, i) => snapshot('v' + i, [limitFile])),
    ])
      expect(validSnapshots(value)).toBe(false)
  })

  it('区分新增、删除、修改和相同文件，比较文本避免只依赖摘要', () => {
    const base = snapshot('a', [file(), file('a.py'), file('b.py')])
    const next = snapshot('b', [file('b.py'), file('c.py'), { ...file(), text: 'changed' }])
    expect(compareFiles(next, base).map(({ path, status }) => [path, status])).toEqual([
      ['a.py', '删除'],
      ['b.py', '相同'],
      ['c.py', '新增'],
      ['src/main.py', '修改'],
    ])
  })

  it('按行标记增删，保留原行及换行符差异，大日志也能显示', () => {
    const diff = compareLines('a\nx\nb\ny\nc\n', 'a\nX\nb\nY\nc\n')
    expect(diff.map((line) => line.kind)).toEqual(['same', 'remove', 'add', 'same', 'remove', 'add', 'same'])
    expect(diff[2].text).toBe('+ X\n')
    expect(compareLines('12\r\n', '12\n').map((x) => x.kind)).toEqual(['remove', 'add'])
    const large = compareLines('a\n'.repeat(1200), 'b\n'.repeat(1200))
    expect(large.map((line) => line.kind)).toEqual(['remove', 'add'])
    expect(large[0].text).toBe('− a\n'.repeat(1200))
  })

  it('快照与导入的每条实验记录一同备份和恢复，私有代码不会进入助手或对比表', () => {
    const original = emptyWorkspace()
    const p = original.projects[0]
    p.codeSnapshots = [snapshot()]
    const sheet = { ...parseRunSheet('score.csv', 'run,acc\nA,0.8\nB,0.9'), codeSnapshotId: 'v1' }
    p.runs = runInputs(sheet, 0, [1]).map((run, i) => ({ ...run, id: 'r' + i, created: 1 }))
    const recovered = copies(original, decodeManifest(manifest(original))).projects[0]
    expect(recovered.codeSnapshots).toEqual(p.codeSnapshots)
    expect(recovered.runs.map((run) => run.codeSnapshotId)).toEqual(['v1', 'v1'])
    for (const value of [
      analysisRequest(recovered.runs),
      comparisonCSV(recovered.runs),
      projectMaterials(recovered),
    ]) {
      expect(JSON.stringify(value)).not.toContain('local-only')
      expect(JSON.stringify(value)).not.toContain('src/main.py')
    }
    p.runs[0].codeSnapshotId = 'unknown'
    expect(() => manifest(original)).toThrow()
  })
})
