// script.js - versão corrigida (coloca este arquivo no lugar do script atual)
(() => {

  // Impede sair do fullscreen com ESC (captura antes do default)
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.fullscreenElement) {
    e.preventDefault(); // bloqueia o comportamento padrão
  }
}, true);

  const $ = id => document.getElementById(id);

  // DOM/cache
  const canvas = $('gameCanvas');
  const ctx = canvas.getContext('2d');

  const screens = {
    pressStart: $('press-start-screen'),
    mainMenu: $('main-menu'),
    settings: document.getElementById('settings-screen'), // 👈 novo
    mapSelect: $('map-select'),
    charSelect: $('character-select'),
    credits: $('credits-screen'),
    countdown: $('countdown-screen'),
    ui: $('ui'),
    pause: $('pause-menu'),
    gameOver: $('game-over-screen')
  };

  const portraits = Array.from(document.querySelectorAll('.portrait'));
  const mapThumbnails = Array.from(document.querySelectorAll('.map-thumbnail'));

  const btnPlay = $('btn-play');
  const btnSettings = $('btn-settings');
  const btnCredits = $('btn-credits');
  const btnExit = $('btn-exit');
  const btnRestart = $('btn-restart');

  const labelP1 = $('label-p1');
  const labelP2 = $('label-p2');

  // audios (se não existir, ficam undefined e nós checamos)
  const hitSound = $('hitSound');
  const winSound = $('winSound');
  const bgm = $('bgm');
  const countdownSound = $('countdownSound');
  const battleMusic = $('battleMusic');
  const team1 = $('team1');
  const team2 = $('team2');

  if (bgm) bgm.volume = 0.4;
  if (battleMusic) battleMusic.volume = 0.3;

  // estado
  let mapSelection = { index: 0, maps: ['street1','street2','street3','street4'], selectedMap: null, confirmed: false, _running: false };
  let selection = { p1: { index: 0, confirmed: false }, p2: { index: 1, confirmed: false } };

  let player1 = null;
  let player2 = null;
  let gameEnded = false;
  let isPaused = false;

  const keys = {}; // estado do teclado

  const imageCache = { backgrounds: {}, sprites: {} };

  // util para carregar imagens com decode (quando disponível)
  function imageLoadPromise(img) {
    return new Promise((res) => {
      if ('decode' in img) {
        img.decode().then(res).catch(res);
      } else {
        img.onload = res;
        img.onerror = res;
      }
    });
  }

  /* ========= UI / som / transições ========= */

  function fadeTo(showEl, hideEls = []) {
  if (!showEl) return;

  // 🔧 Fade-out suave dos elementos que vão desaparecer
  hideEls.forEach(el => {
    if (!el) return;
    el.style.transition = 'opacity 0.35s ease';
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    // Mantém o layout estável até o fim da transição
    setTimeout(() => {
      el.style.display = 'none';
    }, 360);
  });

  // 🔧 Garante que o novo elemento já esteja no fluxo de layout antes do fade
  const preferBlock = [
    'map-select',
    'character-select',
    'credits',
    'countdown-screen',
    'game-over-screen'
  ];

  const wasHidden = getComputedStyle(showEl).display === 'none';
  if (wasHidden) {
    showEl.style.display = preferBlock.includes(showEl.id) ? 'block' : 'flex';
  }

  // Inicia invisível e sem pointer events
  showEl.style.visibility = 'hidden';
  showEl.style.opacity = '0';
  showEl.style.pointerEvents = 'none';

  // Força renderização antes do fade
  void showEl.offsetHeight;

  // ✅ Fade-in suave
  showEl.style.transition = 'opacity 0.45s ease';
  showEl.style.visibility = 'visible';
  requestAnimationFrame(() => {
    showEl.style.opacity = '1';
    showEl.style.pointerEvents = 'auto';
  });

  // Atualiza elementos dinâmicos após a transição
  const handleTransitionEnd = () => {
    showEl.removeEventListener('transitionend', handleTransitionEnd);
    if (showEl.id === 'character-select') updatePlayerLabels();
    if (showEl.id === 'map-select') highlightMap();
  };
  showEl.addEventListener('transitionend', handleTransitionEnd);

  // Fallback de segurança
  setTimeout(() => {
    if (showEl.id === 'character-select') updatePlayerLabels();
    if (showEl.id === 'map-select') highlightMap();
  }, 450);
}




  function playSound(sound, delay = 0) {
    if (!sound) return;
    setTimeout(() => {
      try {
        sound.pause();
        sound.currentTime = 0;
        const p = sound.play();
        if (p && p.catch) p.catch(()=>{});
      } catch (e) {}
    }, delay);
  }

  /* ========= Sprites & Fighters (time-based) ========= */

  class Sprite {
    // framesObj: {state: {image, fw, fh, count}, ... }, framesObj.scale
    constructor(framesObj, defaultFrameDuration = 80) {
      this.frames = framesObj;
      this.state = 'idle';
      this.scale = framesObj.scale || 2;
      this.frameIndex = 0;
      this.accumMs = 0;
      this.frameDuration = defaultFrameDuration;
    }
    setFrameDuration(ms) { this.frameDuration = ms; }
    setState(state) {
      if (this.state !== state) {
        this.state = state;
        this.frameIndex = 0;
        this.accumMs = 0;
      }
    }
    update(dtMs) {
      const meta = this.frames[this.state];
      if (!meta) return;
      this.accumMs += dtMs;
      while (this.accumMs >= this.frameDuration) {
        this.accumMs -= this.frameDuration;
        this.frameIndex = (this.frameIndex + 1) % meta.count;
      }
    }
    draw(ctx, x, y, flip=false) {
      const meta = this.frames[this.state];
      if (!meta || !meta.image || !meta.image.complete) return;
      const fw = meta.fw, fh = meta.fh;
      ctx.save();
      if (flip) {
        ctx.translate(x + fw * this.scale, 0);
        ctx.scale(-1,1);
        ctx.drawImage(meta.image, this.frameIndex * fw, 0, fw, fh, 0, y, fw * this.scale, fh * this.scale);
      } else {
        ctx.drawImage(meta.image, this.frameIndex * fw, 0, fw, fh, x, y, fw * this.scale, fh * this.scale);
      }
      ctx.restore();
    }
    hasFinished() {
      const meta = this.frames[this.state];
      return this.frameIndex >= (meta.count - 1);
    }
  }

  class Fighter {
    constructor(x, framesObj, controls, flip=false, frameMs = 80) {
      this.sprite = new Sprite(framesObj, frameMs);
      this.controls = controls;
      this.x = x;
      this.y = 0;
      this.flip = flip;
      this.health = 100;
      // física
      this.velocityY = 0.2;
      this.gravity = 0.70;    // reduzida (era alta)
      this.jumpStrength = 14; // ajuste de pulo
      this.isJumping = false;

      // ataque (timer-based; janela de acerto)
      this.isAttacking = false;
      this.attackTimer = 0;
      this.attackDuration = 0;
      this.canHit = false;
      this.attackCooldown = 0;
    }

    width() {
      const f = this.sprite.frames['idle'];
      return f ? f.fw * this.sprite.scale : 50;
    }
    height() {
      const f = this.sprite.frames['idle'];
      return f ? f.fh * this.sprite.scale : 50;
    }
    setOnGround() {
      const ground = canvas.height - this.sprite.frames['idle'].fh * this.sprite.scale - 10;
      this.y = ground;
    }

    // Inicia ataque de forma robusta
    startAttack() {
      if (this.isAttacking || this.attackCooldown > 0) return false;
      this.isAttacking = true;
      this.canHit = true;
      // garante que animação comece do início
      this.sprite.setState('attack');
      this.sprite.frameIndex = 0;
      this.sprite.accumMs = 0;

      const meta = this.sprite.frames['attack'];
      const framesCount = meta ? meta.count : 1;
      this.attackDuration = Math.max(1, framesCount * this.sprite.frameDuration);
      this.attackTimer = this.attackDuration;
      this.attackCooldown = this.attackDuration + 200;
      // som de impacto tocado apenas quando acerta; aqui tocamos um SFX de início (opcional)
      return true;
    }

    update(dtMs) {
      if (!this.isAlive()) return;
      // reduzir cooldown
      if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dtMs);

      // física do pulo
      if (this.isJumping) {
        this.y += this.velocityY * (dtMs / 16.67);
        this.velocityY += this.gravity * (dtMs / 16.67);
        const ground = canvas.height - this.sprite.frames['idle'].fh * this.sprite.scale - 10;
        if (this.y >= ground) {
          this.y = ground;
          this.isJumping = false;
          this.velocityY = 0;
        }
      }

      // se está atacando, atualiza animação e timers
      if (this.isAttacking) {
        this.attackTimer -= dtMs;
        // permitir janelas de hit (por simplicidade, permitimos colisão enquanto canHit true)
        if (this.attackTimer <= 0) {
          this.isAttacking = false;
          this.canHit = false;
          this.sprite.setState('idle');
        } else {
          // enquanto ataca, atualiza frames (não cancela)
          this.sprite.update(dtMs);
          return; // ignorar movimento nesse tick (opcional; se quiser movimento durante ataque remova return)
        }
      }

      // movimento
      const moveSpeed = 400; // px/s
      let moving = false;
      if (keys[this.controls.left]) {
        this.x -= moveSpeed * (dtMs / 1000);
        moving = true;
      }
      if (keys[this.controls.right]) {
        this.x += moveSpeed * (dtMs / 1000);
        moving = true;
      }

      // pulo
      if (keys[this.controls.jump] && !this.isJumping) {
        this.isJumping = true;
        this.velocityY = -this.jumpStrength;
      }

      // ataque (aceita várias keys: suporte a string ou array)
      const attackKey = this.controls.attack;
      if (Array.isArray(attackKey)) {
        if (attackKey.some(k => keys[k])) this.startAttack();
      } else {
        if (keys[attackKey]) this.startAttack();
      }

      // animação corrente
      if (!this.isJumping && !this.isAttacking) {
        this.sprite.setState(moving ? 'run' : 'idle');
      }

      this.sprite.update(dtMs);

      // limitar dentro da tela
      const w = this.width();
      this.x = Math.max(10, Math.min(canvas.width - w - 10, this.x));
    }

    getBounds() {
      const frame = this.sprite.frames[this.sprite.state] || this.sprite.frames['idle'];
      const fw = frame ? frame.fw * this.sprite.scale : 50;
      const fh = frame ? frame.fh * this.sprite.scale : 50;
      return { x: this.x, y: this.y, w: fw, h: fh };
    }

    hit(dmg = 10) {
      if (!this.isAlive()) return;
      this.health = Math.max(0, this.health - dmg);
      this.sprite.setState('hit');
      this.attackCooldown = 300;
      if (hitSound) { try { hitSound.pause(); hitSound.currentTime = 0; hitSound.play().catch(()=>{}); } catch(e){} }
    }

    isAlive() { return this.health > 0; }
    draw() { this.sprite.draw(ctx, this.x, this.y, this.flip); }
  }

  /* ========== configurações dos sprites ========== */
  const spriteConfigs = {
    samurai: {
      scale: 5,
      sizeMap: { idle:[96,100,10], run:[96,100,16], attack:[100,140,7], hit:[96,100,4], victory:[96,100,7] },
      frameMs: 70
    },
    martial_hero: {
      scale: 4,
      sizeMap: { idle:[200,145,8], run:[200,145,8], attack:[200,145,6], hit:[200,145,4], victory:[200,145,6] },
      frameMs: 90
    },
    hooded_protagonist: {
      scale: 5,
      sizeMap: { idle:[33,50,4], run:[33,100,8], attack:[33,100,8], hit:[33,100,4], victory:[33,100,8] },
      frameMs: 80
    },
    jotem: {
      scale: 4,
      sizeMap: { idle:[128,100,6], run:[128,100,8], attack:[128,100,10], hit:[128,100,4], victory:[128,100,10] },
      frameMs: 60
    },
    knight: {
      scale: 5,
      sizeMap: { idle:[96,80,7], run:[96,80,8], attack:[96,80,6], hit:[96,80,4], victory:[96,80,5] },
      frameMs: 70
    },
    kobold: {
      scale: 3,
      sizeMap: { idle:[148,120,6], run:[148,120,8], attack:[148,120,5], hit:[148,120,6], victory:[148,120,5] },
      frameMs: 75
    }
  };

  /* ========== carregamento ========== */
  async function preloadBackground(mapName) {
    if (!mapName) return;
    if (imageCache.backgrounds[mapName]) return imageCache.backgrounds[mapName];
    const img = new Image();
    img.src = `assets/backgrounds/${mapName}.png`;
    await imageLoadPromise(img);
    imageCache.backgrounds[mapName] = img;
    return img;
  }

  async function preloadSpriteCharacter(charName) {
    if (!charName) return;
    if (!imageCache.sprites[charName]) imageCache.sprites[charName] = {};
    const cfg = spriteConfigs[charName];
    if (!cfg) return;
    const states = Object.keys(cfg.sizeMap);
    const promises = [];
    for (const st of states) {
      if (imageCache.sprites[charName][st]) continue;
      const img = new Image();
      img.src = `assets/sprites/${charName}/${st}.png`;
      imageCache.sprites[charName][st] = img;
      promises.push(imageLoadPromise(img));
    }
    await Promise.all(promises);
    return true;
  }

  function buildFramesFor(charName) {
    const cfg = spriteConfigs[charName];
    const frames = {};
    for (const [state, arr] of Object.entries(cfg.sizeMap)) {
      frames[state] = { image: imageCache.sprites[charName][state], fw: arr[0], fh: arr[1], count: arr[2] };
    }
    frames.scale = cfg.scale;
    return { frames, frameMs: cfg.frameMs };
  }

  /* ===== Portraits e labels ===== */
  function highlightPortraits() {
    portraits.forEach((p,i)=>{
      p.classList.remove('p1-selected','p2-selected');
      if (i === selection.p1.index) p.classList.add('p1-selected');
      if (i === selection.p2.index) p.classList.add('p2-selected');
    });
    updatePlayerLabels();
  }

