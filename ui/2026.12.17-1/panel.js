document.addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea,[contenteditable]')) e.preventDefault(); }, true);
// Bảng chữ dùng chung cho 3 vị trí trên / dưới / trái (bản Rust).
// Nhận 2 kiểu thông báo do tiến trình chính định tuyến tới vị trí này:
//  - dòng nhắc (hud:toast): mỗi lần chỉ 1 dòng; dòng ưu tiên cao hơn chen lên ngay, dòng thấp hơn chờ tới lượt
//  - khung ghi chú (hud:note): giữ tới khi có cái mới hoặc bị xoá
(() => {
    const __setT = (n, v) => { if (!n) return; const t = v == null ? '' : String(v); if (n.textContent === t) return; const f = n.firstChild; if (f && f.nodeType === 3 && !f.nextSibling) f.nodeValue = t; else n.textContent = t; }; // chữ đổi: sửa nút chữ tại chỗ (không thêm/xoá node)
    window.DotaShared.opt.noTitle = true; // bảng chữ trong trận: không tooltip khi rê chuột (14/12)
    const { el, keyChips, noteSteps } = window.DotaShared; // bảng trái dùng thêm spellIcon / fileUrl / imgOrText (khối dưới)
    const pos = window.__PANEL_POS__ || new URLSearchParams(location.search).get('pos') || 'top';
    document.body.classList.add('pos-' + pos);
    const order = pos === 'bottom' ? ['note', 'toasts'] : ['toasts', 'note'];
    const root = document.getElementById('panel');
    order.forEach(id => root.appendChild(document.getElementById(id)));
    const box = document.getElementById('toasts');
    const noteBox = document.getElementById('note');

    window.dota.onPanelOpacity(v => {
        document.body.style.opacity = String(Math.max(0.1, Math.min(1, Number(v) || 1)));
    });

    // ---------- dòng nhắc ----------
    const KIND_CLASS = { info: 'toast', danger: 'toast toast-danger' };
    let current = null;
    let queue = [];

    function draw(t) {
        const node = el('div', KIND_CLASS[t.kind] || KIND_CLASS.info);
        const head = el('div', pos === 'left' ? 'flex items-center gap-2' : 'flex items-center justify-center gap-2');
        head.appendChild(el('div', 'toast-title', t.text));
        if (t.keys) head.appendChild(keyChips(t.keys));
        node.appendChild(head);
        if (String(t.sub || '').trim()) node.appendChild(el('div', 'toast-line', t.sub));
        (t.lines || []).filter(line => String(line || '').trim()).forEach(line => node.appendChild(el('div', 'toast-line', line)));
        box.appendChild(node);
        requestAnimationFrame(fitPanel);
        return node;
    }
    function hideCurrent(instant) {
        if (!current) return;
        clearTimeout(current.timer);
        const node = current.node;
        if (instant) node.remove();
        else { node.classList.add('leaving'); setTimeout(() => node.remove(), 400); }
        current = null;
    }
    // cùng id gửi lại: cùng nội dung → chỉ gia hạn; khác chữ → thay tại chỗ, KHÔNG chạy hiệu ứng vào
    const tSig = t => JSON.stringify([t.kind, t.text, t.keys, t.sub, t.lines]);
    function show(t) {
        if (current && current.t.id === t.id && current.node.isConnected) {
            clearTimeout(current.timer);
            if (tSig(current.t) !== tSig(t)) {
                const n = draw(t);
                n.style.animation = 'none';
                current.node.replaceWith(n);
                current.node = n;
            }
            current.t = t;
            current.timer = setTimeout(next, t.ttl || 8000);
            return;
        }
        box.querySelectorAll('.leaving').forEach(n => n.remove());
        if (current) tipLog(current.t, 'end', 'replaced', t.id);
        hideCurrent(true);
        current = { t, node: draw(t), timer: setTimeout(next, t.ttl || 8000) };
        tipLog(t, 'show');
    }
    // ghi lại tip hiện / hết (thay bởi tip nào) để phân tích sau trận (tips.txt) — không ảnh hưởng hiển thị
    function tipLog(t, ev, why, by) {
        if (!t || !window.dota.panelTipLog) return;
        // show: kèm nội dung + loại (+ core tạo tip) — core đăng ký "tipShown" nhận đúng tip vừa hiện
        const v = { panel: pos, id: t.id, ev, why: why || '', by: by || '' };
        if (ev === 'show') { v.text = String(t.text || '').slice(0, 200); v.cat = t.cat || ''; if (t.plugin) v.plugin = String(t.plugin); }
        window.dota.panelTipLog(v).catch(() => {});
    }
    function next() {
        if (current) tipLog(current.t, 'end', 'expired');
        hideCurrent();
        const now = Date.now();
        queue = queue.filter(q => q.expiresAt > now);
        if (!queue.length) return;
        queue.sort((a, b) => (b.t.priority || 1) - (a.t.priority || 1));
        show(queue.shift().t);
    }
    window.dota.onHudToast(t => {
        queue = queue.filter(q => q.t.id !== t.id);
        if (t.dismiss) {
            if (current && current.t.id === t.id) next();
            return;
        }
        if (!current || current.t.id === t.id || (t.priority || 1) >= (current.t.priority || 1)) show(t);
        else queue.push({ t, expiresAt: Date.now() + (t.ttl || 8000) });
    });

    // ---------- khung ghi chú ----------
    let note = null;
    let edit = null;
    let drawn = '';

    // Đếm ngược (note.items[].countdown = { id, ms, label }): trang tự chạy đồng hồ — Rust KHÔNG gửi lại mỗi giây,
    // nên bảng không vẽ lại / nhấp nháy. Cùng id = cùng lượt đếm (giữ mốc bắt đầu khi bảng vẽ lại vì lý do khác).
    const cdStart = new Map();
    let cdTimer = 0;
    function cdTick() {
        let alive = false;
        noteBox.querySelectorAll('.note-cd').forEach(n => {
            const left = Math.max(0, Number(n.dataset.end) - Date.now());
            const tot = Math.max(1, Number(n.dataset.ms));
            const bar = n.querySelector('.note-cd-bar > i');
            if (bar) bar.style.width = (100 * left / tot).toFixed(1) + '%';
            const s = n.querySelector('.note-cd-s');
            if (s) __setT(s, Math.ceil(left / 1000) + 's');
            n.classList.toggle('is-low', left <= 1000);
            if (left > 0) alive = true;
        });
        cdTimer = alive ? requestAnimationFrame(cdTick) : 0;
    }
    function noteCountdown(cd) {
        const id = String(cd.id || '');
        if (!cdStart.has(id)) { cdStart.set(id, Date.now()); if (cdStart.size > 20) cdStart.delete(cdStart.keys().next().value); }
        const box2 = el('div', 'note-cd');
        box2.dataset.end = String(cdStart.get(id) + Number(cd.ms || 0));
        box2.dataset.ms = String(Number(cd.ms || 1));
        const row = el('div', 'note-cd-row');
        row.append(el('span', 'note-cd-l', cd.label || ''), el('b', 'note-cd-s', ''));
        const bar = el('div', 'note-cd-bar'); bar.appendChild(el('i'));
        box2.append(row, bar);
        return box2;
    }
    function renderNote() {
        const sig = JSON.stringify([note, edit && edit.label]);
        if (sig === drawn) return;
        drawn = sig;
        noteBox.innerHTML = '';
        if (edit) {
            const tag = el('div', 'panel-edit-tag');
            tag.appendChild(el('div', 'font-semibold', t('panel.edit_title', { label: edit.label })));
            tag.appendChild(el('div', 'opacity-90', t('panel.edit_save', { hotkey: edit.hotkey })));
            tag.appendChild(el('div', 'opacity-90', edit.cats && edit.cats.length ? t('panel.edit_receiving', { list: edit.cats.join(' · ') }) : t('panel.edit_none')));
            noteBox.appendChild(tag);
        }
        if (!note) { fitPanel(); return; }
        const card = el('div', 'note-card');
        card.appendChild(el('div', 'note-title', note.title));
        const cols = el('div', 'note-cols');
        (note.items || []).forEach(it => {
            const col = el('div', 'min-w-0');
            if (it.head) col.appendChild(el('div', 'note-head', it.head));
            if (it.steps && it.steps.length) col.appendChild(noteSteps(it.steps, note.imgBase));
            (it.lines || []).forEach(line => col.appendChild(el('div', 'note-line', line)));
            if (it.countdown && it.countdown.ms > 0) col.appendChild(noteCountdown(it.countdown));
            (it.warn || []).forEach(line => col.appendChild(el('div', 'note-line note-warn', line)));
            cols.appendChild(col);
        });
        card.appendChild(cols);
        if (note.footer) card.appendChild(el('div', 'note-foot', note.footer));
        noteBox.appendChild(card);
        cueFx(card, note.cue);
        fitPanel();
        if (!cdTimer && noteBox.querySelector('.note-cd')) cdTimer = requestAnimationFrame(cdTick);
    }

    // ---------- nhắc chừng realtime khi tập combo (irp.rs: note.cue = { kind: step|done|wrong|slow, n, want, live }) ----------
    // Hiệu ứng chỉ chạy khi số đếm n tăng (mỗi lần GSI nhận 1 bước). Âm "tách" tuỳ chọn: Cài đặt → HUD (settings.irpCue)
    let cueN = 0, cueCfg = { flash: true, sound: true, live: false };
    let audio = null;
    function tick(kind) {
        try {
            audio = audio || new (window.AudioContext || window.webkitAudioContext)();
            const o = audio.createOscillator(), g = audio.createGain();
            o.type = 'sine';
            o.frequency.value = { step: 880, done: 1320, wrong: 220, slow: 330 }[kind] || 660;
            g.gain.setValueAtTime(0.0001, audio.currentTime);
            g.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (kind === 'done' ? 0.25 : 0.09));
            o.connect(g); g.connect(audio.destination);
            o.start(); o.stop(audio.currentTime + 0.3);
        } catch { /* không có âm thanh thì thôi */ }
    }
    function cueFx(card, cue) {
        if (!cue || !cue.kind || !(cue.n > cueN)) { if (cue && cue.n != null && cue.n < cueN) cueN = cue.n; return; }
        cueN = cue.n;
        if (cue.live && !cueCfg.live) return;   // trận thật: chỉ khi bật trong Cài đặt
        if (cueCfg.flash) card.classList.add('cue-' + cue.kind);
        if (cueCfg.sound) tick(cue.kind);
    }
    const applyCue = s => {
        const c = (s && s.irpCue) || {};
        cueCfg = { flash: c.flash !== false, sound: c.sound !== false, live: c.live === true };
    };
    window.dota.getSettings().then(applyCue).catch(() => {});
    if (window.dota.onHubCfg) window.dota.onHubCfg(applyCue);

    // Thu nhỏ khung ghi chú cho vừa cửa sổ bảng (chữ to theo --fs / bảng bị kéo nhỏ)
    // 1920 (14/12): co tối đa còn 90% (dưới mức đó chữ < ~10px, khó đọc trong trận); vẫn không vừa thì CẮT DƯỚI + mờ dần.
    // Thứ tự ưu tiên chỗ: danh sách skill > dòng nhắc (tip) > ghi chú. Chỉ đổi style / class — không dựng lại node.
    const FIT_MIN = 0.9;
    function fitPanel() {
        noteBox.style.zoom = 1;
        noteBox.style.maxHeight = '';
        box.style.maxHeight = '';
        // bảng trái: trừ danh sách skill (trên)
        const extra = ['skills'].reduce((n, id) => { const x = document.getElementById(id); return n + (x && !x.hidden ? x.offsetHeight : 0); }, 0);
        const boxAvail = window.innerHeight - extra - 12;
        const boxCut = box.scrollHeight > boxAvail + 1;
        box.classList.toggle('is-cut', boxCut);
        if (boxCut) box.style.maxHeight = Math.max(0, boxAvail) + 'px';
        const avail = window.innerHeight - box.offsetHeight - extra - 16;
        const need = noteBox.scrollHeight;
        const z = need > avail && avail > 0 ? Math.max(FIT_MIN, avail / need) : 1;
        noteBox.style.zoom = z;
        const cut = need > 0 && need * z > avail + 1;
        noteBox.classList.toggle('is-cut', cut);
        if (cut) noteBox.style.maxHeight = Math.max(0, Math.floor(avail / z)) + 'px';
    }
    window.addEventListener('resize', fitPanel);
    // Cỡ chữ riêng của bảng này (Cài đặt → HUD → Hub trong trận: settings.hubFonts[top|bottom|left], 0.7–1.6)
    const applyFont = s => {
        const v = Number((((s || {}).hubFonts) || {})[pos]);
        if (v > 0) document.documentElement.style.setProperty('--fs', String(Math.max(0.6, Math.min(1.8, v))));
        else document.documentElement.style.removeProperty('--fs');
        // nền tip riêng bảng này (settings.hubTipBg[pos], 0–1): đổi biến CSS, không vẽ lại tip
        const tb = (((s || {}).hubTipBg) || {})[pos];
        const tbn = Number(tb);
        const on = tb !== undefined && tb !== null && tb !== '' && isFinite(tbn);
        if (document.body.classList.contains('has-tipbg') !== on) document.body.classList.toggle('has-tipbg', on);
        if (on) document.documentElement.style.setProperty('--tip-bg', String(Math.max(0, Math.min(1, tbn))));
        else document.documentElement.style.removeProperty('--tip-bg');
        const clear = on && tbn <= 0.05;
        if (document.body.classList.contains('tipbg-clear') !== clear) document.body.classList.toggle('tipbg-clear', clear);
        const bg = Number((s || {}).hubEditBg);
        document.documentElement.style.setProperty('--edit-bg', String(bg > 0 ? Math.min(0.6, bg) : 0));
        fitPanel();
    };
    if (window.dota.onHubCfg) window.dota.onHubCfg(applyFont);
    window.dota.getSettings().then(applyFont).catch(() => {});
    window.dota.onHudNote(sec => { note = sec; renderNote(); });
    // hết trận / mất GSI (panels.rs clear_ingame): bỏ dòng nhắc + hàng chờ + ghi chú đang treo
    if (window.dota.onHudClear) window.dota.onHudClear(() => { queue = []; hideCurrent(true); note = null; renderNote(); });
    window.addEventListener('i18n-changed', () => { drawn = ''; renderNote(); });

    // ================= BẢNG TRÁI: danh sách skill (trên cùng) — 14/12 =================
    // Skill: chọn ở IRP (icon "Skill"), Rust gửi hud:skills khi danh sách / mốc hồi chiêu đổi; trang tự đếm ngược tại chỗ.
    // Sửa đội hình (14/12 18:24, anh chốt): ở CỬA SỔ LỚN (màn Vào trận), không ở bảng chữ trong trận.
    if (pos === 'left') (() => {
        const api = window.dota;
        const { spellIcon } = window.DotaShared;
        const core = { imgBase: '' };
        // ---------- danh sách skill ----------
        const skBox = el('div', 'sk-list');
        skBox.id = 'skills';
        skBox.hidden = true;
        root.insertBefore(skBox, root.firstChild);
        let skData = null, skSig = '', skTimer = 0, skPaused = false;
        function skRow(it) {
            const row = el('div', 'sk-row');
            row.dataset.id = it.id;
            row.appendChild(spellIcon({ name: it.name, icon: it.icon, keys: '' }, core.imgBase, 22));
            row.appendChild(el('span', 'sk-name', it.name));
            if (it.keys) row.appendChild(keyChips(it.keys, false, true));
            const cd = el('b', 'sk-cd');
            cd.appendChild(document.createTextNode('')); // số giây sửa tại chỗ (nodeValue), không thêm/xoá node
            row.appendChild(cd);
            return row;
        }
        function skTick() {
            const now = Date.now();
            let alive = false;
            for (const r of skBox.children) {
                const left = skPaused ? Number(r.dataset.left || 0) * 1000 : Math.max(0, Number(r.dataset.end || 0) - now);
                const on = left > 0;
                if (r.classList.contains('on-cd') !== on) r.classList.toggle('on-cd', on);
                __setT(r.lastChild, on ? String(Math.ceil(left / 1000)) : '');
                if (on && !skPaused) alive = true;
            }
            skTimer = alive ? requestAnimationFrame(skTick) : 0;
        }
        function skRender(p) {
            skData = p;
            const items = (p && p.items) || [];
            if (!items.length) {
                skSig = '';
                if (!skBox.hidden) { skBox.hidden = true; skBox.replaceChildren(); fitPanel(); }
                return;
            }
            const sig = JSON.stringify([items, core.imgBase]);
            if (sig !== skSig) {
                skSig = sig;
                skBox.replaceChildren(...items.map(skRow));
                skBox.hidden = false;
                fitPanel();
            }
            const now = Date.now(), cd = p.cd || {}, lk = new Set(p.locked || []);
            for (const r of skBox.children) {
                // chưa nâng / Invoker thiếu orb: mờ, không đếm (chỉ đổi lớp, không dựng lại)
                const isLk = lk.has(r.dataset.id);
                if (r.classList.contains('locked') !== isLk) r.classList.toggle('locked', isLk);
                const left = isLk ? 0 : Number(cd[r.dataset.id] || 0);
                r.dataset.left = String(left);
                r.dataset.end = String(left > 0 ? now + left * 1000 : 0);
            }
            skPaused = !!p.paused;
            if (skTimer) cancelAnimationFrame(skTimer);
            skTimer = 0;
            skTick();
        }
        if (api.onHudSkills) api.onHudSkills(p => skRender(p));

        if (api.onHudClear) api.onHudClear(() => skRender(null));
        window.addEventListener('i18n-changed', () => { skSig = ''; skRender(skData); });
        (async () => {
            try { core.imgBase = ((await api.loadCore()) || {}).imgBase || ''; } catch { /* chưa có dữ liệu */ }
            try { skRender(api.skillsState ? await api.skillsState() : null); } catch { /* bỏ qua */ }
        })();
    })();

    // ---------- sắp xếp vị trí: giữ chuột trái ở bất kỳ đâu trong bảng để kéo ----------
    let dragging = false;
    document.addEventListener('mousedown', e => {
        if (!edit || e.button !== 0) return;
        e.preventDefault();
        dragging = true;
        window.dota.panelDragStart(pos);
    });
    const endDrag = () => { if (dragging) { dragging = false; window.dota.panelDragEnd(); } };
    window.addEventListener('mouseup', endDrag);
    window.addEventListener('blur', endDrag);

    window.dota.onLayoutEdit(info => {
        const on = !!(info && info.on);
        document.body.classList.toggle('layout-edit', on);
        edit = on ? info : null;
        drawn = '';
        renderNote();
    });

    // Trạng thái ban đầu: độ trong suốt + ghi chú + đang sắp xếp hay không
    (async () => {
        try {
            const st = await window.dota.panelState(pos);
            if (!st) return;
            document.body.style.opacity = String(Math.max(0.1, Math.min(1, Number(st.opacity) || 1)));
            note = st.note || null;
            edit = st.edit || null;
            document.body.classList.toggle('layout-edit', !!edit);
            renderNote();
        } catch { /* chưa có tiến trình chính thì thôi */ }
    })();
})();
