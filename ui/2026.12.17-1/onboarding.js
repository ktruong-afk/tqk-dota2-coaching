// Hướng dẫn lần đầu mở app (onboarding): popup 5 bước dùng khung #ux-modal (window.DotaUx).
// Hiện khi settings chưa có onboardDone; mở lại ở Cài đặt → Dữ liệu ("Xem lại hướng dẫn") hoặc window.DotaOnboard.open().
// Mỗi bước gọi API sẵn có; API lỗi / null thì hiện câu dễ hiểu, không chặn bước tiếp.
// Không tự mở popup đăng nhập: bước 5 chỉ mời, người dùng bấm mới mở.
(() => {
    const api = window.dota;
    if (!api) return;
    const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const ico = name => (window.icon ? window.icon(name) : '');
    const btn = (cls, label, icon, fn) => { const b = el('button', cls); b.type = 'button'; if (icon) b.innerHTML = ico(icon); b.append(document.createTextNode(label)); if (fn) b.onclick = fn; return b; };
    const safe = async (fn, fallback = null) => { try { const v = await fn(); return v === undefined ? fallback : v; } catch (e) { console.warn('[onboard]', e); return fallback; } };

    const STEPS = ['dota', 'voice', 'mode', 'look', 'acct'];
    const st = { i: 0, root: null, body: null, settings: {}, open: false };

    async function save(patch) {
        st.settings = (await safe(() => api.saveSettings(patch), null)) || { ...st.settings, ...patch };
        if (window.DotaReloadSettings) await safe(() => window.DotaReloadSettings());
        return st.settings;
    }
    const status = (ok, text) => { const r = el('div', 'ob-status ' + (ok === true ? 'is-ok' : ok === false ? 'is-bad' : 'is-warn')); r.append(el('span', 'ob-dot'), el('span', '', text)); return r; };
    const note = (text, kind) => el('p', 'ob-note' + (kind ? ' is-' + kind : ''), text);
    const chips = (list, cur, onPick) => {
        const row = el('div', 'ob-chips');
        list.forEach(([key, label]) => { const c = el('button', 'chip' + (cur === key ? ' on' : ''), label); c.type = 'button'; c.onclick = () => onPick(key); row.appendChild(c); });
        return row;
    };

    // ---------- Bước 1: Kết nối Dota 2 ----------
    async function stepDota(box) {
        box.append(el('h3', 'ob-h', t('ob.dota_title')), el('p', 'ob-p', t('ob.dota_desc')));
        const rows = el('div', 'ob-rows'); box.appendChild(rows);
        const msg = el('div', 'ob-msg');
        const draw = async () => {
            const g = await safe(() => api.gsiSetup('status'));
            const s = await safe(() => api.steamStatus());
            rows.replaceChildren();
            if (!g) rows.appendChild(status(null, t('ob.gsi_unknown')));
            else if (!g.dota && !g.installed) rows.appendChild(status(false, t('ob.gsi_no_dota')));
            else rows.appendChild(status(!!g.installed && g.upToDate !== false, g.installed ? (g.upToDate === false ? t('ob.gsi_old') : t('ob.gsi_ok')) : t('ob.gsi_missing')));
            if (!s) rows.appendChild(status(null, t('ob.steam_unknown')));
            else rows.appendChild(status(!!s.allSet, s.allSet ? t('ob.steam_ok') : t('ob.steam_missing')));
            const acts = el('div', 'ob-actions');
            acts.append(
                btn('btn', t('ob.gsi_install'), 'download', async e => {
                    e.currentTarget.disabled = true;
                    const r = await safe(() => api.gsiSetup('install'));
                    msg.replaceChildren(note(r && r.ok !== false ? t('ob.done') : t('ob.failed', { msg: (r && r.error) || '?' }), r && r.ok !== false ? 'ok' : 'bad'));
                    draw();
                }),
                btn('btn', t('ob.steam_apply'), 'settings', async e => {
                    e.currentTarget.disabled = true;
                    const r = await safe(() => api.steamApply());
                    if (r && r.error === 'steam_running') msg.replaceChildren(note(t('ob.steam_running'), 'warn'));
                    else msg.replaceChildren(note(r && r.ok ? t('ob.steam_applied') : t('ob.failed', { msg: (r && r.error) || '?' }), r && r.ok ? 'ok' : 'bad'));
                    draw();
                }),
            );
            rows.appendChild(acts);
        };
        await draw();
        const help = el('div', 'ob-help');
        help.append(el('div', 'ob-help-row', t('ob.flag_gsi')), el('div', 'ob-help-row', t('ob.flag_condebug')));
        box.append(msg, help);
    }

    // ---------- Bước 2: Giọng đọc (giọng thu sẵn — không cần tải gì) ----------
    async function stepVoice(box) {
        box.append(el('h3', 'ob-h', t('ob.voice_title')), el('p', 'ob-p', t('ob.voice_desc')));
        const rows = el('div', 'ob-rows'); box.appendChild(rows);
        const msg = el('div', 'ob-msg');
        box.append(msg);
        const draw = async () => {
            const cfg = (await safe(() => api.voiceGet())) || {};
            const pack = await safe(() => api.voicePackStatus());
            rows.replaceChildren();
            rows.appendChild(status(pack ? !!pack.configured : null, pack && pack.configured ? t('ob.voice_ready') : t('ob.voice_no_source')));
            const on = el('label', 'ob-check');
            const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!cfg.enabled;
            cb.onchange = async () => { await safe(() => api.voiceSave({ enabled: cb.checked, provider: 'pack' })); if (window.DotaVoice) safe(() => window.DotaVoice.reload()); };
            on.append(cb, el('span', '', t('ob.voice_enable')));
            const acts = el('div', 'ob-actions');
            acts.appendChild(btn('btn', t('ob.voice_try'), 'circle-help', async e => {
                const b = e.currentTarget; b.disabled = true;
                const r = await safe(() => api.voiceTest({ provider: 'pack', text: t('ob.voice_sample') }));
                if (r && r.ok && window.DotaVoice) { msg.replaceChildren(); await safe(() => window.DotaVoice.playB64(r.audio, r.mime)); }
                else msg.replaceChildren(note(t('ob.voice_not_yet'), 'warn'));
                b.disabled = false;
            }));
            rows.append(on, acts);
        };
        await draw();
    }

    // ---------- Bước 3: Chế độ & bậc rank ----------
    const BRACKETS = ['Herald', 'Guardian', 'Crusader', 'Archon', 'Legend', 'Ancient', 'Divine', 'Immortal'];
    async function stepMode(box) {
        box.append(el('h3', 'ob-h', t('ob.mode_title')), el('p', 'ob-p', t('ob.mode_desc')));
        const host = el('div', 'ob-rows'); box.appendChild(host);
        const lbl = k => el('div', 'ob-label', t(k));
        const draw = () => {
            const s = st.settings;
            host.replaceChildren(lbl('ob.mode_label'), chips([['turbo', 'Turbo'], ['rank', 'Rank'], ['demo', 'Demo']], s.mode, k => save({ mode: k }).then(draw)));
            if (s.mode === 'rank') {
                host.append(lbl('ob.bracket_label'), chips(BRACKETS.map((n, i) => [i + 1, n]), s.bracket, k => save({ bracket: k }).then(draw)));
                host.append(lbl('ob.role_label'), chips([['all', t('role.all')], ['Carry', 'Carry'], ['Mid', 'Mid'], ['Offlane', 'Offlane'], ['Support', 'Support']], s.role || 'all', k => save({ role: k }).then(draw)));
            }
            if (s.mode !== 'demo') host.append(lbl('ob.level_label'), chips([['beginner', t('level.beginner')], ['intermediate', t('level.intermediate')], ['advanced', t('level.advanced')]], s.tipLevel || 'beginner', k => save({ tipLevel: k }).then(draw)));
        };
        draw();
    }

    // ---------- Bước 4: Giao diện ----------
    const ACCENT_HEX = { neon: '#22d3ee', sapphire: '#3b82f6', arcane: '#a855f7', dire: '#ef4444', ember: '#f97316', radiant: '#22c55e', aegis: '#eab308' };
    async function stepLook(box) {
        box.append(el('h3', 'ob-h', t('ob.look_title')), el('p', 'ob-p', t('ob.look_desc')));
        const host = el('div', 'ob-rows'); box.appendChild(host);
        const draw = () => {
            const cur = document.documentElement.dataset.accent || 'neon';
            const dots = el('div', 'theme-dots ob-dots');
            Object.entries(ACCENT_HEX).forEach(([k, hex]) => {
                const d = el('button', 'theme-dot' + (k === cur ? ' on' : '')); d.type = 'button';
                d.style.setProperty('--dot', hex); d.title = t('theme.c_' + k); d.setAttribute('aria-label', t('theme.c_' + k)); d.setAttribute('aria-pressed', String(k === cur));
                d.onclick = async () => { if (window.dotaSetAccent) window.dotaSetAccent(k); await save({ accent: k }); draw(); };
                dots.appendChild(d);
            });
            const light = st.settings.theme === 'light';
            const bgOn = !Object.values(st.settings.bg || {}).some(a => a && a.src === 'none');
            host.replaceChildren(
                el('div', 'ob-label', t('ob.accent_label')), dots,
                el('div', 'ob-label', t('ob.theme_label')),
                chips([['dark', t('ob.theme_dark')], ['light', t('ob.theme_light')]], light ? 'light' : 'dark', async k => { await save({ theme: k }); document.body.classList.toggle('light-theme', k === 'light'); draw(); }),
                el('div', 'ob-label', t('ob.bg_label')),
                chips([['on', t('ob.bg_on')], ['off', t('ob.bg_off')]], bgOn ? 'on' : 'off', async k => {
                    const bg = { ...(st.settings.bg || {}) };
                    ['left', 'right', 'popup'].forEach(a => {
                        const old = bg[a] || {};
                        bg[a] = { ...old, src: k === 'on' ? (old.src && old.src !== 'none' ? old.src : 'default') : 'none' };
                    });
                    await save({ bg });
                    if (window.DotaBg) await safe(() => window.DotaBg.reload());
                    draw();
                }),
                note(t('ob.look_more')),
            );
        };
        draw();
    }

    // ---------- Bước 5: Tài khoản (chỉ mời, không tự mở popup) ----------
    async function stepAcct(box) {
        box.append(el('h3', 'ob-h', t('ob.acct_title')), el('p', 'ob-p', t('ob.acct_desc')));
        const c = await safe(() => api.communityConfig());
        if (c && c.loggedIn) {
            const u = c.user || {};
            box.appendChild(status(true, t('ob.acct_in', { name: u.name || u.email || '' })));
            return;
        }
        const acts = el('div', 'ob-actions');
        acts.append(
            // người mới hay bấm nhầm Đăng nhập: "Để sau" là nút chính, Đăng nhập là nút phụ (13/12)
            btn('btn-primary', t('ob.acct_later'), null, async () => { await save({ acctLater: true }); finish(); }),
            btn('btn', t('ob.acct_login'), 'user', () => finish(() => window.DotaOpenAccount && window.DotaOpenAccount())),
        );
        box.append(acts, note(t('ob.acct_hint')));
    }

    const RENDER = { dota: stepDota, voice: stepVoice, mode: stepMode, look: stepLook, acct: stepAcct };

    async function show(i) {
        st.i = Math.max(0, Math.min(STEPS.length - 1, i));
        st.root.querySelectorAll('.ob-step').forEach((s, k) => { s.classList.toggle('on', k === st.i); s.classList.toggle('done', k < st.i); });
        st.root.querySelector('.ob-count').textContent = t('ob.step_of', { n: st.i + 1, total: STEPS.length });
        st.root.querySelector('[data-ob="back"]').disabled = st.i === 0;
        st.root.querySelector('[data-ob="next"]').textContent = st.i === STEPS.length - 1 ? t('ob.finish') : t('ob.next');
        const box = el('div', 'ob-page');
        st.body.replaceChildren(box);
        if (!REDUCED && box.animate) box.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
        await RENDER[STEPS[st.i]](box);
        const scroller = document.getElementById('ux-modal-body');
        if (scroller) scroller.scrollTop = 0;
    }

    function build() {
        const root = el('div', 'ob');
        const head = el('div', 'ob-top');
        const prog = el('div', 'ob-steps');
        STEPS.forEach(k => { const s = el('div', 'ob-step'); s.append(el('span', 'ob-step-bar'), el('span', 'ob-step-label', t('ob.tab_' + k))); prog.appendChild(s); });
        head.append(prog, el('div', 'ob-count'));
        const body = el('div', 'ob-body');
        const foot = el('div', 'ob-foot');
        const skip = btn('ob-skip', t('ob.skip'), null, () => finish());
        const back = btn('btn', t('ob.back'), 'arrow-left', () => show(st.i - 1)); back.dataset.ob = 'back';
        const next = btn('btn-primary', t('ob.next'), null, () => (st.i >= STEPS.length - 1 ? finish() : show(st.i + 1))); next.dataset.ob = 'next';
        const right = el('div', 'ob-foot-right'); right.append(back, next);
        foot.append(skip, right);
        root.append(head, body, foot);
        st.root = root; st.body = body;
        return root;
    }

    async function finish(after) {
        if (!st.open) return;
        st.open = false;
        await save({ onboardDone: true });
        if (window.DotaUx && window.DotaUx.kind() === 'onboard') window.DotaUx.close(true);
        if (st.root && st.root.parentNode) st.root.remove();
        if (typeof after === 'function') setTimeout(after, 60);
    }

    async function open(step = 0) {
        if (!window.DotaUx) return;
        st.settings = (await safe(() => api.getSettings(), {})) || {};
        const node = build();
        document.body.appendChild(node); // DotaUx.open chuyển node vào khung popup, khi đóng trả về đây rồi bỏ
        st.open = true;
        window.DotaUx.open('onboard', t('ob.title'), node, {
            onClose: () => { if (st.open) { st.open = false; save({ onboardDone: true }); } if (node.parentNode) node.remove(); },
        });
        await show(step);
    }

    // Cài đặt → Dữ liệu: khối "Xem lại hướng dẫn" (chèn khi nhóm "data" đã được dựng)
    function addReplay() {
        const g = document.querySelector('#screen-hudcfg .set-group[data-group="data"]');
        if (!g || g.querySelector('#ob-replay')) return;
        const p = el('div', 'panel p-4 flex items-center gap-3'); p.id = 'ob-replay';
        const txt = el('div', 'flex-1 min-w-0');
        txt.append(el('div', 'section-title mb-1', t('ob.replay_title')), el('p', 'text-2xs text-dim', t('ob.replay_desc')));
        p.append(txt, btn('btn', t('ob.replay_btn'), 'rotate-ccw', () => { if (window.DotaUx) window.DotaUx.close(true); setTimeout(() => open(0), 220); }));
        g.prepend(p);
    }
    const sec = document.getElementById('screen-hudcfg');
    if (sec) new MutationObserver(addReplay).observe(sec, { childList: true });
    window.addEventListener('i18n-changed', () => {
        if (st.open && st.root) {
            st.root.querySelectorAll('.ob-step-label').forEach((s, k) => { s.textContent = t('ob.tab_' + STEPS[k]); });
            st.root.querySelector('.ob-skip').textContent = t('ob.skip');
            const back = st.root.querySelector('[data-ob="back"]'); const ic = back.querySelector('svg'); back.textContent = t('ob.back'); if (ic) back.prepend(ic);
            if (window.DotaUx) window.DotaUx.title(t('ob.title'));
            show(st.i);
        }
        const r = document.getElementById('ob-replay'); if (r) { r.remove(); addReplay(); }
    });

    window.DotaOnboard = { open, finish };

    // Lần đầu: chờ renderer dựng xong (DotaUx) rồi mở nếu chưa onboardDone
    (async () => {
        for (let i = 0; i < 80 && !window.DotaUx; i++) await new Promise(r => setTimeout(r, 100));
        await new Promise(r => setTimeout(r, 300));
        const s = await safe(() => api.getSettings(), null);
        if (s && !s.onboardDone && window.DotaUx && !window.DotaUx.kind()) open(0);
    })();
})();
