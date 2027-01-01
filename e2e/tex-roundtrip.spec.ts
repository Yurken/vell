import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { test, expect, type Page } from '@playwright/test'
import { calls, connectAgent, question, reads } from './assistantFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const first = '损失为 $L_2$，见式 \\eqref{eq:loss}。'
const formula = '\\begin{equation}\\label{eq:loss}\nx_i^2\n\\end{equation}'

async function write(page: Page) {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await expect(page.getByRole('article', { name: 'LaTeX 文稿' })).toContainText('\\begin{document}')
  await expect(button(page, '正文')).toHaveCount(0)
  await expect(button(page, 'LaTeX')).toHaveCount(0)
  await expect(button(page, '编译并预览')).toBeVisible()
  await page.getByLabel('段落正文').fill(first)
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(formula)
  await expect(page.getByLabel('段落正文').last()).toHaveValue(formula)
  await expect(page.locator('.tex-issue')).toHaveCount(0)
}

async function exportSource(page: Page) {
  await button(page, '编译并预览').click()
  const downloaded = page.waitForEvent('download')
  await button(page, '导出 TeX 源稿').click()
  const src = await readFile(await (await downloaded).path(), 'utf8')
  await page.keyboard.press('Escape')
  return src
}

async function compare(page: Page, text: string) {
  await button(page, '写作工具').click()
  await button(page, '导入 TeX 修改').click()
  const dialog = page.getByRole('dialog', { name: '导入 TeX 修改' })
  await dialog
    .getByLabel('TeX 文件')
    .setInputFiles({ name: '修改.tex', mimeType: 'application/x-tex', buffer: Buffer.from(text) })
  return dialog
}

test('插入三线表并导出源码，核对外部修改后只采用勾选段落，可撤销和重做', async ({ page }) => {
  await write(page)
  await button(page, '写作工具').click()
  await button(page, '公式与表格').click()
  await button(page, '插入三线表示例').click()
  await expect(page.getByLabel('段落正文')).toHaveCount(3)
  await expect(page.getByLabel('段落正文').last()).toHaveValue(/\\begin\{tabular\}.*\\toprule/s)
  const src = await exportSource(page)
  expect(src).toContain(formula)
  expect(src.match(/% vell:block=/g)).toHaveLength(3)
  expect(src).toContain(first)
  expect(src).toContain('\\midrule')
  expect(src).toContain('\\bottomrule')
  const modified = src.replace('损失为', '误差为').replace('x_i^2', 'x_i^3')
  const dialog = await compare(page, modified)
  await expect(dialog.getByRole('checkbox')).toHaveCount(2)
  await expect(button(page, '应用修改 · 0')).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '第 1 段' }).check()
  await button(page, '应用修改 · 1').click()
  const text = page.getByLabel('段落正文').first()
  await expect(text).toHaveValue(first.replace('损失为', '误差为'))
  await expect(page.getByLabel('段落正文').nth(1)).toHaveValue(formula)
  await button(page, '撤销修改').click()
  await expect(text).toHaveValue(first)
  await button(page, '重做编辑').click()
  await expect(text).toHaveValue(first.replace('损失为', '误差为'))
  const stale = await compare(page, modified)
  await expect(stale.getByRole('alert')).toContainText('重新导出')
})

test('拒绝外部命令，取消回写保留原稿，重复编号可直接跳回段落', async ({ page }) => {
  await write(page)
  const src = await exportSource(page)
  const dialog = await compare(page, src.replace('损失为', '\\input{external}'))
  await expect(dialog.getByRole('alert')).toContainText('不支持的命令')
  await button(page, '取消').click()
  await page.keyboard.press('Escape')
  await compare(page, src.replace('损失为', '误差为'))
  await dialog.getByRole('checkbox').check()
  await button(page, '取消').click()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('段落正文').first()).toHaveValue(first)
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(formula)
  expect(await exportSource(page)).not.toContain('\\label{eq:loss}')
  await button(page, '第 2 段 · 公式编号重复').click()
  await expect(page.getByLabel('段落正文').nth(1)).toBeFocused()
})

