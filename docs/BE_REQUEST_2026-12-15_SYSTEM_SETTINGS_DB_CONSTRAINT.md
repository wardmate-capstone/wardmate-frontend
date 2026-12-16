# Yêu cầu BE — Lưu cấu hình hệ thống bị lỗi 500 do ràng buộc DB cũ (SYS-SETTINGS-1212)

- **Ngày:** 15/12/2026
- **Người gửi:** FE (Web)
- **API:** `PUT /api/v1/system/settings/{key}` (AnalyticsSystem)
- **Mức độ:** Cao. IT_ADMIN không đổi được thời hạn tiền kiểm, giờ làm việc, tạm dừng hạn và nhiều hạn mức khác.
- **Trạng thái:** BE đã sửa, chạy migration và deploy ngày 16/12/2026 (SYS-SETTINGS-FIX-1216, DEPLOY-1216); ràng buộc DB nay là -1 đến 1000000. FE không sửa code. **Chưa nghiệm thu bằng IT_ADMIN** (mục 6).

## 1. Hiện tượng (test tay trên web)

| Mục | Khóa | Kết quả |
|---|---|---|
| Giờ bắt đầu làm việc | `deadline.dayStartMinute` | 500, traceId `00-f60990044972b0116cc5bb5bfe0185fb-37d5d03e2b691233-00` |
| Tạm dừng hạn khi chờ bổ sung = Không | `deadline.pauseOnRevision` (giá trị 0) | 500 |
| Thời hạn tiền kiểm 54 giờ | `deadline.workingMinutes` (giá trị 3240) | Không lưu được |
| Ngày làm việc, thêm Thứ Bảy | `deadline.workingDaysMask` (giá trị 63) | Lưu được |
| Lượt AI rà soát của người dân = 5 | `ai.dailyCitizenAssistPerUser` | Lưu được |

## 2. Nguyên nhân (đọc source `origin/main` @ `5463a40`)

Bảng `analytics.system_settings` vẫn còn ràng buộc từ lúc chỉ có khóa `analytics.lookbackDays`:

```sql
CONSTRAINT ck_system_setting_value CHECK ("Value" BETWEEN 1 AND 366)
```

- Tạo ở migration `20261102021643_SystemAdministrationAudit.cs` dòng 50; model còn giữ ở `AnalyticsDbContext.cs` dòng 66. Không có migration nào sau đó gỡ ràng buộc này.
- SYS-SETTINGS-1212 mở rộng danh mục lên 33 khóa nhưng ghi "không migration".
- `SettingCatalog.Validate` cho qua, sau đó `SaveChangesAsync` bị PostgreSQL từ chối, thành 500.

Kết quả test ở mục 1 khớp hoàn toàn: 5 và 63 nằm trong 1–366 nên lưu được; 0, 3240 và các giờ sau 06:06 (366 phút) thì không. FE chưa xem log Azure; BE tra traceId ở trên để xác nhận (dự kiến SqlState `23514`, constraint `ck_system_setting_value`).

## 3. Các khóa bị ảnh hưởng

**Không lưu được giá trị 0 hoặc âm:**
- Mọi hạn mức `ai.daily…` (0 = không giới hạn)
- `ai.reviewTemperaturePercent` (0 và -1 = mặc định Gemini)
- `ai.ragMinScorePercent`, `deadline.dayStartMinute`, `deadline.pauseOnRevision`

**Không lưu được giá trị trên 366:**
- `deadline.workingMinutes`, `deadline.dayStartMinute`, `deadline.dayEndMinute`
- Mọi hạn mức `ai.daily…`, `ai.maxOutputTokens`
- `login.windowMinutes`, `login.requestsPerMinutePerIp`
- `public.formsRequestsPerMinutePerIp`, `public.qrRequestsPerMinutePerIp`
- `system.healthIntervalSeconds`, `system.healthRetentionDays`, `system.backupRetentionDays`

## 4. Đề nghị sửa

1. Thêm migration AnalyticsSystem gỡ `ck_system_setting_value`, đồng thời bỏ `HasCheckConstraint` trong `AnalyticsDbContext`. Khoảng hợp lệ của từng khóa đã có `SettingCatalog.Validate` kiểm, nên một khoảng chung cho cả bảng không còn đúng. SQL tương đương:

   ```sql
   ALTER TABLE analytics.system_settings DROP CONSTRAINT IF EXISTS ck_system_setting_value;
   ```

2. Thêm test chạy với **PostgreSQL thật**: lưu giá trị Min, Max và Default của mọi khóa trong `SettingCatalog`. Test hiện có không ghi vào DB nên không bắt được lỗi này.
3. Chạy migration trên DB Azure. Chỉ sửa source thì chưa hết lỗi.

## 5. Dịch vụ nhận giá trị mới

- **AIOCR: đã nhận.** Ngày 15/12 đặt `ai.dailyCitizenAssistPerUser` = 1, `citizen-assist` trả 429 "Bạn đã dùng hết 1 lượt AI hỗ trợ rà soát hồ sơ hôm nay…". Không cần sửa gì ở phần này.
- **ApplicationWorkflow, DocumentForm, IAM: chưa nghiệm thu.** Workflow sẽ kiểm cùng mục 6 sau khi gỡ ràng buộc.
- Đề nghị thêm (không gấp): `RuntimeSettingsPoller` đang bỏ qua im lặng lỗi mạng và phản hồi khác 2xx; nên ghi log cảnh báo.

## 6. Nghiệm thu sau deploy

1. `deadline.workingMinutes` = 3240 → 200. Hồ sơ gửi tiền kiểm **lần đầu** sau 30 giây có hạn dài hơn 9 giờ làm việc.
2. `deadline.dayStartMinute` = 480 (08:00) → 200.
3. `deadline.dayStartMinute` = 1020 khi giờ kết thúc là 990 → 400 `system.invalid_setting`, không phải 500.
4. `deadline.pauseOnRevision` = 0 → 200.
5. `ai.reviewTemperaturePercent` = -1 → 200.
6. Khôi phục mặc định tất cả các khóa trên → 200.
