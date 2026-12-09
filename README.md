# MoneyFlow

MoneyFlow là ứng dụng web quản lý thu chi cá nhân. Người dùng có thể ghi giao dịch từ hóa đơn, lên ngân sách tháng và xem khoản chi nào thay đổi so với tháng trước.

[Bản triển khai trên Vercel](https://moneyflow-ndk2.vercel.app) yêu cầu quyền truy cập Vercel. Có thể dùng hướng dẫn bên dưới để chạy với dự án Supabase riêng.

## Tính năng

- **Tài khoản** — đăng ký, đăng nhập và đặt lại mật khẩu qua email.
- **Giao dịch** — thêm, sửa, xóa và ghi lại khoản thu chi. Danh mục từng nhập trong **Khác** có thể chọn lại từ lịch sử giao dịch theo loại thu hoặc chi.
- **Quét hóa đơn** — camera tự chụp khi khung hình ổn định. OCR điền thông tin để người dùng kiểm tra trước khi lưu. Hệ thống cảnh báo hóa đơn có thể trùng và người dùng quyết định có lưu tiếp hay không.
- **Ngân sách** — theo dõi giới hạn tháng và từng danh mục chi. Cảnh báo từ 80% và hiển thị số tiền còn lại hoặc vượt mức.
- **Khoản định kỳ** — đặt lịch cho tiền trọ, lương và các khoản lặp lại. Khi đến hạn, người dùng xác nhận giao dịch, liên kết giao dịch đã có, hoãn nhắc hoặc bỏ qua kỳ.
- **Tìm kiếm và xuất Excel** — lọc theo loại, danh mục, ngày, khoảng tiền và tình trạng đính kèm hóa đơn. Mở ảnh hóa đơn từ kết quả hoặc xuất các dòng đang hiển thị thành tệp `.xlsx`.
- **Báo cáo** — biểu đồ và bảng thu chi theo kỳ, so sánh hai tháng và mở danh sách giao dịch theo danh mục ngay từ phần tổng kết. Tháng hiện tại được so với cùng số ngày đã qua của tháng trước, trong phạm vi số ngày tháng trước có.

## Kiến trúc

| Thành phần | Vai trò |
|---|---|
| React, Vite | Giao diện web |
| Supabase Auth, PostgreSQL và Storage | Phiên đăng nhập, dữ liệu thu chi và ảnh hóa đơn riêng tư, với chính sách RLS theo tài khoản |
| Supabase Edge Functions và Azure AI Document Intelligence | Đọc dữ liệu hóa đơn |
| GitHub Actions và Vercel | Kiểm tra lint, coverage, build và triển khai frontend |

## Chạy với dự án Supabase mới

Dùng Node.js **22.13 trở lên trong dòng 22** hoặc **24 LTS** và một dự án Supabase mới mà bạn có quyền quản trị.

### 1. Cài frontend

```bash
git clone https://github.com/ND-Kho/moneyflow.git
cd moneyflow
npm ci
cp .env.example .env.local
```

Trên PowerShell, có thể dùng `Copy-Item .env.example .env.local` thay cho lệnh `cp`.

Điền **Project URL** và **Publishable key** của dự án mới vào `.env.local`. Các biến `VITE_*` được đưa vào frontend, nên chỉ dùng publishable key ở đây.

### 2. Tạo database

Tại thư mục gốc của repo, đăng nhập CLI và liên kết **dự án mới**. Thay `YOUR_PROJECT_REF` bằng project ref của dự án đó.

```bash
npx supabase@3.5.0 login
npx supabase@3.5.0 link --project-ref YOUR_PROJECT_REF
npx supabase@3.5.0 db push --remote --dry-run
npx supabase@3.5.0 db push --remote
```

CLI áp dụng toàn bộ [migration SQL](supabase/migrations) theo thứ tự phiên bản. Bộ migration gồm schema gốc, chính sách RLS, bucket hóa đơn riêng tư, metadata OCR, ràng buộc tiền và ngày giao dịch, ngân sách danh mục, khoản định kỳ và hỗ trợ kiểm tra hóa đơn trùng.

Nếu dự án đã chạy MoneyFlow và có bảng gốc, hãy kiểm tra lịch sử migration bằng `npx supabase@3.5.0 migration list --remote`. Migration khởi tạo được thêm trước các migration cũ và bỏ qua từng bảng gốc nếu bảng đó đã tồn tại. Dùng `npx supabase@3.5.0 db push --remote --include-all --dry-run` để kiểm tra chính xác các phiên bản CLI sẽ chạy trước khi áp dụng vào dự án đang dùng.

### 3. Cấu hình đăng nhập và mở web

Trong Supabase Dashboard, mở **Authentication → URL Configuration**. Đặt **Site URL** thành địa chỉ frontend chính và thêm `http://localhost:5173` vào **Redirect URLs** để thử xác nhận email và **Quên mật khẩu** khi chạy local. Nếu Vite dùng cổng khác, thêm URL tương ứng. Khi deploy frontend, cấu hình hai biến `VITE_*` trên Vercel và thêm URL bản deploy vào danh sách chuyển hướng.

```bash
npm run dev
```

Mở `http://localhost:5173`, đăng ký, xác nhận email nếu được yêu cầu, rồi đăng nhập. Đặt ngân sách tháng khi web nhắc, chọn **Nhập tay** và lưu một khoản chi thử. Khoản chi sẽ xuất hiện trong danh sách giao dịch và tổng chi của tháng.

## Bật OCR hóa đơn

Nhập giao dịch thủ công, đặt ngân sách và xem báo cáo hoạt động với cấu hình phía trên. Để dùng OCR, tạo tài nguyên Azure AI Document Intelligence và lưu URL, API key phía server dưới dạng **Supabase Secrets**.

```bash
npx supabase@3.5.0 secrets set \
  AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT=https://YOUR_RESOURCE.cognitiveservices.azure.com \
  AZURE_DOCUMENT_INTELLIGENCE_KEY=YOUR_AZURE_KEY
npx supabase@3.5.0 functions deploy ocr-receipt --use-api --no-verify-jwt
```

Edge Function xác thực người dùng với Supabase Auth trước khi gửi ảnh sang model `prebuilt-receipt` của Azure. Hóa đơn nhiều món được lưu thành một giao dịch theo tổng thanh toán. Ảnh JPG, PNG và WebP có giới hạn 4 MB khi chạy OCR và 5 MB khi chỉ đính kèm. Ảnh đã lưu nằm trong bucket riêng tư và được mở bằng liên kết có thời hạn. [Tài liệu Azure về hóa đơn](https://learn.microsoft.com/azure/ai-services/document-intelligence/prebuilt/receipt)

## Kiểm tra

```bash
npm run lint
npm run test:coverage
npm run build
```

[Workflow CI](.github/workflows/ci.yml) chạy các lệnh trên khi push hoặc mở pull request vào `main`. Để kiểm tra quyền riêng tư thủ công, tạo giao dịch bằng tài khoản A rồi đăng nhập tài khoản B. B chỉ thấy giao dịch, ngân sách và hóa đơn của chính mình.
