// Rennspiel – wie spannend sind die Rennen? Künstliche Spieler fahren viele Rennen gegen die Computerfahrer.
//   node tools/spannung.mjs                       alle Fahrzeuge, Gegner passen sich an, mittel
//   GEGNER=schwer ART=fest node tools/spannung.mjs f1 super     nur diese Fahrzeuge; fest = Gegner wie früher (immer gleich schnell)
//   RENNEN=10 node tools/spannung.mjs             so viele Rennen je Zeile (das Gelernte geht ins nächste Rennen mit)
// Die Spieler: „schnell“ (bremst spät, ohne Bremshilfe), „Hilfe“ (Vollgas mit Bremshilfe), „ruhig“ (bremst früh, lenkt spät, ist deutlich langsamer).
// Jeder hat gute und schlechte Tage und macht Fehler. Rechnet auf allen Kernen zugleich.
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

const RENNEN = +(process.env.RENNEN || 6), GEGNER = process.env.GEGNER || 'mittel', ART = process.env.ART === 'fest' ? 'fest' : 'spannend';
const FAELLE = [
  ['f1', 'wald', '', true], ['f1', 'kueste', '', true], ['f1', 'hafen', '', true], ['f1', 'wald', '', false],
  ['super', 'metropole', 'taurino', true], ['super', 'landstrasse', 'falkner', true], ['super', 'riviera', 'stallone', false], ['super', 'landstrasse', 'falkner', 'neu'], ['super', 'riviera', 'stallone', 'neu'],
  ['modell', 'wohnzimmer', '', true], ['drift', 'drift_rallye', '', true], ['slot', 'slot_gross', '', true]];
const FAHRER = { schnell: { spaet: 1.2, verzug: 9, k: 1.5 }, Hilfe: { hilfe: true, verzug: 9, k: 1.5 }, ruhig: { spaet: 0.85, verzug: 13, k: 1.3 } };

if (process.send) process.on('message', async m => process.send(await fall(m)));
else {
  const nur = process.argv.slice(2), jobs = [];
  for (const f of FAELLE) if (!nur.length || nur.includes(f[0])) for (const w of Object.keys(FAHRER)) jobs.push({ f, w });
  const erg = new Array(jobs.length); let n = 0, offen = jobs.length;
  console.log(`${RENNEN} Rennen je Zeile, Gegner ${GEGNER}, ${ART === 'fest' ? 'immer gleich schnell (wie früher)' : 'passen sich an'}. Abstand = zum Sieger, oder als Sieger zum Zweiten.`);
  for (let k = 0; k < Math.max(1, cpus().length - 2); k++) {
    const p = fork(fileURLToPath(import.meta.url)); let i = -1;
    const weiter = () => { if (n >= jobs.length) return p.kill(); i = n++; p.send(jobs[i]); };
    p.on('message', r => { erg[i] = r; if (--offen === 0) ausgabe(erg); weiter(); }); weiter();
  }
}
function ausgabe(erg) {
  for (const r of erg) console.log(r.text);
  const a = erg.flatMap(r => r.rennen), sp = a.filter(r => r.ab < 2).length;
  console.log(`Zusammen: Sieg ${proz(a.filter(r => r.platz === 1).length, a.length)}, unter 2 s Abstand ${proz(sp, a.length)}, unter 1 s ${proz(a.filter(r => r.ab < 1).length, a.length)}`);
}
function proz(x, n) { return Math.round(100 * x / n) + ' %'; }

