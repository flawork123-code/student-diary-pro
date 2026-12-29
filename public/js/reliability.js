'use strict';

/* Student Diary Pro — Reliability center: backups, trash, change history, cloud revisions, devices, security and account recovery UI. */

const REL_TYPE_LABELS={event:'Запись календаря',task:'Задача',grade:'Оценка',goal:'Цель',note:'Заметка'};
let resetPasswordToken='';

function reliabilityInitialState(userId=null){return {userId,loaded:false,loading:false,error:'',overview:null,sessions:[],events:[],unread:0,history:null,historyError:'',passwordMessage:null};}
let reliabilityState=reliabilityInitialState(null);

function relTime(value){
 if(!value)return '—';
 const date=new Date(value);
 return Number.isNaN(date.getTime())?'—':date.toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
}

function reliabilityIntlTime(value){return relTime(value);}

function reliabilityUpdateBadge(){
 const badge=$('aiReliabilityTabBadge');if(!badge)return;
 const count=Number(reliabilityState.unread)||0;
 badge.hidden=!count;badge.textContent=String(count);
}

function reliabilityRenderAuth(){
 const badge=$('s9EmailBadge'),button=$('s9ResendVerify');
 if(!badge||!button)return;
 const user=typeof s9User!=='undefined'?s9User:null;
 if(!user){badge.textContent='';badge.className='s9-verify-badge';button.hidden=true;return;}
 badge.textContent=user.emailVerified?'Почта подтверждена':'Почта не подтверждена';
 badge.className='s9-verify-badge '+(user.emailVerified?'is-ok':'is-warn');
 button.hidden=Boolean(user.emailVerified);
 const configured=typeof s9EmailConfigured!=='undefined'&&s9EmailConfigured;
 button.disabled=!configured;
 button.title=configured?'Отправить письмо со ссылкой для подтверждения':'Почтовый сервис пока не настроен на сервере';
}

function reliabilityOnAuth(){
 const userId=typeof s9User!=='undefined'&&s9User?s9User.id:null;
 if(reliabilityState.userId===userId){
  reliabilityRenderAuth();
  if(userId&&!reliabilityState.loaded&&!reliabilityState.loading)reliabilityRefresh();
  return;
 }
 reliabilityState=reliabilityInitialState(userId);
 reliabilityUpdateBadge();reliabilityRenderAuth();reliabilityRender();
 if(userId)reliabilityRefresh();
}

function reliabilityEnsure(){
 if(!(typeof s9User!=='undefined'&&s9User))return;
 if(reliabilityState.loaded||reliabilityState.loading)return;
 reliabilityRefresh();
}

async function reliabilityRefresh(){
 if(!(typeof s9User!=='undefined'&&s9User)){
  reliabilityState=reliabilityInitialState(null);
  reliabilityUpdateBadge();reliabilityRenderAuth();reliabilityRender();
  return;
 }
 if(reliabilityState.loading)return;
 const userId=s9User.id;
 reliabilityState.loading=true;reliabilityState.error='';
 reliabilityRender();
 const results=await Promise.allSettled([
  s9Request('/reliability/overview',{method:'GET',headers:{}}),
  s9Request('/sessions',{method:'GET',headers:{}}),
  s9Request('/security/events',{method:'GET',headers:{}}),
  s9GetCloudHistory()
 ]);
 if(!(typeof s9User!=='undefined'&&s9User)||s9User.id!==userId)return;
 const errors=[];
 if(results[0].status==='fulfilled')reliabilityState.overview=results[0].value;else errors.push(results[0].reason?.message||'Не удалось получить состояние резервных копий.');
 if(results[1].status==='fulfilled')reliabilityState.sessions=Array.isArray(results[1].value.sessions)?results[1].value.sessions:[];else errors.push(results[1].reason?.message||'Не удалось загрузить устройства.');
 if(results[2].status==='fulfilled'){reliabilityState.events=Array.isArray(results[2].value.events)?results[2].value.events:[];reliabilityState.unread=Number(results[2].value.unread)||0;}else errors.push(results[2].reason?.message||'Не удалось загрузить события безопасности.');
 if(results[3].status==='fulfilled'&&results[3].value.ok){reliabilityState.history=results[3].value;reliabilityState.historyError='';}else{reliabilityState.historyError=results[3].status==='fulfilled'?(results[3].value.error||'Не удалось загрузить историю облака.'):(results[3].reason?.message||'Не удалось загрузить историю облака.');}
 reliabilityState.error=errors.join(' ');
 reliabilityState.loading=false;reliabilityState.loaded=true;
 reliabilityRender();reliabilityUpdateBadge();reliabilityRenderAuth();
}

