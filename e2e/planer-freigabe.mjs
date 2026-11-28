/* WP-I7/WP-I8-Abnahme (Betreiberentscheidung 2026-11-28): testbezogene Freigabe des Planers NUR in der isolierten synthetischen
   Testumgebung der Playwright-Suite. Reine Hilfen ohne Seiteneffekt (geprüft in pruefungen/intelligence-planer-testumgebung.test.js).

   Grundsatz: Der Produktionscode enthält KEINEN Schalter. `export const PLANER_AN = false;` in server/lib/engine/planer.mjs bleibt
   unverändert; kein Setter, keine Umgebungsvariable, kein Feld in Anfrage, Bestand oder Datenordner wird dort gelesen. Freigegeben wird
   ausschließlich in einem Prozess, der ausdrücklich mit dem Test-Einstieg gestartet wurde:
   - Server: `node --import e2e/planer-testfreigabe.mjs server.mjs` — ein Lade-Haken (e2e/planer-testfreigabe-haken.mjs) ersetzt beim
     Laden GENAU diese eine Zeile der Quelle durch `true`. Der Haken wird erst registriert, wenn testfreigabeVoraussetzungen() erfüllt
     ist; sonst bricht der Start ab (fail closed, nie ein still freigegebener Server).
   - Oberfläche: ein eigener Bau mit e2e/planer-vite.config.mjs (Vite-Plugin planerTestfreigabeVite, derselbe Austausch). Die
     Produktions-Konfiguration vite.config.js kennt das Plugin nicht.
   Das Produktions-Image enthält e2e/ nicht (Dockerfile kopiert nur dist, server, vendor, server.mjs, package.json und einzelne Werkzeuge;
   .dockerignore schließt e2e/ zusätzlich aus dem Bau-Kontext aus), sein CMD ist `node server.mjs` ohne --import. */
import path from "node:path";

/** Die Zeile der Freigabe in server/lib/engine/planer.mjs — genau so, genau einmal (sonst bricht der Austausch ab). */
export const PLANER_ZEILE_AUS = "export const PLANER_AN = false;";
/** Ersatz im Testprozess. Der Kommentar macht die Herkunft im geladenen Quelltext sichtbar. */
export const PLANER_ZEILE_TEST = "export const PLANER_AN = true; /* e2e/planer-freigabe.mjs: nur isolierte synthetische Testumgebung */";

/** Ausdrücklicher Marker des Testprozesses (Umgebung). Kein Produktionswert: in keinem Deploy-, Compose- oder Workflow-Text gesetzt (Test). */
export const MARKER_VAR = "CENTRIC_E2E_PLANER_TESTFREIGABE";
export const MARKER_WERT = "nur-synthetische-testumgebung";
/** Der Datenordner des synthetischen Seeds: unter dem Temp-Verzeichnis des Systems, Name mit diesem Präfix. */
export const DATEN_PRAEFIX = "centric-e2e-planer-";
/** Markerdatei im Datenordner, geschrieben vom Seed (e2e/planer-seed.mjs) VOR dem Start. */
export const MARKER_DATEI = "E2E-SYNTHETISCH.json";
export const MARKER_INHALT = Object.freeze({ zweck: "e2e-planer-abnahme", synthetisch: true });

