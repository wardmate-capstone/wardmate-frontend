# Bàn giao FE — API Xếp lịch hàng loạt cho cán bộ theo tháng (`BULK-SCHEDULE-1214`)

- **Ngày cập nhật & deploy:** `2026-12-14 18:47 (Asia/Saigon)`
- **Nhánh Git nguồn:** `kha` (commit `cd91ff7`)
- **Service đã deploy trên Azure:** `wardmate-application-workflow` (`workflow-20261214-01`, `/api/application-workflow/health/ready` → `200 Healthy`)
- **Base URL (Gateway Azure):** `https://wardmate-gateway.bravetree-f6485744.japaneast.azurecontainerapps.io`
- **Database / Migration:** Không có SQL hoặc migration mới.

---

## 1. Tóm tắt thay đổi dành cho FE

Thay vì FE phải hardcode giờ 2 ca (`07:30-11:30`, `13:00-17:00`) hoặc tự dựng mảng `slots` cho toàn bộ cán bộ rồi gọi `PUT /draft`, Backend đã bổ sung **1 API duy nhất** phục vụ cả bước **xem trước bảng thống kê trên modal** và nút **"Lưu bản nháp"**:

- **`POST /api/v1/staffing/schedules/bulk-assign`**
  - Quyền gọi: tài khoản `MANAGER` có quyền `workflow.staffing.manage`.
  - Hỗ trợ:
    1. **Chọn tháng theo năm** (`year`, `month`).
    2. **Tùy chỉnh thời gian 2 ca** trong ngày (`shifts`: đúng 2 ca, tổng 2 ca `>= 8 giờ/ngày`, không chồng chéo).
    3. **Chọn ngày trong tuần** (`daysOfWeek`, mặc định Thứ Hai–Thứ Sáu `[1, 2, 3, 4, 5]` theo `.NET DayOfWeek`).
    4. **Chọn tất cả cán bộ hoặc chọn một số cán bộ** (`applyToAllOfficers` + `officerIds`).
    5. **Hai chế độ `saveDraft: false | true`** (preview bảng tóm tắt hoặc lưu thẳng `DRAFT`).
    6. **Bảo toàn dữ liệu sẵn có:** giữ nguyên toàn bộ ca chính thức và các ca trong `DRAFT` hiện tại (nếu `baseFingerprint` còn khớp), chỉ điền thêm vào các ngày còn trống phù hợp (tự bỏ qua ngày đã có lịch, ngày nghỉ phép `APPROVED`, ngày lễ/đóng cửa, ngày quá khứ, hoặc tuần vượt trần `48 giờ`).
- Ngoài ra, Backend đã nâng trần giới hạn **từ `500` lên `2000` ca/tháng** cho cả `GET /schedules/{month}/preview`, `PUT /schedules/{month}/draft` và `POST /schedules/bulk-assign`.

---

## 2. Hợp đồng API chi tiết

### `POST /api/v1/staffing/schedules/bulk-assign`

#### Request Body

```json
{
  "year": 2026,
  "month": 12,
  "shifts": [
    { "start": "07:30", "end": "11:30" },
    { "start": "13:00", "end": "17:00" }
  ],
  "daysOfWeek": [1, 2, 3, 4, 5],
  "applyToAllOfficers": true,
  "officerIds": [],
  "saveDraft": false,
  "expectedVersion": 0,
  "baseFingerprint": null,
  "reason": "Xếp lịch hàng loạt tháng 12/2026"
}
```

| Trường | Bắt buộc | Quy tắc cho FE |
|---|---|---|
| `year` | Có | Số nguyên `2000..2099`. |
| `month` | Có | Số nguyên `1..12` (tính theo giờ Việt Nam `UTC+07:00`). |
| `shifts` | Có | Mảng **đúng 2 phần tử** `{ "start": "HH:mm", "end": "HH:mm" }`; mỗi ca `end > start`, không chồng chéo nhau và tổng thời lượng 2 ca `>= 8 giờ`. |
| `daysOfWeek` | Không | Mảng `.NET DayOfWeek` (`0` = Chủ nhật, `1..6` = Thứ Hai..Thứ Bảy). Bỏ trống/null mặc định `[1, 2, 3, 4, 5]`. |
| `applyToAllOfficers` | Không | `true` (hoặc bỏ trống cả `applyToAllOfficers` & `officerIds`): tự lấy toàn bộ cán bộ `FRONT_DESK_OFFICER` đang hoạt động của phường từ IAM. `false`: bắt buộc `officerIds` có ít nhất 1 phần tử. Nếu không truyền `applyToAllOfficers` nhưng có `officerIds` khác rỗng -> hiểu là chỉ xếp cho danh sách đó. |
| `officerIds` | Có điều kiện | Danh sách `Guid` các cán bộ được chọn (bắt buộc không rỗng khi `applyToAllOfficers: false`). |
| `saveDraft` | Không | Mặc định `false` (chỉ preview). Đặt `true` khi Manager bấm nút **"Lưu bản nháp"**. |
| `expectedVersion` | Khi `saveDraft=true` | Truyền `currentDraftVersion` (nhận được từ preview trước đó hoặc `draft?.version ?? 0` của `GET /schedules/{month}`). |
| `baseFingerprint` | Khuyến nghị khi `saveDraft=true` | Truyền `baseFingerprint` nhận được từ lần preview gần nhất để chống ghi đè nếu lịch chính thức vừa bị thay đổi. |
| `reason` | Không | Tối đa `2000` ký tự; bỏ trống khi lưu nháp BE tự gán `"Xếp lịch hàng loạt tháng MM/yyyy"`. |

