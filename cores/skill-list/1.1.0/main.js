// CORE "skill-list": danh sách skill ở BẢNG TRÁI trong trận (trước đây src-tauri/src/skill_list.rs).
//  - Người chơi chọn skill nào hiện, mỗi hero 1 lần (IRP → icon "Skill" → tích chọn); host lưu settings.skillList[heroKey].
//    Chưa chọn thì mặc định: mọi skill có hồi chiêu.
//  - Mỗi dòng: icon + tên + phím (Invoker: tổ hợp orb, vd Sun Strike = E E E) + hồi chiêu.
//  - GSI chỉ báo skill ĐANG trên thanh. Skill rời thanh (Invoker đổi phép, Kez đổi vũ khí, Pangolier, Ringmaster...)
//    vẫn đếm tiếp từ mốc kết thúc đã nhớ; quay lại thanh thì lấy lại số của GSI. Cơ chế chung, không code riêng hero.
//  - Skill do Aghanim / Shard cho (game/<build>/abilities.json IsGrantedByScepter / IsGrantedByShard) ẩn tới khi có.
//  - Trang đếm ngược tại chỗ (panel.js) — chỉ gửi lại khi mốc kết thúc đổi (> 1.5s), bắt đầu / hết hồi, tạm dừng.
// Điểm vào:
//   load {heroId}                       nạp danh mục skill của hero (đọc dữ liệu — host gọi với hạn giờ dài khi đổi hero)
//   catalog {heroId, skillList}         -> {heroId, heroKey, items:[... + selected]}  (IRP)
//   tick {heroId, gameTime, paused, bar:[[id, cd]], scepter, shard, skillList} -> {emit, payload}
//   dirty                               lựa chọn vừa lưu -> lần tick sau gửi lại
//   current                             lần gửi gần nhất (bảng trái vừa mở)
//   reset                               -> {had}  hết trận / đổi hero
(function (G) {
'use strict';

const txt = (v, k) => (v && typeof v === 'object' && typeof v[k] === 'string' ? v[k] : '');
const low = s => String(s || '').toLowerCase();
const r1 = x => Math.round(x * 10) / 10;

/** skill không đưa vào danh sách: ô trống, chỉ số, talent, skill vui của event / plus, nội tại */
function skipAbility(id, behavior) {
    const p = id.lastIndexOf('_empty');
    const empty = p >= 0 && /^\d+$/.test(id.slice(p + 6));
    return empty || id.includes('attribute_bonus') || id.startsWith('special_bonus') || id.startsWith('seasonal_')
        || id.startsWith('plus_') || low(behavior).includes('passive');
}

/** cooldown trong dữ liệu crawl: "19" | "16 / 14 / 12" | ["21","18"] | null */
function hasCooldown(v) {
    const pos = t => t.split(/[\/\s]/).some(x => /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(x) && Number(x) > 0);
    if (typeof v === 'string') return pos(v);
    if (typeof v === 'number') return v > 0;
    if (Array.isArray(v)) return v.some(hasCooldown);
    return false;
}

/** GSI tên skill -> id trong danh mục (event Midway thêm hậu tố _dc) */
const normId = n => (String(n).endsWith('_dc') ? String(n).slice(0, -3) : String(n));

// Skill trên thanh skill theo thứ tự + phím (Q W E, ulti R, phụ D F) — như combos::ability_bar (Rust)
function isHidden(a) {
    const id = txt(a, 'id');
    if (low(txt(a, 'behavior')).includes('hidden')) return true;
    const p = id.lastIndexOf('_empty');
    return p >= 0 && /^\d+$/.test(id.slice(p + 6));
}
function barKeys(crawl) {
    const list = (crawl && Array.isArray(crawl.abilities) ? crawl.abilities : []).filter(a => !isHidden(a));
    const out = new Map();
    const extra = ['D', 'F'];
    let slot = 0;
    list.forEach((a, i) => {
        let key;
        if (i === list.length - 1) key = 'R';
        else if (slot < 3) key = ['Q', 'W', 'E'][slot++];
        else key = extra.length ? extra.shift() : '';
        out.set(txt(a, 'id'), key);
    });
    return out;
}

/** danh mục skill của 1 hero: [{id, name, icon, keys, scepter, shard, cd}] */
function catalogFrom(crawl, game, spells) {
    const bk = barKeys(crawl);
    const out = [];
    for (const a of (crawl && Array.isArray(crawl.abilities) ? crawl.abilities : [])) {
        const id = txt(a, 'id');
        if (!id || skipAbility(id, txt(a, 'behavior'))) continue;
        const g = (game && game[id]) || null;
        const flag = k => txt(g, k) === '1';
        const orb = spells && spells[id] ? txt(spells[id], 'keys') : '';
        const k = bk.get(id);
        const keys = orb || (k ? k : txt(g, 'HotKeyOverride'));
        out.push({ id, name: txt(a, 'name'), icon: `abilities/${id}.png`, keys, scepter: flag('IsGrantedByScepter'), shard: flag('IsGrantedByShard'), cd: hasCooldown(a.cooldown == null ? null : a.cooldown) });
    }
    return out;
}

/** skill người chơi đã chọn (skillList[heroKey]); chưa chọn -> mọi skill có hồi chiêu */
function selected(skillList, heroKey, cat) {
    const all = cat.map(x => x.id);
    const a = skillList && typeof skillList === 'object' ? skillList[heroKey] : undefined;
    if (Array.isArray(a)) return a.filter(x => typeof x === 'string' && all.includes(x));
    return cat.filter(x => x.cd === true).map(x => x.id);
}

/** skill đang hiện: đã chọn + (Aghanim / Shard: chỉ khi đã có).
 *  agha (17/12): kỹ năng gậy xanh / Shard CÓ HỒI CHIÊU vừa có mà người chơi đã tự chọn danh sách riêng -> TỰ THÊM (trừ khi họ đã bỏ tích, optOut);
 *  gắn nhãn 'scepter' | 'shard' (kỹ năng được cho hoặc được nâng khi đã có) + dòng cách dùng {vi, en} trong captionSec giây đầu. */
function visible(cat, sel, scepter, shard, agha) {
    const out = [];
    const ids = sel.slice();
    if (agha && agha.auto) for (const x of cat) {
        if (ids.includes(x.id) || !x.cd || (agha.optOut || []).includes(x.id)) continue;
        if ((x.scepter && scepter) || (x.shard && shard)) ids.push(x.id);
    }
    for (const id of ids) {
        const x = cat.find(c => c.id === id);
        if (!x) continue;
        if ((x.scepter && !scepter) || (x.shard && !shard)) continue;
        const it = { id: x.id, name: x.name, icon: x.icon, keys: x.keys };
        if (agha) {
            const kind = x.scepter ? 'scepter' : x.shard ? 'shard'
                : (scepter && (agha.up.scepter || []).includes(x.id)) ? 'scepter' : (shard && (agha.up.shard || []).includes(x.id)) ? 'shard' : '';
            if (kind) {
                it.agha = kind;
                const u = agha.use && agha.use[x.id];
                if (u && agha.fresh && agha.fresh[kind]) it.use = { vi: u.vi || '', en: u.en || '' };
            }
        }
        out.push(it);
    }
    return out;
}

/** skill CHƯA DÙNG ĐƯỢC: chưa nâng (cấp 0 trên thanh), hoặc skill tổ hợp orb (Invoker: "Q Q E") mà 1 orb trong đó còn cấp 0.
 *  bar: [[id, hồi, cấp]] — orb = skill trên thanh có phím Q/W/E theo barKeys (Invoker: quas/wex/exort). */
function lockedIds(vis, bar) {
    const lv = new Map(bar.filter(b => typeof b[2] === 'number').map(b => [b[0], b[2]]));
    if (!lv.size) return [];
    const orbOf = {};
    for (const x of vis) if (/^[QWER]$/.test(x.keys) && lv.has(x.id)) orbOf[x.keys] = x.id;
    const out = [];
    for (const x of vis) {
        if (lv.has(x.id)) { if (lv.get(x.id) === 0) out.push(x.id); continue; }
        const orbs = String(x.keys || '').split(/\s+/).filter(k => /^[QWE]$/.test(k));
        if (orbs.length >= 2) {
            const need = orbs.map(k => orbOf[k] || null);
            if (need.some(id => id && lv.get(id) === 0)) out.push(x.id);
        }
    }
    return out;
}

/** hồi chiêu theo thời gian trận (map.game_time): skill rời thanh vẫn đếm tiếp từ mốc đã nhớ */
class Tracker {
    constructor() { this.ends = new Map(); this.now = 0; this.paused = false; this.sent = new Map(); this.sentPaused = false; }
    observe(bar, gameTime, paused) {
        // 14/12: giờ trận lùi (trận mới cùng hero / Hero Demo làm lại) -> mốc cũ thành hồi chiêu "rất lớn" -> bỏ hết
        if (gameTime + 2 < this.now) { this.ends.clear(); this.sent = new Map(); }
        this.now = gameTime;
        this.paused = paused;
        for (const [id, cd, lv] of bar) {
            if (lv === 0) { this.ends.delete(id); continue; } // chưa nâng: không có hồi chiêu
            this.ends.set(id, gameTime + Math.max(cd, 0));
        }
    }
    left(id) { return this.ends.has(id) ? Math.max(this.ends.get(id) - this.now, 0) : 0; }
    effEnd(id) { const l = this.left(id); return l > 0 ? this.now + l : 0; }
    /** cần gửi lại? mốc kết thúc đổi > 1.5s, bắt đầu / hết hồi, tạm dừng đổi */
    due(ids) {
        let d = this.paused !== this.sentPaused;
        for (const id of ids) {
            const e = this.effEnd(id);
            const p = this.sent.has(id) ? this.sent.get(id) : 0;
            if ((e === 0) !== (p === 0) || (e > 0 && Math.abs(e - p) > 1.5)) d = true;
        }
        return d;
    }
    markSent(ids) { this.sent = new Map(ids.map(id => [id, this.effEnd(id)])); this.sentPaused = this.paused; }
    cdMap(ids) { const o = {}; for (const id of ids) if (this.left(id) > 0) o[id] = r1(this.left(id)); return o; }
}

function create() {
    let host = null;
    let gameCache = { dir: null, abilities: null };
    const blank = () => ({ hero: 0, key: '', cat: [], tr: new Tracker(), sig: '', lockSig: '', match: '', last: null, dirty: false, aghaAt: { scepter: null, shard: null }, saved: false, listSig: null });
    let useCache;
    const aghaUse = () => (useCache === undefined ? (useCache = host.data('knowledge/aghanim-use.json') || null) : useCache);
    function captionSec() { const r = host.data('knowledge/rules/agha-tips.json'); return r && typeof r.panelCaptionSec === 'number' ? r.panelCaptionSec : 180; }
    const kvGet = k => { try { return host.kv ? host.kv.get(k) : null; } catch (e) { return null; } };
    const kvSet = (k, v) => { try { if (host.kv) host.kv.set(k, v); } catch (e) { /* bỏ qua */ } };
    function optOut(key) { const o = kvGet('optOut'); return o && Array.isArray(o[key]) ? o[key] : []; }
    /** vừa lưu lựa chọn (dirty): kỹ năng gậy xanh / Shard KHÔNG có trong danh sách mới = người chơi bỏ tích -> nhớ, không tự thêm lại */
    function learnOptOut(key, cat, list) {
        if (!key || !Array.isArray(list)) return;
        const o = kvGet('optOut') || {};
        const cur = new Set(Array.isArray(o[key]) ? o[key] : []);
        for (const x of cat) if (x.scepter || x.shard) { if (list.includes(x.id)) cur.delete(x.id); else cur.add(x.id); }
        o[key] = [...cur];
        kvSet('optOut', o);
    }
    function aghaCtx(key, gt, scepter, shard, custom) {
        const U = aghaUse();
        const h = U && U.heroes && U.heroes[key];
        const sec = captionSec();
        for (const [k, on] of [['scepter', scepter], ['shard', shard]]) {
            if (on && st.aghaAt[k] == null) st.aghaAt[k] = gt;
            if (!on) st.aghaAt[k] = null;
        }
        return {
            auto: !!custom, optOut: custom ? optOut(key) : [],
            up: { scepter: (h && h.scepter && h.scepter.abilities) || [], shard: (h && h.shard && h.shard.abilities) || [] },
            use: (U && U.abilities) || {},
            fresh: { scepter: st.aghaAt.scepter != null && gt - st.aghaAt.scepter < sec, shard: st.aghaAt.shard != null && gt - st.aghaAt.shard < sec },
        };
    }
    let st = blank();

    function gameAbilities() {
        const cur = host.data('game/current.json');
        const dir = cur && (typeof cur.dir === 'string' || typeof cur.dir === 'number') ? String(cur.dir) : '';
        if (!dir) return null;
        if (gameCache.dir !== dir) gameCache = { dir, abilities: host.data('game/' + dir + '/abilities.json') };
        return gameCache.abilities;
    }
    function loadCatalog(heroId) {
        if (!Number.isInteger(heroId) || heroId <= 0) return ['', []];
        const crawl = host.data('crawl/heroes/' + heroId + '.json');
        const key = crawl && crawl.hero ? txt(crawl.hero, 'name') : '';
        const combos = key && /^[A-Za-z0-9_]+$/.test(key) ? host.data('knowledge/combos/' + key + '.json') : null;
        return [key, catalogFrom(crawl, gameAbilities(), combos && combos.spells)];
    }
    function ensure(heroId) {
        if (st.hero !== heroId) {
            const [key, cat] = loadCatalog(heroId);
            st = blank();
            st.hero = heroId; st.key = key; st.cat = cat;
        }
    }

    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            const hid = Number.isInteger(a.heroId) ? a.heroId : 0;
            switch (method) {
                case 'load': if (hid > 0) ensure(hid); return { heroKey: st.key, n: st.cat.length };
                case 'catalog': {
                    const [key, cat] = hid === st.hero && hid > 0 ? [st.key, st.cat] : loadCatalog(hid);
                    const sel = selected(a.skillList, key, cat);
                    // danh sách riêng: kỹ năng gậy xanh / Shard có hồi chiêu mà chưa bỏ tích -> hiện ĐÃ TÍCH (tự thêm khi có)
                    if (a.skillList && Array.isArray(a.skillList[key])) { const oo = optOut(key); for (const x of cat) if ((x.scepter || x.shard) && x.cd && !oo.includes(x.id) && !sel.includes(x.id)) sel.push(x.id); }
                    return { heroId: hid, heroKey: key, items: cat.map(x => Object.assign({}, x, { selected: sel.includes(x.id) })) };
                }
                case 'tick': {
                    if (hid <= 0) return { emit: false };
                    ensure(hid);
                    const gt = typeof a.gameTime === 'number' ? a.gameTime : 0;
                    // trận mới (matchId đổi) cùng hero: bỏ mốc hồi chiêu của trận trước
                    const mid = typeof a.matchId === 'string' ? a.matchId : '';
                    if (mid && mid !== st.match) { if (st.match) { st.tr = new Tracker(); st.dirty = true; } st.match = mid; }
                    const bar = (Array.isArray(a.bar) ? a.bar : []).filter(b => Array.isArray(b) && typeof b[0] === 'string')
                        .map(b => [normId(b[0]), typeof b[1] === 'number' ? b[1] : 0, typeof b[2] === 'number' ? b[2] : undefined]);
                    st.tr.observe(bar, gt, !!a.paused);
                    const custom = !!(a.skillList && Array.isArray(a.skillList[st.key]));
                    // chỉ học khi danh sách CỦA HERO NÀY vừa đổi (lưu lựa chọn hero khác không tính là bỏ tích)
                    const listSig = custom ? JSON.stringify(a.skillList[st.key]) : '';
                    if (st.saved && custom && st.listSig != null && listSig !== st.listSig) learnOptOut(st.key, st.cat, a.skillList[st.key]);
                    st.saved = false;
                    st.listSig = listSig;
                    const vis = visible(st.cat, selected(a.skillList, st.key, st.cat), !!a.scepter, !!a.shard, aghaCtx(st.key, gt, !!a.scepter, !!a.shard, custom));
                    const locked = lockedIds(vis, bar);
                    const ids = vis.map(x => x.id).filter(id => !locked.includes(id));
                    const sig = JSON.stringify(vis);
                    const lockSig = locked.join(',');
                    const structural = sig !== st.sig || st.dirty || lockSig !== st.lockSig;
                    if (!structural && !st.tr.due(ids)) return { emit: false };
                    st.tr.markSent(ids);
                    st.sig = sig;
                    st.lockSig = lockSig;
                    st.dirty = false;
                    const payload = vis.length ? { heroId: hid, heroKey: st.key, items: vis, cd: st.tr.cdMap(ids), locked, paused: !!a.paused } : null;
                    st.last = payload;
                    return { emit: true, payload };
                }
                case 'dirty': st.dirty = true; st.saved = true; return true;
                case 'current': return st.last;
                case 'reset': { const had = st.last != null; st = blank(); return { had }; }
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create, lockedIds, skipAbility, hasCooldown, normId, catalogFrom, selected, visible, Tracker, barKeys };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
