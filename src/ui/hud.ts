import { CAMPAIGN_ARCS } from '../data/campaigns';
import { CIVILIZATIONS, CIV_LIST } from '../data/civilizations';
import { AGE_COSTS, AGE_NAMES, BUILDING_STATS, TECH_TREE, UNIT_STATS } from '../data/unitsAndBuildings';
import { sound } from '../engine/audio';
import { GameEngine } from '../engine/gameEngine';
import { CITY_MAPS } from '../engine/mapGen';
import { SpriteBank } from '../engine/spriteLoader';
import { BuildingEntity, BuildingKind, CityMapId, CivId, Difficulty, GameConfig, Resources, StoryBeat, UnitEntity, UnitKind } from '../types';

function fmtCost(c: Resources): string {
  const parts: string[] = [];
  if (c.hype > 0) parts.push(`🔥${c.hype}`);
  if (c.code > 0) parts.push(`🌲${c.code}`);
  if (c.tvl > 0) parts.push(`◈${c.tvl}`);
  if (c.compute > 0) parts.push(`⬡${c.compute}`);
  return parts.join(' ');
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class GameHUD {
  private selectedCampaignId = CAMPAIGN_ARCS[0].id;
  private selectedDifficulty: Difficulty = 'mainnet';
  private selectedSkirmishCiv: CivId = 'ethereum';
  private lastCmdSig = '';
  private lastInspSig = '';
  private sprites?: SpriteBank;

  public onStartGame?: (cfg: GameConfig) => void;
  public onFocusWorld?: (wx: number, wy: number) => void;
  public onSelectUnit?: (unitId: number) => void;
  public onReturnLobby?: () => void;

  constructor(sprites?: SpriteBank) {
    this.sprites = sprites;
    this.initStartScreen();
    this.initModals();
  }

  private initStartScreen() {
    // Mode tabs
    const tabs = document.querySelectorAll<HTMLButtonElement>('.mode-tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const mode = tab.dataset.mode;
        document.getElementById('panel-campaign')!.classList.toggle('hidden', mode !== 'campaign');
        document.getElementById('panel-skirmish')!.classList.toggle('hidden', mode !== 'skirmish');
      });
    });

    // Render Campaign Cards
    const campGrid = document.getElementById('campaign-grid')!;
    campGrid.innerHTML = '';
    for (const arc of CAMPAIGN_ARCS) {
      const civ = CIVILIZATIONS[arc.playerCiv];
      const card = document.createElement('div');
      card.className = `arc-card${arc.id === this.selectedCampaignId ? ' selected' : ''}`;
      card.innerHTML = `
        <div class="arc-chapter" style="color:${civ.accentColor}">${civ.emblem} ${arc.chapter}</div>
        <div class="arc-title">${arc.title}</div>
        <div class="arc-syn">${arc.synopsis}</div>
        <div class="arc-hero-pill">★ ${arc.heroSpotlight}</div>
      `;
      card.addEventListener('click', () => {
        this.selectedCampaignId = arc.id;
        campGrid.querySelectorAll('.arc-card').forEach((el) => el.classList.remove('selected'));
        card.classList.add('selected');
      });
      campGrid.appendChild(card);
    }

    // Difficulty buttons
    document.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedDifficulty = btn.dataset.diff as Difficulty;
      });
    });

    // Launch Campaign
    document.getElementById('btn-launch-campaign')!.addEventListener('click', () => {
      const arc = CAMPAIGN_ARCS.find((a) => a.id === this.selectedCampaignId)!;
      this.onStartGame?.({
        mode: 'campaign',
        campaignId: arc.id,
        cityMap: arc.cityMap,
        playerCiv: arc.playerCiv,
        enemyCivs: [...arc.enemyCivs],
        difficulty: this.selectedDifficulty,
      });
    });

    // Populate Real-World City Map dropdown
    const citySelect = document.getElementById('select-city-map') as HTMLSelectElement;
    citySelect.innerHTML = '';
    for (const cm of CITY_MAPS) {
      const opt = document.createElement('option');
      opt.value = cm.id;
      opt.textContent = `🌍 ${cm.name} (${cm.region})`;
      citySelect.appendChild(opt);
    }

    // Render Skirmish Civilization Cards
    const civGrid = document.getElementById('civ-grid')!;
    const enemySelect = document.getElementById('select-enemy-civ') as HTMLSelectElement;
    civGrid.innerHTML = '';
    enemySelect.innerHTML = '';

    for (const civ of CIV_LIST) {
      const opt = document.createElement('option');
      opt.value = civ.id;
      opt.textContent = `${civ.emblem} ${civ.name} — ${civ.subtitle}`;
      if (civ.id === 'solana') opt.selected = true;
      enemySelect.appendChild(opt);

      const card = document.createElement('div');
      card.className = `civ-card${civ.id === this.selectedSkirmishCiv ? ' selected' : ''}`;
      card.innerHTML = `
        <div class="civ-card-head">
          <div class="civ-card-emblem" style="background:${civ.primaryColor}">${civ.emblem}</div>
          <div>
            <div class="civ-card-name">${civ.name}</div>
            <div class="civ-card-sub">${civ.subtitle} · Hero: ${civ.hero.name}</div>
          </div>
        </div>
        <ul class="civ-bonuses">
          ${civ.bonusesText.map((b) => `<li>${b}</li>`).join('')}
        </ul>
      `;
      card.addEventListener('click', () => {
        this.selectedSkirmishCiv = civ.id;
        civGrid.querySelectorAll('.civ-card').forEach((el) => el.classList.remove('selected'));
        card.classList.add('selected');
        if (enemySelect.value === civ.id) {
          const other = CIV_LIST.find((c) => c.id !== civ.id)!;
          enemySelect.value = other.id;
        }
      });
      civGrid.appendChild(card);
    }

    // Launch Skirmish
    document.getElementById('btn-launch-skirmish')!.addEventListener('click', () => {
      const primaryEnemy = enemySelect.value as CivId;
      const count = parseInt((document.getElementById('select-enemy-count') as HTMLSelectElement).value, 10);
      const diff = (document.getElementById('select-skirmish-diff') as HTMLSelectElement).value as Difficulty;
      const enemies: CivId[] = [primaryEnemy === this.selectedSkirmishCiv ? CIV_LIST.find((c) => c.id !== this.selectedSkirmishCiv)!.id : primaryEnemy];
      if (count >= 2) {
        const third = CIV_LIST.find((c) => c.id !== this.selectedSkirmishCiv && c.id !== enemies[0])!;
        enemies.push(third.id);
      }
      const cityMap = (document.getElementById('select-city-map') as HTMLSelectElement).value as CityMapId;
      this.onStartGame?.({
        mode: 'skirmish',
        cityMap,
        playerCiv: this.selectedSkirmishCiv,
        enemyCivs: enemies,
        difficulty: diff,
      });
    });
  }

  private initModals() {
    document.querySelectorAll<HTMLButtonElement>('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.close!;
        document.getElementById(id)!.classList.add('hidden');
      });
    });

    document.getElementById('story-dismiss')!.addEventListener('click', () => {
      document.getElementById('story-banner')!.classList.add('hidden');
    });

    document.getElementById('btn-back-lobby')!.addEventListener('click', () => {
      document.getElementById('endgame-modal')!.classList.add('hidden');
      this.showStartScreen();
      this.onReturnLobby?.();
    });
  }

  public showGameHUD(engine: GameEngine) {
    document.getElementById('start-screen')!.classList.add('hidden');
    document.getElementById('top-bar')!.classList.remove('hidden');
    document.getElementById('right-overlays')!.classList.remove('hidden');
    document.getElementById('bottom-hud')!.classList.remove('hidden');
    document.getElementById('event-feed')!.classList.remove('hidden');
    document.getElementById('endgame-modal')!.classList.add('hidden');

    const civ = CIVILIZATIONS[engine.config.playerCiv];
    document.getElementById('civ-emblem')!.textContent = civ.emblem;
    document.getElementById('civ-emblem')!.style.borderColor = civ.primaryColor;
    document.getElementById('civ-name-hud')!.textContent = civ.name.toUpperCase();
    const cityMeta = CITY_MAPS.find((c) => c.id === engine.config.cityMap);
    document.getElementById('arc-title-mini')!.textContent = engine.activeArc
      ? engine.activeArc.title
      : (cityMeta ? cityMeta.name.toUpperCase() : 'FREE SKIRMISH');
    document.getElementById('arc-chapter-mini')!.textContent = cityMeta ? cityMeta.name.split(',')[0].toUpperCase() : 'LIVE';
    this.lastCmdSig = '';
    this.lastInspSig = '';
  }

  public showStartScreen() {
    document.getElementById('start-screen')!.classList.remove('hidden');
    document.getElementById('top-bar')!.classList.add('hidden');
    document.getElementById('right-overlays')!.classList.add('hidden');
    document.getElementById('bottom-hud')!.classList.add('hidden');
    document.getElementById('event-feed')!.classList.add('hidden');
    document.getElementById('story-banner')!.classList.add('hidden');
  }

  public showStoryBeat(beat: StoryBeat) {
    const banner = document.getElementById('story-banner')!;
    const port = document.getElementById('story-portrait')!;
    port.textContent = beat.emblem;
    port.style.borderColor = beat.color;
    document.getElementById('story-speaker')!.textContent = beat.speaker;
    document.getElementById('story-role')!.textContent = beat.role;
    document.getElementById('story-text')!.textContent = beat.text;
    banner.classList.remove('hidden');
  }

  public showEndgame(engine: GameEngine, winnerTeam: number, reason: string) {
    const modal = document.getElementById('endgame-modal')!;
    const human = engine.players[0];
    const won = winnerTeam === 0;
    document.getElementById('endgame-badge')!.textContent = won ? '🏆' : '💀';
    document.getElementById('endgame-title')!.textContent = won ? 'CONSENSUS VICTORY' : 'CHAIN LIQUIDATED';
    document.getElementById('endgame-subtitle')!.textContent = reason;
    document.getElementById('endgame-stats')!.innerHTML = `
      <div class="end-stat"><div class="end-stat-v">${human.score.toLocaleString()}</div><div class="end-stat-l">Empire Score</div></div>
      <div class="end-stat"><div class="end-stat-v">${human.militaryScore.toLocaleString()}</div><div class="end-stat-l">Army Fight Score</div></div>
      <div class="end-stat"><div class="end-stat-v">${human.totalKills}</div><div class="end-stat-l">Enemy Kills</div></div>
    `;
    modal.classList.remove('hidden');
  }

  public openRosterModal(engine: GameEngine) {
    const modal = document.getElementById('roster-modal')!;
    const body = document.getElementById('roster-body')!;
    const myUnits = engine.units
      .filter((u) => u.playerId === 0)
      .sort((a, b) => b.fightScore - a.fightScore);

    body.innerHTML = `
      <table class="roster-table">
        <thead>
          <tr>
            <th>Character</th>
            <th>Role & Trait</th>
            <th>Lv / Kills</th>
            <th>HP</th>
            <th>ATK / ARM</th>
            <th>Fight Score</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${myUnits
            .map(
              (u) => `
            <tr data-uid="${u.id}">
              <td><b>${u.isHero ? '★ ' : ''}${u.name}</b></td>
              <td>${u.title} <span class="trait-pill">${u.trait.badge} ${u.trait.name}</span></td>
              <td>Lv.${u.level} · ${u.kills}⚔</td>
              <td>${Math.ceil(u.hp)}/${u.maxHp}</td>
              <td>${u.attack} / ${u.armor}</td>
              <td style="color:#ffd97d;font-family:'JetBrains Mono',monospace;font-weight:700">${u.fightScore.toLocaleString()}</td>
              <td style="text-transform:capitalize;color:#94a3b8">${u.state}</td>
            </tr>
          `,
            )
            .join('')}
        </tbody>
      </table>
    `;

    body.querySelectorAll<HTMLTableRowElement>('tr[data-uid]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const uid = parseInt(tr.dataset.uid!, 10);
        const u = engine.units.find((x) => x.id === uid);
        if (u) {
          this.onSelectUnit?.(uid);
          this.onFocusWorld?.(u.x, u.y);
          modal.classList.add('hidden');
        }
      });
    });

    modal.classList.remove('hidden');
  }

  public openStoryModal(engine: GameEngine) {
    const modal = document.getElementById('story-modal')!;
    const body = document.getElementById('story-modal-body')!;
    document.getElementById('story-modal-title')!.textContent = engine.activeArc
      ? `📜 ${engine.activeArc.title}`
      : '📜 SKIRMISH CHRONICLE';

    const beatsHtml =
      engine.storyHistory.length === 0
        ? '<p style="color:#9da3b0">Free Skirmish mode — conquer all rival chains or construct the Global Settlement Wonder.</p>'
        : engine.storyHistory
            .map(
              (b) => `
          <div style="margin-bottom:12px;padding:10px;background:rgba(255,255,255,0.04);border-left:3px solid ${b.color};border-radius:4px">
            <div style="font-weight:700;color:#ffd97d;margin-bottom:4px">${b.emblem} ${b.speaker} <span style="font-weight:400;color:#9da3b0;font-size:11px">(${b.role})</span></div>
            <div style="font-size:12.5px;line-height:1.45">${b.text}</div>
          </div>
        `,
            )
            .join('');

    body.innerHTML = beatsHtml;
    modal.classList.remove('hidden');
  }

  public update(engine: GameEngine) {
    const human = engine.players[0];
    const pop = engine.getPopulation(0);

    // Top bar numbers
    document.getElementById('res-hype')!.textContent = String(Math.floor(human.resources.hype));
    document.getElementById('res-code')!.textContent = String(Math.floor(human.resources.code));
    document.getElementById('res-tvl')!.textContent = String(Math.floor(human.resources.tvl));
    document.getElementById('res-compute')!.textContent = String(Math.floor(human.resources.compute));
    document.getElementById('res-pop')!.textContent = `${pop.used} / ${pop.cap}`;
    document.getElementById('age-name')!.textContent = AGE_NAMES[human.age];
    document.getElementById('game-clock')!.textContent = fmtClock(engine.elapsed);

    const idleDevs = engine.units.filter((u) => u.playerId === 0 && u.kind === 'dev' && u.state === 'idle').length;
    document.getElementById('idle-dev-count')!.textContent = String(idleDevs);

    // Objectives
    const objList = document.getElementById('objective-list')!;
    objList.innerHTML = engine.objectives
      .map((o) => `<li class="${o.completed ? 'done' : ''}"><span>${o.completed ? '✓' : '◦'}</span><span>${o.label}</span></li>`)
      .join('');

    // Scoreboard
    const scoreRows = document.getElementById('scoreboard-rows')!;
    const sortedPlayers = [...engine.players].sort((a, b) => b.score - a.score);
    scoreRows.innerHTML = sortedPlayers
      .map((p) => {
        const civ = CIVILIZATIONS[p.civId];
        return `
          <div class="score-row" style="opacity:${p.defeated ? 0.45 : 1}">
            <div class="score-civ">
              <span class="score-dot" style="background:${civ.primaryColor}"></span>
              <span>${p.isHuman ? '★ ' : ''}${civ.name}</span>
            </div>
            <div class="score-nums">FS ${p.militaryScore.toLocaleString()} · ${p.score.toLocaleString()}</div>
          </div>
        `;
      })
      .join('');

    // Event feed
    const feedEl = document.getElementById('event-feed')!;
    feedEl.innerHTML = engine.eventFeed
      .slice(0, 5)
      .map((f) => `<div class="feed-item" style="border-left-color:${f.color}">${f.text}</div>`)
      .join('');

    // Inspector & Command Grid (throttled by signature to keep button clicks crisp)
    const selUnits = engine.getSelectedUnits();
    const selB = engine.getSelectedBuilding();

    this.renderCommands(engine, selUnits, selB);
    this.renderInspector(engine, selUnits, selB);
  }

  private renderCommands(engine: GameEngine, selUnits: UnitEntity[], selB: BuildingEntity | undefined) {
    const human = engine.players[0];
    const hasDev = selUnits.some((u) => u.kind === 'dev');
    const sig = `${selUnits.map((u) => u.kind).join(',')}|${selB?.id ?? ''}|${selB?.built}|${human.age}|${engine.pendingBuildKind}|${engine.attackMoveMode}|${Math.floor(human.resources.hype / 25)}|${Math.floor(human.resources.code / 25)}|${Math.floor(human.resources.tvl / 25)}|${Math.floor(human.resources.compute / 25)}|${human.researchedTechs.length}|${selB?.trainQueue.length ?? 0}|${!!selB?.ageUpProgress}`;
    if (sig === this.lastCmdSig) return;
    this.lastCmdSig = sig;

    const title = document.getElementById('cmd-panel-title')!;
    const grid = document.getElementById('cmd-grid')!;
    grid.innerHTML = '';

    const addBtn = (
      icon: string,
      name: string,
      costText: string,
      tooltip: string,
      disabled: boolean,
      active: boolean,
      onClick: () => void,
    ) => {
      const btn = document.createElement('button');
      btn.className = `cmd-btn${active ? ' active' : ''}`;
      btn.disabled = disabled;
      btn.title = tooltip;
      btn.innerHTML = `<span class="cmd-icon">${icon}</span><span class="cmd-name">${name}</span><span class="cmd-cost">${costText}</span>`;
      btn.addEventListener('click', onClick);
      grid.appendChild(btn);
    };

    if (hasDev) {
      title.textContent = 'BUILD STRUCTURES (PROTOCOL DEV)';
      const buildOrder: BuildingKind[] = ['node', 'farm', 'barracks', 'studio', 'tower', 'auditLab', 'foundry', 'castle', 'wonder'];
      for (const bk of buildOrder) {
        const st = BUILDING_STATS[bk];
        const locked = human.age < st.minAge;
        const can = !locked && engine.canAfford(0, st.cost);
        addBtn(
          st.icon,
          st.name,
          locked ? `Age ${st.minAge + 1}` : fmtCost(st.cost),
          `${st.description}${locked ? ` (Requires ${AGE_NAMES[st.minAge]})` : ''}`,
          !can,
          engine.pendingBuildKind === bk,
          () => {
            engine.pendingBuildKind = engine.pendingBuildKind === bk ? null : bk;
            this.lastCmdSig = '';
          },
        );
      }
      return;
    }

    if (selB && selB.built) {
      title.textContent = `${selB.name.toUpperCase()} COMMANDS`;
      const st = BUILDING_STATS[selB.kind];
      const civ = CIVILIZATIONS[human.civId];

      // Trainable units
      if (st.trains) {
        for (const uk of st.trains) {
          const cost = engine.getUnitCost(0, uk);
          const uName = uk === 'unique' ? civ.uniqueUnit.name : UNIT_STATS[uk as Exclude<UnitKind, 'unique' | 'hero'>].name;
          const uIcon = uk === 'unique' ? civ.uniqueUnit.icon : UNIT_STATS[uk as Exclude<UnitKind, 'unique' | 'hero'>].icon;
          const minAge = uk === 'unique' ? 2 : UNIT_STATS[uk as Exclude<UnitKind, 'unique' | 'hero'>].minAge;
          const locked = human.age < minAge;
          const can = !locked && engine.canAfford(0, cost);
          addBtn(
            uIcon,
            uName,
            locked ? `Age ${minAge + 1}` : fmtCost(cost),
            `Train ${uName}`,
            !can,
            false,
            () => {
              engine.queueTrainUnit(selB.id, uk);
              sound.playSelect();
              this.lastCmdSig = '';
            },
          );
        }
      }

      // Hero respawn at Castle if Hero died
      if (selB.kind === 'castle') {
        const heroAlive = engine.units.some((u) => u.playerId === 0 && u.isHero);
        if (!heroAlive) {
          const hCost = engine.getUnitCost(0, 'hero');
          addBtn(
            '★',
            `Revive ${civ.hero.name.split(' ')[0]}`,
            fmtCost(hCost),
            `Respawn ${civ.hero.name}`,
            !engine.canAfford(0, hCost),
            false,
            () => {
              engine.queueTrainUnit(selB.id, 'hero');
              this.lastCmdSig = '';
            },
          );
        }
      }

      // Age Up button at HQ
      if (selB.kind === 'hq' && human.age < 3 && !selB.ageUpProgress) {
        const nextAge = (human.age + 1) as 1 | 2 | 3;
        const cfg = AGE_COSTS[nextAge];
        addBtn(
          '⬆️',
          `Age ${nextAge + 1}`,
          fmtCost(cfg.cost),
          `Advance to ${AGE_NAMES[nextAge]}: ${cfg.bonusText}`,
          !engine.canAfford(0, cfg.cost),
          false,
          () => {
            engine.startAgeUp(selB.id);
            this.lastCmdSig = '';
          },
        );
      }

      // Tech upgrades for this building
      for (const tech of TECH_TREE) {
        if (tech.building !== selB.kind) continue;
        if (human.researchedTechs.includes(tech.id)) continue;
        const locked = human.age < tech.minAge;
        const can = !locked && engine.canAfford(0, tech.cost);
        addBtn(
          tech.icon,
          tech.name,
          locked ? `Age ${tech.minAge + 1}` : fmtCost(tech.cost),
          tech.description,
          !can,
          false,
          () => {
            engine.queueResearch(selB.id, tech.id);
            this.lastCmdSig = '';
          },
        );
      }
      return;
    }

    if (selUnits.length > 0) {
      title.textContent = 'MILITARY ORDERS';
      addBtn('⚔️', 'Attack-Move', '[A]', 'Move and engage any enemy along the way', false, engine.attackMoveMode, () => {
        engine.attackMoveMode = !engine.attackMoveMode;
        this.lastCmdSig = '';
      });
      addBtn('🛡️', 'Hold Ground', '[H]', 'Hold position and attack enemies in range', false, false, () => {
        for (const u of selUnits) {
          u.state = 'hold';
          u.targetX = undefined;
          u.targetY = undefined;
        }
      });
      addBtn('✋', 'Stop', '[S]', 'Cancel current orders', false, false, () => {
        for (const u of selUnits) {
          u.state = 'idle';
          u.targetUnitId = undefined;
          u.targetBuildingId = undefined;
        }
      });
      // Cast primary skill of all selected units!
      addBtn('✨', 'Cast Skills', '[Q]', 'Trigger active character skills for selected squad', false, false, () => {
        for (const u of selUnits) {
          if (u.skills[0]) engine.castUnitSkill(u.id, u.skills[0].id);
        }
      });
      return;
    }

    title.textContent = 'SELECT A UNIT OR BUILDING';
  }

  private renderInspector(engine: GameEngine, selUnits: UnitEntity[], selB: BuildingEntity | undefined) {
    const container = document.getElementById('inspector-content')!;

    if (selUnits.length === 1) {
      const u = selUnits[0];
      const civ = CIVILIZATIONS[u.civId];
      const cdSig = u.skills.map((s) => Math.ceil(u.skillCooldowns[s.id] ?? 0)).join(',');
      const sig = `u|${u.id}|${Math.ceil(u.hp)}|${u.fightScore}|${u.level}|${u.kills}|${u.state}|${cdSig}`;
      if (sig === this.lastInspSig) return;
      this.lastInspSig = sig;

      const hpPct = Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100));
      const portraitUrl = this.sprites?.getUnitSpriteUrl(u.kind);
      const avatarHtml = portraitUrl
        ? `<div class="unit-avatar" style="border-color:${civ.primaryColor};background:radial-gradient(circle at 50% 35%, #3a3022, #17120c);overflow:hidden"><img src="${portraitUrl}" alt="${u.name}" style="width:44px;height:44px;object-fit:contain" /></div>`
        : `<div class="unit-avatar" style="border-color:${civ.primaryColor}">${u.isHero ? civ.emblem : u.kind === 'unique' ? civ.uniqueUnit.icon : UNIT_STATS[u.kind as Exclude<UnitKind, 'unique' | 'hero'>].icon}</div>`;

      container.innerHTML = `
        <div class="unit-card-top">
          <div class="unit-identity">
            ${avatarHtml}
            <div>
              <div class="unit-name-row">
                <span class="unit-name">${u.isHero ? '★ ' : ''}${u.name}</span>
                <span class="trait-pill" title="${u.trait.lore}">${u.trait.badge} ${u.trait.name}</span>
              </div>
              <div class="unit-sub">${u.title} · Lv.${u.level} · ${u.kills} Kills · ${u.state.toUpperCase()}</div>
            </div>
          </div>
          <div class="fight-score-badge">
            <div class="fs-label">FIGHT SCORE</div>
            <div class="fs-value">${u.fightScore.toLocaleString()}</div>
          </div>
        </div>

        <div class="unit-bars-stats">
          <div class="hp-bar-wrap">
            <div class="hp-bar-fill" style="width:${hpPct}%"></div>
            <div class="hp-bar-text">HP ${Math.ceil(u.hp)} / ${u.maxHp}</div>
          </div>
          <div class="stat-pills">
            <span>⚔ ${u.attack}</span>
            <span>🛡 ${u.armor}</span>
            <span>🎯 ${u.range.toFixed(1)}</span>
            <span>👟 ${u.speed.toFixed(1)}</span>
          </div>
        </div>

        <div class="skills-row" id="unit-skills-row"></div>
      `;

      const skRow = document.getElementById('unit-skills-row')!;
      for (const sk of u.skills) {
        const cd = Math.ceil(u.skillCooldowns[sk.id] ?? 0);
        const btn = document.createElement('button');
        btn.className = 'skill-btn';
        btn.disabled = cd > 0;
        btn.title = sk.description;
        btn.innerHTML = `
          <div style="min-width:0;flex:1">
            <div class="skill-btn-title">${sk.icon} ${sk.name}</div>
            <div class="skill-btn-desc" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${sk.description}</div>
          </div>
          <span class="skill-cd">${cd > 0 ? `${cd}s` : 'READY'}</span>
        `;
        btn.addEventListener('click', () => {
          engine.castUnitSkill(u.id, sk.id);
          this.lastInspSig = '';
        });
        skRow.appendChild(btn);
      }
      return;
    }

    if (selUnits.length > 1) {
      const totalFs = selUnits.reduce((s, u) => s + u.fightScore, 0);
      const sig = `m|${selUnits.map((u) => `${u.id}:${Math.ceil(u.hp)}`).join(',')}`;
      if (sig === this.lastInspSig) return;
      this.lastInspSig = sig;

      container.innerHTML = `
        <div class="multi-header">
          <span>SELECTED SQUAD (${selUnits.length} CHARACTERS)</span>
          <span>COMBINED FIGHT SCORE: ${totalFs.toLocaleString()}</span>
        </div>
        <div class="multi-grid" id="multi-grid"></div>
      `;
      const mg = document.getElementById('multi-grid')!;
      for (const u of selUnits) {
        const chip = document.createElement('div');
        chip.className = 'multi-chip';
        chip.innerHTML = `
          <div style="display:flex;justify-content:space-between">
            <b>${u.isHero ? '★' : ''}${u.name}</b>
            <span style="color:#ffd97d">FS ${u.fightScore}</span>
          </div>
          <div style="font-size:9.5px;color:#9da3b0">Lv.${u.level} ${u.title} · ${Math.ceil(u.hp)}/${u.maxHp}</div>
        `;
        chip.addEventListener('click', () => this.onSelectUnit?.(u.id));
        mg.appendChild(chip);
      }
      return;
    }

    if (selB) {
      const qProg = selB.trainQueue[0] ? Math.round((selB.trainQueue[0].progress / selB.trainQueue[0].totalTime) * 100) : 0;
      const aProg = selB.ageUpProgress ? Math.round((selB.ageUpProgress.progress / selB.ageUpProgress.totalTime) * 100) : 0;
      const sig = `b|${selB.id}|${Math.ceil(selB.hp)}|${selB.built}|${Math.round(selB.buildProgress * 100)}|${qProg}|${aProg}|${selB.trainQueue.length}`;
      if (sig === this.lastInspSig) return;
      this.lastInspSig = sig;

      const st = BUILDING_STATS[selB.kind];
      const hpPct = Math.max(0, Math.min(100, (selB.hp / selB.maxHp) * 100));
      let queueHtml = '';
      if (!selB.built) {
        queueHtml = `<div style="font-size:11.5px;color:#38bdf8">Under Construction: ${Math.round(selB.buildProgress * 100)}%</div>`;
      } else if (selB.ageUpProgress) {
        queueHtml = `<div style="font-size:11.5px;color:#ffd97d">Advancing to ${AGE_NAMES[selB.ageUpProgress.targetAge]}: ${aProg}%</div>`;
      } else if (selB.trainQueue.length > 0) {
        queueHtml = `<div style="font-size:11.5px;color:#4ade80">Training ${selB.trainQueue[0].kind.toUpperCase()}: ${qProg}% (Queue: ${selB.trainQueue.length})</div>`;
      } else if (selB.researchQueue.length > 0) {
        queueHtml = `<div style="font-size:11.5px;color:#98a8ff">Researching ${selB.researchQueue[0].techId}...</div>`;
      } else {
        queueHtml = `<div style="font-size:11px;color:#9da3b0">${st.description}</div>`;
      }

      container.innerHTML = `
        <div class="unit-card-top">
          <div class="unit-identity">
            <div class="unit-avatar">${st.icon}</div>
            <div>
              <div class="unit-name">${selB.name}</div>
              <div class="unit-sub">${CIVILIZATIONS[selB.civId].name} Structure · Armor ${selB.armor}</div>
            </div>
          </div>
          ${selB.kind === 'wonder' && engine.players[selB.playerId].wonderTimer > 0 ? `<div class="fight-score-badge"><div class="fs-label">WONDER VICTORY</div><div class="fs-value">${Math.ceil(engine.players[selB.playerId].wonderTimer)}s</div></div>` : ''}
        </div>
        <div class="hp-bar-wrap" style="margin-top:6px">
          <div class="hp-bar-fill" style="width:${hpPct}%"></div>
          <div class="hp-bar-text">HP ${Math.ceil(selB.hp)} / ${selB.maxHp}</div>
        </div>
        <div style="margin-top:6px">${queueHtml}</div>
      `;
      return;
    }

    if (this.lastInspSig !== 'empty') {
      this.lastInspSig = 'empty';
      container.innerHTML = `<div class="inspector-empty">Click any character, hero, or building — or drag a selection box — to command your blockchain empire.</div>`;
    }
  }
}
