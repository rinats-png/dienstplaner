/* Echtserver-Modus der Playwright-Suite (Vorbereitung der Vollauslieferung, docs/acc45/WP-33-PLAYWRIGHT-AXE.md Abschnitt
   „Echtserver-Modus“). Reine Hilfen ohne Playwright (geprüft in pruefungen/e2e-echtserver-modus.test.js).

   Der Standard bleibt: nur 127.0.0.1, eigener Wegwerfserver, nie Staging oder Produktion (e2e/umgebung.mjs). Der Echtserver-Modus
   ist ausdrücklich opt-in und läuft nur über `npm run e2e:echtserver` (werkzeug/e2e-echtserver.mjs):
     - E2E_BASIS_URL              https-Adresse des Servers (nur Hostname, kein Pfad, keine Zugangsdaten in der Adresse)
     - E2E_ECHTSERVER_BESTAETIGT  muss GENAU der Hostname der Basis sein (kein stiller Produktionstest)
     - CENTRIC_E2E_ZUGAENGE       JSON { rolle: code } für den synthetischen Testbetrieb (nur aus der Umgebung, nie im Repository,
                                  nie in Ausgaben; die Rollen stehen in ROLLEN, erlaubt sind außerdem „rolle~2“ bis „rolle~4“ (Pool je Rolle,
                                  ZUGANG_POOL); jeder andere Schlüssel ist ein Fehler)
   Der Testbetrieb muss als synthetisch gekennzeichnet sein: Betriebsname mit Präfix ZZ-E2E-. Das prüft die Vorabprüfung
   (vorabpruefung) für JEDEN Zugang (alle Schlüssel, auch „rolle~2“ bis „rolle~4“) über die Produkt-API; schreibt ein Test, dann nur in diesen Betrieb. Die Suite legt nichts
   über die Ablage an und löscht nichts: Der Betreiber legt den Testbetrieb in der Betreiberkonsole an und räumt ihn dort wieder ab.
   Die Bestätigung nennt nur den Hostnamen, nie den Port (ein Port in E2E_BASIS_URL ist erlaubt und gehört zur Basis). */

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

/** Größe des Zugangspools je Rolle (Schlüssel „rolle“, „rolle~2“ … „rolle~4“); entspricht ZUGANG_POOL in umgebung.mjs. */
export const ZUGANG_POOL_MAX = 4;

/* Zugangsbeschränkung der geschützten Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): Caddy lässt eine Anfrage nur durch, wenn sie
   den Zugangswert im Kopf ZUGANG_KOPF (Werkzeuge, Node-fetch) oder im Cookie ZUGANG_COOKIE (Browser) trägt; sonst 403 am Proxy.
   Der Wert kommt nur aus der Umgebung (APP_ZUGANG_VAR), ist genau 64 Hexadezimalzeichen lang (`openssl rand -hex 32`, 256 Bit)
   und erscheint nie in einer Ausgabe. Ohne die Variable ändert sich nichts. */
export const APP_ZUGANG_VAR = "CENTRIC_APP_ZUGANG";
export const ZUGANG_KOPF = "x-centric-zugang";
export const ZUGANG_COOKIE = "centric_zugang";
const ZUGANG_FORM = /^[0-9a-f]{64}$/;

/**
 * Liest den Zugangswert der Proxy-Zugangsbeschränkung. Leer oder nicht gesetzt: "" (keine Beschränkung). Falsche Form: Fehler,
 * dessen Meldung nur die Länge nennt, nie den Wert.
 * @param {Record<string, string | undefined>} env @returns {string}
 */
export function appZugangLesen(env) {
  const w = env[APP_ZUGANG_VAR];
  if (w === undefined || w === "") return "";
  if (!ZUGANG_FORM.test(w)) throw new Error(`${APP_ZUGANG_VAR}: erwartet genau 64 Zeichen 0-9a-f (openssl rand -hex 32), erhalten ${String(w).length} Zeichen.`);
  return w;
}

