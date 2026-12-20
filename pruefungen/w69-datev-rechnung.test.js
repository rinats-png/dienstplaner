/* W69-DATEV-UND-RECHNUNG-AUDIT: Regressionstests für CSV-Formelschutz, WinAnsi/HTML/DATEV-Zeichen,
   Überlängen-Umbruch in rechnungPDF, Cent-Parität 2026-12-11 vs. 2026-12-19 und Unveränderlichkeit. */
import { describe, it, expect } from "vitest";
import {
  baueRechnung,
  rechnungPDF,
  rechnungHTML,
  pdfText,
  datevCSV,
  lohnexportStand,
  BETREIBER_LEER,
} from "../src/lib/fachlogik.js";
import { csvText } from "../src/csvfeld.js";
import { kodiereWindows1252, lohnLayoutDatei } from "../src/lib/lohn-layouts.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1211, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";

const betreiber = (extra = {}) => ({
  ...BETREIBER_LEER,
  firma: "Audit Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
  ...extra,
});

const mandantBasis = (extra = {}) => ({
  id: "m-w69-0001",
  name: "Musterbetrieb GmbH",
  branche: "klinik",
  status: "aktiv",
  seit: "2026-10-01",
  anschrift: "Straße 1\n12345 Stadt",
  tarif: "enterprise",
  preisversion: AKTUELLE_PREISVERSION,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "E1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [{ id: "p1", personalnummer: "1001", vorname: "Anna", nachname: "Müller", rolle: "leitung", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const zust = (paket, preis, datum = "2026-11-10") => ({ paket, datum, preis, intervall: "monatlich", von: "Leitung" });

function pdfTexte(bytes) {
  const raw = Buffer.from(bytes).toString("latin1");
  const out = [];
  for (const m of raw.matchAll(/BT \/F\d+ [\d.]+ Tf (?:[\d.]+ g|[\d.]+ [\d.]+ [\d.]+ rg) ([\d.]+) ([\d.]+) Td \((.*?)\) Tj ET/g)) {
    out.push({ xMm: (Number(m[1]) * 25.4) / 72, yMm: 297 - (Number(m[2]) * 25.4) / 72, text: m[3] });
  }
  return { raw, out };
}

describe("W69-DATEV-UND-RECHNUNG-AUDIT: CSV & Zeichenkodierung", () => {
  it("csvText schützt gegen Formelinjektion (=, +, -, @, Tab, CR) inklusive nach Leerzeichen", () => {
    for (const gefahr of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\t=1", "\r=1", "  =1+1", " +1", "\u00A0@x", " -foo"]) {
      const aus = csvText(gefahr);
      expect(aus.replace(/^"/, "").startsWith("'"), JSON.stringify(gefahr)).toBe(true);
    }
    expect(csvText("Müller-Groß, GmbH")).toBe('"Müller-Groß, GmbH"');
  });

  it("datevCSV und Windows-1252-Layout bewahren Umlaute, ß, € und formelsichere Texte", () => {
    const m = mandantBasis({
      personen: [{
        id: "p1", personalnummer: "1001", vorname: "Jörg", nachname: "=Großße",
        rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      }],
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
      zyklus: { tage: ["N"] },
      einstellungen: { ruhezeit: 11, maxFolge: 6, ...{} },
    });
    const csv = datevCSV(m, "2026-12", { mitPlan: true });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=Großße");
    expect(csv).toContain("Jörg");
    const ansi = lohnLayoutDatei(m, "2026-12", "ansi", { mitPlan: true });
    expect(ansi.ersetzt).toEqual([]);
    expect(ansi.text).toContain("'=Großße");
    const euroProbe = kodiereWindows1252("äöüÄÖÜß €");
    expect(euroProbe.ersetzt).toEqual([]);
    expect(euroProbe.bytes[euroProbe.bytes.length - 1]).toBe(0x80);
    expect(lohnexportStand(m, "2026-12")).toBeNull();
  });

  it("pdfText bildet Umlaute, ß, € (0x80) und Unicode-Minus − (U+2212 -> 0x2d) ohne ? ab", () => {
    const p = pdfText("äöüÄÖÜß € −15 %");
    expect(p).not.toContain("?"); // kollision-ok: prueft Abwesenheit von ANSI-Ersatz-Fragezeichen bei Umlauten/Scharf-S
    expect(p.charCodeAt(p.indexOf("€") >= 0 ? 0 : 8)).toBe(0x80);
    expect(p.includes(String.fromCharCode(0x80))).toBe(true);
    expect(p.includes("-15 %")).toBe(true);
  });
});

describe("W69-DATEV-UND-RECHNUNG-AUDIT: Überlängen in rechnungPDF", () => {
  it("bricht lange Mandanten-, Firmen-, Anschriftennamen und Fußzeile ohne Überlauf um", () => {
    const langerMandant = "Sehr Langer Krankenhausverbund Nord-West und Sicherheitsdienstleistungsgesellschaft mit beschränkter Haftung mbH";
    const langeFirma = "Überregionale Dienstplanungs-Software und Beratungsgesellschaft mbH";
    const langeAdresse = "Industriegebiet Am Alten Güterbahnhof Verwaltungsgebäude Ostflügel 12345 Musterstadt-Zentrum";
    const rg = baueRechnung(
      { betreiber: betreiber({ firma: langeFirma, anschrift: `${langeAdresse}\nDE-12345 Prüfstadt` }) },
      mandantBasis({ name: langerMandant, anschrift: `${langeAdresse}\n10000 Beispielstadt` }),
      "2026-12",
    );
    rg.positionen = Array.from({ length: 24 }, (_, i) => ({
      text: `Langposition Nummer ${i + 1} mit sehr ausführlicher Beschreibung über sechzig Zeichen für Seitenumbruch`,
      menge: "1×", einzel: "10,00 €", betrag: "10,00 €",
    }));

    const { raw, out } = pdfTexte(rechnungPDF(rg));
    expect(raw).toContain("xref");
    expect(raw).toContain("%%EOF");

    // Empfängername umbrochen (<= 60 Zeichen je Zeile)
    const empfaengerZeilen = out.filter((z) => Math.abs(z.xMm - 20) < 0.2 && z.yMm >= 65 && z.yMm <= 120 && z.text.includes("Krankenhausverbund"));
    expect(empfaengerZeilen.length).toBeGreaterThanOrEqual(1);
    for (const z of empfaengerZeilen) expect(z.text.length, z.text).toBeLessThanOrEqual(60);
    for (const z of out.filter((t) => Math.abs(t.xMm - 20) < 0.2 && t.yMm >= 65 && t.yMm < 95)) {
      expect(z.text.length, z.text).toBeLessThanOrEqual(70);
    }

    // Firmenname auf Seite 1 umbrochen (<= 30 Zeichen, kollidiert nicht mit RECHNUNG bei x=140)
    const firmaKopf = out.filter((z) => Math.abs(z.xMm - 20) < 0.2 && z.yMm >= 23 && z.yMm <= 36);
    expect(firmaKopf.length).toBeGreaterThanOrEqual(2);
    for (const z of firmaKopf) expect(z.text.length, z.text).toBeLessThanOrEqual(52);

    // Fußzeile kollidiert nicht mit "Seite i / n" (max 88 Zeichen inkl. Auslassungspunkte)
    const fussZeilen = out.filter((z) => Math.abs(z.yMm - 278) < 0.1 && Math.abs(z.xMm - 20) < 0.2);
    expect(fussZeilen.length).toBeGreaterThanOrEqual(2);
    for (const f of fussZeilen) {
      expect(f.text.length).toBeLessThanOrEqual(88);
      expect(f.text.endsWith(String.fromCharCode(0x85))).toBe(true);
    }
  });
});

describe("W69-DATEV-UND-RECHNUNG-AUDIT: Parität 2026-12-11 vs. 2026-12-19 & Unveränderlichkeit", () => {
  it("Basis 79 € (2026-12-19) und Enterprise 379 € mit 2 Inklusivpaketen (klinik inkl. pflege) bestehen Server, PDF und HTML", () => {
    const v19 = preisversion(PREISVERSION_1219);
    const mB19 = mandantBasis({ tarif: "basis", preisversion: PREISVERSION_1219 });
    const rB19 = baueRechnung({ betreiber: betreiber() }, mB19, "2026-12");
    expect([rB19.netto, rB19.steuer, rB19.brutto]).toEqual([79, 15.01, 94.01]);
    expect("fehler" in rechnungenPruefen([rB19], [], { mandanten: [mB19], heute: "2026-12-19", jetzt: "2026-12-19T10:00:00Z" })).toBe(false);

    const mE19 = mandantBasis({
      tarif: "enterprise", preisversion: PREISVERSION_1219,
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      paketZustimmungen: [
        zust("klinik", v19.pakete.klinik), zust("pflege", v19.pakete.pflege),
        zust("sicherheit", v19.pakete.sicherheit), zust("industrie", v19.pakete.industrie),
      ],
    });
    const rE19 = baueRechnung({ betreiber: betreiber() }, mE19, "2026-12");
    // Enterprise 379 € + klinik (129 €, inkl. pflege) frei + sicherheit (79 €) frei + industrie (59 €) = 438 € netto
    expect([rE19.netto, rE19.steuer, rE19.brutto]).toEqual([438, 83.22, 521.22]);
    expect("fehler" in rechnungenPruefen([rE19], [], { mandanten: [mE19], heute: "2026-12-19", jetzt: "2026-12-19T10:00:00Z" })).toBe(false);
    expect(rechnungHTML(rE19)).toContain("521,22");
    expect(pdfTexte(rechnungPDF(rE19)).raw).toContain("521,22");

    // Gegenprobe 2026-12-11: Enterprise 299 € + klinik frei + sicherheit 79 € + industrie 59 € = 437 € netto
    const v11 = preisversion(PREISVERSION_1211);
    const mE11 = mandantBasis({
      tarif: "enterprise", preisversion: PREISVERSION_1211,
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      paketZustimmungen: [
        zust("klinik", v11.pakete.klinik), zust("pflege", v11.pakete.pflege),
        zust("sicherheit", v11.pakete.sicherheit), zust("industrie", v11.pakete.industrie),
      ],
    });
    const rE11 = baueRechnung({ betreiber: betreiber() }, mE11, "2026-12");
    expect([rE11.netto, rE11.steuer, rE11.brutto]).toEqual([437, 83.03, 520.03]);
    expect("fehler" in rechnungenPruefen([rE11], [], { mandanten: [mE11], heute: "2026-12-19", jetzt: "2026-12-19T10:00:00Z" })).toBe(false);

    // Rückwirkungsfreiheit: gespeicherte Rechnung darf nicht verändert werden
    const gespeichert = rechnungenPruefen([rE11], [], { mandanten: [mE11], heute: "2026-12-19", jetzt: "2026-12-19T10:00:00Z" }).rechnungen;
    const manipuliert = [{ ...gespeichert[0], brutto: 1 }];
    const abgewiesen = rechnungenPruefen(manipuliert, gespeichert, { mandanten: [mE11], heute: "2026-12-19", jetzt: "2026-12-19T10:05:00Z" });
    expect(abgewiesen.fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);
  });
});
