import { CityMapId, MapLandmark, ResourceNode, ResourceType, TileTerrain } from '../types';

// True Age of Empires II "Giant / Ludicrous" map scale (19,600 tiles — ~6x larger!)
export const MAP_SIZE = 140;

export interface CityMapMeta {
  id: CityMapId;
  name: string;
  region: string;
  tagline: string;
  biomeTint: string;
}

export const CITY_MAPS: CityMapMeta[] = [
  {
    id: 'manhattan',
    name: 'Manhattan, New York',
    region: 'USA · Hudson & East Rivers',
    tagline: 'Giant Manhattan Island flanked by Hudson & East Rivers, Brooklyn/Williamsburg/GW Bridges, sprawling Central Park, and Wall Street vaults.',
    biomeTint: 'rgba(20, 40, 15, 0.0)',
  },
  {
    id: 'constantinople',
    name: 'Constantinople (Istanbul)',
    region: 'Bosphorus & Golden Horn',
    tagline: 'Massive Europe vs. Asia theater across the Bosphorus Strait, Golden Horn peninsula, Galata, and Anatolian highways.',
    biomeTint: 'rgba(120, 82, 24, 0.08)',
  },
  {
    id: 'venice',
    name: 'Venice, Italy',
    region: 'Grand Canal & Lagoon',
    tagline: 'Sprawling Venetian Lagoon bisected by the S-curve Grand Canal, Rialto & Accademia bridges, San Marco, Giudecca, and Arsenale.',
    biomeTint: 'rgba(20, 90, 110, 0.06)',
  },
  {
    id: 'singapore',
    name: 'Singapore',
    region: 'Marina Bay & Sentosa Straits',
    tagline: 'Expansive Marina Bay harbor, Sentosa Island fortress, Orchard & Raffles avenues, Bukit Timah rainforest, and Changi coast.',
    biomeTint: 'rgba(15, 110, 55, 0.07)',
  },
  {
    id: 'kyoto',
    name: 'Kyoto, Japan',
    region: 'Kamo River & Arashiyama',
    tagline: 'Vast imperial Kyoto avenue grid bisected by the Kamo River, flanked by Arashiyama & Higashiyama mountain forests.',
    biomeTint: 'rgba(130, 60, 20, 0.07)',
  },
];

