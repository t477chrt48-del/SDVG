'use strict';
// Интерфейс: экраны, главная, библиотека игр, карточка игры, модальные окна и загрузка скриншотов.
// Общие помощники, состояние и связь с сервером — в core.js.

// ---------- Шапка: блок аккаунта ----------
function renderAdminSlot() {
  var slot = document.getElementById('adminSlot');
  if (!slot) return;
  if (app.user) {
    var u = app.user;
    var ids = userRoleIds(u);
    var roleNames = ids.map(function (id) { return roleById(id).name; }).join(', ');
    slot.innerHTML =
      '<button type="button" class="user-chip" id="accountBtn" aria-label="Аккаунт: ' + esc(u.name) + ', роли: ' + esc(roleNames) + '" title="Аккаунт и настройки">' +
        '<span class="chip-roles">' + roleBadgesHtml(ids) + '</span>' +
        avatarHtml(u, 'avatar-sm') +
        '<span class="user-name">' + esc(u.name) + '</span>' +
      '</button>' +
      '<button class="btn btn-ghost btn-sm" id="logoutBtn" type="button">Выйти</button>';
    document.getElementById('accountBtn').addEventListener('click', openAccountModal);
    document.getElementById('logoutBtn').addEventListener('click', logout);
  } else if (apiUrl) {
    slot.innerHTML =
      '<button class="btn btn-ghost btn-sm" id="loginBtn" type="button">Войти</button>' +
      '<button class="btn btn-primary btn-sm" id="registerBtn" type="button">Регистрация</button>';
    document.getElementById('loginBtn').addEventListener('click', function () { openLogin(); });
    document.getElementById('registerBtn').addEventListener('click', function () { openRegister(); });
  } else {
    slot.innerHTML = '';
  }
}

// Кнопка «Адрес сервера» в подвале — только для админа.
function renderFooterSlot() {
  var slot = document.getElementById('serverSettingsSlot');
  if (!slot) return;
  if (isAdmin()) {
    slot.innerHTML = '<span class="footer-dot" aria-hidden="true">·</span> <button type="button" class="link-btn" id="serverSettingsBtn">Адрес сервера</button>';
    document.getElementById('serverSettingsBtn').addEventListener('click', function () { openServerModal(false); });
  } else {
    slot.innerHTML = '';
  }
}

async function logout() {
  var token = authToken;
  clearSession();
  if (modal) closeModal(false);
  render();
  toast('Вы вышли из аккаунта');
  if (token) {
    try { await api('logout', { token: token }); } catch (e) { /* локальный выход уже выполнен */ }
  }
}

// ---------- Загрузка и отрисовка ----------
async function boot() {
  apiUrl = resolveApiUrl();
  authToken = getStoredToken();
  if (!apiUrl) {
    app.screen = 'setup';
    app.error = '';
    render();
    return;
  }
  app.screen = 'loading';
  app.error = '';
  render();
  try {
    if (authToken) {
      try {
        var me = await api('me');
        app.user = normalizeUser(me.user);
        if (me.data) applyServerData(me.data);
        if (me.setup) app.setup = me.setup;
      } catch (e) {
        if (e.code !== 'auth') throw e;
      }
    }
    if (!app.data) {
      var res = await api('getData');
      applyServerData(res.data);
      app.setup = res.setup || { initialized: true, needsCode: false };
    }
    app.screen = 'ready';
  } catch (e) {
    app.screen = 'error';
    app.error = e.message || 'Не удалось загрузить данные.';
  }
  render();
  handleSteamReturn();
}

function render() {
  var route = getRoute();
  var appEl = document.getElementById('app');
  if (!appEl) return;
  $$('.nav a').forEach(function (a) {
    var key = a.getAttribute('data-nav');
    var active = (key === 'home' && route.name === 'home') || (key === 'games' && (route.name === 'games' || route.name === 'game'));
    a.classList.toggle('is-active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  renderAdminSlot();
  renderFooterSlot();
  applyTheme();

  if (app.screen !== 'ready') {
    if (app.screen === 'setup') {
      appEl.innerHTML = setupScreenHtml();
      bindSetupScreen();
      document.title = 'СДВГ';
    } else if (app.screen === 'error') {
      appEl.innerHTML = errorScreenHtml();
      bindErrorScreen();
      document.title = 'СДВГ';
    } else {
      appEl.innerHTML = loadingScreenHtml();
      document.title = 'СДВГ';
    }
    lastRouteKey = null;
    return;
  }

  var routeKey = route.name + ':' + (route.id || '');
  var changed = routeKey !== lastRouteKey;
  if (route.name === 'home') {
    appEl.innerHTML = homeHtml();
    bindHome();
    document.title = 'СДВГ';
  } else if (route.name === 'games') {
    appEl.innerHTML = gamesPageHtml();
    bindGamesPage();
    document.title = 'СДВГ';
  } else if (route.name === 'game') {
    var game = findGame(route.id);
    if (game) {
      appEl.innerHTML = detailHtml(game);
      bindDetail(game);
      document.title = 'СДВГ';
    } else {
      appEl.innerHTML = missingGameHtml();
      document.title = 'СДВГ';
    }
  } else if (route.name === 'user') {
    var member = findParticipant(route.id);
    if (member) {
      appEl.innerHTML = userProfileHtml(member);
      bindUserProfile(member);
      document.title = 'СДВГ';
    } else {
      appEl.innerHTML = missingUserHtml();
      document.title = 'СДВГ';
    }
  } else {
    appEl.innerHTML = notFoundHtml();
    document.title = 'СДВГ';
  }
  if (app.lightbox) renderLightbox();
  else { var lr = document.getElementById('lightboxRoot'); if (lr) lr.innerHTML = ''; }
  if (!modal && !app.lightbox) document.body.classList.remove('modal-open');
  if (changed) {
    lastRouteKey = routeKey;
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
    var h = appEl.querySelector('h1');
    if (h) {
      h.setAttribute('tabindex', '-1');
      try { h.focus({ preventScroll: true }); } catch (e) { try { h.focus(); } catch (e2) { /* ignore */ } }
    }
  }
}

// ---------- Экраны подключения и загрузки ----------
function loadingScreenHtml() {
  return '<div class="screen-center" role="status"><div class="spinner" aria-hidden="true"></div><p>Загружаем данные с сервера…</p></div>';
}

function errorScreenHtml() {
  return '<section class="setup">' +
    '<p class="eyebrow">// нет связи</p>' +
    '<h1>Не удалось загрузить данные</h1>' +
    '<p class="lead">' + esc(app.error || 'Сервер не ответил.') + '</p>' +
    '<div class="hero-actions">' +
      '<button class="btn btn-primary" id="retryBtn" type="button">Повторить</button>' +
      (isAdmin() ? '<button class="btn btn-ghost" id="changeUrlBtn" type="button">Изменить адрес сервера</button>' : '') +
    '</div>' +
  '</section>';
}
function bindErrorScreen() {
  var r = document.getElementById('retryBtn');
  if (r) r.addEventListener('click', boot);
  var c = document.getElementById('changeUrlBtn');
  if (c) c.addEventListener('click', function () { openServerModal(true); });
}

function setupScreenHtml() {
  return '<section class="setup">' +
    '<p class="eyebrow">// подключение сервера</p>' +
    '<h1>Подключите Google-сервер</h1>' +
    '<p class="lead">Аккаунты, счётчик, участники, игры и скриншоты хранятся в Google Таблице через Apps Script. Сервер разворачивается один раз за пару минут.</p>' +
    '<ol class="steps">' +
      '<li>Откройте <strong>script.google.com</strong> → «Новый проект» и вставьте в файл <code>Код.gs</code> содержимое <code>apps-script/Code.gs</code> из папки сайта.</li>' +
      '<li>Нажмите «Развернуть» → «Новое развёртывание» → тип «Веб-приложение».</li>' +
      '<li>Укажите «Запуск от имени: Я» и «У кого есть доступ: Все», разрешите доступ и скопируйте ссылку, которая заканчивается на <code>/exec</code>.</li>' +
      '<li>Вставьте ссылку сюда — и зарегистрируйте первый аккаунт: он станет администратором.</li>' +
    '</ol>' +
    '<form id="setupForm" novalidate>' +
      '<div class="field">' +
        '<label for="apiUrlInput">Ссылка веб-приложения Apps Script</label>' +
        '<input id="apiUrlInput" type="url" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" aria-describedby="setupError">' +
      '</div>' +
      '<p class="form-error" id="setupError" role="alert"></p>' +
      '<div class="dialog-actions left"><button type="submit" class="btn btn-primary">Проверить и сохранить</button></div>' +
    '</form>' +
    '<p class="setup-note">Подробная инструкция по развёртыванию — в файле <code>apps-script/README.md</code> рядом с сайтом. Адрес сервера хранится только в этом браузере.</p>' +
  '</section>';
}
function bindSetupScreen() {
  var form = document.getElementById('setupForm');
  if (!form) return;
  var input = document.getElementById('apiUrlInput');
  var err = document.getElementById('setupError');
  var btn = form.querySelector('button[type=submit]');
  input.addEventListener('input', function () { err.textContent = ''; input.removeAttribute('aria-invalid'); });
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var ok = await testAndSaveServer(input.value, err, btn);
    if (ok) {
      clearSession();
      boot();
    } else {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  });
}

function looksLikeScriptUrl(u) {
  // Обычный адрес: https://script.google.com/macros/s/ID/exec;
  // у рабочих аккаунтов Google бывает https://script.google.com/a/macros/domain/s/ID/exec — подходит оба.
  return /^https?:\/\/[^\s]+\/exec(\?[^\s]*)?$/i.test(u);
}

async function testAndSaveServer(url, errEl, btn) {
  var u = String(url || '').trim();
  if (errEl) errEl.textContent = '';
  if (!u) { if (errEl) errEl.textContent = 'Вставьте ссылку веб-приложения Apps Script.'; return false; }
  if (!/^https?:\/\//i.test(u)) { if (errEl) errEl.textContent = 'Ссылка должна начинаться с https://'; return false; }
  if (!looksLikeScriptUrl(u)) {
    if (errEl) errEl.textContent = 'Это не похоже на ссылку веб-приложения Apps Script: она должна заканчиваться на /exec (например, https://script.google.com/macros/s/…/exec).';
    return false;
  }
  var oldText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Проверяем…'; }
  try {
    var res = await api('ping', {}, u);
    if (!res || res.service !== 'sdvg') throw apiError('bad-response', 'По этой ссылке отвечает не сервер СДВГ. Проверьте, что вставлен адрес именно вашего веб-приложения.');
    setStoredUrl(u);
    apiUrl = u;
    if (btn) { btn.disabled = false; btn.textContent = oldText; }
    return true;
  } catch (e) {
    if (errEl) errEl.textContent = e.message || 'Не удалось подключиться к серверу.';
    if (btn) { btn.disabled = false; btn.textContent = oldText; }
    return false;
  }
}

// ---------- Главная ----------
function homeHtml() {
  var st = siteData();
  var n = st.count;
  var shots = allShotsCount(st.games);
  var gameCount = st.games.length;
  var meta = gameCount || shots
    ? gameCount + ' ' + plural(gameCount, 'игра', 'игры', 'игр') + ' · ' + shots + ' ' + plural(shots, 'скриншот', 'скриншота', 'скриншотов')
    : 'В библиотеке пока нет игр';
  // Счётчик обновляется сам: он равен числу людей в списке «Участники».
  var scoreBody =
    '<div class="score-row">' +
      '<span class="score-num" id="serverCount">' + formatNum(n) + '</span>' +
      '<span class="score-word" id="serverCountWord">' + plural(n, 'участник', 'участника', 'участников') + '</span>' +
    '</div>' +
    '<p class="score-note">' + icon('user', 13) + ' Считается автоматически по списку участников</p>';
  var ny = (st.theme || 'normal') === 'newyear';
  return '' +
    '<section class="hero' + (ny ? ' hero-ny' : '') + '">' +
      '<div class="hero-main">' +
        '<p class="eyebrow">// игровое комьюнити</p>' +
        '<h1 class="hero-title">СДВГ</h1>' +
        '<p class="hero-lead">Собираемся на сервере, играем вместе и храним лучшие скриншоты в одном месте.</p>' +
        '<div class="scoreboard" role="group" aria-label="Участники на сервере">' +
          '<div class="score-head">' +
            '<span class="mono-label">Сейчас на сервере</span>' +
          '</div>' +
          scoreBody +
        '</div>' +
        '<div class="hero-actions">' +
          '<a class="btn btn-primary" href="#/games">' + icon('gamepad', 18) + ' Открыть библиотеку игр</a>' +
          '<span class="hero-meta">' + meta + '</span>' +
        '</div>' +
      '</div>' +
      '<aside class="participants" aria-labelledby="participantsTitle">' +
        '<span class="p-tab" aria-hidden="true">Участники · ' + st.participants.length + '</span>' +
        '<div class="p-body">' +
          '<div class="panel-head">' +
            '<h2 id="participantsTitle">Участники</h2>' +
            '<span class="pill" aria-label="Человек в списке: ' + st.participants.length + '">' + st.participants.length + '</span>' +
          '</div>' +
          participantsHtml() +
        '</div>' +
      '</aside>' +
      nyBlockHtml() +
    '</section>' +
    topSteamHtml();
}

function participantsHtml() {
  var list = siteData().participants;
  var rows = list.map(function (p, i) {
    var roleIds = Array.isArray(p.roles) ? p.roles : [];
    var badges = roleIds.length ? '<span class="person-roles">' + roleBadgesHtml(roleIds) + '</span>' : '';
    var steamLine = p.steam ? '<span class="person-steam">' + steamMiniHtml(p.steam) + '</span>' : '';
    return '<li class="person person-click" data-open-profile="' + esc(p.id) + '" tabindex="0" role="link" aria-label="Открыть профиль ' + esc(p.name) + '">' +
      '<span class="person-idx" aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span>' +
      avatarHtml(p) +
      '<span class="person-main">' +
        '<span class="person-name">' + esc(p.name) + '</span>' +
        badges +
        steamLine +
      '</span>' +
      (!isAdmin()
        ? ''
        : p.userId
          ? '<span class="person-lock" title="Зарегистрированный участник — убирается вместе с аккаунтом в разделе «Пользователи»" aria-label="Зарегистрированный участник">' + icon('user', 14) + '</span>'
          : '<button type="button" class="person-remove" data-remove-person="' + esc(p.id) + '" aria-label="Удалить участника ' + esc(p.name) + '" title="Удалить">' + icon('x', 15) + '</button>') +
    '</li>';
  }).join('');
  var body = list.length
    ? '<ul class="people" id="peopleList">' + rows + '</ul>'
    : '<div class="empty-mini">' + (isAdmin() ? 'Пока никого. Зарегистрированные пользователи появятся здесь сами, а вписать участника без аккаунта можно в поле ниже.' : 'Список пока пуст. Он пополняется при регистрации.') + '</div>';
  var foot = isAdmin()
    ? '<form class="person-form" id="personForm" novalidate>' +
        '<input id="personInput" name="name" type="text" maxlength="' + MAX_NAME + '" placeholder="Имя участника" autocomplete="off" aria-label="Имя нового участника" aria-describedby="personError">' +
        '<button type="submit" class="btn btn-primary btn-sm">' + icon('plus', 15) + ' Добавить</button>' +
      '</form>' +
      '<p class="form-error" id="personError" role="alert"></p>'
    : '<p class="panel-note">' + icon('lock', 13) + '<span>Вписывать и удалять участников может админ.</span></p>';
  return body + foot;
}

function bindHome() {
  var form = document.getElementById('personForm');
  if (form) {
    var nameInput = document.getElementById('personInput');
    var nameErr = document.getElementById('personError');
    var addBtn = form.querySelector('button[type=submit]');
    nameInput.addEventListener('input', function () {
      nameErr.textContent = '';
      nameInput.removeAttribute('aria-invalid');
    });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (addBtn && addBtn.disabled) return;
      var name = clampText(nameInput.value, MAX_NAME);
      if (!name) {
        nameErr.textContent = 'Введите имя участника.';
        nameInput.setAttribute('aria-invalid', 'true');
        nameInput.focus();
        return;
      }
      if (addBtn) addBtn.disabled = true;
      try {
        var res = await api('addParticipant', { name: name });
        applyServerData(res.data);
        render();
        toast('Участник добавлен');
        var again = document.getElementById('personInput');
        if (again) again.focus();
      } catch (ex) {
        if (ex.code === 'forbidden' || ex.code === 'auth') {
          toast(ex.message, 'error', 4200);
          if (ex.code === 'forbidden') boot(); else render();
          return;
        }
        if (document.contains(nameErr)) {
          nameErr.textContent = ex.message || 'Не удалось добавить участника.';
          nameInput.setAttribute('aria-invalid', 'true');
          nameInput.focus();
        }
        if (addBtn && document.contains(addBtn)) addBtn.disabled = false;
      }
    });
  }

  var people = document.getElementById('peopleList');
  if (people) {
    people.addEventListener('click', async function (e) {
      var btn = e.target.closest ? e.target.closest('[data-remove-person]') : null;
      if (!btn || btn.disabled) return;
      var id = btn.getAttribute('data-remove-person');
      btn.disabled = true;
      try {
        var res = await api('removeParticipant', { id: id });
        applyServerData(res.data);
        render();
        toast('Участник удалён');
      } catch (ex) {
        if (ex.code === 'not-found') { toast('Участник уже удалён — список обновлён', 'error', 3500); boot(); return; }
        toast(ex.message || 'Не удалось удалить участника.', 'error', 4200);
        if (document.contains(btn)) btn.disabled = false;
        if (ex.code === 'forbidden') boot();
      }
    });
  }
  var peopleProfiles = document.getElementById('peopleList');
  if (peopleProfiles) {
    peopleProfiles.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      if (e.target.closest('[data-remove-person]')) return;
      var row = e.target.closest('[data-open-profile]');
      if (!row) return;
      go('#/user/' + encodeURIComponent(row.getAttribute('data-open-profile')));
    });
    peopleProfiles.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest && e.target.closest('[data-remove-person]')) return;
      var row = e.target.closest ? e.target.closest('[data-open-profile]') : null;
      if (row && e.target === row) { e.preventDefault(); go('#/user/' + encodeURIComponent(row.getAttribute('data-open-profile'))); }
    });
  }
  bindNyTree();
}

