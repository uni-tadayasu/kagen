'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/js/engine.js');
const Engine = globalThis.Kagen.Engine;
const hero = { id: 'ren', name: 'REN', stats: { health: 1000, speed: 310, jump: 850, power: 1, defense: 1 }, colors: { accent: '#b8ff65' } };
const rival = { id: 'vera', name: 'VERA', stats: { health: 1000, speed: 290, jump: 800, power: 1, defense: 1 }, colors: { accent: '#ff7864' } };
function advance(e, seconds, first = {}, second = {}) {
  for (let t = 0; t < seconds - 1e-8; t += 1 / 120) e.step(Math.min(1 / 120, seconds - t), first, second);
}
function ready(config = {}) {
  const e = new Engine(Object.assign({ p1: hero, p2: rival, mode: 'local' }, config));
  e.start(); advance(e, 1.6); assert.equal(e.phase, 'fight'); return e;
}
function close(e, distance = 100) { e.fighters[0].x = 560; e.fighters[1].x = 560 + distance; }

test('a new match has a real round intro, responsive movement, jumping and crouching', () => {
  const e = new Engine({ p1: hero, p2: rival, mode: 'local' });
  assert.equal(e.phase, 'idle'); e.start(); assert.equal(e.phase, 'intro');
  advance(e, .5, { right: true }); assert.equal(e.fighters[0].x, 360, 'intro does not permit attacks or movement');
  advance(e, 1.1); const x = e.fighters[0].x;
  advance(e, .25, { right: true }); assert.ok(e.fighters[0].x > x + 65);
  advance(e, .16, { up: true, right: true }); assert.ok(e.fighters[0].y < 500);
  advance(e, 1, { up: true }); assert.equal(e.fighters[0].y, 576, 'a held jump does not auto-repeat');
  advance(e, .1, { down: true }); assert.equal(e.fighters[0].state, 'crouch');
});

test('light attack damages only in range and held input does not repeat', () => {
  const e = ready(); close(e);
  const hp = e.fighters[1].hp;
  advance(e, 1, { light: true });
  assert.equal(e.fighters[1].hp, hp - 46);
  assert.equal(e.fighters[0].power, 9);
  close(e); advance(e, .05, {}); advance(e, .45, { light: true });
  assert.ok(e.fighters[1].hp < hp - 46, 'a released and re-pressed attack can hit again');
  const far = ready(); advance(far, .6, { light: true }); assert.equal(far.fighters[1].hp, 1000);
});

test('standing guard blocks normal attacks, crouch guard is required for low attacks', () => {
  const e = ready(); close(e);
  advance(e, .5, { heavy: true }, { guard: true });
  assert.equal(e.fighters[1].hp, 1000); assert.equal(e.lastHit.blocked, true);
  const low = ready(); close(low);
  advance(low, .5, { down: true, light: true }, { guard: true });
  assert.ok(low.fighters[1].hp < 1000); assert.equal(low.lastHit.blocked, false);
  const guarded = ready(); close(guarded);
  advance(guarded, .5, { down: true, light: true }, { guard: true, down: true });
  assert.equal(guarded.fighters[1].hp, 1000);
});

test('projectiles cross the arena, hit, and only one fires for a held button', () => {
  const events = [];
  const e = ready({ onEvent: event => events.push(event) });
  advance(e, 2.5, { special: true });
  assert.equal(events.filter(x => x.type === 'projectile').length, 1);
  assert.ok(e.fighters[1].hp < 1000);
  assert.equal(e.projectiles.length, 0);
});

test('super requires a full meter and spends it outside training', () => {
  const e = ready(); close(e, 200);
  advance(e, .1, { super: true }); assert.equal(e.fighters[0].attack, null);
  advance(e, .05); e.fighters[0].power = 100;
  advance(e, .05, { super: true }); assert.equal(e.fighters[0].state, 'super'); assert.equal(e.fighters[0].power, 0);
  advance(e, .8); assert.ok(e.fighters[1].hp <= 765);
});

test('both players can win rounds and the first player to two wins wins the match', () => {
  for (const winner of [0, 1]) {
    const e = ready({ roundsToWin: 2 });
    e.fighters[1 - winner].hp = 1; close(e);
    advance(e, .5, winner === 0 ? { light: true } : {}, winner === 1 ? { light: true } : {});
    assert.equal(e.phase, 'roundover'); assert.equal(e.winner, winner); assert.equal(e.fighters[winner].wins, 1);
    advance(e, 4); assert.equal(e.phase, 'fight'); assert.equal(e.round, 2); assert.equal(e.fighters[winner].wins, 1);
    e.fighters[1 - winner].hp = 1; close(e);
    advance(e, .5, winner === 0 ? { light: true } : {}, winner === 1 ? { light: true } : {});
    advance(e, 2.3); assert.equal(e.phase, 'matchover'); assert.equal(e.winner, winner); assert.equal(e.fighters[winner].wins, 2);
  }
});

