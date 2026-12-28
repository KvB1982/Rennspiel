# Rennspiel – Hausfassaden für die Städte, in Blender modelliert und als Bilder herausgerechnet.
#
#   blender --background --python tools/fassaden_blender.py
#
# Jede Fassade ist hier ein richtiges 3D-Modell (Fenster in der Wand versenkt, Rahmen, Simse, Ziegel, Markisen).
# Blender schaut gerade darauf und rechnet je Fassade zwei Bilder nach bilder/fassaden/:
#   <name>.webp    Farbe, dazu der weiche Schatten in den Ecken
#   <name>_n.webp  Rot und Grün = wohin die Fläche zeigt (Kanten gerundet), Blau = was es ist: 0 Wand, 0,5 Rahmen und anderes, 1 Glas
# Im Spiel klebt js/fassaden.js diese Bilder auf einfache Kisten: Es sieht nach viel aus und kostet kaum Dreiecke.
#
# Maße: 4 Fenster-Felder zu 3,2 m nebeneinander (12,8 m, links und rechts nahtlos).
# Obergeschosse: 4 Stockwerke zu 3,2 m (oben und unten nahtlos). Erdgeschosse: 4,2 m hoch.
# In Blender: x = nach rechts, z = nach oben, -y = nach vorn aus der Wand heraus. Alles ist ausgedacht.
import bpy, os, sys, random, tempfile
import numpy as np

ORDNER = globals().get('ZIEL') or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'bilder', 'fassaden')
FELD, B, EG = 3.2, 12.8, 4.2
WAND, REST, GLAS = 0.0, 0.5, 1.0
TMP = tempfile.mkdtemp()

class Bau:
    """Sammelt Kisten: Ecken, Farbe, Art. Alles wird links und rechts (und oben/unten) wiederholt, damit die Schatten am Rand stimmen."""
    def __init__(self, hoch, stapeln): self.k = []; self.hoch = hoch; self.stapeln = stapeln
    # x0..x1, z0..z1, vorn = so weit steht es aus der Wand heraus (minus = versenkt), hinten = Rückseite
    def kiste(self, x0, x1, z0, z1, vorn, hinten, farbe, art=REST, kipp=0): self.k.append((x0, x1, z0, z1, vorn, hinten, farbe, art, kipp))
    def netz(self):
        P, F, C, A = [], [], [], []
        for dz in ((-self.hoch, 0, self.hoch) if self.stapeln else (0,)):
            for dx in (-B, 0, B):
                for x0, x1, z0, z1, v, h, f, a, kipp in self.k:
                    if x1 + dx < -2 or x0 + dx > B + 2 or z1 + dz < -2 or z0 + dz > self.hoch + 2: continue
                    n = len(P)
                    # kipp: die Unterkante steht weiter vor als die Oberkante (Markise)
                    for y, x, z in ((-v - kipp, x0, z0), (-v - kipp, x1, z0), (-v, x1, z1), (-v, x0, z1), (-h, x0, z0), (-h, x1, z0), (-h, x1, z1), (-h, x0, z1)):
                        P.append((x + dx, y, z + dz))
                    F += [(n, n+1, n+2, n+3), (n+5, n+4, n+7, n+6), (n+4, n, n+3, n+7), (n+1, n+5, n+6, n+2), (n+3, n+2, n+6, n+7), (n+4, n+5, n+1, n)]
                    C += [f] * 6; A += [a] * 6
        return P, F, C, A

def misch(f, m): return tuple(min(1, max(0, c * m)) for c in f)

# Wand mit Loch: vier Kisten rund um das Fenster
def wand_mit_loch(b, x0, x1, z0, z1, fx0, fx1, fz0, fz1, farbe, vorn=0.0):
    for q in ((x0, fx0, z0, z1), (fx1, x1, z0, z1), (fx0, fx1, z0, fz0), (fx0, fx1, fz1, z1)):
        if q[1] - q[0] > 1e-4 and q[3] - q[2] > 1e-4: b.kiste(*q, vorn, -0.6, farbe, WAND)

