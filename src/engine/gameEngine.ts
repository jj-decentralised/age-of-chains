import { CAMPAIGN_ARCS } from '../data/campaigns';
import { CHARACTER_TRAITS, CIVILIZATIONS } from '../data/civilizations';
import {
  AGE_COSTS,
  AGE_NAMES,
  BUILDING_STATS,
  TECH_TREE,
  UNIT_STATS,
  computeUnitFightScore,
} from '../data/unitsAndBuildings';
import {
  AgeIndex,
  BuildingEntity,
  BuildingKind,
  CampaignArc,
  CivId,
  FloatingText,
  GameConfig,
  MapLandmark,
  Particle,
  PlayerState,
  Projectile,
  ResourceNode,
  ResourceType,
  Resources,
  StoryBeat,
  StoryObjective,
  TileTerrain,
  UnitEntity,
  UnitKind,
} from '../types';
import { AIController } from './ai';
import { sound } from './audio';
import { MAP_SIZE, generateMap } from './mapGen';

export interface EventFeedItem {
  id: number;
  text: string;
  color: string;
  time: number;
}

export class GameEngine {
  public config: GameConfig;
  public mapSize = MAP_SIZE;
  public terrain: TileTerrain[][] = [];
  public elevation: number[][] = [];
  public landmarks: MapLandmark[] = [];
  public fog: Uint8Array; // 0 = unexplored, 1 = explored, 2 = active vision
  public fogVersion = 1;

  public players: PlayerState[] = [];
  public units: UnitEntity[] = [];
  public buildings: BuildingEntity[] = [];
  public resources: ResourceNode[] = [];
  public projectiles: Projectile[] = [];
  public particles: Particle[] = [];
  public floatingTexts: FloatingText[] = [];
  public eventFeed: EventFeedItem[] = [];

  public elapsed = 0;
  public paused = false;
  public speedMult = 1;
  public gameOver: null | { winnerTeam: number; reason: string } = null;

  // Story Arc state
  public activeArc: CampaignArc | null = null;
  public storyBeats: StoryBeat[] = [];
  public objectives: StoryObjective[] = [];
  public storyHistory: StoryBeat[] = [];
  public onStoryBeat?: (beat: StoryBeat) => void;
  public onGameOver?: (winnerTeam: number, reason: string) => void;

  // Camera & placement state
  public pendingBuildKind: BuildingKind | null = null;
  public attackMoveMode = false;
  public moveMarker: { x: number; y: number; color: string; timer: number } | null = null;
  public alertPing: { x: number; y: number; timer: number } | null = null;

  private nextId = 1;
  private nextFeedId = 1;
  private fogTimer = 0;
  private scoreTimer = 0;
  private ai = new AIController();
  private nameCounters: Record<string, number> = {};

  private bridges: { x: number; y: number }[] = [];

  constructor(config: GameConfig) {
    this.config = config;
    this.fog = new Uint8Array(this.mapSize * this.mapSize);
    this.initGame();
  }

  private initGame() {
    const allCivs: CivId[] = [this.config.playerCiv, ...this.config.enemyCivs];
    const generated = generateMap(allCivs.length, this.config.cityMap);
    this.terrain = generated.terrain;
    this.elevation = generated.elevation;
    this.resources = generated.resources;
    this.bridges = generated.bridges;
    this.landmarks = generated.landmarks;

    if (this.config.mode === 'campaign' && this.config.campaignId) {
      const arc = CAMPAIGN_ARCS.find((a) => a.id === this.config.campaignId);
      if (arc) {
        this.activeArc = arc;
        this.storyBeats = arc.beats.map((b) => ({ ...b, triggered: false }));
        this.objectives = arc.objectives.map((o) => ({ ...o, completed: false }));
      }
    } else {
      this.objectives = [
        { id: 'sk_hq', label: 'Destroy all Rival Founder HQs (or build a Wonder)', check: { type: 'destroy_enemy_hq' } },
      ];
    }

    // Create players & starting bases
    allCivs.forEach((civId, idx) => {
      const civ = CIVILIZATIONS[civId];
      const isHuman = idx === 0;
      const startRes: Resources = {
        hype: 220 + (civ.bonuses.startingHypeBonus ?? 0),
        code: 220,
        tvl: 160,
        compute: 120,
      };
      if (isHuman && this.activeArc?.startingBonus) {
        startRes.hype += this.activeArc.startingBonus.hype ?? 0;
        startRes.code += this.activeArc.startingBonus.code ?? 0;
        startRes.tvl += this.activeArc.startingBonus.tvl ?? 0;
        startRes.compute += this.activeArc.startingBonus.compute ?? 0;
      }

      this.players.push({
        id: idx,
        name: isHuman ? `You (${civ.name})` : `${civ.name} AI`,
        civId,
        isHuman,
        team: isHuman ? 0 : 1,
        resources: startRes,
        age: 0,
        researchedTechs: [],
        score: 0,
        militaryScore: 0,
        economyScore: 0,
        totalKills: 0,
        totalGathered: 0,
        defeated: false,
        wonderTimer: 0,
        heroRespawnTimer: 0,
      });

      const sp = generated.spawns[idx] || { tx: 10 + idx * 12, ty: 10 + idx * 12 };
      // Founder HQ
      this.placeBuilding(idx, 'hq', sp.tx, sp.ty, true, true);
      // 1 starting Validator Node
      this.placeBuilding(idx, 'node', sp.tx - 3, sp.ty + 1, true, true);

      // 4 starting Protocol Devs
      for (let d = 0; d < 4; d++) {
        this.spawnUnit(idx, 'dev', sp.tx + 0.5 + d * 0.9, sp.ty + 3.6);
      }
      // 2 starting Solidity Knights
      this.spawnUnit(idx, 'knight', sp.tx + 3.8, sp.ty + 2.2);
      this.spawnUnit(idx, 'knight', sp.tx + 3.8, sp.ty + 3.4);

      // Starting Civilization Hero!
      this.spawnUnit(idx, 'hero', sp.tx + 4.3, sp.ty + 1.1);
    });

    this.updateFog();
    this.updateScores();
    this.checkStoryBeats();
  }

  public getHumanStartPos(): { x: number; y: number } {
    const hq = this.buildings.find((b) => b.playerId === 0 && b.kind === 'hq');
    return hq ? { x: hq.tx + 1.5, y: hq.ty + 1.5 } : { x: 10, y: this.mapSize - 12 };
  }

  public addFeed(text: string, color = '#e7d5a8') {
    this.eventFeed.unshift({ id: this.nextFeedId++, text, color, time: this.elapsed });
    if (this.eventFeed.length > 7) this.eventFeed.pop();
  }

  public canAfford(playerId: number, cost: Resources): boolean {
    const p = this.players[playerId];
    if (!p) return false;
    return (
      p.resources.hype >= cost.hype &&
      p.resources.code >= cost.code &&
      p.resources.tvl >= cost.tvl &&
      p.resources.compute >= cost.compute
    );
  }

  public spend(playerId: number, cost: Resources): boolean {
    if (!this.canAfford(playerId, cost)) return false;
    const p = this.players[playerId];
    p.resources.hype -= cost.hype;
    p.resources.code -= cost.code;
    p.resources.tvl -= cost.tvl;
    p.resources.compute -= cost.compute;
    return true;
  }

  public getPopulation(playerId: number): { used: number; cap: number } {
    let used = 0;
    for (const u of this.units) {
      if (u.playerId === playerId) used += u.kind === 'catapult' ? 2 : 1;
    }
    let cap = 5;
    for (const b of this.buildings) {
      if (b.playerId === playerId && b.built) {
        cap += BUILDING_STATS[b.kind].popProvided;
      }
    }
    return { used, cap: Math.min(75, cap) };
  }

  public getUnitCost(playerId: number, kind: UnitKind): Resources {
    const p = this.players[playerId];
    const civ = CIVILIZATIONS[p.civId];
    let base: Resources;
    if (kind === 'unique') {
      base = { ...civ.uniqueUnit.cost };
    } else if (kind === 'hero') {
      base = { hype: 200, code: 0, tvl: 250, compute: 0 };
    } else {
      base = { ...UNIT_STATS[kind].cost };
    }
    if (kind === 'dev' && civ.bonuses.devCostMult) {
      base.hype = Math.round(base.hype * civ.bonuses.devCostMult);
    }
    if (kind !== 'dev' && civ.bonuses.militaryTvlCostMult) {
      base.tvl = Math.round(base.tvl * civ.bonuses.militaryTvlCostMult);
    }
    return base;
  }

  private pickCharacterName(civId: CivId, kind: UnitKind): string {
    const civ = CIVILIZATIONS[civId];
    const key = `${civId}`;
    const idx = this.nameCounters[key] ?? 0;
    this.nameCounters[key] = idx + 1;
    const base = civ.characterNames[idx % civ.characterNames.length];
    if (idx < civ.characterNames.length) return base;
    const suffix = Math.floor(idx / civ.characterNames.length) + 1;
    return `${base} #${suffix}`;
  }

