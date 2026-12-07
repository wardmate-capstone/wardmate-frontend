# Bàn giao FE — 07/12/2026 (Lịch làm việc, Xin nghỉ theo ca & Thống kê lịch nghỉ)

Người nhận: nhóm FE. Backend đã cập nhật xong trong mã nguồn trên nhánh `kha` (mã tham chiếu `STAFFING-LEAVE-AND-SHIFT-RULES-1207`); trước khi test trên môi trường cloud cần chạy SQL migration [workflow-shift-leave-requests.sql](docs/sql/workflow-shift-leave-requests.sql) và deploy lại `wardmate-application-workflow` + `wardmate-analytics-system`.

| # | Việc | Màn hình / File FE liên quan | Mức |
|---|---|---|---|
| 1 | Validation xếp ca `>= 8 giờ/ngày` và `<= 48 giờ/tuần` | `MonthlyScheduleView.tsx` (`DayEditor`), xử lý lỗi tạo ca | Quan trọng |
| 2 | Đổi `/api/v1/staffing/shift-change-requests` thành xin nghỉ theo ca + cán bộ tự hủy `PENDING` | `workSchedules.ts`, `MonthlyScheduleView.tsx`, `ShiftChangesView.tsx`, `StaffingView.tsx` | **Breaking change** |
| 3 | Bổ sung màn hình/tab Thống kê lịch nghỉ theo tháng & theo năm | `staffing.ts` (hoặc `workSchedules.ts`), `LeaveRequestsView.tsx` / `StaffingView.tsx` | Tính năng mới |

---

## 1. Validation giờ ca làm: đủ 8 giờ/ngày và tối đa 48 giờ/tuần

### Quy tắc ở Backend
Tính theo **giờ Việt Nam (`UTC+07:00`)**, tuần từ **Thứ Hai đến Chủ Nhật**:
- **Ngày có ca làm:** mọi ngày mà Manager **thêm hoặc sửa ca** (còn ít nhất 1 ca hoạt động) phải có tổng thời lượng các ca trong ngày đó **`>= 8 giờ`** (ví dụ: 1 ca `07:30–16:30` = 9h hoặc 2 ca `08:00–12:00` + `13:00–17:00` = 8h). Nếu xóa sạch toàn bộ ca trong ngày (0 ca) thì vẫn hợp lệ (ngày nghỉ).
- **Tổng giờ trong tuần:** tổng thời lượng ca hoạt động trong mỗi tuần (bao gồm cả ca ở tuần giao thoa sang tháng trước/tháng sau) phải **`<= 48 giờ`**.
- **Ngoại lệ giữ nguyên ngày cũ:** các ngày không bị chỉnh sửa so với lịch chính thức hiện có không bị kiểm tra lại 8h/ngày (nhằm giữ nguyên ca quá khứ và không làm lỗi ngày có ca đã được duyệt nghỉ phép).

### Phản hồi lỗi BE trả về để FE hiển thị
1. **`POST /api/v1/staffing/shifts`** (nếu có gọi thêm ca lẻ):
   - Thiếu 8h/ngày → HTTP **`400`** `code: "staffing.daily_hours_insufficient"`, `title: "Tổng thời lượng ca làm trong ngày dd/MM/yyyy phải đạt ít nhất 8 giờ."`
   - Vượt 48h/tuần → HTTP **`400`** `code: "staffing.weekly_hours_exceeded"`, `title: "Tổng thời lượng ca làm trong tuần từ dd/MM/yyyy đến dd/MM/yyyy không được vượt quá 48 giờ."`
2. **`GET /schedules/{month}/preview`**, **`PUT /schedules/{month}/draft`**, **`POST /schedules/{month}/publish`**:
   - `Preview`: các mã vi phạm nằm trong mảng `conflicts`.
   - `Draft` / `Publish`: HTTP **`409`** `code: "schedule.conflicts"`, trường `missingItems` chứa các chuỗi:
     - `DAILY_HOURS_INSUFFICIENT:{officerId}:{yyyy-MM-dd}`
     - `WEEKLY_HOURS_EXCEEDED:{officerId}:{weekStart yyyy-MM-dd}`

