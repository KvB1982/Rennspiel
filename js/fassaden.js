// Rennspiel – Stadthäuser mit Fassaden aus Blender (statt aufgemalter Fenster).
//
// tools/fassaden_blender.py modelliert sieben Fassaden als echte 3D-Modelle und macht daraus Bilder (bilder/fassaden/).
// Hier werden sie auf einfache Kisten geklebt: unten ein Erdgeschoss mit Läden oder Eingangshalle, darüber die Stockwerke,
// oben ein Gesims und Technik auf dem Dach. Immer ganze Fenster: Die Breite wird so gestreckt, dass kein Fenster an der Ecke abgeschnitten ist.
//
// Damit nicht jedes vierte Fenster gleich aussieht, würfelt die Grafikkarte für jedes Fenster aus, wie hell es ist
// und ob nachts Licht brennt. Alle Häuser einer Art teilen sich ein Material (wenige Zeichenaufrufe).
// Fehlen die Bilder, oder steht ?altestadt in der Adresse, baut das Spiel die alten Häuser.

import * as THREE from 'three';
import { foto } from './texturen.js';

const FELD = 3.2, STOCK = 3.2, EG = 4.2;   // Maße wie in tools/fassaden_blender.py (Meter)
// Art → Erdgeschoss, Wandfarben, Anteil in den Häuserzeilen
const ARTEN = {
  altbau: { eg: 'eg_laden', farben: [0xf3e2bd, 0xe9c58f, 0xe7b493, 0xf4efe2, 0xd9dcc4, 0xe5c7bd, 0xc9d3da, 0xf0d694], anteil: 0.45 },
  backstein: { eg: 'eg_backstein', farben: [0xd98a6c, 0xc47458, 0xe0a27e, 0xb9826c, 0xd8b79a], anteil: 0.25 },
  buero: { eg: 'eg_lobby', farben: [0xf2f0ea, 0xd9dbdc, 0xe6dccb, 0xbfc6cb], anteil: 0.18 },
  glas: { eg: 'eg_lobby', farben: [0xcfe2ef, 0xb8c9d6, 0xd6e4dc, 0x9fb4c4], anteil: 0.12 },
};
const BILDER = ['altbau', 'backstein', 'buero', 'glas', 'eg_laden', 'eg_backstein', 'eg_lobby'];
export const fassadenDa = () => !(typeof location !== 'undefined' && /altestadt/.test(location.search)) && BILDER.every(n => foto('fassade_' + n) && foto('fassade_' + n + '_n'));   // (geladen werden sie in texturen.js)

const mats = new Map();
const bilder = new Map();   // Tag, Abend und Nacht teilen sich die Bilder
function bild(name, farbe) {
  if (bilder.has(name)) return bilder.get(name);
  const t = new THREE.Texture(foto(name));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (farbe) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  bilder.set(name, t);
  return t;
}
function material(name, abend) {
  const k = name + (abend || 'tag'), nacht = abend === 'nacht';
  if (mats.has(k)) return mats.get(k);
  const eg = name.startsWith('eg_');
  const m = new THREE.MeshStandardMaterial({ map: bild('fassade_' + name, true), normalMap: bild('fassade_' + name + '_n', false), vertexColors: true, roughness: 0.88, metalness: 0 });
  // Bild _n: Rot und Grün = Richtung der Fläche, Blau = 0 Wand (bekommt die Hausfarbe), 0,5 Rahmen, 1 Glas (spiegelt)
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float haus;\nvarying float vHaus;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvHaus = haus;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vHaus;
float wuerfel(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `
vec3 was = texture2D(normalMap, vNormalMapUv).xyz;
float wand = 1.0 - smoothstep(0.12, 0.4, was.z), glas = smoothstep(0.62, 0.9, was.z);
vec2 feld = vMapUv * vec2(4.0, ${eg ? '1.0' : '4.0'});
float fern = clamp(max(fwidth(feld.x), fwidth(feld.y)) * 2.0 - 0.3, 0.0, 1.0);   // ganz weit weg: Mittelwert statt Flimmern
float w1 = mix(wuerfel(vec3(floor(feld), vHaus)), 0.5, fern), w2 = wuerfel(vec3(floor(feld) + 71.0, vHaus + 5.0));
diffuseColor.rgb *= mix(vec3(1.0), vColor, wand) * mix(1.0, 0.35 + 0.5 * w1, glas);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.1, glas);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.55 * glas;')
      .replace('#include <normal_fragment_maps>', `vec3 mapN = vec3(was.xy * 2.0 - 1.0, 0.0); mapN.xy *= 1.0 - fern; mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy)));
normal = normalize(tbn * mapN);`)
      .replace('#include <emissivemap_fragment>', abend ? `
