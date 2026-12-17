# Hướng dẫn kiểm thử trên web — Hồ sơ kẹt ở cán bộ không còn xử lý được (ASSIGN-GAPS-1216)

Ngày: 17/12/2026. Theo file BE `fe-handoff-2026-12-16-stranded-assignments.md`. BE báo đã deploy. Chỉ có trên web, màn **Điều phối hồ sơ** của Quản lý.

> **Phải khóa thử một tài khoản cán bộ.** Dùng tài khoản thử, không khóa cán bộ đang làm việc. Test xong nhớ **kích hoạt lại**.

## Chuẩn bị

- Web bản mới: chạy `npm run dev` → http://localhost:5173, hoặc bản web đã deploy có thay đổi này.
- Test trong giờ làm việc, vì chỉ nhận và chuyển hồ sơ được cho cán bộ đang trong ca.
- Tài khoản, cùng một phường:
  - **Quản lý** (Manager) và **IT Admin**.
  - **Cán bộ A** (sẽ bị khóa): đang trong ca.
  - **Cán bộ C** (nhận thay): đang trong ca, cùng lĩnh vực với A.
  - **Người dân** có hồ sơ gửi về phường này.
- Cán bộ A đang giữ 3 hồ sơ:
  - **Hồ sơ 1** và **Hồ sơ 2**: đang **Đang kiểm tra**.
  - **Hồ sơ 3**: đã xác nhận **Giấy tờ sẵn sàng**.

---

## Ca 1 — Trang chia theo 3 tab

1. Quản lý → **Điều phối hồ sơ**.
   - Có 3 tab: **Cần phân công** (mở đầu tiên), **Bị kẹt**, **Tất cả hồ sơ**. Hai tab đầu có số hồ sơ.
   - Tab **Cần phân công** chỉ có hồ sơ chưa có cán bộ, hạn gần nhất ở trên; hồ sơ trễ ghi "Quá hạn".
   - Mỗi dòng có một nút chính; bấm **⋯** để mở các thao tác phụ như **Lịch sử phân công**.
2. Mở tab **Bị kẹt**.
   - Số là 0 thì hiện "Không có hồ sơ nào bị kẹt". Nếu khác 0 thì phường đang có hồ sơ kẹt thật: ghi lại số hồ sơ, **đừng chọn** các hồ sơ đó khi test.

## Ca 2 — Khóa cán bộ thì hồ sơ hiện ở tab Bị kẹt

1. IT Admin → **Tài khoản đăng nhập** → tài khoản cán bộ A → **Tạm khóa** → **Tạm khóa tài khoản**.
2. Quản lý → **Điều phối hồ sơ** → **Làm mới**.
   - Tab **Bị kẹt** hiện số 3, nền vàng (cộng thêm số đã ghi ở Ca 1 nếu có).
3. Mở tab **Bị kẹt**.
   - Bảng có mã hồ sơ, thủ tục, trạng thái, tên cán bộ A, lý do "Tài khoản cán bộ đã bị khóa" và hạn tiền kiểm.
   - Dòng nào cũng có nút **Chuyển cán bộ**.
   - Hồ sơ 3 (Giấy tờ sẵn sàng) ghi "Chỉ chuyển được" và ô chọn bị khóa.
   - Chưa chọn hồ sơ nào thì nút **Gỡ về hàng chờ** bị mờ.

**Đạt khi:** đủ 3 hồ sơ, đúng lý do.

## Ca 3 — Bắt buộc nhập lý do

1. Chọn **Hồ sơ 1** → **Gỡ về hàng chờ (1)**.
2. Nhập lý do `abc` → **Gỡ hồ sơ** → hiện "Lý do cần ít nhất 5 ký tự."
3. Bấm **Đóng**.

**Đạt khi:** hồ sơ vẫn còn trong bảng.

## Ca 4 — Gỡ một hồ sơ về hàng chờ

1. Chọn **Hồ sơ 1** → **Gỡ về hàng chờ (1)** → lý do `Test gỡ hồ sơ kẹt` → **Gỡ hồ sơ**.
   - Hiện "Đã gỡ 1 hồ sơ về hàng chờ." Số trên tab **Bị kẹt** giảm 1.
2. Hồ sơ 1 hiện ở tab **Cần phân công**. Ở tab **Tất cả hồ sơ**: trạng thái **Chờ tiền kiểm**, cán bộ **Chưa phân công**.
3. Bấm **⋯** của hồ sơ → **Lịch sử phân công**: có dòng trả hồ sơ về hàng đợi kèm lý do vừa nhập.

**Đạt khi:** đúng cả 3 điểm.

## Ca 5 — Chuyển hồ sơ kẹt cho cán bộ khác

