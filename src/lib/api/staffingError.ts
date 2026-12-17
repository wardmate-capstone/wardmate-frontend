import axios from 'axios';
import { workflowError } from './workflow';
import { ScheduleResponseMismatchError } from './workSchedules';
import { LEAVE_START_IN_PAST } from '@/lib/staffingValidation';

export const NO_SHIFT_IN_LEAVE = 'Khoảng nghỉ không có ca làm nào của bạn.';

const messages: Record<string, string> = {
  'leave.version_conflict': 'Đơn đã thay đổi. Đọc lại phiên bản mới trước khi lưu hoặc nộp.',
  'leave.revision_required': 'Cần mở và lưu lại Word theo thông tin nghỉ mới nhất trước khi nộp.',
  'leave.key_conflict': 'Lần gửi trước có nội dung khác. Kiểm tra lại danh sách đơn trước khi tạo thao tác mới.',
  'leave.overlap': 'Khoảng nghỉ trùng với đơn đang chờ hoặc đã duyệt.',
  'leave.template_unavailable': 'Mẫu đơn nghỉ chưa sẵn sàng. Vui lòng liên hệ quản trị viên.',
  'leave.storage_unavailable': 'Chưa đọc hoặc lưu được Word. Giữ nội dung đang soạn và thử lại sau.',
  'leave.invalid_docx': 'Tệp Word không mở được hoặc có nội dung chưa hỗ trợ.',
  'leave.too_large': 'Tệp Word quá dung lượng cho phép.',
  'staffing.word_required': 'Đơn nghỉ phải có Word. Vui lòng tạo nháp và nộp theo luồng Word.',
  'schedule.changed': 'Ca hoặc lịch đã thay đổi. Đọc lại lịch trước khi lưu hoặc công bố.',
  'schedule.edit_deadline': 'Đã hết hạn sửa lịch đã công bố. Lịch chỉ được sửa chậm nhất 24 giờ trước ngày 1 của tháng đó (giờ Việt Nam).',
  'staffing.schedule_editor_required': 'Lịch đã công bố. Hãy dùng Sửa lịch trong Sắp xếp lịch tháng và công bố lại trong hạn cho phép.',
  'schedule.closure': 'Ca giao với ngày đóng cửa. Kiểm tra lịch và xác nhận ngoại lệ khi công bố.',
  'schedule.conflicts': 'Các ca đang xung đột. Kiểm tra trùng giờ, nghỉ đã duyệt và ca đã bắt đầu.',
  'staffing.daily_hours_exceeded': 'Tổng giờ làm trong ngày vượt quá 8 giờ.',
  'schedule.daily_hours_exceeded': 'Tổng giờ làm trong ngày vượt quá 8 giờ.',
  'schedule.weekly_hours_exceeded': 'Tổng giờ làm trong tuần vượt quá 48 giờ.',
  'staffing.weekly_hours_exceeded': 'Tổng thời lượng ca làm trong tuần (Thứ Hai–Chủ nhật) không được vượt quá 48 giờ.',
  'staffing.invalid_period': 'Kỳ thống kê không hợp lệ. Chọn năm từ 2000 đến 2100 và tháng từ 1 đến 12.',
  'schedule.invalid_week': 'Mẫu tuần không hợp lệ; tối đa 200 dòng, giờ bắt đầu và kết thúc phải khác nhau.',
  'schedule.officer_ineligible': 'Cán bộ không còn đủ điều kiện làm ca. Vui lòng chọn lại.',
  'staffing.invalid_date': 'Ngày tạo phải từ hôm nay đến 366 ngày tiếp theo; khoảng xem tối đa 400 ngày.',
  'staffing.reason_required': 'Vui lòng nhập lý do trong giới hạn cho phép.',
  'staffing.closure': 'Ngày này là ngày đóng cửa/nghỉ lễ.',
  'staffing.closure_exists': 'Đã có ngày nghỉ đang hiệu lực trong phạm vi này. Vui lòng xem lại lịch.',
  'staffing.closure_started': 'Ngày nghỉ đã bắt đầu, không thể hủy.',
  'staffing.closure_cancelled': 'Ngày nghỉ này đã được hủy. Vui lòng xem lại lịch.',
  // HOLIDAY-QUOTA-1211: hạn mức ngày nghỉ 2 cấp, giới hạn 2 ca/ngày và kiểm tra ca trực khi phân công.
  'staffing.invalid_quota': 'Hạn mức nghỉ phép không hợp lệ. Số ngày theo bước 0,5; tháng từ 0 đến 31, năm từ 0 đến 366 và hạn mức tháng không lớn hơn hạn mức năm.',
  'staffing.global_quota_required': 'IT Admin chưa thiết lập hạn mức nghỉ phép cho năm này. Vui lòng liên hệ quản trị viên hệ thống.',
  'staffing.quota_exceeded_admin_limit': 'Hạn mức cấp phường không được vượt hạn mức toàn hệ thống.',
  'staffing.quota_exceeded': 'Đơn nghỉ phép vượt quá hạn mức cho phép.',
  'leave.quota_exceeded': 'Đơn nghỉ phép vượt quá hạn mức cho phép.',
  'schedule.quota_exceeded': 'Yêu cầu vượt quá hạn mức nghỉ phép cho phép.',
  'staffing.daily_shift_limit_exceeded': 'Cán bộ chỉ được xếp tối đa 2 ca làm việc mỗi ngày.',
  'schedule.daily_shift_limit_exceeded': 'Lịch làm việc vượt quá giới hạn 2 ca/ngày.',
  // SCHEDULE-GAPS-1216: khoảng nghỉ chỉ cần có ít nhất một ca; không xin nghỉ hồi tố.
  'staffing.no_scheduled_shift': NO_SHIFT_IN_LEAVE,
  'leave.no_scheduled_shift': NO_SHIFT_IN_LEAVE,
  'staffing.start_in_past': LEAVE_START_IN_PAST,
  'leave.start_in_past': LEAVE_START_IN_PAST,
  'dispatch.officer_unavailable': 'Cán bộ này hiện không trong ca làm việc, chọn cán bộ khác.',
  'dispatch.dependency_unavailable': 'Không kiểm tra được tình trạng cán bộ, thử lại sau.',
  'dispatch.invalid_query': 'Từ khóa, cách sắp xếp hoặc trạng thái lọc chưa hợp lệ. Vui lòng rút ngắn từ khóa (tối đa 200 ký tự) và thử lại.',
  'dispatch.invalid_page': 'Trang danh sách không hợp lệ. Vui lòng quay về trang 1.',
  'dispatch.officer_ineligible': 'Cán bộ không còn đủ điều kiện nhận hồ sơ. Vui lòng xem lại danh sách.',
  'consultation.specialist_ineligible': 'Chuyên viên không đủ điều kiện tham vấn. Vui lòng chọn lại.',
  // Tham vấn do cán bộ phụ trách khởi tạo (STAFFING-01, 12/11/2026)
  'consultation.already_pending': 'Hồ sơ đã có yêu cầu tham vấn đang chờ điều phối. Vui lòng mở yêu cầu đó thay vì gửi mới.',
  'consultation.already_open': 'Cán bộ này đang có tham vấn chưa đóng cho hồ sơ. Vui lòng chọn cán bộ khác.',
  'consultation.application_changed': 'Hồ sơ hoặc phân công đã thay đổi. Tải lại hồ sơ và tham vấn trước khi thao tác tiếp.',
  'consultation.version_conflict': 'Tham vấn hoặc phiên bản phân công đã thay đổi. Tải lại dữ liệu trước khi gửi lại.',
  'consultation.invalid_status': 'Quyết định chưa phù hợp với trạng thái hiện tại của tham vấn. Vui lòng tải lại.',
  'consultation.invalid_decision': 'Quyết định không hợp lệ. Vui lòng chọn lại thao tác.',
  'consultation.takeover_not_accepted': 'Cán bộ tư vấn chỉ đồng ý góp ý, chưa đồng ý nhận hồ sơ. Hãy giữ cán bộ hiện tại.',
  'consultation.officer_ineligible': 'Cán bộ tư vấn chưa đủ điều kiện nhận hồ sơ lúc này (ca làm, nghỉ phép, quyền hoặc lĩnh vực).',
  'consultation.category_mismatch': 'Bạn không còn phụ trách lĩnh vực của hồ sơ này.',
  'consultation.category_unavailable': 'Chưa xác minh được lĩnh vực của hồ sơ. Vui lòng thử lại sau.',
  'consultation.snapshot_missing': 'Hồ sơ chưa có phiên bản đã nộp nên chưa thể tham vấn.',
  'consultation.dependency_unavailable': 'Chưa xác minh được cán bộ hoặc lĩnh vực. Tải lại tham vấn để kiểm tra lần gửi trước trước khi thử lại.',
};

