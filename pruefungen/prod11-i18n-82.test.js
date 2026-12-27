/* ==========================================================================
   PROD-11 — ID 82 i18n Vollständigkeit, Qualität & 320px/390px-Sicherheit (en/pl/tr)

   Absicherung der konkreten PROD-11-Prüfpunkte für ID 82:
   - Vollständigkeit, Platzhalter-Parität & keine deutschen Reste in en/pl/tr
     (inkl. geteilter Dienste / zweiterAbschnitt ohne „bis“/„Uhr“)
   - NFC-Normalisierung & Diakritika (äöüßẞ, ąćęłńśźż, ğşçıöü, İ/ı) inkl.
     NFC-Wächter in sprachenStrukturPruefen und türkisch/polnischer Adress-
     Leckerkennung (PLZ + Großbuchstaben ÇĞİŞĄĘŃ)
   - Erweiterte polnische/türkische Gesundheits- und Abwesenheits-Sperrbegriffe
     in F5-Stichworten (nieobecność, L4, sağlık, ameliyat, engelli, doğum)
     ohne Falsch-Positive auf harmlose Dienstplanhinweise
   - UI-Layout-Überlaufschutz für schmale 320px/390px-Ansichten bei längeren
     polnischen/türkischen Texten und langen Bereichsnamen in NachrichtenWerkstatt.jsx
   - Strikt ehrlicher Prüfstand: geprueft: false und muttersprachlichFreigegeben: false
     bleiben unverändert (persönliche Betreiber-Sichtprüfung; 0 € freiwillige externe Übersetzungsprüfung)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_HINWEIS,
  UEBERSETZUNG_MODELL_HINWEIS,
  UEBERSETZUNG_PRUEFSTAND,
  sprachdaten,
  datumInSprache,
  monatInSprache,
  uhrzeitInSprache,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import {
  nachrichtenEntwurf,
  NACHRICHTEN_VORLAGEN,
  F5_GRENZEN,
} from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { sperrlisteBilden, textPruefen } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  FREMDSPRACHEN_HINWEISE,
  WerkstattEntwurf,
  WerkstattFormular,
} from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const ruf = (anfrage, b = betrieb()) => nachrichtenEntwurf({
  sitzung: S.leitung,
  anfrage,
  heute: HEUTE,
  ladeBestand: async () => bestand(b),
  schalter: AN,
  funktionenFreigegeben: ["F5"],
});

describe("PROD-11 / ID 82: Keine deutschen Reste, Platzhalter & geteilte Dienste in en/pl/tr", () => {
  const DE_RESTE = /\b(Guten Tag|Schichtwechsel|Planänderung|Dienstplan|Erinnerung|Betroffen|Bereich|Monat|Datum|Uhr|Vielen Dank|Bitte|Hinweis|Planung|bis|nachsehen|prüfen|schauen)\b/i;

  it("en/pl/tr-Katalogvorlagen, Namenstabellen und FREMDSPRACHEN_HINWEISE enthalten keine unübersetzten deutschen Reste", () => {
    for (const sprache of ["en", "pl", "tr"]) {
      const sd = sprachdaten(sprache);
      expect(sd, sprache).not.toBeNull();
      expect(sd.freitextBetreff, `${sprache}:freitextBetreff`).not.toMatch(DE_RESTE);
      for (const eintrag of [...sd.wochentage, ...sd.monate, ...(sd.monateNominativ || [])]) {
        expect(eintrag, `${sprache}:kalender:${eintrag}`).toBe(eintrag.normalize("NFC"));
      }
      for (const [id, v] of Object.entries(sd.texte)) {
        for (const feld of ["betreff", "text"]) {
          const ohnePh = v[feld].replace(/\{[A-Za-zÄÖÜäöüß]+\}/g, "");
          expect(ohnePh, `${sprache}:${id}:${feld}`).not.toMatch(DE_RESTE);
          expect(v[feld], `${sprache}:${id}:${feld}:NFC`).toBe(v[feld].normalize("NFC"));
        }
      }
      const ui = FREMDSPRACHEN_HINWEISE[sprache];
      for (const feld of ["label", "entwurfLabel", "hinweis", "modellHinweis"]) {
        expect(ui[feld], `${sprache}:ui:${feld}`).not.toMatch(DE_RESTE);
        expect(ui[feld], `${sprache}:ui:${feld}:NFC`).toBe(ui[feld].normalize("NFC"));
      }
    }
  });

  it("geteilte Dienste (zweiterAbschnitt) formatieren Uhrzeiten in en/pl/tr ohne deutsches „bis“ oder „Uhr“ und innerhalb der Grenzen", async () => {
    const b = betrieb();
    b.dienstarten.push({
      id: "G",
      name: "Teildienst",
      kurz: "TD",
      start: "06:00",
      ende: "10:00",
      zweiterAbschnitt: { start: "14:00", ende: "18:00" },
    });
    const erwartetUhr = {
      de: "06:00 bis 10:00 · 14:00 bis 18:00 Uhr",
      en: "06:00 to 10:00 · 14:00 to 18:00",
      pl: "od 06:00 do 10:00 · od 14:00 do 18:00",
      tr: "06:00 - 10:00 · 14:00 - 18:00",
    };
    for (const sprache of NACHRICHTEN_SPRACHEN) {
      for (const vorlage of ["schichtwechsel", "dienstbeginn_erinnerung"]) {
        const r = await ruf({ vorlage, datum: "2026-11-04", dienstart: "G", einheit: "e1", sprache }, b);
        expect(r.status, `${sprache}:${vorlage}`).toBe("ok");
        expect(r.entwurf.text, `${sprache}:${vorlage}`).toContain(erwartetUhr[sprache]);
        expect([...r.entwurf.betreff].length, `${sprache}:${vorlage}:betreff`).toBeLessThanOrEqual(F5_GRENZEN.betreff);
        expect([...r.entwurf.text].length, `${sprache}:${vorlage}:text`).toBeLessThanOrEqual(F5_GRENZEN.text);
        if (sprache !== "de") {
          expect(r.entwurf.text, `${sprache}:${vorlage}:kein Uhr`).not.toMatch(/\bUhr\b|\bbis\b/);
        }
      }
    }
  });

  it("polnische Kasus (Genitiv im Datum, Nominativ im Monat) und türkische Monats-/Wochentagsdiakritika stimmen vollständig", () => {
    expect(datumInSprache("pl", "2026-10-28")).toBe("środa, 28 października 2026");
    expect(monatInSprache("pl", "2026-10")).toBe("październik 2026");
    expect(datumInSprache("pl", "2026-01-02")).toBe("piątek, 2 stycznia 2026");
    expect(monatInSprache("pl", "2026-01")).toBe("styczeń 2026");
    expect(datumInSprache("tr", "2026-02-03")).toBe("3 Şubat 2026, Salı");
    expect(datumInSprache("tr", "2026-08-06")).toBe("6 Ağustos 2026, Perşembe");
    expect(monatInSprache("tr", "2026-09")).toBe("Eylül 2026");
    expect(uhrzeitInSprache("tr", "06:00", "14:00")).toBe("06:00 - 14:00");
  });
});

describe("PROD-11 / ID 82: Encoding/NFC-Wächter, Diakritika und mehrsprachiger Datenschutz", () => {
  it("sprachenStrukturPruefen erkennt nicht-NFC-kodierte Vorlagen (kombinierende Diakritika)", () => {
    const nfdVorlage = [{
      id: "schichtwechsel",
      betreff: "Schichtwechsel am {Datum}",
      text: "Guten Tag, A\u0308nderung am {Datum}: {Dienstart} ({Uhrzeit}) in {Einheit}.",
    }];
    const r = sprachenStrukturPruefen(nfdVorlage);
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain("de:schichtwechsel:text:NICHT_NFC");
    expect(r.geprueft).toBe(false);
    expect(r.muttersprachlichFreigegeben).toBe(false);
  });

  it("leckpruefung erkennt auch türkische und polnische PLZ-/Straßenadressen mit Sonder-Großbuchstaben (ÇĞİŞĄĘŃ)", () => {
    const sp = sperrlisteBilden(betrieb(), { raum: "raum-a" });
    for (const adresse of [
      "Şişli Caddesi 12, 34381 İstanbul",
      "Çankaya Sokak 5, 06100 Ankara",
      "34381 İstanbul, Şişli Caddesi 12",
      "Ąbrowa 8, 12345 Łódź",
    ]) {
      const r = textPruefen(`Treffpunkt: ${adresse}`, sp);
      expect(r.ok, adresse).toBe(false);
      expect(r.befunde.map((x) => x.kategorie), adresse).toContain("KONTAKT");
    }
  });

  it("F5-Eingabewarnung sperrt zusätzliche polnische und türkische Gesundheits-/Abwesenheitsbegriffe ohne Falsch-Positive", async () => {
    const gesperrt = [
      "Pracownik jest nieobecny jutro",
      "Nieobecność w piątek",
      "Zwolnienie L4 dostarczone",
      "Sağlık sorunu nedeniyle",
      "Ameliyat sonrası bilgi",
      "Engelli raporu hakkında",
      "Doğum izni başlıyor",
    ];
    for (const stichworte of gesperrt) {
      const r = await ruf({ vorlage: "freitext", stichworte, sprache: "pl" });
      expect(r, stichworte).toMatchObject({ status: "abgelehnt", grund: "eingabe_gesperrt" });
    }

    const harmlos = [
      ["Spotkanie zespołu w piątek w sali 2", "pl"],
      ["Nowe klucze są gotowe w recepcji", "pl"],
      ["Cuma günü toplantı odasında buluşma", "tr"],
      ["Yeni anahtarlar resepsiyonda hazır", "tr"],
      ["Team briefing on Friday in room 2", "en"],
    ];
    for (const [stichworte, sprache] of harmlos) {
      const r = await ruf({ vorlage: "freitext", stichworte, sprache });
      expect(r.status, `${sprache}:${stichworte}`).toBe("ok");
    }
  });
});

describe("PROD-11 / ID 82: 320px/390px Layout-Überlaufschutz & strikt ehrliches geprueft: false", () => {
  const katalog = {
    verfuegbar: true,
    sprachen: [...NACHRICHTEN_SPRACHEN],
    stichworte: { min: 3, max: 200 },
    vorlagen: [
      { id: "schichtwechsel", titel: "Schichtwechsel", parameter: ["datum", "dienstart", "einheit"] },
      { id: "freitext", titel: "Hinweis der Planung", parameter: ["stichworte"] },
    ],
  };

  it("WerkstattFormular und WerkstattEntwurf setzen Umbruch- und Breiten-Schutz für 320px/390px-Viewports", async () => {
    const langEinheit = { id: "e1", name: "Wohnbereich Sonnenhof Nord-Ost-Erweiterungsgebäude" };
    const langDienst = { id: "F", name: "Frühdienst Intensivpflege Spezialbereich" };
    for (const sprache of ["en", "pl", "tr"]) {
      const htmlForm = renderToStaticMarkup(h(WerkstattFormular, {
        rolle: "leitung",
        katalog,
        einheiten: [langEinheit],
        dienstarten: [langDienst],
        eingaben: { vorlage: "schichtwechsel", datum: "2026-11-04", monat: "", dienstart: "F", einheit: "e1", stichworte: "", sprache },
        busy: false,
        meldung: "",
        ergebnis: null,
        kopiert: false,
        onEingabe() {},
        onLos() {},
        onText() {},
        onKopieren() {},
      }));
      expect(htmlForm, `${sprache}:border-box`).toContain("box-sizing:border-box");
      expect(htmlForm, `${sprache}:overflow-wrap`).toContain("overflow-wrap:anywhere");
      expect(htmlForm, `${sprache}:grid-minmax`).toContain("minmax(min(180px, 100%), 1fr)");
      expect(htmlForm, `${sprache}:field-min-width`).toContain("min-width:0");
      expect(htmlForm, `${sprache}:btn-wrap`).toContain("white-space:normal");
      expect(htmlForm, `${sprache}:geprueft-false`).toContain('data-uebersetzung-geprueft="false"');
      expect(htmlForm, `${sprache}:muttersprachlich-false`).toContain('data-muttersprachlich-freigegeben="false"');

      const antwort = await ruf({ vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1", sprache });
      expect(antwort.uebersetzung.geprueft, `${sprache}:server-geprueft`).toBe(false);
      const htmlEntwurf = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: antwort }));
      expect(htmlEntwurf, `${sprache}:entwurf-wrap`).toContain("overflow-wrap:anywhere");
      expect(htmlEntwurf, `${sprache}:entwurf-btn-wrap`).toContain("white-space:normal");
      expect(htmlEntwurf, `${sprache}:entwurf-geprueft-false`).toContain('data-uebersetzung-geprueft="false"');
      expect(htmlEntwurf, `${sprache}:entwurf-muttersprachlich-false`).toContain('data-muttersprachlich-freigegeben="false"');
    }
  });

  it("UEBERSETZUNG_PRUEFSTAND und sprachenStrukturPruefen bleiben strikt ehrlich auf geprueft: false", () => {
    expect(UEBERSETZUNG_PRUEFSTAND.strukturGeprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(false);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    expect(UEBERSETZUNG_HINWEIS).toContain("nicht von einer sprachkundigen Person geprüft");
    expect(UEBERSETZUNG_MODELL_HINWEIS).toContain("nicht von einer sprachkundigen Person geprüft");
    const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN);
    expect(r.ok).toBe(true);
    expect(r.geprueft).toBe(false);
    expect(r.muttersprachlichFreigegeben).toBe(false);
  });
});
