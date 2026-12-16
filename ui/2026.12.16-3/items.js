// Tab "Item" ở panel phải: y như cửa hàng trong game — tab con Cơ bản | Nâng cấp | Quái rừng, mỗi tab chia nhóm
// (Tiêu thụ, Thuộc tính, Trang bị, Khác, Cửa hàng ẩn / Phụ kiện, Hỗ trợ, Phép thuật, Giáp, Vũ khí, Cổ vật / neutral theo tier).
// Bố cục lấy từ items:list -> shop (data/game/<build>/shop.json, sinh bởi tools/merge/shop.js). Tìm kiếm chạy trên mọi tab.
// Rê chuột 1 item: tooltip gọn; bấm: popover ghim tại chỗ (itemtip.js, dùng chung mọi màn) — giá, chỉ số, kỹ năng,
// công thức ghép (bấm món thành phần để chuyển sang món đó) và "ghép lên được thành". Lưới chỉ dựng 1 lần, lọc bằng ẩn/hiện.
// Dữ liệu: Rust items:list / items:get (file game + constants OpenDota, chạy offline).
(() => {
    const api = window.dota;
    if (!api || !api.itemsList) return;
    const { el, fileUrl } = window.DotaShared;
    const $ = id => document.getElementById(id);
    const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const st = { loading: null, ready: false, imgBase: '', byKey: new Map(), cells: new Map(), heads: [], neutral: [], det: new Map(), open: null, tab: 'basic', panes: new Map(), groups: [], q: '', labels: [], sig: '' };

    const imgSrc = it => window.DotaShared.imgSrc('item', it && (it.img || it.key), st.imgBase);
    const fmtCost = n => (n > 0 ? Number(n).toLocaleString() : '');
    const fmtClock = s => { s = Number(s) || 0; return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

    function iconOf(it, cls) {
        const img = el('img', cls || '');
        img.alt = it ? it.name : '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => {
            window.DotaShared.reportBroken && window.DotaShared.reportBroken(img, 'items');
            const fb = el('span', 'rp-item-fallback', it ? it.name : '?');
            // Rust tải bù xong (images:done) -> shared.retryBroken() đổi lại thành ảnh
            if (src) { fb.dataset.imgRetry = src; fb.dataset.imgClass = cls || ''; fb.dataset.imgAlt = img.alt; }
            img.replaceWith(fb);
        };
        const src = imgSrc(it);
        if (src) img.src = src; else setTimeout(() => img.onerror(), 0);
        return img;
    }

    // ---------- dựng cửa hàng (1 lần) ----------
    function cellFor(it, tab) {
        const b = el('button', 'shop-cell');
        b.type = 'button';
        b.dataset.key = it.key;
        b.dataset.tab = tab;
        b.title = it.name + (it.cost > 0 ? ' · ' + fmtCost(it.cost) : '');
        b.appendChild(iconOf(it));
        if (it.cost > 0) b.appendChild(el('span', 'shop-cost', fmtCost(it.cost)));
        b.dataset.search = norm(it.name + ' ' + it.key);
        b.dataset.itemKey = it.key;   // rê chuột = tooltip, bấm = popover (itemtip.js, uỷ quyền sự kiện)
        st.cells.set(b, it);
        return b;
    }
    function grid(keys, tab) {
        const g = el('div', 'shop-grid');
        (keys || []).forEach(k => { const it = st.byKey.get(k); if (it) g.appendChild(cellFor(it, tab)); });
        return g;
    }
    // chữ phụ thuộc ngôn ngữ: lưu (node, hàm sinh chữ) để đổi ngôn ngữ chỉ thay chữ, không dựng lại lưới
    function lab(node, fn, attr) { st.labels.push([node, fn, attr]); const v = fn(); if (attr) node[attr] = v; else node.textContent = v; return node; }
    function group(title, sub, keys, tab, tip) {
        const sec = el('section', 'shop-group');
        const h = el('div', 'shop-group-head');
        h.appendChild(lab(el('span', 'shop-group-title'), title));
        if (sub) h.appendChild(lab(el('span', 'shop-group-sub'), sub));
        if (tip) lab(h, tip, 'title');
        sec.appendChild(h);
        sec.appendChild(grid(keys, tab));
        st.groups.push(sec);
        return sec;
    }
    // dự phòng khi Rust chưa trả "shop": chia theo cấp ghép
    function fallbackShop(data) {
        const by = tier => data.items.filter(i => i.tier === tier).map(i => i.key);
        return { tabs: [
            { id: 'basic', groups: [{ id: 'components', items: by('basic') }] },
            { id: 'upgrades', groups: [{ id: 'mid', items: by('mid') }, { id: 'full', items: by('full') }] },
            { id: 'neutral', tiers: (data.neutral || []).map(tr => ({ tier: tr.tier, startAt: tr.startAt, artifacts: (tr.artifacts || []).map(a => a.key), enchantments: [] })) },
        ] };
    }
    function build(data) {
        const list = $('item-list');
        if (!list) return;
        list.innerHTML = '';
        st.cells.clear(); st.groups = []; st.panes.clear(); st.byKey.clear(); st.labels = [];
        st.sig = shapeSig(data);
        data.items.forEach(it => st.byKey.set(it.key, it));
        st.neutral = data.neutral || [];
        for (const tier of st.neutral) {
            const nt = { tier: tier.tier, startAt: tier.startAt };
            (tier.artifacts || []).forEach(a => { if (!st.byKey.has(a.key)) st.byKey.set(a.key, { ...a, cost: 0, neutral: { ...nt, kind: 'artifact' } }); });
            Object.values(tier.enchantments || {}).flat().forEach(e => { if (e && e.key && !st.byKey.has(e.key)) st.byKey.set(e.key, { ...e, cost: 0, neutral: { ...nt, kind: 'enchant' } }); });
        }
        const shop = data.shop && Array.isArray(data.shop.tabs) && data.shop.tabs.length ? data.shop : fallbackShop(data);
        const frag = document.createDocumentFragment();
        for (const tab of shop.tabs) {
            const pane = el('div', 'shop-pane');
            pane.dataset.tab = tab.id;
            pane.appendChild(lab(el('div', 'shop-pane-title'), () => t('items.tab_' + tab.id)));
            const cols = el('div', 'shop-cols');
            (tab.groups || []).forEach(g => cols.appendChild(group(() => t('items.grp_' + g.id), null, g.items, tab.id, g.approx ? () => t('items.approx_tip') : null)));
            (tab.tiers || []).forEach(tr => {
                const sec = group(() => t('items.neutral_tier', { tier: tr.tier }), () => t('items.opens_at', { time: fmtClock(tr.startAt) }), tr.artifacts, tab.id);
                if (tr.enchantments && tr.enchantments.length) {
                    sec.appendChild(lab(el('div', 'shop-sub'), () => t('items.enchantments')));
                    sec.appendChild(grid(tr.enchantments, tab.id));
                }
                cols.appendChild(sec);
            });
            pane.appendChild(cols);
            st.panes.set(tab.id, pane);
            frag.appendChild(pane);
        }
        list.appendChild(frag);
        if (!st.panes.has(st.tab)) st.tab = 'basic';
        syncTabs();
        applyFilter();
    }

    // cấu trúc cửa hàng (không phụ thuộc ngôn ngữ): cùng cấu trúc -> đổi ngôn ngữ chỉ thay chữ
    function shapeSig(data) {
        const shop = data.shop && Array.isArray(data.shop.tabs) && data.shop.tabs.length ? data.shop : fallbackShop(data);
        return JSON.stringify([shop.tabs, (data.items || []).map(i => i.key)]);
    }
    function relabel(data) {
        data.items.forEach(it => st.byKey.set(it.key, it));
        st.cells.forEach((old, b) => {
            const it = st.byKey.get(old.key) || old;
            st.cells.set(b, it);
            b.title = it.name + (it.cost > 0 ? ' · ' + fmtCost(it.cost) : '');
            b.dataset.search = norm(it.name + ' ' + it.key);
            const img = b.querySelector('img'); if (img) img.alt = it.name;
            const fb = b.querySelector('.rp-item-fallback'); if (fb) window.DotaShared.setText(fb, it.name);
        });
        st.labels.forEach(([node, fn, attr]) => { const v = fn(); if (attr) { if (node[attr] !== v) node[attr] = v; } else window.DotaShared.setText(node, v); });
        applyFilter();
    }

    // ---------- tab con + tìm kiếm: chỉ ẩn / hiện, không dựng lại ----------
    function applyFilter() {
        const list = $('item-list');
        const q = norm(st.q.trim());
        if (list) list.classList.toggle('is-search', !!q);
        st.cells.forEach((it, b) => { b.hidden = !!q && !b.dataset.search.includes(q); });
        st.groups.forEach(sec => {
            sec.querySelectorAll('.shop-sub').forEach(sub => { const g = sub.nextElementSibling; sub.hidden = !!q && !(g && g.querySelector('.shop-cell:not([hidden])')); });
            sec.hidden = !!q && !sec.querySelector('.shop-cell:not([hidden])');
        });
        let any = false;
        st.panes.forEach((pane, id) => {
            const has = !!pane.querySelector('.shop-cell:not([hidden])');
            pane.hidden = q ? !has : id !== st.tab;
            if (!pane.hidden && has) any = true;
        });
        const empty = $('item-empty');
        if (empty) empty.classList.toggle('hidden', any);
    }

    // ---------- chi tiết: popover dùng chung (itemtip.js) thay cho khối mở trong lưới ----------
    function cellOf(key) {
        let first = null;
        for (const [b, it] of st.cells) {
            if (it.key !== key) continue;
            const pane = b.closest('.shop-pane');
            if (!b.hidden && pane && !pane.hidden) return b; // ưu tiên ô đang thấy
            first = first || b;
        }
        return first;
    }
    // đưa ô của món về tab đang thấy (bỏ lọc nếu cần) + cuộn tới; trả ô
    function reveal(key) {
        const c = cellOf(key);
        if (!c) return null;
        const pane = c.closest('.shop-pane');
        if (c.hidden || (pane && pane.hidden)) {
            st.q = ''; const f = $('item-filter'); if (f) f.value = '';
            if (pane) st.tab = pane.dataset.tab;
            syncTabs(); applyFilter();
        }
        if (c.scrollIntoView) c.scrollIntoView({ block: 'center', behavior: REDUCED ? 'auto' : 'smooth' });
        return c;
    }
    function close() { if (window.DotaItemTip) window.DotaItemTip.close(true); }
    function openItem(key) {
        const c = reveal(key);
        if (!window.DotaItemTip) return;
        // chờ cuộn xong rồi mới ghim popover cạnh ô
        setTimeout(() => window.DotaItemTip.open(key, c), REDUCED ? 0 : 380);
    }

    // ---------- tab con Cơ bản | Nâng cấp | Quái rừng ----------
    function syncTabs() {
        document.querySelectorAll('[data-shop-tab]').forEach(b => {
            const on = b.dataset.shopTab === st.tab;
            b.classList.toggle('on', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
    }
    function initBar() {
        const f = $('item-filter');
        if (f) f.addEventListener('input', () => { st.q = f.value; close(); applyFilter(); });
        document.querySelectorAll('[data-shop-tab]').forEach(b => {
            b.onclick = () => {
                st.tab = b.dataset.shopTab;
                if (st.q) { st.q = ''; if (f) f.value = ''; }
                syncTabs(); close(); applyFilter();
            };
        });
        syncTabs();
    }

    async function ensure() {
        if (st.ready) return;
        if (st.loading) return st.loading;
        const list = $('item-list');
        if (list) list.innerHTML = `<div class="rp-hot-note">${t('items.loading')}</div>`;
        st.loading = (async () => {
            try {
                const core = await api.loadCore();
                st.imgBase = core && core.imgBase ? core.imgBase : '';
                const data = await api.itemsList();
                if (!data || !Array.isArray(data.items) || !data.items.length) throw new Error((data && data.error) || 'empty');
                build(data);
                st.ready = true;
            } catch (e) {
                if (list) list.innerHTML = `<div class="rp-hot-note">${t('items.load_fail')}</div>`;
                st.loading = null;
            }
        })();
        return st.loading;
    }

    initBar();
    window.addEventListener('i18n-changed', () => {
        if (!st.ready) return;
        // 14/12: trước đây dựng lại cả lưới (~600 ô) mỗi lần đổi ngôn ngữ -> giờ chỉ thay chữ nếu cấu trúc không đổi
        api.itemsList().then(d => { if (d && d.items) { close(); if (shapeSig(d) === st.sig) relabel(d); else build(d); } }).catch(() => {});
    });
    // open(key): mở chi tiết 1 món theo key (ô prompt / nơi khác gọi)
    const isOpen = () => !!(window.DotaItemTip && window.DotaItemTip.isOpen());
    window.DotaItems = { show: ensure, close, isOpen, open: key => Promise.resolve(ensure()).then(() => openItem(key)), reveal: key => Promise.resolve(ensure()).then(() => openItem(key)) };
})();
