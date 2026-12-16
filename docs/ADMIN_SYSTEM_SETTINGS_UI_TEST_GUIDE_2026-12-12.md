# Hướng dẫn kiểm thử trên web — Cấu hình hệ thống (SYS-SETTINGS-1212)

Ngày: 12/12/2026. Áp dụng cho bản web có màn "Cấu hình hệ thống" mới. Mobile không có chức năng này.

> **Cập nhật 16/12/2026:** BE đã sửa lỗi 500 và deploy. **Ca 4 và Ca 5 test lại được.** Không trường hợp nào được phép báo lỗi 500 nữa.
>
> **Cấu hình dùng chung cho cả hệ thống:** sửa khi test thì hồ sơ thật cũng bị ảnh hưởng sau khoảng 30 giây. Test xong mỗi ca nên bấm **Về mặc định** ngay.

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
   - Có 3 tab: **AI**, **Tiền kiểm và giờ làm**, **Hệ thống**.
   - Tab **AI** chỉ có 4 mục: lượt AI rà soát hồ sơ, lượt AI hỗ trợ điền tờ khai, lượt AI mỗi người, tổng lượt AI toàn hệ thống.
   - Tab **Tiền kiểm và giờ làm** chỉ có 4 mục: thời hạn tiền kiểm, giờ bắt đầu, giờ kết thúc, ngày làm việc trong tuần.
   - Tab **Hệ thống** chỉ có 4 mục: dung lượng giấy tờ kèm theo, số lần đăng nhập sai trước khi khóa tạm, thời gian đếm đăng nhập sai, số ngày giữ bản sao lưu. Các mục kỹ thuật khác được ẩn và giữ mặc định; mục ẩn nào đang khác mặc định thì vẫn hiện.
   - Mỗi dòng chỉ có tên, giá trị và nút **Sửa**. Dòng đã sửa có thêm nhãn **Đã sửa** và nút **Về mặc định**.
   - Giá trị dễ đọc, ví dụ "45 giờ làm việc", "07:30", "Thứ Hai đến Thứ Sáu", "Có".
   - Bấm **Sửa**: hộp hiện mô tả, giá trị mặc định và khoảng cho phép.
   - Tab **Tiền kiểm và giờ làm** có dòng: "Chỉ áp dụng cho hồ sơ gửi sau khi lưu. Hồ sơ đang xử lý giữ hạn cũ."
   - Tab **AI**: hộp sửa của "Tổng lượt AI toàn hệ thống mỗi ngày" có cảnh báo "Tăng có thể vượt hạn mức miễn phí của Gemini."
3. Thu nhỏ cửa sổ (hoặc F12 → chế độ điện thoại): các dòng xếp dọc, không tràn ngang.

**Đạt khi:** đúng tất cả các điểm trên.

## Ca 2 — Kiểm tra nhập sai ngay trên màn (chưa gửi BE)

1. Tab **AI** → dòng "Lượt AI rà soát hồ sơ của người dân mỗi ngày" → **Sửa**.
2. Nhập giá trị `1001`, lý do `ab` → **Lưu thay đổi**.
   - Hiện cùng lúc: "Nhập số nguyên từ 0 đến 1.000." và "Lý do cần ít nhất 3 ký tự." Hộp vẫn mở.
3. Bấm **Hủy**.

**Đạt khi:** có 2 thông báo lỗi; danh sách không đổi.

## Ca 3 — Tăng lượt AI rà soát của người dân (3 → 5)

1. IT_ADMIN: dòng "Lượt AI rà soát hồ sơ của người dân mỗi ngày" → **Sửa** → nhập `5`, lý do `Thử tăng lượt AI` → **Lưu thay đổi**.
   - Hộp đóng, có thông báo "Đã lưu. Các dịch vụ áp dụng trong khoảng 30 giây."
   - Dòng hiện "5 lượt", nhãn **Đã sửa** và nút **Về mặc định**.
2. Chờ khoảng **30 giây**.
3. Trình duyệt 2, đăng nhập **người dân** → mở hồ sơ Bản nháp → bấm **AI hỗ trợ rà soát**, chờ AI trả lời.
4. **Trước mỗi lần bấm tiếp theo phải đổi hồ sơ** (tải thêm, thay hoặc xóa một giấy tờ). Nếu hồ sơ không đổi, BE trả lại kết quả cũ trong 24 giờ, thẻ AI ghi **"kết quả lần trước"** và lần đó **không tính lượt**.
5. Lặp lại, chỉ đếm những lần **không** có chữ "kết quả lần trước":
   - Lượt 4 và 5 vẫn chạy được (mức cũ là 3).
   - Lượt 6 bị chặn: "Bạn đã dùng hết **5** lượt AI hỗ trợ rà soát hồ sơ hôm nay…".
   - Lượt đã dùng trước đó trong ngày cũng được tính, nên dùng tài khoản hôm nay chưa rà soát lần nào.

