import type {
  OfficerApplication,
  ApplicationStatus,
  CitizenInfo,
  ChecklistItem,
  SupportingDocument,
  EformField,
  TimelineItem,
  OfficerReviewComment,
} from '@/types/officer';
import type { CitizenDossier } from '@/pages/citizen/types';
import type { ChecklistItem as ProcedureChecklistItem } from '@/lib/procedureContent';
import type {
  ApplicationDto,
  ApplicationSummaryDto,
  AssignmentHistoryDto,
  ChecklistDto,
  CommentDto,
  HistoryDto,
} from './workflow';
import { formatDate as vnDate, formatDateTime as vnDateTime } from '@/lib/dateFormat';

// Định dạng chung "12/11/2026 14:30" theo giờ Việt Nam; giá trị không đọc được thì giữ nguyên chuỗi gốc
function formatDateTime(isoString?: string | null): string {
  return vnDateTime(isoString, isoString || '—');
}

export function parseFormData(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

export function extractCitizenInfoFromFormData(formData: Record<string, unknown>): {
  fullName: string;
  citizenId: string;
  phoneNumber?: string;
  email?: string;
} {
  const fullName = String(
    formData.applicantName ||
    formData.fullName ||
    formData.name ||
    formData.hoTen ||
    formData.hoVaTen ||
    formData.hoTenNguoiKhai ||
    formData.nguoiYeuCau ||
    ''
  ).trim();

  const citizenId = String(
    formData.identityNumber ||
    formData.citizenId ||
    formData.cccd ||
    formData.idNumber ||
    formData.soCCCD ||
    formData.soDinhDanh ||
    ''
  ).trim();

  const phoneNumber = String(formData.phoneNumber || formData.phone || formData.sdt || '').trim() || undefined;
  const email = String(formData.email || '').trim() || undefined;

  return {
    fullName: fullName || 'Công dân',
    citizenId: citizenId || '—',
    phoneNumber,
    email,
  };
}

function mapStatus(status?: string | null, resubmitCount = 0): ApplicationStatus {
  const s = (status || '').toUpperCase();
  // Bản nháp chưa gửi: không được hiện như Chờ tiền kiểm, nếu không nút Nhận xử lý sẽ bị BE trả 409.
  if (s === 'DRAFT') return 'DRAFT';
  if (s === 'SUBMITTED') return resubmitCount > 0 ? 'RESUBMITTED' : 'SUBMITTED_FOR_REVIEW';
  if (s === 'UNDER_REVIEW') return 'UNDER_REVIEW';
  if (s === 'NEED_REVISION') return 'NEED_REVISION';
  if (s === 'DOCUMENTS_READY') return 'DOCUMENTS_READY';
  if (s === 'OFFICIALLY_RECEIVED') return 'OFFICIALLY_RECEIVED';
  if (s === 'READY_TO_SUBMIT') return 'READY_TO_SUBMIT';
  if (s === 'APPROVED') return 'APPROVED';
  if (s === 'REJECTED') return 'REJECTED';
  // Không để hồ sơ đã hủy rơi vào "Chờ tiền kiểm": nút Nhận xử lý sẽ luôn bị BE trả 409.
  if (s === 'CANCELLED') return 'CANCELLED';
  return 'UNKNOWN';
}

export function humanizeFieldName(key: string): string {
  const map: Record<string, string> = {
    procedureCode: 'Mã thủ tục',
    procedureTitle: 'Tên thủ tục',
    identityNumber: 'Số định danh cá nhân / CCCD',
    title: 'Tên giấy tờ', code: 'Mã giấy tờ', status: 'Trạng thái',
    isRequired: 'Bắt buộc', fileUrl: 'Tệp đính kèm', note: 'Ghi chú',
    quantity: 'Số lượng', quantityText: 'Yêu cầu số lượng', sortOrder: 'Thứ tự',
    submissionType: 'Hình thức nộp', documentCopyType: 'Loại bản',
    conditionNote: 'Điều kiện áp dụng', itemNote: 'Lưu ý giấy tờ',
    formTemplateId: 'Mẫu tờ khai', formCode: 'Mã mẫu', formName: 'Tên mẫu',
    id: 'Mã mục giấy tờ', forms: 'Mẫu tờ khai liên kết',
    fullName: 'Họ và tên',
    applicantName: 'Họ và tên người nộp',
    citizenId: 'Số định danh cá nhân / CCCD',
    cccd: 'Số CCCD',
    idNumber: 'Số giấy tờ tùy thân',
    dateOfBirth: 'Ngày tháng năm sinh',
    dob: 'Ngày sinh',
    phoneNumber: 'Số điện thoại liên hệ',
    phone: 'Số điện thoại',
    email: 'Địa chỉ thư điện tử',
    address: 'Địa chỉ thường trú',
    permanentAddress: 'Nơi đăng ký thường trú',
    temporaryAddress: 'Nơi tạm trú',
    currentAddress: 'Nơi ở hiện nay',
    gender: 'Giới tính',
    nationality: 'Quốc tịch',
    ethnicity: 'Dân tộc',
    wardCode: 'Mã Phường/Xã tiếp nhận',
    caseCode: 'Trường hợp thủ tục',
  };
  return map[key] || (/^[a-z][a-zA-Z0-9_]*$/.test(key) ? 'Thông tin bổ sung' : key);
}

export function mapCommentDtoToOfficerReviewComment(c: CommentDto, officerFallback = 'Cán bộ Một cửa'): OfficerReviewComment {
  return {
    id: c.id,
    category: c.targetType === 'CHECKLIST_ITEM' ? 'checklist' : 'eform',
    target: c.fieldLabel ? humanizeFieldName(c.fieldLabel) : 'Nhận xét',
    content: c.commentText || '',
    createdAt: formatDateTime(c.createdAt),
    officerName: officerFallback,
    status: c.status === 'WITHDRAWN' ? 'WITHDRAWN' : c.status === 'RESOLVED' ? 'RESOLVED' : 'OPEN',
    versionNumber: c.versionNumber,
    targetId: c.targetId || undefined,
    withdrawnBy: c.withdrawnBy || undefined,
    withdrawnAt: c.withdrawnAt ? formatDateTime(c.withdrawnAt) : undefined,
    withdrawReason: c.withdrawReason || undefined,
  };
}

export function mapHistoryDtoToTimelineItem(h: HistoryDto): TimelineItem {
  const statusTitles: Record<string, string> = {
    DRAFT: 'Hồ sơ được tạo bản nháp',
    SUBMITTED: 'Công dân nộp hồ sơ tiền kiểm',
    UNDER_REVIEW: 'Cán bộ tiếp nhận và bắt đầu kiểm tra',
    NEED_REVISION: 'Cán bộ gửi yêu cầu bổ sung/chỉnh sửa hồ sơ',
    DOCUMENTS_READY: 'Cán bộ xác nhận giấy tờ sẵn sàng để mang đến phường',
    APPROVED: 'Đã duyệt theo luồng cũ',
    REJECTED: 'Cán bộ từ chối hồ sơ',
    CANCELLED: 'Hồ sơ đã bị hủy',
  };

  return {
    id: h.id,
    time: formatDateTime(h.createdAt),
    title: statusTitles[h.toStatus] || `Chuyển trạng thái: ${h.toStatus}`,
    actor: h.changedBy ? `Mã CB: ${h.changedBy.slice(0, 8)}` : 'Hệ thống',
    description: h.reason || undefined,
    type: 'officer',
    status: 'done',
  };
}

export type OfficerLookup = {
  currentOfficer?: { id?: string; name?: string };
  directory?: Record<string, string>; // map lowercase officerId -> fullName hoặc username
};

export const UNKNOWN_CATEGORY_LABEL = 'Chưa xác định lĩnh vực';

// Lĩnh vực là snapshot lúc tạo hồ sơ; hồ sơ cũ BE giữ NULL và không suy từ thủ tục hiện tại.
export function resolveCategoryName(categoryName: string | null | undefined): string {
  return categoryName?.trim() || UNKNOWN_CATEGORY_LABEL;
}

const ASSIGNMENT_TITLES: Record<string, string> = {
  CLAIM: 'Cán bộ nhận xử lý hồ sơ',
  RELEASE: 'Cán bộ trả hồ sơ về hàng đợi',
  ASSIGN: 'Lãnh đạo giao hồ sơ cho cán bộ',
  TRANSFER: 'Lãnh đạo chuyển cán bộ phụ trách',
};

export function mapAssignmentHistoryToTimelineItem(h: AssignmentHistoryDto, lookup?: OfficerLookup): TimelineItem {
  // Ưu tiên họ tên backend lưu sẵn, sau đó mới tra danh bạ hoặc hiện mã rút gọn
  const name = (id?: string | null, snapshot?: string | null) => resolveOfficerDisplayName(id, snapshot, lookup);
  // L-21: cùng một cán bộ (nhận lại hồ sơ đã gửi lại) thì không ghi "Từ: A · Đến: A".
  const sameOfficer = Boolean(h.fromOfficerId && h.toOfficerId && h.fromOfficerId.toLowerCase() === h.toOfficerId.toLowerCase());
  const parts = sameOfficer ? [
    `Vẫn do ${name(h.toOfficerId, h.toOfficerName)} phụ trách`,
  ] : [
    h.fromOfficerId ? `Từ: ${name(h.fromOfficerId, h.fromOfficerName)}` : '',
    h.toOfficerId ? `Đến: ${name(h.toOfficerId, h.toOfficerName)}` : '',
  ];
  if (h.reason?.trim()) parts.push(`Lý do: ${h.reason.trim()}`);
  return {
    id: `assignment-${h.id}`,
    time: formatDateTime(h.createdAt),
    title: ASSIGNMENT_TITLES[h.action] || `Thay đổi phân công: ${h.action}`,
    actor: name(h.actorId, h.actorName),
    description: parts.filter(Boolean).join(' · ') || undefined,
    type: 'officer',
    status: 'done',
  };
}

export function resolveOfficerDisplayName(
  assignedOfficerId?: string | null,
  assignedOfficerName?: string | null,
  lookup?: OfficerLookup
): string {
  if (assignedOfficerName?.trim()) return assignedOfficerName.trim();
  if (!assignedOfficerId?.trim()) return 'Chưa phân công';

  const cleanId = assignedOfficerId.trim().toLowerCase();

  // 1. Kiểm tra nếu khớp với cán bộ đang đăng nhập
  if (
    lookup?.currentOfficer?.id &&
    lookup.currentOfficer.id.trim().toLowerCase() === cleanId &&
    lookup.currentOfficer.name?.trim()
  ) {
    return lookup.currentOfficer.name.trim();
  }

  // 2. Tra cứu trong danh bạ cán bộ (nếu có nạp từ hệ thống)
  if (lookup?.directory && lookup.directory[cleanId]?.trim()) {
    return lookup.directory[cleanId].trim();
  }

  // 3. Fallback hiển thị mã rút gọn
  return `Cán bộ (${cleanId.slice(0, 8)})`;
}

export function mapSummaryDtoToOfficerApplication(
  summary: ApplicationSummaryDto,
  lookup?: OfficerLookup
): OfficerApplication {
  // BE trả resubmitCount (WORKFLOW-RESUBMIT-01); suy luận theo người phụ trách chỉ còn cho response cũ.
  const resubmitted = summary.resubmitCount ?? (summary.assignedOfficerId ? 1 : 0);
  const status = mapStatus(summary.status, resubmitted);
  const assignedOfficer = resolveOfficerDisplayName(
    summary.assignedOfficerId,
    summary.assignedOfficerName,
    lookup
  );

  return {
    id: summary.id,
    applicationNumber: summary.applicationCode || `HS-${summary.id.slice(0, 8).toUpperCase()}`,
    procedureId: summary.procedureId,
    procedureName: summary.procedureTitle || 'Thủ tục hành chính',
    procedureCategory: resolveCategoryName(summary.categoryName),
    categoryId: summary.categoryId ?? null,
    assignmentVersion: summary.assignmentVersion ?? null,
    resubmitCount: resubmitted,
    citizen: {
      fullName: summary.applicantName?.trim() || 'Công dân',
      dateOfBirth: '—',
      citizenId: summary.citizenId?.trim() || '—',
      phoneNumber: '—',
      email: '—',
      // Danh sách không có địa chỉ người dân; không hiện mã phường nội bộ như địa chỉ (L12).
      address: '—',
      permanentAddress: '—',
      gender: 'Nam',
    },
    submittedAt: formatDateTime(summary.submittedAt || summary.createdAt),
    submittedAtUtc: summary.submittedAt || summary.createdAt,
    status,
    urgency: summary.dueAtUtc && Date.parse(summary.dueAtUtc) < Date.now() && status !== 'DOCUMENTS_READY' && status !== 'OFFICIALLY_RECEIVED' && status !== 'REJECTED' && status !== 'CANCELLED' && status !== 'UNKNOWN' ? 'overdue' : 'normal',
    dueAtUtc: summary.dueAtUtc,
    deadlineStatus: summary.deadlineStatus,
    deadlineOutcome: summary.deadlineOutcome,
    assignedOfficer,
    assignedOfficerId: summary.assignedOfficerId ?? undefined,
    eligibility: [],
    checklist: [],
    documents: [],
    eformFields: [],
    pdfPreviewUrl: '',
    revisionHistory: [],
    timeline: [],
    comments: [],
    currentVersion: 1,
    officialReceipt: summary.receiptNumber ? {
      receiptNumber: summary.receiptNumber,
      receivedAt: formatDateTime(summary.receivedAt),
      appointmentDate: formatDateTime(summary.appointmentDate),
      receivedBy: assignedOfficer,
      deskNumber: 'Quầy tiếp nhận số 1',
    } : undefined,
  };
}

export function mapApplicationDtoToOfficerApplication(
  dto: ApplicationDto,
  comments: CommentDto[] = [],
  lookup?: OfficerLookup
): OfficerApplication {
  const formData = parseFormData(dto.formData);
  const status = mapStatus(dto.status, dto.resubmitCount);
  const currentVersion = dto.currentVersionNumber;
  const officerDisplayName = resolveOfficerDisplayName(dto.assignedOfficerId, dto.assignedOfficerName, lookup);
  const citizenInfo = extractCitizenInfoFromFormData(formData);

  // Citizen info extracted from formData
  const citizen: CitizenInfo = {
    fullName: citizenInfo.fullName === 'Công dân' ? 'Công dân nộp hồ sơ' : citizenInfo.fullName,
    citizenId: citizenInfo.citizenId,
    phoneNumber: citizenInfo.phoneNumber || String(formData.phoneNumber || formData.phone || '—'),
    email: citizenInfo.email || String(formData.email || '—'),
    address: String(formData.address || formData.currentAddress || '—'),
    permanentAddress: String(formData.permanentAddress || formData.address || '—'),
    dateOfBirth: String(formData.dateOfBirth || formData.dob || '—'),
    gender: (formData.gender === 'Nữ' ? 'Nữ' : 'Nam') as 'Nam' | 'Nữ' | 'Khác',
    ethnicity: formData.ethnicity ? String(formData.ethnicity) : undefined,
    nationality: formData.nationality ? String(formData.nationality) : 'Việt Nam',
  };

  // Checklists
  const checklist: ChecklistItem[] = (dto.checklists || []).map((c: ChecklistDto) => ({
    id: c.id,
    name: c.title || c.code || 'Giấy tờ kèm theo',
    type: c.isRequired ? 'mandatory' : 'optional',
    citizenStatus: c.status === 'COMPLETED' ? 'prepared' : 'missing',
    officerStatus: c.status === 'COMPLETED' ? 'valid' : 'check_needed',
    officerNote: c.note || undefined,
  }));

  // Documents
  const documents: SupportingDocument[] = (dto.checklists || [])
    .filter((c: ChecklistDto) => Boolean(c.fileUrl))
    .map((c: ChecklistDto) => {
      const isPdf = Boolean(c.fileUrl?.toLowerCase().includes('.pdf'));
      return {
        id: c.id,
        name: c.title || 'Tệp đính kèm',
        fileType: isPdf ? 'pdf' : 'image',
        fileSize: 'Đã tải lên',
        uploadDate: formatDateTime(c.updatedAt),
        url: c.fileUrl!,
        previewUrl: c.fileUrl!,
        status: c.status === 'COMPLETED' ? 'valid' : 'pending',
        officerComment: c.note || undefined,
      };
    });

  // E-form fields
  const eformFields: EformField[] = formDataFields(formData);

  // Timeline: lịch sử trạng thái + lịch sử phân công (chỉ có với cán bộ/Manager), xếp theo thời gian.
  const timeline: TimelineItem[] = [
    ...(dto.history || []).map((h) => ({ at: h.createdAt, item: mapHistoryDtoToTimelineItem(h) })),
    ...(dto.assignmentHistory || []).map((h) => ({ at: h.createdAt, item: mapAssignmentHistoryToTimelineItem(h, lookup) })),
  ]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map(({ item }) => item);

  // Review comments mapped from backend
  const mappedComments: OfficerReviewComment[] = comments.map((c) =>
    mapCommentDtoToOfficerReviewComment(c, dto.assignedOfficerId ? `Cán bộ ${dto.assignedOfficerId.slice(0, 6)}` : 'Cán bộ Một cửa')
  );

  return {
    id: dto.id,
    applicationNumber: dto.applicationCode || `HS-${dto.id.slice(0, 8).toUpperCase()}`,
    procedureId: dto.procedureId,
    caseCode: dto.caseCode || undefined,
    procedureName: dto.procedureTitle || 'Thủ tục hành chính',
    procedureCategory: resolveCategoryName(dto.categoryName),
    categoryId: dto.categoryId ?? null,
    assignmentVersion: dto.assignmentVersion ?? null,
    resubmitCount: dto.resubmitCount,
    citizen,
    submittedAt: formatDateTime(dto.submittedAt || dto.createdAt),
    submittedAtUtc: dto.submittedAt || dto.createdAt,
    reviewStartedAt: dto.assignedOfficerId ? formatDateTime(dto.updatedAt) : undefined,
    reviewedBy: dto.assignedOfficerId ? officerDisplayName : undefined,
    status,
    urgency: dto.dueAtUtc && Date.parse(dto.dueAtUtc) < Date.now() && status !== 'DOCUMENTS_READY' && status !== 'OFFICIALLY_RECEIVED' && status !== 'REJECTED' && status !== 'CANCELLED' && status !== 'UNKNOWN' ? 'overdue' : 'normal',
    dueAtUtc: dto.dueAtUtc,
    deadlineStatus: dto.deadlineStatus,
    deadlineOutcome: dto.deadlineOutcome,
    assignedOfficer: officerDisplayName,
    assignedOfficerId: dto.assignedOfficerId ?? undefined,
    eligibility: [
      { id: 'el-1', label: 'Đúng đơn vị hành chính tiếp nhận (Phường/Xã)', met: Boolean(dto.wardCode), notes: dto.wardCode || undefined },
      { id: 'el-2', label: 'Đúng trường hợp hồ sơ quy định', met: Boolean(dto.caseCode), notes: dto.caseCode || undefined },
    ],
    checklist,
    documents,
    eformFields,
    pdfPreviewUrl: '',
    revisionHistory: [],
    timeline,
    comments: mappedComments,
    currentVersion,
    officialReceipt: dto.receiptNumber ? {
      receiptNumber: dto.receiptNumber,
      receivedAt: formatDateTime(dto.receivedAt),
      appointmentDate: formatDateTime(dto.appointmentDate),
      receivedBy: dto.assignedOfficerId ? officerDisplayName : 'Bộ phận Một cửa',
      deskNumber: 'Quầy tiếp nhận số 1',
    } : undefined,
  };
}

/** M-07: số biên nhận, thời điểm tiếp nhận, ngày hẹn trả (chỉ có khi đã tiếp nhận tại quầy). */
function receiptFields(source: { receiptNumber?: string | null; receivedAt?: string | null; appointmentDate?: string | null }) {
  return {
    receiptNumber: source.receiptNumber?.trim() || undefined,
    receivedAt: source.receivedAt ? formatDateTime(source.receivedAt) : undefined,
    appointmentDate: source.appointmentDate ? vnDate(source.appointmentDate, source.appointmentDate) : undefined,
  };
}

export function mapSummaryDtoToCitizenDossier(summary: ApplicationSummaryDto): CitizenDossier {
  const s = (summary.status || '').toUpperCase();
  let status: CitizenDossier['status'] = 'Chưa xác định trạng thái';
  if (s === 'DRAFT') status = 'Bản nháp';
  // Giống trang chi tiết: hồ sơ gửi lại sau yêu cầu bổ sung phải vào mục "Đã gửi lại".
  else if (s === 'SUBMITTED') status = (summary.resubmitCount ?? 0) > 0 ? 'Đã gửi lại' : 'Chờ tiền kiểm';
  else if (s === 'UNDER_REVIEW') status = 'Chờ tiền kiểm';
  else if (s === 'NEED_REVISION') status = 'Cần chỉnh sửa';
  else if (s === 'DOCUMENTS_READY') status = 'Giấy tờ sẵn sàng';
  else if (s === 'OFFICIALLY_RECEIVED') status = 'Đã tiếp nhận tại quầy';
  else if (s === 'APPROVED') status = 'Đã duyệt';
  else if (s === 'REJECTED') status = 'Đã từ chối';
  else if (s === 'CANCELLED') status = 'Đã hủy';

  return {
    id: summary.id,
    code: summary.applicationCode || `HS-${summary.id.slice(0, 8).toUpperCase()}`,
    procedureId: summary.procedureId,
    procedureName: summary.procedureTitle || 'Thủ tục hành chính',
    field: summary.categoryName?.trim() || 'Hành chính cấp Xã/Phường',
    createdAt: formatDateTime(summary.createdAt),
    updatedAt: formatDateTime(summary.submittedAt || summary.createdAt),
    status,
    wardCode: summary.wardCode || undefined,
    dueAtUtc: summary.dueAtUtc,
    deadlineStatus: summary.deadlineStatus,
    deadlinePausedAtUtc: summary.deadlinePausedAtUtc,
    assigned: Boolean(summary.assignedOfficerId),
    ...receiptFields(summary),
  };
}

export function mapApplicationDtoToCitizenDossier(
  dto: ApplicationDto,
  lookup?: OfficerLookup
): CitizenDossier {
  const s = (dto.status || '').toUpperCase();
  let status: CitizenDossier['status'] = 'Chưa xác định trạng thái';
  if (s === 'DRAFT') status = 'Bản nháp';
  else if (s === 'SUBMITTED') status = dto.resubmitCount > 0 ? 'Đã gửi lại' : 'Chờ tiền kiểm';
  else if (s === 'UNDER_REVIEW') status = 'Chờ tiền kiểm';
  else if (s === 'NEED_REVISION') status = 'Cần chỉnh sửa';
  else if (s === 'DOCUMENTS_READY') status = 'Giấy tờ sẵn sàng';
  else if (s === 'OFFICIALLY_RECEIVED') status = 'Đã tiếp nhận tại quầy';
  else if (s === 'APPROVED') status = 'Đã duyệt';
  else if (s === 'REJECTED') status = 'Đã từ chối';
  else if (s === 'CANCELLED') status = 'Đã hủy';

  const checklist: ProcedureChecklistItem[] = (dto.checklists || []).map((c: ChecklistDto) => ({
    checklistId: c.id,
    caseCode: c.caseCode || undefined,
    submissionType: c.submissionType || 'NOP',
    itemName: c.title || c.code || 'Giấy tờ',
    // null = nhiều loại bản / không quy định; quantityText là nguyên văn số lượng khi có
    documentCopyType: c.documentCopyType ?? undefined,
    quantity: c.quantity,
    quantityText: c.quantityText ?? undefined,
    conditionNote: c.conditionNote || c.note || undefined,
    itemNote: c.itemNote || undefined,
    isMandatory: c.isRequired,
    // Mẫu chính: mẫu đã gắn sẵn, nếu không thì mẫu đầu tiên trong danh sách gắn với giấy tờ (BE-H formCodes)
    formTemplateId: c.formTemplateId || c.forms?.find(f => f.formTemplateId)?.formTemplateId || undefined,
    forms: (c.forms ?? []).filter(f => f.formTemplateId).map(f => ({ formCode: f.formCode, formName: f.formName, formTemplateId: f.formTemplateId })),
    templateUrl: c.formTemplateId || c.forms?.some(f => f.formTemplateId) ? 'linked' : undefined,
    templateFormat: c.formTemplateId || c.forms?.some(f => f.formTemplateId) ? 'DOCX' : undefined,
    status: c.status === 'COMPLETED' || c.status === 'REJECTED' ? c.status : 'PENDING',
    sortOrder: c.sortOrder,
  }));

  // Ưu tiên tên cán bộ BE lưu kèm hồ sơ (assignedOfficerName). Hồ sơ cũ chưa có tên thì hiện tên chung,
  // không hiện mã ID cán bộ cho công dân.
  const resolvedOfficer = dto.assignedOfficerId
    ? resolveOfficerDisplayName(dto.assignedOfficerId, dto.assignedOfficerName, lookup)
    : undefined;
  const officerName = resolvedOfficer && /^Cán bộ \([0-9a-f]{8}\)$/i.test(resolvedOfficer) ? 'Cán bộ một cửa' : resolvedOfficer;

  return {
    id: dto.id,
    code: dto.applicationCode || `HS-${dto.id.slice(0, 8).toUpperCase()}`,
    procedureId: dto.procedureId,
    caseCode: dto.caseCode || undefined,
    procedureName: dto.procedureTitle || 'Thủ tục hành chính',
    field: dto.categoryName?.trim() || 'Hành chính cấp Xã/Phường',
    createdAt: formatDateTime(dto.createdAt),
    updatedAt: formatDateTime(dto.updatedAt),
    status,
    officerNote: dto.notes || undefined,
    officerName,
    currentVersion: dto.currentVersionNumber,
    wardCode: dto.wardCode || undefined,
    formData: parseFormData(dto.formData),
    checklist,
    dueAtUtc: dto.dueAtUtc,
    deadlineStatus: dto.deadlineStatus,
    deadlinePausedAtUtc: dto.deadlinePausedAtUtc,
    assigned: Boolean(dto.assignedOfficerId),
    cancellationNote: s === 'CANCELLED' ? cancellationText(dto.cancelledBy, dto.cancelReason, 'citizen') : undefined,
    ...receiptFields(dto),
  };
}

export function formDataFields(raw: unknown): EformField[] {
  const result: EformField[] = [];
  function visit(value: unknown, path: string, label: string) {
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) visit(child, path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'), label ? label + ' / ' + humanizeFieldName(key) : humanizeFieldName(key));
    } else result.push({ key: path, label, value: String(value ?? ''), status: 'valid' });
  }
  visit(parseFormData(raw), '/formData', '');
  return result;
}

