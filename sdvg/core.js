'use strict';
// Общая часть клиента: константы, значки, состояние, связь с Google Apps Script,
// тосты, модальные окна и маршрутизация. Интерфейс — в app.js.

var STATUSES = ['Играем', 'В планах', 'Пройдено', 'Заброшено'];
var STATUS_CLASS = { 'Играем': 'st-playing', 'В планах': 'st-planned', 'Пройдено': 'st-done', 'Заброшено': 'st-dropped' };
var GENRES = ['Шутер', 'RPG', 'Выживание', 'Кооп', 'Хоррор', 'Песочница', 'Гонки', 'Стратегия', 'Инди'];
var MAX_SHOT_DIM = 1280;
var SHOT_QUALITY = 0.8;
var MAX_NAME = 40;
var MAX_TITLE = 60;
var MAX_GENRE = 30;
var MAX_DESC = 600;
var MIN_PASSWORD = 6;
var LOGIN_RE = /^[A-Za-z0-9_.-]{3,32}$/;
var ROLE_COLORS = ['green', 'violet', 'orange', 'pink', 'blue', 'yellow', 'gray'];
var ROLE_COLOR_NAMES = { green: 'зелёный', violet: 'фиолетовый', orange: 'оранжевый', pink: 'розовый', blue: 'синий', yellow: 'жёлтый', gray: 'серый' };
var DEFAULT_ROLES = [
  { id: 'admin', name: 'Админ', color: 'green', admin: true },
  { id: 'user', name: 'Участник', color: 'gray', admin: false }
];

var LS_URL = 'sdvg-api-url';
var LS_TOKEN = 'sdvg-token';

// Состояние приложения (только в памяти; данные живут на сервере).
var app = {
  screen: 'loading',      // loading | ready | error | setup
  error: '',
  data: null,
  user: null,
  setup: { initialized: false, needsCode: false },
  editingCount: false,
  countError: '',
  query: '',
  status: '',
  lightbox: null,
  busy: false
};
var apiUrl = '';
var authToken = '';
var modal = null;
var modalTrigger = null;
var lightboxTrigger = null;
var lastRouteKey = null;

// ---------- Значки ----------
var ICONS = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  pencil: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 3 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
  'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  gamepad: '<path d="M7 8h10a4 4 0 0 1 4 4v1a4 4 0 0 1-7 2.6L12 14l-2 1.6A4 4 0 0 1 3 13v-1a4 4 0 0 1 4-4Z"/><path d="M8 11v2M7 12h2M15.5 11.5h.01M17.5 13.5h.01"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5-9 9"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M4 19h16"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  shield: '<path d="M12 3 5 6v5c0 4.4 3 8.3 7 10 4-1.7 7-5.6 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
  'chevron-left': '<path d="m15 6-6 6 6 6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>'
};

function icon(name, size) {
  size = size || 18;
  return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICONS[name] || '') + '</svg>';
}
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function plural(n, one, few, many) {
  var n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}
