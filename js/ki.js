// Rennspiel – die Computerfahrer und die Ideallinie (ohne three.js, auch in node testbar).
//
// Ideallinie: Rennfahrer fahren Kurven außen an, innen am Scheitelpunkt vorbei und wieder nach außen.
// So wird der Bogen so weit wie möglich – und je weiter der Bogen, desto schneller kann man fahren
// (Tempo² = Haftung × Kurvenradius). Bei langsamen Kurven vor einer Geraden liegt der Scheitelpunkt etwas
// später: Man lenkt später ein, ist am Ausgang früher gerade und kann früher Gas geben.
// Folgen zwei Kurven direkt aufeinander (S-Kurve, Schikane), opfert die Linie die erste für die letzte.
//
// Tempo-Plan: Für jede Stelle der Linie wird ausgerechnet, wie schnell man dort höchstens sein kann
// und wo man vorher bremsen muss. Danach richten sich die Computerfahrer – und die Bremshilfe für dich.

import { lenkGrenze } from './physik.js';
import { MASSSTAB } from './strecke.js';

const G = 9.81, LUFT = 1.2;

// So findet das Programm die Linie ("kleinste Krümmung", wie bei selbstfahrenden Rennautos):
//   1. Die Strecke wird in Punkte geteilt. Jeder Punkt darf nur quer zur Fahrbahn rutschen, von Rand zu Rand.
//   2. Jeder Punkt wird immer wieder so verschoben, dass die Linie dort möglichst wenig "knickt".
//      Ein Knick ist: der Punkt liegt nicht in der Mitte zwischen seinen Nachbarn (zweite Differenz).
//      Gesucht ist die Linie, bei der die Summe aller Knicke im Quadrat am kleinsten ist.
//      (Früher wurde jeder Punkt nur in die Mitte seiner Nachbarn geschoben. Das ergibt den KÜRZESTEN Weg:
//      der klebt die ganze Kurve lang am Innenrand und ist viel zu eng – also langsam.)
//   3. Erst grob (alle 20 m), dann feiner (10 m, 5 m): so stimmen lange Bögen und kleine Ecken.
//   4. Später Scheitelpunkt: Wo man aus der Kurve heraus beschleunigt, zählt ein Knick mehr (SPAET).
//      Dann wird die Linie am Kurveneingang etwas enger und am Ausgang weiter – man kann früher Gas geben.
const SPAET = 1.2;     // 0 = genau gleichmäßiger Bogen, größer = späterer Scheitelpunkt
const STUFEN = [[20, 500], [10, 700], [5, 900]];   // [Abstand der Punkte in Metern, Durchgänge]

// Ein Durchgang-Paket auf einer Stufe. o = seitliche Verschiebung je Punkt (wird verändert), g = Gewicht je Punkt
function glaetten(cx, cz, nx, nz, unten, oben, o, g, runden) {
  const m = o.length;
  if (m < 6) return;
  const px = new Float64Array(m), pz = new Float64Array(m);
  for (let j = 0; j < m; j++) { px[j] = cx[j] + nx[j] * o[j]; pz[j] = cz[j] + nz[j] * o[j]; }
  for (let it = 0; it < runden; it++) {
    for (let j = 0; j < m; j++) {
      const a2 = (j + m - 2) % m, a1 = (j + m - 1) % m, b1 = (j + 1) % m, b2 = (j + 2) % m;
      const wa = g[a1], w0 = g[j], wb = g[b1], sum = wa + 4 * w0 + wb;
      // bester Platz für Punkt j, wenn die Nachbarn bleiben, wo sie sind
      const zx = (wa * (2 * px[a1] - px[a2]) + 2 * w0 * (px[a1] + px[b1]) + wb * (2 * px[b1] - px[b2])) / sum;
      const zz = (wa * (2 * pz[a1] - pz[a2]) + 2 * w0 * (pz[a1] + pz[b1]) + wb * (2 * pz[b1] - pz[b2])) / sum;
      // nur quer zur Fahrbahn verschieben und auf der Fahrbahn bleiben
      const w = (zx - cx[j]) * nx[j] + (zz - cz[j]) * nz[j];
      o[j] = Math.max(unten[j], Math.min(oben[j], w));
      px[j] = cx[j] + nx[j] * o[j]; pz[j] = cz[j] + nz[j] * o[j];
    }
  }
}

