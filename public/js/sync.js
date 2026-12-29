'use strict';

/* Student Diary Pro — Synchronization: local backups, cloud revisions, multi-tab locking and push. */

function exportData(){const data={version:7,exportedAt:new Date().toISOString(),events,tasks,timetableSlots,semesterGoals,studentProfile,grades,stage12Preferences:s12Prefs,stage12Achievements:s12Achievements,aiCenter:aiCenter,trash:trash,notes:notes,focus:focusData};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='student-diary-backup.json';a.click();URL.revokeObjectURL(url);log('Экспорт','Резервная копия');toast('Резервная копия скачана');}

function importData(file){if(!file)return;const reader=new FileReader();reader.onload=()=>{try{const parsed=JSON.parse(reader.result),items=Array.isArray(parsed)?parsed:parsed.events;if(!Array.isArray(items))throw new Error('В файле нет списка записей');const valid=items.filter(e=>e&&String(e.title||'').trim()&&TYPES.includes(e.type)&&!Number.isNaN(new Date(e.date).getTime()));if(!valid.length)throw new Error('Не найдено корректных записей');if(!confirm(`Импортировать ${valid.length} записей? Существующие записи сохранятся.`))return;let id=Math.max(0,...events.map(e=>Number(e.id)||0));valid.forEach(e=>events.push({id:++id,title:String(e.title).trim(),type:e.type,date:new Date(e.date).toISOString(),desc:String(e.desc||'')}));if(!Array.isArray(parsed)){if(Array.isArray(parsed.tasks))tasks=parsed.tasks.filter(x=>x&&x.title&&['todo','doing','done'].includes(x.status));if(Array.isArray(parsed.timetableSlots))timetableSlots=parsed.timetableSlots.filter(x=>x&&x.title);if(Array.isArray(parsed.semesterGoals))semesterGoals=parsed.semesterGoals.filter(x=>x&&x.title);if(parsed.studentProfile&&typeof parsed.studentProfile==='object')studentProfile=parsed.studentProfile;if(Array.isArray(parsed.grades))grades=parsed.grades.filter(g=>g&&g.subject&&Number(g.score)>=1&&Number(g.score)<=5);if(parsed.stage12Preferences&&typeof parsed.stage12Preferences==='object')s12Prefs={...parsed.stage12Preferences};if(parsed.stage12Achievements&&typeof parsed.stage12Achievements==='object')s12Achievements={...parsed.stage12Achievements};if(parsed.aiCenter)aiCenter=aiNormalizeCenter(parsed.aiCenter);if(Array.isArray(parsed.trash))trash=normalizeTrash(parsed.trash);if(Array.isArray(parsed.notes))notes=notesNormalize(parsed.notes);if(parsed.focus)focusData=normalizeFocus(parsed.focus);s12SavePrefs();aiSaveLocal();trashSaveLocal();notesSaveLocal();focusSaveLocal();persistStage4();}persist();log('Импорт',`${valid.length} записей`);renderAll();toast(`Импортировано: ${valid.length}`);}catch(err){toast(err.message||'Не удалось прочитать файл','error');}finally{const input=$('importFile');if(input)input.value='';}};reader.readAsText(file);}

$('exportBtn').addEventListener('click',exportData);

$('importBtn').addEventListener('click',()=>$('s8ImportFile').click());

const S8_BACKUP_KEY='studentDiary.stage8.backup';

const S8_META_KEY='studentDiary.stage8.meta';

let s8SaveTimer=null;

function s8Payload(){
 return {format:'StudentDiaryPro',version:7,exportedAt:new Date().toISOString(),
 events,tasks,timetableSlots,semesterGoals,studentProfile,grades,logs:logs.slice(0,200),preferences:s12Prefs,achievements:s12Achievements,aiCenter:aiCenter,trash:trash,notes:notes,focus:focusData};
}

function s8Size(value){return new Blob([value]).size;}

function s8FormatBytes(n){if(n<1024)return `${n} Б`;if(n<1048576)return `${(n/1024).toFixed(1)} КБ`;return `${(n/1048576).toFixed(2)} МБ`;}

function s8Refresh(){
 if(!$('s8Events'))return;
 $('s8Events').textContent=events.length;
 $('s8Tasks').textContent=tasks.length;
 $('s8Grades').textContent=grades.length;
 let bytes=0;try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(activeStoragePrefix?!k.startsWith(activeStoragePrefix):k.startsWith('studentDiary.account.'))continue;bytes+=s8Size(k)+s8Size(localStorage.getItem(k)||'');}}catch{}
 const status=$('s8SaveStatus');if(status)status.textContent=`Автосохранение включено · примерно ${s8FormatBytes(bytes)} в хранилище браузера.`;
 let meta=null;try{meta=JSON.parse(stateGet(S8_META_KEY)||'null');}catch{}
 $('s8BackupTime').textContent=meta?.time?`${new Date(meta.time).toLocaleString('ru-RU')} · ${meta.size||''}`:'Пока не создана';
 $('s8Restore').disabled=!stateGet(S8_BACKUP_KEY);
 if(typeof reliabilityRender==='function')reliabilityRender();
}

function s8Snapshot(silent=false){
 try{
  const payload=s8Payload(),json=JSON.stringify(payload);
  stateSet(S8_BACKUP_KEY,json);
  stateSet(S8_META_KEY,JSON.stringify({time:new Date().toISOString(),size:s8FormatBytes(s8Size(json))}));
  s8Refresh();if(!silent)toast('Локальная резервная копия создана');
 }catch(e){if(!silent)toast('Не удалось создать копию: недостаточно места в браузере','error');}
}

function s8ScheduleSnapshot(){
 clearTimeout(s8SaveTimer);
 s8SaveTimer=setTimeout(()=>s8Snapshot(true),1800);
}

function s8Download(){
 const payload=s8Payload();
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=`student-diary-${new Date().toISOString().slice(0,10)}.json`;
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 log('Экспорт','Полная резервная копия без API-ключа');toast('Файл резервной копии скачан');
}

