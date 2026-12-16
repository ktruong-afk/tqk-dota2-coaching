// CORE "event-guide" — hướng dẫn trong trận event (vd Midway of Madness). Mọi nội dung là dữ liệu (data/events).
// Host khớp trận với event (match trong data/events/list/<id>.json) rồi gọi (docs/CORE-API.md):
//   load {event}            nạp hồ sơ event: profile.skillOrder / profile.guide (file trong gói events)
//   clear                   hết trận event
//   tick {gsi, hero}        -> { skill: {id,name,slot,unspent}|null, nextItem: {key,name,cost,parts}|null }
//   note {hero?}            ghi chú event cho bảng chữ (mục riêng của hero nếu có)
//   skillNext {order, hero, abilities, level}   hàm thuần (công cụ / kiểm thử)
(function (G) {
'use strict';

const abNorm = id => String(id).replace(/_dc$/, '');
function abilitiesOf(s) {
    return Object.values((s && s.abilities) || {}).filter(a => a && typeof a.name === 'string').map(a => [a.name, Number.isInteger(a.level) ? a.level : 0]);
}

// Skill nên cộng theo thứ tự trong `order` ({ defaults:{ultLevels,maxBasic,maxUlt}, heroes:{key:{skills,ult,early,priority,free}} }).
// Chỉ tính skill có trong danh sách của hero (bỏ skill mua vui / hồi sinh của event). Hết điểm -> null.
// Lên cấp lúc đang chết (event: nằm chờ hồi sinh) vẫn cộng được điểm -> không đòi còn sống.
// `seen` (tuỳ chọn): Map abNorm(id) -> cấp cao nhất đã thấy trong trận. GSI đôi khi bỏ sót 1 skill (vd Dead Shot của Muerta)
// -> không có nó sẽ tưởng skill về 0 và nhắc cộng sai. Điểm chưa cộng bị chặn bởi số điểm còn học được (skill max thì không nhắc).
function skillNext(order, hero, abilities, level, seen) {
    const h = order && order.heroes && order.heroes[hero];
    if (!h || !(level > 0)) return null;
    const d = order.defaults || {};
    const num = (k, def) => (Number.isInteger(h[k]) ? h[k] : Number.isInteger(d[k]) ? d[k] : def);
    const maxBasic = num('maxBasic', 4), maxUlt = num('maxUlt', 3);
    const ultLevels = Array.isArray(h.ultLevels) ? h.ultLevels : Array.isArray(d.ultLevels) ? d.ultLevels : [6, 12, 18];
    const ids = k => (Array.isArray(h[k]) ? h[k].filter(x => typeof x === 'string') : []);
    const ult = typeof h.ult === 'string' ? h.ult : '';
    const early = ids('early'), prio = ids('priority');
    const all = [];
    for (const x of [...early, ...prio, ult]) if (x && !all.some(y => abNorm(y) === abNorm(x))) all.push(x);
    if (!all.length) return null;
    const cur = id => Math.max(0, ...abilities.filter(([n]) => abNorm(n) === abNorm(id)).map(([, l]) => l));
    if (!all.some(id => abilities.some(([n]) => abNorm(n) === abNorm(id)))) return null;
    if (seen instanceof Map) for (const id of all) { const l = cur(id); if (l > (seen.get(abNorm(id)) || 0)) seen.set(abNorm(id), l); }
    const lvl = id => Math.max(cur(id), seen instanceof Map ? (seen.get(abNorm(id)) || 0) : 0);
    const ov = h.maxLevels && typeof h.maxLevels === 'object' ? h.maxLevels : {};
    const cap = id => (Number.isInteger(ov[id]) ? ov[id] : id === ult ? maxUlt : maxBasic);
    const spent = all.reduce((a, id) => a + lvl(id), 0);
    const room = all.reduce((a, id) => a + Math.max(0, cap(id) - lvl(id)), 0);
    const unspent = Math.min(level - spent, room);
    if (unspent <= 0) return null;
    const free = h.free === true;
    const basicOk = id => { const l = lvl(id); return l < cap(id) && (free || l + 1 <= Math.trunc((level + 1) / 2)); };
    let pick = null;
    if (ult && lvl(ult) < cap(ult) && ultLevels[lvl(ult)] != null && level >= ultLevels[lvl(ult)]) pick = ult;
    else pick = early.find(id => lvl(id) === 0 && basicOk(id)) || prio.find(basicOk) || all.filter(id => id !== ult).find(basicOk) || null;
    if (!pick) return null;
    const info = (Array.isArray(h.skills) ? h.skills : []).find(x => x && abNorm(x.id) === abNorm(pick));
    return { id: pick, name: (info && info.name) || pick, slot: (info && info.slot) || '', unspent };
}

// Món kế trong event: món đầu tiên trong guide.heroes[hero].items chưa có trong túi
// `skip` (tuỳ chọn): Set món người chơi đã bỏ qua (đủ vàng mà tiêu vào món khác) -> chuyển sang món kế.
function guideNextItem(guide, hero, items, skip) {
    const l = guide && guide.heroes && guide.heroes[hero] && guide.heroes[hero].items;
    if (!Array.isArray(l)) return null;
    for (const x of l) {
        if (!x || typeof x.id !== 'string') continue;
        const key = x.id.replace(/^item_/, '');
        if (items.has(key) || (skip instanceof Set && skip.has(key))) continue;
        if (!(typeof x.cost === 'number' && x.cost > 0)) continue;
        return { key, name: typeof x.name === 'string' ? x.name : key, cost: x.cost, parts: [] };
    }
    return null;
}

function itemsOf(s) {
    const items = new Set();
    for (const [k, x] of Object.entries((s && s.items) || {})) {
        if (!(k.startsWith('slot') || k.startsWith('stash') || k.startsWith('neutral') || k === 'teleport0')) continue;
        const n = x && x.name;
        if (n && n !== 'empty') items.add(n.replace(/^item_/, ''));
    }
    return items;
}

// Ghi chú event cho bảng chữ: mục riêng của hero (augment theo giai đoạn, đồ nên nhắm) + tối đa 3 mục từ sections
function noteFor(ev, hero, guide) {
    const pr = (ev && ev.profile) || {};
    const pick = Array.isArray(pr.noteSections) ? pr.noteSections.filter(x => typeof x === 'string') : [];
    const items = [];
    const h = hero && guide && guide.heroes && guide.heroes[hero];
    if (h) {
        const names = (k, n) => (Array.isArray(h[k]) ? h[k] : []).map(x => x && x.name).filter(x => typeof x === 'string').slice(0, n);
        const lines = [];
        for (const [k, label] of [['early', 'Đầu'], ['mid', 'Giữa'], ['late', 'Cuối']]) {
            const l = names(k, 2);
            if (l.length) lines.push(label + ': ' + l.join(' · '));
        }
        if (lines.length) items.push({ head: 'Augment nên chọn', lines });
        const it = names('items', 3);
        if (it.length) items.push({ head: 'Đồ nên nhắm', lines: [it.join(' → ')] });
    }
    const room = Math.max(1, 3 - items.length);
    const more = (Array.isArray(ev && ev.sections) ? ev.sections : [])
        .filter(s => s && (s.text !== undefined || s.bullets !== undefined))
        .filter(s => !pick.length || (typeof s.id === 'string' && pick.includes(s.id)))
        .slice(0, room)
        .map(s => {
            const lines = [];
            if (typeof s.text === 'string') lines.push(s.text);
            if (Array.isArray(s.bullets)) lines.push(...s.bullets.slice(0, 3));
            return { head: s.title === undefined ? null : s.title, lines: lines.slice(0, 3) };
        });
    items.push(...more);
    return { title: (ev && ev.title !== undefined) ? ev.title : 'Event', items };
}

function create() {
    let host = null, ev = null, order = null, guide = null, off = new Set();
    // trạng thái trong trận: cấp skill cao nhất đã thấy; món đã bỏ qua; món đang gợi ý + đã từng đủ vàng chưa
    let seen = new Map(), skipped = new Set(), cand = null, hero0 = '', skSince = null;
    const reset = () => { seen = new Map(); skipped = new Set(); cand = null; hero0 = ''; skSince = null; };
    const file = rel => (typeof rel === 'string' && rel && !rel.includes('..') ? host.data('events/' + rel) : null);
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            switch (method) {
                case 'load': {
                    ev = a.event && typeof a.event === 'object' ? a.event : null;
                    const pr = (ev && ev.profile) || {};
                    order = file(pr.skillOrder);
                    guide = file(pr.guide);
                    off = new Set(Array.isArray(pr.suppress) ? pr.suppress : []);
                    reset();
                    return { ok: !!ev, skillOrder: !!order, guide: !!guide };
                }
                case 'clear': ev = null; order = null; guide = null; off = new Set(); reset(); return true;
                case 'tick': {
                    if (!ev) return { skill: null, nextItem: null };
                    const s = a.gsi || {};
                    const hero = typeof a.hero === 'string' ? a.hero : '';
                    const level = s.hero && Number.isInteger(s.hero.level) ? s.hero.level : 0;
                    if (hero !== hero0) { reset(); hero0 = hero; }
                    let nextItem = null;
                    if (off.has('nextItem')) {
                        const bag = itemsOf(s);
                        const gold = s.player && Number.isFinite(s.player.gold) ? s.player.gold : null;
                        // đã đủ vàng cho món đang gợi ý, rồi vàng tụt dưới giá mà món vẫn chưa có -> người chơi chọn món khác: bỏ qua món này
                        if (cand && !bag.has(cand.key) && cand.rich && gold !== null && gold < cand.cost) skipped.add(cand.key);
                        nextItem = guideNextItem(guide, hero, bag, skipped);
                        if (!nextItem) cand = null;
                        else {
                            if (!cand || cand.key !== nextItem.key) cand = { key: nextItem.key, cost: nextItem.cost, rich: false };
                            if (gold !== null && gold >= cand.cost) cand.rich = true;
                        }
                    }
                    // skill-order.json defaults.graceSecs (mặc định 0 = nhắc ngay khi lên cấp): chỉ nhắc khi điểm để đó quá N giây
                    let skill = order ? skillNext(order, hero, abilitiesOf(s), level, seen) : null;
                    const clock = s.map && Number.isFinite(s.map.clock_time) ? s.map.clock_time : null;
                    const grace = order && order.defaults && Number.isFinite(order.defaults.graceSecs) ? order.defaults.graceSecs : 0;
                    if (!skill) skSince = null;
                    else if (clock !== null) { if (skSince === null || clock < skSince) skSince = clock; if (clock - skSince < grace) skill = null; }
                    return { skill, nextItem };
                }
                case 'note': return ev ? noteFor(ev, typeof a.hero === 'string' && a.hero ? a.hero : null, guide) : null;
                case 'skillNext': return skillNext(a.order, a.hero, Array.isArray(a.abilities) ? a.abilities : [], a.level);
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create, skillNext, guideNextItem, noteFor, abilitiesOf, itemsOf };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
