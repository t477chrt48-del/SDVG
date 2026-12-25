/**
 * СДВГ — серверная часть для Google Apps Script.
 *
 * Что делает:
 *  - хранит пользователей, сессии, счётчик, участников, игры и скриншоты
 *    в Google Таблице (листы создаются автоматически);
 *  - скриншоты сохраняет файлами на Google Диск (папка «СДВГ — скриншоты»);
 *  - принимает POST-запросы JSON { action, ... } и отвечает JSON { ok, ... }.
 *
 * Как подключить — см. README.md в этой папке.
 */

var SPREADSHEET_ID = '';          // можно оставить пустым: таблица создастся сама (или привяжите скрипт к таблице)
var DRIVE_FOLDER_NAME = 'СДВГ — скриншоты';
var AVATAR_FOLDER_NAME = 'СДВГ — аватары';
var TOKEN_TTL_DAYS = 30;
var HASH_ROUNDS = 200;
var MAX_SHOT_BYTES = 4 * 1024 * 1024;
var MAX_AVATAR_BYTES = 400 * 1024;
var MAX_PARTICIPANTS = 500;
var MAX_GAMES = 500;
var MAX_GAME_INFO = 3000;
var MAX_SHOTS_PER_GAME = 120;
var MAX_ROLES = 30;
var STATUSES = ['Играем', 'В планах', 'Пройдено', 'Заброшено'];
var ROLE_COLORS = ['green', 'violet', 'orange', 'pink', 'blue', 'yellow', 'gray'];
var MAX_SCORE = 99999;

var SHEETS = {
  users: { title: 'Пользователи', cols: ['id', 'login', 'name', 'salt', 'hash', 'role', 'roles', 'createdAt', 'lastLogin', 'avatar', 'steam', 'steamCache'] },
  sessions: { title: 'Сессии', cols: ['token', 'userId', 'expiresAt', 'createdAt'] },
  settings: { title: 'Настройки', cols: ['key', 'value'] },
  participants: { title: 'Участники', cols: ['id', 'name', 'createdAt', 'userId'] },
  games: { title: 'Игры', cols: ['id', 'title', 'genre', 'status', 'description', 'info', 'createdAt', 'updatedAt'] },
  shots: { title: 'Скриншоты', cols: ['id', 'gameId', 'fileId', 'width', 'height', 'createdAt'] }
};

var _ss = null;
var _sheets = {};

// ======================= HTTP-точки входа =======================

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params['openid.mode'] || params.action === 'steamCallback') {
    return handleSteamCallback_(params);
  }
  return json_({ ok: true, service: 'sdvg', version: 13, hint: 'Отправляйте POST с JSON: { "action": "getData" }', time: Date.now() });
}

function doPost(e) {
  try {
    var body = {};
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (err) {
      return json_({ ok: false, code: 'bad-request', error: 'Некорректный запрос.' });
    }
    var action = String(body.action || '');
    return json_(route_(action, body));
  } catch (err) {
    if (err && err.apiCode) {
      return json_({ ok: false, code: err.apiCode, error: err.message });
    }
    try { console.error(err && err.stack ? err.stack : String(err)); } catch (e2) {}
    return json_({ ok: false, code: 'server', error: 'Внутренняя ошибка сервера. Попробуйте ещё раз.' });
  }
}

/** Необязательная функция: запустите один раз вручную, чтобы создать таблицу и папку и выдать разрешения. */
function setup() {
  var ss = getSS_();
  var folder = getShotsFolder_();
  Logger.log('Таблица: ' + ss.getUrl());
  Logger.log('Папка для скриншотов: ' + folder.getUrl());
  Logger.log('Готово. Осталось развернуть скрипт как веб-приложение (Доступ: Все).');
}

function route_(action, p) {
  switch (action) {
    case 'ping': return { ok: true, service: 'sdvg', version: 13, time: Date.now() };
    case 'register': return actionRegister_(p);
    case 'login': return actionLogin_(p);
    case 'logout': return withLock_(function () { return actionLogout_(p); });
    case 'me': return actionMe_(p);
    case 'getData': return actionGetData_(p);
    case 'addParticipant': return withLock_(function () { return actionAddParticipant_(p); });
    case 'removeParticipant': return withLock_(function () { return actionRemoveParticipant_(p); });
    case 'saveGame': return withLock_(function () { return actionSaveGame_(p); });
    case 'setGameInfo': return withLock_(function () { return actionSetGameInfo_(p); });
    case 'deleteGame': return withLock_(function () { return actionDeleteGame_(p); });
    case 'addScreenshot': return withLock_(function () { return actionAddScreenshot_(p); });
    case 'deleteScreenshot': return withLock_(function () { return actionDeleteScreenshot_(p); });
    case 'setRole': return withLock_(function () { return actionSetRole_(p); });
    case 'saveRole': return withLock_(function () { return actionSaveRole_(p); });
    case 'deleteRole': return withLock_(function () { return actionDeleteRole_(p); });
    case 'deleteUser': return withLock_(function () { return actionDeleteUser_(p); });
    case 'changePassword': return withLock_(function () { return actionChangePassword_(p); });
    case 'setAvatar': return withLock_(function () { return actionSetAvatar_(p); });
    case 'deleteAvatar': return withLock_(function () { return actionDeleteAvatar_(p); });
    case 'setTheme': return withLock_(function () { return actionSetTheme_(p); });
    case 'steamLoginUrl': return actionSteamLoginUrl_(p);
    case 'refreshSteam': return withLock_(function () { return actionRefreshSteam_(p); });
    case 'disconnectSteam': return withLock_(function () { return actionDisconnectSteam_(p); });
    default: apiError_('unknown-action', 'Неизвестное действие: ' + action);
  }
}

// ======================= Действия: аккаунты =======================

