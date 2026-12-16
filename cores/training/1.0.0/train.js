// CORE "training" — phần LOGIC luyện hero (trước đây Rust: irp.rs, curriculum.rs, DrillTracker / drill_payload / quiz trong
// training.rs, phần ghi combo của combo_rec.rs). Host chỉ đọc GSI, đọc / ghi file tiến độ, mở cửa sổ, gửi bảng chữ / thông báo.
// Mọi ngưỡng là DỮ LIỆU: knowledge/rules/training.json (đọc qua host.data, có mặc định giống bản Rust).
// File này là MODULE (hàm thuần + lớp có trạng thái); điểm vào là main.js.
(function (G) {
'use strict';

// ---------- trợ giúp giống coachcalc.rs ----------
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = v => (Array.isArray(v) ? v : []);
const sOf = (v, k) => (isObj(v) && typeof v[k] === 'string' ? v[k] : '');
// js_str: chuỗi giữ nguyên, số -> dạng JS, null -> "null", thiếu -> "null" (như Rust: Value::Null)
function jsStr(v) {
    if (v === undefined || v === null) return 'null';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return v.map(x => (x === null || x === undefined ? '' : jsStr(x))).join(',');
    return '[object Object]';
}
// jstr của irp.rs: null / thiếu -> ""
const jstr = v => (v === undefined || v === null ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
function jsNum(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') { const t = v.trim(); return t === '' ? 0 : (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? Number(t) : NaN); }
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v === null) return 0;
    return NaN;
}
const truthy = v => !(v === undefined || v === null || v === false || v === 0 || v === '' || (typeof v === 'number' && isNaN(v)));
const num = v => { const x = jsNum(v === undefined ? null : v); return isNaN(x) ? 0 : x; };
const fnum = v => (typeof v === 'number' && isFinite(v) ? v : null);
const fix = (x, d) => (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d);
const round1 = x => Math.round(x * 10) / 10;
const cap = w => (w ? w[0].toUpperCase() + w.slice(1) : '');
const prettyItem = k => k.split('_').filter(w => w).map(cap).join(' ');

// ---------- luật (knowledge/rules/training.json) ----------
const ITEM_ALIAS_DEFAULT = [['item_overwhelming_blink', 'item_blink'], ['item_swift_blink', 'item_blink'], ['item_arcane_blink', 'item_blink'], ['item_travel_boots_2', 'item_travel_boots']];
const IGNORE_DEFAULT = ['item_tpscroll', 'item_travel_boots', 'item_travel_boots_2', 'item_flask', 'item_tango', 'item_tango_single', 'item_clarity',
    'item_faerie_fire', 'item_enchanted_mango', 'item_ward_observer', 'item_ward_sentry', 'item_ward_dispenser',
    'item_smoke_of_deceit', 'item_dust', 'item_bottle', 'item_blood_grenade'];
const STAGES_DEFAULT = ['early', 'core', 'mid', 'late', 'luxury'];
const STAGE_GOLD_DEFAULT = [[0, 'early'], [2000, 'core'], [6000, 'mid'], [12000, 'late'], [20000, 'luxury']];

// Rules: bảng luật hiện tại (main.js nạp lại theo nhịp); hàm đọc giống crate::rules
let R = {};
function setRules(r) { R = isObj(r) ? r : {}; }
const rf = (k, d) => (typeof R[k] === 'number' && isFinite(R[k]) ? R[k] : d);
const ri = (k, d) => (typeof R[k] === 'number' && isFinite(R[k]) ? Math.trunc(R[k]) : d);
function rstrings(k, d) {
    if (!Array.isArray(R[k])) return d.slice();
    const out = R[k].filter(x => typeof x === 'string');
    return out.length === 0 && R[k].length ? d.slice() : out;
}
function rpairs(k, d) {
    const a = Array.isArray(R[k]) ? R[k].filter(p => Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string').map(p => [p[0], p[1]]) : [];
    return a.length ? a : d.map(p => p.slice());
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Đồ "tương đương" khi so bước combo (Overwhelming / Swift / Arcane Blink = Blink…)
function canon(id) {
    const p = rpairs('itemAlias', ITEM_ALIAS_DEFAULT).find(([k]) => k === id);
    return p ? p[1] : id;
}
const stageOrder = () => rstrings('comboStages', STAGES_DEFAULT);

// =====================================================================================
// IRP: chấm thứ tự combo (irp.rs Practice)
// =====================================================================================
function practice(id, seq, limit) {
    return { id, seq, idx: 0, t0: 0, status: 'idle', last: null, limit, miss: null };
}
const practiceDefault = () => ({ id: '', seq: [], idx: 0, t0: 0, status: '', last: null, limit: 0, miss: null });
function pBegin(p, t) { p.miss = null; p.idx = 1; p.t0 = t; p.status = 'running'; }
// Quá hạn khi đang bấm dở: "quá chậm", về đầu
function pTick(p, t) {
    if (p.status === 'running' && t - p.t0 > p.limit) { p.status = 'slow'; p.idx = 0; return { k: 'slow' }; }
    return null;
}
// 1 lần dùng skill / đồ (id đã qua canon) lúc t (giây) -> null | {k:'step'|'done'|'wrong'|'slow', secs?}
function pFeed(p, cast, t) {
    if (p.seq.length < 2 || !p.seq.includes(cast)) return null; // không thuộc combo: bỏ qua
    const ev = pTick(p, t);
    if (ev) {
        if (cast === p.seq[0]) { pBegin(p, t); return { k: 'step' }; }
        return ev;
    }
    if (p.status !== 'running') {
        if (cast === p.seq[0]) { pBegin(p, t); return { k: 'step' }; }
        return null;
    }
    if (cast === p.seq[p.idx]) {
        p.idx += 1;
        if (p.idx >= p.seq.length) {
            const secs = Math.max(0, t - p.t0);
            p.status = 'done'; p.last = secs; p.idx = 0;
            return { k: 'done', secs };
        }
        return { k: 'step' };
    }
    const want = p.idx;
    if (cast === p.seq[0]) { pBegin(p, t); p.miss = want; return { k: 'wrong' }; }
    p.miss = want; p.status = 'wrong'; p.idx = 0;
    return { k: 'wrong' };
}

// Đồ cần cho combo: "needs" + các bước là đồ — tên không tiền tố, đã qua canon
function needsOf(c) {
    const out = [];
    const add = s => {
        let k = canon('item_' + s.replace(/^(item:)+/, '').replace(/^(item_)+/, ''));
        k = k.replace(/^(item_)+/, '');
        if (k && !out.includes(k)) out.push(k);
    };
    for (const n of arr(c && c.needs)) if (typeof n === 'string') add(n);
    for (const st of arr(c && c.steps)) if (typeof st === 'string' && st.startsWith('item_')) add(st.slice(5));
    return out;
}

// Danh sách combo cho IRP. inv = Set đồ đang có; cost(item) = giá; demo = Hero Demo (hiện tất cả theo giai đoạn)
function comboView(combos, inv, gold, cost, demo, best) {
    const order = stageOrder();
    const rank = st => { const i = order.indexOf(st); return i < 0 ? order.length : i; };
    const rows = [];
    arr(combos).forEach((c, i) => {
        const steps = arr(c && c.steps).map(jstr).filter(s => s);
        if (steps.length < 2 || (c && c.inactive === true)) return;
        const needs = needsOf(c);
        const missing = needs.filter(n => !inv.has(n));
        const missingCost = missing.reduce((a, m) => a + cost(m), 0);
        const short = Math.max(0, missingCost - gold);
        const available = missing.length === 0;
        const stage = sOf(c, 'stage') || 'core';
        const id = jstr(c.id);
        const b = isObj(best) && isObj(best[id]) && best[id].best !== undefined ? best[id].best : null;
        rows.push([rank(stage), i, available, {
            id, name: c.name === undefined ? '' : c.name, steps,
            stepNames: c.stepNames === undefined ? {} : c.stepNames,
            keys: c.keys === undefined ? {} : c.keys,
            needs, missing, missingCost: Math.round(missingCost), short: Math.round(short),
            available, stage, note: c.note !== undefined ? c.note : (c.tip !== undefined ? c.tip : ''),
            verify: c.verify === undefined ? false : c.verify,
            best: b,
        }]);
    });
    rows.sort((a, b) => {
        const av = demo ? 0 : (a[2] ? 0 : 1), bv = demo ? 0 : (b[2] ? 0 : 1);
        return (av - bv) || (a[0] - b[0]) || (a[1] - b[1]);
    });
    return rows.map(r => r[3]);
}

// Giới hạn thời gian 1 lượt combo: combo.timeLimit, không có thì comboSecsPerStep × bước (tối thiểu comboMinSecs)
function limitOf(c, steps) {
    if (typeof (c && c.timeLimit) === 'number') return c.timeLimit;
    return Math.max(rf('comboSecsPerStep', 2.5) * steps, rf('comboMinSecs', 4));
}
function modeOf(settings) {
    const m = isObj(settings) ? settings.irpTrain : null;
    return m === 'on' ? 'on' : m === 'off' ? 'off' : 'auto';
}
function isTrain(mode, kind) {
    return mode === 'on' ? true : mode === 'off' ? false : kind === 'demo';
}
// Chữ ký view: bỏ combos[].short (đổi theo vàng mỗi giây) -> IRP không gửi lại / vẽ lại mỗi giây
function viewSig(view) {
    const v = JSON.parse(JSON.stringify(view === undefined ? null : view));
    if (isObj(v) && Array.isArray(v.combos)) for (const c of v.combos) if (isObj(c)) delete c.short;
    return JSON.stringify(v);
}
function invOf(s) {
    const out = new Set();
    const items = isObj(s) && isObj(s.items) ? s.items : {};
    for (const slot of Object.keys(items)) {
        if (!(slot.startsWith('slot') || slot.startsWith('stash') || slot.startsWith('teleport') || slot.startsWith('neutral'))) continue;
        const n = sOf(items[slot], 'name');
        if (!n || n === 'empty') continue;
        out.add(canon(n).replace(/^(item_)+/, ''));
    }
    return out;
}
function drillIcon(d) {
    switch (sOf(d, 'kind')) {
        case 'cast': return jstr(d.ability);
        case 'combo': return arr(d.steps).length ? jstr(d.steps[0]) : '';
        case 'item': return 'item_' + jstr(d.item);
        default: return sOf(d, 'kind');
    }
}
// Tên dễ đọc 1 bước / món: stepNames, không có thì "black_king_bar" -> "Black King Bar"
function prettyStep(names, sid) {
    const n = isObj(names) ? jstr(names[sid]) : '';
    if (n) return n;
    return prettyItem(sid.replace(/^(item_)+/, ''));
}
// Tên hiển thị 1 bước (kỹ năng theo bài luyện; đồ: tên đẹp từ key)
function stepName(lesson, id) {
    if (id.startsWith('item_')) return id.slice(5).split('_').map(cap).join(' ');
    const a = arr(isObj(lesson) && isObj(lesson.intro) ? lesson.intro.abilities : null).find(x => jstr(x && x.id) === id);
    const n = a ? jstr(a.name) : '';
    return n || id.replace(/_/g, ' ');
}

// =====================================================================================
// "Ghi combo" (combo_rec.rs Rec / draft / stage_for)
// =====================================================================================
const isId = s => typeof s === 'string' && s.length > 0 && s.length <= 64 && /^[a-z0-9_]+$/.test(s);
const idleSecs = () => clamp(rf('recordIdleSecs', 4), 1, 30);
const startWait = () => clamp(rf('recordStartWaitSecs', 30), 5, 300);
const recDefault = () => ({ on: false, heroKey: '', t0: 0, last: 0, steps: [], inv: [] });
function recStart(heroKey, inv, t) {
    const s = Array.from(new Set(inv)).sort();
    return { on: true, heroKey, t0: t, last: t, steps: [], inv: s };
}
function recFeed(r, id0, t) {
    if (!r.on) return false;
    const id = canon(id0);
    if (!isId(id) || rstrings('recordIgnore', IGNORE_DEFAULT).includes(id)) return false;
    const p = r.steps[r.steps.length - 1];
    if (p && p[0] === id && t - p[1] < 0.35) return false; // 1 lần dùng báo 2 gói GSI liền nhau
    if (r.steps.length >= 12) return false;
    r.steps.push([id, t]);
    r.last = t;
    return true;
}
function recIdle(r, t) {
    return r.on && ((r.steps.length > 0 && t - r.last >= idleSecs()) || (r.steps.length === 0 && t - r.t0 >= startWait()));
}
function stageFor(total) {
    const table = Array.isArray(R.recordStageGold) ? R.recordStageGold : STAGE_GOLD_DEFAULT;
    let out = 'core';
    for (const row of table) {
        const n = Array.isArray(row) && typeof row[0] === 'number' ? row[0] : Infinity;
        const st = Array.isArray(row) && typeof row[1] === 'string' ? row[1] : '';
        if (total >= n && st) out = st;
    }
    return out;
}
// Bản nháp từ 1 lượt ghi. names(id) = tên; cost(item không tiền tố) = giá; createdAt = giờ ISO (host). null khi < 2 bước.
function draft(r, names, cost, createdAt) {
    if (r.steps.length < 2) return null;
    const tFirst = r.steps[0][1];
    const ids = r.steps.map(x => x[0]);
    const offsets = r.steps.map(x => Math.round(Math.max(0, x[1] - tFirst) * 100) / 100);
    const secs = round1(Math.max(0, r.steps[r.steps.length - 1][1] - tFirst));
    const used = [];
    for (const id of ids) if (id.startsWith('item_')) { const k = id.slice(5); if (!used.includes(k)) used.push(k); }
    const minPassive = rf('recordPassiveMinCost', 1000);
    const passive = r.inv.filter(k => !used.includes(k) && cost(k) >= minPassive).map(k => ({ item: k, name: names('item_' + k), cost: cost(k) }));
    const total = r.inv.reduce((a, k) => a + cost(k), 0);
    const timeLimit = round1(Math.min(30, Math.max(secs * rf('recordTimeFactor', 1.5), rf('comboMinSecs', 4))));
    const stepNames = {};
    for (const i of ids) stepNames[i] = names(i);
    return {
        heroKey: r.heroKey, steps: ids, offsets, secs, needs: used, passiveOptions: passive, stage: stageFor(total), invCost: Math.round(total),
        name: ids.map(names).join(' → '), timeLimit, note: '', createdAt: createdAt || '', stepNames,
    };
}

// =====================================================================================
// Chấm bài tập từ GSI (training.rs DrillTracker) — trả các lần ghi tiến độ (host ghi file bằng mark_drill)
// =====================================================================================
const ratio = (n, target) => { const r = n / target; return isNaN(r) || !isFinite(r) ? null : Math.min(r, 1); };
function trackerDefault() { return { heroId: null, cd: new Map(), casts: [], lh: [], counts: new Map(), done: new Set(), comboN: new Map(), comboAt: new Map(), fresh: [] }; }
// -> { finished: [bài], marks: [[id, done, best]] } ; tr.fresh = lần dùng MỚI ở gói này
function trackerOn(tr, s, drills, heroId) {
    const clock = num(isObj(s) && isObj(s.map) ? s.map.clock_time : null);
    if (tr.heroId !== heroId) { Object.assign(tr, trackerDefault()); tr.heroId = heroId; }
    tr.fresh = [];
    const marks = [];
    const seen = Object.values(isObj(s) && isObj(s.abilities) ? s.abilities : {}).filter(isObj);
    if (isObj(s) && isObj(s.items)) {
        for (const x of Object.values(s.items)) {
            const name = sOf(x, 'name');
            if (name && name !== 'empty' && !truthy(x.passive === undefined ? null : x.passive)) seen.push(x);
        }
    }
    const alias = rpairs('itemAlias', ITEM_ALIAS_DEFAULT);
    for (const a of seen) {
        const name = sOf(a, 'name');
        if (!name) continue;
        const p = alias.find(([k]) => k === name);
        const id = p ? p[1] : name;
        const prev = tr.cd.has(id) ? tr.cd.get(id) : 0;
        const now = num(a.cooldown);
        if (now > 0 && prev === 0) {
            tr.casts.push([id, clock]);
            tr.fresh.push([id, clock]);
            tr.counts.set(id, (tr.counts.get(id) || 0) + 1);
        }
        tr.cd.set(id, now);
    }
    tr.casts = tr.casts.filter(([, t]) => clock - t < 60 && t <= clock + 1);
    const lh = num(isObj(s) && isObj(s.player) ? s.player.last_hits : null);
    tr.lh.push([clock, lh]);
    tr.lh = tr.lh.filter(([t]) => clock - t <= 600);
    const inv = new Set();
    for (const x of Object.values(isObj(s) && isObj(s.items) ? s.items : {})) {
        const n = sOf(x, 'name');
        if (n && n !== 'empty') inv.add(n.startsWith('item_') ? n.slice(5) : n);
    }
    const finished = [];
    for (const d of arr(drills)) {
        const id = jsStr(d.id);
        if (tr.done.has(id)) continue;
        const target = jsNum(d.target === undefined ? null : d.target);
        const finish = () => { marks.push([id, true, 1]); if (!tr.done.has(id)) { tr.done.add(id); finished.push(d); } };
        switch (sOf(d, 'kind')) {
            case 'cast': {
                const n = tr.counts.get(jsStr(d.ability)) || 0;
                const b = ratio(n, target);
                if (b !== null) marks.push([id, false, b]);
                if (n >= target) finish();
                break;
            }
            case 'lasthit': {
                const within = jsNum(d.within === undefined ? null : d.within);
                const base = tr.lh.filter(([t]) => clock - t <= within).reduce((m, [, v]) => Math.min(m, v), lh);
                const got = lh - base;
                const b = ratio(got, target);
                if (b !== null) marks.push([id, false, b]);
                if (got >= target) finish();
                break;
            }
            case 'item':
                if (inv.has(jsStr(d.item))) finish();
                break;
            case 'combo': {
                // tính DỒN cả trận: chuỗi cuối khớp thứ tự trong cửa sổ d.window giây thì +1 rồi "tiêu" các lần dùng đó
                const seq = arr(d.steps).map(jsStr);
                const from = tr.comboAt.has(id) ? tr.comboAt.get(id) : -1;
                const hist = tr.casts.filter(([c, t]) => seq.includes(c) && t > from);
                if (seq.length && hist.length >= seq.length) {
                    const win = hist.slice(hist.length - seq.length);
                    const inOrder = win.every(([c], i) => c === seq[i]);
                    if (inOrder && win[win.length - 1][1] - win[0][1] <= jsNum(d.window === undefined ? null : d.window)) {
                        tr.comboN.set(id, (tr.comboN.get(id) || 0) + 1);
                        tr.comboAt.set(id, win[win.length - 1][1]);
                    }
                }
                const n = tr.comboN.get(id) || 0;
                const b = ratio(n, target);
                if (b !== null) marks.push([id, false, b]);
                if (n >= target) finish();
                break;
            }
            default: break;
        }
    }
    return { finished, marks };
}

// Áp 1 lần ghi bài tập vào tiến độ trong bộ nhớ (cùng quy tắc mark_drill: done chỉ bật, best lấy max)
function applyMark(hp, id, done, best) {
    if (!isObj(hp.drills)) hp.drills = {};
    const cur = isObj(hp.drills[id]) ? hp.drills[id] : { done: false, best: 0 };
    const cd = cur.done === true, cb = typeof cur.best === 'number' ? cur.best : 0;
    const nd = cd || done, nb = Math.max(cb, best);
    if (nd === cd && Math.abs(nb - cb) < 0.01) return;
    const next = { done: nd, best: nb };
    if (cur.at !== undefined && cur.at !== null) next.at = cur.at;
    hp.drills[id] = next;
}
function applyCombo(hp, id, secs) {
    if (!isObj(hp.combos)) hp.combos = {};
    const cur = isObj(hp.combos[id]) ? hp.combos[id] : {};
    const best = typeof cur.best === 'number' ? Math.min(cur.best, secs) : secs;
    hp.combos[id] = { best: round1(best), last: round1(secs), n: (typeof cur.n === 'number' ? cur.n : 0) + 1, at: cur.at };
}

// Nội dung bảng bài luyện (Hero Demo). KHÔNG phụ thuộc đồng hồ trận -> nhịp GSI chỉ khác clock_time cho cùng payload.
function drillPayload(s, l, drills, prog, sel, off, t) {
    const map = isObj(s) && isObj(s.map) ? s.map : null;
    const mid = jsStr(map ? map.matchid : null);
    const demo = mid === '' || mid === '0';
    const heroKey = sOf(l, 'heroKey');
    const isDone = d => { const p = isObj(prog) ? prog[jsStr(d.id)] : null; return truthy(isObj(p) ? (p.done === undefined ? null : p.done) : null); };
    const todo = drills.filter(d => !isDone(d));
    const nm = isObj(l) && isObj(l.intro) && truthy(l.intro.name) ? jsStr(l.intro.name) : heroKey;
    if (!demo || off) return null;
    if (!drills.length || !todo.length) {
        const line = !drills.length ? t('drill.hud_none', { hero: nm }) : t('drill.hud_all_done', { hero: nm, total: drills.length });
        return { title: t('drill.hud_title', { hero: nm }), items: [{ lines: [line] }] };
    }
    const d = (sel !== null && sel !== undefined ? drills.find(x => jsStr(x.id) === sel) : null) || todo[0];
    const pp = isObj(prog) ? prog[jsStr(d.id)] : null;
    const best = num(isObj(pp) ? pp.best : null);
    const tv = jsNum(d.target === undefined ? null : d.target);
    const target = isNaN(tv) || tv === 0 ? 1 : tv;
    const lines = [];
    const kind = sOf(d, 'kind');
    if (truthy(d.how === undefined ? null : d.how)) lines.push(d.how);
    else if (kind === 'item') lines.push(t('drill.hud_buy', null));
    lines.push(kind === 'item' ? t('drill.hud_not_yet', null) : t('drill.hud_progress', { n: Math.min(target, Math.round(best * target)), target }));
    return {
        title: t('drill.hud_title', { hero: nm }),
        items: [{ head: d.title === undefined ? null : d.title, lines }],
        footer: t('drill.hud_footer', { done: drills.length - todo.length, total: drills.length }),
    };
}

// =====================================================================================
// Trắc nghiệm + bài tập tự sinh (training.rs quiz_of / drills_of / shuffle_quiz) — RNG cố định theo chuỗi
// =====================================================================================
function rng(seed) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    let a = h;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function shuffle(a, r) {
    a = a.slice();
    for (let i = a.length - 1; i >= 1; i--) { const j = Math.floor(r() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
}
const pick = (a, n, r) => shuffle(a, r).slice(0, n);
function normType(s) {
    const l = s.toLowerCase();
    if (l.includes('magic') || l.includes('phép')) return 'Phép';
    if (l.includes('phys') || l.includes('vật')) return 'Vật lý';
    if (l.includes('pure') || l.includes('thuần')) return 'Thuần';
    return s;
}
const orStr = (v, a, b) => (isObj(v) && truthy(v[a] === undefined ? null : v[a]) ? v[a] : (isObj(v) && v[b] !== undefined ? v[b] : null));
const delta = v => (isObj(v) && typeof v.delta === 'number' ? v.delta : 0);
const pct1 = x => fix(x * 100, 1);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function quizOf(heroKey, intro, dmg, combos, syn, ctr) {
    const r = rng('quiz:' + heroKey);
    const out = [];
    const add = (kind, prompt, correct, wrongs, explain) => {
        const list = [correct].concat(wrongs.filter(w => w !== correct)).slice(0, 4);
        const opts = shuffle(list, r);
        const answer = opts.indexOf(correct);
        out.push({ id: kind + out.length, kind, prompt, options: opts, answer, explain });
    };
    const types = ['Phép', 'Vật lý', 'Thuần'];
    const skills = arr(isObj(dmg) ? dmg.skills : null);
    const typeOf = d => jsStr(orStr(d, 'typeVi', 'type'));
    const typed = skills.filter(d => normType(typeOf(d)) !== '');
    for (const d of pick(typed, 2, r)) {
        const t = normType(typeOf(d));
        const name = jsStr(d.name);
        const how = sOf(d, 'how');
        add('dmgtype', `${name} gây loại sát thương nào?`, t, types.slice(), how ? how : `${name} gây sát thương ${t.toLowerCase()}.`);
    }
    const bkbs = skills.filter(d => sOf(d, 'bkb') === 'pierces' || sOf(d, 'bkb') === 'blocked');
    for (const d of pick(bkbs, 2, r)) {
        const yes = 'Có, xuyên BKB', no = 'Không, BKB chặn';
        add('bkb', `${jsStr(d.name)} có xuyên được BKB không?`, sOf(d, 'bkb') === 'pierces' ? yes : no, [yes, no], sOf(d, 'bkbVi'));
    }
    const cs = arr(combos).filter(c => { const st = arr(c && c.steps); return st.length >= 3 && st.every(s => !jsStr(s).startsWith('item_')); });
    if (cs.length) {
        const c = cs[Math.floor(r() * cs.length)];
        const nm = s => { const k = jsStr(s); const v = isObj(c.spellNames) ? c.spellNames[k] : undefined; return truthy(v === undefined ? null : v) ? jsStr(v) : k; };
        const steps = arr(c.steps);
        const right = steps.map(nm).join(' → ');
        const wrongs = [];
        for (let i = 0; i < 12; i++) {
            if (wrongs.length >= 3) break;
            const w = shuffle(steps, r).map(nm).join(' → ');
            if (w !== right && !wrongs.includes(w)) wrongs.push(w);
        }
        add('combo', `Thứ tự đúng của combo "${jsStr(c.name)}"?`, right, wrongs, sOf(c, 'tip'));
    }
    const cb = arr(isObj(ctr) ? ctr.counteredBy : null), cn = arr(isObj(ctr) ? ctr.counters : null);
    const iname = jsStr(isObj(intro) ? intro.name : null);
    if (cb.length >= 3 && cn.length >= 3) {
        const real = cb[0];
        add('counter', `Hero nào khắc ${iname} nhất (theo tỉ lệ thắng thực tế)?`, jsStr(real.name), cn.slice(0, 5).map(x => jsStr(x.name)),
            `${jsStr(real.name)} thắng ${iname} hơn mức trung bình ${pct1(Math.abs(delta(real)))}% (${jsStr(real.matches)} trận).`);
    }
    const best = arr(isObj(syn) ? syn.best : null), worst = arr(isObj(syn) ? syn.worst : null);
    if (best.length >= 3 && worst.length) {
        const real = best[0];
        const wr = worst.map(x => jsStr(x.name)).concat(best.slice(best.length - 2).map(x => jsStr(x.name)));
        add('synergy', `Đi chung với hero nào tốt nhất cho ${iname}?`, jsStr(real.name), wr,
            `Đi cặp với ${jsStr(real.name)} thắng hơn mức trung bình ${pct1(delta(real))}% (${jsStr(real.matches)} trận).`);
    }
    const items = arr(isObj(ctr) ? ctr.items : null);
    if (items.length) {
        const real = jsStr(items[0].name);
        const wr = ['Mjollnir', 'Daedalus', 'Heart of Tarrasque', 'Moon Shard', 'Octarine Core'].filter(x => x !== real);
        const weak = arr(ctr.weak).map(v => jsStr(v.tag)).join(', ');
        add('item', `Món nào khắc ${iname} sớm nhất?`, real, wr, `Điểm yếu: ${weak}.`);
    }
    return out;
}
function drillsOf(dmg, combos, build) {
    const d = [{ id: 'lh', kind: 'lasthit', title: 'Last hit 30 lính trong 5 phút', target: 30, within: 300 }];
    for (const s of arr(isObj(dmg) ? dmg.skills : null).slice(0, 2)) {
        d.push({ id: 'cast:' + jsStr(s.id), kind: 'cast', title: `Dùng ${jsStr(s.name)} 5 lần`, ability: s.id === undefined ? null : s.id, target: 5 });
    }
    for (const c of arr(combos).filter(c => arr(c && c.steps).length >= 2).slice(0, 2)) {
        d.push({ id: 'combo:' + jsStr(c.id), kind: 'combo', tag: 'combo', title: `Thực hiện combo "${jsStr(c.name)}" 3 lần (mỗi lần trong 6 giây)`,
            steps: c.steps === undefined ? null : c.steps, target: 3, window: 6 });
    }
    for (const it of arr(build).slice(0, 2)) {
        const name = truthy(it.name === undefined ? null : it.name) ? jsStr(it.name) : jsStr(it.item);
        d.push({ id: 'item:' + jsStr(it.item), kind: 'item', title: `Mua ${name} (theo guide, phút ${jsStr(it.min)})`, item: it.item === undefined ? null : it.item, target: 1 });
    }
    return d;
}
function shuffleQuiz(q, heroKey) {
    const r = rng(`authored:${heroKey}:${jsStr(q.id)}`);
    const opts = arr(q.options);
    const idx = Number.isInteger(q.answer) && q.answer >= 0 ? q.answer : 0;
    const right = idx < opts.length ? opts[idx] : null;
    const sh = shuffle(opts, r);
    const out = Object.assign({}, q);
    out.answer = sh.findIndex(o => same(o, right));
    out.options = sh;
    return out;
}

// =====================================================================================
// LUYỆN THEO BẬC (curriculum.rs) — 5 bậc, chỉ hero 3 cầu phép (Invoker). ctx do host dựng (dữ liệu).
// deps: { load(), save(v), now(), toast({text, sub, kind?}), rnd() }
// =====================================================================================
const STAGES = ['intro', 'learn', 'recall', 'command', 'combo'];
const STAGE_NAME = { intro: 'Giới thiệu skill', learn: 'Hướng dẫn ra skill', recall: 'Học thuộc (ẩn gợi ý)', command: 'Tung skill theo lệnh' };
const stageName = s => STAGE_NAME[s] || 'Combo nâng cao';
const introMs = () => rf('introMs', 11000), hintMs = () => rf('hintMs', 15000), cmdStreak = () => ri('cmdStreak', 10);
const cmdBaseMs = () => rf('cmdBaseMs', 8000), cmdMinMs = () => rf('cmdMinMs', 4500), cmdGapOkMs = () => rf('cmdGapOkMs', 1100), cmdGapFailMs = () => rf('cmdGapFailMs', 2200);
const comboReps = () => ri('comboReps', 2), comboMsPerStep = () => rf('comboMsPerStep', 4500);

// firstSentences(s, 230): cắt ở dấu câu gần nhất nếu quá dài
function firstSentences(s, max) {
    s = String(s).split(/\s+/).filter(x => x).join(' ');
    const chars = Array.from(s);
    if (chars.length <= max) return s;
    const cut = chars.slice(0, max);
    const findLast = (a, b) => { for (let k = cut.length - 2; k >= 0; k--) if (cut[k] === a && cut[k + 1] === b) return k; return -1; };
    const i = Math.max(findLast('.', ' '), findLast(';', ' '));
    if (i > 60) return cut.slice(0, i + 1).join('');
    return cut.join('').replace(/\s+$/, '') + '…';
}
const uniq = q => new Set(q).size;
const evDefault = () => ({ t0: 0, hinted: false, flash: null, streak: 0, cmd: null, nextAt: 0, last: null, reps: 0, buf: [] });

class Session {
    constructor() { this.reset(); }
    reset() { this.seeded = false; this.heroKey = null; this.st = null; this.cd = new Map(); this.ev = evDefault(); this.skipFlag = false; }
    skip() { this.skipFlag = true; }
    activeNotDone() { return !!this.st && !this.st.done; }
    S() { if (!this.st) this.st = { stage: '', i: 0, bestStreak: 0, done: false, need: {}, queue: null }; return this.st; }
    persist(d) {
        if (!this.st || this.heroKey === null) return;
        const st = this.st;
        const v = { stage: st.stage, i: st.i, bestStreak: st.bestStreak, done: st.done };
        if (Object.keys(st.need).length) v.need = Object.assign({}, st.need);
        if (st.stage === 'recall' && st.queue) v.queue = st.queue.slice();
        d.save(v);
    }
    init(ctx, d) {
        this.heroKey = ctx.heroKey;
        this.cd = new Map();
        this.ev = evDefault();
        const v = d.load();
        const ok = isObj(v) && STAGES.includes(sOf(v, 'stage'));
        this.st = ok ? {
            stage: sOf(v, 'stage'), i: Math.max(0, Math.trunc(num(v.i))), bestStreak: Math.trunc(num(v.bestStreak)), done: v.done === true,
            need: isObj(v.need) ? Object.assign({}, v.need) : {}, queue: Array.isArray(v.queue) ? v.queue.filter(x => typeof x === 'string') : null,
        } : { stage: 'intro', i: 0, bestStreak: 0, done: false, need: {}, queue: null };
        this.enter(this.st.stage, true, d);
    }
    enter(stage, resume, d) {
        const now = d.now();
        const st = this.S();
        st.stage = stage;
        if (!resume) st.i = 0;
        this.ev = evDefault();
        this.ev.t0 = now;
        if (stage === 'recall' && !(resume && st.queue)) st.queue = null;
        if (stage === 'command') { this.ev.streak = 0; this.ev.cmd = null; this.ev.nextAt = now + 800; }
        if (stage === 'combo') { this.ev.reps = 0; this.ev.buf = []; }
        if (!resume) this.persist(d);
    }
    // phát hiện tung skill: cooldown từ 0 lên > 0
    casts(s, spells) {
        const abs = Object.values(isObj(s) && isObj(s.abilities) ? s.abilities : {}).filter(isObj);
        const out = [];
        if (!this.seeded) {
            for (const a of abs) { const n = sOf(a, 'name'); if (n) this.cd.set(n, num(a.cooldown)); }
            this.seeded = true;
            return out;
        }
        for (const a of abs) {
            const n = sOf(a, 'name');
            if (!n) continue;
            const prev = this.cd.has(n) ? this.cd.get(n) : 0;
            const cur = num(a.cooldown);
            if (cur > 0 && prev === 0 && Object.prototype.hasOwnProperty.call(spells, n)) out.push(n);
            this.cd.set(n, cur);
        }
        return out;
    }
    static invoked(s, id) { return Object.values(isObj(s) && isObj(s.abilities) ? s.abilities : {}).some(a => sOf(a, 'name') === id); }
    onState(s, ctx, d) {
        if (!ctx.heroKey || !ctx.order.length) return null;
        if (this.heroKey !== ctx.heroKey) { this.reset(); this.init(ctx, d); }
        if (this.S().done) return null;
        const now = d.now();
        const cast = this.casts(s, ctx.spells);
        const skip = this.skipFlag;
        this.skipFlag = false;
        const stage = this.S().stage;
        let view;
        switch (stage) {
            case 'intro': view = this.intro(ctx, now, skip, d); break;
            case 'learn': view = this.learn(s, ctx, cast, d); break;
            case 'recall': view = this.recall(ctx, cast, now, d); break;
            case 'command': view = this.command(ctx, cast, now, d); break;
            default: view = this.combo(ctx, cast, now, d);
        }
        if (this.S().done) { this.persist(d); return null; }
        if (!view) return null;
        const k = Math.max(0, STAGES.indexOf(this.S().stage));
        return Object.assign({ title: `Luyện ${ctx.heroName} · bậc ${k + 1}/5 · ${stageName(this.S().stage)}`, imgBase: ctx.imgBase }, view);
    }
    next(d) {
        const k = Math.max(0, STAGES.indexOf(this.S().stage));
        if (k >= STAGES.length - 1) {
            this.S().done = true;
            d.toast({ text: 'Xong chương trình luyện', sub: 'Đã hoàn thành cả 5 bậc' });
        } else this.enter(STAGES[k + 1], false, d);
        this.persist(d);
    }
    static spellName(ctx, id) { const sp = ctx.spells[id]; return sp !== undefined ? sOf(sp, 'name') : id; }
    static icon(ctx, id, keys) {
        const sp = ctx.spells[id] === undefined ? null : ctx.spells[id];
        const name = sOf(sp, 'name');
        return { name: name || id, keys, icon: isObj(sp) && sp.icon !== undefined ? sp.icon : null };
    }
    // Q W E ... R rồi skill: phím nằm trên icon
    static keySteps(ctx, id) {
        const sp = ctx.spells[id] === undefined ? null : ctx.spells[id];
        const steps = [];
        for (const k of Array.from(sOf(sp, 'keys'))) {
            const o = ctx.bar.find(b => sOf(b, 'key') === k) || null;
            const n = sOf(o, 'name');
            steps.push({ name: n || k, keys: k, icon: isObj(o) && o.icon !== undefined ? o.icon : null });
        }
        const inv = ctx.bar.find(b => sOf(b, 'id').endsWith('_invoke'));
        steps.push(inv ? { name: sOf(inv, 'name'), keys: sOf(inv, 'key'), icon: inv.icon === undefined ? null : inv.icon } : { name: 'Invoke', keys: 'R', icon: null });
        steps.push({ name: isObj(sp) && sp.name !== undefined ? sp.name : null, keys: '', icon: isObj(sp) && sp.icon !== undefined ? sp.icon : null });
        return steps;
    }
    // 1. giới thiệu
    intro(ctx, now, skip, d) {
        if (ctx.order[this.S().i] === undefined) { this.next(d); return null; }
        if (skip || now - this.ev.t0 >= introMs()) {
            this.S().i += 1;
            this.ev.t0 = now;
            if (this.S().i >= ctx.order.length) { this.next(d); return null; }
            this.persist(d);
        }
        return this.introView(ctx, ctx.order[this.S().i], now);
    }
    introView(ctx, id, now) {
        const au = isObj(ctx.authored) && isObj(ctx.authored[id]) ? ctx.authored[id] : {};
        const sp = ctx.spells[id] === undefined ? null : ctx.spells[id];
        const lines = [firstSentences(sOf(au, 'how_to_use'), 230)];
        const tip = Array.isArray(au.tips) && typeof au.tips[0] === 'string' ? au.tips[0] : '';
        if (tip) lines.push('Mẹo: ' + tip);
        const how = Array.from(sOf(sp, 'keys')).join(' ');
        if (how) lines.push(`Ra skill: bấm ${how} (3 cầu) rồi R. Skill nằm ở ô D / F.`);
        const castTo = sOf(au, 'cast');
        if (castTo) lines.push(`Tung: ${castTo}.`);
        const all = ['Ctrl+Shift+N: sang skill kế ngay'].concat(lines.filter(l => l));
        return { items: [{
            head: `${sOf(sp, 'name')}  (${this.S().i + 1}/${ctx.order.length})`,
            steps: Session.keySteps(ctx, id),
            lines: all,
            countdown: { id: 'i' + Math.trunc(this.ev.t0), ms: introMs(), label: 'Tự sang skill kế sau' },
        }] };
    }
    // 2. hướng dẫn ra skill
    learn(s, ctx, cast0, d) {
        let cast = cast0.slice();
        for (;;) {
            const i = this.S().i;
            const id = ctx.order[i];
            if (id === undefined) { this.next(d); return null; }
            if (cast.includes(id)) {
                this.S().i += 1;
                d.toast({ text: 'Đúng rồi', sub: Session.spellName(ctx, id) });
                if (this.S().i >= ctx.order.length) { this.next(d); return null; }
                this.persist(d);
                cast = [];
                continue;
            }
            const sp = ctx.spells[id] === undefined ? null : ctx.spells[id];
            const got = Session.invoked(s, id);
            const keys = Array.from(sOf(sp, 'keys')).join(' ');
            const lines = [got ? 'Skill đã sẵn sàng ở ô D / F — giờ tung nó lên mục tiêu.' : `Bấm ${keys} (3 cầu) rồi R để ra skill, sau đó tung.`];
            const castTo = isObj(ctx.authored) && isObj(ctx.authored[id]) ? sOf(ctx.authored[id], 'cast') : '';
            if (castTo) lines.push(`Tung: ${castTo}.`);
            return { items: [{
                head: `Ra skill: ${sOf(sp, 'name')}  (${i + 1}/${ctx.order.length})`,
                steps: Session.keySteps(ctx, id),
                lines: ['Tung xong skill này thì app tự sang skill kế'].concat(lines),
            }] };
        }
    }
    static shuffle(a, d) {
        a = a.slice();
        for (let i = a.length - 1; i >= 1; i--) { const j = Math.min(i, Math.floor(d.rnd() * (i + 1))); const x = a[i]; a[i] = a[j]; a[j] = x; }
        return a;
    }
    weak(k) { this.S().need[k] = 2; }
    // 3. học thuộc
    recall(ctx, cast0, now, d) {
        let cast = cast0.slice();
        for (;;) {
            if (!this.S().queue) this.S().queue = Session.shuffle(ctx.order, d);
            const q = this.S().queue.slice();
            if (!q.length) { this.next(d); return null; }
            const id = q[0];
            const total = ctx.order.length;
            const hintAt = this.ev.t0 + hintMs();
            if (!this.ev.hinted && now >= hintAt) { this.ev.hinted = true; this.weak(id); }
            let restarted = false;
            for (const c of cast.slice()) {
                if (c === id) {
                    const qq = q.slice();
                    if (this.ev.hinted) {
                        this.weak(id);
                        qq.push(qq.shift());
                        d.toast({ text: 'Có nhìn gợi ý', sub: `${Session.spellName(ctx, id)}: sẽ phải làm lại không gợi ý` });
                    } else {
                        const r = (Number.isInteger(this.S().need[id]) ? this.S().need[id] : 1) - 1;
                        if (r > 0) {
                            this.S().need[id] = r;
                            qq.push(qq.shift());
                            d.toast({ text: 'Đúng, làm thêm lần nữa cho chắc', sub: `${Session.spellName(ctx, id)}: còn ${r} lần không gợi ý` });
                        } else {
                            delete this.S().need[id];
                            qq.shift();
                            d.toast({ text: 'Thuộc rồi', sub: Session.spellName(ctx, id) });
                        }
                    }
                    this.S().queue = qq;
                    this.persist(d);
                    this.ev = evDefault();
                    this.ev.t0 = now;
                    restarted = true;
                    break;
                }
                this.weak(id);
                d.toast({ text: 'Sai skill', sub: `Cần ${Session.spellName(ctx, id)}, anh vừa tung ${Session.spellName(ctx, c)}`, kind: 'danger' });
                this.ev.t0 = Math.max(this.ev.t0, now - hintMs() / 2);
            }
            if (restarted) { cast = []; continue; }
            const qn = this.S().queue.slice();
            const done = total - uniq(qn);
            const item = {
                head: 'Tung: ' + Session.spellName(ctx, id).toUpperCase(),
                lines: [this.ev.hinted ? 'Gợi ý (bài này sẽ phải làm lại không gợi ý):' : 'Nhớ lại tổ hợp phím, không gợi ý.'],
            };
            if (!this.ev.hinted) item.countdown = { id: 'r' + Math.trunc(this.ev.t0), ms: hintMs(), label: 'Gợi ý hiện sau' };
            if (this.ev.hinted) item.steps = Session.keySteps(ctx, id);
            const need = this.S().need;
            const hardN = uniq(qn.filter(k => (Number.isInteger(need[k]) ? need[k] : 0) > 1));
            const tail = hardN > 0 ? ` · ${hardN} skill hay quên, cần đúng 2 lần` : '';
            return { items: [item], footer: `Còn ${uniq(qn)}/${total} skill · đã thuộc ${done}${tail}` };
        }
    }
    // 4. tung theo lệnh
    command(ctx, cast, now, d) {
        const limit = streak => Math.max(cmdMinMs(), cmdBaseMs() - Math.trunc(streak / 3) * 1000);
        if (this.ev.streak >= cmdStreak()) {
            this.S().bestStreak = Math.max(this.S().bestStreak, this.ev.streak);
            this.next(d);
            return null;
        }
        const ids = ctx.order;
        const timedOut = this.ev.cmd ? now >= this.ev.cmd.until : false;
        if (timedOut && !this.ev.flash) { this.ev.flash = { text: 'Hết giờ', ok: false, until: now + cmdGapFailMs() }; this.ev.streak = 0; }
        if (this.ev.cmd && !this.ev.flash && cast.length) {
            const c = cast[0];
            const cmd = this.ev.cmd;
            if (c === cmd.id) {
                this.ev.streak += 1;
                this.S().bestStreak = Math.max(this.S().bestStreak, this.ev.streak);
                this.ev.flash = { text: `Đúng · ${fix((now - cmd.at) / 1000, 1)}s`, ok: true, until: now + cmdGapOkMs() };
                this.ev.cmd = null;
            } else {
                this.ev.flash = { text: 'Sai — anh tung ' + Session.spellName(ctx, c), ok: false, until: now + cmdGapFailMs() };
                this.ev.streak = 0;
            }
        }
        if (this.ev.flash && now >= this.ev.flash.until) { this.ev.flash = null; this.ev.cmd = null; this.ev.nextAt = now; }
        if (!this.ev.cmd && !this.ev.flash && now >= this.ev.nextAt && ids.length) {
            const pool = ids.filter(i => this.ev.last === null || this.ev.last !== i);
            if (pool.length) {
                const k = Math.min(pool.length - 1, Math.floor(d.rnd() * pool.length));
                const id = pool[k];
                this.ev.last = id;
                this.ev.cmd = { id, at: now, until: now + limit(this.ev.streak) };
            }
        }
        if (this.ev.streak >= cmdStreak()) return this.command(ctx, [], now, d);
        let item;
        if (this.ev.flash) item = { head: this.ev.flash.text, lines: [this.ev.flash.ok ? 'Tiếp lệnh kế…' : 'Chuỗi về 0, làm lại.'] };
        else if (this.ev.cmd) item = { head: Session.spellName(ctx, this.ev.cmd.id).toUpperCase() + '!', lines: [],
            countdown: { id: 'c' + Math.trunc(this.ev.cmd.at), ms: this.ev.cmd.until - this.ev.cmd.at, label: 'Còn' } };
        else item = { head: 'Sẵn sàng…', lines: [] };
        return { items: [item], footer: `Chuỗi đúng ${this.ev.streak}/${cmdStreak()} · kỷ lục ${this.S().bestStreak} · mỗi lệnh 8s, giảm dần tới 4.5s` };
    }
    // 5. combo nâng cao
    combo(ctx, cast0, now, d) {
        let cast = cast0.slice();
        for (;;) {
            const list = ctx.combos;
            if (!list.length) { this.next(d); return null; }
            const i = this.S().i;
            const cb = list[i];
            if (cb === undefined) { this.next(d); return null; }
            const want = arr(cb && cb.steps).filter(x => typeof x === 'string');
            if (!want.length) { this.S().i += 1; continue; }
            const name = sOf(cb, 'name');
            const win = comboMsPerStep() * want.length;
            this.ev.buf = this.ev.buf.filter(([, t]) => now - t <= win);
            let restarted = false;
            for (const c of cast.slice()) {
                const tent = this.ev.buf.map(x => x[0]).concat([c]);
                const n = Math.min(tent.length, want.length);
                if (tent.length <= want.length && same(want.slice(0, n), tent)) {
                    const t0 = this.ev.buf.length ? this.ev.buf[0][1] : now;
                    this.ev.buf.push([c, t0]);
                    if (tent.length === want.length) {
                        this.ev.reps += 1;
                        this.ev.buf = [];
                        this.ev.flash = { text: `Đúng combo (${this.ev.reps}/${comboReps()})`, ok: true, until: now + 1800 };
                        d.toast({ text: 'Combo đúng', sub: name });
                        if (this.ev.reps >= comboReps()) {
                            this.S().i += 1;
                            this.persist(d);
                            this.ev = evDefault();
                            this.ev.t0 = now;
                            restarted = true;
                            break;
                        }
                    }
                } else {
                    const need = want[Math.min(this.ev.buf.length, want.length - 1)];
                    this.ev.flash = { text: `Sai thứ tự: anh tung ${Session.spellName(ctx, c)}, cần ${Session.spellName(ctx, need)}`, ok: false, until: now + 3500 };
                    this.ev.buf = want[0] === c ? [[c, now]] : [];
                }
            }
            if (restarted) { cast = []; continue; }
            if (this.ev.flash && now >= this.ev.flash.until) this.ev.flash = null;
            const next = want[Math.min(this.ev.buf.length, want.length - 1)];
            const lines = [];
            const tip = sOf(cb, 'tip');
            if (tip) lines.push(tip);
            lines.push(`Thời hạn ${Math.round(win / 1000)}s kể từ skill đầu · sau skill đầu cần ${Session.spellName(ctx, next)}`);
            const steps = want.map(id => {
                const k = ctx.spells[id] !== undefined ? sOf(ctx.spells[id], 'keys') : '';
                return Session.icon(ctx, id, Array.from(k).length === 3 ? k : '');
            });
            const item = { head: `${name}  (${i + 1}/${list.length})`, steps, lines };
            if (this.ev.flash) item.warn = [this.ev.flash.text];
            return { items: [item], footer: `Làm đúng ${comboReps()} lần mỗi combo · đúng ${this.ev.reps}/${comboReps()}` };
        }
    }
}

const api = {
    setRules, canon, stageOrder, practice, practiceDefault, pFeed, pTick, needsOf, comboView, limitOf, modeOf, isTrain, viewSig, invOf, drillIcon,
    prettyStep, stepName, recDefault, recStart, recFeed, recIdle, stageFor, draft, idleSecs, trackerDefault, trackerOn, applyMark, applyCombo,
    drillPayload, rng, shuffle, quizOf, drillsOf, shuffleQuiz, firstSentences, Session, STAGES, jsStr, jstr, isObj, arr, sOf, fix, round1, rf,
};
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods.training = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
