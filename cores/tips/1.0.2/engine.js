// CORE "tips" — bộ máy tip (thông dịch luật knowledge/tips/rules/*.json). ĐÂY LÀ BẢN DUY NHẤT:
// app chạy file này trong QuickJS (src-tauri/src/cores.rs), công cụ node (tools/tips/*.js) require cùng file.
// Không đọc file / mạng: dữ liệu do host đưa vào (docs/CORE-API.md).
(function (G) {
'use strict';

const SCHEMA = 1;
const CATEGORIES = ['danger', 'timing', 'item', 'roster', 'lane', 'teamfight', 'farm', 'hero', 'general'];
const LEVELS = ['beginner', 'intermediate', 'advanced'];
const PHASES = ['lane', 'mid', 'late'];
const PANELS = ['top', 'bottom', 'left', 'mini', 'auto', 'none'];
const HUB_ICONS = ['lane', 'losing', 'combo', 'prompt', 'rune', 'neutral', 'item', 'warn', 'fight', 'farm', 'train', 'timers'];
const CONDS = ['all', 'any', 'not', 'clock', 'level_up', 'level_ge', 'item_bought', 'item_has', 'item_missing', 'gold_ge', 'gold_lt',
    'gold_lt_buyback', 'hp_lt', 'mana_lt', 'alive', 'death', 'respawn', 'enemy_has', 'ally_has', 'my_hero', 'kill_streak_ge',
    'deaths_ge', 'daytime', 'can_buy_next', 'can_buy_part', 'next_missing_le', 'lh_per_min_lt', 'buyback_ready', 'no_fight_within',
    'my_trait', 'my_role', 'lane_enemy_has', 'lane_unset', 'item_lost', 'item_missing_for', 'team_won',
    'deaths_in', 'deaths_total', 'survival_pick', 'skill_point'];

const catRank = c => { const i = CATEGORIES.indexOf(c); return i < 0 ? 1 : CATEGORIES.length - i; };
const phaseAt = clock => clock < 600 ? 'lane' : clock < 1500 ? 'mid' : 'late';
const strs = v => typeof v === 'string' ? [v.replace(/^item_/, '')] : Array.isArray(v) ? v.filter(x => typeof x === 'string').map(s => s.replace(/^item_/, '')) : [];

function sel(v) {
    const s = { heroes: [], traits: [], min: 1 };
    if (typeof v === 'string' || Array.isArray(v)) s.heroes = strs(v);
    else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
            if (k === 'hero' || k === 'heroes') s.heroes = strs(x);
            else if (k === 'trait' || k === 'traits') s.traits = strs(x);
            else if (k === 'min') s.min = Math.max(1, Number(x) || 1);
            else throw new Error('enemy_has.' + k);
        }
    } else throw new Error('enemy_has');
    if (!s.heroes.length && !s.traits.length) throw new Error('enemy_has(empty)');
    return s;
}

function parseCond(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('trigger');
    const keys = Object.keys(v);
    if (keys.length > 1) return { t: 'all', v: keys.map(k => parseCond({ [k]: v[k] })) };
    if (!keys.length) throw new Error('trigger(empty)');
    const k = keys[0], x = v[k];
    const num = () => { if (typeof x !== 'number') throw new Error(k); return x; };
    const list = () => { if (!Array.isArray(x)) throw new Error(k); return x.map(parseCond); };
    switch (k) {
        case 'all': case 'any': return { t: k, v: list() };
        case 'not': return { t: 'not', v: parseCond(x) };
        case 'clock': {
            if (!x || typeof x !== 'object') throw new Error('clock');
            for (const kk of Object.keys(x)) if (!['at', 'from', 'to', 'every', 'offset', 'window'].includes(kk)) throw new Error('clock.' + kk);
            const g = n => (typeof x[n] === 'number' ? x[n] : null);
            return { t: 'clock', at: g('at'), from: g('from'), to: g('to'), every: g('every'), offset: g('offset') || 0, window: g('window') == null ? 10 : g('window') };
        }
        case 'level_up': return { t: k, n: Number.isInteger(x) ? x : null };
        case 'level_ge': case 'kill_streak_ge': case 'deaths_ge': if (!Number.isInteger(x)) throw new Error(k); return { t: k, n: x };
        case 'deaths_total': if (!Number.isInteger(x)) throw new Error('deaths_ge'); return { t: 'deaths_ge', n: x };
        case 'deaths_in': { if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error(k); return { t: k, n: Number.isInteger(x.n) && x.n >= 0 ? x.n : 2, secs: typeof x.secs === 'number' ? x.secs : 300 }; }
        case 'survival_pick': return { t: k, b: x !== false };
        case 'skill_point': return { t: k, b: x !== false };
        case 'item_bought': case 'item_has': case 'item_missing': case 'my_hero': return { t: k, l: strs(x) };
        case 'gold_ge': case 'gold_lt': case 'hp_lt': case 'mana_lt': case 'next_missing_le': case 'lh_per_min_lt': case 'no_fight_within': return { t: k, n: num() };
        case 'gold_lt_buyback': case 'death': case 'respawn': case 'can_buy_next': case 'buyback_ready': return { t: k };
        case 'can_buy_part': return { t: k, n: typeof x === 'number' ? x : 400 };
        case 'alive': case 'daytime': return { t: k, b: x !== false };
        case 'enemy_has': case 'ally_has': case 'lane_enemy_has': return { t: k, s: sel(x) };
        case 'my_trait': case 'item_lost': return { t: k, l: strs(x) };
        case 'my_role': return { t: k, l: strs(x).map(r => r.toLowerCase()) };
        case 'lane_unset': return { t: k, b: x !== false };
        case 'item_missing_for': {
            if (!x || typeof x !== 'object') throw new Error(k);
            return { t: k, l: strs(x.items), secs: typeof x.secs === 'number' ? x.secs : 30, window: typeof x.window === 'number' ? x.window : 10 };
        }
        case 'team_won': {
            if (!x || typeof x !== 'object') throw new Error(k);
            return { t: k, kills: Number.isInteger(x.kills) ? x.kills : 3, secs: typeof x.secs === 'number' ? x.secs : 20, maxLost: Number.isInteger(x.maxLost) ? x.maxLost : 1 };
        }
        default: throw new Error(k);
    }
}