// seitliche Verschiebung der Linie an jedem Messpunkt ausrechnen. gewicht(i) = wie wichtig ist ein kleiner Knick dort
function linieSuchen(T, rechts, gewicht) {
  const n = T.n, sc = T.sc;
  const rand = T.def.modell ? 0.06 : 2.5;
  let off = new Float32Array(n);
  for (const [abstand, runden] of STUFEN) {
    const schritt = Math.max(1, Math.round(abstand * sc / T.ds));
    const m = Math.floor(n / schritt);
    if (m < 8) continue;
    const cx = [], cz = [], nx = [], nz = [], unten = [], oben = [], g = [];
    const o = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      const i = j * schritt;
      cx.push(T.x[i]); cz.push(T.z[i]); nx.push(T.tz[i]); nz.push(-T.tx[i]);
      const lim = Math.max(0, T.hb[i] - rand);
      unten.push(-lim);
      // Gegenverkehr links: höchstens bis kurz über die Mittellinie (nicht auf der Autobahn, dort ist die ganze Breite deine)
      oben.push(rechts && T.zone && T.zone[i] !== 3 ? Math.min(lim, T.hb[i] * 0.06) : lim);
      o[j] = Math.max(unten[j], Math.min(oben[j], off[i]));
      g.push(gewicht ? gewicht(i) : 1);
    }
    glaetten(cx, cz, nx, nz, unten, oben, o, g, runden);
    // zurück auf alle Messpunkte verteilen (weich von Punkt zu Punkt)
    const neu = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const j = Math.min(m - 1, Math.floor(i / schritt)), j2 = (j + 1) % m;
      // das letzte Stück vor dem Start kann etwas länger sein als die anderen
      const lang = j === m - 1 ? n - j * schritt : schritt;
      const f = (i - j * schritt) / lang;
      neu[i] = o[j] * (1 - f) + o[j2] * f;
    }
    off = neu;
  }
  return off;
}

// Punkte und Krümmung einer Linie aus der seitlichen Verschiebung
function linieAus(T, off) {
  const n = T.n, sc = T.sc;
  const lx = new Float32Array(n), lz = new Float32Array(n), kr = new Float32Array(n);
  for (let i = 0; i < n; i++) { lx[i] = T.x[i] + T.tz[i] * off[i]; lz[i] = T.z[i] - T.tx[i] * off[i]; }
  const w = Math.max(1, Math.round(8 * sc / T.ds));
  for (let i = 0; i < n; i++) {
    const a = (i + n - w) % n, b = (i + w) % n;
    const ax = lx[i] - lx[a], az = lz[i] - lz[a], bx = lx[b] - lx[i], bz = lz[b] - lz[i];
    const kreuz = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(lx[b] - lx[a], lz[b] - lz[a]);
    kr[i] = la * lb * lc > 1e-9 ? Math.abs(2 * kreuz / (la * lb * lc)) : 0;
  }
  return { off, lx, lz, kr };
}

// rechts = true: auf Straßen mit Gegenverkehr bleibt die Linie auf der rechten Straßenhälfte
export function ideallinie(T, p, { rechts = false } = {}) {
  const n = T.n, sc = T.sc;
  // 1. Durchgang: überall gleich wichtig = gleichmäßiger, möglichst weiter Bogen
  let L = linieAus(T, linieSuchen(T, rechts, null));
  if (SPAET > 0 && p && p.leistung) {
    // 2. Durchgang: Wo das Tempo nach der Kurve wieder steigt (Kurvenausgang), zählt ein Knick mehr.
    const v = tempoPlan(T, L.kr, p);
    const d = Math.max(1, Math.round(30 * sc / T.ds));
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const vor = v[(i + d) % n], hier = v[i];
      // nur in der Kurve (deutlich unter Höchsttempo) und nur, wenn es dahinter schneller wird
      const steigt = Math.max(0, Math.min(1, (vor - hier) / (0.12 * p.vMax)));
      const kurve = Math.max(0, Math.min(1, (0.95 * p.vMax - hier) / (0.3 * p.vMax)));
      g[i] = 1 + SPAET * steigt * kurve;
    }
    L = linieAus(T, linieSuchen(T, rechts, i => g[i]));
  }
  L.tempo = tempoPlan(T, L.kr, p);
  return L;
}

