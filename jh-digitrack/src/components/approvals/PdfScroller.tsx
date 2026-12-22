import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";

import { Button } from "@/components/ui/button";

import { PdfPage, usePdfDocument } from "./PdfPage";

// Zoom is relative to the page fitted to the width of the box.
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const MAX_FIT = 900;

interface PdfScrollerProps {
  bytes: Uint8Array;
  title: string;
  /** Drawn over each page. */
  overlay?: (page: number) => ReactNode;
  /** Buttons at the end of each page. */
  pageActions?: (page: number) => ReactNode;
}

/** A PDF as one scrolling document, page under page, with zoom. */
export function PdfScroller({ bytes, title, overlay, pageActions }: PdfScrollerProps) {
  const { doc, error } = usePdfDocument(bytes);
  const area = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(600);
  const [zoom, setZoom] = useState(1);
  const step = ZOOM_STEPS.indexOf(zoom);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setFit(Math.min(MAX_FIT, Math.max(240, Math.floor(entry.contentRect.width)))));
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b bg-white px-2 py-1">
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{title}</span>
        {doc && <span className="text-xs text-muted-foreground">{doc.numPages} page{doc.numPages === 1 ? "" : "s"}</span>}
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Zoom out" disabled={step === 0} onClick={() => setZoom(ZOOM_STEPS[step - 1])}>
          <ZoomOut className="h-4 w-4" />
        </Button>
        <button type="button" className="w-10 text-center text-xs tabular-nums hover:underline" title="Fit the width" onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Zoom in" disabled={step === ZOOM_STEPS.length - 1} onClick={() => setZoom(ZOOM_STEPS[step + 1])}>
          <ZoomIn className="h-4 w-4" />
        </Button>
      </div>
      {/* scrollbar-gutter keeps the width steady, so the page does not jump when the bar appears. */}
      <div ref={area} className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3 [scrollbar-gutter:stable]">
        {error ? (
          <p className="p-6 text-center text-sm text-[#972e26]">{error}</p>
        ) : !doc ? (
          <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
        ) : (
          Array.from({ length: doc.numPages }, (_, page) => (
            <section key={page} className="mb-4" aria-label={`Page ${page + 1}`}>
              <PdfPage doc={doc} page={page} width={fit * zoom}>{overlay?.(page)}</PdfPage>
              <div className="mx-auto flex items-center gap-2 pt-1 text-xs text-muted-foreground" style={{ width: fit * zoom }}>
                Page {page + 1} of {doc.numPages}
                {pageActions && <div className="ml-auto flex gap-1">{pageActions(page)}</div>}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
