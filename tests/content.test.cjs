const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../dist/js/content.js'), 'utf8');
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
function context(existing = {}) {
  const values = new Map(Object.entries(existing));
  let fail = false;
  const sandbox = {
    setTimeout, clearTimeout, atob, TextEncoder, TextDecoder, Uint8Array, Date,
    localStorage: {
      getItem: k => values.get(k) ?? null,
      setItem: (k, v) => { if (fail) throw new Error('quota'); values.set(k, String(v)); },
      removeItem: k => values.delete(k)
    }
  };
  vm.createContext(sandbox); vm.runInContext(source, sandbox);
  return { C: sandbox.Kagen.Content, values, failWrites: () => { fail = true; } };
}
function file(pack) { const raw = JSON.stringify(pack); return { size: Buffer.byteLength(raw), text: async () => raw }; }
function pack(id = 'azure') { return { format: 'kagen', version: 1, type: 'character', character: { id, name: id.toUpperCase() } }; }
function glb(document = { asset: { version: '2.0' }, nodes: [{}], scenes: [{ nodes: [0] }], scene: 0 }, binary) {
  const json = Buffer.from(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binLength = binary ? Math.ceil(binary.length / 4) * 4 : 0;
  const buffer = Buffer.alloc(12 + 8 + jsonLength + (binary ? 8 + binLength : 0));
  buffer.writeUInt32LE(0x46546c67, 0); buffer.writeUInt32LE(2, 4); buffer.writeUInt32LE(buffer.length, 8);
  buffer.writeUInt32LE(jsonLength, 12); buffer.writeUInt32LE(0x4e4f534a, 16); buffer.fill(32, 20, 20 + jsonLength); json.copy(buffer, 20);
  if (binary) { buffer.writeUInt32LE(binLength, 20 + jsonLength); buffer.writeUInt32LE(0x004e4942, 24 + jsonLength); binary.copy(buffer, 28 + jsonLength); }
  return 'data:model/gltf-binary;base64,' + buffer.toString('base64');
}

test('built-ins supply two playable fighters and initial training stage', () => {
  const { C } = context();
  assert.equal(C.getCharacters().length, 2);
  assert.equal(C.getStages()[0].id, 'training-grid');
  for (const fighter of C.getCharacters()) {
    assert.ok(fighter.stats.health >= 1000);
    for (const move of ['light', 'heavy', 'special', 'super']) assert.ok(fighter.moves[move].damage > 0);
  }
});

test('validation fills defaults and accepts a self-contained image', () => {
  const { C } = context();
  const character = C.validateCharacter({ id: 'custom-a', name: '独自ファイター', visual: { image: pixel } });
  assert.equal(character.stats.speed, 310);
  assert.equal(character.visual.width, 160);
  assert.equal(character.moves.special.name, '気弾');
  assert.equal(C.validateStage({ id: 'picture', visual: { image: pixel } }).visual.theme, 'image');
});

test('validation rejects external, SVG, executable and mislabelled images', () => {
  const { C } = context();
  for (const image of ['https://example.test/p.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'data:image/png;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==']) {
    assert.throws(() => C.validateCharacter({ id: 'bad-image', visual: { image } }));
  }
});

test('numerical limits and data types are enforced', () => {
  const { C } = context();
  for (const stats of [{ health: 1e8 }, { speed: '310' }, { power: NaN }, { defense: 0 }]) {
    assert.throws(() => C.validateCharacter({ id: 'invalid', stats }));
  }
  assert.throws(() => C.validateCharacter({ id: '../escape' }));
  assert.throws(() => C.validateCharacter({ id: 'bad-move', moves: { light: { startup: -1 } } }));
  assert.throws(() => C.validateStage({ id: 'bad-color', colors: { accent: 'url(javascript:1)' } }));
  assert.throws(() => C.validateCharacter({ id: 'sheet', sprites: { image: pixel, frameWidth: 128, frameHeight: 128, animations: { idle: { frames: [0] } } } }));
});

test('only recognized schema fields survive validation', () => {
  const { C } = context();
  const input = JSON.parse('{"id":"safe","__proto__":{"polluted":true},"script":"alert(1)","stats":{"health":1000,"run":"evil"}}');
  const result = C.validateCharacter(input);
  assert.equal(Object.hasOwn(result, '__proto__'), false);
  assert.equal(result.script, undefined);
  assert.equal(result.stats.run, undefined);
  assert.equal({}.polluted, undefined);
});

test('imports persist, reload, export, update and delete custom content', async () => {
  const env = context();
  assert.equal((await env.C.init()).kind, 'localstorage');
  const result = await env.C.importFile(file(pack()));
  assert.equal(result.characters, 1);
  assert.equal(result.items[0].id, 'azure');
  assert.equal(env.C.getCharacters().length, 3);
  const second = context(Object.fromEntries(env.values)); await second.C.init();
  assert.equal(second.C.getCharacters()[2].name, 'AZURE');
  const backup = second.C.exportBackup();
  assert.equal(backup.characters.length, 1);
  assert.equal(backup.type, 'bundle');
  await second.C.saveCharacter({ id: 'azure', name: 'UPDATED' });
  assert.equal(second.C.getCharacters().length, 3);
  assert.equal(second.C.getCharacters()[2].name, 'UPDATED');
  assert.equal(await second.C.remove('character', 'azure'), true);
  assert.equal(second.C.getCharacters().length, 2);
});

test('parallel writes are serialized without losing prior imports', async () => {
  const { C } = context();
  await Promise.all([C.importFile(file(pack('alpha'))), C.importFile(file(pack('beta'))), C.saveStage({ id: 'night-room' })]);
  assert.equal(C.getCharacters().length, 4);
  assert.equal(C.getStages().length, 2);
});

test('failed writes leave previous content unchanged and report the error', async () => {
  const env = context();
  await env.C.importFile(file(pack('saved')));
  env.failWrites();
  await assert.rejects(env.C.importFile(file(pack('lost'))), /保存できませんでした/);
  assert.equal(env.C.getCharacters().length, 3);
  assert.equal(env.C.getCharacters()[2].id, 'saved');
  assert.ok(env.C.storageStatus.error);
});

test('bundle import is atomic when any member fails validation', async () => {
  const { C } = context();
  await assert.rejects(C.importFile(file({ format: 'kagen', version: 1, type: 'bundle', characters: [{ id: 'valid' }, { id: 'invalid', stats: { speed: -10 } }], stages: [] })));
  assert.equal(C.getCharacters().length, 2);
});

test('built-in IDs, duplicate IDs and unsupported versions are rejected', async () => {
  const { C } = context();
  await assert.rejects(C.importFile(file(pack('ren'))), /初期データ/);
  await assert.rejects(C.remove('stage', 'training-grid'), /初期データ/);
  await assert.rejects(C.importFile(file({ ...pack(), version: 2 })), /version 1/);
  await assert.rejects(C.importFile(file({ format: 'kagen', version: 1, type: 'bundle', characters: [{ id: 'same' }, { id: 'same' }], stages: [] })), /重複/);
  await assert.rejects(C.importFile({ size: 101 * 1024 * 1024, text: async () => '' }), /100MB/);
});

test('corrupt saved entries do not prevent use of valid entries or built-ins', async () => {
  const { C } = context({ 'kagen:content:v1': JSON.stringify({ characters: [{ id: 'okay' }, { id: 'bad', stats: { health: -1 } }], stages: [] }) });
  await C.init();
  assert.equal(C.getCharacters().length, 3);
  assert.match(C.storageStatus.warning, /1件/);
});

test('templates are independent valid import packages', async () => {
  const { C } = context();
  const char = C.characterTemplate(), stage = C.stageTemplate();
  await C.importFile(file(char)); await C.importFile(file(stage));
  char.character.name = 'MUTATED';
  assert.equal(C.getCharacters()[2].name, 'MY FIGHTER');
  assert.equal(C.getStages()[1].id, 'my-stage');
});

test('GLB v2 models validate with defaults and recognized animation mappings', () => {
  const { C } = context();
  const model = C.validateModel({ data: glb() });
  assert.equal(model.scale, 1); assert.equal(model.rotation, 0); assert.equal(model.clips.length, 0);
  assert.equal(model.height, 220); assert.equal(model.autoRig, true); assert.equal(model.autoMotion, true);
  for (const height of [140, 220, 300]) assert.equal(C.validateModel({ data: glb(), height }).height, height);
  assert.equal(C.validateModel({ data: glb(), autoRig: false, autoMotion: false }).autoRig, false);
  const animated = glb({ asset: { version: '2.0' }, animations: [{ name: 'Idle', channels: [], samplers: [] }] });
  const character = C.validateCharacter({ id: 'model-fighter', model: { data: animated, motions: { idle: 'Idle' }, rotation: 90 } });
  assert.equal(character.model.motions.idle, 'Idle');
  assert.equal(character.model.clips[0], 'Idle');
  assert.throws(() => C.validateModel({ data: animated, motions: { walk: 'Missing' } }), /GLBにありません/);
  assert.equal(C.validateModel({ data: glb().replace('model/gltf-binary', 'application/octet-stream') }).data.startsWith('data:model/gltf-binary;'), true);
});

test('GLB external resources and unsupported compression are rejected', () => {
  const { C } = context();
  assert.throws(() => C.validateModel({ data: glb({ asset: { version: '2.0' }, buffers: [{ byteLength: 4, uri: 'https://example.test/a.bin' }] }) }), /外部ファイル/);
  assert.throws(() => C.validateModel({ data: glb({ asset: { version: '2.0' }, images: [{ uri: 'texture.png' }] }) }), /外部ファイル/);
  for (const name of ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu']) {
    assert.throws(() => C.validateModel({ data: glb({ asset: { version: '2.0' }, extensionsUsed: [name] }) }), /圧縮/);
  }
  assert.throws(() => C.validateModel({ data: 'https://example.test/fighter.glb' }), /埋め込みGLB/);
});

test('GLB binary bounds, cyclic nodes, version and model transforms are validated', () => {
  const { C } = context();
  const valid = glb({ asset: { version: '2.0' }, buffers: [{ byteLength: 4 }], bufferViews: [{ buffer: 0, byteLength: 4 }] }, Buffer.from([0, 0, 0, 0]));
  assert.ok(C.validateModel({ data: valid }));
  assert.throws(() => C.validateModel({ data: glb({ asset: { version: '2.0' }, buffers: [{ byteLength: 8 }] }, Buffer.alloc(4)) }), /長さ/);
  assert.throws(() => C.validateModel({ data: glb({ asset: { version: '2.0' }, buffers: [{ byteLength: 4 }], bufferViews: [{ buffer: 0, byteOffset: 3, byteLength: 4 }] }, Buffer.alloc(4)) }), /範囲/);
  assert.throws(() => C.validateModel({ data: glb({ asset: { version: '2.0' }, nodes: [{ children: [1] }, { children: [0] }] }) }), /循環/);
  assert.throws(() => C.validateModel({ data: glb({ asset: { version: '1.0' } }) }), /glTF 2.0/);
  assert.throws(() => C.validateModel({ data: valid, scale: 3 }), /model.scale/);
  assert.throws(() => C.validateModel({ data: valid, rotation: 360 }), /model.rotation/);
  assert.throws(() => C.validateModel({ data: valid, height: 1000 }), /model.height/);
  assert.throws(() => C.validateModel({ data: valid, autoRig: 'yes' }), /model.autoRig/);
  const broken = Buffer.from(valid.split(',')[1], 'base64'); broken.writeUInt32LE(123, 8);
  assert.throws(() => C.validateModel({ data: 'data:model/gltf-binary;base64,' + broken.toString('base64') }), /ヘッダー/);
});

test('move effects support safe presets and image sheets while checking dimensions', () => {
  const { C } = context();
  const character = C.validateCharacter({ id: 'effects', effects: { special: { preset: 'flame', color: '#ff8800', image: pixel }, super: { preset: 'electric', scale: 2 }, hit: { preset: 'slash' } } });
  assert.equal(character.effects.special.fps, 24);
  assert.equal(character.effects.super.scale, 2);
  assert.equal(character.effects.hit.color, character.colors.accent);
  assert.throws(() => C.validateCharacter({ id: 'bad', effects: { special: { preset: 'script' } } }), /エフェクト/);
  assert.throws(() => C.validateCharacter({ id: 'bad', effects: { special: { image: pixel, columns: 2 } } }), /割り切れる/);
  assert.throws(() => C.validateCharacter({ id: 'bad', effects: { hit: { image: 'https://example.test/hit.png' } } }), /PNGまたはWebP/);
  assert.throws(() => C.validateCharacter({ id: 'bad', effects: { super: { columns: 17 } } }), /effect.columns/);
});