  public spawnUnit(playerId: number, kind: UnitKind, x: number, y: number): UnitEntity {
    const player = this.players[playerId];
    const civ = CIVILIZATIONS[player.civId];
    const trait = CHARACTER_TRAITS[Math.floor(Math.random() * CHARACTER_TRAITS.length)];

    // Tech & Age multipliers
    const ageMult = 1 + player.age * 0.12;
    let techAtk = 0;
    let techArmor = 0;
    let techHpMult = 1;
    let techSpeedMult = 1;
    for (const tid of player.researchedTechs) {
      const t = TECH_TREE.find((x) => x.id === tid);
      if (!t) continue;
      techAtk += t.effect.meleeAtk ?? 0;
      techArmor += t.effect.armor ?? 0;
      techHpMult += t.effect.unitHp ?? 0;
      techSpeedMult += t.effect.speed ?? 0;
    }

    const civSpeed = civ.bonuses.unitSpeedMult ?? 1;
    const civAtkSpd = civ.bonuses.attackSpeedMult ?? 1;

    let name = this.pickCharacterName(player.civId, kind);
    let title = '';
    let hp = 60;
    let attack = 10;
    let armor = 1;
    let range = 1.2;
    let speed = 2.8;
    let attackCooldown = 1.2;
    let sight = 7;
    let skills = [];
    let isHero = false;
    let isRanged = false;
    let bonusVsBuildings: number | undefined;
    let stealTvlOnHit: number | undefined;
    let ignoreArmor: boolean | undefined;
    let executeMult: number | undefined;
    let stunChance: number | undefined;

    if (kind === 'hero') {
      const h = civ.hero;
      name = h.name;
      title = h.title;
      hp = h.hp;
      attack = h.attack;
      armor = h.armor;
      range = h.range;
      speed = h.speed;
      attackCooldown = h.attackCooldown;
      sight = 9.5;
      skills = [...h.skills];
      isHero = true;
      isRanged = h.range >= 3;
    } else if (kind === 'unique') {
      const uu = civ.uniqueUnit;
      title = `${uu.name} (${civ.name})`;
      hp = uu.hp;
      attack = uu.attack;
      armor = uu.armor;
      range = uu.range;
      speed = uu.speed;
      attackCooldown = uu.attackCooldown;
      sight = 8;
      skills = [uu.skill];
      isRanged = uu.range >= 3;
      bonusVsBuildings = uu.bonusVsBuildings;
      stealTvlOnHit = uu.stealTvlOnHit;
      ignoreArmor = uu.ignoreArmor;
      executeMult = uu.executeMult;
      stunChance = uu.stunChance;
    } else {
      const st = UNIT_STATS[kind];
      title = st.name;
      hp = st.hp;
      attack = st.attack;
      armor = st.armor;
      range = st.range + (kind === 'auditor' ? civ.bonuses.auditorRangeBonus ?? 0 : 0);
      speed = st.speed;
      attackCooldown = st.attackCooldown;
      sight = st.sight;
      skills = [st.skill];
      isRanged = !!st.isRanged;
      bonusVsBuildings = st.bonusVsBuildings;
    }

    const finalHp = Math.round(hp * (isHero ? 1 : trait.hpMod) * ageMult * techHpMult);
    const finalAtk = Math.round((attack * (isHero ? 1 : trait.atkMod) * ageMult) + (kind === 'dev' ? 0 : techAtk));
    const finalSpeed = speed * (isHero ? 1 : trait.speedMod) * civSpeed * techSpeedMult;
    const finalArmor = armor + (kind === 'dev' ? 0 : techArmor);

    const unit: UnitEntity = {
      id: this.nextId++,
      playerId,
      civId: player.civId,
      kind,
      name,
      title,
      trait,
      x: Math.max(1.5, Math.min(this.mapSize - 1.5, x)),
      y: Math.max(1.5, Math.min(this.mapSize - 1.5, y)),
      vx: 0,
      vy: 0,
      facing: 0,
      hp: finalHp,
      maxHp: finalHp,
      attack: finalAtk,
      armor: finalArmor,
      range,
      speed: finalSpeed,
      attackCooldown: attackCooldown / civAtkSpd,
      attackTimer: 0,
      sight,
      level: 1,
      xp: 0,
      kills: 0,
      fightScore: 0,
      state: 'idle',
      carryAmount: 0,
      maxCarry: 14,
      gatherTimer: 0,
      skills,
      skillCooldowns: {},
      buffs: {
        speedMult: 1,
        atkMult: 1,
        armorAdd: 0,
        invuln: false,
        frozen: false,
        weakened: false,
        timer: 0,
      },
      animPhase: Math.random() * Math.PI * 2,
      attackAnim: 0,
      lungeX: 0,
      lungeY: 0,
      hitFlash: 0,
      dustTimer: Math.random() * 0.3,
      smoothFacing: 0,
      selected: false,
      isHero,
      isRanged,
      bonusVsBuildings,
      stealTvlOnHit,
      ignoreArmor,
      executeMult,
      stunChance,
      stunTimer: 0,
      convertProgress: 0,
    };

    unit.fightScore = computeUnitFightScore(unit);
    this.units.push(unit);
    return unit;
  }

  public canPlaceBuilding(kind: BuildingKind, tx: number, ty: number): boolean {
    const st = BUILDING_STATS[kind];
    if (tx < 1 || ty < 1 || tx + st.size >= this.mapSize - 1 || ty + st.size >= this.mapSize - 1) return false;
    for (let dy = 0; dy < st.size; dy++) {
      for (let dx = 0; dx < st.size; dx++) {
        const t = this.terrain[ty + dy][tx + dx];
        if (t === 'water' || t === 'bridge') return false;
      }
    }
    // Check overlap with buildings
    for (const b of this.buildings) {
      if (tx < b.tx + b.size && tx + st.size > b.tx && ty < b.ty + b.size && ty + st.size > b.ty) {
        return false;
      }
    }
    // Check overlap with resources
    for (const r of this.resources) {
      if (r.amount > 0 && r.tx >= tx && r.tx < tx + st.size && r.ty >= ty && r.ty < ty + st.size) {
        return false;
      }
    }
    return true;
  }

  public placeBuilding(
    playerId: number,
    kind: BuildingKind,
    tx: number,
    ty: number,
    instant = false,
    free = false,
  ): BuildingEntity | null {
    const st = BUILDING_STATS[kind];
    const player = this.players[playerId];
    if (!free) {
      if (player.age < st.minAge) return null;
      if (!this.canPlaceBuilding(kind, tx, ty)) return null;
      if (!this.spend(playerId, st.cost)) return null;
    }

    const civ = CIVILIZATIONS[player.civId];
    let hpMult = civ.bonuses.buildingHpMult ?? 1;
    if (player.researchedTechs.includes('zk_fortress')) hpMult += 0.3;
    const maxHp = Math.round(st.hp * hpMult);

    const b: BuildingEntity = {
      id: this.nextId++,
      playerId,
      civId: player.civId,
      kind,
      name: st.name,
      tx,
      ty,
      size: st.size,
      hp: instant ? maxHp : Math.max(40, Math.round(maxHp * 0.15)),
      maxHp,
      armor: st.armor,
      sight: st.sight,
      built: instant,
      buildProgress: instant ? 1 : 0.05,
      rallyX: tx + st.size / 2,
      rallyY: ty + st.size + 1.2,
      trainQueue: [],
      researchQueue: [],
      attackTimer: 0,
      farmTimer: 0,
      selected: false,
    };

    this.buildings.push(b);
    return b;
  }

  public queueTrainUnit(buildingId: number, kind: UnitKind): boolean {
    const b = this.buildings.find((x) => x.id === buildingId);
    if (!b || !b.built || b.trainQueue.length >= 5) return false;
    const player = this.players[b.playerId];
    const pop = this.getPopulation(b.playerId);
    const popNeed = kind === 'catapult' ? 2 : 1;
    if (pop.used + popNeed > pop.cap) {
      if (player.isHuman) this.addFeed('Population cap reached! Build a Validator Node.', '#ff9e7d');
      return false;
    }

    if (kind === 'hero') {
      const aliveHero = this.units.some((u) => u.playerId === b.playerId && u.isHero);
      if (aliveHero || b.trainQueue.some((q) => q.kind === 'hero')) return false;
    }

    if (kind !== 'unique' && kind !== 'hero') {
      if (player.age < UNIT_STATS[kind].minAge) return false;
    }

    const cost = this.getUnitCost(b.playerId, kind);
    if (!this.spend(b.playerId, cost)) {
      if (player.isHuman) this.addFeed('Insufficient resources!', '#ff9e7d');
      return false;
    }

    const civ = CIVILIZATIONS[player.civId];
    const baseTime =
      kind === 'unique'
        ? civ.uniqueUnit.trainTime
        : kind === 'hero'
          ? 16
          : UNIT_STATS[kind].trainTime;
    const trainTime = baseTime / (civ.bonuses.trainSpeedMult ?? 1);

    b.trainQueue.push({ kind, progress: 0, totalTime: trainTime });
    return true;
  }