function clampText(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function initials(title) {
  var words = String(title || '').trim().split(/\s+/).filter(Boolean);
  var s = words.slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase();
  return s || '?';
}
function hashInt(str) {
  var h = 0, s = String(str || '');
  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
function formatDate(ts) {
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch (e) {
    return d.toLocaleDateString();
  }
}
function formatNum(n) {
  try { return Number(n).toLocaleString('ru-RU'); } catch (e) { return String(n); }
}
function avatarLetter(name) {
  var s = String(name || '').trim();
  return s ? s.charAt(0).toUpperCase() : '?';
}
function normalizeAvatar(a) {
  if (!a || typeof a !== 'object' || !a.url) return null;
  return { url: String(a.url), altUrl: String(a.altUrl || '') };
}
function normalizeSteam(s) {
  if (!s || typeof s !== 'object' || !s.steamId) return null;
  function games(arr) {
    return Array.isArray(arr) ? arr.map(function (g) {
      return { name: String((g && g.name) || ''), hours: Number(g && g.hours) || 0 };
    }) : [];
  }
  return {
    steamId: String(s.steamId),
    personaName: String(s.personaName || ''),
    avatar: String(s.avatar || ''),
    profileUrl: String(s.profileUrl || ''),
    personaState: Number(s.personaState) || 0,
    inGame: String(s.inGame || ''),
    gamesCount: Number(s.gamesCount) || 0,
    totalHours: Number(s.totalHours) || 0,
    hours2w: Number(s.hours2w) || 0,
    topGames: games(s.topGames),
    recentGames: games(s.recentGames),
    gamesHidden: !!s.gamesHidden,
    updatedAt: Number(s.updatedAt) || 0
  };
}
function normalizeUser(u) {
  if (!u || typeof u !== 'object') return null;
  // Роли: новый формат — массив roles; старый (одна роль в role) тоже понимаем.
  var roles = [];
  if (Array.isArray(u.roles)) {
    u.roles.forEach(function (id) { id = String(id); if (id && roles.indexOf(id) === -1) roles.push(id); });
  }
  if (!roles.length && u.role) roles.push(String(u.role));
  if (!roles.length) roles.push('user');
  var admin = !!u.isAdmin;
  if (u.isAdmin === undefined) admin = roles.some(function (id) { return !!roleById(id).admin; });
  return {
    id: String(u.id || ''),
    login: String(u.login || ''),
    name: String(u.name || u.login || ''),
    roles: roles,
    isAdmin: admin,
    avatar: normalizeAvatar(u.avatar),
    steamId: String(u.steamId || ''),
    steam: normalizeSteam(u.steam)
  };
}
function userRoleIds(user) {
  if (!user) return ['user'];
  if (Array.isArray(user.roles) && user.roles.length) return user.roles.slice();
  return ['user'];
}
function roleBadgesHtml(roleIds) {
  var ids = Array.isArray(roleIds) ? roleIds : [roleIds];
  var html = '';
  ids.forEach(function (id) { html += roleBadgeHtml(roleById(id)); });
  return html;
}
function normalizeRole(r) {
  return {
    id: String(r && r.id || ''),
    name: String(r && r.name || 'Роль'),
    color: r && ROLE_COLORS.indexOf(r.color) !== -1 ? r.color : 'violet',
    admin: !!(r && r.admin)
  };
}
function siteRoles() {
  var roles = app.data && app.data.roles;
  return Array.isArray(roles) && roles.length ? roles : DEFAULT_ROLES;
}
function roleById(id) {
  var roles = siteRoles();
  for (var i = 0; i < roles.length; i++) if (roles[i].id === id) return roles[i];
  for (var j = 0; j < roles.length; j++) if (roles[j].id === 'user') return roles[j];
  return { id: 'user', name: 'Участник', color: 'gray', admin: false };
}
function roleBadgeHtml(role) {
  if (!role) return '';
  return '<span class="role-badge rb-' + esc(role.color) + '">' + esc(role.name) + '</span>';
}
// Круглый аватар: фото пользователя (если загружено) или буква имени на цветном фоне.
function avatarHtml(person, extraClass) {
  var cls = 'avatar' + (extraClass ? ' ' + extraClass : '');
  var av = person && person.avatar;
  if (av && av.url) {
    return '<span class="' + cls + ' avatar-img"><img src="' + esc(av.url) + '" data-alt="' + esc(av.altUrl || '') + '" onerror="sdvgImgFallback(this)" alt=""></span>';
  }
  var key = person && (person.id || person.name) ? String(person.id || person.name) : '';
  return '<span class="' + cls + ' av-' + (hashInt(key) % 6) + '" aria-hidden="true">' + esc(avatarLetter(person && person.name)) + '</span>';
}
function isAdmin() {
  return !!(app.user && app.user.isAdmin);
}
function siteData() {
  return app.data || { count: 0, participants: [], games: [], roles: DEFAULT_ROLES, users: null, theme: 'normal' };
}
function findGame(id) {
  var games = siteData().games;
  for (var i = 0; i < games.length; i++) if (games[i].id === id) return games[i];
  return null;
}
function allShotsCount(list) {
  return list.reduce(function (sum, g) { return sum + g.screenshots.length; }, 0);
}

// ---------- Локальные настройки: адрес сервера и токен ----------
function getStoredUrl() {
  try { return String(localStorage.getItem(LS_URL) || '').trim(); } catch (e) { return ''; }
}
function setStoredUrl(v) {
  try {
    if (v) localStorage.setItem(LS_URL, v); else localStorage.removeItem(LS_URL);
  } catch (e) { /* хранилище недоступно — адрес останется только в памяти */ }
}
function resolveApiUrl() {
  var stored = getStoredUrl();
  if (stored) return stored;
  var cfg = window.SDVG_CONFIG && window.SDVG_CONFIG.API_URL ? String(window.SDVG_CONFIG.API_URL) : '';
  return cfg.trim();
}
function getStoredToken() {
  try { return String(localStorage.getItem(LS_TOKEN) || ''); } catch (e) { return ''; }
}
function setStoredToken(t) {
  try {
    if (t) localStorage.setItem(LS_TOKEN, t); else localStorage.removeItem(LS_TOKEN);
  } catch (e) { /* ignore */ }
}
function clearSession() {
  authToken = '';
  app.user = null;
  setStoredToken('');
}
function setSession(token, user) {
  authToken = token || '';
  app.user = normalizeUser(user);
  setStoredToken(authToken);
}

// ---------- Запросы к Apps Script ----------
function apiError(code, message) {
  var e = new Error(message || 'Ошибка');
  e.code = code || 'server';
  return e;
}

async function api(action, payload, baseUrl) {
  var url = String(baseUrl || apiUrl || '').trim();
  if (!url) throw apiError('no-url', 'Адрес сервера не указан.');
  var body = Object.assign({ action: action }, payload || {});
  if (!body.token && authToken && !baseUrl) body.token = authToken;
  var controller = null;
  var timer = null;
  try {
    if (typeof AbortController !== 'undefined') {
      controller = new AbortController();
      timer = setTimeout(function () { controller.abort(); }, 30000);
    }
  } catch (e) { controller = null; }
  var res;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller ? controller.signal : undefined
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (err && err.name === 'AbortError') {
      throw apiError('timeout', 'Сервер не ответил за 30 секунд. Проверьте интернет и попробуйте ещё раз.');
    }
    throw apiError('network', 'Нет связи с сервером. Проверьте интернет и адрес сервера (кнопка «Адрес сервера» внизу страницы).');
  }
  if (timer) clearTimeout(timer);
  var text = '';
  try { text = await res.text(); } catch (e) { text = ''; }
  var json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  if (!json || typeof json !== 'object') {
    throw apiError('bad-response', 'Сервер вернул неожиданный ответ. Проверьте, что веб-приложение Apps Script развёрнуто с доступом «Все» и адрес заканчивается на /exec.');
  }
  if (json.ok !== true) {
    var code = json.code || 'server';
    var msg = json.error || 'Ошибка сервера.';
    if (code === 'auth' && authToken && !baseUrl) {
      var had = !!app.user;
      clearSession();
      if (had) toast('Сессия истекла — войдите в аккаунт снова', 'error', 4200);
      if (typeof renderAdminSlot === 'function') renderAdminSlot();
      if (!modal && typeof render === 'function') render();
    }
    throw apiError(code, msg);
  }
  return json;
}

function applyServerData(data) {
  data = data || {};
  var games = Array.isArray(data.games) ? data.games.map(function (g) {
    var shots = Array.isArray(g.screenshots) ? g.screenshots : [];
    return {
      id: String(g.id),
      title: String(g.title || 'Без названия'),
      genre: String(g.genre || ''),
      status: STATUSES.indexOf(g.status) !== -1 ? g.status : STATUSES[0],
      description: String(g.description || ''),
      info: String(g.info || ''),
      createdAt: +g.createdAt || 0,
      screenshots: shots.filter(function (s) { return s && s.url; }).map(function (s) {
        return { id: String(s.id), url: String(s.url), altUrl: String(s.altUrl || ''), w: +s.w || 0, h: +s.h || 0 };
      })
    };
  }) : [];
  app.data = {
    theme: data.theme === 'newyear' ? 'newyear' : 'normal',
    count: Math.max(0, Math.floor(+data.count || 0)),
    participants: (Array.isArray(data.participants) ? data.participants : []).map(function (p) {
      return {
        id: String(p.id),
        name: String(p.name),
        userId: String(p.userId || ''),
        avatar: normalizeAvatar(p.avatar),
        roles: Array.isArray(p.roles) ? p.roles.map(String) : [],
        steam: normalizeSteam(p.steam)
      };
    }),
    games: games,
    roles: Array.isArray(data.roles) && data.roles.length ? data.roles.map(normalizeRole) : DEFAULT_ROLES.slice(),
    users: Array.isArray(data.users) ? data.users.map(function (u) {
      var nu = normalizeUser(u);
      nu.createdAt = +u.createdAt || 0;
      nu.lastLogin = +u.lastLogin || 0;
      return nu;
    }) : null
  };
}

// Фолбэк для картинок с Google Диска: если основной адрес не загрузился, пробуем запасной.
function sdvgImgFallback(img) {
  try {
    var alt = img.getAttribute('data-alt');
    if (alt && img.getAttribute('data-alt-used') !== '1') {
      img.setAttribute('data-alt-used', '1');
      img.src = alt;
    } else {
      img.onerror = null;
    }
  } catch (e) { /* ignore */ }
}

// ---------- Тосты ----------
function toast(msg, kind, ms) {
  var root = document.getElementById('toasts');
  if (!root) return;
  var el = document.createElement('div');
  el.className = 'toast' + (kind === 'error' ? ' toast-error' : '');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(function () {
    el.classList.add('is-out');
    setTimeout(function () { el.remove(); }, 240);
  }, ms || 2800);
}

// ---------- Маршруты ----------
function getRoute() {
  var raw = String(location.hash || '').replace(/^#\/?/, '');
  if (!raw) return { name: 'home' };
  var parts = raw.split('/').filter(Boolean);
  if (parts[0] === 'games') {
    if (parts.length === 1) return { name: 'games' };
    if (parts.length === 2) return { name: 'game', id: decodeURIComponent(parts[1]) };
  }
  if (parts[0] === 'user' && parts.length === 2) return { name: 'user', id: decodeURIComponent(parts[1]) };
  return { name: 'notfound' };
}
function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

// ---------- Модальные окна ----------
function showModal(cfg) {
  if (!modal) modalTrigger = document.activeElement;
  modal = cfg;
  renderModal();
}
function clearModalDom() {
  modal = null;
  var root = document.getElementById('modalRoot');
  if (root) root.innerHTML = '';
  if (!app.lightbox) document.body.classList.remove('modal-open');
}
function closeModal(restoreFocus) {
  if (!modal) return;
  clearModalDom();
  if (restoreFocus !== false && modalTrigger && document.contains(modalTrigger) && typeof modalTrigger.focus === 'function') {
    try { modalTrigger.focus(); } catch (e) { /* ignore */ }
  }
  if (restoreFocus !== false) modalTrigger = null;
}
function trapFocus(e) {
  var root = document.getElementById('modalRoot');
  var dlg = root && root.querySelector('.dialog');
  if (!dlg) return;
  var all = dlg.querySelectorAll('button, [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])');
  var f = [];
  for (var i = 0; i < all.length; i++) {
    if (!all[i].disabled && all[i].offsetParent !== null) f.push(all[i]);
  }
  if (!f.length) { e.preventDefault(); return; }
  var first = f[0], last = f[f.length - 1];
  var active = document.activeElement;
  if (e.shiftKey && (active === first || !dlg.contains(active))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (active === last || !dlg.contains(active))) { e.preventDefault(); first.focus(); }
}
function renderModal() {
  var root = document.getElementById('modalRoot');
  if (!root) return;
  if (!modal) {
    root.innerHTML = '';
    if (!app.lightbox) document.body.classList.remove('modal-open');
    return;
  }
  var html = '';
  if (modal.type === 'login') html = loginModalHtml();
  else if (modal.type === 'register') html = registerModalHtml();
  else if (modal.type === 'game-form') html = gameFormModalHtml();
  else if (modal.type === 'info-form') html = infoModalHtml();
  else if (modal.type === 'confirm') html = confirmModalHtml();
  else if (modal.type === 'account') html = accountModalHtml();
  else if (modal.type === 'steam') html = steamModalHtml();
  else if (modal.type === 'server') html = serverModalHtml();
  root.innerHTML = html;
  document.body.classList.add('modal-open');
  var dlg = root.querySelector('.dialog');
  if (!dlg) return;
  var overlay = root.querySelector('[data-overlay]');
  if (overlay) overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) closeModal(); });
  Array.prototype.forEach.call(root.querySelectorAll('[data-close]'), function (b) {
    b.addEventListener('click', function () { closeModal(); });
  });
  if (modal.type === 'login') bindLoginModal(dlg);
  else if (modal.type === 'register') bindRegisterModal(dlg);
  else if (modal.type === 'game-form') bindGameFormModal(dlg);
  else if (modal.type === 'info-form') bindInfoModal(dlg);
  else if (modal.type === 'confirm') bindConfirmModal(dlg);
  else if (modal.type === 'account') bindAccountModal(dlg);
  else if (modal.type === 'steam') bindSteamModal(dlg);
  else if (modal.type === 'server') bindServerModal(dlg);
  var auto = dlg.querySelector('[data-autofocus]') || dlg.querySelector('.field input:not([type="hidden"]), .field select, .field textarea') || dlg.querySelector('button');
  if (auto && !auto.disabled) {
    try {
      auto.focus();
      if (auto.tagName === 'INPUT' && auto.type !== 'password' && auto.type !== 'number' && auto.type !== 'file' && typeof auto.setSelectionRange === 'function') {
        var v = auto.value.length;
        auto.setSelectionRange(v, v);
      }
    } catch (e) { /* ignore */ }
  }
}
