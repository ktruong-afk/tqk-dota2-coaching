// CORE "ai-counter" — "Cách khắc chế <hero>": dữ kiện tính TẤT ĐỊNH từ dữ liệu đã crawl, model AI cục bộ chỉ diễn đạt lại.
// Tách riêng khỏi các core khác: tắt core này (publish-core --disable ai-counter) là giao diện ẩn hẳn phần AI khắc chế.
//   facts {hero, bracket, lang}   -> { ok, hero, name, lines:[..], template:[..], allowed:[..], system, user, maxTokens, temperature }
//                                    | { ok:false, error }
//   guard {answer, allowed, template, lang} -> { lines:[..], source: 'ai' | 'template', reason? }
//   parse {text}                  -> { hero|null, name, intent: 'counter'|'none', only }  (ô hỏi: "khắc chế sniper", "counter PA"…)
//   event {type, data, settings}  -> { tips:[..] }  (plugin, host API 2): "TẬP TRUNG KHẮC CHẾ 1 hero" trong trận
//   TRỢ LÝ (assist.js, gọi thẳng từ giao diện qua core:call — uiMethods trong core.json, KHÔNG cần build):
//     context {ctx?}  -> chế độ (ranked / turbo / demo / event) + hero của mình + nút nhanh theo chế độ
//     ask {text?|intent?, hero?, target?, enemies?, ctx?, queue?} -> câu trả lời có cấu trúc (dòng + hàng icon);
//        có modelToken → giao diện gọi aicounter:ask với hero "ask:<mã>" để model diễn đạt lại (guard như cũ)
//     setCtx {mode, role, bracket, pos, hero, live}   pool {stage?}  (hero = hero đang mở ở cửa sổ lớn; live=false = ngoài trận)
//     gậy xanh / Shard: knowledge/aghanim.json (tools/crawl/aghanim.js); tên hero gõ sai vẫn nhận (fuzzyHero) -> lựa chọn 1-trong-3 của event (xếp hạng: event-picks)
//   facts nhận thêm lệnh tập trung qua trường hero (KHÔNG cần hàm host mới — dùng lại aicounter:ask):
//     "focus:<tên / câu>" → chọn hero địch cần khắc (trả dữ kiện cho model như thường; guard nhận câu trả lời thì
//                            core cắt thành các dòng tip ngắn, đưa vào hàng chờ); "focus:" → bỏ; "focus?" → hỏi đang tập trung ai
//   Tip hiện ở lúc CHỜ (đang chết, đứng ở nhà, vừa mua đồ), không bao giờ lúc đang đánh; chỉ dùng dữ liệu GSI của CHÍNH người chơi.
//   facts nhận cả CÂU HỎI ở trường hero (ô hỏi gửi nguyên câu): không phải key hero → parse; không thấy hero
//   → error {code:'no_hero'}; có hero mà không phải câu hỏi khắc chế → error {code:'not_counter', hero, name}
// Dữ liệu đọc qua host.data (đọc bản đã đồng bộ trước, bản đi kèm sau):
//   knowledge/rules/ai-counter.json  luật + câu lệnh gửi model
//   crawl/heroes_summary.json        id ↔ key ↔ tên hero
//   crawl/matchups/ranked_<bậc>.json  tỉ lệ thắng đối đầu (vs[hero][địch].advantage: dương = hero thắng)
//   coach/knowledge_v2/<hero>.json   điểm yếu (vulns: t, sev, why)
//   coach/data_v2/tags.json, items_v2.json  nhãn điểm yếu, điểm yếu nào bị khắc bởi khả năng nào, đồ có khả năng đó
//   (luật prefer trong ai-counter.json chọn món quen dùng trước; không có thì món rẻ nhất đúng khả năng)
(function (G) {
'use strict';

const BRACKETS = ['HERALD_GUARDIAN', 'CRUSADER_ARCHON', 'LEGEND_ANCIENT', 'DIVINE_IMMORTAL'];
const okKey = s => typeof s === 'string' && /^[a-z0-9_]{2,40}$/.test(s);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// chữ cái có dấu tiếng Việt (đếm để chặn câu trả lời không phải tiếng Việt)
const VN = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/gi;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
// câu "nghĩ thành tiếng" / nói về chính câu hỏi (không phải lời khuyên) và chỗ trống mẫu [Name]
const META = /\b(the user|user is asking|let me|let's think|i should|i need to|i will|i'll|i think|okay,|first,|as an ai|my answer|the question)\b|người dùng (đang )?hỏi|tôi (sẽ|cần) (trả lời|nghĩ)/i;
const PLACEHOLDER = /\[(name|ability|role|hero|item|tên|kỹ năng)\]|\{[a-z]+\}/i;

// Bỏ dấu + chữ thường + chỉ giữ chữ / số (so khớp câu hỏi gõ không dấu, viết tắt)
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();

const AS = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./assist.js') : (G.__dc && G.__dc.mods && G.__dc.mods.assist);

function create() {
    let host = null;
    const cache = {}; // dữ liệu lớn đọc 1 lần cho mỗi lần nạp core (matchups ~3 MB)
    const get = rel => {
        if (!(rel in cache)) cache[rel] = host.data(rel);
        return cache[rel];
    };
    const rules = () => host.data('knowledge/rules/ai-counter.json') || {};
    const t = (k, v) => host.t(k, v);

    function heroes() {
        if (cache._heroes) return cache._heroes;
        const s = get('crawl/heroes_summary.json');
        const list = (s && Array.isArray(s.heroes)) ? s.heroes : [];
        const byKey = {}, byId = {};
        list.forEach(h => {
            if (!h || !okKey(h.name)) return;
            const x = { id: h.id, key: h.name, name: h.displayName || h.name };
            byKey[x.key] = x; byId[String(x.id)] = x;
        });
        cache._heroes = { byKey, byId, list: Object.values(byKey) };
        return cache._heroes;
    }
    function items() {
        const v = get('coach/data_v2/items_v2.json');
        return (v && v.items && typeof v.items === 'object') ? v.items : {};
    }
    // Tên mọi hero + mọi đồ biết được: câu trả lời nhắc tên nào ngoài dữ kiện là bịa
    function catalog() {
        if (cache._cat) return cache._cat;
        const names = heroes().list.map(h => h.name);
        Object.values(items()).forEach(it => { if (it && typeof it.name === 'string') names.push(it.name); });
        cache._cat = Array.from(new Set(names.filter(n => n && n.length >= 2)));
        return cache._cat;
    }
    const has = (text, name) => {
        // so khớp cả từ, không phân biệt hoa thường (tên ngắn ≤ 3 ký tự: phân biệt hoa thường, tránh trùng chữ thường)
        const re = new RegExp('(^|[^\\p{L}\\p{N}])' + esc(name) + '(?![\\p{L}\\p{N}])', name.length <= 3 ? 'u' : 'iu');
        return re.test(text);
    };

    // Chỉ mục tên hero cho ô hỏi: tên hiển thị, key, dạng viết liền, tên tắt trong luật (ask.aliases)
    function names(ask) {
        if (cache._names) return cache._names;
        const H = heroes();
        const out = [];
        const add = (n, key) => { const f = fold(n); if (f.length >= 2 && H.byKey[key]) out.push({ f, key }); };
        H.list.forEach(h => {
            add(h.name, h.key); add(h.key.replace(/_/g, ' '), h.key);
            const c = fold(h.name).replace(/ /g, '');
            if (c.length >= 6) add(c, h.key);
        });
        const al = (ask.aliases && typeof ask.aliases === 'object') ? ask.aliases : {};
        Object.keys(al).forEach(a => add(a, al[a]));
        out.sort((a, b) => b.f.length - a.f.length);
        cache._names = out;
        return out;
    }
    const word = (pad, f) => pad.indexOf(' ' + f + ' ');
    // Gõ sai tên hero ("morphoing", "invoke", "phantom asasin"): so từng từ / cặp từ với tên hero (viết liền) —
    // sai tối đa 1 ký tự (tên 5–7 chữ) / 2 ký tự (tên ≥ 8 chữ), hoặc là đầu của đúng 1 tên (≥ 4 chữ).
    // Bỏ qua các từ của câu hỏi (ý định, "gậy xanh", "mua"…) để không nhận nhầm.
    function lev(a, b, max) {
        if (Math.abs(a.length - b.length) > max) return max + 1;
        let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            const cur = [i];
            let best = i;
            for (let j = 1; j <= b.length; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
                if (cur[j] < best) best = cur[j];
            }
            if (best > max) return max + 1;
            prev = cur;
        }
        return prev[b.length];
    }
    function stopWords() {
        if (cache._stop) return cache._stop;
        const r = rules(), A = r.assist || {}, ask = r.ask || {};
        const ws = new Set(['gay', 'xanh', 'duoc', 'nen', 'mua', 'len', 'lam', 'sao', 'the', 'nao', 'khi', 'luc', 'gi', 'cho', 'voi', 'cua', 'minh', 'toi',
            'hero', 'item', 'items', 'build', 'skill', 'combo', 'shard', 'agha', 'aghs', 'aghanim', 'scepter', 'counter', 'khac', 'che', 'dong', 'danh', 'choi', 'pick', 'lane', 'what', 'when', 'should', 'does', 'give', 'gives']);
        const add = w => fold(w).split(' ').forEach(x => { if (x) ws.add(x); });
        (Array.isArray(A.intents) ? A.intents : []).forEach(it => (it && Array.isArray(it.words) ? it.words : []).forEach(add));
        (Array.isArray(A.buyWords) ? A.buyWords : []).forEach(add);
        (Array.isArray(ask.intents) ? ask.intents : []).forEach(add);
        cache._stop = ws;
        return ws;
    }
    function fuzzyHero(f, ask) {
        const stop = stopWords();
        const toks = f.split(' ').filter(Boolean);
        const cands = [];
        for (let i = 0; i < toks.length; i++) {
            if (!stop.has(toks[i])) cands.push(toks[i]);
            if (i + 1 < toks.length && !stop.has(toks[i]) && !stop.has(toks[i + 1])) cands.push(toks[i] + toks[i + 1]);
        }
        const H = heroes();
        const keys = H.list.map(h => ({ key: h.key, c: fold(h.name).replace(/ /g, '') }));
        let best = null;
        for (const w of cands) {
            if (w.length < 4) continue;
            const max = w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0;
            for (const k of keys) {
                const d = max ? lev(w, k.c, max) : (w === k.c ? 0 : 1);
                if (d <= max && (!best || d < best.d || (d === best.d && w.length > best.w.length))) best = { key: k.key, d, w };
            }
            const pre = keys.filter(k => k.c.startsWith(w));
            if (!best && w.length >= 5 && pre.length === 1) best = { key: pre[0].key, d: 1, w }; // "morph", "invoke" (≥ 5 chữ: tránh từ Việt như "chao")
        }
        if (!best) return null;
        const i = (' ' + f + ' ').indexOf(' ' + best.w.slice(0, 3));
        return { f: best.w, key: best.key, i: Math.max(0, i), fuzzy: true };
    }
    function parse(text) {
        const ask = (rules().ask && typeof rules().ask === 'object') ? rules().ask : {};
        const f = fold(String(text || '').slice(0, num(ask.maxChars, 160)));
        const pad = ' ' + f + ' ';
        const H = heroes();
        // tên dài khớp trước (vd "void spirit" trước "void"); vị trí khớp đầu tiên của tên đó
        let hit = null;
        for (const n of names(ask)) {
            const i = word(pad, n.f);
            if (i >= 0 && (!hit || n.f.length > hit.f.length)) { hit = { ...n, i }; break; }
        }
        if (!hit) hit = fuzzyHero(f, ask);
        const intents = Array.isArray(ask.intents) ? ask.intents.map(fold).filter(Boolean) : [];
        const counter = intents.some(x => word(pad, x) >= 0);
        const rest = hit ? (hit.fuzzy ? f.split(' ').filter(x => !hit.f.includes(x)).join(' ') : (pad.slice(0, hit.i) + ' ' + pad.slice(hit.i + hit.f.length + 1)).trim()) : f;
        const h = hit && H.byKey[hit.key];
        return { hero: h ? h.key : null, name: h ? h.name : '', intent: counter ? 'counter' : 'none', only: !!h && rest === '' };
    }

    function counters(h, bracket, r) {
        const b = BRACKETS.includes(bracket) ? bracket : 'LEGEND_ANCIENT';
        const m = get('crawl/matchups/ranked_' + b + '.json');
        const row = m && m.vs && m.vs[String(h.id)];
        if (!row) return [];
        const minGames = num(r.minGames, 300);
        const H = heroes();
        const out = [];
        Object.keys(row).forEach(id => {
            const x = row[id];
            const e = H.byId[id];
            const adv = num(x && x.advantage, NaN);
            const games = num(x && x.matches, 0);
            if (!e || !(games >= minGames) || !(adv < 0)) return;
            out.push({ key: e.key, name: e.name, pct: Math.round(-adv * 1000) / 10, games });
        });
        out.sort((a, b2) => b2.pct - a.pct || b2.games - a.games);
        return out.slice(0, num(r.maxCounters, 3));
    }

    function weak(h, r) {
        const k = get('coach/knowledge_v2/' + h.key + '.json');
        const tags = get('coach/data_v2/tags.json') || {};
        const labels = tags.vuln || {};
        const list = (k && Array.isArray(k.vulns)) ? k.vulns.slice() : [];
        list.sort((a, b) => num(b && b.sev, 0) - num(a && a.sev, 0));
        const max = num(r.whyChars, 110);
        return list.slice(0, num(r.maxWeak, 3)).map(v => {
            const tag = String((v && v.t) || '').replace(/^vuln:/, '');
            let why = String((v && v.why) || '').trim();
            if (why.length > max) why = why.slice(0, max).replace(/\s+\S*$/, '') + '…';
            return { tag, label: labels[tag] || tag, why };
        }).filter(v => v.tag);
    }

    function counterItems(ws, r) {
        const tags = get('coach/data_v2/tags.json') || {};
        const by = tags.counters || {};
        const [lo, hi] = Array.isArray(r.itemCost) ? r.itemCost : [1000, 6500];
        const all = Object.values(items()).filter(it => it && it.name && num(it.cost, 0) >= lo && num(it.cost, 0) <= hi);
        const out = [], seen = new Set();
        const prefer = (r.prefer && typeof r.prefer === 'object') ? r.prefer : {};
        const itemsBy = items();
        for (const w of ws) {
            const caps = by[w.tag] || [];
            const pk = (Array.isArray(prefer[w.tag]) ? prefer[w.tag] : []).find(k => itemsBy[k] && itemsBy[k].name && !seen.has(k));
            if (pk) {
                seen.add(pk); out.push({ key: pk, name: itemsBy[pk].name, label: w.label });
                if (out.length >= num(r.maxItems, 3)) break;
                continue;
            }
            let best = null;
            all.forEach(it => {
                if (seen.has(it.key)) return;
                const ts = (it.tags || []).map(x => String((x && x.t) || ''));
                const rank = caps.findIndex(c => ts.includes('cap:' + c));
                if (rank < 0) return;
                const score = rank * 10000 + num(it.cost, 0);
                if (!best || score < best.score) best = { it, score };
            });
            if (best) { seen.add(best.it.key); out.push({ key: best.it.key, name: best.it.name, label: w.label }); }
            if (out.length >= num(r.maxItems, 3)) break;
        }
        return out;
    }

    function facts(a) {
        const r = rules();
        const lang = a.lang === 'en' ? 'en' : 'vi';
        if (typeof a.hero === 'string' && /^focus[:?]/.test(a.hero)) return setFocus(a.hero[5] === '?' ? '?' : a.hero.slice(6), lang);
        if (typeof a.hero === 'string' && /^ask:/.test(a.hero)) {
            const f = S.asks[a.hero.slice(4)];
            return f ? Object.assign({ ok: true }, f) : { ok: false, error: { code: 'ask_expired' } };
        }
        if (typeof a.hero === 'string') S.pending = null; // câu hỏi thường: không phải trả lời cho chế độ tập trung
        const key = String(a.hero || '').replace(/^npc_dota_hero_/, '');
        let h = heroes().byKey[key];
        if (!h) {
            // ô hỏi gửi nguyên câu: tìm hero + ý "khắc chế"
            const p = parse(a.hero);
            if (!p.hero) return { ok: false, error: { code: 'no_hero' } };
            if (p.intent !== 'counter' && !p.only) return { ok: false, error: { code: 'not_counter', hero: p.hero, name: p.name } };
            h = heroes().byKey[p.hero];
        }
        if (!h) return { ok: false, error: 'hero_unknown' };
        const cs = counters(h, a.bracket, r);
        const ws = weak(h, r);
        const its = counterItems(ws, r);
        const or = t('or');
        const lines = [t('f.target', { hero: h.name })];
        lines.push(cs.length
            ? t('f.counters', { hero: h.name, list: cs.map(c => t('f.counter_one', { name: c.name, pct: c.pct, games: c.games })).join(', ') })
            : t('f.no_counters', { hero: h.name }));
        if (ws.length) lines.push(t('f.weak', { hero: h.name, list: ws.map(w => (w.why ? t('f.weak_one', { label: w.label, why: w.why }) : w.label)).join('; ') }));
        if (its.length) lines.push(t('f.items', { list: its.map(i => t('f.item_one', { name: i.name, cap: i.label })).join(', ') }));
        // câu mẫu khi không có model / model trả lời sai
        const template = [];
        if (cs.length) template.push(t('t.pick', { hero: h.name, list: cs.map(c => c.name).join(', ').replace(/, ([^,]*)$/, or + '$1') }));
        if (ws.length) template.push(t('t.weak', { hero: h.name, list: ws.map(w => w.label).join(', ') }));
        if (its.length) template.push(t('t.items', { list: its.map(i => i.name).join(', ') }));
        if (!template.length) template.push(t('t.none', { hero: h.name }));
        const text = lines.join('\n');
        const allowed = catalog().filter(n => has(text, n));
        const sys = (r.system && r.system[lang]) || '';
        const q = String((r.question && r.question[lang]) || '{hero}').replace('{hero}', h.name);
        const user = (lang === 'en' ? 'FACTS:\n' : 'DỮ KIỆN:\n') + text + '\n' + (lang === 'en' ? 'QUESTION: ' : 'CÂU HỎI: ') + q + (r.noThink ? ' ' + r.noThink : '');
        return {
            ok: true, hero: h.key, name: h.name, lines, template, allowed, system: sys, user,
            maxTokens: num(r.maxTokens, 200), temperature: num(r.temperature, 0.2),
            hasData: cs.length > 0 || ws.length > 0,
        };
    }

    // Kiểm câu trả lời của model: chỉ nhận khi KHÔNG nhắc hero / đồ ngoài dữ kiện, đúng ngôn ngữ, có nội dung.
    function guard(a) {
        const r = rules();
        const lang = a.lang === 'en' ? 'en' : 'vi';
        const template = Array.isArray(a.template) ? a.template.filter(x => typeof x === 'string').slice(0, 6) : [];
        const fail = reason => ({ lines: template, source: 'template', reason });
        let s = typeof a.answer === 'string' ? a.answer : '';
        s = s.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '').trim();
        // suy nghĩ KHÔNG có thẻ (model nhỏ hay "nghĩ thành tiếng"): bỏ dòng kiểu "Okay, the user…", "Let me…", "[Name]"
        if (!s) return fail('empty');
        s = s.split(/\n+/).filter(l => !META.test(l) && !PLACEHOLDER.test(l)).join('\n').trim();
        if (!s) return fail('meta');
        if (META.test(s) || PLACEHOLDER.test(s)) return fail('meta');
        if (CJK.test(s)) return fail('lang');
        if (lang === 'vi' && (s.match(VN) || []).length < num(r.minVnMarks, 4)) return fail('lang');
        const allowed = new Set((Array.isArray(a.allowed) ? a.allowed : []).map(x => String(x).toLowerCase()));
        // bỏ tên được phép trước (dài trước) rồi mới tìm tên lạ: "Monkey King Bar" không bị nhận nhầm là hero "Monkey King"
        let rest = s;
        Array.from(allowed).sort((x, y) => y.length - x.length).forEach(n => {
            if (n.length >= 2) rest = rest.replace(new RegExp('(^|[^\\p{L}\\p{N}])' + esc(n) + '(?![\\p{L}\\p{N}])', 'giu'), '$1 ');
        });
        const extra = catalog().filter(n => !allowed.has(n.toLowerCase()) && has(rest, n));
        if (extra.length) return fail('names:' + extra.slice(0, 3).join(','));
        const maxW = num(r.maxWords, 40);
        const lines = [];
        s.split(/\n+/).forEach(raw => {
            let x = raw.trim().replace(/^([-*•·#>]|\d{1,2}[.)])+\s*/, '').replace(/\*\*|`/g, '').trim();
            if (!x) return;
            const w = x.split(/\s+/);
            if (w.length > maxW) x = w.slice(0, maxW).join(' ') + '…';
            lines.push(x);
        });
        if (!lines.length) return fail('empty');
        return { lines: lines.slice(0, num(r.maxLines, 4)), source: 'ai', full: lines.join('\n') };
    }


    // ======================= TẬP TRUNG KHẮC CHẾ 1 HERO (tip trong trận) =======================
    // Dữ liệu của CHÍNH người chơi lấy từ GSI (hero, túi đồ, vàng, máu, vị trí, đội) — không bao giờ thông tin ẩn của địch.
    const FR0 = () => (rules().focus && typeof rules().focus === 'object') ? rules().focus : {};
    // luật nhắc lúc chờ theo CHẾ ĐỘ (assist.modes.<chế độ>.tips ghi đè focus: turbo hồi sinh / vàng nhanh → chờ ngắn hơn)
    const FR = () => {
        const base = FR0();
        if (!X) return base;
        const mt = X.prof(X.modeNow().kind).tips;
        return (mt && typeof mt === 'object') ? Object.assign({}, base, mt) : base;
    };
    const S = {
        mid: '', clock: null, my: null,     // my: { hero, team, alive, resp, hp, x, y, gold, items:[..] }
        hpHist: [],                          // [{c, hp}] máu theo giây (nhận ra đang đánh)
        focus: null,                         // { key, name, mid }
        pending: null,                       // { key, tpl } chờ câu trả lời model (guard)
        ai: [],                              // dòng tip từ model (đã cắt)
        base: [],                            // dòng tip tính tất định (điểm yếu / đã có / còn thiếu)
        qi: 0, done: -1,                     // vị trí trong hàng chờ; lúc hết hàng (đồng hồ trận)
        last: -1e9, lastBuy: -1e9,           // lần tip gần nhất (đồng hồ trận)
        lastNext: null,                      // dòng món kế đã nhắc gần nhất { key: món:mức, item }
        deadTip: false, inBase: false, baseTip: false, buy: false, itemsSig: '',
        map: null, seenAt: 0,                // map GSI (tên / customgamename / matchid) + lúc nhận GSI gần nhất (chế độ)
        ctx: {},                             // ngữ cảnh do giao diện gửi (settings.mode / role / bracket / vị trí)
        extra: [],                           // dòng trả lời dài của trợ lý chờ nhắc lúc rảnh (1 lần mỗi dòng)
        asks: {}, askN: 0,                   // dữ kiện câu hỏi của trợ lý chờ model diễn đạt (mã -> dữ kiện)
    };
    const resetMatch = () => {
        S.focus = null; S.pending = null; S.ai = []; S.base = []; S.qi = 0; S.done = -1;
        S.last = -1e9; S.lastBuy = -1e9; S.lastNext = null; S.deadTip = false; S.inBase = false; S.baseTip = false; S.buy = false; S.hpHist = []; S.itemsSig = '';
        S.extra = [];
    };

    // ---------- dữ liệu đồ (giá, công thức) + hero ----------
    function game() {
        if (cache._game !== undefined) return cache._game;
        const cur = get('game/current.json');
        const dir = cur && (typeof cur.dir === 'string' || typeof cur.dir === 'number') ? String(cur.dir) : '';
        cache._game = /^[A-Za-z0-9_.-]+$/.test(dir) ? (get('game/' + dir + '/items.json') || null) : null;
        return cache._game;
    }
    const costOf = k => {
        const it = items()[k];
        if (it && num(it.cost, 0) > 0) return it.cost;
        const g = game() && game()['item_' + k];
        return g ? num(Number(g.ItemCost), 0) : 0;
    };
    const pretty = k => String(k).split('_').map((w, i) => (i > 0 && ['of', 'the'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
    const itemName = k => (items()[k] && items()[k].name) || pretty(k);
    // thành phần trực tiếp (bản công thức đầu tiên) + công thức (nếu tốn tiền)
    function parts(k) {
        const g = game();
        const r = g && g['item_recipe_' + k];
        if (!r || !r.ItemRequirements) return [];
        const first = r.ItemRequirements['01'] || Object.values(r.ItemRequirements)[0];
        const out = String(first || '').split(';').map(x => x.trim().replace(/^item_/, '').replace(/\*$/, '')).filter(Boolean);
        if (num(Number(r.ItemCost), 0) > 0) out.push('recipe_' + k);
        return out;
    }
    // Giá trị thành phần ĐÃ CÓ của 1 món (đệ quy, mỗi món trong túi chỉ tính 1 lần)
    function ownedValue(k, bag) {
        let v = 0;
        for (const p of parts(k)) {
            const i = bag.indexOf(p);
            if (i >= 0) { bag.splice(i, 1); v += p.startsWith('recipe_') ? num(Number(((game() || {})['item_' + p] || {}).ItemCost), 0) : costOf(p); }
            else if (!p.startsWith('recipe_')) v += ownedValue(p, bag);
        }
        return v;
    }
    // còn thiếu bao nhiêu vàng để có món k (đã trừ thành phần đang có + vàng đang có)
    function goldLeft(k, owned, gold) {
        const cost = costOf(k);
        if (!cost) return null;
        return Math.max(0, Math.round(cost - ownedValue(k, owned.slice()) - num(gold, 0)));
    }
    const know = key => get('coach/knowledge_v2/' + key + '.json');
    function implied(tagsList) {
        const imp = (get('coach/data_v2/tags.json') || {}).implies || {};
        const out = new Set(tagsList);
        tagsList.forEach(t => { const m = /^cap:(.+)$/.exec(t); if (m && Array.isArray(imp[m[1]])) imp[m[1]].forEach(x => out.add('cap:' + x)); });
        return out;
    }
    // khả năng của hero mình: tag -> tên skill đầu tiên có tag đó
    function myCaps(key) {
        const k = know(key);
        const by = {};
        ((k && k.abilities) || []).forEach(a => {
            const ts = implied(((a && a.tags) || []).map(x => String((x && x.t) || '')));
            ts.forEach(t => { if (!by[t]) by[t] = a.name; });
        });
        return by;
    }
    function itemCaps(k) {
        const it = items()[k];
        return implied(((it && it.tags) || []).map(x => String((x && x.t) || '')));
    }
    // build thường của hero mình: vị trí có nhiều trận nhất → core (+ tình huống)
    function myBuild(key) {
        const b = get('knowledge/builds/' + key + '.json');
        const ps = (b && b.positions && typeof b.positions === 'object') ? b.positions : {};
        let best = null;
        Object.keys(ps).forEach(p => { const x = ps[p]; if (x && (!best || num(x.sample, 0) > num(best.x.sample, 0))) best = { p, x }; });
        if (!best) return { pos: null, list: [] };
        const list = [].concat(Array.isArray(best.x.core) ? best.x.core : [], Array.isArray(best.x.situational) ? best.x.situational : []);
        return { pos: best.p, list: list.filter(okKey) };
    }

    // ---------- NHU CẦU: địch yếu gì → mình đã có gì (skill / đồ) / còn thiếu gì (đồ bù) ----------
    // need: { id, label, act, sev, have: {kind:'skill'|'item', name, key?} | null, buy: [key..] }
    function needs(focusKey, myKey, owned) {
        const fr = FR(), r = rules();
        const K = know(focusKey);
        if (!K) return [];
        const tags = get('coach/data_v2/tags.json') || {};
        const counters = tags.counters || {};
        const prefer = (r.prefer && typeof r.prefer === 'object') ? r.prefer : {};
        const mine = myKey ? myCaps(myKey) : {};
        const ownCaps = owned.map(k => ({ k, caps: itemCaps(k) }));
        const out = [];
        const reach = (fr.reach && typeof fr.reach === 'object') ? fr.reach : {};
        const deps = (Array.isArray(K.deps) ? K.deps : []).map(String);
        if ((reach.enemyTags || []).some(t => deps.includes(t))) {
            out.push({ id: 'reach', sev: num(reach.sev, 3), caps: (reach.myTags || []).map(String), buy: (reach.items || []).filter(okKey) });
        }
        const vs = (Array.isArray(K.vulns) ? K.vulns.slice() : []).sort((a, b) => num(b && b.sev, 0) - num(a && a.sev, 0));
        for (const v of vs) {
            const id = String((v && v.t) || '').replace(/^vuln:/, '');
            const caps = (counters[id] || []).map(c => 'cap:' + c);
            if (!caps.length || out.some(n => n.id === id)) continue;
            out.push({ id, sev: num(v.sev, 1), caps, buy: (Array.isArray(prefer[id]) ? prefer[id] : []).filter(okKey), why: String(v.why || '') });
        }
        const all = Object.values(items());
        return out.slice(0, num(fr.maxNeeds, 4)).map(n => {
            let have = null;
            if (myKey) {
                const sk = n.caps.map(c => mine[c]).find(Boolean);
                if (sk) have = { kind: 'skill', name: sk };
            }
            if (!have) {
                const it = ownCaps.find(o => n.buy.includes(o.k) || n.caps.some(c => o.caps.has(c)));
                if (it) have = { kind: 'item', key: it.k, name: itemName(it.k) };
            }
            // món bù: món ưu tiên trong luật trước, không có thì món rẻ nhất có đúng khả năng
            let buy = n.buy.filter(k => costOf(k) > 0 && !owned.includes(k));
            if (!buy.length) {
                const [lo, hi] = Array.isArray(r.itemCost) ? r.itemCost : [1000, 6500];
                const c = all.filter(it => it && it.key && !owned.includes(it.key) && num(it.cost, 0) >= lo && num(it.cost, 0) <= hi
                    && (it.tags || []).some(x => n.caps.includes(String((x && x.t) || ''))))
                    .sort((a, b) => num(a.cost, 0) - num(b.cost, 0));
                buy = c.slice(0, 2).map(it => it.key);
            }
            return { id: n.id, sev: n.sev, why: n.why || '', act: t('act.' + n.id), have, buy: buy.slice(0, 2) };
        });
    }
    // 1–2 món nên mua tiếp: món bù của nhu cầu nặng nhất (ưu tiên món cũng có trong build thường), rồi món build kế
    function nextItems(ns, myKey, owned) {
        const b = myKey ? myBuild(myKey) : { list: [] };
        const gap = [];
        ns.filter(n => !n.have).forEach(n => n.buy.forEach(k => { if (!gap.includes(k)) gap.push(k); }));
        const out = [];
        const inBuild = gap.find(k => b.list.includes(k));
        if (inBuild) out.push({ key: inBuild, why: 'gap' });
        else if (gap.length) out.push({ key: gap[0], why: 'gap' });
        const inside = new Set();
        const walk = k => parts(k).forEach(p => { if (!inside.has(p)) { inside.add(p); walk(p); } });
        owned.forEach(walk); // thành phần của món đã có (vd Perseverance trong Battle Fury) không phải "món kế"
        const nb = b.list.find(k => !owned.includes(k) && !inside.has(k) && !out.some(o => o.key === k) && costOf(k) > 0 && items()[k]);
        if (nb) out.push({ key: nb, why: 'build' });
        return out.slice(0, 2);
    }
    // ---------- cắt câu thành dòng tip ngắn ----------
    function splitTips(text) {
        const fr = FR();
        const max = num(fr.tipChars, 70), min = num(fr.minChars, 12);
        const out = [];
        String(text || '').split(/\n+/).forEach(raw => {
            const x = raw.trim().replace(/^([-*•·#>]|\d{1,2}[.)])+\s*/, '').replace(/\*\*|`/g, '').trim();
            x.split(/(?<=[.!?;])\s+/).forEach(sen => {
                let s = sen.trim().replace(/[.;]+$/, '');
                if (!s) return;
                while (s.length > max) {
                    // ưu tiên cắt ở dấu phẩy / "và", rồi ở khoảng trắng
                    let cut = s.lastIndexOf(', ', max);
                    if (cut < min) cut = s.lastIndexOf(' ', max);
                    if (cut < min) break;
                    out.push(s.slice(0, cut).trim());
                    s = s.slice(cut + 1).trim();
                }
                if (s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
                if (s.length >= min) out.push(s.charAt(0).toUpperCase() + s.slice(1));
            });
        });
        return out;
    }
    const clip = s => { const max = num(FR().tipChars, 70); return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s; };

    function ownedNow() { return (S.my && Array.isArray(S.my.items)) ? S.my.items.slice() : []; }
    // dòng tip tất định cho hàng chờ (điểm yếu, đã có, còn thiếu) — dòng "món kế + vàng" tính lúc hiện
    function buildBase() {
        if (!S.focus) { S.base = []; return; }
        const f = S.focus, owned = ownedNow(), myKey = S.my && S.my.hero;
        const ns = needs(f.key, myKey, owned);
        const lines = [];
        ns.forEach(n => {
            if (n.have && n.have.kind === 'skill') lines.push({ k: 'have', text: clip(t('fx.have_skill', { skill: n.have.name, act: n.act, hero: f.name })) });
            else if (n.have) lines.push({ k: 'have', text: clip(t('fx.have_item', { item: n.have.name, act: n.act, hero: f.name })) });
            else if (n.buy.length) lines.push({ k: 'gap', text: clip(t('fx.gap', { act: n.act, hero: f.name, item: itemName(n.buy[0]) })) });
            else if (n.why) lines.push({ k: 'weak', text: clip(t('fx.weak', { hero: f.name, act: n.act })) });
        });
        S.base = lines;
    }
    // dòng "món kế" chỉ khi có ý mới: đủ vàng, món kế đổi, hoặc lần đầu còn thiếu <= buyNearGold (không nhắc "còn 3000 vàng" mỗi lần mua)
    function buyWorth() {
        const l = nextLine();
        if (!l) return null;
        const fr = FR();
        const prev = S.lastNext;
        const key = l.key + ':' + (l.left === 0 ? 'now' : l.left <= num(fr.buyNearGold, 800) ? 'near' : 'far');
        if (prev && prev.key === key) return null;
        if (prev && prev.item === l.key && l.left > num(fr.buyNearGold, 800)) return null;
        S.lastNext = { key, item: l.key };
        return l;
    }
    function nextLine() {
        if (!S.focus) return null;
        const owned = ownedNow(), myKey = S.my && S.my.hero;
        const ns = needs(S.focus.key, myKey, owned);
        const nx = nextItems(ns, myKey, owned);
        if (!nx.length) return null;
        const a = nx[0];
        const left = goldLeft(a.key, owned, S.my ? S.my.gold : 0);
        const name = itemName(a.key);
        if (left == null) return null;
        const head = left === 0 ? t('fx.next_now', { item: name }) : t('fx.next_gold', { item: name, gold: left });
        const tail = nx[1] ? t('fx.then', { item: itemName(nx[1].key) }) : '';
        const both = head + tail;
        return { k: 'next', key: a.key, left, text: both.length <= num(FR().tipChars, 70) ? both : clip(head) };
    }
    // hàng chờ = dòng của model (nếu có) + dòng tất định; dòng model nói "mua X" mà X đã có thì bỏ
    function queue() {
        const owned = ownedNow().map(itemName).map(s => s.toLowerCase());
        const ai = S.ai.filter(l => !owned.some(n => n.length >= 4 && l.toLowerCase().includes(n) && /mua|buy|lên|len /i.test(l)));
        const seen = new Set();
        return ai.map(text => ({ k: 'ai', text })).concat(S.base).filter(x => { const s = x.text.toLowerCase(); if (seen.has(s)) return false; seen.add(s); return true; });
    }

    // ---------- chọn hero tập trung (qua facts — dùng lại aicounter:ask, không cần hàm host mới) ----------
    function setFocus(text, lang) {
        const q = String(text || '').trim();
        if (q === '?') return { ok: false, error: { code: 'focus_state', hero: S.focus ? S.focus.key : null, name: S.focus ? S.focus.name : '' } };
        if (!q) { resetMatch(); return { ok: false, error: { code: 'focus_cleared' } }; }
        const key = q.replace(/^npc_dota_hero_/, '');
        let h = heroes().byKey[key];
        if (!h) { const p = parse(q); h = p.hero ? heroes().byKey[p.hero] : null; }
        if (!h) return { ok: false, error: { code: 'no_hero' } };
        S.focus = { key: h.key, name: h.name, mid: S.mid };
        S.ai = []; S.qi = 0; S.done = -1;
        buildBase();
        return focusFacts(lang);
    }
    // dữ kiện cho model (chế độ tập trung): hero mình + đồ đang có liên quan + điểm yếu địch + còn thiếu + món nên mua
    function focusFacts(lang) {
        const r = rules(), fr = FR();
        lang = lang === 'en' ? 'en' : 'vi';
        const f = S.focus, owned = ownedNow(), myKey = S.my && S.my.hero;
        const me = myKey && heroes().byKey[myKey];
        const ns = needs(f.key, myKey, owned);
        const nx = nextItems(ns, myKey, owned);
        const lines = [];
        if (me) lines.push(t('ff.me', { hero: me.name, pos: myBuild(myKey).pos || '?' }));
        lines.push(t('ff.target', { hero: f.name }));
        const weak = weak2(f.key);
        if (weak.length) lines.push(t('ff.weak', { hero: f.name, list: weak.join('; ') }));
        const has = ns.filter(n => n.have);
        if (has.length) lines.push(t('ff.has', { list: has.map(n => t('ff.has_one', { name: n.have.name, act: n.act })).join('; ') }));
        const gaps = ns.filter(n => !n.have && n.buy.length);
        if (gaps.length) lines.push(t('ff.gaps', { list: gaps.map(n => t('ff.gap_one', { act: n.act, items: n.buy.map(itemName).join(t('or')) })).join('; ') }));
        if (nx.length) lines.push(t('ff.next', { list: nx.map(x => { const g = goldLeft(x.key, owned, S.my ? S.my.gold : 0); return g ? t('ff.next_gold', { item: itemName(x.key), gold: g }) : itemName(x.key); }).join(', ') }));
        // tên được phép nhắc: hero mình + hero địch + đúng các món ứng viên (đã có liên quan / món bù / món kế)
        const allowed = [f.name];
        if (me) allowed.push(me.name);
        has.forEach(n => { if (n.have.kind === 'item') allowed.push(n.have.name); });
        gaps.forEach(n => n.buy.forEach(k => allowed.push(itemName(k))));
        nx.forEach(x => allowed.push(itemName(x.key)));
        const tpl = S.base.map(x => x.text);
        const nl = nextLine();
        if (nl) tpl.push(nl.text);
        if (!tpl.length) tpl.push(t('t.none', { hero: f.name }));
        S.pending = { key: f.key, tpl: JSON.stringify(tpl.slice(0, 6)) };
        const sys = (fr.system && fr.system[lang]) || (r.system && r.system[lang]) || '';
        const q = String((fr.question && fr.question[lang]) || '{hero}').replace('{hero}', f.name);
        const text = lines.join('\n');
        const user = (lang === 'en' ? 'FACTS:\n' : 'DỮ KIỆN:\n') + text + '\n' + (lang === 'en' ? 'QUESTION: ' : 'CÂU HỎI: ') + q + (r.noThink ? ' ' + r.noThink : '');
        return { ok: true, focus: true, hero: f.key, name: f.name, lines, template: tpl.slice(0, 6), allowed: Array.from(new Set(allowed)), system: sys, user,
            maxTokens: num(fr.maxTokens, 180), temperature: num(r.temperature, 0.2), hasData: ns.length > 0 };
    }
    function weak2(key) {
        const h = heroes().byKey[key];
        return h ? weak(h, rules()).map(w => w.label) : [];
    }
    // guard thấy câu trả lời của model cho lần chọn hero tập trung → cắt thành dòng tip, đưa vào hàng chờ
    function takeAnswer(a, g) {
        if (!S.pending || !S.focus || S.pending.key !== S.focus.key) return;
        const tpl = JSON.stringify((Array.isArray(a.template) ? a.template : []).filter(x => typeof x === 'string').slice(0, 6));
        if (tpl !== S.pending.tpl) return;
        S.pending = null;
        if (g.source !== 'ai') return;
        S.ai = splitTips(g.full || g.lines.join('\n')).slice(0, num(FR().maxAiTips, 5));
        S.qi = 0; S.done = -1;
    }

    // ---------- GSI của CHÍNH người chơi ----------
    function readGsi(gs) {
        const map = (gs && gs.map) || {}, hero = (gs && gs.hero) || {}, player = (gs && gs.player) || {};
        const mid = String(map.matchid || '');
        if (mid && mid !== '0' && mid !== S.mid) {
            if (S.focus && S.focus.mid && S.focus.mid !== mid) resetMatch();
            S.mid = mid;
            if (S.focus && !S.focus.mid) S.focus.mid = mid;
        }
        S.clock = typeof map.clock_time === 'number' ? map.clock_time : S.clock;
        S.map = { name: String(map.name || ''), custom: String(map.customgamename || ''), matchid: String(map.matchid || ''), mode: String(map.game_mode || ''), state: String(map.game_state || '') };
        S.seenAt = host.now();
        const its = [];
        const bag = (gs && gs.items) || {};
        Object.keys(bag).forEach(k => {
            if (!/^(slot|stash|neutral|teleport)/.test(k)) return;
            const n = bag[k] && bag[k].name;
            if (typeof n === 'string' && n !== 'empty') its.push(n.replace(/^item_/, ''));
        });
        its.sort();
        S.my = {
            hero: String(hero.name || '').replace(/^npc_dota_hero_/, ''),
            team: String(player.team_name || ''),
            alive: hero.alive !== false,
            resp: num(hero.respawn_seconds, 0),
            hp: num(hero.health_percent, 100),
            x: num(hero.xpos, NaN), y: num(hero.ypos, NaN),
            gold: num(player.gold, 0),
            level: num(hero.level, 0) || null,
            items: its,
        };
        const sig = its.join(',');
        const changed = sig !== S.itemsSig;
        S.itemsSig = sig;
        if (S.clock != null) {
            S.hpHist.push({ c: S.clock, hp: S.my.hp });
            const keep = num((FR().fight || {}).recentSec, 4) + 2;
            S.hpHist = S.hpHist.filter(x => S.clock - x.c <= keep && x.c <= S.clock);
        }
        return changed;
    }
    function fighting() {
        const fg = FR().fight || {};
        if (!S.my) return false;
        if (S.my.hp < num(fg.hpPct, 35)) return true;
        const rec = S.hpHist.filter(x => S.clock - x.c <= num(fg.recentSec, 4));
        const top = rec.reduce((m, x) => Math.max(m, x.hp), S.my.hp);
        return top - S.my.hp >= num(fg.dropPct, 6);
    }
    function atBase() {
        const fo = FR().fountain || {};
        const p = S.my && (S.my.team === 'dire' ? fo.dire : S.my.team === 'radiant' ? fo.radiant : null);
        if (!Array.isArray(p) || !isFinite(S.my.x) || !isFinite(S.my.y)) return false;
        return Math.hypot(S.my.x - p[0], S.my.y - p[1]) <= num(fo.radius, 1500);
    }
    function nextQueued() {
        const q = queue();
        if (!q.length) return null;
        if (S.qi >= q.length) {
            if (S.done < 0) S.done = S.clock;
            if (S.clock - S.done < num(FR().cycleCooldownSec, 180)) return null;
            S.qi = 0; S.done = -1;
        }
        return q[S.qi++];
    }
    // 1 khoảnh khắc chờ → tối đa 1 tip
    // dòng trả lời dài của trợ lý: nhắc 1 lần, trước hàng chờ khắc chế
    const takeExtra = () => (S.extra.length ? { k: 'ask', text: S.extra.shift() } : null);
    function moment(settings) {
        if ((!S.focus && !S.extra.length) || !S.my || S.clock == null || settings.tips === false) return null;
        const fr = FR();
        if (fr.off === true) return null; // Hero Demo: không có lúc "chờ" — trợ lý trả lời ngay trong khung
        const since = S.clock - S.last;
        let pick = null, why = '';
        if (!S.my.alive) {
            S.inBase = false; S.buy = false;
            if (!S.deadTip && S.my.resp >= num(fr.deadMinRespawn, 6) && since >= num(fr.deadGapSec, 20)) {
                S.deadTip = true; why = 'dead';
                pick = takeExtra() || (S.focus ? nextQueued() || buyWorth() : null);
            }
            return pick && { line: pick, why };
        }
        S.deadTip = false;
        const base = atBase();
        if (!base) { S.inBase = false; S.baseTip = false; }
        if (fighting()) { S.buy = false; return null; }
        if (S.buy) {
            S.buy = false;
            if (S.focus && S.clock >= num(fr.buyMinClock, 30) && S.clock - S.lastBuy >= num(fr.buyCooldownSec, 25) && since >= num(fr.buyGapSec, 15)) { pick = buyWorth(); why = 'buy'; }
            if (pick) S.lastBuy = S.clock;
        } else if (base && !S.baseTip && since >= num(fr.cooldownSec, 60)) {
            S.baseTip = true; why = 'base';
            pick = takeExtra() || (S.focus ? nextQueued() : null);
        }
        S.inBase = base;
        return pick && { line: pick, why };
    }
    function onEvent(a) {
        const type = String(a.type || '');
        const st = (a.settings && typeof a.settings === 'object') ? a.settings : {};
        if (type === 'matchEnd') { resetMatch(); S.mid = ''; S.my = null; return {}; } // hết trận: hero của trận cũ không còn là "hero của mình"
        if (type === 'itemBought') { if (S.focus) S.buy = true; return {}; }
        if (type !== 'gsi') return {};
        const changed = readGsi(a.data);
        if (!S.focus && !S.extra.length) return {};
        if (changed && S.focus) buildBase();
        const m = moment(st);
        if (!m) return {};
        S.last = S.clock;
        const tip = { id: 'focus-' + m.why, text: m.line.text, priority: 1, ttl: num(FR().ttl, 9000) };
        if (st.voice === true) tip.say = m.line.text;
        return { tips: [tip] };
    }

    // ---------------- TRỢ LÝ (assist.js) ----------------
    const X = AS ? AS.create({
        get, rules, t, heroes, items, itemName, costOf, goldLeft, parts, needs, S,
        weak: (h, r) => weak(h, r), counters: (h, b, r) => counters(h, b, r), counterItems: (ws, r) => counterItems(ws, r),
        parse: q => parse(q), game: () => game(), now: () => host.now(),
        gameHeroes: () => { const cur = get('game/current.json'); const d = cur && /^[A-Za-z0-9_.-]+$/.test(String(cur.dir || '')) ? String(cur.dir) : ''; return d ? get('game/' + d + '/heroes.json') : null; },
        abilities: () => { const cur = get('game/current.json'); const d = cur && /^[A-Za-z0-9_.-]+$/.test(String(cur.dir || '')) ? String(cur.dir) : ''; return d ? get('game/' + d + '/abilities.json') : null; },
        eventId: () => { const m = X ? X.modeNow() : null; return (m && m.event) || String((rules().assist || {}).defaultEvent || 'midway'); },
    }) : null;
    // câu trả lời có cấu trúc → dữ kiện cho model (chỉ ý có model:true), giữ theo mã để aicounter:ask "ask:<mã>" lấy
    function prepModel(r, lang) {
        if (!r || !r.model || !r.lines || !r.lines.length) return;
        const rr = rules(), A = rr.assist || {};
        const text = r.lines.join('\n') + (r.rows || []).map(x => '\n' + (x.label ? x.label + ': ' : '') + x.icons.map(i => i.name).join(', ')).join('');
        const allowed = catalog().filter(n => has(text, n));
        const sys = (A.system && A.system[lang]) || (rr.system && rr.system[lang]) || '';
        const q = String(r.question || r.title || '');
        const user = (lang === 'en' ? 'FACTS:\n' : 'DỮ KIỆN:\n') + text + '\n' + (lang === 'en' ? 'QUESTION: ' : 'CÂU HỎI: ') + q + (rr.noThink ? ' ' + rr.noThink : '');
        const id = String(++S.askN);
        S.asks[id] = { hero: r.hero || '', name: r.name || '', lines: r.lines.slice(), template: r.lines.slice(0, 4), allowed, system: sys, user,
            maxTokens: num(A.maxTokens, 160), temperature: num(rr.temperature, 0.2), hasData: true };
        Object.keys(S.asks).filter(k => Number(k) <= S.askN - 20).forEach(k => delete S.asks[k]);
        r.modelToken = 'ask:' + id;
    }
    function assistAsk(a) {
        if (!X) return { ok: false, error: 'no_assist' };
        const lang = a.lang === 'en' ? 'en' : 'vi';
        const r = X.ask(a);
        prepModel(r, lang);
        // khung trong trận chỉ hiện vài dòng: phần còn lại thành dòng tip lúc chờ (trận thật, không phải Hero Demo)
        const cardLines = num((rules().assist || {}).cardLines, 3);
        if (a.queue === true && r.lines.length > cardLines && r.mode && r.mode.live && r.mode.kind !== 'demo' && !['scepter', 'shard', 'overview'].includes(r.intent)) {
            r.lines.slice(cardLines).forEach(l => { if (!S.extra.includes(l) && S.extra.length < 6) S.extra.push(l); });
            r.queued = r.lines.length - cardLines;
        }
        delete r.model;
        return r;
    }

    return {
        api: 2,
        init(h) { host = h; },
        handle(method, a) {
            a = (a && typeof a === 'object') ? a : {};
            switch (method) {
                case 'facts': return facts(a);
                case 'guard': { const g = guard(a); takeAnswer(a, g); delete g.full; return g; }
                case 'parse': return parse(a.text);
                case 'event': return onEvent(a);
                case 'goldLeft': return { left: goldLeft(String(a.item || ''), Array.isArray(a.items) ? a.items.map(String) : [], num(a.gold, 0)) };
                case 'ask': return assistAsk(a);
                case 'context': return X ? X.context(a) : { ok: false };
                case 'setCtx': return X ? X.setCtx(a) : { ok: false };
                case 'pool': return X ? X.pool(a) : { ok: false };
                case 'skills': return X ? X.skills(a) : { ok: false };
                case 'focusState': return { focus: S.focus, queue: queue().map(x => x.text), next: nextLine(), my: S.my, needs: S.focus ? needs(S.focus.key, S.my && S.my.hero, ownedNow()) : [] };
                default: throw new Error('method:' + method);
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
