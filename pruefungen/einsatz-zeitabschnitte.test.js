/* ==========================================================================
   N08C-EINSAETZE (Betreiberbeschluss 2026-12-11): zusammenhängende Einsätze, intern zeitabschnittsbezogen ausgewertet.
   Feste Uhr, synthetische Daten, nur lesende Rechnung (kein Schreibweg, kein Schalter). Zeitgrundlage UTC, Rechnung in
   Europe/Berlin. Prüft: Tageswechsel, Monats- und Jahreswechsel, beide Umstellungsnächte, Standort-Feiertage, Pausen
   (Zeiten und Summe), Nacht-/Sonntags-/Feiertagsanteile, ArbZG-Befunde, Ruhezeit ab tatsächlichem Ende, Monatsschutz,
   Stempel-/Erfassungsbrücke, Vorschläge und Schattenvergleich.
   Zuordnung zu den offenen Fällen L6a-L6g in w209-n08c-lange-einsaetze.test.js: L6a/L6d/L6e/L6g hier (Auswertung);
   L6b/L6f gehören zum Schreibweg (N08C-REST, nicht Teil dieses Pakets).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { einsatzAuswerten, ruheNachEinsatz, ruheFolge, einsatzAbschlussSperre, einsatzAusStempel, einsatzAusErfassung,
  einsatzVorschlaege, EINSATZ_FEHLER, EINSATZ_BEFUND, EINSATZ_HARTGRENZE_TAGE } from "../server/lib/einsatz.mjs";
import { jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import { schattenMonat } from "../server/lib/einsatz-schatten.mjs";
import { feiertag } from "../server/lib/feiertage.mjs";

const codes = (a) => a.befunde.map((b) => b.code);
const fuerLand = (land) => (t) => feiertag(t, land);
const KEIN_FEIERTAG = () => null;

describe("Einsatz: Eingabe und Fehler (nie raten)", () => {
  it("verlangt vollständige Zeitpunkte mit Versatz", () => {
    for (const s of ["2026-12-01T10:00", "2026-12-01", "10:00", 5, null, undefined])
      expect(einsatzAuswerten({ startAm: s, endeAm: "2026-12-01T12:00:00Z" }).fehler, String(s)).toBe(EINSATZ_FEHLER.ZEIT_UNGUELTIG);
    expect(einsatzAuswerten(null).fehler).toBe(EINSATZ_FEHLER.ZEIT_UNGUELTIG);
  });
  it("Ende nicht nach Beginn, über der Hartgrenze, unbekannte Zone", () => {
    expect(einsatzAuswerten({ startAm: "2026-12-01T10:00:00Z", endeAm: "2026-12-01T10:00:00Z" }).fehler).toBe(EINSATZ_FEHLER.ENDE_VOR_BEGINN);
    expect(einsatzAuswerten({ startAm: "2026-12-01T10:00:00Z", endeAm: "2026-12-01T09:00:00Z" }).fehler).toBe(EINSATZ_FEHLER.ENDE_VOR_BEGINN);
    expect(einsatzAuswerten({ startAm: "2026-12-01T00:00:00Z", endeAm: `2026-12-${String(1 + EINSATZ_HARTGRENZE_TAGE).padStart(2, "0")}T00:01:00Z` }).fehler).toBe(EINSATZ_FEHLER.UNPLAUSIBEL);
    expect(einsatzAuswerten({ startAm: "2026-12-01T10:00:00Z", endeAm: "2026-12-01T12:00:00Z" }, { zone: "Mars/Basis" }).fehler).toBe(EINSATZ_FEHLER.ZONE_UNBEKANNT);
  });
  it("Pausen: Überlappung, Umkehr, zu lang und falsche Form sind ungültig", () => {
    const e = { startAm: "2026-12-01T08:00:00Z", endeAm: "2026-12-01T16:00:00Z" };
    const p = (von, bis) => ({ von: `2026-12-01T${von}:00Z`, bis: `2026-12-01T${bis}:00Z` });
    expect(einsatzAuswerten({ ...e, pausen: [p("10:00", "10:30"), p("10:20", "10:40")] }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ ...e, pausen: [p("10:30", "10:00")] }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ ...e, pausen: "x" }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ ...e, pauseMin: 480 }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ ...e, pauseMin: -1 }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
    expect(einsatzAuswerten({ ...e, pauseMin: 30.5 }).fehler).toBe(EINSATZ_FEHLER.PAUSE_UNGUELTIG);
  });
});

describe("Einsatz: Tageswechsel, Nacht und Wochentag (Winterzeit)", () => {
  it("ein Nachtdienst Fr 22:00 bis Sa 06:00 Ortszeit wird an der Mitternacht geteilt; Summe = wirkliche Dauer", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-04T21:00:00Z", endeAm: "2026-12-05T05:00:00Z", pauseMin: 30 }, { feiertag: KEIN_FEIERTAG });
    expect(a.ok).toBe(true);
    expect(a.abschnitte.map((x) => [x.tag, x.anwesenheitMin, x.klasse])).toEqual([["2026-12-04", 120, "werktag"], ["2026-12-05", 360, "samstag"]]);
    expect(a.anwesenheitMin).toBe(480);
    expect(a.pauseMin).toBe(30);
    expect(a.arbeitMin).toBe(450);
    expect(a.summen.zuschlag.anwesenheit).toEqual({ nacht: 420, sonntag: 0, feiertag: 0, samstag: 360 });
  });
  it("Nacht nur im Fenster 23:00 bis 06:00 (Beginn 22:00 Ortszeit: die erste Stunde zählt nicht)", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-02T21:00:00Z", endeAm: "2026-12-03T05:00:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.summen.zuschlag.anwesenheit.nacht).toBe(420);
  });
  it("Sonntag wird als Sonntag gezählt, ein Feiertag auf einem Sonntag als Feiertag (nie doppelt)", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-05T23:00:00Z", endeAm: "2026-12-06T07:00:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.summen.zuschlag.anwesenheit.sonntag).toBe(420 + 60);
    const b = einsatzAuswerten({ startAm: "2026-12-05T23:00:00Z", endeAm: "2026-12-06T07:00:00Z", pauseMin: 0 }, { feiertag: (t) => (t === "2026-12-06" ? "Test" : null) });
    expect(b.summen.zuschlag.anwesenheit).toMatchObject({ sonntag: 0, feiertag: 480 });
  });
  it("Einsatz über 24 Stunden bleibt ein Einsatz: 07:00 bis 09:30 des Folgetags (L6a), Befund 24 h, Tagesgrenze sichtbar", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-03T08:30:00Z", pauseMin: 60 }, { feiertag: KEIN_FEIERTAG });
    expect(a.anwesenheitMin).toBe(26.5 * 60);
    expect(a.abschnitte).toHaveLength(2);
    expect(codes(a)).toEqual(expect.arrayContaining([EINSATZ_BEFUND.UEBER_24H, EINSATZ_BEFUND.TAGESGRENZE]));
  });
  it("lange Einsätze über mehrere Tage: jeder Kalendertag genau einmal, nichts doppelt (L6g)", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-01T10:00:00Z", endeAm: "2026-12-04T10:30:00Z", pauseMin: 90 }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.map((x) => x.tag)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(a.abschnitte.reduce((s, x) => s + x.anwesenheitMin, 0)).toBe(72 * 60 + 30);
    expect(a.abschnitte.reduce((s, x) => s + x.pauseMin, 0)).toBe(90);
    expect(codes(a)).toContain(EINSATZ_BEFUND.UEBER_GRENZE);
  });
});

describe("Einsatz: Zeitumstellung (wirkliche Zeit, nicht Wanduhr)", () => {
  it("Frühjahr 2026-03-29: der Tag hat 23 Stunden; Sa 23:00 bis So 10:00 Ortszeit sind 10 Stunden", () => {
    const a = einsatzAuswerten({ startAm: "2026-03-28T22:00:00Z", endeAm: "2026-03-29T08:00:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.map((x) => [x.tag, x.anwesenheitMin, x.tagLaengeMin, x.klasse])).toEqual([["2026-03-28", 60, 1440, "samstag"], ["2026-03-29", 540, 1380, "sonntag"]]);
    expect(a.anwesenheitMin).toBe(600);
    /* Nacht am 29.: 00:00 bis 06:00 Ortszeit = 5 wirkliche Stunden (eine Stunde fällt aus) */
    expect(a.abschnitte[1].nachtAnwesenheitMin).toBe(300);
    expect(a.abschnitte[0].nachtAnwesenheitMin).toBe(60);
    expect(codes(a)).toContain(EINSATZ_BEFUND.UMSTELLUNG);
  });
  it("Herbst 2026-10-25: der Tag hat 25 Stunden; Sa 22:00 bis So 09:00 Ortszeit sind 12 Stunden", () => {
    const a = einsatzAuswerten({ startAm: "2026-10-24T20:00:00Z", endeAm: "2026-10-25T08:00:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.map((x) => [x.tag, x.anwesenheitMin, x.tagLaengeMin, x.klasse])).toEqual([["2026-10-24", 120, 1440, "samstag"], ["2026-10-25", 600, 1500, "sonntag"]]);
    expect(a.anwesenheitMin).toBe(720);
    /* Nacht am 25.: 00:00 bis 06:00 Ortszeit = 7 wirkliche Stunden (die Stunde 02:00 gibt es zweimal) */
    expect(a.abschnitte[1].nachtAnwesenheitMin).toBe(420);
    expect(a.summen.zuschlag.anwesenheit.sonntag).toBe(600);
  });
  it("ein Einsatz ganz innerhalb der Umstellungsstunde: wirkliche Minuten, keine Wanduhrdifferenz", () => {
    /* 00:30Z bis 01:30Z im Herbst = 02:30 CEST bis 02:30 CET: Wanduhr 0 min, wirklich 60 min */
    const a = einsatzAuswerten({ startAm: "2026-10-25T00:30:00Z", endeAm: "2026-10-25T01:30:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.anwesenheitMin).toBe(60);
  });
});

describe("Einsatz: Monats- und Jahreswechsel", () => {
  it("Monatswechsel 31.10. auf 01.11.: Anteile je Monat getrennt, Summen stimmen, Befund", () => {
    const a = einsatzAuswerten({ startAm: "2026-10-31T21:00:00Z", endeAm: "2026-11-01T05:00:00Z", pauseMin: 30 }, { feiertag: fuerLand("BY") });
    expect(a.monate).toEqual(["2026-10", "2026-11"]);
    expect(a.jeMonat["2026-10"]).toMatchObject({ anwesenheitMin: 120, pauseMin: 8, arbeitMin: 112 });
    expect(a.jeMonat["2026-11"]).toMatchObject({ anwesenheitMin: 360, pauseMin: 22, arbeitMin: 338 });
    expect(a.jeMonat["2026-11"].zuschlag.anwesenheit).toMatchObject({ feiertag: 360, nacht: 360 });   // Allerheiligen in Bayern
    expect(a.jeMonat["2026-10"].zuschlag.anwesenheit).toMatchObject({ samstag: 120, nacht: 60 });
    expect(a.summen.pauseMin).toBe(30);
    expect(codes(a)).toContain(EINSATZ_BEFUND.MONATSWECHSEL);
  });
  it("derselbe Einsatz in Berlin: 01.11. ist Sonntag, kein Feiertag (Standort entscheidet)", () => {
    const a = einsatzAuswerten({ startAm: "2026-10-31T21:00:00Z", endeAm: "2026-11-01T05:00:00Z", pauseMin: 30 }, { feiertag: fuerLand("BE") });
    expect(a.jeMonat["2026-11"].zuschlag.anwesenheit).toMatchObject({ feiertag: 0, sonntag: 360 });
  });
  it("Jahreswechsel 31.12.2026 auf 01.01.2027: zwei Monate, zwei Jahre, Neujahr ist Feiertag", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-31T22:00:00Z", endeAm: "2027-01-01T06:00:00Z", pauseMin: 0 }, { feiertag: fuerLand("NW") });
    expect(a.monate).toEqual(["2026-12", "2027-01"]);
    expect(a.abschnitte.map((x) => [x.tag, x.anwesenheitMin, x.klasse])).toEqual([["2026-12-31", 60, "werktag"], ["2027-01-01", 420, "feiertag"]]);
    expect(a.summen.zuschlag.anwesenheit.nacht).toBe(60 + 360);
  });
  it("Schaltjahr: 28.02. auf 29.02.2028 und 29.02. auf 01.03.", () => {
    const a = einsatzAuswerten({ startAm: "2028-02-28T21:00:00Z", endeAm: "2028-03-01T05:00:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.map((x) => x.tag)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(a.monate).toEqual(["2028-02", "2028-03"]);
  });
  it("Ende genau um Mitternacht Ortszeit (23:00Z) erzeugt keinen leeren Folgetag; eine Minute später schon", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-04T20:00:00Z", endeAm: "2026-12-04T23:00:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.map((x) => [x.tag, x.anwesenheitMin])).toEqual([["2026-12-04", 180]]);
    const b = einsatzAuswerten({ startAm: "2026-12-04T20:00:00Z", endeAm: "2026-12-04T23:01:00Z", pauseMin: 0 }, { feiertag: KEIN_FEIERTAG });
    expect(b.abschnitte.map((x) => [x.tag, x.anwesenheitMin])).toEqual([["2026-12-04", 180], ["2026-12-05", 1]]);
  });
  it("Tageswechsel folgt der Betriebszone, nicht UTC: 22:30Z ist schon der nächste Berliner Tag; andere Zonen sind (noch) nicht zugelassen", () => {
    const e = { startAm: "2026-12-01T22:30:00Z", endeAm: "2026-12-02T01:30:00Z", pauseMin: 0 };
    expect(einsatzAuswerten(e, { zone: "Europe/Berlin", feiertag: KEIN_FEIERTAG }).abschnitte.map((x) => x.tag)).toEqual(["2026-12-01", "2026-12-02"]);   // 23:30 bis 02:30 Ortszeit
    /* offene Fachfrage: weitere Betriebszonen (ERLAUBTE_ZONEN) gibt es erst nach Entscheidung E1; bis dahin fail-closed */
    expect(einsatzAuswerten(e, { zone: "UTC", feiertag: KEIN_FEIERTAG }).fehler).toBe(EINSATZ_FEHLER.ZONE_UNBEKANNT);
  });
});

describe("Einsatz: Pausen und Vergütungsbasis getrennt von der Arbeitszeit (L6e)", () => {
  const e = { startAm: "2026-12-04T22:00:00Z", endeAm: "2026-12-05T08:00:00Z" };   // 23:00 bis 09:00 Ortszeit
  it("tatsächliche Pausen werden an der Mitternacht geteilt", () => {
    const a = einsatzAuswerten({ ...e, pausen: [{ von: "2026-12-04T22:50:00Z", bis: "2026-12-04T23:10:00Z" }, { von: "2026-12-05T03:00:00Z", bis: "2026-12-05T03:30:00Z", bezahlt: true }] }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.map((x) => [x.tag, x.pauseMin])).toEqual([["2026-12-04", 10], ["2026-12-05", 40]]);
    expect(a.pauseMin).toBe(50);
    expect(a.arbeitMin).toBe(600 - 50);                                // ArbZG: jede Ruhepause zählt nicht als Arbeitszeit
    expect(a.verguetungMin).toBe(600 - 20);                            // Vorgabe: nur unbezahlte Pausen abgezogen
    expect(a.befunde.map((b) => b.code)).not.toContain(EINSATZ_BEFUND.PAUSE_LAGE_UNBEKANNT);   // kollision-ok: Kurzcode
  });
  it("Pausenabzug der Vergütung ist konfigurierbar (alle, keine, unbezahlte) — Fachregel offen (P2-23)", () => {
    const p = { ...e, pausen: [{ von: "2026-12-05T03:00:00Z", bis: "2026-12-05T03:30:00Z", bezahlt: true }, { von: "2026-12-05T05:00:00Z", bis: "2026-12-05T05:20:00Z" }] };
    expect(einsatzAuswerten(p, { pausenAbzug: "alle", feiertag: KEIN_FEIERTAG }).verguetungMin).toBe(550);
    expect(einsatzAuswerten(p, { pausenAbzug: "keine", feiertag: KEIN_FEIERTAG }).verguetungMin).toBe(600);
    expect(einsatzAuswerten(p, { feiertag: KEIN_FEIERTAG }).verguetungMin).toBe(580);
    expect(einsatzAuswerten(p, { pausenAbzug: "alle", feiertag: KEIN_FEIERTAG }).arbeitMin).toBe(550);   // Arbeitszeit unabhängig
  });
  it("Pause in der Nacht mindert die Nacht-Arbeitszeit, nicht die Nacht-Anwesenheit", () => {
    const a = einsatzAuswerten({ ...e, pausen: [{ von: "2026-12-05T03:00:00Z", bis: "2026-12-05T03:30:00Z" }] }, { feiertag: KEIN_FEIERTAG });
    expect(a.summen.zuschlag.anwesenheit.nacht).toBe(420);
    expect(a.summen.zuschlag.arbeitszeit.nacht).toBe(420 - 30);
  });
  it("nur die Pausensumme: gleichmäßig nach Anwesenheit verteilt, Summe exakt, Annahme als Hinweis", () => {
    const a = einsatzAuswerten({ ...e, pauseMin: 45 }, { feiertag: KEIN_FEIERTAG });
    expect(a.abschnitte.reduce((s, x) => s + x.pauseMin, 0)).toBe(45);
    expect(codes(a)).toContain(EINSATZ_BEFUND.PAUSE_LAGE_UNBEKANNT);
    expect(a.befunde.find((b) => b.code === EINSATZ_BEFUND.PAUSE_LAGE_UNBEKANNT).art).toBe("hinweis");
  });
  it("ohne Pausenangabe: sichtbare Warnung, gerechnet ohne Pause", () => {
    const a = einsatzAuswerten(e, { feiertag: KEIN_FEIERTAG });
    expect(a.pauseMin).toBe(0);
    expect(a.befunde.find((b) => b.code === EINSATZ_BEFUND.PAUSE_ANGABE_FEHLT).art).toBe("warnung");
  });
  it("eine Pause außerhalb des Einsatzes zählt nicht und wird gemeldet; eine hineinragende nur anteilig", () => {
    const a = einsatzAuswerten({ ...e, pausen: [{ von: "2026-12-04T20:00:00Z", bis: "2026-12-04T21:00:00Z" }, { von: "2026-12-04T21:45:00Z", bis: "2026-12-04T22:15:00Z" }] }, { feiertag: KEIN_FEIERTAG });
    expect(a.pauseMin).toBe(15);
    expect(codes(a).filter((c) => c === EINSATZ_BEFUND.PAUSE_AUSSERHALB)).toHaveLength(2);
  });
  it("gesetzliche Mindestpause (§ 4 ArbZG) bleibt Befund, auch bei langen Einsätzen", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T16:30:00Z", pauseMin: 20 }, { feiertag: KEIN_FEIERTAG });
    expect(codes(a)).toContain(EINSATZ_BEFUND.PAUSE_ZU_KURZ);
    const b = einsatzAuswerten({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T16:30:00Z", pauseMin: 45 }, { feiertag: KEIN_FEIERTAG });
    expect(codes(b)).not.toContain(EINSATZ_BEFUND.PAUSE_ZU_KURZ);   // kollision-ok: Kurzcode
  });
});

describe("Einsatz: gesetzliche Befunde werden nie unterdrückt (L6c)", () => {
  it("mehr als 10 Stunden Arbeitszeit: Befund TAGESGRENZE ohne Bewertung einer Ausnahme", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T18:30:00Z", pauseMin: 30 }, { feiertag: KEIN_FEIERTAG });
    const b = a.befunde.find((x) => x.code === EINSATZ_BEFUND.TAGESGRENZE);
    expect(b.art).toBe("warnung");
    expect(b.text).toMatch(/Keine Bewertung einer Ausnahme/);
  });
  it("genau 10 Stunden Arbeitszeit: kein Befund; die Grenze ist nicht durch Optionen abschaltbar", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T16:45:00Z", pauseMin: 45 }, { feiertag: KEIN_FEIERTAG, maxStunden: null });
    expect(codes(a)).not.toContain(EINSATZ_BEFUND.TAGESGRENZE);   // kollision-ok: Kurzcode
    const b = einsatzAuswerten({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T18:30:00Z", pauseMin: 30 }, { feiertag: KEIN_FEIERTAG, maxStunden: null, pausenAbzug: "keine" });
    expect(codes(b)).toContain(EINSATZ_BEFUND.TAGESGRENZE);
  });
  it("ohne Standort gibt es keinen stillen Feiertag, sondern einen Befund", () => {
    const a = einsatzAuswerten({ startAm: "2026-12-25T08:00:00Z", endeAm: "2026-12-25T16:00:00Z", pauseMin: 30 });
    expect(codes(a)).toContain(EINSATZ_BEFUND.FEIERTAG_UNBEKANNT);
    expect(a.summen.zuschlag.anwesenheit.feiertag).toBe(0);
  });
  it("Jugendliche: strengere Pausenpflicht (§ 11 JArbSchG)", () => {
    const e = { startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T11:30:00Z", pauseMin: 0 };
    expect(codes(einsatzAuswerten(e, { feiertag: KEIN_FEIERTAG }))).not.toContain(EINSATZ_BEFUND.PAUSE_ZU_KURZ);   // kollision-ok: Kurzcode
    expect(codes(einsatzAuswerten(e, { feiertag: KEIN_FEIERTAG, jugendlich: true }))).toContain(EINSATZ_BEFUND.PAUSE_ZU_KURZ);
  });
});

describe("Ruhezeit ab dem tatsächlichen Dienstende", () => {
  it("verlängerter Einsatz verkürzt die Ruhe bis zum nächsten Plan-Beginn; unter 11 Stunden ist unterschritten", () => {
    /* geplant bis 06:00, tatsächlich bis 09:30 Ortszeit; nächster Beginn 18:00 */
    const geplant = ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T17:00:00Z");
    const tatsaechlich = ruheNachEinsatz("2026-12-03T08:30:00Z", "2026-12-03T17:00:00Z");
    expect(geplant).toMatchObject({ bewertbar: true, stunden: 12, unterschritten: false });
    expect(tatsaechlich).toMatchObject({ bewertbar: true, stunden: 8.5, noetigStunden: 11, unterschritten: true });
  });
  it("genau 11 Stunden sind ausreichend, eine Minute weniger nicht", () => {
    expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:00:00Z").unterschritten).toBe(false);
    expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T15:59:00Z").unterschritten).toBe(true);
  });
  it("Umstellungsnacht: die wirkliche Ruhe, nicht die Wanduhr (Ende So 02:30 CEST, Beginn 13:30 CET)", () => {
    /* Ende 00:30Z (02:30 CEST), Beginn 12:30Z (13:30 CET): Wanduhr 11 h, wirklich 12 h; Frühjahr umgekehrt */
    expect(ruheNachEinsatz("2026-10-25T00:30:00Z", "2026-10-25T12:30:00Z").stunden).toBe(12);
    /* Ende 23:30Z (00:30 CET am 29.3.), Beginn 09:30Z (11:30 CEST): Wanduhr 11 h, wirklich 10 h */
    const f = ruheNachEinsatz("2026-03-28T23:30:00Z", "2026-03-29T09:30:00Z");
    expect(f.stunden).toBe(10);
    expect(f.unterschritten).toBe(true);
  });
  it("die Einstellung kann die Grenze nur anheben, nie unter 11 Stunden senken", () => {
    expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T14:00:00Z", { einstellung: 8 }).noetigStunden).toBe(11);
    expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T17:00:00Z", { einstellung: 13 }).unterschritten).toBe(true);
    expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T17:00:00Z", { einstellung: "kaputt" }).noetigStunden).toBe(11);
  });
  it("Überschneidung: eigener sichtbarer Befund, keine Bewertung (C-2)", () => {
    const r = ruheNachEinsatz("2026-12-03T18:00:00Z", "2026-12-03T17:00:00Z");
    expect(r).toMatchObject({ bewertbar: false, befund: { art: "warnung", code: EINSATZ_BEFUND.UEBERSCHNEIDUNG } });
    expect("unterschritten" in r).toBe(false);
    expect(ruheNachEinsatz("2026-12-03T18:00:00Z", "2026-12-03T18:00:00Z").bewertbar).toBe(true);   // genau anschließend: Ruhe 0, unterschritten
    expect(ruheNachEinsatz("2026-12-03T18:00:00Z", "2026-12-03T18:00:00Z").unterschritten).toBe(true);
    const f = ruheFolge([{ startAm: "2026-12-03T05:00:00Z", endeAm: "2026-12-03T20:00:00Z" }, { startAm: "2026-12-03T18:00:00Z", endeAm: "2026-12-03T23:00:00Z" }]);
    expect(f[0].befund.code).toBe(EINSATZ_BEFUND.UEBERSCHNEIDUNG);
  });
  it("fehlende Zeiten sind nicht bewertbar, nie „in Ordnung“", () => {
    for (const [a, b] of [[null, "2026-12-03T17:00:00Z"], ["2026-12-03T05:00:00Z", undefined], ["2026-12-03T05:00", "2026-12-03T17:00:00Z"]]) {
      const r = ruheNachEinsatz(a, b);
      expect(r.bewertbar).toBe(false);
      expect("unterschritten" in r).toBe(false);
    }
  });
  it("ruheFolge sortiert nach Beginn und überspringt Unlesbares", () => {
    const f = ruheFolge([{ startAm: "2026-12-04T05:00:00Z", endeAm: "2026-12-04T13:00:00Z" }, { startAm: "x", endeAm: "y" }, { startAm: "2026-12-03T05:00:00Z", endeAm: "2026-12-03T13:00:00Z" }]);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ stunden: 16, unterschritten: false, nach: "2026-12-03T13:00:00Z", vor: "2026-12-04T05:00:00Z" });
  });
  describe("PB-33 / JArbSchG § 13: harte 12-h-Sperre für Jugendliche (E7.2)", () => {
    const S = "CENTRIC_JARBSCHG13_HINWEIS";
    afterEach(() => { delete process.env[S]; jugendfreizeitSetzen(undefined); });

    it("Schalter aus: harte 12-h-Sperre gilt trotzdem für jugendlich: true und 11,5 h", () => {
      const r = ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:30:00Z", { jugendlich: true });
      expect(r).toMatchObject({
        bewertbar: true, stunden: 11.5, noetigStunden: 12, unterschritten: true,
        befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
      });
      expect(r.befund.text).toContain("Sperre (§ 13 JArbSchG)");
    });

    it("Schalter an: harte Sperre (art schutz, schwere danger) unter 12 h; ab 12 h und für Erwachsene keiner", () => {
      process.env[S] = "true";
      expect(EINSATZ_BEFUND.JUGEND_FREIZEIT).toBe("EINSATZ_JUGEND_FREIZEIT");
      const r115 = ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:30:00Z", { jugendlich: true });
      expect(r115).toMatchObject({
        bewertbar: true, stunden: 11.5, noetigStunden: 12, unterschritten: true,
        befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
      });
      expect(r115.befund.text).toContain("§ 13 JArbSchG");
      expect(r115.befund.text).toContain("Sperre");
      expect(r115.befund.text).toContain("11,5 h");

      expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:00:00Z", { jugendlich: true }).befund)
        .toMatchObject({ art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT });
      expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:59:00Z", { jugendlich: true }).befund)
        .toMatchObject({ art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT });
      expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T17:00:00Z", { jugendlich: true }).befund).toBeUndefined();
      expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:30:00Z").befund).toBeUndefined();
      expect(ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:30:00Z", { jugendlich: false }).befund).toBeUndefined();
    });

    it("unter 11 h (auch mit einstellung: 8) oder strengerer Betriebsgrenze bleibt unterschritten true mit §-13-Sperrbefund", () => {
      process.env[S] = "true";
      const r105 = ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T15:30:00Z", { einstellung: 8, jugendlich: true });
      expect(r105).toMatchObject({
        bewertbar: true, stunden: 10.5, noetigStunden: 12, unterschritten: true,
        befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
      });

      const r115Hoch = ruheNachEinsatz("2026-12-03T05:00:00Z", "2026-12-03T16:30:00Z", { einstellung: 13, jugendlich: true });
      expect(r115Hoch).toMatchObject({
        bewertbar: true, stunden: 11.5, noetigStunden: 13, unterschritten: true,
        befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
      });
    });

    it("ruheFolge gibt opt.jugendlich weiter und erlaubt je Einsatz einen eigenen Stand (z. B. 18. Geburtstag)", () => {
      process.env[S] = "true";
      const folgeOpt = ruheFolge([
        { startAm: "2026-12-03T05:00:00Z", endeAm: "2026-12-03T13:00:00Z" },
        { startAm: "2026-12-04T00:30:00Z", endeAm: "2026-12-04T08:30:00Z" },
      ], { jugendlich: true });
      expect(folgeOpt[0]).toMatchObject({ stunden: 11.5, unterschritten: true, befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT } });

      const folgeProEinsatz = ruheFolge([
        { startAm: "2026-12-03T05:00:00Z", endeAm: "2026-12-03T13:00:00Z", jugendlich: true },
        { startAm: "2026-12-04T00:30:00Z", endeAm: "2026-12-04T08:30:00Z", jugendlich: false },
        { startAm: "2026-12-04T12:00:00Z", endeAm: "2026-12-04T20:00:00Z" },
      ]);
      expect(folgeProEinsatz[0].befund).toMatchObject({ art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT });
      expect(folgeProEinsatz[1].befund).toBeUndefined();

      const folgeUeberschrieben = ruheFolge([
        { startAm: "2026-12-03T05:00:00Z", endeAm: "2026-12-03T13:00:00Z", jugendlich: false },
        { startAm: "2026-12-04T00:30:00Z", endeAm: "2026-12-04T08:30:00Z" },
      ], { jugendlich: true });
      expect(folgeUeberschrieben[0].befund).toBeUndefined();
    });
  });
});

describe("Schutz abgeschlossener Monate", () => {
  const zu = (monate, lohn = []) => ({ monatsabschluss: Object.fromEntries([...monate.map((x) => [x, { abgeschlossen: true }]), ...lohn.map((x) => [x, { abgeschlossen: true, lohnexportiert: true }])]) });
  it("offene Monate: keine Sperre", () => {
    expect(einsatzAbschlussSperre(zu([]), "2026-10-31T21:00:00Z", "2026-11-01T05:00:00Z")).toBeNull();
  });
  it("ein abgeschlossener Beginn-Monat sperrt", () => {
    const s = einsatzAbschlussSperre(zu(["2026-10"]), "2026-10-31T21:00:00Z", "2026-11-01T05:00:00Z");
    expect(s).toMatchObject({ status: 409, code: "MONAT_ABGESCHLOSSEN", monat: "2026-10" });
  });
  it("ein Einsatz läuft nie still in einen abgeschlossenen Folgemonat (Beginn im offenen Monat)", () => {
    const s = einsatzAbschlussSperre(zu(["2026-11"]), "2026-10-31T21:00:00Z", "2026-11-01T05:00:00Z");
    expect(s).toMatchObject({ status: 409, monat: "2026-11" });
  });
  it("ein abgeschlossener Monat in der Mitte eines langen Einsatzes wird gefunden", () => {
    const s = einsatzAbschlussSperre(zu(["2026-02"]), "2026-01-31T10:00:00Z", "2026-02-01T10:00:00Z");
    expect(s).toMatchObject({ monat: "2026-02" });
  });
  it("Ende genau um Mitternacht Ortszeit berührt den Folgemonat nicht", () => {
    expect(einsatzAbschlussSperre(zu(["2026-11"]), "2026-10-31T20:00:00Z", "2026-10-31T23:00:00Z")).toBeNull();
    expect(einsatzAbschlussSperre(zu(["2026-11"]), "2026-10-31T20:00:00Z", "2026-10-31T23:01:00Z")).toMatchObject({ monat: "2026-11" });
  });
  it("Monat nach Lohnexport: dieselbe Sperre mit dem Hinweis auf den Korrekturprozess", () => {
    const s = einsatzAbschlussSperre(zu([], ["2026-10"]), "2026-10-31T21:00:00Z", "2026-11-01T05:00:00Z");
    expect(s).toMatchObject({ code: "MONAT_ABGESCHLOSSEN", lohnexportiert: true });
  });
  it("Monat nach Ortszeit, nicht nach UTC: 31.10. 23:30 UTC liegt schon im 01.11. Berlin", () => {
    expect(einsatzAbschlussSperre(zu(["2026-11"]), "2026-10-31T23:30:00Z", "2026-11-01T02:00:00Z")).toMatchObject({ monat: "2026-11" });
    expect(einsatzAbschlussSperre(zu(["2026-10"]), "2026-10-31T23:30:00Z", "2026-11-01T02:00:00Z")).toBeNull();
  });
  it("lange Spanne: ein abgeschlossener Monat weit hinten wird gefunden oder die Spanne fail-closed abgewiesen (B-1)", () => {
    /* 2027-01-01 bis 2027-02-10 (40 Tage): früher null (Deckel nach 16 Tagen), jetzt nie „nicht gesperrt“ */
    const s = einsatzAbschlussSperre(zu(["2027-02"]), "2026-12-31T23:00:00Z", "2027-02-10T10:00:00Z");
    expect(s).not.toBeNull();
    expect(s).toMatchObject({ status: 422, code: EINSATZ_FEHLER.UNPLAUSIBEL });
    /* 2027-01-20 bis 2027-02-10 (21 Tage) liegt ebenfalls über der Hartgrenze */
    expect(einsatzAbschlussSperre(zu(["2027-02"]), "2027-01-20T10:00:00Z", "2027-02-10T10:00:00Z")).toMatchObject({ status: 422 });
    /* innerhalb der Hartgrenze (14 Tage) wird bis zum letzten Tag geprüft */
    expect(einsatzAbschlussSperre(zu(["2027-02"]), "2027-01-28T10:00:00Z", "2027-02-10T10:00:00Z")).toMatchObject({ status: 409, code: "MONAT_ABGESCHLOSSEN", monat: "2027-02" });
    expect(einsatzAbschlussSperre(zu(["2027-02"]), "2027-01-27T10:00:00Z", "2027-02-10T09:59:00Z")).toMatchObject({ status: 409, monat: "2027-02" });
    expect(einsatzAbschlussSperre(zu(["2027-03"]), "2027-02-27T10:00:00Z", "2027-03-01T05:00:00Z")).toMatchObject({ monat: "2027-03" });
    expect(einsatzAbschlussSperre(zu([]), "2027-01-28T10:00:00Z", "2027-02-10T10:00:00Z")).toBeNull();
  });
  it("Grenzfall: genau 14 Tage sind zulässig und werden vollständig geprüft, eine Minute mehr nicht", () => {
    expect(einsatzAbschlussSperre(zu(["2027-01"]), "2027-01-01T00:00:00Z", "2027-01-15T00:00:00Z")).toMatchObject({ status: 409, monat: "2027-01" });
    expect(einsatzAbschlussSperre(zu([]), "2027-01-01T00:00:00Z", "2027-01-15T00:00:00Z")).toBeNull();
    expect(einsatzAbschlussSperre(zu([]), "2027-01-01T00:00:00Z", "2027-01-15T00:01:00Z")).toMatchObject({ status: 422, code: EINSATZ_FEHLER.UNPLAUSIBEL });
    /* 14 Tage, aber Beginn spät am Abend: 15 angeschnittene Kalendertage, der letzte wird noch geprüft */
    expect(einsatzAbschlussSperre(zu(["2027-02"]), "2027-01-27T23:30:00Z", "2027-02-10T23:30:00Z")).toMatchObject({ status: 409, monat: "2027-02" });
  });
  it("ungültige Zeitpunkte: keine stille Freigabe", () => {
    expect(einsatzAbschlussSperre(zu([]), "x", "y")).toMatchObject({ status: 422 });
  });
  it("die Auswertung selbst verändert den Betrieb nicht (lesend)", () => {
    const m = zu(["2026-10"]);
    const vor = JSON.stringify(m);
    einsatzAbschlussSperre(m, "2026-10-31T21:00:00Z", "2026-11-01T05:00:00Z");
    expect(JSON.stringify(m)).toBe(vor);
  });
});

describe("Brücken: Stempel, bestätigte Ist-Zeit, Zusammenführungsvorschlag", () => {
  it("Stempel mit startAm/endeAm liefert den Einsatz, sonst null", () => {
    expect(einsatzAusStempel({ startAm: "2026-12-02T06:00:00.000Z", endeAm: "2026-12-03T08:30:00.123Z", pause: 30 })).toMatchObject({ pauseMin: 30 });
    expect(einsatzAusStempel({ startAm: "2026-12-02T06:00:00.000Z" })).toBeNull();
    expect(einsatzAusStempel({ start: "08:00", ende: "10:00" })).toBeNull();
    expect(einsatzAusStempel(null)).toBeNull();
    expect(einsatzAusStempel({ startAm: "2026-12-02T06:00:00Z", endeAm: "2026-12-02T07:00:00Z", pause: -3 }).pauseMin).toBeNull();
  });
  it("bestätigte Ist-Zeit: Nachtdienst über Mitternacht, Umstellungsnacht rechnet wirklich", () => {
    const n = einsatzAusErfassung({ start: "22:00", ende: "06:00", bestaetigt: true, pause: 30 }, "2026-12-04");
    expect(n).toEqual({ startAm: "2026-12-04T21:00:00.000Z", endeAm: "2026-12-05T05:00:00.000Z", pauseMin: 30 });
    const f = einsatzAusErfassung({ start: "00:00", ende: "06:00", bestaetigt: true }, "2026-03-29");
    expect(f.endeAm).toBe("2026-03-29T04:00:00.000Z");                 // 5 wirkliche Stunden
    const h = einsatzAusErfassung({ start: "00:00", ende: "06:00", bestaetigt: true }, "2026-10-25");
    expect(h.endeAm).toBe("2026-10-25T05:00:00.000Z");                 // 7 wirkliche Stunden
  });
  it("nicht bestätigt, ohne Zeiten oder mit unmöglichem Tag: kein Einsatz", () => {
    expect(einsatzAusErfassung({ start: "08:00", ende: "10:00", bestaetigt: false }, "2026-12-04")).toBeNull();
    expect(einsatzAusErfassung({ start: null, ende: null, bestaetigt: true }, "2026-12-04")).toBeNull();
    expect(einsatzAusErfassung({ start: "08:00", ende: "10:00", bestaetigt: true }, "2026-02-30")).toBeNull();
  });
  it("Vorschlag: veralteter Beginn plus später gestempeltes Ende ohne Beginn; sonst nichts", () => {
    const m = { einstempeln: {
      "p1|2026-12-02": { start: "07:00", startAm: "2026-12-02T06:00:00.000Z", markierungen: ["KONFLIKT"], konfliktGrund: "vorgang_veraltet" },
      "p1|2026-12-03": { ende: "09:30", endeAm: "2026-12-03T08:30:00.000Z", markierungen: ["START_FEHLT"] },
      "p2|2026-12-02": { start: "07:00", startAm: "2026-12-02T06:00:00.000Z" },
      "p3|2026-12-02": { start: "07:00", startAm: "2026-12-02T06:00:00.000Z", markierungen: ["KONFLIKT"], konfliktGrund: "vorgang_veraltet" } } };
    expect(einsatzVorschlaege(m, "p1")).toEqual([{ personId: "p1", beginnTag: "2026-12-02", endeTag: "2026-12-03", startAm: "2026-12-02T06:00:00.000Z", endeAm: "2026-12-03T08:30:00.000Z", dauerMin: 1590 }]);
    expect(einsatzVorschlaege(m, "p2")).toEqual([]);
    expect(einsatzVorschlaege(m, "p3")).toEqual([]);
    expect(einsatzVorschlaege({}, "p1")).toEqual([]);
    const vor = JSON.stringify(m);
    einsatzVorschlaege(m, "p1");
    expect(JSON.stringify(m)).toBe(vor);
  });
  it("Vorschlag auch über mehr als einen Tag offen; ein neuer Beginn dazwischen beendet die Suche", () => {
    const offen = { start: "07:00", startAm: "2026-12-02T06:00:00.000Z" };
    const ende = { ende: "09:00", endeAm: "2026-12-05T08:00:00.000Z", markierungen: ["START_FEHLT"] };
    expect(einsatzVorschlaege({ einstempeln: { "p1|2026-12-02": offen, "p1|2026-12-05": ende } }, "p1"))
      .toMatchObject([{ beginnTag: "2026-12-02", endeTag: "2026-12-05", dauerMin: 74 * 60 }]);
    expect(einsatzVorschlaege({ einstempeln: { "p1|2026-12-02": offen, "p1|2026-12-03": { start: "06:00" }, "p1|2026-12-05": ende } }, "p1")).toEqual([]);
  });
});

describe("Schattenvergleich zur heutigen Monatsrechnung (nichts wird geschrieben)", () => {
  const person = { id: "p1", rolle: "mitarbeiter", status: "aktiv", bereich: "ALLE", wochenstunden: 40 };
  const betrieb = (er) => ({ id: "m1", bundesland: "BY", einheiten: [], personen: [person], erfassung: er, einstempeln: {} });
  it("Monatswechsel: die heutige Rechnung zählt alles im Monat des Schichttags, der Schatten teilt am Monatsende", () => {
    const m = betrieb({ "p1|2026-10-31": { start: "23:00", ende: "07:00", bestaetigt: true, pause: 0 } });
    const okt = schattenMonat(m, person, "2026-10");
    const nov = schattenMonat(m, person, "2026-11");
    /* Samstag 23:00 bis Sonntag 01.11. (Allerheiligen BY) 07:00: heute alles im Oktober; Schatten: 1 h Oktober, 7 h November */
    expect(okt.alt.nacht).toBe(7);
    expect(okt.neu.nacht).toBe(1);
    expect(nov.alt.nacht).toBe(0);
    expect(nov.neu.nacht).toBe(6);
    expect(nov.neu.feiertag).toBe(7);
    expect(okt.monatsuebergreifend).toEqual(["2026-10-31"]);
    expect(nov.monatsuebergreifend).toEqual(["2026-10-31"]);
    /* Summe über beide Monate gleich (nichts geht verloren oder wird doppelt gezählt) */
    expect(okt.neu.nacht + nov.neu.nacht).toBe(okt.alt.nacht + nov.alt.nacht);
    expect(okt.neu.sonntag + nov.neu.sonntag + okt.neu.feiertag + nov.neu.feiertag).toBe(7);
  });
  it("ohne Monatswechsel stimmen heutige und neue Rechnung überein (Winterzeit, Sommerzeit, Umstellungsnächte)", () => {
    const er = { "p1|2026-12-04": { start: "22:00", ende: "06:00", bestaetigt: true, pause: 30 }, "p1|2026-03-28": { start: "22:00", ende: "08:00", bestaetigt: true, pause: 0 },
      "p1|2026-10-24": { start: "22:00", ende: "09:00", bestaetigt: true, pause: 0 } };
    for (const mon of ["2026-12", "2026-03", "2026-10"]) {
      const s = schattenMonat(betrieb(er), person, mon);
      expect(s.abweichung, mon).toEqual({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 });
    }
  });
  it("nicht bestätigte Einträge und geteilte Dienste zählen nicht still: nicht bestätigt wird übergangen, geteilte werden ausgewiesen", () => {
    const m = betrieb({ "p1|2026-12-04": { start: "22:00", ende: "06:00", bestaetigt: false },
      "p1|2026-12-05": { start: "08:00", ende: "12:00", bestaetigt: true, zweiterAbschnitt: { start: "16:00", ende: "20:00" } } });
    const s = schattenMonat(m, person, "2026-12");
    expect(s.einsaetze).toBe(0);
    expect(s.ausgelassen).toBe(1);
  });
  it("liest nur und verlangt ein gültiges Monatsformat", () => {
    const m = betrieb({ "p1|2026-12-04": { start: "22:00", ende: "06:00", bestaetigt: true, pause: 0 } });
    const vor = JSON.stringify(m);
    schattenMonat(m, person, "2026-12");
    expect(JSON.stringify(m)).toBe(vor);
    expect(() => schattenMonat(m, person, "2026-13")).toThrow(RangeError);
  });
});