1. Bấm **Chọn tất cả**: chỉ Hồ sơ 2 được chọn, Hồ sơ 3 không chọn được. Bỏ chọn.
2. Dòng **Hồ sơ 2** (Đang kiểm tra) → **Chuyển cán bộ** → chọn cán bộ C → nhập lý do → **Xác nhận**.
3. Làm tương tự với **Hồ sơ 3** (Giấy tờ sẵn sàng).
   - Cả hai biến khỏi bảng hồ sơ kẹt; ở tab **Tất cả hồ sơ**, cán bộ phụ trách là C, trạng thái giữ nguyên.

**Đạt khi:** cả hai hồ sơ chuyển sang C.

Web đã khóa ô chọn của hồ sơ Giấy tờ sẵn sàng nên không gửi yêu cầu gỡ loại này. Thông báo bỏ qua `USE_TRANSFER` (mục 6 của BE) chỉ còn gặp khi hồ sơ vừa đổi trạng thái lúc đang chọn.

## Ca 6 — Cán bộ được mở khóa trong lúc đang chọn

1. Cho cán bộ A giữ lại một hồ sơ: IT Admin **Kích hoạt** A → A nhận một hồ sơ → IT Admin **Tạm khóa** A lại.
2. Quản lý bấm **Làm mới**, chọn hồ sơ đó, **chưa** bấm gỡ.
3. IT Admin **Kích hoạt** lại A.
4. Quản lý (không làm mới trang) → **Gỡ về hàng chờ** → nhập lý do → **Gỡ hồ sơ**.
   - Hiện "Đã gỡ 0 hồ sơ, bỏ qua 1" và "Cán bộ đã xử lý được trở lại, không gỡ".

**Đạt khi:** hồ sơ vẫn do A phụ trách và tự biến khỏi bảng hồ sơ kẹt.

## Ca 7 — Người dân nộp lại khi cán bộ cũ đang nghỉ

Ca này BE tự xử lý. Cần 2 ngày vì nghỉ cả ngày sớm nhất là ngày mai.

1. **Hôm nay:** cán bộ A nhận một hồ sơ → **Yêu cầu bổ sung**. Sau đó A tạo đơn **Nghỉ 1 ngày** cho một ngày làm việc kế tiếp mà A có ca; Quản lý duyệt đơn.
2. **Ngày A nghỉ, trước khi người dân nộp lại:** Quản lý mở **Điều phối hồ sơ** → hồ sơ nằm trong tab **Bị kẹt** với lý do "Cán bộ đang nghỉ đã duyệt". **Không** gỡ.
3. Người dân bổ sung và gửi lại hồ sơ.
4. Quản lý **Làm mới**:
   - Hồ sơ chuyển sang tab **Cần phân công**, không còn trong tab **Bị kẹt**.
   - Quản lý nhận được thông báo về hồ sơ nộp lại.

Đơn nghỉ đã duyệt **không hủy được trên web**, nên dùng tài khoản thử. Cần hủy thì nhờ BE.

## Ca 8 — Xem trên điện thoại

1. F12 → chế độ điện thoại (khoảng 390px), hoặc mở bằng điện thoại, khi đang có hồ sơ kẹt.
   - Các dòng xếp dọc, không tràn ngang; chọn và gỡ được như trên máy tính.

---

## Dọn dẹp sau khi test (bắt buộc)

- **Kích hoạt lại cán bộ A** và thử đăng nhập bằng A.
- Giao lại các hồ sơ thử cho cán bộ phù hợp, hoặc hủy nếu không cần giữ.
- Quản lý mở lại **Điều phối hồ sơ**: tab **Bị kẹt** về 0, hoặc chỉ còn số hồ sơ đã ghi ở Ca 1.

## Khi gặp lỗi

- "Không kiểm tra được tình trạng cán bộ, thử lại sau": lý do đã nhập vẫn còn, chờ một lát rồi bấm gửi lại. Nếu lặp lại nhiều lần thì báo BE.
- Lỗi khác: chụp màn hình, ghi mã hồ sơ, giờ thao tác và "Mã tra cứu" nếu có, gửi BE.

## Ghi kết quả

| Ca | Mục BE | Đạt / Không đạt | Ghi chú |
|---|---|---|---|
| 1 Ba tab, không có hồ sơ kẹt | 1 | | |
| 2 Khóa cán bộ → hiện ở tab Bị kẹt | 2 | | |
| 3 Bắt buộc lý do | 4 | | |
| 4 Gỡ một hồ sơ | 3 | | |
| 5 Chuyển cho cán bộ khác | 6 | | |
| 6 Cán bộ mở khóa lại | Mục 5 (lưu ý) | | |
| 7 Nộp lại khi cán bộ nghỉ | 5 | | |
| 8 Điện thoại | – | | |
