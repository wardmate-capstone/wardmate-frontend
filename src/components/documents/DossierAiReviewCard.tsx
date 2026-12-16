import React from 'react';
import { ArrowsClockwise, Check, Clock } from '@phosphor-icons/react';
import { Button } from '@/components/ui';
import type { DossierAssistFindingDto, DossierAssistResultDto } from '@/lib/api/aiOcr';
import { cleanTitle, sameName } from './aiReviewText';
import { AiReviewPanel, crossCheckNote, type AiReviewPoint } from './AiReviewPanel';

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
  /** AI-REVIEW-COMMENT-01: chỉ có khi cán bộ đang thụ lý hồ sơ UNDER_REVIEW. */
  onAddComment?: (finding: DossierAssistFindingDto) => void;
  /** Phát hiện đã thêm thành nhận xét trong phiên làm việc. */
  isAdded?: (finding: DossierAssistFindingDto) => boolean;
  /** Số phát hiện đã có mục, chưa thêm; từ 2 trở lên thì hiện nút thêm một lần. */
  addAllCount?: number;
  onAddAll?: () => void;
}

/** Điểm AI nêu, kèm phát hiện gốc để cán bộ thêm thành nhận xét. */
type Point = AiReviewPoint & { finding?: DossierAssistFindingDto };

const findingKind: Record<string, Point['kind']> = { MISSING: 'missing', ISSUE: 'issue', MISMATCH: 'mismatch' };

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
 * AI-OFFICER-ASSIST-01: AI hỗ trợ cán bộ rà soát cả hồ sơ — chỉ để tham khảo. Giao diện dùng chung `AiReviewPanel` với người dân.
 * Phần riêng của cán bộ (AI-REVIEW-COMMENT-01): mỗi điểm có nút "Thêm nhận xét"; cán bộ sửa câu gợi ý rồi mới lưu, AI không tự thêm.
 */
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
  onAddComment,
  isAdded,
  addAllCount = 0,
  onAddAll,
}) => {
  if (!canReview) return null;

  // Những điểm cán bộ cần xem: thiếu giấy tờ, vấn đề AI nêu, thông tin lệch giữa tờ khai và giấy tờ.
  const titleOf = (id?: string) => checklists.find(c => c.id === id)?.title;
  // Từ 13/12 BE trả sẵn `findings` (đã gắn mục khi khớp tên mục thật); kết quả cũ không có thì tự ghép như trước.
  const points: Point[] = result?.findings
    ? result.findings.map((finding): Point => {
        const checklistId = finding.targetType === 'CHECKLIST_ITEM' && checklists.some(c => c.id === finding.targetId) ? finding.targetId ?? undefined : undefined;
        return { kind: findingKind[finding.kind] ?? 'issue', text: finding.message, checklistId, where: finding.targetLabel ?? undefined, finding };
      })
    : result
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
          return { kind: 'mismatch', text: `${c.field} giữa tờ khai và giấy tờ đang khác nhau.`, checklistId, where: titleOf(checklistId), compare: { form: c.valueInForm || '—', doc: c.valueInDocument || '—', source: c.sourceDocument ?? undefined } };
        }),
      ]
    : [];
  const skipped = result?.files.filter(f => !f.analyzed) ?? [];
  const notes = result ? [
    ...result.crossChecks.filter(c => c.result !== 'MISMATCH').map(crossCheckNote),
    ...skipped.map(file => ({ label: file.fileName, text: `AI chưa xem được${file.skipReason ? ` (${file.skipReason})` : ''}` })),
  ] : [];
  const counting = Boolean(retryCountdown && retryCountdown > 0);
  const added = (point: Point) => Boolean(point.finding && isAdded?.(point.finding));

  return (
    <AiReviewPanel
      loading={loading}
      error={error}
      result={result && {
        analyzedAt: result.analyzedAt, summary: result.summary, disclaimer: result.disclaimer,
        notEnoughData: result.overallAssessment === 'INSUFFICIENT_DATA', needsAttention: result.overallAssessment === 'NEEDS_ATTENTION',
        analyzedFiles: result.files.length - skipped.length,
      }}
      points={points}
      notes={notes}
      onGoTo={onGoTo}
      headerAction={counting ? (
        <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
          <Clock size={15} weight="bold" aria-hidden />Thử lại sau {retryCountdown}s
        </span>
      ) : (
        <Button type="button" size="small" variant={result ? 'outline' : 'primary'} disabled={loading || disabled} onClick={onRunReview} className="gap-1.5">
          <ArrowsClockwise size={15} weight="bold" aria-hidden />{result ? 'Rà soát lại' : 'Rà soát'}
        </Button>
      )}
      // Chỉ một điểm thì nút ở ngay điểm đó là đủ.
      addAll={onAddAll && addAllCount > 1 && <Button type="button" size="small" variant="outline" onClick={onAddAll}>Thêm {addAllCount} nhận xét</Button>}
      isDone={added}
      renderPointAction={point => point.finding && onAddComment && (added(point) ? (
        <span className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-slate-600">
          <Check size={14} weight="bold" aria-hidden />Đã thêm
        </span>
      ) : (
        <Button type="button" size="small" variant="outline" onClick={() => onAddComment(point.finding!)}>Thêm nhận xét</Button>
      ))}
    />
  );
};
