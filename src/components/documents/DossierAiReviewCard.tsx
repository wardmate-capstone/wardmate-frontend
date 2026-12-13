import React from 'react';
import { formatTime } from '@/lib/dateFormat';
import { ArrowDown, ArrowsClockwise, CaretDown, Clock, Sparkle } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import type { DossierAssistResultDto } from '@/lib/api/aiOcr';
import { cleanTitle, sameName, shortenQuotedTitle } from './aiReviewText';

interface DossierAiReviewCardProps {
  result: DossierAssistResultDto | null;
  loading: boolean;
  error: string | null;
  retryCountdown: number | null;
  onRunReview: () => void;
  canReview: boolean;
  disabled?: boolean;
  /** Mục giấy tờ của hồ sơ (mã + tên) để gắn từng điểm AI với mục và cuộn tới. */
  checklists?: { id: string; title: string }[];
  onGoTo?: (checklistId: string) => void;
}

/** Một điểm cán bộ cần xem. `kind` quyết định nhãn; `checklistId` để bấm tới đúng mục. */
interface Point { kind: 'missing' | 'issue' | 'mismatch'; text: string; checklistId?: string; where?: string; form?: string; doc?: string; source?: string }

/**
 * Gắn điểm với mục giấy tờ (BE chỉ trả câu chữ cho issues/missingItems): theo tên tệp có trong câu,
 * rồi theo tên mục có trong câu (chọn tên dài nhất khớp). Không tìm được thì điểm vẫn hiện, chỉ không có nút tới mục.
 */
