import { useRef, useState } from 'react'
import type { PackageReport } from './checkPackage'
import { usePackageCheck } from './usePackageCheck'

function Report({ report }: { report: PackageReport }) {
  const { files, fingerprint } = report
  const [query, setQuery] = useState('')
  const [limit, more] = useState(50)
  const problems = files.filter((item) => item.status !== '一致').length
  const matched = files.filter((item) => item.path.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <p role="status" className={problems ? 'red' : ''}>
        {problems ? '发现 ' + problems + ' 项异常' : '核对通过，' + files.length + ' 个文件与清单一致'}
      </p>
      {files.length > 20 && (
        <input
          className="field"
          type="search"
          placeholder="查找文件"
          aria-label="查找文件"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            more(50)
          }}
        />
      )}
      <div className="scroller results package-results">
        {matched.slice(0, limit).map(({ path, status }) => (
          <div className="row" key={path}>
            <span className="fill">{path}</span>
            <span className={status === '一致' ? 'muted' : 'red'}>{status}</span>
          </div>
        ))}
        {!matched.length && <p className="muted">没有匹配的文件。</p>}
        {matched.length > limit && (
          <button className="btn" onClick={() => more(limit + 50)}>
            显示更多
          </button>
        )}
      </div>
      <details className="package-fingerprint">
        <summary>清单 SHA-256</summary>
        <code>{fingerprint}</code>
      </details>
    </>
  )
}

export function PackageCheck() {
  const input = useRef<HTMLInputElement>(null)
  const { result, select, cancel } = usePackageCheck()
  return (
    <>
      <div className="row">
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          aria-label="资料包 ZIP"
          hidden
          onChange={(e) => {
            select(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button className="btn primary" data-focus onClick={() => input.current?.click()}>
          选择 ZIP
        </button>
        {result && (
          <span className="fill cut" title={result.name}>
            {result.name}
          </span>
        )}
      </div>
      {result?.progress && (
        <div className="row">
          <span className="fill muted" role="status">
            {result.progress}
          </span>
          <button className="btn" onClick={cancel}>
            停止核对
          </button>
        </div>
      )}
      {result?.error && (
        <p className="red" role="alert">
          {result.error}
        </p>
      )}
      {result?.report && <Report report={result.report} />}
      <p className="hint hint-parts">
        <strong>清单未签名，无法证明资料来源。</strong>
        <span>仅在本机比对清单，不导入项目。</span>
      </p>
    </>
  )
}
