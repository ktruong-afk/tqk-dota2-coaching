// "Ghi combo" (combo_rec.rs) — cửa sổ lớn:
//  1) Thẻ "Lưu combo vừa ghi": ghi xong ở Hero Demo (nút ● trên hub / Ctrl+Shift+R) → bản nháp. KHÔNG cướp focus game:
//     chỉ mở khi anh đang ở app (cửa sổ có focus, không có popup khác) — đang chơi thì đợi quay lại app.
//  2) Cài đặt → HUD → "Combo của anh": sửa / xoá / xuất file (đưa vào data/training/<hero>.json) / gửi lên server.
(function () {
    'use strict';
    const api = window.dota;
    if (!api || !api.comboDraft) return;
    const T = (k, v) => (window.t ? window.t(k, v) : k);
    const { el } = window.DotaShared;
    const st = { core: null, byKey: {}, items: {}, imgBase: '', open: null, busy: false, dismissed: '' };
    const STAGES = ['early', 'core', 'mid', 'late', 'luxury'];

    async function ensureCore() {
        if (st.core) return;
        try {
            st.core = await api.loadCore();
            st.imgBase = st.core.imgBase || '';
            (st.core.heroes || []).forEach(h => { st.byKey[h.key] = h; });
            Object.values(st.core.items || {}).forEach(it => { st.items[it.key] = it; });
        } catch { st.core = { heroes: [], items: {} }; }
    }
    const titleCase = k => String(k || '').split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    const heroName = k => (st.byKey[k] && st.byKey[k].name) || String(k || '').replace(/_/g, ' ');
    const stepName = (id, names, hero) => {
        if (names && names[id]) return names[id];
        if (String(id).startsWith('item_')) { const it = st.items[id.slice(5)]; return it ? it.name : titleCase(id.slice(5)); }
        return String(id).replace(new RegExp('^' + (hero || '') + '_'), '').replace(/_/g, ' ');
    };
    function stepIcon(id) {
        const wrap = el('span', 'cr-ic');
        let src = '';
        try { src = window.DotaShared.iconSrc(id, st.imgBase); } catch { src = ''; }
        if (!src) { wrap.innerHTML = window.icon(String(id).startsWith('item_') ? 'package' : 'zap'); return wrap; }
        const im = document.createElement('img');
        im.alt = '';
        im.addEventListener('error', () => { wrap.innerHTML = window.icon('zap'); });
        im.src = src;
        wrap.appendChild(im);
        return wrap;
    }
    const button = (icon, text, onclick, cls = '') => {
        const b = el('button', 'btn whitespace-nowrap ' + cls);
        b.type = 'button';
        b.innerHTML = (icon ? window.icon(icon) : '') + '<span></span>';
        b.querySelector('span').textContent = text;
        b.onclick = onclick;
        return b;
    };

    // ---------- 1) thẻ lưu combo vừa ghi ----------
    async function openCard(d) {
        await ensureCore();
        if (st.open) st.open.remove();
        const hero = d.heroKey;
        let steps = (d.steps || []).slice();
        const passive = new Set();
        const ov = el('div', 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 gm-ov cr-ov');
        const card = el('div', 'panel gm-card p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto');
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-label', T('crec.title'));
        ov.appendChild(card);
        st.open = ov;
        const close = () => { ov.remove(); if (st.open === ov) st.open = null; };
        ov.onclick = e => { if (e.target === ov) close(); };
        ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

        const head = el('div', 'flex items-center gap-3');
        const ht = el('div', 'min-w-0 flex-1');
        ht.appendChild(el('div', 'text-lg font-semibold leading-tight', T('crec.title')));
        ht.appendChild(el('div', 'text-xs text-muted mt-1', T('crec.sub', { hero: heroName(hero), n: steps.length, s: d.secs })));
        head.appendChild(ht);
        const x = el('button', 'btn-icon shrink-0'); x.type = 'button'; x.innerHTML = window.icon('x'); x.title = T('common.close'); x.onclick = close;
        head.appendChild(x);
        card.appendChild(head);

        const field = (label, input) => { const w = el('label', 'flex flex-col gap-1 text-xs text-muted'); w.appendChild(el('span', '', label)); w.appendChild(input); return w; };
        const name = el('input', 'field h-9'); name.value = d.name || ''; name.maxLength = 80;
        card.appendChild(field(T('crec.name'), name));
        const note = el('input', 'field h-9'); note.maxLength = 300; note.placeholder = T('crec.note_ph');
        card.appendChild(field(T('crec.note'), note));

        // giai đoạn
        let stage = STAGES.includes(d.stage) ? d.stage : 'core';
        const sw = el('div', 'flex flex-col gap-1');
        sw.appendChild(el('span', 'text-xs text-muted', T('crec.stage')));
        const chips = el('div', 'flex flex-wrap gap-1.5');
        const paintStage = () => chips.querySelectorAll('.chip').forEach(c => { const on = c.dataset.v === stage; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
        STAGES.forEach(k => { const c = el('button', 'chip', T('crec.stage_' + k)); c.type = 'button'; c.dataset.v = k; c.onclick = () => { stage = k; paintStage(); }; chips.appendChild(c); });
        sw.appendChild(chips);
        card.appendChild(sw);
        paintStage();

        // các bước (bỏ bước thừa) + đồ cần (tự tính từ bước) + món bị động anh chọn thêm
        const stepsBox = el('div', 'flex flex-col gap-1');
        const needsBox = el('div', 'flex flex-wrap gap-1.5');
        function paintSteps() {
            stepsBox.innerHTML = '';
            stepsBox.appendChild(el('span', 'text-xs text-muted', T('crec.steps')));
            const row = el('div', 'flex flex-wrap items-center gap-1.5');
            steps.forEach((id, i) => {
                const c = el('span', 'cr-step');
                c.appendChild(stepIcon(id));
                c.appendChild(el('span', 'text-xs', stepName(id, d.stepNames, hero)));
                const rm = el('button', 'cr-x'); rm.type = 'button'; rm.innerHTML = window.icon('x'); rm.title = T('common.close');
                rm.disabled = steps.length <= 2;
                rm.onclick = () => { steps.splice(i, 1); paintSteps(); };
                c.appendChild(rm);
                row.appendChild(c);
                if (i < steps.length - 1) row.appendChild(el('span', 'text-dim', '→'));
            });
            stepsBox.appendChild(row);
            needsBox.innerHTML = '';
            needs().forEach(k => needsBox.appendChild(el('span', 'chip on', stepName('item_' + k, d.stepNames, hero))));
            if (!needs().length) needsBox.appendChild(el('span', 'text-2xs text-dim', '—'));
        }
        const needs = () => {
            const out = [];
            steps.forEach(s => { if (s.startsWith('item_') && !out.includes(s.slice(5))) out.push(s.slice(5)); });
            passive.forEach(k => { if (!out.includes(k)) out.push(k); });
            return out;
        };
        card.appendChild(stepsBox);
        const nw = el('div', 'flex flex-col gap-1');
        nw.appendChild(el('span', 'text-xs text-muted', T('crec.needs')));
        nw.appendChild(needsBox);
        card.appendChild(nw);
        if ((d.passiveOptions || []).length) {
            const pw = el('div', 'flex flex-col gap-1');
            pw.appendChild(el('span', 'text-xs text-muted', T('crec.passive')));
            const pr = el('div', 'flex flex-wrap gap-1.5');
            d.passiveOptions.forEach(p => {
                const c = el('button', 'chip', p.name || p.item); c.type = 'button';
                c.onclick = () => { if (passive.has(p.item)) passive.delete(p.item); else passive.add(p.item); c.classList.toggle('on', passive.has(p.item)); paintSteps(); };
                pr.appendChild(c);
            });
            pw.appendChild(pr);
            card.appendChild(pw);
        }
        paintSteps();

        const time = el('input', 'field h-9 w-28'); time.type = 'number'; time.min = '2'; time.max = '30'; time.step = '0.5'; time.value = d.timeLimit != null ? d.timeLimit : '';
        const tw = field(T('crec.time'), time);
        tw.appendChild(el('span', 'text-2xs text-dim', T('crec.time_hint', { s: d.secs })));
        card.appendChild(tw);

        const msg = el('div', 'text-xs');
        const gf = el('div', 'gm-foot');
        gf.appendChild(msg);
        const foot = el('div', 'flex flex-wrap items-center justify-end gap-2');
        gf.appendChild(foot);
        foot.appendChild(button('trash-2', T('crec.discard'), async () => { await api.comboDraftDiscard(); close(); }, 'btn-ghost'));
        foot.appendChild(button('', T('crec.later'), () => { st.dismissed = d.createdAt || 'x'; close(); }));
        foot.appendChild(button('save', T('crec.save'), async () => {
            const tl = parseFloat(time.value);
            const r = await api.comboUserSave({ hero, fromDraft: true,
                combo: { name: name.value.trim(), note: note.value.trim(), stage, steps, needs: needs(), timeLimit: Number.isFinite(tl) ? tl : null } });
            if (r && r.ok) { close(); renderMine(); window.DotaToast && window.DotaToast(T('crec.saved')); return; }
            msg.className = 'text-xs text-bad';
            msg.textContent = T('crec.errors') + ' ' + ((r && r.errors) || []).join('; ');
        }, 'btn-primary'));
        card.appendChild(gf);
        document.body.appendChild(ov);
        setTimeout(() => name.focus(), 50);
    }

    async function checkDraft() {
        if (st.busy) return;
        st.busy = true;
        try {
            const d = await api.comboDraft();
            if (!d || !d.steps || st.open) return;
            if ((d.createdAt || 'x') === st.dismissed) return;
            if (document.hidden || !document.hasFocus() || document.body.classList.contains('hud-mode')) return;
            if (document.querySelector('.fixed.inset-0.z-50, .ux-modal:not([hidden])')) { setTimeout(checkDraft, 4000); return; }
            await openCard(d);
        } catch { /* bỏ qua */ } finally { st.busy = false; }
    }

    // ---------- 2) Cài đặt → "Combo của anh" ----------
    async function renderMine() {
        const box = document.getElementById('usercombo-settings');
        if (!box) return;
        await ensureCore();
        let all = {};
        try { all = (await api.comboUserList({})) || {}; } catch { all = {}; }
        box.innerHTML = '';
        box.appendChild(el('div', 'section-title mt-2', T('crec.mine_title')));
        box.appendChild(el('p', 'text-2xs text-dim', T('crec.mine_hint')));
        const heroes = Object.keys(all);
        if (!heroes.length) { box.appendChild(el('p', 'text-xs text-muted', T('crec.mine_empty'))); return; }
        const flash = el('div', 'text-xs');
        box.appendChild(flash);
        const say = (text, bad) => { flash.className = 'text-xs ' + (bad ? 'text-bad' : 'text-good'); flash.textContent = text; };
        heroes.forEach(hero => {
            const grp = el('div', 'flex flex-col gap-1.5 cr-hero');
            const hh = el('div', 'flex items-center gap-2');
            hh.appendChild(el('span', 'text-sm font-semibold flex-1', heroName(hero)));
            hh.appendChild(button('download', T('crec.export'), async () => {
                const r = await api.comboUserExport({ hero, open: true });
                if (r && r.ok) say(T('crec.exported', { n: r.count, path: r.path })); else say(String((r && r.error) || 'error'), true);
            }, 'btn-ghost h-7'));
            grp.appendChild(hh);
            (all[hero] || []).forEach(c => {
                const row = el('div', 'cr-row flex items-center gap-2');
                const chain = el('div', 'flex items-center gap-1 shrink-0');
                (c.steps || []).slice(0, 6).forEach(s => chain.appendChild(stepIcon(s)));
                row.appendChild(chain);
                const info = el('div', 'min-w-0 flex-1');
                const nm = el('input', 'field h-7 w-full text-sm'); nm.value = c.name || ''; nm.maxLength = 80;
                const nt = el('input', 'field h-7 w-full text-xs mt-1'); nt.value = c.note || ''; nt.maxLength = 300; nt.placeholder = T('guide.note_ph');
                info.append(nm, nt);
                row.appendChild(info);
                const sel = el('select', 'field h-7 text-xs');
                STAGES.forEach(k => { const o = el('option', '', T('crec.stage_' + k)); o.value = k; if (k === c.stage) o.selected = true; sel.appendChild(o); });
                row.appendChild(sel);
                row.appendChild(button('save', T('crec.edit'), async () => {
                    const r = await api.comboUserSave({ hero, combo: Object.assign({}, c, { name: nm.value.trim(), note: nt.value.trim(), stage: sel.value }) });
                    if (r && r.ok) say(T('crec.saved')); else say(T('crec.errors') + ' ' + ((r && r.errors) || []).join('; '), true);
                }, 'btn-ghost h-7'));
                row.appendChild(button('upload', T('crec.submit'), async () => {
                    const r = await api.comboUserSubmit({ hero, id: c.id });
                    if (r && r.ok) { say(T('crec.submitted')); return; }
                    const e = (r && r.error) || '';
                    say(e === 'no_role' ? T('crec.no_role') : e === 'not_logged_in' ? T('crec.login') : T('crec.submit_err', { e }), true);
                }, 'btn-ghost h-7'));
                row.appendChild(button('trash-2', T('crec.delete'), async () => {
                    if (!window.confirm(T('crec.delete_q', { name: c.name || '' }))) return;
                    await api.comboUserDelete({ hero, id: c.id });
                    renderMine();
                }, 'btn-ghost h-7'));
                grp.appendChild(row);
            });
            box.appendChild(grp);
        });
    }

    function init() {
        if (api.onComboDraft) api.onComboDraft(() => setTimeout(checkDraft, 200));
        if (api.onComboUserChanged) api.onComboUserChanged(() => renderMine());
        window.addEventListener('focus', () => setTimeout(checkDraft, 350));
        document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(checkDraft, 350); });
        setTimeout(checkDraft, 3000);
        const box = document.getElementById('usercombo-settings');
        if (box && 'IntersectionObserver' in window) new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) renderMine(); }).observe(box);
        else renderMine();
        window.addEventListener('i18n-changed', renderMine);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.DotaComboRec = { openCard, checkDraft, renderMine };
})();