function isEdge(c) {
    switch (c.t) {
        case 'level_up': case 'item_bought': case 'item_lost': case 'death': case 'respawn': return true;
        case 'item_missing_for': return c.window <= 30;
        case 'clock': return (c.at != null || c.every != null) && c.window <= 30;
        case 'all': return c.v.some(isEdge);
        case 'any': return c.v.length > 0 && c.v.every(isEdge);
        default: return false;
    }
}
const clockOnly = c => c.t === 'clock' || (c.t === 'all' && c.v.length > 0 && c.v.every(clockOnly));
function enemySels(c, out) { if (c.t === 'enemy_has' || c.t === 'lane_enemy_has') out.push(c.s); else if (c.t === 'all') c.v.forEach(x => enemySels(x, out)); return out; }

// ---------- thuộc tính hero ----------
class Traits {
    constructor(doc) {
        this.heroes = new Map();
        // thuộc tính máy đoán (`review`) CHƯA dùng cho luật
        for (const [k, h] of Object.entries((doc && doc.heroes) || {})) { const rv = new Set(strs(h.review)); this.heroes.set(k, { name: h.name || k, traits: new Set(strs(h.traits).filter(t => !rv.has(t))) }); }
        this.labels = (doc && doc.traitLabels) || {};
    }
    name(k) { const h = this.heroes.get(k); return h ? h.name : k.replace(/_/g, ' '); }
    has(k, t) { const h = this.heroes.get(k); return !!(h && h.traits.has(t)); }
    matching(s, pool) { return pool.filter(k => s.heroes.includes(k) || s.traits.some(t => this.has(k, t))); }
}

// ctx: { role, lastSeen: Map(item -> clock), scoreHist: [[clock, ta, tb]] } — như Eval (Rust)
function missingFor(t, ctx, l) {
    if (l.some(i => t.items.has(i))) return 0;
    let last = -Infinity;
    for (const i of l) if (ctx.lastSeen && ctx.lastSeen.has(i)) last = Math.max(last, ctx.lastSeen.get(i));
    return Number.isFinite(last) ? t.clock - last : Infinity;
}
function fightDelta(t, ctx, secs) {
    if (t.teamScore == null || t.enemyScore == null) return [0, 0];
    const b = (ctx.scoreHist || []).find(x => t.clock - x[0] <= secs);
    const base = b ? [b[1], b[2]] : [t.teamScore, t.enemyScore];
    return [t.teamScore - base[0], t.enemyScore - base[1]];
}
function evalCond(c, t, p, traits, matched, ctx) {
    ctx = ctx || {};
    switch (c.t) {
        case 'all': return c.v.every(x => evalCond(x, t, p, traits, matched, ctx));
        case 'any': return c.v.some(x => evalCond(x, t, p, traits, matched, ctx));
        case 'not': { const keep = matched.length; const r = !evalCond(c.v, t, p, traits, matched, ctx); matched.length = keep; return r; }
        case 'clock': {
            const x = t.clock;
            if (c.from != null && x < c.from) return false;
            if (c.to != null && x >= c.to) return false;
            if (c.at != null) return x >= c.at && x < c.at + c.window;
            if (c.every != null && c.every > 0) { const r = (((x - c.offset) % c.every) + c.every) % c.every; return r < c.window; }
            return true;
        }
        case 'level_up': return t.level > p.level && p.level > 0 && (c.n == null || (t.level >= c.n && p.level < c.n));
        case 'level_ge': return t.level >= c.n;
        case 'item_bought': return c.l.some(i => t.items.has(i) && !p.items.has(i));
        case 'item_has': return c.l.some(i => t.items.has(i));
        case 'item_missing': return !c.l.some(i => t.items.has(i));
        case 'gold_ge': return t.gold >= c.n;
        case 'gold_lt': return t.gold < c.n;
        case 'gold_lt_buyback': return t.buybackCost != null && t.buybackCost > 0 && t.gold < t.buybackCost;
        case 'hp_lt': return t.hp < c.n;
        case 'mana_lt': return t.mana < c.n;
        case 'alive': return t.alive === c.b;
        case 'death': return p.alive && !t.alive;
        case 'respawn': return !p.alive && t.alive;
        case 'enemy_has': {
            const m = traits.matching(c.s, t.enemies);
            const ok = m.length >= c.s.min;
            if (ok) m.forEach(k => { if (!matched.includes(k)) matched.push(k); });
            return ok;
        }
        case 'ally_has': return traits.matching(c.s, t.allies).length >= c.s.min;
        case 'my_hero': return c.l.includes(t.myHero);
        case 'kill_streak_ge': return t.killStreak >= c.n;
        case 'deaths_ge': return t.deaths >= c.n;
        case 'deaths_in': return (ctx.deaths || []).filter(d => t.clock - d <= c.secs).length >= c.n;
        case 'survival_pick': return !!ctx.survival === c.b;
        case 'skill_point': return !!t.skill === c.b;
        case 'daytime': return t.daytime === c.b;
        case 'can_buy_next': return !!(t.nextItem && t.nextItem.cost > 0 && t.gold >= t.nextItem.cost);
        case 'can_buy_part': return !!bestPart(t.nextItem, t.gold, c.n);
        case 'next_missing_le': return !!(t.nextItem && t.nextItem.cost - t.gold > 0 && t.nextItem.cost - t.gold <= c.n);
        case 'lh_per_min_lt': return t.clock >= 60 && t.lastHits / (t.clock / 60) < c.n;
        case 'buyback_ready': return t.buybackCost != null && t.buybackCost > 0 && t.gold >= t.buybackCost && (t.buybackCd == null || t.buybackCd <= 0);
        case 'no_fight_within': return t.clock - p.fightClock >= c.n;
        case 'my_trait': return c.l.some(x => traits.has(t.myHero, x));
        case 'my_role': return !!ctx.role && ctx.role !== 'all' && c.l.includes(ctx.role);
        case 'lane_enemy_has': {
            const pool = (t.laneEnemies && t.laneEnemies.length) ? t.laneEnemies : t.enemies;
            const m = traits.matching(c.s, pool);
            const ok = m.length >= c.s.min;
            if (ok) m.forEach(k => { if (!matched.includes(k)) matched.push(k); });
            return ok;
        }
        case 'lane_unset': return (!t.laneEnemies || !t.laneEnemies.length) === c.b;
        case 'item_lost': return c.l.some(i => p.items.has(i) && !t.items.has(i));
        case 'item_missing_for': { const m = missingFor(t, ctx, c.l); return Number.isFinite(m) && m >= c.secs && m < c.secs + c.window; }
        case 'team_won': { const [k, l] = fightDelta(t, ctx, c.secs); return k >= c.kills && l <= c.maxLost; }
        default: return false;
    }
}