/**
 * WARD-LIFECYCLE-1223: câu mô tả hồ sơ đã hủy/đóng theo người thực hiện.
 * `viewer = 'citizen'` dùng ngôi "Bạn" cho công dân; cán bộ/Quản lý thấy "Công dân đã hủy hồ sơ".
 * Lý do hiện dạng chữ thường (React tự thoát ký tự), không render HTML.
 */
export function cancellationText(cancelledBy: string | null | undefined, cancelReason: string | null | undefined, viewer: 'citizen' | 'staff'): string {
  const reason = cancelReason?.trim();
  if (cancelledBy === 'MANAGER') return reason ? `Phường đã đóng hồ sơ: ${reason}` : 'Phường đã đóng hồ sơ.';
  if (cancelledBy === 'CITIZEN') return viewer === 'citizen' ? 'Bạn đã hủy hồ sơ.' : 'Công dân đã hủy hồ sơ.';
  return 'Hồ sơ đã hủy.';
}

export function workflowStatusLabel(value: string): string {
  return ({ DRAFT: 'Bản nháp', SUBMITTED: 'Chờ tiền kiểm', UNDER_REVIEW: 'Đang kiểm tra',
    NEED_REVISION: 'Cần bổ sung', RESUBMITTED: 'Đã gửi lại', DOCUMENTS_READY: 'Giấy tờ sẵn sàng',
    OFFICIALLY_RECEIVED: 'Đã tiếp nhận tại quầy', CANCELLED: 'Đã hủy', APPROVED: 'Đã duyệt',
    REJECTED: 'Đã từ chối', PENDING: 'Chưa hoàn tất', COMPLETED: 'Đã hoàn tất',
    NOP: 'Nộp', XUAT_TRINH: 'Xuất trình', BAN_CHINH: 'Bản chính', BAN_SAO: 'Bản sao',
    ORIGINAL: 'Bản chính', COPY: 'Bản sao', CERTIFIED_COPY: 'Bản sao có chứng thực',
  } as Record<string, string>)[value] ?? 'Chưa xác định';
}

