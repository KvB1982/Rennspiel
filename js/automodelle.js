// Rennspiel – fertige Auto-Modelle laden: die Supercars (sechs aus 3D AI Studio, eins von Sketchfab), der Formel-Rennwagen und der Verkehr.
//
// Alle Dateien macht tools/supercars.mjs aus den großen Vorlagen:
//   modelle/supercars/<id>.glb   Karosserie und vier einzelne Räder (drehen und lenken), Farbbild 1024
//   modelle/formel/formel.glb    genauso, für Rennwagen, ferngesteuertes Auto und Slotcar
//   modelle/verkehr/<art>.glb    ein Stück ohne einzelne Räder, Farbbild 512 (Kleinwagen, Limousine, Geländewagen, Transporter, Lkw, Bus)
// In jedem Farbbild ist der Lack blau gespeichert. lackMaterial tauscht das Blau gegen die gewünschte Farbe.
// Fehlt eine Datei (oder steht ?ohnemodelle in der Adresse), baut das Spiel das Auto wie früher aus Formen.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const echt = new Map();      // Name → { koerper: Form, raeder: [{ name, form, ort }], bild }
const laeuft = new Map();    // Name der Gruppe → Versprechen (damit nichts doppelt geladen wird)
const REIHE = 'rad_vl rad_vr rad_hl rad_hr';
const aus = wort => typeof location !== 'undefined' && new RegExp('ohnemodelle|' + wort).test(location.search);

// Das fertige Modell zu einem Namen (oder undefined, wenn es keins gibt)
export const echtesAuto = name => echt.get(name);

function laden(gruppe, dateien, bis, mitRaedern) {
  if (!laeuft.has(gruppe)) {
    const lader = new GLTFLoader();
    laeuft.set(gruppe, Promise.all(dateien.map(([name, pfad]) => lader.loadAsync(pfad).then(g => {
      const e = { koerper: null, raeder: [], bild: null };
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        // Gepflegte Modelle (tools/lackpflege.html) bringen eigene Normalen und eine Karte mit: rot = Lack, grün = Glas, blau = Licht
        if (!o.geometry.getAttribute('normal')) o.geometry.computeVertexNormals();
        e.bild = o.material.map; e.karte = o.material.name === 'gepflegt' ? o.material.metalnessMap : null;
        if (o.name === 'koerper') e.koerper = o.geometry;
        else if (o.name.startsWith('rad_')) e.raeder.push({ name: o.name, form: o.geometry, ort: o.position.clone() });
      });
      e.raeder.sort((a, b) => REIHE.indexOf(a.name) - REIHE.indexOf(b.name));
      if (e.koerper && (!mitRaedern || e.raeder.length === 4)) echt.set(name, e);
    }).catch(() => { /* fehlt: dann das selbst gebaute Auto */ }))));
  }
  return Promise.race([laeuft.get(gruppe), new Promise(ok => setTimeout(ok, bis))]);
}

// Alle Supercars laden. Wartet höchstens `bis` Millisekunden. ?ohnesupercars = die alten Autos aus Formen.
export function ladeSupercars(ids, { bis = 8000 } = {}) {
  if (aus('ohnesupercars')) return Promise.resolve();
  return laden('supercars', ids.map(id => [id, `modelle/supercars/${id}.glb`]), bis, true);
}
// Die Rallyeautos laden (modelle/rallye/<id>.glb). ?ohnerallyemodelle = die Autos aus Formen.
export function ladeRallye(ids, { bis = 8000 } = {}) {
  if (aus('ohnerallyemodelle')) return Promise.resolve();
  return laden('rallye', ids.map(id => [id, `modelle/rallye/${id}.glb`]), bis, true);
}
// Den Formel-Rennwagen laden. ?ohneformel = das alte Auto aus Formen.
export function ladeFormel({ bis = 8000 } = {}) {
  if (aus('ohneformel')) return Promise.resolve();
  return laden('formel', [['formel', 'modelle/formel/formel.glb']], bis, true);
}
// Die Autos für den Verkehr laden (Namen wie in ARTEN in verkehr.js). ?ohneverkehrsmodelle = die Autos von früher.
export function ladeVerkehr(arten, { bis = 8000 } = {}) {
  if (aus('ohneverkehrsmodelle')) return Promise.resolve();
  return laden('verkehr', arten.map(a => ['verkehr_' + a, `modelle/verkehr/${a}.glb`]), bis, false);
}