// Höchsttempo an jeder Stelle (m/s), mit Bremszonen davor
export function tempoPlan(T, kr, p, sicher = 0.9, bremsMal = 0.8) {
  const n = T.n, ds = T.ds;
  const q = 0.5 * LUFT * p.abtrieb / p.masse;   // Abtrieb pro Tempo² und kg
  const mu = p.haft * sicher;
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = kr[i], nenner = k - mu * q;
    v[i] = nenner <= 0 ? p.vMax : Math.min(p.vMax, Math.sqrt(mu * G / nenner));
  }
  const wid = 0.5 * LUFT * p.widerstand / p.masse;
  for (let runde = 0; runde < 2; runde++) {
    // rückwärts: rechtzeitig bremsen
    for (let k = 2 * n; k > 0; k--) {
      const i = k % n, j = (k + 1) % n;
      const vj = v[j];
      const brems = mu * (G + q * vj * vj) * p.bremse * (p.bremsGriff || 1) * bremsMal + wid * vj * vj;
      v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * brems * ds));
    }
    // vorwärts: beschleunigen braucht Zeit
    for (let k = 0; k < 2 * n; k++) {
      const i = k % n, j = (k + 1) % n;
      const vi = Math.max(v[i], 1);
      const zug = Math.min(p.leistung / (p.masse * vi) * (p.schub || 1), p.schubMax / p.masse * (p.schub || 1), mu * (G + q * vi * vi) * 0.55 * Math.min(p.zugGriff || 1, 1.3)) - wid * vi * vi;
      v[j] = Math.min(v[j], Math.sqrt(Math.max(0, v[i] * v[i] + 2 * Math.max(0, zug) * ds)));
    }
  }
  return v;
}

// Fahrgefühl „echter“: Ohne Arcade-Hilfe hält das Auto in der Kurve nur, was die Reifen wirklich hergeben. Der normale
// Tempo-Plan fährt ganz knapp an dieser Grenze – das schafft nur ein Computer. Für dich gibt es deshalb einen eigenen,
// vorsichtigeren Plan auf derselben Linie (sicher = so viel der Haftung wird benutzt, bremsen = so stark wird gebremst):
// Die roten Bremszonen fangen früher an, der Gang für die Kurve passt dazu, und die Bremshilfe bremst weiter herunter.
export function linieFuer(T, L, p, echt) {
  if (!echt || !p.echt || !L) return L;
  return { ...L, tempo: tempoPlan(T, L.kr, p, p.echt.sicher, p.echt.bremsen) };
}

// Zweiter Tempo-Plan für mutige Computerfahrer (gehört zu staerke 1,2): Er nutzt aus, dass ihre Autos dieselbe Arcade-Hilfe
// haben wie deins und deshalb in der Kurve mehr aushalten, als der normale Plan annimmt.
export const mutigerPlan = (T, L, p) => tempoPlan(T, L.kr, p, 0.9 * 1.44, 0.8 / 1.44 * 1.25);

// Ein Computerfahrer. staerke 0.8 … 1.0 = wie nah am Höchsttempo er fährt.
export function neuerFahrer(staerke = 0.95, mut = 0.5) {
  return { staerke, mut, extra: 0, extraZiel: 0, fehlerZeit: 0, fehler: 0 };
}

const NACHLENK = 3;   // so viel mehr lenken die Computerfahrer bei Höchsttempo (ausprobiert mit tools/sim.mjs)
// Lenkung zu einer Stelle auf der Ideallinie (auch für die Lenkhilfe des Spielers)
export function lenkZurLinie(a, T, L, extra = 0, vorausMal = 1) {
  const p = a.p, sc = T.sc;
  // kleine Autos fahren (für ihre Größe) viel engere Kurven: sie schauen weniger weit voraus
  const voraus = Math.max(7 * sc, ((T.def.modell ? 0.2 : 0.45) * Math.abs(a.u) + 4 * sc) * vorausMal);
  const i = T.index(a.s + voraus);
  const tx = L.lx[i] + T.tz[i] * extra, tz = L.lz[i] - T.tx[i] * extra;
  const dx = tx - a.x, dz = tz - a.z;
  const sh = Math.sin(a.h), ch = Math.cos(a.h);
  const vor = dx * sh + dz * ch, links = dx * ch - dz * sh;
  const al = Math.atan2(links, Math.max(vor, 0.1 * sc));
  const ld = Math.hypot(dx, dz);
  // Bei hohem Tempo rutschen die Reifen etwas zur Seite, das Auto braucht mehr Lenkeinschlag als auf dem Papier (NACHLENK)
  const mehr = 1 + NACHLENK * (a.u / p.vMax) ** 2;
  const delta = Math.atan(2 * (p.a + p.b) * Math.sin(al) / Math.max(ld, 1e-3)) * mehr;
  return Math.max(-1, Math.min(1, delta / lenkGrenze(p, a.u)));
}

