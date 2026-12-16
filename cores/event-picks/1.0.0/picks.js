// CORE "event-picks" — chấm điểm / xếp hạng "chọn 1 trong 3" của event. BẢN DUY NHẤT: app chạy trong QuickJS,
// tools/events/picks.js (sinh picks.json) và kiểm thử require cùng file.
(function (G) {
'use strict';
// Chấm điểm MỌI lựa chọn có thể gặp trong 1 trận event (augment skill riêng của hero, augment chung, souvenir) theo giai đoạn
// đầu / giữa / cuối — để khi game đưa 3 lựa chọn, app nói nên lấy cái nào. Chỉ dùng dữ liệu đã crawl (data/events/<id>/).
// Dùng chung: tools/events/midway-guide.js (sinh picks.json) và preview / kiểm thử (rankChoice).

const STAGES = ['early', 'mid', 'late'];
const clamp = v => Math.max(0, Math.min(100, Math.round(v)));
const norm = s => String(s || '').toLowerCase();
const stripDc = s => String(s || '').replace(/_dc$/, '');
const arr = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

// ---------- công thức (ghi vào _note của picks.json để ai cũng đọc được) ----------
// Augment skill riêng: điểm = W[giai đoạn][hiệu ứng][vai trò skill] (+6 nếu event buff skill đó, −6 nếu độ hiếm common)
//   vai trò: top = skill ưu tiên 1 trong skill-order.json, second = ưu tiên 2, third = skill thường còn lại, ult = chiêu cuối, other = shard/nội tại
//   hiệu ứng (theo tên augment): lvl = Extra ability levels / Ability level, cd = Cooldown…, dmg = Damage…, area = Radius/Range…, amp = Augment Amplifier, util = còn lại
const W = {
    early: { lvl: [95, 72, 50, 40, 35], dmg: [85, 62, 45, 40, 35], cd: [80, 58, 42, 45, 30], area: [65, 50, 38, 35, 30], util: [60, 45, 35, 32, 28], amp: [32, 26, 22, 22, 20] },
    mid: { lvl: [85, 80, 58, 60, 40], dmg: [90, 75, 52, 62, 40], cd: [72, 62, 45, 65, 35], area: [70, 58, 42, 45, 32], util: [60, 52, 40, 45, 30], amp: [65, 55, 45, 50, 35] },
    late: { lvl: [70, 68, 52, 85, 40], dmg: [75, 68, 50, 90, 40], cd: [62, 55, 42, 80, 35], area: [62, 52, 40, 60, 32], util: [55, 48, 38, 55, 30], amp: [88, 78, 62, 85, 45] },
};
const ROLES = ['top', 'second', 'third', 'ult', 'other'];
const EFFECT_VI = { lvl: 'thêm cấp', dmg: 'tăng sát thương', cd: 'giảm hồi chiêu', area: 'rộng hơn', amp: 'nhân augment đã có', util: 'tăng hiệu quả' };
const ROLE_VI = { top: 'skill chính', second: 'skill phụ', third: 'skill thứ 3', ult: 'chiêu cuối', other: 'skill phụ trợ' };
const TAG_VI = { Attack: 'đánh thường', Spell: 'phép', Survival: 'sống dai', Damage: 'sát thương', Mobility: 'di chuyển', Control: 'khống chế', Summon: 'triệu hồi', Area: 'diện rộng', Cooldown: 'hồi chiêu', Stats: 'chỉ số', Economy: 'vàng / XP', Heal: 'hồi máu', Scaling: 'mạnh dần' };

function effectOf(a) {
    const n = norm(String(a.name || '').split('—').pop());
    if (/augment amplifier/.test(n)) return 'amp';
    if (/extra ability levels|ability level/.test(n)) return 'lvl';
    if (/cooldown|charge restore/.test(n)) return 'cd';
    if (/damage|crit/.test(n)) return 'dmg';
    if (/radius|range|area/.test(n)) return 'area';
    const tags = a.tags || [];
    if (tags.includes('Damage')) return 'dmg';
    if (tags.includes('Cooldown')) return 'cd';
    if (tags.includes('Area')) return 'area';
    return 'util';
}

// event buff skill nào nhiều nhất: trung bình (giá trị event / giá trị thường); hồi chiêu & mana: đảo ngược
function buffOf(combat) {
    const out = {};
    for (const [id, c] of Object.entries(combat || {})) {
        const rs = [];
        for (const p of arr(c && c.p)) {
            const [key, , , , mw, st] = p;
            if (!Array.isArray(mw) || !Array.isArray(st) || !mw.length || !st.length) continue;
            const m = mw.reduce((s, x) => s + Number(x || 0), 0) / mw.length;
            const s = st.reduce((s, x) => s + Number(x || 0), 0) / st.length;
            if (!(m > 0) || !(s > 0)) continue;
            rs.push(/cooldown|manacost|charge/i.test(key) ? s / m : m / s);
        }
        if (rs.length) out[stripDc(id)] = rs.reduce((x, y) => x + y, 0) / rs.length;
    }
    return out;
}

// vai trò của từng skill (theo tên hiển thị, vì augment chỉ ghi abilityName)
function rolesOf(order, detail) {
    const byName = {};
    const o = order || {};
    const name = id => { const s = (o.skills || []).find(x => stripDc(x.id) === stripDc(id)); if (s) return s.name; const a = arr(detail && detail.abilities).find(x => stripDc(x.id) === stripDc(id)); return a ? a.name : ''; };
    const idOf = n => { const a = arr(detail && detail.abilities).find(x => x.name === n); return a ? stripDc(a.id) : ''; };
    const prio = (o.priority || []).map(name).filter(Boolean);
    prio.forEach((n, i) => { byName[norm(n)] = i === 0 ? 'top' : i === 1 ? 'second' : 'third'; });
    for (const s of o.skills || []) if (!byName[norm(s.name)] && s.slot !== 'R') byName[norm(s.name)] = 'third';
    if (o.ult) byName[norm(name(o.ult))] = 'ult';
    return { role: n => byName[norm(n)] || 'other', idOf, skillNames: Object.keys(byName) };
}

function heroProfile(h, gd) {
    const paths = (h.recommendedPaths || []).map(norm);
    const role = norm((gd && gd.role) + ' ' + h.roleTag);
    const bonus = {};
    if (paths.includes('attack') || /carry|attack/.test(role)) bonus.Attack = 8;
    if (paths.includes('spells') || /spell|phép|burst|nuke/.test(role)) bonus.Spell = 8;
    if (paths.includes('survival') || h.attackType === 'melee') bonus.Survival = h.attackType === 'melee' ? 8 : 5;
    if (/summon|triệu hồi/.test(role)) bonus.Summon = 6;
    const attr = { agi: 'agility', str: 'strength', int: 'intelligence', universal: '' }[h.primaryAttr] || '';
    return { bonus, attr, melee: h.attackType === 'melee' };
}

// ---------- augment chung (không theo hero): luật từ khoá trên mô tả ----------
function sharedScore(a) {
    const d = norm(a.description);
    const tags = a.tags || [];
    let s = [40, 40, 40];
    const why = [];
    const add = (v, w) => { s = s.map((x, i) => x + v[i]); if (w) why.push(w); };
    if (a.category === 'eldritch') return { s: [8, 8, 8], why: 'Eldritch: chỉ có hiệu ứng xấu cho món đồ gắn vào — tránh' };
    if (a.category === 'socket_tool') return { s: [35, 45, 50], why: 'Công cụ gắn augment (nhân đôi / tháo) — có ích khi đã có augment tốt' };
    if (a.category === 'item_support') return { s: [40, 55, 62], why: 'Tăng sức mạnh món đồ được gắn — mạnh khi đã có đồ tốt' };
    if (/placeholder/.test(d)) return { s: [25, 25, 25], why: 'Chưa rõ tác dụng (dữ liệu game chưa xác nhận)' };
    if (/you die/.test(d)) return { s: [5, 5, 5], why: 'Mất mạng để đổi vàng — tránh' };
    if (/(gold|xp)\s*\+|\+\d+%?\s*(gold|xp)|reroll|discount|\+\d+ items/.test(d)) add([28, 8, -20], 'thêm vàng / XP — lấy sớm lợi nhất');
    else if (/in exchange for|(gold|xp)\s*-/.test(d)) add([-10, -10, -10], 'tốn vàng / XP');
    if (/enemy count \+/.test(d)) add([-4, -4, -4], 'thêm quái');
    if (/spell amplification|attack damage|attack speed|cooldown reduction|outgoing damage/.test(d)) add([10, 10, 10], 'tăng sát thương');
    if (/magic resistance \+|health \+|incoming damage -/.test(d)) add([6, 6, 6], 'sống dai hơn');
    if (/for the run/.test(d)) add([5, 5, 0], 'giữ cả trận');
    else if (/next stage/.test(d)) add([-3, -3, -3], 'chỉ màn kế');
    const neg = (d.match(/(armor|health|max hp|max mana|magic resistance|movement speed|attack damage|attack speed|gold|xp)\s*-\s*\d|-\d+%?\s*(max hp|max mana|movement speed|cooldown reduction|area of effect|strength|agility|intelligence)|incoming damage \+/g) || []).length;
    if (neg) add([-6 * neg, -6 * neg, -6 * neg], neg > 1 ? 'có ' + neg + ' mặt trừ' : 'có mặt trừ');
    if (/life/.test(d) && !/costs 1 maximum life/.test(d)) add([4, 4, 4], 'thêm mạng');
    const kind = a.category === 'tarot' ? 'Tarot' : 'Augment gặp NPC';
    return { s: s.map(clamp), why: kind + ': ' + (why.join(', ') || 'hiệu quả trung bình') };
}

// điểm augment chung cho 1 hero: + thưởng theo tag hợp hero (tối đa +10) + chỉ số chính (Plunge / Splash)
function sharedFor(base, a, prof) {
    let b = 0;
    for (const t of a.tags || []) b = Math.max(b, (prof.bonus || {})[t] || 0);
    let why = base.why;
    const d = norm(a.description);
    if (prof.attr && a.category === 'encounter' && /strength|agility|intelligence/.test(d)) {
        if (new RegExp('\\+\\d+\\s*' + prof.attr).test(d)) { b += 12; why += ' · đúng chỉ số chính'; }
        if (new RegExp('-\\d+\\s*' + prof.attr).test(d)) { b -= 12; why += ' · trừ chỉ số chính'; }
    }
    return { s: base.s.map(x => clamp(x + Math.min(b, 20))), why };
}

// ---------- souvenir ----------
function souvenirScore(x, key, prof, roles, heroName) {
    const exclusive = x.onlyHero === key;
    const main = (x.mainHeroes || []).includes(key);
    let s = exclusive ? [82, 85, 85] : main ? [62, 64, 64] : [48, 50, 50];
    const why = [exclusive ? 'Souvenir riêng của ' + heroName : main ? 'Souvenir nhóm chính' : 'Souvenir nhóm phụ'];
    const text = norm((x.summary || '') + ' ' + (x.description || ''));
    const hit = roles.skillNames.filter(n => n && text.includes(n));
    if (hit.length) {
        const best = hit.map(n => roles.role(n)).sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b))[0];
        const v = { top: 10, ult: 7, second: 6, third: 3, other: 2 }[best] || 2;
        s = s.map(y => y + v);
        why.push('tăng ' + ROLE_VI[best]);
    }
    const tags = x.tags || [];
    let fit = 0;
    for (const t of tags) fit = Math.max(fit, Math.min(6, (prof.bonus || {})[t] || 0));
    if (fit) { s = s.map(y => y + fit); why.push('hợp lối ' + tags.filter(t => (prof.bonus || {})[t]).map(t => TAG_VI[t] || t).join('/')); }
    if (tags.includes('Summon') && !exclusive && !(prof.bonus || {}).Summon) { s = s.map(y => y - 8); why.push('hero không có triệu hồi'); }
    if (tags.includes('Survival')) s = [s[0] + 4, s[1], s[2]];
    if (tags.includes('Scaling') || tags.includes('Economy')) s = [s[0] + 6, s[1], s[2] - 10];
    return { s: s.map(clamp), why: why.join(' · ') };
}