// ---------- Страница «Игры и скриншоты» ----------
function filteredGames() {
  var q = app.query.trim().toLowerCase();
  return siteData().games.filter(function (g) {
    if (app.status && g.status !== app.status) return false;
    if (!q) return true;
    return g.title.toLowerCase().indexOf(q) !== -1 || g.genre.toLowerCase().indexOf(q) !== -1;
  }).sort(function (a, b) { return b.createdAt - a.createdAt; });
}

function chipHtml(status, label) {
  var all = siteData().games;
  var count = status ? all.filter(function (g) { return g.status === status; }).length : all.length;
  var on = app.status === status;
  return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" data-status="' + esc(status) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
    esc(label) + '<span class="chip-count">' + count + '</span></button>';
}

function gamesPageHtml() {
  return '' +
    '<section class="page-head">' +
      '<div class="page-head-text">' +
        '<p class="eyebrow">// библиотека</p>' +
        '<h1>Игры и скриншоты</h1>' +
        '<p class="lead">Во что играем на сервере и как это выглядит. У каждой игры — своя карточка и галерея скриншотов.</p>' +
      '</div>' +
      '<button class="btn btn-primary" id="addGameBtn" type="button">' + icon('plus', 18) + ' Добавить игру</button>' +
    '</section>' +
    '<div class="toolbar">' +
      '<label class="search" for="gameSearch">' + icon('search', 18) +
        '<input id="gameSearch" type="search" placeholder="Поиск по названию или жанру" value="' + esc(app.query) + '" autocomplete="off" aria-label="Поиск игр">' +
      '</label>' +
      '<div class="chips" role="group" aria-label="Фильтр по статусу">' +
        chipHtml('', 'Все') + STATUSES.map(function (s) { return chipHtml(s, s); }).join('') +
      '</div>' +
    '</div>' +
    '<div id="gamesWrap">' + gamesWrapHtml() + '</div>';
}

function gamesWrapHtml() {
  var all = siteData().games;
  if (!all.length) return emptyLibraryHtml();
  var list = filteredGames();
  var filtered = app.query.trim() !== '' || app.status !== '';
  var head = '<p class="result-count" id="resultCount" role="status">' +
    (filtered
      ? 'Найдено: ' + list.length + ' из ' + all.length
      : 'Всего: ' + all.length + ' ' + plural(all.length, 'игра', 'игры', 'игр')) +
    '</p>';
  if (!list.length) {
    return head +
      '<div class="empty narrow">' +
        '<h2>Ничего не нашлось</h2>' +
        '<p>Попробуйте изменить запрос или сбросить фильтр.</p>' +
        '<button class="btn btn-ghost" id="resetFiltersBtn" type="button">Сбросить фильтр</button>' +
      '</div>';
  }
  return head + '<div class="game-grid">' + list.map(gameCardHtml).join('') + '</div>';
}

function emptyLibraryHtml() {
  var adminPart = isAdmin()
    ? '<button class="btn btn-primary" id="addGameEmptyBtn" type="button">' + icon('plus', 18) + ' Добавить первую игру</button>'
    : (app.user
        ? '<p class="empty-note">Добавлять игры и скриншоты может только админ.</p>'
        : '<button class="btn btn-primary" id="loginFromEmptyBtn" type="button">' + icon('lock', 18) + ' Войти, чтобы добавить игру</button>' +
          '<p class="empty-note">Первый зарегистрированный аккаунт становится админом.</p>');
  return '<div class="empty">' +
    '<div class="empty-icon" aria-hidden="true">' + icon('gamepad', 34) + '</div>' +
    '<h2>Библиотека пока пуста</h2>' +
    '<p>Здесь появятся игры сервера и их скриншоты. ' + (isAdmin() ? 'Начните с первой игры.' : 'Добавить первую игру может админ.') + '</p>' +
    adminPart +
  '</div>';
}

function shotImg(shot, alt, extra) {
  return '<img src="' + esc(shot.url) + '" data-alt="' + esc(shot.altUrl || '') + '" onerror="sdvgImgFallback(this)" alt="' + esc(alt) + '"' + (extra || '') + '>';
}

function gameCardHtml(g) {
  var cover = g.screenshots.length
    ? shotImg(g.screenshots[0], '', ' loading="lazy"')
    : '<div class="cover-ph ph-' + (hashInt(g.id) % 6) + '" aria-hidden="true"><span>' + esc(initials(g.title)) + '</span></div>';
  var genre = g.genre ? '<span class="game-genre">' + esc(g.genre) + '</span>' : '';
  var desc = g.description ? '<p class="game-desc">' + esc(g.description) + '</p>' : '';
  var shots = g.screenshots.length
    ? '<span class="shot-count" title="Скриншотов: ' + g.screenshots.length + '">' + icon('image', 14) + g.screenshots.length + '</span>'
    : '';
  return '<a class="game-card" href="#/games/' + encodeURIComponent(g.id) + '">' +
    '<div class="game-cover">' + cover +
      '<span class="status-badge ' + STATUS_CLASS[g.status] + '"><i></i>' + esc(g.status) + '</span>' +
      shots +
    '</div>' +
    '<div class="game-body">' + genre + '<h3 class="game-title">' + esc(g.title) + '</h3>' + desc + '</div>' +
  '</a>';
}

function addGameClick() {
  if (isAdmin()) { openGameForm(); return; }
  if (app.user) { toast('Добавлять игры может только админ.', 'error'); return; }
  openLogin(function () {
    if (isAdmin()) openGameForm();
    else toast('Вы вошли как участник. Добавлять игры может только админ.', 'error', 4200);
  });
}

function bindGamesPage() {
  [$('#addGameBtn'), $('#addGameEmptyBtn')].forEach(function (b) {
    if (b) b.addEventListener('click', addGameClick);
  });
  var loginEmpty = $('#loginFromEmptyBtn');
  if (loginEmpty) loginEmpty.addEventListener('click', function () {
    openLogin(function () { if (isAdmin()) openGameForm(); });
  });
  var search = $('#gameSearch');
  if (search) {
    search.addEventListener('input', function () {
      app.query = search.value;
      updateGamesWrap();
    });
  }
  $$('.chip[data-status]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      app.status = chip.getAttribute('data-status') || '';
      updateChips();
      updateGamesWrap();
    });
  });
  bindGamesWrap();
}

