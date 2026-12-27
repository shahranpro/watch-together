
"use strict";
/* Room: old short codes still work; new rooms are 16+ crypto chars */
let room=location.hash.slice(1);
if(!room){const a=new Uint8Array(12);crypto.getRandomValues(a);
  room=[...a].map(b=>'abcdefghijklmnopqrstuvwxyz0123456789'[b%36]).join('');
  location.hash=room}
document.getElementById('roomid').textContent=room;
document.getElementById('roomcode').textContent='#'+room.slice(0,6);
let name=localStorage.getItem('wtname')||'';
const nameEl=document.getElementById('name');nameEl.value=name;
nameEl.onchange=()=>{name=nameEl.value.trim();localStorage.setItem('wtname',name)};
const myName=()=>name||'Guest';
const clientId='wt-'+Math.random().toString(36).slice(2,10);

/* Privacy: AES-GCM, key+topic derived separately from room code */
let encKey=null,topic=null;
const enc=new TextEncoder(),dec=new TextDecoder();
async function derive(){
  const base=await crypto.subtle.digest('SHA-256',enc.encode('wt-key:'+room));
  encKey=await crypto.subtle.importKey('raw',base,'AES-GCM',false,['encrypt','decrypt']);
  const th=await crypto.subtle.digest('SHA-256',enc.encode('wt-topic:'+room));
  topic='watchtogether/'+[...new Uint8Array(th)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);
}
async function encryptObj(o){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},encKey,enc.encode(JSON.stringify(o)));
  return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...new Uint8Array(ct)));
}
async function decryptStr(s){
  const [ivb,ctb]=s.split('.');
  const iv=Uint8Array.from(atob(ivb),c=>c.charCodeAt(0));
  const ct=Uint8Array.from(atob(ctb),c=>c.charCodeAt(0));
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},encKey,ct)));
}

const statusEl=document.getElementById('status');
let client=null;
async function pub(o){if(!client||!encKey)return;o.from=myName();o.cid=clientId;
  client.publish(topic,await encryptObj(o))}
let joinedOnce=false,partnerSeen=0,partnerName='';
async function startMqtt(){
  await derive();
  client=mqtt.connect('wss://broker.emqx.io:8084/mqtt',{clientId,keepalive:30,reconnectPeriod:2000});
  client.on('connect',()=>{client.subscribe(topic);statusEl.textContent='● connected';statusEl.className='on';
    if(!joinedOnce){joinedOnce=true;pub({t:'join'})}
    pub({t:'state-req'});resendPending()});
  client.on('reconnect',()=>{statusEl.textContent='● reconnecting…';statusEl.className='off'});
  client.on('offline',()=>{statusEl.textContent='● offline';statusEl.className='off'});
  client.on('message',onMessage);
  setInterval(()=>pub({t:'ping'}),15000);
  setInterval(()=>{if(partnerSeen&&Date.now()-partnerSeen>40000){partnerSeen=0;
    sysMsg((partnerName||'Partner')+' offline ho gaya')}},10000);
}

/* Toast + share */
function toast(t){const el=document.getElementById('toast');el.textContent=t;el.classList.add('show');
  setTimeout(()=>el.classList.remove('show'),2200)}
async function share(){try{await navigator.clipboard.writeText(location.href);toast('Link copy ho gaya ✓')}
  catch(e){prompt('Ye link copy karke bhej do:',location.href)}}
document.getElementById('sharebtn').onclick=share;
document.getElementById('sharebtn2').onclick=share;