// ---------- dựng picks.json ----------
function build({ heroes, augItems, souvItems, order, combat, guides, event }) {
    const buff = buffOf(combat);
    const shared = {};
    for (const a of augItems) {
        if (!a || a.heroId || a.category === 'hero_skill') continue;
        const b = sharedScore(a);
        shared[a.id] = { name: a.name, cat: a.category, tags: a.tags || [], s: b.s, why: b.why };
    }
    const out = {};
    for (const h of heroes) {
        const key = h.id;
        if (!key) continue;
        const o = (order.heroes || {})[key] || {};
        const roles = rolesOf(o, h);
        const prof = heroProfile(h, guides[key]);
        const options = {};
        for (const a of augItems.filter(x => x && x.heroId === key && x.category === 'hero_skill')) {
            const role = roles.role(a.abilityName);
            const eff = effectOf(a);
            const ri = ROLES.indexOf(role);
            const id = roles.idOf(a.abilityName);
            const bf = buff[id] || 0;
            const s = STAGES.map(st => W[st][eff][ri] + (bf >= 1.15 ? 6 : 0) - (a.rarityTier === 'common' ? 6 : 0));
            const why = a.abilityName + ' (' + ROLE_VI[role] + '): ' + EFFECT_VI[eff] + (bf >= 1.15 ? ' · event đã buff skill này' : '');
            options[a.id] = { name: a.name, kind: 'skill', s: s.map(clamp), why };
        }
        for (const x of souvItems) {
            if (!(x.onlyHero === key || (x.mainHeroes || []).includes(key) || (x.flexHeroes || []).includes(key))) continue;
            const r = souvenirScore(x, key, prof, roles, h.name || key);
            options[x.id] = { name: x.name, kind: 'souvenir', s: r.s, why: r.why };
        }
        // augment chung: chỉ ghi khi điểm KHÁC bản chung (thưởng theo hero) để file gọn
        const sharedAdj = {};
        for (const a of augItems) {
            if (!a || a.heroId || a.category === 'hero_skill' || !shared[a.id]) continue;
            const r = sharedFor(shared[a.id], a, prof);
            if (r.s.join() !== shared[a.id].s.join() || r.why !== shared[a.id].why) sharedAdj[a.id] = { s: r.s, why: r.why };
        }
        out[key] = { name: h.name || key, verify: true, options, shared: sharedAdj };
    }
    return {
        schema: 1, event, verify: true, stages: STAGES,
        _note: 'TỰ SINH bởi tools/events/midway-guide.js (tools/events/picks.js) — sửa tay ở picks-overrides.json (app ghép lên trên khi chạy, không cần chạy lại tool). '
            + 's = [đầu, giữa, cuối] điểm 0–100. Augment skill riêng: bảng W[giai đoạn][hiệu ứng][vai trò] trong picks.js (vai trò theo skill-order.json: skill ưu tiên 1/2/3, chiêu cuối, khác; hiệu ứng theo tên: thêm cấp, sát thương, hồi chiêu, tầm/diện, Augment Amplifier, khác) +6 nếu event buff skill (hero-combat: giá trị event / giá trị thường ≥ 1.15) −6 nếu độ hiếm common. '
            + 'Augment chung (tarot / encounter / eldritch / item_support / socket_tool): luật từ khoá trên mô tả (vàng/XP mạnh đầu trận, mỗi mặt trừ −6, eldritch / chết = tránh) + thưởng theo tag hợp hero (tối đa +20, đúng/trừ chỉ số chính ±12) — heroes.<hero>.shared chỉ ghi chỗ khác bản chung. '
            + 'Souvenir: riêng 82–85 / nhóm chính 62–64 / nhóm phụ 48–50, + nhắc tới skill của hero (chính +10, chiêu cuối +7, phụ +6, thứ 3 +3), + tag hợp lối chơi (≤ +6), triệu hồi mà hero không có −8, sống dai +4 đầu trận, mạnh dần / kinh tế +6 đầu −10 cuối. verify: cần kiểm khi chơi.',
        generatedAt: new Date().toISOString(),
        shared, heroes: out,
    };
}

