(function (root) {
  'use strict';
  const Kagen = root.Kagen = root.Kagen || {};
  const MAX_GLB_BYTES = 25 * 1024 * 1024;
  const LABELS = {
    idle: '待機', walk: '移動', jump: 'ジャンプ', crouch: 'しゃがみ',
    light: '弱攻撃', heavy: '強攻撃', special: '必殺技', super: '超必殺技',
    hurt: '被弾', guard: 'ガード', ko: 'KO'
  };
  // Original, compact training examples. These are local labels, not a remote model or an LLM.
  const TRAINING = {
    idle: ['idle', 'idle neutral', 'idle breathing', 'standing idle', 'combat idle', 'idle waiting', 'stand still', 'neutral stance', '待機', '待機モーション', '立ち待機', '静止 呼吸 構え'],
    walk: ['walk', 'walking forward', 'walk backward', 'walk left right', 'running run', 'run forward', 'jog locomotion', 'strafe movement', '歩行', '歩く 移動', '前進 後退', '走る 走行'],
    jump: ['jump', 'jump up', 'jump forward', 'jump airborne', 'jump leap', 'leap upward', 'hop jumping', 'jump takeoff', 'ジャンプ', '跳躍', '飛び上がる', 'ジャンプ開始'],
    crouch: ['crouch', 'crouching idle', 'crouch down', 'duck', 'duck low', 'crouch squat', 'squat pose', 'crouch stance', 'しゃがみ', 'しゃがむ', '屈む', 'しゃがみ待機'],
    light: ['light attack', 'light punch', 'light strike', 'weak attack', 'quick jab', 'jab punch', 'jab left', 'light hit attack', '弱攻撃', '弱パンチ', 'ジャブ', '軽攻撃'],
    heavy: ['heavy attack', 'heavy punch', 'heavy strike', 'strong attack', 'strong kick', 'power kick', 'roundhouse kick', 'heavy uppercut', '強攻撃', '強パンチ', '強キック', '重攻撃'],
    special: ['special attack', 'special cast', 'spell cast', 'fireball cast', 'projectile cast', 'energy blast', 'special skill', 'magic spell', '必殺技', '必殺攻撃', '気弾 魔法', '詠唱'],
    super: ['super attack', 'super move', 'ultimate attack', 'ultimate move', 'finisher attack', 'overdrive ultimate', 'limit break', 'super finisher', '超必殺技', '超必殺', '奥義', '究極技'],
    hurt: ['hurt', 'hurt reaction', 'hit reaction', 'hit react', 'damage reaction', 'damaged stagger', 'stagger pain', 'taking hit', '被弾', 'ダメージ', '怯み', '攻撃を受ける'],
    guard: ['guard', 'guard stance', 'block', 'blocking attack', 'defend', 'defense shield', 'parry defense', 'blocking guard', 'ガード', '防御', 'ブロック', '受け流し'],
    ko: ['ko', 'knockout', 'knocked out', 'death', 'dead', 'dying defeated', 'collapse down', 'knockdown defeat', '戦闘不能', '死亡', '倒れる', 'ノックアウト']
  };
  const JAPANESE_WORDS = [...new Set(Object.values(TRAINING).flat().flatMap(s => s.match(/[\u3040-\u30ff\u3400-\u9fff]+/g) || []))].sort((a, b) => b.length - a.length);
  const STOP = new Set(['mixamo', 'mixamorig', 'com', 'armature', 'animation', 'animations', 'anim', 'action', 'take', 'scene', 'rig', 'clip', 'loop', 'looping', 'cycle', 'motion', 'root', 'bip', 'pose']);
  const STATE_KEYS = Object.keys(LABELS);
  const canonical = { walking: 'walk', running: 'run', jumping: 'jump', crouching: 'crouch', blocking: 'block',
    standing: 'stand', attacking: 'attack', attacks: 'attack', punches: 'punch', punching: 'punch', kicks: 'kick',
    kicking: 'kick', damaged: 'damage', defeated: 'defeat', reactions: 'reaction', forwards: 'forward', backwards: 'backward' };

  function tokensFor(value) {
    const normalized = String(value || '').normalize('NFKC').replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([a-zA-Z])([0-9])/g, '$1 $2').toLowerCase();
    const tokens = [];
    for (const word of normalized.match(/[a-z]+/g) || []) {
      const token = canonical[word] || word;
      if (!STOP.has(token)) tokens.push(token);
    }
    for (const word of JAPANESE_WORDS) if (normalized.includes(word)) tokens.push('ja:' + word);
    // Short character features handle joined Japanese labels without requiring a dictionary service.
    for (const sequence of normalized.match(/[\u3040-\u30ff\u3400-\u9fff]+/g) || []) {
      for (let i = 0; i < sequence.length - 1; i++) tokens.push('jp2:' + sequence.slice(i, i + 2));
    }
    return [...new Set(tokens)];
  }

  function trainClassifier() {
    const vocabulary = new Set(), counts = {}, totals = {};
    for (const state of STATE_KEYS) {
      counts[state] = new Map(); totals[state] = 0;
      for (const example of TRAINING[state]) for (const token of tokensFor(example)) {
        vocabulary.add(token); counts[state].set(token, (counts[state].get(token) || 0) + 1); totals[state]++;
      }
    }
    return { vocabulary, counts, totals };
  }
  const MODEL = trainClassifier();
  const GENERIC = new Set(['attack', 'punch', 'kick', 'hit', 'strike', 'left', 'right', 'forward', 'backward', 'up', 'down', 'stance', 'reaction', 'move']);
  const ANCHORS = {
    idle: ['idle', 'neutral', 'stand', 'waiting', 'breathing'], walk: ['walk', 'run', 'jog', 'locomotion', 'strafe', 'movement'],
    jump: ['jump', 'leap', 'hop', 'airborne', 'takeoff'], crouch: ['crouch', 'duck', 'squat'],
    light: ['light', 'weak', 'jab'], heavy: ['heavy', 'strong', 'power', 'roundhouse', 'uppercut'],
    special: ['special', 'cast', 'spell', 'fireball', 'projectile', 'energy', 'magic'],
    super: ['super', 'ultimate', 'finisher', 'overdrive'], hurt: ['hurt', 'damage', 'stagger', 'pain'],
    guard: ['guard', 'block', 'defend', 'defense', 'shield', 'parry'], ko: ['ko', 'knockout', 'death', 'dead', 'dying', 'defeat', 'collapse', 'knockdown']
  };

  function hasSemanticAnchor(tokens, state) {
    if (ANCHORS[state].some(token => tokens.includes(token))) return true;
    if (tokens.some(token => token.startsWith('ja:') && MODEL.counts[state].has(token))) return true;
    if (state === 'hurt' && tokens.includes('hit') && (tokens.includes('reaction') || tokens.includes('react'))) return true;
    if (state === 'super' && tokens.includes('limit') && tokens.includes('break')) return true;
    return state === 'ko' && tokens.includes('knocked') && tokens.includes('out');
  }

  function classifyMotion(name) {
    const tokens = tokensFor(name).filter(t => MODEL.vocabulary.has(t));
    if (!tokens.length) return { state: null, suggested: null, confidence: 0, margin: 0, method: 'naive-bayes', knownTokenCount: 0 };
    const alpha = .025, scores = [];
    for (const state of STATE_KEYS) {
      let score = -Math.log(STATE_KEYS.length);
      for (const token of tokens) score += Math.log(((MODEL.counts[state].get(token) || 0) + alpha) /
        (MODEL.totals[state] + alpha * MODEL.vocabulary.size));
      scores.push({ state, score });
    }
    scores.sort((a, b) => b.score - a.score);
    const sum = scores.reduce((n, s) => n + Math.exp(s.score - scores[0].score), 0);
    const confidence = 1 / sum;
    const second = Math.exp(scores[1].score - scores[0].score) / sum;
    const margin = confidence - second;
    const distinct = tokens.some(token => !GENERIC.has(token)) || tokens.includes('hit') && (tokens.includes('reaction') || tokens.includes('react'));
    // Scores express this small model's relative preference, not an accuracy guarantee.
    const accepted = distinct && hasSemanticAnchor(tokens, scores[0].state) && confidence >= .80 && margin >= .35;
    return { state: accepted ? scores[0].state : null, suggested: scores[0].state,
      confidence, margin, method: 'naive-bayes', knownTokenCount: tokens.length };
  }

  function arrayBytes(input) {
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    throw new Error('GLBのバイナリデータを読み込めませんでした。');
  }

  function parseGlb(input) {
    const bytes = arrayBytes(input);
    if (bytes.byteLength > MAX_GLB_BYTES) throw new Error('GLBは25 MiB以下にしてください。');
    if (bytes.byteLength < 20) throw new Error('GLBのヘッダーが不足しています。');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== 0x46546c67) throw new Error('GLB形式のファイルではありません。拡張子だけの変更には対応しません。');
    if (view.getUint32(4, true) !== 2) throw new Error('GLB 2.0形式で書き出してください。');
    if (view.getUint32(8, true) !== bytes.byteLength) throw new Error('GLBの申告サイズと実際のファイルサイズが一致しません。');
    let offset = 12, json = null, chunks = 0;
    while (offset < bytes.byteLength) {
      if (offset + 8 > bytes.byteLength) throw new Error('GLBのチャンクヘッダーが途中で切れています。');
      const length = view.getUint32(offset, true), type = view.getUint32(offset + 4, true);
      if (length % 4 !== 0 || offset + 8 + length > bytes.byteLength) throw new Error('GLBのチャンクサイズが不正です。');
      if (chunks === 0 && type !== 0x4e4f534a) throw new Error('GLBの最初のチャンクがJSONではありません。');
      if (type === 0x4e4f534a) {
        if (json !== null) throw new Error('GLBにJSONチャンクが複数あります。');
        try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 8, offset + 8 + length)).replace(/\u0000+$/g, '').trim()); }
        catch (_) { throw new Error('GLB内のJSONを解析できませんでした。'); }
      }
      offset += length + 8; chunks++;
    }
    if (!json || !json.asset || String(json.asset.version) !== '2.0') throw new Error('glTF 2.0の構造情報を確認できません。');
    for (const [key, limit] of [['nodes', 20000], ['meshes', 5000], ['animations', 256], ['skins', 512], ['buffers', 256], ['images', 4096], ['extensionsUsed', 256], ['extensionsRequired', 256]]) {
      if (json[key] !== undefined && !Array.isArray(json[key])) throw new Error('GLBの' + key + '配列が不正です。');
      if (json[key] && json[key].length > limit) throw new Error('GLBの構造が複雑すぎます。不要な' + key + 'を整理してください。');
    }
    return json;
  }

  function friendlyName(filename) {
    const stem = String(filename || 'NEW FIGHTER').split(/[\\/]/).pop().replace(/\.glb$/i, '')
      .replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return [...(stem || 'NEW FIGHTER')].slice(0, 24).join('');
  }

  function analyzeModel(input, filename) {
    const doc = parseGlb(input), report = [];
    const meshes = doc.meshes || [], nodes = doc.nodes || [], skins = doc.skins || [], animations = doc.animations || [];
    const joints = new Set();
    for (const skin of skins) for (const joint of skin && Array.isArray(skin.joints) ? skin.joints : []) if (Number.isInteger(joint) && joint >= 0 && joint < nodes.length) joints.add(joint);
    const meshCount = meshes.length, boneCount = joints.size;
    if (!meshCount) report.push({ level: 'error', text: '表示用のメッシュが見つかりません。メッシュを含めてGLBを書き出してください。' });
    else report.push({ level: 'ok', text: 'GLB 2.0を確認しました。メッシュ' + meshCount + '個、骨格の関節' + boneCount + '個、動作' + animations.length + '本です。' });
    const external = [...(doc.buffers || []), ...(doc.images || [])].some(item => item && typeof item.uri === 'string' && !/^data:/i.test(item.uri));
    if (external) report.push({ level: 'error', text: '外部ファイルへの参照があります。画像とバッファをGLB内部へ埋め込んで書き出してください。' });
    const extensions = new Set([...(doc.extensionsRequired || []), ...(doc.extensionsUsed || [])]);
    const unsupported = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'].filter(e => extensions.has(e));
    if (unsupported.length) report.push({ level: 'error', text: '未対応の圧縮形式があります：' + unsupported.join('、') + '。圧縮を無効にして書き出してください。' });
    if (boneCount) report.push({ level: 'ok', text: '既存のスキンと骨格を利用します。動作が不足する場合は、対応する人型の骨名から基本動作を補います。' });
    else report.push({ level: 'review', text: '骨格がないため、T/Aポーズで腕と脚が分かれた人型を対象に補助骨格を生成します。四足・翼・多腕・変形した姿勢は要確認です。' });
    const clips = animations.map((animation, index) => {
      if (!animation || typeof animation !== 'object' || Array.isArray(animation)) throw new Error('GLBの動作情報が不正です。');
      if (animation.name === undefined || animation.name === '') return 'animation_' + index;
      if (typeof animation.name !== 'string' || animation.name.length > 200 || /[\u0000-\u001f\u007f]/.test(animation.name)) throw new Error('動作名は制御文字を含まない200文字以内の文字列にしてください。');
      return animation.name;
    });
    const motions = {}, best = {}, uncertain = [], matched = [];
    clips.forEach((name, index) => {
      const result = classifyMotion(name);
      if (!result.state) { uncertain.push(name); return; }
      const normalized = tokensFor(name);
      const movementPenalty = result.state === 'walk' && normalized.some(t => ['backward', 'left', 'right', 'strafe'].includes(t)) ? .08 : 0;
      const ranking = result.confidence - movementPenalty;
      if (best[result.state] === undefined || ranking > best[result.state]) {
        best[result.state] = ranking; motions[result.state] = name;
      }
      matched.push({ index, state: result.state, name });
    });
    if (matched.length) {
      const details = Object.entries(motions).map(([state, name]) => LABELS[state] + '＝' + name).join('、');
      report.push({ level: 'ok', text: '独自のローカル統計分類器で動作名を分類しました。' + details });
    }
    if (uncertain.length) report.push({ level: 'review', text: '名前から役割を確定できない動作' + uncertain.length + '本は自動割当しません：' + uncertain.slice(0, 5).join('、') + (uncertain.length > 5 ? ' ほか' : '') + '。プレビューで確認して設定できます。' });
    if (!clips.length) report.push({ level: 'review', text: '動作クリップがありません。対応する人型では基本モーションを自動生成します。実際の動きはプレビューで確認してください。' });
    if (new Set(clips).size !== clips.length) report.push({ level: 'review', text: '同じ名前の動作が複数あります。正確に選べるよう、書き出し元で一意の名前に変更することをおすすめします。' });
    report.push({ level: 'review', text: '動作名による分類は動作内容の保証ではありません。向き・関節の曲がり方・攻撃の見た目をプレビューで確認してください。' });
    report.push({ level: 'ok', text: '初期の表示高さは220pxです。体力・移動速度・攻撃力は標準値を設定しました。設定画面で調整できます。' });
    return { name: friendlyName(filename), model: { height: 220, scale: 1, rotation: 0, autoRig: true, autoMotion: true, motions },
      stats: { health: 1000, speed: 310, jump: 850, power: 1, defense: 1 }, report, clips, meshCount, boneCount };
  }

  function candidateSplit(occupancy, total, maximum) {
    let best = 1;
    for (let count = 2; count <= maximum; count++) {
      const size = total / count;
      if (size < 8) continue;
      let valid = true;
      for (let boundary = 1; boundary < count; boundary++) {
        const center = Math.round(boundary * size), tolerance = Math.max(1, Math.floor(size * .04));
        let blank = false;
        for (let i = Math.max(0, center - tolerance); i <= Math.min(total - 1, center + tolerance); i++) if (occupancy[i] === 0) { blank = true; break; }
        if (!blank) { valid = false; break; }
      }
      if (!valid) continue;
      const amounts = [];
      for (let cell = 0; cell < count; cell++) {
        let ink = 0, occupiedLines = 0;
        for (let i = Math.floor(cell * size); i < Math.floor((cell + 1) * size); i++) {
          ink += occupancy[i]; if (occupancy[i]) occupiedLines++;
        }
        if (occupiedLines < size * .25 || occupiedLines > size * .97) { valid = false; break; }
        amounts.push(ink);
      }
      if (valid && Math.min(...amounts) > 0 && Math.max(...amounts) / Math.min(...amounts) < 4) best = count;
    }
    return best;
  }

  function inferSheetGrid(data, width, height) {
    const cols = new Uint32Array(width), rows = new Uint32Array(height);
    let transparent = 0, opaque = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 12) { cols[x]++; rows[y]++; opaque++; }
      else transparent++;
    }
    if (!transparent || !opaque) return { columns: 1, rows: 1, clear: false };
    const columns = candidateSplit(cols, width, 16), rowCount = candidateSplit(rows, height, 16);
    if (columns * rowCount < 3) return { columns: 1, rows: 1, clear: false };
    // Every proposed cell must contain pixels; an isolated icon is never treated as a sheet.
    for (let r = 0; r < rowCount; r++) for (let c = 0; c < columns; c++) {
      let ink = 0;
      for (let y = Math.floor(r * height / rowCount); y < Math.floor((r + 1) * height / rowCount); y++) {
        for (let x = Math.floor(c * width / columns); x < Math.floor((c + 1) * width / columns); x++) if (data[(y * width + x) * 4 + 3] > 12) ink++;
      }
      if (!ink) return { columns: 1, rows: 1, clear: false };
    }
    return { columns, rows: rowCount, clear: true };
  }

  function analyzeImage(image, kind) {
    const width = Number(image && (image.naturalWidth || image.width)), height = Number(image && (image.naturalHeight || image.height));
    const result = { columns: 1, rows: 1, fps: 24, report: [] };
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      result.report.push({ level: 'error', text: '画像の大きさを読み取れません。画像の読み込み完了後に再試行してください。' }); return result;
    }
    result.report.push({ level: 'ok', text: width + ' × ' + height + 'pxの画像を確認しました。' });
    if (kind === 'stage') {
      result.report.push({ level: Math.abs(width / height - 16 / 9) < .08 ? 'ok' : 'review',
        text: Math.abs(width / height - 16 / 9) < .08 ? '対戦画面に近い16:9の背景です。' : '背景は対戦画面を埋めるように配置します。縦横比の違いにより上下または左右の端が切れるため、プレビューを確認してください。' });
      return result;
    }
    try {
      if (!root.document || !root.document.createElement) throw new Error('Canvas unavailable');
      const ratio = Math.min(1, 1024 / width, 1024 / height), w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
      const canvas = root.document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(image, 0, 0, w, h);
      const grid = inferSheetGrid(ctx.getImageData(0, 0, w, h).data, w, h);
      if (grid.clear) {
        result.columns = grid.columns; result.rows = grid.rows;
        result.report.push({ level: 'review', text: '均等な透過の区切りから、' + grid.columns + '列 × ' + grid.rows + '行の候補を設定しました。左上から右へ進む並びと、動きのつながりをプレビューで確認してください。' });
      } else result.report.push({ level: 'review', text: '明確なコマの区切りを確認できないため、1列 × 1行にしています。スプライトシートの場合は列数・行数を入力してください。' });
    } catch (_) { result.report.push({ level: 'review', text: '画像の透過部分を解析できないため、1列 × 1行にしています。列数・行数を確認してください。' }); }
    result.report.push({ level: 'review', text: '再生速度は初期値24fpsです。元画像だけでは本来の再生速度を判断できないため、必要に応じて調整してください。' });
    return result;
  }

  Kagen.Assist = { analyzeModel, analyzeImage, classifyMotion, version: '1.0.0',
    classifier: 'Original local multilingual multinomial naive Bayes', inferSheetGrid };
  if (typeof module !== 'undefined' && module.exports) module.exports = Kagen.Assist;
})(typeof window !== 'undefined' ? window : globalThis);
