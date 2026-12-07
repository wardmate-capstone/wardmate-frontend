import { addCalendarDays, calendarDateText } from './calendarRules';
import { DEFAULT_SHIFTS } from './defaultStaffSchedule';

/**
 * Cách hiển thị một khoảng nghỉ phép (đơn đã gửi, nháp, nghỉ theo ca đã duyệt).
 *
 * Hợp đồng BE (OfficerLeave, LeaveDraft): khoảng nửa mở [startsAtUtc, endsAtUtc), không có trường "hình thức nghỉ".
 * FE tạo nghỉ trọn ngày bằng [00:00 ngày đầu, 00:00 ngày sau ngày cuối) giờ Việt Nam, nên chỉ khi CẢ HAI mốc rơi đúng
 * 00:00 giờ Việt Nam mới đọc là nghỉ trọn ngày và "đến ngày" = ngày của mốc kết thúc − 1. Mọi khoảng khác giữ nguyên giờ thực tế,
 * không trừ ngày. Số ngày ở đây là ngày lịch, không phải số ngày làm việc được nghỉ (BE không trả số ngày làm việc).
 */
export type LeavePeriodKind = 'single-day' | 'multi-day' | 'timed';
export type LeavePeriod = {
  kind: LeavePeriodKind;
  /** Ngày bắt đầu, yyyy-MM-dd giờ Việt Nam */
  startDate: string;
  /** Ngày cuối được nghỉ (tính cả ngày đó), yyyy-MM-dd giờ Việt Nam */
  endDate: string;
  /** Giờ HH:mm giờ Việt Nam của hai mốc thực tế */
  startTime: string;
  endTime: string;
  /** Số ngày lịch (chỉ với nghỉ trọn ngày) */
  calendarDays?: number;
  /** Thời lượng theo đồng hồ, phút (end − start) */
  minutes: number;
};

const VN_OFFSET = 7 * 3600000;
const local = (iso: string) => {
  const stamp = Date.parse(iso);
  return Number.isFinite(stamp) ? new Date(stamp + VN_OFFSET).toISOString().slice(0, 16) : '';
};

export function describeLeavePeriod(startsAtUtc: string, endsAtUtc: string): LeavePeriod | null {
  const start = local(startsAtUtc), end = local(endsAtUtc);
  const minutes = Math.round((Date.parse(endsAtUtc) - Date.parse(startsAtUtc)) / 60000);
  if (!start || !end || minutes <= 0) return null;
  const startDate = start.slice(0, 10), startTime = start.slice(11), endTime = end.slice(11);
  if (startTime === '00:00' && endTime === '00:00') {
    const endDate = addCalendarDays(end.slice(0, 10), -1);
    const calendarDays = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000) + 1;
    return { kind: calendarDays === 1 ? 'single-day' : 'multi-day', startDate, endDate, startTime, endTime, calendarDays, minutes };
  }
  return { kind: 'timed', startDate, endDate: end.slice(0, 10), startTime, endTime, minutes };
}

const weekdays = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
/** "Thứ Bảy" cho ngày yyyy-MM-dd (ngày lịch, không phụ thuộc múi giờ máy). */
export const weekdayText = (date: string) => weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()];
export const leaveDateText = calendarDateText;

/** "4 giờ", "4 giờ 30 phút", "45 phút" */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours ? `${hours} giờ` : '', rest ? `${rest} phút` : ''].filter(Boolean).join(' ') || '0 phút';
}

export const leaveKindLabel = (period: LeavePeriod, shift = false) =>
  shift ? 'Nghỉ theo ca' : period.kind === 'single-day' ? 'Nghỉ một ngày' : period.kind === 'multi-day' ? 'Nghỉ nhiều ngày' : 'Nghỉ theo giờ';

/** Dòng chính ngắn gọn dùng cho danh sách: ngày hoặc khoảng ngày. */
export function leavePeriodHeadline(period: LeavePeriod): string {
  const from = leaveDateText(period.startDate), to = leaveDateText(period.endDate);
  if (period.kind === 'timed') return period.startDate === period.endDate ? from : `${from} ${period.startTime} – ${to} ${period.endTime}`;
  return period.kind === 'single-day' ? from : `${from} – ${to}`;
}

/** Dòng phụ: "Trọn ngày", "3 ngày lịch", "07:30 – 11:30 · 4 giờ". */
export function leavePeriodDetail(period: LeavePeriod): string {
  if (period.kind === 'single-day') return 'Trọn ngày';
  if (period.kind === 'multi-day') return `${period.calendarDays} ngày lịch`;
  return period.startDate === period.endDate ? `${period.startTime} – ${period.endTime} · ${durationText(period.minutes)}` : durationText(period.minutes);
}

/** Một dòng đầy đủ, ví dụ "Trọn ngày 07/08/2027" hoặc "07/11/2026, 07:30 – 11:30". */
export function leavePeriodText(startsAtUtc: string, endsAtUtc: string): string {
  const period = describeLeavePeriod(startsAtUtc, endsAtUtc);
  if (!period) return 'Không có thông tin thời gian';
  if (period.kind === 'single-day') return `Trọn ngày ${leaveDateText(period.startDate)}`;
  if (period.kind === 'multi-day') return `${leavePeriodHeadline(period)} (${period.calendarDays} ngày lịch)`;
  return period.startDate === period.endDate ? `${leaveDateText(period.startDate)}, ${period.startTime} – ${period.endTime}` : leavePeriodHeadline(period);
}

/** Tên ca chỉ khi giờ thực tế khớp đúng một ca trong lịch mặc định; không khớp thì không đặt tên. */
export function shiftNameFor(period: LeavePeriod): string | undefined {
  if (period.kind !== 'timed' || period.startDate !== period.endDate) return undefined;
  return DEFAULT_SHIFTS.find(s => s.start === period.startTime && s.end === period.endTime)?.label;
}
