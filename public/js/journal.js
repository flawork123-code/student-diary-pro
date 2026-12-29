'use strict';

/* Student Diary Pro — TOP Academy: read-only journal integration and import UI. */

const TA_IMPORT_VERSION=3;

let taStatus=null,taBusy=false;

function taMsg(message,type=''){const el=$('taMessage');if(!el)return;el.textContent=message;el.className='s9-message'+(type?' '+type:'');}

async function taFetch(pathname,{method='GET',body,timeout=60000}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{
  const response=await fetch('/api'+pathname,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},body:body!==undefined?JSON.stringify(body):undefined,signal:controller.signal});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok){const error=new Error(data.error||`Ошибка сервера (${response.status})`);error.code=data.code;error.status=response.status;throw error;}
  return data;
 }catch(error){
  if(error.name==='AbortError')throw new Error('Журнал загружается слишком долго. Попробуйте синхронизацию ещё раз.');
  throw error;
 }finally{clearTimeout(timer);}
}

function taFormatTime(value){if(!value)return '';const date=new Date(value);return Number.isNaN(date.getTime())?String(value):date.toLocaleString('ru-RU');}

function taRender(){
 let when='';
 const status=taStatus,user=!!s9User,configured=status?status.configured!==false:true,connected=Boolean(user&&status?.connected&&status.lastStatus!=='reauth');
 $('taNeedLogin').hidden=user;
 $('taDisconnected').hidden=!user||!configured||connected;
 $('taConnected').hidden=!user||!configured||!connected;
 if(!configured){$('taNeedLogin').hidden=true;taMsg('Интеграция с журналом ещё не настроена на сервере.','error');return;}
 if(!user){taMsg('Войдите в свой аккаунт Student Diary Pro, чтобы подключить журнал.','');return;}
 if(connected){
 $('taAccount').textContent=status.username||'Журнал TOP Academy';$('taAvatar').textContent=(status.username||'T').charAt(0).toUpperCase();
  when=taFormatTime(status.lastSyncAt);
  $('taStatusText').textContent=status.lastStatus==='ok'?`Подключён · данные обновлены ${when||'только что'}`:status.lastStatus==='error'?`Подключён · последняя синхронизация не удалась`:'Подключён';
  if(status.lastStatus==='error'&&status.lastError)taMsg('Не удалось обновить данные: '+status.lastError,'error');else if(status.lastStatus==='ok')taMsg(`Данные журнала синхронизированы${when?' · '+when:''}.`,'ok');else taMsg('Журнал подключён. Запускаем первую загрузку данных…','');
 }else if(status?.lastStatus==='reauth'){taMsg('Сессия журнала истекла. Введите логин и пароль ещё раз, чтобы восстановить подключение.','error');}
 else if(!taBusy)taMsg('Журнал ещё не подключён. Введите логин и пароль от journal.top-academy.ru.','');
 const counts=status?.summary?.counts;
 $('taStats').innerHTML=counts?[['Проведено занятий',counts.lessonsCompleted],['Предстоит занятий',counts.lessonsUpcoming],['Экзамены',counts.exams],['Активные задания',counts.tasks],['Оценки',counts.grades],['В архиве проверено',counts.checkedArchived||0]].map(([label,value])=>`<div><b>${Number(value)||0}</b><span>${escapeHTML(label)}</span></div>`).join(''):'<div><b>—</b><span>Нет данных</span></div>';
 const note=$('taNote');
 if(counts&&Number.isFinite(Number(counts.lessonsCompleted))&&Number.isFinite(Number(counts.lessonsUpcoming))){
  const completed=Number(counts.lessonsCompleted),upcoming=Number(counts.lessonsUpcoming),total=completed+upcoming;
  note.hidden=false;
  note.textContent=`Всего в расписании ${total} ${plural(total,['занятие','занятия','занятий'])}: ${completed} уже прошли, ${upcoming} впереди. В календарь импортированы все занятия.`;
 }else{note.hidden=true;note.textContent='';}
 const warnings=Array.isArray(status?.summary?.warnings)?status.summary.warnings:[];
 $('taWarnings').innerHTML=warnings.map(w=>`<div>! ${escapeHTML(w)}</div>`).join('');
 $('taLastSync').textContent=when?`Последняя синхронизация: ${when}`:'Синхронизация ещё не выполнялась.';
 $('taExport').disabled=!status?.connected||!status?.lastSyncAt;
 $('taSyncNow').disabled=taBusy;$('taDisconnect').disabled=taBusy;$('taConnectBtn').disabled=taBusy;
 if(typeof aiOnJournalUpdate==='function')aiOnJournalUpdate();
}

