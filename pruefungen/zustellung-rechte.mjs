/* ==========================================================================
   VERSAND UND ZUSTELLUNG — gegen einen laufenden Server (Commit 4)

   Ein Raum, zwei Betriebe. Prüft über HTTP, was von außen sichtbar ist:
   kein freier Versand (altes Auftragsformat, Betriebsrat, Betreiber),
   gleiche Antworten für unbekannte, fremde und zugestellte Mitteilungen,
   Notruf und Tauschmeldung erzeugen Servermitteilungen, Client-Notruf- und
   Tauschmitteilungen werden verworfen, Zustellwege und -status vom Client
   wirkungslos, keine Push-Daten fremder Personen in der Sicht der Leitung,
   Beschäftigte ändern an eigenen Mitteilungen nur „gelesen“.
   Wie oft tatsächlich versandt wurde, prüft zustellung-rechte.test.js.

   Aufruf: node pruefungen/serverlauf.mjs zustellung-rechte
   Schreibt in den Raum "zustellung-probe".
   ========================================================================== */

const BASIS = process.env.CENTRIC_BASIS || "http://localhost:5173";
const GEHEIM = process.env.CENTRIC_ADMIN || "testgeheim";
const HERKUNFT = process.env.CENTRIC_HERKUNFT || "10.0.8.";
const RAUM = "zustellung-probe";

