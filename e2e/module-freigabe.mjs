/* E1 (WP-19, Browser-E2E der Branchenmodule): testbezogene Statusanhebung der Branchenmodule NUR in der isolierten synthetischen
   Testumgebung der Playwright-Suite (e2e/module-testumgebung.mjs). Reine Hilfen ohne Seiteneffekt (geprüft in
   pruefungen/e2e-module-testumgebung.test.js). Muster: die frühere Testfreigabe des Planers (bis 3fbecea8: Lade-Haken, Test-Einstieg,
   Testbau), hier für die Registry server/lib/branchenmodule.mjs.

   Grundsatz: Der Produktionscode enthält KEINEN Prüfmodus (docs/acc45/WP-19-MODULABNAHME.md Abschn. 1). Die Registry bleibt unverändert:
   alle zwölf Module `geplant`, keine `abnahme`; kein Setter, keine Umgebungsvariable, kein Feld in Anfrage, Bestand oder Datenordner wird
   dort gelesen. Angehoben wird ausschließlich in einem Prozess, der ausdrücklich mit dem Test-Einstieg gestartet wurde:
   - Server: `node --import e2e/uhr-vorlauf.mjs --import e2e/module-testfreigabe.mjs server.mjs` — ein Lade-Haken
     (e2e/module-testfreigabe-haken.mjs) ersetzt beim Laden der Registry im SPEICHER die zwölf G3-Statuskonstanten
     (`export const MODULSTATUS_POSTEN = "geplant";` → `… = "vorlaeufig"` mit Herkunftskommentar, seit #699; die Datei auf der Platte bleibt
     unverändert, G3 liest sie dort). Der Haken wird erst registriert, wenn
     testfreigabeVoraussetzungen() erfüllt ist; sonst bricht der Start ab (fail closed, nie ein still angehobener Server).
   - Oberfläche: ein eigener Bau mit e2e/module-vite.config.mjs (Vite-Plugin moduleTestfreigabeVite, derselbe Austausch). Die
     Produktions-Konfiguration vite.config.js kennt das Plugin nicht.
   Eine `abnahme` setzt der Austausch NICHT: Sie ist Betreiberentscheidung (G8, WP-19.13). `modulAktiv` fragt nur den Status; der
   Paketstand (server/lib/paketstand.mjs) bleibt deshalb auch im Testserver ohne Abnahme (Zustand 2) — gebucht wird im Seed direkt.
   Das Produktions-Image enthält e2e/ nicht (Dockerfile kopiert nur dist, server, vendor, server.mjs, package.json und einzelne Werkzeuge;
   .dockerignore schließt e2e/ aus dem Bau-Kontext aus), sein CMD ist `node server.mjs` ohne --import. */
import path from "node:path";

/** Die zwölf Module, die der Testserver auf „vorlaeufig“ hebt (Reihenfolge der Registry). */
export const MODULE_TEST = Object.freeze(["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst",
  "geteilterdienst", "funktionsdienst", "rotation", "anlagen", "maschinenqual", "kontimodelle"]);
/** Die Vorgabe der Registry, die der Austausch voraussetzt (genau einmal): ohne sie stimmt der Ausgangszustand nicht. */
export const REGISTRY_VORGABE = 'const modul = (e) => Object.freeze({ status: "geplant",';
/** Ersatzwert im geladenen Quelltext (Herkunft sichtbar). */
export const STATUS_TEST = '"vorlaeufig" /* e2e/module-freigabe.mjs: nur isolierte synthetische Testumgebung */';
/** Die G3-Statuskonstante eines Moduls (server/lib/branchenmodule.mjs, #699) im Ausgangszustand — genau diese Zeile wird ersetzt. */
export const statusZeile = (id) => `export const MODULSTATUS_${id.toUpperCase()} = "geplant";`;

/** Ausdrücklicher Marker des Testprozesses (Umgebung). Kein Produktionswert: in keinem Deploy-, Compose- oder Workflow-Text gesetzt (Test). */
export const MARKER_VAR = "CENTRIC_E2E_MODULE_TESTFREIGABE";
export const MARKER_WERT = "nur-synthetische-testumgebung";
/** Der Datenordner des synthetischen Seeds: unter dem Temp-Verzeichnis des Systems, Name mit diesem Präfix. */
export const DATEN_PRAEFIX = "centric-e2e-module-";
/** Markerdatei im Datenordner, geschrieben vom Seed (e2e/module-seed.mjs) VOR dem Start. */
export const MARKER_DATEI = "E2E-SYNTHETISCH.json";
export const MARKER_INHALT = Object.freeze({ zweck: "e2e-module-abnahme", synthetisch: true });

