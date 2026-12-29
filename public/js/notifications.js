'use strict';

/* Student Diary Pro — Notifications: local reminders, overdue detection and weekly insights. */

const S6_KEY='studentDiary.stage6';

let s6State={enabled:true,notices:[],sent:{}};

try{const saved=JSON.parse(localStorage.getItem(S6_KEY)||'null');if(saved&&typeof saved==='object')s6State={...s6State,...saved};}catch{}

function s6Save(){try{stateSet(S6_KEY,JSON.stringify(s6State));}catch{}}

function s6ReloadState(){
 s6State={enabled:true,notices:[],sent:{}};
 try{const saved=JSON.parse(stateGet(S6_KEY)||'null');if(saved&&typeof saved==='object')s6State={...s6State,...saved};}catch{}
 if(typeof s6RenderNotices==='function'){s6RenderNotices();s6RenderPermission();s6RenderInsights();}
}

function s6Esc(v){return safeText(String(v??''));}

function s6DateKey(d){const x=new Date(d);return Number.isNaN(x.getTime())?'':x.toISOString().slice(0,10);}

function s6PushNotice(key,title,message,icon='◷'){
  if(s6State.sent[key])return;
  s6State.sent[key]=Date.now();
  s6State.notices.unshift({id:key,title,message,icon,created:Date.now(),read:false});
  s6State.notices=s6State.notices.slice(0,30);
  s6Save();
  if(s6State.browserEnabled && 'Notification' in window && Notification.permission==='granted'){
    try{if('serviceWorker' in navigator){navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,{body:message,tag:key,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',data:{url:'/'}})).catch(()=>{});}else new Notification(title,{body:message,tag:key});}catch{}
  }
}

function s6CheckReminders(){
  if(!s6State.enabled)return;
  const now=new Date(),end=new Date(now.getTime()+24*60*60*1000);
  (Array.isArray(events)?events:[]).forEach(ev=>{
    const d=new Date(ev.date);if(!Number.isNaN(d.getTime())&&d>=now&&d<=end){
      const key=`event-${ev.id}-${s6DateKey(ev.date)}`;
      s6PushNotice(key,`Скоро: ${ev.title}`,`${ev.type||'Событие'} · ${d.toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`,'▦');
    }
  });
  const today=s6DateKey(now);
  (Array.isArray(tasks)?tasks:[]).filter(t=>t.status!=='done'&&t.due).forEach(t=>{
    const due=s6DateKey(t.due);
    if(due&&due<=today){
      const key=`task-${t.reminderKey??t.id}-${due}`;
      s6PushNotice(key,due<today?'Просроченная задача':'Задача на сегодня',t.title,'✓');
    }
  });
  s6RenderNotices();s6RenderInsights();s6RenderPermission();
}

function s6RenderPermission(){
  const el=$('s6Permission');if(!el)return;
  if(!('Notification' in window)){el.textContent='Браузерные уведомления недоступны';return;}
  el.textContent=Notification.permission==='granted'?'Браузерные уведомления включены':Notification.permission==='denied'?'Разрешение заблокировано':'Можно включить браузерные уведомления';
}

function s6RenderNotices(){
  const el=$('s6NoticeList');if(!el)return;
  el.innerHTML=s6State.notices.length?s6State.notices.map(n=>`<div class="s6-notice"><span class="s6-notice-icon">${s6Esc(n.icon||'◷')}</span><div><b>${s6Esc(n.title)}</b><p>${s6Esc(n.message)}</p><time>${new Date(n.created).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</time></div><button type="button" data-s6-remove="${s6Esc(n.id)}" aria-label="Удалить уведомление">×</button></div>`).join(''):'<div class="s6-empty">Пока уведомлений нет. Нажмите «Проверить сейчас».</div>';
}

function s6RenderInsights(){
  if(!$('s6WeekBars'))return;
  const now=new Date(),start=new Date(now);start.setDate(now.getDate()-6);start.setHours(0,0,0,0);
  const recentEvents=(Array.isArray(events)?events:[]).filter(e=>{const d=new Date(e.date);return !Number.isNaN(d.getTime())&&d>=start&&d<=now;});
  const done=tasks.filter(t=>t.status==='done').length;
  const avg=grades.length?grades.reduce((s,g)=>s+Number(g.score),0)/grades.length:null;
  $('s6EventsMetric').textContent=recentEvents.length;
  $('s6DoneMetric').textContent=done;
  $('s6GradeMetric').textContent=avg===null?'—':avg.toFixed(2).replace('.',',');
  $('s6WeekLabel').textContent=`${start.toLocaleDateString('ru-RU',{day:'numeric',month:'short'})} — сегодня`;
  const days=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
  const counts=Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return {label:days[d.getDay()],count:recentEvents.filter(e=>s6DateKey(e.date)===s6DateKey(d)).length};});
  const max=Math.max(1,...counts.map(x=>x.count));
  $('s6WeekBars').innerHTML=counts.map(x=>`<div class="s6-bar-row"><span>${x.label}</span><div class="s6-bar"><i style="width:${x.count/max*100}%"></i></div><b>${x.count}</b></div>`).join('');
  const pending=tasks.filter(t=>t.status!=='done').length;
  let tip='Хороший момент, чтобы проверить план на ближайшие дни.';
  if(!events.length&&!tasks.length)tip='Добавьте несколько событий и задач — здесь появится обзор вашей учебной недели.';
  else if(pending>5)tip=`Сейчас открыто ${pending} задач. Попробуйте выбрать 1–2 самых важных дела и начать с них.`;
  else if(recentEvents.length===0)tip='На этой неделе пока нет завершённых записей в календаре. Проверьте, всё ли важное запланировано.';
  else tip=`За последние 7 дней у вас ${recentEvents.length} событий. Продолжайте распределять нагрузку равномерно.`;
  $('s6StudyTip').textContent=tip;
  const ordered=grades.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).slice(-8);
  $('s6GradeTrend').innerHTML=ordered.length?ordered.map((g,i)=>`<div class="s6-trend-item" title="${s6Esc(g.subject)}: ${Number(g.score)}"><b>${Number(g.score)}</b><div class="s6-trend-bar" style="height:${Math.max(8,Number(g.score)/5*72)}px"></div><small>${i+1}</small></div>`).join(''):'<div class="s6-empty" style="width:100%">Добавьте оценки, чтобы увидеть динамику.</div>';
  const attention=[];
  const today=s6DateKey(now);
  tasks.filter(t=>t.status!=='done'&&t.due&&s6DateKey(t.due)<today).forEach(t=>attention.push({title:'Просроченная задача',message:t.title,icon:'!'}));
  tasks.filter(t=>t.status!=='done'&&t.due&&s6DateKey(t.due)===today).forEach(t=>attention.push({title:'Срок сегодня',message:t.title,icon:'◷'}));
  const next=events.filter(e=>{const d=new Date(e.date);return d>=now&&d<=new Date(now.getTime()+3*86400000);}).sort((a,b)=>new Date(a.date)-new Date(b.date));
  next.slice(0,3).forEach(e=>attention.push({title:'Скоро в календаре',message:`${e.title} · ${new Date(e.date).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`,icon:'▦'}));
  const seenAttention=new Set(),attentionShown=attention.filter(x=>{const key=`${x.title}|${x.message}`;if(seenAttention.has(key))return false;seenAttention.add(key);return true;});
  $('s6Attention').innerHTML=attentionShown.length?attentionShown.slice(0,8).map(x=>`<div class="s6-notice"><span class="s6-notice-icon">${x.icon}</span><div><b>${s6Esc(x.title)}</b><p>${s6Esc(x.message)}</p></div></div>`).join(''):'<div class="s6-empty">Срочных дел не найдено. Отличная работа!</div>';
}

