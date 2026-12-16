// Cài đặt → Cập nhật: nút "Cập nhật tất cả ngay" + nút riêng từng luồng + thông báo từ config (notices).
//  1 bấm: cấu hình từ xa → gói dữ liệu (kiểm, tải, áp dụng ngay) → gói tải-khi-cần đã có → core JS (logic) → kiểm bản app → giao diện.
//  Luật tip, đặc điểm hero, guide-capture, từ điển + danh sách câu giọng nằm trong gói knowledge → áp dụng ngay.
//  Đang trong trận: dữ liệu tải xong được xếp chờ, hết trận tự áp dụng (sự kiện data:applied).
//  notices trong config/app.json: [{ id, level, text_vi, text_en }] → banner ở đây + chấm ở nút Cài đặt;
//  đóng / cập nhật xong thì lưu id vào settings.noticesSeen để không hiện lại.
(function () {
    'use strict';
    const api = window.dota;
    if (!api || !api.dataSyncCheck) return;
    const T = (k, v) => (window.t ? window.t(k, v) : k);
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const lang = () => (document.documentElement.lang || 'vi').startsWith('en') ? 'en' : 'vi';
    const fmtTime = iso => { try { return new Date(iso).toLocaleString(lang() === 'en' ? 'en-GB' : 'vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }); } catch { return iso || ''; } };

    let box = null, busy = false, lastRun = null;
    let seen = [];
    let notices = [];
    const STREAMS = ['config', 'data', 'lazy', 'cores', 'app', 'ui']; // ui cuối: áp dụng giao diện = tải lại cửa sổ
    let uiSt = null; // trạng thái gói giao diện (ui_pack.rs)
    const rows = {};
    const info = {}; // dòng trạng thái từng luồng: bản đang dùng · lần kiểm cuối · nguồn · chữ ký

    function host(u) { try { return new URL(u).host; } catch { return ''; } }
    function srcName(u) {
        const h = host(u);
        if (!h) return '';
        if (h.includes('jsdelivr')) return 'jsDelivr';
        if (h.includes('githubusercontent') || h.includes('github')) return 'GitHub';
        return h;
    }
    function sigText(verify, signed) { return !verify ? T('upd.sig_dev') : signed ? T('upd.sig_ok') : T('upd.sig_bad'); }
    async function loadInfo() {
        try {
            const r = await api.remoteConfig();
            const parts = [];
            parts.push(r.source === 'remote' ? T('upd.cfg_remote') : T('upd.cfg_default'));
            if (r.fetchedAt) parts.push(T('upd.checked', { t: fmtTime(r.fetchedAt) }));
            if (r.url) parts.push(srcName(r.url));
            if (r.source === 'remote') parts.push(sigText(r.verify, r.signed));
            info.config = parts.join(' · ');
        } catch { }
        try {
            const d = await api.dataSyncGet();
            const parts = [d.version ? T('upd.using', { v: d.version + (d.patch ? ' (' + d.patch + ')' : '') }) : T('upd.bundled')];
            if (d.checkedAt) parts.push(T('upd.checked', { t: fmtTime(d.checkedAt) }));
            parts.push('GitHub');
            if (d.version) parts.push(sigText(d.verify, d.signed));
            info.data = parts.join(' · ');
            const lz = d.lazy || [];
            info.lazy = lz.length ? T('upd.lazy_info', { have: lz.filter(x => x.state === 'have').length, all: lz.length }) : T('upd.lazy_none');
        } catch { }
        try {
            const c = api.coresStatus ? await api.coresStatus() : null;
            if (c && c.cores) {
                const list = Object.values(c.cores);
                const parts = [T('upd.core_info', { n: list.length, p: list.filter(x => x.origin === 'pack').length, b: list.filter(x => x.origin === 'bundled').length })];
                parts.push(c.signed ? T('upd.ui_sig') : T('upd.sig_dev'));
                info.cores = parts.join(' · ');
            }
        } catch { }
        try { const u = api.updateGet ? await api.updateGet() : null; info.app = u && u.version ? T('upd.using', { v: 'v' + u.version }) : ''; } catch { }
        try {
            uiSt = api.uiStatus ? await api.uiStatus() : null;
            if (uiSt) {
                const parts = [uiSt.mode === 'pack' && uiSt.active ? T('upd.using', { v: uiSt.active }) : uiSt.mode === 'dev' ? T('upd.ui_devdir') : T('upd.ui_embedded')];
                if (uiSt.last && uiSt.last.checkedAt) parts.push(T('upd.checked', { t: fmtTime(uiSt.last.checkedAt) }));
                parts.push(uiSt.verify ? T('upd.ui_sig') : T('upd.sig_dev'));
                if (uiSt.staged) parts.push(T('upd.ui_staged', { v: uiSt.staged }));
                info.ui = parts.join(' · ');
            }
        } catch { }
        paint();
    }

    function errText(e) {
        if (!e) return T('upd.err');
        if (typeof e === 'string') return e;
        if (e.key) return T(e.key);
        return e.text || T('upd.err');
    }

    // ---------- từng luồng ----------
    async function runConfig() {
        const r = await api.configRefresh();
        if (r.result === 'changed') return { ok: true, text: T('upd.cfg_changed') };
        if (r.result === 'same') return { ok: true, same: true, text: T('upd.same') };
        if (r.kind === 'not_configured') return { ok: true, same: true, text: T('upd.cfg_none') };
        if (r.kind === 'offline') return { ok: false, offline: true, text: T('upd.offline') };
        if (r.kind === 'unsigned') return { ok: false, text: T('upd.bad_sig') };
        return { ok: false, text: T('upd.err') + (r.error ? ' (' + r.error + ')' : '') };
    }

    async function runData() {
        let v = await api.dataSyncCheck();
        if (v.status === 'not_configured') return { ok: true, same: true, text: T('upd.data_none') };
        if (v.status === 'error') {
            const k = v.error && v.error.key;
            return { ok: false, offline: k === 'datasync.no_network', text: k === 'datasync.no_network' ? T('upd.offline') : errText(v.error) };
        }
        if (v.status === 'none') return { ok: true, same: true, text: T('upd.same') + (v.version ? ' · ' + v.version : '') };
        if (v.status === 'available') {
            const n = v.changed || 0;
            v = await api.dataSyncDownload();
            if (v.status !== 'ready') return { ok: false, text: errText(v.error) };
            const a = await api.dataSyncApply();
            if (a.pending) return { ok: true, text: T('upd.data_pending', { n }) };
            if (a.restart) return { ok: true, restart: true, text: T('upd.data_restart', { n }) };
            return { ok: true, text: T('upd.data_done', { n, v: a.applied || '' }) };
        }
        if (v.status === 'ready') {
            const a = await api.dataSyncApply();
            if (a.pending) return { ok: true, text: T('upd.data_pending', { n: '' }) };
            if (a.restart) return { ok: true, restart: true, text: T('upd.data_restart', { n: '' }) };
            return { ok: true, text: T('upd.data_done', { n: '', v: a.applied || '' }) };
        }
        return { ok: true, same: true, text: T('upd.same') };
    }

    async function runLazy() {
        const r = await api.dataLazyRefresh();
        if (r.errors && r.errors.length) return { ok: false, text: T('upd.lazy_err', { n: r.errors.length }) };
        if (r.updated) return { ok: true, text: T('upd.lazy_done', { n: r.updated }) };
        return { ok: true, same: true, text: T('upd.same') };
    }

    async function runApp() {
        if (!api.updateCheck) return { ok: true, same: true, text: '—' };
        const r = await api.updateCheck();
        if (r && r.status === 'dev') return { ok: true, same: true, text: T('upd.app_dev') };
        if (r && (r.status === 'available' || r.available)) return { ok: true, text: T('upd.app_new', { v: r.version || '' }) };
        return { ok: true, same: true, text: T('upd.same') };
    }

    async function runUi() {
        if (!api.uiCheck) return { ok: true, same: true, text: '—' };
        const r = (await api.uiCheck()) || {};   // core cũ / lỗi IPC trả rỗng: không văng lỗi đọc thuộc tính
        if (r.result === 'dev_build') return { ok: true, same: true, text: T('upd.ui_dev') };
        if (r.result === 'same') return { ok: true, same: true, text: T('upd.same') + (r.version ? ' · ' + r.version : '') };
        if (r.result === 'needs_app') return { ok: true, same: true, text: T('upd.ui_needs_app', { v: r.version || '' }) };
        if (r.result === 'bad') return { ok: true, same: true, text: T('upd.ui_bad', { v: r.version || '' }) };
        if (r.kind === 'not_configured') return { ok: true, same: true, text: T('upd.ui_none') };
        if (r.kind === 'offline') return { ok: false, offline: true, text: T('upd.offline') };
        if (r.result === 'staged') {
            const a = await api.uiApply();
            if (a && a.result === 'pending') return { ok: true, text: T('upd.ui_pending', { v: r.version }) };
            if (a && a.ok) return { ok: true, text: T('upd.ui_done', { v: r.version }) }; // cửa sổ tự tải lại ngay sau đó
            return { ok: false, text: T('upd.err') + (a && a.error ? ' (' + a.error + ')' : '') };
        }
        if (r.error && /^sig_/.test(r.error)) return { ok: false, text: T('upd.bad_sig') };
        return { ok: false, text: T('upd.err') + (r.error ? ' (' + r.error + ')' : '') };
    }

    // core JS (cores.rs): kiểm + tải + áp dụng luôn (trong trận: core thay nóng ngay, còn lại chờ hết trận)
    async function runCores() {
        if (!api.coresCheck) return { ok: true, same: true, text: '—' };
        const r = (await api.coresCheck()) || {};
        if (r.result === 'dev_build') return { ok: true, same: true, text: T('upd.core_dev') };
        if (r.result === 'error') {
            const e = String(r.error || '');
            if (e === 'http_404' || e === 'http_410') return { ok: true, same: true, text: T('upd.core_none') };
            if (e.startsWith('network')) return { ok: false, offline: true, text: T('upd.offline') };
            return { ok: false, text: T('upd.err') + (e ? ' (' + e + ')' : '') };
        }
        const st = Object.values(r.cores || {});
        const applied = ((r.apply && r.apply.applied) || []).length;
        const waiting = ((r.apply && r.apply.waiting) || []).length;
        if (st.some(x => x === 'sig_bad' || x === 'sig_missing')) return { ok: false, text: T('upd.bad_sig') };
        if (applied) return { ok: true, text: T('upd.core_done', { n: applied }) };
        if (waiting) return { ok: true, text: T('upd.core_pending', { n: waiting }) };
        if (st.some(x => typeof x === 'string' && x.startsWith('needs_app'))) return { ok: true, same: true, text: T('upd.core_needs_app') };
        const errs = st.filter(x => x !== 'same' && x !== 'staged');
        if (errs.length) return { ok: false, text: T('upd.err') + ' (' + errs[0] + ')' };
        return { ok: true, same: true, text: T('upd.same') };
    }

    const RUN = { config: runConfig, data: runData, lazy: runLazy, cores: runCores, app: runApp, ui: runUi };

    async function runOne(key) {
        const row = rows[key];
        if (row) { row.state = 'run'; row.text = T('upd.running'); paint(); }
        let res;
        try { res = await RUN[key](); } catch (e) { res = { ok: false, text: T('upd.err') + ' (' + (e && e.message || e) + ')' }; }
        rows[key] = { state: res.ok ? (res.same ? 'same' : 'done') : 'err', text: res.text, restart: !!res.restart, offline: !!res.offline, at: new Date().toISOString() };
        paint();
        loadInfo();
        if (key === 'cores' && window.DotaCorePlugins) window.DotaCorePlugins.refresh(); // core tính năng mới vừa nạp
        return res;
    }

    async function runAll() {
        if (busy) return;
        busy = true;
        STREAMS.forEach(k => { rows[k] = { state: 'wait', text: T('upd.waiting') }; });
        paint();
        const results = [];
        for (const k of STREAMS) {
            const r = await runOne(k);
            results.push(r);
            if (r.offline) { // mất mạng: dừng sớm, nói rõ
                STREAMS.filter(x => rows[x].state === 'wait').forEach(x => { rows[x] = { state: 'err', text: T('upd.offline') }; });
                break;
            }
        }
        busy = false;
        const changed = results.filter(r => r.ok && !r.same).length;
        const errs = results.filter(r => !r.ok).length;
        lastRun = { at: new Date().toISOString(), changed, errs, offline: results.some(r => r.offline), restart: results.some(r => r.restart) };
        if (!errs) dismissAll(); // cập nhật xong thì thôi nhắc
        paint();
    }

    // ---------- thông báo từ config/app.json ----------
    async function loadNotices() {
        try {
            const st = await api.remoteConfig();
            const list = (st && st.config && st.config.notices) || [];
            const s = await api.getSettings();
            seen = (s && s.noticesSeen) || [];
            notices = list.filter(n => n && n.id && !seen.includes(n.id));
        } catch { notices = []; }
        paintDot();
        paint();
    }
    async function dismiss(id) {
        if (!seen.includes(id)) seen = seen.concat([id]).slice(-100);
        notices = notices.filter(n => n.id !== id);
        try { await api.saveSettings({ noticesSeen: seen }); } catch { }
        paintDot();
        paint();
    }
    function dismissAll() { notices.slice().forEach(n => dismiss(n.id)); }
    function noticeText(n) { return (lang() === 'en' ? (n.text_en || n.text_vi) : (n.text_vi || n.text_en)) || n.text || ''; }
    function paintDot() {
        const b = document.getElementById('btn-settings');
        if (!b) return;
        b.classList.add('relative');
        let d = b.querySelector('.upd-dot');
        if (notices.length && !d) { d = mk('span', 'upd-dot'); d.setAttribute('aria-hidden', 'true'); b.appendChild(d); }
        if (!notices.length && d) d.remove();
        b.title = notices.length ? T('upd.dot_title') : T('nav.settings');
    }

    // ---------- giao diện ----------
    function mount() {
        if (box && document.body.contains(box)) return box;
        const anchor = document.getElementById('update-status');
        if (!anchor) return null;
        box = mk('div', 'upd-all flex flex-col gap-2');
        box.id = 'update-all';
        anchor.before(box);
        return box;
    }

    const ICON = { wait: '·', run: '…', same: '✓', done: '✓', err: '!' };
    function paint() {
        const b = mount();
        if (!b) return;
        b.textContent = '';
        if (uiSt && uiSt.notice && uiSt.notice.kind === 'rolled_back') {
            const bn = mk('div', 'upd-notice upd-warn');
            bn.appendChild(mk('span', 'flex-1', T('upd.ui_rolled', { v: uiSt.notice.version || '' })));
            const x = mk('button', 'btn-icon h-6 w-6', '×');
            x.title = T('upd.dismiss');
            x.onclick = async () => { try { await api.uiNoticeClear(); } catch { } uiSt.notice = null; paint(); };
            bn.appendChild(x);
            b.appendChild(bn);
        }
        notices.forEach(n => {
            const bn = mk('div', 'upd-notice upd-' + (n.level || 'info'));
            bn.appendChild(mk('span', 'flex-1', noticeText(n)));
            const x = mk('button', 'btn-icon h-6 w-6', '×');
            x.title = T('upd.dismiss');
            x.onclick = () => dismiss(n.id);
            bn.appendChild(x);
            b.appendChild(bn);
        });
        const big = mk('button', 'btn-primary upd-big');
        big.disabled = busy;
        big.textContent = busy ? T('upd.running_all') : T('upd.all');
        big.onclick = runAll;
        b.appendChild(big);
        const list = mk('div', 'upd-rows');
        STREAMS.forEach(k => {
            const r = rows[k];
            const row = mk('div', 'upd-row');
            row.appendChild(mk('span', 'upd-ic upd-' + (r ? r.state : 'idle'), r ? ICON[r.state] : '○'));
            row.appendChild(mk('span', 'upd-name', T('upd.s_' + k)));
            const mid = mk('span', 'upd-txt');
            mid.appendChild(mk('span', '', r ? r.text : ''));
            if (info[k]) mid.appendChild(mk('span', 'upd-info', info[k]));
            row.appendChild(mid);
            const one = mk('button', 'btn h-6 upd-one', T('upd.one'));
            one.disabled = busy;
            one.onclick = async () => { if (busy) return; busy = true; paint(); await runOne(k); busy = false; paint(); };
            row.appendChild(one);
            list.appendChild(row);
        });
        b.appendChild(list);
        if (uiSt && (uiSt.mode === 'pack' || uiSt.mode === 'dev') && api.uiReset) {
            const rb = mk('button', 'btn h-7 self-start', T('upd.ui_reset'));
            rb.title = T('upd.ui_reset_tip');
            rb.disabled = busy;
            rb.onclick = () => { rb.disabled = true; api.uiReset().catch(() => { }); };
            b.appendChild(rb);
        }
        if (lastRun) {
            let msg;
            if (lastRun.offline) msg = T('upd.res_offline');
            else if (lastRun.errs) msg = T('upd.res_err', { n: lastRun.errs });
            else if (lastRun.changed) msg = T('upd.res_changed', { n: lastRun.changed });
            else msg = T('upd.res_same');
            const p = mk('div', 'upd-result ' + (lastRun.errs || lastRun.offline ? 'text-warn' : 'text-good'), msg + ' · ' + fmtTime(lastRun.at));
            b.appendChild(p);
            if (lastRun.restart && api.dataSyncRestartApp) {
                const rb = mk('button', 'btn h-7 self-start', T('upd.restart'));
                rb.onclick = () => api.dataSyncRestartApp();
                b.appendChild(rb);
            } else if (lastRun.restart) {
                b.appendChild(mk('div', 'text-2xs text-dim', T('upd.restart_hint')));
            }
        }
        // số liệu ẩn danh "mở app" cho website
        const lab = mk('label', 'flex items-start gap-2 text-2xs text-dim');
        const cb = mk('input');
        cb.type = 'checkbox';
        cb.className = 'mt-0.5';
        cb.checked = appOpenOn;
        cb.onchange = () => { appOpenOn = cb.checked; api.saveSettings({ stats: { appOpen: cb.checked } }).catch(() => { }); };
        lab.append(cb, mk('span', '', T('upd.stats_optin')));
        b.appendChild(lab);
    }
    let appOpenOn = true;

    async function init() {
        try { const s = await api.getSettings(); appOpenOn = !(s && s.stats && s.stats.appOpen === false); } catch { }
        paint();
        loadNotices();
        loadInfo();
    }
    if (api.onConfigChanged) api.onConfigChanged(() => loadNotices());
    if (api.onConfigNotice) api.onConfigNotice(() => loadNotices());
    if (api.onDataApplied) api.onDataApplied(r => { rows.data = { state: 'done', text: r && r.restart ? T('upd.data_restart', { n: '' }) : T('upd.data_done', { n: '', v: (r && r.applied) || '' }) }; paint(); });
    document.addEventListener('DOMContentLoaded', init);
    if (document.readyState !== 'loading') init();
    window.DotaUpdateAll = { run: runAll, refresh: paint, notices: () => notices.slice() };
})();