test('单一 LaTeX 工作区在暗色窄窗支持键盘编译、失败重试和关闭', async ({ page }) => {
  await write(page)
  await page.screenshot({ path: test.info().outputPath('writing-light.png') })
  await button(page, '导出文稿').click()
  await expect(page.getByRole('dialog')).not.toContainText('Markdown')
  await expect(button(page, 'LaTeX（含参考文献）')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 780, height: 600 })
  await expect(page.locator('.writebar')).toBeInViewport()
  const compile = button(page, '编译并预览')
  await expect(compile).toBeInViewport({ ratio: 1 })
  await expect(compile).toHaveText('')
  await expect(compile).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(compile.locator('svg')).toBeVisible()
  await expect(compile.locator('svg')).toHaveAttribute('fill', 'none')
  await compile.hover()
  await expect(page.getByRole('tooltip')).toHaveText('编译并预览')
  await page.mouse.move(1, 1)
  await expect
    .poll(() => page.locator('.writebar').evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1)
  await page.screenshot({ path: test.info().outputPath('writing-dark.png') })
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(cmd: string) {
          if (cmd !== 'compile_draft') throw Error('未预期的调用')
          const tries = Number(document.body.dataset.tries ?? 0) + 1
          document.body.dataset.tries = String(tries)
          throw '第 ' + tries + ' 次编译失败，请检查 TeX Live。'
        },
      },
    })
  })
  await compile.press('Enter')
  const preview = page.getByRole('region', { name: 'LaTeX 编译预览' })
  await expect(preview).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('第 1 次编译失败')
  await compile.click()
  await expect(page.getByRole('alert')).toContainText('第 2 次编译失败')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('段落正文').last()).toHaveValue(formula)
})

async function previewHost(page: Page) {
  await page.evaluate(
    (bytes) => {
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          async invoke(cmd: string, args: { draft: { blocks: { text: string }[]; latex?: string } }) {
            if (cmd === 'compile_draft') {
              const text = args.draft.blocks[0].text
              if (args.draft.latex) document.body.dataset.latex = args.draft.latex
              document.body.dataset.compiled = text
              if (text === '等待编译')
                await new Promise<void>((done) =>
                  window.addEventListener('finish-compile', () => done(), { once: true }),
                )
              if (text === '排版错误') throw '公式无法排版'
              return { token: 'proof', warnings: [] }
            }
            if (cmd === 'read_compiled_pdf') {
              document.body.dataset.reads = String(Number(document.body.dataset.reads || 0) + 1)
              return Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)).buffer
            }
            throw Error(cmd)
          },
        },
      })
    },
    (await readFile('docs/vell-research-plan.pdf')).toString('base64'),
  )
}

