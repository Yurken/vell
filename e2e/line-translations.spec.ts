import { expect, test, type Locator, type Page } from '@playwright/test'
import { button, project, setup, type PaperRequest } from './assistantFixture'

test.use({ headless: true })
const left = [
  'We ran three independent experiments',
  'to measure the change in accuracy.',
  'The baseline remained stable.',
  'No samples were excluded.',
]
const right = [
  'A separate evaluation used the same',
  'protocol for each group. The observed',
  'difference was small but consistent',
  'across the two validation sets.',
]
const translations = ['我们进行了三次独立实验，', '以测量准确率的变化。']

function twoColumns(paired: boolean) {
  const lines = (rows: string[], x: number) =>
    rows.map((line, i) => 'BT /F1 12 Tf ' + x + ' ' + (680 - i * 16) + ' Td (' + line + ') Tj ET\n').join('')
  const stream =
    'BT /F1 20 Tf 48 732 Td (Measuring accuracy across independent trials) Tj ET\n' +
    'BT /F1 13 Tf 48 702 Td (Methods) Tj ET\n' +
    lines(left, 48) +
    lines(right, 316) +
    '0.5 g 48 590 494 1 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    paired ? '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>' : '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /MediaBox [0 0 590 790] /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  if (paired) objects.push(objects[2])
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, body] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 ' +
    offsets.length +
    '\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name: 'accuracy.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}

async function host(page: Page, reply: string, wait = false) {
  await page.evaluate(
    ({ reply, wait }) => {
      type Args = { request: PaperRequest; onEvent: { onmessage: (event: object) => void } }
      const ipc = (
        window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args: Args) => unknown } }
      ).__TAURI_INTERNALS__
      const original = ipc.invoke.bind(ipc)
      let finish: () => void
      ipc.invoke = async (cmd, args) => {
        if (cmd === 'assistant_workspace_reply') return window.paperReads.reply(args)
        if (cmd === 'stop_assistant') {
          sessionStorage.setItem('line-stop', 'yes')
          return finish()
        }
        if (cmd !== 'start_assistant') return original(cmd, args)
        const send = (event: object) => args.onEvent.onmessage({ ...args.request, ...event })
        sessionStorage.setItem('line-request', JSON.stringify(args.request))
        send({ type: 'started' })
        const reads = await window.paperReads.run(args.request, send)
        sessionStorage.setItem('line-reads', JSON.stringify(reads))
        send({ type: 'delta', text: reply })
        if (wait)
          await new Promise<void>((resolve) => {
            finish = resolve
          })
        send({ type: 'done' })
      }
    },
    { reply, wait },
  )
}

const y = (item: Locator) =>
  item.evaluate((el) => el.getBoundingClientRect().top - el.closest('.rd-sheet')!.getBoundingClientRect().top)
const words = (page: Page, text: string) => page.locator('.rd-text span').filter({ hasText: text })
async function select(page: Page) {
  await page.locator('.rd-text').evaluate((el, lines) => {
    const find = (text: string) =>
      Array.from(el.querySelectorAll('span')).find((s) => s.textContent === text)!.firstChild!
    window.getSelection()!.setBaseAndExtent(find(lines[0]), 0, find(lines[1]), lines[1].length)
  }, left)
  await button(page, '原位翻译').click()
  await expect(page.locator('.rd-line-preview p')).toHaveText([left.slice(0, 2).join(' ')])
}

async function openPaper(page: Page, paired = false) {
  await setup(page)
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(twoColumns(paired))
  await expect(words(page, left[0]).first()).toBeVisible()
}

