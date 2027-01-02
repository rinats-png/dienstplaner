/* ==========================================================================
   SICHERUNG AUSSER HAUS

   Der Sicherungsschlüssel ist ein Zugang, der außerhalb des Browsers lebt —
   in einem nächtlichen Skript, in einer Umgebungsvariablen, vielleicht in
   einem Git-Verlauf. Er muss deshalb genau eines können und sonst nichts.

   Die schärfste Prüfung hier ist die siebte: Der erste Entwurf ließ den
   Schlüssel schreiben, weil er die Rolle „leitung" trägt und PUT /bestand
   nur nach der Rolle fragt. Ein Schlüssel, der ausdrücklich nur lesen
   sollte, konnte den ganzen Betrieb überschreiben.

   Aufruf:
     node pruefungen/serverlauf.mjs sicherung      # frischer Server mit Wegwerfablage
   ========================================================================== */

import { vollausgabeFreigabeUeberApi } from "./hilfen/vollausgabe-freigabe.mjs";

const BASIS = process.env.CENTRIC_BASIS || "http://localhost:5173";
const HERKUNFT = process.env.CENTRIC_HERKUNFT || "10.2.9.9";
const CODE = process.argv[2] || process.env.CENTRIC_CODE;
let ok = 0, fehl = 0;
const pruef = (t, b, z) => { if (b) { ok++; console.log("  BESTANDEN ", t, z ? "— " + z : ""); }
  else { fehl++; console.log("  FEHLT     ", t, z ? "— " + z : ""); } };

/* SELBSTSTART-1 (Option B): Die öffentliche Anlage (POST /starten) ist ohne freigegebenen Rechtstextstand geschlossen — auch
   im Bild und im Prüfserver ohne Vorlauf. Der Prüfbetrieb entsteht deshalb wie bei den anderen Serverläufen (vollausgabe.mjs):
   Betreibercode über /einrichten (Verwalterschlüssel), Raum über /api/bestand-anlegen, dann der Leitungscode der Leitungsperson. */
/* Der Verwalterschlüssel kommt aus CENTRIC_ADMIN. Die CI ruft diese Prüfung gegen den Container ohne diese Variable auf
   (pruefung.yml, „Sicherung außer Haus“); dessen Schlüssel ist der feste Prüfschlüssel der CI („ci-geheim“, container-neu.sh,
   deploy.yml). Ohne Angabe gilt deshalb dieser — er steht in der CI-Konfiguration und schützt nichts. Der Vorlauf
   (werkzeug/betreiber-faktor-vorlauf.mjs) liest CENTRIC_ADMIN erst beim Aufruf und trägt den Wert für den Nachweis des zweiten Faktors. */
