# Yêu cầu BE — Bật tạm chế độ thử nghiệm bỏ qua kiểm tra ca (Staffing__SkipShiftCheck)

- **Ngày:** 17/12/2026
- **Người gửi:** FE (Web)
- **Dịch vụ:** ApplicationWorkflow trên Azure (`wardmate-application-workflow`)
- **Loại yêu cầu:** Đổi cấu hình môi trường. Không sửa code, không đổi API, không migration.
- **Mức độ:** Cao. Đang chặn việc test và demo ngoài giờ làm việc.
- **Trạng thái:** Chờ BE xử lý.

## 1. Vấn đề

Từ WORK-HOURS-CLAIM-1216, cán bộ chỉ nhận được hồ sơ mới khi đang trong ca. Quy tắc này chạy đúng: test lúc 22 giờ, web báo "Chỉ nhận hồ sơ mới trong ca làm việc."

Tuy nhiên, buổi tối hoặc cuối tuần không có cán bộ nào trong ca, nên không test và demo được:
- Cán bộ tự nhận hồ sơ, và mọi bước tiền kiểm phía sau với hồ sơ mới.
- Quản lý phân công hoặc chuyển hồ sơ cho cán bộ.
- Chuyển hồ sơ kẹt "Giấy tờ sẵn sàng" cho cán bộ khác (ASSIGN-GAPS-1216).
- Chọn cán bộ tư vấn và chuyển hồ sơ cho cán bộ tư vấn.

## 2. Đề nghị

1. Đặt `Staffing__SkipShiftCheck=true` trên container app ApplicationWorkflow. Cờ này đã có sẵn (STAFFING-TEST-01, WF-WS-07), hiện đang là `false`.
2. Nếu có deploy trong thời gian test, giữ nguyên giá trị `true`.
3. Báo lại FE khi đã bật.
4. **Đặt lại `false` ngay khi FE báo test và demo xong.** WF-WS-07 quy định tuyệt đối không bật trên production. Nếu môi trường này đang có người dùng thật, nhờ BE báo lại trước khi bật để thống nhất cách khác.

## 3. Khi bật thì thay đổi gì

| Thao tác | Khi bật |
|---|---|
| Cán bộ ngoài ca tự nhận hồ sơ | Nhận được |
| Quản lý phân công, chuyển cho cán bộ ngoài ca | Được |
| Chọn cán bộ tư vấn ngoài ca | Được |
| Cán bộ đang nghỉ phép đã duyệt | **Vẫn bị chặn** |
| Kiểm tra phường, vai trò, lĩnh vực | **Giữ nguyên** |
| Giới hạn 8 giờ/ngày, 48 giờ/tuần, cách tính ngày nghỉ | **Giữ nguyên** |

Cờ áp dụng cho mọi phường trên môi trường đó, không riêng tài khoản thử.

## 4. Nghiệm thu

Thực hiện ngoài giờ làm việc:

| # | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Cán bộ không có ca bấm "Nhận xử lý" | 200; hồ sơ `UNDER_REVIEW` |
| 2 | Quản lý mở danh sách cán bộ để phân công (`GET /api/v1/manager/applications/{id}/assignment-candidates`) | Có header `X-Staffing-Shift-Check: skipped`; không còn `NO_ACTIVE_SHIFT` |
| 3 | Quản lý phân công cho cán bộ ngoài ca, đúng phường và lĩnh vực | 200 |
| 4 | Cán bộ đang nghỉ phép đã duyệt bấm "Nhận xử lý" | Vẫn 409 `application.no_active_shift` |
| 5 | Sau khi tắt lại: cán bộ không có ca bấm "Nhận xử lý" | 409 `application.no_active_shift` |

## 5. Phía FE

Web không phải sửa. Khi cờ bật, hộp phân công tự hiện khung "Chế độ thử nghiệm" dựa vào header ở mục 4 dòng 2.