function actionRegister_(p) {
  return withLock_(function () {
    var login = normLogin_(p.login);
    var password = String(p.password || '');
    if (!/^[a-z0-9_.-]{3,32}$/.test(login)) {
      apiError_('validation', 'Логин: от 3 до 32 символов — латиница, цифры, точка, дефис или подчёркивание.');
    }
    if (password.length < 6) apiError_('validation', 'Пароль должен быть не короче 6 символов.');
    if (password.length > 72) apiError_('validation', 'Пароль слишком длинный: максимум 72 символа.');
    var name = clean_(p.name, 40) || login;
    var users = readTable_('users').rows;
    for (var i = 0; i < users.length; i++) {
      if (String(users[i].login).toLowerCase() === login) {
        apiError_('login-taken', 'Этот логин уже занят. Придумайте другой или войдите в аккаунт.');
      }
    }
    var rolesArr = ['user'];
    if (users.length === 0) {
      var setupCode = getProp_('SETUP_CODE');
      if (setupCode && String(p.setupCode || '') !== setupCode) {
        apiError_('setup-code', 'Для регистрации первого администратора нужен код настройки (SETUP_CODE в свойствах скрипта).');
      }
      rolesArr = ['admin'];
    }
    var salt = makeSalt_();
    var now = Date.now();
    var user = { id: newId_('u'), login: login, name: name, salt: salt, hash: 'v1$' + HASH_ROUNDS + '$' + hashPassword_(password, salt, HASH_ROUNDS), role: rolesArr[0], roles: JSON.stringify(rolesArr), createdAt: now, lastLogin: now, avatar: '' };
    appendRow_('users', user);
    // Зарегистрированный участник сразу появляется в списке «Участники» на главной (и в счётчике).
    appendRow_('participants', { id: newId_('p'), name: name, createdAt: now, userId: user.id });
    var token = createSession_(user.id);
    var pub = publicUser_(user);
    return { ok: true, token: token, user: pub, data: buildData_(user), setup: setupInfo_() };
  });
}

function actionLogin_(p) {
  return withLock_(function () {
    var login = normLogin_(p.login);
    var password = String(p.password || '');
    var users = readTable_('users').rows;
    var found = null;
    for (var i = 0; i < users.length; i++) {
      if (String(users[i].login).toLowerCase() === login) { found = users[i]; break; }
    }
    if (!found || !verifyPassword_(password, String(found.salt || ''), found.hash)) {
      Utilities.sleep(400);
      apiError_('bad-credentials', 'Неверный логин или пароль.');
    }
    updateRow_('users', found._row, { lastLogin: Date.now() });
    var token = createSession_(found.id);
    var pub = publicUser_(found);
    return { ok: true, token: token, user: pub, data: buildData_(found), setup: setupInfo_() };
  });
}

function actionLogout_(p) {
  var token = String(p.token || '');
  if (token) {
    var rows = readTable_('sessions').rows;
    var toDelete = [];
    rows.forEach(function (r) { if (r.token === token) toDelete.push(r._row); });
    deleteRows_('sessions', toDelete);
  }
  return { ok: true };
}

function actionMe_(p) {
  var found = getSessionUser_(p.token);
  if (!found) apiError_('auth', 'Сессия истекла. Войдите в аккаунт снова.');
  try { syncParticipants_(); } catch (e) { /* синхронизация не должна ломать вход */ }
  return { ok: true, user: publicUser_(found.user), data: buildData_(found.user), setup: setupInfo_() };
}

function actionChangePassword_(p) {
  var user = authUser_(p);
  var current = String(p.current || '');
  var next = String(p.newPassword || '');
  if (!verifyPassword_(current, String(user.salt || ''), user.hash)) {
    apiError_('bad-credentials', 'Текущий пароль указан неверно.');
  }
  if (next.length < 6) apiError_('validation', 'Новый пароль должен быть не короче 6 символов.');
  if (next.length > 72) apiError_('validation', 'Новый пароль слишком длинный: максимум 72 символа.');
  if (next === current) apiError_('validation', 'Новый пароль совпадает с текущим — придумайте другой.');
  var salt = makeSalt_();
  updateRow_('users', user._row, { salt: salt, hash: 'v1$' + HASH_ROUNDS + '$' + hashPassword_(next, salt, HASH_ROUNDS) });
  // завершаем остальные сессии этого пользователя, текущую оставляем
  var curToken = String(p.token || '');
  var rows = readTable_('sessions').rows;
  var extra = [];
  rows.forEach(function (r) {
    if (String(r.userId) === String(user.id) && r.token !== curToken) extra.push(r._row);
  });
  deleteRows_('sessions', extra);
  return { ok: true, message: 'Пароль изменён.' };
}

function actionSetRole_(p) {
  var actor = authUser_(p, true);
  var roles = getRoles_();
  var wanted = [];
  if (Array.isArray(p.roleIds)) {
    p.roleIds.forEach(function (id) { wanted.push(String(id)); });
  } else if (p.roleId || p.role) {
    wanted.push(String(p.roleId || p.role));
  }
  var clean = [];
  wanted.forEach(function (id) { if (id && clean.indexOf(id) === -1) clean.push(id); });
  if (!clean.length) apiError_('validation', 'У пользователя должна быть хотя бы одна роль.');
  clean.forEach(function (id) {
    var ok = false;
    roles.forEach(function (r) { if (r.id === id) ok = true; });
    if (!ok) apiError_('validation', 'Такой роли нет. Обновите страницу — возможно, роль уже удалили.');
  });
  var users = readTable_('users').rows;
  var target = null;
  users.forEach(function (u) { if (String(u.id) === String(p.userId)) target = u; });
  if (!target) apiError_('not-found', 'Пользователь не найден.');
  var wasAdmin = isAdminUser_(target, roles);
  var willAdmin = clean.some(function (id) { return !!roleById_(roles, id).admin; });
  if (wasAdmin && !willAdmin) {
    if (countAdmins_(users, roles) <= 1) {
      apiError_('last-admin', 'Нельзя снять права администратора с последнего админа. Сначала назначьте другого.');
    }
  }
  updateRow_('users', target._row, { role: clean[0], roles: JSON.stringify(clean) });
  var me = freshUser_(actor.id) || actor;
  return { ok: true, data: buildData_(me), me: publicUser_(me) };
}

function actionSaveRole_(p) {
  var actor = authUser_(p, true);
  var r = (p && p.role) || {};
  var name = clean_(r.name, 24);
  if (name.length < 2) apiError_('validation', 'Название роли — от 2 до 24 символов.');
  var color = ROLE_COLORS.indexOf(String(r.color)) !== -1 ? String(r.color) : 'violet';
  var canAdmin = !!r.admin;
  var roles = getRoles_();
  var id = String(r.id || '');
  if (id) {
    if (id === 'admin' || id === 'user') apiError_('forbidden', 'Встроенные роли «Админ» и «Участник» менять нельзя.');
    var found = null;
    roles.forEach(function (x) { if (x.id === id) found = x; });
    if (!found) apiError_('not-found', 'Роль не найдена — возможно, её уже удалили.');
    roles.forEach(function (x) {
      if (x.id !== id && x.name.toLowerCase() === name.toLowerCase()) apiError_('duplicate', 'Роль с таким названием уже есть.');
    });
    var wasAdmin = !!found.admin;
    found.name = name;
    found.color = color;
    found.admin = canAdmin;
    // нельзя оставить сайт без администраторов
    if (wasAdmin && !canAdmin) {
      if (countAdmins_(readTable_('users').rows, roles) <= 0) {
        apiError_('last-admin', 'Нельзя убрать права администратора у этой роли: больше некому управлять сайтом. Сначала назначьте другого админа.');
      }
    }
  } else {
    roles.forEach(function (x) {
      if (x.name.toLowerCase() === name.toLowerCase()) apiError_('duplicate', 'Роль с таким названием уже есть.');
    });
    if (roles.length >= MAX_ROLES) apiError_('limit', 'Достигнут предел: ' + MAX_ROLES + ' ролей.');
    var newRole = { id: newId_('r'), name: name, color: color, admin: canAdmin };
    roles.push(newRole);
    id = newRole.id;
  }
  setSetting_('roles', JSON.stringify(roles));
  var me = freshUser_(actor.id) || actor;
  return { ok: true, data: buildData_(me), me: publicUser_(me), roleId: id };
}

