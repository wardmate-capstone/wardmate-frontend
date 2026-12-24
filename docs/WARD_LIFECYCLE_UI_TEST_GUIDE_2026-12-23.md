# Hướng dẫn kiểm thử trên web và mobile — Ngừng hoạt động phường 2 bước, Quản lý đóng hồ sơ (WARD-LIFECYCLE-1223)

Ngày: 23/12/2026. Theo bàn giao BE `fe-handoff-2026-12-23-ward-lifecycle.md` và đề nghị `docs/BE_REQUEST_2026-12-23_WARD_EDIT_DEACTIVATE.md`.

> **Chỉ thử sau khi BE báo đã deploy Azure.** Hiện code BE mới ở nhánh `kha`.
> **Chỉ thử trên phường thử nghiệm `TEST_C` (Phường Test C).** Không thử trên phường thật. Thử xong nhớ **Mở lại** phường và trả tên cũ.

## Chuẩn bị

- Web: bản đã deploy có thay đổi này, hoặc `npm run dev` → http://localhost:5173.
- Mobile: `npx expo start -c` trong `wardmate-mobile` (bản có thay đổi này).
- Tài khoản:
  - **IT Admin**.
  - **Quản lý A** thuộc `TEST_C`. Sau khi BE deploy phải **đăng nhập lại** để có quyền `workflow.manager.cancel`.
  - **Cán bộ C** thuộc `TEST_C`.
  - **Quản lý B** thuộc phường khác (để thử chặn khác phường).
  - **Công dân** có tài khoản trên web và mobile.
- Dữ liệu của `TEST_C` trước khi thử (công dân tạo sẵn, cán bộ C xử lý):
  - **HS-1**: `NEED_REVISION` (Cần bổ sung).
  - **HS-2**: `SUBMITTED` (Chờ tiền kiểm).
  - **HS-3**: `DOCUMENTS_READY` (Giấy tờ sẵn sàng).
  - **HS-4**: bản nháp `DRAFT` của công dân.
- Mở công cụ nhà phát triển (F12 → Network) để xem route, mã HTTP, `code`, `traceId` khi có lỗi.

Đường dẫn trên web:

| Vai trò | Màn hình |
|---|---|
| IT Admin | **Đơn vị Phường / Xã**, **Người dùng hệ thống** |
| Quản lý | **Giám sát hồ sơ** |
| Cán bộ | **Hồ sơ** → mở một hồ sơ |
| Công dân | **Hồ sơ của tôi**, nút **Lập hồ sơ mới** |

---

## Ca 1 — Trạng thái và nút theo trạng thái

1. IT Admin → **Đơn vị Phường / Xã**.
   - Cột **Trạng thái** hiện **Đang hoạt động** cho các phường (không còn chữ "Hoạt động" cố định).
   - Cột **Thao tác** có nút **⋯**.
2. Bấm **⋯** ở dòng `TEST_C`: có **Sửa tên**, **Ngừng nhận hồ sơ mới**. Không có "Ngừng hoạt động", "Mở lại".

**Đạt khi:** đúng nút theo bảng:

| Trạng thái | Nút trong ⋯ |
|---|---|
| Đang hoạt động | Sửa tên, Ngừng nhận hồ sơ mới |
| Ngừng nhận hồ sơ mới | Sửa tên, Ngừng hoạt động, Mở lại |
| Ngừng hoạt động | Sửa tên, Mở lại |

## Ca 2 — Sửa tên phường

API: `PUT /api/v1/accounts/wards/{wardId}`, body chỉ có `{ "name" }`.

1. `TEST_C` → **⋯** → **Sửa tên**. Hộp thoại ghi "Mã phường TEST_C giữ nguyên".
2. Xóa hết tên → **Lưu tên** → báo "Tên phường không được để trống và tối đa 255 ký tự." (chặn ngay trên web, không gọi API).
3. Nhập trùng tên phường khác, ví dụ `phường bến nghé` (chữ thường) → **Lưu tên** → báo **"Tên này trùng với một phường / xã khác."** (`409 ward.name_taken`).
4. Nhập `Phường Test C (sửa)` → **Lưu tên** → báo đã đổi tên; bảng hiện tên mới.
5. Mở một hồ sơ cũ của `TEST_C` (công dân hoặc cán bộ): **Nơi tiếp nhận** hiện tên mới.
6. Trả tên cũ `Phường Test C`.

**Đạt khi:** đúng cả 6 bước; request ở bước 4 không có trường `code`.

## Ca 3 — Bước 1: Ngừng nhận hồ sơ mới

API: `POST /api/v1/accounts/wards/{wardId}/stop-accepting`.

