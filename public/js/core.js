'use strict';

/* Student Diary Pro — Core: shared state, storage keys, data persistence and pure utilities. */

const $ = id => document.getElementById(id);

const TYPES = ['Занятие','Экзамен','Заметка'];

const safeParse = (key, fallback) => { try { const value=JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; } };

let activeStoragePrefix='';

const DEVICE_ONLY_KEYS=new Set(['studentDiary.theme','__s20']);

const scopedKey=key=>activeStoragePrefix&&!DEVICE_ONLY_KEYS.has(key)?activeStoragePrefix+key:key;

const stateGet=(key,fallback=null)=>{try{const value=localStorage.getItem(scopedKey(key));return value===null?fallback:value;}catch{return fallback;}};

const stateSet=(key,value)=>localStorage.setItem(scopedKey(key),value);

const stateRemove=key=>localStorage.removeItem(scopedKey(key));

let events = safeParse('studentDiary.events', safeParse('events', []));

let logs = safeParse('studentDiary.logs', safeParse('logs', []));

let settings = safeParse('studentDiary.settings', safeParse('settings', {apiKey:'',model:'gpt-4o-mini'}));

let activeFilter = '';

let chatHistory = [];

let aiBusy = false;

events = Array.isArray(events) ? events.filter(e => e && e.title && e.date && TYPES.includes(e.type)).map((e,i)=>({...e,id:Number(e.id)||i+1,desc:String(e.desc||'')})) : [];

logs = Array.isArray(logs) ? logs.slice(0,200) : [];

settings = {apiKey:String(settings.apiKey||''),model:settings.model==='gpt-4o'?'gpt-4o':'gpt-4o-mini'};

function persist(){stateSet('studentDiary.events',JSON.stringify(events));}

function persistLogs(){stateSet('studentDiary.logs',JSON.stringify(logs));if(typeof s12QueueSync==='function')s12QueueSync();}

function persistSettings(){stateSet('studentDiary.settings',JSON.stringify(settings));}

function log(action,title){logs.unshift({time:new Date().toISOString(),action,title});logs=logs.slice(0,200);persistLogs();}

function escapeHTML(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

function localInputValue(date){const d=new Date(date);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}

function formatDate(value){return new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));}

function typeClass(type){return type==='Экзамен'?'exam':type==='Занятие'?'lesson':'note';}

function dayStartMs(value=Date.now()){const d=new Date(value);d.setHours(0,0,0,0);return d.getTime();}

function TYPE_LABEL(type){return type==='Занятие'?'Занятие':type==='Экзамен'?'Экзамен':'Заметка';}

function plural(n,forms){const v=n%100;return forms[v>=11&&v<=19?2:n%10===1?0:n%10>=2&&n%10<=4?1:2];}

const STAGE4 = {
  tasksKey:'studentDiary.tasks',
  slotsKey:'studentDiary.slots',
  goalsKey:'studentDiary.goals',
  profileKey:'studentDiary.profile',
  gradesKey:'studentDiary.grades'
};

let tasks = [];

let timetableSlots = [];

let semesterGoals = [];

let studentProfile = {};

let grades = [];

try { grades = JSON.parse(localStorage.getItem(STAGE4.gradesKey)||'[]'); } catch { grades=[]; }

grades = Array.isArray(grades) ? grades.filter(g=>g&&g.subject&&Number(g.score)>=1&&Number(g.score)<=5) : [];

try { tasks = JSON.parse(localStorage.getItem(STAGE4.tasksKey)||'[]'); } catch { tasks=[]; }

try { timetableSlots = JSON.parse(localStorage.getItem(STAGE4.slotsKey)||'[]'); } catch { timetableSlots=[]; }

try { semesterGoals = JSON.parse(localStorage.getItem(STAGE4.goalsKey)||'[]'); } catch { semesterGoals=[]; }

try { studentProfile = JSON.parse(localStorage.getItem(STAGE4.profileKey)||'{}'); } catch { studentProfile={}; }

tasks = Array.isArray(tasks) ? tasks.filter(x=>x&&x.title&&['todo','doing','done'].includes(x.status)) : [];

timetableSlots = Array.isArray(timetableSlots) ? timetableSlots.filter(x=>x&&x.title&&Number.isInteger(Number(x.day))&&Number(x.day)>=0&&Number(x.day)<=6) : [];

semesterGoals = Array.isArray(semesterGoals) ? semesterGoals.filter(x=>x&&x.title) : [];

studentProfile = studentProfile&&typeof studentProfile==='object'?studentProfile:{};

let persistStage4=()=>{
  stateSet(STAGE4.tasksKey,JSON.stringify(tasks));
  stateSet(STAGE4.slotsKey,JSON.stringify(timetableSlots));
  stateSet(STAGE4.goalsKey,JSON.stringify(semesterGoals));
  stateSet(STAGE4.profileKey,JSON.stringify(studentProfile));
  stateSet(STAGE4.gradesKey,JSON.stringify(grades));
  if(typeof s12QueueSync==='function')s12QueueSync();
};

