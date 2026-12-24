# Đề nghị BE: Sửa tên, ngừng hoạt động Phường / Xã theo 2 bước và cho Quản lý đóng hồ sơ

> **Trạng thái 23/12/2026: BE đã làm** (WARD-LIFECYCLE-1223, nhánh `kha`, **chưa deploy Azure**), theo bàn giao `fe-handoff-2026-12-23-ward-lifecycle.md`. Khác đề xuất: có thêm `GET .../deactivation-check` để xem trước; đường mở lại tên `reactivate`; công khai dùng `?includeInactive=true`. FE web và mobile đã nối (FE-WARD-LIFECYCLE-1223). Phần dưới giữ làm lịch sử.

| | |
|---|---|
| Ngày | 23/12/2026 |
| Mức độ | **Trung bình**: IT Admin chưa sửa được phường nhập sai tên, chưa bỏ được phường thử hoặc phường đã sáp nhập; hồ sơ người dân bỏ ngang không ai đóng được |
| Service cần sửa | **IAM** (phường), **ApplicationWorkflow** (chặn hồ sơ mới, đếm hồ sơ dở dang, Quản lý đóng hồ sơ) |
| Service có thể phải sửa | **AnalyticsSystem**: thông báo cho người dân khi hồ sơ bị đóng, nếu thông báo không tự sinh từ lịch sử hồ sơ |
| Service KHÔNG cần sửa | Catalog, DocumentForm, AIOCR, Gateway |
| Migration | IAM: thêm cột trạng thái cho bảng phường. IAM: thêm quyền mới (mục 6.4) |
| FE | Sẽ thêm nút **Sửa**, **Ngừng nhận hồ sơ mới**, **Ngừng hoạt động**, **Kích hoạt lại** cho IT Admin và nút **Đóng hồ sơ** cho Quản lý sau khi BE deploy |

---

## 1. Hiện trạng

### 1.1. Phường / Xã (IAM)

| API | Dùng để |
|---|---|
| `GET /api/v1/accounts/wards` | Danh sách cho trang quản trị |
| `GET /api/v1/wards` | Danh sách công khai (không cần đăng nhập) |
| `POST /api/v1/accounts/wards` | Thêm phường mới |
| `PUT /api/v1/accounts/{userId}/ward` | Gán phường cho tài khoản |

- Không có API sửa hay ngừng hoạt động phường.
- Bảng phường (`Ward`) chỉ có `Id`, `Code`, `Name`. Cột **Trạng thái** trên web đang hiện cố định "Hoạt động".
- Các phường thử (`TEST_A`, `TEST_B`, `TEST_C`) vẫn hiện cho người dân chọn khi lập hồ sơ.

### 1.2. Hủy hồ sơ (ApplicationWorkflow)

Đã kiểm tra code ngày 23/12/2026:

- Chỉ có `POST /api/v1/applications/{id}/cancel`, quyền `workflow.cancel` ("Hủy hồ sơ tiền kiểm của chính mình"), chỉ cấp cho vai trò có `workflow.submit` (người dân).
- `CancelApplicationHandler` khóa hồ sơ theo `user_id` của người gọi, chỉ cho hủy hồ sơ `DRAFT` hoặc `NEED_REVISION`, lý do ghi cố định "Công dân hủy hồ sơ tiền kiểm."
- Quản lý và cán bộ **không có cách nào đóng hồ sơ**. Quản lý chỉ phân công, chuyển cán bộ hoặc gỡ về hàng chờ.
- `REJECTED` còn trong code nhưng không còn thao tác nào chuyển sang.

Hậu quả: hồ sơ `NEED_REVISION` mà người dân không quay lại sẽ treo mãi. Nếu bắt phường hết hồ sơ dở dang mới được ngừng hoạt động, phường có thể không bao giờ đóng được.

## 2. Nguyên tắc