#### Response `200 OK` (`BulkScheduleResult`)

```json
{
  "month": "2026-12-01",
  "baseFingerprint": "HEX_SHA256...",
  "currentDraftVersion": 1,
  "totalAddedDays": 44,
  "totalAddedShifts": 88,
  "officerSummaries": [
    {
      "officerId": "guid",
      "fullName": "Nguyen Van A",
      "addedDays": 22,
      "addedShifts": 44,
      "skippedDays": 0,
      "statusText": "Đã xếp 22 ngày (44 ca)"
    }
  ],
  "slots": [
    {
      "shiftId": "guid",
      "officerId": "guid",
      "startsAt": "2026-12-01T00:30:00+00:00",
      "endsAt": "2026-12-01T04:30:00+00:00",
      "shiftVersion": 0
    }
  ],
  "closures": ["2026-12-25"],
  "draft": null
}
```

- Khi `saveDraft: false`: `draft` là `null`. FE hiển thị bảng preview từ `officerSummaries` (`fullName`, `statusText`, `addedDays`, `addedShifts`) và disable nút **"Lưu bản nháp"** nếu `totalAddedShifts === 0`.
- Khi `saveDraft: true`: `draft` trả về object `MonthlyRevisionView` đã lưu (`status = "DRAFT"`), đồng thời `currentDraftVersion` tăng lên phiên bản mới. FE có thể gọi lại `GET /api/v1/staffing/schedules/{month}` hoặc cập nhật thẳng state nháp, sau đó Manager dùng `POST /api/v1/staffing/schedules/{month}/publish` để công bố chính thức.

---

## 3. Mã lỗi cần xử lý trên FE

| HTTP | Code | Ý nghĩa & gợi ý UI |
|---|---|---|
| `400` | `schedule.invalid_month`, `schedule.invalid_shifts`, `schedule.invalid_shift_time`, `schedule.shift_overlap`, `schedule.daily_hours_insufficient`, `schedule.invalid_days`, `schedule.no_officers_selected`, `schedule.invalid_officers`, `schedule.batch_limit` | Hiển thị `detail` / `title` từ ProblemDetails ngay trên modal (ví dụ tổng 2 ca chưa đủ 8 giờ, chưa chọn cán bộ nào khi bỏ tick tất cả, hoặc vượt quá `2000` ca/tháng). |
| `403` | `schedule.forbidden` | Chỉ Manager cùng phường mới được phép xếp lịch. |
| `409` | `schedule.changed` | Lịch chính thức hoặc `DRAFT` vừa thay đổi; gọi lại preview (`saveDraft: false`) để đồng bộ `expectedVersion` và `baseFingerprint`. |
| `409` | `schedule.no_slots_added` | Tất cả ngày hợp lệ của các cán bộ đã chọn đều bận/đã có lịch hoặc nghỉ, không có ca mới nào để lưu nháp. |
| `409` | `schedule.conflicts` | Bản `DRAFT` nền trước đó có xung đột giờ/ngày (kèm mảng `errors`); tải lại lịch tháng để chỉnh sửa. |
| `422` | `schedule.officer_ineligible` / `schedule.no_eligible_officers` | Có cán bộ không thuộc phường, ngưng hoạt động hoặc phường chưa có cán bộ đủ điều kiện. |
| `503` | `schedule.iam_unavailable` | Lỗi kết nối IAM khi lấy danh sách cán bộ; hiển thị lỗi tạm thời và không báo đã lưu. |

---

## 4. Phạm vi kiểm thử đã chạy

- **Unit tests (`WardMate.sln -c Release`):** Build `0 Warning(s), 0 Error(s)`; `417/417 PASS` (bao gồm 5 test mới trong `BulkMonthlyScheduleTests.cs`, chạy trên EF InMemory DB và fake IAM directory).
- **Azure verification:** Revision `wardmate-application-workflow--latest` (`Healthy`, `Running`), Gateway `/api/application-workflow/health/ready` trả `HTTP 200`, `POST /api/v1/staffing/schedules/bulk-assign` không token qua Gateway trả `HTTP 401`.
- **Chưa chạy tự động:** Luồng Manager có token thật end-to-end trên Azure UI (nhờ team FE test tích hợp trực tiếp).
