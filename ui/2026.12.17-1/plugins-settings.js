// Cài đặt → Cập nhật → "Tiện ích (core)": core TÍNH NĂNG MỚI tải về (plugin — src-tauri/src/plugins.rs, docs/CORE-API.md).
// Mỗi core: bật/tắt + cài đặt nó khai báo trong core.json (bool / number / select) — vẽ CHUNG, không có HTML/JS từ core.
// Dựng 1 lần theo chữ ký danh sách (id, version, khai báo); đổi giá trị chỉ cập nhật tại chỗ (không vẽ lại).
(function () {
    'use strict';
    const api = window.dota;
    if (!api || !api.corePlugins) return;
    const T = (k, v) => (window.t ? window.t(k, v) : k);
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    let box = null, sig = '';

    function mount() {
        if (box && document.body.contains(box)) return box;
        const anchor = document.getElementById('update-status');
        if (!anchor) return null;
        box = mk('div', 'flex flex-col gap-2 mt-3');
        box.id = 'core-plugins';
        anchor.after(box);
        return box;
    }
    const save = (id, patch) => api.corePluginSet(Object.assign({ id }, patch)).catch(() => { });

    function control(p, d) {
        const val = (p.values || {})[d.key];
        const wrap = mk('label', 'flex items-center gap-2 text-xs');
        wrap.appendChild(mk('span', 'min-w-0 flex-1', d.label || d.key));
        let input;
        if (d.type === 'bool') {
            input = mk('input'); input.type = 'checkbox'; input.checked = !!val;
            input.onchange = () => save(p.id, { values: { [d.key]: input.checked } });
        } else if (d.type === 'number') {
            input = mk('input', 'input h-6 w-20'); input.type = 'number';
            input.min = d.min; input.max = d.max; input.step = d.step; input.value = val;
            input.onchange = () => { const n = Math.min(d.max, Math.max(d.min, Number(input.value) || d.min)); input.value = n; save(p.id, { values: { [d.key]: n } }); };
        } else if (d.type === 'select') {
            input = mk('select', 'input h-6');
            (d.options || []).forEach(o => { const op = mk('option', '', o.label || o.value); op.value = o.value; input.appendChild(op); });
            input.value = val;
            input.onchange = () => save(p.id, { values: { [d.key]: input.value } });
        } else return null;
        input.dataset.key = d.key;
        wrap.appendChild(input);
        return wrap;
    }

    async function render() {
        const b = mount();
        if (!b) return;
        let list = [];
        try { list = (await api.corePlugins()) || []; } catch { list = []; }
        const s = JSON.stringify(list.map(p => [p.id, p.version, p.title, p.settings, p.buttons]));
        if (s === sig) { // chỉ cập nhật giá trị tại chỗ
            list.forEach(p => {
                const row = b.querySelector(`[data-plugin="${CSS.escape(p.id)}"]`);
                if (!row) return;
                const on = row.querySelector('.cp-on'); if (on && on.checked !== !!p.enabled) on.checked = !!p.enabled;
                row.querySelectorAll('[data-key]').forEach(i => {
                    const v = (p.values || {})[i.dataset.key];
                    if (i.type === 'checkbox') { if (i.checked !== !!v) i.checked = !!v; } else if (String(i.value) !== String(v)) i.value = v;
                });
            });
            return;
        }
        sig = s;
        b.textContent = '';
        b.hidden = !list.length;
        if (!list.length) return;
        b.appendChild(mk('div', 'section-title', T('plugin.settings_title')));
        list.forEach(p => {
            const row = mk('div', 'panel p-2 flex flex-col gap-1');
            row.dataset.plugin = p.id;
            const head = mk('label', 'flex items-center gap-2 text-sm');
            const on = mk('input', 'cp-on'); on.type = 'checkbox'; on.checked = !!p.enabled;
            on.onchange = () => save(p.id, { enabled: on.checked });
            head.append(on, mk('span', 'flex-1 min-w-0 truncate', p.title || p.id), mk('span', 'text-2xs text-dim', `${p.version} · ${p.origin === 'pack' ? T('plugin.from_pack') : T('plugin.from_bundled')}`));
            row.appendChild(head);
            (p.settings || []).forEach(d => { const c = control(p, d); if (c) row.appendChild(c); });
            b.appendChild(row);
        });
    }

    function init() { render(); }
    document.addEventListener('DOMContentLoaded', init);
    if (document.readyState !== 'loading') init();
    // core vừa được áp dụng (cập nhật core) → danh sách có thể đổi
    if (api.onDataApplied) api.onDataApplied(() => render());
    window.DotaCorePlugins = { refresh: render };
})();