1. **Không cho đổi mã phường (`Code`)**. Workflow, Analytics và AIOCR lưu `WardCode` dạng chuỗi trong hồ sơ, ca làm, đơn nghỉ và thống kê. Chỉ cho sửa **tên**.
2. **Không xóa cứng**. Dòng phường vẫn giữ để hồ sơ, thống kê, mã QR và nhật ký cũ vẫn hiện đúng tên.
3. **Ngừng hoạt động theo 2 bước**, để cán bộ kịp xử lý nốt hồ sơ đang có:
   - **Bước 1 — Ngừng nhận hồ sơ mới**: người dân không chọn được phường, không gửi được hồ sơ mới. Cán bộ vẫn ở phường và xử lý tiếp. Người dân có hồ sơ chờ bổ sung vẫn gửi lại được.
   - **Bước 2 — Ngừng hoạt động hẳn**: chỉ khi phường không còn hồ sơ dở dang và không còn tài khoản đang hoạt động gán vào phường.
4. **Không tự chuyển hồ sơ sang phường khác**. Mã phường gắn với hồ sơ, lịch sử, thống kê, mã QR; phường mới có cán bộ, lĩnh vực và hạn xử lý khác.
5. Hồ sơ người dân bỏ ngang được **Quản lý đóng kèm lý do** (mục 6). Đây là tiền kiểm, không phải tiếp nhận chính thức, nên đóng hồ sơ không làm người dân mất quyền gì; họ chỉ cần lập hồ sơ mới ở phường thay thế.
6. Mọi bước đều **kích hoạt lại** được.

## 3. Trạng thái phường

Thêm vào bảng phường:

| Cột | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| `Status` | `varchar` | `ACTIVE` | `ACTIVE` / `NOT_ACCEPTING` / `INACTIVE`. Phường hiện có đều là `ACTIVE` sau migration |
| `StatusChangedAtUtc` | `DateTime?` | `null` | Thời điểm đổi trạng thái gần nhất |

| Trạng thái | Nhãn FE | Người dân lập / gửi hồ sơ mới | Gửi lại hồ sơ chờ bổ sung | Cán bộ xử lý | Gán tài khoản vào phường |
|---|---|---|---|---|---|
| `ACTIVE` | Hoạt động | Được | Được | Được | Được |
| `NOT_ACCEPTING` | Ngừng nhận hồ sơ mới | **Không** | Được | Được | Được |
| `INACTIVE` | Ngừng hoạt động | Không | Không còn hồ sơ nào để gửi lại | Không còn hồ sơ | **Không** |

Đổi `WardDto` thành `WardDto(Guid Id, string Code, string Name, string Status, DateTime? StatusChangedAtUtc)`.

Chuyển trạng thái hợp lệ:

```
ACTIVE ──stop-accepting──▶ NOT_ACCEPTING ──deactivate──▶ INACTIVE
   ▲                            │                            │
   └──────────reactivate────────┴────────────reactivate──────┘
```

Không cho `ACTIVE` → `INACTIVE` trực tiếp: phải qua bước 1.

## 4. API phường đề nghị (IAM)

Đều cần quyền như `POST /api/v1/accounts/wards` hiện tại: `RbacAdministratorRequirement` và `iam.wards.manage`.

### 4.1. Sửa tên phường

```
PUT /api/v1/accounts/wards/{wardId}
{ "name": "Phường Bến Nghé" }
```

- 200: trả `WardDto` mới.
- 400 `ward.invalid_name`: tên trống hoặc quá dài (cùng quy tắc với lúc tạo).
- 404 `ward.not_found`.
- 409 `ward.name_taken`: trùng tên với phường khác, không phân biệt hoa thường.
- Không nhận `code`. Gửi kèm `code` thì trả 400.

### 4.2. Bước 1 — Ngừng nhận hồ sơ mới

```
POST /api/v1/accounts/wards/{wardId}/stop-accepting
```