def scheibe(b, r, x0, x1, z0, z1, tief, gardine=0.45):
    b.kiste(x0, x1, z0, z1, -tief, -tief - 0.03, (0.10, 0.135, 0.17), GLAS)
    # Gardinen, Rollos oder ein dunkles Zimmer: hinter dem Glas wäre es unsichtbar, darum ganz dünn davor
    w = r.random()
    if w < gardine:
        s = (x1 - x0) * r.uniform(0.16, 0.3)
        for q in ((x0, x0 + s), (x1 - s, x1)): b.kiste(*q, z0, z1, -tief + 0.004, -tief, (0.42, 0.42, 0.40), GLAS)
    elif w < gardine + 0.25:
        b.kiste(x0, x1, z1 - (z1 - z0) * r.uniform(0.2, 0.55), z1, -tief + 0.004, -tief, (0.50, 0.48, 0.43), GLAS)

def fenster(b, r, x0, x1, z0, z1, tief, rahmen, quer=None, senk=1, dick=0.07, gardine=0.45):
    scheibe(b, r, x0, x1, z0, z1, tief, gardine)
    for q in ((x0, x0 + dick, z0, z1), (x1 - dick, x1, z0, z1), (x0, x1, z0, z0 + dick), (x0, x1, z1 - dick, z1)): b.kiste(*q, -tief + (0.07 if q[1] - q[0] < dick * 1.5 else 0.074), -tief, rahmen)   # (nie genau gleich weit vorn, sonst gibt es schwarze Flecken)
    for k in range(1, senk + 1):
        m = x0 + (x1 - x0) * k / (senk + 1); b.kiste(m - dick * 0.45, m + dick * 0.45, z0, z1, -tief + 0.06, -tief, rahmen)
    for q in (quer or []):
        m = z0 + (z1 - z0) * q; b.kiste(x0, x1, m - dick * 0.45, m + dick * 0.45, -tief + 0.056, -tief, rahmen)

PUTZ, STEIN, WEISS = (0.80, 0.79, 0.77), (0.88, 0.87, 0.84), (0.90, 0.90, 0.88)
EISEN = (0.05, 0.055, 0.06)

def altbau():
    b, r = Bau(B, True), random.Random(4)
    for j in range(4):
        z = j * FELD
        for i in range(4):
            x = i * FELD; f0, f1, u, o = x + 0.95, x + 2.25, z + 0.62, z + 2.68
            tuer = j == 1 and i in (1, 2)                      # im zweiten Stock zwei Balkontüren
            if tuer: u = z + 0.16
            wand_mit_loch(b, x, x + FELD, z, z + FELD, f0, f1, u, o, PUTZ)
            fenster(b, r, f0, f1, u, o, 0.24, WEISS, quer=[0.7])
            # Umrandung und Verdachung
            for q in ((f0 - 0.16, f0, u - 0.05, o + 0.16), (f1, f1 + 0.16, u - 0.05, o + 0.16), (f0 - 0.16, f1 + 0.16, o, o + 0.16)): b.kiste(*q, 0.05 if q[1] - q[0] < 1 else 0.055, -0.1, STEIN)
            if j % 2: b.kiste(f0 - 0.28, f1 + 0.28, o + 0.2, o + 0.32, 0.22, 0, STEIN)
            else: b.kiste((f0 + f1) / 2 - 0.13, (f0 + f1) / 2 + 0.13, o - 0.02, o + 0.26, 0.11, 0, STEIN)
            if not tuer:
                b.kiste(f0 - 0.24, f1 + 0.24, u - 0.14, u, 0.17, -0.2, STEIN)
                b.kiste(f0, f1, u - 0.46, u - 0.2, 0.03, 0, misch(PUTZ, 1.05), WAND)
        # Gesims zwischen den Stockwerken
        b.kiste(0, B, z - 0.07, z + 0.05, 0.13, 0, STEIN); b.kiste(0, B, z - 0.15, z - 0.07, 0.07, 0, STEIN)
    # Balkon aus Stein mit Eisengeländer
    z, x0, x1 = FELD, FELD + 0.45, 3 * FELD - 0.45
    b.kiste(x0, x1, z + 0.02, z + 0.16, 0.95, 0, STEIN)
    for x in (x0 + 0.25, (x0 + x1) / 2, x1 - 0.25): b.kiste(x - 0.09, x + 0.09, z - 0.4, z + 0.02, 0.45, 0, STEIN)
    for h in (0.24, 1.08): b.kiste(x0, x1, z + h, z + h + 0.05, 0.93, 0.88, EISEN)
    n = 34
    for k in range(n + 1): x = x0 + (x1 - x0) * k / n; b.kiste(x - 0.014, x + 0.014, z + 0.2, z + 1.1, 0.92, 0.89, EISEN)
    return b

