import { StaffingView } from '@/components/staffing/StaffingView';
import '@/styles/workspace-ui.css';
import { formatDate } from '@/lib/dateFormat';
import { CalendarClosuresView } from '@/components/staffing/CalendarClosuresView';
import { HolidayLoginNotice } from '@/components/staffing/HolidayLoginNotice';
import { LoginNotificationToast } from '@/components/notifications/LoginNotificationToast';
import { ManagerPendingLeaveWatcher } from '@/components/notifications/ManagerPendingLeaveWatcher';
import { ConsultationsView } from '@/components/staffing/ConsultationsView';
import { DispatchView } from '@/components/staffing/DispatchView';
import React, { useState, useEffect, useCallback } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { UnifiedManagerSidebar as ManagerSidebar } from '@/components/layout/RoleWorkspaceSidebars';
import { ManagerHeader, managerSectionTitles } from './ManagerHeader';
import { ManagerProfilesView } from './views/ManagerProfilesView';
import { ManagerProfileDetailView } from './views/ManagerProfileDetailView';
import { ManagerSystemStatsView } from './views/ManagerSystemStatsView';
import { ManagerFeedbackView } from './views/ManagerFeedbackView';
import { ManagerOverviewView } from './views/ManagerOverviewView';
import { ManagerApplicationsView } from './views/ManagerApplicationsView';
import { workflowApi } from '@/lib/api/workflow';
import { UNKNOWN_CATEGORY_LABEL } from '@/lib/api/workflowAdapters';
import { UnifiedSelfProfileView } from '@/components/profile/UnifiedSelfProfileView';
import { ManagerProfileItem, ManagerSectionId } from './types';
import { toast } from '@/components/ui/Toast';
import {
  getManagerOfficers,
  getAdminProfile,
  saveAdminProfile,
  deleteAdminProfile,
  updateAccountStatus,
  assignOfficerCategories,
  authErrorMessage,
  officerCategoryError,
} from '@/lib/api';
import { procedureApi, type Category } from '@/lib/api/procedures';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useAuthStore } from '@/stores/authStore';
import { getGreeting } from '@/lib/utils';

// M-09: mục đang mở nằm trên URL (?section=) để chia sẻ, đánh dấu và dùng nút Back.
const MANAGER_SECTIONS: ManagerSectionId[] = ['overview', 'dispatch', 'applications', 'shifts', 'closures', 'leaves', 'consultations', 'stats-procedures', 'profiles', 'feedback-reports', 'profile'];
const isManagerSection = (value: string | null): value is ManagerSectionId => Boolean(value && (MANAGER_SECTIONS as string[]).includes(value));

