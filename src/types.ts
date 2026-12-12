export type CivId = 'ethereum' | 'solana' | 'bitcoin' | 'base' | 'hyperliquid' | 'arbitrum';

export type CityMapId = 'manhattan' | 'venice' | 'singapore' | 'constantinople' | 'kyoto';

export interface MapLandmark {
  name: string;
  tx: number;
  ty: number;
}

export type ResourceType = 'hype' | 'code' | 'tvl' | 'compute';

export interface Resources {
  hype: number;    // Food equivalent (Airdrop bushes / Farms)
  code: number;    // Wood equivalent (Open-Source Forests)
  tvl: number;     // Gold equivalent (Liquidity Veins)
  compute: number; // Stone equivalent (Validator Quarries)
}

export type AgeIndex = 0 | 1 | 2 | 3; // Whitepaper, Testnet, Mainnet, Hyperstructure

export type Difficulty = 'testnet' | 'mainnet' | 'bear';

export type UnitKind =
  | 'dev'          // Villager (gathers, builds, repairs)
  | 'knight'       // Solidity Knight (melee infantry)
  | 'shill'        // CT Shill (ranged archer)
  | 'raider'       // MEV Raider (fast cavalry)
  | 'auditor'      // Security Auditor (monk: heals & converts enemies "L2-LO!")
  | 'catapult'     // Governance Catapult (siege weapon)
  | 'unique'       // Civilization Unique Unit
  | 'hero';        // Named Civilization Hero

export type BuildingKind =
  | 'hq'           // Town Center (Founder HQ)
  | 'node'         // House (Validator Node, +5 pop)
  | 'farm'         // Yield Farm (generates Hype)
  | 'barracks'     // Dev Dojo (trains Knights & Raiders)
  | 'studio'       // CT Studio (trains Shills)
  | 'auditLab'     // Audit Lab (trains Auditors & researches Techs)
  | 'foundry'      // Siege Foundry (trains Catapults)
  | 'tower'        // Watchtower / Sentinel Node (auto-fires arrows)
  | 'castle'       // Mainnet Fortress (trains Unique Units & respawns Hero, strong defense)
  | 'wonder';      // Global Settlement Layer (Wonder victory!)

export interface SkillDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  cooldown: number;      // seconds
  range: number;         // tiles (0 = self/AoE around self)
  radius: number;        // AoE radius in tiles
  effect:
    | 'heal_aoe'
    | 'buff_speed_armor'
    | 'buff_frenzy'
    | 'damage_beam'
    | 'debuff_weaken'
    | 'shield_self'
    | 'spawn_interns'
    | 'tvl_drop'
    | 'execute_aoe'
    | 'freeze_aoe'
    | 'gather_burst'
    | 'hotfix_repair'
    | 'volley'
    | 'cleave'
    | 'sandwich_steal'
    | 'convert'
    | 'bombard';
  power: number;
  duration?: number;
}

export interface CharacterTrait {
  name: string;
  badge: string;
  atkMod: number;     // multiplier e.g. 1.12
  hpMod: number;
  speedMod: number;
  gatherMod: number;
  fsBonus: number;    // flat fight score bonus
  lore: string;
}

export interface CivBonus {
  gatherCodeMult?: number;
  gatherHypeMult?: number;
  gatherTvlMult?: number;
  gatherComputeMult?: number;
  unitSpeedMult?: number;
  attackSpeedMult?: number;
  trainSpeedMult?: number;
  buildingHpMult?: number;
  siegeBuildingDmgMult?: number;
  techSpeedMult?: number;
  devCostMult?: number;
  militaryTvlCostMult?: number;
  critChanceBonus?: number;
  killTvlBounty?: number;
  towerFireRateMult?: number;
  nodePassiveHype?: number;
  startingHypeBonus?: number;
  auditorRangeBonus?: number;
}

export interface CivDef {
  id: CivId;
  name: string;
  subtitle: string;
  emblem: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  architectureStyle: string;
  bonusesText: string[];
  bonuses: CivBonus;
  uniqueUnit: {
    name: string;
    role: string;
    icon: string;
    hp: number;
    attack: number;
    armor: number;
    range: number;
    speed: number;
    attackCooldown: number;
    cost: Resources;
    trainTime: number;
    bonusVsBuildings?: number;
    stealTvlOnHit?: number;
    ignoreArmor?: boolean;
    executeMult?: number;
    stunChance?: number;
    skill: SkillDef;
  };
  hero: {
    name: string;
    title: string;
    emblem: string;
    quote: string;
    hp: number;
    attack: number;
    armor: number;
    range: number;
    speed: number;
    attackCooldown: number;
    skills: [SkillDef, SkillDef];
  };
  characterNames: string[];
}

export interface UnitStats {
  kind: UnitKind;
  name: string;
  icon: string;
  hp: number;
  attack: number;
  armor: number;
  range: number;
  speed: number;
  attackCooldown: number;
  sight: number;
  cost: Resources;
  trainTime: number;
  minAge: AgeIndex;
  popCost: number;
  isRanged?: boolean;
  bonusVsBuildings?: number;
  skill: SkillDef;
}

export interface BuildingStats {
  kind: BuildingKind;
  name: string;
  icon: string;
  size: number; // footprint in tiles (2 or 3)
  hp: number;
  armor: number;
  sight: number;
  cost: Resources;
  buildTime: number;
  minAge: AgeIndex;
  popProvided: number;
  attack?: number;
  range?: number;
  attackCooldown?: number;
  trains?: UnitKind[];
  description: string;
}

export interface TechDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  minAge: AgeIndex;
  cost: Resources;
  researchTime: number;
  building: BuildingKind;
  effect: {
    meleeAtk?: number;
    rangedAtk?: number;
    armor?: number;
    gatherRate?: number;
    unitHp?: number;
    buildingHp?: number;
    speed?: number;
  };
}