function updatePlayerLabels() {
  const parent = document.querySelector('#character-select');
  if (parent && getComputedStyle(parent).position === 'static') 
    parent.style.position = 'relative';

  const p1 = portraits[selection.p1.index];
  const p2 = portraits[selection.p2.index];

  if (p1 && labelP1) {
    const left = p1.offsetLeft + p1.offsetWidth / 2;
    const top = p1.offsetTop - 250; // 20px acima do retrato
    labelP1.style.position = 'absolute';
    labelP1.style.left = `${left}px`;
    labelP1.style.top = `${top}px`;
    labelP1.style.transform = 'translateX(-50%)';
  }

  if (p2 && labelP2) {
    const left2 = p2.offsetLeft + p2.offsetWidth / 2;
    const top2 = p2.offsetTop - 250; // 20px acima do retrato
    labelP2.style.position = 'absolute';
    labelP2.style.left = `${left2}px`;
    labelP2.style.top = `${top2}px`;
    labelP2.style.transform = 'translateX(-50%)';
  }
}


  window.addEventListener('resize', updatePlayerLabels);
  highlightPortraits();

    /* ===== input / navegação ===== */
  document.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    keys[e.key] = true;

    // Press Start
    if (screens.pressStart && screens.pressStart.style.display !== 'none') {
      fadeTo(screens.mainMenu, [screens.pressStart]);
      playSound(bgm);
      return;
    }

    // map select
    if (screens.mapSelect && screens.mapSelect.style.display !== 'none') {
      switch (e.key) {
        case 'ArrowLeft':
          mapSelection.index = (mapSelection.index - 1 + mapSelection.maps.length) % mapSelection.maps.length;
          highlightMap();
          break;
        case 'ArrowRight':
          mapSelection.index = (mapSelection.index + 1) % mapSelection.maps.length;
          highlightMap();
          break;
        case 'Enter':
          mapSelection.selectedMap = mapSelection.maps[mapSelection.index];
          mapSelection.confirmed = true;

          // 🚀 transição instantânea para character-select (sem fadeTo)
          screens.mapSelect.style.opacity = '0';
          screens.mapSelect.style.display = 'none';
          screens.charSelect.style.display = 'block';
          screens.charSelect.style.opacity = '1';
          highlightPortraits();
          updatePlayerLabels();
          break;

        case 'r':
        case 'R':
          startMapRoulette();
          break;
      }
      return;
    }

    // character select
    if (screens.charSelect && screens.charSelect.style.display !== 'none') {
      switch (e.key) {
        case 'a': case 'A':
          if (!selection.p1.confirmed) selection.p1.index = (selection.p1.index - 1 + portraits.length) % portraits.length;
          highlightPortraits();
          break;
        case 'd': case 'D':
          if (!selection.p1.confirmed) selection.p1.index = (selection.p1.index + 1) % portraits.length;
          highlightPortraits();
          break;
        case 'f': case 'F':
          if (!selection.p1.confirmed) { selection.p1.confirmed = true; if (team1) playSound(team1); }
          break;
        case 'ArrowLeft':
          if (!selection.p2.confirmed) selection.p2.index = (selection.p2.index - 1 + portraits.length) % portraits.length;
          highlightPortraits();
          break;
        case 'ArrowRight':
          if (!selection.p2.confirmed) selection.p2.index = (selection.p2.index + 1) % portraits.length;
          highlightPortraits();
          break;
        case 'Enter':
          if (!selection.p2.confirmed) { selection.p2.confirmed = true; if (team2) playSound(team2); }
          break;
      }

      // quando os dois confirmam, inicia contagem regressiva
      if (selection.p1.confirmed && selection.p2.confirmed) {
        setTimeout(()=> startCountdown(), 700);
      }
      return;
    }

    // pausa
    if (e.key === 'Escape') {
      if (!isPaused) pauseGame();
      else resumeGame();
      return;
    }
  });

  document.addEventListener('keyup', (e) => {
    keys[e.key] = false;
  });

  document.addEventListener('keyup', (e) => {
    keys[e.key] = false;
  });

  /* ===== map roulette / highlight ===== */
  function startMapRoulette() {
    if (mapSelection._running) return;
    mapSelection._running = true;
    let steps = 24 + Math.floor(Math.random() * mapSelection.maps.length);
    const t = setInterval(() => {
      mapSelection.index = (mapSelection.index + 1) % mapSelection.maps.length;
      highlightMap();
      steps--;
      if (steps <= 0) {
        clearInterval(t);
        mapSelection._running = false;
        mapSelection.selectedMap = mapSelection.maps[mapSelection.index];
        setTimeout(()=> { fadeTo(screens.charSelect, [screens.mapSelect]); highlightPortraits(); }, 220);
      }
    }, 60);
  }

  function highlightMap() {
    mapThumbnails.forEach((el, i) => el.classList.toggle('selected', i === mapSelection.index));
  }

  /* ===== countdown/start flow ===== */
  async function startCountdown() {
    try { if (bgm) { bgm.pause(); bgm.currentTime = 0; } } catch(e){}

    const countdown = $('countdown-screen');
    const countdownText = $('countdown-text');

    mapSelection.selectedMap = mapSelection.selectedMap || mapSelection.maps[mapSelection.index];
    await preloadBackground(mapSelection.selectedMap).catch(()=>{});

    if (countdown) {
      countdown.style.backgroundImage = `url('assets/backgrounds/${mapSelection.selectedMap}.png')`;
      countdown.style.backgroundSize = 'cover';
      countdown.style.backgroundPosition = 'center';
      fadeTo(countdown, [screens.charSelect]);
    }

    if (countdownSound) playSound(countdownSound);
    let count = 3;
    if (countdownText) countdownText.textContent = count;
    const t = setInterval(async () => {
      count--;
      if (countdownText) {
        if (count > 0) countdownText.textContent = count;
        else if (count === 0) countdownText.textContent = 'Fight!';
      }
      if (count < 0) {
  clearInterval(t);
  fadeTo(canvas, [countdown]);
  await preloadSelectedSprites();

  // mostrar HUD e iniciar música
  if (screens.ui) {
    screens.ui.style.display = 'flex';
    screens.ui.style.opacity = '1';
  }

  canvas.style.display = 'block';
  setTimeout(() => { if (battleMusic) playSound(battleMusic); }, 250);
  startGame();
}

    }, 900);
  }

  async function preloadSelectedSprites() {
    const chars = [
      portraits[selection.p1.index].dataset.character,
      portraits[selection.p2.index].dataset.character
    ];
    await Promise.all(chars.map(c => preloadSpriteCharacter(c))).catch(()=>{});
  }

  /* ===== game start / init ===== */
  function startGame() {
    resizeCanvas();
    initGame();
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    updatePlayerLabels();
  }
  window.addEventListener('resize', resizeCanvas);

  function initGame() {
    gameEnded = false;
    const c1 = portraits[selection.p1.index].dataset.character;
    const c2 = portraits[selection.p2.index].dataset.character;

    // garantir frames construidos
    const built1 = buildFramesFor(c1);
    const built2 = buildFramesFor(c2);

    // mapear controles: player2 attack aceita várias keys (Enter pode conflitar com UI)
    player1 = new Fighter(200, built1.frames, { left: 'a', right: 'd', jump: 'w', attack: 'f' }, false, built1.frameMs);
    // damos alternativas para ataque do P2 (Shift ou /)
    player2 = new Fighter(canvas.width - 300, built2.frames, { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', attack: ['Shift','/','Enter'] }, true, built2.frameMs);

    player1.setOnGround();
    player2.setOnGround();

    // nomes UI
    const p1name = c1.replace('_',' ').toUpperCase();
    const p2name = c2.replace('_',' ').toUpperCase();
    if ($('player1-name')) { $('player1-name').textContent = p1name; $('player1-name').style.color = 'blue'; }
    if ($('player2-name')) { $('player2-name').textContent = p2name; $('player2-name').style.color = 'red'; }

    updateHealthBars();
  }

  function updateHealthBars() {
    const h1 = document.querySelector('#player1-health .health');
    const h2 = document.querySelector('#player2-health .health');
    if (h1 && player1) h1.style.width = `${player1.health}%`;
    if (h2 && player2) h2.style.width = `${player2.health}%`;
  }

  /* ===== colisão / lógica de ataque ===== */
  function rectsOverlap(a,b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function checkAttackLogic(attacker, defender) {
    if (!attacker || !defender) return;
    if (attacker.isAttacking && attacker.canHit) {
      const aBox = attacker.getBounds();
      const dBox = defender.getBounds();
      if (rectsOverlap(aBox, dBox)) {
        attacker.canHit = false;
        defender.hit(10);
        updateHealthBars();
      }
    }
  }

  /* ===== loop principal (delta time) ===== */
  function loop(now) {
    const dtMs = Math.min(40, now - lastTime);
    lastTime = now;

    ctx.clearRect(0,0,canvas.width,canvas.height);

    if (mapSelection.selectedMap) {
      const bg = imageCache.backgrounds[mapSelection.selectedMap];
      if (bg && bg.complete) ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);
      else { ctx.fillStyle = '#000'; ctx.fillRect(0,0,canvas.width,canvas.height); }
    } else {
      ctx.fillStyle = '#000'; ctx.fillRect(0,0,canvas.width,canvas.height);
    }

    if (!gameEnded) {
      if (player1) player1.update(dtMs);
      if (player2) player2.update(dtMs);

      // verificar ataques depois das atualizações
      checkAttackLogic(player1, player2);
      checkAttackLogic(player2, player1);

      if (player1) player1.draw();
      if (player2) player2.draw();

      if (player1 && player2 && (!player1.isAlive() || !player2.isAlive())) {
        gameEnded = true;
        const winner = player1.isAlive() ? 'PLAYER 1' : 'PLAYER 2';
        if (winSound) playSound(winSound, 120);
        setTimeout(()=> {
          if ($('game-over-text')) $('game-over-text').textContent = `${winner} venceu!`;
          fadeTo(screens.gameOver, [canvas, screens.ui]);
        }, 600);
      }
    } else {
      if (player1) player1.draw();
      if (player2) player2.draw();
    }

    requestAnimationFrame(loop);
  }

// ======== MENU PRINCIPAL ========
document.getElementById('btn-settings').addEventListener('click', () => {
  fadeTo(screens.settings, [screens.mainMenu]);
});

// ======== CONFIGURAÇÕES ========
const musicVolumeSlider = document.getElementById('music-volume');
const sfxVolumeSlider = document.getElementById('sfx-volume');
const fullscreenToggle = document.getElementById('fullscreen-toggle');
const btnBackSettings = document.getElementById('btn-back-settings');

btnBackSettings.addEventListener('click', () => {
  fadeTo(screens.mainMenu, [screens.settings]);
});

musicVolumeSlider.addEventListener('input', () => {
  const volume = parseFloat(musicVolumeSlider.value);
  document.getElementById('bgm').volume = volume;
});

sfxVolumeSlider.addEventListener('input', () => {
  const volume = parseFloat(sfxVolumeSlider.value);
  ['hitSound','winSound','countdownSound','team1','team2'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.volume = volume;
  });
});

fullscreenToggle.addEventListener('change', () => {
  if (fullscreenToggle.checked) {
    document.documentElement.requestFullscreen().catch(console.error);
  } else {
    document.exitFullscreen?.();
  }
});


 /* ===== pause / resume / restart ===== */
function pauseGame() {
  if (!canvas || canvas.style.display === 'none') return; // só pausa se o jogo estiver rolando
  if (isPaused) return;
  isPaused = true;
  screens.pause.classList.add('active');
  try { if (battleMusic) battleMusic.pause(); } catch(e){}
}

function resumeGame() {
  if (!isPaused) return;
  isPaused = false;
  screens.pause.classList.remove('active');
  try { if (battleMusic) battleMusic.play(); } catch(e){}
}

function restartGame() {
  fadeTo(screens.charSelect, [screens.gameOver]);
  gameEnded = false;
  isPaused = false;
  try {
    if (battleMusic) {
      battleMusic.currentTime = 0;
      battleMusic.play();
    }
  } catch(e){}
  if (screens.ui) screens.ui.style.display = 'flex';
}

window.restartGame = restartGame;
window.resumeGame = resumeGame;

/* ===== loop principal (delta time) ===== */
let lastTime = 0;
function loop(now) {
  const dtMs = Math.min(40, now - lastTime);
  lastTime = now;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // fundo
  if (mapSelection.selectedMap) {
    const bg = imageCache.backgrounds[mapSelection.selectedMap];
    if (bg && bg.complete) ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);
    else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  } else {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // se o jogo estiver pausado, só redesenha a cena congelada
  if (isPaused) {
    if (player1) player1.draw();
    if (player2) player2.draw();
    requestAnimationFrame(loop);
    return;
  }

  if (!gameEnded) {
    if (player1) player1.update(dtMs);
    if (player2) player2.update(dtMs);

    checkAttackLogic(player1, player2);
    checkAttackLogic(player2, player1);

    if (player1) player1.draw();
    if (player2) player2.draw();

    if (player1 && player2 && (!player1.isAlive() || !player2.isAlive())) {
      gameEnded = true;
      const winner = player1.isAlive() ? 'PLAYER 1' : 'PLAYER 2';
      if (winSound) playSound(winSound, 120);
      setTimeout(() => {
        if ($('game-over-text')) $('game-over-text').textContent = `${winner} venceu!`;
        fadeTo(screens.gameOver, [canvas, screens.ui]);
      }, 600);
    }
  } else {
    if (player1) player1.draw();
    if (player2) player2.draw();
  }

  requestAnimationFrame(loop);
}

  window.restartGame = restartGame;
  window.resumeGame = resumeGame;

document.getElementById("credits-back").addEventListener("click", () => {
    fadeTo(screens.mainMenu, [screens.credits]);
});


  /* ===== UI bindings ===== */
  btnPlay && btnPlay.addEventListener('click', ()=> { fadeTo(screens.mapSelect, [screens.mainMenu]); highlightMap(); });
  btnCredits && btnCredits.addEventListener('click', ()=> { fadeTo(screens.credits, [screens.mainMenu]); });
  btnExit && btnExit.addEventListener('click', ()=> { alert('Sair: feche a aba manualmente.'); });
  btnRestart && btnRestart.addEventListener('click', ()=> {
    fadeTo(screens.mainMenu, [screens.gameOver]);
    try { if (battleMusic) battleMusic.pause(); if (bgm) { bgm.currentTime = 0; bgm.play(); } } catch(e){}
  });

  // clique nos retratos
  portraits.forEach((el, idx) => {
    el.addEventListener('click', (ev)=> {
      // shift+click altera p2 (se não confirmado), click simples altera p1 (se não confirmado)
      if (ev.shiftKey) {
        if (!selection.p2.confirmed) selection.p2.index = idx;
      } else {
        if (!selection.p1.confirmed) selection.p1.index = idx;
      }
      highlightPortraits();
    });
  });

  // clique nas thumbnails
  mapThumbnails.forEach((el, idx) => {
    el.addEventListener('click', ()=> {
      mapSelection.index = idx;
      highlightMap();
    });
  });

  // estado inicial na carga
  window.addEventListener('load', ()=> {
    Object.values(screens).forEach(s => { if (s) s.style.display = 'none'; });
    if (screens.pressStart) screens.pressStart.style.display = 'flex';
    canvas.style.display = 'none';
    if (screens.ui) screens.ui.style.display = 'none';
    highlightPortraits();
    highlightMap();
  });

  // debug
  window.__game = { selection, mapSelection, player1, player2, preloadSelectedSprites, imageCache };

  /* ======== CONFIGURAÇÕES: BINDS E VOLTAR COM ESC ======== */

// Estado padrão dos binds
let controlBinds = {
  p1: { left: 'a', right: 'd', jump: 'w', attack: 'f' },
  p2: { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', attack: 'Enter' }
};

let waitingBind = null;

// Botões de bind
const bindButtons = document.querySelectorAll('.bind-btn');
bindButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    if (waitingBind) return;
    waitingBind = btn;
    btn.classList.add('waiting');
    btn.textContent = 'Pressione...';
  });
});

