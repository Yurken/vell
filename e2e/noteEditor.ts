import type { EditorView } from '@codemirror/view'
import { expect, type Page } from '@playwright/test'

type EditorHost = HTMLElement & { editorView: EditorView }
type NotePosition = { anchor: number; head: number; top: number }

export const noteInput = (page: Page) => page.getByLabel('笔记内容', { exact: true })
const host = (page: Page) => page.locator('.nt-text').filter({ has: noteInput(page) })

// The visible lines omit Markdown delimiters and can be virtualized for long notes.
export async function expectNote(page: Page, expected: string | RegExp) {
  const value = expect.poll(() => host(page).evaluate((el: EditorHost) => el.editorView.state.doc.toString()))
  if (typeof expected === 'string') await value.toBe(expected)
  else await value.toMatch(expected)
}

export async function fillNote(page: Page, text: string) {
  await noteInput(page).press('ControlOrMeta+a')
  if (text) await page.keyboard.insertText(text)
  else await page.keyboard.press('Backspace')
  await expectNote(page, text)
}

export function notePosition(page: Page) {
  return host(page).evaluate(({ editorView: view }: EditorHost) => {
    const { anchor, head } = view.state.selection.main
    return { anchor, head, top: view.scrollDOM.scrollTop }
  })
}

export async function setNotePosition(page: Page, position: NotePosition) {
  await noteInput(page).focus()
  await host(page).evaluate(async ({ editorView: view }: EditorHost, { anchor, head, top }) => {
    view.dispatch({ selection: { anchor, head } })
    // Scroll after the virtual viewport has replaced its initial line-height estimates.
    view.scrollDOM.scrollTop = top
    await new Promise<void>((resolve) => view.requestMeasure({ read: () => resolve() }))
    view.scrollDOM.scrollTop = top
  }, position)
  await expect.poll(() => notePosition(page)).toEqual(position)
}
