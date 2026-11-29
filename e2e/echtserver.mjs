/* Echtserver-Modus der Playwright-Suite (Vorbereitung der Vollauslieferung, docs/acc45/WP-33-PLAYWRIGHT-AXE.md Abschnitt
   „Echtserver-Modus“). Reine Hilfen ohne Playwright (geprüft in pruefungen/e2e-echtserver-modus.test.js).

   Der Standard bleibt: nur 127.0.0.1, eigener Wegwerfserver, nie Staging oder Produktion (e2e/umgebung.mjs). Der Echtserver-Modus
   ist ausdrücklich opt-in und läuft nur über `npm run e2e:echtserver` (werkzeug/e2e-echtserver.mjs):
     - E2E_BASIS_URL              https-Adresse des Servers (nur Hostname, kein Pfad, keine Zugangsdaten in der Adresse)
     - E2E_ECHTSERVER_BESTAETIGT  muss GENAU der Hostname der Basis sein (kein stiller Produktionstest)
     - CENTRIC_E2E_ZUGAENGE       JSON { rolle: code } für den synthetischen Testbetrieb (nur aus der Umgebung, nie im Repository,
                                  nie in Ausgaben; die Rollen stehen in ROLLEN, weitere Schlüssel wie „leitung~2“ sind erlaubt)
   Der Testbetrieb muss als synthetisch gekennzeichnet sein: Betriebsname mit Präfix ZZ-E2E-. Das prüft die Vorabprüfung
   (vorabpruefung) für JEDEN Zugang über die Produkt-API; schreibt ein Test, dann nur in diesen Betrieb. Die Suite legt nichts
   über die Ablage an und löscht nichts: Der Betreiber legt den Testbetrieb in der Betreiberkonsole an und räumt ihn dort wieder ab. */

/** Präfix des Betriebsnamens, an dem ein Testbetrieb als synthetisch erkennbar ist (Groß-/Kleinschreibung zählt). */
export const BETRIEB_PRAEFIX = "ZZ-E2E-";

/** Umgebungsvariablen des Modus (Namen, nie Werte). */
export const BASIS_URL_VAR = "E2E_BASIS_URL";
export const BESTAETIGT_VAR = "E2E_ECHTSERVER_BESTAETIGT";
export const EXTERN_ADMIN_VAR = "E2E_EXTERN_ADMIN";
export const ZUGAENGE_NAME = "CENTRIC_E2E_ZUGAENGE";
export const BETREIBER_NAME = "CENTRIC_E2E_BETREIBER";

/** Prüfviewports im Echtserver-Modus: bewusst wenige (Anmeldebremsen des echten Servers); Telefon, Tablet hoch, Tablet quer. */
export const ECHT_VIEWPORTS = Object.freeze(["390x844", "768x1024", "1024x768"]);

/** Specs des Echtserver-Teilsatzes (alle unter e2e/): Anmeldung/Rollen/Navigation/Laden/Speichern, V4-Design, WCAG-Reflow, PWA.
 *  Nur Specs, die ohne Betreibercode und ohne Schreibzugriff auf Bestandsdaten außerhalb des Testbetriebs auskommen. */
export const ECHT_SPECS = Object.freeze([
  "echtserver-grundprobe.spec.mjs",
  "barrierefreiheit.spec.mjs",
  "v4-variablen.spec.mjs",
  "wcag-320.spec.mjs",
  "pwa-dienstarbeiter.spec.mjs",
]);

