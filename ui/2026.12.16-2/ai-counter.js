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

    // Đội địch đã biết trong trận (session: Draft / nhận hero từ màn pick) → [{key, name}]
    let heroesP = null;
    async function enemyChips() {
        if (!api || typeof api.getSession !== 'function') return [];
        if (!heroesP) heroesP = Promise.resolve(api.loadCore ? api.loadCore() : null).then(c => {
            const by = {};
            ((c && c.heroes) || []).forEach(h => { by[h.id] = { key: h.key, name: h.name }; });
            return by;
        }).catch(() => ({}));
        const [s, by] = await Promise.all([Promise.resolve(api.getSession()).catch(() => null), heroesP]);
        return ((s && s.enemies) || []).map(id => by[id]).filter(Boolean);
    }

    window.DotaAICounter = { card, askText, isOn, mountAsk, enemyChips };

    // Cửa sổ lớn: nút "Hỏi trợ lý AI" ở thanh trên → khung hỏi bật xuống. Chỉ hiện khi core ai-counter bật.
    function initMain() {
        const b = document.getElementById('btn-ask');
        const pop = document.getElementById('ask-pop');
        const box = document.getElementById('ask-pop-box');
        if (!b || !pop || !box) return;
        let ui = null;
        const open = on => {
            on = !!on;
            if (on && !ui) ui = mountAsk(box, { mode: 'main', chips: enemyChips });
            pop.hidden = !on;
            b.setAttribute('aria-expanded', String(on));
            b.classList.toggle('on', on);
            if (on) setTimeout(() => ui.focus(), 0);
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
