// CORE "match-analytics" — BỘ PHÂN TÍCH TRẬN (thuần, không gọi host): nhận từng gói GSI của CHÍNH người chơi,
// ghi lại những gì đo được và tính bản tóm tắt sau trận. main.js nạp dữ liệu game + luật rồi gọi:
//   const a = new Analyzer(cfg); a.step(gsi, nowMs) …; a.summary()        (cfg: xem makeCfg ở main.js)
//   Analyzer.restore(snapshot, cfg)                                       (mở lại app giữa trận: tiếp tục bản ghi đang dở)
//
// ĐO ĐƯỢC (GSI): skill / item CHỦ ĐỘNG đã dùng (hồi chiêu nhảy lên hoặc số lần nạp giảm), thứ tự + thời điểm, combo
// (theo danh sách soạn sẵn), Invoke, mỗi lần chết (máu tụt bao lâu, bị khống chế bao lâu, đã dùng gì, CÒN SẴN mà chưa
// dùng gì — chỉ khi thật sự sẵn: hồi xong, đủ mana, không bị choáng / câm / hex), LH / GPM / XPM theo phút, nguồn vàng,
// gậy xanh / Shard (lúc có + skill được cho dùng mấy lần). ƯỚC TÍNH: mắt / dust / smoke (số lần nạp giảm — không phân biệt
// cắm với đưa / vứt). KHÔNG đo được (không bao giờ suy đoán): trúng / trượt, mục tiêu, vị trí địch, tầm nhìn.
// Không dùng thông tin game giấu: chỉ GSI của chính người chơi.
(function (G) {
'use strict';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = v => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : 0));
const str = v => (typeof v === 'string' ? v : '');
const r1 = x => Math.round(x * 10) / 10;
const ITEM_SLOTS = /^(slot[0-5]|neutral0|teleport0)$/;

/** chuỗi "40 45 50" / "150" / số -> giá trị ở cấp lv (1-based) */
function lvlVal(s, lv) {
    if (s == null) return 0;
    if (typeof s === 'number') return s;
    const p = String(s).trim().split(/[\s\/]+/).filter(Boolean).map(Number).filter(x => isFinite(x));
    if (!p.length) return 0;
    return p[Math.min(Math.max((lv || 1) - 1, 0), p.length - 1)] || 0;
}

/** phân loại skill theo dữ liệu game (abilities.json AbilityBehavior) — chỉ đếm skill CHỦ ĐỘNG */
function kindOf(cfg, name, gsiPassive) {
    if (!name) return 'skip';
    const R = cfg.rules;
    if (R.skipRe && R.skipRe.test(name)) return 'skip';
    if (R.skip && R.skip.has(name)) return 'skip';
    if (name === 'invoker_invoke') return 'invoke';
    const a = cfg.abil[name];
    const b = a ? a.b : '';
    if (b.includes('PASSIVE') || (gsiPassive === true && !b)) return 'passive';
    if (b.includes('TOGGLE')) return 'toggle';
    if (b.includes('AUTOCAST') && b.includes('ATTACK')) return 'orb';
    return 'active';
}

function modeOf(map, ctxMode) {
    const cg = str(map.customgamename).toLowerCase();
    const nm = str(map.name).toLowerCase();
    if (cg.includes('hero_demo') || nm.startsWith('hero_demo')) return { mode: 'demo', event: '' };
    const m = /dota_addons[\\/]+([a-z0-9_]+)/.exec(cg);
    if (cg && m && m[1] !== 'hero_demo') return { mode: 'event', event: m[1] };
    if (cg) return { mode: 'event', event: cg.split(/[\\/]/).pop() };
    return { mode: ctxMode === 'turbo' ? 'turbo' : 'ranked', event: '' };
}

