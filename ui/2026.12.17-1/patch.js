// Màn "Patch 7.42": tổng hợp hero Rework / Skill mới / Scepter & Shard mới, Buff, Nerf, Điều chỉnh từ data/knowledge/patch-changes.json.
(() => {
    const api = window.dota;
    const { el, fileUrl, imgOrText } = window.DotaShared;
    const st = { core: null, byId: {}, data: null, tab: 'all', q: '', host: null };

    const TABS = [
        { id: 'all', key: 'patch.tab_all' },
        { id: 'rework', key: 'patch.tab_rework' },
        { id: 'buff', key: 'patch.tab_buff' },
        { id: 'nerf', key: 'patch.tab_nerf' },
        { id: 'adjust', key: 'patch.tab_adjust' },
    ];
    const CAT_CLS = {
        rework: 'text-accent border-accent/40 bg-accent/10',
        buff: 'text-good border-good/40 bg-good/10',
        nerf: 'text-bad border-bad/40 bg-bad/10',
        adjust: 'text-warn border-warn/40 bg-warn/10',
    };
    const CAT_KEY = {
        rework: 'patch.cat_rework',
        buff: 'patch.cat_buff',
        nerf: 'patch.cat_nerf',
        adjust: 'patch.cat_adjust',
    };

    async function ensureData() {
        if (!st.core) {
            st.core = await api.loadCore();
            st.core.heroes.forEach(h => { st.byId[h.id] = h; });
        }
        if (!st.data) st.data = await api.patchChanges();
    }

    const heroImg = id => {
        const h = st.byId[id];
        return window.DotaShared.imgSrc('hero', h && h.img, st.core.imgBase);
    };

    function draw() {
        const host = st.host;
        if (!host) return;
        host.innerHTML = '';
        if (!st.data || !st.data.heroes) {
            host.appendChild(el('div', 'panel p-6 text-sm text-muted', t('patch.empty')));
            return;
        }
        const d = st.data;
        const c = d.counts || {};

        const head = el('div', 'flex flex-wrap items-center gap-3');
        const titleBox = el('div', 'min-w-0');
        titleBox.append(
            el('h2', 'text-xl font-semibold', t('patch.title', { patch: d.patch || '' })),
            el('div', 'text-xs text-muted mt-0.5', t('patch.sub', { n: d.heroes.length, rework: c.rework || 0, buff: c.buff || 0, nerf: c.nerf || 0, adjust: c.adjust || 0 }))
        );
        head.appendChild(titleBox);

        const searchWrap = el('div', 'relative ml-auto');
        const searchIcon = el('span', 'absolute left-2.5 top-2 text-dim');
        searchIcon.innerHTML = window.icon('search');
        const inp = el('input', 'field pl-8 w-60');
        inp.placeholder = t('patch.search_ph');
        inp.value = st.q;
        inp.oninput = () => { st.q = inp.value; renderList(); };
        searchWrap.append(searchIcon, inp);
        head.appendChild(searchWrap);
        host.appendChild(head);

        const bar = el('div', 'flex flex-wrap gap-1.5');
        TABS.forEach(tb => {
            const cnt = tb.id === 'all' ? d.heroes.length : (c[tb.id] || 0);
            const b = el('button', 'chip' + (st.tab === tb.id ? ' on' : ''), `${t(tb.key)} (${cnt})`);
            b.onclick = () => { st.tab = tb.id; draw(); };
            bar.appendChild(b);
        });
        host.appendChild(bar);

        const listBox = el('div', 'flex flex-col gap-2');
        listBox.id = 'patch-list';
        host.appendChild(listBox);
        renderList();
    }

    function renderList() {
        const listBox = document.getElementById('patch-list');
        if (!listBox || !st.data) return;
        listBox.innerHTML = '';
        const q = st.q.trim().toLowerCase();
        const rows = st.data.heroes.filter(h => {
            if (st.tab !== 'all' && h.category !== st.tab) return false;
            if (!q) return true;
            return h.name.toLowerCase().includes(q) || h.key.includes(q) || (h.summary || '').toLowerCase().includes(q) || (h.badges || []).some(b => b.toLowerCase().includes(q));
        });
        if (!rows.length) {
            listBox.appendChild(el('div', 'panel p-4 text-xs text-muted', t('patch.empty')));
            return;
        }
        rows.forEach(h => {
            const card = el('div', 'panel p-3 flex items-start gap-3');
            card.appendChild(imgOrText(heroImg(h.id), h.name, 'w-20 aspect-[16/9] object-cover rounded border border-line shrink-0'));
            const body = el('div', 'min-w-0 flex-1 flex flex-col gap-1');
            const top = el('div', 'flex flex-wrap items-center gap-1.5');
            top.appendChild(el('span', 'text-sm font-semibold', h.name));
            top.appendChild(el('span', 'chip text-3xs ' + (CAT_CLS[h.category] || ''), t(CAT_KEY[h.category] || 'patch.cat_adjust')));
            (h.badges || []).forEach(b => {
                if (['Buff', 'Nerf', 'Buff + Nerf', 'Điều chỉnh'].includes(b)) return;
                top.appendChild(el('span', 'chip text-3xs', b));
            });
            const acts = el('div', 'ml-auto flex gap-1.5');
            const btnTrain = el('button', 'btn h-7 text-xs', '');
            btnTrain.innerHTML = window.icon('target') + t('patch.open_training');
            btnTrain.onclick = () => {
                if (window.DotaOpenTraining) window.DotaOpenTraining(h.id);
                else if (window.DotaTraining && window.DotaGo) { window.DotaGo('training'); window.DotaTraining.render(document.getElementById('training-host'), h.id); }
            };
            const btnGuide = el('button', 'btn h-7 text-xs', '');
            btnGuide.innerHTML = window.icon('package') + t('patch.open_guide');
            btnGuide.onclick = () => window.DotaOpenHero && window.DotaOpenHero(h.id);
            acts.append(btnTrain, btnGuide);
            top.appendChild(acts);
            body.appendChild(top);
            body.appendChild(el('div', 'text-xs text-muted leading-relaxed', h.summary));
            card.appendChild(body);
            listBox.appendChild(card);
        });
    }

    async function render(host) {
        st.host = host;
        await ensureData();
        draw();
    }

    window.DotaPatch = { render };
})();