- 200: trả `WardDto` với `status = NOT_ACCEPTING`.
- 404 `ward.not_found`.
- 409 `ward.invalid_status`: phường đang `INACTIVE` (phải kích hoạt lại trước).
- Gọi lại khi đã `NOT_ACCEPTING` thì trả 200, không đổi gì.

### 4.3. Bước 2 — Ngừng hoạt động hẳn

```
POST /api/v1/accounts/wards/{wardId}/deactivate
```

- 200: trả `WardDto` với `status = INACTIVE`, kèm `documentsReadyCount` (mục dưới).
- 404 `ward.not_found`.
- 409 `ward.invalid_status`: phường đang `ACTIVE`, phải qua bước 1.
- 409 `ward.not_empty`: phường chưa đủ điều kiện. Trả kèm số lượng để FE báo cụ thể:

```json
{
  "code": "ward.not_empty",
  "activeStaffCount": 2,
  "openApplicationCount": 4,
  "documentsReadyCount": 1
}
```

Điều kiện để ngừng hoạt động:

| Điều kiện | Cách xử lý để đạt |
|---|---|
| `activeStaffCount = 0`: không còn tài khoản nội bộ **đang hoạt động** gán vào phường | **Không bắt buộc khóa**. Chuyển sang phường khác, bỏ gán phường (`PUT /api/v1/accounts/{userId}/ward` với `wardId = null`), hoặc khóa nếu người đó nghỉ việc |
| `openApplicationCount = 0`: không còn hồ sơ `SUBMITTED`, `UNDER_REVIEW`, `NEED_REVISION` | Cán bộ xử lý xong, người dân tự hủy, hoặc Quản lý đóng hồ sơ (mục 6) |

- Phải kiểm tra hồ sơ **trước** tài khoản: cán bộ còn ở phường thì mới xử lý được hồ sơ. FE sẽ hướng dẫn theo thứ tự: xử lý hết hồ sơ, rồi chuyển cán bộ, rồi ngừng hoạt động.
- IAM đếm hồ sơ qua API nội bộ của Workflow (mục 5.3), không đọc thẳng DB Workflow.
- **Hồ sơ `DOCUMENTS_READY` không chặn** (chủ dự án chốt 23/12/2026). Đây là hồ sơ đã tiền kiểm xong, người dân chưa mang hồ sơ giấy tới quầy. Kết quả tiền kiểm và mã QR vẫn tra cứu được sau khi phường ngừng hoạt động. BE vẫn trả `documentsReadyCount` (kể cả khi trả 200) để FE cảnh báo IT Admin trước khi bấm, ví dụ "Còn 1 hồ sơ đã tiền kiểm xong chưa tiếp nhận tại quầy; sau khi ngừng hoạt động sẽ không còn ai tiếp nhận".

### 4.4. Kích hoạt lại

```
POST /api/v1/accounts/wards/{wardId}/reactivate
```

- 200: trả `WardDto` với `status = ACTIVE`.
- 404 `ward.not_found`.
- Dùng cho cả `NOT_ACCEPTING` và `INACTIVE`.

## 5. Ảnh hưởng tới API hiện có

### 5.1. IAM

| API | Thay đổi |
|---|---|
| `GET /api/v1/accounts/wards` | Trả **mọi** phường, có `status`. Nếu được, nhận thêm `?status=ACTIVE,NOT_ACCEPTING` |
| `GET /api/v1/wards` (công khai) | **Chỉ trả phường `ACTIVE`**, để người dân (web, mobile) không chọn được phường khi lập hồ sơ mới. Nếu web / mobile cần hiện tên phường của hồ sơ cũ thì thêm `?includeInactive=true` hoặc trả `status` để FE tự lọc |
| `PUT /api/v1/accounts/{userId}/ward` | Trả 409 `ward.inactive` khi gán vào phường `INACTIVE`. Phường `NOT_ACCEPTING` vẫn gán được (để thêm người xử lý nốt hồ sơ) |
| `POST /api/v1/accounts/wards` | Mã trùng với phường đã ngừng hoạt động vẫn trả lỗi trùng mã như hiện nay |

