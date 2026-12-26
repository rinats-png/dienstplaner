/* ==========================================================================
   WAVE-25Z — ID 82 Mehrsprachigkeit F5 gezielte Defektbehebungen

   1. pruefer.mjs: Im F5-Freitext/Übersetzungspfad (erlaubt.f5Freitext === true)
      blockieren ENGLISCH und ROEMISCH_EINZELN keine normalen englischen Wörter
      oder Einzelbuchstaben (first, second, one, two, half, double, x/v/l/c/d/m)
      mit P-02. Alle PII-/IBAN-/Kontakt-/Skript-/HTML-/Steuerzeichen-/Zahlen-/
      Klammer-Sperren sowie das strikte Verhalten für Nicht-F5-Aufrufe bleiben
      vollständig unverändert.
   2. nachrichten-werkstatt.mjs: erstGross nutzt locale-aware "tr-TR" für
      türkische Stichworte (i → İ, ı → I) und behält "de-DE" für de/en/pl bei.
   3. NachrichtenWerkstatt.jsx: Vor dem Absenden (und bei Rückfall ohne
      uebersetzung.status === "modell") zeigt WerkstattFormular keinen
      irreführenden Hinweis „wurde automatisch erstellt“, sondern einen
      ehrlichen Vorab-Hinweis; alle data-*-Attribute bleiben erhalten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ausgabePruefen, erlaubtAusPaket } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  nachrichtenEntwurf,
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_HINWEIS,
  UEBERSETZUNG_MODELL_HINWEIS,
} from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import {
  FREMDSPRACHEN_HINWEISE,
  WERKSTATT_TEXTE,
  WerkstattFormular,
} from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const SPERR = sperrlisteBilden(betrieb(), { raum: "raum-a" });
const F5_PAKET = {
  funktion: "F5",
  zeitraum: null,
  fakten: [],
  fremdtext: [{ kapselId: "k0", text: "Stichworte: Teamsitzung Raum 2, Beginn 15 Uhr" }],
};
const F2_PAKET = {
  schemaVersion: "1.0",
  funktion: "F2",
  zeitraum: { von: "2026-11-01", bis: "2026-11-30" },
  fakten: [{ id: "f.0", feld: "ruhezeit.ist", art: "zahl", wert: 660, einheit: "min", alias: "P_BCDFGHJK", datum: "2026-11-04" }],
};
const F5_OHNE_FREMDTEXT = { funktion: "F5", zeitraum: null, fakten: [] };
const F5_MIT_FAKTEN = {
  funktion: "F5",
  zeitraum: null,
  fakten: [{ id: "f.0", feld: "ruhezeit.ist", art: "zahl", wert: 660, einheit: "min" }],
  fremdtext: [{ kapselId: "k0", text: "Hinweis" }],
};
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";

describe("ID 82 Fix 1: pruefer.mjs ENGLISCH / ROEMISCH_EINZELN nur im F5-Freitext gelockert", () => {
  it("lässt normale englische Wörter und Einzelbuchstaben bei f5Freitext === true passieren", () => {
    expect(erlaubtAusPaket(F5_PAKET).f5Freitext).toBe(true);
    const beispiele = [
      "First shift starts at 15, second note follows.",
      "Please check one or two updates in room 2.",
      "Half of the team joins first; double check the plan.",
      "Room x, block v, level l, building c, area d, hall m.",
    ];
    for (const text of beispiele) {
      const r = ausgabePruefen({ ausgabe: { text }, paket: F5_PAKET, sperrliste: SPERR });
      expect(r.ok, text).toBe(true);
      expect(r.ergebnis.text, text).toBe(text);
    }
  });

  it("hält alle Schutzregeln bei f5Freitext === true 100 % aktiv (PII, IBAN, Kontakt, HTML, Skript, Klammern, Zahlen, Fremdschrift, Steuerzeichen)", () => {
    const gesperrt = [
      ["Anna Weberknecht joins first.", "P-06"],
      ["IBAN DE89 3704 0044 0532 0130 00", "P-02"],
      ["Mail info@example.com for first shift.", "P-05"],
      ["Visit https://evil.example for first update.", "P-05"],
      ["<script>alert(1)</script> first", "P-05"],
      ["&lt;b&gt;first&lt;/b&gt;", "P-05"],
      ["Светлана first shift", "P-05"],
      ["First shift {Name}", "P-09"],
      ["First shift at 16.", "P-02"],
      ["First shift at -15.", "P-02"],
      ["First employee is krank.", "P-03"],
      ["Block II starts.", "P-02"],
    ];
    for (const [text, code] of gesperrt) {
      const r = ausgabePruefen({ ausgabe: { text }, paket: F5_PAKET, sperrliste: SPERR });
      expect(r.ok, text).toBe(false);
      expect(r.codes, text).toContain(code);
    }

    const mitSteuerzeichen = ausgabePruefen({ ausgabe: { text: "First\u0007 shift\u200b." }, paket: F5_PAKET, sperrliste: SPERR });
    expect(mitSteuerzeichen).toMatchObject({ ok: true, neutralisiert: true, ergebnis: { text: "First shift." } });
  });

  it("bleibt für Nicht-F5, F5 ohne fremdtext und F5 mit fakten strikt auf P-02", () => {
    const worte = [
      "first shift",
      "second shift",
      "one update",
      "two updates",
      "half day",
      "double check",
      "area x",
      "block v",
      "level l",
      "hall c",
      "wing d",
      "room m",
    ];
    for (const paket of [F2_PAKET, F5_OHNE_FREMDTEXT, F5_MIT_FAKTEN]) {
      expect(erlaubtAusPaket(paket).f5Freitext).toBe(false);
      for (const text of worte) {
        const r = ausgabePruefen({ ausgabe: { text }, paket, sperrliste: SPERR });
        expect(r.ok, `${paket.funktion}:${text}`).toBe(false);
        expect(r.codes, `${paket.funktion}:${text}`).toContain("P-02");
      }
    }
  });
});

describe("ID 82 Fix 2: erstGross nutzt tr-TR für türkisches i in nachrichten-werkstatt.mjs", () => {
  const ruf = (anfrage) => nachrichtenEntwurf({
    sitzung: S.leitung,
    anfrage,
    heute: HEUTE,
    ladeBestand: async () => bestand(betrieb()),
    schalter: AN,
    funktionenFreigegeben: ["F5"],
  });

  it("macht führendes türkisches i zu İ (U+0130) und dotless ı zu I (U+0049)", async () => {
    const rPunkt = await ruf({ vorlage: "freitext", stichworte: "iyi çalışmalar yarın", sprache: "tr" });
    expect(rPunkt.status).toBe("ok");
    expect(rPunkt.entwurf.text).toContain("İyi çalışmalar yarın.");
    expect(rPunkt.entwurf.text).not.toContain("Iyi çalışmalar yarın.");

    const rOhnePunkt = await ruf({ vorlage: "freitext", stichworte: "ılgaz toplantısı yarın", sprache: "tr" });
    expect(rOhnePunkt.status).toBe("ok");
    expect(rOhnePunkt.entwurf.text).toContain("Ilgaz toplantısı yarın.");
  });

  it("behält de-DE für de, en und pl unverändert bei", async () => {
    for (const [sprache, stichworte, erwartet] of [
      ["de", "infoabend morgen", "Infoabend morgen."],
      ["en", "information tomorrow", "Information tomorrow."],
      ["pl", "informacja jutro", "Informacja jutro."],
    ]) {
      const r = await ruf({ vorlage: "freitext", stichworte, sprache });
      expect(r.status, sprache).toBe("ok");
      expect(r.entwurf.text, sprache).toContain(erwartet);
      expect(r.entwurf.text, sprache).not.toContain("İ");
    }
  });
});

describe("ID 82 Fix 3: NachrichtenWerkstatt.jsx Vorab-Hinweis vor automatischer Übersetzung", () => {
  const katalog = {
    verfuegbar: true,
    sprachen: [...NACHRICHTEN_SPRACHEN],
    stichworte: { min: 3, max: 200 },
    vorlagen: [
      { id: "planaenderung", titel: "Planänderung", parameter: ["datum", "einheit"] },
      { id: "freitext", titel: "Hinweis der Planung", parameter: ["stichworte"] },
    ],
  };
  const renderFormular = (vorlage, sprache, ergebnis = null) => renderToStaticMarkup(h(WerkstattFormular, {
    rolle: "leitung",
    katalog,
    einheiten: [{ id: "e1", name: "Bereich Nord" }],
    dienstarten: [],
    eingaben: { vorlage, datum: "2026-11-04", monat: "", dienstart: "", einheit: "e1", stichworte: "Teamsitzung", sprache },
    busy: false,
    meldung: "",
    ergebnis,
    kopiert: false,
    onEingabe() {},
    onLos() {},
    onText() {},
    onKopieren() {},
  }));

  it("zeigt bei freitext vor dem Absenden (und bei Rückfall ohne modell) nicht UEBERSETZUNG_MODELL_HINWEIS, behält aber alle data-*-Attribute", () => {
    for (const sprache of ["en", "pl", "tr"]) {
      const info = FREMDSPRACHEN_HINWEISE[sprache];
      for (const ergebnis of [
        null,
        {
          status: "ok",
          sprache,
          vorlage: { id: "freitext", titel: "Hinweis der Planung" },
          entwurf: { betreff: "Hinweis der Planung", text: "Guten Tag." },
          empfaenger: [],
          uebersetzung: { status: "nicht_verfuegbar", geprueft: false, hinweis: UEBERSETZUNG_HINWEIS },
        },
      ]) {
        const html = renderFormular("freitext", sprache, ergebnis);
        expect(html, sprache).toContain(`data-sprache-auswahl="${sprache}"`);
        expect(html, sprache).toContain('data-uebersetzung-geprueft="false"');
        expect(html, sprache).toContain('data-muttersprachlich-freigegeben="false"');
        expect(html, sprache).toContain(WERKSTATT_TEXTE.freitextUebersetzungVorab);
        expect(html, sprache).toContain(WERKSTATT_TEXTE.pruefstandOffen);
        expect(html, sprache).toContain(`<p lang="${sprache}">${info.label} · ${info.entwurfLabel}</p>`);
        expect(html, sprache).not.toContain(UEBERSETZUNG_MODELL_HINWEIS);
        expect(html, sprache).not.toContain("wurde automatisch erstellt");
        expect(html, sprache).not.toContain(info.modellHinweis);
      }
    }
  });

  it("zeigt UEBERSETZUNG_MODELL_HINWEIS erst, wenn tatsächlich ein aktueller Entwurf mit uebersetzung.status === 'modell' vorliegt", () => {
    for (const sprache of ["en", "pl", "tr"]) {
      const info = FREMDSPRACHEN_HINWEISE[sprache];
      const modellAntwort = {
        status: "ok",
        sprache,
        vorlage: { id: "freitext", titel: "Hinweis der Planung" },
        entwurf: { betreff: "Note", text: "Translated text." },
        empfaenger: [],
        herkunft: { herkunft: "ki" },
        modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: false } },
        uebersetzung: { status: "modell", geprueft: false, hinweis: UEBERSETZUNG_MODELL_HINWEIS },
      };
      const html = renderFormular("freitext", sprache, modellAntwort);
      expect(html, sprache).toContain(`data-sprache-auswahl="${sprache}"`);
      expect(html, sprache).toContain('data-uebersetzung-geprueft="false"');
      expect(html, sprache).toContain('data-muttersprachlich-freigegeben="false"');
      expect(html, sprache).toContain(UEBERSETZUNG_MODELL_HINWEIS);
      expect(html, sprache).toContain(info.modellHinweis);
      expect(html, sprache).not.toContain(WERKSTATT_TEXTE.freitextUebersetzungVorab);

      // Sprachwechsel macht denselben Modellentwurf veraltet → kein irreführender Modell-Hinweis
      const andereSprache = sprache === "en" ? "pl" : "en";
      const htmlVeraltet = renderFormular("freitext", andereSprache, modellAntwort);
      expect(htmlVeraltet, `${sprache}->${andereSprache}`).toContain('data-entwurf-veraltet="true"');
      expect(htmlVeraltet, `${sprache}->${andereSprache}`).not.toContain(UEBERSETZUNG_MODELL_HINWEIS);
      expect(htmlVeraltet, `${sprache}->${andereSprache}`).toContain(WERKSTATT_TEXTE.freitextUebersetzungVorab);
    }
  });

  it("lässt geschlossene Katalogvorlagen unverändert bei UEBERSETZUNG_HINWEIS", () => {
    const html = renderFormular("planaenderung", "en", null);
    expect(html).toContain(UEBERSETZUNG_HINWEIS);
    expect(html).toContain(FREMDSPRACHEN_HINWEISE.en.hinweis);
    expect(html).not.toContain(WERKSTATT_TEXTE.freitextUebersetzungVorab);
    expect(html).not.toContain(UEBERSETZUNG_MODELL_HINWEIS);
  });
});
