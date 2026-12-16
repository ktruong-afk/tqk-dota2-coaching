// Bộ nạp giao diện (gói `ui`) — nằm TRONG exe, chạy đầu tiên ở mọi trang (index / mini / panel / hubbar).
// Core (src-tauri/src/ui_pack.rs) đã kiểm chữ ký + sha256 lúc mở app và ghi <storage>/ui/active.json.
// Có gói hợp lệ: đọc trang cùng tên từ gói (qua dota-asset), kiểm đủ lệnh core (apiCaps có trong window.dota),
// ghi trang của gói thay trang nhúng (cùng origin → IPC không đổi; <base> trỏ về thư mục gói).
// Lỗi bất kỳ → để nguyên trang nhúng. Cửa sổ main báo ui:ready (số lỗi JS lúc khởi động) để core tự quay về khi hỏng.
(function () {
    'use strict';
    if (window.__DOTA_UI_DONE__) return;          // trang của gói cũng gọi file này → không chạy lại
    window.__DOTA_UI_DONE__ = true;
    var dota = window.dota, store = window.__DOTA_STORAGE__, src = window.__dotaFileSrc;
    if (!dota || !store || !src) return;
    var call = function (m, args) { try { window.__TAURI__.core.invoke('dota_call', { method: m, args: args || [] }).catch(function () {}); } catch (e) { /* bỏ qua */ } };
    var get = function (url) {
        var x = new XMLHttpRequest();
        x.open('GET', url, false);                  // đồng bộ: phải quyết định trước khi trang nhúng chạy tiếp
        x.send();
        if (x.status !== 200) throw new Error('http_' + x.status);
        return x.responseText;
    };
    var page = (location.pathname.split('/').pop() || 'index.html');
    var isMain = page === 'index.html';
    var act;
    try { act = JSON.parse(get(src(store.replace(/[\\/]+$/, '') + '/ui/active.json'))); } catch (e) { return; } // không có gói
    if (!act || !act.base || !act.version) return;
    var missing = (act.apiCaps || []).filter(function (n) { return typeof dota[n] === 'undefined'; });
    if (missing.length) { if (isMain) call('ui:failed', ['caps', missing]); return; }
    var base = src(String(act.base).replace(/\\/g, '/').replace(/\/+$/, '') + '/');
    var html;
    try { html = get(base + page); } catch (e) { if (isMain) call('ui:failed', ['page:' + page, []]); return; }
    // Ghi trang của gói NGAY trong luồng phân tích (document.write khi đang ở <head>): script của gói chạy theo thứ tự,
    // DOMContentLoaded / load bắn tự nhiên một lần. Phần còn lại của trang nhúng bị nuốt vào <plaintext> ẩn (không chạy).
    var head = (html.match(/<head[^>]*>([\s\S]*?)<\/head>/i) || [, ''])[1];
    var bodyM = html.match(/<body([^>]*)>([\s\S]*?)(?:<\/body>|$)/i);
    if (!bodyM) { if (isMain) call('ui:failed', ['page:' + page, []]); return; }
    head = head.replace(/<meta[^>]+Content-Security-Policy[^>]*>/ig, '');   // CSP của trang nhúng đã áp dụng
    var errors = 0;
    window.addEventListener('error', function () { errors++; });
    window.addEventListener('unhandledrejection', function () { errors++; });
    window.__DOTA_UI__ = { version: act.version, base: base, dev: !!act.dev };
    document.write('<base href="' + base + '">' + head + '</head><body' + bodyM[1] + '>' + bodyM[2] + '<plaintext hidden style="display:none">');
    // <base> đổi đích của href="#…" → giữ trong trang, không rời app
    document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        var h = a.getAttribute('href') || '';
        if (h.charAt(0) === '#') { e.preventDefault(); if (h.length > 1) location.hash = h; }
    }, true);
    if (isMain) {
        var done = false;
        var report = function () { if (done) return; done = true; setTimeout(function () { call('ui:ready', [{ errors: errors, version: act.version }]); }, 2500); };
        window.addEventListener('load', report);
        setTimeout(report, 15000);
    }
})();
