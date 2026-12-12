import { CIVILIZATIONS } from '../data/civilizations';
import { BUILDING_STATS } from '../data/unitsAndBuildings';
import { BuildingEntity, ResourceNode, UnitEntity } from '../types';
import { GameEngine } from './gameEngine';
import { SpriteBank } from './spriteLoader';

export const TILE_W = 72;
export const TILE_H = 36;

export interface Camera {
  x: number;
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
  public sprites: SpriteBank;

  // Offscreen smooth Fog-of-War & cached Minimap Terrain canvases for 60fps on 140x140 giant maps!
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private fogImgData: ImageData | null = null;
  private lastFogVersion = -1;

  private miniTerrainCanvas: HTMLCanvasElement;
  private miniTerrainCtx: CanvasRenderingContext2D;
  private lastMiniFogVersion = -1;

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.minimapCanvas = minimapCanvas;
    this.mctx = minimapCanvas.getContext('2d')!;
    this.sprites = new SpriteBank(this.ctx);

    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = 64;
    this.fogCanvas.height = 64;
    this.fogCtx = this.fogCanvas.getContext('2d')!;

    this.miniTerrainCanvas = document.createElement('canvas');
    this.miniTerrainCanvas.width = minimapCanvas.width;
    this.miniTerrainCanvas.height = minimapCanvas.height;
    this.miniTerrainCtx = this.miniTerrainCanvas.getContext('2d')!;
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

    // Deep AoE2 unexplored map void
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    const tl = this.screenToWorld(0, 0, cam);
    const tr = this.screenToWorld(W, 0, cam);
    const bl = this.screenToWorld(0, H, cam);
    const br = this.screenToWorld(W, H, cam);

    const minX = Math.max(0, Math.floor(Math.min(tl.wx, tr.wx, bl.wx, br.wx)) - 3);
    const maxX = Math.min(engine.mapSize - 1, Math.ceil(Math.max(tl.wx, tr.wx, bl.wx, br.wx)) + 3);
    const minY = Math.max(0, Math.floor(Math.min(tl.wy, tr.wy, bl.wy, br.wy)) - 3);
    const maxY = Math.min(engine.mapSize - 1, Math.ceil(Math.max(tl.wy, tr.wy, bl.wy, br.wy)) + 3);

    // 1. Seamless Continuous AoE2 Meadow Grass clipped to the diamond world map (ZERO tile gridlines!)
    const N = engine.mapSize;
    const topC = this.worldToIso(0, 0);
    const rightC = this.worldToIso(N, 0);
    const botC = this.worldToIso(N, N);
    const leftC = this.worldToIso(0, N);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(topC.ix, topC.iy);
    ctx.lineTo(rightC.ix, rightC.iy);
    ctx.lineTo(botC.ix, botC.iy);
    ctx.lineTo(leftC.ix, leftC.iy);
    ctx.closePath();
    ctx.clip();

    if (this.sprites.grassPattern) {
      ctx.fillStyle = this.sprites.grassPattern;
      const viewW = W / cam.zoom + 120;
      const viewH = H / cam.zoom + 120;
      ctx.fillRect(cam.x - viewW / 2, cam.y - viewH / 2, viewW, viewH);
    } else {
      ctx.fillStyle = '#536e38';
      ctx.fillRect(leftC.ix, topC.iy, rightC.ix - leftC.ix, botC.iy - topC.iy);
    }

    // 2. Organic Blended Terrain Features (Dirt Plazas, Sandbanks, Shimmering River, Stone Bridges)
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const fogVal = engine.fog[y * N + x];
        if (fogVal === 0) continue;
        const t = engine.terrain[y][x];
        if (t === 'grass') continue;

