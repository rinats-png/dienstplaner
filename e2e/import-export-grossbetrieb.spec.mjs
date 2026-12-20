/* Import und Export mit echten Abläufen (Paket 1) und Großbetrieb-Leistung (Paket 2), Worker F, 18.12.2026.
   Eigene Räume mit synthetischen Betrieben (werkzeug/testbetriebe-bestand.mjs, erfundene Personen); Größen entstehen nur im Testcode.
   Nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/import-export-grossbetrieb.spec.mjs --project=1024x768 --workers=1 --trace off

     J0 Einrichtung
     J1 Dateiimport: Kodierung (UTF-8 mit/ohne BOM, Windows-1252) und Trennzeichen (Semikolon, Komma, Tabulator)
     J2 Fehlerzeilen: Duplikate in der Datei, ungültige Adresse, ungültiges Datum, leerer Name; Teilerfolg; Wiederholung derselben Datei
     J3 leere, zu große, falsche Dateien; Bestätigung einer anderen Vorschau
     J4 Wirkung auf Einheiten und Qualifikationen; Planung ohne org.edit
     J5 Rechte am Server
     J6 Exporte (Monatsplan, Datenmitnahme, Auskunft): Inhalt, Dateiname, Kodierung, Formelinjektion
     G1…  Großbetrieb (Paket 2) */
