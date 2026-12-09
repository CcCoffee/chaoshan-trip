/* 潮汕 3D 旅行导览 —— 核心脚本（依赖全局 THREE 与 window.__DATA__） */
(function () {
  'use strict';
  var D = window.__DATA__;
  var $ = function (s) { return document.querySelector(s); };
  var TAU = Math.PI * 2;
  var qs = new URLSearchParams(location.search);

  // ---------- 路线 ----------
  var ROUTES = {
    sights: { id: 'sights', name: '景点导览', listLabel: '全部景点', spots: D.spots || [], line: 0xffe2a6 },
    food: { id: 'food', name: '美食路线', listLabel: '全部美食站', spots: D.food || [], line: 0xe6c2ff }
  };
  Object.keys(ROUTES).forEach(function (k) { ROUTES[k].spots.forEach(function (s) { s.route = k; }); });
  var routeId = 'sights';
  var SPOTS = ROUTES.sights.spots;

  function fail(msg) { var e = $('#err'); e.style.display = 'block'; e.textContent = msg; }

  // ---------- 坐标换算 ----------
  var HM = D.hm, GEO = D.geo, W = HM.w, H = HM.h;
  var B = HM.bbox, lat0 = (B.north + B.south) / 2;
  var SX = 100;
  var SY = SX * ((B.north - B.south) * 111.2) / ((B.east - B.west) * 111.32 * Math.cos(lat0 * Math.PI / 180));
  var EXAG = 5.2;
  function X(lon) { return ((lon - B.west) / (B.east - B.west)) * SX - SX / 2; }
  function Z(lat) { return ((B.north - lat) / (B.north - B.south)) * SY - SY / 2; }
  function lonOf(x) { return B.west + ((x + SX / 2) / SX) * (B.east - B.west); }
  function latOf(z) { return B.north + ((z + SY / 2) / SY) * (B.south - B.north); }

  var hs = (function () {
    var bin = atob(HM.b64), n = bin.length / 2, a = new Int16Array(n);
    for (var i = 0; i < n; i++) a[i] = (bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8)) << 16 >> 16;
    return a;
  })();
  function heightAt(lon, lat) {
    var fx = ((lon - B.west) / (B.east - B.west)) * (W - 1), fy = ((B.north - lat) / (B.north - B.south)) * (H - 1);
    fx = Math.min(W - 1.001, Math.max(0, fx)); fy = Math.min(H - 1.001, Math.max(0, fy));
    var x = fx | 0, y = fy | 0, tx = fx - x, ty = fy - y, i = y * W + x;
    return (hs[i] * (1 - tx) + hs[i + 1] * tx) * (1 - ty) + (hs[i + W] * (1 - tx) + hs[i + W + 1] * tx) * ty;
  }
  function elevY(h) { return (h > 0 ? h : 0) / 1000 * EXAG; }
  function groundY(x, z) { return elevY(heightAt(lonOf(x), latOf(z))); }

  // ---------- 渲染器 / 场景 ----------
  var canvas = $('#gl');
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (e) { fail('当前环境无法创建 WebGL 上下文，3D 地图无法显示：' + e.message); return; }
  renderer.setClearColor(0x0a1420, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(38, 1, 0.5, 900);
  scene.add(new THREE.HemisphereLight(0xd6e8ff, 0x1b2029, 0.95));
  var sun = new THREE.DirectionalLight(0xfff0d8, 1.35);
  sun.position.set(-60, 95, -40);
  scene.add(sun);
  var fill = new THREE.DirectionalLight(0x8fb6ff, 0.28);
  fill.position.set(70, 40, 80);
  scene.add(fill);

  // ---------- 地形 ----------
  var CITIES = [
    { n: '潮州', lon: 116.622, lat: 23.658, r: 0.085 }, { n: '汕头', lon: 116.682, lat: 23.354, r: 0.10 },
    { n: '揭阳', lon: 116.372, lat: 23.537, r: 0.08 }, { n: '澄海', lon: 116.772, lat: 23.468, r: 0.05 },
    { n: '潮阳', lon: 116.60, lat: 23.265, r: 0.06 }, { n: '普宁', lon: 116.17, lat: 23.30, r: 0.05 },
    { n: '饶平', lon: 116.99, lat: 23.665, r: 0.04 }, { n: '惠来', lon: 116.30, lat: 23.03, r: 0.04 }
  ];
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mix(c1, c2, t) { return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)]; }
  function ramp(stops, v) {
    for (var i = 0; i < stops.length - 1; i++) {
      if (v <= stops[i + 1][0]) {
        var t = (v - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
        return mix(stops[i][1], stops[i + 1][1], Math.min(1, Math.max(0, t)));
      }
    }
    return stops[stops.length - 1][1];
  }
  var LAND = [[0, [0.32, 0.47, 0.34]], [30, [0.36, 0.51, 0.35]], [120, [0.42, 0.55, 0.36]], [400, [0.52, 0.57, 0.38]], [800, [0.62, 0.60, 0.45]], [1400, [0.74, 0.71, 0.60]]];
  var SEA = [[-120, [0.035, 0.10, 0.19]], [-40, [0.05, 0.16, 0.28]], [-8, [0.08, 0.26, 0.40]], [0, [0.14, 0.38, 0.52]]];
  function hash(i, j) { var s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }

  var terrain = (function () {
    var n = W * H, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = new Uint32Array((W - 1) * (H - 1) * 6);
    for (var j = 0; j < H; j++) for (var i = 0; i < W; i++) {
      var k = j * W + i, h = hs[k], lon = lonOf((i / (W - 1)) * SX - SX / 2), lat = latOf((j / (H - 1)) * SY - SY / 2);
      pos[k * 3] = (i / (W - 1)) * SX - SX / 2;
      pos[k * 3 + 1] = elevY(h);
      pos[k * 3 + 2] = (j / (H - 1)) * SY - SY / 2;
      var c = h <= 0 ? ramp(SEA, h) : ramp(LAND, h);
      if (h > 0) {
        var glow = 0;
        for (var q = 0; q < CITIES.length; q++) {
          var d = Math.hypot(lon - CITIES[q].lon, lat - CITIES[q].lat) / CITIES[q].r;
          if (d < 1) glow = Math.max(glow, (1 - d) * (1 - d));
        }
        if (glow > 0) c = mix(c, [0.66, 0.62, 0.50], Math.min(0.75, glow * 0.9));
        var nz = (hash(i, j) - 0.5) * 0.05;
        c = [c[0] + nz, c[1] + nz, c[2] + nz];
      }
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
    }
    var p = 0;
    for (var jj = 0; jj < H - 1; jj++) for (var ii = 0; ii < W - 1; ii++) {
      var a = jj * W + ii, b = a + 1, c2 = a + W, d = c2 + 1;
      idx[p++] = a; idx[p++] = c2; idx[p++] = b; idx[p++] = b; idx[p++] = c2; idx[p++] = d;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    var m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0 }));
    scene.add(m);

    // 底座侧壁（让地图像一块立体沙盘）
    var DEPTH = 7, sp = [], sc = [], si = [], base = [0.035, 0.07, 0.115];
    function wall(points) {
      for (var s = 0; s < points.length - 1; s++) {
        var A = points[s], Bq = points[s + 1], o = sp.length / 3;
        sp.push(A[0], A[1], A[2], Bq[0], Bq[1], Bq[2], A[0], -DEPTH, A[2], Bq[0], -DEPTH, Bq[2]);
        sc.push(A[3] * 0.5, A[4] * 0.5, A[5] * 0.5, Bq[3] * 0.5, Bq[4] * 0.5, Bq[5] * 0.5, base[0], base[1], base[2], base[0], base[1], base[2]);
        si.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
    }
    function edge(fn) { var arr = []; for (var t = 0; t < fn.len; t++) { var kk = fn.at(t); arr.push([pos[kk * 3], pos[kk * 3 + 1], pos[kk * 3 + 2], col[kk * 3], col[kk * 3 + 1], col[kk * 3 + 2]]); } return arr; }
    var north = edge({ len: W, at: function (t) { return t; } });
    var south = edge({ len: W, at: function (t) { return (H - 1) * W + t; } });
    var west = edge({ len: H, at: function (t) { return t * W; } });
    var east = edge({ len: H, at: function (t) { return t * W + W - 1; } });
    wall(north); wall(west); wall(south.reverse()); wall(east.reverse());
    var sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    sg.setIndex(si);
    scene.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    return m;
  })();

  // 桌面（沙盘下方的暗色底面）
  (function () {
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 20, 128, 128, 128);
    gr.addColorStop(0, 'rgba(30,52,78,.9)'); gr.addColorStop(1, 'rgba(10,20,32,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    var m = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = -7.02; scene.add(m);
  })();

  // ---------- 河道 / 道路（贴地丝带） ----------
  function ribbons(flat, width, yOff) {
    var pts = [];
    for (var i = 0; i < flat.length; i += 2) pts.push([X(flat[i]), Z(flat[i + 1])]);
    var rs = [pts[0]];
    for (var s = 1; s < pts.length; s++) {
      var a = pts[s - 1], b = pts[s], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 0.55));
      for (var k = 1; k <= n; k++) rs.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
    }
    var pos = [], idx = [];
    for (var q = 0; q < rs.length; q++) {
      var p0 = rs[Math.max(0, q - 1)], p1 = rs[Math.min(rs.length - 1, q + 1)];
      var dx = p1[0] - p0[0], dz = p1[1] - p0[1], dl = Math.hypot(dx, dz) || 1;
      var nx = -dz / dl * width / 2, nz = dx / dl * width / 2;
      var y = groundY(rs[q][0], rs[q][1]) + yOff;
      pos.push(rs[q][0] + nx, y, rs[q][1] + nz, rs[q][0] - nx, y, rs[q][1] - nz);
      if (q) { var o = (q - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }
  function mergeGeos(list) {
    var pos = [], idx = [], off = 0;
    list.forEach(function (g) {
      var a = g.attributes.position.array;
      for (var i = 0; i < a.length; i++) pos.push(a[i]);
      var ix = g.index.array;
      for (var j = 0; j < ix.length; j++) idx.push(ix[j] + off);
      off += a.length / 3;
    });
    var m = new THREE.BufferGeometry();
    m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    m.setIndex(idx);
    return m;
  }
  function drapeMat(color, opacity, lift) {
    return new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -lift, polygonOffsetUnits: -lift, side: THREE.DoubleSide });
  }
  var MAIN_RIVERS = /韩江|榕江|练江/;
  (function () {
    var main = [], minor = [], roadM = [], roadT = [];
    GEO.rivers.forEach(function (r) { (MAIN_RIVERS.test(r.n) ? main : minor).push(ribbons(r.p, MAIN_RIVERS.test(r.n) ? 0.34 : 0.13, 0.05)); });
    GEO.roads.forEach(function (r) { (r.c === 'motorway' ? roadM : roadT).push(ribbons(r.p, r.c === 'motorway' ? 0.11 : 0.07, 0.04)); });
    if (minor.length) scene.add(new THREE.Mesh(mergeGeos(minor), drapeMat(0x4f9be0, 0.55, 2)));
    if (main.length) scene.add(new THREE.Mesh(mergeGeos(main), drapeMat(0x7cc4ff, 0.95, 3)));
    if (roadT.length) scene.add(new THREE.Mesh(mergeGeos(roadT), drapeMat(0xd9a55b, 0.28, 1)));
    if (roadM.length) scene.add(new THREE.Mesh(mergeGeos(roadM), drapeMat(0xffc27a, 0.5, 2)));
  })();

  // ---------- 导览路线（每条路线一条流动虚线） ----------
  function makeRouteTex() {
    var c = document.createElement('canvas'); c.width = 64; c.height = 8;
    var g = c.getContext('2d');
    g.clearRect(0, 0, 64, 8);
    var gr = g.createLinearGradient(0, 0, 0, 8);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(2, 0, 38, 8);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  var routeMeshes = {};
  Object.keys(ROUTES).forEach(function (rk) {
    var arr = ROUTES[rk].spots;
    if (arr.length < 2) return;
    var pts = arr.map(function (s) { return new THREE.Vector3(X(s.lon), 0, Z(s.lat)); });
    var curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.35);
    var flat = [], samples = curve.getPoints(arr.length * 22);
    samples.forEach(function (p) { flat.push(lonOf(p.x), latOf(p.z)); });
    var g = ribbons(flat, 0.5, 0.3), tex = makeRouteTex();
    tex.repeat.set(curve.getLength() / 1.6, 1);
    var m = new THREE.MeshBasicMaterial({ map: tex, color: ROUTES[rk].line, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, side: THREE.DoubleSide });
    var mesh = new THREE.Mesh(g, m);
    mesh.visible = rk === routeId;
    scene.add(mesh);
    routeMeshes[rk] = { mesh: mesh, tex: tex };
  });

  // ---------- 图钉 ----------
  var TIER = {
    sights: {
      1: { color: 0xffc857, css: '#ffc857', h: 7.4, r: 1.28, sw: 0.15 },
      2: { color: 0xff7d6b, css: '#ff7d6b', h: 4.9, r: 1.02, sw: 0.115 },
      3: { color: 0x45d6c6, css: '#45d6c6', h: 3.0, r: 0.8, sw: 0.085 }
    },
    food: {
      1: { color: 0xc08cff, css: '#c08cff', h: 6.6, r: 1.2, sw: 0.13 },
      2: { color: 0xf2a0d8, css: '#f2a0d8', h: 4.2, r: 0.95, sw: 0.1 }
    }
  };
  function tierCfg(s) { return (TIER[s.route] || TIER.sights)[s.tier] || TIER.sights[3]; }
  var haloTex = (function () {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(0.6, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  var beamTex = (function () {
    var c = document.createElement('canvas'); c.width = 8; c.height = 128;
    var g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,.9)');
    g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  var pins = [], pinsByRoute = { sights: [], food: [] }, hitMeshes = [], labelLayer = $('#labels');
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };

  Object.keys(ROUTES).forEach(function (rk) {
    ROUTES[rk].spots.forEach(function (s, i) {
      var T = tierCfg(s), x = X(s.lon), z = Z(s.lat), y = groundY(x, z);
      var grp = new THREE.Group(); grp.position.set(x, y, z);
      var mat = new THREE.MeshStandardMaterial({ color: T.color, emissive: T.color, emissiveIntensity: 0.22, roughness: 0.35, metalness: 0.1 });
      var stem = new THREE.Mesh(new THREE.CylinderGeometry(T.sw, T.sw * 0.45, T.h, 10), mat);
      stem.position.y = T.h / 2;
      var head = new THREE.Mesh(rk === 'food' ? new THREE.OctahedronGeometry(T.r * 1.18, 0) : new THREE.SphereGeometry(T.r, 28, 18), mat);
      head.position.y = T.h + T.r * 0.55;
      var halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: T.color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.y = head.position.y; halo.scale.set(T.r * 7, T.r * 7, 1);
      grp.add(stem, head, halo);
      grp.visible = rk === routeId;
      scene.add(grp);

      var hit = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(1.5, T.r * 1.5), Math.max(1.5, T.r * 1.5), T.h + T.r * 2.6, 8), new THREE.MeshBasicMaterial());
      hit.position.set(x, y + (T.h + T.r * 2.6) / 2 - 0.6, z);
      hit.updateMatrixWorld(true);
      hit.userData = { index: i, route: rk };
      hitMeshes.push(hit);

      var el = document.createElement('div');
      el.className = 'pin-label'; el.style.setProperty('--c', T.css);
      el.innerHTML = '<span class="num">' + pad2(i + 1) + '</span><span class="nm"></span>';
      el.querySelector('.nm').textContent = s.name.replace(/（.*?）|\(.*?\)/g, '');
      el.addEventListener('click', function (ev) { ev.stopPropagation(); if (rk === routeId) userPick(i); });
      el.addEventListener('pointerenter', function () { if (rk === routeId) setHover(i); });
      el.addEventListener('pointerleave', function () { setHover(-1); });
      labelLayer.appendChild(el);

      var pin = { i: i, route: rk, spot: s, T: T, grp: grp, mat: mat, head: head, stem: stem, halo: halo, el: el, x: x, y: y, z: z, glow: 0, glowGoal: 0, hot: 0, hotGoal: 0, labelOn: false, top: T.h + T.r * 1.55 };
      pins.push(pin); pinsByRoute[rk].push(pin);
    });
  });

  // 当前站点的地面光晕 + 脉冲环 + 光柱
  var fx = (function () {
    var disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    disc.rotation.x = -Math.PI / 2;
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 15, 20, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    scene.add(disc, ring, beam);
    return { disc: disc, ring: ring, beam: beam, a: 0 };
  })();

  // ---------- 地理标注 ----------
  var geoLabels = [];
  function addGeo(text, cls, lon, lat, yOff, range) {
    var el = document.createElement('div');
    el.className = 'geo-label ' + cls; el.textContent = text;
    labelLayer.appendChild(el);
    var x = X(lon), z = Z(lat);
    geoLabels.push({ el: el, x: x, y: groundY(x, z) + (yOff || 0), z: z, range: range || [0, 999], on: false });
  }
  CITIES.forEach(function (c) { addGeo(c.n, 'city', c.lon, c.lat, 0.4, [26, 999]); });
  addGeo('南澳岛', 'city', 117.06, 23.43, 2.2, [26, 999]);
  addGeo('南海', 'sea', 116.95, 22.78, 0.2, [30, 999]);
  addGeo('汕头湾', 'sea', 116.74, 23.30, 0.2, [0, 70]);
  [['韩江', 116.60, 23.82], ['榕江', 116.44, 23.46], ['练江', 116.42, 23.26]].forEach(function (r) {
    var best = null, bd = 1e9;
    GEO.rivers.forEach(function (rv) {
      if (rv.n !== r[0]) return;
      for (var i = 0; i < rv.p.length; i += 2) {
        var d = Math.hypot(rv.p[i] - r[1], rv.p[i + 1] - r[2]);
        if (d < bd) { bd = d; best = [rv.p[i], rv.p[i + 1]]; }
      }
    });
    if (best && bd < 0.25) addGeo(r[0], 'river', best[0], best[1], 0.5, [24, 150]);
  });

  // ---------- 相机控制 ----------
  var cam = { tx: 0, ty: 0, tz: 4, dist: 152, az: 0, pol: 0.58 };
  var goal = { tx: 0, ty: 0, tz: 4, dist: 152, az: 0, pol: 0.58 };
  var tween = null;
  var LIM = { dMin: 20, dMax: 230, pMin: 0.14, pMax: 1.34 };
  var HOME = { tx: 0, ty: 0, tz: 4, dist: 152, az: 0, pol: 0.58 };
  var sbOpen = true, sbPx = 400, sbCur = 400;

  function clampGoal() {
    goal.dist = Math.min(LIM.dMax, Math.max(LIM.dMin, goal.dist));
    goal.pol = Math.min(LIM.pMax, Math.max(LIM.pMin, goal.pol));
    goal.tx = Math.min(SX / 2, Math.max(-SX / 2, goal.tx));
    goal.tz = Math.min(SY / 2, Math.max(-SY / 2, goal.tz));
  }
  function flyTo(p, dur, done) {
    tween = { t: 0, dur: dur || 1.5, from: { tx: cam.tx, ty: cam.ty, tz: cam.tz, dist: cam.dist, az: cam.az, pol: cam.pol }, to: p, done: done || null };
    goal.tx = p.tx; goal.ty = p.ty; goal.tz = p.tz; goal.dist = p.dist; goal.az = p.az; goal.pol = p.pol;
  }
  function stopTween() { if (tween) { tween = null; goal.tx = cam.tx; goal.ty = cam.ty; goal.tz = cam.tz; goal.dist = cam.dist; goal.az = cam.az; goal.pol = cam.pol; } }
  function ease(k) { return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; }
  function applyCamera() {
    var sp = Math.sin(cam.pol), cp = Math.cos(cam.pol);
    camera.position.set(cam.tx + cam.dist * sp * Math.sin(cam.az), cam.ty + cam.dist * cp, cam.tz + cam.dist * sp * Math.cos(cam.az));
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    camera.updateMatrixWorld();
  }

  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tmpV = new THREE.Vector3(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function setRay(clientX, clientY) {
    var r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function pick(clientX, clientY) {
    setRay(clientX, clientY);
    var hit = ray.intersectObjects(hitMeshes.filter(function (m) { return m.userData.route === routeId; }), false);
    return hit.length ? hit[0].object.userData.index : -1;
  }
  function groundPoint(clientX, clientY) {
    setRay(clientX, clientY);
    return ray.ray.intersectPlane(groundPlane, tmpV) ? tmpV.clone() : null;
  }

  // ---------- 交互状态 ----------
  var active = -1, hovered = -1;
  var tour = { playing: false, phase: 'idle', t0: 0, dwell: 5200, started: false, done: false, finished: false };
  var stats = { frames: 0, maxGap: 0, sizeChanges: 0, labelToggles: 0, last: 0, fps: 0 };

  function setHover(i) {
    if (hovered === i) return;
    hovered = i;
    canvas.classList.toggle('hot', i >= 0);
    pinsByRoute[routeId].forEach(function (p) { p.hotGoal = p.i === i ? 1 : 0; });
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function mins(m) { return m ? (m >= 60 ? (m / 60).toFixed(m % 60 ? 1 : 0) + ' 小时' : m + ' 分钟') : '—'; }

  // ---------- 侧栏内容 ----------
  var paneDetail = $('#paneDetail'), paneList = $('#paneList'), cards = { sights: [], food: [] }, intros = {};
  Object.keys(ROUTES).forEach(function (rk) {
    var R = ROUTES[rk], food = rk === 'food';
    var ic = document.createElement('article');
    ic.className = 'card intro' + (rk === routeId ? ' on' : '');
    ic.innerHTML =
      '<h2 style="margin-top:4px">' + (food ? '潮汕美食路线 · ' : '潮汕三市 · ') + R.spots.length + ' 站</h2>' +
      '<p class="sum">' + (food
        ? '从潮州西马路的小吃圈、官塘的牛肉火锅，到汕头老城的粽球、澄海的卤鹅和南澳的海鲜排档——按顺序吃一圈。'
        : '这是一张可以转动的立体沙盘：地形、海岸线、河道与高速都来自真实数据，每一站的照片都是实拍并标注了作者与许可。') + '</p>' +
      '<h3>怎么玩</h3><ul><li>点地图上的图钉或标签，右侧看' + (food ? '必点招牌与觅食 tips' : '实拍照片、看点与 tips') + '。</li><li>拖拽平移，滚轮或双指缩放，右键或双指旋转；右下角可回到全景。</li><li>点下方播放键自动逐站导览，到站时图钉会自己发光；按空格可暂停。</li></ul>' +
      '<div class="nav"><button data-act="start">▶ 开始' + (food ? '美食' : '自动') + '导览</button><button data-act="list">查看' + (food ? '全部美食站' : '全部景点') + '</button></div>' +
      '<p class="note">' + (food
        ? '美食站用菱形图钉：紫色高 = 必吃招牌，粉色矮 = 顺路一尝。照片是菜品实拍（来源逐张标注），不是店铺实景。'
        : '图钉高度与颜色代表层级：T1 必去地标（最高、金色）、T2 核心景点（中、珊瑚红）、T3 小众延伸（最低、青绿）。') + '</p>';
    paneDetail.appendChild(ic);
    intros[rk] = ic;
    ic.querySelector('[data-act="start"]').addEventListener('click', function () { playTour(); });
    ic.querySelector('[data-act="list"]').addEventListener('click', function () { showTab('list'); });

    R.spots.forEach(function (s, i) {
      var T = tierCfg(s), el = document.createElement('article');
      el.className = 'card'; el.style.setProperty('--c', T.css);
      var ph = s.photos.map(function (p, k) {
        return '<img alt="' + esc(s.name) + (food ? ' 招牌菜照片 ' : ' 实拍照片 ') + (k + 1) + '" src="' + p.src + '" decoding="async" ' + (k === 0 ? '' : 'style="display:none"') + '>';
      }).join('');
      var swap = s.photos.length > 1 ? '<div class="swap">' + s.photos.map(function (p, k) { return '<button data-k="' + k + '" class="' + (k === 0 ? 'on' : '') + '" aria-label="照片 ' + (k + 1) + '">' + (k + 1) + '</button>'; }).join('') + '</div>' : '';
      var credit = s.photos.map(function (p, k) {
        var link = p.commonsPage ? ' · <a href="' + esc(p.commonsPage) + '" target="_blank" rel="noopener noreferrer">Wikimedia Commons</a>' : '';
        var lic = p.licenseUrl ? ' · <a href="' + esc(p.licenseUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(p.license) + '</a>' : (p.license ? ' · ' + esc(p.license) : '');
        return '<div data-k="' + k + '" ' + (k === 0 ? '' : 'style="display:none"') + '>' + (food ? '菜品照片' : '照片') + (s.photos.length > 1 ? ' ' + (k + 1) : '') + ' · 摄影 ' + esc(p.author || '未署名') + link + lic + (p.takenAt ? ' · 拍摄于 ' + esc(p.takenAt) : '') + (p.note ? '<br><b style="color:#c9a15a;font-weight:600">注：' + esc(p.note) + '</b>' : '') + '</div>';
      }).join('');
      var items = food ? (s.dishes || []) : (s.highlights || []);
      el.innerHTML =
        '<div class="photo">' + ph + swap + '</div>' +
        '<div class="credit">' + credit + '</div>' +
        '<h2>' + esc(s.name) + '</h2>' +
        '<div class="tags"><span class="chip tier">' + (food ? (s.tier === 1 ? '必吃招牌' : '顺路一尝') : 'T' + s.tier + ' · ' + ({ 1: '必去地标', 2: '核心景点', 3: '小众延伸' })[s.tier]) + '</span><span class="chip">' + esc(s.city) + '</span>' +
        (food ? (s.bestTime ? '<span class="chip">' + esc(s.bestTime) + '</span>' : '') : (s.bestSeason ? '<span class="chip">' + esc(s.bestSeason) + '</span>' : '')) + '</div>' +
        '<p class="sum">' + esc(s.summary) + '</p>' +
        '<h3>' + (food ? '必点招牌' : '主要看点') + '</h3><ul>' + items.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') + '</ul>' +
        '<h3>' + (food ? '觅食 tips' : '游玩 tips') + '</h3><ul class="tips">' + (s.tips || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
        '<div class="meta"><div><div class="k">' + (food ? '建议停留' : '建议游玩') + '</div><div class="v">' + mins(s.visitMinutes) + '</div></div>' +
        '<div><div class="k">' + (food ? '最佳时段' : '最佳季节') + '</div><div class="v">' + esc((food ? s.bestTime : s.bestSeason) || (food ? '全天' : '全年')) + '</div></div></div>' +
        '<div class="coord">坐标 ' + s.lat.toFixed(4) + '°N, ' + s.lon.toFixed(4) + '°E' + (s.coordSource ? ' · 来源 ' + (({ 'commons-gps': '照片 GPS', wikipedia: '维基百科', nominatim: 'OpenStreetMap', knowledge: '公开资料' })[s.coordSource] || s.coordSource) : '') + '</div>' +
        '<div class="nav"><button data-act="prev">← 上一站</button><button data-act="next">下一站 →</button></div>';
      paneDetail.appendChild(el);
      cards[rk].push(el);
      el.querySelectorAll('img').forEach(function (im) { if (im.decode) im.decode().catch(function () {}); });
      var btns = el.querySelectorAll('.swap button');
      btns.forEach(function (b) {
        b.addEventListener('click', function () {
          var k = +b.dataset.k;
          btns.forEach(function (x) { x.classList.toggle('on', x === b); });
          el.querySelectorAll('.photo img').forEach(function (im, j) { im.style.display = j === k ? '' : 'none'; });
          el.querySelectorAll('.credit div').forEach(function (d, j) { d.style.display = j === k ? '' : 'none'; });
        });
      });
      el.querySelector('[data-act="prev"]').addEventListener('click', function () { step(-1, true); });
      el.querySelector('[data-act="next"]').addEventListener('click', function () { step(1, true); });
    });
  });

  var lists = {}, dotRows = {};
  Object.keys(ROUTES).forEach(function (rk) {
    var R = ROUTES[rk], html = '', city = '';
    R.spots.forEach(function (s, i) {
      if (s.city !== city) { city = s.city; html += '<div class="city-h">' + esc(city) + '</div>'; }
      html += '<button class="item" data-i="' + i + '" style="--c:' + tierCfg(s).css + '"><span class="idx">' + pad2(i + 1) + '</span><span class="th"><img alt="" src="' + s.photos[0].src + '" decoding="async"></span>' +
        '<span class="tx"><span class="n">' + esc(s.name) + '</span><span class="s">' + esc(s.summary) + '</span></span></button>';
    });
    html += '<p class="note">' + (rk === 'food'
      ? '共 ' + R.spots.length + ' 站美食。菱形图钉：紫色高 = 必吃招牌，粉色矮 = 顺路一尝。照片均为 Wikimedia Commons 的菜品实拍并按许可署名，非店铺实景。'
      : '共 ' + R.spots.length + ' 站。层级：T1 必去地标 · T2 核心景点 · T3 小众延伸（图钉高度与颜色即层级）。<br>照片均来自 Wikimedia Commons，按各自许可署名；地形为 SRTM/Terrarium 高程，河道与道路为 OpenStreetMap 数据。') + '</p>';
    var box = document.createElement('div');
    box.className = 'listbox' + (rk === routeId ? ' on' : '');
    box.innerHTML = html;
    paneList.appendChild(box);
    lists[rk] = box;
    box.querySelectorAll('.item').forEach(function (b) { b.addEventListener('click', function () { userPick(+b.dataset.i); showTab('detail'); }); });

    var row = document.createElement('div');
    row.className = 'dotsrow' + (rk === routeId ? ' on' : '');
    R.spots.forEach(function (s, i) {
      var d = document.createElement('i');
      d.style.setProperty('--c', tierCfg(s).css);
      d.title = pad2(i + 1) + ' ' + s.name;
      d.addEventListener('click', function () { userPick(i); });
      row.appendChild(d);
    });
    $('#tDots').appendChild(row);
    dotRows[rk] = row;
  });

  function showTab(which) {
    var d = which === 'detail';
    $('#tabDetail').classList.toggle('on', d); $('#tabList').classList.toggle('on', !d);
    $('#tabDetail').setAttribute('aria-selected', d); $('#tabList').setAttribute('aria-selected', !d);
    paneDetail.classList.toggle('on', d); paneList.classList.toggle('on', !d);
    $('#side .scroll').scrollTop = 0;
  }
  $('#tabDetail').addEventListener('click', function () { showTab('detail'); });
  $('#tabList').addEventListener('click', function () { showTab('list'); });

  function setSidebar(open) {
    sbOpen = open;
    document.body.classList.toggle('sb-off', !open);
    document.documentElement.style.setProperty('--sb-cur', open ? sbPx + 'px' : '0px');
  }
  $('#bClose').addEventListener('click', function () { setSidebar(false); });
  $('#open').addEventListener('click', function () { setSidebar(true); });

  // ---------- 选中 / 导览 ----------
  function updateTourUI() {
    var s = SPOTS[active], R = ROUTES[routeId];
    $('#tK').textContent = R.name + ' · ' + (tour.playing ? '播放中' : tour.done ? '已完成' : tour.started ? '已暂停' : '未开始') + (s ? ' · ' + pad2(active + 1) + ' / ' + pad2(SPOTS.length) : '');
    $('#tV').textContent = s ? s.name : '点击播放，从第一站开始';
    $('#tPlayIcon').innerHTML = tour.playing ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
    $('#tPlay').setAttribute('aria-label', tour.playing ? '暂停导览' : '播放导览');
    var dots = dotRows[routeId].children;
    for (var i = 0; i < dots.length; i++) { dots[i].classList.toggle('on', i === active); dots[i].classList.toggle('done', i < active); }
    if (!tour.playing) $('#tBar').style.width = '0%';
  }

  function select(i, opts) {
    opts = opts || {};
    var R = ROUTES[routeId];
    if (i < 0 || i >= R.spots.length) return;
    active = i;
    var list = pinsByRoute[routeId];
    list.forEach(function (p) { p.glowGoal = p.i === i ? 1 : 0; });
    Object.keys(intros).forEach(function (k) { intros[k].classList.toggle('on', k === routeId && false); });
    Object.keys(cards).forEach(function (k) { cards[k].forEach(function (c, k2) { c.classList.toggle('on', k === routeId && k2 === i); }); });
    lists[routeId].querySelectorAll('.item').forEach(function (b) { b.classList.toggle('on', +b.dataset.i === i); });
    list.forEach(function (p) { p.el.classList.toggle('active', p.i === i); });
    var p = list[i], s = R.spots[i];
    fx.disc.position.set(p.x, p.y + 0.12, p.z);
    fx.disc.scale.set(p.T.r * 9, p.T.r * 9, 1);
    fx.disc.material.color.setHex(p.T.color);
    fx.ring.position.set(p.x, p.y + 0.14, p.z);
    fx.ring.material.color.setHex(p.T.color);
    fx.beam.position.set(p.x, p.y + 7.5, p.z);
    fx.beam.material.color.setHex(p.T.color);
    if (opts.fly !== false) {
      var d = s.tier === 1 ? 50 : s.tier === 2 ? 46 : 43;
      flyTo({ tx: p.x, ty: p.y + p.T.h * 0.5, tz: p.z, dist: d, az: opts.az != null ? opts.az : cam.az, pol: opts.pol != null ? opts.pol : 0.84 }, opts.dur || 1.5, function () {
        if (tour.playing) { tour.phase = 'dwell'; tour.t0 = performance.now(); }
      });
    }
    if (opts.scroll !== false) $('#side .scroll').scrollTop = 0;
    updateTourUI();
  }

  function pauseTour() {
    if (!tour.playing) return;
    tour.playing = false; tour.phase = 'idle';
    updateTourUI();
  }
  function playTour() {
    tour.playing = true; tour.started = true; tour.done = false;
    select(active < 0 || tour.finished ? 0 : active, { az: -0.32 });
    tour.finished = false;
    updateTourUI();
  }
  function step(dir, byUser) {
    var n = SPOTS.length, i = active < 0 ? (dir > 0 ? 0 : n - 1) : (active + dir + n) % n;
    if (byUser) pauseTour();
    select(i, { az: tour.playing ? -0.32 : cam.az });
  }
  function userPick(i) { pauseTour(); select(i); }
  function goHome() {
    pauseTour();
    flyTo({ tx: HOME.tx, ty: HOME.ty, tz: HOME.tz, dist: HOME.dist, az: HOME.az, pol: HOME.pol }, 1.4);
  }
  $('#tPlay').addEventListener('click', function () { if (tour.playing) pauseTour(); else playTour(); });
  $('#tPrev').addEventListener('click', function () { step(-1, true); });
  $('#tNext').addEventListener('click', function () { step(1, true); });
  $('#bHome').addEventListener('click', goHome);
  $('#bNorth').addEventListener('click', function () { stopTween(); goal.az = 0; });
  $('#bIn').addEventListener('click', function () { stopTween(); goal.dist *= 0.78; clampGoal(); });
  $('#bOut').addEventListener('click', function () { stopTween(); goal.dist *= 1.28; clampGoal(); });

  // ---------- 路线切换 ----------
  function setRoute(rk, opts) {
    if (!ROUTES[rk] || rk === routeId) return;
    pauseTour();
    routeId = rk; SPOTS = ROUTES[rk].spots;
    active = -1; hovered = -1;
    tour.started = false; tour.done = false; tour.finished = false; tour.phase = 'idle';
    pins.forEach(function (p) {
      p.grp.visible = p.route === rk; p.glowGoal = 0; p.hotGoal = 0;
      if (p.route !== rk) { p.labelOn = false; p.el.classList.remove('on', 'active'); }
    });
    Object.keys(routeMeshes).forEach(function (k) { routeMeshes[k].mesh.visible = k === rk; });
    Object.keys(lists).forEach(function (k) { lists[k].classList.toggle('on', k === rk); dotRows[k].classList.toggle('on', k === rk); });
    Object.keys(intros).forEach(function (k) { intros[k].classList.toggle('on', k === rk); });
    Object.keys(cards).forEach(function (k) { cards[k].forEach(function (c) { c.classList.remove('on'); }); });
    document.querySelectorAll('#routes button').forEach(function (b) { b.classList.toggle('on', b.dataset.r === rk); b.setAttribute('aria-pressed', b.dataset.r === rk); });
    document.querySelectorAll('#legend .lg').forEach(function (d) { d.classList.toggle('on', d.dataset.r === rk); });
    $('#tabList').textContent = ROUTES[rk].listLabel;
    fx.a = 0;
    updateTourUI();
    if (!opts || opts.fly !== false) goHome();
  }
  document.querySelectorAll('#routes button').forEach(function (b) { b.addEventListener('click', function () { setRoute(b.dataset.r); }); });

  // ---------- 指针 / 滚轮 / 键盘 ----------
  var ptrs = new Map(), drag = null, pinch = null, hoverPending = null;
  function panBy(dx, dy) {
    var k = (cam.dist * 2 * Math.tan((camera.fov * Math.PI) / 360)) / canvas.clientHeight;
    var ca = Math.cos(cam.az), sa = Math.sin(cam.az);
    goal.tx += (-dx * ca + dy * sa * 1.15) * k;
    goal.tz += (dx * sa + dy * ca * 1.15) * k;
    clampGoal();
  }
  canvas.addEventListener('pointerdown', function (e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件无捕获目标时忽略 */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopTween();
    if (tour.playing) pauseTour();
    if (ptrs.size === 1) {
      drag = { x0: e.clientX, y0: e.clientY, moved: false, t: performance.now(), mode: (e.button === 2 || e.ctrlKey || e.metaKey || e.shiftKey) ? 'rotate' : 'pan', id: e.pointerId };
    } else if (ptrs.size === 2) {
      var a = [...ptrs.values()];
      pinch = { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), ang: Math.atan2(a[1].y - a[0].y, a[1].x - a[0].x), mx: (a[0].x + a[1].x) / 2, my: (a[0].y + a[1].y) / 2, d0: goal.dist };
      drag = null;
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = ptrs.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') hoverPending = { x: e.clientX, y: e.clientY }; return; }
    var dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && ptrs.size === 2) {
      var a = [...ptrs.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), ang = Math.atan2(a[1].y - a[0].y, a[1].x - a[0].x), mx = (a[0].x + a[1].x) / 2, my = (a[0].y + a[1].y) / 2;
      if (pinch.d > 0) goal.dist = pinch.d0 * (pinch.d / d);
      var da = ang - pinch.ang;
      if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
      goal.az -= da;
      panBy(mx - pinch.mx, my - pinch.my);
      clampGoal();
      pinch.d = d; pinch.ang = ang; pinch.mx = mx; pinch.my = my;
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) { drag.moved = true; canvas.classList.add('dragging'); setHover(-1); }
    if (!drag.moved) return;
    if (drag.mode === 'rotate') { goal.az -= dx * 0.0055; goal.pol -= dy * 0.0055; clampGoal(); }
    else panBy(dx, dy);
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      var wasClick = !drag.moved && performance.now() - drag.t < 600 && e.type === 'pointerup';
      canvas.classList.remove('dragging');
      drag = null;
      if (wasClick) { var i = pick(e.clientX, e.clientY); if (i >= 0) userPick(i); }
    }
  }
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('pointerleave', function () { if (!ptrs.size) setHover(-1); });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    stopTween();
    if (tour.playing) pauseTour();
    var old = goal.dist, k = Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0016);
    var gp = e.ctrlKey ? null : groundPoint(e.clientX, e.clientY);
    goal.dist = old * k; clampGoal();
    if (gp) {
      var f = 1 - goal.dist / old;
      goal.tx += (gp.x - goal.tx) * f; goal.tz += (gp.z - goal.tz) * f; clampGoal();
    }
  }, { passive: false });

  window.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    var k = e.key;
    if (k === 'ArrowRight') { step(1, true); e.preventDefault(); }
    else if (k === 'ArrowLeft') { step(-1, true); e.preventDefault(); }
    else if (k === ' ') { if (tour.playing) pauseTour(); else playTour(); e.preventDefault(); }
    else if (k === 'Escape') setSidebar(!sbOpen);
    else if (k === 'r' || k === 'R') goHome();
    else if (k === 'n' || k === 'N') { stopTween(); goal.az = 0; }
    else if (k === '1') setRoute('sights');
    else if (k === '2') setRoute('food');
    else if (k === '+' || k === '=') { stopTween(); goal.dist *= 0.8; clampGoal(); }
    else if (k === '-' || k === '_') { stopTween(); goal.dist *= 1.25; clampGoal(); }
  });

  // ---------- 尺寸 ----------
  var vw = 0, vh = 0;
  function resize(force) {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (!force && w === vw && h === vh) return;
    if (vw) stats.sizeChanges++;
    vw = w; vh = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    sbPx = $('#side').offsetWidth || 400;
    document.documentElement.style.setProperty('--sb-cur', sbOpen ? sbPx + 'px' : '0px');
    if (!stats.frames) sbCur = sbOpen ? sbPx : 0;
    applyViewOffset();
  }
  function applyViewOffset() { camera.setViewOffset(vw, vh, sbCur / 2, 0, vw, vh); }
  window.addEventListener('resize', function () { resize(false); });

  // ---------- 主循环 ----------
  var clock = performance.now();
  var v3 = new THREE.Vector3();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - clock) / 1000);
    clock = now;
    if (stats.last) stats.maxGap = Math.max(stats.maxGap, now - stats.last);
    stats.last = now; stats.frames++;
    stats.fps = lerp(stats.fps || 60, 1 / Math.max(dt, 0.001), 0.08);

    // 侧栏偏移（平滑），展开/收起时画布不重排
    var sbGoal = sbOpen ? sbPx : 0;
    if (Math.abs(sbCur - sbGoal) > 0.5) { sbCur += (sbGoal - sbCur) * (1 - Math.exp(-dt * 14)); if (Math.abs(sbCur - sbGoal) < 1) sbCur = sbGoal; applyViewOffset(); }

    // 相机
    if (tween) {
      tween.t += dt / tween.dur;
      var k = ease(Math.min(1, tween.t)), f = tween.from, t = tween.to;
      cam.tx = lerp(f.tx, t.tx, k); cam.ty = lerp(f.ty, t.ty, k); cam.tz = lerp(f.tz, t.tz, k);
      cam.dist = lerp(f.dist, t.dist, k); cam.az = lerp(f.az, t.az, k); cam.pol = lerp(f.pol, t.pol, k);
      if (tween.t >= 1) { var cb = tween.done; tween = null; if (cb) cb(); }
    } else {
      var a = 1 - Math.exp(-dt * 13);
      cam.tx += (goal.tx - cam.tx) * a; cam.ty += (goal.ty - cam.ty) * a; cam.tz += (goal.tz - cam.tz) * a;
      cam.dist += (goal.dist - cam.dist) * a; cam.az += (goal.az - cam.az) * a; cam.pol += (goal.pol - cam.pol) * a;
    }
    applyCamera();

    // 导览
    if (tour.playing && tour.phase === 'dwell') {
      var pr = Math.min(1, (now - tour.t0) / tour.dwell);
      $('#tBar').style.width = (pr * 100).toFixed(1) + '%';
      if (pr >= 1) {
        if (active + 1 < SPOTS.length) { tour.phase = 'fly'; select(active + 1, { az: -0.32, dur: 1.7 }); }
        else { tour.playing = false; tour.phase = 'idle'; tour.done = true; tour.finished = true; $('#tBar').style.width = '0%'; updateTourUI(); }
      }
    }

    // 图钉发光 / 悬停
    var pulse = 0.5 + 0.5 * Math.sin(now * 0.0042);
    var list = pinsByRoute[routeId];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      p.glow += (p.glowGoal - p.glow) * (1 - Math.exp(-dt * 7));
      p.hot += (p.hotGoal - p.hot) * (1 - Math.exp(-dt * 12));
      var g = p.glow;
      p.mat.emissiveIntensity = 0.22 + g * (1.25 + 0.6 * pulse) + p.hot * 0.3;
      p.halo.material.opacity = g * (0.42 + 0.2 * pulse) + p.hot * 0.14;
      p.head.scale.setScalar(1 + g * (0.1 + 0.05 * pulse) + p.hot * 0.12);
    }
    fx.a += ((active >= 0 ? 1 : 0) - fx.a) * (1 - Math.exp(-dt * 6));
    if (active >= 0) {
      var pa = list[active], rr = ((now % 2000) / 2000);
      fx.ring.scale.setScalar(pa.T.r * (1.5 + rr * 3.0));
      fx.ring.material.opacity = fx.a * (1 - rr) * 0.5;
      fx.disc.material.opacity = fx.a * (0.26 + 0.1 * pulse);
      fx.beam.material.opacity = fx.a * (0.2 + 0.08 * pulse);
    } else { fx.ring.material.opacity = 0; fx.disc.material.opacity = 0; fx.beam.material.opacity = 0; }

    Object.keys(routeMeshes).forEach(function (rk) { routeMeshes[rk].tex.offset.x = -(now * 0.00035) % 1; });

    if (hoverPending) { setHover(pick(hoverPending.x, hoverPending.y)); hoverPending = null; }

    renderer.render(scene, camera);

    // 标签（只改 transform，不重建 DOM；按优先级避让，带滞回避免闪烁）
    var placed = [];
    for (var oi = 0; oi < list.length; oi++) {
      var q = list[oi], pri = q.i === active || q.i === hovered;
      v3.set(q.x, q.y + q.top + q.T.r * 0.9, q.z).project(camera);
      var sx = (v3.x * 0.5 + 0.5) * vw, sy = (-v3.y * 0.5 + 0.5) * vh;
      var vis = v3.z < 1 && v3.z > -1 && sx > -40 && sx < vw + 40 && sy > 10 && sy < vh + 30;
      var eligible = vis && (pri || q.spot.tier === 1 || (q.spot.tier === 2 && cam.dist < 105) || cam.dist < 64);
      if (!q.w) { q.w = q.el.offsetWidth || 120; q.h = q.el.offsetHeight || 24; }
      var blocked = false;
      if (eligible) {
        var rx0 = sx - q.w / 2 - 5, ry0 = sy - q.h - 4, rx1 = sx + q.w / 2 + 5, ry1 = sy + 2;
        if (!pri) for (var k2 = 0; k2 < placed.length; k2++) {
          var r = placed[k2];
          if (rx0 < r[2] && rx1 > r[0] && ry0 < r[3] && ry1 > r[1]) { blocked = true; break; }
        }
        if (!blocked) placed.push([rx0, ry0, rx1, ry1]);
      }
      if (eligible && !blocked) { q.ok = (q.ok || 0) + 1; q.bad = 0; if (!q.labelOn && (q.ok >= 5 || pri)) { q.labelOn = true; q.el.classList.add('on'); stats.labelToggles++; } }
      else if (eligible && blocked) { q.bad = (q.bad || 0) + 1; q.ok = 0; if (q.labelOn && q.bad >= 16) { q.labelOn = false; q.el.classList.remove('on'); stats.labelToggles++; } }
      else { q.ok = 0; q.bad = 0; if (q.labelOn) { q.labelOn = false; q.el.classList.remove('on'); stats.labelToggles++; } }
      if (q.labelOn) q.el.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0) translate(-50%,-100%)';
    }
    for (var m = 0; m < geoLabels.length; m++) {
      var gl = geoLabels[m];
      v3.set(gl.x, gl.y, gl.z).project(camera);
      var gon = v3.z < 1 && cam.dist >= gl.range[0] && cam.dist <= gl.range[1] && Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.1;
      if (gon !== gl.on) { gl.on = gon; gl.el.classList.toggle('on', gon); }
      if (gon) gl.el.style.transform = 'translate3d(' + ((v3.x * 0.5 + 0.5) * vw).toFixed(1) + 'px,' + ((-v3.y * 0.5 + 0.5) * vh).toFixed(1) + 'px,0) translate(-50%,-50%)';
    }
    $('#bNorth').firstElementChild.style.transform = 'rotate(' + ((-cam.az * 180) / Math.PI).toFixed(1) + 'deg)';
    if (document.body.classList.contains('fps-on')) $('#fps').textContent = 'fps ' + stats.fps.toFixed(0) + '  frames ' + stats.frames + '  maxGap ' + stats.maxGap.toFixed(0) + 'ms\nsize changes ' + stats.sizeChanges + '  label toggles ' + stats.labelToggles;
  }

  // ---------- 启动 ----------
  resize(true);
  applyCamera();
  if (qs.get('fps')) document.body.classList.add('fps-on');
  if (qs.get('route') === 'food') setRoute('food', { fly: false });
  if (qs.get('sidebar') === '0') { setSidebar(false); sbCur = 0; applyViewOffset(); }
  if (qs.get('station')) select(Math.min(SPOTS.length - 1, Math.max(0, +qs.get('station') - 1)), { dur: 0.01 });
  updateTourUI();
  requestAnimationFrame(frame);
  if (qs.get('autoplay')) setTimeout(function () { playTour(); }, 700);

  // ---------- 调试 / 验收钩子 ----------
  window.__map = {
    routes: ROUTES,
    pins: pins,
    stats: stats,
    select: function (i, o) { select(i, o); },
    play: playTour, pause: pauseTour,
    setSidebar: setSidebar, setRoute: setRoute,
    state: function () {
      var list = pinsByRoute[routeId];
      return {
        route: routeId, counts: { sights: ROUTES.sights.spots.length, food: ROUTES.food.spots.length },
        active: active, playing: tour.playing, phase: tour.phase, started: tour.started, done: tour.done,
        cam: { tx: cam.tx, ty: cam.ty, tz: cam.tz, dist: cam.dist, az: cam.az, pol: cam.pol },
        goal: goal, tween: !!tween,
        sidebar: { open: sbOpen, px: sbPx, cur: sbCur },
        canvas: { w: vw, h: vh, dpr: renderer.getPixelRatio(), bufW: canvas.width, bufH: canvas.height },
        stats: { frames: stats.frames, fps: +stats.fps.toFixed(1), maxGap: +stats.maxGap.toFixed(1), sizeChanges: stats.sizeChanges, labelToggles: stats.labelToggles },
        pins: list.map(function (p) {
          var v = new THREE.Vector3(p.x, p.y + p.T.h + p.T.r * 0.55, p.z).project(camera);
          return {
            id: p.spot.id, tier: p.spot.tier, emissive: +p.mat.emissiveIntensity.toFixed(3), glow: +p.glow.toFixed(3),
            screen: [+((v.x * 0.5 + 0.5) * vw).toFixed(1), +((-v.y * 0.5 + 0.5) * vh).toFixed(1)], behind: v.z >= 1,
            label: p.labelOn, labelActive: p.el.classList.contains('active'), height: p.T.h, visible: p.grp.visible
          };
        }),
        labels: list.map(function (p) { var r = p.el.getBoundingClientRect(); return { id: p.spot.id, on: p.labelOn, x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), op: getComputedStyle(p.el).opacity }; }),
        routeMesh: Object.keys(routeMeshes).reduce(function (a, k) { a[k] = routeMeshes[k].mesh.visible; return a; }, {})
      };
    }
  };
})();