export function diffFieldLabel(key: string, label?: string | null, checklistTitle?: string): string {
  const parts = key.split('/').filter(Boolean).map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  const field = parts.at(-1) ?? '';
  const translated = humanizeFieldName(field);
  const title = label && label !== key ? humanizeFieldName(label) : undefined;
  return parts[0] === 'checklists'
    ? `${checklistTitle || title || 'Giấy tờ'} — ${translated}`
    : parts.slice(1).map(part => /^\d+$/.test(part) ? `Mục ${Number(part) + 1}` : humanizeFieldName(part)).join(' / ') || title || translated;
}

export function diffValueText(value: unknown, exists: boolean, key: string): string {
  if (!exists) return 'Chưa có mục này trong lần gửi';
  if (value === null || value === undefined || value === '') return 'Chưa có dữ liệu';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'object') {
    if (Array.isArray(value)) return value.length ? value.map(item => diffValueText(item, true, key)).join('; ') : 'Danh sách trống';
    return Object.entries(value).map(([field, child]) => `${humanizeFieldName(field)}: ${diffValueText(child, true, field)}`).join('; ') || 'Chưa có dữ liệu';
  }
  if (/(?:^|\/)(status|submissionType|documentCopyType)$/.test(key)) return workflowStatusLabel(String(value));
  return String(value);
}

