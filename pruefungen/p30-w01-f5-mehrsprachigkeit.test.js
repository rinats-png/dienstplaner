/* ==========================================================================
   P30-W01 — ID 82 Mehrsprachigkeit F5 (de/en/pl/tr)

   Prüft und sichert ab:
   - Platzhalter-Parität zwischen de/en/pl/tr (inkl. Referenz- und Überzähligkeitsprüfung)
   - Fehlende / doppelte / fremde Schlüssel sowie Unveränderlichkeit (Object.freeze)
   - HTML-/Steuerzeichen-Escaping und Abweisung giftiger Eingaben (auch in Namen der Sicht)
   - Sicheren Fallback auf „de“ bei unbekannter Sprache in den Sprach-Hilfsfunktionen
     (API-Grenze nachrichtenEntwurf weist unbekannte Sprachen weiterhin fail-closed mit KI_EINGABE ab)
   - Keine leeren Strings, keine abgeschnittenen Texte, Längen- und IBAN-Falschtreffer-Prüfung
   - E6 Option A (strukturGeprueft: true, geprueft: true, muttersprachlichFreigegeben: false für festen Katalog;
     sprachenStrukturPruefen() und Freitext/Modell bleiben geprueft: false)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NACHRICHTEN_SPRACHEN,
  ERLAUBTE_VORLAGEN_PLATZHALTER,
  UEBERSETZUNG_FREIGABE_HINWEIS,
  UEBERSETZUNG_HINWEIS,
  UEBERSETZUNG_PRUEFSTAND,
  spracheAufloesen,
  sprachdaten,
  uebersetzteVorlage,
  datumInSprache,
  monatInSprache,
  uhrzeitInSprache,
  freitextBetreffInSprache,
  steuerzeichenEntfernen,
  enthaeltSteuerOderHtml,
  htmlTextEscapen,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import {
  nachrichtenEntwurf,
  NACHRICHTEN_VORLAGEN,
  FREITEXT_VORLAGE,
  F5_GRENZEN,
} from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import {
  FREMDSPRACHEN_HINWEISE,
  WERKSTATT_TEXTE,
  WerkstattEntwurf,
  WerkstattFormular,
} from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const BASIS_ANFRAGE = {
  schichtwechsel: { vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1" },
  planaenderung: { vorlage: "planaenderung", datum: "2026-11-04", einheit: "e2" },
  dienstplan_veroeffentlicht: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" },
  erinnerung_dienstplan: { vorlage: "erinnerung_dienstplan", monat: "2026-12" },
  dienstbeginn_erinnerung: { vorlage: "dienstbeginn_erinnerung", datum: "2026-11-05", dienstart: "N", einheit: "e2" },
};
const PLATZHALTER_MUSTER = /\{([A-Za-zÄÖÜäöüß]+)\}/g;
const sortiertePlatzhalter = (text) => [...String(text).matchAll(PLATZHALTER_MUSTER)].map((m) => m[1]).sort();
const ruf = (anfrage, b = betrieb()) => nachrichtenEntwurf({
  sitzung: S.leitung,
  anfrage,
  heute: HEUTE,
  ladeBestand: async () => bestand(b),
  schalter: AN,
  funktionenFreigegeben: ["F5"],
});

describe("P30-W01 / ID 82: Vollständigkeit, Parität, keine leeren oder abgeschnittenen Texte", () => {
  it("deckt genau de, en, pl und tr mit identischen Vorlagen und Platzhaltern ab", () => {
    expect(NACHRICHTEN_SPRACHEN).toEqual(["de", "en", "pl", "tr"]);
    expect(Object.isFrozen(NACHRICHTEN_SPRACHEN)).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND).toEqual({
      strukturGeprueft: true,
      geprueft: true,
      muttersprachlichFreigegeben: false,
      sprachen: ["en", "pl", "tr"],
      hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
    });

    const erlaubt = new Set(ERLAUBTE_VORLAGEN_PLATZHALTER);
    const deIds = NACHRICHTEN_VORLAGEN.map((v) => v.id).sort();
    expect(deIds.length).toBeGreaterThanOrEqual(5);

    for (const sprache of ["en", "pl", "tr"]) {
      const sd = sprachdaten(sprache);
      expect(sd, sprache).not.toBeNull();
      expect(Object.keys(sd.texte).sort(), `${sprache} Schlüssel`).toEqual(deIds);
      expect(Object.isFrozen(sd), `${sprache} frozen`).toBe(true);
      expect(Object.isFrozen(sd.wochentage), `${sprache} wochentage frozen`).toBe(true);
      expect(Object.isFrozen(sd.monate), `${sprache} monate frozen`).toBe(true);
      expect(Object.isFrozen(sd.texte), `${sprache} texte frozen`).toBe(true);
      if (sd.monateNominativ) expect(Object.isFrozen(sd.monateNominativ), `${sprache} monateNominativ frozen`).toBe(true);

      expect(sd.freitextBetreff.trim().length, `${sprache} freitextBetreff`).toBeGreaterThan(0);
      expect(enthaeltSteuerOderHtml(sd.freitextBetreff), `${sprache} freitextBetreff sauber`).toBe(false);
      expect([...sd.freitextBetreff].length, `${sprache} freitextBetreff laenge`).toBeLessThanOrEqual(F5_GRENZEN.betreff);

      for (const ref of NACHRICHTEN_VORLAGEN) {
        const u = uebersetzteVorlage(sprache, ref.id);
        expect(u, `${sprache}:${ref.id}`).not.toBeNull();
        expect(Object.isFrozen(u), `${sprache}:${ref.id} frozen`).toBe(true);
        for (const feld of ["betreff", "text"]) {
          const deWert = ref[feld];
          const zielWert = u[feld];
          expect(zielWert.trim(), `${sprache}:${ref.id}:${feld} nicht leer`).toBe(zielWert);
          expect(zielWert.length, `${sprache}:${ref.id}:${feld} laenge`).toBeGreaterThan(0);
          expect(zielWert, `${sprache}:${ref.id}:${feld} doppelte Leerzeichen`).not.toMatch(/ {2,}/);
          expect(zielWert, `${sprache}:${ref.id}:${feld} Auslassung`).not.toMatch(/\.\.\.|…/);
          expect(enthaeltSteuerOderHtml(zielWert), `${sprache}:${ref.id}:${feld} sauber`).toBe(false);
          const refPh = sortiertePlatzhalter(deWert);
          const zielPh = sortiertePlatzhalter(zielWert);
          expect(zielPh, `${sprache}:${ref.id}:${feld} Parität`).toEqual(refPh);
          for (const ph of zielPh) expect(erlaubt.has(ph), `${sprache}:${ref.id}:${feld}:${ph}`).toBe(true);
        }
        expect(u.text, `${sprache}:${ref.id}:text Satzende`).toMatch(/[.!?]$/);
        expect(ref.text, `de:${ref.id}:text Satzende`).toMatch(/[.!?]$/);
      }
    }

    expect(FREITEXT_VORLAGE.betreff.trim().length).toBeGreaterThan(0);
    expect(FREITEXT_VORLAGE.text.trim().length).toBeGreaterThan(0);
    expect(FREITEXT_VORLAGE.text).toMatch(/[.!?]$/);
  });

  it("besteht sprachenStrukturPruefen mit Längen- und IBAN-Falschtrefferprüfung über 2026 und 2028", () => {
    for (const jahr of [2026, 2028]) {
      const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, {
        jahr,
        maxBetreff: F5_GRENZEN.betreff,
        maxText: F5_GRENZEN.text,
      });
      expect(r.ok, String(jahr)).toBe(true);
      expect(r.strukturGeprueft, String(jahr)).toBe(true);
      expect(r.geprueft, String(jahr)).toBe(false);
      expect(r.muttersprachlichFreigegeben, String(jahr)).toBe(false);
      expect(r.fehler, String(jahr)).toEqual([]);
      expect(r.tageGeprueft, String(jahr)).toBe(jahr === 2028 ? 366 : 365);
    }
  });

  it("erkennt fehlende, doppelte, überzählige, leere, abgeschnittene, zu lange und giftige Vorlagen", () => {
    const mitDoppelt = [NACHRICHTEN_VORLAGEN[0], NACHRICHTEN_VORLAGEN[0]];
    expect(sprachenStrukturPruefen(mitDoppelt).fehler).toContain("de:schichtwechsel:DOPPELTE_VORLAGE");

    const nurEine = [NACHRICHTEN_VORLAGEN[0]];
    const ueberzaehlig = sprachenStrukturPruefen(nurEine);
    expect(ueberzaehlig.ok).toBe(false);
    expect(ueberzaehlig.fehler).toContain("en:planaenderung:UEBERZAEHLIGE_VORLAGE");
    expect(ueberzaehlig.fehler).toContain("pl:planaenderung:UEBERZAEHLIGE_VORLAGE");
    expect(ueberzaehlig.fehler).toContain("tr:planaenderung:UEBERZAEHLIGE_VORLAGE");

    const mitHtml = [{ id: "schichtwechsel", betreff: "<b>Shift</b> {Datum}", text: NACHRICHTEN_VORLAGEN[0].text }];
    expect(sprachenStrukturPruefen(mitHtml).fehler).toContain("de:schichtwechsel:betreff:HTML_INHALT");

    const mitSteuer = [{ id: "schichtwechsel", betreff: "Shift\u0007 {Datum}", text: NACHRICHTEN_VORLAGEN[0].text }];
    expect(sprachenStrukturPruefen(mitSteuer).fehler).toContain("de:schichtwechsel:betreff:STEUER_ZEICHEN");

    const abgeschnitten = [{ id: "schichtwechsel", betreff: "Shift {Datum}", text: "Hallo {Datum}..." }];
    expect(sprachenStrukturPruefen(abgeschnitten).fehler).toContain("de:schichtwechsel:text:ABGESCHNITTEN");

    const leerText = [{ id: "schichtwechsel", betreff: " ", text: NACHRICHTEN_VORLAGEN[0].text }];
    expect(sprachenStrukturPruefen(leerText).fehler).toContain("de:schichtwechsel:betreff:LEERER_TEXT");

    const zuLang = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { maxBetreff: 20, maxText: 40 });
    expect(zuLang.ok).toBe(false);
    expect(zuLang.fehler.some((f) => f.includes("BETREFF_ZU_LANG"))).toBe(true);
    expect(zuLang.fehler.some((f) => f.includes("TEXT_ZU_LANG"))).toBe(true);
  });

  it("hält für alle 5 Vorlagen in de/en/pl/tr die Grenzen und Nicht-Leere ein", async () => {
    for (const sprache of NACHRICHTEN_SPRACHEN) {
      for (const id of Object.keys(BASIS_ANFRAGE)) {
        const r = await ruf({ ...BASIS_ANFRAGE[id], sprache });
        expect(r.status, `${sprache}:${id}`).toBe("ok");
        expect(r.entwurf.betreff.trim().length, `${sprache}:${id}:betreff`).toBeGreaterThan(0);
        expect(r.entwurf.text.trim().length, `${sprache}:${id}:text`).toBeGreaterThan(0);
        expect([...r.entwurf.betreff].length, `${sprache}:${id}:betreff max`).toBeLessThanOrEqual(F5_GRENZEN.betreff);
        expect([...r.entwurf.text].length, `${sprache}:${id}:text max`).toBeLessThanOrEqual(F5_GRENZEN.text);
        expect(r.entwurf.text, `${sprache}:${id}:text`).toMatch(/[.!?]$/);
        expect(enthaeltSteuerOderHtml(r.entwurf.betreff), `${sprache}:${id}:betreff sauber`).toBe(false);
        expect(enthaeltSteuerOderHtml(r.entwurf.text), `${sprache}:${id}:text sauber`).toBe(false);
      }
    }
  });
});

describe("P30-W01 / ID 82: Sicherer Fallback auf de bei unbekannter Sprache", () => {
  it("spracheAufloesen fällt für unbekannte, leere, nicht-Text- und Prototyp-Werte sicher auf de zurück", () => {
    for (const s of ["de", "en", "pl", "tr"]) expect(spracheAufloesen(s), s).toBe(s);
    for (const u of ["fr", "ru", "EN", "DE", "", "de ", "en\n", null, undefined, 42, ["en"], { de: 1 }, "__proto__", "constructor", "toString"]) {
      expect(spracheAufloesen(u), String(u)).toBe("de");
    }
  });

  it("sprachdaten und uebersetzteVorlage bleiben für de, Unbekanntes und Prototyp-Schlüssel null", () => {
    for (const u of ["de", "fr", "__proto__", "constructor", "toString", "", null, undefined]) {
      expect(sprachdaten(u), String(u)).toBeNull();
      expect(uebersetzteVorlage(u, "schichtwechsel"), String(u)).toBeNull();
    }
    for (const id of ["unbekannt", "__proto__", "constructor", "toString", ""]) {
      expect(uebersetzteVorlage("en", id), id).toBeNull();
    }
  });

  it("Format-Helfer fallen bei de und unbekannten Sprachen ohne Absturz auf Deutsch zurück", () => {
    expect(datumInSprache("de", "2026-11-04")).toBe("Mittwoch, 4. November 2026");
    expect(monatInSprache("de", "2026-11")).toBe("November 2026");
    expect(uhrzeitInSprache("de", "06:00", "14:00")).toBe("06:00 bis 14:00");
    expect(freitextBetreffInSprache("de")).toBe("Hinweis der Planung");

    for (const unbekannt of ["fr", "EN", "", null, undefined, "__proto__", "constructor"]) {
      expect(datumInSprache(unbekannt, "2026-11-04"), String(unbekannt)).toBe("Mittwoch, 4. November 2026");
      expect(monatInSprache(unbekannt, "2026-11"), String(unbekannt)).toBe("November 2026");
      expect(uhrzeitInSprache(unbekannt, "06:00", "14:00"), String(unbekannt)).toBe("06:00 bis 14:00");
      expect(freitextBetreffInSprache(unbekannt), String(unbekannt)).toBe("Hinweis der Planung");
    }
  });

  it("Format-Helfer weisen ungültige Datums-, Monats- und Uhrzeitwerte strikt ab", () => {
    expect(() => datumInSprache("en", "2026-02-30")).toThrow(RangeError);
    expect(() => datumInSprache("de", "2026-11-04<script>")).toThrow(RangeError);
    expect(() => monatInSprache("pl", "2026-13")).toThrow(RangeError);
    expect(() => monatInSprache("tr", "2026-00")).toThrow(RangeError);
    expect(() => uhrzeitInSprache("en", "<script>", "14:00")).toThrow(RangeError);
    expect(() => uhrzeitInSprache("tr", "06:00", "14:00\u0007")).toThrow(RangeError);
  });

  it("API-Grenze nachrichtenEntwurf lehnt unbekannte Sprachen weiter fail-closed mit KI_EINGABE ab", async () => {
    for (const sprache of ["fr", "EN", "__proto__", "", null]) {
      let fehler;
      try {
        await ruf({ ...BASIS_ANFRAGE.schichtwechsel, sprache });
      } catch (e) {
        fehler = e;
      }
      expect(fehler && fehler.code, String(sprache)).toBe("KI_EINGABE");
      expect(fehler.message).toBe("Anfrage ungültig.");
    }
  });
});

describe("P30-W01 / ID 82: HTML- und Steuerzeichen-Escaping sowie Abweisung im Kern", () => {
  it("steuerzeichenEntfernen entfernt ASCII-Steuer- und unsichtbare Formatzeichen", () => {
    expect(steuerzeichenEntfernen("Hal\u0000lo\u0007 \u001b[31mWe\u200blt\u202e\ufeff\r\n")).toBe("Hallo [31mWelt");
    expect(steuerzeichenEntfernen(null)).toBe("");
  });

  it("htmlTextEscapen escapet HTML-Sonderzeichen und entfernt Steuerzeichen", () => {
    expect(htmlTextEscapen(`<script>alert("x")</script> & 'y'\u0007\u202e`))
      .toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;");
    expect(htmlTextEscapen(undefined)).toBe("");
  });

  it("türkischer Apostroph in festen Vorlagen bleibt im Klartext unverändert (kein Doppel-Escaping)", async () => {
    const r = await ruf({ ...BASIS_ANFRAGE.schichtwechsel, sprache: "tr" });
    expect(r.status).toBe("ok");
    expect(r.entwurf.text).toContain("CENTRIC'teki");
    expect(r.entwurf.text).not.toContain("&#39;");
  });

  it("verweigert Einheits- und Dienstartnamen mit Steuerzeichen, BiDi-Overrides oder HTML in allen Sprachen", async () => {
    const gift = [
      "Station\u0007Nord",
      "Station\u001b[31m",
      "Station \u202eNord",
      "Station\r\nNord",
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "<!-- hidden -->",
      "javascript:alert(1)",
      "Station {Datum}",
    ];
    for (const wert of gift) {
      const bEinheit = betrieb();
      bEinheit.einheiten = bEinheit.einheiten.map((e) => (e.id === "e1" ? { ...e, name: wert } : e));
      const bDienst = betrieb();
      bDienst.dienstarten = bDienst.dienstarten.map((d) => (d.id === "F" ? { ...d, name: wert } : d));
      for (const sprache of NACHRICHTEN_SPRACHEN) {
        for (const [art, b] of [["einheit", bEinheit], ["dienstart", bDienst]]) {
          const r = await ruf({ ...BASIS_ANFRAGE.schichtwechsel, sprache }, b);
          expect(r.status, `${art}:${sprache}:${wert}`).toBe("abgelehnt");
          expect(r.grund, `${art}:${sprache}:${wert}`).toBe("verbotener_inhalt");
          expect(r.entwurf, `${art}:${sprache}:${wert}`).toBeUndefined();
        }
      }
    }
  });

  it("verweigert HTML-Kommentare, unclosed Tags und javascript:-Muster in Stichworten", async () => {
    for (const stichworte of ["Hinweis <!-- versteckt -->", "Hinweis <script alert(1)", "Link javascript:alert(1)"]) {
      const r = await ruf({ vorlage: "freitext", stichworte });
      expect(r.status, stichworte).toBe("abgelehnt");
      expect(r.grund, stichworte).toBe("eingabe_gesperrt");
      expect(r.entwurf, stichworte).toBeUndefined();
    }
  });
});

describe("P30-W01 / ID 82: F5 UI lang-Barrierefreiheit & lokalisierte Hinweise (de/en/pl/tr)", () => {
  const katalog = {
    verfuegbar: true,
    sprachen: [...NACHRICHTEN_SPRACHEN],
    stichworte: { min: 3, max: 200 },
    vorlagen: [{ id: "planaenderung", titel: "Planänderung", parameter: ["datum", "einheit"] }],
  };
  const formular = (sprache) => renderToStaticMarkup(h(WerkstattFormular, {
    rolle: "leitung",
    katalog,
    einheiten: [{ id: "e1", name: "Bereich Nord" }],
    dienstarten: [],
    eingaben: { vorlage: "planaenderung", datum: "2026-11-04", monat: "", dienstart: "", einheit: "e1", stichworte: "", sprache },
    busy: false,
    meldung: "",
    ergebnis: null,
    kopiert: false,
    onEingabe() {},
    onLos() {},
    onText() {},
    onKopieren() {},
  }));

  it("hält FREMDSPRACHEN_HINWEISE vollständig, unveränderlich und sauber für en/pl/tr", () => {
    expect(Object.isFrozen(FREMDSPRACHEN_HINWEISE)).toBe(true);
    expect(Object.keys(FREMDSPRACHEN_HINWEISE).sort()).toEqual(["en", "pl", "tr"]);
    for (const sprache of ["en", "pl", "tr"]) {
      const eintrag = FREMDSPRACHEN_HINWEISE[sprache];
      expect(Object.isFrozen(eintrag), sprache).toBe(true);
      for (const feld of ["label", "entwurfLabel", "hinweis"]) {
        expect(eintrag[feld].trim().length, `${sprache}:${feld}`).toBeGreaterThan(0);
        expect(enthaeltSteuerOderHtml(eintrag[feld]), `${sprache}:${feld}`).toBe(false);
        expect(eintrag[feld], `${sprache}:${feld}`).not.toMatch(/\bKI\b|Intelligence|Senden|Versenden|Abschicken/);
      }
    }
  });

  it("WerkstattFormular zeigt Option-A-Freigabehinweis ohne Widerspruch bei en/pl/tr, nichts bei de", () => {
    const deHtml = formular("de");
    expect(deHtml).not.toContain("data-sprache-auswahl=");
    expect(deHtml).not.toContain(WERKSTATT_TEXTE.pruefstandOffen);
    expect(deHtml).not.toContain(UEBERSETZUNG_FREIGABE_HINWEIS);

    for (const sprache of ["en", "pl", "tr"]) {
      const html = formular(sprache);
      const info = FREMDSPRACHEN_HINWEISE[sprache];
      expect(html, sprache).toContain(`data-sprache-auswahl="${sprache}"`);
      expect(html, sprache).toContain('data-uebersetzung-geprueft="true"');
      expect(html, sprache).toContain('data-muttersprachlich-freigegeben="false"');
      expect(html, sprache).toContain(`<p lang="de">${UEBERSETZUNG_FREIGABE_HINWEIS}</p>`);
      expect(html, sprache).not.toContain(WERKSTATT_TEXTE.pruefstandOffen);
      expect(html, sprache).not.toContain(info.entwurfLabel);
      expect(html, sprache).not.toContain(info.hinweis);
    }
  });

  it("WerkstattEntwurf setzt lang-Attribute, zeigt Option-A-Freigabehinweis und bleibt bei muttersprachlichFreigegeben-/freitext-Spoofs fail-closed", async () => {
    for (const sprache of ["en", "pl", "tr"]) {
      const antwort = await ruf({ ...BASIS_ANFRAGE.planaenderung, sprache });
      const info = FREMDSPRACHEN_HINWEISE[sprache];
      const html = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: antwort }));
      expect(html, sprache).toContain(`<span lang="${sprache}">${info.label}</span>`);
      expect(html, sprache).not.toContain(info.entwurfLabel);
      expect(html, sprache).toContain(`<span lang="${sprache}">${antwort.entwurf.betreff}</span>`);
      expect(html, sprache).toMatch(new RegExp(`<textarea[^>]*lang="${sprache}"`));
      expect(html, sprache).toContain('data-uebersetzung-geprueft="true"');
      expect(html, sprache).toContain('data-muttersprachlich-freigegeben="false"');
      expect(html, sprache).toContain(`<p lang="de">${UEBERSETZUNG_FREIGABE_HINWEIS}</p>`);
      expect(html, sprache).not.toContain(WERKSTATT_TEXTE.pruefstandOffen);
      expect(html, sprache).not.toContain(info.hinweis);
      expect(html, sprache).toContain(`<p lang="de">${antwort.original.betreff}</p>`);

      const gefaelscht = {
        ...antwort,
        uebersetzung: { ...antwort.uebersetzung, geprueft: true, muttersprachlichFreigegeben: true },
      };
      const htmlGefaelscht = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: gefaelscht }));
      expect(htmlGefaelscht, `${sprache}:spoof-muttersprachlich`).toContain('data-uebersetzung-geprueft="true"');
      expect(htmlGefaelscht, `${sprache}:spoof-muttersprachlich`).toContain('data-muttersprachlich-freigegeben="false"');
      expect(htmlGefaelscht, `${sprache}:spoof-muttersprachlich`).toContain(`<p lang="de">${UEBERSETZUNG_FREIGABE_HINWEIS}</p>`);

      const ungeprueft = {
        ...antwort,
        uebersetzung: { status: "vorformuliert", geprueft: false, muttersprachlichFreigegeben: true, hinweis: UEBERSETZUNG_HINWEIS },
      };
      const htmlUngeprueft = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ungeprueft }));
      expect(htmlUngeprueft, `${sprache}:spoof-ungeprueft`).toContain('data-uebersetzung-geprueft="false"');
      expect(htmlUngeprueft, `${sprache}:spoof-ungeprueft`).toContain('data-muttersprachlich-freigegeben="false"');
      expect(htmlUngeprueft, `${sprache}:spoof-ungeprueft`).toContain(WERKSTATT_TEXTE.pruefstandOffen);
      expect(htmlUngeprueft, `${sprache}:spoof-ungeprueft`).toContain(`<p lang="${sprache}">${info.hinweis}</p>`);

      const freitextSpoof = {
        ...antwort,
        vorlage: { id: "freitext", titel: "Hinweis der Planung" },
        uebersetzung: { status: "vorformuliert", geprueft: true, muttersprachlichFreigegeben: true, hinweis: "SPOOF" },
      };
      const htmlFreitextSpoof = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: freitextSpoof }));
      expect(htmlFreitextSpoof, `${sprache}:spoof-freitext`).toContain('data-uebersetzung-geprueft="false"');
      expect(htmlFreitextSpoof, `${sprache}:spoof-freitext`).toContain('data-muttersprachlich-freigegeben="false"');
      expect(htmlFreitextSpoof, `${sprache}:spoof-freitext`).not.toContain("SPOOF");
    }

    const fallback = await ruf({ vorlage: "freitext", stichworte: "Teamsitzung morgen", sprache: "en" });
    const htmlFallback = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: fallback }));
    expect(htmlFallback).toContain(WERKSTATT_TEXTE.uebersetzungFehlt);
    expect(htmlFallback).not.toContain('lang="en"');
    expect(htmlFallback).not.toContain(FREMDSPRACHEN_HINWEISE.en.hinweis);
    expect(htmlFallback).not.toContain("data-uebersetzung-geprueft=");
  });
});