/* Player: one instance, loadVideoById / cueVideoById */
let yt=null,ytReady=false,currentId=null,currentSite=null;
let suppressUntilState=null; /* expected state after remote command; don't echo */
let leader=false; /* only last actor sends sync */
window.onYouTubeIframeAPIReady=()=>{ytReady=true;ensurePlayer()};
const overlay=document.getElementById('overlay'),tapBtn=document.getElementById('tapplay');
function setOverlay(t){overlay.textContent=t||'';overlay.style.display=t?'block':'none'}
function ensurePlayer(){
  if(yt||!ytReady)return;
  document.getElementById('player').innerHTML='<div id="yt"></div>';
  yt=new YT.Player('yt',{width:'100%',height:'100%',
    playerVars:{playsinline:1,rel:0,fs:0,controls:0,disablekb:1},
    events:{onReady:()=>{if(pendingLoad){const p=pendingLoad;pendingLoad=null;applyVideo(p)}},
      onStateChange:onState,
      onError:()=>setOverlay('Ye video yahan nahi chal sakti (embed band / link galat)')}});
}
let pendingLoad=null;
function applyVideo(v){ /* v:{id,time,playing} */
  currentId=v.id;currentSite=null;
  if(!yt||!yt.loadVideoById){pendingLoad=v;ensurePlayer();return}
  suppressUntilState=v.playing?YT.PlayerState.PLAYING:YT.PlayerState.PAUSED;
  if(v.playing){yt.loadVideoById({videoId:v.id,startSeconds:v.time||0});checkAutoplay()}
  else yt.cueVideoById({videoId:v.id,startSeconds:v.time||0});
}
function checkAutoplay(){setTimeout(()=>{if(yt&&yt.getPlayerState&&
  yt.getPlayerState()!==YT.PlayerState.PLAYING&&yt.getPlayerState()!==YT.PlayerState.BUFFERING)
  tapBtn.style.display='block'},1500)}
tapBtn.onclick=()=>{tapBtn.style.display='none';if(yt)yt.playVideo()};
function onState(e){
  if(e.data===YT.PlayerState.BUFFERING)setOverlay('Buffering…');
  else if([YT.PlayerState.PLAYING,YT.PlayerState.PAUSED,YT.PlayerState.CUED,YT.PlayerState.ENDED].includes(e.data))setOverlay('');
  if(e.data===YT.PlayerState.PLAYING)tapBtn.style.display='none';
  if(suppressUntilState!==null){
    if(e.data===suppressUntilState||e.data===YT.PlayerState.CUED)suppressUntilState=null;
    return; /* remote command echo — never publish */
  }
  if(!currentId)return;
  if(e.data===YT.PlayerState.PLAYING){leader=true;pub({t:'play',id:currentId,time:yt.getCurrentTime()})}
  if(e.data===YT.PlayerState.PAUSED){leader=true;pub({t:'pause',id:currentId,time:yt.getCurrentTime()})}
}
function ytId(u){try{const url=new URL(u);
  if(url.hostname.includes('youtu.be'))return url.pathname.slice(1)||null;
  if(url.hostname.includes('youtube.com')){
    if(url.searchParams.get('v'))return url.searchParams.get('v');
    const m=url.pathname.match(/\/(embed|shorts|live)\/([\w-]+)/);if(m)return m[2]}
  }catch(e){}
  const m=u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/);
  return m?m[1]:null}
