// Rennspiel – Dorfhäuser, die ganz aus Code entstehen (statt der Kenney-Modelle).
//
// Jedes Haus wird ausgewürfelt: Breite, ein oder zwei Stockwerke, Dach längs oder mit dem Giebel zur Straße, Fachwerk,
// Fensterläden, Gauben, Schornstein, Garage, Hecke oder Zaun. Alles ist ausgedacht.
//
// Damit es auf dem iPad flüssig bleibt, teilen sich ALLE Häuser drei Materialien (Putz, Dachziegel, Kleinteile).
// Die Farben stehen an den Ecken der Dreiecke. stadtbau.js fügt am Ende alles zu wenigen großen Formen zusammen.
//
// Maße in Metern. Beim Bauen liegt die Mitte des Hauses bei x = z = 0, der Boden bei y = 0, die Haustür zeigt nach +z.

import * as THREE from 'three';
import * as TX from './texturen.js';

const WAND = [0xf3ead6, 0xf7f3e8, 0xead9b6, 0xe3e6dc, 0xf0d9c4, 0xe9cfa2, 0xd9dfe2, 0xf0e3b8];
const ZIEGEL = [0xb5523a, 0xa4452f, 0xbf6545, 0x7d4a3a, 0x6a6e76, 0x8c3f30];
const LADEN = [0x3f6b4a, 0x4a6f8c, 0x7a3b30, 0x5b4a3c, 0x8aa39a];
const TUER = [0x5a3a26, 0x2f5140, 0x7a2f2a, 0x3b4c60, 0x8a6a48];
const BALKEN = 0x4a3426, WEISS = 0xf4f2ec, SOCKEL = 0x9c968c, GRUEN = [0x3d5f2b, 0x4a6e34, 0x35552a];

let mats = null;
export function dorfMaterialien() {
  if (!mats) {
    const p = TX.putz(), z = TX.ziegel(), t = TX.dorfTeile();
    mats = {
      putz: new THREE.MeshStandardMaterial({ map: p.map, vertexColors: true, roughness: 0.95 }),
      ziegel: new THREE.MeshStandardMaterial({ ...z, vertexColors: true, roughness: 0.8 }),
      teile: new THREE.MeshStandardMaterial({ ...t, vertexColors: true, roughness: 0.55 }),
    };
  }
  return mats;
}

// Sammelt Flächen für ein Material: Ecken, Bild-Koordinaten, Farben
class Flaechen {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; }
  // Viereck a b c d gegen den Uhrzeigersinn (von außen gesehen), uv je Ecke, dunkel = Helligkeit unten und oben (gemalter Schatten)
  viereck(a, b, c, d, uv, farbe, unten = 1, oben = 1) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...[a, b, c, d][k]); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.uv.push(...uv[k]);
      const h = k < 2 ? unten : oben; this.c.push(farbe.r * h, farbe.g * h, farbe.b * h);
    }
  }
  form() {
    const g = new THREE.BufferGeometry();
    for (const [name, a, je] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.uv, 2], ['color', this.c, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, je));
    return g;
  }
}
const F = f => new THREE.Color(f);
// Bildfeld aus TX.dorfTeile (ein wenig nach innen gerückt, damit kein Nachbarfeld durchscheint)
const feldUv = (name, um = 1) => { const [i, j] = TX.DORF_FELD[name], e = 0.006, a = i / 4 + e, b = (i + 1) / 4 - e, o = 1 - j / 2 - e, u = 1 - (j + 1) / 2 + e; return um > 0 ? [[a, u], [b, u], [b, o], [a, o]] : [[b, u], [a, u], [a, o], [b, o]]; };