ZIEGEL = [(0.62, 0.50, 0.45), (0.70, 0.56, 0.49), (0.56, 0.44, 0.40), (0.75, 0.62, 0.55), (0.66, 0.55, 0.50)]   # hell: die Farbe kommt im Spiel dazu
def ziegelwand(b, r, x0, x1, z0, z1, frei):
    """Ziegel im Läuferverband. frei = Liste von Löchern (x0, x1, z0, z1)"""
    b_hinten = (0.50, 0.48, 0.45); hz = 0.08; lz = 0.256
    reihen = int(round((z1 - z0) / hz))
    for j in range(reihen):
        z = z0 + j * hz; v = lz / 2 if j % 2 else 0
        for i in range(int(round((x1 - x0) / lz))):
            a = x0 + i * lz + v; e = a + lz - 0.014
            stuecke = [(a, e)]
            for f in frei:
                if z + hz * 0.5 < f[2] or z + hz * 0.5 > f[3]: continue
                neu = []
                for s in stuecke:
                    if s[1] <= f[0] or s[0] >= f[1]: neu.append(s); continue
                    if s[0] < f[0]: neu.append((s[0], f[0]))
                    if s[1] > f[1]: neu.append((f[1], s[1]))
                stuecke = neu
            for s in stuecke:
                if s[1] - s[0] > 0.02: b.kiste(s[0], s[1], z, z + hz - 0.013, r.uniform(0, 0.012), -0.05, misch(r.choice(ZIEGEL), r.uniform(0.86, 1.1)), WAND)
    return b_hinten

def backstein():
    b, r = Bau(B, True), random.Random(9); frei = []
    for j in range(4):
        z = j * FELD
        for i in range(4):
            x = i * FELD; f0, f1, u, o = x + 0.55, x + 2.65, z + 0.72, z + 2.72
            frei.append((f0, f1, u, o))
            wand_mit_loch(b, x, x + FELD, z, z + FELD, f0, f1, u, o, (0.52, 0.50, 0.47), -0.02)
            fenster(b, r, f0, f1, u, o, 0.26, (0.07, 0.075, 0.08), quer=[0.33, 0.67], senk=3, dick=0.06, gardine=0.2)
            b.kiste(f0 - 0.12, f1 + 0.12, o, o + 0.24, 0.05, -0.2, (0.72, 0.70, 0.66))
            b.kiste(f0 - 0.1, f1 + 0.1, u - 0.13, u, 0.13, -0.25, (0.72, 0.70, 0.66))
    ziegelwand(b, r, 0, B, 0, B, frei)
    for j in range(4): b.kiste(0, B, j * FELD + 0.0, j * FELD + 0.16, 0.05, 0, (0.60, 0.50, 0.45), WAND)
    # Pfeiler zwischen je zwei Feldern
    for x in (0, 2 * FELD): b.kiste(x - 0.24, x + 0.24, 0, B, 0.1, 0, (0.60, 0.49, 0.44), WAND)
    return b

