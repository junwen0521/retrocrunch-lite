/*!
 * RetroCrunch Lite (Free Online Demo) UI controller. Copyright (c) 2026 Zhang Jun Wen
 */
(function () {
  'use strict';
  var Core = window.RetroCore;
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    settings: Core.defaultSettings(),
    source: null,          // {width,height,data}
    sourceName: 'image',
    result: null,          // processed image
    normal: null,
    palette: null,
    queue: [],             // {name, image, thumb}
    activeQueue: -1,
    view: 'split',
    zoom: 2,
    split: 0.5,
    panX: 0, panY: 0,
    lightOn: true,
    light: { x: 0.5, y: 0.35 },
    lightHeight: 40,
    lightIntensity: 120,
    selectedSwatch: -1,
    activePreset: -1,
    lastProcessMs: 0
  };


  // ------------------------------------------------------------ Lite: Full Version upsell
  var FULL_URL = 'https://wuyoung.gumroad.com/l/mywqtl';
  var FULL_LEADS = {
    batch: 'Batch Queue and multi-image ZIP export are part of the Full Version ($3.99). In Lite you can still process and download images one at a time for free.',
    preset: 'Saving and loading .retrocrunch.json presets is part of the Full Version ($3.99). All built-in Style Presets are free to use in Lite.',
    palette: 'Importing custom .hex / .gpl / .pal palettes is part of the Full Version ($3.99). Lite includes every built-in retro palette, auto-extracted palettes, and an editable custom palette.'
  };
  function showFullModal(feature) {
    var m = $('fullModal'); if (!m) return;
    $('fullModalLead').textContent = FULL_LEADS[feature] || FULL_LEADS.batch;
    m.hidden = false;
    var b = $('fullModalBuy'); if (b) b.focus();
  }
  function hideFullModal() { var m = $('fullModal'); if (m) m.hidden = true; }

  // ------------------------------------------------------------ utils
  var toastTimer = null;
  function toast(msg, err) {
    var t = $('toast'); t.textContent = msg; t.hidden = false; t.className = err ? 'err' : '';
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function download(bytes, name, mime) {
    var blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
  }
  function baseName(n) { return String(n || 'image').replace(/\.[^.]+$/, ''); }
  function imageToCanvas(img) {
    var c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    return c;
  }
  function canvasToPngBytes(c) {
    return new Promise(function (resolve, reject) {
      if (c.toBlob) c.toBlob(function (b) { b ? b.arrayBuffer().then(function (ab) { resolve(new Uint8Array(ab)); }) : reject(new Error('PNG encode failed')); }, 'image/png');
      else { var u = c.toDataURL('image/png'); var bin = atob(u.split(',')[1]); var arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); resolve(arr); }
    });
  }
  function decodeBlob(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var im = new Image();
      im.onload = function () {
        var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
        var ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(im, 0, 0);
        var id = ctx.getImageData(0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve({ width: c.width, height: c.height, data: new Uint8ClampedArray(id.data) });
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not decode image')); };
      im.src = url;
    });
  }
  function decodeDataUri(uri) { return fetch(uri).then(function (r) { return r.blob(); }).then(decodeBlob); }
  function readFileText(file) { return file.text ? file.text() : new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsText(file); }); }

  // ------------------------------------------------------------ preset JSON (shared schema with Unity)
  var PRESET_KEYS = Object.keys(Core.defaultSettings());
  function presetToJson(name) {
    var o = { format: 'retrocrunch-preset', version: 1, name: name || 'Custom Preset' };
    PRESET_KEYS.forEach(function (k) {
      o[k] = k === 'customPalette' ? (state.settings[k] || []).map(function (c) { return { r: c[0] | 0, g: c[1] | 0, b: c[2] | 0 }; }) : state.settings[k];
    });
    return JSON.stringify(o, null, 2);
  }
  function sanitizeSettings(obj) {
    var d = Core.defaultSettings();
    var out = Core.defaultSettings();
    if (!obj || typeof obj !== 'object') return out;
    var src = obj.settings && typeof obj.settings === 'object' ? obj.settings : obj;
    PRESET_KEYS.forEach(function (k) {
      if (!(k in src)) return;
      var v = src[k], dv = d[k];
      if (k === 'customPalette') {
        if (Array.isArray(v)) out[k] = v.map(function (c) {
          if (Array.isArray(c)) return [c[0] | 0, c[1] | 0, c[2] | 0];
          if (typeof c === 'string') { var h = c.replace('#', ''); return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]; }
          if (c && typeof c === 'object') return [c.r | 0, c.g | 0, c.b | 0];
          return [0, 0, 0];
        });
        return;
      }
      if (typeof dv === typeof v) out[k] = v;
      else if (typeof dv === 'number' && typeof v === 'string' && !isNaN(+v)) out[k] = +v;
    });
    ['factor', 'maxSize', 'alphaThreshold', 'bitDepth', 'autoColors', 'brightness', 'contrast', 'saturation', 'sharpen', 'ditherStrength', 'blurRadius'].forEach(function (k) { out[k] = Math.round(out[k]); });
    return out;
  }
  function applyPresetObject(obj, label) {
    state.settings = sanitizeSettings(obj);
    syncControls();
    reprocess();
    toast('Preset loaded: ' + (label || (obj && obj.name) || 'preset'));
  }

  // ------------------------------------------------------------ controls binding
  var NUM_IDS = ['factor', 'maxSize', 'alphaThreshold', 'bitDepth', 'autoColors', 'brightness', 'contrast', 'saturation', 'sharpen', 'ditherStrength', 'blurRadius'];
  var FLOAT_IDS = ['normalStrength', 'edgeBevel'];
  var STR_IDS = ['resizeMode', 'filter', 'colorMode', 'presetPalette', 'autoMethod', 'dither', 'normalKernel'];
  var BOOL_IDS = ['upscaleBack', 'alphaCutout', 'generateNormal', 'invertX', 'invertY', 'alphaMaskNormal'];

  function syncControls() {
    var s = state.settings;
    NUM_IDS.concat(FLOAT_IDS).concat(STR_IDS).forEach(function (k) { if ($(k)) $(k).value = String(s[k]); });
    BOOL_IDS.forEach(function (k) { if ($(k)) $(k).checked = !!s[k]; });
    updateLabels();
    updateVisibility();
  }
  function updateLabels() {
    var s = state.settings;
    ['alphaThreshold', 'ditherStrength', 'brightness', 'contrast', 'saturation', 'sharpen', 'normalStrength', 'edgeBevel', 'blurRadius'].forEach(function (k) {
      var el = $(k + 'Val'); if (el) el.textContent = (FLOAT_IDS.indexOf(k) >= 0 ? Number(s[k]).toFixed(1) : s[k]) + (['ditherStrength', 'sharpen'].indexOf(k) >= 0 ? '%' : '');
    });
    $('lightHeightVal').textContent = state.lightHeight;
    $('lightIntensityVal').textContent = state.lightIntensity + '%';
  }
  function updateVisibility() {
    var s = state.settings;
    $('rowFactor').style.display = s.resizeMode === 'factor' ? '' : 'none';
    $('rowMax').style.display = s.resizeMode === 'max' ? '' : 'none';
    $('rowBits').style.display = s.colorMode === 'bitdepth' ? '' : 'none';
    $('rowPresetPal').style.display = s.colorMode === 'preset' ? '' : 'none';
    $('rowAuto').style.display = s.colorMode === 'auto' ? '' : 'none';
    $('rowCustom').style.display = (s.colorMode === 'custom') ? '' : 'none';
    $('swatchEdit').hidden = s.colorMode !== 'custom';
  }
  function bindControls() {
    NUM_IDS.forEach(function (k) { $(k).addEventListener('input', function () { state.settings[k] = parseInt(this.value, 10); state.activePreset = -1; updateLabels(); schedule(); }); });
    FLOAT_IDS.forEach(function (k) { $(k).addEventListener('input', function () { state.settings[k] = parseFloat(this.value); state.activePreset = -1; updateLabels(); schedule(); }); });
    STR_IDS.forEach(function (k) { $(k).addEventListener('change', function () { state.settings[k] = this.value; state.activePreset = -1; updateVisibility(); schedule(); }); });
    BOOL_IDS.forEach(function (k) { $(k).addEventListener('change', function () { state.settings[k] = this.checked; state.activePreset = -1; schedule(); }); });
    $('btnResetAdjust').addEventListener('click', function () { ['brightness', 'contrast', 'saturation', 'sharpen'].forEach(function (k) { state.settings[k] = 0; }); syncControls(); schedule(); });
    $('lightHeight').addEventListener('input', function () { state.lightHeight = +this.value; updateLabels(); draw(); });
    $('lightIntensity').addEventListener('input', function () { state.lightIntensity = +this.value; updateLabels(); draw(); });
    $('lightOn').addEventListener('change', function () { state.lightOn = this.checked; draw(); });
  }

  // ------------------------------------------------------------ processing
  var pending = null;
  function schedule() { if (pending) cancelAnimationFrame(pending); pending = requestAnimationFrame(function () { pending = null; reprocess(); }); }

  function reprocess() {
    if (!state.source) { draw(); return; }
    var t0 = performance.now();
    var r = Core.process(state.source, state.settings);
    state.result = r.image;
    state.palette = r.palette;
    state.lowRes = r.lowRes;
    state.normal = state.settings.generateNormal ? Core.normalMap(state.result, state.settings) : null;
    state.lastProcessMs = performance.now() - t0;
    renderPalette();
    renderNormalThumb();
    renderPresetButtons();
    draw();
  }

  function currentDisplayPalette() {
    var s = state.settings;
    if (s.colorMode === 'custom') return s.customPalette;
    if (state.palette) return state.palette;
    if (s.colorMode === 'bitdepth') {
      if (s.bitDepth >= 24) return [];
      var lv = Core.bitDepthPalette(s.bitDepth); return lv.map(function (v) { return [v, v, v]; });
    }
    return [];
  }
  function renderPalette() {
    var pal = currentDisplayPalette() || [];
    var box = $('swatches'); box.innerHTML = '';
    pal.forEach(function (c, i) {
      var d = document.createElement('div');
      d.className = 'swatch' + (state.settings.colorMode === 'custom' && i === state.selectedSwatch ? ' sel' : '');
      d.style.background = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
      d.title = '#' + c.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
      d.addEventListener('click', function () {
        if (state.settings.colorMode !== 'custom') return;
        state.selectedSwatch = i; $('swatchColor').value = d.title; renderPalette();
      });
      box.appendChild(d);
    });
    $('palCount').textContent = pal.length ? '(' + pal.length + ')' : '';
    var s = state.settings;
    $('palHint').textContent = s.colorMode === 'bitdepth' ? (s.bitDepth >= 24 ? '24-bit' : 'per-channel levels: ' + Core.bitDepthPalette(s.bitDepth).length) : (s.colorMode === 'none' ? 'no quantization' : '');
  }
  function renderNormalThumb() {
    var c = $('normalThumb');
    var ctx = c.getContext('2d');
    if (!state.normal) { c.width = 160; c.height = 160; ctx.fillStyle = '#8080ff'; ctx.fillRect(0, 0, 160, 160); return; }
    c.width = state.normal.width; c.height = state.normal.height;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(state.normal.data), c.width, c.height), 0, 0);
  }
  function renderPresetButtons() {
    Array.prototype.forEach.call($('presetList').children, function (b, i) { b.classList.toggle('active', i === state.activePreset); });
  }

  // ------------------------------------------------------------ canvas rendering
  var view = $('view'), stage = $('stage');
  var cache = { before: null, after: null, normal: null, lit: null, litKey: '' };

  function fitZoom() {
    if (!state.source) return;
    var rect = stage.getBoundingClientRect();
    var z = Math.floor(Math.min((rect.width - 24) / state.source.width, (rect.height - 24) / state.source.height));
    state.zoom = Math.max(1, Math.min(16, z || 1));
    $('zoom').value = String([1, 2, 3, 4, 6, 8, 12, 16].reduce(function (a, b) { return Math.abs(b - state.zoom) < Math.abs(a - state.zoom) ? b : a; }));
    state.zoom = +$('zoom').value;
    state.panX = 0; state.panY = 0;
  }

  function drawChecker(ctx, x, y, w, h, cell) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = '#3a3a44'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#2c2c34';
    var cs = cell || 8;
    for (var yy = 0; yy < h; yy += cs) for (var xx = ((yy / cs) % 2) * cs; xx < w; xx += cs * 2) ctx.fillRect(x + xx, y + yy, cs, cs);
    ctx.restore();
  }

  function computeLit() {
    if (!state.result) return null;
    var key = [state.light.x.toFixed(4), state.light.y.toFixed(4), state.lightHeight, state.lightIntensity, state.normal ? 1 : 0].join('|');
    if (cache.lit && cache.litKey === key && cache.litSrc === state.result) return cache.lit;
    var img = state.result, w = img.width, h = img.height;
    var out = Core.makeImage(w, h);
    var n = state.normal;
    var lx = state.light.x * w, ly = state.light.y * h, lz = state.lightHeight * Math.max(w, h) / 128;
    var inten = state.lightIntensity / 100;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var o = (y * w + x) * 4;
      var nx = 0, ny = 0, nz = 1;
      if (n && !(n.data[o + 3] === 0)) { nx = n.data[o] / 127.5 - 1; ny = n.data[o + 1] / 127.5 - 1; nz = n.data[o + 2] / 127.5 - 1; }
      var vx = lx - (x + 0.5), vy = -((y + 0.5) - ly), vz = lz;
      var vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
      var diff = Math.max(0, (nx * vx + ny * vy + nz * vz) / vl);
      var atten = 1 / (1 + (vl / (Math.max(w, h) * 0.9)) * (vl / (Math.max(w, h) * 0.9)));
      var light = 0.22 + inten * diff * atten;
      out.data[o] = Math.min(255, img.data[o] * light);
      out.data[o + 1] = Math.min(255, img.data[o + 1] * light);
      out.data[o + 2] = Math.min(255, img.data[o + 2] * light);
      out.data[o + 3] = img.data[o + 3];
    }
    cache.lit = imageToCanvas(out); cache.litKey = key; cache.litSrc = state.result;
    return cache.lit;
  }

  function draw() {
    var dpr = window.devicePixelRatio || 1;
    var rect = stage.getBoundingClientRect();
    var W = Math.max(1, Math.round(rect.width * dpr)), H = Math.max(1, Math.round(rect.height * dpr));
    if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
    var ctx = view.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a0b10'; ctx.fillRect(0, 0, rect.width, rect.height);
    if (!state.source || !state.result) return;

    cache.before = imageToCanvas(state.source);
    cache.after = imageToCanvas(state.result);
    cache.normal = state.normal ? imageToCanvas(state.normal) : null;

    var z = state.zoom;
    var dw = state.source.width * z, dh = state.source.height * z;
    var ox = Math.round((rect.width - dw) / 2 + state.panX), oy = Math.round((rect.height - dh) / 2 + state.panY);
    state.geom = { ox: ox, oy: oy, dw: dw, dh: dh };
    ctx.imageSmoothingEnabled = false;
    drawChecker(ctx, ox, oy, dw, dh, Math.max(6, Math.min(16, z * 4)));

    function drawImg(c, iw, ih) {
      // processed image may differ in size from source: stretch to source display rect (nearest)
      ctx.drawImage(c, 0, 0, iw, ih, ox, oy, dw, dh);
    }
    var v = state.view;
    if (v === 'before') drawImg(cache.before, state.source.width, state.source.height);
    else if (v === 'after') drawImg(cache.after, state.result.width, state.result.height);
    else if (v === 'normal') {
      if (cache.normal) { ctx.fillStyle = '#8080ff'; ctx.fillRect(ox, oy, dw, dh); drawImg(cache.normal, state.normal.width, state.normal.height); }
      else drawImg(cache.after, state.result.width, state.result.height);
    } else if (v === 'lit') {
      var lc = computeLit(); if (lc) drawImg(lc, state.result.width, state.result.height);
    } else {
      var sx = Math.round(ox + dw * state.split);
      ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, sx - ox, dh); ctx.clip();
      drawImg(cache.before, state.source.width, state.source.height); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(sx, oy, ox + dw - sx, dh); ctx.clip();
      drawImg(cache.after, state.result.width, state.result.height);
      if (state.lightOn && state.normal) { /* lighting only in lit view */ }
      ctx.restore();
      // divider
      ctx.fillStyle = '#ffb000'; ctx.fillRect(sx - 1, oy - 6, 2, dh + 12);
      ctx.beginPath(); ctx.arc(sx, oy + dh / 2, 9, 0, Math.PI * 2); ctx.fillStyle = '#ffb000'; ctx.fill();
      ctx.fillStyle = '#1a1200'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⇔', sx, oy + dh / 2 + 4);
      label(ctx, 'BEFORE', ox + 6, oy + 16, 'left');
      label(ctx, 'AFTER', ox + dw - 6, oy + 16, 'right');
    }
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.strokeRect(ox - 0.5, oy - 0.5, dw + 1, dh + 1);

    var r = state.result;
    $('infoText').textContent = state.sourceName + ' · src ' + state.source.width + '×' + state.source.height +
      ' · out ' + r.width + '×' + r.height + (state.lowRes && (state.lowRes.w !== r.width) ? ' (crunched ' + state.lowRes.w + '×' + state.lowRes.h + ')' : '') +
      ' · ' + z + '× · ' + state.lastProcessMs.toFixed(1) + ' ms';
  }
  function label(ctx, text, x, y, align) {
    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = align;
    var w = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,.65)';
    ctx.fillRect(align === 'left' ? x - 3 : x - w - 3, y - 12, w + 6, 16);
    ctx.fillStyle = '#fff'; ctx.fillText(text, x, y);
  }

  // ------------------------------------------------------------ pointer interaction
  var drag = null;
  function stagePos(e) { var r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function updateLight(p) {
    var g = state.geom; if (!g) return;
    state.light.x = Math.max(0, Math.min(1, (p.x - g.ox) / g.dw));
    state.light.y = Math.max(0, Math.min(1, (p.y - g.oy) / g.dh));
  }
  view.addEventListener('pointerdown', function (e) {
    var p = stagePos(e);
    if (e.button === 1 || e.button === 2 || e.shiftKey) { drag = { type: 'pan', sx: p.x, sy: p.y, px: state.panX, py: state.panY }; }
    else if (state.view === 'split' && state.geom) { drag = { type: 'split' }; moveSplit(p); }
    view.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  function moveSplit(p) {
    var g = state.geom; if (!g) return;
    state.split = Math.max(0, Math.min(1, (p.x - g.ox) / g.dw)); draw();
  }
  view.addEventListener('pointermove', function (e) {
    var p = stagePos(e);
    if (drag && drag.type === 'pan') { state.panX = drag.px + p.x - drag.sx; state.panY = drag.py + p.y - drag.sy; draw(); return; }
    if (drag && drag.type === 'split') { moveSplit(p); return; }
    if (state.lightOn && state.view === 'lit') { updateLight(p); draw(); }
  });
  view.addEventListener('pointerup', function () { drag = null; });
  view.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  view.addEventListener('wheel', function (e) {
    e.preventDefault();
    var steps = [1, 2, 3, 4, 6, 8, 12, 16];
    var i = steps.indexOf(state.zoom); if (i < 0) i = 1;
    i = Math.max(0, Math.min(steps.length - 1, i + (e.deltaY < 0 ? 1 : -1)));
    state.zoom = steps[i]; $('zoom').value = String(state.zoom); draw();
  }, { passive: false });
  window.addEventListener('resize', draw);

  // ------------------------------------------------------------ loading images
  function setSource(img, name) {
    state.source = img; state.sourceName = name || 'image';
    fitZoom();
    reprocess();
  }
  function isImageFile(f) { return /^image\//.test(f.type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name); }

  function addFiles(files, replaceFirst) {
    var list = Array.prototype.filter.call(files, isImageFile);
    if (!list.length) { toast('No supported image files', true); return Promise.resolve(); }
    var multi = list.length > 1;
    if (multi) list = list.slice(0, 1);
    return Promise.all(list.map(function (f) { return decodeBlob(f).then(function (img) { return { name: f.name, image: img }; }).catch(function () { return null; }); }))
      .then(function (items) {
        items = items.filter(Boolean);
        if (items.length) { state.queue = [items[0]]; state.activeQueue = 0; setSource(items[0].image, items[0].name); }
        renderQueue();
        if (multi) showFullModal('batch');
      });
  }

  function renderQueue() {
    var q = $('queue'); q.innerHTML = '';
    $('queueCount').textContent = state.queue.length ? '(' + state.queue.length + ')' : '';
    if (!state.queue.length) { q.innerHTML = '<span class="hint">Lite processes one image at a time. Batch Queue and multi-image ZIP export are part of the Full Version.</span>'; return; }
    state.queue.forEach(function (it, i) {
      var d = document.createElement('div'); d.className = 'qitem' + (i === state.activeQueue ? ' active' : '');
      var c = document.createElement('canvas'); c.width = it.image.width; c.height = it.image.height;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(it.image.data), it.image.width, it.image.height), 0, 0);
      var s = document.createElement('span'); s.textContent = it.name; s.title = it.name + ' (' + it.image.width + '×' + it.image.height + ')';
      var rm = document.createElement('button'); rm.className = 'rm'; rm.textContent = '×'; rm.title = 'Remove';
      rm.addEventListener('click', function (e) { e.stopPropagation(); state.queue.splice(i, 1); if (state.activeQueue === i) state.activeQueue = -1; else if (state.activeQueue > i) state.activeQueue--; renderQueue(); });
      d.appendChild(c); d.appendChild(s); d.appendChild(rm);
      d.addEventListener('click', function () { state.activeQueue = i; setSource(it.image, it.name); renderQueue(); });
      q.appendChild(d);
    });
  }

  function loadDemo(i, addToQueue) {
    var demos = window.RETROCRUNCH_DEMOS || [];
    var dm = demos[i]; if (!dm) return Promise.resolve();
    return decodeDataUri(dm.dataUri).then(function (img) {
      if (addToQueue) { state.queue.push({ name: dm.file, image: img }); renderQueue(); return; }
      state.queue = [{ name: dm.file, image: img }];
      state.activeQueue = 0;
      setSource(img, dm.file); renderQueue();
    });
  }

  // ------------------------------------------------------------ exports
  function exportRetro() {
    if (!state.result) return toast('Load an image first', true);
    canvasToPngBytes(imageToCanvas(state.result)).then(function (b) { download(b, baseName(state.sourceName) + '_retro.png', 'image/png'); toast('Exported ' + baseName(state.sourceName) + '_retro.png'); });
  }
  function exportNormal() {
    if (!state.result) return toast('Load an image first', true);
    var n = state.normal || Core.normalMap(state.result, state.settings);
    canvasToPngBytes(imageToCanvas(n)).then(function (b) { download(b, baseName(state.sourceName) + '_normal.png', 'image/png'); toast('Exported normal map'); });
  }

  function processItem(it, s, includeNormal) {
    var r = Core.process(it.image, s);
    var jobs = [canvasToPngBytes(imageToCanvas(r.image)).then(function (b) { return { suffix: '_retro', bytes: b, w: r.image.width, h: r.image.height }; })];
    if (includeNormal) {
      var n = Core.normalMap(r.image, s);
      jobs.push(canvasToPngBytes(imageToCanvas(n)).then(function (b) { return { suffix: '_normal', bytes: b }; }));
    }
    return Promise.all(jobs).then(function (outs) { return { item: it, outs: outs, palette: r.palette }; });
  }

  function batchZip() {
    var items = state.queue.slice();
    if (!items.length && state.source) items.push({ name: state.sourceName, image: state.source });
    if (!items.length) return toast('Batch queue is empty', true);
    var s = JSON.parse(JSON.stringify(state.settings));
    var includeNormal = $('batchNormals').checked;
    $('btnBatchZip').disabled = true;
    toast('Processing ' + items.length + ' image(s)…');
    var results = [];
    var chain = Promise.resolve();
    items.forEach(function (it) { chain = chain.then(function () { return processItem(it, s, includeNormal).then(function (r) { results.push(r); }); }); });
    return chain.then(function () {
      var entries = [];
      var manifest = { generator: 'RetroCrunch 1.0.0', preset: JSON.parse(presetToJson(state.activePreset >= 0 ? Core.STYLE_PRESETS[state.activePreset].name : 'Current Settings')), files: [] };
      results.forEach(function (r) {
        var base = baseName(r.item.name);
        var rec = { source: r.item.name, sourceSize: [r.item.image.width, r.item.image.height] };
        r.outs.forEach(function (o) {
          var fn = base + o.suffix + '.png';
          entries.push({ name: fn, data: o.bytes });
          if (o.suffix === '_retro') { rec.retro = fn; rec.outputSize = [o.w, o.h]; } else rec.normal = fn;
        });
        if (r.palette) rec.palette = r.palette.map(function (c) { return '#' + c.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join(''); });
        manifest.files.push(rec);
      });
      entries.push({ name: 'retrocrunch_manifest.json', data: JSON.stringify(manifest, null, 2) });
      var zip = window.RetroZip.createZip(entries);
      state.lastZip = zip;
      download(zip, 'RetroCrunch_batch.zip', 'application/zip');
      toast('ZIP ready: ' + entries.length + ' files');
    }).catch(function (e) { toast('Batch failed: ' + e.message, true); }).then(function () { $('btnBatchZip').disabled = false; });
  }

  // ------------------------------------------------------------ wiring
  function init() {
    var palSel = $('presetPalette');
    Object.keys(Core.PALETTES).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = Core.PALETTES[k].name; palSel.appendChild(o); });
    var pl = $('presetList');
    Core.STYLE_PRESETS.forEach(function (p, i) {
      var b = document.createElement('button'); b.textContent = p.name; b.dataset.preset = i;
      b.addEventListener('click', function () {
        state.settings = Object.assign(Core.defaultSettings(), p.settings);
        state.activePreset = i; syncControls(); reprocess();
      });
      pl.appendChild(b);
    });
    bindControls();
    syncControls();

    $('fileInput').addEventListener('change', function () { addFiles(this.files, true); this.value = ''; });
    $('batchInput').addEventListener('change', function () { this.value = ''; showFullModal('batch'); });
    $('lblBatchInput').addEventListener('click', function (e) { e.preventDefault(); showFullModal('batch'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-demo]'), function (b) { b.addEventListener('click', function () { loadDemo(+b.dataset.demo, false); }); });
    $('btnQueueDemo').addEventListener('click', function () { showFullModal('batch'); });
    $('btnQueueClear').addEventListener('click', function () { showFullModal('batch'); });
    $('btnBatchZip').addEventListener('click', function () { showFullModal('batch'); });
    $('btnExportRetro').addEventListener('click', exportRetro);
    $('btnExportNormal').addEventListener('click', exportNormal);

    $('btnSavePreset').addEventListener('click', function () { showFullModal('preset'); });
    $('btnLoadPreset').addEventListener('click', function () { showFullModal('preset'); });
    $('btnImportPalette').addEventListener('click', function () { showFullModal('palette'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-full-feature]'), function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); showFullModal(a.dataset.fullFeature); });
    });
    $('fullModalClose').addEventListener('click', hideFullModal);
    $('fullModalKeep').addEventListener('click', hideFullModal);
    $('fullModal').addEventListener('click', function (e) { if (e.target === this) hideFullModal(); });
    window.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideFullModal(); });
    $('btnPaletteFromAuto').addEventListener('click', function () {
      if (!state.source) return;
      var r = Core.process(state.source, Object.assign({}, state.settings, { colorMode: 'none', upscaleBack: false }));
      state.settings.customPalette = Core.medianCut(r.image, Math.max(2, state.settings.autoColors));
      state.settings.colorMode = 'custom'; syncControls(); reprocess();
    });
    $('btnExportPalette').addEventListener('click', function () {
      var pal = currentDisplayPalette();
      if (!pal || !pal.length) return toast('No palette to export', true);
      download(Core.paletteToGpl(pal, 'RetroCrunch'), 'retrocrunch_palette.gpl', 'text/plain');
    });
    $('swatchColor').addEventListener('input', function () {
      var i = state.selectedSwatch; var pal = state.settings.customPalette;
      if (i < 0 || i >= pal.length) return;
      var h = this.value.replace('#', '');
      pal[i] = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      schedule();
    });
    $('btnAddSwatch').addEventListener('click', function () {
      var h = $('swatchColor').value.replace('#', '');
      state.settings.customPalette.push([parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]);
      state.selectedSwatch = state.settings.customPalette.length - 1; reprocess();
    });
    $('btnDelSwatch').addEventListener('click', function () {
      var pal = state.settings.customPalette;
      if (!pal.length) return;
      pal.splice(state.selectedSwatch >= 0 ? state.selectedSwatch : pal.length - 1, 1);
      state.selectedSwatch = -1; reprocess();
    });

    Array.prototype.forEach.call($('viewMode').children, function (b) {
      b.addEventListener('click', function () {
        state.view = b.dataset.view;
        Array.prototype.forEach.call($('viewMode').children, function (x) { x.classList.toggle('active', x === b); });
        draw();
      });
    });
    $('zoom').addEventListener('change', function () { state.zoom = +this.value; draw(); });
    $('btnFit').addEventListener('click', function () { fitZoom(); draw(); });

    // drag & drop anywhere
    var depth = 0;
    window.addEventListener('dragenter', function (e) { e.preventDefault(); depth++; stage.classList.add('dragover'); });
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('dragleave', function (e) { depth--; if (depth <= 0) { depth = 0; stage.classList.remove('dragover'); } });
    window.addEventListener('drop', function (e) {
      e.preventDefault(); depth = 0; stage.classList.remove('dragover');
      var files = e.dataTransfer && e.dataTransfer.files; if (!files || !files.length) return;
      var f0 = files[0];
      if (/\.(json)$/i.test(f0.name)) { showFullModal('preset'); return; }
      if (/\.(hex|gpl|pal|txt)$/i.test(f0.name)) { showFullModal('palette'); return; }
      addFiles(files, true);
    });

    // public API for automated tests
    window.RetroCrunch = {
      state: state,
      reprocess: reprocess,
      draw: draw,
      setSource: setSource,
      loadDemo: loadDemo,
      presetToJson: presetToJson,
      applyPresetObject: applyPresetObject,
      showFullModal: showFullModal,
      hideFullModal: hideFullModal,
      fullUrl: FULL_URL,
      getResult: function () { return state.result; },
      getNormal: function () { return state.normal; },
      setView: function (v) { state.view = v; Array.prototype.forEach.call($('viewMode').children, function (x) { x.classList.toggle('active', x.dataset.view === v); }); draw(); }
    };

    // start with the demo stone wall + PSX-Style 1998 preset for an immediate showcase
    state.settings = Object.assign(Core.defaultSettings(), Core.STYLE_PRESETS[0].settings);
    state.activePreset = 0;
    syncControls();
    loadDemo(0, false).then(function () { fitZoom(); draw(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
