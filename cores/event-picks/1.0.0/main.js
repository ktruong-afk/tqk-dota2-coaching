// CORE "event-picks" — điểm vào (docs/CORE-API.md):
//   rank {event, hero, ids, stage}  -> [{id, name, score|null, why, kind, best}]  (event: json event đang hoạt động, host đã kiểm)
//   rankWith {picks, overrides, hero, ids, stage}  hàm thuần (kiểm thử)
(function (G) {
'use strict';
const P = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./picks.js') : G.__dc.mods.picks;
const okRel = s => typeof s === 'string' && /^[A-Za-z0-9_.\/-]+\.json$/.test(s) && !s.includes('..');

function create() {
    let host = null;
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            const ids = Array.isArray(a.ids) ? a.ids.filter(x => typeof x === 'string') : [];
            const stage = typeof a.stage === 'string' ? a.stage : 'early';
            const hero = typeof a.hero === 'string' ? a.hero : '';
            switch (method) {
                case 'rank': {
                    const rel = a.event && a.event.picks;
                    if (!okRel(rel)) return null;
                    const picks = host.data('events/' + rel);
                    const base = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
                    const ovr = host.data('events/' + (base ? base + '/' : '') + 'picks-overrides.json');
                    return P.rankChoice(picks, ovr, hero, ids, stage);
                }
                case 'rankWith': return P.rankChoice(a.picks, a.overrides, hero, ids, stage);
                default: throw new Error('method:' + method);
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
