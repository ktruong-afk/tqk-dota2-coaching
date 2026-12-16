// Cài đặt → Dữ liệu: "Kết nối & nguồn dữ liệu" (app mở).
//  - Server cộng đồng đang dùng + nguồn (anh tự đặt / cấu hình GitHub / mặc định) + danh sách server dự phòng
//  - Chữ ký cấu hình + dữ liệu (đã ký / bản dev không kiểm / ký sai -> giữ bản cũ)
//  - Gói dữ liệu tải theo nhu cầu + gói cần bản app mới
// Chỉ hiện thông tin nhẹ, không popup, không báo đỏ khi chưa có cấu hình trên GitHub.
(function () {
    'use strict';
    const api = window.dota;
    if (!api || !api.serversStatus) return;
    const T = (k, v) => (window.t ? window.t(k, v) : k);
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

    let box = null;
    let last = { remote: null, servers: null, ds: null };

    function mount() {
        if (box && document.body.contains(box)) return box;
        const anchor = document.getElementById('remote-cfg-status');
        if (!anchor) return null;
        box = mk('div', 'net-panel border-t border-line pt-2 mt-1 flex flex-col gap-2');
        box.id = 'net-panel';
        anchor.after(box);
        return box;
    }

    function dot(state) {
        const d = mk('span', 'net-dot net-' + state);
        d.setAttribute('aria-hidden', 'true');
        return d;
    }

    function hostOf(u) {
        try { const x = new URL(u); return x.host + (x.pathname && x.pathname !== '/' ? x.pathname : ''); } catch { return u || ''; }
    }

    function render() {
        const b = mount();
        if (!b) return;
        // cùng trạng thái + cùng ngôn ngữ -> giữ nguyên khối (dữ liệu cập nhật mà không đổi gì thì không vẽ lại)
        const drawSig = JSON.stringify([window.i18nLang, last]);
        if (b.dataset.sig === drawSig) return;
        b.dataset.sig = drawSig;
        b.textContent = '';
        const head = mk('div', 'flex items-center gap-2');
        head.append(mk('div', 'text-xs font-semibold', T('net.title')));
        const btn = mk('button', 'btn h-7 ml-auto', T('net.check'));
        btn.type = 'button';
        btn.onclick = async () => {
            btn.disabled = true;
            try { last.servers = await api.serversCheck(); } catch (_) { }
            try { last.remote = await api.remoteConfig(); } catch (_) { }
            btn.disabled = false;
            render();
        };
        head.append(btn);
        b.append(head);

        // --- server ---
        const r = last.remote || {};
        const cm = r.community || {};
        const sv = last.servers || r.servers || { servers: [] };
        const srcKey = { user: 'net.src_user', remote: 'net.src_remote', default: 'net.src_default' }[cm.baseSource] || 'net.src_default';
        const cur = mk('div', 'text-2xs flex flex-wrap items-center gap-1.5');
        const activeRow = (sv.servers || []).find(s => s.active);
        const state = cm.baseSource === 'user' ? 'manual' : activeRow ? activeRow.state : 'unknown';
        cur.append(dot(state), mk('span', 'text-muted', T('net.server') + ':'), mk('b', 'net-host', hostOf(cm.base)),
            mk('span', 'chip chip-xs', T(srcKey)));
        if (sv.onBackup) cur.append(mk('span', 'chip chip-xs net-warn', T('net.on_backup')));
        if (cm.baseSource === 'user' && (sv.servers || []).length > 1) cur.append(mk('span', 'text-dim', T('net.user_no_auto')));
        b.append(cur);
        if ((sv.servers || []).length > 1) {
            const list = mk('ul', 'net-list text-2xs flex flex-col gap-0.5');
            for (const s of sv.servers) {
                const li = mk('li', 'flex items-center gap-1.5' + (s.active ? ' is-active' : ''));
                li.append(dot(s.state), mk('span', '', hostOf(s.base)));
                const meta = [T('net.prio', { n: s.priority })];
                if (s.region) meta.push(s.region);
                if (s.ms != null && s.state === 'ok') meta.push(s.ms + ' ms');
                meta.push(T('net.state_' + s.state));
                li.append(mk('span', 'text-dim', '· ' + meta.join(' · ')));
                list.append(li);
            }
            b.append(list);
            b.append(mk('p', 'text-2xs text-dim', T('net.auto_hint')));
        }

        // --- chữ ký ---
        const ds = last.ds || {};
        let sigKey, sigState;
        if (!r.verify) { sigKey = 'net.sig_dev'; sigState = 'unknown'; }
        else if (r.status === 'unsigned' || (ds.error && ds.error.key === 'datasync.bad_signature')) { sigKey = 'net.sig_bad'; sigState = 'fail'; }
        else if (r.signed || ds.signed) { sigKey = 'net.sig_ok'; sigState = 'ok'; }
        else { sigKey = 'net.sig_wait'; sigState = 'unknown'; }
        const sig = mk('div', 'text-2xs flex items-center gap-1.5');
        sig.append(dot(sigState), mk('span', 'text-muted', T('net.sig') + ':'), mk('span', '', T(sigKey)));
        b.append(sig);

        // --- gói dữ liệu ---
        const need = Array.isArray(ds.needsUpdate) ? ds.needsUpdate : [];
        if (need.length) {
            const p = mk('p', 'text-2xs net-warn');
            p.textContent = T('net.needs_app', { list: need.slice(0, 6).map(x => x.pack).join(', ') + (need.length > 6 ? '…' : '') });
            b.append(p);
        }
        const lazy = Array.isArray(ds.lazy) ? ds.lazy : [];
        if (lazy.length) {
            const have = lazy.filter(x => x.state === 'have').length;
            const loading = lazy.filter(x => x.state === 'loading');
            const line = mk('div', 'text-2xs flex flex-wrap items-center gap-1.5');
            line.append(mk('span', 'text-muted', T('net.lazy', { have, total: lazy.length })));
            for (const x of loading.slice(0, 4)) line.append(mk('span', 'chip chip-xs', T('net.loading', { pack: x.pack })));
            b.append(line);
        } else {
            b.append(mk('p', 'text-2xs text-dim', T('net.lazy_none')));
        }
    }

    async function refreshAll() {
        try { last.remote = await api.remoteConfig(); } catch (_) { }
        try { last.servers = await api.serversStatus(); } catch (_) { }
        try { last.ds = await api.dataSyncGet(); } catch (_) { }
        render();
    }

    if (api.onConfigChanged) api.onConfigChanged(v => { last.remote = v; render(); });
    if (api.onServerChanged) api.onServerChanged(v => { last.servers = v; refreshAll(); });
    if (api.onCommunityAuth) api.onCommunityAuth(() => refreshAll());
    if (api.onDataSync) api.onDataSync(v => { last.ds = v; render(); });
    if (api.onDataUpdated) api.onDataUpdated(() => refreshAll());
    window.addEventListener('i18n-changed', render);
    // Cài đặt là popup dựng lúc mở: khi khối "Dữ liệu" xuất hiện thì gắn + làm mới
    const mo = new MutationObserver(() => {
        const a = document.getElementById('remote-cfg-status');
        if (a && (!box || !document.body.contains(box))) refreshAll();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    refreshAll();
    window.DotaNetPanel = { refresh: refreshAll };
})();
