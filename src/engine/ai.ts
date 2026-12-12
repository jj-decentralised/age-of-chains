import { AGE_COSTS, BUILDING_STATS } from '../data/unitsAndBuildings';
import { BuildingKind, Difficulty, UnitKind } from '../types';
import type { GameEngine } from './gameEngine';

export class AIController {
  private timers: Record<number, number> = {};
  private waveTimers: Record<number, number> = {};

  update(engine: GameEngine, dt: number) {
    const diff: Difficulty = engine.config.difficulty;
    const thinkInterval = diff === 'testnet' ? 4.2 : diff === 'mainnet' ? 2.6 : 1.6;
    const waveInterval = diff === 'testnet' ? 68 : diff === 'mainnet' ? 44 : 30;
    const passiveTrickle = diff === 'testnet' ? 0.5 : diff === 'mainnet' ? 1.4 : 2.8;

    for (const player of engine.players) {
      if (player.isHuman || player.defeated) continue;

      // Slight AI resource smoothing so enemy chains stay active and competitive
      player.resources.hype += passiveTrickle * dt;
      player.resources.code += passiveTrickle * dt;
      player.resources.tvl += passiveTrickle * 0.8 * dt;
      player.resources.compute += passiveTrickle * 0.4 * dt;

      this.timers[player.id] = (this.timers[player.id] ?? 1) - dt;
      this.waveTimers[player.id] = (this.waveTimers[player.id] ?? waveInterval * 0.85) - dt;

      if (this.timers[player.id] <= 0) {
        this.timers[player.id] = thinkInterval;
        this.think(engine, player.id);
      }

      if (this.waveTimers[player.id] <= 0) {
        this.waveTimers[player.id] = waveInterval;
        this.launchWave(engine, player.id);
      }
    }
  }

  private think(engine: GameEngine, playerId: number) {
    const player = engine.players.find((p) => p.id === playerId);
    if (!player || player.defeated) return;

    const myUnits = engine.units.filter((u) => u.playerId === playerId);
    const myBuildings = engine.buildings.filter((b) => b.playerId === playerId);
    const hq = myBuildings.find((b) => b.kind === 'hq');
    if (!hq) return;

    const devs = myUnits.filter((u) => u.kind === 'dev');
    const military = myUnits.filter((u) => u.kind !== 'dev');
    const pop = engine.getPopulation(playerId);

    // 1. Assign idle devs to unfinished buildings or resources
    const unfinished = myBuildings.find((b) => !b.built);
    for (let i = 0; i < devs.length; i++) {
      const dev = devs[i];
      if (dev.state === 'idle') {
        if (unfinished) {
          dev.state = 'build';
          dev.targetBuildingId = unfinished.id;
        } else {
          const wantTypes: ('hype' | 'code' | 'tvl' | 'compute')[] = ['hype', 'code', 'tvl', 'code', 'hype', 'compute'];
          const resType = wantTypes[i % wantTypes.length];
          const node = engine.findNearestResource(dev.x, dev.y, resType) || engine.findNearestResource(dev.x, dev.y);
          if (node) {
            dev.state = 'gather';
            dev.targetResourceId = node.id;
          }
        }
      }
    }

    // 2. Build population Node if near cap
    if (pop.used >= pop.cap - 2 && pop.cap < 45) {
      this.tryBuildNear(engine, playerId, hq.tx, hq.ty, 'node');
    }

    // 3. Train Devs up to 7
    if (devs.length < 7 && hq.trainQueue.length < 2) {
      engine.queueTrainUnit(hq.id, 'dev');
    }

    // 4. Advance Ages if affordable
    if (player.age < 3 && !hq.ageUpProgress) {
      const nextAge = (player.age + 1) as 1 | 2 | 3;
      const ageCfg = AGE_COSTS[nextAge];
      if (engine.canAfford(playerId, ageCfg.cost)) {
        engine.startAgeUp(hq.id);
      }
    }

    // 5. Build core military & economy structures
    const hasBarracks = myBuildings.some((b) => b.kind === 'barracks');
    const hasStudio = myBuildings.some((b) => b.kind === 'studio');
    const hasFarm = myBuildings.filter((b) => b.kind === 'farm').length;
    const hasTower = myBuildings.filter((b) => b.kind === 'tower').length;
    const hasCastle = myBuildings.some((b) => b.kind === 'castle');

    if (!hasBarracks) {
      this.tryBuildNear(engine, playerId, hq.tx, hq.ty, 'barracks');
    } else if (hasFarm < 2) {
      this.tryBuildNear(engine, playerId, hq.tx, hq.ty, 'farm');
    } else if (player.age >= 1 && !hasStudio) {
      this.tryBuildNear(engine, playerId, hq.tx, hq.ty, 'studio');
    } else if (player.age >= 1 && hasTower < 2) {
      this.tryBuildNear(engine, playerId, hq.tx, hq.ty, 'tower');
    } else if (player.age >= 2 && !hasCastle) {
      this.tryBuildNear(engine, playerId, hq.tx, hq.ty, 'castle');
    }

    // 6. Train military units from built structures
    const desiredArmy = engine.config.difficulty === 'testnet' ? 8 : engine.config.difficulty === 'mainnet' ? 14 : 20;
    if (military.length < desiredArmy) {
      for (const b of myBuildings) {
        if (!b.built || b.trainQueue.length >= 2) continue;
        if (b.kind === 'castle') {
          engine.queueTrainUnit(b.id, 'unique');
        } else if (b.kind === 'barracks') {
          const kind: UnitKind = player.age >= 1 && Math.random() < 0.45 ? 'raider' : 'knight';
          engine.queueTrainUnit(b.id, kind);
        } else if (b.kind === 'studio') {
          engine.queueTrainUnit(b.id, 'shill');
        } else if (b.kind === 'foundry') {
          engine.queueTrainUnit(b.id, 'catapult');
        }
      }
    }

    // 7. Defend HQ if enemies are close
    const threat = engine.units.find(
      (u) => u.playerId !== playerId && Math.hypot(u.x - (hq.tx + 1.5), u.y - (hq.ty + 1.5)) < 11,
    );
    if (threat) {
      for (const u of military) {
        if (u.state === 'idle') {
          u.state = 'attack';
          u.targetUnitId = threat.id;
        }
      }
    }

    // 8. Auto-cast hero & unit skills when in combat
    for (const u of military) {
      if (u.state === 'attack' || u.targetUnitId) {
        for (const sk of u.skills) {
          if ((u.skillCooldowns[sk.id] ?? 0) <= 0) {
            engine.castUnitSkill(u.id, sk.id);
            break;
          }
        }
      }
    }
  }

