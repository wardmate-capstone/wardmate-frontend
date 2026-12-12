# Bàn giao Backend → Frontend: Thông báo ngày nghỉ khi đăng nhập, Hạn mức ngày nghỉ 2 cấp & Quy tắc 2 ca / 0.5 ngày

- **Ngày cập nhật:** 11/12/2026 (`23:25 Asia/Saigon`)
- **Nhánh / Commit đã deploy:** `kha` (`616ba07`)
- **Môi trường đã cập nhật trên Azure (`rg-wardmate`):**
  - `wardmate-analytics-system` → tag `analytics-20261211-01` (`sha256:2f300f9c6cf5c4b353ced66229f8dc48ddce403af7f37279e9c60f1e9f2f32b5`), `/api/analytics-system/health/ready` → **HTTP `200 OK`** (`notifications-database`, `analytics-database`, `rabbitmq` đều `Healthy`).
  - `wardmate-application-workflow` → tag `workflow-20261211-01` (`sha256:bf36b7fa3732111bf20d27b6d1b07ff341492bad25cdd373d66bc4910f11d98c`), `/api/application-workflow/health/ready` → **HTTP `200 OK`** (`database: reachable`, `rabbitmq: connected`).
  - **Test mode lịch đã TẮT:** `Staffing__SkipShiftCheck = false` trên `wardmate-application-workflow--latest` (kiểm tra ca trực `NO_ACTIVE_SHIFT` khi phân công/điều phối hoạt động trở lại bình thường).
  - **SQL Database (`wardmate-db`):** Đã chạy migration `docs/sql/workflow-leave-quotas-and-holiday-notices.sql` trước khi rollout.

---

## 1. Thông báo ngày nghỉ lễ khi `MANAGER` / `FRONT_DESK_OFFICER` đăng nhập

### Endpoint mới
- **`GET /api/v1/staffing/closures/today?notifyInApp=true`**
- **Đối tượng gọi:** `MANAGER` và `FRONT_DESK_OFFICER` (quyền `workflow.staffing.read`), header `Cache-Control: no-store`.
- **Response `200 OK` (`TodayHolidayNotice`):**
  ```json
  {
    "date": "2026-12-11",
    "isHoliday": true,
    "notificationQueued": true,
    "message": "Hôm nay (11/12/2026) là ngày nghỉ lễ: ...",
    "closures": [
      {
        "id": "...",
        "wardCode": null,
        "date": "2026-12-11",
        "effectiveFromUtc": "...",
        "reason": "...",
        "cancelled": false
      }
    ]
  }
  ```
- **Hướng dẫn tích hợp FE:**
  1. Ngay sau khi `MANAGER` hoặc `FRONT_DESK_OFFICER` đăng nhập thành công (hoặc khi mount workspace lần đầu trong phiên), gọi `GET /api/v1/staffing/closures/today`.
  2. Nếu `isHoliday === true`: hiển thị banner/toast/modal bằng `message` và danh sách `closures`.
  3. Backend tự chống gửi trùng In-App notification (tối đa **1 thông báo/ngày/tài khoản** qua `holiday_login_notices` → RabbitMQ → `AnalyticsSystem` + SignalR `NotificationHub` tiêu đề `"Thông báo ngày nghỉ lễ hôm nay"`), nên F5 trình duyệt sẽ trả `notificationQueued: false` và không tạo rác trong chuông thông báo.

---

## 2. API Đặt hạn mức ngày nghỉ phép 2 cấp theo năm (`IT_ADMIN` → `MANAGER`)

### 2.1. Danh sách endpoint (`/api/v1/staffing/leave-quotas`)

| Role | Method & Route | Request Body / Query | Response `200 OK` |
|---|---|---|---|
| **IT Admin** (`workflow.calendar.manage`) | `GET /api/v1/staffing/leave-quotas/global?year=2026` | Query: `year` (`2000..2100`) | `LeaveQuotaPolicyView` hoặc `null` nếu năm đó chưa đặt |
| **IT Admin** (`workflow.calendar.manage`) | `PUT /api/v1/staffing/leave-quotas/global` | `{ "year": 2026, "maxMonthlyDays": 3.0, "maxYearlyDays": 12.0 }` | `LeaveQuotaPolicyView` |
| **Manager** (`workflow.staffing.manage`) | `GET /api/v1/staffing/leave-quotas/ward?year=2026&month=12` | Query: `year`, `month` (tùy chọn, mặc định tháng hiện tại UTC+7) | `WardLeaveQuotaOverview { year, month, wardCode, globalPolicy, wardPolicy, effectiveMonthlyDays, effectiveYearlyDays, officers[] }` |
| **Manager** (`workflow.staffing.manage`) | `PUT /api/v1/staffing/leave-quotas/ward` | `{ "year": 2026, "monthlyDays": 2.5, "yearlyDays": 10.0 }` | `LeaveQuotaPolicyView` |
| **Cán bộ / Manager** (`workflow.staffing.read`) | `GET /api/v1/staffing/leave-quotas/my?year=2026&month=12` | Query: `year`, `month` (tùy chọn) | `OfficerQuotaBalanceView` (hạn mức hiệu lực, đã duyệt, đang chờ, còn lại tháng & năm) |