1. `TEST_C` → **⋯** → **Ngừng nhận hồ sơ mới**. Hộp xác nhận ghi: "Công dân sẽ không lập hồ sơ mới ở phường này. Hồ sơ đang xử lý vẫn tiếp tục."
2. Bấm **Ngừng nhận hồ sơ mới** → trạng thái đổi thành **Ngừng nhận hồ sơ mới** (nhãn vàng).
3. Công dân (web) → **Lập hồ sơ mới**: ô chọn phường **không còn** `Phường Test C`.
4. Công dân (mobile) → chọn một thủ tục → **Lập hồ sơ**: danh sách phường **không còn** `Phường Test C`.
5. Công dân mở **HS-1 / HS-2** (web và mobile): **Nơi tiếp nhận** vẫn hiện **Phường Test C** (không mất tên, không hiện mã `TEST_C`).

**Đạt khi:** đúng cả 5 bước. Bước 5 kiểm tra `GET /api/v1/wards?includeInactive=true` trả đủ phường.

## Ca 4 — Công dân nộp vào phường đã ngừng nhận

API: `POST /api/v1/applications`, `POST /api/v1/applications/{id}/submit`.

1. **Trước** Ca 3, công dân mở sẵn form **Lập hồ sơ mới** trên web, chọn `Phường Test C`, **chưa bấm tạo**. Làm Ca 3. Quay lại bấm **Tạo hồ sơ**.
   - Báo: "Không thể tạo hồ sơ: **Phường này đang tạm ngừng nhận hồ sơ mới. Vui lòng chọn phường khác.**" (`409 ward.not_accepting`).
   - Ô chọn phường tải lại, không còn `Phường Test C`.
2. Làm tương tự trên mobile (mở màn Lập hồ sơ, chọn `Phường Test C`, đợi Ca 3, bấm tạo).
   - Báo cùng câu; ô phường bị bỏ chọn để chọn lại.
3. Công dân mở bản nháp **HS-4** → **Gửi tiền kiểm** (web hoặc mobile).
   - Báo "Phường này đang tạm ngừng nhận hồ sơ mới…". **Bản nháp vẫn còn nguyên** giấy tờ đã tải.
4. Công dân mở **HS-1** (Cần bổ sung) → sửa → **Gửi lại**.
   - **Gửi lại thành công**. Nút gửi lại không bị khóa vì trạng thái phường.

**Đạt khi:** đúng cả 4 bước.

## Ca 5 — Quản lý đóng hồ sơ

API: `POST /api/v1/manager/applications/{id}/cancel`, body `{ "reason", "expectedAssignmentVersion" }`.

1. Quản lý A → **Giám sát hồ sơ**.
   - Dòng **HS-1**, **HS-2** có nút biểu tượng **cấm** (Đóng hồ sơ) cạnh nút lịch sử.
   - Dòng **HS-3** (Giấy tờ sẵn sàng) **không có** nút này.
2. Bấm nút đóng ở **HS-2**. Hộp thoại **Đóng hồ sơ** có khung vàng:
   - "Lý do sẽ gửi cho công dân, không ghi nội dung nội bộ."
   - "Hồ sơ đã đóng không mở lại được."
3. Nhập `abc` → **Đóng hồ sơ** → báo "Lý do cần từ 5 đến 500 ký tự." (chặn trên web).
4. Nhập `Phường Test C ngừng tiếp nhận. Vui lòng lập hồ sơ mới tại Phường Bến Nghé.` → **Đóng hồ sơ**.
   - Báo "Đã đóng hồ sơ HS-…", danh sách tải lại, HS-2 hiện **Đã hủy**, cán bộ phụ trách bị gỡ.
   - Request có `expectedAssignmentVersion` bằng `assignmentVersion` của dòng.
5. Bấm nút lịch sử của HS-2: đầu hộp thoại hiện **"Phường đã đóng hồ sơ: Phường Test C ngừng tiếp nhận…"**.
6. Đóng tiếp **HS-1** (Cần bổ sung) với lý do hợp lệ → thành công.

**Đạt khi:** đúng cả 6 bước.

## Ca 6 — Chặn đóng hồ sơ sai