function actionDeleteRole_(p) {
  var actor = authUser_(p, true);
  var id = String((p && p.id) || '');
  if (id === 'admin' || id === 'user') apiError_('forbidden', 'Встроенные роли «Админ» и «Участник» удалить нельзя.');
  var roles = getRoles_();
  var idx = -1;
  roles.forEach(function (x, i) { if (x.id === id) idx = i; });
  if (idx === -1) apiError_('not-found', 'Роль не найдена — возможно, её уже удалили.');
  roles.splice(idx, 1);
  // убираем роль у всех пользователей; если у кого-то не осталось ролей — становится «Участник»
  var users = readTable_('users').rows;
  var updates = [];
  var adminsLeft = 0;
  users.forEach(function (u) {
    var ids = rawRoles_(u);
    if (ids.indexOf(id) !== -1) {
      ids = ids.filter(function (x) { return x !== id; });
      if (!ids.length) ids = ['user'];
      updates.push({ row: u._row, ids: ids });
    }
    var known = ids.filter(function (x) { return roles.some(function (r) { return r.id === x; }); });
    if (!known.length) known = ['user'];
    if (known.some(function (x) { return !!roleById_(roles, x).admin; })) adminsLeft++;
  });
  if (adminsLeft <= 0) {
    apiError_('last-admin', 'Нельзя удалить эту роль: с ней связаны права последнего администратора. Сначала назначьте другого админа.');
  }
  setSetting_('roles', JSON.stringify(roles));
  updates.forEach(function (up) { updateRow_('users', up.row, { role: up.ids[0], roles: JSON.stringify(up.ids) }); });
  var me = freshUser_(actor.id) || actor;
  return { ok: true, data: buildData_(me), me: publicUser_(me) };
}

function actionDeleteUser_(p) {
  var actor = authUser_(p, true);
  if (String(p.userId) === String(actor.id)) apiError_('self-delete', 'Нельзя удалить собственный аккаунт.');
  var users = readTable_('users').rows;
  var target = null;
  users.forEach(function (u) { if (String(u.id) === String(p.userId)) target = u; });
  if (!target) apiError_('not-found', 'Пользователь не найден.');
  deleteRows_('users', [target._row]);
  var extra = [];
  readTable_('sessions').rows.forEach(function (r) { if (String(r.userId) === String(target.id)) extra.push(r._row); });
  deleteRows_('sessions', extra);
  // удалённый аккаунт уходит и из списка «Участники» на главной
  var partRows = [];
  readTable_('participants').rows.forEach(function (r) { if (String(r.userId || '') === String(target.id)) partRows.push(r._row); });
  deleteRows_('participants', partRows);
  var me = freshUser_(actor.id) || actor;
  return { ok: true, data: buildData_(me), me: publicUser_(me) };
}

// ---------- Аватары ----------

function actionSetAvatar_(p) {
  var user = authUser_(p);
  var m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(p.dataUrl || ''));
  if (!m) apiError_('validation', 'Поддерживаются изображения WebP, JPEG и PNG.');
  var ext = m[1];
  var bytes;
  try { bytes = Utilities.base64Decode(m[2]); } catch (e) { apiError_('validation', 'Не удалось прочитать изображение.'); }
  if (!bytes || !bytes.length) apiError_('validation', 'Пустое изображение.');
  if (bytes.length > MAX_AVATAR_BYTES) apiError_('limit', 'Аватар слишком большой (максимум 400 КБ).');
  var folder = getAvatarsFolder_();
  var oldFileId = String(user.avatar || '');
  var file = folder.createFile(Utilities.newBlob(bytes, 'image/' + ext, 'avatar-' + user.id + '-' + Date.now() + '.' + ext));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) { /* политика домена может запрещать публичные ссылки */ }
  updateRow_('users', user._row, { avatar: file.getId() });
  if (oldFileId) trashFile_(oldFileId);
  var fresh = freshUser_(user.id) || user;
  return { ok: true, user: publicUser_(fresh), data: buildData_(fresh) };
}

function actionDeleteAvatar_(p) {
  var user = authUser_(p);
  var oldFileId = String(user.avatar || '');
  if (oldFileId) {
    updateRow_('users', user._row, { avatar: '' });
    trashFile_(oldFileId);
  }
  var fresh = freshUser_(user.id) || user;
  return { ok: true, user: publicUser_(fresh), data: buildData_(fresh) };
}

// ======================= Действия: данные сайта =======================

function actionGetData_(p) {
  var found = getSessionUser_(p.token);
  var user = found ? found.user : null;
  try { syncParticipants_(); } catch (e) { /* синхронизация не должна ломать загрузку */ }
  return { ok: true, data: buildData_(user), setup: setupInfo_() };
}

/** Аккаунты, которых нет в списке «Участники» (например, зарегистрированные до появления авто-добавления). */
function missingParticipants_() {
  var users = readTable_('users').rows;
  if (!users.length) return [];
  var parts = readTable_('participants').rows;
  var has = {};
  parts.forEach(function (p) { var uid = String(p.userId || ''); if (uid) has[uid] = true; });
  var out = [];
  users.forEach(function (u) { if (!has[String(u.id)]) out.push(u); });
  return out;
}

/** Добавляет в список «Участники» все аккаунты, которых там ещё нет. Возвращает true, если что-то добавили. */
function syncParticipants_() {
  if (!missingParticipants_().length) return false;
  return withLock_(function () {
    var miss = missingParticipants_();
    if (!miss.length) return false;
    miss.forEach(function (u) {
      appendRow_('participants', {
        id: newId_('p'),
        name: String(u.name || u.login),
        createdAt: Number(u.createdAt) || Date.now(),
        userId: String(u.id)
      });
    });
    return true;
  });
}