function relRevisionReason(reason){
 const value=String(reason||'sync');
 if(value==='sync')return 'Синхронизация';
 if(value==='restore')return 'Восстановление';
 if(value.startsWith('restore:'))return `Восстановление версии ${value.split(':')[1]}`;
 return value.replace(/^[a-z]+:/,'');
}

function reliabilityGuestCard(title,text){
 return `<article class="ai-card rel-card rel-guest-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ОБЛАКО И БЕЗОПАСНОСТЬ</span><h3>${escapeHTML(title)}</h3></div></div><div class="ai-empty"><b>${escapeHTML(title)}</b>${escapeHTML(text)}<div class="ai-empty-actions"><button class="btn primary" type="button" data-rel="go-account">Войти в аккаунт</button></div></div></article>`;
}

function reliabilityRender(){
 const host=$('aiReliability');if(!host)return;
 const active=document.activeElement;
 if(active&&active.closest&&active.closest('#aiReliability')&&['INPUT','TEXTAREA','SELECT'].includes(active.tagName))return;
 const panel=$('aiPanelReliability');
 const isVisible=panel&&!panel.hidden;
 if(isVisible&&(typeof s9User!=='undefined'&&s9User)&&!reliabilityState.loaded&&!reliabilityState.loading)setTimeout(()=>reliabilityEnsure(),0);

 const user=typeof s9User!=='undefined'?s9User:null;
 let hasBackup=false,backupMeta=null;
 try{hasBackup=Boolean(stateGet(S8_BACKUP_KEY));backupMeta=JSON.parse(stateGet(S8_META_KEY)||'null');}catch{}
 const localBackupText=backupMeta?.time?`${relTime(backupMeta.time)}${backupMeta.size?' · '+backupMeta.size:''}`:'Копия ещё не создавалась';
 const serverBackup=reliabilityState.overview?.backup;
 const serverBackupText=user&&serverBackup?.enabled?(serverBackup.latestAt?`${relTime(serverBackup.latestAt)} · копий: ${serverBackup.count}`:'Создаётся автоматически'):'После входа в аккаунт';
 const trashItems=Array.isArray(trash)?trash:[];
 const trashHtml=trashItems.length?`<div class="rel-list">${trashItems.slice(0,20).map(entry=>`<div class="rel-row"><span class="rel-row-icon">${entry.type==='task'?'✓':entry.type==='grade'?'★':entry.type==='goal'?'◎':entry.type==='note'?'✎':'▦'}</span><div class="rel-row-body"><b>${safeText(entry.label)}</b><small>${escapeHTML(REL_TYPE_LABELS[entry.type]||'Запись')} · удалено ${escapeHTML(relTime(entry.deletedAt))}</small></div><button class="btn rel-small-btn" type="button" data-rel="trash-restore" data-id="${escapeHTML(entry.id)}">Восстановить</button></div>`).join('')}</div>${trashItems.length>20?`<p class="ai-muted">Показаны 20 из ${trashItems.length}. В корзине хранится до ${TRASH_LIMIT} записей.</p>`:''}`:'<div class="ai-empty"><b>Корзина пуста</b>Удалённые задачи, заметки, записи календаря, оценки и цели будут появляться здесь, чтобы их можно было восстановить.</div>';
 const logsHtml=logs.length?`<div class="rel-history">${logs.slice(0,30).map(entry=>`<div class="rel-history-row"><time>${escapeHTML(relTime(entry.time))}</time><div><b>${safeText(entry.action)}</b><span>${safeText(entry.title)}</span></div></div>`).join('')}</div>`:'<div class="ai-empty">История изменений пока пуста.</div>';

 const historyHtml=!user?'':reliabilityState.historyError?`<div class="ai-journal-warning error">${escapeHTML(reliabilityState.historyError)}</div>`:!reliabilityState.history?`<div class="ai-empty">Загружаем историю облака…</div>`:reliabilityState.history.revisions?.length?`<div class="rel-list">${reliabilityState.history.revisions.map(revision=>`<div class="rel-row"><span class="rel-row-icon">⟲</span><div class="rel-row-body"><b>Версия ${revision.revision}${revision.current?' · текущая':''}</b><small>${escapeHTML(relTime(revision.createdAt))} · ${escapeHTML(relRevisionReason(revision.reason))} · ${Number(revision.summary?.events)||0} событий, ${Number(revision.summary?.tasks)||0} задач, ${Number(revision.summary?.grades)||0} оценок</small></div><button class="btn rel-small-btn" type="button" data-rel="cloud-restore" data-revision="${revision.revision}" ${revision.current?'disabled':''}>${revision.current?'Актуальная':'Восстановить'}</button></div>`).join('')}</div><p class="ai-muted">Хранятся последние ${reliabilityState.history.retention||20} ревизий. Перед восстановлением создаётся локальная резервная копия.</p>`:'<div class="ai-empty">В облаке пока нет сохранённых версий.</div>';

 const sessionsHtml=!user?'':reliabilityState.loading&&!reliabilityState.sessions.length?'<div class="ai-empty">Загружаем устройства…</div>':reliabilityState.sessions.length?`<div class="rel-list">${reliabilityState.sessions.map(session=>`<div class="rel-row"><span class="rel-row-icon">${session.current?'●':'○'}</span><div class="rel-row-body"><b>${safeText(session.label||'Устройство')}${session.current?' · это устройство':''}</b><small>${session.ip?escapeHTML(session.ip)+' · ':''}активность: ${escapeHTML(relTime(session.lastSeenAt))} · вход: ${escapeHTML(relTime(session.createdAt))}</small></div><button class="btn rel-small-btn" type="button" data-rel="session-revoke" data-id="${escapeHTML(session.id)}" data-current="${session.current?'1':'0'}">Завершить</button></div>`).join('')}</div>`:'<div class="ai-empty">Активных сессий не найдено.</div>';
 const unread=Number(reliabilityState.unread)||0;
 const eventsHtml=!user?'':reliabilityState.events.length?`<div class="rel-list">${reliabilityState.events.slice(0,15).map(event=>`<div class="rel-row ${event.read?'':'is-unread'}"><span class="rel-row-icon">${event.read?'○':'●'}</span><div class="rel-row-body"><b>${safeText(event.message)}</b><small>${escapeHTML(relTime(event.createdAt))}${event.meta?.ip?' · IP '+escapeHTML(event.meta.ip):''}</small></div></div>`).join('')}</div>`:'<div class="ai-empty">Событий безопасности пока нет.</div>';
 const emailConfigured=Boolean(reliabilityState.overview?.emailConfigured);
 const verified=Boolean(user?.emailVerified);
 const verifyHtml=user?`<div class="rel-verify"><div><b>${safeText(user.email)}</b><small>${verified?'Электронная почта подтверждена.':'Электронная почта пока не подтверждена.'}</small></div><span class="ai-pill ${verified?'good':'warn'}">${verified?'Подтверждена':'Не подтверждена'}</span>${verified?'':`<button class="btn rel-small-btn" type="button" data-rel="email-resend" ${emailConfigured?'':'disabled'} title="${emailConfigured?'Отправить письмо для подтверждения':'Почтовый сервис не настроен'}">Отправить письмо</button>`}</div>${emailConfigured?'':'<p class="ai-muted">Почтовый сервис на сервере не настроен: письма для подтверждения почты и восстановления пароля пока не отправляются.</p>'}`:'';
 const passwordMessage=reliabilityState.passwordMessage;
 const passwordHtml=!user?'':`<form id="relPasswordForm" class="rel-password-form"><label class="s9-field">Текущий пароль<input id="relCurrentPassword" type="password" autocomplete="current-password" required minlength="10" maxlength="128"></label><label class="s9-field">Новый пароль<input id="relNewPassword" type="password" autocomplete="new-password" required minlength="10" maxlength="128" placeholder="Не менее 10 символов"></label><label class="s9-field">Повторите новый пароль<input id="relNewPassword2" type="password" autocomplete="new-password" required minlength="10" maxlength="128"></label><div class="rel-actions"><button class="btn primary" type="submit">Сменить пароль</button><button class="btn" type="button" data-rel="forgot-open">Забыли пароль?</button></div><div class="s9-message ${passwordMessage?.type||''}" id="relPasswordMessage">${escapeHTML(passwordMessage?.text||'После смены пароля все другие сессии будут завершены.')}</div></form>`;

 let cloudCards='';
 if(!user){
  cloudCards=`<div class="rel-grid">${reliabilityGuestCard('Облачная история версий','Войдите в аккаунт, чтобы увидеть сохранённые ревизии и откатиться к предыдущей версии дневника.')}${reliabilityGuestCard('Устройства и безопасность','После входа здесь появятся активные устройства, завершение сессий, события безопасности и подтверждение почты.')}</div>`;
 }else{
  cloudCards=`<div class="rel-grid">
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ОБЛАКО</span><h3>История версий</h3></div><button class="btn rel-small-btn" type="button" data-rel="cloud-refresh">↻ Обновить</button></div><p class="ai-muted">Каждая синхронизация сохраняет ревизию дневника. Можно вернуться к предыдущей версии, не теряя текущую локальную копию.</p>${historyHtml}</article>
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">АУДИТ</span><h3>История изменений</h3></div><button class="btn rel-small-btn" type="button" data-rel="open-log">Открыть журнал</button></div><p class="ai-muted">Последние действия с задачами, календарём, оценками и планом подготовки.</p>${logsHtml}</article>
  </div>
  <div class="rel-grid one">
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ДОСТУП</span><h3>Активные устройства</h3></div><div class="ai-card-actions"><button class="btn rel-small-btn" type="button" data-rel="sessions-revoke-others">Завершить другие</button><button class="btn danger rel-small-btn" type="button" data-rel="sessions-revoke-all">Завершить все</button></div></div><p class="ai-muted">Сессии, открытые в разных браузерах и на разных устройствах. Завершение сессии требует повторного входа на этом устройстве.</p>${sessionsHtml}</article>
  </div>
  <div class="rel-grid">
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">БЕЗОПАСНОСТЬ</span><h3>События и почта</h3></div>${unread?`<button class="btn rel-small-btn" type="button" data-rel="security-read">Отметить прочитанными (${unread})</button>`:''}</div>${verifyHtml}${eventsHtml}</article>
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ПАРОЛЬ</span><h3>Смена пароля</h3></div></div>${passwordHtml}</article>
  </div>`;
 }

 if(reliabilityState.error)host.innerHTML=`<div class="ai-journal-warning error">${escapeHTML(reliabilityState.error)}</div>${localHtml()}${cloudCards}`;
 else host.innerHTML=`${localHtml()}${cloudCards}`;

 function localHtml(){
  return `<div class="rel-grid">
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">РЕЗЕРВНОЕ КОПИРОВАНИЕ</span><h3>Резервные копии</h3></div><span class="ai-pill good">Автосохранение</span></div>
    <p class="ai-muted">Локальная копия обновляется автоматически после изменений. Сервер дополнительно создаёт резервные копии базы по расписанию.</p>
    <div class="rel-facts"><div><span>Локальная копия</span><b>${escapeHTML(localBackupText)}</b></div><div><span>Копии на сервере</span><b>${escapeHTML(serverBackupText)}</b></div></div>
    <div class="rel-actions"><button class="btn primary" type="button" data-rel="backup-now">Создать копию</button><button class="btn" type="button" data-rel="backup-download">Скачать JSON</button><button class="btn" type="button" data-rel="backup-restore" ${hasBackup?'':'disabled'}>Восстановить копию</button></div>
   </article>
   <article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ВОССТАНОВЛЕНИЕ</span><h3>Корзина</h3></div><span class="ai-pill">${trashItems.length}</span></div>
    <p class="ai-muted">Удалённые записи сохраняются здесь и синхронизируются между устройствами. Восстановите запись или очистите корзину окончательно.</p>
    ${trashHtml}
    ${trashItems.length?'<div class="rel-actions"><button class="btn danger" type="button" data-rel="trash-clear">Очистить корзину</button></div>':''}
   </article>
  </div>
  ${user?'':`<div class="rel-grid one"><article class="ai-card rel-card"><div class="ai-card-head"><div><span class="ai-eyebrow">АУДИТ</span><h3>История изменений</h3></div><button class="btn rel-small-btn" type="button" data-rel="open-log">Открыть журнал</button></div><p class="ai-muted">Последние действия с задачами, календарём, оценками и планом подготовки.</p>${logsHtml}</article></div>`}`;
 }
}