test('直接编辑 LaTeX 源码，保留格式、未完成的命令、撤销和右侧预览', async ({ page }) => {
  await write(page)
  await page.locator('.tex-generated').first().click()
  const field = page.getByLabel('LaTeX 源码', { exact: true })
  await expect(field).toBeFocused()
  const initial = await field.inputValue()
  expect(initial).toContain(first)
  const source = initial
    .replace('UTF8,', 'UTF8,12pt,')
    .replace('\\title{', '\\usepackage[margin=2cm]{geometry}\n\\title{\\bfseries ')
    .replace('损失为', '\\textbf{损失}为')
  await field.fill(source)
  await expect(field).toHaveValue(source)
  await field.press('Control+z')
  await expect(field).toHaveValue(initial)
  await field.press('Control+Shift+z')
  await expect(field).toHaveValue(source)
  await button(page, '按段落编辑').click()
  await expect(page.getByLabel('段落正文').first()).toHaveValue(first.replace('损失为', '\\textbf{损失}为'))
  await button(page, '编辑 LaTeX 源码').click()
  const unfinished = source.replace('\\bfseries ', '\\textit{')
  await field.fill(unfinished)
  expect(await exportSource(page)).toBe(unfinished)
  await page.reload()
  await expect(field).toHaveValue(unfinished)
  await field.fill(source)
  await previewHost(page)
  await button(page, '编译并预览').click()
  await expect(page.locator('body')).toHaveAttribute('data-latex', source)
  const preview = page.getByRole('region', { name: 'LaTeX 编译预览' })
  await expect(preview.getByLabel('排版稿第 1 页')).toBeVisible()
  await expect(field).toBeEditable()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const changed = source.replace('margin=2cm', 'margin=3cm')
  await field.fill(changed)
  await expect(preview).toContainText('文稿已修改')
  await button(page, '编译并预览').click()
  await expect(page.locator('body')).toHaveAttribute('data-latex', changed)
  await expect(preview).not.toContainText('文稿已修改')
  await expect(field).toHaveValue(changed)
})

test('空白文稿粘贴整份 LaTeX 自动进入源码编辑，标题和章节都能改', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  const code =
    '\\documentclass[11pt]{article}\n\\title{Draft}\n\\begin{document}\n\\section*{Notes}\n\\emph{Ideas}\n\\end{document}\n'
  await page.getByLabel('段落正文').evaluate((el, text) => {
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => text } })
    el.dispatchEvent(paste)
  }, code)
  const field = page.getByLabel('LaTeX 源码', { exact: true })
  await expect(field).toHaveValue(code)
  await button(page, '按段落编辑').click()
  await page.getByLabel('文稿标题').fill('Manuscript')
  await page.locator('.section textarea').fill('Methods')
  await button(page, '编辑 LaTeX 源码').click()
  await expect(field).toHaveValue(code.replace('Draft', 'Manuscript').replace('Notes', 'Methods'))
})

test('LaTeX 格式快捷键保留选区，可再次按下取消格式', async ({ page }) => {
  await write(page)
  const firstParagraph = page.getByLabel('段落正文').first()
  await firstParagraph.focus()
  await firstParagraph.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 2))
  await page.keyboard.press('Control+b')
  await expect(firstParagraph).toHaveValue(first.replace('损失', '\\textbf{损失}'))
  await page.keyboard.press('Control+b')
  await expect(firstParagraph).toHaveValue(first)
  await button(page, '编辑 LaTeX 源码').click()
  const field = page.getByLabel('LaTeX 源码', { exact: true })
  await field.evaluate((el: HTMLTextAreaElement) => {
    const i = el.value.indexOf('损失')
    el.setSelectionRange(i, i + 2)
  })
  await page.keyboard.press('Meta+i')
  await expect(field).toHaveValue(/\\textit\{损失\}/)
  await page.keyboard.press('Control+u')
  await expect(field).toHaveValue(/\\textit\{\\underline\{损失\}\}/)
})

