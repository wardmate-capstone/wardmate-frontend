# Yêu cầu BE — Sửa AI hỗ trợ cán bộ rà soát hồ sơ (`dossier-assist`) trả lời sai

- **Ngày:** 11/12/2026
- **Người gửi:** FE (Web)
- **API:** `POST /api/v1/ai-ocr/applications/{applicationId}/dossier-assist` (AI-OFFICER-ASSIST-01)
- **Code liên quan (origin/main):** `GeminiAssistant.Review`, `GeminiAssistant.DossierParts`, `DossierSource.Load`
- **Mức độ:** Cao. Cán bộ có thể tin kết luận "không phát hiện vấn đề" trong khi hồ sơ nộp sai giấy tờ.
- **Trạng thái:** BE đã sửa và deploy 11/12/2026 (AI-DOSSIER-FIX-1211, DEPLOY-1211b, AIOCR `dossierfix-20261211-01`). FE đã đối chiếu source BE, xem mục 6. **Chờ nghiệm thu trên môi trường thật** (mục 4).

## 1. Hiện tượng

Hồ sơ `HS-20261210-00000114` (applicationId `d2cf047b-f754-474c-87fb-5dae90534e6b`, thủ tục đăng ký biến động đất đai, trạng thái `UNDER_REVIEW`).

Bộ tệp thật của hồ sơ:

| Loại | Mục danh mục | Tên tệp | Thực tế |
|---|---|---|---|
| SUBMISSION | Đơn đăng ký biến động… (Mẫu 09/ĐK) | `Mau so 09-DK.docx` | Tờ khai trực tuyến (theo AI người dân: còn nhiều trường bỏ trống) |
| SUPPORTING_DOCUMENT | Bản gốc Giấy chứng nhận đã cấp | `Mau_09_DK_da_dien.docx` | **Không phải Giấy chứng nhận.** Là bản Word Mẫu 09/ĐK đã điền |

Cán bộ bấm kiểm tra **2 lần cách nhau 2 phút, cùng bộ tệp**, nhận 2 kết luận ngược nhau:

**Lần 1 (21:21):** `NO_ISSUES_FOUND`.
- Summary: "…bản gốc Giấy chứng nhận đã cấp đầy đủ thông tin, không phát hiện lỗi sai sót…"
- crossChecks: "Họ tên người sử dụng đất" → `MATCH`, `valueInDocument` lấy từ `Mau_09_DK_da_dien.docx`, tức AI **so tờ khai với một tờ khai khác** rồi kết luận khớp.

**Lần 2 (21:23):** `NEEDS_ATTENTION`.

```json
{
  "summary": "Hồ sơ đăng ký biến động đất đai thiếu bản gốc Giấy chứng nhận đã cấp theo danh mục yêu cầu.",
  "extractedFields": [
    { "name": "Họ tên người nộp", "value": "NGUYỄN VĂN MINH", "source": "Mau_09_DK_da_dien.docx" },
    { "name": "Số phát hành GCN", "value": "DEMO-001", "source": "Mau_09_DK_da_dien.docx" }
  ],
  "crossChecks": [{ "field": "Họ tên người sử dụng đất", "result": "NOT_FOUND",
    "note": "Chưa có bản gốc Giấy chứng nhận hoặc giấy tờ định danh để đối chiếu." }],
  "missingItems": ["Bản gốc Giấy chứng nhận đã cấp"],
  "issues": ["Thiếu bản gốc Giấy chứng nhận đã cấp kèm theo hồ sơ."]
}
```

Lần 2 gần đúng hơn nhưng vẫn sai:
- Nói **"thiếu"** GCN, trong khi mục đó **có tệp**. Đúng ra phải nói: tệp nộp vào mục GCN là tờ khai Mẫu 09/ĐK, sai loại giấy tờ.
- `extractedFields` lấy từ **tệp kèm theo** (`Mau_09_DK_da_dien.docx`), không lấy từ **tờ khai thật** (`Mau so 09-DK.docx`).
- Không nêu các trường **bỏ trống trong tờ khai thật**. AI phía người dân (`citizen-assist`) trên cùng hồ sơ đã chỉ ra: địa chỉ, nội dung biến động, lý do biến động bỏ trống; họ tên chưa viết in hoa; và tệp ở mục GCN sai loại.

## 2. Nguyên nhân (đọc code origin/main)