test('跨行原位翻译不移动任一栏，按住临时查看，切换、删除和显示状态随论文保存', async ({ page }, info) => {
  await openPaper(page)
  const rows = page.locator('.rd-line-text')
  const sheet = page.locator('.rd-sheet')
  const first = words(page, left[0])
  const second = words(page, left[1])
  const third = words(page, left[2])
  const other = words(page, right[2])
  const positions = () => Promise.all([first, second, third, other, sheet].map((el) => el.boundingBox()))
  const before = await positions()
  await select(page)
  await host(page, JSON.stringify([{ id: 1, text: translations.join('') }]))
  await button(page, '确认翻译').press('Enter')
  await expect(rows).toHaveCount(2)
  const request = await page.evaluate(() => JSON.parse(sessionStorage.getItem('line-request')!))
  expect(request.prompt).not.toContain(left[0])
  const read = await page.evaluate(() => JSON.parse(sessionStorage.getItem('line-reads')!)[0].text)
  expect(read).toContain(left[0])
  expect(read).not.toContain(right[0])
  expect(request.prompt).not.toContain(left[2])
  expect(request.prompt).not.toContain(right[0])
  expect(request).toMatchObject({ tools: true, readOnly: true, locationCount: 1, history: [] })
  expect(request.workspace).toBeUndefined()
  expect((await rows.allTextContents()).join('')).toBe(translations.join(''))
  expect(await positions()).toEqual(before)
  expect(Math.abs((await y(rows.first())) - (await y(first)))).toBeLessThan(4)
  expect(Math.abs((await y(rows.last())) - (await y(second)))).toBeLessThan(4)
  await expect(sheet.locator('canvas')).toHaveCount(1)
  await expect(page.locator('.rd-hint')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('swapped.png'), clip: { ...before.at(-1)!, height: 320 } })
  await first.selectText()
  await expect(rows.first()).toBeHidden()
  await expect(page.locator('.rd-selection')).toBeVisible()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(left[0])
  await page.keyboard.press('Escape')
  await expect(rows.first()).toBeVisible()
  const saved = await project(page)
  expect(saved.papers[0].annotations ?? []).toHaveLength(0)
  expect(saved.papers[0].lineTranslations).toHaveLength(1)
  expect(saved.notes).toHaveLength(0)
  expect(saved.messages).toHaveLength(0)
  await page.reload()
  await expect(rows).toHaveCount(2)
  expect((await rows.allTextContents()).join('')).toBe(translations.join(''))
  const pos = (await rows.last().boundingBox())!
  const x = pos.x + pos.width / 2,
    top = pos.y + pos.height / 2
  await page.mouse.move(x, top)
  await page.mouse.down()
  await expect(rows.first()).toHaveAttribute('data-original', 'true')
  await page.mouse.up()
  await expect(rows.first()).not.toHaveAttribute('data-original', 'true')
  expect((await project(page)).papers[0].lineTranslations![0].hidden).toBeUndefined()
  await button(page, '按住看原文').focus()
  await page.keyboard.down('Space')
  await expect(rows.first()).toBeHidden()
  await page.keyboard.up('Space')
  await expect(rows.first()).toBeVisible()
  await page.mouse.click(x, top)
  await expect(rows.first()).toHaveAttribute('data-original', 'true')
  expect((await project(page)).papers[0].lineTranslations![0].hidden).toBe(true)
  await page.reload()
  await expect(rows.last()).toHaveAttribute('data-original', 'true')
  await page.mouse.click(x, top)
  await expect(rows.first()).not.toHaveAttribute('data-original', 'true')
  await rows.first().press('Enter')
  await expect(rows.last()).toHaveAttribute('data-original', 'true')
  await button(page, '暗色').click()
  await button(page, '放大').click()
  await page.setViewportSize({ width: 820, height: 660 })
  await expect(page.locator('.rd-content')).toHaveCSS('transform', 'none')
  await button(page, '原位译文').click()
  await button(page, '显示译文').click()
  await expect(rows.first()).not.toHaveAttribute('data-original', 'true')
  await button(page, '删除译文').click()
  await button(page, '取消').click()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: info.outputPath('narrow.png') })
  await third.selectText()
  await button(page, '高亮').click()
  await expect(page.locator('.rd-annotation span')).toBeVisible()
  const previous = await positions()
  await button(page, '原位译文').click()
  await button(page, '删除译文').click()
  await button(page, '确认删除').click()
  await expect(rows).toHaveCount(0)
  expect(await positions()).toEqual(previous)
  await page.setViewportSize({ width: 1440, height: 900 })
  const stored = (await project(page)).papers[0]
  expect(stored.lineTranslations).toBeUndefined()
  expect(stored.annotations).toHaveLength(1)
  await page.reload()
  await expect(third).toBeVisible()
  await expect(rows).toHaveCount(0)
  await expect(button(page, '原位译文')).toHaveCount(0)
})