// Lý do khớp (ghi trận / đánh giá): các điều kiện lá đã đúng kèm giá trị thực tế — như Eval::why (Rust cũ)
function whyOf(c, t, p, traits, matched, ctx, out) {
    ctx = ctx || {};
    const n0 = x => String(Math.round(x));
    const deathsIn = secs => (ctx.deaths || []).filter(d => t.clock - d <= secs).length;
    switch (c.t) {
        case 'all': c.v.forEach(x => whyOf(x, t, p, traits, matched, ctx, out)); break;
        case 'any': { const f = c.v.find(x => evalCond(x, t, p, traits, [], ctx)); if (f) whyOf(f, t, p, traits, matched, ctx, out); break; }
        case 'not': out.push('not(...)'); break;
        case 'clock': out.push('clock=' + n0(t.clock)); break;
        case 'level_up': case 'level_ge': out.push('level=' + t.level); break;
        case 'item_bought': case 'item_has': out.push('item:' + c.l.filter(i => t.items.has(i)).join('|')); break;
        case 'item_missing': out.push('missing:' + c.l.join('|')); break;
        case 'gold_ge': case 'gold_lt': out.push(`gold=${n0(t.gold)} (mốc ${n0(c.n)})`); break;
        case 'gold_lt_buyback': case 'buyback_ready': out.push(`gold=${n0(t.gold)} buyback=${n0(t.buybackCost || 0)}`); break;
        case 'hp_lt': out.push(`hp=${n0(t.hp)}% (<${n0(c.n)}%)`); break;
        case 'mana_lt': out.push(`mana=${n0(t.mana)}% (<${n0(c.n)}%)`); break;
        case 'alive': out.push('alive=' + c.b); break;
        case 'death': out.push('vừa chết'); break;
        case 'respawn': out.push('vừa hồi sinh'); break;
        case 'enemy_has': out.push('địch:' + matched.join('|')); break;
        case 'ally_has': out.push('đồng đội khớp'); break;
        case 'my_hero': out.push('hero=' + t.myHero); break;
        case 'kill_streak_ge': out.push('streak=' + t.killStreak); break;
        case 'deaths_ge': out.push('deaths=' + t.deaths); break;
        case 'deaths_in': out.push(`chết ${deathsIn(c.secs)} lần/${n0(c.secs)}s`); break;
        case 'survival_pick': out.push('đồ sống sót=' + (ctx.survival ? ctx.survival[1] : '-')); break;
        case 'skill_point': out.push(`level=${t.level} điểm chưa cộng=${t.skill ? t.skill.unspent : 0} → ${t.skill ? t.skill.name : '-'}`); break;
        case 'daytime': out.push('daytime=' + c.b); break;
        case 'can_buy_next': case 'next_missing_le': out.push(`gold=${n0(t.gold)} cost=${n0(t.nextItem ? t.nextItem.cost : 0)} (${t.nextItem ? t.nextItem.key : ''})`); break;
        case 'can_buy_part': { const pt = bestPart(t.nextItem, t.gold, c.n); out.push(`gold=${n0(t.gold)} part ${pt ? pt.key + '=' + n0(pt.cost) : ''}`); break; }
        case 'lh_per_min_lt': out.push(`lh=${t.lastHits} (${(t.lastHits / Math.max(1, t.clock / 60)).toFixed(1)}/phút < ${c.n})`); break;
        case 'no_fight_within': { const since = t.clock - p.fightClock; out.push(Number.isFinite(since) ? `không kill/assist ${n0(since)}s (≥${c.n}s)` : 'chưa có kill/assist'); break; }
        case 'my_trait': out.push('trait:' + c.l.join('|')); break;
        case 'my_role': out.push('role=' + (ctx.role || '')); break;
        case 'lane_enemy_has': out.push('lane:' + matched.join('|') + ((t.laneEnemies && t.laneEnemies.length) ? '' : ' (đoán)')); break;
        case 'lane_unset': out.push('lane chọn=' + ((t.laneEnemies || []).length)); break;
        case 'item_lost': out.push('mất:' + c.l.join('|')); break;
        case 'item_missing_for': out.push(`thiếu ${c.l.join('|')} đã ${n0(Math.min(9999, missingFor(t, ctx, c.l)))}s`); break;
        case 'team_won': { const [k, l] = fightDelta(t, ctx, c.secs); out.push(`giết ${k} / mất ${l} trong ${n0(c.secs)}s`); break; }
        default: break;
    }
    return out;
}

// ---------- luật ----------
const lower = v => strs(v).map(s => s.toLowerCase());

