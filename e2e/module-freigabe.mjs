/* E1 (WP-19, Browser-E2E der Branchenmodule): Prüfhilfen der isolierten synthetischen Testumgebung der Playwright-Suite
   (e2e/module-testumgebung.mjs). Reine Hilfen ohne Seiteneffekt (geprüft in pruefungen/e2e-module-testumgebung.test.js). Muster: die
   frühere Testfreigabe des Planers (bis 3fbecea8: Lade-Haken, Test-Einstieg, Testbau), hier für die Registry server/lib/branchenmodule.mjs.

   Stand seit der Live-Aktivierung (Betreiberentscheidung 2026-12-02): Die Registry ist in Produktion aktiv. Alle zwölf Module stehen
   in der Registry selbst auf `vorlaeufig` mit `abnahme` (Datum 2026-12-02); der Produktionscode enthält weiterhin KEINEN Prüfmodus
   (docs/acc45/WP-19-MODULABNAHME.md Abschn. 1). Die frühere testbezogene Statusanhebung ist deshalb ein No-op: registryQuelleAnheben
   verifiziert nur noch fail closed, dass die Registry-Quelle die erwartete Gestalt hat (die Vorgabe `status: "vorlaeufig", abnahme:
   ABNAHME_LIVE` genau einmal, jeder der zwölf Moduleinträge genau einmal), und gibt die Quelle UNVERÄNDERT zurück. Es wird nichts ersetzt
   und nichts eingefügt. Der Test-Einstieg bleibt bestehen und unverändert streng:
   - Server: `node --import e2e/uhr-vorlauf.mjs --import e2e/module-testfreigabe.mjs server.mjs` — ein Lade-Haken
     (e2e/module-testfreigabe-haken.mjs) prüft beim Laden der Registry deren Gestalt. Er wird erst registriert, wenn
     testfreigabeVoraussetzungen() erfüllt ist (Marker, synthetischer Datenordner, NODE_ENV); sonst bricht der Start ab (fail closed).
   - Oberfläche: ein eigener Bau mit e2e/module-vite.config.mjs (Vite-Plugin moduleTestfreigabeVite, dieselbe Prüfung). Die
     Produktions-Konfiguration vite.config.js kennt das Plugin nicht.
   Wirkung bleibt je Betrieb: Paket gebucht (im Seed direkt), Modul vom Betrieb eingeschaltet, Mitbestimmungsgrundlage bestätigt.
   Das Produktions-Image enthält e2e/ nicht (Dockerfile kopiert nur dist, server, vendor, server.mjs, package.json und einzelne Werkzeuge;
   .dockerignore schließt e2e/ aus dem Bau-Kontext aus), sein CMD ist `node server.mjs` ohne --import. */
import path from "node:path";

/** Die sechzehn Module der Registry (Reihenfolge der Registry), deren Eintrag der Testserver prüft (12 Z5 + 4 BE-12 Z3). */
export const MODULE_TEST = Object.freeze(["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst",
  "geteilterdienst", "funktionsdienst", "rotation", "anlagen", "maschinenqual", "kontimodelle",
  "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]);
/** Die Vorgabe der Registry, die die Prüfung voraussetzt (genau einmal): ohne sie stimmt der Ausgangszustand nicht. */
export const REGISTRY_VORGABE = 'const modul = (e) => Object.freeze({ status: "vorlaeufig", abnahme: ABNAHME_LIVE,';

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
 * Prüft die Quelle der Registry und gibt sie UNVERÄNDERT zurück (die Module stehen seit 2026-12-02 selbst auf „vorlaeufig“; kein
 * Austausch, keine Einfügung). Wirft, wenn die Vorgabe `status: "vorlaeufig", abnahme: ABNAHME_LIVE` oder ein Moduleintrag nicht
 * GENAU einmal vorkommt (die Quelle hat sich geändert: dann lieber kein Testserver als ein falsch geladener).
 * @param {string} quelle
 * @param {readonly string[]} [ids]
 */
export function registryQuelleAnheben(quelle, ids = MODULE_TEST) {
  const text = String(quelle);
  const vorgabe = text.split(REGISTRY_VORGABE).length - 1;
  if (vorgabe !== 1) throw new Error(`e2e/module-freigabe.mjs: Vorgabe „status: vorlaeufig, abnahme: ABNAHME_LIVE“ steht ${vorgabe}-mal in der Registry (erwartet: genau einmal).`);
  for (const id of ids) {
    if (!/^[a-z][a-z0-9]*$/.test(id)) throw new Error(`e2e/module-freigabe.mjs: Kennung „${String(id).slice(0, 40)}“ ungültig.`);
    const alt = `modul({ id: "${id}",`;
    const n = text.split(alt).length - 1;
    if (n !== 1) throw new Error(`e2e/module-freigabe.mjs: „${alt}“ steht ${n}-mal in der Registry (erwartet: genau einmal).`);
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
 * Vite-Plugin für den Testbau der Oberfläche (nur e2e/module-vite.config.mjs): dieselbe Prüfung der Registry-Quelle (No-op, die Quelle
 * bleibt unverändert; die Oberfläche sieht die Module wie in Produktion als „vorlaeufig“). Ein Bau, der die Registry nicht genau einmal
 * geprüft hat, gilt als gescheitert (buildEnd).
 * @param {string} wurzel
 */
export function moduleTestfreigabeVite(wurzel) {
  let geprueft = 0;
  return {
    name: "module-testfreigabe-e2e",
    enforce: /** @type {"pre"} */ ("pre"),
    apply: /** @type {"build"} */ ("build"),
    transform(code, id) {
      if (!istRegistryModul(id, wurzel)) return null;
      geprueft += 1;
      return { code: registryQuelleAnheben(code), map: null }; // No-op: Quelle unverändert
    },
    buildEnd(fehler) {
      if (!fehler && geprueft !== 1) throw new Error(`module-testfreigabe-e2e: Registry ${geprueft}-mal geprüft (erwartet: genau einmal).`);
    },
  };
}
