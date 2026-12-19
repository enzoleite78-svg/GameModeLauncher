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
      // grade perfurada (furos redondos em colmeia) desenhada num canvas; glow = cor que acende no centro
      grill(w, h, o = {}) {
        const cv = document.createElement('canvas'), S = 512, cw = Math.round(S * Math.min(1, w / h)), ch = Math.round(S * Math.min(1, h / w));
        cv.width = cw; cv.height = ch; const x = cv.getContext('2d');
        const step = (o.step || 6) * cw / w, rr = step * (o.hole || .34);
        x.fillStyle = o.bg || '#111'; x.fillRect(0, 0, cw, ch);
        let em = null, ex = null;
        if (o.glow) { em = document.createElement('canvas'); em.width = cw; em.height = ch; ex = em.getContext('2d'); ex.fillStyle = '#000'; ex.fillRect(0, 0, cw, ch); }
        for (let j = 0, y = step / 2; y < ch; j++, y += step * .87) for (let i = 0, px = step / 2 + (j % 2) * step / 2; px < cw; i++, px += step) {
          if (o.circle && Math.hypot(px - cw / 2, y - ch / 2) > cw / 2 - step) continue;
          x.fillStyle = o.holeC || '#000'; x.beginPath(); x.arc(px, y, rr, 0, 7); x.fill();
          if (ex) { const f = Math.max(0, 1 - Math.hypot(px - cw / 2, y - ch / 2) / (cw * .22)); if (f > 0) { ex.fillStyle = `rgba(${o.glow.join(',')},${f})`; ex.beginPath(); ex.arc(px, y, rr, 0, 7); ex.fill(); } }
        }
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        const m = new THREE.MeshStandardMaterial({ map: tex, roughness: .8, transparent: !!o.circle });
        if (em) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = new THREE.CanvasTexture(em); m.emissiveMap.colorSpace = THREE.SRGBColorSpace; m.emissiveIntensity = 1.6; }
        return new THREE.Mesh(o.circle ? new THREE.CircleGeometry(w / 2, 48) : new THREE.PlaneGeometry(w, h), m);
      },
      // grupo interno girado (mostra o console em 3/4, como nas fotos)
      turn(g, a) { const r = new THREE.Group(); r.rotation.y = a; g.add(r); return r; },
      // suporte de exposição para portáteis: base + encosto; devolve o grupo onde o aparelho é montado (frente +z, base y=0)
      stand(g, w, d, t, c = '#ffffff', o = { op: .28, r: .05, cc: 1 }, lean = -.14) {
        k.at(g, k.b(w, 5, d, 2, c, o), 0, 2.5, 0);
        k.at(g, k.b(w * .5, 4, 10, 1, c, o), 0, 7, d * .2);
        k.at(g, k.b(w * .5, 30, 4, 1, c, o), 0, 18, -t / 2 - 4, lean);
        const r = new THREE.Group(); r.position.set(0, 6, 0); r.rotation.x = lean; g.add(r); return r;
      },
    };
    return k;
  }

  const B = {
    ps1(k, g) {
      const G = '#b3b2ae', L = '#bfbeba';
      k.at(g, k.b(270, 42, 188, 6, G), 0, 21, 0);
      k.at(g, k.b(72, 18, 186, 5, L), -99, 46, 0); k.at(g, k.b(72, 18, 186, 5, L), 99, 46, 0);
      k.at(g, k.b(130, 12, 186, 4, L), 0, 44, -2);
      k.at(g, k.cy(66, 4, '#c9c8c4'), 0, 51, -10); k.at(g, k.cy(68, 1.2, '#9a9995'), 0, 49.6, -10);
      k.at(g, k.cy(15, 4, '#a9a8a4'), -99, 56, 22); k.at(g, k.cy(8, 4, '#a9a8a4'), -99, 56, -18);
      k.at(g, k.cy(15, 4, '#a9a8a4'), 99, 56, 52);
      for (const x of [-34, 34]) { k.at(g, k.b(50, 18, 4, 2, '#3a3a3e'), x, 16, 92); k.at(g, k.b(38, 6, 3, 1, '#2a2a2c'), x, 32, 92.5); }
      for (let i = 0; i < 16; i++) k.at(g, k.b(2, 26, 3, .5, '#a6a5a1'), 136, 22, -80 + i * 10, 0, Math.PI / 2);
      k.led(g, -120, 36, 94.5, '#3cff6a');
    },
    ps2(k, g) { // em pé na base azul
      const C = '#18191c', r = k.turn(g, -.95);
      k.at(r, k.b(120, 14, 170, 4, '#2d57c8', { cc: .6, r: .25 }), 0, 7, 0);
      k.at(r, k.b(78, 301, 182, 3, C), 0, 164.5, 0);
      for (let i = 0; i < 5; i++) k.at(r, k.b(2.4, 292, 2.4, .5, '#0c0c0e'), 39.6, 166, 58 + i * 7);
      k.at(r, k.b(40, 60, 2, 2, '#2d57c8', { cc: .6 }), 0, 50, 91.5);
      k.at(r, k.b(4, 120, 2, 1, '#0c0c0e'), -18, 200, 91.5); k.at(r, k.b(4, 120, 2, 1, '#0c0c0e'), 18, 200, 91.5);
      k.at(r, k.cz(4, 2, '#2b5fd9', { e: 0x0a2a88 }), -14, 300, 91.5); k.at(r, k.cz(4, 2, '#2fb35a', { e: 0x0a5a22 }), 14, 300, 91.5);
      for (let i = 0; i < 14; i++) k.at(r, k.b(30, 3, 2, .5, '#0a0a0b'), 0, 110 + i * 10, 91.3);
    },
    ps3(k, g) {
      const C = '#0d0d0f', o = { cc: 1, r: .12 };
      k.at(g, k.b(310, 40, 262, 6, '#111113'), 0, 20, 0);
      k.at(g, k.b(325, 40, 274, 12, C, o), 0, 52, 0);
      k.at(g, k.b(318, 36, 262, 26, C, o), 0, 78, -6);
      k.at(g, k.b(222, 15, 3, 1.5, '#b9bbc1', { m: .9, r: .2 }), 50, 52, 137);
      k.at(g, k.b(170, 2.5, 2, 0, '#000'), 60, 54, 138.6);
      k.at(g, k.b(100, 22, 3, 2, C, o), -110, 52, 137.5);
      for (let i = 0; i < 4; i++) k.at(g, k.b(10, 5, 2, .5, '#2a2a2c'), -140 + i * 16, 22, 131);
      k.at(g, k.grill(110, 14, { bg: '#151517', step: 4 }), 30, 20, 131.2);
      k.led(g, 140, 30, 138.6, '#3c8cff');
    },
    ps4(k, g) {
      const s = new k.THREE.Group();
      k.at(s, k.b(262, 22, 290, 2, '#141518'), 0, -14, 0);
      k.at(s, k.b(100, 28, 305, 2, '#08080a', { cc: 1, r: .08 }), -87.5, 12, 0);
      k.at(s, k.b(172, 28, 305, 2, '#1b1c1f'), 51.5, 12, 0);
      k.at(s, k.b(3, 29, 305, .5, '#3d7dff', { e: 0x2a5cff, ei: 2 }), -36, 12, 0);
      k.at(s, k.b(160, 2, 2, 0, '#05050a'), -60, -2, 146);
      for (const x of [10, 30]) k.at(s, k.b(12, 5, 2, .5, '#2a2a2e'), x, -2, 146);
      k.shear(s, .38); s.position.y = 26.5; g.add(s);
    },
    ps5(k, g) { // em pé: miolo preto, asas brancas curvas, base redonda
      const T = k.THREE, r = k.turn(g, -.55);
      k.at(r, k.cy(55, 10, '#151517'), 0, 5, 0);
      k.at(r, k.b(70, 368, 226, 6, '#0f0f11', { cc: .6, r: .2 }), 0, 194, -4);
      const s = new T.Shape(); s.moveTo(-130, 0); s.lineTo(110, 0); s.quadraticCurveTo(78, 190, 128, 390); s.lineTo(-118, 390); s.quadraticCurveTo(-138, 200, -130, 0);
      for (const sx of [-1, 1]) {
        const geo = new T.ExtrudeGeometry(s, { depth: 8, bevelEnabled: true, bevelThickness: 2, bevelSize: 2, bevelSegments: 2, curveSegments: 18 });
        geo.rotateY(-Math.PI / 2);
        k.at(r, new T.Mesh(geo, k.mat('#f4f4f2', { r: .35, cc: .5 })), sx < 0 ? -36 : 44, 10, 0);
        k.at(r, k.b(1.6, 350, 1.6, 0, '#4f8cff', { e: 0x3f7cff, ei: 2.5 }), sx * 35, 194, 106);
      }
      k.at(r, k.b(10, 6, 2, .5, '#222'), -14, 300, 109); k.at(r, k.b(7, 4, 2, .5, '#222'), 6, 300, 109);
      k.at(r, k.b(2.5, 120, 3, 0, '#000'), 40, 130, 100);
    },
    psp(k, g) {
      const r = k.stand(g, 130, 60, 23), C = '#111113', y = 37, z = 11.5;
      k.at(r, k.slab(176, 74, 23, 37, '#9a9ca2', { m: .8, r: .3 }), 0, y, -1.5);
      k.at(r, k.slab(170, 74, 22, 36, C, { cc: 1, r: .12 }), 0, y, 1);
      k.at(r, k.screen(98, 56), 0, y + 3, z + 1);
      k.at(r, k.slab(32, 32, 1, 16, '#1d1d20'), -64, y + 7, z + 1.4);
      k.dpad(r, 20, -64, y + 7, z + 2.2, '#2a2a2e');
      k.at(r, k.cz(6, 3, '#2a2a2e'), -64, y - 22, z + 1.6);
      k.at(r, k.slab(32, 32, 1, 16, '#1d1d20'), 64, y + 7, z + 1.4);
      k.face4(r, 9, 4.4, 64, y + 7, z + 2.2, '#2c2c31');
      for (const x of [-38, -14, 18, 34, 50]) k.at(r, k.b(14, 4, 2, 1.8, '#26262a'), x, y - 32, z + 1.6);
    },
    vita(k, g) {
      const r = k.stand(g, 110, 60, 19, '#1b1b1e', { r: .5 }), C = '#121214', y = 41.5, z = 9.5;
      k.at(r, k.slab(186, 85, 17, 42, '#8f9196', { m: .8, r: .3 }), 0, y, -2);
      k.at(r, k.slab(182, 83, 19, 41, C, { cc: 1, r: .12 }), 0, y, 0);
      k.at(r, k.screen(112, 64), 0, y, z + .6);
      k.dpad(r, 16, -72, y + 16, z + 1.4);
      k.face4(r, 8.5, 4, 72, y + 16, z + 1.4, '#2c2c31');
      for (const x of [-72, 72]) { k.at(r, k.cz(7, 4, '#202024'), x, y - 14, z + 2); k.at(r, k.cz(8.5, 1, '#55575c', { m: .8 }), x, y - 14, z + .8); }
    },
    xbox(k, g) {
      const C = '#1d1e21', D = '#141517';
      k.at(g, k.b(320, 70, 260, 8, C), 0, 35, 0);
      for (const a of [.68, -.68]) k.at(g, k.b(300, 26, 62, 8, '#232427'), 0, 82, 0, 0, a, 0);
      k.at(g, k.cy(42, 6, '#161618'), 0, 96, 0);
      k.at(g, k.cy(34, 6, '#49c94c', { e: 0x1f9a22, ei: .7, cc: 1, r: .15 }), 0, 99, 0);
      for (const sx of [-1, 1]) for (let i = 0; i < 10; i++) k.at(g, k.b(3, 22, 200 - i * 21, 1, D), sx * (156 - i * 6), 81, 0);
      k.at(g, k.b(304, 34, 3, 2, '#18191b'), 0, 26, 130);
      for (const x of [-120, -86]) k.at(g, k.b(24, 12, 4, 4, '#0b0b0c'), x, 26, 131);
      k.at(g, k.b(70, 12, 3, 2, '#0d0d0f', { cc: 1, r: .1 }), 0, 58, 130);
      k.at(g, k.cz(6, 3, '#3a3b3e'), 0, 34, 131.5); k.led(g, 0, 22, 131.5, '#4cff4c');
    },
    x360(k, g) { // em pé, tampa prata em cima
      const W = '#efefeb', r = k.turn(g, -.55);
      k.at(r, k.b(83, 290, 258, 12, W, { cc: .3 }), 0, 145, 0);
      k.at(r, k.b(66, 22, 236, 9, '#b8babe', { m: .8, r: .3 }), 0, 298, -4);
      for (const y of [262, 30]) k.at(r, k.grill(200, 26, { bg: '#e8e8e4', holeC: '#9c9d9a', step: 5 }), 41.6, y, -8, 0, Math.PI / 2);
      k.at(r, k.b(9, 170, 2, 3, '#c9cacd', { m: .9, r: .2 }), 12, 190, 129.2);
      k.at(r, k.b(3, 160, 2, 0, '#2a2a2c'), 12, 190, 130);
      k.at(r, k.b(10, 32, 1.5, 4, '#e2e2de'), -20, 210, 129.4); k.at(r, k.b(10, 32, 1.5, 4, '#e2e2de'), -20, 168, 129.4);
      k.at(r, k.cz(11, 2, '#dcdcd8'), -6, 64, 129.4);
      for (let i = 0; i < 4; i++) k.at(r, new k.THREE.Mesh(new k.THREE.TorusGeometry(15, 1.8, 8, 16, Math.PI / 2 - .25), k.mat('#43e65a', { e: 0x22cc44, ei: 1.6 })), -6, 64, 129.6, 0, 0, i * Math.PI / 2 + .12);
      k.at(r, k.b(50, 18, 1.5, 6, '#e2e2de'), -6, 24, 129.4);
    },
    xone(k, g) {
      k.at(g, k.b(140, 80, 263, 4, '#1c1c1f'), -101.5, 40, 0);
      k.at(g, k.b(130, 2, 2, 0, '#000'), -101.5, 42, 132.2);
      k.at(g, k.b(203, 80, 263, 4, '#141416'), 71.5, 40, 0);
      for (let i = 0; i < 19; i++) k.at(g, k.b(4, 1.6, 250, .5, '#070708'), -20 + i * 10, 80.6, 0);
      k.at(g, k.b(199, 62, 2, 2, '#050506', { cc: 1, r: .05 }), 71.5, 36, 131.8);
      k.at(g, k.cz(7, 1.2, '#ffffff', { e: 0xffffff, ei: .9 }), 150, 42, 133);
      k.at(g, k.grill(220, 60, { bg: '#141416', step: 5 }), 173.2, 36, 0, 0, Math.PI / 2);
    },
    xsx(k, g) {
      const C = '#1a1a1c';
      k.at(g, k.cy(66, 8, '#0b0b0c'), 0, 4, 0);
      k.at(g, k.b(151, 301, 151, 6, C), 0, 158.5, 0);
      k.at(g, k.grill(143, 143, { bg: '#101011', holeC: '#000', step: 7, hole: .4, glow: [60, 230, 90] }), 0, 309.2, 0, -Math.PI / 2);
      k.at(g, k.b(2, 150, 2, 0, '#000'), 0, 100, 76.2);
      k.at(g, k.cz(3.5, 1.2, '#ffffff', { e: 0xffffff, ei: .6 }), 0, 190, 76.2);
    },
    xss(k, g) {
      k.at(g, k.b(110, 6, 50, 3, '#d9d9d6'), 0, 3, 0);
      k.at(g, k.b(151, 275, 65, 5, '#f1f1ef', { cc: .2 }), 0, 143.5, 0);
      k.at(g, k.grill(120, 120, { bg: '#1a1a1c', holeC: '#000', step: 5, circle: true }), 8, 168, 32.8);
      k.at(g, k.grill(149, 63, { bg: '#ececea', holeC: '#a9a9a6', step: 4 }), 0, 281.2, 0, -Math.PI / 2);
      k.at(g, k.cz(3.5, 1.2, '#9a9a9a'), -60, 255, 33);
    },
    nes(k, g) {
      const L = '#d8d7d1', M = '#a9a8a3', K = '#262628';
      k.at(g, k.b(214, 50, 203, 2, L), -21, 61, 0);
      k.at(g, k.b(214, 36, 196, 2, M), -21, 18, -3);
      k.at(g, k.b(42, 86, 203, 2, K), 107, 43, 0);
      for (let i = 0; i < 10; i++) k.at(g, k.b(38, 2, 3, .5, '#c9c8c2'), 107, 86.6, -12 - i * 8);
      k.at(g, k.b(160, 40, 2, 1, '#cfcec8'), -30, 64, 102);
      k.at(g, k.b(150, 2, 92, 1, '#cfcec8'), -30, 86.6, 54);
      k.at(g, k.b(140, 24, 2, 1, '#9d9c97'), -45, 20, 98.5);
      for (const x of [-72, -42]) k.at(g, k.b(24, 11, 4, 1, '#8b8a86'), x, 20, 100);
      k.led(g, -98, 20, 100);
      for (const x of [98, 116]) k.at(g, k.b(13, 20, 2, 2, '#57575a'), x, 22, 102);
    },
    snes(k, g) { // modelo americano: quadrado, deslizantes roxos
      const L = '#bdbcc6', M = '#acabb5';
      k.at(g, k.b(250, 14, 196, 3, '#a9a8b0'), 0, 7, 0);
      k.at(g, k.b(255, 36, 200, 4, M), 0, 30, 0);
      k.at(g, k.b(240, 20, 190, 4, L), 0, 56, -2);
      k.at(g, k.b(170, 10, 70, 3, '#d2d1d8'), 0, 70, -50);
      k.at(g, k.b(120, 3, 18, 1, '#38373d'), 0, 75.2, -50);
      for (const x of [-52, 52]) { k.at(g, k.b(46, 7, 18, 2, '#5b3fa6'), x, 68, 32); k.at(g, k.b(70, 34, 12, 4, L), x, 36, 102); k.at(g, k.b(30, 9, 3, 2, '#2c2c30'), x, 34, 108.5); }
      k.at(g, k.b(34, 2, 40, 1, '#9e9da6'), 0, 66.6, 34);
      k.led(g, -120, 40, 100.5);
    },
    n64(k, g) {
      const C = '#2b2c30';
      k.at(g, k.b(260, 44, 190, 16, C), 0, 22, 0);
      k.at(g, k.b(170, 30, 176, 14, '#313237'), 0, 56, -4);
      k.at(g, k.b(80, 4, 18, 2, '#0d0d0f'), 0, 71.5, -26);
      for (let i = 0; i < 4; i++) k.at(g, k.b(60, 1.4, 2, .5, '#1a1a1c'), 0, 71.2, -8 + i * 5);
      k.at(g, k.b(18, 6, 14, 3, '#45464b'), -62, 71, 34); k.at(g, k.b(18, 6, 14, 3, '#45464b'), 62, 71, 34);
      k.at(g, k.b(56, 2, 34, 3, '#36373c'), 0, 71.2, 48);
      k.at(g, k.b(56, 24, 2, 3, '#0b0b0d', { cc: 1, r: .1 }), 0, 30, 95.5);
      for (const x of [-92, -60, 60, 92]) { k.at(g, k.cz(12, 3, '#5d5e63'), x, 22, 95); k.at(g, k.cz(7, 3.4, '#121214'), x, 22, 95.2); }
      k.led(g, 0, 10, 95.6);
    },
    gc(k, g) {
      const C = '#4d4b8f', o = { cc: .4, r: .4 };
      k.at(g, k.b(150, 110, 161, 10, C, o), 0, 55, 0);
      k.at(g, k.cy(48, 2, '#151518', { cc: 1, r: .08 }), 0, 110.6, -6);
      k.at(g, k.cy(52, 1, '#3a3970'), 0, 110.1, -6);
      k.at(g, new k.THREE.Mesh(new k.THREE.TorusGeometry(46, 8, 12, 32, Math.PI), k.mat('#2a2a2e')), 0, 96, -80, -Math.PI / 2);
      k.at(g, k.cy(8, 3, '#d8d8dc'), -54, 111, 60); k.at(g, k.cy(6, 3, '#5a59a0'), 54, 111, 60); k.at(g, k.cy(6, 3, '#5a59a0'), 54, 111, -66);
      k.led(g, 0, 109, 46, '#ff7a2a');
      k.at(g, k.b(124, 46, 2, 4, '#cfcfd4'), 0, 32, 81);
      for (const x of [-42, -14, 14, 42]) k.at(g, k.cz(7, 2, '#1d1d22'), x, 38, 82);
      for (const x of [-30, 30]) k.at(g, k.b(34, 6, 1, 1, '#9fa0a6'), x, 18, 82.2);
      k.at(g, k.grill(80, 60, { bg: C, holeC: '#2a2950', step: 8, hole: .45 }), -75.2, 50, 0, 0, -Math.PI / 2);
    },
    wii(k, g) { // em pé no suporte prata
      const r = k.turn(g, -.55), o = { cc: .8, r: .2 };
      k.at(r, k.b(70, 24, 225, 4, '#c6c7cb', { m: .6, r: .3 }), 0, 12, 0);
      k.at(r, k.b(44, 157, 215, 4, '#f6f6f3', o), 0, 102.5, 0);
      k.at(r, k.b(3, 112, 2, 0, '#1a1a1c'), 6, 108, 107.6);
      k.at(r, k.b(1.6, 104, 1, 0, '#57c8ff', { e: 0x37b8ff, ei: 2.2 }), 6, 108, 108.2);
      k.at(r, k.b(9, 6, 2, 1.5, '#e6e6e2'), -12, 172, 108); k.at(r, k.b(9, 6, 2, 1.5, '#e6e6e2'), -12, 162, 108);
      k.at(r, k.b(8, 44, 1.5, 2, '#e6e6e2'), -12, 120, 108); k.at(r, k.b(9, 6, 2, 1.5, '#e6e6e2'), -12, 40, 108);
    },
    wiiu(k, g) { // console deitado + GamePad no suporte
      const C = '#0b0b0c', o = { cc: 1, r: .1 };
      const c = new k.THREE.Group(); c.position.x = -90; g.add(c);
      k.at(c, k.b(268, 46, 172, 10, C, o), 0, 23, 0);
      k.at(c, k.b(150, 2.5, 2, 0, '#000'), 0, 32, 86.4);
      k.at(c, k.b(70, 16, 1.5, 2, '#141416'), 30, 14, 86.6);
      k.at(c, k.cz(5, 2, '#2a2a2e'), -116, 16, 86.5); k.led(c, -116, 30, 86.6, '#3cc0ff');
      const p = new k.THREE.Group(); p.position.set(130, 0, 70); p.rotation.y = -.3; g.add(p);
      const r = k.stand(p, 100, 50, 24, '#141416', { r: .5 }, -.3), y = 66.5, z = 12;
      k.at(r, k.slab(255, 133, 24, 55, C, o), 0, y, 0);
      k.at(r, k.slab(150, 88, 1, 6, '#050506'), 0, y, z + .3);
      k.at(r, k.screen(137, 77), 0, y, z + .9);
      for (const x of [-104, 104]) k.at(r, k.cz(9, 5, '#1c1c1f'), x, y + 34, z + 2.5);
      k.dpad(r, 20, -104, y - 4, z + 1.4, '#1c1c1f'); k.face4(r, 8, 4, 104, y - 4, z + 1.4, '#1c1c1f');
    },
    switch(k, g) { dockHybrid(k, g, { dw: 173, dh: 104, dd: 54, cw: 173, ch: 102, jw: 36, L: '#00b6e9', R: '#ff4c40', dock: '#202022', rad: 6, ring: null }); },
    switch2(k, g) { dockHybrid(k, g, { dw: 205, dh: 118, dd: 62, cw: 200, ch: 116, jw: 36, L: '#26262a', R: '#26262a', dock: '#8d8f94', dockO: { m: .55, r: .35 }, rad: 22, ring: ['#2f9cff', '#ff5a3a'] }); },
    gb(k, g) {
      const r = k.stand(g, 70, 50, 32, '#d3d2cc', { r: .6 }), y = 74, z = 16;
      k.at(r, k.slab(90, 148, 32, [3, 3, 30, 3], '#cdcbc4'), 0, y, 0);
      k.at(r, k.slab(76, 60, 1.2, [4, 4, 16, 4], '#6a6a74'), 0, y + 34, z + .4);
      k.at(r, k.b(47, 43, .8, .3, '#a7b866', { e: 0x2a3510, ei: .5 }), 3, y + 34, z + 1.2);
      k.led(r, -31, y + 40, z + 1.2);
      k.dpad(r, 22, -22, y - 16, z + 1, '#2a2a2e');
      k.at(r, k.cz(6, 3, '#9b1d50'), 31, y - 12, z + 1); k.at(r, k.cz(6, 3, '#9b1d50'), 16, y - 20, z + 1);
      for (const x of [-12, 4]) k.at(r, k.b(13, 3.5, 2, 1.5, '#8a8a92'), x, y - 46, z + 1, 0, 0, .45);
      for (let i = 0; i < 6; i++) k.at(r, k.b(2.4, 18, 1, .8, '#8f8e89'), 22 + i * 4.5, y - 56, z + .3, 0, 0, -.5);
    },
    gbc(k, g) {
      const r = k.stand(g, 70, 45, 27), y = 66.5, z = 13.5;
      k.at(r, k.slab(75, 133, 27, [8, 8, 14, 14], '#8f7ccc', { op: .86, cc: 1, r: .15 }), 0, y, 0);
      k.at(r, k.slab(70, 128, 22, [7, 7, 12, 12], '#3f6d4a', { r: .7 }), 0, y, -1);
      k.at(r, k.slab(66, 56, 1.2, [5, 5, 12, 5], '#1c1c22'), 0, y + 32, z + .4);
      k.at(r, k.screen(44, 40), 0, y + 34, z + 1.2);
      k.dpad(r, 19, -18, y - 14, z + 1, '#3a3a40');
      k.at(r, k.cz(5, 3, '#c2185b'), 23, y - 9, z + 1); k.at(r, k.cz(5, 3, '#c2185b'), 11, y - 17, z + 1);
      for (const x of [-7, 7]) k.at(r, k.b(10, 3, 2, 1.3, '#6e5aa8'), x, y - 40, z + 1);
      k.at(r, k.cz(10, .8, '#8b7bb8'), 22, y - 46, z + .4);
    },
    gba(k, g) {
      const r = k.stand(g, 100, 45, 24.5, '#cfcfd3', { r: .6 }), y = 41, z = 12.25, C = '#4b40a0';
      k.at(r, k.slab(144.5, 82, 24.5, 32, C, { r: .6 }), 0, y, 0);
      for (const s of [-1, 1]) k.at(r, k.b(36, 10, 20, 5, '#c8c8cc'), s * 50, y + 38, -2);
      k.at(r, k.slab(82, 60, 1.2, 6, '#1c1c22'), 0, y + 1, z + .4);
      k.at(r, k.screen(61, 41), 0, y + 4, z + 1.2);
      k.dpad(r, 20, -55, y + 6, z + 1, '#d6d6dc');
      k.at(r, k.cz(6, 3, '#7c1d3f'), 56, y + 10, z + 1); k.at(r, k.cz(6, 3, '#7c1d3f'), 43, y + 3, z + 1);
      for (const yy of [-16, -24]) k.at(r, k.cz(2.4, 2, '#d0d0d8'), -52, y + yy, z + 1);
      for (let i = 0; i < 4; i++) k.at(r, k.b(16, 1.6, 1, .6, '#2e2770'), 52, y - 14 - i * 4, z + .3, 0, 0, .25);
      k.led(r, 46, y + 30, z + .6, '#5aff5a');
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
    nds(k, g) { // DS original prateado
      const C = '#c4c6ca', o = { m: .55, r: .3, cc: .5 };
      k.at(g, k.b(146, 6, 80, 3, '#1a1a1c'), 0, -2, 0);
      k.clam(g, 148, 84.7, 14, C, o, (t) => {
        k.at(g, k.screen(62, 46), 0, t + .2, 2, -Math.PI / 2);
        k.dpad(g, 17, -52, t + .8, -8, '#2a2a2e', true);
        k.face4(g, 8, 3.6, 52, t + .8, 4, '#8c8e93', true);
        for (const x of [44, 58]) k.at(g, k.b(10, 2, 4, 1.5, '#55575c'), x, t + .6, -26);
      }, (h, t) => {
        k.at(h, k.slab(70, 54, 1, 4, '#0e0e10'), 0, 42, t + .4);
        k.at(h, k.screen(62, 46), 0, 42, t + .9);
        for (const x of [-56, 56]) for (let i = 0; i < 15; i++) k.at(h, k.cz(.9, 1, '#6a6c70'), x + (i % 5) * 3.4 - 6.8, 38 + Math.floor(i / 5) * 3.4, t + .2);
      });
    },
    n3ds(k, g) {
      const C = '#1ea6b8', o = { m: .45, r: .3, cc: .8 };
      k.clam(g, 134, 74, 10.5, C, o, (t) => {
        k.at(g, k.slab(78, 54, 1, 4, '#16323a'), 0, t + .1, 6, -Math.PI / 2);
        k.at(g, k.screen(62, 46), 0, t + .4, 6, -Math.PI / 2);
        k.at(g, k.cy(8.5, 3, '#d6d6d6'), -50, t + 1, -12);
        k.dpad(g, 15, -50, t + .8, 16, C, true);
        k.face4(g, 7.5, 3.4, 50, t + .8, -6, '#9fe0ea', true);
      }, (h, t) => {
        k.at(h, k.slab(130, 70, 1, 6, '#0d0d0f'), 0, 37, t + .3);
        k.at(h, k.screen(77, 46), 0, 37, t + .9);
      });
    },
  };

  // console híbrido na base (Switch e Switch 2): base atrás, tela encaixada, controles laterais aparecendo
  function dockHybrid(k, g, p) {
    const { dw, dh, dd, cw, ch, jw, L, R, dock, rad } = p;
    k.at(g, k.b(dw, dh, dd, rad, dock, p.dockO), 0, dh / 2, -6);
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
    k.at(g, k.b(dw, dh * .62, 10, rad, dock, p.dockO), 0, dh * .31, dd / 2 + 10);
    k.led(g, dw / 2 - 14, 12, dd / 2 + 15.2, '#3cff6a');
  }

  /* Controles: deitados no tampo (face para cima, +y), parte de cima do controle para trás (-z).
     Medidas em mm. Os portáteis não têm controle separado; o Wii U já vem com o GamePad no modelo do console. */
  function pad(k, g, o) {
    const t = o.t || 24, c = o.c, mo = o.o || { r: .55 };
    k.at(g, k.b(o.w, t, o.d, Math.min(10, t / 2 - .5), c, mo), 0, t / 2, o.cz || 0);
    if (o.h) for (const s of (o.h.mid ? [-1, 0, 1] : [-1, 1])) {
      const h = o.h, r = s === 0 ? h.r * .85 : h.r, m = new k.THREE.Mesh(new k.THREE.CapsuleGeometry(r, s === 0 ? h.len * .6 : h.len, 6, 18), k.mat(h.c || c, mo));
      m.rotation.order = 'YXZ'; m.rotation.set(Math.PI / 2, -s * h.ang, 0); m.scale.set(1, 1, h.flat || .85);
      m.position.set(s * h.x, r * (h.flat || .85), h.z + (s === 0 ? 4 : 0)); g.add(m);
    }
    return t;
  }
  const stick = (k, g, x, z, y, c = '#1a1a1c', r = 9) => { k.at(g, k.cy(r * .5, 6, '#101012'), x, y + 2, z); k.at(g, k.cy(r, 3.2, c), x, y + 6, z); k.at(g, new k.THREE.Mesh(new k.THREE.TorusGeometry(r * .78, .9, 6, 24), k.mat('#000', { op: .35 })), x, y + 7.7, z, Math.PI / 2); };
  const btns = (k, g, y, list) => list.forEach(([x, z, r, c, h = 2.4]) => k.at(g, k.cy(r, h, c), x, y + h / 2 - .4, z));
  const ring4 = (x, z, s, r, cols) => [[x, z - s, r, cols[0]], [x + s, z, r, cols[1]], [x, z + s, r, cols[2]], [x - s, z, r, cols[3]]];
  const PSYM = ['#39c08a', '#e8505b', '#5a8de8', '#d77cc4'];
  const XCOL = ['#f2c12e', '#d8362f', '#3fae3a', '#2f6fd1'];

  function dualshock(k, g, o) {
    const t = pad(k, g, { w: o.w || 100, d: 50, t: 24, c: o.c, o: o.o, h: { r: 14, len: o.hl || 40, x: 44, z: 22, ang: .3, c: o.hc } });
    k.dpad(g, 22, -34, t + .6, -4, o.btn, true);
    btns(k, g, t, ring4(34, -4, 9, 4.6, [o.btn, o.btn, o.btn, o.btn]));
    btns(k, g, t + 1.5, ring4(34, -4, 9, 1.8, PSYM).map(b => [...b, 1.2]));
    if (o.sticks) { stick(k, g, -17, 15, t - 3, o.stickC); stick(k, g, 17, 15, t - 3, o.stickC); }
    return t;
  }
  function xpad(k, g, o) {
    const t = pad(k, g, { w: 96, d: 52, t: 26, c: o.c, o: o.o, h: { r: 15.5, len: 36, x: 42, z: 22, ang: .35 } });
    stick(k, g, -30, -6, t - 3, o.stickC); stick(k, g, 17, 14, t - 3, o.stickC);
    k.dpad(g, 18, -16, t + .6, 14, o.dpadC || '#2a2a2e', true);
    btns(k, g, t, ring4(32, -6, 8.5, 4.6, o.face || XCOL));
    if (o.guide) btns(k, g, t, [[0, -14, 6.5, o.guide, 2]]);
    btns(k, g, t, [[-8, -4, 2.4, '#333'], [8, -4, 2.4, '#333']]);
    return t;
  }

  const C = {
    ps1(k, g) { const t = dualshock(k, g, { c: '#b2b1b5', btn: '#8e8d92', hl: 34 }); k.at(g, k.b(10, 2, 4, 1.5, '#8d8c90'), -8, t + .6, 6, 0, -.3); k.at(g, k.b(10, 2, 4, 1.5, '#8d8c90'), 8, t + .6, 6, 0, -.3); },
    ps2(k, g) { const t = dualshock(k, g, { c: '#151517', btn: '#2c2c31', sticks: true }); btns(k, g, t, [[-7, -4, 2.2, '#2c2c31'], [7, -4, 2.2, '#2c2c31']]); },
    ps3(k, g) { const t = dualshock(k, g, { c: '#111113', o: { cc: .8, r: .25 }, btn: '#2c2c31', sticks: true }); btns(k, g, t, [[0, 2, 4.5, '#2a2a2e']]); },
    ps4(k, g) {
      const t = dualshock(k, g, { w: 106, c: '#1c1c1f', btn: '#2c2c31', sticks: true });
      k.at(g, k.b(42, 2, 24, 3, '#141416'), 0, t + .4, -9);
      k.at(g, k.b(36, 4, 2, 1, '#3d7dff', { e: 0x2a5cff, ei: 2 }), 0, t - 6, -25.6);
      btns(k, g, t, [[0, 6, 3.6, '#2a2a2e']]);
    },
    ps5(k, g) {
      const t = dualshock(k, g, { w: 108, c: '#f3f3f1', hc: '#f3f3f1', btn: '#d9d9dd', sticks: true, stickC: '#1a1a1c' });
      k.at(g, k.b(60, 1.6, 30, 6, '#141416'), 0, t + .1, 12);
      k.at(g, k.b(44, 2, 26, 4, '#f7f7f5'), 0, t + .6, -9);
      for (const s of [-1, 1]) k.at(g, k.b(1.4, 1.4, 22, .5, '#4f8cff', { e: 0x3f7cff, ei: 2.5 }), s * 23.5, t + .8, -9);
    },
    xbox(k, g) { xpad(k, g, { c: '#1e1f22', stickC: '#202124', guide: '#49c94c' }); },
    x360(k, g) { xpad(k, g, { c: '#efefec', stickC: '#77787c', dpadC: '#9a9b9e', guide: '#c9cacd' }); btns(k, g, 26, [[0, -14, 4, '#3fbf3f', 2.6]]); },
    xone(k, g) { xpad(k, g, { c: '#1c1c1f', stickC: '#202023', guide: '#2a2a2d' }); },
    xsx(k, g) { xpad(k, g, { c: '#1c1c1f', stickC: '#202023', guide: '#2a2a2d' }); },
    xss(k, g) { xpad(k, g, { c: '#f1f1ef', stickC: '#f1f1ef', dpadC: '#d9d9d9', guide: '#f1f1ef' }); },
    nes(k, g) {
      k.at(g, k.b(117, 16, 52, 3, '#cfcec8'), 0, 8, 0);
      k.at(g, k.b(108, 1, 44, 1.5, '#1e1e20'), 0, 16.3, 0);
      k.dpad(g, 20, -36, 17.4, 4, '#2a2a2c', true);
      for (let i = 0; i < 3; i++) k.at(g, k.b(26, 1.2, 4, 1, '#8d8c88'), 0, 17.1, -12 + i * 6);
      k.at(g, k.b(32, 1.2, 12, 2, '#a9a8a3'), 0, 17.1, 10);
      for (const x of [-7, 7]) k.at(g, k.b(10, 2, 3.5, 1.5, '#2a2a2c'), x, 17.9, 10);
      btns(k, g, 16.8, [[28, 6, 5.5, '#d4232f', 3], [42, 6, 5.5, '#d4232f', 3]]);
    },
    snes(k, g) {
      const C0 = '#babac2';
      k.at(g, k.b(70, 20, 48, 6, C0), 0, 10, 0);
      for (const s of [-1, 1]) { const e = k.cy(27, 20, C0); e.scale.set(1, 1, .9); k.at(g, e, s * 42, 10, 0); }
      k.dpad(g, 20, -42, 20.6, 0, '#3a3a3f', true);
      btns(k, g, 20, ring4(42, 0, 9, 5.2, ['#b7a8e6', '#5b3fa6', '#5b3fa6', '#b7a8e6']));
      for (const x of [-7, 7]) k.at(g, k.b(10, 2, 3.5, 1.5, '#55545c'), x, 20.8, 2, 0, .5);
    },
    n64(k, g) {
      const t = pad(k, g, { w: 96, d: 46, t: 24, c: '#a8a9ad', cz: -6, h: { r: 13.5, len: 34, x: 40, z: 22, ang: .12, mid: true } });
      stick(k, g, 0, 22, t - 4, '#8c8d91', 7);
      k.dpad(g, 18, -36, t + .6, -8, '#6e6f74', true);
      btns(k, g, t, [[0, -10, 4, '#d8312b'], [30, 2, 5.5, '#2f5fd0'], [20, -6, 5.5, '#2c9a4a'], ...ring4(38, -14, 6, 3.4, Array(4).fill('#f2c12e'))]);
    },
    gc(k, g) {
      const P = '#4f4c95', t = pad(k, g, { w: 82, d: 46, t: 26, c: P, h: { r: 16, len: 30, x: 38, z: 20, ang: .38 } });
      stick(k, g, -30, -6, t - 3, '#b9b9bf'); stick(k, g, 18, 16, t - 3, '#f2c12e', 7.5);
      k.dpad(g, 15, -18, t + .6, 16, '#b9b9bf', true);
      btns(k, g, t, [[30, -4, 9, '#2bb38a'], [17, 5, 5, '#d8312b'], [43, -14, 4.2, '#b9b9bf'], [28, -18, 4.2, '#b9b9bf'], [0, -4, 3, '#b9b9bf']]);
    },
    wii(k, g) {
      const W = '#f6f6f3';
      k.at(g, k.b(148, 30, 36, 10, W, { cc: .6, r: .25 }), 0, 15, -24);
      k.dpad(g, 16, -52, 30.6, -24, '#c9c9cc', true);
      btns(k, g, 30, [[-28, -24, 8, '#efefec', 3], [-2, -32, 2.6, '#cfcfd2'], [-2, -24, 3, '#5a8de8'], [-2, -16, 2.6, '#cfcfd2'], [38, -24, 4.5, '#e8e8e6'], [52, -24, 4.5, '#e8e8e6']]);
      for (let i = 0; i < 4; i++) k.led(g, 68, 30.4, -33 + i * 6, '#4fa8ff');
      const n = new k.THREE.Mesh(new k.THREE.CapsuleGeometry(17, 56, 6, 18), k.mat(W, { cc: .6, r: .25 }));
      k.at(g, n, -6, 14, 26, 0, 0, Math.PI / 2); n.scale.set(.85, 1, 1);
      stick(k, g, -26, 26, 24, '#d9d9dc', 8);
    },
    switch(k, g) {
      for (const s of [-1, 1]) {
        const x = s * 19.5, col = s < 0 ? '#00b6e9' : '#ff4c40';
        k.at(g, k.slab(36, 102, 14, s < 0 ? [14, 0, 0, 14] : [0, 14, 14, 0], col, { cc: .4, r: .4 }), x, 7, 0, -Math.PI / 2);
        stick(k, g, x, s < 0 ? -22 : 12, 11, '#1a1a1c', 7);
        btns(k, g, 14, ring4(x, s < 0 ? 12 : -22, 6, 3, Array(4).fill('#1a1a1c')));
      }
    },
    switch2(k, g) { xpad(k, g, { c: '#2b2b2e', stickC: '#1a1a1c', dpadC: '#1a1a1c', face: Array(4).fill('#1a1a1c'), guide: '#1a1a1c' }); },
  };
  function build(id, THREE, RB) {
    const fn = B[id]; if (!fn) throw new Error('console desconhecido: ' + id);
    return make(fn, id, THREE, RB);
  }
  // controle do console (null para portáteis e Wii U, que já trazem os controles no próprio modelo)
  function buildController(id, THREE, RB) {
    return C[id] ? make(C[id], id, THREE, RB) : null;
  }
  function make(fn, id, THREE, RB) {
    const k = kit(THREE, RB), g = new THREE.Group();
    fn(k, g);
    g.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    g.position.set(-c.x, -box.min.y, -c.z);
    const out = new THREE.Group(); out.add(g); out.scale.setScalar(.001);
    out.userData = { id, size: size.multiplyScalar(.001), base: .001, source: 'procedural', info: LIST.find(e => e.id === id) };
    return out;
  }

  /* Modelo do próprio usuário (.glb gerado a partir de foto, baixado etc.). Nunca vai para o repositório: fica na pasta
     de modelos do usuário. O arquivo pode vir em qualquer escala e virado para qualquer lado; aqui ele é:
       - girado por opts.girar (graus, em torno do eixo vertical) para a frente apontar para +z;
       - centralizado e apoiado na base (y = 0);
       - ajustado ao tamanho real do console (a maior medida do modelo procedural correspondente).
     opts.controle = true usa o tamanho do controle como referência. opts.escala multiplica o resultado (ajuste fino). */
  async function loadGLB(url, id, THREE, RB, GLTFLoader, opts = {}) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const scene = gltf.scene || gltf.scenes[0];
    scene.rotation.y = (opts.girar || 0) * Math.PI / 180;
    scene.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    if (!(size.x > 0 && size.y > 0 && size.z > 0)) throw new Error('o arquivo .glb não tem malha visível');
    scene.position.set(-c.x, -box.min.y, -c.z);
    const ref = opts.controle ? buildController(id, THREE, RB) : (B[id] ? build(id, THREE, RB) : null);
    const target = ref ? Math.max(ref.userData.size.x, ref.userData.size.y, ref.userData.size.z) : .3;
    const f = target / Math.max(size.x, size.y, size.z) * (opts.escala || 1);
    const out = new THREE.Group(); out.add(scene); out.scale.setScalar(f);
    out.userData = { id, size: size.multiplyScalar(f), base: f, source: 'glb', info: LIST.find(e => e.id === id) };
    return out;
  }

  // encaixa o modelo numa caixa (largura, altura, profundidade) mantendo a proporção; útil para o espaço do console no Museu
  function fit(model, w, h, d) {
    const s = model.userData.size, f = Math.min(w / s.x, h / s.y, d / s.z);
    model.scale.setScalar(model.userData.base * f); return f;
  }

  root.ConsoleModels = { LIST, build, buildController, loadGLB, fit };
})(typeof window !== 'undefined' ? window : globalThis);
