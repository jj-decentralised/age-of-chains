import { ResourceNode, ResourceType, TileTerrain } from '../types';

export const MAP_SIZE = 54;

export interface GeneratedMap {
  size: number;
  terrain: TileTerrain[][];
  elevation: number[][];
  resources: ResourceNode[];
  spawns: { tx: number; ty: number }[];
}

// Seeded PRNG for deterministic-feeling balanced maps
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMap(playerCount: number, seed = Date.now()): GeneratedMap {
  const rand = mulberry32(seed);
  const size = MAP_SIZE;
  const terrain: TileTerrain[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 'grass' as TileTerrain),
  );
  const elevation: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0),
  );

  // Subtle terrain noise (dirt patches & sand banks)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = Math.sin(x * 0.24 + 1.3) * Math.cos(y * 0.22 + 0.7) + (rand() - 0.5) * 0.45;
      if (n > 0.65) terrain[y][x] = 'dirt';
      elevation[y][x] = Math.max(0, Math.min(1, (n + 1) * 0.5));
    }
  }

  // Diagonal Liquidity River running through the center with 3 stone bridges (classic AoE2 Black Forest / Rivers feel!)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const diagDist = Math.abs(x + y - (size - 1));
      const wobble = Math.sin((x - y) * 0.18) * 2.1;
      if (Math.abs(diagDist + wobble) < 1.85) {
        terrain[y][x] = 'water';
      } else if (Math.abs(diagDist + wobble) < 2.75 && terrain[y][x] !== 'water') {
        terrain[y][x] = 'sand';
      }
    }
  }

  // Carve 3 wide bridges across the river so armies can flank & clash
  const bridgeCenters = [
    { x: Math.floor(size * 0.25), y: Math.floor(size * 0.75) },
    { x: Math.floor(size * 0.5), y: Math.floor(size * 0.5) },
    { x: Math.floor(size * 0.75), y: Math.floor(size * 0.25) },
  ];
  for (const bc of bridgeCenters) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = bc.x + dx;
        const ny = bc.y + dy;
        if (nx >= 1 && ny >= 1 && nx < size - 1 && ny < size - 1) {
          if (terrain[ny][nx] === 'water' || terrain[ny][nx] === 'sand') {
            terrain[ny][nx] = 'bridge';
          }
        }
      }
    }
  }

  // Balanced spawn locations (Player 0 in Southwest, Enemies in Northeast / North / East)
  const spawns: { tx: number; ty: number }[] = [
    { tx: 9, ty: size - 13 }, // Player 0 (SW)
    { tx: size - 13, ty: 9 }, // Enemy 1 (NE)
  ];
  if (playerCount >= 3) {
    spawns.push({ tx: size - 13, ty: size - 13 }); // Enemy 2 (SE)
    // Make sure SE spawn is clear of water
  }

  // Clear flat grass pads around each spawn
  for (const sp of spawns) {
    for (let dy = -6; dy <= 7; dy++) {
      for (let dx = -6; dx <= 7; dx++) {
        const nx = sp.tx + dx;
        const ny = sp.ty + dy;
        if (nx >= 1 && ny >= 1 && nx < size - 1 && ny < size - 1) {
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
    if (tx < 2 || ty < 2 || tx >= size - 2 || ty >= size - 2) return;
    if (terrain[ty][tx] === 'water' || terrain[ty][tx] === 'bridge') return;
    if (occupied.has(key(tx, ty))) return;
    // Keep immediate spawn pad clear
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

  // Place guaranteed starting resources around each spawn (just like AoE2 Arabia!)
  for (const sp of spawns) {
    const cx = sp.tx + 1;
    const cy = sp.ty + 1;
    // Starting Hype (Airdrop Berry Bushes) cluster
    const berryOffsets = [
      [-6, -2], [-6, -1], [-5, -2], [-5, -1], [-6, 0],
    ];
    for (const [dx, dy] of berryOffsets) addRes('hype', cx + dx, cy + dy, 220);

    // Starting Code (Open-Source Forest)
    const woodOffsets = [
      [-5, 5], [-4, 5], [-3, 5], [-5, 6], [-4, 6], [-3, 6], [-2, 6],
      [5, -5], [6, -5], [5, -4], [6, -4], [7, -4],
    ];
    for (const [dx, dy] of woodOffsets) addRes('code', cx + dx, cy + dy, 240);

    // Starting TVL (Liquidity Gold Vein)
    const goldOffsets = [
      [5, 4], [6, 4], [5, 5], [6, 5],
    ];
    for (const [dx, dy] of goldOffsets) addRes('tvl', cx + dx, cy + dy, 450);

    // Starting Compute (Validator Stone Quarry)
    const stoneOffsets = [
      [-4, -6], [-3, -6], [-4, -5],
    ];
    for (const [dx, dy] of stoneOffsets) addRes('compute', cx + dx, cy + dy, 400);
  }

  // Place contested rich center Liquidity Veins & Compute Quarries near the bridges
  const contestedSpots = [
    { x: Math.floor(size * 0.44), y: Math.floor(size * 0.44), type: 'tvl' as ResourceType, amt: 650 },
    { x: Math.floor(size * 0.56), y: Math.floor(size * 0.56), type: 'tvl' as ResourceType, amt: 650 },
    { x: Math.floor(size * 0.3), y: Math.floor(size * 0.66), type: 'compute' as ResourceType, amt: 550 },
    { x: Math.floor(size * 0.7), y: Math.floor(size * 0.34), type: 'compute' as ResourceType, amt: 550 },
  ];
  for (const spot of contestedSpots) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) + Math.abs(dy) <= 1) {
          addRes(spot.type, spot.x + dx, spot.y + dy, spot.amt);
        }
      }
    }
  }

  // Scatter natural Code Forests, Berry Patches, and secondary Gold/Stone across the map
  for (let c = 0; c < 18; c++) {
    const cx = 3 + Math.floor(rand() * (size - 6));
    const cy = 3 + Math.floor(rand() * (size - 6));
    for (let i = 0; i < 8; i++) {
      const rx = cx + Math.floor((rand() - 0.5) * 5);
      const ry = cy + Math.floor((rand() - 0.5) * 5);
      addRes('code', rx, ry, 220);
    }
  }

  for (let c = 0; c < 6; c++) {
    const cx = 5 + Math.floor(rand() * (size - 10));
    const cy = 5 + Math.floor(rand() * (size - 10));
    for (let i = 0; i < 4; i++) {
      addRes('hype', cx + (i % 2), cy + Math.floor(i / 2), 200);
    }
  }

  return { size, terrain, elevation, resources, spawns };
}