function bindGamesWrap() {
  var reset = $('#resetFiltersBtn');
  if (reset) reset.addEventListener('click', function () {
    app.query = '';
    app.status = '';
    render();
    var s = $('#gameSearch');
    if (s) s.focus();
  });
}
function updateGamesWrap() {
  var wrap = $('#gamesWrap');
  if (!wrap) return;
  wrap.innerHTML = gamesWrapHtml();
  bindGamesWrap();
}
function updateChips() {
  $$('.chip[data-status]').forEach(function (chip) {
    var on = (chip.getAttribute('data-status') || '') === app.status;
    chip.classList.toggle('is-active', on);
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

// ---------- Страница игры ----------
function detailHtml(g) {
  var shots = g.screenshots;
  var shotsHtml;
  if (shots.length) {
    shotsHtml = '<div class="shots">' + shots.map(function (s, i) {
      return '<figure class="shot">' +
        '<button type="button" class="shot-open" data-shot-index="' + i + '" aria-label="Открыть скриншот ' + (i + 1) + ' на весь экран">' +
          shotImg(s, 'Скриншот ' + (i + 1) + ': ' + g.title, ' loading="lazy"') +
        '</button>' +
        (isAdmin()
          ? '<button type="button" class="shot-del" data-del-shot="' + esc(s.id) + '" aria-label="Удалить скриншот ' + (i + 1) + '" title="Удалить скриншот">' + icon('trash', 15) + '</button>'
          : '') +
      '</figure>';
    }).join('') + '</div>';
  } else {
    shotsHtml = '<div class="empty-inline">' +
      '<p class="empty-inline-title">Скриншотов пока нет</p>' +
      '<p>' + (app.user ? 'Добавьте первые — они появятся здесь.' : 'Пока никто не добавил скриншоты. Войдите в аккаунт, чтобы загрузить свои.') + '</p>' +
    '</div>';
  }
  // Скриншоты могут добавлять все вошедшие участники; гостю предлагаем войти.
  var drop;
  if (app.user) {
    drop = '<div class="dropzone" id="dropzone" role="button" tabindex="0" aria-label="Добавить скриншоты">' +
        '<span class="dropzone-icon" aria-hidden="true">' + icon('upload', 26) + '</span>' +
        '<span class="dropzone-text"><strong>Добавить скриншоты</strong><span>Перетащите файлы сюда или нажмите · PNG, JPG, WebP · можно несколько сразу</span></span>' +
      '</div>' +
      '<input type="file" id="shotInput" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" aria-label="Выбрать скриншоты" multiple hidden>' +
      '<p class="form-error" id="shotError" role="alert"></p>';
  } else {
    drop = '<div class="dropzone dropzone-guest" id="dropzoneLogin" role="button" tabindex="0" aria-label="Войти, чтобы добавлять скриншоты">' +
        '<span class="dropzone-icon" aria-hidden="true">' + icon('lock', 26) + '</span>' +
        '<span class="dropzone-text"><strong>Добавлять скриншоты могут все участники</strong><span>Войдите в аккаунт — и здесь появится загрузка скриншотов</span></span>' +
      '</div>';
  }
  var date = formatDate(g.createdAt);
  return '' +
    '<a class="back" href="#/games">' + icon('arrow-left', 16) + ' Все игры</a>' +
    '<header class="detail-head">' +
      '<div class="detail-title-row">' +
        '<h1>' + esc(g.title) + '</h1>' +
        (isAdmin()
          ? '<div class="detail-actions">' +
              '<button type="button" class="btn btn-soft btn-sm" id="editGameBtn">' + icon('pencil', 15) + ' Редактировать</button>' +
              '<button type="button" class="btn btn-danger btn-sm" id="deleteGameBtn">' + icon('trash', 15) + ' Удалить</button>' +
            '</div>'
          : '') +
      '</div>' +
      '<div class="badges">' +
        '<span class="status-badge static ' + STATUS_CLASS[g.status] + '"><i></i>' + esc(g.status) + '</span>' +
        (g.genre ? '<span class="genre-tag">' + esc(g.genre) + '</span>' : '') +
        (date ? '<span class="meta-mono">добавлено ' + esc(date) + '</span>' : '') +
      '</div>' +
      (g.description ? '<p class="detail-desc">' + esc(g.description) + '</p>' : '') +
    '</header>' +
    '<section class="shots-section" aria-labelledby="shotsTitle">' +
      '<div class="section-head">' +
        '<h2 id="shotsTitle">Скриншоты <span class="pill">' + shots.length + '</span></h2>' +
      '</div>' +
      shotsHtml +
      drop +
    '</section>' +
    infoSectionHtml(g);
}

// Текст с разметкой: [слово](https://адрес) — ссылка, **текст** — жирный, *текст* — курсив,
// ||#текст|| — скрытый текст (открывается и закрывается нажатием). Внутри слова-ссылки и скрытого
// текста разметка тоже работает. Сначала экранируем весь HTML, спец-куски прячем в плейсхолдеры.
function renderInfoEmphasis(html) {
  return html
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>') // **жирный**
    .replace(/\*([^*\n]+?)\*/g, '<em>$1</em>');             // *курсив*
}
function renderInfoInline(html) {
  var tokens = [];
  function stash(tokenHtml) {
    tokens.push(tokenHtml);
    return '\u0000' + (tokens.length - 1) + '\u0000';
  }
  // Скрытый текст: ||#секрет|| (а также ||секрет|| и ||#секрет#||). Внутри — обычная разметка.
  html = html.replace(/\|\|#?([\s\S]+?)#?\|\|/g, function (m, inner) {
    return stash('<span class="info-spoiler" role="button" tabindex="0" aria-expanded="false" title="Нажмите, чтобы показать">' +
      '<span class="info-spoiler-body">' + renderInfoInline(inner) + '</span></span>');
  });
  // Ссылки: [слово](https://адрес); в слове-ссылке работают **жирный** и *курсив*.
  html = html.replace(/\[([^\[\]\n]{1,160})\]\(\s*(https?:\/\/[^\s<>]+?)\s*\)/g, function (m, label, url) {
    return stash('<a class="info-link" href="' + url + '" target="_blank" rel="noopener noreferrer">' + renderInfoEmphasis(label) + '</a>');
  });
  html = renderInfoEmphasis(html);
  return html.replace(/\u0000(\d+)\u0000/g, function (m, i) { return tokens[+i] || ''; });
}
function renderInfoHtml(text) {
  var s = String(text || '').replace(/\r\n/g, '\n');
  if (!s.trim()) return '';
  return renderInfoInline(esc(s)).replace(/\n/g, '<br>');
}
function toggleInfoSpoiler(sp) {
  var open = sp.classList.toggle('is-open');
  sp.setAttribute('aria-expanded', open ? 'true' : 'false');
  sp.title = open ? 'Нажмите, чтобы скрыть' : 'Нажмите, чтобы показать';
}
function onInfoSpoilerClick(e) {
  var sp = e.target && e.target.closest ? e.target.closest('.info-spoiler') : null;
  if (!sp) return;
  var link = e.target.closest ? e.target.closest('a') : null;
  if (link && sp.contains(link)) {
    // Ссылка в открытом скрытом тексте открывается как обычно; в закрытом — сначала открываем.
    if (!sp.classList.contains('is-open')) { e.preventDefault(); toggleInfoSpoiler(sp); }
    return;
  }
  toggleInfoSpoiler(sp);
}
function onInfoSpoilerKeydown(e) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  var t = e.target;
  if (!t || !t.classList || !t.classList.contains('info-spoiler')) return;
  e.preventDefault();
  toggleInfoSpoiler(t);
}

// Блок «Информация» на странице игры — после скриншотов.
function infoSectionHtml(g) {
  var html = renderInfoHtml(g.info);
  var admin = isAdmin();
  var body = html
    ? '<div class="info-text" id="gameInfoText">' + html + '</div>'
    : '<p class="info-empty">' + (admin ? 'Текст ещё не добавлен. Нажмите «Добавить информацию», чтобы заполнить блок.' : 'Информация пока не добавлена.') + '</p>';
  return '<section class="info-section" aria-labelledby="infoTitle">' +
    '<div class="section-head">' +
      '<h2 id="infoTitle">Информация</h2>' +
      (admin ? '<button type="button" class="btn btn-soft btn-sm" id="editInfoBtn">' + icon('pencil', 15) + ' ' + (html ? 'Редактировать' : 'Добавить информацию') + '</button>' : '') +
    '</div>' +
    body +
  '</section>';
}

function openInfoForm(game) {
  showModal({ type: 'info-form', game: game || null, error: '' });
}
function infoModalHtml() {
  var m = modal;
  var g = m.game;
  var text = g ? (g.info || '') : '';
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
      '<h2 id="dlgTitle">Информация к игре' + (g && g.title ? ' «' + esc(g.title) + '»' : '') + '</h2>' +
      '<p class="dialog-lead">Блок появится на странице игры сразу после скриншотов. Ссылку можно спрятать в слове: напишите <code>[слово](https://адрес)</code> — на сайте слово станет ссылкой. Жирный текст — <code>**текст**</code>, курсив — <code>*текст*</code> (работают и внутри слова-ссылки). Скрытый текст — <code>||#секрет||</code>: показывается по нажатию, а повторное нажатие снова его скрывает. Менять этот блок может только админ.</p>' +
      '<form id="infoForm" novalidate>' +
        '<div class="field">' +
          '<label for="infoText">Текстовая информация</label>' +
          '<textarea id="infoText" maxlength="3000" rows="7" placeholder="Например: Сервер вайпается каждую пятницу.&#10;**Важно:** сборка модов и правила — [здесь](https://example.com/mods)." aria-describedby="infoHint infoError">' + esc(text) + '</textarea>' +
        '</div>' +
        '<p class="dialog-hint" id="infoHint">Разметка: <code>[слово](https://адрес)</code> — ссылка (только http:// и https://, откроется в новой вкладке; внутри слова-ссылки работают <code>**жирный**</code> и <code>*курсив*</code>), <code>**текст**</code> — жирный, <code>*текст*</code> — курсив, <code>||#текст||</code> — скрытый текст (нажмите, чтобы открыть или снова скрыть). Обычный текст выводится как есть, переносы строк сохраняются. Оставьте поле пустым, чтобы убрать блок.</p>' +
        '<div class="info-preview"><span class="mono-label">Предпросмотр</span><div class="info-text" id="infoPreview"></div></div>' +
        '<p class="form-error" id="infoError" role="alert">' + esc(m.error || '') + '</p>' +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-ghost" data-close>Отмена</button>' +
          '<button type="submit" class="btn btn-primary">Сохранить</button>' +
        '</div>' +
      '</form>' +
    '</div>' +
  '</div>';
}
function bindInfoModal(dlg) {
  var form = $('#infoForm', dlg), text = $('#infoText', dlg), err = $('#infoError', dlg), preview = $('#infoPreview', dlg);
  var btn = form.querySelector('button[type=submit]');
  function updatePreview() {
    var html = renderInfoHtml(text.value);
    preview.innerHTML = html || '<span class="info-preview-empty">Здесь появится, как текст будет выглядеть на странице.</span>';
  }
  text.addEventListener('input', function () {
    if (document.contains(err)) err.textContent = '';
    updatePreview();
  });
  updatePreview();
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    var m = modal;
    if (!m || m.type !== 'info-form' || !m.game) return;
    var value = String(text.value || '').replace(/\r\n/g, '\n').trim();
    if (value.length > 3000) {
      err.textContent = 'Слишком длинный текст: максимум 3000 символов.';
      text.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Сохраняем…';
    try {
      var res = await api('setGameInfo', { id: m.game.id, info: value });
      applyServerData(res.data);
      clearModalDom();
      modalTrigger = null;
      render();
      toast(value ? 'Информация сохранена' : 'Информация очищена');
    } catch (ex) {
      if (document.contains(err)) err.textContent = (ex && ex.message) || 'Не удалось сохранить информацию.';
      if (document.contains(btn)) { btn.disabled = false; btn.textContent = 'Сохранить'; }
      if (ex && ex.code === 'not-found') { clearModalDom(); modalTrigger = null; boot(); }
    }
  });
}

function bindDetail(game) {
  var gameId = game.id;
  var editBtn = document.getElementById('editGameBtn');
  if (editBtn) editBtn.addEventListener('click', function () {
    var g = findGame(gameId);
    if (g) openGameForm(g);
  });
  var infoBtn = document.getElementById('editInfoBtn');
  if (infoBtn) infoBtn.addEventListener('click', function () {
    var g = findGame(gameId);
    if (g) openInfoForm(g);
  });
  var delBtn = document.getElementById('deleteGameBtn');
  if (delBtn) delBtn.addEventListener('click', function () {
    var g = findGame(gameId);
    if (!g) return;
    var cnt = g.screenshots.length;
    openConfirm({
      title: 'Удалить игру?',
      text: 'Игра «' + g.title + '»' + (cnt ? ' и все её скриншоты (' + cnt + ' шт.)' : '') + ' будут удалены с сайта и с Google Диска. Это действие нельзя отменить.',
      confirmLabel: 'Удалить игру',
      onConfirm: async function () {
        try {
          var res = await api('deleteGame', { id: gameId });
          applyServerData(res.data);
          toast('Игра удалена');
          go('#/games');
        } catch (ex) {
          toast(ex.message || 'Не удалось удалить игру.', 'error', 4500);
          if (ex.code === 'not-found') boot();
        }
      }
    });
  });
  var shotsBox = $('.shots');
  if (shotsBox) shotsBox.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var del = e.target.closest('[data-del-shot]');
    if (del) { deleteShot(gameId, del.getAttribute('data-del-shot')); return; }
    var open = e.target.closest('[data-shot-index]');
    if (open) openLightbox(parseInt(open.getAttribute('data-shot-index'), 10), open);
  });
  var zone = document.getElementById('dropzone');
  var input = document.getElementById('shotInput');
  if (zone && input) {
    zone.addEventListener('click', function () { input.click(); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', function () {
      var files = input.files;
      input.value = '';
      handleShotFiles(gameId, files);
    });
    zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('is-drag'); });
    zone.addEventListener('dragleave', function () { zone.classList.remove('is-drag'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('is-drag');
      var files = e.dataTransfer ? e.dataTransfer.files : null;
      if (files && files.length) handleShotFiles(gameId, files);
    });
  }
  // Гость видит приглашение войти — после входа страница перерисуется с загрузкой скриншотов.
  var guestZone = document.getElementById('dropzoneLogin');
  if (guestZone) {
    var askLogin = function () { openLogin(function () { render(); }); };
    guestZone.addEventListener('click', askLogin);
    guestZone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); askLogin(); }
    });
  }
}

function deleteShot(gameId, shotId) {
  var g = findGame(gameId);
  if (!g) return;
  var idx = -1;
  for (var i = 0; i < g.screenshots.length; i++) if (g.screenshots[i].id === shotId) { idx = i; break; }
  if (idx === -1) return;
  openConfirm({
    title: 'Удалить скриншот?',
    text: 'Скриншот ' + (idx + 1) + ' из игры «' + g.title + '» будет удалён с сайта и с Google Диска. Это действие нельзя отменить.',
    confirmLabel: 'Удалить скриншот',
    onConfirm: async function () {
      try {
        var res = await api('deleteScreenshot', { gameId: gameId, shotId: shotId });
        applyServerData(res.data);
        toast('Скриншот удалён');
        render();
      } catch (ex) {
        toast(ex.message || 'Не удалось удалить скриншот.', 'error', 4500);
        if (ex.code === 'not-found') boot();
      }
    }
  });
}

// ---------- Загрузка и сжатие скриншотов ----------
function setShotError(text) {
  var el = document.getElementById('shotError');
  if (el) el.textContent = text || '';
}

function loadImageFile(file) {
  return new Promise(function (resolve, reject) {
    var url = null;
    try { url = URL.createObjectURL(file); } catch (e) { reject(apiError('image', 'decode')); return; }
    var img = new Image();
    img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = function () { URL.revokeObjectURL(url); reject(apiError('image', 'decode')); };
    img.src = url;
  });
}

function optimizeImage(file) {
  return loadImageFile(file).then(function (img) {
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    if (!w || !h) throw apiError('image', 'decode');
    var scale = Math.min(1, MAX_SHOT_DIM / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale));
    var ch = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d');
    if (!ctx) throw apiError('image', 'canvas');
    ctx.fillStyle = '#15122a';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    var data = '';
    try { data = canvas.toDataURL('image/webp', SHOT_QUALITY); } catch (e) { data = ''; }
    if (!data || data.indexOf('data:image/webp') !== 0) {
      data = canvas.toDataURL('image/jpeg', SHOT_QUALITY);
    }
    if (!data || data.indexOf('data:image/') !== 0 || data.length < 32) throw apiError('image', 'encode');
    return { src: data, w: cw, h: ch };
  });
}

// Аватар: вырезаем квадрат по центру и сжимаем до 384×384 (WebP, при необходимости JPEG).
function resizeAvatarFile(file) {
  return loadImageFile(file).then(function (img) {
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    if (!w || !h) throw apiError('image', 'decode');
    var side = Math.min(w, h);
    var sx = Math.round((w - side) / 2);
    var sy = Math.round((h - side) / 2);
    var out = 384;
    var canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    var ctx = canvas.getContext('2d');
    if (!ctx) throw apiError('image', 'canvas');
    ctx.fillStyle = '#15122a';
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
    var data = '';
    try { data = canvas.toDataURL('image/webp', 0.86); } catch (e) { data = ''; }
    if (!data || data.indexOf('data:image/webp') !== 0) data = canvas.toDataURL('image/jpeg', 0.86);
    if (!data || data.indexOf('data:image/') !== 0 || data.length < 32) throw apiError('image', 'encode');
    return data;
  });
}

