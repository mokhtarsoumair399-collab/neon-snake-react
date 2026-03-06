# Neon Snake React

A polished Snake game built with React + Canvas (Vite).

## Run

```bash
npm install
npm run dev
```

Open the local URL shown by Vite.

## Controls

- Arrow keys or WASD: move
- Space: pause/resume
- R: restart after game over
- Mobile: swipe or use on-screen D-pad

## Customize

Edit constants in `src/SnakeGame.jsx` (`CONFIG`):

- `GRID_SIZE`: board dimension (20 => 20x20)
- `START_TICK_MS`: initial speed (lower is faster)
- `SPEED_STEP_MS`: speed increase amount
- `SPEED_STEP_FOODS`: foods needed before speed-up
