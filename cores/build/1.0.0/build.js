// Thư viện thuần của core "build" (chuyển từ Rust coachcalc.rs + api build:next, 14/12/2026):
//  - itemBuild: itemPopularity (OpenDota) -> 4 giai đoạn
//  - nextItem / nextFromGuide: món kế tiếp theo độ phổ biến / theo guide (bỏ món đã có, đã nằm trong món lớn)
//  - itemParts: thành phần CHƯA CÓ của 1 món (công thức item_recipe_<key> trong items.json của bản game)
//  - mergeBought: đồ đã có trong TRẬN NÀY (kể cả đã bán / đã ghép) cũng tính là "đã có"
// items = core.items (khoá = id OpenDota, mỗi món { key, cost, components, recipe, ... }).
(function (G) {
'use strict';

const PHASES = [['start_game_items', 'start'], ['early_game_items', 'early'], ['mid_game_items', 'mid'], ['late_game_items', 'late']];
const truthy = v => v !== undefined && v !== null && v !== false && v !== 0 && v !== '' && !(typeof v === 'number' && isNaN(v));
// như coachcalc::js_num (Number của JS; thiếu -> 0)
function jsNum(v) {
    if (v === undefined || v === null) return 0;
    if (typeof v === 'object' && !Array.isArray(v)) return NaN;
    return Number(v);
}
const pos = x => (isNaN(x) ? 0 : Math.max(x, 0));   // f64::max(x, 0.0) của Rust: NaN -> 0
const sOf = (v, k) => (v && typeof v[k] === 'string' ? v[k] : '');
const costOf = it => jsNum(it ? it.cost : undefined);

function itemBuild(popularity, items, t) {
    const out = [];
    PHASES.forEach(([key, phase], i) => {
        const counts = popularity && popularity[key] && typeof popularity[key] === 'object' ? popularity[key] : {};
        const ids = Object.keys(counts).map(k => [/^-?\d+$/.test(k) ? parseInt(k, 10) : Number.MAX_SAFE_INTEGER, counts[k]]).sort((a, b) => a[0] - b[0]);
        const rows = [];
        for (const [id, cnt] of ids) {
            const item = items ? items[String(id)] : undefined;
            if (!item) continue;
            if (truthy(item.recipe)) continue;
            if (i >= 2 && !truthy(item.components)) continue;
            rows.push([jsNum(cnt), { item, count: cnt }]);
        }
        rows.sort((a, b) => (b[0] > a[0] ? 1 : b[0] < a[0] ? -1 : 0));
        out.push({ key, label: t('build.' + phase, {}), list: rows.slice(0, 8).map(r => r[1]) });
    });
    return out;
}

function byKey(items) {
    const m = new Map();
    for (const it of Object.values(items || {})) if (it && typeof it.key === 'string') m.set(it.key, it);
    return m;
}
function componentsDeep(key, by, seen) {
    const it = by.get(key);
    const comps = it && Array.isArray(it.components) ? it.components.filter(x => typeof x === 'string') : [];
    for (const c of comps) {
        if (seen.has(c)) continue;
        seen.add(c);
        componentsDeep(c, by, seen);
    }
}

function nextItem(build, inventory, gold, items) {
    const by = byKey(items);
    const have = new Set(inventory);
    const covered = new Set();
    for (const k of inventory) componentsDeep(k, by, covered);
    const cands = (Array.isArray(build) ? build : []).slice(1)
        .flatMap(p => (p && Array.isArray(p.list) ? p.list : []))
        .map(r => (r ? r.item : null)).filter(x => x !== null && x !== undefined);
    const inter = new Set();
    for (const it of cands) componentsDeep(sOf(it, 'key'), by, inter);
    for (const item of cands) {
        const k = sOf(item, 'key');
        if (!truthy(item.components) || costOf(item) < 1000) continue;
        if (have.has(k) || covered.has(k) || inter.has(k)) continue;
        return { item, missing: pos(costOf(item) - gold) };
    }
    return null;
}

// guideItems: [{ item, min }]
function nextFromGuide(guideItems, inventory, gold, items) {
    const by = byKey(items);
    const have = new Set(inventory);
    const covered = new Set();
    for (const k of inventory) componentsDeep(k, by, covered);
    const later = new Set();
    for (const g of guideItems) componentsDeep(sOf(g, 'item'), by, later);
    const minOf = g => (g && typeof g.min === 'number' ? g.min : null);
    const sorted = guideItems.map((g, i) => [g, i]).sort((a, b) => {
        const x = minOf(a[0]) ?? 1e9, y = minOf(b[0]) ?? 1e9;
        return x < y ? -1 : x > y ? 1 : a[1] - b[1];
    }).map(p => p[0]);
    for (const g of sorted) {
        const item = by.get(sOf(g, 'item'));
        if (!item) continue;
        if (costOf(item) < 500) continue;
        const k = sOf(item, 'key');
        if (have.has(k) || covered.has(k) || later.has(k)) continue;
        return { item, missing: pos(costOf(item) - gold), min: minOf(g) };
    }
    return null;
}

// đồ đã mua trong trận này (bản ghi trận, cùng hero) gộp vào túi đồ
function mergeBought(inventory, bought) {
    const inv = inventory.slice();
    for (const k0 of bought || []) {
        if (typeof k0 !== 'string') continue;
        const k = k0.replace(/^item_/, '');
        if (!inv.some(x => x.replace(/^item_/, '') === k)) inv.push(k);
    }
    return inv;
}

// itemsTxt = items.json của bản game (giá ItemCost chuỗi), tooltips = tooltips.json (tên)
function itemParts(itemsTxt, tooltips, key, inv) {
    const rec = itemsTxt && itemsTxt['item_recipe_' + key];
    const reqs = rec && rec.ItemRequirements && typeof rec.ItemRequirements['01'] === 'string' ? rec.ItemRequirements['01'] : '';
    const owned = (inv || []).slice();
    const out = [];
    const costOfTxt = v => {
        const c = v && v.ItemCost;
        if (typeof c === 'string') return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(c) ? Number(c) : 0;   // str::parse::<f64> của Rust
        return typeof c === 'number' ? c : 0;
    };
    for (const raw of reqs.split(';')) {
        const part = raw.trim().replace(/^(item_)+/, '');
        if (!part || part.includes('*')) continue;
        const i = owned.indexOf(part);
        if (i >= 0) { owned.splice(i, 1); continue; }
        const cost = costOfTxt(itemsTxt['item_' + part]);
        if (cost <= 0) continue;
        const nm = tooltips && typeof tooltips['item_' + part] === 'string' ? tooltips['item_' + part] : part;
        out.push({ key: part, name: nm, cost });
    }
    // giá giảm dần, giữ thứ tự gốc khi bằng nhau (như sort_by ổn định của Rust)
    return out.map((p, i) => [p, i]).sort((a, b) => (b[0].cost - a[0].cost) || (a[1] - b[1])).map(x => x[0]);
}

// danh sách key món trong build (cho host tính món tránh theo ngọc item rừng)
const buildKeys = build => (Array.isArray(build) ? build : []).flatMap(p => (p && Array.isArray(p.list) ? p.list : []))
    .map(r => r && r.item && r.item.key).filter(k => typeof k === 'string');

const api = { itemBuild, nextItem, nextFromGuide, mergeBought, itemParts, buildKeys, jsNum };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods.build = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