### Việc FE nên làm
- Trong `DayEditor` (`MonthlyScheduleView.tsx`): khi ngày vẫn còn ít nhất 1 dòng ca (chưa xóa hết ca của ngày đó), kiểm tra tổng giờ trong ngày `>= 8` và báo rõ cho Manager ngay trước khi áp dụng; khi người dùng xóa sạch hết ca (0 dòng) thì cho phép lưu như ngày nghỉ.
- Khi nhận `409 schedule.conflicts` có tiền tố `DAILY_HOURS_INSUFFICIENT:` hoặc `WEEKLY_HOURS_EXCEEDED:`, map sang thông báo tiếng Việt thân thiện kèm tên cán bộ/ngày/tuần (giữ nguyên dữ liệu đang soạn để Manager chỉnh tiếp).

---

## 2. Đổi `api/v1/staffing/shift-change-requests` thành "Xin nghỉ theo ca làm trong ngày"

> **Breaking change:** Request body của `POST /api/v1/staffing/shift-change-requests` đã bỏ `startsAt` / `endsAt`; cán bộ không cần điền/upload file Word và có thể tự hủy đơn khi đang `PENDING`.

### Chi tiết 3 endpoint (giữ nguyên route `/api/v1/staffing/shift-change-requests`)

1. **`GET /api/v1/staffing/shift-change-requests?page=1&pageSize=20&status=...`**
   - Tham số `status` (tùy chọn): `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`.
   - Quyền: `workflow.staffing.read` (Manager xem toàn phường; Cán bộ chỉ xem của mình).
   - Item trả về (`ShiftChangeRequest`): thêm 2 trường tùy chọn `createdAtUtc` (`string | null`) và `leaveId` (`string | null` — có giá trị khi Manager đã `APPROVED`); `status` có thêm `'CANCELLED'`.

   ```json
   {
     "items": [
       {
         "id": "uuid",
         "shiftId": "uuid",
         "officerId": "uuid",
         "wardCode": "W01",
         "originalStart": "2026-12-10T01:00:00Z",
         "originalEnd": "2026-12-10T05:00:00Z",
         "originalVersion": 1,
         "proposedStart": "2026-12-10T01:00:00Z",
         "proposedEnd": "2026-12-10T05:00:00Z",
         "reason": "Có việc gia đình buổi sáng",
         "status": "PENDING",
         "createdAtUtc": "2026-12-07T01:00:00Z",
         "leaveId": null,
         "decidedBy": null,
         "decidedAtUtc": null,
         "decisionReason": null
       }
     ],
     "page": 1,
     "pageSize": 20,
     "total": 1
   }
   ```

2. **`POST /api/v1/staffing/shift-change-requests` (Cán bộ gửi đơn xin nghỉ theo ca)**
   - Quyền: `FRONT_DESK_OFFICER` có `workflow.leave.request`. Không bị chặn bởi `wordRequired`.
   - **Body mới:**
     ```json
     {
       "shiftId": "uuid-ca-lam",
       "expectedVersion": 1,
       "reason": "Lý do xin nghỉ ca làm"
     }
     ```
   - Trả về `200 OK` (`ShiftChangeRequest` với `status: "PENDING"`).
   - Lỗi: `400` thiếu `shiftId`/lý do; `404` không tìm thấy ca của mình; `409 schedule.changed` nếu ca đã hủy/đã bắt đầu/sai `expectedVersion`/đã có đơn `PENDING` cho ca đó hoặc đã trùng khoảng thời gian với đơn `OfficerLeave` đang `PENDING`/`APPROVED`.

