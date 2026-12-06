import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = pdfjs.PDFDocumentProxy;

/** One byte range from the API (end exclusive). The server never sends more than `chunk` bytes at once. */
async function fetchRange(url: string, begin: number, end: number): Promise<Uint8Array> {
  const r = await fetch(url, { headers: { Range: `bytes=${begin}-${end - 1}` }, credentials: "include", cache: "no-store" });
  if (r.status !== 206) {
    const body = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "errors.readerLoad");
  }
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * Opens a PDF that is only ever fetched in small ranges (pages load as you reach them; the whole file is
 * never requested at once). pdf.js asks through a custom transport that calls our range endpoint.
 */
export async function openRangedPdf(url: string, length: number, chunk: number): Promise<PdfDoc> {
  const initial = await fetchRange(url, 0, Math.min(chunk, length));
  const transport = new pdfjs.PDFDataRangeTransport(length, initial);
  transport.requestDataRange = (begin: number, end: number) => {
    void (async () => {
      for (let b = begin; b < end; b += chunk) {
        const e = Math.min(end, b + chunk);
        transport.onDataRange(b, await fetchRange(url, b, e));
      }
    })().catch(() => undefined);
  };
  return pdfjs.getDocument({ range: transport, rangeChunkSize: chunk, disableAutoFetch: true, disableStream: true }).promise;
}

/** Whole file through the same ranges (only for books the admin allows to download). */
export async function downloadRanged(url: string, length: number, chunk: number, onProgress: (p: number) => void): Promise<Blob> {
  const parts: Uint8Array[] = [];
  for (let b = 0; b < length; b += chunk) {
    parts.push(await fetchRange(url, b, Math.min(length, b + chunk)));
    onProgress(Math.min(1, (b + chunk) / length));
  }
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}

/** Page count of a local PDF (admin upload form). */
export async function countPages(file: File): Promise<number | null> {
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const n = doc.numPages;
    void doc.loadingTask.destroy();
    return n;
  } catch {
    return null;
  }
}
