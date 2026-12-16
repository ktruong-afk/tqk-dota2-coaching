// CORE "ai-counter" — "Cách khắc chế <hero>": dữ kiện tính TẤT ĐỊNH từ dữ liệu đã crawl, model AI cục bộ chỉ diễn đạt lại.
// Tách riêng khỏi các core khác: tắt core này (publish-core --disable ai-counter) là giao diện ẩn hẳn phần AI khắc chế.
//   facts {hero, bracket, lang}   -> { ok, hero, name, lines:[..], template:[..], allowed:[..], system, user, maxTokens, temperature }
//                                    | { ok:false, error }
//   guard {answer, allowed, template, lang} -> { lines:[..], source: 'ai' | 'template', reason? }
//   parse {text}                  -> { hero|null, name, intent: 'counter'|'none', only }  (ô hỏi: "khắc chế sniper", "counter PA"…)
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

// Bỏ dấu + chữ thường + chỉ giữ chữ / số (so khớp câu hỏi gõ không dấu, viết tắt)
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();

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
        const intents = Array.isArray(ask.intents) ? ask.intents.map(fold).filter(Boolean) : [];
        const counter = intents.some(x => word(pad, x) >= 0);
        const rest = hit ? (pad.slice(0, hit.i) + ' ' + pad.slice(hit.i + hit.f.length + 1)).trim() : f;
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
        if (!s) return fail('empty');
        if (CJK.test(s)) return fail('lang');
        if (lang === 'vi' && (s.match(VN) || []).length < num(r.minVnMarks, 4)) return fail('lang');
        const allowed = new Set((Array.isArray(a.allowed) ? a.allowed : []).map(x => String(x).toLowerCase()));
        const extra = catalog().filter(n => !allowed.has(n.toLowerCase()) && has(s, n));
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
        return { lines: lines.slice(0, num(r.maxLines, 4)), source: 'ai' };
    }

    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = (a && typeof a === 'object') ? a : {};
            switch (method) {
                case 'facts': return facts(a);
                case 'guard': return guard(a);
                case 'parse': return parse(a.text);
                default: throw new Error('method:' + method);
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
