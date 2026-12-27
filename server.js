const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Database = require('better-sqlite3');
const crypto = require('node:crypto');
const path = require('node:path');
const webpush = require('web-push');
const journal = require('./journal-integration');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const SESSION_DAYS = 14;
const COOKIE_NAME = 'student_diary_session';
const db = new Database(process.env.DB_FILE || path.join(__dirname, 'student-diary.sqlite'));

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 password_salt TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 endpoint TEXT NOT NULL UNIQUE,
 subscription_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sent_reminders (
 reminder_key TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS app_meta (
 key TEXT PRIMARY KEY,
 value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS diaries (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 data_json TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS journal_integrations (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 username TEXT NOT NULL,
 token_cipher TEXT NOT NULL,
 token_iv TEXT NOT NULL,
 token_tag TEXT NOT NULL,
 last_sync_at TEXT,
 last_status TEXT,
 last_error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS journal_snapshots (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 data_json TEXT NOT NULL,
 summary_json TEXT NOT NULL,
 fetched_at TEXT NOT NULL
);
`);
// Migrate databases created by releases before optimistic sync revisions.
if (!db.pragma('table_info(diaries)').some(column => column.name === 'revision')) {
 db.exec('ALTER TABLE diaries ADD COLUMN revision INTEGER NOT NULL DEFAULT 0');
}

// Stable VAPID credentials are generated once and persisted in SQLite.
let vapid = db.prepare("SELECT value FROM app_meta WHERE key='vapid'").get();
if (!vapid) {
 const keys = webpush.generateVAPIDKeys();
 db.prepare("INSERT INTO app_meta(key,value) VALUES('vapid',?)").run(JSON.stringify(keys));
 vapid = { value: JSON.stringify(keys) };
}
const vapidKeys = JSON.parse(vapid.value);
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', vapidKeys.publicKey, vapidKeys.privateKey);

app.disable('x-powered-by');
if (NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }));

const scrypt = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const safeUser = row => ({ id: row.id, email: row.email, createdAt: row.created_at });

function setSessionCookie(res, token) {
 res.cookie(COOKIE_NAME, token, {
  httpOnly: true, secure: NODE_ENV === 'production', sameSite: 'strict',
  path: '/', maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000
 });
}
function clearSessionCookie(res) {
 res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: NODE_ENV === 'production', sameSite: 'strict', path: '/' });
}
function createSession(userId, res) {
 const token = crypto.randomBytes(32).toString('base64url');
 const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
 db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hashToken(token), userId, expires);
 setSessionCookie(res, token);
}
function auth(req, res, next) {
 const token = req.cookies?.[COOKIE_NAME];
 if (!token) return res.status(401).json({ error: 'Требуется войти в аккаунт.' });
 const row = db.prepare(`SELECT users.id, users.email, users.created_at
   FROM sessions JOIN users ON users.id=sessions.user_id
   WHERE sessions.token_hash=? AND sessions.expires_at>?`).get(hashToken(token), Date.now());
 if (!row) { clearSessionCookie(res); return res.status(401).json({ error: 'Сессия истекла. Войдите снова.' }); }
 req.user = row;
 next();
}

// Cookie parser is intentionally small and dependency-free.
app.use((req, _res, next) => {
 req.cookies = {};
 const raw = req.headers.cookie || '';
 for (const part of raw.split(';')) {
  const idx = part.indexOf('=');
  if (idx > 0) {
   try { req.cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim()); }
   catch { /* Ignore malformed cookie values instead of failing the request. */ }
  }
 }
 next();
});

// Reject state-changing API requests coming from a different origin.
// This must run before the routes it protects.
app.use('/api', (req, res, next) => {
 if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin) {
  try {
   const origin = new URL(req.headers.origin);
   if (origin.host !== req.headers.host) return res.status(403).json({ error: 'Запрос отклонён проверкой источника.' });
  } catch { return res.status(403).json({ error: 'Некорректный источник запроса.' }); }
 }
 next();
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, message: { error: 'Слишком много попыток. Попробуйте позже.' } });
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/register', authLimiter, (req, res) => {
 const email = String(req.body?.email || '').trim().toLowerCase();
 const password = String(req.body?.password || '');
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
  return res.status(400).json({ error: 'Введите корректный адрес электронной почты.' });
 if (password.length < 10 || password.length > 128)
  return res.status(400).json({ error: 'Пароль должен содержать от 10 до 128 символов.' });
 if (db.prepare('SELECT id FROM users WHERE email=?').get(email))
  return res.status(409).json({ error: 'Аккаунт с такой почтой уже существует.' });
 const salt = crypto.randomBytes(16).toString('hex');
 const result = db.prepare('INSERT INTO users(email,password_hash,password_salt) VALUES(?,?,?)')
  .run(email, scrypt(password, salt), salt);
 createSession(Number(result.lastInsertRowid), res);
 const user = db.prepare('SELECT id,email,created_at FROM users WHERE id=?').get(result.lastInsertRowid);
 res.status(201).json({ user: safeUser(user) });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
 const email = String(req.body?.email || '').trim().toLowerCase();
 const password = String(req.body?.password || '');
 const row = db.prepare('SELECT * FROM users WHERE email=?').get(email);
 if (!row) return res.status(401).json({ error: 'Почта или пароль указаны неверно.' });
 const actual = Buffer.from(scrypt(password, row.password_salt), 'hex');
 const expected = Buffer.from(row.password_hash, 'hex');
 if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected))
  return res.status(401).json({ error: 'Почта или пароль указаны неверно.' });
 createSession(row.id, res);
 res.json({ user: safeUser(row) });
});

app.get('/api/auth/me', auth, (req, res) => res.json({ user: safeUser(req.user) }));
app.post('/api/auth/logout', (req, res) => {
 const token = req.cookies?.[COOKIE_NAME];
 if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
 clearSessionCookie(res);
 res.json({ ok: true });
});

app.get('/api/sync', auth, (req, res) => {
 const row = db.prepare('SELECT data_json,updated_at,revision FROM diaries WHERE user_id=?').get(req.user.id);
 if (!row) return res.json({ userId: req.user.id, data: null, updatedAt: null, revision: 0 });
 try { res.json({ userId: req.user.id, data: JSON.parse(row.data_json), updatedAt: row.updated_at, revision: row.revision }); }
 catch { res.status(500).json({ error: 'Не удалось прочитать данные аккаунта.' }); }
});

app.put('/api/sync', auth, (req, res) => {
 if (req.body?.userId !== undefined && Number(req.body.userId) !== req.user.id)
  return res.status(403).json({ error: 'Сессия принадлежит другому аккаунту. Обновите страницу.', code: 'ACCOUNT_MISMATCH' });
 const data = req.body?.data;
 if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.events))
  return res.status(400).json({ error: 'Формат данных ежедневника не распознан.' });
 const hasBaseRevision = req.body?.baseRevision !== undefined;
 const baseRevision = req.body?.baseRevision;
 if (hasBaseRevision && (!Number.isInteger(baseRevision) || baseRevision < 0))
  return res.status(400).json({ error: 'Некорректная версия данных для синхронизации.' });
 const json = JSON.stringify(data);
 if (Buffer.byteLength(json, 'utf8') > 900 * 1024)
  return res.status(413).json({ error: 'Резервная копия слишком большая.' });
 const now = new Date().toISOString();
 const save = db.transaction(() => {
  const current = db.prepare('SELECT data_json,updated_at,revision FROM diaries WHERE user_id=?').get(req.user.id);
  const currentRevision = current?.revision ?? 0;
  // A client that knows which revision it edited gets a conflict instead of overwriting newer data.
  // Requests without baseRevision keep backwards compatibility with older cached clients.
  if (hasBaseRevision && baseRevision !== currentRevision) return { conflict: true, current };
  const nextRevision = currentRevision + 1;
  if (current) db.prepare('UPDATE diaries SET data_json=?,updated_at=?,revision=? WHERE user_id=?').run(json, now, nextRevision, req.user.id);
  else db.prepare('INSERT INTO diaries(user_id,data_json,updated_at,revision) VALUES(?,?,?,?)').run(req.user.id, json, now, nextRevision);
  return { conflict: false, currentRevision: nextRevision };
 });
 const result = save();
 if (result.conflict) {
  let currentData = null;
  if (result.current) { try { currentData = JSON.parse(result.current.data_json); } catch {} }
  return res.status(409).json({
   error: 'Данные уже изменились на другом устройстве. Синхронизация повторится автоматически.',
   code: 'SYNC_CONFLICT', data: currentData, updatedAt: result.current?.updated_at || null, revision: result.current?.revision ?? 0
  });
 }
 res.json({ ok: true, updatedAt: now, revision: result.currentRevision });
});


app.get('/api/push/public-key', (_req, res) => res.json({ publicKey: vapidKeys.publicKey }));
app.post('/api/push/subscribe', auth, (req, res) => {
 const sub = req.body?.subscription;
 if (!sub || typeof sub.endpoint !== 'string' || !sub.keys?.p256dh || !sub.keys?.auth)
  return res.status(400).json({ error: 'Некорректная push-подписка.' });
 db.prepare(`INSERT INTO push_subscriptions(user_id,endpoint,subscription_json) VALUES(?,?,?)
  ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,subscription_json=excluded.subscription_json`)
  .run(req.user.id, sub.endpoint, JSON.stringify(sub));
 res.json({ ok: true });
});
app.delete('/api/push/subscribe', auth, (req, res) => {
 const endpoint = String(req.body?.endpoint || '');
 db.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').run(req.user.id, endpoint);
 res.json({ ok: true });
});
app.post('/api/push/test', auth, async (req, res) => {
 const subs = db.prepare('SELECT id,subscription_json FROM push_subscriptions WHERE user_id=?').all(req.user.id);
 if (!subs.length) return res.status(404).json({ error: 'Сначала подключите push-уведомления на этом устройстве.' });
 const payload = JSON.stringify({ title: 'Student Diary Pro', body: 'Тестовое push-уведомление работает!', url: '/' });
 const results = await Promise.allSettled(subs.map(async row => {
  const sub = JSON.parse(row.subscription_json);
  try { await webpush.sendNotification(sub, payload); }
  catch (err) {
   if (err.statusCode === 404 || err.statusCode === 410) db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(row.id);
   throw err;
  }
 }));
 const sent = results.filter(x => x.status === 'fulfilled').length;
 if (!sent) return res.status(502).json({ error: 'Push-сервис не принял уведомление. Проверьте конфигурацию сервера.' });
 res.json({ ok: true, sent });
});

// Account profile and preferences are part of the authenticated diary payload.
app.get('/api/account/profile', auth, (req, res) => {
 const row = db.prepare('SELECT data_json,updated_at FROM diaries WHERE user_id=?').get(req.user.id);
 let data = {};
 try { data = row ? JSON.parse(row.data_json) : {}; } catch {}
 res.json({ profile: data.profile || {}, settings: data.preferences || {}, updatedAt: row?.updated_at || null });
});

// Optional read-only integration with the unofficial TOP Academy journal API.
// Journal passwords are exchanged for tokens in memory and never stored in SQLite.
const journalConnectLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, message: { error: 'Слишком много попыток подключения журнала. Попробуйте позже.' } });
const journalSyncLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, message: { error: 'Слишком частая синхронизация журнала. Попробуйте позже.' } });

function sendJournalError(req, res, error) {
 if (!(error instanceof journal.JournalIntegrationError)) {
  console.error('Journal integration failure:', error?.stack || error);
  try {
   db.prepare('UPDATE journal_integrations SET last_status=?,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?')
    .run('error', 'Внутренняя ошибка интеграции с журналом. Попробуйте синхронизацию ещё раз.', req.user.id);
  } catch {}
  return res.status(500).json({ error: 'Внутренняя ошибка интеграции с журналом.', code: 'JOURNAL_INTERNAL_ERROR' });
 }
 try {
  db.prepare('UPDATE journal_integrations SET last_status=?,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?')
   .run(error.reauth ? 'reauth' : 'error', error.message.slice(0, 300), req.user.id);
 } catch {}
 res.status(error.status || 502).json({ error: error.message, code: error.code || 'JOURNAL_ERROR' });
}

app.get('/api/journal/status', auth, (req, res) => {
 const row = db.prepare(`SELECT j.username,j.last_sync_at,j.last_status,j.last_error,j.updated_at,s.summary_json,s.fetched_at
  FROM journal_integrations j LEFT JOIN journal_snapshots s ON s.user_id=j.user_id WHERE j.user_id=?`).get(req.user.id);
 let summary = null;
 try { summary = row?.summary_json ? JSON.parse(row.summary_json) : null; } catch {}
 res.json({
  configured: journal.integrationConfigured(), connected: Boolean(row), username: row?.username || null,
  lastSyncAt: row?.fetched_at || row?.last_sync_at || null, lastStatus: row?.last_status || null, lastError: row?.last_error || null,
  summary, linkedAt: row?.updated_at || null
 });
});

app.post('/api/journal/connect', auth, journalConnectLimiter, async (req, res) => {
 if (!journal.integrationConfigured()) return res.status(503).json({ error: 'Интеграция с журналом ещё не настроена на сервере.', code: 'JOURNAL_NOT_CONFIGURED' });
 const username = String(req.body?.username || '').trim(), password = String(req.body?.password || '');
 if (!username || username.length > 254 || !password || password.length > 512)
  return res.status(400).json({ error: 'Укажите логин и пароль журнала TOP Academy.', code: 'JOURNAL_BAD_INPUT' });
 try {
  const tokens = await journal.loginJournal(username, password);
  const encrypted = journal.encryptTokens(tokens);
  db.transaction(() => {
   db.prepare(`INSERT INTO journal_integrations(user_id,username,token_cipher,token_iv,token_tag,last_sync_at,last_status,last_error,updated_at)
    VALUES(?,?,?,?,?,NULL,'connected',NULL,CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET username=excluded.username,token_cipher=excluded.token_cipher,token_iv=excluded.token_iv,token_tag=excluded.token_tag,last_sync_at=NULL,last_status='connected',last_error=NULL,updated_at=CURRENT_TIMESTAMP`)
    .run(req.user.id, username, encrypted.ciphertext, encrypted.iv, encrypted.tag);
   db.prepare('DELETE FROM journal_snapshots WHERE user_id=?').run(req.user.id);
  })();
  res.json({ ok: true, connected: true, username });
 } catch (error) { sendJournalError(req, res, error); }
});

app.post('/api/journal/sync', auth, journalSyncLimiter, async (req, res) => {
 if (!journal.integrationConfigured()) return res.status(503).json({ error: 'Интеграция с журналом ещё не настроена на сервере.', code: 'JOURNAL_NOT_CONFIGURED' });
 const row = db.prepare('SELECT * FROM journal_integrations WHERE user_id=?').get(req.user.id);
 if (!row) return res.status(409).json({ error: 'Сначала подключите журнал TOP Academy.', code: 'JOURNAL_NOT_CONNECTED' });
 try {
  const tokens = journal.decryptTokens(row);
  const result = await journal.fetchJournalSnapshot(tokens);
  const mapped = journal.buildImportedJournalData(result.snapshot);
  const encrypted = journal.encryptTokens(result.tokens);
  const fetchedAt = result.snapshot.fetchedAt || new Date().toISOString();
  const summary = { schemaVersion: mapped.schemaVersion || 2, counts: mapped.counts, warnings: mapped.warnings, fetchedAt };
  db.transaction(() => {
   db.prepare('UPDATE journal_integrations SET token_cipher=?,token_iv=?,token_tag=?,last_sync_at=?,last_status=?,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE user_id=?')
    .run(encrypted.ciphertext, encrypted.iv, encrypted.tag, fetchedAt, 'ok', req.user.id);
   db.prepare(`INSERT INTO journal_snapshots(user_id,data_json,summary_json,fetched_at) VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET data_json=excluded.data_json,summary_json=excluded.summary_json,fetched_at=excluded.fetched_at`)
    .run(req.user.id, JSON.stringify(result.snapshot), JSON.stringify(summary), fetchedAt);
  })();
  res.json({ ok: true, ...mapped });
 } catch (error) { sendJournalError(req, res, error); }
});

app.get('/api/journal/snapshot', auth, (req, res) => {
 const row = db.prepare('SELECT data_json,summary_json,fetched_at FROM journal_snapshots WHERE user_id=?').get(req.user.id);
 if (!row) return res.status(404).json({ error: 'Сохранённых данных журнала пока нет.', code: 'JOURNAL_NO_SNAPSHOT' });
 let snapshot = null, summary = null;
 try { snapshot = JSON.parse(row.data_json); summary = JSON.parse(row.summary_json); } catch {}
 if (!snapshot) return res.status(500).json({ error: 'Не удалось прочитать снимок журнала.' });
 res.json({ fetchedAt: row.fetched_at, summary, snapshot });
});

app.delete('/api/journal', auth, (req, res) => {
 db.transaction(() => {
  db.prepare('DELETE FROM journal_snapshots WHERE user_id=?').run(req.user.id);
  db.prepare('DELETE FROM journal_integrations WHERE user_id=?').run(req.user.id);
 })();
 res.json({ ok: true });
});

async function deliverReminder(userId, key, title, body) {
 const already = db.prepare('SELECT reminder_key FROM sent_reminders WHERE reminder_key=?').get(key);
 if (already) return;
 const subs = db.prepare('SELECT id,subscription_json FROM push_subscriptions WHERE user_id=?').all(userId);
 if (!subs.length) return;
 const results = await Promise.allSettled(subs.map(async sub => {
  let payload;
  try { payload = JSON.parse(sub.subscription_json); } catch { return; }
  try { await webpush.sendNotification(payload, JSON.stringify({ title, body, url: '/' })); }
  catch (err) {
   if (err.statusCode === 404 || err.statusCode === 410)
    db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(sub.id);
   else console.error('Push delivery failed:', err.statusCode || err.message);
   throw err;
  }
 }));
 if (results.some(result => result.status === 'fulfilled'))
  db.prepare('INSERT OR IGNORE INTO sent_reminders(reminder_key,user_id) VALUES(?,?)').run(key,userId);
}

// Server-side reminder worker. It runs independently of browser tabs.
async function runReminderWorker() {
 const rows = db.prepare('SELECT user_id,data_json FROM diaries').all();
 const now = Date.now(), horizon = now + 24 * 60 * 60 * 1000;
 for (const row of rows) {
  let data; try { data = JSON.parse(row.data_json); } catch { continue; }
  const events = Array.isArray(data.events) ? data.events : [];
  for (const ev of events) {
   if (!ev || ev.done || !ev.date || !ev.title) continue;
   const at = new Date(ev.date).getTime();
   if (!Number.isFinite(at) || at < now || at > horizon) continue;
   const key = `event:${row.user_id}:${ev.id}:${new Date(ev.date).toISOString()}`;
   await deliverReminder(row.user_id, key, `Скоро: ${ev.title}`, `${ev.type || 'Событие'} · ${new Date(at).toLocaleString('ru-RU')}`);
  }
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  for (const task of tasks) {
   if (!task || task.status === 'done' || !task.due || !task.title) continue;
   const due = new Date(task.due);
   if (!Number.isFinite(due.getTime())) continue;
   const start = new Date(); start.setHours(0,0,0,0);
   const end = new Date(start); end.setDate(end.getDate()+1);
   if (due >= end) continue;
   await deliverReminder(row.user_id, `task:${row.user_id}:${task.id}:${task.due}`,
    due < new Date(start.getTime()) ? 'Просроченная задача' : 'Задача на сегодня', task.title);
  }
 }
}
setInterval(async () => { try { await runReminderWorker(); db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now()); } catch (err) { console.error('Reminder worker:', err); } }, 60 * 1000);
setTimeout(async () => { try { await runReminderWorker(); } catch (err) { console.error(err); } }, 5000);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
 console.log(`Student Diary Pro server listening on http://localhost:${PORT}`);
 if (NODE_ENV === 'production') console.log('Production mode: use HTTPS behind a trusted reverse proxy.');
});