function actionAddParticipant_(p) {
  var admin = authUser_(p, true);
  var name = clean_(p.name, 40);
  if (!name) apiError_('validation', 'Введите имя участника.');
  var rows = readTable_('participants').rows;
  if (rows.length >= MAX_PARTICIPANTS) apiError_('limit', 'Достигнут предел: ' + MAX_PARTICIPANTS + ' участников.');
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].name).toLowerCase() === name.toLowerCase()) {
      apiError_('duplicate', 'Такой участник уже есть в списке.');
    }
  }
  appendRow_('participants', { id: newId_('p'), name: name, createdAt: Date.now(), userId: '' });
  return { ok: true, data: buildData_(admin) };
}

function actionRemoveParticipant_(p) {
  var admin = authUser_(p, true);
  var id = String(p.id || '');
  var rows = readTable_('participants').rows;
  var row = null;
  rows.forEach(function (r) { if (String(r.id) === id) row = r; });
  if (!row) apiError_('not-found', 'Участник не найден — возможно, список уже обновили.');
  if (String(row.userId || '')) {
    apiError_('registered', 'Это зарегистрированный участник. Чтобы убрать его из списка, удалите его аккаунт в окне «Аккаунт и управление» → «Пользователи».');
  }
  deleteRows_('participants', [row._row]);
  return { ok: true, data: buildData_(admin) };
}

function actionSaveGame_(p) {
  var admin = authUser_(p, true);
  var g = (p && p.game) || {};
  var title = clean_(g.title, 60);
  if (!title) apiError_('validation', 'Введите название игры.');
  var genre = clean_(g.genre, 30);
  var status = STATUSES.indexOf(String(g.status)) !== -1 ? String(g.status) : STATUSES[0];
  var description = multiline_(g.description, 600);
  var now = Date.now();
  var rows = readTable_('games').rows;
  var savedId = '';
  if (g.id) {
    var row = null;
    rows.forEach(function (r) { if (String(r.id) === String(g.id)) row = r; });
    if (!row) apiError_('not-found', 'Игра не найдена — возможно, её уже удалили.');
    updateRow_('games', row._row, { title: title, genre: genre, status: status, description: description, updatedAt: now });
    savedId = String(row.id);
  } else {
    if (rows.length >= MAX_GAMES) apiError_('limit', 'Достигнут предел: ' + MAX_GAMES + ' игр.');
    savedId = newId_('g');
    appendRow_('games', { id: savedId, title: title, genre: genre, status: status, description: description, createdAt: now, updatedAt: now });
  }
  return { ok: true, data: buildData_(admin), gameId: savedId };
}

/** Текстовая информация к игре (блок после скриншотов). Менять может только админ. */
function actionSetGameInfo_(p) {
  var admin = authUser_(p, true);
  var id = String(p.id || '');
  var raw = String(p.info == null ? '' : p.info).replace(/\r\n/g, '\n').trim();
  if (raw.length > MAX_GAME_INFO) {
    apiError_('validation', 'Текстовая информация слишком длинная: максимум ' + MAX_GAME_INFO + ' символов.');
  }
  var rows = readTable_('games').rows;
  var row = null;
  rows.forEach(function (r) { if (String(r.id) === id) row = r; });
  if (!row) apiError_('not-found', 'Игра не найдена — возможно, её уже удалили.');
  updateRow_('games', row._row, { info: raw, updatedAt: Date.now() });
  return { ok: true, data: buildData_(admin) };
}

function actionDeleteGame_(p) {
  var admin = authUser_(p, true);
  var id = String(p.id || '');
  var rows = readTable_('games').rows;
  var row = null;
  rows.forEach(function (r) { if (String(r.id) === id) row = r; });
  if (!row) apiError_('not-found', 'Игра не найдена — возможно, её уже удалили.');
  var shotRows = readTable_('shots').rows;
  var delShots = [];
  shotRows.forEach(function (r) {
    if (String(r.gameId) === id) {
      delShots.push(r._row);
      trashFile_(r.fileId);
    }
  });
  deleteRows_('shots', delShots);
  deleteRows_('games', [row._row]);
  return { ok: true, data: buildData_(admin) };
}

// Добавлять скриншоты может любой вошедший участник сайта (не только админ).
function actionAddScreenshot_(p) {
  var user = authUser_(p);
  var gameId = String(p.gameId || '');
  var games = readTable_('games').rows;
  var game = null;
  games.forEach(function (g) { if (String(g.id) === gameId) game = g; });
  if (!game) apiError_('not-found', 'Игра не найдена — возможно, её уже удалили.');

  var shots = readTable_('shots').rows;
  var count = 0;
  shots.forEach(function (s) { if (String(s.gameId) === gameId) count++; });
  if (count >= MAX_SHOTS_PER_GAME) apiError_('limit', 'К игре уже добавлено ' + MAX_SHOTS_PER_GAME + ' скриншотов — это предел.');

  var m = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(p.dataUrl || ''));
  if (!m) apiError_('validation', 'Поддерживаются изображения WebP, JPEG и PNG.');
  var ext = m[1];
  var contentType = 'image/' + ext;
  var bytes;
  try { bytes = Utilities.base64Decode(m[2]); } catch (e) { apiError_('validation', 'Не удалось прочитать изображение.'); }
  if (!bytes || !bytes.length) apiError_('validation', 'Пустое изображение.');
  if (bytes.length > MAX_SHOT_BYTES) apiError_('limit', 'Скриншот слишком большой (максимум 4 МБ).');

  var folder = getShotsFolder_();
  var shotId = newId_('s');
  var file = folder.createFile(Utilities.newBlob(bytes, contentType, shotId + '.' + ext));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) { /* политика домена может запрещать публичные ссылки */ }

  appendRow_('shots', {
    id: shotId,
    gameId: gameId,
    fileId: file.getId(),
    width: Math.max(0, Math.floor(Number(p.width) || 0)),
    height: Math.max(0, Math.floor(Number(p.height) || 0)),
    createdAt: Date.now()
  });
  return { ok: true, data: buildData_(user) };
}

function actionDeleteScreenshot_(p) {
  var admin = authUser_(p, true);
  var shotId = String(p.shotId || '');
  var gameId = String(p.gameId || '');
  var rows = readTable_('shots').rows;
  var row = null;
  rows.forEach(function (r) { if (String(r.id) === shotId && (!gameId || String(r.gameId) === gameId)) row = r; });
  if (!row) apiError_('not-found', 'Скриншот не найден — возможно, его уже удалили.');
  deleteRows_('shots', [row._row]);
  trashFile_(row.fileId);
  return { ok: true, data: buildData_(admin) };
}

// ======================= Сборка данных для клиента =======================

/** Тема оформления сайта: 'normal' или 'newyear' (хранится в свойствах скрипта, общая для всех). */
function getTheme_() {
  return getProp_('THEME') === 'newyear' ? 'newyear' : 'normal';
}

