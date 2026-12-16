import { formatDate, formatDateTime } from '@/lib/dateFormat';

/**
 * DEADLINE-OUTCOME-01 (13/12): kết quả hạn tiền kiểm do BE tính cho mọi hồ sơ, kể cả hồ sơ đã xong.
 * LATE = đã xác nhận sẵn sàng nhưng sau hạn; OVERDUE = đang xử lý và đã quá hạn.
 * Chỉ hồ sơ trễ mới có nhãn đỏ để dễ thấy; hồ sơ trong hạn chỉ ghi ngày hạn, hồ sơ xong đúng hạn không ghi gì.
 */
const LATE_LABEL: Record<string, string> = { LATE: 'Hoàn thành trễ', OVERDUE: 'Quá hạn' };

/** Bộ lọc danh sách: giá trị gửi lên `deadlineOutcome`. */
export const DEADLINE_FILTER_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'OVERDUE', label: 'Đang quá hạn' },
  { value: 'LATE', label: 'Hoàn thành trễ' },
];

/** "2 giờ 15 phút" từ số phút làm việc BE trả về. */
function durationText(minutes?: number | null) {
  if (minutes == null || minutes <= 0) return '';
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return [hours ? `${hours} giờ` : '', rest || !hours ? `${rest} phút` : ''].filter(Boolean).join(' ');
}

/** Ô trong danh sách hồ sơ. */
export function DeadlineOutcomeBadge({ outcome, dueAtUtc }: { outcome?: string | null; dueAtUtc?: string | null }) {
  const key = outcome?.toUpperCase() ?? '';
  if (LATE_LABEL[key]) {
    return <span className="mt-1 inline-flex items-center rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-800">{LATE_LABEL[key]}</span>;
  }
  return key === 'PENDING' && dueAtUtc ? <span className="mt-0.5 block text-xs text-slate-500">Hạn {formatDate(dueAtUtc)}</span> : null;
}

/** Một dòng ở đầu màn chi tiết: "Hạn tiền kiểm: 15/12/2026 10:00 · Hoàn thành trễ 2 giờ 15 phút làm việc". */
export function DeadlineOutcomeLine({ outcome, dueAtUtc, lateWorkingMinutes }: { outcome?: string | null; dueAtUtc?: string | null; lateWorkingMinutes?: number | null }) {
  const key = outcome?.toUpperCase() ?? '';
  const late = LATE_LABEL[key];
  if (!late && key !== 'PENDING' && key !== 'ON_TIME') return null;
  const duration = durationText(lateWorkingMinutes);
  const result = late ? `${late}${duration ? ` ${duration} làm việc` : ''}` : key === 'ON_TIME' ? 'Đúng hạn' : '';
  if (!dueAtUtc && !result) return null;
  return (
    <p className="mt-3 text-sm text-slate-600">
      Hạn tiền kiểm: {dueAtUtc && <span className="font-semibold text-slate-800">{formatDateTime(dueAtUtc)}</span>}
      {dueAtUtc && result && ' · '}
      {result && <span className={late ? 'font-semibold text-red-700' : undefined}>{result}</span>}
    </p>
  );
}
