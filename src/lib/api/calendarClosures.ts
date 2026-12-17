import { z } from 'zod';
import { api } from './index';
import { servicePath, serviceUrls } from './serviceUrls';
import { validClosureDate, validClosureRange } from '@/lib/calendarRules';

const date = z.iso.date({ error: 'Vui lòng chọn ngày hợp lệ.' });
const timestamp = z.iso.datetime();
export const closureSchema = z.object({
  id: z.string().uuid(), wardCode: z.string().nullable(), date,
  effectiveFromUtc: timestamp, reason: z.string(), createdBy: z.string().uuid(), createdAtUtc: timestamp,
  cancelled: z.boolean(), cancelledBy: z.string().uuid().nullable(),
  cancelledAtUtc: timestamp.nullable(), cancellationReason: z.string().nullable(),
  // Họ tên và tên phường lưu lúc khai báo/hủy (BE-E); dữ liệu cũ trả null
  wardName: z.string().nullish(), createdByName: z.string().nullish(), cancelledByName: z.string().nullish(),
});
// SCHEDULE-GAPS-1216: khai báo ngày nghỉ tự hủy ca chưa bắt đầu; hủy ngày nghỉ khôi phục các ca đó.
const shiftCount = z.number().int().nonnegative().default(0);
const changeSchema = z.object({ closure: closureSchema, rescheduledApplications: z.number().int().nonnegative(), cancelledShifts: shiftCount, restoredShifts: shiftCount });
export const closureReasonSchema = z.string().trim().min(1, 'Vui lòng nhập lý do.').max(500, 'Lý do tối đa 500 ký tự.');
export const closureInputSchema = z.object({
  date: date.refine(value => validClosureDate(value), 'Chọn ngày từ hôm nay đến 366 ngày tiếp theo (giờ Việt Nam).'),
  reason: closureReasonSchema,
});
// GET /closures/today (HOLIDAY-QUOTA-1211): MANAGER/FRONT_DESK_OFFICER, BE trả Cache-Control: no-store.
// BE tự chống gửi trùng In-App (1 lần/ngày/tài khoản); notificationQueued=false KHÔNG có nghĩa là không phải ngày lễ.
export const todayHolidayNoticeSchema = z.object({
  date, isHoliday: z.boolean(), notificationQueued: z.boolean(), message: z.string().nullish(),
  closures: z.array(closureSchema.partial({ createdBy: true, createdAtUtc: true, cancelledBy: true, cancelledAtUtc: true, cancellationReason: true })),
});
export type TodayHolidayNotice = z.infer<typeof todayHolidayNoticeSchema>;
// CALENDAR-YEARLY-1210: IT Admin (workflow.calendar.manage) xem trước / đồng bộ ngày lễ Việt Nam cả năm.
export const nationalYearPreviewSchema = z.object({
  year: z.number().int(), newCount: z.number().int().nonnegative(), existingCount: z.number().int().nonnegative(), pastCount: z.number().int().nonnegative(),
  items: z.array(z.object({ date, reason: z.string(), isSubstitute: z.boolean(), alreadyExists: z.boolean(), isPast: z.boolean(), existingReason: z.string().nullish() })),
});
export const nationalYearSyncResultSchema = z.object({
  year: z.number().int(), addedCount: z.number().int().nonnegative(), skippedExistingCount: z.number().int().nonnegative(),
  skippedPastCount: z.number().int().nonnegative(), rescheduledApplications: z.number().int().nonnegative(), cancelledShifts: shiftCount, addedClosures: z.array(closureSchema),
});
// GET /closures/yearly (CALENDAR-YEARLY-01, `YearlyClosureView`): IT Admin nhận ngày toàn quốc; Manager/cán bộ nhận
// toàn quốc + phường mình. includeCancelled=true trả cả ngày đã hủy (totalActive/nationalCount/wardCount chỉ đếm ngày hiệu lực).
export const yearlyClosureViewSchema = z.object({
  year: z.number().int(), wardCode: z.string().nullable(), totalActive: z.number().int().nonnegative(),
  nationalCount: z.number().int().nonnegative(), wardCount: z.number().int().nonnegative(), items: z.array(closureSchema),
});
export type YearlyClosureView = z.infer<typeof yearlyClosureViewSchema>;
export type NationalYearPreview = z.infer<typeof nationalYearPreviewSchema>;
export type NationalYearSyncResult = z.infer<typeof nationalYearSyncResultSchema>;
export type NationalYearOptions = { year: number; includeSubstituteDays: boolean; nationalDayAdjacentBefore: boolean };
export type CalendarClosure = z.infer<typeof closureSchema>;
export type ClosureChange = z.infer<typeof changeSchema>;
const root = '/api/v1/staffing/closures';
const path = (suffix = '') => servicePath(serviceUrls.workflow, root + suffix);