function loadUrl(send){
  let u=document.getElementById('url').value.trim();if(!u){toast('Pehle link paste karo');return}
  const id=ytId(u);
  if(id){leader=true;applyVideo({id,time:0,playing:true});
    if(send)pub({t:'video',id,time:0,playing:true})}
  else{
    if(!/^https?:\/\//.test(u))u='https://'+u;
    currentSite=u;currentId=null;setOverlay('');
    const f=document.createElement('iframe');f.src=u;f.allow='autoplay;fullscreen';f.allowFullscreen=true;
    const p=document.getElementById('player');p.innerHTML='';p.appendChild(f);yt=null;
    if(send)pub({t:'site',u});
  }
}
document.getElementById('playbtn').onclick=()=>loadUrl(true);
document.getElementById('url').addEventListener('keydown',e=>{if(e.key==='Enter')loadUrl(true)});

/* Sync: only leader, drift >2s */
setInterval(()=>{if(leader&&yt&&yt.getPlayerState&&currentId)
  pub({t:'sync',id:currentId,time:yt.getCurrentTime(),
       playing:yt.getPlayerState()===YT.PlayerState.PLAYING})},5000);

/* Fullscreen on wrapper (video+chat), CSS fallback iPhone */
document.getElementById('fsbtn').onclick=()=>{
  const el=document.getElementById('main');
  if(document.body.classList.contains('fake-fs')){document.body.classList.remove('fake-fs');return}
  if(document.fullscreenElement){document.exitFullscreen();return}
  if(el.requestFullscreen)el.requestFullscreen().then(()=>{if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('landscape').catch(()=>{})}).catch(()=>document.body.classList.add('fake-fs'));
  else document.body.classList.add('fake-fs')};

/* Landscape chat open/close (portrait unaffected: class only styled in landscape) */
let unread=0;const badge=document.getElementById('badge');
document.getElementById('closechat').onclick=()=>document.body.classList.add('chat-closed');
document.getElementById('chatFab').onclick=()=>{document.body.classList.remove('chat-closed');
  unread=0;badge.style.display='none';scrollMsgs(true)};

/* Chat with localStorage history, ids, ack/resend */
const storeKey='wtchat:'+room;
let history=[];try{history=JSON.parse(localStorage.getItem(storeKey)||'[]')}catch(e){}
const seenIds=new Set(history.map(m=>m.id));
let pending=history.filter(m=>m.me&&!m.acked);
function saveHistory(){try{localStorage.setItem(storeKey,JSON.stringify(history.slice(-200)))}catch(e){}}
const msgsEl=document.getElementById('msgs');
let lastFrom=null,lastTime=0;
function nearBottom(){return msgsEl.scrollHeight-msgsEl.scrollTop-msgsEl.clientHeight<120}
function scrollMsgs(force){if(force||nearBottom()){msgsEl.scrollTop=msgsEl.scrollHeight;
  document.getElementById('newmsg').style.display='none'}}
document.getElementById('newmsg').onclick=()=>scrollMsgs(true);
msgsEl.addEventListener('scroll',()=>{if(nearBottom())document.getElementById('newmsg').style.display='none'});
function sysMsg(t){const d=document.createElement('div');d.className='sys';d.textContent=t;
  msgsEl.appendChild(d);scrollMsgs(false)}
function renderMsg(m){
  const wasNear=nearBottom();
  const wrap=document.createElement('div');wrap.className='msg'+(m.me?' me':'');
  if(!m.me){const av=document.createElement('div');av.className='avatar';
    av.textContent=(m.from||'?').trim().charAt(0).toUpperCase()||'?';wrap.appendChild(av)}
  const b=document.createElement('div');b.className='bubble';
  b.appendChild(document.createTextNode(m.text));
  const small=document.createElement('small');
  small.textContent=(m.me?'':m.from+' · ')+new Date(m.ts).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  b.appendChild(small);wrap.appendChild(b);msgsEl.appendChild(wrap);
  if(m.me||wasNear)scrollMsgs(true);
  else document.getElementById('newmsg').style.display='block';
  if(!m.me&&document.body.classList.contains('chat-closed')&&
     matchMedia('(orientation:landscape) and (max-height:600px)').matches){
    unread++;badge.textContent=unread;badge.style.display='inline-block'}
}
history.forEach(renderMsg);scrollMsgs(true);
function addMsg(m){if(seenIds.has(m.id))return;seenIds.add(m.id);
  history.push(m);saveHistory();renderMsg(m)}
const msgEl=document.getElementById('msg'),sendBtn=document.getElementById('sendbtn');
let lastTyping=0;
msgEl.addEventListener('input',()=>{
  sendBtn.disabled=!msgEl.value.trim();
  msgEl.style.height='auto';msgEl.style.height=Math.min(msgEl.scrollHeight,90)+'px';
  const now=Date.now();if(now-lastTyping>2000){lastTyping=now;pub({t:'typing'})}});
msgEl.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat()}});
function sendChat(){const v=msgEl.value.trim();if(!v)return;
  const m={id:clientId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
           from:myName(),text:v,ts:Date.now(),me:true,acked:false};
  addMsg(m);pending.push(m);pub({t:'chat',id:m.id,text:v,ts:m.ts});
  msgEl.value='';sendBtn.disabled=true;msgEl.style.height='auto';msgEl.focus()}
