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
    setDoc(null);
    setError(null);
    if (!bytes) return;
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    // pdf.js takes ownership of the buffer it is given, so pass a copy.
    pdfjs.getDocument({ data: bytes.slice() }).promise.then(
      (d) => { opened = d; if (cancelled) d.destroy(); else setDoc(d); },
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
  /** Width to draw the page at, in CSS pixels. */
  width: number;
  /** Drawn over the page, in a box the exact size of the page. */
  children?: ReactNode;
}

/** One PDF page, with an overlay box the same size. It is drawn only when scrolled near, so long files stay fast. */
export function PdfPage({ doc, page, width, children }: PdfPageProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    let cancelled = false;
    doc.getPage(page + 1).then((p) => {
      const base = p.getViewport({ scale: 1 });
      if (!cancelled) setRatio(base.height / base.width);
    }).catch(() => undefined); // the document closed meanwhile
    return () => { cancelled = true; };
  }, [doc, page]);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "800px 0px" });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    doc.getPage(page + 1).then((p) => {
      if (cancelled || !canvas.current) return;
      const scale = width / p.getViewport({ scale: 1 }).width;
      const view = p.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
      canvas.current.width = view.width;
      canvas.current.height = view.height;
      task = p.render({ canvasContext: canvas.current.getContext("2d")!, viewport: view });
      task.promise.catch(() => undefined); // a cancelled render rejects; nothing to do
    }).catch(() => undefined);
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, page, width, near]);

  return (
    <div ref={root} className="relative mx-auto bg-white shadow [container-type:size]" style={{ width, height: width * (ratio ?? 1.414) }}>
      {near && <canvas ref={canvas} className="block h-full w-full" />}
      {!ratio && <Loader2 className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 animate-spin text-muted-foreground" />}
      {ratio && <div className="absolute inset-0">{children}</div>}
    </div>
  );
}