function actionSetTheme_(p) {
  var admin = authUser_(p, true);
  var theme = String(p.theme || '');
  if (theme !== 'normal' && theme !== 'newyear') apiError_('validation', 'Неизвестная тема оформления.');
  PropertiesService.getScriptProperties().setProperty('THEME', theme);
  return { ok: true, data: buildData_(admin) };
}

// ======================= Steam (OpenID + Web API) =======================

function getSiteUrl_() {
  var u = String(getProp_('SITE_URL') || 'https://t477chrt48-del.github.io/SDVG/').trim();
  if (u && u.charAt(u.length - 1) !== '/') u += '/';
  return u;
}

function withQuery_(url, q) {
  return url + (url.indexOf('?') === -1 ? '?' : '&') + q;
}

function redirectHtml_(url) {
  var safe = String(url).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  var html = '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta http-equiv="refresh" content="0;url=' + safe + '"><title>СДВГ — Steam</title></head>' +
    '<body><p><a href="' + safe + '">Вернуться на сайт</a></p></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('СДВГ — Steam');
}

function parseSteamCache_(u) {
  if (!u || !String(u.steam || '')) return null;
  var steamId = String(u.steam);
  var raw = String(u.steamCache || '');
  var c = null;
  if (raw) { try { c = JSON.parse(raw); } catch (e) { c = null; } }
  if (!c || typeof c !== 'object') {
    return { steamId: steamId, personaName: '', avatar: '', profileUrl: '', personaState: 0, inGame: '', gamesCount: 0, totalHours: 0, hours2w: 0, topGames: [], recentGames: [], gamesHidden: false, updatedAt: 0 };
  }
  function cleanGames(arr, max) {
    return Array.isArray(arr) ? arr.slice(0, max).map(function (g) {
      return { name: String((g && g.name) || ''), hours: Number(g && g.hours) || 0 };
    }) : [];
  }
  return {
    steamId: steamId,
    personaName: String(c.personaName || ''),
    avatar: String(c.avatar || ''),
    profileUrl: String(c.profileUrl || ''),
    personaState: Number(c.personaState) || 0,
    inGame: String(c.inGame || ''),
    gamesCount: Number(c.gamesCount) || 0,
    totalHours: Number(c.totalHours) || 0,
    hours2w: Number(c.hours2w) || 0,
    topGames: cleanGames(c.topGames, 50),
    recentGames: cleanGames(c.recentGames, 5),
    gamesHidden: !!c.gamesHidden,
    updatedAt: Number(c.updatedAt) || 0
  };
}

function fetchSteamSummary_(steamId) {
  var key = getProp_('STEAM_API_KEY');
  if (!key) apiError_('steam-key-missing', 'Не указан ключ Steam Web API. Администратору нужно добавить STEAM_API_KEY в свойства скрипта Apps Script.');
  var base = 'https://api.steampowered.com';
  var k = encodeURIComponent(key), sid = encodeURIComponent(steamId);
  var sumRes = UrlFetchApp.fetch(base + '/ISteamUser/GetPlayerSummaries/v0002/?key=' + k + '&steamids=' + sid + '&format=json', { muteHttpExceptions: true });
  if (sumRes.getResponseCode() !== 200) apiError_('steam-error', 'Steam вернул ошибку ' + sumRes.getResponseCode() + '. Попробуйте позже.');
  var sj = null;
  try { sj = JSON.parse(sumRes.getContentText()); } catch (e) { sj = null; }
  var player = sj && sj.response && sj.response.players && sj.response.players[0];
  if (!player) apiError_('steam-error', 'Профиль Steam не найден.');
  var ownedRes = UrlFetchApp.fetch(base + '/IPlayerService/GetOwnedGames/v0001/?key=' + k + '&steamid=' + sid + '&include_appinfo=1&include_played_free_games=1&format=json', { muteHttpExceptions: true });
  var oj = null;
  if (ownedRes.getResponseCode() === 200) {
    try { oj = JSON.parse(ownedRes.getContentText()); } catch (e) { oj = null; }
  }
  var resp = (oj && oj.response) || {};
  var gamesHidden = !Array.isArray(resp.games);
  var games = Array.isArray(resp.games) ? resp.games : [];
  var totalMin = 0;
  games.forEach(function (g) { totalMin += Number(g.playtime_forever) || 0; });
  var topGames = games.slice().sort(function (a, b) {
    return (Number(b.playtime_forever) || 0) - (Number(a.playtime_forever) || 0);
  }).slice(0, 50).map(function (g) {
    return { name: clean_(g.name || ('App ' + g.appid), 80), hours: Math.round((Number(g.playtime_forever) || 0) / 60) };
  });
  var recent = [];
  var minutes2w = 0;
  try {
    var rRes = UrlFetchApp.fetch(base + '/IPlayerService/GetRecentlyPlayedGames/v0001/?key=' + k + '&steamid=' + sid + '&count=20&format=json', { muteHttpExceptions: true });
    if (rRes.getResponseCode() === 200) {
      var rj = JSON.parse(rRes.getContentText());
      var rg = rj && rj.response && rj.response.games;
      if (Array.isArray(rg)) {
        rg.forEach(function (g) { minutes2w += Number(g.playtime_2weeks) || 0; });
        recent = rg.slice(0, 10).map(function (g) {
          return { name: clean_(g.name || ('App ' + g.appid), 80), hours: Math.round((Number(g.playtime_2weeks) || 0) / 60) };
        });
      }
    }
  } catch (e) { /* необязательные данные */ }
  return {
    steamId: String(steamId),
    personaName: clean_(player.personaname || '', 60),
    avatar: String(player.avatarfull || player.avatarmedium || ''),
    profileUrl: String(player.profileurl || ''),
    personaState: Number(player.personastate) || 0,
    inGame: clean_(player.gameextrainfo || '', 60),
    gamesCount: games.length || (Number(resp.game_count) || 0),
    totalHours: Math.round(totalMin / 60),
    hours2w: Math.round(minutes2w / 60),
    topGames: topGames,
    recentGames: recent,
    gamesHidden: gamesHidden,
    updatedAt: Date.now()
  };
}

function refreshSteamCache_(userRow, steamId) {
  var summary = fetchSteamSummary_(steamId);
  updateRow_('users', userRow._row, { steam: steamId, steamCache: JSON.stringify(summary) });
  return summary;
}