def buero():
    b, r = Bau(B, True), random.Random(5); BETON = (0.74, 0.74, 0.73)
    for j in range(4):
        z = j * FELD
        # Brüstung aus Betonplatten mit Fugen
        for i in range(4):
            x = i * FELD
            b.kiste(x + 0.012, x + FELD - 0.012, z + 0.012, z + 1.0, 0.1, -0.4, misch(BETON, r.uniform(0.95, 1.04)), WAND)
            for n in range(2):
                f0 = x + 0.1 + n * 1.5; fenster(b, r, f0, f0 + 1.5, z + 1.0, z + 2.92, 0.2, (0.16, 0.17, 0.18), senk=0, dick=0.05, gardine=0.1)
            b.kiste(x - 0.1, x + 0.1, z + 1.0, z + 2.92, 0.06, -0.4, BETON, WAND)
        b.kiste(0, B, z + 2.92, z + FELD, 0.02, -0.4, misch(BETON, 0.96), WAND)
        b.kiste(0, B, z + 2.90, z + 2.96, 0.42, 0, (0.62, 0.63, 0.64))         # Sonnenblende
        b.kiste(0, B, z, z + 0.012, -0.03, -0.4, (0.3, 0.3, 0.3))
    for i in range(4): b.kiste(i * FELD - 0.05, i * FELD + 0.05, 0, B, 0.34, 0, (0.66, 0.67, 0.68))
    return b

def glas():
    b, r = Bau(B, True), random.Random(3)
    for j in range(4):
        z = j * FELD
        for i in range(8):
            x = i * 1.6
            b.kiste(x, x + 1.6, z + 0.8, z + FELD, -0.05, -0.1, misch((0.17, 0.25, 0.31), r.uniform(0.75, 1.25)), GLAS)
            if r.random() < 0.3: b.kiste(x, x + 1.6, z + FELD - r.uniform(0.4, 1.3), z + FELD, -0.046, -0.05, (0.42, 0.46, 0.48), GLAS)
            b.kiste(x, x + 1.6, z, z + 0.8, -0.03, -0.1, misch((0.30, 0.35, 0.39), r.uniform(0.94, 1.06)), WAND)
            b.kiste(x - 0.035, x + 0.035, z, z + FELD, 0.12, -0.1, (0.60, 0.62, 0.64))
        b.kiste(0, B, z + 0.77, z + 0.83, 0.05, -0.1, (0.55, 0.57, 0.59)); b.kiste(0, B, z - 0.03, z + 0.03, 0.07, -0.1, (0.55, 0.57, 0.59))
    return b