1. **Khác phường:** Quản lý B gọi đóng một hồ sơ của `TEST_C` (dùng công cụ gọi API, vì trên web B không thấy hồ sơ này) → `403`.
2. **Cán bộ:** Cán bộ C gọi đóng hồ sơ → `403`. Trên web, màn của cán bộ không có nút Đóng hồ sơ.
3. **Phiên cũ:** Quản lý A dùng phiên đăng nhập từ trước khi BE deploy → đóng hồ sơ → hộp thoại báo "Bạn không có quyền đóng hồ sơ này. Nếu vừa được cấp quyền, hãy đăng nhập lại." Đăng nhập lại thì đóng được.
4. **Trạng thái vừa đổi:** mở hộp thoại đóng HS-x; ở tab khác cán bộ xác nhận **Giấy tờ sẵn sàng** cho HS-x; quay lại bấm **Đóng hồ sơ** → báo "Hồ sơ không còn đóng được (đã đổi trạng thái)…" (`409 application.invalid_status`).
5. **Phân công vừa đổi:** mở hộp thoại đóng; ở tab khác Quản lý chuyển cán bộ cho hồ sơ đó; quay lại bấm **Đóng hồ sơ** → báo "Phân công hồ sơ vừa thay đổi…" (`409 application.version_conflict`).

**Đạt khi:** đúng cả 5 bước, hồ sơ không bị đóng ở các bước báo lỗi.

## Ca 7 — Công dân và cán bộ thấy hồ sơ đã bị đóng

1. Công dân (web) mở **HS-2**:
   - Trạng thái **Đã hủy**.
   - Mục **Hồ sơ đã kết thúc**: "**Phường đã đóng hồ sơ: Phường Test C ngừng tiếp nhận…**", kèm "Bạn có thể lập hồ sơ mới."
2. Công dân (mobile) mở **HS-2**: mục **Hồ sơ đã kết thúc** cùng nội dung.
3. Công dân nhận thông báo "Hồ sơ đã bị phường đóng" có kèm lý do (chuông trên web, thông báo trên mobile).
4. Cán bộ C mở HS-2 (nếu còn thấy trong danh sách): dưới tên thủ tục có "Phường đã đóng hồ sơ: …".
5. Công dân tự hủy một bản nháp khác → mở lại: "**Bạn đã hủy hồ sơ.**" (cán bộ / Quản lý thấy "Công dân đã hủy hồ sơ.").
6. Lý do có ký tự `<b>thử</b>` → hiện nguyên chữ `<b>thử</b>`, không in đậm (không render HTML).

**Đạt khi:** đúng cả 6 bước. Lưu ý: danh sách hồ sơ rút gọn không có `cancelledBy` / `cancelReason`, chỉ chi tiết mới có.

## Ca 8 — Bước 2: Ngừng hoạt động khi còn hồ sơ / cán bộ

API: `GET /api/v1/accounts/wards/{wardId}/deactivation-check`, `POST .../deactivate`.

Chuẩn bị: `TEST_C` đang **Ngừng nhận hồ sơ mới**; còn ít nhất 1 hồ sơ dở dang (tạo lại một hồ sơ `NEED_REVISION` nếu đã đóng hết ở Ca 5), cán bộ C vẫn thuộc `TEST_C`, HS-3 vẫn `DOCUMENTS_READY`.

1. IT Admin → `TEST_C` → **⋯** → **Ngừng hoạt động**.
   - Hộp thoại gọi `deactivation-check`, hiện danh sách 3 dòng theo thứ tự xử lý: **hồ sơ dở dang** → **tài khoản trong phường** → **hồ sơ giấy tờ sẵn sàng**; số khớp với dữ liệu.
   - Dòng còn vướng có dấu ✕ đỏ kèm việc cần làm ("Xử lý hoặc đóng hồ sơ trước", "Chuyển phường hoặc khóa"); dòng bằng 0 có dấu ✓ xanh; dòng hồ sơ giấy tờ sẵn sàng có dấu ! vàng, ghi "Không chặn · Sau khi ngừng, sẽ không còn cán bộ tiếp nhận".
   - Dòng chú thích: "Xử lý các mục màu đỏ để ngừng hoạt động."
   - Nút **Ngừng hoạt động** bị khóa.
2. Gọi thẳng `POST .../deactivate` → `409 ward.not_empty`, có `activeStaffCount`, `openApplicationCount`, `documentsReadyCount` ở **cấp ngoài cùng** (không nằm trong `extensions`).
3. **Số đổi sau khi xem trước:** mở hộp thoại khi đã đủ điều kiện (nút mở khóa); ở tab khác gán lại một tài khoản vào `TEST_C`; quay lại bấm **Ngừng hoạt động** → báo "Số liệu vừa thay đổi, đã cập nhật lại." và 3 dòng cập nhật theo số mới.
4. Bấm **Ngừng hoạt động** khi phường còn **Đang hoạt động** (gọi thẳng API, vì web không hiện nút) → `409 ward.invalid_status`.

**Đạt khi:** đúng cả 4 bước, phường vẫn **Ngừng nhận hồ sơ mới**.

## Ca 9 — Bước 2: Ngừng hoạt động thành công (còn hồ sơ đủ giấy tờ)