function actionSteamLoginUrl_(p) {
  var user = authUser_(p);
  var webUrl = '';
  try { webUrl = ScriptApp.getService().getUrl() || ''; } catch (e) { webUrl = ''; }
  if (!webUrl) webUrl = String(getProp_('WEB_APP_URL') || '');
  if (!webUrl) apiError_('server', 'Не удалось определить адрес веб-приложения.');
  var originMatch = webUrl.match(/^https?:\/\/[^\/]+/);
  var realm = originMatch ? originMatch[0] : 'https://script.google.com';
  var state = Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('STEAM_STATE_' + state, JSON.stringify({ userId: String(user.id), createdAt: Date.now() }));
  var returnTo = withQuery_(webUrl, 'action=steamCallback&state=' + encodeURIComponent(state));
  var url = 'https://steamcommunity.com/openid/login?' +
    'openid.ns=' + encodeURIComponent('http://specs.openid.net/auth/2.0') +
    '&openid.mode=' + encodeURIComponent('checkid_setup') +
    '&openid.return_to=' + encodeURIComponent(returnTo) +
    '&openid.realm=' + encodeURIComponent(realm) +
    '&openid.identity=' + encodeURIComponent('http://specs.openid.net/auth/2.0/identifier_select') +
    '&openid.claimed_id=' + encodeURIComponent('http://specs.openid.net/auth/2.0/identifier_select');
  return { ok: true, url: url };
}

function handleSteamCallback_(params) {
  var site = getSiteUrl_();
  try {
    var mode = String(params['openid.mode'] || '');
    if (mode !== 'id_res') throw new Error('Вход через Steam отменён.');
    var state = String(params.state || '');
    if (!state) throw new Error('Не пришёл параметр state.');
    var props = PropertiesService.getScriptProperties();
    var stateKey = 'STEAM_STATE_' + state;
    var raw = props.getProperty(stateKey) || '';
    props.deleteProperty(stateKey);
    if (!raw) throw new Error('Ссылка входа устарела — попробуйте подключить Steam заново.');
    var rec = null;
    try { rec = JSON.parse(raw); } catch (e) { rec = null; }
    if (!rec || Date.now() - (Number(rec.createdAt) || 0) > 10 * 60 * 1000) throw new Error('Ссылка входа устарела — попробуйте ещё раз.');
    var verify = {};
    for (var k in params) { if (params.hasOwnProperty(k) && k.indexOf('openid.') === 0) verify[k] = params[k]; }
    verify['openid.mode'] = 'check_authentication';
    var vRes = UrlFetchApp.fetch('https://steamcommunity.com/openid/login', { method: 'post', payload: verify, muteHttpExceptions: true });
    var vText = vRes.getContentText() || '';
    if (vRes.getResponseCode() !== 200 || !/is_valid\s*:\s*true/i.test(vText)) throw new Error('Steam не подтвердил вход.');
    var claimed = String(params['openid.claimed_id'] || '');
    var m = claimed.match(/\/openid\/id\/(\d{17})$/);
    if (!m) throw new Error('Не удалось получить SteamID.');
    var steamId = m[1];
    var users = readTable_('users').rows;
    var user = null;
    for (var i = 0; i < users.length; i++) {
      if (String(users[i].id) === String(rec.userId)) { user = users[i]; break; }
    }
    if (!user) throw new Error('Аккаунт сайта не найден.');
    updateRow_('users', user._row, { steam: steamId });
    try { refreshSteamCache_(user, steamId); } catch (e2) { /* ключ/приватность — обновится кнопкой */ }
    return redirectHtml_(withQuery_(site, 'steam=connected'));
  } catch (err) {
    return redirectHtml_(withQuery_(site, 'steam=error&msg=' + encodeURIComponent(err && err.message ? err.message : 'Не удалось подключить Steam.')));
  }
}

function actionRefreshSteam_(p) {
  var actor = authUser_(p);
  var target = actor;
  var reqId = String(p.userId || '');
  if (reqId && reqId !== String(actor.id)) {
    if (!isAdminUser_(actor, getRoles_())) apiError_('forbidden', 'Обновлять Steam других участников может только администратор.');
    var rows = readTable_('users').rows;
    var found = null;
    rows.forEach(function (r) { if (String(r.id) === reqId) found = r; });
    if (!found) apiError_('not-found', 'Аккаунт участника не найден.');
    target = found;
  }
  var steamId = String(target.steam || '');
  if (!/^\d{17}$/.test(steamId)) apiError_('steam-not-linked', 'Steam не подключён.');
  refreshSteamCache_(target, steamId);
  var freshActor = freshUser_(actor.id) || actor;
  return { ok: true, user: publicUser_(freshActor), data: buildData_(freshActor) };
}

function actionDisconnectSteam_(p) {
  var user = authUser_(p);
  updateRow_('users', user._row, { steam: '', steamCache: '' });
  var fresh = freshUser_(user.id) || user;
  return { ok: true, user: publicUser_(fresh), data: buildData_(fresh) };
}

/** Автообновление Steam у всех связанных аккаунтов (запускается триггером каждые 10 минут). */
function refreshAllSteam() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { ok: false, skipped: 'busy' };
  var updated = 0, skipped = 0, errors = 0;
  try {
    var key = getProp_('STEAM_API_KEY');
    if (!key) return { ok: false, error: 'no-key' };
    var rows = readTable_('users').rows;
    var now = Date.now();
    rows.forEach(function (u) {
      var steamId = String(u.steam || '');
      if (!/^\d{17}$/.test(steamId)) return;
      var old = null;
      try { old = JSON.parse(String(u.steamCache || '') || 'null'); } catch (e) { old = null; }
      if (old && Number(old.updatedAt) && now - Number(old.updatedAt) < 9 * 60 * 1000) { skipped++; return; }
      try {
        refreshSteamCache_(u, steamId);
        updated++;
      } catch (e) {
        errors++;
        try { console.error('Steam refresh failed for ' + steamId + ': ' + (e && e.message ? e.message : e)); } catch (e2) {}
      }
      Utilities.sleep(150);
    });
    return { ok: true, updated: updated, skipped: skipped, errors: errors };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/** Запустите один раз в редакторе, чтобы создать триггер автообновления Steam каждые 10 минут. */
function setupSteamTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshAllSteam') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshAllSteam').timeBased().everyMinutes(10).create();
  Logger.log('Триггер refreshAllSteam создан: каждые 10 минут.');
}