function reliabilityWarn(message){if(typeof toast==='function')toast(message,'error');}

function reliabilityRestoreTrash(id){
 const entry=trash.find(item=>String(item.id)===String(id));if(!entry)return;
 const type=entry.type,data=JSON.parse(JSON.stringify(entry.data||{}));
 if(type==='event'){
  if(events.some(item=>Number(item.id)===Number(data.id)))data.id=Math.max(0,...events.map(item=>Number(item.id)||0))+1;
  events.push(data);persist();
 }else if(type==='task'){
  if(tasks.some(item=>Number(item.id)===Number(data.id)))data.id=nextId(tasks);
  if(!Array.isArray(data.subtasks))data.subtasks=[];
  tasks.push(data);persistStage4();
 }else if(type==='grade'){
  if(grades.some(item=>Number(item.id)===Number(data.id)))data.id=nextId(grades);
  grades.push(data);persistStage4();
 }else if(type==='goal'){
  if(semesterGoals.some(item=>Number(item.id)===Number(data.id)))data.id=nextId(semesterGoals);
  semesterGoals.push(data);persistStage4();
 }else if(type==='note'){
  if(notes.some(item=>Number(item.id)===Number(data.id)))data.id=nextId(notes);
  data.uid=String(data.uid||'').trim()||String(data.id);
  if(!data.uid||notes.some(item=>String(item.uid||'')===data.uid))data.uid=noteNewUid();
  notes.push(data);persistNotes();
 }else return;
 trash=trash.filter(item=>String(item.id)!==String(id));persistTrash();
 log('Восстановление',`${REL_TYPE_LABELS[type]||'Запись'}: ${entry.label}`);
 renderAll();reliabilityRender();toast('Запись восстановлена из корзины');
}