// Fahrer entscheidet: lenken, Gas, Bremse. andere = alle Autos im Rennen (für Überholen)
export function fahren(f, a, T, L, andere, dt) {
  const p = a.p, sc = T.sc;
  const hbRand = T.hb[Math.max(0, a.idx)] - (T.def.modell ? 0.06 : 2);
  // Überholen und Ausweichen: Ist vorn jemand langsamer auf meiner Linie (ein Rennauto, ein Auto im Verkehr,
  // Gegenverkehr)? Dann auf der Seite vorbei, auf der Platz ist – und nur bremsen, wenn es nicht anders geht.
  let bremsWegen = Infinity;
  f.extraZiel = 0;
  const hind = [];
  // Mit Rennleitung (spannung.js) schlängeln sich die Computerfahrer mutiger durch den Verkehr: engere Lücken, schnellere Ausweicher,
  // spätes Bremsen. Vorher verloren sie dort ein Viertel ihrer Zeit, und bei Verkehr gab es kein Rennen mehr.
  const mutigV = !!f.spannend, bv = mutigV ? 40 : 16;
  for (const b of andere) {
    if (b === a) continue;
    let ab = b.s - a.s;
    if (ab < -T.laenge / 2) ab += T.laenge; if (ab > T.laenge / 2) ab -= T.laenge;
    // Wer viel schneller ist (oder wem Gegenverkehr entgegenkommt), muss weiter vorausschauen
    const rel = a.u - b.u;
    // auch wer gerade neben mir ist, zählt noch (sonst lenkt man beim Vorbeifahren zu früh zurück)
    const neben = -((b.lang || 5) / 2 + 3) * sc;
    if (ab <= neben || ab > Math.max(30 * sc, rel * 2.6 + 10 * sc) || (a.u <= b.u - 0.5 * sc && ab > 0)) continue;
    const breit = (b.breit ? b.breit / 2 + (mutigV ? 1.05 : 1.5) : 2.6) * sc;
    const linie = L.off[T.index(b.s)] || 0;   // wo meine Linie an seiner Stelle verläuft
    hind.push({ b, ab, rel, breit, plan: linie + f.extra, linie });
  }
  hind.sort((p, q) => p.ab - q.ab);
  const vorn = hind.find(h => Math.abs(a.d - h.b.d) < h.breit || Math.abs(h.linie - h.b.d) < h.breit);
  if (vorn) {
    const { b, ab, rel, breit } = vorn;
    const linB = L.off[T.index(b.s)] || 0;
    // Ist an dieser Stelle (seitlich d) frei? Andere Hindernisse kurz dahinter zählen mit.
    const frei = d => Math.abs(d) <= hbRand + 0.3 * sc && !hind.some(h => h !== vorn && h.ab < ab + (mutigV ? 28 : 45) * sc && Math.abs(h.b.d - d) < h.breit);
    const luft = mutigV && b.breit ? 0.02 : 0.4 * sc;
    const dL = b.d + breit + luft, dR = b.d - breit - luft;
    // (mutig: Ist links und rechts vom Vordermann zu, zählt auch die nächste Lücke daneben)
    const luecken = [dL, dR];
    if (mutigV && b.breit && !luecken.some(frei)) for (const h of hind) if (h !== vorn && h.ab < ab + 28 * sc) luecken.push(h.b.d + h.breit + luft, h.b.d - h.breit - luft);
    const seiten = luecken.filter(d => frei(d) && Math.abs(d - b.d) >= breit).sort((p, q) => Math.abs(p - vorn.plan) - Math.abs(q - vorn.plan));
    if (seiten.length) f.extraZiel = seiten[0] - linB;
    // so spät wie möglich bremsen: erst wenn der Bremsweg knapp wird und ich noch nicht daneben bin
    if (ab > 0 && (!seiten.length || Math.abs(a.d - b.d) < breit)) {
      const halt = 6 * sc + (b.lang ? b.lang / 2 + 2.4 : 0) * sc;
      if (ab < halt + rel * rel / (vorn.b.breit ? bv : 16) + 6 * sc) bremsWegen = Math.min(bremsWegen, Math.max(0, b.u) + Math.sqrt(Math.max(0, (vorn.b.breit ? bv : 16) * (ab - halt))));
    }
  }
  // Nie ganz stehen bleiben: Sonst warten ein Computerfahrer und ein Auto im Gegenverkehr ewig aufeinander
  if (mutigV && vorn && vorn.b.breit) {
    // Bist du so schnell, dass die Gegner ganz mutig fahren müssen (staerke über 1,1), schubsen sie leichte Autos auch mal weg – wie du.
    const rempeln = Math.max(0, Math.min(1, (f.staerke - 1.1) / 0.1));
    bremsWegen = Math.max(bremsWegen, 7, Math.abs(a.u) * rempeln);
  }
  f.extra += (f.extraZiel - f.extra) * Math.min(1, dt * (vorn && vorn.b.breit ? (mutigV ? 5 : 2.5) : 1.5));
  const lin = L.off[a.idx] || 0;
  f.extra = Math.max(-hbRand - lin, Math.min(hbRand - lin, f.extra));

  // kleine Fehler: manchmal zu spät bremsen oder etwas neben der Linie
  f.fehlerZeit -= dt;
  if (f.fehlerZeit <= 0) { f.fehlerZeit = 4 + Math.random() * 8; f.fehler = (Math.random() - 0.5) * Math.max(f.spannend ? 0.05 : 0, 1 - f.staerke) * 6; }

  a.lenkWunsch = lenkZurLinie(a, T, L, f.extra + f.fehler * sc);
  const i = T.index(a.s + Math.abs(a.u) * 0.25);
  let ziel = L.tempo[i] * f.staerke;
  // Mutiger als der Plan (staerke über 1, nur mit der Rennleitung aus spannung.js): Dann zählt ein zweiter Plan, der auch
  // früher genug bremst. Den normalen Plan einfach schneller zu fahren, endet im Kies.
  if (f.staerke > 1 && L.mutig) ziel = L.tempo[i] + (L.mutig[i] - L.tempo[i]) * Math.min(1.2, (f.staerke - 1) / 0.2);
  if (f.mal) ziel *= f.mal;   // abgefahrene Reifen: langsamer durch die Kurven
  if (Math.abs(f.extra) > 1 * sc) ziel *= 0.98;
  ziel = Math.min(ziel, bremsWegen);
  const diff = ziel - a.u, ein = p.vMax / 90;
  if (diff > 0) { a.gas = Math.min(1, 0.4 + diff / (3 * ein)); a.brems = 0; }
  else if (diff > -1.2 * ein) { a.gas = 0.25; a.brems = 0; }
  else { a.gas = 0; a.brems = Math.min(1, -diff / (5 * ein)); }
  // neben der Strecke: vorsichtig zurück
  if (a.grund >= 2) a.gas = Math.min(a.gas, 0.6);
}

