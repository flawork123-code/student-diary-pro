'use strict';

/* Student Diary Pro — Gamification: levels, XP, activity streaks and study achievements. */

const GAME_LEVEL_TITLES=['Новичок','Ученик','Практикант','Исследователь','Отличник','Магистр','Эксперт','Архитектор знаний','Профессор','Легенда'];

const GAME_ACHIEVEMENTS=[
 {id:'first_event',icon:'✦',title:'Первый шаг',desc:'Добавить первую запись в календарь',target:1,legacy:true,value:stats=>events.length},
 {id:'five_events',icon:'▦',title:'Организатор',desc:'Создать 5 записей в календаре',target:5,legacy:true,value:stats=>events.length},
 {id:'first_done',icon:'✓',title:'Дело сделано',desc:'Выполнить первую запись календаря',target:1,legacy:true,value:stats=>stats.eventsDone},
 {id:'ten_done',icon:'⚡',title:'Стабильный темп',desc:'Выполнить 10 записей календаря',target:10,legacy:true,value:stats=>stats.eventsDone},
 {id:'task_finish',icon:'✔',title:'Исполнитель',desc:'Закрыть первую задачу',target:1,legacy:true,value:stats=>stats.ownTasksDone},
 {id:'grade_collector',icon:'★',title:'На пути к знаниям',desc:'Добавить первую оценку',target:1,legacy:true,value:stats=>stats.gradesCount},
 {id:'exam_ready',icon:'◎',title:'Готов к экзамену',desc:'Запланировать экзамен',target:1,legacy:true,value:stats=>stats.examCount},
 {id:'first_task',icon:'＋',title:'Первая задача',desc:'Создать первую задачу',target:1,value:stats=>stats.tasksCount},
 {id:'task_10',icon:'⚡',title:'В рабочем ритме',desc:'Выполнить 10 задач',target:10,value:stats=>stats.ownTasksDone},
 {id:'task_25',icon:'🏆',title:'Мастер списков',desc:'Выполнить 25 задач',target:25,value:stats=>stats.ownTasksDone},
 {id:'grade_five',icon:'🎯',title:'Отличный результат',desc:'Получить оценку 5',target:1,value:stats=>stats.fiveGrades},
 {id:'first_note',icon:'✎',title:'Конспект готов',desc:'Создать первую заметку',target:1,value:stats=>stats.notesCount},
 {id:'notes_5',icon:'📚',title:'Библиотека знаний',desc:'Создать 5 заметок',target:5,value:stats=>stats.notesCount},
 {id:'materials',icon:'📎',title:'Материалы под рукой',desc:'Прикрепить файл к задаче или заметке',target:1,value:stats=>stats.materialsUsed},
 {id:'focus_first',icon:'◷',title:'Первый фокус',desc:'Завершить первую учебную сессию',target:1,value:stats=>stats.focusCount},
 {id:'focus_60',icon:'⏱',title:'Час в фокусе',desc:'Провести 60 минут учебных сессий',target:60,value:stats=>stats.focusMinutes},
 {id:'focus_300',icon:'🔥',title:'Глубокая работа',desc:'Провести 300 минут учебных сессий',target:300,value:stats=>stats.focusMinutes},
 {id:'focus_days',icon:'📅',title:'Три дня с фокусом',desc:'Провести сессии в 3 разных дня',target:3,value:stats=>stats.focusDays},
 {id:'streak_3',icon:'⚡',title:'Серия из 3 дней',desc:'Заниматься 3 дня подряд',target:3,value:stats=>stats.bestStreak},
 {id:'streak_7',icon:'🏅',title:'Неделя подряд',desc:'Заниматься 7 дней подряд',target:7,value:stats=>stats.bestStreak},
 {id:'plan_first',icon:'▷',title:'План готов',desc:'Составить план подготовки',target:1,value:stats=>stats.planTotal},
 {id:'plan_5',icon:'✓',title:'Пять шагов',desc:'Выполнить 5 блоков плана',target:5,value:stats=>stats.planDone},
 {id:'level_5',icon:'👑',title:'Пятый уровень',desc:'Достичь 5 уровня',target:5,value:stats=>stats.level}
];

function gameActivityMap(){
 const map=new Map();
 const add=(value,weight=1)=>{
  if(!value)return;
  const date=new Date(value);if(Number.isNaN(date.getTime()))return;
  const key=localDayKey(date);map.set(key,(map.get(key)||0)+weight);
 };
 (Array.isArray(logs)?logs:[]).forEach(entry=>add(entry.time,1));
 (Array.isArray(focusData?.history)?focusData.history:[]).forEach(session=>add(session.endedAt||session.startedAt,2));
 (Array.isArray(notes)?notes:[]).forEach(note=>{add(note.createdAt,1);add(note.updatedAt,1);});
 (Array.isArray(tasks)?tasks:[]).forEach(task=>{if(task.completedAt)add(task.completedAt,2);});
 (Array.isArray(events)?events:[]).forEach(event=>{if(event.done&&event.doneAt)add(event.doneAt,1);});
 return map;
}