### 5.2. Workflow — chặn hồ sơ mới

Chỉ ẩn khỏi `GET /api/v1/wards` là **chưa đủ**, vì người dùng có thể gọi API trực tiếp hoặc còn bản nháp tạo từ trước. Workflow cần kiểm tra trạng thái phường qua IAM:

| Thao tác | Phường `ACTIVE` | `NOT_ACCEPTING` | `INACTIVE` |
|---|---|---|---|
| Tạo hồ sơ nháp | Được | 409 `ward.not_accepting` | 409 `ward.inactive` |
| Gửi tiền kiểm lần đầu (`DRAFT` → `SUBMITTED`) | Được | 409 `ward.not_accepting` | 409 `ward.inactive` |
| Gửi lại hồ sơ chờ bổ sung (`NEED_REVISION` → `SUBMITTED`) | Được | **Được** | Không xảy ra (đã hết hồ sơ dở dang) |

Bản nháp cũ của phường `NOT_ACCEPTING` / `INACTIVE`: người dân vẫn tự hủy được như hiện nay.

### 5.3. Workflow — API nội bộ đếm hồ sơ của phường

Cho IAM gọi khi ngừng hoạt động (xác thực giữa service như các API nội bộ hiện có):

```
GET /internal/wards/{wardCode}/application-counts
→ { "openApplicationCount": 4, "documentsReadyCount": 1 }
```

Nếu muốn FE hiện số này trước khi bấm (để IT Admin biết còn bao nhiêu hồ sơ), cho thêm vào `WardDto` của `GET /api/v1/accounts/wards`, hoặc mở API riêng cho IT Admin.

## 6. API Quản lý đóng hồ sơ (Workflow)

### 6.1. API

```
POST /api/v1/manager/applications/{id}/cancel
{ "reason": "Phường Test C ngừng tiếp nhận từ 01/01/2027. Vui lòng lập hồ sơ mới tại Phường Bến Nghé." }
```

- 200: trả hồ sơ với `status = CANCELLED`.
- 400 `invalid_input`: lý do dưới 5 hoặc quá 500 ký tự (cùng quy tắc lý do gỡ hồ sơ kẹt).
- 403 `forbidden`: không có quyền, hoặc hồ sơ không thuộc phường của Quản lý.
- 404 `application.not_found`.
- 409 `application.invalid_status`: hồ sơ không ở `SUBMITTED`, `UNDER_REVIEW`, `NEED_REVISION`.
- 409 `application.version_conflict` (nếu dùng `assignmentVersion` như các thao tác phân công): hồ sơ vừa đổi trạng thái.

### 6.2. Khi đóng hồ sơ, BE cần

1. Thêm dòng lịch sử `→ CANCELLED`, `ChangedBy` = Quản lý, `Reason` = lý do nhập (không dùng câu cố định "Công dân hủy hồ sơ tiền kiểm.").
2. Gỡ cán bộ phụ trách và ghi vào lịch sử phân công, như "Gỡ về hàng chờ".
3. Dừng tính hạn như khi người dân hủy (`ReviewDeadline.CancelPause`).
4. **Gửi thông báo cho người dân** kèm lý do. Nếu thông báo hiện chỉ sinh cho một số chuyển trạng thái thì thêm loại thông báo "Hồ sơ đã bị phường đóng".
5. Ghi nhật ký nghiệp vụ như mọi thay đổi khác.

### 6.3. Người dân thấy gì

- Trạng thái hồ sơ: **Đã hủy**. Nên trả thêm `cancelledBy` (`CITIZEN` / `MANAGER`) hoặc lý do ở lịch sử hồ sơ để web / mobile hiện "Phường đã đóng hồ sơ: <lý do>" thay vì chỉ "Đã hủy".
- Hồ sơ đã đóng không gửi lại được; người dân lập hồ sơ mới.

