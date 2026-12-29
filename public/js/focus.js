'use strict';

/* Student Diary Pro — Focus Mode: study timer, breaks, persistent timer and session history. */

const FOCUS_KEY='studentDiary.focus';
const FOCUS_TIMER_KEY='studentDiary.focus.timer';
const FOCUS_DEFAULT_MESSAGE='Выберите задачу и запустите таймер. После завершения сессия попадёт в историю и принесёт XP.';

function focusClamp(value,min,max,fallback){const number=Number(value);return Number.isFinite(number)?Math.min(max,Math.max(min,number)):fallback;}
function focusInt(value,min,max,fallback){return Math.round(focusClamp(value,min,max,fallback));}

function normalizeFocus(raw){
 const source=raw&&typeof raw==='object'?raw:{};
 const stored=source.settings&&typeof source.settings==='object'?source.settings:{};
 const settings={
  workMinutes:focusInt(stored.workMinutes,5,120,25),
  breakMinutes:focusInt(stored.breakMinutes,1,60,5),
  longBreakMinutes:focusInt(stored.longBreakMinutes,5,90,15),
  sessionsBeforeLongBreak:focusInt(stored.sessionsBeforeLongBreak,2,8,4)
 };
 const history=[],seen=new Set();
 for(const item of Array.isArray(source.history)?source.history:[]){
  if(!item||typeof item!=='object')continue;
  const ended=new Date(item.endedAt||item.startedAt);if(Number.isNaN(ended.getTime()))continue;
  const started=new Date(item.startedAt||ended);
  let id=Number(item.id);
  if(!Number.isFinite(id)||id<=0||seen.has(id))id=history.reduce((max,entry)=>Math.max(max,Number(entry.id)||0),0)+1;
  while(seen.has(id))id++;
  seen.add(id);
  history.push({
   id,mode:'work',minutes:focusInt(item.minutes,1,600,25),
   startedAt:(Number.isNaN(started.getTime())?ended:started).toISOString(),endedAt:ended.toISOString(),
   taskId:item.taskId!==undefined&&item.taskId!==null&&String(item.taskId)!==''?String(item.taskId):null,
   taskTitle:String(item.taskTitle||'').slice(0,160),subject:String(item.subject||'').slice(0,80)
  });
  if(history.length>=200)break;
 }
 const updated=new Date(source.updatedAt);
 return {version:1,settings,history,updatedAt:Number.isNaN(updated.getTime())?null:updated.toISOString()};
}

let focusData=normalizeFocus(safeParse(FOCUS_KEY,null));
let focusTimer={mode:'work',running:false,remainingMs:25*60*1000,endAt:null,startedAt:null,taskId:'',taskTitle:'',subject:'',cycle:0};
let focusInterval=null,focusAuthUserId='__unset__',focusMessageText='';

function focusHasMeaningfulData(raw){
 const state=normalizeFocus(raw),defaults=normalizeFocus(null);
 return state.history.length>0||state.settings.workMinutes!==defaults.settings.workMinutes||state.settings.breakMinutes!==defaults.settings.breakMinutes||state.settings.longBreakMinutes!==defaults.settings.longBreakMinutes||state.settings.sessionsBeforeLongBreak!==defaults.settings.sessionsBeforeLongBreak;
}

function focusSaveLocal(){try{stateSet(FOCUS_KEY,JSON.stringify(focusData));}catch{}}

function persistFocus(options={}){
 focusData=normalizeFocus(focusData);
 focusData.updatedAt=new Date().toISOString();
 focusSaveLocal();
 if(options.sync!==false){
  if(typeof s12QueueSync==='function')s12QueueSync();
  if(typeof s8ScheduleSnapshot==='function')s8ScheduleSnapshot();
 }
}

function focusDuration(mode='work'){
 const settings=focusData.settings;
 const minutes=mode==='work'?settings.workMinutes:mode==='long'?settings.longBreakMinutes:settings.breakMinutes;
 return Math.max(1,minutes)*60*1000;
}

function focusDefaultTimer(mode='work'){
 return {mode,running:false,remainingMs:focusDuration(mode),endAt:null,startedAt:null,taskId:'',taskTitle:'',subject:'',cycle:0};
}

