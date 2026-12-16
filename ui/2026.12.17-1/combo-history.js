// Bảng lớn: màn "Combo" (xem / tự soạn combo theo hero) và "Lịch sử" (trận đã chơi, đối chiếu đồ / skill / combo).
// Dùng window.dota (preload) + DotaShared; renderer.js gọi DotaExtra.renderCombos / renderHistory khi chuyển màn.
(() => {
    const api = window.dota;
    const $ = id => document.getElementById(id);
    const { el, fmtClock, fileUrl, imgOrText, spellIcon, comboCard } = window.DotaShared;

    // Đồ bấm dùng hay gặp trong combo — hiện sẵn khi ô tìm đồ còn trống
    const COMMON_ITEMS = ['blink', 'overwhelming_blink', 'swift_blink', 'arcane_blink', 'black_king_bar', 'glimmer_cape', 'force_staff', 'hurricane_pike',
        'sheepstick', 'orchid', 'bloodthorn', 'nullifier', 'ethereal_blade', 'dagon', 'cyclone', 'wind_waker', 'rod_of_atos', 'gungir', 'abyssal_blade',
        'shivas_guard', 'refresher', 'veil_of_discord', 'spirit_vessel', 'urn_of_shadows', 'ghost', 'lotus_orb', 'pipe', 'crimson_guard', 'guardian_greaves',
        'silver_edge', 'invis_sword', 'manta', 'diffusal_blade', 'disperser', 'harpoon', 'meteor_hammer', 'blade_mail', 'heavens_halberd', 'gleipnir',
        'medallion_of_courage', 'solar_crest', 'soul_ring', 'phase_boots', 'travel_boots'];

    const st = { core: null, byId: {}, byKey: {}, itemByKey: {}, imgBase: '', search: '', heroId: null, data: null, edit: null, itemQuery: '', items: null };

    async function ensureCore() {
        if (st.core) return;
        st.core = await api.loadCore();
        st.imgBase = st.core.imgBase;
        st.core.heroes.forEach(h => { st.byId[h.id] = h; st.byKey[h.key] = h; });
        Object.values(st.core.items).forEach(it => { st.itemByKey[it.key] = it; });
    }
    const heroImg = h => window.DotaShared.imgSrc('hero', h && h.img, st.imgBase);
    const itemImg = it => window.DotaShared.imgSrc('item', it && (it.img || it.key), st.imgBase);
    const iconBtn = (icon, tip, onclick, cls = '') => {
        const b = el('button', 'btn-icon w-7 h-7 text-sm ' + cls);
        b.innerHTML = window.icon(icon);
        b.dataset.tip = tip;
        b.onclick = e => { e.stopPropagation(); onclick(); };
        return b;
    };

    // =====================================================================
    // Combo
    // =====================================================================
    async function renderCombos(heroId) {
        await ensureCore();
        if (st.forceHero) { heroId = st.forceHero; st.forceHero = null; }
        if (heroId && st.byId[heroId] && heroId !== st.heroId) { st.heroId = heroId; st.data = null; st.edit = null; }
        if (!st.heroId) st.heroId = (st.byKey.witch_doctor || st.core.heroes[0]).id;
        renderHeroList();
        const hk = st.byId[st.heroId].key;
        if (!st.data || st.data.hero !== hk) st.data = (await api.combosGet(hk)) || { hero: hk, source: null, combos: [], spells: {}, bar: [], groups: [], hiddenDefaults: [] };
        // vào lại màn Combo với cùng hero / cùng dữ liệu / không đang sửa -> giữ nguyên (không vẽ lại)
        const sig = JSON.stringify([window.i18nLang, hk, st.edit, st.data]);
        if (st.drawn === sig && $('cb-head').firstChild) return;
        st.drawn = sig;
        renderComboHead();
        renderComboList();
        renderEditor();
    }

    // danh sách hero bên trái: dựng 1 lần, tìm kiếm / chọn hero chỉ ẩn-hiện + đổi class (không dựng lại 127 nút)
    function renderHeroList() {
        const box = $('cb-heroes');
        const sig = JSON.stringify([window.i18nLang, st.core.heroes.map(h => [h.id, h.name, heroImg(h)])]);
        if (box.dataset.sig !== sig) {
            box.dataset.sig = sig;
            box.innerHTML = '';
            st.core.heroes.forEach(h => {
                const b = el('button', 'flex items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-hover');
                b.dataset.id = h.id;
                const img = imgOrText(heroImg(h), h.name, 'w-10 aspect-[16/9] object-cover rounded');
                b.append(img, el('span', 'truncate', h.name));
                b.onclick = () => { st.heroId = h.id; st.data = null; st.edit = null; renderCombos(); };
                box.appendChild(b);
            });
        }
        const q = st.search.trim().toLowerCase();
        const match = h => !q || h.name.toLowerCase().includes(q) || h.key.includes(q) || h.name.split(/[\s-]+/).map(w => w[0]).join('').toLowerCase() === q;
        for (const b of box.children) {
            const h = st.byId[b.dataset.id];
            if (!h) continue;
            const on = h.id === st.heroId;
            b.hidden = !match(h);
            b.classList.toggle('bg-accent/15', on); b.classList.toggle('text-fg', on); b.classList.toggle('text-muted', !on);
        }
    }
    $('cb-search').oninput = e => { st.search = e.target.value; renderHeroList(); };

    function renderComboHead() {
        const h = st.byId[st.heroId];
        const head = $('cb-head');
        head.innerHTML = '';
        head.className = 'flex flex-wrap items-center gap-3';
        const pic = imgOrText(heroImg(h), h.name, 'shrink-0 aspect-[16/9] object-cover rounded-lg border border-line');
        pic.style.width = '96px';
        head.appendChild(pic);
        const txt = el('div', 'min-w-0 flex-1');
        txt.appendChild(el('h2', 'text-lg font-semibold leading-tight', h.name));
        const src = el('div', 'text-2xs text-muted mt-0.5', st.data.source === 'knowledge'
            ? t('cb.src_seed')
            : t('cb.src_auto_short'));
        src.title = st.data.source === 'knowledge' ? t('cb.source_knowledge') : t('cb.source_auto');
        txt.appendChild(src);
        head.appendChild(txt);
        const bar = el('div', 'flex gap-1 w-full');
        (st.data.bar || []).forEach(a => bar.appendChild(spellIcon({ ...(st.data.spells[a.id] || a), icon: a.icon }, st.imgBase, 34)));
        head.appendChild(bar);
    }

    const userData = () => ({
        combos: st.data.combos.filter(c => c.custom).map(({ custom, ...c }) => c),
        hidden: [...(st.data.hiddenDefaults || [])],
    });
    async function saveUser(data) {
        st.data = await api.combosSave(st.byId[st.heroId].key, data);
        renderComboList();
        renderEditor();
    }

    function renderComboList() {
        const box = $('cb-list');
        box.innerHTML = '';
        const groups = st.data.groups || [];
        const ctx = { imgBase: st.imgBase, orbs: {} };
        groups.forEach(g => {
            const list = st.data.combos.filter(c => c.group === g.id);
            if (!list.length) return;
            box.appendChild(el('div', 'section-title mt-2', g.label));
            list.forEach(c => {
                const card = el('div', 'panel p-3 flex items-start gap-2' + (st.edit && st.edit.id === c.id ? ' border-accent' : ''));
                const body = comboCard(c, st.data, ctx);
                body.classList.add('flex-1', 'min-w-0');
                card.appendChild(body);
                const acts = el('div', 'flex shrink-0');
                if (c.custom) {
                    acts.appendChild(iconBtn('pencil', t('cb.edit_this'), () => { st.edit = { ...c, steps: [...c.steps] }; renderComboList(); renderEditor(); }));
                    acts.appendChild(iconBtn('trash-2', t('cb.delete_mine'), () => {
                        const d = userData();
                        d.combos = d.combos.filter(x => x.id !== c.id);
                        if (st.edit && st.edit.id === c.id) st.edit = null;
                        saveUser(d);
                    }, 'hover:text-bad'));
                } else {
                    acts.appendChild(iconBtn('copy', t('cb.fork'), () => {
                        st.edit = { id: 'my_' + Date.now(), group: c.group, name: c.name, steps: [...c.steps], tip: c.tip || '', replaces: c.id };
                        renderComboList(); renderEditor(); focusEditor();
                    }));
                    acts.appendChild(iconBtn('eye-off', t('cb.hide'), () => { const d = userData(); d.hidden.push(c.id); saveUser(d); }));
                }
                card.appendChild(acts);
                box.appendChild(card);
            });
        });
        if (!st.data.combos.length) box.appendChild(el('div', 'text-sm text-muted', t('cb.empty')));
        const hidden = st.data.hiddenDefaults || [];
        if (hidden.length) {
            const row = el('div', 'flex items-center gap-2 text-2xs text-dim mt-2');
            row.appendChild(el('span', '', t('cb.hidden_count', { n: hidden.length })));
            const b = el('button', 'btn h-6 text-2xs', t('cb.unhide_all'));
            b.onclick = () => { const d = userData(); d.hidden = []; saveUser(d); };
            row.appendChild(b);
            box.appendChild(row);
        }
    }
    function focusEditor() {
        const box = $('cb-editor');
        if (box) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    $('cb-new').onclick = () => {
        if (!st.data) return;
        st.edit = { id: 'my_' + Date.now(), group: 'pickoff', name: '', steps: [], tip: '' };
        renderComboList();
        renderEditor();
        focusEditor();
    };

    function renderEditor() {
        const box = $('cb-editor');
        box.innerHTML = '';
        const e = st.edit;
        if (!e) {
            box.appendChild(el('div', 'section-title', t('cb.editor')));
            box.appendChild(el('p', 'text-xs text-muted', t('cb.editor_help')));
            box.appendChild(el('p', 'text-xs text-muted', t('cb.editor_help2')));
            return;
        }
        box.appendChild(el('div', 'section-title', e.replaces ? t('cb.fork_title') : (st.data.combos.some(c => c.id === e.id) ? t('cb.edit_title') : t('cb.new_title'))));
        const name = el('input', 'field w-full');
        name.placeholder = t('cb.name_ph');
        name.value = e.name;
        name.oninput = () => { e.name = name.value; };
        const group = el('select', 'field w-full');
        (st.data.groups || []).forEach(g => { const o = el('option', '', g.label); o.value = g.id; o.selected = g.id === e.group; group.appendChild(o); });
        group.onchange = () => { e.group = group.value; };
        const row = el('div', 'grid grid-cols-2 gap-2');
        row.append(name, group);
        box.appendChild(row);

        // các bước đã chọn
        box.appendChild(el('div', 'section-title mt-1', t('cb.order')));
        const steps = el('div', 'flex flex-wrap items-center gap-1 min-h-[44px] rounded-lg border border-dashed border-line2 p-1.5');
        if (!e.steps.length) steps.appendChild(el('span', 'text-2xs text-dim px-1', t('cb.add_step_help')));
        e.steps.forEach((sp, i) => {
            const info = st.data.spells[sp] || spellInfo(sp);
            const wrap = el('span', 'inline-flex flex-col items-center gap-0.5');
            wrap.appendChild(spellIcon(info, st.imgBase, 36));
            const ctl = el('span', 'flex');
            if (i > 0) ctl.appendChild(iconBtn('arrow-left', t('cb.move_earlier'), () => { [e.steps[i - 1], e.steps[i]] = [e.steps[i], e.steps[i - 1]]; renderEditor(); }, 'w-5 h-5 text-2xs'));
            ctl.appendChild(iconBtn('x', t('cb.remove_step'), () => { e.steps.splice(i, 1); renderEditor(); }, 'w-5 h-5 text-2xs hover:text-bad'));
            if (i < e.steps.length - 1) ctl.appendChild(iconBtn('arrow-right', t('cb.move_later'), () => { [e.steps[i + 1], e.steps[i]] = [e.steps[i], e.steps[i + 1]]; renderEditor(); }, 'w-5 h-5 text-2xs'));
            wrap.appendChild(ctl);
            steps.appendChild(wrap);
            if (i < e.steps.length - 1) steps.appendChild(el('span', 'text-dim mb-5', '›'));
        });
        box.appendChild(steps);

        // bảng chọn skill
        box.appendChild(el('div', 'section-title mt-1', 'Skill'));
        const skills = el('div', 'flex flex-wrap gap-1');
        const ids = [...new Set([...(st.data.bar || []).map(a => a.id), ...Object.keys(st.data.spells).filter(k => !k.startsWith('item_'))])];
        ids.forEach(id => {
            const b = el('button', 'rounded-md hover:ring-2 hover:ring-accent');
            b.appendChild(spellIcon(st.data.spells[id] || spellInfo(id), st.imgBase, 36));
            b.onclick = () => { if (e.steps.length < 8) { e.steps.push(id); renderEditor(); } };
            skills.appendChild(b);
        });
        box.appendChild(skills);

        // bảng chọn đồ
        const itemHead = el('div', 'flex items-center gap-2 mt-1');
        itemHead.appendChild(el('span', 'section-title', t('cb.items')));
        const q = el('input', 'field h-7 ml-auto w-44 text-xs');
        q.placeholder = t('cb.item_search_ph');
        q.value = st.itemQuery;
        itemHead.appendChild(q);
        box.appendChild(itemHead);
        const itemsBox = el('div', 'flex flex-wrap gap-1');
        const drawItems = () => {
            itemsBox.innerHTML = '';
            const query = st.itemQuery.trim().toLowerCase();
            const list = query
                ? (st.items || []).filter(it => it.dname.toLowerCase().includes(query) || it.key.includes(query.replace(/\s+/g, '_'))).slice(0, 40)
                : COMMON_ITEMS.map(k => (st.items || []).find(it => it.key === k)).filter(Boolean);
            list.forEach(it => {
                const b = el('button', 'rounded-md hover:ring-2 hover:ring-accent');
                b.appendChild(spellIcon({ name: it.dname, icon: 'items/' + it.img, item: true }, st.imgBase, 36));
                b.onclick = () => { if (e.steps.length < 8) { e.steps.push('item_' + it.key); renderEditor(); } };
                itemsBox.appendChild(b);
            });
            if (!list.length) itemsBox.appendChild(el('span', 'text-2xs text-dim', t('cb.no_items')));
        };
        q.oninput = () => { st.itemQuery = q.value; drawItems(); };
        box.appendChild(itemsBox);
        if (!st.items) api.combosItems().then(list => { st.items = list; drawItems(); });
        else drawItems();

        const tip = el('textarea', 'field w-full h-16 py-1.5 text-xs');
        tip.placeholder = t('cb.note_ph');
        tip.value = e.tip || '';
        tip.oninput = () => { e.tip = tip.value; };
        box.appendChild(tip);

        const acts = el('div', 'flex gap-2');
        const save = el('button', 'btn-primary');
        save.innerHTML = window.icon('save') + t('cb.save');
        save.disabled = !e.steps.length;
        save.onclick = async () => {
            const d = userData();
            const combo = { id: e.id, group: e.group, name: e.name.trim() || autoName(e), steps: e.steps, tip: e.tip };
            const i = d.combos.findIndex(c => c.id === e.id);
            if (i >= 0) d.combos[i] = combo; else d.combos.push(combo);
            if (e.replaces && !d.hidden.includes(e.replaces)) d.hidden.push(e.replaces);
            st.edit = null;
            await saveUser(d);
        };
        const cancel = el('button', 'btn', t('common.cancel'));
        cancel.onclick = () => { st.edit = null; renderComboList(); renderEditor(); };
        acts.append(save, cancel);
        box.appendChild(acts);
        window.hydrateIcons && window.hydrateIcons(box);
    }
    function spellInfo(id) {
        if (id.startsWith('item_')) {
            const it = st.itemByKey[id.slice(5)];
            return { name: it ? it.name : id.slice(5), icon: it && it.img ? 'items/' + it.img : null, item: true };
        }
        return { name: id, icon: 'abilities/' + id + '.png' };
    }
    const autoName = e => ((st.data.groups || []).find(g => g.id === e.group) || {}).label || t('cb.my_combo');

    api.onCombosChanged(key => {
        if (st.data && st.heroId && st.byId[st.heroId].key === key && !st.edit) { st.data = null; if (document.getElementById('screen-combo').classList.contains('on')) renderCombos(); }
    });

    // =====================================================================
    // Lịch sử
    // =====================================================================
    const hs = { list: [], filter: 'all', selected: null, builds: {} };
    const RESULT = { get win() { return [t('hs.win'), 'text-ok']; }, get loss() { return [t('hs.loss'), 'text-bad']; }, get unfinished() { return [t('hs.unfinished'), 'text-warn']; }, get unknown() { return [t('hs.unknown'), 'text-dim']; } };
    const fmtDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(window.i18nLang === 'vi' ? 'vi-VN' : 'en-US', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
    const kda = s => `${s.kills || 0}/${s.deaths || 0}/${s.assists || 0}`;

    async function renderHistory() {
        await ensureCore();
        hs.list = (await api.historyList()) || [];
        window.DotaGuides.renderMine($('hs-guides'));
        const sel = $('hs-filter');
        const heroIds = [...new Set(hs.list.map(g => g.heroId))];
        // KHÔNG VẼ LẠI: ô lọc / danh sách / chi tiết chỉ dựng lại khi dữ liệu đổi (mở lại màn Lịch sử = giữ nguyên)
        const fsig = JSON.stringify([window.i18nLang, hs.list.map(g => [g.id, g.heroId])]);
        if (sel.dataset.sig !== fsig) {
        sel.dataset.sig = fsig;
        sel.innerHTML = '';
        const all = el('option', '', t('hs.all_heroes'));
        all.value = 'all';
        sel.appendChild(all);
        heroIds.map(id => st.byId[id]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)).forEach(h => {
            const n = hs.list.filter(g => g.heroId === h.id).length;
            const o = el('option', '', `${h.name} (${n})`);
            o.value = h.id;
            sel.appendChild(o);
        });
        }
        if (hs.filter !== 'all' && !heroIds.includes(Number(hs.filter))) hs.filter = 'all';
        sel.value = String(hs.filter);
        renderHistoryList();
        if (hs.selected && !hs.list.some(g => g.id === hs.selected)) hs.selected = null;
        if (!hs.selected && hs.list.length) hs.selected = shown()[0] && shown()[0].id;
        renderHistoryDetail();
    }
    const shown = () => hs.list.filter(g => hs.filter === 'all' || g.heroId === Number(hs.filter));
    $('hs-filter').onchange = e => { hs.filter = e.target.value; hs.selected = shown()[0] && shown()[0].id; renderHistoryList(); renderHistoryDetail(); };

    function renderHistoryList() {
        const box = $('hs-list');
        const games = shown();
        const lsig = JSON.stringify([window.i18nLang, hs.selected, hs.filter, games.map(g => [g.id, g.result, g.heroId, g.stats])]);
        if (box.dataset.sig === lsig) return;
        box.dataset.sig = lsig;
        box.innerHTML = '';
        const decided = games.filter(g => g.result === 'win' || g.result === 'loss');
        const wins = decided.filter(g => g.result === 'win').length;
        window.DotaShared.setText($('hs-count'), games.length ? t('hs.count', { n: games.length }) + (decided.length ? t('hs.winrate', { pct: Math.round(wins / decided.length * 100) }) : '') : '');
        if (!games.length) {
            box.appendChild(el('div', 'text-xs text-muted p-2', t('hs.empty')));
            return;
        }
        games.forEach(g => {
            const h = st.byId[g.heroId];
            const [rl, rc] = RESULT[g.result] || RESULT.unknown;
            const b = el('button', 'flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover' + (g.id === hs.selected ? ' bg-accent/15' : ''));
            b.appendChild(imgOrText(heroImg(h), h ? h.name : '?', 'w-14 aspect-[16/9] object-cover rounded'));
            const txt = el('div', 'min-w-0 flex-1');
            const l1 = el('div', 'flex items-center gap-2');
            l1.append(el('span', 'text-sm font-medium truncate', h ? h.name : 'Hero ' + g.heroId), el('span', 'text-2xs font-semibold ml-auto ' + rc, rl));
            const l2 = el('div', 'flex items-center gap-2 text-3xs text-dim tabular-nums');
            l2.append(el('span', '', kda(g.stats || {})), el('span', '', fmtClock((g.stats || {}).duration || 0)), el('span', 'ml-auto', fmtDate(g.startedAt)));
            txt.append(l1, l2);
            b.appendChild(txt);
            b.onclick = () => { hs.selected = g.id; renderHistoryList(); renderHistoryDetail(); };
            box.appendChild(b);
        });
    }

    async function getBuild(heroId) {
        if (!hs.builds[heroId]) { try { hs.builds[heroId] = await api.heroBuild(heroId); } catch { hs.builds[heroId] = []; } }
        return hs.builds[heroId];
    }

    async function renderHistoryDetail(force) {
        const box = $('hs-detail');
        const dsig = JSON.stringify([window.i18nLang, hs.selected, hs.list.length, (hs.list.find(g => g.id === hs.selected) || {}).result]);
        if (!force && box.dataset.sig === dsig) return;
        box.dataset.sig = dsig;
        box.innerHTML = '';
        if (!hs.selected) {
            box.appendChild(el('div', 'text-muted m-auto text-center max-w-md', hs.list.length ? t('hs.pick_left') : t('hs.play_first')));
            return;
        }
        const id = hs.selected;
        const g = await api.historyGet(id);
        if (!g || hs.selected !== id) return;
        const h = st.byId[g.heroId] || { name: 'Hero ' + g.heroId };
        const [combos, build, stats] = await Promise.all([
            h.key ? api.combosGet(h.key) : null, getBuild(g.heroId), api.historyHeroStats(g.heroId),
        ]);
        if (hs.selected !== id) return;
        const spells = (combos && combos.spells) || {};
        const s = g.stats || {};
        const [rl, rc] = RESULT[g.result] || RESULT.unknown;

        // đầu trang
        // đầu trang: bảng trái hẹp → các nút tự xuống hàng, không bóp phần số liệu thành 1 cột chữ
        const head = el('div', 'flex items-center gap-4 flex-wrap');
        head.appendChild(imgOrText(heroImg(h), h.name, 'w-36 aspect-[16/9] object-cover rounded-lg border border-line'));
        const ht = el('div', 'min-w-0 flex-1');
        const l1 = el('div', 'flex items-center gap-2');
        l1.append(el('h2', 'text-2xl font-semibold', h.name), el('span', 'text-lg font-semibold ' + rc, rl));
        ht.appendChild(l1);
        ht.appendChild(el('div', 'text-xs text-muted mt-1', [fmtDate(g.startedAt), g.mode === 'turbo' ? 'Turbo' : g.mode === 'rank' ? 'Rank' : g.mode === 'demo' ? 'Demo' : '', g.matchId ? 'Match ' + g.matchId : ''].filter(Boolean).join(' · ')));
        const nums = el('div', 'flex flex-wrap gap-x-4 gap-y-1 text-sm mt-2 tabular-nums');
        [['K/D/A', kda(s)], [t('hs.duration'), fmtClock(s.duration || 0)], [t('hs.level'), s.level || 0], ['LH/DN', `${s.lastHits || 0}/${s.denies || 0}`], ['GPM', s.gpm || 0], ['XPM', s.xpm || 0]]
            .forEach(([k, v]) => { const n = el('span', 'text-muted'); n.append(document.createTextNode(k + ' '), el('b', 'text-fg', String(v))); nums.appendChild(n); });
        ht.appendChild(nums);
        head.appendChild(ht);
        const acts = el('div', 'ml-auto flex gap-2 flex-wrap');
        if (h.key) {
            const cb = el('button', 'btn whitespace-nowrap');
            cb.innerHTML = window.icon('zap') + 'Combo ' + h.name;
            cb.onclick = () => { if (window.DotaGo) { st.forceHero = g.heroId; window.DotaGo('combo'); } };
            acts.appendChild(cb);
        }
        if (api.hubMemoryGet && (g.matchId || g.mode === 'demo')) {
            // Điểm tập quan sát & ghi nhớ (hẹn giờ chế độ "tự nhớ" của hub trong trận)
            const mem = await api.hubMemoryGet(g.matchId || 'demo').catch(() => null);
            if (mem && mem.n) ht.appendChild(el('div', 'text-xs mt-1 text-accent', t('hub.mem_history', { ok: mem.ok, n: mem.n, err: mem.avgErr })));
        }
        if (g.matchId) {
            const od = el('button', 'btn');
            od.innerHTML = window.icon('external-link') + 'OpenDota';
            od.onclick = () => api.openExternal('https://www.opendota.com/matches/' + g.matchId);
            acts.appendChild(od);
        }
        if ((g.items || []).length || ((g.capture && g.capture.events) || []).length) {
            const gb = el('button', 'btn whitespace-nowrap');
            gb.innerHTML = window.icon(g.guideId ? 'refresh-cw' : 'plus') + t(g.guideId ? 'guide.card_again' : 'guide.make_from_match');
            if (g.guideId) gb.title = t('guide.card_has');
            gb.onclick = () => window.DotaGuides.openCreate(g.id, { onClose: () => renderHistoryDetail(true) });
            acts.appendChild(gb);
        }
        const del = el('button', 'btn hover:text-bad');
        del.innerHTML = window.icon('trash-2') + t('common.delete');
        del.onclick = async () => {
            if (del.dataset.armed) { await api.historyDelete(g.id); hs.selected = null; renderHistory(); return; }
            del.dataset.armed = '1';
            del.innerHTML = window.icon('trash-2') + t('common.confirm_delete');
            setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.innerHTML = window.icon('trash-2') + t('common.delete'); } }, 3000);
        };
        acts.appendChild(del);
        head.appendChild(acts);
        box.appendChild(head);

        // đồ mua theo thời gian, so với giờ trung bình của chính anh trên hero này
        const avg = Object.fromEntries((stats.items || []).map(x => [x.key, x.avgTime]));
        const popular = new Set();
        (build || []).forEach((phase, i) => { if (i >= 1) phase.list.slice(0, 4).forEach(r => popular.add(r.item.key)); });
        const itemsPanel = el('div', 'panel p-4 flex flex-col gap-3');
        itemsPanel.appendChild(el('div', 'section-title', t('hs.items_bought')));
        const tl = el('div', 'flex flex-wrap gap-2');
        const bought = (g.items || []).filter(x => { const it = st.itemByKey[x.item]; return it && (it.cost >= 500 || x.t > 0); });
        bought.forEach(x => {
            const it = st.itemByKey[x.item] || { name: x.item };
            const cell = el('div', 'flex flex-col items-center gap-0.5 w-14');
            const chip = el('div', 'item-chip' + (popular.has(x.item) ? ' border-accent' : ''));
            chip.appendChild(imgOrText(itemImg(it), it.name));
            chip.dataset.tip = it.name + (popular.has(x.item) ? t('hs.in_popular') : '');
            cell.appendChild(chip);
            cell.appendChild(el('span', 'text-3xs tabular-nums', fmtClock(x.t)));
            const a = avg[x.item];
            if (a != null && stats.games > 1 && Math.abs(x.t - a) >= 60) {
                const diff = x.t - a;
                cell.appendChild(el('span', 'text-3xs tabular-nums ' + (diff > 0 ? 'text-warn' : 'text-ok'), (diff > 0 ? '+' : '−') + fmtClock(Math.abs(diff))));
            }
            tl.appendChild(cell);
        });
        if (!bought.length) tl.appendChild(el('div', 'text-xs text-muted', t('hs.no_items')));
        itemsPanel.appendChild(tl);
        const missing = [...popular].filter(k => !(g.items || []).some(x => x.item === k)).map(k => st.itemByKey[k]).filter(it => it && it.cost >= 2000).slice(0, 6);
        if (missing.length && (s.duration || 0) > 900) {
            const row = el('div', 'flex flex-wrap items-center gap-2 text-2xs text-muted');
            row.appendChild(el('span', '', t('hs.missed_popular', { hero: h.name })));
            missing.forEach(it => { const c = el('div', 'item-chip w-10'); c.appendChild(imgOrText(itemImg(it), it.name)); c.dataset.tip = it.name; row.appendChild(c); });
            itemsPanel.appendChild(row);
        }
        itemsPanel.appendChild(el('p', 'text-3xs text-dim', t('hs.items_legend', { hero: h.name })));
        box.appendChild(itemsPanel);

        // thứ tự nâng skill + combo đã bấm
        const grid = el('div', 'grid grid-cols-2 gap-4');
        const sk = el('div', 'panel p-4 flex flex-col gap-2');
        sk.appendChild(el('div', 'section-title', t('hs.skill_order')));
        const skRow = el('div', 'flex flex-wrap gap-1');
        (g.skills || []).forEach((x, i) => {
            const cell = el('div', 'flex flex-col items-center gap-0.5');
            const info = spells[x.ability] || { name: x.ability, icon: 'abilities/' + x.ability + '.png' };
            cell.appendChild(spellIcon({ ...info, keys: info.keys && info.keys.length === 1 ? info.keys : '' }, st.imgBase, 28));
            cell.appendChild(el('span', 'text-3xs text-dim tabular-nums', String(x.heroLevel || i + 1)));
            skRow.appendChild(cell);
        });
        if (!(g.skills || []).length) skRow.appendChild(el('div', 'text-xs text-muted', t('hs.not_recorded')));
        sk.appendChild(skRow);
        sk.appendChild(el('p', 'text-3xs text-dim', t('hs.skill_legend')));
        grid.appendChild(sk);

        const cbp = el('div', 'panel p-4 flex flex-col gap-2');
        cbp.appendChild(el('div', 'section-title', t('hs.combos_used')));
        (g.combos || []).forEach(c => {
            const row = el('div', 'flex items-center gap-2');
            row.appendChild(el('span', 'text-3xs text-dim tabular-nums w-10', fmtClock(c.t)));
            row.appendChild(el('span', 'text-xs font-medium', c.name));
            const icons = el('span', 'flex items-center gap-0.5 ml-auto');
            (c.steps || []).forEach(sp => icons.appendChild(spellIcon(spells[sp] || spellInfo(sp), st.imgBase, 22)));
            row.appendChild(icons);
            cbp.appendChild(row);
        });
        if (!(g.combos || []).length) cbp.appendChild(el('div', 'text-xs text-muted', t('hs.no_combos')));
        grid.appendChild(cbp);
        box.appendChild(grid);

        // đối chiếu với các trận khác cùng hero
        const cmp = el('div', 'panel p-4 flex flex-col gap-3');
        cmp.appendChild(el('div', 'section-title', t('hs.compare', { n: stats.games, hero: h.name })));
        if (stats.decided) {
            cmp.appendChild(el('div', 'text-sm', t('hs.compare_wins', { w: stats.wins, n: stats.decided, pct: Math.round(stats.wins / stats.decided * 100) })));
            const table = el('table', 'w-full text-xs tabular-nums');
            const thead = el('tr', 'text-dim text-left');
            [t('hs.col_item'), t('hs.col_games'), t('hs.col_winrate'), t('hs.col_avg_min')].forEach(h => thead.appendChild(el('th', 'font-normal pb-1', h)));
            table.appendChild(thead);
            (stats.items || []).filter(x => (st.itemByKey[x.key] || {}).cost >= 1000).slice(0, 10).forEach(x => {
                const it = st.itemByKey[x.key];
                const tr = el('tr', 'border-t border-line');
                const name = el('td', 'py-1');
                const wrap = el('span', 'inline-flex items-center gap-2');
                const c = el('span', 'item-chip w-8'); c.appendChild(imgOrText(itemImg(it), it.name));
                wrap.append(c, el('span', '', it.name));
                name.appendChild(wrap);
                tr.append(name, el('td', '', String(x.games)), el('td', x.wins / x.games >= 0.5 ? 'text-ok' : 'text-bad', Math.round(x.wins / x.games * 100) + '%'), el('td', '', x.avgTime != null ? fmtClock(x.avgTime) : '–'));
                table.appendChild(tr);
            });
            cmp.appendChild(table);
            if ((stats.combos || []).length) {
                cmp.appendChild(el('div', 'section-title mt-1', t('hs.top_combos')));
                const list = el('div', 'flex flex-wrap gap-1.5');
                stats.combos.slice(0, 8).forEach(x => list.appendChild(el('span', 'chip pointer-events-none', t('hs.combo_stat', { key: x.key, n: x.games, pct: Math.round(x.wins / x.games * 100) }))));
                cmp.appendChild(list);
            }
        } else cmp.appendChild(el('div', 'text-xs text-muted', t('hs.need_more')));
        box.appendChild(cmp);

        // đội hình đã gặp (chỉ những hero anh tự nhập / thấy trên màn hình)
        if ((g.enemies || []).length || (g.allies || []).length) {
            const tm = el('div', 'panel p-4 grid grid-cols-2 gap-4');
            [[t('hs.allies'), g.allies], [t('hs.enemies'), g.enemies]].filter(([, ids]) => (ids || []).some(i => st.byId[i])).forEach(([label, ids]) => {
                const col = el('div', 'flex flex-col gap-1.5');
                col.appendChild(el('div', 'section-title', label));
                const row = el('div', 'flex gap-1');
                (ids || []).map(i => st.byId[i]).filter(Boolean).forEach(x => {
                    const img = imgOrText(heroImg(x), x.name, 'w-16 aspect-[16/9] object-cover rounded' + ((g.laneEnemies || []).includes(x.id) ? ' ring-2 ring-accent' : ''));
                    img.dataset.tip = x.name + ((g.laneEnemies || []).includes(x.id) ? t('hs.same_lane') : '');
                    row.appendChild(img);
                });
                col.appendChild(row);
                tm.appendChild(col);
            });
            box.appendChild(tm);
        }
    }

    api.onGuidesChanged(() => { if (document.getElementById('screen-history').classList.contains('on')) window.DotaGuides.renderMine($('hs-guides')); });
    api.onHistoryChanged(() => { if (document.getElementById('screen-history').classList.contains('on')) renderHistory(); });

    window.DotaExtra = { renderCombos, renderHistory };
})();