function gameStreaks(map){
 const keys=Array.from(map.keys()).sort();
 let best=0,run=0,previous=null;
 for(const key of keys){
  const time=new Date(`${key}T12:00:00`).getTime();
  if(previous!==null&&Math.round((time-previous)/86400000)===1)run+=1;else run=1;
  best=Math.max(best,run);previous=time;
 }
 const today=localDayKey();
 let cursor=new Date();cursor.setHours(12,0,0,0);
 if(!map.has(today)){cursor.setDate(cursor.getDate()-1);if(!map.has(localDayKey(cursor)))return {current:0,best};}
 let current=0;
 while(map.has(localDayKey(cursor))){current+=1;cursor.setDate(cursor.getDate()-1);}
 return {current,best};
}

function gameBaseStats(){
 const ownTasksDone=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='done'&&task.source!=='top-academy').length;
 const tasksCount=(Array.isArray(tasks)?tasks:[]).length;
 const allTasksDone=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='done').length;
 const eventsDone=(Array.isArray(events)?events:[]).filter(event=>event.done).length;
 const ownEventsDone=(Array.isArray(events)?events:[]).filter(event=>event.done&&event.source!=='top-academy').length;
 const examCount=(Array.isArray(events)?events:[]).filter(event=>event.type==='Экзамен').length;
 const subtasksDone=(Array.isArray(tasks)?tasks:[]).reduce((sum,task)=>sum+(Array.isArray(task.subtasks)?task.subtasks.filter(item=>item.done).length:0),0);
 const plan=Array.isArray(aiCenter?.plan)?aiCenter.plan:[];
 const planTotal=plan.length,planDone=plan.filter(item=>item.done).length;
 const focusSessions=Array.isArray(focusData?.history)?focusData.history:[];
 const focusMinutes=focusSessions.reduce((sum,session)=>sum+Number(session.minutes||0),0);
 const focusCount=focusSessions.length;
 const focusDays=new Set(focusSessions.map(session=>localDayKey(new Date(session.endedAt||session.startedAt)))).size;
 const notesCount=Array.isArray(notes)?notes.length:0;
 const gradesCount=Array.isArray(grades)?grades.length:0;
 const fiveGrades=(Array.isArray(grades)?grades:[]).filter(grade=>Number(grade.score)===5).length;
 const materialsUsed=(Array.isArray(logs)?logs:[]).filter(entry=>entry.action==='Вложение').length;
 const breakdown=[
  {label:'Выполненные задачи',xp:Math.min(50,ownTasksDone)*20,detail:`${ownTasksDone} задач`},
  {label:'Этапы задач',xp:Math.min(100,subtasksDone)*5,detail:`${subtasksDone} шагов`},
  {label:'Фокус-сессии',xp:Math.min(600,focusMinutes)*2,detail:`${focusMinutes} мин`},
  {label:'Заметки',xp:Math.min(50,notesCount)*10,detail:`${notesCount} заметок`},
  {label:'Оценки',xp:Math.min(200,gradesCount)*5,detail:`${gradesCount} оценок`},
  {label:'Блоки плана',xp:Math.min(100,planDone)*15,detail:`${planDone} блоков`},
  {label:'Календарь',xp:Math.min(50,ownEventsDone)*10,detail:`${ownEventsDone} записей`}
 ].filter(item=>item.xp>0);
 const xp=breakdown.reduce((sum,item)=>sum+item.xp,0);
 const level=Math.floor(Math.sqrt(xp/100))+1;
 const levelStartXp=100*Math.pow(level-1,2),nextLevelXp=100*Math.pow(level,2);
 const levelProgress=nextLevelXp>levelStartXp?Math.max(0,Math.min(100,(xp-levelStartXp)/(nextLevelXp-levelStartXp)*100)):0;
 const activeMap=gameActivityMap(),streaks=gameStreaks(activeMap);
 return {ownTasksDone,tasksCount,allTasksDone,eventsDone,ownEventsDone,examCount,subtasksDone,planTotal,planDone,focusMinutes,focusCount,focusDays,notesCount,gradesCount,fiveGrades,materialsUsed,breakdown,xp,level,levelTitle:GAME_LEVEL_TITLES[Math.min(level,10)-1],levelStartXp,nextLevelXp,levelProgress,activeMap,currentStreak:streaks.current,bestStreak:streaks.best};
}

function gameEnsureAchievements(){
 if(typeof s12Achievements==='undefined'||!s12Achievements||typeof s12Achievements!=='object')s12Achievements={};
 const stats=gameBaseStats();
 let changed=false;
 for(const def of GAME_ACHIEVEMENTS){
  def._value=Number(def.value(stats))||0;
  def._earned=Boolean(s12Achievements[def.id])||def._value>=def.target;
  if(def._earned&&!s12Achievements[def.id]){s12Achievements[def.id]=true;changed=true;}
 }
 if(changed)s12SavePrefs();
 return {stats,defs:GAME_ACHIEVEMENTS};
}

