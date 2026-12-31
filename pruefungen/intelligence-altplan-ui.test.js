/* ==========================================================================
   Altplan-Vorschau, Oberfläche (WP-I19). Dunkel: ohne Kennzeichen des Servers (GET /api/bestand) entsteht nichts. Rechte
   und Inhalt liegen beim Weg (intelligence-altplan-http.test.js). Hier: Lesen im Browser, Rendern, Rolle, Kennzeichen,
   Client. Die Antwort der Anzeige stammt aus dem echten Handler. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { umgebung, stab } from "./hilfen/auswertung-raum.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import {
  altplanDekodieren,
  altplanMaskierterAusschnitt,
  altplanNutzlastBytes,
  altplanQuelleFormatieren,
  altplanStelle,
  altplanTabelleAusText,
  ALTPLAN_LESEGRENZEN,
} from "../src/lib/altplan-datei.js";
import { AltplanVorschau, altplanGruppen, NICHT_ERKANNT } from "../src/komponenten/altplan-vorschau.jsx";
import { AltplanVergleich, baueSammelkorrekturVorschau } from "../src/komponenten/altplan-vergleich.jsx";
import { AltplanUploadPanel } from "../src/ansichten/AltplanUploadPanel.jsx";
import { AltplanUploadKarte } from "../src/komponenten/AltplanUploadKarte.jsx";
import { altplanVorschau } from "../src/speicher.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const zeig = (props) => renderToStaticMarkup(h(AltplanVorschau, props));
const mandant = { personen: [{ id: "p1", vorname: "Vera", nachname: "Beispiel" }], dienstarten: [{ id: "F", kurz: "F", name: "Frueh" }] };
const sitz = (rolle = "leitung") => ({ person: { id: "l1", rolle }, mandant });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T08:00:00Z"));
});

afterEach(() => { vi.useRealTimers(); auswertungSchalterSetzen(null); vi.unstubAllGlobals(); delete process.env.CENTRIC_ALTPLAN_VORSCHAU; });

describe("Altplan im Browser lesen", () => {
  it("CSV mit Semikolon, Anführungszeichen und Leerzeile: Zeilennummern bleiben", () => {
    const r = altplanTabelleAusText('\uFEFFName;Datum;Dienst;\r\n\r\n"Beispiel; Vera";01.11.2026;F\r\n\r\n');
    expect(r.tabelle).toEqual([["Name", "Datum", "Dienst"], [], ["Beispiel; Vera", "01.11.2026", "F"]]);
  });

  it("aus einer Tabelle kopiert: Tabulator gilt auch bei Kommas in Namen", () => {
    expect(altplanTabelleAusText("Name\t01.11.2026\nBeispiel, Vera\tF").tabelle[1]).toEqual(["Beispiel, Vera", "F"]);
    expect(altplanTabelleAusText("Name,Datum,Dienst\nx,01.11.2026,F").tabelle[0]).toHaveLength(3);
  });

  it("Fehler statt Teilergebnis; Zeilenlimit entspricht ALT-05 (20.100) und JSON-Nutzlast > 512 KB wird erkannt", () => {
    expect(ALTPLAN_LESEGRENZEN.zeilen).toBe(20100);
    expect(altplanTabelleAusText("a\n".repeat(1700)).tabelle).toHaveLength(1700);
    expect(altplanTabelleAusText("  \n ")).toEqual({ fehler: "leer" });
    expect(altplanTabelleAusText('a;"b')).toEqual({ fehler: "anfuehrung" });
    expect(altplanTabelleAusText("a\n".repeat(ALTPLAN_LESEGRENZEN.zeilen + 1))).toEqual({ fehler: "zu_gross" });
    expect(altplanTabelleAusText("x".repeat(ALTPLAN_LESEGRENZEN.zelle + 1))).toEqual({ fehler: "zelle" });
    const breit = Array.from({ length: 8500 }, (_, i) => ["100001", "2027-01-01", "F", "Nord", "Fruehdienst", `Notiz-${i}`]);
    expect(altplanNutzlastBytes(breit)).toBeGreaterThan(ALTPLAN_LESEGRENZEN.bytes);
  });

  it("Zeichensatz: UTF-8, Windows-1252, UTF-16; Excel-Pakete werden abgelehnt", () => {
    expect(altplanDekodieren(new TextEncoder().encode("Früh"))).toBe("Früh");
    expect(altplanDekodieren(Uint8Array.from([0x46, 0x72, 0xfc, 0x68]))).toBe("Früh");
    expect(altplanDekodieren(Uint8Array.from([0xff, 0xfe, 0x46, 0x00]))).toBe("F");
    expect(altplanDekodieren(Uint8Array.from([0x50, 0x4b, 3, 4]))).toBeNull();
  });

  it("Stelle: nur Person und Datum, nie das Schichtkürzel", () => {
    const liste = [["Nachname", "Vorname", "Datum", "Dienst"], ["Beispiel", "Vera", "01.11.2026", "krank"]];
    expect(altplanStelle(liste, { zeile: 2 })).toEqual({ person: "Beispiel, Vera", datum: "01.11.2026" });
    const matrix = [["Name", "01.11.", "02.11."], ["Beispiel", "krank", "U"]];
    expect(altplanStelle(matrix, { zeile: 2, spalte: 3 })).toEqual({ person: "Beispiel", datum: "02.11." });
  });
});

describe("Karte", () => {
  it("Schalter aus: nichts; an: nur die Leitung", () => {
    expect(zeig({ sitz: sitz() })).toBe("");
    auswertungSchalterSetzen({ altplanVorschau: "true" });
    expect(zeig({ sitz: sitz() })).toBe("");
    auswertungSchalterSetzen({ altplanVorschau: true });
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) expect(zeig({ sitz: sitz(rolle) })).toBe("");
    const html = zeig({ sitz: sitz() });
    expect(html).toContain("data-altplan-vorschau");
    expect(html).toContain("Nur Vorschau");
    expect(html).toContain('type="file"');
    expect(html).toContain("<textarea");
    /* Beschriftungen sind mit ihren Feldern verbunden. */
    for (const [, id] of html.matchAll(/<label for="([^"]+)"/g)) expect(html).toContain(`id="${id}"`);
    expect([...html.matchAll(/<label for=/g)]).toHaveLength(3);
    expect(html).not.toContain("Übernehmen");
  });

  it("nicht erkannt: verständlicher Satz als Hinweis", () => {
    auswertungSchalterSetzen({ altplanVorschau: true });
    const html = zeig({ sitz: sitz(), start: { tabelle: [], antwort: { status: "nicht_erkannt", grund: "jahr_fehlt" } } });
    expect(html).toContain(NICHT_ERKANNT.jahr_fehlt);
    expect(html).toContain('role="alert"');
  });

  it("Client: POST mit Tabelle und Jahr; der Fehlertext des Servers bleibt", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (...a) => { aufrufe.push(a); return new Response(JSON.stringify({ status: "ok" }), { status: 200 }); });
    await altplanVorschau({ tabelle: [["Name"]], jahr: 2026 });
    expect(aufrufe[0][0]).toBe("/api/altplan-vorschau");
    expect(aufrufe[0][1].method).toBe("POST");
    expect(JSON.parse(aufrufe[0][1].body)).toEqual({ tabelle: [["Name"]], jahr: 2026 });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ fehler: "Ungültig.", text: "Zu groß." }), { status: 400 }));
    await expect(altplanVorschau({ tabelle: [] })).rejects.toMatchObject({ message: "Zu groß.", status: 400 });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      fehler: "Nicht verarbeitet.", code: "KI_LECK", text: "Die Tabellenangaben enthalten möglicherweise Personendaten und werden nicht weitergegeben.",
    }), { status: 422 }));
    await expect(altplanVorschau({ tabelle: [["Name"]] })).rejects.toMatchObject({
      message: "Die Tabellenangaben enthalten möglicherweise Personendaten und werden nicht weitergegeben.", status: 422,
    });
  });
});

