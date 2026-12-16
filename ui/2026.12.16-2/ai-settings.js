// Cấu hình "Coach AI" (model Ollama / LM Studio) và MCP server cục bộ — khung nằm trong màn Cấu hình HUD.
(() => {
    const api = window.dota;
    const { el } = window.DotaShared;
    const copy = async text => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };
    const ERR = { port_in_use: 'ai.err_port', start_failed: 'ai.err_start', backend_not_local: 'ai.err_not_local', backend_url: 'ai.err_url' };
    const errText = e => t(ERR[e] || 'ai.err_unknown');

    function field(label, node) {
        const w = el('label', 'flex flex-col gap-1 text-xs text-muted');
        w.append(document.createTextNode(label), node);
        return w;
    }

    async function render(box) {
        let st = await api.aiGet().catch(() => null);
        box.innerHTML = '';
        box.appendChild(el('div', 'section-title', t('ai.title')));
        box.appendChild(el('p', 'text-xs text-muted', t('ai.intro')));

        // ---- model ----
        if (!st || typeof st !== 'object') st = {};
        if (!st.backend) st.backend = {};   // chưa cấu hình AI / lỗi đọc cấu hình: coi như "không dùng"
        if (!st.mcp) st.mcp = { enabled: false, port: 28285 };
        const kind = el('select', 'field');
        // "Dota Coach AI" (app đi kèm, chạy model trên máy này) chỉ có ở bản app hiểu loại này (có aiDetect)
        const kinds = [['none', t('ai.kind_none')], ['ollama', 'Ollama'], ['lmstudio', 'LM Studio']];
        if (typeof api.aiDetect === 'function') kinds.splice(1, 0, ['companion', t('ai.kind_companion')]);
        kinds.forEach(([v, l]) => { const o = el('option', '', l); o.value = v; kind.appendChild(o); });
        kind.value = st.backend.kind || 'none';
        if (kind.value !== (st.backend.kind || 'none')) kind.value = 'none';
        const PH = { companion: ['http://127.0.0.1:18790/v1', ''], ollama: ['http://127.0.0.1:11434/v1', 'qwen3:0.6b'], lmstudio: ['http://127.0.0.1:1234/v1', ''] };
        const url = el('input', 'field'); url.value = st.backend.url || ''; url.maxLength = 200;
        const model = el('input', 'field'); model.value = st.backend.model || ''; model.maxLength = 100;
        const ph = () => { const p = PH[kind.value] || ['', '']; url.placeholder = p[0]; model.placeholder = p[1]; };
        ph();
        kind.addEventListener('change', () => { ph(); if (kind.value === 'ollama' && !model.value.trim()) model.value = 'qwen3:0.6b'; });
        const msg = el('div', 'text-xs');
        const say = (text, bad) => { msg.className = 'text-xs ' + (bad ? 'text-bad' : 'text-good'); msg.textContent = text; };
        const save = el('button', 'btn'); save.textContent = t('ai.save');
        save.onclick = async () => {
            const r = await api.aiSetBackend({ kind: kind.value, url: url.value.trim(), model: model.value.trim() });
            say(r.ok ? t('ai.saved') : errText(r.error), !r.ok);
            if (r.ok) window.dispatchEvent(new Event('dota-ai-changed')); // ô prompt panel trái hiện / ẩn theo cấu hình AI
        };
        const test = el('button', 'btn'); test.textContent = t('ai.test');
        test.onclick = async () => {
            await save.onclick();
            const r = await api.aiTest();
            const want = model.value.trim();
            if (r.ok && want && kind.value === 'ollama' && !r.models.includes(want)) say(t('ai.test_no_model', { model: want }), true);
            else if (r.ok) say(t('ai.test_ok', { n: r.models.length, list: r.models.slice(0, 4).join(', ') }));
            else say(r.error === 'off' ? t('ai.test_off') : kind.value === 'companion' ? t('ai.test_fail_companion') : t('ai.test_fail'), true);
        };
        const row = el('div', 'grid grid-cols-3 gap-3');
        row.append(field(t('ai.f_kind'), kind), field(t('ai.f_url'), url), field(t('ai.f_model'), model));
        const acts = el('div', 'flex items-center gap-2');
        acts.append(save, test, msg);
        const found = el('p', 'text-xs text-good');
        found.hidden = true;
        box.append(row, acts, found, el('p', 'text-2xs text-dim', t('ai.model_note')));
        // đã có app Dota Coach AI đang chạy mà chưa chọn nguồn nào → gợi ý chọn
        if (typeof api.aiDetect === 'function' && kind.value === 'none') {
            api.aiDetect().then(d => { if (d && d.companion && kind.value === 'none') { found.textContent = t('ai.companion_found'); found.hidden = false; } }).catch(() => {});
        }

        // ---- MCP ----
        box.appendChild(el('div', 'section-title mt-3', t('mcp.title')));
        box.appendChild(el('p', 'text-xs text-muted', t('mcp.intro')));
        const on = el('input'); on.type = 'checkbox'; on.checked = st.mcp.enabled;
        const port = el('input', 'field w-28'); port.type = 'number'; port.min = 1024; port.max = 65535; port.value = st.mcp.port;
        const status = el('span', 'text-xs');
        const paint = m => {
            status.className = 'text-xs ' + (m.error ? 'text-bad' : m.running ? 'text-good' : 'text-muted');
            status.textContent = m.error ? errText(m.error) : m.running ? t('mcp.running', { url: m.url }) : t('mcp.stopped');
            url2.textContent = m.url; tok.textContent = m.token ? m.token.slice(0, 4) + '…' + m.token.slice(-4) : '—';
            cur = m;
        };
        let cur = st.mcp;
        const url2 = el('code', 'text-xs'); const tok = el('code', 'text-xs');
        const apply = async () => paint(await api.mcpSet({ enabled: on.checked, port: Number(port.value) }));
        on.onchange = apply; port.onchange = apply;
        const r1 = el('div', 'flex items-center gap-3');
        const lbl = el('label', 'flex items-center gap-2 text-sm'); lbl.append(on, document.createTextNode(t('mcp.enable')));
        r1.append(lbl, field(t('mcp.port'), port), status);
        const r2 = el('div', 'flex flex-wrap items-center gap-2 text-xs text-muted');
        r2.append(document.createTextNode('URL: '), url2, document.createTextNode(' · Token: '), tok);
        const flashBtn = (b, label) => { const old = b.textContent; b.textContent = label; setTimeout(() => { b.textContent = old; }, 1500); };
        const bUrl = el('button', 'btn'); bUrl.textContent = t('mcp.copy_cmd');
        bUrl.onclick = async () => { await copy(`claude mcp add --transport http dota2-coach ${cur.url} --header "Authorization: Bearer ${cur.token}"`); flashBtn(bUrl, t('mcp.copied')); };
        const bTok = el('button', 'btn'); bTok.textContent = t('mcp.copy_token');
        bTok.onclick = async () => { await copy(cur.token); flashBtn(bTok, t('mcp.copied')); };
        const bStdio = el('button', 'btn'); bStdio.textContent = t('mcp.copy_stdio');
        bStdio.onclick = async () => { await copy(`claude mcp add dota2-coach -- ${cur.stdio}`); flashBtn(bStdio, t('mcp.copied')); };
        const bNew = el('button', 'btn'); bNew.textContent = t('mcp.new_token');
        bNew.onclick = async () => paint(await api.mcpNewToken());
        const r3 = el('div', 'flex flex-wrap gap-2');
        r3.append(bUrl, bTok, bStdio, bNew);
        box.append(r1, r2, r3, el('p', 'text-2xs text-dim', t('mcp.note')));
        paint(st.mcp);
    }
    window.DotaAI = { render };
})();
