import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowsClockwise, CaretDown, Info, Sparkle, WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import {
  AI_SUPPORT_DISCLAIMER,
  aiErrorCode,
  aiOcrApi,
  citizenAiError,
  type CitizenAssistResultDto,
} from '@/lib/api/aiOcr';
import { cleanTitle, sameName, shortenQuotedTitle } from './aiReviewText';

/**
 * AI-CITIZEN-PRECHECK-01 (11/12/2026): "AI hỗ trợ rà soát cả hồ sơ" cho người dân.
 * Quy tắc "AI chỉ hỗ trợ": chỉ gọi khi người dân bấm; không hiển thị "Hợp lệ/Đạt"; không khóa nút gửi;
 * không sửa/thay tệp; luôn hiện disclaimer.
 * Chỉ có MỘT nút bấm (ở khung bên phải, cạnh nút gửi): hook giữ trạng thái, thẻ chỉ hiện kết quả.
 */
export interface CitizenAiReview {
  loading: boolean;
  result: CitizenAssistResultDto | null;
  error: string | null;
  run: () => void;
  cancel: () => void;
}

/** `resetKey` đổi (bộ tệp/phiên bản hồ sơ đổi) thì bỏ kết quả cũ để không hiện gợi ý của bộ tệp trước. */
export function useCitizenAiReview(applicationId: string | undefined, resetKey: string, onNotEditable?: () => void): CitizenAiReview {
  const controller = useRef<AbortController | null>(null);
  const notEditable = useRef(onNotEditable);
  useEffect(() => { notEditable.current = onNotEditable; }, [onNotEditable]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CitizenAssistResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    controller.current?.abort();
    controller.current = null;
    setLoading(false);
    setResult(null);
    setError(null);
  }, [applicationId, resetKey]);
  useEffect(() => () => controller.current?.abort(), []);

  async function start() {
    if (!applicationId) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError(null);
    try {
      const value = await aiOcrApi.citizenAssist(applicationId, current.signal);
      if (controller.current === current) setResult(value);
    } catch (err: unknown) {
      if (controller.current !== current || current.signal.aborted) return;
      setError(citizenAiError(err));
      if (aiErrorCode(err) === 'ai.application_not_editable') notEditable.current?.();
    } finally {
      if (controller.current === current) setLoading(false);
    }
  }

  return {
    loading,
    result,
    error,
    run: () => void start(),
    cancel: () => {
      controller.current?.abort();
      controller.current = null;
      setLoading(false);
    },
  };
}

/**
 * Một việc người dân nên làm: câu hướng dẫn là chữ chính, lý do là chữ phụ.
 * `checklistId`: mục giấy tờ liên quan, để bấm vào thì cuộn tới đúng mục (danh sách dài không phải tự tìm).
 */
interface Action { where?: string; todo: string; why?: string; checklistId?: string }
/** Mục giấy tờ của hồ sơ, dùng để tìm mục theo tên khi AI chỉ trả tên (mục bắt buộc còn thiếu). */
export interface ReviewChecklistItem { checklistId: string; itemName: string }

function buildView(result: CitizenAssistResultDto, checklist: ReviewChecklistItem[]) {
  const actions: Action[] = [];
  const notes: Action[] = [];
  for (const title of result.missingRequired) {
    const checklistId = checklist.find((item) => sameName(item.itemName, title))?.checklistId;
    actions.push({ where: title, todo: 'Tải lên giấy tờ cho mục này.', why: 'Mục bắt buộc chưa có tệp.', checklistId });
  }
  for (const item of result.items) {
    const where = item.checklistId ? item.title : 'Tệp chưa gắn mục giấy tờ';
    // Chỉ cho bấm tới mục còn hiển thị trong hồ sơ.
    const checklistId = item.checklistId && checklist.some((x) => x.checklistId === item.checklistId) ? item.checklistId : undefined;
    for (const point of item.points) {
      if (point.severity === 'INFO') notes.push({ where, todo: [point.message, point.howToFix].filter(Boolean).join(' '), checklistId });
      else actions.push(point.howToFix ? { where, todo: point.howToFix, why: point.message, checklistId } : { where, todo: point.message, checklistId });
    }
    for (const file of item.files.filter((x) => !x.analyzed)) {
      notes.push({ where, todo: `${file.fileName}: AI chưa xem được${file.skipReason ? ` (${file.skipReason})` : ''}.`, checklistId });
    }
  }
  for (const point of result.generalPoints) {
    if (point.severity === 'INFO') notes.push({ todo: [point.message, point.howToFix].filter(Boolean).join(' ') });
    else actions.push(point.howToFix ? { todo: point.howToFix, why: point.message } : { todo: point.message });
  }
  // Chỉ thông tin KHÁC NHAU mới là việc cần làm; giống nhau hoặc chưa có giấy tờ để so thì để ở phần thông tin thêm.
  const otherChecks = result.crossChecks.filter((check) => check.result !== 'MISMATCH');
  for (const check of result.crossChecks.filter((x) => x.result === 'MISMATCH')) {
    actions.push({
      where: 'Đối chiếu thông tin',
      todo: `Xem lại ${check.field.toLowerCase()}: tờ khai và giấy tờ đang ghi khác nhau.`,
      why: `Tờ khai: ${check.valueInForm || '—'} · Giấy tờ${check.sourceDocument ? ` (${check.sourceDocument})` : ''}: ${check.valueInDocument || '—'}`,
    });
  }
  return { actions, notes, otherChecks };
}

