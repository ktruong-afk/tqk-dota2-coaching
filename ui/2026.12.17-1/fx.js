// Hiệu ứng hiện nội dung "tinh tế" cho cửa sổ chính (chỉ nạp ở index.html, không nạp ở hub mini / bảng chữ).
// - Đổi màn: GSAP trong renderer.js (playEnter). File này KHÔNG đụng tới màn, chỉ lo phần tử chèn vào sau:
//   lưới hero lần đầu, gợi ý pick, card counter, guide, kết quả API, popover / menu, ảnh hero.
// - Chỉ chạy khi (a) khối chứa được lấp lần ĐẦU, hoặc (b) người dùng vừa thao tác (< 600 ms).
//   Vẽ lại do dữ liệu GSI (~2 lần/giây) không có thao tác → không animate lại → không nháy.
// - Màn Vào trận (#screen-live) vẽ lại liên tục: bỏ qua hoàn toàn.
// - Dùng Web Animations API: không thêm class, không giữ style thừa, không chặn click.
// - Hệ điều hành bật "giảm chuyển động" → tắt hết.
(() => {
    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (!document.body || !Element.prototype.animate) return;
    // Giảm chuyển động của hệ điều hành HOẶC chế độ nhẹ máy (html.perf-lite) -> hiện ngay, không hiệu ứng
    const reduced = () => !!(mq && mq.matches) || document.documentElement.classList.contains('perf-lite');

    const BLOCKS = '.panel, .rp-cell, .hero-tile, .sug-row, .mode-card, .stat, .item-chip, .acct-box, .acct-menu, .note-card, .route-table tr';
    const POPS = '#accent-pop, .acct-menu, #uprof-hint, #gsi-banner, [role="menu"], [role="dialog"]';
    const SKIP = '#screen-live, .hero-expand, [data-fx-skip]';
    const EASE = 'cubic-bezier(.22, 1, .36, 1)';
    const STEP = 18;      // so le mỗi ô (ms)
    const MAX_DELAY = 260; // tổng so le tối đa (ms)

    let lastInput = 0;
    const mark = () => { lastInput = performance.now(); };
    ['pointerdown', 'keydown', 'wheel'].forEach(t => window.addEventListener(t, mark, { capture: true, passive: true }));
    const userActed = () => performance.now() - lastInput < 600;

    const filled = new WeakSet();   // khối chứa đã được lấp lần đầu
    const recent = new Map();       // id khối chứa → lần animate gần nhất (chống khối bị tạo lại liên tục)

    function fadeIn(el, delay, dy) {
        el.animate(
            [{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }],
            { duration: 220, delay, easing: EASE, fill: 'backwards' }
        );
    }
    function containerKey(el) {
        const host = el.parentElement && el.parentElement.closest('[id]');
        return host ? host.id : '';
    }
    function allowed(el) {
        if (reduced() || document.hidden) return false;
        if (el.closest(SKIP)) return false;
        const parent = el.parentElement;
        if (!parent) return false;
        if (userActed()) return true;
        // lần đầu khối chứa có nội dung
        if (filled.has(parent)) return false;
        const key = containerKey(el);
        const t = recent.get(key);
        if (key && t && performance.now() - t < 2000) return false; // khối bị dựng lại liên tục → coi như vẽ lại
        return true;
    }

    // Ảnh hero / đồ: hiện dần khi tải xong, thay vì bật ra
    function watchImg(img) {
        if (img.complete || reduced() || img.closest(SKIP)) return;
        img.addEventListener('load', () => {
            if (!reduced()) img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
        }, { once: true });
    }

    function onAdded(nodes) {
        const groups = new Map(); // parent → [phần tử]
        for (const n of nodes) {
            if (n.nodeType !== 1) continue;
            const imgs = n.tagName === 'IMG' ? [n] : n.querySelectorAll ? n.querySelectorAll('img') : [];
            imgs.forEach(watchImg);
            const el = n.matches && n.matches(BLOCKS) ? n : null;
            if (!el) continue;
            const p = el.parentElement;
            if (!p) continue;
            if (!groups.has(p)) groups.set(p, []);
            groups.get(p).push(el);
        }
        for (const [p, els] of groups) {
            const ok = allowed(els[0]);
            filled.add(p);
            if (!ok) continue;
            const key = containerKey(els[0]);
            if (key) recent.set(key, performance.now());
            // chỉ animate các ô nhìn thấy (lưới 127 hero: phần dưới màn hình hiện luôn, không tốn)
            const vh = window.innerHeight;
            let i = 0;
            for (const el of els) {
                const r = el.getBoundingClientRect();
                if (r.bottom < 0 || r.top > vh) continue;
                fadeIn(el, Math.min(i * STEP, MAX_DELAY), 6);
                i++;
            }
        }
    }

    // Popover / menu / thông báo: hiện ra khi bỏ class "hidden"
    function onShown(el) {
        if (reduced() || el.closest(SKIP)) return;
        el.animate(
            [{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }],
            { duration: 170, easing: EASE }
        );
    }

    const mo = new MutationObserver(list => {
        const added = [];
        for (const m of list) {
            if (m.type === 'childList') { m.addedNodes.forEach(n => added.push(n)); continue; }
            if (m.type === 'attributes' && m.target.matches && m.target.matches(POPS)) {
                const was = (m.oldValue || '').split(/\s+/).includes('hidden');
                const now = m.target.classList.contains('hidden');
                if (was && !now) onShown(m.target);
            }
        }
        if (added.length) onAdded(added);
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

    // Ảnh đã có sẵn lúc nạp trang
    document.querySelectorAll('img').forEach(watchImg);
})();