function gameAchievementsHtml(defs,legacy=false){
 const list=legacy?defs.filter(def=>def.legacy):defs;
 if(legacy)return list.map(def=>`<div class="s12-achievement ${def._earned?'':'locked'}"><span>${def._earned?'🏅':'🔒'} ${safeText(def.title)}<small style="display:block;color:var(--muted);margin-top:3px">${safeText(def.desc)}</small></span><b>${def._earned?'Получено':`${Math.min(def._value,def.target)} / ${def.target}`}</b></div>`).join('');
 return list.map(def=>{
  const percent=Math.max(0,Math.min(100,Math.round(Math.min(def._value,def.target)/def.target*100)));
  return `<div class="game-achievement ${def._earned?'is-earned':'is-locked'}" title="${escapeHTML(def.desc)}"><span class="game-achievement-icon">${def._earned?def.icon:'🔒'}</span><div class="game-achievement-body"><b>${safeText(def.title)}</b><small>${safeText(def.desc)}</small>${def._earned?'<em>Получено</em>':`<div class="game-achievement-progress"><i style="width:${percent}%"></i></div><em>${Math.min(def._value,def.target)} / ${def.target}</em>`}</div></div>`;
 }).join('');
}

function gameRenderAchievements(targetId,legacy=false){
 const host=$(targetId);if(!host)return;
 const {defs}=gameEnsureAchievements();
 host.innerHTML=gameAchievementsHtml(defs,legacy);
}

function gameRender(){
 const host=$('gameDashboard');if(!host)return;
 const {stats,defs}=gameEnsureAchievements();
 const earned=defs.filter(def=>def._earned).length;
 const days=[];
 for(let i=13;i>=0;i--){
  const date=new Date();date.setHours(12,0,0,0);date.setDate(date.getDate()-i);
  days.push({key:localDayKey(date),day:date.getDate(),weekday:date.toLocaleDateString('ru-RU',{weekday:'short'}),active:stats.activeMap.has(localDayKey(date))});
 }
 const breakdown=stats.breakdown.length?stats.breakdown.map(item=>`<div class="game-xp-source"><span>${escapeHTML(item.label)}</span><small>${escapeHTML(item.detail)}</small><b>+${item.xp} XP</b></div>`).join(''):'<div class="game-xp-source"><span>Пока нет XP</span><small>Начните с задачи, заметки или фокус-сессии</small><b>0 XP</b></div>';
 const statCards=[['Задач выполнено',stats.ownTasksDone],['Минут в фокусе',stats.focusMinutes],['Заметок',stats.notesCount],['Блоков плана',stats.planDone],['Оценок',stats.gradesCount],['Дней активности',stats.activeMap.size]];
 host.innerHTML=`<div class="game-top">
  <article class="game-card game-level-card"><div class="game-level-head"><div><span class="ai-eyebrow">УРОВЕНЬ ${stats.level}</span><h3>${escapeHTML(stats.levelTitle)}</h3></div><span class="game-level-badge">Lv. ${stats.level}</span></div>
   <div class="game-xp-row"><b>${stats.xp} XP</b><span>до следующего уровня: ${Math.max(0,stats.nextLevelXp-stats.xp)} XP</span></div>
   <div class="game-xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(stats.levelProgress)}"><i style="width:${stats.levelProgress.toFixed(1)}%"></i></div>
   <div class="game-xp-breakdown">${breakdown}</div>
  </article>
  <div class="game-side">
   <article class="game-card game-streak-card"><div class="game-card-head"><div><span class="ai-eyebrow">СЕРИЯ АКТИВНОСТИ</span><h3>${stats.currentStreak>0?`${stats.currentStreak} ${plural(stats.currentStreak,['день','дня','дней'])} подряд`:'Начните серию сегодня'}</h3></div><span class="game-streak-flame">${stats.currentStreak>0?'🔥':'✦'}</span></div>
    <p class="ai-muted">Лучшая серия: ${stats.bestStreak} ${plural(stats.bestStreak,['день','дня','дней'])}. Активность — это задачи, фокус, заметки, план и действия в дневнике.</p>
    <div class="game-days">${days.map(day=>`<span class="game-day${day.active?' is-active':''}" title="${escapeHTML(day.weekday)} ${day.day}${day.active?' · была активность':''}"><i></i><small>${day.day}</small></span>`).join('')}</div>
   </article>
   <article class="game-card game-stats-card"><div class="game-card-head"><div><span class="ai-eyebrow">УЧЕБНЫЙ ПУТЬ</span><h3>Ваши показатели</h3></div></div><div class="game-stat-grid">${statCards.map(([label,value])=>`<div class="game-stat"><span>${escapeHTML(label)}</span><b>${Number(value)||0}</b></div>`).join('')}</div></article>
  </div>
 </div>
 <article class="game-card game-achievements-card"><div class="game-card-head"><div><span class="ai-eyebrow">НАГРАДЫ</span><h3>Учебные достижения</h3></div><span class="ai-pill good">${earned} из ${defs.length}</span></div><p class="ai-muted">Достижения открываются за реальные действия. Полученные награды сохраняются в аккаунте и синхронизируются.</p><div class="game-achievements" id="gameAchievements">${gameAchievementsHtml(defs)}</div></article>`;
}
