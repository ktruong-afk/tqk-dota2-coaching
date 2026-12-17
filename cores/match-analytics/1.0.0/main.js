// CORE "match-analytics" — XEM LẠI TRẬN: ghi trong trận (GSI của chính người chơi) → bản tóm tắt sau trận → cửa sổ lớn.
// Không cần build: plugin host API 2 (subscribe "gsi" + matchEnd), lưu bằng host.kv, giao diện gọi qua core:call (uiMethods).
//   event {type:'gsi'|'matchEnd'|'heroChange', data}   (host gửi; nhịp gsi = gsiEveryMs trong core.json)
//   list  {}                 -> { matches: [mục tóm tắt…], live: {hero, mode, clock} | null }
//   get   {key}              -> { summary, names: {skill: tên hiển thị}, combos: {id: {name, steps}}, compare }
//   setCtx {mode}            tab chế độ của app (turbo / ranked / event) — GSI không báo Turbo
//   del   {key}              xoá 1 trận
//   ingest {summary}         (công cụ nhập bản ghi cũ — tools/analytics/import.js) thêm 1 bản tóm tắt đã tính sẵn
// Dữ liệu: game/<bản>/abilities.json + items.json (nạp 1 lần lúc init, rút gọn), training/<hero>.json (combo soạn sẵn),
// crawl/heroes/<id>.json (tên skill), luật knowledge/rules/match-analytics.json (đọc lại mỗi 10 giây).
(function (G) {
'use strict';
const A = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./analyze.js') : G.__dc.mods.matchAnalytics;
const { Analyzer, modeOf, isObj, num, str } = A;

const DEF_RULES = {
    maxMatches: 30, saveEverySec: 60, minKeepSec: 90, maxCasts: 4000, comboGapSec: 4, compareN: 10,
    fight: { windowSec: 3, dropPct: 8 },
    death: { windowSec: 10, riseTolPct: 5, minDropPct: 25, readyMinSec: 1.5, burstSec: 1.5, maxFlags: 4 },
    skip: [], skipRe: '', deathItems: {}, countItems: {}, combos: {},
};

/** mana theo cấp: AbilityManaCost ở ngoài, hoặc trong AbilityValues ({value} / chuỗi) — bản 7.4x để ở cả 2 chỗ */
function manaOf(v) {
    if (v.AbilityManaCost != null) return v.AbilityManaCost;
    const av = isObj(v.AbilityValues) ? v.AbilityValues.AbilityManaCost : null;
    if (av == null) return null;
    return isObj(av) ? (av.value == null ? null : av.value) : av;
}

function normRules(r) {
    const o = Object.assign({}, DEF_RULES, isObj(r) ? r : {});
    o.fight = Object.assign({}, DEF_RULES.fight, isObj(r && r.fight) ? r.fight : {});
    o.death = Object.assign({}, DEF_RULES.death, isObj(r && r.death) ? r.death : {});
    o.skip = new Set(Array.isArray(o.skip) ? o.skip.filter(x => typeof x === 'string') : []);
    try { o.skipRe = o.skipRe ? new RegExp(o.skipRe) : null; } catch { o.skipRe = null; }
    o.deathItems = isObj(o.deathItems) ? o.deathItems : {};
    o.countItems = isObj(o.countItems) ? o.countItems : {};
    o.combos = isObj(o.combos) ? o.combos : {};
    return o;
}

function create() {
    let host = null;
    let rules = normRules(null), rulesAt = -1;
    let game = { dir: null, abil: {}, items: {} };
    let ctx = { mode: '' };
    let an = null;                  // trận đang ghi
    const combosCache = new Map();  // hero -> [{id, name, steps}]

    function loadRules(force) {
        const now = host.now();
        if (!force && rulesAt >= 0 && now - rulesAt < 10000) return;
        rulesAt = now;
        rules = normRules(host.data('knowledge/rules/match-analytics.json'));
    }
    // abilities.json ~1,2 MB: chỉ đọc lúc init (hạn 3 giây), giữ bản rút gọn (hành vi, mana, cờ Scepter / Shard)
    function loadGame() {
        const cur = host.data('game/current.json');
        const dir = cur && (typeof cur.dir === 'string' || typeof cur.dir === 'number') ? String(cur.dir) : '';
        if (!dir || dir === game.dir) return;
        const abil = {}, items = {};
        const ab = host.data('game/' + dir + '/abilities.json');
        if (isObj(ab)) for (const [k, v] of Object.entries(ab)) {
            if (!isObj(v)) continue;
            abil[k] = { b: str(v.AbilityBehavior), mana: manaOf(v), scepter: v.IsGrantedByScepter === '1', shard: v.IsGrantedByShard === '1' };
        }
        const it = host.data('game/' + dir + '/items.json');
        if (isObj(it)) for (const [k, v] of Object.entries(it)) {
            if (!isObj(v) || !k.startsWith('item_')) continue;
            items[k] = { mana: manaOf(v) };
        }
        game = { dir, abil, items };
    }
    function heroCombos(hero) {
        if (!hero) return [];
        if (combosCache.has(hero)) return combosCache.get(hero);
        const out = [];
        const tr = host.data('training/' + hero + '.json');
        for (const c of (tr && Array.isArray(tr.combos) ? tr.combos : [])) {
            const steps = Array.isArray(c.steps) ? c.steps.filter(s => typeof s === 'string' && s) : [];
            if (steps.length >= 2 && str(c.id)) out.push({ id: 'tr:' + c.id, name: str(c.name), steps, gap: num(c.gap) || 0 });
        }
        for (const c of (Array.isArray(rules.combos[hero]) ? rules.combos[hero] : [])) {
            if (isObj(c) && Array.isArray(c.steps) && c.steps.length >= 2 && str(c.id)) out.push({ id: 'r:' + c.id, name: str(c.vi || c.name), nameEn: str(c.en), steps: c.steps.slice(), gap: num(c.gap) || 0 });
        }
        combosCache.set(hero, out);
        return out;
    }
    const cfgFor = hero => ({ rules, abil: game.abil, items: game.items, combos: heroCombos(hero) });

    // ---------- lưu ----------
    const kvGet = (k, d) => { const v = host.kv.get(k); return v == null ? d : v; };
    function index() { const v = kvGet('index', []); return Array.isArray(v) ? v.filter(isObj) : []; }
    function entryOf(s) {
        return {
            key: s.key, matchId: s.matchId, hero: s.hero, heroId: s.heroId, mode: s.mode, event: s.event, startedAt: s.startedAt,
            dur: Math.max(0, num(s.clockTo) - Math.max(0, num(s.clockFrom))), k: num(s.last && s.last.k), d: num(s.last && s.last.d), a: num(s.last && s.last.a),
            result: s.result, partial: !!(s.joinAt && s.joinAt > 60),
        };
    }
    function store(s) {
        const dur = Math.max(0, num(s.clockTo) - Math.max(0, num(s.clockFrom)));
        if (dur < rules.minKeepSec && !(s.casts && s.casts.length >= 5) && !(s.deaths && s.deaths.length)) return false; // quá ngắn, không có gì để xem
        const idx = index().filter(e => e.key !== s.key);
        idx.unshift(entryOf(s));
        idx.sort((a, b) => num(b.startedAt) - num(a.startedAt));
        const drop = idx.splice(rules.maxMatches);
        host.kv.set('m:' + s.key, s);
        for (const e of drop) host.kv.set('m:' + e.key, null);
        host.kv.set('index', idx);
        return true;
    }
    function finalize(win, ended) {
        if (!an) return null;
        const s = an.finish(win, ended);
        const ok = store(s);
        host.kv.set('cur', null);
        an = null;
        return ok ? s.key : null;
    }

    // ---------- 1 gói GSI ----------
    function onGsi(gs) {
        if (!isObj(gs)) return;
        const map = isObj(gs.map) ? gs.map : {};
        const h = isObj(gs.hero) ? gs.hero : {};
        const p = isObj(gs.player) ? gs.player : {};
        if (isObj(p.team2) || isObj(p.team3)) return;                      // đang xem trận người khác
        const hero = str(h.name).replace(/^npc_dota_hero_/, '');
        if (!hero) return;
        const state = str(map.game_state);
        const live = state === 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS' || state === 'DOTA_GAMERULES_STATE_PRE_GAME';
        const post = state === 'DOTA_GAMERULES_STATE_POST_GAME' || (str(map.win_team) && map.win_team !== 'none');
        const mid = str(map.matchid);
        const md = modeOf(map, ctx.mode);
        const now = host.now();
        const base = mid && mid !== '0' ? mid : 'demo';
        if (an && post && an.matchId === mid && an.hero === hero) { an.step(gs, now); finalize(map.win_team, true); return; }
        if (!live) return;
        if (an && (an.matchId !== mid || an.hero !== hero)) finalize(null, false);
        if (!an) {
            loadRules(false);
            // mở lại app giữa trận: tiếp tục bản đang dở (cùng trận, cùng hero; Hero Demo: trong 15 phút)
            const cur = host.kv.get('cur');
            if (isObj(cur) && cur.matchId === mid && cur.hero === hero && (base !== 'demo' || now - num(cur.lastMs) < 15 * 60000)) {
                an = Analyzer.restore(cur, cfgFor(hero));
            } else {
                if (isObj(cur) && cur.key) { const old = Analyzer.restore(cur, cfgFor(cur.hero)); const s = old.finish(null, false); store(s); }
                an = new Analyzer(cfgFor(hero), {
                    key: base === 'demo' ? 'demo-' + hero + '-' + now : mid + (hero ? '-' + hero : ''), matchId: mid, hero, heroId: num(h.id),
                    mode: md.mode, event: md.event, startedAt: now,
                });
            }
        }
        an.step(gs, now);
        const c = num(map.clock_time);
        if (an.saveAt == null) an.saveAt = c + rules.saveEverySec;
        if (c >= an.saveAt) { an.saveAt = c + rules.saveEverySec; host.kv.set('cur', an.summary()); }
    }

    // ---------- giao diện ----------
    function names(s, lang) {
        const out = {};
        const hf = s.heroId ? host.data('crawl/heroes/' + s.heroId + '.json') : null;
        for (const a of (hf && Array.isArray(hf.abilities) ? hf.abilities : [])) if (isObj(a) && str(a.id) && str(a.name)) out[a.id] = a.name;
        return out;
    }
    function compare(s) {
        const prev = index().filter(e => e.key !== s.key && e.hero === s.hero && e.mode === s.mode && num(e.startedAt) < num(s.startedAt)).slice(0, rules.compareN);
        if (!prev.length) return null;
        const acc = { n: 0, deaths: 0, gpm: 0, xpm: 0, lh10: 0, lh10n: 0, perMin: {}, combos: 0, flagged: 0 };
        for (const e of prev) {
            const m = host.kv.get('m:' + e.key);
            if (!isObj(m)) continue;
            acc.n++;
            acc.deaths += num(m.last && m.last.d);
            acc.gpm += num(m.last && m.last.gpm);
            acc.xpm += num(m.last && m.last.xpm);
            const f10 = (m.farm || []).find(x => x[0] === 10);
            if (f10) { acc.lh10 += num(f10[1]); acc.lh10n++; }
            const mins = Math.max(1, (num(m.clockTo) - Math.max(0, num(m.clockFrom))) / 60);
            const cnt = {};
            for (const c of (m.casts || [])) cnt[c[1]] = (cnt[c[1]] || 0) + 1;
            for (const [n, v] of Object.entries(cnt)) acc.perMin[n] = (acc.perMin[n] || 0) + v / mins;
            acc.combos += (m.combos || []).length;
            acc.flagged += (m.deaths || []).filter(d => (d.unI && d.unI.length) || (d.unS && d.unS.length)).length;
        }
        if (!acc.n) return null;
        const r = x => Math.round(x * 10) / 10;
        const perMin = {};
        for (const [n, v] of Object.entries(acc.perMin)) perMin[n] = Math.round(v / acc.n * 100) / 100;
        return { n: acc.n, deaths: r(acc.deaths / acc.n), gpm: Math.round(acc.gpm / acc.n), xpm: Math.round(acc.xpm / acc.n), lh10: acc.lh10n ? Math.round(acc.lh10 / acc.lh10n) : null, perMin, combos: r(acc.combos / acc.n), flagged: r(acc.flagged / acc.n) };
    }

    return {
        api: 2,
        init(h) {
            host = h;
            loadRules(true);
            loadGame();
            const c = host.kv.get('ctx');
            if (isObj(c) && typeof c.mode === 'string') ctx.mode = c.mode;
        },
        handle(method, a) {
            a = isObj(a) ? a : {};
            switch (method) {
                case 'event': {
                    loadRules(false);
                    if (a.type === 'gsi') onGsi(a.data);
                    else if (a.type === 'matchEnd' && an && isObj(a.data) && str(a.data.matchId) === an.matchId) finalize(a.data.win, true);
                    return {};
                }
                case 'list': {
                    return { matches: index(), live: an ? { hero: an.hero, heroId: an.heroId, mode: an.mode, clock: an.clockTo, key: an.key } : null };
                }
                case 'get': {
                    const key = str(a.key);
                    let s = key && an && an.key === key ? an.summary() : host.kv.get('m:' + key);
                    if (!isObj(s)) return null;
                    const cb = {};
                    for (const c of heroCombos(s.hero)) cb[c.id] = { name: c.name, nameEn: c.nameEn || '', steps: c.steps };
                    return { summary: s, names: names(s, a.lang), combos: cb, compare: compare(s), live: !!(an && an.key === key) };
                }
                case 'setCtx': {
                    const m = str(a.mode);
                    if (m && m !== ctx.mode) { ctx.mode = m; host.kv.set('ctx', { mode: m }); }
                    return { mode: ctx.mode };
                }
                case 'del': {
                    const key = str(a.key);
                    if (!key) return false;
                    host.kv.set('m:' + key, null);
                    host.kv.set('index', index().filter(e => e.key !== key));
                    return true;
                }
                case 'ingest': {
                    const s = a.summary;
                    if (!isObj(s) || !str(s.key) || s.v !== 1) return false;
                    return store(s);
                }
                // kiểm thử / công cụ nhập: chạy đúng đường xử lý gói GSI
                case 'flush': { const k = an ? finalize(null, false) : null; return k; }
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
