import { ArrowCounterClockwise, Bell, Brain, ChartBar, CheckCircle, ClipboardText, ClockCounterClockwise, FilePdf, FileText, Files, FolderSimple, House, Hourglass, IdentificationCard, ListChecks, Receipt, UserCircle, UsersThree, WarningCircle } from '@phosphor-icons/react';
import type { OfficerSection } from '@/types/officer';
import type { ManagerSectionId } from '@/pages/manager/types';
import { WorkspaceSidebar, type WorkspaceNavGroup } from './WorkspaceSidebar';
import { formatUnreadCount } from '@/lib/officerNotifications';

export type ProcedureNavSection = 'dashboard' | 'procedures' | 'drafts' | 'categories' | 'checklists' | 'steps' | 'forms' | 'upload-form' | 'form-versions' | 'attach-forms' | 'legal-docs' | 'procedure-legal-links' | 'ai-knowledge' | 'audit-logs' | 'profile';

type CommonProps<Section extends string> = { currentSection: Section; onSelectSection: (section: Section) => void; isOpenMobile: boolean; onCloseMobile: () => void; isCollapsedDesktop: boolean };

export function UnifiedManagerSidebar({ currentSection, onSelectSection, isOpenMobile, onCloseMobile, isCollapsedDesktop }: CommonProps<ManagerSectionId> & { profilesCount?: number; onToggleCollapseDesktop?: () => void }) {
  const role = ['MANAGER'];
  const groups: WorkspaceNavGroup<ManagerSectionId>[] = [
    { title: 'Điều hành', items: [
      { id: 'overview', label: 'Tổng quan', icon: House, fallbackRoles: role },
      { id: 'dispatch', label: 'Điều phối hồ sơ', icon: ListChecks, permissions: ['workflow.dispatch.read'] },
      { id: 'shifts', label: 'Sắp xếp lịch', icon: ClockCounterClockwise, permissions: ['workflow.staffing.read'] },
      { id: 'closures', label: 'Lịch ngày nghỉ', icon: ClockCounterClockwise, permissions: ['workflow.staffing.read'] },
      { id: 'leaves', label: 'Duyệt nghỉ phép', icon: IdentificationCard, permissions: ['workflow.staffing.read'] },
      { id: 'consultations', label: 'Tham vấn chuyên môn', icon: UsersThree, permissions: ['workflow.consultation.read'] },
      { id: 'applications', label: 'Giám sát hồ sơ', icon: ListChecks, permissions: ['workflow.queue.read'], fallbackRoles: role },
      // FE-MANAGER-SIDEBAR-1224: bỏ tiêu đề nhóm "Thống kê hệ thống", "Nhân sự Một cửa", "Phản hồi người dân", "Tài khoản" theo yêu cầu chủ dự án; giữ nguyên các mục.
      { id: 'stats-procedures', label: 'Thống kê thủ tục', icon: ClipboardText, fallbackRoles: role },
      { id: 'profiles', label: 'Cán bộ Một cửa', icon: IdentificationCard, fallbackRoles: role },
      // FE-MANAGER-HIDE-PERF-OFFICERS-1212: ẩn mục "Hiệu suất cán bộ" theo yêu cầu chủ dự án (giữ ManagerPerformanceView để bật lại khi cần).
      // FE-MANAGER-HIDE-STATS-1212: ẩn "Thống kê hồ sơ" và "Mức độ hài lòng" theo yêu cầu chủ dự án (giữ view để bật lại khi cần).
      { id: 'feedback-reports', label: 'Báo cáo phản hồi', icon: Bell, fallbackRoles: role },
      { id: 'profile', label: 'Hồ sơ cá nhân', icon: UserCircle, permissions: ['iam.profile.read', 'iam.profile.write'] },
    ] },
  ];
  return <WorkspaceSidebar workspace="manager" subtitle="Quản lý điều hành" activeSection={currentSection} groups={groups} onSelectSection={onSelectSection} isOpen={isOpenMobile} onClose={onCloseMobile} isCompact={isCollapsedDesktop} />;
}

