import { CIVILIZATIONS } from '../data/civilizations';
import { BUILDING_STATS } from '../data/unitsAndBuildings';
import { BuildingEntity, ResourceNode, UnitEntity } from '../types';
import { MuseumArtAtlas } from './artAtlas';
import { GameEngine } from './gameEngine';

export const TILE_W = 64;
export const TILE_H = 32;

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
  public atlas: MuseumArtAtlas;
  private parchmentPat: CanvasPattern | null = null;

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.minimapCanvas = minimapCanvas;
    this.mctx = minimapCanvas.getContext('2d')!;
    this.atlas = new MuseumArtAtlas();
    this.parchmentPat = this.ctx.createPattern(this.atlas.parchmentPattern, 'repeat');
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

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Aged Portolan Vellum Background (World-Space Fog of War!)
    const tl = this.screenToWorld(0, 0, cam);
    const tr = this.screenToWorld(W, 0, cam);
    const bl = this.screenToWorld(0, H, cam);
    const br = this.screenToWorld(W, H, cam);

    const viewW = W / cam.zoom + 64;
    const viewH = H / cam.zoom + 64;
    if (this.parchmentPat) {
      ctx.fillStyle = this.parchmentPat;
      ctx.fillRect(cam.x - viewW / 2, cam.y - viewH / 2, viewW, viewH);
    } else {
      ctx.fillStyle = '#c8b288';
      ctx.fillRect(cam.x - viewW / 2, cam.y - viewH / 2, viewW, viewH);
    }

    const minX = Math.max(0, Math.floor(Math.min(tl.wx, tr.wx, bl.wx, br.wx)) - 3);
    const maxX = Math.min(engine.mapSize - 1, Math.ceil(Math.max(tl.wx, tr.wx, bl.wx, br.wx)) + 3);
    const minY = Math.max(0, Math.floor(Math.min(tl.wy, tr.wy, bl.wy, br.wy)) - 3);
    const maxY = Math.min(engine.mapSize - 1, Math.ceil(Math.max(tl.wy, tr.wy, bl.wy, br.wy)) + 3);

    // 2. Draw Painted Isometric Terrain Tiles
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const fogVal = engine.fog[y * engine.mapSize + x];
        if (fogVal === 0) continue;

        const { ix, iy } = this.worldToIso(x, y);
        const t = engine.terrain[y][x];
        const tileImg = this.atlas.getTerrainTile(t, x, y);
        ctx.drawImage(tileImg, ix - TILE_W / 2 - 1, iy - 1, TILE_W + 2, TILE_H + 2);

        // Animated shimmer glints on river tiles
        if (t === 'water' && fogVal === 2) {
          const glint = Math.sin(engine.elapsed * 2.4 + x * 1.1 + y * 0.8);
          if (glint > 0.55) {
            ctx.strokeStyle = `rgba(220, 245, 255, ${(glint - 0.55) * 0.9})`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(ix - 7, iy + TILE_H * 0.5);
            ctx.quadraticCurveTo(ix, iy + TILE_H * 0.44, ix + 7, iy + TILE_H * 0.5);
            ctx.stroke();
          }
        }

        // Warm sepia shadow over explored-but-unwatched territory
        if (fogVal === 1) {
          ctx.beginPath();
          ctx.moveTo(ix, iy);
          ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2);
          ctx.lineTo(ix, iy + TILE_H);
          ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2);
          ctx.closePath();
          ctx.fillStyle = 'rgba(42, 30, 16, 0.46)';
          ctx.fill();
        }
      }
    }

    // 3. Soft sepia-ink frontier outline where explored map meets Portolan parchment
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (engine.fog[y * engine.mapSize + x] === 0) continue;
        const hasUnexploredNeighbor =
          (x > 0 && engine.fog[y * engine.mapSize + (x - 1)] === 0) ||
          (x < engine.mapSize - 1 && engine.fog[y * engine.mapSize + (x + 1)] === 0) ||
          (y > 0 && engine.fog[(y - 1) * engine.mapSize + x] === 0) ||
          (y < engine.mapSize - 1 && engine.fog[(y + 1) * engine.mapSize + x] === 0);
        if (hasUnexploredNeighbor) {
          const { ix, iy } = this.worldToIso(x, y);
          ctx.fillStyle = 'rgba(182, 152, 102, 0.28)';
          ctx.beginPath();
          ctx.ellipse(ix, iy + TILE_H / 2, TILE_W * 0.46, TILE_H * 0.46, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 4. Move/Attack click marker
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

    // 5. Depth-sorted world objects (Resources, Buildings, Units)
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
      const fogVal =
        engine.fog[
          Math.min(engine.mapSize - 1, Math.max(0, cy)) * engine.mapSize +
            Math.min(engine.mapSize - 1, Math.max(0, cx))
        ];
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
      if (u.playerId !== 0 && fogVal < 2) continue;
      drawList.push({
        depth: u.x + u.y + 0.4,
        draw: () => this.drawUnit(ctx, u, engine.elapsed),
      });
    }

    drawList.sort((a, b) => a.depth - b.depth);
    for (const item of drawList) item.draw();

    // 6. Projectiles with Parabolic Arcs
    for (const p of engine.projectiles) {
      const { ix, iy } = this.worldToIso(p.x, p.y);
      const totalD = Math.max(0.1, Math.hypot(p.targetX - p.startX, p.targetY - p.startY));
      const remD = Math.hypot(p.targetX - p.x, p.targetY - p.y);
      const frac = 1 - Math.min(1, remD / totalD);
      const arcH = Math.sin(frac * Math.PI) * (p.style === 'boulder' ? 42 : 20);

      ctx.save();
      if (p.style === 'boulder') {
        // Flaming siege boulder
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(ix, iy - 10 - arcH, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#57534e';
        ctx.beginPath();
        ctx.arc(ix, iy - 10 - arcH, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.style === 'orb') {
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(ix, iy - 14 - arcH * 0.5, 4.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const dx = p.targetX - p.startX;
        const dy = p.targetY - p.startY;
        const isoDx = (dx - dy) * (TILE_W / 2);
        const isoDy = (dx + dy) * (TILE_H / 2);
        const ang = Math.atan2(isoDy, isoDx);
        ctx.translate(ix, iy - 14 - arcH);
        ctx.rotate(ang);
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(8, 0);
        ctx.stroke();
        // Fletching
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(-9, -2, 3, 4);
      }
      ctx.restore();
    }

    // 7. Particles & Shockwave Rings
    for (const pt of engine.particles) {
      const { ix, iy } = this.worldToIso(pt.x, pt.y);
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.ring && pt.ringMaxRadius) {
        const prog = 1 - alpha;
        const rad = prog * pt.ringMaxRadius * (TILE_W * 0.5);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3.2;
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

    // 8. Floating Combat / Resource Numbers
    for (const ft of engine.floatingTexts) {
      const { ix, iy } = this.worldToIso(ft.x, ft.y);
      const alpha = Math.min(1, ft.life / (ft.maxLife * 0.6));
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = ft.bold ? '700 13px Cinzel, serif' : '600 11.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#140f0a';
      ctx.fillText(ft.text, ix + 1, iy - ft.z * 16 + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ix, iy - ft.z * 16);
      ctx.restore();
    }

    // 9. Building Placement Ghost Preview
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
      // Preview ghost building silhouette
      const center = this.worldToIso(tx + st.size / 2, ty + st.size / 2);
      const sprite = this.atlas.getBuildingSprite(engine.config.playerCiv, kind);
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.drawImage(sprite, center.ix - 80, center.iy + TILE_H / 2 - 116, 160, 150);
      ctx.restore();
    }

    ctx.restore();

    // 10. Subtle Warm Manuscript Edge Vignette
    const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.38, W / 2, H / 2, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(28, 18, 8, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // 11. Drag Selection Box (Burnished Gold-Green Marquee)
    if (selBox.active) {
      const rx = Math.min(selBox.startX, selBox.endX);
      const ry = Math.min(selBox.startY, selBox.endY);
      const rw = Math.abs(selBox.endX - selBox.startX);
      const rh = Math.abs(selBox.endY - selBox.startY);
      ctx.save();
      ctx.fillStyle = 'rgba(230, 194, 110, 0.16)';
      ctx.strokeStyle = '#ffd97d';
      ctx.lineWidth = 1.8;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    this.renderMinimap(engine, cam);
  }

  private drawResource(ctx: CanvasRenderingContext2D, r: ResourceNode, dimmed: boolean, elapsed: number) {
    const { ix, iy } = this.worldToIso(r.tx + 0.5, r.ty + 0.5);
    const sprite = this.atlas.getResourceSprite(r.type, r.variant);
    const sway = r.type === 'code' ? Math.sin(elapsed * 1.4 + r.tx * 0.9) * 1.4 : 0;

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.58;
    ctx.drawImage(sprite, ix - 32 + sway * 0.4, iy - 46, 64, 70);

    // Subtle specular glint on TVL gold ore
    if (r.type === 'tvl' && !dimmed) {
      const pulse = Math.sin(elapsed * 3.2 + r.id * 1.7);
      if (pulse > 0.7) {
        ctx.fillStyle = `rgba(255, 248, 196, ${(pulse - 0.7) * 3})`;
        ctx.beginPath();
        ctx.arc(ix + 4, iy - 2, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: BuildingEntity, dimmed: boolean, elapsed: number) {
    const center = this.worldToIso(b.tx + b.size / 2, b.ty + b.size / 2);
    const cx = center.ix;
    const cy = center.iy + TILE_H / 2;
    const sprite = this.atlas.getBuildingSprite(b.civId, b.kind);

    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.62;

    // Selection diamond in burnished gold-emerald
    if (b.selected) {
      const rw = b.size * (TILE_W / 2) * 0.98;
      const rh = b.size * (TILE_H / 2) * 0.98;
      ctx.beginPath();
      ctx.moveTo(cx, cy - rh);
      ctx.lineTo(cx + rw, cy);
      ctx.lineTo(cx, cy + rh);
      ctx.lineTo(cx - rw, cy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(230, 194, 110, 0.14)';
      ctx.fill();
      ctx.strokeStyle = '#ffd97d';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Draw 2x supersampled architectural sprite (clipped vertically during construction!)
    const drawW = 160;
    const drawH = 150;
    if (!b.built) {
      const visFrac = Math.max(0.24, b.buildProgress);
      const srcY = sprite.height * (1 - visFrac);
      const srcH = sprite.height * visFrac;
      const dstH = drawH * visFrac;
      ctx.drawImage(sprite, 0, srcY, sprite.width, srcH, cx - drawW / 2, cy + 34 - dstH, drawW, dstH);

      // Timber scaffolding frame
      ctx.strokeStyle = '#8c5e34';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 28, cy - 26, 56, 32);
      ctx.beginPath();
      ctx.moveTo(cx - 28, cy - 26);
      ctx.lineTo(cx + 28, cy + 6);
      ctx.moveTo(cx + 28, cy - 26);
      ctx.lineTo(cx - 28, cy + 6);
      ctx.stroke();

      // Construction progress bar
      ctx.fillStyle = 'rgba(16, 12, 8, 0.82)';
      ctx.fillRect(cx - 26, cy - 42, 52, 6);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - 25, cy - 41, 50 * b.buildProgress, 4);
    } else {
      ctx.drawImage(sprite, cx - drawW / 2, cy - 116, drawW, drawH);

      // Wonder shimmering aura
      if (b.kind === 'wonder') {
        const pulse = 18 + Math.sin(elapsed * 2.8) * 4;
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy - 64, pulse, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Health bar
    if (b.selected || b.hp < b.maxHp) {
      const bw = 54;
      const ratio = Math.max(0, b.hp / b.maxHp);
      const by = cy - (b.kind === 'castle' || b.kind === 'wonder' ? 96 : b.kind === 'tower' ? 88 : 74);
      ctx.fillStyle = 'rgba(18, 14, 10, 0.82)';
      ctx.fillRect(cx - bw / 2, by, bw, 6);
      ctx.fillStyle = b.playerId === 0 ? '#4ade80' : '#ef4444';
      ctx.fillRect(cx - bw / 2 + 1, by + 1, (bw - 2) * ratio, 4);
    }

    // Rally Flag when selected
    if (b.selected && b.playerId === 0) {
      const rPos = this.worldToIso(b.rallyX, b.rallyY);
      ctx.strokeStyle = '#ffd97d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rPos.ix, rPos.iy + TILE_H / 2);
      ctx.lineTo(rPos.ix, rPos.iy + TILE_H / 2 - 22);
      ctx.stroke();
      ctx.fillStyle = CIVILIZATIONS[b.civId].primaryColor;
      ctx.beginPath();
      ctx.moveTo(rPos.ix, rPos.iy + TILE_H / 2 - 22);
      ctx.lineTo(rPos.ix + 14, rPos.iy + TILE_H / 2 - 17);
      ctx.lineTo(rPos.ix, rPos.iy + TILE_H / 2 - 11);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffd97d';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: UnitEntity, elapsed: number) {
    const civ = CIVILIZATIONS[u.civId];
    const { ix, iy } = this.worldToIso(u.x, u.y);
    const cy = iy + TILE_H / 2;
    const isMoving = u.state === 'move' || u.state === 'attackMove' || u.state === 'returnRes';
    const stride = isMoving ? Math.sin(u.animPhase) * 3.5 : 0;
    const bob = isMoving ? Math.abs(Math.sin(u.animPhase)) * 2.6 : Math.sin(elapsed * 2.2 + u.id) * 0.5;
    const scale = u.isHero ? 1.38 : u.kind === 'catapult' ? 1.25 : u.kind === 'unique' ? 1.16 : 1.04;
    const flip = Math.cos(u.facing) < 0 ? -1 : 1;

    ctx.save();
    ctx.translate(ix, cy);

    // Gilded Hero Halo on ground
    if (u.isHero) {
      ctx.save();
      ctx.strokeStyle = '#f5c542';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 2, 18, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(245, 197, 66, 0.16)';
      ctx.fill();
      ctx.restore();
    }

    // Selection Ring
    if (u.selected) {
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 2, 14 * scale, 7 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Buff / Frozen Aura
    if (u.buffs.invuln) {
      ctx.strokeStyle = '#ffd97d';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, -13 * scale, 15 * scale, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.buffs.frozen || u.stunTimer > 0) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.42)';
      ctx.beginPath();
      ctx.arc(0, -12 * scale, 13 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft Ground Contact Shadow
    ctx.fillStyle = 'rgba(12, 10, 8, 0.36)';
    ctx.beginPath();
    ctx.ellipse(1, 3, 10 * scale, 4.8 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bob);

    if (u.kind === 'catapult') {
      // Detailed Timber & Iron Siege Onager / Trebuchet
      ctx.save();
      ctx.scale(flip, 1);
      ctx.fillStyle = '#5c3b1e';
      ctx.fillRect(-15, -11, 30, 8);
      ctx.strokeStyle = '#24150a';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(-15, -11, 30, 8);
      // Spoked wooden wheels
      for (const wx of [-9, 9]) {
        ctx.fillStyle = '#3d2511';
        ctx.beginPath();
        ctx.arc(wx, -2, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#a89f91';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      // Timber upright frame & throwing arm
      ctx.strokeStyle = '#7c4d24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-6, -11);
      ctx.lineTo(0, -24);
      ctx.lineTo(6, -11);
      ctx.stroke();
      const armX = u.attackAnim > 0.2 ? 12 : -14;
      ctx.strokeStyle = '#b47432';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(armX, -28);
      ctx.stroke();
      ctx.fillStyle = civ.primaryColor;
      ctx.fillRect(-4, -18, 8, 7);
      ctx.restore();
    } else {
      ctx.save();
      ctx.scale(flip, 1);

      const isMount = u.kind === 'raider';
      if (isMount) {
        // Warhorse with Heraldic Caparison Barding
        ctx.fillStyle = '#5c3a21';
        ctx.beginPath();
        ctx.ellipse(0, -8, 13, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Horse head & neck
        ctx.beginPath();
        ctx.moveTo(8, -11);
        ctx.lineTo(15, -18);
        ctx.lineTo(18, -14);
        ctx.lineTo(11, -7);
        ctx.closePath();
        ctx.fill();
        // Animated horse legs
        ctx.strokeStyle = '#3d2514';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-7, -3);
        ctx.lineTo(-8 - stride, 3);
        ctx.moveTo(7, -3);
        ctx.lineTo(8 + stride, 3);
        ctx.stroke();
        // Heraldic cloth barding in Civ color
        ctx.fillStyle = civ.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-9, -11);
        ctx.lineTo(9, -11);
        ctx.lineTo(10, -2);
        ctx.lineTo(-10, -2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        // Striding legs & leather boots
        ctx.strokeStyle = '#302318';
        ctx.lineWidth = 2.4 * scale;
        ctx.beginPath();
        ctx.moveTo(-2.5 * scale, -6 * scale);
        ctx.lineTo((-3 - stride * 0.6) * scale, 2);
        ctx.moveTo(2.5 * scale, -6 * scale);
        ctx.lineTo((3 + stride * 0.6) * scale, 2);
        ctx.stroke();
      }

      const bodyY = isMount ? -16 : -10 * scale;

      // Flowing Mantle / Cloak behind Hero & Elite units
      if (u.isHero || u.kind === 'unique' || u.kind === 'auditor') {
        const flutter = Math.sin(elapsed * 5 + u.id) * 2.5;
        ctx.fillStyle = u.isHero ? '#991b1b' : civ.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-4 * scale, bodyY - 7 * scale);
        ctx.lineTo((-11 - flutter) * scale, bodyY + 6 * scale);
        ctx.lineTo(-2 * scale, bodyY + 5 * scale);
        ctx.closePath();
        ctx.fill();
      }

      // Painted Tunic / Plate Cuirass
      ctx.fillStyle = u.kind === 'knight' ? '#94a3b8' : civ.primaryColor;
      ctx.beginPath();
      ctx.roundRect(-5.5 * scale, bodyY - 8 * scale, 11 * scale, 13 * scale, 3);
      ctx.fill();
      ctx.strokeStyle = '#1c1712';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Civ Tabard Sash over armor
      if (u.kind === 'knight') {
        ctx.fillStyle = civ.primaryColor;
        ctx.fillRect(-3.5 * scale, bodyY - 7 * scale, 7 * scale, 11 * scale);
      }

      // Head
      ctx.fillStyle = '#ebcaa4';
      ctx.beginPath();
      ctx.arc(0, bodyY - 11.5 * scale, 4.4 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4a321b';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Historical Headgear
      if (u.isHero) {
        // Burnished Gold Crown
        ctx.fillStyle = '#f5c542';
        ctx.beginPath();
        ctx.moveTo(-5 * scale, bodyY - 14 * scale);
        ctx.lineTo(-4 * scale, bodyY - 20 * scale);
        ctx.lineTo(0, bodyY - 16.5 * scale);
        ctx.lineTo(4 * scale, bodyY - 20 * scale);
        ctx.lineTo(5 * scale, bodyY - 14 * scale);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#5c3c08';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      } else if (u.kind === 'knight' || u.kind === 'unique' || u.kind === 'raider') {
        // Steel Sallet Helm with Feather Plume
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(0, bodyY - 12.5 * scale, 4.8 * scale, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.stroke();
        // Plume
        ctx.strokeStyle = civ.accentColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, bodyY - 17 * scale);
        ctx.quadraticCurveTo(-5 * scale, bodyY - 21 * scale, -7 * scale, bodyY - 15 * scale);
        ctx.stroke();
      } else if (u.kind === 'auditor') {
        // Illuminated Purple Mitre / Hood
        ctx.fillStyle = '#6d28d9';
        ctx.beginPath();
        ctx.moveTo(-5.5, bodyY - 13);
        ctx.lineTo(0, bodyY - 23);
        ctx.lineTo(5.5, bodyY - 13);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Heraldic Kite Shield (Melee & Hero)
      if (u.kind === 'knight' || u.kind === 'raider' || u.isHero) {
        ctx.fillStyle = civ.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-7.5 * scale, bodyY - 6 * scale);
        ctx.lineTo(-2 * scale, bodyY - 6 * scale);
        ctx.lineTo(-2 * scale, bodyY + 1 * scale);
        ctx.lineTo(-4.75 * scale, bodyY + 5 * scale);
        ctx.lineTo(-7.5 * scale, bodyY + 1 * scale);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Weapon / Bow / Staff with Attack Swing
      const swing = u.attackAnim > 0 ? Math.sin(u.attackAnim * Math.PI) * 10 : 0;
      if (u.kind === 'shill') {
        // Longbow arc
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(6 * scale, bodyY - 3 * scale, 7 * scale, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
      } else if (u.kind === 'auditor') {
        // Golden Crozier Staff
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(6, bodyY + 5);
        ctx.lineTo(6, bodyY - 18);
        ctx.stroke();
        ctx.fillStyle = '#e879f9';
        ctx.beginPath();
        ctx.arc(6, bodyY - 19, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Steel Broadsword / Lance / Pickaxe
        ctx.strokeStyle = u.isHero ? '#fef08a' : '#e2e8f0';
        ctx.lineWidth = u.isHero ? 2.6 : 1.9;
        ctx.beginPath();
        ctx.moveTo(5 * scale, bodyY - 2 * scale);
        ctx.lineTo((12 + swing) * scale, (bodyY - 11 - swing * 0.35) * scale);
        ctx.stroke();
      }

      // Resource Satchel for Dev
      if (u.kind === 'dev' && u.carryAmount > 0) {
        ctx.fillStyle = u.carryType === 'tvl' ? '#f5c542' : u.carryType === 'code' ? '#4ade80' : '#f43f5e';
        ctx.beginPath();
        ctx.arc(-6.5, bodyY - 2, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1f160d';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      ctx.restore();
    }

    // Illuminated Overhead Nameplate for Heroes & Selected Characters
    if (u.isHero || u.selected) {
      const topY = -30 * scale - (u.kind === 'raider' ? 6 : 0);
      ctx.font = u.isHero ? '700 10.5px Cinzel, serif' : '600 9.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      const label = u.isHero ? `★ ${u.name} · FS ${u.fightScore}` : `${u.name} (Lv.${u.level})`;
      const tw = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(20, 15, 10, 0.84)';
      ctx.fillRect(-tw / 2, topY - 16, tw, 14);
      ctx.strokeStyle = u.isHero ? '#d4af37' : 'rgba(212,175,55,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-tw / 2, topY - 16, tw, 14);
      ctx.fillStyle = u.isHero ? '#ffd97d' : u.playerId === 0 ? '#f1ece0' : '#fca5a5';
      ctx.fillText(label, 0, topY - 5.5);
    }

    // Health bar
    if (u.selected || u.isHero || u.hp < u.maxHp) {
      const bw = u.isHero ? 38 : 26;
      const by = -25 * scale - (u.kind === 'raider' ? 6 : 0);
      ctx.fillStyle = 'rgba(18, 12, 8, 0.82)';
      ctx.fillRect(-bw / 2, by, bw, 4.8);
      const ratio = Math.max(0, u.hp / u.maxHp);
      ctx.fillStyle = u.playerId === 0 ? '#4ade80' : '#ef4444';
      ctx.fillRect(-bw / 2 + 0.8, by + 0.8, (bw - 1.6) * ratio, 3.2);
    }

    ctx.restore();
  }

  private renderMinimap(engine: GameEngine, cam: Camera) {
    const mctx = this.mctx;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;

    // Antique Portolan Vellum Minimap base!
    mctx.fillStyle = '#c5ae82';
    mctx.fillRect(0, 0, W, H);

    // Subtle Portolan compass rhumb lines on minimap
    mctx.strokeStyle = 'rgba(92, 64, 34, 0.18)';
    mctx.lineWidth = 0.7;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      mctx.beginPath();
      mctx.moveTo(W / 2, H / 2);
      mctx.lineTo(W / 2 + Math.cos(a) * W, H / 2 + Math.sin(a) * H);
      mctx.stroke();
    }

    const N = engine.mapSize;
    const toMini = (wx: number, wy: number) => ({
      mx: W / 2 + ((wx - wy) / N) * (W * 0.47),
      my: ((wx + wy) / (N * 2)) * (H * 0.94) + H * 0.03,
    });

    for (let y = 0; y < N; y += 1) {
      for (let x = 0; x < N; x += 1) {
        const fv = engine.fog[y * N + x];
        if (fv === 0) continue;
        const t = engine.terrain[y][x];
        let col = '#4f7339';
        if (t === 'water') col = '#1f5370';
        else if (t === 'bridge') col = '#8c7a62';
        else if (t === 'dirt') col = '#8a724d';
        else if (t === 'sand') col = '#bfa573';
        if (fv === 1) col = '#665b44';

        const { mx, my } = toMini(x, y);
        mctx.fillStyle = col;
        mctx.fillRect(mx, my, 3.2, 2.2);
      }
    }

    for (const r of engine.resources) {
      if (r.type !== 'tvl' && r.type !== 'compute') continue;
      if (engine.fog[r.ty * N + r.tx] === 0) continue;
      const { mx, my } = toMini(r.tx, r.ty);
      mctx.fillStyle = r.type === 'tvl' ? '#f5c542' : '#d1d5db';
      mctx.fillRect(mx - 1, my - 1, 2.5, 2.5);
    }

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
      mctx.fillStyle = u.isHero ? '#fef08a' : u.playerId === 0 ? '#4ade80' : '#ef4444';
      mctx.fillRect(mx - 1.5, my - 1.5, u.isHero ? 4 : 2.6, u.isHero ? 4 : 2.6);
    }

    if (engine.alertPing) {
      const { mx, my } = toMini(engine.alertPing.x, engine.alertPing.y);
      const r = 4 + (Math.sin(engine.elapsed * 12) + 1) * 5;
      mctx.strokeStyle = '#dc2626';
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(mx, my, r, 0, Math.PI * 2);
      mctx.stroke();
    }

    const centerW = this.screenToWorld(this.canvas.width / 2, this.canvas.height / 2, cam);
    const cm = toMini(centerW.wx, centerW.wy);
    const vw = (this.canvas.width / cam.zoom / (N * TILE_W)) * W * 1.1;
    const vh = (this.canvas.height / cam.zoom / (N * TILE_H)) * H * 1.1;
    mctx.strokeStyle = '#24180c';
    mctx.lineWidth = 1.6;
    mctx.strokeRect(cm.mx - vw / 2, cm.my - vh / 2, vw, vh);
    mctx.strokeStyle = '#fef08a';
    mctx.lineWidth = 0.9;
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
