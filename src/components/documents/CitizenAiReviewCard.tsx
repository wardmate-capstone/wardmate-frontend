import { useEffect, useRef, useState } from 'react';
import {
  AI_SUPPORT_DISCLAIMER,
  aiErrorCode,
  aiOcrApi,
  citizenAiError,
  type CitizenAssistResultDto,
} from '@/lib/api/aiOcr';
import { sameName } from './aiReviewText';
import { AiReviewPanel, crossCheckNote, type AiReviewNote, type AiReviewPoint } from './AiReviewPanel';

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

/** Mục giấy tờ của hồ sơ, dùng để tìm mục theo tên khi AI chỉ trả tên (mục bắt buộc còn thiếu). */
export interface ReviewChecklistItem { checklistId: string; itemName: string }

function buildView(result: CitizenAssistResultDto, checklist: ReviewChecklistItem[]) {
  const points: AiReviewPoint[] = [];
  const notes: AiReviewNote[] = [];
  // Chỉ cho bấm tới mục còn hiển thị trong hồ sơ.
  const visibleId = (id?: string | null) => (id && checklist.some((x) => x.checklistId === id) ? id : undefined);
  const infoText = (point: { message: string; howToFix?: string | null }) => [point.message, point.howToFix].filter(Boolean).join(' ');
  for (const title of result.missingRequired) {
    points.push({ kind: 'missing', where: title, text: 'Mục bắt buộc chưa có tệp.', fix: 'Tải lên giấy tờ cho mục này.', checklistId: checklist.find((item) => sameName(item.itemName, title))?.checklistId });
  }
  for (const item of result.items) {
    const where = item.checklistId ? item.title : 'Tệp chưa gắn mục giấy tờ';
    const checklistId = visibleId(item.checklistId);
    for (const point of item.points) {
      if (point.severity === 'INFO') notes.push({ label: where, text: infoText(point), checklistId });
      else points.push({ kind: 'issue', where, text: point.message, fix: point.howToFix || undefined, checklistId });
    }
    for (const file of item.files.filter((x) => !x.analyzed)) {
      notes.push({ label: where, text: `${file.fileName}: AI chưa xem được${file.skipReason ? ` (${file.skipReason})` : ''}.`, checklistId });
    }
  }
  for (const point of result.generalPoints) {
    if (point.severity === 'INFO') notes.push({ text: infoText(point) });
    else points.push({ kind: 'issue', text: point.message, fix: point.howToFix || undefined });
  }
  // Chỉ thông tin KHÁC NHAU mới là việc cần làm; giống nhau hoặc chưa có giấy tờ để so thì để ở phần thông tin thêm.
  for (const check of result.crossChecks) {
    if (check.result !== 'MISMATCH') { notes.push(crossCheckNote(check)); continue; }
    const source = check.sourceDocument;
    const item = source ? result.items.find((x) => x.checklistId && x.files.some((file) => file.fileName && source.includes(file.fileName))) : undefined;
    points.push({
      kind: 'mismatch', where: item?.title, checklistId: visibleId(item?.checklistId),
      text: `${check.field} giữa tờ khai và giấy tờ đang khác nhau.`,
      compare: { form: check.valueInForm || '—', doc: check.valueInDocument || '—', source: source ?? undefined },
    });
  }
  return { points, notes };
}

/** Giao diện dùng chung `AiReviewPanel` với cán bộ; nút chạy rà soát nằm ở khung bên phải, cạnh nút gửi. */
export function CitizenAiReviewCard({ review, checklist = [], onGoTo }: {
  review: CitizenAiReview;
  checklist?: ReviewChecklistItem[];
  /** Cuộn tới mục giấy tờ trong danh sách. */
  onGoTo?: (checklistId: string) => void;
}) {
  const { loading, result, error, cancel } = review;
  if (!loading && !result && !error) return null;
  const view = result ? buildView(result, checklist) : { points: [], notes: [] };
  return (
    <AiReviewPanel
      loading={loading}
      error={error}
      onCancel={cancel}
      result={result && {
        analyzedAt: result.analyzedAt, summary: result.summary, cached: result.cached,
        disclaimer: result.disclaimer?.trim() || AI_SUPPORT_DISCLAIMER,
        notEnoughData: result.overall === 'NOT_ENOUGH_DATA', needsAttention: false,
        analyzedFiles: result.items.reduce((sum, item) => sum + item.files.filter((file) => file.analyzed).length, 0),
      }}
      points={view.points}
      notes={view.notes}
      onGoTo={onGoTo}
    />
  );
}
