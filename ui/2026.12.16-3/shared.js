// Hàm dùng chung cho các cửa sổ (bảng lớn, HUD nhỏ, lớp chữ giữa màn hình).
(() => {
    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    };

    const fmtClock = s => {
        const neg = s < 0;
        s = Math.abs(Math.floor(s));
        return (neg ? '-' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    };

    // SỬA CHO TAURI (1 dòng): Electron không có window.__dotaFileSrc nên giữ nguyên 'file:///…' như cũ;
    // Tauri cấp __dotaFileSrc để WebView2 đọc ảnh trong storage/cache/img.
    const fileUrl = p => (window.__dotaFileSrc ? window.__dotaFileSrc(p) : 'file:///' + p.replace(/\\/g, '/').replace(/^\/+/, ''));

    // ---------- Ảnh: MỘT chỗ duy nhất tạo đường dẫn ----------
    // Ảnh nằm trong <storage>/cache/img/<thư mục>/<tên>.png, do Rust tải (opendota.rs image_jobs / sync_images):
    //   hero -> heroes/<tên>.png (tên lấy từ constants: "antimage.png")
    //   item / neutral / enhancement (ngọc) -> items/<tên>.png (bỏ "item_", "recipe_", query string, đường dẫn CDN)
    //   ability -> abilities/<id skill>.png
    // Mọi màn gọi imgSrc(kind, key, imgBase) thay vì tự ghép chuỗi (trước đây mỗi file ghép một kiểu -> sai đường dẫn).
    let IMG_BASE = '';
    const setImgBase = b => { if (b) IMG_BASE = b; };
    const IMG_DIR = { hero: 'heroes', item: 'items', neutral: 'items', enhancement: 'items', ability: 'abilities' };
    function imgName(kind, key) {
        let s = String(key == null ? '' : key).trim();
        if (!s) return '';
        s = s.split('?')[0].split('#')[0];
        s = s.slice(Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1);
        s = s.replace(/\.(png|jpe?g|webp)$/i, '');
        if (kind !== 'ability' && kind !== 'hero') s = s.replace(/^item_/, '').replace(/^recipe_/, '');
        if (kind === 'hero') s = s.replace(/^npc_dota_hero_/, '');
        return /^[A-Za-z0-9_\-]+$/.test(s) ? s : '';
    }
    function imgSrc(kind, key, base) {
        const b = base || IMG_BASE;
        const n = imgName(kind, key);
        if (!b || !n) return '';
        if (base) IMG_BASE = base;
        return fileUrl(`${b}/${IMG_DIR[kind] || 'items'}/${n}.png`);
    }
    // "abilities/x.png" | "items/blink.png" | "items/x" (icon trong dữ liệu combo / guide) -> đường dẫn chuẩn
    function iconSrc(icon, base) {
        const s = String(icon || '');
        const m = /^(heroes|items|abilities)\/(.+)$/.exec(s.replace(/^\/+/, ''));
        if (!m) return imgSrc(/^item_/.test(s) ? 'item' : 'ability', s, base);
        const kind = m[1] === 'heroes' ? 'hero' : m[1] === 'abilities' ? 'ability' : 'item';
        return imgSrc(kind, m[2], base);
    }

    // Ảnh lỗi: thay bằng khung chữ gọn (không để icon ảnh vỡ), báo về Rust (gộp, không spam)
    // và tự thử lại khi Rust tải ảnh xong (images:done) — lần đầu mở app ảnh còn đang tải.
    const missSeen = new Set();
    let missQueue = [];
    let missTimer = null;
    function reportMiss(src, where) {
        if (!src || missSeen.has(src) || missSeen.size > 400) return;
        missSeen.add(src);
        const m = /\/(heroes|items|abilities)\/([^/?#]+)$/.exec(decodeURIComponent(src));
        missQueue.push({ src: m ? m[1] + '/' + m[2] : src, kind: m ? m[1] : 'other', where: where || document.title || location.pathname.split('/').pop() });
        clearTimeout(missTimer);
        missTimer = setTimeout(() => {
            const list = missQueue; missQueue = [];
            try { if (window.dota && window.dota.imagesMiss) window.dota.imagesMiss(list).catch(() => {}); } catch { /* bỏ qua */ }
        }, 1500);
    }
    function failImg(img, fallback) {
        const src = img.getAttribute('src');
        reportMiss(src);
        fallback.dataset.imgRetry = src || '';
        fallback.dataset.imgClass = img.className || '';
        fallback.dataset.imgAlt = img.alt || '';
        img.replaceWith(fallback);
    }
    function makeImg(src, alt, cls, fallbackFn) {
        const img = el('img', cls);
        img.alt = alt || '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => failImg(img, fallbackFn());
        if (src) img.src = src; else setTimeout(() => img.onerror(), 0);
        return img;
    }
    function imgOrText(src, text, cls) {
        return makeImg(src, text, cls, () => el('span', 'img-fallback text-3xs text-muted px-1 text-center', text));
    }
    // Rust tải bù ảnh xong -> thay khung chữ bằng ảnh thật (chỉ những chỗ trước đó lỗi)
    let retryRun = 0;
    function retryBroken() {
        const run = ++retryRun;
        document.querySelectorAll('[data-img-retry]').forEach(fb => {
            const src = fb.dataset.imgRetry;
            if (!src) return;
            const probe = new Image();
            probe.onload = () => {
                if (run !== retryRun || !fb.isConnected) return;
                const img = el('img', fb.dataset.imgClass || '');
                img.alt = fb.dataset.imgAlt || '';
                img.src = src;
                img.onerror = () => img.replaceWith(fb);
                fb.replaceWith(img);
            };
            probe.src = src + (src.includes('?') ? '&' : '?') + 'r=' + run;
        });
    }
    try { if (window.dota && window.dota.onImagesDone) window.dota.onImagesDone(() => {
        missSeen.clear(); retryBroken();
        document.querySelectorAll('img').forEach(img => { if (img.style.visibility === 'hidden' && img.getAttribute('src')) { const u = img.getAttribute('src').split('?')[0]; img.src = u + '?r=' + Date.now(); } });
    }); } catch { /* bỏ qua */ }
    // Ảnh tĩnh trong HTML (vd #hero-head-img, #live-hero-img) không có onerror riêng: lỗi thì ẩn (không hiện icon vỡ)
    // + báo về Rust; tải được lại thì hiện lại. Bắt ở pha capture vì sự kiện error của <img> không nổi bọt.
    function reportBroken(img, where) { if (img) reportMiss(img.getAttribute('src'), where); }
    document.addEventListener('error', e => {
        const img = e.target;
        if (!img || img.tagName !== 'IMG' || img.onerror) return;
        const src = img.getAttribute('src');
        if (src) reportMiss(src);
        img.style.visibility = 'hidden';
    }, true);
    document.addEventListener('load', e => {
        const img = e.target;
        if (img && img.tagName === 'IMG' && img.style.visibility === 'hidden') img.style.visibility = '';
    }, true);

    // Toạ độ bản đồ Dota khoảng −8000…8000, Radiant góc dưới trái
    function laneFromPos(x, y) {
        if (x === undefined || y === undefined) return null;
        if ((y > 4000 && x < 2000) || x < -5500) return 'top';
        if ((x > 4000 && y < -2000) || y < -5500) return 'bot';
        if (Math.abs(x - y) < 2500) return 'mid';
        return 'jungle';
    }
    const LANE_LABEL = { get top() { return t('lane.top'); }, get mid() { return t('lane.mid'); }, get bot() { return t('lane.bot'); }, get jungle() { return t('lane.jungle'); } };
    function laneKind(lane, team) {
        if (lane === 'mid') return 'mid';
        if (lane === 'jungle' || !lane) return null;
        return lane === (team === 'dire' ? 'top' : 'bot') ? 'safe' : 'off';
    }

    // Phím: Invoker "QQW" → [Q][Q][W][R] (3 quả cầu + Invoke); hero khác "E" → [E]
    // small: bản nhỏ cho hub mini (4 phím Invoker vừa bề ngang 1 icon)
    function keyChips(keys, withInvoke = (keys || '').length === 3, small = false) {
        const wrap = el('span', 'inline-flex ' + (small ? 'gap-px' : 'gap-0.5'));
        const cls = small ? 'min-w-[13px] h-4 px-px text-[10px]' : 'min-w-[20px] h-5 px-1 text-3xs';
        [...(keys || '').split(''), ...(withInvoke ? ['R'] : [])].forEach(k => wrap.appendChild(el('kbd', 'inline-flex items-center justify-center rounded bg-hover border border-line2 font-semibold text-fg ' + cls + (k === 'R' && withInvoke ? ' text-accent' : ''), k)));
        return wrap;
    }

    // Icon skill / đồ (ảnh đã tải về storage/cache/img) kèm phím ở góc; ảnh thiếu thì hiện tên chữ
    // chữ thay ảnh trong ô icon nhỏ: viết tắt 1–2 chữ cái (tên đầy đủ ở title) — tên dài không bị cắt giữa chừng
    // opt.noTitle: trang bảng chữ trong trận (panel) — không gắn title (rê chuột không hiện tooltip trình duyệt)
    const opt = { noTitle: false };
    function iconAbbr(name) {
        const w = String(name || '').replace(/\(.*?\)/g, ' ').split(/[\s—–\-_]+/).filter(x => /[A-Za-zÀ-ỹ0-9]/.test(x));
        return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
    }
    function spellIcon(info, imgBase, size = 28) {
        const box = el('span', 'spell-icon relative inline-flex shrink-0 items-center justify-center rounded-md overflow-hidden bg-app border border-line2');
        box.style.width = box.style.height = size + 'px';
        if (!opt.noTitle) box.title = info.name + (info.keys ? ` (${info.keys.length === 3 ? info.keys + ' R' : info.keys})` : '');
        const src = info.src || (info.icon ? iconSrc(info.icon, imgBase) : '');   // src: ảnh đã có đường dẫn đầy đủ (ảnh event)
        if (src) {
            box.appendChild(makeImg(src, info.name, 'w-full h-full object-cover' + (info.item ? ' scale-[1.35]' : ''),
                () => el('span', 'img-fallback text-[10px] font-semibold leading-tight text-muted text-center', iconAbbr(info.name))));
        } else box.appendChild(el('span', 'img-fallback text-[10px] font-semibold leading-tight text-muted text-center', iconAbbr(info.name)));
        if (info.keys && info.keys.length === 1) box.appendChild(el('span', 'absolute right-0 bottom-0 px-0.5 rounded-tl bg-black/75 text-white text-[9px] font-bold leading-[12px]', info.keys));
        return box;
    }

    // Hàng bước combo cho khung ghi chú (bảng chữ / hub): phím ngay trên icon, tên nhỏ dưới — nhìn 1 chỗ là bấm được
    // steps: [{ name, keys, icon, item }]
    function noteSteps(steps, imgBase, size = 40) {
        const row = el('div', 'note-steps flex items-end gap-1.5 mt-1');
        steps.forEach((sp, i) => {
            const col = el('div', 'flex flex-col items-center gap-1');
            // bước dùng ĐỒ: chỉ hình món (người chơi tự xếp ô đồ nên không ghi phím); bước kỹ năng: phím là phụ
            col.appendChild(sp.keys && !sp.item ? keyChips(sp.keys) : el('span', 'h-5 leading-5 text-3xs opacity-70', ''));
            // bước hiện tại (bước kế cần bấm) to hơn để liếc là thấy; bước cần sửa (sai / chậm) viền màu cảnh báo
            const big = sp.cur || sp.want;
            const ic = spellIcon({ ...sp, keys: '' }, imgBase, big ? Math.round(size * 1.4) : size);
            ic.classList.add('note-step-ic');
            if (sp.cur) ic.classList.add('is-cur');
            if (sp.want) ic.classList.add('is-want');
            // IRP luyện combo: bước hiện tại tô sáng màu nhấn, bước đã qua mờ + ✓
            if (sp.cur) { ic.style.outline = '2px solid var(--accent)'; ic.style.outlineOffset = '2px'; }
            if (sp.want) { ic.style.outline = '2px solid var(--warn, #f59e0b)'; ic.style.outlineOffset = '2px'; }
            if (sp.done) { ic.style.opacity = '.45'; if (!opt.noTitle) col.title = '✓'; }
            col.appendChild(ic);
            const nm = el('span', 'note-step-name text-3xs opacity-80', sp.name); // 1920 (14/12): xuống 2 dòng thay vì cắt "Deafening Bla…"
            nm.style.cssText = 'max-width:96px;text-align:center;line-height:1.2;overflow-wrap:anywhere';
            col.appendChild(nm);
            row.appendChild(col);
            if (i < steps.length - 1) row.appendChild(el('span', 'opacity-60 self-center text-lg', '›'));
        });
        return row;
    }

    // Accordion combo theo tình huống (Bắt lẻ → Đi lane → Kết liễu → Giao tranh → Tháo chạy), mở 1 mục mỗi lần.
    // ctx: { orbs, invoked: [], cdLeft(name), scepter, shard, aghs: { scepter, shard }, clock, compact, noTips, onOpen(group, combos) }
    // noTips: không in chữ giải thích (HUD nhỏ — chữ hiện ở HUD ghi chú qua onOpen)
    // openState: object giữ mục đang mở của cửa sổ đó ({ group, user })
    function comboAccordion(container, combos, ctx, openState) {
        container.innerHTML = '';
        if (ctx.scepter || ctx.shard) {
            // mô tả tiếng Việt trong kho combo; không có thì dùng bản tiếng Anh của OpenDota
            const vi = combos.aghsVi || {};
            const text = {
                scepter: vi.scepter || (ctx.aghs && ctx.aghs.scepter) || '',
                shard: vi.shard || (ctx.aghs && ctx.aghs.shard) || '',
            };
            const owned = [ctx.scepter && 'Scepter', ctx.shard && 'Shard'].filter(Boolean);
            const info = el('div', 'rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-2 flex flex-col gap-1 text-2xs');
            if (ctx.compact) {
                info.appendChild(el('div', 'font-semibold', t('combo.has_aghs', { list: owned.join(', ') })));
                info.dataset.tip = [ctx.scepter && text.scepter, ctx.shard && text.shard].filter(Boolean).join(' · ');
            } else {
                if (ctx.scepter && text.scepter) info.appendChild(el('div', '', "Aghanim's Scepter: " + text.scepter));
                if (ctx.shard && text.shard) info.appendChild(el('div', '', "Aghanim's Shard: " + text.shard));
            }
            container.appendChild(info);
        }
        const late = (ctx.clock || 0) >= (combos.lateFromSeconds || 900);
        let openList = null;
        if (!openState.user) openState.group = late ? combos.openLateGroup : combos.openEarlyGroup;
        for (const g of combos.groups) {
            const list = combos.combos
                .filter(c => c.group === g.id && (!c.requires || ctx[c.requires]))
                .sort((a, b) => (b.requires ? 1 : 0) - (a.requires ? 1 : 0)); // bản Aghanim's lên đầu
            if (!list.length) continue;
            const open = openState.group === g.id;
            const item = el('div', 'rounded-lg border border-line bg-card overflow-hidden');
            const head = el('button', 'w-full flex items-center gap-2 px-2.5 py-2 text-left hover:bg-hover');
            const chev = el('span', 'text-dim transition-transform' + (open ? ' rotate-90' : ''));
            chev.innerHTML = window.icon('chevron-right');
            head.append(chev, el('span', 'font-semibold ' + (ctx.compact ? 'text-xs' : 'text-sm'), g.label));
            if (list.some(c => c.requires)) head.appendChild(el('span', 'chip on pointer-events-none h-5 px-2 text-3xs', "Aghanim's"));
            head.onclick = () => {
                openState.user = true;
                openState.group = open ? null : g.id;
                comboAccordion(container, combos, ctx, openState);
            };
            item.appendChild(head);
            if (open) {
                const body = el('div', 'px-2.5 pb-2.5 flex flex-col gap-2');
                list.forEach(c => body.appendChild(comboCard(c, combos, ctx)));
                item.appendChild(body);
                openList = { group: g, list };
            }
            container.appendChild(item);
        }
        if (ctx.onOpen) ctx.onOpen(openList && openList.group, openList ? openList.list : []);
    }

    // ctx.imgBase: thư mục ảnh (icon skill / đồ); ctx.onPick(combo): anh bấm vào combo (ghi vào lịch sử trận)
    function comboCard(c, combos, ctx) {
        const orbs = ctx.orbs || {};
        const missing = Object.entries(c.needs || {}).filter(([k, v]) => (orbs[k] || 0) < v);
        const card = el('div', 'flex flex-col gap-1.5' + (missing.length ? ' opacity-60' : '') + (ctx.onPick ? ' cursor-pointer' : ''));
        const title = el('div', 'flex items-center gap-1.5 flex-wrap');
        title.appendChild(el('span', 'font-semibold ' + (ctx.compact ? 'text-2xs' : 'text-xs'), c.name));
        if (c.requires) title.appendChild(el('span', 'text-3xs text-accent', c.requires === 'scepter' ? t('combo.needs_scepter') : t('combo.needs_shard')));
        if (c.custom) title.appendChild(el('span', 'text-3xs text-ok', t('combo.custom')));
        else if (c.auto) title.appendChild(el('span', 'text-3xs text-dim', t('combo.auto')));
        card.appendChild(title);
        const steps = el('div', 'flex flex-wrap items-center ' + (ctx.compact ? 'gap-0.5' : 'gap-1'));
        c.steps.forEach((sp, i) => {
            const info = combos.spells[sp] || { name: sp, keys: '' };
            const left = ctx.cdLeft ? ctx.cdLeft(sp) : 0;
            const done = (ctx.invoked || []).includes(sp);
            const name = ctx.scepter && info.scepterName ? info.scepterName : info.name;
            // Phím bấm nằm ngay trên icon (Invoker: Q Q Q R; hero khác: E) — chỉ nhìn 1 chỗ
            const step = el('span', 'inline-flex flex-col items-center gap-0.5 rounded-md border text-3xs' + (ctx.compact ? ' p-px' : ' bg-app/60 px-1 py-1') + (done ? ' border-ok/60' : ctx.compact ? ' border-transparent' : ' border-line') + (left ? ' opacity-50' : ''));
            step.dataset.cdStep = sp;
            const keys = info.keys ? keyChips(info.keys, undefined, ctx.compact) : el('span', (ctx.compact ? 'h-4 leading-4' : 'h-5 leading-5') + ' text-3xs text-dim', info.item ? t('combo.item_step') : '');
            step.appendChild(keys);
            step.appendChild(spellIcon({ ...info, name, keys: '' }, ctx.imgBase, ctx.compact ? 30 : 36));
            if (!ctx.compact) step.appendChild(el('span', (done ? 'text-ok' : 'text-muted') + ' max-w-[84px] truncate', name));
            // số giây hồi chiêu: luôn có sẵn 1 phần tử, cập nhật tại chỗ (DotaShared.updateCd) — không dựng lại thẻ mỗi giây
            const cd = el('span', 'text-bad', left ? `${left}s` : '');
            cd.dataset.cdSpell = sp;
            cd.hidden = !left;
            step.appendChild(cd);
            steps.appendChild(step);
            if (i < c.steps.length - 1) steps.appendChild(el('span', 'text-dim self-end mb-2', '›'));
        });
        card.appendChild(steps);
        if (!ctx.noTips && c.tip) {
            card.appendChild(el('div', 'text-3xs text-muted', c.tip));
            if (ctx.shard && c.shardTip) card.appendChild(el('div', 'text-3xs text-accent', c.shardTip));
        }
        if (missing.length) card.appendChild(el('div', 'text-3xs text-warn', t('combo.needs_orbs', { list: missing.map(([k, v]) => t('combo.orb_level', { orb: k, level: v })).join(', ') })));
        if (ctx.onPick) card.onclick = () => ctx.onPick(c);
        return card;
    }

    // ---------- KHÔNG VẼ LẠI (docs/KIEM-TRA-UX.md mục "Không vẽ lại") ----------
    // setText / setCls: chỉ ghi khi giá trị đổi. syncList: giữ phần tử cũ theo khoá, chỉ thêm/xoá khi danh sách đổi thật.
    // KHÔNG VẼ LẠI: chữ giống thì thôi; khác thì sửa nút chữ tại chỗ (characterData), không thay node con
    function setText(node, text) {
        if (!node) return;
        const t = text == null ? '' : String(text);
        if (node.textContent === t) return;
        const f = node.firstChild;
        if (f && f.nodeType === 3 && !f.nextSibling) f.nodeValue = t; else node.textContent = t;
    }
    function setCls(node, cls) { if (node && node.className !== cls) node.className = cls; }
    function syncList(box, rows, keyOf, make, update) {
        const old = new Map();
        [...box.children].forEach(n => { if (n.dataset && n.dataset.k != null) old.set(n.dataset.k, n); else n.remove(); });
        let prev = null;
        rows.forEach((r, i) => {
            const k = String(keyOf(r, i));
            let n = old.get(k);
            if (n) old.delete(k); else { n = make(r, i); n.dataset.k = k; }
            if (update) update(n, r, i);
            const want = prev ? prev.nextSibling : box.firstChild;
            if (n !== want) box.insertBefore(n, want);
            prev = n;
        });
        old.forEach(n => n.remove());
    }
    // hồi chiêu trong thẻ combo: cập nhật tại chỗ
    function updateCd(root, cdLeft) {
        if (!root || !cdLeft) return;
        root.querySelectorAll('[data-cd-spell]').forEach(n => {
            const left = cdLeft(n.dataset.cdSpell);
            setText(n, left ? `${left}s` : '');
            if (n.hidden !== !left) n.hidden = !left;
            const st = n.closest('[data-cd-step]');
            if (st) st.classList.toggle('opacity-50', !!left);
        });
    }

    window.DotaShared = { opt, setText, setCls, syncList, updateCd, imgSrc, iconSrc, imgName, setImgBase, retryBroken, reportBroken, el, fmtClock, fileUrl, imgOrText, laneFromPos, LANE_LABEL, laneKind, keyChips, spellIcon, comboAccordion, comboCard, noteSteps };
})();