float an = mix(step(${eg ? '0.12' : nacht ? '0.56' : '0.7'}, w2), ${eg ? '0.88' : nacht ? '0.44' : '0.3'}, fern);
// Zimmerlicht: Gardinen und Rollos aus dem Bild bleiben sichtbar, unter der Decke ist es am hellsten
float hell = (0.25 + 2.2 * texture2D(map, vMapUv).g) * (0.45 + 0.55 * w1) * mix(0.55, 1.1, fract(feld.y * 0.999));
totalEmissiveRadiance += glas * an * mix(vec3(1.0, 0.58, 0.24), vec3(0.95, 0.84, 0.66), w1) * hell * ${nacht ? (eg ? '0.95' : '1.0') : '0.6'};
` : '');
  };
  m.customProgramCacheKey = () => 'fassade' + eg + (abend || 'tag');
  mats.set(k, m);
  return m;
}
let dachMat = null;
const dach = () => dachMat || (dachMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));

// Sammelt Vierecke: Ecke unten links, Richtung nach rechts (rx, rz), Breite und Höhe
class Flaechen {
  constructor(haus) { this.p = []; this.n = []; this.uv = []; this.c = []; this.h = []; this.haus = haus; }
  wand(x, y, z, rx, rz, breit, hoch, u, v0, v1, f) {
    const nx = -rz, nz = rx;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      this.p.push(x + rx * breit * a, y + hoch * b, z + rz * breit * a); this.n.push(nx, 0, nz); this.uv.push(u * a, v0 + (v1 - v0) * b); this.c.push(f.r, f.g, f.b); this.h.push(this.haus);
    }
  }
  // vier Wände einer Kiste (Mitte 0, 0); uv = null: ohne Bild
  rundum(w, d, y, hoch, f, uvs = null, ox = 0, oz = 0) {
    for (const [x, z, rx, rz, b] of [[-w / 2, d / 2, 1, 0, w], [w / 2, -d / 2, -1, 0, w], [w / 2, d / 2, 0, -1, d], [-w / 2, -d / 2, 0, 1, d]]) {
      const u = uvs ? Math.max(1, Math.round(b / FELD)) / 4 : 1;
      this.wand(x + ox, y, z + oz, rx, rz, b, hoch, u, uvs ? uvs[0] : 0, uvs ? uvs[1] : 1, f);
    }
  }
  deckel(w, d, y, f, ox = 0, oz = 0) {
    for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, 1], [1, -1], [-1, -1]]) { this.p.push(ox + a * w / 2, y, oz + b * d / 2); this.n.push(0, 1, 0); this.uv.push(0, 0); this.c.push(f.r, f.g, f.b); this.h.push(this.haus); }
  }
  form(x, y, z, dreh) {
    const g = new THREE.BufferGeometry();
    for (const [name, a, je] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.uv, 2], ['color', this.c, 3], ['haus', this.h, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, je));
    return g.rotateY(dreh).translate(x, y, z);
  }
}
const F = f => new THREE.Color(f);
const STEIN = F(0xd8d4ca), SOCKEL = F(0x7d7a75), KIES = F(0x77746e), KASTEN = F(0xa9adb0);

// Art für ein Haus in einer Häuserzeile auswürfeln (r = Zufall von 0 bis 1)
export function artWuerfeln(r, stock) {
  let w = r();
  for (const n in ARTEN) if ((w -= ARTEN[n].anteil) < 0) return n === 'glas' && stock < 6 ? 'buero' : stock > 11 && n === 'altbau' ? 'backstein' : n;
  return 'altbau';
}

// Ein Haus bauen und in den Sammler S legen. (x, z) = Mitte, y = Höhe des Gehwegs. Gibt die Höhe des Hauses zurück.
//   ohneEG = nur Stockwerke (für den Absatz oben auf einem Hochhaus)
export function stadthaus(S, r, { art = 'altbau', breit, tief, hoch, x, y, z, dreh = 0, abend = false, ohneEG = false }) {
  const A = ARTEN[art], nr = Math.floor(r() * 997), f = F(A.farben[Math.floor(r() * A.farben.length)]);
  const unten = ohneEG ? 0 : EG, stock = Math.max(1, Math.round((hoch - unten) / STOCK)), h = unten + stock * STOCK;
  if (!ohneEG) {
    const e = new Flaechen(nr); e.rundum(breit, tief, 0, EG, f, [0.004, 0.996]); S.dazu(material(A.eg, abend), e.form(x, y, z, dreh));
  }
  const o = new Flaechen(nr), ab = Math.floor(r() * 4) / 4;   // ab: Der Balkon sitzt nicht bei jedem Haus im selben Stock
  o.rundum(breit, tief, unten, stock * STOCK, f, [ab, ab + stock / 4]); S.dazu(material(art, abend), o.form(x, y, z, dreh));
  // Dach: Gesims, Kies, ein paar Kästen mit Technik; unten ein Sockel, der am Hang bis in den Boden reicht
  const D = new Flaechen(nr), rand = art === 'altbau' ? 0.7 : art === 'glas' ? 0.1 : 0.3, g = art === 'altbau' || art === 'buero' ? STEIN : art === 'glas' ? KASTEN : f;
  if (rand > 0.2) { D.rundum(breit + rand * 0.5, tief + rand * 0.5, h - 0.35, 0.25, g); D.deckel(breit + rand * 0.5, tief + rand * 0.5, h - 0.1, g); }
  D.rundum(breit + rand, tief + rand, h - 0.1, 0.55, g); D.deckel(breit + rand, tief + rand, h + 0.45, KIES);
  if (!ohneEG) {
    D.rundum(breit + 0.04, tief + 0.04, -1.5, 1.5, SOCKEL);
    for (let k = 0; k < 2; k++) {
      const w = breit * (0.12 + r() * 0.16), t = tief * (0.12 + r() * 0.16), ox = (r() - 0.5) * breit * 0.55, oz = (r() - 0.5) * tief * 0.55, hh = 1 + r() * 1.8;
      D.rundum(w, t, h + 0.45, hh, KASTEN, null, ox, oz); D.deckel(w, t, h + 0.45 + hh, KASTEN, ox, oz);
    }
  }
  S.dazu(dach(), D.form(x, y, z, dreh));
  return h;
}
