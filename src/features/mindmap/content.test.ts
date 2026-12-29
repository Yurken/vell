import { expect, it, vi, afterEach } from 'vitest'
import { createProject } from '../../shared/model'
import {
  allowsMedia,
  contentMarkdown,
  localAttachment,
  localAudio,
  maxNote,
  playVoice,
  validContent,
  validPicture,
  voiceDuration,
  type NodeContentData,
} from './content'

afterEach(() => {
  vi.unstubAllGlobals()
})

const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGM08UhmgAEmBiQAABUHAONmK6DvAAAAAElFTkSuQmCC'

it('节点内容只接受静态 PNG、规范链接、有效任务日期和受限的本地数据', () => {
  const data: NodeContentData = {
    task: { done: false, date: '2028-02-29' },
    tags: ['算法', '论文'],
    equation: 'x^2',
    note: '第一行\r\n第二行',
    sticker: 'idea',
    url: 'https://doi.org/10.1016/test',
    targetId: 'other-node',
    attachment: { name: 'notes.md', text: '不导出这段原文' },
    picture,
    audio: 'AAA=',
  }
  expect(validContent(data)).toBe(true)
  expect(validPicture(picture)).toBe(true)
  expect(contentMarkdown(data)).toEqual([
    '贴纸 · 想法',
    '待办 · 2028-02-29',
    '标签 · 算法、论文',
    '公式 · x^2',
    '备注 · 第一行',
    '第二行',
    data.url,
    '节点链接',
    '图片',
    '附件 · notes.md',
    '语音 · 1 秒',
  ])
  for (const fields of [
    null,
    [],
    { evil: 42 },
    { note: 'a'.repeat(maxNote + 1) },
    { tags: ['a', 'a'] },
    { tags: [null] },
    { task: { done: true, date: '2026-02-29' } },
    { task: { done: 1 } },
    { sticker: 'constructor' },
    { targetId: 'invalid id' },
    { equation: {} },
    { url: 'file:///etc/hosts' },
    { url: 'javascript:alert(1)' },
    { url: 'https://127.0.0.1/' },
    { url: 'https://user@host.com/' },
    { picture: 'data:image/svg+xml;base64,AAAA' },
    { picture: picture.slice(0, -4) },
    { picture: 'https://example.org/photo.png' },
    { attachment: { name: '../fake.md', text: 'no' } },
    { attachment: { name: 'file.exe', text: 'no' } },
    { audio: 'https://example.org' },
    { audio: 'AA==' },
    { audio: 'A'.repeat(1_280_004) },
  ])
    expect(validContent(fields), JSON.stringify(fields)?.slice(0, 80)).toBe(false)
})

it('附件只收小型 UTF-8 文本，避免误解码或打开脚本', async () => {
  const file = new File(['<b>普通文字</b>'], '摘录.md')
  expect(await localAttachment(file)).toEqual({ name: file.name, text: '<b>普通文字</b>' })
  await expect(localAttachment(new File([new Uint8Array([255])], 'bad.txt'))).rejects.toThrow('UTF-8')
  await expect(localAttachment(new File(['1'], 'a.js'))).rejects.toThrow('请选择')
  await expect(localAttachment(new File(['字'.repeat(50000)], 'a.md'))).rejects.toThrow('128 KiB')
})

it('超过素材容量时仍可修改文字和删除，阻止进一步添加', () => {
  const project = createProject('实验')
  const media = { audio: 'A'.repeat(1_280_000) }
  const nodes = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    topic: '任务',
    ...(i ? { parentId: '0' } : {}),
    content: media,
  }))
  project.mindMaps = [{ id: 'm', updated: 1, nodes }]
  expect(allowsMedia(project, media, { ...media, picture })).toBe(false)
  expect(allowsMedia(project, media, { ...media, note: '保留' })).toBe(true)
  expect(allowsMedia(project, media, {})).toBe(true)
})

it('语音转为有长度限制的本地 PCM 后还原到播放器，长音频拒绝导入', async () => {
  const samples = new Float32Array([0, -0.5, 0.5])
  const decoded = { length: 3, duration: 3 / 16000, getChannelData: () => samples }
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData() {
        return decoded
      }
    },
  )
  const file = new Blob(['audio'])
  const audio = await localAudio(file)
  expect(validContent({ audio })).toBe(true)
  expect(voiceDuration(audio)).toEqual(1)
  const restored = new Float32Array(3)
  const source = { start: vi.fn(), connect: vi.fn() }
  const context = {
    createBufferSource: () => source,
    createBuffer: () => ({ getChannelData: () => restored }),
  } as unknown as AudioContext
  playVoice(context, audio, vi.fn())
  expect(source.start).toHaveBeenCalledOnce()
  expect(restored[1]).toBeCloseTo(-0.5)
  expect(restored[2]).toBeCloseTo(0.5)
  decoded.duration = 31
  await expect(localAudio(file)).rejects.toThrow('30 秒')
})