const projectFiles = [
  [
    'method.tex',
    '\\section{方法}\n按时间划分训练集和验证集，参见 \\cite{time}。\n对照实验同样遵循 \\cite{time}。',
  ],
  [
    'paper.tex',
    '\\documentclass[UTF8,fontset=fandol]{ctexart}\n\\title{时序建模}\n\\begin{document}\n\\maketitle\n\\input{method}\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}',
  ],
  [
    'refs.bib',
    '@article{time,\n title={Time series},\n author={Li, Ming},\n year={2025}\n}\n@book{other,title={Methods},year={2020}}',
  ],
]
async function importFiles(page: Page) {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await button(page, '文稿').click()
  await page
    .getByLabel('选择要导入的文稿')
    .setInputFiles(
      projectFiles.map(([name, text]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })),
    )
  await expect(page.getByLabel('主文件', { exact: true })).toHaveValue('paper.tex')
  await button(page, '导入为新文稿').click()
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(projectFiles[1][1])
}
test('Vell 只查阅选中的 LaTeX 章节与书目，文件变更后需重新勾选', async ({ page }) => {
  await importFiles(page)
  await connectAgent(page)
  await question(page).fill('记住：未选中的项目偏好')
  await question(page).press('Enter')
  await expect(question(page)).toHaveValue('')
  await question(page).fill('检查引用')
  await button(page, '本次资料').click()
  const dialog = page.getByRole('dialog', { name: '本次资料' })
  const search = dialog.getByLabel('查找项目资料')
  await search.fill('paper.tex')
  await expect(dialog.getByRole('checkbox', { name: /LaTeX 主文件 · paper\.tex/ })).toBeVisible()
  await search.fill('method.tex')
  await search.press('Enter')
  await search.fill('refs.bib')
  await dialog.getByRole('checkbox', { name: /书目 · refs\.bib/ }).check()
  await button(page, '范围预览 · 2').click()
  await expect(dialog).toContainText('Li, Ming')
  await expect(dialog).not.toContainText('documentclass')
  await button(page, '确认范围').click()
  await button(page, 'method.tex').click()
  const changed = projectFiles[0][1].replace('验证集', '测试集')
  await page.getByLabel('method.tex 源码', { exact: true }).fill(changed)
  await button(page, '执行任务').click()
  await expect(page.locator('.toast')).toContainText('原记录已变更')
  expect(await calls(page)).toHaveLength(0)
  await button(page, '本次资料').click()
  await button(page, '项目资料').click()
  await dialog.getByRole('checkbox', { name: /LaTeX 文件 · method\.tex/ }).check()
  await button(page, '确认范围').click()
  await button(page, '执行任务').click()
  await expect(page.getByText('合成回复 1', { exact: true })).toBeVisible()
  const [request] = await calls(page)
  expect(request).toMatchObject({ history: [], materialCount: 2 })
  expect(request.workspace).toBeUndefined()
  expect(JSON.stringify(request)).not.toMatch(/documentclass|测试集|Li, Ming|未选中的项目偏好|method\.tex/)
  expect((await reads(page)).map((item) => item.text)).toEqual([changed, projectFiles[2][1]])
})

test('章节和书目切换模块、后退、前进和重开后保留当前文件与反向选区', async ({ page }) => {
  await importFiles(page)
  const notes = page.locator('#left .nav').filter({ hasText: '笔记' }).first()
  const chapter = page.getByLabel('method.tex 源码', { exact: true })
  const bib = page.getByLabel('refs.bib 源码', { exact: true })
  await button(page, 'method.tex').click()
  await chapter.focus()
  await chapter.evaluate((el: HTMLTextAreaElement) => {
    const at = el.value.indexOf('验证集')
    el.setSelectionRange(at, at + 3, 'backward')
  })
  const checkChapter = async () => {
    await expect(chapter).toBeFocused()
    expect(
      await chapter.evaluate((el: HTMLTextAreaElement) => [
        el.value.slice(el.selectionStart, el.selectionEnd),
        el.selectionDirection,
      ]),
    ).toEqual(['验证集', 'backward'])
  }
  await notes.click()
  await expect(page.locator('.recent-item[data-kind="draft"]').first()).toContainText('method.tex')
  await button(page, '后退').click()
  await checkChapter()
  await button(page, '前进').click()
  await expect(chapter).toHaveCount(0)
  await page.locator('#left .nav').filter({ hasText: '写作' }).first().click()
  await checkChapter()
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await checkChapter()
  await page.keyboard.insertText('测试集')
  await expect(chapter).toHaveValue(projectFiles[0][1].replace('验证集', '测试集'))
  await button(page, '查看书目 time').click()
  await expect(bib).toBeFocused()
  await notes.click()
  await button(page, '后退').click()
  await expect(bib).toBeFocused()
  expect(
    await bib.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
  ).toBe('@article{time')
  await button(page, '定位引用 time').click()
  await expect(chapter).toBeFocused()
})