class Analyzer {
    constructor(cfg, init) {
        this.cfg = cfg;
        const o = init || {};
        this.key = o.key || '';
        this.matchId = o.matchId || '';
        this.hero = o.hero || '';
        this.heroId = o.heroId || 0;
        this.mode = o.mode || '';
        this.event = o.event || '';
        this.startedAt = o.startedAt || 0;
        this.clockFrom = o.clockFrom == null ? null : o.clockFrom;
        this.clockTo = o.clockTo == null ? null : o.clockTo;
        this.joinAt = o.joinAt == null ? null : o.joinAt;
        this.team = o.team || '';
        this.casts = Array.isArray(o.casts) ? o.casts.slice() : [];         // [t, name]  (item: "item_x")
        this.toggles = isObj(o.toggles) ? Object.assign({}, o.toggles) : {};
        this.invoke = isObj(o.invoke) ? Object.assign({ n: 0, swaps: 0, wasted: 0 }, o.invoke) : { n: 0, swaps: 0, wasted: 0 };
        this.wards = isObj(o.wards) ? Object.assign({ obs: 0, sen: 0, dust: 0, smoke: 0 }, o.wards) : { obs: 0, sen: 0, dust: 0, smoke: 0 };
        this.deaths = Array.isArray(o.deaths) ? o.deaths.slice() : [];
        this.farm = Array.isArray(o.farm) ? o.farm.slice() : [];               // [m, lh, dn, gpm, xpm, lvl, k, d, a]
        this.kills = Array.isArray(o.kills) ? o.kills.slice() : [];             // [t, 'k' | 'a']
        this.agha = isObj(o.agha) ? JSON.parse(JSON.stringify(o.agha)) : { scepter: null, shard: null, had: [], granted: {} };
        this.last = isObj(o.last) ? Object.assign({}, o.last) : {};             // chỉ số cuối: k d a lh dn gpm xpm lvl gold src
        this.idle = isObj(o.idle) ? Object.assign({}, o.idle) : {};             // NỘI BỘ: giây sẵn sàng lúc đang đánh mà không dùng (không hiện)
        this.result = o.result || '';
        this.ended = !!o.ended;
        this.lastMs = o.lastMs || 0;
        // tạm (không lưu): dựng lại từ gói đầu tiên sau khi mở lại
        this.seeded = false;
        this.prevAb = new Map();
        this.prevIt = new Map();
        this.buf = [];
        this.lastClock = null;
        this.lastClockMs = 0;
        this.alive = null;
        this.invSlots = null;
        this.invoked = new Map();
        this.prevK = null;
        this.hpHist = [];
        this.lastMin = this.farm.length ? this.farm[this.farm.length - 1][0] : -1;
        this.saveAt = null;
    }

    static restore(snap, cfg) { return new Analyzer(cfg, snap); }

    /** thời điểm trong trận (giây, 0.1s): clock_time của GSI là số nguyên — nội suy theo giờ máy giữa 2 lần đổi giây */
    time(map, nowMs) {
        const c = num(map.clock_time);
        if (this.lastClock !== c) { this.lastClock = c; this.lastClockMs = nowMs; }
        if (map.paused) return c;
        return r1(c + Math.min(0.9, Math.max(0, (nowMs - this.lastClockMs) / 1000)));
    }

