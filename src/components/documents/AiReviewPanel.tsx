import { useId, type ReactNode } from 'react';
import { ArrowDown, ArrowsClockwise, CaretDown, Sparkle } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import { formatTime } from '@/lib/dateFormat';
import { cleanTitle, groupByItem, shortenQuotedTitle } from './aiReviewText';
import { AiTextList } from './AiTextList';

/**
 * Thẻ "AI hỗ trợ rà soát hồ sơ" dùng CHUNG cho người dân và cán bộ, để hai bên luôn cùng một kiểu.
 * Khác biệt duy nhất được truyền vào: nút ở đầu thẻ (`headerAction`) và phần nhận xét của cán bộ (`addAll`, `renderPointAction`).
 * Bố cục: kết luận ngắn → các điểm gom theo từng mục hồ sơ → phần thu gọn (tóm tắt của AI, thông tin thêm).
 * Không dùng màu xanh "đạt", không hiện "Hợp lệ"; luôn có câu miễn trừ.
 */
export interface AiReviewPoint {
  kind: 'missing' | 'issue' | 'mismatch';
  /** AI thấy gì. */
  text: string;
  /** Nên sửa thế nào (nếu AI có nêu). */
  fix?: string;
  /** Tên mục giấy tờ; bỏ trống là điểm chung cho cả hồ sơ. */
  where?: string;
  /** Có thì bấm được để tới đúng mục. */
  checklistId?: string;
  compare?: { form: string; doc: string; source?: string };
}
export interface AiReviewNote { label?: string; text: string; checklistId?: string }
interface CrossCheck { field: string; result: string; valueInForm?: string | null; valueInDocument?: string | null; sourceDocument?: string | null; note?: string | null }

const kindLabel = { missing: 'Thiếu giấy tờ', issue: 'AI thấy', mismatch: 'Thông tin lệch' } as const;
const checkLabel: Record<string, string> = { MATCH: 'giống nhau', MISMATCH: 'khác nhau', NOT_FOUND: 'chưa có giấy tờ để so' };

/** Dòng đối chiếu không cần xử lý, để trong phần thu gọn. */
export const crossCheckNote = (check: CrossCheck): AiReviewNote => ({
  label: check.field,
  text: [
    checkLabel[check.result] ?? check.result,
    check.valueInForm && `Tờ khai: ${check.valueInForm}`,
    check.valueInDocument && `Giấy tờ${check.sourceDocument ? ` (${check.sourceDocument})` : ''}: ${check.valueInDocument}`,
    check.note,
  ].filter(Boolean).join(' · '),
});

