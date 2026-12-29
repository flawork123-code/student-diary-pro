'use strict';

/* Student Diary Pro — Interface: modals, full-list dialogs, navigation, theme, PWA and settings. */

function toast(message,type='success'){const el=document.createElement('div');el.className='toast '+type;el.textContent=message;$('toasts').append(el);setTimeout(()=>el.remove(),3200);}

function openModal(id){$(id).classList.add('open');const focus=$(id).querySelector('input:not([type=hidden]),button,textarea,select');if(focus)setTimeout(()=>focus.focus(),30);}

function closeModal(id){$(id).classList.remove('open');if(id==='listModal')restoreListModalFocus();}

function openLog(){const list=$('logList');list.innerHTML=logs.length?logs.map(l=>`<div class="log-entry"><time>${formatDate(l.time)}</time><br><b>${escapeHTML(l.action)}</b> · ${escapeHTML(l.title)}</div>`).join(''):'<div class="empty">Журнал пока пуст.</div>';openModal('logModal');}

function openSettings(){$('apiKey').value=settings.apiKey;$('model').value=settings.model;openModal('settingsModal');}

function saveSettings(){settings={apiKey:$('apiKey').value.trim(),model:$('model').value};persistSettings();closeModal('settingsModal');toast('Настройки сохранены');}

function clearAll(){if(!confirm('Удалить все записи, журнал действий, план подготовки, рекомендации, заметки, историю фокуса и корзину? Это нельзя отменить.'))return;events=[];logs=[];tasks=[];timetableSlots=[];semesterGoals=[];studentProfile={};grades=[];s12Prefs={};s12Achievements={};chatHistory=[];aiCenter=aiNormalizeCenter(null);aiPlanNotice='';aiSaveLocal();trash=[];trashSaveLocal();if(typeof notesResetAll==='function')notesResetAll();if(typeof focusResetAll==='function')focusResetAll();s12SavePrefs();persistStage4();persist();persistLogs();renderProfile();renderAll();closeModal('settingsModal');toast('Данные очищены');}

$('settingsBtn').addEventListener('click',openSettings);

$('logBtn').addEventListener('click',openLog);

$('saveSettings').addEventListener('click',saveSettings);

$('clearBtn').addEventListener('click',clearAll);

$('clearLog').addEventListener('click',()=>{if(confirm('Очистить журнал действий?')){logs=[];persistLogs();openLog();toast('Журнал очищен');}});

document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closeModal(b.dataset.close)));

document.querySelectorAll('.overlay').forEach(overlay=>overlay.addEventListener('click',e=>{if(e.target===overlay)closeModal(overlay.id);}));

document.addEventListener('keydown',e=>{if(e.key==='Escape'){const open=[...document.querySelectorAll('.overlay.open')];if(open.length)closeModal(open[open.length-1].id);}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='n'){e.preventDefault();newEvent();}});

function applyTheme(theme){document.body.classList.toggle('dark',theme==='dark');$('themeBtn').textContent=theme==='dark'?'☀':'☾';$('themeBtn').title=theme==='dark'?'Светлая тема':'Тёмная тема';localStorage.setItem('studentDiary.theme',theme);}

$('themeBtn').addEventListener('click',()=>{applyTheme(document.body.classList.contains('dark')?'light':'dark');if(typeof renderAll==='function')renderAll();});

applyTheme(localStorage.getItem('studentDiary.theme')==='dark'?'dark':'light');

function s11CloseMore(){$('mobileMoreSheet')?.classList.remove('open');$('mobileMoreBackdrop')?.classList.remove('open');}

function s11Navigate(link){const target=$(link?.dataset?.jump);if(!target)return;document.querySelectorAll('.rail-link[data-jump]').forEach(x=>x.classList.toggle('active',x.dataset.jump===link.dataset.jump));s11CloseMore();target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}

document.querySelector('.side-rail').addEventListener('click',e=>{const link=e.target.closest('[data-jump]');if(link)s11Navigate(link);});

document.querySelector('.mobile-more-grid')?.addEventListener('click',e=>{const link=e.target.closest('[data-jump]');if(link)s11Navigate(link);});

$('mobileMoreTrigger')?.addEventListener('click',()=>{$('mobileMoreSheet')?.classList.add('open');$('mobileMoreBackdrop')?.classList.add('open');});

$('mobileMoreBackdrop')?.addEventListener('click',s11CloseMore);

document.addEventListener('keydown',e=>{if(e.key==='Escape')s11CloseMore();});

$('railSettings').addEventListener('click',openSettings);

const listModalState={type:null,taskStatus:'todo',gradeSubject:'all',bodyHTML:'',toolsHTML:'',opener:null};

function isListModalOpen(){const modal=$('listModal');return !!(modal&&modal.classList.contains('open'));}

function listModalSetHead(title,subtitle){$('listModalKicker').textContent='ПОЛНЫЙ СПИСОК';$('listModalTitle').textContent=title;$('listModalSub').textContent=subtitle||'';}