1. Đóng hoặc xử lý hết hồ sơ dở dang của `TEST_C` (Ca 5). **Giữ lại HS-3** (`DOCUMENTS_READY`).
2. IT Admin → **Người dùng hệ thống**: chuyển cán bộ C và Quản lý A sang phường khác, hoặc chọn **(Chưa gán phường)**. **Không cần khóa** tài khoản.
3. `TEST_C` → **⋯** → **Ngừng hoạt động**.
   - Hồ sơ dở dang = 0, Tài khoản đang hoạt động = 0, nút mở khóa.
   - Khung vàng: "Còn 1 hồ sơ đã đủ giấy tờ, chưa tiếp nhận tại quầy…". **Không chặn.**
4. Bấm **Ngừng hoạt động** → báo "Đã ngừng hoạt động… Còn 1 hồ sơ giấy tờ sẵn sàng chưa tiếp nhận."; trạng thái **Ngừng hoạt động** (nhãn xám).
5. Công dân mở **HS-3**: vẫn xem được, vẫn có mã QR; tra cứu QR vẫn mở được.

**Đạt khi:** đúng cả 5 bước.

## Ca 10 — Không gán / tạo tài khoản vào phường đã ngừng

1. IT Admin → **Người dùng hệ thống** → ô phường của một tài khoản: `Phường Test C` hiện mờ, ghi "Đã ngừng hoạt động", **không chọn được**.
2. **Tạo tài khoản cán bộ**: ô Phường / Xã công tác cũng không chọn được `Phường Test C`.
3. Gọi thẳng `PUT /api/v1/accounts/{userId}/ward` với `wardId` của `TEST_C` → `409 ward.inactive`; nếu gọi từ web báo "Phường / xã này đã ngừng hoạt động. Vui lòng chọn phường khác."
4. Ở trạng thái **Ngừng nhận hồ sơ mới** (chưa ngừng hẳn), ô phường vẫn chọn được, ghi thêm "Ngừng nhận hồ sơ mới".

**Đạt khi:** đúng cả 4 bước.

## Ca 11 — Mở lại phường

API: `POST /api/v1/accounts/wards/{wardId}/reactivate`.

1. `TEST_C` (**Ngừng hoạt động**) → **⋯** → **Mở lại** → **Mở lại** → trạng thái **Đang hoạt động**.
2. Công dân (web, mobile): ô chọn phường có lại `Phường Test C`; tạo hồ sơ mới thành công.
3. Thử **Mở lại** từ trạng thái **Ngừng nhận hồ sơ mới** (làm lại Ca 3 rồi Mở lại) → cũng về **Đang hoạt động**.
4. Gán lại cán bộ C và Quản lý A vào `TEST_C`.

**Đạt khi:** đúng cả 4 bước.

## Ca 12 — Lỗi dịch vụ

1. Khi Workflow chưa sẵn sàng (lần gọi đầu sau khi để lâu), **Ngừng hoạt động** có thể trả `503 ward.workflow_unavailable` → hộp thoại báo "Chưa đếm được hồ sơ của phường, phường chưa bị thay đổi. Vui lòng thử lại." và có nút **Thử lại**; trạng thái phường không đổi.
2. Công dân tạo / nộp hồ sơ khi IAM chưa sẵn sàng → `503 application.iam_unavailable` → báo "Chưa kiểm tra được phường, vui lòng thử lại."

**Đạt khi:** thông báo đúng, không có thay đổi dữ liệu. Ca này không bắt buộc nếu khó tái hiện.

---

## Bảng tổng hợp kết quả

| Ca | Nội dung | Đạt / Không đạt | Ghi chú |
|---|---|---|---|
| 1 | Trạng thái và nút | | |
| 2 | Sửa tên | | |
| 3 | Ngừng nhận hồ sơ mới | | |
| 4 | Công dân nộp vào phường đã ngừng nhận | | |
| 5 | Quản lý đóng hồ sơ | | |
| 6 | Chặn đóng hồ sơ sai | | |
| 7 | Hiện hồ sơ đã bị đóng | | |
| 8 | Ngừng hoạt động khi còn hồ sơ / cán bộ | | |
| 9 | Ngừng hoạt động thành công | | |
| 10 | Không gán / tạo tài khoản vào phường đã ngừng | | |
| 11 | Mở lại phường | | |
| 12 | Lỗi dịch vụ (tùy chọn) | | |

Lỗi báo kèm: ca và bước, route, mã HTTP, `code`, `traceId`, thời điểm gọi, ảnh chụp màn hình.

Sau khi thử xong: `TEST_C` **Đang hoạt động**, tên `Phường Test C`, cán bộ C và Quản lý A thuộc lại `TEST_C`.
