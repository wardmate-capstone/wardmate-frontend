# Hướng dẫn kiểm thử trên web — Giờ làm, nhận hồ sơ trong ca, ngày nghỉ và nghỉ phép

Ngày: 17/12/2026. Theo 2 file BE: `fe-handoff-2026-12-16-work-hours-claim.md` (WORK-HOURS-CLAIM-1216, SCHEDULE-GAPS-1216) và `fe-handoff-2026-12-17-leave-days.md` (LEAVE-DAYS-1217). BE báo đã deploy cả hai. Mobile không có các chức năng này.

> **Dữ liệu thử là dữ liệu thật của phường.** Thêm ngày nghỉ sẽ hủy ca của **mọi cán bộ trong phường** ngày đó và tính lại hạn tiền kiểm. Nên dùng phường thử, và làm phần **Dọn dẹp** ngay sau khi test.
>
> **Đơn nghỉ đã duyệt không hủy được trên web** (web chỉ có nút hủy khi đơn còn chờ duyệt). Vì vậy chỉ duyệt đơn ở Ca 8, bằng tài khoản cán bộ thử.

## Chuẩn bị

- Web bản mới: chạy `npm run dev` → http://localhost:5173, hoặc bản web đã deploy có thay đổi này.
- Tài khoản, cùng một phường:
  - **Quản lý** (Manager).
  - **Cán bộ A**: có ca đúng lúc test.
  - **Cán bộ B**: **không** có ca lúc test. B cũng là người dùng để xếp lịch và xin nghỉ.
- 2 hồ sơ đang **Chờ tiền kiểm**, chưa có cán bộ, thuộc lĩnh vực của A và B.
- IT Admin đã đặt **Hạn mức nghỉ phép** cho năm 2027.
- 2 trình duyệt (hoặc thêm một cửa sổ ẩn danh) để đăng nhập song song.

**Ngày dùng trong hướng dẫn (tháng 1/2027):** Thứ Năm 07/01, Thứ Sáu 08/01, Thứ Hai 11/01, Thứ Ba 12/01, Thứ Tư 13/01.
Lịch đã công bố chỉ sửa được chậm nhất 24 giờ trước ngày 1 của tháng. Nếu test sau 30/12/2026, dùng tháng 3/2027: 04/03, 05/03, 08/03, 09/03, 10/03 (Chủ nhật ở Ca 10 là 14/03).

Làm lần lượt từ Ca 1 đến Ca 10, vì các ca sau dùng lịch đã tạo ở Ca 1 và Ca 2.

---

## Phần 1 — Giờ làm

### Ca 1 — Chặn ngày quá 8 giờ

1. Quản lý → **Lịch ca làm** → **Sắp xếp lịch tháng** → chọn cán bộ B, tháng 1/2027.
2. Nếu tháng còn trống, xếp lịch Thứ Hai đến Thứ Sáu, mỗi ngày 2 ca **07:30–11:30** và **13:00–17:00** (có thể dùng **Xếp lịch hàng loạt**).
3. Bấm ngày **12/01**, sửa ca chiều thành 13:00–**17:30** (tổng 8 giờ 30 phút).
   - Phần tổng giờ hiện "Vượt quá 8 giờ/ngày."
4. Bấm **Áp dụng vào lịch**.
   - Báo tổng giờ ngày 12/01/2027 vượt quá 8 giờ. Hộp vẫn mở.
5. Sửa lại thành 17:00 → **Áp dụng vào lịch** → được.

**Đạt khi:** 8 giờ 30 phút bị chặn, đúng 8 giờ thì được.

### Ca 2 — Cho phép ca 4 giờ đơn lẻ

1. Bấm ngày **13/01** của cán bộ B → **Bỏ ca** chiều, chỉ giữ ca 07:30–11:30 → **Áp dụng vào lịch**.
   - Không còn báo "phải đủ ít nhất 8 giờ".
2. Bấm **Lưu bản nháp**, rồi **Xác nhận công bố lịch** → nhập ghi chú, đánh dấu ô xác nhận → **Công bố lịch**.

**Đạt khi:** công bố được lịch có ngày chỉ làm 4 giờ.

### Ca 3 — Không còn bước xác nhận lịch

1. Đăng nhập cán bộ B → **Lịch ca làm** → **Lịch tháng** → tháng 1/2027.
   - Thấy các ca vừa công bố.
   - **Không** có nút "Xác nhận đã xem lịch".
   - Lúc đăng nhập không có nhắc "chưa xác nhận đã xem".
