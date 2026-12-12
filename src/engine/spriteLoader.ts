import { BuildingKind, ResourceType, UnitKind } from '../types';

export type SpriteKey =
  | 'b_hq'
  | 'b_castle'
  | 'b_node'
  | 'b_barracks'
  | 'b_tower'
  | 'r_oak'
  | 'r_pine'
  | 'r_tvl'
  | 'r_compute'
  | 'r_hype'
  | 't_grass'
  | 'u_knight'
  | 'u_dev'
  | 'u_shill'
  | 'u_raider'
  | 'u_hero'
  | 'u_catapult';

const ALL_KEYS: SpriteKey[] = [
  'b_hq',
  'b_castle',
  'b_node',
  'b_barracks',
  'b_tower',
  'r_oak',
  'r_pine',
  'r_tvl',
  'r_compute',
  'r_hype',
  't_grass',
  'u_knight',
  'u_dev',
  'u_shill',
  'u_raider',
  'u_hero',
  'u_catapult',
];

export class SpriteBank {
  private images = new Map<SpriteKey, HTMLImageElement>();
  private loaded = new Set<SpriteKey>();
  public grassPattern: CanvasPattern | null = null;

  constructor(ctx: CanvasRenderingContext2D) {
    for (const key of ALL_KEYS) {
      const img = new Image();
      img.onload = () => {
        this.loaded.add(key);
        if (key === 't_grass') {
          this.grassPattern = ctx.createPattern(img, 'repeat');
        }
      };
      img.src = `./sprites/${key}.png`;
      this.images.set(key, img);
    }
  }

  public get(key: SpriteKey): HTMLImageElement | null {
    if (!this.loaded.has(key)) return null;
    return this.images.get(key) ?? null;
  }

  public getBuildingSprite(kind: BuildingKind): HTMLImageElement | null {
    switch (kind) {
      case 'hq':
        return this.get('b_hq');
      case 'castle':
      case 'wonder':
        return this.get('b_castle');
      case 'node':
        return this.get('b_node');
      case 'tower':
        return this.get('b_tower');
      case 'barracks':
      case 'studio':
      case 'auditLab':
      case 'foundry':
        return this.get('b_barracks');
      default:
        return null;
    }
  }

  public getResourceSprite(type: ResourceType, variant: number): HTMLImageElement | null {
    switch (type) {
      case 'code':
        return this.get(variant % 2 === 0 ? 'r_oak' : 'r_pine');
      case 'tvl':
        return this.get('r_tvl');
      case 'compute':
        return this.get('r_compute');
      case 'hype':
        return this.get('r_hype');
    }
  }

  public getUnitSprite(kind: UnitKind): HTMLImageElement | null {
    switch (kind) {
      case 'dev':
        return this.get('u_dev');
      case 'knight':
        return this.get('u_knight');
      case 'shill':
        return this.get('u_shill');
      case 'raider':
        return this.get('u_raider');
      case 'catapult':
        return this.get('u_catapult');
      case 'hero':
        return this.get('u_hero');
      case 'unique':
        return this.get('u_knight');
      case 'auditor':
        return this.get('u_shill');
    }
  }

  public getUnitSpriteUrl(kind: UnitKind): string {
    const map: Record<UnitKind, SpriteKey> = {
      dev: 'u_dev',
      knight: 'u_knight',
      shill: 'u_shill',
      raider: 'u_raider',
      catapult: 'u_catapult',
      hero: 'u_hero',
      unique: 'u_knight',
      auditor: 'u_shill',
    };
    return `./sprites/${map[kind]}.png`;
  }
}
