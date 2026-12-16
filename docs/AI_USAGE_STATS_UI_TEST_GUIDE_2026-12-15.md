# Hướng dẫn kiểm thử trên web — Thống kê lượt dùng AI (AI-USAGE-STATS-1213)

Ngày: 15/12/2026. Áp dụng cho bản web có commit `ea4e7af` trở đi. Mobile không có chức năng này.

Điều cần kiểm tra chính: màn hình tách rõ **số lượt** và **số người**. Một người hỏi AI 5 lần là **5 lượt**, nhưng chỉ **1 người dùng**.

## Chuẩn bị

- Web đã chạy (`npm run dev` → http://localhost:5173, hoặc bản đã deploy) và trỏ tới gateway đã có bản BE DEPLOY-1213.
- Tài khoản:
  - **Quản lý thủ tục** (PROCEDURE_MANAGER) hoặc **IT_ADMIN**: để xem thống kê. Ca 5 bắt buộc có IT_ADMIN.
  - **Người dân A**: **hôm nay chưa dùng AI lần nào**, có 1 hồ sơ *Bản nháp* đã tải giấy tờ.
  - **Cán bộ** hoặc **Manager**: để thử chặn quyền.
- 2 trình duyệt, hoặc 1 cửa sổ thường và 1 cửa sổ ẩn danh: một bên xem thống kê, một bên dùng AI.
- Nên test lúc ít người dùng hệ thống. Người khác dùng AI cùng lúc cũng làm số tăng.

**Cách vào màn:** đăng nhập → menu trái **Dữ liệu kiến thức AI** → tab **Lượt dùng AI**.

**Cách so số:** chọn **Hôm nay**, bấm **Làm mới**, ghi số trước; dùng AI xong bấm **Làm mới** lại rồi so. Số không tự nhảy.

| Thời điểm | Tổng lượt | Người dùng duy nhất | Lượt của khách | Bị từ chối |
|---|---|---|---|---|
| Ban đầu | | | | |
| Sau Ca 2 | | | | |
| Sau Ca 3 | | | | |
| Sau Ca 5 | | | | |

---

## Ca 1 — Màn hiển thị đủ

1. Vào tab **Lượt dùng AI**. Nút **7 ngày** đang được chọn.
2. Kiểm tra từ trên xuống:
   - Dòng "Kỳ thống kê: … – … (7 ngày, giờ Việt Nam)", ngày cuối là hôm nay.
   - 4 ô số: **Tổng lượt sử dụng** (kèm "Thành công … · Lỗi …"), **Số người dùng duy nhất**, **Lượt của khách chưa đăng nhập**, **Lượt bị từ chối do hết hạn mức**.
   - Bảng **Theo chức năng** và biểu đồ **Theo ngày**.
   - Dòng "Nguồn dữ liệu: … Cập nhật lúc …", đúng giờ Việt Nam.
   - Phần **Hạn mức hôm nay**.
3. Bấm nút **(i)** ở từng ô số: hiện câu giải thích; bấm lần nữa thì ẩn.

**Đạt khi:** đủ các phần trên và Thành công + Lỗi = Tổng lượt sử dụng.

Nếu chỉ thấy bảng cũ (cột Thao tác / Thành công / Lỗi / Bị từ chối / Token), không có 4 ô số: web đang gọi BE chưa có bản mới. Dừng test và báo lại.

## Ca 2 — Một người hỏi 3 lần: 3 lượt, 1 người (quan trọng nhất)

1. Cửa sổ xem thống kê: chọn **Hôm nay** → **Làm mới** → ghi số ban đầu.
2. Cửa sổ kia: đăng nhập **người dân A**, mở trợ lý AI, hỏi **3 câu**, chờ trả lời xong từng câu.
3. Quay lại thống kê → **Làm mới**.

**Đạt khi:**

- Tổng lượt sử dụng **tăng 3**.
- Số người dùng duy nhất **chỉ tăng 1**.
- Lượt của khách **không đổi**.

Nếu tài khoản A đã dùng AI trong ngày thì số người **không tăng**; đó là đúng, không phải lỗi.

## Ca 3 — Khách chưa đăng nhập hỏi 2 lần

1. Mở cửa sổ ẩn danh, **không đăng nhập**, vào Trang chủ, mở trợ lý AI và hỏi **2 câu**.
2. Quay lại thống kê → **Làm mới**.

**Đạt khi:**

- Tổng lượt sử dụng **tăng 2**.
- Lượt của khách chưa đăng nhập **tăng 2**.
- Số người dùng duy nhất **không đổi** (hệ thống không đếm được số khách).
- Ở **Hạn mức hôm nay**, ô "Khách chưa đăng nhập hôm nay" cũng tăng 2.

## Ca 4 — Bảng "Theo chức năng"

1. Vẫn chọn **Hôm nay**, xem bảng **Theo chức năng**.
   - Các câu hỏi ở Ca 2 và Ca 3 nằm ở dòng "Trợ lý AI trả lời câu hỏi" và/hoặc "Trợ lý AI trả lời có tra cứu kho kiến thức".
2. Người dân A mở hồ sơ *Bản nháp* → bấm **AI hỗ trợ rà soát**, chờ xong → **Làm mới** thống kê.
   - Dòng "Người dân nhờ AI rà soát hồ sơ" tăng 1 lượt.
   - Nếu AI báo lỗi "AI chưa xử lý được yêu cầu…" (503): lượt đó vẫn tính vào **Lượt** và cột **Lỗi** tăng 1. Thống kê như vậy là đúng.
   - Nếu thẻ AI ghi "kết quả lần trước": AI không được gọi lại nên số **không tăng**.
3. Xem dòng **Cả kỳ** ở cuối bảng.

**Đạt khi:**

- 4 số ở dòng **Cả kỳ** khớp tổng lượt, số người dùng duy nhất, số lỗi và số bị từ chối ở các ô phía trên.
- Người dân A xuất hiện ở nhiều chức năng nhưng **Cả kỳ** chỉ tính là 1 người. Vì vậy cộng cột "Người dùng duy nhất" có thể ra số lớn hơn dòng Cả kỳ; đó là đúng.

## Ca 5 — Lượt bị từ chối không tính vào tổng

1. Đăng nhập **IT_ADMIN** → **Cấu hình hệ thống** → tab **AI** → "Lượt AI rà soát hồ sơ của người dân mỗi ngày" → **Sửa** → nhập `1`, lý do `Thử thống kê lượt AI` → **Lưu thay đổi**. Chờ khoảng **30 giây**.
2. Người dân A phải đã rà soát hồ sơ 1 lần trong hôm nay (Ca 4; lần bị lỗi 503 cũng tính). Nếu chưa thì bấm **AI hỗ trợ rà soát** một lần.
3. Thống kê → **Hôm nay** → **Làm mới** → ghi số.
4. Người dân A **đổi một giấy tờ** trong hồ sơ (thêm, thay hoặc xóa) rồi bấm rà soát lại → bị chặn: "Bạn đã dùng hết 1 lượt AI hỗ trợ rà soát hồ sơ hôm nay…".
5. Thống kê → **Làm mới**.

**Đạt khi:**

- Lượt bị từ chối do hết hạn mức **tăng 1**.
- Tổng lượt sử dụng và Số người dùng duy nhất **không đổi**.

**Làm ngay sau ca này:** IT_ADMIN bấm **Về mặc định** ở mục vừa sửa.

## Ca 6 — Biểu đồ "Theo ngày"

1. Chọn **7 ngày**, rê chuột trên biểu đồ: hiện ngày, số Lượt và số Người dùng.
2. Bấm **Xem bảng dữ liệu** dưới biểu đồ.

**Đạt khi:**

- Bảng có đủ 7 ngày; ngày không ai dùng ghi 0.
- Cộng cột **Lượt** của 7 ngày **bằng** Tổng lượt sử dụng.
- Cộng cột **Người dùng** có thể **lớn hơn** Số người dùng duy nhất, vì một người dùng nhiều ngày được tính ở từng ngày. Dưới biểu đồ có câu giải thích điều này.

## Ca 7 — Đổi khoảng thời gian

1. Bấm lần lượt **Hôm nay**, **7 ngày**, **30 ngày**, **90 ngày**.

**Đạt khi:**

- Dòng "Kỳ thống kê" đổi đúng: 1, 7, 30, 90 ngày và luôn kết thúc ở hôm nay.
- Kỳ dài hơn thì Tổng lượt **bằng hoặc lớn hơn** kỳ ngắn hơn.
- Phần **Hạn mức hôm nay** không phụ thuộc kỳ đang chọn.
- Kỳ chưa có lượt nào thì hiện "Chưa có lượt dùng AI nào từ … đến …".

BE chỉ cho xem tối đa 93 ngày. Màn hình chỉ có đến 90 ngày nên không cần thử lỗi này trên giao diện.

## Ca 8 — Hạn mức hôm nay và Token

1. Xem **Hạn mức hôm nay**: ô "Toàn hệ thống hôm nay" ghi dạng *đã dùng / tối đa*, có thanh màu. Số tối đa khớp mục "Tổng lượt AI toàn hệ thống mỗi ngày" ở **Cấu hình hệ thống**.
2. Chọn **Hôm nay**: số đã dùng của toàn hệ thống bằng **Tổng lượt sử dụng**.
3. Mở **Token Gemini theo chức năng (theo dõi chi phí)**: có bảng Chức năng / Token. Các dòng "Chuẩn bị…" (nếu có) ghi "Không tính vào lượt sử dụng".

**Đạt khi:** đúng cả 3 điểm.

## Ca 9 — Quyền xem

1. Đăng nhập **Quản lý thủ tục**, rồi **IT_ADMIN**: cả hai mở được tab **Lượt dùng AI** và thấy cùng số liệu (chọn cùng kỳ, bấm Làm mới).
2. Đăng nhập **cán bộ** hoặc **Manager**: menu **không có** "Dữ liệu kiến thức AI".

**Đạt khi:** chỉ hai vai trò ở bước 1 xem được.

## Ca 10 — Màn hình điện thoại

1. F12 → chế độ điện thoại (khoảng 390px), mở lại tab **Lượt dùng AI**.

**Đạt khi:** các ô số xếp 2 cột, không chữ nào bị cắt; trang không tràn ngang (riêng bảng được vuốt ngang); bấm được các nút khoảng thời gian, Làm mới và (i).

---

## Dọn dẹp sau khi test

- Kiểm tra "Lượt AI rà soát hồ sơ của người dân mỗi ngày" đã **Về mặc định** (Ca 5).
- Lượt AI đã dùng khi test không xóa được, vẫn nằm trong thống kê.

## Khi có lỗi

Chụp màn hình, ghi lại khoảng thời gian đang chọn, số trước và sau, giờ thao tác và mã tra cứu (nếu có).

## Ghi kết quả

| Ca | Đạt / Không đạt | Ghi chú |
|---|---|---|
| 1 Màn hiển thị đủ | | |
| 2 Một người hỏi 3 lần | | |
| 3 Khách hỏi 2 lần | | |
| 4 Theo chức năng | | |
| 5 Bị từ chối | | |
| 6 Theo ngày | | |
| 7 Đổi khoảng thời gian | | |
| 8 Hạn mức và Token | | |
| 9 Quyền xem | | |
| 10 Điện thoại | | |
