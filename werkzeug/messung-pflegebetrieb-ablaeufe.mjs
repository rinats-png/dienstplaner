/* global window, document, sessionStorage, localStorage */
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
// Abläufe der Kundenfähigkeitsmessung (siehe werkzeug/messung-pflegebetrieb.mjs). Je Funktion ein Ablauf, der Zeiten notiert und
// unerwartete Antworten als Befund meldet.
export async function alle(c) {
  const { anfrage, notieren, erwartet, tok, laeuft } = c;
  if (laeuft("laden")) {
    console.log("\n== Laden je Rolle (GET /api/bestand) ==");
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat"]) {
      const l = [];
      for (let i = 0; i < 5; i++) l.push(await anfrage("/api/bestand", { token: tok(rolle) }));
      erwartet(`laden ${rolle}`, l, 200);
      notieren(`laden ${rolle}`, l, { parseMs: c.rund(c.perz(l.map((r) => r.parseMs), 0.5)) });
    }
    const l = [];
    for (const t of c.maTokens.slice(0, 5)) l.push(await anfrage("/api/bestand", { token: t.token }));
    erwartet("laden mitarbeiter", l, 200);
    notieren("laden mitarbeiter", l);
  }
  if (laeuft("lesen")) await lesenParallel(c);
  if (laeuft("stempeln")) await stempeln(c);
  if (laeuft("ausfall")) await ausfall(c);
  if (laeuft("schreiben")) await schreiben(c);
  if (laeuft("abschluss")) await abschluss(c);
  if (laeuft("berichte")) { await berichte(c); await trennung(c); }
  if (laeuft("planer")) await planer(c);
  if (laeuft("browser")) await browser(c);
}

const kurz = (x, n = 300) => JSON.stringify(x === undefined ? null : x).slice(0, n);
const heuteTag = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

/** Alle Beschäftigten öffnen die App gleichzeitig (Schichtbeginn): Antwortzeiten und Statuscodes bei 60 und bei allen Sitzungen zugleich. */
async function lesenParallel(c) {
  console.log("\n== Gleichzeitiges Laden (Beschäftigte) ==");
  for (const n of [20, 60, c.maTokens.length]) {
    const t0 = performance.now();
    const l = await Promise.all(c.maTokens.slice(0, n).map((t) => c.anfrage("/api/bestand", { token: t.token })));
    const dauer = Math.round(performance.now() - t0);
    c.notieren(`laden ${n} Beschäftigte zugleich`, l, { gesamtMs: dauer, rss: (await c.rss()).hwmMB });
    const nicht = l.filter((r) => r.status !== 200 && r.status !== 429 && r.status !== 503);
    if (nicht.length) c.befund(`laden ${n} zugleich: unerwartet ${kurz(nicht[0].status)}`);
  }
  /* Alle Rollen zugleich mit Planung: Leitung, Planung, Betriebsrat, Schichtverantwortung. */
  const l = await Promise.all(["leitung", "planer", "betriebsrat", "subplaner"].map((r) => c.anfrage("/api/bestand", { token: c.tok(r) })));
  c.notieren("laden Leitung/Planung/BR/SV zugleich", l);
}

/** Schichtwechsel: alle am heutigen Tag im Frühdienst Eingeteilten stempeln zugleich ein; später aus. */
async function stempeln(c) {
  console.log("\n== Stempeln (Schichtwechsel) ==");
  const heute = heuteTag();
  const { m } = await c.holeMandant(c.tok("leitung"));
  const plan = (pid) => m.abweichungen[`${pid}|${heute}`];
  const fruehe = c.maTokens.filter((t) => plan(t.person) === "F");
  console.log(`  ${fruehe.length} Beschäftigte im Frühdienst am ${heute}`);
  const ziel = fruehe.slice(0, Number(c.wert("--stempel", 60)));
  for (const art of ["start", "ende"]) {
    const t0 = performance.now();
    const l = await Promise.all(ziel.map((t) => c.anfrage("/api/stempeln", { methode: "POST", token: t.token, rumpf: { art, clientEventId: randomUUID() } })));
    const gesamt = Math.round(performance.now() - t0);
    c.notieren(`stempeln ${art} ${ziel.length} zugleich`, l, { gesamtMs: gesamt });
    const bad = l.filter((r) => r.status !== 200);
    if (bad.length) c.befund(`stempeln ${art}: ${bad.length} von ${l.length} nicht 200 (${[...new Set(bad.map((r) => r.status + " " + kurz(r.daten && (r.daten.code || r.daten.fehler), 80)))].join("; ")})`);
    if (art === "start" && l[0].status === 200) console.log("  Antwort Stempel:", kurz(l[0].daten, 260));
  }
  /* Einzelstempel während Planung: Lese-/Schreibzeit einer Beschäftigten ohne Last */
  const e = c.maTokens.find((t) => plan(t.person) === "S");
  if (e) { const r = await c.anfrage("/api/stempeln", { methode: "POST", token: e.token, rumpf: { art: "start", clientEventId: randomUUID() } }); c.notieren("stempeln einzeln (Spätdienst)", r); c.erwartet("stempeln einzeln", r, 200); }
  /* Nach dem Lauf: wurden alle gespeichert? */
  const { m: m2 } = await c.holeMandant(c.tok("leitung"));
  const fehlen = ziel.filter((t) => { const st = m2.einstempeln[`${t.person}|${heute}`]; return !(st && st.ende); });
  console.log(`  gespeichert mit Ende: ${ziel.length - fehlen.length} von ${ziel.length}`);
  if (fehlen.length) c.befund(`stempeln: ${fehlen.length} Stempelpaare fehlen im Bestand`);
}