### 2.2. Quy tắc nghiệp vụ & Mã lỗi `ProblemDetails` cần xử lý ở FE
- Số ngày nghỉ cho phép bước nhảy **`0.5`** (ví dụ `1.5`, `2.0`, `3.0`), `0 <= monthly <= 31`, `0 <= yearly <= 366`, và `monthly <= yearly`. Sai → `400 staffing.invalid_quota`.
- **Phân cấp Admin → Manager:**
  - Nếu `IT_ADMIN` chưa đặt trần năm đó mà `MANAGER` gọi `PUT /ward` → **`409 staffing.global_quota_required`**.
  - Nếu `MANAGER` đặt `monthlyDays > global.maxMonthlyDays` hoặc `yearlyDays > global.maxYearlyDays` → **`400 staffing.quota_exceeded_admin_limit`**.
  - Hạn mức hiệu lực luôn là `min(ward, global)` — nếu sau này Admin hạ trần thấp hơn mức Manager đã đặt thì hệ thống tự co về trần Admin.
- **Chặn ngay từ lúc gửi đơn nghỉ:**
  - Khi cán bộ gửi đơn ở bất kỳ luồng nào (`POST /api/v1/staffing/leaves`, `POST/PATCH/submit /api/v1/staffing/leave-drafts`, `POST /api/v1/staffing/shift-change-requests`), Backend cộng **đơn đã duyệt (`APPROVED`) + đơn đang chờ (`PENDING`) + đơn mới**.
  - Vượt hạn mức tháng hoặc năm hiệu lực → từ chối ngay **`400`** với `code = "staffing.quota_exceeded"` (`/leaves`), `"leave.quota_exceeded"` (`/leave-drafts`), hoặc `"schedule.quota_exceeded"` (`/shift-change-requests`).

---

## 3. Giới hạn tối đa 2 ca làm/ngày & Quy tắc tính nửa ngày / 1 ngày nghỉ (Có Breaking Change nhỏ)

1. **Giới hạn tối đa 2 ca/ngày/cán bộ:**
   - Áp dụng khi `MANAGER` xếp ca tại `POST /api/v1/staffing/shifts` (`400 staffing.daily_shift_limit_exceeded`), lưu mẫu tuần `PUT /api/v1/staffing/week-pattern` (`400 schedule.daily_shift_limit_exceeded`), và kiểm tra xung đột lịch tháng `GET /preview`, `PUT /draft`, `POST /publish` (mã conflict **`DAILY_SHIFT_LIMIT_EXCEEDED:{officerId}:{yyyy-MM-dd}`**).
2. **Quy tắc tính 0.5 ngày / 1.0 ngày nghỉ:**
   - Nếu trong 1 ngày cán bộ có **2 ca làm** mà xin nghỉ **1 ca** → tính **`0.5` ngày**; nghỉ cả 2 ca → tính **`1.0` ngày**.
   - Nếu trong 1 ngày cán bộ chỉ có **1 ca làm** mà xin nghỉ → tính **`1.0` ngày**.
3. **Lưu ý Breaking Change ở `GET /api/v1/staffing/leaves/statistics`:**
   - Trường **`approvedDays`** (trong `totals`, `byOfficer[]`, `monthlyBreakdown[]`) đã chuyển từ số nguyên `int` sang **số thực (`double`)** để hiển thị chính xác `0.5`, `1.5`, `2.5`... ngày nghỉ.
   - Đề xuất FE format hiển thị dạng `Number(item.approvedDays).toLocaleString("vi-VN", { maximumFractionDigits: 2 })` (ví dụ `1,5 ngày`).

---

## 4. Phạm vi kiểm thử
- Build & Unit test sau rebase (`616ba07`): **`dotnet build` 0 errors / 0 warnings**, **`dotnet test` 396/396 PASS** (mức unit test InMemory DB).
- Trên Azure sau deploy: Đã chạy SQL `workflow-leave-quotas-and-holiday-notices.sql` trên Supabase theo xác nhận chủ dự án; đã xác minh `/health/ready` HTTP `200` trên cả `AnalyticsSystem` và `ApplicationWorkflow`, `Staffing__SkipShiftCheck=false`, và routing `401` qua Gateway cho endpoint mới. Luồng E2E có đăng nhập bằng tài khoản `IT_ADMIN`/`MANAGER`/`FRONT_DESK_OFFICER` chờ FE/QA kiểm thử trực tiếp trên môi trường mới deploy.