  private launchWave(engine: GameEngine, playerId: number) {
    const military = engine.units.filter((u) => u.playerId === playerId && u.kind !== 'dev');
    const minWave = engine.config.difficulty === 'testnet' ? 5 : 4;
    if (military.length < minWave) return;

    const humanHq = engine.buildings.find((b) => b.playerId === 0 && b.kind === 'hq') ||
      engine.buildings.find((b) => b.playerId === 0);
    if (!humanHq) return;

    const targetX = humanHq.tx + humanHq.size / 2;
    const targetY = humanHq.ty + humanHq.size / 2;

    // Send 70% of military in an Attack-Move wave
    const count = Math.ceil(military.length * 0.72);
    for (let i = 0; i < count; i++) {
      const u = military[i];
      u.state = 'attackMove';
      u.targetX = targetX + (Math.random() - 0.5) * 4;
      u.targetY = targetY + (Math.random() - 0.5) * 4;
      u.targetUnitId = undefined;
      u.targetBuildingId = undefined;
    }
  }

  private tryBuildNear(engine: GameEngine, playerId: number, baseTx: number, baseTy: number, kind: BuildingKind) {
    const stats = BUILDING_STATS[kind];
    if (!engine.canAfford(playerId, stats.cost)) return;

    for (let attempt = 0; attempt < 22; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 4 + Math.random() * 6;
      const tx = Math.round(baseTx + Math.cos(angle) * dist);
      const ty = Math.round(baseTy + Math.sin(angle) * dist);
      if (engine.canPlaceBuilding(kind, tx, ty)) {
        const b = engine.placeBuilding(playerId, kind, tx, ty, false);
        if (b) {
          const dev = engine.units.find((u) => u.playerId === playerId && u.kind === 'dev');
          if (dev) {
            dev.state = 'build';
            dev.targetBuildingId = b.id;
          }
        }
        return;
      }
    }
  }
}
