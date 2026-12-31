/* ==========================================================================
   SURGE-W26 — Regressionssuite für W21 i18n/F5-Fixes (ID 82)

   Prüft alle verifizierten technischen Fixes aus SURGE-W21-I18N-ID82-2026-12-26:
   - [P1-3] Alle 14 kollidierenden Beschäftigtennamen (Maja, Marc, Maj, Eylül,
            Nisan, Ekim, Kasım, Cuma, Mart, April, May, June, Juli, August)
            triggern in geschlossenen Katalogvorlagen (de/en/pl/tr) kein
            verbotener_inhalt; dynamische {Einheit}/{Dienstart}-Werte und
            Freitext bleiben voll gegen KLARNAME geschützt.
   - [P1-2 & P2-1] Latin Extended-A (pl: ą ć ę ł ń ś ź ż, tr: ğ Ğ ı İ ş Ş)
            und deutsches Groß-ẞ (U+1E9E) in leckpruefung, stichworte,
            Einheitsnamen und echtem F5-Gateway-Pfad (erzeugeGateway +
            ausgabePruefen + rechenkernGegenrechnungErzeugen) ohne Schwächung
            echter Fremdschrift-, BiDi-, XSS-, PII-, P-02-, P-09- und P-10-Sperren.
   - [P1-1] Türkische Datumsreihenfolge (Tag Monat Jahr, Wochentag, 0 IBAN-
            Falschtreffer 2026/2028), englische Erinnerungsbetreffe ohne Komma,
            polnischer freitextBetreff und formelles Polnisch ohne "native speakera";
            E6 Option A (2026-12-31): fester Katalog geprueft: true, muttersprachlichFreigegeben: false;
            sprachenStrukturPruefen() und status: "modell" bleiben geprueft: false.
   - [P2-2 & P3-2] Korrekter Hinweis bei uebersetzung.status === "modell"
            (nicht "vorformuliert") sowie Stale-Entwurfs-Schutz bei Sprachwechsel
            in NachrichtenWerkstatt.jsx.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  nachrichtenEntwurf,
  NACHRICHTEN_VORLAGEN,
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_FREIGABE_HINWEIS,
  UEBERSETZUNG_HINWEIS,
  UEBERSETZUNG_MODELL_HINWEIS,
} from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import {
  UEBERSETZUNG_PRUEFSTAND,
  datumInSprache,
  freitextBetreffInSprache,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { sperrlisteBilden, leckPruefen, textPruefen, normalisieren } from "../server/lib/intelligence/leckpruefung.mjs";
import { ausgabePruefen } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import {
  FREMDSPRACHEN_HINWEISE,
  WERKSTATT_TEXTE,
  WerkstattEntwurf,
  WerkstattFormular,
} from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import {
  betrieb,
  bestand,
  S,
  VERSIONEN,
  NAMENSPOLITIK_TEST,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
} from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-01-01";
const ruf = (anfrage, b = betrieb(), extra = {}) => nachrichtenEntwurf({
  sitzung: S.leitung,
  anfrage,
  heute: HEUTE,
  ladeBestand: async () => bestand(b),
  schalter: AN,
  funktionenFreigegeben: ["F5"],
  ...extra,
});

const KOLLIDIERENDE_NAMEN = [
  { vorname: "Maja", nachname: "Kowalska", sprache: "pl", datum: "2026-05-06", monat: "2026-05" },
  { vorname: "Marc", nachname: "Nowak", sprache: "pl", datum: "2026-03-04", monat: "2026-03" },
  { vorname: "Jan", nachname: "Maj", sprache: "pl", datum: "2026-05-06", monat: "2026-05" },
  { vorname: "Eylül", nachname: "Yilmaz", sprache: "tr", datum: "2026-09-09", monat: "2026-09" },
  { vorname: "Nisan", nachname: "Demir", sprache: "tr", datum: "2026-04-08", monat: "2026-04" },
  { vorname: "Ekim", nachname: "Kaya", sprache: "tr", datum: "2026-10-07", monat: "2026-10" },
  { vorname: "Kasım", nachname: "Aydin", sprache: "tr", datum: "2026-11-04", monat: "2026-11" },
  { vorname: "Cuma", nachname: "Ozturk", sprache: "tr", datum: "2026-11-06", monat: "2026-11" },
  { vorname: "Mart", nachname: "Arslan", sprache: "tr", datum: "2026-03-04", monat: "2026-03" },
  { vorname: "April", nachname: "Smith", sprache: "en", datum: "2026-04-08", monat: "2026-04" },
  { vorname: "May", nachname: "Brown", sprache: "en", datum: "2026-05-06", monat: "2026-05" },
  { vorname: "June", nachname: "Clark", sprache: "en", datum: "2026-06-10", monat: "2026-06" },
  { vorname: "Juli", nachname: "Fischer", sprache: "de", datum: "2026-07-08", monat: "2026-07" },
  { vorname: "August", nachname: "Becker", sprache: "de", datum: "2026-08-05", monat: "2026-08" },
];

function betriebMitAllen14Namen() {
  const b = betrieb();
  KOLLIDIERENDE_NAMEN.forEach((n, i) => {
    b.personen.push({
      id: `koll-${i}`,
      vorname: n.vorname,
      nachname: n.nachname,
      rolle: "mitarbeiter",
      bereich: "e1",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    });
  });
  return b;
}

describe("P1-3: Alle 14 kollidierenden Namen in Katalogvorlagen vs. dynamische Werte", () => {
  it("alle 14 Beschäftigtennamen gleichzeitig im Betrieb blockieren keine geschlossene Katalogvorlage in de/en/pl/tr", async () => {
    const b = betriebMitAllen14Namen();
    for (const fall of KOLLIDIERENDE_NAMEN) {
      for (const sprache of NACHRICHTEN_SPRACHEN) {
        const tages = await ruf({ vorlage: "schichtwechsel", datum: fall.datum, dienstart: "F", einheit: "e1", sprache }, b);
        expect(tages.status, `${fall.vorname}/${fall.nachname} tages ${sprache}`).toBe("ok");
        const monats = await ruf({ vorlage: "dienstplan_veroeffentlicht", monat: fall.monat, sprache }, b);
        expect(monats.status, `${fall.vorname}/${fall.nachname} monat ${sprache}`).toBe("ok");
      }
    }
  });

  it("KLARNAME-Schutz bleibt für dynamische {Einheit}, {Dienstart} und freitext-Stichworte strikt aktiv", async () => {
    const b = betriebMitAllen14Namen();
    for (const verbotenName of ["Station Maja", "Team Eylül", "Bereich Juli", "Station Weberknecht"]) {
      const cEinheit = structuredClone(b);
      cEinheit.einheiten = cEinheit.einheiten.map((e) => (e.id === "e1" ? { ...e, name: verbotenName } : e));
      const cDienst = structuredClone(b);
      cDienst.dienstarten = cDienst.dienstarten.map((d) => (d.id === "F" ? { ...d, name: verbotenName } : d));
      for (const sprache of NACHRICHTEN_SPRACHEN) {
        expect((await ruf({ vorlage: "schichtwechsel", datum: "2026-05-06", dienstart: "F", einheit: "e1", sprache }, cEinheit)).grund, `einheit:${verbotenName}:${sprache}`)
          .toBe("verbotener_inhalt");
        expect((await ruf({ vorlage: "schichtwechsel", datum: "2026-05-06", dienstart: "F", einheit: "e1", sprache }, cDienst)).grund, `dienst:${verbotenName}:${sprache}`)
          .toBe("verbotener_inhalt");
      }
    }
    const frei = await ruf({ vorlage: "freitext", stichworte: "Maja kommt morgen später", sprache: "pl" }, b);
    expect(frei).toMatchObject({ status: "abgelehnt", grund: "eingabe_gesperrt" });
  });
});

describe("P1-2 & P2-1: Latin Extended-A (pl/tr) und Groß-ẞ ohne Schwächung von Sicherheitsgrenzen", () => {
  const b = betrieb();
  b.personen.push(
    { id: "pl-p", vorname: "Łukasz", nachname: "Żółć", rolle: "mitarbeiter", bereich: "e1" },
    { id: "tr-p", vorname: "Şahin", nachname: "Işık", rolle: "mitarbeiter", bereich: "e1" },
    { id: "de-p", vorname: "Große", nachname: "Straße", rolle: "mitarbeiter", bereich: "e1" },
  );
  const sp = sperrlisteBilden(b, { raum: "raum-a" });

  it("leckpruefung erlaubt pl/tr-Diakritika (NFC & NFD) und Groß-ẞ (U+1E9E)", () => {
    const erlaubt = [
      "ą ć ę ł ń ś ź ż Ą Ć Ę Ł Ń Ś Ź Ż",
      "ğ Ğ ı İ ş Ş ç Ç ö Ö ü Ü",
      "MAẞNAHME BESPRECHUNG MORGEN",
      "a\u0328 c\u0301 e\u0328 n\u0301 s\u0301 z\u0301 z\u0307",
      "I\u0307yi c\u0327alıs\u0327malar",
    ];
    for (const t of erlaubt) {
      expect(textPruefen(t, sp), t).toEqual({ ok: true, befunde: [] });
    }
    expect(textPruefen("GROẞE BESPRECHUNG MORGEN", sperrlisteBilden(betrieb(), { raum: "raum-a" }))).toEqual({ ok: true, befunde: [] });
    expect(normalisieren("GROẞE")).toBe("grosse");
    expect(normalisieren("İyi")).toBe("iyi");
    expect(normalisieren("Łódź")).toBe("lodz");
  });

  it("leckpruefung sperrt weiterhin echte Fremdschriften, BiDi, C1-Steuerzeichen, Emoji und pl/tr/ẞ-Klarnamen", () => {
    for (const fremd of ["Светлана", "ΑΒΓ", "مرحبا", "早班", "Team 😀", "Text\u202eRückwärts", "Text\u200bUnsichtbar", "Text\u0085C1"]) {
      const r = textPruefen(fremd, sp);
      expect(r.ok, fremd).toBe(false);
      expect(r.befunde.map((x) => x.kategorie), fremd).toContain("SCHRIFT");
    }
    for (const klarname of ["Lukasz", "Łukasz", "Sahin", "Şahin", "Isik", "Işık", "GROẞE"]) {
      const r = textPruefen(`Hinweis für ${klarname}`, sp);
      expect(r.ok, klarname).toBe(false);
      expect(r.befunde.map((x) => x.kategorie), klarname).toContain("KLARNAME");
    }
  });

  it("nachrichtenEntwurf akzeptiert pl/tr-Stichworte, Groß-ẞ und Einheitsnamen mit Latin Extended-A, sperrt aber Fremdschriften", async () => {
    for (const [stichworte, sprache] of [
      ["Spotkanie zespołu jutro, proszę sprawdzić grafik", "pl"],
      ["Yarın toplantı var, iyi çalışmalar", "tr"],
      ["İyi çalışmalar yarın", "tr"],
      ["GROẞE BESPRECHUNG MORGEN", "de"],
    ]) {
      const r = await ruf({ vorlage: "freitext", stichworte, sprache });
      expect(r.status, `${sprache}:${stichworte}`).toBe("ok");
    }

    const mitLodz = betrieb();
    mitLodz.einheiten = mitLodz.einheiten.map((e) => (e.id === "e1" ? { ...e, name: "Station Łódź" } : e));
    for (const sprache of NACHRICHTEN_SPRACHEN) {
      expect((await ruf({ vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1", sprache }, mitLodz)).status, sprache).toBe("ok");
    }

    expect((await ruf({ vorlage: "freitext", stichworte: "Светлана spotkanie", sprache: "pl" })).grund).toBe("eingabe_gesperrt");
    expect((await ruf({ vorlage: "freitext", stichworte: "Hinweis 😀 morgen", sprache: "de" })).grund).toBe("eingabe_gesperrt");
  });
});

describe("P1-2: Echter F5-Gateway-Pfad (erzeugeGateway + ausgabePruefen + rechenkernGegenrechnungErzeugen)", () => {
  let auftragNr = 0;
  function baueEchtesGateway(modellText, b = betrieb()) {
    const anbieter = erzeugeAttrappe({
      modus: "skript",
      skript: () => ({ text: modellText }),
    });
    const limits = testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
    const gegenrechnung = rechenkernGegenrechnungErzeugen({ sichtFuer: () => b, heute: HEUTE });
    return erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter,
      ladeBestand: () => bestand(b),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits,
      audit: erzeugeAudit({ senke: () => {} }),
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F5"],
      namenspolitik: NAMENSPOLITIK_TEST,
      gegenrechnung,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `W26F5${String(++auftragNr).padStart(6, "0")}`,
    });
  }

  it("pl/tr/en/de Freitext-Übersetzungen mit Ziffern aus Stichworten bestehen echtes Gateway + P-02 + P-06 + P-10", async () => {
    const stich = "Teamsitzung am Freitag im Gruppenraum, Beginn 15 Uhr";
    const faelle = [
      ["pl", "Spotkanie zespołu w piątek w sali grupowej, początek o 15.", "Informacja z działu planowania"],
      ["tr", "Cuma günü grup odasında toplantı, başlangıç saat 15.", "Planlamadan bilgi"],
      ["en", "Team meeting on Friday in the group room, starting at 15.", "Note from the planning team"],
      ["de", "Wir treffen uns am Freitag im Gruppenraum zur Teamsitzung; Beginn ist um 15 Uhr.", "Hinweis der Planung"],
    ];
    for (const [sprache, ausgabeText, erwBetreff] of faelle) {
      const gw = baueEchtesGateway(ausgabeText);
      const r = await ruf({ vorlage: "freitext", stichworte: stich, sprache }, betrieb(), { gateway: gw });
      expect(r.status, sprache).toBe("ok");
      expect(r.modell.status, sprache).toBe("fertig");
      expect(r.entwurf, sprache).toEqual({ betreff: erwBetreff, text: ausgabeText });
      if (sprache !== "de") {
        expect(r.uebersetzung, sprache).toEqual({
          status: "modell",
          geprueft: false,
          hinweis: UEBERSETZUNG_MODELL_HINWEIS,
        });
        expect(r.uebersetzung.hinweis, sprache).not.toContain("vorformuliert");
      }
    }
  });

  it("deutsche Vorlagen-Politur mit erlaubten Katalog-Platzhaltern besteht echtes Gateway + P-09 (auch bei Mitarbeiter „Juli“)", async () => {
    const b = betriebMitAllen14Namen();
    const poliert = "Hallo zusammen, wir ändern einen Dienst. Datum: {Datum}. Dienst: {Dienstart} ({Uhrzeit}), Bereich: {Einheit}. Bitte in CENTRIC nachsehen.";
    const gw = baueEchtesGateway(poliert, b);
    const r = await ruf({ vorlage: "schichtwechsel", datum: "2026-07-08", dienstart: "F", einheit: "e1", sprache: "de" }, b, { gateway: gw });
    expect(r.status).toBe("ok");
    expect(r.modell.status).toBe("fertig");
    expect(r.entwurf.text).toContain("Mittwoch, 8. Juli 2026");
  });

  it("echtes Gateway + P-02/P-06/P-09/P-10 sperren halluzinierte Ziffern, fremde Schriften, Vorzeichenwechsel und fremde Klammern", async () => {
    const stich = "Teamsitzung am Freitag im Gruppenraum, Beginn 15 Uhr";
    for (const schlecht of [
      "Spotkanie zespołu w piątek o 16.",
      "Spotkanie zespołu w piątek o -15.",
      "Spotkanie zespołu {Datum} o 15.",
      "Светлана spotkanie o 15.",
    ]) {
      const gw = baueEchtesGateway(schlecht);
      const r = await ruf({ vorlage: "freitext", stichworte: stich, sprache: "pl" }, betrieb(), { gateway: gw });
      expect(r.status, schlecht).toBe("ok");
      expect(r.modell.status, schlecht).toBe("nicht_verfuegbar");
      expect(r.uebersetzung.status, schlecht).toBe("nicht_verfuegbar");
      expect(r.entwurf.text, schlecht).toContain("Guten Tag");
    }

    const sp = sperrlisteBilden(betrieb(), { raum: "raum-a" });
    const gegen = rechenkernGegenrechnungErzeugen({ sichtFuer: () => betrieb(), heute: HEUTE });
    /* P-02 / P-09 / P-10 bleiben für andere Funktionen und F5 ohne Fremdtext strikt unverändert. */
    const f2Klammer = ausgabePruefen({
      ausgabe: { text: "Datum: {Datum}." },
      paket: { funktion: "F2", zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, fakten: [] },
      sperrliste: sp,
    });
    expect(f2Klammer.ok).toBe(false);
    expect(f2Klammer.codes).toContain("P-09");

    const f5DoppelKlammer = ausgabePruefen({
      ausgabe: { text: "Datum: {{Datum}}." },
      paket: { funktion: "F5", zeitraum: null, fakten: [], fremdtext: [{ kapselId: "k0", text: "Datum: {Datum}." }] },
      sperrliste: sp,
    });
    expect(f5DoppelKlammer.ok).toBe(false);
    expect(f5DoppelKlammer.codes).toContain("P-09");

    const f5OhneFremdtext = ausgabePruefen({
      ausgabe: { text: "Beginn 15." },
      paket: { funktion: "F5", zeitraum: null, fakten: [] },
      sperrliste: sp,
      gegenrechnung: gegen,
    });
    expect(f5OhneFremdtext.ok).toBe(false);
    expect(gegen({ ausgabe: { text: "Beginn 15." }, paket: { funktion: "F5", zeitraum: null, fakten: [] } })).toEqual({ ok: false });
  });
});