/**
 * Hüllt ein fetch so ein, dass jede Anfrage an GENAU den Ursprung `basis` den Zugangskopf trägt (an keinen anderen Ursprung).
 * Ohne Zugangswert wird `holen` unverändert zurückgegeben. Fehlertexte des inneren fetch werden maskiert.
 * @param {typeof fetch} holen @param {string} zugang @param {string} basis @returns {typeof fetch}
 */
export function mitAppZugang(holen, zugang, basis) {
  if (!zugang) return holen;
  const ursprung = new URL(basis).origin;
  /** @type {(url: any, opt?: any) => Promise<Response>} */
  const gehuellt = async (url, opt = {}) => {
    if (new URL(String(url), ursprung).origin !== ursprung) return holen(url, opt);
    const h = opt.headers instanceof Headers ? Object.fromEntries(opt.headers.entries()) : { ...(opt.headers || {}) };
    try { return await holen(url, { ...opt, headers: { ...h, [ZUGANG_KOPF]: zugang } }); }
    catch (e) {
      const f = new Error(zugangMaskieren(e && e.message, [zugang]));
      f.name = (e && e.name) || "Error";
      f.stack = zugangMaskieren(e && e.stack, [zugang]);
      throw f;
    }
  };
  return /** @type {typeof fetch} */ (gehuellt);
}

/** Kopf für einzelne Node-Aufrufe der Specs (im lokalen Modus oder ohne Zugangswert leer). */
export function appZugangKopf(env, modus) {
  const z = modus === "echtserver" ? appZugangLesen(env) : "";
  return z ? { [ZUGANG_KOPF]: z } : {};
}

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
  if (host.endsWith(".")) throw new Error(`${BASIS_URL_VAR}: der Hostname darf nicht mit einem Punkt enden.`);
  if (!host || host === "localhost" || host.endsWith(".localhost") || IP_V4.test(host) || host.includes(":") || !host.includes("."))
    throw new Error(`${BASIS_URL_VAR}: erwartet wird ein Hostname (keine IP-Adresse, kein localhost). Für lokale Container gilt ${EXTERN_ADMIN_VAR}.`);
  if (env[EXTERN_ADMIN_VAR]) throw new Error(`${BASIS_URL_VAR} und ${EXTERN_ADMIN_VAR} schließen sich aus.`);
  if (env[BETREIBER_NAME]) throw new Error(`${BETREIBER_NAME} gilt im Echtserver-Modus nicht: Die Suite benutzt keinen Betreibercode.`);
  if (env[BESTAETIGT_VAR] !== host)
    throw new Error(`${BESTAETIGT_VAR} fehlt oder stimmt nicht: Zur Bestätigung muss der Wert genau dem Hostnamen der Basis entsprechen (${host}).`);
  appZugangLesen(env);                                       // falsche Form des Proxy-Zugangs: Abbruch vor jedem Netzaufruf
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
  /* Jeder Schlüssel wird vorabgeprüft und kann von einem Test gewählt werden: nur „rolle“ und „rolle~2“ bis „rolle~4“. */
  const erlaubt = (k) => rollen.some((r) => k === r || [...Array(ZUGANG_POOL_MAX - 1)].some((_, i) => k === `${r}~${i + 2}`));
  const fremd = Object.keys(j).filter((k) => !erlaubt(k));
  if (fremd.length) throw new Error(`${ZUGAENGE_NAME}: unbekannte Schlüssel (erlaubt: Rolle oder Rolle~2 bis Rolle~${ZUGANG_POOL_MAX}) für ${fremd.map((k) => JSON.stringify(k.slice(0, 40))).join(", ")}.`);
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
 * Die Rollen sind die Pflichtschlüssel; geprüft wird jeder Schlüssel von `zugaenge`.
 * @param {{ basis: string, zugaenge: Record<string, string>, rollen: readonly string[], holen?: typeof fetch }} p
 * @returns {Promise<string[]>}
 */