function s8Restore(options){
  let data;try{data=JSON.parse(stateGet(S8_BACKUP_KEY)||'null');}catch{}
 if(!data||data.format!=='StudentDiaryPro'||!Array.isArray(data.events)){toast('Резервная копия повреждена или не распознана','error');return;}
 if(options!==true&&!confirm(`Восстановить копию от ${new Date(data.exportedAt).toLocaleString('ru-RU')}? Текущие данные будут заменены.`))return;
 events=data.events.filter(e=>e&&e.title&&TYPES.includes(e.type)&&!Number.isNaN(new Date(e.date).getTime()));
 tasks=Array.isArray(data.tasks)?data.tasks.filter(x=>x&&x.title&&['todo','doing','done'].includes(x.status)):[];
 timetableSlots=Array.isArray(data.timetableSlots)?data.timetableSlots.filter(x=>x&&x.title):[];
 semesterGoals=Array.isArray(data.semesterGoals)?data.semesterGoals.filter(x=>x&&x.title):[];
 studentProfile=data.studentProfile&&typeof data.studentProfile==='object'?data.studentProfile:{};
 grades=Array.isArray(data.grades)?data.grades.filter(g=>g&&g.subject&&Number(g.score)>=1&&Number(g.score)<=5):[];
 logs=Array.isArray(data.logs)?data.logs.slice(0,200):[];
 const restoredPrefs=data.preferences&&typeof data.preferences==='object'?data.preferences:data.stage12Preferences;
 const restoredAchievements=data.achievements&&typeof data.achievements==='object'?data.achievements:data.stage12Achievements;
 s12Prefs=restoredPrefs&&typeof restoredPrefs==='object'?{...restoredPrefs}:{};
 s12Achievements=restoredAchievements&&typeof restoredAchievements==='object'?{...restoredAchievements}:{};
 aiCenter=data.aiCenter?aiNormalizeCenter(data.aiCenter):aiNormalizeCenter(null);
 trash=Array.isArray(data.trash)?normalizeTrash(data.trash):[];
 notes=Array.isArray(data.notes)?notesNormalize(data.notes):[];
 focusData=data.focus?normalizeFocus(data.focus):normalizeFocus(null);
 s12SavePrefs();aiSaveLocal();trashSaveLocal();notesSaveLocal();focusSaveLocal();
 persist();persistStage4();persistLogs();renderProfile();renderAll();s8Refresh();
 log('Восстановление','Локальная резервная копия');toast('Данные восстановлены');
}

function s8Import(file){
 if(!file)return;const reader=new FileReader();
 reader.onload=()=>{
  try{
   const data=JSON.parse(reader.result);
   if(Array.isArray(data)){importData(file);return;}
   if(!data||!Array.isArray(data.events))throw new Error('В файле не найдены данные ежедневника.');
   if(!confirm('Импортировать эту резервную копию? Текущие записи, задачи, оценки, заметки, Focus Mode, корзина и настройки будут заменены.'))return;
   const safe={...data,format:'StudentDiaryPro'};
    stateSet(S8_BACKUP_KEY,JSON.stringify(safe));
    stateSet(S8_META_KEY,JSON.stringify({time:new Date().toISOString(),size:s8FormatBytes(s8Size(JSON.stringify(safe)))}));
   s8Restore(true);
  }catch(e){toast(e.message||'Не удалось прочитать файл','error');}
  finally{const input=$('s8ImportFile');if(input)input.value='';}
 };
 reader.readAsText(file);
}

$('s8Snapshot').addEventListener('click',()=>s8Snapshot(false));

$('s8Export').addEventListener('click',s8Download);

$('s8Restore').addEventListener('click',s8Restore);

$('s8Import').addEventListener('click',()=>$('s8ImportFile').click());

$('s8ImportFile').addEventListener('change',e=>{const file=e.target.files?.[0];if(file)s8Import(file);});

$('s8DeleteBackup').addEventListener('click',()=>{
  if(!stateGet(S8_BACKUP_KEY)){toast('Резервной копии пока нет');return;}
 if(!confirm('Удалить локальную резервную копию? Основные данные ежедневника останутся.'))return;
 stateRemove(S8_BACKUP_KEY);stateRemove(S8_META_KEY);s8Refresh();toast('Резервная копия удалена');
});

$('s8Profile').addEventListener('click',()=>{document.querySelector('[data-jump="profileSection"]').click();});

const S9_API='/api';

let s9User=null,s9Mode='login',s9SyncBusy=false,s9ApplyingRemote=false,s9SyncPromise=null,s9SyncPending=false,s9SyncGeneration=0,s9SharedStorageTimer=null,s9EmailConfigured=false,s9SessionRefreshSeq=0;

function s9Msg(message,type=''){const el=$('s9Message');if(!el)return;el.textContent=message;el.className='s9-message'+(type?' '+type:'');}

function s9SetServer(ok,detail){
 const dot=$('s9Dot');if(dot)dot.classList.toggle('online',!!ok);
 if($('s9ServerStatus'))$('s9ServerStatus').textContent=ok?'Сервер доступен':'Сервер недоступен';
 if($('s9ServerDetail'))$('s9ServerDetail').textContent=detail||'';
}

function s9SyncLabel(message){const el=$('s12SyncStatus');if(el)el.textContent=message;}

function s9Clone(value){return value===undefined?undefined:JSON.parse(JSON.stringify(value));}

function s9Stable(value){
 if(Array.isArray(value))return '['+value.map(v=>s9Stable(v)).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+s9Stable(value[k])).join(',')+'}';
 return JSON.stringify(value)??'null';
}

function s9Equal(a,b){return s9Stable(a)===s9Stable(b);}

function s9HasValues(value){return !!value&&typeof value==='object'&&Object.keys(value).length>0;}

async function s9Request(path,options={}){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),12000);
 let response;
 try {
  response=await fetch(S9_API+path,{...options,signal:controller.signal,credentials:'same-origin',headers:{'Content-Type':'application/json',...(options.headers||{})}});
 } catch(error) {
  if(error.name==='AbortError')throw new Error('Сервер не ответил за 12 секунд. Проверьте подключение и попробуйте ещё раз.');
  throw error;
 } finally { clearTimeout(timeout); }
 let body={};try{body=await response.json();}catch{}
 if(!response.ok){const error=new Error(body.error||`Ошибка сервера (${response.status})`);error.status=response.status;error.code=body.code;error.body=body;throw error;}
 return body;
}

