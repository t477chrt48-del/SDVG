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
        '<span class="chip-roles"><span class="chip-roles-inner">' + roleBadgesHtml(ids) + '</span></span>' +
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
  updateMobileTopbarHeight();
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

  if (app.screen !== 'ready') {
    if (app.screen === 'setup') {
      appEl.innerHTML = setupScreenHtml();
      bindSetupScreen();
      document.title = 'Подключение сервера — СДВГ';
    } else if (app.screen === 'error') {
      appEl.innerHTML = errorScreenHtml();
      bindErrorScreen();
      document.title = 'Нет связи — СДВГ';
    } else {
      appEl.innerHTML = loadingScreenHtml();
      document.title = 'Загрузка — СДВГ';
    }
    lastRouteKey = null;
    return;
  }

  var routeKey = route.name + ':' + (route.id || '');
  var changed = routeKey !== lastRouteKey;
  if (route.name === 'home') {
    appEl.innerHTML = homeHtml();
    bindHome();
    document.title = 'СДВГ — игровое комьюнити';
  } else if (route.name === 'games') {
    appEl.innerHTML = gamesPageHtml();
    bindGamesPage();
    document.title = 'Игры и скриншоты — СДВГ';
  } else if (route.name === 'game') {
    var game = findGame(route.id);
    if (game) {
      appEl.innerHTML = detailHtml(game);
      bindDetail(game);
      document.title = game.title + ' — СДВГ';
    } else {
      appEl.innerHTML = missingGameHtml();
      document.title = 'Игра не найдена — СДВГ';
    }
  } else {
    appEl.innerHTML = notFoundHtml();
    document.title = 'Страница не найдена — СДВГ';
  }
  if (app.lightbox) renderLightbox();
  else { var lr = document.getElementById('lightboxRoot'); if (lr) lr.innerHTML = ''; }
  if (!modal && !app.lightbox) document.body.classList.remove('modal-open');
  if (changed) {
    lastRouteKey = routeKey;
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
    var topbar = document.querySelector('.topbar');
    if (topbar) topbar.classList.remove('is-compact');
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
  return '' +
    '<section class="hero">' +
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
        '<div class="panel-head">' +
          '<h2 id="participantsTitle">Участники</h2>' +
          '<span class="pill" aria-label="Человек в списке: ' + st.participants.length + '">' + st.participants.length + '</span>' +
        '</div>' +
        participantsHtml() +
      '</aside>' +
    '</section>';
}

function participantsHtml() {
  var list = siteData().participants;
  var rows = list.map(function (p, i) {
    var roleIds = Array.isArray(p.roles) ? p.roles : [];
    var badges = roleIds.length ? '<span class="person-roles">' + roleBadgesHtml(roleIds) + '</span>' : '';
    return '<li class="person">' +
      '<span class="person-idx" aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span>' +
      avatarHtml(p) +
      '<span class="person-main">' +
        '<span class="person-name">' + esc(p.name) + '</span>' +
        badges +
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

// ---------- Мобильная шапка: при листании вниз сворачивается до логотипа и аватарки, при возврате к началу страницы — разворачивается ----------
// На мобильных шапка закреплена (position:fixed), а её исходная высота хранится в --topbar-h:
// так сворачивание не меняет высоту документа и не сдвигает страницу (из-за этого раньше дёргалось).
function updateMobileTopbarHeight() {
  var header = document.querySelector('.topbar');
  if (!header) return;
  if (!window.matchMedia('(max-width: 720px)').matches) return;
  var compact = header.classList.contains('is-compact');
  if (compact) { header.classList.add('is-measuring'); header.classList.remove('is-compact'); }
  var h = Math.round(header.getBoundingClientRect().height);
  document.documentElement.style.setProperty('--topbar-h', h + 'px');
  if (compact) { header.classList.remove('is-measuring'); header.classList.add('is-compact'); }
}
function initMobileTopbar() {
  var header = document.querySelector('.topbar');
  if (!header) return;
  var mq = window.matchMedia('(max-width: 720px)');
  var lastY = window.scrollY || window.pageYOffset || 0;
  var ticking = false;
  function baseHeight() {
    var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h'));
    return v > 0 ? v : 112;
  }
  function update() {
    ticking = false;
    var y = Math.max(0, window.scrollY || window.pageYOffset || 0);
    if (!mq.matches) {
      header.classList.remove('is-compact');
      lastY = y;
      return;
    }
    if (y <= 4) {
      header.classList.remove('is-compact');
      lastY = y;
      return;
    }
    var dy = y - lastY;
    if (Math.abs(dy) < 18) return; // порог, чтобы шапка не дёргалась на мелких движениях
    // Сворачиваем только при прокрутке вниз и только когда шапка уже прокручена (иначе под ней пустая полоса).
    // При прокрутке вверх шапка остаётся свёрнутой и разворачивается, только когда страница вернулась к началу.
    if (dy > 0 && y > baseHeight() + 6) header.classList.add('is-compact');
    lastY = y;
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; window.requestAnimationFrame(update); }
  }, { passive: true });
  window.addEventListener('resize', updateMobileTopbarHeight, { passive: true });
  function onBreakpointChange() {
    updateMobileTopbarHeight();
    if (!mq.matches) header.classList.remove('is-compact');
    lastY = window.scrollY || window.pageYOffset || 0;
  }
  if (mq.addEventListener) mq.addEventListener('change', onBreakpointChange);
  else if (mq.addListener) mq.addListener(onBreakpointChange);
  updateMobileTopbarHeight();
}

function init() {
  window.addEventListener('hashchange', render);
  document.addEventListener('keydown', onGlobalKeydown);
  document.addEventListener('click', onInfoSpoilerClick);
  document.addEventListener('keydown', onInfoSpoilerKeydown);
  window.addEventListener('dragover', function (e) { if (document.getElementById('dropzone')) e.preventDefault(); });
  window.addEventListener('drop', function (e) { if (document.getElementById('dropzone')) e.preventDefault(); });
  initMobileTopbar();
  boot();
}
init();
