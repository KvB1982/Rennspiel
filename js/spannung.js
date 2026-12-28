// Rennspiel – die Rennleitung für spannende Rennen (ohne three.js, auch in node testbar).
//
// Menü „Tempo der Gegner: passt sich dir an“. Die Idee kommt aus großen Rennspielen: Rennen machen am meisten Spaß,
// wenn die Gegner ungefähr so schnell sind wie man selbst und man bis zur letzten Kurve nicht weiß, wer gewinnt.
//
// So geht es – und das ist KEIN Schummeln mit dem Auto:
//   - Alle Autos behalten ihre Kraft, ihre Reifen und ihr Gewicht. Verstellt wird nur, wie mutig ein Computerfahrer
//     fährt (staerke: 1 = genau nach Tempo-Plan, 1,1 = näher an der Grenze, 0,9 = vorsichtiger).
//   - An deinem Auto wird nichts gebremst und nichts geschoben.
//   1. KÖNNEN: Die Rennleitung vergleicht, wie lange du und die anderen für dieselben Stücke der Strecke brauchen.
//      Daraus lernt sie, wie mutig ein Gegner fahren muss, um genau so schnell zu sein wie du (niveau).
//      Das merkt sich das Spiel auch fürs nächste Rennen (E.koennen).
//   2. DREHBUCH: Jeder Gegner hat einen Platz im Feld, den er ungefähr halten soll: Die Schnellen fahren am Anfang ein
//      paar Sekunden vor dir, die Langsamen dahinter. Bis kurz vor Schluss rücken alle zusammen.
//   3. OFFENES FINALE: Im letzten Teil des Rennens hört das Nachregeln Stück für Stück auf. Dann fährt jeder, was er
//      kann – wer gewinnt, entscheidest du.
//   4. DRUCK: Hängst du einem Gegner länger im Nacken, macht er auch mal einen Fehler (wie ein echter Fahrer).
//   5. WINDSCHATTEN: Wer dicht hinter einem anderen Auto herfährt, hat weniger Luftwiderstand. Das gilt für alle.
// Alle Zahlen sind geschätzt und mit tools/spannung.mjs nachgemessen.

export const SPANNUNG = {
  // Abstand in Sekunden (plus = vor dir), den der schnellste und der langsamste Gegner anstreben:
  // früh = am Anfang des Rennens, spaet = wenn das Finale beginnt. final = so viel mal so mutig wie „genau dein Tempo“ im Finale.
  // fehler = im Schnitt alle so viele Sekunden ein Fehler, wenn du Druck machst.
  leicht: { vornFrueh: 1.6, vornSpaet: -0.3, hintenFrueh: -3.5, hintenSpaet: -3.0, final: 0.985, fehler: 10 },
  mittel: { vornFrueh: 2.4, vornSpaet: 0, hintenFrueh: -3.0, hintenSpaet: -2.2, final: 0.99, fehler: 18 },
  schwer: { vornFrueh: 3.2, vornSpaet: 0.6, hintenFrueh: -2.4, hintenSpaet: -1.4, final: 1.005, fehler: 35 },
  zug: 0.04,             // je Sekunde falscher Abstand so viel mutiger oder vorsichtiger
  hoechstens: 0.15,      // mehr als das wird nie nachgeregelt
  finaleAb: 0.9,         // ab diesem Anteil des Rennens hört das Nachregeln langsam auf
  zusammenBis: 0.75,     // bis dahin ist das Feld zusammengerückt
  tagesform: 0.35,       // jeder Gegner hat mal einen guten, mal einen schlechten Tag (± Sekunden)
  von: 0.55, bis: 1.24,  // zwischen diesen Grenzen fährt ein Computerfahrer noch sauber (gemessen)
};
// So mutig fahren die Gegner im allerersten Rennen, wenn das Spiel dich noch nicht kennt
const ANFANG = { 'f1.arcade': 1.05, 'f1.echt': 0.85, 'super.arcade': 1.04, 'super.echt': 0.98, 'super.neu': 0.98, 'modell.arcade': 1, 'modell.echt': 0.9, 'drift.arcade': 0.95, 'drift.echt': 0.95, 'slot.arcade': 0.95, 'slot.echt': 0.95 };

