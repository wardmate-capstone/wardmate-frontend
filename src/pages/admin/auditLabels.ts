import { workflowStatusLabel } from '@/lib/api/workflowAdapters';

/** Tên dễ đọc cho các bảng BE ghi nhật ký (khớp BusinessAuditStore.Tables của BE). */
export const auditEntities: Record<string, Record<string, string>> = {
  iam: { users: 'Tài khoản', user_profiles: 'Thông tin cá nhân', roles: 'Vai trò', permissions: 'Quyền', user_roles: 'Vai trò của tài khoản', role_permissions: 'Quyền của vai trò', wards: 'Phường/xã' },
  catalog: { procedures: 'Thủ tục', procedure_categories: 'Lĩnh vực thủ tục', procedure_drafts: 'Bản nháp thủ tục', procedure_versions: 'Phiên bản thủ tục' },
  workflow: {
    applications: 'Hồ sơ', application_checklists: 'Danh mục giấy tờ hồ sơ', application_comments: 'Nhận xét hồ sơ', application_consultations: 'Trao đổi về hồ sơ',
    application_assignment_history: 'Phân công hồ sơ', application_status_history: 'Lịch sử trạng thái hồ sơ', application_versions: 'Phiên bản hồ sơ',
    officer_shifts: 'Ca làm cán bộ', officer_leaves: 'Nghỉ phép cán bộ', officer_leave_decisions: 'Duyệt nghỉ phép', calendar_closures: 'Ngày nghỉ',
  },
  documentform: {
    application_forms: 'Tờ khai của hồ sơ', approved_qrs: 'Mã QR', form_templates: 'Mẫu tờ khai', form_template_versions: 'Phiên bản mẫu tờ khai',
    generated_documents: 'Tài liệu đã tạo', supporting_documents: 'Giấy tờ kèm theo', user_submissions: 'Bản khai của người dân',
  },
  aiocr: { chat_sessions: 'Cuộc trò chuyện AI', chat_messages: 'Tin nhắn AI', knowledge_documents: 'Tài liệu kiến thức AI', knowledge_chunks: 'Đoạn kiến thức AI' },
  analytics: { citizen_feedback: 'Góp ý của người dân', system_settings: 'Cấu hình hệ thống' },
  notifications: { notifications: 'Thông báo', notification_deliveries: 'Lượt gửi thông báo' },
};
export const entityLabel = (source: string, entity: string) => auditEntities[source]?.[entity] ?? entity;

/** Các trường BE cho hiện giá trị (SourceAudit.sql); trường khác luôn là [REDACTED]. */
const fields: Record<string, string> = {
  userid: 'Tài khoản', applicationid: 'Hồ sơ', procedureid: 'Thủ tục', templateid: 'Mẫu tờ khai', checklistid: 'Mục giấy tờ', submissionid: 'Bản khai',
  officerid: 'Cán bộ', assignedofficerid: 'Cán bộ phụ trách', actorid: 'Người thực hiện', roleid: 'Vai trò', permissionid: 'Quyền', categoryid: 'Lĩnh vực', wardid: 'Phường/xã',
  status: 'Trạng thái', state: 'Trạng thái', isactive: 'Đang hoạt động', isdeleted: 'Đã xóa', isread: 'Đã đọc', isrequired: 'Bắt buộc',
  version: 'Phiên bản', versionnumber: 'Số phiên bản', assignmentversion: 'Lần phân công', rating: 'Đánh giá',
};
const plain = (key: string) => key.replace(/_/g, '').toLowerCase();
const UNKNOWN_STATUS = workflowStatusLabel('');
/** Trường chứa mã tài khoản IAM: hiện tên đăng nhập thay cho ID. */
const personFields = new Set(['userid', 'officerid', 'assignedofficerid', 'actorid']);
/** Trường nội bộ (khóa, bộ đếm) không có ý nghĩa với người đọc; vẫn xem được trong "Dữ liệu gốc". */
const internalFields = new Set(['id', 'assignmentversion']);
const personId = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

function fieldValue(entity: string, key: string, value: unknown) {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (entity === 'applications' && plain(key) === 'status' && typeof value === 'string') {
    const label = workflowStatusLabel(value);
    return label === UNKNOWN_STATUS ? value : label;
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Các trường đọc được kèm trước/sau; trường bị ẩn tại nguồn chỉ đếm, không liệt kê từng dòng. */
export function auditChanges(entity: string, before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const isHidden = (key: string) => before[key] === '[REDACTED]' || after[key] === '[REDACTED]';
  return {
    rows: keys.filter(key => !isHidden(key) && !internalFields.has(plain(key))).map(key => {
      const person = personFields.has(plain(key));
      return {
        key, label: fields[plain(key)] ?? key, before: fieldValue(entity, key, before[key]), after: fieldValue(entity, key, after[key]),
        beforePersonId: person ? personId(before[key]) : undefined, afterPersonId: person ? personId(after[key]) : undefined,
      };
    }),
    hidden: keys.filter(isHidden).length,
  };
}