Phần citizen (DEPLOY-1211) **không làm đổi** hành vi của cán bộ. Lần đó chỉ tách code dựng nội dung thành `DossierParts(bundle, false)`, prompt giữ nguyên. Lỗi đã có từ trước:

1. **Prompt cán bộ không bảo AI kiểm tra tệp có đúng loại giấy tờ của mục.**
   - Có: trích thông tin, đối chiếu, mục bắt buộc thiếu, trường trống, ngày sai, ảnh mờ.
   - Không có: "sai loại giấy tờ". Prompt người dân (`CitizenInstruction`) thì có, nên AI người dân bắt đúng lỗi.
2. **Không cấm đối chiếu tờ khai với một tệp cũng là tờ khai hoặc cùng mẫu.** Tệp kèm theo là Word nên được đưa cho AI dưới nhãn "GIẤY TỜ KÈM THEO … mục: Bản gốc Giấy chứng nhận". AI tin nhãn mục và lấy họ tên trong đó làm "giấy tờ" để so → `MATCH`.
3. **Không nói rõ tệp nào là tờ khai chính để trích thông tin.** Khi có 2 tệp cùng mẫu, AI chọn nhầm tệp đã điền đầy đủ hơn.
4. **Cán bộ không nhận yêu cầu bản chính/bản sao của từng mục:** gọi `DossierParts(bundle, false)`, người dân gọi `true`.
5. **Kết quả không ổn định:** `GeminiAssistant.Generate` chỉ gửi `maxOutputTokens` (+ `responseMimeType`/`responseJsonSchema`), không gửi `temperature`, nên Gemini dùng mặc định. Hàm này dùng chung cho mọi thao tác (chat, CCCD, verify, dossier, citizen, form-line), và chỉ có một `Gemini:Model` cho tất cả (đang là `gemini-3.5-flash-lite`). Cùng bộ tệp, 2 phút cho 2 kết luận ngược nhau.
6. **Lớp chặn sau AI chưa đủ:** hiện chỉ hạ `NO_ISSUES_FOUND` khi có `issues`/`missingItems`/`MISMATCH`. Không có kiểm tra cứng nào ở BE cho trường hợp tệp kèm theo trùng nội dung tờ khai.
7. **AIOCR không biết mục nào là tờ khai theo mẫu.** Workflow có trả `formTemplateId` cho từng mục (`ReviewContracts.cs:79`), nhưng record `ChecklistItem` trong `DossierSource` không đọc trường này, và `DossierChecklistItem` cũng không có. Vì vậy prompt không phân biệt được "mục tờ khai" với "mục giấy tờ cần bản scan/ảnh".
8. **Chưa có unit test cho `Review` của cán bộ.** Chỉ có `CitizenAssistTests`, `FormLineAssistTests`.

## 3. Đề xuất sửa

### 3.1 Prompt `Review` (cán bộ)
Thêm vào nhiệm vụ:
- "(0) Với MỖI tệp, xác định loại giấy tờ thực tế và so với tên mục danh mục mà tệp được gắn. Tệp không đúng loại (ví dụ tờ khai/đơn nộp vào mục Giấy chứng nhận, CCCD nộp vào mục Giấy khai sinh) phải ghi vào `issues` dạng: `Mục \"<tên mục>\": tệp \"<tên tệp>\" là <loại thực tế>, không phải <loại yêu cầu>`. Không ghi mục đó là 'thiếu' nếu mục đã có tệp, mà ghi là 'sai loại giấy tờ'."
- "Chỉ trích `extractedFields` từ tệp TỜ KHAI (SUBMISSION). Nếu tờ khai bỏ trống trường nào thì liệt kê trong `issues`, không lấy giá trị từ tệp khác để điền vào."
- "Chỉ đối chiếu với giấy tờ đúng loại (CCCD, giấy chứng nhận, giấy khai sinh…). Không dùng một tờ khai/đơn khác làm nguồn đối chiếu; khi không có giấy tờ đúng loại thì `NOT_FOUND` và ghi rõ lý do trong `note`."

