import { useEffect, useState } from 'react'
import { parseBibliography } from './bibliography'
import type { Citation } from './types'

export async function readBibliographyFile(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error('单次最多导入 8 MiB 书目。')
  const text = await file.text().catch(() => {
    throw new Error('无法读取书目文件，请检查文件是否可用。')
  })
  if (text.includes('\uFFFD') || text.includes('\0'))
    throw new Error('书目包含无法识别的字符，请另存为 UTF-8。')
  return parseBibliography(text, /\.json$/i.test(file.name))
}

type Result = { file: File } & ({ records: Citation[]; error?: never } | { error: string; records?: never })

export function useBibliographyFile(file: File) {
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    let current = true
    async function preview() {
      if (!current) return
      try {
        if (!/\.(bib|bibtex|ris|json)$/i.test(file.name))
          throw new Error('请选择 RIS 或 BibTeX 书目，或 Zotero CSL JSON 文件。')
        const records = await readBibliographyFile(file)
        if (current) setResult({ file, records })
      } catch (cause) {
        if (current) setResult({ file, error: cause instanceof Error ? cause.message : '无法读取书目文件。' })
      }
    }
    queueMicrotask(preview)
    return () => {
      current = false
    }
  }, [file])
  return result?.file === file ? result : undefined
}
