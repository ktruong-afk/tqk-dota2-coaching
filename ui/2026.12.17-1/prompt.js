// Ô PROMPT dùng chung (cửa sổ lớn: panel trái · trong trận: popover của hub phải).
//   @  → 10 hero TRONG TRẬN (hiện đủ 10, các loại khác tối đa 8 dòng) (Draft / session)        — hỏi AI kèm dữ kiện của đúng các hero đó
//   #  → TOÀN BỘ ITEM (cả neutral artifact / ngọc)   — trả lời tại chỗ: mô tả + kỹ năng + mẹo dùng
//   !  → TOÀN BỘ HERO                                — xem thông tin hero đó
// Token chèn thành chip (giữ id), Backspace xoá cả chip. ↑ trong ô trống = gọi lại câu cũ (10 câu).
// Cách bắt trigger / chip / Backspace / vị trí dropdown tham khảo TagAutocompleteEngine.js + line-autocomplete.js
// của Logic Writer (viết lại gọn cho app này).
// DotaPrompt.mount(el, { mode: 'main' | 'hud', context: async () => ({...}), onAnswer: ans => {} })
//   ans = { kind: 'item'|'hero'|'ai'|'local'|'error'|'busy', title, head, lines:[], warn:[], actions:[{label, run}] }
(() => {
    const api = window.dota;
    const { el, fileUrl } = window.DotaShared;
    const HIST_KEY = 'promptHistory';
    const MAX_ROWS = 8;

    // ---------- dữ liệu dùng chung (nạp 1 lần) ----------
    const data = { ready: null, heroes: [], byId: {}, items: [], itemByKey: {}, imgBase: '', rules: {}, ai: false };
    // Tên tắt hay gõ → key item
    const ALIAS = {
        bkb: 'black_king_bar', blink: 'blink', aghs: 'ultimate_scepter', scepter: 'ultimate_scepter', shard: 'aghanims_shard',
        euls: 'cyclone', eul: 'cyclone', deso: 'desolator', mkb: 'monkey_king_bar', bot: 'travel_boots', tp: 'tpscroll',
        salve: 'flask', mango: 'enchanted_mango', wand: 'magic_wand', stick: 'magic_stick', sb: 'invis_sword', shadowblade: 'invis_sword',
        silver: 'silver_edge', linken: 'sphere', linkens: 'sphere', lotus: 'lotus_orb', crimson: 'crimson_guard', halberd: 'heavens_halberd',
        bf: 'bfury', battlefury: 'bfury', vlad: 'vladmir', vlads: 'vladmir', midas: 'hand_of_midas', phase: 'phase_boots', treads: 'power_treads',
        arcane: 'arcane_boots', octa: 'octarine_core', sny: 'sange_and_yasha', daedalus: 'greater_crit', crit: 'lesser_crit', abyssal: 'abyssal_blade',
        hex: 'sheepstick', atos: 'rod_of_atos', force: 'force_staff', glimmer: 'glimmer_cape', solar: 'solar_crest', shiva: 'shivas_guard', shivas: 'shivas_guard',
        ac: 'assault', hurricane: 'hurricane_pike', pike: 'hurricane_pike', ethereal: 'ethereal_blade', ww: 'wind_waker', veil: 'veil_of_discord',
        mek: 'mekansm', greaves: 'guardian_greaves', drums: 'ancient_janggo', refresher: 'refresher', aeon: 'aeon_disk', manta: 'manta',
        skadi: 'skadi', satanic: 'satanic', nullifier: 'nullifier', orchid: 'orchid', bloodthorn: 'bloodthorn', heart: 'heart', radiance: 'radiance',
        sentry: 'ward_sentry', obs: 'ward_observer', smoke: 'smoke_of_deceit', dust: 'dust', gem: 'gem', diffusal: 'diffusal_blade', basher: 'basher',
        maelstrom: 'maelstrom', mjollnir: 'mjollnir', mjol: 'mjollnir', dagon: 'dagon', kaya: 'kaya', yasha: 'yasha', sange: 'sange',
    };
    const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    const initials = key => String(key || '').split('_').filter(Boolean).map(w => w[0]).join('');
    // Điểm khớp mờ: đầu chuỗi > đầu từ > chứa > theo thứ tự ký tự (subsequence)
    function score(hay, q) {
        if (!q) return 1;
        const h = fold(hay);
        if (h === q) return 100;
        if (h.startsWith(q)) return 80;
        if (h.split(/[\s_\-']+/).some(w => w.startsWith(q))) return 60;
        if (h.includes(q)) return 40;
        let i = 0;
        for (const c of h) if (c === q[i]) i++;
        return i === q.length ? 15 : 0;
    }
    // Ảnh: dùng DotaShared.imgSrc(kind, img|key, imgBase) (luồng sửa ảnh thêm vào shared.js) nếu có;
    // chưa có thì ghép đường dẫn như các màn khác.
    const iconUrl = (kind, it) => {
        if (window.DotaShared.imgSrc) { try { const u = window.DotaShared.imgSrc(kind, it.img || it.key, data.imgBase); if (u) return u; } catch { /* dùng cách cũ */ } }
        return it && it.img && data.imgBase ? fileUrl(`${data.imgBase}/${kind === 'hero' ? 'heroes' : 'items'}/${it.img}`) : '';
    };

    function load() {
        if (data.ready) return data.ready;
        data.ready = (async () => {
            try {
                const core = await api.loadCore();
                data.imgBase = (core && core.imgBase) || '';
                data.heroes = ((core && core.heroes) || []).map(h => ({ id: h.id, key: h.key, name: h.name, img: h.img, roles: h.roles || [] }));
                data.heroes.forEach(h => { data.byId[h.id] = h; });
            } catch { /* chưa có dữ liệu core */ }
            try {
                const r = api.itemsList ? await api.itemsList() : null;
                const list = [];
                ((r && r.items) || []).forEach(it => list.push({ key: it.key, id: it.id, name: it.name, img: it.img, cost: it.cost || 0, tier: it.tier }));
                ((r && r.neutral) || []).forEach(t => {
                    (t.artifacts || []).forEach(a => list.push({ key: a.key, id: a.id, name: a.name, img: a.img, cost: 0, neutral: t.tier }));
                    // ngọc (enchantment): mảng, hoặc nhóm theo thuộc tính { agility:[…], global:[…] }
                    const en = t.enchantments || t.enchants || [];
                    (Array.isArray(en) ? en : Object.values(en).flat()).forEach(a => a && list.push({ key: a.key, id: a.id, name: a.name, img: a.img, cost: 0, neutral: t.tier, enchant: true }));
                });
                const seen = new Set();
                data.items = list.filter(x => x.key && !seen.has(x.key) && seen.add(x.key));
                data.items.forEach(x => { data.itemByKey[x.key] = x; x.ini = initials(x.key); });
            } catch { /* không có danh sách item */ }
            try { const k = await api.knowledge({ heroKeys: [] }); data.rules = (k && k.itemRules) || {}; } catch { /* bỏ qua */ }
            await refreshAi();
        })();
        return data.ready;
    }
    async function refreshAi() {
        try { const r = await api.aiGet(); data.ai = !!(r && r.backend && r.backend.kind && r.backend.kind !== 'none'); } catch { data.ai = false; }
        document.dispatchEvent(new CustomEvent('dota-prompt-ai', { detail: data.ai }));
        return data.ai;
    }

    // 10 hero trong trận: hero của mình + đồng đội + địch (Draft ở cửa sổ lớn cũng ghi vào session)
    async function matchHeroes() {
        // cửa sổ lớn ngoài trận (về menu / mất kết nối Dota): session còn hero của trận cũ → không dùng, "@" tìm mọi hero
        if (typeof window.DotaLiveMatch === 'function' && !window.DotaLiveMatch()) return [];
        let s = null;
        try { s = await api.getSession(); } catch { /* chưa có session */ }
        const out = [];
        const add = (id, side) => { const h = data.byId[id]; if (h && !out.some(x => x.id === h.id)) out.push({ ...h, side }); };
        if (s) {
            if (s.myHero != null) add(s.myHero, 'me');
            (s.allies || []).forEach(id => add(id, 'ally'));
            (s.enemies || []).forEach(id => add(id, 'enemy'));
        }
        return out.slice(0, 10);
    }

    function candidates(trigger, q, heroes10) {
        const f = fold(q);
        let pool;
        if (trigger === '#') {
            pool = data.items.map(x => ({ x, s: Math.max(score(x.name, f), score(x.key, f), x.ini === f ? 90 : f.length > 1 && x.ini.startsWith(f) ? 55 : 0,
                Object.keys(ALIAS).some(a => ALIAS[a] === x.key && a.startsWith(f)) && f ? (ALIAS[f] === x.key ? 95 : 70) : 0) }));
        } else {
            const src = trigger === '@' && heroes10.length ? heroes10 : data.heroes; // "@" ngoài trận = mọi hero
            pool = src.map(x => ({ x, s: Math.max(score(x.name, f), score(x.key, f), initials(x.key) === f ? 70 : 0) }));
        }
        // có kết quả khớp rõ (chứa chuỗi) thì bỏ các kết quả chỉ khớp rải rác ký tự
        const best = pool.reduce((m, p) => Math.max(m, p.s), 0);
        const min = best >= 40 ? 40 : 1;
        return pool.filter(p => p.s >= min).sort((a, b) => b.s - a.s || String(a.x.name).localeCompare(String(b.x.name))).slice(0, trigger === '@' ? 10 : MAX_ROWS).map(p => p.x);
    }

    // ---------- trả lời ----------
    const short = (s, n = 140) => { const t2 = String(s || '').replace(/\s+/g, ' ').trim(); return t2.length > n ? t2.slice(0, n - 1) + '…' : t2; };
    // Mẹo dùng: ưu tiên knowledge item-rules; không có thì lấy câu gợi ý của items:tips (theo id item)
    let tipsP = null;
    async function tipOf(it) {
        if (!it || it.id == null || !api.itemTips) return '';
        if (!tipsP) tipsP = Promise.resolve(api.itemTips()).catch(() => null);
        const m = await tipsP;
        const v = m && (m[it.id] || m[String(it.id)]);
        return typeof v === 'string' ? v : (v && (v.tip || v.text)) || '';
    }
    async function itemAnswer(keys, mode, question) {
        const lines = [];
        const actions = [];
        let title = '';
        for (const key of keys.slice(0, 2)) {
            const it = data.itemByKey[key] || { key, name: key };
            title = title ? title + ' · ' + it.name : it.name;
            let d = null;
            try { d = api.itemGet ? await api.itemGet(key) : null; } catch { /* không có chi tiết */ }
            const abil = ((d && d.lines) || []).filter(l => !/^(Active|Passive|Toggle|Use|Upgrade|Chủ động|Bị động|Bật\/tắt|Sử dụng|Nâng cấp)\b/.test(l) || l.length > 24);
            const head = ((d && d.lines) || []).find(l => /^(Active|Passive|Toggle|Use|Upgrade|Chủ động|Bị động|Bật\/tắt|Sử dụng|Nâng cấp)\b/.test(l));
            const rule = data.rules[key] || await tipOf(it);
            if (mode === 'hud') {
                if (head || abil[0]) lines.push(short((head ? head + ' — ' : '') + (abil[0] || ''), 120));
                if (rule) lines.push(short(rule, 120));
                else if (abil[1]) lines.push(short(abil[1], 120));
            } else {
                if (it.cost) lines.push(t('prompt.cost', { n: it.cost.toLocaleString('vi-VN') }) + (it.neutral ? ' · ' + t('prompt.neutral_tier', { n: it.neutral }) : ''));
                else if (it.neutral) lines.push(t('prompt.neutral_tier', { n: it.neutral }));
                if (d && d.stats && d.stats.length) lines.push(d.stats.slice(0, 4).join(' · '));
                ((d && d.lines) || []).slice(0, 4).forEach(l => lines.push(short(l, 220)));
                if (rule) lines.push(t('prompt.tip') + ' ' + rule);
                if (window.DotaItems && window.DotaItems.open) actions.push({ label: t('prompt.open_item', { name: it.name }), run: () => { if (window.DotaRightTab) window.DotaRightTab('item'); window.DotaItems.open(key); } });
            }
            if (!d && !rule) lines.push(t('prompt.no_item_data'));
        }
        return { kind: 'item', title, head: mode === 'main' && question ? question : '', lines: mode === 'hud' ? lines.slice(0, 3) : lines, actions };
    }
    async function heroAnswer(ids, mode) {
        const h = data.byId[ids[0]];
        if (!h) return { kind: 'error', title: t('prompt.title'), lines: [], warn: [t('prompt.no_hero')] };
        if (mode === 'main' && window.DotaOpenHero) {
            window.DotaOpenHero(h.id);
            return { kind: 'hero', title: h.name, lines: [t('prompt.opened_hero', { name: h.name })] };
        }
        const lines = [];
        if (h.roles && h.roles.length) lines.push(h.roles.slice(0, 3).join(' · '));
        try {
            const k = await api.knowledge({ heroKeys: [h.key] });
            const kh = k && k.heroes && k.heroes[h.key];
            if (kh && kh.dangerSkills && kh.dangerSkills[0]) lines.push(t('prompt.dodge', { tip: short(kh.dangerSkills[0].tip || kh.dangerSkills[0].name, 100) }));
        } catch { /* bỏ qua */ }
        try {
            const p = await api.coachEnemyPlan([h.key], 3);
            const x = p && p.plan && p.plan[0];
            const its = x && (x.items || []).map(i => i.name || (data.itemByKey[i.key || i.item] || {}).name || i.key || i.item).filter(Boolean).slice(0, 3);
            if (its && its.length) lines.push(t('prompt.counter_items', { list: its.join(', ') }));
        } catch { /* bỏ qua */ }
        if (!lines.length) lines.push(t('prompt.no_hero_data'));
        return { kind: 'hero', title: h.name, lines: lines.slice(0, 3) };
    }
    // Dữ kiện khắc chế của các hero được @ — gửi kèm cho AI, hoặc dùng để trả lời khi chưa bật AI
    async function mentionFacts(heroIds, itemKeys) {
        const keys = heroIds.map(id => (data.byId[id] || {}).key).filter(Boolean);
        const out = [];
        if (keys.length) {
            try {
                const p = await api.coachEnemyPlan(keys, 3);
                ((p && p.plan) || []).forEach(x => {
                    const name = (data.heroes.find(h => h.key === x.hero) || {}).name || x.name || x.hero;
                    const weak = (x.vulns || []).map(v => v.why || v.tag).filter(Boolean).slice(0, 2).join('; ');
                    const its = (x.items || []).map(i => i.name || (data.itemByKey[i.key || i.item] || {}).name || i.key || i.item).filter(Boolean).slice(0, 3).join(', ');
                    out.push(`${name}: ${weak ? t('prompt.weak') + ' ' + weak : ''}${its ? (weak ? ' · ' : '') + t('prompt.items_vs') + ' ' + its : ''}`.trim());
                });
            } catch { /* không có dữ kiện coach */ }
        }
        itemKeys.slice(0, 3).forEach(k => { if (data.rules[k]) out.push(`${(data.itemByKey[k] || {}).name || k}: ${data.rules[k]}`); });
        return out;
    }
    const META_LINE = /\b(the user|let me|i should|i need to|i will|i'll|okay,|first,|as an ai)\b|\[(name|ability|role|hero|item)\]/i;
    const AI_ERR = { off: 'chat.err_off', backend_not_local: 'chat.err_local', backend_url: 'chat.err_local', timeout: 'chat.err_timeout', empty: 'chat.err_empty' };

    async function answer(payload, opts) {
        await load();
        const { text, heroes, items, info } = payload;
        const mode = opts.mode;
        const free = text.replace(/[@#!][^\s@#!]+/g, '').replace(/[\s?.,!]+/g, ' ').trim();
        const AQ0 = window.DotaAICounter;
        // "!hero" (chọn hero bất kỳ): trả lời NGAY ở khung Hỏi nhanh qua trợ lý (không mở panel phải trống);
        // chỉ có chip → tóm tắt hero (lên đồ · gậy xanh · bị khắc bởi); có kèm câu hỏi → trả lời câu đó cho hero này
        if (info.length && AQ0 && AQ0.assist && (!AQ0.isOn || await AQ0.isOn())) {
            const h = data.byId[info[0]];
            if (h) {
                const r = await AQ0.assist(free || '', { hero: h.key, overview: !free });
                if (r) {
                    // cửa sổ lớn: khung phải hiện trang hero (kỹ năng, Scepter / Shard, lên đồ) — đang mở sẵn thì không vẽ lại
                    if (mode === 'main' && window.DotaOpenHero) window.DotaOpenHero(h.id, { keep: true });
                    const actions = [];
                    return { kind: r.aiLines ? 'ai' : 'local', title: r.title || h.name, head: text, lines: mode === 'hud' ? (r.aiLines || r.lines || []).slice(0, 3) : (r.aiLines || (r.full && r.full.length ? r.full : r.lines) || []).slice(0, 8), rows: r.rows, evId: r.mode && r.mode.event, actions };
                }
            }
        }
        if (info.length) return heroAnswer(info, mode);
        if (items.length && !heroes.length) return itemAnswer(items, mode, text);
        if (!heroes.length && !items.length && !free) return { kind: 'error', title: t('prompt.title'), lines: [], warn: [t('prompt.empty')] };
        // MỌI câu hỏi đi qua TRỢ LÝ (core ai-counter): hiểu ý + ngữ cảnh (hero của mình, chế độ) → dữ kiện từ dữ liệu
        // → model chỉ diễn đạt lại (có bộ kiểm). Không bao giờ in chữ thô của model.
        const AQ = window.DotaAICounter;
        if (AQ && AQ.assist && !items.length && (!AQ.isOn || await AQ.isOn())) {
            const r = await AQ.assist(text);
            // câu hỏi về 1 hero (vd "morphling gậy xanh"): cửa sổ lớn mở trang hero đó ở khung phải
            const hk = r && typeof r.hero === 'string' ? r.hero : '';
            const hx = hk && Object.values(data.byId).find(x => x && x.key === hk);
            if (mode === 'main' && hx && window.DotaOpenHero) window.DotaOpenHero(hx.id, { keep: true });
            if (r) return { kind: r.aiLines ? 'ai' : 'local', title: r.title || t('prompt.title'), head: text,
                lines: mode === 'hud' ? (r.aiLines || r.lines || []).slice(0, 3) : (r.aiLines || (r.full && r.full.length ? r.full : r.lines) || []).slice(0, 8), rows: r.rows, evId: r.mode && r.mode.event };
        }
        const facts = await mentionFacts(heroes, items);
        if (!data.ai && !(await refreshAi())) {
            if (facts.length) return { kind: 'local', title: t('prompt.local_title'), head: text, lines: facts.slice(0, mode === 'hud' ? 3 : 6) };
            return { kind: 'error', title: t('prompt.title'), head: text, lines: [], warn: [t('chat.err_off')] };
        }
        let ctx = {};
        try { ctx = (opts.context && await opts.context()) || {}; } catch { /* ngữ cảnh tuỳ chọn */ }
        ctx.mentionHeroKeys = heroes.map(id => (data.byId[id] || {}).key).filter(Boolean);
        ctx.mentionItems = items.map(k => (data.itemByKey[k] || {}).name || k);
        ctx.mentionFacts = facts.join('\n');
        try {
            const r = await api.coachChat({ question: text, context: ctx, mentions: { heroes, items } });
            // luồng cũ (core trợ lý tắt): bỏ dòng "nghĩ thành tiếng" / chỗ trống mẫu của model nhỏ
            const clean = (r && r.ok ? r.lines || [] : []).filter(l => !META_LINE.test(String(l)));
            if (clean.length) return { kind: 'ai', title: t('chat.note_title'), head: text, lines: clean };
            if (facts.length) return { kind: 'local', title: t('prompt.local_title'), head: text, lines: facts.slice(0, 3), warn: [t(AI_ERR[r && r.error] || 'chat.err_unreachable')] };
            return { kind: 'error', title: t('chat.note_title'), head: text, lines: [], warn: [t(AI_ERR[r && r.error] || 'chat.err_unreachable')] };
        } catch {
            return { kind: 'error', title: t('chat.note_title'), head: text, lines: [], warn: [t('chat.err_unreachable')] };
        }
    }

    // ---------- lịch sử ----------
    const history = {
        get() { try { const v = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } },
        push(item) {
            try {
                const list = this.get().filter(x => x && x.text !== item.text);
                list.unshift(item);
                localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, 10)));
            } catch { /* không lưu được thì thôi */ }
        },
    };

    // ---------- ô nhập + gợi ý ----------
    function mount(host, opts = {}) {
        const mode = opts.mode === 'hud' ? 'hud' : 'main';
        host.classList.add('pr-host', 'pr-' + mode);
        host.innerHTML = '';
        const row = el('div', 'pr-row');
        const ed = el('div', 'pr-input');
        ed.contentEditable = 'true';
        ed.spellcheck = false;
        ed.setAttribute('role', 'textbox');
        ed.setAttribute('aria-multiline', 'false');
        ed.dataset.ph = t('prompt.placeholder');
        const send = el('button', 'pr-send');
        send.type = 'button';
        send.title = t('prompt.send');
        send.innerHTML = window.icon ? window.icon('arrow-right') : '→';
        row.append(ed, send);
        const menu = el('div', 'pr-menu');
        menu.hidden = true;
        menu.setAttribute('role', 'listbox');
        // gợi ý thân thiện; phím tắt (@ # ! /ghi ↑) để trong dấu "?" (rê chuột)
        const hint = el('div', 'pr-hint');
        const hintTxt = el('span', 'pr-hint-txt', t('prompt.hint'));
        const hintKeys = el('span', 'pr-hint-keys', '?');
        hintKeys.dataset.tip = t('prompt.hint_keys'); // tooltip chung của app (icons.js: data-tip)
        hintKeys.dataset.tipPos = 'top';
        hintKeys.setAttribute('aria-label', t('prompt.hint_keys'));
        hint.append(hintTxt, ' ', hintKeys);
        host.append(row, menu, hint);

        const st = { trig: null, q: '', list: [], sel: 0, range: null, hist: -1, busy: false, heroes10: [], composing: false };

        // Bắt trigger theo cách của Logic Writer (TagAutocompleteEngine.detectTrigger):
        // quét ngược từ caret tới khoảng trắng gần nhất → "từ" hiện tại; chỉ mở gợi ý khi TỪ BẮT ĐẦU bằng @ # !
        // (vd "a@b.com", "http://x#y" không mở). Giữ Range của trigger+query để thay đúng chỗ khi chọn.
        function caretInfo() {
            const sel = window.getSelection();
            if (!sel.rangeCount || !sel.isCollapsed) return null;
            const r0 = sel.getRangeAt(0);
            const node = r0.startContainer;
            if (node.nodeType !== 3 || !ed.contains(node)) return null;
            const text = node.textContent || '';
            const off = r0.startOffset;
            let ws = off;
            for (let i = off - 1; i >= 0; i -= 1) { if (/[\s\u00a0]/.test(text[i])) break; ws = i; }
            const word = text.slice(ws, off);
            const trig = word[0];
            if (!'@#!'.includes(trig || '_') || word.length > 25) return null;
            const q = word.slice(1);
            if (/[@#!/:]/.test(q)) return null;           // "@@", "#a#b", URL… → không phải token
            const range = document.createRange();
            range.setStart(node, ws); range.setEnd(node, off);
            return { range, trig, q };
        }
        async function update() {
            const c = caretInfo();
            if (!c) return close();
            await load();
            if (c.trig === '@') st.heroes10 = await matchHeroes();
            if (st.composing) return;
            st.trig = c.trig; st.q = c.q; st.range = c.range;
            st.list = candidates(c.trig, c.q, st.heroes10);
            st.sel = 0;
            render();
        }
        function close() { st.trig = null; menu.hidden = true; menu.innerHTML = ''; if (opts.onResize) opts.onResize(); }
        function render() {
            menu.innerHTML = '';
            if (!st.trig) return close();
            const head = el('div', 'pr-menu-head', t(st.trig === '@' ? (st.heroes10.length ? 'prompt.menu_match' : 'prompt.menu_all') : st.trig === '#' ? 'prompt.menu_items' : 'prompt.menu_heroes') + (st.list.length ? ' · ' + st.list.length : ''));
            menu.appendChild(head);
            if (!st.list.length) menu.appendChild(el('div', 'pr-empty', t('prompt.no_result')));
            st.list.forEach((x, i) => {
                const it = el('div', 'pr-opt' + (i === st.sel ? ' on' : ''));
                it.setAttribute('role', 'option');
                const kind = st.trig === '#' ? 'item' : 'hero';
                const src = iconUrl(kind, x);
                const ic = el('span', 'pr-ico pr-ico-' + kind);
                if (src) { const im = el('img'); im.src = src; im.alt = ''; im.onerror = () => { const S = window.DotaShared; if (S.reportBroken) S.reportBroken(im, kind === 'hero' ? 'heroes' : 'items'); im.remove(); }; ic.appendChild(im); }
                it.appendChild(ic);
                it.appendChild(highlight(x.name, st.q));
                const meta = st.trig === '#' ? (x.cost ? x.cost.toLocaleString('vi-VN') : x.neutral ? 'T' + x.neutral : '')
                    : st.trig === '@' && x.side ? t('prompt.side_' + x.side) : (x.roles || []).slice(0, 1).join('');
                if (meta) it.appendChild(el('span', 'pr-meta' + (x.side ? ' pr-side-' + x.side : ''), meta));
                it.onmousedown = e => { e.preventDefault(); st.sel = i; pick(); };
                menu.appendChild(it);
            });
            menu.hidden = false;
            place();
            const on = menu.querySelector('.pr-opt.on');
            if (on) on.scrollIntoView({ block: 'nearest' });
            if (opts.onResize) opts.onResize();
        }
        // Tô phần khớp (bỏ dấu khi so) — như highlight() của Logic Writer
        function highlight(name, q) {
            const span = el('span', 'pr-name');
            const f = fold(q), n = fold(name);
            const i = f ? n.indexOf(f) : -1;
            if (i < 0) { span.textContent = name; return span; }
            span.append(name.slice(0, i), el('b', '', name.slice(i, i + f.length)), name.slice(i + f.length));
            return span;
        }
        // Cửa sổ lớn: dropdown bám theo caret (positionDropdown của Logic Writer), không tràn mép phải.
        // Trong trận (hud): nằm trong luồng, cửa sổ hub tự giãn (onResize).
        function place() {
            if (mode !== 'main' || !st.range) return;
            const sel = window.getSelection();
            const rc = (sel.rangeCount ? sel.getRangeAt(0) : st.range).getBoundingClientRect();
            const hb = host.getBoundingClientRect();
            menu.style.left = '0px';
            const w = menu.offsetWidth;
            let left = Math.max(0, (rc.left || hb.left) - hb.left - 8);
            if (left + w > hb.width) left = Math.max(0, hb.width - w);
            menu.style.left = left + 'px';
        }
        // Chip giữ id (createMentionChip/insertMentionAtRange của Logic Writer): span contenteditable=false + nút ×,
        // chèn tại Range của trigger, thêm nbsp và đặt caret sau nó.
        function chip(kind, id, label) {
            const tok = el('span', 'pr-tok pr-tok-' + kind);
            tok.contentEditable = 'false';
            tok.dataset.kind = kind;
            tok.dataset.id = String(id);
            tok.dataset.name = label;
            tok.appendChild(document.createTextNode(label));
            const x = el('button', 'pr-tok-x', '×');
            x.type = 'button';
            x.tabIndex = -1;
            x.setAttribute('aria-label', t('ux.close'));
            tok.appendChild(x);
            return tok;
        }
        function pick() {
            const x = st.list[st.sel];
            const range = st.range;
            if (!x || !range || !ed.contains(range.startContainer)) return close();
            const kind = st.trig === '#' ? 'item' : st.trig === '@' ? 'hero' : 'info';
            const tok = chip(kind, st.trig === '#' ? x.key : x.id, st.trig + x.name);
            const space = document.createTextNode('\u00a0');
            range.deleteContents();
            range.insertNode(space);
            range.insertNode(tok);
            const r = document.createRange();
            r.setStartAfter(space); r.collapse(true);
            const sel = window.getSelection();
            sel.removeAllRanges(); sel.addRange(r);
            close();
            ed.focus();
        }
        // Chip ngay trước caret (để Backspace xoá cả chip, kể cả khi còn nbsp đệm phía sau)
        function chipBeforeCaret() {
            const sel = window.getSelection();
            if (!sel.rangeCount || !sel.isCollapsed) return null;
            let n = sel.anchorNode, off = sel.anchorOffset;
            const inChip = n && (n.nodeType === 1 ? n : n.parentElement);
            if (inChip && inChip.closest && inChip.closest('.pr-tok')) return inChip.closest('.pr-tok');
            if (n === ed) return off > 0 && ed.childNodes[off - 1] && ed.childNodes[off - 1].classList && ed.childNodes[off - 1].classList.contains('pr-tok') ? ed.childNodes[off - 1] : null;
            if (n && n.nodeType === 3) {
                const lead = n.textContent.slice(0, off);
                if (lead === '' || lead === '\u00a0') {
                    const prev = n.previousSibling;
                    if (prev && prev.classList && prev.classList.contains('pr-tok')) { if (lead) n.textContent = n.textContent.slice(1); return prev; }
                }
            }
            return null;
        }
        // Đọc nội dung: chữ + token. Token gõ tay / dán (chưa thành chip) cũng được nhận theo tên.
        function serialize() {
            const heroes = [], items = [], info = [];
            let text = '';
            ed.childNodes.forEach(n => {
                if (n.nodeType === 3) { text += n.textContent; return; }
                if (n.classList && n.classList.contains('pr-tok')) {
                    text += n.dataset.name || n.textContent;
                    const k = n.dataset.kind, id = n.dataset.id;
                    if (k === 'item') items.push(id); else if (k === 'hero') heroes.push(Number(id)); else info.push(Number(id));
                    return;
                }
                text += n.textContent || '';
            });
            text = text.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
            // token dạng chữ: #bkb, @viper, !axe
            text.replace(/([@#!])([^\s@#!,.?]+)/g, (m0, tr, w) => {
                const f = fold(w);
                if (tr === '#') {
                    const k = ALIAS[f] || (data.items.find(x => fold(x.key) === f || fold(x.name).replace(/\s+/g, '') === f || x.ini === f) || {}).key;
                    if (k && !items.includes(k)) items.push(k);
                } else {
                    const h = data.heroes.find(x => fold(x.key) === f || fold(x.name).replace(/[\s'-]+/g, '') === f.replace(/[\s'-]+/g, ''));
                    if (h) { const arr = tr === '@' ? heroes : info; if (!arr.includes(h.id)) arr.push(h.id); }
                }
                return m0;
            });
            return { text, heroes, items, info };
        }
        function setText(s) { ed.textContent = s || ''; placeEnd(); }
        function placeEnd() { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
        async function submit() {
            if (st.busy) return;
            await load();
            const p = serialize();
            if (!p.text) return;
            // Ghi chú nhanh cho guide của trận đang chơi (guide_capture.rs): "/ghi lên BKB sớm vì địch nhiều phép"
            const note = p.text.match(/^\/(ghi|note)\s+(.+)$/i);
            if (note && api.guideNote) {
                history.push({ text: p.text });
                st.hist = -1;
                ed.innerHTML = '';
                close();
                const r = await api.guideNote(note[2]);
                const ok = r && r.ok;
                if (opts.onAnswer) opts.onAnswer(ok
                    ? { kind: 'local', title: t('guide.note_title'), head: note[2], lines: [t('guide.note_ok', { clock: r.clock, phase: r.phaseTitle })] }
                    : { kind: 'error', title: t('guide.note_title'), head: note[2], lines: [], warn: [t('guide.note_no_match')] });
                return;
            }
            history.push({ text: p.text });
            st.hist = -1;
            ed.innerHTML = '';
            close();
            st.busy = true;
            host.classList.add('is-busy');
            if (opts.onAnswer) opts.onAnswer({ kind: 'busy', title: t('chat.note_title'), head: p.text, lines: [t('chat.thinking')] });
            try {
                const ans = await answer(p, { mode, context: opts.context });
                if (opts.onAnswer) opts.onAnswer(ans);
            } finally {
                st.busy = false;
                host.classList.remove('is-busy');
            }
        }

        // Bộ gõ tiếng Việt (IME/Telex) gõ qua composition: chờ compositionend rồi mới dò trigger
        ed.addEventListener('compositionstart', () => { st.composing = true; });
        ed.addEventListener('compositionend', () => { st.composing = false; update(); });
        ed.addEventListener('input', e => { if (!e.isComposing && !st.composing) update(); });
        ed.addEventListener('mousedown', e => {
            const x = e.target.closest && e.target.closest('.pr-tok-x');
            if (x) { e.preventDefault(); x.closest('.pr-tok').remove(); ed.focus(); }
        });
        ed.addEventListener('keyup', e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update(); });
        ed.addEventListener('click', () => update());
        ed.addEventListener('blur', () => setTimeout(close, 120));
        ed.addEventListener('paste', e => {
            e.preventDefault();
            const s = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
            document.execCommand('insertText', false, s.replace(/[\r\n]+/g, ' ').slice(0, 300));
        });
        ed.addEventListener('keydown', e => {
            if (e.isComposing || st.composing) return;
            if (e.key === 'Backspace') {
                const c = chipBeforeCaret();
                if (c) { e.preventDefault(); c.remove(); update(); return; }
            }
            if (!menu.hidden && st.trig) {
                if (e.key === 'ArrowDown') { e.preventDefault(); st.sel = (st.sel + 1) % Math.max(1, st.list.length); render(); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); st.sel = (st.sel - 1 + st.list.length) % Math.max(1, st.list.length); render(); return; }
                if ((e.key === 'Enter' || e.key === 'Tab') && st.list.length) { e.preventDefault(); pick(); return; }
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
            }
            if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
            if (e.key === 'ArrowUp' && !ed.textContent.trim()) {
                const h = history.get();
                if (h.length) { e.preventDefault(); st.hist = Math.min(st.hist + 1, h.length - 1); setText(h[st.hist].text); }
                return;
            }
            if (e.key === 'ArrowDown' && st.hist >= 0) {
                e.preventDefault();
                st.hist -= 1;
                setText(st.hist >= 0 ? history.get()[st.hist].text : '');
            }
        });
        send.onclick = () => submit();
        window.addEventListener('i18n-changed', () => { ed.dataset.ph = t('prompt.placeholder'); hintTxt.textContent = t('prompt.hint'); hintKeys.dataset.tip = t('prompt.hint_keys'); hintKeys.setAttribute('aria-label', t('prompt.hint_keys')); send.title = t('prompt.send'); });
        load();
        return { focus: () => { ed.focus(); placeEnd(); }, ask: text => { setText(text); return submit(); }, el: ed, close };
    }

    // Khối kết quả ở cửa sổ lớn (dưới ô prompt)
    function renderResult(box, ans) {
        box.innerHTML = '';
        if (!ans) { box.hidden = true; return; }
        box.hidden = false;
        const head = el('div', 'pr-res-head');
        head.appendChild(el('span', 'pr-res-title', ans.title || ''));
        const x = el('button', 'pr-res-x');
        x.type = 'button';
        x.title = t('ux.close');
        x.innerHTML = window.icon ? window.icon('x') : '×';
        x.onclick = () => renderResult(box, null);
        head.appendChild(x);
        box.appendChild(head);
        if (ans.head) box.appendChild(el('div', 'pr-res-q', '“' + ans.head + '”'));
        (ans.lines || []).forEach(l => box.appendChild(el('div', 'pr-res-line' + (ans.kind === 'busy' ? ' is-busy' : ''), (ans.kind === 'ai' || ans.kind === 'local' ? '• ' : '') + l)));
        if (ans.rows && ans.rows.length && window.DotaAICounter && window.DotaAICounter.renderRows) {
            const rows = el('div', 'as-rows');
            box.appendChild(rows);
            window.DotaAICounter.renderRows(rows, ans.rows, ans.evId, 30);
        }
        (ans.warn || []).forEach(l => box.appendChild(el('div', 'pr-res-warn', l)));
        if (ans.actions && ans.actions.length) {
            const acts = el('div', 'pr-res-acts');
            ans.actions.forEach(a => { const b = el('button', 'btn h-7 text-xs', a.label); b.type = 'button'; b.onclick = a.run; acts.appendChild(b); });
            box.appendChild(acts);
        }
    }

    window.DotaPrompt = { mount, answer, renderResult, refreshAi, isAiOn: () => data.ai, load };

    // Cửa sổ lớn: khối #prompt-main ở cuối panel trái — chỉ hiện khi đã cấu hình AI (kind ≠ none).
    // Cập nhật khi lưu cấu hình AI (sự kiện 'dota-ai-changed' từ ai-settings.js) và khi cửa sổ được focus lại.
    function initMain() {
        const wrap = document.getElementById('prompt-main');
        const box = document.getElementById('prompt-main-box');
        const res = document.getElementById('prompt-main-res');
        if (!wrap || !box || !res) return;
        mount(box, { mode: 'main', onAnswer: ans => renderResult(res, ans) });
        const show = on => { wrap.hidden = !on; };
        window.addEventListener('dota-ai-changed', () => refreshAi());
        window.addEventListener('focus', () => refreshAi());
        // hiện cả khi chưa bật AI nhưng core ai-counter đang bật (hỏi khắc chế vẫn trả lời từ dữ liệu)
        let counterOn = false;
        const AQ = window.DotaAICounter;
        const recheck = async () => { counterOn = !!(AQ && AQ.isOn && await AQ.isOn()); show(data.ai || counterOn); };
        document.addEventListener('dota-prompt-ai', e => show(!!e.detail || counterOn));
        window.addEventListener('focus', recheck);
        load().then(recheck);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMain); else initMain();
})();