function listModalSetTools(html){
 const tools=$('listModalTools');if(!tools)return;
 if(!html){tools.hidden=true;if(listModalState.toolsHTML){tools.innerHTML='';listModalState.toolsHTML='';}return;}
 tools.hidden=false;
 if(listModalState.toolsHTML===html)return;
 tools.innerHTML=html;listModalState.toolsHTML=html;
}

function listModalSetBody(html){
 const body=$('listModalBody');if(!body||listModalState.bodyHTML===html)return;
 const top=body.scrollTop;
 body.innerHTML=html;listModalState.bodyHTML=html;body.scrollTop=top;
}

function listModalSetHint(text){$('listModalHint').textContent=text||'';}

function renderListModal(){
 if(listModalState.type==='events')renderEventsListModal();
 else if(listModalState.type==='grades')renderGradesListModal();
 else if(listModalState.type==='tasks')renderTasksListModal();
}

function syncListModal(type){if(listModalState.type===type&&isListModalOpen())renderListModal();}

function restoreListModalFocus(){
 let opener=listModalState.opener;
 if(!opener||!opener.isConnected){
  const selector=listModalState.type==='tasks'?`[data-open-list="tasks"][data-task-status="${listModalState.taskStatus}"]`:`[data-open-list="${listModalState.type}"]`;
  opener=document.querySelector(selector);
 }
 if(opener)setTimeout(()=>opener.focus({preventScroll:true}),30);
}

function openListModal(type,options={}){
 const modal=$('listModal');if(!modal||!['events','grades','tasks'].includes(type))return;
 listModalState.opener=options.opener instanceof HTMLElement?options.opener:(document.activeElement instanceof HTMLElement?document.activeElement:null);
 if(type==='tasks')listModalState.taskStatus=TASK_STATUS_ORDER.includes(options.status)?options.status:'todo';
 if(type==='grades')listModalState.gradeSubject='all';
 listModalState.type=type;listModalState.bodyHTML='';listModalState.toolsHTML='';
 const body=$('listModalBody');if(body)body.scrollTop=0;
 renderListModal();
 modal.classList.add('open');
 if(body)setTimeout(()=>body.focus({preventScroll:true}),40);
}

function listOpenButtonHTML(kind,total,visible,options={}){
 const titles={events:'Открыть все записи',grades:'Открыть все оценки',tasks:'Открыть все задачи'};
 if(!titles[kind])return '';
 const statusAttr=options.status?` data-task-status="${escapeHTML(options.status)}"`:'';
 const compact=options.compact?' compact':'';
 const note=options.compact?`Показаны ${visible} из ${total}`:`Показаны ${visible} из ${total} — остальные в отдельном окне`;
 return `<button class="list-open-btn${compact}" type="button" data-open-list="${kind}"${statusAttr} aria-haspopup="dialog"><span class="list-open-icon" aria-hidden="true">▤</span><span class="list-open-text"><b>${titles[kind]}</b><small>${note}</small></span><span class="list-open-count">${total}</span><span class="list-open-arrow" aria-hidden="true">→</span></button>`;
}

$('listModalBody').addEventListener('click',e=>{
 if(listModalState.type==='events')handleEventAction(e);
 else if(listModalState.type==='grades')handleGradeAction(e);
 else if(listModalState.type==='tasks')handleTaskAction(e);
});

$('listModalTools').addEventListener('change',e=>{
 const select=e.target.closest('[data-list-filter]');if(!select)return;
 if(select.dataset.listFilter==='grade-subject'){listModalState.gradeSubject=select.value;renderGradesListBody();}
 else if(select.dataset.listFilter==='task-status'){listModalState.taskStatus=select.value;renderTasksListBody();}
});

document.addEventListener('click',e=>{
 const b=e.target.closest('[data-open-list]');if(!b)return;
 if(b.dataset.openList==='tasks')openListModal('tasks',{status:b.dataset.taskStatus,opener:b});
 else openListModal(b.dataset.openList,{opener:b});
});

let s10InstallPrompt=null,s10WaitingWorker=null;

function s10Toast(message){
 const el=document.getElementById('s10Toast');if(!el)return;
 el.textContent=message;el.classList.add('show');
 clearTimeout(s10Toast._timer);s10Toast._timer=setTimeout(()=>el.classList.remove('show'),2800);
}

function s10Network(){
 const online=navigator.onLine;
 const el=document.getElementById('s10Network');
 if(el){el.textContent=online?'Онлайн':'Офлайн';el.classList.toggle('offline',!online);}
}

window.addEventListener('online',()=>{s10Network();s10Toast('Подключение к интернету восстановлено');});

window.addEventListener('offline',()=>{s10Network();s10Toast('Нет сети. Доступна сохранённая офлайн-версия');});

s10Network();

window.addEventListener('beforeinstallprompt',event=>{
 event.preventDefault();s10InstallPrompt=event;
 const button=document.getElementById('s10Install');if(button)button.hidden=false;
 const hint=document.getElementById('s10PwaHint');if(hint)hint.textContent='Установите приложение на устройство для запуска с главного экрана.';
});

