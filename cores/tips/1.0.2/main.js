// CORE "tips" — điểm vào. Host gọi handle(method, args) (docs/CORE-API.md):
//   load {hero?}                 đọc bộ luật qua host.data / host.list (+ tip riêng của hero)
//   step {gsi, ctx}              1 nhịp GSI -> { fired, blocked, invis }
//   reset                        đầu trận mới (giữ bộ luật)
//   noteExternal {id, clock}     thông báo ngoài bộ luật (vd "Rút lui!") để luật có mutex nhường
//   firedWithin {id, secs, clock}
//   status {settings, route}     cho Cài đặt → Tip
//   hubTips {settings, route}    tooltip icon hub (null khi chưa có luật)
(function (G) {
'use strict';
const E = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./engine.js') : G.__dc.mods.engine;

// create(): 1 bản core có trạng thái riêng (app: 1 bản / context QuickJS; test node: nhiều bản)
function create() {
let host = null;
let set = new E.RuleSet([], new E.Traits(null));
let eng = new E.Engine(set);
let heroKey = '';


function loadRules(hero) {
    const traits = new E.Traits(host.data('knowledge/hero-traits.json'));
    const docs = [];
    for (const f of host.list('knowledge/tips/rules')) {
        const d = host.data('knowledge/tips/rules/' + f);
        docs.push([f, d && typeof d === 'object' ? d : { schema: 1, rules: [], __bad: true }]);
    }
    const rs = new E.RuleSet(docs, traits);
    rs.survival = E.parseSurvival(host.data('knowledge/rules/survival-items.json'));
    docs.filter(d => d[1].__bad).forEach(([n]) => rs.unknown.push({ file: n, why: 'json' }));
    if (safeKey(hero)) {
        // tip riêng của hero: knowledge/tips/<key>.json (gói knowledge) hoặc gói lazy tips-hero-<key-gạch>
        const doc = host.data('knowledge/tips/' + hero + '.json') || host.lazy('tips-hero-' + hero.replace(/_/g, '-'), 'tips/' + hero + '.json');
        if (doc) rs.addHeroTips(hero, doc);
    }
    return rs;
}

function prefs(a) {
    return E.prefsFromSettings((a && a.settings) || {}, (a && a.route) || 'left', host.data('knowledge/rules/tips-engine.json'));
}

// tick từ GSI thô + bối cảnh do host biết (hero, đội hình, chế độ, skill nên cộng, món kế)
function tickOf(gsi, ctx) {
    const t = E.tickFromGsi(gsi || {}, { demo: !!ctx.demo, mode: ctx.mode || '' });
    t.myHero = ctx.myHero || '';
    t.enemies = Array.isArray(ctx.enemies) ? ctx.enemies : [];
    t.allies = Array.isArray(ctx.allies) ? ctx.allies : [];
    t.laneEnemies = Array.isArray(ctx.laneEnemies) ? ctx.laneEnemies : [];
    t.skill = ctx.skill || null;
    t.nextItem = ctx.nextItem || null;
    return t;
}

return {
    api: 1,
    init(h) { host = h; },
    handle(method, a) {
        a = a || {};
        switch (method) {
            case 'load': {
                heroKey = safeKey(a.hero) ? a.hero : '';
                set = loadRules(heroKey);
                eng.setRules(set);
                return { rules: set.rules.length, unknown: set.unknown.length };
            }
            case 'step': {
                const ctx = a.ctx || {};
                const p = prefs(ctx);
                p.muted = !!ctx.muted;
                const t = tickOf(a.gsi, ctx);
                const fired = eng.step(t, p);
                const sel = { heroes: [], traits: ['invis'], min: 1 };
                return {
                    fired,
                    blocked: eng.takeBlocked(),
                    // địch tàng hình trong đội hình (dòng phụ "Riki? Rút về / rắc Dust" của Rút lui! — host)
                    invis: set.traits.matching(sel, t.enemies).map(k => set.traits.name(k)),
                };
            }
            case 'reset': eng.reset(); return true;
            case 'noteExternal': eng.noteExternal(String(a.id || ''), Number(a.clock) || 0); return true;
            case 'firedWithin': return eng.firedWithin(String(a.id || ''), Number(a.secs) || 0, Number(a.clock) || 0);
            case 'status': return E.status(set, eng, prefs(a));
            case 'hubTips': return set.rules.length ? E.hubTips(set, prefs(a)) : null;
            default: throw new Error('method:' + method);
        }
    },
};
}

const safeKey = k => typeof k === 'string' && /^[a-z0-9_]+$/.test(k);
if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
