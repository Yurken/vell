import { expect, it } from 'vitest'
import { fileLabel } from './saveManifest'
it('按标题区分单稿，保留完整字符并去除路径符、双向控制和重复扩展名', () => {
  expect(fileLabel('标题.vell')).toBe('标题')
  expect(fileLabel(' / A:  B \u202eC')).toBe('A- B -C')
  expect(fileLabel('..\\///')).toBe('文稿')
  expect(fileLabel('测'.repeat(49) + '🪴end')).toBe('测'.repeat(49) + '🪴')
})
