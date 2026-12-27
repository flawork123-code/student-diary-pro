'use strict';

const crypto = require('node:crypto');

const DEFAULT_BASE_URL = 'https://msapi.top-academy.ru/api/v2';
const JOURNAL_APPLICATION_KEY = '6a56a5df2667e65aab73ce76d1dd737f7d1faef9c52e8b8c55ac75f565d8e8a6';
const REQUEST_TIMEOUT_MS = 15000;
const ACCESS_REFRESH_MARGIN_MS = 60000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class JournalIntegrationError extends Error {
 constructor(message, { status = 502, code = 'JOURNAL_ERROR', reauth = false } = {}) {
  super(message);this.name = 'JournalIntegrationError';this.status = status;this.code = code;this.reauth = reauth;
 }
}

function journalBaseUrl(){return String(process.env.JOURNAL_API_BASE || DEFAULT_BASE_URL).replace(/\/+$/, '');}
function encryptionKey(){
 const raw = String(process.env.INTEGRATION_ENCRYPTION_KEY || '').trim();
 if (!raw) throw new JournalIntegrationError('Интеграция с журналом не настроена на сервере.', { status: 503, code: 'JOURNAL_NOT_CONFIGURED' });
 const key = Buffer.from(raw, 'base64');
 if (key.length !== 32) throw new JournalIntegrationError('Некорректный ключ шифрования интеграции.', { status: 503, code: 'JOURNAL_NOT_CONFIGURED' });
 return key;
}
function encryptTokens(tokens){
 const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
 const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
 return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}
function decryptTokens(row){
 try{
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(row.token_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.token_tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(row.token_cipher, 'base64')), decipher.final()]).toString('utf8'));
 }catch{throw new JournalIntegrationError('Не удалось прочитать сохранённую сессию журнала. Подключите журнал заново.', { status: 409, code: 'JOURNAL_REAUTH', reauth: true });}
}
function integrationConfigured(){try{encryptionKey();return true;}catch{return false;}}

function journalErrorText(body, fallback){
 if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 300);
 if (body && typeof body === 'object'){
  if (typeof body.message === 'string' && body.message.trim()) return body.message.trim().slice(0, 300);
  if (typeof body.error === 'string' && body.error.trim()) return body.error.trim().slice(0, 300);
  if (Array.isArray(body) && body[0] && typeof body[0].message === 'string') return body[0].message.slice(0, 300);
 }
 return fallback;
}
async function journalRequest(pathname, { method = 'GET', token = null, body, timeout = REQUEST_TIMEOUT_MS } = {}){
 const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
 const headers = {
  Accept: 'application/json, text/plain, */*', 'Accept-Language': 'ru_RU, ru', Origin: 'https://journal.top-academy.ru', Referer: 'https://journal.top-academy.ru/',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
 };
 if (token) headers.Authorization = `Bearer ${token}`;
 if (body !== undefined) headers['Content-Type'] = 'application/json';
 let response, text;
 try{
  response = await fetch(journalBaseUrl() + pathname, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: controller.signal });
  text = await response.text();
 }catch(error){
  if (error.name === 'AbortError') throw new JournalIntegrationError('Журнал не ответил вовремя. Попробуйте позже.', { status: 504, code: 'JOURNAL_TIMEOUT' });
  throw new JournalIntegrationError('Не удалось связаться с журналом TOP Academy. Проверьте доступность сайта.', { status: 502, code: 'JOURNAL_UNAVAILABLE' });
 }finally{clearTimeout(timer);}
 let parsed = null;try{parsed = text ? JSON.parse(text) : null;}catch{parsed = text;}
 if (!response.ok){
  const error = new JournalIntegrationError(journalErrorText(parsed, `Журнал вернул ошибку HTTP ${response.status}.`), { status: response.status, code: 'JOURNAL_UPSTREAM_ERROR' });
  error.upstreamStatus = response.status;throw error;
 }
 return parsed;
}
function tokenState(data, previous = {}){
 const accessToken = String(data?.access_token || ''), refreshToken = String(data?.refresh_token || previous.refreshToken || '');
 if (!accessToken || !refreshToken) throw new JournalIntegrationError('Журнал вернул неполный ответ авторизации.', { status: 502, code: 'JOURNAL_BAD_AUTH_RESPONSE' });
 const now = Date.now(), accessLifetime = Number(data.expires_in_access), refreshLifetime = Number(data.expires_in_refresh);
 return {
  accessToken, refreshToken,
  accessExpiresAt: Number.isFinite(accessLifetime) && accessLifetime > 0 ? now + accessLifetime * 1000 : now + 3600 * 1000,
  refreshExpiresAt: Number.isFinite(refreshLifetime) && refreshLifetime > 0 ? now + refreshLifetime * 1000 : (previous.refreshExpiresAt || now + 30 * 86400 * 1000),
  userType: data.user_type ?? previous.userType ?? null, userRole: data.user_role ?? previous.userRole ?? null
 };
}
async function loginJournal(username, password){
 let data;
 try{data = await journalRequest('/auth/login', { method: 'POST', body: { application_key: JOURNAL_APPLICATION_KEY, id_city: null, username, password } });}
 catch(error){
  if (error.upstreamStatus === 422 || error.upstreamStatus === 401 || error.upstreamStatus === 400) throw new JournalIntegrationError('Журнал отклонил логин или пароль. Проверьте данные и попробуйте снова.', { status: 422, code: 'JOURNAL_AUTH_FAILED' });
  if (error.upstreamStatus === 403) throw new JournalIntegrationError('Вход в журнал запрещён: подтвердите почту, проверьте доступ или попробуйте войти на сайте journal.top-academy.ru.', { status: 403, code: 'JOURNAL_ACCESS_DENIED' });
  throw error;
 }
 return tokenState(data);
}
async function refreshJournal(tokens){
 if (!tokens.refreshToken || Date.now() >= Number(tokens.refreshExpiresAt || 0)) throw new JournalIntegrationError('Сессия журнала истекла. Подключите журнал заново.', { status: 409, code: 'JOURNAL_REAUTH', reauth: true });
 try{return tokenState(await journalRequest('/auth/refresh', { method: 'POST', body: { refresh_token: tokens.refreshToken } }), tokens);}
 catch(error){if ([400, 401, 403, 422].includes(error.upstreamStatus)) throw new JournalIntegrationError('Сессия журнала истекла. Подключите журнал заново.', { status: 409, code: 'JOURNAL_REAUTH', reauth: true });throw error;}
}
function isoDay(date){return date.toISOString().slice(0, 10);}
function dateWindow(now = Date.now()){
 const past = new Date(now - 120 * 86400000), future = new Date(now + 180 * 86400000);
 return { dateStart: isoDay(past), dateEnd: isoDay(future) };
}
function maxHomeworkPages(){const value = Number(process.env.JOURNAL_MAX_HOMEWORK_PAGES || 100);return Number.isInteger(value) && value > 0 ? Math.min(value, 200) : 100;}

