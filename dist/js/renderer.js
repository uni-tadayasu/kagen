(function (root) {
  'use strict';
  const Kagen = root.Kagen = root.Kagen || {};
  const W = 1280, H = 720, GROUND = 576;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const imageCache = new Map();
  const portraitLoads = new WeakMap();
  const modelRenderErrors = new Map();

  function modelStatus(character) {
    const models = Kagen.Models;
    const error = modelRenderErrors.get(character.id);
    if (error && error.data === character.model.data && Date.now() - error.at < 1000) return 'error';
    if (error) modelRenderErrors.delete(character.id);
    if (models && typeof models.status === 'function') return models.status(character.id);
    return models && typeof models.isReady === 'function' && models.isReady(character.id) ? 'ready' : 'unloaded';
  }

  function drawModelPlaceholder(ctx, character, options) {
    const state = modelStatus(character), error = state === 'error';
    const color = error ? '#c49182' : '#94a9aa';
    ctx.save();
    ctx.globalAlpha = .65;
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]); ctx.strokeRect(-53, -222, 106, 225); ctx.setLineDash([]);
    ellipse(ctx, 0, -183, 18, 23, '#3e535b');
    path(ctx, [[-24, -151], [24, -151], [20, -89], [-20, -89]], '#3e535b', color, 1);
    limb(ctx, [-21, -145], [-32, -112], 9, 8, '#354a53', color);
    limb(ctx, [-32, -112], [-30, -79], 8, 7, '#354a53', color);
    limb(ctx, [21, -145], [32, -112], 9, 8, '#354a53', color);
    limb(ctx, [32, -112], [30, -79], 8, 7, '#354a53', color);
    limb(ctx, [-12, -89], [-16, -46], 11, 9, '#354a53', color);
    limb(ctx, [-16, -46], [-21, -3], 9, 7, '#354a53', color);
    limb(ctx, [12, -89], [16, -46], 11, 9, '#354a53', color);
    limb(ctx, [16, -46], [21, -3], 9, 7, '#354a53', color);
    ctx.globalAlpha = 1;
    // The placeholder is deliberately distinct from either playable default fighter.
    if (!(options && options.portrait)) {
      ctx.save(); ctx.scale(options && options.direction === -1 ? -1 : 1, 1);
      ctx.font = '600 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = color;
      ctx.fillText(error ? '3Dを表示できません' : state === 'loading' ? '3D 読み込み中' : state === 'ready' ? '3D 描画待ち' : '3D 未読み込み', 0, 26);
      ctx.restore();
    }
    ctx.restore();
  }

  function imageFor(src) {
    if (!src || typeof src !== 'string') return null;
    let image = imageCache.get(src);
    if (!image) {
      image = new Image();
      image.decoding = 'async';
      image.src = src;
      imageCache.set(src, image);
      if (imageCache.size > 80) imageCache.delete(imageCache.keys().next().value);
    }
    return image.complete && image.naturalWidth > 0 ? image : null;
  }

  function drawEffectSprite(ctx, effect, size, elapsed, loop) {
    if (!effect || !effect.image) return false;
    const image = imageFor(effect.image);
    if (!image) return false;
    const columns = clamp(Math.round(effect.columns || 1), 1, 16);
    const rows = clamp(Math.round(effect.rows || 1), 1, 16);
    const frameWidth = image.width / columns, frameHeight = image.height / rows;
    const count = columns * rows;
    const cursor = Math.floor(Math.max(0, elapsed) * clamp(effect.fps || 24, 1, 60));
    const frame = loop ? cursor % count : Math.min(cursor, count - 1);
    const height = size * clamp(effect.scale || 1, .1, 5);
    const width = height * frameWidth / frameHeight;
    // Keep the uploaded frame's own colors and transparency intact.
    ctx.drawImage(image, frame % columns * frameWidth, Math.floor(frame / columns) * frameHeight,
      frameWidth, frameHeight, -width / 2, -height / 2, width, height);
    return true;
  }

  function effectGlow(ctx, color, radius, opacity) {
    const glow = ctx.createRadialGradient(0, 0, radius * .05, 0, 0, radius);
    glow.addColorStop(0, color); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.globalAlpha *= opacity; ctx.fillStyle = glow;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2); ctx.restore();
  }

  function effectColor(style, fallback) {
    return style && style.color || (style && style.preset === 'flame' ? '#ff8a4c' :
      style && style.preset === 'electric' ? '#91dcff' : style && style.preset === 'slash' ? '#d9b2ff' : fallback || '#c5f564');
  }

  function path(ctx, points, fill, stroke, width) {
    ctx.beginPath();
    points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = width || 2; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function line(ctx, points, color, width) {
    ctx.beginPath();
    points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.strokeStyle = color; ctx.lineWidth = width || 2;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  }

  function ellipse(ctx, x, y, rx, ry, color) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
    ctx.fillStyle = color; ctx.fill();
  }

  function limb(ctx, a, b, wa, wb, color, edge) {
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const nx = Math.sin(angle), ny = -Math.cos(angle);
    path(ctx, [
      [a[0] + nx * wa, a[1] + ny * wa],
      [b[0] + nx * wb, b[1] + ny * wb],
      [b[0] - nx * wb, b[1] - ny * wb],
      [a[0] - nx * wa, a[1] - ny * wa]
    ], color, edge || '#0b151b', 2.6);
    ellipse(ctx, b[0], b[1], wb * .93, wb * .93, color);
  }

  function blendPose(a, b, t) {
    const result = {};
    for (const key of Object.keys(a)) {
      result[key] = b[key] ? [lerp(a[key][0], b[key][0], t), lerp(a[key][1], b[key][1], t)] : a[key].slice();
    }
    return result;
  }

  function poseFor(f, time, reducedMotion) {
    const boxer = f.data && f.data.style === 'boxer';
    const phase = time * (boxer ? 4.5 : 3.2);
    const breathe = reducedMotion ? 0 : Math.sin(phase) * 2.2;
    let p = {
      hip: [-3, -91], chest: [1, -145 + breathe], head: [6, -181 + breathe],
      bs: [-16, -146 + breathe], fs: [17, -144 + breathe],
      be: [-24, -122 + breathe], bh: [1, -136 + breathe],
      fe: [36, -123 + breathe], fh: [49, -149 + breathe],
      bk: [-29, -47], bf: [-42, -4], fk: [24, -48], ff: [39, -4]
    };
    if (boxer) {
      p = blendPose(p, {
        chest: [0, -145 + breathe], head: [8, -180 + breathe],
        be: [-20, -123 + breathe], bh: [13, -159 + breathe],
        fe: [38, -127 + breathe], fh: [37, -168 + breathe],
        bk: [-28, -47], bf: [-40, -4], fk: [24, -47], ff: [39, -4]
      }, 1);
    }
    const state = f.state || 'idle';
    if (state === 'walk') {
      const gait = Math.sin(time * 10);
      const gait2 = Math.cos(time * 10);
      p.bk = [-22 - gait * 15, -45]; p.fk = [22 + gait * 15, -45];
      p.bf = [-32 - gait * 21, -4 - Math.max(0, gait2) * 9];
      p.ff = [32 + gait * 21, -4 - Math.max(0, -gait2) * 9];
      const bounce = Math.abs(gait2) * 3;
      for (const k of ['hip', 'chest', 'head', 'bs', 'fs', 'be', 'bh', 'fe', 'fh']) p[k][1] -= bounce;
    }
    if (state === 'jump' || f.y < GROUND - 8) {
      p = blendPose(p, {
        hip: [0, -87], chest: [3, -139], head: [12, -176],
        bs: [-14, -140], fs: [20, -138],
        be: [-31, -111], bh: [-3, -116], fe: [42, -117], fh: [48, -152],
        bk: [-30, -43], bf: [-7, -28], fk: [39, -68], ff: [22, -21]
      }, .9);
    }
    if (state === 'crouch' || f.crouching || (f.attack && f.attack.crouching)) {
      p = blendPose(p, {
        hip: [-13, -48], chest: [2, -90], head: [18, -124],
        bs: [-13, -92], fs: [18, -89], be: [-24, -65], bh: [6, -90],
        fe: [46, -72], fh: [53, -103], bk: [-41, -25], bf: [-52, -3],
        fk: [29, -24], ff: [47, -3]
      }, 1);
    }
    if (state === 'guard') {
      const guardPose = f.crouching ? {
        hip: [-13, -48], chest: [-3, -90], head: [7, -126], bs: [-18, -92], fs: [14, -90],
        be: [-3, -68], bh: [22, -117], fe: [39, -82], fh: [29, -131],
        bk: [-41, -25], bf: [-52, -3], fk: [29, -24], ff: [47, -3]
      } : {
        chest: [-4, -142], head: [0, -178], bs: [-21, -143], fs: [13, -141],
        be: [-10, -120], bh: [17, -167], fe: [39, -137], fh: [28, -183],
        bk: [-28, -45], bf: [-46, -4], fk: [25, -44], ff: [45, -4]
      };
      p = blendPose(p, guardPose, 1);
    }
    if (['light', 'heavy', 'special', 'super'].includes(state)) {
      const a = f.attack || {};
      const startup = a.startup || .12, active = a.active || .12, recovery = a.recovery || .22;
      const elapsed = Number.isFinite(a.elapsed) ? a.elapsed : f.stateTime || 0;
      const extension = elapsed < startup ? clamp(elapsed / startup, 0, 1) :
        elapsed < startup + active ? 1 : 1 - clamp((elapsed - startup - active) / recovery, 0, 1);
      let target;
      if (state === 'light') {
        target = { hip: [7, -91], chest: [14, -144], head: [20, -179], bs: [-4, -145], fs: [29, -143],
          be: [-7, -120], bh: [14, -128], fe: [66, -142], fh: [103, -139],
          bk: [-26, -42], bf: [-46, -4], fk: [34, -46], ff: [47, -4] };
      } else if (state === 'heavy' && !boxer) {
        target = { hip: [1, -94], chest: [-22, -147], head: [-25, -184], bs: [-38, -147], fs: [-5, -145],
          be: [-63, -117], bh: [-38, -107], fe: [13, -116], fh: [36, -122],
          bk: [-23, -48], bf: [-37, -4], fk: [62, -106], ff: [123, -116] };
      } else if (state === 'heavy') {
        target = { hip: [10, -89], chest: [21, -143], head: [27, -180], bs: [3, -145], fs: [35, -142],
          be: [48, -155], bh: [103, -128], fe: [47, -111], fh: [15, -129],
          bk: [-18, -44], bf: [-40, -4], fk: [43, -42], ff: [58, -4] };
      } else {
        target = { hip: [-1, -82], chest: [8, -136], head: [13, -173], bs: [-10, -138], fs: [25, -135],
          be: [26, -127], bh: [75, -133], fe: [48, -116], fh: [78, -122],
          bk: [-36, -41], bf: [-57, -4], fk: [35, -41], ff: [57, -4] };
      }
      if (a.crouching) {
        target = {
          hip: [-7, -48], chest: [8, -90], head: [22, -124], bs: [-7, -91], fs: [25, -88],
          be: [-8, -64], bh: [12, -78], fe: [65, -76], fh: [103, -71],
          bk: [-41, -25], bf: [-52, -3], fk: [33, -24], ff: [51, -3]
        };
      }
      p = blendPose(p, target, Math.sin(extension * Math.PI / 2));
    }
    if (state === 'hurt') {
      p = blendPose(p, {
        hip: [-8, -86], chest: [-25, -141], head: [-39, -178], bs: [-40, -142], fs: [-9, -140],
        be: [-62, -110], bh: [-45, -87], fe: [20, -126], fh: [49, -132],
        bk: [-32, -44], bf: [-45, -3], fk: [14, -43], ff: [34, -3]
      }, 1);
    }
    return p;
  }

  function drawBoot(ctx, foot, colors, front) {
    const x = foot[0], y = foot[1];
    path(ctx, [[x - 10, y - 17], [x + 8, y - 17], [x + 10, y - 5], [x + 25, y - 2],
      [x + 29, y + 5], [x - 13, y + 5]], '#111b24', '#071116', 2.6);
    line(ctx, [[x - 10, y + 2], [x + 25, y + 2]], front ? colors.primary : colors.secondary, 3);
    line(ctx, [[x - 4, y - 10], [x + 7, y - 9]], '#a4b8b8', 2);
    line(ctx, [[x - 4, y - 5], [x + 9, y - 4]], '#829a9a', 2);
  }

  function drawArm(ctx, shoulder, elbow, hand, colors, boxer, back) {
    const skin = back ? colors.skinShade : colors.skin;
    limb(ctx, shoulder, elbow, 13, 10, skin);
    limb(ctx, elbow, hand, 10, 8, skin);
    const wrist = [lerp(elbow[0], hand[0], .66), lerp(elbow[1], hand[1], .66)];
    limb(ctx, wrist, hand, 10, 10, boxer ? '#263641' : '#d5dfd6');
    const angle = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
    ctx.save(); ctx.translate(hand[0], hand[1]); ctx.rotate(angle);
    if (boxer) {
      path(ctx, [[-9, -13], [8, -15], [18, -9], [19, 6], [9, 13], [-8, 10]],
        back ? '#ae484a' : colors.primary, '#0a151c', 2.5);
      path(ctx, [[-8, -8], [3, -10], [5, 8], [-8, 7]], '#15262d');
      line(ctx, [[7, -9], [13, -6], [13, 2]], 'rgba(255,255,255,.35)', 2);
    } else {
      path(ctx, [[-7, -9], [7, -10], [15, -5], [13, 7], [4, 10], [-7, 7]],
        skin, '#101b20', 2.5);
      path(ctx, [[-8, -10], [2, -11], [5, 9], [-8, 9]], '#d9e4da', '#34504c', 1.5);
      line(ctx, [[-5, -8], [-2, 7]], '#75918a', 1.3);
      line(ctx, [[-1, -9], [2, 8]], '#75918a', 1.3);
    }
    ctx.restore();
  }

  function drawHead(ctx, head, colors, boxer, state) {
    const x = head[0], y = head[1];
    ctx.save(); ctx.translate(x, y);
    path(ctx, [[-8, 10], [8, 10], [11, 30], [-9, 31]], colors.skin, '#0b171d', 2);
    path(ctx, [[-17, -16], [4, -24], [19, -15], [19, -1], [25, 6], [19, 10],
      [16, 22], [5, 26], [-8, 18], [-14, 4]], colors.skin, '#0b171d', 2.8);
    path(ctx, [[-13, 1], [-5, -1], [-1, 8], [-7, 15], [-12, 11]], colors.skinShade);
    path(ctx, [[5, 15], [17, 12], [15, 21], [6, 24]], colors.skinShade);
    if (boxer) {
      path(ctx, [[-17, 4], [-22, -13], [-14, -26], [-1, -28], [12, -24], [19, -14],
        [8, -15], [4, -9], [-9, -7], [-12, 6]], '#24212b', '#0b171d', 2.5);
      path(ctx, [[-15, -22], [-8, -34], [-2, -29], [5, -35], [14, -24], [16, -18],
        [1, -17], [-8, -14]], colors.primary, '#152029', 2.3);
      line(ctx, [[-10, -20], [5, -24]], '#ffad94', 2);
      line(ctx, [[-14, 7], [-10, 7]], colors.primary, 3);
    } else {
      path(ctx, [[-16, 6], [-26, -11], [-22, -20], [-28, -24], [-13, -27], [-15, -37],
        [-1, -30], [6, -38], [12, -29], [27, -28], [19, -16], [20, -8],
        [6, -15], [-7, -10], [-10, 8]], '#18272d', '#071219', 2.8);
      path(ctx, [[-17, -18], [-9, -27], [-2, -20], [8, -28], [6, -18], [-8, -10]], '#3d5453');
      path(ctx, [[-19, -5], [17, -10], [20, -4], [-16, 3]], colors.primary, '#1d302e', 1.8);
      path(ctx, [[-15, -3], [-29, 2], [-49, -4], [-39, 6], [-25, 9], [-15, 4]], colors.primary, '#193330', 2);
      path(ctx, [[-21, 1], [-30, 15], [-44, 20], [-34, 21], [-22, 14]], colors.secondary, '#1b2a2e', 1.6);
    }
    line(ctx, [[8, 0], [17, -1]], '#172026', 2.2);
    if (state !== 'ko') {
      path(ctx, [[10, 3], [17, 2], [17, 5], [11, 5]], '#edf4de');
      line(ctx, [[15, 3], [15, 5]], '#13242a', 2);
    } else line(ctx, [[10, 4], [17, 5]], '#18262d', 2);
    line(ctx, [[13, 14], [18, 13]], '#754b44', 1.6);
    ctx.restore();
  }

  function drawVectorFighter(ctx, f, time, reducedMotion) {
    const data = f.data || {}, c = data.colors || {};
    const boxer = data.style === 'boxer';
    const colors = {
      primary: c.primary || (boxer ? '#ff7e72' : '#c5f564'),
      secondary: c.secondary || (boxer ? '#263943' : '#e4e7d7'),
      accent: c.accent || (boxer ? '#ffd9aa' : '#87c0ac'),
      skin: c.skin || (boxer ? '#bc7b62' : '#d6a27f'),
      skinShade: boxer ? '#8c544b' : '#a97962'
    };
    const p = poseFor(f, time, reducedMotion);
    if (f.state === 'ko') {
      const fall = clamp((f.stateTime || 0) / .38, 0, 1);
      ctx.translate(-12 * fall, -16 * fall);
      ctx.rotate(-Math.PI * .49 * fall);
    }
    const edge = '#09161d';
    // Rear limbs are painted first to preserve a clear, solid silhouette.
    limb(ctx, [p.hip[0] - 11, p.hip[1]], p.bk, 17, 12, boxer ? '#1b2934' : '#314b50');
    limb(ctx, p.bk, p.bf, 12, 8, boxer ? '#1b2934' : '#314b50');
    drawBoot(ctx, p.bf, colors, false);
    drawArm(ctx, p.bs, p.be, p.bh, colors, boxer, true);
    limb(ctx, [p.hip[0] + 11, p.hip[1]], p.fk, 18, 13, boxer ? '#263743' : '#263e43');
    limb(ctx, p.fk, p.ff, 13, 9, boxer ? '#263743' : '#263e43');
    line(ctx, [[p.hip[0] + 16, p.hip[1] + 8], [p.fk[0] + 7, p.fk[1] - 4]], colors.primary, 4);
    line(ctx, [[p.fk[0] - 6, p.fk[1] + 10], [p.ff[0] - 4, p.ff[1] - 16]], '#607579', 2);
    if (boxer) {
      path(ctx, [[p.hip[0] - 22, p.hip[1] - 9], [p.hip[0] + 21, p.hip[1] - 8],
        [p.fk[0] + 13, lerp(p.hip[1], p.fk[1], .48)], [p.fk[0] - 10, lerp(p.hip[1], p.fk[1], .54)],
        [p.hip[0] - 3, p.hip[1] + 13], [p.bk[0] - 8, lerp(p.hip[1], p.bk[1], .52)],
        [p.bk[0] - 18, lerp(p.hip[1], p.bk[1], .43)]], colors.primary, edge, 2.5);
      line(ctx, [[p.hip[0] + 13, p.hip[1] - 4], [p.fk[0] + 5, lerp(p.hip[1], p.fk[1], .48)]], colors.accent, 4);
    }
    drawBoot(ctx, p.ff, colors, true);
    // Main jacket / armored athletic vest.
    const left = p.bs, right = p.fs, hip = p.hip;
    path(ctx, [[left[0] - 5, left[1] - 5], [p.chest[0] - 5, p.chest[1] - 13],
      [p.chest[0] + 12, p.chest[1] - 12], [right[0] + 6, right[1] - 4],
      [right[0] + 7, right[1] + 23], [hip[0] + 21, hip[1] + 3],
      [hip[0] - 21, hip[1] + 3], [left[0] - 6, left[1] + 23]],
      boxer ? colors.secondary : '#dfe4d3', edge, 3);
    if (boxer) {
      path(ctx, [[left[0] - 3, left[1] - 4], [p.chest[0] - 5, p.chest[1] + 8],
        [hip[0] - 8, hip[1] - 5], [hip[0] - 19, hip[1] - 3]], '#111e2b');
      path(ctx, [[p.chest[0] + 4, p.chest[1] - 10], [right[0] + 5, right[1] - 4],
        [right[0] + 7, right[1] + 14], [p.chest[0] + 6, p.chest[1] + 10]], colors.primary, edge, 2);
      line(ctx, [[p.chest[0] - 4, p.chest[1] + 13], [hip[0] + 9, hip[1] - 8]], '#607984', 3);
      path(ctx, [[p.chest[0] - 10, p.chest[1] + 23], [p.chest[0] - 2, p.chest[1] + 19],
        [p.chest[0] + 5, p.chest[1] + 27], [p.chest[0] - 4, p.chest[1] + 32]], colors.accent);
    } else {
      path(ctx, [[left[0] + 7, left[1] - 5], [p.chest[0] + 4, p.chest[1] + 7],
        [hip[0] + 10, hip[1] - 7], [hip[0] + 21, hip[1] - 7], [p.chest[0] + 16, p.chest[1] + 1],
        [p.chest[0] + 9, p.chest[1] - 10]], '#91b3a0');
      path(ctx, [[p.chest[0] + 4, p.chest[1] - 8], [p.chest[0] + 13, p.chest[1] - 7],
        [hip[0] - 7, hip[1] - 6], [hip[0] - 18, hip[1] - 8]], colors.primary, '#537e66', 1.8);
      line(ctx, [[left[0] - 2, left[1] + 20], [hip[0] - 11, hip[1] - 14]], '#99b3a1', 2.2);
      path(ctx, [[hip[0] - 21, hip[1]], [hip[0] - 4, hip[1] + 1],
        [hip[0] - 15, hip[1] + 30], [hip[0] - 34, hip[1] + 20]], '#cbd8c5', edge, 2.2);
      path(ctx, [[hip[0] + 1, hip[1]], [hip[0] + 22, hip[1]],
        [hip[0] + 28, hip[1] + 25], [hip[0] + 7, hip[1] + 29]], '#dfe4d3', edge, 2.2);
    }
    path(ctx, [[hip[0] - 23, hip[1] - 6], [hip[0] + 22, hip[1] - 6],
      [hip[0] + 22, hip[1] + 4], [hip[0] - 23, hip[1] + 4]], '#132a30', edge, 2);
    path(ctx, [[hip[0] - 2, hip[1] - 6], [hip[0] + 8, hip[1] - 6],
      [hip[0] + 9, hip[1] + 4], [hip[0] - 3, hip[1] + 4]], colors.primary, '#06171c', 1.4);
    if (!boxer) {
      path(ctx, [[hip[0], hip[1]], [hip[0] - 9, hip[1] + 27],
        [hip[0] - 18, hip[1] + 41], [hip[0] - 19, hip[1] + 26], [hip[0] - 7, hip[1]]], '#183236', edge, 2);
    }
    drawHead(ctx, p.head, colors, boxer, f.state);
    drawArm(ctx, p.fs, p.fe, p.fh, colors, boxer, false);
    // Shoulder caps give the body weight at small display sizes.
    if (boxer) {
      path(ctx, [[p.fs[0] - 8, p.fs[1] - 9], [p.fs[0] + 10, p.fs[1] - 6],
        [p.fs[0] + 13, p.fs[1] + 9], [p.fs[0] - 3, p.fs[1] + 12]], colors.primary, edge, 2.3);
      line(ctx, [[p.fs[0] - 3, p.fs[1] - 4], [p.fs[0] + 7, p.fs[1] - 1]], colors.accent, 2);
    } else {
      path(ctx, [[p.fs[0] - 9, p.fs[1] - 10], [p.fs[0] + 11, p.fs[1] - 7],
        [p.fs[0] + 12, p.fs[1] + 9], [p.fs[0] - 2, p.fs[1] + 12]], '#e4e8d9', edge, 2.3);
      line(ctx, [[p.fs[0] - 5, p.fs[1] - 5], [p.fs[0] + 9, p.fs[1] - 3]], colors.primary, 3.5);
    }
  }

  function drawImportedFighter(ctx, f, time) {
    const data = f.data || {}, sprites = data.sprites;
    if (sprites && sprites.image) {
      const image = imageFor(sprites.image);
      if (!image) return false;
      const fw = sprites.frameWidth || image.width, fh = sprites.frameHeight || image.height;
      const cols = Math.max(1, Math.floor(image.width / fw));
      const total = cols * Math.max(1, Math.floor(image.height / fh));
      const animations = sprites.animations || {};
      const a = animations[f.state] || animations.idle || { frames: [0], fps: 1, loop: true };
      const frames = Array.isArray(a.frames) && a.frames.length ? a.frames : [0];
      const elapsed = f.state === 'idle' || f.state === 'walk' ? time : (f.stateTime || 0);
      const cursor = Math.floor(elapsed * (a.fps || 8));
      const index = a.loop === false ? Math.min(cursor, frames.length - 1) : cursor % frames.length;
      const frame = clamp(Number(frames[index]) || 0, 0, total - 1);
      const scale = clamp(sprites.scale || 1, .1, 5);
      const dw = fw * scale, dh = fh * scale;
      ctx.imageSmoothingEnabled = sprites.pixelArt === true ? false : true;
      ctx.drawImage(image, (frame % cols) * fw, Math.floor(frame / cols) * fh, fw, fh, -dw / 2, -dh, dw, dh);
      ctx.imageSmoothingEnabled = true;
      return true;
    }
    const visual = data.visual;
    if (visual && visual.image) {
      const image = imageFor(visual.image);
      if (!image) return false;
      const height = visual.height || 220;
      const width = visual.width || height * image.width / image.height;
      const active = ['light', 'heavy', 'special', 'super'].includes(f.state);
      const bob = f.state === 'idle' ? Math.sin(time * 3) * 2 : 0;
      ctx.save();
      if (f.state === 'hurt') { ctx.translate(-10, 0); ctx.rotate(-.08); }
      if (f.state === 'ko') { ctx.translate(-12, -12); ctx.rotate(-Math.PI / 2); }
      if (active) ctx.rotate(.07 * Math.sin(clamp((f.stateTime || 0) * 8, 0, Math.PI)));
      if (f.state === 'crouch') ctx.scale(1.08, .68);
      ctx.drawImage(image, -width / 2, -height + bob, width, height);
      ctx.restore(); return true;
    }
    return false;
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.canvas.width = W; this.canvas.height = H;
      this.clock = 0;
      this.lastTime = 0;
      this.stageCache = null;
      this.stageKey = '';
      this.drawCount = 0;
      this.projectileBirths = new WeakMap();
    }

    resize() {
      // The simulation has a fixed logical coordinate system; CSS handles display sizing.
      if (this.canvas.width !== W) this.canvas.width = W;
      if (this.canvas.height !== H) this.canvas.height = H;
    }

    drawStage(ctx, stage, time, reducedMotion) {
      const c = stage && stage.colors || {};
      const bg = c.background || '#112123', floor = c.floor || '#172c2d';
      const accent = c.accent || '#c5f564', grid = c.grid || '#42645f';
      const visual = stage && stage.visual || {};
      const image = imageFor(visual.image || stage && stage.background);
      if (image) {
        const scale = Math.max(W / image.width, H / image.height);
        ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
        ctx.drawImage(image, (W - image.width * scale) / 2, (H - image.height * scale) / 2,
          image.width * scale, image.height * scale);
        const shade = ctx.createLinearGradient(0, 0, 0, H);
        shade.addColorStop(0, 'rgba(3,12,16,.38)'); shade.addColorStop(.35, 'rgba(3,12,16,0)');
        shade.addColorStop(1, 'rgba(3,12,16,.30)'); ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
        return;
      }
      const cacheKey = [bg, floor, accent, grid, stage && stage.id, stage && stage.name].join('|');
      if (!this.stageCache || this.stageKey !== cacheKey) {
        this.stageCache = document.createElement('canvas');
        this.stageCache.width = W; this.stageCache.height = H; this.stageKey = cacheKey;
        const s = this.stageCache.getContext('2d');
        this.buildTrainingStage(s, { bg, floor, accent, grid }, stage);
      }
      ctx.drawImage(this.stageCache, 0, 0);
      if (!reducedMotion) {
        const a = .045 + Math.sin(time * .75) * .015;
        const glow = ctx.createRadialGradient(640, 394, 40, 640, 394, 340);
        glow.addColorStop(0, accent); glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = glow; ctx.fillRect(270, 90, 740, 620); ctx.restore();
      }
    }

    buildTrainingStage(ctx, c, stage) {
      ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H);
      const ambient = ctx.createLinearGradient(0, 0, 0, 490);
      ambient.addColorStop(0, '#091a20'); ambient.addColorStop(1, c.bg);
      ctx.fillStyle = ambient; ctx.fillRect(0, 0, W, 490);
      // Recessed broad back wall, with measured grid rather than a flat wallpaper.
      ctx.fillStyle = 'rgba(102,151,134,.035)'; ctx.fillRect(129, 102, 1022, 387);
      ctx.strokeStyle = c.grid; ctx.lineWidth = 1; ctx.globalAlpha = .26;
      for (let x = 0; x <= W; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, 105); ctx.lineTo(x, 489); ctx.stroke();
      }
      for (let y = 105; y <= 489; y += 64) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(169,205,179,.10)'; ctx.lineWidth = 2;
      ctx.strokeRect(128, 104, 1024, 384);
      // Structural bays at both edges.
      for (const x of [0, 1184]) {
        const side = ctx.createLinearGradient(x, 0, x + 96, 0);
        side.addColorStop(0, '#07151b'); side.addColorStop(.45, '#1a2c2d'); side.addColorStop(1, '#0e2025');
        ctx.fillStyle = side; ctx.fillRect(x, 93, 96, 398);
        ctx.strokeStyle = '#263f3d'; ctx.lineWidth = 1; ctx.strokeRect(x + 15, 131, 65, 321);
        for (let y = 151; y < 447; y += 24) line(ctx, [[x + 23, y], [x + 72, y]], '#263d3b', 1);
        ctx.fillStyle = '#09151b'; ctx.fillRect(x + 37, 174, 19, 239);
        ctx.fillStyle = c.accent; ctx.globalAlpha = .5; ctx.fillRect(x + 43, 185, 4, 216); ctx.globalAlpha = 1;
      }
      // Wall markings remain deliberately quiet beneath the fighters.
      ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'italic 900 162px Arial, sans-serif'; ctx.fillStyle = 'rgba(171,211,182,.055)';
      ctx.fillText('KAGEN', 641, 277);
      ctx.strokeStyle = 'rgba(171,211,182,.09)'; ctx.lineWidth = 1; ctx.strokeText('KAGEN', 641, 277);
      ctx.font = '600 13px monospace'; ctx.fillStyle = '#71968a';
      ctx.fillText('T R A I N I N G   F A C I L I T Y', 641, 364);
      ctx.restore();
      line(ctx, [[474, 390], [605, 390]], '#416258', 1);
      line(ctx, [[675, 390], [806, 390]], '#416258', 1);
      line(ctx, [[640, 379], [640, 400]], c.accent, 1.5);
      line(ctx, [[630, 390], [650, 390]], c.accent, 1.5);
      ctx.save(); ctx.globalAlpha = .62;
      ctx.font = '700 15px monospace'; ctx.fillStyle = c.accent;
      const stageMark = stage && stage.id && stage.id !== 'training-grid' && stage.name ?
        String(stage.name).slice(0, 28).toUpperCase() : 'GRID / ZERO';
      ctx.fillText(stageMark, 149, 146);
      ctx.textAlign = 'right'; ctx.fillStyle = '#82a89a'; ctx.font = '12px monospace';
      ctx.fillText('SYSTEM READY', 1128, 145);
      ctx.restore();
      // Back wall light strip and the floor use the same vanishing point.
      ctx.fillStyle = '#09181c'; ctx.fillRect(0, 482, W, 12);
      ctx.fillStyle = '#34534b'; ctx.fillRect(95, 484, 1090, 2);
      ctx.fillStyle = c.accent; ctx.globalAlpha = .25; ctx.fillRect(129, 486, 1022, 1); ctx.globalAlpha = 1;
      ctx.fillStyle = c.floor; ctx.fillRect(0, 494, W, H - 494);
      const floorShade = ctx.createLinearGradient(0, 494, 0, H);
      floorShade.addColorStop(0, 'rgba(5,15,20,.05)'); floorShade.addColorStop(1, 'rgba(3,12,16,.65)');
      ctx.fillStyle = floorShade; ctx.fillRect(0, 494, W, H - 494);
      ctx.strokeStyle = c.grid; ctx.globalAlpha = .45; ctx.lineWidth = 1;
      for (let x = -2304; x <= 3584; x += 128) {
        ctx.beginPath(); ctx.moveTo(640 + (x - 640) * .18, 494); ctx.lineTo(x, H); ctx.stroke();
      }
      for (const y of [502, 514, 531, 555, 586, 626, 677]) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // Central measured sparring lane and position indicators.
      path(ctx, [[280, 545], [1000, 545], [1139, 650], [141, 650]], 'rgba(163,202,175,.022)', 'rgba(119,166,143,.17)', 1);
      line(ctx, [[640, 495], [640, 694]], 'rgba(183,219,190,.16)', 1);
      for (const x of [352, 928]) {
        ctx.strokeStyle = 'rgba(175,211,176,.25)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, GROUND + 5, 36, 9, 0, 0, TAU); ctx.stroke();
        line(ctx, [[x - 10, GROUND + 5], [x + 10, GROUND + 5]], 'rgba(175,211,176,.3)', 1);
      }
      ctx.font = '10px monospace'; ctx.fillStyle = '#608175';
      ctx.fillText('01', 292, 561); ctx.fillText('02', 970, 561);
      ctx.save(); ctx.textAlign = 'center'; ctx.font = '10px monospace'; ctx.fillStyle = '#527168';
      ctx.fillText('K A G E N   /   C O M B A T   S Y S T E M', 640, 685); ctx.restore();
      const vignette = ctx.createRadialGradient(640, 360, 260, 640, 360, 800);
      vignette.addColorStop(0, 'rgba(1,8,12,0)'); vignette.addColorStop(1, 'rgba(1,8,12,.42)');
      ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
    }

    drawFighter(ctx, f, time, opts) {
      const data = f.data || {}, c = data.colors || {};
      const primary = c.primary || '#c5f564';
      const elevation = Math.max(0, GROUND - (f.y || GROUND));
      const shadowScale = clamp(1 - elevation / 430, .4, 1);
      ctx.save(); ctx.globalAlpha = .46 * shadowScale;
      ellipse(ctx, f.x, GROUND + 7, 63 * shadowScale, 13 * shadowScale, '#020b10');
      ctx.globalAlpha = .18 * shadowScale;
      ellipse(ctx, f.x, GROUND + 7, 82 * shadowScale, 20 * shadowScale, '#020b10'); ctx.restore();
      if (f.state === 'super' && !opts.reducedMotion) {
        ctx.save(); ctx.globalAlpha = .12;
        const glow = ctx.createRadialGradient(f.x, f.y - 115, 5, f.x, f.y - 115, 180);
        glow.addColorStop(0, primary); glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow; ctx.fillRect(f.x - 180, f.y - 300, 360, 360); ctx.restore();
      }
      let modelDrawn = false;
      if (data.model && Kagen.Models && modelStatus(data) === 'ready') {
        ctx.save();
        try {
          // Models uses absolute arena coordinates and handles model rotation/facing.
          modelDrawn = Kagen.Models.draw(ctx, f, time) === true;
        } catch (error) {
          modelRenderErrors.set(data.id, { data: data.model.data, at: Date.now(), message: error && error.message || '3D rendering failed' });
        }
        ctx.restore();
      }
      ctx.save(); ctx.translate(f.x || 0, f.y || GROUND); ctx.scale(f.direction || 1, 1);
      if (f.state === 'hurt' && !opts.reducedMotion) ctx.translate(Math.sin(time * 70) * 1.5, 0);
      const draw = () => {
        if (data.model) {
          if (!modelDrawn) drawModelPlaceholder(ctx, data, { direction: f.direction });
          return;
        }
        if (!drawImportedFighter(ctx, f, time)) drawVectorFighter(ctx, f, time, opts.reducedMotion);
      };
      if (!data.model && f.state === 'heavy' && !opts.reducedMotion && (f.stateTime || 0) < .32) {
        ctx.save(); ctx.translate(-15, 0); ctx.globalAlpha = .12; draw(); ctx.restore();
      }
      draw();
      if (f.state === 'guard') {
        ctx.save(); ctx.strokeStyle = primary; ctx.globalAlpha = .4; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(47, f.crouching ? -80 : -119, 23, f.crouching ? 48 : 66, -.1, -1.5, 1.5); ctx.stroke(); ctx.restore();
      }
      if (['special', 'super'].includes(f.state) && (f.stateTime || 0) < .32) {
        const radius = f.state === 'super' ? 19 : 10;
        const glow = ctx.createRadialGradient(76, -130, 1, 76, -130, radius * 2.5);
        glow.addColorStop(0, '#f0ffdc'); glow.addColorStop(.22, primary); glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow; ctx.fillRect(76 - radius * 3, -130 - radius * 3, radius * 6, radius * 6);
      }
      ctx.restore();
      if (opts.showHitboxes) {
        ctx.save(); ctx.fillStyle = 'rgba(102,210,255,.08)'; ctx.strokeStyle = '#69d7ff'; ctx.lineWidth = 1.5;
        const h = (f.height || 208) * (f.crouching || f.state === 'crouch' ? .62 : 1), width = f.width || 64;
        ctx.fillRect(f.x - width / 2, f.y - h, width, h); ctx.strokeRect(f.x - width / 2, f.y - h, width, h);
        if (f.attack) {
          const a = f.attack, active = a.elapsed >= a.startup && a.elapsed < a.startup + a.active;
          if (active && ['light', 'heavy'].includes(a.kind)) {
            const reach = a.reach || 95, direction = a.direction || f.direction;
            const left = direction > 0 ? f.x + 12 : f.x - reach;
            ctx.fillStyle = 'rgba(255,126,114,.16)'; ctx.strokeStyle = '#ff8f7b';
            ctx.fillRect(left, f.y - (a.crouching ? 72 : 130) - 35, reach - 12, 70);
            ctx.strokeRect(left, f.y - (a.crouching ? 72 : 130) - 35, reach - 12, 70);
          }
        }
        ctx.restore();
      }
    }

    drawProjectile(ctx, p, time, reducedMotion, style) {
      style = style || {};
      if (!this.projectileBirths.has(p)) this.projectileBirths.set(p, time);
      const age = Math.max(0, time - this.projectileBirths.get(p));
      const r = (p.radius || 18) * clamp(style.scale || 1, .1, 5);
      const color = effectColor(style, p.color), dir = p.vx < 0 ? -1 : 1;
      const preset = style.preset || 'energy';
      const pulse = reducedMotion ? 0 : time;
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(dir, 1);
      effectGlow(ctx, color, r * 3.3, .4);
      // Custom image animations replace the procedural projectile itself.
      if (drawEffectSprite(ctx, style, (p.radius || 18) * 4.5, age, true)) { ctx.restore(); return; }
      if (preset === 'flame') {
        ctx.save(); ctx.globalAlpha = .78;
        for (let i = 0; i < 5; i++) {
          const dy = (i - 2) * r * .35;
          const flicker = Math.sin(pulse * 17 + i * 2.3) * r * .28;
          const tail = -r * (2.8 + (i % 2) * .8);
          path(ctx, [[r * .5, dy - r * .35], [-r * 1.4, dy - r * .5], [tail, dy + flicker],
            [-r * 1.9, dy + r * .18], [tail - r * .35, dy + r * .35], [-r * .2, dy + r * .55],
            [r * .95, dy + r * .1]], i % 2 ? '#ffce62' : color);
        }
        ctx.restore();
        ellipse(ctx, r * .1, 0, r, r * .76, color);
        path(ctx, [[r * 1.05, 0], [r * .45, -r * .54], [-r * .4, -r * .37], [-r * 1.5, -r * .06],
          [-r * .55, r * .1], [-r * 1.1, r * .48], [r * .3, r * .48]], '#ffe59a');
        ellipse(ctx, r * .45, 0, r * .38, r * .36, '#fffbe5');
        for (let i = 0; i < 5; i++) {
          const offset = ((pulse * 3 + i * .27) % 1) * r * 4;
          ellipse(ctx, -r - offset, (Math.sin(i * 4 + pulse * 4) * r), 2, 1.5, i % 2 ? '#ffe59a' : color);
        }
      } else if (preset === 'electric') {
        const tick = Math.floor(pulse * 24);
        ctx.save(); ctx.globalAlpha = .9;
        for (let branch = 0; branch < 4; branch++) {
          const sign = branch % 2 ? -1 : 1;
          const points = [];
          for (let j = 0; j < 6; j++) points.push([r * (1 - j * .85),
            sign * r * (.15 + branch * .22) + Math.sin(j * 5.13 + tick + branch) * r * .65]);
          line(ctx, points, color, 4); line(ctx, points, '#edffff', 1.2);
        }
        ctx.restore();
        const star = [];
        for (let i = 0; i < 14; i++) {
          const a = i * TAU / 14, radius = r * (i % 2 ? .55 : 1.25);
          star.push([Math.cos(a) * radius, Math.sin(a) * radius]);
        }
        path(ctx, star, color); ellipse(ctx, 0, 0, r * .66, r * .66, '#d5fbff');
        ellipse(ctx, r * .1, 0, r * .29, r * .29, '#ffffff');
      } else if (preset === 'slash') {
        ctx.save(); ctx.rotate(Math.sin(pulse * 9) * .1);
        ctx.fillStyle = color; ctx.globalAlpha = .88;
        ctx.beginPath(); ctx.moveTo(-r * .9, -r * 2.2);
        ctx.bezierCurveTo(r * 2.2, -r * 1.6, r * 2.2, r * .9, -r * 1.5, r * 2.2);
        ctx.bezierCurveTo(r * .7, r * .45, r * .6, -r * .8, -r * .9, -r * 2.2); ctx.fill();
        ctx.strokeStyle = '#f7f3ff'; ctx.lineWidth = Math.max(2, r * .1); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.moveTo(-r * .6, -r * 1.8);
        ctx.bezierCurveTo(r * 1.55, -r * 1.2, r * 1.6, r * .8, -r * 1, r * 1.8); ctx.stroke();
        ctx.globalAlpha = .5; ctx.strokeStyle = color; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath(); ctx.moveTo(-r * (2.8 + i * .5), -r * (.8 - i * .5));
          ctx.quadraticCurveTo(-r * .7, -r * (.5 - i * .4), r * .4, r * (.3 + i * .3)); ctx.stroke();
        }
        ctx.restore();
      } else {
        ctx.globalAlpha = .6;
        path(ctx, [[-r * 4.2, -r * .15], [-r * .7, -r * .8], [r * .6, 0],
          [-r * .7, r * .8], [-r * 3.3, r * .3], [-r * 2, 0]], color);
        ctx.globalAlpha = 1;
        ellipse(ctx, 0, 0, r * 1.1, r * .82, color);
        ellipse(ctx, r * .19, -r * .05, r * .7, r * .56, '#eaffeb');
        ellipse(ctx, r * .3, -r * .09, r * .34, r * .33, '#ffffff');
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 0, r * 1.45, r * 1.1, Math.sin(pulse * 19) * .22, -.9, .9); ctx.stroke();
      }
      if (p.type === 'super' || (p.radius || 18) > 28) {
        ctx.globalAlpha = .7; ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(-r * .15, 0, r * 1.75, r * 1.5, -.2, -1.1, 1.1); ctx.stroke();
        line(ctx, [[-r * 2.4, -r * .95], [-r * .5, -r * 1.2], [r, -r * .8]], '#f3ffef', 2);
        line(ctx, [[-r * 2.8, r * .7], [-r * .7, r * 1.15], [r * .9, r * .65]], color, 2);
      }
      ctx.restore();
    }

    drawEffect(ctx, effect, style) {
      style = style || {};
      const life = effect.life || .3, progress = clamp((effect.time || 0) / life, 0, 1);
      const color = effectColor(style, effect.color || '#d2ff85');
      const scale = clamp(style.scale || 1, .1, 5);
      const preset = style.preset || 'energy';
      ctx.save(); ctx.translate(effect.x, effect.y); ctx.globalAlpha = 1 - progress;
      if (effect.type === 'hit' && style.image) {
        effectGlow(ctx, color, 72 * scale, .25);
        ctx.globalAlpha = progress < .8 ? 1 : (1 - progress) * 5;
        if (drawEffectSprite(ctx, style, 112, effect.time || 0, false)) { ctx.restore(); return; }
      }
      ctx.scale(scale, scale);
      if (effect.type === 'hit' || effect.type === 'block') {
        const blocked = effect.type === 'block', size = (blocked ? 30 : 43) * (.55 + progress);
        effectGlow(ctx, blocked ? '#a7e0e8' : color, size * 2.5, .3);
        ctx.strokeStyle = blocked ? '#a7e0e8' : color; ctx.lineWidth = blocked ? 3 : 2;
        ctx.beginPath(); ctx.arc(0, 0, size, 0, TAU); ctx.stroke();
        if (blocked) {
          ctx.globalAlpha *= .35; ellipse(ctx, 0, 0, size * .88, size * .88, '#b7e8f6');
        } else if (preset === 'flame') {
          for (let i = 0; i < 8; i++) {
            ctx.save(); ctx.rotate(i * TAU / 8 + .25);
            path(ctx, [[size * .1, -5], [size * .55, -size * .32], [size * 1.6, -size * .2],
              [size * .8, size * .14], [size * 1.4, size * .32], [size * .34, size * .35]], i % 2 ? '#ffd27b' : color);
            ctx.restore();
          }
          ellipse(ctx, 0, 0, size * .48, size * .42, '#fff1bd');
        } else if (preset === 'electric') {
          for (let i = 0; i < 7; i++) {
            ctx.save(); ctx.rotate(i * TAU / 7);
            const points = [[2, 0], [size * .4, -size * .23], [size * .8, size * .1],
              [size * 1.15, -size * .25], [size * 1.8, size * .1]];
            line(ctx, points, color, 4); line(ctx, points, '#e9feff', 1.3); ctx.restore();
          }
          ellipse(ctx, 0, 0, size * .23, size * .23, '#ffffff');
        } else if (preset === 'slash') {
          ctx.save(); ctx.rotate(-.65);
          for (let i = 0; i < 3; i++) {
            const x = (i - 1) * size * .35;
            ctx.strokeStyle = i === 1 ? '#fff7ff' : color; ctx.lineWidth = i === 1 ? 5 : 3;
            ctx.beginPath(); ctx.moveTo(x - size * .55, -size * 1.7);
            ctx.quadraticCurveTo(x + size * .6, 0, x - size * .4, size * 1.7); ctx.stroke();
          }
          ctx.restore();
        } else {
          for (let i = 0; i < 8; i++) {
            const angle = i * TAU / 8 + .3;
            const r1 = size * .22, r2 = size * (i % 2 ? .9 : 1.7);
            const ax = Math.cos(angle), ay = Math.sin(angle);
            path(ctx, [[ax * r1 - ay * 3, ay * r1 + ax * 3], [ax * r2, ay * r2],
              [ax * r1 + ay * 3, ay * r1 - ax * 3]], i % 2 ? '#f5ffcf' : color);
          }
          ellipse(ctx, 0, 0, size * .22, size * .22, '#fffbd4');
        }
      } else if (effect.type === 'dust') {
        ctx.globalAlpha *= .25;
        for (let i = 0; i < 5; i++) ellipse(ctx, (i - 2) * (9 + progress * 25), -4 - Math.sin(i + 1) * 8 - progress * 12,
          12 + progress * 11, 5 + progress * 6, '#b8c6a3');
      } else if (effect.type === 'super') {
        ctx.strokeStyle = color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, 20 + progress * 190, 0, TAU); ctx.stroke();
        ctx.globalAlpha *= .2; ctx.lineWidth = 15;
        ctx.beginPath(); ctx.arc(0, 0, 27 + progress * 190, 0, TAU); ctx.stroke();
      } else if (effect.type === 'launch') {
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 0, 8 + progress * 24, 18 + progress * 39, 0, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }

    render(engine, opts) {
      opts = opts || {};
      const now = typeof performance !== 'undefined' ? performance.now() * .001 : Date.now() * .001;
      if (!this.lastTime) this.lastTime = now;
      if (!opts.paused) this.clock += clamp(now - this.lastTime, 0, .05);
      this.lastTime = now;
      const time = this.clock, ctx = this.ctx;
      ctx.save();
      this.drawStage(ctx, engine.stage || engine.config && engine.config.stage || {}, time, opts.reducedMotion);
      if (engine.hitstop > 0 && !opts.reducedMotion) {
        const shake = Math.sin(time * 160) * 2.5;
        ctx.translate(shake, Math.cos(time * 135) * 1.3);
      }
      const fighters = engine.fighters || [];
      const ordered = fighters.slice().sort((a, b) => (a.y || 0) - (b.y || 0));
      for (const fighter of ordered) this.drawFighter(ctx, fighter, time, opts);
      for (const projectile of engine.projectiles || []) {
        const owner = fighters[projectile.owner];
        const styles = owner && owner.data && owner.data.effects || {};
        this.drawProjectile(ctx, projectile, time, opts.reducedMotion, projectile.type === 'super' ? styles.super : styles.special);
      }
      for (const effect of engine.effects || []) {
        const ownerIndex = Number.isInteger(effect.owner) ? effect.owner : Number.isInteger(effect.actor) ? effect.actor :
          engine.lastHit && Number.isInteger(engine.lastHit.actor) ? engine.lastHit.actor : -1;
        const owner = fighters[ownerIndex];
        const styles = owner && owner.data && owner.data.effects || {};
        const style = effect.type === 'hit' ? styles.hit : effect.type === 'super' ? styles.super : effect.type === 'launch' ? styles.special : undefined;
        this.drawEffect(ctx, effect, style);
      }
      ctx.restore();
      this.drawCount++;
    }

    renderPortrait(canvas, character, options) {
      return Renderer.renderPortrait(canvas, character, options);
    }

    static renderPortrait(canvas, character, options) {
      const opts = options || {}, ctx = canvas.getContext('2d');
      const w = canvas.width, h = canvas.height, colors = character.colors || {};
      const primary = colors.primary || '#c5f564';
      const previousLoad = portraitLoads.get(canvas);
      if (previousLoad && (previousLoad.id !== character.id || !character.model || previousLoad.data !== character.model.data)) portraitLoads.delete(canvas);
      ctx.save(); ctx.clearRect(0, 0, w, h);
      if (opts.background !== false) {
        const bg = ctx.createLinearGradient(0, h, w, 0);
        bg.addColorStop(0, '#14282d'); bg.addColorStop(1, '#243c3c'); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
        ctx.save(); ctx.globalAlpha = .18; ctx.fillStyle = primary;
        path(ctx, [[w * .5, 0], [w, 0], [w * .5, h], [0, h]], primary); ctx.restore();
        ctx.strokeStyle = 'rgba(159,193,170,.12)'; ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 22) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
        for (let y = 0; y < h; y += 22) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      }
      let modelDrawn = false;
      if (character.model && Kagen.Models && modelStatus(character) === 'ready' && typeof Kagen.Models.drawPortrait === 'function') {
        ctx.save();
        try { modelDrawn = Kagen.Models.drawPortrait(ctx, character, w, h) === true; }
        catch (error) { modelRenderErrors.set(character.id, { data: character.model.data, at: Date.now(), message: error && error.message || '3D rendering failed' }); }
        ctx.restore();
      }
      if (!modelDrawn) {
        const scale = opts.fullBody ? Math.min(w / 140, h / 235) : Math.min(w / 95, h / 125);
        ctx.save(); ctx.translate(w * .48, opts.fullBody ? h * .95 : h + 95 * scale);
        ctx.scale(scale * (opts.direction || 1), scale);
        const f = { data: character, x: 0, y: GROUND, direction: 1, state: 'idle', stateTime: 0 };
        if (character.model) drawModelPlaceholder(ctx, character, { portrait: true });
        else if (!drawImportedFighter(ctx, f, 0)) drawVectorFighter(ctx, f, 0, true);
        ctx.restore();
      }
      if (character.model && !modelDrawn) {
        const status = modelStatus(character);
        ctx.fillStyle = status === 'error' ? '#efb8a4' : '#c5d7d4';
        ctx.font = '600 ' + Math.max(10, Math.min(13, w / 8)) + 'px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(status === 'error' ? '3D 読込エラー' : status === 'ready' ? 'GLB / 3Dモデル' : Kagen.Models ? 'GLB / 読込中' : '3D 未読み込み', w / 2, h - 7);
      }
      ctx.restore();
      if (character.model && Kagen.Models && ['unloaded', 'loading'].includes(modelStatus(character)) && typeof Kagen.Models.loadCharacter === 'function') {
        // A roster portrait can start loading its real model. Each canvas only subscribes once per character.
        const old = portraitLoads.get(canvas);
        if (!old || old.id !== character.id || old.data !== character.model.data) {
          const request = { id: character.id, data: character.model.data };
          portraitLoads.set(canvas, request);
          Promise.resolve().then(() => Kagen.Models.loadCharacter(character)).catch(() => {}).then(() => {
            if (portraitLoads.get(canvas) === request) Renderer.renderPortrait(canvas, character, options);
          });
        }
      }
      const src = character.sprites && character.sprites.image || character.visual && character.visual.image;
      if (src) {
        const img = imageCache.get(src);
        if (img && !img.complete) img.addEventListener('load', () => Renderer.renderPortrait(canvas, character, options), { once: true });
      }
      return canvas;
    }
  }

  Kagen.Renderer = Renderer;
  if (typeof module !== 'undefined' && module.exports) module.exports = { Renderer };
})(typeof window !== 'undefined' ? window : globalThis);