sendBtn.onclick=sendChat;
function resendPending(){pending.filter(m=>!m.acked)
  .forEach(m=>pub({t:'chat',id:m.id,text:m.text,ts:m.ts}))}
setInterval(resendPending,8000);
let typingTimer=null;
function showTyping(from){const el=document.getElementById('typing');
  el.textContent=from+' likh raha/rahi hai…';
  clearTimeout(typingTimer);typingTimer=setTimeout(()=>el.textContent='',2500)}

/* Incoming */
async function onMessage(tp,payload){
  let o;try{o=await decryptStr(payload.toString())}catch(e){return}
  if(o.cid===clientId)return;
  const wasOffline=!partnerSeen;partnerSeen=Date.now();partnerName=o.from||partnerName;
  if(o.t==='join'){sysMsg(o.from+' joined the room');pub({t:'here'})}
  else if(o.t==='here'&&wasOffline)sysMsg(o.from+' online hai');
  else if(o.t==='chat'){addMsg({id:o.id,from:o.from,text:o.text,ts:o.ts||Date.now(),me:false});
    pub({t:'ack',id:o.id})}
  else if(o.t==='ack'){const m=history.find(x=>x.id===o.id);
    if(m&&!m.acked){m.acked=true;saveHistory()}}
  else if(o.t==='typing')showTyping(o.from);
  else if(o.t==='video'){leader=false;
    document.getElementById('url').value='https://youtube.com/watch?v='+o.id;
    applyVideo({id:o.id,time:o.time||0,playing:o.playing!==false})}
  else if(o.t==='site'){leader=false;document.getElementById('url').value=o.u;loadUrl(false)}
  else if(o.t==='state-req'){
    if(currentId&&yt&&yt.getCurrentTime)pub({t:'state',id:currentId,time:yt.getCurrentTime(),
      playing:yt.getPlayerState()===YT.PlayerState.PLAYING});
    else if(currentSite)pub({t:'site',u:currentSite})}
  else if(o.t==='state'&&!currentId){leader=false;applyVideo(o)}
  else if(o.t==='sync'&&yt&&yt.getCurrentTime&&o.id===currentId){
    leader=false;
    const drift=Math.abs(yt.getCurrentTime()-o.time);
    if(drift>2){suppressUntilState=o.playing?YT.PlayerState.PLAYING:YT.PlayerState.PAUSED;
      yt.seekTo(o.time,true);
      if(o.playing)yt.playVideo();else yt.pauseVideo()}}
  else if(o.t==='play'||o.t==='pause'){
    leader=false;
    if(o.id!==currentId){applyVideo({id:o.id,time:o.time,playing:o.t==='play'});return}
    if(!yt)return;
    suppressUntilState=o.t==='play'?YT.PlayerState.PLAYING:YT.PlayerState.PAUSED;
    yt.seekTo(o.time,true);
    if(o.t==='play'){yt.playVideo();checkAutoplay()}else yt.pauseVideo()}
}

/* App switch back: resync */
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){pub({t:'state-req'});resendPending()}});

/* Keyboard / visualViewport */
function fitViewport(){
  const vv=window.visualViewport;
  const h=vv?vv.height:window.innerHeight;
  document.getElementById('shell').style.height=h+'px';
  if(vv)document.getElementById('shell').style.transform='translateY('+vv.offsetTop+'px)';
  scrollMsgs(false);
}
if(window.visualViewport){window.visualViewport.addEventListener('resize',fitViewport);
  window.visualViewport.addEventListener('scroll',fitViewport)}
