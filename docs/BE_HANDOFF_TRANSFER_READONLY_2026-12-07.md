# Bàn giao BE · Quyền xử lý hồ sơ sau khi điều phối

Ngày 07/12/2026 (UTC+7) · Chờ BE xác nhận hợp đồng và kết quả kiểm thử tích hợp.

## Tình huống và hành vi mong muốn

FD1 nhận hồ sơ tiền kiểm. Manager chuyển hồ sơ sang FD2 trong lúc FD1 có thể vẫn đang mở màn hình xử lý. Sau khi thao tác điều phối thành công, FD1 cùng phường tiếp tục xem hồ sơ và lịch sử. FD2 được xử lý theo trạng thái hồ sơ và quyền hiện hành. Nhận xét đã lưu trước khi chuyển vẫn giữ nội dung, tác giả và thời điểm để FD2 tiếp tục.

## Mã nguồn đã đối chiếu

- `DispatchService.Assign` cập nhật người thụ lý qua `AssignmentHandlers.Record`, ghi lịch sử điều phối và khóa dòng hồ sơ trong giao dịch.
- `ReviewHandlers` kiểm tra `AssignedOfficerId` cho thêm/rút nhận xét và yêu cầu bổ sung trong `ApplicationReviewStore.Mutate`. Store cũng khóa dòng hồ sơ trước khi chạy handler. `ApplicationReviewStore.Read` cho phép cán bộ cùng phường đọc theo phạm vi hiện có. Đây là kết quả đọc source, cần đối chiếu với bản đang triển khai.
- `DocumentForm` có đường yêu cầu bổ sung theo tờ khai. `ApplicationAccess.Decide` xác minh quyền và gọi lại Workflow. Web có thể dùng đường này khi chọn tờ khai hoặc gọi Workflow trực tiếp khi hồ sơ không có tờ khai.

## Đề nghị BE xác minh và xử lý

1. Trên môi trường tích hợp, dùng hai cán bộ cùng phường và một Manager. FD1 nhận hồ sơ và tạo một nhận xét, sau đó Manager chuyển cho FD2. Khi thao tác chuyển trả thành công, gọi `GET /api/v1/officer/applications/{id}` bằng cả hai tài khoản. Kỳ vọng hai phản hồi 200 với `assignedOfficerId` của FD2, lịch sử chuyển còn đầy đủ. Đề nghị trả `Cache-Control: no-store` cho chi tiết có dữ liệu riêng tư và quyền có thể thay đổi, đồng thời xác nhận gateway cũng trả dữ liệu mới.
2. Sau khi chuyển, dùng phiên FD1 cũ thử thêm/rút nhận xét, yêu cầu bổ sung theo cả hai đường, xác nhận giấy tờ sẵn sàng và chú thích Word nếu hồ sơ có tờ khai. Kỳ vọng API từ chối với 403 theo quyền thụ lý. Xác nhận không phát sinh nhận xét, thay đổi trạng thái hay thông báo cho công dân. Đối chiếu các đường bên dưới và bổ sung chặn nếu phiên bản đang triển khai còn thiếu.
3. Với phiên FD2, xác minh đọc được nhận xét cũ và tiếp tục nhận xét/yêu cầu bổ sung khi trạng thái cho phép. Chạy ca gửi thao tác đồng thời với chuyển hồ sơ để xác nhận yêu cầu đến sau giao dịch chuyển dùng phân công mới.

| API cần đối chiếu | Dữ liệu cần chú ý |
| --- | --- |
| `GET /api/v1/officer/applications/{id}` | `assignedOfficerId`, `assignmentVersion`, `status`, header cache |
| `POST /api/v1/officer/applications/{id}/comments` và `.../comments/{commentId}/withdraw` | Mã HTTP và mã lỗi trong ProblemDetails khi mất quyền |
| `POST /api/v1/officer/applications/{id}/request-revision` và `POST /api/v1/officer/submissions/{submissionId}/request-revision` | Cả hai đường dùng lý do bổ sung. FD1 không làm thay đổi hồ sơ. |
| `POST /api/v1/officer/applications/{id}/confirm-readiness`, `POST /api/v1/officer/submissions/{submissionId}/confirm-readiness` và `PUT /api/v1/officer/submissions/{submissionId}/annotate-docx` | Kiểm tra quyền của phiên FD1 cũ trên từng đường tương ứng. |

## Thông tin BE trả lại cho FE

- Phiên bản BE đang chạy và môi trường đã kiểm tra. Gửi kết quả ca FD1 → FD2, gồm method, route, HTTP status và `ProblemDetails.code` bằng dữ liệu mẫu đã ẩn thông tin cá nhân.
- Xác nhận các trường GET và header cache. Nếu thay đổi mã lỗi, route hoặc DTO, gửi hợp đồng mới cùng ví dụ phản hồi. Cho biết khi nào bản sửa có trên môi trường tích hợp.
- FE đã đọc lại chi tiết mỗi 15 giây khi tab đang hoạt động và bổ sung cập nhật quyền sau thao tác nhận xét. Khi nhận phản hồi từ BE, FE sẽ chạy lại luồng hai tài khoản trên môi trường tích hợp và điều chỉnh ánh xạ lỗi nếu hợp đồng thay đổi.
