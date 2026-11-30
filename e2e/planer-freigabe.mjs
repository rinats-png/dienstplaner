/* WP-I7/WP-I8-Abnahme (Betreiberentscheidung 2026-11-28): Ordnerprüfung des synthetischen Seeds der isolierten Testumgebung des Planers.
   Reine Hilfen ohne Seiteneffekt (geprüft in pruefungen/intelligence-planer-testumgebung.test.js).

   Seit dem Betreiberauftrag 29./30.11.2026 ist `PLANER_AN` im Code AN (server/lib/engine/planer.mjs). Die frühere Testfreigabe (Lade-Haken
   e2e/planer-testfreigabe-haken.mjs, Test-Einstieg e2e/planer-testfreigabe.mjs, Testbau e2e/planer-vite.config.mjs mit Austausch der Zeile
   `export const PLANER_AN = false;`) ist entfallen: Der Testserver der Planer-Abnahme startet den unveränderten Produktions-Einstieg
   `node server.mjs` mit der regulären Oberfläche (vite.config.js). Geblieben ist allein der Schutz des Seeds: Er schreibt nur in einen
   frischen, leeren Wegwerf-Datenordner direkt im Temp-Verzeichnis, nie unter NODE_ENV=production, nie in eine bestehende Ablage.
   Das Produktions-Image enthält e2e/ nicht (Dockerfile kopiert nur dist, server, vendor, server.mjs, package.json und einzelne Werkzeuge;
   .dockerignore schließt e2e/ zusätzlich aus dem Bau-Kontext aus), sein CMD ist `node server.mjs` ohne --import. */
import path from "node:path";

/** Der Datenordner des synthetischen Seeds: unter dem Temp-Verzeichnis des Systems, Name mit diesem Präfix. */
export const DATEN_PRAEFIX = "centric-e2e-planer-";

/** Liegt `kind` (aufgelöst) innerhalb von `eltern` (aufgelöst), nicht gleich? Groß-/Kleinschreibung wie das System (Windows: egal). */
export function liegtUnter(kind, eltern, plattform = process.platform) {
  const norm = (p) => { const r = path.resolve(p); return plattform === "win32" ? r.toLowerCase() : r; };
  const k = norm(kind), e = norm(eltern);
  const rel = path.relative(e, k);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Ablage und Datenordner des synthetischen Seeds (Review #622 C1): Ablage „dateien“, Datenordner absolut, nach Auflösen der Verknüpfungen
 * DIREKT im Temp-Verzeichnis, Name mit dem Präfix des Seeds.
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