test('相邻的单行译文跨行排版，英文使用 Times New Roman，原记录仍可独立切换和删除', async ({ page }) => {
  await openPaper(page)
  const parts = ['使用以下三个参数作为示例（Alice,', 'livesIn, Toronto）。']
  const rows = page.locator('.rd-line-text')
  for (const [i, part] of parts.entries()) {
    await words(page, left[i]).selectText()
    await button(page, '原位翻译').click()
    await expect(page.locator('.rd-line-preview p')).toHaveCSS('font-family', /^["']?Times New Roman/)
    await host(page, part)
    await button(page, '确认翻译').click()
    await expect(rows).toHaveCount(i + 1)
  }
  const tuple = '（Alice, livesIn, Toronto）。'
  await expect(rows.last()).toContainText(tuple)
  await expect(rows.last()).toHaveCSS('font-family', /^["']?Times New Roman/)
  await expect(rows.last()).toHaveCSS('letter-spacing', 'normal')
  for (const row of await rows.all()) {
    const box = (await row.boundingBox())!
    const text = (await row.locator('span').boundingBox())!
    expect(text.x).toBeCloseTo(box.x, 0)
    expect(text.width).toBeLessThanOrEqual(box.width + 0.5)
  }
  const stored = (await project(page)).papers[0].lineTranslations!
  expect(stored.map((r) => r.text)).toEqual(parts)
  await page.reload()
  await expect(rows.last()).toContainText(tuple)
  await rows.first().press('Enter')
  await expect(rows.first()).toHaveAttribute('data-original', 'true')
  await expect(rows.last()).toHaveText(parts[1])
  await rows.first().press('Enter')
  await expect(rows.last()).toContainText(tuple)
  await button(page, '原位译文').click()
  await expect(page.locator('.rd-line-source span').first()).toHaveCSS('font-family', /^["']?Times New Roman/)
  await button(page, '删除译文').first().click()
  await button(page, '确认删除').click()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toHaveText(parts[1])
  expect((await project(page)).papers[0].lineTranslations).toEqual([stored[1]])
})

test('模型编号不符时拒绝错配，停止后迟到的回复不写入论文', async ({ page }) => {
  await openPaper(page)
  await select(page)
  await host(page, '[{"id":2,"text":"错位"}]')
  await button(page, '确认翻译').click()
  await expect(page.getByRole('alert')).toContainText('数量或编号不符')
  await host(page, '[{"id":1,"text":"迟到"}]', true)
  await button(page, '重试').click()
  await button(page, '停止翻译').click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('line-stop'))).toBe('yes')
  await expect(page.locator('.rd-line-text')).toHaveCount(0)
  expect((await project(page)).papers[0].lineTranslations).toBeUndefined()
})

test('行内短语跟随起点，长译文可查看全文，检索和跨行选区只包含原文', async ({ page }) => {
  await openPaper(page)
  const first = words(page, left[0])
  const split = left[0].indexOf('independent')
  const position = await first.evaluate((el, start) => {
    const range = document.createRange()
    range.setStart(el.firstChild!, start)
    range.setEnd(el.firstChild!, start + 11)
    const target = range.getBoundingClientRect().left
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    return target
  }, split)
  await page.locator('.rd-selection').getByText('原位翻译').click()
  await expect(page.locator('.rd-line-preview')).toHaveText('independent')
  await host(page, '独立')
  await button(page, '确认翻译').click()
  const short = page.locator('.rd-line-text').first()
  await expect(short).toHaveText('独立')
  // The PDF bitmap and DOM text use different word spacing. The adjusted
  // edge must be inside the actual word gap, and within one glyph.
  const nearWord = await short.evaluate((el) => {
    const canvas = el.closest('.rd-content')!.querySelector('canvas')!
    const r = el.getBoundingClientRect(),
      c = canvas.getBoundingClientRect()
    const ctx = canvas.getContext('2d')!
    const left = Math.round(((r.x - c.x) * canvas.width) / c.width)
    const right = Math.round(((r.right - c.x) * canvas.width) / c.width) - 1
    return [left, right].map((x) => {
      const ink = ctx.getImageData(
        x,
        Math.round(((r.top + 2 - c.y) * canvas.height) / c.height),
        1,
        Math.floor(((r.height - 4) * canvas.height) / c.height),
      )
      return Math.min(...ink.data)
    })
  })
  expect(nearWord.every((v) => v > 165)).toBe(true)
  expect(Math.abs((await short.boundingBox())!.x - position)).toBeLessThan(
    (await short.boundingBox())!.height * 0.7,
  )
  const middle = words(page, left[1])
  await middle.selectText()
  await button(page, '原位翻译').click()
  const long =
    '为了评估不同条件下的准确率，我们分别进行了三次独立重复实验，并在全部实验中使用了相同的评估标准。'
  await host(page, long)
  await button(page, '确认翻译').click()
  const last = page.locator('.rd-line-text').last()
  await expect(last).toContainText('…')
  await last.locator('i').click()
  await expect(page.locator('.rd-line-source').first()).toContainText(long)
  await page.keyboard.press('Escape')
  const rect = (await last.boundingBox())!
  expect(rect.height).toBeCloseTo((await short.boundingBox())!.height, 0)
  expect(rect.x + rect.width).toBeLessThan((await words(page, right[0]).boundingBox())!.x)
  await page.keyboard.press('Control+f')
  const search = page.getByLabel('在文献中查找')
  await search.fill(left[2])
  const mark = page.locator('.rd-marks span').first()
  await expect(mark).toBeVisible()
  expect(await y(mark)).toBeGreaterThanOrEqual((await y(last)) + rect.height - 3)
  await search.press('Escape')
  await select(page)
  await page.keyboard.press('Escape')
  expect((await project(page)).papers[0].lineTranslations).toHaveLength(2)
})

test('双页反向选择在每页分别插入，切回单页或显示原文时页高始终不变', async ({ page }) => {
  await openPaper(page, true)
  const first = page.locator('.rd-sheet[data-page="1"]')
  const second = page.locator('.rd-sheet[data-page="2"]')
  const height = () => first.evaluate((el) => el.clientHeight)
  const original = await height()
  await button(page, '双页阅读').click()
  await expect(first.locator('.rd-text')).toBeInViewport()
  await expect(second.locator('.rd-text')).toBeInViewport()
  await expect(first.locator('.rd-content')).toHaveCSS('transform', 'none')
  await page.locator('.rd-book').evaluate((book) => {
    const last = Array.from(book.querySelectorAll('[data-page="1"] .rd-text span'))
      .filter((el) => el.textContent?.trim())
      .at(-1)!
    const title = book.querySelector('[data-page="2"] .rd-text span')!
    window.getSelection()!.setBaseAndExtent(title.firstChild!, 9, last.firstChild!, 0)
  })
  await button(page, '原位翻译').click({ timeout: 4000 })
  await expect(page.locator('.rd-line-preview p')).toHaveText([right[3], 'Measuring'])
  await host(page, '[{"id":1,"text":"在两个验证集上。"},{"id":2,"text":"测量"}]')
  await button(page, '确认翻译').click()
  await expect(first.locator('.rd-line-text')).toHaveText('在两个验证集上。')
  await expect(second.locator('.rd-line-text')).toHaveText('测量')
  expect((await project(page)).papers[0].lineTranslations!.map((row) => row.source.page)).toEqual([1, 2])
  await button(page, '单页阅读').click()
  await expect(first.locator('.rd-line-text')).toBeVisible()
  await expect(first.locator('.rd-content')).toHaveCSS('transform', 'none')
  await expect.poll(height).toBe(original)
  await button(page, '原位译文').click()
  await button(page, '全部显示原文').click()
  await expect.poll(height).toBe(original)
  await expect(page.locator('.rd-line-text[data-original]')).toHaveCount(2)
  await button(page, '原位译文').click()
  await button(page, '全部显示译文').click()
  await expect(first.locator('.rd-line-text')).toHaveText('在两个验证集上。')
  await expect(second.locator('.rd-line-text')).toHaveText('测量')
})
