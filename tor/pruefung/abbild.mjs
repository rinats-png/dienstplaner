/* ==========================================================================
   abbild.mjs — Laufzeitprüfung des erzeugten Auslieferungsabbildes (Abnahme des Freigabetors)

   Läuft IM Abnahmecontainer (tor.sh abnahme: Datei nach /tmp des Containers, dort mit node gestartet — nicht über stdin mit
   --input-type, das Fäden des Servers erben und Node dort abweist), nach der anmeldefreien Probe smoke.mjs. Der Container hat kein Netz; geredet wird nur mit dem eigenen Server auf 127.0.0.1.
   Nur erfundene Daten, nur eine flüchtige Ablage. Kein Geheimnis (Zugangscode, Schlüssel, Token) wird ausgegeben.

   Warum: Ein gebautes Abbild kann starten und /gesund melden und trotzdem Wege enthalten, die beim ersten Aufruf
   abstürzen (Beispiel: eine Importhülle ohne src/lib/fachlogik.js — Jahreswechsel und Halbtag des Urlaubskontos
   antworteten mit 500). Quellcode, Build und Tests im Entwicklungsverzeichnis sehen das nicht; nur das Abbild selbst.

   Geprüft (jede Zeile „ok …“ oder „FEHLER …“; Exit 0 nur ohne FEHLER):
     1. Dateien       server.mjs, package.json, dist/index.html, die Wurzelordner server, src, vendor, werkzeug
     2. Importhülle   jedes relative Importziel (import, export … from, import(), new URL(…, import.meta.url)) in server/,
                      src/, vendor/, werkzeug/ und server.mjs ist im Abbild vorhanden; Pakete liegen in node_modules
     3. Laufzeitimporte  jedes Modul unter server/, src/, vendor/ lädt tatsächlich (Faden- und Kindprogramme: Punkt 8)
     4. Start         /gesund 200 mit Stufe; Ablage und Zustand schreibbar (Stufe nicht „kritisch“)
     5. Schalter      die Wege hinter Schaltern (Demo, Registrierung, Selbststart, Kontaktformular, Teilspeicherung,
                      Löschlauf, Einsatzauswertung, Planer-/Hilfsfunktionen) sind in der Vorgabe aus
     6. Anmeldung     falscher Zugangscode, falsches Verwalterkennwort, gefälschtes Token, Betreiber nur mit zweitem Faktor,
                      Rolle begrenzt (Leitung kein Betreiberweg), Raumgrenze, Abmelden macht das Token ungültig
     7. Urlaubskonto  Jahreswechsel, Wiederholung, Aufteilung, Halbtag (200, doppelt 422, ohne Dienst 422), Speicherung und
                      Rechnung im Abbild; Ablage: Anlegen, Lesen, Migration eines älteren Standes
     8. Kind-/Faden   Parser (CSV, XLSX), Schichtprüfung, Planer (Vorschlag, Verbessern) rechnen wirklich
     9. Sicherheitsköpfe der Oberfläche (CSP, HSTS, nosniff, Rahmen, Referrer, Permissions)

   Umgebung (nur für Prüfungen außerhalb des Containers): CENTRIC_ABBILD_WURZEL (Vorgabe /app), CENTRIC_ABBILD_BASIS
   (Vorgabe http://127.0.0.1:3000). Der Container braucht CENTRIC_ADMIN (Verwalterschlüssel, Wegwerfwert).
   Ausgabe zuletzt „ABBILD OK“ oder „ABBILD FEHLGESCHLAGEN (n)“.
   ========================================================================== */

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const WURZEL = path.resolve(process.env.CENTRIC_ABBILD_WURZEL || "/app");
const BASIS = (process.env.CENTRIC_ABBILD_BASIS || "http://127.0.0.1:3000").replace(/\/+$/, "");
const ADMIN = process.env.CENTRIC_ADMIN || "";
const ZEIT = 30_000;
const GESAMTZEIT = 420_000;

let fehler = 0;
const ok = (t) => console.log(`ok      ${t}`);
const schlecht = (t) => { fehler++; console.log(`FEHLER  ${t}`); };
const pruef = (name, bedingung, d = "") => (bedingung ? ok(name) : schlecht(`${name}${d ? `  [${d}]` : ""}`));
const kurz = (e) => String((e && (e.code || e.message)) || e).split("\n")[0].slice(0, 160);
const abschnitt = (t) => console.log(`--      ${t}`);

