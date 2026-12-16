// CORE "training" — điểm vào. Logic luyện hero: chấm bài tập từ GSI, IRP (danh sách bài / combo, chấm thứ tự combo,
// nhắc realtime, "Ghi combo"), luyện theo bậc (Invoker), bảng bài luyện, trắc nghiệm / bài tự sinh của bài học.
// Host (src-tauri/src/host_training.rs) gọi handle(method, args) (docs/CORE-API.md → "training / IRP"):
//   tick {gsi, lesson?, heroId, progAll, mode, kind, imgBase, now, nowMs, iso, drillHudOff, curOk}
//        -> { marks, combo, draft, finished, toasts, notes, emit, curSaves, heroKey }
//   set {a, mode, kind, progAll, imgBase, now, iso}   (irp:set) -> như tick + { irpTrain, draftDiscard, view }
//   get                                               (irp:get) -> view | { train: false }
//   draftGet / draftClear {…ctx} / lessonChanged {lesson, …ctx} / reset / releaseAll
//   curCtx {heroKey, ctx}                             ngữ cảnh luyện theo bậc (host dựng từ dữ liệu combo; null = không áp dụng)
//   lessonParts {heroKey, intro, dmg, combos, autoCombos, syn, ctr, build, authoredQuiz} -> { quiz, drills }
//   rnd {seed}                                        (kiểm thử) số ngẫu nhiên cố định cho luyện theo bậc
(function (G) {
'use strict';
const T = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./train.js') : G.__dc.mods.training;
const { isObj, arr, sOf, jstr, fix } = T;

// serde_json in số thực nguyên kiểu "4.0" (giữ chữ hiển thị giống bản Rust)
const f64s = x => (typeof x === 'number' && Number.isInteger(x) ? x.toFixed(1) : jstr(x));

function create() {
    let host = null;
    let rulesAt = -1;
    let items = null, itemsDir = null, itemsAt = -1;
    // trạng thái IRP (irp.rs State)
    const irpDefault = () => ({ heroKey: '', selDrill: null, selCombo: null, practice: T.practiceDefault(), view: null, sig: '',
        lastS: null, lastLesson: null, rec: T.recDefault(), draft: null, cueKind: '', cueN: 0, cueWant: '', live: false });
    let st = irpDefault();
    let L = null; // bài học hiện tại (host chỉ gửi lại khi đổi)
    const tr = T.trackerDefault();
    const cur = new T.Session();
    let curCtx = { heroKey: null, ctx: null };
    let toastN = 0;
    let rnd = () => Math.random();

    const t = (k, v) => (host ? host.t(k, v && isObj(v) ? v : {}) : k);
    function rules() {
        const now = host ? host.now() : 0;
        if (rulesAt >= 0 && now - rulesAt < 5000) return;
        rulesAt = now;
        T.setRules(host ? host.data('knowledge/rules/training.json') : null);
    }
    // giá đồ: game/<bản hiện tại>/items.json (ItemCost) — như alerts::item_cost
    function cost(k) {
        const now = host ? host.now() : 0;
        if (itemsAt < 0 || now - itemsAt > 60000) {
            itemsAt = now;
            const c = host ? host.data('game/current.json') : null;
            const dir = isObj(c) && (typeof c.dir === 'string' || typeof c.dir === 'number') ? String(c.dir) : null;
            if (dir !== itemsDir) { itemsDir = dir; items = dir && /^[A-Za-z0-9_.-]+$/.test(dir) ? host.data(`game/${dir}/items.json`) : null; }
        }
        const it = isObj(items) ? items['item_' + String(k).replace(/^(item_)+/, '')] : null;
        const v = isObj(it) ? it.ItemCost : null;
        const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
        return isFinite(n) ? n : 0;
    }
    const heroProg = (all, key) => {
        const h = isObj(all) && isObj(all.heroes) ? all.heroes[key] : undefined;
        return h !== undefined && h !== null ? JSON.parse(JSON.stringify(h)) : { quiz: null, drills: {} };
    };
    const toast = (out, o) => out.toasts.push(Object.assign({ cat: 'tips', kind: 'info' }, o));

    // ---------- IRP ----------
    function cue(ev) {
        let want = '';
        if (ev.k === 'wrong') want = st.practice.miss !== null && st.practice.miss !== undefined && st.practice.seq[st.practice.miss] !== undefined ? st.practice.seq[st.practice.miss] : '';
        if (ev.k === 'slow') want = st.practice.seq.length ? st.practice.seq[0] : '';
        st.cueKind = ev.k; st.cueWant = want; st.cueN += 1;
    }
    function comboNote(c, p, img) {
        const names = isObj(c.stepNames) ? c.stepNames : {};
        const keys = isObj(c.keys) ? c.keys : {};
        const steps = arr(c.steps).map(jstr);
        const running = p.status === 'running';
        const rows = steps.map((sid, i) => ({
            name: jstr(names[sid]) || sid.replace(/^(item_)+/, '').replace(/_/g, ' '), icon: sid, item: sid.startsWith('item_'),
            keys: keys[sid] === undefined ? '' : jstr(keys[sid]),
            cur: (running && i === p.idx) || (!running && i === 0), done: running && i < p.idx,
        }));
        let status;
        switch (p.status) {
            case 'running': status = t('irp.st_running', { n: p.idx, len: steps.length }); break;
            case 'done': status = t('irp.st_done', { s: fix(p.last || 0, 1) }); break;
            case 'wrong': {
                const i = p.miss;
                status = i !== null && i !== undefined && steps[i] !== undefined ? t('irp.st_wrong_at', { n: i + 1, want: T.prettyStep(names, steps[i]) }) : t('irp.st_wrong', null);
                break;
            }
            case 'slow': status = t('irp.st_slow', { s: fix(p.limit, 0) }); break;
            default: status = t('irp.st_idle', null);
        }
        const lines = [status];
        const note = jstr(c.note);
        if (note) lines.push(note);
        const missing = arr(c.missing);
        if (missing.length) lines.push(t('irp.need_items', { list: missing.map(m => T.prettyStep(names, 'item_' + jstr(m))).join(', ') }));
        const best = typeof c.best === 'number' ? c.best : null;
        return {
            title: t('irp.combo_title', { name: jstr(c.name) }),
            items: [{ head: jstr(c.name), steps: rows, lines, warn: c.verify === true ? [t('irp.verify', null)] : [] }],
            footer: best !== null ? t('irp.best', { s: fix(best, 1) }) : '',
            imgBase: img || '',
        };
    }
    function recNote(r, l, img) {
        return {
            title: t('irp.rec_title', null),
            items: [{ head: t('irp.rec_head', null), steps: r.steps.map(([id]) => ({ name: T.stepName(l, id), icon: id, item: id.startsWith('item_'), keys: '', cur: false, done: true })),
                lines: [t('irp.rec_hint', { s: fix(T.idleSecs(), 0) })] }],
            footer: t('irp.rec_count', { n: r.steps.length }),
            imgBase: img || '',
        };
    }
    function build(c, hp) {
        const mode = c.mode;
        const kind = c.kind;
        const train = T.isTrain(mode, kind);
        const l = st.lastLesson;
        const s = st.lastS;
        const heroKey = sOf(l, 'heroKey');
        const pd = isObj(hp) && isObj(hp.drills) ? hp.drills : {};
        const drills = arr(isObj(l) ? l.drills : null);
        const doneOf = id => isObj(pd[id]) && pd[id].done === true;
        if (st.selDrill === null || !drills.some(d => jstr(d.id) === st.selDrill)) {
            const d = drills.find(d => !doneOf(jstr(d.id))) || drills[0];
            st.selDrill = d ? jstr(d.id) : null;
        }
        const drillRows = drills.map(d => {
            const id = jstr(d.id);
            return { id, title: d.title === undefined ? null : d.title, kind: d.kind === undefined ? null : d.kind, icon: T.drillIcon(d), how: d.how === undefined ? '' : d.how,
                done: doneOf(id), cur: st.selDrill === id, best: isObj(pd[id]) && pd[id].best !== undefined ? pd[id].best : 0 };
        });
        const inv = T.invOf(s);
        const gold = isObj(s) && isObj(s.player) && typeof s.player.gold === 'number' ? s.player.gold : 0;
        const combos = T.comboView(arr(isObj(l) ? l.combos : null), inv, gold, cost, kind === 'demo', isObj(hp) && hp.combos !== undefined ? hp.combos : {});
        if (st.selCombo !== null && !combos.some(x => jstr(x.id) === st.selCombo)) { st.selCombo = null; st.practice = T.practiceDefault(); }
        const p = st.practice;
        const draft = st.draft === null ? null : { name: st.draft.name, secs: st.draft.secs, n: Array.isArray(st.draft.steps) ? st.draft.steps.length : 0, heroKey: st.draft.heroKey };
        const view = {
            train, mode, demo: kind === 'demo', heroKey,
            heroName: isObj(l) && isObj(l.intro) && l.intro.name !== undefined ? l.intro.name : heroKey,
            drills: drillRows, selDrill: st.selDrill, combos, selCombo: st.selCombo,
            practice: { id: p.id, idx: p.idx, len: p.seq.length, status: p.status, last: p.last, limit: p.limit },
            pageDrills: T.rf('irpDrillPage', 6), pageCombos: T.rf('irpComboPage', 4),
            rec: { on: st.rec.on, n: st.rec.steps.length, idle: T.idleSecs() },
            draft,
            cue: { kind: st.cueKind, n: st.cueN, want: st.cueWant },
            liveCombos: train ? [] : combos.filter(x => x.available === true).slice(0, Math.max(0, Math.trunc(T.rf('liveCombos', 3))))
                .map(x => ({ id: x.id, name: x.name, steps: x.steps, stepNames: x.stepNames })),
            live: st.live,
        };
        if (train && st.rec.on) return [view, recNote(st.rec, l, c.imgBase)];
        const cueV = { kind: st.cueKind, n: st.cueN, want: st.cueWant, live: !train };
        let note = null;
        if (train || st.live) {
            const cb = st.selCombo !== null ? combos.find(x => jstr(x.id) === st.selCombo) : null;
            if (cb) {
                note = comboNote(cb, p, c.imgBase);
                if ((st.cueKind === 'wrong' || st.cueKind === 'slow') && st.cueWant) {
                    const r = note.items[0].steps.find(x => T.canon(jstr(x.icon)) === st.cueWant);
                    if (r) r.want = true;
                }
                note.cue = cueV;
            }
        }
        return [view, note];
    }
    function publish(c, hp, out) {
        const [view, note] = build(c, hp);
        const sig = T.viewSig(view);
        if (sig !== st.sig) { st.sig = sig; st.view = view; out.emit = view; }
        if (note) out.notes.push(note);
        return !!note;
    }
    function finishRec(c, out) {
        const rec = st.rec;
        st.rec = T.recDefault();
        const l = st.lastLesson;
        const d = T.draft(rec, id => T.stepName(l, id), cost, c.iso);
        if (d) {
            st.draft = d;
            out.draft = d;
            toast(out, { id: 'irp-rec', priority: 2, ttl: 7000, text: t('irp.rec_saved', { name: jstr(d.name), s: f64s(d.secs) }) });
        } else {
            toast(out, { id: 'irp-rec', priority: 2, ttl: 5000, text: t('irp.rec_empty', null) });
        }
        out.notes.push(null);
    }
    const blankOut = () => ({ marks: [], combo: null, draft: null, finished: [], toasts: [], notes: [], emit: null, curSaves: [], heroKey: '' });

    function irpTick(c, s, l, fresh, hp, out) {
        const heroKey = sOf(l, 'heroKey');
        if (heroKey !== st.heroKey) {
            st.heroKey = heroKey; st.selDrill = null; st.selCombo = null; st.practice = T.practiceDefault(); st.rec = T.recDefault();
        }
        st.lastS = s;
        st.lastLesson = l;
        const tnow = c.now;
        let done = null;
        if (st.selCombo !== null) {
            for (const [id] of fresh) {
                const ev = T.pFeed(st.practice, T.canon(id), tnow);
                if (ev) cue(ev);
                if (ev && ev.k === 'done') done = ev.secs;
            }
            const e = T.pTick(st.practice, tnow);
            if (e) cue(e);
        }
        if (st.rec.on) {
            for (const [id] of fresh) T.recFeed(st.rec, id, tnow);
            if (T.recIdle(st.rec, tnow)) finishRec(c, out);
        }
        if (done !== null) {
            const id = st.practice.id;
            out.combo = { id, secs: done };
            T.applyCombo(hp, id, done);
            toast(out, { id: 'irp-combo', priority: 2, ttl: 5000, text: t('irp.st_done', { s: fix(done, 1) }) });
        }
        return publish(c, hp, out);
    }

    // ---------- luyện theo bậc ----------
    function curTick(c, s, l, all, out) {
        const heroKey = sOf(l, 'heroKey');
        if (!c.curOk || curCtx.heroKey !== heroKey || !curCtx.ctx) return null;
        const ctx = curCtx.ctx;
        const d = {
            load: () => { const h = isObj(all) && isObj(all.heroes) ? all.heroes[heroKey] : null; return isObj(h) && h.curriculum !== undefined && h.curriculum !== null ? h.curriculum : null; },
            save: v => {
                out.curSaves.push([heroKey, v]);
                if (isObj(all)) { if (!isObj(all.heroes)) all.heroes = {}; if (!isObj(all.heroes[heroKey])) all.heroes[heroKey] = { quiz: null, drills: {} }; all.heroes[heroKey].curriculum = v; }
            },
            now: () => c.nowMs,
            toast: x => { toastN += 1; toast(out, { id: 'cur-' + toastN, kind: typeof x.kind === 'string' ? x.kind : 'info', priority: 2, text: x.text === undefined ? '' : x.text, sub: x.sub === undefined ? '' : x.sub, ttl: 3500 }); },
            rnd: () => rnd(),
        };
        const v = cur.onState(s, ctx, d);
        if (v) { out.notes.push(v); return true; }
        return cur.activeNotDone();
    }

    function tick(a) {
        const out = blankOut();
        const s = isObj(a.gsi) ? a.gsi : {};
        if (a.lesson !== undefined) L = a.lesson;
        const l = L;
        if (!isObj(l)) return out;
        const heroKey = sOf(l, 'heroKey');
        out.heroKey = heroKey;
        const all = isObj(a.progAll) ? JSON.parse(JSON.stringify(a.progAll)) : { heroes: {} };
        const hp = heroProg(all, heroKey);
        // chỉ chấm bài đã mở khoá: "requires" = các bài phải xong trước
        const isDone = id => { const p = isObj(hp.drills) ? hp.drills[T.jsStr(id)] : null; return isObj(p) && p.done !== undefined && p.done !== null && p.done !== false && p.done !== 0 && p.done !== ''; };
        const drills = arr(l.drills).filter(d => sOf(d, 'kind') !== 'manual' && arr(d.requires).every(r => isDone(r)));
        const r = T.trackerOn(tr, s, drills, a.heroId);
        out.marks = r.marks;
        for (const [id, done, best] of r.marks) T.applyMark(hp, id, done, best);
        out.finished = r.finished.map(d => ({ id: d.id === undefined ? null : d.id, title: d.title === undefined ? null : d.title }));
        const irpNote = irpTick(a, s, l, tr.fresh, hp, out);
        if (!irpNote && !curTick(a, s, l, all, out)) {
            const pd = isObj(hp.drills) ? hp.drills : {};
            out.notes.push(T.drillPayload(s, l, drills, pd, st.selDrill, a.drillHudOff === true, t));
        }
        return out;
    }

    function set(a) {
        const out = blankOut();
        const args = isObj(a.a) ? a.a : {};
        const c = Object.assign({}, a);
        if (typeof args.mode === 'string') {
            const curMode = a.mode;
            const kind = a.kind;
            let next = args.mode === 'toggle' ? (T.isTrain(curMode, kind) ? 'off' : 'on') : (['on', 'off', 'auto'].includes(args.mode) ? args.mode : curMode);
            if (next !== 'auto' && T.isTrain('auto', kind) === (next === 'on')) next = 'auto';
            out.irpTrain = next;
            c.mode = next;
        }
        const hp = heroProg(a.progAll, sOf(st.lastLesson, 'heroKey'));
        if (args.record !== undefined) {
            const want = typeof args.record === 'boolean' ? args.record : !st.rec.on;
            if (want && !st.rec.on) {
                const hk = sOf(st.lastLesson, 'heroKey');
                if (!hk) toast(out, { id: 'irp-rec', priority: 2, ttl: 5000, text: t('irp.rec_no_hero', null) });
                else { st.rec = T.recStart(hk, Array.from(T.invOf(st.lastS)), a.now); st.selCombo = null; st.practice = T.practiceDefault(); }
            } else if (!want && st.rec.on) finishRec(c, out);
        }
        if (args.draft === 'discard') { st.draft = null; out.draftDiscard = true; }
        const drills = arr(isObj(st.lastLesson) ? st.lastLesson.drills : null).map(d => jstr(d.id));
        if (typeof args.drill === 'string' && drills.includes(args.drill)) st.selDrill = args.drill;
        if (Number.isInteger(args.step) && drills.length) {
            const i0 = st.selDrill !== null ? drills.indexOf(st.selDrill) : -1;
            const i = i0 < 0 ? 0 : i0, n = drills.length;
            st.selDrill = drills[(((i + args.step) % n) + n) % n];
        }
        if (args.combo !== undefined) {
            const id = typeof args.combo === 'string' ? args.combo : null;
            st.live = args.live === true;
            st.cueKind = ''; st.cueWant = '';
            if (id === null || id === st.selCombo) {
                st.selCombo = null; st.practice = T.practiceDefault(); st.live = false;
                out.notes.push(null);
            } else {
                const cb = arr(isObj(st.lastLesson) ? st.lastLesson.combos : null).find(x => jstr(x.id) === id);
                if (cb) {
                    const seq = arr(cb.steps).map(x => T.canon(jstr(x)));
                    st.selCombo = id;
                    st.practice = T.practice(id, seq, T.limitOf(cb, seq.length));
                }
            }
        }
        st.sig = '';
        publish(c, hp, out);
        out.view = st.view;
        return out;
    }

    return {
        api: 1,
        init(h) { host = h; rules(); },
        handle(method, a) {
            a = isObj(a) ? a : {};
            rules();
            switch (method) {
                case 'tick': return tick(a);
                case 'set': return set(a);
                case 'get': return st.view === null ? { train: false } : st.view;
                case 'draftGet': return st.draft;
                case 'draftClear': { const out = blankOut(); st.draft = null; st.sig = ''; publish(a, heroProg(a.progAll, sOf(st.lastLesson, 'heroKey')), out); return out; }
                case 'lessonChanged': {
                    const out = blankOut();
                    if (isObj(a.lesson) && sOf(st.lastLesson, 'heroKey') === sOf(a.lesson, 'heroKey')) {
                        st.lastLesson = a.lesson;
                        if (isObj(L) && sOf(L, 'heroKey') === sOf(a.lesson, 'heroKey')) L = a.lesson;
                        st.sig = '';
                        publish(a, heroProg(a.progAll, sOf(a.lesson, 'heroKey')), out);
                    }
                    return out;
                }
                case 'reset': st = irpDefault(); return true;
                case 'curReset': cur.reset(); return true;
                case 'releaseAll': Object.assign(tr, T.trackerDefault()); cur.reset(); L = null; return true;
                case 'curCtx': {
                    const ctx = isObj(a.ctx) ? a.ctx : null;
                    curCtx = { heroKey: typeof a.heroKey === 'string' ? a.heroKey : null,
                        ctx: ctx ? { heroKey: sOf(ctx, 'heroKey'), heroName: sOf(ctx, 'heroName'), imgBase: sOf(ctx, 'imgBase'), order: arr(ctx.order).filter(x => typeof x === 'string'),
                            spells: isObj(ctx.spells) ? ctx.spells : {}, bar: arr(ctx.bar), authored: ctx.authored === undefined ? null : ctx.authored, combos: arr(ctx.combos) } : null };
                    return true;
                }
                case 'lessonParts': {
                    const hk = typeof a.heroKey === 'string' ? a.heroKey : '';
                    const quiz = arr(a.authoredQuiz).map(q => T.shuffleQuiz(q, hk)).concat(T.quizOf(hk, a.intro, a.dmg, arr(a.combos), a.syn, a.ctr));
                    return { quiz, drills: T.drillsOf(a.dmg, arr(a.autoCombos), arr(a.build)) };
                }
                case 'rnd': {
                    // kiểm thử: LCG cố định như test Rust (r = (r*9301+49297) % 233280)
                    let r = typeof a.seed === 'number' ? a.seed : 7;
                    rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
                    return true;
                }
                case 'state': return { heroKey: st.heroKey, selDrill: st.selDrill, selCombo: st.selCombo, practice: st.practice, rec: { on: st.rec.on, n: st.rec.steps.length },
                    cur: cur.st ? { stage: cur.st.stage, i: cur.st.i, done: cur.st.done, queue: cur.st.queue, bestStreak: cur.st.bestStreak, cmd: cur.ev.cmd } : null };
                default: throw new Error('method:' + method);
            }
        },
    };
}

const api = { create };
if (typeof module === 'object' && module && module.exports) module.exports = api;
else { G.__dc = G.__dc || { mods: {} }; G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