export interface GeneratedMap {
  cityId: CityMapId;
  size: number;
  terrain: TileTerrain[][];
  elevation: number[][];
  resources: ResourceNode[];
  spawns: { tx: number; ty: number }[];
  bridges: { x: number; y: number }[];
  landmarks: MapLandmark[];
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMap(playerCount: number, cityId: CityMapId = 'manhattan', seed = Date.now()): GeneratedMap {
  const rand = mulberry32(seed);
  const size = MAP_SIZE;
  const terrain: TileTerrain[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 'grass' as TileTerrain),
  );
  const elevation: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0.4),
  );

  const carveRoad = (x0: number, y0: number, x1: number, y1: number, width = 2) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = Math.round(x0 + (x1 - x0) * t);
      const cy = Math.round(y0 + (y1 - y0) * t);
      for (let dy = -width; dy <= width; dy++) {
        for (let dx = -width; dx <= width; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 2 && ny >= 2 && nx < size - 2 && ny < size - 2) {
            if (terrain[ny][nx] === 'water') terrain[ny][nx] = 'bridge';
            else if (terrain[ny][nx] !== 'bridge') terrain[ny][nx] = 'dirt';
          }
        }
      }
    }
  };

  const carveBridge = (cx: number, cy: number, radius = 3) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 2 && ny >= 2 && nx < size - 2 && ny < size - 2) {
          if (terrain[ny][nx] === 'water' || terrain[ny][nx] === 'sand') {
            terrain[ny][nx] = 'bridge';
          }
        }
      }
    }
  };

  const addSandShorelines = () => {
    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        if (terrain[y][x] !== 'grass') continue;
        let nearWater = false;
        for (let dy = -2; dy <= 2 && !nearWater; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (terrain[y + dy][x + dx] === 'water') {
              nearWater = true;
              break;
            }
          }
        }
        if (nearWater) terrain[y][x] = 'sand';
      }
    }
  };

  let spawns: { tx: number; ty: number }[] = [];
  let bridges: { x: number; y: number }[] = [];
  let landmarks: MapLandmark[] = [];
  const specialForestZones: { x: number; y: number; rx: number; ry: number }[] = [];
  const contestedSpots: { x: number; y: number; type: ResourceType; amt: number }[] = [];

  if (cityId === 'manhattan') {
    // Giant Manhattan Island flanked by wide Hudson River (west) & East River (east) + NY Harbor south!
    for (let y = 0; y < size; y++) {
      const hudsonX = 36 + Math.sin(y * 0.055) * 4.5;
      const eastX = size - 38 + Math.cos(y * 0.06) * 4.8;
      for (let x = 0; x < size; x++) {
        if (Math.abs(x - hudsonX) < 4.5 || Math.abs(x - eastX) < 4.2) {
          terrain[y][x] = 'water';
        }
        // Upper NY Harbor bay at southern tip
        if (y > size - 12 && Math.hypot((x - size * 0.5) / 28, (y - size) / 11) < 1.0) {
          terrain[y][x] = 'water';
        }
      }
    }
    addSandShorelines();

    // Broadway, Fifth Ave, and Crosstown boulevards + 6 iconic NYC Bridges!
    carveRoad(size / 2, 10, size / 2, size - 16, 2);
    carveRoad(size / 2 - 12, 16, size / 2 - 12, size - 22, 1);
    carveRoad(size / 2 + 12, 16, size / 2 + 12, size - 22, 1);

    bridges = [
      { x: 36, y: 28 },              // George Washington Bridge
      { x: 36, y: 70 },              // Lincoln Crossing
      { x: 36, y: size - 32 },       // Holland Crossing
      { x: size - 38, y: 34 },       // Queensboro Bridge
      { x: size - 38, y: 76 },       // Williamsburg Bridge
      { x: size - 38, y: size - 30 }, // Brooklyn Bridge
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 3));
    carveRoad(14, 28, size - 14, 34, 1);
    carveRoad(14, 70, size - 14, 76, 1);
    carveRoad(14, size - 32, size - 14, size - 30, 2);

    // Sprawling Central Park emerald oak forest in the center of Manhattan!
    specialForestZones.push({ x: Math.floor(size / 2), y: Math.floor(size * 0.44), rx: 10, ry: 18 });
    // Prospect Park in Brooklyn
    specialForestZones.push({ x: size - 18, y: size - 48, rx: 7, ry: 8 });

    spawns = [
      { tx: Math.floor(size / 2) - 2, ty: size - 24 }, // Lower Manhattan (Wall Street)
      { tx: size - 20, ty: 22 },                       // Queens / Long Island City NE
      { tx: 16, ty: 22 },                              // Jersey City / Palisades NW
    ];
    contestedSpots.push(
      { x: Math.floor(size / 2) + 14, y: size - 42, type: 'tvl', amt: 900 }, // Wall Street Vault
      { x: Math.floor(size / 2) - 14, y: 66, type: 'tvl', amt: 900 },        // Midtown Exchange
      { x: Math.floor(size / 2) + 12, y: 26, type: 'tvl', amt: 850 },        // Harlem Reserve
      { x: size - 20, y: size - 20, type: 'compute', amt: 750 },             // Brooklyn Navy Yard
      { x: 18, y: size - 24, type: 'compute', amt: 750 },                    // Hoboken Quarry
    );
    landmarks = [
      { name: 'CENTRAL PARK', tx: Math.floor(size / 2), ty: Math.floor(size * 0.44) },
      { name: 'WALL STREET', tx: Math.floor(size / 2), ty: size - 28 },
      { name: 'MIDTOWN', tx: Math.floor(size / 2), ty: 72 },
      { name: 'HARLEM', tx: Math.floor(size / 2), ty: 20 },
      { name: 'BROOKLYN BRIDGE', tx: size - 38, ty: size - 30 },
      { name: 'GW BRIDGE', tx: 36, ty: 28 },
      { name: 'HUDSON RIVER', tx: 36, ty: 52 },
      { name: 'EAST RIVER', tx: size - 38, ty: 55 },
      { name: 'BROOKLYN', tx: size - 18, ty: size - 26 },
      { name: 'JERSEY CITY', tx: 16, ty: 56 },
    ];
  } else if (cityId === 'constantinople') {
    // Massive Bosphorus Strait + Golden Horn estuary + Sea of Marmara coast!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const bosphorus = Math.abs(x + y - (size - 1) + Math.sin((x - y) * 0.065) * 6.5);
        const goldenHorn = y > 40 && y < 78 && x < size * 0.48 && Math.abs(y - (52 + x * 0.28)) < 3.8;
        if (bosphorus < 4.8 || goldenHorn) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    bridges = [
      { x: Math.floor(size * 0.22), y: Math.floor(size * 0.78) }, // Marmara Crossing
      { x: Math.floor(size * 0.38), y: Math.floor(size * 0.62) }, // Imperial South Bridge
      { x: Math.floor(size * 0.5), y: Math.floor(size * 0.5) },   // Galata / Bosphorus Bridge
      { x: Math.floor(size * 0.68), y: Math.floor(size * 0.32) }, // Fatih Sultan Crossing
      { x: Math.floor(size * 0.82), y: Math.floor(size * 0.18) }, // Black Sea Crossing
      { x: 34, y: 62 },                                           // Golden Horn Bridge
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 3));
    carveRoad(18, size - 22, size - 22, 18, 2); // Via Egnatia Imperial Highway
    carveRoad(20, 24, size - 22, size - 24, 1);

    specialForestZones.push({ x: 26, y: 26, rx: 10, ry: 9 }); // Belgrad Forest
    specialForestZones.push({ x: size - 26, y: size - 30, rx: 11, ry: 10 }); // Anatolian Woods

    spawns = [
      { tx: 22, ty: size - 28 },      // Old Constantinople (Europe SW)
      { tx: size - 28, ty: 22 },      // Üsküdar / Anatolia (Asia NE)
      { tx: 22, ty: 22 },             // Galata / Pera (NW)
    ];
    contestedSpots.push(
      { x: Math.floor(size * 0.43), y: Math.floor(size * 0.43), type: 'tvl', amt: 900 },
      { x: Math.floor(size * 0.57), y: Math.floor(size * 0.57), type: 'tvl', amt: 900 },
      { x: 56, y: 94, type: 'compute', amt: 800 },
      { x: 92, y: 54, type: 'compute', amt: 800 },
    );
    landmarks = [
      { name: 'BOSPHORUS STRAIT', tx: Math.floor(size * 0.58), ty: Math.floor(size * 0.42) },
      { name: 'GOLDEN HORN', tx: 30, ty: 60 },
      { name: 'GALATA BRIDGE', tx: Math.floor(size * 0.5), ty: Math.floor(size * 0.5) },
      { name: 'OLD CONSTANTINOPLE', tx: 28, ty: size - 32 },
      { name: 'THEODOSIAN WALLS', tx: 46, ty: size - 44 },
      { name: 'ÜSKÜDAR (ANATOLIA)', tx: size - 28, ty: 32 },
      { name: 'GALATA', tx: 30, ty: 32 },
    ];
  } else if (cityId === 'venice') {
    // Massive Venetian Lagoon + Grand S-Curve Canal + Side Canals!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (x < 6 || y < 6 || x >= size - 6 || y >= size - 6) {
          terrain[y][x] = 'water';
          continue;
        }
        const canalCenter = size / 2 + Math.sin((y / size) * Math.PI * 2) * 24;
        if (Math.abs(x - canalCenter) < 4.8) terrain[y][x] = 'water';
        if (Math.abs(y - size * 0.5) < 3.4 && Math.abs(x - size * 0.5) > 22) terrain[y][x] = 'water';
        if (Math.abs(y - size * 0.78) < 3.2 && x > 14 && x < size - 14) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    bridges = [
      { x: Math.round(size / 2 + Math.sin(0.22 * Math.PI * 2) * 24), y: Math.round(size * 0.22) }, // Scalzi
      { x: Math.round(size / 2), y: Math.round(size * 0.5) },                                      // Rialto Bridge
      { x: Math.round(size / 2 + Math.sin(0.72 * Math.PI * 2) * 24), y: Math.round(size * 0.72) }, // Accademia
      { x: 30, y: Math.round(size * 0.5) },
      { x: size - 30, y: Math.round(size * 0.5) },
      { x: 42, y: Math.round(size * 0.78) },
      { x: size - 42, y: Math.round(size * 0.78) },
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 3));
    carveRoad(22, size - 24, size - 24, 22, 2);

    spawns = [
      { tx: 22, ty: size - 28 },      // San Marco SW
      { tx: size - 28, ty: 22 },      // Venetian Arsenal NE
      { tx: size - 28, ty: size - 24 }, // Giudecca SE
    ];
    contestedSpots.push(
      { x: Math.round(size / 2) - 14, y: Math.round(size / 2) - 10, type: 'tvl', amt: 950 },
      { x: Math.round(size / 2) + 14, y: Math.round(size / 2) + 10, type: 'tvl', amt: 950 },
      { x: Math.round(size / 2), y: 24, type: 'compute', amt: 800 },
      { x: 34, y: 34, type: 'tvl', amt: 850 },
    );
    landmarks = [
      { name: 'GRAND CANAL', tx: Math.round(size / 2 + 22), ty: Math.round(size * 0.3) },
      { name: 'RIALTO BRIDGE', tx: Math.round(size / 2), ty: Math.round(size * 0.5) },
      { name: 'ST. MARK\'S SQUARE', tx: 28, ty: size - 34 },
      { name: 'VENETIAN ARSENAL', tx: size - 28, ty: 32 },
      { name: 'CANNAREGIO', tx: 36, ty: 26 },
      { name: 'GIUDECCA', tx: size - 32, ty: size - 16 },
    ];
  } else if (cityId === 'singapore') {
    // Expansive Marina Bay Harbor + Singapore Strait + Sentosa Island + East Coast!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const bayD = Math.hypot((x - size * 0.52) / 22, (y - size * 0.52) / 16);
        const strait = Math.abs(y - (size * 0.68 + Math.sin(x * 0.055) * 5.5)) < 4.5;
        if (bayD < 1.0 || strait) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    bridges = [
      { x: 26, y: Math.round(size * 0.68) },                        // Tuas West Link
      { x: Math.round(size * 0.38), y: Math.round(size * 0.70) },   // Sentosa Causeway
      { x: Math.round(size * 0.64), y: Math.round(size * 0.66) },   // Marina Barrage
      { x: size - 24, y: Math.round(size * 0.68) },                 // East Coast Parkway Bridge
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 3));
    carveRoad(24, 28, size - 24, 28, 2); // Orchard & Raffles Boulevard
    carveRoad(Math.round(size * 0.38), 24, Math.round(size * 0.38), size - 20, 2);

    specialForestZones.push({ x: 40, y: 44, rx: 12, ry: 10 }); // Bukit Timah Nature Reserve
    specialForestZones.push({ x: size - 32, y: 46, rx: 9, ry: 8 }); // Gardens by the Bay

    spawns = [
      { tx: 22, ty: size - 22 },      // Sentosa Stronghold SW
      { tx: size - 28, ty: 22 },      // Marina Bay / Raffles NE
      { tx: 22, ty: 22 },             // Jurong / Bukit Timah NW
    ];
    contestedSpots.push(
      { x: Math.round(size * 0.52), y: 40, type: 'tvl', amt: 950 }, // Marina Bay Financial Centre
      { x: Math.round(size * 0.52), y: size - 20, type: 'tvl', amt: 900 },
      { x: size - 28, y: Math.round(size * 0.52), type: 'compute', amt: 800 },
      { x: 26, y: 54, type: 'compute', amt: 780 },
    );
    landmarks = [
      { name: 'MARINA BAY', tx: Math.round(size * 0.52), ty: Math.round(size * 0.52) },
      { name: 'SENTOSA CAUSEWAY', tx: Math.round(size * 0.38), ty: Math.round(size * 0.70) },
      { name: 'SENTOSA ISLAND', tx: 34, ty: size - 18 },
      { name: 'BUKIT TIMAH', tx: 40, ty: 44 },
      { name: 'RAFFLES PLACE', tx: size - 32, ty: 32 },
      { name: 'ORCHARD ROAD', tx: Math.round(size * 0.5), ty: 26 },
    ];
  } else {
    // KYOTO, JAPAN — Vast Kamo River Valley + Historic Grid Avenues + Arashiyama & Higashiyama Forests!
    for (let y = 0; y < size; y++) {
      const kamoX = size / 2 + Math.sin(y * 0.048) * 7.5;
      for (let x = 0; x < size; x++) {
        if (Math.abs(x - kamoX) < 4.5) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    bridges = [
      { x: Math.round(size / 2 + Math.sin(26 * 0.048) * 7.5), y: 26 },             // Imadegawa Bridge
      { x: Math.round(size / 2 + Math.sin(54 * 0.048) * 7.5), y: 54 },             // Sanjo Ohashi
      { x: Math.round(size / 2 + Math.sin(82 * 0.048) * 7.5), y: 82 },             // Shijo Ohashi
      { x: Math.round(size / 2 + Math.sin((size - 26) * 0.048) * 7.5), y: size - 26 }, // Gojo Ohashi
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 3));
    for (const ry of [26, 54, 82, size - 26]) carveRoad(18, ry, size - 18, ry, 2);
    carveRoad(34, 18, 34, size - 18, 1);
    carveRoad(size - 34, 18, size - 34, size - 18, 1);

    // Arashiyama & Higashiyama sprawling mountain pine forests
    specialForestZones.push({ x: 16, y: Math.round(size * 0.5), rx: 10, ry: 26 });
    specialForestZones.push({ x: size - 17, y: Math.round(size * 0.5), rx: 10, ry: 26 });

    spawns = [
      { tx: 26, ty: size - 24 },      // Imperial Palace West
      { tx: size - 30, ty: 22 },      // Gion / Higashiyama East
      { tx: 26, ty: 22 },             // Arashiyama North
    ];
    contestedSpots.push(
      { x: Math.round(size / 2) - 16, y: 68, type: 'tvl', amt: 950 },
      { x: Math.round(size / 2) + 16, y: 68, type: 'tvl', amt: 950 },
      { x: Math.round(size / 2) - 14, y: 38, type: 'compute', amt: 800 },
      { x: Math.round(size / 2) + 14, y: size - 38, type: 'compute', amt: 800 },
    );
    landmarks = [
      { name: 'KAMO RIVER', tx: Math.round(size / 2), ty: 40 },
      { name: 'SANJO BRIDGE', tx: Math.round(size / 2), ty: 54 },
      { name: 'SHIJO BRIDGE', tx: Math.round(size / 2), ty: 82 },
      { name: 'ARASHIYAMA FOREST', tx: 18, ty: Math.round(size * 0.5) },
      { name: 'HIGASHIYAMA', tx: size - 18, ty: Math.round(size * 0.5) },
      { name: 'IMPERIAL PALACE', tx: 34, ty: size - 30 },
      { name: 'GION DISTRICT', tx: size - 32, ty: 32 },
    ];
  }

  spawns = spawns.slice(0, playerCount);

  // Clear flat village plaza around each spawn
  for (const sp of spawns) {
    for (let dy = -6; dy <= 7; dy++) {
      for (let dx = -6; dx <= 7; dx++) {
        const nx = sp.tx + dx;
        const ny = sp.ty + dy;
        if (nx >= 2 && ny >= 2 && nx < size - 2 && ny < size - 2) {
          terrain[ny][nx] = Math.abs(dx) <= 3 && Math.abs(dy) <= 3 ? 'dirt' : 'grass';
        }
      }
    }
  }

  const resources: ResourceNode[] = [];
  let nextResId = 1;
  const occupied = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;

  const addRes = (type: ResourceType, tx: number, ty: number, amount: number) => {
    if (tx < 3 || ty < 3 || tx >= size - 3 || ty >= size - 3) return;
    if (terrain[ty][tx] === 'water' || terrain[ty][tx] === 'bridge') return;
    if (occupied.has(key(tx, ty))) return;
    for (const sp of spawns) {
      if (Math.hypot(tx - (sp.tx + 1), ty - (sp.ty + 1)) < 5.0) return;
    }
    occupied.add(key(tx, ty));
    resources.push({
      id: nextResId++,
      type,
      tx,
      ty,
      amount,
      maxAmount: amount,
      variant: Math.floor(rand() * 3),
    });
  };

  // Guaranteed AoE2 starting clusters around every player HQ
  for (const sp of spawns) {
    const cx = sp.tx + 1;
    const cy = sp.ty + 1;
    for (const [dx, dy] of [[-5, -2], [-5, -1], [-6, -1], [-5, 0], [-6, 0]]) addRes('hype', cx + dx, cy + dy, 260);
    for (const [dx, dy] of [
      [-6, 5], [-5, 5], [-4, 5], [-3, 5], [-6, 6], [-5, 6], [-4, 6], [-3, 6],
      [5, -6], [6, -6], [5, -5], [6, -5], [7, -5], [6, -4], [7, -4],
    ]) addRes('code', cx + dx, cy + dy, 260);
    for (const [dx, dy] of [[5, 4], [6, 4], [5, 5], [6, 5], [7, 5]]) addRes('tvl', cx + dx, cy + dy, 520);
    for (const [dx, dy] of [[-4, -6], [-3, -6], [-4, -5], [-3, -5]]) addRes('compute', cx + dx, cy + dy, 460);
  }

  // Landmark special forest parks (Central Park, Arashiyama, Bukit Timah, Belgrad)
  for (const z of specialForestZones) {
    for (let dy = -z.ry; dy <= z.ry; dy++) {
      for (let dx = -z.rx; dx <= z.rx; dx++) {
        if ((dx * dx) / (z.rx * z.rx) + (dy * dy) / (z.ry * z.ry) <= 1 && rand() < 0.62) {
          addRes('code', z.x + dx, z.y + dy, 280);
        }
      }
    }
  }

  // Contested city-district TVL & Compute veins
  for (const spot of contestedSpots) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) + Math.abs(dy) <= 1) addRes(spot.type, spot.x + dx, spot.y + dy, spot.amt);
      }
    }
  }

  // Rich natural woodlines, secondary gold/stone veins, and berry groves across the giant 140×140 city!
  for (let c = 0; c < 46; c++) {
    const cx = 6 + Math.floor(rand() * (size - 12));
    const cy = 6 + Math.floor(rand() * (size - 12));
    for (let i = 0; i < 10; i++) {
      addRes('code', cx + Math.floor((rand() - 0.5) * 6), cy + Math.floor((rand() - 0.5) * 6), 240);
    }
  }
  for (let c = 0; c < 12; c++) {
    const cx = 10 + Math.floor(rand() * (size - 20));
    const cy = 10 + Math.floor(rand() * (size - 20));
    for (let i = 0; i < 4; i++) addRes('tvl', cx + (i % 2), cy + Math.floor(i / 2), 620);
  }
  for (let c = 0; c < 10; c++) {
    const cx = 10 + Math.floor(rand() * (size - 20));
    const cy = 10 + Math.floor(rand() * (size - 20));
    for (let i = 0; i < 3; i++) addRes('compute', cx + (i % 2), cy + Math.floor(i / 2), 520);
  }
  for (let c = 0; c < 12; c++) {
    const cx = 10 + Math.floor(rand() * (size - 20));
    const cy = 10 + Math.floor(rand() * (size - 20));
    for (let i = 0; i < 4; i++) addRes('hype', cx + (i % 2), cy + Math.floor(i / 2), 240);
  }

  return { cityId, size, terrain, elevation, resources, spawns, bridges, landmarks };
}