// Bremshilfe für den Spieler: bremst selbst, wenn man zu schnell auf eine Kurve zufährt
export function bremsHilfe(a, T, L) {
  let i = T.index(a.s + Math.abs(a.u) * 0.2);
  // Mit der Arcade-Hilfe hält das Auto in der Kurve mehr aus, als der Tempo-Plan annimmt: Die Bremshilfe lässt es
  // deshalb schneller in die Kurve (kurve = so viel mal das Plan-Tempo).
  const A = !a.schlicht && a.arcade && a.p.arcade;
  // Fahrgefühl „echter“: Dort hält das Auto nur, was die Reifen wirklich hergeben – die Bremshilfe bremst früher (voraus)
  // und etwas weiter herunter (kurve), damit auch ein Mensch mit Schrecksekunde die Kurve schafft.
  // Wer bis in die Kurve hinein bremst, dem kommt das Heck.
  const X = !a.arcade && a.p.echt;
  let plan = L.tempo[i];
  if (X && X.voraus) { i = T.index(a.s + Math.abs(a.u) * X.voraus); plan = Math.min(plan, L.tempo[i]); }
  const SL = a.schlicht && a.p.schlicht;   // das schlichte Fahrmodell hat einen eigenen Wert
  const ziel = plan * (SL ? SL.kurve : A && A.kurve ? A.kurve : X && X.kurve ? X.kurve : 1.02), ein = a.p.vMax / 90;
  // Turbo (kleine Autos): Auf der Geraden darf das Auto schneller sein als das Höchsttempo – dann nicht dagegen bremsen
  if (a.turbo > 0 && L.tempo[i] > a.p.vMax * 0.92) return false;
  if (a.u > ziel + 0.8 * ein) {
    a.brems = Math.max(a.brems, Math.min(1, (a.u - ziel) / (4 * ein)));
    a.gas = Math.min(a.gas, 0.1);
    return true;
  }
  return false;
}
