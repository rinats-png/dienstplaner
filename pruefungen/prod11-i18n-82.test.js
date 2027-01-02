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
   - E6 Option A (2026-12-31): fester Katalog geprueft: true, muttersprachlichFreigegeben: false;
     sprachenStrukturPruefen() sowie modell/nicht_verfuegbar bleiben geprueft: false
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_FREIGABE_HINWEIS,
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
  WERKSTATT_TEXTE,
  WerkstattEntwurf,
  WerkstattFormular,
} from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const ruf = (anfrage, b = betrieb(), extra = {}) => nachrichtenEntwurf({
  sitzung: S.leitung,
  anfrage,
  heute: HEUTE,
  ladeBestand: async () => bestand(b),
  schalter: AN,
  funktionenFreigegeben: ["F5"],
  ...extra,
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

describe("PROD-11 / ID 82: 320px/390px Layout-Überlaufschutz & E6 Option-A-Freigabe ohne muttersprachliche Zertifizierung", () => {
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
      expect(htmlForm, `${sprache}:geprueft-true`).toContain('data-uebersetzung-geprueft="true"');
      expect(htmlForm, `${sprache}:muttersprachlich-false`).toContain('data-muttersprachlich-freigegeben="false"');

      const antwort = await ruf({ vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1", sprache });
      expect(antwort.uebersetzung.geprueft, `${sprache}:server-geprueft`).toBe(true);
      expect(antwort.uebersetzung.muttersprachlichFreigegeben, `${sprache}:server-muttersprachlich`).toBe(false);
      const htmlEntwurf = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: antwort }));
      expect(htmlEntwurf, `${sprache}:entwurf-wrap`).toContain("overflow-wrap:anywhere");
      expect(htmlEntwurf, `${sprache}:entwurf-btn-wrap`).toContain("white-space:normal");
      expect(htmlEntwurf, `${sprache}:entwurf-geprueft-true`).toContain('data-uebersetzung-geprueft="true"');
      expect(htmlEntwurf, `${sprache}:entwurf-muttersprachlich-false`).toContain('data-muttersprachlich-freigegeben="false"');
    }
  });

  it("UEBERSETZUNG_PRUEFSTAND aktiviert Option A; sprachenStrukturPruefen und muttersprachlichFreigegeben bleiben strikt false", () => {
    expect(UEBERSETZUNG_PRUEFSTAND.strukturGeprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    expect(UEBERSETZUNG_PRUEFSTAND.hinweis).toBe(UEBERSETZUNG_FREIGABE_HINWEIS);
    expect(UEBERSETZUNG_FREIGABE_HINWEIS).toContain("keine muttersprachliche Zertifizierung");
    expect(UEBERSETZUNG_HINWEIS).toContain("nicht von einer sprachkundigen Person geprüft");
    expect(UEBERSETZUNG_MODELL_HINWEIS).toContain("nicht von einer sprachkundigen Person geprüft");
    const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN);
    expect(r.ok).toBe(true);
    expect(r.geprueft).toBe(false);
    expect(r.muttersprachlichFreigegeben).toBe(false);
  });
});

