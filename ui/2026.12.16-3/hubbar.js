document.addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea,[contenteditable]')) e.preventDefault(); }, true);
// Khối nhỏ góc trên-phải màn hình (cửa sổ "hubbar"): nút HỆ THỐNG tách khỏi cột icon gameplay.
// Ẩn / hiện ghi chú · Sắp xếp vị trí bảng · Cài đặt hub (mở Cài đặt → HUD ở cửa sổ lớn). Không lấy focus khỏi Dota.
(() => {
    const __setT = (n, v) => { if (!n) return; const t = v == null ? '' : String(v); if (n.textContent === t) return; const f = n.firstChild; if (f && f.nodeType === 3 && !f.nextSibling) f.nodeValue = t; else n.textContent = t; }; // chữ đổi: sửa nút chữ tại chỗ (không thêm/xoá node)
    const api = window.dota;
    const $ = id => document.getElementById(id);
    const { fmtClock } = window.DotaShared;
    const btn = act => document.querySelector(`#bar [data-act="${act}"]`);
    let layoutEditing = false;

    function setIcon(b, name) { b.removeAttribute('data-icon-done'); b.innerHTML = window.icon(name); }
    function fit() {
        const r = $('wrap');
        // tooltip là cửa sổ riêng (hubtip) → khối góc không đổi kích thước khi rê chuột
        const w = r.offsetWidth, h = r.offsetHeight;
        if (api.hubbarFit) api.hubbarFit(w + 2, h + 2);
    }

    // nút ẨN/HIỆN HUB TRONG TRẬN (3 bảng chữ, IRP, tooltip; khối góc còn lại): icon mắt / mắt gạch + tooltip nói rõ TRẠNG THÁI
    let notesHidden = null;
    const showNotes = h => {
        if (notesHidden === !!h) return; // cùng trạng thái → không vẽ lại icon
        notesHidden = !!h;
        const b = btn('notes');
        setIcon(b, notesHidden ? 'eye-off' : 'eye');
        b.classList.toggle('warn', notesHidden);
        b.setAttribute('aria-label', t(notesHidden ? 'hubbar.notes_hidden' : b.dataset.hint));
    };
    btn('notes').onclick = async () => { showNotes(await api.toggleNotes()); hideTip(); };
    if (api.onNotesHidden) api.onNotesHidden(showNotes);
    const showLayout = on => {
        layoutEditing = !!on;
        if (layoutEditing && typeof setAsk === 'function') setAsk(false);
        setIcon(btn('layout'), on ? 'check' : 'move');
        btn('layout').classList.toggle('on', layoutEditing);
        document.body.classList.toggle('editing', layoutEditing);
        requestAnimationFrame(fit);
    };
    // thanh sắp xếp: độ mờ nền các bảng chữ (0–60%, lưu settings.hubEditBg) + về vị trí mặc định
    const eb = $('b-edit-bg');
    const paintEb = () => { $('b-edit-val').textContent = eb.value + '%'; };
    eb.oninput = () => { paintEb(); clearTimeout(eb._t); eb._t = setTimeout(() => api.saveSettings({ hubEditBg: Number(eb.value) / 100 }), 120); };
    // Chế độ LUYỆN của cột hub (irp.rs): bật / tắt tay (tự động bật ở Hero Demo)
    let irpTrain = false;
    const showIrp = v => {
        irpTrain = !!(v && v.train);
        const b = btn('irp');
        b.classList.toggle('on', irpTrain);
        b.setAttribute('aria-label', t(irpTrain ? 'hubbar.irp_on' : 'hubbar.irp'));
    };
    btn('irp').onclick = async () => { hideTip(); if (api.irpSet) showIrp(await api.irpSet({ mode: 'toggle' })); };
    if (api.onIrp) api.onIrp(showIrp);
    if (api.irpGet) api.irpGet().then(showIrp).catch(() => {});
    btn('reset').onclick = () => { hideTip(); api.resetHudPositions(); };
    // kéo cả khối khi đang sắp xếp (trừ thanh trượt / nút)
    let dragging = false;
    $('bar').addEventListener('mousedown', e => {
        if (!layoutEditing || e.button !== 0 || e.target.closest('button,input')) return;
        e.preventDefault(); dragging = true; api.panelDragStart('hubbar');
    });
    const endDrag = () => { if (dragging) { dragging = false; api.panelDragEnd(); } };
    window.addEventListener('mouseup', endDrag);
    window.addEventListener('blur', endDrag);
    api.onLayoutEdit(info => showLayout(!!(info && info.on)));
    btn('layout').onclick = async () => { showLayout(await api.editLayout(!layoutEditing)); hideTip(); };
    api.onLayoutState(showLayout);
    // ---------- Tập trung khắc chế 1 hero (phần AI tách riêng: ai-counter.js + core ai-counter) ----------
    // Nút chỉ hiện khi core ai-counter đang bật. Bấm → dải chọn hero GỌN (hero địch game đã cho thấy + ô gõ tên) bật xuống;
    // chọn xong dải đóng, nút đổi thành ảnh hero đang khắc. Lời khuyên KHÔNG hiện trong khung: core tự nhắc thành dòng tip
    // lúc chờ (đang chết / ở nhà / vừa mua đồ). Chỉ khi dải mở mới cho cửa sổ nhận phím (hub:focus); đóng → trả focus về Dota.
    const AQ = window.DotaAICounter;
    const askBox = $('b-ask');
    let askUi = null, askFocused = false, focusNow = null, focusSig = null;
    const askOpen = () => !!askBox && !askBox.hidden;
    function paintFocus(f) {
        focusNow = f || null;
        const sig = focusNow ? focusNow.key + '|' + (focusNow.img || '') : '';
        if (sig === focusSig) return; // không đổi → không vẽ lại nút
        focusSig = sig;
        const b = btn('ask');
        if (focusNow && focusNow.img) {
            b.removeAttribute('data-icon-done');
            const im = document.createElement('img');
            im.className = 'bar-face'; im.alt = '';
            im.onerror = () => { if (focusNow && b.contains(im)) setIcon(b, 'crosshair'); }; // chưa có ảnh hero → icon
            im.src = focusNow.img;
            b.replaceChildren(im);
        } else setIcon(b, focusNow ? 'crosshair' : 'message-circle-question');
        b.classList.toggle('has-focus', !!focusNow);
        b.setAttribute('aria-label', focusNow ? t('ask.focus_on', { name: focusNow.name }) : t('hubbar.ask'));
        requestAnimationFrame(fit);
    }
    function setAsk(on) {
        if (!askBox || !AQ) return;
        on = !!on && !layoutEditing;
        if (askOpen() === on && askFocused === on) return;
        // trợ lý: nút nhanh theo chế độ (Lên đồ / Khắc chế… / Thứ tự skill / Combo / Chọn 1 trong 3) + ô hỏi + khung trả lời gọn
        if (on && !askUi) askUi = AQ.mountAssist($('b-ask-box'), {
            mode: 'hud',
            onFocusPick: f => paintFocus(f),
            onBusy: v => btn('ask').classList.toggle('busy', !!v),
            onSize: () => requestAnimationFrame(fit),
            // khung trả lời tự ẩn (hết giờ / bấm ✕) khi cửa sổ không còn nhận phím → đóng hẳn khối
            onCardOpen: open => { if (!open && !askFocused) setAsk(false); },
        });
        askBox.hidden = !on;
        btn('ask').classList.toggle('on', on);
        hideTip();
        if (api.hubFocus && askFocused !== on) { askFocused = on; api.hubFocus('hubbar', on).catch(() => {}); }
        requestAnimationFrame(fit);
        if (on) setTimeout(() => askUi.open(), 0);
    }
    // bấm ra ngoài (Dota / cửa sổ lớn của app): trả phím về Dota NGAY; còn khung trả lời thì để nó tự ẩn theo giờ,
    // không còn thì đóng hẳn — khối góc không đè lâu lên cửa sổ khác
    window.addEventListener('blur', () => {
        if (!askOpen()) return;
        if (askUi && askUi.hasCard()) {
            askUi.collapse();
            if (api.hubFocus && askFocused) { askFocused = false; api.hubFocus('hubbar', false).catch(() => {}); }
            askUi.armHide();
            requestAnimationFrame(fit);
        } else setAsk(false);
    });
    btn('ask').onclick = () => setAsk(!askOpen());
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && askOpen()) { e.preventDefault(); setAsk(false); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && askOpen()) setAsk(false); if (!document.hidden) syncFocus(); });
    // hết trận / trận mới: core tự bỏ hero đang khắc → hỏi lại trạng thái (không đổi thì không vẽ lại)
    async function syncFocus() { if (AQ && askAvail) paintFocus(await AQ.focusState()); }
    let askAvail = null;
    async function checkAsk() {
        const on = !!(AQ && askBox && await AQ.isOn());
        if (on !== askAvail) {
            askAvail = on;
            btn('ask').hidden = !on;
            if (!on) { setAsk(false); paintFocus(null); }
            requestAnimationFrame(fit);
        }
        if (on) syncFocus();
    }
    checkAsk();
    setInterval(checkAsk, 30000); // core bật / tắt từ xa, tải xong core mới, hết trận

    btn('settings').onclick = () => { hideTip(); (api.hubOpenMain ? api.hubOpenMain('hudcfg', 'hud') : api.openScreen('hudcfg', 'hud')); };

    // tooltip: hiện sau 250ms, bật xuống dưới nút, mũi tên chỉ đúng nút; cửa sổ nới xuống cho đủ chỗ
    let timer = null;
    // tooltip = cửa sổ riêng "hubtip" bật XUỐNG dưới nút (hubtip.rs), khối góc không đổi kích thước
    let tipOn = false, tipFs = 11, hideT = null, tipBtn = null;
    function showTip(b) {
        let text = t(b.dataset.hint);
        if (b.dataset.act === 'layout' && layoutEditing) text = t('layout.done');
        if (b.dataset.act === 'notes' && notesHidden) text = t('hubbar.notes_hidden');
        if (b.dataset.act === 'irp' && irpTrain) text = t('hubbar.irp_on');
        if (b.dataset.act === 'ask' && focusNow) text = t('ask.focus_on', { name: focusNow.name });
        const r = b.getBoundingClientRect();
        tipOn = true; tipBtn = b;
        if (api.hubtipShow) api.hubtipShow({ hover: true, src: 'hubbar', side: 'below', x: Math.round(r.left + r.width / 2), y: Math.round(r.bottom),
            sx: Math.round(window.screenX + r.left + r.width / 2), sy: Math.round(window.screenY + r.bottom),
            title: '', lines: [text], keys: [], fs: tipFs, light: document.body.classList.contains('light-theme') });
    }
    function hideTip() { clearTimeout(timer); clearTimeout(hideT); if (tipOn) { tipOn = false; if (api.hubtipHide) api.hubtipHide(); } }
    // đang hiện: báo Rust mỗi 2s (Rust tự ẩn nếu im quá tipSafetySecs); rời cửa sổ / mất focus / bị ẩn → ẩn ngay
    // chỉ báo 'còn rê' khi chuột thật sự đang trên nút; không thì ẩn (15/12)
    setInterval(() => { if (!tipOn) return; if (tipBtn && tipBtn.matches(':hover')) { if (api.hubtipKeep) api.hubtipKeep('hubbar'); } else hideTip(); }, 1000);
    if (api.onHubtipHidden) api.onHubtipHidden(() => { clearTimeout(timer); clearTimeout(hideT); tipOn = false; });
    document.documentElement.addEventListener('mouseleave', () => hideTip());
    document.addEventListener('pointerleave', () => hideTip());
    document.addEventListener('mouseout', e => { if (!e.relatedTarget) hideTip(); });
    window.addEventListener('blur', () => hideTip());
    document.addEventListener('visibilitychange', () => { if (document.hidden) hideTip(); });
    document.querySelectorAll('#bar [data-hint]').forEach(b => {
        // đang hiện tooltip mà lướt sang nút kế: đổi nội dung ngay, không ẩn / hiện lại
        b.onmouseenter = () => { clearTimeout(timer); clearTimeout(hideT); if (tipOn) showTip(b); else timer = setTimeout(() => { if (b.matches(':hover')) showTip(b); }, 250); };
        b.onmouseleave = () => { clearTimeout(timer); clearTimeout(hideT); hideT = setTimeout(hideTip, 140); };
    });

    api.onGsiStatus(({ connected }) => { $('b-dot').className = 'bar-dot ' + (connected ? 'bg-ok' : 'bg-bad'); });
    api.onGsiState(s => { const c = ((s || {}).map || {}).clock_time; __setT($('b-clock'), c !== undefined ? fmtClock(c) : '--:--'); });
    const applyCfg = s => {
        const cfg = window.DotaHubIcons.cfgOf(s || {});
        document.body.classList.toggle('hub-fade', cfg.fade < 0.99);
        document.body.style.setProperty('--hub-fade', String(cfg.fade));
        tipFs = Number(cfg.fonts.tip) || 11;
        document.body.style.setProperty('--hub-tip-fs', tipFs + 'px');
    };
    if (api.onHubCfg) api.onHubCfg(applyCfg);
    window.addEventListener('i18n-changed', () => document.querySelectorAll('#bar [data-hint]').forEach(b => b.setAttribute('aria-label', t(b.dataset.hint))));
    (async () => {
        const s = await api.getSettings();
        document.body.classList.toggle('light-theme', s.theme === 'light');
        showNotes(!!(s.hudHidden || s.notesHidden));
        eb.value = Math.round(Math.min(0.6, Number(s.hubEditBg) || 0) * 100); paintEb();
        __setT($('b-edit-label'), t('hubbar.edit_bg'));
        applyCfg(s);
        requestAnimationFrame(fit);
    })();
})();
