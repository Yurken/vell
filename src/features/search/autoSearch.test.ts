import { expect, test } from 'vitest'
import { automaticQuery, searchRoute, searchText } from './autoSearch'

test.each([
  '路网', 'MRR', 'Chen2024:prediction', 'main.tex', '10.1016/j.abc.2024.012',
  'print(123)', 'scripts/report.py', '\\cite{Chen2024}', 'epochs = 12',
])('逐字模式保留短词、代码和引用键 %s', (query) => {
  expect(automaticQuery(query)).toEqual({ query, mode: 'exact' })
})

test.each(['R28', 'R28 结果', 'ＴＫＧ－０４２', 'R28-1 验证集', '−0.30%', '1.5e-4', '０．３４'])(
  '按编号和完整数值排序 %s', (query) => {
    expect(automaticQuery(query)).toEqual({ query, mode: 'keywords' })
  },
)

test.each(['怎么切分', '批量大小为何调小？', '视觉 注意力', 'Why smaller batches?', '数据预处理与归一化'])(
  '多词和问句可请求混合检索 %s', (query) => {
    expect(searchRoute(query)).toBe('hybrid')
    expect(automaticQuery(query, 'code').mode).toBe('keywords')
    expect(automaticQuery(query, 'plot').mode).toBe('keywords')
    expect(automaticQuery(query, 'venue').mode).toBe('keywords')
  },
)

test('只处理一对包住整个查询的引号，保留原始内容', () => {
  for (const pair of ['""', "''", '“”', '‘’', '「」', '『』', '\x60\x60']) {
    const query = ' ' + pair[0] + 'R28  mean' + pair[1] + ' '
    expect(automaticQuery(query)).toEqual({ query: 'R28  mean', mode: 'exact' })
  }
  for (const text of ['“A”和“B”', '试试“关键词”', '「未闭合', '“  ”', '""']) expect(searchText(text)).toBe(text)
})