test('从书目在选区后插入引用，合并引用、撤销、重做和重新打开后定位', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 820 })
  await importFiles(page)
  await button(page, 'method.tex').click()
  const file = page.getByLabel('method.tex 源码', { exact: true })
  await file.focus()
  await file.evaluate((el: HTMLTextAreaElement) => {
    const start = el.value.indexOf('训练集')
    el.setSelectionRange(start, start + 3)
  })
  await button(page, '搜索参考文献').click()
  await page.getByLabel('筛选参考文献').fill('Methods')
  await button(page, '插入引用 other').click()
  const cited = projectFiles[0][1].replace('训练集', '训练集\\cite{other}')
  await expect(file).toHaveValue(cited)
  await expect(file).toBeFocused()
  expect(await file.evaluate((el: HTMLTextAreaElement) => el.selectionEnd)).toBe(cited.indexOf('和验证集'))
  await button(page, '关闭书目搜索').click()
  await button(page, '插入引用 time').press('Enter')
  const merged = cited.replace('\\cite{other}', '\\cite{other,time}')
  await expect(file).toHaveValue(merged)
  await expect(button(page, '定位引用 time')).toHaveText('3')
  await button(page, '插入引用 time').click()
  await expect(page.getByText('此处已引用 time')).toBeVisible()
  await file.press('Control+z')
  await expect(file).toHaveValue(cited)
  await file.press('Control+Shift+z')
  await expect(file).toHaveValue(merged)
  await button(page, 'refs.bib').click()
  await expect(button(page, '插入引用 other')).toHaveCount(0)
  await expect(page.getByLabel('refs.bib 源码', { exact: true })).toHaveValue(projectFiles[2][1])
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '定位引用 other').click()
  await expect(file).toHaveValue(merged)
  expect(
    await file.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
  ).toBe('\\cite{other,time}')
  await previewHost(page)
  await button(page, '编译并预览').click()
  await expect(page.getByLabel('排版稿第 1 页')).toBeVisible()
  expect(await page.locator('body').getAttribute('data-latex')).toContain('\\bibitem{other}')
})

