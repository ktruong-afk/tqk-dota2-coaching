# dota2-coach — dữ liệu cho Dota 2 Coaching

Dữ liệu soạn sẵn mà app **Dota 2 Coaching** tự kiểm và tải về (Cài đặt → Dữ liệu & cập nhật).
App chỉ tải file có mã SHA-256 khác bản đang dùng, kiểm mã băm từng file và áp dụng khi mở lại app.

- Phiên bản dữ liệu: **2026.12.13-2** · patch Dota **7.42**
- Danh sách file + mã băm: [`manifest.json`](manifest.json) (do `tools/publish-data.js` trong mã nguồn app tạo — **không sửa tay**)
- Cấu hình từ xa của app: [`config/app.json`](config/app.json) (xem `config/README.md`)

| Gói | Số file | Nội dung |
|---|---|---|
| `hero-bundles/` | 128 | Dữ liệu từng hero gộp sẵn (crawl, tips, bài luyện, kiến thức, ghi chú tay, matchup, đồ, mốc giờ, patch) — nguồn duy nhất cho dữ liệu theo hero |
| `game/` | 9 | Dữ liệu game theo build (hero, skill, đồ, neutral, convars) từ GameTracking-Dota2 |
| `knowledge/` | 30 | Kiến thức tự soạn dùng chung: luật đồ, đồ rừng/ngọc, mốc giờ, lane, thay đổi patch, tips chung |
| `coach/` | 6 | Dữ liệu engine coach dùng chung (data_v2) |
| `crawl/` | 17 | Số liệu tổng hợp dùng chung (meta theo bậc/patch, role inference) |
| `patches/` | 35 | Ghi chú từng patch (OpenDota) |
| `events/` | 14 | Dữ liệu sự kiện (Midway of Madness, danh sách sự kiện) |
| `opendota/` | 6 | Bản chụp OpenDota để app chạy khi chưa có mạng lần đầu |
| `locales/` | 2 | Chữ giao diện ghi đè theo khoá (bản nhúng trong app là nền) — sửa câu chữ không cần build lại app |

## Đóng góp guide / dữ liệu
Ai có guide: xuất file `.json` từ app (Hero & Guide → Xuất) rồi gửi chủ dự án kiểm. Dữ liệu được duyệt mới đưa lên đây.

## Giấy phép
Xem [LICENSE.md](LICENSE.md). Dota 2 là thương hiệu của Valve Corporation; repo này không liên kết với Valve.