  public startAgeUp(hqId: number): boolean {
    const b = this.buildings.find((x) => x.id === hqId && x.kind === 'hq');
    if (!b || !b.built || b.ageUpProgress) return false;
    const player = this.players[b.playerId];
    if (player.age >= 3) return false;
    const nextAge = (player.age + 1) as AgeIndex;
    const cfg = AGE_COSTS[nextAge];
    if (!this.spend(b.playerId, cfg.cost)) {
      if (player.isHuman) this.addFeed(`Need more resources for ${AGE_NAMES[nextAge]}`, '#ff9e7d');
      return false;
    }
    const civ = CIVILIZATIONS[player.civId];
    const time = cfg.time / (civ.bonuses.techSpeedMult ?? 1);
    b.ageUpProgress = { targetAge: nextAge, progress: 0, totalTime: time };
    if (player.isHuman) {
      this.addFeed(`Advancing to ${AGE_NAMES[nextAge]}...`, '#ffd166');
      sound.playSelect();
    }
    return true;
  }

  public queueResearch(buildingId: number, techId: string): boolean {
    const b = this.buildings.find((x) => x.id === buildingId);
    if (!b || !b.built || b.researchQueue.length >= 2) return false;
    const player = this.players[b.playerId];
    if (player.researchedTechs.includes(techId) || b.researchQueue.some((r) => r.techId === techId)) return false;
    const tech = TECH_TREE.find((t) => t.id === techId);
    if (!tech || player.age < tech.minAge) return false;
    if (!this.spend(b.playerId, tech.cost)) {
      if (player.isHuman) this.addFeed(`Insufficient resources for ${tech.name}`, '#ff9e7d');
      return false;
    }
    const civ = CIVILIZATIONS[player.civId];
    const time = tech.researchTime / (civ.bonuses.techSpeedMult ?? 1);
    b.researchQueue.push({ techId, progress: 0, totalTime: time });
    if (player.isHuman) {
      this.addFeed(`Researching ${tech.name}...`, '#98a8ff');
      sound.playSelect();
    }
    return true;
  }

  // Active Skills for every individual character & hero!
  public castUnitSkill(unitId: number, skillId: string): boolean {
    const u = this.units.find((x) => x.id === unitId);
    if (!u || u.hp <= 0 || u.stunTimer > 0) return false;
    const skill = u.skills.find((s) => s.id === skillId);
    if (!skill) return false;
    if ((u.skillCooldowns[skillId] ?? 0) > 0) return false;

    u.skillCooldowns[skillId] = skill.cooldown;
    const player = this.players[u.playerId];
    const civ = CIVILIZATIONS[u.civId];
    const isHuman = u.playerId === 0;

    if (isHuman) {
      if (skill.effect === 'convert') sound.playWololo();
      else sound.playSkill();
    }

    this.spawnFloatingText(u.x, u.y, `${skill.icon} ${skill.name}!`, civ.accentColor, true);
    this.spawnRing(u.x, u.y, civ.primaryColor, Math.max(1.8, skill.radius));

    switch (skill.effect) {
      case 'buff_speed_armor':
      case 'buff_frenzy': {
        for (const ally of this.units) {
          if (ally.playerId === u.playerId && Math.hypot(ally.x - u.x, ally.y - u.y) <= skill.radius) {
            ally.buffs.speedMult = skill.effect === 'buff_frenzy' ? 1.4 : 1.35;
            ally.buffs.atkMult = skill.power;
            ally.buffs.armorAdd = skill.effect === 'buff_frenzy' ? 2 : 4;
            ally.buffs.timer = skill.duration ?? 8;
            ally.fightScore = computeUnitFightScore(ally);
            this.spawnBurst(ally.x, ally.y, civ.accentColor, 6);
          }
        }
        break;
      }

      case 'heal_aoe': {
        for (const ally of this.units) {
          if (ally.playerId === u.playerId && Math.hypot(ally.x - u.x, ally.y - u.y) <= skill.radius) {
            ally.hp = Math.min(ally.maxHp, ally.hp + skill.power);
            ally.buffs.speedMult = Math.max(ally.buffs.speedMult, 1.2);
            ally.buffs.timer = Math.max(ally.buffs.timer, 5);
            this.spawnFloatingText(ally.x, ally.y, `+${skill.power}`, '#4ade80');
          }
        }
        break;
      }

      case 'hotfix_repair': {
        u.buffs.speedMult = 1.6;
        u.buffs.timer = skill.duration ?? 8;
        for (const b of this.buildings) {
          if (b.playerId === u.playerId && Math.hypot(b.tx + b.size / 2 - u.x, b.ty + b.size / 2 - u.y) <= skill.radius + 2) {
            b.hp = Math.min(b.maxHp, b.hp + skill.power);
            this.spawnFloatingText(b.tx + b.size / 2, b.ty + b.size / 2, `+${skill.power} FIX`, '#4ade80');
          }
        }
        break;
      }

      case 'shield_self': {
        u.buffs.invuln = true;
        u.buffs.timer = skill.duration ?? 5;
        u.hp = Math.min(u.maxHp, u.hp + skill.power);
        if (u.civId === 'hyperliquid') {
          player.resources.tvl += 75;
          this.spawnFloatingText(u.x, u.y, '+75 TVL', '#ffd166', true);
        }
        this.spawnBurst(u.x, u.y, '#ffd166', 14);
        break;
      }

      case 'tvl_drop': {
        player.resources.hype += skill.power;
        player.resources.tvl += Math.round(skill.power * 0.75);
        this.spawnFloatingText(u.x, u.y, `+${skill.power} HYPE +${Math.round(skill.power * 0.75)} TVL`, '#ffd166', true);
        this.spawnBurst(u.x, u.y, '#ffd166', 16);
        break;
      }

      case 'spawn_interns': {
        for (const ally of this.units) {
          if (ally.playerId === u.playerId && Math.hypot(ally.x - u.x, ally.y - u.y) <= skill.radius) {
            ally.hp = Math.min(ally.maxHp, ally.hp + skill.power);
          }
        }
        const pop = this.getPopulation(u.playerId);
        if (pop.used + 2 <= pop.cap + 2) {
          this.spawnUnit(u.playerId, 'shill', u.x + 1.1, u.y + 0.5);
          this.spawnUnit(u.playerId, 'shill', u.x - 1.1, u.y + 0.5);
          if (isHuman) this.addFeed('Onchain Summer spawned 2 CT Shills!', '#60a5fa');
        }
        break;
      }

      case 'debuff_weaken': {
        for (const foe of this.units) {
          if (this.isEnemy(u.playerId, foe.playerId) && Math.hypot(foe.x - u.x, foe.y - u.y) <= skill.radius) {
            foe.buffs.weakened = true;
            foe.buffs.atkMult = skill.power;
            foe.buffs.timer = skill.duration ?? 9;
            this.spawnFloatingText(foe.x, foe.y, 'HALVED!', '#fb923c');
          }
        }
        break;
      }

      case 'freeze_aoe': {
        const target = this.findNearestEnemyUnit(u.playerId, u.x, u.y, skill.range + 2);
        const cx = target ? target.x : u.x;
        const cy = target ? target.y : u.y;
        this.spawnRing(cx, cy, '#60c3ff', skill.radius);
        for (const foe of this.units) {
          if (this.isEnemy(u.playerId, foe.playerId) && Math.hypot(foe.x - cx, foe.y - cy) <= skill.radius) {
            foe.stunTimer = Math.max(foe.stunTimer, skill.duration ?? 3.5);
            foe.buffs.frozen = true;
            foe.buffs.timer = Math.max(foe.buffs.timer, skill.duration ?? 3.5);
            this.damageUnit(foe, skill.power, u, true);
            this.spawnFloatingText(foe.x, foe.y, 'CHALLENGED!', '#7dd3fc');
          }
        }
        break;
      }

      case 'execute_aoe': {
        for (const foe of [...this.units]) {
          if (this.isEnemy(u.playerId, foe.playerId) && Math.hypot(foe.x - u.x, foe.y - u.y) <= skill.radius) {
            const dmg = foe.hp / foe.maxHp < 0.4 ? foe.hp + 999 : skill.power;
            this.damageUnit(foe, dmg, u, true);
            if (dmg > skill.power) this.spawnFloatingText(foe.x, foe.y, 'LIQUIDATED!', '#ff4d6d', true);
          }
        }
        this.spawnBurst(u.x, u.y, '#50e3c2', 18);
        break;
      }

      case 'convert': {
        // Heal allies first
        for (const ally of this.units) {
          if (ally.playerId === u.playerId && Math.hypot(ally.x - u.x, ally.y - u.y) <= skill.radius) {
            ally.hp = Math.min(ally.maxHp, ally.hp + skill.power);
          }
        }
        // Convert nearest non-hero enemy unit!
        const victim = this.findNearestEnemyUnit(u.playerId, u.x, u.y, skill.range + 1, true);
        if (victim) {
          victim.playerId = u.playerId;
          victim.civId = u.civId;
          victim.selected = false;
          victim.state = 'idle';
          victim.targetUnitId = undefined;
          victim.targetBuildingId = undefined;
          this.spawnFloatingText(victim.x, victim.y, 'L2-LO! CONVERTED!', '#e879f9', true);
          this.spawnRing(victim.x, victim.y, '#e879f9', 2.2);
          if (isHuman) this.addFeed(`${u.name} converted ${victim.name} to ${civ.name}!`, '#e879f9');
        }
        break;
      }

      case 'sandwich_steal': {
        const foe = this.findNearestEnemyUnit(u.playerId, u.x, u.y, skill.range + 2);
        if (foe) {
          this.damageUnit(foe, skill.power, u, false);
          player.resources.tvl += 30;
          this.spawnFloatingText(foe.x, foe.y, '+30 TVL STOLEN', '#ffd166', true);
          this.spawnBurst(foe.x, foe.y, '#ffd166', 10);
        }
        break;
      }

      case 'damage_beam':
      case 'volley':
      case 'bombard':
      case 'cleave': {
        const foe = this.findNearestEnemyUnit(u.playerId, u.x, u.y, Math.max(skill.range, skill.radius) + 1.5);
        const foeB = !foe ? this.findNearestEnemyBuilding(u.playerId, u.x, u.y, Math.max(skill.range, skill.radius) + 2) : null;
        const cx = foe ? foe.x : foeB ? foeB.tx + foeB.size / 2 : u.x;
        const cy = foe ? foe.y : foeB ? foeB.ty + foeB.size / 2 : u.y;
        this.spawnRing(cx, cy, civ.accentColor, skill.radius);
        this.spawnBurst(cx, cy, civ.accentColor, 14);
        for (const target of [...this.units]) {
          if (this.isEnemy(u.playerId, target.playerId) && Math.hypot(target.x - cx, target.y - cy) <= skill.radius + 0.5) {
            this.damageUnit(target, skill.power, u, skill.effect === 'damage_beam');
          }
        }
        for (const tb of [...this.buildings]) {
          if (this.isEnemy(u.playerId, tb.playerId) && Math.hypot(tb.tx + tb.size / 2 - cx, tb.ty + tb.size / 2 - cy) <= skill.radius + 1.5) {
            this.damageBuilding(tb, skill.power * (skill.effect === 'bombard' ? 1.8 : 1.0), u);
          }
        }
        break;
      }
    }

    return true;
  }