// Rallye: Hier fährt jeder allein, die Zeiten der anderen stehen schon vor dem Start fest und ändern sich unterwegs nicht.
// Das Spiel merkt sich nur, wie lange du im Vergleich zum Tempo-Plan brauchst (1 = genau der Plan, 0,95 = 5 % schneller),
// und legt die Zeiten der anderen rund um deine: von … bis (so viel mal deine Zeit).
export const RALLYE_NAH = { leicht: [1.003, 1.08], mittel: [0.988, 1.06], schwer: [0.97, 1.03] };
const RALLYE_ANFANG = { arcade: 0.9, echt: 0.95, neu: 1 };
const RALLYE_WP = { wp_pass: 1.06, wp_nebel: 0.99, wp_alm: 1, wp_seen: 0.95 };   // auf manchen Prüfungen ist man gegen den Plan schneller (gemessen)
const wpMal = strecke => RALLYE_WP[strecke] ?? 1;
export function rallyeLesen(E, gefuehl, strecke) {
  const K = E.koennen || {}, s = 'rallye.' + gefuehl;
  const w = K[s + '.' + strecke] ?? (K[s] ?? RALLYE_ANFANG[gefuehl] ?? 1) * wpMal(strecke);
  return typeof w === 'number' && isFinite(w) ? klemme(w, 0.75, 1.6) : 1;
}
// wert = deine Zeit geteilt durch die Zeit im Tempo-Plan. Eine einzelne Fahrt zählt nur halb (mal läuft es gut, mal nicht).
export function rallyeMerken(E, gefuehl, strecke, wert) {
  if (!(wert > 0) || !isFinite(wert)) return;
  const s = 'rallye.' + gefuehl, alt = rallyeLesen(E, gefuehl, strecke), kennt = (E.koennen || {})[s + '.' + strecke] !== undefined;
  const neu = klemme(alt + klemme(wert - alt, -0.15, 0.25) * (kennt ? 0.5 : 0.8), 0.75, 1.6);
  E.koennen = { ...(E.koennen || {}), [s + '.' + strecke]: +neu.toFixed(4), [s]: +(neu / wpMal(strecke)).toFixed(4) };
}

const TEILE = 60;      // so viele Messlinien hat eine Runde
const klemme = (x, a, b) => Math.max(a, Math.min(b, x));

// Was weiß das Spiel schon über dich? Zuerst zählt diese Strecke, sonst dasselbe Fahrzeug auf anderen Strecken.
export function koennenLesen(E, schluessel, strecke) {
  const K = E.koennen || {}, w = K[schluessel + '.' + strecke] ?? K[schluessel] ?? ANFANG[schluessel] ?? 1;
  return typeof w === 'number' && isFinite(w) ? klemme(w, SPANNUNG.von, SPANNUNG.bis) : 1;
}
export function koennenMerken(E, schluessel, strecke, wert) {
  if (!(wert > 0) || !isFinite(wert)) return;
  E.koennen = { ...(E.koennen || {}), [schluessel]: +wert.toFixed(4), [schluessel + '.' + strecke]: +wert.toFixed(4) };
}