// Material für die Karosserie: Im Farbbild ist der Lack blau gespeichert. Hier wird das Blau gegen die
// gewünschte Lackfarbe getauscht (in einem kleinen Zusatz zum Malprogramm der Grafikkarte) und der Lack glänzt.
// proAuto = true: Die Lackfarbe kommt nicht aus `farbe`, sondern von jedem einzelnen Auto (bei „Instanzen“, also im Verkehr).
export function lackMaterial(bild, farbe, { proAuto = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: bild, roughness: 0.6, metalness: 0 });
  const u = { uLack: { value: new THREE.Color(farbe) } };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLack;\nfloat lackK = 0.0;')
      .replace('#include <color_fragment>', proAuto ? '' : '#include <color_fragment>')   // die Farbe des Autos soll nicht alles einfärben, nur den Lack
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 lackFarbe = ${proAuto ? 'vColor.rgb' : 'uLack'};
          float grau = min(diffuseColor.r, diffuseColor.g);       // Glanzlicht und Schatten
          float blau = diffuseColor.b - grau;                      // so viel Lack ist an dieser Stelle
          lackK = smoothstep(0.03, 0.12, blau);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grau) + lackFarbe * min(blau * 3.4, 1.25), lackK);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.2, lackK);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.4, lackK);');
  };
  mat.customProgramCacheKey = () => 'lack' + (proAuto ? 1 : 0);
  mat.userData.lack = u.uLack.value;
  return mat;
}

// Lack für gepflegte Modelle (mit Karte, siehe tools/lackpflege.html): Die Karte sagt genau, wo Lack, Glas und Licht sind.
// So gibt es keine Flecken und keine ausgefransten Kanten. Darüber liegt Klarlack, in dem sich der Himmel spiegelt.
// lichter() = { brems, schein }: wie hell Rücklichter und Scheinwerfer gerade leuchten (wird in jedem Bild gefragt).
export function klarlack(bild, karte, farbe, lichter = null) {
  const mat = new THREE.MeshPhysicalMaterial({ map: bild, roughness: 0.6, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.05 });
  const u = { uLack: { value: new THREE.Color(farbe) }, uKarte: { value: karte }, uLicht: { value: new THREE.Vector2(0.3, 1.2) } };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLack;\nuniform sampler2D uKarte;\nuniform vec2 uLicht;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Die Karte ist weich gezeichnet. smoothstep macht daraus eine scharfe Kante, die nie breiter als ein paar Bildpunkte ist.
        vec3 karte = texture2D(uKarte, vMapUv).rgb, breite = clamp(fwidth(karte), 0.04, 0.5);
        vec3 was = smoothstep(0.5 - breite, 0.5 + breite, karte);
        vec3 bildFarbe = diffuseColor.rgb;
        diffuseColor.rgb = mix(bildFarbe, uLack * mix(1.0, bildFarbe.r, smoothstep(0.97, 1.0, karte.r)), was.r);   // im Lack stehen nur feine Linien, und die nur abseits der Kante`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(roughnessFactor, 0.38, was.r), 0.08, was.g), 0.3, was.b);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = 0.25 * was.r;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Licht: Was im Bild rot ist, ist ein Rücklicht, der helle Teil vom Rest ein Scheinwerfer
        float rot = smoothstep(1.4, 2.2, bildFarbe.r / max(bildFarbe.g, 0.01));
        totalEmissiveRadiance += was.b * mix(vec3(0.9, 0.95, 1.0) * smoothstep(0.25, 0.7, bildFarbe.g) * uLicht.y, vec3(1.0, 0.03, 0.02) * bildFarbe.r * uLicht.x * 2.0, rot);`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= max(was.r, was.g);');   // Plastik und Reifen bekommen keinen Klarlack
  };
  mat.customProgramCacheKey = () => 'klarlack';
  mat.userData.lack = u.uLack.value;
  mat.userData.vorher = () => { if (lichter) { const l = lichter(); u.uLicht.value.set(l.brems, l.schein); } };
  return mat;
}