describe("Mit dem echten Handler", () => {
  const CSV = [
    "Personalnummer;Datum;Dienst",
    "900001;03.03.2099;F",        // sicher
    "900001;05.03.2099;F",        // doppelt im Altplan
    "900001;05.03.2099;F",
    "999999;06.03.2099;F",        // unbekannte Person
    "900001;07.03.2099;ZEBRA",    // unbekanntes Kürzel
    "900001;09.03.2099;krank",    // Abwesenheit
    "900001;kein Datum;F",
  ].join("\n");
  let U, r, daten, altplan, antwort, betrieb;
  const tabelle = altplanTabelleAusText(CSV).tabelle;
  const anfrage = (handler, weg, token, rumpf) => handler(new Request(`http://127.0.0.1:3000${weg}`, {
    method: rumpf ? "POST" : "GET", body: rumpf ? JSON.stringify(rumpf) : undefined,
    headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", authorization: `Bearer ${token}` } }), {});

  beforeAll(async () => {
    U = await umgebung();
    daten = (await import("../server/funktionen/daten.mjs")).default;
    altplan = (await import("../server/funktionen/altplan.mjs")).default;
    const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
    const personen = stab(g.mandanten[0].einheiten[0].id);
    personen.push({ ...personen[0], id: "p1", rolle: "mitarbeiter", vorname: "Vera", nachname: "Beispiel", personalnummer: "900001", bereich: "ALLE" });
    betrieb = g.mandanten[0] = { ...g.mandanten[0], id: "m1", status: "aktiv", personen,
      dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00" }] };
    r = await U.raum("altplanoberflaeche", g);
  }, 180000);
  afterAll(async () => { await U?.aufraeumen(); });

  it("GET /api/bestand meldet altplanVorschau nur der Leitung, nie der Demo, nur bei genau true", async () => {
    const meldet = async (wer) => (await (await anfrage(daten, "/api/bestand", r.t[wer])).json()).altplanVorschau === true;
    expect(await meldet("LT")).toBe(false);
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "1";
    expect(await meldet("LT")).toBe(false);
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    expect(await meldet("LT")).toBe(true);
    for (const wer of ["PL", "SV", "MA", "BR", "DLT"]) expect(await meldet(wer), wer).toBe(false);
  });

  it("Zeilen als sicher, unklar, Konflikt und Abwesenheit, mit Stelle in der Datei; nichts wird geschrieben", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const vorher = await U.abdruck(r.name);
    const a = await anfrage(altplan, "/api/altplan-vorschau", r.t.LT, { tabelle });
    expect(a.status).toBe(200);
    antwort = await a.json();
    expect(await U.abdruck(r.name)).toBe(vorher);
    const g = altplanGruppen(antwort, tabelle);
    expect(g.sicher.map((z) => z.zeile)).toEqual([2]);
    expect(g.konflikt.map((z) => z.zeile)).toEqual([3, 4]);
    expect(g.konflikt[0].gruende).toContain("Person an diesem Tag doppelt im Altplan");
    expect(g.unklar.map((z) => [z.zeile, z.gruende[0]])).toEqual([
      [5, "Person nicht gefunden"], [6, "unbekanntes Schichtkürzel Nr. 1"], [8, "Datum nicht lesbar"]]);
    expect(g.abwesend.map((z) => z.zeile)).toEqual([7]);

    auswertungSchalterSetzen({ altplanVorschau: true });
    const html = zeig({ sitz: { person: { id: "l1", rolle: "leitung" }, mandant: betrieb }, start: { tabelle, antwort } });
    expect(html).toContain("nichts übernommen");
    expect(html).toContain("1 sicher, 3 unklar, 2 mit Konflikt, 1 Abwesenheit.");
    expect(html).toContain("<caption>Konflikt</caption>");
    expect(html).toContain("<caption>Unklar</caption>");
    expect(html).toContain("<caption>Sicher</caption>");
    expect(html).toContain("Vera Beispiel");
    expect(html).toContain("Zeile 2");
    expect(html).not.toContain("ZEBRA");
    expect(html).not.toContain("krank");
    expect(html).not.toContain("style=\"margin-top");
  });

  it("Befund der Prüfung: die Zeile steht bei Konflikt, ohne Person im Befund zählt der Tag", () => {
    const basis = structuredClone(antwort);
    basis.vorschau.einstufung = { sicher: [], bittePruefen: [1], nichtErkannt: [] };
    const d = basis.vorschau.unterschied.zeilen.find((x) => x.zeile === 1);
    for (const personId of [d.personId, null]) {
      basis.vorschau.konflikte = [{ art: "ruhezeit", datum: d.datum, personId, ref: null, schwere: "hoch" }];
      expect(altplanGruppen(basis, tabelle).konflikt[0].gruende).toEqual(["Ruhezeit unterschritten"]);
    }
    basis.vorschau.konflikte = [];
    expect(altplanGruppen(basis, tabelle).unklar.map((z) => z.nr)).toContain(1);
  });
});

describe("ALT-07 Crystal-Vergleich, Datenschutz, Vollständigkeit & Zugriffsschutz", () => {
  const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  it("maskierter Ausschnitt und Quellenformat enthalten niemals Rohkürzel oder Abwesenheitsarten", () => {
    const liste = [["Name", "Datum", "Dienst"], ["Vera Beispiel", "03.03.2099", "krank"]];
    const m = altplanMaskierterAusschnitt(liste, { blatt: "Nord", seite: 2, zeile: 2, spalte: 3 }, { istAbwesenheit: true });
    expect(m.quelleLabel).toBe("Blatt Nord, Seite 2, Zeile 2, Spalte 3");
    expect(m.originalText).toContain("Abwesenheit (Art nicht übernommen)");
    expect(m.originalText).not.toContain("krank");
    expect(altplanQuelleFormatieren({ bereich: "Kopfzeile" })).toBe("Bereich Kopfzeile");
  });

  it("AltplanVergleich rendert Side-by-Side, Mobil-Umschalter, Bereiche, Übersprungen-Grund, Vollständigkeitswarnung und Sprung zur Quelle", () => {
    const eintraege = [
      {
        id: "u1", zeile: 3, bereichId: "Blatt 1", gruppe: "unklar", personText: "Vera Beispiel", datumText: "03.03.2099",
        zeitraum: "01.03.2099 bis 07.03.2099", quelle: { blatt: "Blatt 1", zeile: 3, spalte: 2 },
        originalText: "Blatt 1, Zeile 3, Spalte 2 · Vera Beispiel · 03.03.2099 · Wert geschwärzt",
        erkannterWert: "nicht erkannt", statusText: "Unklar", grund: "unbekanntes Schichtkürzel Nr. 1",
        sammelSchluessel: "kuerzel-1", sammelLabel: "unbekanntes Schichtkürzel Nr. 1",
      },
      {
        id: "u2", zeile: 4, bereichId: "Blatt 1", gruppe: "unklar", personText: "Max Muster", datumText: "04.03.2099",
        zeitraum: "01.03.2099 bis 07.03.2099", quelle: { blatt: "Blatt 1", zeile: 4, spalte: 2 },
        originalText: "Blatt 1, Zeile 4, Spalte 2 · Max Muster · 04.03.2099 · Wert geschwärzt",
        erkannterWert: "nicht erkannt", statusText: "Unklar", grund: "unbekanntes Schichtkürzel Nr. 1",
        sammelSchluessel: "kuerzel-1", sammelLabel: "unbekanntes Schichtkürzel Nr. 1",
      },
    ];
    const html = renderToStaticMarkup(h(AltplanVergleich, {
      eintraege,
      bereiche: [
        { id: "Blatt 1", label: "Blatt 1", typ: "blatt", status: "teilweise", anzahl: 2 },
        { id: "Notizen", label: "Notizen", typ: "blatt", status: "uebersprungen", grund: "Kein Dienstplan-Schema" },
      ],
      uebersprungen: [{ id: "ub1", quelleLabel: "Blatt Notizen", grund: "Kein Dienstplan-Schema" }],
      vollstaendigkeit: { vollstaendig: false, abgeschnitten: true, hinweis: "Nach 200 Zeilen gekappt." },
      korrekturOptionen: [{ id: "F", label: "Frühdienst" }, { id: "ueberspringen", label: "Bewusst überspringen" }],
    }));
    expect(html).toContain("Originalausschnitt");
    expect(html).toContain("Erkannter Wert");
    expect(html).toContain("data-altplan-mobil-toggle");
    expect(html).toContain("data-altplan-unvollstaendig");
    expect(html).toContain("Nach 200 Zeilen gekappt.");
    expect(html).toContain("Blatt Notizen");
    expect(html).toContain("Kein Dienstplan-Schema");
    expect(html).toContain("Zur Quelle");
    expect(html).toContain("Sammelkorrektur");
    expect(html).toContain("Auswirkung prüfen");
    expect(html).not.toMatch(/[✓✕]/);
    expect(html).not.toMatch(/>\s*→\s*</);

    const vorschau = baueSammelkorrekturVorschau(eintraege, "kuerzel-1", "F", [{ id: "F", label: "Frühdienst" }]);
    expect(vorschau).toMatchObject({ anzahl: 2, blaetter: ["Blatt 1"], zielId: "F", zielLabel: "Frühdienst" });
    expect(vorschau.vorschauText).toContain("Wirkt auf 2 Einträge in Blatt 1");
  });

  it("fail-closed bei ungültiger oder abgelaufener Sitzung sowie fremder Rolle in AltplanVorschau & AltplanUploadPanel", () => {
    auswertungSchalterSetzen({ altplanVorschau: true });
    expect(zeig({ sitz: { ...sitz("leitung"), gueltig: false } })).toBe("");
    expect(zeig({ sitz: { ...sitz("leitung"), ablauf: Date.now() - 1000 } })).toBe("");

    const uploadHtmlGesperrt = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: { aktiviert: true, bereit: true, lokalBereit: true },
      initialErgebnis: {
        id: "AbCdEfGhIjKlMnOpQrSt",
        typ: "csv",
        groesse: 120,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          schwaerzung: { ersatzAnzahl: 1, vorschauZeilen: ["[PERSON];01.01.2027;F"] },
          plausibilitaet: { fehlerCodes: [], warnungCodes: [] },
        },
      },
      sitz: { mandant: { id: "m1" }, person: { id: "p2", rolle: "mitarbeiter" }, gueltig: true },
    }));
    expect(uploadHtmlGesperrt).not.toContain("data-altplan-ergebnis");

    const uploadHtmlAbgelaufen = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: true, bereit: true, lokalBereit: true },
      initialErgebnis: {
        id: "AbCdEfGhIjKlMnOpQrSt",
        typ: "csv",
        groesse: 120,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          schwaerzung: { ersatzAnzahl: 1, vorschauZeilen: ["[PERSON];01.01.2027;F"] },
          plausibilitaet: { fehlerCodes: [], warnungCodes: [] },
        },
      },
      sitzungGueltig: true,
      sitzungsAblauf: Date.now() - 1000,
    }));
    expect(uploadHtmlAbgelaufen).not.toContain("data-altplan-ergebnis");
  });

  it("ALT-07 Dateien sind frei von Hex-/RGB-Literalen, transition und literalen Haken-/Kreuz-/Pfeil-Glyphen", () => {
    for (const rel of ["src/komponenten/altplan-vergleich.jsx", "src/komponenten/altplan-vorschau.jsx", "src/lib/altplan-datei.js"]) {
      const q = readFileSync(path.join(wurzel, rel), "utf8");
      expect(q, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
      expect(q, rel).not.toMatch(/transition\s*:/i);
      expect(q, rel).not.toMatch(/[✓✕]/);
      expect(q, rel).not.toMatch(/>\s*→\s*</);
    }
  });

  it("REV-938 P1-1: altplanStelle gibt niemals Dienst-/Abwesenheitsspalten vor Datum oder ohne Personenkopf aus", () => {
    const dienstVorDatum = [["Name", "Dienst", "Datum"], ["Beispiel, Vera", "krank", "01.11.2026"]];
    expect(altplanStelle(dienstVorDatum, { zeile: 2, spalte: 2 })).toEqual({ person: "Beispiel, Vera", datum: "01.11.2026" });
    expect(altplanMaskierterAusschnitt(dienstVorDatum, { zeile: 2, spalte: 2 }, { istAbwesenheit: true }).originalText).not.toContain("krank");

    const ohneKopf = [["Burnout", "01.11.2026"]];
    expect(altplanStelle(ohneKopf, { zeile: 1, spalte: 1 })).toEqual({ person: "", datum: "01.11.2026" });
    expect(altplanMaskierterAusschnitt(ohneKopf, { zeile: 1, spalte: 1 }).originalText).not.toContain("Burnout");

    const spalteInPerson = [["Name", "01.11.2026"], ["Reha", "F"]];
    expect(altplanStelle(spalteInPerson, { zeile: 2, spalte: 1 })).toEqual({ person: "", datum: "" });
  });

  it("REV-938 P1-2: AltplanUploadPanel maskiert sensible Abwesenheits-/Gesundheitsbegriffe kanonisch über bezeichnungen.mjs", () => {
    const begriffe = ["Grippe", "Burnout", "Reha", "Attest", "Krankheit", "Covid", "Depression", "Mutterschutz", "Elternzeit", "Kur"];
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: true, bereit: true, lokalBereit: true },
      initialErgebnis: {
        id: "Rev938MaskObj000001",
        typ: "csv",
        groesse: 200,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          schwaerzung: { ersatzAnzahl: 10, vorschauZeilen: begriffe.map((b) => `[PERSON-1];01.01.2027;${b}`) },
          plausibilitaet: { fehlerCodes: [], warnungCodes: [] },
        },
      },
    }));
    expect(html).toContain("Abwesenheit (Art nicht übernommen)");
    for (const wort of begriffe) {
      expect(html, wort).not.toMatch(new RegExp(`\\b${wort}\\b`, "i"));
    }
  });

  it("REV-938 P1-3 & P2-4: fehlende Rolle sperrt fail-closed; getrennte Ablaufzustände & Generations-Guards vorhanden", () => {
    const ergebnis = {
      id: "Rev938RoleObj000001",
      typ: "csv",
      groesse: 120,
      zustand: "geprueft",
      lokaleAuswertung: {
        plausibel: true,
        schwaerzung: { ersatzAnzahl: 0, vorschauZeilen: ["[PERSON-1];01.01.2027;F"] },
        plausibilitaet: { fehlerCodes: [], warnungCodes: [] },
      },
    };
    const panelOhneRolle = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: { aktiviert: true, bereit: true, lokalBereit: true },
      initialErgebnis: ergebnis,
    }));
    expect(panelOhneRolle).not.toContain("data-altplan-ergebnis");
    expect(panelOhneRolle).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    const karteOhneRolle = renderToStaticMarkup(h(AltplanUploadKarte, {
      initialStatus: { aktiviert: true, bereit: true, offeneTore: [] },
    }));
    expect(karteOhneRolle).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    const panelMitAbgelaufenemEntwurf = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: true, bereit: true, lokalBereit: true },
      initialErgebnis: { ...ergebnis, ablauf: Date.now() - 1000 },
    }));
    expect(panelMitAbgelaufenemEntwurf).not.toContain("data-altplan-ergebnis");
    expect(panelMitAbgelaufenemEntwurf).not.toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    for (const rel of ["src/ansichten/AltplanUploadPanel.jsx", "src/komponenten/AltplanUploadKarte.jsx"]) {
      const src = readFileSync(path.join(wurzel, rel), "utf8");
      expect(src, rel).toContain("genRef.current !== meinGen");
      expect(src, rel).toContain("statusGenRef.current !== meinStatusGen");
      expect(src, rel).toContain("uploadAbgelaufen");
      expect(src, rel).toContain("sitzungAbgelaufen");
      expect(src, rel).toContain('effektiveRolle === "leitung"');
    }
  });

  it("ALT-06 § 5: AltplanVorschau zeigt opt-in Merken-Schalter (aus) sowie neuBestaetigen-Warnung und ausMapping-Zähler", () => {
    auswertungSchalterSetzen({ altplanVorschau: true });
    const html = renderToStaticMarkup(h(AltplanVorschau, {
      sitz: { gueltig: true, mandant: { id: "m1", dienstarten: [{ id: "F", kurz: "F", name: "Früh" }], personen: [] }, person: { id: "lt", rolle: "leitung" } },
      api: { altplanVorschau: async () => ({}) },
      start: {
        tabelle: [["PNR", "Datum", "Schicht"], ["101", "01.11.2026", "X"]],
        antwort: {
          status: "ok",
          aufbau: "liste",
          herkunft: [{ zeile: 2, spalte: 3 }],
          uebersprungen: [],
          vorschau: {
            zeitraum: { von: "2026-11-01", bis: "2026-11-01" },
            zahlen: { abwesenheit: 0, ausMapping: 2 },
            einstufung: { sicher: [], bittePruefen: [], nichtErkannt: [1] },
            unterschied: { summe: {}, zeilen: [] },
            nichtZugeordnet: {
              kuerzelUnbekannt: [{ index: 1, anzahl: 1, zeilen: [1] }],
              neuBestaetigen: [{ eintragId: "map-0123456789abcdef", grund: "legende_geaendert", anzahl: 1, zeilen: [1] }],
            },
            konflikte: [],
            konflikteStatus: "ok",
          },
        },
      },
    }));
    expect(html).toContain("Für diesen Standort + Vorlage merken");
    expect(html).not.toContain('data-altplan-zuordnungen-liste');
    expect(html).toContain("2 über gespeicherte Zuordnung");
    expect(html).toContain("wegen geänderter Legende erneut bestätigt werden");

    const src = readFileSync(path.join(wurzel, "src/komponenten/altplan-vorschau.jsx"), "utf8");
    expect(src).toContain('useEffect(() => {\n    setGespeichert([]);');
    expect(src).toContain('Abwesenheit (Art nicht übernommen)');
    expect(src).toContain('ohne erkannte Legenden-Prüfsumme');
  });

  it("ALT-07: explizite Folgeaktionswahl (analysieren aktiv, Entwurf/Optimierung fail-closed), Bereichsstatistik & Vormerkungen auch ohne offene Sammelgruppen", () => {
    auswertungSchalterSetzen({ altplanVorschau: true });
    const html = renderToStaticMarkup(h(AltplanVergleich, {
      eintraege: [
        {
          id: "u1", zeile: 2, spalte: 3, bereichId: "blatt-1", gruppe: "unklar",
          personText: "Beispiel, A.", datumText: "01.11.2026", quelle: { blatt: "Blatt 1", zeile: 2, spalte: 3 },
          originalText: "Blatt 1, Zeile 2, Spalte 3 · Wert geschwärzt", erkannterWert: "nicht erkannt",
          statusText: "Unklar", grund: "unbekanntes Schichtkürzel Nr. 1",
        },
      ],
      bereiche: [
        { id: "blatt-1", label: "Blatt 1", typ: "blatt", status: "teilweise", anzahl: 1 },
        { id: "blatt-2", label: "Blatt 2", typ: "blatt", status: "uebersprungen", grund: "Legende", anzahl: 0 },
      ],
      uebersprungen: [{ id: "ub-1", bereichId: "blatt-2", quelleLabel: "Blatt 2", grund: "Legende" }],
      korrekturOptionen: [{ id: "F", label: "Frühdienst" }],
      sammelZuordnung: { "kuerzel-unbekannt-1": { zielId: "F", eintraegeIds: ["unklar-1"], bereich: "Blatt 1" } },
      onSammelZuruecksetzen: () => {},
      aktionswahlAnzeigen: true,
    }));
    expect(html).toContain("data-altplan-aktionswahl");
    expect(html).toContain("Nur analysieren");
    expect(html).toContain("In Entwurf übernehmen");
    expect(html).toContain("Optimierung separat berechnen");
    expect(html).toContain("derzeit nicht freigeschaltet");
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="analysieren"/);
    expect(html).toMatch(/<input[^>]*disabled=""[^>]*value="entwurf"/);
    expect(html).toMatch(/<input[^>]*disabled=""[^>]*value="optimierung"/);
    expect(html).toContain("2: 0 verarbeitet, 1 teilweise, 1 übersprungen");
    // P3: Vormerkungen werden auch dann gerendert, wenn sammelGruppen.length === 0!
    expect(html).not.toContain("data-altplan-sammelkorrektur");
    expect(html).toContain("data-altplan-sammel-vormerkungen");
    expect(html).toContain("Zurücksetzen");
    expect(html).toContain("kuerzel-unbekannt-1 [Blatt 1]: Frühdienst (1 Eintrag)");

    // P3: Array als sammelZuordnung wird fail-closed ignoriert
    const htmlArray = renderToStaticMarkup(h(AltplanVergleich, {
      eintraege: [],
      sammelZuordnung: /** @type {any} */ ([["x", "F"]]),
    }));
    expect(htmlArray).not.toContain("data-altplan-sammel-vormerkungen");
  });

  it("ALT-07: Sammelgruppen nur bei eindeutigem serverseitigem Gruppen-Index (nie pauschal mehrdeutig/Zeitabweichung/Person); mitarbeiter/planung gesperrt", () => {
    auswertungSchalterSetzen({ altplanVorschau: true });
    expect(zeig({ sitz: sitz("mitarbeiter") })).toBe("");
    expect(zeig({ sitz: sitz("planung") })).toBe("");

    const html = renderToStaticMarkup(h(AltplanVorschau, {
      sitz: { gueltig: true, mandant: { id: "m1", dienstarten: [{ id: "F", kurz: "F", name: "Früh" }], personen: [] }, person: { id: "lt", rolle: "leitung" } },
      api: { altplanVorschau: async () => ({}) },
      start: {
        tabelle: [["PNR", "Datum", "Schicht"], ["101", "01.11.2026", "UNBEK_X1"], ["102", "02.11.2026", "UNBEK_X2"], ["999", "03.11.2026", "F"], ["103", "04.11.2026", "UNBEK_ZZ"]],
        antwort: {
          status: "ok",
          aufbau: "liste",
          herkunft: [{ zeile: 2, spalte: 3 }, { zeile: 3, spalte: 3 }, { zeile: 4, spalte: 3 }, { zeile: 5, spalte: 3 }],
          uebersprungen: [],
          vorschau: {
            zeitraum: { von: "2026-11-01", bis: "2026-11-04" },
            zahlen: { abwesenheit: 0, ausMapping: 0 },
            einstufung: { sicher: [], bittePruefen: [2], nichtErkannt: [1, 3, 4] },
            unterschied: { summe: {}, zeilen: [] },
            nichtZugeordnet: {
              kuerzelUnbekannt: [{ index: 1, anzahl: 1, zeilen: [4] }],
              kuerzelMehrdeutig: [1],
              zeitAbweichung: [2],
              zeilenOhnePerson: [3],
            },
            konflikte: [],
            konflikteStatus: "ok",
          },
        },
      },
    }));
    expect(html).toContain("unbekanntes Schichtkürzel Nr. 1 (1)");
    expect(html).not.toContain("Schichtkürzel nicht eindeutig (1)");
    expect(html).not.toContain("Uhrzeiten weichen von der Dienstart ab (1)");
    expect(html).not.toContain("Person nicht gefunden (1)");
    expect(html).toContain("data-altplan-aktionswahl");
    expect(html).not.toContain("UNBEK_X1");
    expect(html).not.toContain("UNBEK_X2");
    expect(html).not.toContain("UNBEK_ZZ");
  });

  it("ALT-07: Mobile 390px Reflow- & Crystal-1.5-Regeln sowie handler-wegfall-sichere Aktionsnormalisierung", () => {
    const vergleichSrc = readFileSync(path.join(wurzel, "src/komponenten/altplan-vergleich.jsx"), "utf8");
    const uploadSrc = readFileSync(path.join(wurzel, "src/komponenten/AltplanUploadKarte.jsx"), "utf8");
    const vorschauSrc = readFileSync(path.join(wurzel, "src/komponenten/altplan-vorschau.jsx"), "utf8");
    expect(vergleichSrc).toContain("@media (max-width: 599px)");
    expect(vergleichSrc).toContain(".apv-sammel-feld{flex:1 1 100%;}");
    expect(vergleichSrc).toContain(".apv-modus-liste{grid-template-columns:1fr;}");
    expect(vergleichSrc).toContain("overflow-wrap:anywhere");
    expect(vergleichSrc).toContain("min-width:0");
    expect(vergleichSrc).toContain("effektiveFolgeAktion");
    expect(vergleichSrc).toContain("!Array.isArray(sammelZuordnung)");
    expect(vorschauSrc).toContain("rohVormerkung.eintraegeIds.includes(entryId)");
    expect(uploadSrc).toContain('width: "100%", maxWidth: "100%"');
  });

  it("W18-05: AltplanVorschau prüft sitzRolle(sitz) statt sitz.person.rolle (Parität zu einsatz-auswertung & leitstand-hinweise)", () => {
    auswertungSchalterSetzen({ altplanVorschau: true });
    expect(zeig({ sitz: { zugangRolle: "leitung", person: { id: "p1", rolle: "mitarbeiter" }, mandant } })).toContain("data-altplan-vorschau");
    expect(zeig({ sitz: { zugangRolle: "planer", person: { id: "l1", rolle: "leitung" }, mandant } })).toBe("");
    expect(zeig({ sitz: { zugangRolle: "mitarbeiter", person: { id: "l1", rolle: "leitung" }, mandant } })).toBe("");
  });
});
