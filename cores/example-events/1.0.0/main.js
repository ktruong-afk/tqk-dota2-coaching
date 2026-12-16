// CORE VÍ DỤ "example-events" — SỰ KIỆN MỚI viết trong core, KHÔNG build lại (docs/CORE-API.md → "Sự kiện mới = viết trong core").
// Đăng ký "gsi:changed" + "watch" (core.json): host chỉ gọi khi 1 trong các đường theo dõi đổi (rẻ), kèm nguyên gói GSI.
// Tự suy ra "mua lại mạng" (buyback): hồi buyback từ 0 lên > 0 trong cùng trận → phát "example-events:buyback"
// (host.emit) — core khác đăng ký "example-events:buyback" sẽ nhận (vd example-reminder hiện tip).
// Phát hành mặc định TẮT (publish.enabled=false) — mẫu + kiểm thử.
(function (G) {
'use strict';

function create() {
    let host = null;
    let prev = null; // { match, cd, gold }
    return {
        api: 2,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            if (method !== 'event') throw new Error('method:' + method);
            const d = a.data || {};
            if (a.type === 'matchEnd') { prev = null; return {}; }
            if (a.type !== 'gsi:changed') return {};
            const v = d.values || {};
            const cur = { match: String(v['map.matchid'] || ''), cd: Number(v['hero.buyback_cooldown']) || 0, gold: Number(v['player.gold']) || 0 };
            const was = prev;
            prev = cur;
            // lần đầu thấy (mở app giữa trận) / trận khác: chỉ ghi nhận, không phát sự kiện giả
            if (!was || was.match !== cur.match || d.first) return {};
            if (was.cd === 0 && cur.cd > 0) {
                host.emit('buyback', { cost: Math.max(0, was.gold - cur.gold), cooldown: cur.cd, clock: (d.gsi && d.gsi.map && d.gsi.map.clock_time) || null });
            }
            return {};
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
