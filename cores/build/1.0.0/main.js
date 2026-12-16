// CORE "build" — món kế tiếp (chuyển từ Rust coachcalc.rs + api build:next) và thành phần còn thiếu của món.
// Host gọi handle(method, args) (docs/CORE-API.md, mục "alerts/build"):
//   setItems {sig, items}                       nạp core.items (OpenDota constants, khoá = id); host gửi lại khi sig đổi
//   keys {itemsSig, guide?|popularity?}         key các món của guide / build phổ biến (host tính món tránh theo ngọc item rừng)
//   next {itemsSig, guide?|popularity?, inventory, bought, gold, avoid}
//        -> {item, missing, min?, guide?, neutralNote?} | null | {needItems:true}
//        avoid = { "<key>": "<lý do>" } món nên bỏ (trùng tác dụng với ngọc item rừng sắp chọn)
//   parts {key, inv}                            thành phần CHƯA CÓ (items.json của bản game), giá giảm dần
(function (G) {
'use strict';
const B = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./build.js') : G.__dc.mods.build;

function create() {
    let host = null;
    let items = null, itemsSig = null;
    let game = null;   // { dir, items, tips } items.json + tooltips.json của bản game hiện tại
    const t = (k, v) => host.t(k, v || {});
    const strs = a => (Array.isArray(a) ? a.filter(x => typeof x === 'string') : []);
    function gameFiles() {
        const cur = host.data('game/current.json');
        const dir = cur && (typeof cur.dir === 'string' ? cur.dir : (typeof cur.dir === 'number' ? String(cur.dir) : null));
        if (!dir || !/^[A-Za-z0-9_.-]+$/.test(dir)) return null;
        if (!game || game.dir !== dir) game = { dir, items: host.data('game/' + dir + '/items.json') || {}, tips: host.data('game/' + dir + '/tooltips.json') || {} };
        return game;
    }
    const guideItems = g => (g && Array.isArray(g.items) ? g.items : []);
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            switch (method) {
                case 'setItems': items = a.items && typeof a.items === 'object' ? a.items : {}; itemsSig = typeof a.sig === 'string' ? a.sig : null; return true;
                case 'keys': {
                    if (a.itemsSig !== itemsSig || !items) return { needItems: true };
                    if (a.guide) return guideItems(a.guide).map(x => x && x.item).filter(k => typeof k === 'string');
                    return B.buildKeys(B.itemBuild(a.popularity, items, t));
                }
                case 'next': {
                    if (a.itemsSig !== itemsSig || !items) return { needItems: true };
                    const inv = B.mergeBought(strs(a.inventory), strs(a.bought));
                    const gold0 = B.jsNum(a.gold);
                    const gold = isNaN(gold0) ? 0 : gold0;
                    const avoid = a.avoid && typeof a.avoid === 'object' ? a.avoid : {};
                    const reason = k => (typeof k === 'string' && typeof avoid[k.replace(/^item_/, '')] === 'string' ? avoid[k.replace(/^item_/, '')] : null);
                    const hasAvoid = Object.keys(avoid).length > 0;
                    if (a.guide) {
                        let gi = guideItems(a.guide);
                        let note = null;
                        if (hasAvoid) {
                            // món đầu tiên bị bỏ (để ghi lý do) = món mà kết quả cũ sẽ gợi ý
                            const before = B.nextFromGuide(gi, inv, gold, items);
                            note = reason(before && before.item ? before.item.key : '');
                            gi = gi.filter(x => !(x && typeof x.item === 'string' && reason(x.item) !== null));
                        }
                        const n = B.nextFromGuide(gi, inv, gold, items);
                        if (n === null) return null;
                        n.guide = a.guide.title === undefined ? null : a.guide.title;
                        if (note !== null) n.neutralNote = note;
                        return n;
                    }
                    const build = B.itemBuild(a.popularity, items, t);
                    if (!hasAvoid) return B.nextItem(build, inv, gold, items);
                    const before = B.nextItem(build, inv, gold, items);
                    const note = reason(before && before.item ? before.item.key : '');
                    for (const p of build) p.list = p.list.filter(r => !(r && r.item && typeof r.item.key === 'string' && reason(r.item.key) !== null));
                    const n = B.nextItem(build, inv, gold, items);
                    if (note !== null && n !== null) n.neutralNote = note;
                    return n;
                }
                case 'parts': {
                    const g = gameFiles();
                    return g && typeof a.key === 'string' ? B.itemParts(g.items, g.tips, a.key, strs(a.inv)) : [];
                }
                default: throw new Error('method:' + method);
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