function reliabilityClearTrash(){
 if(!trash.length){toast('Корзина уже пуста');return;}
 if(!confirm('Очистить корзину? Восстановить эти записи будет нельзя.'))return;
 trash=[];persistTrash();log('Очистка','Корзина очищена');
 renderAll();reliabilityRender();toast('Корзина очищена');
}

async function reliabilityRestoreRevision(revision){
 if(!revision)return;
 if(!confirm(`Восстановить облачную версию ${revision}? Текущие данные будут заменены. Перед этим будет создана локальная резервная копия.`))return;
 toast('Восстанавливаем облачную версию…');
 const result=await s9RestoreCloudRevision(revision);
 if(!result.ok){reliabilityWarn(result.error||'Не удалось восстановить облачную версию.');return;}
 toast(`Облачная версия ${revision} восстановлена`);
 reliabilityState.loaded=false;
 await reliabilityRefresh();
}

async function reliabilityRevokeSession(id,current){
 if(!id)return;
 if(!confirm(current?'Завершить текущую сессию? Потребуется войти снова.':'Завершить сессию на этом устройстве?'))return;
 try{
  const result=await s9Request(`/sessions/${encodeURIComponent(id)}`,{method:'DELETE'});
  if(result.current||current){toast('Текущая сессия завершена. Войдите снова.');await s9RefreshSession();}
  else{toast('Сессия завершена');await reliabilityRefresh();}
 }catch(error){reliabilityWarn(error.message||'Не удалось завершить сессию.');}
}