def laden(ziegel):
    b, r = Bau(EG, False), random.Random(12 if ziegel else 7)
    schilder = [(0.10, 0.30, 0.22), (0.55, 0.10, 0.09), (0.09, 0.17, 0.36), (0.62, 0.42, 0.08)] if not ziegel else [(0.09, 0.10, 0.11), (0.38, 0.14, 0.08), (0.12, 0.25, 0.27), (0.5, 0.46, 0.38)]
    wand = (0.60, 0.49, 0.44) if ziegel else misch(PUTZ, 0.98); frei = []
    for i in range(4):
        x = i * FELD; f0, f1, u, o = x + 0.3, x + 2.9, 0.12, 3.0
        frei.append((f0, f1, u, o)); frei.append((f0 - 0.05, f1 + 0.05, 3.0, 3.62))
        wand_mit_loch(b, x, x + FELD, 0, EG, f0, f1, u, o, wand, -0.02 if ziegel else 0)
        eingang = i % 2 == 1; ra = misch(schilder[i], 0.7)
        if eingang:                                             # Tür neben einem schmalen Schaufenster
            fenster(b, r, f0, f0 + 1.45, 0.55, o, 0.3, ra, senk=0, gardine=0); b.kiste(f0, f0 + 1.45, u, 0.55, -0.22, -0.4, ra)
            fenster(b, r, f0 + 1.5, f1, u, 2.45, 0.5, ra, senk=0, dick=0.11, gardine=0); fenster(b, r, f0 + 1.5, f1, 2.5, o, 0.5, ra, senk=0, gardine=0)
            b.kiste(f1 - 0.2, f1 - 0.15, 0.95, 1.5, -0.36, -0.44, (0.7, 0.6, 0.3))
        else:
            fenster(b, r, f0, f1, 0.55, o, 0.3, ra, quer=[0.8], senk=1, gardine=0); b.kiste(f0, f1, u, 0.55, -0.22, -0.4, ra)
            for k in range(6):                                  # Ware im Schaufenster
                a = f0 + 0.2 + k * 0.38; b.kiste(a, a + r.uniform(0.15, 0.3), 0.62, 0.62 + r.uniform(0.25, 0.9), -0.29, -0.31, r.choice([(0.5, 0.2, 0.12), (0.6, 0.55, 0.4), (0.15, 0.3, 0.45), (0.65, 0.63, 0.6), (0.2, 0.35, 0.2)]))
        b.kiste(f0 - 0.05, f1 + 0.05, 3.08, 3.6, 0.09, 0, schilder[i])                                   # Schild (ohne Schrift)
        b.kiste(f0 + 0.55, f1 - 0.55, 3.27, 3.41, 0.105, 0.09, (0.85, 0.82, 0.72))
        for a in (f0 + 0.5, f1 - 0.5): b.kiste(a - 0.05, a + 0.05, 3.62, 3.76, 0.35, 0, EISEN)           # Lämpchen
        if i in (0, 3):                                         # gestreifte Markise
            n = 10
            for k in range(n): a = f0 - 0.05 + (f1 - f0 + 0.1) * k / n; e = f0 - 0.05 + (f1 - f0 + 0.1) * (k + 1) / n; b.kiste(a, e, 2.45, 3.06, 0.12, 0.1, (0.82, 0.80, 0.75) if k % 2 else schilder[i], REST, 0.75)
    if ziegel: ziegelwand(b, r, 0, B, 0, EG - 0.2, frei)
    for i in range(4): b.kiste(i * FELD - 0.3, i * FELD + 0.3, 0, 0.42, 0.06, 0, (0.45, 0.44, 0.43)); b.kiste(i * FELD - 0.22, i * FELD + 0.22, 0.42, 3.75, 0.04, 0, misch(wand, 1.04), WAND)
    b.kiste(0, B, EG - 0.2, EG, 0.2, 0, STEIN if not ziegel else (0.72, 0.70, 0.66)); b.kiste(0, B, EG - 0.32, EG - 0.2, 0.1, 0, STEIN if not ziegel else (0.66, 0.64, 0.6))
    return b

def lobby():
    b, r = Bau(EG, False), random.Random(2); METALL = (0.22, 0.23, 0.25)
    for i in range(4):
        x = i * FELD
        for n in range(2):
            f0 = x + 0.25 + n * 1.35
            fenster(b, r, f0, f0 + 1.35, 0.1, 2.5, 0.9, METALL, senk=0, gardine=0); fenster(b, r, f0, f0 + 1.35, 2.5, 3.5, 0.9, METALL, senk=0, gardine=0)
            if i == 2: b.kiste(f0 + (1.1 if n == 0 else 0.2), f0 + (1.15 if n == 0 else 0.25), 0.9, 1.7, -0.75, -0.85, (0.75, 0.76, 0.78))
        b.kiste(x - 0.25, x + 0.25, 0, 3.5, 0.06, -1, (0.66, 0.66, 0.65), WAND); b.kiste(x - 0.27, x + 0.27, 0, 0.2, 0.08, -1, METALL)
    b.kiste(0, B, 0, 0.1, -0.7, -1, (0.35, 0.35, 0.35))
    b.kiste(2 * FELD - 0.1, 3 * FELD + 0.1, 2.75, 2.9, 1.3, 0, METALL)                                       # Vordach
    for i in range(8): b.kiste(i * 1.6 + 0.01, (i + 1) * 1.6 - 0.01, 3.5, EG, 0.1, -1, misch((0.70, 0.70, 0.69), r.uniform(0.96, 1.03)), WAND)
    return b

