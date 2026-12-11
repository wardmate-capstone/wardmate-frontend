import React from 'react';
import { formatTime } from '@/lib/dateFormat';
import { ArrowsClockwise, CaretDown, Clock, Sparkle } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import type { DossierAssistResultDto } from '@/lib/api/aiOcr';

interface DossierAiReviewCardProps {
  result: DossierAssistResultDto | null;
  loading: boolean;
  error: string | null;
  retryCountdown: number | null;
  onRunReview: () => void;
  canReview: boolean;
  disabled?: boolean;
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
}) => {
  if (!canReview) return null;

  // Những điểm cán bộ cần xem: thiếu giấy tờ, vấn đề AI nêu, thông tin lệch giữa tờ khai và giấy tờ.
  const points: { text: string; detail?: string }[] = result
    ? [
        ...result.missingItems.map(item => ({ text: `Thiếu: ${item}` })),
        ...result.issues.map(issue => ({ text: issue })),
        ...result.crossChecks.filter(c => c.result === 'MISMATCH').map(c => ({
          text: `Lệch ${c.field.toLowerCase()}`,
          detail: `Tờ khai: ${c.valueInForm || '—'} · Giấy tờ: ${c.valueInDocument || '—'}`,
        })),
      ]
    : [];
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
              {points.map((point, index) => (
                <li key={index} className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">{index + 1}</span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-slate-900">{point.text}</p>
                    {point.detail && <p className="text-xs text-slate-600">{point.detail}</p>}
                  </div>
                </li>
              ))}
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
