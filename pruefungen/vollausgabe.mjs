/* ==========================================================================
   VOLLAUSGABE — gegen einen laufenden Server (Commit 1e.4a)

   Der Betreiber richtet einen Raum mit zwei Betrieben ein, mit Kalender-
   und Push-Geheimnissen, Personaldaten, Konditionen und interner Notiz.
   Die Leitung von Betrieb 0 holt die Vollausgabe, legt einen
   Sicherungsschlüssel an und holt sie damit noch einmal. Geprüft wird je
   Umfang, was darin steht — und dass gespeichert nichts verändert ist.

   Aufruf: node pruefungen/serverlauf.mjs vollausgabe
   Schreibt in den Raum "export-probe".
   ========================================================================== */

import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { vollausgabeFreigabeUeberApi } from "./hilfen/vollausgabe-freigabe.mjs";

/* W60: Seit W14 I-4 prüft bestand-anlegen die Lohnarten wie der Editor (vollständiges Objekt mit Quelle); die alte
   Listenform wies der Server mit 422 ab, und der Raum entstand nicht. */
const LOHNARTEN_PRUEF = Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, e]) => [k, { ...e, quelle: "Prüfdaten (synthetisch)" }]));
const BASIS = process.env.CENTRIC_BASIS || "http://localhost:5173";
const GEHEIM = process.env.CENTRIC_ADMIN || "testgeheim";
const HERKUNFT = process.env.CENTRIC_HERKUNFT || "10.0.9.";
const RAUM = "export-probe";