function parseRule(r, defaults, source) {
    const get = k => (r[k] !== undefined ? r[k] : defaults[k]);
    const id = typeof r.id === 'string' ? r.id : '';
    if (!id) throw Object.assign(new Error('id'), { id: source + ':?' });
    const text = String(get('text') || '').trim();
    if (!text) throw Object.assign(new Error('text'), { id });
    const category = get('category') || 'general';
    if (!CATEGORIES.includes(category)) throw Object.assign(new Error('category:' + category), { id });
    const panel = get('panel') || 'auto';
    if (!PANELS.includes(panel)) throw Object.assign(new Error('panel:' + panel), { id });
    let trigger = null;
    const tv = get('trigger');
    if (tv != null) { try { trigger = parseCond(tv); } catch (e) { throw Object.assign(new Error('trigger:' + e.message), { id }); } }
    const pick = (a, b) => lower(get(a) !== undefined ? get(a) : get(b));
    const filler = !trigger;
    const ttl = Number.isInteger(get('ttl')) && get('ttl') >= 0 ? get('ttl') : 8000;
    return {
        id, category, panel, trigger, text, source,
        levels: pick('levels', 'level'), roles: pick('roles', 'role'), heroes: pick('heroes', 'hero'), phase: pick('phase', 'phases'),
        say: typeof get('say') === 'string' ? get('say') : null,
        detail: typeof get('detail') === 'string' ? get('detail') : null,
        hub: typeof get('hub') === 'string' ? get('hub') : null,
        priority: Number.isInteger(get('priority')) ? get('priority') : 30,
        cooldown: typeof get('cooldown') === 'number' ? get('cooldown') : (filler ? 0 : 300),
        once: typeof get('once') === 'boolean' ? get('once') : filler,
        ttl: Math.min(30000, Math.max(2000, ttl)),
        mutex: strs(get('mutex')),
        mutexSecs: typeof get('mutexSecs') === 'number' ? get('mutexSecs') : 30,
        perDeath: get('perDeath') === true,
        until: typeof get('until') === 'number' ? get('until') : null,
        modes: pick('modes', 'mode'),
        perLevel: get('perLevel') === true,
        urgent: get('urgent') === true,
    };
}
const score = r => catRank(r.category) * 100 + Math.min(99, Math.max(0, r.priority));

function shortOf(full) {
    const words = s => s.split(/\s+/).filter(Boolean).length;
    if (words(full) <= 15) return full;
    for (const sep of ['. ', '; ']) {
        const i = full.indexOf(sep);
        if (i >= 0) { const first = full.slice(0, i).trim(); if (words(first) >= 4 && words(first) <= 16) return first; }
    }
    return full;
}

class RuleSet {
    constructor(docs, traits) {
        this.rules = []; this.unknown = []; this.traits = traits || new Traits(null); this.survival = [];
        const seen = new Set();
        for (const [name, d] of docs) {
            const schema = Number.isInteger(d.schema) ? d.schema : 1;
            if (schema > SCHEMA) { this.unknown.push({ file: name, why: 'schema:' + schema }); continue; }
            const defaults = d.defaults || {};
            for (const r of (Array.isArray(d.rules) ? d.rules : [])) {
                try {
                    const rule = parseRule(r, defaults, name);
                    if (seen.has(rule.id)) this.unknown.push({ file: name, id: rule.id, why: 'duplicate' });
                    else { seen.add(rule.id); this.rules.push(rule); }
                } catch (e) { this.unknown.push({ file: name, id: e.id, why: e.message }); }
            }
        }
    }
    addHeroTips(key, doc) {
        ((doc && doc.tips) || []).forEach((t, i) => {
            const full = String(t.text || '').trim();
            if (!full) return;
            const short = typeof t.short === 'string' ? t.short : shortOf(full);
            this.rules.push({
                id: `hero.${key}.${i}`, category: 'hero', levels: LEVELS.includes(t.level) ? [t.level] : [], roles: [], heroes: [key],
                phase: PHASES.includes(t.phase) ? [t.phase] : [], trigger: null, text: short, say: null, detail: short === full ? null : full,
                panel: 'auto', hub: 'combo', priority: 40, cooldown: 0, once: true, ttl: 10000, source: `tips/${key}.json`,
            });
        });
    }
}

// knowledge/rules/survival-items.json → [{ sel, items: [[key, tên]] }] — như parse_survival (Rust)
function parseSurvival(v) {
    return ((v && Array.isArray(v.entries)) ? v.entries : []).map(e => {
        const g = (a, b) => strs(e[a] !== undefined ? e[a] : e[b]);
        const s = { heroes: g('heroes', 'hero'), traits: g('traits', 'trait'), min: 1 };
        const items = (Array.isArray(e.items) ? e.items : []).filter(p => Array.isArray(p) && typeof p[0] === 'string').map(p => [p[0].replace(/^item_/, ''), typeof p[1] === 'string' ? p[1] : '']);
        return (s.heroes.length || s.traits.length) && items.length ? { sel: s, items } : null;
    }).filter(Boolean);
}
// ---------- tick từ GSI ----------
const pct = (v, max) => (max > 0 ? Math.min(100, Math.max(0, v / max * 100)) : 100);
function abilitiesOf(s) { return Object.values(s.abilities || {}).filter(a => a && typeof a.name === 'string').map(a => [a.name, Number.isInteger(a.level) ? a.level : 0]); }
// opt: { demo, mode } — do HOST quyết định (khớp chế độ / Hero Demo nằm ở host, theo dữ liệu)
function tickFromGsi(s, opt) {
    opt = opt || {};
    const map = s.map || {}, hero = s.hero || {}, player = s.player || {};
    const items = new Set();
    for (const [k, x] of Object.entries(s.items || {})) {
        if (!(k.startsWith('slot') || k.startsWith('stash') || k.startsWith('neutral') || k === 'teleport0')) continue;
        const n = x && x.name;
        if (n && n !== 'empty') items.add(n.replace(/^item_/, ''));
    }
    const f = (o, k) => (typeof o[k] === 'number' ? o[k] : null);
    return {
        clock: f(map, 'clock_time') ?? 0,
        inProgress: map.game_state === 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS',
        demo: !!opt.demo,
        alive: typeof hero.alive === 'boolean' ? hero.alive : true,
        level: Number.isInteger(hero.level) ? hero.level : 0,
        gold: f(player, 'gold') ?? 0,
        buybackCost: f(hero, 'buyback_cost'),
        hp: pct(f(hero, 'health') ?? 0, f(hero, 'max_health') ?? 0),
        mana: pct(f(hero, 'mana') ?? 0, f(hero, 'max_mana') ?? 0),
        items,
        killStreak: Number.isInteger(player.kill_streak) ? player.kill_streak : 0,
        deaths: Number.isInteger(player.deaths) ? player.deaths : 0,
        daytime: typeof map.daytime === 'boolean' ? map.daytime : null,
        lastHits: Number.isInteger(player.last_hits) ? player.last_hits : 0,
        kills: Number.isInteger(player.kills) ? player.kills : 0,
        assists: Number.isInteger(player.assists) ? player.assists : 0,
        buybackCd: f(hero, 'buyback_cooldown'),
        nextItem: null,
        myHero: '', enemies: [], allies: [], laneEnemies: [],
        mode: String(opt.mode || ''), abilities: abilitiesOf(s), skill: null,
        teamScore: player.team_name === 'dire' ? f(map, 'dire_score') : player.team_name === 'radiant' ? f(map, 'radiant_score') : null,
        enemyScore: player.team_name === 'dire' ? f(map, 'radiant_score') : player.team_name === 'radiant' ? f(map, 'dire_score') : null,
    };
}

