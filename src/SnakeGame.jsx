import React, { useEffect, useRef, useState } from 'react';

const CONFIG = {
  GRID_SIZE: 20,
  CANVAS_SIZE: 600,
  START_LENGTH: 3,
  START_TICK_MS: 120,
  SPEED_STEP_MS: 8,
  SPEED_STEP_FOODS: 5,
  MIN_TICK_MS: 48,
  POINTS_PER_FOOD: 10,
  PARTICLE_COUNT: 14,
  TRAIL_LIFE: 0.35
};

const OVERLAY_START = {
  title: 'Neon Snake',
  lines: [
    'Arrow Keys / WASD / Swipe / D-pad',
    'Space = Pause • Eat apples to accelerate',
    'Press any direction to start'
  ]
};

function getInitialSnake() {
  const mid = Math.floor(CONFIG.GRID_SIZE / 2);
  return [
    { x: mid, y: mid },
    { x: mid - 1, y: mid },
    { x: mid - 2, y: mid }
  ];
}

function isOpposite(a, b) {
  return a.x === -b.x && a.y === -b.y;
}

function isSameDir(a, b) {
  return a.x === b.x && a.y === b.y;
}

export default function SnakeGame() {
  const canvasRef = useRef(null);
  const shellRef = useRef(null);
  const rafRef = useRef(0);
  const scoreRef = useRef(0);

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem('snakeHighScore') || 0));
  const [overlay, setOverlay] = useState(OVERLAY_START);
  const [showOverlay, setShowOverlay] = useState(true);
  const [touchMode, setTouchMode] = useState(false);

  const gameRef = useRef({
    state: 'start',
    snake: getInitialSnake(),
    direction: { x: 1, y: 0 },
    pendingDirection: null,
    turnLocked: false,
    food: { x: 0, y: 0 },
    foodsEaten: 0,
    tickMs: CONFIG.START_TICK_MS,
    accumulator: 0,
    lastFrameTime: 0,
    foodPulse: 0,
    levelFlash: 0,
    particles: [],
    trail: [],
    touchStartX: 0,
    touchStartY: 0,
    touchActive: false,
    audioCtx: null,
    audioUnlocked: false
  });

  useEffect(() => {
    const isTouchDevice =
      window.matchMedia('(hover: none), (pointer: coarse)').matches ||
      'ontouchstart' in window;

    setTouchMode(isTouchDevice);
    if (isTouchDevice) {
      document.body.classList.add('touch');
    }

    const canvas = canvasRef.current;
    const shell = shellRef.current;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const cellSize = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
    const dirMap = {
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 }
    };

    function unlockAudio() {
      const game = gameRef.current;
      if (game.audioUnlocked) return;

      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return;

      game.audioCtx = new AudioContextCtor();
      game.audioUnlocked = true;
      if (game.audioCtx.state === 'suspended') {
        game.audioCtx.resume().catch(() => undefined);
      }
    }

    function playTone(freq, duration, type, volume, endFreq) {
      const game = gameRef.current;
      if (!game.audioCtx) return;

      const now = game.audioCtx.currentTime;
      const osc = game.audioCtx.createOscillator();
      const gain = game.audioCtx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (typeof endFreq === 'number') {
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(game.audioCtx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    function playEatSound() {
      playTone(920, 0.1, 'square', 0.03, 1250);
    }

    function playMoveTick() {
      if (gameRef.current.state !== 'playing') return;
      playTone(260, 0.03, 'triangle', 0.01, 230);
    }

    function playDeathSound() {
      playTone(140, 0.35, 'sawtooth', 0.045, 45);
    }

    function updateHUD(nextScore, nextHigh) {
      setScore(nextScore);
      setHighScore(nextHigh);
    }

    function spawnFood() {
      const game = gameRef.current;
      let x;
      let y;

      do {
        x = Math.floor(Math.random() * CONFIG.GRID_SIZE);
        y = Math.floor(Math.random() * CONFIG.GRID_SIZE);
      } while (game.snake.some((seg) => seg.x === x && seg.y === y));

      game.food = { x, y };
    }

    function spawnParticles(gridX, gridY) {
      const game = gameRef.current;
      const centerX = gridX * cellSize + cellSize / 2;
      const centerY = gridY * cellSize + cellSize / 2;

      for (let i = 0; i < CONFIG.PARTICLE_COUNT; i += 1) {
        const angle = (Math.PI * 2 * i) / CONFIG.PARTICLE_COUNT + Math.random() * 0.35;
        const speed = 70 + Math.random() * 140;
        game.particles.push({
          x: centerX,
          y: centerY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0.5 + Math.random() * 0.3,
          maxLife: 0.8
        });
      }
    }

    function resetGameState(nextState = 'start') {
      const game = gameRef.current;
      game.state = nextState;
      game.snake = getInitialSnake();
      game.direction = { x: 1, y: 0 };
      game.pendingDirection = null;
      game.turnLocked = false;
      game.foodsEaten = 0;
      game.tickMs = CONFIG.START_TICK_MS;
      game.accumulator = 0;
      game.foodPulse = 0;
      game.levelFlash = 0;
      game.particles = [];
      game.trail = [];
      game.touchActive = false;

      spawnFood();
      updateHUD(0, Number(localStorage.getItem('snakeHighScore') || 0));

      if (nextState === 'start') {
        setOverlay(OVERLAY_START);
        setShowOverlay(true);
      } else {
        setShowOverlay(false);
      }
    }

    function gameOver() {
      const game = gameRef.current;
      game.state = 'gameover';
      playDeathSound();
      setOverlay({
        title: 'Game Over',
        lines: [`Final Score: ${scoreRef.current}`, 'Press R to restart']
      });
      setShowOverlay(true);
    }

    function startIfNeeded() {
      const game = gameRef.current;
      if (game.state === 'start') {
        game.state = 'playing';
        game.accumulator = 0;
        setShowOverlay(false);
      }
    }

    function togglePause() {
      const game = gameRef.current;
      if (game.state === 'playing') {
        game.state = 'paused';
        game.accumulator = 0;
        setOverlay({ title: 'Paused', lines: ['Press Space to resume'] });
        setShowOverlay(true);
      } else if (game.state === 'paused') {
        game.state = 'playing';
        game.accumulator = 0;
        setShowOverlay(false);
      }
    }

    function queueDirection(name) {
      const game = gameRef.current;
      if (game.state === 'paused' || game.state === 'gameover') return;

      startIfNeeded();
      if (game.turnLocked) return;

      const nextDir = dirMap[name];
      if (!nextDir) return;
      if (isOpposite(nextDir, game.direction) || isSameDir(nextDir, game.direction)) return;

      game.pendingDirection = nextDir;
      game.turnLocked = true;
    }

    function fixedUpdate() {
      const game = gameRef.current;
      if (game.pendingDirection) {
        game.direction = game.pendingDirection;
        game.pendingDirection = null;
      }

      const nextHead = {
        x: game.snake[0].x + game.direction.x,
        y: game.snake[0].y + game.direction.y
      };

      const hitWall =
        nextHead.x < 0 ||
        nextHead.y < 0 ||
        nextHead.x >= CONFIG.GRID_SIZE ||
        nextHead.y >= CONFIG.GRID_SIZE;

      const hitSelf = game.snake.some((seg) => seg.x === nextHead.x && seg.y === nextHead.y);

      if (hitWall || hitSelf) {
        gameOver();
        return;
      }

      game.snake.unshift(nextHead);
      const ateFood = nextHead.x === game.food.x && nextHead.y === game.food.y;

      if (ateFood) {
        const nextScore = scoreRef.current + CONFIG.POINTS_PER_FOOD;
        scoreRef.current = nextScore;
        game.foodsEaten += 1;

        spawnParticles(game.food.x, game.food.y);
        playEatSound();

        let nextHigh = Number(localStorage.getItem('snakeHighScore') || 0);
        if (nextScore > nextHigh) {
          nextHigh = nextScore;
          localStorage.setItem('snakeHighScore', String(nextHigh));
        }

        if (game.foodsEaten % CONFIG.SPEED_STEP_FOODS === 0) {
          game.tickMs = Math.max(CONFIG.MIN_TICK_MS, game.tickMs - CONFIG.SPEED_STEP_MS);
          game.levelFlash = 1;
        }

        spawnFood();
        updateHUD(nextScore, nextHigh);
      } else {
        const tail = game.snake.pop();
        game.trail.push({
          x: tail.x,
          y: tail.y,
          life: CONFIG.TRAIL_LIFE,
          maxLife: CONFIG.TRAIL_LIFE
        });
        playMoveTick();
      }

      game.turnLocked = false;
    }

    function drawGrid() {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();

      for (let i = 0; i <= CONFIG.GRID_SIZE; i += 1) {
        const p = i * cellSize + 0.5;
        ctx.moveTo(p, 0);
        ctx.lineTo(p, CONFIG.CANVAS_SIZE);
        ctx.moveTo(0, p);
        ctx.lineTo(CONFIG.CANVAS_SIZE, p);
      }

      ctx.stroke();
    }

    function drawTrail() {
      const game = gameRef.current;
      for (const t of game.trail) {
        const alpha = (t.life / t.maxLife) * 0.35;
        ctx.fillStyle = `rgba(0,255,157,${alpha})`;
        ctx.fillRect(t.x * cellSize + 4, t.y * cellSize + 4, cellSize - 8, cellSize - 8);
      }
    }

    function drawFood() {
      const game = gameRef.current;
      const pulse = 1 + Math.sin(game.foodPulse) * 0.1;
      const cx = game.food.x * cellSize + cellSize / 2;
      const cy = game.food.y * cellSize + cellSize / 2;
      const r = cellSize * 0.28 * pulse;

      ctx.save();
      ctx.shadowColor = 'rgba(255,47,59,0.85)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#ff2f3b';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawSnake() {
      const game = gameRef.current;

      for (let i = game.snake.length - 1; i >= 0; i -= 1) {
        const seg = game.snake[i];
        const x = seg.x * cellSize;
        const y = seg.y * cellSize;
        const isHead = i === 0;
        const ratio = 1 - i / Math.max(1, game.snake.length - 1);

        if (isHead) {
          ctx.save();
          ctx.shadowColor = 'rgba(0,255,157,0.9)';
          ctx.shadowBlur = 20;
          ctx.fillStyle = '#00ff9d';
          ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
          ctx.restore();

          ctx.fillStyle = 'rgba(5,30,20,0.75)';
          ctx.fillRect(x + cellSize * 0.62, y + cellSize * 0.22, cellSize * 0.12, cellSize * 0.12);
        } else {
          const alpha = 0.55 + ratio * 0.45;
          ctx.fillStyle = `rgba(0,184,111,${alpha})`;
          ctx.fillRect(x + 3, y + 3, cellSize - 6, cellSize - 6);
          ctx.fillStyle = `rgba(0,255,157,${alpha * 0.45})`;
          ctx.fillRect(x + 6, y + 6, cellSize - 12, cellSize - 12);
        }
      }
    }

    function drawParticles() {
      const game = gameRef.current;
      for (const p of game.particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.shadowColor = `rgba(255,80,90,${alpha})`;
        ctx.shadowBlur = 10;
        ctx.fillStyle = `rgba(255,80,90,${alpha})`;
        ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
        ctx.restore();
      }
    }

    function render() {
      const game = gameRef.current;
      ctx.fillStyle = '#0a0a0a';
      ctx.fillRect(0, 0, CONFIG.CANVAS_SIZE, CONFIG.CANVAS_SIZE);

      drawGrid();
      drawTrail();
      drawFood();
      drawSnake();
      drawParticles();

      if (game.levelFlash > 0) {
        ctx.fillStyle = `rgba(0,255,200,${game.levelFlash * 0.18})`;
        ctx.fillRect(0, 0, CONFIG.CANVAS_SIZE, CONFIG.CANVAS_SIZE);
      }
    }

    function updateVisualEffects(dt) {
      const game = gameRef.current;
      game.foodPulse += dt * 6;
      game.levelFlash = Math.max(0, game.levelFlash - dt * 2.3);

      game.trail = game.trail
        .map((v) => ({ ...v, life: v.life - dt }))
        .filter((v) => v.life > 0);

      game.particles = game.particles
        .map((p) => ({
          ...p,
          x: p.x + p.vx * dt,
          y: p.y + p.vy * dt,
          vy: p.vy + 220 * dt,
          life: p.life - dt
        }))
        .filter((p) => p.life > 0);
    }

    function loop(time) {
      const game = gameRef.current;
      const dtMs = Math.min(50, time - game.lastFrameTime);
      const dt = dtMs / 1000;
      game.lastFrameTime = time;

      if (game.state === 'playing') {
        game.accumulator += dtMs;
        while (game.accumulator >= game.tickMs) {
          fixedUpdate();
          game.accumulator -= game.tickMs;
        }
      }

      updateVisualEffects(dt);
      render();
      rafRef.current = window.requestAnimationFrame(loop);
    }

    function resizeShell() {
      const widthMax = Math.floor(window.innerWidth * 0.92);
      const heightMax = Math.floor((window.innerHeight - (touchMode ? 180 : 30)) * 0.92);
      const size = Math.max(600, Math.min(widthMax, heightMax, 900));
      shell.style.width = `${size}px`;
      shell.style.height = `${size}px`;
    }

    const keyToDir = {
      arrowup: 'up',
      w: 'up',
      arrowdown: 'down',
      s: 'down',
      arrowleft: 'left',
      a: 'left',
      arrowright: 'right',
      d: 'right'
    };

    function onKeyDown(event) {
      const key = event.key.toLowerCase();

      if (key in keyToDir || key === ' ' || key === 'spacebar') {
        event.preventDefault();
      }

      if (event.repeat) return;
      unlockAudio();

      if (key === ' ' || key === 'spacebar') {
        togglePause();
        return;
      }

      if (key === 'r') {
        if (gameRef.current.state === 'gameover') {
          scoreRef.current = 0;
          resetGameState('playing');
        }
        return;
      }

      if (keyToDir[key]) {
        queueDirection(keyToDir[key]);
      }
    }

    function onTouchStart(event) {
      if (!event.changedTouches || !event.changedTouches[0]) return;
      event.preventDefault();
      unlockAudio();

      const t = event.changedTouches[0];
      const game = gameRef.current;
      game.touchStartX = t.clientX;
      game.touchStartY = t.clientY;
      game.touchActive = true;
    }

    function onTouchEnd(event) {
      const game = gameRef.current;
      if (!game.touchActive || !event.changedTouches || !event.changedTouches[0]) return;

      event.preventDefault();
      const t = event.changedTouches[0];
      const dx = t.clientX - game.touchStartX;
      const dy = t.clientY - game.touchStartY;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      const threshold = 24;

      if (ax > threshold || ay > threshold) {
        if (ax > ay) {
          queueDirection(dx > 0 ? 'right' : 'left');
        } else {
          queueDirection(dy > 0 ? 'down' : 'up');
        }
      }

      game.touchActive = false;
    }

    window.addEventListener('resize', resizeShell);
    window.addEventListener('keydown', onKeyDown, { passive: false });
    shell.addEventListener('pointerdown', unlockAudio);
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: false });

    scoreRef.current = 0;
    resetGameState('start');
    render();
    resizeShell();
    shell.focus();

    gameRef.current.lastFrameTime = performance.now();
    rafRef.current = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafRef.current);
      window.removeEventListener('resize', resizeShell);
      window.removeEventListener('keydown', onKeyDown);
      shell.removeEventListener('pointerdown', unlockAudio);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function dpadInput(dir) {
    const game = gameRef.current;
    const map = {
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 }
    };

    if (game.state === 'paused' || game.state === 'gameover') return;

    if (game.state === 'start') {
      game.state = 'playing';
      game.accumulator = 0;
      setShowOverlay(false);
    }

    if (game.turnLocked) return;

    const next = map[dir];
    if (!next) return;
    if (isOpposite(next, game.direction) || isSameDir(next, game.direction)) return;

    game.pendingDirection = next;
    game.turnLocked = true;
  }

  const dpadHandler = (dir) => (event) => {
    event.preventDefault();
    const game = gameRef.current;
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!game.audioUnlocked && AudioContextCtor) {
      game.audioCtx = new AudioContextCtor();
      game.audioUnlocked = true;
      if (game.audioCtx.state === 'suspended') {
        game.audioCtx.resume().catch(() => undefined);
      }
    }
    dpadInput(dir);
  };

  return (
    <>
      <main
        ref={shellRef}
        className="game-shell"
        role="application"
        aria-label="Neon Snake game area"
        tabIndex={0}
      >
        <canvas
          ref={canvasRef}
          width={CONFIG.CANVAS_SIZE}
          height={CONFIG.CANVAS_SIZE}
          aria-label="Snake game board"
        />

        <div className="hud" aria-hidden="true">
          <div className="pill">SCORE {score}</div>
          <div className="pill">HIGH {highScore}</div>
        </div>

        {showOverlay && (
          <div className="overlay" aria-live="polite">
            <div>
              <h1>{overlay.title}</h1>
              {overlay.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </div>
        )}
      </main>

      <div className="dpad" aria-label="Directional controls">
        <button className="up" data-dir="up" onMouseDown={dpadHandler('up')} onTouchStart={dpadHandler('up')} aria-label="Move up">▲</button>
        <button className="left" data-dir="left" onMouseDown={dpadHandler('left')} onTouchStart={dpadHandler('left')} aria-label="Move left">◀</button>
        <button className="right" data-dir="right" onMouseDown={dpadHandler('right')} onTouchStart={dpadHandler('right')} aria-label="Move right">▶</button>
        <button className="down" data-dir="down" onMouseDown={dpadHandler('down')} onTouchStart={dpadHandler('down')} aria-label="Move down">▼</button>
      </div>
    </>
  );
}