const safeText=(v)=>escapeHTML(String(v??''));

function taskDate(v){if(!v)return 'Без срока';const d=new Date(v+'T12:00:00');return Number.isNaN(d.getTime())?'Без срока':new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(d);}

function localDayKey(value=new Date()){const d=new Date(value);if(Number.isNaN(d.getTime()))return '';return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}

function isTaskOverdue(task,today=localDayKey()){return Boolean(task&&task.status!=='done'&&task.due&&String(task.due)<today);}

function slotWeekStart(value=new Date()){const d=new Date(value);if(Number.isNaN(d.getTime()))return new Date();d.setHours(0,0,0,0);const weekday=(d.getDay()+6)%7;d.setDate(d.getDate()-weekday);return d;}

function slotActiveOnDate(slot,date=new Date()){
 if(!slot)return false;
 const day=new Date(date);if(Number.isNaN(day.getTime()))return false;day.setHours(12,0,0,0);
 const key=localDayKey(day);
 if(slot.startDate&&key<String(slot.startDate))return false;
 if(slot.endDate&&key>String(slot.endDate))return false;
 if(Number(slot.repeatWeeks)===2&&slot.startDate){
  const anchor=new Date(`${slot.startDate}T12:00:00`);if(Number.isNaN(anchor.getTime()))return true;
  const diffWeeks=Math.round((slotWeekStart(day)-slotWeekStart(anchor))/(7*86400000));
  if(diffWeeks<0||diffWeeks%2!==0)return false;
 }
 return true;
}

const EVENTS_PREVIEW_LIMIT=4,GRADES_PREVIEW_LIMIT=6,TASKS_PREVIEW_LIMIT=4;

const TASK_STATUS_ORDER=['todo','doing','done'];

const TASK_STATUS_LABELS={todo:'К выполнению',doing:'В процессе',done:'Готово'};

const EVENT_MONTHS=['ЯНВ','ФЕВ','МАР','АПР','МАЙ','ИЮН','ИЮЛ','АВГ','СЕН','ОКТ','НОЯ','ДЕК'];

let s12Prefs=(()=>{try{return {...JSON.parse(localStorage.getItem('studentDiary.stage12.preferences')||'{}')};}catch{return {};}})();

let s12Achievements=(()=>{try{return {...JSON.parse(localStorage.getItem('studentDiary.stage12.achievements')||'{}')};}catch{return {};}})();

function s12SavePrefs(){
 const prefs=JSON.stringify(s12Prefs),achievements=JSON.stringify(s12Achievements);
 const changed=stateGet('studentDiary.stage12.preferences')!==prefs||stateGet('studentDiary.stage12.achievements')!==achievements;
 stateSet('studentDiary.stage12.preferences',prefs);stateSet('studentDiary.stage12.achievements',achievements);
 if(changed&&typeof s12QueueSync==='function')s12QueueSync();
}

/* Safe-delete bin: records removed from the diary stay recoverable for a while. */
const TRASH_KEY='studentDiary.trash';
const TRASH_LIMIT=100;
const TRASH_TYPES=['event','task','grade','goal','note'];

function normalizeTrash(raw){
 const out=[],seen=new Set();
 for(const entry of Array.isArray(raw)?raw:[]){
  if(!entry||typeof entry!=='object'||!TRASH_TYPES.includes(entry.type)||!entry.data||typeof entry.data!=='object')continue;
  let id=String(entry.id||'').trim().slice(0,80);
  if(!id||seen.has(id))id='trash-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
  while(seen.has(id))id+='-'+Math.random().toString(36).slice(2,4);
  seen.add(id);
  const deleted=new Date(entry.deletedAt);
  out.push({id,type:entry.type,label:String(entry.label||'Запись').slice(0,160),deletedAt:Number.isNaN(deleted.getTime())?new Date().toISOString():deleted.toISOString(),data:JSON.parse(JSON.stringify(entry.data))});
  if(out.length>=TRASH_LIMIT)break;
 }
 return out;
}

let trash=[];
try{trash=normalizeTrash(JSON.parse(localStorage.getItem(TRASH_KEY)||'[]'));}catch{trash=[];}

function trashSaveLocal(){try{stateSet(TRASH_KEY,JSON.stringify(trash));}catch{}}

function persistTrash(){
 trash=normalizeTrash(trash);
 trashSaveLocal();
 if(typeof s12QueueSync==='function')s12QueueSync();
 if(typeof s8ScheduleSnapshot==='function')s8ScheduleSnapshot();
}

function trashAdd(type,item){
 if(!item||!TRASH_TYPES.includes(type))return null;
 const entry={id:'trash-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),type,label:String(item.title||item.subject||'Запись').slice(0,160),deletedAt:new Date().toISOString(),data:JSON.parse(JSON.stringify(item))};
 trash.unshift(entry);
 trash=trash.slice(0,TRASH_LIMIT);
 persistTrash();
 return entry;
}

function trashRemove(id){trash=trash.filter(entry=>String(entry.id)!==String(id));persistTrash();}

function trashClear(){trash=[];persistTrash();}
