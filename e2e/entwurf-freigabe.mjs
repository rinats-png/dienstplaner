/* P18-13 (WP-23 Option C, T9): Prüfhilfen der isolierten synthetischen Testumgebung des Entwurfsmodells (e2e/entwurf-testumgebung.mjs).
   Reine Hilfen ohne Seiteneffekt (geprüft in pruefungen/e2e-entwurf-testumgebung.test.js). Muster: e2e/module-freigabe.mjs.

   Der Schalter ENTWURFSMODELL_AN ist eine Konstante im Code (server/lib/entwurfsmodell.mjs, Sollwert false, Gate G3). NUR in diesem
   Wegwerf-Testprozess wird die Zeile `export const ENTWURFSMODELL_AN = false;` beim Laden durch `true` ersetzt:
   - Server: `node --import e2e/uhr-vorlauf.mjs --import e2e/entwurf-testfreigabe.mjs server.mjs` — ein Lade-Haken
     (e2e/entwurf-testfreigabe-haken.mjs), registriert erst, wenn testfreigabeVoraussetzungen() erfüllt ist; sonst bricht der Start ab.
   - Oberfläche: ein eigener Bau mit e2e/entwurf-vite.config.mjs (Vite-Plugin entwurfTestfreigabeVite, derselbe Austausch). Die
     Produktions-Konfiguration vite.config.js kennt das Plugin nicht.
   Die Quelle im Repository bleibt unverändert (false). Das Produktions-Image enthält e2e/ nicht (Dockerfile kopiert nur dist, server,
   vendor, server.mjs, package.json und einzelne Werkzeuge; .dockerignore schließt e2e/ aus), sein CMD ist `node server.mjs` ohne --import. */
import path from "node:path";
import { liegtUnter } from "./module-freigabe.mjs";

/** Die Zeile des Schalters, die der Testprozess ersetzt (genau einmal in der Quelle). */
export const SCHALTER_AUS = "export const ENTWURFSMODELL_AN = false;";
export const SCHALTER_AN = "export const ENTWURFSMODELL_AN = true;";

/** Ausdrücklicher Marker des Testprozesses (Umgebung). Kein Produktionswert: in keinem Deploy-, Compose- oder Workflow-Text gesetzt. */
export const MARKER_VAR = "CENTRIC_E2E_ENTWURF_TESTFREIGABE";
export const MARKER_WERT = "nur-synthetische-testumgebung";
/** Der Datenordner des synthetischen Seeds: unter dem Temp-Verzeichnis des Systems, Name mit diesem Präfix. */
export const DATEN_PRAEFIX = "centric-e2e-entwurf-";
/** Markerdatei im Datenordner, geschrieben vom Seed (e2e/entwurf-seed.mjs) VOR dem Start. */
export const MARKER_DATEI = "E2E-SYNTHETISCH.json";
export const MARKER_INHALT = Object.freeze({ zweck: "e2e-entwurfsmodell", synthetisch: true });

/**
 * Ablage und Datenordner des synthetischen Seeds: Ablage „dateien“, Datenordner absolut, nach Auflösen der Verknüpfungen DIREKT im
 * Temp-Verzeichnis, Name mit dem Präfix des Seeds.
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
 * Darf der Seed in diesen Datenordner schreiben? Wie datenordnerDesSeeds, dazu: nicht NODE_ENV=production, und der Ordner ist LEER.
 * @param {Record<string, string | undefined>} env
 * @param {{ tmpdir: () => string, realpath: (p: string) => string, liste: (p: string) => string[] }} fs
 */
export function seedZielPruefen(env, fs) {
  if (env && String(env.NODE_ENV || "").trim().toLowerCase() === "production") return { ok: /** @type {false} */ (false), grund: "NODE_ENV=production" };
  const ort = datenordnerDesSeeds(env, fs);
  if (!ort.ok) return ort;
  let inhalt;
  try { inhalt = fs.liste(ort.echt); } catch { return { ok: /** @type {false} */ (false), grund: "Datenordner nicht lesbar" }; }
  if (!Array.isArray(inhalt) || inhalt.length) return { ok: /** @type {false} */ (false), grund: "Datenordner ist nicht leer" };
  return ort;
}

/**
 * Darf dieser Prozess den Schalter testweise einschalten? Alle Bedingungen zugleich, jede einzeln fail closed: NODE_ENV nicht
 * production, Marker gesetzt (genauer Wert), Ablage „dateien“, Datenordner des Seeds (direkt im Temp-Verzeichnis, Präfix), darin die
 * Markerdatei mit genau dem Inhalt.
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
  let marke;
  try { marke = JSON.parse(fs.lesen(path.join(ort.echt, MARKER_DATEI))); } catch { return nein("Markerdatei fehlt"); }
  if (!marke || typeof marke !== "object" || Array.isArray(marke) || Object.keys(marke).length !== Object.keys(MARKER_INHALT).length
    || Object.entries(MARKER_INHALT).some(([k, v]) => marke[k] !== v)) return nein("Markerdatei mit falschem Inhalt");
  return { ok: true };
}

/**
 * Ersetzt in der Quelle von server/lib/entwurfsmodell.mjs die Schalterzeile `false` durch `true`. Wirft, wenn die Zeile nicht GENAU
 * einmal vorkommt (die Quelle hat sich geändert: dann lieber kein Testserver als ein falsch geladener).
 * @param {string} quelle
 */
export function schalterQuelleAnheben(quelle) {
  const text = String(quelle);
  const n = text.split(SCHALTER_AUS).length - 1;
  if (n !== 1) throw new Error(`e2e/entwurf-freigabe.mjs: „${SCHALTER_AUS}“ steht ${n}-mal in der Quelle (erwartet: genau einmal).`);
  if (text.includes(SCHALTER_AN)) throw new Error("e2e/entwurf-freigabe.mjs: Die Quelle enthält den Schalter schon eingeschaltet.");
  return text.replace(SCHALTER_AUS, () => SCHALTER_AN);
}

/** Ist `datei` (Pfad oder file://-Adresse, ggf. mit Abfrage) genau server/lib/entwurfsmodell.mjs unter `wurzel`? */
export function istSchalterModul(datei, wurzel) {
  let p = String(datei || "");
  if (p.startsWith("file:")) { try { p = decodeURIComponent(new URL(p).pathname); } catch { return false; } if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1); }
  p = p.split("?")[0];
  if (!p) return false;
  const ziel = path.resolve(wurzel, "server", "lib", "entwurfsmodell.mjs");
  const a = path.resolve(p);
  return process.platform === "win32" ? a.toLowerCase() === ziel.toLowerCase() : a === ziel;
}

/**
 * Vite-Plugin für den Testbau der Oberfläche (nur e2e/entwurf-vite.config.mjs): derselbe Austausch. Ein Bau, der die Schalterzeile
 * nicht genau einmal ersetzt hat, gilt als gescheitert (buildEnd).
 * @param {string} wurzel
 */
export function entwurfTestfreigabeVite(wurzel) {
  let ersetzt = 0;
  return {
    name: "entwurf-testfreigabe-e2e",
    enforce: /** @type {"pre"} */ ("pre"),
    apply: /** @type {"build"} */ ("build"),
    transform(code, id) {
      if (!istSchalterModul(id, wurzel)) return null;
      ersetzt += 1;
      return { code: schalterQuelleAnheben(code), map: null };
    },
    buildEnd(fehler) {
      if (!fehler && ersetzt !== 1) throw new Error(`entwurf-testfreigabe-e2e: Schalter ${ersetzt}-mal ersetzt (erwartet: genau einmal).`);
    },
  };
}
