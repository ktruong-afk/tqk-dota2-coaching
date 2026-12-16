// Khối "Kỹ năng" của 1 hero — dùng chung cho khung phải (Hero & Guide) và Luyện hero (bài Giới thiệu).
// Dữ liệu: core ai-counter, core:call 'skills' {hero, lang} (crawl/heroes/<id>.json + game/<bản>/abilities.json +
// knowledge/aghanim.json) — không cần lệnh Rust. Mỗi skill: icon, tên tiếng Anh (như trong game), phím, hồi chiêu /
// mana theo cấp, mô tả (chưa có bản dịch skill → tiếng Anh), nội tại, huy hiệu Scepter / Shard + dòng nâng cấp (tiếng Việt).
// Không bao giờ để trống: đang tải → nội dung | không có dữ liệu (có nút thử lại). Cùng hero + ngôn ngữ thì không vẽ lại.
(() => {
    const api = window.dota;
    const { el, spellIcon } = window.DotaShared;
    const T = (k, v) => (window.t ? window.t(k, v) : k);
    const lang = () => (window.i18nLang === 'en' ? 'en' : 'vi');
    const cache = new Map();      // `${heroId}:${lang}` -> kết quả core (đã có thì vẽ ngay, không nháy "đang tải")
    const inflight = new Map();
    let imgBase = null;

    async function base() {
        if (imgBase != null) return imgBase;
        try { const c = await api.loadCore(); imgBase = (c && c.imgBase) || ''; } catch { imgBase = ''; }
        return imgBase;
    }
    function fetchSkills(heroId) {
        const k = heroId + ':' + lang();
        if (cache.has(k)) return Promise.resolve(cache.get(k));
        if (inflight.has(k)) return inflight.get(k);
        const p = (async () => {
            let r = null;
            try {
                const x = api && typeof api.coreCall === 'function' ? await api.coreCall('ai-counter', 'skills', { hero: Number(heroId), lang: lang() }, 4000) : null;
                r = x && x.ok ? x.result : null;
            } catch { r = null; }
            if (r && r.ok) cache.set(k, r);
            inflight.delete(k);
            return r;
        })();
        inflight.set(k, p);
        return p;
    }

    const badge = (cls, text, tip) => { const b = el('span', 'hs-badge ' + cls, text); if (tip) b.dataset.tip = tip; return b; };
    function row(s, ib, extra) {
        const r = el('div', 'hs-row' + (s.hidden ? ' hs-sub' : ''));
        r.dataset.ability = s.id;
        r.appendChild(spellIcon({ name: s.name, icon: s.icon, keys: s.key && s.key.length === 1 ? s.key : '' }, ib, 40));
        const body = el('div', 'hs-body');
        const head = el('div', 'hs-head');
        head.appendChild(el('span', 'hs-name', s.name));
        if (s.key && s.key.length > 1) head.appendChild(badge('hs-key', s.key));
        if (s.innate) head.appendChild(badge('hs-innate', T('hs.innate')));
        if (s.hidden) head.appendChild(badge('hs-subb', T('hs.sub')));
        if (s.granted === 'scepter') head.appendChild(badge('hs-sc', T('hs.granted_scepter')));
        if (s.granted === 'shard') head.appendChild(badge('hs-sh', T('hs.granted_shard')));
        if (s.scepter) head.appendChild(badge('hs-sc', 'Scepter'));
        if (s.shard) head.appendChild(badge('hs-sh', 'Shard'));
        body.appendChild(head);
        const meta = [s.behavior, s.cd.length ? T('train.cd', { n: s.cd.join('/') }) : '', s.mana.length ? T('train.mana', { n: s.mana.join('/') }) : ''].filter(Boolean).join(' · ');
        if (meta) body.appendChild(el('div', 'hs-meta', meta));
        const x = extra && extra(s.id);
        if (s.desc || (x && x.text)) body.appendChild(el('div', 'hs-desc', (x && x.text) || s.desc));
        if (x && x.tips && x.tips.length) body.appendChild(el('div', 'hs-tips', x.tips.join(' · ')));
        [['scepter', 'hs-sc', "Aghanim's Scepter"], ['shard', 'hs-sh', "Aghanim's Shard"]].forEach(([k, cls, item]) => {
            (s[k] || []).forEach(u => {
                const line = el('div', 'hs-up ' + cls);
                line.append(el('b', '', (u.type === 'new' ? T('hs.new_with', { item }) : item) + ': '), document.createTextNode(u.text || T('hs.up_notext')));
                body.appendChild(line);
            });
        });
        r.appendChild(body);
        return r;
    }
    function draw(host, r, ib, opt) {
        const list = el('div', 'hs-list');
        r.skills.forEach(s => list.appendChild(row(s, ib, opt.extra)));
        host.replaceChildren(...(opt.title === false ? [] : [el('div', 'section-title', T('hs.title'))]), list);
    }
    function msg(host, text, opt, retry) {
        const box = el('div', 'hs-msg', text);
        if (retry) { const b = el('button', 'btn btn-sm ml-2', T('common.retry')); b.onclick = retry; box.appendChild(b); }
        host.replaceChildren(...(opt.title === false ? [] : [el('div', 'section-title', T('hs.title'))]), box);
    }

    // render(host, heroId, {extra(id) -> {text, tips}, title:false}) — vẽ vào host; gọi lại cùng hero + ngôn ngữ: không làm gì
    async function render(host, heroId, opt) {
        opt = opt || {};
        if (!host || heroId == null) return;
        const key = heroId + ':' + lang() + (opt.extra ? ':x' : '');
        if (host.dataset.hsKey === key && host.childElementCount && !opt.force) return;
        host.dataset.hsKey = key;
        const ib = await base();
        const k = heroId + ':' + lang();
        if (cache.has(k)) { draw(host, cache.get(k), ib, opt); return; }
        msg(host, T('hs.loading'), opt);
        const r = await fetchSkills(heroId);
        if (host.dataset.hsKey !== key) return;   // đã đổi hero trong lúc chờ
        if (r && r.ok && r.skills.length) draw(host, r, ib, opt);
        else msg(host, T('hs.none'), opt, () => { host.dataset.hsKey = ''; render(host, heroId, opt); });
    }
    window.DotaHeroSkills = { render, fetch: fetchSkills };
})();
