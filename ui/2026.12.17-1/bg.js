// Ảnh nền cho 3 vùng: panel trái (#app-left), panel phải (#split-right), popup (.ux-card).
// Cấu hình lưu trong settings.bg = { left|right|popup: { src, opacity, blur, pos, dim } }
//   src: "default" (renderer/assets/bg/default.jpg) | "none" | đường dẫn file đã chép vào <storage>/backgrounds
//   opacity 0..1 (mặc định 0.3) · blur 0..12 px · pos center|top|bottom · dim 0..0.9 (nâng cao, mặc định 0)
// CSS (src/app.css, ux.css) đọc biến: --bg-img/--bg-op/--bg-dim/--bg-pos trên panel, --bgp-* trên <html> cho popup.
// Làm mờ: vẽ ảnh 1 lần qua canvas (ctx.filter) rồi dùng blob URL — không đặt filter lên vùng lớn (không lag khi cuộn).
(() => {
    const api = window.dota;
    if (!api) return;
    const AREAS = ['left', 'right', 'popup'];
    const DEF = { src: 'default', opacity: 0.3, blur: 0, pos: 'center', dim: 0 };
    const POS = { center: 'center', top: 'center top', bottom: 'center bottom' };
    const tr = (k, p) => (window.t ? window.t(k, p) : k);
    const clamp = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d; };
    let cfg = {};
    const blurCache = new Map(); // key "url|px" -> Promise<blobURL>

    function norm(raw) {
        const out = {};
        AREAS.forEach(a => {
            const r = (raw && raw[a]) || {};
            out[a] = {
                src: typeof r.src === 'string' && r.src ? r.src : DEF.src,
                opacity: clamp(r.opacity, 0, 1, DEF.opacity),
                blur: clamp(r.blur, 0, 12, DEF.blur),
                pos: POS[r.pos] ? r.pos : DEF.pos,
                dim: clamp(r.dim, 0, 0.9, DEF.dim),
            };
        });
        return out;
    }
    function urlOf(src) {
        if (!src || src === 'none') return null;
        if (src === 'default') return new URL('assets/bg/default.jpg', location.href).href;
        return window.__dotaFileSrc ? window.__dotaFileSrc(src) : 'file:///' + String(src).replace(/\\/g, '/');
    }
    function blurred(url, px) {
        const key = url + '|' + px;
        if (!blurCache.has(key)) {
            blurCache.set(key, new Promise(resolve => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    try {
                        const k = Math.min(1, 1600 / Math.max(img.naturalWidth, 1));
                        const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
                        const c = document.createElement('canvas');
                        c.width = w; c.height = h;
                        const ctx = c.getContext('2d');
                        ctx.filter = `blur(${px}px)`;
                        // vẽ tràn ra ngoài một chút để mép ảnh không bị viền sáng do làm mờ
                        const m = px * 2;
                        ctx.drawImage(img, -m, -m, w + 2 * m, h + 2 * m);
                        c.toBlob(b => resolve(b ? URL.createObjectURL(b) : url), 'image/jpeg', 0.86);
                    } catch { resolve(url); }
                };
                img.onerror = () => resolve(url);
                img.src = url;
            }));
        }
        return blurCache.get(key);
    }
    const targets = area => area === 'left' ? [document.getElementById('app-left')]
        : area === 'right' ? [document.getElementById('split-right')] : [document.documentElement];

    let applySeq = 0;
    async function applyArea(area) {
        const c = cfg[area];
        const seq = ++applySeq;
        let url = urlOf(c.src);
        if (url && c.blur > 0) url = await blurred(url, c.blur);
        if (seq !== applySeq && area !== 'popup') { /* lần áp mới hơn sẽ lo */ }
        const p = area === 'popup' ? '--bgp-' : '--bg-';
        targets(area).forEach(el => {
            if (!el) return;
            el.style.setProperty(p + 'img', url ? `url("${url.replace(/"/g, '%22')}")` : 'none');
            el.style.setProperty(p + 'op', String(url ? c.opacity : 0));
            el.style.setProperty(p + 'dim', String(c.dim));
            el.style.setProperty(p + 'pos', POS[c.pos]);
            if (area === 'popup') el.style.setProperty('--bgp-glow-k', url ? '0.55' : '1');
            else el.classList.toggle('has-bg-img', !!url);
        });
    }
    const applyAll = () => AREAS.forEach(applyArea);

    let saveTimer = null;
    function save() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { api.saveSettings({ bg: cfg }).catch(() => {}); }, 300);
    }
    function set(area, patch) {
        cfg[area] = norm({ [area]: Object.assign({}, cfg[area], patch) })[area];
        applyArea(area);
        refreshPanel();
        save();
    }

    // ---------- bảng chỉnh trong Cài đặt → Giao diện ----------
    let panelEl = null;
    function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
    function slider(key, min, max, step, val, fmt, onInput) {
        const lab = el('label');
        const name = el('span', '', tr(key)); name.dataset.k = key;
        const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val;
        const v = el('span', 'bgset-val', fmt(val));
        r.oninput = () => { v.textContent = fmt(Number(r.value)); onInput(Number(r.value)); };
        lab.append(name, r, v);
        return lab;
    }
    function row(area) {
        const c = cfg[area];
        const wrap = el('div', 'bgset-row'); wrap.dataset.area = area;
        const thumb = el('div', 'bgset-thumb');
        const u = urlOf(c.src);
        if (u) thumb.style.backgroundImage = `url("${u.replace(/"/g, '%22')}")`; else thumb.classList.add('is-none');
        const ctl = el('div', 'bgset-ctl');
        const title = el('div', 'font-semibold text-sm', tr('bg.area_' + area));
        const btns = el('div', 'bgset-btns');
        const b = (key, fn) => { const x = el('button', 'btn h-7 text-xs', tr(key)); x.type = 'button'; x.onclick = fn; return x; };
        const err = el('div', 'bgset-err');
        btns.append(
            b('bg.pick', async () => {
                err.textContent = '';
                const r = await api.bgPick(area);
                if (!r) return; // bấm Huỷ
                if (r.ok) set(area, { src: r.path });
                else err.textContent = tr('bg.err_' + (r.error || 'read'));
            }),
            b('bg.default', () => { if (!/^(default|none)$/.test(c.src)) api.bgClear(area); set(area, { src: 'default' }); }),
            b('bg.none', () => { if (!/^(default|none)$/.test(c.src)) api.bgClear(area); set(area, { src: 'none' }); }),
        );
        const pct = v => Math.round(v * 100) + '%';
        const op = slider('bg.opacity', 0, 1, 0.05, c.opacity, pct, v => set(area, { opacity: v }));
        const bl = slider('bg.blur', 0, 12, 1, c.blur, v => v + 'px', v => set(area, { blur: v }));
        const posL = el('label');
        const posName = el('span', '', tr('bg.pos'));
        const sel = el('select', 'field h-7 text-xs');
        ['center', 'top', 'bottom'].forEach(k => { const o = el('option', '', tr('bg.pos_' + k)); o.value = k; if (c.pos === k) o.selected = true; sel.appendChild(o); });
        sel.onchange = () => set(area, { pos: sel.value });
        posL.append(posName, sel, el('span'));
        const adv = el('details', 'bgset-adv');
        adv.appendChild(el('summary', '', tr('bg.advanced')));
        adv.appendChild(slider('bg.dim', 0, 0.9, 0.05, c.dim, pct, v => set(area, { dim: v })));
        ctl.append(title, btns, op, bl, posL, adv, err);
        wrap.append(thumb, ctl);
        return wrap;
    }
    function buildPanel() {
        const p = el('div', 'panel p-4 flex flex-col gap-1');
        p.id = 'bg-panel';
        const head = el('div', 'flex items-center gap-2');
        head.appendChild(el('div', 'section-title', tr('bg.title')));
        const all = el('button', 'btn h-7 text-xs ml-auto', tr('bg.apply_all'));
        all.type = 'button';
        all.title = tr('bg.apply_all_tip');
        all.onclick = () => {
            const src = cfg.left;
            ['right', 'popup'].forEach(a => { cfg[a] = Object.assign({}, src); applyArea(a); });
            refreshPanel(); save();
        };
        head.appendChild(all);
        p.appendChild(head);
        p.appendChild(el('p', 'text-2xs text-dim mb-1', tr('bg.hint')));
        const rows = el('div', 'bgset-rows');
        p.appendChild(rows);
        return p;
    }
    function refreshPanel() {
        if (!panelEl) return;
        const rows = panelEl.querySelector('.bgset-rows');
        // giữ trạng thái mở "Nâng cao" của từng hàng khi vẽ lại
        const open = {};
        rows.querySelectorAll('.bgset-row').forEach(r => { open[r.dataset.area] = !!r.querySelector('details[open]'); });
        // đang kéo thanh trượt thì không vẽ lại hàng đó (tránh mất thao tác) — chỉ cập nhật ảnh xem trước
        const active = document.activeElement && document.activeElement.closest && document.activeElement.closest('.bgset-row');
        AREAS.forEach(a => {
            const old = rows.querySelector(`.bgset-row[data-area="${a}"]`);
            if (old && old === active && document.activeElement.type === 'range') return;
            const n = row(a);
            if (open[a]) n.querySelector('details').open = true;
            if (old) old.replaceWith(n); else rows.appendChild(n);
        });
    }
    function panel() {
        if (!panelEl) panelEl = buildPanel();
        refreshPanel();
        return panelEl;
    }
    window.addEventListener('i18n-changed', () => {
        if (!panelEl) return;
        panelEl.querySelector('.section-title').textContent = tr('bg.title');
        panelEl.querySelector('.ml-auto').textContent = tr('bg.apply_all');
        panelEl.querySelector('p').textContent = tr('bg.hint');
        refreshPanel();
    });

    async function load() {
        let s = {};
        try { s = (await api.getSettings()) || {}; } catch { /* chưa có tiến trình chính */ }
        cfg = norm(s.bg);
        applyAll();
        refreshPanel();
    }
    window.DotaBg = { panel, reload: load, apply: applyAll };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load, { once: true }); else load();
})();
