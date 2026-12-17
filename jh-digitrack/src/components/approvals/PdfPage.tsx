import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Opens PDF bytes once; the document is destroyed when the bytes change or on unmount. */
export function usePdfDocument(bytes: Uint8Array | null) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!bytes) return;
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    setDoc(null);
    setError(null);
    // pdf.js takes ownership of the buffer it is given, so pass a copy.
    pdfjs.getDocument({ data: bytes.slice() }).promise.then(
      (d) => { opened = d; if (!cancelled) setDoc(d); },
      () => !cancelled && setError("This PDF could not be opened."),
    );
    return () => { cancelled = true; opened?.destroy(); };
  }, [bytes]);
  return { doc, error };
}

interface PdfPageProps {
  doc: PDFDocumentProxy;
  /** 0-based page index. */
  page: number;
  /** Largest width and height to draw the page at, in CSS pixels; the whole page fits inside. */
  width: number;
  height: number;
  /** Drawn over the page, in a box the exact size of the page. */
  children?: ReactNode;
}

/** One PDF page drawn to a canvas, with an overlay box the same size for signature stamps. */
export function PdfPage({ doc, page, width, height, children }: PdfPageProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let task: RenderTask | null = null;
    let cancelled = false;
    doc.getPage(page + 1).then((p) => {
      if (cancelled || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const scale = Math.min(width / base.width, height / base.height);
      const ratio = window.devicePixelRatio || 1;
      const view = p.getViewport({ scale: scale * ratio });
      const el = canvas.current;
      el.width = view.width;
      el.height = view.height;
      setSize({ w: base.width * scale, h: base.height * scale });
      task = p.render({ canvasContext: el.getContext("2d")!, viewport: view });
      task.promise.catch(() => undefined); // a cancelled render rejects; nothing to do
    });
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, page, width, height]);

  return (
    <div className="relative mx-auto bg-white shadow" style={size ? { width: size.w, height: size.h } : { width: Math.min(width, height / 1.414), height }}>
      <canvas ref={canvas} className="block h-full w-full" />
      {!size && <Loader2 className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 animate-spin text-muted-foreground" />}
      {size && <div className="absolute inset-0">{children}</div>}
    </div>
  );
}