setTimeout(() => { console.log(`FEHLER  Zeitgrenze (${GESAMTZEIT / 1000} s) überschritten`); console.log("ABBILD FEHLGESCHLAGEN (Zeitgrenze)"); process.exit(3); }, GESAMTZEIT);

/* Der unveränderte fetch: der Vorlauf (Punkt 6) ersetzt globalThis.fetch; Proben „ohne zweiten Faktor“ brauchen das Original. */
const rohFetch = globalThis.fetch;

async function http(f, pfad, { methode = "GET", token, rumpf, kopf = {} } = {}) {
  try {
    const a = await f(BASIS + pfad, {
      method: methode, redirect: "manual", signal: AbortSignal.timeout(ZEIT),
      headers: { ...(rumpf === undefined ? {} : { "content-type": "application/json" }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...kopf },
      body: rumpf === undefined ? undefined : JSON.stringify(rumpf),
    });
    const text = await a.text();
    let d = {};
    try { d = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: a.status, d: d && typeof d === "object" ? d : {}, text: text.slice(0, 120), kopf: a.headers };
  } catch (e) { return { status: 0, d: {}, text: kurz(e), kopf: new Headers() }; }
}
const roh = (pfad, o) => http(rohFetch, pfad, o);
const api = (pfad, o) => http(globalThis.fetch, pfad, o);

/* ---- 1. Dateien --------------------------------------------------------------------------------------------- */
abschnitt("1 Dateien");
for (const d of ["server.mjs", "package.json", "dist/index.html"]) pruef(`Datei ${d}`, existsSync(path.join(WURZEL, d)));
for (const d of ["server", "src", "vendor", "werkzeug", "node_modules"]) {
  let n = 0;
  try { n = statSync(path.join(WURZEL, d)).isDirectory() ? readdirSync(path.join(WURZEL, d)).length : 0; } catch { /* fehlt */ }
  pruef(`Ordner ${d}/ nicht leer`, n > 0);
}

const lauf = (d) => {
  let eintraege;
  try { eintraege = readdirSync(d, { withFileTypes: true }); } catch { return []; }
  return eintraege.flatMap((e) => (e.isDirectory() ? lauf(path.join(d, e.name)) : [path.join(d, e.name)]));
};
const quellen = ["server", "src", "vendor", "werkzeug"].flatMap((d) => lauf(path.join(WURZEL, d))).filter((f) => /\.m?js$/.test(f));
const mitServerMjs = [...quellen, path.join(WURZEL, "server.mjs")].filter((f) => existsSync(f));

/* ---- 2. Importhülle ------------------------------------------------------------------------------------------ */
abschnitt("2 Importhülle (statisch)");
const BAUSTEINE = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const SPEZ = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew\s+URL\(\s*|\brequire\(\s*)(["'`])([^"'`\n]+)\1/g;
let spezifizierer = 0;
const fehlendeZiele = [];
const fehlendePakete = new Set();
for (const datei of mitServerMjs) {
  const zeilen = readFileSync(datei, "utf8").split("\n");
  for (const z of zeilen) {
    const t = z.trimStart();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue;   // Kommentarzeilen
    for (const m of z.matchAll(SPEZ)) {
      const s = m[2];
      if (/[${}]/.test(s)) continue;   // berechnet, nicht statisch auflösbar
      spezifizierer++;
      if (s.startsWith("./") || s.startsWith("../")) {
        if (!existsSync(path.resolve(path.dirname(datei), s))) fehlendeZiele.push(`${path.relative(WURZEL, datei)} → ${s}`);
      } else if (!BAUSTEINE.has(s) && !s.startsWith("node:") && /^[@a-z][\w.-]*(\/[\w.-]+)*$/.test(s) && /\bfrom\b|import|require/.test(z)) {
        const name = s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0];
        if (!existsSync(path.join(WURZEL, "node_modules", name))) fehlendePakete.add(name);
      }
    }
  }
}
pruef(`Importe auflösbar (${spezifizierer} Angaben in ${mitServerMjs.length} Dateien)`, spezifizierer > 0 && fehlendeZiele.length === 0,
  `${fehlendeZiele.length} Ziele fehlen: ${fehlendeZiele.slice(0, 5).join("; ")}`);
pruef("Pakete in node_modules vorhanden", fehlendePakete.size === 0, [...fehlendePakete].slice(0, 5).join(", "));

/* ---- 3. Laufzeitimporte -------------------------------------------------------------------------------------- */
abschnitt("3 Laufzeitimporte");
const FADEN = /(^|[\\/])[\w-]*worker[\w-]*\.mjs$/;   // Fadenprogramme laufen beim Laden los; Punkt 8 rechnet sie wirklich
const zuLaden = ["server", "src", "vendor"].flatMap((d) => lauf(path.join(WURZEL, d))).filter((f) => /\.m?js$/.test(f) && !FADEN.test(f));
let geladen = 0;
const nichtGeladen = [];
for (const f of zuLaden) {
  try { await import(pathToFileURL(f).href); geladen++; } catch (e) { nichtGeladen.push(`${path.relative(WURZEL, f)}: ${kurz(e)}`); }
}
pruef(`Module geladen (${geladen} von ${zuLaden.length})`, zuLaden.length > 100 && nichtGeladen.length === 0,
  nichtGeladen.length ? `${nichtGeladen.length} nicht ladbar: ${nichtGeladen.slice(0, 3).join("; ")}` : `nur ${zuLaden.length} Module gefunden`);
for (const n of nichtGeladen.slice(0, 10)) console.log(`        nicht ladbar: ${n}`);

/* ---- 4. Start ------------------------------------------------------------------------------------------------ */
abschnitt("4 Start und Gesundheit");
const gesund = await roh("/gesund");
pruef(`GET /gesund 200 (Stufe ${typeof gesund.d.status === "string" ? gesund.d.status : "unbekannt"})`, gesund.status === 200 && /^(ok|warnung)$/.test(String(gesund.d.status)), `${gesund.status} ${gesund.text}`);
pruef("Sicherungsschlüssel-/Zustandsordner nutzbar (/gesund nicht kritisch)", gesund.status !== 503);

/* ---- 5. Schalter in der Vorgabe ------------------------------------------------------------------------------ */
abschnitt("5 Schalterstellungen (Vorgabe aus)");
const AUS = [
  ["POST", "/api/demo", {}, "Demozugang"],
  ["POST", "/api/registrierung", { email: "probe@beispiel.invalid" }, "Selbstregistrierung"],
  ["POST", "/starten", {}, "Selbststart"],
  ["POST", "/api/kontakt", {}, "Kontaktformular"],
  ["GET", "/api/einsatzauswertung", undefined, "Einsatzauswertung"],
  ["GET", "/api/altplan-vorschau", undefined, "Altplan-Vorschau"],
  ["GET", "/api/erklaerer", undefined, "Erklärer"],
  ["GET", "/api/gutachten", undefined, "Gutachten"],
  ["POST", "/api/ausfallvorschlag", {}, "Ausfallvorschlag"],
];
for (const [methode, pfad, rumpf, name] of AUS) {
  const r = await roh(pfad, { methode, rumpf });
  pruef(`${name} aus (${methode} ${pfad}: ${r.status})`, r.status === 403 || r.status === 404, r.text);
}
const demos = await roh("/api/demos");
pruef("keine öffentlichen Demozugänge gelistet", demos.status !== 200 || (Array.isArray(demos.d.demos) && demos.d.demos.length === 0), demos.text);

/* ---- 6. Anmeldung -------------------------------------------------------------------------------------------- */
abschnitt("6 Anmeldung und Rechte");
const RAUM = "zzq-lauf-a", RAUM_B = "zzq-lauf-b";
for (const [name, pfad, o, soll] of [
  ["Bestand ohne Sitzung", "/api/bestand", {}, 401],
  ["Bestand mit gefälschtem Token", "/api/bestand", { token: "gefaelscht-" + "0".repeat(40) }, 401],
  ["Schreiben ohne Sitzung", "/api/bestand", { methode: "PUT", rumpf: {} }, 401],
  ["Anmelden mit falschem Zugangscode", "/api/anmelden", { methode: "POST", rumpf: { zugangscode: "FALSCH-ABBILD-0000" } }, 401],
  ["Anmelden ohne Zugangscode", "/api/anmelden", { methode: "POST", rumpf: {} }, 400],
]) {
  const r = await roh(pfad, o);
  pruef(`${name}: ${r.status}`, r.status === soll && !r.d.token, r.text);
}
if (!/^[\x21-\x7e]{8,}$/.test(ADMIN)) schlecht("CENTRIC_ADMIN fehlt im Container: Anmeldung, Urlaubskonto und Ablage nicht prüfbar");
else {
  const falsch = await roh("/einrichten", { methode: "POST", rumpf: { verwaltung: `${ADMIN}-falsch`, name: "WEGWERF Betreiber", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0 } });
  pruef(`Einrichten mit falschem Verwalterschlüssel: ${falsch.status}`, falsch.status === 401 && !falsch.d.zugangscode, falsch.text);

  /* Der Betreiberzugang verlangt in der Auslieferung den zweiten Faktor (ohne Abschalter): ohne Vorlauf kein Token. */
  const ohneFaktor = await roh("/einrichten", { methode: "POST", rumpf: { verwaltung: ADMIN, name: "WEGWERF Betreiber", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0 } });
  pruef(`Einrichten ohne zweiten Faktor wird nicht durchgewunken: ${ohneFaktor.status}`, ohneFaktor.status === 403 && !ohneFaktor.d.zugangscode, ohneFaktor.text);

  try { await import(pathToFileURL(path.join(WURZEL, "werkzeug/betreiber-faktor-vorlauf.mjs")).href); }   // erledigt, was ein Betreiber täte
  catch (err) { schlecht(`Vorlauf für den zweiten Faktor nicht ladbar: ${kurz(err)}`); }
  const e = await api("/einrichten", { methode: "POST", rumpf: { verwaltung: ADMIN, name: "WEGWERF Betreiber", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0 } });
  pruef(`Betreiberzugang angelegt (mit zweitem Faktor): ${e.status}`, e.status === 200 && typeof e.d.zugangscode === "string", e.text);
  const ohneToken = e.d.zugangscode ? await roh("/api/anmelden", { methode: "POST", rumpf: { zugangscode: e.d.zugangscode } }) : { status: 0, d: {}, text: "kein Code" };
  pruef(`Betreiber ohne eingerichteten zweiten Faktor bekommt kein Token: ${ohneToken.status}`, ohneToken.status === 403 && !ohneToken.d.token && ohneToken.d.zweifaktor === "einrichten", ohneToken.text);
  const bt = e.d.zugangscode ? await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: e.d.zugangscode } }) : { status: 0, d: {}, text: "kein Code" };
  pruef(`Betreiber angemeldet (zweiter Faktor eingerichtet und bestätigt): ${bt.status}`, bt.status === 200 && !!bt.d.token, bt.text);

  const person = (id, rolle) => ({ id, vorname: "Probe", nachname: id, rolle, bereich: "e1", status: "aktiv", eintritt: "2020-01-01",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], urlaubsanspruch: 30, urlaubsuebertrag: 0 });

  /* Tage: Jahr und Arbeitstag aus der Uhr, damit die Probe zu jedem Zeitpunkt dasselbe belegt. */
  const berlin = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);
  const heute = berlin(new Date());
  const jahr = Number(heute.slice(0, 4));
  const FEIER = new Set(["01-01", "05-01", "10-03", "11-01", "12-24", "12-25", "12-26", "12-31"]);
  const tagPlus = (n) => { const d = new Date(`${heute}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const wtag = (s) => new Date(`${s}T12:00:00Z`).getUTCDay();   // 0 So … 6 Sa
  let n = 1;
  while (wtag(tagPlus(n)) !== 2 || FEIER.has(tagPlus(n).slice(5))) n++;   // nächster Dienstag ohne feste Feiertage
  const arbeitstag = tagPlus(n);
  const freierTag = tagPlus(n + 4);   // der Samstag danach: kein Dienst vorgesehen
  const tagesjahr = Number(arbeitstag.slice(0, 4));

  const betrieb = (id, name) => ({ id, name, status: "aktiv", einstellungen: {}, einheitLabel: "Bereich", einheiten: [{ id: "e1", name: "B1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    personen: [person("l", "leitung"), { ...person("m1", "mitarbeiter"), arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }] }],
    abweichungen: { [`m1|${arbeitstag}`]: "F" }, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], protokoll: [], abwesenheiten: [] });
  const anlegen = (token, haus) => api("/api/bestand-anlegen", { methode: "POST", token, rumpf: { inhalt: { version: 9, stand: 1, session: null, mandanten: [haus] } } });

  if (!bt.d.token) schlecht("ohne Betreibertoken sind Rechte, Urlaubskonto und Ablage nicht prüfbar");
  else {
    const an = await anlegen(bt.d.token, betrieb(`${RAUM}-m`, "Erfundenes Haus A"));
    pruef(`Probebetrieb angelegt: ${an.status}`, an.status === 200, an.text);
    /* Zweiter Raum für die Raumgrenze. */
    const eB = await api("/einrichten", { methode: "POST", rumpf: { verwaltung: ADMIN, name: "WEGWERF Betreiber B", bestand: RAUM_B, rolle: "betreiber", person: null, betrieb: 0 } });
    const btB = eB.d.zugangscode ? await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: eB.d.zugangscode } }) : { d: {} };
    const anB = btB.d.token ? await anlegen(btB.d.token, betrieb(`${RAUM_B}-m`, "Erfundenes Haus B")) : { status: 0, text: "kein Token" };
    pruef(`zweiter Raum angelegt: ${anB.status}`, anB.status === 200, anB.text);

    const z = await api("/api/zugaenge", { methode: "POST", token: bt.d.token, rumpf: { bestand: RAUM, eintraege: [{ rolle: "leitung", personId: "l", name: "Probe Leitung" }] } });
    pruef(`Zugang der Leitung angelegt: ${z.status}`, z.status === 200 && !!z.d.zugaenge?.[0]?.code, z.text);
    const code = z.d.zugaenge?.[0]?.code;
    const l = code ? await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } }) : { status: 0, d: {}, text: "kein Code" };
    pruef(`Leitung angemeldet: ${l.status}`, l.status === 200 && !!l.d.token, l.text);

    /* Rolle und Raumgrenze */
    if (l.d.token) {
      const neu = await anlegen(l.d.token, betrieb(`${RAUM}-x`, "Fremdanlage"));
      pruef(`Leitung darf keinen Raum anlegen (Betreiberweg): ${neu.status}`, neu.status === 401 || neu.status === 403, neu.text);
      const fremd = await api("/api/zugaenge", { methode: "POST", token: l.d.token, rumpf: { bestand: RAUM_B, eintraege: [{ rolle: "leitung", personId: "l", name: "Fremd" }] } });
      pruef(`Leitung vergibt keine Zugänge in fremdem Raum: ${fremd.status}`, fremd.status >= 400 && !fremd.d.zugaenge, fremd.text);
      const lese = await api("/api/bestand", { token: l.d.token });
      const text = JSON.stringify(lese.d);
      pruef(`Leitung liest nur den eigenen Raum: ${lese.status}`, lese.status === 200 && text.includes(`${RAUM}-m`) && !text.includes(`${RAUM_B}-m`) && !text.includes("Erfundenes Haus B"), lese.text);
      for (const [name, pfad, o] of [["Teilspeicherung", "/api/bestand/teile", { methode: "POST", rumpf: {} }], ["Löschlauf", "/api/loeschlauf", { methode: "POST", rumpf: {} }]]) {
        const r = await api(pfad, { ...o, token: l.d.token });
        pruef(`${name} aus (mit Leitungs-Sitzung: ${r.status})`, r.status === 404, r.text);
      }
      const l2 = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
      if (l2.d.token) {
        const ab = await api("/api/abmelden", { methode: "POST", token: l2.d.token, rumpf: {} });
        const danach = await api("/api/bestand", { token: l2.d.token });
        pruef(`Abmelden macht das Token ungültig: ${ab.status}, danach ${danach.status}`, ab.status === 200 && danach.status === 401, `${ab.text} | ${danach.text}`);
      } else schlecht(`zweite Anmeldung der Leitung scheitert: ${l2.status} ${l2.text}`);

      /* ---- 7. Urlaubskonto ------------------------------------------------------------------------------------ */
      abschnitt("7 Urlaubskonto (Jahreswechsel, Halbtag) und Ablage");
      const uk = (rumpf) => api("/api/urlaubskonto", { methode: "POST", token: l.d.token, rumpf });
      const s = await uk({ aktion: "einstellung", einstellung: { ab: jahr - 1, halbeTage: { grundlage: "Erfundene Vereinbarung zur Probe" } } });
      pruef(`Fristen und halbe Tage eingeschaltet: ${s.status}`, s.status === 200, s.text);
      const j = await uk({ aktion: "jahreswechsel" });
      pruef(`Jahreswechsel: 200, ein Jahresstand je Person (${j.d.ereignisse?.length ?? "?"})`, j.status === 200 && j.d.ereignisse?.length === 2 && j.d.ereignisse.every((x) => x.typ === "jahresstand"), `${j.status} ${j.text}`);
      const j2 = await uk({ aktion: "jahreswechsel" });
      pruef("Jahreswechsel wiederholt: nichts doppelt", j2.status === 200 && j2.d.ereignisse?.length === 0, `${j2.status} ${j2.text}`);
      const af = await uk({ aktion: "ereignis", personId: "m1", ereignis: { typ: "aufteilung", jahr: tagesjahr, tage: { mindest: 20, vertrag: 10 } } });
      pruef(`Aufteilung ${tagesjahr} (10 Tage Mehrurlaub): ${af.status}`, af.status === 200, af.text);
      const ht = (datum) => uk({ aktion: "ereignis", personId: "m1", ereignis: { typ: "halbtag", datum } });
      const h = await ht(arbeitstag);
      pruef(`Halbtag an einem Arbeitstag: ${h.status}`, h.status === 200 && h.d.ereignisse?.[0]?.typ === "halbtag", `${h.status} ${h.text}`);
      const h2 = await ht(arbeitstag);
      pruef(`Halbtag doppelt: ${h2.status}`, h2.status === 422, h2.text);
      const h3 = await ht(freierTag);
      pruef(`Halbtag ohne Dienst: ${h3.status}`, h3.status === 422, h3.text);

      /* Ablage: Speichern und Lesen über die Dateiablage; Konten im gespeicherten Betrieb. */
      const b = await api("/api/bestand", { token: l.d.token });
      const m = (b.d.bestand || b.d).mandanten?.[0];
      const ev = m?.urlaubskonten?.m1?.ereignisse || [];
      pruef("gespeichert und wieder gelesen: Jahresstand und Halbtag im Konto von m1",
        ev.some((x) => x.typ === "jahresstand" && x.jahr === jahr - 1) && ev.some((x) => x.typ === "halbtag" && x.datum === arbeitstag), ev.map((x) => x.typ).join(" "));
      try {
        const F = await import(pathToFileURL(path.join(WURZEL, "src/lib/fachlogik.js")).href);
        const k = F.urlaubskonto(m, m.personen.find((p) => p.id === "m1"), tagesjahr);
        pruef(`gerechnet im Abbild: ${tagesjahr} genommen 0,5`, k.genommen === 0.5, `anspruch ${k.anspruch} genommen ${k.genommen} rest ${k.rest}`);
      } catch (err) { schlecht(`Fachlogik im Abbild nicht ladbar: ${kurz(err)}`); }
    }
  }
}

/* Migration eines älteren Standes (src/migration.js; bei der Anlage ist die Version die aktuelle, ältere Stände
   kommen aus der Ablage und aus Importen). Ohne Server, im Abbild gerechnet. */
try {
  const M = await import(pathToFileURL(path.join(WURZEL, "src/migration.js")).href);
  const alt = M.migriere({ version: M.VERSION - 1, mandanten: [] });
  pruef(`Migration eines Standes Version ${M.VERSION - 1} auf ${M.VERSION}`, alt.ok === true && alt.nach === M.VERSION && Number(alt.bestand?.version) === M.VERSION, alt.grund ? `Grund ${alt.grund}` : "");
  pruef("Migration weist einen neueren Stand ab (nichts überschreiben)", M.migriere({ version: M.VERSION + 1 }).grund === "zuNeu");
} catch (e) { schlecht(`Migration nicht ladbar: ${kurz(e)}`); }

/* ---- 8. Kind- und Fadenprogramme ----------------------------------------------------------------------------- */
abschnitt("8 Kind- und Fadenprogramme");
const laden = (rel) => import(pathToFileURL(path.join(WURZEL, rel)).href);
try {
  const XLSX = await laden("vendor/sheetjs/xlsx.mjs");
  const { parseDatei } = await laden("server/lib/import/parser.mjs");
  const modelle = [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => ["Woche", d, "F"]), ["Woche", 6, "-"], ["Woche", 7, "-"]];
  const mappe = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(mappe, XLSX.utils.aoa_to_sheet(modelle), "Modelle");
  for (const [name, buffer] of [["probe.csv", Buffer.from("Name;Vorname\nProbe;Person\n")], ["probe.xlsx", XLSX.write(mappe, { type: "buffer", bookType: "xlsx" })]]) {
    const r = await parseDatei({ buffer, name });
    pruef(`Parser im Kindprozess: ${name}`, r.ok === true, r.ok ? "" : String(r.code));
  }
  const { schichtPruefungImFaden } = await laden("server/lib/import/schichtpruefung-faden.mjs");
  const d = (id, start, ende) => ({ id, name: id, start, ende, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } });
  const haus = { id: "m1", name: "Erfundenes Haus", status: "aktiv", einheiten: [{ id: "e1", name: "B1", versatz: 0 }], standorte: [],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] }, dienstarten: [d("F", "06:00", "14:00")], qualifikationen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, personen: [], abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] };
  const sp = await schichtPruefungImFaden({ mandant: haus, modellZeilen: modelle, zuordnungZeilen: null, von: "2027-06-07", bis: "2027-06-20" });
  pruef("Schichtprüfung im Faden", sp.ok === true && sp.ergebnis?.ok === true && sp.ergebnis.modelle?.length === 1, sp.ok ? `ergebnis.ok=${sp.ergebnis?.ok}` : String(sp.code));
  const { rechenpoolErzeugen } = await laden("server/lib/planer-rechenpool.mjs");
  const { baueLeerenBetrieb } = await laden("server/lib/leerbetrieb.mjs");
  const YM = "2026-12", heuteP = "2026-11-30", T0 = "2026-11-28T10:00:00.000Z";
  const mp = baueLeerenBetrieb({ name: "Rechenpool-Probe", branche: "pflege", email: "probe@beispiel.invalid", land: "HE", raum: "r-probe" }).mandanten[0];
  mp.personen = Array.from({ length: 12 }, (_, i) => ({ id: `tp-${1000 + i}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: mp.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  mp.dienstarten.forEach((x) => { x.mindest = { mo_do: 1, fr: 1, sa: 1, so: 1 }; });
  mp.einstellungen.kiSteuerung = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
  const pool = rechenpoolErzeugen();
  const besitz = { raum: "r-probe", mandantId: "m1", wer: "p:1" };
  try {
    for (const [art, optionen] of [["vorschlag", { freigabe: true }], ["verbessern", {}]]) {
      const r = pool.einreihen({ art, besitz, bestand: mp, ym: YM, heute: heuteP, optionen });
      const e = r.ok ? await pool.warten(r.auftragId, besitz) : null;
      const innen = art === "vorschlag" ? e?.ergebnis?.planer?.status : e?.ergebnis?.verbessern?.ok;
      pruef(`Planer im Faden: ${art}`, e?.zustand === "fertig" && (art === "vorschlag" ? innen === "ok" : innen === true), e ? `${e.zustand} ${e.code || ""} ${innen}` : String(r.code));
    }
  } finally { await pool.schliessen(); }
} catch (e) { schlecht(`Kind-/Fadenprogramme nicht lauffähig: ${kurz(e)}`); }

/* ---- 9. Sicherheitsköpfe -------------------------------------------------------------------------------------- */
abschnitt("9 Sicherheitsköpfe");
{
  const r = await roh("/");
  const k = (n) => r.kopf.get(n) || "";
  pruef(`GET /: ${r.status}`, r.status === 200);
  for (const [n, f] of [["content-security-policy", (w) => w.length > 0], ["strict-transport-security", (w) => /max-age=\d{7,}/.test(w)],
    ["x-content-type-options", (w) => w.toLowerCase() === "nosniff"], ["x-frame-options", (w) => w.length > 0],
    ["referrer-policy", (w) => w.length > 0], ["permissions-policy", (w) => w.length > 0]]) pruef(`Kopf ${n}`, f(k(n)), `"${k(n)}"`);
  const csp = k("content-security-policy");
  pruef("CSP ohne unsafe-eval und ohne Fremdquellen für Skripte", !/unsafe-eval/.test(csp) && !/script-src[^;]*https?:\/\//.test(csp), csp.slice(0, 120));
  const api401 = await roh("/api/bestand");
  pruef("API-Antworten nicht zwischenspeicherbar", /no-store|no-cache|private/.test(api401.kopf.get("cache-control") || ""), api401.kopf.get("cache-control") || "(kein Kopf)");
}

console.log(fehler ? `ABBILD FEHLGESCHLAGEN (${fehler})` : "ABBILD OK");
process.exit(fehler ? 1 : 0);