async function fetchJournalSnapshot(initialTokens, { now = Date.now() } = {}){
 let current = initialTokens, refreshed = false, refreshPromise = null;
 const warnings = [];
 if (Number(current.accessExpiresAt || 0) <= now + ACCESS_REFRESH_MARGIN_MS){current = await refreshJournal(current);refreshed = true;}
 async function getJson(pathname, fallback, { required = false, retry = true } = {}){
  try{return await journalRequest(pathname, { token: current.accessToken });}
  catch(error){
   if ((error.upstreamStatus === 401 || error.upstreamStatus === 403) && retry && current.refreshToken){
    try{
     if (!refreshPromise) refreshPromise = refreshJournal(current).finally(() => { refreshPromise = null; });
     const next = await refreshPromise;current = next;refreshed = true;
     return await getJson(pathname, fallback, { required, retry: false });
    }catch(refreshError){if (refreshError.reauth || refreshError.upstreamStatus) throw refreshError;}
   }
   if (required) throw new JournalIntegrationError('Не удалось получить данные из журнала TOP Academy. Попробуйте синхронизацию позже.', { status: 502, code: 'JOURNAL_SYNC_FAILED' });
   warnings.push(`${pathname.split('?')[0]}: ${error.message}`);return fallback;
  }
 }
 const profile = await getJson('/settings/user-info', null, { required: true });
 if (!profile || typeof profile !== 'object') throw new JournalIntegrationError('Журнал вернул некорректный профиль студента.', { status: 502, code: 'JOURNAL_BAD_RESPONSE' });
 const window = dateWindow(now);
 const [schedule, visits, attendanceStatistic, averageProgress, attendanceChart, futureExams, reviews, achievements, academicPerformance, activity] = await Promise.all([
  getJson(`/schedule/operations/get-by-date-range?date_start=${window.dateStart}&date_end=${window.dateEnd}`, []),
  getJson('/progress/operations/student-visits', []),
  getJson('/dashboard/progress/attendance-statistic', {}),
  getJson('/dashboard/chart/average-progress', []),
  getJson('/dashboard/chart/attendance', []),
  getJson('/dashboard/info/future-exams', []),
  getJson('/reviews/index/list', []),
  getJson('/profile/statistic/student-achievements', null),
  getJson('/dashboard/progress/academic-performance', null),
  getJson('/dashboard/progress/activity', null)
 ]);
 const homework = { homework: [], lab: [] }, counters = { homework: [], lab: [] }, statuses = [[3, 'active'], [0, 'overdue'], [2, 'pending'], [1, 'checked']];
 const maxPages = maxHomeworkPages();
 for (const [typeCode, typeName] of [[0, 'homework'], [1, 'lab']]){
  const rawCounters = await getJson(`/count/homework?type=${typeCode}`, []);
  if (Array.isArray(rawCounters)) counters[typeName] = rawCounters;
  const expectedOf = status => {const item = Array.isArray(rawCounters) ? rawCounters.find(x => x && x.counter_type === status) : null;return item && Number.isFinite(Number(item.counter)) ? Number(item.counter) : null;};
  const byId = new Map();
  for (const [status, name] of statuses){
   const expected = expectedOf(status);
   if (expected === 0) continue;
   const seen = new Set();
   let complete = false;
   for (let page = 1; page <= maxPages; page++){
    const items = await getJson(`/homework/operations/list?page=${page}&status=${status}&type=${typeCode}`, []);
    if (!Array.isArray(items) || !items.length){complete = true;break;}
    for (const item of items){
     if (!item || item.id === undefined) continue;
     const id = String(item.id);
     if (!seen.has(id)) seen.add(id);
     // The same assignment may appear in several journal statuses. Keep the first actionable copy.
     if (!byId.has(id)) byId.set(id, item);
    }
    if (expected !== null && seen.size >= expected){complete = true;break;}
    if (page < maxPages) await sleep(100);
   }
   if (!complete && (expected === null || seen.size < expected)) warnings.push(`Домашние задания (${typeName}, ${name}): загружена только часть истории (${seen.size}${expected !== null ? ` из ${expected}` : ''}).`);
  }
  homework[typeName] = [...byId.values()];
 }
 const snapshot = {
  source: 'top-academy-journal', schemaVersion: 2, fetchedAt: new Date(now).toISOString(), window,
  profile, schedule: Array.isArray(schedule) ? schedule : [], visits: Array.isArray(visits) ? visits : [],
  attendanceStatistic, averageProgress, attendanceChart, futureExams: Array.isArray(futureExams) ? futureExams : [],
  reviews: Array.isArray(reviews) ? reviews : [], achievements, academicPerformance, activity, homework, homeworkCounters: counters, warnings
 };
 return { snapshot, tokens: current, refreshed };
}