function buildData_(user) {
  var roles = getRoles_();
  // Счётчик считается сам: сколько людей в списке «Участники» — столько и на сервере.
  // Зарегистрированным участникам (userId) подтягиваем аватар и роли из их аккаунта.
  var usersById = {};
  readTable_('users').rows.forEach(function (u) { usersById[String(u.id)] = u; });
  var participants = readTable_('participants').rows.map(function (r) {
    var userId = String(r.userId || '');
    var u = userId ? usersById[userId] : null;
    var avatar = null;
    var pRoles = [];
    if (u) {
      var av = String(u.avatar || '');
      if (av) avatar = avatarInfo_(av);
      pRoles = userRoles_(u, roles);
    }
    return { id: String(r.id), name: String(r.name), userId: userId, createdAt: Number(r.createdAt) || 0, avatar: avatar, roles: pRoles, steam: (u ? parseSteamCache_(u) : null) };
  }).sort(function (a, b) { return a.createdAt - b.createdAt; }).map(function (x) {
    return { id: x.id, name: x.name, userId: x.userId, avatar: x.avatar, roles: x.roles, steam: x.steam };
  });
  var count = participants.length;

  var games = readTable_('games').rows.map(function (r) {
    var status = STATUSES.indexOf(String(r.status)) !== -1 ? String(r.status) : STATUSES[0];
    return {
      id: String(r.id),
      title: String(r.title),
      genre: String(r.genre || ''),
      status: status,
      description: String(r.description || ''),
      info: String(r.info || ''),
      createdAt: Number(r.createdAt) || 0,
      screenshots: []
    };
  });
  var byId = {};
  games.forEach(function (g) { byId[g.id] = g; });
  readTable_('shots').rows.forEach(function (r) {
    var g = byId[String(r.gameId)];
    if (!g) return;
    var fileId = String(r.fileId || '');
    if (!fileId) return;
    g.screenshots.push({
      id: String(r.id),
      fileId: fileId,
      w: Number(r.width) || 0,
      h: Number(r.height) || 0,
      createdAt: Number(r.createdAt) || 0,
      url: 'https://lh3.googleusercontent.com/d/' + fileId + '=w1600',
      altUrl: 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fileId) + '&sz=1600'
    });
  });
  games.forEach(function (g) {
    g.screenshots.sort(function (a, b) { return a.createdAt - b.createdAt; });
  });
  games.sort(function (a, b) { return b.createdAt - a.createdAt; });

  var data = { count: count, participants: participants, games: games, roles: roles, theme: getTheme_() };
  if (user && isAdminUser_(user, roles)) data.users = listUsers_(roles);
  return data;
}

function listUsers_(roles) {
  roles = roles || getRoles_();
  return readTable_('users').rows.map(function (u) {
    var ids = userRoles_(u, roles);
    var avatarFileId = String(u.avatar || '');
    return {
      id: String(u.id),
      login: String(u.login),
      name: String(u.name || u.login),
      roles: ids,
      isAdmin: ids.some(function (id) { return !!roleById_(roles, id).admin; }),
      avatar: avatarFileId ? avatarInfo_(avatarFileId) : null,
      createdAt: Number(u.createdAt) || 0,
      lastLogin: Number(u.lastLogin) || 0
    };
  }).sort(function (a, b) { return a.createdAt - b.createdAt; });
}

function publicUser_(u, roles) {
  roles = roles || getRoles_();
  var ids = userRoles_(u, roles);
  var avatarFileId = String(u.avatar || '');
  return {
    id: String(u.id),
    login: String(u.login),
    name: String(u.name || u.login),
    roles: ids,
    isAdmin: ids.some(function (id) { return !!roleById_(roles, id).admin; }),
    avatar: avatarFileId ? avatarInfo_(avatarFileId) : null,
    steamId: String(u.steam || ''),
    steam: parseSteamCache_(u)
  };
}

function avatarInfo_(fileId) {
  return {
    fileId: fileId,
    url: 'https://lh3.googleusercontent.com/d/' + fileId + '=w256',
    altUrl: 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fileId) + '&sz=256'
  };
}

function freshUser_(id) {
  var rows = readTable_('users').rows;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].id) === String(id)) return rows[i];
  }
  return null;
}

// ---------- Роли ----------

function defaultRoles_() {
  return [
    { id: 'admin', name: 'Админ', color: 'green', admin: true },
    { id: 'user', name: 'Участник', color: 'gray', admin: false }
  ];
}

function getRoles_() {
  var rows = readTable_('settings').rows;
  var raw = '';
  rows.forEach(function (r) { if (r.key === 'roles') raw = String(r.value || ''); });
  var stored = null;
  if (raw) {
    try { stored = JSON.parse(raw); } catch (e) { stored = null; }
  }
  var result = [];
  defaultRoles_().forEach(function (d) { result.push(d); }); // встроенные роли всегда первые и неизменные
  if (Array.isArray(stored)) {
    var seen = { admin: 1, user: 1 };
    stored.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var id = String(r.id || '');
      if (!id || seen[id]) return;
      seen[id] = 1;
      result.push({
        id: id,
        name: clean_(r.name, 24) || 'Роль',
        color: ROLE_COLORS.indexOf(r.color) !== -1 ? r.color : 'violet',
        admin: !!r.admin
      });
    });
  }
  return result;
}

function roleById_(roles, id) {
  for (var i = 0; i < roles.length; i++) if (roles[i].id === id) return roles[i];
  for (var j = 0; j < roles.length; j++) if (roles[j].id === 'user') return roles[j];
  return { id: 'user', name: 'Участник', color: 'gray', admin: false };
}

/** Список id ролей пользователя как он записан в таблице (без проверки на существование ролей). */
function rawRoles_(u) {
  var out = [];
  var raw = String(u && u.roles != null ? u.roles : '');
  if (raw) {
    try {
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach(function (id) { id = String(id); if (id && out.indexOf(id) === -1) out.push(id); });
      }
    } catch (e) { /* старое одиночное значение — не JSON */ }
  }
  if (!out.length && u && u.role) out.push(String(u.role));
  return out;
}

/** Роли пользователя, приведённые к существующим ролям; хотя бы одна роль всегда есть. */
function userRoles_(u, roles) {
  roles = roles || getRoles_();
  var ids = rawRoles_(u).filter(function (id) {
    return roles.some(function (r) { return r.id === id; });
  });
  if (!ids.length) ids = ['user'];
  return ids;
}

function isAdminUser_(u, roles) {
  roles = roles || getRoles_();
  return userRoles_(u, roles).some(function (id) { return !!roleById_(roles, id).admin; });
}

function countAdmins_(users, roles) {
  var n = 0;
  users.forEach(function (u) { if (isAdminUser_(u, roles)) n++; });
  return n;
}

function setSetting_(key, value) {
  var rows = readTable_('settings').rows;
  var row = null;
  rows.forEach(function (r) { if (r.key === key) row = r; });
  if (row) updateRow_('settings', row._row, { value: value });
  else appendRow_('settings', { key: key, value: value });
}

function setupInfo_() {
  var users = readTable_('users').rows;
  return { initialized: users.length > 0, needsCode: users.length === 0 && !!getProp_('SETUP_CODE') };
}

