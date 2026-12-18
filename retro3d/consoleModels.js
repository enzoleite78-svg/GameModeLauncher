/* Modelos 3D procedurais dos consoles para a estante Retrô (Museu).
   Feitos só com primitivas do three.js: nenhum arquivo .glb, nenhuma logo ou marca, só o formato e as cores.
   Medidas reais em milímetros; build() devolve um Group em metros, base em y=0, centralizado, frente para +z.
   Uso: const m = ConsoleModels.build('ps1', THREE, RoundedBoxGeometry); m.userData.size -> Vector3 (m). */
(function (root) {
  const LIST = [
    { id: 'ps1', name: 'PlayStation', maker: 'Sony', kind: 'mesa' },
    { id: 'ps2', name: 'PlayStation 2', maker: 'Sony', kind: 'mesa' },
    { id: 'ps3', name: 'PlayStation 3', maker: 'Sony', kind: 'mesa' },
    { id: 'ps4', name: 'PlayStation 4', maker: 'Sony', kind: 'mesa' },
    { id: 'ps5', name: 'PlayStation 5', maker: 'Sony', kind: 'mesa' },
    { id: 'psp', name: 'PSP', maker: 'Sony', kind: 'portatil' },
    { id: 'vita', name: 'PS Vita', maker: 'Sony', kind: 'portatil' },
    { id: 'xbox', name: 'Xbox', maker: 'Microsoft', kind: 'mesa' },
    { id: 'x360', name: 'Xbox 360', maker: 'Microsoft', kind: 'mesa' },
    { id: 'xone', name: 'Xbox One', maker: 'Microsoft', kind: 'mesa' },
    { id: 'xsx', name: 'Xbox Series X', maker: 'Microsoft', kind: 'mesa' },
    { id: 'xss', name: 'Xbox Series S', maker: 'Microsoft', kind: 'mesa' },
    { id: 'nes', name: 'NES', maker: 'Nintendo', kind: 'mesa' },
    { id: 'snes', name: 'Super Nintendo', maker: 'Nintendo', kind: 'mesa' },
    { id: 'n64', name: 'Nintendo 64', maker: 'Nintendo', kind: 'mesa' },
    { id: 'gc', name: 'GameCube', maker: 'Nintendo', kind: 'mesa' },
    { id: 'wii', name: 'Wii', maker: 'Nintendo', kind: 'mesa' },
    { id: 'wiiu', name: 'Wii U', maker: 'Nintendo', kind: 'mesa' },
    { id: 'switch', name: 'Switch', maker: 'Nintendo', kind: 'mesa' },
    { id: 'switch2', name: 'Switch 2', maker: 'Nintendo', kind: 'mesa' },
    { id: 'gb', name: 'Game Boy', maker: 'Nintendo', kind: 'portatil' },
    { id: 'gbc', name: 'Game Boy Color', maker: 'Nintendo', kind: 'portatil' },
    { id: 'gba', name: 'Game Boy Advance', maker: 'Nintendo', kind: 'portatil' },
    { id: 'gbasp', name: 'Game Boy Advance SP', maker: 'Nintendo', kind: 'portatil' },
    { id: 'nds', name: 'Nintendo DS', maker: 'Nintendo', kind: 'portatil' },
    { id: 'n3ds', name: 'Nintendo 3DS', maker: 'Nintendo', kind: 'portatil' },
  ];

  function kit(THREE, RB) {
    const mats = new Map();
    const mat = (c, o = {}) => {
      const key = c + JSON.stringify(o);
      if (!mats.has(key)) mats.set(key, new THREE.MeshPhysicalMaterial({
        color: c, roughness: o.r ?? .55, metalness: o.m ?? 0, clearcoat: o.cc ?? 0, clearcoatRoughness: .25,
        transparent: o.op != null, opacity: o.op ?? 1, emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1,
      }));
      return mats.get(key);
    };
    const SCREEN = { r: .12, cc: 1, e: 0x1c2c4c, ei: .5 };
    const mesh = (geo, c, o) => new THREE.Mesh(geo, typeof c === 'string' || typeof c === 'number' ? mat(c, o) : c);
    const k = {
      THREE, mat, SCREEN,
      at(g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; },
      // caixa com cantos arredondados (raio limitado à metade da menor medida)
      b(w, h, d, r, c, o) {
        const rr = Math.min(r, w / 2, h / 2, d / 2) * .98;
        return mesh(rr > .3 ? new RB(w, h, d, 3, rr) : new THREE.BoxGeometry(w, h, d), c, o);
      },
      cy: (r, h, c, o, s = 32) => mesh(new THREE.CylinderGeometry(r, r, h, s), c, o), // eixo vertical
      cz(r, h, c, o, s = 32) { const m = mesh(new THREE.CylinderGeometry(r, r, h, s), c, o); m.geometry.rotateX(Math.PI / 2); return m; }, // eixo para a frente
      // placa de contorno livre (raios por canto: sup-esq, sup-dir, inf-dir, inf-esq), espessura no eixo z
      slab(w, h, t, rad, c, o) {
        const bev = Math.min(2, t / 4), W = w - 2 * bev, H = h - 2 * bev, x = -W / 2, y = -H / 2;
        const [tl, tr, br, bl] = (Array.isArray(rad) ? rad : [rad, rad, rad, rad]).map(v => Math.max(.01, Math.min(v - bev, W / 2, H / 2)));
        const s = new THREE.Shape();
        s.moveTo(x + bl, y); s.lineTo(x + W - br, y); s.quadraticCurveTo(x + W, y, x + W, y + br);
        s.lineTo(x + W, y + H - tr); s.quadraticCurveTo(x + W, y + H, x + W - tr, y + H);
        s.lineTo(x + tl, y + H); s.quadraticCurveTo(x, y + H, x, y + H - tl);
        s.lineTo(x, y + bl); s.quadraticCurveTo(x, y, x + bl, y);
        const geo = new THREE.ExtrudeGeometry(s, { depth: t - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 12 });
        geo.translate(0, 0, -(t - 2 * bev) / 2);
        return mesh(geo, c, o);
      },
      screen(w, h) { return k.b(w, h, .8, .4, '#0b0f1c', SCREEN); },
      // cruz direcional: na frente (face +z) ou em cima (face +y)
      dpad(g, s, x, y, z, c = '#1d1d20', top = false) {
        const a = top ? k.b(s, 2.4, s / 3, .5, c) : k.b(s, s / 3, 2.4, .5, c), b2 = top ? k.b(s / 3, 2.4, s, .5, c) : k.b(s / 3, s, 2.4, .5, c);
        k.at(g, a, x, y, z); k.at(g, b2, x, y, z);
      },
      // 4 botões em losango
      face4(g, s, r, x, y, z, c = '#c9c9cf', top = false) {
        for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) top ? k.at(g, k.cy(r, 2.4, c), x + dx * s, y, z - dy * s) : k.at(g, k.cz(r, 2.4, c), x + dx * s, y + dy * s, z);
      },
      led(g, x, y, z, c = '#ff2a2a') { k.at(g, k.cz(1.6, 1.2, c, { e: c, ei: 1.4 }), x, y, z); },
      shear(g, kz) { // inclina o grupo inteiro (perfil em paralelogramo), assando posições na geometria
        const S = new THREE.Matrix4().makeShear(0, 0, 0, kz, 0, 0);
        g.children.forEach(m => { m.updateMatrix(); m.geometry = m.geometry.clone(); m.geometry.applyMatrix4(m.matrix); m.geometry.applyMatrix4(S); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.set(1, 1, 1); });
      },
      // portátil de abrir: metade de baixo deitada, tampa aberta inclinada para trás
      clam(g, w, d, t, c, o, bottom, top, lean = -.24) {
        k.at(g, k.b(w, t, d, 4, c, o), 0, t / 2, 0);
        bottom(t);
        const hinge = new THREE.Group(); hinge.position.set(0, t, -d / 2); hinge.rotation.x = lean; g.add(hinge);
        k.at(hinge, k.b(w, d, t, 4, c, o), 0, d / 2, t / 2);
        k.at(g, k.cy(t / 2, w * .9, c, o), 0, t, -d / 2, 0, 0, Math.PI / 2);
        top(hinge, t);
      },
    };
    return k;
  }

  const B = {
    ps1(k, g) {
      const G = '#c4c2bc', D = '#2a2a2e';
      k.at(g, k.b(270, 60, 188, 6, G), 0, 30, 0);
      k.at(g, k.cy(66, 3, '#b8b6b0'), -38, 61, -4); k.at(g, k.cy(68, 1, '#8e8c87'), -38, 60.2, -4);
      k.at(g, k.cy(13, 4, '#a3a19c'), 82, 61, -34); k.at(g, k.cy(9, 4, '#a3a19c'), 82, 61, 14); k.at(g, k.cy(9, 4, '#a3a19c'), 112, 61, 14);
      for (const x of [-62, 62]) { k.at(g, k.b(40, 16, 4, 3, D), x, 20, 94); k.at(g, k.b(34, 5, 3, 1, '#1a1a1c'), x, 42, 94.5); }
      k.led(g, 112, 40, 94.5, '#3cff6a');
    },
    ps2(k, g) {
      const C = '#1b1c20';
      k.at(g, k.b(301, 78, 182, 3, C), 0, 39, 0);
      k.at(g, k.b(250, 3, 3, 1, '#0c0c0e'), 10, 56, 91.5);
      k.at(g, k.b(304, 4, 172, 1, '#24252a'), 0, 30, 0);
      for (let i = 0; i < 9; i++) k.at(g, k.b(2.5, 1.5, 170, .4, '#111114'), -138 + i * 7, 78.6, 0);
      for (const x of [-112, -78]) { k.at(g, k.b(26, 12, 3, 2, '#0e0e10'), x, 15, 91.5); k.at(g, k.b(22, 4, 3, 1, '#0e0e10'), x, 26, 91.5); }
      k.at(g, k.cz(5, 3, '#2b5fd9', { e: 0x0a2a88 }), 128, 60, 91.5); k.at(g, k.cz(5, 3, '#2fb35a', { e: 0x0a5a22 }), 128, 46, 91.5);
    },
    ps3(k, g) {
      const C = '#0d0d0f', o = { cc: 1, r: .15 };
      k.at(g, k.b(325, 64, 274, 8, C, o), 0, 32, 0);
      k.at(g, k.b(320, 46, 262, 22, C, o), 0, 74, -4);
      k.at(g, k.b(322, 14, 3, 1.5, '#b9bbc1', { m: .9, r: .25 }), 0, 50, 137);
      k.at(g, k.b(150, 2.5, 2, 0, '#000'), -40, 50, 138.6);
      k.led(g, 140, 50, 138.6, '#3cff6a');
    },
    ps4(k, g) {
      const s = new k.THREE.Group();
      k.at(s, k.b(262, 22, 290, 2, '#121316'), 0, -14, 0);
      k.at(s, k.b(275, 28, 305, 2, '#17181b'), 0, 12, 0);
      k.at(s, k.b(100, 1.5, 300, .5, '#08080a', { cc: 1, r: .08 }), -87, 26.6, 0);
      k.at(s, k.b(3, 1.6, 300, .5, '#3d7dff', { e: 0x2a5cff, ei: 2 }), -35, 26.6, 0);
      k.at(s, k.b(265, 2, 2, 0, '#05050a'), 0, -2, 152);
      k.shear(s, .38); s.position.y = 26.5; g.add(s);
    },
    ps5(k, g) {
      const W = '#f2f2f0', o = { r: .35, cc: .4 };
      k.at(g, k.b(360, 66, 230, 8, '#0e0e10'), 0, 52, 0);
      k.at(g, k.b(390, 18, 260, 8, W, o), 0, 94, 0);
      k.at(g, k.b(390, 18, 260, 8, W, o), 0, 10, 0);
      k.at(g, k.b(300, 3, 2, 0, '#000'), 0, 46, 116);
      k.at(g, k.b(380, 1.5, 1.5, 0, '#4f8cff', { e: 0x3f7cff, ei: 2 }), 0, 83.5, 128);
      k.at(g, k.b(380, 1.5, 1.5, 0, '#4f8cff', { e: 0x3f7cff, ei: 2 }), 0, 20.5, 128);
    },
    psp(k, g) {
      const C = '#141416', y = 37, z = 11.5;
      k.at(g, k.slab(170, 74, 23, 30, C, { cc: .9, r: .2 }), 0, y, 0);
      k.at(g, k.screen(95, 54), 0, y + 4, z + .5);
      k.dpad(g, 17, -64, y + 10, z + 1);
      k.at(g, k.cz(6, 2.4, '#2a2a2e'), -64, y - 20, z + 1);
      k.face4(g, 9, 4.2, 64, y + 10, z + 1, '#2c2c31');
      for (const x of [20, 34]) k.at(g, k.b(9, 3, 2, 1, '#2c2c31'), x, y - 31, z + 1);
    },
    vita(k, g) {
      const C = '#121214', y = 41.5, z = 9.5;
      k.at(g, k.slab(182, 83, 19, 40, C, { cc: .9, r: .2 }), 0, y, 0);
      k.at(g, k.screen(110, 63), 0, y, z + .4);
      k.dpad(g, 15, -71, y + 14, z + 1);
      k.face4(g, 8, 3.8, 71, y + 14, z + 1, '#2c2c31');
      for (const x of [-71, 71]) { k.at(g, k.cz(6.5, 4, '#202024'), x, y - 18, z + 2); k.at(g, k.cz(7.5, 1, '#0a0a0b'), x, y - 18, z + .5); }
    },
    xbox(k, g) {
      const C = '#1c1d20';
      k.at(g, k.b(320, 100, 260, 10, C), 0, 50, 0);
      k.at(g, k.b(250, 10, 200, 8, '#222327'), 0, 102, -10);
      const jewel = k.at(g, new k.THREE.Mesh(new k.THREE.SphereGeometry(30, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), k.mat('#3fbf3f', { e: 0x1a8a1a, ei: .8, cc: 1, r: .1 })), 0, 106, -10);
      jewel.scale.y = .35;
      k.at(g, k.b(170, 12, 4, 2, '#111214'), 0, 72, 130);
      for (const x of [-105, -75, 75, 105]) k.at(g, k.b(22, 12, 4, 2, '#6b6d72'), x, 24, 130);
      k.at(g, k.cz(6, 3, '#55585e'), -60, 72, 131); k.at(g, k.cz(6, 3, '#55585e'), 60, 72, 131);
    },
    x360(k, g) {
      const C = '#ecece8';
      k.at(g, k.b(309, 83, 258, 12, C, { cc: .3 }), 0, 41.5, 0);
      for (const x of [-155, 155]) k.at(g, k.b(3, 58, 200, 1, '#c3c4c0'), x, 41.5, 0);
      k.at(g, k.b(160, 2, 2, 0, '#2b2b2e'), -30, 55, 129);
      k.at(g, k.cz(10, 3, '#d9dad6'), 112, 40, 129.5);
      for (let i = 0; i < 4; i++) {
        const seg = new k.THREE.Mesh(new k.THREE.TorusGeometry(14, 1.8, 8, 16, Math.PI / 2 - .25), k.mat('#43e65a', { e: 0x22cc44, ei: 1.6 }));
        k.at(g, seg, 112, 40, 129.5, 0, 0, i * Math.PI / 2 + .12);
      }
      k.at(g, k.b(30, 14, 2, 1, '#dcddd9'), -120, 28, 129.5);
    },
    xone(k, g) {
      k.at(g, k.b(140, 80, 263, 4, '#0d0d0e', { cc: 1, r: .1 }), -101.5, 40, 0);
      k.at(g, k.b(203, 80, 263, 4, '#17171a'), 71.5, 40, 0);
      for (let i = 0; i < 19; i++) k.at(g, k.b(4, 1.6, 250, .5, '#070708'), -20 + i * 10, 80.6, 0);
      k.at(g, k.b(130, 2, 2, 0, '#000'), -95, 45, 132.2);
      k.at(g, k.cz(5, 1.2, '#ffffff', { e: 0xffffff, ei: .9 }), -160, 45, 132);
    },
    xsx(k, g) {
      const C = '#131315';
      k.at(g, k.cy(70, 8, '#0b0b0c'), 0, 4, 0);
      k.at(g, k.b(151, 301, 151, 8, C), 0, 158.5, 0);
      k.at(g, k.cy(62, 3, '#0a0a0b'), 0, 308, 0);
      k.at(g, k.cy(56, 1, '#2bd65a', { e: 0x18a03a, ei: .6 }), 0, 307, 0);
      for (let r = 0; r < 4; r++) k.at(g, new k.THREE.Mesh(new k.THREE.TorusGeometry(14 + r * 12, 2, 6, 48), k.mat('#0a0a0b')), 0, 308.5, 0, Math.PI / 2);
      k.at(g, k.b(2, 140, 2, 0, '#000'), -46, 190, 76.2);
      k.at(g, k.cz(5, 1.2, '#ffffff', { e: 0xffffff, ei: .9 }), -50, 285, 76.2);
    },
    xss(k, g) {
      k.at(g, k.b(120, 6, 50, 3, '#d9d9d6'), 0, 3, 0);
      k.at(g, k.b(151, 275, 65, 6, '#eeeeec', { cc: .3 }), 0, 143.5, 0);
      k.at(g, k.cz(56, 2, '#111113'), 0, 180, 32.6);
      for (let r = 0; r < 4; r++) k.at(g, new k.THREE.Mesh(new k.THREE.TorusGeometry(12 + r * 11, 1.6, 6, 48), k.mat('#26262a')), 0, 180, 33.8);
      k.at(g, k.cz(4, 1.2, '#ffffff', { e: 0xffffff, ei: .9 }), -58, 262, 33);
    },
    nes(k, g) {
      k.at(g, k.b(256, 30, 203, 2, '#4d4d52'), 0, 15, 0);
      k.at(g, k.b(256, 55, 203, 2, '#bdbdb7'), 0, 57.5, 0);
      k.at(g, k.b(150, 3, 90, 1, '#8f8f8a'), 0, 85.5, 50);
      for (let i = 0; i < 8; i++) k.at(g, k.b(236, 1.6, 3, .5, '#a6a6a0'), 0, 85.6, -20 - i * 9);
      for (const x of [-96, -66]) k.at(g, k.b(24, 10, 4, 1, '#d8d8d2'), x, 15, 102);
      k.led(g, -118, 15, 102);
      for (const x of [50, 86]) k.at(g, k.b(22, 14, 3, 2, '#1d1d20'), x, 15, 102);
    },
    snes(k, g) {
      const C = '#c9c8c4';
      k.at(g, k.b(200, 52, 242, 22, C), 0, 26, 0);
      k.at(g, k.b(176, 24, 190, 10, '#d1d0cc'), 0, 56, -6);
      k.at(g, k.b(112, 4, 28, 2, '#3a3a3f'), 0, 68.5, -18);
      k.at(g, k.b(22, 7, 15, 2, '#7d71a8'), -62, 68.5, 48); k.at(g, k.b(22, 7, 15, 2, '#7d71a8'), 62, 68.5, 48);
      k.at(g, k.b(46, 6, 16, 3, '#9a9996'), 0, 68, 40);
      for (const x of [-30, 30]) k.at(g, k.b(26, 14, 3, 2, '#2c2c30'), x, 24, 121);
      k.led(g, -62, 50, 92);
    },
    n64(k, g) {
      const C = '#25262a';
      k.at(g, k.b(260, 44, 190, 10, C), 0, 22, 0);
      k.at(g, k.b(156, 32, 172, 12, '#2b2c31'), 0, 55, -4);
      k.at(g, k.b(72, 4, 18, 2, '#0d0d0f'), 0, 71.5, -18);
      k.at(g, k.b(16, 6, 12, 2, '#4a4b51'), -56, 71.5, 30); k.at(g, k.b(16, 6, 12, 2, '#4a4b51'), 56, 71.5, 30);
      k.at(g, k.b(70, 2, 36, 2, '#303137'), 0, 71.2, 58);
      for (const x of [-60, -20, 20, 60]) k.at(g, k.b(20, 12, 3, 2, '#0f0f11'), x, 20, 95);
      k.led(g, -110, 32, 95);
    },
    gc(k, g) {
      const C = '#4b4a8c', o = { cc: .5, r: .35 };
      k.at(g, k.b(150, 110, 161, 10, C, o), 0, 55, 0);
      k.at(g, k.cy(54, 3, '#5a59a0', o), 0, 111, -6); k.at(g, k.cy(56, 1, '#2f2e5a'), 0, 110.2, -6);
      const h = new k.THREE.Mesh(new k.THREE.TorusGeometry(46, 7, 12, 32, Math.PI), k.mat('#3f3e78', o));
      k.at(g, h, 0, 98, -80, -Math.PI / 2);
      for (const [x, z] of [[52, 58], [30, 66], [52, -60]]) k.at(g, k.cy(7, 3, '#3a396c'), x, 111, z);
      for (const x of [-54, -18, 18, 54]) { k.at(g, k.b(20, 17, 3, 3, '#2a2a36'), x, 24, 80.5); }
      for (const x of [-36, 36]) k.at(g, k.b(30, 5, 3, 1, '#2a2a36'), x, 46, 80.5);
    },
    wii(k, g) {
      const C = '#f4f4f1', o = { cc: .8, r: .2 };
      k.at(g, k.b(157, 44, 215, 6, C, o), 0, 22, 0);
      k.at(g, k.b(122, 3, 2, 0, '#1a1a1c'), 0, 26, 107.6);
      k.at(g, k.b(112, 1, 1, 0, '#57c8ff', { e: 0x37b8ff, ei: 2 }), 0, 26, 108.2);
      k.at(g, k.cz(3.5, 2, '#dcdcd8'), -66, 30, 108); k.at(g, k.cz(3.5, 2, '#dcdcd8'), -66, 16, 108); k.at(g, k.cz(3.5, 2, '#dcdcd8'), 66, 22, 108);
    },
    wiiu(k, g) {
      const C = '#0b0b0c', o = { cc: 1, r: .1 };
      k.at(g, k.b(268, 46, 172, 10, C, o), 0, 23, 0);
      k.at(g, k.b(130, 2.5, 2, 0, '#000'), -20, 28, 86.4);
      k.at(g, k.cz(4, 2, '#2a2a2e'), -112, 28, 86.5); k.at(g, k.cz(4, 2, '#2a2a2e'), 112, 28, 86.5);
      k.at(g, k.b(32, 10, 2, 2, '#202024'), 100, 14, 86.5);
      k.led(g, -112, 16, 86.6, '#3cc0ff');
    },
    switch(k, g) { dockHybrid(k, g, { dw: 173, dh: 104, dd: 54, cw: 173, ch: 102, jw: 36, L: '#00b6e9', R: '#ff4c40', dock: '#202022', rad: 6, ring: null }); },
    switch2(k, g) { dockHybrid(k, g, { dw: 200, dh: 115, dd: 60, cw: 200, ch: 116, jw: 36, L: '#1b1b1d', R: '#1b1b1d', dock: '#1d1d1f', rad: 16, ring: ['#2f8cff', '#ff4a4a'] }); },
    gb(k, g) {
      const y = 74, z = 16;
      k.at(g, k.slab(90, 148, 32, [3, 3, 30, 3], '#c8c6bf'), 0, y, 0);
      k.at(g, k.slab(76, 60, 1.2, [4, 4, 16, 4], '#5c5c68'), 0, y + 34, z + .4);
      k.at(g, k.b(47, 43, .8, .3, '#9cae6a', { e: 0x2a3510, ei: .5 }), 3, y + 34, z + 1.2);
      k.led(g, -31, y + 40, z + 1.2);
      k.dpad(g, 22, -22, y - 16, z + 1);
      k.at(g, k.cz(6, 3, '#8b1e47'), 31, y - 12, z + 1); k.at(g, k.cz(6, 3, '#8b1e47'), 16, y - 20, z + 1);
      for (const x of [-12, 4]) k.at(g, k.b(13, 3.5, 2, 1.5, '#7f7f87'), x, y - 46, z + 1, 0, 0, .45);
      for (let i = 0; i < 6; i++) k.at(g, k.b(2, 18, 1, .8, '#55555c'), 22 + i * 4.5, y - 56, z + .3, 0, 0, -.5);
    },
    gbc(k, g) {
      const y = 66.5, z = 13.5, C = '#6a3fa6';
      k.at(g, k.slab(75, 133, 27, [8, 8, 14, 14], C, { op: .9, cc: 1, r: .2 }), 0, y, 0);
      k.at(g, k.slab(66, 54, 1.2, [5, 5, 5, 5], '#1c1c22'), 0, y + 33, z + .4);
      k.at(g, k.screen(44, 40), 0, y + 33, z + 1.2);
      k.dpad(g, 19, -18, y - 14, z + 1);
      k.at(g, k.cz(5, 3, '#cfcfd6'), 23, y - 9, z + 1); k.at(g, k.cz(5, 3, '#cfcfd6'), 11, y - 17, z + 1);
      for (const x of [-7, 7]) k.at(g, k.b(10, 3, 2, 1.3, '#cfcfd6'), x, y - 40, z + 1);
    },
    gba(k, g) {
      const y = 41, z = 12.25, C = '#4a3f9f';
      k.at(g, k.slab(144.5, 82, 24.5, 32, C, { cc: .4 }), 0, y, 0);
      k.at(g, k.slab(80, 58, 1.2, 5, '#1c1c22'), 0, y + 3, z + .4);
      k.at(g, k.screen(61, 41), 0, y + 3, z + 1.2);
      k.dpad(g, 18, -54, y + 5, z + 1);
      k.at(g, k.cz(5.5, 3, '#d0d0d8'), 54, y + 9, z + 1); k.at(g, k.cz(5.5, 3, '#d0d0d8'), 43, y + 1, z + 1);
      for (const x of [-54, -40]) k.at(g, k.cz(2.4, 2, '#d0d0d8'), x, y - 22, z + 1);
      for (const s of [-1, 1]) k.at(g, k.b(34, 8, 18, 4, '#3a3180'), s * 48, y + 39, -2);
    },
    gbasp(k, g) {
      const C = '#2f4fa6', o = { m: .45, r: .3, cc: .6 };
      k.clam(g, 84, 82, 12, C, o, (t) => {
        k.dpad(g, 17, -24, t + .8, 8, '#1d1d20', true);
        k.at(g, k.cy(5, 2.4, '#d8d8de'), 26, t + .8, 2); k.at(g, k.cy(5, 2.4, '#d8d8de'), 16, t + .8, 12);
        for (const x of [-6, 6]) k.at(g, k.cy(2.2, 2, '#d8d8de'), x, t + .6, 28);
      }, (h, t) => {
        k.at(h, k.slab(72, 60, 1, 4, '#16161a'), 0, 42, t + .4);
        k.at(h, k.screen(61, 41), 0, 42, t + 1);
      });
    },
    nds(k, g) {
      const C = '#f2f2f0', o = { cc: .8, r: .2 };
      k.clam(g, 133, 74, 10.7, C, o, (t) => {
        k.at(g, k.screen(62, 46), 0, t + .2, 2, -Math.PI / 2);
        k.dpad(g, 17, -48, t + .8, 2, '#2a2a2e', true);
        k.face4(g, 8, 3.6, 48, t + .8, 2, '#d0d0d6', true);
        for (const z of [26, 32]) k.at(g, k.cy(1.8, 2, '#c8c8ce'), 48, t + .6, z);
      }, (h, t) => {
        k.at(h, k.screen(62, 46), 0, 37, t + .4);
        for (const x of [-48, 48]) for (let i = 0; i < 6; i++) k.at(h, k.cz(.9, 1, '#9a9aa0'), x + (i % 3) * 4 - 4, 37 + Math.floor(i / 3) * 4, t + .2);
      });
    },
    n3ds(k, g) {
      const C = '#1ea6b8', o = { m: .4, r: .3, cc: .8 };
      k.clam(g, 134, 74, 10.5, C, o, (t) => {
        k.at(g, k.screen(62, 46), 0, t + .2, 4, -Math.PI / 2);
        k.at(g, k.cy(8.5, 3, '#2a2a2e'), -48, t + 1, -8);
        k.dpad(g, 15, -48, t + .8, 18, '#2a2a2e', true);
        k.face4(g, 7.5, 3.4, 48, t + .8, -6, '#d8d8de', true);
      }, (h, t) => {
        k.at(h, k.slab(124, 62, 1, 6, '#0f1a1f'), 0, 37, t + .3);
        k.at(h, k.screen(77, 46), 0, 37, t + .9);
      });
    },
  };

  // console híbrido na base (Switch e Switch 2): base atrás, tela encaixada, controles laterais aparecendo
  function dockHybrid(k, g, p) {
    const { dw, dh, dd, cw, ch, jw, L, R, dock, rad } = p;
    k.at(g, k.b(dw, dh, dd, rad, dock), 0, dh / 2, -6);
    const cz = dd / 2 - 1, y0 = 22;
    k.at(g, k.b(cw, ch, 14, 4, '#151517', { cc: .9, r: .15 }), 0, y0 + ch / 2, cz);
    k.at(g, k.screen(cw * .87, ch * .82), 0, y0 + ch / 2, cz + 7.2);
    for (const s of [-1, 1]) {
      const c = s < 0 ? L : R, x = s * (cw / 2 + jw / 2);
      k.at(g, k.slab(jw, ch, 14, s < 0 ? [14, 0, 0, 14] : [0, 14, 14, 0], c, { cc: .4, r: .4 }), x, y0 + ch / 2, cz);
      const sy = s < 0 ? y0 + ch * .72 : y0 + ch * .38, by = s < 0 ? y0 + ch * .38 : y0 + ch * .72;
      k.at(g, k.cz(7, 5, '#1a1a1c'), x, sy, cz + 8);
      if (p.ring) k.at(g, new k.THREE.Mesh(new k.THREE.TorusGeometry(9, 1.1, 8, 32), k.mat(p.ring[s < 0 ? 0 : 1], { e: p.ring[s < 0 ? 0 : 1], ei: .8 })), x, sy, cz + 7.2);
      s < 0 ? k.dpad(g, 14, x, by, cz + 7.5, '#1a1a1c') : k.face4(g, 6, 3, x, by, cz + 7.5, '#1a1a1c');
    }
    k.at(g, k.b(dw, dh * .62, 10, rad, dock), 0, dh * .31, dd / 2 + 10);
    k.led(g, dw / 2 - 14, 12, dd / 2 + 15.2, '#3cff6a');
  }

  function build(id, THREE, RB) {
    const fn = B[id]; if (!fn) throw new Error('console desconhecido: ' + id);
    const k = kit(THREE, RB), g = new THREE.Group();
    fn(k, g);
    g.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    g.position.set(-c.x, -box.min.y, -c.z);
    const out = new THREE.Group(); out.add(g); out.scale.setScalar(.001);
    out.userData = { id, size: size.multiplyScalar(.001), info: LIST.find(e => e.id === id) };
    return out;
  }

  // encaixa o modelo numa caixa (largura, altura, profundidade) mantendo a proporção; útil para o espaço do console no Museu
  function fit(model, w, h, d) {
    const s = model.userData.size, f = Math.min(w / s.x, h / s.y, d / s.z);
    model.scale.setScalar(.001 * f); return f;
  }

  root.ConsoleModels = { LIST, build, fit };
})(typeof window !== 'undefined' ? window : globalThis);
