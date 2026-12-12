import { z } from 'zod';
import { api } from './index';
import { servicePath, serviceUrls } from './serviceUrls';

// HOLIDAY-QUOTA-1211 (bàn giao BE 11/12/2026): hạn mức ngày nghỉ 2 cấp IT Admin → Manager.
// Hợp đồng đối chiếu LeaveQuotaContracts.cs / LeaveQuotasController.cs. Số ngày là số thực theo bước 0,5.
const guid = z.guid();
const days = z.number().nonnegative().finite();
const year = z.number().int().min(2000).max(2100);
const month = z.number().int().min(1).max(12);
const time = z.string().refine(v => Number.isFinite(Date.parse(v)), 'Thời điểm cập nhật không hợp lệ.');

export const leaveQuotaPolicySchema = z.object({
  year, wardCode: z.string().nullable(), maxMonthlyDays: days, maxYearlyDays: days,
  updatedBy: guid, updatedByName: z.string().nullish(), updatedAtUtc: time,
});
export const officerQuotaBalanceSchema = z.object({
  year, month, wardCode: z.string(), officerId: guid, fullName: z.string().nullish(),
  isQuotaConfigured: z.boolean(),
  maxMonthlyDays: days.nullable(), maxYearlyDays: days.nullable(),
  monthlyApprovedDays: days, monthlyPendingDays: days, monthlyRemainingDays: days.nullable(),
  yearlyApprovedDays: days, yearlyPendingDays: days, yearlyRemainingDays: days.nullable(),
});
export const wardLeaveQuotaOverviewSchema = z.object({
  year, month, wardCode: z.string(),
  globalPolicy: leaveQuotaPolicySchema.nullable(), wardPolicy: leaveQuotaPolicySchema.nullable(),
  effectiveMonthlyDays: days.nullable(), effectiveYearlyDays: days.nullable(),
  officers: z.array(officerQuotaBalanceSchema),
});
export type LeaveQuotaPolicy = z.infer<typeof leaveQuotaPolicySchema>;
export type OfficerQuotaBalance = z.infer<typeof officerQuotaBalanceSchema>;
export type WardLeaveQuotaOverview = z.infer<typeof wardLeaveQuotaOverviewSchema>;

/** Bội số 0,5 (BE: |v·2 − round(v·2)| < 1e-6). */
export const isHalfStep = (value: number) => Number.isFinite(value) && Math.abs(value * 2 - Math.round(value * 2)) < 1e-6;

/**
 * Quy tắc chung của hai cấp (BE ValidHalfStep + tháng ≤ năm). `ceiling` là trần IT Admin khi Manager đặt hạn mức phường.
 * Trả thông báo lỗi theo từng ô; BE vẫn là nơi quyết định cuối cùng.
 */
export function quotaIssues(monthly: number, yearly: number, ceiling?: { monthly: number; yearly: number }) {
  const issues: { monthly?: string; yearly?: string } = {};
  const check = (value: number, max: number) => !Number.isFinite(value) ? 'Vui lòng nhập số ngày.'
    : value < 0 ? 'Số ngày không được âm.'
    : value > max ? `Tối đa ${max} ngày.`
    : !isHalfStep(value) ? 'Chỉ nhập số nguyên hoặc số lẻ 0,5 (ví dụ 1; 1,5; 2).' : undefined;
  issues.monthly = check(monthly, 31);
  issues.yearly = check(yearly, 366);
  if (!issues.monthly && !issues.yearly && monthly > yearly) issues.monthly = 'Hạn mức tháng không được lớn hơn hạn mức năm.';
  if (ceiling && !issues.monthly && monthly > ceiling.monthly) issues.monthly = `Không được vượt hạn mức toàn hệ thống (${formatDays(ceiling.monthly)} ngày/tháng).`;
  if (ceiling && !issues.yearly && yearly > ceiling.yearly) issues.yearly = `Không được vượt hạn mức toàn hệ thống (${formatDays(ceiling.yearly)} ngày/năm).`;
  return issues;
}

/** Hiển thị số ngày dạng thập phân tiếng Việt (0,5; 1; 1,5). Chỉ dùng ở tầng hiển thị. */
export const formatDays = (value: number) => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

const root = '/api/v1/staffing/leave-quotas';
const path = (suffix: string) => servicePath(serviceUrls.workflow, root + suffix);
const periodSchema = z.object({ year, month: month.optional() });

export const leaveQuotasApi = {
  /** IT Admin: null khi năm đó chưa đặt trần. */
  // BE trả Ok(null): ASP.NET mặc định thành HTTP 204 không body (axios data = ''); chấp nhận cả 200 `null`.
  global: async (input: { year: number }, signal?: AbortSignal) => {
    const response = await api.get(path('/global'), { params: { year: year.parse(input.year) }, signal });
    const data: unknown = response.data;
    if (response.status === 204 || data === '' || data === null || data === undefined) return null;
    const result = leaveQuotaPolicySchema.parse(data);
    if (result.year !== input.year || result.wardCode !== null) throw new Error('Dữ liệu hạn mức không khớp năm đang chọn. Vui lòng tải lại.');
    return result;
  },
  saveGlobal: async (input: { year: number; maxMonthlyDays: number; maxYearlyDays: number }) => {
    const body = z.object({ year, maxMonthlyDays: days.max(31), maxYearlyDays: days.max(366) }).strict().parse(input);
    const result = leaveQuotaPolicySchema.parse((await api.put(path('/global'), body)).data);
    if (result.year !== body.year || result.wardCode !== null) throw new Error('Máy chủ chưa xác nhận đúng hạn mức của năm đã chọn. Vui lòng tải lại.');
    return result;
  },
  /** Manager: tổng quan hạn mức phường và số dư từng cán bộ. */
  ward: async (input: { year: number; month?: number }, signal?: AbortSignal) => {
    const params = periodSchema.parse(input);
    const result = wardLeaveQuotaOverviewSchema.parse((await api.get(path('/ward'), { params, signal })).data);
    if (result.year !== params.year || (params.month !== undefined && result.month !== params.month)) throw new Error('Dữ liệu hạn mức không khớp kỳ đang chọn. Vui lòng tải lại.');
    return result;
  },
  saveWard: async (input: { year: number; monthlyDays: number; yearlyDays: number }) => {
    const body = z.object({ year, monthlyDays: days.max(31), yearlyDays: days.max(366) }).strict().parse(input);
    const result = leaveQuotaPolicySchema.parse((await api.put(path('/ward'), body)).data);
    if (result.year !== body.year || result.wardCode === null) throw new Error('Máy chủ chưa xác nhận đúng hạn mức phường. Vui lòng tải lại.');
    return result;
  },
  /** Cán bộ / Manager: hạn mức hiệu lực và số dư của chính mình. */
  my: async (input: { year: number; month: number }, signal?: AbortSignal) => {
    const params = periodSchema.required().parse(input);
    const result = officerQuotaBalanceSchema.parse((await api.get(path('/my'), { params, signal })).data);
    if (result.year !== params.year || result.month !== params.month) throw new Error('Dữ liệu hạn mức không khớp kỳ đang chọn. Vui lòng tải lại.');
    return result;
  },
};