        const { ix, iy } = this.worldToIso(x + 0.5, y + 0.5);
        if (t === 'dirt') {
          const g = ctx.createRadialGradient(ix, iy, 4, ix, iy, TILE_W * 0.72);
          g.addColorStop(0, 'rgba(138, 114, 76, 0.72)');
          g.addColorStop(0.65, 'rgba(128, 106, 70, 0.42)');
          g.addColorStop(1, 'rgba(128, 106, 70, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(ix, iy, TILE_W * 0.72, TILE_H * 0.78, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (t === 'sand') {
          const g = ctx.createRadialGradient(ix, iy, 4, ix, iy, TILE_W * 0.72);
          g.addColorStop(0, 'rgba(196, 174, 128, 0.78)');
          g.addColorStop(0.7, 'rgba(182, 160, 112, 0.4)');
          g.addColorStop(1, 'rgba(182, 160, 112, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(ix, iy, TILE_W * 0.72, TILE_H * 0.75, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (t === 'water') {
          const wave = Math.sin(engine.elapsed * 2.0 + x * 0.8 + y * 0.6) * 5;
          const g = ctx.createRadialGradient(ix, iy, 6, ix, iy, TILE_W * 0.78);
          g.addColorStop(0, `rgba(${26 + wave}, ${74 + wave}, ${106 + wave}, 0.96)`);
          g.addColorStop(0.75, `rgba(${22 + wave}, ${64 + wave}, ${94 + wave}, 0.88)`);
          g.addColorStop(1, 'rgba(30, 74, 102, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(ix, iy, TILE_W * 0.78, TILE_H * 0.85, 0, 0, Math.PI * 2);
          ctx.fill();

          // Subtle AoE2 sunlit water ripple
          if (Math.sin(engine.elapsed * 2.5 + x * 1.7 + y) > 0.65) {
            ctx.strokeStyle = 'rgba(200, 236, 250, 0.36)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(ix - 10, iy);
            ctx.quadraticCurveTo(ix, iy - 2.5, ix + 10, iy);
            ctx.stroke();
          }
        } else if (t === 'bridge') {
          const p = this.worldToIso(x, y);
          ctx.beginPath();
          ctx.moveTo(p.ix, p.iy);
          ctx.lineTo(p.ix + TILE_W / 2, p.iy + TILE_H / 2);
          ctx.lineTo(p.ix, p.iy + TILE_H);
          ctx.lineTo(p.ix - TILE_W / 2, p.iy + TILE_H / 2);
          ctx.closePath();
          ctx.fillStyle = '#8d7b62';
          ctx.fill();
          ctx.strokeStyle = 'rgba(54, 42, 28, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
    }

    // 3. Move/Attack click marker
    if (engine.moveMarker) {
      const m = engine.moveMarker;
      const { ix, iy } = this.worldToIso(m.x, m.y);
      const r = (1 - m.timer / 0.8) * 26 + 6;
      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = Math.max(0, m.timer / 0.8);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(ix, iy + TILE_H / 2, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Depth-Sorted World Entities (Trees, Mines, Buildings, Units)
    type DrawItem = { depth: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const r of engine.resources) {
      if (r.tx < minX - 2 || r.tx > maxX + 2 || r.ty < minY - 2 || r.ty > maxY + 2) continue;
      const fogVal = engine.fog[r.ty * N + r.tx];
      if (fogVal === 0) continue;
      drawList.push({
        depth: r.tx + r.ty + 0.5,
        draw: () => this.drawResource(ctx, r, fogVal === 1, engine.elapsed),
      });
    }

    for (const b of engine.buildings) {
      const cx = Math.min(N - 1, Math.max(0, Math.floor(b.tx + b.size / 2)));
      const cy = Math.min(N - 1, Math.max(0, Math.floor(b.ty + b.size / 2)));
      if (b.tx + b.size < minX - 3 || b.tx > maxX + 3 || b.ty + b.size < minY - 3 || b.ty > maxY + 3) continue;
      const fogVal = engine.fog[cy * N + cx];
      if (fogVal === 0 && b.playerId !== 0) continue;
      drawList.push({
        depth: b.tx + b.ty + b.size,
        draw: () => this.drawBuilding(ctx, b, fogVal === 1, engine.elapsed),
      });
    }

    for (const u of engine.units) {
      if (u.x < minX - 2 || u.x > maxX + 2 || u.y < minY - 2 || u.y > maxY + 2) continue;
      const fx = Math.min(N - 1, Math.max(0, Math.floor(u.x)));
      const fy = Math.min(N - 1, Math.max(0, Math.floor(u.y)));
      const fogVal = engine.fog[fy * N + fx];
      if (u.playerId !== 0 && fogVal < 2) continue;
      drawList.push({
        depth: u.x + u.y + 0.45,
        draw: () => this.drawUnit(ctx, u, engine.elapsed),
      });
    }

    drawList.sort((a, b) => a.depth - b.depth);
    for (const item of drawList) item.draw();

    // 5. Projectiles (Parabolic AoE2 Arrows & Flaming Mangonel Boulders)
    for (const p of engine.projectiles) {
      const { ix, iy } = this.worldToIso(p.x, p.y);
      const totalD = Math.max(0.1, Math.hypot(p.targetX - p.startX, p.targetY - p.startY));
      const remD = Math.hypot(p.targetX - p.x, p.targetY - p.y);
      const frac = 1 - Math.min(1, remD / totalD);
      const arcH = Math.sin(frac * Math.PI) * (p.style === 'boulder' ? 46 : 22);

      ctx.save();
      if (p.style === 'boulder') {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(ix, iy - 10 - arcH, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#44403c';
        ctx.beginPath();
        ctx.arc(ix, iy - 10 - arcH, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.style === 'orb') {
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(ix, iy - 16 - arcH * 0.5, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const dx = p.targetX - p.startX;
        const dy = p.targetY - p.startY;
        const isoDx = (dx - dy) * (TILE_W / 2);
        const isoDy = (dx + dy) * (TILE_H / 2);
        const ang = Math.atan2(isoDy, isoDx);
        ctx.translate(ix, iy - 14 - arcH);
        ctx.rotate(ang);
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(8, 0);
        ctx.stroke();
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(-9, -1.8, 3, 3.6);
      }
      ctx.restore();
    }

    // 6. Particles, Curved Sword Slash Arcs & Skill Shockwaves
    for (const pt of engine.particles) {
      const { ix, iy } = this.worldToIso(pt.x, pt.y);
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.slashAngle !== undefined) {
        ctx.translate(ix, iy - 16);
        ctx.rotate(pt.slashAngle);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3.5 * alpha + 1;
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, -0.95, 0.95);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6 * alpha;
        ctx.beginPath();
        ctx.arc(0, 0, pt.size - 2, -0.8, 0.8);
        ctx.stroke();
      } else if (pt.ring && pt.ringMaxRadius) {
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

    // 6b. Subtle Real-World City Landmark Cartography Labels (visible once explored)
    for (const lm of engine.landmarks) {
      const lx = Math.min(N - 1, Math.max(0, lm.tx));
      const ly = Math.min(N - 1, Math.max(0, lm.ty));
      if (engine.fog[ly * N + lx] === 0) continue;
      const { ix, iy } = this.worldToIso(lm.tx, lm.ty);
      ctx.save();
      ctx.font = '700 11px Cinzel, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText(lm.name, ix + 1, iy + 1);
      ctx.fillStyle = 'rgba(245, 224, 168, 0.65)';
      ctx.fillText(lm.name, ix, iy);
      ctx.restore();
    }

    // 7. Smooth Feathered AoE2 Fog of War Shroud (Soft bilinear edges, ZERO jagged diamond steps!)
    this.drawSmoothFogOfWar(ctx, engine);

    // 8. Floating Combat / Resource Numbers (drawn above fog)
    for (const ft of engine.floatingTexts) {
      const { ix, iy } = this.worldToIso(ft.x, ft.y);
      const alpha = Math.min(1, ft.life / (ft.maxLife * 0.6));
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = ft.bold ? '700 13px Cinzel, serif' : '600 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(ft.text, ix + 1, iy - ft.z * 16 + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ix, iy - ft.z * 16);
      ctx.restore();
    }

    // 9. Building Placement Preview
    if (engine.pendingBuildKind && hoverWorld) {
      const kind = engine.pendingBuildKind;
      const st = BUILDING_STATS[kind];
      const tx = Math.floor(hoverWorld.wx - st.size / 2);
      const ty = Math.floor(hoverWorld.wy - st.size / 2);
      const ok = engine.canPlaceBuilding(kind, tx, ty);
      for (let dy = 0; dy < st.size; dy++) {
        for (let dx = 0; dx < st.size; dx++) {
          const p = this.worldToIso(tx + dx, ty + dy);
          ctx.beginPath();
          ctx.moveTo(p.ix, p.iy);
          ctx.lineTo(p.ix + TILE_W / 2, p.iy + TILE_H / 2);
          ctx.lineTo(p.ix, p.iy + TILE_H);
          ctx.lineTo(p.ix - TILE_W / 2, p.iy + TILE_H / 2);
          ctx.closePath();
          ctx.fillStyle = ok ? 'rgba(74, 222, 128, 0.3)' : 'rgba(239, 68, 68, 0.38)';
          ctx.fill();
          ctx.strokeStyle = ok ? '#4ade80' : '#ef4444';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
      const sp = this.sprites.getBuildingSprite(kind);
      if (sp) {
        const center = this.worldToIso(tx + st.size / 2, ty + st.size / 2);
        const w = st.size * 76;
        const h = w * (sp.height / sp.width);
        ctx.save();
        ctx.globalAlpha = 0.65;
        ctx.drawImage(sp, center.ix - w / 2, center.iy + TILE_H / 2 - h * 0.72, w, h);
        ctx.restore();
      }
    }

    ctx.restore(); // end map clip
    ctx.restore(); // end camera transform

    // 10. Drag Selection Box (Classic AoE2 crisp white-green marquee)
    if (selBox.active) {
      const rx = Math.min(selBox.startX, selBox.endX);
      const ry = Math.min(selBox.startY, selBox.endY);
      const rw = Math.abs(selBox.endX - selBox.startX);
      const rh = Math.abs(selBox.endY - selBox.startY);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.4;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    this.renderMinimap(engine, cam);
  }

  private drawSmoothFogOfWar(ctx: CanvasRenderingContext2D, engine: GameEngine) {
    const N = engine.mapSize;
    if (this.fogCanvas.width !== N || this.fogCanvas.height !== N) {
      this.fogCanvas.width = N;
      this.fogCanvas.height = N;
      this.fogImgData = this.fogCtx.createImageData(N, N);
      this.lastFogVersion = -1;
    }
    if (this.lastFogVersion !== engine.fogVersion && this.fogImgData) {
      this.lastFogVersion = engine.fogVersion;
      const data = this.fogImgData.data;
      for (let i = 0; i < N * N; i++) {
        const fv = engine.fog[i];
        const idx = i * 4;
        data[idx] = 4;
        data[idx + 1] = 6;
        data[idx + 2] = 9;
        data[idx + 3] = fv === 0 ? 255 : fv === 1 ? 128 : 0;
      }
      this.fogCtx.putImageData(this.fogImgData, 0, 0);
    }

    // Transform the N×N fog texture directly into isometric world space with smooth bilinear filtering!
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.transform(TILE_W / 2, TILE_H / 2, -TILE_W / 2, TILE_H / 2, 0, 0);
    ctx.drawImage(this.fogCanvas, 0, 0, N, N);
    ctx.restore();
  }

  private drawResource(ctx: CanvasRenderingContext2D, r: ResourceNode, dimmed: boolean, elapsed: number) {
    const { ix, iy } = this.worldToIso(r.tx + 0.5, r.ty + 0.5);
    const sp = this.sprites.getResourceSprite(r.type, r.variant);
    const sway = r.type === 'code' ? Math.sin(elapsed * 1.2 + r.tx * 0.9) * 1.1 : 0;

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.72;

    // Realistic AoE2 cast ground shadow (sun from top-left -> shadow to bottom-right)
    ctx.fillStyle = 'rgba(8, 12, 6, 0.36)';
    ctx.beginPath();
    if (r.type === 'code') {
      ctx.ellipse(ix + 12, iy + 2, 28, 13, 0.08, 0, Math.PI * 2);
    } else {
      ctx.ellipse(ix + 6, iy + 4, 24, 11, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    if (sp) {
      const targetW = r.type === 'code' ? 92 : r.type === 'hype' ? 56 : 70;
      const targetH = targetW * (sp.height / sp.width);
      const anchorY = r.type === 'code' ? iy + 12 - targetH : iy + 14 - targetH;
      ctx.drawImage(sp, ix - targetW / 2 + sway, anchorY, targetW, targetH);
    }
    ctx.restore();
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: BuildingEntity, dimmed: boolean, elapsed: number) {
    const civ = CIVILIZATIONS[b.civId];
    const center = this.worldToIso(b.tx + b.size / 2, b.ty + b.size / 2);
    const cx = center.ix;
    const cy = center.iy + TILE_H / 2;

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.78;

    // Selection diamond (classic AoE2 crisp white/green ground outline)
    if (b.selected) {
      const rw = b.size * (TILE_W / 2) * 0.98;
      const rh = b.size * (TILE_H / 2) * 0.98;
      ctx.beginPath();
      ctx.moveTo(cx, cy - rh);
      ctx.lineTo(cx + rw, cy);
      ctx.lineTo(cx, cy + rh);
      ctx.lineTo(cx - rw, cy);
      ctx.closePath();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (b.kind === 'farm') {
      // Classic AoE2 Golden Wheat Farm Square
      const rw = b.size * (TILE_W / 2) * 0.94;
      const rh = b.size * (TILE_H / 2) * 0.94;
      ctx.beginPath();
      ctx.moveTo(cx, cy - rh);
      ctx.lineTo(cx + rw, cy);
      ctx.lineTo(cx, cy + rh);
      ctx.lineTo(cx - rw, cy);
      ctx.closePath();
      ctx.fillStyle = '#5c4324';
      ctx.fill();
      ctx.strokeStyle = '#3d2b15';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      for (let i = -4; i <= 4; i++) {
        ctx.strokeStyle = i % 2 === 0 ? '#c99732' : '#9c7120';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - rw * 0.45 + i * 6, cy - rh * 0.45 + i * 3);
        ctx.lineTo(cx + rw * 0.45 + i * 6, cy + rh * 0.45 + i * 3);
        ctx.stroke();
      }
    } else {
      // Ground cast shadow
      const sw = b.size * 34;
      ctx.fillStyle = 'rgba(8, 10, 8, 0.38)';
      ctx.beginPath();
      ctx.ellipse(cx + 14, cy + 8, sw, sw * 0.46, 0.05, 0, Math.PI * 2);
      ctx.fill();

      const sp = this.sprites.getBuildingSprite(b.kind);
      if (sp) {
        const w =
          b.kind === 'castle' || b.kind === 'wonder'
            ? 258
            : b.kind === 'hq'
              ? 236
              : b.kind === 'tower'
                ? 104
                : b.kind === 'node'
                  ? 136
                  : 204;
        const h = w * (sp.height / sp.width);
        const dstX = cx - w / 2;
        const dstY = cy + b.size * 12 - h;

        if (!b.built) {
          const vis = Math.max(0.25, b.buildProgress);
          const sy = sp.height * (1 - vis);
          const sh = sp.height * vis;
          const dh = h * vis;
          ctx.drawImage(sp, 0, sy, sp.width, sh, dstX, dstY + h - dh, w, dh);
          // Wooden scaffolding
          ctx.strokeStyle = '#8b5e34';
          ctx.lineWidth = 2;
          ctx.strokeRect(cx - 32, cy - 24, 64, 34);
          // Build progress bar
          ctx.fillStyle = 'rgba(0,0,0,0.8)';
          ctx.fillRect(cx - 28, cy - 42, 56, 5);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(cx - 27, cy - 41, 54 * b.buildProgress, 3);
        } else {
          ctx.drawImage(sp, dstX, dstY, w, h);
        }

        // Civilization Heraldic Flag on top of building so each chain is unmistakable!
        if (b.built) {
          const fx = cx + (b.kind === 'tower' ? 12 : 34);
          const fy = dstY + (b.kind === 'tower' ? 18 : 26);
          const wave = Math.sin(elapsed * 4 + b.id) * 2;
          ctx.strokeStyle = '#d4af37';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(fx, fy + 22);
          ctx.lineTo(fx, fy);
          ctx.stroke();

          ctx.fillStyle = civ.primaryColor;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + 22, fy + 4 + wave);
          ctx.lineTo(fx + 17, fy + 10 + wave * 0.5);
          ctx.lineTo(fx + 22, fy + 15 + wave);
          ctx.lineTo(fx, fy + 14);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.65)';
          ctx.lineWidth = 0.8;
          ctx.stroke();

          ctx.fillStyle = '#fff';
          ctx.font = 'bold 9.5px Cinzel, serif';
          ctx.textAlign = 'center';
          ctx.fillText(civ.emblem, fx + 9, fy + 11 + wave * 0.3);
        }
      }
    }

    // Classic AoE2 Health Bar (green over red background)
    if (b.selected || b.hp < b.maxHp) {
      const bw = 62;
      const ratio = Math.max(0, b.hp / b.maxHp);
      const by = cy - (b.kind === 'castle' ? 132 : b.kind === 'hq' ? 116 : 86);
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(cx - bw / 2, by, bw, 5);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(cx - bw / 2, by, bw * ratio, 5);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - bw / 2, by, bw, 5);
    }

    // Rally Flag when selected
    if (b.selected && b.playerId === 0) {
      const rPos = this.worldToIso(b.rallyX, b.rallyY);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rPos.ix, rPos.iy + TILE_H / 2);
      ctx.lineTo(rPos.ix, rPos.iy + TILE_H / 2 - 20);
      ctx.stroke();
      ctx.fillStyle = civ.primaryColor;
      ctx.beginPath();
      ctx.moveTo(rPos.ix, rPos.iy + TILE_H / 2 - 20);
      ctx.lineTo(rPos.ix + 13, rPos.iy + TILE_H / 2 - 15);
      ctx.lineTo(rPos.ix, rPos.iy + TILE_H / 2 - 10);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: UnitEntity, elapsed: number) {
    const civ = CIVILIZATIONS[u.civId];
    const { ix, iy } = this.worldToIso(u.x + u.lungeX, u.y + u.lungeY);
    const cy = iy + TILE_H / 2;
    const speedMag = Math.hypot(u.vx, u.vy);
    const isMoving = speedMag > 0.35;
    const strideWave = Math.sin(u.animPhase);
    const bob = isMoving ? Math.abs(strideWave) * (u.kind === 'raider' ? 4.4 : 3.2) : 0;
    const flip = Math.cos(u.smoothFacing) < 0 ? -1 : 1;

    // Organic squash-and-stretch + natural rhythmic walk lean + idle breathing!
    const breath = Math.sin(elapsed * 2.4 + u.id * 1.7) * 0.022;
    const walkLean = isMoving ? strideWave * (u.kind === 'raider' ? 0.095 : 0.07) : Math.sin(elapsed * 1.5 + u.id) * 0.015;
    const squashX = isMoving ? 1 + Math.abs(strideWave) * 0.045 : 1 - breath * 0.6;
    const squashY = isMoving ? 1 - Math.abs(strideWave) * 0.04 : 1 + breath;
    const attackSwing = u.attackAnim > 0 ? Math.sin(u.attackAnim * Math.PI) * 0.24 : 0;
    const gatherLean = (u.state === 'gather' || u.state === 'build') && !isMoving
      ? Math.sin(elapsed * 9 + u.id) * 0.14
      : 0;

    ctx.save();
    ctx.translate(ix, cy);

    // Subtle Civ-colored base ring so you instantly read army allegiances like AoE2 player colors
    ctx.strokeStyle = civ.primaryColor;
    ctx.globalAlpha = u.selected ? 0.95 : 0.65;
    ctx.lineWidth = u.selected ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 1, u.isHero ? 16 : 12, u.isHero ? 8 : 6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Classic AoE2 crisp white selection circle
    if (u.selected) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 1, u.isHero ? 19 : 15, u.isHero ? 9.5 : 7.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hero subtle golden halo
    if (u.isHero) {
      ctx.fillStyle = 'rgba(245, 197, 66, 0.22)';
      ctx.beginPath();
      ctx.ellipse(0, 1, 17, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cast ground shadow (scales dynamically with jump/stride height!)
    const shadowScale = Math.max(0.78, 1 - bob * 0.04);
    ctx.fillStyle = 'rgba(8, 10, 6, 0.42)';
    ctx.beginPath();
    ctx.ellipse(4, 2, (u.kind === 'raider' || u.kind === 'catapult' ? 16 : 11) * shadowScale, 5.5 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Draw pre-rendered AoE2 realistic sprite with fluid secondary motion!
    const sp = this.sprites.getUnitSprite(u.kind);
    ctx.save();
    ctx.translate(0, -bob);
    ctx.scale(flip * squashX, squashY);
    ctx.rotate(walkLean + attackSwing + gatherLean);

    if (sp) {
      const targetH =
        u.isHero
          ? 64
          : u.kind === 'raider'
            ? 62
            : u.kind === 'catapult'
              ? 64
              : u.kind === 'unique'
                ? 56
                : 48;
      const targetW = targetH * (sp.width / sp.height);
      if (u.hitFlash > 0.2) {
        ctx.filter = `brightness(${1 + u.hitFlash * 0.9})`;
      }
      ctx.drawImage(sp, -targetW / 2, -targetH + 4, targetW, targetH);
      ctx.filter = 'none';
    }
    ctx.restore();

    // Buff / Frozen visual indicator
    if (u.buffs.invuln) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -24, 18, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.buffs.frozen || u.stunTimer > 0) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.beginPath();
      ctx.arc(0, -22, 16, 0, Math.PI * 2);
      ctx.fill();
    }

    // Classic AoE2 Health Bar (ONLY when selected, damaged, or Hero — keeps battlefield clean!)
    const barY = u.isHero ? -68 : u.kind === 'raider' || u.kind === 'catapult' ? -64 : -54;
    if (u.selected || u.isHero || u.hp < u.maxHp) {
      const bw = u.isHero ? 36 : 26;
      const ratio = Math.max(0, u.hp / u.maxHp);
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(-bw / 2, barY, bw, 4);
      ctx.fillStyle = u.playerId === 0 ? '#22c55e' : '#ef4444';
      ctx.fillRect(-bw / 2, barY, bw * ratio, 4);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(-bw / 2, barY, bw, 4);
    }

    // Subtle Hero crown/name tag ONLY for Hero (no clutter on regular soldiers!)
    if (u.isHero) {
      ctx.font = '700 10px Cinzel, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(`★ ${u.name}`, 1, barY - 5);
      ctx.fillStyle = '#fde047';
      ctx.fillText(`★ ${u.name}`, 0, barY - 6);
    }

    ctx.restore();
  }

  private renderMinimap(engine: GameEngine, cam: Camera) {
    const mctx = this.mctx;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    const N = engine.mapSize;

    const toMini = (wx: number, wy: number) => ({
      mx: W / 2 + ((wx - wy) / N) * (W * 0.47),
      my: ((wx + wy) / (N * 2)) * (H * 0.94) + H * 0.03,
    });

    // Rebuild cached static terrain minimap ONLY when fog updates (4x/sec instead of 60x/sec!)
    if (this.lastMiniFogVersion !== engine.fogVersion) {
      this.lastMiniFogVersion = engine.fogVersion;
      const tctx = this.miniTerrainCtx;
      tctx.fillStyle = '#05070a';
      tctx.fillRect(0, 0, W, H);
      const step = N > 90 ? 2 : 1;
      for (let y = 0; y < N; y += step) {
        for (let x = 0; x < N; x += step) {
          const fv = engine.fog[y * N + x];
          if (fv === 0) continue;
          const t = engine.terrain[y][x];
          let col = '#4a6b35';
          if (t === 'water') col = '#1d4f73';
          else if (t === 'bridge') col = '#9c8668';
          else if (t === 'dirt') col = '#7a6544';
          else if (t === 'sand') col = '#a89260';
          if (fv === 1) col = '#253121';
          const { mx, my } = toMini(x, y);
          tctx.fillStyle = col;
          tctx.fillRect(mx, my, 2.4, 1.8);
        }
      }
      for (const r of engine.resources) {
        if (r.type !== 'tvl' && r.type !== 'compute') continue;
        if (engine.fog[r.ty * N + r.tx] === 0) continue;
        const { mx, my } = toMini(r.tx, r.ty);
        tctx.fillStyle = r.type === 'tvl' ? '#facc15' : '#d1d5db';
        tctx.fillRect(mx - 1, my - 1, 2.2, 2.2);
      }
    }

    mctx.drawImage(this.miniTerrainCanvas, 0, 0);

    for (const b of engine.buildings) {
      const cx = b.tx + b.size / 2;
      const cy = b.ty + b.size / 2;
      if (b.playerId !== 0 && engine.fog[Math.floor(cy) * N + Math.floor(cx)] === 0) continue;
      const { mx, my } = toMini(cx, cy);
      mctx.fillStyle = CIVILIZATIONS[b.civId].primaryColor;
      mctx.fillRect(mx - 2.5, my - 2.5, 5, 5);
    }

    for (const u of engine.units) {
      const fx = Math.min(N - 1, Math.max(0, Math.floor(u.x)));
      const fy = Math.min(N - 1, Math.max(0, Math.floor(u.y)));
      if (u.playerId !== 0 && engine.fog[fy * N + fx] < 2) continue;
      const { mx, my } = toMini(u.x, u.y);
      mctx.fillStyle = u.isHero ? '#fde047' : u.playerId === 0 ? '#4ade80' : '#ef4444';
      mctx.fillRect(mx - 1.5, my - 1.5, u.isHero ? 4 : 2.6, u.isHero ? 4 : 2.6);
    }

    if (engine.alertPing) {
      const { mx, my } = toMini(engine.alertPing.x, engine.alertPing.y);
      const r = 4 + (Math.sin(engine.elapsed * 12) + 1) * 5;
      mctx.strokeStyle = '#ef4444';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(mx, my, r, 0, Math.PI * 2);
      mctx.stroke();
    }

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