### 6.4. Quyền

- Quyền mới `workflow.manager.cancel` ("Đóng hồ sơ tiền kiểm của phường"), chỉ cấp cho vai trò `MANAGER`.
- Không cấp cho `FRONT_DESK_OFFICER`: cán bộ đang có "Yêu cầu bổ sung"; đóng hồ sơ là quyết định của Quản lý.

Chức năng này dùng được cả ngoài việc ngừng hoạt động phường, ví dụ dọn hồ sơ người dân bỏ ngang quá lâu.

## 7. Nhật ký

Ghi vào nhật ký phân quyền như `OFFICER_CATEGORIES_ASSIGNED`:

- `WARD_UPDATED`: tên cũ → tên mới.
- `WARD_STOPPED_ACCEPTING`.
- `WARD_DEACTIVATED`.
- `WARD_REACTIVATED`.

Đóng hồ sơ ghi vào lịch sử hồ sơ (mục 6.2) và nhật ký nghiệp vụ.

## 8. Cách kiểm tra sau khi deploy

Dùng `Phường Test C` (`TEST_C`).

### 8.1. Sửa tên

1. Sửa tên thành `Phường Test C (sửa)`. Danh sách quản trị và `GET /api/v1/wards` đều hiện tên mới. Hồ sơ cũ của phường vẫn mở được.

### 8.2. Bước 1 — Ngừng nhận hồ sơ mới

2. Gọi `deactivate` khi phường đang `ACTIVE`: nhận 409 `ward.invalid_status`.
3. Gọi `stop-accepting`: nhận 200, `status = NOT_ACCEPTING`.
4. `GET /api/v1/wards` không còn `TEST_C`.
5. Người dân tạo hồ sơ mới ở `TEST_C` (gọi thẳng API): nhận 409 `ward.not_accepting`. Gửi tiền kiểm một bản nháp cũ của `TEST_C`: nhận 409.
6. Người dân gửi lại một hồ sơ `NEED_REVISION` của `TEST_C`: thành công. Cán bộ của `TEST_C` vẫn nhận và kiểm tra hồ sơ bình thường.

### 8.3. Quản lý đóng hồ sơ

7. Quản lý `TEST_C` đóng một hồ sơ `NEED_REVISION` với lý do `abc`: nhận 400. Với lý do đủ dài: nhận 200, hồ sơ `CANCELLED`, lịch sử ghi đúng lý do và tên Quản lý, cán bộ phụ trách bị gỡ.
8. Người dân nhận được thông báo kèm lý do; màn hồ sơ hiện "Đã hủy" và lý do.
9. Quản lý phường khác đóng hồ sơ của `TEST_C`: nhận 403. Cán bộ (`FRONT_DESK_OFFICER`) gọi API: nhận 403.
10. Đóng hồ sơ `DOCUMENTS_READY`: nhận 409 `application.invalid_status`.

### 8.4. Bước 2 — Ngừng hoạt động hẳn

11. Khi còn hồ sơ dở dang và còn cán bộ: `deactivate` trả 409 `ward.not_empty`, số `openApplicationCount` và `activeStaffCount` đúng.
12. Xử lý hoặc đóng hết hồ sơ, chuyển hoặc bỏ gán phường cho các tài khoản (không cần khóa), **để lại ít nhất 1 hồ sơ `DOCUMENTS_READY`**: `deactivate` vẫn trả 200, `status = INACTIVE`, `documentsReadyCount` đúng. Hồ sơ đó vẫn mở và tra cứu QR được.
13. Gán một tài khoản vào `TEST_C`: nhận 409 `ward.inactive`.

### 8.5. Kích hoạt lại

14. `reactivate`: `TEST_C` hiện lại trong `GET /api/v1/wards`, người dân tạo hồ sơ mới được.

Lỗi báo kèm: route, mã HTTP, `code`, `traceId`, thời điểm gọi.