import { readFile } from "node:fs/promises";
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { uhrVersetzen } from "./zeitbasis.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { lastBestand } from "../werkzeug/wp48-lastdaten.mjs";
import { BESTAND_VERSION } from "../werkzeug/testbetriebe-bestand.mjs";
import { api, anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, schreiben, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "le-p01", PLANER = "le-p02", SUB = "le-p03", BR = "le-p04", MA = "le-p05";
const C = {};
let folge = 0, xff = 0;
const sitzung = (browser, code) => sitzungOeffnen(browser, "1024x768", code, ++folge, "10.86");

/** Rohe Anfrage mit eigener Herkunft (die Bremsen zählen je Herkunft). */
async function roh(pfad, { methode = "POST", rumpf, token, typ, kopf = {} } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { ...(typ ? { "content-type": typ } : {}), "x-forwarded-for": `10.87.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...kopf }, body: rumpf });
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: a.status, text, ...d };
}
/** Höchstens drei offene Vorgänge je Betrieb: Jeder Test räumt seine Vorgänge nach dem Lauf weg (Verwerfen ist wiederholbar). */
const OFFEN = [];
const upload = async (token, buffer, name = "personal.csv") => { const r = await uploadRoh(token, buffer, name); if (r.vorgang) OFFEN.push([token, r.vorgang]); return r; };
const uploadRoh = (token, buffer, name = "personal.csv") => roh("/api/import/upload", { token, rumpf: buffer, typ: "application/octet-stream", kopf: { "x-dateiname": encodeURIComponent(name) } });
const json = (pfad, token, rumpf) => roh(pfad, { token, rumpf: JSON.stringify(rumpf), typ: "application/json" });
const csv = (zeilen, trenner = ";") => Buffer.from("﻿" + zeilen.map((z) => z.join(trenner)).join("\r\n") + "\r\n", "utf8");
const KOPF = ["Personalnummer", "Nachname", "Vorname", "E-Mail", "Einheit", "Eintritt", "Wochenstunden", "Qualifikationen"];
const person = (m, nr) => (m.personen || []).find((p) => p.personalnummer === nr);

/** Ganzer Ablauf bis zur Vorschau; liefert die Zwischenergebnisse. `wahl`: Entscheidung je Datensatz (Vorgabe: die Vorgabe des Servers). */
async function bisVorschau(token, buffer, { wahl = null, einheitenAnlegen = false, name } = {}) {
  const u = await upload(token, buffer, name);
  if (u.status >= 300) return { u };
  const a = await json("/api/import/analyse", token, { vorgang: u.vorgang });
  if (a.status !== 200) return { u, a };
  /* Mit „einheitenAnlegen“ wählt die Leitung je Zeile ausdrücklich „neu“ (Zeilen mit Konflikt stehen sonst auf „klären“). */
  const entscheidungen = wahl || Object.fromEntries((a.datensaetze || []).map((d) => [String(d.datensatz), einheitenAnlegen && d.vorgabe === "klaeren" && d.fehler.length === 0 ? "neu" : d.vorgabe]));
  const v = await json("/api/import/vorschau", token, { vorgang: u.vorgang, entscheidungen, einheitenAnlegen });
  return { u, a, v, vorgang: u.vorgang, entscheidungen };
}
const uebernehmen = (token, r) => json("/api/import/uebernahme", token, { vorgang: r.vorgang, bestaetigung: r.v.bestaetigung });

test.describe.serial("Import/Export und Großbetrieb", () => {
  test.beforeEach(async ({}, ti) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
    test.skip(ti.project.name !== "1024x768", "schreibt Daten; Tischformat");
  });

  test.afterEach(async () => { while (OFFEN.length) { const [t, v] = OFFEN.pop(); await json("/api/import/verwerfen", t, { vorgang: v }); } });

  test("J0 Einrichtung", async () => {
    const e = await testbetriebAnlegen("laden", `import-j-${Date.now().toString(36)}`);   // zeit-ok: nur eindeutiger Raumname je Lauf
    C.codes = e.codes;
    for (const [k, id] of [["leitungT", LEITUNG], ["planerT", PLANER], ["subT", SUB], ["brT", BR], ["maT", MA]]) C[k] = await anmeldenApi(C.codes[id]);
    const m = await mandant(C.leitungT);
    C.einheit = m.einheiten[0];
    C.anzahl = m.personen.length;
    expect((await roh("/api/import/verwerfen", { rumpf: "{}", typ: "application/json" })).status, "Importweg des Testservers an (ohne Anmeldung 401, bei ausgeschaltetem Weg 404)").toBe(401);
  });

  test("J1 Kodierung und Trennzeichen: Umlaute und Eszett bleiben erhalten, jede Schreibweise wird erkannt", async () => {
    const faelle = [
      ["UTF-8 mit BOM, Semikolon", csv([KOPF, ["J1-1", "Müller-Größe", "Jörg", "", C.einheit.name, "01.02.2026", "38,5", ""]])],
      ["UTF-8 ohne BOM, Semikolon", Buffer.from([KOPF, ["J1-2", "Äußerst-Öl", "Zoë", "", C.einheit.name, "2026-02-01", "30", ""]].map((z) => z.join(";")).join("\n") + "\n", "utf8")],
      ["Windows-1252, Semikolon", Buffer.from([KOPF, ["J1-3", "Schäfer-Weiß", "Jürgen", "", C.einheit.name, "01.02.2026", "30", ""]].map((z) => z.join(";")).join("\r\n") + "\r\n", "latin1")],
      ["UTF-8, Komma", csv([KOPF, ["J1-4", "Köhler-Ünal", "Åsa", "", C.einheit.name, "2026-02-01", "30", ""]], ",")],
      ["UTF-8, Tabulator", csv([KOPF, ["J1-5", "Straße-Gönül", "Bärbel", "", C.einheit.name, "01.02.2026", "30", ""]], "\t")],
    ];
    const erwartet = { "J1-1": ["Müller-Größe", "Jörg"], "J1-2": ["Äußerst-Öl", "Zoë"], "J1-3": ["Schäfer-Weiß", "Jürgen"], "J1-4": ["Köhler-Ünal", "Åsa"], "J1-5": ["Straße-Gönül", "Bärbel"] };
    const befund = [];
    for (const [name, buf] of faelle) {
      const r = await bisVorschau(C.leitungT, buf);
      const d = r.a && r.a.datensaetze && r.a.datensaetze[0];
      const nr = d && d.werte && d.werte.personalnummer;
      const ok = !!d && d.fehler.length === 0 && nr && JSON.stringify([d.werte.nachname, d.werte.vorname]) === JSON.stringify(erwartet[nr]);
      befund.push({ name, ok, status: [r.u && r.u.status, r.a && r.a.status, r.v && r.v.status], werte: d ? [d.werte.nachname, d.werte.vorname, d.fehler] : null, fehler: (r.a && r.a.fehler) || (r.u && r.u.fehler) });
      if (r.u && r.u.vorgang) await json("/api/import/verwerfen", C.leitungT, { vorgang: r.u.vorgang });
    }
    console.log("J1 Kodierung:", JSON.stringify(befund));
    expect(befund.filter((b) => !b.ok), "jede Kodierung und jedes Trennzeichen wird richtig gelesen").toEqual([]);
    /* Übernahme der Windows-1252-Datei: die Umlaute stehen im Bestand */
    const r = await bisVorschau(C.leitungT, faelle[2][1]);
    expect((await uebernehmen(C.leitungT, r)).status).toBe(200);
    expect(person(await mandant(C.leitungT), "J1-3")).toMatchObject({ nachname: "Schäfer-Weiß", vorname: "Jürgen" });
    C.anzahl += 1;
  });

  test("J2 Fehlerzeilen, Teilerfolg und Wiederholung derselben Datei", async () => {
    const zeilen = [KOPF,
      ["J2-1", "Gut-Eins", "Ina", "ina@beispiel.invalid", C.einheit.name, "01.03.2026", "38,5", ""],
      ["J2-2", "Doppelt-A", "Dora", "", C.einheit.name, "01.03.2026", "30", ""],
      ["J2-2", "Doppelt-B", "Dirk", "", C.einheit.name, "01.03.2026", "30", ""],
      ["J2-3", "Adresse-Falsch", "Ada", "keine-adresse", C.einheit.name, "01.03.2026", "30", ""],
      ["J2-4", "Datum-Falsch", "Dat", "", C.einheit.name, "31.02.2026", "30", ""],
      ["J2-5", "", "Ohne-Nachname", "", C.einheit.name, "01.03.2026", "30", ""],
      ["J2-6", "Stunden-Falsch", "Sven", "", C.einheit.name, "01.03.2026", "abc", ""],
      ["J2-7", "Gut-Zwei", "Zita", "", C.einheit.name, "01.03.2026", "20", ""],
    ];
    const r = await bisVorschau(C.leitungT, csv(zeilen));
    expect(r.a.status).toBe(200);
    const sicht = r.a.datensaetze.map((d) => [d.werte.personalnummer, d.fehler, d.dublette ? "dublette" : "", d.vorgabe, (d.konflikte || []).map((k) => k.art || k)]);
    console.log("J2 Analyse:", JSON.stringify(sicht));
    const von = (nr) => r.a.datensaetze.find((d) => d.werte.personalnummer === nr);
    expect(von("J2-3").fehler.join(" "), "ungültige Adresse benannt").toMatch(/E-Mail/);
    expect(von("J2-4").fehler.length, "ungültiges Datum (31.02.)").toBeGreaterThan(0);
    expect(von("J2-5").fehler.length, "leerer Nachname").toBeGreaterThan(0);
    expect(von("J2-6").fehler.length, "Wochenstunden keine Zahl").toBeGreaterThan(0);
    expect(r.a.datensaetze.filter((d) => d.werte.personalnummer === "J2-2").map((d) => d.vorgabe).filter((v) => v === "neu").length, "doppelte Personalnummer in der Datei: höchstens einmal neu").toBeLessThanOrEqual(1);
    /* Fehlerhaftes steht nie auf „neu“ */
    for (const nr of ["J2-3", "J2-4", "J2-5", "J2-6"]) expect(von(nr).vorgabe, `${nr} wird nicht automatisch angelegt`).not.toBe("neu");
    expect(r.v.status, "Vorschau trotz Fehlerzeilen (Teilerfolg)").toBe(200);
    const u = await uebernehmen(C.leitungT, r);
    expect(u.status).toBe(200);
    const m = await mandant(C.leitungT);
    expect(["J2-1", "J2-7"].map((n) => !!person(m, n))).toEqual([true, true]);
    expect(["J2-3", "J2-4", "J2-5", "J2-6"].map((n) => !!person(m, n)), "Fehlerzeilen nicht übernommen").toEqual([false, false, false, false]);
    expect(m.personen.filter((p) => p.personalnummer === "J2-2").length, "doppelte Nummer höchstens einmal").toBeLessThanOrEqual(1);
    C.nachJ2 = m.personen.length;
    /* Wiederholung derselben Datei: nichts doppelt, die erste Übernahme bleibt unberührt */
    const w = await bisVorschau(C.leitungT, csv(zeilen));
    expect(w.v.status).toBe(200);
    expect(w.v.zaehler.neu, "Wiederholung legt niemanden ein zweites Mal an").toBe(0);
    const w2 = await uebernehmen(C.leitungT, w);
    console.log("J2 Wiederholung:", w2.status, w2.code || "", JSON.stringify(w.v.zaehler));
    expect((await mandant(C.leitungT)).personen.length, "Personenzahl unverändert").toBe(C.nachJ2);
    /* Dieselbe Übernahme noch einmal (Doppelklick, zweiter Tab): abgewiesen, nichts doppelt */
    const zweite = await uebernehmen(C.leitungT, r);
    expect(zweite.status, "bereits übernommener Vorgang").toBeGreaterThanOrEqual(400);
    expect((await mandant(C.leitungT)).personen.length).toBe(C.nachJ2);
  });
  test("J3 Leere, zu große und falsche Dateien; Vorschau veraltet; nichts wird übernommen", async () => {
    const t = C.leitungT, vorher = (await mandant(t)).personen.length;
    const leer = await upload(t, Buffer.alloc(0), "leer.csv");
    expect(leer.status, "leere Datei").toBeGreaterThanOrEqual(400); expect(leer.status).toBeLessThan(500);
    const nurKopf = await bisVorschau(t, csv([KOPF]));
    console.log("J3 nur Kopfzeile:", nurKopf.u.status, nurKopf.a && nurKopf.a.status, nurKopf.a && (nurKopf.a.code || nurKopf.a.fehler || (nurKopf.a.datensaetze || []).length), nurKopf.v && nurKopf.v.bereit);
    if (nurKopf.v) expect(nurKopf.v.bereit, "ohne Datenzeile nichts zu übernehmen").toBe(false);
    const zuGross = await upload(t, Buffer.alloc(10 * 1024 * 1024 + 1024, 65), "gross.csv");
    expect(zuGross.status, "über 10 MB").toBe(413);
    const binaer = await upload(t, Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 37 + 11) % 256)), "kaputt.csv");
    expect(binaer.status, "Binärdaten als .csv").toBeGreaterThanOrEqual(400); expect(binaer.status).toBeLessThan(500);
    const tabelle = (n) => csv([KOPF, ...Array.from({ length: n }, (_, i) => [`J3-${i}`, `Viel-${i}`, "Vera", "", C.einheit.name, "2026-03-01", "30", ""])]);
    const zuViele = await upload(t, tabelle(20500), "viele.csv");
    console.log("J3 20500 Zeilen:", zuViele.status, zuViele.code || "", (zuViele.fehler || "").slice(0, 120));
    expect(zuViele.status, "mehr Zeilen als erlaubt (20.000)").toBeGreaterThanOrEqual(400);
    expect(zuViele.text, "Antwort nennt keinen Dateinamen und keine Zellwerte").not.toContain("Viel-");
    /* Vorschau veraltet: die Bestätigung der ersten Vorschau gilt nach einer zweiten nicht mehr */
    const r = await bisVorschau(t, csv([KOPF, ["J3-A", "Alt-Eins", "Ali", "", C.einheit.name, "2026-03-01", "30", ""], ["J3-B", "Alt-Zwei", "Bea", "", C.einheit.name, "2026-03-01", "30", ""]]));
    const zweite = await json("/api/import/vorschau", t, { vorgang: r.vorgang, entscheidungen: { "1": "neu", "2": "ueberspringen" }, einheitenAnlegen: false });
    expect(zweite.status).toBe(200);
    const alt = await json("/api/import/uebernahme", t, { vorgang: r.vorgang, bestaetigung: r.v.bestaetigung });
    expect(alt.status, "Bestätigung der älteren Vorschau").toBe(409);
    expect((await mandant(t)).personen.length, "nichts übernommen").toBe(vorher);
    const gut = await json("/api/import/uebernahme", t, { vorgang: r.vorgang, bestaetigung: zweite.bestaetigung });
    expect(gut.status).toBe(200);
    const m = await mandant(t);
    expect([!!person(m, "J3-A"), !!person(m, "J3-B")], "nur die gewählte Zeile").toEqual([true, false]);
    /* Verwerfen: der Vorgang ist danach weg */
    const v = await upload(t, csv([KOPF, ["J3-C", "Weg", "Wim", "", C.einheit.name, "2026-03-01", "30", ""]]));
    expect((await json("/api/import/verwerfen", t, { vorgang: v.vorgang })).status).toBe(200);
    expect((await json("/api/import/analyse", t, { vorgang: v.vorgang })).status, "verworfener Vorgang").toBe(404);
    C.nachJ3 = m.personen.length;
  });

  test("J4 Wirkung auf Einheiten und Qualifikationen: nur die Leitung legt sie an; Planung bleibt ohne org.edit bei Fehlern", async () => {
    const m0 = await mandant(C.leitungT);
    const datei = csv([KOPF, ["J4-1", "Neu-Station", "Nora", "", "Neue Einheit Probe", "2026-03-01", "30", "Ersthelfer, Probe-Qualifikation"]]);
    /* Planung: ohne org.edit entsteht nichts Neues */
    const p = await bisVorschau(C.planerT, datei, { einheitenAnlegen: true });
    console.log("J4 Planung:", p.a.status, JSON.stringify(p.a.datensaetze[0].fehler), JSON.stringify(p.a.datensaetze[0].konflikte), p.v.status, p.v.code || "", p.v.fehler || "");
    if (p.v.status === 200 && p.v.bereit) { const u = await uebernehmen(C.planerT, p); console.log("J4 Planung Übernahme:", u.status, u.code || ""); }
    const m1 = await mandant(C.leitungT);
    expect(m1.einheiten.length, "Planung legt keine Einheit an").toBe(m0.einheiten.length);
    expect((m1.qualifikationen || []).length, "Planung legt keine Qualifikation an").toBe((m0.qualifikationen || []).length);
    expect(person(m1, "J4-1"), "Planung legt die Person mit unbekannter Einheit nicht an").toBeUndefined();
    /* Leitung: mit ausdrücklichem Haken */
    const l = await bisVorschau(C.leitungT, datei, { einheitenAnlegen: true });
    console.log("J4 Leitung:", l.v.status, JSON.stringify(l.v.zaehler));
    expect(l.v.status).toBe(200);
    expect(l.v.zaehler.neueEinheiten).toBe(1);
    expect((await uebernehmen(C.leitungT, l)).status).toBe(200);
    const m2 = await mandant(C.leitungT);
    const e = m2.einheiten.find((x) => x.name === "Neue Einheit Probe");
    expect(e, "Einheit angelegt").toBeTruthy();
    const pn = person(m2, "J4-1");
    expect(pn.zugehoerigkeit.at(-1).einheitId, "Person in der neuen Einheit").toBe(e.id);
    const namen = (pn.qualifikationen || []).map((id) => (m2.qualifikationen.find((q) => String(q.id) === String(id)) || {}).name);
    console.log("J4 Qualifikationen der Person:", JSON.stringify(namen));
    expect(namen.sort(), "beide Qualifikationen verknüpft").toEqual(["Ersthelfer", "Probe-Qualifikation"]);
    /* Dieselbe Einheit ein zweites Mal: nicht doppelt */
    const l2 = await bisVorschau(C.leitungT, csv([KOPF, ["J4-2", "Neu-Station-Zwei", "Nils", "", "Neue Einheit Probe", "2026-03-01", "30", "Ersthelfer"]]), { einheitenAnlegen: true });
    expect((await uebernehmen(C.leitungT, l2)).status).toBe(200);
    const m3 = await mandant(C.leitungT);
    expect(m3.einheiten.filter((x) => x.name === "Neue Einheit Probe").length, "Einheit nicht doppelt").toBe(1);
    expect(m3.qualifikationen.filter((q) => q.name === "Ersthelfer").length, "Qualifikation nicht doppelt").toBe(1);
  });

  test("J5 Rechte am Server: Import nur Leitung und Planung; fremder Vorgang unsichtbar", async () => {
    const datei = csv([KOPF, ["J5-1", "Recht", "Rita", "", C.einheit.name, "2026-03-01", "30", ""]]);
    for (const [n, t] of [["sub", C.subT], ["br", C.brT], ["ma", C.maT]]) {
      const u = await upload(t, datei);
      expect(u.status, `${n}: Upload`).toBe(403);
    }
    const b = await anmeldenApi(process.env[BETREIBER_VAR]);
    expect((await upload(b, datei)).status, "Betreiber").toBe(403);
    expect((await roh("/api/import/upload", { rumpf: datei, typ: "application/octet-stream" })).status, "ohne Anmeldung").toBe(401);
    expect((await roh("/api/import/upload", { token: C.leitungT, rumpf: datei, typ: "text/csv" })).status, "falscher Inhaltstyp").toBe(415);
    const u = await upload(C.leitungT, datei);
    expect(u.status).toBe(201);
    for (const [n, t] of [["planer", C.planerT], ["ma", C.maT]]) expect((await json("/api/import/analyse", t, { vorgang: u.vorgang })).status, `${n}: fremder Vorgang`).toBeGreaterThanOrEqual(403);
    expect((await json("/api/import/analyse", C.planerT, { vorgang: u.vorgang })).status, "Planung sieht den Vorgang der Leitung nicht").toBe(404);
    await json("/api/import/verwerfen", C.leitungT, { vorgang: u.vorgang });
    expect(person(await mandant(C.leitungT), "J5-1")).toBeUndefined();
  });

  /** Zellen einer CSV (Semikolon, Anführungszeichen, doppelte Anführungszeichen, Zeilenumbruch in Anführungszeichen). */
  const zellen = (text) => {
    const aus = []; let z = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { z += '"'; i++; } else if (c === '"') q = false; else z += c; }
      else if (c === '"') q = true;
      else if (c === ";" || c === "\n") { aus.push(z.replace(/\r$/, "")); z = ""; }
      else z += c;
    }
    aus.push(z);
    return aus;
  };
  const gefaehrlich = (z) => /^[\t\r]/.test(z) || (/^\s*[=+\-@]/.test(z) && !/^[-+]?\d+([.,]\d+)?$/.test(z.trim()));

  test("J6 Exporte: Monatsplan und Datenmitnahme (Dateiname, BOM, Umlaute, Formelinjektion), Auskunft (Inhalt, Kodierung)", async ({ browser }) => {
    const bose = ["=1+1", "+49 170 1234", "-2+3", "@SUM(A1)", "\t=cmd", "=HYPERLINK(\"http://x.invalid\";\"Klick\")"];
    const m0 = await mandant(C.leitungT);
    const ziele = m0.personen.filter((p) => p.rolle === "mitarbeiter").slice(0, bose.length);
    await schreiben(C.leitungT, (m) => {
      ziele.forEach((z, i) => { const p = m.personen.find((x) => x.id === z.id); p.nachname = bose[i]; p.vorname = i === 0 ? "Jörg-Müßig" : "Äpfel"; });
      m.einheiten[0].name = "=Station-Süd";
    });
    const l = await sitzung(browser, C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    const dateien = [];
    l.s.on("download", (d) => dateien.push(d));
    await geheZu(l.s, "Betrieb");
    const [plan] = await Promise.all([l.s.waitForEvent("download"), l.s.getByRole("button", { name: "Monatsplan als CSV" }).click()]);
    const inhalte = [[plan.suggestedFilename(), (await readFile(await plan.path())).toString("utf8")]];
    await geheZu(l.s, "Datenmitnahme");
    await l.s.getByRole("button", { name: "Alles herunterladen" }).click();
    await expect.poll(() => dateien.length, { timeout: 20000 }).toBeGreaterThanOrEqual(4);
    await l.s.waitForTimeout(1500);
    for (const d of dateien.filter((x) => x !== plan)) inhalte.push([d.suggestedFilename(), (await readFile(await d.path())).toString("utf8")]);
    const befund = [];
    for (const [name, text] of inhalte) {
      expect(name, "Dateiname ohne Pfad- und Sonderzeichen").toMatch(/^[\p{L}\p{N}_.-]+\.csv$/u);
      expect(text.startsWith("\uFEFF"), `${name}: BOM für Excel`).toBe(true);
      expect(text, `${name}: keine zerlegten Umlaute`).not.toMatch(/Ã|â€|\uFFFD/);
      const cs = zellen(text.replace(/^\uFEFF/, ""));
      const schlecht = cs.filter(gefaehrlich);
      if (schlecht.length) befund.push([name, schlecht.slice(0, 4)]);
    }
    console.log("J6 Dateien:", JSON.stringify(inhalte.map(([n, t]) => [n, t.length])));
    expect(befund, "keine Zelle beginnt mit = + - @ (Tabulator, Wagenrücklauf)").toEqual([]);
    const planText = inhalte[0][1];
    expect(planText, "Plan enthält die Namen neutralisiert (Hochkomma davor)").toContain("'=1+1");
    expect(planText).toContain("Jörg-Müßig");
    expect(planText).toContain("'=Station-Süd");
    /* Auskunft nach Art. 15 vom Server */
    const pid = ziele[0].id;
    xff += 1;
    const a = await fetch(`${BASIS}/api/auskunft?person=${encodeURIComponent(pid)}`, { headers: { authorization: `Bearer ${C.leitungT}`, "x-forwarded-for": `10.88.0.${xff % 250 + 1}` } });
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toMatch(/json/i);
    const disp = a.headers.get("content-disposition") || "";
    console.log("J6 Auskunft Kopf:", a.headers.get("content-type"), disp);
    const d = JSON.parse(Buffer.from(await a.arrayBuffer()).toString("utf8"));
    expect(d.format).toBe("centric-auskunft");
    expect(JSON.stringify(d)).toContain("Jörg-Müßig");
    const fremd = await fetch(`${BASIS}/api/auskunft?person=${encodeURIComponent(ziele.find((z) => z.id !== MA).id)}`, { headers: { authorization: `Bearer ${C.maT}`, "x-forwarded-for": `10.88.1.${xff % 250 + 1}` } });
    expect(fremd.status, "Beschäftigte: Auskunft über andere").toBe(403);
    expect(fehler).toEqual([]);
    await l.cx.close();
  });
  /* ------------------------------------------------------------------------------------------------------------------------------ Paket 2 */
  const G = {};
  const PERSONEN_GROSS = Number(process.env.E2E_GROSS_PERSONEN || 400), MONATE_GROSS = Number(process.env.E2E_GROSS_MONATE || 2);
  const messung = [];
  const mess = (name, wert, einheit = "ms") => { messung.push([name, wert, einheit]); console.log(`MESSUNG ${name}: ${wert} ${einheit}`); };

  test("G0 Großbetrieb anlegen (synthetisch, Größe nur im Testcode): Anlage über die Betreiber-API, Zugänge, erstes Lesen", async () => {
    test.setTimeout(300000);
    const b = lastBestand(PERSONEN_GROSS, MONATE_GROSS);
    const inhalt = JSON.parse(JSON.stringify(b));
    inhalt.version = BESTAND_VERSION;
    /* Das Messwerkzeug schreibt „frei“ in die Abweichungen; das Produkt kennt dafür „-“ (schutzdurchsetzung.mjs) und weist „frei“ als unbekannte Dienstart ab. */
    for (const k of Object.keys(inhalt.mandanten[0].abweichungen)) if (inhalt.mandanten[0].abweichungen[k] === "frei") inhalt.mandanten[0].abweichungen[k] = "-";
    const roh_ = JSON.stringify({ bestand: "x", inhalt });
    mess("Anlagebestand", (roh_.length / 1e6).toFixed(1), "MB");
    const bt = await anmeldenApi(process.env[BETREIBER_VAR]);
    G.raum = `gross-${Date.now().toString(36)}`;   // zeit-ok: nur eindeutiger Raumname je Lauf
    let t0 = Date.now();
    const a = await json("/api/bestand-anlegen", bt, { bestand: G.raum, inhalt });
    mess("Raum anlegen", Date.now() - t0);
    console.log("G0 Anlage:", a.status, a.fehler || a.text || "");
    expect(a.status, "Großbetrieb anlegbar").toBe(200);
    const personen = inhalt.mandanten[0].personen;
    const z = await json("/api/zugaenge", bt, { bestand: G.raum, eintraege: [{ rolle: "leitung", personId: personen[0].id, name: inhalt.mandanten[0].name },
      { rolle: "mitarbeiter", personId: personen[2].id, name: inhalt.mandanten[0].name }] });
    expect(z.status).toBe(200);
    G.codes = { leitung: z.zugaenge[0].code, ma: z.zugaenge[1].code };
    G.leitungT = await anmeldenApi(G.codes.leitung); G.maT = await anmeldenApi(G.codes.ma);
    for (let i = 1; i <= 3; i++) {
      t0 = Date.now();
      xff += 1;
      const r = await fetch(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${G.leitungT}`, "x-forwarded-for": `10.89.0.${xff % 250 + 1}` } });
      const text = await r.text();
      const dt = Date.now() - t0;
      if (i === 1) { G.bestandGroesse = text.length; mess("GET /api/bestand Leitung (Größe)", (text.length / 1e6).toFixed(1), "MB"); }
      mess(`GET /api/bestand Leitung #${i}`, dt);
      expect(r.status).toBe(200);
    }
    xff += 1;
    const rm = await fetch(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${G.maT}`, "x-forwarded-for": `10.89.1.${xff % 250 + 1}` } });
    const tm = await rm.text();
    mess("GET /api/bestand Beschäftigte (Größe)", (tm.length / 1e6).toFixed(1), "MB");
    G.zahl = personen.length;
  });
  const VARIANTE = process.env.CENTRIC_TEILSPEICHERUNG === "true" ? "Teilweg+Fenster" : "Vollweg";
  /** Eigene Sitzung mit Messung der langen Aufgaben des Hauptfadens (Long Tasks, ab 50 ms). */
  async function messSitzung(browser, projekt, code, nr) {
    const viewport = { width: Number(projekt.split("x")[0]), height: Number(projekt.split("x")[1]) };
    const cx = await browser.newContext({ baseURL: BASIS, viewport, hasTouch: viewport.width < 1000, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE",
      timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": `10.90.0.${nr}` } });
    await cx.addInitScript(uhrVersetzen, versatzMs());
    await cx.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: "longtask", buffered: true }); } catch { /* ohne Messung */ } });
    const s = await cx.newPage();
    s.setDefaultTimeout(60000);
    s.on("dialog", (d) => d.accept().catch(() => {}));
    return { s, cx };
  }
  /** Lange Aufgaben seit dem letzten Aufruf: Anzahl, Summe, längste (ms). */
  const lang = async (s) => s.evaluate(() => { const a = window.__lt || []; window.__lt = []; return { n: a.length, summe: a.reduce((x, y) => x + y, 0), max: a.reduce((x, y) => Math.max(x, y), 0) }; });

  test("G1 Großbetrieb im Browser: Anmelden, Ansichten öffnen (Monatsplan, Jahresansicht, Personal, Zeitachse), Hauptfaden-Blockaden", async ({ browser }) => {
    test.setTimeout(400000);
    const { s, cx } = await messSitzung(browser, "1024x768", G.codes.leitung, 1);
    const fehler = fehlerSammler(s, [{ pfad: "POST /api/einladung/stapel", status: 404 }]);   // Zustandsabfrage der Einladungen (Funktion aus)
    s.on("response", async (r) => { if (r.request().method() === "PUT" && r.status() >= 400) console.log("PUT-ABSAGE", r.status(), (await r.text().catch(() => "")).slice(0, 400)); });
    let t0 = Date.now();
    await anmeldenMitCode(s, G.codes.leitung);
    await s.waitForLoadState("networkidle", { timeout: 120000 }).catch(() => {});
    const anm = Date.now() - t0; const lt0 = await lang(s);
    mess(`${VARIANTE}: Anmelden bis bedienbar`, anm); mess(`${VARIANTE}: Anmelden Long Tasks (Summe/längste)`, `${lt0.summe}/${lt0.max} (${lt0.n})`);
    await s.waitForTimeout(3000);
    await lang(s);
    G.ansichten = {};
    for (const name of ["Monatsplan", "Jahresansicht", "Personal", "Zeitachse", "Monatsplan"]) {
      t0 = Date.now();
      await geheZu(s, name);
      await expect(s.getByRole("heading", { level: 1 }).first()).toBeVisible();
      const dt = Date.now() - t0; const l = await lang(s);
      G.ansichten[name] = { dt, ...l };
      mess(`${VARIANTE}: ${name} öffnen`, dt); mess(`${VARIANTE}: ${name} Long Tasks (Summe/längste)`, `${l.summe}/${l.max} (${l.n})`);
      expect(dt, `${name} bedienbar innerhalb von 20 s`).toBeLessThan(20000);
      expect(l.max, `${name}: keine einzelne Blockade über 5 s`).toBeLessThan(5000);
    }
    /* Personalliste durchsuchen und scrollen: bleibt bedienbar */
    await geheZu(s, "Personal");
    t0 = Date.now();
    const sucher = s.getByRole("searchbox").first().or(s.getByRole("textbox", { name: /Suche|suchen/i }).first());
    if (await sucher.count()) { await sucher.fill("Mess"); await s.waitForTimeout(300); }
    await s.mouse.wheel(0, 4000);
    const lz = await lang(s);
    mess(`${VARIANTE}: Personal suchen und scrollen (Summe/längste Blockade)`, `${lz.summe}/${lz.max}`);
    expect(lz.max).toBeLessThan(5000);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await cx.close();
  });

  test("G2 Großbetrieb: Speichern (PUT), Neuladen, Beschäftigte am Telefon", async ({ browser }) => {
    test.setTimeout(400000);
    const { s, cx } = await messSitzung(browser, "1024x768", G.codes.leitung, 2);
    const puts = [];
    s.on("requestfinished", async (r) => { if (r.method() === "PUT" && /\/api\/bestand/.test(r.url())) { const a = await r.response(); const t = r.timing(); puts.push({ status: a.status(), bytes: (r.postDataBuffer() || Buffer.alloc(0)).length, ms: Math.round(t.responseEnd) }); } });
    await anmeldenMitCode(s, G.codes.leitung);
    await s.waitForLoadState("networkidle", { timeout: 120000 }).catch(() => {});
    await s.waitForTimeout(3000);
    await geheZu(s, "Einstellungen");
    await lang(s);
    const t0 = Date.now();
    await s.getByRole("tab", { name: "Kompakt" }).click();
    await expect(s.getByRole("status").filter({ hasText: "Dichte geändert." })).toBeVisible();
    await expect.poll(async () => ((await mandant(G.leitungT)).personen[0] || {}).dichte, { timeout: 60000 }).toBe("kompakt");
    const speicher = Date.now() - t0; const l = await lang(s);
    mess(`${VARIANTE}: Einstellung ändern bis beim Server (Ende-zu-Ende)`, speicher);
    mess(`${VARIANTE}: Speichern Long Tasks (Summe/längste)`, `${l.summe}/${l.max}`);
    console.log("G2 PUTs:", JSON.stringify(puts));
    for (const p of puts) mess(`${VARIANTE}: PUT /api/bestand (${(p.bytes / 1e6).toFixed(2)} MB, Status ${p.status})`, p.ms);
    expect(puts.every((p) => p.status === 200), "alle Speicherungen angenommen").toBe(true);
    expect(speicher).toBeLessThan(30000);
    /* Neuladen: Wert steht, Zeit bis bedienbar */
    const t1 = Date.now();
    await s.reload({ waitUntil: "load" });
    await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 120000 });
    await s.waitForLoadState("networkidle", { timeout: 120000 }).catch(() => {});
    const neu = Date.now() - t1; const ln = await lang(s);
    mess(`${VARIANTE}: Neuladen bis bedienbar`, neu); mess(`${VARIANTE}: Neuladen Long Tasks (Summe/längste)`, `${ln.summe}/${ln.max}`);
    expect(neu).toBeLessThan(60000);
    await geheZu(s, "Einstellungen");
    await expect(s.getByRole("tab", { name: "Kompakt" })).toHaveAttribute("aria-selected", "true");
    await cx.close();
    /* Beschäftigte am Telefon: nur der eigene Ausschnitt */
    const m = await messSitzung(browser, "390x844", G.codes.ma, 3);
    const t2 = Date.now();
    await anmeldenMitCode(m.s, G.codes.ma);
    await m.s.waitForLoadState("networkidle", { timeout: 120000 }).catch(() => {});
    const am = Date.now() - t2; const lm = await lang(m.s);
    mess(`${VARIANTE}: Beschäftigte Telefon Anmelden bis bedienbar`, am); mess(`${VARIANTE}: Beschäftigte Long Tasks (Summe/längste)`, `${lm.summe}/${lm.max}`);
    expect(am).toBeLessThan(30000);
    await m.cx.close();
  });

  test("G3 Antwortzeiten und -größen am Server: Bestand, Fenster, Monat; Auskunft; Personalimport mit vielen Zeilen", async () => {
    test.setTimeout(300000);
    const holen = async (pfad, token = G.leitungT) => {
      xff += 1; const t0 = Date.now();
      const r = await fetch(BASIS + pfad, { headers: { authorization: `Bearer ${token}`, "x-forwarded-for": `10.91.0.${xff % 250 + 1}` } });
      const b = Buffer.from(await r.arrayBuffer());
      return { status: r.status, ms: Date.now() - t0, mb: (b.length / 1e6).toFixed(2) };
    };
    for (const pfad of ["/api/bestand", "/api/bestand?von=2026-11&bis=2026-11", "/api/bestand/monat/2026-11", "/api/bestand/monat/2026-10"]) {
      const r = await holen(pfad);
      mess(`${VARIANTE}: GET ${pfad} (${r.mb} MB, Status ${r.status})`, r.ms);
    }
    const au = await holen("/api/auskunft?person=p3");
    mess(`${VARIANTE}: GET Auskunft einer Person (${au.mb} MB, Status ${au.status})`, au.ms);
    expect(au.ms).toBeLessThan(10000);
    /* Personalimport mit mehreren hundert Zeilen (Neukunde bringt seine Liste mit) */
    const m = await mandant(G.leitungT);
    const einheit = m.einheiten[0].name;
    const n = 600;
    const datei = csv([KOPF, ...Array.from({ length: n }, (_, i) => [`G-${i}`, `Groß-${i}`, "Gerd", "", einheit, "2026-12-01", "30", ""])]);
    let t0 = Date.now();
    const r = await bisVorschau(G.leitungT, datei);
    mess(`Personalimport ${n} Zeilen: Upload, Analyse, Vorschau`, Date.now() - t0);
    expect(r.v.status).toBe(200);
    t0 = Date.now();
    const u = await uebernehmen(G.leitungT, r);
    mess(`Personalimport ${n} Zeilen: Übernahme`, Date.now() - t0);
    expect(u.status, `Übernahme (${u.code || ""} ${u.fehler || ""})`).toBe(200);
    expect((await mandant(G.leitungT)).personen.length).toBe(G.zahl + n);
  });

  test("G4 Grenze des Vollwegs: ein Bestand über 6 MB lässt sich nicht speichern (klare Absage), Rest bleibt unverändert", async () => {
    test.setTimeout(200000);
    xff += 1;
    const g = await fetch(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${G.leitungT}`, "x-forwarded-for": `10.92.0.${xff % 250 + 1}` } });
    const d = await g.json();
    const b = JSON.parse(JSON.stringify(d.bestand));
    const m = b.mandanten[0];
    /* Mehr erfasste Zeiten, wie sie ein weiterer Monat mit vollständiger Zeiterfassung brächte (die Größe ist nur hier im Testcode bestimmt) */
    const vorlage = m.einstempeln[Object.keys(m.einstempeln)[0]];
    let i = 0;
    const eins = JSON.stringify(vorlage).length + 24;
    const noetig = Math.ceil((6.3 * 1024 * 1024 - JSON.stringify(b).length) / eins);
    for (; i < noetig; i++) m.einstempeln[`${m.personen[i % m.personen.length].id}|2025-0${1 + (i % 9)}-${10 + (i % 18)}#${i}`] = vorlage;
    const rumpf = JSON.stringify({ bestand: b, etag: d.etag });
    mess("Bestand für G4 (über der Grenze)", (rumpf.length / 1e6).toFixed(1), "MB");
    /* Der Server weist nach dem Kopf (Content-Length) ab und liest den Rumpf nicht: je nach Zeitpunkt sieht der Aufrufer 413 oder ein Verbindungsende. */
    const r = await roh("/api/bestand", { methode: "PUT", token: G.leitungT, rumpf, typ: "application/json" }).catch((e) => ({ status: 0, text: String(e && e.cause ? e.cause.message : e) }));
    console.log("G4 PUT über der Grenze:", r.status, r.fehler || "", r.text.slice(0, 200));
    mess("PUT über der Grenze (Status, 0 = Verbindungsende)", r.status, "");
    expect([413, 0]).toContain(r.status);
    expect(r.text).not.toMatch(/\bat \w+ \(/);
    expect((await mandant(G.leitungT)).personen.length, "Stand unverändert").toBe(G.zahl + 600);
  });

  test.afterAll(async () => {
    if (messung.length) console.log("MESSTABELLE\n" + messung.map(([n, w, e]) => `| ${n} | ${w} ${e} |`).join("\n"));
  });
});