function s9Payload(){
 return s9Clone({events,tasks,timetableSlots,semesterGoals,studentProfile,grades,logs:logs.slice(0,200),preferences:s12Prefs,achievements:s12Achievements,aiCenter:aiCenter,trash:trash,notes:notes,focus:focusData});
}

function s9ValidatePayload(data){
 if(!data||typeof data!=='object'||!Array.isArray(data.events))throw new Error('Сервер вернул некорректные данные.');
 return {
  events:data.events.filter(e=>e&&e.title&&TYPES.includes(e.type)&&!Number.isNaN(new Date(e.date).getTime())),
  tasks:Array.isArray(data.tasks)?data.tasks.filter(x=>x&&x.title&&['todo','doing','done'].includes(x.status)):[],
  timetableSlots:Array.isArray(data.timetableSlots)?data.timetableSlots.filter(x=>x&&x.title):[],
  semesterGoals:Array.isArray(data.semesterGoals)?data.semesterGoals.filter(x=>x&&x.title):[],
  studentProfile:data.studentProfile&&typeof data.studentProfile==='object'?data.studentProfile:{},
  grades:Array.isArray(data.grades)?data.grades.filter(g=>g&&g.subject&&Number(g.score)>=1&&Number(g.score)<=5):[],
  logs:Array.isArray(data.logs)?data.logs.slice(0,200):[], preferences:data.preferences&&typeof data.preferences==='object'?data.preferences:{}, achievements:data.achievements&&typeof data.achievements==='object'?data.achievements:{},
  aiCenter:aiNormalizeCenter(data.aiCenter), trash:normalizeTrash(data.trash), notes:notesNormalize(data.notes), focus:normalizeFocus(data.focus)
 };
}

function s9EmptyPayload(){return s9ValidatePayload({events:[]});}

function s9HasMeaningfulData(data){
 return ['events','tasks','timetableSlots','semesterGoals','grades','logs','trash','notes'].some(k=>Array.isArray(data[k])&&data[k].length>0)||s9HasValues(data.studentProfile)||s9HasValues(data.preferences)||s9HasValues(data.achievements)||(typeof aiHasMeaningfulData==='function'&&aiHasMeaningfulData(data.aiCenter))||(typeof focusHasMeaningfulData==='function'&&focusHasMeaningfulData(data.focus));
}

function s9AccountPrefix(user){return `studentDiary.account.${user.id}.`;}

function s9RawJson(key,fallback){try{const value=JSON.parse(localStorage.getItem(activeStoragePrefix+key));return value??fallback;}catch{return fallback;}}

function s9ReadWorkspace(){
 return s9ValidatePayload({
  events:s9RawJson('studentDiary.events',[]),tasks:s9RawJson(STAGE4.tasksKey,[]),timetableSlots:s9RawJson(STAGE4.slotsKey,[]),semesterGoals:s9RawJson(STAGE4.goalsKey,[]),
  studentProfile:s9RawJson(STAGE4.profileKey,{}),grades:s9RawJson(STAGE4.gradesKey,[]),logs:s9RawJson('studentDiary.logs',[]),
  preferences:s9RawJson('studentDiary.stage12.preferences',{}),achievements:s9RawJson('studentDiary.stage12.achievements',{}),aiCenter:s9RawJson('studentDiary.aiCenter',null),trash:s9RawJson('studentDiary.trash',[]),notes:s9RawJson('studentDiary.notes',[]),focus:s9RawJson('studentDiary.focus',null)
 });
}

function s9ReadSettings(){const saved=s9RawJson('studentDiary.settings',{apiKey:'',model:'gpt-4o-mini'});return {apiKey:String(saved?.apiKey||''),model:saved?.model==='gpt-4o'?'gpt-4o':'gpt-4o-mini'};}

function s9SetMemory(data){
 const clean=s9ValidatePayload(data);
 events=s9Clone(clean.events);tasks=s9Clone(clean.tasks);timetableSlots=s9Clone(clean.timetableSlots);semesterGoals=s9Clone(clean.semesterGoals);studentProfile=s9Clone(clean.studentProfile);grades=s9Clone(clean.grades);logs=s9Clone(clean.logs);
 s12Prefs=s9Clone(clean.preferences);s12Achievements=s9Clone(clean.achievements);
 aiCenter=s9Clone(clean.aiCenter);
 trash=normalizeTrash(clean.trash);
 notes=notesNormalize(clean.notes);
 focusData=normalizeFocus(clean.focus);
 if(typeof aiSaveLocal==='function')aiSaveLocal();
 if(typeof trashSaveLocal==='function')trashSaveLocal();
 if(typeof notesSaveLocal==='function')notesSaveLocal();
 if(typeof focusSaveLocal==='function')focusSaveLocal();
}

function s9WriteCurrentRaw(){
 stateSet('studentDiary.events',JSON.stringify(events));stateSet('studentDiary.logs',JSON.stringify(logs));stateSet('studentDiary.settings',JSON.stringify(settings));
 stateSet(STAGE4.tasksKey,JSON.stringify(tasks));stateSet(STAGE4.slotsKey,JSON.stringify(timetableSlots));stateSet(STAGE4.goalsKey,JSON.stringify(semesterGoals));stateSet(STAGE4.profileKey,JSON.stringify(studentProfile));stateSet(STAGE4.gradesKey,JSON.stringify(grades));
 stateSet('studentDiary.stage12.preferences',JSON.stringify(s12Prefs));stateSet('studentDiary.stage12.achievements',JSON.stringify(s12Achievements));
 stateSet('studentDiary.aiCenter',JSON.stringify(aiCenter));
 stateSet('studentDiary.trash',JSON.stringify(trash));
 stateSet('studentDiary.notes',JSON.stringify(notes));
 stateSet('studentDiary.focus',JSON.stringify(focusData));
}

function s9HasWorkspaceCache(){return localStorage.getItem(activeStoragePrefix+'studentDiary.events')!==null||localStorage.getItem(activeStoragePrefix+'sync.meta')!==null;}

function s9LoadMeta(){try{const value=JSON.parse(stateGet('sync.meta')||'null');return value&&Number.isInteger(value.revision)&&value.revision>=0?value:null;}catch{return null;}}

