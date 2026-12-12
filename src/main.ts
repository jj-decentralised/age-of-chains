import './style.css';
import { BUILDING_STATS } from './data/unitsAndBuildings';
import { sound } from './engine/audio';
import { GameEngine } from './engine/gameEngine';
import { Camera, IsoRenderer, SelectionBox } from './engine/renderer';
import { GameConfig } from './types';
import { GameHUD } from './ui/hud';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const renderer = new IsoRenderer(canvas, minimapCanvas);
const hud = new GameHUD(renderer.sprites);

let engine: GameEngine | null = null;
let lastConfig: GameConfig | null = null;

const cam: Camera = { x: 0, y: 400, zoom: 1.0 };
const keys = new Set<string>();
const selBox: SelectionBox = { active: false, startX: 0, startY: 0, endX: 0, endY: 0 };
let hoverWorld: { wx: number; wy: number } | null = null;
let isPanning = false;
let panLastX = 0;
let panLastY = 0;
let minimapDragging = false;
let idleDevCycleIdx = 0;

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

function centerCameraOn(wx: number, wy: number) {
  const { ix, iy } = renderer.worldToIso(wx, wy);
  cam.x = ix;
  cam.y = iy;
}

function startGame(cfg: GameConfig) {
  lastConfig = cfg;
  engine = new GameEngine(cfg);
  engine.onStoryBeat = (beat) => hud.showStoryBeat(beat);
  engine.onGameOver = (winnerTeam, reason) => hud.showEndgame(engine!, winnerTeam, reason);

  const startPos = engine.getHumanStartPos();
  cam.zoom = 1.18;
  centerCameraOn(startPos.x, startPos.y);
  hud.showGameHUD(engine);

  // Trigger opening story beat if any
  if (engine.storyHistory.length > 0) {
    hud.showStoryBeat(engine.storyHistory[0]);
  }
}

hud.onStartGame = startGame;
hud.onFocusWorld = centerCameraOn;
hud.onSelectUnit = (uid) => {
  if (!engine) return;
  engine.clearSelection();
  const u = engine.units.find((x) => x.id === uid && x.playerId === 0);
  if (u) u.selected = true;
};
hud.onReturnLobby = () => {
  engine = null;
};

// Top Bar Buttons
document.getElementById('btn-play-again')!.addEventListener('click', () => {
  if (lastConfig) startGame(lastConfig);
});

document.getElementById('btn-center-hq')!.addEventListener('click', () => {
  if (!engine) return;
  const pos = engine.getHumanStartPos();
  centerCameraOn(pos.x, pos.y);
});

document.getElementById('btn-idle-dev')!.addEventListener('click', () => cycleIdleDev());
document.getElementById('btn-roster')!.addEventListener('click', () => {
  if (engine) hud.openRosterModal(engine);
});
document.getElementById('btn-story-log')!.addEventListener('click', () => {
  if (engine) hud.openStoryModal(engine);
});
document.getElementById('btn-sound')!.addEventListener('click', (e) => {
  sound.muted = !sound.muted;
  (e.currentTarget as HTMLButtonElement).textContent = sound.muted ? '🔇' : '🔊';
});
document.getElementById('btn-speed')!.addEventListener('click', (e) => {
  if (!engine) return;
  engine.speedMult = engine.speedMult === 1 ? 1.5 : engine.speedMult === 1.5 ? 2 : 1;
  (e.currentTarget as HTMLButtonElement).textContent = `${engine.speedMult}x`;
});
document.getElementById('btn-pause')!.addEventListener('click', (e) => {
  if (!engine) return;
  engine.paused = !engine.paused;
  (e.currentTarget as HTMLButtonElement).textContent = engine.paused ? '▶' : '⏸';
});
document.getElementById('btn-menu')!.addEventListener('click', () => {
  engine = null;
  hud.showStartScreen();
});

function cycleIdleDev() {
  if (!engine) return;
  const idle = engine.units.filter((u) => u.playerId === 0 && u.kind === 'dev' && u.state === 'idle');
  if (idle.length === 0) return;
  const dev = idle[idleDevCycleIdx % idle.length];
  idleDevCycleIdx++;
  engine.clearSelection();
  dev.selected = true;
  centerCameraOn(dev.x, dev.y);
  sound.playSelect();
}