2. Quản lý mở lại lịch tháng: không còn dòng "Đã xem lịch: …/… cán bộ".

**Đạt khi:** không còn nút hoặc lời nhắc xác nhận ở cả hai tài khoản.

---

## Phần 2 — Nhận hồ sơ trong ca

### Ca 4 — Cán bộ ngoài ca không nhận được hồ sơ mới

1. Cán bộ B (đang **không** có ca) → **Tất cả hồ sơ** → tab **Toàn phường** → một hồ sơ chờ tiền kiểm → **Nhận xử lý**.
   - Nếu hỏi "Nhận hồ sơ ngoài lĩnh vực?" thì chọn **Vẫn nhận xử lý**.
   - Hiện "Chỉ nhận hồ sơ mới trong ca làm việc."
2. Hồ sơ vẫn còn trong danh sách, vẫn **Chờ tiền kiểm**.

### Ca 5 — Cán bộ trong ca nhận được, ngoài ca vẫn xử lý tiếp

1. Cán bộ A (đang có ca) → **Nhận xử lý** hồ sơ → nhận được, hồ sơ chuyển **Đang kiểm tra**.
2. Khi ca của A kết thúc, A mở lại hồ sơ đó và thêm nhận xét hoặc chọn **Yêu cầu bổ sung** → vẫn làm được.

### Ca 6 — Quản lý không giao được cho cán bộ ngoài ca

1. Quản lý → **Điều phối hồ sơ** → hồ sơ chưa có cán bộ → **Phân công** → mở ô chọn cán bộ.
   - Cán bộ B nằm ở nhóm **Chưa đủ điều kiện**, ghi "Không có ca trực hiện tại" và không chọn được.
   - Cán bộ A chọn được nếu đang trong ca và đúng lĩnh vực.

**Phần 2 đạt khi:** đúng cả 3 ca trên. Nếu màn phân công có khung **Chế độ thử nghiệm** thì BE đang tắt kiểm tra ca: Ca 4 và Ca 6 chưa test được, báo BE.

---

## Phần 3 — Ngày nghỉ và nghỉ phép

### Ca 7 — Thêm ngày nghỉ thì hủy ca, hủy ngày nghỉ thì khôi phục ca

1. Quản lý → **Lịch ngày nghỉ** → **Thêm ngày nghỉ** → ngày **08/01/2027**, lý do `Test ngày nghỉ` → xác nhận.
   - Thông báo có "đã hủy … ca trong ngày này".
2. **Lịch ca làm** → tháng 1/2027 → cán bộ B: ngày 08/01 không còn ca.
3. Quay lại **Lịch ngày nghỉ** → năm 2027 → dòng "Test ngày nghỉ" → **Hủy** → nhập lý do → **Xác nhận hủy**.
   - Thông báo có "đã khôi phục … ca". Ngày 08/01 có ca trở lại.
4. **Thêm lại** ngày nghỉ 08/01/2027 để dùng cho Ca 8.

**Đạt khi:** ca biến mất rồi hiện lại đúng như trên.

### Ca 8 — Nghỉ Thứ Năm → Thứ Hai chỉ tính 2 ngày

Lúc này cán bộ B có ca Thứ Năm 07/01 và Thứ Hai 11/01; Thứ Sáu là ngày nghỉ, Thứ Bảy và Chủ nhật không có ca.

1. Cán bộ B → **Nghỉ phép cá nhân** → **Tạo đơn nghỉ phép** → **Nghỉ nhiều ngày** → từ **07/01/2027** đến **11/01/2027**.
   - Hiện "Tính vào hạn mức: **2 ngày**", không phải 5.
2. Nhập lý do `Test nghỉ qua lễ` và gửi đơn. Nếu đơn cần Word: **Tạo nháp Word** → soạn, **Lưu và đóng** → **Nộp cho quản lý**.
   - Gửi thành công.
   - Quản lý → **Duyệt nghỉ phép** → tab **Thống kê nghỉ phép** → chọn **Năm 2027**, **Kỳ thống kê: Tháng 1**, **Tất cả cán bộ** → bảng **Theo cán bộ**, dòng của B: cột **Chờ duyệt** tăng 2 ngày, **Còn lại** giảm 2 ngày.
3. Quản lý → **Duyệt nghỉ phép** → **Đơn nghỉ phép** → mở đơn của B → **Duyệt** → nhập lý do → **Xác nhận duyệt**.
4. Kiểm tra sau khi duyệt:
   - **Lịch ca làm**: ca ngày 07/01 và 11/01 của B không còn.
   - Tab **Thống kê nghỉ phép** và **Hạn mức nghỉ phép**, tháng 1/2027: B tăng đúng **2 ngày** đã duyệt, không phải 0 hay 5.