async function reliabilityRevokeOthers(){
 if(!confirm('Завершить все другие сессии? На этом устройстве вы останетесь в аккаунте.'))return;
 try{const result=await s9Request('/sessions/revoke-others',{method:'POST',body:'{}'});toast(`Завершено других сессий: ${result.revoked||0}`);await reliabilityRefresh();}
 catch(error){reliabilityWarn(error.message||'Не удалось завершить другие сессии.');}
}

async function reliabilityRevokeAll(){
 if(!confirm('Завершить все сессии, включая текущую? Потребуется войти заново.'))return;
 try{const result=await s9Request('/sessions/revoke-all',{method:'POST',body:'{}'});toast(`Все сессии завершены: ${result.revoked||0}`);await s9RefreshSession();}
 catch(error){reliabilityWarn(error.message||'Не удалось завершить все сессии.');}
}

async function reliabilityMarkSecurityRead(){
 try{await s9Request('/security/events/read',{method:'POST',body:'{}'});toast('Уведомления безопасности отмечены прочитанными');await reliabilityRefresh();}
 catch(error){reliabilityWarn(error.message||'Не удалось отметить события.');}
}

async function reliabilityResendVerification(){
 const user=typeof s9User!=='undefined'?s9User:null;if(!user)return;
 if(!(typeof s9EmailConfigured!=='undefined'&&s9EmailConfigured)){reliabilityWarn('Почтовый сервис пока не настроен на сервере.');return;}
 const accountButton=$('s9ResendVerify'),tabButton=document.querySelector('#aiReliability [data-rel="email-resend"]');
 for(const button of [accountButton,tabButton])if(button)button.disabled=true;
 try{await s9Request('/auth/resend-verification',{method:'POST',body:'{}'});toast(`Письмо для подтверждения отправлено на ${user.email}`);}
 catch(error){reliabilityWarn(error.message||'Не удалось отправить письмо.');}
 finally{for(const button of [accountButton,tabButton])if(button)button.disabled=false;reliabilityRenderAuth();}
}