export type TileTerrain = 'grass' | 'dirt' | 'water' | 'bridge' | 'sand';

export interface ResourceNode {
  id: number;
  type: ResourceType;
  tx: number;
  ty: number;
  amount: number;
  maxAmount: number;
  variant: number;
}

export interface UnitEntity {
  id: number;
  playerId: number;
  civId: CivId;
  kind: UnitKind;
  name: string;
  title: string;
  trait: CharacterTrait;
  x: number; // world tile float coords
  y: number;
  vx: number;
  vy: number;
  facing: number; // radians
  hp: number;
  maxHp: number;
  attack: number;
  armor: number;
  range: number;
  speed: number;
  attackCooldown: number;
  attackTimer: number;
  sight: number;
  level: number;
  xp: number;
  kills: number;
  fightScore: number;
  // State machine
  state: 'idle' | 'move' | 'attackMove' | 'gather' | 'returnRes' | 'build' | 'attack' | 'hold' | 'convert';
  targetX?: number;
  targetY?: number;
  targetUnitId?: number;
  targetBuildingId?: number;
  targetResourceId?: number;
  carryType?: ResourceType;
  carryAmount: number;
  maxCarry: number;
  gatherTimer: number;
  // Skills & buffs
  skills: SkillDef[];
  skillCooldowns: Record<string, number>;
  buffs: {
    speedMult: number;
    atkMult: number;
    armorAdd: number;
    invuln: boolean;
    frozen: boolean;
    weakened: boolean;
    timer: number;
  };
  // Animation & fluid motion
  animPhase: number;
  attackAnim: number;
  lungeX: number;
  lungeY: number;
  hitFlash: number;
  dustTimer: number;
  smoothFacing: number;
  selected: boolean;
  controlGroup?: number;
  // Unique flags
  isHero?: boolean;
  isRanged?: boolean;
  bonusVsBuildings?: number;
  stealTvlOnHit?: number;
  ignoreArmor?: boolean;
  executeMult?: number;
  stunChance?: number;
  stunTimer: number;
  convertProgress: number;
}

export interface TrainQueueItem {
  kind: UnitKind;
  progress: number;
  totalTime: number;
}

export interface ResearchQueueItem {
  techId: string;
  progress: number;
  totalTime: number;
}

export interface BuildingEntity {
  id: number;
  playerId: number;
  civId: CivId;
  kind: BuildingKind;
  name: string;
  tx: number; // top-left tile
  ty: number;
  size: number;
  hp: number;
  maxHp: number;
  armor: number;
  sight: number;
  built: boolean;
  buildProgress: number; // 0..1
  rallyX: number;
  rallyY: number;
  trainQueue: TrainQueueItem[];
  researchQueue: ResearchQueueItem[];
  ageUpProgress?: { targetAge: AgeIndex; progress: number; totalTime: number };
  attackTimer: number;
  farmTimer: number;
  selected: boolean;
}

export interface Projectile {
  id: number;
  playerId: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetUnitId?: number;
  targetBuildingId?: number;
  speed: number;
  damage: number;
  color: string;
  style: 'arrow' | 'orb' | 'boulder' | 'beam' | 'coin';
  aoeRadius?: number;
  ignoreArmor?: boolean;
  bonusVsBuildings?: number;
  attackerUnitId?: number;
  progress: number;
}

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  ring?: boolean;
  ringMaxRadius?: number;
  slashAngle?: number;
}

export interface FloatingText {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  bold?: boolean;
}

export interface PlayerState {
  id: number;
  name: string;
  civId: CivId;
  isHuman: boolean;
  team: number;
  resources: Resources;
  age: AgeIndex;
  researchedTechs: string[];
  score: number;
  militaryScore: number;
  economyScore: number;
  totalKills: number;
  totalGathered: number;
  defeated: boolean;
  wonderTimer: number; // counts down to 0 when Wonder built
  heroRespawnTimer: number;
}

export interface StoryBeat {
  id: string;
  trigger:
    | { type: 'start' }
    | { type: 'time'; seconds: number }
    | { type: 'age'; age: AgeIndex }
    | { type: 'kills'; count: number }
    | { type: 'building'; kind: BuildingKind }
    | { type: 'fightScore'; score: number };
  speaker: string;
  role: string;
  emblem: string;
  color: string;
  text: string;
  effect?:
    | { type: 'gift'; resources: Partial<Resources> }
    | { type: 'enemy_raid'; units: UnitKind[]; message: string }
    | { type: 'ally_reinforcement'; units: UnitKind[]; message: string };
  triggered?: boolean;
}

export interface StoryObjective {
  id: string;
  label: string;
  check:
    | { type: 'age'; age: AgeIndex }
    | { type: 'building'; kind: BuildingKind; count: number }
    | { type: 'kills'; count: number }
    | { type: 'fightScore'; score: number }
    | { type: 'destroy_enemy_hq' }
    | { type: 'survive'; seconds: number };
  completed?: boolean;
}

export interface CampaignArc {
  id: string;
  title: string;
  chapter: string;
  cityMap: CityMapId;
  playerCiv: CivId;
  enemyCivs: CivId[];
  tagline: string;
  synopsis: string;
  heroSpotlight: string;
  objectives: StoryObjective[];
  beats: StoryBeat[];
  startingBonus?: Partial<Resources>;
}

export interface GameConfig {
  mode: 'campaign' | 'skirmish';
  campaignId?: string;
  cityMap: CityMapId;
  playerCiv: CivId;
  enemyCivs: CivId[];
  difficulty: Difficulty;
}