// Eine Kiste aus fünf Flächen (ohne Boden). art = Bildfeld für alle Seiten
function kiste(S, x0, x1, y0, y1, z0, z1, farbe, art = 'holz') {
  const f = F(farbe), uv = feldUv(art);
  S.viereck([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uv, f);
  S.viereck([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], uv, f);
  S.viereck([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], uv, f);
  S.viereck([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], uv, f);
  S.viereck([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], uv, f);
}

// Baukörper mit Satteldach. b × t Grundfläche, h = Traufhöhe, first = Höhe des Dachs, der First läuft entlang x.
// legen(x, y, z) dreht und schiebt jeden Punkt an seinen Platz (so kann derselbe Körper auch quer stehen).
function koerper(P, Z, S, { b, t, h, first, wand, dach, traufe = 0.55, ort = 0.4, legen = (x, y, z) => [x, y, z] }) {
  const w = F(wand), x = b / 2, z = t / 2, m = 2.4, v = (a, b2, c, d, uv, f, u, o) => P.viereck(legen(...a), legen(...b2), legen(...c), legen(...d), uv, f, u, o);
  const wandUv = (l, y0, y1) => [[0, y0 / m], [l / m, y0 / m], [l / m, y1 / m], [0, y1 / m]];
  // Wände: unten etwas dunkler (Spritzwasser), oben unter dem Dach auch (Schatten der Traufe)
  const sock = 0.45, teile = [[sock, 1.3, 0.86, 1], [1.3, h - 0.7, 1, 1], [h - 0.7, h, 1, 0.74]];
  for (const [y0, y1, u, o] of teile) {
    v([-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z], wandUv(b, y0, y1), w, u, o);
    v([x, y0, -z], [-x, y0, -z], [-x, y1, -z], [x, y1, -z], wandUv(b, y0, y1), w, u, o);
    v([x, y0, z], [x, y0, -z], [x, y1, -z], [x, y1, z], wandUv(t, y0, y1), w, u, y1 === h ? 1 : o);
    v([-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z], wandUv(t, y0, y1), w, u, y1 === h ? 1 : o);
  }
  // Giebel (Dreiecke, als Viereck mit zwei gleichen Ecken)
  const g = [[0, h / m], [t / m, h / m], [t / 2 / m, (h + first) / m], [t / 2 / m, (h + first) / m]];
  v([x, h, z], [x, h, -z], [x, h + first, 0], [x, h + first, 0], g, w, 1, 0.8);
  v([-x, h, -z], [-x, h, z], [-x, h + first, 0], [-x, h + first, 0], g, w, 1, 0.8);
  // Sockel aus Stein, steht 4 cm vor
  const s = 0.04, so = F(SOCKEL), sv = (a, b2, l) => { const [ax, az] = a, [bx, bz] = b2; v([ax, -0.6, az], [bx, -0.6, bz], [bx, sock, bz], [ax, sock, az], wandUv(l, 0, 1), so, 0.6, 1); };
  sv([-x - s, z + s], [x + s, z + s], b); sv([x + s, -z - s], [-x - s, -z - s], b); sv([x + s, z + s], [x + s, -z - s], t); sv([-x - s, -z - s], [-x - s, z + s], t);
  v([-x - s, sock, z + s], [x + s, sock, z + s], [x, sock, z], [-x, sock, z], wandUv(b, 0, 0.1), so);
  // Dach: zwei schräge Platten mit Überstand und sichtbarer Dicke
  const steil = first / z, zu = z + traufe, yu = h - traufe * steil, d = 0.16, X = x + ort, lang = Math.hypot(zu, first + traufe * steil), dF = F(dach), dq = (a, b2, c, e, uv, f, u, o) => Z.viereck(legen(...a), legen(...b2), legen(...c), legen(...e), uv, f, u, o);
  const zuv = [[0, 0], [2 * X / 2, 0], [2 * X / 2, lang / 2], [0, lang / 2]], yf = h + first;
  dq([-X, yu + d, zu], [X, yu + d, zu], [X, yf + d, 0], [-X, yf + d, 0], zuv, dF, 0.94, 1.04);
  dq([X, yu + d, -zu], [-X, yu + d, -zu], [-X, yf + d, 0], [X, yf + d, 0], zuv, dF, 0.94, 1.04);
  const holz = F(WEISS), hu = feldUv('holz'), sq = (a, b2, c, e, f, u = 1) => S.viereck(legen(...a), legen(...b2), legen(...c), legen(...e), hu, f, u, u);
  // Untersicht (dunkel) und Stirnbretter
  sq([-X, yu, -0 + zu], [-X, yf, 0], [X, yf, 0], [X, yu, zu], holz, 0.5); sq([X, yu, -zu], [X, yf, 0], [-X, yf, 0], [-X, yu, -zu], holz, 0.5);
  for (const e of [1, -1]) { const q = [[e * X, yu - 0.06, zu], [e * X, yf - 0.06, 0], [e * X, yf + d, 0], [e * X, yu + d, zu]], q2 = [[e * X, yf - 0.06, 0], [e * X, yu - 0.06, -zu], [e * X, yu + d, -zu], [e * X, yf + d, 0]]; for (const k of [q, q2]) sq(...(e > 0 ? k : [k[1], k[0], k[3], k[2]]), holz, 0.92); }
  // Dachrinne vorn und hinten, Firstziegel
  const rinne = F(0x7d8083);
  for (const e of [1, -1]) { const a = zu + 0.11, r0 = [[-e * X, yu - 0.03, e * a], [e * X, yu - 0.03, e * a], [e * X, yu + 0.1, e * a], [-e * X, yu + 0.1, e * a]]; sq(...r0, rinne); sq([-e * X, yu + 0.1, e * a], [e * X, yu + 0.1, e * a], [e * X, yu + 0.1, e * (zu - 0.02)], [-e * X, yu + 0.1, e * (zu - 0.02)], rinne, 0.35); }
  for (const e of [1, -1]) dq([-e * X, yf + d - 0.06, e * 0.16], [e * X, yf + d - 0.06, e * 0.16], [e * X, yf + d + 0.09, 0], [-e * X, yf + d + 0.09, 0], [[0, 0.02], [X, 0.02], [X, 0.14], [0, 0.14]], dF, 0.8, 1.05);
}

// Dinge auf einer Wand: (u nach rechts, y nach oben, vor = Abstand vor der Wand) → Raum. Wand 'v' vorn, 'h' hinten, 'r' rechts (+x), 'l' links
const wandOrt = (seite, b, t) => (u, y, vor = 0) => seite === 'v' ? [u, y, t / 2 + vor] : seite === 'h' ? [-u, y, -t / 2 - vor] : seite === 'r' ? [b / 2 + vor, y, -u] : [-b / 2 - vor, y, u];
const tafel = (S, W, u, y, w, h, vor, art, farbe = 0xffffff, unten = 1, oben = 1) => S.viereck(W(u - w / 2, y, vor), W(u + w / 2, y, vor), W(u + w / 2, y + h, vor), W(u - w / 2, y + h, vor), feldUv(art), F(farbe), unten, oben);
// Leiste: flache Kiste auf der Wand (vier Seiten und die Vorderseite)
function leiste(S, W, u0, u1, y0, y1, vor, farbe) {
  const f = F(farbe), uv = feldUv('holz');
  S.viereck(W(u0, y0, vor), W(u1, y0, vor), W(u1, y1, vor), W(u0, y1, vor), uv, f);
  S.viereck(W(u0, y1, vor), W(u1, y1, vor), W(u1, y1, 0), W(u0, y1, 0), uv, f, 1, 1);
  S.viereck(W(u0, y0, 0), W(u1, y0, 0), W(u1, y0, vor), W(u0, y0, vor), uv, f, 0.5, 0.5);
  S.viereck(W(u0, y0, 0), W(u0, y0, vor), W(u0, y1, vor), W(u0, y1, 0), uv, f, 0.8, 0.8);
  S.viereck(W(u1, y0, vor), W(u1, y0, 0), W(u1, y1, 0), W(u1, y1, vor), uv, f, 0.8, 0.8);
}
// schräger Balken (nur die Vorderseite)
function strebe(S, W, u0, y0, u1, y1, dick, vor, farbe) {
  const l = Math.hypot(u1 - u0, y1 - y0), nx = -(y1 - y0) / l * dick / 2, ny = (u1 - u0) / l * dick / 2;
  S.viereck(W(u0 - nx, y0 - ny, vor), W(u1 - nx, y1 - ny, vor), W(u1 + nx, y1 + ny, vor), W(u0 + nx, y0 + ny, vor), feldUv('holz'), F(farbe));
}
function fenster(S, W, u, y, w, h, { art = 'fenster', laden = null, blumen = false, rahmen = WEISS } = {}) {
  leiste(S, W, u - w / 2 - 0.1, u + w / 2 + 0.1, y - 0.1, y + h + 0.1, 0.045, rahmen);           // Faschen rund ums Fenster
  tafel(S, W, u, y, w, h, 0.05, art, 0xffffff, 1, 0.78);
  leiste(S, W, u - w / 2 - 0.14, u + w / 2 + 0.14, y - 0.16, y - 0.09, 0.15, 0xc9c4ba);           // Fensterbank
  if (laden) for (const s of [-1, 1]) { const m = u + s * (w / 2 + 0.12 + w / 4); leiste(S, W, m - w / 4, m + w / 4, y - 0.05, y + h + 0.05, 0.06, laden); tafel(S, W, m, y - 0.05, w / 2, h + 0.1, 0.066, 'laden', laden); }
  if (blumen) { const q = [[u - w / 2, y - 0.09], [u + w / 2, y + 0.26]]; tafel(S, W, u, q[0][1], w, 0.35, 0.24, 'blumen'); S.viereck(W(q[0][0], q[1][1], 0.24), W(q[1][0], q[1][1], 0.24), W(q[1][0], q[1][1], 0.06), W(q[0][0], q[1][1], 0.06), feldUv('blumen').map(([a, b]) => [a, b * 0.5 + 0.24]), F(0xffffff)); }
}

// Ein ganzes Haus. r = Zufall (0…1), breit = Platz an der Straße, tief = Tiefe. Gibt { putz, ziegel, teile } zurück (Formen).
// vorne = so weit ist es von der Hauswand bis zum Gehweg (dort stehen Hecke, Zaun und der Weg zur Tür)
export function dorfhaus(r, breit, tief, vorne = 3) {
  const P = new Flaechen(), Z = new Flaechen(), S = new Flaechen();
  const nimm = l => l[Math.floor(r() * l.length)];
  const wand = nimm(WAND), dach = nimm(ZIEGEL), fach = r() < 0.28, laden = !fach && r() < 0.6 ? nimm(LADEN) : null, tuer = nimm(TUER), blumen = r() < 0.5;
  const stock = r() < 0.6 ? 2 : 1, quer = r() < 0.38;                          // quer = Giebel zur Straße
  const garage = breit > 11.4 && r() < 0.7 ? 3.2 : 0, b = breit - garage, t = tief, mx = garage ? -garage / 2 : 0;
  const h = 0.45 + stock * 2.75, spann = quer ? b : t, first = spann / 2 * (0.78 + r() * 0.3);
  const schieb = (x, y, z) => [x + mx, y, z];
  koerper(P, Z, S, quer ? { b: t, t: b, h, first, wand, dach, legen: (x, y, z) => schieb(z, y, -x) } : { b, t, h, first, wand, dach, legen: schieb });
  const W = {}; for (const s of 'vhrl') { const f = wandOrt(s, b, t); W[s] = (u, y, vor) => schieb(...f(u, y, vor)); }

  // Wie viele Felder (Fenster oder Tür) hat die Vorderseite?
  const feld = Math.max(3, Math.floor((b - 0.6) / (laden ? 2.5 : 2.1))), br = (b - 0.6) / feld;
  // Fachwerk: dunkle Balken im oberen Stock und im Giebel. Die Pfosten stehen zwischen den Fenstern, Streben nur dort, wo Platz ist
  const y0 = stock === 2 ? 3.3 : 0.5;
  if (fach) for (const s of 'vrl') {
    const l = (s === 'v' ? b : t) / 2, W0 = W[s], q = t * 0.24;
    leiste(S, W0, -l, l, y0 - 0.1, y0 + 0.1, 0.05, BALKEN); leiste(S, W0, -l, l, h - 0.22, h - 0.04, 0.05, BALKEN);
    const pfosten = s === 'v' ? Array.from({ length: feld - 1 }, (_, k) => -b / 2 + 0.3 + br * (k + 1)) : [-q - 0.72, -q + 0.72, q - 0.72, q + 0.72];
    for (const u of [-l + 0.09, ...pfosten, l - 0.09]) leiste(S, W0, u - 0.08, u + 0.08, y0, h - 0.1, 0.045, BALKEN);
    if (s !== 'v') for (const e of [-1, 1]) { strebe(S, W0, e * (l - 0.15), y0 + 0.1, e * (q + 0.8), h - 0.2, 0.14, 0.048, BALKEN); strebe(S, W0, e * (q - 0.8), y0 + 0.1, e * 0.05, h - 0.2, 0.14, 0.048, BALKEN); }
  }
  // Giebelseiten: Dachfenster im Giebel, bei Fachwerk mit Balken
  for (const s of quer ? 'v' : 'rl') {
    const l = spann / 2;
    if (fach) { leiste(S, W[s], -0.08, 0.08, h, h + first - 0.3, 0.045, BALKEN); for (const e of [-1, 1]) { strebe(S, W[s], e * l * 0.62, h, e * l * 0.16, h + first * 0.72, 0.14, 0.047, BALKEN); } leiste(S, W[s], -l * 0.52, l * 0.52, h + first * 0.46, h + first * 0.46 + 0.14, 0.05, BALKEN); }
    if (first > 2.6) for (const e of fach ? [-0.75, 0.75] : [0]) fenster(S, W[s], e, h + 0.35, 0.8, 1.0, { art: 'klein', laden: fach ? null : laden });
  }

  // Vorderseite: Tür an einem festen Feld, sonst Fenster
  const tuerFeld = Math.floor(r() * feld), art = r() < 0.5 ? 'fenster' : 'gardine';
  const fw = Math.min(1.15, br - (laden ? 1.25 : 0.7));
  for (let k = 0; k < feld; k++) {
    const u = -b / 2 + 0.3 + br * (k + 0.5);
    if (k === tuerFeld) {
      leiste(S, W.v, u - 0.62, u + 0.62, 0.3, 2.6, 0.06, WEISS); tafel(S, W.v, u, 0.35, 1.04, 2.15, 0.065, 'tuer', tuer, 1, 0.85);
      kiste(S, u + mx - 0.8, u + mx + 0.8, -0.3, 0.17, t / 2, t / 2 + 0.95, 0xb5b0a6); kiste(S, u + mx - 0.8, u + mx + 0.8, 0.17, 0.34, t / 2, t / 2 + 0.6, 0xbdb8ae);   // zwei Stufen
      // Vordach auf zwei Stützen aus Holz
      if (r() < 0.6) { const v = (y, z) => [[u + mx - 0.95, y, z], [u + mx + 0.95, y, z]]; const [a, a2] = v(2.72, t / 2 + 1.15), [c, c2] = v(3.1, t / 2 + 0.02); Z.viereck(a, a2, c2, c, [[0, 0], [0.95, 0], [0.95, 0.6], [0, 0.6]], F(dach)); S.viereck([a[0], 2.68, a[2]], [c[0], 3.0, c[2]], [c2[0], 3.0, c2[2]], [a2[0], 2.68, a2[2]], feldUv('holz'), F(BALKEN), 0.7, 0.7); leiste(S, (q, y, vo = 0) => [q, y, t / 2 + 1.09 + vo], a[0], a2[0], 2.62, 2.74, 0.06, BALKEN); }
      // Weg vom Gehweg zur Tür
      kiste(S, u + mx - 0.6, u + mx + 0.6, -0.4, 0.03, t / 2 + 0.9, t / 2 + vorne + 0.05, 0xa8a297);
    } else fenster(S, W.v, u, 1.25, fw, 1.35, { art, laden, blumen: blumen && r() < 0.5 });
    if (stock === 2) fenster(S, W.v, u, 4.0, fw, 1.3, { art, laden, blumen: blumen && r() < 0.8 });
  }
  // Seiten: zwei Fenster je Stockwerk (die Rückseite sieht man nie)
  for (const s of 'rl') for (let e = 0; e < stock; e++) for (const u of [-t * 0.24, t * 0.24]) if (!(garage && s === 'r' && e === 0)) fenster(S, W[s], u, 1.25 + e * 2.75, 1, 1.3, { art, laden: null });
  // Regenrohr an der Ecke
  if (!quer) kiste(S, mx - b / 2 + 0.12, mx - b / 2 + 0.22, 0, h - 0.35, t / 2 + 0.02, t / 2 + 0.12, 0x7d8083);

  // Gauben auf dem Dach (nur wenn die Traufe zur Straße zeigt)
  if (!quer && first > 3 && r() < 0.6) for (const u of b > 9 ? [-b * 0.22, b * 0.22] : [0]) {
    const zv = t / 2 * 0.72, yb = h + first * (1 - zv / (t / 2)), w = 0.75, hh = 1.25;
    const x0 = u + mx - w, x1 = u + mx + w, zh = zv - hh / (first / (t / 2)), wf = F(wand), uv = [[0, 0], [0.6, 0], [0.6, 0.5], [0, 0.5]];
    P.viereck([x0, yb, zv], [x1, yb, zv], [x1, yb + hh, zv], [x0, yb + hh, zv], uv, wf); 
    P.viereck([x1, yb, zv], [x1, yb + hh, zh], [x1, yb + hh, zh], [x1, yb + hh, zv], uv, wf, 0.85, 0.85); P.viereck([x0, yb + hh, zh], [x0, yb, zv], [x0, yb + hh, zv], [x0, yb + hh, zv], uv, wf, 0.85, 0.85);
    const gz = Math.max(0.1, zh - 0.62 / (first / (t / 2))), yo = yb + hh;
    for (const e of [1, -1]) { const q = [[u + mx + e * (w + 0.2), yo - 0.12, zv + 0.25], [u + mx + e * (w + 0.2), yo - 0.12, zh + 0.1], [u + mx, yo + 0.62, gz], [u + mx, yo + 0.62, zv + 0.25]]; const u4 = [[0, 0], [1, 0], [1, 0.5], [0, 0.5]], q2 = [q[1], q[0], q[3], q[2]]; Z.viereck(...(e > 0 ? q : q2), u4, F(dach)); S.viereck(...(e > 0 ? q2 : q), feldUv('holz'), F(WEISS), 0.6, 0.6); }   // oben Ziegel, unten Holz
    P.viereck([x0, yo, zv], [x1, yo, zv], [u + mx, yo + 0.5, zv], [u + mx, yo + 0.5, zv], uv, wf, 0.9, 0.8);
    fenster(S, (q, y, vo = 0) => [u + mx + q, y, zv + vo], 0, yb + 0.22, 0.95, 0.9, { art: 'klein' });
  }
  // Schornstein
  { const sx = mx + (r() - 0.5) * b * 0.4, sz = quer ? (r() - 0.5) * t * 0.4 : -t * 0.1, yk = h + first * 0.7; kiste(S, sx - 0.3, sx + 0.3, yk, h + first + 0.85, sz - 0.3, sz + 0.3, 0x9a5a46); kiste(S, sx - 0.36, sx + 0.36, h + first + 0.85, h + first + 0.95, sz - 0.36, sz + 0.36, 0x8b8780); }

  // Garage neben dem Haus, mit Einfahrt
  if (garage) {
    const x0 = mx + b / 2, x1 = x0 + garage - 0.2, zv = t / 2 - 1.2, zh = zv - 6, w = F(wand), uv = l => [[0, 0], [l / 2.4, 0], [l / 2.4, 1.1], [0, 1.1]];
    P.viereck([x0, -0.4, zv], [x1, -0.4, zv], [x1, 2.6, zv], [x0, 2.6, zv], uv(garage), w, 0.85, 1); P.viereck([x1, -0.4, zv], [x1, -0.4, zh], [x1, 2.6, zh], [x1, 2.6, zv], uv(6), w, 0.85, 1);
    P.viereck([x1, -0.4, zh], [x0, -0.4, zh], [x0, 2.6, zh], [x1, 2.6, zh], uv(garage), w);
    kiste(S, x0, x1 + 0.12, 2.6, 2.78, zh - 0.1, zv + 0.18, 0x6f7275);
    const G = (u, y, vo = 0) => [(x0 + x1) / 2 + u, y, zv + vo]; leiste(S, G, -1.3, 1.3, 0, 2.3, 0.04, WEISS); tafel(S, G, 0, 0, 2.4, 2.2, 0.05, 'tor', nimm([0xffffff, 0xd8d4ca, 0x8c7a66]), 1, 0.85);
    kiste(S, x0 + 0.1, x1 - 0.1, -0.4, 0.03, zv, t / 2 + vorne + 0.05, 0x9b978f);
  }
  // Vorgarten: Hecke, Lattenzaun oder offen – mit Lücke für Weg und Einfahrt
  const zz = t / 2 + vorne - 0.45, uT = -b / 2 + 0.3 + br * (tuerFeld + 0.5) + mx, rand = garage ? mx + b / 2 : breit / 2, was = r();
  for (const [a, e] of [[-breit / 2, uT - 0.75], [uT + 0.75, rand]]) if (e - a > 0.6) {
    if (was < 0.45) hecke(P, r, a, e, zz - 0.35, zz + 0.3, 0.95);
    else if (was < 0.8) { for (const y of [0.3, 0.72]) kiste(S, a, e, y, y + 0.08, zz - 0.03, zz, WEISS); for (let u = a + 0.07; u < e; u += 0.21) S.viereck([u - 0.05, 0.05, zz + 0.03], [u + 0.05, 0.05, zz + 0.03], [u + 0.05, 0.95, zz + 0.03], [u - 0.05, 0.95, zz + 0.03], feldUv('holz'), F(WEISS)); }
  }
  // ein paar runde Büsche am Haus
  for (let k = 0; k < 3; k++) { const u = mx + (r() - 0.5) * (b - 1); if (Math.abs(u - uT) > 1.3) busch(P, r, u, t / 2 + 0.55, 0.35 + r() * 0.3); }
  return { putz: P.form(), ziegel: Z.form(), teile: S.form() };
}

// Hecke: Kiste mit welliger Oberkante, oben heller als unten
function hecke(P, r, x0, x1, z0, z1, h) {
  const f = F(GRUEN[Math.floor(r() * 3)]), n = Math.max(1, Math.round((x1 - x0) / 0.7)); let ho = h, zo = z1;
  for (let k = 0; k < n; k++) {
    const a = x0 + (x1 - x0) * k / n, e = x0 + (x1 - x0) * (k + 1) / n, h2 = h + (r() - 0.5) * 0.14, z2 = z1 + (r() - 0.5) * 0.12, uv = [[a, 0], [e, 0], [e, h], [a, h]];
    P.viereck([a, -0.3, zo], [e, -0.3, z2], [e, h2, z2 - 0.08], [a, ho, zo - 0.08], uv, f, 0.45, 0.95); P.viereck([a, ho, zo - 0.08], [e, h2, z2 - 0.08], [e, h2, z0], [a, ho, z0], uv, f, 1.15, 1.05);
    ho = h2; zo = z2;
  }
  P.viereck([x1, -0.3, zo], [x1, -0.3, z0], [x1, ho, z0], [x1, ho, zo - 0.08], [[0, 0], [1, 0], [1, 1], [0, 1]], f, 0.5, 0.9); P.viereck([x0, -0.3, z0], [x0, -0.3, z1], [x0, h, z1 - 0.08], [x0, h, z0], [[0, 0], [1, 0], [1, 1], [0, 1]], f, 0.5, 0.9);
}
// Busch: unregelmäßige Halbkugel aus wenigen Flächen
function busch(P, r, x, z, g) {
  const f = F(GRUEN[Math.floor(r() * 3)]), N = 7, M = 3, q = [];
  for (let j = 0; j <= M; j++) { const w = j / M * Math.PI / 2; q.push(Array.from({ length: N }, (_, i) => { const a = i / N * 6.283, s = g * (0.88 + r() * 0.24); return [x + Math.cos(a) * Math.cos(w) * s, Math.sin(w) * s * 1.25 - 0.05, z + Math.sin(a) * Math.cos(w) * s]; })); }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N; P.viereck(q[j][k], q[j][i], q[j + 1][i], q[j + 1][k], [[0, 0], [0.3, 0], [0.3, 0.3], [0, 0.3]], f, 0.5 + j * 0.22, 0.72 + j * 0.22); }
}
