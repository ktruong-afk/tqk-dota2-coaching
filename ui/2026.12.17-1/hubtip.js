// Cửa sổ tooltip của hub (label "hubtip", hubtip.rs): nhận nội dung + vị trí mũi tên, vẽ tooltip.
// Cửa sổ có kích thước CỐ ĐỊNH và click xuyên qua → rê chuột vào hub không bao giờ làm hub đổi kích thước / nhảy.
(() => {
    const api = window.dota;
    const tip = document.getElementById('tip');
    const div = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };
    let sig = '';
    function render(p) {
        if (!p) return;
        document.documentElement.classList.toggle('light-theme', !!p.light);
        document.body.classList.toggle('light-theme', !!p.light);
        // KHÔNG VẼ LẠI: chỉ dựng lại khi CẤU TRÚC đổi (tiêu đề / hình / phím / số dòng); chữ trong dòng đổi → sửa tại chỗ
        const lines = (p.lines || []).slice(0, 3);
        const s = JSON.stringify([p.title, lines.length, p.keys, p.fs, p.imgs]);
        if (s === sig) {
            tip.querySelectorAll(':scope > .x').forEach((n, i) => { const v = lines[i] == null ? '' : String(lines[i]); if (n.textContent === v) return; const f = n.firstChild; if (f && f.nodeType === 3 && !f.nextSibling) f.nodeValue = v; else n.textContent = v; });
        } else {
            sig = s;
            tip.innerHTML = '';
            if (p.title) tip.appendChild(div('t', p.title));
            // combo: hình từng bước (đồ = hình món, kỹ năng = icon) nối bằng ›
            if (p.imgs && p.imgs.length) {
                const row = div('imgs', '');
                p.imgs.forEach((src, i) => {
                    if (i) row.appendChild(div('sep', '›'));
                    const im = document.createElement('img');
                    im.alt = '';
                    im.addEventListener('error', () => im.remove());
                    im.src = src;
                    row.appendChild(im);
                });
                tip.appendChild(row);
            }
            lines.forEach(x => tip.appendChild(div('x', x)));
            (p.keys || []).forEach(x => tip.appendChild(div('k', x)));
            tip.style.fontSize = (Number(p.fs) || 11) + 'px';
        }
        const W = window.innerWidth, H = window.innerHeight;
        const arrow = Number(p.arrow) || 10;
        const cls = 'tip ' + (p.side === 'below' ? 'below' : 'left') + ' on';
        if (tip.className !== cls) tip.className = cls;
        const w = tip.offsetWidth, h = tip.offsetHeight;
        const setS = (k, v) => { if (tip.style[k] !== v) tip.style[k] = v; };
        if (p.side === 'below') {
            const left = Math.max(2, Math.min(W - w - 2, arrow - w + 20));
            setS('right', ''); setS('left', left + 'px'); setS('top', '8px');
            tip.style.setProperty('--ax', (arrow - left) + 'px');
        } else {
            const top = Math.max(2, Math.min(H - h - 2, arrow - 14));
            setS('left', ''); setS('right', '8px'); setS('top', top + 'px');
            tip.style.setProperty('--ay', (arrow - top - 5) + 'px');
        }
    }
    if (api && api.onHubtip) api.onHubtip(render);
    // bộ giả lập / thử tay
    window.DotaHubtip = { render };
})();
