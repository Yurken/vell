import { FileButton } from '../../shared/FileButton'
import { useInitialFile } from '../imports/useInitialFile'
import { useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import { CaptureTarget } from '../workspace/CaptureTarget'
import type { useCaptureTarget } from '../workspace/useCaptureTarget'
import { uid, type WebExcerpt } from '../../shared/model'
import { publicAddress } from './address'

type Props = {
  target?: ReturnType<typeof useCaptureTarget>
  accept?: (url: string) => boolean
  file?: File
  initial: string
  onBack: () => void
  save: (source: WebExcerpt) => void
}
const empty = { title: '', authors: '', doi: '', year: '' }

export function WebClip({ file: dropped, initial, onBack, save, accept, target }: Props) {
  const initialURL = publicAddress(initial)
  const [url, setURL] = useState(initialURL ? initial.trim() : '')
  const [meta, update] = useState(empty)
  const [body, set] = useState(initialURL ? '' : initial)
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const [reading, wait] = useState(false)
  const busy = reading || !!target?.busy
  const [initialPreview, remember] = useState(() => ({ url, body, meta }))
  const [local, mark] = useState(false)
  const [truncated, limit] = useState(false)
  const [replace, choose] = useState<File>()
  const area = useRef<HTMLTextAreaElement>(null)
  const address = publicAddress(url)
  const allowed = !accept || accept(address)
  const enabled =
    allowed &&
    !!(meta.title.trim() && body.trim() && body.length <= 40000 && (address || (local && !url.trim())))
  function change(text: string) {
    choose(undefined)
    setURL(text)
    ask(false)
    fail('')
  }
  async function read(file?: File) {
    if (busy) return
    fail('')
    choose(undefined)
    ask(false)
    wait(true)
    try {
      if (file && file.size > 2 * 1024 ** 2) throw Error('网页超过 2 MiB，请直接粘贴所需段落。')
      if (!file && (!address || !allowed)) throw Error('请核对网址。')
      const source = file
        ? new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        : await invoke<string>('read_public_page', { url: address })
      const { extractPage } = await import('./extractPage')
      const parsed = extractPage(source, file ? '' : address)
      if (accept && !accept(parsed.url)) {
        if (!file || parsed.url || !allowed) throw Error('导入的页面与所选专利不一致。')
        parsed.url = address
      }
      setURL(parsed.url)
      mark(!!file)
      const fields = {
        title: parsed.title || file?.name.replace(/\.html?$/i, '') || '',
        year: parsed.year,
        authors: parsed.authors,
        doi: parsed.doi,
      }
      if (file && file === dropped) remember({ url: parsed.url, meta: fields, body: parsed.text })
      update(fields)
      set(parsed.text)
      limit(parsed.truncated)
    } catch (e) {
      fail(
        typeof e === 'string'
          ? e
          : e instanceof TypeError
            ? '请使用 UTF-8 编码的网页或粘贴正文。'
            : e instanceof Error
              ? e.message
              : '无法读取网页。',
      )
    } finally {
      wait(false)
    }
  }
  useInitialFile(dropped, read)
  function selected() {
    const el = area.current
    if (!el || el.selectionStart === el.selectionEnd) {
      fail('请先在正文中选中要保留的片段。')
      return
    }
    set(body.slice(el.selectionStart, el.selectionEnd).trim())
    fail('')
    limit(false)
  }
  function field(key: keyof typeof empty, label: string, max: number) {
    return (
      <label className="fill">
        {label}
        <input
          className="field"
          disabled={busy}
          value={meta[key]}
          maxLength={max}
          onChange={(e) => update({ ...meta, [key]: e.target.value })}
        />
      </label>
    )
  }
  const modified =
    url !== initialPreview.url ||
    body !== initialPreview.body ||
    meta !== initialPreview.meta ||
    !!target?.choice.name
  const guarded = !!target && modified && !target.busy
  return (
    <TaskPanel
      title="网页摘录"
      onClose={() => {
        if (!target?.busy) onBack()
      }}
      draft={guarded ? 'changed' : ''}
      baseline=""
    >
      {target && <CaptureTarget target={target} />}
      <div className="row wrap">
        <input
          className="field fill"
          disabled={busy}
          aria-label="来源网址"
          type="url"
          placeholder="https://arxiv.org/abs/…"
          value={url}
          onChange={(e) => change(e.target.value)}
        />
        {isTauri() && (
          <button disabled={busy || !address || !allowed} className="btn" onClick={() => ask(!confirm)}>
            读取网页
          </button>
        )}
      </div>
      {confirm && (
        <div className="stack">
          <p className="quote">{address}</p>
          <span className="hint hint-parts">
            <strong>直接访问以上公开页面，替换当前预览。</strong>
            <span>仅支持 arXiv、DBLP、OpenReview 等指定站点。</span>
          </span>
          <div className="actions">
            <button className="btn" onClick={() => ask(false)}>
              取消
            </button>
            <button className="btn primary" onClick={() => void read()}>
              确认读取
            </button>
          </div>
        </div>
      )}
      {!confirm && (
        <>
          <div className="row">
            <FileButton
              label="本地网页"
              disabled={busy}
              accept=".html,.htm,text/html"
              select={(file) => {
                if (body || meta.title || url) choose(file)
                else void read(file)
              }}
            >
              打开本地网页
            </FileButton>
          </div>
          {replace && (
            <div className="row wrap">
              <span className="fill cut">用 {replace.name} 替换当前预览？</span>
              <button className="ghost" onClick={() => choose(undefined)}>
                取消
              </button>
              <button className="btn" onClick={() => void read(replace)}>
                替换预览
              </button>
            </div>
          )}
          {reading && <span role="status">正在提取正文…</span>}
          {url && url !== address && (
            <span className="hint">
              {address ? '保存时使用清理后的地址 ' + address : '请检查 HTTPS 地址，移除凭据或非标准端口。'}
            </span>
          )}
          {field('title', '页面标题', 600)}
          <details>
            <summary>作者、年份与 DOI</summary>
            <div className="stack">
              {field('authors', '作者', 2000)}
              <div className="row">
                {field('year', '年份', 4)}
                {field('doi', 'DOI', 240)}
              </div>
            </div>
          </details>
          <textarea
            className="field"
            ref={area}
            aria-label="网页正文"
            aria-describedby={truncated || body.length > 40000 ? 'clip-length-hint' : undefined}
            rows={8}
            value={body}
            disabled={busy}
            placeholder="粘贴网页正文，或选择上方的本地网页"
            onChange={(e) => set(e.target.value)}
          />
          <div className="row wrap">
            {truncated || body.length > 40000 ? (
              <span className="hint fill" id="clip-length-hint">
                {truncated && '仅预览前 24 万字。'}
                {body.length > 40000 ? <strong>请选择不超过 4 万字的内容。</strong> : body.length + ' 字'}
              </span>
            ) : (
              <span className="muted fill">{body.length} 字</span>
            )}
            <button className="ghost" disabled={busy || !body} onClick={selected}>
              只保留选区
            </button>
          </div>
          <div className="actions">
            {guarded ? (
              <CancelEdit />
            ) : (
              <button className="btn" disabled={target?.busy} onClick={onBack}>
                返回
              </button>
            )}
            <button
              className="btn primary"
              disabled={!enabled || busy || target?.disabled}
              onClick={() =>
                save({
                  ...meta,
                  title: meta.title.trim(),
                  id: 'web-' + uid(),
                  url: address,
                  quote: body.trim(),
                  accessed: new Date().toLocaleDateString('sv-SE'),
                })
              }
            >
              存为笔记
            </button>
          </div>
        </>
      )}
      {!allowed && <p role="alert">请使用所选专利的详情网址。</p>}
      {error && <p role="alert">{error}</p>}
      {target?.error && <p role="alert">{target.error}</p>}
    </TaskPanel>
  )
}