async function taLoadStatus(quiet=false){
 if(!s9User){taStatus=null;taRender();return;}
 const user=s9User;if(!quiet)taMsg('Проверяем состояние интеграции…');
  try{const status=await taFetch('/journal/status',{timeout:15000});if(s9User!==user)return;taStatus=status;taRender();const last=status.lastSyncAt?new Date(status.lastSyncAt).getTime():0;if(status.connected&&status.lastStatus!=='reauth'&&(status.lastStatus==='connected'||status.summary?.schemaVersion!==TA_IMPORT_VERSION||Date.now()-last>30*60*1000)&&!taBusy){taSync({silent:true});}}
 catch(error){if(s9User===user)taMsg(error.message||'Не удалось проверить интеграцию.','error');}
}

function taOnAccountChange(){taStatus=null;taBusy=false;$('taPassword').value='';taRender();taLoadStatus();}

function taPruneTaskNotices(){
 const activeKeys=new Set(tasks.filter(t=>t.status!=='done').map(t=>String(t.reminderKey??t.id))),keep=id=>{const match=/^task-(-?\d+)-/.exec(String(id));return !match||activeKeys.has(match[1]);};
 const notices=(Array.isArray(s6State.notices)?s6State.notices:[]).filter(n=>keep(n.id)),sent={};for(const [id,value] of Object.entries(s6State.sent||{}))if(keep(id))sent[id]=value;
 if(notices.length!==(s6State.notices||[]).length||Object.keys(sent).length!==Object.keys(s6State.sent||{}).length){s6State.notices=notices;s6State.sent=sent;s6Save();if(typeof s6RenderNotices==='function')s6RenderNotices();}
}

function taApplyImport(result){
 const isImported=x=>x&&x.source==='top-academy';
 const oldEvents=new Map(events.filter(isImported).map(e=>[e.externalKey,e])),oldTasks=new Map(tasks.filter(isImported).map(t=>[t.externalKey,t]));
 events=[...events.filter(e=>!isImported(e)),...result.imported.events.map(e=>{const old=oldEvents.get(e.externalKey),keepUserDone=old&&(old.doneTouched||old.done);return {...e,done:keepUserDone?old.done:Boolean(e.done)};})];
 tasks=[...tasks.filter(t=>!isImported(t)),...result.imported.tasks.map(t=>{const old=oldTasks.get(t.externalKey);return {...t,status:old&&old.journalStatus===t.journalStatus?old.status:t.status};})];
 timetableSlots=[...timetableSlots.filter(t=>!isImported(t)),...result.imported.timetableSlots];
 grades=[...grades.filter(g=>!isImported(g)),...result.imported.grades];
 studentProfile={...studentProfile,...result.profilePatch};
 taPruneTaskNotices();
 persistStage4();persist();log('Журнал TOP Academy',`Импортировано: проведено занятий ${result.counts.lessonsCompleted}, предстоит ${result.counts.lessonsUpcoming}, задания ${result.counts.tasks}, оценки ${result.counts.grades}`);renderProfile();renderAll();
}

function taRemoveImported(){
 const keep=x=>!x||x.source!=='top-academy';
 events=events.filter(keep);tasks=tasks.filter(keep);timetableSlots=timetableSlots.filter(keep);grades=grades.filter(keep);
 if(studentProfile?.journal)studentProfile={...studentProfile,journal:undefined};
 taPruneTaskNotices();
 persistStage4();persist();log('Журнал TOP Academy','Интеграция отключена, импортированные записи удалены');renderProfile();renderAll();
}

