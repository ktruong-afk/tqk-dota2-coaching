// CORE "alerts" — mốc giờ, cảnh báo bị dí + "Rút lui!", item rừng vừa nhận (chuyển từ Rust alerts.rs).
// Host gọi handle(method, args) (docs/CORE-API.md, mục "alerts/build"):
//   timersSet {mode}                      bộ mốc cho trận mới theo chế độ (allpick | turbo), xoá danh sách đã nhắc
//   timersCheck {map, lang}               1 nhịp GSI -> các mốc cần nhắc (chưa gộp)
//   timersMerge {list}                    gộp các mốc CÙNG 1 vị trí thành 1 dòng
//   timerCats                             [[ "timer-<id>", nhãn ]] theo bộ mốc All Pick (Cấu hình HUD)
//   setCombos {combos}                    bảng combo của hero đang chơi (escapeOrder, vd Invoker)
//   danger {gsi, now?, tick:{clock,kills,assists}} -> {changed, active, d}
//   retreat {dup, hpPct, clock, cd, off, invis, hintOff, mode} -> {d, show, blocked}   (mode: tipMode event — danger.json runByMode)   (sau danger changed)
//   neutral {view, key}                   toast item rừng vừa nhận | null
//   reset                                 trạng thái "Rút lui!" (giữ bộ mốc)
(function (G) {
'use strict';
const A = (typeof module === 'object' && module && module.exports && typeof require === 'function') ? require('./alerts.js') : G.__dc.mods.alerts;

function create() {
    let host = null;
    const timers = new A.Timers([]);
    let danger = new A.Danger();
    let modeShown = []; // lần hiện 'Rút lui!' gần đây (byMode.maxInWindow)
    let lastD = { active: false }, lastDs = JSON.stringify(lastD), curD = null;
    let ka = 0, kaClock = -Infinity, toastAt = -Infinity;
    const cache = {};   // luật: đọc lại tối đa mỗi 5 giây (đổi dữ liệu không cần mở lại app)
    const rules = name => {
        const now = host.now();
        const c = cache[name];
        if (c && now - c.at < 5000) return c.v;
        const v = host.data('knowledge/rules/' + name + '.json');
        cache[name] = { at: now, v: v && typeof v === 'object' ? v : {} };
        return cache[name].v;
    };
    const t = (k, v) => host.t(k, v || {});
    // dữ liệu game của build hiện tại: game/current.json -> game/<dir>/{manifest,convars,neutral}.json + game/verify/*.json
    function gameData() {
        const cur = host.data('game/current.json');
        const dir = cur && (typeof cur.dir === 'string' ? cur.dir : (typeof cur.dir === 'number' ? String(cur.dir) : null));
        if (!dir || !/^[A-Za-z0-9_.-]+$/.test(dir)) return null;
        const manifest = host.data('game/' + dir + '/manifest.json');
        if (!manifest) return null;
        const verify = {};
        for (const f of host.list('game/verify')) verify[f.replace(/\.json$/, '')] = host.data('game/verify/' + f);
        const convars = host.data('game/' + dir + '/convars.json');
        return {
            patch: typeof manifest.patch === 'string' ? manifest.patch : '',
            convars: convars && typeof convars === 'object' ? convars : {},
            neutral: host.data('game/' + dir + '/neutral.json'),
            verify,
        };
    }
    const events = mode => A.timingEvents(gameData(), mode, rules('tips-engine'));
    return {
        api: 1,
        init(h) { host = h; },
        handle(method, a) {
            a = a || {};
            switch (method) {
                case 'timersSet': timers.setEvents(events(a.mode === 'turbo' ? 'turbo' : 'allpick')); return timers.events.length;
                case 'timersCheck': return timers.check(a.map, t, typeof a.lang === 'string' ? a.lang : 'vi');
                case 'timersMerge': return A.mergeTimers(Array.isArray(a.list) ? a.list : [], t);
                case 'timerCats': return events('allpick').map(e => ['timer-' + e.id, A.label(e, t)]);
                case 'setCombos': danger.setCombos(a.combos); return true;
                case 'danger': {
                    const tk = a.tick || {};
                    const k = (Number.isFinite(tk.kills) ? tk.kills : 0) + (Number.isFinite(tk.assists) ? tk.assists : 0);
                    if (k > ka) kaClock = Number.isFinite(tk.clock) ? tk.clock : 0;
                    ka = k;
                    const d = danger.update(a.gsi || {}, Number.isFinite(a.now) ? a.now : host.now(), rules('danger'), t);
                    const ds = JSON.stringify(d);
                    if (ds === lastDs) return { changed: false };
                    lastD = d; lastDs = ds; curD = d;
                    return { changed: true, active: d.active === true, d };
                }
                case 'retreat': {
                    // "Rút lui!" chỉ khi: máu < retreatHpPct, không có kill/assist mới (giao tranh đang thắng),
                    // cách lần trước >= cooldown (mặc định 25s, tối thiểu 20s), loại tip "danger" không bị tắt — HOẶC bị dồn nhanh
                    const R = rules('danger');
                    const d = curD ? JSON.parse(JSON.stringify(curD)) : { active: false };
                    const active = d.active === true;
                    const clock = Number.isFinite(a.clock) ? a.clock : 0;
                    const hpPct = Number.isFinite(a.hpPct) ? a.hpPct : 100;
                    // chỉnh theo chế độ trận (danger.json byMode, vd midway: đánh boss liên tục -> báo ít, chỉ khi thật nguy)
                    const M = R && R.byMode && typeof a.mode === 'string' && a.mode && R.byMode[a.mode] && typeof R.byMode[a.mode] === 'object' ? R.byMode[a.mode] : null;
                    const cd = Math.max(Number.isFinite(a.cd) ? a.cd : 25, 20, M ? A.num(M, 'cooldownSecs', 0) : 0);
                    let why = A.retreatVerdict({ active, hpPct, drop: danger.lastDrop, sinceKa: clock - kaClock, sinceLast: clock - toastAt, cd, dup: a.dup === true, off: a.off === true }, M ? Object.assign({}, R, { retreatHpPct: A.num(M, 'retreatHpPct', A.num(R, 'retreatHpPct', 40)) }) : R);
                    if (why === null && M) {
                        const fastM = danger.lastDrop >= A.num(R, 'fastDrop', 0.35);
                        const lowM = hpPct < A.num(M, 'retreatHpPct', 35);
                        if (M.requireLowAndFast === true && !(fastM && lowM)) why = 'chưa nguy (chế độ ' + a.mode + ': cần máu < ' + A.num(M, 'retreatHpPct', 35) + '% và tụt nhanh)';
                        const win = A.num(M, 'windowSecs', 300), maxN = A.num(M, 'maxInWindow', 0);
                        modeShown = modeShown.filter(c => clock - c < win);
                        if (why === null && maxN > 0 && modeShown.length >= maxN) why = 'đã báo ' + maxN + ' lần trong ' + Math.round(win / 60) + ' phút';
                    }
                    // bị choáng / câm / hex không phải lý do để chạy trong chế độ này (đang bị khống chế thì không chạy được)
                    if (M && M.ignoreDisable === true && active) d.why = t('danger.hp_drop', {});
                    const ok = why === null;
                    if (ok && M) modeShown.push(clock);
                    const fast = active && danger.lastDrop >= A.num(R, 'fastDrop', 0.35);
                    let blocked = null;
                    if (active && !ok) blocked = { id: 'danger.retreat', clock, reason: why, why: 'hp=' + Math.round(hpPct) + '% tụt=' + Math.round(danger.lastDrop * 100) + '%/' + A.num(R, 'hpWindowMs', 3000) + 'ms' };
                    // địch tàng hình + máu tụt đột ngột: dòng phụ "Riki? Rút về / rắc Dust" (danger.json invisHint)
                    const invis = Array.isArray(a.invis) ? a.invis.filter(x => typeof x === 'string') : [];
                    if (ok && fast && a.hintOff !== true && invis.length) {
                        d.body = A.str(R, 'invisHint', '{enemy}? Rút về / rắc Dust').split('{enemy}').join(invis.slice(0, 2).join('/'));
                        d.title = '';
                    }
                    // chế độ trận không có trụ / TP (event, vd midway): dòng phụ theo danger.json runByMode
                    const runM = R && R.runByMode && typeof a.mode === 'string' && a.mode ? R.runByMode[a.mode] : null;
                    if (typeof runM === 'string' && runM && d.body === t('danger.run', {})) d.body = runM;
                    if (ok) toastAt = clock;
                    return { d, show: ok, blocked };
                }
                case 'neutral': return typeof a.key === 'string' ? A.neutralToast(a.view, a.key, t) : null;
                case 'reset': danger = Object.assign(new A.Danger(), { combos: danger.combos }); lastD = { active: false }; lastDs = JSON.stringify(lastD); curD = null; ka = 0; kaClock = -Infinity; toastAt = -Infinity; modeShown = []; return true;
                default: throw new Error('method:' + method);
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
