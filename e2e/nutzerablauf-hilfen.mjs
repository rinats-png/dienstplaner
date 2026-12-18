/* Gemeinsame Bausteine der Nutzerabläufe auf Testbetrieben (e2e/nutzerablaeufe-testbetrieb.spec.mjs): Serveraufrufe über die Produkt-API,
   Anlage eines Testbetriebs aus werkzeug/testbetriebe-bestand.mjs mit je einem Zugang je Person, Sammler für Konsole und Netz.
   Nur gegen den Wegwerfserver aus e2e/global-setup.mjs (Loopback, über werkzeug/isoliert.sh); nichts davon berührt eine fremde Adresse.
   Erfundene Personen, Zugangscodes werden nie ausgegeben. */
import { expect, anmeldenMitCode } from "./hilfen.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { testbetriebBestand, TESTBETRIEBE_PERSONEN } from "../werkzeug/testbetriebe-bestand.mjs";

let xff = 0;
/** Aufruf der Produkt-API mit eigener Herkunft je Aufruf (die Bremsen zählen je Herkunft). */
export async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.75.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
export const anmeldenApi = async (code) => (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } })).token;
/** Der Mandant (erster des Raums) aus Sicht des Zugangs. */
export const mandant = async (token) => (await api("/api/bestand", { token })).bestand.mandanten[0];

/**
 * Legt einen eigenen Raum mit dem Testbetrieb `schluessel` an und je Person einen Zugang. Gibt { raum, codes } zurück; `codes` ist
 * nach Personenkennung geordnet (le-p01 …).
 */
export async function testbetriebAnlegen(schluessel, raumPraefix, { zusatzPersonen = [], nurPersonen = null, mandantFelder = null, ohnePerson = [] } = {}) {
  const bcode = process.env[BETREIBER_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `${raumPraefix}-${Date.now().toString(36)}`;      // zeit-ok: nur eindeutiger Raumname je Lauf
  const inhalt = testbetriebBestand({ betriebe: [schluessel] });
  /* `zusatzPersonen`: weitere Personen des Betriebs (etwa eine zweite Leitung); die Rolle lässt sich nach der Anlage nicht mehr über den Bestand setzen. */
  inhalt.mandanten[0].personen = [...inhalt.mandanten[0].personen, ...zusatzPersonen];
  /* `mandantFelder`: weitere Felder des Betriebs, die nur der Betreiber setzt (etwa preisgestaltung.pilot). */
  if (mandantFelder) Object.assign(inhalt.mandanten[0], mandantFelder);
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
  if (a.status !== 200) throw new Error(`Betrieb ${schluessel}: ${a.status} ${a.fehler || ""} ${a.text || ""}`);
  /* `nurPersonen`: Zugänge nur für diese Personen (die Zugangsanlage nimmt höchstens 20 je Aufruf; große Betriebe sonst nicht anlegbar). */
  const personen = [...TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === schluessel && (!nurPersonen || nurPersonen.includes(p.personId))), ...zusatzPersonen.map((p) => ({ personId: p.id, rolle: p.rolle }))];
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [...personen.map((p) => ({ rolle: p.rolle, personId: p.personId, name: inhalt.mandanten[0].name })),
    /* `ohnePerson`: Zugänge ohne Person (etwa ein gemeinsamer Betriebsratszugang); bei einem bestehenden Betrieb legt der Betreiber keine mehr an. */
    ...ohnePerson.map((rolle) => ({ rolle, personId: null, name: inhalt.mandanten[0].name }))] } });
  if (z.status !== 200) throw new Error(`Zugänge: ${z.status} ${z.fehler || ""}`);
  const codes = {};
  personen.forEach((p, i) => { codes[p.personId] = z.zugaenge[i].code; });
  codes.ohnePerson = ohnePerson.map((_, i) => z.zugaenge[personen.length + i].code);
  return { raum, codes, personen };
}

