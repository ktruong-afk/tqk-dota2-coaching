# config/ — cấu hình từ xa của app Dota 2 Coaching

App tải `config/app.json` (nhánh `main` của repo này) lúc mở app và mỗi ~6 giờ.
Đổi host server / link web: **chỉ sửa file này rồi đẩy lên GitHub**, app tự nhận, không build lại app.

| Trường | Ý nghĩa |
|---|---|
| `schema` | Luôn là `1`. Khác 1 thì app bỏ qua cả file. |
| `updatedAt` | Ngày sửa (chỉ để ghi chú). |
| `community.base` | Địa chỉ server cộng đồng / tài khoản (API `/api/login`, `/api/me`…). Bắt buộc `https://`; `http://` chỉ được với `127.0.0.1`, `localhost`, mạng nội bộ (10.x, 192.168.x, 172.16–31.x) để thử. |
| `community.servers` | (tuỳ chọn, tối đa 8) server **dự phòng**: `[{ "base", "priority", "region", "authGroup" }]`. `priority` nhỏ = ưu tiên cao (1 = server chính). App tự kiểm `<base>/api/health`; server đang dùng không trả lời → **tự chuyển** sang server sống kế tiếp, rồi tự quay về server chính khi nó sống lại. `authGroup` (mặc định `main`): các server cùng nhóm dùng chung hệ thống tài khoản → chuyển qua lại **giữ đăng nhập**; khác nhóm → người dùng đăng nhập lại. Không khai `base` thì app lấy server ưu tiên cao nhất làm `base`. |
| `community.enabled` | `false` = bỏ qua `base` ở đây, app dùng địa chỉ mặc định lúc build. |
| `community.minAppVersion` | (tuỳ chọn) ghi chú phiên bản app tối thiểu — app hiện chỉ lưu, chưa chặn. |
| `links.website` / `account` / `forgot` / `support` | Link mở từ app ("Tài khoản trên web", "Quên mật khẩu"…). Cùng luật https như trên. Không có thì app dùng `<base>/account.html`. |
| `mirrors` | (tuỳ chọn, tối đa 5) nguồn tải dự phòng cho cấu hình + dữ liệu khi `raw.githubusercontent.com` và jsDelivr đều lỗi. Mẫu URL `https://` có `{repo}` `{ref}` `{path}`, vd `https://mirror.example/{repo}/{ref}/{path}`. |
| `data.ref` | (tuỳ chọn) chưa dùng — để dành chọn nhánh dữ liệu. |
| `voice` | (tuỳ chọn) giọng thu sẵn: `{ "base", "voiceId", "modelVersion", "ext" }`. `base` để TRỐNG = tải giọng từ server cộng đồng (`<community.base>/voice/<voiceId>/<modelVersion>/<key>.<ext>`); điền `https://` nếu chuyển file giọng sang CDN riêng (cùng cấu trúc thư mục). `voiceId` / `modelVersion` phải trùng `phrases.json` (đổi giọng hoặc bản VieNeu = đổi `modelVersion` → mọi câu thành câu mới, file cũ bỏ). `ext`: `wav` \| `ogg` \| `mp3`. |
| `notices` | (tuỳ chọn, tối đa 20) thông báo: `{ "id", "level": "info"\|"warn"\|"danger", "text_vi", "text_en", "until" }`. App lưu và phát cho giao diện (hiển thị làm sau). |

File sai khuôn, quá 64 KB, hoặc có địa chỉ `http://` công cộng → app **giữ bản cũ đã tải**, không áp dụng.
Người dùng tự nhập "Địa chỉ server" trong app thì địa chỉ của họ được ưu tiên hơn file này (xoá ô đó để quay về).

## Chữ ký (bắt buộc khi app build có khoá)
App build có biến `DOTA_COACH_PUBKEY` chỉ nhận `config/app.json` có chữ ký đúng ở `config/app.json.sig`
(ed25519, base64). Ai sửa được repo mà không có khoá bí mật thì **không thể** chuyển người dùng sang server lạ.
- Sửa file này trên web GitHub → workflow **Ký cấu hình app** (`.github/workflows/sign-config.yml`) tự ký và đẩy `app.json.sig`.
- Cần secret `DOTA_COACH_SIGNING_KEY` (tạo bằng `node tools/sign-keygen.js` trong repo app).
- Chữ ký sai / thiếu → app **giữ bản cũ đã tải**, Cài đặt → Dữ liệu báo "chữ ký sai".

## Nguồn tải
App thử lần lượt: `raw.githubusercontent.com` → jsDelivr (`cdn.jsdelivr.net/gh/<repo>@<ref>/…`) → `mirrors`.
`raw` trả 404 (file chưa có) → dừng, coi là "chưa có cấu hình" (không lỗi).