// ======================= Авторизация и сессии =======================

function normLogin_(v) {
  return String(v == null ? '' : v).trim().toLowerCase();
}

function makeSalt_() {
  return (Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '')).slice(0, 48);
}

function hashPassword_(password, salt, rounds) {
  var data = salt + ':' + password;
  var hex = '';
  for (var i = 0; i < rounds; i++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, data, Utilities.Charset.UTF_8);
    hex = bytesToHex_(bytes);
    data = hex + ':' + salt;
  }
  return hex;
}

function verifyPassword_(password, salt, stored) {
  var parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  var rounds = parseInt(parts[1], 10);
  if (!(rounds > 0 && rounds <= 100000)) return false;
  var hex = hashPassword_(String(password || ''), salt, rounds);
  return timingSafeEqual_(hex, parts[2]);
}

function timingSafeEqual_(a, b) {
  a = String(a);
  b = String(b);
  var diff = a.length ^ b.length;
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function bytesToHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (v < 16 ? '0' : '') + v.toString(16);
  }
  return out;
}

function newId_(prefix) {
  return prefix + Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
}

function createSession_(userId) {
  purgeSessions_();
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var now = Date.now();
  appendRow_('sessions', { token: token, userId: userId, expiresAt: now + TOKEN_TTL_DAYS * 86400000, createdAt: now });
  return token;
}

function purgeSessions_() {
  var now = Date.now();
  var rows = readTable_('sessions').rows;
  var expired = [];
  rows.forEach(function (r) { if (!(Number(r.expiresAt) > now)) expired.push(r._row); });
  if (expired.length) deleteRows_('sessions', expired);
}

function getSessionUser_(token) {
  token = String(token || '');
  if (!token) return null;
  var sessions = readTable_('sessions').rows;
  var sess = null;
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].token === token) { sess = sessions[i]; break; }
  }
  if (!sess) return null;
  if (!(Number(sess.expiresAt) > Date.now())) {
    deleteRows_('sessions', [sess._row]);
    return null;
  }
  var users = readTable_('users').rows;
  for (var j = 0; j < users.length; j++) {
    if (String(users[j].id) === String(sess.userId)) return { user: users[j], session: sess };
  }
  return null;
}

function authUser_(p, needAdmin) {
  var found = getSessionUser_(p && p.token);
  if (!found) apiError_('auth', 'Нужно войти в аккаунт. Если вы уже входили — сессия истекла, войдите снова.');
  if (needAdmin && !isAdminUser_(found.user)) {
    apiError_('forbidden', 'Это действие доступно только админу.');
  }
  return found.user;
}

// ======================= Ошибки и утилиты =======================

function apiError_(code, message) {
  var e = new Error(message);
  e.apiCode = code;
  throw e;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function multiline_(v, max) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);
}

function getProp_(key) {
  try { return PropertiesService.getScriptProperties().getProperty(key) || ''; } catch (e) { return ''; }
}

// ======================= Таблица (база данных) =======================

function getSS_() {
  if (_ss) return _ss;
  var props = PropertiesService.getScriptProperties();
  var id = SPREADSHEET_ID || props.getProperty('SPREADSHEET_ID') || '';
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  if (!ss) {
    try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e2) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create('СДВГ — база сайта');
    props.setProperty('SPREADSHEET_ID', ss.getId());
    try { console.log('Создана таблица: ' + ss.getUrl()); } catch (e3) {}
  }
  _ss = ss;
  return _ss;
}

function getSheet_(key) {
  if (_sheets[key]) return _sheets[key];
  var def = SHEETS[key];
  var ss = getSS_();
  var sh = ss.getSheetByName(def.title);
  if (!sh) {
    sh = ss.insertSheet(def.title);
    sh.appendRow(def.cols);
  } else if (sh.getLastRow() === 0) {
    sh.appendRow(def.cols);
  } else {
    ensureColumns_(sh, def.cols);
  }
  _sheets[key] = sh;
  return sh;
}

/** Добавляет в существующий лист новые столбцы (например, «avatar»), если их ещё нет. */
function ensureColumns_(sh, cols) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h); });
  var missing = cols.filter(function (c) { return headers.indexOf(c) === -1; });
  if (!missing.length) return;
  sh.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
}

function readTable_(key) {
  var sh = getSheet_(key);
  var values = sh.getDataRange().getValues();
  var headers = values.length ? values[0].map(function (h) { return String(h); }) : SHEETS[key].cols.slice();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var empty = true;
    for (var k = 0; k < r.length; k++) { if (r[k] !== '' && r[k] !== null) { empty = false; break; } }
    if (empty) continue;
    var o = { _row: i + 1 };
    for (var j = 0; j < headers.length; j++) o[headers[j]] = r[j];
    rows.push(o);
  }
  return { sheet: sh, headers: headers, rows: rows };
}

function appendRow_(key, obj) {
  var t = readTable_(key);
  var row = t.headers.map(function (h) { return obj.hasOwnProperty(h) ? obj[h] : ''; });
  t.sheet.appendRow(row);
}

function updateRow_(key, rowIndex, patch) {
  var sh = getSheet_(key);
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h); });
  var range = sh.getRange(rowIndex, 1, 1, lastCol);
  var cur = range.getValues()[0];
  for (var j = 0; j < headers.length; j++) {
    if (patch.hasOwnProperty(headers[j])) cur[j] = patch[headers[j]];
  }
  range.setValues([cur]);
}

function deleteRows_(key, rowNumbers) {
  if (!rowNumbers || !rowNumbers.length) return;
  var sh = getSheet_(key);
  var sorted = rowNumbers.filter(function (r) { return r >= 2; }).sort(function (a, b) { return b - a; });
  var last = -1;
  sorted.forEach(function (r) {
    if (r === last) return;
    last = r;
    sh.deleteRow(r);
  });
}

// ======================= Google Диск (скриншоты) =======================

function getShotsFolder_() {
  return getOrCreateFolder_('SHOT_FOLDER_ID', DRIVE_FOLDER_NAME);
}

function getAvatarsFolder_() {
  return getOrCreateFolder_('AVATAR_FOLDER_ID', AVATAR_FOLDER_NAME);
}

function getOrCreateFolder_(propKey, folderName) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(propKey) || '';
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* папку могли удалить — создадим заново */ }
  }
  var it = DriveApp.getFoldersByName(folderName);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(folderName);
  props.setProperty(propKey, folder.getId());
  return folder;
}

function trashFile_(fileId) {
  if (!fileId) return;
  try { DriveApp.getFileById(String(fileId)).setTrashed(true); } catch (e) { /* файла уже нет — не страшно */ }
}
