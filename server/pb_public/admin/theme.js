// Тема до первой отрисовки, чтобы экран не мигал. Отдельный файл: встроенные скрипты запрещены (security.pb.js).
try { var t = localStorage.getItem('zk-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
