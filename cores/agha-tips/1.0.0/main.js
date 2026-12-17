// CORE "agha-tips" (plugin, host API 2, KHÔNG cần build): gậy xanh (Aghanim's Scepter / Blessing) + Aghanim's Shard.
//  1. Vừa có (GSI hero.aghanims_scepter / aghanims_shard false -> true): 1 tip "có skill mới X (D)" / "nâng X (Q)"
//     + dòng phụ CÁCH DÙNG (knowledge/aghanim-use.json: dùng lên ai · hiệu ứng · khi nào). Kỹ năng mới nhận ra bằng
//     tên MỚI xuất hiện trên thanh skill GSI (cả event có kỹ năng riêng), phím theo vị trí trên thanh (Q W E, phụ D F, ulti R).
//  2. Kỹ năng MỚI chủ động có mà chưa dùng: đã sẵn sàng (đủ mana, hết hồi, còn sống, không bị khống chế) cộng dồn
//     remindAfterSec giây -> nhắc; lặp tối đa maxReminders lần, cách repeatSec giây; dùng 1 lần là thôi.
//     Không nhắc: kỹ năng bị động / kỹ năng phụ (huỷ, thả) / hero trong noRemind (Invoker, Morphling, Rubick, Kez...).
//  3. Thống kê theo trận: lúc có, kỹ năng nào, dùng bao nhiêu lần -> sự kiện "agha-tips:usage" khi hết trận / đổi trận
//     + host.kv 'history' (30 trận gần nhất) cho phần phân tích trận.
// Luật: knowledge/rules/agha-tips.json (đổi không cần build). Chỉ đọc GSI của chính người chơi.
(function (G) {
'use strict';

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const str = v => (typeof v === 'string' ? v : '');
const SKIP_BAR = /^(plus_|seasonal_|generic_|special_bonus|dota_)|_empty\d*$/;
const normId = n => (String(n).endsWith('_dc') ? String(n).slice(0, -3) : String(n));
const DEF = { remindAfterSec: 60, repeatSec: 180, maxReminders: 2, waitPackets: 3, lowHpPct: 25, ttl: 14, lineMax: 90,
    modes: { demo: { remindAfterSec: 30, repeatSec: 90 } }, demoCustomContains: ['hero_demo'], eventCustomContains: ['dark_carnival'] };

/** thanh skill GSI theo thứ tự ô: [{id, raw, level, cd, ch, canCast, passive}] (bỏ ô trống, skill vui, talent) */
function bar(gs) {
    const ab = gs && gs.abilities && typeof gs.abilities === 'object' ? gs.abilities : {};
    return Object.keys(ab).filter(k => /^ability\d+$/.test(k)).sort((a, b) => Number(a.slice(7)) - Number(b.slice(7)))
        .map(k => ab[k]).filter(a => a && typeof a.name === 'string' && !SKIP_BAR.test(a.name))
        .map(a => ({ id: normId(a.name), raw: a.name, level: num(a.level, 0), cd: num(a.cooldown, 0), ch: typeof a.charges === 'number' ? a.charges : null,
            canCast: a.can_cast === true, passive: a.passive === true, ult: a.ultimate === true }));
}
/** phím mặc định theo vị trí trên thanh: ulti R, nội tại (Innate) không phím, còn lại Q W E rồi D F */
function keysOf(list, game) {
    const out = {};
    const seq = ['Q', 'W', 'E', 'D', 'F'];
    let i = 0;
    for (const a of list) {
        const g = game && game[a.id];
        const isUlt = a.ult || (g && g.AbilityType === 'ABILITY_TYPE_ULTIMATE');
        if (isUlt) { out[a.id] = 'R'; continue; }
        if (g && g.Innate === '1') continue;
        if (i < seq.length) out[a.id] = seq[i++];
    }
    return out;
}
/** câu đầu (tới dấu chấm) cắt còn n ký tự */
function firstSentence(s, n) {
    s = String(s || '').trim();
    const m = /^(.+?[.!?])(\s|$)/.exec(s);
    let t = m ? m[1] : s;
    if (t.length > n) t = t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
    return t;
}
const prettyId = (id, hero) => String(id).replace(new RegExp('^' + hero + '_'), '').split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

function create() {
    let host = null;
    let cache = { use: undefined, agh: undefined, rules: undefined, rulesAt: 0, gameDir: null, game: null };
    const blank = () => ({ match: '', hero: '', seen: false, clock: null, flags: { scepter: false, shard: false }, prevBar: [], pend: [], track: {}, owned: {}, mode: 'normal' });
    let st = blank();

    function rules() {
        const now = host.now();
        if (cache.rules === undefined || now - cache.rulesAt > 5000) {
            const r = host.data('knowledge/rules/agha-tips.json');
            cache.rules = Object.assign({}, DEF, r && typeof r === 'object' ? r : {});
            cache.rulesAt = now;
        }
        return cache.rules;
    }
    const use = () => (cache.use === undefined ? (cache.use = host.data('knowledge/aghanim-use.json') || null) : cache.use);
    const agh = () => (cache.agh === undefined ? (cache.agh = host.data('knowledge/aghanim.json') || null) : cache.agh);
    function game() {
        const cur = host.data('game/current.json');
        const dir = cur && cur.dir != null ? String(cur.dir) : '';
        if (dir && cache.gameDir !== dir) { cache.gameDir = dir; cache.game = host.data('game/' + dir + '/abilities.json'); }
        return cache.game;
    }
    function modeOf(map) {
        const r = rules();
        const custom = str(map && map.customgamename).toLowerCase();
        const name = str(map && map.name).toLowerCase();
        if ((r.demoCustomContains || []).some(x => x && (custom.includes(x) || name.startsWith(x)))) return 'demo';
        if ((r.eventCustomContains || []).some(x => x && custom.includes(x))) return 'event';
        return 'normal';
    }
    function cfg(key) {
        const r = rules();
        const m = (r.modes && r.modes[st.mode]) || {};
        return m[key] != null ? m[key] : r[key];
    }
    const lang = a => (a && a.lang === 'en' ? 'en' : 'vi');
    const kindName = (kind, blessing) => host.t(blessing ? 'k.blessing' : 'k.' + kind);
    const keyTxt = k => (k ? ' (' + k + ')' : '');
    const cut = s => { const n = num(rules().lineMax, 90); s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

    /** hết trận / đổi trận: thống kê + lưu lịch sử */
    function finish() {
        const items = Object.keys(st.owned).map(kind => ({
            kind, at: st.owned[kind].at, blessing: !!st.owned[kind].blessing, midJoin: !!st.owned[kind].midJoin,
            abilities: Object.keys(st.track).filter(id => st.track[id].kind === kind && st.track[id].seen).map(id => {
                const t = st.track[id];
                return { id, name: t.name, type: t.type, uses: t.used, remind: t.remind, reminded: t.reminded, readyUnusedSec: Math.round(t.acc) };
            }),
        }));
        st = blank();
        if (!items.length) return null;
        const rec = { matchId: st.match || null, hero: null, items };
        return rec;
    }

    function startTrack(hero, kind, list, keys, newIds, at) {
        const U = use();
        const recs = (U && U.abilities) || {};
        const hk = U && U.heroes && U.heroes[hero] && U.heroes[hero][kind];
        const noRem = new Set((U && U.noRemind) || []);
        const ids = new Set(hk && Array.isArray(hk.abilities) ? hk.abilities : []);
        for (const id of newIds) ids.add(id);
        for (const id of ids) {
            if (st.track[id]) continue;
            const r = recs[id];
            const onBar = list.find(a => a.id === id);
            if (!r && !onBar) continue;
            const isNew = newIds.includes(id) || (r && r.type === 'new');
            const active = r ? r.active : !(onBar && onBar.passive);
            if (!active) continue;
            const remind = r ? !!r.remind : (isNew && !noRem.has(hero));
            st.track[id] = { kind, name: (r && r.name) || prettyId(id, hero), type: isNew ? 'new' : 'upgrade', key: keys[id] || '', remind,
                acc: 0, used: 0, reminded: 0, lastR: -1e9, prevCd: onBar ? onBar.cd : 0, prevCh: onBar ? onBar.ch : null, since: at };
        }
    }

    /** kỹ năng mới xuất hiện trên thanh có đúng là do gậy xanh / Shard cho không: có trong dữ liệu của hero (lần mua này),
     *  hoặc dữ liệu nói lần này có kỹ năng MỚI mà tên trên thanh khác (event đổi tên) và tên bắt đầu bằng tên hero.
     *  Loại: phép Invoker vừa gọi, phép Rubick cướp, Morph, Kez đổi vũ khí… (thanh đổi đúng lúc mua) */
    function grantedNew(hero, kind, ids) {
        const U = use();
        const A = (U && U.abilities) || {};
        const hk = U && U.heroes && U.heroes[hero] && U.heroes[hero][kind];
        const known = hk && Array.isArray(hk.abilities) ? hk.abilities : [];
        const dataNew = known.filter(id => A[id] && A[id].type === 'new');
        return ids.filter(id => known.includes(id) || (dataNew.length && !dataNew.some(d => ids.includes(d)) && !A[id] && id.startsWith(hero + '_')));
    }
    function expectsNew(hero, kind) {
        const U = use();
        const hk = U && U.heroes && U.heroes[hero] && U.heroes[hero][kind];
        return !!(hk && Array.isArray(hk.abilities) && hk.abilities.some(id => U.abilities[id] && U.abilities[id].type === 'new'));
    }

    /** tip lúc vừa có */
    function purchaseTip(hero, p, list, keys, newIds, lg) {
        const U = use();
        const A = (U && U.abilities) || {};
        const hk = U && U.heroes && U.heroes[hero] && U.heroes[hero][p.kind];
        const kn = kindName(p.kind, p.blessing);
        if (hk && Array.isArray(hk.tip) && hk.tip.length) {
            const lines = lg === 'en' && Array.isArray(hk.tipEn) ? hk.tipEn : hk.tip;
            return { line1: cut(lines[0]), line2: lines[1] ? cut(lines[1]) : '' };
        }
        const ids = hk && Array.isArray(hk.abilities) ? hk.abilities : [];
        const news = ids.filter(id => A[id] && A[id].type === 'new' && !A[id].sub);
        for (const id of newIds) if (!news.includes(id) && !(A[id] && A[id].sub) && !(A[id] && !A[id].active && A[id].type !== 'new')) news.push(id);
        // kỹ năng mới thật sự hiện trên thanh thắng dữ liệu (event đổi tên kỹ năng, vd Muerta Spectral Blast thay Spectral Slug)
        const onBar = news.filter(id => newIds.includes(id));
        if (onBar.length) news.splice(0, news.length, ...onBar);
        if (news.length) {
            const pick = news.find(id => newIds.includes(id)) || news[0];
            const r = A[pick];
            const name = (r && r.name) || prettyId(pick, hero);
            const line1 = host.t(news.length > 1 ? 'tip.newMany' : (r ? 'tip.new' : 'tip.unknownNew'), { kind: kn, name, key: keyTxt(keys[pick]), n: news.length - 1 });
            return { line1: cut(line1), line2: r ? cut(lg === 'en' ? r.en : r.vi) : '' };
        }
        if (!ids.length) return null;
        const actives = ids.filter(id => A[id] && A[id].active);
        const pick = actives[0] || ids[0];
        const r = A[pick] || {};
        const H = agh();
        const up = H && H.heroes && H.heroes[hero] && (H.heroes[hero][p.kind] || []).find(u => u.ability === pick);
        const sent = up ? firstSentence(((lg === 'en' ? up.en : up.vi) || up.en || []).join(' '), num(rules().lineMax, 90)) : '';
        const line1 = host.t(ids.length > 1 ? 'tip.upMany' : 'tip.up', { kind: kn, name: r.name || prettyId(pick, hero), key: keyTxt(keys[pick]), n: ids.length - 1 });
        return { line1: cut(line1), line2: cut(sent || (lg === 'en' ? r.en : r.vi) || '') };
    }

    function step(gs, a) {
        const out = { tips: [], emit: [] };
        const set = (a && a.settings) || {};
        const lg = lang(a);
        const map = (gs && gs.map) || {};
        const heroObj = (gs && gs.hero) || {};
        const hero = str(heroObj.name).replace(/^npc_dota_hero_/, '');
        const clock = num(map.clock_time, num(map.game_time, 0));
        const match = str(map.matchid);
        if (!hero) return out;
        // trận mới / hero mới / giờ lùi (Hero Demo làm lại): chốt thống kê trận cũ
        if (st.hero && (hero !== st.hero || (match && st.match && match !== st.match) || (st.clock != null && clock + 30 < st.clock))) {
            const prevHero = st.hero, prevMatch = st.match;
            const rec = finish();
            if (rec) { rec.hero = prevHero; rec.matchId = prevMatch || null; save(rec); out.emit.push({ type: 'usage', data: rec }); }
        }
        const dt = st.clock == null ? 0 : Math.max(0, Math.min(2, clock - st.clock));
        st.hero = hero; st.match = match || st.match; st.clock = clock; st.mode = modeOf(map);
        const list = bar(gs);
        const keys = keysOf(list, game());
        const items = (gs && gs.items) || {};
        const hasItem = n => Object.keys(items).some(k => /^(slot|stash)\d+$/.test(k) && items[k] && items[k].name === n);
        for (const kind of ['scepter', 'shard']) {
            const now = heroObj['aghanims_' + kind] === true;
            if (now && !st.flags[kind]) {
                const blessing = kind === 'scepter' && !hasItem('item_ultimate_scepter');
                if (!st.seen) {
                    st.owned[kind] = { at: clock, blessing, midJoin: true };
                    startTrack(hero, kind, list, keys, [], clock);
                } else {
                    st.owned[kind] = { at: clock, blessing };
                    st.pend.push({ kind, blessing, before: st.prevBar.map(x => x.id), tries: 0, at: clock });
                }
            }
            st.flags[kind] = now;
        }
        st.seen = true;
        // chờ kỹ năng mới hiện trên thanh (tối đa waitPackets gói) rồi mới nhắc — để có phím
        const keep = [];
        for (const p of st.pend) {
            const newIds = grantedNew(hero, p.kind, list.map(x => x.id).filter(id => !p.before.includes(id)));
            if (!newIds.length && p.tries < num(rules().waitPackets, 3) && expectsNew(hero, p.kind)) { p.tries++; keep.push(p); continue; }
            startTrack(hero, p.kind, list, keys, newIds, p.at);
            if (set.tips !== false) {
                const t = purchaseTip(hero, p, list, keys, newIds, lg);
                if (t && t.line1) out.tips.push({ id: 'agha-' + p.kind, text: t.line1, sub: t.line2 || undefined, ttl: num(rules().ttl, 14), say: set.voice ? t.line1 : undefined });
            }
        }
        st.pend = keep;
        // theo dõi dùng / sẵn sàng mà chưa dùng
        const alive = heroObj.alive !== false;
        const disabled = heroObj.stunned === true || heroObj.silenced === true || heroObj.hexed === true;
        const lowHp = num(heroObj.health_percent, 100) < num(rules().lowHpPct, 25);
        for (const id of Object.keys(st.track)) {
            const t = st.track[id];
            const b = list.find(x => x.id === id);
            if (!b) continue; // không ở trên thanh (Morph, Kez đổi vũ khí, Rubick...) -> không tính
            t.seen = true;
            if (!t.key && keys[id]) t.key = keys[id];
            const startedCd = b.cd > 0.5 && t.prevCd <= 0.5;
            const usedCharge = b.ch != null && t.prevCh != null && b.ch < t.prevCh;
            if (startedCd || usedCharge) { t.used++; t.acc = 0; }
            t.prevCd = b.cd; t.prevCh = b.ch;
            const ready = b.level > 0 && b.canCast && b.cd <= 0 && alive && !disabled;
            if (ready && t.used === 0) t.acc += dt;
            if (!t.remind || t.used > 0 || set.remind === false || !ready || lowHp) continue;
            if (t.acc < num(cfg('remindAfterSec'), 60) || t.reminded >= num(rules().maxReminders, 2) || clock - t.lastR < num(cfg('repeatSec'), 180)) continue;
            t.reminded++; t.lastR = clock;
            const r = (use() && use().abilities && use().abilities[id]) || null;
            const text = host.t('tip.remind', { name: t.name, key: keyTxt(t.key), kind: kindName(t.kind, st.owned[t.kind] && st.owned[t.kind].blessing) });
            out.tips.push({ id: 'agha-remind-' + id, text: cut(text), sub: r ? cut(lg === 'en' ? r.en : r.vi) : undefined, ttl: num(rules().ttl, 14), say: set.voice ? text : undefined });
        }
        st.prevBar = list;
        return out;
    }

    function save(rec) {
        try {
            const h = host.kv && host.kv.get('history');
            const arr = Array.isArray(h) ? h : [];
            arr.push(Object.assign({ savedAt: host.now() }, rec));
            host.kv && host.kv.set('history', arr.slice(-30));
        } catch (e) { /* bỏ qua */ }
    }
    const clean = o => { if (!o.tips.length) delete o.tips; if (!o.emit.length) delete o.emit; return o; };

    return {
        api: 2,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            switch (method) {
                case 'event': {
                    const type = a.type;
                    if (type === 'gsi') return clean(step(a.data && a.data.gsi ? a.data.gsi : a.data, a));
                    if (type === 'matchEnd' || type === 'matchStart') {
                        const prevHero = st.hero, prevMatch = st.match;
                        const rec = finish();
                        if (rec) { rec.hero = prevHero; rec.matchId = prevMatch || null; save(rec); return { emit: [{ type: 'usage', data: rec }] }; }
                        return {};
                    }
                    return {};
                }
                case 'state': return { hero: st.hero, mode: st.mode, owned: st.owned, track: st.track };
                case 'history': { const h = host.kv && host.kv.get('history'); return Array.isArray(h) ? h : []; }
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create, bar, keysOf, firstSentence, prettyId };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