describe("W18-03 Defense-in-Depth: Hinweis-Spoof, modellKenn.geprueft !== true & MUSTER_GESUNDHEIT_FREMD", () => {
  it("WerkstattEntwurf ignoriert gespooftes uebersetzung.hinweis bei ungeprüften und freigegebenen Entwürfen (inkl. de, freitext & modell)", () => {
    const spoof = "FREIGEGEBEN_SPOOF";
    const faelle = [
      ["vorformuliert-en", { sprache: "en", uebersetzung: { status: "vorformuliert", geprueft: false, hinweis: spoof } }, UEBERSETZUNG_HINWEIS],
      ["vorformuliert-spoof-hinweis-tr", { sprache: "tr", uebersetzung: { status: "vorformuliert", geprueft: true, hinweis: spoof } }, UEBERSETZUNG_FREIGABE_HINWEIS],
      ["vorformuliert-de", { sprache: "de", uebersetzung: { status: "vorformuliert", geprueft: false, hinweis: spoof } }, UEBERSETZUNG_HINWEIS],
      ["vorformuliert-freitext-spoof-en", { sprache: "en", vorlage: { id: "freitext", titel: "Hinweis der Planung" }, uebersetzung: { status: "vorformuliert", geprueft: true, hinweis: spoof } }, UEBERSETZUNG_HINWEIS],
      [
        "modell-pl",
        {
          sprache: "pl",
          vorlage: { id: "freitext", titel: "Hinweis der Planung" },
          modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: false } },
          uebersetzung: { status: "modell", geprueft: true, hinweis: spoof },
        },
        UEBERSETZUNG_MODELL_HINWEIS,
      ],
      [
        "modell-spoof-falsche-vorlage",
        {
          sprache: "en",
          vorlage: { id: "planaenderung", titel: "Planänderung" },
          uebersetzung: { status: "modell", geprueft: true, hinweis: spoof },
        },
        UEBERSETZUNG_HINWEIS,
      ],
    ];
    for (const [label, extra, erwartet] of faelle) {
      const html = renderToStaticMarkup(h(WerkstattEntwurf, {
        rolle: "leitung",
        ergebnis: {
          status: "ok",
          vorlage: { id: "planaenderung", titel: "Planänderung" },
          entwurf: { betreff: "Betreff", text: "Text." },
          empfaenger: [],
          ...extra,
        },
      }));
      expect(html, label).not.toContain(spoof);
      expect(html, label).toContain(erwartet);
    }
  });

  it("WerkstattEntwurf zeigt entwurfUngeprueft fail-closed für jedes modellKenn.geprueft !== true", () => {
    for (const wert of [false, undefined, null, 0, "true"]) {
      const html = renderToStaticMarkup(h(WerkstattEntwurf, {
        rolle: "leitung",
        ergebnis: {
          status: "ok",
          vorlage: { id: "freitext", titel: "Hinweis der Planung" },
          entwurf: { betreff: "Betreff", text: "Text." },
          empfaenger: [],
          modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: wert } },
        },
      }));
      expect(html, String(wert)).toContain(WERKSTATT_TEXTE.entwurfUngeprueft);
    }
    const htmlGeprueft = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        vorlage: { id: "freitext", titel: "Hinweis der Planung" },
        entwurf: { betreff: "Betreff", text: "Text." },
        empfaenger: [],
        modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true } },
      },
    }));
    expect(htmlGeprueft).not.toContain(WERKSTATT_TEXTE.entwurfUngeprueft);
  });

  it("MUSTER_GESUNDHEIT_FREMD sperrt geschlossene PL-/TR-/EN-/DE-Lücken in Stichworten und Modelltexten ohne Fehlalarme", async () => {
    const gesperrteStichworte = [
      "Kwarantanna na oddziale",
      "Pracownik na kwarantannie",
      "Wypadek przy pracy",
      "Nieobecność po wypadku",
      "Operacja w piątek",
      "Po operacji wraca jutro",
      "Izolacja w sali",
      "Infekcja w zespole",
      "Niepełnosprawność potwierdzona",
      "Karantina süreci başladı",
      "Ekip karantinada",
      "Grip oldu bugün",
      "Gripten dolayı değişti",
      "Gribi ağır geçiyor",
      "Kaza sonrası değişiklik",
      "İş kazası bildirimi",
      "Kazadan sonra bilgi",
      "Enfeksiyon riski var",
      "Yaralanma bildirimi",
      "Isolation ward note",
      "Infection update",
      "Surgery tomorrow",
    ];
    for (const stichworte of gesperrteStichworte) {
      let aufgerufen = false;
      const gw = {
        ausfuehren: async () => {
          aufgerufen = true;
          return {
            status: "fertig",
            ergebnis: { text: "OK" },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
          };
        },
      };
      const r = await ruf({ vorlage: "freitext", stichworte, sprache: "pl" }, betrieb(), { gateway: gw });
      expect(r, stichworte).toMatchObject({ status: "abgelehnt", grund: "eingabe_gesperrt" });
      expect(aufgerufen, `gateway:${stichworte}`).toBe(false);
    }

    const gesperrteModellTexte = [
      ["pl", "Kwarantanna na zmianie."],
      ["pl", "Wypadek na zmianie."],
      ["pl", "Operacja jutro."],
      ["tr", "Karantina bilgisi."],
      ["tr", "Grip vakası."],
      ["tr", "Kaza bildirimi."],
      ["en", "Employee on Urlaub."],
      ["en", "Abwesenheit noted."],
      ["en", "Fehlzeit reported."],
      ["en", "Fieber reported."],
      ["en", "Erkältung reported."],
      ["en", "Infekt noted."],
      ["en", "Klärung pending."],
      ["en", "Betriebsrat informed."],
      ["en", "Magen-Darm reported."],
      ["en", "Isolation required."],
    ];
    for (const [sprache, text] of gesperrteModellTexte) {
      const gw = {
        ausfuehren: async () => ({
          status: "fertig",
          ergebnis: { text },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
        }),
      };
      const r = await ruf({ vorlage: "freitext", stichworte: "Teamsitzung am Freitag", sprache }, betrieb(), { gateway: gw });
      expect(r.uebersetzung.status, `${sprache}:${text}`).toBe("nicht_verfuegbar");
      expect(r.entwurf.text, `${sprache}:${text}`).not.toContain(text);
    }

    for (const [stichworte, sprache] of [
      ["Kazanılan ödül toplantısı", "tr"],
      ["Wypada sprawdzić grafik", "pl"],
      ["Bitte den Griff am Schrank melden", "de"],
    ]) {
      const r = await ruf({ vorlage: "freitext", stichworte, sprache });
      expect(r.status, `${sprache}:${stichworte}`).toBe("ok");
    }

    // Im Fremdsprachen-Modellpfad darf unser engeres magen(...)-Muster "Magenta" nicht fälschlich sperren.
    const magentaModell = await ruf(
      { vorlage: "freitext", stichworte: "Teamsitzung am Freitag", sprache: "tr" },
      betrieb(),
      {
        gateway: {
          ausfuehren: async () => ({
            status: "fertig",
            ergebnis: { text: "Magenta klasör hazır." },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
          }),
        },
      },
    );
    expect(magentaModell.status).toBe("ok");
    expect(magentaModell.uebersetzung.status).toBe("modell");
    expect(magentaModell.entwurf.text).toBe("Magenta klasör hazır.");
  });
});
