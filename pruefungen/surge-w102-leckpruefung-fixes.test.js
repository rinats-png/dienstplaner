/* ==========================================================================
   SURGE-W102 — FIXES FÜR DIE 6 PII-BYPASS- & REDOS-BUGS AUS W78
                (leckpruefung.mjs & alias.mjs)

   Geprüfte Befunde (TDD — vor dem Fix rot, nach dem Fix grün):
   - BEFUND-W78-1: ReDoS in GEO_PAAR auf >= 50-KB-Leerzeichenläufen (< 50 ms).
   - BEFUND-W78-2: DATUM_ODER_ZEIT schneidet Telefonnummern wie „0171-23-456789“
                   und „0049-30-88776655“ nicht mehr als Pseudo-Datum heraus;
                   führende „0“ bei nationalen Telefonnummern im numerischen
                   JSON-Abgleich wird erkannt.
   - BEFUND-W78-3: Soft-Hyphen U+00AD und sonstige \p{Cf}-Formatzeichen werden
                   vor der Roh-Musterprüfung entfernt (E-Mail, IBAN, Telefon,
                   Dritte, Geburtsdatum, Zugangstoken).
   - BEFUND-W78-4: Doppelpunkt-/Trennzeichen-IBANs („NL00:ABNA:0417:1643:00“),
                   Doppelpunkt-Steuer-IDs („12:345:678:901“), E-Mails mit
                   Leerzeichen um „@“ („extern @ beispiel.de“) und eindeutige
                   deutsche Straßenadressen („Hauptstraße 42, 10115 Berlin“).
   - BEFUND-W78-5: Einzelnamen aus Notfallkontakten („Klara Habicht“ → „Klara“,
                   „Habicht“) ab 3 Zeichen ohne Falsch-Positive auf Stoppwörtern.
   - BEFUND-W78-6: Injektive, trennzeichensichere Subkey-Ableitung in AliasKarte
                   („kunde|abteilung“ + „standort“ ≠ „kunde“ + „abteilung|standort“).
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  sperrlisteBilden,
  leckPruefen,
  textPruefen,
} from "../server/lib/intelligence/leckpruefung.mjs";
import {
  SCHLUESSEL_MIN_BYTES,
  AliasKarte,
  rueckuebersetzen,
} from "../server/lib/intelligence/alias.mjs";

const bauePruefSchluessel = (seed) =>
  Uint8Array.from({ length: SCHLUESSEL_MIN_BYTES }, (_, i) => ((i + 1) * 41 + seed * 59) & 0xff);

const SCHLUESSEL_A = bauePruefSchluessel(1);
const MAC_SCHLUESSEL = bauePruefSchluessel(2);
const FESTE_ZEIT = new Date("2026-11-16T09:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FESTE_ZEIT);
});

afterEach(() => {
  vi.useRealTimers();
});

function messeMs(fn) {
  const start = process.hrtime.bigint();
  const ergebnis = fn();
  const dauerMs = Number(process.hrtime.bigint() - start) / 1e6;
  return { ergebnis, dauerMs };
}

const ROHBETRIEB = Object.freeze({
  id: "mandant-nordstern",
  name: "Pflegezentrum Nordstern",
  kontaktName: "Hildegard Großmann",
  raum: "raum-w102-nord",
  anschrift: { strasse: "Hafenkai 88", plz: "20457", ort: "Hamburg" },
  einheiten: [{ id: "einh-berg", name: "Station Bergblick" }],
  personen: [
    {
      id: "pers-4711",
      vorname: "Jörg",
      nachname: "Müller-Schäfer",
      email: "joerg.mueller@nordstern-pflege.example",
      telefon: "+49 40 7654321",
      mobil: "0151/87654321",
      personalnummer: "004928",
      geburtsdatum: "1985-05-18",
      notfallkontakt: {
        name: "Klara Habicht (Ehefrau)",
        telefon: "040 9988776",
        adresse: "Kiefernweg 19",
      },
    },
    {
      id: "pers-4712",
      vorname: "Ewa",
      nachname: "Kowalska",
      notfall: "Bruder Eva Böhm, Tel. 0172 3344556",
    },
  ],
});

const SP = sperrlisteBilden(ROHBETRIEB, { raum: "raum-w102-nord" });
const katText = (s) => textPruefen(s, SP).befunde.map((b) => b.kategorie);
const katPaket = (w) => leckPruefen(w, SP).befunde.map((b) => b.kategorie);

describe("BEFUND-W78-1: GEO_PAAR ohne ReDoS auf 50-KB-Leerzeichenläufen", () => {
  it("prüft '1.111' + 51200 Leerzeichen + 'x' linear in < 50 ms", () => {
    const eingabe = `1.111${" ".repeat(51_200)}x`;
    const { ergebnis, dauerMs } = messeMs(() => textPruefen(eingabe, SP));
    expect(dauerMs).toBeLessThan(50);
    expect(ergebnis).toEqual({ ok: true, befunde: [] });
  });

  it("erkennt echte Geo-Koordinatenpaare mit Punkt, Dezimalkomma und verschiedenen Trennern weiterhin als GEO", () => {
    for (const geo of [
      "53.55108, 9.99368",
      "53,07516 / 8,80777",
      "-33.86882; 151.20929",
      "52,5200 13,4050",
    ]) {
      expect(katText(`Standort ${geo}`), geo).toContain("GEO");
    }
  });
});

describe("BEFUND-W78-2: DATUM_ODER_ZEIT-Grenzen & führende Null bei JSON-Telefonzahlen", () => {
  it("blockiert Telefonnummern in 4-2-2-Gruppierung ('0171-23-456789', '0049-30-88776655') als KONTAKT", () => {
    for (const tel of [
      "Rückruf unter 0171-23-456789",
      "Rückruf unter 0049-30-88776655",
      "Mobil 0171-12-31",
      "Festnetz 0049-12-314567",
    ]) {
      const r = textPruefen(tel, SP);
      expect(r.ok, tel).toBe(false);
      expect(r.befunde.map((b) => b.kategorie), tel).toContain("KONTAKT");
    }
  });

  it("blockiert nationale Sperrlisten-Telefonnummern (mit führender 0 im Bestand) auch als JSON-Zahl im Paket", () => {
    expect(katPaket({ fakten: [{ wert: 15187654321 }] })).toContain("KONTAKT");
    expect(katPaket({ fakten: [{ wert: 409988776 }] })).toContain("KONTAKT");
    expect(katPaket({ fakten: [{ wert: 4928 }] })).toContain("PERSONALNUMMER");
  });

  it("lässt echte ISO-Daten, ISO-Zeitstempel, Uhrzeiten und Monats-Stundensalden ohne Falsch-Positiv zu", () => {
    const harmlos = [
      "Zeitraum 2026-11-01 bis 2026-11-30, Schicht 06:00 - 14:30 und 14:30 - 22:00",
      "Stand 2026-11-16T09:00:00.000Z bis 2026-11-16T17:30:00Z",
      "Stundenkonto 152:45 / 160:00 im Monat",
    ];
    for (const t of harmlos) {
      expect(textPruefen(t, SP), t).toEqual({ ok: true, befunde: [] });
    }
  });
});

describe("BEFUND-W78-3: Soft-Hyphen (U+00AD) und Formatzeichen (\\p{Cf}) vor Roh-Mustern entfernen", () => {
  it("blockiert unbekannte E-Mails, IBANs, Telefonnummern und Drittanreden trotz U+00AD", () => {
    expect(katText("extern@beispiel.\u00ADde")).toContain("KONTAKT");
    expect(katText("ex\u00ADtern@bei\u00ADspiel.de")).toContain("KONTAKT");
    expect(katText("DE00\u00AD5001\u00AD0517\u00AD9999\u00AD8888\u00AD00")).toContain("IBAN");
    expect(katText("+49\u00AD171\u00AD99\u00AD88\u00AD77\u00AD66")).toContain("KONTAKT");
    expect(katText("Frau\u00AD Sie\u00ADbert wartet")).toContain("DRITTE");
    expect(katText("18.\u00AD05.\u00AD1985")).toContain("GEBURTSDATUM");
  });

  it("meldet bei \\u200B in der TLD sowohl SCHRIFT als auch KONTAKT", () => {
    const kats = katText("extern@beispiel.\u200Bde");
    expect(kats).toContain("SCHRIFT");
    expect(kats).toContain("KONTAKT");
  });
});

describe("BEFUND-W78-4: Doppelpunkt-IBANs/Steuer-IDs, Leerzeichen-E-Mails & deutsche Straßenadressen", () => {
  it("erkennt Doppelpunkt-, Bindestrich-, Punkt- und Schrägstrich-getrennte IBANs als IBAN", () => {
    for (const iban of [
      "NL00:ABNA:0417:1643:00",
      "DE00-5001-0517-0123-4567-89",
      "DE00.5001.0517.0123.4567.89",
      "AT00/1904/3002/0000/1111",
      "nl00:abna:0417:1643:00",
    ]) {
      expect(katText(`Auszahlung ${iban}`), iban).toContain("IBAN");
    }
  });

  it("erkennt Doppelpunkt-getrennte Steuer-IDs und Telefonnummern als KONTAKT", () => {
    for (const nr of ["12:345:678:901", "040:88776655", "01:71:23:45:67"]) {
      expect(katText(`Beleg ${nr}`), nr).toContain("KONTAKT");
    }
  });

  it("erkennt E-Mails mit Leerzeichen um '@' als KONTAKT, lässt aber '@ 14:00' zu", () => {
    for (const mail of [
      "extern @ beispiel.de",
      "Bitte an leitung.schicht @ klinik-verbund.org. senden",
      "Kontakt (extern @ beispiel.co.uk) prüfen",
      "extern@ beispiel.de",
      "extern @beispiel.de",
    ]) {
      expect(katText(mail), mail).toContain("KONTAKT");
    }
    expect(textPruefen("Besprechung @ 14:00 im Schichtwechsel", SP)).toEqual({ ok: true, befunde: [] });
    expect(textPruefen("Treffen @ 14.30 Uhr", SP)).toEqual({ ok: true, befunde: [] });
  });

  it("erkennt eindeutige deutsche Straßenadressen als KONTAKT", () => {
    for (const adr of [
      "Hauptstraße 42, 10115 Berlin",
      "Musterweg 7a, 80331 München",
      "Am Markt 3, 20095 Hamburg",
      "Friedrich-Ebert-Str. 12, 50667 Köln",
      "wohnhaft in der Bahnhofstraße 18b",
      "Einsatzort Berliner Allee 15",
    ]) {
      expect(katText(adr), adr).toContain("KONTAKT");
    }
  });
});

describe("BEFUND-W78-5: Notfallkontakt-Einzelnamen in der Sperrliste", () => {
  it("sperrt Vor- und Nachnamen aus Notfallkontakten auch einzeln (>= 3 Zeichen, inkl. Umlaut-Varianten)", () => {
    expect(katText("Klara Habicht")).toContain("KONTAKT");
    expect(katText("Rücksprache mit Habicht")).toContain("KLARNAME");
    expect(katText("Klara bitte informieren")).toContain("KLARNAME");
    expect(katText("Eva springt nicht ein")).toContain("KLARNAME");
    expect(katText("Evas Nummer")).toContain("KLARNAME");
    expect(katText("Boehm kontaktiert")).toContain("KLARNAME");
    expect(katText("Bohm kontaktiert")).toContain("KLARNAME");
  });

  it("löst auf harmlosen Stoppwörtern aus Notfallkontakten ('Ehefrau', 'Bruder', 'Tel') keinen Befund aus", () => {
    expect(textPruefen("Bruder und Ehefrau im allgemeinen Hinweis ohne Namen, Tel intern", SP))
      .toEqual({ ok: true, befunde: [] });
    expect(textPruefen("Evaluation im Schichtmodell", SP)).toEqual({ ok: true, befunde: [] });
  });
});

describe("BEFUND-W78-6: Trennzeichensichere Subkey-Ableitung in AliasKarte", () => {
  it("leitet für ('kunde|abteilung', 'standort') und ('kunde', 'abteilung|standort') disjunkte Unterschlüssel ab", () => {
    const k1 = new AliasKarte({
      schluessel: SCHLUESSEL_A,
      raum: "kunde|abteilung",
      betriebId: "standort",
      betriebIndex: 0,
      kontext: "auftrag-1",
    });
    const k2 = new AliasKarte({
      schluessel: SCHLUESSEL_A,
      raum: "kunde",
      betriebId: "abteilung|standort",
      betriebIndex: 0,
      kontext: "auftrag-1",
    });

    for (let i = 0; i < 20; i++) {
      expect(k1.alias("person", `pers-${i}`)).not.toBe(k2.alias("person", `pers-${i}`));
    }

    /* Lauf-Store-Rundweg und Rückübersetzung bleiben konsistent */
    const a1 = k1.alias("person", "pers-0");
    const ablage = k1.fuerServerSpeicher(MAC_SCHLUESSEL);
    const geladen = AliasKarte.ausServerSpeicher(structuredClone(ablage), MAC_SCHLUESSEL);
    expect(
      rueckuebersetzen({
        ergebnis: `Einsatz für {{person:${a1}}}`,
        karte: geladen,
        sitzung: { rolle: "leitung", person: "l1", bestand: "kunde|abteilung", betrieb: 0 },
        funktion: "F3",
        bestand: { mandanten: [{ id: "standort" }] },
      }),
    ).toBe("Einsatz für {{person:pers-0}}");
  });
});

describe("Gegenprobe: Keine Falsch-Positive auf deutschen Fachtexten und P_/E_/O_/D_-Aliasen", () => {
  it("lässt deutsche Dienstplan-Sätze, Kalenderwochen, Lösungswege und Aliase ohne Befund durch", () => {
    const texte = [
      "Im Jahr 2026 gelten mindestens 11 Stunden Ruhezeit zwischen Spätdienst und Frühdienst.",
      "KW45: 2026-11-02 bis 2026-11-08 in E_HBVGDLGC mit P_BCDFGHJK und D_LMNPQRST auf O_KXTBMQDR.",
      "Lösungsweg 1 und Platz 2 auf der Vorschlagsliste für Station und Haus geprüft.",
      "Gesundheits- und Krankenpflegerin übernimmt Frühdienst 06:00 bis 14:15 (§ 5 ArbZG).",
    ];
    for (const t of texte) {
      expect(textPruefen(t, SP), t).toEqual({ ok: true, befunde: [] });
    }
  });
});
