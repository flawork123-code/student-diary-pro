const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Database = require('better-sqlite3');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const webpush = require('web-push');
const journal = require('./journal-integration');
const mailer = require('./mailer');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const SESSION_DAYS = 14;
const COOKIE_NAME = 'student_diary_session';
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'student-diary.sqlite');
const APP_VERSION = require('./package.json').version;
const BACKUP_DIR = process.env.BACKUP_DIR || (DB_FILE === ':memory:' ? '' : path.join(path.dirname(DB_FILE), 'backups'));
const AUTO_BACKUP_HOURS = Math.max(0.05, Number(process.env.AUTO_BACKUP_HOURS || 6));
const BACKUP_KEEP = Math.max(2, Math.min(60, Number(process.env.BACKUP_KEEP || 14)));
const CLOUD_HISTORY_LIMIT = Math.max(5, Math.min(50, Number(process.env.CLOUD_HISTORY_LIMIT || 20)));
const ATTACHMENT_MAX_BYTES = Math.max(1024 * 1024, Math.min(10 * 1024 * 1024, Number(process.env.ATTACHMENT_MAX_BYTES || 5 * 1024 * 1024)));
const db = new Database(DB_FILE);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 password_salt TEXT NOT NULL,
 email_verified INTEGER NOT NULL DEFAULT 0,
 email_verified_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL,
 user_agent TEXT,
 ip TEXT,
 device_hash TEXT,
 last_seen_at INTEGER,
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
CREATE TABLE IF NOT EXISTS diary_revisions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 data_json TEXT NOT NULL,
 summary_json TEXT,
 reason TEXT,
 created_at TEXT NOT NULL,
 UNIQUE(user_id, revision)
);
CREATE INDEX IF NOT EXISTS idx_diary_revisions_user ON diary_revisions(user_id, revision DESC);
CREATE TABLE IF NOT EXISTS known_devices (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 device_hash TEXT NOT NULL,
 user_agent TEXT,
 last_ip TEXT,
 first_seen_at TEXT NOT NULL,
 last_seen_at TEXT NOT NULL,
 UNIQUE(user_id, device_hash)
);
CREATE TABLE IF NOT EXISTS security_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 type TEXT NOT NULL,
 message TEXT NOT NULL,
 meta_json TEXT,
 created_at TEXT NOT NULL,
 read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS auth_tokens (
 token_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 type TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 used_at TEXT
);
CREATE TABLE IF NOT EXISTS attachments (
 id TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 entity_type TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 name TEXT NOT NULL,
 mime_type TEXT NOT NULL,
 size INTEGER NOT NULL,
 data BLOB NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments(user_id, entity_type, entity_id);
`);
// Migrate databases created by releases before optimistic sync revisions.
if (!db.pragma('table_info(diaries)').some(column => column.name === 'revision')) {
 db.exec('ALTER TABLE diaries ADD COLUMN revision INTEGER NOT NULL DEFAULT 0');
}
function ensureColumn(table, column, definition) {
 if (!db.pragma(`table_info(${table})`).some(row => row.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'email_verified_at', 'TEXT');
ensureColumn('sessions', 'user_agent', 'TEXT');
ensureColumn('sessions', 'ip', 'TEXT');
ensureColumn('sessions', 'device_hash', 'TEXT');
ensureColumn('sessions', 'last_seen_at', 'INTEGER');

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
const safeUser = row => ({ id: row.id, email: row.email, createdAt: row.created_at, emailVerified: Boolean(row.email_verified) });

const failedLogins = new Map();
const ATTACHMENT_TYPES = new Map([
 ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'], ['image/gif', 'gif'],
 ['application/pdf', 'pdf'], ['text/plain', 'txt'], ['text/csv', 'csv'],
 ['application/msword', 'doc'], ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
 ['application/vnd.ms-excel', 'xls'], ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
 ['application/zip', 'zip'], ['application/octet-stream', 'bin']
]);

function deviceLabel(ua) {
 const value = String(ua || '');
 const browser = /Edg\//.test(value) ? 'Edge' : /YaBrowser/.test(value) ? 'Yandex' : /Chrome\//.test(value) ? 'Chrome' : /Firefox\//.test(value) ? 'Firefox' : /Safari\//.test(value) ? 'Safari' : 'Браузер';
 const os = /Windows/.test(value) ? 'Windows' : /Android/.test(value) ? 'Android' : /iPhone|iPad|iPod/.test(value) ? 'iOS' : /Mac OS X|Macintosh/.test(value) ? 'macOS' : /Linux/.test(value) ? 'Linux' : 'другая ОС';
 return `${browser} · ${os}`;
}

function requestMeta(req) {
 const ua = String(req.headers['user-agent'] || '').slice(0, 300);
 const ip = String(req.ip || req.socket?.remoteAddress || '').slice(0, 100);
 const deviceHash = crypto.createHash('sha256').update(ua || 'unknown-device').digest('hex').slice(0, 32);
 return { ua, ip, deviceHash };
}

function trackDevice(userId, req, options = {}) {
 const meta = requestMeta(req), now = new Date().toISOString();
 const known = db.prepare('SELECT id FROM known_devices WHERE user_id=? AND device_hash=?').get(userId, meta.deviceHash);
 let newDevice = false;
 if (!known) {
  newDevice = !options.silent;
  db.prepare('INSERT INTO known_devices(user_id,device_hash,user_agent,last_ip,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?)')
   .run(userId, meta.deviceHash, meta.ua, meta.ip, now, now);
 } else {
  db.prepare('UPDATE known_devices SET user_agent=?,last_ip=?,last_seen_at=? WHERE id=?').run(meta.ua, meta.ip, now, known.id);
 }
 return { newDevice, label: deviceLabel(meta.ua), meta };
}

function recordSecurityEvent(userId, type, message, meta = {}) {
 try {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO security_events(user_id,type,message,meta_json,created_at) VALUES(?,?,?,?,?)')
   .run(userId, String(type).slice(0, 60), String(message).slice(0, 500), JSON.stringify(meta || {}), now);
  db.prepare('DELETE FROM security_events WHERE user_id=? AND id NOT IN (SELECT id FROM security_events WHERE user_id=? ORDER BY id DESC LIMIT 100)').run(userId, userId);
 } catch (error) { console.error('Security event failed:', error.message); }
}

async function sendSecurityAlert(user, subject, lines) {
 if (!mailer.emailConfigured()) return;
 const text = `${lines.join('\n')}\n\nЕсли это были не вы, смените пароль и завершите все сессии в разделе «AI-центр → Надёжность».\n\nStudent Diary Pro`;
 const html = `<p>${lines.map(line => mailer.escapeHtml(line)).join('<br>')}</p><p>Если это были не вы, смените пароль и завершите все сессии в разделе «AI-центр → Надёжность».</p>`;
 try { await mailer.sendMail({ to: user.email, subject, text, html }); }
 catch (error) { console.error('Security email failed:', error.message); }
}

function registerFailedLogin(email, user, req) {
 const now = Date.now();
 let entry = failedLogins.get(email);
 if (!entry || now - entry.first > 15 * 60 * 1000) entry = { count: 0, first: now, alerted: false };
 entry.count += 1;
 failedLogins.set(email, entry);
 if (failedLogins.size > 2000) { for (const [key, value] of failedLogins) if (now - value.first > 15 * 60 * 1000) failedLogins.delete(key); }
 if (entry.count >= 5 && !entry.alerted && user) {
  entry.alerted = true;
  const ip = String(req.ip || req.socket?.remoteAddress || '').slice(0, 100);
  recordSecurityEvent(user.id, 'failed_logins', `${entry.count} неудачных попыток входа за 15 минут`, { email, ip });
  void sendSecurityAlert(user, 'Подозрительная активность — Student Diary Pro', [
   `Зафиксировано ${entry.count} неудачных попыток входа в аккаунт ${user.email}.`,
   'Если это были не вы, рекомендуем сменить пароль и завершить активные сессии.'
  ]);
 }
}

function issueAuthToken(userId, type, ttlMs) {
 const token = crypto.randomBytes(32).toString('base64url');
 db.prepare('DELETE FROM auth_tokens WHERE user_id=? AND type=?').run(userId, type);
 db.prepare('INSERT INTO auth_tokens(token_hash,user_id,type,expires_at,created_at) VALUES(?,?,?,?,?)')
  .run(hashToken(token), userId, type, Date.now() + ttlMs, new Date().toISOString());
 return token;
}

async function sendVerificationEmail(req, user) {
 if (!mailer.emailConfigured()) return false;
 const token = issueAuthToken(user.id, 'verify_email', 24 * 60 * 60 * 1000);
 const link = `${mailer.publicBaseUrl(req)}/?verifyEmail=${encodeURIComponent(token)}`;
 const text = `Здравствуйте!\n\nПодтвердите адрес электронной почты ${user.email} для аккаунта Student Diary Pro:\n${link}\n\nСсылка действует 24 часа. Если вы не регистрировались, просто проигнорируйте письмо.`;
 const html = `<p>Здравствуйте!</p><p>Подтвердите адрес электронной почты <b>${mailer.escapeHtml(user.email)}</b> для аккаунта Student Diary Pro:</p><p><a href="${link}">Подтвердить почту</a></p><p>Ссылка действует 24 часа. Если вы не регистрировались, просто проигнорируйте письмо.</p>`;
 await mailer.sendMail({ to: user.email, subject: 'Подтвердите электронную почту — Student Diary Pro', text, html });
 return true;
}

async function sendPasswordResetEmail(req, user) {
 if (!mailer.emailConfigured()) return false;
 const token = issueAuthToken(user.id, 'reset_password', 30 * 60 * 1000);
 const link = `${mailer.publicBaseUrl(req)}/?resetPassword=${encodeURIComponent(token)}`;
 const text = `Здравствуйте!\n\nДля аккаунта ${user.email} запрошено восстановление пароля Student Diary Pro:\n${link}\n\nСсылка действует 30 минут и может быть использована один раз. Если вы не запрашивали восстановление, проигнорируйте письмо.`;
 const html = `<p>Здравствуйте!</p><p>Для аккаунта <b>${mailer.escapeHtml(user.email)}</b> запрошено восстановление пароля Student Diary Pro:</p><p><a href="${link}">Задать новый пароль</a></p><p>Ссылка действует 30 минут и может быть использована один раз. Если вы не запрашивали восстановление, проигнорируйте письмо.</p>`;
 await mailer.sendMail({ to: user.email, subject: 'Восстановление пароля — Student Diary Pro', text, html });
 return true;
}

function dataSummary(data) {
 const safe = data && typeof data === 'object' ? data : {};
 return {
  events: Array.isArray(safe.events) ? safe.events.length : 0,
  tasks: Array.isArray(safe.tasks) ? safe.tasks.length : 0,
  timetableSlots: Array.isArray(safe.timetableSlots) ? safe.timetableSlots.length : 0,
  grades: Array.isArray(safe.grades) ? safe.grades.length : 0,
  logs: Array.isArray(safe.logs) ? safe.logs.length : 0,
  trash: Array.isArray(safe.trash) ? safe.trash.length : 0,
  plan: Array.isArray(safe.aiCenter?.plan) ? safe.aiCenter.plan.length : 0
 };
}

function storeRevision(userId, revision, data, json, now, reason) {
 try {
  db.prepare('INSERT OR REPLACE INTO diary_revisions(user_id,revision,data_json,summary_json,reason,created_at) VALUES(?,?,?,?,?,?)')
   .run(userId, revision, json, JSON.stringify(dataSummary(data)), String(reason || 'sync').slice(0, 120), now);
  db.prepare('DELETE FROM diary_revisions WHERE user_id=? AND revision<=?').run(userId, revision - CLOUD_HISTORY_LIMIT);
 } catch (error) { console.error('Revision snapshot failed:', error.message); }
}

let backupRunning = false;
function backupStatus() {
 let files = [];
 if (BACKUP_DIR) {
  try { files = fs.readdirSync(BACKUP_DIR).filter(name => /^student-diary-.*\.sqlite$/.test(name)).sort(); } catch {}
 }
 let latestAt = null, latestSize = 0;
 if (files.length) {
  try { const stat = fs.statSync(path.join(BACKUP_DIR, files[files.length - 1])); latestAt = stat.mtime.toISOString(); latestSize = stat.size; } catch {}
 }
 return { enabled: Boolean(BACKUP_DIR && DB_FILE !== ':memory:'), intervalHours: AUTO_BACKUP_HOURS, keep: BACKUP_KEEP, count: files.length, latestAt, latestSize, latestFile: files[files.length - 1] || null };
}

function runDatabaseBackup(reason = 'auto') {
 if (!BACKUP_DIR || DB_FILE === ':memory:' || backupRunning) return null;
 backupRunning = true;
 try {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(BACKUP_DIR, `student-diary-${stamp}.sqlite`);
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const files = fs.readdirSync(BACKUP_DIR).filter(name => /^student-diary-.*\.sqlite$/.test(name)).sort();
  while (files.length > BACKUP_KEEP) { const oldest = files.shift(); try { fs.unlinkSync(path.join(BACKUP_DIR, oldest)); } catch {} }
  const stat = fs.statSync(target);
  console.log(`Database backup created: ${path.basename(target)} (${stat.size} bytes, ${reason})`);
  return { file: path.basename(target), createdAt: new Date().toISOString(), size: stat.size };
 } catch (error) {
  console.error('Database backup failed:', error.message);
  return null;
 } finally { backupRunning = false; }
}

function setSessionCookie(res, token) {
 res.cookie(COOKIE_NAME, token, {
  httpOnly: true, secure: NODE_ENV === 'production', sameSite: 'strict',
  path: '/', maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000
 });
}
function clearSessionCookie(res) {
 res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: NODE_ENV === 'production', sameSite: 'strict', path: '/' });
}
function createSession(userId, res, req) {
 const token = crypto.randomBytes(32).toString('base64url');
 const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
 const meta = requestMeta(req || { headers: {}, ip: '' });
 db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,user_agent,ip,device_hash,last_seen_at) VALUES(?,?,?,?,?,?,?)')
  .run(hashToken(token), userId, expires, meta.ua, meta.ip, meta.deviceHash, Date.now());
 setSessionCookie(res, token);
}
function auth(req, res, next) {
 const token = req.cookies?.[COOKIE_NAME];
 if (!token) return res.status(401).json({ error: 'Требуется войти в аккаунт.' });
 const tokenHash = hashToken(token);
 const row = db.prepare(`SELECT users.id, users.email, users.created_at, users.email_verified, sessions.token_hash AS session_hash, sessions.last_seen_at
   FROM sessions JOIN users ON users.id=sessions.user_id
   WHERE sessions.token_hash=? AND sessions.expires_at>?`).get(tokenHash, Date.now());
 if (!row) { clearSessionCookie(res); return res.status(401).json({ error: 'Сессия истекла. Войдите снова.' }); }
 req.user = row;
 req.sessionHash = row.session_hash;
 if (!row.last_seen_at || Date.now() - Number(row.last_seen_at) > 60000) {
  try { db.prepare('UPDATE sessions SET last_seen_at=? WHERE token_hash=?').run(Date.now(), tokenHash); } catch {}
 }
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
const recoveryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, message: { error: 'Слишком много попыток. Попробуйте позже.' } });
app.get('/api/health', (_req, res) => res.json({ status: 'ok', version: APP_VERSION, emailConfigured: mailer.emailConfigured(), backup: backupStatus().enabled }));

app.post('/api/auth/register', authLimiter, async (req, res) => {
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
 const userId = Number(result.lastInsertRowid);
 trackDevice(userId, req, { silent: true });
 createSession(userId, res, req);
 let verificationSent = false;
 try { verificationSent = await sendVerificationEmail(req, { id: userId, email }); }
 catch (error) { console.error('Verification email failed:', error.message); }
 const user = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
 res.status(201).json({ user: safeUser(user), newDevice: false, emailConfigured: mailer.emailConfigured(), verificationSent });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
 const email = String(req.body?.email || '').trim().toLowerCase();
 const password = String(req.body?.password || '');
 const row = db.prepare('SELECT * FROM users WHERE email=?').get(email);
 if (!row) { registerFailedLogin(email, null, req); return res.status(401).json({ error: 'Почта или пароль указаны неверно.' }); }
 const actual = Buffer.from(scrypt(password, row.password_salt), 'hex');
 const expected = Buffer.from(row.password_hash, 'hex');
 if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
  registerFailedLogin(email, row, req);
  return res.status(401).json({ error: 'Почта или пароль указаны неверно.' });
 }
 failedLogins.delete(email);
 const device = trackDevice(row.id, req);
 createSession(row.id, res, req);
 if (device.newDevice) {
  recordSecurityEvent(row.id, 'new_device', `Вход с нового устройства: ${device.label}`, { ip: device.meta.ip, userAgent: device.meta.ua });
  void sendSecurityAlert(row, 'Новый вход в аккаунт — Student Diary Pro', [
   `Выполнен вход в аккаунт ${row.email} с нового устройства: ${device.label}.`,
   `IP-адрес: ${device.meta.ip || 'не определён'}. Если это были не вы, завершите сессии и смените пароль.`
  ]);
 }
 res.json({ user: safeUser(row), newDevice: device.newDevice, emailConfigured: mailer.emailConfigured() });
});

app.get('/api/auth/me', auth, (req, res) => res.json({ user: safeUser(req.user), emailConfigured: mailer.emailConfigured() }));
app.post('/api/auth/logout', (req, res) => {
 const token = req.cookies?.[COOKIE_NAME];
 if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
 clearSessionCookie(res);
 res.json({ ok: true });
});

app.post('/api/auth/forgot-password', recoveryLimiter, async (req, res) => {
 if (!mailer.emailConfigured()) return res.status(503).json({ error: 'Почтовый сервис пока не настроен на сервере. Восстановление пароля временно недоступно.', code: 'EMAIL_NOT_CONFIGURED' });
 const email = String(req.body?.email || '').trim().toLowerCase();
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: 'Введите корректный адрес электронной почты.' });
 const user = db.prepare('SELECT id,email FROM users WHERE email=?').get(email);
 if (user) {
  try { await sendPasswordResetEmail(req, user); }
  catch (error) { console.error('Password reset email failed:', error.message); recordSecurityEvent(user.id, 'reset_email_failed', 'Не удалось отправить письмо для восстановления пароля', {}); }
 }
 res.json({ ok: true });
});

app.post('/api/auth/reset-password', recoveryLimiter, (req, res) => {
 const token = String(req.body?.token || '').trim();
 const password = String(req.body?.password || '');
 if (!token || token.length > 200) return res.status(400).json({ error: 'Ссылка для восстановления недействительна.', code: 'RESET_TOKEN_INVALID' });
 if (password.length < 10 || password.length > 128) return res.status(400).json({ error: 'Пароль должен содержать от 10 до 128 символов.' });
 const tokenHash = hashToken(token);
 const entry = db.prepare("SELECT * FROM auth_tokens WHERE token_hash=? AND type='reset_password' AND used_at IS NULL AND expires_at>?").get(tokenHash, Date.now());
 if (!entry) return res.status(400).json({ error: 'Ссылка для восстановления недействительна или истекла. Запросите новую.', code: 'RESET_TOKEN_INVALID' });
 const user = db.prepare('SELECT id,email FROM users WHERE id=?').get(entry.user_id);
 if (!user) return res.status(400).json({ error: 'Аккаунт не найден.', code: 'RESET_TOKEN_INVALID' });
 const salt = crypto.randomBytes(16).toString('hex');
 db.transaction(() => {
  db.prepare('UPDATE users SET password_hash=?, password_salt=? WHERE id=?').run(scrypt(password, salt), salt, user.id);
  db.prepare('UPDATE auth_tokens SET used_at=? WHERE token_hash=?').run(new Date().toISOString(), tokenHash);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  db.prepare("DELETE FROM auth_tokens WHERE user_id=? AND type='reset_password'").run(user.id);
 })();
 recordSecurityEvent(user.id, 'password_reset', 'Пароль восстановлен по ссылке из письма', {});
 void sendSecurityAlert(user, 'Пароль изменён — Student Diary Pro', ['Пароль вашего аккаунта был изменён через восстановление.', 'Все активные сессии завершены. Если это были не вы, немедленно свяжитесь с поддержкой.']);
 res.json({ ok: true });
});

app.post('/api/auth/change-password', auth, (req, res) => {
 const currentPassword = String(req.body?.currentPassword || '');
 const newPassword = String(req.body?.newPassword || '');
 if (newPassword.length < 10 || newPassword.length > 128) return res.status(400).json({ error: 'Новый пароль должен содержать от 10 до 128 символов.' });
 const row = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
 if (!row) return res.status(404).json({ error: 'Аккаунт не найден.' });
 const actual = Buffer.from(scrypt(currentPassword, row.password_salt), 'hex');
 const expected = Buffer.from(row.password_hash, 'hex');
 if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return res.status(400).json({ error: 'Текущий пароль указан неверно.' });
 const salt = crypto.randomBytes(16).toString('hex');
 db.prepare('UPDATE users SET password_hash=?, password_salt=? WHERE id=?').run(scrypt(newPassword, salt), salt, row.id);
 const revoked = db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(row.id, req.sessionHash).changes;
 recordSecurityEvent(row.id, 'password_changed', 'Пароль изменён из настроек безопасности', { revokedSessions: revoked });
 void sendSecurityAlert(row, 'Пароль изменён — Student Diary Pro', ['Пароль вашего аккаунта был изменён.', `Завершено других сессий: ${revoked}. Текущая сессия сохранена.`]);
 res.json({ ok: true, revokedSessions: revoked });
});

app.post('/api/auth/verify-email', recoveryLimiter, (req, res) => {
 const token = String(req.body?.token || '').trim();
 if (!token || token.length > 200) return res.status(400).json({ error: 'Ссылка подтверждения недействительна.', code: 'VERIFY_TOKEN_INVALID' });
 const tokenHash = hashToken(token);
 const entry = db.prepare("SELECT * FROM auth_tokens WHERE token_hash=? AND type='verify_email' AND used_at IS NULL AND expires_at>?").get(tokenHash, Date.now());
 if (!entry) return res.status(400).json({ error: 'Ссылка подтверждения недействительна или истекла. Запросите новое письмо.', code: 'VERIFY_TOKEN_INVALID' });
 const now = new Date().toISOString();
 db.transaction(() => {
  db.prepare('UPDATE users SET email_verified=1, email_verified_at=? WHERE id=?').run(now, entry.user_id);
  db.prepare('UPDATE auth_tokens SET used_at=? WHERE token_hash=?').run(now, tokenHash);
  db.prepare("DELETE FROM auth_tokens WHERE user_id=? AND type='verify_email'").run(entry.user_id);
 })();
 const user = db.prepare('SELECT id,email FROM users WHERE id=?').get(entry.user_id);
 res.json({ ok: true, email: user?.email || null });
});

app.post('/api/auth/resend-verification', auth, recoveryLimiter, async (req, res) => {
 if (req.user.email_verified) return res.json({ ok: true, alreadyVerified: true });
 if (!mailer.emailConfigured()) return res.status(503).json({ error: 'Почтовый сервис пока не настроен на сервере. Подтверждение почты временно недоступно.', code: 'EMAIL_NOT_CONFIGURED' });
 try {
  await sendVerificationEmail(req, { id: req.user.id, email: req.user.email });
  res.json({ ok: true, emailConfigured: true });
 } catch (error) {
  console.error('Verification email failed:', error.message);
  res.status(502).json({ error: 'Не удалось отправить письмо. Попробуйте позже.' });
 }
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
  storeRevision(req.user.id, nextRevision, data, json, now, req.body?.reason);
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

app.get('/api/sync/history', auth, (req, res) => {
 const currentRevision = db.prepare('SELECT revision FROM diaries WHERE user_id=?').get(req.user.id)?.revision ?? 0;
 const rows = db.prepare('SELECT revision,summary_json,reason,created_at FROM diary_revisions WHERE user_id=? ORDER BY revision DESC LIMIT ?').all(req.user.id, CLOUD_HISTORY_LIMIT);
 const revisions = rows.map(row => {
  let summary = {};
  try { summary = row.summary_json ? JSON.parse(row.summary_json) : {}; } catch {}
  return { revision: row.revision, createdAt: row.created_at, reason: row.reason || 'sync', summary, current: row.revision === currentRevision };
 });
 res.json({ currentRevision, retention: CLOUD_HISTORY_LIMIT, revisions });
});

app.post('/api/sync/restore', auth, (req, res) => {
 const revision = Number(req.body?.revision);
 if (!Number.isInteger(revision) || revision < 1) return res.status(400).json({ error: 'Укажите корректную версию для восстановления.' });
 const snapshot = db.prepare('SELECT data_json,created_at FROM diary_revisions WHERE user_id=? AND revision=?').get(req.user.id, revision);
 if (!snapshot) return res.status(404).json({ error: 'Эта версия не найдена или уже удалена из истории.', code: 'REVISION_NOT_FOUND' });
 let data;
 try { data = JSON.parse(snapshot.data_json); } catch { return res.status(500).json({ error: 'Не удалось прочитать выбранную версию.' }); }
 const json = JSON.stringify(data);
 if (Buffer.byteLength(json, 'utf8') > 900 * 1024) return res.status(413).json({ error: 'Версия слишком большая для восстановления.' });
 const now = new Date().toISOString();
 const saved = db.transaction(() => {
  const current = db.prepare('SELECT revision FROM diaries WHERE user_id=?').get(req.user.id);
  const nextRevision = (current?.revision ?? 0) + 1;
  if (current) db.prepare('UPDATE diaries SET data_json=?,updated_at=?,revision=? WHERE user_id=?').run(json, now, nextRevision, req.user.id);
  else db.prepare('INSERT INTO diaries(user_id,data_json,updated_at,revision) VALUES(?,?,?,?)').run(req.user.id, json, now, nextRevision);
  storeRevision(req.user.id, nextRevision, data, json, now, `restore:${revision}`);
  return nextRevision;
 })();
 res.json({ ok: true, revision: saved, updatedAt: now, data });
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

function sqliteIso(value) {
 if (!value) return null;
 const text = String(value);
 if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) return `${text.replace(' ', 'T')}Z`;
 const date = new Date(text);
 return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function sessionListFor(req) {
 const rows = db.prepare('SELECT token_hash,created_at,last_seen_at,user_agent,ip,expires_at FROM sessions WHERE user_id=? AND expires_at>? ORDER BY COALESCE(last_seen_at,0) DESC, created_at DESC').all(req.user.id, Date.now());
 return rows.map(row => ({
  id: row.token_hash, current: row.token_hash === req.sessionHash, label: deviceLabel(row.user_agent),
  userAgent: row.user_agent || '', ip: row.ip || '', createdAt: sqliteIso(row.created_at),
  lastSeenAt: row.last_seen_at ? new Date(Number(row.last_seen_at)).toISOString() : sqliteIso(row.created_at),
  expiresAt: new Date(Number(row.expires_at)).toISOString()
 }));
}

app.get('/api/sessions', auth, (req, res) => res.json({ sessions: sessionListFor(req) }));
app.delete('/api/sessions/:id', auth, (req, res) => {
 const target = String(req.params.id || '');
 const row = db.prepare('SELECT token_hash FROM sessions WHERE user_id=? AND token_hash=?').get(req.user.id, target);
 if (!row) return res.status(404).json({ error: 'Сессия уже завершена.' });
 const current = target === req.sessionHash;
 db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash=?').run(req.user.id, target);
 recordSecurityEvent(req.user.id, 'session_revoked', current ? 'Текущая сессия завершена вручную' : 'Сессия на другом устройстве завершена', {});
 if (current) clearSessionCookie(res);
 res.json({ ok: true, current });
});
app.post('/api/sessions/revoke-others', auth, (req, res) => {
 const result = db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.user.id, req.sessionHash);
 recordSecurityEvent(req.user.id, 'sessions_revoked', `Завершены другие сессии: ${result.changes}`, { count: result.changes });
 res.json({ ok: true, revoked: result.changes });
});
app.post('/api/sessions/revoke-all', auth, (req, res) => {
 const result = db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
 recordSecurityEvent(req.user.id, 'sessions_revoked', `Завершены все сессии: ${result.changes}`, { count: result.changes, all: true });
 clearSessionCookie(res);
 res.json({ ok: true, revoked: result.changes });
});

app.get('/api/security/events', auth, (req, res) => {
 const rows = db.prepare('SELECT id,type,message,meta_json,created_at,read_at FROM security_events WHERE user_id=? ORDER BY id DESC LIMIT 60').all(req.user.id);
 const unread = db.prepare('SELECT COUNT(*) AS count FROM security_events WHERE user_id=? AND read_at IS NULL').get(req.user.id).count;
 const events = rows.map(row => {
  let meta = {};
  try { meta = row.meta_json ? JSON.parse(row.meta_json) : {}; } catch {}
  return { id: row.id, type: row.type, message: row.message, meta, createdAt: sqliteIso(row.created_at), read: Boolean(row.read_at) };
 });
 res.json({ events, unread });
});
app.post('/api/security/events/read', auth, (req, res) => {
 const now = new Date().toISOString();
 const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isFinite) : null;
 let updated = 0;
 if (ids && ids.length) {
  const statement = db.prepare('UPDATE security_events SET read_at=? WHERE user_id=? AND id=? AND read_at IS NULL');
  for (const id of ids) updated += statement.run(now, req.user.id, id).changes;
 } else {
  updated = db.prepare('UPDATE security_events SET read_at=? WHERE user_id=? AND read_at IS NULL').run(now, req.user.id).changes;
 }
 res.json({ ok: true, updated });
});

app.get('/api/reliability/overview', auth, (req, res) => {
 res.json({
  version: APP_VERSION, emailConfigured: mailer.emailConfigured(), emailVerified: Boolean(req.user.email_verified),
  backup: backupStatus(), cloudHistory: { limit: CLOUD_HISTORY_LIMIT },
  attachments: { maxBytes: ATTACHMENT_MAX_BYTES }, serverTime: new Date().toISOString()
 });
});

const attachmentLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, message: { error: 'Слишком много загрузок файлов. Попробуйте позже.' } });
function attachmentMeta(row) {
 return { id: row.id, entityType: row.entity_type, entityId: row.entity_id, name: row.name, mime: row.mime_type, size: row.size, createdAt: sqliteIso(row.created_at) };
}
app.get('/api/attachments', auth, (req, res) => {
 const entityType = String(req.query.entityType || ''), entityId = String(req.query.entityId || '');
 const rows = entityType && entityId
  ? db.prepare('SELECT id,entity_type,entity_id,name,mime_type,size,created_at FROM attachments WHERE user_id=? AND entity_type=? AND entity_id=? ORDER BY created_at DESC').all(req.user.id, entityType, entityId)
  : db.prepare('SELECT id,entity_type,entity_id,name,mime_type,size,created_at FROM attachments WHERE user_id=? ORDER BY created_at DESC LIMIT 200').all(req.user.id);
 res.json({ attachments: rows.map(attachmentMeta) });
});
app.post('/api/attachments', auth, attachmentLimiter, express.raw({ type: () => true, limit: ATTACHMENT_MAX_BYTES + 1024 * 1024 }), (req, res) => {
 const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
 if (!ATTACHMENT_TYPES.has(mime)) return res.status(415).json({ error: 'Этот тип файла не поддерживается. Прикрепите изображение, PDF, документ, таблицу, TXT или ZIP.' });
 const name = String(req.query.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180) || 'file';
 const entityType = ['task', 'event', 'grade', 'goal', 'note'].includes(String(req.query.entityType)) ? String(req.query.entityType) : 'task';
 const entityId = String(req.query.entityId || '').trim().slice(0, 80);
 if (!entityId) return res.status(400).json({ error: 'Не указана запись для вложения.' });
 const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
 if (!buffer.length) return res.status(400).json({ error: 'Файл пустой.' });
 if (buffer.length > ATTACHMENT_MAX_BYTES) return res.status(413).json({ error: `Файл больше допустимого размера (${Math.round(ATTACHMENT_MAX_BYTES / 1024 / 1024)} МБ).` });
 const id = crypto.randomUUID(), now = new Date().toISOString();
 db.prepare('INSERT INTO attachments(id,user_id,entity_type,entity_id,name,mime_type,size,data,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, req.user.id, entityType, entityId, name, mime, buffer.length, buffer, now);
 res.status(201).json({ attachment: { id, entityType, entityId, name, mime, size: buffer.length, createdAt: now } });
});
app.get('/api/attachments/:id', auth, (req, res) => {
 const row = db.prepare('SELECT * FROM attachments WHERE id=? AND user_id=?').get(String(req.params.id || ''), req.user.id);
 if (!row) return res.status(404).json({ error: 'Файл не найден.' });
 const inline = row.mime_type.startsWith('image/');
 res.setHeader('Content-Type', row.mime_type);
 res.setHeader('Content-Length', String(row.size));
 res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.name)}`);
 res.setHeader('Cache-Control', 'private, max-age=60');
 res.send(row.data);
});
app.delete('/api/attachments/:id', auth, (req, res) => {
 const result = db.prepare('DELETE FROM attachments WHERE id=? AND user_id=?').run(String(req.params.id || ''), req.user.id);
 if (!result.changes) return res.status(404).json({ error: 'Файл не найден.' });
 res.json({ ok: true });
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
setInterval(async () => { try { await runReminderWorker(); db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now()); db.prepare('DELETE FROM auth_tokens WHERE expires_at<=? OR used_at IS NOT NULL').run(Date.now()); } catch (err) { console.error('Reminder worker:', err); } }, 60 * 1000);
setTimeout(async () => { try { await runReminderWorker(); } catch (err) { console.error(err); } }, 5000);
setTimeout(() => runDatabaseBackup('startup'), 1500).unref?.();
setInterval(() => runDatabaseBackup('auto'), Math.max(1000, Math.round(AUTO_BACKUP_HOURS * 3600 * 1000))).unref?.();

app.use((error, req, res, next) => {
 if (res.headersSent) return next(error);
 if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Данные или файл слишком большие.' });
 if (error instanceof SyntaxError && error.status === 400) return res.status(400).json({ error: 'Некорректный JSON в запросе.' });
 console.error('Unhandled request error:', error?.stack || error);
 res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
 console.log(`Student Diary Pro server listening on http://localhost:${PORT}`);
 if (NODE_ENV === 'production') console.log('Production mode: use HTTPS behind a trusted reverse proxy.');
});
