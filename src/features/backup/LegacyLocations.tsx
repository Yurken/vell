import { useState } from 'react'
import { HelpDetails } from '../../shared/ui'

const databases = [
  ['小妍主版', 'com.researchcopilot.desktop', 'research_copilot.db'],
  ['小妍独立版', 'com.xiaoyan.desktop', 'xiaoyan.db'],
]

// Platform templates only. Opening a hint never inspects the user's home folder.
export function LegacyLocations() {
  const [windows, choose] = useState(() => /Win/.test(navigator.platform))
  return (
    <HelpDetails summary="查看默认数据目录">
      <div className="stack">
        <div className="row wrap">
          {['macOS', 'Windows'].map((name, i) => (
            <button key={name} className="ghost" aria-pressed={windows === !!i} onClick={() => choose(!!i)}>
              {name}
            </button>
          ))}
          <span className="muted">{windows ? '文件资源管理器 · 地址栏' : '访达 · 前往文件夹'}</span>
        </div>
        {databases.map(([name, id, file]) => (
          <label key={id}>
            {name} · {file}
            <input
              className="field"
              aria-label={name + '默认目录'}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
              value={(windows ? '%APPDATA%\\' : '~/Library/Application Support/') + id}
            />
          </label>
        ))}
      </div>
    </HelpDetails>
  )
}
