// DotaItemTip — xem item thật nhanh ở MỌI chỗ có icon item trong cửa sổ lớn:
//   - Rê chuột ~250ms: tooltip gọn (icon, tên, giá, 1–2 dòng mô tả, ghép từ / ghép lên thành).
//     Lướt sang ô kế bên khi tooltip đang mở -> đổi nội dung ngay, không nháy.
//   - Bấm (hoặc Enter khi đang focus ô): POPOVER ghim tại chỗ, đủ thông tin; bấm món thành phần để chuyển
//     sang món đó (có nút quay lại). Đóng: Esc, bấm ra ngoài, nút ×. Đóng xong trả focus về ô cũ.
// Nhận diện ô item: [data-item-key] (ưu tiên), hoặc <img> / khung chữ dự phòng có đường dẫn ảnh .../items/<tên>.png
// -> tra ngược ra item theo tên ảnh. Một phần tử tooltip + một popover dùng chung, sự kiện uỷ quyền trên document.
// Không áp dụng trong ô soạn prompt / menu gợi ý / chỗ có [data-no-itemtip]. Chỉ nạp ở cửa sổ lớn (index.html).
// Nội dung lấy từ dữ liệu Rust (items:list, items:get) — không viết cứng; nhãn qua locales (itemtip.*, items.*).
(() => {
    const api = window.dota;
    if (!api || !api.itemsList || !window.DotaShared) return;
    const { el } = window.DotaShared;
    const tt = (k, v) => (typeof window.t === 'function' ? window.t(k, v) : (typeof t === 'function' ? t(k, v) : k));
    const REDUCED = () => (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.classList.contains('perf-lite');
    const SKIP = '[data-no-itemtip], .pr-menu, .pr-input, [contenteditable="true"], .itp-pop';
    const DELAY = 250;

    const st = { ready: null, byKey: new Map(), byImg: new Map(), imgBase: '', det: new Map(), detWait: new Map(),
        tip: null, tipTarget: null, tipKey: null, timer: null, hideTimer: null,
        pop: null, popAnchor: null, popStack: [] };

    const fmtCost = n => (n > 0 ? Number(n).toLocaleString() : '');
    const fmtClock = s => { s = Number(s) || 0; return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const imgName = it => window.DotaShared.imgName('item', it && (it.img || it.key));
    const src = it => window.DotaShared.imgSrc('item', it && (it.img || it.key), st.imgBase);

    // ---------- dữ liệu ----------
    function load() {
        if (st.ready) return st.ready;
        st.ready = (async () => {
            try {
                const core = api.loadCore ? await api.loadCore() : null;
                if (core && core.imgBase) st.imgBase = core.imgBase;
                const data = await api.itemsList();
                if (!data || !Array.isArray(data.items)) throw new Error('empty');
                index(data);
            } catch (e) { st.ready = null; throw e; }
        })();
        return st.ready;
    }
    function index(data) {
        st.byKey.clear(); st.byImg.clear();
        const add = it => {
            if (!it || !it.key) return;
            if (!st.byKey.has(it.key)) st.byKey.set(it.key, it);
            const n = imgName(it); if (n && !st.byImg.has(n)) st.byImg.set(n, it.key);
            const k = imgName({ key: it.key }); if (k && !st.byImg.has(k)) st.byImg.set(k, it.key);
        };
        data.items.forEach(add);
        for (const tier of data.neutral || []) {
            const nt = { tier: tier.tier, startAt: tier.startAt };
            (tier.artifacts || []).forEach(a => add({ ...a, cost: 0, neutral: { ...nt, kind: 'artifact' } }));
            Object.values(tier.enchantments || {}).flat().forEach(e => e && add({ ...e, cost: 0, neutral: { ...nt, kind: 'enchant' } }));
        }
    }
    function detail(key) {
        if (st.det.has(key)) return Promise.resolve(st.det.get(key));
        if (st.detWait.has(key)) return st.detWait.get(key);
        const p = (api.itemGet ? api.itemGet(key) : Promise.resolve(null))
            .then(d => { st.det.set(key, d || null); st.detWait.delete(key); return d || null; })
            .catch(() => { st.detWait.delete(key); return null; });
        st.detWait.set(key, p);
        return p;
    }

    // ---------- nhận diện ô item ----------
    function keyFromSrc(s) {
        const m = /[\\/]items[\\/]([A-Za-z0-9_\-]+)\.(?:png|jpe?g|webp)(?:[?#].*)?$/i.exec(decodeURIComponent(String(s || '')));
        return m ? st.byImg.get(m[1]) || (st.byKey.has(m[1]) ? m[1] : null) : null;
    }
    // trả { el: phần tử để neo, key } hoặc null
    function resolve(node) {
        if (!node || !node.closest || node.closest(SKIP)) return null;
        const tagged = node.closest('[data-item-key]');
        if (tagged) return st.byKey.has(tagged.dataset.itemKey) || !st.byKey.size ? { el: tagged, key: tagged.dataset.itemKey } : null;
        if (!st.byKey.size) return null;
        const media = node.closest('img, [data-img-retry]');
        if (!media) return null;
        const key = keyFromSrc(media.tagName === 'IMG' ? (media.getAttribute('src') || '') : media.dataset.imgRetry);
        if (!key) return null;
        const host = media.closest('.item-chip, .it-chip, .shop-cell, .gd-item, .gc-item, [data-tip]') || media;
        return { el: host, key };
    }
    const claims = node => !!resolve(node);

    // ---------- định vị (lật khi thiếu chỗ, có mũi tên) ----------
    function place(box, anchor, order) {
        box.style.left = '0px'; box.style.top = '0px'; box.style.visibility = 'hidden'; box.style.display = 'block';
        const r = anchor.getBoundingClientRect(), b = box.getBoundingClientRect(), pad = 8, gap = 10;
        const W = window.innerWidth, H = window.innerHeight;
        const fits = { right: r.right + gap + b.width <= W - pad, left: r.left - gap - b.width >= pad,
            bottom: r.bottom + gap + b.height <= H - pad, top: r.top - gap - b.height >= pad };
        const side = order.find(s => fits[s]) || order[0];
        let left, top;
        if (side === 'right' || side === 'left') {
            left = side === 'right' ? r.right + gap : r.left - gap - b.width;
            top = r.top + r.height / 2 - b.height / 2;
        } else {
            top = side === 'bottom' ? r.bottom + gap : r.top - gap - b.height;
            left = r.left + r.width / 2 - b.width / 2;
        }
        left = Math.max(pad, Math.min(left, W - b.width - pad));
        top = Math.max(pad, Math.min(top, H - b.height - pad));
        box.dataset.side = side;
        box.style.setProperty('--ax', Math.max(12, Math.min(b.width - 12, r.left + r.width / 2 - left)) + 'px');
        box.style.setProperty('--ay', Math.max(12, Math.min(b.height - 12, r.top + r.height / 2 - top)) + 'px');
        box.style.left = Math.round(left) + 'px'; box.style.top = Math.round(top) + 'px';
        box.style.visibility = '';
    }

    // ---------- khối nội dung dùng chung ----------
    function icon(it, cls) {
        const s = src(it);
        const img = el('img', cls || 'itp-ico');
        img.alt = ''; img.decoding = 'async';
        if (s) img.src = s;
        img.onerror = () => img.replaceWith(el('span', (cls || 'itp-ico') + ' itp-ico-fb', (it && it.name || '?').slice(0, 2)));
        return img;
    }
    function metaLine(it, d) {
        const m = [];
        if (it.cost > 0) m.push(tt('items.cost', { n: fmtCost(it.cost) }));
        if (it.neutral) m.push(tt('items.neutral_tier', { tier: it.neutral.tier }) + ' · ' + tt('items.opens_at', { time: fmtClock(it.neutral.startAt) }));
        if (it.secret) m.push(tt('items.secret'));
        if (d && d.cd) m.push(tt('items.cd', { n: d.cd }));
        if (d && d.mana) m.push(tt('items.mana', { n: d.mana }));
        return m.join(' · ');
    }
    function head(it, d, closeBtn) {
        const h = el('div', 'itp-head');
        h.appendChild(icon(it, 'itp-head-ico'));
        const info = el('div', 'itp-head-info');
        info.appendChild(el('div', 'itp-name', it.name));
        const meta = metaLine(it, d);
        if (meta) info.appendChild(el('div', 'itp-meta', meta));
        h.appendChild(info);
        if (closeBtn) h.appendChild(closeBtn);
        return h;
    }
    // mô tả ngắn: tên active/passive + 1–2 dòng, số chính (chỉ số đầu)
    function shortDesc(d) {
        const out = [];
        if (!d) return out;
        const lines = (d.lines || []).filter(Boolean);
        const isHead = l => /^(Active|Passive|Toggle|Use|Upgrade|Chủ động|Bị động|Bật\/tắt|Sử dụng|Nâng cấp)\b|:$/.test(l);
        let i = lines.findIndex(isHead);
        if (i < 0) i = 0;
        for (let k = i; k < lines.length && out.length < 3; k++) out.push({ head: isHead(lines[k]), text: lines[k] });
        return out;
    }
    function iconRow(keys, onPick, cls) {
        const row = el('div', cls || 'itp-row');
        keys.forEach(x => {
            const key = typeof x === 'string' ? x : x.key;
            const it = st.byKey.get(key) || { key, name: key };
            const b = el(onPick ? 'button' : 'span', 'itp-mini');
            if (onPick) { b.type = 'button'; b.onclick = e => { e.stopPropagation(); onPick(key); }; }
            b.title = it.name;
            b.appendChild(icon(it, 'itp-mini-ico'));
            if (x.count > 1) b.appendChild(el('span', 'itp-count', '×' + x.count));
            if (onPick) b.appendChild(el('span', 'itp-mini-name', it.name));
            row.appendChild(b);
        });
        return row;
    }

    // ---------- tooltip (rê chuột) ----------
    function tipBox() {
        if (!st.tip) {
            st.tip = el('div', 'itp-tip');
            st.tip.setAttribute('role', 'tooltip');
            st.tip.id = 'itp-tip';
            document.body.appendChild(st.tip);
        }
        return st.tip;
    }
    function fillTip(key) {
        const it = st.byKey.get(key);
        if (!it) return false;
        const box = tipBox();
        const d = st.det.get(key);
        box.innerHTML = '';
        box.appendChild(head(it, d));
        const desc = shortDesc(d);
        if (desc.length) {
            const dv = el('div', 'itp-desc');
            desc.forEach(x => dv.appendChild(el('div', x.head ? 'itp-desc-head' : 'itp-desc-line', x.text)));
            box.appendChild(dv);
        } else if (!st.det.has(key)) box.appendChild(el('div', 'itp-dim', tt('items.loading')));
        if (it.components && it.components.length) {
            box.appendChild(el('div', 'itp-sec', tt('itemtip.from')));
            box.appendChild(iconRow(it.components));
        }
        if (it.buildsInto && it.buildsInto.length) {
            box.appendChild(el('div', 'itp-sec', tt('items.builds_into')));
            box.appendChild(iconRow(it.buildsInto.slice(0, 8)));
        }
        box.appendChild(el('div', 'itp-hint', tt('itemtip.click_more')));
        return true;
    }
    function showTip(t) {
        if (st.pop && st.pop.style.display !== 'none') return; // đang ghim popover thì thôi
        if (!fillTip(t.key)) return;
        st.tipKey = t.key;
        place(tipBox(), t.el, ['right', 'left', 'bottom', 'top']);
        st.tip.classList.toggle('itp-anim', !REDUCED());
        if (!st.det.has(t.key)) detail(t.key).then(() => { if (st.tipKey === t.key && st.tipTarget === t.el && st.tip.style.display !== 'none') { fillTip(t.key); place(st.tip, t.el, ['right', 'left', 'bottom', 'top']); } });
    }
    function hideTip() {
        clearTimeout(st.timer); st.timer = null;
        st.tipTarget = null; st.tipKey = null;
        if (st.tip) st.tip.style.display = 'none';
    }
    const tipOpen = () => !!(st.tip && st.tip.style.display === 'block' && st.tipKey);

    document.addEventListener('mouseover', e => {
        const t = resolve(e.target);
        if (!t) {
            if (st.tipTarget && !(e.target.closest && e.target.closest('.itp-tip'))) {
                clearTimeout(st.hideTimer);
                st.hideTimer = setTimeout(hideTip, 60); // rời ô: tắt (chờ chút để lướt sang ô kế bên không nháy)
            }
            return;
        }
        clearTimeout(st.hideTimer);
        if (t.el === st.tipTarget) return;
        const wasOpen = tipOpen();
        clearTimeout(st.timer);
        st.tipTarget = t.el;
        load().then(() => {
            if (st.tipTarget !== t.el) return;
            if (wasOpen) showTip(t);                 // đang mở -> đổi nội dung ngay
            else st.timer = setTimeout(() => { if (st.tipTarget === t.el) showTip(t); }, DELAY);
            detail(t.key);                           // tải trước phần mô tả trong lúc chờ
        }).catch(() => {});
    }, true);
    document.addEventListener('mousedown', e => { if (!(e.target.closest && e.target.closest('.itp-pop'))) hideTip(); }, true);
    window.addEventListener('blur', hideTip);
    document.addEventListener('scroll', () => { if (st.tipTarget) hideTip(); }, true);

    // ---------- popover (bấm) ----------
    function popBox() {
        if (!st.pop) {
            st.pop = el('div', 'itp-pop');
            st.pop.setAttribute('role', 'dialog');
            st.pop.setAttribute('aria-modal', 'false');
            st.pop.tabIndex = -1;
            st.pop.style.display = 'none';
            document.body.appendChild(st.pop);
        }
        return st.pop;
    }
    function renderPop(key) {
        const it = st.byKey.get(key);
        const box = popBox();
        if (!it) return;
        const d = st.det.get(key);
        box.innerHTML = '';
        box.dataset.key = key;
        const x = el('button', 'itp-x');
        x.type = 'button'; x.title = tt('itemtip.close');
        x.innerHTML = window.icon ? window.icon('x') : '×';
        x.onclick = () => close();
        if (st.popStack.length) {
            const back = el('button', 'itp-back');
            back.type = 'button';
            back.innerHTML = (window.icon ? window.icon('arrow-left') : '←') + '<span></span>';
            back.lastChild.textContent = tt('itemtip.back', { name: (st.byKey.get(st.popStack[st.popStack.length - 1]) || {}).name || '' });
            back.onclick = () => { const prev = st.popStack.pop(); renderPop(prev); place(box, st.popAnchor, ['right', 'left', 'bottom', 'top']); };
            box.appendChild(back);
        }
        box.appendChild(head(it, d, x));
        const body = el('div', 'itp-body');
        const go = k => { st.popStack.push(key); renderPop(k); place(box, st.popAnchor, ['right', 'left', 'bottom', 'top']); };
        if (it.components && it.components.length) {
            body.appendChild(el('div', 'itp-sec', tt('items.recipe')));
            const row = iconRow(it.components, go, 'itp-recipe');
            if (it.recipeCost > 0) row.appendChild(el('span', 'itp-scroll', tt('items.recipe_scroll', { n: fmtCost(it.recipeCost) })));
            body.appendChild(row);
        }
        if (it.buildsInto && it.buildsInto.length) {
            body.appendChild(el('div', 'itp-sec', tt('items.builds_into')));
            body.appendChild(iconRow(it.buildsInto, go, 'itp-recipe'));
        }
        if (d && d.stats && d.stats.length) {
            body.appendChild(el('div', 'itp-sec', tt('items.stats')));
            const s = el('div', 'itp-stats');
            d.stats.forEach(x2 => s.appendChild(el('span', 'itp-stat', x2)));
            body.appendChild(s);
        }
        if (d && d.lines && d.lines.length) {
            body.appendChild(el('div', 'itp-sec', tt('items.ability')));
            d.lines.forEach(l => body.appendChild(el('div', /^(Active|Passive|Toggle|Use|Upgrade|Chủ động|Bị động|Bật\/tắt|Sử dụng|Nâng cấp)\b|:$/.test(l) ? 'itp-desc-head' : 'itp-desc-line', l)));
        }
        if (d && d.notes) body.appendChild(el('div', 'itp-notes', d.notes));
        if (d && d.neutralNote) body.appendChild(el('div', 'itp-notes', d.neutralNote));
        if (!d) body.appendChild(el('div', 'itp-dim', st.det.has(key) ? tt('items.no_detail') : tt('items.loading')));
        box.appendChild(body);
        if (window.DotaItems && window.DotaItems.reveal && !(st.popAnchor && st.popAnchor.closest && st.popAnchor.closest('#item-list'))) {
            const v = el('button', 'btn h-8 itp-view');
            v.type = 'button';
            v.textContent = tt('itemtip.view_in_tab');
            v.onclick = () => { const k = key; close(true); if (window.DotaRightTab) window.DotaRightTab('item'); window.DotaItems.reveal(k); };
            box.appendChild(v);
        }
        if (!st.det.has(key)) detail(key).then(() => { if (st.pop && st.pop.style.display !== 'none' && st.pop.dataset.key === key) { renderPop(key); place(st.pop, st.popAnchor, ['right', 'left', 'bottom', 'top']); } });
    }
    function open(key, anchor) {
        return load().then(() => {
            if (!st.byKey.has(key)) return;
            hideTip();
            if (st.popAnchor && st.popAnchor !== anchor) st.popAnchor.classList.remove('itp-current');
            st.popAnchor = anchor && anchor.isConnected ? anchor : document.body;
            st.popStack = [];
            renderPop(key);
            const box = popBox();
            place(box, st.popAnchor, ['right', 'left', 'bottom', 'top']);
            box.classList.toggle('itp-anim', !REDUCED());
            if (st.popAnchor !== document.body) st.popAnchor.classList.add('itp-current');
            try { box.focus({ preventScroll: true }); } catch (_) { }
        });
    }
    function close(noFocus) {
        if (!st.pop || st.pop.style.display === 'none') return;
        st.pop.style.display = 'none';
        st.pop.dataset.key = '';
        const a = st.popAnchor;
        st.popAnchor = null; st.popStack = [];
        if (a && a !== document.body) {
            a.classList.remove('itp-current');
            if (!noFocus && a.isConnected && a.focus) try { a.focus({ preventScroll: true }); } catch (_) { }
        }
    }
    const isOpen = () => !!(st.pop && st.pop.style.display !== 'none');

    // bấm ô item -> popover; bấm lại đúng ô đang ghim -> đóng
    document.addEventListener('click', e => {
        if (e.defaultPrevented) return;
        if (e.target.closest && e.target.closest('.itp-pop')) return;
        const t = resolve(e.target);
        if (!t) { if (isOpen()) close(true); return; }
        // ô nằm trong 1 nút/link khác (vd thẻ hero, nút xoá) -> để nút đó xử lý
        const ctl = e.target.closest('button, a, [role="button"], input, select, textarea, label');
        if (ctl && ctl !== t.el) return;
        if (t.el.closest('[draggable="true"]') && !t.el.matches('[data-item-key]')) return;
        e.preventDefault();
        e.stopPropagation();
        if (isOpen() && st.popAnchor === t.el && st.pop.dataset.key === t.key) { close(); return; }
        open(t.key, t.el);
    }, true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); return; }
        if ((e.key === 'Enter' || e.key === ' ') && document.activeElement && !isOpen()) {
            const a = document.activeElement;
            if (a.matches && a.matches('[data-item-key]')) { e.preventDefault(); open(a.dataset.itemKey, a); }
        }
    }, true);
    window.addEventListener('resize', () => { hideTip(); if (isOpen() && st.popAnchor) place(st.pop, st.popAnchor, ['right', 'left', 'bottom', 'top']); });
    document.addEventListener('scroll', e => {
        if (!isOpen() || !st.popAnchor || st.popAnchor === document.body) return;
        if (st.pop.contains(e.target)) return;
        if (!st.popAnchor.isConnected) { close(true); return; }
        const r = st.popAnchor.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) close(true);
        else place(st.pop, st.popAnchor, ['right', 'left', 'bottom', 'top']);
    }, true);
    window.addEventListener('i18n-changed', () => { st.ready = null; st.det.clear(); hideTip(); close(true); });

    // nạp sẵn ở nền để rê chuột lần đầu không phải chờ
    setTimeout(() => { load().catch(() => {}); }, 1500);

    window.DotaItemTip = { open, close, isOpen, claims, load, hideTip };
})();