function reliabilitySetPasswordMessage(text,type=''){
 reliabilityState.passwordMessage={text,type};
 const el=$('relPasswordMessage');if(el){el.textContent=text;el.className='s9-message'+(type?' '+type:'');}
}

async function reliabilityChangePassword(form){
 const current=form.querySelector('#relCurrentPassword')?.value||'';
 const next=form.querySelector('#relNewPassword')?.value||'';
 const repeat=form.querySelector('#relNewPassword2')?.value||'';
 if(next.length<10){reliabilitySetPasswordMessage('Новый пароль должен содержать не менее 10 символов.','error');return;}
 if(next!==repeat){reliabilitySetPasswordMessage('Пароли не совпадают.','error');return;}
 reliabilitySetPasswordMessage('Меняем пароль…','');
 try{
  const result=await s9Request('/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword:current,newPassword:next})});
  reliabilitySetPasswordMessage(`Пароль изменён. Завершено других сессий: ${result.revokedSessions||0}.`,'ok');
  form.reset();
  await reliabilityRefresh();
  reliabilitySetPasswordMessage(`Пароль изменён. Завершено других сессий: ${result.revokedSessions||0}.`,'ok');
 }catch(error){reliabilitySetPasswordMessage(error.message||'Не удалось изменить пароль.','error');}
}

/* ---------- Password recovery modal ---------- */

function relResetMsg(text,type=''){
 const el=$('passwordResetMessage');if(!el)return;
 el.textContent=text;el.className='s9-message'+(type?' '+type:'');
}

function openPasswordResetModal(mode='request',token=''){
 resetPasswordToken=mode==='complete'?String(token||''):'';
 const requestBlock=$('passwordResetRequestBlock'),completeBlock=$('passwordResetCompleteBlock');
 if(requestBlock)requestBlock.hidden=mode!=='request';
 if(completeBlock)completeBlock.hidden=mode!=='complete';
 const title=$('passwordResetTitle');if(title)title.textContent=mode==='complete'?'Новый пароль':'Восстановление пароля';
 relResetMsg(mode==='request'?'Укажите почту, к которой привязан аккаунт.':'Придумайте новый пароль для аккаунта.');
 if(mode==='request'){
  const emailInput=$('passwordResetEmail');
  if(emailInput&&!emailInput.value&&$('s9Email')?.value)emailInput.value=$('s9Email').value;
 }
 if(typeof openModal==='function')openModal('passwordResetModal');
}

function closePasswordResetModal(){
 resetPasswordToken='';
 if(typeof closeModal==='function')closeModal('passwordResetModal');
 relResetMsg('');
}

async function relRequestPasswordReset(event){
 event.preventDefault();
 const email=String($('passwordResetEmail')?.value||'').trim();
 if(!email)return;
 const button=$('passwordResetRequestBtn');if(button)button.disabled=true;
 relResetMsg('Отправляем письмо…');
 try{
  await s9Request('/auth/forgot-password',{method:'POST',body:JSON.stringify({email})});
  relResetMsg('Если аккаунт с такой почтой существует, письмо отправлено. Проверьте почту и папку «Спам».','ok');
 }catch(error){relResetMsg(error.message||'Не удалось отправить письмо.','error');}
 finally{if(button)button.disabled=false;}
}

async function relCompletePasswordReset(event){
 event.preventDefault();
 const password=String($('passwordResetNew')?.value||''),repeat=String($('passwordResetConfirm')?.value||'');
 if(password.length<10){relResetMsg('Пароль должен содержать не менее 10 символов.','error');return;}
 if(password!==repeat){relResetMsg('Пароли не совпадают.','error');return;}
 if(!resetPasswordToken){relResetMsg('Ссылка для восстановления недействительна. Запросите новую.','error');return;}
 const button=$('passwordResetSubmitBtn');if(button)button.disabled=true;
 relResetMsg('Сохраняем новый пароль…');
 try{
  await s9Request('/auth/reset-password',{method:'POST',body:JSON.stringify({token:resetPasswordToken,password})});
  resetPasswordToken='';
  $('passwordResetNew').value='';$('passwordResetConfirm').value='';
  const requestBlock=$('passwordResetRequestBlock'),completeBlock=$('passwordResetCompleteBlock');
  if(requestBlock)requestBlock.hidden=true;if(completeBlock)completeBlock.hidden=true;
  relResetMsg('Пароль изменён. Все сессии завершены — войдите с новым паролем.','ok');
  if(typeof s9User!=='undefined'&&s9User){await s9RefreshSession();}
  else if(typeof s9RenderAuth==='function'){s9Mode='login';s9RenderAuth();}
 }catch(error){relResetMsg(error.message||'Не удалось изменить пароль.','error');}
 finally{if(button)button.disabled=false;}
}

async function relVerifyEmailToken(token){
 try{
  await s9Request('/auth/verify-email',{method:'POST',body:JSON.stringify({token})});
  toast('Электронная почта подтверждена');
  if(typeof s9RefreshSession==='function')await s9RefreshSession();
  else if(typeof s9RenderAuth==='function')s9RenderAuth();
 }catch(error){toast(error.message||'Не удалось подтвердить почту','error');}
}

function relCleanAuthQuery(){
 try{
  const url=new URL(location.href);
  if(!url.searchParams.has('verifyEmail')&&!url.searchParams.has('resetPassword'))return;
  url.searchParams.delete('verifyEmail');url.searchParams.delete('resetPassword');
  history.replaceState(null,'',url.pathname+(url.searchParams.toString()?'?'+url.searchParams.toString():'')+url.hash);
 }catch{}
}

/* ---------- Event wiring ---------- */

$('aiReliability')?.addEventListener('click',event=>{
 const button=event.target.closest('[data-rel]');if(!button)return;
 const action=button.dataset.rel;
 if(action==='go-account'){if(typeof aiJumpTo==='function')aiJumpTo('accountSection');}
 else if(action==='backup-now'){s8Snapshot(false);reliabilityRender();}
 else if(action==='backup-download'){s8Download();}
 else if(action==='backup-restore'){s8Restore();reliabilityRender();}
 else if(action==='trash-restore'){reliabilityRestoreTrash(button.dataset.id);}
 else if(action==='trash-clear'){reliabilityClearTrash();}
 else if(action==='cloud-restore'){reliabilityRestoreRevision(Number(button.dataset.revision));}
 else if(action==='cloud-refresh'){reliabilityRefresh();}
 else if(action==='session-revoke'){reliabilityRevokeSession(button.dataset.id,button.dataset.current==='1');}
 else if(action==='sessions-revoke-others'){reliabilityRevokeOthers();}
 else if(action==='sessions-revoke-all'){reliabilityRevokeAll();}
 else if(action==='security-read'){reliabilityMarkSecurityRead();}
 else if(action==='email-resend'){reliabilityResendVerification();}
 else if(action==='forgot-open'){openPasswordResetModal('request');}
 else if(action==='open-log'){if(typeof openLog==='function')openLog();}
});

$('aiReliability')?.addEventListener('submit',event=>{
 if(event.target.id==='relPasswordForm'){event.preventDefault();reliabilityChangePassword(event.target);}
});

$('s9ResendVerify')?.addEventListener('click',reliabilityResendVerification);
$('s9Forgot')?.addEventListener('click',()=>openPasswordResetModal('request'));
$('passwordResetRequestForm')?.addEventListener('submit',relRequestPasswordReset);
$('passwordResetCompleteForm')?.addEventListener('submit',relCompletePasswordReset);
$('passwordResetBack')?.addEventListener('click',closePasswordResetModal);

setTimeout(function initReliabilityLinks(){
 const params=new URLSearchParams(location.search);
 const verifyToken=params.get('verifyEmail'),reset=params.get('resetPassword');
 if(!verifyToken&&!reset)return;
 relCleanAuthQuery();
 if(verifyToken)relVerifyEmailToken(verifyToken);
 if(reset)openPasswordResetModal('complete',reset);
},0);