### 3.2 Dữ liệu gửi cho AI
- Dùng `DossierParts(bundle, true)` cho cán bộ để AI thấy yêu cầu bản chính/bản sao và ghi chú của từng mục. Đã kiểm: API cán bộ của Workflow có trả `documentCopyType`, `quantity`, `conditionNote` (`ReviewContracts.cs:80`), nên `Requirement` đã có sẵn cho cán bộ, chỉ cần đổi `false` → `true`.
- Đọc thêm `FormTemplateId` vào `ChecklistItem`/`DossierChecklistItem`. Trong `DossierParts`, ghi rõ từng mục là "(tờ khai theo mẫu)" hay "(giấy tờ: cần ảnh/bản scan của giấy thật)". Áp dụng cho cả cán bộ và người dân.

### 3.3 Ổn định kết quả
- Thêm tham số `temperature` cho `Generate` (theo từng `operation`), đặt thấp (ví dụ `0`–`0.2`) cho `DossierAssist`, `CitizenAssist` và `documents/verify`. Giữ nguyên chat và form-line (cần câu trả lời tự nhiên hơn), để BE tự chọn.
- Cân nhắc model mạnh hơn `flash-lite` cho rà soát cả hồ sơ, vì nhận diện loại giấy tờ và đối chiếu nhiều tệp cần model tốt hơn. Hiện chỉ có một khóa `Gemini:Model`, nên cần thêm khóa riêng (ví dụ `Gemini:DossierModel`, rỗng thì dùng `Gemini:Model`). Sửa luôn chỗ `Review`/`ReviewForCitizen` đang trả `config["Gemini:Model"]` làm tên model để trả đúng model đã dùng.

### 3.4 Kiểm tra cứng ở BE (không phụ thuộc AI)
- Chỗ làm: sau `DossierSource.Load`/`LoadForCitizen`, khi đã có `Text` của mọi tệp DOCX (`DocxText.Extract`). Không cần gọi thêm dịch vụ nào.
- Nếu một `SUPPORTING_DOCUMENT` là DOCX, gắn vào mục **không có** `FormTemplateId`, và nội dung chữ trùng phần lớn với một `SUBMISSION` (ví dụ ≥ 80% dòng giống, hoặc cùng tiêu đề mẫu "Mẫu số 09/ĐK"), BE:
  - thêm issue: `Tệp "<tên>" ở mục "<mục>" có nội dung giống tờ khai, cần kiểm tra lại loại giấy tờ.`;
  - không cho kết quả là `NO_ISSUES_FOUND`;
  - bỏ mọi `crossChecks` có `sourceDocument` là tệp đó.
- Áp dụng cùng kiểm tra cho `citizen-assist`: đưa điểm vào đúng `items[]` của mục đó (severity `SHOULD_REVIEW`) trong `CitizenAssist.Build`, và không cho `overall = NO_POINTS_FOUND`.
- Với `citizen-assist`: chạy kiểm tra cứng **trước** `cache.Set`, để kết quả được lưu 24 giờ đã có điểm sai loại. Lưu ý: kết quả sai đã lưu trước khi deploy sẽ còn tới 24 giờ (cache trong bộ nhớ, khởi động lại dịch vụ là xóa).

### 3.4b Unit test
- Thêm test cho `GeminiAssistant.Review` (parse + lớp chặn) và cho kiểm tra cứng: bộ tệp "tờ khai + DOCX trùng tờ khai ở mục GCN" phải ra `NEEDS_ATTENTION`, có issue sai loại, không có crossCheck lấy nguồn từ tệp trùng.

### 3.5 Không đổi
- Không đổi hợp đồng JSON hiện tại (FE đang dùng đủ các trường). Nếu muốn thêm trường mới (ví dụ `fileTypeChecks[]`), báo FE trước.

## 4. Kiểm thử chấp nhận

Dùng lại hồ sơ `d2cf047b-…` (hoặc dựng lại: tờ khai Mẫu 09/ĐK còn trống vài trường + tải bản Word Mẫu 09/ĐK đã điền vào mục "Bản gốc Giấy chứng nhận đã cấp"). Chạy `dossier-assist` **5 lần liên tiếp**. Cả 5 lần phải:
1. Trả `NEEDS_ATTENTION`, không bao giờ `NO_ISSUES_FOUND`.
2. Có issue nói tệp ở mục GCN **sai loại giấy tờ**, không nói "thiếu".
3. `extractedFields.source` là `Mau so 09-DK.docx` (tờ khai thật).
4. Có issue về các trường bỏ trống trong tờ khai.
5. Không có `crossChecks` nào lấy `sourceDocument = Mau_09_DK_da_dien.docx`.