/** Schreibt den Mandanten über den Vollweg (GET, ändern, PUT mit etag), wie ein Zugang der Leitung. `nachtrag`: Gründe je Zelle für Änderungen vor gestern (Plan-Nachtrag). */
export async function schreiben(token, aendern, nachtrag) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, ...(nachtrag ? { nachtrag } : {}) } });
  if (a.status !== 200) throw new Error(`Speichern ${a.status}: ${a.text || a.fehler}${a.fachbefunde ? ` ${JSON.stringify(a.fachbefunde).slice(0, 400)}` : ""}`);
}

/** Antworten, die die Oberfläche beim Öffnen stellt und der Server bewusst mit 404 oder 403 beantwortet (Funktion aus) — Zustandsabfragen. */
const AUS_ABFRAGEN = Object.freeze([["GET /api/registrierung/angebot", 404], ["GET /starten/modus", 403],
  ["GET /api/nachrichtenwerkstatt/status", 404], ["GET /api/gutachten/status", 404], ["GET /api/governance", 404],
  ["GET /kalender/umstellung", 404], ["GET /api/vertragsunterlagen", 404], ["GET /api/selbstbuchung", 404]]);

/** Sammelt Fehler der Konsole, der Seite und des Netzes; `erlaubt` nennt Antworten, die der Test ausdrücklich auslöst. */
export function fehlerSammler(page, erlaubt = []) {
  const fehler = [];
  const frei = [...AUS_ABFRAGEN.map(([pfad, status]) => ({ pfad, status })), ...erlaubt];
  page.on("console", (n) => { if (n.type() === "error" && !/^Failed to load resource/.test(n.text())) fehler.push(`console: ${n.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => fehler.push(`pageerror: ${String(e && e.message).slice(0, 200)}`));
  page.on("requestfailed", (r) => { const t = r.failure() ? r.failure().errorText : ""; if (!/ERR_ABORTED/.test(t)) fehler.push(`netz: ${r.method()} ${new URL(r.url()).pathname} ${t}`); });
  page.on("response", (r) => {
    if (r.status() < 400) return;
    const p = `${r.request().method()} ${new URL(r.url()).pathname}`;
    if (!frei.some((e) => e.pfad === p && e.status === r.status())) fehler.push(`antwort ${r.status()}: ${p}`);
  });
  return fehler;
}

/** Kein waagrechtes Scrollen (Telefonbreite 390 px, auch in der Tischbreite). */
export const ohneQuerscrollen = async (page, wo) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  `${wo}: ohne waagrechtes Scrollen`).toBeLessThanOrEqual(0);

/** Wartet, bis der Server den Mandanten mit der Bedingung liefert (die Oberfläche speichert nach kurzer Verzögerung). */
export const warteAufServer = (token, bedingung, wert, optionen = { timeout: 20000 }) =>
  expect.poll(async () => bedingung(await mandant(token)), optionen).toEqual(wert);

/**
 * Eigene Sitzung (eigener Browserkontext, eigene Herkunft) mit der Uhr der Suite, wie ein eigenes Gerät. `nr` macht die Herkunft eindeutig
 * (die Bremsen zählen je Herkunft). Der Aufrufer schließt `cx`.
 */
export async function sitzungOeffnen(browser, projekt, code, nr, herkunft = "10.77") {
  const viewport = { width: Number(projekt.split("x")[0]), height: Number(projekt.split("x")[1]) };
  const cx = await browser.newContext({ baseURL: BASIS, viewport, hasTouch: viewport.width < 1000, serviceWorkers: "block",
    reducedMotion: "reduce", locale: "de-DE", timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": `${herkunft}.${nr >> 8}.${nr & 255}` } });
  await cx.addInitScript(uhrVersetzen, versatzMs());
  const s = await cx.newPage();
  s.setDefaultTimeout(20000);
  s.on("dialog", (d) => d.accept().catch(() => {}));
  await anmeldenMitCode(s, code);
  /* Die erste Anmeldung einer Person schließt ihre Einführung und schreibt den Bestand nach kurzer Verzögerung; erst danach beginnt die Arbeit,
     sonst trifft dieses Speichern auf die erste eigene Handlung (Konfliktdialog „Gleichzeitig bearbeitet“, nicht Gegenstand dieser Abläufe). */
  await s.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await s.waitForTimeout(2500);
  return { s, cx };
}
