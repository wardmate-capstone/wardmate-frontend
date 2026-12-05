import type { GeneratedDocumentDto } from '@/lib/api/documentForms';

/**
 * PDF-DEDUP-1205: BE hiện tạo bản PDF mới mỗi lần gọi generate-pdf, nên một tờ khai có thể có nhiều bản giống nhau.
 * Giao diện chỉ dùng bản mới nhất và chỉ cho tạo lại khi tờ khai đổi sau bản đó.
 */
const time = (value?: string | null) => { const parsed = value ? Date.parse(value) : NaN; return Number.isFinite(parsed) ? parsed : null; };

export function latestPdf<T extends Pick<GeneratedDocumentDto, 'createdAtUtc'>>(items: readonly T[]): T | undefined {
  return items.reduce<T | undefined>((best, item) => !best || (time(item.createdAtUtc) ?? 0) > (time(best.createdAtUtc) ?? 0) ? item : best, undefined);
}

/** Có bản PDF và bản đó không cũ hơn lần cập nhật tờ khai. Không biết thời điểm cập nhật thì coi bản đã có là dùng được. */
export function pdfIsCurrent(pdf: Pick<GeneratedDocumentDto, 'createdAtUtc'> | undefined, submissionUpdatedAt?: string | null) {
  if (!pdf) return false;
  const updated = time(submissionUpdatedAt); const created = time(pdf.createdAtUtc);
  return updated === null || created === null || created >= updated;
}