**Cách thử nhanh hơn:** đặt giá trị là `1`, chờ 30 giây, rà soát một lần, đổi một giấy tờ rồi rà soát lần nữa → bị chặn và thông báo ghi số **1**.

**Đạt khi:** số lượt bị chặn và số trong thông báo khớp giá trị vừa đặt. Nếu thông báo vẫn ghi số **cũ** sau hơn 30 giây thì là lỗi BE: chụp lại thông báo và gửi BE.

## Ca 4 — Thời hạn tiền kiểm 54 giờ (3240 phút)

1. Người dân gửi tiền kiểm **hồ sơ thứ nhất** trước khi sửa. Ghi lại "Thời hạn phản hồi" ở màn chi tiết hồ sơ.
2. IT_ADMIN: tab **Tiền kiểm và giờ làm** → "Thời hạn tiền kiểm" → **Sửa**.
3. Nhập `54,3` → lý do bất kỳ → **Lưu thay đổi** → hiện "Số giờ chỉ được lẻ 0,5 (ví dụ 45 hoặc 45,5)."
4. Nhập `54` → **Lưu thay đổi** → dòng hiện "54 giờ làm việc".
5. Chờ khoảng 30 giây. Người dân gửi tiền kiểm **hồ sơ thứ hai**.
6. So sánh: hạn của hồ sơ thứ hai xa hơn (thêm 9 giờ làm việc so với cách tính cũ). Mở lại hồ sơ thứ nhất: **hạn không đổi**.

**Đạt khi:** hồ sơ mới có hạn xa hơn, hồ sơ cũ giữ hạn cũ.

7. Màn chi tiết hồ sơ của người dân ghi "Thời hạn phản hồi:" + ngày giờ, **không** còn chữ "45 giờ".
8. IT_ADMIN bấm **Về mặc định** ở "Thời hạn tiền kiểm" → dòng trở lại "45 giờ làm việc", mất nhãn **Đã sửa**.

## Ca 5 — Giờ bắt đầu làm việc: lưu 08:00 và chặn giờ sai

1. Tab **Tiền kiểm và giờ làm** → "Giờ bắt đầu làm việc" → **Sửa**.
2. Chọn `08:00` → lý do → **Lưu thay đổi** → lưu được, dòng hiện "08:00" và nhãn **Đã sửa**. (Trước 16/12 bước này báo lỗi 500.)
3. Bấm **Sửa** lại, chọn `17:00` (giờ kết thúc đang là 16:30) → lý do → **Lưu thay đổi**.
   - Hiện "Giờ bắt đầu phải trước giờ kết thúc (hiện là 16:30)." Không có gì được lưu.
4. Bấm **Hủy**, rồi **Về mặc định** dòng "Giờ bắt đầu làm việc" → trở lại "07:30".
5. (Tùy chọn, thử BE chặn) Mở 2 tab cùng tài khoản IT_ADMIN, cùng vào màn này: tab A sửa "Giờ kết thúc" thành `08:00` rồi lưu; tab B (chưa tải lại) sửa "Giờ bắt đầu" thành `09:00` rồi lưu → BE trả lỗi, hộp hiện câu báo lỗi của BE (nói rõ giờ bắt đầu phải nhỏ hơn giờ kết thúc). Sau đó trả hai giờ về mặc định.

**Đạt khi:** lưu được 08:00; không lưu được giờ bắt đầu ≥ giờ kết thúc; có thông báo dễ hiểu.

## Ca 6 — Các ô nhập đặc biệt

- **Ngày làm việc trong tuần** → **Sửa**: bỏ chọn hết → **Lưu** → "Chọn ít nhất một ngày làm việc." Chọn lại Thứ Hai–Thứ Sáu và thêm **Thứ Bảy** → lưu → dòng hiện "Thứ Hai đến Thứ Bảy".
  - **Kiểm tra có tác dụng thật:** sau khi lưu chờ 30 giây, cho người dân gửi tiền kiểm **lần đầu** một hồ sơ nháp mới (hồ sơ đã từng gửi giữ lịch cũ), rồi xem "Thời hạn phản hồi". Với 45 giờ và giờ làm 07:30–16:30, hạn là đúng 5 ngày làm việc sau lúc gửi. Ví dụ gửi Thứ Ba 15/12 lúc 09:00, không có ngày nghỉ:
    - Thứ Hai–Thứ Sáu: hạn **Thứ Ba 22/12 09:00**.
    - Thêm Thứ Bảy: hạn **Thứ Hai 21/12 09:00** (sớm hơn một ngày vì Thứ Bảy được tính).
  - Cách chắc nhất: gửi một hồ sơ trước khi đổi và một hồ sơ sau khi đổi trong cùng buổi, rồi so hai hạn.

Sau ca này bấm **Về mặc định** cho các dòng vừa sửa (xem Ca 8).

## Ca 7 — Hai người cùng sửa một mục (xung đột)