test('timeout compares remaining health percentage; ties and simultaneous KOs award no win', () => {
  const e = ready({ p1: Object.assign({}, hero, { stats: { health: 2000 } }) });
  e.fighters[0].hp = 1000; e.fighters[1].hp = 600; e.time = .02;
  advance(e, .1); assert.equal(e.winner, 1); assert.equal(e.message, 'TIME UP');
  const tie = ready(); tie.time = .01; advance(tie, .05);
  assert.equal(tie.message, 'DRAW'); assert.equal(tie.winner, null); assert.deepEqual(tie.fighters.map(f => f.wins), [0, 0]);
  const double = ready(); double.fighters.forEach(f => f.hp = 0); advance(double, .01);
  assert.equal(double.message, 'DOUBLE K.O.'); assert.equal(double.winner, null);
});

test('training cannot KO, regenerates health, keeps meter full, and supports a guard dummy', () => {
  const e = ready({ mode: 'training' }); close(e);
  assert.equal(e.time, Infinity); assert.equal(e.fighters[0].power, 100);
  e.fighters[1].hp = 1; e.fighters[1].lastHitAt = e.elapsed; advance(e, .4, { heavy: true });
  assert.equal(e.phase, 'fight'); assert.equal(e.fighters[1].hp, 1);
  advance(e, 2); assert.equal(e.fighters[1].hp, 1000); assert.equal(e.fighters[0].power, 100);
  e.setTrainingBehavior('guard'); close(e); advance(e, .5, { light: true });
  assert.equal(e.fighters[1].hp, 1000); assert.equal(e.lastHit.blocked, true);
  e.resetPositions(); assert.equal(e.fighters[0].x, 360); assert.equal(e.fighters[1].x, 920); assert.equal(e.trainingStats.hits, 0);
});

test('CPU closes distance, attacks and can finish a match without user input', () => {
  const events = [];
  const e = ready({ mode: 'cpu', difficulty: 'hard', roundsToWin: 1, seed: 12345, onEvent: x => events.push(x) });
  advance(e, 55);
  assert.ok(events.some(x => x.type === 'hit' && x.actor === 1), 'AI attacks actually connect');
  assert.equal(e.phase, 'matchover'); assert.equal(e.winner, 1);
});

test('independent identical simulations produce the same CPU result; bad deltas are ignored', () => {
  const a = ready({ mode: 'cpu', seed: 99 }), b = ready({ mode: 'cpu', seed: 99 });
  advance(a, 7, { right: true }); advance(b, 7, { right: true });
  assert.deepEqual(a.fighters.map(f => [f.hp, f.x, f.y, f.power]), b.fighters.map(f => [f.hp, f.x, f.y, f.power]));
  const previous = a.time; a.step(NaN, {}); a.step(-3, {}); a.step(Infinity, {}); assert.equal(a.time, previous);
  a.step(100, {}); assert.ok(a.time >= previous - .101, 'huge frame gaps are capped');
});

test('double tap dashes farther than walking and body collision prevents ground overlap', () => {
  const e = ready(); advance(e, .02, { right: true }); advance(e, .04); const x = e.fighters[0].x;
  advance(e, .12, { right: true }); assert.ok(e.fighters[0].x - x > 65);
  close(e, 100); advance(e, 1, { right: true }, { left: true });
  assert.ok(Math.abs(e.fighters[1].x - e.fighters[0].x) >= 67.4);
});

test('a confirmed light can cancel into heavy for a genuine combo', () => {
  const e = ready(); close(e, 83);
  advance(e, .13, { light: true });
  assert.ok(e.fighters[1].hp < 1000);
  advance(e, .32, { heavy: true });
  assert.equal(e.lastHit.combo, 2);
  assert.ok(e.fighters[1].hp < 900);
});

test('GLB character size changes hurtboxes and opponents always face each other', () => {
  const giant = Object.assign({}, hero, {model:{height:300,scale:1.2}});
  const e=ready({p1:giant});
  assert.equal(e.fighters[0].height,360);
  assert.ok(e.fighters[0].width>100);
  advance(e,.03,{heavy:true});
  e.fighters[1].x=100;advance(e,.01);
  assert.equal(e.fighters[0].direction,-1);
  assert.equal(e.fighters[0].attack.direction,-1);
});