/** Mã có tiêu đề ProblemDetails của BE cụ thể hơn câu chung của FE (ngày vi phạm, số ngày dự kiến, mức trần). */
const titledCodes = new Set(['staffing.daily_hours_exceeded', 'staffing.weekly_hours_exceeded', 'staffing.quota_exceeded', 'leave.quota_exceeded', 'schedule.quota_exceeded',
  'staffing.quota_exceeded_admin_limit', 'staffing.daily_shift_limit_exceeded', 'schedule.daily_shift_limit_exceeded']);

// Lý do cán bộ chưa đủ điều kiện (danh sách ứng viên phân công/tham vấn)
export const officerBlockers: Record<string, string> = { NO_ACTIVE_SHIFT: 'Không có ca trực hiện tại', APPROVED_LEAVE: 'Đang nghỉ phép', CATEGORY_MISMATCH: 'Chưa được gán lĩnh vực của hồ sơ (gán tại Cán bộ Một cửa)', WARD_MISMATCH: 'Khác phường', ROLE_MISMATCH: 'Sai vai trò', ACCOUNT_INACTIVE: 'Tài khoản bị khóa', ASSIGN_PERMISSION_MISSING: 'Thiếu quyền nhận hồ sơ', RESPOND_PERMISSION_MISSING: 'Thiếu quyền trả lời tham vấn', APPLICATION_OWNER: 'Là chủ hồ sơ', CURRENT_ASSIGNEE: 'Đang phụ trách hồ sơ' };