/** Liegt `kind` (aufgelöst) innerhalb von `eltern` (aufgelöst), nicht gleich? Groß-/Kleinschreibung wie das System (Windows: egal). */
export function liegtUnter(kind, eltern, plattform = process.platform) {
  const norm = (p) => { const r = path.resolve(p); return plattform === "win32" ? r.toLowerCase() : r; };
  const k = norm(kind), e = norm(eltern);
  const rel = path.relative(e, k);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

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
 * Darf dieser Prozess die Module testweise anheben? Alle Bedingungen zugleich, jede einzeln fail closed: NODE_ENV nicht production,
 * Marker gesetzt (genauer Wert), Ablage „dateien“, Datenordner des Seeds (direkt im Temp-Verzeichnis, Präfix), darin die Markerdatei
 * mit genau dem Inhalt.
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
 * Die Quelle der Registry mit den Modulen auf „vorlaeufig“ — nur als Text im Speicher. Wirft, wenn die Vorgabe `status: "geplant"`
 * oder eine Statuskonstante `export const MODULSTATUS_<ID> = "geplant";` nicht GENAU einmal vorkommt, oder wenn ein Moduleintrag
 * seinen Status nicht aus seiner Konstante nimmt (die Quelle hat sich geändert: dann lieber kein Testserver als ein falsch ersetzter).
 * Keine `abnahme`.
 * @param {string} quelle
 * @param {readonly string[]} [ids]
 */
export function registryQuelleAnheben(quelle, ids = MODULE_TEST) {
  let text = String(quelle);
  const vorgabe = text.split(REGISTRY_VORGABE).length - 1;
  if (vorgabe !== 1) throw new Error(`e2e/module-freigabe.mjs: Vorgabe „status: geplant“ steht ${vorgabe}-mal in der Registry (erwartet: genau einmal).`);
  for (const id of ids) {
    if (!/^[a-z][a-z0-9]*$/.test(id)) throw new Error(`e2e/module-freigabe.mjs: Kennung „${String(id).slice(0, 40)}“ ungültig.`);
    const alt = statusZeile(id);
    const teile = text.split(alt);
    if (teile.length !== 2) throw new Error(`e2e/module-freigabe.mjs: „${alt}“ steht ${teile.length - 1}-mal in der Registry (erwartet: genau einmal).`);
    const eintrag = `modul({ status: MODULSTATUS_${id.toUpperCase()}, id: "${id}",`;
    if (text.split(eintrag).length !== 2) throw new Error(`e2e/module-freigabe.mjs: Eintrag „${eintrag}“ fehlt oder steht mehrfach in der Registry.`);
    text = teile.join(`export const MODULSTATUS_${id.toUpperCase()} = ${STATUS_TEST};`);
  }
  return text;
}

/** Ist `datei` (Pfad oder file://-Adresse, ggf. mit Abfrage) genau server/lib/branchenmodule.mjs unter `wurzel`? */
export function istRegistryModul(datei, wurzel) {
  let p = String(datei || "");
  if (p.startsWith("file:")) { try { p = decodeURIComponent(new URL(p).pathname); } catch { return false; } if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1); }
  p = p.split("?")[0];
  if (!p) return false;
  const ziel = path.resolve(wurzel, "server", "lib", "branchenmodule.mjs");
  const a = path.resolve(p);
  return process.platform === "win32" ? a.toLowerCase() === ziel.toLowerCase() : a === ziel;
}

/**
 * Vite-Plugin für den Testbau der Oberfläche (nur e2e/module-vite.config.mjs): derselbe Austausch in der Registry, damit die Oberfläche
 * (src/module/kern.jsx, index.js lesen BRANCHENMODULE) die Module als „vorlaeufig“ sieht. Ein Bau, der die Registry nicht genau einmal
 * berührt hat, gilt als gescheitert (buildEnd).
 * @param {string} wurzel
 */
export function moduleTestfreigabeVite(wurzel) {
  let ersetzt = 0;
  return {
    name: "module-testfreigabe-e2e",
    enforce: /** @type {"pre"} */ ("pre"),
    apply: /** @type {"build"} */ ("build"),
    transform(code, id) {
      if (!istRegistryModul(id, wurzel)) return null;
      ersetzt += 1;
      return { code: registryQuelleAnheben(code), map: null };
    },
    buildEnd(fehler) {
      if (!fehler && ersetzt !== 1) throw new Error(`module-testfreigabe-e2e: Registry ${ersetzt}-mal ersetzt (erwartet: genau einmal).`);
    },
  };
}