document.getElementById('s10Install')?.addEventListener('click',async()=>{
 if(!s10InstallPrompt){s10Toast('В меню браузера выберите «Установить приложение» или «Добавить на главный экран».');return;}
 s10InstallPrompt.prompt();
 try{const choice=await s10InstallPrompt.userChoice;s10Toast(choice.outcome==='accepted'?'Приложение добавлено':'Установку можно выполнить позже');}catch{}
 s10InstallPrompt=null;document.getElementById('s10Install').hidden=true;
});

window.addEventListener('appinstalled',()=>{
 document.getElementById('s10Install').hidden=true;
 document.getElementById('s10PwaHint').textContent='Приложение установлено на устройство.';
 s10Toast('Student Diary установлен');
});

document.getElementById('s10Dismiss')?.addEventListener('click',()=>{
 document.getElementById('s10PwaBanner').hidden=true;
});

document.getElementById('s10UpdateNow')?.addEventListener('click',()=>{
 if(s10WaitingWorker)s10WaitingWorker.postMessage({type:'SKIP_WAITING'});
});

if('serviceWorker' in navigator && location.protocol!=='file:'){
 window.addEventListener('load',async()=>{
  try{
   const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/'});
   if(registration.waiting){s10WaitingWorker=registration.waiting;document.getElementById('s10Update').classList.add('show');}
   registration.addEventListener('updatefound',()=>{
    const worker=registration.installing;
    worker?.addEventListener('statechange',()=>{
     if(worker.state==='installed'&&navigator.serviceWorker.controller){
      s10WaitingWorker=registration.waiting||worker;
      document.getElementById('s10Update').classList.add('show');
     }
    });
   });
   navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload());
  }catch(error){console.warn('PWA service worker registration failed:',error);}
 });
}

(function(){const launch=$('launchScreen');const hide=()=>{if(!launch)return;launch.classList.add('is-hidden');setTimeout(()=>launch.remove(),550);};if(document.readyState==='complete')setTimeout(hide,650);else window.addEventListener('load',()=>setTimeout(hide,500),{once:true});setTimeout(hide,1200);
const grid=$('calendarGrid');let sx=0,sy=0;grid?.addEventListener('touchstart',e=>{if(e.touches.length===1){sx=e.touches[0].clientX;sy=e.touches[0].clientY;}},{passive:true});grid?.addEventListener('touchend',e=>{if(!sx)return;const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;sx=0;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.25)(dx<0?$('nextMonth'):$('prevMonth'))?.click();},{passive:true});
if('IntersectionObserver'in window){const sections=['overview','calendarSection','analyticsSection','gameSection','tasksSection','notesSection','timetableSection','focusSection','aiCenterSection'].map(id=>$(id)).filter(Boolean);const observer=new IntersectionObserver(entries=>{const top=entries.filter(x=>x.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];if(top)document.querySelectorAll('.side-rail .rail-link[data-jump]').forEach(x=>x.classList.toggle('active',x.dataset.jump===top.target.id));},{rootMargin:'-18% 0px -65% 0px',threshold:[0,.15,.35,.6]});sections.forEach(s=>observer.observe(s));}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&typeof s6CheckReminders==='function')s6CheckReminders();});})();

function s12InitProfile(){
 const p=studentProfile||{};
 $('s12Birth').value=p.birthDate||'';$('s12Major').value=p.major||'';
 $('s12Timezone').value=s12Prefs.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
 $('s12WeekStart').value=String(s12Prefs.weekStart??1);
}

$('s12SaveProfile').addEventListener('click',()=>{
 studentProfile={...studentProfile,birthDate:$('s12Birth').value,major:$('s12Major').value.trim()};
 s12Prefs={...s12Prefs,timezone:$('s12Timezone').value,weekStart:Number($('s12WeekStart').value)};
 persistStage4();s12SavePrefs();if(s9User)s12QueueSync();
 toast('Профиль и предпочтения сохранены');
});

$('s12ExportAudit').addEventListener('click',()=>{
 const blob=new Blob([JSON.stringify({createdAt:new Date().toISOString(),user:s9User?.email||null,logs},null,2)],{type:'application/json'});
 const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download='student-diary-audit.json';a.click();URL.revokeObjectURL(url);
});

$('s12RunChecks').addEventListener('click',async()=>{
 const checks=[
  ['Браузер JavaScript',typeof Promise!=='undefined'],
  ['Локальное хранилище',(()=>{try{localStorage.setItem('__s20','1');localStorage.removeItem('__s20');return true;}catch{return false;}})()],
  ['Сеть',navigator.onLine],
  ['Service Worker','serviceWorker'in navigator],
  ['Push API','PushManager'in window],
  ['HTTPS / безопасный контекст',window.isSecureContext],
  ['Сервер API',false]
 ];
 try{const r=await fetch('/api/health');checks[6][1]=r.ok;}catch{}
 $('s12Checks').innerHTML=checks.map(([name,ok])=>`<div>${ok?'✓':'!'} ${escapeHTML(name)} — ${ok?'готово':'требует внимания'}</div>`).join('');
});