/** Tra tên cán bộ theo ID; trả về chính ID hoặc chuỗi rỗng khi chưa có trong danh bạ. */
export type OfficerNameLookup = (officerId: string) => string;

// WF-WS-03/04: mã vi phạm giờ làm trả trong preview.conflicts và missingItems của 409 schedule.conflicts.
const vnDate = (day: string) => day.split('-').reverse().join('/');
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const isDay = (value: string | undefined): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)));

function officerLabel(officerId: string, name?: OfficerNameLookup) {
  const found = name?.(officerId)?.trim();
  return found && found.toLowerCase() !== officerId.toLowerCase() ? `Cán bộ ${found}` : `Cán bộ (mã ${officerId})`;
}

/** Diễn giải một mã vi phạm giờ làm; undefined nếu không phải mã giờ làm hợp lệ. */
export function scheduleHoursRuleText(item: string, name?: OfficerNameLookup): string | undefined {
  const [rule, officerId, day] = item.split(':');
  if (!officerId || !isDay(day)) return undefined;
  if (rule === 'DAILY_HOURS_EXCEEDED') return `${officerLabel(officerId, name)}: Tổng giờ làm ngày ${vnDate(day)} vượt quá 8 giờ.`;
  if (rule === 'WEEKLY_HOURS_EXCEEDED') return `${officerLabel(officerId, name)}: Tổng thời lượng làm việc trong tuần từ ${vnDate(day)} đến ${vnDate(addDays(day, 6))} không được vượt quá 48 giờ.`;
  // HOLIDAY-QUOTA-1211: tối đa 2 ca/ngày/cán bộ (preview, draft, publish).
  if (rule === 'DAILY_SHIFT_LIMIT_EXCEEDED') return `${officerLabel(officerId, name)}: Ngày ${vnDate(day)} được xếp quá 2 ca làm việc (tối đa 2 ca/ngày).`;
}
const conflictLabels: Record<string, string> = { SHIFT_OVERLAP: 'Ca trùng thời gian', PAST_OR_APPROVED_LEAVE: 'Ca đã bắt đầu hoặc giao với nghỉ đã duyệt', PAST_SHIFT_CHANGED: 'Ca đã bắt đầu bị thay đổi', INVALID_SLOT: 'Dòng ca không hợp lệ', INVALID_DAY_OFF: 'Ngày nghỉ không hợp lệ hoặc trùng lặp', DAY_OFF_OVERLAP: 'Giờ làm trùng ngày nghỉ đã chọn', PAST_DAY_OFF_CHANGED: 'Không được đổi ngày nghỉ đã qua' };

