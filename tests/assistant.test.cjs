const test = require('node:test');
const assert = require('node:assert/strict');
const Assist = require('../dist/js/import-assistant.js');

function glb(document) {
  const json = Buffer.from(JSON.stringify(document));
  const length = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(20 + length, 0x20);
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(length, 12); bytes.writeUInt32LE(0x4e4f534a, 16); json.copy(bytes, 20);
  return bytes;
}

const documentBase = () => ({ asset: { version: '2.0' }, nodes: [{ mesh: 0 }], meshes: [{ primitives: [{}] }], scenes: [{ nodes: [0] }], scene: 0 });

test('local classifier assigns clear English, camelCase, Mixamo and Japanese labels', () => {
  const cases = { Idle: 'idle', 'mixamo.com|Walking_Forward': 'walk', Jump: 'jump', CrouchingIdle: 'crouch',
    LightAttack: 'light', Heavy_Punch: 'heavy', Special_Attack: 'special', SuperMove: 'super',
    HitReaction: 'hurt', Guard: 'guard', Death: 'ko', 被弾: 'hurt', 超必殺技: 'super', しゃがみ: 'crouch' };
  for (const [name, expected] of Object.entries(cases)) {
    const result = Assist.classifyMotion(name);
    assert.equal(result.state, expected, name);
    assert.equal(result.method, 'naive-bayes');
    assert.ok(result.confidence >= .8);
  }
});

test('unknown or ambiguous clips are never silently assigned', () => {
  for (const name of ['Take 001', 'Armature|customMotion_04', 'Attack01', 'Punch', 'AttackIdle', 'Attack_Low', 'Break']) {
    assert.equal(Assist.classifyMotion(name).state, null, name);
  }
});

test('GLB analysis counts meshes/joints and leaves unresolved animation names for review', () => {
  const doc = documentBase(); doc.nodes.push({ name: 'Hip' }, { name: 'Spine' });
  doc.skins = [{ joints: [1, 2] }, { joints: [1] }];
  doc.animations = [{ name: 'Idle' }, { name: 'Walking_Forward' }, { name: 'HeavyPunch' }, { name: 'Action99' }];
  const result = Assist.analyzeModel(glb(doc), 'models/My_Fighter.glb');
  assert.equal(result.name, 'My Fighter'); assert.equal(result.meshCount, 1); assert.equal(result.boneCount, 2);
  assert.equal(result.model.height, 220); assert.equal(result.model.autoRig, true); assert.equal(result.model.autoMotion, true);
  assert.equal(result.model.motions.idle, 'Idle'); assert.equal(result.model.motions.walk, 'Walking_Forward');
  assert.equal(result.model.motions.heavy, 'HeavyPunch');
  assert.ok(!Object.values(result.model.motions).includes('Action99'));
  assert.ok(result.report.some(r => r.level === 'review' && r.text.includes('Action99')));
});

test('unrigged models disclose T/A humanoid scope and defaults', () => {
  const result = Assist.analyzeModel(glb(documentBase()), 'fighter.glb');
  assert.equal(result.boneCount, 0);
  assert.ok(result.report.some(r => r.level === 'review' && r.text.includes('T/A')));
  assert.deepEqual(result.stats, { health: 1000, speed: 310, jump: 850, power: 1, defense: 1 });
});

test('accepted clip names are preserved exactly for real animation lookup', () => {
  const doc = documentBase(), name = 'F'.repeat(170) + '_Idle';
  doc.animations = [{ name }];
  const result = Assist.analyzeModel(glb(doc), 'long-name.glb');
  assert.equal(result.clips[0], name);
  assert.equal(result.model.motions.idle, name);
});

test('external resources and unsupported compression produce actionable errors', () => {
  const doc = documentBase(); doc.images = [{ uri: 'https://example.invalid/texture.png' }];
  doc.extensionsUsed = ['KHR_draco_mesh_compression'];
  const result = Assist.analyzeModel(glb(doc), 'compressed.glb');
  assert.ok(result.report.some(r => r.level === 'error' && r.text.includes('外部')));
  assert.ok(result.report.some(r => r.level === 'error' && r.text.includes('KHR_draco_mesh_compression')));
});

test('GLB header, exact length, chunk alignment and resource bounds are enforced', () => {
  assert.throws(() => Assist.analyzeModel(Buffer.from('not a glb')));
  const old = glb(documentBase()); old.writeUInt32LE(1, 4); assert.throws(() => Assist.analyzeModel(old), /2.0/);
  const short = glb(documentBase()); short.writeUInt32LE(short.length + 4, 8); assert.throws(() => Assist.analyzeModel(short), /サイズ/);
  const broken = glb(documentBase()); broken.writeUInt32LE(3, 12); assert.throws(() => Assist.analyzeModel(broken), /チャンク/);
  const wrongArray = documentBase(); wrongArray.images = {}; assert.throws(() => Assist.analyzeModel(glb(wrongArray)), /配列/);
  assert.throws(() => Assist.analyzeModel(Buffer.alloc(25 * 1024 * 1024 + 1)), /25 MiB/);
});

function gridPixels(columns, rows) {
  const width = columns * 32, height = rows * 32, data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
    for (let y = row * 32 + 5; y < row * 32 + 27; y++) for (let x = col * 32 + 5; x < col * 32 + 27; x++) data[(y * width + x) * 4 + 3] = 255;
  }
  return { data, width, height };
}

test('image analysis proposes a grid only for repeated clear alpha-separated cells', () => {
  const sheet = gridPixels(3, 2);
  assert.deepEqual(Assist.inferSheetGrid(sheet.data, sheet.width, sheet.height), { columns: 3, rows: 2, clear: true });
  const icon = gridPixels(1, 1);
  assert.deepEqual(Assist.inferSheetGrid(icon.data, icon.width, icon.height), { columns: 1, rows: 1, clear: false });
  const opaque = new Uint8ClampedArray(64 * 64 * 4).fill(255);
  assert.deepEqual(Assist.inferSheetGrid(opaque, 64, 64), { columns: 1, rows: 1, clear: false });
});

test('stage analysis reports aspect-ratio crop and does not pretend to infer frame rate', () => {
  const result = Assist.analyzeImage({ width: 900, height: 1600 }, 'stage');
  assert.equal(result.columns, 1); assert.equal(result.rows, 1);
  assert.ok(result.report.some(r => r.level === 'review' && r.text.includes('端が切れる')));
  const unknown = Assist.analyzeImage({ width: 320, height: 320 }, 'effect');
  assert.equal(unknown.columns, 1); assert.equal(unknown.fps, 24);
  assert.ok(unknown.report.some(r => r.text.includes('初期値24fps')));
});