function stableId(prefix, key, base){
 const digest = crypto.createHash('sha256').update(`${prefix}:${key}`).digest();
 return base + (digest.readUInt32BE(0) % 1000000000);
}
function journalDate(value){
 if (!value) return '';
 const text = String(value).trim();
 let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
 if (match) return `${match[1]}-${match[2]}-${match[3]}`;
 match = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(text);
 return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}
function clock(value){const match = /^(\d{1,2}):(\d{2})/.exec(String(value || '').trim());return match ? `${match[1].padStart(2, '0')}:${match[2]}` : '';}
function minutesBetween(start, end){
 const [sh, sm] = start.split(':').map(Number), [eh, em] = end.split(':').map(Number);
 const diff = (eh * 60 + em) - (sh * 60 + sm);return diff > 0 ? diff : 60;
}
const GRADE_TYPES = [['class_work_mark', 'Работа на занятии'], ['home_work_mark', 'Домашняя работа'], ['lab_work_mark', 'Лабораторная работа'], ['control_work_mark', 'Контрольная работа'], ['practical_work_mark', 'Практическая работа']];
const FIVE_GRADE_SYSTEM_DATE = '2024-08-31';
function normalizeJournalMark(mark, date){
 if (date >= FIVE_GRADE_SYSTEM_DATE && Number.isInteger(mark) && mark >= 1 && mark <= 5) return { score: mark, max: 5, legacy: false };
 const score = mark <= 1 ? 1 : mark <= 3 ? 2 : mark <= 6 ? 3 : mark <= 9 ? 4 : 5;
 return { score, max: 12, legacy: true };
}
const HOMEWORK_STATUS = { 0: ['todo', 'Просрочено', 'high'], 1: ['done', 'Проверено', 'low'], 2: ['doing', 'На проверке', 'normal'], 3: ['todo', 'К выполнению', 'normal'] };

