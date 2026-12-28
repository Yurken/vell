import { useState } from 'react'
import type { Submission } from '../../shared/model'
import { database } from '../workspace/storage'
import { downloadPackage } from '../tools/packages'
import { frozenContents } from './materials'

export function FrozenMaterials({ entry }: { entry: Submission }) {
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const m = entry.sentMaterials
  const file = entry.submittedPdf
  const names = frozenContents(entry)
  if (!names.length) return null
  async function save() {
    if (busy || !file) return
    wait(true)
    fail('')
    try {
      const { zipSync, strToU8 } = await import('fflate')
      const pdf = await database.readPdf(file.id)
      if (pdf.length !== file.size) throw Error()
      const zip = zipSync({
        '送审稿.pdf': [pdf, { level: 0 }],
        ...(m?.abstract.trim() ? { '摘要.txt': strToU8(m.abstract) } : {}),
        ...(m?.letter.trim() ? { '投稿信.txt': strToU8(m.letter) } : {}),
      })
      await downloadPackage('zip', zip, entry.venue + '-第' + (entry.round ?? 1) + '轮-投稿材料')
    } catch {
      fail('无法导出投稿材料，请检查送审 PDF 和存储空间。')
    } finally {
      wait(false)
    }
  }
  return (
    <details>
      <summary>本轮投稿材料 · {names.length} 份</summary>
      <div className="stack">
        {m?.abstract.trim() && (
          <>
            <strong>摘要</strong>
            <p>{m.abstract}</p>
          </>
        )}
        {m?.letter.trim() && (
          <>
            <strong>投稿信</strong>
            <p>{m.letter}</p>
          </>
        )}
        <p className="muted">{names.join('、')}</p>
        {file ? (
          <button className="btn" disabled={busy} onClick={() => void save()}>
            {busy ? '正在导出…' : '导出投稿材料'}
          </button>
        ) : (
          <p className="muted">附上送审 PDF 后可一起导出。</p>
        )}
        {error && <div role="alert">{error}</div>}
      </div>
    </details>
  )
}
