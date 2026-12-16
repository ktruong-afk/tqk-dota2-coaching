// "Cách khắc chế <hero>" — phần AI TÁCH RIÊNG (core ai-counter + model AI cục bộ do người dùng tự cài).
// Không có hàm host (bản app cũ) hoặc core bị tắt / chưa có → card() trả null / tự ẩn, không báo lỗi.
// Kết quả nhớ theo hero + ngôn ngữ: mở lại tab không hỏi lại model, không vẽ lại khi nội dung không đổi.
(() => {
    const api = window.dota;
    const { el } = window.DotaShared;
    const memo = new Map(); // `${lang}:${hero}` -> Promise<kết quả>
    const ERR = { timeout: 'aic.err_timeout', unreachable: 'aic.err_unreachable', backend_not_local: 'ai.err_not_local', backend_url: 'ai.err_url' };

    function ask(hero) {
        const lang = window.i18nLang === 'en' ? 'en' : 'vi';
        const k = lang + ':' + hero;
        if (!memo.has(k)) {
            const p = Promise.resolve(api.aiCounter({ hero, lang })).catch(() => null);
            memo.set(k, p);
            p.then(r => { if (!r || !r.ok || r.error) memo.delete(k); }); // lỗi / chưa bật AI: lần mở sau hỏi lại
        }
        return memo.get(k);
    }

    function fill(box, r) {
        const sig = JSON.stringify([r.lines, r.source, r.error || '', r.facts]);
        if (box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        box.querySelector('.section-title').textContent = t('aic.title', { hero: r.name });
        const body = box.querySelector('[data-aic-body]');
        body.innerHTML = '';
        (r.lines || []).forEach(line => body.appendChild(el('p', 'text-sm', line)));
        const meta = box.querySelector('[data-aic-meta]');
        meta.textContent = r.source === 'ai' ? t('aic.src_ai') : t('aic.src_data');
        const note = box.querySelector('[data-aic-note]');
        const warn = r.error ? t(ERR[r.error] || 'aic.err_unreachable') : (r.source === 'facts' ? t('aic.hint_setup') : '');
        note.textContent = warn;
        note.hidden = !warn;
        const det = box.querySelector('[data-aic-facts]');
        det.innerHTML = '';
        if (r.facts && r.facts.length) {
            det.appendChild(el('summary', 'text-xs text-muted cursor-pointer', t('aic.facts')));
            r.facts.forEach(f => det.appendChild(el('p', 'text-xs text-dim', f)));
        }
        det.hidden = !(r.facts && r.facts.length);
    }

    // Card cho tab Khắc chế (Luyện hero). hero = key hero (vd "viper").
    function card(hero) {
        if (!api || typeof api.aiCounter !== 'function' || !hero) return null;
        const box = el('div', 'panel p-4 flex flex-col gap-2');
        box.hidden = true; // chỉ hiện khi có kết quả
        box.append(el('div', 'section-title', ''), el('div', 'flex flex-col gap-1'), el('div', 'text-3xs text-dim'), el('div', 'text-xs text-muted'), el('details', 'flex flex-col gap-1'));
        box.children[1].setAttribute('data-aic-body', '');
        box.children[2].setAttribute('data-aic-meta', '');
        box.children[3].setAttribute('data-aic-note', '');
        box.children[4].setAttribute('data-aic-facts', '');
        const wait = setTimeout(() => {
            if (box.dataset.sig) return;
            box.hidden = false;
            box.querySelector('.section-title').textContent = t('aic.title_wait');
            box.children[1].replaceChildren(el('p', 'text-sm text-muted', t('aic.loading')));
        }, 250);
        ask(hero).then(r => {
            clearTimeout(wait);
            if (!r || !r.ok) { box.remove(); return; } // core tắt / chưa có / không biết hero
            box.hidden = false;
            fill(box, r);
        });
        return box;
    }

    // ---------- Ô HỎI TRỢ LÝ (góc trên-phải trong trận + nút "Hỏi trợ lý AI" ở cửa sổ lớn) ----------
    // Gửi NGUYÊN CÂU cho core (aicounter:ask, trường hero): core tự tìm hero + ý "khắc chế" (luật ask trong
    // knowledge/rules/ai-counter.json). Kết quả nhớ theo hero + ngôn ngữ như card ở Luyện hero.
    const lang = () => (window.i18nLang === 'en' ? 'en' : 'vi');
    const qmemo = new Map(); // `${lang}:${câu đã chuẩn hoá}` -> Promise
    function askText(text) {
        const q = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        if (!q || !api || typeof api.aiCounter !== 'function') return Promise.resolve(null);
        const k = lang() + ':' + q.toLowerCase();
        if (qmemo.has(k)) return qmemo.get(k);
        const p = Promise.resolve(api.aiCounter({ hero: q, lang: lang() })).catch(() => null).then(r => {
            if (r && r.ok && r.hero) {
                // cùng hero hỏi kiểu khác / mở tab Khắc chế: dùng lại, không hỏi lại model
                if (!r.error) memo.set(lang() + ':' + r.hero, Promise.resolve(r));
            } else qmemo.delete(k);
            if (r && r.ok && r.error) qmemo.delete(k);
            return r;
        });
        qmemo.set(k, p);
        return p;
    }
    // Core ai-counter có bật không (tắt / chưa tải / bản app cũ → ẩn hẳn ô hỏi)
    async function isOn() {
        if (!api || typeof api.aiCounter !== 'function' || typeof api.coresStatus !== 'function') return false;
        try {
            const s = await api.coresStatus();
            const c = s && s.cores && s.cores['ai-counter'];
            return !!(c && !c.disabled && c.version);
        } catch { return false; }
    }
    // mountAsk(host, { mode:'hud'|'main', chips: async () => [{key,name}], onSize: () => {} })
    //  -> { focus, clear, el }
    function mountAsk(host, opts = {}) {
        const mode = opts.mode === 'hud' ? 'hud' : 'main';
        host.classList.add('aq', 'aq-' + mode);
        host.replaceChildren();
        const row = el('div', 'aq-row');
        const input = el('input', 'aq-input');
        input.type = 'text';
        input.maxLength = 160;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.placeholder = t('ask.ph');
        input.setAttribute('aria-label', t('ask.title'));
        const send = el('button', 'aq-send');
        send.type = 'button';
        send.title = t('ask.send');
        send.innerHTML = window.icon ? window.icon('arrow-right') : '→';
        row.append(input, send);
        const chips = el('div', 'aq-chips');
        chips.hidden = true;
        const out = el('div', 'aq-out');
        out.hidden = true;
        host.append(row, chips, out);
        const size = () => { if (opts.onSize) opts.onSize(); };
        let seq = 0, sig = '';
        function show(state) {
            // vẽ lại chỉ khi nội dung đổi
            const s = JSON.stringify(state);
            if (s === sig) return;
            sig = s;
            out.replaceChildren();
            out.hidden = !state;
            if (!state) { size(); return; }
            if (state.title) out.appendChild(el('div', 'aq-title', state.title));
            (state.lines || []).forEach(l => out.appendChild(el('div', 'aq-line' + (state.busy ? ' is-busy' : ''), (state.bullet ? '• ' : '') + l)));
            if (state.meta) out.appendChild(el('div', 'aq-meta', state.meta));
            if (state.warn) out.appendChild(el('div', 'aq-warn', state.warn));
            size();
        }
        async function submit(text) {
            const q = String(text != null ? text : input.value).trim();
            if (!q) return;
            const my = ++seq;
            const wait = setTimeout(() => { if (my === seq) show({ title: q, lines: [t('aic.loading')], busy: true }); }, 150);
            const r = await askText(q);
            clearTimeout(wait);
            if (my !== seq) return; // đã hỏi câu khác
            if (!r) { show({ title: q, lines: [], warn: t('aic.err_unreachable') }); return; }
            if (!r.ok) {
                const e = r.error && typeof r.error === 'object' ? r.error : { code: r.error };
                if (e.code === 'not_counter') show({ title: q, lines: [t('ask.not_counter', { name: e.name || '' })] });
                else if (e.code === 'core_off') show({ title: q, lines: [], warn: t('ask.off') });
                else show({ title: q, lines: [t('ask.help')] });
                return;
            }
            const warn = r.error ? t(ERR[r.error] || 'aic.err_unreachable') : (r.source === 'facts' ? t('aic.hint_setup') : '');
            show({ title: t('aic.title', { hero: r.name }), lines: (r.lines || []).slice(0, 4), bullet: true,
                meta: r.source === 'ai' ? t('aic.src_ai') : t('aic.src_data'), warn });
        }
        input.addEventListener('keydown', e => {
            if (e.isComposing) return;
            if (e.key === 'Enter') { e.preventDefault(); const v = input.value; input.select(); submit(v); }
        });
        send.onclick = () => { submit(); input.focus(); };
        // chip: hero địch ĐÃ BIẾT trong trận (bảng pick / bảng điểm — thứ game cho xem), 1 chạm = "Khắc chế X"
        let chipSig = '';
        async function refreshChips() {
            let list = [];
            try { list = (opts.chips ? await opts.chips() : []) || []; } catch { list = []; }
            list = list.filter(x => x && x.key && x.name).slice(0, 5);
            const s = list.map(x => x.key).join(',');
            if (s === chipSig) return;
            chipSig = s;
            chips.replaceChildren();
            chips.hidden = !list.length;
            if (list.length) chips.appendChild(el('span', 'aq-chips-label', t('ask.enemies')));
            list.forEach(x => {
                const b = el('button', 'aq-chip', x.name);
                b.type = 'button';
                b.title = t('ask.chip', { name: x.name });
                b.onclick = () => { input.value = t('ask.chip', { name: x.name }); submit(input.value); };
                chips.appendChild(b);
            });
            size();
        }
        window.addEventListener('i18n-changed', () => { input.placeholder = t('ask.ph'); send.title = t('ask.send'); input.setAttribute('aria-label', t('ask.title')); });
        return {
            el: input,
            focus: () => { refreshChips(); input.focus(); input.select(); },
            refreshChips,
            clear: () => { seq++; input.value = ''; show(null); },
        };
    }

    // Đội địch đã biết trong trận (session: Draft / nhận hero từ màn pick) → [{key, name, img}]
    let heroesP = null;
    function heroIndex() {
        if (!heroesP) heroesP = Promise.resolve(api && api.loadCore ? api.loadCore() : null).then(c => {
            const by = {}, byKey = {};
            const base = (c && c.imgBase) || '';
            const D = window.DotaShared;
            ((c && c.heroes) || []).forEach(h => {
                const x = { key: h.key, name: h.name, img: base && h.img && D && D.fileUrl ? D.fileUrl(base + '/heroes/' + h.img) : '' };
                by[h.id] = x; byKey[h.key] = x;
            });
            return { by, byKey };
        }).catch(() => ({ by: {}, byKey: {} }));
        return heroesP;
    }
    async function enemyChips() {
        if (!api || typeof api.getSession !== 'function') return [];
        const [s, ix] = await Promise.all([Promise.resolve(api.getSession()).catch(() => null), heroIndex()]);
        return ((s && s.enemies) || []).map(id => ix.by[id]).filter(Boolean);
    }

    // ---------- TẬP TRUNG KHẮC CHẾ 1 HERO (trong trận) ----------
    // Chọn 1 hero địch → core ai-counter chuẩn bị lời khuyên (dữ kiện + model) và tự nhắc thành DÒNG TIP NGẮN lúc chờ
    // (đang chết / ở nhà / vừa mua đồ). Không có khung trả lời: chỉ dải chọn hero gọn + huy hiệu trên nút.
    // Lệnh gửi qua aicounter:ask có sẵn (trường hero = "focus:<tên>" / "focus:" bỏ / "focus?" hỏi) — không cần hàm host mới.
    async function focusState() {
        if (!api || typeof api.aiCounter !== 'function') return null;
        const r = await Promise.resolve(api.aiCounter({ hero: 'focus?', lang: lang() })).catch(() => null);
        const e = r && r.error && typeof r.error === 'object' ? r.error : null;
        if (!e || e.code !== 'focus_state' || !e.hero) return null;
        const ix = await heroIndex();
        return ix.byKey[e.hero] || { key: e.hero, name: e.name || e.hero, img: '' };
    }
    async function setFocus(text) {
        if (!api || typeof api.aiCounter !== 'function') return { ok: false, code: 'core_off' };
        const r = await Promise.resolve(api.aiCounter({ hero: 'focus:' + String(text || '').slice(0, 80), lang: lang() })).catch(() => null);
        if (!r) return { ok: false, code: 'unreachable' };
        if (!r.ok) {
            const e = r.error && typeof r.error === 'object' ? r.error : { code: r.error };
            return { ok: e.code === 'focus_cleared', code: e.code, focus: null };
        }
        const ix = await heroIndex();
        return { ok: true, focus: ix.byKey[r.hero] || { key: r.hero, name: r.name, img: '' }, source: r.source };
    }
    // mountFocus(host, { chips: async () => [{key,name,img}], current: () => focus|null, onPick: (focus|null) => {}, onBusy: (on) => {}, onSize })
    function mountFocus(host, opts = {}) {
        host.classList.add('af');
        host.replaceChildren();
        const row = el('div', 'af-row');
        const chips = el('div', 'af-chips');
        const input = el('input', 'af-input');
        input.type = 'text';
        input.maxLength = 40;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.placeholder = t('ask.focus_ph');
        input.setAttribute('aria-label', t('ask.focus_title'));
        const clear = el('button', 'af-clear');
        clear.type = 'button';
        clear.textContent = t('ask.focus_clear');
        clear.hidden = true;
        row.append(chips, input, clear);
        const msg = el('div', 'af-msg');
        msg.hidden = true;
        host.append(el('div', 'af-title', t('ask.focus_title')), row, msg);
        const size = () => { if (opts.onSize) opts.onSize(); };
        const say = text => { const v = text || ''; if (msg.textContent === v && msg.hidden === !v) return; msg.textContent = v; msg.hidden = !v; size(); };
        let busy = false;
        async function pick(text) {
            if (busy) return;
            const q = String(text || '').trim();
            busy = true;
            if (opts.onBusy) opts.onBusy(true);
            say('');
            const r = await setFocus(q);
            busy = false;
            if (opts.onBusy) opts.onBusy(false);
            if (!r.ok) { say(t(r.code === 'core_off' ? 'ask.off' : r.code === 'no_hero' ? 'ask.focus_unknown' : 'aic.err_unreachable')); input.select(); return; }
            input.value = '';
            if (opts.onPick) opts.onPick(r.focus || null);
        }
        input.addEventListener('keydown', e => {
            if (e.isComposing) return;
            if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) pick(input.value); }
        });
        clear.onclick = () => pick('');
        let chipSig = '';
        async function refresh() {
            let list = [];
            try { list = (opts.chips ? await opts.chips() : []) || []; } catch { list = []; }
            list = list.filter(x => x && x.key && x.name).slice(0, 5);
            const cur = opts.current ? opts.current() : null;
            const s = JSON.stringify([list.map(x => x.key), cur && cur.key]);
            if (s !== chipSig) {
                chipSig = s;
                chips.replaceChildren();
                list.forEach(x => {
                    const b = el('button', 'af-chip' + (cur && cur.key === x.key ? ' on' : ''));
                    b.type = 'button';
                    b.title = t('ask.chip', { name: x.name });
                    if (x.img) { const im = el('img'); im.alt = ''; im.onerror = () => im.remove(); im.src = x.img; b.appendChild(im); }
                    b.appendChild(el('span', '', x.name));
                    b.onclick = () => pick(x.key);
                    chips.appendChild(b);
                });
                chips.hidden = !list.length;
                clear.hidden = !cur;
                size();
            }
        }
        window.addEventListener('i18n-changed', () => { input.placeholder = t('ask.focus_ph'); clear.textContent = t('ask.focus_clear'); host.querySelector('.af-title').textContent = t('ask.focus_title'); chipSig = ''; refresh(); });
        return { el: input, open: () => { say(''); refresh(); input.focus(); }, refresh };
    }

    // ======================= TRỢ LÝ (mountAssist) =======================
    // Hiểu ngữ cảnh người chơi qua core ai-counter (core:call 'context' / 'ask' — KHÔNG cần lệnh Rust mới):
    // chế độ (trận thường / Turbo / Hero Demo / event), hero của mình, nút nhanh theo chế độ; trả lời = vài dòng + HÀNG ICON
    // (đồ / skill / hero), model AI chỉ diễn đạt lại (aicounter:ask "ask:<mã>", có bộ kiểm). Danh sách chọn hero theo
    // chế độ: trận thật = hero của trận (bảng pick công khai), Hero Demo = hero của mình + hero xem gần đây, event = hero event.
    const coreCall = (m, a, ms) => (api && typeof api.coreCall === 'function'
        ? Promise.resolve(api.coreCall('ai-counter', m, a || {}, ms || 3000)).then(r => (r && r.ok ? r.result : null)).catch(() => null)
        : Promise.resolve(null));
    async function appCtx() {
        let s = {};
        try { s = (api && api.getSettings ? await api.getSettings() : {}) || {}; } catch { s = {}; }
        const ctx = { mode: s.mode || null, role: s.role && s.role !== 'all' ? s.role : null, bracket: Number(s.bracket) || 5 };
        // cửa sổ lớn: hero đang mở + đang trong trận hay không (ngoài trận: không dùng hero / 10 hero của trận cũ)
        if (typeof window.DotaSelectedHero === 'function') ctx.hero = window.DotaSelectedHero() || null;
        if (typeof window.DotaLiveMatch === 'function') ctx.live = !!window.DotaLiveMatch();
        return ctx;
    }
    let imgBaseP = null;
    const imgBase = () => (imgBaseP || (imgBaseP = Promise.resolve(api && api.loadCore ? api.loadCore() : null).then(c => (c && c.imgBase) || '').catch(() => '')));
    const evDirsP = new Map();
    const evDirs = id => {
        if (!evDirsP.has(id)) evDirsP.set(id, Promise.resolve(api && api.eventsHeroes ? api.eventsHeroes(id) : null).then(d => (d && d.imgDirs) || {}).catch(() => ({})));
        return evDirsP.get(id);
    };
    const RECENT = 'dota.aq.recent';
    const recent = () => { try { const v = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 6) : []; } catch { return []; } };
    const pushRecent = k => { try { localStorage.setItem(RECENT, JSON.stringify([k].concat(recent().filter(x => x !== k)).slice(0, 6))); } catch { /* không lưu được */ } };
    const foldTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

    // ảnh 1 icon trong câu trả lời
    async function iconUrl(x, evId) {
        const D = window.DotaShared;
        if (!D || !x) return '';
        if (x.kind === 'hero') { const ix = await heroIndex(); return (ix.byKey[x.key] && ix.byKey[x.key].img) || ''; }
        if (x.kind === 'ev' || (x.src && /^img\//.test(x.src))) {
            const m = /^img\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+\.png)$/.exec(x.src || '');
            if (!m || !evId) return '';
            const dirs = await evDirs(evId);
            return dirs[m[1]] ? D.fileUrl(dirs[m[1]] + '/' + m[2]) : '';
        }
        const base = await imgBase();
        return base ? D.imgSrc(x.kind === 'ability' ? 'ability' : 'item', x.key, base) : '';
    }
    function iconEl(x, evId, size) {
        const b = el('span', 'as-ic' + (x.own ? ' own' : '') + (x.next ? ' next' : '') + (x.best ? ' best' : ''));
        b.title = x.name + (x.gold ? ' · ' + t('as.gold_left', { gold: x.gold }) : '');
        const im = el('img');
        im.alt = '';
        im.width = size; im.height = size;
        im.onerror = () => { im.replaceWith(el('span', 'as-ic-txt', String(x.name || '?').slice(0, 3))); };
        iconUrl(x, evId).then(u => { if (u) im.src = u; else im.onerror(); });
        b.appendChild(im);
        if (x.keys) b.appendChild(el('span', 'as-ic-sub', x.keys));
        else if (x.gold) b.appendChild(el('span', 'as-ic-sub', String(x.gold)));
        else if (x.pct) b.appendChild(el('span', 'as-ic-sub', '+' + x.pct + '%'));
        return b;
    }
    function renderRows(box, rows, evId, size) {
        box.replaceChildren();
        (rows || []).forEach(r => {
            const row = el('div', 'as-row');
            if (r.label) row.appendChild(el('div', 'as-row-label', r.label));
            const ic = el('div', 'as-icons');
            (r.icons || []).forEach(x => ic.appendChild(iconEl(x, evId, size || 26)));
            row.appendChild(ic);
            box.appendChild(row);
        });
        box.hidden = !(rows && rows.length);
    }

    // hero cho danh sách chọn theo chế độ (không bao giờ thông tin ẩn: chỉ hero công khai trong bảng pick / của chính mình)
    async function scopeHeroes(cx) {
        const ix = await heroIndex();
        const me = cx && cx.my ? cx.my.key : '';
        const out = [], seen = new Set();
        const add = (k, name, img) => { if (!k || seen.has(k) || k === me) return; seen.add(k); const h = ix.byKey[k]; out.push({ key: k, name: (h && h.name) || name || k, img: (h && h.img) || img || '' }); };
        let s = null;
        try { s = api && api.getSession ? await api.getSession() : null; } catch { s = null; }
        const ids = [].concat((s && s.enemies) || [], (s && s.allies) || []).filter(x => x != null);
        let scope = (cx && cx.scope) || 'all';
        if (scope === 'match' && typeof window.DotaLiveMatch === 'function' && !window.DotaLiveMatch()) scope = 'all'; // ngoài trận: không dùng hero của trận cũ
        if (scope === 'match' || scope === 'event') ids.forEach(id => { const h = ix.by[id]; if (h) add(h.key); });
        let note = '';
        if (scope === 'event') {
            const evHeroes = (cx.eventHeroes || []);
            if (!out.length) { evHeroes.forEach(h => add(h.key, h.name, '')); note = 'as.scope_event'; }
            else { const ok = new Set(evHeroes.map(h => h.key)); for (let i = out.length - 1; i >= 0; i--) if (!ok.has(out[i].key)) out.splice(i, 1); }
        }
        if (scope === 'demo') recent().forEach(k => add(k));
        if (scope === 'match' && !out.length) note = 'as.scope_nomatch';
        if (scope === 'demo' && !out.length) note = 'as.scope_demo';
        if (scope === 'all') recent().forEach(k => add(k));
        return { list: out, note, all: scope === 'all' || (!out.length && scope !== 'event') };
    }

    // mountAssist(host, { mode:'hud'|'main', onSize, onBusy, onFocusPick(focus|null), onCardOpen(on) })
    function mountAssist(host, opts = {}) {
        const hud = opts.mode === 'hud';
        host.classList.add('as', hud ? 'as-hud' : 'as-main');
        host.replaceChildren();
        const head = el('div', 'as-head');
        const badge = el('span', 'as-badge');
        const me = el('span', 'as-me');
        head.append(badge, me);
        const quick = el('div', 'as-quick');
        const row = el('div', 'aq-row');
        const input = el('input', 'aq-input');
        input.type = 'text'; input.maxLength = 160; input.spellcheck = false; input.autocomplete = 'off';
        input.placeholder = t('as.ph');
        input.setAttribute('aria-label', t('ask.title'));
        const send = el('button', 'aq-send');
        send.type = 'button'; send.title = t('ask.send');
        send.innerHTML = window.icon ? window.icon('arrow-right') : '→';
        row.append(input, send);
        const pick = el('div', 'as-pick'); pick.hidden = true;
        const card = el('div', 'as-card'); card.hidden = true;
        host.append(head, quick, row, pick, card);
        const size = () => { if (opts.onSize) opts.onSize(); };
        let cx = null, seq = 0, lastSig = '', hideT = null, pinned = false, pickFor = null;

        async function refresh() {
            const c = await coreCall('context', { ctx: await appCtx() });
            if (!c || !c.ok) return cx;
            const sig = JSON.stringify([c.mode, c.my, c.quick, c.scope]);
            cx = c;
            if (sig === lastSig) return cx;
            lastSig = sig;
            badge.textContent = c.mode.label;
            badge.className = 'as-badge as-badge-' + c.mode.kind;
            me.textContent = c.my ? c.my.name + (c.my.level ? ' · ' + t('as.lv', { lv: c.my.level }) : '') : '';
            quick.replaceChildren();
            (c.quick || []).forEach(q => {
                const b = el('button', 'as-q', q.label);
                b.type = 'button';
                b.onclick = () => runQuick(q.id);
                quick.appendChild(b);
            });
            size();
            return cx;
        }
        function runQuick(id) {
            if (id === 'counter') return openPicker('counter');
            if (id === 'pick3') return openPick3();
            ask({ intent: id });
        }

        // ----- khung trả lời -----
        function armHide() {
            clearTimeout(hideT);
            if (!hud || pinned || card.hidden) return;
            const sec = (cx && cx.hideSec) || 14;
            hideT = setTimeout(() => { if (!card.matches(':hover') && !pinned) { showCard(null); if (opts.onCardOpen) opts.onCardOpen(false); } else armHide(); }, sec * 1000);
        }
        let cardSig = '';
        function showCard(r, extra) {
            const sig = r ? JSON.stringify([r.title, r.lines, r.rows, r.source, extra]) : '';
            if (sig === cardSig) { armHide(); return; }
            cardSig = sig;
            card.replaceChildren();
            card.hidden = !r;
            if (!r) { size(); return; }
            const top = el('div', 'as-card-head');
            top.appendChild(el('span', 'as-card-title', r.title || ''));
            if (hud) {
                const pin = el('button', 'as-pin' + (pinned ? ' on' : ''));
                pin.type = 'button'; pin.title = t(pinned ? 'as.unpin' : 'as.pin');
                pin.innerHTML = window.icon ? window.icon('star') : '★';
                pin.onclick = () => { pinned = !pinned; pin.classList.toggle('on', pinned); pin.title = t(pinned ? 'as.unpin' : 'as.pin'); armHide(); };
                top.appendChild(pin);
            }
            const x = el('button', 'as-x');
            x.type = 'button'; x.title = t('ux.close');
            x.innerHTML = window.icon ? window.icon('x') : '×';
            x.onclick = () => { pinned = false; showCard(null); if (opts.onCardOpen) opts.onCardOpen(false); };
            top.appendChild(x);
            card.appendChild(top);
            // cửa sổ lớn: đủ chữ (r.full, vd mô tả gậy xanh); trong trận: dòng ngắn
            ((!hud && Array.isArray(r.full) && r.full.length ? r.full : r.lines) || []).forEach(l => card.appendChild(el('div', 'as-line', l)));
            const rows = el('div', 'as-rows');
            card.appendChild(rows);
            renderRows(rows, r.rows, r.mode && r.mode.event, hud ? 26 : 32);
            if (extra && extra.meta) card.appendChild(el('div', 'aq-meta', extra.meta));
            if (extra && extra.warn) card.appendChild(el('div', 'aq-warn', extra.warn));
            if (r.canFocus && r.target) {
                const f = el('button', 'as-act', t('as.focus_btn', { name: r.name }));
                f.type = 'button';
                f.onclick = async () => { const res = await setFocus(r.target); if (res.ok && opts.onFocusPick) opts.onFocusPick(res.focus); f.disabled = true; f.textContent = t('as.focus_done'); };
                card.appendChild(f);
            }
            size();
            if (opts.onCardOpen) opts.onCardOpen(true);
            armHide();
        }
        card.addEventListener('mouseenter', () => clearTimeout(hideT));
        card.addEventListener('mouseleave', armHide);

        // ----- hỏi -----
        async function ask(a) {
            const my = ++seq;
            hidePicker();
            if (!cx) await refresh();
            const wait = setTimeout(() => { if (my === seq) showCard({ title: t('aic.loading'), lines: [], rows: [] }); }, 200);
            if (opts.onBusy) opts.onBusy(true);
            const r = await coreCall('ask', Object.assign({ lang: lang(), ctx: await appCtx(), queue: hud }, a), 4000);
            clearTimeout(wait);
            if (opts.onBusy) opts.onBusy(false);
            if (my !== seq) return;
            if (!r || !r.ok) { showCard({ title: t('ask.title'), lines: [t('ask.off')], rows: [] }); return; }
            if (r.need === 'target' || r.need === 'hero') { showCard(null); openPicker(r.need === 'target' ? 'counter' : r.intent); return; }
            if (r.pick3) { showCard(null); openPick3(); return; }
            const meta = r.queued ? t('as.queued', { n: r.queued }) : '';
            showCard(r, { meta });
            if (r.modelToken && typeof api.aiCounter === 'function') {
                const m = await Promise.resolve(api.aiCounter({ hero: r.modelToken, lang: lang() })).catch(() => null);
                if (my !== seq || !m || !m.ok) return;
                if (m.source === 'ai' && Array.isArray(m.lines) && m.lines.length) {
                    const keep = hud ? Math.min(3, r.lines.length) : 4;
                    showCard(Object.assign({}, r, { lines: m.lines.slice(0, keep), source: 'ai' }), { meta: t('aic.src_ai') + (meta ? ' · ' + meta : '') });
                }
            }
        }
        function submit(text) {
            const q = String(text != null ? text : input.value).trim();
            if (!q) return;
            ask({ text: q });
        }
        input.addEventListener('keydown', e => {
            if (e.isComposing) return;
            if (e.key === 'Enter') { e.preventDefault(); const v = input.value; input.select(); submit(v); }
        });
        send.onclick = () => { submit(); input.focus(); };

        // ----- danh sách chọn hero (theo chế độ) -----
        function hidePicker() { if (!pick.hidden) { pick.hidden = true; pick.replaceChildren(); pickFor = null; size(); } }
        async function openPicker(purpose) {
            pickFor = purpose;
            if (hud) showCard(null); // trong trận: danh sách chọn thay chỗ khung trả lời (không chồng 2 khối)
            if (!cx) await refresh();
            const sc = await scopeHeroes(cx);
            const ix = await heroIndex();
            pick.replaceChildren();
            pick.hidden = false;
            pick.appendChild(el('div', 'as-pick-title', t(purpose === 'counter' ? 'as.pick_counter' : 'as.pick_for')));
            const f = el('input', 'aq-input as-pick-filter');
            f.type = 'text'; f.maxLength = 30; f.spellcheck = false; f.autocomplete = 'off';
            f.placeholder = t('as.filter');
            const grid = el('div', 'as-grid');
            const note = el('div', 'as-pick-note');
            pick.append(f, grid, note);
            const all = Object.values(ix.byKey);
            const draw = () => {
                const q = foldTxt(f.value).trim();
                let list = sc.list.filter(h => !q || foldTxt(h.name).includes(q));
                // không biết hero nào của trận / demo → tìm trong TẤT CẢ hero (chỉ khi gõ, tối đa 8)
                if ((sc.all || !list.length) && q) list = list.concat(all.filter(h => foldTxt(h.name).includes(q) && !list.some(x => x.key === h.key)).slice(0, 8));
                grid.replaceChildren();
                list.slice(0, hud ? 10 : 16).forEach(h => {
                    const b = el('button', 'af-chip');
                    b.type = 'button'; b.title = h.name;
                    if (h.img) { const im = el('img'); im.alt = ''; im.onerror = () => im.remove(); im.src = h.img; b.appendChild(im); }
                    b.appendChild(el('span', '', h.name));
                    b.onclick = () => choose(h.key);
                    grid.appendChild(b);
                });
                note.textContent = sc.note && !q ? t(sc.note) : (!list.length && q ? t('ask.focus_unknown') : '');
                note.hidden = !note.textContent;
                size();
            };
            const choose = k => {
                pushRecent(k);
                const p = pickFor;
                hidePicker();
                if (p === 'counter') ask({ intent: 'counter', target: k });
                else ask({ intent: p || 'build', hero: k });
            };
            f.addEventListener('keydown', e => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); const b = grid.querySelector('button'); if (b) b.click(); } });
            f.addEventListener('input', draw);
            draw();
            setTimeout(() => f.focus(), 0);
        }

        // ----- event: chọn 1 trong 3 (xếp hạng = core event-picks qua events:rankChoice) -----
        async function openPick3() {
            if (hud) showCard(null);
            if (!cx) await refresh();
            const p = await coreCall('pool', { stage: cx && cx.stage });
            pick.replaceChildren();
            pick.hidden = false;
            pickFor = 'pick3';
            if (!p || !p.ok || !p.list.length) { pick.appendChild(el('div', 'as-pick-note', t('as.pick3_off'))); size(); return; }
            pick.appendChild(el('div', 'as-pick-title', t('as.pick3_title')));
            const f = el('input', 'aq-input as-pick-filter');
            f.type = 'text'; f.maxLength = 40; f.spellcheck = false; f.autocomplete = 'off';
            f.placeholder = t('as.pick3_filter');
            const sel = [];
            const chosen = el('div', 'as-icons as-sel');
            const grid = el('div', 'as-grid as-grid-opt');
            pick.append(f, chosen, grid);
            const drawSel = () => {
                chosen.replaceChildren();
                sel.forEach(o => { const ic = iconEl({ kind: 'ev', key: o.id, name: o.name, src: o.icon || '' }, p.event, 26); ic.onclick = () => { sel.splice(sel.indexOf(o), 1); drawSel(); draw(); }; chosen.appendChild(ic); });
                chosen.hidden = !sel.length;
            };
            const draw = () => {
                const q = foldTxt(f.value).trim();
                grid.replaceChildren();
                p.list.filter(o => !sel.includes(o) && (!q || foldTxt(o.name).includes(q))).slice(0, hud ? 8 : 14).forEach(o => {
                    const b = el('button', 'as-opt' + (o.own ? ' own' : ''));
                    b.type = 'button';
                    b.appendChild(iconEl({ kind: 'ev', key: o.id, name: o.name, src: o.icon || '' }, p.event, 20));
                    b.appendChild(el('span', '', o.name));
                    b.onclick = async () => { sel.push(o); f.value = ''; drawSel(); draw(); if (sel.length === 3) rank(); };
                    grid.appendChild(b);
                });
                size();
            };
            const rank = async () => {
                const ids = sel.map(o => o.id);
                let list = null;
                try { list = api.eventsRankChoice ? await api.eventsRankChoice({ event: p.event, hero: p.hero || '', ids, stage: p.stage }) : null; } catch { list = null; }
                hidePicker();
                if (!Array.isArray(list) || !list.length) { showCard({ title: t('as.t_pick3'), lines: [t('as.pick3_fail')], rows: [] }); return; }
                const best = list.find(x => x && x.best) || list[0];
                const byId = new Map(sel.map(o => [o.id, o]));
                showCard({
                    title: t('as.t_pick3'), mode: { event: p.event },
                    lines: [t('as.pick3_best', { name: best.name || best.id }), best.why ? String(best.why) : ''].filter(Boolean),
                    rows: [{ id: 'pick3', label: '', icons: list.map(x => ({ kind: 'ev', key: x.id, name: (x.name || x.id) + (x.score != null ? ' · ' + x.score : ''), src: (byId.get(x.id) && byId.get(x.id).icon) || '', best: x === best || undefined })) }],
                });
            };
            f.addEventListener('input', draw);
            drawSel(); draw();
            setTimeout(() => f.focus(), 0);
        }

        window.addEventListener('i18n-changed', () => { input.placeholder = t('as.ph'); send.title = t('ask.send'); lastSig = ''; refresh(); });
        return {
            el: input,
            open: () => { refresh(); if (!hud) setTimeout(() => input.focus(), 0); else input.focus(); },
            refresh,
            collapse: () => { hidePicker(); },
            hasCard: () => !card.hidden,
            pinned: () => pinned,
            ask: text => submit(text),
            armHide,
        };
    }

    // Câu hỏi tự do của ô "Hỏi nhanh" (prompt.js) → core trợ lý: câu trả lời có cấu trúc, không bao giờ chữ thô của model
    async function assist(text, extra) {
        const r = await coreCall('ask', Object.assign({ text: String(text || '').slice(0, 200), lang: lang(), ctx: await appCtx() }, extra || {}), 4000);
        if (!r || !r.ok) return null;
        if (r.modelToken && api && typeof api.aiCounter === 'function') {
            const m = await Promise.resolve(api.aiCounter({ hero: r.modelToken, lang: lang() })).catch(() => null);
            if (m && m.ok && m.source === 'ai' && Array.isArray(m.lines) && m.lines.length) r.aiLines = m.lines.slice(0, 4);
        }
        return r;
    }

    window.DotaAICounter = { card, askText, isOn, mountAsk, enemyChips, focusState, setFocus, mountFocus, heroIndex, mountAssist, assist, renderRows };

    // Cửa sổ lớn: nút "Hỏi trợ lý AI" ở thanh trên → khung hỏi bật xuống. Chỉ hiện khi core ai-counter bật.
    function initMain() {
        const b = document.getElementById('btn-ask');
        const pop = document.getElementById('ask-pop');
        const box = document.getElementById('ask-pop-box');
        if (!b || !pop || !box) return;
        let ui = null;
        const open = on => {
            on = !!on;
            if (on && !ui) ui = mountAssist(box, { mode: 'main' });
            pop.hidden = !on;
            b.setAttribute('aria-expanded', String(on));
            b.classList.toggle('on', on);
            if (on) setTimeout(() => ui.open(), 0);
        };
        b.onclick = e => { e.stopPropagation(); open(pop.hidden); };
        const x = document.getElementById('ask-pop-x');
        if (x) x.onclick = () => open(false);
        document.addEventListener('mousedown', e => { if (!pop.hidden && !pop.contains(e.target) && !b.contains(e.target)) open(false); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); open(false); } });
        let avail = null;
        const check = async () => {
            const on = await isOn();
            if (on === avail) return;
            avail = on;
            b.hidden = !on;
            if (!on) open(false);
        };
        check();
        window.addEventListener('focus', check);
        setInterval(check, 60000);
    }
    if (document.getElementById('btn-ask')) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMain); else initMain();
    }
})();
