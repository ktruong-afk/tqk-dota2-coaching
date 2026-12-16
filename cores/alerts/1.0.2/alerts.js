// Thư viện thuần của core "alerts" (chuyển từ Rust alerts.rs, 14/12/2026). Không đọc file / mạng: dữ liệu vào qua tham số.
//  - Mốc giờ (timer-*): sinh từ dữ liệu game của build hiện tại (convars.json + neutral.json), mỗi mốc nhắc 1 lần;
//    trùng giờ + cùng vị trí thì gộp 1 dòng (mergeTimers).
//  - Danger: máu tụt >= hpDrop máu tối đa trong hpWindowMs, hoặc bị choáng / câm / hex -> gợi ý cách thoát (giữ holdMs).
//  - retreatVerdict: có hiện "Rút lui!" không (máu thấp + không kill/assist gần đây, HOẶC bị dồn nhanh).
//  - neutralToast: vừa nhận item rừng mới -> giải thích món + tier kế tiếp.
// t(key, vars) = chữ giao diện (host.t). Số / id / payload giữ y như bản Rust.
(function (G) {
'use strict';

const ESCAPE_ITEMS_DEFAULT = [
    ['blink', 'Blink Dagger'], ['force_staff', 'Force Staff'], ['hurricane_pike', 'Hurricane Pike'],
    ['black_king_bar', 'Black King Bar'], ['glimmer_cape', 'Glimmer Cape'], ['manta', 'Manta Style'],
    ['ghost', 'Ghost Scepter'], ['cyclone', "Eul's Scepter"], ['wind_waker', 'Wind Waker'],
    ['invis_sword', 'Shadow Blade'], ['silver_edge', 'Silver Edge'], ['sphere', "Linken's Sphere"], ['lotus_orb', 'Lotus Orb'],
];
const SLOTS = ['slot0', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'neutral0'];
const TURBO_SKIP_DEFAULT = ['neutral', 'tormentor', 'lotus', 'daynight', 'wisdom'];

// ---------- luật (knowledge/rules/*.json): như rules.rs f64 / pairs / strings / string ----------
function num(o, k, def) {
    const v = o && typeof o === 'object' ? o[k] : undefined;
    return typeof v === 'number' && isFinite(v) ? v : def;
}
function pairs(o, k, def) {
    const a = o && Array.isArray(o[k]) ? o[k] : null;
    if (a) {
        const v = a.filter(x => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string').map(x => [x[0], x[1]]);
        if (v.length) return v;
    }
    return def.map(x => x.slice());
}
function strings(o, k, def) {
    const a = o && Array.isArray(o[k]) ? o[k] : null;
    if (!a) return def.slice();
    const out = a.filter(x => typeof x === 'string');
    return out.length === 0 && a.length ? def.slice() : out;
}
function str(o, k, def) { const v = o && typeof o === 'object' ? o[k] : undefined; return typeof v === 'string' ? v : def; }

const truthy = v => v !== undefined && v !== null && v !== false && v !== 0 && v !== '' && !(typeof v === 'number' && isNaN(v));
const onCd = v => !!v && typeof v.cooldown === 'number' && v.cooldown > 0;
const n0 = v => (typeof v === 'number' && isFinite(v) ? v : NaN);

// ---------- mốc giờ sinh từ dữ liệu game ----------
// game = { patch, convars, neutral, verify: { "<mode>-<patch>": {...} } }; rules = tips-engine.json
function cv(game, k) {
    const c = game.convars && game.convars[k];
    const v = c && typeof c.value === 'number' ? c.value : null;
    return v === null || v === 0 ? null : v;
}
function verifyFor(game, mode) {
    const v = game.verify && game.verify[mode + '-' + game.patch];
    const r = v && v.result;
    if (!r || typeof r !== 'object') return null;
    return (typeof r.matches === 'number' ? r.matches : 0) >= 5 ? r : null;
}

function timingEvents(game, mode, rules) {
    if (!game) return [];
    const turbo = mode === 'turbo';
    let vr = verifyFor(game, turbo ? 'turbo' : 'allpick');
    const fallback = turbo && !vr;
    if (fallback && !(rules && typeof rules.turboFallback === 'boolean' ? rules.turboFallback : true)) return [];
    const skip = fallback ? strings(rules, 'turboSkip', TURBO_SKIP_DEFAULT) : [];
    const strict = turbo && !fallback;
    vr = vr || {};
    const g = k => (vr[k] && typeof vr[k] === 'object' ? vr[k] : {});
    const N = (v, k) => n0(v[k]);
    const ev = [];
    const add = (id, tier, first, every, once, lead, subVars, verified) => {
        if (strict && !verified) return;
        if (skip.some(x => id === x || (x === 'neutral' && id.startsWith('neutral')))) return;
        ev.push({ id, tier, first, every, once, lead, verified, subVars });
    };
    const b = cv(game, 'dota_bounty_rune_spawn_time');
    if (b !== null) {
        const v = g('bounty');
        const fit240 = N(v, 'fit240');
        const fit180 = typeof v.fit180 === 'number' ? v.fit180 : 0;
        const ok = N(v, 'samples') >= 100 && fit240 > 2 * (40 / 240) && fit240 > fit180 * 1.3;
        add('bounty', null, b, b, false, 15, {}, ok);
    }
    const pf = cv(game, 'dota_powerup_rune_spawn_time_initial'), pe = cv(game, 'dota_powerup_rune_spawn_time');
    if (pf !== null && pe !== null) {
        const v = g('power');
        const ok = N(v, 'samples') >= 100 && N(v, 'earliest') >= pf && N(v, 'fit120from360') > 2 * (40 / 120) * 0.75;
        add('power', null, pf, pe, false, 15, {}, ok);
    }
    const w = cv(game, 'dota_water_rune_spawn_time_initial');
    if (w !== null) {
        const v = g('water');
        const times = Array.isArray(v.times) ? v.times.filter(t => typeof t === 'number') : null;
        const minT = times ? times.reduce((a, t) => Math.min(a, t), Infinity) : NaN;
        const ok = N(v, 'samples') >= 30 && minT >= w;
        add('water', null, w, 0, true, 15, {}, ok);
    }
    const xp = cv(game, 'dota_xp_rune_spawn_time');
    if (xp !== null) {
        const v = g('wisdom');
        const ok = N(v, 'samples') >= 50 && N(v, 'earliest') >= xp && N(v, 'fit420') > 0.5;
        add('wisdom', null, xp, xp, false, 30, {}, ok);
    }
    const l = cv(game, 'dota_lotus_respawn_time');
    if (l !== null) {
        const m = cv(game, 'dota_lotuses_max');
        add('lotus', null, l, l, false, 15, { max: m !== null ? Math.trunc(m) : '?' }, false);
    }
    const tod = cv(game, 'dota_time_of_day_rate');
    if (tod !== null) {
        const half = Math.round(1 / tod / 2);
        add('daynight', null, half, half, false, 20, {}, false);
    }
    const tm = cv(game, 'dota_tormentor_spawn_time');
    if (tm !== null) {
        const v = g('tormentorFirstKill');
        const ok = N(v, 'samples') >= 10 && N(v, 'earliest') >= tm;
        add('tormentor', null, tm, 0, true, 30, {}, ok);
    }
    const tiers = game.neutral && Array.isArray(game.neutral.tiers) ? game.neutral.tiers : [];
    for (const t of tiers) {
        const start = typeof t.startAt === 'number' ? t.startAt : 0;
        if (start === 0) continue; // tier mở lúc 0:00 không cần nhắc
        const tier = Number.isInteger(t.tier) ? t.tier : 0;
        const vars = {
            cost: t.craftCost === undefined ? null : t.craftCost,
            a: t.artifactOptions === undefined ? null : t.artifactOptions,
            e: t.enchantOptions === undefined ? null : t.enchantOptions,
        };
        add('neutral' + tier, tier, start, 0, true, 30, vars, !strict);
    }
    return ev;
}

const baseKey = e => (e.tier !== null && e.tier !== undefined ? 'timer.neutral' : 'timer.' + e.id);
function label(e, t) { return t(baseKey(e) + '.label', { tier: e.tier }); }

// Bộ mốc 1 trận: nhắc mỗi mốc (id:giờ) 1 lần trong cửa sổ lead giây
class Timers {
    constructor(events) { this.events = events || []; this.fired = new Set(); }
    setEvents(events) { this.events = events || []; this.fired = new Set(); }
    // map: khối map của GSI; lang: ngôn ngữ đang dùng (câu đọc chỉ có ở tiếng Việt)
    check(map, t, lang) {
        if (!map || map.game_state !== 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS') return [];
        const clock = map.clock_time;
        if (typeof clock !== 'number') return [];
        const daytime = map.daytime === true;
        const out = [];
        for (const e of this.events) {
            if ((e.once || e.every === 0) && clock > e.first) continue;
            const next = clock < e.first || e.once || e.every === 0 ? e.first : e.first + Math.ceil((clock - e.first + 0.001) / e.every) * e.every;
            const left = next - clock;
            const key = e.id + ':' + String(next);
            if (left > 0 && left <= e.lead && !this.fired.has(key)) {
                this.fired.add(key);
                const l = Math.round(left);
                const phase = t(daytime ? 'time.night_word' : 'time.day_word', {});
                const vars = { s: l, phase, tier: e.tier };
                let say = null;
                if (lang === 'vi') {
                    const k = baseKey(e) + '.say';
                    const s = t(k, vars);
                    say = s === k ? null : s;
                }
                out.push({
                    id: e.id,
                    cat: 'timer-' + e.id,
                    label: label(e, t),
                    left: l,
                    kind: 'info',
                    priority: 1,
                    text: t(baseKey(e) + '.text', vars),
                    say,
                    sub: t(baseKey(e) + '.sub', e.subVars || {}),
                    ttl: Math.max(Math.min(left + 4, 12), 6) * 1000,
                });
            }
        }
        return out;
    }
}

// Nhiều mốc trùng giờ CÙNG 1 VỊ TRÍ gộp thành 1 dòng nhắc (cat = cat mốc đầu)
function mergeTimers(list, t) {
    if (!Array.isArray(list) || list.length < 2) return list || [];
    const lefts = list.map(x => x.left).filter(Number.isInteger);
    const left = lefts.length ? Math.min(...lefts) : 0;
    const ttls = list.map(x => x.ttl).filter(x => typeof x === 'number');
    const ttl = ttls.length ? Math.max(...ttls) : -Number.MAX_VALUE;
    const labels = list.map(x => (typeof x.label === 'string' ? x.label : ''));
    const lines = list.map(x => x.sub).filter(s => typeof s === 'string' && s !== '');
    return [{
        id: 'timers',
        cat: list[0].cat === undefined ? null : list[0].cat,
        kind: 'info',
        priority: 1,
        ttl,
        text: t('timer.merged', { list: labels.join(' + '), s: left }),
        lines,
    }];
}

// ---------- "Rút lui!" ----------
// r = { active, hpPct, drop, sinceKa, sinceLast, cd, dup, off }; rules = danger.json
// -> null (hiện) | lý do bị chặn
function retreatVerdict(r, rules) {
    if (!r.active) return 'không nguy';
    if (r.off) return 'tắt loại';
    if (r.sinceLast < r.cd) return 'cooldown';
    const fast = r.drop >= num(rules, 'fastDrop', 0.35);
    if (r.dup && !fast) return 'trùng ý (vừa hiện sit.hp.low)';
    const low = r.hpPct < num(rules, 'retreatHpPct', 40) && r.sinceKa >= num(rules, 'retreatKaSecs', 10);
    return fast || low ? null : 'chưa nguy (máu ≥ 40% / đang có kill-assist, tụt chưa đủ nhanh)';
}

// ---------- danger: đang bị dí ----------
class Danger {
    constructor() { this.hist = []; this.until = 0; this.spellCd = {}; this.combos = null; this.lastDrop = 0; }
    setCombos(c) { this.combos = c && typeof c === 'object' ? c : null; }
    reset() { this.hist = []; this.until = 0; this.lastDrop = 0; }
    cdLeft(name, now) { return Math.max(0, Math.ceil(((this.spellCd[name] || 0) - now) / 1000)); }
    // s = GSI; now = ms -> { active, why, title, body, keys }
    update(s, now, rules, t) {
        const hero = s && s.hero && typeof s.hero === 'object' ? s.hero : {};
        const abilities = s && s.abilities && typeof s.abilities === 'object' && !Array.isArray(s.abilities) ? Object.values(s.abilities) : [];
        for (const a of abilities) {
            if (a && typeof a.name === 'string' && a.name && typeof a.cooldown === 'number' && a.cooldown > 0) this.spellCd[a.name] = now + a.cooldown * 1000;
        }
        if (!truthy(hero.id) || hero.alive === false) {
            this.hist = []; this.until = 0; this.lastDrop = 0;
            return { active: false };
        }
        const hp = typeof hero.health === 'number' ? hero.health : 0;
        const win = num(rules, 'hpWindowMs', 3000);
        this.hist.push([now, hp]);
        this.hist = this.hist.filter(p => now - p[0] <= win);
        const peak = this.hist.reduce((m, p) => Math.max(m, p[1]), -Number.MAX_VALUE);
        const maxHp = typeof hero.max_health === 'number' ? hero.max_health : 0;
        const drop = maxHp !== 0 ? (peak - hp) / maxHp : 0;
        this.lastDrop = drop;
        const stunned = truthy(hero.stunned), silenced = truthy(hero.silenced), hexed = truthy(hero.hexed);
        if (drop >= num(rules, 'hpDrop', 0.25) || stunned || silenced || hexed) this.until = now + num(rules, 'holdMs', 5000);
        if (now >= this.until) return { active: false };
        const why = t(stunned ? 'danger.stunned' : hexed ? 'danger.hexed' : silenced ? 'danger.silenced' : 'danger.hp_drop', {});
        const order = this.combos && Array.isArray(this.combos.escapeOrder) ? this.combos.escapeOrder : null;
        if (order && order.length) {
            const names = order.filter(x => typeof x === 'string');
            const sp = names.find(n => this.cdLeft(n, now) === 0) || names[0] || '';
            const spells = this.combos.spells && typeof this.combos.spells === 'object' ? this.combos.spells : {};
            const info = spells[sp] && typeof spells[sp] === 'object' ? spells[sp] : {};
            const ready = abilities.some(a => a && a.name === sp && !onCd(a));
            return {
                active: true,
                why,
                title: t('danger.escape_with', { name: info.name !== undefined ? info.name : sp }),
                body: t(ready ? 'danger.invoked_ready' : 'danger.invoke_then', {}),
                keys: ready ? '' : (info.keys !== undefined ? info.keys : ''),
            };
        }
        const items = s && s.items && typeof s.items === 'object' ? s.items : {};
        const esc = pairs(rules, 'escapeItems', ESCAPE_ITEMS_DEFAULT);
        const ready = [];
        for (const k of SLOTS) {
            const it = items[k];
            if (!it || !truthy(it.name) || onCd(it)) continue;
            const n = typeof it.name === 'string' ? it.name : '';
            const key = n.startsWith('item_') ? n.slice(5) : n;
            const e = esc.find(p => p[0] === key);
            if (e) ready.push(e[1]);
        }
        return {
            active: true,
            why,
            title: ready.length ? t('danger.escape_with', { name: ready[0] }) : t('danger.escape_now', {}),
            body: ready.length ? t('danger.ready_list', { list: ready.join(', ') }) : t('danger.run', {}),
            keys: '',
        };
    }
}

// ---------- item rừng vừa nhận ----------
function mmss(sec) {
    const s = Math.max(0, Math.trunc(sec));
    return Math.trunc(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
// view = ingame::neutral (tiers [{tier, startAt, artifacts:[{key,name,vi,lines}], enchantments:[{name}]}], attrLabel)
function neutralToast(view, key, t) {
    const tiers = view && Array.isArray(view.tiers) ? view.tiers : null;
    if (!tiers) return null;
    const has = x => Array.isArray(x.artifacts) && x.artifacts.some(a => a && a.key === key);
    const tt = tiers.find(has);
    if (!tt) return null; // không phải artifact của bản này (vd token)
    const tier = Number.isInteger(tt.tier) ? tt.tier : 0;
    const it = tt.artifacts.find(a => a && a.key === key);
    const next = tiers.find(x => x.tier === tier + 1);
    const first = typeof it.vi === 'string' && it.vi ? it.vi : (Array.isArray(it.lines) && typeof it.lines[0] === 'string' ? it.lines[0] : '');
    const lines = [first];
    if (next) {
        const al = typeof view.attrLabel === 'string' && view.attrLabel ? ' (' + view.attrLabel + ')' : '';
        const list = (Array.isArray(next.enchantments) ? next.enchantments : []).map(e => e && e.name).filter(x => typeof x === 'string');
        lines.push(t('neutral.toast_next', { tier: next.tier === undefined ? null : next.tier, time: mmss(typeof next.startAt === 'number' ? next.startAt : 0), attr: al, list: list.join(', ') }));
    }
    return {
        id: 'neutral', cat: 'neutral', kind: 'info', priority: 1, ttl: 14000,
        text: t('neutral.toast_title', { name: it.name === undefined ? key : it.name, tier }),
        lines: lines.filter(s => s !== ''),
    };
}

const api = { timingEvents, label, Timers, mergeTimers, retreatVerdict, Danger, neutralToast, num, str, pairs, strings, mmss };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods.alerts = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