# ---------------------------------------------------------------- Rechnen
def material(name, was):
    m = bpy.data.materials.new(name); m.use_nodes = True; N, L = m.node_tree.nodes, m.node_tree.links; N.clear()
    aus, em = N.new('ShaderNodeOutputMaterial'), N.new('ShaderNodeEmission'); L.new(em.outputs[0], aus.inputs[0])
    if was == 'n':
        # Rot = wie weit die Stelle vorsteht (-1,5 bis 0,5 m auf 0…1), Blau = was es ist. Die Richtung der Flächen rechnet neigung() daraus.
        geo, tr, art, k = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeSeparateXYZ'), N.new('ShaderNodeAttribute'), N.new('ShaderNodeCombineXYZ')
        art.attribute_name = 'art'; L.new(geo.outputs['Position'], tr.inputs[0])
        q = N.new('ShaderNodeMath'); q.operation = 'MULTIPLY_ADD'; q.inputs[1].default_value = -0.5; q.inputs[2].default_value = 0.4
        L.new(tr.outputs['Y'], q.inputs[0]); L.new(q.outputs[0], k.inputs['X']); L.new(art.outputs['Fac'], k.inputs['Z']); L.new(k.outputs[0], em.inputs[0])
    else:
        f, ao, mal = N.new('ShaderNodeAttribute'), N.new('ShaderNodeAmbientOcclusion'), N.new('ShaderNodeMix')
        f.attribute_name = 'farbe'; ao.samples = 16; ao.inputs['Distance'].default_value = 1.1
        # Schatten in den Ecken nicht ganz schwarz, dazu etwas mehr Licht von oben als von unten
        mal.data_type = 'RGBA'; mal.blend_type = 'MULTIPLY'; mal.inputs[0].default_value = 0.85
        L.new(f.outputs['Color'], mal.inputs[6]); L.new(ao.outputs['Color'], mal.inputs[7]); L.new(mal.outputs[2], em.inputs[0])
    return m

def lese(pfad):
    b = bpy.data.images.load(pfad); b.colorspace_settings.name = 'Non-Color'; w, h = b.size
    a = np.empty(w * h * 4, np.float32); b.pixels.foreach_get(a); bpy.data.images.remove(b); return a.reshape(h, w, 4)

def schreibe(a, pfad, guete):
    h, w = a.shape[:2]; b = bpy.data.images.new('aus', w, h, alpha=False); b.colorspace_settings.name = 'Non-Color'
    b.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); b.filepath_raw = pfad; b.file_format = 'WEBP'; b.save(quality=guete); bpy.data.images.remove(b)

# Flecken und Regenspuren, links-rechts (und oben-unten) nahtlos: Rauschen, das über den Rand herum geglättet ist
def flecken(h, w, sz, sx, seed):
    g = np.random.default_rng(seed).normal(size=(h, w)); fz, fx = np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w)[None, :]
    g = np.fft.ifft2(np.fft.fft2(g) * np.exp(-2 * np.pi**2 * ((fz * sz)**2 + (fx * sx)**2))).real; return g / g.std()

