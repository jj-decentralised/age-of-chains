import { CityMapId, MapLandmark, ResourceNode, ResourceType, TileTerrain } from '../types';

export const MAP_SIZE = 58;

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
    tagline: 'Manhattan Island flanked by twin rivers, Brooklyn & GW Bridges, Central Park woodline, and Wall Street gold veins.',
    biomeTint: 'rgba(20, 40, 15, 0.0)',
  },
  {
    id: 'constantinople',
    name: 'Constantinople (Istanbul)',
    region: 'Bosphorus & Golden Horn',
    tagline: 'Europe vs. Asia across the Bosphorus Strait, with the fortified Golden Horn peninsula and imperial stone highways.',
    biomeTint: 'rgba(120, 82, 24, 0.08)',
  },
  {
    id: 'venice',
    name: 'Venice, Italy',
    region: 'Grand Canal & Lagoon',
    tagline: 'Sweeping S-curve Grand Canal splitting interconnected merchant islands, linked by the Rialto & Accademia bridges.',
    biomeTint: 'rgba(20, 90, 110, 0.06)',
  },
  {
    id: 'singapore',
    name: 'Singapore',
    region: 'Marina Bay & Sentosa Straits',
    tagline: 'Marina Bay harbor, Sentosa Island stronghold, causeway choke-points, and dense equatorial rainforest groves.',
    biomeTint: 'rgba(15, 110, 55, 0.07)',
  },
  {
    id: 'kyoto',
    name: 'Kyoto, Japan',
    region: 'Kamo River & Arashiyama',
    tagline: 'Historic imperial avenues bisected by the Kamo River and framed by dense Arashiyama mountain pine forests.',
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

  const setTile = (x: number, y: number, t: TileTerrain) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && iy >= 0 && ix < size && iy < size) terrain[iy][ix] = t;
  };

  const carveRoad = (x0: number, y0: number, x1: number, y1: number, width = 1) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = Math.round(x0 + (x1 - x0) * t);
      const cy = Math.round(y0 + (y1 - y0) * t);
      for (let dy = -width; dy <= width; dy++) {
        for (let dx = -width; dx <= width; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 1 && ny >= 1 && nx < size - 1 && ny < size - 1) {
            if (terrain[ny][nx] === 'water') terrain[ny][nx] = 'bridge';
            else if (terrain[ny][nx] !== 'bridge') terrain[ny][nx] = 'dirt';
          }
        }
      }
    }
  };

  const carveBridge = (cx: number, cy: number, radius = 2) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 1 && ny >= 1 && nx < size - 1 && ny < size - 1) {
          if (terrain[ny][nx] === 'water' || terrain[ny][nx] === 'sand') {
            terrain[ny][nx] = 'bridge';
          }
        }
      }
    }
  };

  const addSandShorelines = () => {
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (terrain[y][x] !== 'grass') continue;
        let nearWater = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (terrain[y + dy][x + dx] === 'water') nearWater = true;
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
    // Twin vertical-ish rivers (Hudson River on west, East River on east) flanking Manhattan Island!
    for (let y = 0; y < size; y++) {
      const hudsonX = 15 + Math.sin(y * 0.11) * 2.2;
      const eastX = size - 16 + Math.cos(y * 0.12) * 2.4;
      for (let x = 0; x < size; x++) {
        if (Math.abs(x - hudsonX) < 2.2 || Math.abs(x - eastX) < 2.1) {
          terrain[y][x] = 'water';
        }
      }
    }
    addSandShorelines();

    // Broadway & Cross-island avenues + Iconic Bridges!
    carveRoad(size / 2, 4, size / 2, size - 5, 1);
    bridges = [
      { x: 15, y: 14 },          // George Washington Bridge
      { x: 15, y: size - 14 },   // Holland Crossing
      { x: size - 16, y: 16 },   // Queensboro Bridge
      { x: size - 16, y: size - 14 }, // Brooklyn Bridge
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 2));
    carveRoad(8, size - 14, size - 8, size - 14, 1);
    carveRoad(8, 15, size - 8, 15, 1);

    // Central Park dense emerald oak forest right in the heart of Manhattan!
    specialForestZones.push({ x: Math.floor(size / 2), y: Math.floor(size / 2), rx: 4, ry: 6 });

    spawns = [
      { tx: Math.floor(size / 2) - 2, ty: size - 11 }, // Lower Manhattan (Wall St)
      { tx: size - 10, ty: 10 },                       // Brooklyn / Queens NE
      { tx: 6, ty: 10 },                               // Jersey City NW
    ];
    contestedSpots.push(
      { x: Math.floor(size / 2) + 6, y: Math.floor(size / 2) + 8, type: 'tvl', amt: 700 }, // Wall Street Vault
      { x: Math.floor(size / 2) - 6, y: Math.floor(size / 2) - 8, type: 'tvl', amt: 700 }, // Midtown Exchange
      { x: Math.floor(size / 2), y: 8, type: 'compute', amt: 600 },
    );
    landmarks = [
      { name: 'CENTRAL PARK', tx: Math.floor(size / 2), ty: Math.floor(size / 2) },
      { name: 'WALL STREET', tx: Math.floor(size / 2), ty: size - 14 },
      { name: 'BROOKLYN BRIDGE', tx: size - 16, ty: size - 14 },
      { name: 'HUDSON RIVER', tx: 15, ty: Math.floor(size / 2) },
      { name: 'EAST RIVER', tx: size - 16, ty: Math.floor(size / 2) },
    ];
  } else if (cityId === 'constantinople') {
    // Bosphorus Strait (diagonal N-S) + Golden Horn estuary branching west!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const bosphorus = Math.abs(x + y - (size - 1) + Math.sin((x - y) * 0.14) * 2.5);
        const goldenHorn = y > 18 && y < 32 && x < size / 2 - 2 && Math.abs(y - (22 + x * 0.25)) < 1.9;
        if (bosphorus < 2.3 || goldenHorn) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    bridges = [
      { x: Math.floor(size * 0.28), y: Math.floor(size * 0.72) }, // South Bosphorus Crossing
      { x: Math.floor(size * 0.5), y: Math.floor(size * 0.5) },   // Galata / Imperial Bridge
      { x: Math.floor(size * 0.72), y: Math.floor(size * 0.28) }, // North Bosphorus Crossing
      { x: 16, y: 26 },                                           // Golden Horn Bridge
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 2));
    carveRoad(10, size - 12, size - 12, 10, 1); // Via Egnatia / Imperial Highway

    spawns = [
      { tx: 10, ty: size - 13 },      // Old Constantinople (Europe SW)
      { tx: size - 14, ty: 10 },      // Anatolia / Üsküdar (Asia NE)
      { tx: 10, ty: 10 },             // Galata / Pera (NW)
    ];
    contestedSpots.push(
      { x: Math.floor(size * 0.44), y: Math.floor(size * 0.44), type: 'tvl', amt: 700 },
      { x: Math.floor(size * 0.56), y: Math.floor(size * 0.56), type: 'tvl', amt: 700 },
      { x: 24, y: 38, type: 'compute', amt: 600 },
    );
    landmarks = [
      { name: 'BOSPHORUS STRAIT', tx: Math.floor(size * 0.58), ty: Math.floor(size * 0.42) },
      { name: 'GOLDEN HORN', tx: 14, ty: 25 },
      { name: 'GALATA BRIDGE', tx: Math.floor(size * 0.5), ty: Math.floor(size * 0.5) },
      { name: 'CONSTANTINOPLE', tx: 13, ty: size - 15 },
      { name: 'ANATOLIA', tx: size - 14, ty: 14 },
    ];
  } else if (cityId === 'venice') {
    // Sweeping S-Curve Grand Canal + Outer Lagoon waters!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Outer lagoon border
        if (x < 3 || y < 3 || x >= size - 3 || y >= size - 3) {
          terrain[y][x] = 'water';
          continue;
        }
        // S-curve Grand Canal through center
        const canalCenter = size / 2 + Math.sin((y / size) * Math.PI * 2) * 9.5;
        if (Math.abs(x - canalCenter) < 2.4) {
          terrain[y][x] = 'water';
        }
        // Side canal
        if (Math.abs(y - size / 2) < 1.8 && Math.abs(x - size / 2) > 10) {
          terrain[y][x] = 'water';
        }
      }
    }
    addSandShorelines();

    bridges = [
      { x: Math.round(size / 2 + Math.sin(0.25 * Math.PI * 2) * 9.5), y: Math.round(size * 0.25) }, // Scalzi Bridge
      { x: Math.round(size / 2), y: Math.round(size * 0.5) },                                       // Rialto Bridge
      { x: Math.round(size / 2 + Math.sin(0.75 * Math.PI * 2) * 9.5), y: Math.round(size * 0.75) }, // Accademia Bridge
      { x: 14, y: Math.round(size / 2) },
      { x: size - 14, y: Math.round(size / 2) },
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 2));
    carveRoad(10, size - 14, size - 12, 12, 1);

    spawns = [
      { tx: 10, ty: size - 14 }, // San Marco SW
      { tx: size - 14, ty: 10 }, // Arsenale NE
      { tx: size - 14, ty: size - 14 }, // Giudecca SE
    ];
    contestedSpots.push(
      { x: Math.round(size / 2) - 6, y: Math.round(size / 2) - 4, type: 'tvl', amt: 720 },
      { x: Math.round(size / 2) + 6, y: Math.round(size / 2) + 4, type: 'tvl', amt: 720 },
      { x: Math.round(size / 2), y: 12, type: 'compute', amt: 600 },
    );
    landmarks = [
      { name: 'GRAND CANAL', tx: Math.round(size / 2 + 8), ty: Math.round(size * 0.32) },
      { name: 'RIALTO BRIDGE', tx: Math.round(size / 2), ty: Math.round(size * 0.5) },
      { name: 'ST. MARK\'S SQUARE', tx: 14, ty: size - 16 },
      { name: 'VENETIAN ARSENAL', tx: size - 15, ty: 14 },
    ];
  } else if (cityId === 'singapore') {
    // Marina Bay central harbor + Southern Singapore Strait separating Sentosa Island!
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Marina Bay oval basin
        const bayD = Math.hypot((x - size * 0.52) / 9, (y - size * 0.52) / 7);
        // Strait channel from bay to edges
        const strait = Math.abs(y - (size * 0.62 + Math.sin(x * 0.12) * 2.5)) < 2.3;
        if (bayD < 1.0 || strait) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    bridges = [
      { x: 14, y: Math.round(size * 0.62) },       // Tuas / West Link
      { x: Math.round(size * 0.42), y: Math.round(size * 0.64) }, // Sentosa Causeway
      { x: Math.round(size * 0.68), y: Math.round(size * 0.60) }, // Marina Barrage Bridge
      { x: size - 11, y: Math.round(size * 0.62) }, // East Coast Bridge
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 2));
    carveRoad(14, 14, size - 14, 14, 1); // Orchard & Raffles Boulevard
    carveRoad(Math.round(size * 0.42), 14, Math.round(size * 0.42), size - 10, 1);

    // Bukit Timah Rainforest Reserve
    specialForestZones.push({ x: 18, y: 20, rx: 5, ry: 4 });

    spawns = [
      { tx: 11, ty: size - 12 },      // Sentosa Stronghold SW
      { tx: size - 14, ty: 10 },      // Marina Bay / Raffles NE
      { tx: 10, ty: 10 },             // Jurong / Bukit Timah NW
    ];
    contestedSpots.push(
      { x: Math.round(size * 0.52), y: 20, type: 'tvl', amt: 720 }, // Marina Bay Financial Centre
      { x: Math.round(size * 0.52), y: size - 12, type: 'tvl', amt: 680 },
      { x: size - 16, y: Math.round(size * 0.45), type: 'compute', amt: 600 },
    );
    landmarks = [
      { name: 'MARINA BAY', tx: Math.round(size * 0.52), ty: Math.round(size * 0.52) },
      { name: 'SENTOSA CAUSEWAY', tx: Math.round(size * 0.42), ty: Math.round(size * 0.64) },
      { name: 'BUKIT TIMAH', tx: 18, ty: 20 },
      { name: 'RAFFLES PLACE', tx: size - 15, ty: 15 },
    ];
  } else {
    // KYOTO, JAPAN — Kamo River running north-south + Imperial Grid Avenues + Arashiyama mountain forests!
    for (let y = 0; y < size; y++) {
      const kamoX = size / 2 + Math.sin(y * 0.1) * 3.0;
      for (let x = 0; x < size; x++) {
        if (Math.abs(x - kamoX) < 2.2) terrain[y][x] = 'water';
      }
    }
    addSandShorelines();

    // Historic Kyoto grid avenues (Shijo, Sanjo, Gojo)
    bridges = [
      { x: Math.round(size / 2 + Math.sin(14 * 0.1) * 3), y: 14 },          // Sanjo Ohashi
      { x: Math.round(size / 2 + Math.sin((size / 2) * 0.1) * 3), y: Math.round(size / 2) }, // Shijo Ohashi
      { x: Math.round(size / 2 + Math.sin((size - 14) * 0.1) * 3), y: size - 14 }, // Gojo Ohashi
    ];
    bridges.forEach((b) => carveBridge(b.x, b.y, 2));
    carveRoad(8, 14, size - 8, 14, 1);
    carveRoad(8, Math.round(size / 2), size - 8, Math.round(size / 2), 1);
    carveRoad(8, size - 14, size - 8, size - 14, 1);

    // Arashiyama & Higashiyama dense pine forests on west & east flanks
    specialForestZones.push({ x: 7, y: Math.round(size / 2), rx: 4, ry: 8 });
    specialForestZones.push({ x: size - 8, y: Math.round(size / 2), rx: 4, ry: 8 });

    spawns = [
      { tx: 11, ty: size - 12 }, // Imperial Palace West
      { tx: size - 14, ty: 10 }, // Gion / Higashiyama East
      { tx: 11, ty: 10 },        // Arashiyama North
    ];
    contestedSpots.push(
      { x: Math.round(size / 2) - 7, y: Math.round(size / 2), type: 'tvl', amt: 700 },
      { x: Math.round(size / 2) + 7, y: Math.round(size / 2), type: 'tvl', amt: 700 },
      { x: Math.round(size / 2) - 5, y: 18, type: 'compute', amt: 600 },
    );
    landmarks = [
      { name: 'KAMO RIVER', tx: Math.round(size / 2), ty: 22 },
      { name: 'SHIJO BRIDGE', tx: Math.round(size / 2), ty: Math.round(size / 2) },
      { name: 'ARASHIYAMA GROVE', tx: 8, ty: Math.round(size / 2) },
      { name: 'GION DISTRICT', tx: size - 15, ty: 15 },
    ];
  }

  spawns = spawns.slice(0, playerCount);

  // Clear flat village plaza around each spawn
  for (const sp of spawns) {
    for (let dy = -5; dy <= 6; dy++) {
      for (let dx = -5; dx <= 6; dx++) {
        const nx = sp.tx + dx;
        const ny = sp.ty + dy;
        if (nx >= 2 && ny >= 2 && nx < size - 2 && ny < size - 2) {
          terrain[ny][nx] = Math.abs(dx) <= 3 && Math.abs(dy) <= 3 ? 'dirt' : 'grass';
        }
      }
    }
  }

  // Place Resources
  const resources: ResourceNode[] = [];
  let nextResId = 1;
  const occupied = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;

  const addRes = (type: ResourceType, tx: number, ty: number, amount: number) => {
    if (tx < 2 || ty < 2 || tx >= size - 2 || ty >= size - 2) return;
    if (terrain[ty][tx] === 'water' || terrain[ty][tx] === 'bridge') return;
    if (occupied.has(key(tx, ty))) return;
    for (const sp of spawns) {
      if (Math.hypot(tx - (sp.tx + 1), ty - (sp.ty + 1)) < 4.5) return;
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
    for (const [dx, dy] of [[-5, -2], [-5, -1], [-6, -1], [-5, 0]]) addRes('hype', cx + dx, cy + dy, 240);
    for (const [dx, dy] of [
      [-5, 5], [-4, 5], [-3, 5], [-5, 6], [-4, 6], [-3, 6],
      [5, -5], [6, -5], [5, -4], [6, -4], [7, -4],
    ]) addRes('code', cx + dx, cy + dy, 250);
    for (const [dx, dy] of [[5, 4], [6, 4], [5, 5], [6, 5]]) addRes('tvl', cx + dx, cy + dy, 480);
    for (const [dx, dy] of [[-4, -6], [-3, -6], [-4, -5]]) addRes('compute', cx + dx, cy + dy, 420);
  }

  // Landmark special forest parks (Central Park, Arashiyama, Bukit Timah)
  for (const z of specialForestZones) {
    for (let dy = -z.ry; dy <= z.ry; dy++) {
      for (let dx = -z.rx; dx <= z.rx; dx++) {
        if ((dx * dx) / (z.rx * z.rx) + (dy * dy) / (z.ry * z.ry) <= 1 && rand() < 0.72) {
          addRes('code', z.x + dx, z.y + dy, 260);
        }
      }
    }
  }

  // Contested city-center TVL & Compute veins
  for (const spot of contestedSpots) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) + Math.abs(dy) <= 1) addRes(spot.type, spot.x + dx, spot.y + dy, spot.amt);
      }
    }
  }

  // Natural woodlines scattered cleanly around the city
  for (let c = 0; c < 14; c++) {
    const cx = 4 + Math.floor(rand() * (size - 8));
    const cy = 4 + Math.floor(rand() * (size - 8));
    for (let i = 0; i < 7; i++) {
      addRes('code', cx + Math.floor((rand() - 0.5) * 4), cy + Math.floor((rand() - 0.5) * 4), 220);
    }
  }

  return { cityId, size, terrain, elevation, resources, spawns, bridges, landmarks };
}