function s9SaveMeta(meta){stateSet('sync.meta',JSON.stringify(meta));}

function s9ApplyPayload(data){
 const clean=s9ValidatePayload(data);
 s9ApplyingRemote=true;
 try{
  s9SetMemory(clean);s12SavePrefs();
  persist();persistStage4();persistLogs();
  try{renderProfile();}catch{}
  renderAll();
  if(typeof aiRender==='function')aiRender();
  if(typeof s6ReloadState==='function')s6ReloadState();
  if(typeof s8Refresh==='function')s8Refresh();
  if(typeof s8Snapshot==='function')s8Snapshot(true);
 }finally{s9ApplyingRemote=false;}
}

function s9MergeEntityArrays(base,local,remote){
 const mapOf=list=>{const m=new Map();(Array.isArray(list)?list:[]).forEach(item=>{if(item&&typeof item==='object')m.set(String(item.id),item);});return m;};
 const bm=mapOf(base),lm=mapOf(local),rm=mapOf(remote),result=[],conflicts=[],used=new Set();
 let nextId=Math.max(0,...Array.from(lm.values(),v=>Number(v.id)||0),...Array.from(rm.values(),v=>Number(v.id)||0))+1;
 const push=value=>{used.add(String(value.id));result.push(s9Clone(value));};
 for(const [key,lv] of lm){
  const bv=bm.get(key),rv=rm.get(key);
  if(bv){
   if(!rv){if(!s9Equal(lv,bv)){push(lv);conflicts.push({kind:'delete-edit',id:key,kept:'local'});}}
   else if(s9Equal(lv,rv))push(lv);
   else if(s9Equal(lv,bv))push(rv);
   else if(s9Equal(rv,bv))push(lv);
   else{push(lv);conflicts.push({kind:'edit-edit',id:key,kept:'local'});}
  }else if(!rv||s9Equal(lv,rv))push(lv);
  else{push(lv);const copy=s9Clone(rv);copy.id=nextId++;push(copy);conflicts.push({kind:'id-collision',id:key,kept:'both'});}
 }
 for(const [key,rv] of rm){
  if(lm.has(key))continue;
  const bv=bm.get(key);
  if(bv){
   if(!s9Equal(rv,bv)){let value=rv;if(used.has(String(value.id))){value=s9Clone(rv);value.id=nextId++;}push(value);conflicts.push({kind:'delete-edit',id:key,kept:'remote'});}
  }else{let value=rv;if(used.has(String(value.id))){value=s9Clone(rv);value.id=nextId++;}push(value);}
 }
 return {items:result,conflicts};
}

function s9MergeLogs(base,local,remote){
 const clean=list=>Array.isArray(list)?list:[],key=v=>s9Stable(v),b=new Set(clean(base).map(key)),lm=new Map(clean(local).map(v=>[key(v),v])),rm=new Map(clean(remote).map(v=>[key(v),v])),out=[];
 for(const [k,v] of lm){if(!b.has(k)||rm.has(k))out.push(s9Clone(v));}
 for(const [k,v] of rm){if(!b.has(k)&&!lm.has(k))out.push(s9Clone(v));}
 return out.sort((a,b)=>new Date(b.time||0)-new Date(a.time||0)).slice(0,200);
}

function s9MergeObjects(base,local,remote){
 const clean=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{},b=clean(base),l=clean(local),r=clean(remote),out={};
 for(const k of new Set([...Object.keys(l),...Object.keys(r),...Object.keys(b)])){
  const lv=l[k],rv=r[k],bv=b[k];let value;
  if(s9Equal(lv,rv))value=lv;
  else if(s9Equal(lv,bv))value=rv;
  else if(s9Equal(rv,bv))value=lv;
  else value=lv;
  if(value!==undefined)out[k]=s9Clone(value);
 }
 return out;
}

function s9MergePayloads(base,local,remote){
 const b=s9ValidatePayload(base),l=s9ValidatePayload(local),r=s9ValidatePayload(remote),conflicts=[],data={};
 for(const key of ['events','tasks','timetableSlots','semesterGoals','grades']){
  const merged=s9MergeEntityArrays(b[key],l[key],r[key]);data[key]=merged.items;conflicts.push(...merged.conflicts.map(c=>({...c,collection:key})));
 }
 data.logs=s9MergeLogs(b.logs,l.logs,r.logs);
 for(const key of ['studentProfile','preferences','achievements'])data[key]=s9MergeObjects(b[key],l[key],r[key]);
 data.aiCenter=s9MergeAiCenter(b.aiCenter,l.aiCenter,r.aiCenter);
 const trashMerge=s9MergeEntityArrays(b.trash,l.trash,r.trash);data.trash=trashMerge.items;conflicts.push(...trashMerge.conflicts.map(c=>({...c,collection:'trash'})));
 const notesMerge=s9MergeEntityArrays(b.notes,l.notes,r.notes);data.notes=notesMerge.items;conflicts.push(...notesMerge.conflicts.map(c=>({...c,collection:'notes'})));
 data.focus=s9MergeFocus(b.focus,l.focus,r.focus);
 return {data:s9ValidatePayload(data),conflicts};
}

function s9MergeAiCenter(base,local,remote){
 const b=aiNormalizeCenter(base),l=aiNormalizeCenter(local),r=aiNormalizeCenter(remote);
 const plan=s9MergeEntityArrays(b.plan,l.plan,r.plan).items;
 const settings=s9MergeObjects(b.settings,l.settings,r.settings);
 const baseSet=new Set(b.dismissed),localSet=new Set(l.dismissed),out=new Set(r.dismissed);
 for(const id of localSet)if(!baseSet.has(id))out.add(id);
 for(const id of baseSet)if(!localSet.has(id))out.delete(id);
 const timestamps=[b.updatedAt,l.updatedAt,r.updatedAt].filter(Boolean).sort();
 return aiNormalizeCenter({version:1,settings,plan,dismissed:Array.from(out),updatedAt:timestamps[timestamps.length-1]||null});
}

