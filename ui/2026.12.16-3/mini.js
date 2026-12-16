// HUD nhỏ luôn nổi — chỉ để bấm chọn: 2 hero địch cùng lane, nút Trợ giúp, nâng skill / combo (tên + phím).
// Mọi chữ giải thích gửi sang HUD ghi chú giữa phía dưới màn hình (api.setNotes).
(() => {
    const __setT = (n, v) => { if (!n) return; const t = v == null ? '' : String(v); if (n.textContent === t) return; const f = n.firstChild; if (f && f.nodeType === 3 && !f.nextSibling) f.nodeValue = t; else n.textContent = t; }; // chữ đổi: sửa nút chữ tại chỗ (không thêm/xoá node)
    const api = window.dota;
    const $ = id => document.getElementById(id);
    const { el, fmtClock, fileUrl, imgOrText, laneFromPos, LANE_LABEL, laneKind, keyChips, spellIcon, comboAccordion } = window.DotaShared;
    const NEXT_EVENTS = [['Bounty', 180, 180], ['Power', 360, 120], ['Wisdom', 420, 420], ['Lotus', 180, 180]];

    const st = { byId: {}, imgBase: '', session: null, gsi: null, know: { heroes: {}, laneHelp: {}, combos: null }, knowSig: '', skillSig: '', helpOpen: false, helpPick: null, sigs: {}, aghs: null, comboOpen: {} };
    // Chỉ vẽ lại khi dữ liệu của khối đó đổi (GSI gửi ~2 lần/giây; vẽ lại liên tục làm bấm hụt nút)
    const changed = (name, sig) => { if (st.sigs[name] === sig) return false; st.sigs[name] = sig; return true; };

    const heroImg = h => (h && h.img ? fileUrl(`${st.imgBase}/heroes/${h.img}`) : '');
    const enemies = () => (st.session ? st.session.enemies.filter(id => st.byId[id]) : []);
    const myHero = () => st.byId[((st.gsi || {}).hero || {}).id] || (st.session && st.byId[st.session.myHero]);
    const myLaneKind = () => {
        const s = st.gsi || {};
        const hero = s.hero || {};
        return laneKind(laneFromPos(hero.xpos, hero.ypos), (s.player || {}).team_name);
    };

    async function ensureKnowledge() {
        const me = myHero();
        const keys = enemies().map(id => st.byId[id].key);
        const sig = keys.join(',') + '|' + (me ? me.key : '');
        if (sig === st.knowSig) return;
        st.knowSig = sig;
        st.know = await api.knowledge({ heroKeys: keys, comboHero: me ? me.key : null });
        st.aghs = me ? await api.aghs(me.id) : null;
        render();
    }

    // ---------- dòng trạng thái ----------
    function renderHeader() {
        const map = (st.gsi || {}).map || {};
        const clock = map.clock_time;
        __setT($('m-clock'), clock !== undefined ? fmtClock(clock) : '--:--');
        if ($('d-clock')) __setT($('d-clock'), clock !== undefined ? fmtClock(clock) : '--:--');
        if (clock === undefined) { __setT($('m-next'), ''); return; }
        // mốc gần nhất sắp tới
        let best = null;
        for (const [label, first, every] of NEXT_EVENTS) {
            const next = clock < first ? first : first + Math.ceil((clock - first + 0.001) / every) * every;
            if (!best || next - clock < best.left) best = { label, left: next - clock };
        }
        __setT($('m-next'), `${best.label} ${fmtClock(best.left)} · ${map.daytime ? t('time.day') : t('time.night')}`);
    }

    // ---------- lane ----------
    function renderLane() {
        const kind = myLaneKind();
        const lane = laneFromPos(((st.gsi || {}).hero || {}).xpos, ((st.gsi || {}).hero || {}).ypos);
        if (!changed('lane', JSON.stringify([enemies(), st.session && st.session.laneEnemies, lane, st.knowSig, st.helpOpen, st.imgBase]))) return;
        __setT($('m-lane'), lane ? LANE_LABEL[lane] : '');
        const box = $('m-enemies');
        box.innerHTML = '';
        const ids = enemies();
        const chosen = st.session ? st.session.laneEnemies : [];
        if (!ids.length) box.appendChild(el('div', 'text-2xs text-muted', t('mini.no_enemies')));
        ids.forEach(id => {
            const h = st.byId[id];
            const on = chosen.includes(id);
            const b = el('button', 'mini-hero' + (on ? ' on' : ''));
            b.title = on ? t('mini.unpick_enemy', { name: h.name }) : t('mini.pick_enemy', { name: h.name });
            b.appendChild(imgOrText(heroImg(h), h.name));
            b.onclick = () => {
                const set = new Set(chosen);
                if (set.has(id)) set.delete(id);
                else { if (set.size >= 2) set.delete([...set][0]); set.add(id); }
                api.updateSession({ laneEnemies: [...set] });
            };
            box.appendChild(b);
        });
        __setT($('m-lane-hint'), !ids.length ? '' : chosen.length ? t('mini.lane_hint_shown') : t('mini.lane_hint_pick'));
        if (!docked()) sendLaneNotes(chosen);
        else if (dock.active === 'lane') dockLane(); // đang bật nút Lane: cập nhật theo địch mới chọn
        const help = (st.know.laneHelp || {});
        $('m-help-inline').classList.toggle('hidden', st.helpOpen || !help.byLane);
        if (kind === 'mid') $('m-lane').textContent += ' · solo';
    }

    // ---------- trợ giúp khi bị đè lane ----------
    function renderHelp() {
        $('m-help').classList.toggle('hidden', !st.helpOpen);
        if (!st.helpOpen) return;
        if (!changed('help', JSON.stringify([myLaneKind(), st.knowSig]))) return;
        const help = st.know.laneHelp || {};
        const kind = myLaneKind() || 'safe';
        const list = $('m-help-list');
        list.innerHTML = '';
        [...((help.byLane || {})[kind] || []), ...(help.common || [])].forEach(opt => {
            const row = el('div', 'flex items-center gap-1');
            const pick = el('button', 'btn flex-1 h-7 justify-start text-2xs' + (st.helpPick === opt.id ? ' border-accent bg-accent/15' : ''), opt.title);
            pick.title = t('mini.help_show');
            pick.onclick = () => { st.helpPick = opt.id; st.sigs.help = null; sendHelpNote(opt); render(); };
            row.appendChild(pick);
            if (opt.call) {
                const copy = el('button', 'btn-icon w-7 h-7 text-sm');
                copy.innerHTML = window.icon('copy');
                copy.title = t('mini.copy_call', { call: opt.call });
                copy.onclick = async () => { await api.copy(opt.call); copy.classList.add('text-ok'); };
                row.appendChild(copy);
            }
            list.appendChild(row);
        });
    }

    // ---------- gửi chữ sang HUD ghi chú ----------
    function sendLaneNotes(chosen) {
        if (docked() && dock.active !== 'lane') return; // dạng nút nhỏ: chỉ hiện khi anh bấm nút Lane
        if (!chosen.length) { api.setNotes('lane', null); return; }
        const items = chosen.map(id => st.byId[id]).filter(Boolean).map(h => {
            const k = st.know.heroes[h.key];
            if (!k) return { head: h.name, lines: [t('mini.no_tips')] };
            return { head: h.name, lines: k.laneTips.slice(0, 1), warn: k.dangerSkills.slice(0, 1).map(d => t('mini.dodge', { tip: d.tip })) };
        });
        api.setNotes('lane', { title: t('mini.lane_with', { names: chosen.map(id => (st.byId[id] || {}).name).join(' + ') }), items });
    }
    function sendHelpNote(opt) {
        api.setNotes('help', {
            title: t('mini.losing_lane', { title: opt.title }),
            items: [{ lines: [opt.text] }],
            footer: opt.call ? t('mini.call_footer', { call: opt.call }) : '',
        });
    }
    function sendComboNote(group, list, combos, ctx) {
        if (!group) { api.setNotes('combo', null); return; }
        const items = list.map(c => ({
            head: c.name + (c.requires ? " (Aghanim's)" : ''),
            steps: c.steps.map(sp => {
                const info = combos.spells[sp] || { name: sp, keys: '' };
                return { name: ctx.scepter && info.scepterName ? info.scepterName : info.name, keys: info.keys || '', icon: info.icon || null, item: !!info.item };
            }),
            lines: [c.tip, ...(ctx.shard && c.shardTip ? [c.shardTip] : [])],
            warn: Object.entries(c.needs || {}).filter(([k, v]) => (ctx.orbs[k] || 0) < v).map(([k, v]) => t('combo.needs_orbs', { list: t('combo.orb_level', { orb: k, level: v }) })),
        }));
        api.setNotes('combo', { title: 'Combo · ' + group.label, items, imgBase: st.imgBase });
    }

    const toggleHelp = open => {
        st.helpOpen = open;
        st.sigs.help = null;
        if (!open) { st.helpPick = null; api.setNotes('help', null); }
        render();
    };
    $('m-help-btn').onclick = () => toggleHelp(!st.helpOpen);
    $('m-help-inline').onclick = () => toggleHelp(true);
    $('m-help-close').onclick = () => toggleHelp(false);
    // Thu gọn hub mini: ẩn mọi thứ dưới dòng trạng thái, cửa sổ co theo (fit() lo chiều cao); nhớ lựa chọn qua các lần mở app
    const setCollapsed = on => {
        $('mini').classList.toggle('collapsed', on);
        const b = $('m-collapse'); b.textContent = on ? '▸' : '▾'; b.setAttribute('aria-expanded', String(!on));
        try { localStorage.setItem('miniCollapsed', on ? '1' : '0'); } catch { /* không lưu được thì thôi */ }
        st.sigs.height = null;
        requestAnimationFrame(fit);
    };
    $('m-collapse').onclick = () => setCollapsed(!$('mini').classList.contains('collapsed'));
    try { if (localStorage.getItem('miniCollapsed') === '1') setCollapsed(true); } catch { /* bỏ qua */ }
    let layoutEditing = false;
    const showLayoutState = on => {
        layoutEditing = !!on;
        const b = $('m-layout');
        b.removeAttribute('data-icon-done');
        b.innerHTML = window.icon(layoutEditing ? 'check' : 'move');
        b.dataset.tip = layoutEditing ? t('layout.done') : t('mini.layout_tip');
        b.classList.toggle('text-accent', layoutEditing);
    };
    $('m-layout').onclick = async () => showLayoutState(await api.editLayout(!layoutEditing));
    api.onLayoutState(showLayoutState); // bật / tắt từ bảng lớn cũng đồng bộ nút này

    // ---------- thông báo được định tuyến tới hub mini (cấu hình ở bảng lớn → Cấu hình HUD) ----------
    // Cửa sổ hub co theo hàng [thông báo | popover | cột icon]; tooltip đang hiện thì nới sang trái cho đủ chỗ (giữ mép phải)
    function fit() {
        const row = $('d-row');
        if (!row) return;
        // Tooltip KHÔNG còn nằm trong cửa sổ này (cửa sổ riêng "hubtip") → rê chuột không đổi kích thước hub
        // 1920 (14/12): ở Windows 150% cột IRP (luyện + combo) dài xuống vùng shop / courier của Dota ở đáy phải.
        // Không cho cột xuống quá 80% chiều cao màn hình (đáy dành cho HUD Dota): co cả cột (tối thiểu 70%) — chỉ đổi style, không dựng lại.
        row.style.zoom = '';
        const w = row.offsetWidth, h = row.offsetHeight;
        const top = (window.screenY || 0) - (screen.availTop || 0);
        const avail = Math.floor((screen.availHeight || 0) * 0.8 - top);
        const z = avail > 120 && h > avail ? Math.max(0.7, avail / h) : 1;
        if (z < 1) row.style.zoom = String(Math.round(z * 1000) / 1000);
        const W = Math.ceil(w * z), H = Math.ceil(h * z);
        if (changed('height', `${W}x${H}`)) requestAnimationFrame(() => api.fitMini(H + 2, W + 2));
    }
    const hubToastBox = $('m-notify-toast');
    const hubNoteBox = $('m-notify-note');
    // Cùng luật với bảng chữ (panel.js): mỗi lần 1 dòng; ưu tiên cao chen lên, thấp hơn chờ lượt (quá hạn thì bỏ)
    let hubToast = null; // { t, timer }
    let hubQueue = [];   // [{ t, expiresAt }]
    function hubNext() {
        if (hubToast) clearTimeout(hubToast.timer);
        hubToast = null; hubToastBox.innerHTML = '';
        const now = Date.now();
        hubQueue = hubQueue.filter(q => q.expiresAt > now).sort((a, b) => (b.t.priority || 1) - (a.t.priority || 1));
        if (hubQueue.length) hubShow(hubQueue.shift().t); else fit();
    }
    api.onHudToast(t => {
        hubQueue = hubQueue.filter(q => q.t.id !== t.id);
        if (t.dismiss) { if (hubToast && hubToast.t.id === t.id) hubNext(); return; }
        if (hubToast && hubToast.t.id !== t.id && (hubToast.t.priority || 1) > (t.priority || 1)) {
            hubQueue.push({ t, expiresAt: Date.now() + (t.ttl || 8000) });
            return;
        }
        hubShow(t);
    });
    const hubSig = t => JSON.stringify([t.kind, t.text, t.sub, t.lines && t.lines[0]]);
    function hubShow(t) {
        // cùng id + cùng chữ gửi lại → chỉ gia hạn, không dựng lại
        if (hubToast && hubToast.t.id === t.id && hubSig(hubToast.t) === hubSig(t) && hubToastBox.firstChild) {
            clearTimeout(hubToast.timer);
            hubToast = { t, timer: setTimeout(hubNext, t.ttl || 8000) };
            return;
        }
        if (hubToast) clearTimeout(hubToast.timer);
        hubToastBox.innerHTML = '';
        const node = el('div', 'hub-toast' + (t.kind === 'danger' ? ' danger' : ''));
        node.appendChild(el('div', '', t.text));
        if (t.sub || (t.lines && t.lines[0])) node.appendChild(el('div', 'font-normal opacity-80 text-3xs', t.sub || t.lines[0]));
        hubToastBox.appendChild(node);
        hubToast = { t, timer: setTimeout(hubNext, t.ttl || 8000) };
        fit();
    }
    let hubNoteSig = '';
    if (api.onHudClear) api.onHudClear(() => {
        hubQueue = [];
        if (hubToast) clearTimeout(hubToast.timer);
        hubToast = null; hubToastBox.innerHTML = '';
        hubNoteSig = ''; hubNoteBox.innerHTML = '';
        fit();
    });
    api.onHudNote(sec => {
        const sg = JSON.stringify(sec || null);
        if (sg === hubNoteSig) return; // cùng ghi chú gửi lại → không dựng lại
        hubNoteSig = sg;
        hubNoteBox.innerHTML = '';
        if (sec) {
            const card = el('div', 'hub-note');
            card.appendChild(el('div', 'note-title', sec.title));
            const cols = el('div', 'note-cols');
            (sec.items || []).forEach(it => {
                const col = el('div', 'min-w-0');
                if (it.head) col.appendChild(el('div', 'note-head', it.head));
                if (it.steps && it.steps.length) col.appendChild(window.DotaShared.noteSteps(it.steps, sec.imgBase, 30));
                (it.lines || []).forEach(line => col.appendChild(el('div', 'note-line', line)));
                (it.warn || []).forEach(line => col.appendChild(el('div', 'note-line note-warn', line)));
                cols.appendChild(col);
            });
            card.appendChild(cols);
            hubNoteBox.appendChild(card);
        }
        fit();
    });
    // ghi chú bị ẩn / hiện lại từ nơi khác (khối góc, bấm icon khi đang ẩn) → đồng bộ icon
    const notesIcon = h => { const b = $('m-notes'); if (!b || b.dataset.h === String(!!h)) return; b.dataset.h = String(!!h); b.removeAttribute('data-icon-done'); b.innerHTML = window.icon(h ? 'eye-off' : 'eye'); };
    if (api.onNotesHidden) api.onNotesHidden(notesIcon);
    $('m-notes').onclick = async () => notesIcon(await api.toggleNotes());

    // ---------- combo: mọi hero (Invoker có tổ hợp quả cầu); bấm vào combo = ghi vào lịch sử trận ----------
    function renderCombo() {
        const s = st.gsi || {};
        const hero = s.hero || {};
        const combos = st.know.combos;
        $('m-combo-sec').classList.toggle('hidden', !combos);
        if (!combos) return;
        const orbs = {};
        Object.values(s.abilities || {}).forEach(a => { const m = /^invoker_(quas|wex|exort)$/.exec(a.name || ''); if (m) orbs[m[1]] = a.level; });
        const invoked = combos.hero === 'invoker' ? Object.values(s.abilities || {}).map(a => a.name).filter(n => combos.spells[n]) : [];
        const ctx = {
            orbs, invoked, scepter: !!hero.aghanims_scepter, shard: !!hero.aghanims_shard, aghs: st.aghs, compact: true, noTips: true,
            clock: ((s.map || {}).clock_time) || 0, imgBase: st.imgBase,
        };
        ctx.onOpen = (group, list) => sendComboNote(group, list, combos, ctx);
        ctx.onPick = c => {
            api.historyCombo({ id: c.id, name: c.name, group: c.group, steps: c.steps });
            sendComboNote((combos.groups || []).find(g => g.id === c.group) || { label: c.name }, [c], combos, ctx);
        };
        const late = ctx.clock >= (combos.lateFromSeconds || 900);
        if (!changed('combo', JSON.stringify([st.knowSig, st.comboRev, orbs, invoked, ctx.scepter, ctx.shard, late, st.comboOpen, !!st.aghs, st.imgBase]))) return;
        __setT($('m-combo-src'), combos.source === 'auto' && !combos.combos.some(c => c.custom) ? t('combo.auto') : '');
        comboAccordion($('m-combo'), combos, ctx, st.comboOpen);
    }
    $('m-combo-edit').onclick = () => { const me = myHero(); api.openScreen('combo', me ? me.id : null); };
    api.onCombosChanged(() => { st.knowSig = ''; st.comboRev = (st.comboRev || 0) + 1; ensureKnowledge(); });

    // ---------- nâng skill (mọi hero) ----------
    async function renderSkill() {
        const s = st.gsi || {};
        const hero = s.hero || {};
        const box = $('m-skill');
        __setT($('m-skill-title'), t('mini.nang_skill'));
        // chưa có GSI: sửa chữ tại chỗ (không thay node mỗi lần dựng)
        if (!hero.id || !s.abilities) { st.skillSig = ''; if (box.firstElementChild) box.innerHTML = ''; __setT(box, t('mini.waiting_dota')); return; }
        const sig = `${hero.id}|${hero.level}|` + Object.values(s.abilities).map(a => `${a.name}:${a.level}`).join(',');
        if (sig === st.skillSig) return;
        st.skillSig = sig;
        const r = await api.nextSkill({ heroId: hero.id, abilities: s.abilities, level: hero.level });
        box.innerHTML = '';
        if (!r || !r.next) { box.appendChild(el('div', 'text-dim', t('mini.skills_done'))); return; }
        const row = el('div', 'flex items-center gap-2');
        const info = st.know.combos && st.know.combos.spells[r.next.name];
        if (info && info.icon) row.appendChild(spellIcon({ ...info, keys: r.next.key || info.keys }, st.imgBase, 30));
        else row.appendChild(el('kbd', 'inline-flex items-center justify-center w-7 h-7 rounded-md bg-accent text-white font-semibold', r.next.key || '?'));
        const txt = el('div', 'min-w-0');
        txt.append(el('div', 'font-semibold text-sm truncate', r.next.dname), el('div', 'text-3xs text-dim', r.pointsLikely ? t('mini.skill_points_left') : t('mini.next_skill')));
        row.appendChild(txt);
        box.appendChild(row);
    }


    // ---------- hub phải: CHỈ cột icon gameplay theo hero (hub-icons.js) ----------
    // Nút hệ thống (ẩn / hiện ghi chú, sắp xếp bảng, cài đặt hub) đã tách sang khối nhỏ góc trên-phải (hubbar.html).
    // Bấm icon → gợi ý hiện ở bảng chữ (trên / dưới / trái); mỗi lúc chỉ 1 loại. KHÔNG dùng chuột phải (chặn menu mặc định).
    document.addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea,[contenteditable]')) e.preventDefault(); }, true);
    // Icon tự đổi theo giai đoạn trận (hợp lúc lên trước, chưa hợp thì mờ); đổi thứ tự CHỈ khi sang giai đoạn mới.
    const HI = window.DotaHubIcons;
    const dock = { active: null, step: 0 };
    const hub = {
        settings: {}, cfg: HI.cfgOf({}), tips: {}, order: [], dim: new Set(), phase: null, built: '',
        pop: null, tipFor: null, tipTimer: null, neutral: null, neutralKey: '', neutralSeen: 0, timers: [], refresh: 0,
    };
    function docked() { return true; } // "hub đầy đủ" đã bỏ — hub luôn là cột icon
    const NOTE_OF = { lane: 'lane', losing: 'help', combo: 'combo', ai: 'ai' };
    const noteCat = act => NOTE_OF[act] || 'hub';
    const clock = () => (((st.gsi || {}).map || {}).clock_time);
    const isDemo = () => {
        const m = (st.gsi || {}).map || {};
        return !!(((st.gsi || {}).hero || {}).id) && (!m.matchid || String(m.matchid) === '0');
    };
    function dockOff() {
        if (dock.active) api.setNotes(noteCat(dock.active), null);
        dock.active = null; dock.step = 0;
        if (chat.timer) { clearTimeout(chat.timer); chat.timer = null; }
        chatOpen(false);
        popClose();
    }
    function helpOptions() {
        const help = st.know.laneHelp || {};
        return [...((help.byLane || {})[myLaneKind() || 'safe'] || []), ...(help.common || [])];
    }
    function comboCtx() {
        const s = st.gsi || {};
        const hero = s.hero || {};
        return { scepter: !!hero.aghanims_scepter, shard: !!hero.aghanims_shard, clock: ((s.map || {}).clock_time) || 0,
            orbs: Object.fromEntries(Object.values(s.abilities || {}).map(a => /^invoker_(quas|wex|exort)$/.exec(a.name || '')).filter(Boolean).map(m => [m[1], 0])) };
    }
    // Các nhóm combo có ít nhất 1 combo dùng được; nhóm hợp thời điểm (đầu / cuối trận) lên trước
    function comboGroups() {
        const combos = st.know.combos;
        if (!combos) return [];
        const ctx = comboCtx();
        Object.values((st.gsi || {}).abilities || {}).forEach(a => { const m = /^invoker_(quas|wex|exort)$/.exec(a.name || ''); if (m) ctx.orbs[m[1]] = a.level; });
        const list = (combos.groups || []).map(g => ({
            g, ctx,
            list: combos.combos.filter(c => c.group === g.id && (!c.requires || ctx[c.requires])).sort((a, b) => (b.requires ? 1 : 0) - (a.requires ? 1 : 0)),
        })).filter(x => x.list.length);
        const pref = ctx.clock >= (combos.lateFromSeconds || 900) ? combos.openLateGroup : combos.openEarlyGroup;
        const i = list.findIndex(x => x.g.id === pref);
        return i > 0 ? [...list.slice(i), ...list.slice(0, i)] : list;
    }
    function dockLane() {
        const chosen = st.session ? st.session.laneEnemies.filter(id => st.byId[id]) : [];
        // chưa chọn địch cùng lane thì gợi ý cho cả đội địch (chuột phải icon lane để chọn đúng 2 hero)
        const ids = chosen.length ? chosen : enemies();
        if (!ids.length) { api.setNotes('lane', { title: t('mini.no_enemies'), items: [] }); return; }
        sendLaneNotes(ids);
    }

    // ---------- tip theo giai đoạn + theo đội hình địch (data/knowledge/hub-tips.json) ----------
    const phaseTips = cat => ((((hub.tips.phase || {})[HI.phaseOf(clock())] || {})[cat]) || []).slice(0, 3);
    function enemyTips(cat) {
        const out = [];
        enemies().forEach(id => {
            const h = st.byId[id];
            ((hub.tips.enemy || {})[h.key] || []).forEach(x => { if (!cat || x.icon === cat) out.push({ hero: h.name, text: x.text, icon: x.icon }); });
        });
        return out;
    }
    const hubNote = (title, items) => api.setNotes('hub', { title, items: items.filter(it => (it.lines && it.lines.length) || (it.warn && it.warn.length)) });

    // ---------- mốc rune (bounty / power / wisdom / lotus) ----------
    function runeRows(c) {
        return NEXT_EVENTS.map(([label, first, every]) => {
            const next = c < first ? first : first + Math.ceil((c - first + 0.001) / every) * every;
            return { label, next, every, left: next - c };
        }).sort((a, b) => a.left - b.left);
    }
    function runeAlert() { // bounty / power trong 20 giây tới
        const c = clock();
        if (c === undefined) return null;
        return runeRows(c).find(r => (r.label === 'Bounty' || r.label === 'Power') && r.left > 0 && r.left <= 20) || null;
    }
    function sendRune() {
        const c = clock();
        if (c === undefined) { hubNote(t('hub.rune_title'), [{ lines: [t('mini.waiting_dota')] }]); return; }
        hubNote(t('hub.rune_title'), [
            { lines: runeRows(c).map(r => t('hub.rune_row', { name: r.label, at: fmtClock(r.next), left: fmtClock(r.left) })) },
            { head: t('hub.tips_head'), lines: phaseTips('rune') },
        ]);
    }

    // ---------- ngọc / item rừng (neutral:plan) ----------
    async function loadNeutral() {
        const me = myHero();
        const key = me ? String(me.id) : '';
        if (key === hub.neutralKey) return;
        hub.neutralKey = key;
        hub.neutral = null;
        if (!me || !api.neutralPlan) return;
        try { const p = await api.neutralPlan(me.id); hub.neutral = p && Array.isArray(p.tiers) ? p.tiers : null; } catch { hub.neutral = null; }
    }
    const neutralTimes = () => (hub.neutral && hub.neutral.length ? hub.neutral.map(x => x.startAt || 0) : [300, 900, 1500, 2100, 3600]);
    function neutralDot() {
        const c = clock();
        if (c === undefined) return false;
        return neutralTimes().some(s => s <= c && s > hub.neutralSeen);
    }
    async function sendNeutral() {
        await loadNeutral();
        const c = clock() || 0;
        hub.neutralSeen = Math.max(0, ...neutralTimes().filter(s => s <= c));
        const rows = (hub.neutral || []).map(x => {
            const open = (x.startAt || 0) <= c;
            const pick = x.pick && x.pick.name ? ' · ' + t('hub.neutral_pick', { name: x.pick.name }) : '';
            return (open ? '✓ ' : '') + t('hub.neutral_row', { tier: x.tier, at: fmtClock(x.startAt || 0) }) + pick;
        });
        hubNote(t('hub.neutral_title'), [{ lines: rows.length ? rows : [t('hub.neutral_none')] }, { head: t('hub.tips_head'), lines: phaseTips('neutral') }]);
    }

    // ---------- món tiếp theo (build:next) ----------
    async function sendItem() {
        const s = st.gsi || {};
        const me = myHero();
        const lines = [];
        if (me) {
            const inv = Object.entries(s.items || {}).filter(([slot, it]) => /^(slot|stash)\d+$/.test(slot) && it && it.name && it.name !== 'empty').map(([, it]) => it.name.replace(/^item_/, ''));
            try {
                const next = await api.nextItem({ heroId: me.id, inventory: inv, gold: (s.player || {}).gold || 0, clock: (s.map || {}).clock_time });
                if (next && next.item) {
                    lines.push(t('hub.item_next', { name: next.item.name, cost: next.item.cost }));
                    if (next.missing) lines.push(t('live.gold_missing', { n: next.missing, cost: next.item.cost }));
                    if (next.neutralNote) lines.push(next.neutralNote);
                }
            } catch { /* không có gợi ý thì thôi */ }
        }
        if (!lines.length) lines.push(t('hub.item_none'));
        const foe = enemyTips('item');
        hubNote(t('hub.item_title'), [{ lines }, { head: t('hub.vs_enemy'), lines: foe.map(x => `${x.hero}: ${x.text}`).slice(0, 3) }, { head: t('hub.tips_head'), lines: phaseTips('item') }]);
    }

    // ---------- cảnh báo / giao tranh / farm-đẩy ----------
    function sendWarn() {
        const foe = enemyTips('warn').map(x => `${x.hero}: ${x.text}`);
        const danger = [];
        enemies().forEach(id => { const h = st.byId[id]; const k = st.know.heroes[h.key]; if (k && k.dangerSkills && k.dangerSkills[0]) danger.push(`${h.name}: ${k.dangerSkills[0].tip}`); });
        hubNote(t('hub.warn_title'), [{ warn: foe.slice(0, 4) }, { lines: danger.slice(0, 3) }, { head: t('hub.tips_head'), lines: phaseTips('warn') }]);
    }
    function sendFight() {
        hubNote(t('hub.fight_title'), [{ warn: enemyTips('fight').map(x => `${x.hero}: ${x.text}`).slice(0, 4) }, { head: t('hub.tips_head'), lines: phaseTips('fight') }]);
    }
    function sendFarm() {
        hubNote(t('hub.farm_title'), [{ lines: phaseTips('farm') }, { warn: enemyTips('farm').map(x => `${x.hero}: ${x.text}`).slice(0, 3) }]);
    }

    // ---------- Luyện hero: ở Hero Demo app tự nhận hero → 1 click mở bài luyện ----------
    function sendTrain() {
        const me = myHero();
        if (!me) { hubNote(t('hub.train_title'), [{ lines: [t('dock.no_hero')] }]); return; }
        // bảng lớn mở tab Luyện hero của đúng hero; bước đang tập tự hiện ở bảng chữ (training.rs, mục "drill")
        // KHÔNG đưa cửa sổ lớn lên / cướp focus của Dota: chỉ mở sẵn tab (focus: false); bài luyện hiện ở bảng chữ
        if (api.hubOpenMain) api.hubOpenMain('training', me.id, { focus: false });
        hubNote(t('hub.train_title'), [{ lines: [isDemo() ? t('hub.train_demo', { name: me.name }) : t('hub.train_not_demo', { name: me.name })] }]);
    }

    // ---------- hẹn giờ bấm tay (người chơi tự quan sát): Roshan / Aegis, buyback địch, glyph ----------
    // Chế độ "tự nhớ": app ẩn đồng hồ, người chơi bấm khi NGHĨ là đã hồi → app chấm đúng / sai (± giây) và lưu theo trận.
    // MỞ: knowledge/rules/manual-timers.json → { timers: { roshan: {min,max}, … }, memoryOkSecs } (đổi theo patch không cần build)
    const TIMER_DEF = { roshan: { min: 480, max: 660 }, aegis: { min: 300, max: 300 }, buyback: { min: 480, max: 480 }, glyph: { min: 300, max: 300 } };
    let MEM_OK = 15; // lệch ≤ 15 giây = đúng
    function applyTimerRules(r) {
        if (!r || typeof r !== 'object') return;
        if (r.timers && typeof r.timers === 'object') {
            Object.keys(TIMER_DEF).forEach(k => {
                const d = r.timers[k];
                if (!d) return;
                const min = Number(d.min), max = Number(d.max);
                if (Number.isFinite(min) && min > 0 && Number.isFinite(max) && max >= min) TIMER_DEF[k] = { min, max };
            });
        }
        const ok = Number(r.memoryOkSecs);
        if (Number.isFinite(ok) && ok > 0) MEM_OK = ok;
    }
    const loadTimerRules = () => (api.rulesGet ? api.rulesGet('manual-timers').then(applyTimerRules).catch(() => {}) : null);
    loadTimerRules();
    if (api.onDataUpdated) api.onDataUpdated(() => loadTimerRules());
    const tNow = tm => (tm.base === 'clock' && clock() !== undefined ? clock() : Date.now() / 1000);
    function timerStart(kind) {
        const base = clock() !== undefined ? 'clock' : 'wall';
        const start = base === 'clock' ? clock() : Date.now() / 1000;
        const add = k => {
            hub.timers = hub.timers.filter(x => x.kind !== k);
            hub.timers.push({ kind: k, start, base, ...TIMER_DEF[k], warned: false, done: false, memory: hub.cfg.memory });
        };
        add(kind);
        if (kind === 'roshan') add('aegis');
        updateIcons(); popRender();
    }
    function timerCancel(kind) { hub.timers = hub.timers.filter(x => x.kind !== kind && !(kind === 'roshan' && x.kind === 'aegis')); updateIcons(); popRender(); }
    function timerReset() {
        hub.timers = [];
        api.setNotes('hub', { title: t('hub.timers_title'), items: [{ lines: [t('hub.timers_reset')] }] });
        updateIcons(); popRender();
    }
    const tName = k => t('hub.timer.' + k);
    function memRecord(tm, err, ok) {
        const map = (st.gsi || {}).map || {};
        if (api.hubMemoryAdd) api.hubMemoryAdd({ matchId: map.matchid || '', kind: tm.kind, err, ok }).catch(() => {});
    }
    function timerGuess(kind) {
        const tm = hub.timers.find(x => x.kind === kind);
        if (!tm) return;
        const el = tNow(tm) - tm.start;
        const err = el < tm.min ? el - tm.min : el > tm.max ? el - tm.max : 0;
        const ok = Math.abs(err) <= MEM_OK;
        memRecord(tm, Math.round(err), ok);
        hub.timers = hub.timers.filter(x => x !== tm);
        const how = err === 0 ? t('hub.mem_exact') : err < 0 ? t('hub.mem_early', { s: Math.round(-err) }) : t('hub.mem_late', { s: Math.round(err) });
        api.setNotes('hub', { title: t('hub.mem_title'), items: [{ head: tName(kind), lines: ok ? [(ok ? '✓ ' : '') + how] : [], warn: ok ? [] : ['✗ ' + how] }] });
        dock.active = 'timers';
        updateIcons(); popRender();
    }
    function tickTimers() {
        hub.timers.slice().forEach(tm => {
            const el = tNow(tm) - tm.start;
            if (tm.memory) {
                // quên bấm: quá 60 giây sau mốc muộn nhất thì tính sai
                if (el >= tm.max + 60) { memRecord(tm, Math.round(el - tm.max), false); hub.timers = hub.timers.filter(x => x !== tm); }
                return;
            }
            if (!tm.warned && el >= tm.min - 30 && el < tm.min) {
                tm.warned = true;
                if (api.hubToast) api.hubToast({ id: 'hub-timer-' + tm.kind, cat: 'tips', kind: 'info', priority: 2, ttl: 8000, text: t('hub.timer_soon', { name: tName(tm.kind), s: Math.round(tm.min - el) }) });
            }
            if (!tm.done && el >= tm.min) {
                tm.done = true;
                if (api.hubToast) api.hubToast({ id: 'hub-timer-' + tm.kind, cat: 'tips', kind: 'info', priority: 2, ttl: 9000,
                    text: t(tm.max > tm.min ? 'hub.timer_window' : 'hub.timer_ready', { name: tName(tm.kind), to: fmtClock(tm.start + tm.max) }) });
            }
            if (el >= tm.max + 30) hub.timers = hub.timers.filter(x => x !== tm);
        });
    }
    function timerProgress() { // vòng đếm ngược quanh icon hẹn giờ: mốc gần nhất (ẩn ở chế độ tự nhớ)
        let best = null;
        hub.timers.forEach(tm => {
            if (tm.memory) return;
            const el = tNow(tm) - tm.start;
            const p = Math.min(1, Math.max(0, el / tm.min));
            const left = tm.min - el;
            if (!best || left < best.left) best = { p, left, kind: tm.kind };
        });
        return best;
    }

    // ---------- popover bên trái cột icon: chọn địch cùng lane / bảng hẹn giờ ----------
    function popOpen(kind) {
        chatOpen(false);
        hub.pop = kind;
        const box = $('d-pop');
        box.hidden = false; box.style.display = '';
        popRender();
        document.body.classList.add('pop-open');
    }
    function popClose() {
        if (!hub.pop) return;
        hub.pop = null;
        const box = $('d-pop');
        box.hidden = true; box.style.display = 'none'; box.innerHTML = '';
        document.body.classList.remove('pop-open');
        st.sigs.height = null; requestAnimationFrame(fit);
    }
    let popSig = '';
    function popRender() {
        const box = $('d-pop');
        if (!hub.pop) return;
        if (hub.pop === 'lane') {
            const ids = enemies();
            const chosen = st.session ? st.session.laneEnemies : [];
            const sig = JSON.stringify(['lane', ids, chosen, st.imgBase]);
            if (sig === popSig) return;
            popSig = sig;
            box.innerHTML = '';
            box.appendChild(el('div', 'dock-pop-title', t('hub.lane_pick')));
            const grid = el('div', 'hub-lane-grid');
            if (!ids.length) grid.appendChild(el('div', 'dock-pop-hint', t('mini.no_enemies')));
            ids.forEach(id => {
                const h = st.byId[id];
                const on = chosen.includes(id);
                const b = el('button', 'mini-hero' + (on ? ' on' : ''));
                b.setAttribute('aria-label', h.name);
                b.appendChild(imgOrText(heroImg(h), h.name));
                b.onclick = () => {
                    const set = new Set(chosen);
                    if (set.has(id)) set.delete(id);
                    else { if (set.size >= 2) set.delete([...set][0]); set.add(id); }
                    api.updateSession({ laneEnemies: [...set] });
                };
                grid.appendChild(b);
            });
            box.appendChild(grid);
            box.appendChild(el('div', 'dock-pop-hint', t('hub.lane_pick_hint')));
        } else if (hub.pop === 'skills') {
            // chọn skill hiện ở bảng trái (mỗi hero lưu riêng — settings.skillList, lần sau vào trận tự dùng)
            const me = myHero();
            if (!me) { if (popSig !== 'skills-none') { popSig = 'skills-none'; box.innerHTML = ''; box.appendChild(el('div', 'dock-pop-hint', t('mini.waiting_dota'))); } return; }
            if (!hub.skCat || hub.skCat.heroId !== me.id) {
                if (hub.skLoading === me.id) return;
                hub.skLoading = me.id;
                api.skillsCatalog({ heroId: me.id }).then(c => { hub.skCat = c; hub.skLoading = null; popRender(); }).catch(() => { hub.skLoading = null; });
                return;
            }
            const cat = hub.skCat;
            const sig = JSON.stringify(['skills', cat.heroId, (cat.items || []).map(x => x.id), st.imgBase]);
            const sync = () => box.querySelectorAll('[data-sk]').forEach(r => {
                const on = !!(cat.items.find(x => x.id === r.dataset.sk) || {}).selected;
                if (r.classList.contains('on') !== on) r.classList.toggle('on', on);
                const c = r.querySelector('input'); if (c && c.checked !== on) c.checked = on;
            });
            if (sig === popSig) { sync(); return; }
            popSig = sig;
            box.innerHTML = '';
            box.appendChild(el('div', 'dock-pop-title', t('hub.skills_title', { name: me.name })));
            const list = el('div', 'hub-sk-list');
            (cat.items || []).forEach(it => {
                const row = el('label', 'hub-sk-row');
                row.dataset.sk = it.id;
                const cb = el('input');
                cb.type = 'checkbox';
                row.appendChild(cb);
                row.appendChild(spellIcon({ name: it.name, icon: it.icon, keys: '' }, st.imgBase, 22));
                row.appendChild(el('span', 'hub-sk-name', it.name));
                if (it.keys) row.appendChild(keyChips(it.keys, false, true));
                if (it.scepter) row.appendChild(el('span', 'hub-sk-tag', 'Aghanim'));
                if (it.shard) row.appendChild(el('span', 'hub-sk-tag', 'Shard'));
                cb.onchange = () => {
                    it.selected = cb.checked;
                    sync();
                    api.skillsSelect({ heroKey: cat.heroKey, ids: cat.items.filter(x => x.selected).map(x => x.id) }).catch(() => {});
                };
                list.appendChild(row);
            });
            if (!(cat.items || []).length) list.appendChild(el('div', 'dock-pop-hint', t('hub.skills_none')));
            box.appendChild(list);
            box.appendChild(el('div', 'dock-pop-hint', t('hub.skills_hint')));
            sync();
        } else if (hub.pop === 'timers') {
            const rows = ['roshan', 'aegis', 'buyback', 'glyph'].map(k => {
                const tm = hub.timers.find(x => x.kind === k);
                const left = tm ? Math.round(tm.min - (tNow(tm) - tm.start)) : null;
                const leftMax = tm ? Math.round(tm.max - (tNow(tm) - tm.start)) : null;
                return [k, tm ? (tm.memory ? 'm' : Math.max(left, 0)) : null, tm && !tm.memory ? Math.max(leftMax, 0) : null];
            });
            // chữ ký CẤU TRÚC (loại nào đang đếm, chế độ tự nhớ) — số giây cập nhật tại chỗ, không dựng lại bảng mỗi giây
            const txtOf = ([k, left, leftMax]) => {
                const tm = hub.timers.find(x => x.kind === k);
                if (!tm) return '';
                return tm.memory ? '?'
                    : k === 'roshan' && leftMax !== null && leftMax !== left
                        ? (left > 0 ? fmtClock(left) + '–' + fmtClock(leftMax) : leftMax > 0 ? t('hub.rosh_maybe', { t: fmtClock(leftMax) }) : t('hub.timer_up'))
                        : left > 0 ? fmtClock(left) : t('hub.timer_up');
            };
            const sig = JSON.stringify(['timers', rows.map(r => [r[0], r[1] === null ? null : (r[1] === 'm' ? 'm' : 'on')]), hub.cfg.memory]);
            if (sig === popSig) {
                rows.forEach(r => { const n = box.querySelector(`[data-tm-left="${r[0]}"]`); if (n) __setT(n, txtOf(r)); });
                return;
            }
            popSig = sig;
            box.innerHTML = '';
            const head = el('div', 'flex items-center gap-2');
            head.appendChild(el('div', 'dock-pop-title', t('hub.timers_title')));
            if (hub.cfg.memory) head.appendChild(el('span', 'hub-mem-tag', t('hub.mem_mode')));
            box.appendChild(head);
            rows.forEach(([k, left, leftMax]) => {
                if (k === 'aegis' && left === null) return; // Aegis đi cùng Roshan
                const row = el('div', 'hub-timer-row');
                row.appendChild(el('span', 'hub-timer-name', tName(k)));
                const tm = hub.timers.find(x => x.kind === k);
                if (!tm) {
                    // chưa bấm: ghi sẵn khoảng hồi để người chơi biết (Roshan 8–11 phút)
                    row.appendChild(el('span', 'hub-timer-left hub-timer-def', k === 'roshan' ? t('hub.rosh_window') : ''));
                    const b = el('button', 'chip', t(k === 'roshan' ? 'hub.timer_start_rosh' : 'hub.timer_start'));
                    b.onclick = () => timerStart(k);
                    row.appendChild(b);
                } else {
                    // Roshan: khoảng hồi sớm nhất–muộn nhất; qua mốc sớm thì "có thể đã hồi · chắc chắn sau x"
                    const left1 = el('span', 'hub-timer-left', txtOf([k, left, leftMax]));
                    left1.dataset.tmLeft = k;
                    row.appendChild(left1);
                    if (tm.memory) { const g = el('button', 'chip on', t('hub.mem_guess')); g.onclick = () => timerGuess(k); row.appendChild(g); }
                    const x = el('button', 'chip', '✕');
                    x.setAttribute('aria-label', t('hub.timer_cancel'));
                    x.onclick = () => timerCancel(k);
                    row.appendChild(x);
                }
                box.appendChild(row);
            });
            box.appendChild(el('div', 'dock-pop-hint', t(hub.cfg.memory ? 'hub.mem_hint' : 'hub.timers_hint')));
        }
        st.sigs.height = null;
        requestAnimationFrame(fit);
    }

    // ---------- bấm icon ----------
    const SENDERS = { rune: sendRune, neutral: sendNeutral, item: sendItem, warn: sendWarn, fight: sendFight, farm: sendFarm, train: sendTrain };
    function press(act) {
        if (act === 'prompt') {
            // bấm lại khi đang mở = đóng; mở = tắt loại gợi ý khác (1 loại một lúc) rồi hiện ô hỏi
            if (dock.active === 'ai' && chatIsOpen()) { dockOff(); updateIcons(); return; }
            dockOff(); dock.active = 'ai'; chatOpen(true); updateIcons(); return;
        }
        if (act === 'skills') {
            if (dock.active === 'skills' && hub.pop === 'skills') { dockOff(); updateIcons(); return; }
            dockOff(); dock.active = 'skills'; popOpen('skills'); updateIcons(); return;
        }
        if (act === 'timers') {
            if (dock.active === 'timers' && hub.pop === 'timers') { dockOff(); updateIcons(); return; }
            dockOff(); dock.active = 'timers'; popOpen('timers'); updateIcons(); return;
        }
        const same = dock.active === act;
        if (!same) { dockOff(); dock.active = act; dock.step = 0; } else dock.step++;
        if (act === 'lane') {
            // bấm trái: gợi ý lane; chưa chọn đủ 2 địch cùng lane thì mở luôn ô chọn (bỏ chuột phải — hay bấm nhầm làm khựng game)
            if (same) { dockOff(); popClose(); }
            else {
                dockLane();
                const chosen = st.session && Array.isArray(st.session.laneEnemies) ? st.session.laneEnemies : [];
                if (chosen.length < 2 && enemies().length) popOpen('lane');
            }
        } else if (act === 'losing') {
            const opts = helpOptions();
            if (dock.step >= opts.length) dockOff();
            else sendHelpNote(opts[dock.step]);
        } else if (act === 'combo') {
            const groups = comboGroups();
            if (dock.step >= groups.length) dockOff();
            else { const x = groups[dock.step]; sendComboNote(x.g, x.list, st.know.combos, { ...x.ctx, orbs: x.ctx.orbs }); }
        } else if (SENDERS[act]) {
            if (same) dockOff(); else SENDERS[act]();
        }
        updateIcons();
    }
    // (không còn gắn chuột phải — giữ hàm cho phím tắt / gọi nội bộ) Thao tác phụ: lane → chọn nhanh 2 địch cùng lane; hẹn giờ → huỷ / đặt lại; trợ giúp / combo → về mục đầu
    function pressAlt(act) {
        hideTip();
        if (act === 'lane') {
            if (hub.pop === 'lane') { popClose(); return; }
            dockOff(); dock.active = 'lane'; dockLane(); popOpen('lane'); updateIcons();
        } else if (act === 'timers') timerReset();
        else if ((act === 'losing' || act === 'combo') && dock.active === act) { dock.step = -1; press(act); }
    }

    // ---------- vẽ cột icon ----------
    function iconHint(id) {
        const extra = [];
        if (id === 'rune') { const r = runeAlert(); if (r) extra.push(t('hub.rune_soon', { name: r.label, s: Math.round(r.left) })); }
        if (id === 'neutral' && neutralDot()) extra.push(t('hub.neutral_open'));
        if (id === 'timers') { const p = timerProgress(); if (p) extra.push(t('hub.timer_left', { name: tName(p.kind), left: fmtClock(Math.max(0, p.left)) })); }
        if (id === 'train' && isDemo()) extra.push(t('hub.train_ready'));
        enemyTips(id).slice(0, 2).forEach(x => extra.push(x.text));
        return extra;
    }
    function buildIcons() {
        const me = myHero();
        const preset = HI.presetFor(hub.settings, me && me.key);
        const phase = HI.phaseOf(clock());
        const presetSig = preset.join(',');
        // thứ tự chỉ đổi khi sang giai đoạn mới hoặc đổi preset / hero
        if (hub.built === presetSig + '|' + phase) return;
        const animate = !!hub.built && !(window.dotaPerf && window.dotaPerf.lite());
        hub.built = presetSig + '|' + phase;
        hub.phase = phase;
        const { order, dim } = HI.arrange(preset, phase);
        hub.order = order; hub.dim = dim;
        const box = $('d-icons');
        const before = {};
        box.querySelectorAll('[data-act]').forEach(b => { before[b.dataset.act] = b.getBoundingClientRect().top; });
        const old = Object.fromEntries([...box.querySelectorAll('[data-act]')].map(b => [b.dataset.act, b]));
        box.innerHTML = '';
        order.forEach(id => {
            let b = old[id];
            if (!b) {
                b = el('button', 'dock-btn');
                b.dataset.act = id;
                b.setAttribute('aria-label', t('hub.i.' + id));
                b.innerHTML = window.icon(HI.BY_ID[id].icon);
                b.onclick = () => { hideTip(); press(id); };
                b.onmouseenter = () => tipSoon(b);
                b.onmouseleave = hideSoon;
            }
            box.appendChild(b);
        });
        if (animate) {
            box.querySelectorAll('[data-act]').forEach(b => {
                const was = before[b.dataset.act];
                const dy = was === undefined ? 0 : was - b.getBoundingClientRect().top;
                if (dy) b.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' });
            });
        }
        st.sigs.height = null;
    }
    // dấu trên icon (badge số / chấm): giữ phần tử, chỉ thêm/xoá khi dấu thật sự xuất hiện / mất
    function syncMarks(b, marks) {
        const cur = [...b.querySelectorAll(':scope > .badge, :scope > .hdot')];
        marks.forEach(([cls, text], i) => {
            let n = cur[i];
            if (!n) { n = el('span', cls, text); b.appendChild(n); return; }
            if (n.className !== cls) n.className = cls;
            __setT(n, text);
        });
        cur.slice(marks.length).forEach(n => n.remove());
    }
    function updateIcons() {
        buildIcons();
        const nHelp = helpOptions().length;
        const nCombo = comboGroups().length;
        const total = { losing: nHelp, combo: nCombo };
        const rune = runeAlert();
        const tp = timerProgress();
        const c = clock();
        const runeNext = c === undefined ? null : runeRows(c).find(r => r.label === 'Bounty' || r.label === 'Power');
        let alerting = false;
        document.querySelectorAll('#d-icons [data-act]').forEach(b => {
            const id = b.dataset.act;
            const on = id === 'prompt' ? dock.active === 'ai' : dock.active === id;
            b.classList.toggle('on', on);
            b.classList.toggle('dim', hub.dim.has(id) && !on);
            const marks = [];   // KHÔNG VẼ LẠI: gom dấu cần hiện rồi đồng bộ (giữ phần tử cũ, chỉ đổi chữ)
            if (id === 'lane') b.disabled = !enemies().length;
            if (id in total) {
                b.disabled = !total[id];
                if (dock.active === id && total[id] > 1) marks.push(['badge', `${dock.step + 1}/${total[id]}`]);
            }
            // tự báo: rune sáng nhẹ ~20 giây trước bounty / power; vòng đếm ngược
            const glow = id === 'rune' && !!rune;
            b.classList.toggle('glow', glow);
            if (glow) alerting = true;
            let p = null;
            // vòng chỉ hiện khi ĐANG ĐẾM (phút cuối trước mốc), không hiện thường trực
            if (id === 'rune' && runeNext && runeNext.left <= 60) p = 1 - runeNext.left / 60;
            if (id === 'timers' && tp) p = tp.p;
            b.classList.toggle('ring', p !== null);
            if (p !== null) b.style.setProperty('--p', String(Math.max(0, Math.min(1, p))));
            // chấm: tier ngọc vừa mở / có lưu ý theo đội hình địch
            if (id === 'neutral' && neutralDot()) { marks.push(['hdot', '']); alerting = true; }
            else if (enemyTips(id).length) marks.push(['hdot warn', '']);
            if (id === 'train') b.classList.toggle('lit', isDemo());
            if (id === 'timers' && hub.timers.length) marks.push(['badge', String(hub.timers.length)]);
            syncMarks(b, marks);
        });
        document.body.classList.toggle('alerting', alerting);
        // dữ liệu đổi mà loại đang bật hết mục thì tắt cho khỏi treo ghi chú cũ
        if (dock.active && dock.active in total && dock.step >= total[dock.active]) dockOff();
        // ghi chú dạng "đồng hồ" đang mở: làm mới mỗi 5 giây
        if (dock.active === 'rune' && Date.now() - hub.refresh > 5000) { hub.refresh = Date.now(); sendRune(); }
        if (hub.pop === 'timers') popRender();
        // làm mới nội dung tooltip đang mở CHỈ khi chuột còn đúng trên nút đó (15/12: tooltip treo cả tiếng)
        if (hub.tipFor) { if (hub.tipFor.isConnected && hub.tipFor.matches(':hover')) showTip(hub.tipFor, false); else hideTip(); }
        fit();
    }
    // tên cũ — các khối trên (lane, chat…) vẫn gọi renderDock
    function renderDock() { updateIcons(); }

    // ---------- tooltip của icon: ~110px, bật RA NGOÀI sang TRÁI, mũi tên chỉ đúng nút; hiện sau 250ms ----------
    // Lướt từ icon này sang icon kế: tooltip đang hiện thì ĐỔI NỘI DUNG NGAY (không ẩn rồi hiện lại)
    let hideTimer = null;
    function tipSoon(b) {
        clearTimeout(hub.tipTimer);
        clearTimeout(hideTimer);
        if (tipShown) { showTip(b, true); return; }
        hub.tipTimer = setTimeout(() => { if (b.matches(':hover')) showTip(b, true); }, 250);
    }
    function hideSoon() {
        clearTimeout(hub.tipTimer);
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hideTip, 140);
    }
    // Tooltip là CỬA SỔ RIÊNG (hubtip.rs / hubtip.html): kích thước cố định, click xuyên qua, không lấy focus.
    // Cửa sổ hub KHÔNG BAO GIỜ đổi kích thước / vị trí khi rê chuột (trước đây nới sang trái → hub giật).
    let tipShown = false, tipSig = '';
    // hover = true: gọi từ rê chuột thật (Rust tính tuổi tối đa từ đây); false: làm mới nội dung
    function showTip(b, hover) {
        if (!b.isConnected || hub.pop || chatIsOpen()) { hideTip(); return; }
        hub.tipFor = b;
        if (b.dataset.tt) {
            const dockEl = $('m-dock');
            const r = b.getBoundingClientRect();
            const p = { src: 'mini', side: 'left', x: Math.round(Math.min(r.left, dockEl.getBoundingClientRect().left || r.left)), y: Math.round(r.top + r.height / 2),
                sx: Math.round(window.screenX + Math.min(r.left, dockEl.getBoundingClientRect().left || r.left)), sy: Math.round(window.screenY + r.top + r.height / 2),
                title: (b._tip && b._tip.title) || '', lines: ((b._tip && b._tip.lines) || []).slice(0, 4), keys: [], fs: Number(hub.cfg.fonts.tip) || 11,
                imgs: ((b._tip && b._tip.imgs) || []).slice(0, 6),
                light: document.body.classList.contains('light-theme') };
            const sig = JSON.stringify(p);
            if (tipShown && sig === tipSig) return;
            tipSig = sig; tipShown = true;
            if (api.hubtipShow) api.hubtipShow(Object.assign({ hover: !!hover }, p));
            return;
        }
        const id = b.dataset.act;
        const i = hub.order.indexOf(id);
        const key = HI.keyLabel(hub.cfg, i);
        // tối đa 2 ý ngắn (mỗi ý ≤ 3 dòng); chi tiết đầy đủ ở bảng chữ khi bấm
        const lines = [...new Set(iconHint(id))].slice(0, 2);
        const keys = [];
        if (hub.dim.has(id)) keys.push(t('hub.dim_hint'));
        if (key) keys.push(key);
        const dockEl = $('m-dock');
        const r = b.getBoundingClientRect();
        const p = {
            src: 'mini', side: 'left', x: Math.round(Math.min(r.left, dockEl.getBoundingClientRect().left || r.left)), y: Math.round(r.top + r.height / 2),
                sx: Math.round(window.screenX + Math.min(r.left, dockEl.getBoundingClientRect().left || r.left)), sy: Math.round(window.screenY + r.top + r.height / 2),
            title: t('hub.i.' + id), lines, keys, fs: Number(hub.cfg.fonts.tip) || 11,
            light: document.body.classList.contains('light-theme'),
        };
        const sig = JSON.stringify(p);
        if (tipShown && sig === tipSig) return;   // cập nhật mỗi giây (updateIcons): không gửi lại khi không đổi
        tipSig = sig; tipShown = true;
        if (api.hubtipShow) api.hubtipShow(Object.assign({ hover: !!hover }, p));
    }
    function hideTip() {
        clearTimeout(hub.tipTimer);
        clearTimeout(hideTimer);
        hub.tipFor = null;
        if (tipShown) { tipShown = false; tipSig = ''; if (api.hubtipHide) api.hubtipHide(); }
    }
    // tooltip đang hiện: báo Rust "vẫn đang rê" mỗi 2s (Rust tự ẩn nếu quá tipSafetySecs không nghe gì — hubtip.rs)
    // chỉ báo 'còn rê' khi chuột THẬT SỰ đang trên nút (15/12: trang không nhận mouseleave mà vẫn gửi keep mãi → tooltip treo)
    setInterval(() => { if (!tipShown) return; if (hub.tipFor && hub.tipFor.isConnected && hub.tipFor.matches(':hover')) { if (api.hubtipKeep) api.hubtipKeep('mini'); } else hideTip(); }, 1000);
    // Rust đã tắt tooltip (chuột rời hub / hết trận / quá hạn) → quên trạng thái, không tự bật lại khi nội dung đổi
    if (api.onHubtipHidden) api.onHubtipHidden(() => { clearTimeout(hub.tipTimer); clearTimeout(hideTimer); hub.tipFor = null; tipShown = false; tipSig = ''; });
    // chuột rời cửa sổ / cửa sổ mất focus / bị ẩn trước khi nhận mouseleave → ẩn tooltip ngay
    document.documentElement.addEventListener('mouseleave', () => hideTip());
    document.addEventListener('pointerleave', () => hideTip());
    document.addEventListener('mouseout', e => { if (!e.relatedTarget) hideTip(); });
    window.addEventListener('blur', () => hideTip());
    document.addEventListener('visibilitychange', () => { if (document.hidden) hideTip(); });

    // ---------- cài đặt hub: preset icon, phím tắt, tự mờ, chế độ tự nhớ, cỡ chữ tooltip ----------
    function applyCfg() {
        hub.cfg = HI.cfgOf(hub.settings);
        document.body.classList.toggle('hub-fade', hub.cfg.fade < 0.99);
        document.body.style.setProperty('--hub-fade', String(hub.cfg.fade));
        document.body.style.setProperty('--hub-tip-fs', (Number(hub.cfg.fonts.tip) || 11) + 'px');
        hub.built = '';
    }
    // Phím tắt toàn cục (Rust đăng ký khi đang ở HUD): Ctrl+1…0 = icon 1–10 của cột; Ctrl+Shift+N = Luyện hero
    if (api.onHubKey) api.onHubKey(a => {
        if (!a) return;
        if (a.action === 'irp:prev' || a.action === 'irp:next') { if (irpOn()) api.irpSet({ step: a.action === 'irp:prev' ? -1 : 1 }); return; }
        if (a.action === 'irp:rec') { if (irpOn()) api.irpSet({ record: 'toggle' }); return; }
        if (irpOn() && a.slot !== undefined) { const c = irpComboAt(a.slot); if (c) api.irpSet({ combo: c.id }); return; }
        if (a.action === 'train') { press('train'); return; }
        const id = hub.order[a.slot];
        if (id) press(id);
    });
    if (api.onHubCfg) api.onHubCfg(s => { if (s) { hub.settings = s; applyCfg(); updateIcons(); } });
    setInterval(() => { tickTimers(); updateIcons(); }, 1000);

    // ---------- Sắp xếp vị trí: giữ chuột ở bất kỳ đâu trên hub để kéo (Rust lưu theo tỉ lệ màn hình, giữ mép phải) ----------
    let hubEdit = false, hubDrag = false;
    api.onLayoutEdit(info => {
        hubEdit = !!(info && info.on);
        document.body.classList.toggle('layout-edit', hubEdit);
        __setT($('hub-edit-tag'), hubEdit ? (info.label || t('hublayout.mini')) : '');
        const dk = $('m-dock'); if (dk) { if (hubEdit) dk.title = info.label || t('hublayout.mini'); else dk.removeAttribute('title'); }
        if (hubEdit) { hideTip(); popClose(); chatOpen(false); }
        st.sigs.height = null; requestAnimationFrame(fit);
    });
    document.addEventListener('mousedown', e => {
        if (!hubEdit || e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        hubDrag = true;
        api.panelDragStart('mini');
    }, true);
    document.addEventListener('click', e => { if (hubEdit) { e.preventDefault(); e.stopPropagation(); } }, true);
    const hubDragEnd = () => { if (hubDrag) { hubDrag = false; api.panelDragEnd(); } };
    window.addEventListener('mouseup', hubDragEnd);
    window.addEventListener('blur', hubDragEnd);
    // chuột rời cửa sổ hub / hub bị ẩn → tắt tooltip (cửa sổ riêng)
    document.documentElement.addEventListener('mouseleave', () => hideTip());
    document.addEventListener('visibilitychange', () => { if (document.hidden) hideTip(); });
    const applyEditBg = s => document.body.style.setProperty('--edit-bg', String(Math.min(0.6, Number((s || {}).hubEditBg) || 0)));
    if (api.onHubCfg) api.onHubCfg(applyEditBg);
    api.getSettings().then(applyEditBg).catch(() => {});

    // ---------- chat AI chiến thuật (nút chat ở cột nút) ----------
    // Câu trả lời hiện ở BẢNG CHỮ (mục 'ai', mặc định bảng dưới) chứ không ở hub; tự ẩn sau 45 giây
    // hoặc khi bấm nút khác của cột nút. Ngữ cảnh chỉ gồm thứ người chơi thấy được.
    const chat = { busy: false, timer: null, seq: 0, items: null };
    const chatIsOpen = () => !$('d-chat').hidden;
    function chatOpen(on) {
        const box = $('d-chat');
        if (!box) return;
        box.hidden = !on;
        box.style.display = on ? '' : 'none'; // CSS của .dock-pop có thể đặt display → ép ẩn bằng inline
        if (on) popClose();
        // ô prompt mở: cho hub nhận phím; đóng: trả về no-activate + focus lại Dota (hub.rs)
        if (api.hubFocus && !!on !== !!chat.focused) { chat.focused = !!on; api.hubFocus('mini', !!on).catch(() => {}); }
        st.sigs.height = null;
        requestAnimationFrame(fit);
        if (on) setTimeout(() => { if (chat.prompt) chat.prompt.focus(); else { const q = $('d-chat-q'); if (q) q.focus(); } }, 0);
    }
    function itemName(key) {
        const k = String(key || '').replace(/^item_/, '');
        if (chat.items && chat.items[k]) return chat.items[k];
        return k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
    async function chatContext() {
        const s = st.gsi || {};
        const hero = s.hero || {};
        const me = myHero();
        const clock = (s.map || {}).clock_time;
        const minute = clock !== undefined ? Math.max(0, clock / 60) : 0;
        const ids = arr => (arr || []).filter(id => id != null && st.byId[id]);
        const sess = st.session || {};
        const allies = ids(sess.allies).filter(id => !me || id !== me.id);
        const foes = ids(sess.enemies);
        const lane = ids(sess.laneEnemies);
        const items = Object.entries(s.items || {})
            .filter(([slot, it]) => /^slot\d+$/.test(slot) && it && it.name && it.name !== 'empty')
            .map(([, it]) => itemName(it.name));
        const laneName = LANE_LABEL[laneFromPos(hero.xpos, hero.ypos)] || '';
        const ctx = {
            heroName: me ? me.name : '', level: hero.level || '', lane: laneName,
            clock: clock !== undefined ? fmtClock(clock) : '', minute: Math.round(minute * 10) / 10,
            phase: clock === undefined ? '' : minute < 10 ? t('chat.phase_early') : minute < 30 ? t('chat.phase_mid') : t('chat.phase_late'),
            gold: (s.player || {}).gold != null ? (s.player || {}).gold : '',
            items,
            allies: allies.map(id => st.byId[id].name), enemies: foes.map(id => st.byId[id].name), laneEnemies: lane.map(id => st.byId[id].name),
            allyKeys: allies.map(id => st.byId[id].key), enemyKeys: foes.map(id => st.byId[id].key), laneEnemyKeys: lane.map(id => st.byId[id].key),
            neutral: '',
        };
        // tier ngọc (enchantment) sắp mở — nếu có route neutral:plan
        try {
            if (me && api.neutralPlan) {
                const plan = await api.neutralPlan(me.id);
                const next = plan && Array.isArray(plan.tiers) ? plan.tiers.find(x => (x.startAt || 0) > (clock || 0)) : null;
                if (next) ctx.neutral = `Tier ${next.tier} lúc ${fmtClock(next.startAt || 0)}${next.pick && next.pick.name ? ' · ngọc ' + next.pick.name : ''}`;
            }
        } catch { /* không có kế hoạch ngọc thì thôi */ }
        return ctx;
    }
    function chatError(err) {
        const e = String(err || '');
        if (e === 'off') return t('chat.err_off');
        if (e === 'backend_not_local' || e === 'backend_url') return t('chat.err_local');
        if (e === 'timeout') return t('chat.err_timeout');
        if (e === 'empty') return t('chat.err_empty');
        return t('chat.err_unreachable');
    }
    function chatNote(lines, warn) {
        api.setNotes('ai', { title: t('chat.note_title'), items: [{ lines: lines || [], warn: warn || [] }] });
        if (chat.timer) clearTimeout(chat.timer);
        chat.timer = setTimeout(() => { chat.timer = null; if (dock.active === 'ai') { api.setNotes('ai', null); if (!chatIsOpen()) { dock.active = null; renderDock(true); } } }, 45000);
    }
    async function chatAsk(question) {
        const q = String(question || '').trim();
        if (!q || chat.busy) return;
        chat.busy = true;
        const my = ++chat.seq;
        dock.active = 'ai';
        api.setNotes('ai', { title: t('chat.note_title'), items: [{ head: q, lines: [t('chat.thinking')] }] });
        try {
            const r = await api.coachChat({ question: q, context: await chatContext() });
            if (my !== chat.seq || dock.active !== 'ai') return; // người dùng đã chuyển sang gợi ý khác
            if (r && r.ok) chatNote([q, ...r.lines].slice(0, 4).map((x, i) => i === 0 ? '“' + x + '”' : '• ' + x));
            else chatNote([], [chatError(r && r.error)]);
        } catch {
            if (my === chat.seq && dock.active === 'ai') chatNote([], [t('chat.err_unreachable')]);
        } finally {
            chat.busy = false;
        }
    }
    // Câu trả lời của ô PROMPT (prompt.js) → bảng chữ 'ai' (≤ 3 dòng, tự ẩn 45 giây như chat)
    function promptNote(ans) {
        if (!ans) return;
        dock.active = 'ai';
        if (ans.kind === 'busy') { api.setNotes('ai', { title: t('chat.note_title'), items: [{ head: ans.head, lines: ans.lines }] }); return; }
        const lines = (ans.lines || []).slice(0, 3).map(x => '• ' + x);
        const head = ans.kind === 'ai' || ans.kind === 'local' || ans.kind === 'error' ? (ans.head ? '“' + ans.head + '”' : '') : ans.title;
        api.setNotes('ai', { title: ans.kind === 'item' || ans.kind === 'hero' ? t('prompt.title') : (ans.title || t('chat.note_title')),
            items: [{ head, lines, warn: ans.warn || [] }] });
        if (chat.timer) clearTimeout(chat.timer);
        chat.timer = setTimeout(() => { chat.timer = null; if (dock.active === 'ai') { api.setNotes('ai', null); if (!chatIsOpen()) { dock.active = null; renderDock(true); } } }, 45000);
    }
    (function initChat() {
        // Ô PROMPT có gợi ý @ # ! (prompt.js); thiếu prompt.js thì dùng ô chữ thường như cũ
        const host = $('d-chat-prompt');
        if (host && window.DotaPrompt) {
            chat.prompt = window.DotaPrompt.mount(host, {
                mode: 'hud',
                context: chatContext,
                onAnswer: promptNote,
                onResize: () => { st.sigs.height = null; requestAnimationFrame(fit); },
            });
        }
        const input = $('d-chat-q');
        if (input && !chat.prompt) input.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); chatAsk(input.value); input.value = ''; }
            else if (e.key === 'Escape') { e.preventDefault(); chatOpen(false); renderDock(true); }
        });
        else if (input) input.remove();
        document.querySelectorAll('#d-chat [data-q]').forEach(b => { b.onclick = () => chatAsk(t(b.dataset.q)); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && chatIsOpen()) { chatOpen(false); renderDock(true); } });
    })();

    function renderDanger(d) {
        const box = $('m-danger');
        box.classList.toggle('hidden', !d.active);
        box.classList.toggle('flex', !!d.active);
        if (!d.active) return;
        __setT($('m-danger-title'), d.title);
        const keys = $('m-danger-keys');
        keys.innerHTML = '';
        if (d.keys) keys.appendChild(keyChips(d.keys));
    }

    function render() {
        ensureKnowledge();
        renderHeader();
        renderLane();
        renderHelp();
        renderCombo();
        renderSkill();
        renderDock();
        fit();
    }

    api.onGsiStatus(({ connected }) => {
        $('m-dot').className = 'w-2 h-2 rounded-full ' + (connected ? 'bg-ok' : 'bg-bad');
        if ($('d-dot')) $('d-dot').className = 'dot ' + (connected ? 'bg-ok' : 'bg-bad');
    });
    api.onGsiState(s => { st.gsi = s; render(); });
    api.onSession(s => { st.session = s; render(); });
    api.onDanger(d => { renderDanger(d); render(); });
    api.onImagesDone(() => render());
    window.addEventListener('i18n-changed', () => render()); // đổi ngôn ngữ tại chỗ

    document.body.classList.add('docked'); // hub luôn là cột icon (bỏ hub đầy đủ)

    // ---------- IRP chế độ LUYỆN (irp.rs): Prev ▲ · danh sách bài tập · Next ▼ · combo theo túi đồ ----------
    // Vào Hero Demo (hoặc bật tay ở khối góc) thì cột hub thay lớp icon gameplay bằng lớp này. Dữ liệu: data/training/<hero>.json
    const irp = { view: null, cpage: 0, sig: '' };
    const irpOn = () => !!(irp.view && irp.view.train);
    function irpImg(icon) {
        if (!icon || icon === 'lasthit' || icon === 'manual') return '';
        try { return window.DotaShared.iconSrc(icon, st.imgBase); } catch { return ''; }
    }
    const curGold = () => Number((((st.gsi || {}).player) || {}).gold) || 0;
    // phần CẤU TRÚC của view IRP (đổi → dựng lại); phần còn lại (practice, cue, rec.n, short) cập nhật tại chỗ
    function irpStruct(v) {
        if (!v) return null;
        return {
            train: v.train, demo: v.demo, heroKey: v.heroKey, pageDrills: v.pageDrills, pageCombos: v.pageCombos, dpage: irpDrillPage(v),
            // bài đang chọn / đã xong + combo đang chọn: chỉ đổi lớp tại chỗ (14/12: Prev/Next từng dựng lại cả cột ~20 node)
            drills: (v.drills || []).map(d => [d.id, d.title, d.icon, d.kind, d.how]),
            combos: (v.combos || []).map(c => [c.id, c.name, c.available, c.user, c.best, c.missing, c.missingCost, c.steps]),
            rec: !!(v.rec && v.rec.on), draft: v.draft,
        };
    }
    function irpDrillPage(v) {
        const drills = v.drills || [];
        const per = Math.max(1, Number(v.pageDrills) || 6);
        return Math.floor(Math.max(0, drills.findIndex(d => d.cur)) / per);
    }
    function irpInPlace() {
        const v = irp.view || {};
        const box = $('d-train');
        if (!box) return;
        const byId = new Map((v.drills || []).map(d => [String(d.id), d]));
        box.querySelectorAll('[data-drill]').forEach(b => {
            const d = byId.get(b.dataset.drill) || {};
            b.classList.toggle('cur', !!d.cur);
            const ok = b.querySelector('.ok');
            if (ok && ok.hidden !== !d.done) ok.hidden = !d.done;
        });
        box.querySelectorAll('[data-combo]').forEach(b => b.classList.toggle('on', b.dataset.combo === String(v.selCombo || '')));
        if (v.selCombo) { const b = box.querySelector(`[data-combo="${CSS.escape(String(v.selCombo))}"]`); if (b) cueBtn(b, v.cue); }
        const rb = $('irp-rec-btn');
        const bd = rb && rb.querySelector('.badge');
        const n = ((v.rec || {}).n) || 0;
        if (bd) { __setT(bd, n ? String(n) : ''); if (bd.hidden !== !n) bd.hidden = !n; }
    }
    function irpBtn(cls, content, tipTitle, tipLines, onClick) {
        const b = el('button', 'dock-btn ' + cls);
        if (typeof content === 'string') b.innerHTML = content; else b.appendChild(content);
        b.dataset.tt = '1';
        // tipLines có thể là hàm: dòng tooltip tính lúc rê (vd "thiếu X vàng" theo vàng hiện tại) — không cần dựng lại nút
        b._tip = { title: tipTitle, get lines() { return (typeof tipLines === 'function' ? tipLines() : tipLines).filter(Boolean); } };
        b.onclick = () => { hideTip(); onClick(); };
        b.onmouseenter = () => tipSoon(b);
        b.onmouseleave = hideSoon;
        return b;
    }
    // icon kỹ năng / món; ảnh lỗi → icon chung (không để ảnh vỡ; CSP cấm onerror nội tuyến nên gắn bằng JS)
    function irpIconHtml(icon, fallback) {
        const src = irpImg(icon);
        const wrap = el('span', 'inline-flex');
        if (!src) { wrap.innerHTML = window.icon(fallback); return wrap; }
        const im = document.createElement('img');
        im.alt = '';
        im.addEventListener('error', () => { wrap.innerHTML = window.icon(fallback); });
        im.src = src;
        wrap.appendChild(im);
        return wrap;
    }
    // nhắc chừng realtime trên nút combo đang tập (irp.rs view.cue: kind step|done|wrong|slow, n tăng mỗi lần)
    let cueSeen = 0;
    function cueBtn(b, cue) {
        if (!cue || !cue.kind || !(cue.n > cueSeen)) return;
        cueSeen = cue.n;
        b.classList.add('cue-' + cue.kind);
    }
    // Trận thật (chế độ thường): vài nút combo LÀM ĐƯỢC với đồ đang có, bấm → từng bước trên bảng chữ
    let liveSig = '';
    function renderLive() {
        const box = $('d-live');
        if (!box) return;
        const v = irp.view || {};
        const list = irpOn() ? [] : (v.liveCombos || []);
        const sig = JSON.stringify([list, v.selCombo, v.live, st.imgBase]);
        if (sig === liveSig) return;
        liveSig = sig;
        box.innerHTML = '';
        box.hidden = !list.length;
        if (!list.length) { fit(); return; }
        box.appendChild(el('div', 'dock-sep'));
        box.appendChild(el('div', 'irp-label', t('irp.combos')));
        const pretty = k => (chat.items && chat.items[k]) || String(k).replace(/^item_/, '').split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        list.forEach(c => {
            const names = c.stepNames || {};
            const chain = (c.steps || []).map(s => names[s] || pretty(s)).join(' → ');
            const b = irpBtn((v.live && v.selCombo === c.id ? 'on' : ''), irpIconHtml((c.steps || [])[0], 'zap'), c.name,
                [String(c.name || '').includes('→') ? '' : chain, t('irp.live_tip')], () => api.irpSet({ combo: c.id, live: true }));
            b._tip.imgs = (c.steps || []).map(irpImg).filter(Boolean);
            box.appendChild(b);
        });
        fit();
    }
    // Nút của core plugin (plugins.rs → coreplugins:ui): dựng lại CHỈ khi danh sách đổi (host đã lọc gửi trùng)
    let plugSig = '';
    function renderPlugins(list) {
        const box = $('d-plug');
        if (!box) return;
        list = Array.isArray(list) ? list.slice(0, 12) : [];
        const sig = JSON.stringify(list);
        if (sig === plugSig) return;
        plugSig = sig;
        box.innerHTML = '';
        box.hidden = !list.length;
        if (list.length) {
            box.appendChild(el('div', 'dock-sep'));
            list.forEach(p => {
                const name = /^[a-z0-9-]{1,30}$/.test(String(p.icon || '')) ? p.icon : 'star';
                const b = irpBtn('', window.icon(name), String(p.label || ''), [p.tip ? String(p.tip) : ''],
                    () => { if (api.corePluginAction) api.corePluginAction({ core: p.core, action: p.id }); });
                b.dataset.plug = p.core + ':' + p.id;
                box.appendChild(b);
            });
        }
        fit();
    }
    if (api.onCorePluginsUi) api.onCorePluginsUi(renderPlugins);
    // mở lại hub: lấy danh sách hiện tại (sự kiện chỉ gửi khi đổi)
    if (api.corePlugins) api.corePlugins().then(ps => renderPlugins((ps || []).filter(p => p.enabled).flatMap(p => (p.buttons || []).map(b => ({ core: p.id, id: b.id, icon: b.icon, label: b.label, tip: b.tip }))))).catch(() => {});
    function renderTrain() {
        renderLive();
        const on = irpOn();
        const box = $('d-train');
        document.body.classList.toggle('irp-train', on);
        box.hidden = !on;
        // KHÔNG VẼ LẠI: chữ ký CẤU TRÚC (bỏ tiến độ tập, hiệu ứng nhắc chừng, số bước đang ghi) — phần đó cập nhật tại chỗ
        const sig = on ? JSON.stringify([irpStruct(irp.view), irp.cpage, st.imgBase]) : '';
        if (sig === irp.sig) { irpInPlace(); return; }
        irp.sig = sig;
        box.innerHTML = '';
        if (!on) { fit(); return; }
        const v = irp.view;
        const drills = v.drills || [];
        const per = Math.max(1, Number(v.pageDrills) || 6);
        const page = irpDrillPage(v);
        const drillNow = id => ((irp.view || {}).drills || []).find(x => x.id === id) || {};
        box.appendChild(el('div', 'irp-label', t('irp.drills')));
        const prevB = irpBtn('small', window.icon('arrow-up'), t('irp.prev'), [t('irp.key_prev')], () => api.irpSet({ step: -1 }));
        prevB.dataset.irp = 'prev';
        box.appendChild(prevB);
        drills.slice(page * per, page * per + per).forEach(d => {
            const fb = { lasthit: 'crosshair', manual: 'check', item: 'package', combo: 'zap' }[d.kind] || 'sparkles';
            const b = irpBtn((d.cur ? 'cur' : ''), irpIconHtml(d.icon, fb), d.title,
                () => [d.how ? String(d.how).slice(0, 140) : '', drillNow(d.id).done ? t('irp.drill_done') : ''], () => api.irpSet({ drill: d.id }));
            b.dataset.drill = d.id;
            const ok = el('span', 'ok', '✓');
            ok.hidden = !d.done;
            b.appendChild(ok);
            box.appendChild(b);
        });
        const nextB = irpBtn('small', window.icon('arrow-down'), t('irp.next'), [t('irp.key_next')], () => api.irpSet({ step: 1 }));
        nextB.dataset.irp = 'next';
        box.appendChild(nextB);
        const combos = v.combos || [];
        box.appendChild(el('div', 'dock-sep'));
        box.appendChild(el('div', 'irp-label', t('irp.combos')));
        // "Ghi combo" (combo_rec.rs): bấm → đánh combo 1 lần → bấm lại / đứng yên vài giây là dừng → bản nháp
        const rec = v.rec || {};
        const recBtn = irpBtn('rec' + (rec.on ? ' on' : ''), el('span', 'rec-dot'), rec.on ? t('irp.rec_stop') : t('irp.rec_btn'),
            () => [rec.on ? t('irp.rec_count', { n: ((irp.view || {}).rec || {}).n || 0 }) : t('irp.rec_tip'), t('irp.rec_key')], () => api.irpSet({ record: 'toggle' }));
        recBtn.id = 'irp-rec-btn';
        if (rec.on) { const bd = el('span', 'badge', rec.n ? String(rec.n) : ''); bd.hidden = !rec.n; recBtn.appendChild(bd); }
        box.appendChild(recBtn);
        // bản nháp vừa ghi: Lưu nhanh (tên tự sinh) · Sửa trong app · Bỏ — không cần rời game
        if (v.draft && !rec.on) {
            const d = v.draft;
            const card = el('div', 'irp-draft');
            card.appendChild(el('div', 'irp-label', t('irp.draft_title')));
            card.appendChild(irpBtn('small ok-btn', window.icon('check'), t('irp.draft_save'), [String(d.name || ''), (d.secs != null ? d.secs + 's' : '')], async () => {
                const full = await api.comboDraft();
                if (!full || !full.steps) return;
                const r = await api.comboUserSave({ hero: full.heroKey, fromDraft: true,
                    combo: { name: full.name, steps: full.steps, needs: full.needs, stage: full.stage, note: '', timeLimit: full.timeLimit } });
                if (!r || !r.ok) api.hubToast && api.hubToast({ id: 'irp-rec', cat: 'tips', kind: 'warn', priority: 2, ttl: 7000, text: t('crec.errors') + ' ' + ((r && r.errors) || []).join('; ') });
            }));
            card.appendChild(irpBtn('small', window.icon('pencil'), t('irp.draft_open'), [], () => api.hubOpenMain && api.hubOpenMain('training', null)));
            card.appendChild(irpBtn('small', window.icon('x'), t('irp.draft_discard'), [], () => api.comboDraftDiscard()));
            box.appendChild(card);
        }
        if (combos.length) {
            const cper = Math.max(1, Number(v.pageCombos) || 4);
            const pages = Math.ceil(combos.length / cper);
            if (irp.cpage >= pages) irp.cpage = 0;
            combos.slice(irp.cpage * cper, irp.cpage * cper + cper).forEach((c, i) => {
                const names = c.stepNames || {};
                const pretty = k => (chat.items && chat.items[k]) || String(k).replace(/^item_/, '').split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
                const chain = (c.steps || []).map(s => names[s] || pretty(s)).join(' → ');
                // tên combo đã là chuỗi bước ("Blink → BKB → Ulti") thì không lặp lại chuỗi tên đầy đủ
                const lines = String(c.name || '').includes('→') ? [] : [chain];
                const needLine = () => {
                    if (!c.missing || !c.missing.length) return '';
                    const list = c.missing.map(pretty).join(', ');
                    if (v.demo) return t('irp.demo_add', { list });
                    const n = Math.max(0, Math.round((c.missingCost || 0) - curGold()));
                    return t(n > 0 ? 'irp.need_short' : 'irp.need_ready', { list, n }); // đủ vàng: không ghi "thiếu 0 vàng"
                };
                if (c.best != null) lines.push(t('irp.best', { s: c.best }));
                const keyLabel = HI.keyLabel(hub.cfg, i);
                if (keyLabel) lines.push(keyLabel);
                if (c.user) lines.unshift('★ ' + t('irp.mine'));
                const cls = (v.selCombo === c.id ? 'on' : '') + (!c.available && !v.demo ? ' off' : '') + (c.user ? ' mine' : '');
                const b = irpBtn(cls, irpIconHtml((c.steps || [])[0], 'zap'), c.name, () => { const L = lines.slice(); const nl = needLine(); if (nl) L.splice(String(c.name || '').includes('→') ? 0 : 1, 0, nl); return L; }, () => api.irpSet({ combo: c.id }));
                b.dataset.combo = c.id;
                // tooltip: HÌNH từng bước (đồ = hình món, kỹ năng = icon kỹ năng) thay vì phím ô đồ
                b._tip.imgs = (c.steps || []).map(irpImg).filter(Boolean);
                if (v.selCombo === c.id) cueBtn(b, v.cue);
                // số trên nút = phím chọn nhanh (Ctrl+1…0), khớp với dòng phím trong tooltip — trước là số bước, người mới dễ nhầm là phím
                b.appendChild(el('span', 'badge', String((i + 1) % 10)));
                box.appendChild(b);
            });
            if (pages > 1) box.appendChild(irpBtn('small', window.icon('plus'), t('irp.more', { p: irp.cpage + 1, n: pages }), [], () => { irp.cpage = (irp.cpage + 1) % pages; renderTrain(); }));
        }
        fit();
    }
    function irpComboAt(slot) {
        const v = irp.view || {};
        const cper = Math.max(1, Number(v.pageCombos) || 4);
        return (v.combos || []).slice(irp.cpage * cper, irp.cpage * cper + cper)[slot];
    }
    if (api.onIrp) api.onIrp(v => { irp.view = v; renderTrain(); });
    // hết trận: bỏ bài luyện / combo đang chọn của trận cũ (Rust đã reset irp)
    if (api.onHudClear) api.onHudClear(() => { if (irp.view) { irp.view = null; renderTrain(); } });
    if (api.irpGet) api.irpGet().then(v => { irp.view = v; renderTrain(); }).catch(() => {});

    (async () => {
        const settings = await api.getSettings();
        document.body.classList.toggle('light-theme', settings.theme === 'light');
        notesIcon(!!(settings.hudHidden || settings.notesHidden));
        const core = await api.loadCore();
        st.imgBase = core.imgBase;
        try { chat.items = Object.fromEntries(Object.values(core.items || {}).filter(it => it && it.key).map(it => [it.key, it.name || it.key])); } catch { chat.items = null; }
        core.heroes.forEach(h => { st.byId[h.id] = h; });
        st.session = await api.getSession();
        hub.settings = settings || {};
        applyCfg();
        try { hub.tips = (api.hubTips && (await api.hubTips())) || {}; } catch { hub.tips = {}; }
        render();
    })();
})();