// ---------- xếp hạng 3 (hoặc n) lựa chọn (core event-picks 'rank') ----------
function rankChoice(picks, overrides, hero, ids, stage) {
    const si = Math.max(0, STAGES.indexOf(stage));
    const H = ((picks || {}).heroes || {})[hero] || {};
    const OH = (((overrides || {}).heroes || {})[hero]) || {};
    const OS = ((overrides || {}).shared) || {};
    const S = (picks || {}).shared || {};
    const byName = n => { const k = norm(n); for (const [id, v] of Object.entries(H.options || {})) if (norm(v.name) === k) return id; for (const [id, v] of Object.entries(S)) if (norm(v.name) === k) return id; return null; };
    const rows = (ids || []).map(raw => {
        const id = (H.options || {})[raw] || S[raw] ? raw : byName(raw) || raw;
        const base = (H.options || {})[id] || (S[id] && Object.assign({}, S[id], (H.shared || {})[id] || {}));
        const o = OH[id] || OS[id] || {};
        if (!base && !o.s) return { id: raw, name: raw, score: null, why: 'Chưa có dữ liệu cho lựa chọn này', kind: 'unknown' };
        const s = Array.isArray(o.s) ? o.s : base.s;
        return { id, name: o.name || (base && base.name) || id, score: Number(s[si]) || 0, why: o.why || (base && base.why) || '', kind: (base && (base.kind || 'shared')) || 'override' };
    });
    rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    rows.forEach(r => { r.best = false; });
    if (rows.length && rows[0].score != null) rows[0].best = true;
    return rows;
}

const api = { STAGES, W, build, rankChoice, effectOf, buffOf, sharedScore };

if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods.picks = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