$('s6ReminderToggle').checked=!!s6State.enabled;

$('s6ReminderToggle').addEventListener('change',e=>{s6State.enabled=e.target.checked;s6Save();if(s6State.enabled)s6CheckReminders();toast(s6State.enabled?'Напоминания включены':'Напоминания выключены');});

$('s6EnableBtn').addEventListener('click',async()=>{
  if(!('Notification' in window)){toast('Этот браузер не поддерживает уведомления','error');return;}
  try{const permission=await Notification.requestPermission();s6State.browserEnabled=permission==='granted';s6Save();s6RenderPermission();toast(permission==='granted'?'Браузерные уведомления разрешены':'Разрешение на уведомления не получено',permission==='granted'?'success':'error');}
  catch{toast('Не удалось запросить разрешение','error');}
});

$('s6CheckBtn').addEventListener('click',()=>{s6CheckReminders();s6RenderNotices();toast('Проверка завершена');});

$('s6ClearBtn').addEventListener('click',()=>{s6State.notices=[];s6Save();s6RenderNotices();toast('Центр уведомлений очищен');});

$('s6NoticeList').addEventListener('click',e=>{const b=e.target.closest('[data-s6-remove]');if(!b)return;s6State.notices=s6State.notices.filter(n=>String(n.id)!==b.dataset.s6Remove);s6Save();s6RenderNotices();});

setInterval(s6CheckReminders,60000);