async function handleShotFiles(gameId, files) {
  var game = findGame(gameId);
  if (!game) return;
  var all = Array.prototype.slice.call(files || []);
  if (!all.length) return;
  var images = all.filter(function (f) { return f && typeof f.type === 'string' && f.type.indexOf('image/') === 0; });
  var skipped = all.length - images.length;
  if (!images.length) {
    setShotError('Это не изображения. Подойдут PNG, JPG, WebP, GIF или BMP.');
    toast('Файлы не добавлены: это не изображения', 'error');
    return;
  }
  var zone = document.getElementById('dropzone');
  if (zone) {
    zone.classList.add('is-busy');
    zone.setAttribute('aria-busy', 'true');
    var strong = zone.querySelector('strong');
    if (strong) strong.textContent = 'Загружаю скриншоты…';
  }
  setShotError('');

  var added = 0, failed = 0, errorMsg = '';
  for (var i = 0; i < images.length; i++) {
    if (!findGame(gameId)) { errorMsg = 'Игра была удалена, пока шла загрузка.'; break; }
    try {
      var shot = await optimizeImage(images[i]);
      var res = await api('addScreenshot', { gameId: gameId, dataUrl: shot.src, width: shot.w, height: shot.h });
      applyServerData(res.data);
      added++;
    } catch (ex) {
      if (ex && ex.code === 'image') { failed++; continue; }
      errorMsg = (ex && ex.message) || 'Не удалось загрузить скриншот.';
      break;
    }
  }

  render();
  if (errorMsg) {
    setShotError(errorMsg + (added ? ' До ошибки добавлено: ' + added + '.' : ''));
    toast(errorMsg, 'error', 5000);
  }
  if (added) {
    var msg = 'Добавлено ' + added + ' ' + plural(added, 'скриншот', 'скриншота', 'скриншотов');
    if (failed) msg += ', не удалось прочитать файлов: ' + failed;
    if (skipped) msg += ', пропущено не-изображений: ' + skipped;
    toast(msg);
  } else if (!errorMsg && skipped && !failed) {
    setShotError('Это не изображения. Подойдут PNG, JPG, WebP, GIF или BMP.');
    toast('Скриншоты не добавлены', 'error');
  } else if (!errorMsg && failed) {
    setShotError('Не удалось прочитать изображения. Попробуйте PNG или JPG.');
    toast('Скриншоты не добавлены', 'error');
  }
}

// ---------- Служебные страницы ----------
function missingGameHtml() {
  return '<div class="notfound">' +
    '<h1>Игра не найдена</h1>' +
    '<p>Возможно, её удалили или ссылка устарела.</p>' +
    '<a class="btn btn-primary" href="#/games">К библиотеке игр</a>' +
  '</div>';
}
function notFoundHtml() {
  return '<div class="notfound">' +
    '<h1>Страница не найдена</h1>' +
    '<p>Такого адреса на сайте нет. Начните с главной или откройте библиотеку игр.</p>' +
    '<a class="btn btn-primary" href="#/">На главную</a>' +
  '</div>';
}

// ---------- Окна входа и регистрации ----------
function openLogin(after, error) {
  showModal({ type: 'login', error: error || '', after: typeof after === 'function' ? after : null });
}
function loginModalHtml() {
  var m = modal;
  var noUsers = app.setup && app.setup.initialized === false;
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
      '<span class="dialog-icon" aria-hidden="true">' + icon('user', 22) + '</span>' +
      '<h2 id="dlgTitle">Вход в аккаунт</h2>' +
      '<p class="dialog-lead">' + (noUsers ? 'Аккаунтов пока нет — первый зарегистрированный станет администратором.' : 'Войдите, чтобы управлять сайтом, если у вас есть права админа.') + '</p>' +
      '<form id="loginForm" novalidate>' +
        '<div class="field">' +
          '<label for="loginName">Логин</label>' +
          '<input id="loginName" name="login" type="text" maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Например, anya" aria-describedby="loginError">' +
        '</div>' +
        '<div class="field">' +
          '<label for="loginPass">Пароль</label>' +
          '<input id="loginPass" name="password" type="password" maxlength="72" autocomplete="current-password" placeholder="Ваш пароль" aria-describedby="loginError">' +
        '</div>' +
        '<p class="form-error" id="loginError" role="alert">' + esc(m.error || '') + '</p>' +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-ghost" data-close>Отмена</button>' +
          '<button type="submit" class="btn btn-primary">Войти</button>' +
        '</div>' +
      '</form>' +
      '<p class="dialog-switch">Нет аккаунта? <button type="button" class="link-btn" id="toRegister">Зарегистрироваться</button></p>' +
    '</div>' +
  '</div>';
}
function bindLoginModal(dlg) {
  var form = $('#loginForm', dlg), login = $('#loginName', dlg), pass = $('#loginPass', dlg), err = $('#loginError', dlg);
  var btn = form.querySelector('button[type=submit]');
  var toReg = $('#toRegister', dlg);
  function clearOnInput(el) {
    el.addEventListener('input', function () {
      if (document.contains(err)) err.textContent = '';
      el.removeAttribute('aria-invalid');
    });
  }
  clearOnInput(login);
  clearOnInput(pass);
  if (toReg) toReg.addEventListener('click', function () {
    var after = modal ? modal.after : null;
    clearModalDom();
    modalTrigger = null;
    openRegister(after);
  });
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    err.textContent = '';
    var l = String(login.value || '').trim().toLowerCase();
    var p = String(pass.value || '');
    if (!l) { err.textContent = 'Введите логин.'; login.setAttribute('aria-invalid', 'true'); login.focus(); return; }
    if (!p) { err.textContent = 'Введите пароль.'; pass.setAttribute('aria-invalid', 'true'); pass.focus(); return; }
    btn.disabled = true;
    btn.textContent = 'Входим…';
    try {
      var res = await api('login', { login: l, password: p });
      var after = modal ? modal.after : null;
      setSession(res.token, res.user);
      if (res.data) applyServerData(res.data);
      if (res.setup) app.setup = res.setup;
      clearModalDom();
      modalTrigger = null;
      render();
      toast('Вы вошли как ' + res.user.name + (res.user.isAdmin ? ' (админ)' : ''));
      if (after) after();
    } catch (ex) {
      if (document.contains(err)) {
        err.textContent = ex.message || 'Не удалось войти.';
        pass.setAttribute('aria-invalid', 'true');
        pass.focus();
        try { pass.select(); } catch (e2) { /* ignore */ }
      }
      if (document.contains(btn)) { btn.disabled = false; btn.textContent = 'Войти'; }
    }
  });
}

function openRegister(after, error) {
  showModal({ type: 'register', error: error || '', after: typeof after === 'function' ? after : null });
}
function registerModalHtml() {
  var m = modal;
  var first = app.setup && app.setup.initialized === false;
  var needsCode = first && app.setup && app.setup.needsCode;
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
      '<h2 id="dlgTitle">Регистрация</h2>' +
      '<p class="dialog-lead">' + (first
        ? 'Вы создаёте первый аккаунт — он станет администратором: сможет менять число участников, состав сервера и библиотеку игр.'
        : 'Новый аккаунт получит роль участника: можно смотреть сайт. Права админа выдаёт админ.') + '</p>' +
      '<form id="registerForm" novalidate>' +
        '<div class="field">' +
          '<label for="regName">Имя (как показывать на сайте)</label>' +
          '<input id="regName" name="name" type="text" maxlength="' + MAX_NAME + '" autocomplete="nickname" placeholder="Например, Аня" aria-describedby="regError">' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field">' +
            '<label for="regLogin">Логин</label>' +
            '<input id="regLogin" name="login" type="text" maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="латиница, цифры, _ . -" aria-describedby="regError">' +
          '</div>' +
          '<div class="field">' +
            '<label for="regPass">Пароль</label>' +
            '<input id="regPass" name="password" type="password" maxlength="72" autocomplete="new-password" placeholder="От ' + MIN_PASSWORD + ' символов" aria-describedby="regError">' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label for="regPass2">Повторите пароль</label>' +
          '<input id="regPass2" name="password2" type="password" maxlength="72" autocomplete="new-password" aria-describedby="regError">' +
        '</div>' +
        (needsCode
          ? '<div class="field">' +
              '<label for="regSetupCode">Код настройки</label>' +
              '<input id="regSetupCode" name="setupCode" type="text" maxlength="64" autocomplete="off" placeholder="SETUP_CODE из свойств скрипта" aria-describedby="regError">' +
            '</div>'
          : '') +
        '<p class="form-error" id="regError" role="alert">' + esc(m.error || '') + '</p>' +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-ghost" data-close>Отмена</button>' +
          '<button type="submit" class="btn btn-primary">Создать аккаунт</button>' +
        '</div>' +
      '</form>' +
      '<p class="dialog-switch">Уже есть аккаунт? <button type="button" class="link-btn" id="toLogin">Войти</button></p>' +
    '</div>' +
  '</div>';
}
function bindRegisterModal(dlg) {
  var form = $('#registerForm', dlg);
  var nameI = $('#regName', dlg), loginI = $('#regLogin', dlg), passI = $('#regPass', dlg), pass2I = $('#regPass2', dlg);
  var codeI = $('#regSetupCode', dlg), err = $('#regError', dlg);
  var btn = form.querySelector('button[type=submit]');
  var toLogin = $('#toLogin', dlg);
  [nameI, loginI, passI, pass2I, codeI].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', function () { if (document.contains(err)) err.textContent = ''; el.removeAttribute('aria-invalid'); });
  });
  if (toLogin) toLogin.addEventListener('click', function () {
    var after = modal ? modal.after : null;
    clearModalDom();
    modalTrigger = null;
    openLogin(after);
  });
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    err.textContent = '';
    var name = clampText(nameI.value, MAX_NAME);
    var login = String(loginI.value || '').trim().toLowerCase();
    var pass = String(passI.value || '');
    var pass2 = String(pass2I.value || '');
    var setupCode = codeI ? String(codeI.value || '').trim() : '';
    var bad = null;
    if (!LOGIN_RE.test(login)) bad = { el: loginI, msg: 'Логин: от 3 до 32 символов — латиница, цифры, точка, дефис или подчёркивание.' };
    else if (pass.length < MIN_PASSWORD) bad = { el: passI, msg: 'Пароль должен быть не короче ' + MIN_PASSWORD + ' символов.' };
    else if (pass.length > 72) bad = { el: passI, msg: 'Пароль слишком длинный: максимум 72 символа.' };
    else if (pass !== pass2) bad = { el: pass2I, msg: 'Пароли не совпадают.' };
    else if (codeI && app.setup && app.setup.needsCode && !setupCode) bad = { el: codeI, msg: 'Введите код настройки (SETUP_CODE из свойств скрипта).' };
    if (bad) {
      err.textContent = bad.msg;
      bad.el.setAttribute('aria-invalid', 'true');
      bad.el.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Создаём…';
    try {
      var res = await api('register', { login: login, password: pass, name: name, setupCode: setupCode });
      var after = modal ? modal.after : null;
      setSession(res.token, res.user);
      if (res.data) applyServerData(res.data);
      app.setup = res.setup || { initialized: true, needsCode: false };
      clearModalDom();
      modalTrigger = null;
      render();
      toast(res.user.isAdmin ? 'Аккаунт создан. Вы — администратор.' : 'Аккаунт создан. Вы вошли как участник.', 'ok', 3600);
      if (after) after();
    } catch (ex) {
      if (document.contains(err)) {
        err.textContent = ex.message || 'Не удалось зарегистрироваться.';
        if (ex.code === 'login-taken') { loginI.setAttribute('aria-invalid', 'true'); loginI.focus(); }
        else if (ex.code === 'setup-code') { if (codeI) { codeI.setAttribute('aria-invalid', 'true'); codeI.focus(); } else { err.focus(); } }
        else { loginI.focus(); }
      }
      if (document.contains(btn)) { btn.disabled = false; btn.textContent = 'Создать аккаунт'; }
    }
  });
}

// ---------- Окно игры ----------
function openGameForm(game) {
  showModal({ type: 'game-form', game: game || null, error: '' });
}
function gameFormModalHtml() {
  var m = modal;
  var g = m.game;
  var statusOptions = STATUSES.map(function (s) {
    return '<option value="' + s + '"' + ((g ? g.status : STATUSES[0]) === s ? ' selected' : '') + '>' + s + '</option>';
  }).join('');
  var datalist = GENRES.map(function (x) { return '<option value="' + esc(x) + '"></option>'; }).join('');
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
      '<h2 id="dlgTitle">' + (g ? 'Редактировать игру' : 'Новая игра') + '</h2>' +
      '<p class="dialog-lead">' + (g ? 'Измените данные игры и сохраните.' : 'Заполните карточку — скриншоты можно добавить сразу после создания.') + '</p>' +
      '<form id="gameForm" novalidate>' +
        '<div class="field">' +
          '<label for="gfTitle">Название <span class="req" aria-hidden="true">*</span></label>' +
          '<input id="gfTitle" name="title" type="text" maxlength="' + MAX_TITLE + '" required placeholder="Например, Valheim" value="' + esc(g ? g.title : '') + '" autocomplete="off" aria-describedby="gfError">' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field">' +
            '<label for="gfGenre">Жанр</label>' +
            '<input id="gfGenre" name="genre" type="text" maxlength="' + MAX_GENRE + '" list="genreList" placeholder="Кооп, RPG…" value="' + esc(g ? g.genre : '') + '" autocomplete="off">' +
            '<datalist id="genreList">' + datalist + '</datalist>' +
          '</div>' +
          '<div class="field">' +
            '<label for="gfStatus">Статус</label>' +
            '<select id="gfStatus" name="status">' + statusOptions + '</select>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label for="gfDesc">Описание</label>' +
          '<textarea id="gfDesc" name="description" maxlength="' + MAX_DESC + '" rows="4" placeholder="Во что играем, с кем, какие правила…">' + esc(g ? g.description : '') + '</textarea>' +
        '</div>' +
        '<p class="form-error" id="gfError" role="alert">' + esc(m.error || '') + '</p>' +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-ghost" data-close>Отмена</button>' +
          '<button type="submit" class="btn btn-primary">' + (g ? 'Сохранить изменения' : 'Добавить игру') + '</button>' +
        '</div>' +
      '</form>' +
    '</div>' +
  '</div>';
}
function bindGameFormModal(dlg) {
  var form = $('#gameForm', dlg), title = $('#gfTitle', dlg), genre = $('#gfGenre', dlg),
    statusSel = $('#gfStatus', dlg), desc = $('#gfDesc', dlg), err = $('#gfError', dlg);
  var btn = form.querySelector('button[type=submit]');
  title.addEventListener('input', function () {
    if (title.getAttribute('aria-invalid') === 'true') { title.removeAttribute('aria-invalid'); err.textContent = ''; }
  });
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    var m = modal;
    if (!m || m.type !== 'game-form') return;
    err.textContent = '';
    var t = clampText(title.value, MAX_TITLE);
    if (!t) {
      err.textContent = 'Введите название игры.';
      title.setAttribute('aria-invalid', 'true');
      title.focus();
      return;
    }
    var data = {
      title: t,
      genre: clampText(genre.value, MAX_GENRE),
      status: STATUSES.indexOf(statusSel.value) !== -1 ? statusSel.value : STATUSES[0],
      description: String(desc.value || '').replace(/\r\n/g, '\n').trim().slice(0, MAX_DESC)
    };
    var isEdit = !!m.game;
    if (isEdit) data.id = m.game.id;
    btn.disabled = true;
    btn.textContent = 'Сохраняем…';
    try {
      var res = await api('saveGame', { game: data });
      applyServerData(res.data);
      clearModalDom();
      modalTrigger = null;
      if (isEdit) {
        render();
        toast('Изменения сохранены');
      } else {
        toast('Игра добавлена');
        go('#/games/' + encodeURIComponent(res.gameId || ''));
      }
    } catch (ex) {
      if (document.contains(err)) err.textContent = ex.message || 'Не удалось сохранить игру.';
      if (document.contains(btn)) { btn.disabled = false; btn.textContent = isEdit ? 'Сохранить изменения' : 'Добавить игру'; }
      if (ex.code === 'not-found') { clearModalDom(); modalTrigger = null; boot(); }
    }
  });
}