test('窄窗的主文件可键盘插入引用，不在注释中写入，长引用键不挤出文件栏', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await importFiles(page)
  const source = page.getByLabel('LaTeX 源码', { exact: true })
  const raw = projectFiles[1][1].replace('\\maketitle', '\\maketitle\n% 仅是注释\n原始结果。')
  await source.fill(raw)
  const toggle = button(page, '文件和参考文献')
  await button(page, 'refs.bib').click()
  const long = 'method2026'.repeat(5)
  const bib = page.getByLabel('refs.bib 源码', { exact: true })
  await bib.fill(projectFiles[2][1] + '\n@book{' + long + ',title={方法}}')
  await button(page, 'paper.tex').click()
  await page.setViewportSize({ width: 796, height: 620 })
  const choose = async (text: string) => {
    await source.focus()
    await source.evaluate((el: HTMLTextAreaElement, text) => {
      const at = el.value.indexOf(text) + text.length
      el.setSelectionRange(at, at)
    }, text)
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await button(page, '插入引用 ' + long).press('Enter')
  }
  await choose('注释')
  await expect(page.getByText('请将光标移出注释或代码示例。')).toBeVisible()
  await expect(source).toHaveValue(raw)
  await choose('原始结果')
  await expect(source).toHaveValue(raw.replace('原始结果', '原始结果\\cite{' + long + '}'))
  await expect(source).toBeFocused()
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  const item = page.locator('.tex-ref').filter({ has: button(page, '插入引用 ' + long) })
  await expect(item.getByRole('button', { name: '定位引用 ' + long })).toHaveText('1')
  expect(await item.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('LaTeX 多文件导入、查看书目并反向跳转，切换章节编辑、导出和恢复', async ({ page }) => {
  await page.setViewportSize({ width: 1540, height: 850 })
  await importFiles(page)
  const sidebar = page.getByRole('complementary', { name: 'LaTeX 文件和参考文献' })
  await expect(sidebar).toContainText('Time series')
  await button(page, '搜索参考文献').click()
  await page.getByLabel('筛选参考文献').fill('Ming')
  await expect(button(page, '查看书目 other')).toHaveCount(0)
  await button(page, '关闭书目搜索').click()
  await button(page, '查看书目 time').click()
  await expect(page.getByLabel('refs.bib 源码', { exact: true })).toHaveValue(projectFiles[2][1])
  await button(page, '定位引用 time').click()
  const file = page.getByLabel('method.tex 源码', { exact: true })
  await expect(file).toHaveValue(projectFiles[0][1])
  expect(await file.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(
    projectFiles[0][1].indexOf('\\cite'),
  )
  await button(page, '定位引用 time').click()
  expect(await file.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(
    projectFiles[0][1].lastIndexOf('\\cite'),
  )
  const updated = projectFiles[0][1].replace('按时间', '按月份')
  await file.fill(updated)
  await file.press('Control+z')
  await expect(file).toHaveValue(projectFiles[0][1])
  await file.press('Control+Shift+z')
  await expect(file).toHaveValue(updated)
  await button(page, 'paper.tex').click()
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(projectFiles[1][1])
  await button(page, '导出文稿').click()
  const download = page.waitForEvent('download')
  await button(page, 'LaTeX 项目（ZIP）').click()
  const entries = unzipSync(await readFile(await (await download).path()))
  for (const [name, text] of projectFiles)
    expect(strFromU8(entries[name])).toBe(name === 'method.tex' ? updated : text)
  await page.reload()
  await button(page, 'method.tex').click()
  await expect(file).toHaveValue(updated)
  await previewHost(page)
  await button(page, '编译并预览').click()
  await expect(page.getByLabel('排版稿第 1 页')).toBeVisible()
  const latex = await page.locator('body').getAttribute('data-latex')
  expect(latex).toContain(updated)
  expect(latex).toContain('\\bibitem{time}')
  expect(latex).not.toContain('\\input')
  await button(page, 'refs.bib').click()
  await page.getByLabel('refs.bib 源码', { exact: true }).fill(projectFiles[2][1].replace('2025', '2026'))
  await expect(page.getByRole('region', { name: 'LaTeX 编译预览' })).toContainText('文稿已修改')
  await expect(page.getByLabel('排版稿第 1 页')).toBeVisible()
})

test('LaTeX 文件夹保留子目录、可切换主文件，非源码文件留在原处', async ({ page }, info) => {
  const dir = info.outputPath('paper')
  await mkdir(info.outputPath('paper', 'sections'), { recursive: true })
  await writeFile(info.outputPath('paper', 'sections', 'method.tex'), projectFiles[0][1])
  await writeFile(info.outputPath('paper', 'refs.bib'), projectFiles[2][1])
  await writeFile(info.outputPath('paper', 'README.md'), 'Notes')
  await writeFile(
    info.outputPath('paper', 'main.tex'),
    '\\documentclass{article}\n\\begin{document}A\\end{document}',
  )
  const source = projectFiles[1][1].replace('{method}', '{sections/method}')
  await writeFile(info.outputPath('paper', 'paper.tex'), source)
  await page.goto('/')
  await page.getByText('开始写作').click()
  await button(page, '文稿').click()
  await page.getByLabel('选择 LaTeX 文件夹').setInputFiles(dir)
  const main = page.getByLabel('主文件', { exact: true })
  await expect(main).toHaveValue('main.tex')
  await main.selectOption('paper.tex')
  await button(page, '导入为新文稿').click()
  await expect(page.getByLabel('LaTeX 源码', { exact: true })).toHaveValue(source)
  await expect(button(page, 'README.md')).toHaveCount(0)
  await expect(button(page, 'sections/method.tex')).toBeVisible()
  await button(page, '定位引用 time').click()
  await expect(page.getByLabel('sections/method.tex 源码', { exact: true })).toHaveValue(projectFiles[0][1])
})

test('LaTeX 文件栏在窄窗可新建、添加和切换文件，拒绝重名覆盖', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 900, height: 620 })
  await page.goto('/')
  await page.getByText('开始写作').click()
  await button(page, '文件和参考文献').click()
  await button(page, '新建源文件').click()
  await page.getByLabel('文件名', { exact: true }).fill('intro.tex')
  await page.getByLabel('文件名', { exact: true }).press('Enter')
  const field = page.getByLabel('intro.tex 源码', { exact: true })
  await field.fill('Proof')
  const toggle = button(page, '文件和参考文献')
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  const input = page.getByLabel('添加 LaTeX 文件', { exact: true })
  await input.setInputFiles({ name: 'intro.tex', mimeType: 'text/plain', buffer: Buffer.from('overwrite') })
  await expect(page.getByRole('alert')).toContainText('冲突')
  await expect(field).toHaveValue('Proof')
  await input.setInputFiles({
    name: 'refs.bib',
    mimeType: 'text/plain',
    buffer: Buffer.from(projectFiles[2][1]),
  })
  await expect(page.getByLabel('refs.bib 源码', { exact: true })).toHaveValue(projectFiles[2][1])
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(button(page, 'main.tex')).toBeVisible()
  await button(page, 'intro.tex').press('Enter')
  await expect(field).toHaveValue('Proof')
  expect(await page.locator('.writing').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await button(page, '移除当前文件').click()
  await button(page, '取消移除').click()
  await expect(field).toHaveValue('Proof')
  await button(page, '移除当前文件').click()
  await button(page, '确认移除文件').click()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(button(page, 'intro.tex')).toHaveCount(0)
  await expect(button(page, 'refs.bib')).toBeVisible()
})

test('编译在右侧对照，左侧可编辑，翻页和缩放在重编译后保留', async ({ page }) => {
  await write(page)
  await previewHost(page)
  const compile = button(page, '编译并预览')
  const preview = page.getByRole('region', { name: 'LaTeX 编译预览' })
  const field = page.getByLabel('段落正文').first()
  await compile.click()
  await expect(preview.getByLabel('排版稿第 1 页')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(field).toBeEditable()
  const source = (await field.boundingBox())!
  expect((await preview.boundingBox())!.x).toBeGreaterThan(source.x + source.width)
  await button(page, '下一页').click()
  await button(page, '放大').click()
  await expect(button(page, '适应宽度')).toHaveText('125%')
  const divider = preview.getByRole('separator')
  await divider.press('ArrowLeft')
  await expect(divider).toHaveAttribute('aria-valuenow', '48')
  await field.fill('等待编译')
  await expect(preview).toContainText('文稿已修改')
  await compile.click()
  await expect(compile).toBeDisabled()
  await expect(page.locator('body')).toHaveAttribute('data-compiled', '等待编译')
  await expect(preview.getByLabel('排版稿第 2 页')).toBeVisible()
  await field.fill('编译过程中继续写')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-compile')))
  await expect(page.locator('body')).toHaveAttribute('data-reads', '2')
  await expect(preview).toContainText('文稿已修改')
  await expect(preview.getByLabel('排版稿第 2 页')).toBeVisible()
  await expect(button(page, '适应宽度')).toHaveText('125%')
  await field.fill('排版错误')
  await compile.click()
  await expect(preview.getByRole('alert')).toContainText('公式无法排版')
  await expect(preview.getByLabel('排版稿第 2 页')).toBeVisible()
  await field.fill('修订稿')
  await compile.click()
  await expect(page.locator('body')).toHaveAttribute('data-compiled', '修订稿')
  await expect(preview).not.toContainText('文稿已修改')
  await expect(preview.getByRole('alert')).toHaveCount(0)
  await button(page, '适应宽度').click()
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 900, height: 620 })
  await divider.press('End')
  await expect(preview.getByLabel('排版稿第 2 页')).toBeInViewport()
  await expect(preview.getByRole('button', { name: '关闭预览' })).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() => preview.locator('.split-head').evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBe(0)
  await button(page, '关闭预览').click()
  await expect(page.locator('#right')).toBeVisible()
  await expect(field).toHaveValue('修订稿')
})

test('分屏文献在关闭编译预览后恢复，切换文稿丢弃迟到的编译结果', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await button(page, '分屏写作').click()
  const paper = page.getByRole('region', { name: '分屏文献' })
  const number = paper.getByLabel('页码', { exact: true })
  await number.fill('3')
  await number.press('Enter')
  await expect(paper.locator('.rd-sheet[data-page="3"] canvas')).toBeVisible()
  const compile = button(page, '编译并预览')
  await compile.click()
  await expect(paper).toHaveCount(0)
  await button(page, '关闭预览').click()
  await expect(number).toHaveValue('3')
  await button(page, '关闭分屏').click()
  await page.getByLabel('段落正文').fill('等待编译')
  await previewHost(page)
  await compile.click()
  await expect(page.locator('body')).toHaveAttribute('data-compiled', '等待编译')
  await button(page, '文稿').click()
  await button(page, '新建文稿').click()
  await expect(page.getByRole('region', { name: 'LaTeX 编译预览' })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('finish-compile')))
  await expect(compile).toBeEnabled()
  await expect(page.getByLabel('段落正文')).toHaveValue('')
  await expect(page.locator('body')).not.toHaveAttribute('data-reads', /.+/)
})