// Use the submitted snapshots, never today's editable form, for historical values.
export function compareSubmissionSnapshots(before: unknown, after: unknown) {
  function fields(raw: unknown): Map<string, unknown> | undefined {
    let data = raw;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
    if (!data || typeof data !== 'object' || !('formData' in data) || !('checklists' in data) || !Array.isArray(data.checklists)) return;
    const result = new Map<string, unknown>();
    function visit(value: unknown, path: string) {
      if (value && typeof value === 'object' && Object.keys(value).length) {
        Object.entries(value).forEach(([key, child]) => visit(child, `${path}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`));
      } else result.set(path, value);
    }
    visit(data.formData, '/formData');
    for (const item of data.checklists) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string') return;
      visit(item, `/checklists/${item.id}`);
    }
    return result;
  }
  const oldFields = fields(before), newFields = fields(after);
  if (!oldFields || !newFields) return;
  return [...new Set([...oldFields.keys(), ...newFields.keys()])].sort().flatMap(fieldKey => {
    const oldExists = oldFields.has(fieldKey), newExists = newFields.has(fieldKey);
    const oldValue = oldFields.get(fieldKey), newValue = newFields.get(fieldKey);
    const titlePath = fieldKey.startsWith('/checklists/') ? fieldKey.split('/').slice(0, 3).join('/') + '/title' : '';
    const title = newFields.get(titlePath) ?? oldFields.get(titlePath);
    return oldExists === newExists && JSON.stringify(oldValue) === JSON.stringify(newValue) ? [] : [{
      fieldKey, fieldLabel: typeof title === 'string' ? title : fieldKey, oldValue, newValue, oldExists, newExists, hasChanged: true,
    }];
  });
}