// ---------- Подтверждение ----------
function openConfirm(o) {
  showModal({
    type: 'confirm',
    title: o.title,
    text: o.text,
    confirmLabel: o.confirmLabel || 'Удалить',
    danger: o.danger !== false,
    onConfirm: o.onConfirm
  });
}
function confirmModalHtml() {
  var m = modal;
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlgTitle" aria-describedby="dlgText">' +
      '<h2 id="dlgTitle">' + esc(m.title) + '</h2>' +
      '<p class="dialog-lead" id="dlgText">' + esc(m.text) + '</p>' +
      '<div class="dialog-actions">' +
        '<button type="button" class="btn btn-ghost" data-close data-autofocus>Отмена</button>' +
        '<button type="button" class="btn ' + (m.danger === false ? 'btn-primary' : 'btn-danger-solid') + '" id="confirmBtn">' + esc(m.confirmLabel || 'Удалить') + '</button>' +
      '</div>' +
    '</div>' +
  '</div>';
}
function bindConfirmModal(dlg) {
  var btn = $('#confirmBtn', dlg);
  btn.addEventListener('click', function () {
    var m = modal;
    if (!m) return;
    var fn = m.onConfirm;
    clearModalDom();
    modalTrigger = null;
    if (typeof fn === 'function') fn();
  });
}

