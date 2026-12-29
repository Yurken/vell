import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

// Search and manuscript figures can run on a cold start before the reader mounts.
GlobalWorkerOptions.workerSrc = worker

export function openPdfDocument(bytes: Uint8Array) {
  const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', document.baseURI).href
  return getDocument({
    // The worker takes ownership of its buffer. Preserve the original for all consumers.
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  })
}