3. **`POST /api/v1/staffing/shift-change-requests/{id}/decision`**
   - Quyền: `workflow.staffing.decide` (giống luồng `leaves/{id}/decision`):
     - **Manager:** gửi `{ "decision": "APPROVED" | "REJECTED", "reason": "..." }`.
     - **Cán bộ (chủ đơn):** chỉ được gửi `{ "decision": "CANCELLED", "reason": "..." }` khi đơn còn `PENDING`.
   - **Hành vi khi Manager duyệt `APPROVED`:** BE tự động thực hiện đồng bộ cả 2 bên trong cùng giao dịch:
     1. Hủy ca làm tương ứng (`CancelledAtUtc`, `Version++`).
     2. Tạo một bản ghi `OfficerLeave` trạng thái `APPROVED` đúng bằng khung giờ ca (`leaveId` được gắn lên kết quả trả về) để hiển thị trên lịch tháng và cộng vào thống kê nghỉ phép.
   - Khi Cán bộ `CANCELLED` hoặc Manager `REJECTED`: ca làm vẫn giữ nguyên.

### Việc FE cần cập nhật
- **`src/lib/api/workSchedules.ts`:**
  - Cập nhật `changeSchema`: thêm `createdAtUtc: time.nullish()`, `leaveId: guid.nullish()`, đổi `status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])`.
  - Cập nhật `changes(page, status?, signal?)` (hỗ trợ lọc `status` nếu dùng).
  - Cập nhật `requestChange(input: { shiftId: string; expectedVersion: number; reason: string })` — bỏ `startsAt`/`endsAt`.
  - Cập nhật `decideChange(id, decision: 'APPROVED' | 'REJECTED' | 'CANCELLED', text)`.
- **Giao diện (`StaffingView.tsx`, `MonthlyScheduleView.tsx`, `ShiftChangesView.tsx`):**
  - Đổi nhãn nút/tab từ *"Đề nghị đổi giờ ca"* / *"Yêu cầu đổi ca"* sang *"Xin nghỉ theo ca"* / *"Yêu cầu nghỉ theo ca"*.
  - Trong modal `RequestShiftChange`: bỏ 2 ô chọn giờ bắt đầu/kết thúc, chỉ hiển thị thông tin ca gốc (`StaffPeriod`) và ô nhập **Lý do xin nghỉ**.
  - Trong `ShiftChangesView`: với `item.status === 'PENDING'` của chính Cán bộ đang đăng nhập (`!manager && can('workflow.leave.request')`), hiển thị thêm nút **"Hủy yêu cầu"** nhập lý do và gọi `decideChange(item.id, 'CANCELLED', reason)`.
  - Sau khi `decideChange` thành công (`APPROVED`), nhớ `invalidateQueries` cả `month`, `month-list`, `ward-shifts`, `leaves`, `shift-changes`, `leave-statistics` để lịch và thống kê đồng bộ ngay.

---

## 3. API mới: Thống kê lịch nghỉ của cán bộ theo tháng và theo năm

- **Method & Route:** `GET /api/v1/staffing/leaves/statistics`
- **Quyền:** `workflow.staffing.read` (cả `MANAGER` và `FRONT_DESK_OFFICER`).
- **Query params:**
  - `year` (bắt buộc): số nguyên `2000..2100`.
  - `month` (tùy chọn): số nguyên `1..12`. Truyền để lấy thống kê **theo tháng**; bỏ trống để lấy thống kê **cả năm**.
  - `officerId` (tùy chọn, `Guid`):
    - **Manager:** bỏ trống để lấy toàn bộ cán bộ trong phường; truyền `officerId` để xem riêng 1 cán bộ thuộc phường.
    - **Cán bộ:** bỏ trống (hoặc truyền đúng ID của mình); truyền ID người khác sẽ bị chặn **`403 staffing.forbidden`**.

### Cấu trúc Response `200 OK` (`LeaveStatisticsView`)

