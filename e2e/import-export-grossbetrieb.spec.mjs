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
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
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
const upload = (token, buffer, name = "personal.csv") => roh("/api/import/upload", { token, rumpf: buffer, typ: "application/octet-stream", kopf: { "x-dateiname": encodeURIComponent(name) } });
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
});
