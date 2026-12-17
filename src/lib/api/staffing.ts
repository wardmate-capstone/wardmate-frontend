import { z } from 'zod';
import { api } from './index';
import { servicePath, serviceUrls } from './serviceUrls';

const id = z.guid();
const version = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const dispatchSchema = z.object({ id, applicationCode: z.string().nullish(), procedureId: id, procedureTitle: z.string(), status: z.string(), assignedOfficerId: id.nullish(), assignedOfficerName: z.string().nullish(), assignmentVersion: version, procedureCategoryId: z.number().int().nullish() });
// ASSIGN-GAPS-1216: hồ sơ gắn cán bộ không còn xử lý được và kết quả gỡ từng hồ sơ
const strandedSchema = z.object({ id, applicationCode: z.string().nullish(), procedureTitle: z.string(), status: z.string(), officerId: id, officerName: z.string().nullish(), assignmentVersion: version, dueAtUtc: z.string().nullish(), reasons: z.array(z.string()) });
const strandedReleaseSchema = z.object({ released: z.number().int().nonnegative(), items: z.array(z.object({ applicationId: id, released: z.boolean(), skipped: z.string().nullish(), status: z.string().nullish(), assignmentVersion: version.nullish() })) });
const candidateSchema = z.object({ officerId: id, fullName: z.string().nullish(), eligible: z.boolean(), activeApplicationCount: z.number().int(), blockingReasons: z.array(z.string()) });
const assignmentSchema = z.object({ id, applicationId: id, fromOfficerId: id.nullish(), toOfficerId: id, actorId: id, version, reason: z.string().nullish(), createdAt: z.string(), action: z.string(), fromOfficerName: z.string().nullish(), toOfficerName: z.string().nullish(), actorName: z.string().nullish() });
const shiftSchema = z.object({ id, officerId: id, wardCode: z.string(), startsAtUtc: z.string(), endsAtUtc: z.string(), version: version.optional(), cancelledAtUtc: z.string().nullish(), cancellationReason: z.string().nullish(), cancelledByLeaveId: id.nullish() });
const wardShiftSchema = z.object({ officerId: id, shifts: z.array(shiftSchema) });
export const leaveSchema = z.object({ id, officerId: id, wardCode: z.string(), startsAtUtc: z.string(), endsAtUtc: z.string(), reason: z.string(), status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']), version, createdAtUtc: z.string().nullish(), decisionReason: z.string().nullish() });
const historySchema = z.object({ id, actorId: id, version, fromStatus: z.string(), toStatus: z.string(), reason: z.string(), createdAtUtc: z.string() });
// WF-WS-10 thống kê nghỉ phép (STAFFING-LEAVE-AND-SHIFT-RULES-1207). Số ngày/giờ không giả định là số nguyên.
const count = z.number().int().nonnegative();
const amount = z.number().nonnegative().finite();
const leaveTotalsShape = { totalRequests: count, approvedRequests: count, pendingRequests: count, rejectedRequests: count, cancelledRequests: count, approvedDays: amount, approvedHours: amount };
const leaveStatisticsTotalsSchema = z.object(leaveTotalsShape);
const leaveStatisticsByOfficerSchema = z.object({ officerId: id, fullName: z.string().nullish(), ...leaveTotalsShape });
const leaveStatisticsMonthSchema = z.object({ month: z.number().int().min(1).max(12), ...leaveTotalsShape });
export const leaveStatisticsSchema = z.object({
  year: z.number().int(), month: z.number().int().min(1).max(12).nullable(), wardCode: z.string(),
  totals: leaveStatisticsTotalsSchema, byOfficer: z.array(leaveStatisticsByOfficerSchema), monthlyBreakdown: z.array(leaveStatisticsMonthSchema),
});
export type LeaveStatisticsTotals = z.infer<typeof leaveStatisticsTotalsSchema>;
export type LeaveStatisticsByOfficer = z.infer<typeof leaveStatisticsByOfficerSchema>;
export type LeaveStatisticsMonthlyBreakdown = z.infer<typeof leaveStatisticsMonthSchema>;
export type LeaveStatisticsView = z.infer<typeof leaveStatisticsSchema>;
export interface LeaveStatisticsParams { year: number; month?: number; officerId?: string }
const leaveStatisticsParamsSchema = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12).optional(), officerId: id.optional() }).strict();
// Tham vấn: specialistId null khi cán bộ phụ trách vừa gửi yêu cầu (PENDING_DISPATCH), chờ Manager chọn người tư vấn (STAFFING-01)
const consultationSchema = z.object({ id, applicationId: id, specialistId: id.nullish(), requestedBy: id, applicationVersion: version, assignmentVersion: version, question: z.string(), answer: z.string().nullish(), status: z.string(), version, createdAtUtc: z.string(), answeredAtUtc: z.string().nullish(), closedAtUtc: z.string().nullish(), closedBy: id.nullish(), closeReason: z.string().nullish(), applicationCode: z.string().nullish(), specialistName: z.string().nullish(), requestedByName: z.string().nullish(), closedByName: z.string().nullish(), dispatchedBy: id.nullish(), dispatchedAtUtc: z.string().nullish(), decision: z.string().nullish(), willingToTakeOver: z.boolean().nullish() });
const specialistCandidateSchema = z.object({ officerId: id, fullName: z.string().nullish(), assignedCategories: z.array(z.number().int()).nullish(), eligible: z.boolean(), blockingReasons: z.array(z.string()) });
const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), page: z.number().int(), pageSize: z.number().int(), total: z.number().int() });
const root = '/api/v1/staffing';
const manager = '/api/v1/manager/applications';
const consult = (applicationId: string) => `/api/v1/applications/${applicationId}/consultations`;
async function get<T extends z.ZodType>(path: string, schema: T, params?: Record<string, unknown>, signal?: AbortSignal): Promise<z.infer<T>> {
  return schema.parse((await api.get(servicePath(serviceUrls.workflow, path), { params, signal })).data);
}
// STAFFING-TEST-01: BE bật Staffing__SkipShiftCheck thì trả header này ở danh sách ứng viên (bỏ kiểm tra ca làm hiện tại).
export type CandidateList<T> = { items: T[]; shiftCheckSkipped: boolean };
async function getCandidates<T extends z.ZodType>(path: string, schema: T, signal?: AbortSignal): Promise<CandidateList<z.infer<T>>> {
  const response = await api.get(servicePath(serviceUrls.workflow, path), { signal });
  const header = response.headers?.['x-staffing-shift-check'];
  return { items: z.array(schema).parse(response.data), shiftCheckSkipped: String(header ?? '').toLowerCase() === 'skipped' };
}
async function post<T extends z.ZodType>(path: string, schema: T, input: unknown): Promise<z.infer<T>> {
  return schema.parse((await api.post(servicePath(serviceUrls.workflow, path), input)).data);
}
export type DispatchApplication = z.infer<typeof dispatchSchema>;
export type StrandedApplication = z.infer<typeof strandedSchema>;
export type StrandedReleaseResult = z.infer<typeof strandedReleaseSchema>;
export type Consultation = z.infer<typeof consultationSchema>;
export type SpecialistCandidate = z.infer<typeof specialistCandidateSchema>;
export type ConsultationDecision = 'DECLINE_REQUEST' | 'KEEP_ASSIGNEE' | 'TRANSFER_TO_SPECIALIST';
export type Leave = z.infer<typeof leaveSchema>;
export type Shift = z.infer<typeof shiftSchema>;
export type AssignmentInput = { officerId: string; expectedAssignmentVersion: number; reason: string };
export type DispatchSort = 'createdAt_asc' | 'createdAt_desc';
export type DispatchListQuery = { page: number; pageSize?: number; search?: string; sort?: DispatchSort; status?: string };
export const staffingApi = {
  applications: (p: number, signal?: AbortSignal, pageSize = 20) => get(manager, page(dispatchSchema), { page: p, pageSize }, signal),
  // DISPATCH-SEARCH-01 (Workflow workflow-20261113-01): server tìm/sắp xếp/lọc, mỗi trang chỉ một lần gọi.
  // search ≤ 200 ký tự, không phân biệt hoa thường và dấu (kể cả đ), tìm trong mã hồ sơ, tên thủ tục, tên cán bộ phụ trách,
  // nhiều từ thì mọi từ đều phải khớp; sort createdAt_asc|createdAt_desc; total là số sau khi lọc. Sai tham số → 400 dispatch.invalid_query.
  listApplications: (query: DispatchListQuery, signal?: AbortSignal) => get(manager, page(dispatchSchema), {
    page: query.page,
    pageSize: query.pageSize ?? 20,
    search: query.search?.trim() ? query.search.trim().slice(0, 200) : undefined,
    sort: query.sort ?? 'createdAt_desc',
    status: query.status || undefined,
  }, signal),
  stranded: (signal?: AbortSignal) => get(`${manager}/stranded`, z.array(strandedSchema), undefined, signal),
  releaseStranded: (applicationIds: string[], reason: string) => post(`${manager}/stranded/release`, strandedReleaseSchema, { applicationIds, reason }),
  candidates: (app: string, signal?: AbortSignal) => getCandidates(`${manager}/${app}/assignment-candidates`, candidateSchema, signal),
  assign: (app: string, input: AssignmentInput) => post(`${manager}/${app}/assignments`, assignmentSchema, input),
  assignments: (app: string, signal?: AbortSignal) => get(`${manager}/${app}/assignments`, z.array(assignmentSchema), undefined, signal),
  shifts: (from: string, to: string, signal?: AbortSignal) => get(`${root}/shifts`, z.array(shiftSchema), { from, to }, signal),
  wardShifts: (year: number, month: number, signal?: AbortSignal) => get(`${root}/ward-shifts`, z.array(wardShiftSchema), { year, month }, signal),
  // Ca rơi vào ngày đóng cửa/lễ → 409 staffing.closure; hỏi Manager rồi gửi lại cùng body kèm allowClosure: true.
  createShift: (input: { officerId: string; startsAt: string; endsAt: string; allowClosure?: boolean }) => post(`${root}/shifts`, shiftSchema, input),
  cancelShift: (shift: string, reason: string) => post(`${root}/shifts/${shift}/cancel`, shiftSchema, { reason }),
  leaves: (from: string, to: string, signal?: AbortSignal) => get(`${root}/leaves`, z.array(leaveSchema), { from, to }, signal),
  // Cả năm: không gửi month; tất cả cán bộ: không gửi officerId (không dùng 0/null/all).
  leaveStatistics: async (input: LeaveStatisticsParams, signal?: AbortSignal) => {
    const params = leaveStatisticsParamsSchema.parse(Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)));
    const result = await get(`${root}/leaves/statistics`, leaveStatisticsSchema, params, signal);
    if (result.year !== params.year || result.month !== (params.month ?? null)) throw new Error('Thống kê tải về không khớp kỳ đang chọn. Vui lòng tải lại.');
    return result;
  },
  requestLeave: (input: { startsAt: string; endsAt: string; reason: string }) => post(`${root}/leaves`, leaveSchema, input),
  decide: (leave: string, expectedVersion: number, decision: string, reason: string) => post(`${root}/leaves/${leave}/decision`, leaveSchema, { expectedVersion, decision, reason }),
  impact: (leave: string, signal?: AbortSignal) => get(`${root}/leaves/${leave}/impact`, z.array(dispatchSchema), undefined, signal),
  leaveHistory: (leave: string, signal?: AbortSignal) => get(`${root}/leaves/${leave}/history`, z.array(historySchema), undefined, signal),
  inbox: (p: number, signal?: AbortSignal, status?: string) => get(`${root}/consultations`, page(consultationSchema), { page: p, pageSize: 20, status: status || undefined }, signal),
  consultations: (app: string, signal?: AbortSignal) => get(consult(app), z.array(consultationSchema), undefined, signal),
  createConsultation: (app: string, input: { specialistId: string; expectedAssignmentVersion: number; question: string }) => post(consult(app), consultationSchema, input),
  // Cán bộ đang phụ trách hồ sơ gửi yêu cầu tham vấn; Manager chọn người tư vấn sau
  requestConsultation: (app: string, input: { expectedAssignmentVersion: number; question: string }) => post(`${consult(app)}/requests`, consultationSchema, input),
  specialistCandidates: (app: string, signal?: AbortSignal) => getCandidates(`${consult(app)}/specialist-candidates`, specialistCandidateSchema, signal),
  dispatchConsultation: (item: Consultation, specialistId: string) => post(`${consult(item.applicationId)}/${item.id}/dispatch`, consultationSchema, { expectedVersion: item.version, specialistId }),
  answer: (item: Consultation, text: string, willingToTakeOver = false) => post(`${consult(item.applicationId)}/${item.id}/answer`, consultationSchema, { expectedVersion: item.version, text, willingToTakeOver }),
  // decision bỏ trống = đóng tham vấn đang mở (luồng cũ); TRANSFER_TO_SPECIALIST cần assignmentVersion hiện tại của hồ sơ
  close: (item: Consultation, text: string, decision?: ConsultationDecision, expectedAssignmentVersion?: number) => post(`${consult(item.applicationId)}/${item.id}/close`, consultationSchema, { expectedVersion: item.version, text, ...(decision ? { decision } : {}), ...(decision === 'TRANSFER_TO_SPECIALIST' ? { expectedAssignmentVersion } : {}) }),
  documentAccess: (app: string, signal?: AbortSignal) => get(`${consult(app)}/document-access`, z.object({ allowed: z.boolean(), applicationId: id, version }), undefined, signal),
};
