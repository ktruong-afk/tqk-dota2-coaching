// CORE "neutral": kế hoạch NGỌC (enchantment) của item rừng (trước đây src-tauri/src/neutral_plan.rs).
// Từ 7.42 mỗi hero nhận BỘ NGỌC CỐ ĐỊNH tier 1–4 (global + theo thuộc tính chính, game/<build>/neutral.json);
// chỉ artifact là ngẫu nhiên. Dùng để:
//  - neutral:plan (heroId)  -> theo tier: giờ mở, các ngọc được chọn (chỉ số theo level + nhóm tác dụng), ngọc nên chọn
//  - build:next             -> món kế tiếp TRÙNG tác dụng với ngọc sắp chọn (trong cửa sổ X phút) thì bỏ qua, kèm lý do
//  - dòng nhắc tier mở      -> thêm dòng "chọn ngọc ..." vào mốc timer-neutralN đã có (alerts.rs)
// Ghi chú: docs/GOI-Y-NEUTRAL.md. Turbo: dữ liệu game KHÔNG có giờ mở riêng cho Turbo -> chỉ trả giờ All Pick.
// Điểm vào:
//   plan {hero, attr, build}            -> kế hoạch (như neutral:plan)
//   avoid {plan, clock|null, window, full} -> [[key món, lý do]]  món cần tránh lúc này (full: lý do kèm tên món)
//   timerLine {plan, tier}              -> "Chọn ngọc Vampiric (hút máu)" | null
//   settings {settings}                 -> {on, window}   settings.neutralPlan + knowledge/rules/neutral.json windowSec
//   firstReason {avoid, key}            -> lý do | null
// Thứ tự duyệt object (AbilityValues, replaceable...) theo tên khoá đã sắp xếp — giống bản Rust cũ (serde_json Map).
(function (G) {
'use strict';

const REPLACEABLE_DEFAULT = [['lifesteal', ['lifesteal', 'mask_of_madness', 'satanic', 'vladmir']], ['spell_lifesteal', ['voodoo_mask']]];
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const sortedEntries = o => (isObj(o) ? Object.keys(o).sort().map(k => [k, o[k]]) : []);
const trimStart = (s, p) => { s = String(s); while (p && s.startsWith(p)) s = s.slice(p.length); return s; };
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** thuộc tính chính -> khoá trong neutral.json */
function normAttr(a) {
    switch (String(a || '').trim().toLowerCase()) {
        case 'str': case 'strength': case 'dota_attribute_strength': return 'strength';
        case 'agi': case 'agility': case 'dota_attribute_agility': return 'agility';
        case 'int': case 'intelligence': case 'intellect': case 'dota_attribute_intellect': return 'intelligence';
        case 'all': case 'universal': case 'dota_attribute_all': return 'universal';
        default: return null;
    }
}
function avRaw(v) {
    const x = isObj(v) ? v.value : v;
    if (typeof x === 'string') return x;
    if (typeof x === 'number') return String(x);
    return '';
}
/** giá trị theo level (chuỗi "110 170 230": level 1 -> 110; thiếu thì lấy số cuối) */
function atLevel(raw, level) {
    const parts = String(raw).split(/\s+/).filter(p => NUM.test(p)).map(Number);
    if (!parts.length) return null;
    const i = Math.min(Math.max(level - 1, 0), parts.length - 1);
    return parts[i];
}
/** tên chỉ số trong file game -> nhóm tác dụng (null = bỏ qua: tầm nhìn, chú thích...) */
function effectGroup(stat) {
    const s = String(stat).toLowerCase();
    if (s.includes('tooltip') || s.includes('vision') || s.startsWith('unholy')) return null;
    if (s.includes('spell_lifesteal')) return 'spell_lifesteal';
    if (s.includes('lifesteal')) return 'lifesteal';
    if (s === 'manacost_reduction' || s === 'mana_reduction_pct') return 'mana_cost';
    if (s === 'bat_reduce') return 'attack_speed';
    if (s.includes('reduce')) return null; // vd hp_regen_reduce: tác dụng xấu lên địch
    if (s.includes('max_health_regen') || s.includes('health_regen') || s.includes('health_restoration')) return 'regen';
    if (s.includes('health')) return 'hp';
    if (s.includes('mana_regen')) return 'mana_regen';
    if (s.includes('mana')) return 'mana';
    if (s.includes('magic_res')) return 'magic_res';
    if (s.includes('status_resistance')) return 'status_res';
    if (s.includes('armor')) return 'armor';
    if (s.includes('evasion')) return 'evasion';
    if (s.includes('attack_range')) return 'attack_range';
    if (s.includes('attack_speed')) return 'attack_speed';
    if (s.includes('movement_speed') || s.includes('movespeed')) return 'move_speed';
    if (s.includes('damage') && s.includes('incoming')) return 'drawback';
    if (s.includes('damage')) return 'damage';
    if (s.includes('primary_stat') || s.includes('strength') || s.includes('agility') || s.includes('intell') || s.includes('all_stats')) return 'stats';
    if (s.includes('gpm')) return 'gpm';
    if (s.includes('potency')) return 'potency';
    if (s.includes('cooldown')) return 'cooldown';
    if (s.includes('spell_amp') || s.includes('debuff_amp')) return 'spell_amp';
    if (s.includes('cast_range')) return 'cast_range';
    if (s.includes('cast_speed')) return 'cast_speed';
    if (s.includes('knockback')) return 'other';
    return null;
}
const LABELS = {
    lifesteal: 'hút máu', spell_lifesteal: 'hút máu phép', hp: 'máu', regen: 'hồi máu', mana: 'mana', mana_regen: 'hồi mana',
    mana_cost: 'giảm tốn mana', magic_res: 'kháng phép', status_res: 'kháng hiệu ứng', armor: 'giáp', evasion: 'né đòn',
    attack_range: 'tầm đánh', attack_speed: 'tốc đánh', move_speed: 'tốc chạy', damage: 'sát thương', stats: 'chỉ số chính',
    gpm: 'vàng/phút', potency: 'item potency', cooldown: 'giảm hồi chiêu', spell_amp: 'khuếch đại phép', cast_range: 'tầm phép',
    cast_speed: 'tốc ra chiêu', drawback: 'nhận thêm sát thương',
};
const groupLabel = g => LABELS[g] || 'khác';
function mmss(sec) { const s = Math.trunc(Math.max(Number(sec) || 0, 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
const PRETTY = { lifesteal: 'Morbid Mask', mask_of_madness: 'Mask of Madness', satanic: 'Satanic', vladmir: "Vladmir's Offering", voodoo_mask: 'Voodoo Mask' };
const prettyItem = k => PRETTY[k] || String(k).replace(/_/g, ' ');
// in số như Value của serde_json (tier trong lý do): số -> số, khác -> null
const jsonNum = v => (typeof v === 'number' ? String(v) : 'null');

/** chỉ số + nhóm tác dụng của 1 ngọc ở 1 level */
function enchantStats(d, key, level) {
    const stats = [];
    const groups = [];
    const it = d.items['item_' + key];
    for (const [stat, v] of sortedEntries(it && it.AbilityValues)) {
        const val = atLevel(avRaw(v), level);
        if (val === null || val === 0) continue;
        const g = effectGroup(stat);
        stats.push({ stat, value: val, group: g });
        if (g) {
            const gg = val < 0 ? 'drawback' : g; // số âm = tác dụng xấu (vd Greedy -70 sát thương)
            if (!groups.includes(gg)) groups.push(gg);
        }
    }
    return [stats, groups];
}
function enchantName(d, key) {
    const t = d.tooltips['item_' + key];
    return typeof t === 'string' ? t : trimStart(key, 'enhancement_');
}
function replaceable(d) {
    const m = d.picks && d.picks.replaceable;
    if (isObj(m)) return sortedEntries(m).map(([g, l]) => [g, Array.isArray(l) ? l.filter(x => typeof x === 'string') : []]);
    return REPLACEABLE_DEFAULT.map(([g, l]) => [g, l.slice()]);
}
/** món mua có tác dụng nào trong nhóm có thể thay (theo danh sách tay) */
function itemReplaceGroups(rep, itemKey) {
    const k = trimStart(itemKey, 'item_');
    return rep.filter(([, l]) => l.includes(k)).map(([g]) => g);
}
function groupValueEnchant(o, g) {
    return (Array.isArray(o.stats) ? o.stats : []).filter(s => s.group === g && typeof s.value === 'number').reduce((m, s) => Math.max(m, s.value), 0);
}
function itemGroupValue(d, itemKey, g) {
    const k = trimStart(itemKey, 'item_');
    const it = d.items['item_' + k];
    let m = 0;
    for (const [stat, v] of sortedEntries(it && it.AbilityValues)) {
        if (effectGroup(stat) !== g) continue;
        const x = atLevel(avRaw(v), 1);
        if (x !== null) m = Math.max(m, x);
    }
    return m;
}
function manualPick(d, heroKey, tier) {
    const h = d.picks && isObj(d.picks.heroes) ? d.picks.heroes[heroKey] : null;
    const v = h && h[String(tier)];
    if (typeof v !== 'string') return null;
    return v.startsWith('enhancement_') ? v : 'enhancement_' + v;
}

/** kế hoạch ngọc cho 1 hero. build = các món dự định mua (để chọn ngọc thay được món) */
function enchantPlan(d, heroKeyIn, attrHint, build) {
    if (!d) return { ok: false, error: 'no_game_data' };
    const heroKey = trimStart(heroKeyIn, 'npc_dota_hero_');
    const h = d.heroes['npc_dota_hero_' + heroKey];
    const attr = normAttr(attrHint) || (h && typeof h.AttributePrimary === 'string' ? normAttr(h.AttributePrimary) : null);
    if (!attr) return { ok: false, error: 'unknown_hero' };
    const rep = replaceable(d);
    const buildKeys = (Array.isArray(build) ? build : []).filter(b => typeof b === 'string').map(b => trimStart(b, 'item_'));
    const tiers = [];
    for (const t of Array.isArray(d.neutral && d.neutral.tiers) ? d.neutral.tiers : []) {
        const tier = Number.isInteger(t && t.tier) ? t.tier : 0;
        const start = typeof (t && t.startAt) === 'number' ? t.startAt : 0;
        const ench = t && t.enchantments;
        const opts = [];
        for (const pool of ['global', attr]) {
            for (const e of Array.isArray(ench && ench[pool]) ? ench[pool] : []) {
                const key = e && typeof e.key === 'string' ? e.key : '';
                if (!key || opts.some(o => o.key === key)) continue;
                const level = Number.isInteger(e.level) && e.level >= 0 ? e.level : 1;
                const [stats, groups] = enchantStats(d, key, level);
                const kn = d.knowledge && d.knowledge.enchantments && d.knowledge.enchantments[key];
                const vi = kn && kn.vi !== undefined ? kn.vi : null;
                opts.push({ key, name: enchantName(d, key), level, pool, stats, groups, vi });
            }
        }
        // chọn ngọc: (1) bảng soạn tay -> (2) ngọc thay được món trong build -> (3) mặc định: ngọc theo thuộc tính đầu tiên
        const hasGroup = (o, g) => o.groups.includes(g);
        // thay được món khi: cùng nhóm tác dụng (danh sách tay) VÀ chỉ số ngọc >= 80% chỉ số của món
        const covers = o => buildKeys.filter(b => itemReplaceGroups(rep, b).some(g => hasGroup(o, g) && groupValueEnchant(o, g) >= 0.8 * itemGroupValue(d, b, g)));
        let pick = null;
        const mk = manualPick(d, heroKey, tier);
        if (mk && opts.some(o => o.key === mk)) pick = [mk, 'manual', []];
        if (!pick) { const o = opts.find(x => covers(x).length); if (o) pick = [o.key, 'replaces_item', covers(o)]; }
        if (!pick) { const o = opts.find(x => x.pool === attr) || opts[0]; if (o) pick = [o.key, 'attribute_default', []]; }
        let [pk, why, replaces] = pick || ['', '', []];
        if (why === 'manual') { const o = opts.find(x => x.key === pk); if (o) replaces = covers(o); }
        tiers.push({
            tier, startAt: start,
            options: t && t.enchantOptions !== undefined ? t.enchantOptions : null,
            enchantments: opts,
            pick: opts.find(o => o.key === pk) || null,
            pickReason: why,
            replaces,
        });
    }
    return { ok: true, hero: heroKey, attr, tiers, turbo: null, turboNote: 'Dữ liệu game không có giờ mở tier riêng cho Turbo — giờ ở đây là All Pick.' };
}

/** món cần TRÁNH lúc này: [[key, lý do (chưa có tên món)]]. Chỉ khi biết giờ trận và clock >= giờ mở tier - window */
function avoidNow(plan, clock, win) {
    if (typeof clock !== 'number') return [];
    const out = [];
    for (const t of Array.isArray(plan && plan.tiers) ? plan.tiers : []) {
        const start = typeof t.startAt === 'number' ? t.startAt : 0;
        if (clock < start - win) continue;
        const pk = t.pick || {};
        const name = typeof pk.name === 'string' ? pk.name : '';
        const groups = (Array.isArray(pk.groups) ? pk.groups : []).filter(x => typeof x === 'string');
        const effect = groups.find(g => g === 'lifesteal' || g === 'spell_lifesteal') || groups[0] || '';
        for (const r of Array.isArray(t.replaces) ? t.replaces : []) {
            if (typeof r !== 'string' || out.some(([x]) => x === r)) continue;
            out.push([r, `Tier ${jsonNum(t.tier)} (${mmss(start)}) chọn ngọc ${name} (${groupLabel(effect)}) → khỏi mua`]);
        }
    }
    return out;
}
/** lý do lọc 1 món (guide / build) theo danh sách tránh */
function firstReason(avoid, key) {
    const k = trimStart(key, 'item_');
    const f = (Array.isArray(avoid) ? avoid : []).find(a => Array.isArray(a) && a[0] === k);
    return f ? `${f[1]} ${prettyItem(f[0])}` : null;
}
/** dòng phụ cho mốc timer-neutralN: "Chọn ngọc Vampiric (hút máu)" */
function timerLine(plan, tier) {
    const t = (Array.isArray(plan && plan.tiers) ? plan.tiers : []).find(x => x && x.tier === tier);
    if (!t || !t.pick || typeof t.pick.name !== 'string' || !Array.isArray(t.pick.groups)) return null;
    const name = t.pick.name;
    const groups = t.pick.groups.filter(g => typeof g === 'string' && g !== 'drawback')
        .map((g, i) => [g, i]).sort((a, b) => ((a[0] === 'lifesteal' || a[0] === 'spell_lifesteal' ? 0 : 1) - (b[0] === 'lifesteal' || b[0] === 'spell_lifesteal' ? 0 : 1)) || a[1] - b[1])
        .map(x => x[0]).slice(0, 2);
    const fx = groups.map(groupLabel).join(', ');
    return fx ? `Chọn ngọc ${name} (${fx})` : `Chọn ngọc ${name}`;
}

function create() {
    let host = null;
    let cache = { dir: null, d: null };
    // knowledge: bản đã đồng bộ trước, bản đi kèm sau (host.data làm việc đó)
    function load() {
        const cur = host.data('game/current.json');
        const sub = cur && (typeof cur.dir === 'string' || typeof cur.dir === 'number') ? String(cur.dir) : '';
        if (!sub) return null;
        const neutral = host.data('game/' + sub + '/neutral.json');
        if (neutral == null) return null;
        if (cache.dir !== sub) {
            cache = { dir: sub, d: {
                items: host.data('game/' + sub + '/items.json') || {},
                heroes: host.data('game/' + sub + '/heroes.json') || {},
                tooltips: host.data('game/' + sub + '/tooltips.json') || {},
            } };
        }
        return Object.assign({ neutral }, cache.d, {
            knowledge: host.data('knowledge/neutral-items.json') || {},
            picks: host.data('knowledge/enchant-picks.json') || {},
        });
    }
    function windowDefault() {
        const r = host.data('knowledge/rules/neutral.json');
        return r && typeof r.windowSec === 'number' ? r.windowSec : 900;
    }
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            switch (method) {
                case 'plan': return enchantPlan(load(), typeof a.hero === 'string' ? a.hero : '', typeof a.attr === 'string' ? a.attr : '', a.build);
                case 'avoid': {
                    const l = avoidNow(a.plan, typeof a.clock === 'number' ? a.clock : null, typeof a.window === 'number' ? a.window : windowDefault());
                    return a.full ? l.map(x => [x[0], firstReason(l, x[0])]) : l; // full: lý do đầy đủ kèm tên món
                }
                case 'timerLine': return timerLine(a.plan, Number.isInteger(a.tier) ? a.tier : -1);
                case 'firstReason': return firstReason(a.avoid, typeof a.key === 'string' ? a.key : '');
                case 'settings': {
                    const c = a.settings && isObj(a.settings.neutralPlan) ? a.settings.neutralPlan : {};
                    const on = typeof c.enabled === 'boolean' ? c.enabled : true;
                    const w = typeof c.windowMin === 'number' && c.windowMin >= 0 ? c.windowMin * 60 : windowDefault();
                    return { on, window: w };
                }
                case 'windowDefault': return windowDefault();
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create, normAttr, atLevel, effectGroup, groupLabel, enchantPlan, avoidNow, firstReason, timerLine, mmss, itemReplaceGroups };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