async function fall({ f: [fz, id, auto, arcade], w }) {
  const { STRECKEN } = await import('../js/strecken.js'), { baueStrecke } = await import('../js/strecke.js');
  const { baueRennen } = await import('../js/rennbau.js'), { koennenMerken } = await import('../js/spannung.js'), { schluessel } = await import('../js/werkstatt.js');
  const T = baueStrecke(STRECKEN.find(s => s.id === id)), F = FAHRER[w], sc = T.sc, klein = !!T.def.modell, dt = 1 / 60, out = [];
  const E = { fahrzeug: fz, modus: 'rennen', supercar: auto, runden: klein ? 5 : 3, runden_super: 1, gegner: klein ? 3 : 7, gegner_super: 5, staerke: GEGNER, gegnerart: ART, verkehr: process.env.VERKEHR || 'aus', bremshilfe: !!F.hilfe, traktion: true, arcade, tempo: 'mittel', boxen: false, lack: 0, farbe: 0, koennen: {} };
  for (let nr = 0; nr < RENNEN; nr++) {
    const R = baueRennen(E, T), ich = R.ich, a = ich.a, alt = [], tag = 1 + (Math.random() - 0.5) * 0.05;
    let t = 0, patzer = 0, wechsel = 0, platz = 0, neben = 0;
    while (t < 900 && ich.ziel === null || (R.phase !== 'fertig' && ich.ziel !== null && !R.autos.some(c => !c.ich && c.ziel !== null))) {
      let lenk = 0, gas = 1, brems = 0;
      if (R.phase === 'los' && Math.random() < dt / 40) patzer = 0.8;   // alle 40 s ein Fehler: zu früh vom Gas
      patzer -= dt;
      if (R.slot) { const pl = Math.min(R.plan[0][T.index(a.s + a.u * 0.12)], R.plan[1][T.index(a.s + a.u * 0.12)]) * (w === 'ruhig' ? 0.8 : w === 'Hilfe' ? 0.9 : 0.96) * tag; if (a.u > pl) { gas = 0; brems = a.u > pl * 1.06 ? 1 : 0; } }
      else {
        const L = R.LS, j = T.index(a.s + (klein ? 0.25 : 0.5) * Math.abs(a.u) + 6 * sc), sh = Math.sin(a.h), ch = Math.cos(a.h);
        // Ist vorn jemand im Weg, fährt der Spieler auf der freien Seite vorbei
        let aus = 0; for (const o of R.autos) if (!o.ich) { let ab = o.a.s - a.s; if (ab < -T.laenge / 2) ab += T.laenge; if (ab > -4 * sc && ab < 28 * sc && Math.abs(o.a.d - a.d) < 2.6 * sc && o.a.u < a.u + 2 * sc) aus = (o.a.d > 0 ? -1 : 1) * 3 * sc; }
        const dx = L.lx[j] + T.tz[j] * aus - a.x, dz = L.lz[j] - T.tx[j] * aus - a.z;
        alt.push(Math.max(-1, Math.min(1, F.k * Math.atan2(dx * ch - dz * sh, Math.max(sc, dx * sh + dz * ch)))));
        lenk = alt.length > F.verzug ? alt.shift() : 0;
        if (!F.hilfe) { const pl = L.tempo[T.index(a.s + Math.abs(a.u) * 0.5)] * F.spaet * tag; if (a.u > pl) { gas = 0; brems = 1; } }
      }
      if (patzer > 0) gas = 0;
      R.update(dt, { lenk, gas, brems, hand: 0 }); t += dt;
      if (R.phase === 'los' && ich.ziel === null) { if (platz && platz !== ich.platz && R.leitung ? ich.weg > R.runden * T.laenge * 0.5 : false) wechsel++; platz = ich.platz; if (Math.abs(a.d) > T.hb[a.idx] + sc) neben += dt; }
      if (t > 1200) break;
    }
    const erster = Math.min(...R.autos.filter(c => !c.ich && c.ziel !== null).map(c => c.ziel));
    out.push({ platz: ich.ziel === null ? 99 : 1 + R.autos.filter(c => c.ziel !== null && !c.ich && c.ziel < ich.ziel).length, ab: ich.ziel === null ? 99 : Math.min(99, Math.abs(erster - ich.ziel)), wechsel, neben: neben / t, niveau: R.leitung ? R.leitung.niveau : 0, zeit: ich.ziel });
    if (R.leitung) koennenMerken(E, schluessel(E), id, R.leitung.niveau);
  }
  const g = arcade === 'neu' ? 'Neu' : arcade ? 'Arcade' : 'echter';
  return { rennen: out, text: `${fz.padEnd(6)} ${id.padEnd(12)} ${g.padEnd(6)} ${w.padEnd(7)} Platz ${out.map(r => r.platz).join(' ')} · Abstand ${out.map(r => r.ab.toFixed(1)).join(' ')} s · Platzwechsel (2. Hälfte) ${(out.reduce((s, r) => s + r.wechsel, 0) / out.length).toFixed(1)} · Können ${out.map(r => r.niveau.toFixed(2)).join(' ')} · neben ${proz(out.reduce((s, r) => s + r.neben, 0), out.length)}` };
}
