/* kagen combat core — original deterministic 2D simulation, no external runtime. */
(function (root) {
  'use strict';
  const K = root.Kagen = root.Kagen || {};
  const WIDTH = 1280, HEIGHT = 720, GROUND = 576, GRAVITY = 2200;
  const KEYS = ['left', 'right', 'up', 'down', 'light', 'heavy', 'special', 'super', 'guard'];
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const number = (n, fallback, a, b) => Number.isFinite(Number(n)) ? clamp(Number(n), a, b) : fallback;
  const emptyInput = () => Object.fromEntries(KEYS.map(k => [k, false]));
  const normalInput = input => Object.fromEntries(KEYS.map(k => [k, Boolean(input && input[k])]));
  const defaults = {
    light: { name: 'ジャブ', damage: 46, startup: .075, active: .105, recovery: .15, reach: 119, knockback: 205 },
    heavy: { name: 'ストライク', damage: 84, startup: .18, active: .125, recovery: .27, reach: 163, knockback: 390 },
    special: { name: 'エナジーショット', damage: 88, startup: .22, active: .10, recovery: .34, reach: 1000, knockback: 320 },
    super: { name: 'リミットブレイク', damage: 235, startup: .29, active: .16, recovery: .56, reach: 1280, knockback: 520 }
  };
  const rules = {
    easy: { reaction: .30, variance: .17, aggression: .58, guard: .35, speed: .87 },
    normal: { reaction: .18, variance: .12, aggression: .79, guard: .64, speed: .96 },
    hard: { reaction: .105, variance: .09, aggression: .94, guard: .87, speed: 1 }
  };
  function getMove(data, kind) {
    const m = data.moves && data.moves[kind] || {}, d = defaults[kind];
    const result = {
      name: typeof m.name === 'string' ? m.name : d.name,
      damage: number(m.damage, d.damage, 1, 500),
      startup: number(m.startup, d.startup, .035, 1.5),
      active: number(m.active, d.active, .035, 1),
      recovery: number(m.recovery, d.recovery, .07, 1.5),
      reach: number(m.reach, d.reach, 40, kind === 'light' || kind === 'heavy' ? 320 : 1400),
      knockback: number(m.knockback, d.knockback, 0, 900)
    };
    result.total = result.startup + result.active + result.recovery;
    return result;
  }
  function makeFighter(data, index, training) {
    data = data || { id: 'fighter-' + index, name: index ? 'VERA' : 'REN' };
    const s = data.stats || {};
    const maxHp = number(s.health, 1000, 100, 10000);
    const modelHeight = data.model ? number(data.model.height, 220, 120, 360) * number(data.model.scale, 1, .4, 2) : 208;
    return {
      data, index, x: index ? 920 : 360, y: GROUND, vx: 0, vy: 0,
      width: clamp(modelHeight * .31, 36, 120), height: modelHeight, direction: index ? -1 : 1,
      hp: maxHp, maxHp, power: training ? 100 : 0, wins: 0,
      speed: number(s.speed, 310, 120, 520), jump: number(s.jump, 850, 450, 1100),
      attackPower: number(s.power, 1, .2, 3), defense: number(s.defense, 1, .3, 3),
      state: 'idle', stateTime: 0, attack: null, hitstun: 0, blockstun: 0,
      guard: false, crouching: false, grounded: true, combo: 0, comboTimer: 0,
      lastDamage: 0, lastHitAt: -100, dashTime: 0, dashDirection: 0,
      previous: emptyInput(), lastTap: { left: -100, right: -100 },
      aiTimer: 0, aiInput: emptyInput()
    };
  }
  class Engine {
    constructor(config) {
      this.config = {};
      this.width = WIDTH; this.height = HEIGHT; this.groundY = GROUND;
      this.resetMatch(config || {});
    }
    resetMatch(config) {
      this.config = Object.assign({}, this.config, config || {});
      this.mode = ['cpu', 'training', 'local'].includes(this.config.mode) ? this.config.mode : 'cpu';
      this.difficulty = rules[this.config.difficulty] ? this.config.difficulty : 'normal';
      this.trainingBehavior = ['idle', 'guard', 'cpu'].includes(this.config.trainingBehavior) ? this.config.trainingBehavior : 'idle';
      this.roundTime = number(this.config.roundTime, 60, 15, 300);
      this.roundsToWin = Math.round(number(this.config.roundsToWin, 2, 1, 5));
      this.stage = this.config.stage || {};
      this.fighters = [makeFighter(this.config.p1, 0, this.mode === 'training'), makeFighter(this.config.p2, 1, this.mode === 'training')];
      this.projectiles = []; this.effects = []; this.time = this.mode === 'training' ? Infinity : this.roundTime;
      this.phase = 'idle'; this.phaseTime = 0; this.round = 1; this.winner = null;
      this.message = ''; this.hitstop = 0; this.elapsed = 0;
      this.lastHit = null; this.trainingStats = { hits: 0, damage: 0, maxCombo: 0, lastDamage: 0, comboDamage: 0 };
      this._seed = (Number(this.config.seed) || 0x6b616765) >>> 0;
      return this;
    }
    start() {
      if (this.phase !== 'idle') this.resetMatch();
      this.phase = 'intro'; this.phaseTime = 0;
      this.message = this.mode === 'training' ? 'TRAINING' : 'ROUND ' + this.round;
      this._emit({ type: 'round', round: this.round });
      return this;
    }
    setTrainingBehavior(value) {
      if (!['idle', 'guard', 'cpu'].includes(value)) return;
      this.trainingBehavior = value; this.config.trainingBehavior = value;
      this.fighters[1].aiTimer = 0;
      this.fighters[1].previous = emptyInput();
    }
    resetPositions() {
      this.fighters.forEach((f, i) => {
        const fresh = makeFighter(f.data, i, this.mode === 'training');
        fresh.wins = f.wins;
        if (this.mode !== 'training') fresh.power = f.power;
        this.fighters[i] = fresh;
      });
      this.projectiles = []; this.effects = []; this.hitstop = 0;
      this.lastHit = null; this.trainingStats = { hits: 0, damage: 0, maxCombo: 0, lastDamage: 0, comboDamage: 0 };
      if (this.mode === 'training') { this.time = Infinity; this.message = ''; }
    }
    _random() {
      let x = this._seed;
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      this._seed = x >>> 0;
      return this._seed / 4294967296;
    }
    _emit(event) {
      if (typeof this.config.onEvent === 'function') {
        try { this.config.onEvent(event); } catch (_) { /* UI events cannot interrupt a match. */ }
      }
    }
    _state(f, value) {
      if (f.state !== value) { f.state = value; f.stateTime = 0; }
    }
    _effect(type, x, y, color, life, owner, kind) {
      if (this.effects.length >= 80) this.effects.shift();
      this.effects.push({ type, x, y, color: color || '#b8ff65', time: 0, life: life || .32, owner, kind });
    }
    step(dt, input1, input2) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      // A background-tab pause must never become seconds of unplayed combat.
      let remaining = Math.min(dt, .10);
      const first = normalInput(input1), second = normalInput(input2);
      while (remaining > .000001) {
        const h = Math.min(remaining, 1 / 120);
        this._tick(h, first, second);
        remaining -= h;
      }
    }
    _tick(dt, input1, input2) {
      this.elapsed += dt; this.phaseTime += dt;
      for (const e of this.effects) e.time += dt;
      this.effects = this.effects.filter(e => e.time < e.life);
      if (this.phase === 'idle' || this.phase === 'matchover') {
        this.fighters.forEach(f => f.stateTime += dt);
        return;
      }
      if (this.phase === 'intro') {
        this.fighters.forEach(f => f.stateTime += dt);
        this.message = this.phaseTime > 1 ? 'FIGHT' : (this.mode === 'training' ? 'TRAINING' : 'ROUND ' + this.round);
        if (this.phaseTime >= 1.55) { this.phase = 'fight'; this.phaseTime = 0; this.message = ''; this._emit({ type: 'fight', round: this.round }); }
        return;
      }
      if (this.phase === 'roundover') {
        this.fighters.forEach(f => { f.stateTime += dt; f.vx *= Math.exp(-5 * dt); this._physics(f, dt); });
        if (this.phaseTime >= 2.15) {
          const champion = this.fighters.findIndex(f => f.wins >= this.roundsToWin);
          if (champion >= 0) {
            this.phase = 'matchover'; this.phaseTime = 0; this.winner = champion;
            this.message = (this.fighters[champion].data.name || 'PLAYER ' + (champion + 1)) + ' WIN';
            this._emit({ type: 'match', winner: champion });
          } else {
            this.round += 1; this.resetPositions(); this.time = this.roundTime;
            this.phase = 'intro'; this.phaseTime = 0; this.winner = null; this.message = 'ROUND ' + this.round;
            this._emit({ type: 'round', round: this.round });
          }
        }
        return;
      }
      if (this.hitstop > 0) { this.hitstop = Math.max(0, this.hitstop - dt); return; }
      if (this.mode !== 'training') this.time = Math.max(0, this.time - dt);
      let opponentInput = input2;
      if (this.mode === 'cpu' || this.mode === 'training' && this.trainingBehavior === 'cpu') opponentInput = this._cpu(dt);
      else if (this.mode === 'training') opponentInput = this.trainingBehavior === 'guard' ? Object.assign(emptyInput(), { guard: true, down: Boolean(this.fighters[0].attack && this.fighters[0].attack.crouching) }) : emptyInput();
      const inputs = [input1, opponentInput];
      // Determine both guards before resolving either fighter's active strike.
      this.fighters.forEach((f, i) => this._updateFighter(f, this.fighters[1 - i], dt, inputs[i]));
      this._pushboxes();
      for (const f of this.fighters) this._melee(f);
      this._updateProjectiles(dt);
      this.fighters.forEach(f => {
        if (f.comboTimer > 0) f.comboTimer = Math.max(0, f.comboTimer - dt);
        if (f.comboTimer === 0) f.combo = 0;
        if (this.mode === 'training') {
          f.power = 100;
          if (this.elapsed - f.lastHitAt > 1.5 && f.hitstun <= 0 && f.blockstun <= 0) f.hp = f.maxHp;
        }
      });
      if (this.mode !== 'training') {
        if (this.fighters.some(f => f.hp <= 0)) this._finishRound('ko');
        else if (this.time <= 0) this._finishRound('time');
      }
    }
    _updateFighter(f, opponent, dt, input) {
      f.stateTime += dt;
      const pressed = {};
      for (const key of KEYS) pressed[key] = input[key] && !f.previous[key];
      f.previous = Object.assign({}, input);
      f.grounded = f.y >= GROUND - .01;
      if (f.hp > 0) f.direction = opponent.x >= f.x ? 1 : -1;
      if (f.attack) f.attack.direction = f.direction;
      f.guard = false; f.crouching = false;
      if (f.hp <= 0 && this.mode !== 'training') { this._state(f, 'ko'); this._physics(f, dt); return; }
      if (f.hitstun > 0) {
        f.hitstun = Math.max(0, f.hitstun - dt); f.vx *= Math.exp(-5.5 * dt);
        this._state(f, 'hurt'); this._physics(f, dt); return;
      }
      if (f.blockstun > 0) {
        f.blockstun = Math.max(0, f.blockstun - dt); f.guard = true; f.crouching = !!input.down;
        f.vx *= Math.exp(-10 * dt); this._state(f, 'guard'); this._physics(f, dt); return;
      }
      if (f.attack) {
        const a = f.attack;
        // Confirmed normals can be cancelled upward: light → heavy → shot → super.
        // A whiff or a held button cannot repeat/cancel the move.
        if (a.hitTargets.size > 0 && a.elapsed >= a.startup) {
          const cancel = pressed.super && f.power >= 99.999 ? 'super'
            : pressed.special && (a.kind === 'light' || a.kind === 'heavy') ? 'special'
            : pressed.heavy && a.kind === 'light' ? 'heavy' : null;
          if (cancel) { this._beginAttack(f, cancel); this._physics(f, dt); return; }
        }
        a.elapsed += dt;
        if (!a.spawned && a.elapsed >= a.startup && (a.kind === 'special' || a.kind === 'super')) {
          this._spawnProjectile(f, a); a.spawned = true;
        }
        if (a.elapsed >= a.total) { f.attack = null; this._state(f, f.grounded ? 'idle' : 'jump'); }
        else { this._state(f, a.kind); f.crouching = a.crouching; f.vx *= Math.exp(-12 * dt); this._physics(f, dt); return; }
      }
      f.crouching = Boolean(input.down && f.grounded);
      const backward = f.direction === 1 ? input.left : input.right;
      const forward = f.direction === 1 ? input.right : input.left;
      const enemyThreat = Boolean(opponent.attack || this.projectiles.some(p => p.owner !== f.index && Math.abs(p.x - f.x) < 220));
      f.guard = f.grounded && !forward && (input.guard || backward && enemyThreat);
      if (pressed.super && f.power >= 99.999) this._beginAttack(f, 'super');
      else if (pressed.special) this._beginAttack(f, 'special');
      else if (pressed.heavy) this._beginAttack(f, 'heavy');
      else if (pressed.light) this._beginAttack(f, 'light');
      if (f.attack) { this._physics(f, dt); return; }
      if (pressed.up && f.grounded && !input.guard) {
        f.vy = -f.jump; f.grounded = false; f.guard = false; f.crouching = false;
        this._state(f, 'jump'); this._effect('dust', f.x, GROUND, '#90a3a0', .32);
        this._emit({ type: 'jump', actor: f.index });
      }
      for (const dir of ['left', 'right']) {
        if (pressed[dir]) {
          if (this.elapsed - f.lastTap[dir] < .27 && f.grounded && !input.down && !input.guard) {
            f.dashTime = .16; f.dashDirection = dir === 'left' ? -1 : 1;
            this._effect('dust', f.x, GROUND, '#90a3a0', .30);
          }
          f.lastTap[dir] = this.elapsed;
        }
      }
      const axis = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (f.dashTime > 0 && !f.crouching && !input.guard) {
        f.dashTime = Math.max(0, f.dashTime - dt); f.vx = f.dashDirection * f.speed * 2.1; f.guard = false;
      } else {
        f.dashTime = 0;
        f.vx = axis * f.speed * (f.guard ? .25 : f.crouching ? 0 : f.grounded ? 1 : .84);
      }
      if (!f.grounded) this._state(f, 'jump');
      else if (f.guard) this._state(f, 'guard');
      else if (f.crouching) this._state(f, 'crouch');
      else this._state(f, Math.abs(f.vx) > 1 ? 'walk' : 'idle');
      this._physics(f, dt);
    }
    _physics(f, dt) {
      f.x = clamp(f.x + f.vx * dt, 62, WIDTH - 62);
      if (f.y < GROUND || f.vy < 0) {
        f.vy += GRAVITY * dt; f.y += f.vy * dt;
        if (f.y >= GROUND) {
          f.y = GROUND; f.vy = 0;
          if (!f.grounded) this._effect('dust', f.x, GROUND, '#90a3a0', .25);
          f.grounded = true;
        } else f.grounded = false;
      } else { f.y = GROUND; f.vy = 0; f.grounded = true; }
    }
    _pushboxes() {
      const a = this.fighters[0], b = this.fighters[1];
      if (Math.abs(a.y - b.y) > Math.min(a.height, b.height) * .56) return;
      const delta = b.x - a.x, distance = Math.abs(delta), minimum = (a.width + b.width) / 2 + 3;
      if (distance >= minimum) return;
      const direction = delta >= 0 ? 1 : -1;
      const correction = (minimum - distance) / 2;
      a.x = clamp(a.x - correction * direction, 62, WIDTH - 62);
      b.x = clamp(b.x + correction * direction, 62, WIDTH - 62);
      const after = Math.abs(b.x - a.x);
      if (after < minimum) {
        if (a.x <= 62 || a.x >= WIDTH - 62) b.x = clamp(a.x + minimum * direction, 62, WIDTH - 62);
        else a.x = clamp(b.x - minimum * direction, 62, WIDTH - 62);
      }
    }
    _beginAttack(f, kind) {
      const move = getMove(f.data, kind);
      if (kind === 'super') f.power = Math.max(0, f.power - 100);
      f.attack = Object.assign(move, {
        kind, elapsed: 0, direction: f.direction, airborne: !f.grounded,
        crouching: f.crouching, hitTargets: new Set(), spawned: false
      });
      f.dashTime = 0; f.guard = false; f.vx *= .25;
      this._state(f, kind); f.stateTime = 0;
      if (kind === 'super') this._effect('super', f.x, f.y - f.height * .53, f.data.colors && f.data.colors.accent, .7, f.index, 'super');
      this._emit({ type: 'attack', actor: f.index, kind });
    }
    _spawnProjectile(f, attack) {
      const isSuper = attack.kind === 'super';
      const color = f.data.colors && (f.data.colors.accent || f.data.colors.primary) || '#bcff75';
      this.projectiles.push({
        type: attack.kind, x: f.x + attack.direction * 57,
        y: f.y - f.height * (attack.crouching ? .35 : .61), vx: attack.direction * (isSuper ? 890 : 700),
        radius: isSuper ? 36 : 20, owner: f.index, color, life: 2.2,
        damage: attack.damage, knockback: attack.knockback,
        direction: attack.direction, airborne: attack.airborne, crouching: attack.crouching,
        traveled: 0, range: attack.reach, dead: false
      });
      this._effect('launch', f.x + attack.direction * 65, f.y - f.height * .61, color, .24, f.index, attack.kind);
      this._emit({ type: 'projectile', actor: f.index, kind: attack.kind });
    }
    _hurtbox(f) {
      const h = f.height * (f.crouching ? .62 : 1);
      return { left: f.x - f.width / 2, right: f.x + f.width / 2, top: f.y - h, bottom: f.y - 9 };
    }
    _melee(f) {
      const a = f.attack;
      if (!a || a.kind === 'special' || a.kind === 'super' || a.elapsed < a.startup || a.elapsed >= a.startup + a.active) return;
      const other = this.fighters[1 - f.index];
      if (a.hitTargets.has(other.index) || other.hp <= 0) return;
      const centerY = f.y - f.height * (a.crouching ? .3125 : .635);
      const left = a.direction > 0 ? f.x + 12 : f.x - a.reach;
      const right = a.direction > 0 ? f.x + a.reach : f.x - 12;
      const h = this._hurtbox(other);
      if (right >= h.left && left <= h.right && centerY + 39 >= h.top && centerY - 39 <= h.bottom) {
        a.hitTargets.add(other.index);
        this._applyHit(f, other, a, clamp(other.x, left, right), centerY);
      }
    }
    _updateProjectiles(dt) {
      for (const p of this.projectiles) {
        p.x += p.vx * dt; p.traveled += Math.abs(p.vx * dt); p.life -= dt;
        if (p.x < -100 || p.x > WIDTH + 100 || p.life <= 0 || p.traveled > p.range) { p.dead = true; continue; }
        const other = this.fighters[1 - p.owner], h = this._hurtbox(other);
        if (other.hp > 0 && p.x + p.radius >= h.left && p.x - p.radius <= h.right && p.y + p.radius >= h.top && p.y - p.radius <= h.bottom) {
          this._applyHit(this.fighters[p.owner], other, Object.assign({}, p, { kind: p.type }), p.x, p.y);
          p.dead = true;
        }
      }
      // Opposing projectiles cancel; the larger super projectile survives one small shot.
      for (let i = 0; i < this.projectiles.length; i++) {
        const a = this.projectiles[i];
        if (a.dead) continue;
        for (let j = i + 1; j < this.projectiles.length; j++) {
          const b = this.projectiles[j];
          if (b.dead || a.owner === b.owner || Math.hypot(a.x - b.x, a.y - b.y) > a.radius + b.radius) continue;
          this._effect('block', (a.x + b.x) / 2, (a.y + b.y) / 2, '#d6f8f2', .3);
          if (a.type === b.type) { a.dead = true; b.dead = true; }
          else if (a.type === 'super') b.dead = true;
          else if (b.type === 'super') a.dead = true;
          else { a.dead = true; b.dead = true; }
        }
      }
      this.projectiles = this.projectiles.filter(p => !p.dead);
    }
    _applyHit(attacker, target, attack, x, y) {
      const facingAttacker = target.direction === (attacker.x >= target.x ? 1 : -1);
      const low = attack.crouching && (attack.kind === 'light' || attack.kind === 'heavy');
      const overhead = attack.airborne && (attack.kind === 'light' || attack.kind === 'heavy');
      const blocked = target.guard && facingAttacker && (!low || target.crouching) && (!overhead || !target.crouching);
      const continuingCombo = target.hitstun > 0 && target.lastAttacker === attacker.index;
      const base = attack.damage * attacker.attackPower / target.defense;
      const scaling = Math.max(.55, 1 - (continuingCombo ? attacker.combo : 0) * .08);
      const chip = attack.kind === 'special' || attack.kind === 'super' ? .13 : 0;
      const damage = Math.round(base * (blocked ? chip : scaling));
      target.hp = Math.max(this.mode === 'training' ? 1 : 0, target.hp - damage);
      target.lastDamage = damage; target.lastHitAt = this.elapsed;
      target.attack = null; target.dashTime = 0;
      const direction = attack.direction || (target.x >= attacker.x ? 1 : -1);
      target.vx = direction * attack.knockback * (blocked ? .32 : 1);
      if (blocked) {
        target.blockstun = attack.kind === 'light' ? .15 : .23;
        target.hitstun = 0; this._state(target, 'guard');
        this.hitstop = Math.max(this.hitstop, .026);
        this._effect('block', x, y, '#b8e7ee', .24, attacker.index, attack.kind);
      } else {
        target.hitstun = attack.kind === 'light' ? .25 : attack.kind === 'super' ? .60 : .39;
        target.blockstun = 0; target.guard = false; this._state(target, 'hurt'); target.stateTime = 0;
        if (!target.grounded) target.vy = Math.min(target.vy, -140);
        if (attack.kind === 'super') { target.vy = -260; target.grounded = false; }
        attacker.combo = continuingCombo ? attacker.combo + 1 : 1;
        target.lastAttacker = attacker.index;
        attacker.comboTimer = 1.1;
        this.hitstop = Math.max(this.hitstop, attack.kind === 'super' ? .10 : attack.kind === 'heavy' ? .065 : .045);
        const hitStyle = attacker.data.effects && attacker.data.effects.hit;
        const sheetLife = hitStyle && hitStyle.image ? Math.min(1.5, number(hitStyle.columns, 1, 1, 32) * number(hitStyle.rows, 1, 1, 32) / number(hitStyle.fps, 12, 1, 60)) : 0;
        this._effect('hit', x, y, hitStyle && hitStyle.color || attacker.data.colors && attacker.data.colors.accent, Math.max(sheetLife, attack.kind === 'super' ? .5 : .3), attacker.index, attack.kind);
        this.trainingStats.hits += 1; this.trainingStats.damage += damage;
        this.trainingStats.lastDamage = damage; this.trainingStats.maxCombo = Math.max(this.trainingStats.maxCombo, attacker.combo);
        this.trainingStats.comboDamage = attacker.combo > 1 ? this.trainingStats.comboDamage + damage : damage;
      }
      if (attack.kind !== 'super') attacker.power = clamp(attacker.power + (blocked ? 5 : attack.kind === 'light' ? 9 : 15), 0, 100);
      target.power = clamp(target.power + (blocked ? 3 : 7), 0, 100);
      this.lastHit = { actor: attacker.index, target: target.index, damage, combo: blocked ? 0 : attacker.combo, type: attack.kind, blocked };
      this._emit(Object.assign({ type: blocked ? 'block' : 'hit', kind: attack.kind, x, y }, this.lastHit, { type: blocked ? 'block' : 'hit' }));
    }
    _finishRound(reason) {
      const a = this.fighters[0], b = this.fighters[1];
      let winner = null;
      if (reason === 'ko') { if (a.hp > 0) winner = 0; else if (b.hp > 0) winner = 1; }
      else {
        const difference = a.hp / a.maxHp - b.hp / b.maxHp;
        if (Math.abs(difference) > .000001) winner = difference > 0 ? 0 : 1;
      }
      this.winner = winner;
      if (winner !== null) this.fighters[winner].wins += 1;
      this.phase = 'roundover'; this.phaseTime = 0; this.projectiles = [];
      this.message = reason === 'ko' ? (winner === null ? 'DOUBLE K.O.' : 'K.O.') : (winner === null ? 'DRAW' : 'TIME UP');
      this.fighters.forEach(f => { f.attack = null; f.guard = false; if (f.hp <= 0) this._state(f, 'ko'); else { f.vx = 0; this._state(f, 'idle'); } });
      this._emit({ type: reason === 'ko' ? 'ko' : 'timeup', winner, round: this.round });
    }
    _cpu(dt) {
      const f = this.fighters[1], enemy = this.fighters[0], rule = rules[this.difficulty];
      f.aiTimer -= dt;
      const input = Object.assign({}, f.aiInput);
      // Attack and jump decisions are one-frame pulses, movement/guard persist.
      for (const key of ['up', 'light', 'heavy', 'special', 'super']) f.aiInput[key] = false;
      if (f.aiTimer > 0) return input;
      const next = emptyInput();
      f.aiTimer = rule.reaction + this._random() * rule.variance;
      const distance = Math.abs(enemy.x - f.x), toward = enemy.x < f.x ? 'left' : 'right';
      const away = toward === 'left' ? 'right' : 'left';
      const danger = enemy.attack && distance < (enemy.attack.reach || 170) + 55 && enemy.attack.kind !== 'special' || this.projectiles.some(p => p.owner !== 1 && Math.abs(p.x - f.x) < 310 && Math.abs(p.y - (f.y - 120)) < 125);
      if (danger && this._random() < rule.guard && f.grounded) {
        next.guard = true; next.down = Boolean(enemy.attack && enemy.attack.crouching);
        if (distance < 110 && this._random() < .25) next[away] = true;
      } else if (!f.attack && f.hitstun <= 0 && f.blockstun <= 0) {
        const roll = this._random();
        if (distance > 130) next[toward] = true;
        if (distance < 78 && roll < .18) next[away] = true;
        if (roll < rule.aggression) {
          if (f.power >= 100 && distance < 610 && this._random() < .72) next.super = true;
          else if (distance < 140) next[this._random() < .62 ? 'light' : 'heavy'] = true;
          else if (distance < 185) next.heavy = true;
          else if (distance > 260 && this._random() < .48) next.special = true;
        }
        if (distance > 160 && distance < 440 && this._random() < (this.difficulty === 'hard' ? .13 : .065)) next.up = true;
        if (distance < 160 && this._random() < .12) next.down = true;
      }
      f.aiInput = Object.assign({}, next);
      for (const key of ['up', 'light', 'heavy', 'special', 'super']) f.aiInput[key] = false;
      return next;
    }
  }
  Engine.defaults = defaults;
  Engine.WIDTH = WIDTH; Engine.HEIGHT = HEIGHT; Engine.GROUND = GROUND;
  K.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
