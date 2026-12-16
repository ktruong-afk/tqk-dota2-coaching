// Cài đặt → HUD → "Tips trong trận": bật/tắt từng LOẠI tip, danh sách tip "đã biết" (bật lại được),
// tip vừa hiện trong trận (bấm "Đã biết" để tắt hẳn tip đó). Luật tip là dữ liệu (knowledge/tips/rules)
// tải từ GitHub — xem docs/PHAT-HANH-DU-LIEU.md.
// Cài đặt → Kết nối Dota 2: "Ghi trận để phân tích" (capture.rs) — mặc định tắt.
(function () {
    'use strict';
    const api = window.dota;
    if (!api || !api.tipsStatus) return;
    const T = (k, v) => (window.t ? window.t(k, v) : k);
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const mmss = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

    let settings = {};
    async function loadSettings() { try { settings = (await api.getSettings()) || {}; } catch { settings = {}; } }
    async function save(patch) {
        try { settings = (await api.saveSettings(patch)) || settings; } catch { /* giữ nguyên */ }
        try { await api.tipsReload(); } catch { /* bản cũ */ }
    }
    const known = () => (Array.isArray(settings.tipsKnown) ? settings.tipsKnown.slice() : []);
    const cats = () => Object.assign({}, settings.tipsCats || {});

    // ---------- loại tip + đã biết + vừa hiện ----------
    async function renderTips() {
        const box = document.getElementById('tips-settings');
        if (!box) return;
        let st;
        try { st = await api.tipsStatus(); } catch { st = null; }
        await loadSettings();
        // khối hiện lại (mở Cài đặt / đổi tab) mà trạng thái không đổi -> giữ nguyên, không vẽ lại
        const sig = JSON.stringify([window.i18nLang, st, settings.tipsCats, settings.tipsKnown]);
        if (box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        box.textContent = '';
        if (!st || !st.order) return;

        box.appendChild(mk('div', 'text-xs font-semibold mt-1', T('tipset.cats')));
        const row = mk('div', 'flex flex-wrap gap-1.5');
        st.order.forEach(c => {
            const info = (st.categories || {})[c] || {};
            const on = cats()[c] !== false;
            const chip = mk('button', 'chip' + (on ? ' on' : ''), T('tipcat.' + c) + (info.count ? ' · ' + info.count : ''));
            chip.type = 'button';
            chip.setAttribute('aria-pressed', on ? 'true' : 'false');
            chip.onclick = async () => {
                const next = cats();
                if (on) next[c] = false; else delete next[c];
                await save({ tipsCats: next });
                renderTips();
            };
            row.appendChild(chip);
        });
        box.appendChild(row);
        box.appendChild(mk('p', 'text-2xs text-dim', T('tipset.cats_hint')));

        // tip vừa hiện trong trận
        box.appendChild(mk('div', 'text-xs font-semibold mt-1', T('tipset.recent')));
        const recent = (st.recent || []).slice(0, 6);
        if (!recent.length) box.appendChild(mk('div', 'text-2xs text-dim', T('tipset.recent_none')));
        recent.forEach(r => {
            const line = mk('div', 'flex items-center gap-2 text-xs');
            line.append(mk('span', 'text-dim tabular-nums w-10 shrink-0', mmss(r.clock)), mk('span', 'flex-1 min-w-0 truncate', r.text));
            line.lastChild.title = r.text;
            if (!known().includes(r.id)) {
                const b = mk('button', 'btn h-6 px-2 text-2xs', T('tipset.know'));
                b.type = 'button';
                b.onclick = async () => { const k = known(); k.push(r.id); await save({ tipsKnown: k }); renderTips(); };
                line.appendChild(b);
            }
            box.appendChild(line);
        });

        // đã biết
        box.appendChild(mk('div', 'text-xs font-semibold mt-1', T('tipset.known')));
        const kn = st.known || [];
        if (!kn.length) box.appendChild(mk('div', 'text-2xs text-dim', T('tipset.known_none')));
        kn.forEach(r => {
            const line = mk('div', 'flex items-center gap-2 text-xs');
            line.appendChild(mk('span', 'flex-1 min-w-0 truncate', r.text || r.id));
            const b = mk('button', 'btn h-6 px-2 text-2xs', T('tipset.on_again'));
            b.type = 'button';
            b.onclick = async () => { await save({ tipsKnown: known().filter(x => x !== r.id) }); renderTips(); };
            line.appendChild(b);
            box.appendChild(line);
        });

        const foot = mk('p', 'text-2xs text-dim', T('tipset.rules', { n: st.rules || 0 }) + ((st.unknown || []).length ? ' · ' + T('tipset.unknown', { n: st.unknown.length }) : ''));
        box.appendChild(foot);
    }

    // ---------- ghi trận để phân tích ----------
    async function renderCapture() {
        const box = document.getElementById('capture-settings');
        if (!box || !api.captureStatus) return;
        let st;
        try { st = await api.captureStatus(); } catch { st = null; }
        await loadSettings();
        const sig = JSON.stringify([window.i18nLang, st, settings.matchCapture]);
        if (box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        box.textContent = '';
        const lab = mk('label', 'flex items-start gap-2 text-xs');
        const cb = mk('input', 'mt-0.5');
        cb.type = 'checkbox';
        cb.checked = settings.matchCapture !== false; // giai đoạn thử nghiệm: mặc định BẬT
        cb.onchange = async () => { await save({ matchCapture: cb.checked }); renderCapture(); };
        lab.append(cb, mk('span', '', T('capture.label')));
        box.appendChild(lab);
        box.appendChild(mk('p', 'text-2xs text-dim', T('capture.hint')));
        const row = mk('div', 'flex items-center gap-2');
        const open = mk('button', 'btn h-7', T('capture.open'));
        open.type = 'button';
        open.onclick = () => api.captureOpen();
        row.appendChild(open);
        if (st) {
            const mb = Math.round((st.bytes || 0) / 1048576);
            row.appendChild(mk('span', 'text-2xs text-dim', (st.recording ? T('capture.recording') + ' · ' : '') + T('capture.status', { n: st.count || 0, mb })));
        }
        box.appendChild(row);
    }

    function renderAll() { renderTips(); renderCapture(); }

    // Vẽ khi khối hiện ra (mở Cài đặt), và cập nhật "tip vừa hiện" khi có tip mới
    function watch(id, fn) {
        const el = document.getElementById(id);
        if (!el || !('IntersectionObserver' in window)) { fn(); return; }
        new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) fn(); }).observe(el);
    }
    function init() {
        watch('tips-settings', renderTips);
        watch('capture-settings', renderCapture);
        if (api.onCoachSituation) api.onCoachSituation(() => { const b = document.getElementById('tips-settings'); if (b && b.offsetParent) renderTips(); });
        if (api.onI18n) api.onI18n(renderAll);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.DotaTipsSettings = { render: renderAll };
})();
