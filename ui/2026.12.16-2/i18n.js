// Hỗ trợ nhiều ngôn ngữ phía giao diện. Từ điển lấy đồng bộ từ tiến trình chính (app/i18n.js) lúc tải trang.
// Dùng:
//   JS:   t('khoá', { bien: 1 })
//   HTML: <span data-i18n="khoá"></span>          → textContent
//         data-i18n-html="khoá"                    → innerHTML (chỉ cho chuỗi trong locales/*.json — nguồn tin cậy, có <b>…)
//         data-i18n-title / -placeholder / -tip    → thuộc tính tương ứng
// Đổi ngôn ngữ → tiến trình chính gửi từ điển mới, mọi cửa sổ đổi chữ tại chỗ (không tải lại, giữ nguyên trạng thái).
(function () {
    let b = (window.dota && window.dota.i18n && window.dota.i18n()) || { lang: 'vi', dict: {}, fallback: {} };
    if (!b.dict) b.dict = {};
    if (!b.fallback) b.fallback = {};
    const fmt = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m)) : s);
    // Thiếu khoá ở mọi ngôn ngữ (đang dùng → en → vi, Rust gộp sẵn vào fallback): KHÔNG hiện khoá thô —
    // dùng chữ mặc định nơi gọi truyền vào (t(key, vars, 'Chữ mặc định')) hoặc đoạn cuối của khoá; báo 1 lần → logs/i18n-missing.log
    const reported = new Set();
    const humanize = key => { const s = String(key).split('.').pop().replace(/[_-]+/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : ''; };
    window.t = (key, vars, def) => {
        const s = b.dict[key] ?? (b.fallback || {})[key];
        if (s !== undefined) return fmt(s, vars);
        if (!reported.has(key)) { reported.add(key); try { window.dota && window.dota.i18nMissing && window.dota.i18nMissing(key); } catch (e) { /* bỏ qua */ } }
        return typeof def === 'string' && def ? fmt(def, vars) : humanize(key);
    };
    window.i18nLang = b.lang;
    window.i18nLanguages = b.languages || [];
    document.documentElement.lang = b.lang;
    function hydrate(root) {
        (root.querySelectorAll ? root : document).querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-title],[data-i18n-placeholder],[data-i18n-tip]').forEach(el => {
            if (el.dataset.i18n) {
                // giữ icon <i data-icon> đứng đầu nếu có
                const icon = el.querySelector(':scope > i[data-icon], :scope > svg.ico');
                el.textContent = t(el.dataset.i18n);
                if (icon) el.prepend(icon);
            }
            if (el.dataset.i18nHtml) el.innerHTML = t(el.dataset.i18nHtml);
            if (el.dataset.i18nTitle) el.title = t(el.dataset.i18nTitle);
            if (el.dataset.i18nPlaceholder) el.placeholder = t(el.dataset.i18nPlaceholder);
            if (el.dataset.i18nTip) el.dataset.tip = t(el.dataset.i18nTip);
        });
    }
    window.i18nHydrate = hydrate;
    // Đổi ngôn ngữ TẠI CHỖ: nhận từ điển mới → thay chữ trong HTML → báo các script vẽ lại phần chữ sinh từ JS (sự kiện 'i18n-changed')
    if (window.dota && window.dota.onI18n) window.dota.onI18n(nb => {
        b = nb || b;
        if (!b.dict) b.dict = {};
        if (!b.fallback) b.fallback = {};
        window.i18nLang = b.lang;
        window.i18nLanguages = b.languages || [];
        document.documentElement.lang = b.lang;
        hydrate(document);
        window.dispatchEvent(new CustomEvent('i18n-changed', { detail: b.lang }));
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => hydrate(document));
    else hydrate(document);
})();
