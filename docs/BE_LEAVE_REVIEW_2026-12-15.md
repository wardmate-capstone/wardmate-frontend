# Rà soát backend nghỉ phép WardMate

Phạm vi là mã nguồn backend hiện tại và kiểm thử frontend với HTTP mô phỏng. Tình trạng bản ghi thật ngày 22/12/2026 cần được đối chiếu bằng quyền vận hành phù hợp. Lượt này chỉ thay đổi frontend.

## 1. Hủy đơn nghỉ liên kết chưa khôi phục ca làm

**Mức độ cao.** Khi Quản lý duyệt yêu cầu nghỉ theo ca, backend hủy ca gốc, tạo đơn nghỉ `APPROVED` và gắn `LeaveId` vào yêu cầu. Khi Quản lý hủy đơn nghỉ liên kết qua luồng quyết định đơn thường, backend đổi trạng thái đơn sang `CANCELLED`. Yêu cầu theo ca vẫn giữ lịch sử `APPROVED` và ca gốc vẫn có `CancelledAtUtc`. API lịch chính thức loại ca đó, vì vậy cán bộ có thể vừa thấy đơn nghỉ đã hủy vừa thiếu ca làm.

- Nơi kiểm tra gồm `MonthlyScheduleService.cs`, phương thức `DecideChange` và truy vấn ca chính thức, cùng `StaffingService.cs`, phương thức `DecideLeave`.
- Cách đối chiếu là lần theo `ShiftChangeRequest.ShiftId` và `LeaveId`. Kiểm tra riêng trạng thái yêu cầu, trạng thái đơn, thời điểm hủy ca và dữ liệu của API lịch. Một yêu cầu theo ca từng được duyệt có thể vẫn xuất hiện trong lịch sử, trong khi đơn đã hủy vắng ở thống kê đã duyệt.
- Hướng xử lý phía backend cần chốt quy tắc khôi phục. Ca có thể được xếp lại, đã bắt đầu, có ca thay thế, hoặc giao với nghỉ khác. Nếu cho khôi phục, cần kiểm tra xung đột và cập nhật lịch, phiên bản, lịch sử và thông báo trong cùng luồng nghiệp vụ.

## 2. Hủy ca sáng làm thay đổi cách tính hạn mức cho ca chiều

**Hệ quả của mục 1.** Backend chỉ đưa ca đã hủy vào phép tính nếu ca đó liên kết với đơn nghỉ còn `APPROVED`. Sau khi đơn ca sáng bị hủy mà lịch chưa được khôi phục, phép tính có thể chỉ còn ca chiều. Ngày có đúng một ca được tính thì nghỉ ca đó tính 1 ngày, kể cả ca dài 4 giờ. Với số dư 0,5 ngày, backend sẽ từ chối.

- Nơi kiểm tra gồm `LeaveQuotaService.LoadYearDataAsync` và `LeaveStatisticsCalculator.CalculateDayLeaveWeight`.
- Với hai ca hợp lệ, nghỉ ca sáng tính 0,5 ngày và nghỉ thêm ca chiều nâng tổng của cùng ngày lên 1 ngày. Khi gửi, backend tính cả các đơn đang chờ. Khi duyệt, backend kiểm tra phần đã duyệt và đơn đang xử lý. Vì vậy số dư hiển thị bằng 0 do đơn đang chờ vẫn có thể cho phép duyệt chính đơn đó.
- Hướng xử lý là đồng bộ trạng thái lịch với quyết định hủy tại mục 1 và kiểm thử riêng các trường hợp đơn ca sáng còn hiệu lực, đã hủy và có ca thay thế.

## 3. Giờ trong API thống kê khác giờ nghỉ theo lịch ca

**Chênh lệch định nghĩa dữ liệu.** `GET /api/v1/staffing/leaves/statistics` cộng `(effEnd - effStart).TotalHours` cho đơn được duyệt. Đơn trọn ngày từ 00:00 đến 00:00 hôm sau có thể trả 24 giờ. Giao diện hiển thị giờ giao với ca làm, ví dụ 8 giờ nếu có ca sáng 07:30–11:30 và ca chiều 13:00–17:00.

- Nơi kiểm tra là `LeaveStatisticsCalculator.Aggregate`.
- Nếu nghiệp vụ cần dùng số giờ làm bị nghỉ cho mọi hệ thống, cần thống nhất định nghĩa ở backend và cân nhắc các bên đang dùng trường hiện tại. Frontend hiện lấy số ngày và số đơn từ API thống kê, còn giờ nghỉ tính từ ca và đơn đã duyệt.

## 4. API thống kê đơn nghỉ chưa bao quát toàn bộ yêu cầu theo ca

**Giới hạn hợp đồng hiện tại.** `StaffingService.LeaveStatistics` tổng hợp từ `OfficerLeave`. Yêu cầu theo ca đang chờ, bị từ chối hoặc do cán bộ hủy trước khi duyệt nằm trong `ShiftChangeRequest`; chúng chưa tạo `OfficerLeave`. Vì vậy tổng số đơn của API thống kê chỉ phản ánh hồ sơ nghỉ đã ghi nhận và có thể thấp hơn tổng số yêu cầu phát sinh qua cả hai luồng.

- Frontend đặt tên chỉ số là **Tổng số đơn nghỉ**. Nếu cần chỉ số gộp ở backend, nên định nghĩa thời điểm phân kỳ, trạng thái nào được tính, và cách khử trùng theo `LeaveId` để một yêu cầu đã duyệt chỉ được đếm một lần.
