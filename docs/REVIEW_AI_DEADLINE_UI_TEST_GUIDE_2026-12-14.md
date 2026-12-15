# Hướng dẫn kiểm thử trên web — Nhận xét từ gợi ý AI và hồ sơ trễ hạn (REVIEW-AI-DEADLINE-1213)

Ngày: 14/12/2026. Áp dụng cho bản web có thay đổi FE-REVIEW-AI-DEADLINE-1213. Mobile không có chức năng này (chỉ màn cán bộ và Manager).

## Chuẩn bị

- Web đã chạy (`npm run dev` → http://localhost:5173, hoặc bản đã deploy) và trỏ tới gateway đã có bản BE DEPLOY-1213b (AIOCR + ApplicationWorkflow, migration `CommentSource`).
- Tài khoản:
  - **Cán bộ Một cửa A** (bắt buộc): đang thụ lý hồ sơ **HS-20261210-00000114** ở trạng thái *Đang kiểm tra*. Nếu chưa, vào **Chờ tiền kiểm** → nhận hồ sơ.
  - **Cán bộ Một cửa B**: cùng phường, không thụ lý hồ sơ trên (để thử chặn).
  - **Manager** cùng phường.
  - **Người dân** chủ hồ sơ HS-20261210-00000114 (để xem nhận xét phía người dân).
- Hồ sơ cho phần trễ hạn:
  - 1 hồ sơ **đang quá hạn** (đang kiểm tra, đã qua hạn tiền kiểm) do cán bộ A thụ lý.
  - 1 hồ sơ **cũ đã tiếp nhận/sẵn sàng sau hạn** (nếu có).
- 2 trình duyệt (hoặc 1 cửa sổ thường + 1 cửa sổ ẩn danh) để đăng nhập song song.
- Mỗi lần bấm **Rà soát** là dùng một lượt AI của cán bộ; nếu hết lượt, thẻ AI sẽ hiện thông báo/đếm ngược.

Cách vào màn thụ lý: đăng nhập cán bộ A → **Hồ sơ nghiệp vụ** → **Tất cả hồ sơ** → mở hồ sơ → tab **Tờ khai & giấy tờ**.

---

## Phần 1 — Thêm nhận xét từ gợi ý AI

### Ca 1 — Thẻ AI hiện từng điểm kèm nút thêm

1. Cán bộ A mở HS-20261210-00000114 → tab **Tờ khai & giấy tờ** → thẻ **AI hỗ trợ rà soát** → bấm **Rà soát**, chờ AI trả lời.
2. Kiểm tra:
   - Dòng đầu "AI gợi ý cần xem N điểm" và câu tóm tắt.
   - Mỗi điểm có tên mục (chữ nhỏ) hoặc "Cả hồ sơ" nếu là điểm chung, nhãn ("Thiếu giấy tờ" / "AI thấy" / "Thông tin lệch"), câu AI viết, và nút **Thêm vào nhận xét**.
   - Có ít nhất một điểm gắn mục **"Bản gốc Giấy chứng nhận đã cấp"**; điểm đó có thêm nút **Đến mục này**.
   - Nếu có điểm đã gắn mục: phía trên danh sách có dòng "Thêm gợi ý của AI thành nhận xét…" và nút **Thêm tất cả (N)**.
3. Bấm **Đến mục này** ở điểm "Bản gốc Giấy chứng nhận đã cấp" → màn cuộn tới đúng mục đó.

**Đạt khi:** đủ các điểm trên. AI không tự thêm nhận xét nào: ô "Nhận xét đang mở" ở đầu màn vẫn giữ số cũ.

### Ca 2 — Thêm một nhận xét có mục sẵn

1. Ở điểm gắn mục "Bản gốc Giấy chứng nhận đã cấp" bấm **Thêm vào nhận xét**.
2. Hộp **Thêm nhận xét từ gợi ý AI** hiện:
   - Khung "AI thấy: …" (câu của AI).
   - **Mục nhận xét**: "Bản gốc Giấy chứng nhận đã cấp" (chỉ đọc, không chọn được).
   - **Nội dung gửi người dân**: đã điền sẵn câu gợi ý (ví dụ "Đề nghị Ông/Bà bổ sung…"), có bộ đếm "…/4.000 ký tự".
3. Sửa câu (thêm vài chữ) → **Thêm nhận xét**.
   - Hộp đóng, thông báo "Đã thêm nhận xét."
   - Nút ở điểm đó đổi thành **✓ Đã thêm**.
   - "Nhận xét đang mở" tăng 1.
   - Bấm **Đến mục này** → dưới mục có nhận xét vừa thêm với **đúng câu đã sửa** và nhãn tím nhỏ **Từ gợi ý AI**.
4. Bấm **Hủy** ở một điểm khác (mở hộp rồi Hủy) → không có gì được thêm.

**Đạt khi:** nhận xét được thêm đúng mục, đúng nội dung đã sửa, có nhãn "Từ gợi ý AI".

### Ca 3 — Điểm chung: phải chọn mục trước khi lưu

1. Ở một điểm ghi **Cả hồ sơ** (AI chưa gắn mục) bấm **Thêm vào nhận xét**. (Nếu lần rà soát này không có điểm chung, bấm **Rà soát lại** hoặc bỏ qua ca này.)
2. Hộp hiện "AI chưa gắn điểm này với mục nào. Chọn mục người dân cần sửa." và ô **Mục nhận xét** = "Chọn mục…". Nút **Thêm nhận xét** đang mờ.
3. Mở ô chọn: có 2 nhóm **Giấy tờ** và **Ô tờ khai**. Chọn một mục → nút sáng lên → **Thêm nhận xét**.
4. Nhận xét xuất hiện dưới mục vừa chọn, có nhãn **Từ gợi ý AI**; điểm đổi thành **Đã thêm**.
5. Xóa hết nội dung trong ô **Nội dung gửi người dân** ở một điểm khác → nút **Thêm nhận xét** mờ, không lưu được.

**Đạt khi:** không lưu được khi chưa chọn mục hoặc nội dung trống; chọn xong thì lưu đúng mục.

### Ca 4 — Thêm tất cả

1. Bấm **Rà soát lại** để có danh sách mới (các điểm đã thêm ở Ca 2–3 vẫn hiện **Đã thêm** nếu AI trả lại đúng điểm đó).
2. Bấm **Thêm tất cả (N)**.
   - Hộp "Thêm N nhận xét từ gợi ý AI" liệt kê từng mục + câu sẽ gửi. Ghi chú: chỉ gồm điểm đã có mục; điểm chung phải thêm riêng.
   - Số N **không** tính các điểm đã thêm và các điểm "Cả hồ sơ".
3. Bấm **Thêm N nhận xét**.
   - Hộp đóng, thông báo "Đã thêm N nhận xét."
   - Mọi điểm có mục đổi thành **Đã thêm**; nút **Thêm tất cả** biến mất.
   - Mỗi mục có nhận xét mới với nhãn **Từ gợi ý AI**.

**Đạt khi:** thêm đủ N nhận xét một lần, không trùng các nhận xét đã thêm trước đó.

### Ca 5 — Thêm tất cả bị từ chối thì không thêm gì (tùy chọn)

Lỗi 400 `application.invalid_target` (mục đã bị xóa khỏi phiên bản) khó dựng trên giao diện; trường hợp này đã có test tự động. Trên web có thể thử trường hợp tương tự bằng cách đổi trạng thái hồ sơ giữa chừng:

1. Trình duyệt 1: cán bộ A chạy **Rà soát**, chưa bấm thêm (còn nút **Thêm tất cả**).
2. Trình duyệt 2: cán bộ A mở cùng hồ sơ → **Yêu cầu bổ sung** (dùng nhận xét có sẵn) → hồ sơ sang *Cần bổ sung*.
3. Trình duyệt 1: bấm **Thêm tất cả** → **Thêm N nhận xét**.
   - Hộp **vẫn mở**, khung đỏ "Chưa thêm nhận xét nào. Trạng thái hiện tại của hồ sơ không cho phép…".
   - Tải lại hồ sơ: không có nhận xét mới nào.

**Đạt khi:** không có nhận xét nào được thêm; thông báo dễ hiểu.

### Ca 6 — Người không thụ lý không thấy nút

1. Cán bộ B mở HS-20261210-00000114 → tab **Tờ khai & giấy tờ**: **không** có thẻ **AI hỗ trợ rà soát**.
2. Manager mở hồ sơ (từ **Giám sát hồ sơ**): không có thẻ AI, không thêm được nhận xét.
3. Cán bộ A mở một hồ sơ mình thụ lý đã *Giấy tờ sẵn sàng* → nếu chạy **Rà soát**, các điểm **không** có nút **Thêm vào nhận xét**, không có **Thêm tất cả**.

**Đạt khi:** chỉ cán bộ đang thụ lý hồ sơ *Đang kiểm tra* mới thêm được nhận xét từ AI.

### Ca 7 — Phía người dân và các màn khác

1. Cán bộ A **Yêu cầu bổ sung** hồ sơ có nhận xét từ AI (nếu chưa làm ở Ca 5).
2. Người dân mở hồ sơ: thấy các nhận xét như nhận xét bình thường của cán bộ (**không** có nhãn "Từ gợi ý AI").
3. Sau khi người dân gửi lại, cán bộ A mở tab **So sánh lần gửi**: nhận xét cũ thêm từ AI có nhãn **Từ gợi ý AI** cạnh ngày giờ.

**Đạt khi:** nhãn chỉ hiện ở màn cán bộ.

---

## Phần 2 — Hồ sơ trễ hạn

### Ca 8 — Nhãn hạn trong danh sách của cán bộ

1. Cán bộ A → **Tất cả hồ sơ**. Ở cột ngày gửi mỗi hồ sơ có một trong các nhãn:
   - **Trong hạn · dd/mm/yyyy** (xanh) — đang xử lý, chưa tới hạn; rê chuột thấy "Hạn tiền kiểm: …".
   - **Quá hạn** (đỏ) — đang xử lý, đã quá hạn.
   - **Hoàn thành trễ hạn** (đỏ nhạt) — đã *Giấy tờ sẵn sàng* / *Đã tiếp nhận* nhưng sau hạn.
   - **Đúng hạn** (xám) — đã xong trước hạn.
   - Không có nhãn: hồ sơ đã hủy/rút, hồ sơ cũ thiếu căn cứ hạn, hồ sơ không áp dụng hạn.
2. Hồ sơ cũ đã tiếp nhận sau hạn (nếu có) hiện **Hoàn thành trễ hạn** (trước đây không thấy gì).

**Đạt khi:** nhãn đúng với trạng thái và hạn của từng hồ sơ.

### Ca 9 — Bộ lọc "Hạn tiền kiểm" (cán bộ)

1. Trên thanh lọc, ô **Hạn tiền kiểm** (thay cho ô tích "Chỉ hồ sơ quá hạn" cũ). Mặc định "Mọi hạn tiền kiểm".
2. Chọn lần lượt:
   - **Đang quá hạn** → chỉ còn hồ sơ nhãn **Quá hạn**.
   - **Từng quá hạn** → hồ sơ **Quá hạn** và **Hoàn thành trễ hạn**.
   - **Hoàn thành trễ** → chỉ hồ sơ **Hoàn thành trễ hạn**.
3. Bấm **Xóa bộ lọc** → ô trở về "Mọi hạn tiền kiểm".
4. Thu nhỏ cửa sổ: ô lọc xếp gọn, không tràn ngang.

**Đạt khi:** mỗi lựa chọn ra đúng nhóm hồ sơ; xóa bộ lọc trả về như cũ.

### Ca 10 — Danh sách và bộ lọc của Manager

1. Manager → **Giám sát hồ sơ**. Cột ngày gửi có nhãn giống Ca 8.
2. Thanh lọc có ô **Mọi hạn tiền kiểm** (cạnh ô cán bộ). Thử 3 lựa chọn như Ca 9.
3. Ở **Lọc nhanh**, chip **Quá hạn tiền kiểm** vẫn hoạt động như trước (bấm bật/tắt); khi bật, ô hạn hiện "Đang quá hạn".
4. Mở thẳng link: `/manager?section=applications&deadlineOutcome=LATE`
   - Danh sách đã lọc sẵn **Hoàn thành trễ**; thanh địa chỉ chỉ còn `?section=applications`.
   - Bấm sang mục khác rồi quay lại **Giám sát hồ sơ**: bộ lọc **không** còn dính.
5. (Tùy chọn) Mở `/manager?section=applications&deadlineOutcome=LATE&procedureId=<mã thủ tục>` → có chip đỏ **Thủ tục: <tên thủ tục>** kèm nút ✕; bấm ✕ để bỏ lọc theo thủ tục.

**Đạt khi:** lọc đúng; link mở danh sách lọc sẵn và không làm dính bộ lọc lần sau.

### Ca 11 — Chi tiết hồ sơ quá hạn và xác nhận sau hạn

1. Cán bộ A mở hồ sơ **đang quá hạn**. Dưới các ô số liệu đầu màn có dòng: **Hạn tiền kiểm:** nhãn **Quá hạn** · "Hạn dd/mm/yyyy hh:mm".
2. Kiểm tra đủ giấy tờ, không còn nhận xét mở → **Xác nhận giấy tờ sẵn sàng**.
   - Đầu hộp có khung vàng: **"Hồ sơ đã quá hạn, lần xác nhận này sẽ được ghi là trễ hạn."**
   - Nút xác nhận **không** bị khóa vì quá hạn.
3. **Xác nhận sẵn sàng** → thành công.
4. Kiểm tra lại:
   - Đầu màn: **Hạn tiền kiểm:** **Hoàn thành trễ hạn** · Hạn … · **"Trễ X giờ Y phút làm việc"** (chữ đỏ).
   - Tab **Lịch sử**: dòng "Cán bộ xác nhận giấy tờ sẵn sàng…" có câu "Xác nhận sau hạn tiền kiểm (dd/MM/yyyy HH:mm), trễ X giờ Y phút làm việc."
   - Danh sách: hồ sơ hiện **Hoàn thành trễ hạn**; lọc **Hoàn thành trễ** có hồ sơ này.
5. Hồ sơ trong hạn: mở hộp xác nhận **không** có khung vàng.

**Đạt khi:** có cảnh báo nhưng vẫn xác nhận được; sau đó chi tiết, lịch sử và danh sách đều ghi trễ hạn.

### Ca 12 — Hồ sơ cũ đã tiếp nhận sau hạn

1. Mở hồ sơ cũ đã *Đã tiếp nhận*/*Giấy tờ sẵn sàng* sau hạn (xác nhận trước ngày 13/12).
   - Đầu màn: **Hoàn thành trễ hạn**, có "Trễ … làm việc" nếu BE tính được.
   - Tab **Lịch sử**: **không** có câu "Xác nhận sau hạn tiền kiểm…" (BE không viết lại lịch sử cũ). Đây là đúng.

### Ca 13 — Thống kê "Hoàn thành trễ"

Màn **Thống kê hồ sơ** của Manager hiện đang **ẩn khỏi menu** theo yêu cầu chủ dự án (FE-MANAGER-HIDE-STATS-1212), nên trên web chưa bấm được số "Hoàn thành trễ". Khi bật lại màn này: dòng "Hoàn thành trễ" trong thẻ "Hạn xử lý của hồ sơ đã hoàn tất" có số gạch chân; bấm số → mở **Giám sát hồ sơ** lọc **Hoàn thành trễ** (kèm thủ tục nếu đang lọc theo thủ tục), giống Ca 10 bước 4–5.

Lưu ý: số trên thống kê tính theo kỳ đã chọn, còn danh sách hiện **mọi** hồ sơ hoàn thành trễ (API danh sách không lọc theo kỳ), nên số dòng có thể nhiều hơn.

---

## Dọn dẹp sau khi test

- Rút các nhận xét thử (**Rút nhận xét**, lý do ≥ 5 ký tự) nếu hồ sơ còn *Đang kiểm tra*.
- Hủy các hồ sơ thử nếu không cần giữ.

## Ghi kết quả

| Ca | Đạt / Không đạt | Ghi chú (ảnh chụp, mã hồ sơ, mã tra cứu nếu có lỗi) |
|---|---|---|
| 1 Thẻ AI hiện điểm + nút | | |
| 2 Thêm một nhận xét có mục | | |
| 3 Điểm chung chọn mục | | |
| 4 Thêm tất cả | | |
| 5 Thêm tất cả bị từ chối | | |
| 6 Người không thụ lý | | |
| 7 Phía người dân / So sánh lần gửi | | |
| 8 Nhãn hạn (cán bộ) | | |
| 9 Lọc hạn (cán bộ) | | |
| 10 Manager lọc + link | | |
| 11 Xác nhận sau hạn | | |
| 12 Hồ sơ cũ trễ hạn | | |
| 13 Thống kê (đang ẩn) | | |
