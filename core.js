/*!
 * RetroCrunch core image-processing engine (pure ES6, no DOM dependencies).
 * Pipeline: adjust -> resize -> color crunch (bit depth / palette + dither) -> alpha cutout -> upscale back
 *           + tangent-space normal map generation.
 * The same algorithms are implemented in C# in the Unity Editor package (RetroCrunchCore.cs).
 * Copyright (c) 2026 Zhang Jun Wen
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- palettes
  function hexPal(str) {
    return str.trim().split(/\s+/).map(function (h) {
      h = h.replace('#', '');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    });
  }
  function grayPal(n) {
    var out = [];
    for (var i = 0; i < n; i++) { var v = Math.round(i * 255 / (n - 1)); out.push([v, v, v]); }
    return out;
  }

  var PALETTES = {
    'psx-horror': { name: 'PSX Horror', colors: hexPal('0b0a0d 16141a 211c22 2c2326 3a2a28 4a332c 5c3d31 6e4a38 835a42 9a6d50 3d3a36 565049 706860 8c837a a89e92 1d2220 293330 374641 4a5a50 22303a 314552 455c68 5e1418 842020 a8302c 6b5a2a 8f7a38 0f0f12 2a1f2e c9bba6 d8cfc0') },
    'psx-jungle': { name: 'PSX Jungle', colors: hexPal('0d140b 16210f 1f3014 2a401a 385222 486628 5c7c30 74943c 90aa4c 24301c 3a4a28 56663a 1c2420 2e3c34 46584a 4a3a22 66502e 866a3c a8884e c4a868 5a4a3a 7a6850 9c8a6c 2a2018 3c3024 b8c89a d8d0a8 6c8a78 88a890 10202a e0e4c8 404830') },
    'handheld-green-4': { name: 'Handheld 4-Color Green', colors: hexPal('0f380f 306230 8bac0f 9bbc0f') },
    'fantasy-16': { name: 'Fantasy 16-Color', colors: hexPal('000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa') },
    'warm-16': { name: 'Warm 16-Color', colors: hexPal('1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57') },
    'console8-54': { name: '8-Bit Console 54', colors: hexPal('7c7c7c 0000fc 0000bc 4428bc 940084 a80020 a81000 881400 503000 007800 006800 005800 004058 000000 bcbcbc 0078f8 0058f8 6844fc d800cc e40058 f83800 e45c10 ac7c00 00b800 00a800 00a844 008888 f8f8f8 3cbcfc 6888fc 9878f8 f878f8 f85898 f87858 fca044 f8b800 b8f818 58d854 58f898 00e8d8 787878 fcf0d8 fce4b0 fcd8a8 f8c0b0 f8b8e8 c8b8f8 b8c8f8 a8d8f0 a8f0e0 b8f0b8 d8f0a8 f8f0a8 f8d8a8') },
    'pixel-32': { name: 'Pixel 32-Color', colors: hexPal('be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633 e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e 124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466 262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569') },
    'retro-mc-16': { name: 'Retro 4-Color Magenta/Cyan', colors: hexPal('000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff') },
    'gray4': { name: 'Grayscale 4', colors: grayPal(4) },
    'gray8': { name: 'Grayscale 8', colors: grayPal(8) },
    'gray16': { name: 'Grayscale 16', colors: grayPal(16) }
  };
  // fix accidental space in a PSX Horror hex entry if present
  PALETTES['psx-horror'].colors = PALETTES['psx-horror'].colors.filter(function (c) { return c.every(function (v) { return !isNaN(v); }); });

  // ---------------------------------------------------------------- defaults
  function defaultSettings() {
    return {
      resizeMode: 'none',        // none | factor | max
      factor: 2,                 // 1,2,4,8
      maxSize: 128,              // 32..512
      filter: 'box',             // nearest | box | bilinear
      upscaleBack: false,
      alphaCutout: false,
      alphaThreshold: 128,
      brightness: 0,             // -100..100
      contrast: 0,               // -100..100
      saturation: 0,             // -100..100
      sharpen: 0,                // 0..100
      colorMode: 'none',         // none | bitdepth | preset | auto | custom
      bitDepth: 15,              // 24,15,12,9,6
      presetPalette: 'fantasy-16',
      autoMethod: 'median',      // median | kmeans
      autoColors: 16,
      customPalette: [],         // [[r,g,b],...]
      dither: 'none',            // none | bayer2 | bayer4 | bayer8 | floyd | atkinson | sierra
      ditherStrength: 100,       // 0..100
      generateNormal: true,
      normalKernel: 'sobel',     // sobel | scharr | prewitt
      normalStrength: 2.0,
      edgeBevel: 2.0,
      blurRadius: 1,
      invertX: false,
      invertY: false,
      alphaMaskNormal: true,
      exportNormal: true
    };
  }

  var STYLE_PRESETS = [
    { name: 'PSX-Style 1998 (128px RGB555 + Bayer 4x4)', settings: { resizeMode: 'max', maxSize: 128, filter: 'box', colorMode: 'bitdepth', bitDepth: 15, dither: 'bayer4', ditherStrength: 60, contrast: 8, generateNormal: true, normalStrength: 2 } },
    { name: 'PSX-Style Fog (64px 32-col)', settings: { resizeMode: 'max', maxSize: 64, filter: 'box', colorMode: 'auto', autoMethod: 'median', autoColors: 32, dither: 'floyd', ditherStrength: 70, saturation: -25, brightness: -6, generateNormal: true, normalStrength: 1.5, blurRadius: 1 } },
    { name: 'Handheld 4-Color Green', settings: { resizeMode: 'max', maxSize: 128, filter: 'box', colorMode: 'preset', presetPalette: 'handheld-green-4', dither: 'bayer4', ditherStrength: 80, generateNormal: false } },
    { name: 'Fantasy 16-Color Sprite', settings: { resizeMode: 'max', maxSize: 128, filter: 'nearest', colorMode: 'preset', presetPalette: 'fantasy-16', dither: 'bayer2', ditherStrength: 40, alphaCutout: true, alphaThreshold: 128, generateNormal: true, edgeBevel: 3 } },
    { name: '16-Bit Console Look', settings: { resizeMode: 'factor', factor: 2, filter: 'box', colorMode: 'auto', autoMethod: 'median', autoColors: 16, dither: 'sierra', ditherStrength: 50, upscaleBack: false, generateNormal: true } },
    { name: 'Crispy Pixel Normal Map', settings: { resizeMode: 'none', colorMode: 'none', dither: 'none', alphaCutout: true, alphaThreshold: 96, generateNormal: true, normalKernel: 'scharr', normalStrength: 3, edgeBevel: 4, blurRadius: 1, alphaMaskNormal: true, exportNormal: true } }
  ];

  // ---------------------------------------------------------------- helpers
  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
  function cloneImage(img) { return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }; }
  function makeImage(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }

  // ---------------------------------------------------------------- adjust
  function adjust(img, s) {
    var b = s.brightness || 0, c = s.contrast || 0, sat = s.saturation || 0, sh = s.sharpen || 0;
    if (!b && !c && !sat && !sh) return img;
    var out = cloneImage(img);
    var d = out.data;
    var cf = (259 * (c * 2.55 + 255)) / (255 * (259 - c * 2.55));
    var sf = 1 + sat / 100;
    var bo = b * 2.55;
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i], g = d[i + 1], bl = d[i + 2];
      r = cf * (r - 128) + 128 + bo;
      g = cf * (g - 128) + 128 + bo;
      bl = cf * (bl - 128) + 128 + bo;
      if (sat) {
        var l = 0.299 * r + 0.587 * g + 0.114 * bl;
        r = l + (r - l) * sf; g = l + (g - l) * sf; bl = l + (bl - l) * sf;
      }
      d[i] = clamp255(r); d[i + 1] = clamp255(g); d[i + 2] = clamp255(bl);
    }
    if (sh > 0) {
      var src = new Float32Array(d);
      var w = out.width, h = out.height, amt = sh / 100 * 1.5;
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var idx = (y * w + x) * 4;
        if (d[idx + 3] === 0) continue;
        for (var ch = 0; ch < 3; ch++) {
          var sum = 0, cnt = 0;
          for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
            var xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            sum += src[(yy * w + xx) * 4 + ch]; cnt++;
          }
          var v = src[idx + ch];
          d[idx + ch] = clamp255(v + amt * (v - sum / cnt) * 3);
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- resize
  function resize(img, nw, nh, filter) {
    nw = Math.max(1, nw | 0); nh = Math.max(1, nh | 0);
    if (nw === img.width && nh === img.height) return cloneImage(img);
    var out = makeImage(nw, nh);
    var sw = img.width, sh = img.height, sd = img.data, od = out.data;
    var sx = sw / nw, sy = sh / nh;
    for (var y = 0; y < nh; y++) for (var x = 0; x < nw; x++) {
      var o = (y * nw + x) * 4;
      if (filter === 'nearest') {
        var px = Math.min(sw - 1, Math.floor((x + 0.5) * sx));
        var py = Math.min(sh - 1, Math.floor((y + 0.5) * sy));
        var si = (py * sw + px) * 4;
        od[o] = sd[si]; od[o + 1] = sd[si + 1]; od[o + 2] = sd[si + 2]; od[o + 3] = sd[si + 3];
      } else if (filter === 'bilinear') {
        var fx = (x + 0.5) * sx - 0.5, fy = (y + 0.5) * sy - 0.5;
        var x0 = Math.floor(fx), y0 = Math.floor(fy);
        var tx = fx - x0, ty = fy - y0;
        var x1 = Math.min(sw - 1, Math.max(0, x0 + 1)), y1 = Math.min(sh - 1, Math.max(0, y0 + 1));
        x0 = Math.min(sw - 1, Math.max(0, x0)); y0 = Math.min(sh - 1, Math.max(0, y0));
        var acc = [0, 0, 0, 0];
        var wts = [[x0, y0, (1 - tx) * (1 - ty)], [x1, y0, tx * (1 - ty)], [x0, y1, (1 - tx) * ty], [x1, y1, tx * ty]];
        var aSum = 0;
        for (var k = 0; k < 4; k++) {
          var j = (wts[k][1] * sw + wts[k][0]) * 4, wt = wts[k][2];
          var a = sd[j + 3] / 255;
          acc[0] += sd[j] * a * wt; acc[1] += sd[j + 1] * a * wt; acc[2] += sd[j + 2] * a * wt;
          aSum += sd[j + 3] * wt;
        }
        var aw = (wts[0][2] * (sd[(y0 * sw + x0) * 4 + 3]) + wts[1][2] * sd[(y0 * sw + x1) * 4 + 3] + wts[2][2] * sd[(y1 * sw + x0) * 4 + 3] + wts[3][2] * sd[(y1 * sw + x1) * 4 + 3]) / 255;
        if (aw > 0) { od[o] = acc[0] / aw; od[o + 1] = acc[1] / aw; od[o + 2] = acc[2] / aw; }
        od[o + 3] = aSum;
      } else { // box
        var bx0 = x * sx, bx1 = (x + 1) * sx, by0 = y * sy, by1 = (y + 1) * sy;
        var ix0 = Math.floor(bx0), ix1 = Math.min(sw, Math.ceil(bx1)), iy0 = Math.floor(by0), iy1 = Math.min(sh, Math.ceil(by1));
        var r = 0, g = 0, b = 0, aa = 0, wsum = 0;
        for (var yy = iy0; yy < iy1; yy++) {
          var wy = Math.min(by1, yy + 1) - Math.max(by0, yy);
          for (var xx = ix0; xx < ix1; xx++) {
            var wx = Math.min(bx1, xx + 1) - Math.max(bx0, xx);
            var ww = wx * wy;
            var q = (yy * sw + xx) * 4;
            var al = sd[q + 3] / 255;
            r += sd[q] * al * ww; g += sd[q + 1] * al * ww; b += sd[q + 2] * al * ww;
            aa += sd[q + 3] * ww; wsum += ww;
          }
        }
        var alphaAvg = wsum ? aa / wsum : 0;
        var colorW = wsum ? aa / 255 : 0;
        if (colorW > 0) { od[o] = r / colorW; od[o + 1] = g / colorW; od[o + 2] = b / colorW; }
        od[o + 3] = alphaAvg;
      }
    }
    return out;
  }

  function targetSize(img, s) {
    var w = img.width, h = img.height;
    if (s.resizeMode === 'factor') {
      var f = Math.max(1, s.factor | 0);
      return [Math.max(1, Math.round(w / f)), Math.max(1, Math.round(h / f))];
    }
    if (s.resizeMode === 'max') {
      var m = Math.max(w, h);
      if (m <= s.maxSize) return [w, h];
      var sc = s.maxSize / m;
      return [Math.max(1, Math.round(w * sc)), Math.max(1, Math.round(h * sc))];
    }
    return [w, h];
  }

  // ---------------------------------------------------------------- palette extraction
  function collectColors(img) {
    var map = new Map();
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue;
      var key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      map.set(key, (map.get(key) || 0) + 1);
    }
    var arr = [];
    map.forEach(function (cnt, key) { arr.push({ r: key >> 16, g: (key >> 8) & 255, b: key & 255, n: cnt }); });
    arr.sort(function (a, b) { return ((a.r << 16) | (a.g << 8) | a.b) - ((b.r << 16) | (b.g << 8) | b.b); });
    return arr;
  }

  function medianCut(img, n) {
    var colors = collectColors(img);
    if (colors.length === 0) return [[0, 0, 0]];
    if (colors.length <= n) return colors.map(function (c) { return [c.r, c.g, c.b]; });
    var boxes = [colors];
    function range(box) {
      var mn = [255, 255, 255], mx = [0, 0, 0];
      for (var i = 0; i < box.length; i++) {
        var c = box[i];
        mn[0] = Math.min(mn[0], c.r); mx[0] = Math.max(mx[0], c.r);
        mn[1] = Math.min(mn[1], c.g); mx[1] = Math.max(mx[1], c.g);
        mn[2] = Math.min(mn[2], c.b); mx[2] = Math.max(mx[2], c.b);
      }
      var rr = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
      var ch = 0;
      if (rr[1] > rr[ch]) ch = 1;
      if (rr[2] > rr[ch]) ch = 2;
      return { ch: ch, range: rr[ch] };
    }
    while (boxes.length < n) {
      var best = -1, bestScore = -1, bestCh = 0;
      for (var bi = 0; bi < boxes.length; bi++) {
        if (boxes[bi].length < 2) continue;
        var rg = range(boxes[bi]);
        var pop = 0; for (var t = 0; t < boxes[bi].length; t++) pop += boxes[bi][t].n;
        var score = (rg.range + 1) * Math.sqrt(pop);
        if (score > bestScore) { bestScore = score; best = bi; bestCh = rg.ch; }
      }
      if (best < 0) break;
      var box = boxes[best];
      var key = ['r', 'g', 'b'][bestCh];
      box.sort(function (a, b) { return a[key] - b[key] || a.r - b.r || a.g - b.g || a.b - b.b; });
      var total = 0; for (var q = 0; q < box.length; q++) total += box[q].n;
      var accN = 0, split = 0;
      for (var s2 = 0; s2 < box.length - 1; s2++) { accN += box[s2].n; split = s2 + 1; if (accN * 2 >= total) break; }
      if (split <= 0) split = 1;
      if (split >= box.length) split = box.length - 1;
      boxes.splice(best, 1, box.slice(0, split), box.slice(split));
    }
    return boxes.map(function (bx) {
      var r = 0, g = 0, b = 0, nn = 0;
      for (var i = 0; i < bx.length; i++) { r += bx[i].r * bx[i].n; g += bx[i].g * bx[i].n; b += bx[i].b * bx[i].n; nn += bx[i].n; }
      return [Math.round(r / nn), Math.round(g / nn), Math.round(b / nn)];
    });
  }

  function kmeans(img, n) {
    var colors = collectColors(img);
    if (colors.length === 0) return [[0, 0, 0]];
    if (colors.length <= n) return colors.map(function (c) { return [c.r, c.g, c.b]; });
    var cent = medianCut(img, n).map(function (c) { return [c[0], c[1], c[2]]; });
    var assign = new Int32Array(colors.length);
    for (var it = 0; it < 16; it++) {
      var changed = false;
      for (var i = 0; i < colors.length; i++) {
        var c = colors[i], bestK = 0, bestD = Infinity;
        for (var k = 0; k < cent.length; k++) {
          var dr = c.r - cent[k][0], dg = c.g - cent[k][1], db = c.b - cent[k][2];
          var dd = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
          if (dd < bestD) { bestD = dd; bestK = k; }
        }
        if (assign[i] !== bestK) { assign[i] = bestK; changed = true; }
      }
      var sums = cent.map(function () { return [0, 0, 0, 0]; });
      for (var j = 0; j < colors.length; j++) {
        var s = sums[assign[j]], cc = colors[j];
        s[0] += cc.r * cc.n; s[1] += cc.g * cc.n; s[2] += cc.b * cc.n; s[3] += cc.n;
      }
      for (var m = 0; m < cent.length; m++) if (sums[m][3] > 0) cent[m] = [sums[m][0] / sums[m][3], sums[m][1] / sums[m][3], sums[m][2] / sums[m][3]];
      if (!changed && it > 0) break;
    }
    return cent.map(function (c) { return [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])]; });
  }

  function bitDepthPalette(bits) {
    // bits = total bits (15,12,9,6) -> per channel bits/3
    var pc = bits / 3, levels = (1 << pc) - 1, out = [];
    for (var i = 0; i <= levels; i++) out.push(Math.round(i * 255 / levels));
    return out;
  }

  // ---------------------------------------------------------------- dithering
  var BAYER2 = [[0, 2], [3, 1]];
  var BAYER4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  var BAYER8 = [
    [0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]];

  function nearestPalette(pal, r, g, b) {
    var best = 0, bd = Infinity;
    for (var k = 0; k < pal.length; k++) {
      var dr = r - pal[k][0], dg = g - pal[k][1], db = b - pal[k][2];
      var d = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  function paletteSpread(pal) {
    if (pal.length < 2) return 0;
    var sum = 0;
    for (var i = 0; i < pal.length; i++) {
      var bd = Infinity;
      for (var j = 0; j < pal.length; j++) if (i !== j) {
        var dr = pal[i][0] - pal[j][0], dg = pal[i][1] - pal[j][1], db = pal[i][2] - pal[j][2];
        bd = Math.min(bd, Math.sqrt(dr * dr + dg * dg + db * db));
      }
      sum += bd;
    }
    return sum / pal.length;
  }

  /**
   * Quantize image colors.
   * mode: 'bitdepth' uses per-channel levels; otherwise nearest palette color.
   */
  function quantize(img, opts) {
    var out = cloneImage(img);
    var d = out.data, w = out.width, h = out.height;
    var method = opts.dither || 'none';
    var strength = Math.max(0, Math.min(100, opts.strength == null ? 100 : opts.strength)) / 100;
    var levels = null, pal = null, spread;
    if (opts.levels) {
      levels = opts.levels;
      spread = 255 / Math.max(1, levels.length - 1);
    } else {
      pal = opts.palette && opts.palette.length ? opts.palette : [[0, 0, 0], [255, 255, 255]];
      spread = paletteSpread(pal);
    }
    function snapChannel(v) {
      var best = 0, bd = Infinity;
      for (var i = 0; i < levels.length; i++) { var dd = Math.abs(v - levels[i]); if (dd < bd) { bd = dd; best = i; } }
      return levels[best];
    }
    function mapColor(r, g, b) {
      if (levels) return [snapChannel(clamp255(r)), snapChannel(clamp255(g)), snapChannel(clamp255(b))];
      return pal[nearestPalette(pal, clamp255(r), clamp255(g), clamp255(b))];
    }

    if (method === 'none' || strength === 0) {
      for (var i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        var c = mapColor(d[i], d[i + 1], d[i + 2]);
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      }
      return out;
    }

    if (method === 'bayer2' || method === 'bayer4' || method === 'bayer8') {
      var m = method === 'bayer2' ? BAYER2 : method === 'bayer4' ? BAYER4 : BAYER8;
      var n = m.length, nn = n * n;
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var o = (y * w + x) * 4;
        if (d[o + 3] === 0) continue;
        var t = ((m[y % n][x % n] + 0.5) / nn - 0.5) * spread * strength;
        var c2 = mapColor(d[o] + t, d[o + 1] + t, d[o + 2] + t);
        d[o] = c2[0]; d[o + 1] = c2[1]; d[o + 2] = c2[2];
      }
      return out;
    }

    // error diffusion
    var kernels = {
      floyd: { div: 16, taps: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] },
      atkinson: { div: 8, taps: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]] },
      sierra: { div: 4, taps: [[1, 0, 2], [-1, 1, 1], [0, 1, 1]] }
    };
    var ker = kernels[method] || kernels.floyd;
    var buf = new Float32Array(w * h * 3);
    for (var p = 0, q = 0; p < d.length; p += 4, q += 3) { buf[q] = d[p]; buf[q + 1] = d[p + 1]; buf[q + 2] = d[p + 2]; }
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
      var oi = (yy * w + xx) * 4;
      if (d[oi + 3] === 0) continue;
      var bi = (yy * w + xx) * 3;
      var old = [buf[bi], buf[bi + 1], buf[bi + 2]];
      var nc = mapColor(old[0], old[1], old[2]);
      d[oi] = nc[0]; d[oi + 1] = nc[1]; d[oi + 2] = nc[2];
      for (var chn = 0; chn < 3; chn++) {
        var err = (old[chn] - nc[chn]) * strength;
        for (var tp = 0; tp < ker.taps.length; tp++) {
          var nx = xx + ker.taps[tp][0], ny = yy + ker.taps[tp][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (d[(ny * w + nx) * 4 + 3] === 0) continue;
          buf[(ny * w + nx) * 3 + chn] += err * ker.taps[tp][2] / ker.div;
        }
      }
    }
    return out;
  }

  function alphaCutout(img, threshold) {
    var d = img.data;
    for (var i = 3; i < d.length; i += 4) d[i] = d[i] >= threshold ? 255 : 0;
    return img;
  }

  function resolvePalette(img, s) {
    if (s.colorMode === 'preset') return (PALETTES[s.presetPalette] || PALETTES['fantasy-16']).colors;
    if (s.colorMode === 'custom') return (s.customPalette && s.customPalette.length) ? s.customPalette : [[0, 0, 0], [255, 255, 255]];
    if (s.colorMode === 'auto') {
      var n = Math.max(2, Math.min(256, s.autoColors | 0));
      return s.autoMethod === 'kmeans' ? kmeans(img, n) : medianCut(img, n);
    }
    return null;
  }

  /** Full retro pipeline. Returns { image, palette, lowRes:{w,h} } */
  function process(src, s) {
    s = Object.assign(defaultSettings(), s || {});
    var img = adjust(src, s);
    var ts = targetSize(img, s);
    img = resize(img, ts[0], ts[1], s.filter);
    var pal = null;
    if (s.colorMode === 'bitdepth') {
      if (s.bitDepth < 24) img = quantize(img, { levels: bitDepthPalette(s.bitDepth), dither: s.dither, strength: s.ditherStrength });
    } else if (s.colorMode !== 'none') {
      pal = resolvePalette(img, s);
      img = quantize(img, { palette: pal, dither: s.dither, strength: s.ditherStrength });
    }
    if (s.alphaCutout) alphaCutout(img, s.alphaThreshold);
    var low = { w: img.width, h: img.height };
    if (s.upscaleBack && (img.width !== src.width || img.height !== src.height)) {
      img = resize(img, src.width, src.height, 'nearest');
    }
    return { image: img, palette: pal, lowRes: low };
  }

  // ---------------------------------------------------------------- normal map
  var KERNELS = {
    sobel: { x: [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], div: 8 },
    scharr: { x: [[-3, 0, 3], [-10, 0, 10], [-3, 0, 3]], div: 32 },
    prewitt: { x: [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]], div: 6 }
  };

  function boxBlur(h, w, hh, radius) {
    radius = radius | 0;
    if (radius <= 0) return h;
    var tmp = new Float32Array(w * hh), out = new Float32Array(w * hh);
    for (var y = 0; y < hh; y++) for (var x = 0; x < w; x++) {
      var sum = 0, cnt = 0;
      for (var k = -radius; k <= radius; k++) { var xx = x + k; if (xx < 0 || xx >= w) continue; sum += h[y * w + xx]; cnt++; }
      tmp[y * w + x] = sum / cnt;
    }
    for (var y2 = 0; y2 < hh; y2++) for (var x2 = 0; x2 < w; x2++) {
      var s2 = 0, c2 = 0;
      for (var k2 = -radius; k2 <= radius; k2++) { var yy = y2 + k2; if (yy < 0 || yy >= hh) continue; s2 += tmp[yy * w + x2]; c2++; }
      out[y2 * w + x2] = s2 / c2;
    }
    return out;
  }

  /** Generate tangent-space normal map (OpenGL +Y / Unity convention). */
  function normalMap(img, s) {
    s = Object.assign(defaultSettings(), s || {});
    var w = img.width, h = img.height, d = img.data;
    var height = new Float32Array(w * h);
    var alphaH = new Float32Array(w * h);
    for (var i = 0, p = 0; i < d.length; i += 4, p++) {
      var a = d[i + 3] / 255;
      var lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      alphaH[p] = a;
      height[p] = lum * a; // transparent pixels sink to 0 so edges form a slope
    }
    var bevel = s.edgeBevel || 0;
    if (bevel > 0) {
      var ab = boxBlur(alphaH, w, h, Math.max(1, s.blurRadius | 0));
      for (var q = 0; q < height.length; q++) height[q] += bevel * 0.5 * ab[q];
    }
    height = boxBlur(height, w, h, s.blurRadius | 0);
    var ker = KERNELS[s.normalKernel] || KERNELS.sobel;
    var kx = ker.x;
    var out = makeImage(w, h);
    var od = out.data;
    var strength = s.normalStrength == null ? 2 : s.normalStrength;
    function H(x, y) { x = x < 0 ? 0 : x >= w ? w - 1 : x; y = y < 0 ? 0 : y >= h ? h - 1 : y; return height[y * w + x]; }
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var gx = 0, gy = 0;
      for (var ky = -1; ky <= 1; ky++) for (var kxx = -1; kxx <= 1; kxx++) {
        var hv = H(x + kxx, y + ky);
        gx += kx[ky + 1][kxx + 1] * hv;
        gy += kx[kxx + 1][ky + 1] * hv;
      }
      gx /= ker.div; gy /= ker.div;
      // image y grows downward; tangent +Y is up => ny = +gy
      var nx = -gx * strength, ny = gy * strength, nz = 1;
      if (s.invertX) nx = -nx;
      if (s.invertY) ny = -ny;
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= len; ny /= len; nz /= len;
      var o = (y * w + x) * 4;
      var idx = y * w + x;
      if (s.alphaMaskNormal && d[o + 3] === 0) {
        od[o] = 128; od[o + 1] = 128; od[o + 2] = 255; od[o + 3] = 0;
      } else {
        od[o] = Math.round((nx * 0.5 + 0.5) * 255);
        od[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        od[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        od[o + 3] = 255;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- palette file parsing
  function parsePaletteText(text, filename) {
    var colors = [];
    var lines = String(text).replace(/\r/g, '').split('\n');
    var isJasc = /^JASC-PAL/i.test(lines[0] || '');
    var isGpl = /^GIMP Palette/i.test(lines[0] || '');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (isJasc && i < 3) continue;
      if (isGpl && (/^GIMP Palette/i.test(line) || /^(Name|Columns):/i.test(line) || line[0] === '#' && !/^#[0-9a-f]{6}/i.test(line))) continue;
      var m = line.match(/^#?([0-9a-f]{6})\b/i);
      if (m && !/^\d+\s+\d+\s+\d+/.test(line)) { var hx = m[1]; colors.push([parseInt(hx.slice(0, 2), 16), parseInt(hx.slice(2, 4), 16), parseInt(hx.slice(4, 6), 16)]); continue; }
      var t = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
      if (t) colors.push([Math.min(255, +t[1]), Math.min(255, +t[2]), Math.min(255, +t[3])]);
    }
    // de-duplicate preserving order
    var seen = {}, out = [];
    colors.forEach(function (c) { var k = c.join(','); if (!seen[k]) { seen[k] = 1; out.push(c); } });
    return out.slice(0, 256);
  }

  function paletteToHex(pal) {
    return pal.map(function (c) { return c.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }).join('\n') + '\n';
  }
  function paletteToGpl(pal, name) {
    return 'GIMP Palette\nName: ' + (name || 'RetroCrunch') + '\nColumns: 8\n#\n' + pal.map(function (c) {
      return c.map(function (v) { return ('   ' + Math.round(v)).slice(-3); }).join(' ') + '\tUntitled';
    }).join('\n') + '\n';
  }

  global.RetroCore = {
    PALETTES: PALETTES, STYLE_PRESETS: STYLE_PRESETS, defaultSettings: defaultSettings,
    process: process, normalMap: normalMap, resize: resize, medianCut: medianCut, kmeans: kmeans,
    bitDepthPalette: bitDepthPalette, parsePaletteText: parsePaletteText, paletteToHex: paletteToHex, paletteToGpl: paletteToGpl,
    cloneImage: cloneImage, makeImage: makeImage
  };
})(typeof window !== 'undefined' ? window : globalThis);
