/* TURN BURST — no external assets, no timers advancing the simulation. */
(() => {
  'use strict';
  const {Game,UPGRADES,STAGES,BOSS_NAMES,W,H,dist}=window.TurnBurst;
  const $=id=>document.getElementById(id),canvas=$('board'),ctx=canvas.getContext('2d');
  const C={lime:'#d7ff6c',cyan:'#7eeaff',pink:'#ff577e',purple:'#c19aff',orange:'#ffbd65',green:'#8df2be'};
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let game=new Game(3863),started=false,helpOpen=false,soundOpen=false,selection=null,pointer=null,animation=null;
  let tile=48,width=336,height=432,dpr=1,now=0,particles=[],floats=[],shake=0,announcedSector=1;
  const UPGRADE_SETTLE_MS=350;
  let finalAwakened=false,victoryScene=null;
  let upgradeReadyAt=Infinity,upgradePress=null,upgradeSawPointer=false;
  const sectorLabel=n=>String(n).padStart(2,'0');
  let soundEnabled=true,musicStyle='battle';
  let savedRun=null;try{savedRun=Game.restore(JSON.parse(localStorage.getItem('turn-burst-run-v2')||'null'));}catch{}
  if(savedRun){$('continue').hidden=false;$('start').classList.add('secondary-button');$('start').innerHTML='最初から出撃 <span>↗</span>';}
  function saveRun(){
    if(!started)return;try{localStorage.setItem('turn-burst-run-v2',JSON.stringify(['won','lost'].includes(game.phase)?null:game.save()));}catch{}
  }
  try{soundEnabled=localStorage.getItem('turn-burst-sound')!=='off';musicStyle=localStorage.getItem('turn-burst-music-style')==='retro'?'retro':'battle';}catch{}

  class Sound {
    constructor(){this.ctx=null;this.music=null;}
    init(){
      if(!soundEnabled)return;
      try {
        if(!this.ctx){
          this.ctx=new (window.AudioContext||window.webkitAudioContext)();
          this.master=this.ctx.createGain();this.master.gain.value=.6;
          const limiter=this.ctx.createDynamicsCompressor();
          limiter.threshold.value=-14;limiter.knee.value=12;limiter.ratio.value=4;limiter.attack.value=.008;limiter.release.value=.16;
          this.master.connect(limiter);limiter.connect(this.ctx.destination);
          this.music=new window.TurnBurstMusic.BattleMusic(this.ctx,this.master,musicStyle);
        }
        if(this.ctx.state==='suspended')this.ctx.resume().catch(()=>{});
      }catch{}
    }
    tone(freq,duration=.1,type='sine',volume=.2,delay=0,endFreq=null){
      if(!soundEnabled||!this.ctx||this.ctx.state!=='running')return;
      volume*=.37; // Keep effects near their previous level alongside the new music mix.
      const t=this.ctx.currentTime+delay,o=this.ctx.createOscillator(),g=this.ctx.createGain();
      o.type=type;o.frequency.setValueAtTime(freq,t);if(endFreq)o.frequency.exponentialRampToValueAtTime(Math.max(20,endFreq),t+duration);
      g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(volume,t+.007);g.gain.exponentialRampToValueAtTime(.001,t+duration);
      o.connect(g);g.connect(this.master);o.start(t);o.stop(t+duration+.02);o.onended=()=>{o.disconnect();g.disconnect();};
    }
    fx(type,n=1){
      if(type==='step'){this.tone(380,.13,'triangle',.32,0,1100);this.tone(95,.15,'sine',.4,0,45);}
      if(type==='kill'){this.tone(580+Math.min(n,10)*72,.11,'triangle',.24);this.tone(120,.09,'sine',.23,0,65);}
      if(type==='boom'){this.tone(85,.24,'sine',.5,0,30);this.tone(240,.13,'sawtooth',.1,0,65);}
      if(type==='hurt'){this.tone(170,.2,'triangle',.32,0,65);this.tone(85,.25,'sine',.35);}
      if(type==='upgrade')[523,659,784,1046].forEach((f,i)=>this.tone(f,.24,'triangle',.3,i*.075));
      if(type==='select')[440,660,880].forEach((f,i)=>this.tone(f,.12,'sine',.3,i*.04));
      if(type==='boss')[146.83,155.56,220,293.66].forEach((f,i)=>this.tone(f,.18,'sawtooth',.17,i*.07));
      if(type==='win')[523,659,784,1046,1318].forEach((f,i)=>this.tone(f,.55,'triangle',.3,i*.12));
      if(type==='lose')[220,196,164].forEach((f,i)=>this.tone(f,.5,'triangle',.22,i*.15));
    }
    mode(){
      if(!game.bossSpawned||game.bossDead)return 'normal';
      const origin=game.enemies.find(e=>e.variant==='origin');
      return origin?(origin.hp<=origin.maxHp*.5?'finale':'final'):'boss';
    }
    sync(){if(['won','lost'].includes(game.phase)){this.stop();return;}this.music?.transition(this.mode());}
    start(reset=false){
      this.init();if(!soundEnabled||!this.music)return;
      this.music.start(this.mode(),reset);
    }
    stop(){this.music?.stop();}
  }
  const sound=new Sound();
  function musicWanted(){return soundOpen||(started&&!['won','lost'].includes(game.phase));}
  function updateSound(){
    $('sound').setAttribute('aria-pressed',String(soundEnabled));$('sound').textContent=soundEnabled?'サウンド ON':'サウンド OFF';
    $('audio-settings').textContent=soundEnabled?'♪':'♩';
    $('audio-settings').setAttribute('aria-label',victoryScene?'演出の音を'+(soundEnabled?'消す':'出す'):'BGM・サウンド設定（'+(soundEnabled?'音あり':'音なし')+'）');
    $('audio-settings').setAttribute('aria-expanded',String(soundOpen));
    $('music-battle').setAttribute('aria-pressed',String(musicStyle==='battle'));
    $('music-retro').setAttribute('aria-pressed',String(musicStyle==='retro'));
  }
  function openSound(){
    if(animation)return;soundOpen=true;selection=null;pointer=null;upgradePress=null;
    $('sound-screen').hidden=false;updateSound();
    if(soundEnabled)sound.start();
    $(musicStyle==='retro'?'music-retro':'music-battle').focus?.();
  }
  function closeSound(){
    soundOpen=false;$('sound-screen').hidden=true;
    if(!musicWanted())sound.stop();
    updateSound();updateHint();$('audio-settings').focus?.();
  }
  function chooseMusic(style){
    musicStyle=style==='retro'?'retro':'battle';
    try{localStorage.setItem('turn-burst-music-style',musicStyle);}catch{}
    sound.music?.setStyle(musicStyle);
    if(soundEnabled&&musicWanted())sound.start();
    updateSound();
  }
  updateSound();
  $('audio-settings').addEventListener('click',()=>victoryScene?toggleSound():soundOpen?closeSound():openSound());
  $('close-sound').addEventListener('click',closeSound);
  $('music-battle').addEventListener('click',()=>chooseMusic('battle'));
  $('music-retro').addEventListener('click',()=>chooseMusic('retro'));
  function toggleSound(){
    soundEnabled=!soundEnabled;try{localStorage.setItem('turn-burst-sound',soundEnabled?'on':'off');}catch{}
    if(soundEnabled){sound.init();if(musicWanted())sound.start();}
    else{sound.stop();if(sound.ctx)sound.ctx.suspend().catch(()=>{});}
    updateSound();
  }
  $('sound').addEventListener('click',toggleSound);

  function resize(){
    const r=$('arena').getBoundingClientRect();
    tile=Math.min(r.width/W,(r.height-2)/H);width=tile*W;height=tile*H;
    dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    canvas.style.width=width+'px';canvas.style.height=height+'px';
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  const observer=new ResizeObserver(resize);observer.observe($('arena'));
  window.addEventListener('resize',resize);if(window.visualViewport)window.visualViewport.addEventListener('resize',resize);
  function center(x,y){return{x:(x+.5)*tile,y:(y+.5)*tile};}
  function rr(x,y,w,h,r,fill,stroke=null){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}}
  function line(x1,y1,x2,y2,color,size=1){ctx.strokeStyle=color;ctx.lineWidth=size;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();}
  function ring(x,y,r,color,size=1){ctx.strokeStyle=color;ctx.lineWidth=size;ctx.beginPath();ctx.arc(x,y,Math.max(.1,r),0,Math.PI*2);ctx.stroke();}
  function polygon(points,fill,stroke){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}}

  function originSprite(e,t){
    const rage=e.hp<=e.maxHp*.5,gold=rage?'#ff819e':'#ffe1a1',dark=rage?'#571a4b':'#342747';
    const clock=reduced?0:t*.00025;
    ctx.shadowColor=gold;ctx.shadowBlur=14;
    ring(0,0,63,gold+'88',2);ring(0,0,55,gold+'44',1);
    for(const side of [-1,1]){
      polygon([[side*16,-33],[side*42,-61],[side*70,-53],[side*50,-34],[side*72,-14],[side*44,-7],[side*62,18],[side*29,27]],dark,gold);
      line(side*26,-27,side*61,-48,gold,2);
      polygon([[side*25,16],[side*49,31],[side*32,54],[side*12,37]],'#64516a',gold);
    }
    ctx.shadowBlur=0;
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3+clock*(rage?-1.7:1),x=Math.cos(a)*59,y=Math.sin(a)*59;
      ctx.save();ctx.translate(x,y);ctx.rotate(a);polygon([[-5,0],[0,-9],[6,0],[0,9]],dark,gold);ctx.restore();
    }
    polygon([[0,-59],[-18,-34],[-24,-47],[-26,-17],[0,-7],[26,-17],[24,-47],[18,-34]],'#bd9865',gold);
    polygon([[0,-37],[31,-13],[24,28],[0,52],[-24,28],[-31,-13]],dark,gold);
    polygon([[0,-24],[19,-7],[14,20],[0,34],[-14,20],[-19,-7]],rage?'#f962a8':'#a5dfe5',gold);
    ctx.save();ctx.rotate(clock*(rage?4:2));polygon([[0,-20],[15,0],[0,20],[-15,0]],'#fffbdb',gold);ctx.restore();
    ring(0,0,8,rage?'#8b1e62':'#5f4c8c',5);
    line(-27,-14,-10,-7,gold,3);line(27,-14,10,-7,gold,3);
  }

  function enemySprite(e,x,y,t,alpha=1){
    const s=tile/48;ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.globalAlpha*=alpha;
    const bob=Math.sin(t*.002+e.id)*1.5;ctx.translate(0,bob);
    ctx.fillStyle='#03071288';ctx.beginPath();ctx.ellipse(0,13,e.type==='boss'?45:14,5,0,0,7);ctx.fill();
    if(e.type==='mite'){
      ctx.lineWidth=1.2;
      polygon([[-15,3],[-18,-7],[-9,-5],[-6,-15],[1,-10],[10,-15],[12,-6],[18,-5],[13,7],[7,13],[-7,13]],'#75233f','#ff7597');
      polygon([[-10,-2],[-4,-10],[3,-6],[9,-10],[12,1],[7,9],[-7,9]],'#e14870');
      ctx.fillStyle='#fff1d7';ctx.fillRect(-8,-1,5,4);ctx.fillRect(4,-1,5,4);
      ctx.fillStyle='#4b1738';ctx.fillRect(-2,6,4,2);
    }else if(e.type==='brute'){
      polygon([[-18,-9],[-14,-20],[-6,-13],[6,-13],[14,-20],[18,-9],[18,12],[9,18],[-9,18],[-18,12]],'#593761','#d6a2ff');
      rr(-13,-9,26,23,5,'#9962b1');rr(-11,-4,22,9,3,'#291e3c');
      ctx.fillStyle='#f1c9ff';ctx.fillRect(-8,-1,5,3);ctx.fillRect(3,-1,5,3);
      line(-5,11,5,11,'#e7c6f8',2);
    }else if(e.type==='gunner'){
      polygon([[0,-19],[18,0],[0,18],[-18,0]],'#674c2e','#ffe2a0');
      polygon([[0,-12],[12,0],[0,12],[-12,0]],'#f0ad5f');
      ring(0,0,6,'#502d37',3);ctx.fillStyle='#fff9dd';ctx.fillRect(-2,-2,4,4);
      const a=Math.atan2(game.player.y-e.y,game.player.x-e.x);line(Math.cos(a)*6,Math.sin(a)*6,Math.cos(a)*20,Math.sin(a)*20,'#ffe9a9',4);
    }else if(e.type==='runner'){
      polygon([[-18,5],[-12,-9],[-5,-4],[0,-19],[8,-6],[18,-12],[14,9],[0,16]],'#25664c','#9cf7b6');
      polygon([[-8,-3],[9,-5],[5,7],[-7,7]],'#77dba2');line(-6,0,7,0,'#0c3c3e',4);
      polygon([[-18,9],[-25,13],[-14,13]],'#b9ffd1');
    }else if(e.type==='splitter'){
      ctx.fillStyle='#a66cca';ctx.beginPath();ctx.arc(0,0,17,0,7);ctx.fill();ring(0,0,18,'#e0adff',1.2);
      for(const dx of [-7,7]){ctx.fillStyle='#47275e';ctx.beginPath();ctx.arc(dx,1,6,0,7);ctx.fill();ctx.fillStyle='#ffe3ff';ctx.fillRect(dx-2,-1,4,4);}
      polygon([[-3,-16],[0,-23],[4,-16]],'#efbeff');line(0,-9,0,11,'#eac5ff',1);
    }else if(e.type==='mortar'){
      rr(-17,-11,34,28,5,'#97573b','#ffd498');rr(-12,-18,9,20,3,'#e8ac71');rr(3,-18,9,20,3,'#e8ac71');
      rr(-9,3,18,8,2,'#3a2835');ctx.fillStyle='#ffe4a7';ctx.fillRect(-5,5,10,3);
      line(-19,15,-24,20,'#dda47c',4);line(19,15,24,20,'#dda47c',4);
    }else if(e.type==='warder'){
      polygon([[-18,-13],[0,-21],[18,-13],[18,12],[0,21],[-18,12]],'#194d61','#a5f7fa');
      polygon([[-12,-8],[0,-14],[12,-8],[12,9],[0,15],[-12,9]],'#428b98','#b1faff');
      rr(-9,-4,18,8,3,'#102c43');line(-5,0,5,0,'#fff5bd',3);line(0,-17,0,-10,'#e3fffc',2);line(0,11,0,17,'#e3fffc',2);
    }else if(e.variant==='origin'){
      originSprite(e,t);
    }else{
      ctx.shadowColor='#ff375f';ctx.shadowBlur=22;
      polygon([[-49,-16],[-40,-44],[-24,-29],[0,-43],[24,-29],[40,-44],[49,-16],[41,25],[23,44],[-23,44],[-41,25]],'#4e203c','#ff5b86');
      ctx.shadowBlur=0;
      polygon([[-33,-14],[-20,-26],[0,-18],[20,-26],[33,-14],[28,20],[0,34],[-28,20]],'#8f3457');
      polygon([[-27,-5],[-7,0],[-10,10],[-25,6]],'#ffd5b6');polygon([[27,-5],[7,0],[10,10],[25,6]],'#ffd5b6');
      polygon([[-11,20],[0,12],[11,20],[0,26]],'#ff7e9c');
      ring(0,0,52+Math.sin(t*.004)*2,'#ff65832b',1);
      if(e.variant==='gate'){rr(-42,-10,84,12,3,'#b29a80');rr(-16,-25,32,13,3,'#eec87c');rr(-7,-23,14,8,2,'#633c3b');}
      if(e.variant==='storm'){polygon([[-45,-10],[-61,-29],[-56,2],[-68,17],[-41,9]],'#9692d3','#e0cbff');polygon([[45,-10],[61,-29],[56,2],[68,17],[41,9]],'#9692d3','#e0cbff');}
      if(e.variant==='reaper'){line(-43,19,-61,-29,'#a7f4bd',5);polygon([[-62,-28],[-40,-48],[-10,-44],[-39,-35]],'#bdffe1','#e7fff2');rr(-14,-13,28,11,3,'#173d36');line(-9,-7,9,-7,'#b6ffb8',3);}
      if(e.variant==='prism'){polygon([[0,-62],[21,-39],[0,-20],[-21,-39]],'#8ee6ff88','#c8f6ff');ring(0,0,56,'#aeeeff',1.5);}
      if(e.variant==='core'){ring(0,0,58,'#ffdaa4',3);ring(0,0,48,'#fff0c7',1);polygon([[0,-25],[22,0],[0,25],[-22,0]],'#ffd9a4','#fff5d5');ring(0,0,9,'#853756',5);}
      if(e.variant==='bastion'){rr(-44,-18,88,18,3,'#ae9e78');rr(-32,8,64,13,3,'#d9c79a');rr(-9,-15,18,12,2,'#583d4c');}
      if(e.variant==='hydra'){polygon([[-24,-18],[-57,-43],[-51,-4],[-30,16]],'#9adba2','#d6ffb5');polygon([[24,-18],[57,-43],[51,-4],[30,16]],'#9adba2','#d6ffb5');}
      if(e.variant==='oracle'){polygon([[0,-64],[28,-34],[0,-7],[-28,-34]],'#c59bea88','#e7c8ff');ring(0,-28,13,'#e9cffc',2);}
      if(e.variant==='forge'){rr(-43,-14,86,23,4,'#d47c40');ring(0,0,28,'#ffd083',6);ring(0,0,12,'#ffe9c7',5);}
      if(e.variant==='eclipse'){ctx.save();ctx.rotate(t*.0003);ring(0,0,56,'#d1b5ff',3);line(-55,0,55,0,'#b9d5ff',2);line(0,-55,0,55,'#e4c6ff',2);ctx.restore();}
    }
    if(e.type!=='mite'&&e.type!=='boss'){
      rr(-16,23,32,3,1,'#343043');rr(-16,23,32*Math.max(0,e.hp/e.maxHp),3,1,'#e6cee9');
    }
    if(e.frozen>0){ctx.strokeStyle='#b8f2ff';ctx.lineWidth=1.5;polygon([[-20,-13],[0,-22],[20,-12],[19,17],[-2,22],[-20,12]],'#a8eaff33','#b8f2ff');}
    ctx.restore();
  }
  function heroSprite(x,y,t,dx,dy){
    const s=tile/48;ctx.save();ctx.translate(x,y);ctx.scale(s,s);
    ctx.fillStyle='#0006';ctx.beginPath();ctx.ellipse(0,16,17,5,0,0,7);ctx.fill();
    const bob=Math.sin(t*.003)*1.2;
    ctx.translate(0,bob);
    const angle=Math.atan2(dy,dx);
    ctx.save();ctx.rotate(angle+Math.PI/2);
    polygon([[-10,3],[-15,22],[0,18],[10,23],[10,3]],'#75a643');
    ctx.restore();
    rr(-10,5,7,12,2,'#73869d');rr(3,5,7,12,2,'#73869d');
    rr(-14,-9,28,23,8,'#d3e5d7','#eaffd5');
    rr(-12,-6,24,12,5,'#172e3e');
    ctx.shadowColor=C.lime;ctx.shadowBlur=12;
    rr(-8,-3,16,5,2,C.lime);ctx.shadowBlur=0;
    polygon([[-3,-10],[0,-17],[4,-10]],'#e7ffb5');
    rr(-18,2,6,10,2,'#9aaeb5');rr(12,2,6,10,2,'#9aaeb5');
    ctx.save();ctx.rotate(angle);rr(11,-3,16,6,2,'#a9d7db');rr(21,-4,6,8,2,'#e4ffef');ctx.restore();
    ctx.restore();
  }

  function drawGrid(t){
    ctx.fillStyle='#0b1423';ctx.fillRect(0,0,width,height);
    const g=ctx.createRadialGradient(width*.5,height*.4,0,width*.5,height*.4,height*.7);g.addColorStop(0,'#21304a55');g.addColorStop(1,'#090f1e00');ctx.fillStyle=g;ctx.fillRect(0,0,width,height);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const c=center(x,y);rr(x*tile+2,y*tile+2,tile-4,tile-4,4,(x+y)%2?'#13203675':'#17243a75');
      ctx.fillStyle='#2e3e5555';ctx.fillRect(c.x-.8,c.y-.8,1.6,1.6);
    }
    ctx.fillStyle=game.stage.color+'0b';ctx.fillRect(0,0,width,height);
    const origin=game.enemies.find(e=>e.variant==='origin');
    if(game.sector===20){
      ctx.fillStyle=origin?.hp<=origin?.maxHp*.5?'#6c153e18':'#a9784310';ctx.fillRect(0,0,width,height);
      for(let i=0;i<24;i++){
        const x=((i*73+29)%337)/337*width,y=((i*137+19)%431)/431*height;
        ctx.fillStyle=i%3?'#ffe9b366':'#e3c5ff88';ctx.fillRect(x,y,i%3?1:2,1);
      }
      ctx.strokeStyle=origin?'#ffe2a177':'#e9c28433';ctx.lineWidth=2;ctx.strokeRect(1,1,width-2,height-2);
    }
    ctx.lineWidth=1;
    for(let y=0;y<=H;y++)for(let x=0;x<=W;x++){
      line(x*tile-2,y*tile,x*tile+2,y*tile,'#3b4a6133');line(x*tile,y*tile-2,x*tile,y*tile+2,'#3b4a6133');
    }
    const visibleGame=animation?animation.before:game;
    for(const e of visibleGame.enemies.filter(e=>e.type==='boss'&&e.weakSide)){
      const [dx,dy]={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]}[e.weakSide];
      for(let offset=-1;offset<=1;offset++){
        const xx=e.x+dx*2+(dy?offset:0),yy=e.y+dy*2+(dx?offset:0);
        if(xx<0||xx>=W||yy<0||yy>=H)continue;
        rr(xx*tile+3,yy*tile+3,tile-6,tile-6,4,'#ffe2a122','#ffe2a188');
      }
      const p=center(e.x+dx*1.6,e.y+dy*1.6);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(-dy,-dx));polygon([[-6,-5],[4,0],[-6,5]],'#ffe2a1');ctx.restore();
    }
    for(const f of visibleGame.fires){const c=center(f.x,f.y);rr(f.x*tile+4,f.y*tile+4,tile-8,tile-8,5,'#ff7a3a30','#ffad5f50');ctx.globalAlpha=.5+.15*Math.sin(t*.005+f.x);polygon([[c.x-tile*.12,c.y+tile*.2],[c.x-tile*.16,c.y],[c.x,c.y-tile*.22],[c.x+tile*.15,c.y+tile*.1]],'#ffb972');ctx.globalAlpha=1;}
    if(started&&!animation&&!helpOpen&&!soundOpen){
      const danger=new Map();
      const stopped=new Set(selection?.preview.stopped||[]);
      for(const e of game.enemies){
        if(e.frozen>0||stopped.has(e.id))continue;
        if(!e.intent)continue;
        for(const p of e.intent.cells){
          if(e.intent.kind!=='move'||dist(p,selection||game.player)<=1)danger.set(`${p.x},${p.y}`,p);
        }
      }
      for(const p of danger.values()){
        ctx.lineWidth=.8;rr(p.x*tile+3,p.y*tile+3,tile-6,tile-6,4,'#ff47751b','#ff698b55');
        const c=center(p.x,p.y);line(c.x-3,c.y+tile*.32,c.x+3,c.y+tile*.32,'#ff6b8e99',1.5);
      }
      for(let yy=game.player.y-1;yy<=game.player.y+1;yy++)for(let xx=game.player.x-1;xx<=game.player.x+1;xx++)if(game.canMove(xx,yy)){
        const sel=selection&&selection.x===xx&&selection.y===yy;
        ctx.lineWidth=sel?2:1;rr(xx*tile+3,yy*tile+3,tile-6,tile-6,5,sel?'#d7ff6c33':null,sel?C.lime:'#d9f2ff77');
        if(!game.occupied(xx,yy)&&(xx!==game.player.x||yy!==game.player.y)){
          const c=center(xx,yy),dx=xx-game.player.x,dy=yy-game.player.y;
          ctx.save();ctx.translate(c.x,c.y);ctx.rotate(Math.atan2(dy,dx));ctx.globalAlpha=.3;line(-4,0,4,0,'#d9f2ff',1.3);line(1,-3,4,0,'#d9f2ff',1.3);line(1,3,4,0,'#d9f2ff',1.3);ctx.restore();
        }
      }
      if(selection&&selection.preview){
        const preview=selection.preview;
        for(const p of preview.pulse)rr(p.x*tile+4,p.y*tile+4,tile-8,tile-8,4,'#c39aff16');
        for(const cells of preview.beams)for(const p of cells)rr(p.x*tile+3,p.y*tile+3,tile-6,tile-6,4,'#7eeaff35','#7eeaff70');
        for(const e of preview.events.filter(e=>e.type==='death')){const c=center(e.x,e.y);ring(c.x,c.y,tile*.38,'#d7ff6c',1.7);}
      }
    }
    for(const p of visibleGame.pickups){const c=center(p.x,p.y);ctx.save();ctx.translate(c.x,c.y);const s=tile/48;ctx.scale(s,s);rr(-10,-10,20,20,5,'#164f47','#8df2be');rr(-2,-6,4,12,1,C.green);rr(-6,-2,12,4,1,C.green);ctx.restore();}
  }

  function threatContext(){
    if(!interactive())return [];
    const threats=selection?selection.preview.threats:game.enemies.filter(e=>!(e.frozen>0)&&e.intent?.cells.some(p=>p.x===game.player.x&&p.y===game.player.y)).map(e=>({...e,state:'aim'}));
    return threats.map((e,i)=>({...e,label:selection?String.fromCharCode(65+i):'!'}));
  }
  function threatColor(e){return ['killed','bossStopped'].includes(e.state)?C.lime:e.state==='frozen'?C.cyan:C.pink;}
  function drawThreatLinks(){
    const target=center((selection||game.player).x,(selection||game.player).y);
    ctx.save();
    for(const e of threatContext()){
      const from=center(e.x,e.y),dx=target.x-from.x,dy=target.y-from.y,length=Math.hypot(dx,dy);
      if(length<tile*.4)continue;
      const ux=dx/length,uy=dy/length,to={x:target.x-ux*tile*.35,y:target.y-uy*tile*.35},color=threatColor(e);
      ctx.setLineDash(['hit','aim'].includes(e.state)?[]:[4,4]);
      line(from.x,from.y,to.x,to.y,color+'aa',selection?2:1.4);ctx.setLineDash([]);
      polygon([[to.x,to.y],[to.x-ux*7-uy*4,to.y-uy*7+ux*4],[to.x-ux*7+uy*4,to.y-uy*7-ux*4]],color);
    }
    ctx.restore();
  }
  function drawThreatMarkers(){
    ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
    for(const e of threatContext()){
      const p=center(e.x,e.y),color=threatColor(e),boss=e.type==='boss';
      ring(p.x,p.y,tile*(boss?1.17:.39),color,2.5);
      const x=Math.min(width-12,p.x+tile*(boss?.95:.29)),y=Math.max(12,p.y-tile*(boss?.95:.35));
      rr(x-12,y-10,24,20,6,'#0b1322',color);ctx.fillStyle=color;ctx.font='bold 12px sans-serif';
      ctx.fillText(e.label+(e.state==='killed'?'×':e.state==='frozen'?'❄':''),x,y);
    }
    if(selection){
      const p=center(selection.x,selection.y),damage=selection.preview.damage,color=damage?C.pink:C.lime;
      const y=Math.min(height-9,p.y+tile*.31);
      rr(p.x-25,y-8,50,16,4,'#0a1425ee',color);ctx.fillStyle=color;ctx.font='bold 9px sans-serif';ctx.fillText(damage?'HP −'+damage:'被弾なし',p.x,y);
    }
    ctx.restore();
  }

  function drawActors(t){
    const a=animation,elapsed=a?t-a.start:0;
    const before=a?a.before:null;
    const live=new Map(game.enemies.map(e=>[e.id,e]));
    const enemies=a?[...before.enemies,...game.enemies.filter(e=>!before.enemies.some(b=>b.id===e.id))]:game.enemies;
    for(const e of enemies){
      if(victoryScene&&(e.id===victoryScene.boss.id||victoryScene.disabledIds.has(e.id)))continue;
      let x=e.x,y=e.y,alpha=1;
      if(a){
        const after=live.get(e.id),old=before.enemies.find(b=>b.id===e.id),death=a.events.find(ev=>ev.type==='death'&&ev.id===e.id),disabled=a.events.find(ev=>ev.type==='disabled'&&ev.id===e.id);
        if(old&&!after){const dt=death?eventTime(death):disabled?eventTime(disabled)+160:220;if(elapsed>=dt)continue;if(disabled)alpha*=Math.min(1,Math.max(0,(dt-elapsed)/160));}
        if(!old){alpha=Math.max(0,Math.min(1,(elapsed-540)/180));if(alpha===0)continue;}
        else if(after){const p=Math.max(0,Math.min(1,(elapsed-440)/190));x=old.x+(after.x-old.x)*p;y=old.y+(after.y-old.y)*p;}
        const hit=a.events.find(ev=>ev.type==='hit'&&ev.id===e.id&&Math.abs(elapsed-eventTime(ev))<60);
        if(hit)alpha=.5+.5*Math.sin(elapsed*.12);
      }
      const c=center(x,y);enemySprite(e,c.x,c.y,t,alpha);
    }
    let px=game.player.x,py=game.player.y;
    if(a){const p=1-Math.pow(1-Math.min(1,elapsed/110),3);px=before.player.x+(game.player.x-before.player.x)*p;py=before.player.y+(game.player.y-before.player.y)*p;}
    const p=center(px,py);
    if(a&&elapsed<180&&!reduced){
      const from=center(before.player.x,before.player.y);
      ctx.save();ctx.globalCompositeOperation='lighter';
      line(from.x,from.y,p.x,p.y,'#caff6555',tile*.42*(1-elapsed/180));
      line(from.x,from.y,p.x,p.y,'#eaffb499',tile*.12*(1-elapsed/180));
      ctx.restore();
    }
    if(!a&&started){ring(p.x,p.y,tile*.44,'#d7ff6c55',1.2);ring(p.x,p.y,tile*(.47+.02*Math.sin(t*.003)),'#d7ff6c16',1);}
    heroSprite(p.x,p.y,t,game.player.dx,game.player.dy);
  }

  const eventTime=e=>e.type==='hurt'||e.type==='enemyAttack'?460:e.type==='disabled'?300:e.type==='networkDown'?260:e.type==='heal'?90:e.type==='bossEnter'?650:130+Math.min(8,e.depth||0)*38;
  function emit(x,y,color,n=15,power=1){
    if(reduced)n=Math.min(4,n);
    for(let i=0;i<n;i++){
      const a=Math.random()*Math.PI*2,s=(.6+Math.random()*2.2)*power;
      particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,color,size:1+Math.random()*3,born:now,life:260+Math.random()*300});
    }
    if(particles.length>500)particles.splice(0,particles.length-500);
  }
  function emitEvent(e){
    const p=center(e.x||0,e.y||0);
    if(e.type==='disabled')emit(p.x,p.y,C.cyan,7,.6);
    if(e.type==='bossEnter'){
      sound.sync();sound.fx('boss');
      if(game.enemies.some(b=>b.id===e.id&&b.variant==='origin')){
        const el=$('boss-intro');el.classList.remove('show');void el.offsetWidth;el.classList.add('show');
        shake=reduced?0:6;emit(p.x,p.y,'#ffe1a1',48,2);
      }
    }
    if(e.type==='death'){
      emit(p.x,p.y,e.kind==='brute'?C.purple:C.pink,e.kind==='boss'?80:17,e.kind==='boss'?3:1.3);
      if(e.kind==='boss'){shake=9;sound.fx('boom');sound.sync();}
      else if(animation.soundedKills++<6)sound.fx('kill',animation.soundedKills);
      shake=Math.max(shake,game.lastKills>=5?3.5:1.7);
    }
    if(e.type==='boom'){emit(p.x,p.y,C.orange,12,1.3);if(animation.soundedBooms++<3)sound.fx('boom');}
    if(e.type==='hurt'){shake=6;sound.fx('hurt');floats.push({x:p.x,y:p.y-tile*.45,text:'−'+e.amount,color:C.pink,born:now});}
    if(e.type==='heal'){emit(p.x,p.y,C.green,18);floats.push({x:p.x,y:p.y-tile*.45,text:'+'+e.amount,color:C.green,born:now});}
    if(e.type==='hit'&&e.boss){
      animation.bossFloats??=new Set();
      if(!animation.bossFloats.has(e.id)){
        animation.bossFloats.add(e.id);
        const total=animation.events.filter(v=>v.type==='hit'&&v.id===e.id).reduce((sum,v)=>sum+v.amount,0);
        floats.push({x:p.x,y:p.y-tile*.3,text:'−'+total,color:'#fff2c5',born:now});
      }
    }
  }
  function drawEffects(t){
    const a=animation;
    if(a){
      const elapsed=t-a.start;
      for(let i=0;i<a.events.length;i++){
        const e=a.events[i],at=eventTime(e),age=elapsed-at;
        if(finaleOwns(e))continue;
        if(age>=0&&!a.fired.has(i)){a.fired.add(i);emitEvent(e);}
        if(age<0||age>350)continue;
        const life=1-age/350;ctx.save();ctx.globalAlpha=life;
        if(e.type==='beam'&&e.cells.length){
          const from=center(e.x,e.y),to=center(e.cells[e.cells.length-1].x,e.cells[e.cells.length-1].y);
          ctx.globalCompositeOperation='lighter';ctx.shadowColor=e.charged?'#ffc65f':C.cyan;ctx.shadowBlur=15;
          line(from.x,from.y,to.x,to.y,e.charged?'#ffcf7688':'#239ca588',tile*(e.charged?.38:.29)*life);line(from.x,from.y,to.x,to.y,e.charged?'#ffe2a1':C.cyan,tile*.12*life);line(from.x,from.y,to.x,to.y,'#f3fff2',tile*.04*life);
          ctx.shadowBlur=0;
        }
        if(e.type==='networkDown'){
          const p=center(e.x,e.y);ring(p.x,p.y,Math.hypot(width,height)*Math.min(1,age/250),C.cyan,3*life);
        }
        if(e.type==='disabled'){const p=center(e.x,e.y);ring(p.x,p.y,tile*.33,C.cyan,2*life);}
        if(e.type==='pulse'||e.type==='boom'){
          const p=center(e.x,e.y),r=tile*(e.type==='pulse'?e.r+.45:game.weapons.blast===3?2.2:1.2)*Math.min(1,age/220);
          ctx.globalCompositeOperation='lighter';const color=e.type==='boom'?C.orange:C.purple;
          ring(p.x,p.y,r,color,3*life);ring(p.x,p.y,r*.8,color,1*life);
          if(age<90){ctx.fillStyle=e.type==='boom'?'#ffd57d33':'#c3a2ff22';ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.fill();}
        }
        if(e.type==='death'&&age<160){
          const p=center(e.x,e.y),k=1-age/160;
          ctx.globalCompositeOperation='lighter';ctx.globalAlpha=k;
          ring(p.x,p.y,tile*(.16+age/500),e.kind==='boss'?C.orange:'#ffb8cc',2*k);
          if(age<70){ctx.fillStyle='#fff5dd';ctx.beginPath();ctx.arc(p.x,p.y,tile*.19*k,0,7);ctx.fill();}
          line(p.x-tile*.33*k,p.y,p.x+tile*.33*k,p.y,'#ffe1bd',2*k);
          line(p.x,p.y-tile*.33*k,p.x,p.y+tile*.33*k,'#ffe1bd',2*k);
        }
        if(e.type==='arc'||e.type==='drone'){
          const from=center(e.from.x,e.from.y),to=center(e.to.x,e.to.y),color=e.type==='arc'?C.lime:'#ff91d4';
          ctx.globalCompositeOperation='lighter';ctx.lineWidth=2;ctx.strokeStyle=color;ctx.shadowColor=color;ctx.shadowBlur=9;
          ctx.beginPath();ctx.moveTo(from.x,from.y);
          for(let j=1;j<5;j++)ctx.lineTo(from.x+(to.x-from.x)*j/5+Math.sin(j*17+Math.floor(age/40))*7,from.y+(to.y-from.y)*j/5+Math.cos(j*13)*5);
          ctx.lineTo(to.x,to.y);ctx.stroke();
        }
        if(e.type==='enemyAttack')for(const p of e.cells){ctx.globalAlpha=life*.5;rr(p.x*tile+4,p.y*tile+4,tile-8,tile-8,3,'#ff567e');}
        if(e.type==='meteor'){
          const p=center(e.x,e.y);ctx.globalCompositeOperation='lighter';line(p.x+tile*.8*life,p.y-tile*2*life,p.x,p.y,'#ffbb7966',tile*.4*life);ring(p.x,p.y,tile*(1.4-life),C.orange,4*life);
        }
        if(e.type==='freeze'){const p=center(e.x,e.y);ring(p.x,p.y,tile*.43,'#b5f2ff',2*life);}
        if(e.type==='fire')for(const p of e.cells){ctx.globalAlpha=life*.25;rr(p.x*tile+5,p.y*tile+5,tile-10,tile-10,4,'#ffad65');}
        if(e.type==='hurt'){
          const target=center(game.player.x,game.player.y);
          for(const source of a.forecast?.threats.filter(e=>e.state==='hit')||[]){
            const from=center(source.x,source.y);ctx.globalAlpha=life*.8;line(from.x,from.y,target.x,target.y,C.pink,3*life);
          }
          ctx.globalAlpha=life*.15;ctx.fillStyle=C.pink;ctx.fillRect(0,0,width,height);
        }
        ctx.restore();
      }
    }
    particles=particles.filter(p=>t-p.born<p.life);
    ctx.save();ctx.globalCompositeOperation='lighter';
    for(const p of particles){const age=t-p.born,frames=age/16;ctx.globalAlpha=Math.pow(1-age/p.life,1.5);ctx.fillStyle=p.color;const x=p.x+p.vx*frames,y=p.y+p.vy*frames+frames*frames*.014;line(x-p.vx*1.8,y-p.vy*1.8,x,y,p.color,p.size*.6);ctx.fillRect(x-p.size/2,y-p.size/2,p.size,p.size);}
    ctx.restore();floats=floats.filter(f=>t-f.born<800);
    for(const f of floats){const age=t-f.born;ctx.globalAlpha=1-age/800;ctx.font=`800 ${tile*.4}px sans-serif`;ctx.textAlign='center';ctx.fillStyle=f.color;ctx.fillText(f.text,f.x,f.y-age*.035);ctx.globalAlpha=1;}
  }

  const FINALE_MS=8000;
  const clamp=n=>Math.max(0,Math.min(1,n));
  function rememberBest(){
    let best=game.score;try{best=Math.max(best,Number(localStorage.getItem('turn-burst-best-v5'))||0);localStorage.setItem('turn-burst-best-v5',String(best));}catch{}return best;
  }
  function beginFinale(before){
    const boss=before.enemies.find(e=>e.type==='boss'),death=animation.events.find(e=>e.type==='death'&&e.id===boss?.id);
    if(game.phase!=='won'||game.sector!==20||!boss||!death)return;
    const ids=new Set(animation.events.filter(e=>e.type==='disabled').map(e=>e.id));
    victoryScene={boss:{...boss,variant:'origin'},survivors:before.enemies.filter(e=>ids.has(e.id)),disabledIds:ids,start:animation.start+eventTime(death),pausedAt:null,cues:new Set(),stage:-1};
    rememberBest();sound.stop();selection=null;pointer=null;
    $('finale-kicker').textContent='FINAL BLOW';$('finale-title').textContent='臨界点、突破。';
    $('finale-overlay').hidden=false;$('game').classList.add('victory-finale');
    $('combo').classList.remove('show');$('sector-banner').classList.remove('show');
    updateSound();
  }
  function finaleOwns(e){return victoryScene&&(e.id===victoryScene.boss.id||victoryScene.disabledIds.has(e.id)||e.type==='networkDown');}
  function finaleSound(kind){
    if(kind==='impact'){sound.tone(72,1.1,'sine',.65,0,26);sound.tone(280,.5,'triangle',.24,0,70);}
    if(kind==='collapse'){sound.fx('boom');sound.tone(370,.22,'triangle',.16,0,80);}
    if(kind==='charge'){sound.tone(100,.9,'sawtooth',.12,0,900);sound.tone(55,1,'sine',.5,0,125);}
    if(kind==='blast'){sound.tone(95,1.6,'sine',.85,0,22);sound.tone(540,.7,'sawtooth',.16,0,38);sound.tone(1600,.9,'triangle',.18,0,130);}
    if(kind==='silence'){
      [164.81,246.94,329.63,415.30,493.88,659.25].forEach((f,i)=>sound.tone(f,1.45,'triangle',.17,i*.09));
      sound.tone(82.41,1.7,'sine',.42);
    }
  }
  function drawFinale(t){
    const scene=victoryScene;if(!scene)return;
    const ms=t-scene.start;if(ms<0)return;
    const sec=ms/1000,cx=width*.5,cy=height*.37,diag=Math.hypot(width,height);
    const stage=sec<1.1?0:sec<4.8?1:sec<6.2?2:3;
    if(stage!==scene.stage){
      scene.stage=stage;
      const captions=[['FINAL BLOW','臨界点、突破。'],['CORE COLLAPSE','核心崩壊'],['SYSTEM SHUTDOWN','防衛群、停止。'],['ORIGIN SILENCED','街に、静けさが戻る。']][stage];
      $('finale-kicker').textContent=captions[0];$('finale-title').textContent=captions[1];
    }
    function cue(id,at,fn){if(ms>=at&&!scene.cues.has(id)){scene.cues.add(id);if(ms-at<400)fn();}}
    cue('impact',0,()=>{finaleSound('impact');shake=reduced?0:11;});
    for(let i=0;i<12;i++)cue('burst'+i,1100+i*220,()=>{finaleSound('collapse');shake=reduced?0:5+i*.4;});
    cue('charge',3900,()=>finaleSound('charge'));
    cue('blast',4800,()=>{finaleSound('blast');shake=reduced?0:22;emit(cx,cy,'#ffe5a1',100,4);});
    cue('silence',6300,()=>finaleSound('silence'));
    // Keep the battle visible under the cinematic; no layout changes or simulation steps.
    ctx.save();ctx.fillStyle='#030611';ctx.globalAlpha=.55*clamp(sec/.28);ctx.fillRect(0,0,width,height);ctx.globalAlpha=1;
    for(const e of scene.survivors){
      const p=center(e.x,e.y),off=5+Math.hypot(p.x-cx,p.y-cy)/diag*.9;
      const fade=clamp((sec-off)/.6);enemySprite(e,p.x,p.y,t,(1-fade)*.65);
      if(sec>=off&&sec<off+.6){ctx.globalAlpha=(1-fade)*.8;ring(p.x,p.y,tile*(.2+fade*.6),C.cyan,2);ctx.globalAlpha=1;}
    }
    const from=center(scene.boss.x,scene.boss.y),travel=reduced?1:clamp(sec/.65),ease=1-Math.pow(1-travel,3);
    const bx=from.x+(cx-from.x)*ease,by=from.y+(cy-from.y)*ease;
    if(sec<4.8){
      const contraction=sec>3.9?1-.4*clamp((sec-3.9)/.9):1;
      const scale=(1+ease*.24)*contraction;
      ctx.save();ctx.translate(bx,by);ctx.scale(scale,scale);
      enemySprite(scene.boss,0,0,reduced?0:t,1);
      ctx.globalCompositeOperation='lighter';
      // Bright fractures branch across the boss instead of only showing a text banner.
      const crack=clamp(sec/1.4);ctx.globalAlpha=crack*.9;
      for(let i=0;i<7;i++){
        const a=i*Math.PI*2/7+.2,r=tile*(.45+i%3*.28)*crack;
        line(0,0,Math.cos(a)*r*.48,Math.sin(a)*r*.48,'#fff7d8',2);
        line(Math.cos(a)*r*.48,Math.sin(a)*r*.48,Math.cos(a+.28)*r,Math.sin(a+.28)*r,'#ffc86b',1.5);
      }
      ctx.restore();
      for(let i=0;i<12;i++){
        const age=sec-(1.1+i*.22);if(age<0||age>.55)continue;
        const a=i*2.399,r=tile*(.3+(i%4)*.23),x=bx+Math.cos(a)*r,y=by+Math.sin(a)*r;
        ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=1-age/.55;
        ring(x,y,tile*(.08+age*1.35),'#ffd894',4*(1-age/.55));
        ctx.fillStyle='#fff3ce';ctx.beginPath();ctx.arc(x,y,tile*.22*(1-age/.55),0,Math.PI*2);ctx.fill();
        for(let j=0;j<7;j++){const b=j*Math.PI*2/7;line(x+Math.cos(b)*age*tile,y+Math.sin(b)*age*tile,x+Math.cos(b)*age*tile*2,y+Math.sin(b)*age*tile*2,'#ffb45c',2);}
        ctx.restore();
      }
      if(sec>=3.9){
        const charge=clamp((sec-3.9)/.9);ctx.save();ctx.globalCompositeOperation='lighter';
        for(let i=0;i<(reduced?8:28);i++){
          const a=i*2.399,r=tile*(.3+((i*.137+1-charge)%1)*3.8);
          ctx.globalAlpha=charge*.7;line(cx+Math.cos(a)*r,cy+Math.sin(a)*r,cx+Math.cos(a)*(r+tile*.5),cy+Math.sin(a)*(r+tile*.5),'#ffe6af',1.4);
        }
        ring(cx,cy,tile*(2.1-charge*1.7),'#ffedbd',2+charge*3);ctx.restore();
      }
    }
    if(sec>=4.8){
      const age=sec-4.8;ctx.save();ctx.globalCompositeOperation='lighter';
      for(let i=0;i<3;i++){
        const p=clamp((age-i*.15)/1.8);if(age<i*.15||p>=1)continue;
        ctx.globalAlpha=(1-p)*.85;ring(cx,cy,diag*p,'#ffe9b4',(reduced?2:8)*(1-p)+1);
        ring(cx,cy,diag*p*.94,'#ff9c88',2*(1-p));
      }
      for(let i=0;i<(reduced?12:64);i++){
        const a=i*2.399,speed=tile*(.45+(i%9)*.18),r=tile*.2+age*speed;
        ctx.globalAlpha=clamp(1-age/(1.8+(i%5)*.45));
        const x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r+age*age*tile*.1;
        ctx.save();ctx.translate(x,y);if(!reduced)ctx.rotate(a+age*(i%2?1:-1));
        polygon([[-3,-7],[3,-3],[2,7],[-2,4]],i%3?'#ffdf97':'#c9adff');ctx.restore();
      }
      const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,tile*(.8+age*.4));
      glow.addColorStop(0,'#fff1b988');glow.addColorStop(1,'#ffc97700');ctx.globalAlpha=clamp(1-age/2.1);ctx.fillStyle=glow;ctx.fillRect(0,0,width,height);
      ctx.restore();
      if(age<.38){ctx.globalAlpha=(reduced?.12:.8)*(1-age/.38);ctx.fillStyle='#fff4d6';ctx.fillRect(0,0,width,height);ctx.globalAlpha=1;}
      if(sec>=6.2){
        const fade=clamp((sec-6.2)/.7);ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=fade*.65;
        for(let i=0;i<(reduced?12:40);i++){
          const x=((i*73+29)%337)/337*width,y=height-((i*137+sec*25)%height);
          ctx.fillStyle=i%3?'#ffe7a2':'#b4e6ff';ctx.fillRect(x,y,i%4?1.4:2.5,i%4?1.4:2.5);
        }
        ring(cx,cy,tile*(.7+.05*Math.sin(sec*2)),'#ffe1a166',1);
        ctx.restore();
      }
    }
    ctx.fillStyle='#02040b';ctx.globalAlpha=.8;const band=height*.055*clamp(sec/.4);
    ctx.fillRect(0,0,width,band);ctx.fillRect(0,height-band,width,band);ctx.restore();
  }
  function finishFinale(){
    victoryScene=null;animation=null;particles=[];floats=[];shake=0;
    $('finale-overlay').hidden=true;$('game').classList.remove('victory-finale');
    $('clock-state').classList.remove('running');$('clock-state').innerHTML='<i></i> OPERATION COMPLETE';
    updateSound();updateHUD();showResult(true);
  }

  function render(t){
    if(document.hidden){requestAnimationFrame(render);return;}
    now=t;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);ctx.save();
    if(shake>.1&&!reduced){ctx.translate((Math.random()-.5)*shake,(Math.random()-.5)*shake);shake*=.88;}
    drawGrid(t);drawThreatLinks();drawActors(t);drawThreatMarkers();drawEffects(t);drawFinale(t);ctx.restore();
    if(animation){
      const elapsed=t-animation.start;
      if(elapsed>170&&!animation.comboShown){animation.comboShown=true;updateHUD();if(game.lastKills>=3&&!victoryScene)showCombo(game.lastKills);}
      if(elapsed>animation.duration&&!victoryScene){animation=null;finishTurn();}
    }
    if(victoryScene&&t-victoryScene.start>=FINALE_MS)finishFinale();
    if(game.phase==='upgrade'&&t>=upgradeReadyAt&&!$('upgrade-screen').hidden){$('choices').classList.remove('choices-locked');$('choices').setAttribute('aria-disabled','false');}
    requestAnimationFrame(render);
  }
  function showCombo(n){
    const el=$('combo');el.innerHTML=`<strong>${n}</strong><span>撃破</span><small>${n>=12?'TOTAL ANNIHILATION':n>=7?'CHAIN REACTION':'BURST KILL'}</small>`;
    el.classList.remove('show');void el.offsetWidth;el.classList.add('show');
  }
  function banner(text){const el=$('sector-banner');el.textContent=text;el.classList.remove('show');void el.offsetWidth;el.classList.add('show');}

  function updateHUD(){
    $('health').innerHTML=Array.from({length:game.player.maxHp},(_,i)=>`<i class="${i<game.player.hp?'on':''}"></i>`).join('');
    $('health').classList.toggle('low',game.player.hp<=3);$('hp-number').textContent=`${game.player.hp} / ${game.player.maxHp}`;
    $('score').textContent=game.score.toLocaleString();$('turn').textContent=`TURN ${String(game.turn).padStart(2,'0')}`;
    $('sector').innerHTML=`${sectorLabel(game.sector)}/${STAGES.length} <b>${game.stage.name}</b>`;
    $('turn').textContent=game.reinforcementsOver?`残り ${game.enemies.length}体`:game.bossSpawned?`ボス戦 ${game.enemies.length}体`:`増援あと ${Math.max(0,game.stage.turns-game.sectorTurn)}手`;
    $('level').textContent=`CORE ${String(game.level+1).padStart(2,'0')}`;
    const prev=game.thresholds[game.xpLevel-1]||0,next=game.thresholds[game.xpLevel]||game.experience;
    $('xp').style.width=`${next===prev?100:Math.max(0,Math.min(100,(game.experience-prev)/(next-prev)*100))}%`;
    const maxed=game.buildComplete,eligible=UPGRADES.some(u=>game.canUpgrade(u.id));
    $('next-upgrade').textContent=maxed?'MAX CORE':!eligible?`次の強化：${game.sector<6?6:12}面`:game.armamentComplete?`コア改造 · あと${Math.max(0,next-game.experience)} XP`:`あと${Math.max(0,next-game.experience)} XP`;
    if(maxed)$('xp').style.width='100%';
    const boss=game.enemies.find(e=>e.type==='boss');$('boss-health').hidden=!boss;
    const final=boss?.variant==='origin',rage=final&&boss.hp<=boss.maxHp*.5;
    $('game').classList.toggle('final-sector',game.sector===20);$('boss-health').classList.toggle('final-health',final);$('boss-health').classList.toggle('awakened',rage);
    if(boss){const side={N:'上',S:'下',E:'右',W:'左'}[boss.weakSide];$('boss-name').textContent=(final?(rage?'FINAL / 核心露出':'FINAL BOSS / LAST ORIGIN'):(BOSS_NAMES[boss.variant]||BOSS_NAMES.king))+(side?' · 弱点 '+side:'');$('boss-hp').textContent=`${boss.hp} / ${boss.maxHp}`;$('boss-fill').style.width=boss.hp/boss.maxHp*100+'%';}
    $('loadout').innerHTML=`<button class="weapon-chip base" aria-label="武装と基本装備を見る">武装 ${game.ownedWeapons.length}/${game.slotLimit}</button>`+UPGRADES.filter(u=>game.weapons[u.id]).map(u=>{
      const period=game.weaponPeriod(u.id),wait=(period-(game.turn+1)%period)%period;
      const status=period>1?wait?`あと${wait}手`:'準備OK':'';
      return `<button class="weapon-chip${period>1&&!wait?' charged':''}" style="color:${u.color}" aria-label="${u.name} ${u.core?'改造ランク':'レベル'}${game.weapons[u.id]} ${status}">${u.icon}<small>${u.core?'R':''}${game.weapons[u.id]}${status?' · '+status:''}</small></button>`;
    }).join('');
  }
  function updateHint(){
    const el=$('hint');el.className='hint';
    const threats=threatContext(),detail=$('threat-detail');
    if(selection){
      const labels={hit:'攻撃が残る',killed:'撃破で阻止',frozen:'凍結で阻止',bossStopped:'ボス撃破で阻止'};
      detail.textContent=threats.length?threats.slice().sort((a,b)=>(a.state==='hit'?0:1)-(b.state==='hit'?0:1)).slice(0,3).map(e=>e.label+'：'+labels[e.state]).join(' / ')+(threats.length>3?' / ほか'+(threats.length-3)+'体':''):'この移動先を攻撃してくる敵はいません';
      if(selection.preview.armorBlocked)detail.textContent+='（装甲で'+selection.preview.armorBlocked+'軽減）';
    }else detail.textContent=threats.length?`赤い！の${threats.length}体が今いるマスを狙っています。長押しで対策を確認`:'移動先を長押し → 赤線は被弾元、緑の×は倒して阻止';
    if(selection&&selection.preview){
      const p=selection.preview;el.classList.add(p.damage?'danger':'preview');
      const dmg=p.damage?`HP −${p.damage}`:'ダメージなし';
      el.textContent=`この一手：${p.kills}撃破${p.bossDamage?` / ボス −${p.bossDamage}`:''} · ${dmg}`;
    }else if(animation)el.textContent='BURST IN PROGRESS';
    else if(game.turn===0)el.textContent='上の敵へ踏み込んでみよう。隣のマスをタップ';
    else if(game.turn<3)el.textContent='長押しで結果を確認。指を外へずらすとキャンセル';
    else if(game.reinforcementsOver&&game.enemies.length)el.textContent=`増援終了。残り${game.enemies.length}体を倒せばクリア`;
    else if(game.player.hp<=3)el.textContent='HPが残りわずか。緑の救急箱で回復';
    else if(game.enemies.some(e=>e.type==='boss'))el.textContent='ボスの光る側へ回り込むと、与えるダメージ2倍';
    else el.textContent='隣へ移動して攻撃 · 自分をタップでその場撃ち';
  }
  function interactive(){return started&&!helpOpen&&!soundOpen&&!animation&&game.phase==='play';}
  function point(event){const r=canvas.getBoundingClientRect();return{x:Math.floor((event.clientX-r.left)/r.width*W),y:Math.floor((event.clientY-r.top)/r.height*H)};}
  function select(x,y){
    if(selection&&selection.x===x&&selection.y===y)return;
    selection=game.canMove(x,y)?{x,y,preview:game.preview(x,y)}:null;updateHint();
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!interactive()||pointer!==null)return;e.preventDefault();sound.init();pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);
    $('boss-intro').classList.remove('show');
    const p=point(e);select(p.x,p.y);
    if(!selection){$('hint').textContent='白い枠のある、隣のマスを選んでください';}
  });
  canvas.addEventListener('pointermove',e=>{if(!interactive())return;if(pointer!==null&&pointer!==e.pointerId)return;if(pointer!==null||e.pointerType==='mouse'){const p=point(e);select(p.x,p.y);}});
  canvas.addEventListener('pointerup',e=>{
    if(pointer!==e.pointerId)return;pointer=null;
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    const p=point(e),chosen=selection;selection=null;
    if(interactive()&&chosen&&chosen.x===p.x&&chosen.y===p.y)act(p.x,p.y,chosen.preview);else updateHint();
  });
  canvas.addEventListener('pointercancel',()=>{pointer=null;selection=null;updateHint();});
  canvas.addEventListener('pointerleave',()=>{if(pointer===null){selection=null;updateHint();}});
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  document.addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
    if(soundOpen){if(e.key==='Escape')closeSound();return;}
    if(helpOpen){if(e.key==='Escape')closeHelp();return;}
    if(game.phase==='upgrade'&&started){const n=Number(e.key);if(n>=1&&n<=3)chooseUpgrade(game.offers[n-1]);return;}
    if(!interactive())return;
    const directions={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],q:[-1,-1],w:[0,-1],e:[1,-1],a:[-1,0],s:[0,0],d:[1,0],z:[-1,1],x:[0,1],c:[1,1],' ':[0,0]};
    const dir=directions[e.key];if(dir){e.preventDefault();selection=null;act(game.player.x+dir[0],game.player.y+dir[1]);}
  });
  function act(x,y,forecast=null){
    if(!interactive()||!game.canMove(x,y))return;
    $('boss-intro').classList.remove('show');
    const before=game.clone();forecast??=game.preview(x,y);sound.init();sound.fx('step');game.step(x,y);
    saveRun();
    animation={before,forecast,events:game.events.slice(),start:performance.now(),duration:reduced?700:800,fired:new Set(),comboShown:false,soundedKills:0,soundedBooms:0};
    beginFinale(before);
    $('clock-state').classList.add('running');$('clock-state').innerHTML='<i></i> BURST';updateHint();
  }
  function finishTurn(){
    sound.sync();updateHUD();updateHint();$('clock-state').classList.remove('running');$('clock-state').innerHTML='<i></i> TIME STOPPED';
    if(game.events.some(e=>e.type==='bossEnter')&&game.stage.boss!=='origin')banner('BOSS BATTLE / '+BOSS_NAMES[game.stage.boss]);
    const origin=game.enemies.find(e=>e.variant==='origin');
    if(origin&&origin.hp<=origin.maxHp*.5&&!finalAwakened){finalAwakened=true;banner('LAST ORIGIN / 核心露出');sound.fx('boss');}
    const end=game.events.find(e=>e.type==='reinforcementsEnd');
    if(end&&game.enemies.length)banner(`${end.bossDied?'ボス撃破':'増援終了'} / 残り${game.enemies.length}体`);
    if(game.phase==='rest')showRest();
    if(game.phase==='upgrade')showUpgrade();
    if(game.phase==='won'||game.phase==='lost')showResult();
  }
  function showUpgrade(){
    upgradeReadyAt=performance.now()+UPGRADE_SETTLE_MS;upgradePress=null;upgradeSawPointer=false;
    $('choices').classList.add('choices-locked');$('choices').setAttribute('aria-disabled','true');
    sound.fx('upgrade');$('upgrade-screen').hidden=false;$('upgrade-level').textContent=`${String(game.level+1).padStart(2,'0')} → ${String(game.level+2).padStart(2,'0')}`;
    $('upgrade-rule').textContent=game.armamentComplete?'装備MAX。回収した部品で、ノアのコアを改造します。武装枠は使いません。':`武装 ${game.ownedWeapons.length}/${game.slotLimit}系統。${game.ownedWeapons.length<game.slotLimit?'新しい武装は1枠使用。補助装備は別枠。':'選んだ武装と補助装備を強化します。'}`;
    $('choices').innerHTML=game.offers.map(id=>{const u=UPGRADES.find(u=>u.id===id),level=game.weapons[id],awaken=!u.support&&level===2&&u.max===3;return `<button class="upgrade-card${awaken||u.core?' awaken':''}" data-upgrade="${id}" style="--card:${u.color}"><span class="upgrade-icon">${u.icon}</span><span class="upgrade-copy"><span class="upgrade-top"><b>${u.name}</b><small>${u.core?'改造 RANK '+(level+1):awaken?'覚醒 LV.3':level?'LV.'+(level+1):u.support?'補助':'NEW / 武装枠'}</small></span><span class="upgrade-short">${u.core?u.short:awaken?'AWAKENING':level?'さらに強化':u.short}</span><p>${u.desc[level]}</p></span></button>`;}).join('');
  }
  function chooseUpgrade(id){
    if(animation||helpOpen||soundOpen||$('upgrade-screen').hidden||performance.now()<upgradeReadyAt||!game.choose(id))return;sound.init();sound.fx('select');updateHUD();selection=null;
    upgradePress=null;
    saveRun();
    if(game.phase==='upgrade')showUpgrade();else{$('upgrade-screen').hidden=true;updateHint();}
  }
  $('choices').addEventListener('pointerdown',e=>{
    upgradeSawPointer=true;
    if(e.isPrimary===false||(e.button!==undefined&&e.button!==0))return;
    upgradePress=null;
    const b=e.target.closest('[data-upgrade]');
    if(b&&game.phase==='upgrade'&&!helpOpen&&!soundOpen&&!animation&&performance.now()>=upgradeReadyAt)upgradePress={id:b.dataset.upgrade,pointerId:e.pointerId,released:false};
  });
  $('choices').addEventListener('pointerup',e=>{
    if(!upgradePress||e.pointerId!==upgradePress.pointerId)return;
    const b=e.target.closest('[data-upgrade]');
    if(b&&b.dataset.upgrade===upgradePress.id)upgradePress.released=true;else upgradePress=null;
  });
  $('choices').addEventListener('pointercancel',e=>{if(upgradePress?.pointerId===e.pointerId)upgradePress=null;});
  $('choices').addEventListener('click',e=>{
    const b=e.target.closest('[data-upgrade]');if(!b)return;
    const fresh=upgradePress?.released&&upgradePress.id===b.dataset.upgrade&&(e.pointerId===undefined||e.pointerId===upgradePress.pointerId);
    const accessible=e.detail===0&&!upgradeSawPointer;
    if(fresh||accessible)chooseUpgrade(b.dataset.upgrade);
    upgradePress=null;
  });
  $('choices').addEventListener('keydown',e=>{
    if(e.repeat||!['Enter',' '].includes(e.key))return;
    const b=e.target.closest('[data-upgrade]');if(b){e.preventDefault();chooseUpgrade(b.dataset.upgrade);}
  });
  function showRest(){
    $('rest-screen').hidden=false;sound.fx('upgrade');$('clear-number').textContent=`${sectorLabel(game.sector)} / ${STAGES.length}`;
    $('clear-title').textContent=game.stage.boss?'制御核、停止。':game.stage.name+'、突破。';$('clear-reason').textContent=game.stage.boss?'ボスとの接続が切れ、防衛群も停止しました。':'回収した部品と武装を、次の区域へ。';$('journey').innerHTML=STAGES.map((_,i)=>`<span class="${i<game.sector?'done':''}"></span>`).join('');
    const next=STAGES[game.sector];$('next-name').textContent=`${sectorLabel(game.sector+1)} / ${next.name}`;$('next-description').textContent=next.subtitle+(game.sector+1===6?'。主力武器の覚醒が解禁。':'');
    $('supply-note').textContent=game.stage.boss&&!game.buildComplete?'HPを全回復 ＋ ボス撃破の強化権1回':'HPを全回復。武装を引き継いで次の戦場へ';
  }
  $('next-sector').addEventListener('click',()=>{
    if(animation||!game.nextSector())return;sound.sync();$('rest-screen').hidden=true;selection=null;pointer=null;announcedSector=game.sector;
    saveRun();
    updateHUD();updateHint();banner(game.sector===20?'FINAL SECTOR / 終端宙域':`SECTOR ${sectorLabel(game.sector)} / ${game.stage.name}`);if(game.phase==='upgrade')showUpgrade();
  });
  function showHistory(){
    const history=game.upgradeHistory,counts={};for(const e of history)counts[e.id]=(counts[e.id]||0)+1;
    const inherited=UPGRADES.filter(u=>game.weapons[u.id]>(counts[u.id]||0));
    const rank=(u,n)=>u.core?'改造 R'+n:'LV.'+n;
    let html=inherited.length?'<section class="history-inherited"><h4>再開時の装備</h4><p>旧版での取得順・面数は記録されていません。</p><div>'+inherited.map(u=>'<span>'+u.icon+' '+u.name+' '+rank(u,game.weapons[u.id]-(counts[u.id]||0))+'</span>').join('')+'</div></section>':'';
    let sector=0;
    for(const entry of history){
      const u=UPGRADES.find(u=>u.id===entry.id);
      if(entry.sector!==sector){if(sector)html+='</ol></section>';sector=entry.sector;html+='<section class="history-sector"><h4>'+sectorLabel(sector)+'面 <span>'+STAGES[sector-1].name+'</span></h4><ol>';}
      const gained=u.core?(entry.level===1?'コア改造開始 · R1':'改造 R'+(entry.level-1)+' → R'+entry.level):entry.level===1?'新規取得 · LV.1':entry.level===3&&u.max===3&&!u.support?'LV.2 → 覚醒 LV.3':'LV.'+(entry.level-1)+' → LV.'+entry.level;
      html+='<li style="--card:'+u.color+'"><span class="history-icon">'+u.icon+'</span><div><b>'+u.name+'</b><span>'+gained+'</span></div><small>'+entry.turn+'手目'+(entry.source==='bonus'?'<br>補給':'')+'</small></li>';
    }
    if(sector)html+='</ol></section>';
    $('history-count').textContent=history.length+'回';$('history-entries').innerHTML=html||'<p class="history-empty">強化を選ぶ前に終了しました。</p>';
    $('result-history').open=true;$('history-entries').scrollTop=0;
  }
  function showResult(celebrated=false){
    sound.stop();const win=game.phase==='won';if(!celebrated)sound.fx(win?'win':'lose');$('result-screen').hidden=false;
    $('result-tag').textContent=win?'OPERATION COMPLETE':'SIGNAL LOST';
    $('result-title').innerHTML=win?'ノアは、<br>街を取り戻した。':'まだ、直せる。';
    $('result-copy').textContent=win?`ORIGIN停止。全${STAGES.length}区域の防衛群が沈黙した。廃棄寸前の整備機が、もう一度この街を直し始める。`:`ノアの修復記録：区域${game.sector} / ${game.stage.name}。回収する武装を変えて、もう一度。`;
    $('result-score').textContent=game.score.toLocaleString();$('result-turn').textContent=game.turn;$('result-kills').textContent=game.kills;$('result-combo').textContent=game.bestCombo;
    $('result-build').innerHTML=UPGRADES.filter(u=>game.weapons[u.id]).map(u=>`<span>${u.icon} ${u.name} ${game.weapons[u.id]}</span>`).join('');
    showHistory();
    const best=rememberBest();
    $('best').textContent=`BEST SCORE ${best.toLocaleString()}`;
  }
  function start(){
    if(victoryScene)return;
    game=new Game(Date.now());started=true;selection=null;pointer=null;animation=null;particles=[];floats=[];announcedSector=1;
    for(const id of ['start-screen','upgrade-screen','result-screen','help-screen','rest-screen','sound-screen'])$(id).hidden=true;
    helpOpen=false;soundOpen=false;finalAwakened=false;updateSound();$('combo').classList.remove('show');$('sector-banner').classList.remove('show');$('boss-intro').classList.remove('show');
    sound.start(true);updateHUD();updateHint();banner('READY / 一手ずつ、進め');resize();saveRun();
  }
  $('start').addEventListener('click',start);$('retry').addEventListener('click',start);
  $('continue').addEventListener('click',()=>{
    if(!savedRun)return;game=savedRun;savedRun=null;started=true;helpOpen=false;soundOpen=false;updateSound();selection=null;pointer=null;animation=null;
    finalAwakened=game.enemies.some(e=>e.variant==='origin'&&e.hp<=e.maxHp*.5);
    for(const id of ['start-screen','upgrade-screen','result-screen','help-screen','rest-screen','sound-screen'])$(id).hidden=true;
    saveRun();sound.start();updateHUD();updateHint();resize();
    if(game.phase==='won')showResult();else if(game.phase==='upgrade')showUpgrade();else if(game.phase==='rest')showRest();else banner(`RESUME / ${game.stage.name}`);
  });
  // 「‹」：タイトルではメニューへ（リンクのまま）。プレイ中は確認のうえ、記録を保存してタイトルへ戻る。
  function backToTitle(){
    if(animation){setTimeout(backToTitle,60);return;}
    if(['upgrade-screen','result-screen','help-screen','rest-screen','sound-screen'].some(id=>!$(id).hidden)||victoryScene)return;
    saveRun();sound.stop();started=false;selection=null;pointer=null;upgradePress=null;helpOpen=false;
    try{savedRun=Game.restore(JSON.parse(localStorage.getItem('turn-burst-run-v2')||'null'));}catch{savedRun=null;}
    if(savedRun){$('continue').hidden=false;$('start').classList.add('secondary-button');$('start').innerHTML='最初から出撃 <span>↗</span>';}
    $('start-screen').hidden=false;updateHint();
  }
  $('back-link').addEventListener('click',e=>{
    if(!$('start-screen').hidden)return;
    e.preventDefault();
    if(!started||game.phase!=='play')return;
    mzBack.ask({note:'途中の記録は保存されます。タイトルの「続きから出撃」で再開できます。',leave:backToTitle});
  });
  function openHelp(){
    if(animation||soundOpen)return;helpOpen=true;selection=null;pointer=null;$('help-screen').hidden=false;
    $('equipment-help').innerHTML='<div class="eyebrow accent" style="margin-top:20px">現在の装備</div><div class="equipment-row" style="--card:#7eeaff"><span>↟ 貫通射撃 ＋ ◎ 衝撃波</span><p>進んだ方向に射程4・2ダメージの貫通弾。自分と周囲8マスに1ダメージ。</p></div>'+UPGRADES.filter(u=>game.weapons[u.id]).map(u=>`<div class="equipment-row" style="--card:${u.color}"><span>${u.icon} ${u.name} LV.${game.weapons[u.id]}</span><p>${u.desc[game.weapons[u.id]-1]}</p></div>`).join('');
  }
  function closeHelp(){helpOpen=false;$('help-screen').hidden=true;updateHint();}
  $('help').addEventListener('click',openHelp);$('close-help').addEventListener('click',closeHelp);$('loadout').addEventListener('click',openHelp);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      if(victoryScene&&victoryScene.pausedAt===null)victoryScene.pausedAt=performance.now();
      sound.stop();if(sound.ctx)sound.ctx.suspend().catch(()=>{});pointer=null;selection=null;upgradePress=null;
    }else{
      if(victoryScene){
        if(victoryScene.pausedAt!==null){const delay=performance.now()-victoryScene.pausedAt;victoryScene.start+=delay;if(animation)animation.start+=delay;for(const p of particles)p.born+=delay;for(const f of floats)f.born+=delay;victoryScene.pausedAt=null;}
        if(soundEnabled)sound.init();
      }else if(musicWanted())sound.start();
    }
  });
  window.addEventListener('pagehide',()=>{saveRun();sound.stop();});
  updateHUD();resize();requestAnimationFrame(render);
  // Read-only diagnostics help check viewport fit and turn progression without an autoplay mode.
  window.turnBurstDebug=()=>({turn:game.turn,sector:game.sector,sectorTurn:game.sectorTurn,bossesDefeated:game.bossesDefeated,phase:game.phase,started,busy:!!animation,finale:victoryScene?{duration:FINALE_MS,elapsed:Math.max(0,(victoryScene.pausedAt??performance.now())-victoryScene.start),stage:victoryScene.stage,cues:victoryScene.cues.size,paused:victoryScene.pausedAt!==null}:null,player:{...game.player},enemies:game.enemies.map(e=>({...e})),weapons:{...game.weapons},upgradeHistory:game.upgradeHistory.map(e=>({...e})),kills:game.kills,score:game.score,canvas:{width,height},offers:[...game.offers],threats:threatContext().map(e=>({id:e.id,state:e.state,label:e.label})),music:sound.music?{style:sound.music.style,title:sound.music.score.title,mode:sound.music.mode,pending:sound.music.pending,step:sound.music.step,playing:sound.music.timer!==null,voices:sound.music.sources.size}:null});
})();