// Mouse Input on Game Canvas
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('mousedown', (e) => {
  if (!engine) return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const { wx, wy } = renderer.screenToWorld(sx, sy, cam);

  if (e.button === 1 || (e.button === 0 && e.altKey)) {
    isPanning = true;
    panLastX = e.clientX;
    panLastY = e.clientY;
    return;
  }

  if (e.button === 2) {
    // Cancel pending build or issue right-click command
    if (engine.pendingBuildKind) {
      engine.pendingBuildKind = null;
      return;
    }
    engine.attackMoveMode = false;
    engine.commandRightClick(wx, wy, false);
    return;
  }

  if (e.button === 0) {
    // Pending building placement
    if (engine.pendingBuildKind) {
      const kind = engine.pendingBuildKind;
      const st = BUILDING_STATS[kind];
      const tx = Math.floor(wx - st.size / 2);
      const ty = Math.floor(wy - st.size / 2);
      const placed = engine.placeBuilding(0, kind, tx, ty, false);
      if (placed) {
        const devs = engine.getSelectedUnits().filter((u) => u.kind === 'dev');
        for (const d of devs) {
          d.state = 'build';
          d.targetBuildingId = placed.id;
        }
        sound.playSelect();
        engine.pendingBuildKind = null;
      } else {
        engine.addFeed('Cannot build there (blocked or insufficient resources).', '#ff9e7d');
      }
      return;
    }

    // Attack-Move click
    if (engine.attackMoveMode) {
      engine.commandRightClick(wx, wy, true);
      engine.attackMoveMode = false;
      return;
    }

    // Begin selection / drag-box
    selBox.active = true;
    selBox.startX = sx;
    selBox.startY = sy;
    selBox.endX = sx;
    selBox.endY = sy;
  }
});

window.addEventListener('mousemove', (e) => {
  if (!engine) return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  hoverWorld = renderer.screenToWorld(sx, sy, cam);

  if (isPanning) {
    cam.x -= (e.clientX - panLastX) / cam.zoom;
    cam.y -= (e.clientY - panLastY) / cam.zoom;
    panLastX = e.clientX;
    panLastY = e.clientY;
  }
  if (selBox.active) {
    selBox.endX = sx;
    selBox.endY = sy;
  }
});

window.addEventListener('mouseup', (e) => {
  if (isPanning) {
    isPanning = false;
    return;
  }
  if (!engine || !selBox.active || e.button !== 0) return;

  selBox.active = false;
  const dx = Math.abs(selBox.endX - selBox.startX);
  const dy = Math.abs(selBox.endY - selBox.startY);

  if (!e.shiftKey) engine.clearSelection();

  if (dx < 8 && dy < 8) {
    // Single click selection
    const { wx, wy } = renderer.screenToWorld(selBox.endX, selBox.endY, cam);
    const hitUnit = engine.units
      .filter((u) => u.playerId === 0)
      .sort((a, b) => Math.hypot(a.x - wx, a.y - wy) - Math.hypot(b.x - wx, b.y - wy))
      .find((u) => Math.hypot(u.x - wx, u.y - wy) < 1.15);

    if (hitUnit) {
      hitUnit.selected = true;
      sound.playSelect();
    } else {
      const hitB = engine.buildings.find(
        (b) =>
          b.playerId === 0 &&
          wx >= b.tx - 0.3 &&
          wx <= b.tx + b.size + 0.3 &&
          wy >= b.ty - 0.3 &&
          wy <= b.ty + b.size + 0.3,
      );
      if (hitB) {
        hitB.selected = true;
        sound.playSelect();
      }
    }
  } else {
    // Box selection
    const minX = Math.min(selBox.startX, selBox.endX);
    const maxX = Math.max(selBox.startX, selBox.endX);
    const minY = Math.min(selBox.startY, selBox.endY);
    const maxY = Math.max(selBox.startY, selBox.endY);
    let count = 0;
    for (const u of engine.units) {
      if (u.playerId !== 0) continue;
      const pos = renderer.worldToScreen(u.x, u.y, cam);
      if (pos.sx >= minX && pos.sx <= maxX && pos.sy >= minY && pos.sy <= maxY) {
        u.selected = true;
        count++;
      }
    }
    if (count > 0) sound.playSelect();
  }
});

