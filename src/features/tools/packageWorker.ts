import { checkPackage, type PackageReport } from './checkPackage'

export type CheckEvent = { done: number; total: number } | { report: PackageReport } | { error: string }

self.onmessage = async (event: MessageEvent<File>) => {
  const post = (message: CheckEvent) => self.postMessage(message)
  try {
    const report = await checkPackage(event.data, (done, total) => post({ done, total }))
    post({ report })
  } catch (error) {
    post({
      error:
        error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : '无法读取此 ZIP，请重新选择本机文件。',
    })
  }
}