# Aus der Höhe die Richtung der Flächen: An jeder Kante entsteht eine kleine Rundung, die das Licht fängt
def neigung(n, nr):
    h = n[..., 0] * 2; aus = n.copy()
    h = np.clip(h, -0.4, 1.3) * 5 + 0.05 * flecken(*h.shape, 0.8, 0.8, nr + 7) * (n[..., 2] < 0.25)
    for achse, k in ((1, 0), (0, 1)):
        g = np.zeros_like(h)
        for weit in (1, 2): g += (np.roll(h, -weit, achse) - np.roll(h, weit, achse)) / 2
        aus[..., k] = np.clip(-g, -1.6, 1.6)
    l = np.sqrt(aus[..., 0]**2 + aus[..., 1]**2 + 1); aus[..., 0] = aus[..., 0] / l * 0.5 + 0.5; aus[..., 1] = aus[..., 1] / l * 0.5 + 0.5
    return aus

def rechne(name, bau, breite_px, nr):
    sz = bpy.data.scenes.new(name); sz.render.engine = 'CYCLES'; sz.cycles.samples = 24; sz.cycles.use_denoising = False; sz.cycles.max_bounces = 0
    P, F, C, A = bau.netz(); me = bpy.data.meshes.new(name); me.from_pydata(P, [], F)
    f = me.attributes.new('farbe', 'FLOAT_COLOR', 'FACE'); f.data.foreach_set('color', np.c_[np.array(C, np.float32), np.ones(len(C), np.float32)].ravel())
    a = me.attributes.new('art', 'FLOAT', 'FACE'); a.data.foreach_set('value', np.array(A, np.float32))
    ob = bpy.data.objects.new(name, me); sz.collection.objects.link(ob); me.materials.append(None)
    kd = bpy.data.cameras.new(name); kd.type = 'ORTHO'; kd.ortho_scale = max(B, bau.hoch); kam = bpy.data.objects.new(name + '_kam', kd); sz.collection.objects.link(kam)
    kam.location = (B / 2, -20, bau.hoch / 2); kam.rotation_euler = (np.pi / 2, 0, 0); sz.camera = kam
    R = sz.render; R.resolution_x, R.resolution_y, R.resolution_percentage = breite_px, round(breite_px * bau.hoch / B), 100
    R.image_settings.file_format = 'PNG'; R.image_settings.color_mode = 'RGB'; R.image_settings.color_depth = '16'; R.dither_intensity = 0; R.filter_size = 1.0
    bild = {}
    for was in ('f', 'n'):
        me.materials[0] = material(name + was, was); sz.view_settings.view_transform = 'Standard' if was == 'f' else 'Raw'
        R.filepath = os.path.join(TMP, name + was + '.png'); bpy.ops.render.render(write_still=True, scene=name); bild[was] = lese(R.filepath)
    c, n = bild['f'], neigung(bild['n'], nr); h, w = c.shape[:2]; mal = 1024 / w
    wand = np.clip(1.4 - n[..., 2:3] * 1.4, 0.0, 1)
    schmutz = 1 + 0.025 * flecken(h, w, 40 / mal, 40 / mal, nr)[..., None] + 0.03 * flecken(h, w, 90 / mal, 5 / mal, nr + 50)[..., None] + 0.02 * flecken(h, w, 0.7, 0.7, nr + 90)[..., None]
    c[..., :3] *= 1 + (schmutz - 1) * wand
    if n.shape[0] == n.shape[1]: n = n.reshape(h // 2, 2, w // 2, 2, 4).mean((1, 3))      # Normal-Map halb so groß
    schreibe(c, os.path.join(ORDNER, name + '.webp'), 82); schreibe(n, os.path.join(ORDNER, name + '_n.webp'), 90)
    return len(F)

def alle():
    os.makedirs(ORDNER, exist_ok=True); np.random.seed(1); aus = {}
    for nr, (name, b) in enumerate((('altbau', altbau()), ('backstein', backstein()), ('buero', buero()), ('glas', glas()), ('eg_laden', laden(False)), ('eg_backstein', laden(True)), ('eg_lobby', lobby()))):
        aus[name] = rechne(name, b, 1024, nr)
    return aus

if __name__ == '__main__' or globals().get('ZIEL'): result = alle(); print(result)