process.env.CENTRIC_ADMIN ||= "ci-geheim";
const ADMIN = process.env.CENTRIC_ADMIN;
const RAUM = "sicherung-probe";
async function zugang(rolle, person) {
  const d = await (await fetch(`${BASIS}/einrichten`, { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": HERKUNFT },
    body: JSON.stringify({ verwaltung: ADMIN, name: "Sicherungsprüfung", bestand: RAUM, rolle, person, betrieb: 0 }) })).json();
  if (!d.zugangscode) { console.error(`Zugang ${rolle} ließ sich nicht anlegen:`, d); process.exit(1); }
  return d.zugangscode;
}
let code = CODE;
let betreiberToken = null;
if (!code) {
  const tb = await (await fetch(`${BASIS}/api/anmelden`, { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": HERKUNFT },
    body: JSON.stringify({ zugangscode: await zugang("betreiber", null) }) })).json();
  if (!tb.token) { console.error("Betreiber-Anmeldung fehlgeschlagen:", tb); process.exit(1); }
  betreiberToken = tb.token;
  const an0 = await fetch(`${BASIS}/api/bestand-anlegen`, { method: "POST",
    headers: { authorization: `Bearer ${tb.token}`, "content-type": "application/json", "x-forwarded-for": HERKUNFT },
    body: JSON.stringify({ bestand: RAUM, inhalt: { version: 5, stand: 1, mandanten: [{ id: "m1", name: "Sicherungsprüfung", branche: "pflege",
      personen: [{ id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", email: "pruefung@example.org" }],
      dienstarten: [], einheiten: [] }] } }) });
  if (an0.status !== 200) { console.error("Raum ließ sich nicht einrichten:", an0.status, await an0.text()); process.exit(1); }
  code = await zugang("leitung", "l1");
}

const an = await (await fetch(`${BASIS}/api/anmelden`, { method: "POST",
  headers: { "content-type": "application/json", 'x-forwarded-for': HERKUNFT },
  body: JSON.stringify({ zugangscode: code }) })).json();
if (!an.token) { console.error("Anmeldung fehlgeschlagen:", an); process.exit(1); }
const kopf = { authorization: `Bearer ${an.token}`, "content-type": "application/json",
  'x-forwarded-for': HERKUNFT };

let vollausgabePfad = "/api/vollausgabe";
if (betreiberToken) {
  const vOhne = await fetch(`${BASIS}/api/vollausgabe`, { headers: kopf });
  const vOhneD = await vOhne.json().catch(() => ({}));
  pruef("Vollausgabe ohne Betreiberfreigabe abgewiesen (403 BETREIBER_FREIGABE_FEHLT)",
    vOhne.status === 403 && vOhneD.code === "BETREIBER_FREIGABE_FEHLT", `Status ${vOhne.status} ${vOhneD.code || ""}`);
  const va = await vollausgabeFreigabeUeberApi({
    basis: BASIS,
    token: betreiberToken,
    raum: RAUM,
    mandantId: "m1",
    headers: { "x-forwarded-for": HERKUNFT },
  });
  vollausgabePfad = `/api/vollausgabe?${va.qs}`;
}
const v = await fetch(`${BASIS}${vollausgabePfad}`, { headers: kopf });
const vd = await v.json();
pruef("Vollausgabe für die Leitung", v.status === 200, `Status ${v.status}`);
pruef("enthält den ganzen Bestand", !!(vd.bestand && vd.bestand.mandanten), `${(vd.bestand?.mandanten||[]).length} Betrieb(e)`);
/* Seit Oktober 2026 Fassung 2: der eigene Betrieb, nicht der ganze Raum. */
pruef("nennt Fassung, Umfang, Raum, Betrieb und Stand", vd.fassung === 2 && vd.umfang === "betrieb"
  && !!vd.raum && !!vd.mandantId && vd.stand !== undefined, `fassung=${vd.fassung} umfang=${vd.umfang}`);
pruef("enthält genau einen Betrieb", (vd.bestand?.mandanten || []).length === 1);
pruef("bietet einen Dateinamen an", /attachment; filename=/.test(v.headers.get("content-disposition") || ""));

const a = await fetch(`${BASIS}/api/sicherungsschluessel`, { method: "POST", headers: kopf,
  body: JSON.stringify({ tage: 30 }) });
const ad = await a.json();
pruef("Schlüssel anlegen", a.status === 200 && !!ad.schluessel, `${ad.tage} Tage`);

const skKopf = { authorization: `Bearer ${ad.schluessel}`, "content-type": "application/json",
  'x-forwarded-for': HERKUNFT };
const v2 = await fetch(`${BASIS}/api/vollausgabe`, { headers: skKopf });
pruef("Schlüssel darf lesen", v2.status === 200, `Status ${v2.status}`);

const w = await fetch(`${BASIS}/api/bestand`, { method: "PUT", headers: skKopf,
  body: JSON.stringify({ bestand: { version: 8, mandanten: [] }, durch: "Angriff" }) });
const wd = await w.json().catch(() => ({}));
pruef("Schlüssel darf nicht schreiben", w.status === 403, `Status ${w.status} — ${wd.fehler || ""}`);

const n = await fetch(`${BASIS}/api/sicherungsschluessel`, { method: "POST", headers: skKopf,
  body: JSON.stringify({ tage: 365 }) });
pruef("Schlüssel darf keine weiteren Schlüssel anlegen", n.status === 403, `Status ${n.status}`);

const l = await (await fetch(`${BASIS}/api/sicherungsschluessel`, { headers: kopf })).json();
pruef("Schlüssel erscheint in der Liste", (l.schluessel || []).length >= 1);
pruef("Liste zeigt nie den Schlüssel selbst",
  !JSON.stringify(l).includes(ad.schluessel));

const d = await fetch(`${BASIS}/api/sicherungsschluessel`, { method: "DELETE", headers: kopf,
  body: JSON.stringify({ kennung: l.schluessel[0].kennung }) });
pruef("Widerruf", d.status === 200);
const v3 = await fetch(`${BASIS}/api/vollausgabe`, { headers: skKopf });
pruef("nach dem Widerruf abgewiesen", v3.status === 401, `Status ${v3.status}`);

console.log(`\n${ok} von ${ok + fehl} Prüfungen bestanden.`);
process.exit(fehl ? 1 : 0);
