# Yêu cầu BE — Ngày không có ca vẫn bị tính là ngày nghỉ (SCHEDULE-GAPS-1216)

- **Ngày:** 17/12/2026
- **Người gửi:** FE (Web)
- **Dịch vụ:** ApplicationWorkflow
- **Mức độ:** Cao. Cán bộ xin nghỉ qua ngày lễ/cuối tuần bị trừ dư ngày phép, có thể bị từ chối đơn dù còn đủ hạn mức.
- **Trạng thái:** BE báo đã sửa và deploy 17/12/2026 (`LEAVE-DAYS-1217`, Workflow `leavedays-20261217-01`); xác nhận đơn cũ giảm số ngày là đúng quy định. Chờ nghiệm thu bằng tài khoản thật.
- **Nguồn phát hiện:** đọc source `origin/main` @ `98bc442`; chưa gọi API thật để tái hiện.

## 1. Hiện tượng

Ví dụ: cán bộ xin nghỉ Thứ Năm → Thứ Hai, chỉ có ca vào Thứ Năm và Thứ Hai.

| | T5 (có ca) | T6 (lễ) | T7 | CN | T2 (có ca) | Tổng |
|---|---|---|---|---|---|---|
| Theo tài liệu | 1 | 0 | 0 | 0 | 1 | **2 ngày** |
| Theo code hiện tại | 1 | 1 | 1 | 1 | 1 | **5 ngày** |

Tài liệu quy định ngày không có ca trong khoảng nghỉ **không tính vào số ngày nghỉ**:
- `docs/system-constraints.md`, WF-WS-11 (sửa 16/12/2026).
- `docs/fe-handoff-2026-12-16-work-hours-claim.md`, mục B1 dòng 4.

## 2. Nguyên nhân

`LeaveStatisticsCalculator.CalculateDayLeaveWeight` (`WardMate.Services.ApplicationWorkflow.Application/LeaveStatisticsCalculator.cs`) chỉ xét riêng ngày có từ 2 ca (dòng 25). Ngày có 1 ca và ngày không có ca đều rơi xuống `return 1d` (dòng 33).

Trước 16/12 mọi ngày trong khoảng nghỉ đều phải có ca nên khi gửi đơn không gặp trường hợp này. Từ khi cho nghỉ xuyên ngày lễ thì gặp.

## 3. Ảnh hưởng

Hàm này dùng chung cho:
- Kiểm tra hạn mức khi gửi và duyệt đơn (`LeaveQuotaService.ValidateAgainstQuotaAsync`), có thể trả `quota_exceeded` sai.
- Số ngày đã duyệt, đang chờ và còn lại trong hạn mức nghỉ phép (`/api/v1/staffing/leave-quotas/...`).
- Thống kê `GET /api/v1/staffing/leaves/statistics` (`approvedDays`).

## 4. Đề nghị sửa

Trả 0 khi ngày đó không có ca, đặt trước nhánh `shifts.Length >= 2`:

```csharp
if (shifts.Length == 0) return 0d;
```

Giữ nguyên cách tính ngày có 1 ca và ngày có từ 2 ca. Không đổi request/response.

Lưu ý:
- Ca bị hủy do đơn nghỉ đã duyệt (`CancelledByLeaveId`) vẫn phải được tính là có ca như hiện nay, nếu không đơn đã duyệt sẽ thành 0 ngày.
- Số ngày của các đơn cũ có ngày không ca sẽ giảm khi tính lại. Nhờ BE xác nhận điều này là mong muốn.
- `LeaveStatisticsTests.cs` đang tính ngày nghỉ mà không khai báo ca (chờ 3 ngày ở dòng 96 và 111, 1 ngày ở dòng 103–105 và 145), nên sẽ lỗi sau khi sửa. Cần thêm ca vào dữ liệu test. Nhờ BE thêm test cho trường hợp 1 ở mục 5.

## 5. Nghiệm thu

| # | Trường hợp | Kết quả mong đợi |
|---|---|---|
| 1 | Nghỉ Thứ Năm → Thứ Hai, chỉ có ca Thứ Năm và Thứ Hai | 2 ngày |
| 2 | Như trên, hạn mức còn 3 ngày | Gửi đơn thành công, không báo `quota_exceeded` |
| 3 | Duyệt đơn ở dòng 1, xem lại thống kê và hạn mức | Vẫn là 2 ngày (ca đã tự hủy vẫn được tính) |
| 4 | Nghỉ cả ngày, ngày đó có 1 ca | 1 ngày (không đổi) |
| 5 | Ngày có 2 ca, nghỉ 1 ca / nghỉ cả 2 ca | 0,5 ngày / 1 ngày (không đổi) |

## 6. Phía FE

Web đã ước tính theo đúng tài liệu (ngày không có ca = 0), nên không phải sửa khi BE deploy. Trong lúc chờ, số ngày dự kiến trên web có thể thấp hơn số BE tính. Nhờ BE báo lại khi đã deploy để FE nghiệm thu.
