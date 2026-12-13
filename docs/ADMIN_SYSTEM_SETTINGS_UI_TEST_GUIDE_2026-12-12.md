# Hướng dẫn kiểm thử trên web — Cấu hình hệ thống (SYS-SETTINGS-1212)

Ngày: 12/12/2026. Áp dụng cho bản web có màn "Cấu hình hệ thống" mới. Mobile không có chức năng này.

## Chuẩn bị

- Web đã chạy (`npm run dev` → http://localhost:5173, hoặc bản đã deploy) và trỏ tới gateway đã có bản BE DEPLOY-1212.
- 3 tài khoản:
  - **IT_ADMIN** (bắt buộc).
  - **Người dân** có 1 hồ sơ *Bản nháp* đã tải đủ giấy tờ (để thử lượt AI và hạn tiền kiểm). Nên có thêm 1 hồ sơ nháp thứ hai.
  - Một vai trò **khác IT_ADMIN** (cán bộ hoặc Manager) để thử chặn quyền.
- 2 trình duyệt (hoặc 1 cửa sổ thường + 1 cửa sổ ẩn danh) để đăng nhập song song.
- Ghi lại giá trị ban đầu của các mục sẽ sửa; cuối buổi bấm **Về mặc định** để trả hệ thống về như cũ.

Cách vào màn: đăng nhập IT_ADMIN → menu trái **Cấu hình hệ thống**.

---

## Ca 1 — Màn hiển thị đủ và đúng

1. Vào **Cấu hình hệ thống**.
2. Kiểm tra:
   - Có 3 tab: **AI và hạn mức**, **Tiền kiểm và giờ làm**, **Tệp, đăng nhập, hệ thống**.
   - Tổng khoảng 30 dòng (bấm qua cả 3 tab). Lần đầu, mọi dòng có nhãn **Mặc định**, không có nút "Về mặc định".
   - Mỗi dòng có: tên tiếng Việt, mô tả, giá trị dễ đọc (ví dụ "45 giờ làm việc", "07:30", "Thứ Hai đến Thứ Sáu", "Có"), dòng "Cho phép: … · Mặc định: …".
   - Tab **Tiền kiểm và giờ làm** có khung vàng: "Giá trị mới chỉ áp dụng cho hồ sơ gửi tiền kiểm sau lúc lưu. Hồ sơ đang xử lý giữ hạn cũ."
   - Tab **AI và hạn mức**: dòng "Tổng lượt AI toàn hệ thống mỗi ngày" và "Độ dài tối đa câu trả lời AI" có cảnh báo "Tăng có thể vượt hạn mức miễn phí của Gemini."
   - Tab **Tệp, đăng nhập, hệ thống**: nhóm "Dung lượng tệp tải lên" có chữ "Tối đa 20 MB."; hai dòng thời hạn phiên đăng nhập có cảnh báo "Chỉ áp dụng cho lần đăng nhập/làm mới phiên sau lúc lưu."
3. Thu nhỏ cửa sổ (hoặc F12 → chế độ điện thoại): các dòng xếp dọc, không tràn ngang.

**Đạt khi:** đúng tất cả các điểm trên.

## Ca 2 — Kiểm tra nhập sai ngay trên màn (chưa gửi BE)

1. Tab **AI và hạn mức** → dòng "Lượt AI rà soát hồ sơ của người dân mỗi ngày" → **Sửa**.
2. Nhập giá trị `1001`, lý do `ab` → **Lưu thay đổi**.
   - Hiện cùng lúc: "Nhập số nguyên từ 0 đến 1.000." và "Lý do cần ít nhất 3 ký tự." Hộp vẫn mở.
3. Bấm **Hủy**.

**Đạt khi:** có 2 thông báo lỗi; danh sách không đổi.

## Ca 3 — Tăng lượt AI rà soát của người dân (3 → 5)

1. IT_ADMIN: dòng "Lượt AI rà soát hồ sơ của người dân mỗi ngày" → **Sửa** → nhập `5`, lý do `Thử tăng lượt AI` → **Lưu thay đổi**.
   - Hộp đóng, có thông báo "Đã lưu. Các dịch vụ áp dụng trong khoảng 30 giây."
   - Dòng hiện "5 lượt", "Đã sửa bởi <tên đăng nhập> lúc <giờ>", có thêm nút **Về mặc định**. Tab có chữ "(1 đã sửa)".
2. Chờ khoảng **30 giây**.
3. Trình duyệt 2, đăng nhập **người dân** → mở hồ sơ Bản nháp → bấm **AI hỗ trợ rà soát** 4 lần (mỗi lần chờ AI trả lời xong).
   - Lần thứ 4 vẫn chạy được (trước đây quá 3 lượt sẽ bị chặn).
   - Nếu hôm nay tài khoản đã dùng lượt, lần bị chặn sẽ là lượt thứ 6. Thông báo hết lượt phải nêu đúng số **5** (câu của BE), không phải "3".

**Đạt khi:** lượt 4 chạy được; thông báo hết lượt (nếu gặp) ghi số mới.

## Ca 4 — Thời hạn tiền kiểm 54 giờ (3240 phút)

1. Người dân gửi tiền kiểm **hồ sơ thứ nhất** trước khi sửa. Ghi lại "Thời hạn phản hồi" ở màn chi tiết hồ sơ.
2. IT_ADMIN: tab **Tiền kiểm và giờ làm** → "Thời hạn tiền kiểm" → **Sửa**.
3. Nhập `54,3` → lý do bất kỳ → **Lưu thay đổi** → hiện "Số giờ chỉ được lẻ 0,5 (ví dụ 45 hoặc 45,5)."
4. Nhập `54` → dưới ô hiện "Sẽ lưu: 54 giờ làm việc (3240 phút làm việc)" → **Lưu thay đổi** → dòng hiện "54 giờ làm việc".
5. Chờ khoảng 30 giây. Người dân gửi tiền kiểm **hồ sơ thứ hai**.
6. So sánh: hạn của hồ sơ thứ hai xa hơn (thêm 9 giờ làm việc so với cách tính cũ). Mở lại hồ sơ thứ nhất: **hạn không đổi**.

**Đạt khi:** hồ sơ mới có hạn xa hơn, hồ sơ cũ giữ hạn cũ.

7. Màn chi tiết hồ sơ của người dân ghi "Thời hạn phản hồi:" + ngày giờ, **không** còn chữ "45 giờ".

**Thêm (tạm dừng khi chờ bổ sung):** đặt "Tạm dừng hạn khi chờ bổ sung" = **Không**, chờ 30 giây, gửi tiền kiểm một hồ sơ mới rồi để cán bộ yêu cầu bổ sung → màn người dân vẫn hiện "Thời hạn phản hồi: <ngày giờ>", **không** hiện "đang tạm dừng". Khi đặt lại **Có** (mặc định), hồ sơ chờ bổ sung hiện "Thời hạn phản hồi đang tạm dừng".

## Ca 5 — Giờ bắt đầu sau giờ kết thúc bị chặn

1. Tab **Tiền kiểm và giờ làm** → "Giờ bắt đầu làm việc" → **Sửa**.
2. Chọn giờ `17:00` (giờ kết thúc đang là 16:30) → lý do → **Lưu thay đổi**.
   - Hiện "Giờ bắt đầu phải trước giờ kết thúc (hiện là 16:30)." Không có gì được lưu.
3. (Tùy chọn, thử BE chặn) Mở 2 tab cùng tài khoản IT_ADMIN: tab A sửa "Giờ kết thúc" thành `08:00` rồi lưu; tab B (chưa tải lại) sửa "Giờ bắt đầu" thành `09:00` rồi lưu → BE trả lỗi, hộp hiện câu báo lỗi của BE (nói rõ giờ bắt đầu phải nhỏ hơn giờ kết thúc). Sau đó trả hai giờ về mặc định.

**Đạt khi:** không lưu được giờ bắt đầu ≥ giờ kết thúc; có thông báo dễ hiểu.

## Ca 6 — Các ô nhập đặc biệt

- **Ngày làm việc trong tuần** → **Sửa**: bỏ chọn hết → **Lưu** → "Chọn ít nhất một ngày làm việc." Chọn lại Thứ Hai–Thứ Sáu và thêm **Thứ Bảy** → thấy "Sẽ lưu: Thứ Hai đến Thứ Bảy" → lưu → dòng hiện "Thứ Hai đến Thứ Bảy".
- **Tạm dừng hạn khi chờ bổ sung** → **Sửa**: chọn **Không** → lưu → dòng hiện "Không".
- **Độ ngẫu nhiên khi AI rà soát** (tab AI) → **Sửa**: ô hiện `0,2`. Nhập `2,5` → báo lỗi khoảng 0–2. Tích **Dùng mặc định Gemini** → lưu → dòng hiện "Mặc định của Gemini".

Sau ca này bấm **Về mặc định** cho các dòng vừa sửa (xem Ca 8).

## Ca 7 — Hai người cùng sửa một mục (xung đột)

1. Trình duyệt A và B cùng đăng nhập IT_ADMIN, cùng mở **Cấu hình hệ thống**.
2. Cả hai bấm **Sửa** dòng "Số ngày thống kê tính lại mỗi lần" (tab Tệp, đăng nhập, hệ thống).
3. A nhập `10`, lý do → **Lưu** → thành công.
4. B (hộp vẫn đang mở) nhập `14`, lý do `Thử xung đột` → **Lưu**.
   - Hộp của B **vẫn mở**, khung vàng: "Cấu hình vừa được người khác sửa. Đã tải giá trị mới nhất: 10 ngày…". Ô giá trị vẫn là `14`, lý do vẫn giữ.
5. B bấm **Lưu thay đổi** lần nữa → lưu thành công, dòng hiện "14 ngày".

**Đạt khi:** lần lưu đầu của B bị từ chối, không mất nội dung đã nhập, lần sau lưu được.

## Ca 8 — Về mặc định và nhật ký

1. Ở một dòng đã sửa (ví dụ "Lượt AI rà soát…") bấm **Về mặc định**.
2. Hộp hiện "Đang dùng" và "Mặc định". Để trống lý do → **Về mặc định** → báo cần lý do. Nhập lý do `Hết đợt thử` → **Về mặc định**.
   - Thông báo "Đã lưu…", dòng trở lại nhãn **Mặc định**, mất nút "Về mặc định".
3. Bấm **Xem lịch sử thay đổi** (cuối màn) → tab **Thay đổi cấu hình** của Nhật ký.
   - Có các dòng sửa ở các ca trên (giá trị cũ → mới, lý do).
   - Dòng khôi phục có chữ nhỏ **Khôi phục mặc định**; bấm **Chi tiết** → mục "Hành động" ghi "Khôi phục mặc định".

**Đạt khi:** dòng về "Mặc định", nhật ký có bản ghi khôi phục.

## Ca 9 — Vai trò khác IT_ADMIN bị chặn

1. Đăng nhập cán bộ hoặc Manager.
   - Không thấy menu **Cấu hình hệ thống**. Gõ thẳng `/admin` → không vào được màn quản trị.
2. (Tùy chọn, cho người biết dùng DevTools) Với tài khoản đó, gọi `GET /api/v1/system/settings` → nhận **403**.

## Ca 10 — Thông báo dung lượng tệp không còn ghi cứng số (mục 5)

1. Người dân mở hồ sơ Bản nháp: dưới ô tải giấy tờ chỉ ghi loại tệp ("PDF, ảnh chụp (JPG, PNG, HEIC) hoặc Word"), **không** ghi "Tối đa 20 MB".
2. IT_ADMIN đặt "Dung lượng giấy tờ kèm theo tối đa" = `1` MB → chờ 30 giây.
3. Người dân tải một tệp khoảng 2–5 MB → báo lỗi có số **1 MB** (câu của BE), không phải "20 MB".
4. (Tương tự, tùy chọn) Ảnh đại diện, mẫu Word, PDF kiến thức AI, tệp đơn nghỉ: đặt giới hạn nhỏ rồi tải tệp lớn hơn → thông báo theo số mới.
5. Trả "Dung lượng giấy tờ kèm theo tối đa" **Về mặc định**.

---

## Dọn dẹp sau khi test

- Tab nào còn chữ "(n đã sửa)" thì bấm **Về mặc định** từng dòng cho tới khi cả 3 tab đều hết.
- Hủy các hồ sơ thử nếu không cần giữ.

## Ghi kết quả

| Ca | Đạt / Không đạt | Ghi chú (ảnh chụp, mã tra cứu nếu có lỗi) |
|---|---|---|
| 1 Hiển thị | | |
| 2 Nhập sai | | |
| 3 Lượt AI 3 → 5 | | |
| 4 Hạn tiền kiểm 54 giờ | | |
| 5 Giờ bắt đầu > kết thúc | | |
| 6 Ô nhập đặc biệt | | |
| 7 Xung đột | | |
| 8 Về mặc định + nhật ký | | |
| 9 Chặn quyền | | |
| 10 Dung lượng tệp | | |
