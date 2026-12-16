// CORE "guide-capture": bắt đồ / kỹ năng / ngọc theo giai đoạn trong trận để tạo guide "chỉ cần bấm Lưu" lúc hết trận
// (trước đây src-tauri/src/guide_capture.rs).
// MỞ HẾT: ngưỡng / danh sách đọc từ knowledge/guide-capture.json (host.data: bản đồng bộ trước, bản đi kèm sau).
// Trong trận (recorder gọi step): so sánh TÚI ĐỒ (slot + stash + teleport) giữa 2 gói GSI theo kiểu đa tập (đếm số lượng),
// nên chuyển ô / backpack / stash KHÔNG bị tính là mua lại.
//   - món mới xuất hiện + thành phần công thức biến mất cùng lúc  -> "combine"
//   - món mới xuất hiện, không khớp công thức                       -> "buy"
//   - món biến mất, không phải tiêu hao                             -> chờ transitSecs (đồ đang trên courier sẽ quay lại);
//     quá hạn mà không quay lại -> "sell"
//   - ô neutral đổi món -> "neutral" (kèm tier); có Shard / Aghanim -> "shard" / "scepter"
// Hết trận (draft): dựng khối guide theo giai đoạn, gộp thành phần đã ghép vào món lớn, đồ tiêu hao gom ở khối đầu,
// ghi chú nhanh vào đúng khối, thứ tự nâng kỹ năng.
// Điểm vào:
//   cfg                               -> cấu hình đã chuẩn hoá {phases, consumables, ..., disconnectSecs}
//   step {cap, s, t}                  -> cap mới   (s: gói GSI rút gọn {items, hero:{aghanims_shard, aghanims_scepter}})
//   finish {cap}                      -> cap
//   addNote {cap, text, t}            -> {cap, n|null, clock, phase:{id, titleVi, titleEn}}
//   phase {t}                         -> {id, until, guidePhase, titleVi, titleEn}
//   clock {t}                         -> "m:ss"
//   draft {rec, lang, items:{key:{isItem, name}}} -> {sections, match, hasItems}
//   reload                            -> đọc lại dữ liệu game / cấu hình (dữ liệu vừa đồng bộ)
// Thứ tự duyệt object (items.json, ItemRequirements, ...) theo tên khoá đã sắp xếp — giống bản Rust cũ.
(function (G) {
'use strict';

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const sortedKeys = o => (isObj(o) ? Object.keys(o).sort() : []);
const trimStart = (s, p) => { s = String(s); while (p && s.startsWith(p)) s = s.slice(p.length); return s; };
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const strs = v => new Set((Array.isArray(v) ? v : []).filter(s => typeof s === 'string').map(s => trimStart(s, 'item_')));
function strip(s) {
    let x = String(s).trim();
    while (x.endsWith('*')) x = x.slice(0, -1);
    return trimStart(x, 'item_');
}
const num = (v, k, d) => (isObj(v) && typeof v[k] === 'number' ? v[k] : d);

function cfgFrom(v) {
    v = isObj(v) ? v : {};
    let phases = (Array.isArray(v.phases) ? v.phases : []).map(p => {
        if (!isObj(p) || typeof p.id !== 'string') return null;
        const id = p.id;
        let gp = typeof p.guidePhase === 'string' ? p.guidePhase : 'mid';
        if (!['early', 'mid', 'late'].includes(gp)) gp = 'mid';
        const t = p.title;
        const tv = isObj(t) && typeof t.vi === 'string' ? t.vi : id;
        const te = isObj(t) && typeof t.en === 'string' ? t.en : tv;
        return { id, until: typeof p.until === 'number' ? p.until : null, guidePhase: gp, titleVi: tv, titleEn: te };
    }).filter(Boolean);
    if (!phases.length) {
        const mk = (id, until, gp, vi, en) => ({ id, until, guidePhase: gp, titleVi: vi, titleEn: en });
        phases = [mk('start', 60, 'early', 'Khởi đầu', 'Starting items'), mk('lane', 600, 'early', 'Đi lane', 'Laning'),
            mk('mid', 1800, 'mid', 'Giữa trận', 'Mid game'), mk('late', null, 'late', 'Cuối trận', 'Late game')];
    }
    return {
        phases,
        consumables: strs(v.consumables),
        ignore: strs(v.ignore),
        alwaysShow: strs(v.alwaysShow),
        collapse: typeof v.collapseComponents === 'boolean' ? v.collapseComponents : true,
        collapseWithin: clamp(num(v, 'collapseWithinSecs', 300), 0, 3600),
        keepComponents: strs(v.keepComponents),
        maxPerPhase: Math.trunc(clamp(num(v, 'maxItemsPerPhase', 10), 1, 40)),
        transitSecs: clamp(num(v, 'transitSecs', 150), 10, 900),
        noteMax: Math.trunc(clamp(num(v, 'noteMaxLen', 200), 20, 1000)),
        notesMax: Math.trunc(clamp(num(v, 'notesMax', 30), 1, 200)),
        lateJoinSecs: clamp(num(v, 'lateJoinSecs', 90), 0, 3600),
        disconnectSecs: clamp(num(v, 'disconnectSecs', 180), 60, 3600),
        undoSecs: clamp(num(v, 'undoSecs', 10), 0, 120),
    };
}
const phaseOf = (cfg, t) => cfg.phases.find(p => p.until === null || t <= p.until) || cfg.phases[cfg.phases.length - 1];

/** dữ liệu game: công thức (mọi phương án) + tier ngọc/artifact */
function gameDataFrom(items, neutral) {
    const recipes = new Map();
    for (const k of sortedKeys(items)) {
        if (!k.startsWith('item_recipe_')) continue;
        const v = items[k];
        if (!isObj(v) || typeof v.ItemResult !== 'string') continue;
        const scroll = strip(k);
        const c = v.ItemCost;
        const cost = c === undefined || c === null ? (c === null ? 'null' : '') : (typeof c === 'string' ? c : JSON.stringify(c));
        const needsScroll = cost !== '' && cost !== '0';
        if (!isObj(v.ItemRequirements)) continue;
        const alts = [];
        for (const rk of sortedKeys(v.ItemRequirements)) {
            const r = v.ItemRequirements[rk];
            if (typeof r !== 'string') continue;
            const parts = r.split(';').map(strip).filter(x => x);
            if (needsScroll) parts.push(scroll);
            if (parts.length) alts.push(parts);
        }
        const res = strip(v.ItemResult);
        if (!recipes.has(res)) recipes.set(res, []);
        recipes.get(res).push(...alts);
    }
    const neutralTier = new Map();
    for (const t of Array.isArray(neutral && neutral.tiers) ? neutral.tiers : []) {
        const tier = Number.isInteger(t && t.tier) ? t.tier : 0;
        for (const a of Array.isArray(t && t.artifacts) ? t.artifacts : []) if (typeof a === 'string') neutralTier.set(strip(a), tier);
        if (isObj(t && t.enchantments)) {
            for (const pk of sortedKeys(t.enchantments)) {
                for (const e of Array.isArray(t.enchantments[pk]) ? t.enchantments[pk] : []) {
                    if (e && typeof e.key === 'string' && !neutralTier.has(strip(e.key))) neutralTier.set(strip(e.key), tier);
                }
            }
        }
    }
    return { recipes, neutralTier };
}

function bagOf(s) {
    const bag = new Map();
    const neutral = [];
    const items = isObj(s && s.items) ? s.items : {};
    for (const slot of sortedKeys(items)) {
        const it = items[slot];
        const name = it && typeof it.name === 'string' ? it.name : null;
        if (!name || name === 'empty') continue;
        const n = strip(name);
        if (slot.startsWith('neutral')) neutral.push(n);
        else if (slot.startsWith('slot') || slot.startsWith('stash') || slot.startsWith('teleport')) bag.set(n, (bag.get(n) || 0) + 1);
    }
    neutral.sort();
    return [bag, neutral];
}
const ev = (t, kind, item) => ({ t, kind, item });
function takeOne(pool, name) {
    const i = pool.findIndex(([n]) => n === name);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
}
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** 1 bước: gói GSI mới s ở thời điểm t (giây đồng hồ trận). Trả cap mới */
function step(capIn, s, t, gd, cfg) {
    const cap = isObj(capIn) ? capIn : {};
    const [bag, neutral] = bagOf(s);
    const hero = isObj(s && s.hero) ? s.hero : {};
    const shard = hero.aghanims_shard === true;
    const scepter = hero.aghanims_scepter === true;
    const first = !('prev' in cap);
    const prev = isObj(cap.prev) ? cap.prev : {};
    const prevBag = new Map(isObj(prev.bag) ? Object.keys(prev.bag).map(k => [k, Number.isInteger(prev.bag[k]) ? prev.bag[k] : 0]) : []);
    const prevNeutral = (Array.isArray(prev.neutral) ? prev.neutral : []).filter(x => typeof x === 'string');
    const prevShard = prev.shard === true;
    const prevScepter = prev.scepter === true;
    let pending = (Array.isArray(cap.pending) ? cap.pending : [])
        .filter(x => isObj(x) && typeof x.item === 'string' && typeof x.t === 'number').map(x => [x.item, x.t]);
    const events = [];

    // vào trận giữa chừng (mở app muộn): đồ đang có -> "had"
    const lateJoin = first && t > cfg.lateJoinSecs;

    // đa tập: xuất hiện / biến mất
    let appeared = [];
    const gone = [];
    const keys = [...new Set([...bag.keys(), ...prevBag.keys()])].sort(cmpStr);
    for (const k of keys) {
        const a = bag.get(k) || 0;
        const b = prevBag.get(k) || 0;
        for (let i = b; i < a; i++) appeared.push(k);
        for (let i = a; i < b; i++) gone.push([k, t]);
    }
    // đồ quay lại từ courier (trong hạn transit) -> không tính
    appeared = appeared.filter(n => {
        const i = pending.findIndex(([p, pt]) => p === n && t - pt <= cfg.transitSecs);
        if (i >= 0) { pending.splice(i, 1); return false; }
        return true;
    });
    // ghép đồ: món có nhiều thành phần xét trước (sắp xếp ổn định)
    const maxLen = n => (gd.recipes.has(n) ? gd.recipes.get(n).reduce((m, x) => Math.max(m, x.length), 0) : 0);
    appeared = appeared.map((n, i) => [n, i]).sort((a, b) => (maxLen(b[0]) - maxLen(a[0])) || (a[1] - b[1])).map(x => x[0]);
    for (const n of appeared) {
        if (lateJoin) { events.push(ev(t, 'had', n)); continue; }
        let used = [];
        const alts = gd.recipes.get(n);
        if (alts) {
            // chọn phương án khớp nhiều thành phần nhất (thành phần biến mất trong lượt này hoặc đang chờ)
            let best = null;
            for (const alt of alts) {
                const g = gone.slice(), p = pending.slice(), hit = [];
                for (const part of alt) if (takeOne(g, part) || takeOne(p, part)) hit.push(part);
                if (hit.length && (!best || hit.length > best.length)) best = hit;
            }
            if (best) {
                for (const part of best) if (!takeOne(gone, part)) takeOne(pending, part);
                used = best;
            }
        }
        if (!used.length) events.push(ev(t, 'buy', n));
        else { const e = ev(t, 'combine', n); e.from = used; events.push(e); }
    }
    // món biến mất còn lại
    for (const [n, gt] of gone) {
        if (n.startsWith('recipe_') || cfg.consumables.has(n)) continue; // cuộn công thức / tiêu hao dùng hết
        if ((n === 'ultimate_scepter' && scepter) || (n === 'aghanims_shard' && shard)) {
            if (n === 'ultimate_scepter') events.push(ev(t, 'consume', n)); // Aghanim's Blessing
            continue;
        }
        pending.push([n, gt]);
    }
    // quá hạn transit -> bán / cho / vứt
    const keep = [];
    for (const [n, pt] of pending) {
        if (t - pt > cfg.transitSecs) events.push(ev(pt, 'sell', n));
        else keep.push([n, pt]);
    }
    pending = keep;
    // ô neutral
    const same = neutral.length === prevNeutral.length && neutral.every((x, i) => x === prevNeutral[i]);
    if (!same && !lateJoin) {
        for (const n of neutral) {
            if (prevNeutral.includes(n)) continue;
            const e = ev(t, 'neutral', n);
            if (gd.neutralTier.has(n)) e.tier = gd.neutralTier.get(n);
            events.push(e);
        }
    }
    // Shard / Aghanim (kể cả mua xong dùng ngay, rơi từ Roshan)
    if (shard && !prevShard && !first) events.push(ev(t, 'shard', 'aghanims_shard'));
    if (scepter && !prevScepter && !first && !bag.has('ultimate_scepter')) events.push(ev(t, 'scepter', 'ultimate_scepter'));

    if (!Array.isArray(cap.events)) cap.events = [];
    cap.events.push(...events);
    const bo = {};
    for (const k of [...bag.keys()].sort(cmpStr)) bo[k] = bag.get(k);
    cap.prev = { bag: bo, neutral, shard, scepter };
    cap.pending = pending.map(([n, pt]) => ({ item: n, t: pt }));
    return cap;
}

/** hết trận: đồ đang chờ transit vẫn là của người chơi (trên courier) -> bỏ trạng thái */
function finish(cap) {
    if (isObj(cap)) { delete cap.pending; delete cap.prev; }
    return cap;
}

// ký tự điều khiển (Unicode Cc) bị bỏ, trừ dấu cách
const isControl = c => { const x = c.codePointAt(0); return x <= 0x1f || (x >= 0x7f && x <= 0x9f); };
/** ghi chú nhanh trong trận -> [cap, số ghi chú | null] */
function addNote(capIn, text, t, cfg) {
    let cap = capIn;
    const txt = [...String(text || '').trim()].filter(c => !isControl(c) || c === ' ').slice(0, cfg.noteMax).join('');
    if (!txt) return [cap, null];
    if (!isObj(cap)) cap = {};
    if (!('notes' in cap)) cap.notes = [];
    if (!Array.isArray(cap.notes)) return [cap, null];
    if (cap.notes.length >= cfg.notesMax) return [cap, null];
    cap.notes.push({ t, text: txt });
    return [cap, cap.notes.length];
}

function fmtClock(t) {
    const neg = t < 0;
    const s = Math.round(Math.abs(t));
    return `${neg ? '-' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const round1 = x => Math.round(x * 10) / 10;

/** bản nháp guide từ 1 trận đã ghi. isItem / nameOf: hàm (key) */
function draft(rec, cfg, lang, isItem, nameOf) {
    rec = isObj(rec) ? rec : {};
    const cap = isObj(rec.capture) ? rec.capture : {};
    let events = Array.isArray(cap.events) ? cap.events.slice() : [];
    // bản ghi cũ (chưa có capture): dùng danh sách item {item,t} của recorder như "buy"
    if (!events.length) {
        for (const it of Array.isArray(rec.items) ? rec.items : []) {
            if (it && typeof it.item === 'string' && typeof it.t === 'number') events.push(ev(it.t, 'buy', it.item));
        }
    }
    const tOf = e => (e && typeof e.t === 'number' ? e.t : 0);
    events = events.map((e, i) => [e, i]).sort((a, b) => (tOf(a[0]) - tOf(b[0])) || (a[1] - b[1])).map(x => x[0]);

    const ens = [];
    const vi = lang !== 'en';
    for (const e of events) {
        const kind = e && typeof e.kind === 'string' ? e.kind : '';
        const item = e && typeof e.item === 'string' ? e.item : '';
        const t = tOf(e);
        if (['buy', 'combine', 'had', 'shard', 'scepter'].includes(kind)) {
            if (kind === 'combine' && cfg.collapse) {
                // thành phần mua để ghép ngay -> gộp vào món lớn; món đã cầm lâu (Blink 13' rồi mới nâng) hoặc
                // có trong keepComponents -> giữ, ghi "-> nâng thành ..."
                for (const part of (Array.isArray(e.from) ? e.from : []).filter(x => typeof x === 'string')) {
                    let p = null;
                    for (let i = ens.length - 1; i >= 0; i--) { const x = ens[i]; if (x.item === part && !x.dropped && !x.upgraded) { p = x; break; } }
                    if (!p) continue;
                    if (t - p.t <= cfg.collapseWithin && !cfg.keepComponents.has(part)) p.dropped = true;
                    else {
                        p.upgraded = true;
                        const add = vi ? `→ nâng thành ${nameOf(item)} ~${fmtClock(t)}` : `→ upgraded to ${nameOf(item)} ~${fmtClock(t)}`;
                        p.note = p.note ? `${p.note}; ${add}` : add;
                    }
                }
            }
            if (item.startsWith('recipe_') || cfg.ignore.has(item)) continue;
            // Shard / Aghanim đã có dòng "buy" trong cùng ~5s -> không lặp
            if ((kind === 'shard' || kind === 'scepter') && ens.some(x => x.item === item && Math.abs(x.t - t) < 5)) continue;
            const note = kind === 'had' ? (vi ? 'đã có khi app bắt đầu ghi' : 'already owned when capture started') : '';
            const consumable = cfg.consumables.has(item) && !cfg.alwaysShow.has(item);
            ens.push({ t, item, note, dropped: false, upgraded: false, consumable });
        } else if (kind === 'sell') {
            let p = null;
            for (let i = ens.length - 1; i >= 0; i--) { const x = ens[i]; if (x.item === item && !x.dropped && !x.upgraded) { p = x; break; } }
            if (p) {
                // mua nhầm rồi bán / hoàn tác ngay -> bỏ hẳn
                if (t - p.t <= cfg.undoSecs) { p.dropped = true; continue; }
                const add = vi ? `bán/bỏ ~${fmtClock(t)}` : `sold/dropped ~${fmtClock(t)}`;
                p.note = p.note ? `${p.note}; ${add}` : add;
            }
        } else if (kind === 'neutral') {
            const tier = Number.isInteger(e.tier) ? e.tier : null;
            const note = vi ? (tier !== null ? `đồ rừng tier ${tier}` : 'đồ rừng') : (tier !== null ? `neutral tier ${tier}` : 'neutral');
            ens.push({ t, item, note, dropped: false, upgraded: false, consumable: false });
        }
    }

    // gom theo giai đoạn
    const startId = cfg.phases.length ? cfg.phases[0].id : '';
    let sections = [];
    const notes = Array.isArray(cap.notes) ? cap.notes : [];
    for (const ph of cfg.phases) {
        const inPh = t => phaseOf(cfg, t).id === ph.id;
        const items = [];
        const notItem = [];
        if (ph.id === startId) {
            // tiêu hao: gom 1 dòng mỗi món (xN), đặt trước
            const counts = [];
            for (const e of ens.filter(x => x.consumable && !x.dropped && inPh(x.t))) {
                const c = counts.find(c => c[0] === e.item);
                if (c) c[1]++; else counts.push([e.item, 1]);
            }
            for (const [it, n] of counts) if (isItem(it)) items.push({ item: it, min: 0, phase: ph.guidePhase, note: n > 1 ? `x${n}` : '' });
        }
        // món giống nhau mua cùng lúc (vd 2 Iron Branch khởi đầu) -> 1 dòng "x2"
        const rows = [];
        for (const e of ens.filter(x => !x.consumable && !x.dropped && inPh(x.t))) {
            if (!isItem(e.item)) { notItem.push(`${fmtClock(e.t)} ${e.item}`); continue; }
            const r = rows.find(r => r[0] === e.item && r[2] === e.note && Math.abs(r[1] - e.t) < 30);
            if (r) { r[3]++; continue; }
            rows.push([e.item, e.t, e.note, 1]);
        }
        for (const [item, t, note0, n] of rows) {
            if (items.length >= cfg.maxPerPhase) break;
            const note = n === 1 ? note0 : (note0 ? `x${n}; ${note0}` : `x${n}`);
            items.push({ item, min: round1(Math.max(t / 60, 0)), phase: ph.guidePhase, note });
        }
        const nlines = notes.filter(n => n && typeof n.t === 'number' && inPh(n.t))
            .map(n => `${fmtClock(n.t)} — ${typeof n.text === 'string' ? n.text : ''}`);
        if (notItem.length) nlines.push(`${vi ? 'Khác' : 'Other'}: ${notItem.join(', ')}`);
        sections.push({
            title: vi ? ph.titleVi : ph.titleEn, phase: ph.guidePhase, items, skills: [], skillNote: '', combos: [],
            farm: '', rat: '', notes: nlines.join('\n'), options: [],
        });
    }

    // thứ tự nâng kỹ năng (từng cấp) -> khối đầu tiên
    let skills = [];
    if (Array.isArray(rec.skills)) {
        const s = rec.skills.map((x, i) => (isObj(x) && typeof x.ability === 'string'
            ? [typeof x.t === 'number' ? x.t : 0, Number.isInteger(x.heroLevel) ? x.heroLevel : 0, x.ability, i] : null)).filter(Boolean);
        s.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]) || (a[3] - b[3]));
        skills = s.slice(0, 30).map(x => x[2]);
    }
    const skillNote = [];
    for (const e of events) {
        const kind = e && typeof e.kind === 'string' ? e.kind : '';
        const t = tOf(e);
        let line = null;
        if (kind === 'shard' && !isItem('aghanims_shard')) line = `Shard ${fmtClock(t)}`;
        else if (kind === 'scepter' && !isItem('ultimate_scepter')) line = `Aghanim ${fmtClock(t)}`;
        else if (kind === 'consume') line = `Aghanim's Blessing ${fmtClock(t)}`;
        if (line !== null && skillNote[skillNote.length - 1] !== line) skillNote.push(line); // dedup liền kề
    }
    if (sections.length) { sections[0].skills = skills.slice(); sections[0].skillNote = skillNote.join(' · '); }
    // bỏ khối rỗng (giữ ít nhất 1)
    const empty = s => !s.items.length && !s.skills.length && !s.notes && !s.skillNote;
    const keep = sections.filter(s => !empty(s));
    sections = keep.length ? keep : sections.slice(0, 1);

    const st = isObj(rec.stats) ? rec.stats : {};
    const g = k => (Number.isInteger(st[k]) ? st[k] : 0);
    const dur = typeof st.duration === 'number' ? st.duration : 0;
    const v = x => (x === undefined ? null : x);
    return {
        sections,
        match: {
            matchId: v(rec.matchId), result: v(rec.result), date: v(rec.startedAt),
            duration: Math.sign(dur) * Math.round(Math.abs(dur)),
            kda: `${g('kills')}/${g('deaths')}/${g('assists')}`, gpm: g('gpm'), lastHits: g('lastHits'),
        },
        hasItems: events.length > 0,
    };
}

function create() {
    let host = null;
    let cfg = null, gd = null, gdDir = null;
    const getCfg = () => (cfg || (cfg = cfgFrom(host.data('knowledge/guide-capture.json'))));
    function getGd() {
        const cur = host.data('game/current.json');
        const dir = cur && (typeof cur.dir === 'string' || typeof cur.dir === 'number') ? String(cur.dir) : '';
        if (!gd || gdDir !== dir) {
            gdDir = dir;
            gd = dir ? gameDataFrom(host.data('game/' + dir + '/items.json'), host.data('game/' + dir + '/neutral.json')) : gameDataFrom(null, null);
        }
        return gd;
    }
    const phaseOut = p => ({ id: p.id, until: p.until, guidePhase: p.guidePhase, titleVi: p.titleVi, titleEn: p.titleEn });
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            const t = typeof a.t === 'number' ? a.t : 0;
            switch (method) {
                case 'cfg': {
                    const c = getCfg();
                    return { phases: c.phases.map(phaseOut), disconnectSecs: c.disconnectSecs, transitSecs: c.transitSecs, noteMax: c.noteMax, notesMax: c.notesMax };
                }
                case 'reload': cfg = null; gd = null; gdDir = null; return true;
                case 'step': return step(a.cap, a.s, t, getGd(), getCfg());
                case 'finish': return finish(a.cap);
                case 'addNote': {
                    const c = getCfg();
                    const [cap, n] = addNote(a.cap, a.text, t, c);
                    return { cap, n, clock: fmtClock(t), phase: phaseOut(phaseOf(c, t)) };
                }
                case 'phase': return phaseOut(phaseOf(getCfg(), t));
                case 'clock': return fmtClock(t);
                case 'draft': {
                    const items = isObj(a.items) ? a.items : {};
                    const isItem = k => !!(items[k] && items[k].isItem);
                    const nameOf = k => (items[k] && typeof items[k].name === 'string' ? items[k].name : k);
                    return draft(a.rec, getCfg(), typeof a.lang === 'string' ? a.lang : 'vi', isItem, nameOf);
                }
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create, cfgFrom, phaseOf, gameDataFrom, step, finish, addNote, fmtClock, draft };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