1. Trình duyệt A và B cùng đăng nhập IT_ADMIN, cùng mở **Cấu hình hệ thống**.
2. Cả hai bấm **Sửa** dòng "Số lần đăng nhập sai trước khi khóa tạm" (tab Hệ thống).
3. A nhập `8`, lý do → **Lưu** → thành công.
4. B (hộp vẫn đang mở) nhập `6`, lý do `Thử xung đột` → **Lưu**.
   - Hộp của B **vẫn mở**, khung vàng: "Cấu hình vừa được người khác sửa. Đã tải giá trị mới nhất: 8 lần…". Ô giá trị vẫn là `6`, lý do vẫn giữ.
5. B bấm **Lưu thay đổi** lần nữa → lưu thành công, dòng hiện "6 lần".

**Đạt khi:** lần lưu đầu của B bị từ chối, không mất nội dung đã nhập, lần sau lưu được.

## Ca 8 — Về mặc định và nhật ký

1. Ở một dòng đã sửa (ví dụ "Lượt AI rà soát…") bấm **Về mặc định**.
2. Hộp hiện giá trị đang dùng → giá trị mặc định. Để trống lý do → **Về mặc định** → báo cần lý do. Nhập lý do `Hết đợt thử` → **Về mặc định**.
   - Thông báo "Đã lưu…", dòng trở về giá trị mặc định, mất nhãn **Đã sửa** và nút "Về mặc định".
3. Bấm **Lịch sử** (đầu màn) → tab **Cấu hình** của Nhật ký hoạt động.
   - Có các dòng sửa ở các ca trên (tên cấu hình, giá trị cũ → mới, người thực hiện, lý do).
   - Dòng khôi phục có chữ "(về mặc định)" sau giá trị. IP và mã tra cứu nằm trong **Chi tiết** → **Thông tin kỹ thuật**.

**Đạt khi:** dòng về giá trị mặc định, nhật ký có bản ghi khôi phục.

## Ca 9 — Vai trò khác IT_ADMIN bị chặn

1. Đăng nhập cán bộ hoặc Manager.
   - Không thấy menu **Cấu hình hệ thống**. Gõ thẳng `/admin` → không vào được màn quản trị.
2. (Tùy chọn, cho người biết dùng DevTools) Với tài khoản đó, gọi `GET /api/v1/system/settings` → nhận **403**.

## Ca 10 — Thông báo dung lượng tệp không còn ghi cứng số (mục 5)

1. Người dân mở hồ sơ Bản nháp: dưới ô tải giấy tờ chỉ ghi loại tệp ("PDF, ảnh chụp (JPG, PNG, HEIC) hoặc Word"), **không** ghi "Tối đa 20 MB".
2. IT_ADMIN đặt "Dung lượng giấy tờ kèm theo tối đa" = `1` MB → chờ 30 giây.
3. Người dân tải một tệp khoảng 2–5 MB → báo lỗi có số **1 MB** (câu của BE), không phải "20 MB".
4. Trả "Dung lượng giấy tờ kèm theo tối đa" **Về mặc định**.

---

## Dọn dẹp sau khi test

- **Bắt buộc:** dòng nào còn nhãn **Đã sửa** thì bấm **Về mặc định**, cho tới khi cả 3 tab đều hết. Không có nút đặt lại tất cả một lần.
- Kiểm riêng "Lượt AI rà soát hồ sơ của người dân mỗi ngày" (tab AI) phải là **3 lượt**; mục này từng bị để lại giá trị thử.
- Hủy các hồ sơ thử nếu không cần giữ.

## Nếu vẫn gặp lỗi 500 khi lưu

Hộp sửa hiện khung vàng "Chưa chắc thay đổi đã được lưu…". Mở F12 → **Network**, bấm yêu cầu màu đỏ và gửi BE: tên mục, giá trị đã nhập, giờ bấm lưu (giờ Việt Nam) và `traceId` trong phần Response.

## Hai kịch bản của BE không test được trên giao diện

Mục "Tạm dừng khi chờ bổ sung" (`deadline.pauseOnRevision`) và "nhiệt độ AI" (`ai.reviewTemperaturePercent`) đang **ẩn** vì màn hình chỉ giữ 12 mục cần thiết, nên kịch bản 4 và 5 trong file BE ngày 16/12 phải thử bằng API. Nhờ BE nghiệm thu hai mục này.

## Ghi kết quả

| Ca | Đạt / Không đạt | Ghi chú (ảnh chụp, mã tra cứu nếu có lỗi) |
|---|---|---|
| 1 Hiển thị | | |
| 2 Nhập sai | | |
| 3 Lượt AI 3 → 5 | | |
| 4 Hạn tiền kiểm 54 giờ | | |
| 5 Giờ bắt đầu 08:00 / chặn giờ sai | | |
| 6 Ô nhập đặc biệt | | |
| 7 Xung đột | | |
| 8 Về mặc định + nhật ký | | |
| 9 Chặn quyền | | |
| 10 Dung lượng tệp | | |