let nr = 0;
async function zugang(rolle, person, betrieb) {
  nr += 1;
  const a = await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `${HERKUNFT}${nr}` },
    body: JSON.stringify({ verwaltung: GEHEIM, name: `Zustellprobe ${rolle} ${person}`, bestand: RAUM, rolle, person, betrieb }) });
  const d = await a.json();
  if (!d.zugangscode) throw new Error(`Zugang ${rolle} nicht angelegt: ${JSON.stringify(d)}`);
  return d.zugangscode;
}
const anmelden = async (code) => {
  const a = await fetch(`${BASIS}/api/anmelden`, { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `${HERKUNFT}200` },
    body: JSON.stringify({ zugangscode: code }) });
  const d = await a.json();
  if (!d.token) throw new Error(`Anmeldung fehlgeschlagen: ${JSON.stringify(d)}`);
  return d.token;
};
const rufe = async (t, pfad, methode = "POST", rumpf) => {
  const a = await fetch(`${BASIS}${pfad}`, { method: methode,
    headers: { ...(t ? { authorization: `Bearer ${t}` } : {}), "content-type": "application/json" },
    body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, ...d };
};
const senden = (t, rumpf) => rufe(t, "/zustellung/senden", "POST", rumpf);
async function schreibe(t, aendern) {
  const r = await rufe(t, "/api/bestand", "GET");
  const b = JSON.parse(JSON.stringify(r.bestand));
  aendern(b.mandanten[0]);
  return rufe(t, "/api/bestand", "PUT", { bestand: b, etag: r.etag, durch: "Test" });
}
const betriebVon = async (t) => (await rufe(t, "/api/bestand", "GET")).bestand.mandanten[0];

const ergebnisse = [];
const pruef = (name, bedingung, detail) => {
  ergebnisse.push({ name, ok: !!bedingung, detail });
  console.log(`${bedingung ? "  BESTANDEN" : "  FEHLGESCHLAGEN"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "leitung" || rolle === "planer" ? "ALLE" : "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], email: `${id}@x.de`, ...extra });
const mitteilung = (id, an, extra = {}) => ({ id, personId: an, art: "planGeaendert", titel: `T ${id}`, text: "x", ziel: "meine",
  zeit: "x", erstellt: new Date().toISOString(), gelesen: false, dringend: true, ...extra });

const tBetr = await anmelden(await zugang("betreiber", null, 0));
pruef("Raum mit zwei Betrieben eingerichtet", (await rufe(tBetr, "/api/bestand-anlegen", "POST", { inhalt: {
  version: 9, stand: 1, session: null, mandanten: [
    { id: "m-a", name: "A", einheiten: [{ id: "e1" }], personen: [person("a1", "mitarbeiter"), person("a2", "mitarbeiter", { zustellung: { planGeaendert: { mail: false } } }),
      person("p1", "planer"), person("l1", "leitung", { pushSchluessel: { endpoint: "https://push.example/l1-geheim" } }), person("r1", "betriebsrat"),
      person("s1", "subplaner")],
    abweichungen: {}, notrufe: [], nachrichten: [mitteilung("n-a1", "a1")],
    anfragen: [{ id: "t-a2", personId: "a2", typ: "tausch", art: "tausch", status: "offen", von: "2026-12-01", bis: "2026-12-01", interessenten: [] }] },
    { id: "m-b", name: "B", einheiten: [{ id: "e1" }], personen: [person("b1", "mitarbeiter")], abweichungen: {}, anfragen: [], notrufe: [],
      nachrichten: [mitteilung("n-b1", "b1")] }] } })).status === 200);
/* SI-P6: Alle Kundencodes entstehen im Fenster der Ersteinrichtung, bevor sich jemand anmeldet —
   nach der ersten Kundenanmeldung legt der Betreiber für diesen Raum keine neuen Codes mehr an. */
const codeTA1 = await zugang("mitarbeiter", "a1", 0);
const codeTP1 = await zugang("planer", "p1", 0);
const codeTL1 = await zugang("leitung", "l1", 0);
const codeTR1 = await zugang("betriebsrat", "r1", 0);
const codeTS1 = await zugang("subplaner", "s1", 0);
const tA1 = await anmelden(codeTA1);
const tP1 = await anmelden(codeTP1);
const tL1 = await anmelden(codeTL1);
const tR1 = await anmelden(codeTR1);
const tS1 = await anmelden(codeTS1);

/* Z1 */
const alt = await senden(tP1, { auftraege: [{ id: "x", personId: "a2", betreff: "frei", text: "frei", titel: "frei" }] });
pruef("Z1 altes Auftragsformat mit freiem Text: 400", alt.status === 400, `Status ${alt.status}`);
pruef("Z1 Betriebsrat: 403", (await senden(tR1, { nachrichten: ["n-a1"] })).status === 403);
pruef("Z1 Betreiber: 403", (await senden(tBetr, { nachrichten: ["n-a1"] })).status === 403);
const ma = await senden(tA1, { nachrichten: ["n-a1"] });
pruef("Z1 Beschäftigte stoßen keine Mitteilung der Planung an (Antwort wie unbekannt)", ma.status === 200
  && JSON.stringify(ma.ergebnis) === JSON.stringify([{ id: "n-a1", stand: "erledigt" }]), ma.text);

/* Z3 */
await schreibe(tP1, (m) => { m.nachrichten.unshift(mitteilung("n-zu", "l1")); });
await senden(tP1, { nachrichten: ["n-zu"] });
const o = await senden(tP1, { nachrichten: ["gibt-es-nicht", "n-b1", "n-zu"] });
pruef("Z3 unbekannt, fremder Betrieb, schon zugestellt: gleiche Antwort", o.status === 200
  && o.ergebnis.every((x) => x.stand === "erledigt") && o.ergebnis.length === 3, o.text);

/* Z5 (von außen): gleichzeitige Anstöße — alle beantwortet, keiner scheitert */
await schreibe(tP1, (m) => { m.nachrichten.unshift(mitteilung("n-par", "l1")); });
const par = await Promise.all(Array.from({ length: 8 }, () => senden(tP1, { nachrichten: ["n-par"] })));
pruef("Z5 acht gleichzeitige Anstöße: alle 200", par.every((x) => x.status === 200), par.map((x) => x.status).join(","));

/* Z4 */
const nr1 = await schreibe(tA1, (m) => {
  m.notrufe = [{ id: "nr-a1", personId: "a1", art: "hilfe", notiz: "", empfaenger: ["l1"], bestaetigt: null }, ...(m.notrufe || [])];
  m.nachrichten.unshift(mitteilung("n-fake", "p1", { ziel: "notruf", titel: "NOTRUF: frei" }));
});
pruef("Z4 Notruf der Beschäftigten gespeichert", nr1.status === 200, nr1.text);
const mL = await betriebVon(tL1);
pruef("Z4 der Server hat die Notrufmitteilung erzeugt", mL.nachrichten.some((n) => n.id === "n-notruf-nr-a1-l1" && n.titel === "NOTRUF: Hilfe angefordert"));
pruef("Z4 die Client-Notrufmitteilung ist verworfen", !mL.nachrichten.some((n) => n.id === "n-fake"));

/* Commit 4a: ohne gültigen Empfänger keine Ersatzempfänger */
const nr2 = await schreibe(tA1, (m) => {
  m.notrufe = [{ id: "nr-leer", personId: "a1", art: "hilfe", notiz: "", empfaenger: ["a2", "b1"], bestaetigt: null }, ...(m.notrufe || [])];
});
const mL2 = await betriebVon(tL1);
pruef("4a Notruf ohne gültigen Empfänger: gespeichert, keine Mitteilung an Planung/Leitung", nr2.status === 200
  && mL2.notrufe.some((n) => n.id === "nr-leer") && !mL2.nachrichten.some((n) => String(n.id).startsWith("n-notruf-nr-leer-")), nr2.text);

/* Z6 */
await schreibe(tP1, (m) => { m.nachrichten.unshift(mitteilung("n-z6", "l1", { wege: { mail: "angreifer@x.de" }, zugestellt: { mail: "gesendet" } })); });
const z6 = (await betriebVon(tL1)).nachrichten.find((n) => n.id === "n-z6");
pruef("Z6 Zustellwege und -status vom Client nicht gespeichert", z6 && z6.wege === undefined && z6.zugestellt === undefined);
const lang = await schreibe(tP1, (m) => { m.nachrichten.unshift(mitteilung("n-lang", "l1", { titel: "x".repeat(121) })); });
pruef("E3 Titel über 120 Zeichen: abgewiesen", lang.status === 403, `Status ${lang.status}`);

/* Z7 */
const mP = await betriebVon(tP1);
const a2 = mP.personen.find((p) => p.id === "a2"), l1 = mP.personen.find((p) => p.id === "l1");
pruef("Z7 Planung: keine Zustelleinstellungen und Push-Anmeldung fremder Personen", a2.zustellung === undefined && l1.pushSchluessel === undefined
  && !JSON.stringify(mP).includes("l1-geheim"));
pruef("Z7 Planung: E-Mail als Kontaktangabe bleibt", a2.email === "a2@x.de");

/* Z8 */
await schreibe(tA1, (m) => {
  const n = m.nachrichten.find((x) => x.id === "n-a1"); n.titel = "umgeschrieben"; n.gelesen = true;
  m.nachrichten.unshift(mitteilung("n-selbst", "a1"));
});
const z8 = (await betriebVon(tL1)).nachrichten;
pruef("Z8 Beschäftigte: Titel bleibt, gelesen kommt an, neue eigene verworfen",
  z8.find((n) => n.id === "n-a1").titel === "T n-a1" && z8.find((n) => n.id === "n-a1").gelesen === true && !z8.some((n) => n.id === "n-selbst"));

/* Tausch */
await schreibe(tA1, (m) => { m.nachrichten.unshift(mitteilung("n-spam", "l1", { art: "tauschAngebot", titel: "frei" })); });
pruef("Tausch: selbst gebautes Tauschangebot an beliebige Person verworfen", !(await betriebVon(tL1)).nachrichten.some((n) => n.id === "n-spam"));
await schreibe(tA1, (m) => { m.anfragen.find((a) => a.id === "t-a2").interessenten.push("a1"); });
const t = (await betriebVon(tL1)).nachrichten.filter((n) => n.art === "tauschAngebot");
pruef("Tausch: Meldung auf offenes Gesuch erzeugt genau eine Servermitteilung an die Person des Gesuchs",
  t.length === 1 && t[0].id === "n-tausch-t-a2-a1" && t[0].personId === "a2", JSON.stringify(t.map((n) => n.id)));

/* Push-Anmeldung */
pruef("Push-Anmeldung: nur https-Endpunkt", (await rufe(tA1, "/zustellung/anmelden", "POST", { anmeldung: { endpoint: "http://intern/" } })).status === 400);
/* WP-30: Der Server sendet nur an Endpunkte der Push-Dienste; im Container (NODE_ENV=production)
   gilt auch „.example“ nicht. Der Endpunkt ist ein erlaubter Hersteller-Host und wird nie angefragt (kein VAPID-Paar). */
pruef("Push-Anmeldung: eigene Person 200", (await rufe(tA1, "/zustellung/anmelden", "POST", { anmeldung: { endpoint: "https://fcm.googleapis.com/fcm/send/pruefung-a1", keys: {} } })).status === 200);
pruef("Push-Anmeldung: interne Ziele und fremde Hosts 400 (kein SSRF)",
  (await Promise.all(["https://127.0.0.1/x", "https://169.254.169.254/latest", "https://fremd.invalid/x"]
    .map((e) => rufe(tA1, "/zustellung/anmelden", "POST", { anmeldung: { endpoint: e, keys: {} } })))).every((r) => r.status === 400));

/* Nachtrag Opus-Review WP-30 (B7): Rollen-Sonde für /zustellung/status und /zustellung/schluessel.
   Zugestellt wurden oben Mitteilungen an l1 (n-zu, n-par, Notruf). Jede Rolle sieht nur die eigenen. */
const fremdFuer = { MA: tA1, BR: tR1, SV: tS1, PL: tP1 };
for (const [rolle, t] of Object.entries(fremdFuer)) {
  const s = await rufe(t, "/zustellung/status", "GET");
  pruef(`B7 /zustellung/status ${rolle}: 200, keine Stati fremder Mitteilungen`, s.status === 200 && Array.isArray(s.stand)
    && !s.stand.some((x) => ["n-zu", "n-par", "n-notruf-nr-a1-l1"].includes(x.nachricht)), `Status ${s.status} ${s.text.slice(0, 200)}`);
}
const sL = await rufe(tL1, "/zustellung/status", "GET");
pruef("B7 /zustellung/status LT: 200, die eigenen Stati, ohne Inhalt und Adresse", sL.status === 200
  && sL.stand.some((x) => x.nachricht === "n-zu") && !sL.text.includes("@x.de") && !sL.text.includes("T n-zu"), `Status ${sL.status}`);
pruef("B7 /zustellung/status ohne Sitzung: 401", (await rufe(null, "/zustellung/status", "GET")).status === 401);
pruef("B7 /zustellung/status Betreiber (keine Person): 400", (await rufe(tBetr, "/zustellung/status", "GET")).status === 400);
pruef("B7 /zustellung/schluessel ohne Sitzung: 401", (await rufe(null, "/zustellung/schluessel", "GET")).status === 401);
const sch = await rufe(tA1, "/zustellung/schluessel", "GET");
/* W60: Seit Befund W1-L2 (a45a5582, 03.12.) nennt die Antwort auch, ob die Mailbestätigung angeboten wird — ein
   Wahrheitswert, im Prüflauf (Schalter aus) false. PUSH-1 nennt dazu, ob die Push-Anmeldung offen ist (Wahrheitswert).
   Weiter nichts darüber hinaus. */
pruef("B7 /zustellung/schluessel mit Sitzung: 200, nur vapid, mail, mailbestaetigung (aus) und pushAnmeldung", sch.status === 200
  && JSON.stringify(Object.keys(JSON.parse(sch.text)).sort()) === JSON.stringify(["mail", "mailbestaetigung", "pushAnmeldung", "vapid"])
  && JSON.parse(sch.text).mailbestaetigung === false && typeof JSON.parse(sch.text).pushAnmeldung === "boolean", sch.text);

const bestanden = ergebnisse.filter((r) => r.ok).length;
console.log(`\n${bestanden} von ${ergebnisse.length} Prüfungen bestanden.`);
if (bestanden !== ergebnisse.length) {
  console.log("Fehlgeschlagen:");
  for (const r of ergebnisse.filter((x) => !x.ok)) console.log(`  - ${r.name} (${r.detail})`);
  process.exit(1);
}
