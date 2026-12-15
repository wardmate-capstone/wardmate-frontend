import { formatDate } from '@/lib/dateFormat';

/**
 * DEADLINE-OUTCOME-01 (13/12): kết quả hạn tiền kiểm do BE tính cho mọi hồ sơ, kể cả hồ sơ đã xong.
 * LATE = đã xác nhận sẵn sàng nhưng sau hạn; OVERDUE = đang xử lý và đã quá hạn.
 * CLOSED / UNKNOWN / NOT_APPLICABLE không hiện nhãn.
 */
const OUTCOME: Record<string, { label: string; className: string }> = {
  LATE: { label: 'Hoàn thành trễ hạn', className: 'border-red-200 bg-red-50 text-red-700' },
  OVERDUE: { label: 'Quá hạn', className: 'border-red-200 bg-red-100 text-red-800' },
  ON_TIME: { label: 'Đúng hạn', className: 'border-slate-200 bg-slate-50 text-slate-600' },
  PENDING: { label: 'Trong hạn', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
};

export const deadlineOutcomeLabel = (outcome?: string | null) => (outcome ? OUTCOME[outcome.toUpperCase()]?.label : undefined);

/** Bộ lọc danh sách: giá trị gửi lên `deadlineOutcome` (nhiều giá trị cách dấu phẩy). */
export const DEADLINE_FILTER_OPTIONS = [
  { value: '', label: 'Mọi hạn tiền kiểm' },
  { value: 'OVERDUE', label: 'Đang quá hạn' },
  { value: 'LATE,OVERDUE', label: 'Từng quá hạn' },
  { value: 'LATE', label: 'Hoàn thành trễ' },
];

/** "Trễ 2 giờ 15 phút làm việc" từ số phút làm việc BE trả về. */
export function lateWorkingText(minutes?: number | null) {
  if (minutes == null || minutes <= 0) return undefined;
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const parts = [hours ? `${hours} giờ` : '', rest || !hours ? `${rest} phút` : ''].filter(Boolean);
  return `Trễ ${parts.join(' ')} làm việc`;
}

export function DeadlineOutcomeBadge({ outcome, dueAtUtc }: { outcome?: string | null; dueAtUtc?: string | null }) {
  const key = outcome?.toUpperCase() ?? '';
  const item = OUTCOME[key];
  if (!item) return null;
  // Trong hạn thì kèm ngày hạn để cán bộ biết còn bao lâu.
  const text = key === 'PENDING' && dueAtUtc ? `${item.label} · ${formatDate(dueAtUtc)}` : item.label;
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${item.className}`} title={key === 'PENDING' && dueAtUtc ? `Hạn tiền kiểm: ${formatDate(dueAtUtc)}` : undefined}>
      {text}
    </span>
  );
}