/** Ausfall: Krankmeldung (Beschäftigte), vorläufig (Schichtverantwortung), endgültig (Planung), Ersatzvorschlag, Einsatzanfrage. */
async function ausfall(c) {
  console.log("\n== Ausfall melden und Ersatz vorschlagen ==");
  const heute = heuteTag();
  const morgen = new Date(Date.parse(heute + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  const { m } = await c.holeMandant(c.tok("leitung"));
  /* Eine Person der Einheit WB1 (Zuständigkeit von SVA001), die morgen Dienst hat. */
  const kranke = c.M.personen.filter((p) => p.rolle === "mitarbeiter" && p.zugehoerigkeit[0].einheitId === "WB1" && m.abweichungen[`${p.id}|${morgen}`]).slice(0, 4);
  const p0 = kranke[0];
  const tp = c.maTokens.find((t) => t.person === p0.id);
  const mel = await c.anfrage("/api/krankmeldung", { methode: "POST", token: tp.token, rumpf: { aktion: "melden", von: morgen, bis: morgen } });
  c.notieren("krankmeldung melden (Beschäftigte)", mel); c.erwartet("krankmeldung melden", mel, 200);
  const id = mel.daten && mel.daten.fall && mel.daten.fall.id;
  if (id) {
    const v = await c.anfrage("/api/krankmeldung", { methode: "POST", token: c.tok("subplaner"), rumpf: { aktion: "vorlaeufig", id } });
    c.notieren("krankmeldung vorläufig (Schichtverantwortung)", v); c.erwartet("krankmeldung vorläufig", v, 200);
    const av = await c.anfrage("/api/ausfallvorschlag", { methode: "POST", token: c.tok("planer"), rumpf: { ausfaelle: [{ personId: p0.id, von: morgen }] } });
    c.notieren("ausfallvorschlag (1 Person, 1 Tag)", av); c.erwartet("ausfallvorschlag", av, 200);
    console.log("  Ausfallvorschlag:", kurz(av.daten, 700));
    const e = await c.anfrage("/api/krankmeldung", { methode: "POST", token: c.tok("planer"), rumpf: { aktion: "endgueltig", id } });
    c.notieren("krankmeldung endgültig (Planung)", e); c.erwartet("krankmeldung endgültig", e, 200);
  }
  /* Grippewelle: drei weitere Meldungen zugleich + Ausfallvorschlag für fünf Personen mit mehreren Tagen. */
  const w = await Promise.all(kranke.slice(1).map((p) => c.anfrage("/api/krankmeldung", { methode: "POST", token: c.maTokens.find((t) => t.person === p.id).token,
    rumpf: { aktion: "melden", von: morgen, bis: new Date(Date.parse(morgen + "T00:00:00Z") + 2 * 86400000).toISOString().slice(0, 10) } })));
  c.notieren("krankmeldung 3 zugleich", w); c.erwartet("krankmeldung zugleich", w, 200);
  const personen5 = c.M.personen.filter((p) => p.rolle === "mitarbeiter" && m.abweichungen[`${p.id}|${morgen}`] === "N").slice(0, 5).map((p) => ({ personId: p.id, von: morgen, bis: new Date(Date.parse(morgen + "T00:00:00Z") + 2 * 86400000).toISOString().slice(0, 10) }));
  const a5 = await c.anfrage("/api/ausfallvorschlag", { methode: "POST", token: c.tok("planer"), rumpf: { ausfaelle: personen5 } });
  c.notieren("ausfallvorschlag (5 Nachtdienste, 3 Tage)", a5); c.erwartet("ausfallvorschlag 5", a5, 200);
  /* Grippewelle in einem Aufruf: 15 Ausfälle über je 5 Tage = 75 Personentage mit gemeinsamem Bestand (kein Ersatz doppelt am selben Tag). */
  const welle = c.M.personen.filter((p) => p.rolle === "mitarbeiter" && m.abweichungen[`${p.id}|${morgen}`]).slice(0, 15)
    .map((p) => ({ personId: p.id, von: morgen, bis: new Date(Date.parse(morgen + "T00:00:00Z") + 4 * 86400000).toISOString().slice(0, 10) }));
  const a15 = await c.anfrage("/api/ausfallvorschlag", { methode: "POST", token: c.tok("planer"), rumpf: { ausfaelle: welle } });
  c.notieren("ausfallvorschlag (Grippewelle: 15 Ausfälle, je 5 Tage)", a15); c.erwartet("ausfallvorschlag 15x5", a15, 200);
  const er = (a15.daten && a15.daten.ergebnisse) || [];
  const vm = er.flatMap((x) => [...(x.direkt || []).filter((k) => k.vorgemerkt).map((k) => `${k.personId}|${x.datum}`),
    ...(x.wege || []).filter((w) => w.vorgemerkt).flatMap((w) => w.schritte.map((k) => `${k.personId}|${x.datum}`))]);
  console.log(`  Grippewelle: ${er.length} Einträge, ${er.filter((x) => x.status === "ok").length} gerechnet, ${vm.length} vorgemerkt, ${vm.length - new Set(vm).size} doppelt`);
  if (er.length !== 75 || vm.length !== new Set(vm).size) c.erwartet("ausfallvorschlag 15x5 Inhalt (75 Einträge, keine Doppelvergabe)", { status: 0 }, 200);
}

/** Schreibt wie die Oberfläche über den Teilweg: lesen, ändern, POST /api/bestand/teile; bei 409 neu lesen und noch einmal (bis `max`). */
async function teilSchreiben(c, token, aendern, max = 6) {
  const t0 = performance.now(); let versuche = 0, letzte = null;
  for (; versuche < max;) {
    versuche++;
    const g = await c.anfrage("/api/bestand", { token });
    if (g.status !== 200 || !g.daten || !g.daten.bestand) { letzte = g; if (g.status === 503 || g.status === 429) { await warte(((Number(g.kopf && g.kopf["retry-after"]) || 1)) * 1000); continue; } break; }
    const m = g.daten.bestand.mandanten[0], tv = g.daten.teile;
    const rumpf = { format: 1, epoche: tv.epoche, anfrage: randomUUID().replace(/-/g, ""), ...aendern(m, tv.versionen) };
    letzte = await c.anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });
    if (letzte.status !== 409 && letzte.status !== 503 && letzte.status !== 429) break;
    await warte(100 + Math.random() * 300);
  }
  return { ...(letzte || {}), ms: performance.now() - t0, versuche };
}
const tagZahl = (t, n) => new Date(Date.parse(t + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

async function schreiben(c) {
  console.log("\n== Schreiben (Teilweg, Konflikte) ==");
  const ym = c.sb.planMonat, tage = c.monatsTage(ym), vorlauf = tagZahl(heuteTag(), 20);
  /* 1. Urlaubsanträge von 40 Beschäftigten zugleich (alle ändern dasselbe Kernfeld `anfragen`). */
  const ma = c.maTokens.slice(0, 40);
  const antrag = (pid, nr) => (m, v) => ({ kern: { anfragen: { basis: v["kern:anfragen"], wert: [{ id: `r-${pid}-${nr}`, personId: pid, status: "offen", erstellt: "17.12.2026, 10:00:00",
    antwort: "", typ: "abwesenheit", art: "urlaub", von: tagZahl(vorlauf, nr), bis: tagZahl(vorlauf, nr + 4), notiz: "" }, ...(m.anfragen || [])] } } });
  const t0 = performance.now();
  const l = await Promise.all(ma.map((t, i) => teilSchreiben(c, t.token, antrag(t.person, i), 10)));
  const gesamt = Math.round(performance.now() - t0);
  c.notieren("Urlaubsantrag 40 Beschäftigte zugleich (Teilweg)", l, { gesamtMs: gesamt, versucheSumme: l.reduce((a, r) => a + r.versuche, 0), versucheMax: Math.max(...l.map((r) => r.versuche)) });
  const schlecht = l.filter((r) => r.status !== 200);
  if (schlecht.length) c.befund(`Urlaubsanträge: ${schlecht.length} von ${l.length} nicht gespeichert (${[...new Set(schlecht.map((r) => r.status + " " + kurz(r.daten && (r.daten.code || r.daten.fehler), 100)))].join("; ")})`);
  const { m: nach } = await c.holeMandant(c.tok("leitung"));
  const da = ma.filter((t, i) => (nach.anfragen || []).some((a) => a.id === `r-${t.person}-${i}`)).length;
  console.log(`  Anträge im Bestand: ${da} von ${ma.length}`);
  if (da !== ma.length) c.befund(`Urlaubsanträge: nur ${da} von ${ma.length} stehen im Bestand (verlorene Schreibvorgänge)`);
  /* 2. Einzelner Antrag ohne Last und Tauschgesuch. */
  const solo = await teilSchreiben(c, c.maTokens[60].token, (m, v) => ({ kern: { anfragen: { basis: v["kern:anfragen"], wert: [{ id: "r-tausch-1", personId: c.maTokens[60].person, typ: "tausch", status: "offen", partnerId: null,
    interessenten: [], von: heuteTag(), bis: heuteTag(), text: "", erstellt: "17.12.2026, 10:00:00", dienstId: "S" }, ...(m.anfragen || [])] } } }));
  c.notieren("Tauschgesuch einzeln (Teilweg)", solo); c.erwartet("Tauschgesuch", solo, 200);
  /* 3. Planung: 150 Zellen einer Woche in einem Teil-PUT, dann fünf Planende zugleich je 30 Zellen in verschiedenen Wochen. */
  const person = (i) => c.M.personen.filter((p) => p.imSchichtdienst !== false)[i].id;
  const zellen = (von, n, dienst) => Array.from({ length: n }, (_, k) => ({ feld: "abweichungen", k: `${person(10 + (k % 50))}|${tage[von + Math.floor(k / 50)]}`, alt: null, neu: dienst }));
  const z150 = await teilSchreiben(c, c.tok("planer"), (m, v) => ({ zellen: zellen(10, 150, "F").filter((z) => m.abweichungen[z.k] === undefined) }));
  c.notieren("Plan: 150 Zellen in einem Teil-PUT", z150); c.erwartet("150 Zellen", z150, 200);
  const fuenf = await Promise.all([c.tok("leitung"), c.tok("planer"), c.tok("planer"), c.tok("leitung"), c.tok("planer")].map((t, i) =>
    teilSchreiben(c, t, () => ({ zellen: Array.from({ length: 25 }, (_, k) => ({ feld: "abweichungen", k: `${person(70 + i * 10 + (k % 10))}|${tage[14 + 3 * i + Math.floor(k / 10)]}`, alt: null, neu: "S" })) }), 8)));
  c.notieren("Plan: 5 Planende zugleich je ≤25 Zellen", fuenf, { versucheMax: Math.max(...fuenf.map((r) => r.versuche)) });
  const sch5 = fuenf.filter((r) => r.status !== 200 && r.status !== 422);
  if (sch5.length) c.befund(`Plan 5 zugleich: ${sch5.length} nicht gespeichert (${kurz(sch5[0].daten, 200)})`);
  /* 4. Voll-PUT der Leitung (Stammdatenänderung): Zeit und Rumpf. */
  const g = await c.anfrage("/api/bestand", { token: c.tok("leitung") });
  const b = JSON.parse(JSON.stringify(g.daten.bestand));
  b.mandanten[0].notiz = "Messung";
  const put = await c.anfrage("/api/bestand", { methode: "PUT", token: c.tok("leitung"), rumpf: { bestand: b, etag: g.daten.etag } });
  c.notieren("Voll-PUT Leitung (2,5 MB Rumpf)", put, { rumpfKB: Math.round(JSON.stringify({ bestand: b }).length / 1024) });
  console.log("  Voll-PUT:", put.status, kurz(put.daten && (put.daten.fehler || put.daten.code), 200));
}
async function abschluss(c) {
  console.log("\n== Monatsabschluss, Lohnexport, Zeitkonten ==");
  const vm = c.sb.monate[c.sb.monate.length - 2];      // letzter abgeschlossener Monat vor dem laufenden
  const lt = c.tok("leitung");
  /* Zeitkonten-Übersicht und CSV: Rechenzeit der Ansicht (Knotenprozess, die Oberfläche rechnet dieselben Funktionen im Browser). */
  const { m } = await c.holeMandant(lt);
  const zk = await import(new URL("../src/lib/zeitkonten.js", import.meta.url).href);
  const sitz = { session: { rolle: "leitung", mandantId: m.id }, rolle: "leitung", person: m.personen.find((p) => p.id === "LEI001"), mandant: m, mandanten: [m] };
  for (const ym of [vm, c.sb.monate[c.sb.monate.length - 1]]) {
    const l = [];
    let zeilen = [];
    for (let i = 0; i < 3; i++) { const t0 = performance.now(); zeilen = zk.zeitkontenZeilen(sitz, m, ym); l.push({ ms: performance.now() - t0, status: 200 }); }
    const t1 = performance.now(); const csv = zk.zeitkontenCSV(zeilen, ym, zk.grenzeVon(m)); const csvMs = performance.now() - t1;
    c.notieren(`Zeitkonten-Übersicht ${ym} (Rechnung, ${zeilen.length} Zeilen)`, l, { csvMs: c.rund(csvMs), csvKB: Math.round(csv.length / 1024) });
    const mitKonto = zeilen.filter((z) => z.konto !== null).length;
    console.log(`  Konten gerechnet: ${mitKonto} von ${zeilen.length}; Beispiel: ${kurz(zeilen[3], 280)}`);
    if (zeilen.length < 150) c.befund(`Zeitkonten ${ym}: nur ${zeilen.length} Zeilen bei ${m.personen.length} Personen`);
    const v0 = performance.now(); const v = zk.kontoVerlaufZeilen(m, m.personen[10], ym, 12); c.ergebnis.push({ name: `Kontoverlauf 12 Monate einer Person ${ym}`, ms: c.rund(performance.now() - v0), zeilen: v.length });
  }
  /* Monatsabschluss und Lohnexport (Leitung, frische Sitzung). */
  for (const mo of c.sb.monate.slice(0, -2)) { const x = await c.anfrage("/api/monatsabschluss", { methode: "POST", token: lt, rumpf: { aktion: "abschliessen", monat: mo } }); c.notieren(`Monatsabschluss ${mo} (abschliessen)`, x); c.erwartet(`abschluss ${mo}`, x, 200); }
  const ab = await c.anfrage("/api/monatsabschluss", { methode: "POST", token: lt, rumpf: { aktion: "abschliessen", monat: vm } });
  c.notieren(`Monatsabschluss ${vm} (abschliessen)`, ab); console.log("  ", ab.status, kurz(ab.daten, 400));
  /* Lohnausgabe erzeugen (Oberfläche rechnet in fachlogik.js), dann bestätigen (Server rechnet die Zeilen neu). */
  const fl = await import(new URL("../src/lib/fachlogik.js", import.meta.url).href);
  const { m: m2 } = await c.holeMandant(lt);
  let t0 = performance.now(); const csv = fl.datevCSV(m2, vm, {}); const csvMs = performance.now() - t0;
  t0 = performance.now(); const saetze = fl.datevSaetze(m2, vm, {}); const saetzeMs = performance.now() - t0;
  t0 = performance.now(); const stand = fl.lohnexportStand(m2, vm); const standMs = performance.now() - t0;
  c.ergebnis.push({ name: "Lohnausgabe erzeugen (Client-Rechnung)", csvMs: c.rund(csvMs), saetzeMs: c.rund(saetzeMs), standMs: c.rund(standMs), saetze: saetze.length, csvKB: Math.round(String(csv).length / 1024) });
  console.log(`  Lohnausgabe ${vm}: ${saetze.length} Sätze, ${Math.round(String(csv).length / 1024)} KB, datevCSV ${c.rund(csvMs)} ms, datevSaetze ${c.rund(saetzeMs)} ms, Stand ${c.rund(standMs)} ms`);
  if (!saetze.length) c.befund("Lohnausgabe: keine Sätze trotz Ist-Zeiten (Lohnarten nicht eingerichtet?)");
  const lx = await c.anfrage("/api/monatsabschluss", { methode: "POST", token: lt, rumpf: { aktion: "lohnexport", ...stand, monat: vm } });
  c.notieren(`Lohnexport bestätigen ${vm}`, lx); console.log("  ", lx.status, kurz(lx.daten, 500));
  const wo = await c.anfrage("/api/monatsabschluss", { methode: "POST", token: lt, rumpf: { aktion: "wiederoeffnen", monat: vm, grund: "Messung: Wiederöffnen vor Lohnexport" } });
  c.notieren(`Monat ${vm} wieder öffnen (nach Lohnexport)`, wo); console.log("  ", wo.status, kurz(wo.daten, 300));
}
/** Was eine Rolle in der Antwort sieht: Zahl fremder Personen mit Stamm-, Zeit- und Abwesenheitsdaten. */
function sichtZaehlen(m, ich) {
  const fremd = (m.personen || []).filter((p) => p.id !== ich);
  const mit = (f) => fremd.filter((p) => p[f] !== undefined && p[f] !== null && p[f] !== "" && !(Array.isArray(p[f]) && !p[f].length)).length;
  const schluesselFremd = (t) => Object.keys(t || {}).filter((k) => !k.startsWith(`${ich}|`)).length;
  return { personenSichtbar: (m.personen || []).length, fremdMitGeburtstag: mit("geburtstag"), fremdMitEmail: mit("email"), fremdMitWochenstunden: mit("wochenstunden"), fremdMitNachweisen: mit("qualNachweise"),
    erfassungFremd: schluesselFremd(m.erfassung), einstempelnFremd: schluesselFremd(m.einstempeln), einteilungen: Object.keys(m.abweichungen || {}).length,
    abwesenheitenFremd: (m.abwesenheiten || []).filter((a) => a.personId !== ich).length, abwesenheitenFremdMitArt: (m.abwesenheiten || []).filter((a) => a.personId !== ich && a.art && a.art !== "abwesend").length,
    anfragenFremd: (m.anfragen || []).filter((a) => a.personId !== ich).length, krankmeldungen: (m.krankmeldungen || []).length, protokoll: (m.protokoll || []).length, nachrichten: (m.nachrichten || []).length };
}

async function berichte(c) {
  console.log("\n== Berichte, Exporte, Rollen, Mandantentrennung ==");
  /* Sicht je Rolle */
  for (const [rolle, ich] of [["mitarbeiter", c.maTokens[5].person], ["subplaner", "SVA001"], ["betriebsrat", "BRA001"], ["planer", "PLA001"], ["leitung", "LEI001"]]) {
    const token = rolle === "mitarbeiter" ? c.maTokens[5].token : c.tok(rolle);
    const { r, m } = await c.holeMandant(token);
    console.log(`  Sicht ${rolle}: ${kurz(sichtZaehlen(m, ich), 600)}  ${Math.round(r.bytes / 1024)} KB`);
    if (rolle === "mitarbeiter" || rolle === "betriebsrat") {
      const arten = {}; for (const a of m.abwesenheiten) if (a.personId !== ich) arten[a.art] = (arten[a.art] || 0) + 1;
      const fp = m.personen.find((p) => p.id !== ich);
      console.log(`    Arten fremder Abwesenheiten: ${kurz(arten)}  Felder einer fremden Person: ${Object.keys(fp).join(",")}`);
      console.log(`    fremde Person: ${kurz({ wochenstunden: fp.wochenstunden, qualNachweise: fp.qualNachweise, qualifikationen: fp.qualifikationen, funktion: fp.funktion, einschraenkungen: fp.einschraenkungen, teilzeit: fp.teilzeit }, 500)}`);
    }
  }
  /* Exporte und Auswertungen (Server) */
  const wege = [["vollausgabe (Leitung)", "/api/vollausgabe", "leitung"], ["auskunft (Beschäftigte)", "/api/auskunft", "ma"], ["br-auswertung (Betriebsrat)", "/api/br-auswertung", "betriebsrat"],
    ["planhistorie (Planung)", "/api/planhistorie", "planer"], ["planaenderungen (Beschäftigte)", "/api/planaenderungen", "ma"], ["einsatzauswertung (Leitung)", "/api/einsatzauswertung", "leitung"],
    ["leitstand-hinweise (Planung)", "/api/leitstand-hinweise", "planer"], ["klaerungsbericht (Leitung)", "/api/klaerungsbericht?monat=2026-11", "leitung"], ["zugaenge-uebersicht (Leitung)", "/api/zugaenge-uebersicht", "leitung"]];
  for (const [name, pfad, rolle] of wege) {
    const token = rolle === "ma" ? c.maTokens[5].token : c.tok(rolle);
    const methode = ["/api/leitstand-hinweise"].includes(pfad) ? "POST" : "GET";
    const r = await c.anfrage(pfad, { methode, token, rumpf: methode === "POST" ? {} : undefined });
    c.notieren(name, r); if (![200, 404, 405, 409].includes(r.status)) c.befund(`${name}: Status ${r.status} ${kurz(r.daten, 200)}`);
  }
}

/** Mandantentrennung: ein zweiter, kleiner Betrieb im selben Server; Zugriffe über Betriebsgrenzen müssen scheitern. */
export async function trennung(c) {
  console.log("\n== Mandantentrennung ==");
  const { bestandSchreiben } = await import(new URL("../server/lib/bestand.mjs", import.meta.url).href);
  const { sitzungAnlegen } = await import(new URL("../server/lib/sitzungen.mjs", import.meta.url).href);
  const { getStore } = await import(new URL("../server/lib/ablage.mjs", import.meta.url).href);
  const { pflegebetriebBauen } = await import(new URL("./pflegebetrieb-synthetisch.mjs", import.meta.url).href);
  const b = pflegebetriebBauen({ n: 50, raum: "pflege-b" });
  b.mandant.name = "Fremdbetrieb B (synthetisch)";
  await bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), "pflege-b", b.bestand, { durch: "Messung" });
  const tb = (await sitzungAnlegen({ bestand: "pflege-b", name: "B Leitung", rolle: "leitung", person: "LEI001", betrieb: 0, mandantId: b.mandant.id, einheit: null }, 3600 * 1000)).token;
  const rb = await c.anfrage("/api/bestand", { token: tb });
  const mb = rb.daten.bestand.mandanten;
  const nA = (JSON.stringify(rb.daten).match(/Testwiese|MIT0[0-9]{2}/g) || []).length;
  console.log(`  B-Leitung sieht ${mb.length} Betrieb(e), ${mb[0].personen.length} Personen, Name ${mb[0].name}`);
  if (mb.length !== 1 || mb[0].personen.length !== 50) c.befund("Trennung: B-Leitung sieht nicht genau den eigenen Betrieb");
  /* Eine Sitzung des Betriebs A kann nur Raum A erreichen: Kennungen aus B (Personen-IDs gleich benannt!) wirken nur im eigenen Raum. */
  const ra = await c.anfrage("/api/bestand", { token: c.tok("leitung") });
  if (ra.daten.bestand.mandanten.some((m) => m.id !== c.M.id)) c.befund("Trennung: A-Leitung sieht einen fremden Betrieb");
  /* B schreibt den Mandanten von A (Kennung) in den eigenen Raum: abgewiesen? */
  const gb = JSON.parse(JSON.stringify(rb.daten.bestand));
  gb.mandanten[0].id = c.M.id;
  const put = await c.anfrage("/api/bestand", { methode: "PUT", token: tb, rumpf: { bestand: gb, etag: rb.daten.etag } });
  console.log(`  B schreibt Mandant mit Kennung von A: ${put.status} ${kurz(put.daten && (put.daten.code || put.daten.fehler), 160)}`);
  if (put.status === 200) c.befund("Trennung: B konnte die Betriebskennung von A in den eigenen Raum schreiben");
  /* Teilweg mit fremder Epoche */
  const ga = await c.anfrage("/api/bestand", { token: c.tok("leitung") });
  const tw = await c.anfrage("/api/bestand/teile", { methode: "POST", token: tb, rumpf: { format: 1, epoche: ga.daten.teile.epoche, zellen: [{ feld: "abweichungen", k: "LEI001|2026-12-20", alt: null, neu: "F" }] } });
  console.log(`  B mit Epoche von A: ${tw.status} ${kurz(tw.daten && (tw.daten.code || tw.daten.fehler), 160)}`);
  if (tw.status === 200) c.befund("Trennung: Teil-PUT mit fremder Epoche angenommen");
  /* Beschäftigte von A liest keinen Fremdbetrieb, kann fremde Zellen nicht schreiben */
  const fremdZelle = await c.anfrage("/api/bestand/teile", { methode: "POST", token: c.maTokens[0].token, rumpf: { format: 1, epoche: ga.daten.teile.epoche, zellen: [{ feld: "abweichungen", k: `${c.maTokens[1].person}|2027-01-20`, alt: null, neu: "F" }] } });
  console.log(`  Beschäftigte schreibt Zelle einer Kollegin: ${fremdZelle.status}`);
  if (fremdZelle.status === 200) c.befund("Rollen: Beschäftigte konnte eine Zelle einer anderen Person schreiben");
  const planBR = await c.anfrage("/api/bestand/teile", { methode: "POST", token: c.tok("betriebsrat"), rumpf: { format: 1, epoche: ga.daten.teile.epoche, zellen: [{ feld: "abweichungen", k: `${c.maTokens[1].person}|2027-01-20`, alt: null, neu: "F" }] } });
  console.log(`  Betriebsrat schreibt Plan: ${planBR.status}`);
  if (planBR.status === 200) c.befund("Rollen: Betriebsrat konnte den Plan schreiben");
  const svFremd = await c.anfrage("/api/bestand/teile", { methode: "POST", token: c.tok("subplaner"), rumpf: { format: 1, epoche: ga.daten.teile.epoche, zellen: [{ feld: "abweichungen", k: `${c.M.personen.find((p) => p.rolle === "mitarbeiter" && p.zugehoerigkeit[0].einheitId === "WB5").id}|2027-01-21`, alt: null, neu: "F" }] } });
  console.log(`  Schichtverantwortung WB1 schreibt Zelle einer Person in WB5: ${svFremd.status} ${kurz(svFremd.daten && (svFremd.daten.code || svFremd.daten.fehler), 120)}`);
  if (svFremd.status === 200) c.befund("Rollen: Schichtverantwortung konnte Einteilung in einem fremden Bereich schreiben");
  void nA;
}

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
/** Fragt einen Planer-Auftrag ab, bis er beendet ist. Liefert { r, polls, ms }. */
async function auftragAbwarten(c, id, token, grenzeMs = 900000) {
  const t0 = performance.now();
  let polls = 0, r;
  for (;;) {
    r = await c.anfrage(`/api/planer-auftrag/${id}`, { token });
    polls++;
    const z = r.daten && r.daten.zustand;
    if (r.status !== 200 || (z && !["wartet", "laeuft", "angenommen", "rechnet"].includes(z))) break;
    if (performance.now() - t0 > grenzeMs) break;
    await warte(500);
  }
  return { r, polls, ms: performance.now() - t0 };
}