/** Liegt `kind` (aufgelöst) innerhalb von `eltern` (aufgelöst), nicht gleich? Groß-/Kleinschreibung wie das System (Windows: egal). */
export function liegtUnter(kind, eltern, plattform = process.platform) {
  const norm = (p) => { const r = path.resolve(p); return plattform === "win32" ? r.toLowerCase() : r; };
  const k = norm(kind), e = norm(eltern);
  const rel = path.relative(e, k);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Ablage und Datenordner des synthetischen Seeds — dieselbe Prüfung für den Test-Einstieg und für den Seed selbst (Review #622 C1):
 * Ablage „dateien“, Datenordner absolut, nach Auflösen der Verknüpfungen DIREKT im Temp-Verzeichnis, Name mit dem Präfix des Seeds.
 * @param {Record<string, string | undefined>} env
 * @param {{ tmpdir: () => string, realpath: (p: string) => string }} fs
 * @returns {{ ok: true, echt: string } | { ok: false, grund: string }}
 */
export function datenordnerDesSeeds(env, fs) {
  const nein = (grund) => ({ ok: /** @type {false} */ (false), grund });
  if (!env || typeof env !== "object") return nein("keine Umgebung");
  if (env.CENTRIC_ABLAGE !== "dateien") return nein("Ablage ist nicht „dateien“");
  const daten = env.CENTRIC_DATEN;
  if (typeof daten !== "string" || !daten || !path.isAbsolute(daten)) return nein("Datenordner fehlt oder ist nicht absolut");
  let echt, temp;
  try { echt = fs.realpath(daten); temp = fs.realpath(fs.tmpdir()); } catch { return nein("Datenordner nicht auflösbar"); }
  if (!liegtUnter(echt, temp) || liegtUnter(path.dirname(echt), temp)) return nein("Datenordner liegt nicht direkt im Temp-Verzeichnis");
  if (!path.basename(echt).startsWith(DATEN_PRAEFIX)) return nein("Datenordner ohne Präfix des Seeds");
  return { ok: /** @type {true} */ (true), echt };
}

/**
 * Darf der Seed in diesen Datenordner schreiben? Wie datenordnerDesSeeds, dazu: nicht NODE_ENV=production, und der Ordner ist LEER
 * (frisch angelegt; nie eine bestehende Ablage überschreiben, auch nicht die eines früheren Laufs).
 * @param {Record<string, string | undefined>} env
 * @param {{ tmpdir: () => string, realpath: (p: string) => string, liste: (p: string) => string[] }} fs
 * @returns {{ ok: true, echt: string } | { ok: false, grund: string }}
 */
export function seedZielPruefen(env, fs) {
  if (env && String(env.NODE_ENV || "").trim().toLowerCase() === "production") return { ok: false, grund: "NODE_ENV=production" };
  const ort = datenordnerDesSeeds(env, fs);
  if (!ort.ok) return ort;
  let inhalt;
  try { inhalt = fs.liste(ort.echt); } catch { return { ok: false, grund: "Datenordner nicht lesbar" }; }
  if (!Array.isArray(inhalt) || inhalt.length) return { ok: false, grund: "Datenordner ist nicht leer" };
  return ort;
}

/**
 * Darf dieser Prozess den Planer testweise freigeben? Alle Bedingungen zugleich, jede einzeln fail closed:
 * NODE_ENV nicht production, Marker gesetzt (genauer Wert), Ablage „dateien“ (kein entfernter Speicher), Datenordner absolut, existent,
 * nach Auflösen der Verknüpfungen unter dem Temp-Verzeichnis und mit dem Präfix des Seeds, darin die Markerdatei mit genau dem Inhalt.
 * @param {Record<string, string | undefined>} env
 * @param {{ tmpdir: () => string, realpath: (p: string) => string, lesen: (p: string) => string }} fs
 * @returns {{ ok: true } | { ok: false, grund: string }}
 */
export function testfreigabeVoraussetzungen(env, fs) {
  const nein = (grund) => ({ ok: /** @type {false} */ (false), grund });
  if (!env || typeof env !== "object") return nein("keine Umgebung");
  if (String(env.NODE_ENV || "").trim().toLowerCase() === "production") return nein("NODE_ENV=production");
  if (env[MARKER_VAR] !== MARKER_WERT) return nein("Marker fehlt");
  const ort = datenordnerDesSeeds(env, fs);
  if (!ort.ok) return ort;
  const echt = ort.echt;
  let marke;
  try { marke = JSON.parse(fs.lesen(path.join(echt, MARKER_DATEI))); } catch { return nein("Markerdatei fehlt"); }
  if (!marke || typeof marke !== "object" || Array.isArray(marke) || Object.keys(marke).length !== Object.keys(MARKER_INHALT).length
    || Object.entries(MARKER_INHALT).some(([k, v]) => marke[k] !== v)) return nein("Markerdatei mit falschem Inhalt");
  return { ok: true };
}

/**
 * Die Quelle von planer.mjs mit freigegebenem Planer. Wirft, wenn die Zeile nicht GENAU einmal vorkommt (die Quelle hat sich geändert:
 * dann lieber kein Testserver als ein falsch ersetzter).
 * @param {string} quelle
 */
export function planerQuelleFreigeben(quelle) {
  const text = String(quelle);
  const teile = text.split(PLANER_ZEILE_AUS);
  if (teile.length !== 2) throw new Error(`e2e/planer-freigabe.mjs: „${PLANER_ZEILE_AUS}“ steht ${teile.length - 1}-mal in planer.mjs (erwartet: genau einmal).`);
  return teile.join(PLANER_ZEILE_TEST);
}

/** Ist `datei` (Pfad oder file://-Adresse, ggf. mit Abfrage) genau server/lib/engine/planer.mjs unter `wurzel`? */
export function istPlanerModul(datei, wurzel) {
  let p = String(datei || "");
  if (p.startsWith("file:")) { try { p = decodeURIComponent(new URL(p).pathname); } catch { return false; } if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1); }
  p = p.split("?")[0];
  const ziel = path.resolve(wurzel, "server", "lib", "engine", "planer.mjs");
  const a = path.resolve(p), b = ziel;
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Vite-Plugin für den Testbau der Oberfläche (nur e2e/planer-vite.config.mjs): derselbe Austausch in planer.mjs, damit die
 * Oberfläche den Planer als freigegeben sieht (src/lib/planer-oberflaeche.js liest PLANER_AN). Zählt die Ersetzungen; ein Bau, der
 * planer.mjs nicht berührt hat, gilt als gescheitert (buildEnd).
 * @param {string} wurzel
 */
export function planerTestfreigabeVite(wurzel) {
  let ersetzt = 0;
  return {
    name: "planer-testfreigabe-e2e",
    enforce: /** @type {"pre"} */ ("pre"),
    apply: /** @type {"build"} */ ("build"),
    transform(code, id) {
      if (!istPlanerModul(id, wurzel)) return null;
      ersetzt += 1;
      return { code: planerQuelleFreigeben(code), map: null };
    },
    buildEnd(fehler) {
      if (!fehler && ersetzt !== 1) throw new Error(`planer-testfreigabe-e2e: planer.mjs ${ersetzt}-mal ersetzt (erwartet: genau einmal).`);
    },
  };
}
