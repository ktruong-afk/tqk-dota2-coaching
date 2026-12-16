// Guide (hero · vị trí · patch): gợi ý ở màn Hero & Guide, nhập / xuất file, tạo guide từ trận đã chơi.
// Dùng window.dota (preload) + DotaShared. renderer.js gọi DotaGuides.renderForHero; combo-history.js / renderer.js gọi openCreate.
(() => {
    const api = window.dota;
    const { el, fileUrl, imgOrText, spellIcon } = window.DotaShared;
    const st = { core: null, byKey: {}, itemByKey: {}, imgBase: '', sel: {} };
    const ROLE_POS = { Carry: [1], Mid: [2], Offlane: [3], Support: [4, 5] };
    const SRC_KEY = { builtin: 'guide.src_builtin', imported: 'guide.src_imported', myGame: 'guide.src_mine' };

    async function ensureCore() {
        if (st.core) return;
        st.core = await api.loadCore();
        st.imgBase = st.core.imgBase;
        st.core.heroes.forEach(h => { st.byKey[h.key] = h; });
        Object.values(st.core.items).forEach(it => { st.itemByKey[it.key] = it; });
    }
    const itemImg = it => window.DotaShared.imgSrc('item', it && (it.img || it.key), st.imgBase);
    const prettySkill = (name, heroKey) => String(name).replace(new RegExp('^' + heroKey + '_'), '').replace(/_/g, ' ');
    const fmtMin = m => (m == null ? '—' : `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`);
    const errText = e => t('guide.err.' + String(e || 'x').split(':')[0], { item: String(e || '').split(':')[1] || '' });

    function flash(box, text, bad) {
        const old = box.querySelector('.guide-flash');
        if (old) old.remove();
        const m = el('div', 'guide-flash text-xs ' + (bad ? 'text-bad' : 'text-good'), text);
        box.prepend(m);
        setTimeout(() => m.remove(), 5000);
    }
    const btn = (icon, text, onclick, cls = '') => {
        const b = el('button', 'btn whitespace-nowrap ' + cls);
        b.innerHTML = window.icon(icon) + text;
        b.onclick = e => { e.stopPropagation(); onclick(b); };
        return b;
    };
    // nút xoá 2 lần bấm (như màn Lịch sử)
    function armedDelete(onConfirm) {
        const label = () => window.icon('trash-2') + t('common.delete');
        const b = el('button', 'btn whitespace-nowrap hover:text-bad');
        b.innerHTML = label();
        b.onclick = e => {
            e.stopPropagation();
            if (b.dataset.armed) { onConfirm(); return; }
            b.dataset.armed = '1';
            b.innerHTML = window.icon('trash-2') + t('common.confirm_delete');
            setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.innerHTML = label(); } }, 3000);
        };
        return b;
    }

    // Sắp xếp gợi ý: đúng vai trò anh chọn → của anh / nhập → mới nhất → dựng sẵn
    function rank(g, role, patch, position) {
        const pos = position ? [position] : ROLE_POS[role] || [];
        return (pos.includes(g.position) ? 0 : 4) + (g.patch && g.patch === patch ? 0 : 2) + (g.source === 'builtin' ? 1 : 0);
    }
    const isOutdated = (g, curPatch) => Boolean(g && g.source !== 'builtin' && g.patch && curPatch && g.patch !== curPatch && g.patch.localeCompare(curPatch, undefined, { numeric: true }) < 0);

    const PHASE_KEY = { early: 'guide.phase_early', mid: 'guide.phase_mid', late: 'guide.phase_late' };
    const COND_KEY = { enemy_tag: 'guide.cond_enemy_tag', enemy_hero: 'guide.cond_enemy_hero', lane: 'guide.cond_lane', lane_result: 'guide.cond_lane_result', text: 'guide.cond_text' };
    const sectionName = (s, i) => s.title || (s.phase ? t(PHASE_KEY[s.phase]) : t('guide.section_n', { n: i + 1 }));
    function condText(w) {
        if (!w) return t('guide.cond_none');
        let v = w.value;
        if (w.type === 'enemy_hero') v = (st.byKey[w.value] || { name: w.value }).name;
        else if (w.type === 'lane_result') v = t(w.value === 'win' ? 'guide.cond_win' : 'guide.cond_lose');
        return `${t(COND_KEY[w.type])}: ${v}`;
    }
    const stepName = (k, heroKey) => (st.itemByKey[k] ? st.itemByKey[k].name : prettySkill(k, heroKey));
    function itemRow(items) {
        const row = el('div', 'flex flex-wrap gap-2');
        items.forEach(x => {
            const it = st.itemByKey[x.item] || { name: x.item };
            const cell = el('div', 'flex flex-col items-center gap-0.5 w-14');
            const chip = el('div', 'item-chip');
            chip.appendChild(imgOrText(itemImg(it), it.name));
            chip.dataset.tip = it.name + (x.note ? ' — ' + x.note : '');
            cell.append(chip, el('span', 'text-3xs tabular-nums', fmtMin(x.min)));
            row.appendChild(cell);
        });
        return row;
    }
    const labelled = (label, text) => { const d = el('div', 'text-xs whitespace-pre-wrap'); d.append(el('span', 'text-dim', label + ': '), document.createTextNode(text)); return d; };

    function detail(g) {
        const box = el('div', 'flex flex-col gap-3 pt-3 border-t border-line');
        (g.sections || []).forEach((s, i) => {
            const sec = el('div', 'flex flex-col gap-2 rounded-lg border border-line p-3');
            sec.appendChild(el('div', 'text-sm font-semibold', sectionName(s, i)));
            if (s.items.length) sec.appendChild(itemRow(s.items));
            if (s.skills.length) sec.appendChild(labelled(t('guide.skills'), s.skills.map(k => prettySkill(k, g.heroKey)).join(' → ')));
            if (s.skillNote) sec.appendChild(el('div', 'text-xs text-muted whitespace-pre-wrap', s.skillNote));
            s.combos.forEach(c => sec.appendChild(labelled(c.name || t('guide.f_combos'), c.steps.map(k => stepName(k, g.heroKey)).join(' → ') + (c.note ? ' — ' + c.note : ''))));
            if (s.farm) sec.appendChild(labelled(t('guide.f_farm'), s.farm));
            if (s.rat) sec.appendChild(labelled(t('guide.f_rat'), s.rat));
            if (s.notes) sec.appendChild(el('div', 'text-xs text-muted whitespace-pre-wrap', s.notes));
            s.options.forEach(o => {
                const ob = el('div', 'flex flex-col gap-1.5 rounded-md bg-hover/50 p-2');
                ob.appendChild(el('div', 'text-xs font-medium', `${t('guide.cond_if')} ${condText(o.when)}${o.label ? ' · ' + o.label : ''}`));
                if (o.items.length) ob.appendChild(itemRow(o.items));
                if (o.skills.length) ob.appendChild(labelled(t('guide.skills'), o.skills.map(k => prettySkill(k, g.heroKey)).join(' → ')));
                if (o.notes) ob.appendChild(el('div', 'text-xs text-muted whitespace-pre-wrap', o.notes));
                sec.appendChild(ob);
            });
            box.appendChild(sec);
        });
        if (g.notes) box.appendChild(el('div', 'text-xs text-muted whitespace-pre-wrap', g.notes));
        return box;
    }

    function metaLine(g) {
        // guide tu tran cua anh: them ket qua + ngay + K/D/A
        const mt = g.match || {};
        const res = mt.result === 'win' ? t('guide.res_win') : mt.result === 'loss' ? t('guide.res_loss') : '';
        const day = mt.date ? new Date(mt.date).toLocaleDateString(document.documentElement.lang || undefined) : '';
        return [g.patch, t(SRC_KEY[g.source] || SRC_KEY.imported) + (g.source === 'builtin' && g.share ? ` ${g.share}%` : ''),
            `pos ${g.position}`, g.lane, res, day, mt.kda ? 'K/D/A ' + mt.kda : '', g.author && g.source !== 'builtin' ? g.author : ''].filter(Boolean).join(' · ');
    }

    // Danh sách gợi ý của 1 hero. box: phần tử chứa; opts.role: vai trò anh đã chọn (gợi ý đúng vai trò lên đầu)
    async function renderForHero(box, heroId, opts = {}) {
        // Chống vẽ trùng: lần gọi sau thay lần gọi trước (2 lần chồng nhau từng làm khối Guide hiện 2 lần)
        const tok = (box._guideTok = (box._guideTok || 0) + 1);
        await ensureCore();
        if (box._guideTok !== tok) return;
        const h = st.core.heroes.find(x => x.id === heroId);
        box.innerHTML = '';
        if (!h) return;
        const data = (await api.guidesForHero(heroId)) || { guides: [], active: null, patch: '', tags: [] };
        if (!box.isConnected || box._guideTok !== tok) return;
        box.innerHTML = '';
        const list = [...data.guides].sort((a, b) => rank(a, opts.role, data.patch, opts.position) - rank(b, opts.role, data.patch, opts.position));
        // Khung phai hep: tieu de khong xuong dong, cac nut tu xuong hang duoi
        const head = el('div', 'flex items-center gap-2 flex-wrap');
        head.append(el('span', 'section-title whitespace-nowrap', t('guide.title')), el('span', 'text-2xs text-dim whitespace-nowrap', data.patch ? t('guide.patch_now', { patch: data.patch }) : ''));
        const imp = btn('download', t('guide.import'), async () => {
            const r = await api.guidesImport();
            if (!r) return;
            if (r.ok) { st.sel[h.key] = r.guide.id; renderForHero(box, heroId, opts); } else flash(box, errText(r.error), true);
        });
        const mk = btn('plus', t('guide.create'), () => openEditor(box, heroId, opts, null), 'ml-auto');
        const tpl = btn('download', t('guide.template'), async () => {
            const r = await api.guidesTemplate(h.key);
            if (r) flash(box, r.ok ? t('guide.template_saved', { file: r.file }) : errText(r.error), !r.ok);
        });
        head.append(mk, tpl);
        head.appendChild(imp);
        box.appendChild(head);
        if (!list.length) { box.appendChild(el('div', 'text-xs text-muted', t('guide.none'))); return; }
        const cur = st.sel[h.key] && list.find(g => g.id === st.sel[h.key]) ? st.sel[h.key] : (data.active && list.find(g => g.id === data.active) ? data.active : list[0].id);
        const rows = el('div', 'flex flex-col gap-1');
        list.forEach(g => {
            const on = g.id === cur;
            const r = el('div', 'flex items-center gap-2 rounded-lg px-3 py-2 cursor-pointer hover:bg-hover' + (on ? ' bg-accent/15' : ''));
            const txt = el('div', 'min-w-0 flex-1');
            const l1 = el('div', 'flex items-center gap-2');
            l1.appendChild(el('span', 'text-sm font-medium truncate', g.title));
            if (g.id === data.active) l1.appendChild(el('span', 'chip on', t('guide.active')));
            if (isOutdated(g, data.patch || (st.core && st.core.patch))) l1.appendChild(el('span', 'chip text-warn border-warn/40', t('guide.outdated', { patch: g.patch })));
            txt.append(l1, el('div', 'text-3xs text-dim', metaLine(g)));
            r.appendChild(txt);
            r.appendChild(btn(g.id === data.active ? 'x' : 'check', t(g.id === data.active ? 'guide.unuse' : 'guide.use'), async () => {
                await api.guidesSetActive(h.key, g.id === data.active ? null : g.id);
                renderForHero(box, heroId, opts);
            }));
            r.appendChild(btn('pencil', g.source === 'builtin' ? t('guide.edit_copy') : t('guide.edit'), () => openEditor(box, heroId, opts, g)));
            if (g.source !== 'builtin') {
                r.appendChild(btn('external-link', t('guide.export'), async () => {
                    const res = await api.guidesExport(g.id);
                    if (res) flash(box, res.ok ? t('guide.exported', { file: res.file }) : errText(res.error), !res.ok);
                }));
                r.appendChild(armedDelete(async () => { await api.guidesDelete(g.id); delete st.sel[h.key]; renderForHero(box, heroId, opts); }));
            }
            r.onclick = () => { st.sel[h.key] = g.id; renderForHero(box, heroId, opts); };
            rows.appendChild(r);
        });
        box.appendChild(rows);
        box.appendChild(detail(list.find(g => g.id === cur)));
    }

    // ---- Trình soạn guide theo KHỐI: tạo mới / sửa / sao từ guide dựng sẵn. Mỗi khối là một "div" nhân bản được (thêm, nhân đôi, đổi chỗ, xoá) ----
    const emptySection = (phase, title) => ({ title: title || '', phase: phase || null, items: [], skills: [], skillNote: '', combos: [], farm: '', rat: '', notes: '', options: [] });
    const cloneJson = o => JSON.parse(JSON.stringify(o));

    async function openEditor(box, heroId, opts, g) {
        await ensureCore();
        const h = st.core.heroes.find(x => x.id === heroId);
        const abilities = ((await api.abilitiesList(heroId)) || []).filter(a => a.id);
        const data = (await api.guidesForHero(heroId)) || { guides: [], active: null, patch: '', tags: [] };
        const tags = data.tags || [];
        const curPatch = data.patch || (st.core && st.core.patch) || '';
        const editId = g && g.source !== 'builtin' ? g.id : null;
        const draft = {
            title: g ? (g.source === 'builtin' ? '' : g.title) : '', patch: (g && g.patch) || curPatch, position: (g && g.position) || 3, lane: (g && g.lane) || 'Off',
            author: (g && g.source !== 'builtin' && g.author) || '', notes: (g && g.notes) || '',
            sections: g && g.sections && g.sections.length ? cloneJson(g.sections) : [emptySection('early', t('guide.phase_early'))],
        };
        const nameOf = key => { const it = st.itemByKey[key]; return it ? it.name : key; };
        const keyOf = text => {
            const q = String(text || '').trim().toLowerCase();
            if (!q) return null;
            const all = Object.values(st.core.items);
            const hit = all.find(i => i.key === q) || all.find(i => i.name.toLowerCase() === q);
            return hit ? hit.key : null;
        };
        const ov = el('div', 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4');
        const card = el('div', 'panel p-5 flex flex-col gap-3 w-[52rem] max-w-full max-h-[92vh] overflow-y-auto');
        ov.appendChild(card);
        const close = () => ov.remove();
        ov.onclick = e => { if (e.target === ov) close(); };
        const dl = el('datalist'); dl.id = 'gd-items';
        Object.values(st.core.items).filter(i => !i.recipe && i.cost >= 100).sort((a, b) => a.name.localeCompare(b.name)).forEach(i => { const o = el('option'); o.value = i.name; dl.appendChild(o); });
        const dh = el('datalist'); dh.id = 'gd-heroes';
        st.core.heroes.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach(x => { const o = el('option'); o.value = x.name; dh.appendChild(o); });
        card.append(dl, dh);
        card.appendChild(el('div', 'text-lg font-semibold', t(editId ? 'guide.editor_edit' : 'guide.editor_new', { hero: h.name })));
        if (g && g.source === 'builtin') card.appendChild(el('div', 'text-2xs text-dim', t('guide.editor_copy_note')));
        const field = (label, node) => { const w = el('label', 'flex flex-col gap-1 text-xs text-muted'); w.append(document.createTextNode(label), node); return w; };
        const title = el('input', 'field'); title.maxLength = 120; title.value = draft.title; title.placeholder = `${draft.patch ? draft.patch + ' · ' : ''}${h.name} · pos ${draft.position}`;
        const patch = el('input', 'field'); patch.maxLength = 10; patch.value = draft.patch; patch.placeholder = curPatch;
        const pos = el('select', 'field'); [1, 2, 3, 4, 5].forEach(p => { const o = el('option', '', t('guide.pos_n', { n: p })); o.value = p; pos.appendChild(o); }); pos.value = draft.position;
        const lane = el('select', 'field'); ['Safe', 'Mid', 'Off', 'Jungle', 'Roam'].forEach(l => { const o = el('option', '', l); o.value = l; lane.appendChild(o); }); lane.value = draft.lane;
        const author = el('input', 'field'); author.maxLength = 60; author.value = draft.author;
        const grid = el('div', 'grid grid-cols-4 gap-3');
        grid.append(field(t('guide.f_title'), title), field(t('guide.f_patch'), patch), field(t('guide.f_pos'), pos), field(t('guide.f_lane'), lane));
        card.append(grid, field(t('guide.f_author'), author));

        // --- phần dùng chung: danh sách đồ, thứ tự skill ---
        const textIn = (obj, key, max, ph, area) => {
            const n = el(area ? 'textarea' : 'input', 'field' + (area ? ' h-16 py-2' : '')); n.maxLength = max; n.value = obj[key] || ''; if (ph) n.placeholder = ph;
            n.oninput = () => { obj[key] = n.value; };
            return n;
        };
        function itemsEditor(arr) {
            const wrap = el('div', 'flex flex-col gap-1.5');
            const draw = () => {
                wrap.innerHTML = '';
                arr.forEach((row, i) => {
                    const r = el('div', 'grid gap-2 items-center'); r.style.gridTemplateColumns = '2rem 1fr 5.5rem 1fr 2rem';
                    const inp = el('input', 'field'); inp.setAttribute('list', 'gd-items'); inp.value = row.item ? nameOf(row.item) : ''; inp.placeholder = t('guide.item_ph');
                    inp.onchange = () => { const k = keyOf(inp.value); row.item = k || ''; inp.classList.toggle('border-bad', !!inp.value && !k); };
                    const min = el('input', 'field'); min.type = 'number'; min.min = 0; min.max = 200; min.step = 0.5; min.value = row.min == null ? '' : row.min; min.placeholder = t('guide.min_ph');
                    min.onchange = () => { row.min = min.value === '' ? null : Number(min.value); };
                    const note = textIn(row, 'note', 200, t('guide.note_ph'));
                    const del = el('button', 'btn-icon'); del.innerHTML = window.icon('x'); del.onclick = () => { arr.splice(i, 1); draw(); };
                    r.append(el('span', 'text-3xs text-dim text-right', String(i + 1)), inp, min, note, del);
                    wrap.appendChild(r);
                });
                wrap.appendChild(btn('plus', t('guide.add_item'), () => { if (arr.length < 40) { arr.push({ item: '', min: null, note: '' }); draw(); } }, 'self-start'));
            };
            draw();
            return wrap;
        }
        function skillsEditor(arr) {
            const wrap = el('div', 'flex flex-col gap-2');
            const seq = el('div', 'flex flex-wrap gap-1.5 min-h-8');
            const draw = () => {
                seq.innerHTML = '';
                arr.forEach((id, i) => {
                    const c = el('button', 'chip'); c.textContent = `${i + 1}. ${(abilities.find(a => a.id === id) || { name: id }).name}`;
                    c.title = t('guide.remove_skill'); c.onclick = () => { arr.splice(i, 1); draw(); };
                    seq.appendChild(c);
                });
                if (!arr.length) seq.appendChild(el('span', 'text-2xs text-dim', t('guide.skills_empty')));
            };
            const pick = el('div', 'flex flex-wrap gap-1.5');
            abilities.forEach(a => { const b = el('button', 'btn'); b.appendChild(spellIcon({ name: a.name, icon: `abilities/${a.id}.png` }, st.imgBase, 24)); b.append(document.createTextNode(a.name)); b.onclick = () => { if (arr.length < 18) { arr.push(a.id); draw(); } }; pick.appendChild(b); });
            draw();
            wrap.append(pick, seq);
            return wrap;
        }
        // combo: bấm skill để thêm vào dãy, hoặc gõ tên đồ
        function combosEditor(arr) {
            const wrap = el('div', 'flex flex-col gap-2');
            const draw = () => {
                wrap.innerHTML = '';
                arr.forEach((c, ci) => {
                    const cb = el('div', 'flex flex-col gap-1.5 rounded-md bg-hover/50 p-2');
                    const top = el('div', 'flex gap-2');
                    const del = el('button', 'btn-icon'); del.innerHTML = window.icon('x'); del.onclick = () => { arr.splice(ci, 1); draw(); };
                    top.append(textIn(c, 'name', 80, t('guide.combo_name_ph')), textIn(c, 'note', 300, t('guide.note_ph')), del);
                    const seq = el('div', 'flex flex-wrap gap-1.5 min-h-8');
                    const drawSeq = () => {
                        seq.innerHTML = '';
                        c.steps.forEach((k, i) => { const ch = el('button', 'chip'); ch.textContent = `${i + 1}. ${(abilities.find(a => a.id === k) || {}).name || stepName(k, h.key)}`; ch.title = t('guide.remove_skill'); ch.onclick = () => { c.steps.splice(i, 1); drawSeq(); }; seq.appendChild(ch); });
                        if (!c.steps.length) seq.appendChild(el('span', 'text-2xs text-dim', t('guide.combo_empty')));
                    };
                    const pick = el('div', 'flex flex-wrap gap-1.5 items-center');
                    abilities.forEach(a => { const b = el('button', 'btn'); b.appendChild(spellIcon({ name: a.name, icon: `abilities/${a.id}.png` }, st.imgBase, 22)); b.onclick = () => { if (c.steps.length < 12) { c.steps.push(a.id); drawSeq(); } }; b.title = a.name; pick.appendChild(b); });
                    const it = el('input', 'field w-48'); it.setAttribute('list', 'gd-items'); it.placeholder = t('guide.combo_add_item');
                    it.onchange = () => { const k = keyOf(it.value); if (k && c.steps.length < 12) { c.steps.push(k); drawSeq(); } it.value = ''; };
                    pick.appendChild(it);
                    drawSeq();
                    cb.append(top, pick, seq);
                    wrap.appendChild(cb);
                });
                wrap.appendChild(btn('plus', t('guide.add_combo'), () => { if (arr.length < 8) { arr.push({ name: '', steps: [], note: '' }); draw(); } }, 'self-start'));
            };
            draw();
            return wrap;
        }
        // nhánh "nếu … thì": điều kiện + đồ / skill / ghi chú thay thế
        function optionsEditor(arr) {
            const wrap = el('div', 'flex flex-col gap-2');
            const draw = () => {
                wrap.innerHTML = '';
                arr.forEach((o, oi) => {
                    const ob = el('div', 'flex flex-col gap-2 rounded-md bg-hover/50 p-2');
                    const top = el('div', 'flex gap-2 items-center');
                    top.appendChild(el('span', 'text-xs font-medium', t('guide.cond_if')));
                    const type = el('select', 'field w-56');
                    Object.keys(COND_KEY).forEach(k => { const op = el('option', '', t(COND_KEY[k])); op.value = k; type.appendChild(op); });
                    const valBox = el('div', 'flex-1');
                    const w = o.when || { type: 'enemy_tag', value: tags.includes('stun') ? 'stun' : tags[0] || '' };
                    o.when = w; type.value = w.type;
                    const drawVal = () => {
                        valBox.innerHTML = '';
                        let v;
                        if (w.type === 'enemy_tag' || w.type === 'lane' || w.type === 'lane_result') {
                            v = el('select', 'field w-full');
                            const list = w.type === 'enemy_tag' ? tags.map(x => [x, x]) : w.type === 'lane' ? ['Safe', 'Mid', 'Off'].map(x => [x, x]) : [['win', t('guide.cond_win')], ['lose', t('guide.cond_lose')]];
                            list.forEach(([val, label]) => { const op = el('option', '', label); op.value = val; v.appendChild(op); });
                            if (!list.some(([val]) => val === w.value)) w.value = list[0] ? list[0][0] : '';
                            v.value = w.value; v.onchange = () => { w.value = v.value; };
                        } else if (w.type === 'enemy_hero') {
                            v = el('input', 'field w-full'); v.setAttribute('list', 'gd-heroes'); v.value = (st.byKey[w.value] || { name: '' }).name; v.placeholder = t('guide.cond_value_ph');
                            v.onchange = () => { const hit = st.core.heroes.find(x => x.name.toLowerCase() === v.value.trim().toLowerCase()); w.value = hit ? hit.key : ''; v.classList.toggle('border-bad', !!v.value && !hit); };
                        } else {
                            v = el('input', 'field w-full'); v.maxLength = 200; v.value = w.value || ''; v.placeholder = t('guide.cond_value_ph'); v.oninput = () => { w.value = v.value; };
                        }
                        valBox.appendChild(v);
                    };
                    type.onchange = () => { w.type = type.value; w.value = ''; drawVal(); };
                    drawVal();
                    const del = el('button', 'btn-icon'); del.innerHTML = window.icon('x'); del.onclick = () => { arr.splice(oi, 1); draw(); };
                    top.append(type, valBox, del);
                    o.items = o.items || []; o.skills = o.skills || [];
                    ob.append(top, textIn(o, 'label', 100, t('guide.option_label_ph')), el('div', 'text-2xs text-dim', t('guide.option_then')), itemsEditor(o.items), skillsEditor(o.skills), textIn(o, 'notes', 600, t('guide.note_ph'), true));
                    wrap.appendChild(ob);
                });
                wrap.appendChild(btn('plus', t('guide.add_option'), () => { if (arr.length < 6) { arr.push({ label: '', when: null, items: [], skills: [], notes: '' }); draw(); } }, 'self-start'));
            };
            draw();
            return wrap;
        }

        // --- các khối ---
        const secBox = el('div', 'flex flex-col gap-3');
        const drawSections = () => {
            secBox.innerHTML = '';
            draft.sections.forEach((s, i) => {
                const sc = el('div', 'flex flex-col gap-3 rounded-lg border border-line p-3');
                const bar = el('div', 'flex items-center gap-2');
                const ph = el('select', 'field w-44');
                [['', t('guide.phase_none')], ['early', t('guide.phase_early')], ['mid', t('guide.phase_mid')], ['late', t('guide.phase_late')]].forEach(([v, l]) => { const o = el('option', '', l); o.value = v; ph.appendChild(o); });
                ph.value = s.phase || ''; ph.onchange = () => { s.phase = ph.value || null; };
                const tt = textIn(s, 'title', 80, t('guide.f_sec_title'));
                tt.classList.add('flex-1');
                bar.append(el('span', 'text-sm font-semibold w-6 text-center', String(i + 1)), tt, ph);
                bar.appendChild(btn('arrow-up', '', () => { if (i > 0) { [draft.sections[i - 1], draft.sections[i]] = [draft.sections[i], draft.sections[i - 1]]; drawSections(); } }));
                bar.appendChild(btn('arrow-down', '', () => { if (i < draft.sections.length - 1) { [draft.sections[i + 1], draft.sections[i]] = [draft.sections[i], draft.sections[i + 1]]; drawSections(); } }));
                bar.appendChild(btn('copy', t('guide.dup_section'), () => { if (draft.sections.length < 12) { draft.sections.splice(i + 1, 0, cloneJson(s)); drawSections(); } }));
                bar.appendChild(btn('trash-2', '', () => { if (draft.sections.length > 1) { draft.sections.splice(i, 1); drawSections(); } }, 'hover:text-bad'));
                sc.appendChild(bar);
                sc.append(el('div', 'section-title', t('guide.f_items')), itemsEditor(s.items));
                sc.append(el('div', 'section-title', t('guide.f_skills')), skillsEditor(s.skills), textIn(s, 'skillNote', 400, t('guide.f_skill_note')));
                sc.append(el('div', 'section-title', t('guide.f_combos')), combosEditor(s.combos));
                sc.append(field(t('guide.f_farm'), textIn(s, 'farm', 1200, '', true)), field(t('guide.f_rat'), textIn(s, 'rat', 1200, '', true)), field(t('guide.f_notes_sec'), textIn(s, 'notes', 1200, '', true)));
                sc.append(el('div', 'section-title', t('guide.f_options')), optionsEditor(s.options));
                secBox.appendChild(sc);
            });
        };
        drawSections();
        card.append(secBox, btn('plus', t('guide.add_section'), () => { if (draft.sections.length < 12) { draft.sections.push(emptySection(null, '')); drawSections(); } }, 'self-start'));
        const notes = el('textarea', 'field h-24 py-2'); notes.maxLength = 2000; notes.value = draft.notes;
        card.append(field(t('guide.f_notes'), notes));
        const msg = el('div', 'text-xs');
        const acts = el('div', 'flex justify-end gap-2');
        const cleanItemsArr = arr => arr.filter(i => i.item).map(i => ({ item: i.item, min: i.min, note: i.note || '' }));
        const save = btn('check', t('guide.editor_save'), async b => {
            const unknown = [];
            const scan = arr => arr.forEach(i => { if (!i.item && (i.min != null || i.note)) unknown.push(i); });
            draft.sections.forEach(s => { scan(s.items); s.options.forEach(o => scan(o.items)); });
            if (unknown.length) { msg.className = 'text-xs text-bad'; msg.textContent = t('guide.err_item_unknown'); return; }
            const sections = draft.sections.map(s => ({
                title: s.title, phase: s.phase, items: cleanItemsArr(s.items), skills: s.skills, skillNote: s.skillNote,
                combos: s.combos.filter(c => c.steps.length), farm: s.farm, rat: s.rat, notes: s.notes,
                options: s.options.filter(o => o.when && o.when.value).map(o => ({ label: o.label, when: o.when, items: cleanItemsArr(o.items || []), skills: o.skills || [], notes: o.notes || '' })),
            }));
            b.disabled = true;
            const raw = { heroKey: h.key, title: title.value.trim() || `${patch.value.trim() ? patch.value.trim() + ' · ' : ''}${h.name} · pos ${pos.value}`, patch: patch.value.trim(), position: Number(pos.value), lane: lane.value, author: author.value.trim(), notes: notes.value, sections, match: g && g.match ? g.match : undefined };
            const r = await api.guidesSave(raw, editId);
            if (!r.ok) { b.disabled = false; msg.className = 'text-xs text-bad'; msg.textContent = errText(r.error); return; }
            st.sel[h.key] = r.guide.id;
            close();
            if (opts && opts.onSaved) opts.onSaved(r.guide);
            renderForHero(box, heroId, opts);
        }, 'btn-primary');
        acts.append(btn('x', t('common.close'), close), save);
        card.append(msg, acts);
        document.body.appendChild(ov);
    }

    // Kho guide của anh (màn Lịch sử): xem / xuất / xoá
    async function renderMine(box, force) {
        await ensureCore();
        const list = (await api.guidesMine()) || [];
        // cùng danh sách guide + cùng ngôn ngữ -> giữ nguyên (không vẽ lại mỗi lần mở Lịch sử)
        const sig = JSON.stringify([window.i18nLang, st.core && st.core.patch, list.map(g => [g.id, g.title, g.patch, g.heroKey, metaLine(g)])]);
        if (!force && box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        box.innerHTML = '';
        box.appendChild(el('div', 'section-title', t('guide.mine_title')));
        if (!list.length) { box.appendChild(el('div', 'text-xs text-muted', t('guide.mine_none'))); return; }
        list.forEach(g => {
            const h = st.byKey[g.heroKey] || { name: g.heroKey };
            const r = el('div', 'flex items-center gap-2');
            const txt = el('div', 'min-w-0 flex-1');
            const l1 = el('div', 'flex items-center gap-2');
            l1.appendChild(el('span', 'text-sm font-medium truncate', g.title));
            if (isOutdated(g, st.core && st.core.patch)) l1.appendChild(el('span', 'chip text-warn border-warn/40', t('guide.outdated', { patch: g.patch })));
            txt.append(l1, el('div', 'text-3xs text-dim', h.name + ' · ' + metaLine(g)));
            r.appendChild(txt);
            r.appendChild(btn('external-link', t('guide.export'), async () => {
                const res = await api.guidesExport(g.id);
                if (res) flash(box, res.ok ? t('guide.exported', { file: res.file }) : errText(res.error), !res.ok);
            }));
            r.appendChild(armedDelete(async () => { await api.guidesDelete(g.id); renderMine(box, true); }));
            box.appendChild(r);
        });
    }

    // Thẻ "Guide từ trận này" (hết trận / Lịch sử → Tạo guide): app đã tự bắt đồ theo giai đoạn (guide_capture.rs),
    // anh chỉ cần bấm Lưu. Bỏ món thừa bằng nút ×, viết thêm "Gợi ý cho trận này" nếu muốn. Sửa = mở trình soạn đã điền sẵn.
    const RES_KEY = { win: 'guide.res_win', loss: 'guide.res_loss', unknown: 'guide.res_unknown', unfinished: 'guide.res_unfinished' };
    const fmtDur = s => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
    let cardOpen = null;
    async function openCreate(matchId, how = {}) {
        await ensureCore();
        if (cardOpen) { if (cardOpen.id === matchId) return cardOpen.ov; cardOpen.ov.remove(); cardOpen = null; }
        const d = await api.guideDraft(matchId);
        const h = d && d.ok && st.byKey[d.heroKey];
        if (!h) return null;
        const ov = el('div', 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 gm-ov');
        const card = el('div', 'panel gm-card p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto');
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-label', t('guide.card_title'));
        ov.appendChild(card);
        cardOpen = { id: matchId, ov };
        const close = () => { ov.remove(); if (cardOpen && cardOpen.ov === ov) cardOpen = null; if (how.onClose) how.onClose(); };
        ov.onclick = e => { if (e.target === ov) close(); };
        ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

        // đầu thẻ: hero, kết quả, K/D/A, thời lượng
        const m = d.match || {};
        const head = el('div', 'flex items-center gap-3');
        head.appendChild(imgOrText(window.DotaShared.imgSrc('hero', h.img || h.key, st.imgBase), h.name, 'gm-hero object-cover rounded-md border border-line shrink-0'));
        const ht = el('div', 'min-w-0 flex-1');
        ht.appendChild(el('div', 'text-lg font-semibold leading-tight', t('guide.card_title')));
        const sub = el('div', 'flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted mt-1 tabular-nums');
        sub.appendChild(el('span', 'text-fg font-medium', h.name));
        if (m.result && RES_KEY[m.result]) sub.appendChild(el('span', 'gm-res gm-res-' + m.result, t(RES_KEY[m.result])));
        if (m.kda) sub.appendChild(el('span', '', 'K/D/A ' + m.kda));
        if (m.duration) sub.appendChild(el('span', '', fmtDur(m.duration)));
        ht.appendChild(sub);
        head.appendChild(ht);
        const x = el('button', 'btn-icon shrink-0'); x.innerHTML = window.icon('x'); x.title = t('common.close'); x.onclick = close;
        head.appendChild(x);
        card.appendChild(head);

        const sections = (d.sections || []).map(s => JSON.parse(JSON.stringify(s)));
        const hasItems = sections.some(s => (s.items || []).length);
        if (!hasItems) {
            card.appendChild(el('div', 'text-sm text-muted', t('guide.card_empty')));
            const a0 = el('div', 'flex justify-end'); a0.appendChild(btn('x', t('common.close'), close)); card.appendChild(a0);
            document.body.appendChild(ov);
            return ov;
        }
        card.appendChild(el('div', 'text-xs text-muted', t('guide.card_sub')));

        // vị trí + tên
        const mk = (label, node) => { const w = el('label', 'flex flex-col gap-1 text-xs text-muted'); w.append(document.createTextNode(label), node); return w; };
        const posSel = el('select', 'field');
        [1, 2, 3, 4, 5].forEach(p => { const o = el('option', '', t('guide.pos_n', { n: p })); o.value = p; posSel.appendChild(o); });
        // vị trí: vai trò anh chọn ở màn đầu → vai trò chính của hero (Carry đứng đầu = 1, Support = 4) → 3
        posSel.value = (ROLE_POS[d.role || ''] || [])[0] || (h.roles[0] === 'Carry' ? 1 : h.roles.includes('Support') && !h.roles.includes('Carry') ? 4 : 3);
        const laneOf = p => ({ 1: 'Safe', 2: 'Mid', 3: 'Off', 4: 'Off', 5: 'Safe' })[p];
        const title = el('input', 'field'); title.maxLength = 120;
        const defTitle = () => `${d.patch ? d.patch + ' · ' : ''}${h.name} · pos ${posSel.value}`;
        title.placeholder = defTitle(); posSel.onchange = () => { title.placeholder = defTitle(); };
        const row = el('div', 'gm-row');
        row.append(mk(t('guide.f_pos'), posSel), mk(t('guide.f_title'), title));
        card.appendChild(row);

        // các khối theo giai đoạn: bấm × để bỏ món thừa
        const secBox = el('div', 'flex flex-col gap-2');
        const draw = () => {
            secBox.innerHTML = '';
            sections.forEach(s => {
                if (!s.items.length && !s.skills.length && !s.notes && !s.skillNote) return;
                const sb = el('div', 'gm-sec rounded-lg border border-line p-3 flex flex-col gap-2');
                sb.appendChild(el('div', 'text-sm font-semibold', s.title));
                if (s.items.length) {
                    const r = el('div', 'flex flex-wrap gap-2');
                    s.items.forEach((it, i) => {
                        const info = st.itemByKey[it.item] || { name: it.item };
                        const cell = el('div', 'gm-item relative flex flex-col items-center gap-0.5 w-14');
                        const chip = el('div', 'item-chip');
                        chip.appendChild(imgOrText(itemImg(info), info.name));
                        chip.dataset.tip = info.name + (it.note ? ' — ' + it.note : '');
                        const del = el('button', 'gm-del'); del.innerHTML = window.icon('x'); del.title = t('guide.card_remove_item');
                        del.setAttribute('aria-label', t('guide.card_remove_item') + ': ' + info.name);
                        del.onclick = () => { s.items.splice(i, 1); draw(); };
                        cell.append(chip, del, el('span', 'text-3xs tabular-nums text-muted', it.note && /^x\d+$/.test(it.note) ? it.note : fmtMin(it.min)));
                        r.appendChild(cell);
                    });
                    sb.appendChild(r);
                }
                if (s.skills.length) sb.appendChild(labelled(t('guide.card_skills'), s.skills.slice(0, 12).map(k => prettySkill(k, h.key).replace(/\b\w/g, c => c.toUpperCase())).join(' → ') + (s.skills.length > 12 ? ' …' : '')));
                if (s.skillNote) sb.appendChild(el('div', 'text-xs text-muted', s.skillNote));
                if (s.notes) sb.appendChild(labelled(t('guide.card_notes'), s.notes));
                secBox.appendChild(sb);
            });
        };
        draw();
        card.appendChild(secBox);

        const notes = el('textarea', 'field h-20 py-2'); notes.maxLength = 2000; notes.placeholder = t('guide.card_hint_ph');
        card.appendChild(mk(t('guide.card_hint'), notes));

        const msg = el('div', 'text-xs');
        const acts = el('div', 'flex items-center justify-end gap-2 flex-wrap');
        const payload = () => ({
            position: +posSel.value, lane: laneOf(posSel.value), title: title.value.trim() || defTitle(), notes: notes.value,
            patch: d.patch || '', sections: sections.filter(s => s.items.length || s.skills.length || s.notes || s.skillNote),
        });
        const skip = btn('arrow-right', t('guide.card_skip'), async () => { await api.guideCardState(matchId, 'skipped'); close(); });
        const edit = btn('pencil', t('guide.card_edit'), () => {
            const p = payload();
            const g = { source: 'myGame', title: title.value.trim(), patch: p.patch, position: p.position, lane: p.lane, notes: p.notes, sections: p.sections, match: d.match };
            close();
            openEditor(el('div'), h.id, { onSaved: () => api.guideCardState(matchId, 'done') }, g);
        });
        const save = btn('check', t('guide.card_save'), async b => {
            b.disabled = true;
            const r = await api.guideSaveMatch(matchId, payload());
            if (!r || !r.ok) { b.disabled = false; msg.className = 'text-xs text-bad'; msg.textContent = errText(r && r.error); return; }
            st.sel[h.key] = r.guide.id;
            msg.className = 'text-xs text-good'; msg.textContent = t('guide.card_saved', { hero: h.name });
            acts.innerHTML = '';
            acts.append(btn('external-link', t('guide.export'), async () => {
                const res = await api.guidesExport(r.guide.id);
                if (res) { msg.className = 'text-xs ' + (res.ok ? 'text-good' : 'text-bad'); msg.textContent = res.ok ? t('guide.exported', { file: res.file }) : errText(res.error); }
            }), btn('check', t('common.close'), close, 'btn-primary'));
        }, 'btn-primary');
        acts.append(skip, edit, save);
        const foot = el('div', 'gm-foot');                     // nút Lưu luôn thấy (không phải cuộn xuống)
        foot.append(msg, acts);
        card.append(foot);
        document.body.appendChild(ov);
        setTimeout(() => save.focus({ preventScroll: true }), 0);
        return ov;
    }

    // Kế hoạch đồ chống đội địch (bộ tính coach) theo VỊ TRÍ của anh; đánh dấu món đã có trong guide đang dùng; nút hỏi Coach AI
    async function renderEnemyPlan(box, { heroId, enemyKeys, pos }) {
        const tok = (box._planTok = (box._planTok || 0) + 1);
        await ensureCore();
        if (box._planTok !== tok) return;
        box.innerHTML = '';
        const h = st.core.heroes.find(x => x.id === heroId);
        if (!h || !enemyKeys.length) { box.classList.add('hidden'); box.classList.remove('flex'); return; }
        const r = await api.coachEnemyPlan(enemyKeys, pos);
        if (box._planTok !== tok) return;
        if (!box.isConnected || !r.ok || !r.plan.length) { box.classList.add('hidden'); box.classList.remove('flex'); return; }
        box.classList.remove('hidden'); box.classList.add('flex');
        const data = (await api.guidesForHero(heroId)) || { guides: [], active: null, patch: '', tags: [] };
        if (box._planTok !== tok) return;
        box.innerHTML = '';
        const act = data.guides.find(g => g.id === data.active);
        const inGuide = new Set(act ? act.items.map(x => x.item) : []);
        const head = el('div', 'flex items-center gap-2');
        head.append(el('span', 'section-title', t('guide.vs_title')), el('span', 'text-2xs text-dim', t('guide.vs_pos', { pos })));
        box.appendChild(head);
        box.appendChild(el('p', 'text-2xs text-dim', act ? t('guide.vs_note_guide', { title: act.title }) : t('guide.vs_note')));
        r.plan.forEach(p => {
            const row = el('div', 'flex flex-col gap-1.5 rounded-lg border border-line p-3');
            const top = el('div', 'flex items-center gap-2');
            top.append(el('span', 'text-sm font-semibold', p.name), el('span', 'text-2xs text-dim', t('guide.vs_deadline', { min: p.deadline })));
            const ask = btn('message-square', t('guide.vs_ask'), async b => {
                b.disabled = true;
                const a = await api.coachAdvise('plan', { hero: p.hero, pos });
                b.disabled = false;
                out.textContent = a.ok ? (a.text || a.facts) : t('ai.err_unknown');
                out.className = 'text-xs whitespace-pre-wrap rounded-lg bg-card border border-line p-2 ' + (a.ok && a.text ? '' : 'text-muted');
                out.classList.remove('hidden');
                if (a.ok && !a.text) out.textContent = t('guide.vs_no_model') + '\n\n' + a.facts;
            }, 'ml-auto');
            top.appendChild(ask);
            row.appendChild(top);
            if (p.vulns.length) row.appendChild(el('div', 'text-2xs text-muted', t('guide.vs_weak') + ': ' + p.vulns.map(v => t('guide.vuln.' + v.tag, null, v.tag)).join(', ')));
            const items = el('div', 'flex flex-wrap gap-2');
            p.items.forEach(x => {
                const it = st.itemByKey[x.key] || { name: x.name };
                const cell = el('div', 'flex flex-col items-center gap-0.5 w-16');
                const chip = el('div', 'item-chip' + (inGuide.has(x.key) ? ' border-accent' : ''));
                chip.appendChild(imgOrText(itemImg(it), x.name));
                chip.dataset.tip = `${x.name} (${x.cost})` + (inGuide.has(x.key) ? ' — ' + t('guide.vs_in_guide') : '');
                cell.append(chip, el('span', 'text-3xs tabular-nums ' + (x.onTime ? 'text-good' : 'text-bad'), `${x.eta.toFixed(0)}′ ${x.onTime ? '✓' : '✗'}`));
                items.appendChild(cell);
            });
            row.appendChild(items);
            const out = el('div', 'hidden');
            row.appendChild(out);
            box.appendChild(row);
        });
    }

    window.DotaGuides = { renderForHero, renderMine, openCreate, renderEnemyPlan };
})();
