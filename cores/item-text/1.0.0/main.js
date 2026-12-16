// CORE "item-text" — mô tả item tiếng Việt, số lấy từ file game của bản hiện tại (không ghi số cứng).
//   detail {key, d}            -> d đã dịch: { lines, notes, stats, vi:true } (giữ các trường khác của d); thiếu bản dịch -> chỉ dịch dòng chỉ số
//   tips   {entries:[{id,key,text}]} -> { "<id>": "chữ tooltip nhiều dòng đã dịch" } (chỉ các mục dịch được)
// Dữ liệu: knowledge/items-vi.json (mô tả có %biến%, ghi chú, mẫu dòng chỉ số), game/<build>/items.json (giá trị).
// Giao diện chỉ gọi khi ngôn ngữ là tiếng Việt; core lỗi / tắt -> giao diện giữ bản tiếng Anh của game.
(function (G) {
'use strict';
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = v => (v == null ? '' : typeof v === 'string' ? v : String(v));

// ---- giống fill_text của Rust (coachcalc.rs) ----
function fmtGame(v) {
    return str(v).split(/\s+/).filter(Boolean).map(x => { const m = /^(-?\d+)\.0+$/.exec(x); return m ? m[1] : x; }).join(' / ');
}
function fillText(s, vals) {
    let a = String(s).replace(/%([A-Za-z0-9_]+)%/g, (all, k) => { const v = vals[k.toLowerCase()]; return v === undefined ? all : fmtGame(v); });
    a = a.replace(/%%/g, '%');
    a = a.replace(/%([A-Za-z0-9_]+)%/g, '?');
    a = a.replace(/<br\s*\/?>/gi, '\n').replace(/<\/h1>/gi, '\n');
    a = a.replace(/<[^>]*>/g, '');
    return a.split('\n').map(x => x.split(/\s+/).filter(Boolean).join(' ')).filter(Boolean);
}
const avRaw = v => (isObj(v) ? v.value : v);
const ABILITY_KEYS = ['AbilityCooldown', 'AbilityManaCost', 'AbilityCastRange', 'AbilityDuration', 'AbilityDamage', 'AbilityCharges',
    'AbilityChargeRestoreTime', 'AbilityHealthCost', 'AbilityChannelTime', 'AbilityCastPoint'];
function valsOf(def) {
    const vals = {};
    if (isObj(def) && isObj(def.AbilityValues)) for (const [k, v] of Object.entries(def.AbilityValues)) vals[k.toLowerCase()] = avRaw(v);
    if (isObj(def)) for (const k of ABILITY_KEYS) if (def[k] !== undefined) vals[k.toLowerCase()] = def[k];
    return vals;
}
// mẫu "+ {value} Strength" -> regex khớp dòng chỉ số tiếng Anh đã điền số
function statRules(stats) {
    const out = [];
    for (const [en, vi] of Object.entries(isObj(stats) ? stats : {})) {
        if (typeof vi !== 'string' || en.startsWith('_')) continue;
        const norm = en.split(/\s+/).filter(Boolean).join(' ');
        const i = norm.indexOf('{value}');
        if (i < 0) continue;
        const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp('^' + esc(norm.slice(0, i)) + '(.+?)' + esc(norm.slice(i + 7)) + '$');
        out.push({ re, vi, fixed: norm.length - 7 });
    }
    out.sort((a, b) => b.fixed - a.fixed); // mẫu dài (cụ thể) trước: "% Movement Speed" trước "Movement Speed"
    return out;
}
function statLine(rules, line) {
    const l = str(line).split(/\s+/).filter(Boolean).join(' ');
    for (const r of rules) { const m = r.re.exec(l); if (m) return r.vi.replace('{value}', m[1]); }
    return line;
}

function create() {
    let host = null;
    let cache = { dir: null, items: null, vi: null, rules: null };
    function load() {
        const cur = host.data('game/current.json');
        const sub = cur && (typeof cur.dir === 'string' || typeof cur.dir === 'number') ? String(cur.dir) : '';
        const vi = host.data('knowledge/items-vi.json');
        if (cache.dir !== sub || cache.vi !== vi) {
            cache = { dir: sub, items: (sub && host.data('game/' + sub + '/items.json')) || {}, vi: isObj(vi) ? vi : {}, rules: statRules(isObj(vi) ? vi.stats : null) };
        }
        return cache;
    }
    function viOf(c, key) {
        const it = isObj(c.vi.items) ? c.vi.items[key] : null;
        return isObj(it) ? it : null;
    }
    function translate(c, key, d) {
        const out = Object.assign({}, d);
        if (Array.isArray(d.stats)) out.stats = d.stats.map(s => statLine(c.rules, s));
        const t = viOf(c, key);
        if (!t) return out;
        const vals = valsOf(c.items['item_' + key]);
        if (typeof t.desc === 'string') out.lines = fillText(t.desc, vals);
        if (Array.isArray(t.notes)) out.notes = t.notes.map(n => fillText(n, vals).join(' ')).filter(Boolean).join(' • ');
        out.vi = true;
        return out;
    }
    // tooltip nhiều dòng của Rust (items:tips): dòng 1 = đầu (đã theo ngôn ngữ app), tiếp theo chỉ số, mô tả, ghi chú
    function tipText(c, key, text) {
        const t = viOf(c, key);
        const parts = str(text).split('\n');
        if (!parts.length) return null;
        const head = parts[0];
        const stats = [];
        for (const p of parts.slice(1)) { const v = statLine(c.rules, p); if (v !== p) stats.push(v); }
        if (!t) return stats.length ? [head, ...stats, ...parts.slice(1 + stats.length)].join('\n') : null;
        const vals = valsOf(c.items['item_' + key]);
        const lines = typeof t.desc === 'string' ? fillText(t.desc, vals) : [];
        const notes = Array.isArray(t.notes) ? t.notes.map(n => fillText(n, vals).join(' ')).filter(Boolean).join(' • ') : '';
        return [head, ...stats, ...lines, notes].filter(Boolean).join('\n');
    }
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            const c = load();
            switch (method) {
                case 'detail': {
                    const key = typeof a.key === 'string' ? a.key : '';
                    if (!key || !isObj(a.d)) return null;
                    return translate(c, key, a.d);
                }
                case 'tips': {
                    const out = {};
                    for (const e of Array.isArray(a.entries) ? a.entries : []) {
                        if (!isObj(e) || typeof e.key !== 'string' || e.id == null) continue;
                        const v = tipText(c, e.key, e.text);
                        if (v) out[String(e.id)] = v;
                    }
                    return out;
                }
                case 'has': return !!viOf(c, typeof a.key === 'string' ? a.key : '');
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create, fillText, fmtGame, valsOf, statRules, statLine };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