  public isEnemy(p1: number, p2: number): boolean {
    if (p1 === p2) return false;
    return this.players[p1]?.team !== this.players[p2]?.team;
  }

  public findNearestResource(x: number, y: number, type?: ResourceType): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestD = Infinity;
    for (const r of this.resources) {
      if (r.amount <= 0) continue;
      if (type && r.type !== type) continue;
      const d = Math.hypot(r.tx + 0.5 - x, r.ty + 0.5 - y);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  public findNearestEnemyUnit(playerId: number, x: number, y: number, maxRange: number, excludeHero = false): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestD = maxRange;
    for (const u of this.units) {
      if (u.hp <= 0 || !this.isEnemy(playerId, u.playerId)) continue;
      if (excludeHero && u.isHero) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  public findNearestEnemyBuilding(playerId: number, x: number, y: number, maxRange: number): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestD = maxRange;
    for (const b of this.buildings) {
      if (b.hp <= 0 || !this.isEnemy(playerId, b.playerId)) continue;
      const d = Math.hypot(b.tx + b.size / 2 - x, b.ty + b.size / 2 - y) - b.size * 0.4;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  public update(rawDt: number) {
    if (this.paused || this.gameOver) return;
    const dt = Math.min(0.05, rawDt) * this.speedMult;
    this.elapsed += dt;

    if (this.moveMarker) {
      this.moveMarker.timer -= dt;
      if (this.moveMarker.timer <= 0) this.moveMarker = null;
    }
    if (this.alertPing) {
      this.alertPing.timer -= dt;
      if (this.alertPing.timer <= 0) this.alertPing = null;
    }

    this.updateBuildings(dt);
    this.updateUnits(dt);
    this.updateProjectiles(dt);
    this.updateParticles(dt);
    this.ai.update(this, dt);

    this.fogTimer -= dt;
    if (this.fogTimer <= 0) {
      this.fogTimer = 0.22;
      this.updateFog();
    }

    this.scoreTimer -= dt;
    if (this.scoreTimer <= 0) {
      this.scoreTimer = 0.75;
      this.updateScores();
      this.checkStoryBeats();
      this.checkObjectivesAndVictory();
    }
  }

  private updateBuildings(dt: number) {
    for (const b of this.buildings) {
      if (b.hp <= 0) continue;
      const player = this.players[b.playerId];
      const civ = CIVILIZATIONS[player.civId];

      if (!b.built) continue;

      // Passive Hype from Yield Farms and Base Validator Nodes
      if (b.kind === 'farm') {
        b.farmTimer += dt;
        if (b.farmTimer >= 3.0) {
          b.farmTimer = 0;
          player.resources.hype += 7;
          player.totalGathered += 7;
        }
      } else if (b.kind === 'node' && civ.bonuses.nodePassiveHype) {
        player.resources.hype += civ.bonuses.nodePassiveHype * dt;
      }

      // Wonder victory countdown
      if (b.kind === 'wonder') {
        if (player.wonderTimer <= 0) player.wonderTimer = 120;
        player.wonderTimer -= dt;
        if (player.wonderTimer <= 0 && !this.gameOver) {
          this.triggerGameOver(player.team, `${player.name} completed the Global Settlement Wonder!`);
        }
      }

      // Age Up progress
      if (b.ageUpProgress) {
        b.ageUpProgress.progress += dt;
        if (b.ageUpProgress.progress >= b.ageUpProgress.totalTime) {
          player.age = b.ageUpProgress.targetAge;
          b.ageUpProgress = undefined;
          // Upgrade existing units slightly on Age-up
          for (const u of this.units) {
            if (u.playerId === b.playerId) {
              u.maxHp = Math.round(u.maxHp * 1.1);
              u.hp = Math.min(u.maxHp, u.hp + 20);
              u.attack = Math.round(u.attack * 1.1);
              u.fightScore = computeUnitFightScore(u);
            }
          }
          this.addFeed(`${player.name} reached ${AGE_NAMES[player.age]}!`, '#ffd166');
          this.spawnRing(b.tx + b.size / 2, b.ty + b.size / 2, '#ffd166', 4.5);
          if (player.isHuman) sound.playAgeUp();
        }
      }

      // Research queue
      if (b.researchQueue.length > 0) {
        const cur = b.researchQueue[0];
        cur.progress += dt;
        if (cur.progress >= cur.totalTime) {
          b.researchQueue.shift();
          player.researchedTechs.push(cur.techId);
          const tech = TECH_TREE.find((t) => t.id === cur.techId);
          if (tech) {
            this.applyTechToExisting(b.playerId, tech.id);
            this.addFeed(`${player.name} researched ${tech.name}!`, '#98a8ff');
            if (player.isHuman) sound.playBuildComplete();
          }
        }
      }

      // Training queue
      if (b.trainQueue.length > 0) {
        const cur = b.trainQueue[0];
        cur.progress += dt;
        if (cur.progress >= cur.totalTime) {
          b.trainQueue.shift();
          const sx = b.tx + b.size / 2 + (Math.random() - 0.5) * 0.8;
          const sy = b.ty + b.size + 0.6;
          const unit = this.spawnUnit(b.playerId, cur.kind, sx, sy);
          if (Math.hypot(b.rallyX - sx, b.rallyY - sy) > 1.2) {
            unit.state = 'move';
            unit.targetX = b.rallyX + (Math.random() - 0.5);
            unit.targetY = b.rallyY + (Math.random() - 0.5);
          }
          if (player.isHuman) sound.playTrainComplete();
        }
      }

      // Defensive fire (HQ, Sentinel Tower, Mainnet Fortress)
      const st = BUILDING_STATS[b.kind];
      if (st.attack && st.range && st.attackCooldown) {
        b.attackTimer -= dt;
        if (b.attackTimer <= 0) {
          const cx = b.tx + b.size / 2;
          const cy = b.ty + b.size / 2;
          const target = this.findNearestEnemyUnit(b.playerId, cx, cy, st.range);
          if (target) {
            const fireMult = civ.bonuses.towerFireRateMult ?? 1;
            b.attackTimer = st.attackCooldown / fireMult;
            this.projectiles.push({
              id: this.nextId++,
              playerId: b.playerId,
              x: cx,
              y: cy,
              startX: cx,
              startY: cy,
              targetX: target.x,
              targetY: target.y,
              targetUnitId: target.id,
              speed: 13,
              damage: st.attack,
              color: civ.accentColor,
              style: b.kind === 'castle' ? 'orb' : 'arrow',
              progress: 0,
            });
          }
        }
      }
    }
  }

  private applyTechToExisting(playerId: number, techId: string) {
    const tech = TECH_TREE.find((t) => t.id === techId);
    if (!tech) return;
    for (const u of this.units) {
      if (u.playerId !== playerId) continue;
      if (u.kind !== 'dev') {
        if (tech.effect.meleeAtk) u.attack += tech.effect.meleeAtk;
        if (tech.effect.armor) u.armor += tech.effect.armor;
        if (tech.effect.unitHp) {
          const add = Math.round(u.maxHp * tech.effect.unitHp);
          u.maxHp += add;
          u.hp += add;
        }
      }
      if (tech.effect.speed) u.speed *= 1 + tech.effect.speed;
      u.fightScore = computeUnitFightScore(u);
    }
    if (tech.effect.buildingHp) {
      for (const b of this.buildings) {
        if (b.playerId === playerId) {
          const add = Math.round(b.maxHp * tech.effect.buildingHp);
          b.maxHp += add;
          b.hp += add;
        }
      }
    }
  }

  private updateUnits(dt: number) {
    for (const u of this.units) {
      if (u.hp <= 0) continue;

      // Cooldowns & buffs
      for (const sid of Object.keys(u.skillCooldowns)) {
        if (u.skillCooldowns[sid] > 0) u.skillCooldowns[sid] = Math.max(0, u.skillCooldowns[sid] - dt);
      }
      if (u.attackTimer > 0) u.attackTimer -= dt;
      if (u.attackAnim > 0) u.attackAnim = Math.max(0, u.attackAnim - dt * 3.4);
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt * 5.0);
      // Elastic decay of combat lunge & idle velocity damping
      u.lungeX *= Math.pow(0.02, dt);
      u.lungeY *= Math.pow(0.02, dt);
      if (u.state === 'idle' || u.state === 'hold') {
        u.vx *= Math.pow(0.005, dt);
        u.vy *= Math.pow(0.005, dt);
      }
      // Smooth angular heading interpolation
      let angleDiff = u.facing - u.smoothFacing;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      u.smoothFacing += angleDiff * Math.min(1, dt * 10);
      if (u.stunTimer > 0) {
        u.stunTimer -= dt;
        continue;
      }
      if (u.buffs.timer > 0) {
        u.buffs.timer -= dt;
        if (u.buffs.timer <= 0) {
          u.buffs = { speedMult: 1, atkMult: 1, armorAdd: 0, invuln: false, frozen: false, weakened: false, timer: 0 };
          u.fightScore = computeUnitFightScore(u);
        }
      }

      // Passive hero HP regen
      if (u.isHero && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + 2.2 * dt);
      }

      const effSpeed = u.speed * u.buffs.speedMult;

      // State Machine
      if (u.state === 'idle' || u.state === 'hold') {
        // Auto-acquire nearby enemies for military units
        if (u.kind !== 'dev') {
          const scanRange = u.state === 'hold' ? u.range : Math.max(u.range + 1, 6.2);
          const foe = this.findNearestEnemyUnit(u.playerId, u.x, u.y, scanRange);
          if (foe) {
            if (u.state === 'hold') {
              this.tryAttackUnit(u, foe);
            } else {
              u.state = 'attack';
              u.targetUnitId = foe.id;
            }
          }
        }
      } else if (u.state === 'move' || u.state === 'attackMove') {
        if (u.state === 'attackMove') {
          const foe = this.findNearestEnemyUnit(u.playerId, u.x, u.y, 6.5);
          if (foe) {
            u.state = 'attack';
            u.targetUnitId = foe.id;
            continue;
          }
          const foeB = this.findNearestEnemyBuilding(u.playerId, u.x, u.y, 6.5);
          if (foeB) {
            u.state = 'attack';
            u.targetBuildingId = foeB.id;
            continue;
          }
        }
        if (u.targetX !== undefined && u.targetY !== undefined) {
          const arrived = this.moveUnitToward(u, u.targetX, u.targetY, effSpeed, dt, 0.35);
          if (arrived) {
            u.state = 'idle';
            u.targetX = undefined;
            u.targetY = undefined;
          }
        } else {
          u.state = 'idle';
        }
      } else if (u.state === 'gather') {
        const node = this.resources.find((r) => r.id === u.targetResourceId && r.amount > 0);
        if (!node) {
          const next = this.findNearestResource(u.x, u.y, u.carryType);
          if (next) {
            u.targetResourceId = next.id;
          } else {
            u.state = u.carryAmount > 0 ? 'returnRes' : 'idle';
          }
          continue;
        }
        const arrived = this.moveUnitToward(u, node.tx + 0.5, node.ty + 0.5, effSpeed, dt, 1.35);
        if (arrived) {
          const player = this.players[u.playerId];
          const civ = CIVILIZATIONS[player.civId];
          let rate = 4.6 * u.trait.gatherMod * u.buffs.speedMult;
          if (player.researchedTechs.includes('rust_compiler')) rate *= 1.25;
          if (node.type === 'code' && civ.bonuses.gatherCodeMult) rate *= civ.bonuses.gatherCodeMult;
          if (node.type === 'compute' && civ.bonuses.gatherComputeMult) rate *= civ.bonuses.gatherComputeMult;

          u.gatherTimer += dt * rate;
          u.attackAnim = 0.6;
          if (u.gatherTimer >= 1) {
            const take = Math.min(Math.floor(u.gatherTimer), node.amount, u.maxCarry - u.carryAmount);
            u.gatherTimer -= take;
            node.amount -= take;
            u.carryType = node.type;
            u.carryAmount += take;
            if (u.carryAmount >= u.maxCarry || node.amount <= 0) {
              u.state = 'returnRes';
            }
          }
        }
      } else if (u.state === 'returnRes') {
        const dropoff = this.buildings
          .filter((b) => b.playerId === u.playerId && b.built && b.kind === 'hq')
          .sort((a, b) => Math.hypot(a.tx - u.x, a.ty - u.y) - Math.hypot(b.tx - u.x, b.ty - u.y))[0];
        if (!dropoff) {
          u.state = 'idle';
          continue;
        }
        const cx = dropoff.tx + dropoff.size / 2;
        const cy = dropoff.ty + dropoff.size / 2;
        const arrived = this.moveUnitToward(u, cx, cy, effSpeed, dt, dropoff.size * 0.65 + 0.7);
        if (arrived) {
          if (u.carryType && u.carryAmount > 0) {
            const p = this.players[u.playerId];
            p.resources[u.carryType] += u.carryAmount;
            p.totalGathered += u.carryAmount;
            this.grantXp(u, 4);
            if (u.playerId === 0) {
              this.spawnFloatingText(u.x, u.y, `+${u.carryAmount} ${u.carryType.toUpperCase()}`, '#fde68a');
            }
            u.carryAmount = 0;
          }
          if (u.targetResourceId) u.state = 'gather';
          else u.state = 'idle';
        }
      } else if (u.state === 'build') {
        const b = this.buildings.find((x) => x.id === u.targetBuildingId && x.hp > 0);
        if (!b || (b.built && b.hp >= b.maxHp)) {
          u.state = 'idle';
          u.targetBuildingId = undefined;
          continue;
        }
        const cx = b.tx + b.size / 2;
        const cy = b.ty + b.size / 2;
        const arrived = this.moveUnitToward(u, cx, cy, effSpeed, dt, b.size * 0.65 + 0.9);
        if (arrived) {
          const st = BUILDING_STATS[b.kind];
          u.attackAnim = 0.7;
          if (!b.built) {
            const inc = (dt / st.buildTime) * u.trait.gatherMod * u.buffs.speedMult;
            b.buildProgress = Math.min(1, b.buildProgress + inc);
            b.hp = Math.min(b.maxHp, b.hp + b.maxHp * inc);
            if (b.buildProgress >= 1) {
              b.built = true;
              b.hp = b.maxHp;
              this.grantXp(u, 18);
              this.spawnRing(cx, cy, '#4ade80', b.size);
              if (u.playerId === 0) {
                sound.playBuildComplete();
                this.addFeed(`${b.name} constructed by ${u.name}!`, '#4ade80');
              }
              u.state = 'idle';
            }
          } else {
            b.hp = Math.min(b.maxHp, b.hp + 28 * dt);
          }
        }
      } else if (u.state === 'attack') {
        if (u.targetUnitId !== undefined) {
          const foe = this.units.find((x) => x.id === u.targetUnitId && x.hp > 0 && this.isEnemy(u.playerId, x.playerId));
          if (!foe) {
            u.targetUnitId = undefined;
            const nextFoe = this.findNearestEnemyUnit(u.playerId, u.x, u.y, 7);
            if (nextFoe) {
              u.targetUnitId = nextFoe.id;
            } else {
              const nextB = this.findNearestEnemyBuilding(u.playerId, u.x, u.y, 7);
              if (nextB) u.targetBuildingId = nextB.id;
              else u.state = 'idle';
            }
            continue;
          }
          const dist = Math.hypot(foe.x - u.x, foe.y - u.y);
          if (dist <= u.range + 0.3) {
            u.facing = Math.atan2(foe.y - u.y, foe.x - u.x);
            this.tryAttackUnit(u, foe);
          } else {
            this.moveUnitToward(u, foe.x, foe.y, effSpeed, dt, u.range);
          }
        } else if (u.targetBuildingId !== undefined) {
          const tb = this.buildings.find((x) => x.id === u.targetBuildingId && x.hp > 0 && this.isEnemy(u.playerId, x.playerId));
          if (!tb) {
            u.targetBuildingId = undefined;
            u.state = 'idle';
            continue;
          }
          const cx = tb.tx + tb.size / 2;
          const cy = tb.ty + tb.size / 2;
          const dist = Math.hypot(cx - u.x, cy - u.y) - tb.size * 0.45;
          if (dist <= u.range + 0.35) {
            u.facing = Math.atan2(cy - u.y, cx - u.x);
            this.tryAttackBuilding(u, tb);
          } else {
            this.moveUnitToward(u, cx, cy, effSpeed, dt, u.range + tb.size * 0.45);
          }
        } else {
          u.state = 'idle';
        }
      }
    }

    // Soft separation between units so armies spread naturally
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (a.hp <= 0) continue;
      for (let j = i + 1; j < this.units.length; j++) {
        const b = this.units[j];
        if (b.hp <= 0) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const minD = 0.58;
        if (d2 > 0.0001 && d2 < minD * minD) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.38;
          const nx = (dx / d) * push;
          const ny = (dy / d) * push;
          if (!this.isBlockedTile(a.x - nx, a.y - ny)) {
            a.x -= nx;
            a.y -= ny;
          }
          if (!this.isBlockedTile(b.x + nx, b.y + ny)) {
            b.x += nx;
            b.y += ny;
          }
        }
      }
    }

