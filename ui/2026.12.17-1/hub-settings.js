// Cài đặt → HUD: khối "Hub trong trận" (docs/Y-TUONG.md mục 4b).
//  - Bộ icon theo hero (preset): tích chọn icon nào hiện + kéo để đổi thứ tự (settings.hubPresets)
//  - Phím tắt toàn cục: Ctrl+1…0 cho icon 1–10, phím Luyện hero (settings.hubKeys)
//  - Tự mờ khi chuột không ở gần (settings.hubFade), chế độ "tự nhớ" cho hẹn giờ (settings.hubMemory)
//  - Cỡ chữ riêng từng bảng chữ (trên / dưới / trái) + tooltip hub, xem trước ngay (settings.hubFonts)
// Mọi thay đổi lưu ngay → Rust phát hub:cfg → hub, khối góc, bảng chữ áp dụng tức thì.
(() => {
    const api = window.dota;
    const HI = window.DotaHubIcons;
    const { el } = window.DotaShared;
    let settings = {};
    let heroes = [];
    let target = '_default';
    let box = null;

    const save = (() => {
        let timer = null, patch = {};
        return (p, now) => {
            Object.assign(patch, p);
            Object.assign(settings, p);
            clearTimeout(timer);
            const go = () => { const x = patch; patch = {}; api.saveSettings(x).catch(() => {}); };
            if (now) go(); else timer = setTimeout(go, 160);
        };
    })();

    function section(titleKey, hintKey) {
        const s = el('div', 'flex flex-col gap-2');
        s.appendChild(el('div', 'section-title', t(titleKey)));
        if (hintKey) s.appendChild(el('p', 'text-2xs text-dim', t(hintKey)));
        return s;
    }

    // ---------- bộ icon (preset) ----------
    function presetList() {
        const p = settings.hubPresets || {};
        const own = Array.isArray(p[target]) ? p[target].filter(id => HI.BY_ID[id]) : null;
        const on = own && (own.length || target === '_default') ? own : HI.presetFor(settings, target === '_default' ? null : target);
        const off = HI.DEFAULT.filter(id => !on.includes(id));
        return { on, all: [...on, ...off], own: !!own };
    }
    function savePreset(ids) {
        const p = Object.assign({}, settings.hubPresets || {});
        p[target] = ids;
        save({ hubPresets: p }, true);
    }
    function renderPreset(host) {
        host.innerHTML = '';
        const row = el('div', 'flex flex-wrap items-center gap-2');
        const sel = el('select', 'field h-8 px-2 text-sm w-auto');
        sel.id = 'hubp-target';
        const optDef = el('option', '', t('hubset.preset_default'));
        optDef.value = '_default';
        sel.appendChild(optDef);
        heroes.forEach(h => { const o = el('option', '', h.name + ((settings.hubPresets || {})[h.key] ? ' •' : '')); o.value = h.key; sel.appendChild(o); });
        sel.value = target;
        sel.onchange = () => { target = sel.value; renderPreset(host); };
        row.appendChild(sel);
        const { on, all, own } = presetList();
        if (target !== '_default') {
            row.appendChild(el('span', 'text-2xs text-dim', own ? t('hubset.preset_own') : t('hubset.preset_inherit')));
            if (own) {
                const reset = el('button', 'btn h-8', t('hubset.preset_reset'));
                reset.type = 'button';
                reset.onclick = () => { const p = Object.assign({}, settings.hubPresets || {}); delete p[target]; save({ hubPresets: p }, true); renderPreset(host); };
                row.appendChild(reset);
            }
        }
        host.appendChild(row);
        const list = el('div', 'hubp-list');
        all.forEach((id, i) => {
            const it = el('div', 'hubp-row');
            it.draggable = true;
            it.dataset.id = id;
            const grip = el('span', 'hubp-grip', '⋮⋮');
            const cb = el('input');
            cb.type = 'checkbox';
            cb.checked = on.includes(id);
            cb.setAttribute('aria-label', t('hub.i.' + id));
            cb.onchange = () => savePreset(collect(list));
            const ic = el('span', 'hubp-ico');
            ic.innerHTML = window.icon(HI.BY_ID[id].icon);
            const name = el('span', 'flex-1 min-w-0 truncate', t('hub.i.' + id));
            const ph = el('span', 'text-3xs text-dim', HI.BY_ID[id].phases.length === 3 ? t('hubset.phase_all') : HI.BY_ID[id].phases.map(p => t('hubset.phase_' + p)).join(' · '));
            const idx = on.indexOf(id);
            const key = el('span', 'hubp-key', idx >= 0 && idx < 10 ? String((idx + 1) % 10) : '');
            it.append(grip, cb, ic, name, ph, key);
            list.appendChild(it);
        });
        // kéo thả đơn giản để đổi thứ tự
        let dragEl = null;
        list.addEventListener('dragstart', e => { dragEl = e.target.closest('.hubp-row'); if (dragEl) { dragEl.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; } });
        list.addEventListener('dragover', e => {
            if (!dragEl) return;
            e.preventDefault();
            const over = e.target.closest('.hubp-row');
            if (!over || over === dragEl) return;
            const r = over.getBoundingClientRect();
            list.insertBefore(dragEl, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
        });
        list.addEventListener('dragend', () => { if (dragEl) { dragEl.classList.remove('dragging'); dragEl = null; savePreset(collect(list)); renderPreset(host); } });
        host.appendChild(list);
        host.appendChild(el('p', 'text-2xs text-dim', t('hubset.preset_hint')));
    }
    const collect = list => [...list.querySelectorAll('.hubp-row')].filter(r => r.querySelector('input').checked).map(r => r.dataset.id);

    // ---------- phím tắt ----------
    function renderKeys(host) {
        const cfg = HI.cfgOf(settings);
        const row = el('div', 'flex flex-wrap items-center gap-2');
        const lab = el('label', 'flex items-center gap-2 text-sm');
        const on = el('input'); on.type = 'checkbox'; on.id = 'hubk-on'; on.checked = cfg.keys.on;
        lab.append(on, el('span', '', t('hubset.keys_on')));
        const mod = el('select', 'field h-8 px-2 text-sm w-auto');
        mod.id = 'hubk-mod';
        ['Ctrl', 'Alt', 'Ctrl+Shift', 'Ctrl+Alt'].forEach(m => { const o = el('option', '', `${m}+1…0`); o.value = m; mod.appendChild(o); });
        mod.value = cfg.keys.mod;
        row.append(lab, mod);
        const row2 = el('div', 'flex flex-wrap items-center gap-2');
        row2.appendChild(el('span', 'text-sm', t('hubset.keys_train')));
        const train = el('input', 'field h-8 px-2 text-sm w-40');
        train.id = 'hubk-train';
        train.value = cfg.keys.train;
        train.placeholder = t('hubset.keys_off');
        row2.appendChild(train);
        // IRP chế độ luyện: Ctrl+↑/↓ = bài trước / sau (Ctrl+1…0 = combo khi đang luyện)
        const lab3 = el('label', 'flex items-center gap-2 text-sm');
        const irpK = el('input'); irpK.type = 'checkbox'; irpK.id = 'hubk-irp';
        irpK.checked = !(settings.hubKeys && settings.hubKeys.irp === false);
        lab3.append(irpK, el('span', '', t('hubset.keys_irp')));
        // "Ghi combo" (combo_rec.rs): mặc định Ctrl+Shift+R, để trống = tắt
        const row4 = el('div', 'flex flex-wrap items-center gap-2');
        row4.appendChild(el('span', 'text-sm', t('hubset.rec_key')));
        const recK = el('input', 'field h-8 px-2 text-sm w-40');
        recK.id = 'hubk-rec';
        recK.value = settings.hubKeys && typeof settings.hubKeys.rec === 'string' ? settings.hubKeys.rec : 'Ctrl+Shift+R';
        recK.placeholder = t('hubset.keys_off');
        row4.appendChild(recK);
        // Ẩn/hiện HUB trong trận (panels.rs toggle_notes): mặc định Ctrl+Shift+H, để trống = tắt; vẫn chạy khi HUB đang ẩn
        const row5 = el('div', 'flex flex-wrap items-center gap-2');
        row5.appendChild(el('span', 'text-sm', t('hubset.hud_key')));
        const hudK = el('input', 'field h-8 px-2 text-sm w-40');
        hudK.id = 'hubk-hud';
        hudK.value = settings.hubKeys && typeof settings.hubKeys.hud === 'string' ? settings.hubKeys.hud : 'Ctrl+Shift+H';
        hudK.placeholder = t('hubset.keys_off');
        row5.appendChild(hudK);
        const put = () => save({ hubKeys: { on: on.checked, mod: mod.value, train: train.value.trim(), irp: irpK.checked, rec: recK.value.trim(), hud: hudK.value.trim() } }, true);
        on.onchange = put; mod.onchange = put; train.onchange = put; irpK.onchange = put; recK.onchange = put; hudK.onchange = put;
        // chế độ luyện của cột hub: tự động (Hero Demo) / luôn bật / tắt
        const row3 = el('div', 'flex flex-wrap items-center gap-2');
        row3.appendChild(el('span', 'text-sm', t('hubset.irp_mode')));
        const im = el('select', 'field h-8 px-2 text-sm w-auto');
        im.id = 'hubk-irp-mode';
        ['auto', 'on', 'off'].forEach(m => { const o = el('option', '', t('hubset.irp_' + m)); o.value = m; im.appendChild(o); });
        im.value = ['on', 'off'].includes(settings.irpTrain) ? settings.irpTrain : 'auto';
        im.onchange = () => { if (window.dota.irpSet) window.dota.irpSet({ mode: im.value }); else save({ irpTrain: im.value }, true); };
        row3.appendChild(im);
        // nhắc chừng realtime khi tập combo (panel.js cueFx): nhấp nháy / âm "tách" / cả trong trận thật
        const cue = (settings.irpCue && typeof settings.irpCue === 'object') ? settings.irpCue : {};
        const cueRow = el('div', 'flex flex-wrap items-center gap-3');
        cueRow.appendChild(el('span', 'text-sm', t('hubset.cue')));
        const mk = (id, key, def) => {
            const lab = el('label', 'flex items-center gap-1.5 text-sm');
            const c = el('input'); c.type = 'checkbox'; c.id = id; c.checked = cue[key] === undefined ? def : cue[key] === true;
            c.onchange = () => { cue[key] = c.checked; save({ irpCue: { ...cue } }, true); };
            lab.append(c, el('span', '', t('hubset.cue_' + key)));
            return lab;
        };
        cueRow.append(mk('hubc-flash', 'flash', true), mk('hubc-sound', 'sound', true), mk('hubc-live', 'live', false));
        host.append(row, row2, lab3, row4, row5, row3, cueRow, el('p', 'text-2xs text-dim', t('hubset.keys_hint')));
    }

    // ---------- tự mờ + tự nhớ ----------
    function renderBehave(host) {
        const cfg = HI.cfgOf(settings);
        const row = el('div', 'flex items-center gap-2');
        row.appendChild(el('span', 'text-sm hubset-lab', t('hubset.fade')));
        const r = el('input', 'flex-1 accent-[var(--accent)]');
        r.type = 'range'; r.min = 15; r.max = 100; r.step = 5; r.value = Math.round(cfg.fade * 100); r.id = 'hubf-fade';
        const v = el('span', 'text-xs w-16 text-right tabular-nums', '');
        const paint = () => { v.textContent = Number(r.value) >= 100 ? t('hubset.fade_off') : r.value + '%'; };
        r.oninput = () => { paint(); save({ hubFade: Number(r.value) / 100 }); };
        paint();
        row.append(r, v);
        const mem = el('label', 'flex items-center gap-2 text-sm');
        const cb = el('input'); cb.type = 'checkbox'; cb.id = 'hubm-on'; cb.checked = cfg.memory;
        cb.onchange = () => save({ hubMemory: cb.checked }, true);
        mem.append(cb, el('span', '', t('hubset.memory')));
        // nền các bảng chữ khi Sắp xếp vị trí (mặc định trong suốt)
        const row2 = el('div', 'flex items-center gap-2');
        row2.appendChild(el('span', 'text-sm hubset-lab', t('hubset.edit_bg')));
        const eb = el('input', 'flex-1 accent-[var(--accent)]');
        eb.type = 'range'; eb.min = 0; eb.max = 60; eb.step = 5; eb.id = 'hubf-editbg';
        eb.value = Math.round(Math.min(0.6, Number(settings.hubEditBg) || 0) * 100);
        const ev = el('span', 'text-xs w-16 text-right tabular-nums', '');
        const paintEb = () => { ev.textContent = Number(eb.value) === 0 ? t('hubset.edit_bg_none') : eb.value + '%'; };
        eb.oninput = () => { paintEb(); save({ hubEditBg: Number(eb.value) / 100 }); };
        paintEb();
        row2.append(eb, ev);
        host.append(row, mem, el('p', 'text-2xs text-dim', t('hubset.memory_hint')), row2);
    }

    // ---------- cỡ chữ từng bảng chữ + tooltip, xem trước ngay ----------
    // ---------- nền tip từng bảng chữ (chỉ độ trong của NỀN, chữ giữ nguyên) — settings.hubTipBg {top,bottom,left} 0–1 ----------
    const TIPBG_DEF = { top: 0.55, bottom: 0.55, left: 0.55 };
    function renderTipBg(host) {
        const cur = () => Object.assign({}, TIPBG_DEF, settings.hubTipBg || {});
        const prev = el('div', 'hubf-preview');
        const cards = {};
        [['top', 'hubset.font_top'], ['bottom', 'hubset.font_bottom'], ['left', 'hubset.font_left']].forEach(([k, label]) => {
            const c = el('div', 'hubf-card');
            c.append(el('div', 'note-title', t(label)), el('div', 'note-line', t('hubset.font_sample')));
            cards[k] = c;
            prev.appendChild(c);
        });
        // xem trước: chỉ đổi nền của thẻ có sẵn (không dựng lại)
        const paint = () => { const v = cur(); for (const k of Object.keys(cards)) cards[k].style.setProperty('background', `rgb(6 10 20 / ${v[k]})`, 'important'); };
        const row = k => {
            const r0 = el('div', 'flex items-center gap-2');
            r0.appendChild(el('span', 'text-sm hubset-lab', t('hubset.font_' + k)));
            const r = el('input', 'flex-1 accent-[var(--accent)]');
            r.type = 'range'; r.min = 0; r.max = 100; r.step = 5; r.value = Math.round(cur()[k] * 100); r.id = 'hubtipbg-' + k;
            const v = el('span', 'text-xs w-12 text-right tabular-nums', r.value + '%');
            r.oninput = () => {
                v.textContent = r.value + '%';
                save({ hubTipBg: Object.assign({}, cur(), { [k]: Number(r.value) / 100 }) });
                paint();
            };
            r0.append(r, v);
            return r0;
        };
        host.append(row('top'), row('bottom'), row('left'), prev);
        paint();
    }

    function renderFonts(host) {
        const cfg = HI.cfgOf(settings);
        const prev = el('div', 'hubf-preview');
        const draw = () => {
            const f = HI.cfgOf(settings).fonts;
            prev.innerHTML = '';
            [['top', 'hubset.font_top'], ['bottom', 'hubset.font_bottom'], ['left', 'hubset.font_left']].forEach(([k, label]) => {
                const c = el('div', 'hubf-card');
                c.style.setProperty('--fs', String(f[k]));
                c.append(el('div', 'note-title', t(label)), el('div', 'note-line', t('hubset.font_sample')));
                prev.appendChild(c);
            });
            // tooltip xem trước giống thật: bên TRÁI nút, mũi tên chỉ vào nút
            const wrap = el('div', 'hubf-tipwrap');
            const tip = el('div', 'hubf-tip', t('hub.i.rune'));
            tip.style.fontSize = f.tip + 'px';
            tip.appendChild(el('div', 'hubf-tip-k', 'Ctrl+5'));
            const btn = el('div', 'hubf-btn');
            btn.innerHTML = window.icon ? window.icon('star') : '★';
            wrap.append(tip, btn);
            prev.appendChild(wrap);
        };
        const slider = (key, label, min, max, step, fmt, val) => {
            const row = el('div', 'flex items-center gap-2');
            row.appendChild(el('span', 'text-sm hubset-lab', t(label)));
            const r = el('input', 'flex-1 accent-[var(--accent)]');
            r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val; r.id = 'hubfont-' + key;
            const v = el('span', 'text-xs w-12 text-right tabular-nums', fmt(val));
            r.oninput = () => {
                v.textContent = fmt(Number(r.value));
                const fonts = Object.assign({}, HI.cfgOf(settings).fonts, { [key]: key === 'tip' ? Number(r.value) : Number(r.value) / 100 });
                save({ hubFonts: fonts });
                draw();
            };
            row.append(r, v);
            return row;
        };
        const pct = n => Math.round(n) + '%';
        host.append(
            slider('top', 'hubset.font_top', 70, 160, 5, pct, Math.round(cfg.fonts.top * 100)),
            slider('bottom', 'hubset.font_bottom', 70, 160, 5, pct, Math.round(cfg.fonts.bottom * 100)),
            slider('left', 'hubset.font_left', 70, 160, 5, pct, Math.round(cfg.fonts.left * 100)),
            slider('tip', 'hubset.font_tip', 9, 15, 1, n => Math.round(n / 11 * 100) + '%', cfg.fonts.tip),   // cùng đơn vị % như 3 bảng (100% = 11px)
            prev,
        );
        draw();
    }

    function render() {
        if (!box) return;
        box.innerHTML = '';
        box.appendChild(el('div', 'section-title', t('hubset.title')));
        box.appendChild(el('p', 'text-2xs text-dim', t('hubset.hint')));
        const grid = el('div', 'hubset-grid');
        const a = section('hubset.preset_title');
        const pHost = el('div', 'flex flex-col gap-2');
        a.appendChild(pHost);
        renderPreset(pHost);
        const b = el('div', 'flex flex-col gap-4');
        const k = section('hubset.keys_title'); renderKeys(k);
        const m = section('hubset.behave_title'); renderBehave(m);
        const f = section('hubset.font_title', 'hubset.font_hint'); renderFonts(f);
        const tb = section('hubset.tipbg_title', 'hubset.tipbg_hint'); renderTipBg(tb);
        b.append(k, m, f, tb);
        grid.append(a, b);
        box.appendChild(grid);
    }

    async function load() {
        settings = (await api.getSettings()) || {};
        if (!heroes.length) {
            try {
                const core = await api.loadCore();
                heroes = (core.heroes || []).map(h => ({ key: h.key, name: h.name })).filter(h => h.key).sort((x, y) => x.name.localeCompare(y.name));
            } catch { heroes = []; }
        }
        render();
    }

    window.DotaHubSettings = {
        // khối cho Cài đặt → tab HUD (renderer.js initSettingsTabs)
        panel() {
            box = el('div', 'panel p-4 flex flex-col gap-3');
            box.id = 'hubset-panel';
            load();
            window.addEventListener('i18n-changed', render);
            return box;
        },
        reload: load,
    };
})();