// Captura de tecla para binds
document.addEventListener('keydown', e => {
  if (waitingBind) {
    e.preventDefault();
    const key = e.key;
    const id = waitingBind.id;

    waitingBind.classList.remove('waiting');
    waitingBind.textContent = key.length === 1 ? key.toUpperCase() : key;
    waitingBind = null;

    // Atualiza objeto
    if (id.startsWith('bind-p1-')) {
      const action = id.replace('bind-p1-', '');
      controlBinds.p1[action] = key;
    } else if (id.startsWith('bind-p2-')) {
      const action = id.replace('bind-p2-', '');
      controlBinds.p2[action] = key;
    }
  }
});

// Ao sair das configs, salva binds e aplica
btnBackSettings.addEventListener('click', () => {
  fadeTo(screens.mainMenu, [screens.settings]);
  if (window.player1) player1.controls = controlBinds.p1;
  if (window.player2) player2.controls = controlBinds.p2;
});

// Voltar com ESC — comportamento global
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const visible = Object.values(screens).find(s => s && s.style.display !== 'none');
    if (!visible) return;

    if (visible === screens.settings) fadeTo(screens.mainMenu, [screens.settings]);
    else if (visible === screens.mapSelect) fadeTo(screens.mainMenu, [screens.mapSelect]);
    else if (visible === screens.characterSelect) fadeTo(screens.mapSelect, [screens.characterSelect]);
    else if (visible === screens.credits) fadeTo(screens.mainMenu, [screens.credits]);
    else if (visible === screens.gameOver) fadeTo(screens.mainMenu, [screens.gameOver]);
  }
});

})();
