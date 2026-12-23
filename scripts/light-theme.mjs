// Modo claro (v1.4). O CSS do launcher é escrito para o tema escuro; este plugin do PostCSS cria, logo depois de cada
// regra com cor fixa, a versão clara dela dentro de :where(html[data-theme=light]). O :where não soma especificidade,
// então a ordem e as prioridades do CSS original continuam valendo. Ajustes à mão ficam em styles.css, com
// html[data-theme=light] no seletor (regras assim são ignoradas aqui).

// Ficam escuros nos dois temas: selos sobre as capas, vídeos, leitores, Museu, descanso, teclado e janelas sobre o jogo.
const KEEP = /data-theme|card-(badge|live|fav|store|cloud)|all-grid|gp-store-cover|\.trailer|viewer|gallery-grid b|idle-|#museum|shelf-|data-shelf|retro-launch|rgrid (img|button > span)|\.rp-|retro-picker|glyph-(xbox|playstation|nintendo)|portrait|overlay|hud|pause|retro-reader-stage|art-preview span|avatar-colors|avatar-playing|mode-indicator|mode-switch button\.active|person i|details-area|discord-call|\.setup-hero|award|btn-play|card-fallback/;
const KEEP_FILE = /(keyboard|pause|consoleScreens|achievementShelf|controllers)\.css$/;
const INK = [29, 27, 41], PAPER = [238, 233, 230], TEAL = [20, 153, 143], TEAL_INK = [13, 122, 114];
const COLOR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi;

function parse(text) {
  if (text[0] === '#') {
    let h = text.slice(1);
    if (h.length === 5 || h.length === 7) return null;
    if (h.length < 5) h = [...h].map(c => c + c).join('');
    const n = i => parseInt(h.slice(i, i + 2), 16);
    return { rgb: [n(0), n(2), n(4)], a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const v = text.slice(text.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean).map(parseFloat);
  return v.length < 3 || v.some(Number.isNaN) ? null : { rgb: v.slice(0, 3), a: v[3] ?? 1 };
}
const write = (rgb, a) => a >= .995 ? `rgb(${rgb.map(Math.round).join(', ')})` : `rgba(${rgb.map(Math.round).join(', ')}, ${+a.toFixed(3)})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function light(text, role) {
  const c = parse(text);
  if (!c) return text;
  const [r, g, b] = c.rgb, max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 510, chroma = (max - min) / 255;
  const accent = r < 120 && g > 200 && b > 230 && chroma > .4;
  if (accent) return write(role === 'text' ? TEAL_INK : TEAL, c.a);
  if (role === 'text') {
    if (l > .55) return write(chroma > .28 ? mix(c.rgb, [0, 0, 0], .55) : mix(INK, [122, 116, 134], Math.min(1, (1 - l) / .32)), c.a);
    return l < .2 ? write([255, 255, 255], c.a) : text;
  }
  if (role === 'shadow') return l < .3 ? write([60, 40, 90], c.a * .32) : l > .9 && c.a > .8 ? write(INK, c.a) : text;
  if (role === 'border') return l > .8 && chroma < .15 ? write(INK, c.a * .8) : l < .3 ? write(INK, .12 * c.a) : text;
  // Fundos: véu branco vira véu de tinta; véu preto leve também; véu forte e superfícies escuras viram papel.
  if (l > .85 && chroma < .15) return c.a < .7 ? write(INK, c.a * .6) : text;
  if (l < .12 && c.a < .5) return write(INK, c.a * .3);
  if (l < .42 && chroma < .42) return write(mix([255, 255, 255], PAPER, Math.max(0, 1 - l * 4)), c.a);
  return text;
}
const role = prop => /^(color|fill|stroke|caret-color)$/.test(prop) ? 'text' : /shadow/.test(prop) ? 'shadow' : /^(border|outline)/.test(prop) ? 'border'
  : /^background(-color|-image)?$/.test(prop) || prop === '--glass' ? 'fill' : null;

function under(selector) {
  const s = selector.trim(), root = /^(html|:root)\b/.exec(s);
  return root ? root[0] + ':where([data-theme=light])' + s.slice(root[0].length) : ':where(html[data-theme=light]) ' + s;
}

export default function lightTheme() {
  return {
    postcssPlugin: 'launcher-light',
    Once(root) {
      if (KEEP_FILE.test((root.source?.input.file ?? '').replace(/\\/g, '/'))) return;
      const found = [];
      root.walkRules(rule => { if (rule.parent.type !== 'atrule' || !/keyframes/.test(rule.parent.name)) found.push(rule); });
      for (const rule of found) {
        const selectors = rule.selectors.filter(s => !KEEP.test(s) && s !== ':root');
        if (!selectors.length) continue;
        const decls = [];
        for (const d of rule.nodes) {
          if (d.type !== 'decl') continue;
          const kind = d.prop === 'text-shadow' ? 'none' : role(d.prop);
          const value = kind === 'none' ? 'none' : kind && d.value.replace(COLOR, c => light(c, kind));
          if (value && value !== d.value) decls.push(d.clone({ value }));
        }
        if (decls.length) rule.after(rule.clone({ selectors: selectors.map(under), nodes: decls }));
      }
    },
  };
}
lightTheme.postcss = true;