export async function vorabpruefung({ basis, zugaenge, rollen, holen: holenRoh = fetch }) {
  const befunde = [];
  /* Fail-closed: kein Redirect (ein 307/308 würde den Anmeldecode an einen anderen Host senden); ein Redirect ist ein Fehler. */
  const holen = (url, opt = {}) => holenRoh(url, { ...opt, redirect: "error" });
  const g = await holen(basis + "/gesund", { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (g && g.status === 403) return [`/gesund: Status 403 (Zugangsbeschränkung des Proxys? ${APP_ZUGANG_VAR} fehlt oder stimmt nicht).`];
  if (!g || !g.ok) return [`Server nicht erreichbar oder /gesund nicht in Ordnung (Status ${g ? g.status : "keiner"}).`];
  /* ALLE Schlüssel, nicht nur die Rollen: Tests wählen je Test aus dem Pool (rolle~2 …), jeder Zugang muss synthetisch sein. */
  const schluessel = [...new Set([...rollen, ...Object.keys(zugaenge)])];
  for (const r of schluessel) {
    if (typeof zugaenge[r] !== "string" || !zugaenge[r].trim()) { befunde.push(`${r}: Zugang fehlt oder ist leer.`); continue; }
    const a = await holen(basis + "/api/anmelden", { method: "POST", headers: { "content-type": "application/json", origin: basis },
      body: JSON.stringify({ zugangscode: zugaenge[r] }), signal: AbortSignal.timeout(20000) }).catch(() => null);
    const aj = a ? await a.json().catch(() => ({})) : {};
    /* Nach der ERSTEN Ablehnung sofort Schluss: Jeder weitere Versuch zählt als Fehlversuch je Herkunft (Sperre ab 8), und eine Sperre träfe auch
       den Betreiberzugang vom selben Rechner. Die Meldung nennt nur den Schlüsselnamen, nie einen Wert. */
    if (a && (a.status === 401 || a.status === 403)) { befunde.push(`Zugang abgelehnt: ${r}; Lauf abgebrochen, keine weiteren Versuche`); return befunde; }
    if (a && a.status === 429) { befunde.push(`${r}: Anmeldung gebremst (Status 429); Lauf abgebrochen, keine weiteren Versuche`); return befunde; }
    if (!a || !a.ok || !aj.token) { befunde.push(`${r}: Anmeldung nicht möglich (Status ${a ? a.status : "keiner"}).`); continue; }
    const b = await holen(basis + "/api/bestand", { headers: { authorization: "Bearer " + aj.token }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    const bj = b ? await b.json().catch(() => ({})) : {};
    if (!b || !b.ok) { befunde.push(`${r}: Bestand nicht lesbar (Status ${b ? b.status : "keiner"}).`); continue; }
    if (!betriebGekennzeichnet(bj.bestand)) befunde.push(`${r}: Der Betrieb ist nicht als synthetisch gekennzeichnet (Name beginnt nicht mit ${BETRIEB_PRAEFIX}). Abbruch, es wird nichts geprüft.`);
    await holen(basis + "/api/abmelden", { method: "POST", headers: { authorization: "Bearer " + aj.token }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  }
  return befunde;
}

/** Ersetzt jeden Zugangswert in einem Text durch «Zugangscode» (leere Werte werden ignoriert, längste zuerst). */
export function zugangMaskieren(text, werte) {
  let t = String(text ?? "");
  for (const w of [...werte].filter((x) => typeof x === "string" && x.length > 0).sort((a, b) => b.length - a.length)) t = t.split(w).join("«Zugangscode»");
  return t;
}

/**
 * Trägt einen Zugangscode in ein Feld ein. Playwright schreibt den Wert von `fill` bei einem Fehler (Zeitgrenze) ins Aufrufprotokoll
 * des Fehlers und damit in Konsole und Ergebnisdatei; der Fehler wird darum ohne den Wert neu geworfen (Meldung und Stack).
 * @param {{ fill: (wert: string, opt?: object) => Promise<unknown> }} feld @param {string} zugang @param {object} [optionen]
 */
export async function zugangEintragen(feld, zugang, optionen) {
  try { await feld.fill(zugang, optionen); }
  catch (e) {
    const f = new Error(zugangMaskieren(e && e.message, [zugang]));
    f.name = (e && e.name) || "Error";
    f.stack = zugangMaskieren(e && e.stack, [zugang]);
    throw f;
  }
}