function s9MergeFocus(base,local,remote){
 const b=normalizeFocus(base),l=normalizeFocus(local),r=normalizeFocus(remote);
 const settings=s9MergeObjects(b.settings,l.settings,r.settings);
 const history=s9MergeEntityArrays(b.history,l.history,r.history).items;
 const timestamps=[b.updatedAt,l.updatedAt,r.updatedAt].filter(Boolean).sort();
 return normalizeFocus({version:1,settings,history,updatedAt:timestamps[timestamps.length-1]||null});
}

function s9ApplyRemote(data,revision,updatedAt,metaBase=null){
 const clean=s9ValidatePayload(data);
 s9ApplyPayload(clean);
 const finalPayload=s9Payload();
 const base=metaBase?s9ValidatePayload(metaBase):clean;
 s9SaveMeta({revision,updatedAt:updatedAt||null,base:s9Clone(base)});
 // Local rendering may derive new achievements; send them on the next revision.
 if(!s9Equal(finalPayload,base))s12QueueSync();
}

function s9RefreshFromSharedStorage(){
 if(!s9User||!s9HasWorkspaceCache())return false;
 const stored=s9ReadWorkspace();
 if(s9Equal(stored,s9Payload()))return false;
 s9ApplyingRemote=true;
 try{
  s9SetMemory(stored);settings=s9ReadSettings();
  try{renderProfile();}catch{}
  renderAll();
  if(typeof s6ReloadState==='function')s6ReloadState();
  if(typeof s8Refresh==='function')s8Refresh();
 }finally{s9ApplyingRemote=false;}
 return true;
}

function s9CheckSyncOwner(remote,user){
 if(remote&&remote.userId!==undefined&&Number(remote.userId)!==Number(user.id)){
  const error=new Error('Сессия аккаунта изменилась в другой вкладке. Обновляем страницу.');
  error.code='ACCOUNT_MISMATCH';throw error;
 }
}

async function s9PerformSync(reason,generation){
 const user=s9User;if(!user)return {ok:false,error:'Сначала войдите в аккаунт.'};
 const stale=()=>generation!==s9SyncGeneration||s9User!==user;
 let lastConflicts=[];
 for(let attempt=0;attempt<4;attempt++){
  if(stale())return {ok:false,cancelled:true};
  s9RefreshFromSharedStorage();
  if(stale())return {ok:false,cancelled:true};
  let meta=s9LoadMeta();
  if(!meta&&s9HasWorkspaceCache())meta={revision:0,updatedAt:null,base:s9EmptyPayload()};
  if(!meta){
   const remote=await s9Request('/sync',{method:'GET',headers:{}});if(stale())return {ok:false,cancelled:true};
   s9CheckSyncOwner(remote,user);
   if(remote.data){
    const remoteClean=s9ValidatePayload(remote.data),local=s9Payload();
    if(s9HasMeaningfulData(local)&&!s9Equal(local,remoteClean)){
     const merged=s9MergePayloads(s9EmptyPayload(),local,remoteClean);lastConflicts=merged.conflicts;
     let saved;
     try{saved=await s9Request('/sync',{method:'PUT',body:JSON.stringify({userId:user.id,data:merged.data,baseRevision:remote.revision})});}
     catch(error){if(error.code==='SYNC_CONFLICT'||error.status===409)continue;throw error;}
     if(stale())return {ok:false,cancelled:true};
     s9RefreshFromSharedStorage();
     const current=s9Payload();
     if(!s9Equal(current,local)){
      const combined=s9MergePayloads(local,current,merged.data).data;
      s9ApplyRemote(combined,saved.revision,saved.updatedAt,merged.data);
      s9SyncLabel('Изменения объединены с облаком · '+new Date().toLocaleTimeString('ru-RU'));
      return {ok:true,merged:true,queued:true,conflicts:lastConflicts.length};
     }
     s9ApplyRemote(merged.data,saved.revision,saved.updatedAt);
     s9SyncLabel('Изменения объединены с облаком · '+new Date().toLocaleTimeString('ru-RU'));
     return {ok:true,merged:true,conflicts:lastConflicts.length};
    }
    s9ApplyRemote(remoteClean,remote.revision,remote.updatedAt);
    s9SyncLabel('Данные загружены из облака · '+new Date().toLocaleTimeString('ru-RU'));
    return {ok:true,pulled:true,conflicts:0};
   }
   meta={revision:0,updatedAt:null,base:s9EmptyPayload()};s9SaveMeta(meta);
  }
  let local=s9Payload();
  const base=s9ValidatePayload(meta.base||s9EmptyPayload());
  const dirty=!s9Equal(local,base);
  const remote=await s9Request('/sync',{method:'GET',headers:{}});if(stale())return {ok:false,cancelled:true};
  s9CheckSyncOwner(remote,user);
  s9RefreshFromSharedStorage();
  if(!s9Equal(s9Payload(),local))continue;
  const remoteRevision=Number.isInteger(remote.revision)?remote.revision:0;
  if(!remote.data){
   if(s9HasMeaningfulData(local)){
    s9SyncLabel('Синхронизация с облаком…');
    let saved;
    try{saved=await s9Request('/sync',{method:'PUT',body:JSON.stringify({userId:user.id,data:local,baseRevision:remoteRevision})});}
    catch(error){if(error.code==='SYNC_CONFLICT'||error.status===409)continue;throw error;}
    if(stale())return {ok:false,cancelled:true};
    s9RefreshFromSharedStorage();
    s9SaveMeta({revision:saved.revision,updatedAt:saved.updatedAt,base:s9Clone(local)});
    s9SyncLabel('Все изменения сохранены в облаке · '+new Date().toLocaleTimeString('ru-RU'));
    if(!s9Equal(s9Payload(),local))s12QueueSync();
    return {ok:true,pushed:true,conflicts:0};
   }
   s9SaveMeta({revision:remoteRevision,updatedAt:remote.updatedAt||null,base:s9EmptyPayload()});
   s9SyncLabel('Облако синхронизировано · '+new Date().toLocaleTimeString('ru-RU'));
   return {ok:true,empty:true,conflicts:0};
  }
  const remoteClean=s9ValidatePayload(remote.data);
  if(remoteRevision===meta.revision){
   if(!dirty){s9SyncLabel('Все изменения сохранены в облаке · '+new Date().toLocaleTimeString('ru-RU'));return {ok:true,clean:true,conflicts:lastConflicts.length};}
   s9SyncLabel('Сохранение изменений в облаке…');
   let saved;
   try{saved=await s9Request('/sync',{method:'PUT',body:JSON.stringify({userId:user.id,data:local,baseRevision:meta.revision})});}
   catch(error){if(error.code==='SYNC_CONFLICT'||error.status===409)continue;throw error;}
   if(stale())return {ok:false,cancelled:true};
   s9RefreshFromSharedStorage();
   s9SaveMeta({revision:saved.revision,updatedAt:saved.updatedAt,base:s9Clone(local)});
   s9SyncLabel((lastConflicts.length?'Изменения объединены и сохранены · ':'Все изменения сохранены в облаке · ')+new Date().toLocaleTimeString('ru-RU'));
   if(!s9Equal(s9Payload(),local))s12QueueSync();
   return {ok:true,pushed:true,merged:lastConflicts.length>0,conflicts:lastConflicts.length};
  }
  if(!dirty){
   s9ApplyRemote(remoteClean,remoteRevision,remote.updatedAt);
   s9SyncLabel('Получены новые данные из облака · '+new Date().toLocaleTimeString('ru-RU'));
   return {ok:true,pulled:true,conflicts:0};
  }
  const merged=s9MergePayloads(base,local,remoteClean);lastConflicts=merged.conflicts;
  s9SyncLabel('Объединение изменений с других устройств…');
  let saved;
  try{saved=await s9Request('/sync',{method:'PUT',body:JSON.stringify({userId:user.id,data:merged.data,baseRevision:remoteRevision})});}
  catch(error){if(error.code==='SYNC_CONFLICT'||error.status===409)continue;throw error;}
  if(stale())return {ok:false,cancelled:true};
  s9RefreshFromSharedStorage();
  const currentAfterMerge=s9Payload();
  if(!s9Equal(currentAfterMerge,local)){
   const combined=s9MergePayloads(local,currentAfterMerge,merged.data).data;
   s9ApplyRemote(combined,saved.revision,saved.updatedAt,merged.data);
   s9SyncLabel('Изменения объединены с других устройств · '+new Date().toLocaleTimeString('ru-RU'));
   return {ok:true,pushed:true,merged:true,queued:true,conflicts:lastConflicts.length};
  }
  s9ApplyRemote(merged.data,saved.revision,saved.updatedAt);
  s9SyncLabel((lastConflicts.length?`Изменения объединены (конфликтов: ${lastConflicts.length}) · `:'Изменения с разных устройств объединены · ')+new Date().toLocaleTimeString('ru-RU'));
  return {ok:true,pushed:true,merged:true,conflicts:lastConflicts.length};
 }
 return {ok:false,error:'Не удалось синхронизировать данные: они часто меняются. Повторите попытку.'};
}

