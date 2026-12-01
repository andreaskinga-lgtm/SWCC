import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import type { DesktopOperations } from '../shared/application.js';
import type { ReviewPosition } from '../shared/review.js';
import './pdfjs-worker.js';
import './review.css';

export function PdfReader({ operations, position, onPosition, onVisit }: {
  operations: DesktopOperations;
  position: ReviewPosition;
  onPosition: (page: number, offset: number, zoom: number, zoomMode: ReviewPosition['zoomMode']) => void;
  onVisit: (page: number) => void;
}) {
  const { page, zoom, zoomMode } = position;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [renderedKey, setRenderedKey] = useState('');
  const [error, setError] = useState('');
  const [pageInput, setPageInput] = useState(String(page));
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [automaticZoom, setAutomaticZoom] = useState(0);
  const [retry, setRetry] = useState(0);
  const [activationError, setActivationError] = useState('');
  const [activationRetry, setActivationRetry] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderedSize = useRef<{ page: number; width: number; height: number; paddingTop: number } | null>(null);
  const current = useRef({ position, onPosition, onVisit, rendered: false });
  const renderKey = `${page}-${zoom}-${zoomMode}-${width}`;
  const rendered = renderedKey === renderKey;
  const actualZoom = zoomMode === 'auto' ? automaticZoom : zoom;
  current.current = { position, onPosition, onVisit, rendered };
  useEffect(() => setPageInput(String(page)), [page]);
  useEffect(() => {
    let disposed = false;
    let task: ReturnType<typeof getDocument> | undefined;
    setError('');
    void operations.getReviewDocument().then(result => {
      if (disposed) return;
      if (!result.ok) throw new Error(result.error.message);
      const assets = new URL(/* @vite-ignore */ '../pdf-assets/', import.meta.url).href;
      task = getDocument({
        data: new Uint8Array(result.value), cMapUrl: `${assets}cmaps/`, cMapPacked: true,
        standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`,
        isEvalSupported: false,
      });
      return task.promise.then(document => {
        if (document.numPages !== 48) throw new Error('The supplied standards document must contain 48 physical pages.');
        if (!disposed) setPdf(document);
      });
    }).catch(failure => { if (!disposed) setError(`Cannot open the bundled standards PDF: ${String(failure)}. Reinstall SWCC if its read-only resources are missing.`); });
    return () => { disposed = true; setPdf(null); void task?.destroy(); };
  }, [operations, retry]);
  useEffect(() => {
    if (!viewport.current) return;
    const root = viewport.current;
    const reader = root.parentElement!;
    const layout = reader.parentElement!;
    const measure = () => {
      const style = getComputedStyle(root);
      setWidth(Math.max(1, root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
      // Use the flow position, not the reader's sticky position after screen scrolling.
      const top = layout.getBoundingClientRect().top + window.scrollY;
      const controls = reader.getBoundingClientRect().height - root.getBoundingClientRect().height;
      setHeight(Math.max(0, Math.floor(window.innerHeight - top - controls - 24)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(reader);
    observer.observe(layout.closest('main')!);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  useEffect(() => {
    if (!pdf || !canvas.current || !viewport.current || !width) return;
    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    setRenderedKey('');
    setError('');
    const element = canvas.current;
    void pdf.getPage(page).then(pdfPage => {
      if (cancelled) return;
      const base = pdfPage.getViewport({ scale: 96 / 72 });
      const fittedZoom = Math.min(100, width / base.width * 100);
      setAutomaticZoom(fittedZoom);
      const scaled = pdfPage.getViewport({ scale: 96 / 72 * (zoomMode === 'auto' ? fittedZoom : zoom) / 100 });
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.ceil(scaled.width * ratio);
      element.height = Math.ceil(scaled.height * ratio);
      element.style.width = `${scaled.width}px`;
      element.style.height = `${scaled.height}px`;
      const context = element.getContext('2d');
      if (!context) throw new Error('Canvas rendering is unavailable.');
      renderTask = pdfPage.render({
        canvas: element, canvasContext: context, viewport: scaled,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
      });
      return renderTask.promise.then(() => {
        if (cancelled) return;
        setRenderedKey(`${page}-${zoom}-${zoomMode}-${width}`);
      });
    }).catch(failure => { if (!cancelled) setError(`Cannot render physical page ${page}: ${String(failure)}. Try again or select another page.`); });
    return () => { cancelled = true; renderTask?.cancel(); };
  }, [pdf, page, zoom, zoomMode, width, retry]);
  useLayoutEffect(() => {
    if (!rendered || !viewport.current || !canvas.current) return;
    const root = viewport.current;
    const height = canvas.current.getBoundingClientRect().height;
    const paddingTop = parseFloat(getComputedStyle(root).paddingTop);
    const previous = renderedSize.current;
    const offset = current.current.position.offset;
    const resized = previous?.page === page && (previous.width !== width || previous.height !== height);
    // Keep the passage at the viewport's top, not a scaled copy of its fixed gutter.
    root.scrollTop = resized && offset > 0
      ? (offset - previous.paddingTop / previous.height) * height + paddingTop
      : offset * height;
    renderedSize.current = { page, width, height, paddingTop };
    if (resized) current.current.onPosition(page, Math.min(1, root.scrollTop / height), zoom, zoomMode);
  }, [rendered, page, zoom, zoomMode, width]);
  useEffect(() => {
    const root = viewport.current;
    const element = canvas.current;
    if (!rendered || !root || !element) return;
    let active = false;
    let disposed = false;
    let activityEvents = 0;
    const checkVisit = () => {
      if (!active || document.visibilityState !== 'visible' || !document.hasFocus()) return;
      const pageRect = element.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const viewportTop = rootRect.top + root.clientTop;
      const viewportBottom = viewportTop + root.clientHeight;
      const visibleHeight = Math.max(0, Math.min(pageRect.bottom, viewportBottom, window.innerHeight)
        - Math.max(pageRect.top, viewportTop, 0));
      const visibleWidth = Math.max(0, Math.min(pageRect.right, rootRect.right, window.innerWidth)
        - Math.max(pageRect.left, rootRect.left, 0));
      if (visibleWidth > 0 && visibleHeight >= Math.min(pageRect.height, root.clientHeight) / 2)
        current.current.onVisit(page);
    };
    const scroll = () => {
      if (!current.current.rendered) return;
      current.current.onPosition(page, Math.min(1, root.scrollTop / element.getBoundingClientRect().height), zoom, zoomMode);
      checkVisit();
    };
    const activeChanged = (value: boolean) => {
      activityEvents++;
      active = value;
      setActivationError('');
      checkVisit();
    };
    const unsubscribe = operations.onReaderActiveChanged(activeChanged);
    void operations.getReaderActive().then(result => {
      if (disposed || activityEvents) return;
      if (!result.ok) throw new Error(result.error.message);
      activeChanged(result.value);
    }).catch(failure => {
      if (!disposed && !activityEvents) setActivationError(`Review tracking could not confirm the active reader: ${failure instanceof Error ? failure.message : String(failure)}. Keep this page visible and retry tracking.`);
    });
    const intersection = new IntersectionObserver(checkVisit, { root, threshold: [0, 0.25, 0.5, 0.75, 1] });
    intersection.observe(element);
    root.addEventListener('scroll', scroll);
    window.addEventListener('scroll', checkVisit, true);
    window.addEventListener('resize', checkVisit);
    window.addEventListener('focus', checkVisit);
    document.addEventListener('visibilitychange', checkVisit);
    return () => {
      disposed = true;
      unsubscribe();
      intersection.disconnect();
      root.removeEventListener('scroll', scroll);
      window.removeEventListener('scroll', checkVisit, true);
      window.removeEventListener('resize', checkVisit);
      window.removeEventListener('focus', checkVisit);
      document.removeEventListener('visibilitychange', checkVisit);
    };
  }, [rendered, page, zoom, zoomMode, operations, activationRetry]);
  const jump = (next: number) => {
    if (Number.isInteger(next) && next >= 1 && next <= 48) {
      if (next !== page) current.current.onPosition(next, 0, zoom, zoomMode);
    }
    else setPageInput(String(page));
  };
  const changeZoom = (direction: -1 | 1) => {
    const next = Math.round(actualZoom) + direction * 10;
    current.current.onPosition(page, position.offset, Math.max(25, Math.min(200, next)), 'manual');
  };
  return <section className="pdf-reader" aria-label="Supplied ethics PDF reader">
    <div className="reader-toolbar">
      <div className="toolbar-group">
        <button className="reader-icon" aria-label="Previous PDF page" disabled={page === 1} onClick={() => jump(page - 1)}><ChevronLeft size={18} /></button>
        <form onSubmit={event => { event.preventDefault(); jump(Number(pageInput)); }}>
          <label className="page-input">Page <input aria-label="Physical PDF page" type="number" min={1} max={48} value={pageInput}
            onChange={event => setPageInput(event.target.value)} onBlur={() => jump(Number(pageInput))} /> of 48</label>
        </form>
        <button className="reader-icon" aria-label="Next PDF page" disabled={page === 48} onClick={() => jump(page + 1)}><ChevronRight size={18} /></button>
      </div>
      <div className="toolbar-group">
        <button className="reader-icon" aria-label="Zoom out" disabled={!rendered || actualZoom <= 25} onClick={() => changeZoom(-1)}><Minus size={16} /></button>
        <span aria-label="PDF zoom">{actualZoom > 0 ? `${Math.round(actualZoom)}%` : '…'}</span>
        <button className="reader-icon" aria-label="Zoom in" disabled={!rendered || actualZoom >= 200} onClick={() => changeZoom(1)}><Plus size={16} /></button>
        <button className="reader-auto" aria-pressed={zoomMode === 'auto'} title="Automatically fit the PDF width, up to 100%."
          onClick={() => current.current.onPosition(page, position.offset, zoom, 'auto')}>Auto</button>
      </div>
    </div>
    <div className="pdf-viewport" ref={viewport} style={{ height }} tabIndex={0} role="region" aria-label="PDF page viewport">
      {!rendered && !error && <p role="status" className="reader-message">Opening physical page {page}…</p>}
      {error && <div className="reader-message" role="alert"><p>{error}</p><button onClick={() => setRetry(retry + 1)}>Retry PDF</button></div>}
      <canvas ref={canvas} role="img" aria-label={`Supplied Code of Ethics, physical page ${page}`} hidden={!rendered || Boolean(error)} />
    </div>
    {activationError && <div className="reader-message" role="alert"><p>{activationError}</p>
      <button onClick={() => setActivationRetry(value => value + 1)}>Retry review tracking</button></div>}
    <p className="reader-note">Page 1 is the cover. Only pages displayed in the active window count as viewed; this does not verify comprehension.</p>
  </section>;
}