/** Danh sách xung đột lịch (preview.conflicts hoặc missingItems) thành câu tiếng Việt; giữ cách hiển thị cũ cho các mã cũ. */
export function scheduleConflictText(items: readonly unknown[], name?: OfficerNameLookup): { lead: string; hoursOnly: boolean; detail: string } {
  const values = items.filter((v): v is string => typeof v === 'string');
  const hours = values.map(v => scheduleHoursRuleText(v, name)).filter((v): v is string => Boolean(v));
  const others = values.filter(v => !scheduleHoursRuleText(v)).map(v => { const [code, id] = v.split(':'); return (conflictLabels[code] || 'Xung đột ca') + (id ? ` (${id})` : ''); });
  const hoursOnly = values.length > 0 && hours.length === values.length;
  const detail = [others.join('; '), hours.map(text => `• ${text}`).join('\n')].filter(Boolean).join('\n');
  return { lead: hoursOnly ? 'Lịch vượt quy định giờ làm (tối đa 8 giờ và 2 ca/ngày, 48 giờ/tuần). Bản đang soạn được giữ nguyên.' : messages['schedule.conflicts'], hoursOnly, detail };
}

function errorData(error: unknown): { status?: number; code?: string; data?: Record<string, unknown> & { extensions?: Record<string, unknown> } } {
  if (!axios.isAxiosError(error)) return {};
  const data = error.response?.data;
  const record = data && typeof data === 'object' ? data : undefined;
  const code = record ? record.code ?? record.extensions?.code : undefined;
  return { status: error.response?.status, code: typeof code === 'string' ? code : undefined, data: record };
}

/** Mã lỗi nghiệp vụ BE (code hoặc extensions.code) nếu có. */
export const staffingErrorCode = (error: unknown) => errorData(error).code;
/** Vượt hạn mức nghỉ phép ở mọi luồng (đơn nghỉ, nháp Word, nghỉ theo ca, duyệt). */
export const isQuotaExceeded = (error: unknown) => ['staffing.quota_exceeded', 'leave.quota_exceeded', 'schedule.quota_exceeded'].includes(staffingErrorCode(error) ?? '');

export function leaveQuotaWarning(error: unknown): string {
  if (!isQuotaExceeded(error)) return '';
  const title = errorData(error).data?.title;
  if (typeof title === 'string' && /^Tổng số ngày nghỉ tháng /i.test(title)) return 'Không đủ hạn mức nghỉ phép trong tháng.';
  if (typeof title === 'string' && /^Tổng số ngày nghỉ năm /i.test(title)) return 'Không đủ hạn mức nghỉ phép trong năm.';
  return 'Không đủ hạn mức nghỉ phép.';
}

export function leaveActionError(error: unknown): string {
  if (error instanceof ScheduleResponseMismatchError) return error.message;
  const { status, code } = errorData(error);
  const quota = leaveQuotaWarning(error);
  if (quota) return quota;
  if (code === 'schedule.changed' || code === 'staffing.version_or_status') return 'Đơn hoặc ca làm đã thay đổi. Hãy tải lại.';
  if (code === 'leave.no_scheduled_shift' || code === 'staffing.no_scheduled_shift') return NO_SHIFT_IN_LEAVE;
  if (code === 'leave.start_in_past' || code === 'staffing.start_in_past') return LEAVE_START_IN_PAST;
  if (code === 'leave.overlap' || code === 'staffing.overlap') return 'Khoảng nghỉ trùng với đơn đã gửi.';
  if (status === 401) return 'Phiên đã hết hạn. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
  if (status === 404) return 'Không tìm thấy đơn nghỉ.';
  if (status === 400 || status === 422) return 'Kiểm tra lại thời gian và lý do nghỉ.';
  if (status === 409) return 'Thông tin đã thay đổi. Hãy tải lại.';
  return 'Chưa thực hiện được thao tác. Vui lòng thử lại.';
}

