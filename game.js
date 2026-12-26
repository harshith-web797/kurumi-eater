(() => {
  "use strict";
  const WIDTH = 800, HEIGHT = 450, SCORE_PER_APPLE = 10;
  const mobileAudioBoost = window.matchMedia("(pointer: coarse)").matches ? 2.5 : 1;
  const DIFFICULTIES = {
    easy:   { label: "EASY", seconds: 360, speed: 190, appleScale: 1.12 },
    normal: { label: "NORMAL", seconds: 300, speed: 230, appleScale: 1.00 },
    hard:   { label: "HARD", seconds: 180, speed: 285, appleScale: 0.86 }
  };
  const ui = {
    score: document.getElementById("score"), timer: document.getElementById("timer"),
    best: document.getElementById("best-score"), status: document.getElementById("game-status"),
    game: document.getElementById("game"), title: document.getElementById("title-screen"),
    start: document.getElementById("start-button"), sound: document.getElementById("sound-toggle"),
    home: document.getElementById("home-button")
  };
  let bestScore = 0, selectedDifficulty = "easy", soundEnabled = true, audioContext = null;
  try { bestScore = Number(localStorage.getItem("kurumiEaterBest") || 0) || 0; } catch (_) {}
  ui.best.textContent = String(bestScore).padStart(4, "0");

  // Original synthesized clockwork ambience and arcade effects; no external recordings.
  const AudioFX = {
    musicTimer: null, musicMode: "", step: 0,
    init() {
      if (!soundEnabled) return false;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      if (!audioContext) audioContext = new Ctx();
      if (audioContext.state === "suspended") audioContext.resume();
      return true;
    },
    tone(freq, duration, type="sine", volume=0.035, when=0, endFreq=null) {
      if (!this.init()) return;
      const t = audioContext.currentTime + when, osc = audioContext.createOscillator(), gain = audioContext.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, t);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(1,endFreq), t+duration);
      gain.gain.setValueAtTime(0.0001,t); gain.gain.exponentialRampToValueAtTime(Math.min(volume*mobileAudioBoost,.5),t+0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001,t+duration);
      osc.connect(gain); gain.connect(audioContext.destination); osc.start(t); osc.stop(t+duration+0.03);
    },
    startChime() { [[523,.0],[659,.12],[784,.24],[1046,.38]].forEach(([f,t])=>this.tone(f,.34,"sine",.045,t)); },
    endChime() { [[660,0],[523,.18],[392,.36],[262,.58]].forEach(([f,t])=>this.tone(f,.42,"triangle",.05,t)); },
    eat() {
      this.tone(520,.07,"triangle",.035,0,390);
      this.tone(680,.08,"sine",.025,.09,510);
      this.tone(430,.1,"triangle",.03,.19,330);
      // Soft, short noise crunch generated locally in Web Audio.
      if (!this.init()) return;
      const length=Math.floor(audioContext.sampleRate*.12), buffer=audioContext.createBuffer(1,length,audioContext.sampleRate), data=buffer.getChannelData(0);
      for(let i=0;i<length;i++) data[i]=(Math.random()*2-1)*Math.pow(1-i/length,2)*.35;
      const source=audioContext.createBufferSource(), filter=audioContext.createBiquadFilter(), gain=audioContext.createGain();
      source.buffer=buffer; filter.type="lowpass"; filter.frequency.value=1500; gain.gain.value=.13*mobileAudioBoost;
      source.connect(filter);filter.connect(gain);gain.connect(audioContext.destination);source.start();
    },
    stopMusic() { if(this.musicTimer) clearInterval(this.musicTimer); this.musicTimer=null; this.musicMode=""; },
    music(mode) {
      if(!soundEnabled || !this.init()) return;
      this.stopMusic(); this.musicMode=mode; this.step=0;
      const menu=[196,246.94,293.66,246.94,174.61,220,261.63,220];
      const play=[146.83,174.61,220,174.61,164.81,196,246.94,196];
      const notes=mode==="menu"?menu:play;
      const tick=()=>{
        if(!soundEnabled || this.musicMode!==mode) return;
        const f=notes[this.step%notes.length];
        this.tone(f,.72,"sine",mode==="menu"?.018:.014,0,f*.995);
        if(this.step%2===0) this.tone(f*2,.22,"triangle",.009,.04);
        // Quiet clock-like tick on alternating beats.
        if(this.step%2===1) this.tone(1250,.025,"square",.004,.02,850);
        this.step++;
      };
      tick(); this.musicTimer=setInterval(tick,mode==="menu"?820:570);
    },
    setEnabled(enabled) {
      soundEnabled=enabled;
      if(!enabled) this.stopMusic();
      ui.sound.textContent=enabled?"♫ SOUND ON":"♫ SOUND OFF";
      ui.sound.setAttribute("aria-pressed",String(enabled));
      if(enabled) this.music(ui.game.classList.contains("is-title")?"menu":"play");
    }
  };

  class MainScene extends Phaser.Scene {
    constructor(){super("main");this.gameOver=true;this.touchDirections=new Set();}
    preload(){
      this.load.image("player","assets/player.webp");
      this.load.image("coin","assets/coin.webp");
      this.load.on("loaderror",file=>console.error("Could not load asset:",file.key,file.src));
    }
    create(){
      this.physics.world.setBounds(0,0,WIDTH,HEIGHT);
      this.add.rectangle(WIDTH/2,HEIGHT/2,WIDTH,HEIGHT,0x171323);
      const grid=this.add.graphics().setAlpha(.14);grid.lineStyle(1,0xb18aaa,.2);
      for(let x=0;x<=WIDTH;x+=40)grid.lineBetween(x,0,x,HEIGHT);
      for(let y=0;y<=HEIGHT;y+=40)grid.lineBetween(0,y,WIDTH,y);
      this.player=this.physics.add.sprite(WIDTH*.25,HEIGHT*.5,"player").setDisplaySize(68,68).setCircle(27,7,7).setCollideWorldBounds(true).setDepth(2);
      this.playerBaseScaleX=this.player.scaleX;this.playerBaseScaleY=this.player.scaleY;
      this.coin=this.physics.add.sprite(WIDTH*.7,HEIGHT*.5,"coin").setDisplaySize(48,48).setDepth(1);
      this.coinBaseScaleX=this.coin.scaleX;this.coinBaseScaleY=this.coin.scaleY;
      this.coin.body.setAllowGravity(false);
      this.physics.add.overlap(this.player,this.coin,this.collectCoin,null,this);
      this.cursors=this.input.keyboard.createCursorKeys();this.wasd=this.input.keyboard.addKeys("W,A,S,D");
      this.add.text(14,12,"KURUMI EATER",{fontFamily:"Arial",fontSize:"11px",color:"#d8c5e3",fontStyle:"bold",letterSpacing:2}).setDepth(5);
      this.player.setVisible(false);this.coin.setVisible(false);this.player.setVelocity(0,0);
      const loading=ui.game.querySelector(".loading");if(loading)loading.remove();
      ui.start.disabled = false;
      this.events.on("shutdown",()=>{if(this.timerEvent)this.timerEvent.remove(false);});
      if (this.autoRestart) {
        this.autoRestart = false;
        this.beginRound(selectedDifficulty);
        AudioFX.startChime();
        AudioFX.music("play");
      }
    }
    beginRound(difficulty){
      this.configMode=DIFFICULTIES[difficulty]||DIFFICULTIES.easy;
      this.score=0;this.timeLeft=this.configMode.seconds;this.gameOver=false;this.touchDirections.clear();
      this.player.setPosition(WIDTH*.25,HEIGHT*.5).setDisplaySize(68,68).setVisible(true).setVelocity(0,0);
      this.playerBaseScaleX=this.player.scaleX;this.playerBaseScaleY=this.player.scaleY;
      this.coin.setDisplaySize(48*this.configMode.appleScale,48*this.configMode.appleScale).setVisible(true);
      this.coinBaseScaleX=this.coin.scaleX;this.coinBaseScaleY=this.coin.scaleY;
      this.moveCoin();this.updateHud();ui.status.textContent=this.configMode.label+" MODE";
      if(this.timerEvent)this.timerEvent.remove(false);
      this.timerEvent=this.time.addEvent({delay:1000,loop:true,callback:()=>{
        if(this.gameOver)return;this.timeLeft=Math.max(0,this.timeLeft-1);this.updateHud();if(this.timeLeft===0)this.endGame();
      }});
      this.tweens.add({targets:this.coin,scaleX:this.coinBaseScaleX*1.12,scaleY:this.coinBaseScaleY*1.12,duration:650,yoyo:true,repeat:-1,ease:"Sine.easeInOut"});
    }
    update(){
      if(this.gameOver||!this.player?.active)return;
      let dx=0,dy=0;
      if(this.cursors.left.isDown||this.wasd.A.isDown||this.touchDirections.has("left"))dx--;
      if(this.cursors.right.isDown||this.wasd.D.isDown||this.touchDirections.has("right"))dx++;
      if(this.cursors.up.isDown||this.wasd.W.isDown||this.touchDirections.has("up"))dy--;
      if(this.cursors.down.isDown||this.wasd.S.isDown||this.touchDirections.has("down"))dy++;
      const length=Math.hypot(dx,dy)||1;this.player.setVelocity(dx/length*this.configMode.speed,dy/length*this.configMode.speed);
    }
    collectCoin(){
      if(this.gameOver)return;this.score+=SCORE_PER_APPLE;this.updateHud();AudioFX.eat();this.moveCoin();
      this.tweens.killTweensOf(this.player);this.player.setScale(this.playerBaseScaleX,this.playerBaseScaleY).setAngle(0);
      this.tweens.add({targets:this.player,scaleX:this.playerBaseScaleX*1.1,scaleY:this.playerBaseScaleY*.84,angle:7,duration:95,yoyo:true,repeat:2,ease:"Sine.easeInOut"});
      const munch=this.add.text(this.player.x,this.player.y-40,"NOM!",{fontFamily:"Arial",fontSize:"13px",color:"#fff3c4",stroke:"#41152c",strokeThickness:3,fontStyle:"bold"}).setOrigin(.5).setDepth(3);
      this.tweens.add({targets:munch,y:munch.y-22,alpha:0,duration:420,ease:"Quad.easeOut",onComplete:()=>munch.destroy()});
    }
    moveCoin(){let x,y,tries=0;do{x=Phaser.Math.Between(45,WIDTH-45);y=Phaser.Math.Between(55,HEIGHT-45);tries++;}while(Phaser.Math.Distance.Between(x,y,this.player.x,this.player.y)<105&&tries<30);this.coin.setPosition(x,y);this.coin.body.reset(x,y);}
    updateHud(){ui.score.textContent=String(this.score).padStart(4,"0");const m=Math.floor(this.timeLeft/60),s=this.timeLeft%60;ui.timer.textContent=`${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;}
    returnToTitle(){
      this.gameOver=true;this.player.setVelocity(0,0);this.scene.restart();
      ui.title.hidden=false;ui.game.classList.add("is-title");
      ui.status.textContent="TITLE SCREEN";ui.score.textContent="0000";ui.timer.textContent="05:00";
      AudioFX.music("menu");
    }
    endGame(){
      if(this.gameOver)return;this.gameOver=true;this.player.setVelocity(0,0);this.coin.setVisible(false);this.timerEvent.remove(false);
      ui.status.textContent="FINISHED";AudioFX.endChime();AudioFX.music("menu");
      if(this.score>bestScore){bestScore=this.score;try{localStorage.setItem("kurumiEaterBest",String(bestScore));}catch(_){}ui.best.textContent=String(bestScore).padStart(4,"0");}
      this.add.rectangle(WIDTH/2,HEIGHT/2,WIDTH,HEIGHT,0x08050d,.82).setDepth(10);
      this.add.text(WIDTH/2,145,"TIME'S UP!",{fontFamily:"Arial",fontSize:"48px",color:"#ff6c99",fontStyle:"bold"}).setOrigin(.5).setDepth(11);
      this.add.text(WIDTH/2,210,`Final score: ${this.score}`,{fontFamily:"Arial",fontSize:"25px",color:"#fff"}).setOrigin(.5).setDepth(11);
      this.add.text(WIDTH/2,250,`Difficulty: ${this.configMode.label}`,{fontFamily:"Arial",fontSize:"15px",color:"#d9c3d2"}).setOrigin(.5).setDepth(11);
      const again=this.add.text(WIDTH*.32,310,"↻  PLAY AGAIN",{fontFamily:"Arial",fontSize:"16px",color:"#ffe0eb",backgroundColor:"#9d285b",padding:{x:16,y:12},fontStyle:"bold"}).setOrigin(.5).setDepth(11).setInteractive({useHandCursor:true});
      const home=this.add.text(WIDTH*.68,310,"⌂  BACK TO HOME",{fontFamily:"Arial",fontSize:"15px",color:"#ffe0eb",backgroundColor:"#613052",padding:{x:16,y:12},fontStyle:"bold"}).setOrigin(.5).setDepth(11).setInteractive({useHandCursor:true});
      const replay=()=>{this.autoRestart=true;this.scene.restart();};
      const backHome=()=>this.returnToTitle();
      again.on("pointerdown",replay);
      home.on("pointerdown",backHome);
      this.input.keyboard.once("keydown-SPACE",replay);
    }
  }

  if(typeof Phaser==="undefined"){
    ui.game.innerHTML='<p style="padding:24px;color:#ff9ab8;text-align:center">The game engine could not load. Check your internet connection and refresh.</p>';return;
  }
  const game=new Phaser.Game({type:Phaser.AUTO,parent:"game",width:WIDTH,height:HEIGHT,backgroundColor:"#171323",physics:{default:"arcade",arcade:{gravity:{x:0,y:0},debug:false}},scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH,width:WIDTH,height:HEIGHT},render:{antialias:true,pixelArt:false},scene:[MainScene]});
  document.querySelectorAll(".difficulty").forEach(button=>button.addEventListener("click",()=>{
    selectedDifficulty=button.dataset.difficulty;
    document.querySelectorAll(".difficulty").forEach(b=>b.classList.toggle("active",b===button));
  }));
  ui.home.addEventListener("click",event=>{
    event.preventDefault();
    if(!ui.game.classList.contains("is-title"))game.scene.getScene("main").returnToTitle();
  });
  ui.start.addEventListener("click",()=>{
    AudioFX.init();AudioFX.startChime();AudioFX.music("play");
    ui.title.hidden=true;ui.game.classList.remove("is-title");
    ui.status.textContent=DIFFICULTIES[selectedDifficulty].label+" MODE";
    const scene=game.scene.getScene("main");scene.beginRound(selectedDifficulty);
  });
  ui.sound.addEventListener("click",()=>AudioFX.setEnabled(!soundEnabled));
  // Browsers require a user gesture before audio can begin; the first title-screen
  // interaction unlocks the original menu ambience.
  document.addEventListener("pointerdown",()=>{
    if(ui.game.classList.contains("is-title") && soundEnabled && !AudioFX.musicTimer){
      AudioFX.init();AudioFX.music("menu");
    }
  },{once:true});
  document.querySelectorAll(".touch-pad button").forEach(button=>{
    const dir=button.dataset.dir;
    const press=e=>{e.preventDefault();const scene=game.scene.getScene("main");if(scene?.touchDirections)scene.touchDirections.add(dir);button.classList.add("pressed");};
    const release=e=>{e.preventDefault();const scene=game.scene.getScene("main");if(scene?.touchDirections)scene.touchDirections.delete(dir);button.classList.remove("pressed");};
    button.addEventListener("pointerdown",press);["pointerup","pointercancel","pointerleave"].forEach(type=>button.addEventListener(type,release));
  });
})();