describe("P1-1, P2-2 & P3-2: Sprachkorrekturen, E6 Option A (muttersprachlichFreigegeben: false) und UI-Hinweise", () => {
  it("türkische Datumsreihenfolge (Tag Monat Jahr, Wochentag) besteht 2026/2028 ohne IBAN-Falschtreffer", () => {
    expect(datumInSprache("tr", "2026-11-04")).toBe("4 Kasım 2026, Çarşamba");
    expect(datumInSprache("tr", "2026-01-05")).toBe("5 Ocak 2026, Pazartesi");
    expect(datumInSprache("tr", "2026-01-03")).toBe("3 Ocak 2026, Cumartesi");
    expect(freitextBetreffInSprache("pl")).toBe("Informacja z działu planowania");
    for (const jahr of [2026, 2028]) {
      const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr });
      expect(r.ok, String(jahr)).toBe(true);
      expect(r.geprueft, String(jahr)).toBe(false);
      expect(r.muttersprachlichFreigegeben, String(jahr)).toBe(false);
    }
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    expect(UEBERSETZUNG_PRUEFSTAND.hinweis).toBe(UEBERSETZUNG_FREIGABE_HINWEIS);
  });

  it("FREMDSPRACHEN_HINWEISE: kein Anglizismus 'native speakera' in pl; korrekte modellHinweis-Texte ohne 'vorformuliert'", () => {
    expect(FREMDSPRACHEN_HINWEISE.pl.hinweis).not.toContain("native speakera");
    expect(FREMDSPRACHEN_HINWEISE.pl.modellHinweis).not.toContain("native speakera");
    expect(UEBERSETZUNG_MODELL_HINWEIS).not.toContain("vorformuliert");
    for (const sprache of ["en", "pl", "tr"]) {
      const info = FREMDSPRACHEN_HINWEISE[sprache];
      expect(info.modellHinweis.trim().length, sprache).toBeGreaterThan(0);
      expect(info.modellHinweis, sprache).not.toMatch(/pre-formulated|wstępnie sformułowane|önceden hazırlanmıştır|vorformuliert/i);
      expect(info.modellHinweis, sprache).not.toMatch(/\bKI\b|Intelligence|Sprachmodell|Senden|Versenden|Abschicken/);
    }
  });

  it("WerkstattEntwurf zeigt bei status === 'modell' den automatischen Hinweis statt 'vorformuliert' (geprueft bleibt false)", () => {
    const modellAntwort = {
      status: "ok",
      vorlage: { id: "freitext", titel: "Hinweis der Planung" },
      entwurf: { betreff: "Informacja z działu planowania", text: "Spotkanie zespołu w piątek o 15." },
      empfaenger: [],
      herkunft: { herkunft: "ki" },
      modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: false } },
      sprache: "pl",
      uebersetzung: { status: "modell", geprueft: false, hinweis: UEBERSETZUNG_MODELL_HINWEIS },
      original: { betreff: "Hinweis der Planung", text: "Guten Tag." },
    };
    const html = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: modellAntwort }));
    expect(html).toContain(UEBERSETZUNG_MODELL_HINWEIS);
    expect(html).toContain(FREMDSPRACHEN_HINWEISE.pl.modellHinweis);
    expect(html).not.toContain(UEBERSETZUNG_HINWEIS);
    expect(html).not.toContain(FREMDSPRACHEN_HINWEISE.pl.hinweis);
    expect(html).toContain('data-uebersetzung-geprueft="false"');
    expect(html).toContain('data-muttersprachlich-freigegeben="false"');
  });

  it("WerkstattFormular blendet veralteten Entwurf nach Sprachwechsel sauber aus und markiert ihn als veraltet", () => {
    const katalog = {
      verfuegbar: true,
      sprachen: [...NACHRICHTEN_SPRACHEN],
      stichworte: { min: 3, max: 200 },
      vorlagen: [{ id: "planaenderung", titel: "Planänderung", parameter: ["datum", "einheit"] }],
    };
    const plErgebnis = {
      status: "ok",
      vorlage: { id: "planaenderung", titel: "Planänderung" },
      entwurf: { betreff: "Zmiana w grafiku: środa, 4 listopada 2026", text: "Dzień dobry." },
      empfaenger: [],
      herkunft: { herkunft: "systemgestuetzt" },
      sprache: "pl",
      uebersetzung: { status: "vorformuliert", geprueft: true, muttersprachlichFreigegeben: false, hinweis: UEBERSETZUNG_FREIGABE_HINWEIS },
    };
    const htmlStale = renderToStaticMarkup(h(WerkstattFormular, {
      rolle: "leitung",
      katalog,
      einheiten: [{ id: "e1", name: "Bereich Nord" }],
      dienstarten: [],
      eingaben: { vorlage: "planaenderung", datum: "2026-11-04", monat: "", dienstart: "", einheit: "e1", stichworte: "", sprache: "tr" },
      busy: false,
      meldung: "",
      ergebnis: plErgebnis,
      kopiert: false,
      onEingabe() {},
      onLos() {},
      onText() {},
      onKopieren() {},
    }));
    expect(htmlStale).toContain('data-sprache-auswahl="tr"');
    expect(htmlStale).toContain('data-entwurf-veraltet="true"');
    expect(htmlStale).toContain(WERKSTATT_TEXTE.entwurfVeraltet);
    expect(htmlStale).not.toContain("Zmiana w grafiku");

    const htmlPassend = renderToStaticMarkup(h(WerkstattFormular, {
      rolle: "leitung",
      katalog,
      einheiten: [{ id: "e1", name: "Bereich Nord" }],
      dienstarten: [],
      eingaben: { vorlage: "planaenderung", datum: "2026-11-04", monat: "", dienstart: "", einheit: "e1", stichworte: "", sprache: "pl" },
      busy: false,
      meldung: "",
      ergebnis: plErgebnis,
      kopiert: false,
      onEingabe() {},
      onLos() {},
      onText() {},
      onKopieren() {},
    }));
    expect(htmlPassend).not.toContain("data-entwurf-veraltet=");
    expect(htmlPassend).toContain("Zmiana w grafiku");
  });
});
