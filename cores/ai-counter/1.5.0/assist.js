// CORE "ai-counter" — TRỢ LÝ (assist.js): hiểu câu hỏi + ngữ cảnh người chơi, trả lời TẤT ĐỊNH từ dữ liệu đã crawl.
// main.js gọi create(env) với các hàm dùng chung (dữ liệu hero / đồ / khắc chế / GSI). Model AI chỉ diễn đạt lại
// (main.js: facts "ask:<mã>" → model → guard); câu trả lời ở đây luôn tự đủ nghĩa khi KHÔNG có model.
//
// Chế độ (mode) — kịch bản người chơi (ghi chép đầy đủ: docs/CORE-API.md mục "Trợ lý AI theo chế độ"):
//   ranked  trận thường / xếp hạng: build theo dữ liệu ranked (STRATZ + build Haiku đã kiểm), tip lúc chờ bình thường
//   turbo   vàng / kinh nghiệm nhanh, hồi sinh nhanh: build theo dữ liệu turbo, tip lúc chờ ngắn hơn (luật modes.turbo.tips)
//   demo    Hero Demo: người chơi đang LUYỆN — ưu tiên combo / thứ tự skill / thử đồ; chọn được MỌI hero (không có
//           đội địch thật); không có logic "chờ hồi sinh", trả lời hiện ngay
//   event   event (Midway): chọn 1 trong 3 (core event-picks qua events:rankChoice), thứ tự skill của event,
//           không gợi ý đồ / skill mùa lễ hội ngoài event
// Thông tin ẨN: chỉ dùng GSI của CHÍNH người chơi + hero địch mà game cho thấy (bảng pick, do giao diện gửi lên).
(function (G) {
'use strict';

const okKey = s => typeof s === 'string' && /^[a-z0-9_]{2,60}$/.test(s);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
const BRACKETS = ['HERALD_GUARDIAN', 'CRUSADER_ARCHON', 'LEGEND_ANCIENT', 'DIVINE_IMMORTAL'];
const bracketOf = b => {
    if (BRACKETS.includes(b)) return b;
    const n = Number(b);
    if (!isFinite(n) || n <= 0) return 'LEGEND_ANCIENT';
    return n <= 2 ? 'HERALD_GUARDIAN' : n <= 4 ? 'CRUSADER_ARCHON' : n <= 6 ? 'LEGEND_ANCIENT' : 'DIVINE_IMMORTAL';
};

function create(env) {
    const { get, rules, t, heroes, items, itemName, costOf, goldLeft, parts, weak, counters, counterItems, needs, S } = env;
    const A = () => (rules().assist && typeof rules().assist === 'object') ? rules().assist : {};
    // hero theo key; hero chỉ có trong event (vd Bex) lấy từ dữ liệu event (không có id → không có số liệu trận thường)
    const hero = k => {
        const key = String(k || '').replace(/^npc_dota_hero_/, '');
        const h = heroes().byKey[key];
        if (h || !okKey(key)) return h || null;
        const hs = get('events/' + (env.eventId() || 'midway') + '/heroes.json');
        const x = hs && Array.isArray(hs.heroes) ? hs.heroes.find(e => e && e.key === key) : null;
        return x ? { id: null, key, name: String(x.name || key), event: true } : null;
    };
    const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
    const join = (list, sep) => list.filter(Boolean).join(sep || ', ');

    // ---------------- CHẾ ĐỘ ----------------
    // ctx do giao diện gửi (settings.mode của app: 'turbo' | 'rank' | 'demo' | null, role, bracket, pos)
    function modeNow() {
        const m = S.map || {};
        // đang trong trận: GSI còn gửi gói có hero (trong liveMs), chưa hết trận; giao diện báo ctx.live=false (cửa sổ lớn
        // thấy mất kết nối / về menu) thì coi như ngoài trận — hero / 10 hero của trận cũ không còn dùng
        const ended = /POST_GAME|DISCONNECT/i.test(String(m.state || ''));
        const live = !!(S.my && S.my.hero) && !ended && (env.now() - num(S.seenAt, 0) < num(A().liveMs, 15000)) && !(S.ctx && S.ctx.live === false);
        const custom = String(m.custom || '').replace(/\\/g, '/').toLowerCase();
        const name = String(m.name || '').toLowerCase();
        const md = get('knowledge/rules/modes.json') || {};
        if (live) {
            const ev = (A().events && typeof A().events === 'object') ? A().events : {};
            for (const id of Object.keys(ev)) {
                if ((Array.isArray(ev[id]) ? ev[id] : []).some(x => x && (custom.includes(String(x)) || name === String(x)))) return { kind: 'event', live, event: id };
            }
            const demo = (md.demoCustomContains || ['hero_demo']).some(x => x && custom.includes(String(x).toLowerCase()))
                || (md.demoNamePrefixes || ['hero_demo']).some(x => x && name.startsWith(String(x).toLowerCase()))
                || (md.demoMaps || []).includes(name);
            if (demo || (String(m.matchid || '') === '0' && custom)) return { kind: 'demo', live };
            if (/TURBO/i.test(String(m.mode || ''))) return { kind: 'turbo', live };
        }
        const c = String((S.ctx && S.ctx.mode) || '').toLowerCase();
        if (c === 'turbo') return { kind: 'turbo', live };
        if (c === 'demo') return { kind: 'demo', live };
        if (c === 'event' && !live) return { kind: 'ranked', live, eventTab: true };
        return { kind: 'ranked', live };
    }
    const prof = kind => {
        const ms = (A().modes && typeof A().modes === 'object') ? A().modes : {};
        return (ms[kind] && typeof ms[kind] === 'object') ? ms[kind] : (ms.ranked || {});
    };
    const dataMode = kind => (prof(kind).data === 'turbo' ? 'turbo' : 'ranked');

    // ---------------- HERO CỦA MÌNH + VỊ TRÍ ----------------
    function heroFile(h) { return h && h.id != null ? get('crawl/heroes/' + h.id + '.json') : null; }
    // hero của mình: tham số me > GSI (CHỈ khi đang trong trận) > hero đang mở ở cửa sổ lớn (Hero & Guide / Luyện hero)
    function myHero(a) {
        const live = modeNow().live;
        const k = (a && typeof a.me === 'string' && a.me) || (live && S.my && S.my.hero) || (S.ctx && S.ctx.hero) || '';
        return hero(k);
    }
    const ROLE_POS = { carry: [1], mid: [2], offlane: [3], support: [4, 5], safe: [1], hard: [5], soft: [4] };
    function posOf(h, kind, a) {
        const want = Number((a && a.pos) || (S.ctx && S.ctx.pos));
        if (want >= 1 && want <= 5) return { pos: want, why: 'pick' };
        const f = heroFile(h);
        const ps = (f && f.metaStats && f.metaStats.positions && f.metaStats.positions[dataMode(kind)]) || {};
        const games = p => num(ps[String(p)] && ps[String(p)].matches, 0);
        const role = String((S.ctx && S.ctx.role) || '').toLowerCase();
        const cand = ROLE_POS[role];
        if (cand) {
            const best = cand.slice().sort((x, y) => games(y) - games(x))[0];
            if (!Object.keys(ps).length || games(best) > 0) return { pos: best, why: 'role' };
        }
        let best = null;
        [1, 2, 3, 4, 5].forEach(p => { if (games(p) > 0 && (!best || games(p) > games(best))) best = p; });
        return { pos: best || 2, why: 'data' };
    }
    const posLabel = p => t('as.pos' + p);

    // ---------------- ĐỒ: lọc mùa lễ hội / tiêu hao / không mua được ----------------
    function game() { return env.game() || {}; }
    function seasonal(k) {
        const re = new RegExp(String(A().seasonalRe || 'dark_carnival|seasonal|frostivus|diretide|famango|_event|cheese'), 'i');
        return re.test(k);
    }
    function buyable(k, inEvent, phase) {
        if (!okKey(k)) return false;
        if (!inEvent && seasonal(k)) return false;
        const g = game()['item_' + k];
        if (g && String(g.ItemPurchasable) === '0') return false;
        const cost = costOf(k);
        if (!(cost > 0)) return false;
        if (phase !== 'start') {
            if (g && /consumable/.test(String(g.ItemQuality || ''))) return false;
            if (cost < num(A().minCoreCost, 400)) return false;
        }
        return true;
    }
    function crawlItems(h, kind, bracket) {
        const want = dataMode(kind);
        const b = bracketOf(bracket);
        const order = [b].concat(BRACKETS.filter(x => x !== b));
        for (const m of [want, want === 'turbo' ? 'ranked' : 'turbo']) {
            for (const br of order) {
                const f = get('crawl/items/' + m + '_' + br + '/' + h.id + '.json');
                if (f && f.positions) return { f, mode: m, bracket: br };
            }
        }
        return null;
    }
    const top = (list, n, ok) => (Array.isArray(list) ? list : []).filter(x => x && ok(String(x.key || '')))
        .sort((x, y) => num(y.count, 0) - num(x.count, 0)).slice(0, n).map(x => String(x.key));

    // build theo chế độ + vị trí: { pos, posNote, start, boots, core, sit, src }
    function buildOf(h, kind, a) {
        const inEvent = kind === 'event';
        const P = posOf(h, kind, a);
        const out = { pos: P.pos, posWhy: P.why, start: [], boots: [], core: [], sit: [], src: '', note: '' };
        const kb = get('knowledge/builds/' + h.key + '.json');
        const kps = (kb && kb.positions && typeof kb.positions === 'object') ? kb.positions : {};
        const near = ps => { // vị trí gần nhất có dữ liệu
            const ks = Object.keys(ps).map(Number).filter(x => x >= 1 && x <= 5);
            if (!ks.length) return null;
            return ks.sort((x, y) => Math.abs(x - P.pos) - Math.abs(y - P.pos) || x - y)[0];
        };
        const cr = crawlItems(h, kind, a && a.bracket != null ? a.bracket : S.ctx && S.ctx.bracket);
        // TURBO: dữ liệu turbo (STRATZ) trước — giờ đồ / vàng khác ranked; RANKED / DEMO: build Haiku đã kiểm trước
        const useKb = dataMode(kind) !== 'turbo' && Object.keys(kps).length;
        if (useKb) {
            const p = kps[String(P.pos)] ? P.pos : near(kps);
            const x = kps[String(p)] || {};
            if (p !== P.pos) out.note = t('as.pos_near', { want: posLabel(P.pos), got: posLabel(p) });
            out.pos = p;
            out.start = (x.start || []).filter(k => buyable(k, inEvent, 'start')).slice(0, 6);
            out.boots = x.boots && buyable(x.boots, inEvent) ? [x.boots] : [];
            out.core = (x.core || []).filter(k => buyable(k, inEvent));
            out.sit = (x.situational || []).filter(k => buyable(k, inEvent));
            out.src = 'build';
        }
        if (cr) {
            const ps = cr.f.positions;
            const p = ps[String(out.pos)] ? out.pos : near(ps);
            const x = ps[String(p)] || {};
            if (!useKb && p !== P.pos && p) { out.note = t('as.pos_near', { want: posLabel(P.pos), got: posLabel(p) }); out.pos = p; }
            const ok = phase => k => buyable(k, inEvent, phase);
            if (!out.start.length) out.start = top(x.start, 6, ok('start'));
            if (!out.boots.length) out.boots = top(x.boots, 1, ok('boots'));
            const seen = new Set(out.core.concat(out.sit, out.boots));
            const phase = (list, n) => top(list, 8, ok('core')).filter(k => !seen.has(k)).slice(0, n);
            if (out.core.length < 3) {
                const add = [].concat(phase(x.early, 2), phase(x.mid, 2), phase(x.late, 2));
                add.forEach(k => { if (!seen.has(k) && out.core.length < 5) { out.core.push(k); seen.add(k); } });
            }
            if (out.sit.length < 2) phase(x.late, 3).concat(phase(x.mid, 3)).forEach(k => { if (!seen.has(k) && out.sit.length < 3) { out.sit.push(k); seen.add(k); } });
            if (!out.src) out.src = 'crawl:' + cr.mode;
        }
        return out;
    }

    // ---------------- KỸ NĂNG ----------------
    function abilityInfo(key) {
        const ab = (env.abilities() || {})[key] || {};
        return { key, ult: /ULTIMATE/.test(String(ab.AbilityType || '')) };
    }
    function abilityName(h, key) {
        const f = heroFile(h);
        const a = ((f && f.abilities) || []).find(x => x && x.id === key);
        if (a && a.name) return a.name;
        return String(key).replace(h.key + '_', '').split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    }
    // Thứ tự nâng skill từ dữ liệu STRATZ (mỗi cấp: skill được nâng nhiều nhất). Mã số skill của STRATZ → tên skill:
    // các skill thường của hero có mã tăng dần theo thứ tự trong game (Q, W, E) — đúng cho mọi hero đã kiểm.
    function skillsOf(h, kind, a) {
        if (kind === 'event') {
            const so = get('events/' + (env.eventId() || 'midway') + '/skill-order.json');
            const x = so && so.heroes && so.heroes[h.key];
            if (x && Array.isArray(x.priority)) {
                const nm = id => { const s = (x.skills || []).find(q => q && q.id === id); return s ? s.name : id; };
                return { priority: x.priority.map(id => ({ key: id.replace(/_dc$/, ''), name: nm(id) })), early: (x.early || []).map(id => ({ key: id.replace(/_dc$/, ''), name: nm(id) })),
                    ult: x.ult ? { key: String(x.ult).replace(/_dc$/, ''), name: nm(x.ult) } : null, ultLevels: (so.defaults && so.defaults.ultLevels) || [6, 12, 18], src: 'event', why: x.why || '' };
            }
        }
        const f = heroFile(h);
        const abil = ((f && f.abilities) || []).map(x => x && x.id).filter(k => okKey(k) && !/empty|hidden/.test(k));
        const basic = abil.filter(k => !abilityInfo(k).ult);
        const ultKey = abil.find(k => abilityInfo(k).ult && !/invoke$/.test(k)) || null;
        const cr = crawlItems(h, kind, a && a.bracket);
        const P = posOf(h, kind, a);
        const pos = cr && (cr.f.positions[String(P.pos)] || Object.values(cr.f.positions)[0]);
        const list = (pos && Array.isArray(pos.skills)) ? pos.skills : [];
        const ids = Array.from(new Set(list.map(s => num(s && s.ability_id, 0)).filter(x => x > 0 && x !== 730))).sort((x, y) => x - y);
        if (!ids.length || ids.length > basic.length) return null;
        const map = {}; ids.forEach((id, i) => { map[id] = basic[i]; });
        const byLv = {};
        list.forEach(s => { const id = num(s && s.ability_id, 0); if (!map[id]) return; const lv = num(s.level, 0); if (!byLv[lv] || num(s.count, 0) > byLv[lv].count) byLv[lv] = { id, count: num(s.count, 0) }; });
        const seq = Object.keys(byLv).map(Number).sort((x, y) => x - y).map(lv => map[byLv[lv].id]);
        if (!seq.length) return null;
        const maxLv = h.key === 'invoker' ? 7 : 4;
        const pts = {}, doneAt = {};
        seq.forEach((k, i) => { pts[k] = (pts[k] || 0) + 1; if (pts[k] >= maxLv && doneAt[k] == null) doneAt[k] = i; });
        const used = Object.keys(pts);
        const firstAt = k => seq.indexOf(k);
        const prio = used.sort((x, y) => (doneAt[x] != null ? doneAt[x] : 1e3 + (maxLv - pts[x]) * 10 + firstAt(x)) - (doneAt[y] != null ? doneAt[y] : 1e3 + (maxLv - pts[y]) * 10 + firstAt(y)));
        basic.slice(0, ids.length).forEach(k => { if (!prio.includes(k)) prio.push(k); });
        const early = []; seq.forEach(k => { if (!early.includes(k)) early.push(k); });
        return { priority: prio.map(k => ({ key: k, name: abilityName(h, k) })), early: early.slice(0, 3).map(k => ({ key: k, name: abilityName(h, k) })),
            ult: ultKey ? { key: ultKey, name: abilityName(h, ultKey) } : null, ultLevels: h.key === 'invoker' ? [] : [6, 12, 18], src: 'crawl:' + (cr ? cr.mode : '') };
    }

    // ---------------- Ý ĐỊNH CÂU HỎI ----------------
    function intentOf(text) {
        const pad = ' ' + fold(text) + ' ';
        const list = Array.isArray(A().intents) ? A().intents : [];
        for (const it of list) {
            if (!it || !okKey(it.id)) continue;
            if ((Array.isArray(it.words) ? it.words : []).some(w => { const f = fold(w); return f && pad.indexOf(' ' + f + ' ') >= 0; })) return it.id;
        }
        return null;
    }
    // hero được nhắc trong câu (tên, tên tắt, không dấu) — dùng lại bộ tìm tên của main.js
    const named = text => { const p = env.parse(text); return p.hero ? hero(p.hero) : null; };
    const hasWords = (text, id) => {
        const pad = ' ' + fold(text) + ' ';
        const it = (Array.isArray(A().intents) ? A().intents : []).find(x => x && x.id === id);
        return !!it && (it.words || []).some(w => { const f = fold(w); return f && pad.indexOf(' ' + f + ' ') >= 0; });
    };

    // ---------------- CÁC CÂU TRẢ LỜI ----------------
    const icon = (kind, key, extra) => Object.assign({ kind, key, name: kind === 'item' ? itemName(key) : kind === 'hero' ? ((hero(key) || {}).name || key) : key }, extra || {});
    const ownedNow = () => (S.my && Array.isArray(S.my.items)) ? S.my.items.slice() : [];
    const isMe = h => !!(h && S.my && S.my.hero === h.key);

    // EVENT: đồ của event (antique / trang bị có trong event — data/events/<id>/heroes.json + hero-dossier.json),
    // KHÔNG dùng build trận thường (đồ event khác hẳn)
    function ansEventBuild(h, a) {
        const ev = env.eventId() || 'midway';
        const hs = get('events/' + ev + '/heroes.json');
        const hx = hs && Array.isArray(hs.heroes) ? hs.heroes.find(x => x && x.key === h.key) : null;
        const dos = (get('events/' + ev + '/hero-dossier.json') || {})[h.key] || {};
        const owned = isMe(h) ? ownedNow() : [];
        const rows = [], lines = [];
        const ant = ((hx && hx.items) || []).filter(x => x && okKey(x.id)).slice(0, 5);
        if (ant.length) {
            const evIcon = x => ({ kind: 'ev', key: x.id, name: String(x.name || x.id), src: typeof x.icon === 'string' && /^img\/[a-z0-9-]+\/[A-Za-z0-9_.-]+\.png$/.test(x.icon) ? x.icon : '', cost: num(x.cost, 0) || undefined,
                own: owned.some(k => k === x.id || k === 'dc_' + x.id || x.id === 'dc_' + k) || undefined });
            rows.push({ id: 'antique', label: t('as.row_antique'), icons: ant.map(evIcon) });
            lines.push(t('as.ev_antique', { hero: h.name, list: join(ant.slice(0, 3).map(x => x.name)) }));
        }
        const eq = (Array.isArray(dos.equipment) ? dos.equipment : []).map(k => String(k).replace(/^item_/, '')).filter(okKey).slice(0, 6);
        if (eq.length) {
            rows.push({ id: 'equip', label: t('as.row_equip'), icons: eq.map(k => icon('item', k, { own: owned.includes(k) || undefined })) });
            lines.push(t('as.ev_equip', { list: join(eq.slice(0, 4).map(itemName)) }));
        }
        const tips = ((hx && hx.tips) || dos.tips || []).filter(x => typeof x === 'string').slice(0, 1);
        tips.forEach(x => lines.push(x));
        if (!lines.length) lines.push(t('as.no_build', { hero: h.name }));
        return { intent: 'build', hero: h.key, name: h.name, title: t('as.t_build_ev', { hero: h.name }), lines, rows };
    }

    function ansBuild(h, kind, a, enemy) {
        if (kind === 'event') return ansEventBuild(h, a);
        const b = buildOf(h, kind, a);
        const me = isMe(h);
        const owned = me ? ownedNow() : [];
        const inside = new Set();
        const walk = k => parts(k).forEach(p => { if (!inside.has(p)) { inside.add(p); walk(p); } });
        owned.forEach(walk);
        const has = k => owned.includes(k) || inside.has(k);
        const core = b.core.slice(0, 5);
        const next = me ? core.concat(b.sit).find(k => !owned.includes(k) && !inside.has(k)) : null;
        const gold = next ? goldLeft(next, owned, S.my ? S.my.gold : 0) : null;
        const rows = [];
        const live = me && modeNow().live;
        if (!live || !owned.length) rows.push({ id: 'start', label: t('as.row_start'), icons: b.start.slice(0, 6).map(k => icon('item', k)) });
        rows.push({ id: 'core', label: t('as.row_core'), icons: b.boots.concat(core).map(k => icon('item', k, { own: has(k) || undefined, next: k === next || undefined, gold: k === next && gold ? gold : undefined, cost: costOf(k) || undefined })) });
        if (enemy) {
            const ws = weak(enemy, rules());
            const its = counterItems(ws, rules()).map(x => x.key).filter(k => buyable(k, kind === 'event'));
            if (its.length) rows.push({ id: 'vs', label: t('as.row_vs', { hero: enemy.name }), icons: its.map(k => icon('item', k, { own: has(k) || undefined })) });
        } else if (b.sit.length) rows.push({ id: 'sit', label: t('as.row_sit'), icons: b.sit.slice(0, 4).map(k => icon('item', k, { own: has(k) || undefined })) });
        const lines = [];
        lines.push(t('as.build_line', { hero: h.name, pos: posLabel(b.pos), list: join(core.map(itemName), ' → ') || t('as.no_data') }));
        if (next) lines.push(gold ? t('as.next_gold', { item: itemName(next), gold }) : t('as.next_now', { item: itemName(next) }));
        else if (b.boots.length) lines.push(t('as.boots', { item: itemName(b.boots[0]) }));
        if (enemy && rows.find(r => r.id === 'vs')) lines.push(t('as.vs_line', { hero: enemy.name, list: join(rows.find(r => r.id === 'vs').icons.map(x => x.name)) }));
        else if (b.sit.length) lines.push(t('as.sit_line', { list: join(b.sit.slice(0, 3).map(itemName)) }));
        if (b.note) lines.push(b.note);
        if (kind === 'turbo') lines.push(t('as.turbo_note'));
        const empty = !core.length && !b.start.length;
        return { intent: 'build', hero: h.key, name: h.name, title: t('as.t_build', { hero: h.name, pos: posLabel(b.pos) }), lines: empty ? [t('as.no_build', { hero: h.name })] : lines, rows: empty ? [] : rows };
    }

    function ansSkills(h, kind, a) {
        const s = skillsOf(h, kind, a);
        if (!s) return { intent: 'skills', hero: h.key, name: h.name, title: t('as.t_skills', { hero: h.name }), lines: [t('as.no_skills', { hero: h.name })], rows: [] };
        const lines = [t('as.skill_prio', { list: join(s.priority.map(x => x.name), ' → ') })];
        if (s.ult && s.ultLevels.length) lines.push(t('as.skill_ult', { name: s.ult.name, lv: s.ultLevels.join('/') }));
        if (s.early.length) lines.push(t('as.skill_early', { list: join(s.early.map(x => x.name)) }));
        if (s.why) lines.push(clip(s.why, 90));
        const ab = x => icon('ability', x.key, { name: x.name, event: s.src === 'event' || undefined });
        const rows = [{ id: 'prio', label: t('as.row_prio'), icons: s.priority.map(ab).concat(s.ult ? [ab(s.ult)] : []) }];
        return { intent: 'skills', hero: h.key, name: h.name, title: t('as.t_skills', { hero: h.name }), lines, rows };
    }

    function ansCombo(h, kind) {
        const lines = [], rows = [];
        if (h.key === 'invoker') {
            const iv = get('knowledge/combos/invoker.json');
            const late = S.clock != null && S.clock >= num(iv && iv.lateFromSeconds, 900);
            const want = late ? iv && iv.openLateGroup : iv && iv.openEarlyGroup;
            const list = ((iv && iv.combos) || []).filter(c => c && Array.isArray(c.steps) && (!c.requires || (S.my && (S.my.items || []).includes(c.requires === 'scepter' ? 'ultimate_scepter' : c.requires))));
            const pick = list.filter(c => c.group === want).concat(list.filter(c => c.group !== want)).slice(0, 2);
            pick.forEach((c, i) => {
                const sp = c.steps.map(k => ((iv.spells || {})[k] || {}));
                lines.push(clip(c.name + ': ' + (c.tip || ''), 110));
                rows.push({ id: 'c' + i, label: clip(c.name, 40), icons: c.steps.map((k, j) => icon('ability', k, { name: sp[j].name || k, keys: sp[j].keys || undefined })) });
            });
        } else {
            const tr = get('training/' + h.key + '.json');
            ((tr && tr.combos) || []).filter(c => c && Array.isArray(c.steps)).slice(0, 2).forEach((c, i) => {
                lines.push(clip(c.name + ': ' + (c.explain || ''), 110));
                rows.push({ id: 'c' + i, label: clip(c.name, 40), icons: c.steps.filter(okKey).map(k => (/^item_/.test(k) ? icon('item', k.slice(5)) : icon('ability', k, { name: abilityName(h, k) }))) });
            });
        }
        if (!lines.length) lines.push(t('as.no_combo', { hero: h.name }));
        if (kind === 'demo') lines.push(t('as.demo_combo'));
        return { intent: 'combo', hero: h.key, name: h.name, title: t('as.t_combo', { hero: h.name }), lines, rows };
    }

    function ansLane(h, kind, a) {
        const tr = get('training/' + h.key + '.json');
        const P = posOf(h, kind, a);
        const lines = [t('as.lane_pos', { hero: h.name, pos: posLabel(P.pos) })];
        if (tr && tr.intro && tr.intro.lane) lines.push(clip(tr.intro.lane, 120));
        const syn = ((tr && tr.synergy) || []).filter(x => x && hero(x.ally)).sort((x, y) => num(y.strength, 0) - num(x.strength, 0)).slice(0, 3);
        if (syn.length) lines.push(t('as.lane_syn', { list: join(syn.map(x => hero(x.ally).name)) }));
        const rows = syn.length ? [{ id: 'syn', label: t('as.row_syn'), icons: syn.map(x => icon('hero', x.ally)) }] : [];
        return { intent: 'lane', hero: h.key, name: h.name, title: t('as.t_lane', { hero: h.name }), lines, rows, model: lines.length > 1 };
    }

    function ansCounter(target, kind, a) {
        const r = rules();
        const cs = counters(target, bracketOf(a && a.bracket != null ? a.bracket : S.ctx && S.ctx.bracket), r);
        const ws = weak(target, r);
        const its = counterItems(ws, r).filter(x => buyable(x.key, kind === 'event'));
        const lines = [];
        const me = myHero(a);
        if (me && me.key !== target.key) {
            const ns = needs(target.key, me.key, isMe(me) ? ownedNow() : []);
            ns.slice(0, 3).forEach(n => {
                if (n.have && n.have.kind === 'skill') lines.push(t('fx.have_skill', { skill: n.have.name, act: n.act, hero: target.name }));
                else if (n.have) lines.push(t('fx.have_item', { item: n.have.name, act: n.act, hero: target.name }));
                else if (n.buy.length) lines.push(t('fx.gap', { act: n.act, hero: target.name, item: itemName(n.buy[0]) }));
            });
        }
        if (!lines.length) {
            if (ws.length) lines.push(t('t.weak', { hero: target.name, list: ws.map(w => w.label).join(', ') }));
            if (its.length) lines.push(t('t.items', { list: its.map(i => i.name).join(', ') }));
        }
        if (cs.length && kind !== 'demo') lines.push(t('as.pick_line', { list: join(cs.map(c => c.name)) }));
        if (!lines.length) lines.push(t('t.none', { hero: target.name }));
        const rows = [];
        if (its.length) rows.push({ id: 'items', label: t('as.row_items'), icons: its.map(i => icon('item', i.key)) });
        if (cs.length) rows.push({ id: 'heroes', label: t('as.row_heroes'), icons: cs.map(c => icon('hero', c.key, { pct: c.pct })) });
        return { intent: 'counter', hero: target.key, name: target.name, target: target.key, title: t('aic.title_hero', { hero: target.name }), lines, rows, model: true, canFocus: modeNow().live && (kind === 'ranked' || kind === 'turbo') };
    }

    function ansCountered(h, kind, a) {
        const r = rules();
        const cs = counters(h, bracketOf(a && a.bracket != null ? a.bracket : S.ctx && S.ctx.bracket), r);
        const ws = weak(h, r);
        const fix = (A().selfFix && typeof A().selfFix === 'object') ? A().selfFix : {};
        const its = [];
        ws.forEach(w => (Array.isArray(fix[w.tag]) ? fix[w.tag] : []).forEach(k => { if (!its.includes(k) && buyable(k, kind === 'event') && its.length < 4) its.push(k); }));
        const lines = [];
        if (cs.length) lines.push(t('as.feared', { hero: h.name, list: join(cs.map(c => c.name)) }));
        if (ws.length) lines.push(t('t.weak', { hero: h.name, list: ws.map(w => w.label).join(', ') }));
        if (its.length) lines.push(t('as.self_fix', { list: join(its.map(itemName)) }));
        if (!lines.length) lines.push(t('t.none', { hero: h.name }));
        const rows = [];
        if (cs.length) rows.push({ id: 'heroes', label: t('as.row_feared'), icons: cs.map(c => icon('hero', c.key, { pct: c.pct })) });
        if (its.length) rows.push({ id: 'items', label: t('as.row_fix'), icons: its.map(k => icon('item', k)) });
        return { intent: 'countered', hero: h.key, name: h.name, title: t('as.t_countered', { hero: h.name }), lines, rows, model: true };
    }

    // nên pick gì: CHỈ hero địch công khai (bảng pick do giao diện gửi) — cộng lợi thế đối đầu
    function ansDraft(kind, a) {
        const enemies = (Array.isArray(a.enemies) ? a.enemies : []).map(hero).filter(Boolean).slice(0, 5);
        if (!enemies.length) return { intent: 'draft', title: t('as.t_draft'), lines: [t('as.draft_none')], rows: [] };
        const m = get('crawl/matchups/ranked_' + bracketOf(a.bracket != null ? a.bracket : S.ctx && S.ctx.bracket) + '.json');
        const H = heroes();
        const score = {};
        const min = num(rules().minGames, 300);
        enemies.forEach(e => {
            const row = m && m.vs && m.vs[String(e.id)];
            if (!row) return;
            Object.keys(row).forEach(id => {
                const x = row[id], c = H.byId[id];
                if (!c || enemies.includes(c) || num(x && x.matches, 0) < min) return;
                score[c.key] = (score[c.key] || 0) - num(x.advantage, 0);
            });
        });
        const best = Object.keys(score).sort((x, y) => score[y] - score[x]).slice(0, 4);
        const lines = best.length ? [t('as.draft_line', { list: join(best.map(k => hero(k).name)), n: enemies.length })] : [t('as.no_data')];
        return { intent: 'draft', title: t('as.t_draft'), lines, rows: best.length ? [{ id: 'picks', label: t('as.row_picks'), icons: best.map(k => icon('hero', k, { pct: Math.round(score[k] * 1000) / 10 })) }] : [] };
    }

    // GẬY XANH / SHARD: thẳng từ data/knowledge/aghanim.json (số đã điền theo bản game) — không cần model
    function ansAgha(h, kind, which, text, a) {
        const D = get('knowledge/aghanim.json');
        const x = D && D.heroes && D.heroes[h.key];
        const itemKey = which === 'shard' ? 'aghanims_shard' : 'ultimate_scepter';
        const title = t(which === 'shard' ? 'as.t_shard' : 'as.t_scepter', { hero: h.name });
        const en = !!(a && a.lang === 'en');
        const hud = !!(a && a.queue === true); // khung nhỏ trong trận: 1–2 dòng ngắn + icon; cửa sổ lớn: đủ chữ (full)
        if (!x) return { intent: which, hero: h.key, name: h.name, title, lines: [t('as.agha_none', { hero: h.name, item: itemName(itemKey) })], rows: [] };
        const list = Array.isArray(x[which]) ? x[which] : [];
        // câu ngắn: câu đầu (thêm câu thứ hai nếu câu đầu quá ngắn, vd "Tăng tầm.")
        const brief = s => {
            const parts = String(s || '').match(/.+?[.!?…](?=\s|$)|.+$/g) || []; // dấu chấm thập phân (0.2) không cắt câu
            let out = (parts[0] || '').trim();
            if (out.length < 40 && parts[1]) out += ' ' + parts[1].trim();
            return out;
        };
        // gộp kỹ năng có cùng mô tả (Invoker: Quas / Wex / Exort cùng "Tăng 1 cấp")
        const groups = [];
        list.forEach(e => {
            const body = (en ? e.en : (e.vi || e.en)) || [];
            const key = e.noText ? '#' + e.ability : body.join(' ');
            const g = groups.find(q => q.key === key && !e.noText && q.type === e.type);
            if (g) g.names.push(e.name); else groups.push({ key, type: e.type, noText: !!e.noText, names: [e.name], body, ability: e.ability });
        });
        const head = g => (g.type === 'new' ? t('as.agha_new', { name: g.names.join(', ') }) : g.noText ? t('as.agha_notext', { name: g.names.join(', ') }) : g.names.join(', '));
        const short = groups.map(g => (g.noText ? head(g) : head(g) + ': ' + brief(g.body[0])));
        const long = groups.map(g => (g.noText ? head(g) : head(g) + ': ' + g.body.join(' ')));
        const pre = [], post = [];
        if (!list.length) post.push(t('as.agha_none', { hero: h.name, item: itemName(itemKey) }));
        const own = isMe(h) && ownedNow().includes(itemKey);
        if (own) pre.push(t('as.agha_own', { item: itemName(itemKey) }));
        // event: cửa hàng của event có bán không (đồ event khác cửa hàng thường)
        if (kind === 'event') {
            const ev = env.eventId() || 'midway';
            const raw = JSON.stringify(get('events/' + ev + '/items.json') || '');
            post.push(raw.includes(itemKey) ? t('as.agha_ev_yes', { item: itemName(itemKey) }) : t('as.agha_ev_no', { item: itemName(itemKey) }));
        }
        const buyQ = (Array.isArray(A().buyWords) ? A().buyWords : []).some(w => { const f = fold(w); return f && (' ' + fold(text) + ' ').indexOf(' ' + f + ' ') >= 0; });
        const bl = buyLine(h, kind, which, x.buy, a) || (buyQ ? t('as.agha_buy_none', { hero: h.name, item: itemName(itemKey) }) : '');
        if (bl) { if (buyQ) pre.push(bl); else post.push(bl); }
        const lines = hud ? pre.concat(short).concat(post).slice(0, Math.max(2, pre.length + 1)) : pre.concat(short, post);
        const full = pre.concat(long, post);
        const rows = [{ id: 'agha', label: '', icons: [icon('item', itemKey, { own: own || undefined })].concat(groups.filter(g => g.ability).slice(0, 4).map(g => icon('ability', g.ability, { name: g.names[0] }))) }];
        return { intent: which, hero: h.key, name: h.name, title, lines, full, rows };
    }
    // số liệu mua: build lõi / tình huống ở vị trí của mình, STRATZ (giai đoạn hay mua, tỉ lệ thắng), phút hoàn thành
    function buyLine(h, kind, which, buy, a) {
        const b = buy && buy[which];
        if (!b) return '';
        const P = posOf(h, kind, a);
        const pos = String(P.pos);
        const dm = dataMode(kind);
        const st = (b[dm] && b[dm][pos]) || null;
        const tm = (b.timing && b.timing[pos]) || null;
        const where = b.build && b.build[pos];
        const bits = [];
        if (where) bits.push(t(where === 'core' ? 'as.agha_core' : 'as.agha_sit'));
        if (st) bits.push(t('as.agha_phase_' + st.phase) + (st.winrate != null ? ' ' + t('as.agha_wr', { wr: st.winrate }) : ''));
        if (tm && tm.median && kind !== 'turbo') bits.push(t('as.agha_min', { min: Math.round(tm.median) }));
        if (!bits.length) {
            const other = Object.keys((b[dm] || {})).map(Number).filter(Boolean);
            if (other.length) return t('as.agha_other_pos', { item: itemName(which === 'shard' ? 'aghanims_shard' : 'ultimate_scepter'), list: other.map(p => posLabel(p)).join(', ') });
            return '';
        }
        return t('as.agha_buy', { pos: posLabel(P.pos), list: bits.join(' · ') });
    }
    // chỉ chọn hero (chip "!") không kèm câu hỏi → tóm tắt: lên đồ + gậy xanh + khắc chế
    function ansOverview(h, kind, a) {
        const b = ansBuild(h, kind, a);
        const g = ansAgha(h, kind, 'scepter', '', a);
        const c = ansCountered(h, kind, a);
        const lines = [b.lines[0], g.lines[0] ? t('as.ov_scepter', { line: g.lines[0] }) : '', c.lines[0]].filter(Boolean);
        return { intent: 'overview', hero: h.key, name: h.name, title: h.name, lines, rows: (b.rows || []).filter(r => r.id === 'core').concat(g.rows || []) };
    }

    function ansMe(kind) {
        const me = myHero({});
        const lv = S.my && S.my.level;
        const label = t('as.mode_' + kind);
        if (!me) return { intent: 'me', title: t('as.t_me'), lines: [t('as.me_none', { mode: label })], rows: [] };
        const lines = [lv ? t('as.me_lv', { hero: me.name, lv, mode: label }) : t('as.me', { hero: me.name, mode: label })];
        return { intent: 'me', hero: me.key, name: me.name, title: t('as.t_me'), lines, rows: [{ id: 'me', label: '', icons: [icon('hero', me.key)] }] };
    }
    function ansHelp(kind) {
        const ex = (A().examples && A().examples[kind]) || (A().examples && A().examples.ranked) || [];
        return { intent: 'help', title: t('as.t_help'), lines: [t('as.help', { list: join(ex.map(x => '“' + x + '”')) })], rows: [] };
    }

    // ---------------- ĐIỂM VÀO ----------------
    // ask {text?, intent?, hero?, target?, enemies?, me?, pos?, bracket?, lang} → câu trả lời có cấu trúc
    function ask(a) {
        a = a || {};
        if (a.ctx && typeof a.ctx === 'object') setCtx(a.ctx);
        const M = modeNow();
        const kind = M.kind;
        const text = String(a.text || '').slice(0, 200);
        let intent = okKey(a.intent) ? a.intent : (text ? intentOf(text) : null);
        let subject = hero(a.hero) || (text ? named(text) : null);
        const target = hero(a.target);
        const me = myHero(a);
        if (!intent && subject && a.overview === true) intent = 'overview'; // chip "!hero" không kèm câu hỏi → tóm tắt hero
        if (!intent && subject) intent = 'counter'; // chỉ gõ tên hero → cách khắc chế hero đó
        const other = subject && (!me || subject.key !== me.key) ? subject : null; // hero được nhắc, không phải hero mình
        // "ai khắc chế Sniper" / "pick gì vs Drow" có tên hero khác → khắc chế hero đó
        if ((intent === 'countered' || intent === 'draft') && other) intent = 'counter';
        // "lên đồ gì chống Medusa": build CỦA MÌNH + hàng đồ chống Medusa (chưa biết hero mình → khắc chế Medusa)
        let vsEnemy = null;
        if (intent === 'build' && other && hasWords(text, 'counter')) {
            if (me) { vsEnemy = other; subject = me; } else intent = 'counter';
        }
        if (!intent) return finish(ansHelp(kind), M);
        if (intent === 'me') return finish(ansMe(kind), M);
        if (intent === 'help') return finish(ansHelp(kind), M);
        if (intent === 'draft') return finish(ansDraft(kind, a), M);
        if (intent === 'pick3') return finish({ intent: 'pick3', title: t('as.t_pick3'), lines: [M.kind === 'event' ? t('as.pick3_hint') : t('as.pick3_off')], rows: [], pick3: M.kind === 'event' }, M);
        if (intent === 'counter') {
            const x = target || (subject && (!me || subject.key !== me.key || a.hero) ? subject : null);
            if (!x) return finish({ intent: 'counter', need: 'target', title: t('as.t_pick_target'), lines: [t('as.pick_target')], rows: [] }, M);
            return finish(ansCounter(x, kind, a), M);
        }
        const h = subject || me;
        if (!h) return finish({ intent, need: 'hero', title: t('as.t_pick_hero'), lines: [t('as.pick_hero')], rows: [] }, M);
        if (intent === 'countered') return finish(ansCountered(h, kind, a), M);
        if (intent === 'build') return finish(ansBuild(h, kind, a, target || vsEnemy), M);
        if (intent === 'skills') return finish(ansSkills(h, kind, a), M);
        if (intent === 'combo') return finish(ansCombo(h, kind), M);
        if (intent === 'lane') return finish(ansLane(h, kind, a), M);
        if (intent === 'scepter' || intent === 'shard') return finish(ansAgha(h, kind, intent, text, a), M);
        if (intent === 'overview') return finish(ansOverview(h, kind, a), M);
        return finish(ansHelp(kind), M);
    }
    function finish(r, M) {
        r.ok = true;
        r.mode = { kind: M.kind, live: M.live, event: M.event || null, label: t('as.mode_' + M.kind) };
        r.lines = (r.lines || []).filter(Boolean).map(s => clip(s, num(A().lineChars, 140)));
        r.rows = (r.rows || []).filter(x => x && x.icons && x.icons.length).slice(0, 3);
        return r;
    }

    function setCtx(c) {
        if (!c || typeof c !== 'object') return { ok: true };
        S.ctx = S.ctx || {};
        ['mode', 'role', 'hero'].forEach(k => { if (typeof c[k] === 'string' || c[k] === null) S.ctx[k] = c[k] ? String(c[k]).slice(0, 30) : null; });
        if (typeof c.live === 'boolean' || c.live === null) S.ctx.live = c.live;
        if (c.bracket != null && isFinite(Number(c.bracket))) S.ctx.bracket = Number(c.bracket);
        if (c.pos != null) S.ctx.pos = Number(c.pos) >= 1 && Number(c.pos) <= 5 ? Number(c.pos) : null;
        return { ok: true };
    }

    // context → { mode, my, quick:[{id}], event? } — giao diện vẽ nút nhanh theo chế độ
    function context(a) {
        if (a && a.ctx) setCtx(a.ctx);
        const M = modeNow();
        const me = myHero({});
        const quick = (prof(M.kind).quick || ['build', 'counter', 'skills', 'combo']).filter(okKey).filter(id => id !== 'pick3' || M.kind === 'event').slice(0, 5);
        return {
            ok: true, mode: { kind: M.kind, live: M.live, event: M.event || null, label: t('as.mode_' + M.kind) },
            my: me ? { key: me.key, name: me.name, level: S.my && S.my.level || null } : null,
            quick: quick.map(id => ({ id, label: t('as.q_' + id) })),
            stage: stageNow(),
            focus: S.focus ? { key: S.focus.key, name: S.focus.name } : null,
            // phạm vi danh sách chọn hero theo chế độ: trận thật = 10 hero của trận (giao diện lấy từ bảng pick công khai);
            // Hero Demo = hero của mình + hero vừa xem gần đây; event = hero của event (dữ liệu event)
            hideSec: num(A().hideSec, 14),
            scope: M.kind === 'event' ? 'event' : M.kind === 'demo' ? 'demo' : M.live ? 'match' : 'all',
            eventHeroes: M.kind === 'event' || M.eventTab ? eventHeroes(M.event || env.eventId()) : undefined,
        };
    }
    // KỸ NĂNG CỦA 1 HERO cho khung phải (Hero & Guide / Luyện hero) — core:call 'skills' {hero, lang}:
    // icon, tên (tiếng Anh, như trong game), phím, hồi chiêu / mana theo cấp (crawl/heroes/<id>.json), mô tả
    // (chưa có bản dịch skill → tiếng Anh), nội tại (game abilities.json Innate), huy hiệu Gậy xanh / Shard
    // (dòng nâng cấp lấy từ knowledge/aghanim.json — đã dịch), skill chỉ có khi có Gậy / Shard (IsGrantedBy*).
    function skills(a) {
        a = a || {};
        const en = a.lang === 'en';
        const h = typeof a.hero === 'number' ? heroes().byId[String(a.hero)] || null : hero(a.hero);
        if (!h) return { ok: false, error: 'hero' };
        const f = heroFile(h);
        const list = ((f && f.abilities) || []).filter(x => x && okKey(x.id) && !/(^|_)empty\d*$|^generic_hidden|^special_bonus|^plus_|^seasonal_|attribute_bonus/.test(x.id));
        if (!list.length) return { ok: false, error: 'no_data', hero: h.key, name: h.name };
        const G = env.abilities() || {};
        const D = get('knowledge/aghanim.json');
        const AG = (D && D.heroes && D.heroes[h.key]) || {};
        const spells = ((get('knowledge/combos/' + h.key + '.json') || {}).spells) || {};
        const hidden = x => /hidden/i.test(String(x.behavior || ''));
        const lv = v => {
            const arr = Array.isArray(v) ? v.map(String) : typeof v === 'string' || typeof v === 'number' ? String(v).trim().split(/\s*\/\s*|\s+/) : [];
            const out = arr.map(x => x.replace(/^(-?\d+)\.0+$/, '$1')).filter(x => /^-?\d+(\.\d+)?$/.test(x));
            if (!out.length || out.every(x => Number(x) === 0)) return [];
            return out.every(x => x === out[0]) ? [out[0]] : out;
        };
        // phím theo thanh skill của game (thứ tự ô Ability1.. trong game/<bản>/heroes.json): skill tối thượng = R,
        // 3 skill thường đầu = Q W E, còn lại (kể cả skill Gậy / Shard cho) = D F. Nội tại thụ động không có ô.
        const HG = (env.gameHeroes && env.gameHeroes()) || {};
        const gh = HG['npc_dota_hero_' + h.key] || {};
        const slots = []; for (let i = 1; i <= 30; i++) if (typeof gh['Ability' + i] === 'string') slots.push(gh['Ability' + i]);
        const ord = id => { const k = slots.indexOf(id); return k >= 0 ? k : 100 + list.findIndex(x => x.id === id); };
        const isUlt = id => /ULTIMATE/.test(String((G[id] || {}).AbilityType || ''));
        const grantedOf = id => String((G[id] || {}).IsGrantedByScepter || '') === '1' || String((G[id] || {}).IsGrantedByShard || '') === '1';
        const onBar = list.filter(x => !hidden(x) && !(String((G[x.id] || {}).Innate || '') === '1' && !lv(x.cooldown).length))
            .sort((p, q) => (grantedOf(p.id) - grantedOf(q.id)) || (ord(p.id) - ord(q.id)));
        const keyOf = {}; let slot = 0; const extra = ['D', 'F'];
        const ultX = onBar.find(x => isUlt(x.id) && !grantedOf(x.id)) || (onBar.length && !onBar.some(x => isUlt(x.id)) ? onBar[onBar.length - 1] : null);
        onBar.forEach(x => { keyOf[x.id] = x === ultX ? 'R' : (!grantedOf(x.id) && slot < 3) ? ['Q', 'W', 'E'][slot++] : (extra.shift() || ''); });
        const up = (kind, id) => (Array.isArray(AG[kind]) ? AG[kind] : []).filter(e => e && e.ability === id)
            .map(e => ({ type: e.type === 'new' ? 'new' : 'upgrade', text: e.noText ? '' : ((en ? e.en : (e.vi || e.en)) || []).join(' ') }));
        const out = list.map(x => {
            const g = G[x.id] || {};
            const innate = String(g.Innate || '') === '1';
            const granted = String(g.IsGrantedByScepter || '') === '1' ? 'scepter' : String(g.IsGrantedByShard || '') === '1' ? 'shard' : null;
            const orb = spells[x.id] && typeof spells[x.id].keys === 'string' ? spells[x.id].keys : '';
            const sc = up('scepter', x.id), sh = up('shard', x.id);
            return {
                id: x.id, name: String(x.name || x.id), icon: 'abilities/' + x.id + '.png',
                key: orb || keyOf[x.id] || '', innate, ult: /ULTIMATE/.test(String(g.AbilityType || '')), granted,
                hidden: hidden(x) && !orb && !innate && !granted,
                behavior: String((en ? x.behavior : (x.behaviorVi || x.behavior)) || '').split(/\s*,\s*/).filter(w => w && !/^hidden$/i.test(w)).join(', '),
                cd: lv(x.cooldown), mana: lv(x.manaCost),
                desc: String(x.desc || '').replace(/\s+/g, ' ').trim(),
                scepter: sc.length ? sc : null, shard: sh.length ? sh : null,
            };
        });
        // nội tại lên đầu, skill phụ (ẩn, không phím) xuống cuối; còn lại giữ thứ tự của game
        const rank = s => (s.innate && !s.key ? 0 : s.hidden ? 2 : 1);
        const kr = s => ['Q', 'W', 'E', 'D', 'F', 'R'].indexOf(s.key);
        out.sort((p, q) => (rank(p) - rank(q)) || ((kr(p) < 0 ? 9 : kr(p)) - (kr(q) < 0 ? 9 : kr(q))) || (ord(p.id) - ord(q.id)));
        return { ok: true, hero: h.key, id: h.id, name: h.name, lang: en ? 'en' : 'vi', skills: out.slice(0, 40) };
    }
    function eventHeroes(ev) {
        const hs = ev && get('events/' + ev + '/heroes.json');
        return (hs && Array.isArray(hs.heroes) ? hs.heroes : []).filter(x => x && okKey(x.key)).map(x => ({ key: x.key, name: String(x.name || x.key), icon: typeof x.heroIcon === 'string' ? x.heroIcon : '' })).slice(0, 60);
    }
    function stageNow() {
        const st = Array.isArray(A().eventStages) ? A().eventStages : [[0, 'early'], [720, 'mid'], [1500, 'late']];
        let s = 'early';
        st.forEach(x => { if (Array.isArray(x) && S.clock != null && S.clock >= num(x[0], 0) && typeof x[1] === 'string') s = x[1]; });
        return s;
    }
    // pool {stage?} → các lựa chọn của event cho hero mình (để bấm 3 cái đang được mời). Xếp hạng do core event-picks.
    function pool(a) {
        const M = modeNow();
        const ev = M.event || (a && typeof a.event === 'string' && okKey(a.event) ? a.event : '') || env.eventId();
        const me = myHero(a || {});
        const p = ev && get('events/' + ev + '/picks.json');
        if (!p) return { ok: false, error: 'no_event' };
        const icons = (get('events/' + ev + '/augment-icons.json') || {}).byId || {};
        // icon: augment → icon skill (augment-icons.json); souvenir / augment của hero → heroes.json của event
        const evIcon = {};
        const hs = get('events/' + ev + '/heroes.json');
        const hh = me && hs && Array.isArray(hs.heroes) ? hs.heroes.find(x => x && x.key === me.key) : null;
        if (hh) {
            (hh.augments || []).forEach(g => (g.items || []).forEach(it => { if (it && it.id && typeof g.icon === 'string') evIcon[it.id] = g.icon; }));
            (hh.souvenirs || []).forEach(it => { if (it && it.id && typeof it.icon === 'string') evIcon[it.id] = it.icon; });
        }
        ((get('events/' + ev + '/souvenirs.json') || {}).items || []).forEach(it => {
            const m = it && typeof it.iconUrl === 'string' && /^\/icons\/([0-9a-f]{6,40}\.png)$/.exec(it.iconUrl);
            if (m && it.id && !evIcon[it.id]) evIcon[it.id] = 'img/souvenirs/' + m[1];
        });
        const okIcon = s => (typeof s === 'string' && /^img\/[a-z0-9-]+\/[A-Za-z0-9_.-]+\.png$/.test(s) ? s : '');
        const iconOf = id => okIcon(evIcon[id]) || (icons[id] && typeof icons[id].iconKey === 'string' && /^(abilities|items)\/[A-Za-z0-9_.-]+\.png$/.test(icons[id].iconKey) ? 'img/' + icons[id].iconKey : '');
        const opt = (id, x, own) => ({ id, name: String((x && x.name) || id), kind: String((x && (x.kind || x.cat)) || ''), own: !!own, icon: iconOf(id) });
        const hx = me && p.heroes && p.heroes[me.key];
        const list = [];
        if (hx && hx.options) Object.keys(hx.options).forEach(id => list.push(opt(id, hx.options[id], true)));
        Object.keys(p.shared || {}).forEach(id => list.push(opt(id, p.shared[id], false)));
        return { ok: true, event: ev, hero: me ? me.key : null, stage: (a && a.stage) || stageNow(), list: list.slice(0, 400) };
    }

    return { ask, context, setCtx, pool, skills, modeNow, prof, buildOf, skillsOf, intentOf, posOf };
}

const api = { create, fold, bracketOf };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.mods = G.__dc.mods || {}; G.__dc.mods.assist = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
