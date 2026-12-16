// CORE VÍ DỤ "example-reminder" — mẫu cho tính năng MỚI bằng core (host API 2, docs/CORE-API.md → "Thêm tính năng mới bằng core").
// Đăng ký sự kiện trong core.json (subscribe); host gọi handle('event', { type, data, settings, lang }) và áp dụng kết quả KHAI BÁO:
//   { tips: [{ id, text, sub?, panel?, say?, priority? }], note: { title?, items: [{ head, lines }] } | null }
// Không có quyền file / mạng; chữ lấy qua host.t (chữ riêng trong locale-<lang>.json của core trước).
// Phát hành mặc định TẮT (core.json publish.enabled=false) — chỉ để kiểm thử / làm mẫu.
(function (G) {
'use strict';

function create() {
    let host = null;
    let count = 0;
    const tip = (id, text, s) => {
        const t = { id, text, panel: 'top' };
        if (s && s.voice) t.say = text;
        return t;
    };
    return {
        api: 2,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            if (method !== 'event') throw new Error('method:' + method);
            const s = a.settings || {};
            const d = a.data || {};
            switch (a.type) {
                case 'levelUp': {
                    const every = Math.max(1, Number(s.every) || 2);
                    if (!(Number(d.level) % every === 0)) return {};
                    count++;
                    return { tips: [tip('level', host.t('rem.tip', { level: d.level }), s)], note: { items: [{ head: host.t('rem.title'), lines: [host.t('rem.count', { n: count })] }] } };
                }
                // sự kiện do CORE KHÁC tự sinh (example-events) — host chuyển tới vì core.json đăng ký "example-events:buyback"
                case 'example-events:buyback':
                    return { tips: [tip('buyback', host.t('rem.buyback', { cost: d.cost, cooldown: Math.round(Number(d.cooldown) || 0) }), s)] };
                case 'uiAction:remind':
                    count++;
                    return { tips: [tip('manual', host.t('rem.manual'), s)] };
                case 'matchEnd':
                    count = 0;
                    return { note: null };
                default:
                    return {};
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
