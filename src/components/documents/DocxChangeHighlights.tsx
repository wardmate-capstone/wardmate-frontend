import { useCallback, useEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { Badge, Button, ErrorAlert, Skeleton } from '@/components/ui';
import { docxChangeKind, locateDocxChanges, type DocxChangeInput, type DocxChangeKind, type DocxSide } from '@/lib/docxDiffLocate';
import { cn } from '@/lib/utils';

/** Một dòng của API so sánh tờ khai (FileFieldDiffDto) */
export type DocxChange = DocxChangeInput & { fieldLabel: string };

// Kiểu tô trong khung xem trước docx-preview (khung chặn script nhưng cho phép <style> nội tuyến)
const PREVIEW_CSS = `
.wm-diff{border-radius:2px;scroll-margin:80px;transition:background-color .2s,box-shadow .2s}
.wm-diff-modified{background:#fef3c7!important;box-shadow:inset 4px 0 0 #d97706}
.wm-diff-added{background:#dcfce7!important;box-shadow:inset 4px 0 0 #16a34a}
.wm-diff-removed{background:#fee2e2!important;box-shadow:inset 4px 0 0 #dc2626;text-decoration:line-through;text-decoration-color:#f87171}
.wm-diff-active{box-shadow:inset 4px 0 0 #b91c1c,0 0 0 2px #b91c1c}
.wm-diff-modified.wm-diff-active{background:#fde68a!important}
.wm-diff-added.wm-diff-active{background:#bbf7d0!important}
.wm-diff-removed.wm-diff-active{background:#fecaca!important}
.wm-diff-flash{animation:wm-diff-flash 1.2s ease-out}
@keyframes wm-diff-flash{0%,40%{box-shadow:inset 4px 0 0 #b91c1c,0 0 0 6px rgba(185,28,28,.35)}}
@media (prefers-reduced-motion:reduce){.wm-diff-flash{animation:none}}`;
const CLASSES = ['wm-diff', 'wm-diff-modified', 'wm-diff-added', 'wm-diff-removed', 'wm-diff-active', 'wm-diff-flash'];

/** Các đoạn có chữ trong phần thân bản dựng (bỏ đầu trang, chân trang, chú thích cuối trang). */
function previewParagraphs(doc: Document) {
  return Array.from(doc.querySelectorAll<HTMLElement>('section.docx article p')).filter(el => (el.textContent ?? '').trim());
}

/**
 * Tô các đoạn thay đổi trong một khung xem trước docx-preview (bản cũ hoặc bản mới) và cuộn tới đoạn khi chọn.
 * `doc` là tài liệu trong khung, có sau khi dựng xong (DocxPreview.onReady).
 */
export function usePreviewHighlights(doc: Document | undefined, changes: DocxChange[] | undefined, side: DocxSide, active: string | undefined) {
  const [targets, setTargets] = useState<Map<string, HTMLElement[]>>();

  useEffect(() => {
    if (!doc || !changes) return;
    if (!doc.getElementById('wm-diff-style')) {
      const style = doc.createElement('style');
      style.id = 'wm-diff-style';
      style.textContent = PREVIEW_CSS;
      doc.head.appendChild(style);
    }
    const paragraphs = previewParagraphs(doc);
    const located = new Map<string, HTMLElement[]>();
    locateDocxChanges(paragraphs.map(el => el.textContent ?? ''), changes, side, (outer, inner) => paragraphs[outer].contains(paragraphs[inner]))
      .forEach((indices, key) => located.set(key, indices.map(i => paragraphs[i])));
    for (const change of changes) {
      located.get(change.fieldKey)?.forEach(el => el.classList.add('wm-diff', `wm-diff-${docxChangeKind(change)}`));
    }
    setTargets(located);
    return () => located.forEach(elements => elements.forEach(el => el.classList.remove(...CLASSES)));
  }, [doc, changes, side]);

  // Đánh dấu đoạn đang chọn
  useEffect(() => {
    const elements = active ? targets?.get(active) ?? [] : [];
    elements.forEach(el => el.classList.add('wm-diff-active'));
    return () => elements.forEach(el => el.classList.remove('wm-diff-active'));
  }, [active, targets]);

  /** Cuộn khung tới đoạn và nhấp nháy; trả về false khi bên này không có đoạn đó. */
  const reveal = useCallback((key: string) => {
    const elements = targets?.get(key);
    if (!elements?.length) return false;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    elements[0].scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    elements.forEach(el => {
      el.classList.remove('wm-diff-flash');
      void el.offsetWidth; // chạy lại hiệu ứng khi bấm lại cùng mục
      el.classList.add('wm-diff-flash');
    });
    return true;
  }, [targets]);

  return { targets, reveal };
}

const kindView: Record<DocxChangeKind, { label: string; variant: 'warning' | 'success' | 'danger' }> = {
  modified: { label: 'Đã sửa', variant: 'warning' },
  added: { label: 'Thêm mới', variant: 'success' },
  removed: { label: 'Đã xóa', variant: 'danger' },
};

/**
 * Danh sách thay đổi của tờ khai: −cũ / +mới, bấm để nhảy tới, nút trước/sau.
 * `canJump(key)` cho biết mục có vị trí ở ít nhất một bên; `undefined` khi còn đang tìm vị trí.
 */
export function DocxChangeList({ changes, isPending, error, onRetry, retrying, active, onSelect, canJump, className, emptyText = 'Chữ trong tờ khai không đổi.' }: {
  changes?: DocxChange[];
  isPending?: boolean;
  error?: string;
  onRetry?: () => void;
  retrying?: boolean;
  active?: string;
  onSelect: (key: string) => void;
  canJump?: (key: string) => boolean;
  className?: string;
  emptyText?: string;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const items = changes ?? [];
  const jumpable = canJump ? items.filter(x => canJump(x.fieldKey)).map(x => x.fieldKey) : [];
  const position = active ? jumpable.indexOf(active) : -1;
  const step = (delta: number) => {
    if (!jumpable.length) return;
    onSelect(jumpable[position < 0 ? (delta > 0 ? 0 : jumpable.length - 1) : (position + delta + jumpable.length) % jumpable.length]);
  };
  const missing = canJump ? items.length - jumpable.length : 0;

  // Mục đang chọn luôn hiện trong danh sách
  useEffect(() => {
    if (!active) return;
    listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex min-h-12 items-center justify-between gap-2 border-b border-slate-200 px-3 py-1">
        <p className="text-sm font-semibold text-slate-800">{changes ? `${items.length} chỗ thay đổi` : 'Chỗ thay đổi'}</p>
        {jumpable.length > 1 && (
          <div className="flex items-center gap-1">
            <span className="text-xs tabular-nums text-slate-500" aria-live="polite">{position >= 0 ? `${position + 1}/${jumpable.length}` : `${jumpable.length} chỗ`}</span>
            <Button size="icon" variant="ghost" className="size-10" aria-label="Chỗ thay đổi trước" onClick={() => step(-1)}><CaretLeft size={16} aria-hidden="true" /></Button>
            <Button size="icon" variant="ghost" className="size-10" aria-label="Chỗ thay đổi sau" onClick={() => step(1)}><CaretRight size={16} aria-hidden="true" /></Button>
          </div>
        )}
      </div>

      {isPending ? (
        <div role="status" aria-label="Đang so sánh" className="space-y-2 p-3">
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
        </div>
      ) : error ? (
        <div className="p-3"><ErrorAlert retryLabel={onRetry ? 'Thử lại' : undefined} retrying={retrying} onRetry={onRetry}>{error}</ErrorAlert></div>
      ) : !items.length ? (
        <p className="p-3 text-sm text-slate-600">{emptyText}</p>
      ) : (
        <>
          <p className="flex flex-wrap gap-x-3 gap-y-1 px-3 pt-2 text-[11px] text-slate-600">
            <span className="flex items-center gap-1"><span aria-hidden="true" className="size-3 rounded-sm border-l-4 border-amber-600 bg-amber-100" />Đã sửa</span>
            <span className="flex items-center gap-1"><span aria-hidden="true" className="size-3 rounded-sm border-l-4 border-emerald-600 bg-emerald-100" />Thêm mới</span>
            <span className="flex items-center gap-1"><span aria-hidden="true" className="size-3 rounded-sm border-l-4 border-red-600 bg-red-100" />Đã xóa</span>
            {!canJump && <span>Đang tìm vị trí trong tệp…</span>}
          </p>
          <ol ref={listRef} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
            {items.map(change => {
              const kind = docxChangeKind(change);
              const jump = canJump?.(change.fieldKey) ?? false;
              const isActive = active === change.fieldKey;
              const body = (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-semibold text-slate-700">{change.fieldLabel}</span>
                    <Badge variant={kindView[kind].variant} className="shrink-0 px-1.5 py-0 text-[11px]">{kindView[kind].label}</Badge>
                  </span>
                  {change.oldExists && (
                    <span className={cn('mt-1 block line-clamp-2 text-xs text-red-800', kind !== 'removed' && 'line-through decoration-red-300')}>
                      <span className="sr-only">Lần trước: </span>{change.oldValue || '(trống)'}
                    </span>
                  )}
                  {change.newExists && (
                    <span className="mt-0.5 block line-clamp-3 text-xs text-emerald-900">
                      <span className="sr-only">Lần này: </span>{change.newValue || '(trống)'}
                    </span>
                  )}
                  {canJump && !jump && <span className="mt-1 block text-[11px] italic text-slate-500">Không chỉ ra được vị trí trong tệp.</span>}
                </>
              );
              return (
                <li key={change.fieldKey} data-key={change.fieldKey}>
                  {jump ? (
                    <button
                      type="button"
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => onSelect(change.fieldKey)}
                      className={cn(
                        'block min-h-11 w-full rounded-lg border bg-white px-2.5 py-2 text-left transition-colors hover:border-red-300 hover:bg-red-50/40 focus-visible:outline-2 focus-visible:outline-red-700',
                        isActive ? 'border-red-600 ring-1 ring-red-600' : 'border-slate-200',
                      )}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-white/70 px-2.5 py-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
          {missing > 0 && (
            <p className="border-t border-slate-200 px-3 py-2 text-[11px] text-slate-500">{missing} chỗ không chỉ ra được trong tệp; xem chữ cũ/mới ở danh sách trên.</p>
          )}
        </>
      )}
    </div>
  );
}