export class Rennleitung {
  // R = das Rennen, stufe = 'leicht' | 'mittel' | 'schwer', niveau = so mutig fährt ein Gegner, der so schnell ist wie du
  constructor(R, { stufe = 'mittel', niveau = 1 } = {}) {
    this.R = R; this.S = SPANNUNG[stufe] || SPANNUNG.mittel; this.niveau = niveau;
    this.teil = R.T.laenge / TEILE;
    this.takt = 0; this.gemessen = 0;
    const gegner = R.autos.filter(c => c.fahrer);
    // Startaufstellung: Vorn stehen die Schnellen, hinten die Langsamen (rolle 1 = der Schnellste … 0 = der Langsamste)
    gegner.forEach((c, k) => {
      c.rolle = gegner.length > 1 ? 1 - k / (gegner.length - 1) : 1;
      c.tagesform = (Math.random() * 2 - 1) * SPANNUNG.tagesform;
      c.druck = 0; c.patzer = 0;
      c.fahrer.staerke = niveau; c.fahrer.spannend = true;
    });
    for (const c of R.autos) c.linien = [];   // wann war das Auto an welcher Messlinie? [Zeit, wie mutig, freie Fahrt 1 oder 0]
  }

  // gefahrene Meter seit dem ersten Überfahren der Startlinie (davor: minus)
  weg(c) { const Lg = this.R.T.laenge, s = c.a.s; return c.runde <= 0 ? s - (s > Lg / 2 ? Lg : 0) : (c.runde - 1) * Lg + s; }

  // Wann war Auto c an der Stelle weg (Meter)? Zwischen zwei Messlinien wird gerechnet.
  zeitBei(c, weg) {
    const x = weg / this.teil, k = Math.floor(x), a = c.linien[k], b = c.linien[k + 1];
    if (!a) return null;
    if (b) return a[0] + (b[0] - a[0]) * (x - k);
    const da = c.weg / this.teil - k;         // die nächste Linie kommt erst noch: mit dem Ort von jetzt rechnen
    return da > 1e-6 ? a[0] + (this.R.zeit - a[0]) * Math.min(1, (x - k) / da) : a[0];
  }

  // Abstand zu dir in Sekunden (plus = er ist vor dir), null = noch keine Messung
  abstand(c, ich) {
    const vorn = c.weg >= ich.weg, t = vorn ? this.zeitBei(c, ich.weg) : this.zeitBei(ich, c.weg);
    return t === null ? null : (vorn ? 1 : -1) * (this.R.zeit - t);
  }

  schritt(dt) {
    const R = this.R, ich = R.ich, S = this.S;
    if (!ich || R.phase !== 'los') return;
    for (const c of R.autos) {
      c.weg = this.weg(c);
    }
    for (const c of R.autos) {
      const k = Math.floor(c.weg / this.teil);
      if (k < c.linien.length || c.ziel !== null) continue;
      // Hängt er hinter einem anderen Auto fest (weniger als 0,9 s dahinter)? Dann zeigt sein Tempo nicht, was er kann.
      const frei = R.autos.some(o => o !== c && o.weg > c.weg && o.weg - c.weg < Math.max(6 * R.sc, c.a.u * 0.9)) ? 0 : 1;
      for (let j = c.linien.length; j <= k; j++) c.linien.push([R.zeit, c.fahrer ? c.fahrer.staerke : 0, frei]);
    }
    this.windschatten();
    if (ich.ziel !== null) return;            // du bist im Ziel: jeder fährt so zu Ende, wie er gerade fährt
    this.takt -= dt;
    if (this.takt <= 0) { this.takt = 1; this.lernen(); }
    const teil = klemme(ich.weg / (R.runden * R.T.laenge), 0, 1);
    const zu = klemme(teil / SPANNUNG.zusammenBis, 0, 1);
    const vorn = S.vornFrueh + (S.vornSpaet - S.vornFrueh) * zu, hinten = S.hintenFrueh + (S.hintenSpaet - S.hintenFrueh) * zu;
    const finale = klemme((teil - SPANNUNG.finaleAb) / (1 - SPANNUNG.finaleAb), 0, 1);
    const grenze = SPANNUNG.hoechstens * (1 - finale);
    for (const c of R.autos) {
      if (!c.fahrer || c.ziel !== null) continue;
      const ab = this.abstand(c, ich); c.abstandIch = ab;
      let mut = 1;
      if (ab !== null) mut = 1 + klemme((hinten + (vorn - hinten) * c.rolle + c.tagesform - ab) * SPANNUNG.zug, -grenze, grenze);
      mut *= 1 + (S.final - 1) * finale;
      // Druck: Du klebst ihm am Heck. Je länger, desto eher bremst er zu früh und kommt von der Linie ab.
      c.druck = ab !== null && ab > 0.05 && ab < 1.1 ? c.druck + dt : 0;
      if (c.patzer > 0) { c.patzer -= dt; mut *= 0.88; }
      else if (c.druck > 3 && Math.random() < dt / S.fehler) { c.patzer = 1.3; c.druck = -4; c.fahrer.fehler = (Math.random() < 0.5 ? -1 : 1) * 1.3; c.fahrer.fehlerZeit = 1.3; R.melden(c.name + ' patzt!', 'info'); }
      const ziel = klemme(this.niveau * mut, SPANNUNG.von, SPANNUNG.bis);
      c.fahrer.staerke += (ziel - c.fahrer.staerke) * Math.min(1, dt * 1.5);   // nie ruckartig
    }
  }