    // Remove dead units & buildings
    this.units = this.units.filter((u) => u.hp > 0);
    this.buildings = this.buildings.filter((b) => b.hp > 0);
    this.resources = this.resources.filter((r) => r.amount > 0);
  }

  private isBlockedTile(x: number, y: number): boolean {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 1 || ty < 1 || tx >= this.mapSize - 1 || ty >= this.mapSize - 1) return true;
    return this.terrain[ty][tx] === 'water';
  }

  private lineCrossesWater(x0: number, y0: number, x1: number, y1: number): boolean {
    const steps = Math.min(18, Math.max(4, Math.ceil(Math.hypot(x1 - x0, y1 - y0))));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tx = Math.floor(x0 + (x1 - x0) * t);
      const ty = Math.floor(y0 + (y1 - y0) * t);
      if (tx >= 0 && ty >= 0 && tx < this.mapSize && ty < this.mapSize && this.terrain[ty][tx] === 'water') {
        return true;
      }
    }
    return false;
  }

  private moveUnitToward(u: UnitEntity, tx: number, ty: number, speed: number, dt: number, stopDist: number): boolean {
    const distToGoal = Math.hypot(tx - u.x, ty - u.y);
    if (distToGoal <= stopDist) {
      u.vx *= 0.6;
      u.vy *= 0.6;
      return true;
    }

    // Map-aware bridge routing: if direct path crosses any city river/canal, route via optimal bridge!
    let steerX = tx;
    let steerY = ty;
    if (this.bridges.length > 0 && distToGoal > 3.5 && this.lineCrossesWater(u.x, u.y, tx, ty)) {
      let bestBridge = this.bridges[0];
      let bestScore = Infinity;
      for (const br of this.bridges) {
        const sc = Math.hypot(br.x - u.x, br.y - u.y) + Math.hypot(tx - br.x, ty - br.y);
        if (sc < bestScore) {
          bestScore = sc;
          bestBridge = br;
        }
      }
      if (Math.hypot(bestBridge.x - u.x, bestBridge.y - u.y) > 2.0) {
        steerX = bestBridge.x;
        steerY = bestBridge.y;
      }
    }

    const dx = steerX - u.x;
    const dy = steerY - u.y;
    const d = Math.hypot(dx, dy) || 1;
    // Soft arrival easing near destination
    const ease = distToGoal < stopDist + 1.2 ? Math.max(0.35, (distToGoal - stopDist) / 1.2) : 1;
    const desiredVx = (dx / d) * speed * ease;
    const desiredVy = (dy / d) * speed * ease;

    // Fluid acceleration inertia (organic steering instead of instant robotic snaps)
    const accel = Math.min(1, dt * 8.5);
    u.vx += (desiredVx - u.vx) * accel;
    u.vy += (desiredVy - u.vy) * accel;

    const nx = u.x + u.vx * dt;
    const ny = u.y + u.vy * dt;

    if (!this.isBlockedTile(nx, ny)) {
      u.x = nx;
      u.y = ny;
    } else if (!this.isBlockedTile(nx, u.y)) {
      u.x = nx;
      u.vy *= 0.3;
    } else if (!this.isBlockedTile(u.x, ny)) {
      u.y = ny;
      u.vx *= 0.3;
    } else if (this.bridges.length > 0) {
      // Gently slide toward nearest bridge
      const br = this.bridges.reduce((a, b) =>
        Math.hypot(b.x - u.x, b.y - u.y) < Math.hypot(a.x - u.x, a.y - u.y) ? b : a,
      );
      const bdx = br.x - u.x;
      const bdy = br.y - u.y;
      const bd = Math.hypot(bdx, bdy) || 1;
      u.x += (bdx / bd) * speed * dt * 0.7;
      u.y += (bdy / bd) * speed * dt * 0.7;
    }

    const actualSpd = Math.hypot(u.vx, u.vy);
    u.facing = Math.atan2(dy, dx);
    u.animPhase += dt * Math.max(1.2, actualSpd) * 3.6;

    // Organic marching dust puffs behind feet & galloping horses
    u.dustTimer -= dt;
    if (u.dustTimer <= 0 && actualSpd > 1.2) {
      u.dustTimer = u.kind === 'raider' ? 0.16 : 0.32;
      this.particles.push({
        x: u.x - (u.vx / (actualSpd || 1)) * 0.2,
        y: u.y - (u.vy / (actualSpd || 1)) * 0.2,
        z: 0.05,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        vz: 0.55 + Math.random() * 0.4,
        color: 'rgba(186, 168, 134, 0.55)',
        size: u.kind === 'raider' ? 3.2 : 2.1,
        life: 0.36,
        maxLife: 0.36,
      });
    }
    return false;
  }

  private tryAttackUnit(attacker: UnitEntity, target: UnitEntity) {
    if (attacker.attackTimer > 0) return;
    attacker.attackTimer = attacker.attackCooldown;
    attacker.attackAnim = 1;

    const civ = CIVILIZATIONS[attacker.civId];
    let dmg = attacker.attack * attacker.buffs.atkMult;
    const critChance = 0.08 + (civ.bonuses.critChanceBonus ?? 0);
    const isCrit = Math.random() < critChance;
    if (isCrit) dmg *= 1.55;
    if (attacker.executeMult && target.hp / target.maxHp < 0.5) dmg *= attacker.executeMult;

    if (attacker.isRanged) {
      if (attacker.playerId === 0) sound.playArrow();
      this.projectiles.push({
        id: this.nextId++,
        playerId: attacker.playerId,
        x: attacker.x,
        y: attacker.y,
        startX: attacker.x,
        startY: attacker.y,
        targetX: target.x,
        targetY: target.y,
        targetUnitId: target.id,
        speed: attacker.kind === 'catapult' ? 8.5 : 14,
        damage: dmg,
        color: civ.accentColor,
        style: attacker.kind === 'catapult' ? 'boulder' : attacker.kind === 'unique' || attacker.isHero ? 'orb' : 'arrow',
        aoeRadius: attacker.kind === 'catapult' ? 1.8 : undefined,
        ignoreArmor: attacker.ignoreArmor,
        attackerUnitId: attacker.id,
        progress: 0,
      });
    } else {
      if (attacker.playerId === 0) sound.playSword();
      // Dynamic physical lunge toward target + curved steel/energy slash arc!
      const dx = target.x - attacker.x;
      const dy = target.y - attacker.y;
      const d = Math.hypot(dx, dy) || 1;
      attacker.lungeX = (dx / d) * 0.34;
      attacker.lungeY = (dy / d) * 0.34;
      this.particles.push({
        x: (attacker.x + target.x) * 0.5,
        y: (attacker.y + target.y) * 0.5,
        z: 0.7,
        vx: 0,
        vy: 0,
        vz: 0,
        color: attacker.isHero ? '#fde047' : civ.accentColor,
        size: attacker.isHero ? 26 : 18,
        life: 0.22,
        maxLife: 0.22,
        slashAngle: Math.atan2(dy, dx),
      });
      this.damageUnit(target, dmg, attacker, !!attacker.ignoreArmor, isCrit);
      if (attacker.stealTvlOnHit) {
        this.players[attacker.playerId].resources.tvl += attacker.stealTvlOnHit;
      }
      if (attacker.stunChance && Math.random() < attacker.stunChance) {
        target.stunTimer = Math.max(target.stunTimer, 1.3);
        this.spawnFloatingText(target.x, target.y, 'STUN!', '#60c3ff');
      }
    }
  }

  private tryAttackBuilding(attacker: UnitEntity, target: BuildingEntity) {
    if (attacker.attackTimer > 0) return;
    attacker.attackTimer = attacker.attackCooldown;
    attacker.attackAnim = 1;

    const civ = CIVILIZATIONS[attacker.civId];
    const siegeMult = (attacker.bonusVsBuildings ?? 1) * (civ.bonuses.siegeBuildingDmgMult ?? 1);
    const dmg = attacker.attack * attacker.buffs.atkMult * siegeMult;

    if (attacker.isRanged) {
      this.projectiles.push({
        id: this.nextId++,
        playerId: attacker.playerId,
        x: attacker.x,
        y: attacker.y,
        startX: attacker.x,
        startY: attacker.y,
        targetX: target.tx + target.size / 2,
        targetY: target.ty + target.size / 2,
        targetBuildingId: target.id,
        speed: attacker.kind === 'catapult' ? 8.5 : 14,
        damage: dmg,
        color: civ.accentColor,
        style: attacker.kind === 'catapult' ? 'boulder' : 'arrow',
        bonusVsBuildings: 1,
        attackerUnitId: attacker.id,
        progress: 0,
      });
    } else {
      if (attacker.playerId === 0) sound.playSword();
      this.damageBuilding(target, dmg, attacker);
    }
  }

  public damageUnit(target: UnitEntity, rawDmg: number, attacker?: UnitEntity, ignoreArmor = false, isCrit = false) {
    if (target.hp <= 0) return;
    if (target.buffs.invuln) {
      this.spawnFloatingText(target.x, target.y, 'IMMUNE', '#ffd166');
      return;
    }

    const armor = ignoreArmor ? 0 : target.armor + target.buffs.armorAdd;
    const finalDmg = Math.max(2, Math.round(rawDmg - armor * 0.7));
    target.hp -= finalDmg;
    target.hitFlash = 1.0;
    if (attacker) {
      const kdx = target.x - attacker.x;
      const kdy = target.y - attacker.y;
      const kd = Math.hypot(kdx, kdy) || 1;
      target.lungeX += (kdx / kd) * 0.14;
      target.lungeY += (kdy / kd) * 0.14;
    }

    this.spawnFloatingText(
      target.x,
      target.y,
      isCrit ? `CRIT -${finalDmg}!` : `-${finalDmg}`,
      isCrit ? '#ffd166' : target.playerId === 0 ? '#ff6b6b' : '#ffffff',
      isCrit,
    );
    this.spawnBurst(target.x, target.y, isCrit ? '#ffd166' : '#ef4444', isCrit ? 8 : 4);

    if (target.playerId === 0 && !this.alertPing) {
      this.alertPing = { x: target.x, y: target.y, timer: 4 };
    }

    if (target.hp <= 0) {
      this.spawnBurst(target.x, target.y, CIVILIZATIONS[target.civId].primaryColor, 14);
      if (attacker) {
        attacker.kills += 1;
        this.grantXp(attacker, target.isHero ? 120 : 35);
        const atkPlayer = this.players[attacker.playerId];
        atkPlayer.totalKills += 1;
        const atkCiv = CIVILIZATIONS[atkPlayer.civId];
        if (atkCiv.bonuses.killTvlBounty) {
          atkPlayer.resources.tvl += atkCiv.bonuses.killTvlBounty;
          if (attacker.playerId === 0) {
            this.spawnFloatingText(target.x, target.y, `+${atkCiv.bonuses.killTvlBounty} TVL`, '#50e3c2');
          }
        }
      }
      if (target.isHero) {
        this.addFeed(`💀 ${target.name} has fallen! (Respawn at Mainnet Fortress)`, '#ff6b6b');
        sound.playHorn();
      }
    }
  }

  public damageBuilding(target: BuildingEntity, rawDmg: number, attacker?: UnitEntity) {
    if (target.hp <= 0) return;
    const finalDmg = Math.max(3, Math.round(rawDmg - target.armor * 0.5));
    target.hp -= finalDmg;
    const cx = target.tx + target.size / 2;
    const cy = target.ty + target.size / 2;
    this.spawnBurst(cx, cy, '#fb923c', 5);

    if (target.playerId === 0 && !this.alertPing) {
      this.alertPing = { x: cx, y: cy, timer: 5 };
      sound.playHorn();
    }

    if (target.hp <= 0) {
      this.spawnRing(cx, cy, '#f97316', target.size * 1.4);
      this.spawnBurst(cx, cy, '#f97316', 22);
      if (attacker) this.grantXp(attacker, 60);
      this.addFeed(`🔥 ${CIVILIZATIONS[target.civId].name}'s ${target.name} destroyed!`, '#fb923c');
      if (target.kind === 'wonder') {
        this.players[target.playerId].wonderTimer = 0;
      }
    }
  }

  private grantXp(u: UnitEntity, amount: number) {
    u.xp += amount;
    const needed = u.level * 70;
    if (u.xp >= needed && u.level < 5) {
      u.xp -= needed;
      u.level += 1;
      u.maxHp = Math.round(u.maxHp * 1.12);
      u.hp = Math.min(u.maxHp, u.hp + 25);
      u.attack = Math.round(u.attack * 1.12);
      u.armor += 1;
      this.spawnFloatingText(u.x, u.y, `LEVEL ${u.level}!`, '#ffd166', true);
      this.spawnRing(u.x, u.y, '#ffd166', 1.6);
    }
    u.fightScore = computeUnitFightScore(u);
  }

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (p.targetUnitId !== undefined) {
        const tu = this.units.find((u) => u.id === p.targetUnitId && u.hp > 0);
        if (tu) {
          p.targetX = tu.x;
          p.targetY = tu.y;
        }
      }
      const dx = p.targetX - p.x;
      const dy = p.targetY - p.y;
      const dist = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (dist <= step + 0.25) {
        p.progress = 1;
        const attacker = p.attackerUnitId ? this.units.find((u) => u.id === p.attackerUnitId) : undefined;
        if (p.aoeRadius) {
          this.spawnRing(p.targetX, p.targetY, '#fb923c', p.aoeRadius);
          for (const foe of [...this.units]) {
            if (this.isEnemy(p.playerId, foe.playerId) && Math.hypot(foe.x - p.targetX, foe.y - p.targetY) <= p.aoeRadius) {
              this.damageUnit(foe, p.damage, attacker, !!p.ignoreArmor);
            }
          }
        } else if (p.targetUnitId !== undefined) {
          const tu = this.units.find((u) => u.id === p.targetUnitId);
          if (tu) this.damageUnit(tu, p.damage, attacker, !!p.ignoreArmor);
        }
        if (p.targetBuildingId !== undefined) {
          const tb = this.buildings.find((b) => b.id === p.targetBuildingId);
          if (tb) this.damageBuilding(tb, p.damage, attacker);
        }
      } else {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.progress < 1);
  }

  private updateParticles(dt: number) {
    for (const p of this.particles) {
      p.life -= dt;
      if (!p.ring) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z = Math.max(0, p.z + p.vz * dt);
        p.vz -= 12 * dt;
      }
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    for (const ft of this.floatingTexts) {
      ft.life -= dt;
      ft.z += 1.4 * dt;
    }
    this.floatingTexts = this.floatingTexts.filter((ft) => ft.life > 0);
  }

  public spawnBurst(x: number, y: number, color: string, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 2.2;
      this.particles.push({
        x,
        y,
        z: 0.4,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: 2 + Math.random() * 3,
        color,
        size: 2.5 + Math.random() * 2.5,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
      });
    }
  }

  public spawnRing(x: number, y: number, color: string, maxRadius: number) {
    this.particles.push({
      x,
      y,
      z: 0.1,
      vx: 0,
      vy: 0,
      vz: 0,
      color,
      size: 2,
      life: 0.55,
      maxLife: 0.55,
      ring: true,
      ringMaxRadius: maxRadius,
    });
  }

  public spawnFloatingText(x: number, y: number, text: string, color: string, bold = false) {
    this.floatingTexts.push({
      x,
      y,
      z: 1.0,
      text,
      color,
      life: 1.35,
      maxLife: 1.35,
      bold,
    });
  }

  private updateFog() {
    // Demote visible (2) to explored (1)
    for (let i = 0; i < this.fog.length; i++) {
      if (this.fog[i] === 2) this.fog[i] = 1;
    }
    const reveal = (cx: number, cy: number, r: number) => {
      const r2 = r * r;
      const minX = Math.max(0, Math.floor(cx - r));
      const maxX = Math.min(this.mapSize - 1, Math.ceil(cx + r));
      const minY = Math.max(0, Math.floor(cy - r));
      const maxY = Math.min(this.mapSize - 1, Math.ceil(cy + r));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = x - cx;
          const dy = y - cy;
          if (dx * dx + dy * dy <= r2) {
            this.fog[y * this.mapSize + x] = 2;
          }
        }
      }
    };
    for (const u of this.units) {
      if (u.playerId === 0) reveal(u.x, u.y, u.sight);
    }
    for (const b of this.buildings) {
      if (b.playerId === 0) reveal(b.tx + b.size / 2, b.ty + b.size / 2, b.sight + 2);
    }
    this.fogVersion++;
  }

  private updateScores() {
    for (const p of this.players) {
      const myUnits = this.units.filter((u) => u.playerId === p.id);
      const myBuildings = this.buildings.filter((b) => b.playerId === p.id && b.built);
      const milScore = myUnits.reduce((sum, u) => sum + (u.kind === 'dev' ? 0 : u.fightScore), 0);
      const ecoScore =
        Math.round((p.resources.hype + p.resources.code + p.resources.tvl + p.resources.compute) * 0.4) +
        myBuildings.length * 220 +
        p.age * 700 +
        p.researchedTechs.length * 300;
      p.militaryScore = milScore;
      p.economyScore = ecoScore;
      p.score = milScore + ecoScore + p.totalKills * 120;
    }
  }

  private checkStoryBeats() {
    const human = this.players[0];
    for (const beat of this.storyBeats) {
      if (beat.triggered) continue;
      let fire = false;
      const trig = beat.trigger;
      switch (trig.type) {
        case 'start':
          fire = true;
          break;
        case 'time':
          fire = this.elapsed >= trig.seconds;
          break;
        case 'age':
          fire = human.age >= trig.age;
          break;
        case 'kills':
          fire = human.totalKills >= trig.count;
          break;
        case 'building':
          fire = this.buildings.some((b) => b.playerId === 0 && b.built && b.kind === trig.kind);
          break;
        case 'fightScore':
          fire = human.militaryScore >= trig.score;
          break;
      }
      if (fire) {
        beat.triggered = true;
        this.storyHistory.push(beat);
        this.applyStoryEffect(beat);
        if (this.onStoryBeat) this.onStoryBeat(beat);
      }
    }
  }

  private applyStoryEffect(beat: StoryBeat) {
    if (!beat.effect) return;
    const human = this.players[0];
    if (beat.effect.type === 'gift') {
      human.resources.hype += beat.effect.resources.hype ?? 0;
      human.resources.code += beat.effect.resources.code ?? 0;
      human.resources.tvl += beat.effect.resources.tvl ?? 0;
      human.resources.compute += beat.effect.resources.compute ?? 0;
    } else if (beat.effect.type === 'ally_reinforcement') {
      const hq = this.buildings.find((b) => b.playerId === 0 && b.kind === 'hq');
      const sx = hq ? hq.tx + 2 : 12;
      const sy = hq ? hq.ty + 4 : this.mapSize - 10;
      beat.effect.units.forEach((kind, i) => {
        this.spawnUnit(0, kind, sx + i * 1.1, sy);
      });
      this.addFeed(beat.effect.message, '#4ade80');
      sound.playAgeUp();
    } else if (beat.effect.type === 'enemy_raid') {
      const enemy = this.players.find((p) => !p.isHuman && !p.defeated);
      const enemyHq = enemy ? this.buildings.find((b) => b.playerId === enemy.id && b.kind === 'hq') : null;
      const humanHq = this.buildings.find((b) => b.playerId === 0 && b.kind === 'hq');
      if (enemy && enemyHq && humanHq) {
        beat.effect.units.forEach((kind, i) => {
          const u = this.spawnUnit(enemy.id, kind, enemyHq.tx + i * 0.9, enemyHq.ty + 4);
          u.state = 'attackMove';
          u.targetX = humanHq.tx + 1.5;
          u.targetY = humanHq.ty + 1.5;
        });
        this.addFeed(`⚠️ ${beat.effect.message}`, '#ff6b6b');
        sound.playHorn();
      }
    }
  }

  private checkObjectivesAndVictory() {
    const human = this.players[0];
    for (const obj of this.objectives) {
      if (obj.completed) continue;
      const chk = obj.check;
      switch (chk.type) {
        case 'age':
          obj.completed = human.age >= chk.age;
          break;
        case 'building':
          obj.completed =
            this.buildings.filter((b) => b.playerId === 0 && b.built && b.kind === chk.kind).length >=
            chk.count;
          break;
        case 'kills':
          obj.completed = human.totalKills >= chk.count;
          break;
        case 'fightScore':
          obj.completed = human.militaryScore >= chk.score;
          break;
        case 'survive':
          obj.completed = this.elapsed >= chk.seconds;
          break;
        case 'destroy_enemy_hq':
          obj.completed = !this.buildings.some((b) => this.isEnemy(0, b.playerId) && b.kind === 'hq');
          break;
      }
    }

    // Check enemy defeat
    for (const p of this.players) {
      if (p.defeated) continue;
      const hasHq = this.buildings.some((b) => b.playerId === p.id && b.kind === 'hq');
      if (!hasHq) {
        p.defeated = true;
        this.addFeed(`🏴 ${p.name} has been liquidated!`, p.isHuman ? '#ff6b6b' : '#4ade80');
      }
    }

    if (human.defeated) {
      this.triggerGameOver(1, 'Your Founder HQ was destroyed. Your chain has forked into oblivion.');
      return;
    }

    const anyEnemyAlive = this.players.some((p) => !p.isHuman && !p.defeated);
    if (!anyEnemyAlive) {
      this.triggerGameOver(0, 'All rival blockchain empires have been liquidated! Consensus belongs to you.');
    }
  }

  private triggerGameOver(winnerTeam: number, reason: string) {
    this.gameOver = { winnerTeam, reason };
    if (winnerTeam === 0) sound.playVictory();
    else sound.playDefeat();
    if (this.onGameOver) this.onGameOver(winnerTeam, reason);
  }

  // Player Command helpers
  public clearSelection() {
    for (const u of this.units) u.selected = false;
    for (const b of this.buildings) b.selected = false;
  }

  public getSelectedUnits(): UnitEntity[] {
    return this.units.filter((u) => u.playerId === 0 && u.selected);
  }

  public getSelectedBuilding(): BuildingEntity | undefined {
    return this.buildings.find((b) => b.playerId === 0 && b.selected);
  }

  public commandRightClick(worldX: number, worldY: number, attackMove = false) {
    const selected = this.getSelectedUnits();
    if (selected.length === 0) {
      // Set rally point if building selected
      const b = this.getSelectedBuilding();
      if (b) {
        b.rallyX = worldX;
        b.rallyY = worldY;
        this.moveMarker = { x: worldX, y: worldY, color: '#60a5fa', timer: 0.7 };
        sound.playSelect();
      }
      return;
    }

    // 1. Check enemy unit under cursor
    const enemyUnit = this.units.find(
      (u) => this.isEnemy(0, u.playerId) && Math.hypot(u.x - worldX, u.y - worldY) < 1.15,
    );
    if (enemyUnit) {
      for (const u of selected) {
        u.state = 'attack';
        u.targetUnitId = enemyUnit.id;
        u.targetBuildingId = undefined;
      }
      this.moveMarker = { x: enemyUnit.x, y: enemyUnit.y, color: '#ff4d6d', timer: 0.8 };
      sound.playAttackOrder();
      return;
    }

    // 2. Check enemy building under cursor
    const enemyB = this.buildings.find(
      (b) =>
        this.isEnemy(0, b.playerId) &&
        worldX >= b.tx - 0.3 &&
        worldX <= b.tx + b.size + 0.3 &&
        worldY >= b.ty - 0.3 &&
        worldY <= b.ty + b.size + 0.3,
    );
    if (enemyB) {
      for (const u of selected) {
        u.state = 'attack';
        u.targetBuildingId = enemyB.id;
        u.targetUnitId = undefined;
      }
      this.moveMarker = { x: enemyB.tx + enemyB.size / 2, y: enemyB.ty + enemyB.size / 2, color: '#ff4d6d', timer: 0.8 };
      sound.playAttackOrder();
      return;
    }

    // 3. Check friendly unfinished/damaged building for Devs
    const friendlyB = this.buildings.find(
      (b) =>
        b.playerId === 0 &&
        (!b.built || b.hp < b.maxHp) &&
        worldX >= b.tx - 0.3 &&
        worldX <= b.tx + b.size + 0.3 &&
        worldY >= b.ty - 0.3 &&
        worldY <= b.ty + b.size + 0.3,
    );
    const devs = selected.filter((u) => u.kind === 'dev');
    if (friendlyB && devs.length > 0) {
      for (const d of devs) {
        d.state = 'build';
        d.targetBuildingId = friendlyB.id;
      }
      this.moveMarker = { x: friendlyB.tx + friendlyB.size / 2, y: friendlyB.ty + friendlyB.size / 2, color: '#4ade80', timer: 0.7 };
      sound.playMove();
      return;
    }

    // 4. Check resource node for Devs
    const res = this.resources.find(
      (r) => r.amount > 0 && Math.hypot(r.tx + 0.5 - worldX, r.ty + 0.5 - worldY) < 1.25,
    );
    if (res && devs.length > 0) {
      for (const d of devs) {
        d.state = 'gather';
        d.targetResourceId = res.id;
      }
      this.moveMarker = { x: res.tx + 0.5, y: res.ty + 0.5, color: '#facc15', timer: 0.7 };
      sound.playMove();
      return;
    }

    // 5. Formation move / attack-move
    const cols = Math.ceil(Math.sqrt(selected.length));
    selected.forEach((u, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      u.state = attackMove ? 'attackMove' : 'move';
      u.targetX = Math.max(1.5, Math.min(this.mapSize - 1.5, worldX + (col - cols / 2) * 0.95));
      u.targetY = Math.max(1.5, Math.min(this.mapSize - 1.5, worldY + (row - cols / 2) * 0.95));
      u.targetUnitId = undefined;
      u.targetBuildingId = undefined;
    });
    this.moveMarker = { x: worldX, y: worldY, color: attackMove ? '#ff4d6d' : '#4ade80', timer: 0.7 };
    if (attackMove) sound.playAttackOrder();
    else sound.playMove();
  }
}
