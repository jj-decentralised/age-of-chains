import { CIVILIZATIONS } from '../data/civilizations';
import { BuildingKind, CivId, ResourceType, TileTerrain, UnitKind } from '../types';

// Deterministic fast hash for painterly stippling & masonry texture
function hash2(x: number, y: number, seed = 0): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function shadeHex(hex: string, factor: number): string {
  const h = hex.replace('#', '');
  const r = Math.min(255, Math.max(0, Math.round(parseInt(h.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(h.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(h.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

export class MuseumArtAtlas {
  public parchmentPattern: HTMLCanvasElement;
  public tileCache = new Map<string, HTMLCanvasElement>();
  public resourceCache = new Map<string, HTMLCanvasElement>();
  public buildingCache = new Map<string, HTMLCanvasElement>();
  public portraitCache = new Map<string, string>();

  constructor() {
    this.parchmentPattern = this.buildPortolanParchmentTile();
    this.prebuildTerrainTiles();
    this.prebuildResources();
  }

  // 1. Aged Vellum Portolan Chart Tile (British Museum / Catalan Atlas style)
  private buildPortolanParchmentTile(): HTMLCanvasElement {
    const S = 512;
    const [c, ctx] = makeCanvas(S, S);

    // Warm antique vellum base gradient
    const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 40, S * 0.5, S * 0.5, S * 0.72);
    g.addColorStop(0, '#d7c59e');
    g.addColorStop(0.6, '#cbb589');
    g.addColorStop(1, '#b99f6f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);

    // Subtle calfskin vellum stipple & age mottling
    for (let i = 0; i < 4200; i++) {
      const rx = hash2(i, 1, 7) * S;
      const ry = hash2(i, 2, 7) * S;
      const a = hash2(i, 3, 7) * 0.08;
      ctx.fillStyle = i % 2 === 0 ? `rgba(92, 66, 36, ${a})` : `rgba(255, 248, 224, ${a})`;
      ctx.fillRect(rx, ry, 2, 2);
    }

    // Subtle tea-stain blotches
    for (let i = 0; i < 10; i++) {
      const rx = hash2(i, 11, 3) * S;
      const ry = hash2(i, 12, 3) * S;
      const rad = 40 + hash2(i, 13, 3) * 90;
      const sg = ctx.createRadialGradient(rx, ry, 5, rx, ry, rad);
      sg.addColorStop(0, 'rgba(130, 92, 48, 0.09)');
      sg.addColorStop(1, 'rgba(130, 92, 48, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Portolan Rhumb Lines (16-point loxodromes in vermilion, verdigris & iron-gall sepia)
    const cx = S / 2;
    const cy = S / 2;
    for (let i = 0; i < 16; i++) {
      const ang = (i * Math.PI) / 8;
      ctx.strokeStyle =
        i % 4 === 0
          ? 'rgba(125, 42, 32, 0.22)' // Cardinal vermilion
          : i % 2 === 0
            ? 'rgba(42, 92, 74, 0.18)' // Half-wind verdigris
            : 'rgba(78, 58, 34, 0.14)'; // Iron-gall ink
      ctx.lineWidth = i % 4 === 0 ? 1.1 : 0.7;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * S, cy + Math.sin(ang) * S);
      ctx.stroke();
    }

    // Ornate 16-Point Mariner's Compass Rose
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(72, 48, 24, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      const len = i % 2 === 0 ? 46 : 34;
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(6, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? 'rgba(138, 42, 30, 0.32)' : 'rgba(65, 50, 32, 0.25)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-6, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(218, 178, 92, 0.32)';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Subtle Latin-Crypto Cartographic Legend
    ctx.fillStyle = 'rgba(84, 58, 30, 0.26)';
    ctx.font = 'italic 600 13px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillText('TERRA INCOGNITA · UNINDEXED BLOCKS', cx, cy + 72);

    return c;
  }

  // 2. Painterly Flemish/Limbourg Terrain Tiles (64x32 logical, rendered at 2x: 128x64)
  private prebuildTerrainTiles() {
    const types: TileTerrain[] = ['grass', 'dirt', 'sand', 'bridge', 'water'];
    for (const t of types) {
      for (let v = 0; v < 4; v++) {
        this.tileCache.set(`${t}_${v}`, this.renderTerrainTile(t, v));
      }
    }
  }

  private renderTerrainTile(type: TileTerrain, variant: number): HTMLCanvasElement {
    const W = 132;
    const H = 68;
    const [c, ctx] = makeCanvas(W, H);
    const cx = W / 2;
    const cy = H / 2;

    // Slightly oversized diamond (+2px) to eliminate any hairline seams
    const pathDiamond = () => {
      ctx.beginPath();
      ctx.moveTo(cx, 1);
      ctx.lineTo(W - 1, cy);
      ctx.lineTo(cx, H - 1);
      ctx.lineTo(1, cy);
      ctx.closePath();
    };

    pathDiamond();
    ctx.save();
    ctx.clip();

    if (type === 'grass') {
      // Rich Limbourg-style sunlit olive-emerald meadow
      const g = ctx.createLinearGradient(0, 0, W, H);
      const bases = [
        ['#678649', '#537239', '#496532'],
        ['#6d8b4d', '#58763c', '#4d6835'],
        ['#618045', '#4f6d37', '#45602f'],
        ['#708c4e', '#5a773d', '#4c6734'],
      ][variant];
      g.addColorStop(0, bases[0]);
      g.addColorStop(0.55, bases[1]);
      g.addColorStop(1, bases[2]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Painterly grass tufts & sunlit ochre dabs
      for (let i = 0; i < 65; i++) {
        const px = hash2(i, variant, 11) * W;
        const py = hash2(i, variant, 22) * H;
        const h = 3 + hash2(i, variant, 33) * 4;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(162, 186, 98, 0.42)' : 'rgba(38, 60, 26, 0.34)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (hash2(i, variant, 44) - 0.5) * 3, py - h);
        ctx.stroke();
      }
      // Occasional illuminated-manuscript wildflowers (crimson/gold/lapis dabs)
      if (variant === 1 || variant === 3) {
        for (let f = 0; f < 5; f++) {
          const fx = 28 + hash2(f, variant, 91) * (W - 56);
          const fy = 18 + hash2(f, variant, 92) * (H - 36);
          ctx.fillStyle = f % 2 === 0 ? '#e9c86b' : '#d46a6a';
          ctx.beginPath();
          ctx.arc(fx, fy, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (type === 'dirt') {
      // Warm Roman ochre road & flagstones
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#9c835b');
      g.addColorStop(0.5, '#8a724d');
      g.addColorStop(1, '#77603e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Pebbles & worn cobblestone texture
      for (let i = 0; i < 42; i++) {
        const px = hash2(i, variant, 51) * W;
        const py = hash2(i, variant, 52) * H;
        const rw = 3 + hash2(i, variant, 53) * 6;
        const rh = rw * 0.55;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 198, 156, 0.25)' : 'rgba(66, 48, 28, 0.24)';
        ctx.beginPath();
        ctx.ellipse(px, py, rw, rh, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (type === 'sand') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#cbb280');
      g.addColorStop(1, '#b29763');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 45; i++) {
        const px = hash2(i, variant, 61) * W;
        const py = hash2(i, variant, 62) * H;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,244,214,0.3)' : 'rgba(120,92,48,0.25)';
        ctx.fillRect(px, py, 2.2, 1.6);
      }
    } else if (type === 'bridge') {
      // Medieval masonry stone bridge deck
      ctx.fillStyle = '#8b7d68';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(42, 34, 24, 0.55)';
      ctx.lineWidth = 1.4;
      for (let i = -4; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 16 - 40, cy - 20);
        ctx.lineTo(cx + i * 16 + 40, cy + 20);
        ctx.stroke();
      }
      // Stone curb highlight
      ctx.strokeStyle = 'rgba(235, 222, 196, 0.32)';
      ctx.lineWidth = 2;
      pathDiamond();
      ctx.stroke();
    } else if (type === 'water') {
      // Deep ultramarine & verdigris Renaissance river
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#275b78');
      g.addColorStop(0.5, '#1e4b66');
      g.addColorStop(1, '#173b52');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Subtle painted water ripples
      ctx.strokeStyle = 'rgba(155, 214, 232, 0.25)';
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 6; i++) {
        const rx = 20 + hash2(i, variant, 71) * (W - 40);
        const ry = 14 + hash2(i, variant, 72) * (H - 28);
        ctx.beginPath();
        ctx.moveTo(rx - 9, ry);
        ctx.quadraticCurveTo(rx, ry - 2.5, rx + 9, ry);
        ctx.stroke();
      }
    }

    ctx.restore();
    return c;
  }

  public getTerrainTile(type: TileTerrain, tx: number, ty: number): HTMLCanvasElement {
    const v = Math.abs((tx * 13 + ty * 31) % 4);
    return this.tileCache.get(`${type}_${v}`)!;
  }

  // 3. Botanical Trees & Museum-Grade Resource Nodes (2x supersampled)
  private prebuildResources() {
    const types: ResourceType[] = ['code', 'tvl', 'compute', 'hype'];
    for (const t of types) {
      for (let v = 0; v < 3; v++) {
        this.resourceCache.set(`${t}_${v}`, this.renderResourceSprite(t, v));
      }
    }
  }

  private renderResourceSprite(type: ResourceType, variant: number): HTMLCanvasElement {
    const W = 128;
    const H = 140;
    const [c, ctx] = makeCanvas(W, H);
    const cx = W / 2;
    const base = H - 24;

    if (type === 'code') {
      // Ground cast shadow
      ctx.fillStyle = 'rgba(12, 20, 10, 0.34)';
      ctx.beginPath();
      ctx.ellipse(cx + 8, base + 4, 26, 12, -0.1, 0, Math.PI * 2);
      ctx.fill();

      // Gnarled trunk with bark highlights
      ctx.fillStyle = '#4f3520';
      ctx.beginPath();
      ctx.moveTo(cx - 7, base + 4);
      ctx.quadraticCurveTo(cx - 5, base - 16, cx - 3, base - 34);
      ctx.lineTo(cx + 4, base - 34);
      ctx.quadraticCurveTo(cx + 6, base - 16, cx + 9, base + 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#2d1c0e';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      if (variant === 0) {
        // Illuminated-manuscript Tuscan Cypress
        const shades = ['#1c4529', '#275b36', '#387446', '#589458'];
        for (let l = 0; l < 4; l++) {
          ctx.fillStyle = shades[l];
          ctx.beginPath();
          ctx.ellipse(cx - l * 1.2, base - 58 - l * 3, 20 - l * 3.5, 42 - l * 4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Lush Flemish Painted Oak Crown (layered foliage clusters)
        const clusters = [
          [-18, -46, 20], [18, -44, 19], [0, -56, 24], [-10, -68, 19], [12, -64, 18], [0, -76, 17],
        ];
        const palette =
          variant === 2
            ? ['#6b4e1e', '#8f6b24', '#b58d32', '#d6b24c'] // Autumnal golden oak
            : ['#1d4626', '#2a5f32', '#3c7a40', '#639e52']; // Emerald Limbourg oak
        // Deep under-shadow
        for (const [ox, oy, r] of clusters) {
          ctx.fillStyle = palette[0];
          ctx.beginPath();
          ctx.arc(cx + ox + 2, base + oy + 3, r, 0, Math.PI * 2);
          ctx.fill();
        }
        // Mid foliage
        for (const [ox, oy, r] of clusters) {
          ctx.fillStyle = palette[1];
          ctx.beginPath();
          ctx.arc(cx + ox, base + oy, r * 0.92, 0, Math.PI * 2);
          ctx.fill();
        }
        // Sunlit top-left stippled leaf highlights
        for (const [ox, oy, r] of clusters) {
          ctx.fillStyle = palette[2];
          ctx.beginPath();
          ctx.arc(cx + ox - 4, base + oy - 4, r * 0.65, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = palette[3];
          ctx.beginPath();
          ctx.arc(cx + ox - 7, base + oy - 7, r * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Subtle iron-gall ink contour
      ctx.strokeStyle = 'rgba(20, 28, 16, 0.45)';
      ctx.lineWidth = 1.2;
    } else if (type === 'tvl') {
      // Ancient Gold Ore Outcrop with Burnished Gold Leaf Seams
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(cx + 4, base + 5, 36, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dark granite matrix rock
      const rocks = [
        [[-30, 4], [-22, -24], [-2, -34], [24, -18], [32, 6], [8, 14]],
        [[-14, 10], [-6, -22], [14, -28], [34, -4], [22, 12]],
      ];
      rocks.forEach((poly, idx) => {
        ctx.beginPath();
        poly.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(cx + x, base + y) : ctx.lineTo(cx + x, base + y)));
        ctx.closePath();
        const g = ctx.createLinearGradient(cx - 25, base - 34, cx + 25, base + 14);
        g.addColorStop(0, idx === 0 ? '#78674c' : '#947e58');
        g.addColorStop(1, '#3e3325');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = '#241c13';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });

      // Gleaming Burnished Gold Veins & Nuggets
      const veins = [[-14, -14, 11], [4, -22, 12], [16, -6, 10], [-4, 0, 9], [12, 4, 8]];
      for (const [vx, vy, vr] of veins) {
        const gg = ctx.createRadialGradient(cx + vx - 3, base + vy - 3, 1, cx + vx, base + vy, vr);
        gg.addColorStop(0, '#fff7c2');
        gg.addColorStop(0.45, '#f5c542');
        gg.addColorStop(1, '#a16b14');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.moveTo(cx + vx - vr, base + vy);
        ctx.lineTo(cx + vx - vr * 0.3, base + vy - vr * 0.8);
        ctx.lineTo(cx + vx + vr * 0.7, base + vy - vr * 0.4);
        ctx.lineTo(cx + vx + vr * 0.5, base + vy + vr * 0.6);
        ctx.lineTo(cx + vx - vr * 0.5, base + vy + vr * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#5c3c08';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else if (type === 'compute') {
      // Chiseled Marble & Slate Validator Quarry
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(cx + 4, base + 5, 36, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Layered quarried ashlar stone strata
      this.drawChiseledBlock(ctx, cx - 10, base + 4, 24, 12, 22, '#c7cbd1', '#959ba4', '#69707a');
      this.drawChiseledBlock(ctx, cx + 14, base + 8, 20, 10, 16, '#d4d8de', '#a3a9b2', '#737a84');
      this.drawChiseledBlock(ctx, cx - 2, base - 16, 16, 8, 16, '#e2e5ea', '#aeb4bd', '#7e8590');
    } else if (type === 'hype') {
      // Illuminated Orchard Berry Grove with Harvest Basket
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(cx, base + 5, 28, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      const puffs = [[-14, -10, 15], [14, -8, 14], [0, -18, 17], [-6, -24, 13], [8, -22, 12]];
      for (const [ox, oy, r] of puffs) {
        ctx.fillStyle = '#1f4f2b';
        ctx.beginPath();
        ctx.arc(cx + ox + 1, base + oy + 2, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#33753f';
        ctx.beginPath();
        ctx.arc(cx + ox - 2, base + oy - 2, r * 0.78, 0, Math.PI * 2);
        ctx.fill();
      }
      // Vermilion & gold berries
      for (let i = 0; i < 14; i++) {
        const bx = cx - 20 + hash2(i, variant, 81) * 40;
        const by = base - 30 + hash2(i, variant, 82) * 24;
        ctx.fillStyle = i % 3 === 0 ? '#f5c542' : '#d93848';
        ctx.beginPath();
        ctx.arc(bx, by, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff3d6';
        ctx.beginPath();
        ctx.arc(bx - 1, by - 1, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return c;
  }

  public getResourceSprite(type: ResourceType, variant: number): HTMLCanvasElement {
    return this.resourceCache.get(`${type}_${variant % 3}`)!;
  }

  // Helper: Draw stone masonry isometric block with mortar courses & iron-gall ink edges
  private drawChiseledBlock(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    d: number,
    h: number,
    topCol: string,
    leftCol: string,
    rightCol: string,
    masonry = true,
  ) {
    // Top face
    ctx.beginPath();
    ctx.moveTo(cx, cy - h - d);
    ctx.lineTo(cx + w, cy - h);
    ctx.lineTo(cx, cy - h + d);
    ctx.lineTo(cx - w, cy - h);
    ctx.closePath();
    ctx.fillStyle = topCol;
    ctx.fill();
    ctx.strokeStyle = '#251e16';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Left sunlit face
    ctx.beginPath();
    ctx.moveTo(cx - w, cy - h);
    ctx.lineTo(cx, cy - h + d);
    ctx.lineTo(cx, cy + d);
    ctx.lineTo(cx - w, cy);
    ctx.closePath();
    ctx.fillStyle = leftCol;
    ctx.fill();
    ctx.stroke();

    // Right shaded face
    ctx.beginPath();
    ctx.moveTo(cx + w, cy - h);
    ctx.lineTo(cx, cy - h + d);
    ctx.lineTo(cx, cy + d);
    ctx.lineTo(cx + w, cy);
    ctx.closePath();
    ctx.fillStyle = rightCol;
    ctx.fill();
    ctx.stroke();

    if (masonry && h >= 18) {
      ctx.strokeStyle = 'rgba(32, 24, 16, 0.28)';
      ctx.lineWidth = 1;
      const rows = Math.max(2, Math.floor(h / 11));
      for (let r = 1; r < rows; r++) {
        const yOff = (h * r) / rows;
        // Left mortar line
        ctx.beginPath();
        ctx.moveTo(cx - w, cy - yOff);
        ctx.lineTo(cx, cy - yOff + d);
        ctx.stroke();
        // Right mortar line
        ctx.beginPath();
        ctx.moveTo(cx + w, cy - yOff);
        ctx.lineTo(cx, cy - yOff + d);
        ctx.stroke();
      }
    }
  }

  private drawConicalSpire(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    height: number,
    color: string,
    finial = true,
  ) {
    const g = ctx.createLinearGradient(cx - radius, cy - height, cx + radius, cy);
    g.addColorStop(0, shadeHex(color, 1.25));
    g.addColorStop(0.5, color);
    g.addColorStop(1, shadeHex(color, 0.55));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, cy - height);
    ctx.lineTo(cx + radius, cy);
    ctx.quadraticCurveTo(cx, cy + radius * 0.45, cx - radius, cy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1e1914';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (finial) {
      ctx.strokeStyle = '#f5c542';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - height);
      ctx.lineTo(cx, cy - height - 12);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(cx, cy - height - 13, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawDome(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    color: string,
    goldRibs = true,
  ) {
    const g = ctx.createRadialGradient(cx - rx * 0.3, cy - ry * 0.5, 4, cx, cy, rx * 1.2);
    g.addColorStop(0, shadeHex(color, 1.35));
    g.addColorStop(0.6, color);
    g.addColorStop(1, shadeHex(color, 0.5));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#241c13';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (goldRibs) {
      ctx.strokeStyle = 'rgba(245, 197, 66, 0.65)';
      ctx.lineWidth = 1.2;
      for (const f of [-0.5, 0, 0.5]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry);
        ctx.quadraticCurveTo(cx + rx * f, cy - ry * 0.4, cx + rx * f * 1.3, cy);
        ctx.stroke();
      }
      ctx.fillStyle = '#f5c542';
      ctx.beginPath();
      ctx.arc(cx, cy - ry - 4, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawGothicWindow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, glow = '#f8cf76') {
    ctx.fillStyle = '#241b12';
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.lineTo(x - w / 2, y - h * 0.6);
    ctx.quadraticCurveTo(x, y - h * 1.15, x + w / 2, y - h * 0.6);
    ctx.lineTo(x + w / 2, y);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.34, y - 1);
    ctx.lineTo(x - w * 0.34, y - h * 0.56);
    ctx.quadraticCurveTo(x, y - h * 0.96, x + w * 0.34, y - h * 0.56);
    ctx.lineTo(x + w * 0.34, y - 1);
    ctx.closePath();
    ctx.fill();
  }

  private drawCrenellations(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, d: number, stone: string) {
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4;
      const lx = cx - w + w * t;
      const ly = cy + d * t;
      this.drawChiseledBlock(ctx, lx, ly, 5, 2.5, 7, '#ddd2bc', stone, shadeHex(stone, 0.75), false);
      const rx = cx + w - w * t;
      const ry = cy + d * t;
      this.drawChiseledBlock(ctx, rx, ry, 5, 2.5, 7, '#ddd2bc', stone, shadeHex(stone, 0.75), false);
    }
  }

  private drawBanner(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, emblem: string) {
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 30);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - 29);
    ctx.lineTo(x + 22, y - 24);
    ctx.lineTo(x + 17, y - 18);
    ctx.lineTo(x + 22, y - 12);
    ctx.lineTo(x, y - 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f5c542';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillText(emblem, x + 9, y - 17);
  }

  // 4. Museum-Grade Architectural Sprites (2x resolution: 320x320)
  public getBuildingSprite(civId: CivId, kind: BuildingKind): HTMLCanvasElement {
    const key = `${civId}_${kind}`;
    const existing = this.buildingCache.get(key);
    if (existing) return existing;
    const sprite = this.renderBuildingSprite(civId, kind);
    this.buildingCache.set(key, sprite);
    return sprite;
  }

  private renderBuildingSprite(civId: CivId, kind: BuildingKind): HTMLCanvasElement {
    const W = 320;
    const H = 300;
    const [c, ctx] = makeCanvas(W, H);
    const civ = CIVILIZATIONS[civId];
    const cx = W / 2;
    const cy = H - 68;

    // Civilization architectural stone palette
    const stonePalettes: Record<CivId, [string, string, string]> = {
      ethereum: ['#dfd6c3', '#c2b69e', '#948770'],    // French Gothic Limestone
      solana: ['#cfc7b8', '#aba18e', '#7e7463'],      // Edo Ishigaki Stone & Cedar
      bitcoin: ['#b8a88a', '#948365', '#695b43'],     // Norman Granite & Gold
      base: ['#e6dcc8', '#cabca2', '#9e8f75'],        // Florentine Travertine
      hyperliquid: ['#9ba6a3', '#6e7b78', '#465250'], // Venetian Basalt & Istrian Marble
      arbitrum: ['#bcc4cc', '#919ba6', '#67707a'],    // Roman Imperial Slate-Stone
    };
    const [sTop, sLeft, sRight] = stonePalettes[civId];
    const roof = civ.primaryColor;

    // Ground ambient occlusion shadow
    if (kind !== 'farm') {
      const sw = kind === 'node' || kind === 'tower' ? 58 : 106;
      const sh = sw * 0.5;
      ctx.fillStyle = 'rgba(10, 12, 16, 0.36)';
      ctx.beginPath();
      ctx.ellipse(cx + 8, cy + 12, sw, sh, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (kind === 'farm') {
      // Illuminated Manuscript Terraced Wheat & Yield Plot
      const w = 96;
      const d = 48;
      ctx.beginPath();
      ctx.moveTo(cx, cy - d);
      ctx.lineTo(cx + w, cy);
      ctx.lineTo(cx, cy + d);
      ctx.lineTo(cx - w, cy);
      ctx.closePath();
      ctx.fillStyle = '#5c4223';
      ctx.fill();
      ctx.strokeStyle = '#3b2814';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Golden plowed furrows & wheat sheaves
      for (let i = -5; i <= 5; i++) {
        ctx.strokeStyle = i % 2 === 0 ? '#d4a138' : '#b88324';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(cx - 46 + i * 7.5, cy - 22 + i * 3.7);
        ctx.lineTo(cx + 46 + i * 7.5, cy + 22 + i * 3.7);
        ctx.stroke();
      }
      // Small wooden fence corner posts
      for (const [fx, fy] of [[0, -d], [w, 0], [0, d], [-w, 0]]) {
        ctx.fillStyle = '#6e4c2a';
        ctx.fillRect(cx + fx - 3, cy + fy - 12, 6, 12);
      }
      return c;
    }

    if (kind === 'hq') {
      // Grand Founder HQ — Palace/Cathedral Keep unique per Civilization!
      this.drawChiseledBlock(ctx, cx, cy + 6, 92, 46, 20, sTop, sLeft, sRight); // Stone plinth
      this.drawChiseledBlock(ctx, cx, cy - 14, 78, 39, 54, sTop, sLeft, sRight); // Main hall
      this.drawCrenellations(ctx, cx, cy - 68, 78, 39, sLeft);

      // Arched Grand Entrance Gate (left face)
      this.drawGothicWindow(ctx, cx - 38, cy + 2, 22, 34, '#3d2814');
      // Warm candlelit arched windows
      this.drawGothicWindow(ctx, cx - 60, cy - 14, 10, 18);
      this.drawGothicWindow(ctx, cx - 16, cy - 6, 10, 18);
      this.drawGothicWindow(ctx, cx + 26, cy - 6, 10, 18);
      this.drawGothicWindow(ctx, cx + 52, cy - 18, 10, 18);

      // Civilization-specific crown architecture!
      if (civId === 'ethereum') {
        // Limbourg Gothic Château: twin conical lapis spires + central lantern tower
        this.drawChiseledBlock(ctx, cx - 54, cy - 36, 18, 9, 44, sTop, sLeft, sRight);
        this.drawConicalSpire(ctx, cx - 54, cy - 82, 22, 48, roof);
        this.drawChiseledBlock(ctx, cx + 54, cy - 36, 18, 9, 44, sTop, sLeft, sRight);
        this.drawConicalSpire(ctx, cx + 54, cy - 82, 22, 48, roof);
        this.drawChiseledBlock(ctx, cx, cy - 64, 34, 17, 46, sTop, sLeft, sRight);
        this.drawConicalSpire(ctx, cx, cy - 112, 40, 62, roof);
      } else if (civId === 'solana') {
        // Edo Japanese Tenshu Keep: tiered sweeping curved roofs!
        this.drawConicalSpire(ctx, cx, cy - 68, 86, 28, '#1e3a34', false);
        this.drawChiseledBlock(ctx, cx, cy - 86, 48, 24, 36, '#dfd9cc', '#c7bfb0', '#968f80');
        this.drawGothicWindow(ctx, cx - 22, cy - 92, 12, 14, '#fef08a');
        this.drawGothicWindow(ctx, cx + 22, cy - 92, 12, 14, '#fef08a');
        this.drawConicalSpire(ctx, cx, cy - 122, 58, 36, roof);
      } else if (civId === 'bitcoin') {
        // Norman Granite Keep with Burnished Gold Dome
        this.drawChiseledBlock(ctx, cx, cy - 66, 52, 26, 42, sTop, sLeft, sRight);
        this.drawDome(ctx, cx, cy - 108, 44, 38, '#e6a825', true);
      } else if (civId === 'base') {
        // Florentine Brunelleschi Octagonal Duomo
        this.drawChiseledBlock(ctx, cx, cy - 66, 48, 24, 34, sTop, sLeft, sRight);
        this.drawDome(ctx, cx, cy - 100, 46, 44, roof, true);
      } else if (civId === 'hyperliquid') {
        // Venetian Gothic Citadel with Verdigris Ogee Dome & Spires
        this.drawChiseledBlock(ctx, cx, cy - 64, 46, 23, 38, sTop, sLeft, sRight);
        this.drawDome(ctx, cx, cy - 102, 42, 42, roof, true);
        this.drawConicalSpire(ctx, cx - 54, cy - 68, 16, 44, '#1b4740');
        this.drawConicalSpire(ctx, cx + 54, cy - 68, 16, 44, '#1b4740');
      } else {
        // Arbitrum Roman Imperial Basilica
        this.drawChiseledBlock(ctx, cx, cy - 66, 54, 27, 40, sTop, sLeft, sRight);
        this.drawConicalSpire(ctx, cx, cy - 106, 56, 46, roof);
      }

      this.drawBanner(ctx, cx + 68, cy - 48, roof, civ.emblem);
    } else if (kind === 'castle') {
      // Mainnet Fortress — Massive 4-Turret Medieval Château / Citadel
      this.drawChiseledBlock(ctx, cx, cy + 10, 104, 52, 26, sTop, sLeft, sRight);
      this.drawChiseledBlock(ctx, cx, cy - 16, 92, 46, 68, sTop, sLeft, sRight);
      this.drawCrenellations(ctx, cx, cy - 84, 92, 46, sLeft);

      // 4 Towering Corner Bastions
      const turrets = [
        [cx, cy - 52, 24, 62],
        [cx - 72, cy - 18, 22, 58],
        [cx + 72, cy - 18, 22, 58],
        [cx, cy + 14, 24, 54],
      ];
      for (const [tx, ty, tw, th] of turrets) {
        this.drawChiseledBlock(ctx, tx, ty, tw, tw * 0.5, th, sTop, sLeft, sRight);
        this.drawConicalSpire(ctx, tx, ty - th, tw * 1.15, 42, roof);
      }

      // Central Keep Spire/Dome
      this.drawChiseledBlock(ctx, cx, cy - 72, 36, 18, 52, sTop, sLeft, sRight);
      this.drawDome(ctx, cx, cy - 124, 34, 34, roof, true);

      // Portcullis Gate
      this.drawGothicWindow(ctx, cx - 44, cy + 12, 28, 42, '#24170c');
      this.drawBanner(ctx, cx + 82, cy - 60, roof, civ.emblem);
    } else if (kind === 'tower') {
      // Tall Stone Sentinel Watchtower with Battlements & Brazier
      this.drawChiseledBlock(ctx, cx, cy + 4, 36, 18, 24, sTop, sLeft, sRight);
      this.drawChiseledBlock(ctx, cx, cy - 20, 28, 14, 88, sTop, sLeft, sRight);
      this.drawChiseledBlock(ctx, cx, cy - 108, 34, 17, 16, sTop, sLeft, sRight);
      this.drawCrenellations(ctx, cx, cy - 124, 34, 17, sLeft);
      this.drawConicalSpire(ctx, cx, cy - 126, 26, 36, roof);
      this.drawGothicWindow(ctx, cx - 12, cy - 62, 8, 20);
      this.drawGothicWindow(ctx, cx + 12, cy - 62, 8, 20);
    } else if (kind === 'node') {
      // Timber-Framed Medieval Cottage / Validator House
      this.drawChiseledBlock(ctx, cx, cy + 4, 48, 24, 34, sTop, '#dfd3bc', '#bfb095', false);
      // Half-timbered wooden beams
      ctx.strokeStyle = '#52381e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - 48, cy - 12);
      ctx.lineTo(cx, cy + 12);
      ctx.lineTo(cx + 48, cy - 12);
      ctx.stroke();
      // Steep pitched roof
      this.drawConicalSpire(ctx, cx, cy - 30, 56, 40, roof, false);
      this.drawGothicWindow(ctx, cx - 22, cy - 4, 10, 14);
      this.drawGothicWindow(ctx, cx + 22, cy - 4, 10, 14);
    } else if (kind === 'wonder') {
      // Global Settlement Wonder — Gilded Pantheon / Ziggurat of Burnished Gold Leaf!
      this.drawChiseledBlock(ctx, cx, cy + 12, 108, 54, 24, '#e6c26e', '#c99c3c', '#997122');
      this.drawChiseledBlock(ctx, cx, cy - 12, 84, 42, 34, '#f0d284', '#d4a644', '#a37924');
      this.drawChiseledBlock(ctx, cx, cy - 46, 58, 29, 44, '#f7e1a0', '#deb252', '#ad8228');
      this.drawDome(ctx, cx, cy - 90, 52, 54, '#f5c542', true);
      // Glowing astrolabe rings around summit
      ctx.strokeStyle = '#fff3b0';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 152, 34, 14, -0.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy - 152, 34, 14, 0.25, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Barracks (Dev Dojo), CT Studio, Audit Lab, Siege Foundry
      this.drawChiseledBlock(ctx, cx, cy + 6, 82, 41, 44, sTop, sLeft, sRight);
      this.drawGothicWindow(ctx, cx - 34, cy + 2, 18, 26, '#382412');
      this.drawGothicWindow(ctx, cx + 32, cy - 6, 12, 18);

      if (kind === 'auditLab') {
        // Domed Observatory Monastery
        this.drawDome(ctx, cx, cy - 38, 52, 44, '#5b3a8c', true);
        this.drawBanner(ctx, cx + 62, cy - 34, '#8b5cf6', '✦');
      } else if (kind === 'foundry') {
        // Industrial Forge with Stone Chimney & Glowing Furnace
        this.drawConicalSpire(ctx, cx - 10, cy - 38, 66, 36, '#5c4636', false);
        this.drawChiseledBlock(ctx, cx + 44, cy - 32, 14, 7, 56, '#6e655c', '#544d46', '#3b3630');
        this.drawGothicWindow(ctx, cx - 34, cy + 2, 22, 24, '#f97316');
      } else if (kind === 'studio') {
        // Royal Archery & Scriptorium Lodge
        this.drawConicalSpire(ctx, cx, cy - 38, 76, 44, roof);
        this.drawBanner(ctx, cx - 64, cy - 28, roof, '🏹');
      } else {
        // Dev Dojo (Barracks) with Battlements & Crossed-Sword Roof
        this.drawCrenellations(ctx, cx, cy - 38, 82, 41, sLeft);
        this.drawConicalSpire(ctx, cx, cy - 42, 62, 38, roof);
        this.drawBanner(ctx, cx + 64, cy - 34, roof, '⚔');
      }
    }

    return c;
  }

  // 5. Hand-Painted Illuminated Manuscript Portrait Medallion (for Inspector & Story Banner!)
  public getPortraitDataUrl(civId: CivId, kind: UnitKind, isHero: boolean): string {
    const key = `${civId}_${kind}_${isHero ? 'H' : 'U'}`;
    const cached = this.portraitCache.get(key);
    if (cached) return cached;

    const S = 112;
    const [c, ctx] = makeCanvas(S, S);
    const civ = CIVILIZATIONS[civId];
    const cx = S / 2;
    const cy = S / 2;

    // Lapis / Crimson illuminated manuscript background
    const bg = ctx.createRadialGradient(cx, cy - 8, 8, cx, cy, S * 0.52);
    bg.addColorStop(0, shadeHex(civ.primaryColor, 0.75));
    bg.addColorStop(1, '#12151f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, S, S);

    // Subtle burnished gold-leaf starburst rays for Heroes
    if (isHero) {
      ctx.save();
      ctx.translate(cx, cy - 6);
      ctx.strokeStyle = 'rgba(245, 197, 66, 0.42)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
        ctx.lineTo(Math.cos(a) * 48, Math.sin(a) * 48);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Shoulders & Armored / Robed Cloak
    ctx.fillStyle = civ.primaryColor;
    ctx.beginPath();
    ctx.ellipse(cx, S + 4, 38, 36, 0, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#f5c542';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Fur / Gold collar trim
    ctx.fillStyle = isHero ? '#e6c26e' : '#cbd5e1';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 22, 22, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Neck & Painted Face
    ctx.fillStyle = '#e5bd96';
    ctx.fillRect(cx - 7, cy + 6, 14, 16);
    ctx.beginPath();
    ctx.ellipse(cx, cy - 6, 17, 21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5c3d22';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Eyes & classical brow
    ctx.fillStyle = '#241911';
    ctx.beginPath();
    ctx.arc(cx - 6, cy - 8, 2.1, 0, Math.PI * 2);
    ctx.arc(cx + 6, cy - 8, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5c3d22';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 4);
    ctx.quadraticCurveTo(cx, cy + 7, cx + 4, cy + 4);
    ctx.stroke();

    // Headgear per class / Hero!
    if (isHero) {
      // Gilded Imperial Crown + Halo
      ctx.strokeStyle = '#ffd97d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy - 8, 27, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#f5c542';
      ctx.beginPath();
      ctx.moveTo(cx - 17, cy - 20);
      ctx.lineTo(cx - 14, cy - 35);
      ctx.lineTo(cx - 6, cy - 26);
      ctx.lineTo(cx, cy - 39);
      ctx.lineTo(cx + 6, cy - 26);
      ctx.lineTo(cx + 14, cy - 35);
      ctx.lineTo(cx + 17, cy - 20);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#6b470c';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else if (kind === 'knight' || kind === 'unique' || kind === 'raider') {
      // Steel Sallet / Great Helm with crest
      ctx.fillStyle = '#b4bec9';
      ctx.beginPath();
      ctx.arc(cx, cy - 12, 19, Math.PI, 0);
      ctx.lineTo(cx + 19, cy - 4);
      ctx.lineTo(cx - 19, cy - 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#27303b';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (kind === 'auditor') {
      // Illuminated Hood & Mitre
      ctx.fillStyle = '#6d28d9';
      ctx.beginPath();
      ctx.moveTo(cx - 22, cy - 6);
      ctx.quadraticCurveTo(cx, cy - 42, cx + 22, cy - 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f5c542';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      // Renaissance Artisan Cap / Hood
      ctx.fillStyle = shadeHex(civ.primaryColor, 0.85);
      ctx.beginPath();
      ctx.ellipse(cx, cy - 22, 19, 10, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gilded Medallion Frame
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 5;
    ctx.strokeRect(2.5, 2.5, S - 5, S - 5);

    const url = c.toDataURL('image/png');
    this.portraitCache.set(key, url);
    return url;
  }
}
