(function (root) {
  'use strict';
  const Kagen = root.Kagen = root.Kagen || {};
  const MAX_FILE = 40 * 1024 * 1024;
  const MAX_BACKUP = 100 * 1024 * 1024;
  const MAX_MODEL = 25 * 1024 * 1024;
  const MAX_IMAGE = 8 * 1024 * 1024;
  const MAX_ITEMS = 100;
  const STORE_KEY = 'kagen:content:v1';
  const DB_NAME = 'kagen-content-v1';
  const MOVE_KEYS = ['light', 'heavy', 'special', 'super'];
  const STATES = ['idle', 'walk', 'jump', 'crouch', 'light', 'heavy', 'special', 'super', 'hurt', 'guard', 'ko'];
  const copy = value => JSON.parse(JSON.stringify(value));
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  function object(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + 'はオブジェクトで指定してください。');
    return value;
  }
  function text(value, fallback, max, label) {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'string') throw new Error(label + 'は文字列で指定してください。');
    const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!cleaned || cleaned.length > max) throw new Error(label + 'は1〜' + max + '文字で指定してください。');
    return cleaned;
  }
  function number(value, fallback, min, max, label, integer) {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      throw new Error(label + 'は' + min + '〜' + max + (integer ? 'の整数' : 'の数値') + 'で指定してください。');
    }
    return value;
  }
  function id(value) {
    if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(value)) {
      throw new Error('idは英小文字で始まる1〜64文字の英小文字・数字・ハイフンにしてください。');
    }
    return value;
  }
  function color(value, fallback, label) {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(label + 'は#112233形式の6桁の色で指定してください。');
    return value.toLowerCase();
  }
  function u32(bytes, offset) { return ((bytes[offset] * 16777216) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3]) >>> 0; }
  function imageData(value, label) {
    if (typeof value !== 'string' || value.length > Math.ceil(MAX_IMAGE / 3) * 4 + 100) throw new Error(label + 'は8MB以下のPNG・JPEG・WebP画像にしてください。');
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match || match[2].length % 4 !== 0) throw new Error(label + 'にはPNG・JPEG・WebPのbase64 data URLを指定してください。外部URLとSVGは使用できません。');
    let raw;
    try { raw = root.atob(match[2]); } catch (_) { throw new Error(label + 'のbase64データが壊れています。'); }
    if (raw.length > MAX_IMAGE || raw.length < 12) throw new Error(label + 'のデータサイズが不正です。画像は8MB以下にしてください。');
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    let width = 0, height = 0;
    if (match[1] === 'png') {
      if (bytes.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) || raw.slice(12, 16) !== 'IHDR') throw new Error(label + 'は有効なPNGではありません。');
      width = u32(bytes, 16); height = u32(bytes, 20);
    } else if (match[1] === 'jpeg') {
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw new Error(label + 'は有効なJPEGではありません。');
      let p = 2;
      while (p + 8 < bytes.length) {
        if (bytes[p] !== 255) break;
        while (bytes[p] === 255) p++;
        const marker = bytes[p++];
        if (marker === 217 || marker === 218) break;
        if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
        const length = (bytes[p] << 8) | bytes[p + 1];
        if (length < 2 || p + length > bytes.length) break;
        if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
          height = (bytes[p + 3] << 8) | bytes[p + 4]; width = (bytes[p + 5] << 8) | bytes[p + 6]; break;
        }
        p += length;
      }
    } else {
      if (raw.slice(0, 4) !== 'RIFF' || raw.slice(8, 12) !== 'WEBP') throw new Error(label + 'は有効なWebPではありません。');
      const type = raw.slice(12, 16);
      if (type === 'VP8X' && bytes.length >= 30) {
        width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
        height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
      } else if (type === 'VP8L' && bytes.length >= 25 && bytes[20] === 47) {
        width = 1 + bytes[21] + ((bytes[22] & 63) << 8);
        height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 15) << 10);
      } else if (type === 'VP8 ' && bytes.length >= 30 && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
        width = ((bytes[27] << 8) | bytes[26]) & 16383;
        height = ((bytes[29] << 8) | bytes[28]) & 16383;
      }
    }
    if (!width || !height || width > 8192 || height > 8192 || width * height > 33554432) throw new Error(label + 'の解像度を読み取れないか、上限（各辺8192px・合計3355万画素）を超えています。');
    return { image: value, width, height };
  }
  function binaryData(base64, label) {
    if (!base64 || base64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error(label + 'のbase64データが不正です。');
    let raw;
    try { raw = root.atob(base64); } catch (_) { throw new Error(label + 'のbase64データが壊れています。'); }
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }
  function validateModel(input) {
    const src = object(input, 'model');
    if (typeof src.data !== 'string' || src.data.length > Math.ceil(MAX_MODEL / 3) * 4 + 100) throw new Error('GLBモデルは25MB以下にしてください。');
    const match = /^data:(?:model\/gltf-binary|application\/octet-stream);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src.data);
    if (!match) throw new Error('モデルは埋め込みGLBのdata URLで指定してください。外部URLと.gltfには対応していません。');
    const bytes = binaryData(match[1], 'GLB');
    if (bytes.length < 20 || bytes.length > MAX_MODEL) throw new Error('GLBモデルは25MB以下の有効なファイルにしてください。');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.length) throw new Error('GLB v2のヘッダー、バージョン、またはファイル長が不正です。');
    let offset = 12, jsonBytes = null, binBytes = null, chunkIndex = 0;
    while (offset < bytes.length) {
      if (offset + 8 > bytes.length) throw new Error('GLBのチャンクが途中で切れています。');
      const length = view.getUint32(offset, true), type = view.getUint32(offset + 4, true);
      offset += 8;
      if (length % 4 || offset + length > bytes.length) throw new Error('GLBのチャンク長が不正です。');
      if (type === 0x4e4f534a) {
        if (chunkIndex !== 0 || jsonBytes) throw new Error('GLBには先頭に1つのJSONチャンクが必要です。');
        jsonBytes = bytes.subarray(offset, offset + length);
      } else if (type === 0x004e4942) {
        if (!jsonBytes || binBytes) throw new Error('GLBのバイナリチャンク構成が不正です。');
        binBytes = bytes.subarray(offset, offset + length);
      } else throw new Error('このGLBには未対応のチャンクが含まれます。標準GLB v2で書き出してください。');
      offset += length; chunkIndex++;
    }
    if (!jsonBytes) throw new Error('GLBのJSONデータがありません。');
    let document;
    try { document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes).replace(/\u0000+$/, '').trim()); } catch (_) { throw new Error('GLB内部のJSONを読み取れません。'); }
    object(document, 'GLB');
    if (!document.asset || document.asset.version !== '2.0') throw new Error('glTF 2.0のGLBモデルに対応しています。');
    const stack = [document];
    const unsupported = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];
    let visited = 0;
    while (stack.length) {
      const value = stack.pop();
      if (!value || typeof value !== 'object') continue;
      if (++visited > 300000) throw new Error('GLBの構造が複雑すぎます。モデルを簡略化して書き出してください。');
      for (const [key, child] of Object.entries(value)) {
        if (unsupported.includes(key) || ((key === 'extensionsUsed' || key === 'extensionsRequired') && Array.isArray(child) && child.some(x => unsupported.includes(x)))) throw new Error('Draco・Meshopt・KTX2圧縮は未対応です。圧縮なしのGLBとして書き出してください。');
        if (key === 'uri' && (typeof child !== 'string' || !/^data:(?:image\/(?:png|jpeg|webp)|application\/(?:octet-stream|gltf-buffer));base64,[A-Za-z0-9+/]+={0,2}$/.test(child))) throw new Error('GLBが外部ファイルを参照しています。画像・バッファをすべてGLB内に埋め込んでください。');
        if (child && typeof child === 'object') stack.push(child);
      }
    }
    const buffers = document.buffers || [];
    if (!Array.isArray(buffers) || buffers.length > 256) throw new Error('GLBのバッファ構成が不正です。');
    const decodedBuffers = buffers.map((buffer, index) => {
      object(buffer, 'GLB buffer');
      const length = number(buffer.byteLength, undefined, 1, MAX_MODEL, 'GLB buffer.byteLength', true);
      if (length === undefined) throw new Error('GLBバッファにbyteLengthが必要です。');
      if (buffer.uri === undefined) {
        if (index !== 0 || !binBytes || binBytes.length < length || binBytes.length > length + 3) throw new Error('GLB内部バッファの長さが一致しません。');
        return binBytes.subarray(0, length);
      }
      if (!/^data:application\/(?:octet-stream|gltf-buffer);base64,/.test(buffer.uri)) throw new Error('GLBのバッファ形式が不正です。');
      const decoded = binaryData(buffer.uri.slice(buffer.uri.indexOf(',') + 1), 'GLB buffer');
      if (decoded.length !== length) throw new Error('GLB埋め込みバッファの長さが一致しません。');
      return decoded;
    });
    const views = document.bufferViews || [];
    if (!Array.isArray(views)) throw new Error('GLBのbufferViewsが不正です。');
    views.forEach(bufferView => {
      object(bufferView, 'GLB bufferView');
      const target = decodedBuffers[bufferView.buffer];
      if (!Number.isInteger(bufferView.buffer) || !target) throw new Error('GLBのバッファ参照が不正です。');
      const start = number(bufferView.byteOffset, 0, 0, target.length, 'GLB bufferView.byteOffset', true);
      const length = number(bufferView.byteLength, undefined, 1, target.length, 'GLB bufferView.byteLength', true);
      if (length === undefined || start + length > target.length) throw new Error('GLBのバッファ範囲が不正です。');
    });
    const accessors = document.accessors || [];
    if (!Array.isArray(accessors)) throw new Error('GLBのaccessorsが不正です。');
    const componentBytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
    let expandedBytes = 0;
    accessors.forEach(accessor => {
      object(accessor, 'GLB accessor');
      const elementBytes = componentBytes[accessor.componentType] * components[accessor.type];
      if (!elementBytes || !Number.isInteger(accessor.count) || accessor.count < 1 || accessor.count * elementBytes > MAX_MODEL) throw new Error('GLBの頂点・アニメーションデータ量が不正です。');
      expandedBytes += accessor.count * elementBytes;
      if (expandedBytes > MAX_BACKUP) throw new Error('GLBの展開後データが大きすぎます。モデルを軽量化してください。');
      if (accessor.bufferView !== undefined && (!Number.isInteger(accessor.bufferView) || !views[accessor.bufferView])) throw new Error('GLBのaccessorバッファ参照が不正です。');
      if (accessor.sparse !== undefined) {
        const sparse = object(accessor.sparse, 'GLB accessor.sparse');
        if (!Number.isInteger(sparse.count) || sparse.count < 1 || sparse.count > accessor.count) throw new Error('GLBのsparseデータ数が不正です。');
        for (const type of ['indices', 'values']) {
          const entry = object(sparse[type], 'GLB sparse.' + type);
          if (!Number.isInteger(entry.bufferView) || !views[entry.bufferView]) throw new Error('GLBのsparseバッファ参照が不正です。');
        }
      }
    });
    const images = document.images || [];
    if (!Array.isArray(images)) throw new Error('GLBのimagesが不正です。');
    images.forEach(image => {
      object(image, 'GLB image');
      if (image.uri !== undefined) { imageData(image.uri, 'GLB内の画像'); return; }
      if (!Number.isInteger(image.bufferView) || !views[image.bufferView] || !['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType)) throw new Error('GLBの埋め込み画像はPNG・JPEG・WebPの有効なバッファ参照が必要です。');
    });
    const nodes = document.nodes || [];
    if (!Array.isArray(nodes) || nodes.length > 20000) throw new Error('GLBのノード数が不正です。');
    const marks = new Uint8Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      if (marks[i]) continue;
      const pending = [[i, false]];
      while (pending.length) {
        const [index, finished] = pending.pop();
        if (finished) { marks[index] = 2; continue; }
        if (marks[index] === 1) throw new Error('GLBの親子ノードが循環しています。');
        if (marks[index] === 2) continue;
        marks[index] = 1; pending.push([index, true]);
        const node = object(nodes[index], 'GLB node');
        if (node.children !== undefined) {
          if (!Array.isArray(node.children)) throw new Error('GLBのノードchildrenが不正です。');
          for (const child of node.children) {
            if (!Number.isInteger(child) || child < 0 || child >= nodes.length) throw new Error('GLBの子ノード参照が不正です。');
            pending.push([child, false]);
          }
        }
      }
    }
    const animations = document.animations || [];
    if (!Array.isArray(animations) || animations.length > 256) throw new Error('GLBのアニメーション数が不正です。');
    const clips = animations.map((animation, index) => {
      object(animation, 'GLB animation');
      if (animation.name === undefined || animation.name === '') return 'animation_' + index;
      if (typeof animation.name !== 'string' || animation.name.length > 200 || /[\u0000-\u001f\u007f]/.test(animation.name)) throw new Error('GLBのモーション名は制御文字を含まない200文字以内の文字列にしてください。');
      return animation.name;
    });
    const motions = {};
    if (src.motions !== undefined) {
      object(src.motions, 'model.motions');
      STATES.forEach(state => {
        if (src.motions[state] === undefined || src.motions[state] === '') return;
        const name = src.motions[state];
        if (typeof name !== 'string' || !name.length || name.length > 200 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error(state + 'のモーション名が不正です。');
        if (!clips.includes(name)) throw new Error('モーション「' + name + '」がGLBにありません。埋め込み済みのクリップ名を指定してください。');
        motions[state] = name;
      });
    }
    for (const option of ['autoRig', 'autoMotion']) {
      if (src[option] !== undefined && typeof src[option] !== 'boolean') throw new Error('model.' + option + 'はtrueまたはfalseを指定してください。');
    }
    return {
      data: 'data:model/gltf-binary;base64,' + match[1],
      scale: number(src.scale, 1, 0.4, 2, 'model.scale'), height: number(src.height, 220, 120, 360, 'model.height'),
      rotation: number(src.rotation, 0, -180, 180, 'model.rotation'),
      autoRig: src.autoRig === undefined ? true : src.autoRig, autoMotion: src.autoMotion === undefined ? true : src.autoMotion,
      motions, clips
    };
  }
  function validateEffects(input, accent) {
    object(input, 'effects');
    const result = {};
    for (const kind of ['special', 'super', 'hit']) {
      if (input[kind] === undefined) continue;
      const src = object(input[kind], 'effects.' + kind);
      if (src.preset !== undefined && !['energy', 'flame', 'electric', 'slash'].includes(src.preset)) throw new Error('エフェクトはenergy・flame・electric・slashから選択してください。');
      const effect = {
        preset: src.preset || 'energy', color: color(src.color, accent, 'effect.color'),
        columns: number(src.columns, 1, 1, 16, 'effect.columns', true), rows: number(src.rows, 1, 1, 16, 'effect.rows', true),
        fps: number(src.fps, 24, 1, 60, 'effect.fps'), scale: number(src.scale, 1, 0.25, 3, 'effect.scale')
      };
      if (src.image !== undefined) {
        if (typeof src.image !== 'string' || !/^data:image\/(?:png|webp);base64,/.test(src.image)) throw new Error('エフェクト画像はPNGまたはWebPで指定してください。');
        const image = imageData(src.image, 'エフェクト画像');
        if (image.width % effect.columns || image.height % effect.rows) throw new Error('エフェクト画像の幅・高さは列数・行数で割り切れる必要があります。');
        effect.image = image.image;
      }
      result[kind] = effect;
    }
    return result;
  }
  const DEFAULT_MOVES = freeze({
    light: { name: '閃打', damage: 46, startup: 0.07, active: 0.1, recovery: 0.18, reach: 100, knockback: 120 },
    heavy: { name: '崩撃', damage: 94, startup: 0.18, active: 0.13, recovery: 0.33, reach: 145, knockback: 240 },
    special: { name: '気弾', damage: 86, startup: 0.22, active: 0.08, recovery: 0.4, reach: 1000, knockback: 220 },
    super: { name: '極・気弾', damage: 230, startup: 0.3, active: 0.22, recovery: 0.65, reach: 1280, knockback: 470 }
  });
  function moves(value) {
    if (value === undefined) return copy(DEFAULT_MOVES);
    object(value, 'moves');
    const result = {};
    MOVE_KEYS.forEach(key => {
      const src = value[key] === undefined ? {} : object(value[key], key);
      const defaults = DEFAULT_MOVES[key];
      result[key] = {
        name: text(src.name, defaults.name, 32, key + 'の技名'),
        damage: number(src.damage, defaults.damage, 1, 400, key + '.damage'),
        startup: number(src.startup, defaults.startup, 0.035, 1.5, key + '.startup'),
        active: number(src.active, defaults.active, 0.035, 1, key + '.active'),
        recovery: number(src.recovery, defaults.recovery, 0.07, 1.5, key + '.recovery'),
        reach: number(src.reach, defaults.reach, 40, ['special', 'super'].includes(key) ? 1400 : 320, key + '.reach'),
        knockback: number(src.knockback, defaults.knockback, 0, 900, key + '.knockback')
      };
    });
    return result;
  }
  function validateCharacter(input) {
    const src = object(input, 'character');
    const cs = src.colors === undefined ? {} : object(src.colors, 'colors');
    const ss = src.stats === undefined ? {} : object(src.stats, 'stats');
    if (src.style !== undefined && !['striker', 'boxer'].includes(src.style)) throw new Error('styleはstrikerまたはboxerを指定してください。');
    const out = {
      id: id(src.id), name: text(src.name, 'CUSTOM', 40, 'name'), label: text(src.label, '追加ファイター', 64, 'label'),
      description: text(src.description, 'あなたのオリジナルファイター。', 300, 'description'), style: src.style || 'striker',
      colors: { primary: color(cs.primary, '#c5f564', 'primary'), secondary: color(cs.secondary, '#e7eddd', 'secondary'), accent: color(cs.accent, '#b6ed49', 'accent'), skin: color(cs.skin, '#cda284', 'skin') },
      stats: { health: number(ss.health, 1000, 300, 5000, 'health'), speed: number(ss.speed, 310, 120, 520, 'speed'), jump: number(ss.jump, 850, 480, 1100, 'jump'), power: number(ss.power, 1, 0.3, 2, 'power'), defense: number(ss.defense, 1, 0.5, 2, 'defense') },
      moves: moves(src.moves)
    };
    if (src.visual !== undefined) {
      const visual = object(src.visual, 'visual');
      out.visual = {
        image: imageData(visual.image, 'キャラクター画像').image,
        width: number(visual.width, 160, 32, 400, 'visual.width'),
        height: number(visual.height, 220, 32, 400, 'visual.height')
      };
    }
    if (src.sprites !== undefined) {
      const s = object(src.sprites, 'sprites');
      const meta = imageData(s.image, 'スプライトシート');
      const frameWidth = number(s.frameWidth, 128, 8, 2048, 'frameWidth', true);
      const frameHeight = number(s.frameHeight, 128, 8, 2048, 'frameHeight', true);
      const frames = Math.floor(meta.width / frameWidth) * Math.floor(meta.height / frameHeight);
      if (!frames || meta.width % frameWidth || meta.height % frameHeight) throw new Error('スプライトシートの幅・高さは、コマの幅・高さで割り切れる必要があります。');
      const animations = object(s.animations, 'sprites.animations');
      const cleanAnimations = {};
      STATES.forEach(state => {
        if (animations[state] === undefined) return;
        const a = object(animations[state], 'animation.' + state);
        if (!Array.isArray(a.frames) || !a.frames.length || a.frames.length > 120) throw new Error(state + 'のframesは1〜120個のコマ番号を指定してください。');
        cleanAnimations[state] = { frames: a.frames.map(n => {
          if (n === undefined) throw new Error(state + 'のコマ番号に未定義の値は使用できません。');
          return number(n, undefined, 0, frames - 1, state + 'のコマ番号', true);
        }), fps: number(a.fps, 8, 1, 60, state + '.fps'), loop: a.loop === undefined ? !MOVE_KEYS.includes(state) && !['hurt', 'ko'].includes(state) : a.loop };
        if (typeof cleanAnimations[state].loop !== 'boolean') throw new Error(state + '.loopはtrueまたはfalseを指定してください。');
      });
      if (!cleanAnimations.idle) throw new Error('スプライトシートにはidleアニメーションが必要です。');
      out.sprites = { image: meta.image, frameWidth, frameHeight, scale: number(s.scale, 1, 0.1, 4, 'sprites.scale'), animations: cleanAnimations };
    }
    if (src.model !== undefined) out.model = validateModel(src.model);
    if (src.effects !== undefined) out.effects = validateEffects(src.effects, out.colors.accent);
    if (new TextEncoder().encode(JSON.stringify(out, null, 2)).length > MAX_FILE - 1024) throw new Error('キャラクターのデータ全体は40MB以下にしてください。');
    return out;
  }
  function validateStage(input) {
    const src = object(input, 'stage');
    const cs = src.colors === undefined ? {} : object(src.colors, 'colors');
    const out = {
      id: id(src.id), name: text(src.name, 'CUSTOM STAGE', 40, 'name'), label: text(src.label, '追加ステージ', 64, 'label'),
      description: text(src.description, 'オリジナルの対戦ステージ。', 300, 'description'),
      colors: { background: color(cs.background, '#112123', 'background'), grid: color(cs.grid, '#42645f', 'grid'), floor: color(cs.floor, '#172c2d', 'floor'), accent: color(cs.accent, '#c5f564', 'accent') },
      visual: { theme: 'training' }
    };
    if (src.visual !== undefined) {
      const visual = object(src.visual, 'visual');
      if (visual.theme !== undefined && !['training', 'image'].includes(visual.theme)) throw new Error('visual.themeはtrainingまたはimageを指定してください。');
      if (visual.image !== undefined) { out.visual.image = imageData(visual.image, 'ステージ画像').image; out.visual.theme = 'image'; }
      else if (visual.theme === 'image') throw new Error('画像ステージにはvisual.imageが必要です。');
    }
    return out;
  }
  const builtInCharacters = freeze([
    validateCharacter({ id: 'ren', name: 'REN', label: 'レン', description: '機動力と気弾で間合いを支配する、静かなストライカー。', style: 'striker', colors: { primary: '#c5f564', secondary: '#ecebdb', accent: '#c5f564', skin: '#cda284' }, stats: { health: 1000, speed: 310, jump: 850, power: 1, defense: 1 }, moves: { light: { name: '閃打' }, heavy: { name: '裂空脚' }, special: { name: '風牙' }, super: { name: '極・風牙' } }, effects: { special: { preset: 'energy', color: '#c5f564' }, super: { preset: 'energy', color: '#d6ff8b', scale: 1.4 }, hit: { preset: 'slash', color: '#e0ffb2' } } }),
    validateCharacter({ id: 'shion', name: 'SHION', label: 'シオン', description: '重い一撃で流れを変える、攻撃的なインファイター。', style: 'boxer', colors: { primary: '#ff7864', secondary: '#293139', accent: '#ffb194', skin: '#a97258' }, stats: { health: 1100, speed: 280, jump: 800, power: 1.04, defense: 1 }, moves: { light: { name: '紅拳', damage: 49 }, heavy: { name: '破城', damage: 100 }, special: { name: '焔衝', damage: 82 }, super: { name: '赫・焔衝', damage: 235 } }, effects: { special: { preset: 'electric', color: '#ff7864' }, super: { preset: 'electric', color: '#ffc282', scale: 1.5 }, hit: { preset: 'electric', color: '#ffcbb1' } } })
  ]);
  const builtInStages = freeze([validateStage({ id: 'training-grid', name: 'GRID ZERO', label: 'トレーニングステージ', description: '距離を読み、動きを磨く。kagenの基本トレーニングルーム。', colors: { background: '#112123', grid: '#42645f', floor: '#172c2d', accent: '#c5f564' } })]);
  const builtinIds = { character: new Set(builtInCharacters.map(x => x.id)), stage: new Set(builtInStages.map(x => x.id)) };
  let characters = new Map(), stages = new Map(), database = null, initPromise = null;
  const storageStatus = { kind: 'unavailable', persistent: false, error: '', warning: '' };
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      let settled = false;
      const request = root.indexedDB.open(DB_NAME, 1);
      const timeout = root.setTimeout(() => { if (!settled) { settled = true; reject(new Error('Storage timeout')); } }, 4000);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('packages')) request.result.createObjectStore('packages', { keyPath: 'key' }); };
      request.onerror = () => { root.clearTimeout(timeout); if (!settled) { settled = true; reject(request.error); } };
      request.onblocked = () => { root.clearTimeout(timeout); if (!settled) { settled = true; reject(new Error('Storage blocked')); } };
      request.onsuccess = () => {
        root.clearTimeout(timeout);
        if (settled) { request.result.close(); return; }
        settled = true; request.result.onversionchange = () => request.result.close(); resolve(request.result);
      };
    });
  }
  function readDatabase(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('packages', 'readonly');
      const request = tx.objectStore('packages').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error || new Error('Read aborted'));
    });
  }
  function adopt(records) {
    let skipped = 0;
    records.forEach(record => {
      try {
        if (!record || !['character', 'stage'].includes(record.type)) throw new Error('Unknown record');
        const clean = record.type === 'character' ? validateCharacter(record.data) : validateStage(record.data);
        if (builtinIds[record.type].has(clean.id)) throw new Error('Reserved ID');
        const target = record.type === 'character' ? characters : stages;
        if (target.size >= MAX_ITEMS) throw new Error('Too many records');
        target.set(clean.id, freeze(clean));
      } catch (_) { skipped++; }
    });
    storageStatus.warning = skipped ? '読み込めない追加データ' + skipped + '件をスキップしました。' : '';
  }
  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        database = await openDatabase();
        const records = await readDatabase(database);
        adopt(records);
        Object.assign(storageStatus, { kind: 'indexeddb', persistent: true, error: '' });
      } catch (_) {
        if (database) { database.close(); database = null; }
        try {
          const raw = root.localStorage.getItem(STORE_KEY);
          const parsed = raw ? JSON.parse(raw) : { characters: [], stages: [] };
          if (!parsed || !Array.isArray(parsed.characters) || !Array.isArray(parsed.stages)) throw new Error('Invalid storage');
          const probe = STORE_KEY + ':probe'; root.localStorage.setItem(probe, '1'); root.localStorage.removeItem(probe);
          adopt(parsed.characters.map(data => ({ type: 'character', data })).concat(parsed.stages.map(data => ({ type: 'stage', data }))));
          Object.assign(storageStatus, { kind: 'localstorage', persistent: true, error: '' });
        } catch (_) {
          Object.assign(storageStatus, { kind: 'unavailable', persistent: false, error: '追加データを保存できません。ブラウザのサイトデータ保存を許可して、ページを開き直してください。' });
        }
      }
      return storageStatus;
    })();
    return initPromise;
  }
  function ensureNotBuiltin(type, identifier) {
    if (builtinIds[type].has(identifier)) throw new Error('初期データ「' + identifier + '」は上書き・削除できません。別のidを指定してください。');
  }
  async function commit(nextCharacters, nextStages) {
    await init();
    if (!storageStatus.persistent) throw new Error(storageStatus.error);
    if (nextCharacters.size > MAX_ITEMS || nextStages.size > MAX_ITEMS) throw new Error('追加データはキャラクター・ステージそれぞれ100件までです。');
    const snapshot = { format: 'kagen', version: 1, type: 'bundle', exportedAt: new Date().toISOString(), characters: [...nextCharacters.values()], stages: [...nextStages.values()] };
    if (new TextEncoder().encode(JSON.stringify(snapshot, null, 2)).length > MAX_BACKUP - 1024) throw new Error('追加データの合計は100MBまでです。バックアップを保存してから、不要な追加データを削除してください。');
    try {
      if (database) {
        await new Promise((resolve, reject) => {
          const tx = database.transaction('packages', 'readwrite');
          const store = tx.objectStore('packages');
          store.clear();
          nextCharacters.forEach(data => store.put({ key: 'character:' + data.id, type: 'character', data }));
          nextStages.forEach(data => store.put({ key: 'stage:' + data.id, type: 'stage', data }));
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error || new Error('Write failed'));
          tx.onabort = () => reject(tx.error || new Error('Write aborted'));
        });
      } else {
        root.localStorage.setItem(STORE_KEY, JSON.stringify({ characters: [...nextCharacters.values()], stages: [...nextStages.values()] }));
      }
    } catch (_) {
      storageStatus.error = '追加データを保存できませんでした。保存容量やブラウザの設定を確認してください。現在のデータは変更していません。';
      throw new Error(storageStatus.error);
    }
    characters = nextCharacters; stages = nextStages; storageStatus.error = '';
  }
  // Serialize writes so two simultaneous imports cannot overwrite each other.
  let writeQueue = Promise.resolve();
  function enqueue(operation) {
    const job = writeQueue.then(operation);
    writeQueue = job.catch(() => {});
    return job;
  }
  function saveCharacter(input) {
    return enqueue(async () => {
      await init(); const clean = freeze(validateCharacter(input)); ensureNotBuiltin('character', clean.id);
      const next = new Map(characters); next.set(clean.id, clean); await commit(next, new Map(stages)); return clean;
    });
  }
  function saveStage(input) {
    return enqueue(async () => {
      await init(); const clean = freeze(validateStage(input)); ensureNotBuiltin('stage', clean.id);
      const next = new Map(stages); next.set(clean.id, clean); await commit(new Map(characters), next); return clean;
    });
  }
  function remove(type, identifier) {
    return enqueue(async () => {
      await init();
      if (!['character', 'stage'].includes(type)) throw new Error('削除するデータの種類が不正です。');
      ensureNotBuiltin(type, identifier);
      const nextCharacters = new Map(characters), nextStages = new Map(stages);
      const deleted = (type === 'character' ? nextCharacters : nextStages).delete(identifier);
      if (deleted) await commit(nextCharacters, nextStages);
      return deleted;
    });
  }
  async function parseFile(file) {
    if (!file || typeof file.text !== 'function') throw new Error('読み込む.kagen.jsonファイルを選択してください。');
    if (file.size > MAX_BACKUP) throw new Error('バックアップは100MB以下、通常のパッケージは40MB以下にしてください。');
    let raw;
    try { raw = await file.text(); } catch (_) { throw new Error('ファイルを読み込めませんでした。'); }
    if (typeof raw !== 'string' || raw.length > MAX_BACKUP) throw new Error('バックアップは100MB以下にしてください。');
    const fileBytes = new TextEncoder().encode(raw).length;
    if (fileBytes > MAX_BACKUP) throw new Error('バックアップは100MB以下にしてください。');
    let pack;
    try { pack = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (_) { throw new Error('JSONを読み取れません。kagen専用の.kagen.jsonファイルを選択してください。'); }
    object(pack, 'パッケージ');
    if (pack.format !== 'kagen' || pack.version !== 1) throw new Error('kagen形式・version 1のパッケージに対応しています。MUGENの.def/.sff/.cnsは直接読み込めません。');
    if (pack.type !== 'bundle' && fileBytes > MAX_FILE) throw new Error('通常のパッケージは40MB以下にしてください。');
    let chars = [], arenas = [];
    if (pack.type === 'character') chars = [validateCharacter(pack.character)];
    else if (pack.type === 'stage') arenas = [validateStage(pack.stage)];
    else if (pack.type === 'bundle') {
      if (!Array.isArray(pack.characters) || !Array.isArray(pack.stages) || pack.characters.length > MAX_ITEMS || pack.stages.length > MAX_ITEMS) throw new Error('bundleにはcharactersとstagesの配列をそれぞれ100件以内で指定してください。');
      chars = pack.characters.map(validateCharacter); arenas = pack.stages.map(validateStage);
    } else throw new Error('typeはcharacter・stage・bundleのいずれかを指定してください。');
    for (const [type, entries] of [['character', chars], ['stage', arenas]]) {
      const seen = new Set();
      entries.forEach(entry => { ensureNotBuiltin(type, entry.id); if (seen.has(entry.id)) throw new Error('パッケージ内のid「' + entry.id + '」が重複しています。'); seen.add(entry.id); });
    }
    return { type: pack.type, chars, arenas };
  }
  async function importFile(file) {
    const pack = await parseFile(file);
    return enqueue(async () => {
      await init();
      const nextCharacters = new Map(characters), nextStages = new Map(stages);
      pack.chars.forEach(entry => nextCharacters.set(entry.id, freeze(entry)));
      pack.arenas.forEach(entry => nextStages.set(entry.id, freeze(entry)));
      await commit(nextCharacters, nextStages);
      return { type: pack.type, items: pack.chars.map(x => ({ type: 'character', id: x.id, name: x.name })).concat(pack.arenas.map(x => ({ type: 'stage', id: x.id, name: x.name }))), characters: pack.chars.length, stages: pack.arenas.length };
    });
  }
  function exportBackup() {
    return { format: 'kagen', version: 1, type: 'bundle', exportedAt: new Date().toISOString(), characters: copy([...characters.values()]), stages: copy([...stages.values()]) };
  }
  function characterTemplate() {
    const character = copy(builtInCharacters[0]); character.id = 'my-fighter'; character.name = 'MY FIGHTER'; character.label = 'オリジナルファイター'; character.description = '自分だけのファイターを制作してください。';
    return { format: 'kagen', version: 1, type: 'character', character };
  }
  function stageTemplate() {
    const stage = copy(builtInStages[0]); stage.id = 'my-stage'; stage.name = 'MY STAGE'; stage.label = 'オリジナルステージ'; stage.description = '自分だけの対戦ステージを制作してください。';
    return { format: 'kagen', version: 1, type: 'stage', stage };
  }
  Kagen.Content = {
    builtInCharacters, builtInStages, validateCharacter, validateStage, validateModel, init,
    getCharacters: () => [...builtInCharacters, ...characters.values()], getStages: () => [...builtInStages, ...stages.values()],
    saveCharacter, saveStage, remove, importFile, importBackup: importFile, exportBackup, characterTemplate, stageTemplate,
    storageStatus, limits: freeze({ fileBytes: MAX_FILE, backupBytes: MAX_BACKUP, modelBytes: MAX_MODEL, imageBytes: MAX_IMAGE, customItemsPerType: MAX_ITEMS })
  };
})(typeof window === 'undefined' ? globalThis : window);