- **Khi xem theo năm (`?year=2026`):** `month` là `null`, `monthlyBreakdown` có đủ 12 phần tử (`month: 1..12`):
  ```json
  {
    "year": 2026,
    "month": null,
    "wardCode": "W01",
    "totals": {
      "totalRequests": 5,
      "approvedRequests": 3,
      "pendingRequests": 1,
      "rejectedRequests": 1,
      "cancelledRequests": 0,
      "approvedDays": 3,
      "approvedHours": 41
    },
    "byOfficer": [
      {
        "officerId": "uuid",
        "fullName": "Nguyễn Văn A",
        "totalRequests": 3,
        "approvedRequests": 3,
        "pendingRequests": 0,
        "rejectedRequests": 0,
        "cancelledRequests": 0,
        "approvedDays": 3,
        "approvedHours": 41
      }
    ],
    "monthlyBreakdown": [
      {
        "month": 1,
        "totalRequests": 1,
        "approvedRequests": 1,
        "pendingRequests": 0,
        "rejectedRequests": 0,
        "cancelledRequests": 0,
        "approvedDays": 1,
        "approvedHours": 16
      }
      // ... đủ từ tháng 1 đến tháng 12
    ]
  }
  ```
- **Khi xem theo tháng (`?year=2026&month=12`):** `month` là `12`, `monthlyBreakdown` trả mảng rỗng `[]`, `totals` và `byOfficer` chỉ tính phần giao với tháng 12 (`UTC+07:00`).

### Mã lỗi có thể gặp
- `400 staffing.invalid_period`: `year` ngoài `2000..2100` hoặc `month` ngoài `1..12`.
- `403 staffing.forbidden`: cán bộ truyền `officerId` của người khác hoặc thiếu quyền.
- `404 staffing.not_found`: Manager lọc `officerId` không thuộc phường.
- `503 staffing.iam_unavailable`: không lấy được danh sách cán bộ từ IAM.

### Gợi ý UI cho FE
- Thêm chế độ xem **"Thống kê nghỉ phép"** trong khu vực Lịch & Nghỉ phép (`StaffingView` / `LeaveRequestsView`) cho cả Manager và Cán bộ:
  - Bộ lọc: chọn **Năm** (`2025`, `2026`, ...), chọn **Kỳ** (*Cả năm* hoặc *Tháng 1..12*), và dropdown **Cán bộ** (chỉ hiện với Manager).
  - Hiển thị thẻ tổng hợp: Số đơn đã duyệt, Tổng số ngày nghỉ đã duyệt, Tổng số giờ nghỉ, Số đơn đang chờ / bị từ chối.
  - Nếu xem **Cả năm**: vẽ bảng hoặc biểu đồ 12 tháng từ `monthlyBreakdown`.
  - Nếu là **Manager** (chọn tất cả cán bộ): hiển thị bảng chi tiết từng cán bộ từ `byOfficer` (lưu ý nếu `fullName` null do tài khoản cũ/đã xóa thì fallback về `officerId` hoặc danh bạ hiện tại).

---

## Kiểm tra nhanh sau khi FE cập nhật
1. **Xếp ca:** thử xếp 1 ca 4 tiếng riêng lẻ trong ngày trống → báo lỗi chưa đủ 8 tiếng; xếp 2 ca sáng 4h + chiều 4h trong cùng ngày → lưu/công bố thành công; xếp 6 ngày x 9h = 54h trong cùng 1 tuần → bị chặn vượt 48h/tuần.
2. **Xin nghỉ theo ca:** cán bộ mở ngày có ca tương lai → gửi xin nghỉ ca chỉ nhập lý do → vào danh sách thử tự hủy (`CANCELLED`) → ca làm vẫn còn; gửi lại đơn khác và đăng nhập Manager bấm duyệt (`APPROVED`) → ca đó biến mất khỏi lịch hoạt động (hiển thị đã hủy ở Lịch toàn phường) và xuất hiện nghỉ phép đã duyệt; thử chỉnh ca ngày khác trong cùng tháng → vẫn lưu/công bố bình thường.
3. **Thống kê nghỉ phép:** cán bộ xem theo tháng và theo năm của chính mình (cộng cả đơn nghỉ thường lẫn đơn xin nghỉ theo ca đã duyệt); Manager xem được tất cả cán bộ trong phường theo tháng và biểu đồ/bảng 12 tháng theo năm.

Chi tiết hợp đồng API: [docs/api-guide.md](docs/api-guide.md); quy tắc nghiệp vụ: [docs/system-constraints.md](docs/system-constraints.md) (`WF-WS-03`, `WF-WS-04`, `WF-WS-09`, `WF-WS-10`).