export const calendarClosuresApi = {
  async today(signal?: AbortSignal): Promise<TodayHolidayNotice> {
    return todayHolidayNoticeSchema.parse((await api.get(path('/today'), { params: { notifyInApp: true }, signal })).data);
  },
  async list(from: string, to: string, signal?: AbortSignal): Promise<CalendarClosure[]> {
    if (!validClosureRange(from, to)) throw new Error('Chọn khoảng ngày tăng dần, tối đa 400 ngày gồm cả hai đầu.');
    const rows = z.array(closureSchema).parse((await api.get(path(), { params: { from, to }, signal })).data);
    return z.array(closureSchema).refine(items => items.every(item => item.date >= from && item.date <= to) &&
      new Set(items.map(item => item.id)).size === items.length, 'Lịch trả về không khớp khoảng ngày.').parse(rows);
  },
  async listByYear(year: number, includeCancelled: boolean, signal?: AbortSignal): Promise<YearlyClosureView> {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Năm phải nằm trong khoảng 2000–2100.');
    const result = yearlyClosureViewSchema.parse((await api.get(path('/yearly'), { params: { year, includeCancelled }, signal })).data);
    return yearlyClosureViewSchema.refine(value => value.year === year && value.items.every(item => item.date.startsWith(`${year}-`)) &&
      new Set(value.items.map(item => item.id)).size === value.items.length, 'Lịch trả về không khớp năm đã chọn.').parse(result);
  },
  async previewNationalYear(options: NationalYearOptions, signal?: AbortSignal): Promise<NationalYearPreview> {
    const result = nationalYearPreviewSchema.parse((await api.get(path('/national/yearly/preview'), { params: options, signal })).data);
    return nationalYearPreviewSchema.refine(value => value.year === options.year && value.items.every(item => item.date.startsWith(`${options.year}-`)),
      'Danh sách ngày lễ trả về không khớp năm đã chọn.').parse(result);
  },
  async syncNationalYear(options: NationalYearOptions): Promise<NationalYearSyncResult> {
    const result = nationalYearSyncResultSchema.parse((await api.post(path('/national/yearly'), { ...options, useVietnamPreset: true })).data);
    return nationalYearSyncResultSchema.refine(value => value.year === options.year && value.addedClosures.every(item => item.wardCode === null),
      'Kết quả đồng bộ không khớp năm đã chọn.').parse(result);
  },
  async create(input: z.input<typeof closureInputSchema>, national: boolean): Promise<ClosureChange> {
    const body = closureInputSchema.parse(input);
    const result = changeSchema.parse((await api.post(path(national ? '/national' : ''), body)).data);
    return changeSchema.refine(value => value.closure.date === body.date && !value.closure.cancelled &&
      (national ? value.closure.wardCode === null : value.closure.wardCode !== null), 'Ngày nghỉ trả về không khớp thao tác.').parse(result);
  },
  async cancel(id: string, reason: string): Promise<ClosureChange> {
    z.string().uuid().parse(id);
    const result = changeSchema.parse((await api.post(path(`/${id}/cancel`), { reason: closureReasonSchema.parse(reason) })).data);
    return changeSchema.refine(value => value.closure.id === id && value.closure.cancelled, 'Kết quả hủy không khớp ngày nghỉ.').parse(result);
  },
};