let rzTimer;window.addEventListener('resize',()=>{clearTimeout(rzTimer);rzTimer=setTimeout(fitViewport,120)});
window.addEventListener('orientationchange',()=>setTimeout(fitViewport,200));
fitViewport();
startMqtt();

if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});

/* Drawer */
document.getElementById('menubtn').onclick=()=>document.body.classList.add('drawer-open');
document.getElementById('closedrawer').onclick=()=>document.body.classList.remove('drawer-open');
document.getElementById('scrim').onclick=()=>document.body.classList.remove('drawer-open');
document.getElementById('playbtn').addEventListener('click',()=>document.body.classList.remove('drawer-open'));
/* Own controls */
function fmt(s){s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;
  return (h?h+':':'')+m+':'+String(x).padStart(2,'0')}
function seekBy(d){if(!yt||!yt.getCurrentTime)return;leader=true;
  const t=Math.max(0,yt.getCurrentTime()+d);yt.seekTo(t,true);
  pub({t:yt.getPlayerState()===YT.PlayerState.PLAYING?'play':'pause',id:currentId,time:t})}
document.getElementById('back10').onclick=()=>seekBy(-10);
document.getElementById('fwd10').onclick=()=>seekBy(10);
document.getElementById('playpause').onclick=()=>{if(!yt)return;
  if(yt.getPlayerState()===YT.PlayerState.PLAYING)yt.pauseVideo();else yt.playVideo()};
document.getElementById('seekbar').addEventListener('pointerdown',e=>{
  if(!yt||!yt.getDuration)return;const r=e.currentTarget.getBoundingClientRect();
  const t=(e.clientX-r.left)/r.width*yt.getDuration();leader=true;yt.seekTo(t,true);
  pub({t:yt.getPlayerState()===YT.PlayerState.PLAYING?'play':'pause',id:currentId,time:t})});
setInterval(()=>{if(yt&&yt.getCurrentTime&&yt.getDuration){
  const c=yt.getCurrentTime(),d=yt.getDuration();
  document.getElementById('time').textContent=fmt(c)+' / '+fmt(d);
  document.getElementById('seekfill').style.width=(d?c/d*100:0)+'%';
  document.getElementById('playpause').textContent=
    yt.getPlayerState()===YT.PlayerState.PLAYING?'⏸':'▶';
  
}},500);
/* Keyboard: shrink only local player in portrait */
msgEl.addEventListener('focus',()=>document.body.classList.add('kb-open'));
msgEl.addEventListener('blur',()=>setTimeout(()=>document.body.classList.remove('kb-open'),150));

/* Center controls like WhatsApp player */
let ctlTimer;
function showCtl(){const w=document.getElementById('playerwrap');w.classList.remove('hide-ctl');
  clearTimeout(ctlTimer);ctlTimer=setTimeout(()=>w.classList.add('hide-ctl'),3000)}
document.getElementById('clicklayer').addEventListener('pointerdown',e=>{
  if(e.target.closest('button')||e.target.closest('#seekbar'))return;showCtl()});
document.getElementById('cback').onclick=e=>{e.stopPropagation();seekBy(-10);showCtl()};
document.getElementById('cfwd').onclick=e=>{e.stopPropagation();seekBy(10);showCtl()};
document.getElementById('cplay').onclick=e=>{e.stopPropagation();
  document.getElementById('playpause').click();showCtl()};
setInterval(()=>{if(yt&&yt.getPlayerState)document.getElementById('cplay').textContent=
  yt.getPlayerState()===YT.PlayerState.PLAYING?'⏸':'▶'},500);
showCtl();

/* iPhone keyboard: app height follows visual viewport, no jump */
function fitVV(){const vv=window.visualViewport;if(!vv)return;
  const app=document.getElementById('app');
  app.style.height=vv.height+'px';
  app.style.transform='translateY('+vv.offsetTop+'px)';
  window.scrollTo(0,0)}
if(window.visualViewport){visualViewport.addEventListener('resize',fitVV);
  visualViewport.addEventListener('scroll',fitVV);fitVV()}