// Double-click selects all visible units of same type
canvas.addEventListener('dblclick', (e) => {
  if (!engine) return;
  const rect = canvas.getBoundingClientRect();
  const { wx, wy } = renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top, cam);
  const hit = engine.units.find((u) => u.playerId === 0 && Math.hypot(u.x - wx, u.y - wy) < 1.15);
  if (!hit) return;
  engine.clearSelection();
  for (const u of engine.units) {
    if (u.playerId === 0 && u.kind === hit.kind) u.selected = true;
  }
  sound.playSelect();
});

// Zoom with mouse wheel
canvas.addEventListener(
  'wheel',
  (e) => {
    if (!engine) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    cam.zoom = Math.max(0.55, Math.min(1.65, cam.zoom * factor));
  },
  { passive: false },
);

// Minimap click & drag navigation
function panFromMinimap(e: MouseEvent) {
  if (!engine) return;
  const rect = minimapCanvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const { wx, wy } = renderer.minimapToWorld(mx, my, engine.mapSize);
  centerCameraOn(wx, wy);
}

minimapCanvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) {
    minimapDragging = true;
    panFromMinimap(e);
  } else if (e.button === 2 && engine) {
    const rect = minimapCanvas.getBoundingClientRect();
    const { wx, wy } = renderer.minimapToWorld(e.clientX - rect.left, e.clientY - rect.top, engine.mapSize);
    engine.commandRightClick(wx, wy, true);
  }
});
minimapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (minimapDragging) panFromMinimap(e);
});
window.addEventListener('mouseup', () => {
  minimapDragging = false;
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (!engine) return;

  const k = e.key.toLowerCase();
  if (k === 'escape') {
    engine.pendingBuildKind = null;
    engine.attackMoveMode = false;
    document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
  } else if (k === ' ') {
    e.preventDefault();
    const pos = engine.getHumanStartPos();
    centerCameraOn(pos.x, pos.y);
  } else if (k === 'tab') {
    e.preventDefault();
    cycleIdleDev();
  } else if (k === 'a') {
    if (engine.getSelectedUnits().length > 0) engine.attackMoveMode = true;
  } else if (k === 'h') {
    for (const u of engine.getSelectedUnits()) u.state = 'hold';
  } else if (k === 's' && !keys.has('control') && !keys.has('meta') && engine.getSelectedUnits().length > 0 && e.shiftKey) {
    for (const u of engine.getSelectedUnits()) u.state = 'idle';
  } else if (k === 'q') {
    for (const u of engine.getSelectedUnits()) {
      if (u.skills[0]) engine.castUnitSkill(u.id, u.skills[0].id);
    }
  } else if (k === 'e') {
    for (const u of engine.getSelectedUnits()) {
      if (u.skills[1]) engine.castUnitSkill(u.id, u.skills[1].id);
    }
  } else if (k === 'r') {
    hud.openRosterModal(engine);
  } else if (k === 'j') {
    hud.openStoryModal(engine);
  } else if (k === 'p') {
    engine.paused = !engine.paused;
  } else if (['1', '2', '3', '4'].includes(k)) {
    const grp = parseInt(k, 10);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      for (const u of engine.units) {
        if (u.playerId === 0 && u.controlGroup === grp) u.controlGroup = undefined;
      }
      for (const u of engine.getSelectedUnits()) u.controlGroup = grp;
      engine.addFeed(`Assigned Control Group ${grp}`, '#98a8ff');
    } else {
      const members = engine.units.filter((u) => u.playerId === 0 && u.controlGroup === grp);
      if (members.length > 0) {
        engine.clearSelection();
        members.forEach((m) => (m.selected = true));
        centerCameraOn(members[0].x, members[0].y);
        sound.playSelect();
      }
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});

// Main 60fps Loop
let lastTime = performance.now();
function loop(now: number) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (engine) {
    // Camera keyboard panning
    const panSpd = (560 / cam.zoom) * dt;
    if (keys.has('arrowleft') || keys.has('a') && engine.getSelectedUnits().length === 0) cam.x -= panSpd;
    if (keys.has('arrowright') || keys.has('d')) cam.x += panSpd;
    if (keys.has('arrowup') || keys.has('w')) cam.y -= panSpd;
    if (keys.has('arrowdown') || keys.has('s')) cam.y += panSpd;

    engine.update(dt);
    renderer.render(engine, cam, selBox, hoverWorld);
    hud.update(engine);
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