function s9ActivateWorkspace(user,options={}){
 const targetPrefix=user?s9AccountPrefix(user):'';
 if(targetPrefix===activeStoragePrefix&&(user?.id||null)===(s9User?.id||null)&&!options.force)return;
 const previousUser=s9User;
 if(activeStoragePrefix!==targetPrefix)s9WriteCurrentRaw();
 clearTimeout(s12SyncTimer);s12SyncTimer=null;s9SyncGeneration++;s9SyncPending=false;s9SyncBusy=false;s9SyncPromise=null;s9User=user||null;
 if(typeof notesOnAuth==='function')notesOnAuth();
 if(user){
  activeStoragePrefix=targetPrefix;
  s9ApplyingRemote=true;
  try{
   if(options.seed){s9SetMemory(options.seed);s9WriteCurrentRaw();s9SaveMeta({revision:0,updatedAt:null,base:null});}
   else if(s9HasWorkspaceCache()){s9SetMemory(s9ReadWorkspace());settings=s9ReadSettings();}
   else{s9SetMemory(s9EmptyPayload());settings=s9ReadSettings();}
   try{renderProfile();}catch{}
   renderAll();
   if(typeof s6ReloadState==='function')s6ReloadState();
   if(typeof s8Refresh==='function')s8Refresh();
  }finally{s9ApplyingRemote=false;}
 }else{
  activeStoragePrefix='';
  s9SetMemory(s9ReadWorkspace());settings=s9ReadSettings();
  try{renderProfile();}catch{}
  renderAll();
  if(typeof s6ReloadState==='function')s6ReloadState();
  if(typeof s8Refresh==='function')s8Refresh();
 }
 if(previousUser&&previousUser.id!==user?.id&&typeof s12DetachPushForLogout==='function')Promise.resolve(s12DetachPushForLogout()).catch(()=>{});
 if(typeof focusOnAuth==='function')focusOnAuth();
 if(typeof s8Snapshot==='function'){try{s8Snapshot(true);}catch{}}
 if(typeof taOnAccountChange==='function')taOnAccountChange();
}

async function s9RefreshSession(){
 const refreshSeq=++s9SessionRefreshSeq;
 try{
  const result=await s9Request('/auth/me',{method:'GET',headers:{}});
  if(refreshSeq!==s9SessionRefreshSeq)return;
  s9EmailConfigured=Boolean(result.emailConfigured);
  const user=result.user||null;
  if(user){s9ActivateWorkspace(user);s9RenderAuth();}
  else{s9User=null;s9RenderAuth();}
  s9SetServer(true,'API отвечает · сессия проверена');
  if(s9User){s9Msg(`Вы вошли как ${s9User.email}. Загружаем облачные данные…`,'ok');s12SyncNow('session');}
  else s9Msg('Вы не вошли в аккаунт. Локальный дневник продолжает работать.');
 }catch(e){
  if(refreshSeq!==s9SessionRefreshSeq)return;
  if(e.status===401){
   if(activeStoragePrefix||s9User)s9ActivateWorkspace(null);else{s9User=null;s9RenderAuth();}
   s9SetServer(true,'API отвечает · требуется вход');s9Msg('Вы не вошли в аккаунт. Локальный дневник продолжает работать.');
  }
  else{s9SetServer(false,e.message==='Failed to fetch'?'Запустите backend и откройте приложение через его адрес.':e.message);s9Msg('Сервер пока не подключён. Локальный дневник продолжает работать.');}
 }
}