function locate(text: string, result: DossierAssistResultDto, checklists: { id: string; title: string }[]) {
  const lower = text.toLocaleLowerCase('vi');
  const file = result.files.find(f => f.checklistId && f.fileName && lower.includes(f.fileName.toLocaleLowerCase('vi')));
  if (file?.checklistId && checklists.some(c => c.id === file.checklistId)) return file.checklistId;
  const byTitle = checklists
    .map(c => ({ id: c.id, name: cleanTitle(c.title).toLocaleLowerCase('vi') }))
    .filter(c => c.name.length >= 8 && lower.includes(c.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  return byTitle?.id;
}

/**
 * AI-OFFICER-ASSIST-01: AI hỗ trợ cán bộ rà soát cả hồ sơ — chỉ để tham khảo.
 * Bố cục: kết luận ngắn → các điểm cần xem (đánh số) → chi tiết thu gọn. Không có nhận xét gợi ý (bỏ theo chủ dự án 11/12).
 * Không dùng màu xanh "đạt", không hiện mã thô của BE.
 */
const verdict: Record<string, string> = {
  NO_ISSUES_FOUND: 'AI chưa thấy điểm bất thường',
  NEEDS_ATTENTION: 'AI gợi ý cần xem',
  INSUFFICIENT_DATA: 'AI chưa đủ dữ liệu để đối chiếu',
};
const checkLabel: Record<string, string> = { MATCH: 'Khớp', MISMATCH: 'Lệch', NOT_FOUND: 'Chưa có giấy tờ để so' };

export const DossierAiReviewCard: React.FC<DossierAiReviewCardProps> = ({
  result,
  loading,
  error,
  retryCountdown,
  onRunReview,
  canReview,
  disabled = false,
  checklists = [],
  onGoTo,
}) => {
  if (!canReview) return null;

  // Những điểm cán bộ cần xem: thiếu giấy tờ, vấn đề AI nêu, thông tin lệch giữa tờ khai và giấy tờ.
  const titleOf = (id?: string) => checklists.find(c => c.id === id)?.title;
  const points: Point[] = result
    ? [
        ...result.missingItems.map((item): Point => {
          const checklistId = checklists.find(c => sameName(c.title, item))?.id;
          return { kind: 'missing', text: 'Chưa có tệp cho mục này.', checklistId, where: item };
        }),
        ...result.issues.map((issue): Point => {
          const checklistId = locate(issue, result, checklists);
          return { kind: 'issue', text: issue, checklistId, where: titleOf(checklistId) };
        }),
        ...result.crossChecks.filter(c => c.result === 'MISMATCH').map((c): Point => {
          const file = c.sourceDocument ? result.files.find(f => f.checklistId && (f.fileName === c.sourceDocument || c.sourceDocument!.includes(f.fileName))) : undefined;
          const checklistId = file?.checklistId && checklists.some(x => x.id === file.checklistId) ? file.checklistId : undefined;
          return { kind: 'mismatch', text: `${c.field} giữa tờ khai và giấy tờ đang khác nhau.`, checklistId, where: titleOf(checklistId), form: c.valueInForm || '—', doc: c.valueInDocument || '—', source: c.sourceDocument ?? undefined };
        }),
      ]
    : [];
  const label = { missing: 'Thiếu giấy tờ', issue: 'AI thấy', mismatch: 'Thông tin lệch' } as const;
  const otherChecks = result?.crossChecks.filter(c => c.result !== 'MISMATCH') ?? [];
  const skipped = result?.files.filter(f => !f.analyzed) ?? [];
  const analyzed = (result?.files.length ?? 0) - skipped.length;
  const detailCount = otherChecks.length + skipped.length;
  const counting = Boolean(retryCountdown && retryCountdown > 0);

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 text-sm shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkle size={20} weight="fill" className="shrink-0 text-purple-600" aria-hidden />
          <h3 className="font-bold text-slate-900">AI hỗ trợ rà soát</h3>
          {result && !loading && <span className="text-xs text-slate-400">· {formatTime(result.analyzedAt)}</span>}
        </div>
        {counting ? (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <Clock size={15} weight="bold" aria-hidden />Thử lại sau {retryCountdown}s
          </span>
        ) : (
          <Button type="button" size="small" variant={result ? 'outline' : 'primary'} disabled={loading || disabled} onClick={onRunReview} className="gap-1.5">
            <ArrowsClockwise size={15} weight="bold" className={loading ? 'animate-spin' : ''} aria-hidden />
            <span>{loading ? 'AI đang xem…' : result ? 'Rà soát lại' : 'Rà soát'}</span>
          </Button>
        )}
      </div>

      {error && !loading && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</p>}

      {result && !loading && (
        <>
          <div className="space-y-1">
            <p className={`font-bold ${points.length > 0 ? 'text-amber-900' : 'text-slate-900'}`}>
              {points.length > 0 ? `AI gợi ý cần xem ${points.length} điểm` : verdict[result.overallAssessment] ?? verdict.INSUFFICIENT_DATA}
            </p>
            {result.summary && <p className="text-slate-600">{result.summary}</p>}
          </div>

          {points.length > 0 && (
            <ol className="space-y-2">
              {points.map((point, index) => {
                const where = point.where ? cleanTitle(point.where) : '';
                const open = onGoTo && point.checklistId ? () => onGoTo(point.checklistId!) : undefined;
                return (
                  <li key={index} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 sm:p-4">
                    {/* Tên mục chỉ để định vị: chữ nhỏ, tối đa 2 dòng. */}
                    <div className="flex items-start gap-3">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">{index + 1}</span>
                      <p title={where || undefined} className="line-clamp-2 min-w-0 flex-1 pt-0.5 text-xs font-medium text-slate-500">{where || 'Cả hồ sơ'}</p>
                      {open && (
                        <Button type="button" size="small" variant="outline" className="-my-1 shrink-0 gap-1 bg-white" onClick={open} aria-label={`Đến mục: ${where}`}>
                          Đến mục này <ArrowDown size={12} aria-hidden />
                        </Button>
                      )}
                    </div>
                    <div className="mt-2.5 space-y-1.5 sm:pl-9">
                      <p className="text-xs font-semibold text-amber-800">{label[point.kind]}</p>
                      <p className="text-[15px] leading-6 text-slate-900">{shortenQuotedTitle(point.text, point.where)}</p>
                      {point.kind === 'mismatch' && (
                        <dl className="grid gap-1 rounded-lg bg-white p-2.5 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-3">
                          <dt className="font-semibold text-slate-600">Tờ khai</dt><dd className="text-slate-900">{point.form}</dd>
                          <dt className="font-semibold text-slate-600">Giấy tờ{point.source ? ` (${point.source})` : ''}</dt><dd className="text-slate-900">{point.doc}</dd>
                        </dl>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {detailCount > 0 && (
            <details className="group rounded-xl border border-slate-200">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                <span>Chi tiết ({detailCount})</span>
                <CaretDown size={14} className="transition group-open:rotate-180" aria-hidden />
              </summary>
              <ul className="space-y-1.5 border-t border-slate-100 p-3 text-xs text-slate-600">
                {otherChecks.map((check, index) => (
                  <li key={`c${index}`}>
                    <span className="font-semibold text-slate-800">{check.field}:</span> {checkLabel[check.result] ?? check.result}
                    {check.valueInForm && ` · Tờ khai: ${check.valueInForm}`}
                    {check.valueInDocument && ` · Giấy tờ${check.sourceDocument ? ` (${check.sourceDocument})` : ''}: ${check.valueInDocument}`}
                    {check.note && ` · ${check.note}`}
                  </li>
                ))}
                {skipped.map(file => (
                  <li key={file.id}>
                    <span className="font-semibold text-slate-800">{file.fileName}:</span> AI chưa xem được{file.skipReason ? ` (${file.skipReason})` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <p className="text-[11px] text-slate-400">
            {analyzed > 0 && `Đã xem ${analyzed} tệp. `}
            <span className="italic">{result.disclaimer}</span>
          </p>
        </>
      )}
    </section>
  );
};