export function AiReviewPanel<T extends AiReviewPoint>({ loading, error, result, points, notes, onGoTo, onCancel, headerAction, addAll, renderPointAction, isDone }: {
  loading: boolean;
  error: string | null;
  result: { analyzedAt: string; summary: string; notEnoughData: boolean; needsAttention: boolean; analyzedFiles: number; cached?: boolean; disclaimer: string } | null;
  points: T[];
  notes: AiReviewNote[];
  onGoTo?: (checklistId: string) => void;
  onCancel?: () => void;
  headerAction?: ReactNode;
  addAll?: ReactNode;
  renderPointAction?: (point: T) => ReactNode;
  isDone?: (point: T) => boolean;
}) {
  const id = useId();
  const groups = groupByItem(points);
  // Đã có điểm theo từng mục thì đoạn tóm tắt (lặp lại các điểm đó) nằm trong phần thu gọn.
  const summaryInDetails = groups.length > 0 && Boolean(result?.summary);
  const verdict = points.length > 0 ? `AI gợi ý xem lại ${points.length} điểm`
    : result?.notEnoughData ? 'AI chưa đủ dữ liệu để hỗ trợ'
    : result?.needsAttention ? 'AI gợi ý xem lại hồ sơ' : 'AI chưa thấy điểm cần xem lại';
  const meta = result ? [result.analyzedFiles > 0 ? `Đã xem ${result.analyzedFiles} tệp` : '', result.cached ? 'kết quả lần trước' : ''].filter(Boolean).join(' · ') : '';

  return (
    <section aria-labelledby={id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkle size={20} weight="fill" className="shrink-0 text-purple-600" aria-hidden />
          <h3 id={id} className="text-base font-bold text-slate-900">AI hỗ trợ rà soát hồ sơ</h3>
          {result && !loading && <span className="text-xs text-slate-500">{formatTime(result.analyzedAt)}</span>}
        </div>
        {headerAction}
      </div>

      {loading && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-slate-700">
          <ArrowsClockwise size={16} className="shrink-0 animate-spin" aria-hidden />
          <span className="flex-1">AI đang xem hồ sơ…</span>
          {onCancel && <Button type="button" size="small" variant="ghost" onClick={onCancel}>Hủy</Button>}
        </div>
      )}

      {error && !loading && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-red-800">{error}</p>}

      {result && !loading && (
        <>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={`font-bold ${points.length > 0 ? 'text-amber-900' : 'text-slate-900'}`}>{verdict}</p>
              {addAll}
            </div>
            {result.summary && !summaryInDetails && <AiTextList text={result.summary} className="text-slate-700" />}
          </div>

          {groups.length > 0 && (
            <ul className="space-y-3">
              {groups.map(group => (
                <li key={group.checklistId ?? group.title} className="overflow-hidden rounded-xl border border-amber-200">
                  <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-3 py-2.5 sm:px-4">
                    <h4 title={group.title || undefined} className="line-clamp-2 min-w-0 font-bold text-slate-900">{group.title || 'Chung cho cả hồ sơ'}</h4>
                    {onGoTo && group.checklistId && (
                      <Button type="button" size="small" variant="ghost" className="shrink-0 gap-1" onClick={() => onGoTo(group.checklistId!)} aria-label={`Đến mục: ${group.title}`}>
                        Đến mục này <ArrowDown size={12} aria-hidden />
                      </Button>
                    )}
                  </div>
                  <ul className="divide-y divide-slate-200">
                    {group.points.map((point, index) => (
                      <li key={index} className={`space-y-2 p-3 sm:px-4 ${isDone?.(point) ? 'bg-slate-50' : 'bg-white'}`}>
                        <div>
                          <p className={`text-xs font-semibold ${point.kind === 'missing' ? 'text-red-700' : 'text-amber-800'}`}>{kindLabel[point.kind]}</p>
                          <AiTextList text={shortenQuotedTitle(point.text, point.where)} className="text-[15px] leading-6 text-slate-900" />
                        </div>
                        {point.compare && (
                          <dl className="grid gap-1 rounded-lg bg-slate-50 p-2.5 sm:grid-cols-[auto_1fr] sm:gap-x-3">
                            <dt className="font-semibold text-slate-600">Tờ khai</dt><dd className="text-slate-900">{point.compare.form}</dd>
                            <dt className="font-semibold text-slate-600">Giấy tờ{point.compare.source ? ` (${point.compare.source})` : ''}</dt><dd className="text-slate-900">{point.compare.doc}</dd>
                          </dl>
                        )}
                        {point.fix && (
                          <div>
                            <p className="text-xs font-semibold text-slate-600">Cách sửa</p>
                            <AiTextList text={shortenQuotedTitle(point.fix, point.where)} className="text-[15px] font-semibold leading-6 text-slate-900" />
                          </div>
                        )}
                        {renderPointAction?.(point)}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          {(notes.length > 0 || summaryInDetails) && (
            <details className="group rounded-xl border border-slate-200">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                <span>{summaryInDetails ? (notes.length > 0 ? 'Tóm tắt của AI và thông tin thêm' : 'Tóm tắt của AI') : 'Thông tin thêm'}</span>
                <CaretDown size={14} className="transition group-open:rotate-180" aria-hidden />
              </summary>
              {summaryInDetails && <div className="border-t border-slate-100 p-3"><AiTextList text={result.summary} className="text-slate-700" /></div>}
              {notes.length > 0 && (
                <ul className="space-y-2 border-t border-slate-100 p-3 text-xs text-slate-600">
                  {notes.map((note, index) => (
                    <li key={index}>
                      {note.label && (onGoTo && note.checklistId
                        ? <button type="button" onClick={() => onGoTo(note.checklistId!)} className="font-semibold text-red-800 underline-offset-2 hover:underline">{cleanTitle(note.label)}</button>
                        : <span className="font-semibold text-slate-800">{cleanTitle(note.label)}</span>)}
                      {note.label && ': '}{note.text}
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}

          <p className="text-xs text-slate-500">
            {meta && `${meta}. `}
            <span className="italic">{result.disclaimer}</span>
          </p>
        </>
      )}
    </section>
  );
}