function s9RenderAuth(){
 const inUser=!!s9User;
 $('s9LoggedOut').hidden=inUser;$('s9LoggedIn').hidden=!inUser;
 $('s9AuthTitle').textContent=inUser?'Ваш аккаунт':(s9Mode==='login'?'Вход в аккаунт':'Регистрация');
 if(s9User){$('s9UserEmail').textContent=s9User.email;$('s9Avatar').textContent=(s9User.email[0]||'U').toUpperCase();}
 $('s9Submit').textContent=s9Mode==='login'?'Войти':'Зарегистрироваться';
 $('s9ToggleMode').textContent=s9Mode==='login'?'Создать аккаунт':'Уже есть аккаунт? Войти';
 $('s9Password').autocomplete=s9Mode==='login'?'current-password':'new-password';
 if(typeof reliabilityOnAuth==='function')reliabilityOnAuth();
 else if(typeof reliabilityRenderAuth==='function')reliabilityRenderAuth();
 if(typeof focusOnAuth==='function')focusOnAuth();
}

$('s9ToggleMode').addEventListener('click',()=>{s9Mode=s9Mode==='login'?'register':'login';s9RenderAuth();s9Msg(s9Mode==='register'?'Используйте почту, к которой у вас есть доступ, и уникальный пароль.':'Введите данные аккаунта.');});

$('s9AuthForm').addEventListener('submit',async e=>{
 e.preventDefault();const email=$('s9Email').value.trim(),password=$('s9Password').value;
 if(password.length<10){s9Msg('Пароль должен содержать не менее 10 символов.','error');return;}
 const button=$('s9Submit');button.disabled=true;button.textContent='Подождите…';
 try{
  const registering=s9Mode==='register',seed=registering?s9Payload():null;
  const result=await s9Request(registering?'/auth/register':'/auth/login',{method:'POST',body:JSON.stringify({email,password})});
  $('s9Password').value='';
  s9EmailConfigured=Boolean(result.emailConfigured);
  s9ActivateWorkspace(result.user,registering?{seed,force:true}:{});
  s9Mode='login';s9RenderAuth();
  s9SetServer(true,'Защищённая сессия активна');
  s9Msg(registering?'Аккаунт создан. Синхронизируем данные…':'Вход выполнен. Синхронизируем данные…','ok');
  if(registering&&result.verificationSent)toast('Письмо для подтверждения почты отправлено');
  if(result.newDevice)toast('Вход с нового устройства. Если это не вы — завершите сессии в разделе «Надёжность».','error');
  const synced=await s12SyncNow('login');
  if(synced.ok)s9Msg(registering?'Аккаунт создан, данные сохранены в облаке.':'Вход выполнен, данные синхронизированы.','ok');
  else if(synced.error)s9Msg(synced.error,'error');
 }catch(err){s9Msg(err.message||'Не удалось выполнить запрос.','error');}
 finally{button.disabled=false;s9RenderAuth();}
});

async function s9CloudSync(mode='auto'){
 if(!s9User){s9Msg('Сначала войдите в аккаунт.','error');return {ok:false,error:'Сначала войдите в аккаунт.'};}
 const result=await s12SyncNow('manual');
 if(result.ok)s9Msg(result.merged?'Изменения с устройств объединены и сохранены в облаке.':'Синхронизация завершена: данные в облаке актуальны.','ok');
 else if(result.error)s9Msg(result.error,'error');
 return result;
}

async function s9GetCloudHistory(){
 if(!s9User)return {ok:false,error:'Сначала войдите в аккаунт.'};
 try{const result=await s9Request('/sync/history',{method:'GET',headers:{}});return {ok:true,...result};}
 catch(error){return {ok:false,error:error.message||'Не удалось загрузить историю облака.'};}
}

async function s9RestoreCloudRevision(revision){
 if(!s9User)return {ok:false,error:'Сначала войдите в аккаунт.'};
 if(s9SyncPromise){try{await s9SyncPromise;}catch{}}
 clearTimeout(s12SyncTimer);s12SyncTimer=null;s9SyncPending=false;
 try{s8Snapshot(true);}catch{}
 try{
  const result=await s9Request('/sync/restore',{method:'POST',body:JSON.stringify({revision:Number(revision)})});
  const data=s9ValidatePayload(result.data);
  s9ApplyRemote(data,result.revision,result.updatedAt,null);
  s9SyncLabel(`Облачная версия ${revision} восстановлена · ${new Date().toLocaleTimeString('ru-RU')}`);
  log('Восстановление',`Облачная версия ${revision} → ревизия ${result.revision}`);
  return {ok:true,revision:result.revision};
 }catch(error){return {ok:false,error:error.message||'Не удалось восстановить облачную версию.'};}
}

$('s9SyncNow').addEventListener('click',()=>s9CloudSync('auto'));

$('s9Logout').addEventListener('click',async()=>{
 if(!s9User)return;
 if(typeof s12FlushBeforeLogout==='function'){try{await s12FlushBeforeLogout();}catch{}}
 if(typeof s12DetachPushForLogout==='function'){try{await s12DetachPushForLogout();}catch{}}
 try{await s9Request('/auth/logout',{method:'POST',body:'{}'});}catch{}
 s9ActivateWorkspace(null);s9Mode='login';s9RenderAuth();s9Msg('Вы вышли из аккаунта. Данные аккаунта скрыты, гостевой дневник восстановлен.','ok');
});

$('s9CheckServer').addEventListener('click',async()=>{
 try{const r=await s9Request('/health',{method:'GET',headers:{}});s9SetServer(true,`Состояние: ${r.status||'OK'}`);s9Msg('Соединение с сервером установлено.','ok');}
 catch(e){s9SetServer(false,e.message);s9Msg('Не удалось подключиться к серверу.','error');}
});

let s12SyncTimer=null,s12PushSubscription=null;

function s12QueueSync(){
 if(!s9User||s9ApplyingRemote)return;
 clearTimeout(s12SyncTimer);
 $('s12SyncStatus').textContent='Есть изменения · ожидается автосинхронизация…';
 s12SyncTimer=setTimeout(()=>{s12SyncTimer=null;s12SyncNow('auto');},1800);
}