function prefsOf(o) {
    return {
        level: LEVELS.includes(o.level) ? o.level : 'beginner',
        role: (o.role || 'all').toLowerCase(),
        catsOff: new Set(o.catsOff || []),
        known: new Set(o.known || []),
        every: Math.max(60, o.every || 240),
        route: o.route || 'left',
        gap: typeof o.gap === 'number' ? Math.min(120, Math.max(0, o.gap)) : 25,
        minShow: typeof o.minShow === 'number' ? Math.min(60, Math.max(0, o.minShow)) : 8,
        catGap: typeof o.catGap === 'number' ? Math.min(600, Math.max(0, o.catGap)) : 60,
        fillerQueue: typeof o.fillerQueue === 'number' ? Math.min(600, Math.max(0, o.fillerQueue)) : 120,
        dangerGap: typeof o.dangerGap === 'number' ? Math.min(120, Math.max(0, o.dangerGap)) : 12,
        fillerQuiet: typeof o.fillerQuiet === 'number' ? Math.min(600, Math.max(0, o.fillerQuiet)) : 60,
        quietStreak: typeof o.quietStreak === 'number' ? Math.trunc(Math.min(20, Math.max(0, o.quietStreak))) : 2,
        quietStreakSecs: typeof o.quietStreakSecs === 'number' ? Math.min(1800, Math.max(0, o.quietStreakSecs)) : 300,
        muted: !!o.muted,
    };
}

// thành phần đắt nhất mua được ngay của món kế (chưa đủ tiền cả món, giá >= min) — như NextItem::best_part (Rust)
function bestPart(ni, gold, min) {
    if (!ni || !(ni.cost > 0) || gold >= ni.cost) return null;
    let best = null;
    for (const pt of ni.parts || []) if (pt.cost >= min && pt.cost <= gold && (!best || pt.cost > best.cost)) best = pt;
    return best;
}
// thành phần CHƯA CÓ của món (công thức item_recipe_<key> trong items.json) — như alerts::item_parts (Rust)
function itemParts(items, tooltips, key, inv) {
    const r = items && items['item_recipe_' + key];
    const req = r && r.ItemRequirements && r.ItemRequirements['01'];
    if (typeof req !== 'string') return [];
    const owned = [...inv];
    const out = [];
    for (const part of req.split(';').map(x => x.trim().replace(/^item_/, '')).filter(x => x && !x.includes('*'))) {
        const i = owned.indexOf(part);
        if (i >= 0) { owned.splice(i, 1); continue; }
        const it = items['item_' + part];
        const cost = it ? Number(it.ItemCost) || 0 : 0;
        if (cost <= 0) continue;
        out.push({ key: part, name: (tooltips && typeof tooltips['item_' + part] === 'string') ? tooltips['item_' + part] : part, cost });
    }
    return out.sort((a, b) => b.cost - a.cost);
}

// {enemy} {item} {cost} {missing} {part} {partCost} {gold} {buyback} {lh}
function fillVars(s, names, t) {
    if (!s || !s.includes('{')) return s;
    if (s.includes('{enemy}')) s = s.split('{enemy}').join(names && names.length ? names.slice(0, 2).join(', ') : 'địch');
    if (t) {
        const n = x => String(Math.round(Math.max(0, x)));
        if (t.nextItem) s = s.split('{item}').join(t.nextItem.name).split('{cost}').join(n(t.nextItem.cost)).split('{missing}').join(n(t.nextItem.cost - t.gold));
        const pt = bestPart(t.nextItem, t.gold, 0);
        if (pt) s = s.split('{part}').join(pt.name).split('{partCost}').join(n(pt.cost));
        s = s.split('{gold}').join(n(t.gold));
        if (t.buybackCost != null) s = s.split('{buyback}').join(n(t.buybackCost));
        if (t.skill) s = s.split('{skill}').join(t.skill.name).split('{slot}').join(t.skill.slot);
        if (t.clock >= 60) s = s.split('{lh}').join((t.lastHits / (t.clock / 60)).toFixed(1));
    }
    return s;
}