Hồ sơ đúng (tờ khai đủ + ảnh GCN thật) vẫn phải ra `NO_ISSUES_FOUND` hoặc chỉ có lưu ý nhỏ, để tránh sửa quá tay.

## 5. Phía FE sẽ làm (không cần chờ BE)
- Thẻ AI của cán bộ: bỏ mã thô `NO_ISSUES_FOUND` trên giao diện, đổi nhãn kết luận sang cách nói tham khảo ("AI chưa thấy điểm bất thường"), bỏ màu xanh "đạt".

## 6. BE đã làm (FE đối chiếu source `origin/main`, 11/12/2026)

| Đề xuất | BE làm | Chỗ trong code |
|---|---|---|
| 3.1 Prompt cán bộ kiểm loại giấy tờ, chỉ trích từ tờ khai, không so tờ khai với tờ khai | Có | `GeminiAssistant.OfficerInstruction` |
| 3.1 Prompt người dân cũng kiểm loại giấy tờ | Có (thêm) | `GeminiAssistant.CitizenInstruction` |
| 3.2 Gửi yêu cầu bản chính/bản sao cho cán bộ | Có | `Review` gọi `DossierParts(bundle, true)` |
| 3.2 Nhãn "tờ khai theo mẫu" / "giấy tờ: cần ảnh/bản scan" | Có | `DossierChecklistItem.IsFormItem` (từ `formTemplateId` hoặc `forms[]`), `DossierParts` |
| 3.3 `temperature` thấp cho rà soát | Có, 0.2 cho `DOSSIER_ASSIST`, `CITIZEN_ASSIST`, `DOCUMENT_VERIFY`; chat/form-line giữ mặc định | `GeminiAssistant.TemperatureFor`, cấu hình `Gemini:ReviewTemperature` |
| 3.3 Model riêng cho rà soát, trả đúng tên model | Có khóa `Gemini:ReviewModel` (đang rỗng, vẫn dùng `Gemini:Model`; đổi model cần chủ dự án duyệt) | `GeminiAssistant.ModelFor` |
| 3.4 Kiểm tra cứng DOCX trùng tờ khai ở mục giấy tờ | Có: cùng "Mẫu số NN/XX" hoặc trùng ≥ 80% nhãn dòng (cần ≥ 5 nhãn) | `DossierGuard.FormCopies` |
| 3.4 Cán bộ: thêm issue, bỏ crossChecks/extractedFields từ tệp trùng, luôn `NEEDS_ATTENTION` | Có | `DossierGuard.Apply`, gọi trong `AssistantController.DossierAssist` |
| 3.4 Đổi "thiếu" thành "sai loại" khi mục đã có tệp | Có (cả cán bộ và người dân) | `DossierGuard.ItemWithFile` |
| 3.4 Người dân: điểm `SHOULD_REVIEW` đúng mục, trước khi lưu cache | Có | `CitizenAssist.Guard`, gọi đầu `CitizenAssist.Build` |
| 3.4b Unit test | Có, 9 ca `DossierGuardTests`; test 393/393 | `tests/WardMate.UnitTests/Aiocr/DossierGuardTests.cs` |
| 3.5 Không đổi hợp đồng JSON | Đúng | FE không cần sửa code |

**Giới hạn BE đã ghi:**
- Kiểm tra cứng chỉ bắt được tệp **Word** trùng tờ khai. Ảnh/PDF sai loại giấy tờ vẫn phụ thuộc AI.
- Không bắt được khi hồ sơ không có tờ khai Word.
- `temperature` thấp không bảo đảm mọi lần cho cùng kết quả.
- Kết quả `citizen-assist` lưu cache trước deploy còn tối đa 24 giờ (deploy là khởi động lại nên đã mất).

**Phía FE:** không cần sửa code. Thẻ AI cán bộ đã đưa `issues` (gồm issue sai loại do BE thêm) lên danh sách "điểm cần xem"; thẻ người dân đưa điểm `SHOULD_REVIEW` của mục lên "việc cần làm".

**Còn lại:** chạy nghiệm thu mục 4 trên hồ sơ `HS-20261210-00000114` (5 lần liên tiếp) và một hồ sơ đúng (tờ khai đủ + ảnh Giấy chứng nhận thật) để chắc BE không báo nhầm.