const crossLabel: Record<string, string> = { MATCH: 'giống nhau', NOT_FOUND: 'chưa có giấy tờ để so' };

export function CitizenAiReviewCard({ review, applicationId, checklist = [], onGoTo }: {
  review: CitizenAiReview;
  applicationId: string;
  checklist?: ReviewChecklistItem[];
  /** Cuộn tới mục giấy tờ trong danh sách. */
  onGoTo?: (checklistId: string) => void;
}) {
  const { loading, result, error, cancel } = review;
  if (!loading && !result && !error) return null;
  const view = result ? buildView(result, checklist) : null;
  const goTo = (action: Action) => (onGoTo && action.checklistId ? () => onGoTo(action.checklistId!) : undefined);
  const analyzed = result?.items.reduce((sum, item) => sum + item.files.filter((file) => file.analyzed).length, 0) ?? 0;
  const details = view ? view.notes.length + view.otherChecks.length : 0;
  const meta = result ? [analyzed > 0 ? `Đã xem ${analyzed} tệp` : '', result.cached ? 'kết quả lần trước' : ''].filter(Boolean).join(' · ') : '';

  return (
    <section aria-labelledby={`ai-review-${applicationId}`} className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/50 p-4 sm:p-5 text-sm">
      <div className="flex items-center gap-2">
        <Sparkle size={20} weight="fill" className="shrink-0 text-amber-600" aria-hidden />
        <h3 id={`ai-review-${applicationId}`} className="text-base font-bold text-slate-900">AI hỗ trợ rà soát hồ sơ</h3>
      </div>

      {loading && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-amber-900">
          <ArrowsClockwise size={16} className="animate-spin shrink-0" aria-hidden />
          <span className="flex-1">AI đang xem hồ sơ…</span>
          <Button type="button" size="small" variant="ghost" onClick={cancel}>Hủy</Button>
        </div>
      )}

      {error && !loading && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-red-800">{error}</p>}

      {result && view && !loading && (
        <>
          {/* Phần chính: một câu tóm tắt rồi danh sách việc nên làm, đánh số để làm lần lượt. */}
          <div className="space-y-1">
            <p className="font-bold text-slate-900">
              {view.actions.length > 0
                ? `AI gợi ý bạn xem lại ${view.actions.length} điểm`
                : result.overall === 'NOT_ENOUGH_DATA' ? 'AI chưa đủ dữ liệu để hỗ trợ' : 'AI chưa thấy điểm cần xem lại'}
            </p>
            {result.summary && <p className="text-slate-700">{result.summary}</p>}
          </div>

          {view.actions.length > 0 && (
            <ol className="space-y-2">
              {view.actions.map((action, index) => {
                const open = goTo(action);
                const where = action.where ? cleanTitle(action.where) : '';
                return (
                  <li key={index} className="rounded-xl border border-amber-200 bg-white p-3 sm:p-4">
                    {/* Tên mục chỉ để định vị: chữ nhỏ, tối đa 2 dòng (tên mục có thể là cả đoạn quy định). */}
                    <div className="flex items-start gap-3">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">{index + 1}</span>
                      {where && <p title={where} className="line-clamp-2 min-w-0 flex-1 pt-0.5 text-xs font-medium text-slate-500">{where}</p>}
                      {open && (
                        <Button type="button" size="small" variant="outline" className="-my-1 shrink-0 gap-1" onClick={open} aria-label={`Đến mục: ${where}`}>
                          Đến mục này <ArrowDown size={12} aria-hidden />
                        </Button>
                      )}
                    </div>
                    {/* Phần chính dễ đọc: AI thấy gì và nên sửa thế nào. */}
                    <dl className="mt-2.5 space-y-2 sm:pl-9">
                      {action.why && (
                        <div>
                          <dt className="text-xs font-semibold text-amber-800">AI thấy</dt>
                          <dd className="text-[15px] leading-6 text-slate-800">{action.why}</dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-xs font-semibold text-emerald-800">{action.why ? 'Cách sửa' : 'AI gợi ý'}</dt>
                        <dd className="text-[15px] font-semibold leading-6 text-slate-900">{shortenQuotedTitle(action.todo, action.where)}</dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Phần phụ: thu gọn, ai cần mới mở. */}
          {details > 0 && (
            <details className="group rounded-xl border border-slate-200 bg-white">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                <span>Thông tin thêm ({details})</span>
                <CaretDown size={14} className="transition group-open:rotate-180" aria-hidden />
              </summary>
              <ul className="space-y-2 border-t border-slate-100 p-3 text-xs text-slate-600">
                {view.notes.map((note, index) => (
                  <li key={`n${index}`} className="flex gap-2">
                    <Info size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
                    <span>
                      {note.where && (goTo(note)
                        ? <button type="button" onClick={goTo(note)} className="font-semibold text-red-800 underline-offset-2 hover:underline">{note.where}</button>
                        : <span className="font-semibold">{note.where}</span>)}
                      {note.where && ': '}{note.todo}
                    </span>
                  </li>
                ))}
                {view.otherChecks.map((check, index) => (
                  <li key={`c${index}`} className="flex gap-2">
                    <WarningCircle size={14} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
                    <span><span className="font-semibold">{check.field}:</span> {crossLabel[check.result] ?? check.result}{check.note ? `. ${check.note}` : ''}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <p className="text-xs text-slate-500">
            {meta && `${meta}. `}
            <span className="italic">{result.disclaimer?.trim() || AI_SUPPORT_DISCLAIMER}</span>
          </p>
        </>
      )}
    </section>
  );
}
