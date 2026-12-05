import {roomRelay} from './relay.mjs';
import {questions,polls} from './content.mjs';
import {teams,createGame,join,vote,advance,view} from './game.mjs?v=3';
const $=s=>document.querySelector(s), stage=$('#stage'), params=new URLSearchParams(location.search);
const room=(params.get('room')||'').toUpperCase(), role=params.get('role')||'player';
const host=role==='host', tv=role==='tv', key='devchata27:'+room+':';
const load=k=>JSON.parse(localStorage.getItem(key+k)||'null'), save=(k,v)=>localStorage.setItem(key+k,JSON.stringify(v));
let id=load('identity')||crypto.randomUUID();save('identity',id);
let g=host?load('game'):null, state=null, peer=null, link=null, ready=false, lastContact=0, attempt=0, error='', sockets=new Map();
const fromLink=params.get('invite')||location.hash.slice(1);
let invitation=/^[\w-]{87}$/.test(fromLink)?fromLink:load('invite')||'',relay=null,viaRelay=false,relaySeen=0;
if(!host&&invitation)save('invite',invitation);
const transport=()=>viaRelay?relay:link;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(a,label,light=false,disabled=false)=>'<button data-act="'+a+'" class="'+(light?'light':'')+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
const actions=(...items)=>'<div class="actions">'+items.join('')+'</div>';
function url(r,code=room){const u=new URL(location.pathname,location.origin);u.searchParams.set('v','7');u.searchParams.set('room',code);u.searchParams.set('role',r);if(code===room&&r!=='host'&&invitation)u.searchParams.set('invite',invitation);return u.href}
function status(s){$('#status').textContent=s}
function notice(s=''){error=s;$('#notice').textContent=s}
function title(k,h){return '<p class="kicker">'+k+'</p><h2>'+h+'</h2>'}
function registerForm(){return '<form id="register" class="form"><label>Ваше имя<input name="name" required maxlength="32" autocomplete="given-name"></label><label>Команда<select name="team"><option value="0">Мама</option><option value="1">Дочка</option></select></label>'+(host?'<button value="start">Начать игру</button><button class="light">Собрать участниц по QR-коду</button>':'<button>Занять место</button>')+'</form>'}
function invites(){if(host&&(!ready||!invitation))return '<p>Готовим QR-код для входа через интернет…</p>';const q=qrcode(0,'M');q.addData(url('player'));q.make();return '<img class="qr" alt="QR-код для входа с телефона" src="'+q.createDataURL(7,28)+'"><p>Код комнаты <strong class="room">'+room+'</strong></p><a class="invite" href="'+url('player')+'">Ссылка для участниц</a>'+actions(button('copyinvite','Скопировать приглашение',true))}
function lobby(){
  return title('Новогодняя вечеринка','Собираемся вместе')+(host?actions(button('start','Начать игру')):'')+(host||tv?invites():'')+
    (host?'<div class="actions"><a class="btn light" href="'+url('tv')+'" target="_blank" rel="noopener">Открыть экран ТВ</a>'+button('copytv','Скопировать ссылку ТВ',true)+'</div>':'')+
    '<div class="columns">'+teams.map((team,t)=>'<section><h3>'+team+' · '+state.players.filter(p=>p.team===t).length+'/'+[3,5][t]+'</h3><p>'+state.players.filter(p=>p.team===t).map(p=>escape(p.name)).join(', ')+'</p></section>').join('')+'</div>'+
    (host?'':'<p>Ведущая начнёт игру, когда все соберутся.</p>');
}
function controls(){
  if(!host)return '';
  const quiz=state.phase==='quiz';
  let buttons=state.open?(quiz?[button('one','Засчитать · 1 балл'),button('zero','Не засчитать · 0',true)]:[button('next','Следующий вопрос')]):[button('reveal',quiz?'Показать ответ':'Раскрыть голоса')];
  return actions(...buttons)+ '<details><summary>Управление раундом</summary>'+actions(button('skip','Пропустить вопрос',true),button('end','Завершить раунд',true))+'</details>';
}
function quiz(){
  const q=questions[state.i];stage.classList.add(q.team?'soviet':'zoom');
  return '<p class="kicker">'+(q.team?'Отвечают дочки':'Отвечают мамы')+' · '+(Math.floor(state.i/2)+1)+' / 18</p><p>'+q.block+'</p><h2>'+q.title+'</h2>'+
    (q.image?'<img class="photo" src="'+q.image+'" alt="Предмет для угадывания">':state.i<24?'<p>Что означает это слово?</p>':'')+
    (state.open?'<p class="answer">'+q.answer+'</p>':'')+controls();
}
function poll(){
 let html=title('Стрём или норм? · '+(state.i+1)+' / 18',escape(polls[state.i]));
 if(state.open){
   html+='<div class="columns">'+teams.map((team,t)=>{
     const rows=state.ballots.filter(r=>r.team===t);
     return '<section><h3>'+team+'</h3><p>Стрём · '+rows.filter(r=>r.value==='Стрём').length+' &nbsp; Норм · '+rows.filter(r=>r.value==='Норм').length+'</p>'+rows.map(r=>'<div class="ballot"><strong>'+escape(r.name)+'</strong><span>'+(r.value??'Пропуск')+'</span></div>').join('')+'</section>';
   }).join('')+'</div>';
 }else{
   if(!tv)html+=actions(button('bad','Стрём',state.mine!=='Стрём'),button('good','Норм',state.mine!=='Норм'))+'<p>'+(state.mine?'Ваш ответ принят: '+state.mine:'Выберите свой ответ')+'</p>';
   html+='<p>Проголосовали '+state.count+' из '+state.players.length+'</p>';
 }
 return html+controls();
}
function render(){
 stage.className=tv?'tv':'';
 if(!state)return;
 if(!tv&&!state.me){
   if(!$('#register'))stage.innerHTML=title(host?'Ведущая и участница':'Комната '+room,'Как вас представить?')+registerForm()+(host?actions(button('solo','Начать без участниц',true)):'');
   return;
 }
 const list=arr=>arr.length?arr.map(i=>'<p>'+escape(polls[i])+'</p>').join(''):'<p>Таких ответов пока нет.</p>';
 switch(state.phase){
 case 'lobby':stage.innerHTML=lobby();break;
 case 'quiz':stage.innerHTML=quiz();break;
 case 'poll':stage.innerHTML=poll();break;
 case 'scores':stage.innerHTML=title('Обмен поколениями','Наши результаты')+'<div class="columns">'+state.scores.map(s=>'<section><p>'+s.name+'</p><div class="result">'+(s.pct===null?'—':s.pct+'%')+'</div><h3>'+s.rank+'</h3><p>'+s.hits+' из '+s.n+' оценённых</p></section>').join('')+'</div>'+(host?actions(button('start','Перейти к голосованию')):'');break;
 case 'summary':stage.innerHTML=title('Стрём или норм?','Как совпали наши взгляды')+'<p class="result">'+(state.summary.pct===null?'—':state.summary.pct+'%')+'</p><p>Совпадение ответов в парах «мама и дочка» по раскрытым вопросам.</p><div class="columns"><section><h3>Самые спорные</h3>'+list(state.summary.split)+'</section><section><h3>Все восемь заодно</h3>'+list(state.summary.unanimous)+'</section></div>'+(host?actions(button('next','Открыть поздравление')):'');break;
 case 'final':stage.innerHTML='<div class="star">✧ ✦ ✧</div><div class="band"></div><h1 class="celebrate">Девчата.<br>С Новым 2027 годом!</h1><p class="subtitle">За наше женское счастье!</p><div class="band"></div>';break;
 }
 if((host||tv)&&['quiz','poll','scores'].includes(state.phase)){
   if(g?.solo)stage.insertAdjacentHTML('beforeend',actions(button('online','Подключить участниц',true)));
   else stage.insertAdjacentHTML('beforeend','<details><summary>Подключить участниц</summary>'+invites()+(host?actions('<a class="btn light" href="'+url('tv')+'" target="_blank" rel="noopener">Открыть экран ТВ</a>'):'')+'</details>');
 }
}
function broadcast(){
 save('game',g);state=view(g,id);render();
 for(const [c,who] of sockets){if(c.open&&who)c.send({type:'state',state:view(g,who==='tv'?null:who)})}
}
function accept(c,msg){
 if(!msg||typeof msg!=='object')return;
 if(msg.type==='hello'&&(!sockets.get(c)||sockets.get(c)===msg.id)&& (msg.id==='tv'||/^[\da-f-]{36}$/i.test(msg.id))){
   sockets.set(c,msg.id);c.send({type:'state',state:view(g,msg.id)});return;
 }
 const who=sockets.get(c);if(!who)return;
 if(msg.type==='ping'){c.send({type:'pong'});return}
 if(who==='tv')return;
 try{
   if(msg.type==='join')join(g,who,msg.name,msg.team);
   else if(msg.type==='vote')vote(g,who,msg.i,msg.value);
   else return;
   broadcast();
 }catch(e){c.send({type:'error',text:e.message})}
}
function sendEntry(){
 if(state?.me){save('entry',null);return}
 const entry=load('entry');if(entry&&ready&&transport()?.open)transport().send(entry);
}
function sendPending(){
 const p=load('pending');
 if(!p||host||tv||!state||!transport()?.open)return;
 if(state.phase!=='poll'||state.i!==p.i||state.open||state.mine===p.value)save('pending',null);
 else transport().send(p);
}
let retryAt=0, timersStarted=false, signalAttempt=0;
function dial(){
 if(!peer?.open||host||viaRelay||link||Date.now()<retryAt)return;
 const c=peer.connect('devchata27-'+room,{reliable:true});link=c;attempt=Date.now();
 c.on('open',()=>{lastContact=Date.now();c.send({type:'hello',id:tv?'tv':id})});
 c.on('data',msg=>{
   if(link!==c||viaRelay)return;
   lastContact=Date.now();
   if(msg.type==='state'){state=msg.state;ready=true;status('В комнате · '+room);notice();render();sendPending();sendEntry()}
   else if(msg.type==='error'){save('entry',null);notice(msg.text)}
 });
 function lost(){if(link!==c)return;link=null;ready=false;retryAt=Date.now()+1500;status('Восстанавливаем связь…')}
 c.on('close',lost);c.on('error',lost);
}
function connect(){
 signalAttempt=Date.now();
 const p=host?new Peer('devchata27-'+room):new Peer();peer=p;
 p.on('connection',c=>{
   if(!host){c.close();return}
   sockets.set(c,null);c.on('data',m=>accept(c,m));c.on('close',()=>sockets.delete(c));c.on('error',()=>sockets.delete(c));
 });
 p.on('open',()=>{if(host){ready=true;status('Комната открыта · '+room);broadcast()}else dial()});
 p.on('disconnected',()=>{
   if(peer!==p)return;
   if((host&&!invitation)||!ready)status('Подключаемся к серверу комнаты…');
 });
 p.on('error',e=>{
   if(peer!==p)return;
   if(e.type==='unavailable-id'&&host){ready=false;status('Комната занята или переподключается');}
   else if(!ready&&!viaRelay)status('Ожидаем связь с комнатой '+room);
 });
 function recover(){
   if(peer.destroyed||(!peer.open&&!peer.disconnected&&Date.now()-signalAttempt>20000)){
     const old=peer;
     if(!old.destroyed)old.destroy();
     connect();return;
   }
   if(peer.disconnected){signalAttempt=Date.now();try{peer.reconnect()}catch{}}
   if(!host&&!viaRelay){
     if(link&&((!link.open&&Date.now()-attempt>35000)||(link.open&&Date.now()-lastContact>16000))){const old=link;link=null;ready=false;old.close();status('Восстанавливаем связь…')}
     if(link?.open){link.send({type:'ping'});sendPending()}else dial();
   }
 }
 if(!timersStarted){
   timersStarted=true;setInterval(recover,3000);
   window.addEventListener('online',recover);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)recover()});
 }
}
function landing(){
 stage.innerHTML='<p class="kicker">Новогодняя вечеринка · 2027</p><div class="star">✧ ✦ ✧</div><h1>Девчата</h1><p class="subtitle">Женское счастье</p><div class="band"></div>'+actions(button('solo','Начать без участниц'),button('create','Я ведущая · создать комнату',true))+'<details><summary>Войти по коду комнаты</summary><form id="enter" class="form"><label>Код комнаты<input name="code" required pattern="[A-Za-z0-9]{8}" maxlength="8" autocapitalize="characters"></label><label>Экран<select name="role"><option value="player">Участница</option><option value="tv">Телевизор</option></select></label><button>Войти</button></form></details>';
}
document.addEventListener('submit',e=>{
 e.preventDefault();const f=new FormData(e.target);
 if(e.target.id==='enter'){location.href=url(f.get('role'),f.get('code').trim().toUpperCase());return}
 const name=f.get('name'),team=Number(f.get('team'));
 try{if(host){join(g,id,name,team);if(e.submitter?.value==='start')advance(g,'start');broadcast()}else{
   save('entry',{type:'join',name,team});
   if(ready)sendEntry();else notice('Имя сохранено. Вы войдёте автоматически, когда пульт ответит.');
 }}catch(err){notice(err.message)}
});
stage.addEventListener('click',async e=>{
 const b=e.target.closest('button[data-act]');if(!b)return;
 const a=b.dataset.act;
 if(a==='create'||a==='solo'){
   const code=crypto.randomUUID().replaceAll('-','').slice(0,8).toUpperCase();
   const game=createGame();
   if(a==='solo'){
     game.solo=true;
     const tester=crypto.randomUUID();
     localStorage.setItem('devchata27:'+code+':identity',JSON.stringify(tester));
     join(game,tester,'Ведущая',0);
     advance(game,'start');
   }
   localStorage.setItem('devchata27:'+code+':game',JSON.stringify(game));location.href=url('host',code);return;
 }
 if(a==='online'&&host&&g.solo){g.solo=false;save('game',g);location.reload();return}
 if(a==='copyinvite'){try{await navigator.clipboard.writeText(url('player'));notice('Приглашение скопировано. Отправьте его участнице.')}catch{notice(url('player'))}return}
 if(a==='copytv'){try{await navigator.clipboard.writeText(url('tv'));notice('Ссылка на экран ТВ скопирована.')}catch{notice(url('tv'))}return}
 if(a==='good'||a==='bad'){
   const value=a==='good'?'Норм':'Стрём';
   if(host){vote(g,id,state.i,value);broadcast()}else{save('pending',{type:'vote',value,i:state.i});sendPending();notice('Отправляем ответ…')}
   return;
 }
 if(!host)return;
 if((a==='end'||a==='skip')&&!confirm(a==='end'?'Завершить этот раунд?':'Пропустить этот вопрос без учёта в результатах?'))return;
 if(a==='reveal'&&state.phase==='poll'&&state.count<state.players.length&&!confirm('Ответили '+state.count+' из '+state.players.length+'. Раскрыть полученные голоса?'))return;
 advance(g,a);notice();broadcast();
});
if(!room)landing();
else if(!/^[A-Z0-9]{8}$/.test(room)||!['host','tv','player'].includes(role)||host&&!g){stage.innerHTML=title('Вход в игру','Проверьте ссылку')+'<p>Откройте QR-код на экране ведущей.</p><a href="./">На главную</a>'}
else {
 stage.innerHTML=title('Комната '+room,'Соединяемся…')+'<p>Оставьте экран ведущей открытым. Подключение повторяется автоматически.</p>';
 function startRoom(){
   if(host&&g.solo){status('Пробная игра');state=view(g,id);render();return}
   if(host){status('Подключаем комнату…');state=view(g,id);render()}
   if(!host&&!tv){
     stage.innerHTML=title('Комната '+room,'Как вас представить?')+registerForm();
     const entry=load('entry');if(entry){const form=$('#register');form.elements.name.value=entry.name;form.elements.team.value=String(entry.team)}
     status('Ищем пульт ведущей…');
   }
   roomRelay({room,host,storeKey:key+'relayKeys',invite:invitation,
     onInvite(pub){invitation=pub;render()},
     onListening(){if(host){ready=true;status('Комната открыта · '+room);render()}},
     onIdle(c){sockets.delete(c)},
     onPacket(c,msg){
       if(host){accept(c,msg);return}
       if(ready&&!viaRelay)return;
       relaySeen=Date.now();
       if(msg.type==='state'){
         viaRelay=true;ready=true;const old=link;link=null;old?.close();
         state=msg.state;status('В комнате · '+room);notice();render();sendPending();sendEntry();
       }else if(msg.type==='error'){save('entry',null);notice(msg.text)}
     }
   }).then(c=>{
     if(!c)return;
     relay=c;
     function tick(){
       if(viaRelay&&Date.now()-relaySeen>16000){viaRelay=false;ready=false;status('Повторяем подключение…')}
       if(!relay.open||ready&&!viaRelay)return;
       relay.send({type:viaRelay?'ping':'hello',id:tv?'tv':id});
       if(viaRelay)sendPending();
     }
     setInterval(tick,2500);tick();
   }).catch(()=>{});
   if(!host)setTimeout(()=>{if(!ready)notice('Пульт комнаты '+room+' пока не ответил. Продолжаем подключение. На пульте можно открыть «Подключить участниц» и сверить код комнаты.')},15000);
   connect();
 }
 if(host&&navigator.locks){navigator.locks.request(key+'host',{ifAvailable:true},async lock=>{
   if(!lock){stage.innerHTML=title('Комната '+room,'Пульт уже открыт в другой вкладке');return}
   startRoom();await new Promise(()=>{});
 })}else startRoom();
}
