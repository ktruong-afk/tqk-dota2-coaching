// CORE "roster": đội hình THEO TRẬN (trước đây Roster trong src-tauri/src/detect.rs).
// Host (detect.rs) vẫn đọc ảnh màn chọn tướng / F12 và chỉ gửi quan sát (heroId, bên trái/phải, điểm, cách biệt);
// core giữ trạng thái đội hình của trận hiện tại và quyết định chia phe.
//   - mỗi hero nhận được gắn với matchid hiện tại; matchid đổi -> xoá hết (đội hình trận trước / trận đang xem không mang sang)
//   - chia phe chỉ khi đã biết player.team_name (radiant/dire); đang XEM trận (spectator) thì không nhận ảnh
//   - 1 hero 1 phe; hero của mình luôn phe ta; nghi ngờ (thấy ở 2 phe / điểm thấp / thừa > 5) -> không đưa vào tip
//   - người chơi sửa ở bảng trái: ghim phe + bỏ hero sai; hero nhận SAU đó vẫn được thêm, hero đã bỏ không tự thêm lại
// Điểm vào (host gọi handle):
//   gsi {mid, now, team, hero}        -> {newMatch, regroup, was, heroNew, matchId}
//   accept {mtime}                    -> {ok, why}      ảnh F12 có thuộc trận này không
//   spectator                         -> bool
//   add {list:[{id,left,score,gap,source}]} -> {matchId}
//   split {sure, gap}                 -> {allies, enemies, suspect} | null (chưa biết phe)
//   patch {cur, sure, gap}            -> {patch|null, team}   bản vá session (allies/enemies/rosterSuspect/...)
//   view {sure, gap}                  -> trạng thái cho giao diện
//   confirm {allies, enemies, sure, gap} -> {allies, enemies}  (đã làm sạch)
//   snapshot {sure, gap}              -> {matchId, team, allies, enemies, suspect}
//   reset
(function (G) {
'use strict';

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const ids = v => (Array.isArray(v) ? v.filter(x => Number.isInteger(x)) : []);

class Roster {
    constructor() { this.clear('', 0); }
    clear(mid, now) {
        this.matchId = mid;
        this.sinceMs = now;      // ms epoch: bắt đầu trận này (gói GSI đầu tiên có matchid này) — ảnh chụp trước mốc này là ảnh cũ
        this.team = null;        // "radiant" | "dire"
        this.spectator = false;
        this.myHero = 0;
        this.seen = new Map();   // id -> {left, right, score, gap, source}
        this.order = [];
        this.placed = new Set(); // id app đã điền vào session lần trước (chia lại thì gỡ ra trước)
        this.gone = new Set();   // hero đã bỏ (hero của mình đổi giữa lúc chọn: zuus -> luna)
        this.user = null;        // [ta, địch] người chơi đã xác nhận / sửa
        this.rejected = new Set(); // hero người chơi đã gỡ (nhận sai) -> không tự thêm lại
    }
    /** gói GSI có matchid: khác trận đang nhớ -> trận mới (xoá hết). true nếu là trận mới */
    onMatch(mid, now) {
        if (!mid || mid === this.matchId) return false;
        this.clear(mid, now);
        return true;
    }
    /** player.team_name: radiant/dire -> biết phe (true nếu đổi -> chia lại); spectator -> đang xem trận */
    onTeam(team) {
        if (team === 'radiant' || team === 'dire') {
            this.spectator = false;
            if (this.team !== team) { this.team = team; return true; }
            return false;
        }
        if (team === 'spectator') this.spectator = true;
        return false;
    }
    /** hero của mình (GSI hero.id). Đổi giữa lúc chọn -> bỏ hero cũ khỏi đội hình */
    onHero(id) {
        if (!(id > 0) || id === this.myHero) return false;
        const old = this.myHero;
        this.myHero = id;
        if (old > 0) {
            this.seen.delete(old);
            this.order = this.order.filter(x => x !== old);
            this.gone.add(old);
            if (this.user) { this.user[0] = this.user[0].filter(x => x !== old); this.user[1] = this.user[1].filter(x => x !== old); }
        }
        return true;
    }
    /** ảnh F12: chỉ nhận ảnh chụp SAU lúc bắt đầu trận này, không nhận khi đang xem trận */
    acceptFile(mtime) {
        if (this.spectator) return 'đang xem trận (spectator)';
        if (this.sinceMs > 0 && mtime + 2000 < this.sinceMs) return 'ảnh cũ (chụp trước lúc vào trận này)';
        return null;
    }
    add(id, left, score, gap, source) {
        if (!(id > 0)) return;
        if (!this.order.includes(id)) this.order.push(id);
        this.gone.delete(id);
        let e = this.seen.get(id);
        if (!e) { e = { left: 0, right: 0, score: 0, gap: 0, source: '' }; this.seen.set(id, e); }
        if (left) e.left++; else e.right++;
        if (score > e.score) { e.score = score; e.gap = gap; }
        e.source = String(source || '');
    }
    splitAuto(sure, sureGap) {
        if (this.team !== 'radiant' && this.team !== 'dire') return null;
        const dire = this.team === 'dire';
        const sp = { allies: [], enemies: [], suspect: [] };
        for (const id of this.order) {
            const v = this.seen.get(id);
            if (!v) continue;
            if (id === this.myHero) { sp.allies.push(id); continue; }
            if (v.left > 0 && v.right > 0) { sp.suspect.push(id); continue; } // thấy ở cả 2 phe
            // chắc chắn: điểm cao, HOẶC điểm hơi thấp nhưng cách xa hero giống nhì (14/12: Invoker 0.805 / cách 0.285 nhận đúng mà bị nghi)
            const sureOk = (v.score >= sure && v.gap >= sureGap) || (v.score >= altSure().score && v.gap >= altSure().gap);
            if (!sureOk) { sp.suspect.push(id); continue; } // điểm tin cậy thấp
            if ((v.left > 0) !== dire) sp.allies.push(id); else sp.enemies.push(id);
        }
        // 1 phe tối đa 5: thừa -> những hero điểm thấp nhất thành nghi ngờ (bằng điểm: lấy hero đứng trước)
        const score = id => { const v = this.seen.get(id); return v ? v.score : 0; };
        for (const list of [sp.allies, sp.enemies]) {
            while (list.length > 5) {
                let at = -1;
                for (let i = 0; i < list.length; i++) {
                    if (list[i] === this.myHero) continue;
                    if (at < 0 || score(list[i]) < score(list[at])) at = i;
                }
                if (at < 0) break;
                sp.suspect.push(list.splice(at, 1)[0]);
            }
        }
        return sp;
    }
    /** chia phe = nhận tự động + người chơi đã xác nhận (ghim phe / bỏ hero sai). Xác nhận KHÔNG khoá đội hình */
    split(sure, sureGap) {
        const auto = this.splitAuto(sure, sureGap);
        if (!this.user) return auto;
        const sp = { allies: this.user[0].slice(), enemies: this.user[1].slice(), suspect: [] };
        if (auto) {
            const placed = x => sp.allies.includes(x) || sp.enemies.includes(x) || this.rejected.has(x);
            for (const x of auto.allies) if (!placed(x) && sp.allies.length < 5) sp.allies.push(x);
            for (const x of auto.enemies) if (!placed(x) && sp.enemies.length < 5) sp.enemies.push(x);
            for (const x of auto.suspect) if (!placed(x)) sp.suspect.push(x);
        }
        return sp;
    }
    /** hero nhận sau lần xác nhận gần nhất (người chơi chưa xem) */
    unconfirmed(sure, sureGap) {
        if (!this.user) return true;
        const [ua, ue] = this.user;
        const sp = this.split(sure, sureGap) || { allies: [], enemies: [], suspect: [] };
        return [...sp.allies, ...sp.enemies, ...sp.suspect].some(x => !ua.includes(x) && !ue.includes(x) && x !== this.myHero);
    }
    /** bản vá session (allies/enemies + rosterSuspect) từ đội hình hiện tại; giữ hero người chơi tự thêm tay */
    sessionPatch(cur, sure, sureGap) {
        const sp = this.split(sure, sureGap);
        if (!sp) return null;
        const list = k => ids(cur && cur[k]);
        const auto = new Set([...this.seen.keys(), ...this.placed, ...this.gone]);
        const manual = l => l.filter(x => !auto.has(x) && !sp.suspect.includes(x));
        const allies = manual(list('allies'));
        let enemies = manual(list('enemies'));
        for (const x of sp.allies) if (!allies.includes(x)) allies.push(x);
        enemies = enemies.filter(x => !allies.includes(x));
        for (const x of sp.enemies) if (!enemies.includes(x) && !allies.includes(x)) enemies.push(x);
        this.placed = new Set([...sp.allies, ...sp.enemies]);
        const pad = l => { const v = l.slice(); while (v.length < 5) v.push(null); return v; };
        return {
            allies: pad(allies),
            enemies: pad(enemies),
            rosterSuspect: sp.suspect,
            rosterMatch: this.matchId,
            rosterConfirmed: !this.unconfirmed(sure, sureGap),
        };
    }
    /** người chơi xác nhận / sửa (bảng trái): ghim phe, hero đang hiện mà bị gỡ -> nhận sai, không tự thêm lại */
    confirm(a, e, sure, sureGap) {
        const clean = l => ids(l).filter(x => x > 0).slice(0, 5);
        a = clean(a);
        e = clean(e).filter(x => !a.includes(x));
        if (this.myHero > 0 && !a.includes(this.myHero)) e = e.filter(x => x !== this.myHero);
        const shown = this.split(sure, sureGap) || { allies: [], enemies: [], suspect: [] };
        for (const x of [...shown.allies, ...shown.enemies, ...shown.suspect]) {
            if (!a.includes(x) && !e.includes(x) && x !== this.myHero) this.rejected.add(x);
        }
        for (const x of [...a, ...e]) this.rejected.delete(x);
        this.user = [a.slice(), e.slice()];
        return { allies: a, enemies: e };
    }
}

// Luật chắc chắn phụ (detect.json rosterSureAltScore / rosterSureAltGap) — đọc qua host.data, nhớ 5 giây
let ALT = null, ALT_AT = 0;
function altSure() {
    const now = Date.now();
    if (ALT && now - ALT_AT < 5000) return ALT;
    let d = null;
    try { d = (typeof host !== 'undefined' && host && host.data) ? host.data('knowledge/rules/detect.json') : null; } catch (e) { d = null; }
    const n = (v, def) => (typeof v === 'number' && isFinite(v) ? v : def);
    ALT = { score: n(d && d.rosterSureAltScore, 0.78), gap: n(d && d.rosterSureAltGap, 0.2) };
    ALT_AT = now;
    return ALT;
}

function create() {
    const r = new Roster();
    const th = a => [num(a && a.sure, 0.84), num(a && a.gap, 0.06)];
    return {
        api: 1,
        roster: r,
        init() {},
        handle(method, a) {
            a = a || {};
            switch (method) {
                case 'gsi': {
                    const was = r.matchId;
                    const nm = r.onMatch(typeof a.mid === 'string' ? a.mid : '', num(a.now, 0));
                    const t = typeof a.team === 'string' ? r.onTeam(a.team) : false;
                    const h = r.onHero(Number.isInteger(a.hero) ? a.hero : 0);
                    return { newMatch: nm, regroup: t || (h && r.seen.size > 0), was, heroNew: h, matchId: r.matchId };
                }
                case 'accept': { const why = r.acceptFile(num(a.mtime, 0)); return { ok: !why, why: why || '' }; }
                case 'spectator': return r.spectator;
                case 'add': {
                    for (const o of Array.isArray(a.list) ? a.list : []) {
                        if (o && Number.isInteger(o.id)) r.add(o.id, !!o.left, num(o.score, 0), num(o.gap, 0), o.source);
                    }
                    return { matchId: r.matchId };
                }
                case 'split': { const [s, g] = th(a); return r.split(s, g); }
                case 'patch': { const [s, g] = th(a); return { patch: r.sessionPatch(a.cur || {}, s, g), team: r.team }; }
                case 'view': {
                    const [s, g] = th(a);
                    const sp = r.split(s, g) || { allies: [], enemies: [], suspect: [] };
                    return { match: r.matchId, team: r.team, spectator: r.spectator, allies: sp.allies, enemies: sp.enemies, suspect: sp.suspect, confirmed: !r.unconfirmed(s, g) };
                }
                case 'confirm': { const [s, g] = th(a); return r.confirm(a.allies, a.enemies, s, g); }
                case 'snapshot': {
                    const [s, g] = th(a);
                    const sp = r.split(s, g) || { allies: [], enemies: [], suspect: [] };
                    return { matchId: r.matchId, team: r.team || '', allies: sp.allies, enemies: sp.enemies, suspect: sp.suspect };
                }
                case 'reset': r.clear('', 0); return true;
                default: throw new Error('method:' + method);
            }
        },
    };
}

if (typeof module === 'object' && module && module.exports) module.exports = { create, Roster };
else { G.__dc.core = create(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