/** Nội dung dành cho form nghỉ phép, dùng mã để chọn câu tiếng Việt. */
export function leaveFormError(error: unknown): string {
  const quota = leaveQuotaWarning(error);
  if (quota) return quota;
  if (!axios.isAxiosError(error)) return leaveActionError(error);
  const { status, code } = errorData(error);
  if (status === 403 || status === 404 || status === 401 || code === 'leave.overlap' || code === 'staffing.overlap') return leaveActionError(error);
  if (code && Object.hasOwn(messages, code)) return messages[code];
  if (status === undefined) return 'Chưa kết nối được máy chủ. Vui lòng kiểm tra kết nối và thử lại.';
  if (status >= 500) return 'Dịch vụ tạm thời gặp sự cố. Vui lòng kiểm tra trạng thái đơn trước khi thử lại.';
  if (status === 400 || status === 422) return 'Thông tin nghỉ chưa hợp lệ. Vui lòng kiểm tra thời gian và lý do nghỉ.';
  if (status === 409) return 'Dữ liệu đã thay đổi. Vui lòng tải lại trước khi thao tác tiếp.';
  return 'Chưa thực hiện được thao tác. Vui lòng thử lại.';
}

/**
 * 409 schedule.conflicts chỉ gồm vi phạm 8 giờ/ngày hoặc 48 giờ/tuần: BE chưa lưu gì, dữ liệu gửi đi bị từ chối
 * vì nội dung lịch. Manager được sửa và gửi lại ngay, không cần tải lại lịch như các xung đột cũ.
 */
export function isHoursOnlyConflict(error: unknown): boolean {
  const { status, code, data } = errorData(error);
  if (status !== 409 || code !== 'schedule.conflicts' || !data) return false;
  const details = data.missingItems ?? data.extensions?.missingItems;
  return Array.isArray(details) && scheduleConflictText(details).hoursOnly;
}

export function staffingError(error: unknown, name?: OfficerNameLookup): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data;
    const code = data && typeof data === 'object' ? data.code ?? data.extensions?.code : undefined;
    if (status === 403) return 'Bạn không có quyền thực hiện thao tác này hoặc dữ liệu nằm ngoài phạm vi quản lý.';
    if (status === 404) return 'Dữ liệu không tồn tại hoặc không còn trong phạm vi truy cập. Vui lòng tải lại.';
    const trace = typeof data?.traceId === 'string' ? ` Mã tra cứu: ${data.traceId}` : '';
    if (code === 'schedule.conflicts') {
      const details = data.missingItems ?? data.extensions?.missingItems;
      const text = scheduleConflictText(Array.isArray(details) ? details : [], name);
      return text.lead + (text.detail ? (text.detail.includes('•') ? '\n' : ' ') + text.detail : '') + trace;
    }
    // POST /staffing/shifts, hạn mức nghỉ, 2 ca/ngày, ngày chưa có lịch: tiêu đề BE (tiếng Việt) ghi rõ ngày, số ngày dự kiến và mức trần.
    if (typeof code === 'string' && titledCodes.has(code)) {
      const title = typeof data?.title === 'string' && data.title.trim() ? data.title.trim() : messages[code];
      return title + trace;
    }
    if (typeof code === 'string' && Object.hasOwn(messages, code)) return messages[code] + trace;
    if (status === 503) return 'Dịch vụ tạm thời chưa sẵn sàng. Vui lòng thử lại sau; thao tác ghi không được tự động gửi lại.' + trace;
    if (status === 413) return 'Tệp vượt quá giới hạn dung lượng cho phép.';
    if (status === 415) return 'Chỉ nhận tệp Word (.docx).';
    if (status === 409) return 'Dữ liệu hoặc trạng thái đã thay đổi. Vui lòng đọc lại trước khi thao tác tiếp.' + trace;
  }
  if (error instanceof Error && !axios.isAxiosError(error) && error.name !== 'ZodError') return error.message;
  return workflowError(error);
}
