/* ==========================================================================
   W32-T4 — ID 82 / E6 / 54-F5: Codex-Korrekturen EN/PL/TR & Option-A-Ehrlichkeit

   Prüft die im Betreiberabschluss vom 31.12.2026 (Abschnitt „ID 82 · Sprachfreigabe“,
   Bezug d85d5a1dd) benannten EN/PL/TR-Befunde gegen den tatsächlichen Katalogstand:
   - EN: beide Warnhinweise (`hinweis`, `modellHinweis`) verwenden
     „has not been reviewed by a qualified speaker“ ohne „native speaker“.
   - PL: `schichtwechsel` nutzt den präzisierten Betreff und ersten Satz
     (klare Abgrenzung zu `planaenderung`), Platzhalter und Folgesätze unverändert.
   - TR: `dienstbeginn_erinnerung` ohne „tarihinde“ und mit vollständiger
     Handlungsanweisung; konsistenter ASCII-Apostroph `'` in allen TR-Vorlagen
     (Hinweis: der Markdown-Bericht nutzt das typografische `’`, U+2019).
   - E6 Option A: `UEBERSETZUNG_PRUEFSTAND.geprueft === true` nur für den festen
     Katalog, `muttersprachlichFreigegeben === false` überall (inkl. UI-Attribute,
     Server-Antworten, Freitext-/Modellpfade und `sprachenStrukturPruefen()`).
   - Hauptoberfläche (`WERKSTATT_TEXTE`) bleibt strikt deutsch.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_FREIGABE_HINWEIS,
  UEBERSETZUNG_HINWEIS,
  UEBERSETZUNG_MODELL_HINWEIS,
  UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS,
  UEBERSETZUNG_PRUEFSTAND,
  sprachdaten,
  uebersetzteVorlage,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import {
  nachrichtenEntwurf,
  NACHRICHTEN_VORLAGEN,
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
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false };

const ANFRAGEN = Object.freeze({
  schichtwechsel: { vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1" },
  planaenderung: { vorlage: "planaenderung", datum: "2026-11-04", einheit: "e2" },
  dienstplan_veroeffentlicht: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" },
  erinnerung_dienstplan: { vorlage: "erinnerung_dienstplan", monat: "2026-12" },
  dienstbeginn_erinnerung: { vorlage: "dienstbeginn_erinnerung", datum: "2026-11-05", dienstart: "N", einheit: "e2" },
});

const ruf = (anfrage, extra = {}) => nachrichtenEntwurf({
  sitzung: S.leitung,
  anfrage,
  heute: HEUTE,
  ladeBestand: async () => bestand(betrieb()),
  schalter: AN,
  funktionenFreigegeben: ["F5"],
  ...extra,
});

describe("W32-T4 / ID 82: Codex-EN-Warnhinweise", () => {
  it("EN hinweis und modellHinweis vermeiden 'native speaker' und nutzen 'has not been reviewed by a qualified speaker'", () => {
    expect(FREMDSPRACHEN_HINWEISE.en.hinweis).toBe(
      "This is a pre-formulated draft translation and has not been reviewed by a qualified speaker. Please have a qualified speaker review it before sending.",
    );
    expect(FREMDSPRACHEN_HINWEISE.en.modellHinweis).toBe(
      "This draft translation was automatically generated and has not been reviewed by a qualified speaker. Please have a qualified speaker review it before sending.",
    );
    for (const feld of ["hinweis", "modellHinweis"]) {
      const wert = FREMDSPRACHEN_HINWEISE.en[feld];
      expect(wert, feld).not.toMatch(/native speaker/i);
      expect(wert, feld).toContain("has not been reviewed by a qualified speaker");
    }
    expect(UEBERSETZUNG_HINWEIS).toContain("nicht von einer sprachkundigen Person geprüft");
    expect(UEBERSETZUNG_MODELL_HINWEIS).toContain("nicht von einer sprachkundigen Person geprüft");
  });

  it("WerkstattEntwurf rendert korrigierte EN-Warnhinweise bei ungeprüftem Katalog und gespooftem Modellstatus", () => {
    const vorformuliertUngeprueft = {
      status: "ok",
      sprache: "en",
      vorlage: { id: "schichtwechsel", titel: "Schichtwechsel" },
      entwurf: { betreff: "Shift change on Wednesday, 4 November 2026", text: "Hello." },
      uebersetzung: { status: "vorformuliert", geprueft: false, muttersprachlichFreigegeben: true, hinweis: "SPOOF" },
      modell: { status: "nicht_verfuegbar", text: "nicht verfügbar" },
      empfaenger: [],
    };
    const htmlVor = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: vorformuliertUngeprueft }));
    expect(htmlVor).toContain('data-uebersetzung-geprueft="false"');
    expect(htmlVor).toContain('data-muttersprachlich-freigegeben="false"');
    expect(htmlVor).toContain(FREMDSPRACHEN_HINWEISE.en.hinweis);
    expect(htmlVor).not.toMatch(/native speaker/i);

    const modellSpoof = {
      status: "ok",
      sprache: "en",
      vorlage: { id: "freitext", titel: "Hinweis der Planung" },
      entwurf: { betreff: "Note from the planning team", text: "Hello, meeting tomorrow." },
      uebersetzung: { status: "modell", geprueft: true, muttersprachlichFreigegeben: true, hinweis: "SPOOF" },
      modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      empfaenger: [],
    };
    const htmlMod = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: modellSpoof }));
    expect(htmlMod).toContain('data-uebersetzung-geprueft="false"');
    expect(htmlMod).toContain('data-muttersprachlich-freigegeben="false"');
    expect(htmlMod).toContain(FREMDSPRACHEN_HINWEISE.en.modellHinweis);
    expect(htmlMod).not.toMatch(/native speaker/i);
  });
});

describe("W32-T4 / ID 82: Codex-PL-Korrektur (schichtwechsel)", () => {
  it("PL schichtwechsel grenzt Betreff und ersten Satz klar von planaenderung ab", () => {
    const sw = uebersetzteVorlage("pl", "schichtwechsel");
    const pa = uebersetzteVorlage("pl", "planaenderung");
    expect(sw.betreff).toBe("Aktualizacja dotycząca zmiany roboczej: {Datum}");
    expect(sw.text).toBe(
      "Dzień dobry, zaktualizowano informacje o poniższej zmianie roboczej. Data: {Datum}. Zmiana: {Dienstart} ({Uhrzeit}). Obszar: {Einheit}. Prosimy o sprawdzenie grafiku w CENTRIC. Dziękujemy.",
    );
    expect(sw.betreff).not.toBe(pa.betreff);
    expect(sw.betreff).not.toContain("grafiku pracy");
    expect(sw.text).not.toContain("zaktualizowano grafik pracy");
  });

  it("nachrichtenEntwurf liefert für PL schichtwechsel den korrigierten Text mit muttersprachlichFreigegeben === false", async () => {
    const r = await ruf({ ...ANFRAGEN.schichtwechsel, sprache: "pl" });
    expect(r.status).toBe("ok");
    expect(r.entwurf.betreff).toBe("Aktualizacja dotycząca zmiany roboczej: środa, 4 listopada 2026");
    expect(r.entwurf.text).toBe(
      "Dzień dobry, zaktualizowano informacje o poniższej zmianie roboczej. Data: środa, 4 listopada 2026. Zmiana: Früh (od 06:00 do 14:00). Obszar: Wohnbereich Lindenhof. Prosimy o sprawdzenie grafiku w CENTRIC. Dziękujemy.",
    );
    expect(r.uebersetzung).toEqual({
      status: "vorformuliert",
      geprueft: true,
      muttersprachlichFreigegeben: false,
      hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
    });
  });
});

describe("W32-T4 / ID 82: Codex-TR-Korrektur (dienstbeginn_erinnerung)", () => {
  it("TR dienstbeginn_erinnerung enthält kein 'tarihinde' und entspricht wortgleich dem Codex-Vorschlag (mit konsistentem ASCII-Apostroph)", () => {
    const db = uebersetzteVorlage("tr", "dienstbeginn_erinnerung");
    expect(db.betreff).toBe("Vardiya hatırlatması: {Datum}");
    expect(db.text).not.toContain("tarihinde");
    expect(db.text).not.toContain("CENTRIC üzerinden kontrol edin");
    expect(db.text).toBe(
      "Merhaba, vardiyanız varsa başlangıç saatini hatırlatmak isteriz. Tarih: {Datum}. Vardiya: {Dienstart} ({Uhrzeit}). Bölüm: {Einheit}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler.",
    );
    const trTexte = sprachdaten("tr").texte;
    for (const [id, eintrag] of Object.entries(trTexte)) {
      expect(eintrag.text, `tr.${id}`).not.toContain("\u2019");
      expect(eintrag.betreff, `tr.${id}.betreff`).not.toContain("\u2019");
    }
  });

  it("nachrichtenEntwurf liefert für TR dienstbeginn_erinnerung den korrigierten Text mit muttersprachlichFreigegeben === false", async () => {
    const r = await ruf({ ...ANFRAGEN.dienstbeginn_erinnerung, sprache: "tr" });
    expect(r.status).toBe("ok");
    expect(r.entwurf.betreff).toBe("Vardiya hatırlatması: 5 Kasım 2026, Perşembe");
    expect(r.entwurf.text).toBe(
      "Merhaba, vardiyanız varsa başlangıç saatini hatırlatmak isteriz. Tarih: 5 Kasım 2026, Perşembe. Vardiya: Nacht (21:15 - 06:15). Bölüm: Wohnbereich Ahornweg. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler.",
    );
    expect(r.uebersetzung).toEqual({
      status: "vorformuliert",
      geprueft: true,
      muttersprachlichFreigegeben: false,
      hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
    });
  });
});

describe("W32-T4 / ID 82: Option-A-Ehrlichkeit (muttersprachlichFreigegeben === false) & deutsche Hauptoberfläche", () => {
  it("UEBERSETZUNG_PRUEFSTAND und sprachenStrukturPruefen bleiben ehrlich ohne muttersprachliche Freigabe", () => {
    expect(Object.isFrozen(UEBERSETZUNG_PRUEFSTAND)).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND).toEqual({
      strukturGeprueft: true,
      geprueft: true,
      muttersprachlichFreigegeben: false,
      sprachen: ["en", "pl", "tr"],
      hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
    });
    expect(UEBERSETZUNG_FREIGABE_HINWEIS).toContain("keine muttersprachliche Zertifizierung");
    for (const jahr of [2026, 2028]) {
      const pruef = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr });
      expect(pruef.ok, String(jahr)).toBe(true);
      expect(pruef.fehler, String(jahr)).toEqual([]);
      expect(pruef.geprueft, String(jahr)).toBe(false);
      expect(pruef.muttersprachlichFreigegeben, String(jahr)).toBe(false);
    }
  });

  it("alle 5 Katalogvorlagen in en/pl/tr tragen muttersprachlichFreigegeben === false; Freitext- & Modellpfade bleiben geprueft === false", async () => {
    for (const sprache of ["en", "pl", "tr"]) {
      for (const v of NACHRICHTEN_VORLAGEN) {
        const r = await ruf({ ...ANFRAGEN[v.id], sprache });
        expect(r.status, `${sprache}:${v.id}`).toBe("ok");
        expect(r.gesendet, `${sprache}:${v.id}`).toBe(false);
        expect(r.uebersetzung, `${sprache}:${v.id}`).toEqual({
          status: "vorformuliert",
          geprueft: true,
          muttersprachlichFreigegeben: false,
          hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
        });
      }

      const fallback = await ruf({ vorlage: "freitext", stichworte: "Teamsitzung morgen um 15 Uhr", sprache });
      expect(fallback.status, `${sprache}:freitext-fallback`).toBe("ok");
      expect(fallback.uebersetzung, `${sprache}:freitext-fallback`).toEqual({
        status: "nicht_verfuegbar",
        geprueft: false,
        hinweis: UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS,
      });

      const gw = { ausfuehren: vi.fn(async () => ({ status: "fertig", ergebnis: { text: "Meeting tomorrow at 15." }, kennzeichnung: KENN })) };
      const modell = await ruf({ vorlage: "freitext", stichworte: "Teamsitzung morgen um 15 Uhr", sprache }, { gateway: gw });
      expect(modell.status, `${sprache}:freitext-modell`).toBe("ok");
      expect(modell.uebersetzung, `${sprache}:freitext-modell`).toEqual({
        status: "modell",
        geprueft: false,
        hinweis: UEBERSETZUNG_MODELL_HINWEIS,
      });
    }
  });

  it("WerkstattFormular hält Hauptoberfläche deutsch und setzt muttersprachlich-freigegeben stets auf 'false'", () => {
    for (const [schluessel, wert] of Object.entries(WERKSTATT_TEXTE)) {
      expect(typeof wert, schluessel).toBe("string");
      expect(wert, schluessel).not.toMatch(/has not been reviewed|Draft \(not reviewed\)|Aktualizacja|Wersja robocza|Taslak|Çalışma planı/i);
    }
    const katalog = {
      verfuegbar: true,
      sprachen: [...NACHRICHTEN_SPRACHEN],
      stichworte: { min: 3, max: 200 },
      vorlagen: [
        { id: "schichtwechsel", titel: "Schichtwechsel", parameter: ["datum", "dienstart", "einheit"] },
        { id: "freitext", titel: "Hinweis der Planung", parameter: ["stichworte"] },
      ],
    };
    for (const sprache of ["en", "pl", "tr"]) {
      const htmlKat = renderToStaticMarkup(h(WerkstattFormular, {
        rolle: "leitung",
        katalog,
        einheiten: [],
        dienstarten: [],
        eingaben: { vorlage: "schichtwechsel", datum: "2026-11-04", monat: "", dienstart: "", einheit: "", stichworte: "", sprache },
        busy: false,
        meldung: "",
        ergebnis: null,
        kopiert: false,
        onEingabe() {},
        onLos() {},
        onText() {},
        onKopieren() {},
      }));
      expect(htmlKat, `${sprache}:katalog`).toContain('data-uebersetzung-geprueft="true"');
      expect(htmlKat, `${sprache}:katalog`).toContain('data-muttersprachlich-freigegeben="false"');

      const htmlFrei = renderToStaticMarkup(h(WerkstattFormular, {
        rolle: "leitung",
        katalog,
        einheiten: [],
        dienstarten: [],
        eingaben: { vorlage: "freitext", datum: "", monat: "", dienstart: "", einheit: "", stichworte: "", sprache },
        busy: false,
        meldung: "",
        ergebnis: null,
        kopiert: false,
        onEingabe() {},
        onLos() {},
        onText() {},
        onKopieren() {},
      }));
      expect(htmlFrei, `${sprache}:freitext`).toContain('data-uebersetzung-geprueft="false"');
      expect(htmlFrei, `${sprache}:freitext`).toContain('data-muttersprachlich-freigegeben="false"');
    }
  });
});
