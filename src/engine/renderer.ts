import { CIVILIZATIONS } from '../data/civilizations';
import { BUILDING_STATS } from '../data/unitsAndBuildings';
import { BuildingEntity, ResourceNode, UnitEntity } from '../types';
import { GameEngine } from './gameEngine';

export const TILE_W = 64;
export const TILE_H = 32;

export interface Camera {
  x: number; // screen offset in world iso px
  y: number;
  zoom: number;
}

export interface SelectionBox {
  active: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export class IsoRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private minimapCanvas: HTMLCanvasElement;
  private mctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.minimapCanvas = minimapCanvas;
    this.mctx = minimapCanvas.getContext('2d')!;
  }

  public worldToIso(wx: number, wy: number): { ix: number; iy: number } {
    return {
      ix: (wx - wy) * (TILE_W / 2),
      iy: (wx + wy) * (TILE_H / 2),
    };
  }

  public worldToScreen(wx: number, wy: number, cam: Camera): { sx: number; sy: number } {
    const { ix, iy } = this.worldToIso(wx, wy);
    return {
      sx: (ix - cam.x) * cam.zoom + this.canvas.width / 2,
      sy: (iy - cam.y) * cam.zoom + this.canvas.height / 2,
    };
  }

  public screenToWorld(sx: number, sy: number, cam: Camera): { wx: number; wy: number } {
    const ix = (sx - this.canvas.width / 2) / cam.zoom + cam.x;
    const iy = (sy - this.canvas.height / 2) / cam.zoom + cam.y;
    const wx = (ix / (TILE_W / 2) + iy / (TILE_H / 2)) / 2;
    const wy = (iy / (TILE_H / 2) - ix / (TILE_W / 2)) / 2;
    return { wx, wy };
  }

  public render(
    engine: GameEngine,
    cam: Camera,
    selBox: SelectionBox,
    hoverWorld: { wx: number; wy: number } | null,
  ) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;

    ctx.fillStyle = '#0a0d12';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Determine visible tile bounds for fast culling
    const tl = this.screenToWorld(0, 0, cam);
    const tr = this.screenToWorld(W, 0, cam);
    const bl = this.screenToWorld(0, H, cam);
    const br = this.screenToWorld(W, H, cam);

    const minX = Math.max(0, Math.floor(Math.min(tl.wx, tr.wx, bl.wx, br.wx)) - 3);
    const maxX = Math.min(engine.mapSize - 1, Math.ceil(Math.max(tl.wx, tr.wx, bl.wx, br.wx)) + 3);
    const minY = Math.max(0, Math.floor(Math.min(tl.wy, tr.wy, bl.wy, br.wy)) - 3);
    const maxY = Math.min(engine.mapSize - 1, Math.ceil(Math.max(tl.wy, tr.wy, bl.wy, br.wy)) + 3);

    // 1. Draw Isometric Terrain Tiles
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const fogVal = engine.fog[y * engine.mapSize + x];
        if (fogVal === 0) continue;

        const { ix, iy } = this.worldToIso(x, y);
        const t = engine.terrain[y][x];
        const shade = ((x * 7 + y * 13) % 5) * 2;

        let fill = '#4d7743';
        if (t === 'grass') fill = shade > 4 ? '#4b7441' : '#537e47';
        else if (t === 'dirt') fill = shade > 4 ? '#7e6a4a' : '#887250';
        else if (t === 'sand') fill = '#b89f6b';
        else if (t === 'bridge') fill = '#8c7a62';
        else if (t === 'water') {
          const wave = Math.sin(engine.elapsed * 2.2 + x * 0.7 + y * 0.5) * 6;
          fill = `rgb(${24 + wave}, ${78 + wave}, ${118 + wave})`;
        }

        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2);
        ctx.lineTo(ix, iy + TILE_H);
        ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();

        // Subtle bridge planks or tile grid
        if (t === 'bridge') {
          ctx.strokeStyle = 'rgba(42,32,20,0.45)';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(0,0,0,0.06)';
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }

        // Explored-but-not-visible fog tint
        if (fogVal === 1) {
          ctx.fillStyle = 'rgba(8, 12, 18, 0.52)';
          ctx.fill();
        }
      }
    }

    // 2. Move/Attack click marker
    if (engine.moveMarker) {
      const m = engine.moveMarker;
      const { ix, iy } = this.worldToIso(m.x, m.y);
      const r = (1 - m.timer / 0.8) * 24 + 6;
      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = Math.max(0, m.timer / 0.8);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(ix, iy + TILE_H / 2, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Collect renderables & depth-sort by (wx + wy)
    type DrawItem = { depth: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const r of engine.resources) {
      if (r.tx < minX - 1 || r.tx > maxX + 1 || r.ty < minY - 1 || r.ty > maxY + 1) continue;
      const fogVal = engine.fog[r.ty * engine.mapSize + r.tx];
      if (fogVal === 0) continue;
      drawList.push({
        depth: r.tx + r.ty + 0.5,
        draw: () => this.drawResource(ctx, r, fogVal === 1, engine.elapsed),
      });
    }

    for (const b of engine.buildings) {
      const cx = Math.floor(b.tx + b.size / 2);
      const cy = Math.floor(b.ty + b.size / 2);
      if (b.tx + b.size < minX - 2 || b.tx > maxX + 2 || b.ty + b.size < minY - 2 || b.ty > maxY + 2) continue;
      const fogVal = engine.fog[Math.min(engine.mapSize - 1, Math.max(0, cy)) * engine.mapSize + Math.min(engine.mapSize - 1, Math.max(0, cx))];
      if (fogVal === 0 && b.playerId !== 0) continue;
      drawList.push({
        depth: b.tx + b.ty + b.size,
        draw: () => this.drawBuilding(ctx, b, fogVal === 1, engine.elapsed),
      });
    }

    for (const u of engine.units) {
      if (u.x < minX - 2 || u.x > maxX + 2 || u.y < minY - 2 || u.y > maxY + 2) continue;
      const fx = Math.min(engine.mapSize - 1, Math.max(0, Math.floor(u.x)));
      const fy = Math.min(engine.mapSize - 1, Math.max(0, Math.floor(u.y)));
      const fogVal = engine.fog[fy * engine.mapSize + fx];
      if (u.playerId !== 0 && fogVal < 2) continue; // Hide enemies in fog!
      drawList.push({
        depth: u.x + u.y + 0.4,
        draw: () => this.drawUnit(ctx, u, engine.elapsed),
      });
    }

    drawList.sort((a, b) => a.depth - b.depth);
    for (const item of drawList) item.draw();

    // 4. Projectiles
    for (const p of engine.projectiles) {
      const { ix, iy } = this.worldToIso(p.x, p.y);
      ctx.save();
      if (p.style === 'boulder') {
        ctx.fillStyle = '#a8a29e';
        ctx.beginPath();
        ctx.arc(ix, iy - 10, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#44403c';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (p.style === 'orb') {
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(ix, iy - 12, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const dx = p.targetX - p.startX;
        const dy = p.targetY - p.startY;
        const isoDx = (dx - dy) * (TILE_W / 2);
        const isoDy = (dx + dy) * (TILE_H / 2);
        const ang = Math.atan2(isoDy, isoDx);
        ctx.translate(ix, iy - 12);
        ctx.rotate(ang);
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-7, 0);
        ctx.lineTo(7, 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Particles & Shockwave Rings
    for (const pt of engine.particles) {
      const { ix, iy } = this.worldToIso(pt.x, pt.y);
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.ring && pt.ringMaxRadius) {
        const prog = 1 - alpha;
        const rad = prog * pt.ringMaxRadius * (TILE_W * 0.5);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(ix, iy + TILE_H / 2, rad, rad * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(ix, iy - pt.z * 14, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6. Floating Combat / Resource Numbers
    for (const ft of engine.floatingTexts) {
      const { ix, iy } = this.worldToIso(ft.x, ft.y);
      const alpha = Math.min(1, ft.life / (ft.maxLife * 0.6));
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = ft.bold ? '700 13px Inter, sans-serif' : '600 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(ft.text, ix + 1, iy - ft.z * 16 + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ix, iy - ft.z * 16);
      ctx.restore();
    }

    // 7. Building Placement Ghost Preview
    if (engine.pendingBuildKind && hoverWorld) {
      const kind = engine.pendingBuildKind;
      const st = BUILDING_STATS[kind];
      const tx = Math.floor(hoverWorld.wx - st.size / 2);
      const ty = Math.floor(hoverWorld.wy - st.size / 2);
      const ok = engine.canPlaceBuilding(kind, tx, ty);
      for (let dy = 0; dy < st.size; dy++) {
        for (let dx = 0; dx < st.size; dx++) {
          const { ix, iy } = this.worldToIso(tx + dx, ty + dy);
          ctx.beginPath();
          ctx.moveTo(ix, iy);
          ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2);
          ctx.lineTo(ix, iy + TILE_H);
          ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2);
          ctx.closePath();
          ctx.fillStyle = ok ? 'rgba(74, 222, 128, 0.35)' : 'rgba(239, 68, 68, 0.42)';
          ctx.fill();
          ctx.strokeStyle = ok ? '#4ade80' : '#ef4444';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    ctx.restore();

    // 8. Screen-space Drag Selection Box
    if (selBox.active) {
      const rx = Math.min(selBox.startX, selBox.endX);
      const ry = Math.min(selBox.startY, selBox.endY);
      const rw = Math.abs(selBox.endX - selBox.startX);
      const rh = Math.abs(selBox.endY - selBox.startY);
      ctx.save();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.5;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // 9. Render Minimap
    this.renderMinimap(engine, cam);
  }

  private drawResource(ctx: CanvasRenderingContext2D, r: ResourceNode, dimmed: boolean, elapsed: number) {
    const { ix, iy } = this.worldToIso(r.tx + 0.5, r.ty + 0.5);
    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.55;

    if (r.type === 'code') {
      // Open-Source Pine Tree
      const sway = Math.sin(elapsed * 1.4 + r.tx) * 1.2;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(ix, iy + 3, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#5c4028';
      ctx.fillRect(ix - 2.5, iy - 12, 5, 14);

      const greens = ['#1f5e36', '#287242', '#348c52'];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = greens[i];
        ctx.beginPath();
        ctx.moveTo(ix + sway * (i * 0.4), iy - 34 + i * 7);
        ctx.lineTo(ix + 13 - i * 1.5, iy - 14 + i * 6);
        ctx.lineTo(ix - 13 + i * 1.5, iy - 14 + i * 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (r.type === 'tvl') {
      // Glowing Liquidity Gold Vein
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.beginPath();
      ctx.ellipse(ix, iy + 2, 16, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      const shimmer = Math.sin(elapsed * 3 + r.id) * 15;
      ctx.fillStyle = `rgb(${235}, ${180 + shimmer}, ${40})`;
      ctx.beginPath();
      ctx.moveTo(ix - 13, iy + 2);
      ctx.lineTo(ix - 8, iy - 12);
      ctx.lineTo(ix + 2, iy - 16);
      ctx.lineTo(ix + 13, iy - 4);
      ctx.lineTo(ix + 10, iy + 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else if (r.type === 'compute') {
      // Validator Compute Stone Quarry
      ctx.fillStyle = '#6b7280';
      ctx.beginPath();
      ctx.moveTo(ix - 14, iy + 3);
      ctx.lineTo(ix - 9, iy - 11);
      ctx.lineTo(ix + 4, iy - 14);
      ctx.lineTo(ix + 14, iy - 2);
      ctx.lineTo(ix + 8, iy + 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#9ca3af';
      ctx.beginPath();
      ctx.moveTo(ix - 9, iy - 11);
      ctx.lineTo(ix + 4, iy - 14);
      ctx.lineTo(ix + 2, iy - 3);
      ctx.closePath();
      ctx.fill();
    } else if (r.type === 'hype') {
      // Airdrop Berry Bush
      ctx.fillStyle = '#2d6a3e';
      ctx.beginPath();
      ctx.arc(ix - 5, iy - 4, 8, 0, Math.PI * 2);
      ctx.arc(ix + 6, iy - 3, 7, 0, Math.PI * 2);
      ctx.arc(ix, iy - 9, 8, 0, Math.PI * 2);
      ctx.fill();
      // Glowing Hype berries
      ctx.fillStyle = '#fb7185';
      const dots = [[-6, -6], [2, -11], [7, -4], [-1, -4], [4, -8]];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(ix + dx, iy + dy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawIsoBox(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    d: number,
    h: number,
    topColor: string,
    leftColor: string,
    rightColor: string,
  ) {
    // Top face
    ctx.beginPath();
    ctx.moveTo(cx, cy - h - d);
    ctx.lineTo(cx + w, cy - h);
    ctx.lineTo(cx, cy - h + d);
    ctx.lineTo(cx - w, cy - h);
    ctx.closePath();
    ctx.fillStyle = topColor;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Left face
    ctx.beginPath();
    ctx.moveTo(cx - w, cy - h);
    ctx.lineTo(cx, cy - h + d);
    ctx.lineTo(cx, cy + d);
    ctx.lineTo(cx - w, cy);
    ctx.closePath();
    ctx.fillStyle = leftColor;
    ctx.fill();
    ctx.stroke();

    // Right face
    ctx.beginPath();
    ctx.moveTo(cx + w, cy - h);
    ctx.lineTo(cx, cy - h + d);
    ctx.lineTo(cx, cy + d);
    ctx.lineTo(cx + w, cy);
    ctx.closePath();
    ctx.fillStyle = rightColor;
    ctx.fill();
    ctx.stroke();
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: BuildingEntity, dimmed: boolean, elapsed: number) {
    const civ = CIVILIZATIONS[b.civId];
    const center = this.worldToIso(b.tx + b.size / 2, b.ty + b.size / 2);
    const cx = center.ix;
    const cy = center.iy + TILE_H / 2;

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.55;

    // Selection diamond
    if (b.selected) {
      const rw = b.size * (TILE_W / 2) * 0.95;
      const rh = b.size * (TILE_H / 2) * 0.95;
      ctx.beginPath();
      ctx.moveTo(cx, cy - rh);
      ctx.lineTo(cx + rw, cy);
      ctx.lineTo(cx, cy + rh);
      ctx.lineTo(cx - rw, cy);
      ctx.closePath();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    const scaleH = b.built ? 1 : Math.max(0.25, b.buildProgress);
    const wallL = '#9b8f7a';
    const wallR = '#786e5c';
    const roof = civ.primaryColor;

    if (b.kind === 'farm') {
      // Yield Farm plot
      const w = TILE_W * 0.85;
      const d = TILE_H * 0.85;
      ctx.beginPath();
      ctx.moveTo(cx, cy - d);
      ctx.lineTo(cx + w, cy);
      ctx.lineTo(cx, cy + d);
      ctx.lineTo(cx - w, cy);
      ctx.closePath();
      ctx.fillStyle = '#5f4627';
      ctx.fill();
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Golden yield rows
      ctx.strokeStyle = '#eab308';
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.5 + i * 5, cy - d * 0.3 + i * 2.5);
        ctx.lineTo(cx + w * 0.5 + i * 5, cy - d * 0.3 + i * 2.5);
        ctx.stroke();
      }
    } else if (b.kind === 'hq') {
      this.drawIsoBox(ctx, cx, cy, 48, 24, 34 * scaleH, '#b8ab92', wallL, wallR);
      if (b.built) {
        this.drawIsoBox(ctx, cx, cy - 30, 32, 16, 20, roof, civ.primaryColor, '#272a36');
        // Central Emblem
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 18px Cinzel, serif';
        ctx.textAlign = 'center';
        ctx.fillText(civ.emblem, cx, cy - 52);
      }
    } else if (b.kind === 'castle') {
      this.drawIsoBox(ctx, cx, cy, 52, 26, 44 * scaleH, '#888b94', '#70747e', '#525660');
      if (b.built) {
        // 4 corner turrets
        const offsets = [[-32, -8], [32, -8], [0, -24], [0, 8]];
        for (const [ox, oy] of offsets) {
          this.drawIsoBox(ctx, cx + ox, cy + oy - 24, 12, 6, 26, roof, '#646872', '#474b54');
        }
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 20px Cinzel, serif';
        ctx.textAlign = 'center';
        ctx.fillText(civ.emblem, cx, cy - 66);
      }
    } else if (b.kind === 'tower') {
      this.drawIsoBox(ctx, cx, cy, 20, 10, 52 * scaleH, roof, '#8a8578', '#635f55');
      if (b.built) {
        // Watchtower beacon
        ctx.fillStyle = civ.accentColor;
        ctx.beginPath();
        ctx.arc(cx, cy - 58, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.kind === 'wonder') {
      this.drawIsoBox(ctx, cx, cy, 54, 27, 22 * scaleH, '#d97706', '#b45309', '#92400e');
      if (b.built) {
        this.drawIsoBox(ctx, cx, cy - 22, 36, 18, 24, '#f59e0b', '#d97706', '#b45309');
        this.drawIsoBox(ctx, cx, cy - 46, 18, 9, 22, '#fef08a', '#facc15', '#eab308');
        const pulse = 14 + Math.sin(elapsed * 3) * 3;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy - 78, pulse, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (b.kind === 'node') {
      this.drawIsoBox(ctx, cx, cy, 24, 12, 22 * scaleH, roof, '#a89a82', '#827662');
    } else {
      // Barracks, Studio, Audit Lab, Foundry
      this.drawIsoBox(ctx, cx, cy, 42, 21, 28 * scaleH, roof, wallL, wallR);
      if (b.built) {
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(BUILDING_STATS[b.kind].icon, cx, cy - 34);
      }
    }

    // Construction scaffolding indicator
    if (!b.built) {
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(cx - 24, cy - 48, 48, 6);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - 23, cy - 47, 46 * b.buildProgress, 4);
    }

    // Health bar (when damaged or selected)
    if (b.selected || b.hp < b.maxHp) {
      const bw = 50;
      const ratio = Math.max(0, b.hp / b.maxHp);
      const by = cy - (b.kind === 'castle' ? 84 : b.kind === 'tower' ? 72 : 62);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(cx - bw / 2, by, bw, 6);
      ctx.fillStyle = b.playerId === 0 ? '#4ade80' : '#ef4444';
      ctx.fillRect(cx - bw / 2 + 1, by + 1, (bw - 2) * ratio, 4);
    }

    // Rally Flag when selected
    if (b.selected && b.playerId === 0) {
      const rPos = this.worldToIso(b.rallyX, b.rallyY);
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rPos.ix, rPos.iy + TILE_H / 2);
      ctx.lineTo(rPos.ix, rPos.iy + TILE_H / 2 - 20);
      ctx.stroke();
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath();
      ctx.moveTo(rPos.ix, rPos.iy + TILE_H / 2 - 20);
      ctx.lineTo(rPos.ix + 12, rPos.iy + TILE_H / 2 - 15);
      ctx.lineTo(rPos.ix, rPos.iy + TILE_H / 2 - 10);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: UnitEntity, elapsed: number) {
    const civ = CIVILIZATIONS[u.civId];
    const { ix, iy } = this.worldToIso(u.x, u.y);
    const cy = iy + TILE_H / 2;
    const isMoving = u.state === 'move' || u.state === 'attackMove' || u.state === 'returnRes';
    const bob = isMoving ? Math.abs(Math.sin(u.animPhase)) * 3.2 : Math.sin(elapsed * 2 + u.id) * 0.6;
    const scale = u.isHero ? 1.38 : u.kind === 'catapult' ? 1.3 : u.kind === 'unique' ? 1.15 : 1.0;

    ctx.save();
    ctx.translate(ix, cy);

    // Hero rotating golden aura
    if (u.isHero) {
      ctx.save();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(0, 2, 17, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Selection ring
    if (u.selected) {
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 2, 13 * scale, 6.5 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Buff / Frozen aura
    if (u.buffs.invuln) {
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -10 * scale, 14 * scale, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.buffs.frozen || u.stunTimer > 0) {
      ctx.fillStyle = 'rgba(96, 195, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(0, -10 * scale, 12 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 2, 9 * scale, 4.5 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bob);

    if (u.kind === 'catapult') {
      // Wooden wheeled siege catapult
      ctx.fillStyle = '#78502b';
      ctx.fillRect(-13, -10, 26, 8);
      ctx.fillStyle = '#3b2614';
      ctx.beginPath();
      ctx.arc(-8, -2, 4.5, 0, Math.PI * 2);
      ctx.arc(8, -2, 4.5, 0, Math.PI * 2);
      ctx.fill();
      // Throwing arm
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(u.attackAnim > 0.2 ? 10 : -11, -24);
      ctx.stroke();
      // Civ banner
      ctx.fillStyle = civ.primaryColor;
      ctx.fillRect(-3, -16, 6, 6);
    } else {
      // Humanoid / Cavalry character
      const isMount = u.kind === 'raider';
      if (isMount) {
        // Steed body
        ctx.fillStyle = '#6b4c35';
        ctx.beginPath();
        ctx.ellipse(0, -6, 11, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const bodyY = isMount ? -14 : -9;
      // Torso / Tunic in Civ color
      ctx.fillStyle = civ.primaryColor;
      ctx.beginPath();
      ctx.roundRect(-5.5 * scale, bodyY - 7 * scale, 11 * scale, 13 * scale, 3);
      ctx.fill();
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Head
      ctx.fillStyle = '#f3d5b5';
      ctx.beginPath();
      ctx.arc(0, bodyY - 10 * scale, 4.5 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Helmet / Crown / Hood
      if (u.isHero) {
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.moveTo(-5 * scale, bodyY - 13 * scale);
        ctx.lineTo(-3 * scale, bodyY - 18 * scale);
        ctx.lineTo(0, bodyY - 15 * scale);
        ctx.lineTo(3 * scale, bodyY - 18 * scale);
        ctx.lineTo(5 * scale, bodyY - 13 * scale);
        ctx.closePath();
        ctx.fill();
      } else if (u.kind === 'knight' || u.kind === 'unique') {
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(0, bodyY - 11 * scale, 4.6 * scale, Math.PI, 0);
        ctx.fill();
      } else if (u.kind === 'auditor') {
        ctx.fillStyle = '#a855f7';
        ctx.beginPath();
        ctx.moveTo(-6, bodyY - 12);
        ctx.lineTo(0, bodyY - 21);
        ctx.lineTo(6, bodyY - 12);
        ctx.closePath();
        ctx.fill();
      }

      // Weapon swing
      const swing = u.attackAnim > 0 ? Math.sin(u.attackAnim * Math.PI) * 9 : 0;
      ctx.strokeStyle = u.isRanged ? '#fde68a' : '#e2e8f0';
      ctx.lineWidth = u.isHero ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(5 * scale, bodyY - 2);
      ctx.lineTo((11 + swing) * scale, bodyY - 9 - swing * 0.4);
      ctx.stroke();

      // Carrying resource sack for Dev
      if (u.kind === 'dev' && u.carryAmount > 0) {
        ctx.fillStyle = u.carryType === 'tvl' ? '#facc15' : u.carryType === 'code' ? '#4ade80' : '#fb7185';
        ctx.beginPath();
        ctx.arc(-6, bodyY - 3, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Overhead Name + Fight Score for Heroes or Selected Units
    if (u.isHero || u.selected) {
      const topY = -28 * scale - (u.kind === 'raider' ? 6 : 0);
      ctx.font = u.isHero ? '700 10.5px Inter, sans-serif' : '600 9.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      const label = u.isHero ? `★ ${u.name} · FS ${u.fightScore}` : `${u.name} (Lv.${u.level})`;
      const tw = ctx.measureText(label).width + 8;
      ctx.fillStyle = 'rgba(10, 14, 20, 0.78)';
      ctx.fillRect(-tw / 2, topY - 16, tw, 13);
      ctx.fillStyle = u.isHero ? '#ffd166' : u.playerId === 0 ? '#e2e8f0' : '#fca5a5';
      ctx.fillText(label, 0, topY - 6);
    }

    // Health bar
    if (u.selected || u.isHero || u.hp < u.maxHp) {
      const bw = u.isHero ? 36 : 24;
      const by = -24 * scale - (u.kind === 'raider' ? 6 : 0);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(-bw / 2, by, bw, 4.5);
      const ratio = Math.max(0, u.hp / u.maxHp);
      ctx.fillStyle = u.playerId === 0 ? '#4ade80' : '#ef4444';
      ctx.fillRect(-bw / 2 + 0.8, by + 0.8, (bw - 1.6) * ratio, 2.9);
    }

    ctx.restore();
  }

  private renderMinimap(engine: GameEngine, cam: Camera) {
    const mctx = this.mctx;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    mctx.fillStyle = '#070a0f';
    mctx.fillRect(0, 0, W, H);

    const N = engine.mapSize;
    const toMini = (wx: number, wy: number) => ({
      mx: W / 2 + ((wx - wy) / N) * (W * 0.47),
      my: ((wx + wy) / (N * 2)) * (H * 0.94) + H * 0.03,
    });

    // Terrain & Fog
    for (let y = 0; y < N; y += 1) {
      for (let x = 0; x < N; x += 1) {
        const fv = engine.fog[y * N + x];
        if (fv === 0) continue;
        const t = engine.terrain[y][x];
        let col = '#3c5e35';
        if (t === 'water') col = '#1d567e';
        else if (t === 'bridge') col = '#8b775b';
        else if (t === 'dirt') col = '#6e5c42';
        else if (t === 'sand') col = '#9c8657';
        if (fv === 1) col = '#1e2820';

        const { mx, my } = toMini(x, y);
        mctx.fillStyle = col;
        mctx.fillRect(mx, my, 3.2, 2.2);
      }
    }

    // Gold/Stone veins
    for (const r of engine.resources) {
      if (r.type !== 'tvl' && r.type !== 'compute') continue;
      if (engine.fog[r.ty * N + r.tx] === 0) continue;
      const { mx, my } = toMini(r.tx, r.ty);
      mctx.fillStyle = r.type === 'tvl' ? '#facc15' : '#9ca3af';
      mctx.fillRect(mx - 1, my - 1, 2.5, 2.5);
    }

    // Buildings
    for (const b of engine.buildings) {
      const cx = b.tx + b.size / 2;
      const cy = b.ty + b.size / 2;
      if (b.playerId !== 0 && engine.fog[Math.floor(cy) * N + Math.floor(cx)] === 0) continue;
      const { mx, my } = toMini(cx, cy);
      mctx.fillStyle = CIVILIZATIONS[b.civId].primaryColor;
      mctx.fillRect(mx - 2.5, my - 2.5, 5, 5);
    }

    // Units
    for (const u of engine.units) {
      const fx = Math.min(N - 1, Math.max(0, Math.floor(u.x)));
      const fy = Math.min(N - 1, Math.max(0, Math.floor(u.y)));
      if (u.playerId !== 0 && engine.fog[fy * N + fx] < 2) continue;
      const { mx, my } = toMini(u.x, u.y);
      mctx.fillStyle = u.isHero ? '#ffd166' : u.playerId === 0 ? '#4ade80' : '#ff4d6d';
      mctx.fillRect(mx - 1.5, my - 1.5, u.isHero ? 4 : 2.6, u.isHero ? 4 : 2.6);
    }

    // Under-attack alert ping
    if (engine.alertPing) {
      const { mx, my } = toMini(engine.alertPing.x, engine.alertPing.y);
      const r = 4 + (Math.sin(engine.elapsed * 12) + 1) * 5;
      mctx.strokeStyle = '#ff4d6d';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(mx, my, r, 0, Math.PI * 2);
      mctx.stroke();
    }

    // Camera viewport rectangle
    const centerW = this.screenToWorld(this.canvas.width / 2, this.canvas.height / 2, cam);
    const cm = toMini(centerW.wx, centerW.wy);
    const vw = (this.canvas.width / cam.zoom / (N * TILE_W)) * W * 1.1;
    const vh = (this.canvas.height / cam.zoom / (N * TILE_H)) * H * 1.1;
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = 1.2;
    mctx.strokeRect(cm.mx - vw / 2, cm.my - vh / 2, vw, vh);
  }

  public minimapToWorld(mx: number, my: number, mapSize: number): { wx: number; wy: number } {
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    const diff = ((mx - W / 2) / (W * 0.47)) * mapSize;
    const sum = ((my - H * 0.03) / (H * 0.94)) * (mapSize * 2);
    return {
      wx: Math.max(0, Math.min(mapSize - 1, (sum + diff) / 2)),
      wy: Math.max(0, Math.min(mapSize - 1, (sum - diff) / 2)),
    };
  }
}