    step(gs, nowMs) {
        if (!isObj(gs)) return;
        const cfg = this.cfg, R = cfg.rules;
        const map = isObj(gs.map) ? gs.map : {};
        const h = isObj(gs.hero) ? gs.hero : {};
        const p = isObj(gs.player) ? gs.player : {};
        const ab = isObj(gs.abilities) ? gs.abilities : {};
        const it = isObj(gs.items) ? gs.items : {};
        const t = this.time(map, nowMs);
        const c = num(map.clock_time);
        const paused = !!map.paused;
        const state = str(map.game_state);
        const inGame = state === 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS' || state === 'DOTA_GAMERULES_STATE_PRE_GAME';
        this.lastMs = nowMs;
        if (!this.startedAt) this.startedAt = nowMs;
        if (this.clockFrom == null) this.clockFrom = c;
        if (inGame && this.joinAt == null && this.mode !== 'demo') this.joinAt = c > 60 ? c : 0;
        if (this.clockTo == null || c > this.clockTo) this.clockTo = c;
        if (!this.team && str(p.team_name)) this.team = str(p.team_name);
        const alive = h.alive !== false;
        const hpPct = num(h.health_percent);
        const stunned = !!(h.stunned || h.hexed);
        const silenced = !!h.silenced;
        const muted = !!h.muted;
        const mana = num(h.mana);

        // ---------- skill ----------
        const castNow = [];
        const readyS = [];
        const slots = Object.keys(ab).sort();
        for (const slot of slots) {
            const a = ab[slot];
            if (!isObj(a)) continue;
            const n = str(a.name);
            if (!n) continue;
            const k = kindOf(cfg, n, a.passive);
            if (k === 'skip' || k === 'passive' || k === 'orb') continue;
            const cd = num(a.cooldown);
            const ch = a.charges == null ? null : num(a.charges);
            const prev = this.prevAb.get(n);
            if (this.seeded && prev) {
                const jumped = cd > prev.cd + 0.9 || (prev.cd === 0 && cd > 0);
                const charged = ch != null && prev.ch != null && ch < prev.ch;
                if (k === 'toggle') {
                    if (a.ability_active !== prev.on) this.toggles[n] = (this.toggles[n] || 0) + 1;
                } else if (k === 'active' && (jumped || charged)) castNow.push(n);
            }
            this.prevAb.set(n, { cd, ch, on: a.ability_active });
            if (k === 'active' && num(a.level) > 0 && cd === 0 && a.can_cast !== false && !stunned && !silenced) {
                const info = cfg.abil[n];
                const need = info ? lvlVal(info.mana, num(a.level)) : 0;
                if (mana >= need) readyS.push(n);
            }
            const info = cfg.abil[n];
            if (info && (info.scepter || info.shard) && !this.agha.granted[n]) this.agha.granted[n] = { src: info.scepter ? 'scepter' : 'shard', from: t };
        }

        // ---------- Invoker: phép mới vào ô D = vừa Invoke ----------
        if (ab.ability3 && ab.ability4 && (str(ab.ability3.name).startsWith('invoker_') || str(ab.ability4.name).startsWith('invoker_'))) {
            const s = [str(ab.ability3.name), str(ab.ability4.name)];
            if (this.seeded && this.invSlots && s[0] && s[0] !== this.invSlots[0] && !/empty/.test(s[0])) {
                if (s[0] === this.invSlots[1]) this.invoke.swaps++;
                else {
                    this.invoke.n++;
                    this.invoked.set(s[0], { at: t, cast: false });
                }
            }
            // phép rời cả 2 ô mà chưa dùng lần nào kể từ khi gọi ra = gọi phí
            if (this.invSlots) for (const old of this.invSlots) {
                if (old && !s.includes(old) && this.invoked.has(old)) {
                    if (!this.invoked.get(old).cast) this.invoke.wasted++;
                    this.invoked.delete(old);
                }
            }
            this.invSlots = s;
        }

        // ---------- item ----------
        const readyI = [];
        const seenIt = new Set();   // món đang ở BẤT KỲ ô nào (túi, ba lô, kho, ô rừng): chuyển ô không bị tính là đã dùng
        for (const slot of Object.keys(it)) {
            const v = it[slot];
            const raw = isObj(v) ? str(v.name) : '';
            if (raw && raw !== 'empty') seenIt.add(raw.startsWith('item_') ? raw : 'item_' + raw);
        }
        for (const slot of Object.keys(it).sort()) {
            if (!ITEM_SLOTS.test(slot)) continue;
            const v = it[slot];
            if (!isObj(v)) continue;
            const raw = str(v.name);
            if (!raw || raw === 'empty') continue;
            const n = raw.startsWith('item_') ? raw : 'item_' + raw;
            const cd = num(v.cooldown);
            const ch = v.charges == null ? null : num(v.charges);
            const prev = this.prevIt.get(n);
            if (this.seeded && prev) {
                if (!v.passive && (cd > prev.cd + 0.9 || (prev.cd === 0 && cd > 0))) castNow.push(n);
                if (ch != null && prev.ch != null && ch < prev.ch) this.countUse(n, prev.ch - ch);
            }
            this.prevIt.set(n, { cd, ch });
            if (!v.passive && cd === 0 && v.can_cast !== false && !(ch != null && ch <= 0) && R.deathItems[n.slice(5)] && !stunned && !muted) {
                const need = lvlVal(cfg.items[n] && cfg.items[n].mana, 1);
                if (mana >= need) readyI.push(n);
            }
        }
        // món đếm (mắt / dust / smoke) biến mất khi còn 1 lần nạp = vừa dùng lần cuối (ƯỚC TÍNH)
        if (this.seeded) for (const [n, prev] of this.prevIt) {
            if (!seenIt.has(n)) {
                if (prev.ch != null && prev.ch >= 1 && R.countItems[n.slice(5)] && alive) this.countUse(n, prev.ch);
                this.prevIt.delete(n);
            }
        }

        // ---------- ghi lần dùng ----------
        for (const n of castNow) {
            this.casts.push([t, n]);
            if (this.invoked.has(n)) this.invoked.get(n).cast = true;
        }
        if (this.casts.length > R.maxCasts) this.casts.splice(0, this.casts.length - R.maxCasts);

        // ---------- gậy xanh / Shard ----------
        for (const [k, fld] of [['scepter', 'aghanims_scepter'], ['shard', 'aghanims_shard']]) {
            if (h[fld] === true && this.agha[k] == null && !this.agha.had.includes(k)) {
                if (this.seeded) this.agha[k] = t;
                else this.agha.had.push(k);
            }
        }

        // ---------- "đang đánh" (NỘI BỘ, không hiện): máu tụt liên tục ----------
        if (!paused && alive) {
            this.hpHist.push([t, hpPct]);
            while (this.hpHist.length && t - this.hpHist[0][0] > R.fight.windowSec) this.hpHist.shift();
            const top = Math.max(...this.hpHist.map(x => x[1]));
            const fighting = top - hpPct >= R.fight.dropPct;
            if (fighting && this.buf.length) {
                const dt = Math.min(t - this.buf[this.buf.length - 1].t, 1.5);
                if (dt > 0) for (const n of readyS) this.idle[n] = r1((this.idle[n] || 0) + dt);
            }
        }

        // ---------- bộ đệm cho lúc chết ----------
        if (alive && !paused) {
            this.buf.push({ t, hp: hpPct, dis: stunned, sil: silenced, mut: muted, rs: readyS, ri: readyI });
            const keep = R.death.windowSec + 2;
            while (this.buf.length && t - this.buf[0].t > keep) this.buf.shift();
        }
        if (this.seeded && this.alive === true && !alive && c > -90) this.onDeath(t);
        if (!alive && this.deaths.length) {
            const d = this.deaths[this.deaths.length - 1];
            if (d.respawn == null && num(h.respawn_seconds) > 0) d.respawn = num(h.respawn_seconds);
        }
        this.alive = alive;

        // ---------- KDA / farm ----------
        const k = num(p.kills), d = num(p.deaths), a = num(p.assists);
        if (this.seeded && this.prevK) {
            if (k > this.prevK.k) this.kills.push([t, 'k']);
            if (a > this.prevK.a) this.kills.push([t, 'a']);
        }
        this.prevK = { k, a };
        this.last = {
            k, d, a, lh: num(p.last_hits), dn: num(p.denies), gpm: num(p.gpm), xpm: num(p.xpm), lvl: num(h.level), gold: num(p.gold),
            src: { creep: num(p.gold_from_creep_kills), hero: num(p.gold_from_hero_kills), income: num(p.gold_from_income), shared: num(p.gold_from_shared), summon: num(p.gold_from_summon_kills) },
            cmds: num(p.commands_issued),
        };
        if (c >= 0) {
            const m = Math.floor(c / 60);
            if (m > this.lastMin) {
                this.lastMin = m;
                this.farm.push([m, this.last.lh, this.last.dn, this.last.gpm, this.last.xpm, this.last.lvl, k, d, a]);
                if (this.farm.length > 240) this.farm.shift();
            }
        }
        this.seeded = true;
    }