const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const wtag = (tag) => (new Date(Date.parse(`${tag}T00:00:00Z`)).getUTCDay() + 6) % 7;
const stdDauer = (da) => { const h = (t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60; let d = h(da.ende) - h(da.start); if (d <= 0) d += 24; return d - (da.pause || 0) / 60; };

/** Planqualität eines Monats aus dem Bestand des Mandanten: Besetzung je Stelle, Fachkraftquote (Engine), Nachtfolgen, Ruhezeit, Folgetage, Wunsch, Soll. */
export function qualitaet(m, ym, tage, fachkraftLage) {
  const dz = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const spr = new Map(m.personen.map((p) => [p.id, p.springer === true]));
  const tab = new Map(), jePerson = new Map();
  for (const [k, v] of Object.entries(m.abweichungen)) {
    const [pid, tag] = k.split("|");
    if (!tag || !tag.startsWith(ym) || !dz[v] || v === "R") continue;
    const kk = `${tag}|${v}`;
    if (!tab.has(kk)) tab.set(kk, []);
    tab.get(kk).push(pid);
    if (!jePerson.has(pid)) jePerson.set(pid, new Map());
    jePerson.get(pid).set(tag, v);
  }
  let fehlt = 0, leer = 0, stellen = 0, ueber = 0, unterQuote = 0, fkFehlt = 0, quoteGeprueft = 0;
  const jeDienst = {};
  for (const tag of tage) for (const da of m.dienstarten) {
    if (da.id === "R") continue;
    const w = wtag(tag), b = (da.mindest || {})[w <= 3 ? "mo_do" : w === 4 ? "fr" : w === 5 ? "sa" : "so"] || 0;
    if (!b) continue;
    const l = tab.get(`${tag}|${da.id}`) || [];
    stellen++;
    fehlt += Math.max(0, b - l.length); if (!l.length) leer++; if (l.length > b) ueber += l.length - b;
    const z = (jeDienst[da.id] ||= { bedarf: 0, besetzt: 0 });
    z.bedarf += b; z.besetzt += Math.min(b, l.length);
    const fl = fachkraftLage ? fachkraftLage(m, tag, da.id) : null;
    if (fl) { quoteGeprueft++; if (!fl.erfuellt) { unterQuote++; fkFehlt += fl.fehlt; } }
  }
  let ruheVerstoss = 0, folgeUeber5 = 0, nachtFolgeUeber3 = 0, maxNachtFolge = 0, maxFolge = 0, springerDienste = 0, ueberSoll = 0, summeStunden = 0, summeSoll = 0;
  const hm = (x) => Number(x.slice(0, 2)) + Number(x.slice(3)) / 60;
  for (const p of m.personen) {
    const t = jePerson.get(p.id); if (!t) continue;
    let folge = 0, nf = 0, stunden = 0;
    for (const tag of tage) {
      const d = t.get(tag);
      if (!d) { folge = 0; nf = 0; continue; }
      folge++; nf = d === "N" ? nf + 1 : 0;
      maxFolge = Math.max(maxFolge, folge); maxNachtFolge = Math.max(maxNachtFolge, nf);
      if (folge === 6) folgeUeber5++; if (nf === 4) nachtFolgeUeber3++;
      stunden += stdDauer(dz[d]);
      if (spr.get(p.id)) springerDienste++;
      const n = t.get(tagPlus(tag, 1));
      if (n) { let ende = hm(dz[d].ende); const start = hm(dz[d].start); if (ende <= start) ende += 24; if (24 + hm(dz[n].start) - ende < 11) ruheVerstoss++; }
    }
    const soll = (p.wochenstunden || 40) * tage.length / 7;
    summeStunden += stunden; summeSoll += soll; if (stunden > soll * 1.1) ueberSoll++;
  }
  let wMoe = 0, wMoeErf = 0, wNicht = 0, wNichtErf = 0;
  for (const w of m.wuensche || []) {
    if (!w.datum.startsWith(ym)) continue;
    const d = jePerson.get(w.personId) && jePerson.get(w.personId).get(w.datum);
    if (w.art === "moechte") { wMoe++; if (d) wMoeErf++; } else { wNicht++; if (!d) wNichtErf++; }
  }
  return { stellen, fehlt, leer, ueber, quoteGeprueft, unterQuote, fkFehlt, jeDienst, ruheVerstoss, folgeUeber5, nachtFolgeUeber3, maxFolge, maxNachtFolge, springerDienste,
    ueberSollPersonen: ueberSoll, istStundenGesamt: Math.round(summeStunden), sollStundenGesamt: Math.round(summeSoll),
    wunschDienstErfuellt: `${wMoeErf}/${wMoe}`, wunschFreiErfuellt: `${wNichtErf}/${wNicht}` };
}

async function planer(c) {
  console.log("\n== Automatische Planung (Planmonat " + c.sb.planMonat + ") ==");
  const { fachkraftLage, fachkraftQuoteDienste } = await import(new URL("../server/lib/engine/befunde.mjs", import.meta.url).href);
  const { einheitenRechner } = await import(new URL("../server/lib/engine/planer-einheit.mjs", import.meta.url).href);
  const ym = c.sb.planMonat, tage = c.monatsTage(ym), tp = c.tok("planer");
  /* Bedarf je Einheit (Wohnbereich): fehlende und überzählige Besetzungen der Einheiten, Dienste mit verfehlter Quote in einer Einheit, Dienste
     von Springern ohne Tageszuordnung und die Lücke, die danach bleibt — dieselbe Rechnung wie Planer und Erfüllungsbericht. */
  const jeEinheit = (m) => { const R = einheitenRechner(m, fachkraftQuoteDienste(m)); if (!R.an) return null; const k = R.konto(m, tage, m.dienstarten.filter((d) => !d.archiviert));
    return { fehlt: k.fehlt, ueber: k.ueber, quoteFehlt: k.quoteFehlt, springerOhneZuordnung: k.springerOhneZuordnung, netto: k.netto, einheiten: Object.fromEntries(k.einheiten.map((e) => [e.einheitId, `${e.fehlt}/${e.ueber}/${e.quoteFehlt}`])) }; };
  /* Reaktionsfähigkeit während der Berechnung und der Übernahme: /gesund und der Abruf einer Beschäftigten alle 400 ms. */
  let laeuft = true; const gesund = [], lesen = [];
  const puls = (async () => { while (laeuft) { gesund.push((await c.anfrage("/gesund")).ms); lesen.push((await c.anfrage("/api/bestand", { token: c.maTokens[3].token })).ms); await warte(400); } })();
  const runden = [];
  let letzte = null;
  for (let r = 1; r <= Number(c.wert("--runden", 6)); r++) {
    const t0 = performance.now();
    const s = await c.anfrage("/api/planer-vorschlag", { methode: "POST", token: tp, rumpf: { ym } });
    if (s.status !== 202) { c.erwartet(`planer-vorschlag Runde ${r}`, s, 202); console.log(JSON.stringify(s.daten).slice(0, 400)); break; }
    const a = await auftragAbwarten(c, s.daten.auftragId, tp);
    const d = a.r.daten || {}, e = d.ergebnis || {};
    if (d.zustand !== "fertig" || !e.ok) { c.befund(`Planer Runde ${r}: ${d.zustand} ${JSON.stringify(d).slice(0, 400)}`); break; }
    const zus = (e.bericht && e.bericht.zusammenfassung) || {};
    const zeile = { runde: r, rechenSek: Math.round((performance.now() - t0) / 100) / 10, antwortKB: Math.round(a.r.bytes / 1024), eintraege: e.eintraege.length, offenStellen: zus.stellen && zus.stellen.offen, fehltVorher: zus.kapazitaet && zus.kapazitaet.fehltVorher };
    if (!e.eintraege.length) { runden.push({ ...zeile, uebernahme: "keine Einträge" }); break; }
    const auswahl = e.eintraege.map((x) => x.index);
    const pr = await c.anfrage("/api/planer-uebernahme", { methode: "POST", token: tp, rumpf: { vorschlag: e.vorschlag, auswahl } });
    const ue = await c.anfrage("/api/planer-uebernahme", { methode: "POST", token: tp, rumpf: { vorschlag: e.vorschlag, auswahl, bestaetigt: true } });
    zeile.pruefenMs = Math.round(pr.ms); zeile.pruefenStatus = pr.status; zeile.uebernahmeMs = Math.round(ue.ms); zeile.uebernahmeStatus = ue.status;
    if (ue.status !== 200) { c.befund(`Planer Übernahme Runde ${r}: ${ue.status} ${JSON.stringify(ue.daten).slice(0, 300)}`); runden.push(zeile); break; }
    const { m } = await c.holeMandant(tp);
    const q = qualitaet(m, ym, tage, fachkraftLage);
    Object.assign(zeile, { fehlt: q.fehlt, leer: q.leer, unterQuote: q.unterQuote, quoteGeprueft: q.quoteGeprueft, jeEinheit: jeEinheit(m) });
    runden.push(zeile);
    console.log("  Runde", JSON.stringify(zeile));
    letzte = q;
    if (q.fehlt === 0 || (r > 1 && runden[r - 2].fehlt !== undefined && runden[r - 2].fehlt - q.fehlt < 5)) break;
  }
  if (!c.hat("--ohne-verbessern")) await verbessern(c, ym, tage, tp, fachkraftLage);
  laeuft = false; await puls;
  await veroeffentlichen(c, ym, tage);
  c.ergebnis.push({ name: "planer Runden", runden });
  console.log("  Qualität nach den Runden:", JSON.stringify(letzte));
  if (runden.length && runden[runden.length - 1].jeEinheit) console.log("  Je Einheit (fehlt/über/Quote verfehlt) nach den Runden:", JSON.stringify(runden[runden.length - 1].jeEinheit));
  c.notieren("während Planung/Übernahme: /gesund", gesund.map((ms) => ({ ms, status: 200 })));
  c.notieren("während Planung/Übernahme: Abruf Beschäftigte", lesen.map((ms) => ({ ms, status: 200 })));
}

/**
 * „Plan verbessern“ und Umsetzungen auf dem fertig geplanten, noch nicht veröffentlichten Monat: Rechenzeit und Erfüllung.
 * Davor (wahlweise, --quotenstoerung TAGE, Vorgabe 4) eine Störung von Hand wie im Alltag: an TAGE Tagen tauschen im Frühdienst so viele
 * Fachkräfte ihren Dienst mit Hilfskräften des Spätdiensts, dass die Fachkraftquote des Frühdiensts bei gleicher Kopfzahl um eine Fachkraft
 * verfehlt ist (Ruhezeit beider Personen bleibt eingehalten). Danach bis zu --verbessern-runden (Vorgabe 4) Läufe mit Übernahme aller Änderungen.
 */
async function verbessern(c, ym, tage, tp, fachkraftLage) {
  console.log("\n== Plan verbessern (" + ym + ") ==");
  const { umsetzungenVorschlagen } = await import(new URL("../server/lib/engine/planer-umsetzen.mjs", import.meta.url).href);
  const kurzQ = (q) => ({ fehlt: q.fehlt, ueber: q.ueber, unterQuote: q.unterQuote, fkFehlt: q.fkFehlt, ruheVerstoss: q.ruheVerstoss, wunschDienst: q.wunschDienstErfuellt, wunschFrei: q.wunschFreiErfuellt });
  const stoerTage = Number(c.wert("--quotenstoerung", 4));
  let { m } = await c.holeMandant(tp);
  if (stoerTage > 0) {
    const fkQ = new Set(m.qualifikationen.filter((q) => q.fachkraft).map((q) => q.id));
    const istFk = (p) => p.qualifikationen.some((q) => fkQ.has(q));
    const ab = m.abweichungen, zellen = [];
    const hat = (pid, t) => { const w = ab[`${pid}|${t}`]; return w && w !== "-" ? w : null; };
    for (let i = 0; i < stoerTage; i++) {
      const t = tage[7 + i * 5];
      if (!t) break;
      const fl = fachkraftLage(m, t, "F");
      if (!fl) continue;
      const geber = m.personen.filter((p) => hat(p.id, t) === "F" && istFk(p) && hat(p.id, tagPlus(t, -1)) !== "N" && hat(p.id, tagPlus(t, 1)) !== "F");
      const nehmer = m.personen.filter((p) => hat(p.id, t) === "S" && !istFk(p) && !["S", "N"].includes(hat(p.id, tagPlus(t, -1))));
      const n = Math.min(fl.fk - fl.noetig + 1, geber.length, nehmer.length);
      for (let k = 0; k < n; k++) zellen.push({ feld: "abweichungen", k: `${geber[k].id}|${t}`, alt: "F", neu: "S" }, { feld: "abweichungen", k: `${nehmer[k].id}|${t}`, alt: "S", neu: "F" });
    }
    const st = zellen.length ? await teilSchreiben(c, tp, () => ({ zellen })) : { status: 200 };
    if (st.status !== 200) c.befund(`Quotenstörung: ${st.status} ${kurz(st.daten)}`);
    console.log(`  Störung von Hand: ${zellen.length / 2} Tausche Fachkraft/Hilfskraft an ${stoerTage} Tagen`);
    ({ m } = await c.holeMandant(tp));
  }
  const vorher = qualitaet(m, ym, tage, fachkraftLage);
  console.log("  Qualität vor dem Verbessern:", JSON.stringify(kurzQ(vorher)));
  /* Umsetzungen (reine Rechnung wie in der Oberfläche; hier nur gemessen, nichts übernommen). */
  const heute = heuteTag();
  const tu = performance.now();
  const um = umsetzungenVorschlagen(m, ym, { heute });
  const umsetzen = { ms: Math.round(performance.now() - tu), status: um.status, vorschlaege: um.vorschlaege.length, fehltVorher: um.fehltVorher, fehltNachher: um.fehltNachher,
    ueberVorher: um.ueberVorher, ueberNachher: um.ueberNachher, unvollstaendig: um.unvollstaendig, einheiten: Array.isArray(um.einheiten) ? um.einheiten.length : null };
  console.log("  Umsetzungen:", JSON.stringify(umsetzen));
  const runden = [];
  for (let r = 1; r <= Number(c.wert("--verbessern-runden", 4)); r++) {
    const t0 = performance.now();
    const s = await c.anfrage("/api/planer-verbessern", { methode: "POST", token: tp, rumpf: { ym } });
    if (s.status !== 202) { c.erwartet(`planer-verbessern Runde ${r}`, s, 202); console.log(kurz(s.daten, 400)); break; }
    const a = await auftragAbwarten(c, s.daten.auftragId, tp);
    const d = a.r.daten || {}, e = d.ergebnis || {};
    if (d.zustand !== "fertig" || !e.ok) { c.befund(`Verbessern Runde ${r}: ${d.zustand} ${kurz(d, 400)}`); break; }
    const typen = {};
    for (const x of e.aenderungen) typen[`${x.typ}/${x.grund}`] = (typen[`${x.typ}/${x.grund}`] || 0) + 1;
    const zeile = { runde: r, rechenSek: Math.round((performance.now() - t0) / 100) / 10, art: e.ergebnisArt, konflikte: e.konflikte, aenderungen: e.aenderungen.length, typen,
      ungeprueft: e.ungeprueft, unveraendert: e.unveraendert, aufwand: e.aufwand && e.aufwand.verbraucht, ausgeschoepft: e.aufwand && e.aufwand.ausgeschoepft,
      ...(e.tageswunsch ? { tageswunsch: e.tageswunsch } : {}) };
    if (e.vorschlag && e.aenderungen.length) {
      const auswahl = e.aenderungen.map((x) => x.index);
      let ue = null;
      for (let v = 0; v < 40; v++) {
        ue = await c.anfrage("/api/planer-verbessern-uebernahme", { methode: "POST", token: tp, rumpf: { vorschlag: e.vorschlag, auswahl, bestaetigt: true, nichtBewertetBestaetigt: true } });
        if (ue.status !== 429) break;
        await warte(1500);
      }
      zeile.uebernahmeMs = Math.round(ue.ms); zeile.uebernahmeStatus = ue.status;
      if (ue.status !== 200) c.befund(`Verbessern Übernahme Runde ${r}: ${ue.status} ${kurz(ue.daten)}`);
    }
    ({ m } = await c.holeMandant(tp));
    Object.assign(zeile, kurzQ(qualitaet(m, ym, tage, fachkraftLage)));
    runden.push(zeile);
    console.log("  Verbessern", JSON.stringify(zeile));
    if (!e.aenderungen.length || zeile.uebernahmeStatus !== 200) break;
  }
  c.ergebnis.push({ name: "verbessern Runden", vorher: kurzQ(vorher), umsetzen, runden });
}

/** Plan freigeben wie die Oberfläche (src/app/aktionen/plan.js): freigaben, planstaende und eine Mitteilung je Person über den Teilweg. */
async function veroeffentlichen(c, ym, tage) {
  console.log("\n== Plan veröffentlichen (Freigabe, Planstand, Mitteilung an alle) ==");
  const { planAbbild } = await import(new URL("../src/lib/fachlogik.js", import.meta.url).href);
  const { baueMitteilung } = await import(new URL("../src/lib/zustellung.js", import.meta.url).href);
  const { version } = await import(new URL("../server/lib/teilweg.mjs", import.meta.url).href);
  const eigeneZellen = (m, pid) => tage.filter((t) => m.abweichungen[`${pid}|${t}`]).length;
  const ma = c.maTokens[3];
  const vorher = await c.holeMandant(ma.token), vorherZellen = eigeneZellen(vorher.m, ma.person);
  const tl = c.tok("leitung");
  const e = await teilSchreiben(c, tl, (m, versionen) => {
    const stand = (((m.freigaben || {})[ym] || {}).stand || 0) + 1;
    const nachr = m.personen.map((p) => baueMitteilung(m, p.id, "planFreigegeben", `Dienstplan ${ym} freigegeben`, "Der Plan ist ab sofort verbindlich.", "meine")).filter(Boolean);
    const kern = (feld, wert) => ({ [feld]: { basis: (versionen[`kern:${feld}`] || version(undefined)), wert } });
    return { kern: { ...kern("freigaben", { ...(m.freigaben || {}), [ym]: { stand, zeit: new Date().toLocaleString("de-DE"), durch: "Leitung" } }),
      ...kern("planstaende", { ...(m.planstaende || {}), [ym]: planAbbild(m, ym) }), ...kern("nachrichten", [...nachr, ...(m.nachrichten || [])].slice(0, 400)) }, zellen: [] };
  });
  c.notieren("Plan veröffentlichen (Teil-PUT)", [e], { versuche: e.versuche });
  if (e.status !== 200) { c.befund(`Plan veröffentlichen: ${e.status} ${JSON.stringify(e.daten).slice(0, 300)}`); return; }
  const nachher = await c.holeMandant(ma.token), nachherZellen = eigeneZellen(nachher.m, ma.person);
  console.log(`  Beschäftigte sehen im Planmonat vorher ${vorherZellen}, nachher ${nachherZellen} eigene Einteilungen; Mitteilungen nachher ${(nachher.m.nachrichten || []).length}`);
  const gesamt = await c.anfrage("/api/bestand", { token: tl });
  console.log(`  Leitungs-Bestand nach Veröffentlichung ${Math.round(gesamt.bytes / 1024)} KB, nachrichten ${(gesamt.daten.bestand.mandanten[0].nachrichten || []).length}, planstaende ${Object.keys(gesamt.daten.bestand.mandanten[0].planstaende || {}).length}`);
  const gm = gesamt.daten.bestand.mandanten[0];
  /* Wachstum: je veröffentlichtem Monat bleibt ein Planstand liegen (nie gekürzt). Wie viele Monate passen in das Kernfeld (1 MB)? */
  const eins = JSON.stringify(gm.planstaende[ym]).length;
  const grenzeMonate = Math.floor(1024 * 1024 / (eins + 12));
  for (const monate of [grenzeMonate - 1, grenzeMonate + 1]) {
    const r = await teilSchreiben(c, tl, (m, versionen) => {
      const ps = { ...(m.planstaende || {}) };
      for (let i = 0; Object.keys(ps).length < monate; i++) ps[`${2000 + Math.floor(i / 12)}-${String(1 + (i % 12)).padStart(2, "0")}`] = gm.planstaende[ym];
      return { kern: { planstaende: { basis: versionen["kern:planstaende"] || version(undefined), wert: ps } }, zellen: [] };
    });
    console.log(`  Planstände ${monate} Monate (${Math.round(eins * monate / 1024)} KB): Teil-PUT ${r.status} ${r.status === 200 ? "" : JSON.stringify(r.daten).slice(0, 220)}`);
  }
  console.log(`  Kerngröße: nachrichten ${Math.round(JSON.stringify(gm.nachrichten).length / 1024)} KB (${Math.round(JSON.stringify(gm.nachrichten).length / Math.max(1, gm.nachrichten.length))} B je Mitteilung), planstaende ${Math.round(JSON.stringify(gm.planstaende).length / 1024)} KB je Monat, freigaben ${JSON.stringify(gm.freigaben).length} B; Grenze je Kernfeld 1 MB`);
}

/** Oberfläche im Browser (Chromium, nur Loopback): Beschäftigte am Telefon (390 x 844) und Leitung am Rechner (1280 x 800).
    Gemessen: Zeit bis zur bedienbaren Schale, Zeit je Reiter, Querscrollen, Seitenfehler, lange Aufgaben (> 50 ms) im Hauptfaden. */
async function browser(c) {
  console.log("\n== Oberfläche im Browser (200 Personen) ==");
  if (!c.wert("--statik", null)) { c.befund("Szenario browser braucht --statik <gebaute Oberfläche>"); return; }
  const { chromium } = await import("@playwright/test");
  const b = await chromium.launch();
  const basis = `http://127.0.0.1:${c.PORT}`;
  const lauf = async (name, token, viewport, schritte) => {
    const ctx = await b.newContext({ viewport, hasTouch: viewport.width < 1000, baseURL: basis });
    await ctx.addInitScript((t) => { try { sessionStorage.setItem("centric:token", t); } catch { /* ohne Speicher */ } window.__lang = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lang.push(e.duration); }).observe({ entryTypes: ["longtask"] }); } catch { /* kein longtask */ } }, token);
    const page = await ctx.newPage();
    const fehler = []; page.on("pageerror", (e) => fehler.push(String(e.message).slice(0, 160))); page.on("console", (m) => { if (m.type() === "error") fehler.push(m.text().slice(0, 160)); });
    const aufrufe = [], abgelehnt = []; page.on("response", (r) => { if (r.url().includes("/api/")) aufrufe.push(r.status()); if (r.status() >= 400) abgelehnt.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    const zeiten = {};
    let t0 = performance.now();
    await page.goto("/", { waitUntil: "load" });
    const schale = viewport.width < 1000 ? ".m-tabs" : ".kopfleiste";
    try { await page.waitForSelector(schale, { timeout: 60000 }); zeiten["bis bedienbar"] = Math.round(performance.now() - t0); } catch { zeiten["bis bedienbar"] = "NICHT ERREICHT"; }
    for (const [n, f] of schritte) { t0 = performance.now(); try { await f(page); await page.waitForTimeout(150); zeiten[n] = Math.round(performance.now() - t0 - 150); } catch (e) { zeiten[n] = `FEHLER ${String(e.message).split("\n")[0].slice(0, 80)}`; } }
    const m = await page.evaluate(() => ({ breit: document.documentElement.scrollWidth, fenster: document.documentElement.clientWidth, knoten: document.getElementsByTagName("*").length, lang: window.__lang || [],
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }));
    console.log(`  ${name}: ${JSON.stringify(zeiten)}  Knoten ${m.knoten}, Querscrollen ${m.breit > m.fenster + 1 ? `JA (${m.breit}>${m.fenster})` : "nein"}, lange Aufgaben ${m.lang.length} (Summe ${Math.round(m.lang.reduce((a, x) => a + x, 0))} ms, längste ${Math.round(Math.max(0, ...m.lang))} ms), JS-Heap ${m.heapMB} MB, API-Aufrufe ${aufrufe.length}`);
    if (abgelehnt.length) console.log(`    Antworten >= 400: ${JSON.stringify([...new Set(abgelehnt)])}`);
    if (fehler.some((x) => !/^Failed to load resource/.test(x))) c.befund(`${name}: Seitenfehler ${JSON.stringify([...new Set(fehler)].slice(0, 3))}`);
    if (aufrufe.some((x) => x >= 500)) c.befund(`${name}: API-Antworten >= 500: ${aufrufe.filter((x) => x >= 500).length}`);
    if (zeiten["bis bedienbar"] === "NICHT ERREICHT") c.befund(`${name}: Schale nicht erreicht`);
    await ctx.close();
  };
  const tab = (n) => async (page) => { await page.locator(".m-tabs").getByRole("button", { name: new RegExp(`^\\s*${n}`) }).first().click(); await page.waitForLoadState("networkidle").catch(() => {}); };
  const telefon = { width: 390, height: 844 };
  const ma = c.maTokens[3].token;
  await lauf("Beschäftigte Telefon", ma, telefon, [["Mein Plan", tab("(Mein )?Plan")], ["Anträge/Tausch", tab("Anliegen")], ["Mehr", tab("Mehr")], ["Heute", tab("Heute")]]);
  await lauf("Beschäftigte Telefon (zweite)", c.maTokens[90].token, telefon, [["Mein Plan", tab("(Mein )?Plan")], ["Anträge/Tausch", tab("Anliegen")]]);
  const rechner = { width: 1280, height: 800 };
  const nav = (n) => async (page) => { await page.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: new RegExp(n, "i") }).first().click().catch(async () => { await page.getByRole("link", { name: new RegExp(n, "i") }).first().click(); }); await page.waitForLoadState("networkidle").catch(() => {}); };
  await lauf("Leitung Rechner", c.tok("leitung"), rechner, [["Planen", nav("Planen")], ["Team", nav("Team")]]);
  await lauf("Planung Rechner", c.tok("planer"), rechner, [["Planen", nav("Planen")]]);
  await lauf("Betriebsrat Rechner", c.tok("betriebsrat"), rechner, []);
  await b.close();
}