// ---------- Аккаунт и управление пользователями ----------
function openAccountModal() {
  if (!app.user) { openLogin(); return; }
  showModal({ type: 'account', passError: '', roleError: '', roleEdit: null });
}
function themeSectionHtml() {
  var ny = (siteData().theme || 'normal') === 'newyear';
  return '<section class="admin-section" id="themeSection">' +
    '<h3>Оформление сайта <span class="pill">' + (ny ? 'Новый год' : 'обычная') + '</span></h3>' +
    '<p class="admin-text">Новогодняя тема добавляет снег, ёлку с шарами на главной и праздничное оформление. Она общая для всех посетителей; переключать может только администратор.</p>' +
    '<div class="theme-actions">' +
      '<button type="button" class="btn ' + (ny ? 'btn-soft' : 'btn-primary') + ' btn-sm" id="themeToggleBtn" aria-pressed="' + (ny ? 'true' : 'false') + '">' +
        (ny ? 'Включить обычную тему' : 'Включить новогоднюю тему') +
      '</button>' +
    '</div>' +
  '</section>';
}
function steamSectionHtml(u) {
  var linked = !!(u && u.steamId);
  var s = u && u.steam;
  var html = '<section class="admin-section" id="steamSection"><h3>Steam</h3>';
  if (!linked) {
    html += '<p class="admin-text">Подключите Steam, чтобы в списке участников показывались ваши игры и время в них. Вход идёт через Steam OpenID — пароль Steam сайту не передаётся.</p>' +
      '<div class="theme-actions"><button type="button" class="btn btn-primary btn-sm" id="steamConnectBtn">' + icon('gamepad', 15) + ' Подключить Steam</button></div>';
    return html + '</section>';
  }
  html += '<div class="steam-me">' +
    (s && s.avatar ? '<img class="steam-avatar" src="' + esc(s.avatar) + '" alt="" width="44" height="44">' : '<span class="steam-avatar placeholder">' + icon('gamepad', 20) + '</span>') +
    '<div class="steam-me-info">' +
      '<strong>' + esc((s && s.personaName) || ('SteamID ' + u.steamId)) + '</strong>' +
      '<span class="steam-id">SteamID: ' + esc(u.steamId) + '</span>' +
      '<span class="steam-updated">' + (s && s.updatedAt ? 'Данные обновлены: ' + esc(new Date(s.updatedAt).toLocaleString('ru-RU')) : 'Данные ещё не загружены') + '</span>' +
      steamCountdownHtml(s) +
    '</div>' +
  '</div>';
  if (s && s.inGame) html += '<p class="admin-text">Сейчас играет: <strong>' + esc(s.inGame) + '</strong></p>';
  if (s && s.gamesHidden) html += '<p class="admin-text">Игры скрыты настройками приватности Steam — откройте «Детали игр» в профиле Steam и нажмите «Обновить данные».</p>';
  else if (s && s.gamesCount) html += '<p class="admin-text">Игр в библиотеке: ' + s.gamesCount + ' · всего часов: ' + s.totalHours + '</p>';
  html += '<div class="theme-actions">' +
    '<button type="button" class="btn btn-soft btn-sm" id="steamRefreshBtn">Обновить данные</button>' +
    '<button type="button" class="btn btn-danger btn-sm" id="steamDisconnectBtn">Отключить Steam</button>' +
  '</div>';
  return html + '</section>';
}
function avatarSectionHtml(u) {
  return '<section class="admin-section">' +
    '<h3>Аватар</h3>' +
    '<div class="avatar-edit">' +
      avatarHtml(u, 'avatar-lg') +
      '<div class="avatar-actions">' +
        '<div class="avatar-buttons">' +
          '<button type="button" class="btn btn-soft btn-sm" id="avatarUploadBtn">' + icon('upload', 15) + ' Загрузить аватар</button>' +
          (u.avatar ? '<button type="button" class="btn btn-danger btn-sm" id="avatarRemoveBtn">Убрать</button>' : '') +
        '</div>' +
        '<p class="admin-text">Фото обрезается до квадрата 384×384 и показывается рядом с вашим именем в шапке и в списке пользователей. Без фото — буква имени.</p>' +
        '<input type="file" id="avatarInput" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" hidden aria-label="Файл аватара">' +
      '</div>' +
    '</div>' +
  '</section>';
}
function rolesSectionHtml() {
  var roles = siteRoles();
  var edit = modal.roleEdit || null;
  var list = roles.map(function (r) {
    var builtin = r.id === 'admin' || r.id === 'user';
    var actions = builtin
      ? '<span class="you-tag">встроенная</span>'
      : '<button type="button" class="btn btn-ghost btn-sm" data-role-edit="' + esc(r.id) + '">Изменить</button>' +
        '<button type="button" class="btn btn-danger btn-sm" data-role-delete="' + esc(r.id) + '">Удалить</button>';
    return '<li class="role-row">' +
      '<span class="role-dot rb-' + esc(r.color) + '" aria-hidden="true"></span>' +
      '<span class="role-row-main">' + roleBadgeHtml(r) + (r.admin ? '<span class="role-note">управляет сайтом</span>' : '') + '</span>' +
      '<span class="user-row-actions">' + actions + '</span>' +
    '</li>';
  }).join('');
  var color = edit ? edit.color : 'violet';
  var swatches = ROLE_COLORS.map(function (c) {
    return '<button type="button" class="swatch rb-' + c + (c === color ? ' is-active' : '') + '" data-role-color="' + c + '" aria-label="Цвет: ' + esc(ROLE_COLOR_NAMES[c]) + '" aria-pressed="' + (c === color ? 'true' : 'false') + '" title="' + esc(ROLE_COLOR_NAMES[c]) + '"></button>';
  }).join('');
  return '<section class="admin-section">' +
    '<h3>Роли <span class="pill">' + roles.length + '</span></h3>' +
    '<p class="admin-text">Роли показываются слева от имени аккаунта; у одного человека их может быть несколько. Роли с правом управления могут менять сайт, выдавать роли и удалять пользователей.</p>' +
    '<ul class="roles-list" id="rolesList">' + list + '</ul>' +
    '<form id="roleForm" class="role-form" novalidate>' +
      '<h4>' + (edit ? 'Изменить роль' : 'Новая роль') + '</h4>' +
      '<div class="role-form-row">' +
        '<input id="roleName" type="text" maxlength="24" placeholder="Название, например «Капитан»" value="' + esc(edit ? edit.name : '') + '" aria-label="Название роли" autocomplete="off" aria-describedby="roleError">' +
        '<button type="submit" class="btn btn-soft btn-sm">' + (edit ? 'Сохранить' : 'Добавить роль') + '</button>' +
        (edit ? '<button type="button" class="btn btn-ghost btn-sm" id="roleCancelBtn">Отмена</button>' : '') +
      '</div>' +
      '<div class="role-form-row">' +
        '<span class="swatches" role="group" aria-label="Цвет роли">' + swatches + '</span>' +
        '<label class="check"><input type="checkbox" id="roleAdmin"' + (edit && edit.admin ? ' checked' : '') + '> <span>Права администратора</span></label>' +
      '</div>' +
      '<p class="form-error" id="roleError" role="alert">' + esc(modal.roleError || '') + '</p>' +
    '</form>' +
  '</section>';
}
function usersSectionHtml() {
  var users = (app.data && app.data.users) || [];
  var meId = app.user ? app.user.id : '';
  var roles = siteRoles();
  var rows = users.map(function (x) {
    var self = x.id === meId;
    var ids = userRoleIds(x);
    var toggles = roles.map(function (r) {
      var on = ids.indexOf(r.id) !== -1;
      return '<button type="button" class="role-chip rb-' + esc(r.color) + (on ? ' is-on' : '') + '" data-user-toggle-role="' + esc(x.id) + '" data-role-id="' + esc(r.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + (on ? 'Убрать роль «' + esc(r.name) + '»' : 'Выдать роль «' + esc(r.name) + '»') + '">' + (on ? '✓ ' : '+ ') + esc(r.name) + '</button>';
    }).join('');
    var actions = self
      ? '<span class="you-tag">это вы</span>'
      : '<button type="button" class="btn btn-danger btn-sm" data-user-delete="' + esc(x.id) + '">Удалить</button>';
    return '<li class="user-row">' +
      '<div class="user-row-top">' +
        '<span class="user-row-badges">' + roleBadgesHtml(ids) + '</span>' +
        avatarHtml(x) +
        '<span class="user-row-main">' +
          '<span class="user-row-name">' + esc(x.name) + '</span>' +
          '<span class="user-row-login">@' + esc(x.login) + '</span>' +
        '</span>' +
        '<span class="user-row-actions">' + actions + '</span>' +
      '</div>' +
      '<div class="user-roles" role="group" aria-label="Роли пользователя ' + esc(x.name) + (self ? ' (это вы)' : '') + '">' + toggles + '</div>' +
    '</li>';
  }).join('');
  return '<section class="admin-section">' +
    '<h3>Пользователи <span class="pill">' + users.length + '</span></h3>' +
    '<p class="admin-text">Нажмите на роль под именем, чтобы выдать или убрать её — в том числе себе. У одного человека может быть сколько угодно ролей; права администратора даёт любая роль с пометкой «управляет сайтом».</p>' +
    (users.length ? '<ul class="users-list" id="usersList">' + rows + '</ul>' : '') +
  '</section>';
}
function accountModalHtml() {
  var u = app.user;
  if (!u) return '';
  var admin = isAdmin();
  var meIds = userRoleIds(u);
  var avatarSection = avatarSectionHtml(u);
  var rolesHtml = admin ? rolesSectionHtml() : '';
  var usersHtml = admin ? usersSectionHtml() : '';
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog dialog-wide" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
      '<h2 id="dlgTitle">' + (admin ? 'Аккаунт и управление' : 'Мой аккаунт') + '</h2>' +
      '<div class="me-line">' +
        '<span class="me-roles">' + roleBadgesHtml(meIds) + '</span>' +
        avatarHtml(u) +
        '<span><strong>' + esc(u.name) + '</strong> <span class="me-login">@' + esc(u.login) + '</span></span>' +
      '</div>' +
      (admin ? themeSectionHtml() : '') +
      steamSectionHtml(u) +
      avatarSection +
      '<form id="passForm" class="admin-section" novalidate>' +
        '<h3>Сменить пароль</h3>' +
        '<div class="field-row">' +
          '<div class="field"><label for="passCurrent">Текущий пароль</label><input id="passCurrent" type="password" maxlength="72" autocomplete="current-password" aria-describedby="passError"></div>' +
          '<div class="field"><label for="passNew">Новый пароль</label><input id="passNew" type="password" maxlength="72" autocomplete="new-password" placeholder="От ' + MIN_PASSWORD + ' символов" aria-describedby="passError"></div>' +
        '</div>' +
        '<div class="field"><label for="passNew2">Повторите новый пароль</label><input id="passNew2" type="password" maxlength="72" autocomplete="new-password" aria-describedby="passError"></div>' +
        '<p class="form-error" id="passError" role="alert">' + esc(modal.passError || '') + '</p>' +
        '<div class="dialog-actions"><button type="submit" class="btn btn-soft btn-sm">Сменить пароль</button></div>' +
      '</form>' +
      rolesHtml +
      usersHtml +
      '<div class="dialog-actions"><button type="button" class="btn btn-primary" data-close>Готово</button></div>' +
    '</div>' +
  '</div>';
}
function bindAccountModal(dlg) {
  var form = $('#passForm', dlg);
  var cur = $('#passCurrent', dlg), nw = $('#passNew', dlg), nw2 = $('#passNew2', dlg), err = $('#passError', dlg);
  var btn = form.querySelector('button[type=submit]');
  [cur, nw, nw2].forEach(function (el) {
    el.addEventListener('input', function () {
      if (document.contains(err)) err.textContent = '';
      el.removeAttribute('aria-invalid');
    });
  });
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    err.textContent = '';
    var c = String(cur.value || '');
    var n1 = String(nw.value || '');
    var n2 = String(nw2.value || '');
    var bad = null;
    if (!c) bad = { el: cur, msg: 'Введите текущий пароль.' };
    else if (n1.length < MIN_PASSWORD) bad = { el: nw, msg: 'Новый пароль должен быть не короче ' + MIN_PASSWORD + ' символов.' };
    else if (n1.length > 72) bad = { el: nw, msg: 'Пароль слишком длинный: максимум 72 символа.' };
    else if (n1 !== n2) bad = { el: nw2, msg: 'Новые пароли не совпадают.' };
    else if (n1 === c) bad = { el: nw, msg: 'Новый пароль совпадает с текущим — придумайте другой.' };
    if (bad) {
      err.textContent = bad.msg;
      bad.el.setAttribute('aria-invalid', 'true');
      bad.el.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Меняем…';
    try {
      await api('changePassword', { current: c, newPassword: n1 });
      cur.value = '';
      nw.value = '';
      nw2.value = '';
      toast('Пароль изменён');
    } catch (ex) {
      if (document.contains(err)) err.textContent = ex.message || 'Не удалось сменить пароль.';
      if (ex.code === 'bad-credentials') { cur.setAttribute('aria-invalid', 'true'); cur.focus(); }
    }
    if (document.contains(btn)) { btn.disabled = false; btn.textContent = 'Сменить пароль'; }
  });

  // ----- Новогодняя тема (только админ) -----
  var themeBtn = $('#themeToggleBtn', dlg);
  if (themeBtn) themeBtn.addEventListener('click', async function () {
    if (themeBtn.disabled) return;
    var next = (siteData().theme === 'newyear') ? 'normal' : 'newyear';
    var oldText = themeBtn.textContent;
    themeBtn.disabled = true;
    themeBtn.textContent = 'Сохраняем…';
    try {
      var res = await api('setTheme', { theme: next });
      applyServerData(res.data);
      applyTheme();
      render();
      if (modal && modal.type === 'account') renderModal();
      toast(next === 'newyear' ? 'Новогодняя тема включена' : 'Обычная тема включена');
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось переключить тему.', 'error', 4500);
      if (document.contains(themeBtn)) { themeBtn.disabled = false; themeBtn.textContent = oldText; }
    }
  });

  // ----- Steam -----
  var steamConnectBtn = $('#steamConnectBtn', dlg);
  if (steamConnectBtn) steamConnectBtn.addEventListener('click', async function () {
    if (steamConnectBtn.disabled) return;
    var oldHtml = steamConnectBtn.innerHTML;
    steamConnectBtn.disabled = true;
    steamConnectBtn.textContent = 'Переходим в Steam…';
    try {
      var res = await api('steamLoginUrl', {});
      if (!res.url) throw new Error('Не удалось получить ссылку Steam.');
      window.location.href = res.url;
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось начать вход через Steam.', 'error', 5000);
      if (document.contains(steamConnectBtn)) { steamConnectBtn.disabled = false; steamConnectBtn.innerHTML = oldHtml; }
    }
  });
  var steamRefreshBtn = $('#steamRefreshBtn', dlg);
  if (steamRefreshBtn) steamRefreshBtn.addEventListener('click', async function () {
    if (steamRefreshBtn.disabled) return;
    var oldText = steamRefreshBtn.textContent;
    steamRefreshBtn.disabled = true;
    steamRefreshBtn.textContent = 'Обновляем…';
    try {
      var res = await api('refreshSteam', {});
      if (res.user) app.user = normalizeUser(res.user);
      if (res.data) applyServerData(res.data);
      render();
      if (modal && modal.type === 'account') renderModal();
      toast('Данные Steam обновлены');
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось обновить данные Steam.', 'error', 5500);
      if (document.contains(steamRefreshBtn)) { steamRefreshBtn.disabled = false; steamRefreshBtn.textContent = oldText; }
    }
  });
  var steamDisconnectBtn = $('#steamDisconnectBtn', dlg);
  if (steamDisconnectBtn) steamDisconnectBtn.addEventListener('click', async function () {
    if (steamDisconnectBtn.disabled) return;
    steamDisconnectBtn.disabled = true;
    try {
      var res = await api('disconnectSteam', {});
      if (res.user) app.user = normalizeUser(res.user);
      if (res.data) applyServerData(res.data);
      render();
      if (modal && modal.type === 'account') renderModal();
      toast('Steam отключён');
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось отключить Steam.', 'error', 5000);
      if (document.contains(steamDisconnectBtn)) steamDisconnectBtn.disabled = false;
    }
  });

  // ----- Аватар -----
  var avatarInput = $('#avatarInput', dlg);
  var uploadBtn = $('#avatarUploadBtn', dlg);
  if (uploadBtn && avatarInput) uploadBtn.addEventListener('click', function () { avatarInput.click(); });
  if (avatarInput) avatarInput.addEventListener('change', async function () {
    var file = avatarInput.files && avatarInput.files[0];
    avatarInput.value = '';
    if (!file) return;
    if (!file.type || file.type.indexOf('image/') !== 0) {
      toast('Выберите изображение: PNG, JPG, WebP, GIF или BMP.', 'error');
      return;
    }
    if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = 'Загружаем…'; }
    try {
      var dataUrl = await resizeAvatarFile(file);
      var res = await api('setAvatar', { dataUrl: dataUrl });
      if (res.user) app.user = normalizeUser(res.user);
      if (res.data) applyServerData(res.data);
      render();
      if (modal && modal.type === 'account') renderModal();
      toast('Аватар обновлён');
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось обновить аватар.', 'error', 4500);
      if (uploadBtn && document.contains(uploadBtn)) { uploadBtn.disabled = false; uploadBtn.innerHTML = icon('upload', 15) + ' Загрузить аватар'; }
    }
  });
  var removeAvatarBtn = $('#avatarRemoveBtn', dlg);
  if (removeAvatarBtn) removeAvatarBtn.addEventListener('click', async function () {
    if (removeAvatarBtn.disabled) return;
    removeAvatarBtn.disabled = true;
    try {
      var res = await api('deleteAvatar', {});
      if (res.user) app.user = normalizeUser(res.user);
      if (res.data) applyServerData(res.data);
      render();
      if (modal && modal.type === 'account') renderModal();
      toast('Аватар убран');
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось убрать аватар.', 'error', 4500);
      if (document.contains(removeAvatarBtn)) removeAvatarBtn.disabled = false;
    }
  });

  // ----- Роли: список и форма -----
  var rolesList = $('#rolesList', dlg);
  if (rolesList) {
    rolesList.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      var editBtn = e.target.closest('[data-role-edit]');
      if (editBtn) {
        var rid = editBtn.getAttribute('data-role-edit');
        var r = null;
        siteRoles().forEach(function (x) { if (x.id === rid) r = x; });
        if (!r) return;
        modal.roleEdit = { id: r.id, name: r.name, color: r.color, admin: !!r.admin };
        modal.roleError = '';
        renderModal();
        var nameEl = document.getElementById('roleName');
        if (nameEl) { nameEl.focus(); try { nameEl.select(); } catch (e2) { /* ignore */ } }
        return;
      }
      var delRoleBtn = e.target.closest('[data-role-delete]');
      if (delRoleBtn) {
        var did = delRoleBtn.getAttribute('data-role-delete');
        var dr = null;
        siteRoles().forEach(function (x) { if (x.id === did) dr = x; });
        if (!dr) return;
        openConfirm({
          title: 'Удалить роль «' + dr.name + '»?',
          text: 'Роль исчезнет у всех, кому она выдана; у кого не останется других ролей — станет «Участник». Это действие нельзя отменить.',
          confirmLabel: 'Удалить роль',
          onConfirm: async function () {
            try {
              var res = await api('deleteRole', { id: did });
              if (res.me) app.user = normalizeUser(res.me);
              if (res.data) applyServerData(res.data);
              render();
              toast('Роль удалена');
              if (app.user) openAccountModal();
            } catch (ex) {
              toast((ex && ex.message) || 'Не удалось удалить роль.', 'error', 4500);
              if (app.user) openAccountModal();
            }
          }
        });
      }
    });
  }
  var roleForm = $('#roleForm', dlg);
  if (roleForm) {
    var roleName = $('#roleName', dlg), roleAdmin = $('#roleAdmin', dlg), roleErr = $('#roleError', dlg);
    var roleBtn = roleForm.querySelector('button[type=submit]');
    var editState = modal.roleEdit ? { id: modal.roleEdit.id, color: modal.roleEdit.color } : { id: '', color: 'violet' };
    roleName.addEventListener('input', function () {
      if (document.contains(roleErr)) roleErr.textContent = '';
      roleName.removeAttribute('aria-invalid');
    });
    Array.prototype.forEach.call(dlg.querySelectorAll('[data-role-color]'), function (sw) {
      sw.addEventListener('click', function () {
        editState.color = sw.getAttribute('data-role-color');
        Array.prototype.forEach.call(dlg.querySelectorAll('[data-role-color]'), function (s2) {
          var on = s2 === sw;
          s2.classList.toggle('is-active', on);
          s2.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    });
    var cancelEdit = $('#roleCancelBtn', dlg);
    if (cancelEdit) cancelEdit.addEventListener('click', function () {
      modal.roleEdit = null;
      modal.roleError = '';
      renderModal();
    });
    roleForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (roleBtn.disabled) return;
      var name = clampText(roleName.value, 24);
      if (name.length < 2) {
        roleErr.textContent = 'Название роли — от 2 до 24 символов.';
        roleName.setAttribute('aria-invalid', 'true');
        roleName.focus();
        return;
      }
      roleBtn.disabled = true;
      try {
        var payload = { name: name, color: editState.color, admin: !!(roleAdmin && roleAdmin.checked) };
        if (editState.id) payload.id = editState.id;
        var res = await api('saveRole', { role: payload });
        if (res.me) app.user = normalizeUser(res.me);
        if (res.data) applyServerData(res.data);
        modal.roleEdit = null;
        modal.roleError = '';
        render();
        if (modal && modal.type === 'account') renderModal();
        toast(editState.id ? 'Роль сохранена' : 'Роль добавлена');
      } catch (ex) {
        if (document.contains(roleErr)) {
          roleErr.textContent = (ex && ex.message) || 'Не удалось сохранить роль.';
          if (ex && ex.code === 'duplicate') roleName.setAttribute('aria-invalid', 'true');
        }
        if (document.contains(roleBtn)) roleBtn.disabled = false;
      }
    });
  }

  // ----- Пользователи: выдача ролей (несколько на человека) и удаление -----
  var usersList = $('#usersList', dlg);
  if (usersList) {
    usersList.addEventListener('click', async function (e) {
      if (!e.target.closest) return;
      var toggle = e.target.closest('[data-user-toggle-role]');
      if (toggle && !toggle.disabled) {
        var uidValue = toggle.getAttribute('data-user-toggle-role');
        var roleId = toggle.getAttribute('data-role-id');
        var target = null;
        ((app.data && app.data.users) || []).forEach(function (x) { if (x.id === uidValue) target = x; });
        if (!target) return;
        var cur = userRoleIds(target).slice();
        var idx = cur.indexOf(roleId);
        if (idx === -1) cur.push(roleId); else cur.splice(idx, 1);
        if (!cur.length) { toast('У пользователя должна быть хотя бы одна роль.', 'error'); return; }
        toggle.disabled = true;
        try {
          var res = await api('setRole', { userId: uidValue, roleIds: cur });
          if (res.me) app.user = normalizeUser(res.me);
          if (res.data) applyServerData(res.data);
          var fresh = null;
          ((app.data && app.data.users) || []).forEach(function (x) { if (x.id === uidValue) fresh = x; });
          var names = (fresh ? userRoleIds(fresh) : cur).map(function (id) { return roleById(id).name; }).join(', ');
          toast('Роли обновлены: ' + target.name + ' — ' + names);
          render();
          if (modal && modal.type === 'account') renderModal();
        } catch (ex) {
          toast((ex && ex.message) || 'Не удалось изменить роли.', 'error', 4200);
          if (modal && modal.type === 'account') renderModal();
        }
        return;
      }
      var delBtn = e.target.closest('[data-user-delete]');
      if (delBtn && !delBtn.disabled) {
        var delId = delBtn.getAttribute('data-user-delete');
        var target = null;
        ((app.data && app.data.users) || []).forEach(function (x) { if (x.id === delId) target = x; });
        if (!target) return;
        openConfirm({
          title: 'Удалить аккаунт?',
          text: 'Аккаунт «' + target.name + ' (@' + target.login + ')» будет удалён вместе с записью в списке «Участники», пользователь больше не сможет войти. Игры и скриншоты останутся на месте.',
          confirmLabel: 'Удалить аккаунт',
          onConfirm: async function () {
            try {
              var res = await api('deleteUser', { userId: delId });
              if (res.me) app.user = normalizeUser(res.me);
              if (res.data) applyServerData(res.data);
              render();
              toast('Аккаунт удалён');
              if (app.user) openAccountModal();
            } catch (ex) {
              toast((ex && ex.message) || 'Не удалось удалить аккаунт.', 'error', 4500);
              if (app.user) openAccountModal();
            }
          }
        });
      }
    });
  }
}

// ---------- Окно «Адрес сервера» ----------
function openServerModal(firstRun) {
  // Адрес сервера может менять только админ. (Первичная настройка на экране «Подключите Google-сервер»
  // доступна, пока адреса ещё нет вообще — иначе сервер не к чему подключить.)
  if (!firstRun && !isAdmin()) {
    toast('Адрес сервера может менять только админ.', 'error');
    return;
  }
  showModal({ type: 'server', error: '', firstRun: !!firstRun });
}
function serverModalHtml() {
  var m = modal;
  var current = m.firstRun ? '' : (apiUrl || getStoredUrl() || '');
  return '<div class="overlay" data-overlay>' +
    '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
      '<h2 id="dlgTitle">Адрес сервера</h2>' +
      '<p class="dialog-lead">Сайт хранит данные в Google Таблице через веб-приложение Apps Script. Вставьте ссылку развёрнутого веб-приложения — она начинается с <code>https://script.google.com/macros/s/</code> и заканчивается на <code>/exec</code>.</p>' +
      '<form id="serverForm" novalidate>' +
        '<div class="field">' +
          '<label for="serverUrlInput">Ссылка веб-приложения</label>' +
          '<input id="serverUrlInput" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(current) + '" aria-describedby="serverError">' +
        '</div>' +
        '<p class="dialog-hint">Адрес сохраняется только в этом браузере. После смены сервера вход нужно будет выполнить заново.</p>' +
        '<p class="form-error" id="serverError" role="alert">' + esc(m.error || '') + '</p>' +
        '<div class="dialog-actions">' +
          '<button type="button" class="btn btn-ghost" data-close>Отмена</button>' +
          '<button type="submit" class="btn btn-primary">Проверить и сохранить</button>' +
        '</div>' +
      '</form>' +
    '</div>' +
  '</div>';
}
function bindServerModal(dlg) {
  var form = $('#serverForm', dlg), input = $('#serverUrlInput', dlg), err = $('#serverError', dlg);
  var btn = form.querySelector('button[type=submit]');
  input.addEventListener('input', function () { err.textContent = ''; input.removeAttribute('aria-invalid'); });
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    var ok = await testAndSaveServer(input.value, err, btn);
    if (!ok) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    clearSession();
    closeModal(false);
    modalTrigger = null;
    boot();
  });
}

