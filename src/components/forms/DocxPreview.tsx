import { useEffect, useRef, useState } from 'react';
import { Button, Skeleton, ErrorAlert } from '@/components/ui';
import { appendDocxEmbeddedHtml, readDocxEmbeddedHtml } from '@/lib/docxEmbeddedHtml';

const frameHtml = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:;"><style>html,body{margin:0;background:#e2e8f0}body{overflow:auto}.docx-wrapper{width:max-content;min-width:100%;box-sizing:border-box;padding:20px!important}section.docx{margin-bottom:20px!important}a{pointer-events:none}</style></head><body><div id="styles"></div><div id="document"></div></body></html>`;

/** Isolate document CSS/links from the application; no scripts or network in the frame. */
export function DocxPreview({ blob, onReady, frameClassName = 'h-[55dvh] min-h-72', bare = false }: {
  blob: Blob;
  /** Gọi mỗi lần dựng xong (kể cả dựng lại), trả về tài liệu trong khung để tô/cuộn tới đoạn. */
  onReady?: (doc: Document) => void;
  frameClassName?: string;
  /** Chỉ hiện tài liệu (bỏ dòng ghi chú và nút thu phóng; luôn vừa khung), dùng cho khung so sánh gọn. */
  bare?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const onReadyRef = useRef(onReady);
  useEffect(() => { onReadyRef.current = onReady; });
  const generation = useRef(0);
  const effectiveZoom = useRef(1);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [zoom, setZoom] = useState<number | 'fit'>('fit');

  useEffect(() => {
    if (status !== 'ready') return;
    const element = frame.current;
    const body = element?.contentDocument?.body;
    if (!element || !body) return;
    const resize = () => {
      body.style.zoom = '1';
      effectiveZoom.current = zoom === 'fit' ? Math.min(1, element.clientWidth / Math.max(1, body.scrollWidth)) : zoom / 100;
      body.style.zoom = String(effectiveZoom.current);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [status, zoom]);

  const render = async () => {
    const element = frame.current;
    const document = element?.contentDocument;
    const body = document?.getElementById('document');
    const styles = document?.getElementById('styles');
    if (!element || !document || !body || !styles) return;
    const current = ++generation.current;
    setStatus('loading');
    try {
      const { renderAsync } = await import('docx-preview');
      const bytes = await blob.arrayBuffer();
      if (!element.isConnected || generation.current !== current) return;
      await renderAsync(bytes, body, styles, { useBase64URL: true, renderAltChunks: false, renderComments: false });
      if (!element.isConnected || generation.current !== current) return;
      document.querySelectorAll('a').forEach(link => link.removeAttribute('href'));
      if (!body.textContent?.trim() && !body.querySelector('img, svg, table, canvas')) {
        const html = await readDocxEmbeddedHtml(bytes);
        if (!element.isConnected || generation.current !== current) return;
        if (html) appendDocxEmbeddedHtml(body.querySelector('section.docx article') ?? body, html);
      }
      if (!body.textContent?.trim() && !body.querySelector('img, svg, table, canvas')) {
        setStatus('error');
        return;
      }
      setStatus('ready');
      onReadyRef.current?.(document);
    } catch {
      if (element.isConnected && generation.current === current) setStatus('error');
    }
  };

  return <div className={bare ? 'h-full' : 'space-y-3'}>
    {!bare && <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-600">Bản xem trước có thể khác đôi chút so với Word.</p>
      <div className="flex gap-1" aria-label="Thu phóng bản xem trước">
        <Button size="small" variant="ghost" disabled={status !== 'ready'} aria-label="Thu nhỏ" onClick={() => setZoom(Math.max(Math.min(5, effectiveZoom.current * 100), Math.round(effectiveZoom.current * 100 - 10)))}>−</Button>
        <Button size="small" variant="outline" disabled={status !== 'ready'} onClick={() => setZoom('fit')}>{zoom === 'fit' ? 'Vừa khung' : `${zoom}% · Vừa khung`}</Button>
        <Button size="small" variant="ghost" disabled={status !== 'ready'} aria-label="Phóng to" onClick={() => setZoom(Math.min(200, Math.round(effectiveZoom.current * 100 + 10)))}>+</Button>
      </div>
    </div>}
    {status === 'loading' && (
      <div role="status" aria-label="Đang dựng bản xem trước" className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <Skeleton className="h-6 w-1/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-4/6" />
        <div className="pt-4 space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    )}
    {status === 'error' && <ErrorAlert retryLabel="Thử dựng lại" onRetry={() => void render()}>Không thể xem trước tệp Word này trên web. Hãy tải tệp xuống và mở bằng Word.</ErrorAlert>}
    <iframe ref={frame} title="Nội dung biểu mẫu Word" sandbox="allow-same-origin" referrerPolicy="no-referrer" srcDoc={frameHtml} onLoad={() => void render()} className={`${frameClassName} w-full rounded-xl border border-slate-200 bg-slate-200 ${status === 'error' ? 'hidden' : status === 'loading' ? 'invisible' : ''}`} />
  </div>;
}