// ---------- bộ chọn ----------
class Engine {
    constructor(set) {
        this.set = set; this.prev = null; this.lastFire = new Map(); this.onceDone = new Set(); this.busy = new Map(); this.shownAt = new Map();
        this.pending = []; this.fillerNext = null; this.fillerTurn = 0; this.lastFiller = -Infinity; this.recent = []; this.lastCat = new Map();
        this.lastSeen = new Map(); this.scoreHist = []; this.lastDanger = -Infinity; this.deathClocks = []; this.lastFillerId = ''; this.fireLevel = new Map();
        this.blocked = []; this.blockedSeen = new Map();
    }
    // đầu trận mới: xoá trạng thái, giữ bộ luật
    reset() { Object.assign(this, new Engine(this.set)); }
    setRules(set) { this.set = set; this.pending = []; }
    takeBlocked() { const b = this.blocked; this.blocked = []; return b; }
    firedWithin(id, secs, clock) { return this.lastFire.has(id) && clock - this.lastFire.get(id) < secs; }
    // ghi 1 lần mỗi (luật, lý do) trong 60 giây
    noteBlocked(id, reason, clock, why) {
        const k = id + '|' + reason;
        if (this.blockedSeen.has(k) && clock - this.blockedSeen.get(k) < 60) return;
        this.blockedSeen.set(k, clock);
        this.blocked.push({ id, reason, clock, why });
    }
    // vì sao luật không được phép lúc này (null = được)
    denyReason(r, t, p) {
        if (p.known.has(r.id)) return 'đã biết';
        if (p.catsOff.has(r.category)) return 'tắt loại';
        if (r.once && this.onceDone.has(r.id)) return 'đã hiện (1 lần)';
        if (this.mutexHit(r, t.clock)) return 'trùng ý (vừa hiện tip tương tự)';
        if (this.onCooldown(r, t.clock) || this.levelDone(r, t)) return r.perDeath ? 'chờ lần chết mới' : 'cooldown';
        if (r.until != null && t.clock >= r.until) return 'quá giờ (until)';
        return null;
    }
    // luật hợp người chơi (chế độ / trình độ / vai trò / hero / giai đoạn) — không tính cooldown
    fits(r, t, p) {
        return this.modeOk(r, t)
            && (!r.levels.length || r.levels.includes(p.level))
            && (!r.roles.length || p.role === 'all' || r.roles.includes(p.role))
            && (!r.heroes.length || r.heroes.includes(t.myHero))
            && (!r.phase.length || r.phase.some(x => x === phaseAt(t.clock) || x === 'any'))
            && (r.until == null || t.clock < r.until);
    }
    // perDeath: cần 1 lần chết mới sau lần hiện trước (+ cách tối thiểu cooldown giây) — như Engine::on_cooldown (Rust)
    onCooldown(r, clock) {
        const d = this.deathClocks.length ? this.deathClocks[this.deathClocks.length - 1] : -Infinity;
        const grp = (r.mutex || []).filter(m => this.lastFire.has(m)).map(m => this.lastFire.get(m));
        if (!this.lastFire.has(r.id)) return !!r.perDeath && grp.some(x => x >= d);
        const l = this.lastFire.get(r.id);
        if (r.perDeath) {
            // 1 tip / lần chết cho cả nhóm mutex
            const lastGroup = Math.max(l, ...grp);
            return !(d > lastGroup) || (r.cooldown > 0 && clock - l < r.cooldown);
        }
        return (r.cooldown > 0 && clock - l < r.cooldown) || (r.cooldown <= 0 && !r.once && clock - l < 5);
    }
    fillerQuiet(t, p) {
        if (!t.alive) return true;
        const d = this.deathClocks[this.deathClocks.length - 1];
        const recent = d != null && t.clock - d < p.fillerQuiet;
        const streak = p.quietStreak > 0 && this.deathClocks.filter(c => t.clock - c <= p.quietStreakSecs).length >= p.quietStreak;
        return recent || streak || t.clock - this.lastDanger < p.fillerQuiet;
    }
    survivalPick(t) {
        const next = t.nextItem ? t.nextItem.key : '';
        for (const e of (this.set.survival || [])) {
            if (!this.set.traits.matching(e.sel, t.enemies || []).length) continue;
            const it = e.items.find(([k]) => !t.items.has(k) && k !== next);
            if (it) return [it[0], it[1] || it[0].replace(/_/g, ' ')];
        }
        return null;
    }
    mutexHit(r, clock) { return (r.mutex || []).some(m => this.lastFire.has(m) && clock - this.lastFire.get(m) < r.mutexSecs); }
    noteExternal(id, clock) { this.lastFire.set(id, clock); if (id.startsWith('danger')) this.lastDanger = clock; }
    modeOk(r, t) { return r.modes && r.modes.length ? r.modes.some(m => m === '*' || m === t.mode) : !t.mode; }
    levelDone(r, t) { return !!r.perLevel && this.fireLevel.has(r.id) && this.fireLevel.get(r.id) >= t.level; }
    allowed(r, t, p) {
        if (!this.modeOk(r, t) || this.levelDone(r, t)) return false;
        if (p.known.has(r.id) || p.catsOff.has(r.category)) return false;
        if (this.mutexHit(r, t.clock)) return false;
        if (r.levels.length && !r.levels.includes(p.level)) return false;
        if (r.roles.length && p.role !== 'all' && !r.roles.includes(p.role)) return false;
        if (r.heroes.length && !r.heroes.includes(t.myHero)) return false;
        if (r.phase.length && !r.phase.some(x => x === phaseAt(t.clock) || x === 'any')) return false;
        if (r.once && this.onceDone.has(r.id)) return false;
        if (r.until != null && t.clock >= r.until) return false;
        return !this.onCooldown(r, t.clock);
    }
    panelOf(r, p) { return r.panel === 'auto' ? p.route : r.panel; }
    step(t, p) {
        const ka = t.kills + t.assists;
        // MỞ APP GIỮA TRẬN (nhịp đầu sau mở app / reset, trận đang chạy): GSI cho tổng số lần chết (player.deaths) nhưng không cho
        // lúc nào -> ghi các lần chết trước đó ở "lâu rồi" (ngoài mọi cửa sổ chuỗi chết, trong cửa sổ cả trận); đang chết thì lần
        // cuối tính là vừa xong. Nhờ vậy "Chết lần đầu" không báo sai cho người đã chết nhiều lần trước khi mở app.
        if (!this.prev && t.inProgress && Number.isInteger(t.deaths) && t.deaths > this.deathClocks.length) {
            const n = t.deaths - this.deathClocks.length, recent = t.alive === false ? 1 : 0;
            for (let k = 0; k < n - recent; k++) this.deathClocks.push(t.clock - 1800);
            if (recent) this.deathClocks.push(t.clock);
        }
        const prev = Object.assign({}, this.prev || { alive: t.alive, level: t.level, items: new Set(t.items), fightClock: -Infinity, ka });
        const fightClock = ka > prev.ka ? t.clock : prev.fightClock;
        this.prev = { alive: t.alive, level: t.level, items: new Set(t.items), fightClock, ka };
        prev.fightClock = fightClock;
        if (t.inProgress && prev.alive && !t.alive) this.deathClocks.push(t.clock);
        for (const i of t.items) this.lastSeen.set(i, t.clock);
        if (t.teamScore != null && t.enemyScore != null) {
            const last = this.scoreHist[this.scoreHist.length - 1];
            if (!last || last[1] !== t.teamScore || last[2] !== t.enemyScore) this.scoreHist.push([t.clock, t.teamScore, t.enemyScore]);
            this.scoreHist = this.scoreHist.filter(x => t.clock - x[0] <= 90);
            if (!this.scoreHist.length) this.scoreHist.push([t.clock, t.teamScore, t.enemyScore]);
        }
        if (!t.inProgress || t.demo || p.route === 'off') return [];
        for (const [k, v] of [...this.busy]) if (!(v.until > t.clock)) this.busy.delete(k);
        this.pending = this.pending.filter(x => x.exp > t.clock);
        const rules = this.set.rules;
        const quiet = this.fillerQuiet(t, p);
        if (quiet) this.pending = this.pending.filter(x => !!rules[x.i].trigger);
        const surv = this.survivalPick(t);
        const ctx = { role: p.role, lastSeen: this.lastSeen, scoreHist: this.scoreHist, deaths: this.deathClocks, survival: surv };
        const cands = [], whys = new Map(), denied = [];
        rules.forEach((r, i) => {
            if (!r.trigger || r.panel === 'none' || !this.fits(r, t, p)) return;
            const matched = [];
            if (evalCond(r.trigger, t, prev, this.set.traits, matched, ctx)) {
                const why = whyOf(r.trigger, t, prev, this.set.traits, matched, ctx, []).join(', ');
                const reason = this.denyReason(r, t, p);
                if (reason) { denied.push([r.id, reason, why]); return; }
                whys.set(i, why);
                cands.push({ i, names: matched.map(k => this.set.traits.name(k)), exp: isEdge(r.trigger) ? t.clock + 45 : null });
            }
        });
        for (const [id, reason, why] of denied) this.noteBlocked(id, reason, t.clock, why);
        const pend = this.pending; this.pending = [];
        for (const x of pend) if (!cands.some(c => c.i === x.i) && this.allowed(rules[x.i], t, p)) cands.push({ i: x.i, names: x.names, exp: x.exp });
        // HUB ẩn: tip (trừ nguy hiểm) không hiện và KHÔNG bị đánh dấu đã hiện -> bật lại HUB là có tip của tình huống hiện tại
        if (p.muted) {
            for (const c of cands) if (rules[c.i].category !== 'danger') this.noteBlocked(rules[c.i].id, 'HUB ẩn', t.clock, whys.get(c.i) || '');
            for (let k = cands.length - 1; k >= 0; k--) if (rules[cands[k].i].category !== 'danger') cands.splice(k, 1);
            this.pending = this.pending.filter(x => rules[x.i].category === 'danger');
        }
        if (this.fillerNext == null) this.fillerNext = Math.max(t.clock + 30, 60);
        const due = !quiet && !p.muted && t.clock >= this.fillerNext;
        if (due) {
            const i = this.pickFiller(t, p);
            if (i != null) this.lastFillerId = this.set.rules[i].id;
            if (i != null && !cands.some(c => c.i === i)) cands.push({ i, names: [], exp: p.fillerQueue > 0 ? t.clock + p.fillerQueue : null });
            this.lastFiller = t.clock;
            this.fillerNext = t.clock + p.every;
        }
        const eff = r => score(r) - (p.catGap > 0 && r.category !== 'danger' && r.category !== 'timing' && this.lastCat.has(r.category) && t.clock - this.lastCat.get(r.category) < p.catGap ? 150 : 0);
        cands.sort((a, b) => eff(rules[b.i]) - eff(rules[a.i]));
        const out = [], used = new Set();
        for (const c of cands) {
            const r = rules[c.i];
            const panel = this.panelOf(r, p);
            if (panel === 'off' || panel === 'none') continue;
            const sc = score(r);
            const b = this.busy.get(panel);
            const dangerRest = r.category === 'danger' && p.dangerGap > 0 && t.clock - this.lastDanger < p.dangerGap;
            const young = r.category !== 'danger' && !r.urgent && b && this.shownAt.has(panel) && t.clock - this.shownAt.get(panel) < p.minShow;
            const blocked = dangerRest || used.has(panel) || young || (b && Math.trunc(sc / 100) <= Math.trunc(b.score / 100));
            if (blocked) {
                this.noteBlocked(r.id, dangerRest ? 'nghỉ giữa 2 tip nguy hiểm' : 'bảng đang bận (ưu tiên thấp hơn)', t.clock, whys.get(c.i) || '');
                if (c.exp != null) this.pending.push({ i: c.i, exp: c.exp, names: c.names });
                continue;
            }
            used.add(panel);
            this.shownAt.set(panel, t.clock);
            this.busy.set(panel, { until: t.clock + r.ttl / 1000 + (r.category === 'danger' ? 0 : p.gap), score: sc });
            this.lastFire.set(r.id, t.clock);
            if (r.perLevel) this.fireLevel.set(r.id, t.level);
            this.lastCat.set(r.category, t.clock);
            if (r.category === 'danger') this.lastDanger = t.clock;
            if (r.once) this.onceDone.add(r.id);
            const fill = s => { const x = fillVars(s, c.names, t); return x && surv && x.includes('{survival}') ? x.split('{survival}').join(surv[1]) : x; };
            const why = whys.has(c.i) ? whys.get(c.i) : (!r.trigger ? 'lấp khoảng (theo nhịp)' : 'chờ bảng rảnh');
            const f = { id: r.id, why, panel, category: r.category, text: fill(r.text), say: fill(r.say), detail: fill(r.detail), ttl: r.ttl, score: sc, clock: t.clock };
            this.recent.unshift({ id: f.id, text: f.text, category: f.category, clock: f.clock, panel: f.panel, why });
            if (this.recent.length > 30) this.recent.length = 30;
            out.push(f);
        }
        return out;
    }
    pickFiller(t, p) {
        const heroFirst = this.fillerTurn % 2 === 0;
        this.fillerTurn++;
        const ph = phaseAt(t.clock);
        const rules = this.set.rules;
        const pool = hero => rules.map((r, i) => i).filter(i => { const r = rules[i]; return !r.trigger && r.panel !== 'none' && (r.category === 'hero') === hero && this.allowed(r, t, p); });
        for (const h of (heroFirst ? [true, false] : [false, true])) {
            const pl = pool(h);
            const exact = pl.find(i => rules[i].phase.includes(ph));
            const pick = exact != null ? exact : pl[0];
            if (pick != null) return pick;
        }
        const ids = rules.filter(r => !r.trigger).map(r => r.id);
        if (ids.some(id => this.onceDone.has(id))) {
            ids.forEach(id => this.onceDone.delete(id));
            const pl = rules.map((r, i) => i).filter(i => { const r = rules[i]; return !r.trigger && r.panel !== 'none' && this.allowed(r, t, p); });
            const exact = pl.find(i => rules[i].phase.includes(ph));
            const pick = exact != null ? exact : (pl.length ? pl[0] : null);
            return pick != null && rules[pick].id === this.lastFillerId ? null : pick;
        }
        return null;
    }
}