export function UnifiedOfficerSidebar({ activeSection, onSelectSection, isOpen, onClose, isCompact, badgeCounts }: { activeSection: OfficerSection; onSelectSection: (section: OfficerSection) => void; isOpen: boolean; onClose: () => void; isCompact: boolean; badgeCounts?: { pending: number; reviewing: number; needRevision: number; resubmitted: number; approved: number; unreadNotifs: number } }) {
  const role = ['FRONT_DESK_OFFICER'];
  const groups: WorkspaceNavGroup<OfficerSection>[] = [
    { title: 'Tổng quan', items: [{ id: 'dashboard', label: 'Tổng quan', icon: House, fallbackRoles: role }] },
    { title: 'Quản lý hồ sơ', items: [{ id: 'apps-all', label: 'Hồ sơ nghiệp vụ', icon: Files, children: [
      { id: 'apps-all', label: 'Tất cả hồ sơ', icon: Files, fallbackRoles: role }, { id: 'apps-pending', label: 'Chờ tiền kiểm', icon: Hourglass, fallbackRoles: role },
      { id: 'apps-reviewing', label: 'Đang kiểm tra', icon: ClockCounterClockwise, fallbackRoles: role }, { id: 'apps-need-revision', label: 'Cần bổ sung', icon: WarningCircle, fallbackRoles: role },
      { id: 'apps-resubmitted', label: 'Đã gửi lại', icon: ArrowCounterClockwise, fallbackRoles: role }, { id: 'apps-approved', label: 'Giấy tờ sẵn sàng', icon: CheckCircle, fallbackRoles: role },
      { id: 'apps-received', label: 'Đã tiếp nhận tại quầy', icon: Receipt, fallbackRoles: role },
    ] }] },
    { title: 'Hệ thống & Ca trực', items: [
      { id: 'shifts', label: 'Lịch ca làm', icon: ClockCounterClockwise, permissions: ['workflow.staffing.read'] },
      { id: 'closures', label: 'Lịch ngày nghỉ', icon: ClockCounterClockwise, permissions: ['workflow.staffing.read'] },
      { id: 'leave-statistics', label: 'Thống kê nghỉ phép', icon: ChartBar, permissions: ['workflow.staffing.read'] },
      { id: 'leaves', label: 'Nghỉ phép cá nhân', icon: IdentificationCard, permissions: ['workflow.staffing.read'] },
      { id: 'consultations', label: 'Hộp thư tham vấn', icon: UsersThree, permissions: ['workflow.consultation.read'] },
      { id: 'audit-log', label: 'Lịch sử xử lý', icon: ClockCounterClockwise, fallbackRoles: role },
      // FE-OFFICER-NOTIFY-1213: chỉ gắn badge số thông báo chưa đọc (số từ server). Số hồ sơ theo trạng thái không gắn
      // vì trang cán bộ chỉ tải danh sách theo bộ lọc đang mở, đếm ra sẽ sai.
      { id: 'notifications', label: 'Thông báo', icon: Bell, fallbackRoles: role, badge: badgeCounts?.unreadNotifs ? formatUnreadCount(badgeCounts.unreadNotifs) : undefined, badgeTone: 'alert' },
      { id: 'profile', label: 'Hồ sơ cá nhân', icon: UserCircle, permissions: ['iam.profile.read', 'iam.profile.write'] },
    ] },
  ];
  return <WorkspaceSidebar workspace="officer" subtitle="Cán bộ Một cửa" activeSection={activeSection} groups={groups} onSelectSection={onSelectSection} isOpen={isOpen} onClose={onClose} isCompact={isCompact} />;
}

export function UnifiedProcedureSidebar({ currentSection, onSelectSection, isOpenMobile, onCloseMobile, isCollapsedDesktop }: CommonProps<ProcedureNavSection> & { publishedCount?: number; activeFormsCount?: number; onToggleCollapseDesktop?: () => void }) {
  const role = ['PROCEDURE_MANAGER', 'IT_ADMIN'];
  const groups: WorkspaceNavGroup<ProcedureNavSection>[] = [
    { title: 'Tổng quan', items: [{ id: 'dashboard', label: 'Tổng quan', icon: House, permissions: ['procedure.', 'document.templates.manage'], fallbackRoles: role }] },
    { title: 'Thủ tục hành chính', items: [
      { id: 'procedures', label: 'Danh sách thủ tục', icon: ClipboardText, permissions: ['procedure.read', 'procedure.create', 'procedure.update', 'procedure.publish', 'procedure.status'] },
      { id: 'drafts', label: 'PDF và bản nháp', icon: FilePdf, permissions: ['procedure.drafts.'] }, { id: 'categories', label: 'Danh mục thủ tục', icon: FolderSimple, permissions: ['procedure.categories.manage'] },
    ] },
    { title: 'Biểu mẫu', items: [
      { id: 'forms', label: 'Danh sách biểu mẫu', icon: FileText, permissions: ['document.templates.read', 'document.templates.manage'] },
    ] },
    { title: 'Kiến thức AI', items: [{ id: 'ai-knowledge', label: 'Dữ liệu kiến thức AI', icon: Brain, permissions: ['knowledge.manage'] }] },
    { title: 'Tài khoản', items: [{ id: 'profile', label: 'Hồ sơ cá nhân', icon: UserCircle, permissions: ['iam.profile.read', 'iam.profile.write'] }] },
  ];
  return <WorkspaceSidebar workspace="procedure-manager" subtitle="Quản lý thủ tục" activeSection={currentSection} groups={groups} onSelectSection={onSelectSection} isOpen={isOpenMobile} onClose={onCloseMobile} isCompact={isCollapsedDesktop} />;
}
