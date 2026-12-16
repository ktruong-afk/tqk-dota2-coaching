// Mô tả item tiếng Việt: bọc window.dota.itemGet / itemTips, nhờ core "item-text" dịch (số vẫn lấy từ file game).
// Chỉ khi ngôn ngữ app là tiếng Việt; core tắt / chưa có / lỗi -> giữ nguyên bản tiếng Anh của game. Nạp trước items.js, itemtip.js.
(() => {
    const api = window.dota;
    if (!api || !api.coreCall) return;
    const isVi = () => (window.i18nLang || document.documentElement.lang || 'vi') === 'vi';
    const call = (m, a) => Promise.resolve(api.coreCall('item-text', m, a, 4000))
        .then(r => (r && r.ok ? r.result : null)).catch(() => null);
    if (api.itemGet) {
        const orig = api.itemGet;
        api.itemGet = async key => {
            const d = await orig(key);
            if (!d || !isVi()) return d;
            const t = await call('detail', { key, d });
            return t && typeof t === 'object' ? t : d;
        };
    }
    if (api.itemTips && api.itemsList) {
        const orig = api.itemTips;
        api.itemTips = async () => {
            const tips = await orig();
            if (!tips || typeof tips !== 'object' || !isVi()) return tips;
            let list = null;
            try { list = await api.itemsList(); } catch { list = null; }
            const byId = new Map();
            const add = it => { if (it && it.key && it.id != null) byId.set(String(it.id), it.key); };
            if (list) {
                (list.items || []).forEach(add);
                (list.neutral || []).forEach(t => { (t.artifacts || []).forEach(add); Object.values(t.enchantments || {}).flat().forEach(add); });
            }
            const entries = [];
            for (const [id, text] of Object.entries(tips)) { const key = byId.get(id); if (key) entries.push({ id, key, text }); }
            if (!entries.length) return tips;
            const vi = await call('tips', { entries });
            return vi && typeof vi === 'object' ? Object.assign({}, tips, vi) : tips;
        };
    }
})();