test('顶部搜索定位 LaTeX 章节、书目及主文件源码，切换项目后仍能选中正确的文件内容', async ({ page }) => {
  await importFiles(page)
  const lookup = async (query: string, label: string, selected: string, all = false) => {
    await page.keyboard.press('Control+k')
    const modal = page.getByRole('dialog', { name: '搜索项目', exact: true })
    const box = modal.getByRole('searchbox')
    await box.fill(query)
    if (all) await modal.getByRole('button', { name: '全部项目', exact: true }).click()
    const target = all ? page.getByRole('dialog', { name: '搜索全部项目' }) : modal
    const row = target.locator('.list-row').filter({ hasText: query }).first()
    await expect(row).toBeVisible()
    if (all) await row.click()
    else await box.press('Enter')
    const field = page.getByLabel(label, { exact: true })
    await expect(field).toBeFocused()
    await expect
      .poll(() =>
        field.evaluate((input: HTMLTextAreaElement) =>
          input.value.slice(input.selectionStart, input.selectionEnd),
        ),
      )
      .toBe(selected)
  }
  await lookup('训练集和验证集', 'method.tex 源码', '训练集和验证集')
  await lookup('Li, Ming', 'refs.bib 源码', 'Li, Ming')
  await lookup('fontset=fandol', 'LaTeX 源码', 'fontset=fandol')
  await lookup('method.tex', 'method.tex 源码', '')
  await lookup('paper.tex', 'LaTeX 源码', '')
  await lookup('end{document}', 'LaTeX 源码', 'end{document}')
  await page.locator('#left .proj').click()
  await page.getByLabel('项目名称').fill('独立项目')
  await page.getByRole('dialog').getByRole('button', { name: '新建项目' }).click()
  await lookup('Time series', 'refs.bib 源码', 'Time series', true)
  await button(page, '返回原项目').click()
  await expect(page.getByRole('dialog', { name: '搜索全部项目' }).getByRole('searchbox')).toHaveValue(
    'Time series',
  )
})