**Đạt khi:** cả ba nơi (lúc xin, hạn mức, thống kê) đều là 2 ngày.

**Thử thêm, không bắt buộc:** trước bước 1, Quản lý vào **Duyệt nghỉ phép** → **Hạn mức nghỉ phép**, ghi lại số cũ rồi đặt hạn mức tháng của phường là 3 ngày. B (chưa nghỉ ngày nào trong tháng 1) vẫn gửi được đơn, không báo hết hạn mức. Sau đó trả lại số cũ.

### Ca 9 — Cách tính 0,5 ngày và 1 ngày

Chỉ xem số ngày trong hộp tạo đơn, **không cần gửi**. Cán bộ B → **Tạo đơn nghỉ phép**:

| Chọn | "Tính vào hạn mức" phải là |
|---|---|
| **Nghỉ theo ca**, ngày 12/01, chọn 1 ca (ngày có 2 ca) | 0,5 ngày |
| **Nghỉ 1 ngày**, ngày 12/01 (ngày có 2 ca) | 1 ngày |
| **Nghỉ 1 ngày**, ngày 13/01 (ngày có 1 ca) | 1 ngày |

### Ca 10 — Không xin nghỉ cho thời gian đã qua

1. Cán bộ B → **Tạo đơn nghỉ phép** → **Nghỉ 1 ngày**: lịch chọn ngày không cho chọn hôm nay và các ngày trước.
2. Nếu gõ tay ngày hôm nay: hiện "Để nghỉ hôm nay, hãy chọn “Nghỉ theo ca”." và không gửi được.
3. Chọn một ngày B không có ca, ví dụ Chủ nhật **17/01**: hiện "Khoảng nghỉ không có ca làm nào của bạn."

**Đạt khi:** không gửi được ở cả ba trường hợp.

---

## Dọn dẹp sau khi test (bắt buộc)

1. Đơn nào còn **Chờ duyệt**: mở đơn → **Hủy đơn**. Nháp Word không dùng: **Xóa nháp**.
2. Đơn đã duyệt ở Ca 8: web không có nút hủy. Nhờ BE hủy giúp (BE có hỗ trợ Quản lý hủy đơn đã duyệt). Gửi BE tên cán bộ và ngày nghỉ 07/01–11/01/2027. Nếu chưa hủy, B vẫn bị tính 2 ngày nghỉ và không có ca hai ngày đó.
3. Sau khi đơn đã được hủy, hủy **ngày nghỉ 08/01/2027**. Làm đúng thứ tự này thì ca Thứ Sáu của B mới được khôi phục.
4. Xem lại lịch tháng 1/2027 của B và các cán bộ khác, sửa lại nếu cần.
5. Trả hạn mức phường về số cũ nếu đã đổi.

## Hai mục của BE không test được trên giao diện

Mục B3 và B4 (Quản lý tạo một ca lẻ vào ngày lễ) không có màn trên web nên bỏ qua. Trên web, xếp ca vào ngày lễ làm ở **Sắp xếp lịch tháng**: khi công bố phải đánh dấu "Tôi xác nhận bố trí ca trong ngày nghỉ / lễ chung."

## Khi gặp lỗi

Chụp màn hình, ghi tài khoản, ngày giờ thao tác và "Mã tra cứu" nếu có. Riêng lỗi sai số ngày nghỉ, gửi thêm khoảng ngày nghỉ và danh sách ca của cán bộ trong khoảng đó.

## Ghi kết quả

| Ca | Mục BE | Đạt / Không đạt | Ghi chú |
|---|---|---|---|
| 1 Chặn quá 8 giờ | A5, A7 | | |
| 2 Ca 4 giờ | A6 | | |
| 3 Không cần xác nhận lịch | B8 | | |
| 4 Ngoài ca không nhận được | A1 | | |
| 5 Trong ca nhận được | A2, A3 | | |
| 6 Không giao cho người ngoài ca | A4 | | |
| 7 Ngày nghỉ hủy / khôi phục ca | B1, B2 | | |
| 8 Nghỉ Thứ Năm → Thứ Hai = 2 ngày | B6, B7; LEAVE-DAYS 1–3 | | |
| 9 Nửa ngày / một ngày | LEAVE-DAYS 4–5 | | |
| 10 Không nghỉ hồi tố | B5 | | |