let nr = 0;
async function zugang(rolle, person) {
  nr += 1;
  const a = await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `${HERKUNFT}${nr}` },
    body: JSON.stringify({ verwaltung: GEHEIM, name: `Prüfzugang ${rolle}`, bestand: RAUM, rolle, person, betrieb: 0 }) });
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
const rufe = async (t, pfad, methode = "GET", rumpf) => {
  const a = await fetch(`${BASIS}/api/${pfad}`, { method: methode,
    headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
    body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};

const ergebnisse = [];
const pruef = (name, bedingung, detail) => {
  ergebnisse.push({ name, ok: !!bedingung, detail });
  console.log(`${bedingung ? "  BESTANDEN" : "  FEHLGESCHLAGEN"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, email: `${id}@x.de`,
  kalenderGeheim: `kal-geheim-${id}`, kalenderVerweis: `https://kal/${id}`, pushSchluessel: { endpoint: `push-${id}` },
  zustellung: { planGeaendert: { mail: true } }, iban: `IBAN-${id}`, steuerId: `ST-${id}`, sozialversicherung: `SV-${id}`,
  lohn: 3100, notfallkontakt: `Mutter von ${id}`, emailVorher: `alt-${id}@x.de`, personalnummer: `PN-${id}`,
  neuesGeheimesFeld: "darf-nicht-raus" });
const start = { version: 9, stand: 1, session: null, betreiber: { firma: "CENTRIC", iban: "BETREIBER-IBAN" },
  tarife: [{ id: "t1", preis: 99 }], rechnungen: [{ id: "rg-eigen", mandantId: "export-probe" }],
  mandanten: [{ id: "export-probe", name: "Haus Export", einheiten: [{ id: "e1" }], dienstarten: [{ id: "F", name: "Früh", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    personen: [person("l1", "leitung"), person("a1", "mitarbeiter")],
    abweichungen: { "a1|2026-12-01": "F" }, abwesenheiten: [{ id: "ab", personId: "a1", art: "krank", von: "2026-12-01", bis: "2026-12-01", notiz: "Grippe" }],
    anfragen: [], nachrichten: [], notrufe: [], lohnarten: LOHNARTEN_PRUEF,
    preisgestaltung: { sonder: 10 }, kontakt: "kontakt@kunde.de", anschrift: "Kundenweg 1", ustId: "DE123",
    notiz: "interne Betreibernotiz", raum: "raum-intern", neuesGeheimesFeld: "darf-nicht-raus" },
  { id: "m-zwei", name: "Haus Zwei", einheiten: [{ id: "e1" }], personen: [person("f1", "leitung")] }] };

const tB = await anmelden(await zugang("betreiber", null));
pruef("Raum über den Betreiber eingerichtet", (await rufe(tB, "bestand-anlegen", "POST", { inhalt: start })).status === 200);
const vorher = JSON.stringify((await rufe(tB, "bestand")).bestand);
/* SI-P6: Alle Kundencodes entstehen im Fenster der Ersteinrichtung, bevor sich jemand anmeldet —
   nach der ersten Kundenanmeldung legt der Betreiber für diesen Raum keine neuen Codes mehr an. */
const codeTL = await zugang("leitung", "l1");
const codeTA1 = await zugang("mitarbeiter", "a1");
const tL = await anmelden(codeTL);
/* Seit Commit D1 sieht der Betreiber nur einen Ausschnitt; was sonst
   gespeichert ist, prüfen Leitung und die Person selbst nach. */
const vorherL = JSON.stringify((await rufe(tL, "bestand")).bestand);
const tA1 = await anmelden(codeTA1);

const NIE = ["kal-geheim-", "https://kal/", "push-", "interne Betreibernotiz", "Kundenweg", "DE123", "BETREIBER-IBAN",
  "raum-intern", "darf-nicht-raus", "f1@x.de", "Haus Zwei", "rg-eigen"];
async function ausgabe(name, token, inhalt, hr, qs = "") {
  const v = await rufe(token, qs ? `vollausgabe?${qs}` : "vollausgabe");
  pruef(`${name}: Vollausgabe 200, Umfang ${inhalt}`, v.status === 200 && v.inhalt === inhalt, `Status ${v.status} ${v.fehler || ""}`);
  const text = JSON.stringify(v);
  const lecks = NIE.filter((s) => text.includes(s));
  pruef(`${name}: keine Kalender-/Push-Geheimnisse, keine Betreiberinterna, keine anderen Betriebe, nichts Unbekanntes`,
    lecks.length === 0, lecks.join(", "));
  const a = v.bestand && v.bestand.mandanten[0].personen.find((p) => p.id === "a1");
  const hrDa = ["IBAN-a1", "ST-a1", "SV-a1", "Mutter von a1", "alt-a1@"].filter((s) => text.includes(s));
  pruef(`${name}: Personaldaten ${hr ? "enthalten" : "nicht enthalten"}`, hr ? hrDa.length === 5 : hrDa.length === 0, hrDa.join(", "));
  pruef(`${name}: Planungsdaten, Sammlungen und lohnarten vollständig`, a && a.personalnummer === "PN-a1"
    && v.bestand.mandanten[0].abwesenheiten[0].notiz === "Grippe" && JSON.stringify(v.bestand.mandanten[0].lohnarten) === JSON.stringify(LOHNARTEN_PRUEF)
    && v.bestand.mandanten[0].abweichungen["a1|2026-12-01"] === "F");
}

const ohnePilotRichtlinie = (b) => (b && Array.isArray(b.mandanten)
  ? { ...b, mandanten: b.mandanten.map((m) => { if (!m || typeof m !== "object") return m; const { pilotRichtlinie: _ign, ...rest } = m; return rest; }) }
  : b);

const vLOhne = await rufe(tL, "vollausgabe");
pruef("Leitung: Vollausgabe ohne Betreiberfreigabe abgewiesen (403 BETREIBER_FREIGABE_FEHLT)",
  vLOhne.status === 403 && vLOhne.code === "BETREIBER_FREIGABE_FEHLT", `Status ${vLOhne.status} ${vLOhne.code || ""}`);
const vaL = await vollausgabeFreigabeUeberApi({ basis: BASIS, token: tB, raum: RAUM, mandantId: "export-probe" });
const vorherLNachFreigabe = JSON.stringify((await rufe(tL, "bestand")).bestand);
await ausgabe("Leitung", tL, "leitung", false, vaL.qs);
const sk = await rufe(tL, "sicherungsschluessel", "POST", { tage: 30 });
pruef("Leitung legt einen Sicherungsschlüssel an", sk.status === 200 && !!sk.schluessel, `Status ${sk.status}`);
/* Ohne Angabe von Umfang und Zweck enthält der Schlüssel keine Personaldaten (Nr. 46). Der Umfang mit Personaldaten braucht
   eine frische Zweitfaktor-Bestätigung und ist in sicherungsschluessel-umfang.test.js geprüft. */
await ausgabe("Sicherungsschlüssel", sk.schluessel, "leitung", false);
const nachB = JSON.stringify((await rufe(tB, "bestand")).bestand);
const nachLObj = (await rufe(tL, "bestand")).bestand;
const nachL = JSON.stringify(nachLObj);
const nachLOhnePr = JSON.stringify(ohnePilotRichtlinie(nachLObj));
pruef("Gespeicherter Bestand unverändert (Betreiber und Leitung lesen nach)",
  nachB === vorher && nachL === vorherLNachFreigabe && nachLOhnePr === vorherL,
  `betreiber=${nachB === vorher} leitung=${nachL === vorherLNachFreigabe} ohnePilotRichtlinie=${nachLOhnePr === vorherL}`);
const b = (await rufe(tA1, "bestand")).bestand;
pruef("… das Kalendergeheimnis liegt weiter gespeichert (die Person selbst liest nach)",
  b.mandanten[0].personen.find((p) => p.id === "a1").kalenderGeheim === "kal-geheim-a1");

const bestanden = ergebnisse.filter((r) => r.ok).length;
console.log(`\n${bestanden} von ${ergebnisse.length} Prüfungen bestanden.`);
if (bestanden !== ergebnisse.length) {
  console.log("Fehlgeschlagen:");
  for (const r of ergebnisse.filter((x) => !x.ok)) console.log(`  - ${r.name} (${r.detail})`);
  process.exit(1);
}
