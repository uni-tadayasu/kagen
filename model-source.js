/* kagen GLB model renderer. Runtime dependencies: three.js r180 (MIT). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const K = globalThis.Kagen = globalThis.Kagen || {};
const records = new Map();
let fighterInstances = new WeakMap();
let renderer = null, scene = null, camera = null;
let initializationError = null;
const MAX_BYTES = 25 * 1024 * 1024;
const LOGICAL = 512, BASELINE = 440;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const onceStates = new Set(['jump', 'light', 'heavy', 'special', 'super', 'hurt', 'ko']);
const patterns = {
  idle: /idle|stand|rest|待機|立ち/i,
  walk: /walk|run|locomotion|move|歩|走/i,
  jump: /jump|leap|跳/i,
  crouch: /crouch|duck|しゃが/i,
  guard: /block|guard|defend|防御/i,
  light: /light|jab|punch|attack[_. -]?0?1|弱|パンチ/i,
  heavy: /heavy|kick|attack[_. -]?0?2|強|キック/i,
  special: /special|skill|cast|shot|技/i,
  super: /super|ultimate|limit|必殺|超/i,
  hurt: /hurt|damage|reaction|被弾/i,
  ko: /death|dead|die|defeat|knockout|^ko$|倒/i
};

function init() {
  if (initializationError) return false;
  if (renderer) return true;
  try {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1);
    renderer.setSize(LOGICAL, LOGICAL, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xeaf7ff, 0x42495b, 2.25));
    const key = new THREE.DirectionalLight(0xfff3dc, 2.5);
    key.position.set(-3, 5, 6); scene.add(key);
    const fill = new THREE.DirectionalLight(0xa6d9ff, 1.65);
    fill.position.set(4, 3, -2); scene.add(fill);
    camera = new THREE.OrthographicCamera(-2.56, 2.56, 2.56, -2.56, .01, 60);
    camera.position.set(0, 1.84, 10); camera.lookAt(0, 1.84, 0); camera.updateProjectionMatrix();
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      initializationError = '3D描画が一時停止しました。ページを再読み込みしてください。';
    });
    return true;
  } catch (error) {
    renderer = null;
    initializationError = 'このブラウザではWebGLによる3D描画を開始できません。ブラウザのハードウェアアクセラレーションを確認してください。';
    return false;
  }
}

function decodeGLB(data) {
  if (typeof data !== 'string' || !/^data:(?:model\/gltf-binary|application\/octet-stream);base64,/i.test(data)) {
    throw new Error('GLBモデルは埋め込み形式で指定してください。');
  }
  const encoded = data.slice(data.indexOf(',') + 1);
  if (encoded.length > Math.ceil(MAX_BYTES * 4 / 3) + 8) throw new Error('GLBモデルの上限は25MBです。');
  let binary;
  try { binary = atob(encoded); } catch (_) { throw new Error('GLBデータを読み取れません。元のGLBファイルを選び直してください。'); }
  if (binary.length < 20 || binary.length > MAX_BYTES) throw new Error('GLBファイルが空か、25MBを超えています。');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.length) {
    throw new Error('glTF 2.0形式の正しいGLBファイルを指定してください。');
  }
  let json = null, offset = 12;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) throw new Error('GLBのデータが途中で切れています。');
    const size = view.getUint32(offset, true), type = view.getUint32(offset + 4, true);
    offset += 8;
    if (size > bytes.length - offset || size % 4 !== 0) throw new Error('GLBの内部データが破損しています。');
    if (type === 0x4e4f534a) {
      try { json = JSON.parse(new TextDecoder().decode(bytes.subarray(offset, offset + size)).replace(/\0+$/, '').trim()); }
      catch (_) { throw new Error('GLBのモデル設定を読み取れません。'); }
    }
    offset += size;
  }
  if (!json || json.asset?.version !== '2.0') throw new Error('glTF 2.0のモデル情報がありません。');
  const compressed = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];
  if ([...(json.extensionsRequired || []), ...(json.extensionsUsed || [])].some(name => compressed.includes(name))) {
    throw new Error('このGLBはDraco・Meshopt・KTX2圧縮を使用しています。圧縮を無効にしてGLBを書き出してください。');
  }
  for (const item of [...(json.buffers || []), ...(json.images || [])]) {
    if (item.uri && !/^data:/i.test(item.uri)) throw new Error('画像とバッファをGLBの内部に埋め込んで書き出してください。外部ファイル参照は読み込めません。');
  }
  if ((json.nodes?.length || 0) > 4096 || (json.animations?.length || 0) > 256) {
    throw new Error('このモデルは構成が大きすぎます。ノードまたはアニメーション数を減らしてください。');
  }
  return bytes.buffer;
}

function publicError(error) {
  const message = String(error?.message || error || '');
  if (/^[\s\S]*[\u3040-\u30ff\u3400-\u9fff]/.test(message)) return message.slice(0, 240);
  if (/draco|meshopt|ktx|basis/i.test(message)) return '圧縮形式に未対応です。Draco・Meshopt・KTX2を無効にしてGLBを書き出してください。';
  if (/texture|image|bitmap/i.test(message)) return 'モデル内のテクスチャを読み込めません。画像を埋め込んだGLBを指定してください。';
  return 'GLBモデルを読み込めません。標準のglTF 2.0形式で、画像を埋め込んで書き出し直してください。';
}

function disposeRecord(record) {
  if (!record?.source) return;
  const geometries = new Set(), materials = new Set(), textures = new Set();
  record.source.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    for (const mat of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
      materials.add(mat);
      for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value);
    }
  });
  geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose());
}


function collectMeshes(source) {
  const meshes = [], bones = [];
  source.traverse(object => { if (object.isMesh && object.geometry?.attributes.position) meshes.push(object); if (object.isBone) bones.push(object); });
  return { meshes, bones };
}
function rigMap(source) {
  const result = {};
  source.traverse(bone => {
    if (!bone.isBone) return;
    const raw = String(bone.name || '').toLowerCase();
    const n = raw.replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff]/g, '');
    const side = /left|左|(?:^|[_.:| -])l(?:[_.:| -]|$)/i.test(raw) ? 'left'
      : /right|右|(?:^|[_.:| -])r(?:[_.:| -]|$)/i.test(raw) ? 'right' : null;
    let role = null;
    if (/head|頭/.test(n) && !/end|tip/.test(n)) role = 'head';
    else if (/hips|pelvis|hip$|腰|下半身/.test(n)) role = 'hips';
    else if (/chest|spine2|spine1|spine$|上半身/.test(n)) role = 'chest';
    if (side) {
      if (/forearm|lowerarm|elbow|ひじ|肘/.test(n) && !/twist/.test(n)) role = side + 'LowerArm';
      else if (/upperarm|arm$|腕$/.test(n) && !/lower|fore|twist/.test(n)) role = side + 'UpperArm';
      else if (/hand$|wrist|手首/.test(n)) role = side + 'Hand';
      else if (/upperleg|upleg|thigh|腿|もも/.test(n) && !/twist/.test(n)) role = side + 'UpperLeg';
      else if (/lowerleg|calf|shin|knee|leg$|ひざ|膝/.test(n) && !/upper|thigh|upleg|twist/.test(n)) role = side + 'LowerLeg';
      else if (/foot|ankle|足首/.test(n) && !/toe|end/.test(n)) role = side + 'Foot';
    }
    for (const known of ['hips','chest','head','leftUpperArm','leftLowerArm','leftHand','rightUpperArm','rightLowerArm','rightHand','leftUpperLeg','leftLowerLeg','leftFoot','rightUpperLeg','rightLowerLeg','rightFoot']) {
      if (raw === 'kagen_' + known.toLowerCase()) role = known;
    }
    if (role && !result[role]) result[role] = bone;
  });
  return result;
}
function median(values) {
  if (!values.length) return 0;
  const v = values.slice().sort((a,b) => a-b); return v[Math.floor(v.length/2)];
}
function autoRigHumanoid(source, bounds, meshes) {
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  const h = size.y, cx = center.x, z = center.z, floor = bounds.min.y;
  if (size.x / h < .22 || size.x / h > 1.5 || size.z / h > .72 || size.z / h < .025) {
    return { applied: false, warning: '要調整：人型の体格を判定できなかったため、自動骨格は適用していません。' };
  }
  const sample = [], total = meshes.reduce((n,m) => n+m.geometry.attributes.position.count,0);
  const step = Math.max(1, Math.ceil(total/18000));
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position;
    for (let i=0;i<pos.count;i+=step) { point.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld); sample.push(point.clone()); }
  }
  const arms = {}, legs = {};
  for (const side of [-1,1]) {
    arms[side] = sample.filter(p => (p.x-cx)*side > h*.14 && (p.y-floor)/h > .44 && (p.y-floor)/h < .87);
    legs[side] = sample.filter(p => (p.x-cx)*side > h*.035 && (p.x-cx)*side < h*.23 && (p.y-floor)/h < .37);
  }
  const head = sample.filter(p => p.y > floor+h*.84 && Math.abs(p.x-cx)<h*.16);
  if (arms[-1].length<4 || arms[1].length<4 || legs[-1].length<4 || legs[1].length<4 || head.length<4) {
    return { applied:false, warning:'要調整：左右の腕・脚を十分に識別できません。TポーズまたはAポーズの人型モデルを推奨します。' };
  }
  const pts = {
    hips:new THREE.Vector3(cx,floor+h*.49,z),
    chest:new THREE.Vector3(cx,floor+h*.73,z),
    head:new THREE.Vector3(cx,floor+h*.89,z)
  };
  for (const side of [-1,1]) {
    const label=side<0?'left':'right';
    const spread=Math.min(h*.56,Math.max(...arms[side].map(p=>Math.abs(p.x-cx))));
    const outer=arms[side].filter(p=>Math.abs(p.x-cx)>spread*.83);
    const handY=clamp(median(outer.map(p=>p.y)),floor+h*.46,floor+h*.81);
    const handZ=median(outer.map(p=>p.z));
    pts[label+'UpperArm']=new THREE.Vector3(cx+side*h*.16,floor+h*.76,z);
    pts[label+'Hand']=new THREE.Vector3(cx+side*spread*.94,handY,handZ);
    pts[label+'LowerArm']=pts[label+'UpperArm'].clone().lerp(pts[label+'Hand'],.51);
    const legX=clamp(median(legs[side].map(p=>Math.abs(p.x-cx))),h*.06,h*.14);
    pts[label+'UpperLeg']=new THREE.Vector3(cx+side*legX,floor+h*.49,z);
    pts[label+'LowerLeg']=new THREE.Vector3(cx+side*legX,floor+h*.27,z);
    pts[label+'Foot']=new THREE.Vector3(cx+side*legX,floor+h*.055,z+h*.015);
  }
  const parents={hips:null,chest:'hips',head:'chest',leftUpperArm:'chest',leftLowerArm:'leftUpperArm',leftHand:'leftLowerArm',rightUpperArm:'chest',rightLowerArm:'rightUpperArm',rightHand:'rightLowerArm',leftUpperLeg:'hips',leftLowerLeg:'leftUpperLeg',leftFoot:'leftLowerLeg',rightUpperLeg:'hips',rightLowerLeg:'rightUpperLeg',rightFoot:'rightLowerLeg'};
  const names=Object.keys(parents), bones={}, localPoints={}, inverse=new THREE.Matrix4().copy(source.matrixWorld).invert();
  for(const name of names) localPoints[name]=pts[name].clone().applyMatrix4(inverse);
  for(const name of names) {
    const bone=new THREE.Bone();bone.name='KAGEN_'+name;
    const parent=parents[name];bone.position.copy(localPoints[name]);
    if(parent){bone.position.sub(localPoints[parent]);bones[parent].add(bone);}else source.add(bone);
    bones[name]=bone;
  }
  source.updateMatrixWorld(true);
  const skeleton=new THREE.Skeleton(names.map(name=>bones[name]));skeleton.calculateInverses();
  const segments={
    hips:[pts.hips,pts.chest],chest:[pts.chest,pts.head],head:[pts.head,new THREE.Vector3(cx,floor+h,z)]
  };
  for(const side of ['left','right']) {
    segments[side+'UpperArm']=[pts[side+'UpperArm'],pts[side+'LowerArm']];
    segments[side+'LowerArm']=[pts[side+'LowerArm'],pts[side+'Hand']];
    segments[side+'Hand']=[pts[side+'Hand'],pts[side+'Hand'].clone().add(new THREE.Vector3((side==='left'?-1:1)*h*.055,-h*.015,0))];
    segments[side+'UpperLeg']=[pts[side+'UpperLeg'],pts[side+'LowerLeg']];
    segments[side+'LowerLeg']=[pts[side+'LowerLeg'],pts[side+'Foot']];
    segments[side+'Foot']=[pts[side+'Foot'],pts[side+'Foot'].clone().add(new THREE.Vector3(0,-h*.015,h*.08))];
  }
  const lines=Object.fromEntries(names.map(name=>[name,new THREE.Line3(...segments[name])]));
  const nearest=new THREE.Vector3();
  for(const mesh of meshes) {
    const geometry=mesh.geometry.clone(),pos=geometry.attributes.position;
    const indices=new Uint16Array(pos.count*4),weights=new Float32Array(pos.count*4);
    for(let i=0;i<pos.count;i++) {
      point.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
      const yy=(point.y-floor)/h,xx=(point.x-cx)/h,side=xx<0?'left':'right';
      let candidates;
      if(yy>.84 && Math.abs(xx)<.20)candidates=['head','chest'];
      else if(Math.abs(xx)>.14 && yy>.43 && yy<.91)candidates=[side+'UpperArm',side+'LowerArm',side+'Hand','chest'];
      else if(yy<.50)candidates=[side+'UpperLeg',side+'LowerLeg',side+'Foot','hips'];
      else candidates=['hips','chest','head'];
      const distances=candidates.map(name=>{lines[name].closestPointToPoint(point,true,nearest);return {index:names.indexOf(name),weight:1/Math.pow(nearest.distanceTo(point)+h*.022,4)};}).sort((a,b)=>b.weight-a.weight).slice(0,4);
      const sum=distances.reduce((v,d)=>v+d.weight,0);
      distances.forEach((d,j)=>{indices[i*4+j]=d.index;weights[i*4+j]=d.weight/sum;});
    }
    geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indices,4));
    geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
    const skinned=new THREE.SkinnedMesh(geometry,mesh.material);
    THREE.Object3D.prototype.copy.call(skinned,mesh,false);
    skinned.geometry=geometry;skinned.material=mesh.material;skinned.frustumCulled=false;
    if(mesh.morphTargetInfluences)skinned.morphTargetInfluences=mesh.morphTargetInfluences.slice();
    if(mesh.morphTargetDictionary)skinned.morphTargetDictionary={...mesh.morphTargetDictionary};
    for(const child of [...mesh.children])skinned.add(child);
    const parent=mesh.parent;parent.remove(mesh);parent.add(skinned);
    source.updateMatrixWorld(true);skinned.bind(skeleton,skinned.matrixWorld);
  }
  source.updateMatrixWorld(true);
  return {applied:true,warning:'簡易自動骨格：15本の骨と頂点ウェイトを生成しました。腕・脚の曲がりをプレビューで確認してください。'};
}
function prepareRig(source, character) {
  let {meshes,bones}=collectMeshes(source);
  const info={autoRigApplied:false,proceduralMotion:false,boneCount:bones.length,mappedBoneCount:0,warning:'',height:clamp(finite(character.model?.height,220),120,360)};
  if(!meshes.some(m=>m.isSkinnedMesh)&&!bones.length&&character.model?.autoRig!==false) {
    const result=autoRigHumanoid(source,new THREE.Box3().setFromObject(source),meshes);
    info.autoRigApplied=result.applied;info.warning=result.warning;
    ({meshes,bones}=collectMeshes(source));
  }
  const map=rigMap(source);info.boneCount=bones.length;info.mappedBoneCount=Object.keys(map).length;
  info.proceduralMotion=character.model?.autoMotion!==false&&Boolean(map.hips&&map.chest&&map.leftUpperArm&&map.rightUpperArm&&map.leftUpperLeg&&map.rightUpperLeg);
  if(character.model?.autoMotion!==false&&bones.length&&!info.proceduralMotion)info.warning='要調整：骨の名前から体の部位を十分に特定できません。既存クリップを動作に割り当ててください。';
  return info;
}
function prepareInstanceRig(object) {
  const map=rigMap(object),rest=new Map(),armAngles={};
  object.updateMatrixWorld(true);
  const inverse=new THREE.Matrix4().copy(object.matrixWorld).invert();
  for(const bone of Object.values(map))rest.set(bone,{q:bone.quaternion.clone(),p:bone.position.clone()});
  for(const side of ['left','right']) {
    const a=map[side+'UpperArm'],b=map[side+'LowerArm'];
    if(a&&b){const p=a.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse),q=b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);q.sub(p);armAngles[side]=Math.atan2(q.y,Math.abs(q.x));}
  }
  return {map,rest,armAngles};
}
function proceduralPose(instance,fighter,time) {
  const rig=instance.rig,map=rig.map;
  for(const [bone,rest]of rig.rest){bone.quaternion.copy(rest.q);bone.position.copy(rest.p);}
  instance.object.updateMatrixWorld(true);
  const rootQ=instance.object.getWorldQuaternion(new THREE.Quaternion());
  const rotate=(name,axis,angle)=>{
    const bone=map[name];if(!bone||Math.abs(angle)<.00001)return;
    bone.parent.updateWorldMatrix(true,false);
    const parentQ=bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const vector=new THREE.Vector3(axis==='x'?1:0,axis==='y'?1:0,axis==='z'?1:0).applyQuaternion(rootQ);
    const delta=new THREE.Quaternion().setFromAxisAngle(vector,angle);
    const local=parentQ.clone().invert().multiply(delta).multiply(parentQ);
    bone.quaternion.premultiply(local);bone.updateWorldMatrix(false,true);
  };
  const state=fighter.state||'idle',t=Math.max(0,finite(fighter.stateTime,0));
  const swing=Math.sin(time*9),attack=fighter.attack;
  const progress=attack?clamp(attack.elapsed/Math.max(.01,attack.total),0,1):clamp(t/.55,0,1);
  const strike=Math.sin(progress*Math.PI);
  for(const side of ['left','right']) {
    const sign=side==='left'?-1:1;
    const restAngle=rig.armAngles[side]??-.3;
    rotate(side+'UpperArm','z',(-1.10-restAngle)*sign);
    rotate(side+'LowerArm','x',-.16);
  }
  if(state==='walk') {
    rotate('leftUpperLeg','x',swing*.42);rotate('rightUpperLeg','x',-swing*.42);
    rotate('leftLowerLeg','x',Math.max(0,-swing)*.56);rotate('rightLowerLeg','x',Math.max(0,swing)*.56);
    rotate('leftUpperArm','x',-swing*.36);rotate('rightUpperArm','x',swing*.36);
    rotate('chest','y',swing*.045);
  } else if(state==='jump') {
    for(const side of ['left','right']){rotate(side+'UpperLeg','x',-.42);rotate(side+'LowerLeg','x',.78);rotate(side+'UpperArm','x',-.5);}
  } else if(state==='crouch') {
    for(const side of ['left','right']){rotate(side+'UpperLeg','x',-.85);rotate(side+'LowerLeg','x',1.38);rotate(side+'Foot','x',-.42);}
    rotate('chest','x',.18);instance.container.position.y=-.22;
  } else if(state==='guard') {
    for(const side of ['left','right']){rotate(side+'UpperArm','x',-.90);rotate(side+'LowerArm','x',-1.02);}
    rotate('chest','x',.10);
  } else if(state==='light') {
    rotate('rightUpperArm','x',-1.35*strike);rotate('rightLowerArm','x',-.12*strike);rotate('chest','y',-.13*strike);
    rotate('leftUpperArm','x',-.55);rotate('leftLowerArm','x',-.75);
  } else if(state==='heavy') {
    rotate('rightUpperLeg','x',-1.35*strike);rotate('rightLowerLeg','x',.20*strike);rotate('chest','x',.13*strike);
    rotate('leftUpperArm','x',-.5);rotate('rightUpperArm','x',-.4);
  } else if(state==='special'||state==='super') {
    for(const side of ['left','right']){rotate(side+'UpperArm','x',-(state==='super'?1.65:1.25)*strike);rotate(side+'LowerArm','x',-.25*strike);}
    rotate('chest','x',-.06*strike);
  } else if(state==='hurt') {
    rotate('chest','x',-.25*Math.max(.2,1-t*2));rotate('head','x',-.15);
    rotate('leftUpperArm','x',-.3);rotate('rightUpperArm','x',-.3);
  } else if(state==='ko') {
    rotate('leftLowerLeg','x',.6);rotate('rightLowerLeg','x',.4);
    instance.container.rotation.z=(fighter.direction===-1?-1:1)*Math.min(1.4,t*2.2);
  } else {
    rotate('chest','x',Math.sin(time*2.2)*.012);
  }
  instance.object.updateMatrixWorld(true);
}

async function loadCharacter(character) {
  if (!character?.id || !character.model?.data) throw new Error('GLBモデルが設定されていません。');
  const id = String(character.id), data = character.model.data;
  const rigSettings = (character.model.autoRig !== false) + '/' + (character.model.autoMotion !== false);
  const mappingKey = JSON.stringify(character.model.motions || {});
  const previous = records.get(id);
  if (previous && previous.data === data && previous.rigSettings === rigSettings) {
    previous.character = character;
    if (previous.mappingKey !== mappingKey) { previous.mappingKey = mappingKey; previous.portrait = null; fighterInstances = new WeakMap(); }
    if (previous.status === 'ready') return true;
    if (previous.status === 'loading') return previous.promise;
    if (previous.status === 'error') throw new Error(previous.error);
  }
  if (previous) { disposeRecord(previous); fighterInstances = new WeakMap(); }
  const record = { id, data, character, rigSettings, mappingKey, status: 'loading', error: null, source: null, clips: [], portrait: null, promise: null };
  records.set(id, record);
  record.promise = (async () => {
    try {
      const buffer = decodeGLB(data);
      if (!init()) throw new Error(initializationError);
      const manager = new THREE.LoadingManager();
      manager.setURLModifier(url => {
        if (/^(?:blob:|data:)/i.test(url)) return url;
        throw new Error('モデル内の外部ファイルは読み込めません。画像をGLB内に埋め込んでください。');
      });
      const loader = new GLTFLoader(manager);
      const gltf = await new Promise((resolve, reject) => loader.parse(buffer, '', resolve, reject));
      if (!gltf.scene) throw new Error('GLBに表示できるシーンがありません。');
      gltf.scene.updateMatrixWorld(true);
      let meshCount = 0;
      gltf.scene.traverse(object => {
        if (object.isMesh) {
          meshCount++;
          object.frustumCulled = false;
          if (object.geometry && !object.geometry.attributes.normal) object.geometry.computeVertexNormals();
        }
      });
      if (!meshCount) throw new Error('GLBに表示できるメッシュがありません。');
      record.info = prepareRig(gltf.scene, character);
      const bounds = new THREE.Box3().setFromObject(gltf.scene);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      if (!Number.isFinite(size.y) || size.y <= .000001 || !Number.isFinite(size.x) || !Number.isFinite(size.z)) {
        throw new Error('GLBモデルの大きさを取得できません。');
      }
      record.source = gltf.scene;
      record.clips = gltf.animations || [];
      record.factor = 2.2 / size.y;
      record.center = center;
      record.floor = bounds.min.y;
      if (records.get(id) !== record) { disposeRecord(record); return false; }
      record.status = 'ready';
      return true;
    } catch (error) {
      record.status = 'error'; record.error = publicError(error);
      throw new Error(record.error);
    }
  })();
  return record.promise;
}

function instanceFor(record) {
  const object = cloneSkeleton(record.source);
  const normalize = new THREE.Group();
  normalize.scale.setScalar(record.factor);
  normalize.position.set(-record.center.x * record.factor, -record.floor * record.factor, -record.center.z * record.factor);
  normalize.add(object);
  const facing = new THREE.Group(); facing.add(normalize);
  const container = new THREE.Group(); container.add(facing);
  return { record, object, facing, container, mixer: new THREE.AnimationMixer(object), action: null,
    state: '', stateTime: 0, clip: null, hasStateClip: false, lastTime: null, lastAttack: null, rig: prepareInstanceRig(object) };
}

function chooseClip(instance, state) {
  const model = instance.record.character.model || {};
  const clips = instance.record.clips;
  const requested = model.motions && model.motions[state];
  let clip = requested ? clips.find(c => c.name === requested) : null;
  if (!clip && patterns[state]) clip = clips.find(c => patterns[state].test(c.name));
  const specific = Boolean(clip);
  if (!clip) {
    const idleName = model.motions && model.motions.idle;
    clip = clips.find(c => c.name === idleName) || clips.find(c => patterns.idle.test(c.name));
  }
  return { clip, specific };
}

function updateInstance(instance, fighter, time, portrait = false) {
  const state = portrait ? 'idle' : fighter.state || 'idle';
  const stateTime = Math.max(0, finite(fighter.stateTime, 0));
  const needsRestart = fighter.attack && fighter.attack !== instance.lastAttack || state === instance.state && stateTime + .03 < instance.stateTime;
  if (state !== instance.state || needsRestart) {
    const chosen = chooseClip(instance, state);
    instance.hasStateClip = chosen.specific;
    if (chosen.clip) {
      const next = instance.mixer.clipAction(chosen.clip);
      if (next !== instance.action || needsRestart) {
        if (instance.action && next !== instance.action) instance.action.fadeOut(.10);
        next.reset(); next.enabled = true; next.setEffectiveWeight(1);
        const playOnce = chosen.specific && onceStates.has(state);
        next.setLoop(playOnce ? THREE.LoopOnce : THREE.LoopRepeat, playOnce ? 1 : Infinity);
        next.clampWhenFinished = playOnce;
        const targetDuration = fighter.attack?.total;
        next.setEffectiveTimeScale(chosen.specific && targetDuration > 0 ? Math.max(.1, chosen.clip.duration / targetDuration) : 1);
        next.fadeIn(.10); next.play(); instance.action = next;
      }
    } else if (instance.action) {
      instance.action.fadeOut(.10); instance.action = null;
    }
    instance.state = state; instance.clip = chosen.clip;
  }
  const dt = instance.lastTime === null ? 0 : clamp(time - instance.lastTime, 0, .06);
  instance.lastTime = time; instance.lastAttack = fighter.attack; instance.stateTime = stateTime;
  instance.mixer.update(dt);
  const config = instance.record.character.model || {};
  const scale = clamp(finite(config.scale, 1), .4, 2) * clamp(finite(config.height, 220),120,360) / 220;
  const direction = fighter.direction === -1 ? -1 : 1;
  instance.container.scale.setScalar(scale);
  instance.container.position.set(0, 0, 0);
  instance.container.rotation.set(0, 0, 0);
  instance.facing.rotation.y = (portrait ? .20 : direction * Math.PI / 2) + THREE.MathUtils.degToRad(clamp(finite(config.rotation, 0), -180, 180));
  instance.container.updateMatrixWorld(true);
  // Models without a matching animation use the original mesh with procedural bones when available;
  // otherwise they get only
  // visible whole-model movement. No synthetic bones or mesh replacement.
  if (!instance.hasStateClip && config.autoMotion !== false && instance.record.info?.proceduralMotion) {
    proceduralPose(instance, fighter, time);
  } else if (!instance.hasStateClip && config.autoMotion !== false) {
    const attackProgress = fighter.attack ? clamp(fighter.attack.elapsed / Math.max(.01, fighter.attack.total), 0, 1) : 0;
    const strike = Math.sin(attackProgress * Math.PI);
    if (state === 'walk') {
      instance.container.position.y = Math.abs(Math.sin(time * 11)) * .045;
      instance.container.rotation.z = Math.sin(time * 11) * .025;
    } else if (['light', 'heavy', 'special', 'super'].includes(state)) {
      instance.container.rotation.z = -direction * strike * (state === 'heavy' ? .17 : .10);
      instance.container.position.x = direction * strike * (state === 'heavy' ? .18 : .09);
    } else if (state === 'hurt') {
      instance.container.rotation.z = direction * .12 * Math.max(.1, 1 - stateTime * 2);
    } else if (state === 'guard' || state === 'crouch') {
      instance.container.rotation.z = direction * .08;
      instance.container.position.y = state === 'crouch' ? -.18 : -.035;
    } else if (state === 'ko') {
      instance.container.rotation.z = direction * Math.min(1.35, stateTime * 2.2);
      instance.container.position.y = -.04;
    } else if (state === 'idle') {
      instance.container.position.y = Math.sin(time * 2.4) * .014;
    }
  }
  instance.container.updateMatrixWorld(true);
}

function renderInstance(instance, height = 220) {
  if (!renderer || initializationError) return null;
  const span = Math.max(LOGICAL, Math.ceil(height / .70));
  const baseline = span * BASELINE / LOGICAL;
  const half = span / 200;
  camera.left = -half; camera.right = half; camera.top = half; camera.bottom = -half;
  camera.position.set(0, baseline / 100 - half, 10); camera.lookAt(0, baseline / 100 - half, 0); camera.updateProjectionMatrix();
  scene.add(instance.container);
  try { renderer.render(scene, camera); }
  finally { scene.remove(instance.container); }
  return { span, baseline };
}

function draw(ctx, fighter, engineTime = 0) {
  const record = records.get(String(fighter?.data?.id));
  if (!record || record.status !== 'ready' || initializationError) return false;
  try {
    let instance = fighterInstances.get(fighter);
    if (!instance || instance.record !== record) { instance = instanceFor(record); fighterInstances.set(fighter, instance); }
    updateInstance(instance, fighter, finite(engineTime, 0));
    const dimensions = renderInstance(instance, clamp(finite(record.character.model.height,220),120,360) * clamp(finite(record.character.model.scale,1),.4,2));
    if (!dimensions) return false;
    ctx.save();
    ctx.drawImage(renderer.domElement, fighter.x - dimensions.span / 2, fighter.y - dimensions.baseline, dimensions.span, dimensions.span);
    ctx.restore();
    return true;
  } catch (error) {
    record.error = publicError(error); record.status = 'error';
    return false;
  }
}

function drawPortrait(ctx, character, width, height) {
  const record = records.get(String(character?.id));
  if (!record || record.status !== 'ready' || initializationError) return false;
  try {
    if (!record.portrait) record.portrait = instanceFor(record);
    const time = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
    updateInstance(record.portrait, { state: 'idle', stateTime: 0, direction: 1 }, time, true);
    // Portraits auto-fit regardless of battle scale, so tall variants stay visible.
    record.portrait.container.scale.setScalar(1);
    if (!renderInstance(record.portrait)) return false;
    const fit = Math.min(width / 245, height / 245);
    const size = LOGICAL * fit;
    ctx.save();
    ctx.drawImage(renderer.domElement, width / 2 - size / 2, height - 10 - BASELINE * fit, size, size);
    ctx.restore();
    return true;
  } catch (error) {
    record.error = publicError(error); record.status = 'error'; return false;
  }
}

function status(id) { return initializationError ? 'error' : records.get(String(id))?.status || 'unloaded'; }
function getInfo(id) { return records.get(String(id))?.info || null; }
function isReady(id) { return !initializationError && status(id) === 'ready'; }
function getError(id) { return initializationError || records.get(String(id))?.error || null; }
function unload(id) {
  const record = records.get(String(id));
  if (record) disposeRecord(record);
  records.delete(String(id)); fighterInstances = new WeakMap();
}
K.Models = { init, loadCharacter, isReady, draw, drawPortrait, status, getStatus: status, getError, getInfo, unload,
  version: '1.0.0', threeRevision: THREE.REVISION };
