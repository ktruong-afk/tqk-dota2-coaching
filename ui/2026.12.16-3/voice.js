// Phát giọng đọc trong cửa sổ chính. Tiến trình chính gửi 'voice:say' { text, urgent } (app/services/voice.js quyết định đọc gì).
//  - system: Web Speech API (giọng Windows), chọn giọng theo tên đã chọn hoặc theo ngôn ngữ app
//  - pack (mặc định): giọng thu sẵn — tiến trình chính tìm file giọng của câu (máy → nguồn giọng); không có thì im lặng
//  - openai / vieneu: nhờ tiến trình chính gọi máy chủ TTS → phát file
// Cảnh báo khẩn (THOÁT) cắt câu đang đọc và đọc ngay; câu thường xếp hàng, quá 20 giây chưa tới lượt thì bỏ (đã lỡ thời điểm).
(function () {
    const api = window.dota;
    if (!api || !api.onVoiceSay) return;
    const LANG_CODE = { vi: 'vi-VN', en: 'en-US' };
    let cfg = null;
    let queue = [];
    let busy = false;
    let audio = null;

    const voices = () => (window.speechSynthesis ? window.speechSynthesis.getVoices() : []);
    function pickVoice() {
        const list = voices();
        if (cfg.systemVoice) { const v = list.find(x => x.name === cfg.systemVoice); if (v) return v; }
        const lang = LANG_CODE[window.i18nLang] || 'vi-VN';
        return list.find(x => x.lang === lang) || list.find(x => x.lang.startsWith(lang.slice(0, 2))) || null;
    }

    function stopAll() {
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        if (audio) { audio.pause(); audio = null; }
        busy = false;
    }

    // Có giọng đọc đúng ngôn ngữ app không (không có → KHÔNG đọc: giọng tiếng Anh đọc chữ Việt nghe không hiểu được)
    const hasVoice = () => !!pickVoice();
    function speakSystem(text) {
        return new Promise(res => {
            if (!window.speechSynthesis) return res();
            const v = pickVoice();
            if (!v) return res();
            const u = new SpeechSynthesisUtterance(text);
            u.voice = v; u.lang = v.lang;
            u.rate = cfg.rate || 1; u.volume = cfg.volume ?? 1;
            u.onend = u.onerror = () => res();
            window.speechSynthesis.speak(u);
        });
    }

    // Âm thanh do tiến trình chính tạo (giọng thu sẵn / VieNeu → wav, máy chủ OpenAI → mp3)
    async function speakEngine(text) {
        const r = await api.voiceTts(text);
        // Giọng thu sẵn chưa có câu này: im lặng (chỉ hiện chữ), trừ khi anh bật "đọc tạm bằng giọng Windows"
        if (r && r.missing) {
            if (!cfg.packFallbackSystem) return;
            const n = api.voiceNormalize ? await api.voiceNormalize({ text, provider: 'system' }).catch(() => null) : null;
            return speakSystem((n && n.text) || text);
        }
        // Engine lỗi (máy chủ không chạy…) -> đọc tạm bằng giọng Windows, không im lặng
        if (!r || !r.ok) { console.warn('[voice]', r && r.error); return speakSystem(text); }
        await playB64(r.audio, r.mime);
    }
    async function playB64(b64, mime) {
        const blob = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: mime || 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        await new Promise(res => {
            audio = new Audio(url);
            audio.volume = cfg.volume ?? 1;
            audio.onended = audio.onerror = () => res();
            audio.play().catch(() => res());
        });
        URL.revokeObjectURL(url);
        audio = null;
    }

    async function next() {
        if (busy) return;
        const now = Date.now();
        queue = queue.filter(q => now - q.at < 20000);
        const item = queue.shift();
        if (!item) return;
        busy = true;
        try { await (cfg.provider && cfg.provider !== 'system' ? speakEngine(item.text) : speakSystem(item.text)); } catch (e) { console.warn('[voice]', e); }
        busy = false;
        next();
    }

    async function say(msg) {
        cfg = cfg || await api.voiceGet();
        // câu từ tiến trình chính đã chuẩn hoá (norm); câu gọi thẳng từ giao diện thì chuẩn hoá ở đây
        let text = msg.text;
        if (!msg.norm && api.voiceNormalize) { try { const r = await api.voiceNormalize({ text }); if (r && r.text) text = r.text; } catch (e) { /* giữ nguyên câu */ } }
        if (msg.urgent) { stopAll(); queue = []; }
        queue.push({ text, at: Date.now() });
        next();
    }

    api.onVoiceSay(say);
    api.onVoiceConfig(c => { cfg = c; });
    window.DotaVoice = { say: text => say({ text, urgent: true }), voices, playB64: (b64, mime) => { stopAll(); return playB64(b64, mime); }, speakSystem: async text => { cfg = cfg || await api.voiceGet(); stopAll(); return speakSystem(text); }, hasVoice: async () => { cfg = cfg || await api.voiceGet(); return hasVoice(); }, reload: async () => { cfg = await api.voiceGet(); } };
})();