async function s12SyncNow(reason='auto'){
 if(!s9User)return {ok:false,error:'Сначала войдите в аккаунт.'};
 if(s9SyncPromise){if(reason!=='poll')s9SyncPending=true;return s9SyncPromise;}
 const generation=s9SyncGeneration,user=s9User;
 s9SyncBusy=true;
 const promise=(async()=>{
  let result;
  try{
   const run=async()=>generation===s9SyncGeneration?await s9PerformSync(reason,generation):{ok:false,cancelled:true};
   // Web Locks serialize sync of one account across tabs, so an older tab cannot overwrite a newer snapshot.
   result=navigator.locks?.request?await navigator.locks.request(`studentDiary.sync.${user.id}`,{mode:'exclusive'},run):await run();
  }
  catch(error){
   if(generation===s9SyncGeneration&&(error.code==='ACCOUNT_MISMATCH'||error.status===401)){
    s9SyncLabel('Сессия аккаунта изменилась. Восстанавливаем доступ…');
    s9Msg(error.code==='ACCOUNT_MISMATCH'?'Сессия аккаунта изменилась в другой вкладке. Переключаемся на активный аккаунт.':'Сессия истекла. Войдите снова.','error');
    result={ok:false,error:error.message||'Сессия аккаунта изменилась.',accountChanged:true};
    s9RefreshSession();
   }else{
    const message=error.name==='AbortError'?'Сервер не ответил вовремя. Повторите попытку.':(error.message||'Ошибка синхронизации.');
    result={ok:false,error:message};
    if(generation===s9SyncGeneration)s9SyncLabel('Автосинхронизация не выполнена: '+message);
   }
  }finally{
   if(generation===s9SyncGeneration){
    s9SyncPromise=null;s9SyncBusy=false;
    const meta=s9LoadMeta();
    const hasUnsaved=!meta||!s9Equal(s9Payload(),s9ValidatePayload(meta.base||s9EmptyPayload()));
    if(s9User&&(s9SyncPending||(result?.ok&&hasUnsaved))){s9SyncPending=false;s12QueueSync();}else if(generation===s9SyncGeneration)s9SyncPending=false;
   }
  }
  return result;
 })();
 s9SyncPromise=promise;
 return promise;
}

async function s12FlushBeforeLogout(){
 for(let i=0;i<3&&s9User;i++){
  clearTimeout(s12SyncTimer);s12SyncTimer=null;
  if(s9SyncPromise){try{await s9SyncPromise;}catch{}s9SyncPending=false;continue;}
  const meta=s9LoadMeta();
  const dirty=!meta||!s9Equal(s9Payload(),s9ValidatePayload(meta.base||s9EmptyPayload()));
  if(!dirty)break;
  const result=await s12SyncNow('logout');s9SyncPending=false;
  if(!result.ok)break;
 }
 clearTimeout(s12SyncTimer);s12SyncTimer=null;
}

window.addEventListener('storage',event=>{
 if(!activeStoragePrefix||!event.key||!event.key.startsWith(activeStoragePrefix)||event.key===activeStoragePrefix+'sync.meta')return;
 clearTimeout(s9SharedStorageTimer);
 s9SharedStorageTimer=setTimeout(()=>{
  if(!s9User)return;
  if(s9RefreshFromSharedStorage())s12QueueSync();
 },40);
});

$('s12SyncNow').addEventListener('click',async()=>{
 if(!s9User){toast('Сначала войдите в аккаунт','error');document.getElementById('accountSection').scrollIntoView({behavior:'smooth'});return;}
 await s9CloudSync('auto');
});

async function s12DetachPushForLogout(){
 if(!('serviceWorker'in navigator))return;
 try{
  const reg=await navigator.serviceWorker.ready;
  const sub=s12PushSubscription||await reg.pushManager.getSubscription();
  if(!sub)return;
  try{await s9Request('/push/subscribe',{method:'DELETE',body:JSON.stringify({endpoint:sub.endpoint})});}catch{}
  try{await sub.unsubscribe();}catch{}
  s12PushSubscription=null;
  if($('s12PushStatus'))$('s12PushStatus').textContent='Push-уведомления отключены для этого устройства.';
 }catch{}
}

async function s12BackgroundSync(){
 if(!s9User||document.hidden||s9SyncBusy||s9SyncPromise)return;
 await s12SyncNow('poll');
}

setInterval(s12BackgroundSync,20000);

window.addEventListener('online',()=>{if(s9User)s12SyncNow('online');});

window.addEventListener('focus',()=>{if(s9User)s12BackgroundSync();});

document.addEventListener('visibilitychange',()=>{if(!document.hidden&&s9User)s12BackgroundSync();});

function s12Base64ToBytes(value){const pad='='.repeat((4-value.length%4)%4);const b=atob((value+pad).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0));}

async function s12EnablePush(){
 if(!s9User){toast('Для push войдите в аккаунт','error');return;}
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!window.isSecureContext){$('s12PushStatus').textContent='Push требует поддерживаемый браузер и HTTPS (или localhost).';return;}
 try{
  const permission=await Notification.requestPermission();
  if(permission!=='granted')throw new Error('Разрешение на уведомления не предоставлено.');
  const key=await s9Request('/push/public-key',{method:'GET',headers:{}});
  const reg=await navigator.serviceWorker.ready;
  let sub=await reg.pushManager.getSubscription();
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:s12Base64ToBytes(key.publicKey)});
  await s9Request('/push/subscribe',{method:'POST',body:JSON.stringify({subscription:sub.toJSON()})});
  s12PushSubscription=sub;$('s12PushStatus').textContent='Push подключён на этом устройстве. Серверные напоминания активны.';
  toast('Push-уведомления подключены');
 }catch(e){$('s12PushStatus').textContent=e.message;toast(e.message,'error');}
}

$('s12EnablePush').addEventListener('click',s12EnablePush);

$('s12TestPush').addEventListener('click',async()=>{
 try{if(!s9User)throw new Error('Сначала войдите в аккаунт.');const r=await s9Request('/push/test',{method:'POST',body:'{}'});$('s12PushStatus').textContent=`Тест отправлен на устройств: ${r.sent}`;toast('Тестовое push-уведомление отправлено');}
 catch(e){$('s12PushStatus').textContent=e.message;toast(e.message,'error');}
});