function buildImportedJournalData(snapshot){
 if (!snapshot || typeof snapshot !== 'object') throw new JournalIntegrationError('Снимок журнала повреждён.', { status: 500, code: 'JOURNAL_BAD_SNAPSHOT' });
 const snapshotDate = journalDate(snapshot.fetchedAt) || new Date().toISOString().slice(0, 10);
 const events = [], slots = [], slotsSeen = new Set(), tasks = [], grades = [], taskSeen = new Set();
 for (const raw of Array.isArray(snapshot.schedule) ? snapshot.schedule : []){
  if (!raw || typeof raw !== 'object') continue;
  const date = journalDate(raw.date), start = clock(raw.started_at), end = clock(raw.finished_at), subject = String(raw.subject_name || 'Занятие').trim() || 'Занятие', lesson = Number(raw.lesson) || 0;
  if (!date || !start) continue;
  const key = `${date}:${lesson}:${start}:${subject}`;
  events.push({ id: stableId('event', key, 1000000000), title: subject, type: 'Занятие', date: `${date}T${start}:00`, done: date < snapshotDate,
   desc: [`Пара №${lesson || '—'}`, raw.teacher_name ? `Преподаватель: ${raw.teacher_name}` : '', raw.room_name ? `Аудитория: ${raw.room_name}` : '', end ? `${start}–${end}` : ''].filter(Boolean).join('\n'),
   source: 'top-academy', externalKey: key });
  if (date < snapshotDate) continue;
  // Weekly timetable is built only from the upcoming schedule; rooms and exact dates may differ between weeks.
  const day = (new Date(`${date}T12:00:00`).getDay() + 6) % 7, slotKey = `${day}:${start}:${end}:${subject}`;
  if (!slotsSeen.has(slotKey)){slotsSeen.add(slotKey);slots.push({ id: stableId('slot', slotKey, 1000000000), title: subject, day, hour: Number(start.slice(0, 2)), minute: start.slice(3, 5), duration: minutesBetween(start, end), room: String(raw.room_name || ''), desc: `TOP Academy${raw.teacher_name ? ` · ${raw.teacher_name}` : ''}`, source: 'top-academy', externalKey: slotKey });}
 }
 for (const raw of Array.isArray(snapshot.futureExams) ? snapshot.futureExams : []){
  if (!raw || typeof raw !== 'object') continue;
  const date = journalDate(raw.date), subject = String(raw.spec || raw.subject || raw.name || 'Экзамен').trim() || 'Экзамен';
  if (!date) continue;
  const key = `${date}:${subject}`;
  if (events.some(e => e.type === 'Экзамен' && e.externalKey === key)) continue;
  events.push({ id: stableId('exam', key, 1000000000), title: subject, type: 'Экзамен', date: `${date}T09:00:00`, done: false, desc: 'Предстоящий экзамен из журнала TOP Academy.', source: 'top-academy', externalKey: key });
 }
 events.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.title.localeCompare(b.title, 'ru'));
 for (const typeName of ['homework', 'lab']) for (const raw of Array.isArray(snapshot.homework?.[typeName]) ? snapshot.homework[typeName] : []){
  if (!raw || raw.id === undefined) continue;
  const statusCode = Number(raw.status ?? (typeName === 'lab' ? 3 : 3)), mapped = HOMEWORK_STATUS[statusCode] || HOMEWORK_STATUS[3], key = `${typeName}:${raw.id}`;
  if (taskSeen.has(key)) continue;
  taskSeen.add(key);
  // Checked/deleted history stays in the raw journal snapshot; the task board shows only actionable work.
  if (statusCode === 1 || statusCode === 5) continue;
  const sub = raw.homework_stud && typeof raw.homework_stud === 'object' ? raw.homework_stud : null;
  const due = journalDate(raw.completion_time);
  const lines = [`TOP Academy · ${typeName === 'lab' ? 'Лабораторная работа' : 'Домашнее задание'} · ${mapped[1]}`];
  if (raw.name_spec) lines.push(`Предмет: ${raw.name_spec}`);if (raw.fio_teach) lines.push(`Преподаватель: ${raw.fio_teach}`);
  if (raw.completion_time) lines.push(`Срок: ${raw.completion_time}`);if (raw.comment) lines.push(String(raw.comment));
  if (sub && sub.mark !== null && sub.mark !== undefined) lines.push(`Оценка журнала: ${sub.mark} из 12`);if (raw.homework_comment?.text_comment) lines.push(`Комментарий преподавателя: ${raw.homework_comment.text_comment}`);
  const reminderKey = stableId('tasknotice', `${typeName}|${String(raw.name_spec || '').trim().toLowerCase()}|${String(raw.theme || '').trim().toLowerCase()}|${due}`, 5000000000);
  tasks.push({ id: stableId('task', key, 2000000000), title: String(raw.theme || raw.name_spec || `Задание №${raw.id}`).trim().slice(0, 120), subject: String(raw.name_spec || ''), due, priority: mapped[2], status: mapped[0], journalStatus: mapped[0], desc: lines.join('\n').slice(0, 2000), source: 'top-academy', externalKey: key, reminderKey });
 }
 tasks.sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.title.localeCompare(b.title, 'ru'));
 const taskCopies = new Map();
 for (const task of tasks){const group = taskCopies.get(task.reminderKey);if(group)group.push(task);else taskCopies.set(task.reminderKey, [task]);}
 for (const group of taskCopies.values()) if (group.length > 1) group.forEach((task, index) => { task.copyIndex = index + 1; task.copyCount = group.length; });
 for (const visit of Array.isArray(snapshot.visits) ? snapshot.visits : []){
  if (!visit || typeof visit !== 'object') continue;
  const date = journalDate(visit.date_visit), subject = String(visit.spec_name || 'Предмет').trim() || 'Предмет';
  for (const [field, typeLabel] of GRADE_TYPES){
   const rawMark = visit[field];if (typeof rawMark !== 'number' || !Number.isFinite(rawMark) || rawMark <= 0) continue;
   const normalized = normalizeJournalMark(rawMark, date), key = `${date}:${visit.spec_id ?? subject}:${visit.lesson_number ?? ''}:${field}:${rawMark}`;
   grades.push({ id: stableId('grade', key, 1000000000), subject, score: normalized.score, date, note: `TOP Academy: ${rawMark} из ${normalized.max}${normalized.legacy ? ` → ${normalized.score} из 5` : ''} · ${typeLabel}${visit.lesson_theme ? ` · ${visit.lesson_theme}` : ''}`, journalMark: rawMark, journalMax: normalized.max, journalScale: normalized.legacy ? '12→5' : '5', journalType: typeLabel, source: 'top-academy', externalKey: key });
  }
 }
 grades.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.subject.localeCompare(b.subject, 'ru'));
 const raw = snapshot.profile || {}, profile = {};
 const put = (key, value) => {if (value !== undefined && value !== null && String(value).trim() !== '') profile[key] = value;};
 put('name', String(raw.full_name || '').trim());put('institution', 'Компьютерная академия TOP');put('group', String(raw.group_name || '').trim());put('semester', raw.level !== undefined && raw.level !== null ? String(raw.level) : '');put('major', String(raw.stream_name || '').trim());
 const birth = journalDate(raw.birthday);if (birth) profile.birthDate = birth;
 profile.journal = { studentId: raw.student_id ?? null, streamName: raw.stream_name ?? null, groupName: raw.group_name ?? null, level: raw.level ?? null, achievesCount: raw.achieves_count ?? null, registrationDate: raw.registration_date ?? null, lastVisit: raw.last_date_visit ?? null };
 const lessonEvents = events.filter(e => e.type === 'Занятие');
 const counterValue = typeName => {
  const list = Array.isArray(snapshot.homeworkCounters?.[typeName]) ? snapshot.homeworkCounters[typeName] : [];
  const item = list.find(x => x && Number(x.counter_type) === 1);
  return item && Number.isFinite(Number(item.counter)) ? Number(item.counter) : null;
 };
 const checkedCounts = [counterValue('homework'), counterValue('lab')];
 const checkedArchived = checkedCounts.every(value => value === null)
  ? [...(snapshot.homework?.homework || []), ...(snapshot.homework?.lab || [])].filter(item => Number(item?.status) === 1).length
  : checkedCounts.reduce((sum, value) => sum + (value || 0), 0);
 const counts = { events: events.length, scheduleLessons: lessonEvents.length, lessonsCompleted: lessonEvents.filter(e => String(e.date).slice(0, 10) < snapshotDate).length, lessonsUpcoming: lessonEvents.filter(e => String(e.date).slice(0, 10) >= snapshotDate).length, exams: events.filter(e => e.type === 'Экзамен').length, tasks: tasks.length, homework: snapshot.homework?.homework?.length || 0, labs: snapshot.homework?.lab?.length || 0, grades: grades.length, visits: snapshot.visits?.length || 0, timetableSlots: slots.length, checkedArchived };
 return { schemaVersion: 3, imported: { events, tasks, timetableSlots: slots, grades }, profilePatch: profile, counts, fetchedAt: snapshot.fetchedAt || null, warnings: Array.isArray(snapshot.warnings) ? snapshot.warnings : [] };
}

module.exports = { JournalIntegrationError, integrationConfigured, encryptTokens, decryptTokens, loginJournal, refreshJournal, fetchJournalSnapshot, buildImportedJournalData, stableId };