// ---------- tuỳ chọn người dùng (Cài đặt + knowledge/rules/tips-engine.json) — như Prefs::from_settings (Rust cũ) ----------
function prefsFromSettings(s, route, te) {
    s = s || {}; te = te || {};
    const num = (k, d, lo, hi) => (typeof te[k] === 'number' ? Math.min(hi, Math.max(lo, te[k])) : d);
    const o = {
        route: route || 'left',
        catGap: num('categoryGap', 60, 0, 600), fillerQueue: num('fillerQueue', 120, 0, 600), dangerGap: num('dangerGap', 12, 0, 120),
        minShow: num('minShowSecs', 8, 0, 60), fillerQuiet: num('fillerQuietAroundDeath', 60, 0, 600),
        quietStreak: Math.trunc(num('fillerQuietStreak', 2, 0, 20)), quietStreakSecs: num('fillerQuietStreakSecs', 300, 0, 1800),
        level: LEVELS.includes(s.tipLevel) ? s.tipLevel : 'beginner',
        role: typeof s.role === 'string' && s.role ? s.role : 'all',
        catsOff: Object.entries((s.tipsCats && typeof s.tipsCats === 'object') ? s.tipsCats : {}).filter(([, v]) => v === false).map(([k]) => k),
        known: strs(s.tipsKnown),
        every: typeof s.tipEvery === 'number' && s.tipEvery > 0 ? Math.max(60, s.tipEvery) : 240,
        gap: typeof s.tipGap === 'number' ? Math.min(120, Math.max(0, s.tipGap)) : 25,
    };
    return prefsOf(o);
}