  // Wie schnell bist du im Vergleich? Verglichen wird dasselbe Stück Strecke (ein Viertel der Runde, mindestens 10 s).
  lernen() {
    const R = this.R, ich = R.ich, werte = [], fest = [];
    for (const c of R.autos) {
      if (!c.fahrer || c.ziel !== null) continue;
      const k = Math.min(ich.linien.length, c.linien.length) - 1;
      let j = k - TEILE / 4; while (j > 4 && ich.linien[k][0] - ich.linien[j][0] < 10) j--;
      if (j < 4) continue;                    // der Start zählt nicht
      const du = ich.linien[k][0] - ich.linien[j][0], er = c.linien[k][0] - c.linien[j][0];
      let st = 0, frei = 0; for (let m = j; m <= k; m++) { st += c.linien[m][1]; frei += c.linien[m][2]; }
      const w = st / (k - j + 1) * klemme(er / du, 0.8, 1.25);
      if (frei > (k - j + 1) * 0.6) werte.push(w); else fest.push(w);
    }
    // Fahren alle im Stau, weiß man nur: So mutig wie w wäre schnell genug. Das darf die Gegner bremsen, aber nicht anspornen.
    if (!werte.length) for (const w of fest) werte.push(Math.min(w, this.niveau));
    if (!werte.length) return;
    werte.sort((a, b) => a - b);
    const m = werte[Math.floor(werte.length / 2)];
    // am Anfang schnell lernen, später ruhiger. (Ein einzelner Dreher von dir macht die Gegner nicht gleich lahm.)
    const schnell = Math.max(0.05, 0.5 / (1 + this.gemessen * 0.3));
    this.niveau = klemme(this.niveau + klemme(m - this.niveau, -0.12, 0.12) * schnell, SPANNUNG.von, SPANNUNG.bis);
    this.gemessen++;
  }

  // Windschatten: bis 45 m hinter einem anderen Auto, wenn man in seiner Spur fährt (nur große Autos, erst ab gut 100 km/h)
  windschatten() {
    const R = this.R; if (R.sc !== 1) return;
    const Lg = R.T.laenge;
    for (const c of R.autos) {
      let sog = 0;
      if (c.a.u > 28) for (const o of R.autos) {
        if (o === c || o.a.u < 25) continue;
        let ab = o.a.s - c.a.s; if (ab < -Lg / 2) ab += Lg; if (ab > Lg / 2) ab -= Lg;
        if (ab < 4 || ab > 45) continue;
        sog = Math.max(sog, 0.35 * (1 - (ab - 4) / 41 * 0.6) * klemme(1.6 - Math.abs(o.a.d - c.a.d) / 1.8, 0, 1));
      }
      c.a.sog = (c.a.sog || 0) + (sog - (c.a.sog || 0)) * 0.05;
    }
  }
}