function focusLoadTimer(){
 let saved=null;
 try{const raw=stateGet(FOCUS_TIMER_KEY,'');saved=raw?JSON.parse(raw):null;}catch{saved=null;}
 if(!saved||typeof saved!=='object')return focusDefaultTimer('work');
 const mode=['work','short','long'].includes(saved.mode)?saved.mode:'work';
 const timer={mode,running:Boolean(saved.running),remainingMs:focusClamp(saved.remainingMs,0,focusDuration(mode),focusDuration(mode)),endAt:Number.isFinite(Number(saved.endAt))?Number(saved.endAt):null,startedAt:saved.startedAt&&!Number.isNaN(new Date(saved.startedAt).getTime())?new Date(saved.startedAt).toISOString():null,taskId:saved.taskId?String(saved.taskId):'',taskTitle:String(saved.taskTitle||'').slice(0,160),subject:String(saved.subject||'').slice(0,80),cycle:focusInt(saved.cycle,0,focusData.settings.sessionsBeforeLongBreak,0)};
 if(timer.running&&!timer.endAt)timer.running=false;
 if(!timer.running&&timer.endAt)timer.endAt=null;
 return timer;
}

function focusSaveTimer(){try{stateSet(FOCUS_TIMER_KEY,JSON.stringify(focusTimer));}catch{}}

function focusStopInterval(){if(focusInterval){clearInterval(focusInterval);focusInterval=null;}}
function focusStartInterval(){focusStopInterval();focusInterval=setInterval(focusTick,500);}