export const ManagerPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [currentSection, setCurrentSectionState] = useState<ManagerSectionId>(() => {
    const section = searchParams.get('section');
    return isManagerSection(section) ? section : 'overview';
  });
  const setCurrentSection = (section: ManagerSectionId) => {
    setCurrentSectionState(section);
    if (searchParams.get('section') === section && !searchParams.has('applicationId')) return;
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('section', section);
      next.delete('applicationId');
      if (prev.get('section') !== section && next.get('view') === 'changes') next.delete('view');
      return next;
    });
  };
  useEffect(() => {
    const section = searchParams.get('section');
    if (isManagerSection(section)) setCurrentSectionState(section);
  }, [location.key, searchParams]);
  const [isOpenMobile, setIsOpenMobile] = useState(false);
  const [isCollapsedDesktop, setIsCollapsedDesktop] = useState(false);
  const { profile } = useUserProfile();
  const user = useAuthStore((s) => s.user);
  const managerName = profile?.fullName?.trim() || user?.username || 'Quản lý cán bộ';

  // Quản lý danh sách hồ sơ công dân & xem chi tiết từ API 60
  const [profiles, setProfiles] = useState<ManagerProfileItem[]>([]);
  const [profilesPage, setProfilesPage] = useState(1);
  const [profilesTotal, setProfilesTotal] = useState(0);
  const [selectedProfile, setSelectedProfile] = useState<ManagerProfileItem | null>(null);
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(false);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [officerSearch, setOfficerSearch] = useState('');
  const [assignedCategory, setAssignedCategory] = useState<number>();
  const [categories, setCategories] = useState<Category[]>([]);

  const fetchProfiles = useCallback(async (page: number) => {
    setIsLoadingProfiles(true);
    setProfilesError(null);
    try {
      const data = await getManagerOfficers({
        page,
        pageSize: 20,
        search: officerSearch.trim().replace(/^@+/, '') || undefined,
        assignedCategory,
      });
      setProfilesTotal(data.total);
      const items: ManagerProfileItem[] = data.items.map((p) => ({
        userId: p.id,
        username: p.username,
        email: p.email,
        fullName: p.fullName || p.username,
        identityNumber: p.identityNumber || '',
        phoneNumber: '',
        dateOfBirth: '',
        gender: '',
        permanentAddress: '',
        temporaryAddress: '',
        isActive: p.isActive,
        wardCode: p.wardCode || undefined,
        roles: p.roles,
        assignedCategories: p.assignedCategories,
        hasProfile: Boolean(p.fullName || p.identityNumber),
      }));
      setProfiles(items);
    } catch (err: unknown) {
      const msg = authErrorMessage(err);
      setProfilesError(msg);
      toast.error(`Không thể tải dữ liệu hồ sơ: ${msg}`);
    } finally {
      setIsLoadingProfiles(false);
    }
  }, [assignedCategory, officerSearch]);

  useEffect(() => {
    if (currentSection === 'profiles') {
      void fetchProfiles(profilesPage);
    }
  }, [currentSection, profilesPage, fetchProfiles]);
  useEffect(() => {
    if (currentSection === 'profiles') {
      void procedureApi.categories().then(setCategories).catch(() => setCategories([]));
    }
  }, [currentSection]);

  const handleAssignCategories = async (item: ManagerProfileItem, values: number[]) => {
    try {
      await assignOfficerCategories(item.userId, values);
      setProfiles((current) => current.map((profile) =>
        profile.userId === item.userId ? { ...profile, assignedCategories: values } : profile
      ));
      toast.success(`Đã cập nhật lĩnh vực phụ trách của ${item.fullName}.`);
    } catch (err) {
      toast.error(officerCategoryError(err));
      throw err;
    }
  };

  const handleSaveProfile = async (profile: ManagerProfileItem) => {
    if (profile.userId) {
      try {
        const updated = await saveAdminProfile(profile.userId, {
          fullName: profile.fullName,
          identityNumber: profile.identityNumber || null,
          phoneNumber: profile.phoneNumber || null,
          dateOfBirth: (profile.dateOfBirth || null) as unknown as import('@/types/profile').ProfileInput['dateOfBirth'],
          gender: profile.gender || null,
          permanentAddress: profile.permanentAddress || null,
          temporaryAddress: profile.temporaryAddress || null,
        });

        const merged: ManagerProfileItem = {
          ...profile,
          fullName: updated.fullName,
          identityNumber: updated.identityNumber || '',
          phoneNumber: updated.phoneNumber || '',
          dateOfBirth: updated.dateOfBirth || '',
          gender: (updated.gender === 'Nam' || updated.gender === 'Nữ' || updated.gender === 'Khác' ? updated.gender : ''),
          permanentAddress: updated.permanentAddress || '',
          temporaryAddress: updated.temporaryAddress || '',
        };

        setProfiles((prev) =>
          prev.map((p) => (p.userId === profile.userId ? merged : p))
        );

        if (selectedProfile && selectedProfile.userId === profile.userId) {
          setSelectedProfile(merged);
        }

        toast.success(`Đã cập nhật hồ sơ công dân ${merged.fullName} thành công.`);
      } catch (err: unknown) {
        const msg = authErrorMessage(err);
        toast.error(`Cập nhật hồ sơ thất bại: ${msg}`);
        throw err;
      }
    } else {
      // Trường hợp profile chưa gắn userId
      setProfiles((prev) => {
        const idx = prev.findIndex((p) => p.identityNumber === profile.identityNumber);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = profile;
          return next;
        }
        return [profile, ...prev];
      });

      if (selectedProfile && selectedProfile.identityNumber === profile.identityNumber) {
        setSelectedProfile(profile);
      }

      toast.success(`Đã lưu thông tin hồ sơ công dân ${profile.fullName}.`);
    }
  };

  const handleDeleteProfile = async (userId: string) => {
    try {
      await deleteAdminProfile(userId);
      setProfiles((prev) =>
        prev.map((p) =>
          p.userId === userId
            ? { ...p, hasProfile: false, identityNumber: '', fullName: p.username || '' }
            : p
        )
      );
      if (selectedProfile?.userId === userId) {
        setSelectedProfile((prev) =>
          prev
            ? { ...prev, hasProfile: false, identityNumber: '', fullName: prev.username || '' }
            : null
        );
      }
      toast.success('Đã xóa dữ liệu hồ sơ cá nhân của cán bộ thành công.');
      void fetchProfiles(profilesPage);
    } catch (err: unknown) {
      toast.error(authErrorMessage(err));
      throw err;
    }
  };

  const handleToggleAccountStatus = async (item: ManagerProfileItem) => {
    const newStatus = !(item.isActive ?? true);
    try {
      await updateAccountStatus(item.userId, newStatus);
      setProfiles((prev) =>
        prev.map((p) => (p.userId === item.userId ? { ...p, isActive: newStatus } : p))
      );
      toast.success(
        newStatus
          ? `Đã kích hoạt tài khoản cán bộ ${item.fullName}.`
          : `Đã tạm khóa tài khoản cán bộ ${item.fullName}.`
      );
    } catch (err: unknown) {
      toast.error(authErrorMessage(err));
    }
  };

  // Hồ sơ cán bộ đang/đã phụ trách theo phân công hiện tại (BE lọc assignee={id}, chỉ Manager).
  const loadDossierHistory = async (userId: string) => {
    try {
      const page = await workflowApi.listOfficerApplications({ assignee: userId, page: 1, pageSize: 20, sort: '-submittedAt' });
      const dossierHistory: NonNullable<ManagerProfileItem['dossierHistory']> = (page.items ?? []).map((a) => ({
        code: a.applicationCode || `HS-${a.id.slice(0, 8).toUpperCase()}`,
        procedureName: a.procedureTitle || 'Thủ tục hành chính',
        field: a.categoryName?.trim() || UNKNOWN_CATEGORY_LABEL,
        submittedAt: a.submittedAt ? formatDate(a.submittedAt) : '—',
        status: a.status === 'DOCUMENTS_READY' || a.status === 'OFFICIALLY_RECEIVED'
          ? 'Đã hoàn thành'
          : a.status === 'NEED_REVISION' ? 'Cần bổ sung' : 'Đang xử lý',
        officer: a.assignedOfficerName?.trim() || '',
      }));
      setSelectedProfile((prev) => (prev && prev.userId === userId ? { ...prev, dossierHistory } : prev));
    } catch {
      // Lịch sử là thông tin phụ; lỗi không chặn xem hồ sơ cán bộ.
    }
  };

  const handleSelectProfile = async (item: ManagerProfileItem) => {
    setSelectedProfile(item);
    if (item.userId) void loadDossierHistory(item.userId);
    if (item.userId) {
      try {
        const fresh = await getAdminProfile(item.userId);
        setSelectedProfile((prev) =>
          prev && prev.userId === item.userId
            ? {
                ...prev,
                fullName: fresh.fullName,
                identityNumber: fresh.identityNumber || '',
                phoneNumber: fresh.phoneNumber || '',
                dateOfBirth: fresh.dateOfBirth || '',
                gender: (fresh.gender === 'Nam' || fresh.gender === 'Nữ' || fresh.gender === 'Khác' ? fresh.gender : ''),
                permanentAddress: fresh.permanentAddress || '',
                temporaryAddress: fresh.temporaryAddress || '',
              }
            : prev
        );
      } catch {
        // Giữ thông tin đã có từ danh sách
      }
    }
  };

  const currentMeta = managerSectionTitles[currentSection] || {
    title: 'Quản lý Điều hành',
    subtitle: '',
  };

  return (
    <div className="admin-layout manager-layout">
      <a href="#manager-main" className="skip-link">
        Đến nội dung chính
      </a>

      {/* Sidebar điều hướng */}
      <ManagerSidebar
        currentSection={currentSection}
        onSelectSection={(sec) => {
          setCurrentSection(sec);
          setSelectedProfile(null);
        }}
        isOpenMobile={isOpenMobile}
        onCloseMobile={() => setIsOpenMobile(false)}
        isCollapsedDesktop={isCollapsedDesktop}
        onToggleCollapseDesktop={() => setIsCollapsedDesktop(!isCollapsedDesktop)}
        profilesCount={profiles.length}
      />

      {/* Vùng nội dung chính */}
      <div className={`admin-workspace ${isCollapsedDesktop ? 'is-sidebar-collapsed' : ''}`}>
        <ManagerHeader
          currentSection={currentSection}
          onOpenMobileSidebar={() => setIsOpenMobile(true)}
          isCollapsedDesktop={isCollapsedDesktop}
          onToggleCollapseDesktop={() => setIsCollapsedDesktop(!isCollapsedDesktop)}
        />

        <main id="manager-main" className="admin-main" tabIndex={-1}>
          <HolidayLoginNotice workspace="manager" />
          <LoginNotificationToast workspace="manager" />
          <ManagerPendingLeaveWatcher />
          {/* Page Heading (Ẩn khi đang xem chi tiết công dân hoặc xem hồ sơ cá nhân vì view chi tiết có header riêng) */}
          {!selectedProfile && currentSection !== 'profile' && (
            <div className="admin-page-heading mb-6">
              <div>
                <h1>{currentMeta.title}</h1>
                {currentSection === 'overview' ? (
                  <p>{getGreeting()}, {managerName}</p>
                ) : currentMeta.subtitle && <p>{currentMeta.subtitle}</p>}
              </div>
            </div>
          )}

          {/* Dynamic Views */}
          {currentSection === 'overview' && <ManagerOverviewView onSelectSection={section => {
            setCurrentSection(section);
            setSelectedProfile(null);
          }} />}
          {currentSection === 'dispatch' && <DispatchView focusApplicationId={searchParams.get('applicationId')} />}
          {currentSection === 'shifts' && <StaffingView mode="shifts" />}
          {currentSection === 'closures' && <CalendarClosuresView />}
          {currentSection === 'leaves' && <StaffingView mode="leaves" />}
          {currentSection === 'consultations' && <ConsultationsView />}
          {currentSection === 'applications' && <ManagerApplicationsView key={String(searchParams.get('overdue') === 'true')} initialOverdue={searchParams.get('overdue') === 'true'} />}
          {currentSection === 'profiles' && (
            selectedProfile ? (
              <ManagerProfileDetailView
                profile={selectedProfile}
                isFrontDesk={true}
                backLabel="Quay lại danh sách cán bộ Một cửa"
                onBack={() => setSelectedProfile(null)}
                onSave={async (p) => { await handleSaveProfile(p); }}
              />
            ) : (
              <ManagerProfilesView
                profiles={profiles}
                total={profilesTotal}
                page={profilesPage}
                pageSize={20}
                isLoading={isLoadingProfiles}
                error={profilesError}
                onRefresh={() => void fetchProfiles(profilesPage)}
                onPageChange={(p) => setProfilesPage(p)}
                search={officerSearch}
                onSearchChange={(value) => {
                  setProfilesPage(1);
                  setOfficerSearch(value);
                }}
                assignedCategory={assignedCategory}
                onAssignedCategoryChange={(value) => {
                  setProfilesPage(1);
                  setAssignedCategory(value);
                }}
                categories={categories}
                onAssignCategories={handleAssignCategories}
                onSaveProfile={handleSaveProfile}
                onDeleteProfile={handleDeleteProfile}
                onToggleStatus={handleToggleAccountStatus}
                onSelectProfile={handleSelectProfile}
                onFrontDeskCreated={() => void fetchProfiles(profilesPage)}
              />
            )
          )}

          {currentSection === 'stats-procedures' && <ManagerSystemStatsView section={currentSection} />}

          {currentSection === 'feedback-reports' && <ManagerFeedbackView section={currentSection} />}

          {currentSection === 'profile' && <UnifiedSelfProfileView />}
        </main>
      </div>
    </div>
  );
};
export default ManagerPage;
