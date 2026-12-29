'use strict';

/* Student Diary Pro — Bootstrap: render/persistence wrappers and startup sequence. */

function renderAll(){render();renderCalendar();renderAnalytics();if(typeof renderStage4==='function')renderStage4();}

const baseRender=render;

render=function(){baseRender();if($('calendarGrid')){renderCalendar();renderAnalytics();if(typeof renderStage4==='function')renderStage4();}};

const s8OriginalPersist=persist;

persist=function(){s8OriginalPersist();s8ScheduleSnapshot();s8Refresh();if(typeof aiRender==='function')aiRender();if(typeof gameRender==='function')gameRender();};

const s8OriginalPersistStage4=persistStage4;

persistStage4=function(){s8OriginalPersistStage4();s8ScheduleSnapshot();s8Refresh();if(typeof aiRender==='function')aiRender();if(typeof gameRender==='function')gameRender();};

function s12RefreshAll(){s12InitProfile();s12RenderAnalytics();s12RenderPlanner();s12RenderAchievements();}

const s12OriginalRenderAll=renderAll;

renderAll=function(){s12OriginalRenderAll();s12RefreshAll();if(typeof notesRender==='function')notesRender();if(typeof focusRender==='function')focusRender();if(typeof gameRender==='function')gameRender();if(typeof aiRender==='function')aiRender();};

const s12OriginalPersist=persist;

persist=function(){s12OriginalPersist();s12QueueSync();if(typeof aiRender==='function')aiRender();if(typeof gameRender==='function')gameRender();};

renderGrades();

renderProfile();

renderAll();

s6RenderNotices();

s6RenderPermission();

s6RenderInsights();

s6CheckReminders();

s8Refresh();

if(!stateGet(S8_BACKUP_KEY))s8Snapshot(true);

s9RenderAuth();

s9RefreshSession();

taRender();

s12RefreshAll();

aiRender();

setInterval(()=>{const active=document.activeElement;if(!['search','eventTitle','eventDesc','chatInput'].includes(active?.id))render();},60000);