const IP_V4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Bestimmt Modus und Basisadresse aus der Umgebung. Ohne E2E_BASIS_URL: lokaler Standard (http://127.0.0.1:<port>, unverändert).
 * Mit E2E_BASIS_URL: nur https, ein Hostname (keine IP, kein localhost), ohne Pfad/Zugangsdaten, und die Bestätigung muss exakt
 * dem Hostnamen entsprechen. Jede Verletzung wirft einen Fehler (die Konfiguration bricht dann ab, nichts läuft).
 * @param {Record<string, string | undefined>} env @param {number} port
 * @returns {{ modus: "lokal" | "echtserver", basis: string, host: string }}
 */
export function basisBestimmen(env, port) {
  const roh = env[BASIS_URL_VAR];
  if (roh === undefined || roh === "") return { modus: "lokal", basis: `http://127.0.0.1:${port}`, host: "127.0.0.1" };
  let u;
  try { u = new URL(roh); } catch { throw new Error(`${BASIS_URL_VAR} ist keine gültige Adresse.`); }
  if (u.protocol !== "https:") throw new Error(`${BASIS_URL_VAR}: nur https ist erlaubt.`);
  if (u.username || u.password) throw new Error(`${BASIS_URL_VAR}: keine Zugangsdaten in der Adresse.`);
  if (u.pathname !== "/" || u.search || u.hash) throw new Error(`${BASIS_URL_VAR}: nur die Basis (Schema und Hostname), ohne Pfad, Abfrage oder Anker.`);
  const host = u.hostname;
  if (!host || host === "localhost" || host.endsWith(".localhost") || IP_V4.test(host) || host.includes(":") || !host.includes("."))
    throw new Error(`${BASIS_URL_VAR}: erwartet wird ein Hostname (keine IP-Adresse, kein localhost). Für lokale Container gilt ${EXTERN_ADMIN_VAR}.`);
  if (env[EXTERN_ADMIN_VAR]) throw new Error(`${BASIS_URL_VAR} und ${EXTERN_ADMIN_VAR} schließen sich aus.`);
  if (env[BETREIBER_NAME]) throw new Error(`${BETREIBER_NAME} gilt im Echtserver-Modus nicht: Die Suite benutzt keinen Betreibercode.`);
  if (env[BESTAETIGT_VAR] !== host)
    throw new Error(`${BESTAETIGT_VAR} fehlt oder stimmt nicht: Zur Bestätigung muss der Wert genau dem Hostnamen der Basis entsprechen (${host}).`);
  return { modus: "echtserver", basis: u.origin, host };
}

/**
 * Liest die synthetischen Zugänge aus der Umgebung. Fehlermeldungen nennen nur Schlüssel und Zahlen, nie einen Wert.
 * @param {Record<string, string | undefined>} env @param {readonly string[]} rollen
 * @returns {Record<string, string>}
 */
export function zugaengeLesen(env, rollen) {
  const roh = env[ZUGAENGE_NAME];
  if (!roh) throw new Error(`${ZUGAENGE_NAME} fehlt (JSON mit einem Zugangscode je Rolle des synthetischen Testbetriebs).`);
  let j;
  try { j = JSON.parse(roh); } catch { throw new Error(`${ZUGAENGE_NAME} ist kein gültiges JSON.`); }
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error(`${ZUGAENGE_NAME} muss ein Objekt { rolle: code } sein.`);
  const fehlt = rollen.filter((r) => typeof j[r] !== "string" || !j[r].trim());
  if (fehlt.length) throw new Error(`${ZUGAENGE_NAME}: Zugang fehlt für ${fehlt.join(", ")}.`);
  const falsch = Object.keys(j).filter((k) => typeof j[k] !== "string" || !j[k].trim());
  if (falsch.length) throw new Error(`${ZUGAENGE_NAME}: ungültige Einträge für ${falsch.join(", ")}.`);
  return j;
}

/** Ist der Bestand ein als synthetisch gekennzeichneter Testbetrieb (jeder Mandant heißt ZZ-E2E-…)? */
export function betriebGekennzeichnet(bestand) {
  const m = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  return m.length > 0 && m.every((x) => x && typeof x.name === "string" && x.name.startsWith(BETRIEB_PRAEFIX));
}

/**
 * Vorabprüfung gegen den echten Server, nur über die Produkt-API und ohne zu schreiben: Server erreichbar (/gesund), und JEDER
 * Zugang gehört zu einem Betrieb mit dem Namenspräfix ZZ-E2E-. Gibt Befunde als Textliste zurück (leer = in Ordnung); die
 * Texte enthalten nur Rollenschlüssel und Statuszahlen, nie Codes oder Token.
 * @param {{ basis: string, zugaenge: Record<string, string>, rollen: readonly string[], holen?: typeof fetch }} p
 * @returns {Promise<string[]>}
 */
export async function vorabpruefung({ basis, zugaenge, rollen, holen = fetch }) {
  const befunde = [];
  const g = await holen(basis + "/gesund", { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!g || !g.ok) return [`Server nicht erreichbar oder /gesund nicht in Ordnung (Status ${g ? g.status : "keiner"}).`];
  for (const r of rollen) {
    const a = await holen(basis + "/api/anmelden", { method: "POST", headers: { "content-type": "application/json", origin: basis },
      body: JSON.stringify({ zugangscode: zugaenge[r] }), signal: AbortSignal.timeout(20000) }).catch(() => null);
    const aj = a ? await a.json().catch(() => ({})) : {};
    if (!a || !a.ok || !aj.token) { befunde.push(`${r}: Anmeldung nicht möglich (Status ${a ? a.status : "keiner"}).`); continue; }
    const b = await holen(basis + "/api/bestand", { headers: { authorization: "Bearer " + aj.token }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    const bj = b ? await b.json().catch(() => ({})) : {};
    if (!b || !b.ok) { befunde.push(`${r}: Bestand nicht lesbar (Status ${b ? b.status : "keiner"}).`); continue; }
    if (!betriebGekennzeichnet(bj.bestand)) befunde.push(`${r}: Der Betrieb ist nicht als synthetisch gekennzeichnet (Name beginnt nicht mit ${BETRIEB_PRAEFIX}). Abbruch, es wird nichts geprüft.`);
    await holen(basis + "/api/abmelden", { method: "POST", headers: { authorization: "Bearer " + aj.token }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  }
  return befunde;
}