// ---------- Просмотр скриншотов (лайтбокс) ----------
function openLightbox(index, trigger) {
  var route = getRoute();
  if (route.name !== 'game') return;
  var g = findGame(route.id);
  if (!g || !g.screenshots[index]) return;
  app.lightbox = { gameId: g.id, index: index };
  lightboxTrigger = trigger || null;
  renderLightbox();
  document.body.classList.add('modal-open');
}
function closeLightbox() {
  app.lightbox = null;
  var root = document.getElementById('lightboxRoot');
  if (root) root.innerHTML = '';
  if (!modal) document.body.classList.remove('modal-open');
  if (lightboxTrigger && document.contains(lightboxTrigger)) {
    try { lightboxTrigger.focus(); } catch (e) { /* ignore */ }
  }
  lightboxTrigger = null;
}
function stepLightbox(dir) {
  var lb = app.lightbox;
  if (!lb) return;
  var g = findGame(lb.gameId);
  if (!g || !g.screenshots.length) { closeLightbox(); return; }
  lb.index = (lb.index + dir + g.screenshots.length) % g.screenshots.length;
  renderLightbox();
}
function renderLightbox() {
  var lb = app.lightbox;
  var root = document.getElementById('lightboxRoot');
  if (!root) return;
  if (!lb) { root.innerHTML = ''; return; }
  var g = findGame(lb.gameId);
  if (!g || !g.screenshots[lb.index]) { closeLightbox(); return; }
  var shots = g.screenshots, s = shots[lb.index], many = shots.length > 1;
  root.innerHTML = '<div class="lightbox" role="dialog" aria-modal="true" aria-label="Просмотр скриншотов: ' + esc(g.title) + '">' +
    '<div class="lightbox-bar">' +
      '<span class="lightbox-caption">' + esc(g.title) + ' · ' + (lb.index + 1) + ' из ' + shots.length + '</span>' +
      '<button type="button" class="lightbox-close" id="lbClose" aria-label="Закрыть просмотр">' + icon('x', 20) + '</button>' +
    '</div>' +
    (many ? '<button type="button" class="lightbox-nav prev" id="lbPrev" aria-label="Предыдущий скриншот">' + icon('chevron-left', 24) + '</button>' : '') +
    '<img class="lightbox-img" src="' + esc(s.url) + '" data-alt="' + esc(s.altUrl || '') + '" onerror="sdvgImgFallback(this)" alt="Скриншот ' + (lb.index + 1) + ': ' + esc(g.title) + '">' +
    (many ? '<button type="button" class="lightbox-nav next" id="lbNext" aria-label="Следующий скриншот">' + icon('chevron-right', 24) + '</button>' : '') +
  '</div>';
  var close = document.getElementById('lbClose');
  if (close) { close.addEventListener('click', closeLightbox); try { close.focus(); } catch (e) { /* ignore */ } }
  var prev = document.getElementById('lbPrev');
  if (prev) prev.addEventListener('click', function () { stepLightbox(-1); });
  var next = document.getElementById('lbNext');
  if (next) next.addEventListener('click', function () { stepLightbox(1); });
  var box = root.querySelector('.lightbox');
  if (box) box.addEventListener('mousedown', function (e) { if (e.target === box) closeLightbox(); });
}

// ---------- Клавиатура и запуск ----------
function onGlobalKeydown(e) {
  if (app.lightbox) {
    if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
    else if (e.key === 'Tab') {
      var root = document.getElementById('lightboxRoot');
      var f = root ? $$('button', root) : [];
      if (f.length) {
        e.preventDefault();
        var i = f.indexOf(document.activeElement);
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    }
    return;
  }
  if (modal) {
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    else if (e.key === 'Tab') trapFocus(e);
    return;
  }
}

// ---------- Новогодняя тема: ёлка на главной и снег ----------
function nyBlockHtml() {
  if ((siteData().theme || 'normal') !== 'newyear') return '';
  var spots = [
    { x: 124, y: 74, r: 9, c: '#ff5a5a' }, { x: 143, y: 98, r: 8, c: '#ffd166' },
    { x: 112, y: 112, r: 9, c: '#6fb7ff' }, { x: 150, y: 120, r: 8, c: '#ff8fc0' },
    { x: 92, y: 152, r: 10, c: '#ffd166' }, { x: 130, y: 158, r: 9, c: '#ff5a5a' },
    { x: 168, y: 150, r: 10, c: '#b79cff' }, { x: 106, y: 180, r: 8, c: '#ff8fc0' },
    { x: 156, y: 177, r: 9, c: '#6fb7ff' }, { x: 74, y: 206, r: 10, c: '#ff5a5a' },
    { x: 108, y: 214, r: 9, c: '#ffd166' }, { x: 148, y: 216, r: 10, c: '#b79cff' },
    { x: 186, y: 205, r: 10, c: '#6fe0a8' }, { x: 130, y: 192, r: 8, c: '#ff8fc0' },
    { x: 88, y: 228, r: 8, c: '#6fb7ff' }, { x: 172, y: 228, r: 8, c: '#ffd166' }
  ];
  var balls = spots.map(function (b) {
    return '<g class="ny-ball" data-cx="' + b.x + '" data-cy="' + b.y + '">' +
      '<circle cx="' + b.x + '" cy="' + b.y + '" r="' + b.r + '" fill="' + b.c + '"/>' +
      '<circle cx="' + (b.x - b.r * 0.32).toFixed(1) + '" cy="' + (b.y - b.r * 0.34).toFixed(1) + '" r="' + (b.r * 0.28).toFixed(1) + '" fill="rgba(255,255,255,.7)"/>' +
      '<rect x="' + (b.x - 2.5).toFixed(1) + '" y="' + (b.y - b.r - 4).toFixed(1) + '" width="5" height="4" rx="1.5" fill="#ffd166"/>' +
    '</g>';
  }).join('');
  var lights = [[104, 132], [130, 142], [158, 134], [84, 178], [114, 170], [146, 172], [178, 180], [62, 226], [96, 236], [130, 224], [164, 236], [198, 224]].map(function (p) {
    return '<circle class="ny-light" cx="' + p[0] + '" cy="' + p[1] + '" r="2.2" fill="#fff2b0"/>';
  }).join('');
  var tree = '<svg class="ny-tree" id="nyTree" viewBox="0 0 260 330" role="img" aria-label="Новогодняя ёлка с шарами — проведите по ним мышкой">' +
    '<defs><linearGradient id="nyTreeGrad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#49d696"/><stop offset="1" stop-color="#157a4d"/>' +
    '</linearGradient></defs>' +
    '<g class="ny-tree-sway">' +
      '<rect x="119" y="268" width="22" height="42" rx="4" fill="#7a4a2b"/>' +
      '<polygon points="130,100 40,238 220,238" fill="url(#nyTreeGrad)"/>' +
      '<polygon points="130,60 56,184 204,184" fill="url(#nyTreeGrad)"/>' +
      '<polygon points="130,22 74,132 186,132" fill="url(#nyTreeGrad)"/>' +
      '<path class="ny-tinsel" d="M72 142 Q130 164 188 142 M52 194 Q130 222 208 194 M34 246 Q130 278 226 246" fill="none" stroke="#ffd166" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="1 10"/>' +
      lights + balls +
      '<polygon class="ny-star" points="130,2 136,16 152,17 140,27 144,44 130,35 116,44 120,27 108,17 124,16" fill="#ffd166"/>' +
    '</g>' +
  '</svg>';
  return '<section class="ny-panel" aria-labelledby="nyTitle">' +
    '<p class="eyebrow">// с наступающим новым годом</p>' +
    '<h2 id="nyTitle">С Новым годом!</h2>' +
    '<div class="ny-tree-wrap">' + tree + '</div>' +
    '<p class="ny-lead">Снег идёт, ёлка наряжена. Проведите мышкой по шарам — они отзовутся.</p>' +
    '<p class="ny-hint">Наведите курсор на шарик — он отзовётся</p>' +
  '</section>';
}
function bindNyTree() {
  var svg = document.getElementById('nyTree');
  if (!svg) return;
  var balls = $$('.ny-ball', svg);
  function reset() {
    balls.forEach(function (b) { b.style.transform = ''; b.classList.remove('is-hot'); });
  }
  function react(e) {
    var r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var vx = (e.clientX - r.left) / r.width * 260;
    var vy = (e.clientY - r.top) / r.height * 330;
    balls.forEach(function (b) {
      var cx = +b.getAttribute('data-cx'), cy = +b.getAttribute('data-cy');
      var dx = cx - vx, dy = cy - vy;
      var dist = Math.sqrt(dx * dx + dy * dy) || 1;
      var reach = 58;
      if (dist < reach) {
        var force = 1 - dist / reach;
        var push = 4 + force * 14;
        var tx = (dx / dist) * push;
        var ty = (dy / dist) * push;
        var rot = (dx / dist) * force * 32;
        b.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) rotate(' + rot.toFixed(1) + 'deg)';
        b.classList.add('is-hot');
      } else {
        b.style.transform = '';
        b.classList.remove('is-hot');
      }
    });
  }
  svg.addEventListener('pointermove', react);
  svg.addEventListener('pointerdown', react);
  svg.addEventListener('pointerleave', reset);
  svg.addEventListener('pointercancel', reset);
}
var snowCanvas = null, snowRaf = 0, snowResize = null;
function stopSnow() {
  if (snowRaf) { try { cancelAnimationFrame(snowRaf); } catch (e) {} snowRaf = 0; }
  if (snowResize) { window.removeEventListener('resize', snowResize); snowResize = null; }
  if (snowCanvas && snowCanvas.parentNode) snowCanvas.parentNode.removeChild(snowCanvas);
  snowCanvas = null;
}
function startSnow() {
  if (snowCanvas) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var c = document.createElement('canvas');
  c.id = 'nySnow'; c.setAttribute('aria-hidden', 'true');
  document.body.appendChild(c);
  var ctx = c.getContext && c.getContext('2d');
  if (!ctx) { stopSnow(); return; }
  snowCanvas = c;
  var dpr = Math.min(window.devicePixelRatio || 1, 2), W = 0, H = 0, flakes = [];
  function resize() {
    W = window.innerWidth || 360; H = window.innerHeight || 640;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = W + 'px'; c.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var count = W < 600 ? 42 : 78, next = [];
    for (var i = 0; i < count; i++) {
      next.push(flakes[i] || {
        x: Math.random() * W, y: Math.random() * H,
        r: 0.8 + Math.random() * 2.6, s: 0.35 + Math.random() * 1.1,
        drift: (Math.random() - 0.5) * 0.35, phase: Math.random() * Math.PI * 2,
        op: 0.3 + Math.random() * 0.5
      });
    }
    flakes = next;
  }
  resize();
  snowResize = resize;
  window.addEventListener('resize', resize, { passive: true });
  var last = 0;
  function frame(t) {
    if (!snowCanvas) return;
    if (!last) last = t;
    var dt = Math.min(40, t - last) / 16.67;
    last = t;
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.s * dt;
      f.x += (f.drift + Math.sin(t * 0.0012 + f.phase) * 0.35) * dt;
      if (f.y > H + 8) { f.y = -8; f.x = Math.random() * W; }
      if (f.x < -10) f.x = W + 10; else if (f.x > W + 10) f.x = -10;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,' + f.op.toFixed(2) + ')';
      ctx.fill();
    }
    snowRaf = window.requestAnimationFrame(frame);
  }
  snowRaf = window.requestAnimationFrame(frame);
}
function applyTheme() {
  var on = (siteData().theme || 'normal') === 'newyear';
  document.body.classList.toggle('theme-newyear', on);
  if (on) startSnow(); else stopSnow();
}