async function taSync({silent=false}={}){
 if(taBusy||!s9User)return;
 taBusy=true;taRender();if(!silent)taMsg('Загружаем расписание, задания и оценки из журнала… Это может занять до минуты.');
 try{
  if(typeof s12SyncNow==='function'){try{await s12SyncNow('journal-pre');}catch{}}
  const result=await taFetch('/journal/sync',{method:'POST',body:{},timeout:180000});
  if(!s9User)return;
  taApplyImport(result);
  taStatus={...(taStatus||{}),configured:true,connected:true,lastStatus:'ok',lastError:null,lastSyncAt:result.fetchedAt,summary:{schemaVersion:result.schemaVersion||TA_IMPORT_VERSION,counts:result.counts,warnings:result.warnings,fetchedAt:result.fetchedAt}};
  taBusy=false;taRender();taMsg(`Журнал синхронизирован: проведено занятий ${result.counts.lessonsCompleted}, предстоит ${result.counts.lessonsUpcoming}, активных заданий ${result.counts.tasks}, оценок ${result.counts.grades}.`,'ok');
  if(result.warnings?.length)toast(`Журнал загружен с предупреждениями: ${result.warnings.length}`,'error');else if(!silent)toast('Данные журнала импортированы в дневник');
 }catch(error){
  taBusy=false;
  if(error.code==='JOURNAL_REAUTH'){taStatus={...(taStatus||{}),connected:false,lastStatus:'reauth'};taRender();taMsg(error.message,'error');}
  else{taStatus={...(taStatus||{}),lastStatus:'error',lastError:error.message};taRender();taMsg(error.message||'Ошибка синхронизации журнала.','error');}
 }
}

$('taConnectForm').addEventListener('submit',async event=>{
 event.preventDefault();if(taBusy||!s9User)return;
 const username=$('taUsername').value.trim(),password=$('taPassword').value;if(!username||!password){taMsg('Введите логин и пароль журнала.','error');return;}
 taBusy=true;taRender();taMsg('Входим в журнал TOP Academy… Пароль используется только для этого входа и не сохраняется.');
 try{
  await taFetch('/journal/connect',{method:'POST',body:{username,password},timeout:30000});
  $('taPassword').value='';taBusy=false;taStatus={configured:true,connected:true,username,lastStatus:'connected',lastSyncAt:null,summary:null};taRender();await taSync();
 }catch(error){$('taPassword').value='';taBusy=false;taRender();taMsg(error.message||'Не удалось подключить журнал.','error');}
});

$('taSyncNow').addEventListener('click',()=>taSync());

$('taDisconnect').addEventListener('click',async()=>{
 if(taBusy||!s9User)return;
 if(!confirm('Отключить журнал TOP Academy? Импортированные из журнала занятия, задачи и оценки будут удалены из дневника. Ваши собственные записи останутся.'))return;
 taBusy=true;taRender();
 try{await taFetch('/journal',{method:'DELETE',timeout:30000});taRemoveImported();taStatus={configured:true,connected:false,lastStatus:null,lastSyncAt:null,summary:null};taBusy=false;taRender();taMsg('Журнал отключён. Импортированные данные удалены, собственные записи сохранены.','ok');}
 catch(error){taBusy=false;taRender();taMsg(error.message||'Не удалось отключить журнал.','error');}
});

$('taExport').addEventListener('click',async()=>{
 if(!s9User||taBusy)return;
 taMsg('Готовим JSON-выгрузку данных журнала…');
 try{
  const data=await taFetch('/journal/snapshot',{timeout:30000});
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`top-academy-journal-${new Date().toISOString().slice(0,10)}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);taMsg('JSON-выгрузка данных журнала сохранена.','ok');
 }catch(error){taMsg(error.message||'Не удалось получить данные журнала.','error');}
});

setInterval(()=>{if(s9User&&taStatus?.connected&&taStatus.lastStatus==='ok'&&!document.hidden&&!taBusy)taSync({silent:true});},30*60*1000);