function focusFormatClock(ms){
 const total=Math.max(0,Math.ceil(ms/1000)),minutes=Math.floor(total/60),seconds=total%60;
 return `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
}

function focusPaintClock(){
 const ring=$('focusRing'),clock=$('focusClock'),label=$('focusStateLabel');if(!clock||!ring)return;
 const duration=focusDuration(focusTimer.mode);
 const remaining=focusTimer.running&&focusTimer.endAt?Math.max(0,focusTimer.endAt-Date.now()):Math.max(0,focusTimer.remainingMs);
 const progress=duration>0?Math.max(0,Math.min(100,(1-remaining/duration)*100)):0;
 ring.style.setProperty('--focus-progress',progress.toFixed(1));
 clock.textContent=focusFormatClock(remaining);
 if(label){
  const modeName=focusTimer.mode==='work'?'Учёба':focusTimer.mode==='long'?'Длинный перерыв':'Перерыв';
  label.textContent=focusTimer.running?`${modeName} идёт…`:focusTimer.startedAt?`${modeName} на паузе`:(focusTimer.mode==='work'?'Готов к работе':modeName);
 }
}

function focusIsActive(){return focusTimer.running||Boolean(focusTimer.startedAt);}

function focusWeekKeys(start=slotWeekStart(new Date())){
 const weekStart=slotWeekStart(start);
 return new Set(Array.from({length:7},(_,index)=>{const day=new Date(weekStart);day.setDate(weekStart.getDate()+index);return localDayKey(day);}));
}

function focusStats(){
 const sessions=focusData.history,today=localDayKey(),weekKeys=focusWeekKeys();
 const inToday=sessions.filter(session=>localDayKey(new Date(session.endedAt||session.startedAt))===today);
 const inWeek=sessions.filter(session=>weekKeys.has(localDayKey(new Date(session.endedAt||session.startedAt))));
 const total=sessions.reduce((sum,session)=>sum+Number(session.minutes||0),0);
 const days=new Set(sessions.map(session=>localDayKey(new Date(session.endedAt||session.startedAt)))).size;
 return {todayMinutes:inToday.reduce((sum,s)=>sum+Number(s.minutes||0),0),todayCount:inToday.length,weekMinutes:inWeek.reduce((sum,s)=>sum+Number(s.minutes||0),0),weekCount:inWeek.length,totalMinutes:total,count:sessions.length,days,average:sessions.length?Math.round(total/sessions.length):0};
}

function focusRenderStats(){
 const host=$('focusStats');if(!host)return;
 const stats=focusStats();
 const cards=[
  ['Сегодня',`${stats.todayMinutes} мин`,`${stats.todayCount} ${plural(stats.todayCount,['сессия','сессии','сессий'])}`],
  ['За неделю',`${stats.weekMinutes} мин`,`${stats.weekCount} ${plural(stats.weekCount,['сессия','сессии','сессий'])}`],
  ['Всего',`${stats.totalMinutes} мин`,`${stats.days} ${plural(stats.days,['день','дня','дней'])} с фокусом`],
  ['Средняя сессия',`${stats.average} мин`,`${stats.count} ${plural(stats.count,['сессия','сессии','сессий'])}`]
 ];
 host.innerHTML=cards.map(([label,value,note])=>`<div class="focus-stat"><span>${escapeHTML(label)}</span><b>${escapeHTML(value)}</b><small>${escapeHTML(note)}</small></div>`).join('');
}

function focusRenderHistory(){
 const host=$('focusHistory');if(!host)return;
 const sessions=focusData.history.slice().sort((a,b)=>new Date(b.endedAt||b.startedAt)-new Date(a.endedAt||a.startedAt));
 if($('focusHistoryCount'))$('focusHistoryCount').textContent=String(sessions.length);
 if(!sessions.length){host.innerHTML='<div class="ai-empty"><b>История пока пуста</b>Завершённые учебные сессии появятся здесь и будут учитываться в геймификации.</div>';return;}
 host.innerHTML=sessions.slice(0,12).map(session=>{
  const date=new Date(session.endedAt||session.startedAt);
  const title=session.taskTitle||'Учебная сессия';
  return `<div class="focus-history-row"><span class="focus-history-icon">◷</span><div class="focus-history-body"><b>${safeText(title)}</b><small>${escapeHTML(date.toLocaleDateString('ru-RU',{day:'numeric',month:'short'}))} · ${escapeHTML(date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}))}${session.subject?` · ${safeText(session.subject)}`:''}</small></div><span class="focus-history-min">${Number(session.minutes)||0} мин</span></div>`;
 }).join('');
}

function focusRender(){
 if(!$('focusSection'))return;
 if(!focusIsActive()){const idleDuration=focusDuration(focusTimer.mode);if(focusTimer.remainingMs!==idleDuration){focusTimer.remainingMs=idleDuration;focusSaveTimer();}}
 const settings=focusData.settings,active=focusIsActive();
 for(const [id,value] of [['focusWork',settings.workMinutes],['focusBreak',settings.breakMinutes],['focusLongBreak',settings.longBreakMinutes],['focusCycle',settings.sessionsBeforeLongBreak]]){
  const input=$(id);if(!input)continue;if(String(input.value)!==String(value)&&document.activeElement!==input)input.value=value;input.disabled=active;
 }
 document.querySelectorAll('#focusSection [data-focus-mode]').forEach(button=>{button.classList.toggle('active',button.dataset.focusMode===focusTimer.mode);button.disabled=active;});
 const select=$('focusTask');
 if(select){
  const open=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status!=='done');
  const selected=focusTimer.taskId||select.value||'';
  const options=['<option value="">Без привязки к задаче</option>'];
  for(const task of open){options.push(`<option value="${Number(task.id)}">${safeText(task.title)}${task.subject?` · ${safeText(task.subject)}`:''}${task.due?` · до ${safeText(taskDate(task.due))}`:''}</option>`);}
  if(selected&&!open.some(task=>String(task.id)===String(selected))){options.push(`<option value="${escapeHTML(selected)}">${safeText(focusTimer.taskTitle||'Задача из сессии')}</option>`);}
  select.innerHTML=options.join('');
  select.value=selected;
  select.disabled=active;
 }
 const start=$('focusStart'),pause=$('focusPause'),stop=$('focusStop'),reset=$('focusReset');
 if(start){start.hidden=focusTimer.running;start.textContent=focusTimer.startedAt?'▶ Продолжить':'▶ Начать';}
 if(pause)pause.hidden=!focusTimer.running;
 if(stop)stop.hidden=!active;
 if(reset)reset.disabled=!active&&!focusTimer.remainingMs;
 const badge=$('focusCycleBadge');if(badge)badge.textContent=`Цикл ${focusTimer.cycle||0} из ${settings.sessionsBeforeLongBreak}`;
 const message=$('focusMessage');if(message)message.textContent=focusMessageText||FOCUS_DEFAULT_MESSAGE;
 focusRenderStats();focusRenderHistory();focusPaintClock();
}

function focusReadSettings(){
 const settings=focusData.settings;
 settings.workMinutes=focusInt($('focusWork')?.value,5,120,settings.workMinutes);
 settings.breakMinutes=focusInt($('focusBreak')?.value,1,60,settings.breakMinutes);
 settings.longBreakMinutes=focusInt($('focusLongBreak')?.value,5,90,settings.longBreakMinutes);
 settings.sessionsBeforeLongBreak=focusInt($('focusCycle')?.value,2,8,settings.sessionsBeforeLongBreak);
}

function focusSelectTaskFromDom(){
 const select=$('focusTask');if(!select)return;
 const id=select.value;
 if(!id){focusTimer.taskId='';focusTimer.taskTitle='';focusTimer.subject='';return;}
 const task=tasks.find(item=>String(item.id)===String(id));
 focusTimer.taskId=task?String(task.id):String(id);
 focusTimer.taskTitle=task?task.title:focusTimer.taskTitle;
 focusTimer.subject=task?String(task.subject||''):focusTimer.subject;
}

function focusSettingsChanged(){
 if(focusIsActive())return;
 focusReadSettings();
 focusTimer.remainingMs=focusDuration(focusTimer.mode);
 persistFocus();focusSaveTimer();focusRender();
}

function focusSetMode(mode){
 if(!['work','short','long'].includes(mode)||focusIsActive())return;
 focusTimer.mode=mode;focusTimer.remainingMs=focusDuration(mode);focusTimer.startedAt=null;focusTimer.endAt=null;focusTimer.running=false;
 focusMessageText=mode==='work'?'Готовы к учебной сессии.':mode==='long'?'Время длинного перерыва.':'Время короткого перерыва.';
 focusSaveTimer();focusRender();
}

function focusStart(){
 if(focusTimer.running)return;
 if(!focusTimer.startedAt){focusReadSettings();focusSelectTaskFromDom();focusTimer.remainingMs=focusDuration(focusTimer.mode);}
 if(!focusTimer.startedAt)focusTimer.startedAt=new Date().toISOString();
 focusTimer.running=true;focusTimer.endAt=Date.now()+Math.max(1000,focusTimer.remainingMs);
 focusMessageText=focusTimer.mode==='work'?'Учебная сессия идёт. Уберите отвлекающие факторы.':focusTimer.mode==='long'?'Длинный перерыв идёт — отдохните.':'Перерыв идёт — разомнитесь.';
 focusSaveTimer();focusStartInterval();focusRender();
}

function focusPause(){
 if(!focusTimer.running)return;
 focusTimer.remainingMs=Math.max(0,focusTimer.endAt-Date.now());focusTimer.running=false;focusTimer.endAt=null;
 focusStopInterval();focusMessageText='Таймер на паузе. Можно продолжить с того же места.';focusSaveTimer();focusRender();
}

function focusAppendSession(minutes,startedAt,endedAt){
 const entry={id:Date.now(),mode:'work',minutes:Math.max(1,Math.round(minutes)),startedAt:startedAt||new Date(Date.now()-Number(minutes)*60000).toISOString(),endedAt:endedAt||new Date().toISOString(),taskId:focusTimer.taskId||null,taskTitle:focusTimer.taskTitle||'',subject:focusTimer.subject||''};
 focusData.history.unshift(entry);focusData.history=focusData.history.slice(0,200);
 persistFocus();log('Фокус',`${entry.minutes} мин${entry.taskTitle?` · ${entry.taskTitle}`:''}`);
 return entry;
}

function focusNotify(message){
 if(typeof toast==='function')toast(message);
 try{
  if('Notification'in window&&Notification.permission==='granted'){
   if('serviceWorker'in navigator&&navigator.serviceWorker.ready){
    navigator.serviceWorker.ready.then(reg=>reg.showNotification('Focus Mode — Student Diary Pro',{body:message,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',tag:'focus-mode',data:{url:'/'}})).catch(()=>{});
   }else new Notification('Focus Mode — Student Diary Pro',{body:message,icon:'/icons/icon-192.png',tag:'focus-mode'});
  }
 }catch{}
}

function focusComplete(){
 focusStopInterval();
 const timer={...focusTimer};focusTimer.running=false;focusTimer.endAt=null;
 if(timer.mode==='work'){
  const minutes=Math.round(focusDuration('work')/60000);
  let cycle=(Number(timer.cycle)||0)+1;
  const cycleTarget=focusData.settings.sessionsBeforeLongBreak;
  const nextMode=cycle>=cycleTarget?'long':'short';
  if(nextMode==='long')cycle=0;
  focusTimer={mode:nextMode,running:false,remainingMs:focusDuration(nextMode),endAt:null,startedAt:null,taskId:timer.taskId||'',taskTitle:timer.taskTitle||'',subject:timer.subject||'',cycle};
  focusMessageText=nextMode==='long'?'Отличная работа! Время длинного перерыва.':'Сессия завершена! Сделайте короткий перерыв.';
   focusSaveTimer();
   focusTimer.taskId=timer.taskId||'';focusTimer.taskTitle=timer.taskTitle||'';focusTimer.subject=timer.subject||'';
   const endedMs=Number(timer.endAt),endedAt=new Date(Number.isFinite(endedMs)&&endedMs>0?endedMs:Date.now()).toISOString();
   focusAppendSession(minutes,timer.startedAt,endedAt);
  renderAll();focusNotify(focusMessageText);
 }else{
  focusTimer={mode:'work',running:false,remainingMs:focusDuration('work'),endAt:null,startedAt:null,taskId:timer.taskId||'',taskTitle:timer.taskTitle||'',subject:timer.subject||'',cycle:timer.cycle||0};
  focusMessageText='Перерыв завершён. Можно начинать следующую учебную сессию.';
  focusSaveTimer();renderAll();focusNotify(focusMessageText);
 }
}

function focusTick(){
 if(!focusTimer.running||!focusTimer.endAt)return;
 const remaining=focusTimer.endAt-Date.now();
 if(remaining<=0){focusComplete();return;}
 focusPaintClock();
}

function focusStop(){
 if(!focusIsActive())return;
 const timer={...focusTimer};focusStopInterval();
 const duration=focusDuration(timer.mode);
 const elapsed=timer.running&&timer.endAt?Math.max(0,duration-Math.max(0,timer.endAt-Date.now())):Math.max(0,duration-Math.max(0,timer.remainingMs));
 const minutes=Math.round(elapsed/60000);
 focusTimer={mode:'work',running:false,remainingMs:focusDuration('work'),endAt:null,startedAt:null,taskId:timer.taskId||'',taskTitle:timer.taskTitle||'',subject:timer.subject||'',cycle:timer.cycle||0};
 focusSaveTimer();focusMessageText='Текущая сессия остановлена.';
 if(timer.mode==='work'&&minutes>=1){
  focusAppendSession(minutes,timer.startedAt,new Date().toISOString());
  focusMessageText=`Сессия сохранена: ${minutes} мин.`;
  renderAll();focusNotify(focusMessageText);
 }else{
  focusMessageText=timer.mode==='work'?'Сессия была слишком короткой и не попала в историю.':'Перерыв остановлен.';
  renderAll();
 }
}

function focusReset(){
 if(focusIsActive()&&!confirm('Сбросить таймер? Текущая сессия не попадёт в историю.'))return;
 focusStopInterval();
 const taskId=focusTimer.taskId,taskTitle=focusTimer.taskTitle,subject=focusTimer.subject,cycle=focusTimer.cycle||0;
 focusTimer={mode:'work',running:false,remainingMs:focusDuration('work'),endAt:null,startedAt:null,taskId,taskTitle,subject,cycle};
 focusMessageText='Таймер сброшен. Готовы к новой сессии.';
 focusSaveTimer();focusRender();
}

function focusOnAuth(){
 const uid=(typeof s9User!=='undefined'&&s9User)?s9User.id:null;
 if(focusAuthUserId===uid)return;
 focusAuthUserId=uid;focusStopInterval();
 focusTimer=focusLoadTimer();focusMessageText='';
 if(focusTimer.running&&focusTimer.endAt<=Date.now()){focusComplete();return;}
 if(focusTimer.running){focusStartInterval();focusMessageText=focusTimer.mode==='work'?'Учебная сессия идёт.':focusTimer.mode==='long'?'Длинный перерыв идёт.':'Перерыв идёт.';}
 else if(focusTimer.startedAt)focusMessageText='Таймер на паузе.';
 focusRender();
}

function focusResetAll(){
 focusStopInterval();focusAuthUserId='__unset__';
 focusData=normalizeFocus(null);focusTimer=focusDefaultTimer('work');focusMessageText='';
 try{stateRemove(FOCUS_TIMER_KEY);}catch{}
 focusSaveLocal();
}

$('focusSection')?.addEventListener('click',event=>{
 const target=event.target;
 const mode=target.closest('[data-focus-mode]');if(mode){focusSetMode(mode.dataset.focusMode);return;}
 if(target.closest('#focusStart')){focusStart();return;}
 if(target.closest('#focusPause')){focusPause();return;}
 if(target.closest('#focusStop')){focusStop();return;}
 if(target.closest('#focusReset')){focusReset();return;}
});
$('focusTask')?.addEventListener('change',()=>{focusSelectTaskFromDom();focusSaveTimer();});
for(const id of ['focusWork','focusBreak','focusLongBreak','focusCycle']){
 $(id)?.addEventListener('change',focusSettingsChanged);
}
