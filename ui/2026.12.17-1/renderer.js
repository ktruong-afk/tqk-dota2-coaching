// Giao diện: điều hướng S0–S4, vẽ dữ liệu, nghe GSI. Chỉ dùng window.dota (preload), không có Node.
(() => {
    const api = window.dota;
    const $ = id => document.getElementById(id);
    // số theo ngôn ngữ đang dùng (1.234 kiểu Việt / 1,234 kiểu Anh)
    const num = n => Number(n || 0).toLocaleString(window.i18nLang === 'vi' ? 'vi-VN' : 'en-US');
    const { el, fmtClock, fileUrl, imgOrText, laneFromPos, LANE_LABEL, laneKind, keyChips } = window.DotaShared;

    const BRACKETS = ['Herald', 'Guardian', 'Crusader', 'Archon', 'Legend', 'Ancient', 'Divine', 'Immortal'];
    // nhãn dịch lúc dùng (đổi ngôn ngữ tại chỗ không cần tải lại trang)
    const ROLES = () => [['all', t('role.all')], ['Carry', 'Carry'], ['Mid', 'Mid'], ['Offlane', 'Offlane'], ['Support', 'Support']];
    // Viết tắt quen dùng trong cộng đồng; ngoài ra tự nhận chữ cái đầu mỗi từ (Crystal Maiden → cm)
    const ALIASES = {
        am: 'antimage', wr: 'windrunner', cm: 'crystal_maiden', pa: 'phantom_assassin', ta: 'templar_assassin', sf: 'nevermore',
        od: 'obsidian_destroyer', es: 'earthshaker', wd: 'witch_doctor', ck: 'chaos_knight', dk: 'dragon_knight', ls: 'life_stealer',
        ns: 'night_stalker', qop: 'queenofpain', sk: 'sand_king', ss: 'shadow_shaman', ts: 'tinker', tb: 'terrorblade', ww: 'winter_wyvern',
        aa: 'ancient_apparition', bh: 'bounty_hunter', bs: 'bloodseeker', bm: 'beastmaster', bb: 'bristleback', dp: 'death_prophet',
        ld: 'lone_druid', lc: 'legion_commander', nyx: 'nyx_assassin', ogre: 'ogre_magi', pl: 'phantom_lancer', sb: 'spirit_breaker',
        sd: 'shadow_demon', sven: 'sven', tide: 'tidehunter', void: 'faceless_void', wk: 'skeleton_king',
        ember: 'ember_spirit', storm: 'storm_spirit', earth: 'earth_spirit', void_spirit: 'void_spirit', mk: 'monkey_king', ds: 'dark_seer',
        dw: 'dark_willow', ench: 'enchantress', gyro: 'gyrocopter', jugg: 'juggernaut', kotl: 'keeper_of_the_light', lina: 'lina',
        naga: 'naga_siren', np: 'furion', pango: 'pangolier', pudge: 'pudge', sniper: 'sniper', spec: 'spectre',
        troll: 'troll_warlord', ursa: 'ursa', veno: 'venomancer', viper: 'viper', wl: 'warlock', zeus: 'zuus',
    };
    const TIMERS = [ // patch 7.3x — Valve đổi thì sửa ở đây
        { label: 'Bounty rune', first: 0, every: 180 },
        { label: 'Power rune', first: 360, every: 120 },
        { label: 'Wisdom rune', first: 420, every: 420 },
        { label: 'Lotus', first: 180, every: 180 },
    ];
    const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8];

    const state = {
        core: null, heroes: [], byId: {}, byKey: {}, items: {}, imgBase: '',
        settings: {}, screen: 'mode', hot: [],
        draft: { allies: [null, null, null, null, null], enemies: [null, null, null, null, null], active: { side: 'enemies', idx: 0 }, mySlot: 0, pos: { allies: [1, 2, 3, 4, 5], enemies: [1, 2, 3, 4, 5] } },
        sugMode: 'meta', heroId: null, myHeroId: null, build: null,
        gsi: { connected: false, last: null, invSig: '' },
    };

    // ---------- tiện ích ----------
    const pct = v => Number.isFinite(+v) && v !== null && v !== '' ? (v * 100).toFixed(1) + '%' : '—';   // thiếu số liệu: hiện '—' thay vì 'NaN%'
    // Ảnh: dùng hàm chung (shared.js imgSrc) — không tự ghép đường dẫn
    const heroImg = h => window.DotaShared.imgSrc('hero', h && h.img, state.imgBase);
    const itemImg = it => window.DotaShared.imgSrc('item', it && (it.img || it.key), state.imgBase);
    // Rê chuột vào item → tên, giá, chỉ số, mô tả (OpenDota constants, tự cập nhật theo patch)
    const tipItem = (node, info, fallback) => { node.dataset.tip = (info && state.itemTips && state.itemTips[info.id]) || (info ? info.name : fallback || ''); return node; };
    // khoá đồ có thể là "item_blink" / "blink" / "recipe_…" tuỳ nguồn (crawl, OpenDota, guide) -> chuẩn hoá trước khi tìm
    const itemByKey = key => { const k = window.DotaShared.imgName('item', key); return Object.values(state.items || {}).find(i => i.key === k || i.key === key); };
    const prettyAbility = (name, heroKey) => {
        let n = name || '';
        if (heroKey && n.startsWith(heroKey + '_')) n = n.slice(heroKey.length + 1);
        return n.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    };


    function matchHero(q) {
        q = q.trim().toLowerCase();
        if (!q) return state.heroes;
        const alias = ALIASES[q];
        return state.heroes.filter(h => {
            const initials = h.name.split(/[\s-]+/).map(w => w[0]).join('').toLowerCase();
            return h.name.toLowerCase().includes(q) || h.key.includes(q.replace(/\s+/g, '_')) || initials === q || h.key === alias;
        }).sort((a, b) => (b.key === alias) - (a.key === alias));
    }

    // ---------- điều hướng ----------
    // Các màn phụ mở từ header hiện bằng POPUP (khung giữa màn hình), không thay nội dung panel trái.
    const POPUP_SCREENS = { community: 'cm.title', patch: 'nav.patch', contact: 'contact.title', hudcfg: 'nav.settings' };
    function go(screen) {
        if (POPUP_SCREENS[screen]) { openScreenModal(screen); return; }
        // màn không tồn tại (gọi nhầm / màn cũ đã bỏ): về màn chọn mode, không để panel trái trống
        if (!document.getElementById('screen-' + screen) && !['hero', 'live'].includes(screen)) screen = 'mode';
        if (window.DotaUx && window.DotaUx.kind()) window.DotaUx.close(true); // sang màn chính thì đóng popup
        state.screen = screen;
        // Nut "Chon cho dich" chi dung o man Draft: vao Draft thi tu bat,
        // man khac thi an va tat (bam hero = xem thong tin).
        const pickBtnGo = $('btn-pick-enemy');
        const inDraft = screen === 'draft';
        state.pickEnemy = inDraft;
        if (pickBtnGo) {
            pickBtnGo.classList.toggle('hidden', !inDraft);
            pickBtnGo.classList.toggle('on', inDraft);
        }
        const dHint = $('rp-draft-hint');
        if (dHint) dHint.classList.toggle('hidden', !(inDraft && state.pickEnemy));
        { const hl = $('hero-list'); if (hl) hl.classList.toggle('pick-mode', !!(inDraft && state.pickEnemy)); }
        const modeNote = $('draft-mode-note');
        if (modeNote) modeNote.classList.toggle('hidden', !inDraft || state.pickEnemy);
        // Màn khác không dùng khung phải để xem hero: đóng khối mở rộng, trả lại danh sách hero
        if (!['draft', 'hero', 'live'].includes(screen)) closeExpands();
        // Doi man thi dong popup hero va tra khung phai ve luoi
        if (window.DotaHeroModal) window.DotaHeroModal.close();
        if (window.DotaHeroView) window.DotaHeroView('list');
        const rpane = document.getElementById('rpane-hero');
        if (rpane && screen !== 'live') rpane.scrollTop = 0;
        const sc = document.getElementById('screen-' + screen);
        if (sc) sc.scrollTop = 0;
        document.querySelectorAll('.screen:not(.in-modal)').forEach(s => s.classList.toggle('on', s.id === 'screen-' + screen));
        if (screen !== 'event') syncEventFilter();   // rời Event: trả lưới phải về đủ hero (chỉ đổi class / order)
        // 3 tab trai: Turbo / Ranked / Event. Chỉ hiện ở các màn của một trận.
        const HUB = ['mode', 'hot', 'draft', 'live', 'history', 'combo', 'event'];
        const tabs = $('hub-tabs');
        if (tabs) {
            tabs.classList.toggle('hidden', !HUB.includes(screen));
            tabs.classList.add('flex');
            document.querySelectorAll('[data-hub]').forEach(b => b.classList.toggle('on', b.dataset.hub === state.hub));
        }
        const phase = $('hub-phase');
        if (phase) window.DotaShared.setText(phase, ({ mode: 'Chọn mode', hot: 'Chọn hero', draft: 'Draft', live: 'Vào trận', history: 'Sau trận', event: 'Event' })[screen] || '');
        if (screen === 'hot') renderHot();
        if (screen === 'draft') { renderDraft(); refreshSuggestions(); }
        if (screen === 'hero') renderHero();
        if (screen === 'patch') window.DotaPatch && window.DotaPatch.render($('patch-host'));
        if (screen === 'live') { renderLive(); renderHero(); }
        if (screen === 'hudcfg') renderHudConfig();
        if (screen === 'training') window.DotaTraining.render($('training-host'), state.heroId || state.myHeroId);
        if (screen === 'combo') window.DotaExtra.renderCombos(state.heroId || state.myHeroId);
        if (screen === 'history') window.DotaExtra.renderHistory();
        if (screen === 'contact') renderContact();
        if (screen === 'detecttest') renderDetectTest();
        if (screen === 'event') renderEvent();
        if (screen === 'community') renderCommunity();
        playEnter();
    }
    window.DotaGo = go;

    // ---------- popup dùng chung (ux.css) ----------
    // Chuyển NGUYÊN node vào khung popup khi mở, trả về chỗ cũ khi đóng → JS vẽ của từng màn vẫn chạy theo id.
    const DotaUx = (() => {
        const root = $('ux-modal'), body = $('ux-modal-body'), card = root.querySelector('.ux-card');
        const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let cur = null; // { kind, node, mark, onClose, focus }
        const behind = () => [document.querySelector('header'), $('gsi-banner'), document.querySelector('main')].filter(Boolean);
        function put(node) {
            const mark = document.createComment('ux-home');
            node.parentNode.insertBefore(mark, node);
            body.appendChild(node);
            return mark;
        }
        function restore(c) {
            if (c.mark && c.mark.parentNode) { c.mark.parentNode.insertBefore(c.node, c.mark); c.mark.remove(); }
            if (c.onClose) c.onClose();
        }
        function open(kind, title, node, opts = {}) {
            if (cur) close(true);
            cur = { kind, node, mark: put(node), onClose: opts.onClose, focus: document.activeElement };
            $('ux-modal-title').textContent = title || '';
            root.dataset.kind = kind;
            root.hidden = false;
            behind().forEach(e => { e.inert = true; });
            if (REDUCED) root.classList.add('is-open');
            else requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('is-open')));
            body.scrollTop = 0;
            card.focus({ preventScroll: true });
        }
        function close(instant) {
            if (!cur) return;
            const c = cur; cur = null;
            root.classList.remove('is-open');
            behind().forEach(e => { e.inert = false; });
            const done = () => {
                if (cur) { restore(c); return; } // đã mở popup khác trong lúc đang đóng
                root.hidden = true;
                restore(c);
                if (c.focus && c.focus.focus && document.contains(c.focus)) c.focus.focus({ preventScroll: true });
            };
            if (instant || REDUCED) done(); else setTimeout(done, 200);
        }
        root.addEventListener('click', e => { if (e.target.closest('[data-ux-close]')) close(); });
        // Esc đóng popup (chặn trước các phím Esc khác, vd đóng chi tiết hero bên dưới); Tab không lọt ra ngoài popup
        document.addEventListener('keydown', e => {
            if (!cur) return;
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
            if (e.key === 'Tab') {
                const f = [...card.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
                if (!f.length) return;
                const first = f[0], last = f[f.length - 1];
                if (e.shiftKey && (document.activeElement === first || document.activeElement === card)) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
        }, true);
        return { open, close, kind: () => (cur ? cur.kind : null), title: tt => { $('ux-modal-title').textContent = tt || ''; } };
    })();
    window.DotaUx = DotaUx;

    function openScreenModal(screen, tab) {
        const sec = $('screen-' + screen);
        if (!sec) return;
        if (DotaUx.kind() === screen) { if (screen === 'hudcfg' && tab) setSettingsTab(tab); return; }
        sec.classList.add('on', 'in-modal');
        state.popup = screen;
        DotaUx.open(screen, t(POPUP_SCREENS[screen]), sec, {
            onClose: () => { sec.classList.remove('on', 'in-modal'); if (state.popup === screen) state.popup = null; },
        });
        sec.scrollTop = 0;
        // tiêu đề trùng với tiêu đề khung popup thì ẩn (vd "Cộng đồng")
        const h2 = sec.querySelector('h2');
        if (h2 && h2.textContent.trim().toLowerCase() === t(POPUP_SCREENS[screen]).trim().toLowerCase()) h2.classList.add('ux-dup');
        if (screen === 'patch') window.DotaPatch && window.DotaPatch.render($('patch-host'));
        if (screen === 'hudcfg') { initSettingsTabs(); setSettingsTab(tab || state.setTab || 'hud'); renderHudConfig(); }
        if (screen === 'contact') renderContact();
        if (screen === 'community') renderCommunity();
    }
    window.DotaOpenPopup = openScreenModal;

    // ---------- Cài đặt: chia nhóm bằng tab (chỉ sắp xếp lại các khối đã có) ----------
    const SET_TABS = [
        ['hud', 'set.tab_hud'], ['voice', 'set.tab_voice'], ['ai', 'set.tab_ai'],
        ['game', 'set.tab_game'], ['look', 'set.tab_look'], ['data', 'set.tab_data'],
    ];
    // Chế độ nhẹ máy (Cài đặt → Giao diện): Tự động / Đầy đủ / Nhẹ máy. shim.js áp class perf-lite cho mọi cửa sổ.
    function buildPerfPanel() {
        const box = el('div', 'panel p-4 flex flex-col gap-2');
        box.id = 'perf-panel';
        const title = el('div', 'section-title'); title.dataset.i18n = 'perf.title'; title.textContent = t('perf.title');
        const hint = el('p', 'text-2xs text-dim'); hint.dataset.i18n = 'perf.hint'; hint.textContent = t('perf.hint');
        const row = el('div', 'flex flex-wrap items-center gap-2');
        const desc = el('p', 'text-2xs text-muted');
        const now = el('p', 'text-2xs text-dim');
        const OPTS = ['auto', 'full', 'lite'];
        const btns = OPTS.map(k => {
            const b = el('button', 'chip'); b.type = 'button'; b.dataset.perf = k;
            b.dataset.i18n = 'perf.opt_' + k; b.textContent = t('perf.opt_' + k);
            b.onclick = async () => { state.settings.perf = k; paint(); await saveSettings({ perf: k }); setTimeout(paint, 120); };
            return b;
        });
        row.append(...btns);
        function paint() {
            const cur = (state.settings && state.settings.perf) || 'auto';
            btns.forEach(b => { const on = b.dataset.perf === cur; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
            desc.textContent = t('perf.desc_' + cur);
            const st = window.dotaPerf ? window.dotaPerf.state() : null;
            if (!st) { now.textContent = ''; return; }
            const why = st.mode === 'auto'
                ? (st.inMatch ? t('perf.why_match') : (st.probe && st.probe.fps < 45 ? t('perf.why_slow', { fps: st.probe.fps }) : (st.probe ? t('perf.why_ok', { fps: st.probe.fps }) : '')))
                : '';
            now.textContent = t(st.lite ? 'perf.now_lite' : 'perf.now_full') + (why ? ' · ' + why : '');
        }
        box.append(title, hint, row, desc, now);
        paint();
        if (api.onPerfMode) api.onPerfMode(() => setTimeout(paint, 50));
        window.addEventListener('i18n-changed', paint);
        return box;
    }
    let setTabsReady = false;
    function initSettingsTabs() {
        if (setTabsReady) return;
        const sec = $('screen-hudcfg');
        if (!sec) return;
        setTabsReady = true;
        const panelOf = id => { const n = $(id); return n ? (n.classList.contains('panel') ? n : n.closest('.panel')) : null; };
        const intro = sec.firstElementChild; // tiêu đề + giới thiệu HUD
        const h2 = intro && intro.querySelector('h2');
        if (h2) h2.classList.add('hidden'); // tiêu đề đã có trên khung popup
        // Khối "Giao diện": 7 màu (khối có sẵn) + sáng/tối + cỡ chữ (gọi đúng nút trên header)
        const look = el('div', 'panel p-4 flex flex-col gap-3');
        look.appendChild(el('div', 'section-title', t('set.look_title')));
        const row = el('div', 'flex flex-wrap items-center gap-2');
        const mk = (key, icon, target) => {
            const b = el('button', 'btn');
            b.type = 'button';
            b.dataset.setKey = key;
            b.innerHTML = window.icon(icon);
            b.append(document.createTextNode(t(key)));
            b.onclick = () => { const h = $(target); if (h) h.click(); };
            return b;
        };
        row.append(mk('set.look_theme', 'moon', 'btn-theme'), mk('set.look_font_down', 'a-arrow-down', 'btn-font-down'), mk('set.look_font_up', 'a-arrow-up', 'btn-font-up'));
        look.appendChild(row);
        const accentPanel = $('accent-panel');
        if (accentPanel) accentPanel.classList.remove('hidden');
        const plan = {
            hud: [intro, window.DotaHubSettings ? window.DotaHubSettings.panel() : null, panelOf('hud-routes'), panelOf('hud-opacity'), panelOf('hud-edit')],
            voice: [panelOf('voice-enabled')],
            ai: [$('ai-panel')],
            game: [panelOf('gsi-setup-status'), $('dcfg-panel')],
            look: [accentPanel, look, buildPerfPanel(), window.DotaBg ? window.DotaBg.panel() : null],
            data: [panelOf('update-status'), $('uprof-panel'), panelOf('profile-export')],
        };
        const bar = el('div', 'set-tabs');
        bar.setAttribute('role', 'tablist');
        const groups = {};
        SET_TABS.forEach(([key, label]) => {
            const b = el('button', 'set-tab', t(label));
            b.type = 'button';
            b.dataset.setTab = key;
            b.setAttribute('role', 'tab');
            b.onclick = () => setSettingsTab(key);
            bar.appendChild(b);
            groups[key] = el('div', 'set-group flex flex-col gap-4');
            groups[key].dataset.group = key;
        });
        const used = new Set();
        Object.entries(plan).forEach(([key, nodes]) => nodes.forEach(n => { if (n && !used.has(n)) { used.add(n); groups[key].appendChild(n); } }));
        // khối nào chưa xếp nhóm thì đưa vào "Dữ liệu" — không bỏ chức năng nào
        [...sec.querySelectorAll('.panel')].forEach(p => { if (![...used].some(u => u === p || (u && u.contains && u.contains(p)))) { used.add(p); groups.data.appendChild(p); } });
        sec.prepend(bar);
        let after = bar;
        SET_TABS.forEach(([key]) => { after.after(groups[key]); after = groups[key]; });
        // bỏ các khung lưới cũ đã rỗng
        [...sec.children].forEach(c => { if (!c.classList.contains('set-group') && c !== bar && !c.children.length && !c.textContent.trim()) c.remove(); });
        [...sec.querySelectorAll(':scope > .grid')].forEach(g => { if (!g.querySelector('.panel')) g.remove(); });
        window.addEventListener('i18n-changed', () => {
            bar.querySelectorAll('[data-set-tab]').forEach(b => { const it = SET_TABS.find(x => x[0] === b.dataset.setTab); if (it) b.textContent = t(it[1]); });
            look.querySelector('.section-title').textContent = t('set.look_title');
            look.querySelectorAll('[data-set-key]').forEach(b => { const ic = b.querySelector('svg'); b.textContent = t(b.dataset.setKey); if (ic) b.prepend(ic); });
            if (DotaUx.kind() === 'hudcfg') DotaUx.title(t('nav.settings'));
        });
    }
    function setSettingsTab(key) {
        const sec = $('screen-hudcfg');
        if (!sec) return;
        state.setTab = key;
        sec.querySelectorAll('[data-set-tab]').forEach(b => { const on = b.dataset.setTab === key; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
        sec.querySelectorAll('.set-group').forEach(g => g.classList.toggle('hidden', g.dataset.group !== key));
        const body = $('ux-modal-body');
        if (body) body.scrollTop = 0;
        sec.scrollTop = 0;
    }
    window.DotaSettingsTab = setSettingsTab;

    // Hieu ung vao man (GSAP): man trai roi tung khoi, chuoi ngan.
    // Chi dong vao man dang xem (khong dong vao khung phai de khong bi ket khi cua so bi che),
    // xong thi tra lai style goc (clearProps) nen khong con opacity/transform du.
    function playEnter() {
        if (!window.gsap || document.hidden) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (document.documentElement.classList.contains('perf-lite')) return; // chế độ nhẹ máy: hiện ngay
        const sc = document.querySelector('.screen.on');
        if (!sc) return;
        const cards = [...sc.querySelectorAll('.panel, .mode-card')].slice(0, 12);
        const tl = gsap.timeline({ defaults: { ease: 'power2.out', duration: .28, clearProps: 'all' } });
        tl.from(sc, { opacity: 0, y: 6, duration: .22 }, 0);
        if (cards.length) tl.from(cards, { opacity: 0, y: 8, stagger: .02 }, .04);
    }

    // Tab trái: Turbo / Ranked / Event Madness
    if (!state.hub) state.hub = state.settings.mode === 'rank' ? 'ranked' : 'turbo';
    document.querySelectorAll('[data-hub]').forEach(b => {
        b.onclick = () => {
            state.hub = b.dataset.hub;
            if (state.hub === 'event') return go('event');
            // Tab Turbo / Ranked phải đổi đúng mode đang dùng, nếu không số liệu vẫn theo mode cũ
            const want = state.hub === 'ranked' ? 'rank' : 'turbo';
            if (state.settings.mode !== want) saveSettings({ mode: want }).then(renderModeScreen);
            else renderModeScreen();
            go('mode');
        };
    });

    // ================= EVENT (dữ liệu mở: data/events/list/<id>.json + data/events/<id>/…) =================
    // - Chỉ event ĐANG DIỄN RA (Rust lọc period.end / "active"); không có event nào thì ẩn tab Event.
    // - Màn Event dựng 1 LẦN, chỉ dựng lại khi dữ liệu đổi (cập nhật dữ liệu). Mở lại tab không vẽ lại.
    // - Đang ở tab Event: lưới hero bên phải CHỈ hiện hero của event (event json "heroes" → danh sách chung
    //   { groups, heroes }), xếp theo nhóm + huy hiệu tier; rời Event trả lại lưới thường. Chỉ đổi class / CSS order.
    // - Bấm hero khi đang ở Event: mở THẺ HERO EVENT (thứ tự skill, toàn bộ augment riêng của hero theo skill,
    //   souvenir riêng + pool, đồ, mẹo) thay cho chi tiết hero thường.
    //   Hero của event chưa có trong danh sách hero của app (vd Bex) -> ô PHỤ (id âm), dựng 1 lần, chỉ hiện ở tab Event.
    // - Ảnh event: "img/<loại>/<tên>.png" trong heroes.json -> imgDirs[loại] (Rust: gói lazy img-ev-<id>-<loại> đã tải
    //   hoặc data/events/<id>/img/<loại>); vào tab Event thì xin tải các gói ảnh (data:ensure), thiếu ảnh -> hiện chữ.
    const ev = { list: null, sig: '', built: '', heroes: null, evId: '', byHero: new Map(), groupIx: new Map(), on: false, card: '', extra: [], imgDirs: {}, imgAsked: new Set() };
    const evSrc = icon => {
        const m = /^img\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+\.(?:png|jpg|webp))$/.exec(String(icon || ''));
        const dir = m && ev.imgDirs[m[1]];
        return dir ? fileUrl(dir + '/' + m[2]) : '';
    };
    const evMode = () => state.screen === 'event' && ev.byHero.size > 0;
    async function loadEvents() {
        let list = [];
        try { list = (await api.eventsAll()) || []; } catch { list = []; }
        const sig = JSON.stringify(list);
        if (sig !== ev.sig) {
            ev.sig = sig;
            ev.list = list;
            // danh sách hero: event đầu tiên có trường "heroes"
            const src = list.find(e => e && e.heroes);
            let data = null;
            if (src) { try { data = await api.eventsHeroes(src.id); } catch { data = null; } }
            ev.evId = src ? src.id : '';
            ev.heroes = data && Array.isArray(data.heroes) ? data : null;
            ev.imgDirs = (data && data.imgDirs) || {};
            ev.byHero = new Map();
            ev.extra = [];
            ev.groupIx = new Map(((ev.heroes || {}).groups || []).map((g, i) => [g.id, i]));
            ((ev.heroes || {}).heroes || []).forEach((h, i) => {
                const app = state.byKey[h.key];
                if (app) { ev.byHero.set(app.id, Object.assign({ ix: i }, h)); return; }
                const id = -(1000 + i);     // hero app chưa có (Bex…): ô phụ, id âm cố định theo thứ tự trong heroes.json
                ev.byHero.set(id, Object.assign({ ix: i, extra: true }, h));
                ev.extra.push(id);
            });
            ev.imgPacks = (data && data.imgPacks) || [];
        }
        const tab = document.querySelector('[data-hub="event"]');
        if (tab && tab.hidden === !!ev.list.length) tab.hidden = !ev.list.length;
        if (!ev.list.length && state.hub === 'event') { state.hub = state.settings.mode === 'rank' ? 'ranked' : 'turbo'; if (state.screen === 'event') go('mode'); }
        return ev.list;
    }
    // Gói ảnh event: xin tải 1 lần mỗi phiên; tải xong -> lấy lại imgDirs (đổi sang thư mục gói) rồi dựng lại màn Event 1 lần
    function fetchEventImages(id, packs) {
        if (!id || !api.dataEnsure) return;
        packs.filter(p => !ev.imgAsked.has(p)).forEach(p => {
            ev.imgAsked.add(p);
            api.dataEnsure(p).then(async r => {
                if (!r || r.status !== 'done' || ev.evId !== id) return;
                let d = null;
                try { d = await api.eventsHeroes(id); } catch { d = null; }
                const dirs = (d && d.imgDirs) || {};
                if (JSON.stringify(dirs) === JSON.stringify(ev.imgDirs)) return;
                ev.imgDirs = dirs;
                refreshEventCellImages();            // ô phụ: chỉ thay ảnh (ô giữ nguyên)
                ev.built = '';                       // dữ liệu ảnh đổi: dựng lại màn Event (1 lần)
                if (state.screen === 'event') renderEvent();
            }).catch(() => {});
        });
    }
    // Ô phụ cho hero event chưa có trong danh sách hero của app: dựng 1 lần (lưới dựng lại thì dựng lại), ẩn ngoài tab Event
    function ensureEventCells(box) {
        if (!box) return;
        ev.extra.forEach(id => {
            if (box.querySelector(`button.rp-cell[data-id="${id}"]`)) return;
            const h = ev.byHero.get(id);
            const b = el('button', 'rp-cell rp-evx rp-off');
            b.title = h.name;
            b.dataset.id = String(id);
            b.style.order = String(100000 + h.ix * 2);
            const src = evSrc(h.heroIcon) || evSrc(h.portrait);
            b.dataset.src = src;
            b.appendChild(imgOrText(src, h.name));
            b.appendChild(el('span', 'rp-name', h.name));
            decorateCell(b);
            b.onclick = () => { if (ev.byHero.has(id)) openEventHero(id); };
            box.appendChild(b);
        });
    }
    function refreshEventCellImages() {
        const box = $('hero-list');
        if (!box) return;
        box.querySelectorAll('button.rp-evx').forEach(b => {
            const h = ev.byHero.get(Number(b.dataset.id));
            const src = h ? evSrc(h.heroIcon) || evSrc(h.portrait) : '';
            if (!src || b.dataset.src === src || !b.firstChild) return;
            b.dataset.src = src;
            b.firstChild.replaceWith(imgOrText(src, h.name));
        });
    }
    async function renderEvent() {
        const host = $('event-host');
        if (!host) return;
        const list = await loadEvents();
        fetchEventImages(ev.evId, ev.imgPacks || []);     // chỉ tải ảnh event khi mở tab Event
        if (ev.built !== ev.sig || !host.firstChild) {
            ev.built = ev.sig;
            ev.card = '';
            host.replaceChildren();
            const cardBox = el('div', 'ev-hero-card');
            cardBox.id = 'ev-hero-card';
            cardBox.hidden = true;
            host.appendChild(cardBox);
            if (!list.length) host.appendChild(el('div', 'panel p-3 text-xs text-muted', t('event.empty')));
            list.forEach(e => host.appendChild(eventCard(e)));
        }
        syncEventFilter();
    }
    function eventCard(e) {
        const card = el('div', 'panel p-4 flex flex-col gap-2');
        const head = el('div', 'flex items-baseline gap-2 flex-wrap');
        head.appendChild(el('div', 'text-xl font-semibold', e.title || e.id || ''));
        if (e.subtitle) head.appendChild(el('div', 'text-2xs text-muted', e.subtitle));
        if (e.patch) head.appendChild(el('span', 'chip', e.patch));
        card.appendChild(head);
        if (e.heroes && ev.evId === e.id && ev.byHero.size) card.appendChild(el('div', 'text-2xs text-muted', t('event.hero_hint', { n: ev.byHero.size })));
        (e.sections || []).forEach(sec => {
            const box = el('div', 'flex flex-col gap-1');
            if (sec.title) box.appendChild(el('div', 'section-title mt-2', sec.title));
            if (sec.text) box.appendChild(el('div', 'text-xs text-muted', sec.text));
            (sec.bullets || []).forEach(b => {
                const row = el('div', 'text-xs text-muted flex gap-1.5');
                row.appendChild(el('span', 'text-accent', '•'));
                row.appendChild(el('span', 'min-w-0', b));
                box.appendChild(row);
            });
            if (sec.heroes && sec.heroes.length) {
                const grid = el('div', 'grid grid-cols-5 gap-1.5 mt-1');
                sec.heroes.forEach(key => {
                    const h = state.byKey[key];
                    if (!h) return;
                    const b = el('button', 'flex items-center gap-1.5 p-1 rounded hover:bg-hover min-w-0 text-left');
                    b.title = h.name;
                    b.appendChild(imgOrText(heroImg(h), h.name, 'w-8 rounded'));
                    b.appendChild(el('div', 'text-2xs truncate', h.name));
                    b.onclick = () => (ev.byHero.has(h.id) ? openEventHero(h.id) : expandHeroInPlace(b, h.id));
                    grid.appendChild(b);
                });
                box.appendChild(grid);
            }
            card.appendChild(box);
        });
        return card;
    }
    if (api.onDataUpdated) api.onDataUpdated(() => { loadEvents().then(() => { if (state.screen === 'event') renderEvent(); }); });

    // ---- lưới phải theo event: chỉ đổi class / order / chữ huy hiệu (không tạo lại ô) ----
    function evGroupHead(box, g, i) {
        let n = box.querySelector(`.rp-ev-group[data-g="${g.id}"]`);
        if (!n) {
            n = el('div', 'rp-ev-group');
            n.dataset.g = g.id;
            n.appendChild(document.createTextNode(''));
            box.appendChild(n);
        }
        setTxt(n, g.label || g.id);
        return n;
    }
    function syncEventFilter() {
        const on = evMode();
        const box = $('hero-list');
        if (!box) return;
        const heads = ((ev.heroes || {}).groups || []).map((g, i) => evGroupHead(box, g, i));
        box.querySelectorAll('.rp-ev-group').forEach(n => { const want = !on; if (n.hidden !== want) n.hidden = want; });
        if (on === ev.on && !on) return;
        ev.on = on;
        heroListKey = '';      // bộ lọc đổi: renderHeroList tính lại heroShow rồi chỉ bật/tắt .rp-off
        renderHeroList();
        syncCellOrder();
        box.querySelectorAll('button.rp-cell').forEach(b => {
            const info = on ? ev.byHero.get(Number(b.dataset.id)) : null;
            let tier = b.querySelector('.rp-tier');
            if (!tier && info && info.tier) { tier = el('span', 'rp-tier'); tier.appendChild(document.createTextNode('')); b.appendChild(tier); }
            if (tier) {
                setTxt(tier, info && info.tier ? info.tier : '');
                const hide = !(info && info.tier);
                if (tier.hidden !== hide) tier.hidden = hide;
                const cls = 'rp-tier t-' + String(info && info.tier || '').replace('+', 'p').toLowerCase();
                if (tier.className !== cls) tier.className = cls;
            }
        });
        void heads;
    }
    // thứ tự khi ở Event: [đầu nhóm][hero nhóm theo thứ tự trong heroes.json] ... ; số chẵn, khối chi tiết dùng số lẻ
    function eventOrder(cells) {
        const groups = (ev.heroes || {}).groups || [];
        const box = $('hero-list');
        let k = 0;
        const pos = new Map();
        groups.forEach(g => {
            const head = box && box.querySelector(`.rp-ev-group[data-g="${g.id}"]`);
            const members = [...ev.byHero.entries()].filter(([, h]) => h.group === g.id).sort((a, b) => a[1].ix - b[1].ix);
            if (head) { const o = String(k * 2); if (head.style.order !== o) head.style.order = o; if (!members.length && !head.hidden) head.hidden = true; }
            k++;
            members.forEach(([id]) => { pos.set(id, k++); });
        });
        [...ev.byHero.keys()].forEach(id => { if (!pos.has(id)) pos.set(id, k++); });
        cells.forEach(b => {
            const id = Number(b.dataset.id);
            const o = String((pos.has(id) ? pos.get(id) : k++) * 2);
            if (b.style.order !== o) b.style.order = o;
        });
    }

    // ---- thẻ hero event (khung trái, trên cùng màn Event) ----
    const REC = { early: 'event.rec_early', mid: 'event.rec_mid', late: 'event.rec_late' };
    function openEventHero(heroId) {
        const info = ev.byHero.get(heroId);
        const box = $('ev-hero-card');
        if (!info || !box) return;
        if (state.screen !== 'event') go('event');
        const sig = JSON.stringify([heroId, ev.sig, state.imgBase, ev.imgDirs]);
        if (ev.card === sig && !box.hidden) { box.hidden = true; ev.card = ''; return; }   // bấm lại = đóng
        ev.card = sig;
        const app = state.byId[heroId];
        const { spellIcon } = window.DotaShared;
        const ic = (icon, name, size) => spellIcon({ name, icon, src: evSrc(icon), keys: '' }, state.imgBase, size || 28);
        const card = el('div', 'panel p-4 flex flex-col gap-3 ev-card');
        card.dataset.stage = ev.stage || 'early';
        const head = el('div', 'flex items-center gap-3');
        head.appendChild(imgOrText((app && heroImg(app)) || evSrc(info.portrait) || evSrc(info.heroIcon), info.name, 'w-16 rounded'));
        const ht = el('div', 'min-w-0 flex-1');
        const line1 = el('div', 'flex items-center gap-2 flex-wrap');
        line1.appendChild(el('div', 'text-lg font-semibold', info.name));
        if (info.tier) line1.appendChild(el('span', 'rp-tier static t-' + info.tier.replace('+', 'p').toLowerCase(), info.tier));
        const grp = ((ev.heroes || {}).groups || []).find(g => g.id === info.group);
        if (grp) line1.appendChild(el('span', 'chip', grp.label));
        ht.appendChild(line1);
        if (info.unlock) ht.appendChild(el('div', 'text-2xs text-muted', info.unlock));
        if (info.role) ht.appendChild(el('div', 'text-2xs text-muted', info.role));
        head.appendChild(ht);
        const x = el('button', 'chip', '✕');
        x.title = t('event.close');
        x.onclick = () => { box.hidden = true; ev.card = ''; };
        head.appendChild(x);
        card.appendChild(head);
        const sec = (title, node) => { const s = el('div', 'flex flex-col gap-1.5'); s.appendChild(el('div', 'section-title', title)); s.appendChild(node); card.appendChild(s); };
        if ((info.skills || []).length) {
            const row = el('div', 'flex items-center gap-1.5 flex-wrap');
            info.skills.forEach((s, i) => {
                if (i) row.appendChild(el('span', 'text-dim', '›'));
                const c = el('span', 'flex items-center gap-1');
                c.appendChild(ic(s.icon, s.name, 26));
                c.appendChild(el('span', 'text-xs', s.name + (s.slot ? ` (${s.slot})` : '')));
                row.appendChild(c);
            });
            const wrap = el('div', 'flex flex-col gap-1');
            wrap.appendChild(row);
            if (info.why) wrap.appendChild(el('div', 'text-2xs text-muted', info.why + (info.verify ? ' · ' + t('event.verify') : '')));
            sec(t('event.skill_order'), wrap);
        }
        // Chọn 1 trong 3: danh sách điểm cao nhất theo giai đoạn (picks.json). Dựng 1 lần cả 3 giai đoạn, đổi giai đoạn chỉ đổi class.
        const STG = ['early', 'mid', 'late'];
        const scoreBadges = sc => {
            const w = el('span', 'ev-sc');
            STG.forEach((st, i) => w.appendChild(el('span', 'ev-sc-' + st, String(sc[i] ?? ''))));
            return w;
        };
        if (info.top && STG.some(st => (info.top[st] || []).length)) {
            const wrap = el('div', 'flex flex-col gap-1.5');
            const tabs = el('div', 'flex items-center gap-1');
            STG.forEach(st => {
                const b = el('button', 'chip ev-stg-btn ev-stg-btn-' + st, t(REC[st]));
                b.onclick = () => { ev.stage = st; card.dataset.stage = st; };
                tabs.appendChild(b);
            });
            wrap.appendChild(tabs);
            STG.forEach(st => {
                const list = el('div', 'ev-top ev-top-' + st);
                (info.top[st] || []).forEach((o, i) => {
                    const r = el('div', 'ev-top-row');
                    r.appendChild(el('span', 'ev-top-rank', String(i + 1)));
                    r.appendChild(el('span', 'ev-top-score', String(o.score)));
                    const tx = el('div', 'min-w-0');
                    tx.appendChild(el('b', '', o.name));
                    r.appendChild(el('span', 'ev-top-kind', t('event.kind_' + (o.kind === 'skill' || o.kind === 'souvenir' ? o.kind : 'shared'))));
                    if (o.why) tx.appendChild(el('div', 'text-2xs text-muted', o.why));
                    r.insertBefore(tx, r.lastChild);
                    list.appendChild(r);
                });
                wrap.appendChild(list);
            });
            wrap.appendChild(el('div', 'text-2xs text-muted', t('event.picks_note')));
            sec(t('event.picks'), wrap);
        }
        if ((info.augments || []).length) {
            const n = info.augments.reduce((s, a) => s + a.items.length, 0);
            const wrap = el('div', 'flex flex-col gap-2');
            info.augments.forEach(a => {
                const blk = el('div', 'ev-aug');
                const h = el('div', 'flex items-center gap-1.5');
                h.appendChild(ic(a.icon, a.ability, 22));
                h.appendChild(el('span', 'text-xs font-semibold', a.ability));
                blk.appendChild(h);
                a.items.forEach(it => {
                    const r = el('div', 'ev-aug-row' + (it.rec ? ' is-rec' : ''));
                    r.appendChild(el('span', 'ev-aug-name', it.name));
                    r.appendChild(el('span', 'ev-aug-val', it.values || ''));
                    if (it.rec) r.appendChild(el('span', 'ev-rec ev-rec-' + it.rec, t(REC[it.rec])));
                    if (Array.isArray(it.sc)) r.appendChild(scoreBadges(it.sc));
                    blk.appendChild(r);
                });
                wrap.appendChild(blk);
            });
            wrap.appendChild(el('div', 'text-2xs text-muted', t('event.aug_note')));
            sec(t('event.augments', { n }), wrap);
        }
        if ((info.items || []).length) {
            const row = el('div', 'flex flex-wrap gap-2');
            info.items.forEach(it => {
                const c = el('span', 'flex items-center gap-1.5');
                c.appendChild(ic(it.icon, it.name, 28));
                c.appendChild(el('span', 'text-xs', it.name + (it.cost ? ` · ${num(it.cost)}` : '')));
                row.appendChild(c);
            });
            sec(t('event.items'), row);
        }
        if ((info.souvenirs || []).length) {
            const wrap = el('div', 'flex flex-col gap-1');
            info.souvenirs.forEach(s => {
                const r = el('div', 'text-xs flex items-start gap-1.5');
                if (s.icon) r.appendChild(ic(s.icon, s.name, 24));
                const tx = el('div', 'min-w-0');
                tx.appendChild(el('b', '', s.name));
                if (s.summary) tx.appendChild(el('span', 'text-muted', ' — ' + s.summary));
                r.appendChild(tx);
                if (Array.isArray(s.sc)) r.appendChild(scoreBadges(s.sc));
                wrap.appendChild(r);
            });
            sec(t('event.souvenirs'), wrap);
        }
        const pool = info.pool || {};
        if ((pool.main || []).length || (pool.flex || []).length) {
            const d = document.createElement('details');
            d.className = 'ev-pool';
            d.appendChild(el('summary', 'text-xs cursor-pointer', t('event.pool', { main: (pool.main || []).length, flex: (pool.flex || []).length })));
            [['event.pool_main', pool.main], ['event.pool_flex', pool.flex]].forEach(([k, list]) => {
                if (!(list || []).length) return;
                d.appendChild(el('div', 'text-2xs text-muted mt-1', t(k)));
                list.forEach(s => { const r = el('div', 'text-2xs'); r.appendChild(el('b', '', s.name)); if (s.summary) r.appendChild(el('span', 'text-muted', ' — ' + s.summary)); d.appendChild(r); });
            });
            card.appendChild(d);
        }
        if ((info.tips || []).length) {
            const wrap = el('div', 'flex flex-col gap-1');
            info.tips.forEach(tp => { const r = el('div', 'text-xs text-muted flex gap-1.5'); r.appendChild(el('span', 'text-accent', '•')); r.appendChild(el('span', 'min-w-0', tp)); wrap.appendChild(r); });
            sec(t('event.tips'), wrap);
        }
        box.replaceChildren(card);
        box.hidden = false;
        const sc = $('event-host');
        if (sc) sc.scrollTop = 0;
    }
    window.DotaGo = go;
    // Hub mini bấm "Sửa combo" / bảng lớn được gọi mở 1 màn cụ thể
    api.onNavGo((screen, arg) => {
        if ((screen === 'combo' || screen === 'training') && arg) state.heroId = arg;
        // nút "Cài đặt hub" ở khối góc trận: mở thẳng Cài đặt đúng tab (mặc định HUD)
        if (screen === 'hudcfg') { openScreenModal('hudcfg', typeof arg === 'string' ? arg : 'hud'); return; }
        go(screen);
    });
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-go]');
        if (!b) return;
        if (!POPUP_SCREENS[b.dataset.go] && window.DotaHeroModal) window.DotaHeroModal.close();
        go(b.dataset.go);
    });

    // ---------- Thử nhận hero từ ảnh F12 (không điền Draft) ----------
    let dtState = null;
    async function renderDetectTest(action) {
        const next = await api.detectTest(action);
        if (!next || next.unsupported) {
            dtState = next || null;
            window.DotaShared.setText($('dt-status'), t('dtest.unsupported'));
            if ($('dt-results').firstChild) $('dt-results').innerHTML = '';
            $('dt-results').dataset.sig = '';
            return;
        }
        dtState = next;
        const on = dtState.on;
        const tg = $('dt-toggle');
        if (tg.dataset.on !== String(on) + window.i18nLang) {
            tg.dataset.on = String(on) + window.i18nLang;
            tg.innerHTML = window.icon(on ? 'x' : 'eye');
            tg.appendChild(document.createTextNode(t(on ? 'dtest.stop' : 'dtest.start')));
        }
        const dir = dtState.dirs.find(d => d.exists) || dtState.dirs[dtState.dirs.length - 1];
        window.DotaShared.setText($('dt-status'), (on ? t('dtest.waiting') : t('dtest.off')) + (dir ? ' — ' + t('dtest.dir', { dir: dir.path }) + (dir.exists ? '' : ' ' + t('dtest.dir_missing')) : ' — ' + t('dtest.no_steam')));
        const box = $('dt-results');
        const sig = JSON.stringify([window.i18nLang, dtState.results.map(r => [r.at, r.ok, r.slots && r.slots.map(x => x.id)])]);
        if (box.dataset.sig === sig) return; // cùng kết quả -> không vẽ lại thẻ ảnh
        box.dataset.sig = sig;
        box.innerHTML = '';
        if (!dtState.results.length) box.appendChild(el('div', 'text-xs text-muted', t('dtest.empty')));
        dtState.results.forEach(r => box.appendChild(detectTestCard(r)));
    }
    function detectTestCard(r) {
        const card = el('div', 'panel p-3 flex flex-col gap-2');
        const sure = r.slots.filter(x => x.id).length;
        const head = r.ok ? t('dtest.head_ok', { n: sure, size: r.size, ms: num(r.ms) }) : t('dtest.head_fail', { reason: r.reason + (r.detail ? ' / ' + r.detail : ''), size: r.size || '?' });
        card.appendChild(el('div', 'text-sm font-semibold', `${new Date(r.at).toLocaleTimeString()} · ${head}`));
        if (r.preview) {
            const wrap = el('div', 'relative w-full');
            const img = document.createElement('img');
            img.src = r.preview.img;
            img.className = 'w-full block rounded';
            wrap.appendChild(img);
            r.preview.boxes.forEach((b, i) => {
                const ok = r.slots[i] && r.slots[i].id;
                const d = el('div', 'absolute border-2 ' + (ok ? 'border-ok' : 'border-bad'));
                Object.assign(d.style, { left: b.left + '%', top: b.top + '%', width: b.width + '%', height: b.height + '%' });
                wrap.appendChild(d);
            });
            card.appendChild(wrap);
        }
        if (r.slots.length) {
            const grid = el('div', 'grid grid-cols-10 gap-1 text-2xs');
            r.slots.forEach((x, i) => {
                const c = el('div', 'rounded p-1 border ' + (x.id ? 'border-ok' : 'border-bad'));
                c.appendChild(el('div', 'text-muted', (i < 5 ? 'L' : 'R') + ((i % 5) + 1)));
                c.appendChild(el('div', 'font-semibold truncate', x.name || '?'));
                if (!x.id) c.appendChild(el('div', 'text-muted truncate', t('dtest.guess', { name: x.guessName || '?' })));
                c.appendChild(el('div', 'text-muted', `${x.score} / ${x.gap}`));
                grid.appendChild(c);
            });
            card.appendChild(grid);
            card.appendChild(el('div', 'text-xs text-muted', t('dtest.legend')));
        }
        return card;
    }
    $('dt-toggle').onclick = () => renderDetectTest(dtState && dtState.on ? 'stop' : 'start');
    $('dt-file').onclick = () => renderDetectTest('file');
    $('dt-recal').onclick = () => renderDetectTest('recalibrate');
    $('dt-open').onclick = () => api.detectTest('open');
    api.onDetectTest(() => { if (state.screen === 'detecttest') renderDetectTest(); });
    const isOpen = name => state.screen === name || state.popup === name;

    // ---------- Liên hệ / Ủng hộ ----------
    let contactInfo = null;
    async function renderContact() {
        if (!contactInfo) contactInfo = await api.getContact();
        const c = contactInfo;
        if (!c) {
            $('ct-name').textContent = '—';
            return;
        }
        $('ct-name').textContent = c.name;
        $('ct-phone').textContent = c.phone;
        $('ct-email').textContent = c.email;
        $('ct-site').textContent = c.site.replace('https://', '');
        $('ct-site').onclick = e => { e.preventDefault(); api.openExternal(c.site); };
        $('ct-qr').src = c.qr;
        $('ct-bank').textContent = c.bank.name;
        $('ct-acc').textContent = c.bank.accountShow;
        $('ct-holder').textContent = c.bank.holder;
        $('ct-branch').textContent = c.bank.branch;
        $('ct-swift').textContent = c.bank.swift;
        document.querySelectorAll('#screen-contact [data-copy]').forEach(b => {
            b.onclick = async () => {
                const k = b.dataset.copy;
                await api.copy(k === 'account' ? c.bank.account : c[k]);
                $('ct-copied').classList.remove('hidden');
                setTimeout(() => $('ct-copied').classList.add('hidden'), 1500);
            };
        });
    }

    // ---------- S0 chọn mode ----------
    function renderModeScreen() {
        const s = state.settings;
        state.hub = s.mode === 'rank' ? 'ranked' : 'turbo';
        document.querySelectorAll('[data-hub]').forEach(b => b.classList.toggle('on', b.dataset.hub === state.hub));
        document.querySelectorAll('.mode-card').forEach(c => c.classList.toggle('on', c.dataset.mode === s.mode));
        const demo = s.mode === 'demo';
        $('bracket-box').classList.toggle('hidden', s.mode !== 'rank');
        $('role-box-s0').classList.toggle('hidden', demo || s.mode === 'turbo'); // Demo/Turbo: không cần vai trò
        $('level-box-s0').classList.toggle('hidden', demo);
        chipRow($('bracket-chips'), BRACKETS.map((name, i) => [String(i + 1), name]), String(s.bracket), k => saveSettings({ bracket: Number(k) }).then(renderModeScreen));
        renderRoleChips('role-chips-s0', renderModeScreen);
        renderLevelChips('level-chips-s0', renderModeScreen);
    }
    // Hàng chip [khoá, nhãn]: dựng 1 lần (dựng lại chỉ khi danh sách / nhãn đổi), lần sau chỉ đổi class "on" (không vẽ lại)
    function chipRow(box, list, onKey, pick) {
        if (!box) return;
        const sig = JSON.stringify(list);
        if (box.dataset.sig !== sig) {
            box.innerHTML = '';
            list.forEach(([k, label]) => { const c = el('button', 'chip', label); c.dataset.k = k; box.appendChild(c); });
            box.dataset.sig = sig;
        }
        box.querySelectorAll(':scope > button.chip').forEach(c => { c.classList.toggle('on', c.dataset.k === onKey); c.onclick = () => pick(c.dataset.k); });
    }
    function renderRoleChips(boxId, after) {
        chipRow($(boxId), ROLES(), state.settings.role, key => saveSettings({ role: key }).then(after));
    }
    // Trình độ: chọn ở màn đầu hoặc Cấu hình HUD; quyết định tip nào hiện trong trận
    const LEVELS = () => [['beginner', t('level.beginner')], ['intermediate', t('level.intermediate')], ['advanced', t('level.advanced')]];
    function renderLevelChips(boxId, after) {
        chipRow($(boxId), LEVELS(), state.settings.tipLevel || 'beginner', key => saveSettings({ tipLevel: key }).then(after));
    }
    function renderTipEveryChips() {
        chipRow($('tip-every-chips'), [120, 240, 360, 600].map(sec => [String(sec), t('tips.every_min', { min: sec / 60 })]), String(state.settings.tipEvery || 240), k => saveSettings({ tipEvery: Number(k) }).then(renderTipEveryChips));
    }

    // Item rừng ở màn Lên đồ — CHỈ thông tin chuẩn của file game: mỗi tier mở lúc nào, các món có thể ra,
    // enchantment có thể ra cho thuộc tính chính của hero (chỉ số đúng cấp ở tier đó). Không chấm điểm, không "nên chọn".
    const mmssR = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    async function renderNeutral(h) {
        const box = $('neutral-box');
        const data = await api.neutral({ heroId: h.id });
        if (state.heroId !== h.id) return;
        box.innerHTML = '';
        box.classList.toggle('hidden', !data);
        box.classList.toggle('flex', !!data);
        if (!data) return;
        const head = el('div', 'flex items-center gap-2 flex-wrap');
        head.appendChild(el('span', 'section-title', t('neutral.title', { hero: h.name })));
        head.appendChild(el('span', 'text-2xs text-muted', t('neutral.version', { patch: data.patch, build: data.build }) + (data.attrLabel ? t('neutral.for_attr', { attr: data.attrLabel }) : '')));
        box.appendChild(head);
        const card = (it, extra) => {
            const row = tipItem(el('div', 'flex items-start gap-2'), it);
            const chip = el('div', 'item-chip shrink-0');
            chip.appendChild(imgOrText(itemImg(it), it.name));
            const txt = el('div', 'min-w-0');
            txt.appendChild(el('div', 'text-xs font-semibold', it.name));
            if (it.vi) txt.appendChild(el('div', 'text-3xs text-muted leading-snug', it.vi));
            (extra || []).forEach(line => txt.appendChild(el('div', 'text-3xs text-fg leading-snug', line)));
            row.append(chip, txt);
            return row;
        };
        // Tier: 1 hàng nút, bấm để mở nội dung của tier đó (accordion). Khung phải hẹp, không đủ chỗ cho 4 cột.
        const bar = el('div', 'flex gap-1.5 overflow-x-auto pb-0.5');
        const body = el('div', 'flex flex-col gap-2');
        const draw = idx => {
            Array.from(bar.children).forEach((b, i) => b.classList.toggle('on', i === idx));
            body.innerHTML = '';
            const tier = data.tiers[idx];
            if (!tier) return;
            body.appendChild(el('div', 'text-3xs text-dim', t('neutral.craft', { cost: tier.craftCost, a: tier.artifactOptions, e: tier.enchantOptions })));
            body.appendChild(el('div', 'text-3xs font-semibold text-muted mt-1', t('neutral.artifacts')));
            const gridA = el('div', 'grid neutral-cols gap-2');
            if (tier.pools && tier.pools.length) {
                tier.pools.forEach((p, i2) => {
                    const pBox = el('div', 'flex flex-col gap-1.5 rounded-lg border border-line bg-card/50 p-2 min-w-0');
                    const pLabel = String(p.id || '').replace(/^pool_/i, '').toUpperCase() || String(i2 + 1);
                    pBox.appendChild(el('div', 'text-3xs font-semibold text-accent', t('neutral.pool_head', { pool: pLabel, n: p.options || 1 })));
                    p.artifacts.forEach(it => pBox.appendChild(card(it)));
                    gridA.appendChild(pBox);
                });
            } else {
                tier.artifacts.forEach(it => gridA.appendChild(card(it)));
            }
            body.appendChild(gridA);
            body.appendChild(el('div', 'text-3xs font-semibold text-muted mt-1', t('neutral.enchantments')));
            const gridE = el('div', 'grid neutral-cols gap-2');
            tier.enchantments.forEach(it => gridE.appendChild(card(it, it.statsAtLevel)));
            body.appendChild(gridE);
        };
        data.tiers.forEach((tier, i) => {
            const chip = el('button', 'chip', t('neutral.tier_opens', { tier: tier.tier, time: mmssR(tier.startAt) }));
            chip.onclick = () => draw(i);
            bar.appendChild(chip);
        });
        box.appendChild(bar);
        box.appendChild(body);
        draw(0);
        box.appendChild(el('div', 'text-3xs text-dim', t('neutral.footer', { madstoneTime: data.madstoneNoLimitAt ? mmssR(data.madstoneNoLimitAt) : '65:00' })));
    }

    // ---------- Giọng nói ----------
    async function renderVoice() {
        const v = await api.voiceGet();
        $('voice-enabled').checked = v.enabled;
        $('voice-provider').value = v.provider;
        $('voice-openai-box').classList.toggle('hidden', v.provider !== 'openai');
        $('voice-pack-box').classList.toggle('hidden', v.provider !== 'pack');
        $('voice-pack-fallback').checked = !!v.packFallbackSystem;
        renderPackStatus();
        $('voice-vieneu-box').classList.toggle('hidden', v.provider !== 'vieneu');
        $('voice-vieneu-base').value = (v.vieneu && v.vieneu.baseUrl) || '';
        if (!voiceLabTouched) $('voice-lab-engine').value = v.provider || 'system';
        renderEngineVoices(v);
        $('voice-system-box').classList.toggle('invisible', v.provider !== 'system');
        $('voice-base').value = v.openai.baseUrl || '';
        $('voice-key').value = v.openai.apiKey || '';
        $('voice-model').value = v.openai.model || '';
        $('voice-name').value = v.openai.voice || '';
        $('voice-rate').value = v.rate;
        $('voice-rate-val').textContent = Number(v.rate).toFixed(1) + '×';
        const sel = $('voice-system');
        const fill = () => {
            const list = window.DotaVoice ? window.DotaVoice.voices() : [];
            sel.innerHTML = '';
            const auto = el('option', '', t('voice.auto')); auto.value = ''; sel.appendChild(auto);
            list.forEach(x => { const o = el('option', '', `${x.name} (${x.lang})`); o.value = x.name; o.selected = x.name === v.systemVoice; sel.appendChild(o); });
        };
        fill();
        if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = fill;
        renderVoiceText(v);
    }
    // ---------- Giọng thu sẵn / VieNeu (chỉ tài khoản đóng góp giọng) + thử giọng ----------
    let voiceLabTouched = false;
    async function renderEngineVoices(v) {
        const all = await api.voiceVoices().catch(() => null);
        if (!all) return;
        // VieNeu + khối đóng góp giọng: chỉ tài khoản có quyền voiceContributor
        const contrib = !!all.contributor;
        document.querySelectorAll('.contrib-only').forEach(x => x.classList.toggle('hidden', !contrib));
        $('voice-contrib-box').classList.toggle('hidden', !contrib);
        if (contrib) renderContrib();
        if (!all.vieneu) return;
        // VieNeu: danh sách giọng có sẵn của máy chủ (giọng đề cử lên trước)
        const vv = $('voice-vieneu-voice');
        vv.innerHTML = '';
        const vcur = (v.vieneu && v.vieneu.voice) || '';
        const vlist = Array.isArray(all.vieneu) ? all.vieneu : ((all.vieneu && all.vieneu.voices) || []);
        vlist.forEach(x => {
            const id = x.id || x.name;
            const o = el('option', '', [x.name || id, x.region, x.gender].filter(Boolean).join(' · ') + (x.featured ? ' ★' : ''));
            o.value = id; o.selected = id === vcur; vv.appendChild(o);
        });
    }
    // Giọng thu sẵn: số câu đã có trên máy + nguồn giọng (config từ xa)
    async function renderPackStatus() {
        const p = await api.voicePackStatus().catch(() => null);
        if (!p) return;
        $('voice-pack-status').textContent = t('voice.pack_status', { n: p.cached, src: p.configured ? p.base : t('voice.pack_src_none') });
    }
    $('voice-pack-fallback').onchange = e => saveVoice({ packFallbackSystem: e.target.checked });
    // Đóng góp giọng (tài khoản voiceContributor): render câu thiếu bằng VieNeu vào giọng thu sẵn trên máy
    async function renderContrib() {
        const c = await api.voiceContribStatus().catch(() => null);
        if (!c || !c.allowed) { $('voice-contrib-box').classList.add('hidden'); return; }
        const vn = c.vieneu && c.vieneu.ok && c.vieneu.ready ? t('voice.vieneu_ready') : t('voice.vieneu_down');
        $('voice-contrib-status').textContent = t('voice.contrib_status', { miss: c.phrasesMissing, total: c.phrases, seen: (c.missing || []).length, vn });
    }
    // Render & gửi: chạy lâu (VieNeu ~vài giây/câu) -> hỏi tiến độ mỗi 0,8 s, có nút Dừng
    const contribErr = e => (e ? t('voice.contrib_err.' + e, null, String(e)) : ''); // mã lỗi lạ: hiện nguyên mã
    $('voice-contrib-render').onclick = async e => {
        const b = e.currentTarget; b.disabled = true;
        const stopBtn = $('voice-contrib-stop'); stopBtn.classList.remove('hidden'); stopBtn.disabled = false;
        const msg = $('voice-contrib-msg'); msg.className = 'text-2xs text-muted'; msg.textContent = t('voice.testing');
        const tick = setInterval(async () => {
            const p = await api.voiceContribProgress().catch(() => null);
            if (p && p.running) msg.textContent = t('voice.contrib_progress', { done: p.done || 0, total: p.total || 0, up: p.uploaded || 0, cur: p.current || '' });
        }, 800);
        const r = await api.voiceContribRenderMissing({ limit: 500 }).catch(err => ({ ok: false, error: String(err) }));
        clearInterval(tick);
        msg.className = 'text-2xs ' + (r && r.ok ? 'text-ok' : 'text-warn');
        msg.textContent = t('voice.contrib_done', { done: (r && r.done) || 0, up: (r && r.uploaded) || 0, failed: (r && r.failed) || 0, left: (r && r.left) || 0 })
            + (r && !r.loggedIn ? ' · ' + t('voice.contrib_err.not_logged_in') : '') + (r && r.error ? ' · ' + contribErr(r.error) : '');
        b.disabled = false; stopBtn.classList.add('hidden'); renderContrib(); renderPackStatus();
    };
    $('voice-contrib-stop').onclick = async e => { e.currentTarget.disabled = true; await api.voiceContribStop().catch(() => null); };
    $('voice-contrib-upload').onclick = async e => {
        const b = e.currentTarget; b.disabled = true;
        const msg = $('voice-contrib-msg'); msg.className = 'text-2xs text-muted'; msg.textContent = t('voice.testing');
        const r = await api.voiceContribUpload().catch(err => ({ ok: false, error: String(err) }));
        msg.className = 'text-2xs ' + (r && r.ok ? 'text-ok' : 'text-warn');
        msg.textContent = r && r.ok ? t('voice.contrib_uploaded', { up: r.uploaded || 0, have: r.exists || 0 }) : contribErr(r && r.error);
        b.disabled = false;
    };
    $('voice-vieneu-voice').onchange = e => saveVoice({ vieneu: { voice: e.target.value } });
    $('voice-vieneu-base').onchange = e => saveVoice({ vieneu: { baseUrl: e.target.value.trim() } });
    $('voice-vieneu-check').onclick = async () => {
        const st = $('voice-vieneu-status');
        st.className = 'text-2xs text-muted'; st.textContent = t('voice.testing');
        const r = await api.voiceVieneuStatus().catch(e => ({ ok: false, error: String(e) }));
        st.className = 'text-2xs ' + (r && r.ok && r.ready ? 'text-ok' : r && r.loading ? 'text-warn' : 'text-bad');
        st.textContent = r && r.ok && r.ready ? t('voice.vieneu_ready') : r && r.loading ? t('voice.vieneu_loading') : ((r && r.error) || t('voice.vieneu_down'));
    };
    // Câu mẫu bấm nhanh + đọc thử từng engine (đo thời gian tạo, bỏ qua bộ đệm)
    const LAB_SAMPLES = ['voice.lab_s1', 'voice.lab_s2', 'voice.lab_s3'];
    function renderLabSamples() {
        const box = $('voice-lab-samples');
        box.innerHTML = '';
        LAB_SAMPLES.forEach(k => { const b = el('button', 'chip', t(k)); b.onclick = () => { $('voice-lab-text').value = t(k); $('voice-lab-run').onclick(); }; box.appendChild(b); });
    }
    renderLabSamples();
    window.addEventListener('i18n-changed', renderLabSamples);
    $('voice-lab-engine').onchange = () => { voiceLabTouched = true; };
    $('voice-lab-run').onclick = async () => {
        const out = $('voice-lab-result');
        const engine = $('voice-lab-engine').value;
        const text = $('voice-lab-text').value.trim() || t(LAB_SAMPLES[0]);
        out.className = 'text-2xs text-muted'; out.textContent = t('voice.testing');
        if (engine === 'system') {
            const s = performance.now();
            if (!(window.DotaVoice && await window.DotaVoice.hasVoice())) { out.className = 'text-2xs text-warn'; out.textContent = t('voice.no_lang_voice'); return; }
            const n = await api.voiceNormalize({ text, provider: 'system' }).catch(() => null);
            await window.DotaVoice.speakSystem((n && n.text) || text);
            out.textContent = t('voice.lab_done_system', { ms: Math.round(performance.now() - s) });
            return;
        }
        const r = await api.voiceTest({ provider: engine, text, nocache: true }).catch(e => ({ ok: false, error: String(e) }));
        if (r && r.missing) { out.className = 'text-2xs text-warn'; out.textContent = t('voice.pack_missing_line'); return; }
        if (!r || !r.ok) { out.className = 'text-2xs text-bad'; out.textContent = t('voice.test_failed', { msg: (r && r.error) || '?' }); return; }
        out.className = 'text-2xs text-ok';
        out.textContent = t('voice.lab_done', { ms: r.ms, kb: Math.round(r.audio.length * 0.75 / 1024) });
        if (window.DotaVoice) await window.DotaVoice.playB64(r.audio, r.mime);
    };
    const saveVoice = async patch => { await api.voiceSave(patch); if (window.DotaVoice) await window.DotaVoice.reload(); renderVoice(); };
    $('voice-enabled').onchange = e => saveVoice({ enabled: e.target.checked });
    $('voice-provider').onchange = e => saveVoice({ provider: e.target.value });
    $('voice-system').onchange = e => saveVoice({ systemVoice: e.target.value });
    $('voice-rate').oninput = e => { $('voice-rate-val').textContent = Number(e.target.value).toFixed(1) + '×'; };
    $('voice-rate').onchange = e => saveVoice({ rate: Number(e.target.value) });
    for (const [id, k] of [['voice-base', 'baseUrl'], ['voice-key', 'apiKey'], ['voice-model', 'model'], ['voice-name', 'voice']]) $(id).onchange = e => saveVoice({ openai: { [k]: e.target.value.trim() } });
    $('voice-test').onclick = async () => {
        const msg = $('voice-msg');
        msg.className = 'text-2xs text-muted';
        msg.textContent = t('voice.testing');
        const v = await api.voiceGet();
        if (v.provider === 'openai' || v.provider === 'pack') {
            const r = await api.voiceTts(t('voice.test_line'));
            if (r && r.missing) { msg.className = 'text-2xs text-warn'; msg.textContent = t('voice.pack_missing_line'); return; }
            if (!r.ok) { msg.className = 'text-2xs text-bad'; msg.textContent = t('voice.test_failed', { msg: r.error }); return; }
        } else if (!(window.DotaVoice && await window.DotaVoice.hasVoice())) { msg.className = 'text-2xs text-warn'; msg.textContent = t('voice.no_lang_voice'); return; }
        if (window.DotaVoice) { await window.DotaVoice.reload(); window.DotaVoice.say(t('voice.test_line')); }
        msg.textContent = '';
    };

    // ---------- Cách đọc tên tiếng Anh + từ điển riêng + so sánh (voice_text.rs) ----------
    // Đọc 1 câu theo kiểu (mode) bằng giọng đang chọn; trả về chữ đã chuẩn hoá để hiện cho người dùng xem
    async function speakMode(text, mode) {
        const v = await api.voiceGet();
        const n = await api.voiceNormalize({ text, mode }).catch(() => null);
        const spoken = (n && n.text) || text;
        if (!v.provider || v.provider === 'system') {
            if (window.DotaVoice && await window.DotaVoice.hasVoice()) await window.DotaVoice.speakSystem(spoken);
        } else {
            const r = await api.voiceTest({ provider: v.provider, text, mode }).catch(() => null);
            if (r && r.ok && window.DotaVoice) await window.DotaVoice.playB64(r.audio, r.mime);
            else if (window.DotaVoice) await window.DotaVoice.speakSystem(spoken);
        }
        return spoken;
    }
    async function renderVoiceText(v) {
        v = v || await api.voiceGet();
        $('voice-pron').value = v.pron || 'auto';
        if (!$('voice-cmp-text').value) $('voice-cmp-text').value = t('voice.cmp_sample');
        const info = await api.voiceLexicon().catch(() => null);
        $('voice-lex-info').textContent = t('voice.lex_info', { n: info ? info.size : '?' });
        const rows = $('voice-lex-rows');
        rows.innerHTML = '';
        const list = Array.isArray(v.lexicon) ? v.lexicon : [];
        if (!list.length) rows.appendChild(el('p', 'text-2xs text-dim', t('voice.lex_empty')));
        list.forEach((e, i) => {
            const r = el('div', 'flex items-center gap-2 text-xs');
            r.appendChild(el('span', 'w-40 truncate font-medium', e.match));
            r.appendChild(el('span', 'text-dim', '→'));
            r.appendChild(el('span', 'flex-1 truncate', e.say));
            const play = el('button', 'btn h-6 text-2xs', t('voice.lex_listen'));
            play.onclick = () => speakMode(e.say, 'raw');
            const del = el('button', 'btn h-6 text-2xs', t('voice.lex_del'));
            del.onclick = async () => { const cur = (await api.voiceGet()).lexicon || []; cur.splice(i, 1); await saveVoice({ lexicon: cur }); };
            r.appendChild(play); r.appendChild(del);
            rows.appendChild(r);
        });
    }
    $('voice-pron').onchange = e => saveVoice({ pron: e.target.value });
    document.querySelectorAll('#voice-text [data-cmp]').forEach(b => {
        b.onclick = async () => {
            const text = $('voice-cmp-text').value.trim() || t('voice.cmp_sample');
            const out = $('voice-cmp-out');
            out.textContent = t('voice.testing');
            out.textContent = '“' + await speakMode(text, b.dataset.cmp) + '”';
        };
    });
    $('voice-lex-listen').onclick = () => { const s = $('voice-lex-say').value.trim(); if (s) speakMode(s, 'raw'); };
    $('voice-lex-add').onclick = async () => {
        const match = $('voice-lex-match').value.trim(), say = $('voice-lex-say').value.trim();
        if (!match || !say) return;
        const cur = ((await api.voiceGet()).lexicon || []).filter(e => e.match.toLowerCase() !== match.toLowerCase());
        cur.unshift({ match, say });
        $('voice-lex-match').value = ''; $('voice-lex-say').value = '';
        await saveVoice({ lexicon: cur });
    };

    // ---------- Kết nối Dota (GSI) ngay trong app ----------
    async function renderGsiSetup(action) {
        const box = $('gsi-setup-status');
        const r = await api.gsiSetup(action);
        box.className = 'text-sm';
        if (!r.ok) { box.textContent = t('common.error', { msg: r.error }); box.classList.add('text-bad'); return; }
        if (!r.dota) { box.textContent = t('gsi.not_found'); box.classList.add('text-bad'); return; }
        if (r.installed && r.upToDate) { box.textContent = t('gsi.installed'); box.classList.add('text-ok'); }
        else if (r.installed) { box.textContent = t('gsi.outdated'); box.classList.add('text-warn'); }
        else { box.textContent = t('gsi.not_installed'); box.classList.add('text-warn'); }
    }
    // Cờ -gamestateintegration: trạng thái trong Steam + nút bật hộ
    async function renderGsiFlag() {
        const s = (await api.steamStatus()) || { accounts: [], allSet: false };
        const box = $('gsi-flag-status');
        box.className = 'text-sm mt-1';
        if (!s.accounts.some(a => a.hasBlock)) { box.textContent = t('gsi.flag_unknown'); box.classList.add('text-muted'); }
        else if (s.allSet) { box.textContent = t('gsi.flag_set'); box.classList.add('text-ok'); }
        else { box.textContent = t('gsi.flag_not_set'); box.classList.add('text-warn'); }
        $('gsi-flag-apply').disabled = !!s.allSet || !s.accounts.some(a => a.hasBlock);
    }
    $('gsi-launch-dota').onclick = () => { api.dotaLaunch(); $('gsi-flag-msg').textContent = t('gsi.launch_note'); };
    $('gsi-flag-apply').onclick = async () => {
        const r = await api.steamApply();
        const msg = $('gsi-flag-msg');
        msg.className = 'text-2xs ' + (r.ok ? 'text-ok' : 'text-bad');
        msg.textContent = r.ok ? t('gsi.flag_applied') : t(r.error === 'steam_running' ? 'gsi.flag_steam_running' : 'gsi.flag_failed');
        renderGsiFlag();
    };
    $('gsi-banner-launch').onclick = () => api.dotaLaunch();
    $('gsi-setup-install').onclick = () => renderGsiSetup('install');
    $('gsi-setup-remove').onclick = () => renderGsiSetup('remove');
    // Thu mẫu (mặc định tắt): ảnh dải trên cùng màn hình + dữ liệu GSI của trận thật → căn nhận diện hero / chế độ chơi
    $('samples-enabled').onchange = e => saveSettings({ collectScreenSamples: e.target.checked });
    $('samples-open').onclick = () => api.openSamples();
    $('detect-enabled').onchange = e => saveSettings({ heroDetect: e.target.checked });
    $('detect-auto').onchange = e => saveSettings({ detectAuto: e.target.checked });
    $('detect-cleanup').onchange = e => saveSettings({ detectCleanup: e.target.checked });
    $('btn-draft-detect').onclick = async () => {
        const r = await api.detectFile();
        if (r.ok) $('draft-hint').textContent = t('detect.result', { n: r.n });
        else if (r.reason !== 'canceled') $('draft-hint').textContent = t({ blank: 'detect.fail_blank', bad_image: 'detect.fail_bad_image', no_templates: 'detect.fail_no_templates', calibrate: 'detect.fail_calibrate' }[r.reason] || 'detect.fail_error');
    };

    // ---------- Cập nhật app (GitHub Releases) ----------
    let updateBar = null;
    function renderUpdate(st) {
        if (!st) return;
        const s = $('update-status');
        const show = (id, on) => $(id).classList.toggle('hidden', !on);
        const msg = {
            dev: st.message, idle: t('update.version', { v: st.version }), checking: t('update.checking'),
            none: t('update.none', { v: st.version }), available: t('update.available', { latest: st.latest, v: st.version }),
            downloading: t('update.downloading', { p: st.percent || 0 }), ready: t('update.ready', { latest: st.latest }),
            error: st.message || t('update.error'),
        }[st.status] || '';
        s.textContent = msg;
        show('update-download', st.status === 'available');
        show('update-install', st.status === 'ready');
        show('update-progress', st.status === 'downloading');
        $('update-bar').style.width = (st.percent || 0) + '%';
        if (st.data) $('update-data').textContent = st.data.ok ? t('update.data', { patch: st.data.patch, build: st.data.build, date: st.data.versionDate }) + (st.data.verified && st.data.verified.length ? ' · ' + st.data.verified.join(' · ') : '') : st.data.reason;
        $('update-check').disabled = st.status === 'dev' || st.status === 'checking' || st.status === 'downloading';
        // thanh báo trên cùng khi có bản mới
        if ((st.status === 'available' || st.status === 'ready') && !updateBar) {
            updateBar = el('div', 'mx-4 mt-3 rounded-xl border border-accent/40 bg-accent/10 px-4 py-2.5 text-xs flex items-center gap-3');
            updateBar.appendChild(el('div', 'flex-1', t('update.bar', { latest: st.latest })));
            const view = el('button', 'btn h-7', t('common.view'));
            view.onclick = () => { updateBar.remove(); updateBar = null; openScreenModal('hudcfg', 'data'); };
            updateBar.appendChild(view);
            document.querySelector('main').prepend(updateBar);
        }
    }
    // Dữ liệu soạn sẵn đồng bộ từ repo GitHub (data-sync): bản đang dùng, bản mới, tải, mở lại để áp dụng
    function renderDataSync(st) {
        if (!st) return;
        const show = (id, on) => $(id).classList.toggle('hidden', !on);
        const using = st.version ? t('datasync.using', { v: st.version, patch: st.patch || '?' }) : t('datasync.bundled');
        const err = st.error ? (st.error.key ? t(st.error.key) : st.error.text) : t('datasync.error');
        let msg = {
            idle: using, checking: t('datasync.checking'), none: t('datasync.none') + ' · ' + using,
            available: t('datasync.available', { latest: st.latest, n: st.changed || 0 }),
            downloading: t('datasync.downloading', { p: st.percent || 0 }),
            ready: t('datasync.ready', { v: st.staged || st.latest }), error: err,
            // repo chưa có dữ liệu trên GitHub: chỉ là thông tin, vẫn dùng dữ liệu đang có
            not_configured: t('datasync.not_configured') + ' · ' + using,
        }[st.status] || using;
        if (st.applied && st.status !== 'ready') msg = t('datasync.applied', { v: st.applied }) + ' · ' + msg;
        if (st.resetPending) msg = t('datasync.reset_done');
        $('datasync-status').textContent = msg;
        show('datasync-progress', st.status === 'downloading');
        $('datasync-bar').style.width = (st.percent || 0) + '%';
        show('datasync-download', st.status === 'available');
        show('datasync-restart', st.status === 'ready' || !!st.resetPending);
        show('datasync-reset', !!st.version && !st.resetPending);
        $('datasync-check').disabled = st.status === 'checking' || st.status === 'downloading';
    }
    $('datasync-check').onclick = () => api.dataSyncCheck().then(renderDataSync);
    // Cấu hình từ xa (config/app.json trên GitHub): 1 dòng thông tin nhẹ, KHÔNG báo lỗi đỏ khi chưa có
    function renderRemoteCfg(st) {
        const box = $('remote-cfg-status');
        if (!box || !st) return;
        box.textContent = t('remote.label') + ': ' + (st.message || '');
        box.classList.toggle('text-warn', st.status === 'invalid' || st.status === 'error');
    }
    if (api.remoteConfig) api.remoteConfig().then(renderRemoteCfg).catch(() => {});
    if (api.onConfigChanged) api.onConfigChanged(renderRemoteCfg);
    // Gói log lỗi
    const logStatus = (text, warn) => { const b = $('log-status'); if (b) { b.textContent = text; b.classList.toggle('text-warn', !!warn); } };
    if ($('log-bundle')) $('log-bundle').onclick = async () => {
        logStatus(t('logs.working'));
        const r = await api.logBundle({ w: screen.width, h: screen.height, dpr: window.devicePixelRatio, inner: [innerWidth, innerHeight], lang: window.i18nLang, ua: navigator.userAgent });
        if (r && r.ok) { logStatus(t('logs.done', { path: r.path })); $('log-upload').classList.remove('hidden'); }
        else logStatus(t('logs.fail') + (r && r.error ? ' (' + r.error + ')' : ''), true);
    };
    if ($('log-open')) $('log-open').onclick = () => api.logOpenFolder();
    if ($('log-upload')) $('log-upload').onclick = async () => {
        logStatus(t('logs.uploading'));
        const r = await api.logUpload();
        const key = r && r.ok ? 'logs.uploaded' : ({ unsupported: 'logs.unsupported', offline: 'logs.offline', missing: 'logs.missing', too_large: 'logs.too_large' }[r && r.reason] || 'logs.upload_fail');
        logStatus(t(key), !(r && r.ok) && r && r.reason !== 'unsupported');
    };
    $('datasync-download').onclick = () => api.dataSyncDownload().then(renderDataSync);
    $('datasync-restart').onclick = async () => { const r = await api.dataSyncRestart(); if (r && !r.ok) $('datasync-status').textContent = r.error; };
    $('datasync-reset').onclick = () => api.dataSyncReset().then(renderDataSync);
    $('update-check').onclick = () => api.updateCheck().then(renderUpdate);
    $('update-download').onclick = () => api.updateDownload().then(renderUpdate);
    $('update-install').onclick = async () => { const r = await api.updateInstall(); if (r && !r.ok) $('update-status').textContent = r.error; };

    // Dota vừa lên patch: app đã tự xoá cache số liệu; nhắc xem lại phần soạn tay (tips, combo, mốc giờ)
    function showPatchNotice() {
        const p = state.settings.patchNotice;
        if (!p || state.settings.patchNoticeSeen === p.to) return;
        const bar = el('div', 'mx-4 mt-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-2.5 text-xs flex items-center gap-3');
        bar.appendChild(el('div', 'flex-1', t('patch.notice', { to: p.to, from: p.from })));
        const ok = el('button', 'btn h-7', t('common.got_it'));
        ok.onclick = () => { saveSettings({ patchNoticeSeen: p.to }); bar.remove(); };
        bar.appendChild(ok);
        document.querySelector('main').prepend(bar);
    }

    // Tips đầy đủ ở màn Lên đồ: tab theo trình độ (mặc định = trình độ đã chọn), nhóm theo giai đoạn trận
    let tipsTab = null;
    async function renderTips(h) {
        const box = $('tips-box');
        const data = (await api.tips(h.key)) || {};
        if (state.heroId !== h.id) return;
        const all = [...((data.hero && data.hero.tips) || []).map(tip => ({ ...tip, own: true })), ...((data.general && data.general.tips) || [])];
        box.innerHTML = '';
        box.classList.toggle('hidden', !all.length);
        box.classList.toggle('flex', !!all.length);
        if (!all.length) return;
        const level = tipsTab || state.settings.tipLevel || 'beginner';
        const head = el('div', 'flex items-center gap-2 flex-wrap');
        head.appendChild(el('span', 'section-title', t('tips.title', { hero: h.name })));
        const tabs = el('div', 'ml-auto flex gap-1.5');
        data.levels.forEach(lv => {
            const n = all.filter(tip => tip.level === lv).length;
            const chip = el('button', 'chip' + (lv === level ? ' on' : ''), `${data.levelLabel[lv]} · ${n}`);
            chip.onclick = () => { tipsTab = lv; renderTips(h); };
            tabs.appendChild(chip);
        });
        head.appendChild(tabs);
        box.appendChild(head);
        const list = all.filter(tip => tip.level === level);
        data.phases.forEach(ph => {
            const rows = list.filter(tip => tip.phase === ph);
            if (!rows.length) return;
            const sec = el('div', 'flex flex-col gap-1');
            sec.appendChild(el('div', 'text-2xs font-semibold text-muted', data.phaseLabel[ph]));
            const ul = el('ul', 'list-disc pl-5 flex flex-col gap-1 text-sm');
            rows.forEach(tip => {
                const li = el('li', tip.own ? '' : 'text-muted', tip.text);
                if (!tip.own) li.title = t('tips.general_tip');
                ul.appendChild(li);
            });
            sec.appendChild(ul);
            box.appendChild(sec);
        });
        if (!list.length) box.appendChild(el('div', 'text-xs text-dim', t('tips.none_level')));
        const src = data.hero && data.hero.source;
        const foot = el('div', 'text-3xs text-dim');
        foot.textContent = !src ? t('tips.no_hero_tips')
            : src.url ? t('tips.source_translated', { name: src.name, license: src.license })
            : t('tips.source', { name: src.name });
        if (src && src.url) {
            const a = el('button', 'underline ml-1', t('tips.open_source'));
            a.onclick = () => api.openExternal(src.url);
            foot.appendChild(a);
        }
        box.appendChild(foot);
    }

    // Bam the mode = chon mode + vao Draft luon; panel phai bat tab Hot pick (goi y chon tuong)
    document.querySelectorAll('.mode-card').forEach(c => {
        c.onclick = () => saveSettings({ mode: c.dataset.mode }).then(() => {
            renderModeScreen();
            go('draft');
            if (window.DotaRightTab) window.DotaRightTab('hot');
        });
    });
    $('hot-mode-chip').onclick = () => go('mode');

    // Onboarding (onboarding.js) lưu settings trực tiếp -> gọi hàm này để màn chính đồng bộ lại (mode, theme, hot pick…)
    window.DotaReloadSettings = async () => {
        state.settings = await api.getSettings();
        state.hot = [];
        try { renderModeScreen(); } catch { /* chưa dựng xong */ }
        try { applyTheme(); } catch { /* chưa dựng xong */ }
        try { if (rightOrder === 'hot') applyHeroOrder(); } catch { /* bỏ qua */ }
        return state.settings;
    };
    async function saveSettings(patch) {
        state.settings = await api.saveSettings(patch);
        if ('mode' in patch || 'bracket' in patch || 'role' in patch) { state.hot = []; if (rightOrder === 'hot') applyHeroOrder(); }
        if ('bracket' in patch) loadDamageProfiles();
        return state.settings;
    }
    const modeLabel = () => state.settings.mode === 'turbo' ? 'Turbo' : state.settings.mode === 'demo' ? 'Demo' : `Rank · ${BRACKETS[state.settings.bracket - 1]}`;

    // ---------- S1 hot pick ----------
    async function loadHot() {
        const { mode, bracket, role } = state.settings;
        state.hot = await api.hotPicks({ mode, bracket, role });
    }
    // Demo (thử tướng): KHÔNG có số liệu — liệt kê mọi hero theo bảng chữ cái, bấm là vào Hero & Guide.
    function renderDemoPicker() {
        const grid = $('hot-grid');
        const allowed = new Set(matchHero($('hot-search').value).map(h => h.id));
        const sig = JSON.stringify(['demo', window.i18nLang, state.imgBase, state.imgVer || 0, [...allowed]]);
        if (grid.dataset.sig === sig) return;
        grid.dataset.sig = sig;
        grid.innerHTML = '';
        [...state.heroes].sort((a, b) => a.name.localeCompare(b.name)).forEach(h => {
            if (!allowed.has(h.id)) return;
            const tile = el('div', 'hero-tile');
            tile.appendChild(imgOrText(heroImg(h), h.name));
            const meta = el('div', 'meta');
            meta.appendChild(el('div', 'name', h.name));
            tile.appendChild(meta);
            tile.title = h.roles.join(' · ');
            tile.onclick = () => openHero(h.id);
            grid.appendChild(tile);
        });
    }
    async function renderHot() {
        if (!state.settings.mode) return go('mode');
        window.DotaShared.setText($('hot-mode-text'), modeLabel());
        const demo = state.settings.mode === 'demo';
        $('role-chips-s1').classList.toggle('hidden', demo);
        $('data-age').classList.toggle('hidden', demo);
        window.DotaShared.setText($('hot-note'), t(demo ? 'mode.demo_note' : 'index.bam_vao_hero_de_xem_cach'));
        if (demo) return renderDemoPicker();
        renderRoleChips('role-chips-s1', () => go('hot'));
        if (!state.hot.length) await loadHot();
        const q = $('hot-search').value;
        const allowed = new Set(matchHero(q).map(h => h.id));
        const grid = $('hot-grid');
        // cùng số liệu + cùng bộ lọc + cùng ngôn ngữ -> giữ nguyên lưới (không vẽ lại mỗi lần vào màn)
        const sig = JSON.stringify(['hot', window.i18nLang, state.imgBase, state.imgVer || 0, [...allowed], state.hot.map(r => [r.id, r.winrate, r.pickrate, r.picks])]);
        if (grid.dataset.sig !== sig) {
        grid.dataset.sig = sig;
        grid.innerHTML = '';
        state.hot.forEach((r, i) => {
            if (!allowed.has(r.id)) return;
            const h = state.byId[r.id];
            const tile = el('div', 'hero-tile');
            tile.appendChild(imgOrText(heroImg(h), h.name));
            tile.appendChild(el('span', 'rank', '#' + (i + 1)));
            const meta = el('div', 'meta');
            meta.appendChild(el('div', 'name', h.name));
            const nums = el('div', 'nums');
            const wr = el('span', r.winrate >= 0.52 ? 'good' : r.winrate < 0.48 ? 'bad' : '', t('hot.win', { pct: pct(r.winrate) }));
            nums.append(wr, el('span', '', 'Pick ' + pct(r.pickrate)));
            meta.appendChild(nums);
            tile.appendChild(meta);
            tile.title = t('hot.tile_tip', { name: h.name, n: num(r.picks) });
            tile.onclick = () => openHero(h.id);
            grid.appendChild(tile);
        });
        }
        const age = state.core.statsSavedAt ? Math.round((Date.now() - state.core.statsSavedAt) / 3600000) : null;
        window.DotaShared.setText($('data-age'), age === null ? '' : t('hot.data_age', { age: age < 1 ? t('time.just_now') : t('time.hours_ago', { n: age }) }));
    }
    $('hot-search').addEventListener('input', () => renderHot());

    // ---------- S2 draft ----------
    window.addEventListener('i18n-changed', () => { if (state.draft) renderSlots(); });   // tiêu đề "Đội mình n/5" có biến
    function renderSlots() {
        const d = state.draft;
        ['allies', 'enemies'].forEach(side => {
            const box = $(side === 'allies' ? 'ally-slots' : 'enemy-slots');
            // ô không đổi (cùng hero, ô đang chọn, vị trí, ngôn ngữ) -> giữ nguyên, không vẽ lại khi vào lại màn Draft
            const sig = JSON.stringify([d[side], d.active, d.mySlot, d.pos[side], state.pickEnemy, window.i18nLang, state.imgVer || 0]);
            if (box.dataset.sig === sig) return;
            box.dataset.sig = sig;
            box.innerHTML = '';
            d[side].forEach((id, idx) => {
                const active = !!d.active && d.active.side === side && d.active.idx === idx;
                const slot = el('div', 'slot' + (id ? ' filled' : '') + (active ? ' active' : ''));
                if (id) {
                    slot.appendChild(imgOrText(heroImg(state.byId[id]), state.byId[id].name));
                    slot.appendChild(el('span', 'slot-name', state.byId[id].name));   // tên hero trên ô (không chỉ có ảnh)
                    slot.title = state.byId[id].name;
                    const rm = el('button', 'rm');
                    rm.innerHTML = window.icon('x');
                    rm.title = t('draft.remove_hero');
                    rm.onclick = e => { e.stopPropagation(); d[side][idx] = null; d.active = { side, idx }; renderDraft(); refreshSuggestions(); };
                    slot.appendChild(rm);
                } else {
                    slot.innerHTML = window.icon('plus');
                }
                if (side === 'allies' && idx === d.mySlot) slot.appendChild(el('span', 'you', 'Anh'));
                // vị trí 1–5 của ô (anh tự chỉnh): bấm để đổi, trùng vị trí thì hai ô đổi chỗ cho nhau
                const pb = el('button', 'pos', 'P' + d.pos[side][idx]);
                pb.title = t('draft.pos_tip');
                pb.onclick = e => { e.stopPropagation(); setSlotPos(side, idx, d.pos[side][idx] % 5 + 1); };
                slot.appendChild(pb);
                slot.onclick = () => {
                    // Ô địch đã có hero: bấm lần nữa khi đang bật "Chọn cho địch" thì bỏ hero ra (toggle)
                    if (side === 'enemies' && id && state.pickEnemy) {
                        d.enemies[idx] = null;
                        d.active = { side: 'enemies', idx };
                        renderDraft(); refreshSuggestions();
                        return;
                    }
                    d.active = { side, idx };
                    renderDraft();
                    $('draft-search').focus();
                };
                box.appendChild(slot);
            });
        });
        // Tiêu đề 2 đội: số hero đã chọn / 5
        [['allies', 'draft.ally_top'], ['enemies', 'draft.enemy_top']].forEach(([side, k]) => {
            const lab = document.querySelector('[data-i18n="' + k + '"]');
            if (lab) window.DotaShared.setText(lab, t(k, { n: d[side].filter(Boolean).length }));
        });
        const a = d.active;
        window.DotaShared.setText($('draft-hint'), a ? t('draft.hint', { side: a.side === 'allies' ? t('draft.side_allies') : t('draft.side_enemies'), slot: a.idx + 1 }) : '');
    }
    function setSlotPos(side, idx, p) {
        const arr = state.draft.pos[side];
        const other = arr.findIndex((x, i) => i !== idx && x === p);
        if (other >= 0) arr[other] = arr[idx];
        arr[idx] = p;
        renderSlots();
        refreshSuggestions();
    }
    let syncing = false;
    // Chi doc dung json cua 10 hero trong tran; doi tran / tran xong thi bo cache
    let heroCacheSig = '';
    function syncHeroCache() {
        if (!api.heroPrefetch) return;
        const ids = [...state.draft.allies, ...state.draft.enemies].filter(Boolean).sort((a, b) => a - b);
        const sig = ids.join(',');
        if (sig === heroCacheSig) return;
        heroCacheSig = sig;
        if (ids.length) api.heroPrefetch(ids);
        else if (api.heroCacheClear) api.heroCacheClear();
    }
    function pushSession() {
        if (syncing) return;
        api.updateSession({ allies: state.draft.allies, enemies: state.draft.enemies });
        syncHeroCache();
    }
    api.onSession(st => {
        const same = JSON.stringify(st.allies) === JSON.stringify(state.draft.allies) && JSON.stringify(st.enemies) === JSON.stringify(state.draft.enemies);
        if (same && JSON.stringify(st.laneEnemies || []) === JSON.stringify(coach.laneManual || [])) return; // tin dội ngược của chính mình
        syncing = true;
        state.draft.allies = [...st.allies];
        state.draft.enemies = [...st.enemies];
        coach.laneManual = st.laneEnemies.length ? [...st.laneEnemies] : null;
        if (state.screen === 'draft') renderDraft();
        if (state.screen === 'live') renderLive();
        syncing = false;
        syncHeroCache();
    });
    // Draft: phần nhỏ (ô slot, đánh dấu ô hero đã chọn) cập nhật TẠI CHỖ ngay; phần nặng
    // (card counter, sát thương đội địch, lưới chọn hero bên trái) gom lại chạy sau ~150ms.
    function renderDraft() {
        renderSlots();
        renderHeroList();          // chỉ dựng lại khi ô lọc đổi; hero đã chọn KHÔNG bị bỏ khỏi lưới nữa
        syncTakenCells();
        pushSession();
        updateCounterTab();
        scheduleDraftHeavy();
    }
    let draftHeavyTimer = 0;
    function scheduleDraftHeavy() {
        clearTimeout(draftHeavyTimer);
        draftHeavyTimer = setTimeout(() => { renderCounterCards(); renderDraftDamage(); renderDraftGrid(); }, 150);
    }
    let sugTimer = 0;
    function refreshSuggestionsSoon() { clearTimeout(sugTimer); sugTimer = setTimeout(refreshSuggestions, 150); }
    // Đánh dấu ô hero ở panel phải theo Draft: đã chọn = mờ + huy hiệu phe/số ô, vẫn bấm được (bấm lại = bỏ chọn).
    // Chỉ đổi class/thuộc tính của đúng ô cần đổi — không dựng lại lưới, không nạp lại ảnh.
    function syncTakenCells() {
        const box = $('hero-list');
        if (!box) return;
        const d = state.draft, map = new Map();
        d.allies.forEach((id, i) => { if (id) map.set(String(id), { side: 'ally', i }); });
        d.enemies.forEach((id, i) => { if (id) map.set(String(id), { side: 'enemy', i }); });
        box.querySelectorAll('.rp-cell').forEach(c => markTaken(c, map.get(c.dataset.id)));
    }
    function markTaken(c, m) {
        const now = m ? m.side + ':' + (m.i + 1) : '';
        if ((c.dataset.picked || '') === now) return;
        c.dataset.picked = now;
        c.classList.toggle('is-picked', !!m);
        c.classList.toggle('pk-ally', !!m && m.side === 'ally');
        c.classList.toggle('pk-enemy', !!m && m.side === 'enemy');
        let tag = c.querySelector('.rp-pick');
        if (m) {
            if (!tag) { tag = el('span', 'rp-pick'); c.appendChild(tag); }
            tag.textContent = t(m.side === 'ally' ? 'rp.pick_ally' : 'rp.pick_enemy', { n: m.i + 1 });
        } else if (tag) tag.remove();
    }
    // Bấm ô hero ở Draft: chưa chọn → điền vào ô Draft; đã chọn → bỏ khỏi ô Draft (toggle)
    function togglePick(id) {
        const d = state.draft;
        for (const side of ['enemies', 'allies']) {
            const idx = d[side].indexOf(id);
            if (idx >= 0) {
                d[side][idx] = null;
                d.active = { side, idx };
                renderDraft();
                refreshSuggestionsSoon();
                return;
            }
        }
        placeHero(id);
    }
    function renderDraftGrid() {
        const taken = new Set([...state.draft.allies, ...state.draft.enemies].filter(Boolean));
        const grid = $('draft-grid');
        if (!grid) return;
        if (grid.offsetParent === null) { grid.dataset.stale = '1'; return; }  // đang ẩn: khỏi dựng 127 ô vô ích
        delete grid.dataset.stale;
        grid.innerHTML = '';
        matchHero($('draft-search').value).forEach(h => {
            const tile = el('div', 'hero-tile' + (taken.has(h.id) ? ' taken' : ''));
            tile.appendChild(imgOrText(heroImg(h), h.name));
            tile.appendChild(el('div', 'meta name draft-name', h.name));
            tile.onclick = () => placeHero(h.id);
            grid.appendChild(tile);
        });
    }
    // 5 o duoi: goi y counter theo tung tuong dich da pick
    let counterCache = { key: '', data: {} };
    async function renderCounterCards() {
        const box = $('counter-cards');
        if (!box) return;
        const enemies = state.draft.enemies.filter(Boolean);
        const key = enemies.join(',') + '|' + (state.settings.bracket || 3);
        if (key !== counterCache.key) {
            counterCache = { key, data: {} };
            if (enemies.length) {
                try { counterCache.data = (await api.draftCounters(enemies)) || {}; }
                catch { counterCache.data = {}; }
            }
        }
        if (key !== counterCache.key) return; // da doi trong luc cho
        const csig = JSON.stringify([key, state.draft.enemies, window.i18nLang, state.imgVer || 0, counterCache.data]);
        if (box.dataset.sig === csig) return; // cùng dữ liệu -> không vẽ lại 5 ô counter
        box.dataset.sig = csig;
        box.innerHTML = '';
        // Chỉ vẽ ô của hero địch đã pick; chưa pick ai thì một dòng nhắc, không để 5 khung rỗng
        const filled = state.draft.enemies.map((id, i) => ({ id, i })).filter(x => x.id);
        if (!filled.length) {
            box.appendChild(el('div', 'panel p-3 text-3xs text-dim', t('draft.counter_empty')));
            return;
        }
        for (const { id, i } of filled) {
            const cell = el('div', 'panel p-2 flex flex-col gap-1 min-h-[92px]');
            if (id && state.byId[id]) {
                const h = state.byId[id];
                const head = el('div', 'flex items-center gap-1.5 min-w-0');
                head.appendChild(imgOrText(heroImg(h), h.name, 'w-9 rounded'));
                head.appendChild(el('div', 'text-2xs font-semibold truncate', h.name));
                cell.appendChild(head);
                const rows = counterCache.data[id] || [];
                if (!rows.length) {
                    cell.appendChild(el('div', 'text-3xs text-dim', t('draft.counter_wait')));
                }
                rows.forEach(r => {
                    const c = state.byId[r.id];
                    if (!c) return;
                    const line = el('button', 'flex items-center gap-1.5 min-w-0 text-left');
                    line.title = t('draft.pick_me');
                    line.appendChild(imgOrText(heroImg(c), c.name, 'w-9 rounded'));
                    const txt = el('div', 'min-w-0 flex-1');
                    txt.appendChild(el('div', 'text-2xs truncate', c.name));
                    const sign = r.delta >= 0 ? '+' : '';
                    txt.appendChild(el('div', 'text-3xs tabular-nums ' + (r.delta >= 0 ? 'text-good' : 'text-bad'),
                        sign + (r.delta * 100).toFixed(1) + '%'));
                    line.appendChild(txt);
                    line.onclick = () => openHeroGuide(c.id);
                    cell.appendChild(line);
                });
            }
            box.appendChild(cell);
        }
    }

    // Danh sach hero ben phai: bam de xem, bat "Chon cho dich" thi dien luon vao o dich
    // Ve tung dot (36 hero) de khong chan giao dien khi mo app / doi bo loc
    let heroListKey = '';
    let heroListRun = 0;
    let heroCellsKey = '';        // bộ hero đã dựng ô (đổi khi dữ liệu thêm/bớt hero mới dựng lại)
    let heroShow = new Set();     // id hero khớp ô lọc hiện tại
    // Lọc hero: chỉ bật/tắt class .rp-off trên ô có sẵn — không xoá/tạo ô, không nạp lại ảnh.
    function applyHeroFilter(box) {
        const shown = [];
        box.querySelectorAll('button.rp-cell').forEach(b => {
            const off = !heroShow.has(Number(b.dataset.id));
            if (b.classList.contains('rp-off') !== off) { b.classList.toggle('rp-off', off); if (!off) shown.push(b); }
        });
        if (shown.length) fitHeroNames(box, true);
        if (heroView === 'detail' && $('hero-expand')) {
            const cur = heroButton(state.heroId);
            if (!cur || cur.classList.contains('rp-off')) closeHeroExpand();   // hero đang mở không còn trong kết quả lọc
            else placeHeroExpand($('hero-expand'), cur);
        }
    }
    // Bam hero chi dien vao Draft khi dang o man Draft VA da bat "Chon cho dich";
    // con lai moi lan bam la xem thong tin hero do (khong tu dien vao o dang cho).
    const clickGoesToDraft = () => state.screen === 'draft' && !!state.pickEnemy;
    function renderHeroList() {
        const box = $('hero-list');
        if (!box || !state.heroes || !state.heroes.length) return;
        const inp = $('hero-filter');
        const q = inp ? inp.value.trim() : '';
        const takenSet = new Set([...state.draft.enemies, ...state.draft.allies].filter(Boolean));
        let hits0 = q ? matchHero(q) : state.heroes;   // giữ cả hero đã chọn trong Draft (đánh dấu tại chỗ bằng syncTakenCells)
        if (evMode()) hits0 = hits0.filter(h => ev.byHero.has(h.id));   // tab Event: chỉ hero của event
        void takenSet;
        // ô phụ (hero event app chưa có): khớp ô lọc theo tên
        const qq = q.toLowerCase();
        const extraHits = evMode() ? ev.extra.filter(id => { const h = ev.byHero.get(id); return !qq || String(h.name).toLowerCase().includes(qq) || String(h.key).includes(qq.replace(/\s+/g, '_')); }) : [];
        const key = (evMode() ? 'ev:' : '') + hits0.map(h => h.id).concat(extraHits).join(',');
        const allKey = state.heroes.map(h => h.id).join(',');
        if (key === heroListKey && allKey === heroCellsKey) return;
        heroListKey = key;
        heroShow = new Set(hits0.map(h => h.id).concat(extraHits));
        if (allKey === heroCellsKey && box.querySelector('button.rp-cell')) { ensureEventCells(box); applyHeroFilter(box); return; }
        heroCellsKey = allKey;
        const hits = orderedHeroes(state.heroes);   // dựng đủ mọi hero 1 lần; ô không khớp lọc chỉ ẩn
        // Dang mo chi tiet trong luoi: dua #hero-pane ve nha tam truoc khi xoa luoi,
        // ve xong thi mo lai dung hero do (neu con trong ket qua loc).
        let reopen = heroView === 'detail' ? state.heroId : null;
        if (reopen != null) closeHeroExpand(true);
        const run = ++heroListRun;
        window.__boot = window.__boot || {};
        if (window.__boot.right === undefined) window.__boot.right = Math.round(performance.now());
        box.innerHTML = '';
        const CHUNK = 36;
        let i = 0;
        const add = () => {
            if (run !== heroListRun) return;
            const end = Math.min(i + CHUNK, hits.length);
            const frag = document.createDocumentFragment();
            for (; i < end; i++) {
                const h = hits[i];
                const b = el('button', 'flex flex-col items-center gap-0.5 p-0.5 rounded hover:bg-hover min-w-0');
                b.title = h.name;
                b.dataset.id = h.id;
                b.className = 'rp-cell' + (heroShow.has(h.id) ? '' : ' rp-off');
                b.style.order = String(i * 2);      // thứ tự hiển thị = CSS order (đổi tab chỉ đổi số này, không di chuyển node)
                b.appendChild(imgOrText(heroImg(h), h.name));
                b.appendChild(el('span', 'rp-name', h.name));
                decorateCell(b);
                // Ở màn Draft: nút nhỏ "xem" (hiện khi rê chuột) để mở chi tiết mà không điền vào Draft
                const info = el('span', 'rp-info');
                info.innerHTML = window.icon('eye');
                info.title = t('rp.view_detail');
                info.onclick = e => { e.stopPropagation(); openHeroGuide(h.id); };
                b.appendChild(info);
                b.onclick = () => {
                    // Màn Draft + bật "Chọn cho địch": bấm hero = điền vào ô Draft, bấm lại = bỏ (toggle);
                    // còn lại bấm hero = mở thông tin hero tại chỗ.
                    if (clickGoesToDraft()) { togglePick(h.id); return; }
                    // tab Event: thẻ hero event (skill / augment / souvenir / đồ của event) thay cho chi tiết thường
                    if (evMode() && ev.byHero.has(h.id)) { openEventHero(h.id); return; }
                    // Đang xem đúng hero này: bấm lại card = đóng chi tiết
                    if (heroView === 'detail' && state.heroId === h.id && $('hero-expand')) { closeHeroExpand(); return; }
                    openHeroGuide(h.id);
                };
                frag.appendChild(b);
            }
            box.appendChild(frag);
            syncTakenCells();
            if (reopen != null) {
                const want = reopen; reopen = null;
                const b2 = heroButton(want);
                if (b2) openHeroExpand(want, b2);
            }
            fitHeroNames(box, true);
            if (i < hits.length) setTimeout(add, 0);
            else {
                if (reopen != null) closeHeroExpand();   // hero dang mo khong con trong ket qua loc
                ensureEventCells(box);                   // ô phụ hero event (xoá cùng lưới khi dựng lại)
                applyHeroFilter(box);                    // ô lọc có thể đã đổi trong lúc đang dựng
            }
        };
        add();
    }
    // Tên hero dài (Ancient Apparition, Bounty Hunter…): co chữ cho vừa thanh tên thay vì cắt "…" (tối thiểu ~10px).
    // onlyNew = true: chỉ đo các tên chưa đo (ô mới hiện sau khi lọc) — không đụng ô đã vừa.
    function fitHeroNames(root, onlyNew) {
        const names = [...(root || document).querySelectorAll('.rp-cell .rp-name')].filter(n => n.offsetParent && (!onlyNew || !n.dataset.fit));
        const todo = [];
        names.forEach(n => { if (n.style.fontSize) n.style.fontSize = ''; });
        names.forEach(n => { if (n.clientWidth) n.dataset.fit = '1'; if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) todo.push([n, n.clientWidth / n.scrollWidth, parseFloat(getComputedStyle(n).fontSize)]); });
        todo.forEach(([n, k, fs]) => { n.style.fontSize = Math.max(10, Math.floor(fs * k * 0.97 * 10) / 10) + 'px'; });
    }
    (function watchHeroNames() {
        const box = $('hero-list');
        if (!box || !window.ResizeObserver) return;
        let w = 0, tm = 0;
        new ResizeObserver(es => {
            const nw = Math.round(es[0].contentRect.width);
            if (!nw || nw === w) return;      // pane bị ẩn (tab Item) → bề rộng 0: không đo lại
            w = nw; clearTimeout(tm);
            tm = setTimeout(() => requestAnimationFrame(() => fitHeroNames(box)), 120);
        }).observe(box);
    })();

    // Dien 1 hero vao o dich trong ke tiep
    function placeEnemyHero(id) {
        const d = state.draft;
        let idx = d.active && d.active.side === 'enemies' && !d.enemies[d.active.idx] ? d.active.idx : d.enemies.findIndex(x => !x);
        if (idx < 0) idx = 4;
        d.enemies[idx] = id;
        const next = d.enemies.findIndex(x => !x);
        d.active = next >= 0 ? { side: 'enemies', idx: next } : null;
        renderDraft();
        refreshSuggestions();
    }

    const pickBtn = $('btn-pick-enemy');
    if (pickBtn) pickBtn.onclick = () => {
        state.pickEnemy = !state.pickEnemy;
        { const pm = state.screen === 'draft' && state.pickEnemy; const dh = $('rp-draft-hint'); if (dh) dh.classList.toggle('hidden', !pm); const hl = $('hero-list'); if (hl) hl.classList.toggle('pick-mode', pm); }
        pickBtn.classList.toggle('on', !!state.pickEnemy);
        // Bat "Chon cho dich" thi phai thay luoi hero de bam
        if (state.pickEnemy && window.DotaHeroView) window.DotaHeroView('list');
        // Tat che do chon tuong -> man trai bao dang xem thong tin hero
        const note = $('draft-mode-note');
        if (note) note.classList.toggle('hidden', state.screen !== 'draft' || state.pickEnemy);
    };

    function placeHero(id) {
        const d = state.draft;
        if (!d.active) {
            const ei = d.enemies.findIndex(x => !x);
            d.active = ei >= 0 ? { side: 'enemies', idx: ei } : { side: 'allies', idx: d.allies.findIndex(x => !x) };
        }
        // O dang chon da co hero: quay ve o dich trong dau tien (khong ghi de)
        if (d.active && d[d.active.side][d.active.idx]) {
            const ei = d.enemies.findIndex(x => !x);
            if (ei >= 0) d.active = { side: 'enemies', idx: ei };
        }
        if (d.active.idx < 0) return;
        d[d.active.side][d.active.idx] = id;
        if (d.active.side === 'allies' && d.active.idx === d.mySlot) setMyHero(id, false);
        // tự nhảy sang ô trống kế tiếp cùng phe, hết thì sang phe kia
        const next = side => d[side].findIndex(x => !x);
        const sameIdx = next(d.active.side);
        const other = d.active.side === 'allies' ? 'enemies' : 'allies';
        d.active = sameIdx >= 0 ? { side: d.active.side, idx: sameIdx } : next(other) >= 0 ? { side: other, idx: next(other) } : null;
        $('draft-search').value = '';
        renderDraft();
        refreshSuggestionsSoon();
    }
    $('draft-search').addEventListener('input', renderDraft);
    $('draft-search').addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        const taken = new Set([...state.draft.allies, ...state.draft.enemies].filter(Boolean));
        const first = matchHero(e.target.value).find(h => !taken.has(h.id));
        if (first) placeHero(first.id);
    });
    $('btn-draft-clear').onclick = () => {
        state.draft.allies = [null, null, null, null, null];
        state.draft.enemies = [null, null, null, null, null];
        state.draft.active = { side: 'enemies', idx: 0 };
        state.draft.pos = { allies: [1, 2, 3, 4, 5], enemies: [1, 2, 3, 4, 5] };
        renderDraft();
        refreshSuggestions();
    };
    document.querySelectorAll('#sug-tabs [data-sug]').forEach(b => {
        b.onclick = () => {
            if (b.dataset.sug === 'combo') return;
            state.sugMode = b.dataset.sug;
            document.querySelectorAll('#sug-tabs [data-sug]').forEach(x => x.classList.toggle('on', x === b));
            refreshSuggestions();
        };
    });

    let sugToken = 0;
    // Ô phe mình cần gợi ý: ô đang chọn nếu còn trống, không thì ô trống đầu tiên; hết ô trống = đã đủ 5 → đánh giá đội hình
    function targetAllySlot() {
        const d = state.draft;
        if (d.active && d.active.side === 'allies' && !d.allies[d.active.idx]) return d.active.idx;
        return d.allies.findIndex(x => !x);
    }
    // Đánh giá đội hình theo luật (vai trò hero + vị trí anh đặt); không phải lời khuyên pick
    async function renderTeamReview() {
        if (!state.posShare) { try { state.posShare = await api.draftPositions(); } catch { state.posShare = {}; } }
        const d = state.draft;
        const allies = d.allies.map((id, i) => ({ id, pos: d.pos.allies[i], h: state.byId[id] })).filter(x => x.h);
        const enemies = d.enemies.map(id => state.byId[id]).filter(Boolean);
        const has = (hs, role) => hs.filter(h => h.roles.includes(role)).length;
        const out = [];
        allies.forEach(x => {
            const sh = (state.posShare[x.id] || {})[x.pos];
            if (sh != null && sh < 0.10) out.push(['bad', t('draft.rev.rare_pos', { name: x.h.name, pos: x.pos, pct: Math.round(sh * 100) })]);
        });
        const A = allies.map(x => x.h);
        const dis = has(A, 'Disabler');
        out.push([dis >= 2 ? 'good' : 'bad', t(dis >= 2 ? 'draft.rev.control_ok' : 'draft.rev.control_low', { n: dis })]);
        if (!has(A, 'Initiator')) out.push(['bad', t('draft.rev.no_init')]);
        if (!has(A, 'Durable')) out.push(['bad', t('draft.rev.no_tank')]);
        if (!allies.some(x => x.pos <= 2 && x.h.roles.includes('Carry')) && !allies.some(x => x.pos <= 3 && x.h.roles.includes('Nuker'))) out.push(['info', t('draft.rev.no_core')]);
        if (dmgState.profiles) {
            const s = teamDamage(allies.map(x => x.id)).share;
            const top = DMG_TYPES.slice().sort((a, b) => s[b.key] - s[a.key])[0];
            if (s[top.key] >= 0.7) out.push(['bad', t('draft.rev.one_dmg', { type: top.label, pct: Math.round(s[top.key] * 100) })]);
        }
        if (enemies.length) {
            const eDis = has(enemies, 'Disabler'), eEsc = has(enemies, 'Escape');
            if (eDis >= 3) out.push(['info', t('draft.rev.enemy_control', { n: eDis })]);
            if (eEsc >= 2) out.push(['info', t('draft.rev.enemy_escape', { n: eEsc })]);
        }
        const missing = d.enemies.filter(x => !x).length;
        if (missing) out.push(['info', t('draft.rev.enemy_missing', { n: missing })]);
        window.DotaShared.setText($('sug-title'), t('draft.rev.title'));
        $('sug-tabs').classList.add('hidden');
        window.DotaShared.setText($('sug-note'), t('draft.rev.note'));
        const list = $('sug-list');
        const mineId = d.allies[d.mySlot];
        const rsig = JSON.stringify(['rev', out, mineId, d.pos.allies[d.mySlot], window.i18nLang]);
        if (list.dataset.sig === rsig) return;
        list.dataset.sig = rsig;
        list.innerHTML = '';
        out.forEach(([tone, text]) => list.appendChild(el('div', 'rounded-lg bg-card border border-line p-2 mb-1.5 text-xs ' + (tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : 'text-muted'), text)));
        const mine = state.byId[d.allies[d.mySlot]];
        if (mine) {
            const b = el('button', 'btn-primary w-full mt-2');
            b.textContent = t('draft.rev.open_hero', { name: mine.name, pos: d.pos.allies[d.mySlot] });
            b.onclick = () => openHero(mine.id);
            list.appendChild(b);
        }
    }
    async function refreshSuggestions() {
        if (state.screen !== 'draft' || !state.settings.mode) return;
        const token = ++sugToken;
        const d = state.draft;
        const enemies = d.enemies.filter(Boolean);
        const note = $('sug-note');
        const slotIdx = targetAllySlot();
        if (slotIdx < 0) return renderTeamReview();
        const position = d.pos.allies[slotIdx];
        window.DotaShared.setText($('sug-title'), t('draft.sug_title_pos', { pos: position, slot: slotIdx + 1 }));
        $('sug-tabs').classList.remove('hidden');
        if (state.sugMode === 'counter' && !enemies.length) {
            window.DotaShared.setText(note, t('draft.need_enemy'));
            if ($('sug-list').firstChild) $('sug-list').innerHTML = '';
            $('sug-list').dataset.sig = '';
            return;
        }
        window.DotaShared.setText(note, state.sugMode === 'counter'
            ? t('draft.counter_note')
            : t('draft.meta_note', { mode: modeLabel() }));
        const { mode, bracket } = state.settings;
        const rows = (await api.draftSuggest({ allies: d.allies, enemies: d.enemies, bans: [], mode: state.sugMode, opts: { mode, bracket, position } })) || [];
        if (token !== sugToken) return;
        const list = $('sug-list');
        const ssig = JSON.stringify(['sug', rows, window.i18nLang, state.imgVer || 0]);
        if (list.dataset.sig === ssig) return; // cùng gợi ý -> không vẽ lại danh sách
        list.dataset.sig = ssig;
        list.innerHTML = '';
        if (!rows.length) list.appendChild(el('div', 'text-xs text-muted p-2', t('draft.no_matchups')));
        rows.forEach(r => {
            const h = state.byId[r.id];
            const row = el('div', 'sug-row');
            row.appendChild(imgOrText(heroImg(h), h.name));
            const body = el('div', 'min-w-0 flex-1');
            const top = el('div', 'flex justify-between gap-2');
            top.append(el('span', 'text-xs font-semibold truncate', h.name), el('span', 'text-3xs text-muted tabular-nums', t('hot.win', { pct: pct(r.meta.winrate) })));
            body.appendChild(top);
            if (r.counter) {
                r.counter.parts.slice(0, 2).forEach(p => {
                    const sign = p.delta >= 0 ? '+' : '';
                    body.appendChild(el('div', 'reason ' + (p.delta >= 0 ? 'good' : 'bad'),
                        t(p.delta >= 0 ? 'draft.counters' : 'draft.countered_by', { name: state.byId[p.enemyId].name, delta: `${sign}${(p.delta * 100).toFixed(1)}%`, n: p.games })));
                });
            } else {
                body.appendChild(el('div', 'reason', t('draft.pickrate', { pct: pct(r.meta.pickrate), n: num(r.meta.picks) })));
            }
            row.appendChild(body);
            row.title = t('draft.pick_me');
            row.onclick = () => {
                state.draft.allies[state.draft.mySlot] = r.id;
                setMyHero(r.id, true);
            };
            list.appendChild(row);
        });
    }


    // ---------- Cơ cấu sát thương đội (phép / vật lý / thuần) ----------
    // Màu = token --dmg-* (đã kiểm bằng validate_palette); luôn kèm chữ + % để không phụ thuộc màu.
    const DMG_TYPES = [
        { key: 'magical', get label() { return t('dmg.magical'); }, color: 'var(--dmg-magic)', ink: '#fff' },
        { key: 'physical', get label() { return t('dmg.physical'); }, color: 'var(--dmg-phys)', ink: '#fff' },
        { key: 'pure', get label() { return t('dmg.pure'); }, color: 'var(--dmg-pure)', ink: '#1b1406' },
    ];
    const dmgState = { profiles: null, source: 'estimate' };

    async function loadDamageProfiles() {
        const bracketKey = ['HERALD_GUARDIAN', 'HERALD_GUARDIAN', 'CRUSADER_ARCHON', 'CRUSADER_ARCHON', 'LEGEND_ANCIENT', 'LEGEND_ANCIENT', 'DIVINE_IMMORTAL', 'DIVINE_IMMORTAL'][(state.settings.bracket || 5) - 1];
        const r = (await api.damageProfiles({ bracket: bracketKey })) || { source: null, profiles: {} };
        dmgState.profiles = r.profiles;
        dmgState.source = r.source;
    }

    function teamDamage(ids) {
        const sum = { magical: 0, physical: 0, pure: 0 };
        const by = { magical: [], physical: [], pure: [] };
        ids.forEach(id => {
            const p = dmgState.profiles && dmgState.profiles[id];
            if (!p) return;
            DMG_TYPES.forEach(({ key }) => {
                const v = p.raw ? p.raw[key] : p.share[key] * 1000;
                sum[key] += v;
                by[key].push({ id, v });
            });
        });
        const total = sum.magical + sum.physical + sum.pure || 1;
        const share = {};
        DMG_TYPES.forEach(({ key }) => {
            share[key] = sum[key] / total;
            by[key].sort((a, b) => b.v - a.v);
        });
        return { share, by, total };
    }

    // Lời khuyên lên đồ cho người mới theo cơ cấu sát thương đội địch
    function damageAdvice(share) {
        const out = [];
        if (share.magical >= 0.45) out.push(['magical', t('dmg.adv_magical_title'), t('dmg.adv_magical')]);
        if (share.physical >= 0.5) out.push(['physical', t('dmg.adv_physical_title'), t('dmg.adv_physical')]);
        if (share.pure >= 0.18) out.push(['pure', t('dmg.adv_pure_title'), t('dmg.adv_pure')]);
        if (!out.length) out.push(['', t('dmg.adv_balanced_title'), t('dmg.adv_balanced')]);
        return out;
    }

    function damageBar(share, by, compact) {
        const bar = el('div', 'dmg-bar' + (compact ? ' h-4' : ''));
        DMG_TYPES.forEach(dt => {
            const pctVal = Math.round(share[dt.key] * 100);
            if (!pctVal) return;
            const seg = el('div', 'dmg-seg', share[dt.key] >= 0.14 ? `${dt.label} ${pctVal}%` : '');
            seg.style.width = (share[dt.key] * 100) + '%';
            seg.style.background = dt.color;
            seg.style.color = dt.ink;
            const top = (by[dt.key] || []).filter(x => x.v > 0).slice(0, 3).map(x => state.byId[x.id].name);
            seg.dataset.tip = `${dt.label}: ${pctVal}%` + (top.length ? t('dmg.most', { list: top.join(', ') }) : '');
            bar.appendChild(seg);
        });
        return bar;
    }

    function damageLegend(share) {
        const row = el('div', 'flex flex-wrap gap-x-3 gap-y-1 text-2xs text-muted');
        DMG_TYPES.forEach(dt => {
            const item = el('span', 'inline-flex items-center gap-1');
            const sw = el('span', 'dmg-swatch');
            sw.style.background = dt.color;
            item.append(sw, document.createTextNode(`${dt.label} ${Math.round(share[dt.key] * 100)}%`));
            row.appendChild(item);
        });
        return row;
    }

    // container: phần tử đích; ids: danh sách hero; opts: { title, advice, perHero }
    function renderDamage(container, ids, opts = {}) {
        container.innerHTML = '';
        ids = ids.filter(id => state.byId[id]);
        const head = el('div', 'flex items-center gap-2 mb-1.5');
        head.appendChild(el('span', 'section-title', opts.title || t('dmg.team')));
        head.appendChild(el('span', 'text-3xs text-dim ml-auto', dmgState.source === 'crawl' ? t('dmg.src_crawl') : t('dmg.src_estimate')));
        container.appendChild(head);
        if (!ids.length || !dmgState.profiles) {
            container.appendChild(el('div', 'text-2xs text-dim', opts.empty || t('dmg.no_hero')));
            return;
        }
        const { share, by } = teamDamage(ids);
        container.appendChild(damageBar(share, by, opts.compact));
        const legend = damageLegend(share);
        legend.classList.add('mt-1.5');
        container.appendChild(legend);
        if (opts.advice) {
            const box = el('div', 'flex flex-col gap-1.5 mt-2');
            damageAdvice(share).forEach(([key, title, text]) => {
                const dt = DMG_TYPES.find(x => x.key === key);
                const row = el('div', 'rounded-lg bg-card border border-line p-2 text-xs');
                const h = el('div', 'flex items-center gap-1.5 font-semibold');
                if (dt) { const sw = el('span', 'dmg-swatch'); sw.style.background = dt.color; h.appendChild(sw); }
                h.appendChild(document.createTextNode(title));
                row.append(h, el('div', 'text-2xs text-muted mt-0.5', text));
                box.appendChild(row);
            });
            container.appendChild(box);
        }
        if (opts.perHero) {
            const list = el('div', 'flex flex-col gap-1 mt-2');
            ids.forEach(id => {
                const p = dmgState.profiles[id];
                if (!p) return;
                const row = el('div', 'flex items-center gap-2 text-2xs');
                row.appendChild(el('span', 'w-28 truncate', state.byId[id].name));
                const mini = el('div', 'dmg-mini');
                DMG_TYPES.forEach(dt => {
                    if (!p.share[dt.key]) return;
                    const s = el('span', '');
                    s.style.width = (p.share[dt.key] * 100) + '%';
                    s.style.background = dt.color;
                    mini.appendChild(s);
                });
                row.appendChild(mini);
                row.appendChild(el('span', 'text-dim tabular-nums', DMG_TYPES.map(dt => `${dt.label} ${Math.round(p.share[dt.key] * 100)}%`).join(' · ')));
                list.appendChild(row);
            });
            container.appendChild(list);
        }
    }

    function renderDraftDamage() {
        const box = $('dmg-draft');
        const sig = JSON.stringify([state.draft.enemies, state.draft.allies, window.i18nLang]);
        if (box.dataset.sig === sig) return; // cùng đội hình -> giữ bảng sát thương, không vẽ lại
        box.dataset.sig = sig;
        box.innerHTML = '';
        const enemy = el('div', 'panel p-3');
        const ally = el('div', 'panel p-3');
        box.append(enemy, ally);
        renderDamage(enemy, state.draft.enemies.filter(Boolean), { title: t('dmg.enemy_team'), advice: true, empty: t('dmg.add_enemies') });
        renderDamage(ally, state.draft.allies.filter(Boolean), { title: t('dmg.ally_team'), empty: t('dmg.add_allies') });
    }

    // ---------- S3 hero + đồ ----------
    function setMyHero(id, open) {
        state.myHeroId = id;
        state.draft.allies[state.draft.mySlot] = id;
        api.updateSession({ myHero: id }); // hub mini / bảng chữ biết hero của anh khi chưa có GSI (trước đây luôn null)
        if (open) openHero(id);
    }
    // Mode Demo = chế độ tập luyện: bấm hero mở thẳng bài "Luyện hero"; các mode khác mở Hero & Guide như cũ
    // Mode Demo = chế độ tập luyện: bấm hero mở khối chi tiết ở panel phải, chọn sẵn tab "Luyện hero"
    async function openHero(id) {
        return openHeroGuide(id, state.settings.mode === 'demo' ? 'train' : 'guide');
    }
    window.DotaOpenHero = (id, o) => {
        // o.keep (Hỏi nhanh): hero này đang mở sẵn → chỉ đưa khung phải về tab hero, không tải / vẽ lại
        if (o && o.keep && state.heroId === id && state.build && state.buildState !== 'error') {
            if (window.DotaRightTab) window.DotaRightTab('hero');
            if (window.DotaHeroModal) window.DotaHeroModal.open();
            return;
        }
        return openHeroGuide(id);
    };
    // Trợ lý AI ngoài trận: hero đang mở ở cửa sổ lớn (Hero & Guide / Luyện hero) làm "hero của mình" khi hỏi không nêu tên
    window.DotaSelectedHero = () => { const h = state.byId[state.heroId] || state.byId[state.myHeroId]; return h ? h.key : null; };
    // Đang trong trận? (GSI có dữ liệu trong 45 s và chưa hết trận) — ngoài trận thì danh sách "10 hero của trận cũ" không dùng nữa
    window.DotaLiveMatch = () => {
        const g = state.gsi || {};
        if (!g.connected || !g.seen || Date.now() - g.seen > 45000) return false;
        const gs = String((g.last && g.last.map && g.last.map.game_state) || '');
        return !!gs && !/POST_GAME|DISCONNECT|INIT|WAIT_FOR_PLAYERS/.test(gs);
    };
    // Luyện hero mở NGAY trong khối chi tiết ở panel phải (không chuyển màn bên trái — chuyển màn bị giật)
    window.DotaOpenTraining = id => {
        if (window.DotaUx && window.DotaUx.kind && window.DotaUx.kind()) window.DotaUx.close();
        openHeroGuide(id, 'train');
    };
    // Dải tab trong khối chi tiết hero: Hero & Guide | Luyện hero
    let heroTab = 'guide';
    function setHeroTab(tab) {
        heroTab = tab === 'train' ? 'train' : 'guide';
        const pane = $('hero-pane');
        if (pane) pane.classList.toggle('htab-train', heroTab === 'train');
        document.querySelectorAll('#hero-tabs [data-htab]').forEach(b => {
            const on = b.dataset.htab === heroTab;
            b.classList.toggle('on', on);
            b.setAttribute('aria-selected', String(on));
        });
        if (heroTab === 'train' && window.DotaTraining && state.heroId != null) window.DotaTraining.render($('hero-train-host'), state.heroId);
    }
    document.querySelectorAll('#hero-tabs [data-htab]').forEach(b => { b.onclick = () => setHeroTab(b.dataset.htab); });
    $('btn-hero-train').onclick = () => setHeroTab('train');
    let openSeq = 0;
    async function openHeroGuide(id, tab) {
        // Khung phải luôn hiện nên chỉ đổi hero, không nhảy màn.
        // Mở khối TRƯỚC rồi mới vẽ nội dung ở khung hình sau -> bấm là thấy khối ngay (vẽ guide/đồ khá nặng).
        const seq = ++openSeq;
        state.heroId = id;
        state.build = null;
        if (window.DotaRightTab) window.DotaRightTab('hero');
        renderHeroHead();
        const sk0 = $('hero-skills-box');
        if (sk0 && window.DotaHeroSkills && state.byId[id]) { sk0.classList.remove('hidden'); sk0.classList.add('flex'); window.DotaHeroSkills.render(sk0, id); }
        if (window.DotaHeroModal) window.DotaHeroModal.open();
        setHeroTab(tab || 'guide');
        // chờ 2 khung hình: khối + hiệu ứng mở đã lên màn rồi mới vẽ phần nặng
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (seq !== openSeq) return;
        state.buildState = 'loading';
        renderHero();
        // Không để "Đang tải cách lên đồ…" đứng mãi: lỗi / quá 12 giây / không có dữ liệu đều có trạng thái riêng
        let b = null, st = 'ok';
        try {
            b = await Promise.race([api.heroBuild(id), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 12000))]);
            if (!Array.isArray(b) || !b.some(p => p && p.list && p.list.length)) st = 'empty';
        } catch (e) { st = 'error'; }
        if (state.heroId !== id || seq !== openSeq) return;
        state.build = Array.isArray(b) ? b : [];
        state.buildState = st;
        renderHero();
    }
    // Phần đầu khối (ảnh + tên + số liệu) vẽ ngay, nhẹ; phần còn lại do renderHero vẽ sau
    function renderHeroHead() {
        const h = state.byId[state.heroId];
        $('hero-empty').classList.toggle('hidden', !!h);
        $('hero-head').classList.toggle('hidden', !h);
        $('hero-head').classList.toggle('flex', !!h);
        const tabs = $('hero-tabs');
        if (tabs) { tabs.classList.toggle('hidden', !h); tabs.classList.toggle('flex', !!h); }
        if (!h) return;
        const img = $('hero-head-img'); if (img) img.src = heroImg(h);
        const nm = $('hero-head-name'); if (nm) nm.textContent = h.name;
    }
    function renderHero() {
        const h = state.byId[state.heroId];
        $('hero-empty').classList.toggle('hidden', !!h);
        $('hero-head').classList.toggle('hidden', !h);
        $('hero-head').classList.toggle('flex', !!h);
        const htabs = $('hero-tabs');
        if (htabs) { htabs.classList.toggle('hidden', !h); htabs.classList.toggle('flex', !!h); }
        const box = $('build-box');
        box.innerHTML = '';
        const sk = $('hero-skills-box');
        if (sk) { sk.classList.toggle('hidden', !h); sk.classList.toggle('flex', !!h); }
        $('guide-box').classList.toggle('hidden', !h);
        $('guide-box').classList.toggle('flex', !!h);
        const list = $('hero-list');
        if (!h) return;
        const myPos = state.draft.allies[state.draft.mySlot] === h.id ? state.draft.pos.allies[state.draft.mySlot] : ({ Carry: 1, Mid: 2, Offlane: 3, Support: 4 }[state.settings.role] || 3);
        if (sk && window.DotaHeroSkills) window.DotaHeroSkills.render(sk, h.id);   // cùng hero → không vẽ lại
        window.DotaGuides.renderEnemyPlan($('enemy-plan-box'), { heroId: h.id, enemyKeys: state.draft.enemies.filter(Boolean).map(id => state.byId[id].key), pos: myPos });
        window.DotaGuides.renderForHero($('guide-box'), h.id, { role: state.settings.role, position: state.draft.allies[state.draft.mySlot] === h.id ? state.draft.pos.allies[state.draft.mySlot] : null });
        $('hero-head-img').src = heroImg(h);
        $('hero-head-name').textContent = h.name;
        $('hero-head-you').classList.toggle('hidden', state.myHeroId !== h.id);
        $('hero-head-roles').textContent = h.roles.join(' · ');
        const s = state.settings.mode === 'demo' ? null : state.settings.mode === 'turbo' ? h.turbo : h.brackets[state.settings.bracket];
        $('hero-head-stats').textContent = s && s.picks ? t('hero.stats', { mode: modeLabel(), pct: pct(s.wins / s.picks), n: num(s.picks) }) : '';
        $('btn-hero-od').onclick = () => api.openExternal(`https://www.opendota.com/heroes/${h.id}`);
        if (state.tipsHero !== h.id) { state.tipsHero = h.id; tipsTab = null; }
        renderTips(h);
        renderNeutral(h);
        const enemies = state.draft.enemies.filter(Boolean);
        $('dmg-hero').classList.toggle('hidden', !enemies.length);
        if (enemies.length) renderDamage($('dmg-hero'), enemies, { title: t('dmg.enemy_what'), advice: true, perHero: true });
        if (!state.build || state.buildState === 'loading') {
            box.appendChild(el('div', 'text-muted col-span-4 build-loading', t('hero.loading_build')));
            return;
        }
        if (state.buildState === 'error' || state.buildState === 'empty') {
            const m = el('div', 'text-muted text-xs col-span-4 build-empty', t(state.buildState === 'error' ? 'hero.build_error' : 'hero.build_empty'));
            if (state.buildState === 'error') {
                const r = el('button', 'btn btn-sm ml-2', t('common.retry'));
                r.onclick = () => openHeroGuide(state.heroId);
                m.appendChild(r);
            }
            box.appendChild(m);
            $('build-note').textContent = '';
            return;
        }
        state.build.forEach(phase => {
            const col = el('div', 'panel p-3 flex flex-col gap-2');
            col.appendChild(el('div', 'section-title', phase.label));
            const total = phase.list.reduce((s, r) => s + r.count, 0) || 1;
            phase.list.forEach(({ item, count }) => {
                const row = tipItem(el('div', 'flex items-center gap-2'), item);
                const chip = el('div', 'item-chip');
                chip.appendChild(imgOrText(itemImg(item), item.name));
                const txt = el('div', 'min-w-0');
                txt.append(el('div', 'text-2xs build-item-name', item.name), el('div', 'text-3xs text-dim tabular-nums', t('hero.item_cost', { cost: item.cost, pct: Math.round((count / total) * 100) })));
                row.append(chip, txt);
                col.appendChild(row);
            });
            if (!phase.list.length) col.appendChild(el('div', 'text-2xs text-dim', t('common.no_data')));
            box.appendChild(col);
        });
        $('build-note').textContent = t('hero.build_note');
    }

    // ---------- S4 trong trận ----------
    function nextAt(clock, first, every) {
        if (clock < first) return first;
        return first + Math.ceil((clock - first + 0.001) / every) * every;
    }
    // ---------- Sửa đội hình trong trận (cửa sổ lớn, màn Vào trận) — 14/12 18:24 anh chốt: KHÔNG ở bảng chữ trong trận ----------
    // Dựng 1 lần; mỗi lần đội hình đổi chỉ cập nhật ô (chữ ký). Đổi / thêm / bỏ → api.rosterConfirm (Rust ghim phe:
    // hero bị bỏ không tự thêm lại, hero nhận sau vẫn được thêm) → tip cập nhật ngay.
    const liveRos = { built: false, sig: '', edit: null, session: null };
    function liveRosterBuild() {
        const box = $('live-roster');
        if (!box || liveRos.built) return box;
        liveRos.built = true;
        const head = el('div', 'flex items-center gap-2');
        head.append(el('span', 'section-title', t('roster.title')), el('span', 'text-2xs text-dim', t('roster.edit_tip')));
        const rows = ['allies', 'enemies'].map(side => {
            const r = el('div', 'flex items-center gap-1.5');
            r.dataset.side = side;
            r.append(el('span', 'text-2xs text-muted w-10 shrink-0', t(side === 'allies' ? 'roster.allies' : 'roster.enemies')));
            for (let i = 0; i < 5; i++) {
                const b = el('button', 'lr-slot w-14 aspect-[16/9] rounded overflow-hidden border border-line2 bg-app text-muted text-xs');
                b.type = 'button';
                b.dataset.side = side;
                b.dataset.i = String(i);
                b.appendChild(el('img', 'w-full h-full object-cover hidden'));
                b.appendChild(el('span', '', '+'));
                r.appendChild(b);
            }
            return r;
        });
        const pick = el('div', 'hidden flex-col gap-1.5');
        pick.id = 'live-roster-pick';
        const inp = el('input', 'input h-8 text-xs');
        inp.type = 'text';
        inp.placeholder = t('roster.search');
        inp.autocomplete = 'off';
        const res = el('div', 'flex flex-wrap gap-1');
        const act = el('div', 'flex gap-1.5');
        const bRm = el('button', 'btn h-7 text-2xs', t('roster.remove'));
        const bCa = el('button', 'btn h-7 text-2xs', t('roster.cancel'));
        bRm.type = bCa.type = 'button';
        act.append(bRm, bCa);
        pick.append(inp, res, act);
        box.append(head, ...rows, pick);
        const ids = side => ((liveRos.session || {})[side] || []).filter(id => id != null && state.byId[id]);
        function close() { liveRos.edit = null; pick.classList.add('hidden'); pick.classList.remove('flex'); inp.value = ''; res.replaceChildren(); liveRosterRender(true); }
        function apply(newId) {
            if (!liveRos.edit) return;
            const { side, id } = liveRos.edit;
            const a = ids('allies'), e = ids('enemies');
            const list = side === 'allies' ? a : e;
            const i = id == null ? -1 : list.indexOf(id);
            if (newId == null) { if (i >= 0) list.splice(i, 1); }
            else if (i >= 0) list[i] = newId;
            else if (list.length < 5) list.push(newId);
            close();
            api.rosterConfirm({ allies: a, enemies: e }).catch(() => {});
        }
        function search() {
            const q = inp.value.trim().toLowerCase();
            const used = new Set([...ids('allies'), ...ids('enemies')]);
            const list = [...state.heroes].filter(h => !used.has(h.id) && (!q || h.name.toLowerCase().includes(q) || (h.key || '').includes(q)))
                .sort((x, y) => x.name.localeCompare(y.name)).slice(0, 12);
            res.replaceChildren(...list.map(h => {
                const b = el('button', 'w-14 aspect-[16/9] rounded overflow-hidden border border-line2');
                b.type = 'button';
                b.title = h.name;
                b.appendChild(imgOrText(heroImg(h), h.name, 'w-full h-full object-cover'));
                b.onclick = () => apply(h.id);
                return b;
            }));
        }
        inp.addEventListener('input', search);
        inp.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(); if (ev.key === 'Enter' && res.firstChild) res.firstChild.click(); });
        bRm.onclick = () => apply(null);
        bCa.onclick = () => close();
        box.addEventListener('click', ev => {
            const b = ev.target.closest('.lr-slot');
            if (!b) return;
            const id = b.dataset.id ? Number(b.dataset.id) : null;
            if (liveRos.edit && liveRos.edit.side === b.dataset.side && liveRos.edit.id === id) { close(); return; }
            liveRos.edit = { side: b.dataset.side, id };
            pick.classList.remove('hidden'); pick.classList.add('flex');
            bRm.classList.toggle('hidden', id == null);
            inp.value = '';
            search();
            inp.focus();
            liveRosterRender(true);
        });
        window.addEventListener('i18n-changed', () => {
            head.firstChild.textContent = t('roster.title');
            head.lastChild.textContent = t('roster.edit_tip');
            rows.forEach(r => { r.firstChild.textContent = t(r.dataset.side === 'allies' ? 'roster.allies' : 'roster.enemies'); });
            inp.placeholder = t('roster.search'); bRm.textContent = t('roster.remove'); bCa.textContent = t('roster.cancel');
        });
        return box;
    }
    // chỉ hiện khi đang có trận (rosterMatch + GSI chưa hết trận); ô chỉ cập nhật khi đội hình / ô đang sửa đổi
    function liveRosterRender(force) {
        const s = liveRos.session || {};
        const g = (state.gsi.last && state.gsi.last.map) || {};
        const live = !!s.rosterMatch && !!state.gsi.last && g.game_state !== 'DOTA_GAMERULES_STATE_POST_GAME' && state.heroes.length > 0;
        const box = live ? liveRosterBuild() : $('live-roster');
        if (!box) return;
        if (box.classList.contains('hidden') === live) { box.classList.toggle('hidden', !live); box.classList.toggle('flex', live); }
        if (!live) return;
        const sig = JSON.stringify([s.allies, s.enemies, state.imgBase, liveRos.edit]);
        if (!force && sig === liveRos.sig) return;
        liveRos.sig = sig;
        for (const side of ['allies', 'enemies']) {
            const list = (s[side] || []).filter(id => id != null && state.byId[id]);
            box.querySelectorAll(`.lr-slot[data-side="${side}"]`).forEach((b, i) => {
                const id = list[i];
                const h = id != null ? state.byId[id] : null;
                const key = h ? String(id) : '';
                if (b.dataset.id !== key) {
                    b.dataset.id = key;
                    const img = b.firstChild, txt = b.lastChild;
                    if (h) { const src = heroImg(h); if (img.getAttribute('src') !== src) img.src = src; b.title = h.name; }
                    else { img.removeAttribute('src'); b.title = ''; }
                    img.classList.toggle('hidden', !h);
                    window.DotaShared.setText(txt, h ? '' : '+');
                }
                const on = !!(liveRos.edit && liveRos.edit.side === side && String(liveRos.edit.id ?? '') === key);
                if (b.classList.contains('ring-2') !== on) { b.classList.toggle('ring-2', on); b.classList.toggle('ring-accent', on); }
            });
        }
    }
    api.onSession(s => { liveRos.session = s; if (state.screen === 'live') liveRosterRender(); });
    api.getSession().then(s => { liveRos.session = s; }).catch(() => {});

    async function renderLive() {
        const s = state.gsi.last;
        $('live-wait').classList.toggle('hidden', !!s);
        liveRosterRender();
        if (!s) return;
        const map = s.map || {}, player = s.player || {}, hero = s.hero || {}, items = s.items || {};
        window.DotaShared.setText($('hud-clock'), map.clock_time !== undefined ? fmtClock(map.clock_time) : '--:--');
        const h = state.byId[hero.id];
        $('live-hero').classList.toggle('hidden', !h);
        $('live-hero').classList.toggle('flex', !!h);
        // KHÔNG VẼ LẠI: mỗi nhịp GSI (tới 10 lần/giây) chỉ đổi chữ/số của đúng phần tử, giữ nguyên DOM (DotaShared.setText/syncList)
        const S = window.DotaShared;
        if (h) {
            const im = $('live-hero-img'), src = heroImg(h);
            if (im.getAttribute('src') !== src) im.src = src;
            S.setText($('live-hero-name'), h.name);
            S.setText($('live-hero-sub'), t('live.level', { lv: hero.level || 1 }) + (hero.alive === false ? t('live.respawn', { s: hero.respawn_seconds }) : ''));
        }
        S.setText($('live-kda'), `${player.kills || 0}/${player.deaths || 0}/${player.assists || 0}`);
        S.setText($('live-lh'), `${player.last_hits || 0}/${player.denies || 0}`);
        S.setText($('live-gold'), player.gold || 0);
        S.setText($('live-gpm'), `${player.gpm || 0}/${player.xpm || 0}`);

        // kỹ năng (giữ chip theo tên kỹ năng)
        const abRows = Object.values(s.abilities || {}).filter(a => a.name && !a.name.startsWith('plus_') && a.name !== 'generic_hidden');
        S.syncList($('live-abilities'), abRows, a => a.name, () => el('span', 'chip pointer-events-none'), (chip, a) => {
            S.setCls(chip, 'chip pointer-events-none' + (a.cooldown > 0 ? ' opacity-60' : ''));
            S.setText(chip, `${prettyAbility(a.name, h && h.key)} · ${a.cooldown > 0 ? a.cooldown + 's' : 'Lv ' + a.level}`);
        });

        // đồ: 8 ô cố định; ô chỉ dựng lại khi ĐỔI MÓN, hồi chiêu / số lần dùng cập nhật tại chỗ
        const keys = [];
        const SLOTS = ['slot0', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'teleport0', 'neutral0'];
        S.syncList($('live-items'), SLOTS, slot => slot, () => el('div', 'item-chip'), (chip, slot) => {
            const it = items[slot];
            const key = it && it.name && it.name !== 'empty' ? it.name.replace(/^item_/, '') : '';
            if (key) keys.push(key);
            if (chip.dataset.item !== key) {
                chip.dataset.item = key;
                chip.innerHTML = '';
                if (key) {
                    const info = itemByKey(key);
                    tipItem(chip, info, key);
                    chip.appendChild(imgOrText(itemImg(info), info ? info.name : key));
                    const cd = el('div', 'cd'); cd.hidden = true; chip.appendChild(cd);
                    const ch = el('span', 'ch'); ch.hidden = true; chip.appendChild(ch);
                }
            }
            if (!key) return;
            const cd = chip.querySelector('.cd'), ch = chip.querySelector('.ch');
            if (cd) { S.setText(cd, it.cooldown > 0 ? it.cooldown : ''); if (cd.hidden !== !(it.cooldown > 0)) cd.hidden = !(it.cooldown > 0); }
            if (ch) { S.setText(ch, it.charges || ''); if (ch.hidden !== !it.charges) ch.hidden = !it.charges; }
        });

        // mốc giờ: cặp (nhãn, giờ) giữ nguyên phần tử, chỉ đổi chữ
        const timers = $('live-timers');
        if (map.clock_time !== undefined) {
            const clock = map.clock_time;
            const rows = TIMERS.map(tm => [tm.label, nextAt(clock, tm.first, tm.every) - clock]);
            const left = 300 - (((clock % 300) + 300) % 300);
            rows.push([map.daytime ? t('live.night_in') : t('live.day_in'), left]);
            const flat = rows.flatMap(([label, sec], i) => [{ k: 'l' + i, text: label, cls: '' }, { k: 'v' + i, text: fmtClock(sec), cls: sec <= 20 ? 'text-warn font-semibold' : '' }]);
            S.syncList(timers, flat, r => r.k, () => el('span', ''), (n, r) => { S.setCls(n, r.cls); S.setText(n, r.text); });
        } else S.syncList(timers, [], r => r, () => el('span'));

        // món tiếp theo (chỉ hỏi lại khi túi đồ hoặc vàng đổi đáng kể)
        const sig = hero.id + '|' + keys.join(',') + '|' + Math.floor((player.gold || 0) / 100) + '|' + Math.floor((map.clock_time || 0) / 60);
        if (hero.id && sig !== state.gsi.invSig) {
            state.gsi.invSig = sig;
            const next = await api.nextItem({ heroId: hero.id, inventory: keys, gold: player.gold, clock: map.clock_time });
            $('live-next').classList.toggle('hidden', !next);
            if (next) {
                const img = $('live-next-img');
                if (img.dataset.item !== next.item.key + '|' + next.item.name) {
                    img.dataset.item = next.item.key + '|' + next.item.name;
                    img.innerHTML = '';
                    img.appendChild(imgOrText(itemImg(next.item), next.item.name));
                }
                $('live-next-name').textContent = next.item.name + (next.guide ? ' · ' + t('guide.target', { min: next.min == null ? '—' : fmtClock(Math.round(next.min * 60)) }) : '');
                $('live-next-gold').textContent = next.missing ? t('live.gold_missing', { n: next.missing, cost: next.item.cost }) : t('live.gold_enough', { cost: next.item.cost });
                $('live-next').title = next.neutralNote || ''; // lý do bỏ món trùng tác dụng với ngọc item rừng (neutral_plan.rs)
            }
        }

        // nhắc nhở
        const tips = [];
        if (map.game_state === 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS' && hero.id) {
            const tp = items.teleport0;
            if (!tp || tp.name === 'empty') tips.push(['text-warn', t('live.no_tp')]);
            if ((player.gold || 0) >= 2000 && hero.alive !== false) tips.push(['text-warn', t('live.too_much_gold', { n: player.gold })]);
            if (map.clock_time >= 300) {
                const pace = (player.last_hits || 0) / (map.clock_time / 60);
                tips.push([pace < 5 ? 'text-warn' : '', t('live.lh_pace', { n: pace.toFixed(1) })]);
            }
            if (hero.alive === false && player.gold >= hero.buyback_cost && hero.buyback_cooldown === 0) tips.push(['', t('live.buyback', { n: hero.buyback_cost })]);
        }
        if (!tips.length) tips.push(['text-dim', t('live.nothing')]);
        // khoá theo LOẠI nhắc (chữ trước dấu số đổi liên tục, vd nhịp last hit) → chỉ đổi chữ, không tạo lại dòng
        S.syncList($('live-tips'), tips, ([cls, text], i) => i + ':' + cls, () => el('li', ''), (li, [cls, text]) => { S.setCls(li, cls); S.setText(li, text); });
        renderCoach();
    }


    // ---------- Coach trong trận: Lane | Địch | Combo + cảnh báo bị dí ----------
    // Chỉ dùng dữ liệu của mình (GSI) + kho kiến thức + đồ địch nhìn thấy trên màn hình (Phase 9, tạm giả lập).
    const coach = {
        know: { heroes: {}, itemRules: {}, combos: null }, knowSig: '',
        laneManual: null, killTarget: null, killLevel: null, killSig: '',
        vision: { enemies: {} }, spellCd: {}, aghs: null, comboOpen: {}, comboSig: '',
    };


    const enemyIds = () => {
        const ids = new Set(state.draft.enemies.filter(Boolean));
        Object.keys(coach.vision.enemies).forEach(id => ids.add(Number(id)));
        return [...ids].filter(id => state.byId[id]);
    };

    // Đoán địch cùng lane theo vai trò (tạm thời; Phase 6b thay bằng vị trí hay chơi thật từ dữ liệu crawl)
    function predictLaneEnemies(kind) {
        const ids = enemyIds();
        const has = (id, tags) => tags.some(tag => state.byId[id].roles.includes(tag));
        const rank = tags => ids.filter(id => has(id, tags));
        if (kind === 'mid') return rank(['Nuker', 'Escape']).filter(id => !has(id, ['Support'])).slice(0, 1);
        if (kind === 'safe') return [...new Set([...rank(['Initiator', 'Durable']).filter(id => !has(id, ['Support'])).slice(0, 1), ...rank(['Support']).slice(0, 1)])];
        if (kind === 'off') return [...new Set([...rank(['Carry']).slice(0, 1), ...rank(['Support']).slice(0, 1)])];
        return [];
    }
    function laneEnemies() {
        if (coach.laneManual) return coach.laneManual.filter(id => state.byId[id]);
        const s = state.gsi.last || {};
        const hero = s.hero || {};
        return predictLaneEnemies(laneKind(laneFromPos(hero.xpos, hero.ypos), (s.player || {}).team_name));
    }

    api.onCombosChanged(() => { coach.knowSig = ''; coach.comboSig = ''; if (state.screen === 'live') renderCoach(); });
    async function ensureKnowledge() {
        const me = state.byId[((state.gsi.last || {}).hero || {}).id];
        const keys = enemyIds().map(id => state.byId[id].key);
        const sig = keys.join(',') + '|' + (me ? me.key : '');
        if (sig === coach.knowSig) return;
        coach.knowSig = sig;
        coach.know = await api.knowledge({ heroKeys: keys, comboHero: me ? me.key : null });
        coach.aghs = me ? await api.aghs(me.id) : null;
        coach.comboSig = '';
        coach.knowVer = (coach.knowVer || 0) + 1;
        renderCoach();
    }

    function heroChip(id, on, onClick) {
        const h = state.byId[id];
        const b = el('button', 'chip' + (on ? ' on' : ''));
        const img = imgOrText(heroImg(h), h.name, 'w-8 h-[18px] object-cover rounded-sm');
        b.append(img, document.createTextNode(h.name));
        if (onClick) b.onclick = onClick; else b.classList.add('pointer-events-none');
        return b;
    }

    function renderLane() {
        const s = state.gsi.last || {};
        const hero = s.hero || {};
        const lane = laneFromPos(hero.xpos, hero.ypos);
        $('lane-name').textContent = lane ? LANE_LABEL[lane] : t('lane.unknown');
        const current = laneEnemies();
        const box = $('lane-enemies');
        box.innerHTML = '';
        const all = enemyIds();
        if (!all.length) box.appendChild(el('div', 'text-xs text-muted', t('lane.no_enemies')));
        all.forEach(id => box.appendChild(heroChip(id, current.includes(id), () => {
            const set = new Set(laneEnemies());
            set.has(id) ? set.delete(id) : set.add(id);
            coach.laneManual = [...set].slice(0, 2);
            api.updateSession({ laneEnemies: coach.laneManual });
            renderCoach();
        })));

        const tips = $('lane-tips');
        tips.innerHTML = '';
        if (!current.length) tips.appendChild(el('div', 'text-muted', t('lane.pick_above')));
        current.forEach(id => {
            const h = state.byId[id];
            const k = coach.know.heroes[h.key];
            const card = el('div', 'rounded-lg bg-card border border-line p-2.5 flex flex-col gap-1.5');
            card.appendChild(el('div', 'font-semibold', h.name));
            if (!k) {
                card.appendChild(el('div', 'text-2xs text-dim', t('lane.no_tips')));
            } else {
                const ul = el('ul', 'flex flex-col gap-1 list-disc pl-4');
                k.laneTips.forEach(tip => ul.appendChild(el('li', '', tip)));
                card.appendChild(ul);
                k.dangerSkills.forEach(d => {
                    const row = el('div', 'text-2xs');
                    row.append(el('span', 'text-warn font-semibold', prettyAbility(d.ability, h.key) + ': '), document.createTextNode(d.tip));
                    card.appendChild(row);
                });
                if (k.powerSpikes && k.powerSpikes.length) card.appendChild(el('div', 'text-3xs text-muted', t('lane.spikes', { list: k.powerSpikes.join(' · ') })));
            }
            tips.appendChild(card);
        });
    }

    async function renderKill(laneIds) {
        const s = state.gsi.last || {};
        const hero = s.hero || {};
        const all = enemyIds();
        if (!coach.killTarget || !all.includes(coach.killTarget)) coach.killTarget = laneIds[0] || all[0] || null;
        if (coach.killLevel === null && hero.level) coach.killLevel = hero.level;
        const lv = Math.max(1, Math.min(30, coach.killLevel || 1));
        window.DotaShared.setText($('kill-lv'), lv);
        const box = $('kill-targets');
        const tSig = JSON.stringify([all, coach.killTarget, coach.knowVer || 0]);
        if (box.dataset.sig !== tSig) {
            box.dataset.sig = tSig;
            box.innerHTML = '';
            all.forEach(id => box.appendChild(heroChip(id, id === coach.killTarget, () => { coach.killTarget = id; coach.killSig = ''; renderCoach(); })));
        }
        const out = $('kill-result');
        if (!coach.killTarget || !s.abilities) {
            out.textContent = coach.killTarget ? t('kill.waiting') : '';
            return;
        }
        const abSig = Object.values(s.abilities).map(a => `${a.name}:${a.level}:${a.cooldown > 0 ? 1 : 0}`).join(',');
        const sig = `${coach.killTarget}|${lv}|${abSig}`;
        if (sig === coach.killSig) return;
        coach.killSig = sig;
        const r = await api.killCalc({ abilities: s.abilities, enemyId: coach.killTarget, level: lv });
        if (!r || coach.killSig !== sig) return;
        const name = state.byId[coach.killTarget].name;
        out.innerHTML = '';
        if (!r.parts.length) {
            out.appendChild(el('div', 'text-muted', t('kill.none_ready')));
            return;
        }
        const head = el('div', 'text-sm');
        head.append(document.createTextNode(t('kill.combo_ready')), el('b', '', num(r.total)),
            document.createTextNode(t('kill.vs', { name, lv, hp: num(r.enemy.hp) })));
        out.appendChild(head);
        out.appendChild(el('div', r.ratio >= 1 ? 'good font-semibold' : 'text-warn font-semibold',
            r.ratio >= 1 ? t('kill.full_hp', { name }) : t('kill.below', { name, pct: r.killableBelowPct })));
        const ul = el('ul', 'text-2xs text-muted mt-1 flex flex-col gap-0.5');
        r.parts.forEach(p => ul.appendChild(el('li', '', `${p.name}: ${p.dmg} ${(p.type === 'Magical' ? t('dmg.magical') : p.type === 'Pure' ? t('dmg.pure') : t('dmg.physical')).toLowerCase()} → ${p.eff}`)));
        out.appendChild(ul);
    }
    $('kill-lv-up').onclick = () => { coach.killLevel = Math.min(30, (coach.killLevel || 1) + 1); coach.killSig = ''; renderCoach(); };
    $('kill-lv-down').onclick = () => { coach.killLevel = Math.max(1, (coach.killLevel || 1) - 1); coach.killSig = ''; renderCoach(); };

    function renderEnemy() {
        renderDamage($('dmg-live'), enemyIds(), { title: t('dmg.enemy_team'), advice: true, compact: true, empty: t('lane.no_enemy_short') });
        const list = $('enemy-list');
        list.innerHTML = '';
        const ids = enemyIds();
        if (!ids.length) list.appendChild(el('div', 'text-xs text-muted', t('lane.no_enemy_short')));
        ids.forEach(id => {
            const h = state.byId[id];
            const seen = coach.vision.enemies[id];
            const card = el('div', 'panel p-2.5 flex flex-col gap-2');
            const top = el('div', 'flex items-center gap-2');
            top.appendChild(imgOrText(heroImg(h), h.name, 'w-14 aspect-[16/9] object-cover rounded'));
            const name = el('div', 'min-w-0');
            name.append(el('div', 'font-semibold text-sm', h.name),
                el('div', 'text-3xs text-dim', seen ? t('enemy.seen_at', { time: fmtClock(seen.seenAt) }) : t('enemy.not_seen')));
            top.appendChild(name);
            card.appendChild(top);
            if (seen && seen.items.length) {
                const row = el('div', 'flex flex-wrap gap-1');
                seen.items.forEach(key => {
                    const info = itemByKey(key);
                    const chip = el('div', 'item-chip');
                    tipItem(chip, info, key);
                    chip.appendChild(imgOrText(itemImg(info), info ? info.name : key));
                    row.appendChild(chip);
                });
                card.appendChild(row);
                const rules = seen.items.map(k => coach.know.itemRules[k]).filter(Boolean);
                if (rules.length) {
                    const ul = el('ul', 'flex flex-col gap-1 text-xs list-disc pl-4');
                    rules.forEach(rule => ul.appendChild(el('li', '', rule)));
                    card.appendChild(ul);
                }
            }
            const k = coach.know.heroes[h.key];
            if (k && k.counterItems && k.counterItems.length) {
                const row = el('div', 'text-2xs text-muted');
                row.appendChild(el('span', 'text-fg font-semibold', t('enemy.counter_items')));
                row.appendChild(document.createTextNode(k.counterItems.map(c => `${(itemByKey(c.item) || { name: c.item }).name} (${c.why})`).join(' · ')));
                card.appendChild(row);
            }
            list.appendChild(card);
        });
    }

    function orbLevels(abilities) {
        const o = {};
        Object.values(abilities || {}).forEach(a => {
            const m = /^invoker_(quas|wex|exort)$/.exec(a.name || '');
            if (m) o[m[1]] = a.level;
        });
        return o;
    }
    function trackSpellCooldowns(abilities) {
        const now = Date.now();
        Object.values(abilities || {}).forEach(a => {
            if (a.name && a.cooldown > 0) coach.spellCd[a.name] = now + a.cooldown * 1000;
        });
    }
    const cdLeft = name => Math.max(0, Math.ceil(((coach.spellCd[name] || 0) - Date.now()) / 1000));

    function renderCombo() {
        const s = state.gsi.last || {};
        const combos = coach.know.combos;
        const orbBox = $('combo-orbs');
        const list = $('combo-list');
        if (!combos) {
            if (coach.comboSig === 'none:' + window.i18nLang) return; // đã hiện "chưa có dữ liệu" -> không vẽ lại
            orbBox.innerHTML = '';
            orbBox.classList.add('hidden');
            coach.comboSig = 'none:' + window.i18nLang;
            coach.orbSig = null;
            list.innerHTML = '';
            list.appendChild(el('div', 'text-xs text-muted', t('combo.no_data')));
            return;
        }
        const isInvoker = combos.hero === 'invoker';
        const orbs = isInvoker ? orbLevels(s.abilities) : {};
        const invoked = isInvoker ? Object.values(s.abilities || {}).map(a => a.name).filter(n => combos.spells[n]) : [];
        const orbSig = isInvoker ? JSON.stringify([orbs, invoked]) : '';
        if (orbSig !== coach.orbSig) {
            coach.orbSig = orbSig;
            orbBox.innerHTML = '';
            orbBox.classList.toggle('hidden', !isInvoker);
            orbBox.classList.toggle('flex', isInvoker);
            if (isInvoker) {
                [['quas', 'Q', 'text-info'], ['wex', 'W', 'text-[#c561ff]'], ['exort', 'E', 'text-warn']].forEach(([k, key, cls]) => {
                    const chip = el('span', 'chip pointer-events-none');
                    chip.append(el('b', cls, key), document.createTextNode(` ${k[0].toUpperCase() + k.slice(1)} ${orbs[k] || 0}`));
                    orbBox.appendChild(chip);
                });
                if (invoked.length) orbBox.appendChild(el('span', 'text-2xs text-muted', t('combo.invoked', { list: invoked.map(n => combos.spells[n].name).join(', ') })));
            }
        }

        const hero = s.hero || {};
        const ctx = {
            orbs, invoked, cdLeft, scepter: !!hero.aghanims_scepter, shard: !!hero.aghanims_shard,
            aghs: coach.aghs, clock: (s.map || {}).clock_time, imgBase: state.imgBase,
            onPick: c => api.historyCombo({ id: c.id, name: c.name, group: c.group, steps: c.steps }),
        };
        // chỉ vẽ lại khi có thay đổi để không làm bấm hụt accordion
        // giây hồi chiêu KHÔNG nằm trong chữ ký: cập nhật tại chỗ (DotaShared.updateCd), thẻ chỉ dựng lại khi cấu trúc đổi
        const sig = JSON.stringify([orbs, invoked, ctx.scepter, ctx.shard, (ctx.clock || 0) >= (combos.lateFromSeconds || 900), coach.comboOpen]);
        if (sig === coach.comboSig) { window.DotaShared.updateCd(list, cdLeft); return; }
        coach.comboSig = sig;
        window.DotaShared.comboAccordion(list, combos, ctx, coach.comboOpen);
        if (combos.notes) list.appendChild(el('div', 'text-3xs text-dim', combos.notes));
        const edit = el('button', 'btn self-start');
        edit.innerHTML = window.icon('pencil') + t('combo.edit');
        edit.onclick = () => go('combo');
        list.appendChild(edit);
    }

    // Bị dí: tiến trình chính tính (app/services/danger.js) và gửi sang mọi cửa sổ
    let dangerState = { active: false };
    api.onDanger(d => { dangerState = d; renderDanger(); });
    function renderDanger() {
        const box = $('danger');
        const on = !!dangerState.active;
        box.classList.toggle('hidden', !on);
        box.classList.toggle('flex', on);
        if (!on) return;
        window.DotaShared.setText($('danger-title'), dangerState.title);
        window.DotaShared.setText($('danger-body'), `${dangerState.why}. ${dangerState.body}`);
        const keys = $('danger-keys');
        const ks = JSON.stringify(dangerState.keys || null);
        if (keys.dataset.sig !== ks) {
            keys.dataset.sig = ks;
            keys.innerHTML = '';
            if (dangerState.keys) keys.appendChild(keyChips(dangerState.keys));
        }
    }
    setInterval(() => { if (state.screen === 'live') renderCombo(); }, 1000);

    // Mỗi khối chỉ vẽ lại khi ĐẦU VÀO đổi (không theo nhịp GSI)
    function renderCoach() {
        if (state.screen !== 'live') return;
        ensureKnowledge();
        renderDanger();
        const s0 = state.gsi.last || {}, hero0 = s0.hero || {};
        const ver = (coach.knowVer || 0) + '|' + (state.lang || '') + '|' + (coach.drawVer || 0);
        const eSig = JSON.stringify([ver, enemyIds(), coach.vision.enemies, coach.killTarget, coach.killLevel]);
        if (eSig !== coach.enemySigD) { coach.enemySigD = eSig; renderEnemy(); }
        const lSig = JSON.stringify([ver, laneFromPos(hero0.xpos, hero0.ypos), laneEnemies(), enemyIds()]);
        if (lSig !== coach.laneSigD) { coach.laneSigD = lSig; renderLane(); }
        renderKill(laneEnemies());   // tự so chữ ký (mục tiêu + cấp + kỹ năng sẵn sàng) trước khi tính / vẽ
        renderCombo();
    }
    window.addEventListener('i18n-changed', () => { coach.drawVer = (coach.drawVer || 0) + 1; coach.comboSig = ''; coach.orbSig = null; });

    api.onVision(v => {
        if (v.enemies) {
            for (const [id, data] of Object.entries(v.enemies)) coach.vision.enemies[id] = data;
        }
        renderCoach();
    });

    // ---------- GSI → tự chuyển màn ----------
    function setStatus(connected, error, hint) {
        state.gsi.connected = connected;
        state.gsi.error = error;
        const bn = $('gsi-banner');
        bn.classList.toggle('hidden', !hint);
        bn.classList.toggle('flex', !!hint);
        if (hint) $('gsi-banner-text').textContent = t(hint === 'missing_flag' ? 'gsi.hint_missing_flag' : 'gsi.hint_flag_ok');
        $('gsi-banner-copy').classList.toggle('hidden', hint !== 'missing_flag');
        $('gsi-banner-launch').classList.toggle('hidden', hint !== 'missing_flag');
        $('gsi-banner-launch').textContent = t('gsi.launch');
        const color = connected ? 'bg-ok' : 'bg-bad';
        ['gsi-dot', 'hud-dot'].forEach(id => { $(id).className = 'w-2 h-2 rounded-full ' + color; });
        const text = error || (connected ? t('gsi.connected') : t('index.chua_noi_dota'));
        $('gsi-text').textContent = text;
        $('hud-status').textContent = connected ? t('gsi.connected') : (error || t('gsi.waiting'));
    }
    $('gsi-banner-copy').onclick = async e => {
        try { await navigator.clipboard.writeText('-gamestateintegration'); e.currentTarget.textContent = t('gsi.copied'); } catch { /* không chép được thì thôi */ }
        setTimeout(() => { $('gsi-banner-copy').textContent = '-gamestateintegration'; }, 1500);
    };
    // gsi:status cua Rust = { running, port } (cong da mo hay chua). Day KHONG phai "da noi Dota":
    // chi khi nhan duoc du lieu (gsi:state) moi bao da noi.
    api.onGsiStatus(st => {
        if (!st) return;
        if (st.running) {
            state.gsi.port = st.port;
            const pill = $('gsi-pill');
            if (pill) pill.title = t('gsi.port', { port: st.port });
            if (!state.gsi.connected) setStatus(false);
        } else if (st.error === 'port_busy') {
            setStatus(false, t('gsi.port_busy', { port: st.port, err: st.error }));
        }
    });
    api.onGsiState(s => {
        state.gsi.last = s;
        state.gsi.seen = Date.now();
        if (!state.gsi.connected) setStatus(true);
        trackSpellCooldowns(s.abilities);
        if (state.screen === 'live') renderLive();
    });
    // Dota gui heartbeat moi 30s: qua 45s khong co du lieu thi bao mat ket noi
    setInterval(() => {
        if (state.gsi.connected && state.gsi.seen && Date.now() - state.gsi.seen > 45000) setStatus(false);
    }, 5000);
    api.onGsiHero(id => {
        if (!state.byId[id]) return;
        setMyHero(id, state.screen === 'draft' || state.screen === 'hot' || state.screen === 'mode');
        if (state.screen === 'draft') renderDraft();
    });
    // Hết trận: thẻ "Guide từ trận này" (đồ đã tự bắt theo giai đoạn — chỉ cần bấm Lưu).
    // KHÔNG cướp focus game: chỉ mở khi anh đang ở app (cửa sổ có focus); không thì chấm ở nút Lịch sử, quay lại app mới mở.
    const guideCard = { dismissed: new Set(), busy: false };
    async function checkGuideCard() {
        if (guideCard.busy || !api.guidePending) return;
        guideCard.busy = true;
        try {
            const p = await api.guidePending();
            const dot = $('history-dot');
            if (dot) dot.hidden = !p;
            if (!p || !p.id || guideCard.dismissed.has(p.id)) return;
            if (document.hidden || !document.hasFocus() || document.body.classList.contains('hud-mode')) return;
            // đang mở popup khác (hướng dẫn lần đầu, Cài đặt…) → đợi đóng rồi mới mở thẻ
            if (document.querySelector('.fixed.inset-0.z-50, .ux-modal:not([hidden])')) { setTimeout(checkGuideCard, 4000); return; }
            guideCard.dismissed.add(p.id);                                    // đóng bằng × thì không tự bật lại trong phiên này
            window.DotaGuides.openCreate(p.id);
        } catch (e) { /* bỏ qua */ } finally { guideCard.busy = false; }
    }
    api.onHistoryChanged(() => setTimeout(checkGuideCard, 400));
    if (api.onGuideCard) api.onGuideCard(() => setTimeout(checkGuideCard, 100));
    window.addEventListener('focus', () => setTimeout(checkGuideCard, 300));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(checkGuideCard, 300); });
    setTimeout(checkGuideCard, 2500);
    api.onGuidesChanged(() => { if (state.screen === 'hero') renderHero(); });
    // Gợi ý theo tình huống (luật chạy trên dữ liệu thấy được): vài tình huống gần nhất ở màn Vào trận
    let sitList = [];
    function renderSituations() {
        const box = $('live-situations');
        box.innerHTML = '';
        if (!sitList.length) { box.appendChild(el('div', 'text-dim', t('sit.none'))); return; }
        sitList.forEach(x => {
            const row = el('div', 'rounded-lg border border-line bg-card p-2 flex flex-col gap-0.5');
            row.append(el('div', 'font-semibold ' + (x.urgency === 'high' ? 'text-bad' : x.urgency === 'medium' ? 'text-warn' : ''), x.title));
            // dòng "→ hành động" / lý do rỗng thì không vẽ (15/12: dòng "→" trống dưới "Còn thiếu … vàng")
            if (String(x.action || '').trim()) row.append(el('div', 'text-accent', '→ ' + x.action));
            if (String(x.why || '').trim()) row.append(el('div', 'text-muted', x.why));
            box.appendChild(row);
        });
    }
    api.onCoachSituation(it => { sitList = [it, ...sitList.filter(x => x.id !== it.id)].slice(0, 5); renderSituations(); });
    api.coachSituations().then(l => { sitList = (l || []).slice(0, 5); renderSituations(); }).catch(() => renderSituations());
    // GSI gui lai trang thai moi vai giay: chi doi man khi man that su khac,
    // neu khong se dong khoi chi tiet hero dang mo trong luoi.
    api.onGsiGameState(cur => {
        if (cur === 'DOTA_GAMERULES_STATE_HERO_SELECTION') {
            if (state.screen !== 'draft') go('draft');
        } else if (cur === 'DOTA_GAMERULES_STATE_STRATEGY_TIME' && state.myHeroId && heroView !== 'detail') {
            openHero(state.myHeroId);
        } else if (cur === 'DOTA_GAMERULES_STATE_PRE_GAME' || cur === 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS') {
            if (state.screen !== 'live') go('live');
        }
    });

    // ---------- cửa sổ, cỡ chữ, theme ----------
    $('btn-hud').onclick = () => api.setWindowMode('hud');
    $('btn-full').onclick = () => api.setWindowMode('full');

    // ---------- Cấu hình HUD: loại thông báo → vị trí, độ trong suốt, sắp xếp vị trí ----------
    let hudCfg = null;
    async function renderHudConfig() {
        hudCfg = await api.hudLayout().catch(() => null);
        window.DotaAI.render($('ai-panel'));
        if (!hudCfg) return;   // tiến trình chính chưa trả cấu hình HUD: bỏ qua, không làm vỡ cả tab Cài đặt
        const { categories, positions, labels, layout } = hudCfg;

        const head = $('hud-route-head');
        head.innerHTML = '';
        head.appendChild(el('th', '', t('hudcfg.category')));
        positions.forEach(p => head.appendChild(el('th', 'pos', labels[p])));
        head.appendChild(el('th', 'pos', t('hudcfg.voice')));
        head.appendChild(el('th', 'pos', ''));
        const voiceCfg = await api.voiceGet();

        const body = $('hud-routes');
        body.innerHTML = '';
        let group = null;
        categories.forEach(c => {
            if (c.group !== group) { // dòng tiêu đề nhóm: Khẩn cấp / Đầu trận / Mốc giờ / Chỉ dẫn
                group = c.group;
                const gr = el('tr');
                const td = el('td', 'pt-3 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted', group);
                td.colSpan = positions.length + 3;
                gr.appendChild(td);
                body.appendChild(gr);
            }
            const tr = el('tr');
            const name = el('td');
            name.appendChild(el('div', 'font-medium', c.label));
            name.appendChild(el('div', 'text-2xs text-dim', c.kind === 'toast' ? t('hudcfg.kind_toast') : t('hudcfg.kind_note')));
            tr.appendChild(name);
            positions.forEach(p => {
                const td = el('td', 'pos');
                const dot = el('button', 'route-dot' + (layout.routes[c.key] === p ? ' on' : ''));
                dot.title = `${c.label} → ${labels[p]}`;
                dot.onclick = async () => {
                    hudCfg.layout = await api.saveHudLayout({ routes: { [c.key]: p } });
                    renderHudConfig();
                };
                td.appendChild(dot);
                tr.appendChild(td);
            });
            const tdTest = el('td', 'pos');
            const test = el('button', 'btn h-7', t('hudcfg.test'));
            test.disabled = layout.routes[c.key] === 'off';
            test.onclick = () => api.testHud(c.key);
            // cột "Đọc": loại thông báo này có đọc bằng giọng nói không
            const tdVoice = el('td', 'pos');
            const vc = el('input');
            vc.type = 'checkbox';
            vc.checked = voiceCfg.categories.includes(c.key);
            vc.title = t('hudcfg.voice_tip');
            vc.onchange = async () => {
                const cur = (await api.voiceGet()).categories.filter(k => k !== c.key);
                await api.voiceSave({ categories: vc.checked ? [...cur, c.key] : cur });
            };
            tdVoice.appendChild(vc);
            tr.appendChild(tdVoice);
            tdTest.appendChild(test);
            tr.appendChild(tdTest);
            body.appendChild(tr);
        });

        const op = $('hud-opacity');
        op.innerHTML = '';
        ['mini', 'top', 'bottom', 'left'].forEach(p => {
            const row = el('div', 'opacity-row');
            row.appendChild(el('span', 'w-20 text-sm', labels[p]));
            const input = el('input');
            input.type = 'range'; input.min = 20; input.max = 100; input.step = 5;
            input.value = Math.round(layout.opacity[p] * 100);
            const val = el('span', 'w-12 text-right text-sm tabular-nums', input.value + '%');
            input.oninput = () => { val.textContent = input.value + '%'; };
            input.onchange = async () => { hudCfg.layout = await api.saveHudLayout({ opacity: { [p]: input.value / 100 } }); };
            row.appendChild(input);
            row.appendChild(val);
            op.appendChild(row);
        });

        $('hud-autohub').checked = layout.autoHub;
        renderLevelChips('tip-level-chips', renderHudConfig);
        renderTipEveryChips();
        renderGsiSetup();
        renderGsiFlag();
        $('samples-enabled').checked = !!state.settings.collectScreenSamples;
        $('detect-enabled').checked = state.settings.heroDetect !== false;
        $('detect-auto').checked = state.settings.detectAuto !== false;
        $('detect-cleanup').checked = state.settings.detectCleanup !== false;
        renderVoice();
        api.updateGet().then(renderUpdate);
        showHudEdit(hudCfg.editing);
        refreshProfiles(); refreshDotaCfg();
    }
    function showHudEdit(on) {
        const b = $('hud-edit');
        b.classList.toggle('btn-primary', !!on);
        b.querySelector('span').textContent = on ? t('layout.done') : t('index.sap_xep_vi_tri_keo_cac');
    }
    $('hud-edit').onclick = async () => showHudEdit(await api.editLayout(!(hudCfg && hudCfg.editing)).then(on => { if (hudCfg) hudCfg.editing = on; return on; }));
    api.onLayoutState(on => { if (hudCfg) hudCfg.editing = on; showHudEdit(on); });
    $('hud-reset').onclick = () => api.resetHudPositions();
    $('hud-open').onclick = () => api.setWindowMode('hud');
    $('hud-test-all').onclick = () => api.testHud();
    $('hud-autohub').onchange = e => api.saveHudLayout({ autoHub: e.target.checked });

    // ---------- hồ sơ: xuất / nhập ----------
    const profileMsg = (text, cls = 'text-muted') => { const m = $('profile-msg'); m.className = 'text-xs ' + cls; m.textContent = text; };
    $('profile-export').onclick = async () => {
        const r = await api.exportProfile();
        if (r) profileMsg(t('profile.saved', { file: r.file, combos: r.comboCount, heroes: r.combos, matches: r.history }), 'text-ok');
    };
    $('profile-import').onclick = async () => {
        const r = await api.importProfile();
        if (!r) return;
        if (r.error) { profileMsg(t('profile.import_failed', { msg: r.error }), 'text-bad'); return; }
        state.settings = await api.getSettings();
        if (window.DotaBg) window.DotaBg.reload();
        applyTheme();
        applyZoom();
        renderModeScreen();
        renderHudConfig();
        profileMsg(t('profile.imported', { heroes: r.combos, added: r.historyAdded, total: r.historyInFile }) + (r.droppedWindows ? t('profile.dropped', { n: r.droppedWindows }) : '') + '.', 'text-ok');
    };

    // ---------- người dùng (profile) ----------
    // Mỗi người 1 profile: cài đặt, combo, lịch sử, token riêng (app/services/user-profiles.js). Đổi nhanh ở thanh trên, quản lý ở Cấu hình HUD.
    const profileName = p => p.name || t('uprof.default_name');
    const UPROF_ERR = { name: 'uprof.err_name', steam: 'uprof.err_steam', steam_dup: 'uprof.err_steam_dup', max: 'uprof.err_max', in_match: 'uprof.err_in_match', last: 'uprof.err_last', active: 'uprof.err_active', missing: 'uprof.err_missing' };
    const uprofErr = r => t(UPROF_ERR[r.error] || 'uprof.err_missing', { name: r.name, max: r.view && r.view.max });
    const uprofMsg = (text, cls = 'text-muted') => { const m = $('uprof-msg'); m.className = 'text-xs ' + cls; m.textContent = text || ''; };
    let lastActiveProfile = null; // profile đang dùng lần trước — so với sự kiện mới để biết có ĐỔI profile không (chỉ khởi động + sự kiện được ghi vào đây)
    let uprofEdit = null;         // id profile đang mở ô sửa
    let uprofDelArm = null;       // id profile đang chờ bấm "xoá" lần 2
    let uprofDelTimer = null;

    async function refreshProfiles() {
        state.profiles = await api.profilesGet();
        renderProfileSelect();
        renderProfilesPanel();
    }
    function renderProfileSelect() {
        const v = state.profiles;
        if (!v) return;
        const sel = $('profile-select');
        sel.innerHTML = '';
        v.profiles.forEach(p => { const o = el('option', '', profileName(p)); o.value = p.id; o.selected = p.id === v.active; sel.appendChild(o); });
        sel.disabled = !!v.inMatch;
        sel.dataset.tip = t(v.inMatch ? 'uprof.select_busy' : 'uprof.select_tip');
    }
    $('profile-select').onchange = async e => {
        const r = await api.profilesSwitch(e.target.value);
        state.profiles = r.view;
        renderProfileSelect();
        if (!r.ok && isOpen('hudcfg')) uprofMsg(uprofErr(r), 'text-bad');
    };

    function renderProfilesPanel() {
        const v = state.profiles;
        if (!v) return;
        const act = v.profiles.find(p => p.id === v.active);

        // Dota báo Steam ID mà chưa profile nào mang → gợi ý gắn vào profile đang dùng
        const hint = $('uprof-hint');
        const unlinked = !!v.steamId && !v.profiles.some(p => p.steamId === v.steamId);
        hint.classList.toggle('hidden', !unlinked);
        hint.classList.toggle('flex', unlinked);
        hint.innerHTML = '';
        if (unlinked) {
            hint.appendChild(el('div', 'flex-1', t('uprof.hint_unlinked', { id: v.steamAccount || v.steamId })));
            if (act && !act.steamId) {
                const link = el('button', 'btn h-7', t('uprof.hint_link', { name: profileName(act) }));
                link.onclick = async () => { const r = await api.profilesUpdate(act.id, { steam: v.steamId }); state.profiles = r.view; renderProfileSelect(); renderProfilesPanel(); uprofMsg(r.ok ? t('uprof.saved') : uprofErr(r), r.ok ? 'text-ok' : 'text-bad'); };
                hint.appendChild(link);
            } else hint.appendChild(el('div', 'text-dim', t('uprof.hint_other')));
        }

        const box = $('uprof-list');
        box.innerHTML = '';
        v.profiles.forEach(p => {
            const active = p.id === v.active;
            const row = el('div', 'flex flex-col gap-2 rounded-xl border px-3 py-2 ' + (active ? 'border-accent/40 bg-accent/10' : 'border-line'));
            const top = el('div', 'flex flex-wrap items-center gap-3');
            const info = el('div', 'flex-1 min-w-0');
            info.appendChild(el('div', 'text-sm font-semibold truncate', profileName(p) + (active ? ' · ' + t('uprof.active') : '')));
            info.appendChild(el('div', 'text-2xs text-dim', [
                p.accountId ? t('uprof.steam_linked', { id: p.accountId }) : t('uprof.steam_none'),
                t('uprof.stats', { matches: num(p.matches), combos: num(p.combos) }),
            ].join(' · ')));
            if (p.id === 'default') info.appendChild(el('div', 'text-2xs text-dim', t('uprof.default_note')));
            top.appendChild(info);

            const use = el('button', 'btn h-7', t('uprof.use'));
            use.disabled = active || !!v.inMatch;
            use.onclick = async () => {
                const r = await api.profilesSwitch(p.id);
                state.profiles = r.view;
                renderProfileSelect();
                if (!r.ok) uprofMsg(uprofErr(r), 'text-bad');
            };
            const edit = el('button', 'btn h-7', t('uprof.edit'));
            edit.onclick = () => { uprofEdit = uprofEdit === p.id ? null : p.id; renderProfilesPanel(); };
            const del = el('button', 'btn h-7', t(uprofDelArm === p.id ? 'uprof.delete_confirm' : 'uprof.delete'));
            del.disabled = active || v.profiles.length <= 1;
            del.onclick = async () => {
                if (uprofDelArm !== p.id) { // lần 1: chờ xác nhận 4 giây (xoá là mất cả combo + lịch sử của profile đó)
                    uprofDelArm = p.id;
                    clearTimeout(uprofDelTimer);
                    uprofDelTimer = setTimeout(() => { uprofDelArm = null; renderProfilesPanel(); }, 4000);
                    renderProfilesPanel();
                    return;
                }
                uprofDelArm = null;
                clearTimeout(uprofDelTimer);
                const r = await api.profilesRemove(p.id);
                state.profiles = r.view;
                renderProfileSelect();
                renderProfilesPanel();
                uprofMsg(r.ok ? t('uprof.removed', { name: profileName(p) }) : uprofErr(r), r.ok ? 'text-ok' : 'text-bad');
            };
            top.append(use, edit, del);
            row.appendChild(top);

            if (uprofEdit === p.id) {
                const ed = el('div', 'flex flex-wrap items-center gap-2');
                const nm = el('input', 'field w-48');
                nm.value = p.name;
                nm.maxLength = 40;
                nm.placeholder = t('uprof.name_label');
                const st = el('input', 'field w-60');
                st.value = p.accountId || '';
                st.placeholder = t('uprof.steam_label');
                const save = el('button', 'btn-primary h-7', t('uprof.save'));
                const cancel = el('button', 'btn h-7', t('uprof.cancel'));
                save.onclick = async () => {
                    const r = await api.profilesUpdate(p.id, { name: nm.value, steam: st.value });
                    state.profiles = r.view;
                    if (r.ok) uprofEdit = null;
                    uprofMsg(r.ok ? t('uprof.saved') : uprofErr(r), r.ok ? 'text-ok' : 'text-bad');
                    renderProfileSelect();
                    renderProfilesPanel();
                };
                cancel.onclick = () => { uprofEdit = null; renderProfilesPanel(); };
                [nm, st].forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') save.click(); if (e.key === 'Escape') cancel.click(); }; });
                ed.append(nm, st, save, cancel);
                row.appendChild(ed);
            }
            box.appendChild(row);
        });
    }
    $('uprof-add').onclick = async () => {
        const r = await api.profilesCreate($('uprof-new-name').value, $('uprof-new-steam').value, true);
        state.profiles = r.view;
        if (r.ok) {
            const np = r.view.profiles.find(p => p.id === r.id);
            $('uprof-new-name').value = '';
            $('uprof-new-steam').value = '';
            uprofMsg(t(r.switched ? 'uprof.added' : 'uprof.added_not_switched', { name: np ? profileName(np) : '' }), 'text-ok');
        } else uprofMsg(uprofErr(r), 'text-bad');
        renderProfileSelect();
        renderProfilesPanel();
    };
    ['uprof-new-name', 'uprof-new-steam'].forEach(id => { $(id).onkeydown = e => { if (e.key === 'Enter') $('uprof-add').click(); }; });

    // Đổi profile (bằng tay hoặc tự theo Steam ID khi vào trận): nạp lại cài đặt của người mới và vẽ lại màn đang xem.
    // Draft / hero đang chọn nằm ở tiến trình chính nên giữ nguyên.
    async function reloadForProfile() {
        state.settings = await api.getSettings();
        if (window.DotaBg) window.DotaBg.reload();
        state.hot = [];
        if (rightOrder === 'hot') applyHeroOrder();
        applyTheme();
        applyZoom();
        loadDamageProfiles().then(() => { if (state.screen === 'draft') renderDraft(); });
        renderModeScreen();
        go(state.screen); // chưa chọn mode (profile mới) thì màn Hot pick tự đưa về Chọn mode
    }
    api.onProfilesChanged(async view => {
        const switched = lastActiveProfile !== null && view.active !== lastActiveProfile;
        lastActiveProfile = view.active;
        state.profiles = view;
        renderProfileSelect();
        renderProfilesPanel();
        if (switched) await reloadForProfile();
        refreshDotaCfg();
    });
    api.onGsiGameState(() => refreshProfiles()); // vào / ra trận: bật / tắt ô đổi profile

    // ----- Cấu hình game Dota 2: lưu / khôi phục theo profile -----
    const DCFG_ERR = { name: 'dcfg.err_name', running: 'dcfg.err_running', notfound: 'dcfg.err_notfound', empty: 'dcfg.err_empty', missing: 'dcfg.err_missing', account: 'dcfg.err_account' };
    const dcfgMsg = (text, cls = 'text-muted') => { const m = $('dcfg-msg'); m.className = 'text-xs ' + cls; m.textContent = text || ''; };
    let dcfgArm = null;   // 'restore:<id>' / 'delete:<id>' đang chờ bấm lần 2
    let dcfgTimer = null;
    let dcfgView = null;
    const dcfgConfirm = (key, run) => {
        if (dcfgArm !== key) {
            dcfgArm = key;
            clearTimeout(dcfgTimer);
            dcfgTimer = setTimeout(() => { dcfgArm = null; renderDotaCfg(); }, 4000);
            renderDotaCfg();
            return;
        }
        dcfgArm = null;
        clearTimeout(dcfgTimer);
        run();
    };
    function renderDotaCfg() {
        const v = dcfgView;
        if (!v) return;
        const st = $('dcfg-state');
        st.className = 'text-xs ' + (v.found ? 'text-muted' : 'text-warn');
        st.textContent = !v.found ? t('dcfg.state_none')
            : v.accountMissing ? t('dcfg.state_account')
            : t('dcfg.state_ok', { cloud: v.cloud ? t('dcfg.yes') : t('dcfg.no'), user: v.ulocal ? t('dcfg.yes') : t('dcfg.no'), local: v.local ? t('dcfg.yes') : t('dcfg.no') });
        $('dcfg-save').disabled = !v.found;
        const box = $('dcfg-list');
        box.innerHTML = '';
        if (!v.snapshots.length) { box.appendChild(el('div', 'text-xs text-dim', t('dcfg.empty'))); return; }
        for (const m of v.snapshots) {
            const row = el('div', 'flex items-center gap-3 rounded-xl border border-line px-3 py-2');
            const info = el('div', 'flex-1 min-w-0');
            info.appendChild(el('div', 'text-sm font-semibold truncate', m.auto ? t('dcfg.auto_name') : m.name));
            info.appendChild(el('div', 'text-2xs text-dim', t('dcfg.meta', { when: new Date(m.savedAt).toLocaleString(window.i18nLang === 'vi' ? 'vi-VN' : 'en-US'), files: num(m.files), kb: num(Math.max(1, Math.round(m.bytes / 1024))) }) + (m.truncated ? ' · ' + t('dcfg.truncated') : '')));
            row.appendChild(info);
            const rk = 'restore:' + m.id;
            const rb = el('button', 'btn h-7', t(dcfgArm === rk ? 'dcfg.restore_confirm' : 'dcfg.restore'));
            rb.disabled = v.running;
            if (v.running) rb.dataset.tip = t('dcfg.err_running');
            rb.onclick = () => dcfgConfirm(rk, async () => {
                const r = await api.dotaCfgRestore(m.id);
                dcfgMsg(r.ok ? t('dcfg.restored', { n: num(r.restored) }) : t(DCFG_ERR[r.error] || 'dcfg.err_missing'), r.ok ? 'text-ok' : 'text-bad');
                refreshDotaCfg();
            });
            const dk = 'delete:' + m.id;
            const db = el('button', 'btn h-7', t(dcfgArm === dk ? 'dcfg.delete_confirm' : 'dcfg.delete'));
            db.onclick = () => dcfgConfirm(dk, async () => { await api.dotaCfgRemove(m.id); dcfgMsg(t('dcfg.removed'), 'text-ok'); refreshDotaCfg(); });
            row.appendChild(rb);
            row.appendChild(db);
            box.appendChild(row);
        }
    }
    async function refreshDotaCfg() {
        try { dcfgView = await api.dotaCfgStatus(); } catch { dcfgView = null; }
        renderDotaCfg();
    }
    $('dcfg-save').onclick = async () => {
        const r = await api.dotaCfgSave($('dcfg-name').value);
        if (r.ok) { $('dcfg-name').value = ''; dcfgMsg(t('dcfg.saved', { files: num(r.meta.files) }), 'text-ok'); } else dcfgMsg(t(DCFG_ERR[r.error] || 'dcfg.err_missing'), 'text-bad');
        refreshDotaCfg();
    };
    $('dcfg-name').onkeydown = e => { if (e.key === 'Enter') $('dcfg-save').click(); };

    // Tự co giãn theo cỡ cửa sổ: thiết kế gốc 1280×800; nhỏ hơn thì thu, to hơn (màn 2K / 4K) thì phóng. Nút A↑ A↓ nhân thêm lên trên.
    const BASE_W = 1280, BASE_H = 800;
    let winSize = [BASE_W, BASE_H];
    function autoScale() {
        const f = Math.min(winSize[0] / BASE_W, winSize[1] / BASE_H);
        return Math.max(0.7, Math.min(1.6, Math.round(f * 20) / 20)); // làm tròn 0,05 để khỏi nháy khi kéo cửa sổ
    }
    let lastZoom = 0;
    let zoomNudged = 0;
    async function applyZoom() {
        try { const cs = await api.contentSize(); if (cs && cs[0] >= 300 && cs[1] >= 300) winSize = cs; /* thu nhỏ xuống thanh tác vụ báo 0×0 → giữ cỡ cũ */ } catch { /* giữ cỡ cũ */ }
        const z = Math.round(autoScale() * (state.settings.fontScale || 1) * 100) / 100;
        if (z !== lastZoom) {
            lastZoom = z;
            api.setZoom(z);
            return;
        }
        // Zoom không đổi nhưng khung web không khớp cửa sổ (WebView2 còn giữ khung cũ sau phóng to / thu nhỏ
        // → nội dung co một góc, phần còn lại trống): đặt lại zoom lệch rất nhỏ rồi trả về để nó tính lại khung.
        const stale = Math.abs(window.innerWidth * z - winSize[0]) > 8 || Math.abs(window.innerHeight * z - winSize[1]) > 8;
        if (stale && Date.now() - zoomNudged > 400) {
            zoomNudged = Date.now();
            api.setZoom(z + 0.01);
            setTimeout(() => api.setZoom(z), 60);
        }
    }
    let zoomTimer = null;
    const onResized = () => { clearTimeout(zoomTimer); zoomTimer = setTimeout(() => { applyZoom(); setTimeout(applyZoom, 500); }, 150); };
    api.onWinResized(onResized);
    window.addEventListener('resize', onResized); // dự phòng: khung web đổi cỡ
    function stepZoom(dir) {
        const cur = state.settings.fontScale || 1;
        let i = ZOOMS.findIndex(z => z >= cur - 0.001);
        if (i < 0) i = 2;
        i = dir === 0 ? 2 : Math.max(0, Math.min(ZOOMS.length - 1, i + dir));
        saveSettings({ fontScale: ZOOMS[i] }).then(applyZoom);
    }
    $('btn-font-up').onclick = () => stepZoom(1);
    $('btn-font-down').onclick = () => stepZoom(-1);
    document.addEventListener('keydown', e => {
        if (!e.ctrlKey) return;
        if (e.key === '=' || e.key === '+') { e.preventDefault(); stepZoom(1); }
        if (e.key === '-') { e.preventDefault(); stepZoom(-1); }
        if (e.key === '0') { e.preventDefault(); stepZoom(0); }
    });
    function applyTheme() {
        const light = state.settings.theme === 'light';
        document.body.classList.toggle('light-theme', light);
        const btn = $('btn-theme');
        btn.removeAttribute('data-icon-done');
        btn.innerHTML = window.icon(light ? 'sun' : 'moon');
    }
    $('btn-theme').onclick = () => saveSettings({ theme: state.settings.theme === 'light' ? 'dark' : 'light' }).then(applyTheme);
    // ---------- 7 màu nhấn (data-accent trên <html>; shim.js đồng bộ mọi cửa sổ qua sự kiện theme:accent) ----------
    const ACCENT_HEX = { neon: '#22d3ee', sapphire: '#3b82f6', arcane: '#a855f7', dire: '#ef4444', ember: '#f97316', radiant: '#22c55e', aegis: '#eab308' };
    function accentDots(host, onPick) {
        host.innerHTML = '';
        const cur = document.documentElement.dataset.accent || 'neon';
        Object.entries(ACCENT_HEX).forEach(([key, hex]) => {
            const b = el('button', 'theme-dot' + (key === cur ? ' on' : ''));
            b.style.setProperty('--dot', hex);
            b.title = t('theme.c_' + key);
            b.setAttribute('aria-label', t('theme.c_' + key));
            b.setAttribute('aria-pressed', String(key === cur));
            b.onclick = () => onPick(key);
            host.appendChild(b);
        });
    }
    function renderAccent() {
        const pick = key => {
            window.dotaSetAccent(key); // đổi ngay ở cửa sổ này, không chờ server
            saveSettings({ accent: key });
            renderAccent();
        };
        accentDots($('accent-pop'), key => { pick(key); toggleAccentPop(false); });
        accentDots($('accent-settings'), pick);
    }
    function toggleAccentPop(open) {
        const pop = $('accent-pop');
        const on = open === undefined ? pop.classList.contains('hidden') : open;
        pop.classList.toggle('hidden', !on);
        $('btn-accent').setAttribute('aria-expanded', String(on));
    }
    $('btn-accent').onclick = e => { e.stopPropagation(); toggleAccentPop(); };
    document.addEventListener('click', e => { if (!e.target.closest('#accent-pop')) toggleAccentPop(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleAccentPop(false); });
    api.onAccent(() => setTimeout(renderAccent, 0)); // cửa sổ khác đổi màu -> cập nhật chấm đang chọn
    window.addEventListener('i18n-changed', renderAccent);
    renderAccent();
    // Ngôn ngữ: đổi → mọi cửa sổ đổi chữ tại chỗ; màn này vẽ lại màn đang xem (giữ draft, hero, trạng thái trận)
    window.addEventListener('i18n-changed', () => {
        $('lang-select').value = window.i18nLang;
        setStatus(!!state.gsi.connected, state.gsi.error); // chữ trạng thái kết nối theo trạng thái THẬT, không phải chữ mặc định trong HTML
        renderModeScreen();
        go(state.screen);
        api.updateGet().then(renderUpdate);
        renderProfileSelect();
        renderProfilesPanel();
        renderDotaCfg();
    });
    (() => {
        const sel = $('lang-select');
        (window.i18nLanguages || []).forEach(l => { const o = el('option', '', l.label); o.value = l.code; o.selected = l.code === window.i18nLang; sel.appendChild(o); });
        sel.onchange = () => saveSettings({ language: sel.value });
    })();

    api.onImagesDone(() => {
        state.imgVer = (state.imgVer || 0) + 1; // ảnh mới tải xong: các lưới có chữ ký (hot, combo…) dựng lại 1 lần để thay chữ bằng ảnh
        // Anh hero tai xong (may moi cai) -> ve lai danh sach de o anh trong duoc dien
        // chỉ thay đúng ô đang hiện chữ (thiếu ảnh) — ô đã có ảnh giữ nguyên <img>
        document.querySelectorAll('#hero-list .rp-cell > .img-fallback').forEach(fb => {
            const h = state.byId[fb.parentElement.dataset.id], src = h && heroImg(h);
            if (src) fb.replaceWith(imgOrText(src, h.name));
        });
        renderHeroList();
        if (['hot', 'draft', 'hero'].includes(state.screen)) go(state.screen);
    });


    // Khung phải chỉ có 1 lưới hero dựng 1 lần. 2 tab chỉ đổi THỨ TỰ các ô có sẵn:
    //  - Hero & Guide: theo bảng chữ cái
    //  - Hot pick: theo xếp hạng hot pick (dữ liệu tải 1 lần, cache trong state.hot; đổi mode / bậc / vị trí mới tải lại)
    // Không tạo lại ảnh, không gọi lại API khi bấm qua lại.
    let rightOrder = 'hero';
    let hotRank = new Map();      // heroId -> { rank, winrate, pickrate, picks }
    let hotRankFor = null;        // state.hot đã dựng hotRank
    function syncHotRank() {
        if (hotRankFor === state.hot) return;
        hotRankFor = state.hot;
        hotRank = new Map((state.hot || []).map((r, i) => [r.id, { rank: i + 1, winrate: r.winrate, pickrate: r.pickrate, picks: r.picks }]));
    }
    function orderedHeroes(list) {
        syncHotRank();
        const byName = (a, b) => a.name.localeCompare(b.name);
        if (rightOrder !== 'hot' || !hotRank.size) return [...list].sort(byName);
        return [...list].sort((a, b) => {
            const ra = hotRank.get(a.id), rb = hotRank.get(b.id);
            if (ra && rb) return ra.rank - rb.rank;
            if (ra || rb) return ra ? -1 : 1;
            return byName(a, b);
        });
    }
    // Huy hiệu trên ô: hạng + tỉ lệ thắng (chỉ khi đang xếp theo Hot pick)
    // Huy hiệu tạo 1 lần khi dựng ô (ẩn ở tab Hero); đổi tab / đổi mode chỉ đổi chữ, class, hidden.
    function setTxt(node, v) {
        const tn = node.firstChild;
        if (tn && tn.nodeType === 3 && !tn.nextSibling) { if (tn.data !== v) tn.data = v; }
        else if (node.textContent !== v) node.textContent = v;
    }
    function decorateCell(b) {
        let badge = b.querySelector('.rp-badge');
        if (!badge) {
            badge = el('span', 'rp-badge');
            const rk = el('b', ''), wv = el('span', '');
            rk.appendChild(document.createTextNode(''));
            wv.appendChild(document.createTextNode(''));
            badge.append(rk, wv);
            badge.hidden = true;
            b.appendChild(badge);
        }
        const hotOn = rightOrder === 'hot' && !evMode();   // tab Event: huy hiệu tier thay cho hạng hot pick
        const hot = hotOn ? hotRank.get(Number(b.dataset.id)) : null;
        const cold = hotOn && hotRank.size > 0 && !hot;
        if (b.classList.contains('rp-cold') !== cold) b.classList.toggle('rp-cold', cold);
        if (!hot) { if (!badge.hidden) badge.hidden = true; return; }
        const wr = Number(hot.winrate);
        const hasWr = Number.isFinite(wr) && wr > 0;     // chưa có tỉ lệ thắng: chỉ hiện hạng, không hiện "—"
        const cls = 'rp-badge' + (!hasWr ? '' : wr >= 0.52 ? ' up' : wr < 0.48 ? ' down' : '');
        if (badge.className !== cls) badge.className = cls;
        setTxt(badge.firstChild, '#' + hot.rank);
        const wv = badge.lastChild;
        setTxt(wv, hasWr ? pct(wr) : '');
        if (wv.hidden !== !hasWr) wv.hidden = !hasWr;
        const tip = t('hot.tile_tip', { name: (state.byId[b.dataset.id] || {}).name || '', n: num(hot.picks || 0) }) + ' · Pick ' + pct(hot.pickrate);
        if (badge.title !== tip) badge.title = tip;
        if (badge.hidden) badge.hidden = false;
    }
    // Đổi thứ tự hiển thị bằng CSS order (số chẵn); khối chi tiết lấy số lẻ ngay sau ô cuối hàng.
    function syncCellOrder() {
        const box = $('hero-list');
        if (!box) return;
        const cells = [...box.querySelectorAll('button.rp-cell')];
        const byId = new Map(cells.map(b => [Number(b.dataset.id), b]));
        const heroes = cells.map(b => state.byId[b.dataset.id]).filter(Boolean);
        if (evMode()) { eventOrder(cells); cells.forEach(decorateCell); }
        else orderedHeroes(heroes).forEach((h, i) => {
            const b = byId.get(h.id);
            if (!b) return;
            const o = String(i * 2);
            if (b.style.order !== o) b.style.order = o;
            decorateCell(b);
        });
        const ex = $('hero-expand');
        if (ex && heroView === 'detail') placeHeroExpand(ex, heroButton(state.heroId));
    }
    let orderRun = 0;
    async function applyHeroOrder() {
        const run = ++orderRun;
        const note = $('rp-hot-note');
        if (rightOrder === 'hot') {
            if (state.settings.mode === 'demo') {
                setTxt(note, t('rp.hot_demo'));
                note.classList.remove('hidden');
            } else {
                if (!state.hot.length) {
                    setTxt(note, t('rp.hot_loading'));
                    note.classList.remove('hidden');
                    try { await loadHot(); } catch { state.hot = []; }
                    if (run !== orderRun) return;
                }
                setTxt(note, state.hot.length ? t('rp.hot_note', { mode: modeLabel() }) : t('rp.hot_empty'));
                note.classList.remove('hidden');
            }
        } else note.classList.add('hidden');
        syncHotRank();
        // KHÔNG di chuyển / tạo node: chỉ đổi CSS order + chữ huy hiệu; khối chi tiết đang mở giữ nguyên (chỉ dời số order).
        // Vị trí cuộn do initRightTabs nhớ theo từng tab.
        syncCellOrder();
    }
    (function initRightTabs() {
        let rightTab = 'hero';   // tab đang hiện: hero | hot | item (item = danh sách item, pane riêng #rpane-item)
        // KHÔNG VẼ LẠI: mỗi tab dựng DOM 1 lần; đổi tab chỉ ẩn/hiện pane + đổi CSS order, nhớ vị trí cuộn từng tab,
        // khối chi tiết hero đang mở được giữ (sang tab Item chỉ tạm mở khoá panel trái).
        const scrollMem = { hero: 0, hot: 0, item: 0 };
        const show = name => {
            name = name === 'hot' ? 'hot' : name === 'item' ? 'item' : 'hero';
            const sc = $('split-right');
            if (name !== rightTab && sc) scrollMem[rightTab] = sc.scrollTop;
            document.querySelectorAll('[data-rtab]').forEach(b => { const on = b.dataset.rtab === name; if (b.classList.contains('on') !== on) b.classList.toggle('on', on); });
            const heroPane = $('rpane-hero'), itemPane = $('rpane-item');
            if (name === 'item') {
                if (rightTab !== 'item' && heroView === 'detail') setHeroFocus(null);
                if (heroPane) heroPane.classList.add('hidden');
                if (itemPane) itemPane.classList.remove('hidden');
                const was = rightTab;
                rightTab = 'item';
                if (window.DotaItems) window.DotaItems.show();
                if (was !== 'item' && sc) sc.scrollTop = scrollMem.item;
                return;
            }
            const was = rightTab;
            if (was === 'item') {
                if (window.DotaItems) window.DotaItems.close();
                if (itemPane) itemPane.classList.add('hidden');
                if (heroPane) heroPane.classList.remove('hidden');
                if (heroView === 'detail' && $('hero-expand')) setHeroFocus(state.heroId);
            }
            rightTab = name;
            if (rightOrder !== name || (name === 'hot' && !state.hot.length)) { rightOrder = name; applyHeroOrder(); }
            if (was !== name && sc) sc.scrollTop = scrollMem[name];
        };
        document.querySelectorAll('[data-rtab]').forEach(b => { b.onclick = () => show(b.dataset.rtab); });
        // Gọi từ chỗ khác: 'hot' = xếp theo Hot pick; 'hero' (mở chi tiết hero) giữ nguyên thứ tự đang xem,
        // nhưng nếu đang ở tab Item thì quay về lưới hero trước
        window.DotaRightTab = name => {
            if (name === 'hot') show('hot');
            else if (name === 'item') show('item');
            else if (rightTab === 'item') show(rightOrder === 'hot' ? 'hot' : 'hero');
        };
    })();

    // ---------- Bố cục 2 khung: kéo thanh giữa, nhớ tỉ lệ ----------
    function applySplit() {
        const pct = Number(state.settings.splitLeft);
        const v = Number.isFinite(pct) && pct >= 30 && pct <= 70 ? pct : 50;
        document.documentElement.style.setProperty('--split-left', v + '%');
    }
    (function initSplit() {
        const bar = $('split-bar');
        if (!bar) return;
        let dragging = false;
        const move = e => {
            if (!dragging) return;
            const box = $('app-split').getBoundingClientRect();
            if (!box.width) return;
            const pct = Math.min(70, Math.max(30, ((e.clientX - box.left) / box.width) * 100));
            document.documentElement.style.setProperty('--split-left', pct.toFixed(1) + '%');
        };
        const up = () => {
            if (!dragging) return;
            dragging = false;
            bar.classList.remove('on');
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', up);
            const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--split-left'));
            if (Number.isFinite(v)) saveSettings({ splitLeft: Math.round(v * 10) / 10 });
        };
        // Nháy đúp thanh giữa để trả về 50/50
        bar.ondblclick = () => {
            document.documentElement.style.setProperty('--split-left', '50%');
            saveSettings({ splitLeft: 50 });
        };
        bar.onmousedown = e => {
            e.preventDefault();
            dragging = true;
            bar.classList.add('on');
            document.addEventListener('mousemove', move);
            document.addEventListener('mouseup', up);
        };
    })();

    // Ô lọc hero: gõ đúng tên/viết tắt thì mở hero đó ở khung phải
    (function initHeroFilter() {
        const inp = $('hero-filter');
        if (!inp) return;
        inp.addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            const hit = matchHero(inp.value)[0];
            if (hit) openHeroGuide(hit.id);
        });
        inp.addEventListener('input', () => {
            renderHeroList();
            const hits = matchHero(inp.value.trim());
            if (hits.length === 1 && !state.pickEnemy) openHeroGuide(hits[0].id);
        });
    })();

    // Bấm hero: mở chi tiết NGAY TRONG LƯỚI (grid expansion), không popup.
    // #hero-pane nằm trong #hero-pane-home khi đóng; khi mở thì chuyển vào khối
    // .hero-expand chèn sau hàng của hero vừa bấm, rộng hết các cột.
    let heroView = 'list';
    function setHeroView(view) {
        heroView = view === 'detail' ? 'detail' : 'list';
        const btn = $('btn-hero-list');
        if (btn) {
            btn.removeAttribute('data-i18n');
            btn.removeAttribute('data-i18n-title');
            btn.classList.toggle('on', heroView === 'list');
            window.DotaShared.setText(btn, t('hero.list'));
            if (btn.title !== t('hero.list_tip')) btn.title = t('hero.list_tip');
        }
        return heroView;
    }
    window.DotaHeroView = setHeroView;
    window.DotaHeroViewState = () => heroView;

    function heroButton(id) {
        const list = $('hero-list');
        return list && id != null ? list.querySelector('button[data-id="' + id + '"]') : null;
    }
    // Mo chi tiet sau hang cua hero trong luoi; anchor la nut hero tuong ung.
    function openHeroExpand(id, anchor) {
        const list = $('hero-list'), pane = $('hero-pane');
        if (!list || !pane) return;
        anchor = anchor || heroButton(id);
        closeHeroExpand(true);              // bo khoi cu, giu #hero-pane
        setHeroView('detail');
        setHeroFocus(id);
        const token = ++expandToken;
        // 1) cuộn mượt tới hàng của hero trước, 2) rồi mới chèn khối + trượt mở
        //    → không còn cú giật do trình duyệt tự kéo trang về sau khi khối đã mở.
        scrollToAnchor(anchor, () => { if (token === expandToken) insertHeroExpand(id, anchor); });
    }
    let expandToken = 0;
    function scrollParentOf(node) {
        for (let n = node && node.parentElement; n; n = n.parentElement) {
            const oy = getComputedStyle(n).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
        }
        return null;
    }
    function scrollToAnchor(anchor, done) {
        const sc = anchor && scrollParentOf(anchor);
        if (!sc) { done(); return; }
        // trừ phần bị che bởi thanh dính (sticky) trên cùng của vùng cuộn, vd thanh lọc hero
        let cover = 0;
        const scTop = sc.getBoundingClientRect().top;
        sc.querySelectorAll(':scope > *, :scope > * > *, :scope > * > * > *').forEach(n => {   // chỉ 3 tầng đầu, không quét 127 ô
            if (n.contains(anchor) || getComputedStyle(n).position !== 'sticky') return;
            const r = n.getBoundingClientRect();
            if (r.height && r.top < scTop + 160) cover = Math.max(cover, r.bottom - scTop);   // các thanh dính xếp chồng ở đầu (tab + lọc)
        });
        const top = anchor.getBoundingClientRect().top - scTop + sc.scrollTop - cover - 8;
        const target = Math.max(0, Math.min(top, sc.scrollHeight - sc.clientHeight));
        if (Math.abs(sc.scrollTop - target) < 2 || REDUCED_MOTION || document.documentElement.classList.contains('perf-lite')) {
            sc.scrollTop = target; done(); return;
        }
        let fired = false;
        const fin = () => { if (fired) return; fired = true; sc.removeEventListener('scrollend', fin); clearTimeout(tm); done(); };
        const tm = setTimeout(fin, 450);       // dự phòng nếu WebView không có sự kiện scrollend
        sc.addEventListener('scrollend', fin);
        sc.scrollTo({ top: target, behavior: 'smooth' });
    }
    function insertHeroExpand(id, anchor) {
        const list = $('hero-list'), pane = $('hero-pane');
        if (!list || !pane || heroView !== 'detail') return;
        const box = el('div', 'hero-expand panel flex flex-col');
        box.id = 'hero-expand';
        box.style.gridColumn = '1 / -1';
        placeHeroExpand(box, anchor);
        list.appendChild(box);
        box.appendChild(pane);
        slideBox(box, true);
    }
    // Lưới hero xếp bằng CSS order (ô = số chẵn): khối chi tiết lấy order lẻ ngay sau ô cuối hàng của anchor.
    function placeHeroExpand(box, anchor) {
        if (!box) return;
        const inGrid = box.isConnected;
        if (inGrid) box.style.display = 'none';           // đo hàng khi chưa có khối chen giữa
        const last = anchor && anchor.isConnected ? rowEndOf(anchor) : null;
        if (inGrid) box.style.display = '';
        const o = last ? String((Number(last.style.order) || 0) + 1) : '-1';
        if (box.style.order !== o) box.style.order = o;
    }
    // Khi đang xem 1 hero: khoá toàn bộ panel trái (inert: không bấm, không Tab tới được),
    // làm mờ mọi hero khác ở panel phải; chỉ card đang xem còn sáng (bấm lại để đóng).
    function setHeroFocus(id) {
        const on = id != null;
        const left = $('app-left'), list = $('hero-list');
        if (left) { left.inert = on; left.classList.toggle('is-locked', on); }
        if (list) {
            list.classList.toggle('is-viewing', on);
            list.querySelectorAll('.rp-cell').forEach(c => {
                const me = on && String(c.dataset.id) === String(id);
                c.classList.toggle('is-current', me);
                c.tabIndex = on && !me ? -1 : 0;
                c.setAttribute('aria-disabled', on && !me ? 'true' : 'false');
            });
        }
    }
    // Trượt xuống khi mở, trượt lên khi đóng (tắt khi người dùng chọn giảm chuyển động)
    const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function slideBox(box, open, done) {
        // Chỉ opacity + transform (GPU), không animate chiều cao: khối hiện đủ cao ngay khung hình đầu,
        // không đo scrollHeight (tránh ép trình duyệt tính lại bố cục cả lưới 127 ô).
        if (REDUCED_MOTION || !box.animate || document.documentElement.classList.contains('perf-lite')) { if (done) done(); return; }
        const frames = [{ opacity: 0.35, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }];
        const anim = box.animate(open ? frames : frames.slice().reverse(), { duration: open ? 160 : 120, easing: open ? 'cubic-bezier(.2,.8,.2,1)' : 'ease-in', fill: open ? 'none' : 'forwards' });
        anim.onfinish = () => { if (done) done(); };
    }
    // Dong chi tiet: dua #hero-pane ve nha tam roi bo khoi khoi luoi.
    // keepState = true: đóng tức thì để dựng lại lưới / đổi hero (không trượt, không mở khoá).
    // keepState = false (người dùng đóng): trượt lên rồi mới bỏ khối, mở khoá panel trái + các hero.
    let closingBox = null;
    function closeHeroExpand(keepState) {
        const box = $('hero-expand'), pane = $('hero-pane'), home = $('hero-pane-home');
        const finish = () => {
            // chỉ đưa #hero-pane về nhà nếu nó còn nằm trong khối này (có thể đã sang khối của hero mới)
            if (pane && home && (!box ? pane.parentElement !== home : pane.parentElement === box)) home.appendChild(pane);
            if (box) box.remove();
            if (closingBox === box) closingBox = null;
        };
        if (!keepState) { setHeroView('list'); setHeroFocus(null); }
        if (box && !keepState) {
            if (closingBox === box) return;
            closingBox = box;
            box.id = '';                       // để mở hero khác ngay trong lúc khối cũ đang trượt lên
            slideBox(box, false, finish);
        } else finish();
    }
    window.DotaHeroModal = { open: id => openHeroExpand(id || state.heroId), close: closeHeroExpand };
    (function initHeroExpand() {
        const btn = $('btn-hero-list');
        if (btn) btn.onclick = () => { if (heroView === 'detail') closeHeroExpand(); else setHeroView('list'); };
        const back = $('btn-hero-back');
        if (back) back.onclick = () => closeHeroExpand();
        document.addEventListener('keydown', e => { const hp = $('rpane-hero'); if (e.key === 'Escape' && heroView === 'detail' && !(hp && hp.classList.contains('hidden'))) closeHeroExpand(); });
        setHeroView('list');
    })();

    // Tab Counter: Turbo luôn ẩn; Rank chỉ hiện khi đã pick >= 2 tướng địch
    function updateCounterTab() {
        const b = document.querySelector('#sug-tabs [data-sug="counter"]');
        if (!b) return;
        const can = state.settings.mode === 'rank' && state.draft.enemies.filter(Boolean).length >= 2;
        b.classList.toggle('hidden', !can);
        if (!can && state.sugMode === 'counter') {
            state.sugMode = 'meta';
            document.querySelectorAll('#sug-tabs [data-sug]').forEach(x => x.classList.toggle('on', x.dataset.sug === 'meta'));
        }
    }

    // ---------- Cộng đồng: đăng nhập thành viên + đăng bài ----------
    const cm = { data: null, mine: [], msg: '', err: '' };
    function cmInput(labelKey, value, type) {
        const wrap = el('label', 'flex flex-col gap-1 min-w-0 flex-1');
        wrap.appendChild(el('span', 'text-2xs text-muted', t(labelKey)));
        const inp = el('input', 'field');
        inp.type = type || 'text';
        inp.value = value || '';
        wrap.appendChild(inp);
        return { wrap, inp };
    }
    async function renderCommunity() {
        const box = $('cm-box');
        if (!box) return;
        if (!cm.data) {
            try { cm.data = await api.communityConfig(); } catch { cm.data = { base: '', loggedIn: false, user: null }; }
        }
        box.innerHTML = '';
        box.appendChild(el('div', 'text-xs text-muted', t('cm.sub')));

        // Địa chỉ server + nút kiểm tra
        const srv = cmInput('cm.server', cm.data.base);
        const row = el('div', 'flex items-end gap-2');
        row.appendChild(srv.wrap);
        const btnCheck = el('button', 'btn', t('cm.check'));
        row.appendChild(btnCheck);
        box.appendChild(row);
        const bReload = el('button', 'btn ml-auto', t('cm.reload_plugins'));
        row.appendChild(bReload);
        const status = el('div', 'text-2xs ' + (cm.err ? 'text-bad' : 'text-muted'), cm.msg || '');
        bReload.onclick = async () => {
            try {
                const n = await window.DotaPlugins.reload();
                cm.msg = t('cm.reload_ok', { n });
                cm.err = '';
            } catch (e) {
                cm.msg = String(e.message || e);
                cm.err = 'err';
            }
            renderCommunity();
        };
        btnCheck.onclick = async () => {
            cm.data = await api.communityBase(srv.inp.value.trim());
            try {
                const h = await api.communityPing();
                cm.msg = t('cm.ping_ok', { svc: h.service || h.ok });
                cm.err = '';
            } catch (e) {
                cm.msg = t('cm.ping_fail', { msg: String(e.message || e) });
                cm.err = 'err';
            }
            renderCommunity();
        };
        box.appendChild(status);

        if (!cm.data.loggedIn) {
            const email = cmInput('cm.email', '', 'email');
            const pass = cmInput('cm.password', '', 'password');
            const name = cmInput('cm.name', '');
            box.appendChild(email.wrap);
            box.appendChild(pass.wrap);
            box.appendChild(name.wrap);
            const btns = el('div', 'flex gap-2');
            const bLogin = el('button', 'btn-primary', t('cm.login'));
            const bReg = el('button', 'btn', t('cm.register'));
            btns.append(bLogin, bReg);
            box.appendChild(btns);
            const doAuth = async (fn) => {
                try {
                    cm.data = await fn();
                    cm.msg = ''; cm.err = '';
                } catch (e) {
                    cm.msg = String(e.message || e); cm.err = 'err';
                }
                renderCommunity();
            };
            bLogin.onclick = () => doAuth(() => api.communityLogin(email.inp.value.trim(), pass.inp.value));
            bReg.onclick = () => doAuth(() => api.communityRegister(email.inp.value.trim(), pass.inp.value, name.inp.value.trim()));
            return;
        }

        const u = cm.data.user || {};
        const head = el('div', 'flex items-center gap-2');
        head.appendChild(el('div', 'text-sm', t('cm.logged', { name: u.name || u.email || '' })));
        const bOut = el('button', 'btn ml-auto', t('cm.logout'));
        head.appendChild(bOut);
        box.appendChild(head);
        bOut.onclick = async () => { cm.data = await api.communityLogout(); cm.mine = []; renderCommunity(); };

        // Đăng bài: tiêu đề + ghi chú, kèm hero đang xem
        const hero = state.byId[state.heroId];
        const title = cmInput('cm.upload_title', hero ? `${hero.name} — guide` : '');
        const note = cmInput('cm.upload_note', '');
        box.appendChild(title.wrap);
        box.appendChild(note.wrap);
        const bUp = el('button', 'btn-primary', t('cm.upload'));
        box.appendChild(bUp);
        bUp.onclick = async () => {
            try {
                const body = { heroKey: hero ? hero.key : '', build: state.build || null };
                await api.communityUpload({
                    type: 'guide',
                    title: title.inp.value.trim(),
                    note: note.inp.value.trim(),
                    heroKey: hero ? hero.key : '',
                    patch: state.core && state.core.patch ? state.core.patch : '',
                    body,
                });
                cm.msg = t('cm.uploaded', { title: title.inp.value.trim() });
                cm.err = '';
                cm.mine = await api.communityMine();
            } catch (e) {
                cm.msg = String(e.message || e); cm.err = 'err';
            }
            renderCommunity();
        };

        // Bài của anh
        if (!cm.mine.length) {
            try { cm.mine = await api.communityMine(); } catch { cm.mine = []; }
        }
        box.appendChild(el('div', 'section-title mt-2', t('cm.mine')));
        if (!cm.mine.length) box.appendChild(el('div', 'text-xs text-dim', t('cm.empty')));
        cm.mine.forEach(it => {
            const line = el('div', 'panel p-2 flex flex-col gap-0.5');
            line.appendChild(el('div', 'text-xs font-semibold', it.title || ''));
            line.appendChild(el('div', 'text-2xs text-dim', `${it.type || ''} · ${it.heroKey || ''} · ${it.at || ''}`));
            if (it.note) line.appendChild(el('div', 'text-2xs text-muted', it.note));
            box.appendChild(line);
        });
    }

    // ---------- Xem nhanh tại chỗ (grid expansion) ----------
    function closeExpands() {
        document.querySelectorAll('.hero-expand').forEach(e => e.remove());
    }
    // Tim o cuoi hang cua `el` (theo cot thuc te cua grid) de chen khoi mo rong sau ca hang.
    function rowEndOf(el) {
        const parent = el.parentElement;
        if (!parent) return el;
        // theo vị trí hiển thị (lưới hero xếp bằng CSS order nên thứ tự DOM ≠ thứ tự trên màn hình)
        const kids = [...parent.children].filter(k => !k.classList.contains('hero-expand') && k.offsetParent);
        const top = el.offsetTop;
        let last = el;
        for (const k of kids) {
            if (Math.abs(k.offsetTop - top) <= 2 && k.offsetLeft > last.offsetLeft) last = k;
        }
        return last;
    }
    async function expandHeroInPlace(anchor, id) {
        const last = rowEndOf(anchor);
        if (last.nextElementSibling && last.nextElementSibling.classList.contains('hero-expand')) {
            last.nextElementSibling.remove();
            return;
        }
        closeExpands();
        const h = state.byId[id];
        if (!h) return;
        const box = el('div', 'hero-expand panel p-3 flex flex-col gap-2 w-full');
        box.style.gridColumn = '1 / -1';

        const head = el('div', 'flex items-center gap-3 min-w-0');
        head.appendChild(imgOrText(heroImg(h), h.name, 'w-20 rounded-lg border border-line'));
        const meta = el('div', 'min-w-0 flex-1');
        meta.appendChild(el('div', 'text-base font-semibold truncate', h.name));
        meta.appendChild(el('div', 'text-2xs text-muted', (h.roles || []).join(' · ')));
        const s = state.settings.mode === 'demo' ? null : state.settings.mode === 'turbo' ? h.turbo : h.brackets[state.settings.bracket];
        if (s && s.picks) meta.appendChild(el('div', 'text-2xs tabular-nums', t('hero.stats', { mode: modeLabel(), pct: pct(s.wins / s.picks), n: num(s.picks) })));
        head.appendChild(meta);
        box.appendChild(head);

        const grid = el('div', 'grid grid-cols-4 gap-2');
        grid.appendChild(el('div', 'text-2xs text-dim col-span-4', t('hero.loading_build')));
        box.appendChild(grid);
        last.after(box);

        let build = null;
        try { build = await api.heroBuild(id); } catch { build = null; }
        grid.innerHTML = '';
        if (!build || !build.length) {
            grid.appendChild(el('div', 'text-2xs text-dim col-span-4', t('common.no_data')));
            return;
        }
        build.forEach(phase => {
            const col = el('div', 'flex flex-col gap-1 min-w-0');
            col.appendChild(el('div', 'section-title', phase.label));
            phase.list.forEach(r => {
                const line = el('div', 'flex items-center gap-1 min-w-0');
                line.appendChild(imgOrText(itemImg(r.item), r.item.name, 'w-6 rounded'));
                line.appendChild(el('div', 'text-3xs truncate', r.item.name));
                col.appendChild(line);
            });
            if (!phase.list.length) col.appendChild(el('div', 'text-2xs text-dim', t('common.no_data')));
            grid.appendChild(col);
        });
    }

    // ---------- plugin JS ----------
    // Tep trong <storage>/plugins/*.js duoc nap sau cung, moi lan mo app.
    // Nho vay them module giao dien (vi du Event) khong phai build lai exe.
    window.DotaPlugins = {
        loaded: [],
        api: () => api,
        state: () => state,
        go: s => go(s),
        render: {},   // plugin dat ham ve vao day: DotaPlugins.render.ten = fn
    };
    async function loadPlugins(fresh) {
        if (!api.pluginsList) return 0;
        let files = [];
        try { files = await api.pluginsList(); } catch { return 0; }
        if (fresh) {
            document.querySelectorAll('script[data-plugin]').forEach(sc => sc.remove());
            window.DotaPlugins.loaded = [];
        }
        let n = 0;
        for (const f of (files || [])) {
            if (!f || !f.path || f.blocked || window.DotaPlugins.loaded.includes(f.name)) continue; // chữ ký sai/thiếu (bản phát hành) → không nạp
            if (f.unsigned) console.warn('plugin chưa ký (bản dev):', f.name);
            await new Promise(done => {
                const sc = document.createElement('script');
                sc.dataset.plugin = f.name;
                sc.src = window.__dotaFileSrc(f.path) + '?t=' + Date.now();
                sc.onload = done;
                sc.onerror = () => { console.warn('plugin loi:', f.name); done(); };
                document.body.appendChild(sc);
            });
            window.DotaPlugins.loaded.push(f.name);
            n++;
        }
        document.dispatchEvent(new CustomEvent('dota:plugins-ready'));
        return n;
    }
    // Nap lai plugin ngay, khong tat app
    window.DotaPlugins.reload = async () => {
        const n = await loadPlugins(true);
        if (window.DotaPlugins.render && Object.keys(window.DotaPlugins.render).length) go(state.screen);
        return n;
    };


    // ---------- tài khoản (khung trên cùng panel trái) ----------
    // Dùng chung 1 trạng thái với màn Cộng đồng (cm.data). Nguồn: sự kiện community:auth (đăng nhập / đăng ký /
    // đăng xuất / tự đăng nhập lúc mở app) — đăng nhập ở chỗ nào thì chỗ kia cũng thấy, không phải đăng nhập lại.
    const acct = { mode: 'login', msg: '', busy: false, menu: false, offline: false, email: '', name: '' };
    // Link web tài khoản: ưu tiên link trong cấu hình từ xa (config/app.json trên GitHub), không có thì <base>/...
    const acctWeb = path => {
        const L = (cm.data && cm.data.links) || {};
        if (path === '/account.html' && L.account) return L.account;
        if (path === '/account.html#forgot' && (L.forgot || L.account)) return L.forgot || (L.account + '#forgot');
        return ((cm.data && cm.data.base) || '').replace(/\/+$/, '') + path;
    };
    function onAuth(v) {
        if (!v) return;
        cm.data = v;
        acct.offline = !!v.offline;
        if (!v.loggedIn) { cm.mine = []; acct.menu = false; }
        renderAcct();
        if (isOpen('community')) renderCommunity();
        renderAcctChip();
        // 13/12: KHÔNG tự mở popup đăng nhập — ai cần thì bấm chip tài khoản trên header.
        // Còn phiên (token đã lưu) thì đã tự đăng nhập ngầm lúc mở app (community:auth).
    }
    function acctError(e) {
        const msg = String((e && e.message) || e || '');
        return /khong ket noi duoc server/.test(msg) ? t('acct.err_network') : msg;
    }
    async function acctSubmit(form) {
        if (acct.busy) return;
        acct.email = form.email.value.trim();
        acct.name = form.name ? form.name.value.trim() : acct.name;
        const pass = form.pass.value;
        if (!acct.email || !pass) { acct.msg = t('acct.err_empty'); renderAcct(); return; }
        acct.busy = true; acct.msg = '';
        renderAcct();
        try {
            const v = acct.mode === 'register'
                ? await api.communityRegister(acct.email, pass, acct.name)
                : await api.communityLogin(acct.email, pass);
            acct.busy = false;
            onAuth(v);
            if (v && v.loggedIn && window.DotaUx.kind() === 'acct') window.DotaUx.close();
            return;
        } catch (e) {
            acct.msg = acctError(e);
        }
        acct.busy = false;
        renderAcct();
    }
    function renderAcct() {
        const box = $('acct-box');
        if (!box) return;
        const d = cm.data || { loggedIn: false };
        box.innerHTML = '';
        if (window.DotaUx && window.DotaUx.kind() === 'acct') window.DotaUx.title(acctTitle());

        // Đã đăng nhập: 1 dòng nhỏ — chữ cái đầu + tên + menu
        if (d.loggedIn) {
            const u = d.user || {};
            const name = u.name || u.email || '';
            const row = el('div', 'acct-row');
            row.appendChild(el('span', 'acct-avatar', (name.trim()[0] || '?').toUpperCase()));
            const info = el('div', 'min-w-0 flex-1');
            info.appendChild(el('div', 'text-xs font-semibold truncate', name));
            info.appendChild(el('div', 'text-3xs truncate ' + (acct.offline ? 'text-warn' : 'text-dim'), acct.offline ? t('acct.offline') : (u.email && u.name ? u.email : t('acct.signed_in'))));
            row.appendChild(info);
            const more = el('button', 'btn-icon w-7 h-7 text-sm');
            more.innerHTML = window.icon(acct.menu ? 'x' : 'user');
            more.title = t('acct.menu');
            more.setAttribute('aria-expanded', String(acct.menu));
            more.onclick = () => { acct.menu = !acct.menu; renderAcct(); };
            row.appendChild(more);
            box.appendChild(row);
            if (acct.menu) {
                const menu = el('div', 'acct-menu');
                const web = el('button', 'acct-menu-item');
                web.innerHTML = window.icon('external-link');
                web.append(document.createTextNode(t('acct.web_account')));
                web.onclick = () => { window.DotaUx.close(); api.openExternal(acctWeb('/account.html')); };
                const out = el('button', 'acct-menu-item text-bad');
                out.innerHTML = window.icon('arrow-left');
                out.append(document.createTextNode(t('acct.logout')));
                out.onclick = async () => { acct.menu = false; window.DotaUx.close(); onAuth(await api.communityLogout()); };
                menu.append(web, out);
                box.appendChild(menu);
            }
            return;
        }

        // Chưa đăng nhập: khung đăng nhập / đăng ký gọn
        const reg = acct.mode === 'register';
        const form = el('form', 'acct-form');
        form.noValidate = true;
        const head = el('div', 'flex items-center gap-2');
        head.appendChild(el('span', 'section-title', reg ? t('acct.title_register') : t('acct.title_login')));
        const later = el('button', 'acct-link ml-auto', t('acct.later'));
        later.type = 'button';
        later.title = t('acct.later_tip');
        later.onclick = () => saveSettings({ acctLater: true }).then(() => { window.DotaUx.close(); renderAcct(); });
        head.appendChild(later);
        form.appendChild(head);
        const input = (type, ph, value, auto) => {
            const i = el('input', 'field acct-input');
            i.type = type; i.placeholder = ph; i.value = value || ''; i.autocomplete = auto;
            return i;
        };
        const fName = reg ? input('text', t('acct.name'), acct.name, 'nickname') : null;
        const fEmail = input('email', t('acct.email'), acct.email, 'email');
        const fPass = input('password', reg ? t('acct.password_new') : t('acct.password'), '', reg ? 'new-password' : 'current-password');
        if (fName) form.appendChild(fName);
        form.append(fEmail, fPass);
        if (acct.msg) form.appendChild(el('div', 'text-2xs text-bad', acct.msg));
        const submit = el('button', 'btn-primary w-full', acct.busy ? t('acct.wait') : (reg ? t('acct.register') : t('acct.login')));
        submit.type = 'submit';
        submit.disabled = acct.busy;
        form.appendChild(submit);
        const links = el('div', 'flex items-center gap-2');
        const sw = el('button', 'acct-link', reg ? t('acct.have_account') : t('acct.create'));
        sw.type = 'button';
        sw.onclick = () => { acct.mode = reg ? 'login' : 'register'; acct.msg = ''; acct.email = fEmail.value.trim(); renderAcct(); };
        links.appendChild(sw);
        if (!reg) {
            const forgot = el('button', 'acct-link ml-auto', t('acct.forgot'));
            forgot.type = 'button';
            forgot.onclick = () => api.openExternal(acctWeb('/account.html#forgot'));
            links.appendChild(forgot);
        }
        form.appendChild(links);
        form.onsubmit = e => { e.preventDefault(); acctSubmit({ email: fEmail, pass: fPass, name: fName }); };
        box.appendChild(form);
    }
    const acctTitle = () => {
        const d = cm.data || {};
        if (d.loggedIn) return t('acct.modal_account');
        return acct.mode === 'register' ? t('acct.title_register') : t('acct.title_login');
    };
    // Chip tài khoản trên header: chữ cái đầu + tên khi đã đăng nhập, "Đăng nhập" khi chưa
    function renderAcctChip() {
        const chip = $('acct-chip');
        if (!chip) return;
        const d = cm.data || {};
        chip.innerHTML = '';
        chip.classList.toggle('is-in', !!d.loggedIn);
        if (d.loggedIn) {
            const u = d.user || {};
            const name = u.name || u.email || '';
            chip.appendChild(el('span', 'acct-chip-av', (name.trim()[0] || '?').toUpperCase()));
            chip.appendChild(el('span', 'acct-chip-name', name));
            chip.title = acct.offline ? t('acct.offline') : name;
        } else {
            const ic = el('span', 'acct-chip-ic');
            ic.innerHTML = window.icon('user');
            chip.appendChild(ic);
            chip.appendChild(el('span', 'acct-chip-name', t('acct.login')));
            chip.title = t('acct.title_login');
        }
    }
    function openAcctModal() {
        acct.menu = true; acct.msg = '';
        renderAcct();
        window.DotaUx.open('acct', acctTitle(), $('acct-box'), { onClose: () => { acct.menu = false; } });
        const first = $('acct-box').querySelector('input');
        if (first) setTimeout(() => first.focus(), 30);
    }
    $('acct-chip').onclick = openAcctModal;
    window.DotaOpenAccount = openAcctModal;
    // Đổi ngôn ngữ tại chỗ: vẽ lại khung, giữ chữ đã gõ (email/tên giữ trong acct)
    window.addEventListener('i18n-changed', () => { renderAcct(); renderAcctChip(); });

    // ---------- khởi động ----------
    (async () => {
        state.settings = await api.getSettings();
        applyTheme();
        applyZoom();
        applySplit();
        api.profilesGet().then(v => { lastActiveProfile = v.active; state.profiles = v; renderProfileSelect(); renderProfilesPanel(); }).catch(() => {});
        try {
            state.core = await api.loadCore();
        } catch (err) {
            document.querySelector('main').innerHTML = '';
            document.querySelector('main').appendChild(el('div', 'p-8 text-bad', t('app.load_failed', { msg: err.message })));
            return;
        }
        window.__boot = window.__boot || {};
        window.__boot.core = Math.round(performance.now());
        state.heroes = state.core.heroes;
        state.items = state.core.items;
        // Ảnh còn thiếu / hỏng (lần trước mất mạng, file tải dở…): 20 giây sau khi mở app nhờ Rust kiểm + tải bù.
        // Tải xong Rust phát images:done -> shared.js tự thay khung chữ bằng ảnh thật.
        setTimeout(() => { if (api.imagesMissing) api.imagesMissing({ fetch: true }).then(r => { if (r && r.count) console.info('[images] thiếu', r.count, r.missing); }).catch(() => {}); }, 20000);
        state.imgBase = state.core.imgBase;
        state.heroes.forEach(h => { state.byId[h.id] = h; state.byKey[h.key] = h; });
        loadDamageProfiles().then(() => { if (state.screen === 'draft') renderDraft(); });
        api.itemTips().then(tips => { state.itemTips = tips; }).catch(() => {});
        showPatchNotice();
        api.updateGet().then(renderUpdate);
        api.onUpdate(renderUpdate);
        api.dataSyncGet().then(renderDataSync);
        api.onDataSync(renderDataSync);
        // Khung phai: ve ngay dot dau (36 hero), cac dot sau noi tiep
        renderHeroList();
        loadEvents().catch(() => {});   // không có event đang diễn ra -> ẩn tab Event
        renderModeScreen();
        state.hub = state.settings.mode === 'rank' ? 'ranked' : 'turbo';
        // Mở app luôn hỏi lại mode; chọn xong mới vào Draft
        go('mode');
        loadPlugins();
        // Tự đăng nhập: vẽ ngay theo token đã lưu, rồi hỏi server ngầm (không chặn giao diện; mất mạng thì vẫn giữ đăng nhập)
        api.onCommunityAuth(onAuth);
        api.communityConfig().then(v => { if (!cm.data) onAuth(v); }).catch(() => {});
        api.communityAuth().then(onAuth).catch(() => {});
    })();
})();