    countUse(n, by) {
        const c = this.cfg.rules.countItems[n.slice(5)];
        if (c && this.wards[c] != null) this.wards[c] += by;
    }

    /** chết: chỉ báo "còn X chưa dùng" khi X THẬT SỰ sẵn (đủ lâu, không bị khống chế) trong lúc máu tụt liên tục */
    onDeath(tDeath) {
        const R = this.cfg.rules.death;
        const win = this.buf.filter(s => tDeath - s.t <= R.windowSec);
        const d = { t: r1(tDeath), from: null, dur: null, burst: false, dis: 0, used: [], unS: [], unI: [], preI: [], respawn: null };
        const usedNames = new Set(this.casts.filter(x => tDeath - x[0] <= R.windowSec).map(x => x[1]));
        d.used = [...usedNames];
        if (win.length) {
            const top = Math.max(...win.map(s => s.hp));
            let start = 0;
            for (let i = 0; i < win.length; i++) if (win[i].hp >= top - R.riseTolPct) start = i;
            const seg = win.slice(start);
            d.from = Math.round(win[start].hp);
            d.dur = r1(Math.max(0, tDeath - win[start].t));
            d.burst = d.dur < R.burstSec;
            const rs = new Map(), ri = new Map();
            for (let i = 0; i < seg.length; i++) {
                const s = seg[i];
                const next = i + 1 < seg.length ? seg[i + 1].t : tDeath;
                const dt = Math.max(0, Math.min(next - s.t, 1.5));
                if (s.dis) { d.dis = r1(d.dis + dt); continue; }
                for (const n of s.rs) rs.set(n, (rs.get(n) || 0) + dt);
                for (const n of s.ri) ri.set(n, (ri.get(n) || 0) + dt);
            }
            const usedRecent = new Set(this.casts.filter(x => x[0] >= win[start].t - 1 && x[0] <= tDeath).map(x => x[1]));
            // bị khống chế: món CỨU (prio 1, vd BKB) đang sẵn ngay TRƯỚC lúc bị choáng / hex mà chưa bật
            const firstDis = seg.findIndex(s => s.dis);
            if (firstDis > 0 && d.dis >= 1) {
                const pre = seg.slice(0, firstDis).filter(s => seg[firstDis].t - s.t <= 3);
                const save = new Set();
                for (const s of pre) for (const n of s.ri) {
                    const r = this.cfg.rules.deathItems[n.slice(5)];
                    if (r && r.prio === 1 && !usedRecent.has(n)) save.add(n);
                }
                if (save.size) d.preI = [...save].slice(0, 2);
            }
            const ok = (m) => [...m].filter(([n, sec]) => sec >= R.readyMinSec && !usedRecent.has(n)).sort((a, b) => b[1] - a[1]).map(([n]) => n);
            if (!d.burst && d.from - 0 >= R.minDropPct) {
                const its = ok(ri);
                const prio = n => { const r = this.cfg.rules.deathItems[n.slice(5)]; return r && r.prio != null ? r.prio : 9; };
                its.sort((a, b) => prio(a) - prio(b));
                d.unI = its.slice(0, R.maxFlags);
                d.unS = ok(rs).slice(0, Math.max(0, R.maxFlags - d.unI.length));
            }
        }
        this.deaths.push(d);
        if (this.deaths.length > 80) this.deaths.shift();
        this.buf = [];
        this.hpHist = [];
    }