// ---------- Steam: подпись в списке и подробности ----------
function steamMiniHtml(s) {
  if (!s) return '';
  var txt;
  if (s.inGame) txt = 'Играет: ' + esc(s.inGame);
  else if (s.gamesHidden) txt = 'Steam: игры скрыты';
  else if (s.topGames && s.topGames.length) {
    var g = s.topGames[0];
    txt = 'Любимая игра: ' + esc(g.name) + (g.hours ? ' · ' + g.hours + ' ч' : '');
  } else if (s.gamesCount) {
    txt = 'Steam: ' + s.gamesCount + ' ' + plural(s.gamesCount, 'игра', 'игры', 'игр');
  } else {
    txt = 'Steam подключён';
  }
  if (s.inGame && !s.gamesHidden && s.gamesCount) txt += ' · ' + s.gamesCount + ' ' + plural(s.gamesCount, 'игра', 'игры', 'игр');
  return icon('gamepad', 12) + ' ' + txt;
}
function steamModalHtml() {
  var m = modal || {};
  var s = m.steam || {};
  var title = 'Steam' + (m.name ? ' — ' + esc(m.name) : '');
  var head = '<div class="steam-me">' +
    (s.avatar ? '<img class="steam-avatar" src="' + esc(s.avatar) + '" alt="" width="56" height="56">' : '<span class="steam-avatar placeholder">' + icon('gamepad', 24) + '</span>') +
    '<div class="steam-me-info"><strong>' + esc(s.personaName || 'Steam-профиль') + '</strong>' +
      '<span class="steam-updated">' + (s.inGame ? 'Сейчас играет: ' + esc(s.inGame) : (s.personaState === 1 ? 'В сети' : 'Не в сети')) + '</span>' +
      (/^https?:\/\//i.test(s.profileUrl || '') ? '<a class="info-link" href="' + esc(s.profileUrl) + '" target="_blank" rel="noopener noreferrer">Открыть профиль Steam</a>' : '') +
    '</div></div>';
  function listHtml(text, arr) {
    if (!Array.isArray(arr) || !arr.length) return '';
    return '<h4 class="steam-list-title">' + esc(text) + '</h4><ul class="steam-games">' + arr.map(function (g) {
      return '<li><span>' + esc(g.name) + '</span><span class="steam-hours">' + (g.hours ? g.hours + ' ч' : '') + '</span></li>';
    }).join('') + '</ul>';
  }
  var stats = '';
  if (s.gamesHidden) stats += '<p class="admin-text">Игры профиля скрыты настройками приватности Steam.</p>';
  else {
    stats += '<p class="admin-text">Игр в библиотеке: ' + (s.gamesCount || 0) + ' · всего часов: ' + (s.totalHours || 0) + '</p>';
    stats += listHtml('Любимые игры', s.topGames);
  }
  stats += listHtml('Недавние игры за 2 недели', s.recentGames);
  if (!s.gamesHidden && !(s.topGames && s.topGames.length) && !(s.recentGames && s.recentGames.length)) {
    stats += '<p class="admin-text">Данных об играх пока нет — участник может нажать «Обновить данные» в профиле.</p>';
  }
  return '<div class="overlay" data-overlay><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">' +
    '<h2 id="dlgTitle">' + title + '</h2>' + head + stats +
    '<div class="dialog-actions"><button type="button" class="btn btn-primary" data-close>Готово</button></div>' +
  '</div></div>';
}
function bindSteamModal(dlg) { /* закрытие и фокус навешивает renderModal */ }
function handleSteamReturn() {
  var search = String(window.location.search || '');
  if (!search) return;
  var params = {};
  search.replace(/^\?/, '').split('&').forEach(function (pair) {
    if (!pair) return;
    var i = pair.indexOf('=');
    var k = i === -1 ? pair : pair.slice(0, i);
    var v = i === -1 ? '' : pair.slice(i + 1);
    try { params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { params[k] = v; }
  });
  if (!params.steam) return;
  try { history.replaceState(null, '', window.location.pathname + window.location.hash); } catch (e) { /* ignore */ }
  if (params.steam === 'connected') toast('Steam подключён');
  else toast(params.msg || 'Не удалось подключить Steam', 'error', 5500);
}

// ---------- Профиль участника (#/user/<id>) ----------
function findParticipant(id) {
  var list = siteData().participants;
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}
function findAccountFor(p) {
  if (!isAdmin() || !p || !p.userId || !app.data || !Array.isArray(app.data.users)) return null;
  for (var i = 0; i < app.data.users.length; i++) if (app.data.users[i].id === p.userId) return app.data.users[i];
  return null;
}
function formatProfileDate(ms) {
  if (!ms) return '';
  try { return new Date(ms).toLocaleString('ru-RU'); } catch (e) { return ''; }
}
function steamGamesListHtml(title, arr) {
  if (!Array.isArray(arr) || !arr.length) return '';
  return '<h3 class="steam-list-title">' + esc(title) + '</h3><ul class="steam-games">' + arr.map(function (g) {
    return '<li><span>' + esc(g.name) + '</span><span class="steam-hours">' + (g.hours ? esc(String(g.hours)) + ' ч' : '') + '</span></li>';
  }).join('') + '</ul>';
}
function userProfileHtml(p) {
  var roleIds = Array.isArray(p.roles) ? p.roles : [];
  var acc = findAccountFor(p);
  var s = p.steam;
  var admin = isAdmin();
  var own = !!(app.user && p.userId && app.user.id === p.userId);
  var meta = '';
  if (acc) {
    var lines = [];
    if (acc.login) lines.push('<span><strong>Логин:</strong> @' + esc(acc.login) + '</span>');
    if (acc.createdAt) lines.push('<span><strong>На сайте с:</strong> ' + esc(formatProfileDate(acc.createdAt)) + '</span>');
    if (acc.lastLogin) lines.push('<span><strong>Последний вход:</strong> ' + esc(formatProfileDate(acc.lastLogin)) + '</span>');
    if (lines.length) meta = '<div class="profile-meta">' + lines.join('') + '</div>';
  }
  var steamHtml = '';
  if (!p.userId) {
    steamHtml = '<p class="admin-text">У этого участника нет аккаунта на сайте, поэтому Steam не подключён.</p>';
  } else if (!s) {
    steamHtml = '<p class="admin-text">Steam не подключён.</p>';
  } else {
    var head = '<div class="steam-me profile-steam-head">' +
      (s.avatar ? '<img class="steam-avatar steam-avatar-xl" src="' + esc(s.avatar) + '" alt="" width="64" height="64">' : '<span class="steam-avatar steam-avatar-xl placeholder">' + icon('gamepad', 28) + '</span>') +
      '<div class="steam-me-info"><strong>' + esc(s.personaName || 'Steam-профиль') + '</strong>' +
        '<span class="steam-updated">' + (s.inGame ? 'Сейчас играет: ' + esc(s.inGame) : (s.personaState === 1 ? 'В сети' : 'Не в сети')) + '</span>' +
        '<span class="steam-id">SteamID: ' + esc(s.steamId || '') + '</span>' +
        (/^https?:\/\//i.test(s.profileUrl || '') ? '<a class="info-link" href="' + esc(s.profileUrl) + '" target="_blank" rel="noopener noreferrer">Открыть профиль Steam</a>' : '') +
      '</div></div>';
    var stats = '<div class="profile-stats">' +
      '<div class="profile-stat"><span class="profile-stat-num">' + (s.gamesCount || 0) + '</span><span class="profile-stat-label">' + plural(s.gamesCount || 0, 'игра', 'игры', 'игр') + '</span></div>' +
      '<div class="profile-stat"><span class="profile-stat-num">' + (s.totalHours || 0) + '</span><span class="profile-stat-label">' + plural(s.totalHours || 0, 'час', 'часа', 'часов') + ' в Steam</span></div>' +
      (s.topGames && s.topGames.length ? '<div class="profile-stat"><span class="profile-stat-num profile-stat-small">' + esc(s.topGames[0].name) + '</span><span class="profile-stat-label">любимая игра' + (s.topGames[0].hours ? ' · ' + s.topGames[0].hours + ' ч' : '') + '</span></div>' : '') +
    '</div>';
    var updated = '<p class="profile-updated">' + (s.updatedAt ? 'Данные Steam обновлены: ' + esc(formatProfileDate(s.updatedAt)) : 'Данные Steam ещё не загружались.') + ' · ' + steamCountdownHtml(s) + '</p>';
    var games = '';
    if (s.gamesHidden) {
      games = '<p class="admin-text">Игры скрыты настройками приватности Steam («Детали игр» недоступны).</p>';
    } else {
      games += steamGamesListHtml('Недавние игры за 2 недели', s.recentGames);
      games += steamGamesListHtml('Любимые игры по часам', s.topGames);
      if (!(s.recentGames && s.recentGames.length) && !(s.topGames && s.topGames.length)) games += '<p class="admin-text">Игр пока нет или данные не загружены.</p>';
    }
    steamHtml = head + stats + updated + games;
  }
  var canRefresh = !!(p.userId && s && (admin || own));
  return '<section class="profile-page">' +
    '<a class="back" href="#/">' + icon('arrow-left', 16) + ' Назад к участникам</a>' +
    '<div class="profile-card">' +
      '<div class="profile-head">' + avatarHtml(p, 'avatar-lg') +
        '<div class="profile-head-info"><h1>' + esc(p.name) + '</h1>' +
          '<div class="profile-roles">' + (roleIds.length ? roleBadgesHtml(roleIds) : '') + '</div>' +
          meta +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="profile-section">' +
      '<div class="section-head"><h2>Steam</h2>' +
        (canRefresh ? '<button type="button" class="btn btn-soft btn-sm" id="profileSteamRefresh">Обновить данные</button>' : '') +
      '</div>' + steamHtml +
    '</div>' +
  '</section>';
}
function bindUserProfile(p) {
  var btn = document.getElementById('profileSteamRefresh');
  if (!btn) return;
  btn.addEventListener('click', async function () {
    if (btn.disabled) return;
    var old = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Обновляем…';
    try {
      var res = await api('refreshSteam', p.userId ? { userId: p.userId } : {});
      if (res.user) app.user = normalizeUser(res.user);
      if (res.data) applyServerData(res.data);
      render();
      toast('Данные Steam обновлены');
    } catch (ex) {
      toast((ex && ex.message) || 'Не удалось обновить данные Steam.', 'error', 5500);
      if (document.contains(btn)) { btn.disabled = false; btn.textContent = old; }
    }
  });
}
function missingUserHtml() {
  return '<section class="setup">' +
    '<p class="eyebrow">// участник</p>' +
    '<h1>Участник не найден</h1>' +
    '<p class="lead">Возможно, его уже удалили из списка участников.</p>' +
    '<div class="dialog-actions left"><a class="btn btn-primary" href="#/">' + icon('arrow-left', 16) + ' К участникам</a></div>' +
  '</section>';
}

// ---------- Топ-5 участников по часам в Steam за 2 недели ----------
function steamHours2w(s) {
  if (!s) return 0;
  if (typeof s.hours2w === 'number' && s.hours2w > 0) return s.hours2w;
  if (Array.isArray(s.recentGames) && s.recentGames.length) {
    var sum = 0;
    s.recentGames.forEach(function (g) { sum += Number(g.hours) || 0; });
    return sum;
  }
  return 0;
}
function topSteamHtml() {
  var list = siteData().participants.filter(function (p) { return !!p.steam; })
    .map(function (p) { return { p: p, hours: steamHours2w(p.steam) }; })
    .filter(function (x) { return x.hours > 0; })
    .sort(function (a, b) { return b.hours - a.hours; })
    .slice(0, 5);
  var rows = list.map(function (x, i) {
    var s = x.p.steam;
    var sub = s.inGame ? 'Сейчас играет: ' + esc(s.inGame) : (s.personaName ? esc(s.personaName) : 'Steam');
    return '<li class="top-steam-row">' +
      '<a class="top-steam-link" href="#/user/' + encodeURIComponent(x.p.id) + '">' +
        '<span class="top-steam-rank' + (i < 3 ? ' is-top' : '') + '">' + (i + 1) + '</span>' +
        avatarHtml(x.p) +
        '<span class="top-steam-main"><span class="top-steam-name">' + esc(x.p.name) + '</span>' +
          '<span class="top-steam-sub">' + sub + '</span></span>' +
        '<span class="top-steam-hours">' + x.hours + ' ' + plural(x.hours, 'час', 'часа', 'часов') + '</span>' +
      '</a>' +
    '</li>';
  }).join('');
  return '<section class="top-steam" aria-labelledby="topSteamTitle">' +
    '<div class="section-head">' +
      '<h2 id="topSteamTitle">Топ-5 участников месяца в Steam</h2>' +
      '<span class="pill">за 2 недели</span>' +
    '</div>' +
    (rows
      ? '<ol class="top-steam-list">' + rows + '</ol>'
      : '<p class="empty-mini">Пока нет данных о времени в Steam за последние 2 недели. Подключите Steam в профиле и нажмите «Обновить данные».</p>') +
  '</section>';
}

// ---------- Тихое автообновление данных открытой страницы раз в 10 минут ----------
var autoDataBusy = false;
async function refreshOpenPageData() {
  if (autoDataBusy || !apiUrl || app.screen !== 'ready') return;
  if (document.hidden) return;
  if (modal || app.lightbox) return;
  var ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return;
  autoDataBusy = true;
  try {
    var res = await api(app.user ? 'me' : 'getData');
    if (res && res.user) app.user = normalizeUser(res.user);
    if (res && res.data && app.screen === 'ready') {
      applyServerData(res.data);
      render();
    }
  } catch (e) { /* временные сетевые ошибки игнорируем — следующая попытка через 10 минут */ }
  autoDataBusy = false;
}

// ---------- Обратный отсчёт до автообновления Steam ----------
var steamCountdownTimer = null;
var steamAutoTryAt = 0;
function steamNextUpdate(s) {
  var base = (s && s.updatedAt) ? Number(s.updatedAt) : Date.now();
  return base + 10 * 60 * 1000;
}
function steamCountdownText(until) {
  var left = until - Date.now();
  if (left <= 0) return 'Автообновление: вот-вот';
  var total = Math.ceil(left / 1000);
  var m = Math.floor(total / 60);
  var sec = total % 60;
  return 'Автообновление через ' + (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
}
function steamCountdownHtml(s) {
  var until = steamNextUpdate(s);
  return '<span class="steam-countdown" data-steam-until="' + until + '">' + esc(steamCountdownText(until)) + '</span>';
}
function tickSteamCountdown() {
  var now = Date.now();
  var els = $$('[data-steam-until]');
  if (!els.length) return;
  var due = false;
  els.forEach(function (el) {
    var until = Number(el.getAttribute('data-steam-until')) || 0;
    if (until - now <= 0) due = true;
    if (until - now <= 0) el.textContent = 'Автообновление: вот-вот';
    else el.textContent = steamCountdownText(until);
  });
  if (due && now >= steamAutoTryAt) {
    var btn = document.getElementById('steamRefreshBtn') || document.getElementById('profileSteamRefresh');
    if (btn && !btn.disabled) {
      steamAutoTryAt = now + 10 * 60 * 1000;
      btn.click();
    }
  }
}
function startSteamCountdown() {
  if (steamCountdownTimer) return;
  tickSteamCountdown();
  steamCountdownTimer = window.setInterval(tickSteamCountdown, 1000);
}

function init() {
  window.addEventListener('hashchange', render);
  document.addEventListener('keydown', onGlobalKeydown);
  document.addEventListener('click', onInfoSpoilerClick);
  document.addEventListener('keydown', onInfoSpoilerKeydown);
  window.addEventListener('dragover', function (e) { if (document.getElementById('dropzone')) e.preventDefault(); });
  window.addEventListener('drop', function (e) { if (document.getElementById('dropzone')) e.preventDefault(); });
  window.setInterval(refreshOpenPageData, 10 * 60 * 1000);
  startSteamCountdown();
  boot();
}
init();