// ---------- hub: tip theo icon (tooltip) — như hub_tips (Rust cũ) ----------
function hubTips(set, p) {
    const enemy = {}, phase = { early: {}, mid: {}, late: {} };
    const dummy = { inProgress: true, clock: 0, level: 0, myHero: '', mode: '', items: new Set() };
    const eng = new Engine(new RuleSet([], new Traits(null)));
    const fill = (s, names) => (s && s.includes('{enemy}') ? s.split('{enemy}').join(names && names.length ? names.slice(0, 2).join(', ') : 'địch') : s);
    for (const r of set.rules) {
        const icon = r.hub;
        if (!icon) continue;
        const r2 = Object.assign({}, r, { heroes: [], phase: [], once: false });
        if (!eng.allowed(r2, dummy, p)) continue;
        const phases = r.phase.length ? r.phase.map(x => (x === 'lane' ? 'early' : x)) : ['early', 'mid', 'late'];
        const sels = r.trigger ? enemySels(r.trigger, []) : [];
        if (sels.length) {
            for (const sl of sels) {
                const keys = [...set.traits.heroes.keys()];
                for (const h of sl.heroes) if (!keys.includes(h)) keys.push(h);
                keys.sort();
                for (const k of set.traits.matching(sl, keys)) {
                    const list = enemy[k] || (enemy[k] = []);
                    if (list.length < 6) list.push({ icon, text: fill(r.text, [set.traits.name(k)]), id: r.id });
                }
            }
        } else if (!r.trigger || r.panel === 'none' || clockOnly(r.trigger)) {
            if (r.category === 'hero') continue; // tip hero hiện riêng ở icon combo của từng hero (mini.js)
            for (const ph of phases) {
                const m = phase[ph];
                if (!m) continue;
                const list = m[icon] || (m[icon] = []);
                if (list.length < 4 && !list.includes(r.text)) list.push(r.text);
            }
        }
    }
    return { version: 2, source: 'tips/rules', enemy, phase };
}

// ---------- trạng thái cho Cài đặt → Tip — như status (Rust cũ) ----------
function status(set, eng, p) {
    const categories = {};
    for (const c of CATEGORIES) categories[c] = { count: set.rules.filter(r => r.category === c).length, on: !p.catsOff.has(c) };
    const known = [...p.known].map(id => { const r = set.rules.find(x => x.id === id); return { id, text: r ? r.text : '' }; });
    return { schema: SCHEMA, rules: set.rules.length, categories, order: CATEGORIES, unknown: set.unknown, known, recent: eng ? eng.recent.slice() : [], level: p.level, role: p.role };
}

const api = { abilitiesOf, parseSurvival, bestPart, itemParts, fillVars, SCHEMA, CATEGORIES, LEVELS, PHASES, PANELS, HUB_ICONS, CONDS, parseCond, parseRule, isEdge, clockOnly, enemySels, evalCond, whyOf, Traits, RuleSet, Engine, tickFromGsi, prefsOf, prefsFromSettings, hubTips, status, phaseAt, shortOf };

if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods.engine = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
