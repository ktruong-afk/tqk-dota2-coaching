// Màn "Luyện hero" (mode Demo): 5 bài (giới thiệu · gây sát thương · combo · đi chung · khắc chế) + bài tập (trắc nghiệm, thực hành chấm bằng GSI).
// Nội dung: dựng từ dữ liệu crawl, thêm phần Google soạn nếu có (data/training). Tiến độ lưu theo profile.
(() => {
    const api = window.dota;
    const { el, fileUrl, imgOrText, spellIcon } = window.DotaShared;
    const TABS = ['intro', 'damage', 'combo', 'synergy', 'counter', 'lane', 'build', 'situations', 'practice', 'guide'];
    const TAB_KEY = { intro: 'train.tab_intro', damage: 'train.tab_damage', combo: 'train.tab_combo', synergy: 'train.tab_synergy', counter: 'train.tab_counter', lane: 'train.tab_lane', build: 'train.tab_build', situations: 'train.tab_situations', practice: 'train.tab_practice', guide: 'train.tab_guide' };
    const st = { core: null, byId: {}, imgBase: '', lesson: null, tab: 'intro', heroId: null, quiz: null, host: null };

    async function ensureCore() {
        if (st.core) return;
        st.core = await api.loadCore();
        st.imgBase = st.core.imgBase;
        st.core.heroes.forEach(h => { st.byId[h.id] = h; });
    }
    const heroImg = h => window.DotaShared.imgSrc('hero', h && h.img, st.imgBase);
    const pct = v => (v * 100).toFixed(1) + '%';
    const sign = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
    const card = (title, ...kids) => { const c = el('div', 'panel p-4 flex flex-col gap-2'); if (title) c.appendChild(el('div', 'section-title', title)); kids.forEach(k => k && c.appendChild(k)); return c; };
    const p = (text, cls = 'text-sm') => el('p', cls, text);
    const list = items => { const u = el('ul', 'flex flex-col gap-1 text-sm list-disc pl-5'); items.forEach(i => u.appendChild(el('li', '', i))); return u; };
    const heroChip = (h, extra) => {
        const b = el('div', 'flex items-center gap-2 rounded-lg border border-line bg-card px-2 py-1.5');
        b.appendChild(imgOrText(heroImg(h), h ? h.name : '?', 'w-12 aspect-[16/9] object-cover rounded'));
        const t2 = el('div', 'min-w-0');
        t2.appendChild(el('div', 'text-xs font-semibold truncate', h ? h.name : '?'));
        if (extra) t2.appendChild(el('div', 'text-3xs text-dim', extra));
        b.appendChild(t2);
        return b;
    };
    const keyHero = key => st.core.heroes.find(h => h.key === key);

    // ---------- các tab ----------
    function tabIntro(l) {
        const i = l.intro, a = l.authored && l.authored.summary;
        const out = [];
        const head = el('div', 'flex flex-wrap items-center gap-2 text-xs');
        head.append(el('span', 'chip pointer-events-none', i.attr), el('span', 'chip pointer-events-none', i.attackType), el('span', 'chip pointer-events-none', t('train.complexity', { n: i.complexity })));
        (i.roles || []).forEach(r => head.appendChild(el('span', 'chip pointer-events-none', r)));
        out.push(card(t('train.t_intro'), head, a && a.summary ? p(a.summary) : p(t('train.intro_auto', { name: i.name, roles: (i.roles || []).slice(0, 3).join(', ') })),
            a && a.playstyle ? p(a.playstyle, 'text-sm text-muted') : null, a && a.lane ? p(t('train.lane') + ': ' + a.lane, 'text-sm text-muted') : null));
        if (a && (a.strengths.length || a.weaknesses.length)) {
            const g = el('div', 'grid grid-cols-2 gap-3');
            g.append(card(t('train.strengths'), list(a.strengths)), card(t('train.weaknesses'), list(a.weaknesses)));
            out.push(g);
        }
        if (i.positions.length) {
            const row = el('div', 'flex flex-wrap gap-2');
            i.positions.forEach(x => row.appendChild(el('span', 'chip pointer-events-none', t('train.pos_share', { pos: x.pos, pct: Math.round(x.share * 100) }))));
            out.push(card(t('train.positions'), row));
        }
        if (i.stats1 && i.stats30) {
            const tbl = el('div', 'grid grid-cols-4 gap-2 text-xs');
            [['HP', 'health'], ['Mana', 'mana'], [t('train.armor'), 'armor'], [t('train.attack'), null]].forEach(([lab, k]) => {
                const v1 = k ? i.stats1[k] : `${i.stats1.attackMin}–${i.stats1.attackMax}`, v30 = k ? i.stats30[k] : `${i.stats30.attackMin}–${i.stats30.attackMax}`;
                const c = el('div', 'rounded-lg bg-card border border-line p-2 text-center');
                c.append(el('div', 'text-3xs text-dim', lab), el('div', 'font-semibold tabular-nums', String(v1) + ' → ' + String(v30)));
                tbl.appendChild(c);
            });
            out.push(card(t('train.stats'), tbl, p(t('train.stats_note'), 'text-3xs text-dim')));
        }
        const ab = el('div', 'flex flex-col gap-2');
        i.abilities.forEach(x => {
            const au = l.authored && l.authored.abilities[x.id];
            const row = el('div', 'flex gap-3 items-start');
            row.appendChild(spellIcon({ name: x.name, icon: `abilities/${x.id}.png` }, st.imgBase, 40));
            const body = el('div', 'min-w-0 flex-1 flex flex-col gap-0.5');
            const t1 = el('div', 'flex items-center gap-2');
            t1.append(el('span', 'text-sm font-semibold', x.name), el('span', 'text-3xs text-dim', [x.behavior, x.cd ? t('train.cd', { n: Array.isArray(x.cd) ? x.cd.join('/') : x.cd }) : '', x.mana ? t('train.mana', { n: Array.isArray(x.mana) ? x.mana.join('/') : x.mana }) : ''].filter(Boolean).join(' · ')));
            body.appendChild(t1);
            body.appendChild(el('div', 'text-xs text-muted', au && au.how_to_use ? au.how_to_use : (x.desc || '')));
            if (au && au.tips.length) body.appendChild(el('div', 'text-3xs text-accent', au.tips.join(' · ')));
            row.appendChild(body);
            ab.appendChild(row);
        });
        out.push(card(t('train.abilities'), ab));
        if (i.facets.length) out.push(card(t('train.facets'), list(i.facets.map(f => `${f.title}: ${f.description}`.replace(/\n+/g, ' ')))));
        return out;
    }
    function tabDamage(l) {
        const d = l.damage, au = l.authored && l.authored.damage;
        const out = [];
        const summary = el('div', 'flex flex-wrap gap-2');
        Object.entries(d.byType).forEach(([k, n]) => summary.appendChild(el('span', 'chip pointer-events-none', `${k}: ${n} skill`)));
        summary.appendChild(el('span', 'chip pointer-events-none', d.attackType));
        out.push(card(t('train.t_damage'), summary, au && au.main_sources ? p(au.main_sources) : null, au && au.burst_vs_sustained ? p(au.burst_vs_sustained, 'text-sm text-muted') : null, au && au.rotation ? p(t('train.rotation') + ': ' + au.rotation) : null));
        const rows = el('div', 'flex flex-col gap-2');
        d.skills.forEach(s => {
            const row = el('div', 'flex items-center gap-3');
            row.appendChild(spellIcon({ name: s.name, icon: `abilities/${s.id}.png` }, st.imgBase, 34));
            const b = el('div', 'min-w-0 flex-1');
            b.appendChild(el('div', 'text-sm font-semibold', s.name));
            const note = l.authored && l.authored.abilities[s.id] && l.authored.abilities[s.id].damage_note;
            b.appendChild(el('div', 'text-3xs text-dim', [s.typeVi, s.bkbVi, s.cd ? t('train.cd', { n: Array.isArray(s.cd) ? s.cd.join('/') : s.cd }) : '', s.mana ? t('train.mana', { n: Array.isArray(s.mana) ? s.mana.join('/') : s.mana }) : ''].filter(Boolean).join(' · ')));
            if (note || s.how) b.appendChild(el('div', 'text-xs text-muted', note || s.how));
            row.appendChild(b);
            rows.appendChild(row);
        });
        out.push(card(t('train.skills_damage'), rows.childElementCount ? rows : p(t('train.no_damage_skill'), 'text-sm text-muted')));
        const items = (au && au.scaling_items.length ? au.scaling_items.map(x => ({ key: x.item, why: x.why })) : d.build.map(x => ({ key: x.item, name: x.name, min: x.min })));
        if (items.length) {
            const row = el('div', 'flex flex-col gap-1');
            items.forEach(x => row.appendChild(el('div', 'text-sm', `${x.name || x.key}${x.min ? ` · ${t('train.min', { n: Math.round(x.min) })}` : ''}${x.why ? ' — ' + x.why : ''}`)));
            out.push(card(t('train.scaling_items'), row));
        }
        return out;
    }
    function comboRow(c) {
        const box = el('div', 'flex flex-col gap-2 rounded-lg border border-line bg-card p-3');
        const head = el('div', 'flex items-center gap-2');
        head.append(el('span', 'text-sm font-semibold', c.name));
        if (c.group) head.appendChild(el('span', 'text-3xs text-dim', c.group));
        if (c.authored) head.appendChild(el('span', 'text-3xs text-accent', t('train.by_google')));
        if (c.difficulty) head.appendChild(el('span', 'text-3xs text-dim ml-auto', t('train.complexity', { n: c.difficulty })));
        box.appendChild(head);
        const steps = el('div', 'flex flex-wrap items-center gap-1');
        c.steps.forEach((s, i) => {
            if (i) steps.appendChild(el('span', 'text-dim', '›'));
            const icon = c.spellIcons[s] || (s.startsWith('item_') ? `items/${s}` : `abilities/${s}.png`); // iconSrc chuẩn hoá item_ -> items/<tên>.png
            steps.appendChild(spellIcon({ name: c.spellNames[s] || s, icon, keys: c.keys[s] || '' }, st.imgBase, 34));
        });
        box.appendChild(steps);
        if (c.tip) box.appendChild(el('div', 'text-xs text-muted', c.tip));
        if (c.practice) box.appendChild(el('div', 'text-xs text-accent', t('train.practice') + ': ' + c.practice));
        return box;
    }
    function tabCombo(l) {
        const out = [];
        const wrap = el('div', 'flex flex-col gap-2');
        l.combos.forEach(c => wrap.appendChild(comboRow(c)));
        out.push(card(t('train.t_combo'), l.combos.length ? wrap : p(t('train.no_combo'), 'text-sm text-muted'), p(t('train.combo_edit'), 'text-3xs text-dim')));
        return out;
    }
    function pairList(rows, kind) {
        const g = el('div', 'grid grid-cols-2 gap-2');
        rows.forEach(r => g.appendChild(heroChip(st.byId[r.id], `${sign(r.delta * (kind === 'counteredBy' ? -1 : 1))} · ${t('train.matches', { n: r.matches })}`)));
        return g;
    }
    function tabSynergy(l) {
        const out = [];
        const a = l.authored && l.authored.synergy;
        if (a && a.length) {
            const wrap = el('div', 'flex flex-col gap-2');
            a.forEach(x => {
                const h = keyHero(x.ally);
                const box = el('div', 'flex gap-3 items-start rounded-lg border border-line bg-card p-3');
                box.appendChild(heroChip(h, '★'.repeat(x.strength)));
                const b = el('div', 'min-w-0 flex-1 flex flex-col gap-1');
                b.appendChild(el('div', 'text-sm', x.why));
                if (x.combo) b.appendChild(el('div', 'text-xs text-accent', x.combo));
                box.appendChild(b);
                wrap.appendChild(box);
            });
            out.push(card(t('train.t_synergy'), wrap));
        }
        out.push(card(t('train.synergy_data'), l.synergy.best.length ? pairList(l.synergy.best, 'best') : p(t('train.no_data'), 'text-sm text-muted'), p(t('train.synergy_note'), 'text-3xs text-dim')));
        if (l.synergy.worst.length) out.push(card(t('train.synergy_worst'), pairList(l.synergy.worst, 'worst')));
        return out;
    }
    function tabCounter(l) {
        const out = [];
        const a = l.authored && l.authored.counters;
        const ctr = l.counters;
        const aic = window.DotaAICounter && window.DotaAICounter.card(l.heroKey); // phần AI tách riêng (ai-counter.js); null khi không có
        if (aic) out.push(aic);
        if (a && a.length) {
            const wrap = el('div', 'flex flex-col gap-2');
            a.forEach(x => {
                const box = el('div', 'flex gap-3 items-start rounded-lg border border-line bg-card p-3');
                box.appendChild(heroChip(keyHero(x.hero)));
                const b = el('div', 'min-w-0 flex-1 flex flex-col gap-1');
                b.appendChild(el('div', 'text-sm', x.why));
                if (x.how_to_play_against) b.appendChild(el('div', 'text-xs text-muted', x.how_to_play_against));
                box.appendChild(b);
                wrap.appendChild(box);
            });
            out.push(card(t('train.t_counter'), wrap));
        }
        out.push(card(t('train.countered_by'), ctr.counteredBy.length ? pairList(ctr.counteredBy, 'counteredBy') : p(t('train.no_data'), 'text-sm text-muted'), p(t('train.counter_note'), 'text-3xs text-dim')));
        out.push(card(t('train.counters_who'), ctr.counters.length ? pairList(ctr.counters, 'counters') : p(t('train.no_data'), 'text-sm text-muted')));
        if (ctr.weak.length || ctr.items.length) {
            const wl = ctr.weak.map(v => { const k = 'guide.vuln.' + v.tag; const s = t(k); return s === k ? v.tag : s; });
            const items = el('div', 'flex flex-col gap-1');
            ctr.items.forEach(x => items.appendChild(el('div', 'text-sm', `${x.name} (${x.cost}) — ${t('train.eta', { n: Math.round(x.eta) })}${x.onTime ? ' ✓' : ' ✗'}`)));
            out.push(card(t('train.weak_items'), wl.length ? p(t('guide.vs_weak') + ': ' + wl.join(', ')) : null, ctr.deadline ? p(t('guide.vs_deadline', { min: ctr.deadline }), 'text-xs text-dim') : null, items));
        }
        return out;
    }

    // ---------- đi lane & vị trí ----------
    const abName = (l, id) => { const a = l.intro.abilities.find(x => x.id === id); return a ? a.name : String(id).replace(/^[a-z0-9]+_/, '').replace(/_/g, ' '); };
    const itemName = key => { const it = st.core && Object.values(st.core.items).find(x => x.key === key); return it ? it.name : key; };
    const none = () => p(t('train.no_authored'), 'text-sm text-muted');
    function tabLane(l) {
        const a = l.authored, lan = a && a.laning, out = [];
        if (lan && (lan.summary || lan.trade || lan.harass_deny || lan.early_goal)) {
            out.push(card(t('train.t_lane'), lan.summary ? p(lan.summary) : null, lan.early_goal ? p(t('train.early_goal') + ': ' + lan.early_goal, 'text-sm text-accent') : null,
                lan.trade ? p(t('train.trade') + ': ' + lan.trade, 'text-sm text-muted') : null, lan.harass_deny ? p(t('train.harass') + ': ' + lan.harass_deny, 'text-sm text-muted') : null));
            if (lan.matchups.length) {
                const wrap = el('div', 'flex flex-col gap-2');
                lan.matchups.forEach(x => {
                    const box = el('div', 'flex gap-3 items-start rounded-lg border border-line bg-card p-3');
                    box.appendChild(heroChip(keyHero(x.hero)));
                    const b = el('div', 'min-w-0 flex-1 flex flex-col gap-1');
                    b.append(el('div', 'text-sm', x.why), x.how ? el('div', 'text-xs text-muted', x.how) : null);
                    box.appendChild(b);
                    wrap.appendChild(box);
                });
                out.push(card(t('train.lane_matchups'), wrap));
            }
        } else out.push(card(t('train.t_lane'), none()));
        const rn = (a && a.roleNotes) || [];
        if (rn.length) {
            const wrap = el('div', 'flex flex-col gap-3');
            rn.forEach(r => {
                const box = el('div', 'rounded-lg border border-line bg-card p-3 flex flex-col gap-2');
                box.appendChild(el('div', 'text-sm font-semibold', t('train.role_pos', { pos: r.pos }) + (r.summary ? ' — ' + r.summary : '')));
                const g = el('div', 'grid grid-cols-2 gap-3');
                if (r.do.length) g.appendChild(card(t('train.do'), list(r.do)));
                if (r.dont.length) g.appendChild(card(t('train.dont'), list(r.dont)));
                box.appendChild(g);
                wrap.appendChild(box);
            });
            out.push(card(t('train.t_roles'), wrap));
        }
        return out;
    }
    // ---------- lên đồ & nâng skill ----------
    function tabBuild(l) {
        const a = l.authored, sb = a && a.skillBuild, out = [];
        if (sb && sb.order.length) {
            const row = el('div', 'flex flex-wrap gap-2');
            sb.order.forEach((id, i) => {
                const cell = el('div', 'flex flex-col items-center gap-0.5 w-12');
                cell.append(spellIcon({ name: abName(l, id), icon: `abilities/${id}.png` }, st.imgBase, 34), el('span', 'text-3xs text-dim tabular-nums', t('train.lvl_n', { n: i + 1 })));
                row.appendChild(cell);
            });
            out.push(card(t('train.t_skillbuild'), row, sb.notes ? p(sb.notes, 'text-sm text-muted') : null));
            if (sb.alternatives.length) out.push(card(t('train.skill_alt'), list(sb.alternatives.map(x => `${x.when}: ${x.change}`))));
        } else out.push(card(t('train.t_skillbuild'), none()));
        const ic = (a && a.itemConditions) || [];
        if (ic.length) {
            const wrap = el('div', 'flex flex-col gap-2');
            ic.forEach(x => wrap.appendChild(el('div', 'text-sm rounded-lg border border-line bg-card p-3', `${x.when} → ${itemName(x.item)}${x.why ? ' — ' + x.why : ''}`)));
            out.push(card(t('train.t_itemcond'), wrap));
        }
        if (l.damage.build.length) out.push(card(t('train.scaling_items'), list(l.damage.build.map(x => `${x.name || x.item}${x.min ? ` · ${t('train.min', { n: Math.round(x.min) })}` : ''}`))));
        return out;
    }
    // ---------- tình huống ----------
    function describeSignal(l, sg) {
        const P = { ab: sg.ability ? abName(l, sg.ability) : '', item: sg.item ? itemName(sg.item) : '', hero: sg.hero ? (keyHero(sg.hero) || { name: sg.hero }).name : '' };
        return t('sit.sig.' + sg.type, { pct: sg.pct, level: sg.level, from: sg.from, to: sg.to, amount: sg.amount, n: sg.n, tag: sg.tag, ability: P.ab, item: P.item, hero: P.hero });
    }
    const URG = { high: 'text-bad', medium: 'text-warn', low: 'text-dim' };
    const URG_KEY = { high: 'train.urgency_high', medium: 'train.urgency_medium', low: 'train.urgency_low' };
    function tabSituations(l) {
        const all = l.situations || [];
        if (!all.length) return [card(t('train.t_situations'), p(t('train.no_situations'), 'text-sm text-muted'))];
        const bar = el('div', 'flex flex-wrap gap-1.5');
        ['all', 'beginner', 'intermediate', 'advanced'].forEach(k => {
            const b = el('button', 'chip' + ((st.sitLevel || 'all') === k ? ' on' : ''));
            b.textContent = k === 'all' ? t('train.sit_all') : t('level.' + k);
            b.onclick = () => { st.sitLevel = k; draw(); };
            bar.appendChild(b);
        });
        const wrap = el('div', 'flex flex-col gap-2');
        all.filter(x => (st.sitLevel || 'all') === 'all' || x.level === st.sitLevel).forEach(x => {
            const box = el('div', 'rounded-lg border border-line bg-card p-3 flex flex-col gap-1.5');
            const h = el('div', 'flex items-center gap-2');
            h.append(el('span', 'text-sm font-semibold', x.title), el('span', 'text-3xs ' + (URG[x.urgency] || ''), t(URG_KEY[x.urgency])), el('span', 'text-3xs text-dim ml-auto', t('level.' + x.level)));
            box.appendChild(h);
            box.appendChild(el('div', 'text-3xs text-dim', t('train.when') + ': ' + x.observe.map(sg => describeSignal(l, sg)).join(' · ')));
            if (String(x.action || '').trim()) box.appendChild(el('div', 'text-sm text-accent', '→ ' + x.action));
            if (String(x.why || '').trim()) box.appendChild(el('div', 'text-xs text-muted', x.why));
            if (x.exceptions) box.appendChild(el('div', 'text-xs text-dim', t('train.exceptions') + ': ' + x.exceptions));
            wrap.appendChild(box);
        });
        return [card(t('train.t_situations'), p(t('train.sit_note'), 'text-xs text-muted'), bar, wrap)];
    }

    // ---------- bài tập ----------
    function quizView(l) {
        const q = st.quiz;
        const box = el('div', 'flex flex-col gap-3');
        if (!q || q.i >= l.quiz.length) {
            const score = q ? q.score : 0;
            const done = el('div', 'flex flex-col items-center gap-3 py-4');
            done.append(el('div', 'text-2xl font-semibold', t('train.quiz_score', { n: score, total: l.quiz.length })), el('div', 'text-sm text-muted', t(score === l.quiz.length ? 'train.quiz_perfect' : 'train.quiz_retry')));
            const again = el('button', 'btn-primary'); again.textContent = t('train.quiz_again');
            again.onclick = () => { st.quiz = { i: 0, score: 0, picked: null }; draw(); };
            done.appendChild(again);
            box.appendChild(done);
            return box;
        }
        const cur = l.quiz[q.i];
        box.appendChild(el('div', 'text-xs text-dim', t('train.quiz_n', { i: q.i + 1, total: l.quiz.length })));
        box.appendChild(el('div', 'text-md font-semibold', cur.prompt));
        const opts = el('div', 'flex flex-col gap-2');
        cur.options.forEach((o, idx) => {
            const b = el('button', 'btn justify-start h-auto py-2 text-left whitespace-normal');
            b.textContent = o;
            if (q.picked !== null) {
                b.disabled = true;
                if (idx === cur.answer) b.classList.add('border-ok', 'text-ok');
                else if (idx === q.picked) b.classList.add('border-bad', 'text-bad');
            } else b.onclick = () => { q.picked = idx; if (idx === cur.answer) q.score++; draw(); };
            opts.appendChild(b);
        });
        box.appendChild(opts);
        if (q.picked !== null) {
            box.appendChild(el('div', 'text-sm ' + (q.picked === cur.answer ? 'text-ok' : 'text-bad'), t(q.picked === cur.answer ? 'train.right' : 'train.wrong')));
            if (cur.explain) box.appendChild(el('div', 'text-xs text-muted', cur.explain));
            const next = el('button', 'btn-primary self-end');
            next.textContent = q.i + 1 >= l.quiz.length ? t('train.quiz_finish') : t('train.quiz_next');
            next.onclick = async () => {
                q.i++; q.picked = null;
                if (q.i >= l.quiz.length) { await api.trainingQuizSave(l.heroKey, q.score, l.quiz.length); l.progress = await api.trainingProgress(l.heroKey); }
                draw();
            };
            box.appendChild(next);
        }
        return box;
    }
    function tabPractice(l) {
        const out = [];
        const pr = l.progress || { quiz: null, drills: {} };
        const qhead = el('div', 'flex items-center gap-2');
        qhead.appendChild(el('span', 'section-title', t('train.quiz_title')));
        if (pr.quiz) qhead.appendChild(el('span', 'text-3xs text-dim ml-auto', t('train.quiz_best', { pct: Math.round(pr.quiz.best * 100) })));
        if (!st.quiz) st.quiz = { i: 0, score: 0, picked: null };
        const qc = el('div', 'panel p-4 flex flex-col gap-3');
        qc.append(qhead, quizView(l));
        out.push(qc);
        // Nhóm bài theo loại: học cơ chế / tình huống / combo / nhớ skill không gợi ý / cơ bản
        const GROUPS = [['mechanic', 'train.g_mechanic'], ['situation', 'train.g_situation'], ['combo', 'train.g_combo'], ['recall', 'train.g_recall'], ['basic', 'train.g_basic']];
        const done = id => ((pr.drills[id] || {}).done);
        const titleOf = id => (l.drills.find(x => x.id === id) || { title: id }).title;
        const dr = el('div', 'flex flex-col gap-4');
        GROUPS.forEach(([tag, key]) => {
            const items = l.drills.filter(d => (d.tag || 'basic') === tag);
            if (!items.length) return;
            const grp = el('div', 'flex flex-col gap-2');
            grp.appendChild(el('div', 'text-3xs uppercase tracking-wider text-dim font-semibold', t(key) + ` (${items.filter(d => done(d.id)).length}/${items.length})`));
            items.forEach(d => {
                const s2 = pr.drills[d.id] || { done: false, best: 0 };
                const locked = (d.requires || []).some(r => !done(r));
                const showHint = !d.blind || s2.done || (st.hints && st.hints[d.id]);
                const row = el('div', 'flex items-center gap-3 rounded-lg border border-line bg-card p-3' + (locked ? ' opacity-50' : ''));
                const mark = el('span', 'w-5 h-5 rounded-full border-2 inline-flex items-center justify-center text-xs shrink-0 ' + (s2.done ? 'border-ok bg-ok text-white' : 'border-line2'));
                mark.textContent = s2.done ? '✓' : (locked ? '🔒' : '');
                const b = el('div', 'min-w-0 flex-1 flex flex-col gap-0.5');
                b.appendChild(el('div', 'text-sm font-semibold', d.title));
                if (locked) b.appendChild(el('div', 'text-2xs text-dim', t('train.locked_by', { list: d.requires.filter(r => !done(r)).map(titleOf).join(', ') })));
                else {
                    if (d.blind && !s2.done) b.appendChild(el('div', 'text-2xs text-accent', t('train.blind_note')));
                    if (showHint) {
                        if (d.how) b.appendChild(el('div', 'text-xs text-muted', d.how));
                        if (d.setup) b.appendChild(el('div', 'text-xs text-dim', t('train.setup') + ': ' + d.setup));
                        if (d.blind && d.hint) b.appendChild(el('div', 'text-xs text-accent', t('train.hint') + ': ' + d.hint));
                    }
                    if (s2.done && d.explain) b.appendChild(el('div', 'text-xs text-ok', d.explain));
                }
                if (d.kind !== 'manual' && !locked) {
                    const bar = el('div', 'h-1.5 rounded-full bg-line overflow-hidden mt-1');
                    const fill = el('div', 'h-full bg-accent'); fill.style.width = Math.round((s2.done ? 1 : s2.best) * 100) + '%';
                    bar.appendChild(fill);
                    b.appendChild(bar);
                }
                row.append(mark, b);
                if (d.blind && !s2.done && !locked && !showHint) {
                    const hb = el('button', 'btn'); hb.textContent = t('train.show_hint');
                    hb.onclick = () => { st.hints = { ...(st.hints || {}), [d.id]: true }; draw(); };
                    row.appendChild(hb);
                }
                if (d.kind === 'manual' && !locked) {
                    const btn = el('button', 'btn'); btn.textContent = t(s2.done ? 'train.undo' : 'train.tick');
                    btn.onclick = async () => { await api.trainingDrillManual(l.heroKey, d.id, !s2.done); l.progress = await api.trainingProgress(l.heroKey); draw(); };
                    row.appendChild(btn);
                }
                grp.appendChild(row);
            });
            dr.appendChild(grp);
        });
        // Bài tạm khoá: skill đang bị ẩn / đã đổi → KHÔNG xoá, giữ nguyên tiến độ, tự mở lại khi skill trở về
        const lockedList = (l.inactive || []).filter(x => x.type === 'drill');
        if (lockedList.length) {
            const box = el('div', 'flex flex-col gap-1 rounded-lg border border-line p-3 opacity-70');
            box.appendChild(el('div', 'text-3xs uppercase tracking-wider text-dim font-semibold', t('train.g_inactive', { n: lockedList.length })));
            lockedList.forEach(x => box.appendChild(el('div', 'text-xs text-muted', `🔒 ${x.title} — ${t('train.inactive_why', { list: x.skills.map(k => `${k.name} (${t(k.why === 'removed' ? 'train.why_removed' : k.why === 'missing' ? 'train.why_missing' : 'train.why_changed')})`).join(', ') })}`)));
            box.appendChild(el('div', 'text-2xs text-dim', t('train.inactive_note')));
            dr.appendChild(box);
        }
        out.push(card(t('train.drills_title'), p(t('train.drills_note'), 'text-xs text-muted'), dr));
        return out;
    }

    // Tab Guide: kho guide của hero này (nhập file, tạo trong app, tải file mẫu) — dùng chung module guides.js
    function tabGuide(l) {
        const box = el('div', 'flex flex-col gap-2');
        if (window.DotaGuides) window.DotaGuides.renderForHero(box, l.heroId, { role: null });
        return [box];
    }

    // ---------- khung chính ----------
    function draw() {
        const host = st.host;
        if (!host || !st.lesson) return;
        const l = st.lesson;
        host.innerHTML = '';
        const h = st.byId[l.heroId];
        const head = el('div', 'flex items-center gap-4');
        head.appendChild(imgOrText(heroImg(h), h.name, 'w-40 aspect-[16/9] object-cover rounded-lg border border-line'));
        const ht = el('div', 'min-w-0');
        ht.append(el('h2', 'text-2xl font-semibold', h.name), el('div', 'text-xs text-muted mt-1', t('train.sub', { patch: l.patch || (st.core && st.core.patch) || '' })));
        head.appendChild(ht);
        const acts = el('div', 'ml-auto flex gap-2');
        const guide = el('button', 'btn'); guide.innerHTML = window.icon('package') + t('train.open_guide');
        guide.onclick = () => window.DotaOpenHero && window.DotaOpenHero(l.heroId);
        const pick = el('button', 'btn'); pick.innerHTML = window.icon('users') + t('train.other_hero');
        pick.onclick = () => window.DotaGo && window.DotaGo('hot');
        acts.append(guide, pick);
        head.appendChild(acts);
        host.appendChild(head);
        if (!l.authored) host.appendChild(el('div', 'text-2xs text-dim', t('train.auto_note')));
        // Hero đã đổi so với lúc soạn bài (patch mới / rework): phần gắn với skill đổi đã tự ẩn, báo để soát lại
        const sl = l.stale;
        if (sl && (sl.changed.length || sl.newAbilities.length)) {
            const box = el('div', 'rounded-lg border border-warn bg-warn/10 p-3 flex flex-col gap-1 text-xs');
            box.appendChild(el('div', 'font-semibold text-warn', t('train.stale_title', { patch: sl.patch || '?' })));
            if (sl.changed.length) box.appendChild(el('div', '', t('train.stale_changed', { list: sl.changed.map(c => `${c.name}${c.why === 'removed' ? ' (' + t('train.stale_removed') + ')' : ''}`).join(', ') })));
            const hd = sl.hidden;
            if (hd.quiz + hd.combos + hd.drills + hd.notes) box.appendChild(el('div', 'text-muted', t('train.stale_hidden', { q: hd.quiz, c: hd.combos, d: hd.drills, n: hd.notes })));
            if (sl.newAbilities.length) box.appendChild(el('div', 'text-muted', t('train.stale_new', { list: sl.newAbilities.map(a => a.name).join(', ') })));
            if (sl.warnText.length) box.appendChild(el('div', 'text-muted', t('train.stale_text')));
            host.appendChild(box);
        }
        const tabs = el('div', 'flex flex-wrap gap-1.5');
        TABS.forEach(k => {
            const b = el('button', 'chip' + (st.tab === k ? ' on' : ''));
            b.textContent = t(TAB_KEY[k]);
            if (k === 'practice') { const n = (l.drills.filter(d => (l.progress.drills[d.id] || {}).done).length); b.textContent += ` (${n}/${l.drills.length})`; }
            b.onclick = () => { st.tab = k; draw(); };
            tabs.appendChild(b);
        });
        host.appendChild(tabs);
        const body = { intro: tabIntro, damage: tabDamage, combo: tabCombo, synergy: tabSynergy, counter: tabCounter, lane: tabLane, build: tabBuild, situations: tabSituations, practice: tabPractice, guide: tabGuide }[st.tab](l);
        body.forEach(n => host.appendChild(n));
    }
    async function render(host, heroId) {
        await ensureCore();
        st.host = host;
        if (st.heroId !== heroId) { st.heroId = heroId; st.quiz = null; st.tab = 'intro'; }
        // KHÔNG VẼ LẠI: mở lại màn cùng hero, bài học không đổi -> giữ nguyên (không nháy "Đang tải…")
        const same = host.dataset.hero === String(heroId) && host.dataset.lang === window.i18nLang && host.firstChild;
        if (!heroId) { if (host.dataset.hero !== '') { host.innerHTML = ''; host.appendChild(el('div', 'text-muted', t('train.empty'))); host.dataset.hero = ''; } return; }
        if (!same) { host.innerHTML = ''; host.appendChild(el('div', 'text-muted', t('train.loading'))); }
        const l = await api.trainingLesson(heroId);
        if (st.heroId !== heroId) return;
        host.dataset.hero = String(heroId); host.dataset.lang = window.i18nLang;
        if (!l) { host.dataset.lsig = ''; host.innerHTML = ''; host.appendChild(el('div', 'text-muted', t('train.no_lesson'))); return; }
        const lsig = JSON.stringify(l);
        if (same && host.dataset.lsig === lsig && st.lesson) return;
        host.dataset.lsig = lsig;
        st.lesson = l;
        draw();
    }
    api.onTrainingProgress(async key => {
        if (!st.lesson || st.lesson.heroKey !== key) return;
        st.lesson.progress = await api.trainingProgress(key);
        // host có thể là màn training (trái) hoặc khối chi tiết hero ở panel phải: vẽ lại nếu đang hiện
        if (st.host && st.host.isConnected && st.host.offsetParent) draw();
    });
    window.DotaTraining = { render };
})();