    finish(win, endedFlag) {
        if (endedFlag) this.ended = true;
        if (this.mode === 'demo') this.result = 'demo';
        else if (win && this.team) this.result = String(win).toLowerCase() === this.team.toLowerCase() ? 'win' : 'loss';
        else if (!this.result) this.result = this.ended ? 'unknown' : 'unfinished';
        // phép Invoker còn trên ô lúc hết trận: không tính là gọi phí
        return this.summary();
    }

    /** bản tóm tắt gọn để lưu (cũng là ảnh chụp để mở lại app giữa trận) */
    summary() {
        const combos = detectCombos(this.casts, this.cfg.combos, this.cfg.rules.comboGapSec);
        return {
            v: 1, key: this.key, matchId: this.matchId, hero: this.hero, heroId: this.heroId, mode: this.mode, event: this.event,
            startedAt: this.startedAt, lastMs: this.lastMs, clockFrom: this.clockFrom, clockTo: this.clockTo, joinAt: this.joinAt,
            team: this.team, result: this.result, ended: this.ended,
            casts: this.casts, toggles: this.toggles, invoke: this.invoke, wards: this.wards, deaths: this.deaths,
            farm: this.farm, kills: this.kills, agha: this.agha, last: this.last, idle: this.idle, combos,
        };
    }
}

/** combo theo danh sách soạn sẵn: các bước đúng thứ tự, mỗi bước cách bước trước <= gap giây; 1 lần dùng chỉ tính 1 combo dài nhất */
function detectCombos(casts, list, gapDef) {
    const out = [];
    if (!Array.isArray(list) || !list.length) return out;
    const sorted = list.slice().sort((a, b) => b.steps.length - a.steps.length);
    const usedIdx = new Set();
    for (const cb of sorted) {
        const steps = cb.steps;
        if (!Array.isArray(steps) || steps.length < 2) continue;
        const gap = num(cb.gap) || gapDef;
        for (let i = 0; i < casts.length; i++) {
            if (usedIdx.has(i) || casts[i][1] !== steps[0]) continue;
            const idx = [i];
            let tPrev = casts[i][0], j = i, ok = true;
            for (let s = 1; s < steps.length; s++) {
                let found = -1;
                for (let q = j + 1; q < casts.length && casts[q][0] - tPrev <= gap; q++) {
                    if (casts[q][1] === steps[s] && !usedIdx.has(q)) { found = q; break; }
                }
                if (found < 0) { ok = false; break; }
                idx.push(found); j = found; tPrev = casts[found][0];
            }
            if (!ok) continue;
            idx.forEach(x => usedIdx.add(x));
            out.push({ id: cb.id, t: casts[i][0], dur: r1(tPrev - casts[i][0]) });
        }
    }
    out.sort((a, b) => a.t - b.t);
    return out;
}

const api = { Analyzer, detectCombos, kindOf, modeOf, lvlVal, isObj, num, str, r1 };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods.matchAnalytics = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
