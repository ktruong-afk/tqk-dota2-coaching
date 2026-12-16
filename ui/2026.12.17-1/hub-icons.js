// Bộ icon dùng chung của hub phải trong trận (docs/Y-TUONG.md mục 4b) — mini.js (cột icon) + hub-settings.js (Cài đặt → HUD).
// Mỗi hero 1 preset chọn icon nào hiện + thứ tự (settings.hubPresets: { _default: [...], <heroKey>: [...] }).
// Icon tự đổi theo giai đoạn trận (GSI clock_time): icon hợp lúc lên trước, icon chưa hợp thì MỜ chứ không ẩn.
(() => {
    const ALL = ['early', 'mid', 'late'];
    // phases = giai đoạn icon "hợp lúc"; tipCat = nhóm tip trong data/knowledge/hub-tips.json
    const ICONS = [
        { id: 'lane', icon: 'swords', phases: ['early'] },
        { id: 'losing', icon: 'shield', phases: ['early'] },
        { id: 'combo', icon: 'zap', phases: ALL },
        { id: 'prompt', icon: 'sparkles', phases: ALL },
        { id: 'rune', icon: 'star', phases: ['early', 'mid'], ring: true },
        { id: 'neutral', icon: 'package', phases: ['mid', 'late'] },
        { id: 'item', icon: 'coins', phases: ALL },
        { id: 'warn', icon: 'triangle-alert', phases: ['mid', 'late'] },
        { id: 'fight', icon: 'users', phases: ['late'] },
        { id: 'farm', icon: 'landmark', phases: ['mid'] },
        { id: 'train', icon: 'target', phases: ALL },
        { id: 'timers', icon: 'clock', phases: ['mid', 'late'], ring: true },
        // 14/12: chọn skill hiện ở bảng trái (mỗi hero 1 lần) — luôn có trong cột, kể cả preset tự chỉnh từ trước
        { id: 'skills', icon: 'list', phases: ALL, always: true },
    ];
    const BY_ID = Object.fromEntries(ICONS.map(i => [i.id, i]));
    const DEFAULT = ICONS.map(i => i.id);
    // Giai đoạn trận: đầu ≤ 10', giữa 10–30', cuối > 30'
    // ngưỡng giai đoạn MỞ: knowledge/rules/hub-icons.json → phaseSecs { mid, late }
    const PHASE_SECS = { mid: 600, late: 1800 };
    const phaseOf = clock => (clock === undefined || clock === null || clock < PHASE_SECS.mid ? 'early' : clock <= PHASE_SECS.late ? 'mid' : 'late');
    // preset mặc định MỞ (dữ liệu): { _default: [...], <heroKey>: [...] } — chỉ dùng khi người dùng chưa tự chỉnh
    let DATA_PRESETS = {};
    const clean = list => {
        const seen = new Set();
        return (Array.isArray(list) ? list : []).filter(id => BY_ID[id] && !seen.has(id) && seen.add(id));
    };
    // Preset của hero (không có thì preset chung, không có nữa thì đủ bộ)
    function presetFor(settings, heroKey) {
        const list = presetBase(settings, heroKey);
        ICONS.filter(i => i.always && !list.includes(i.id)).forEach(i => list.push(i.id));
        return list;
    }
    function presetBase(settings, heroKey) {
        const p = (settings && settings.hubPresets) || {};
        const own = heroKey && Array.isArray(p[heroKey]) ? clean(p[heroKey]) : null;
        if (own && own.length) return own;
        const def = clean(p._default);
        if (def.length) return def;
        const dh = heroKey && Array.isArray(DATA_PRESETS[heroKey]) ? clean(DATA_PRESETS[heroKey]) : [];
        if (dh.length) return dh;
        const dd = clean(DATA_PRESETS._default);
        return dd.length ? dd : DEFAULT.slice();
    }
    // Thứ tự hiển thị: icon hợp giai đoạn lên trước (giữ thứ tự preset trong mỗi nhóm)
    // Icon "chủ lực" của từng giai đoạn: lên đầu cột (đầu: lane / bị đè lane; giữa: farm-đẩy / ngọc; cuối: giao tranh / cảnh báo)
    const PRIORITY = { early: ['lane', 'losing'], mid: ['farm', 'neutral'], late: ['fight', 'warn'] };
    function arrange(preset, phase) {
        const top = (PRIORITY[phase] || []).filter(id => preset.includes(id));
        const fit = [...top, ...preset.filter(id => !top.includes(id) && BY_ID[id].phases.includes(phase))];
        const rest = preset.filter(id => !BY_ID[id].phases.includes(phase));
        return { order: [...fit, ...rest], dim: new Set(rest) };
    }
    // Cài đặt hub mặc định
    const DEFAULT_CFG = { keys: { on: true, mod: 'Ctrl', train: 'Ctrl+Shift+N' }, fade: 0.7, memory: false, fonts: { top: 1, bottom: 1, left: 1, tip: 11 } };
    function cfgOf(settings) {
        const s = settings || {};
        const keys = Object.assign({}, DEFAULT_CFG.keys, s.hubKeys || {});
        const fonts = Object.assign({}, DEFAULT_CFG.fonts, s.hubFonts || {});
        const fade = typeof s.hubFade === 'number' ? Math.max(0.15, Math.min(1, s.hubFade)) : DEFAULT_CFG.fade;
        return { keys, fonts, fade, memory: !!s.hubMemory };
    }
    // Phím tắt của icon thứ i (0..9) theo cài đặt
    const keyLabel = (cfg, i) => (cfg.keys.on && i < 10 ? `${cfg.keys.mod}+${(i + 1) % 10}` : '');
    // Áp dữ liệu mở (knowledge/rules/hub-icons.json) — id icon gắn với hành động trong code nên chỉ đổi
    // giai đoạn hợp lúc, ưu tiên, ngưỡng giai đoạn, preset mặc định; id lạ bị bỏ qua.
    const PHASES_OK = new Set(ALL);
    function applyRules(r) {
        if (!r || typeof r !== 'object') return;
        if (r.phaseSecs && typeof r.phaseSecs === 'object') {
            ['mid', 'late'].forEach(k => { const v = Number(r.phaseSecs[k]); if (Number.isFinite(v) && v > 0) PHASE_SECS[k] = v; });
        }
        if (r.icons && typeof r.icons === 'object') {
            Object.entries(r.icons).forEach(([id, d]) => {
                const ic = BY_ID[id];
                if (!ic || !d) return;
                if (Array.isArray(d.phases)) { const ph = d.phases.filter(p => PHASES_OK.has(p)); if (ph.length) ic.phases = ph; }
                if (typeof d.ring === 'boolean') ic.ring = d.ring;
            });
        }
        if (r.priority && typeof r.priority === 'object') {
            ALL.forEach(ph => { if (Array.isArray(r.priority[ph])) PRIORITY[ph] = clean(r.priority[ph]); });
        }
        if (r.presets && typeof r.presets === 'object') DATA_PRESETS = r.presets;
    }
    // Tự nạp lúc mở + nạp lại sau "Cập nhật tất cả" (data:updated)
    function loadRules() {
        const api = window.dota;
        if (!api || !api.rulesGet) return Promise.resolve();
        return api.rulesGet('hub-icons').then(applyRules).catch(() => {});
    }
    const ready = loadRules();
    try { if (window.dota && window.dota.onDataUpdated) window.dota.onDataUpdated(() => loadRules()); } catch (_) { /* không có sự kiện thì thôi */ }
    window.DotaHubIcons = { ICONS, BY_ID, DEFAULT, PRIORITY, phaseOf, presetFor, arrange, cfgOf, keyLabel, DEFAULT_CFG, applyRules, ready, PHASE_SECS };
})();
