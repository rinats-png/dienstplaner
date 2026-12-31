/* ==========================================================================
   WAVE-30 — Mobile, Tablet, PWA, A11y (B3-B8) & i18n F5 (ID 74,75,77,78,79,81,82)

   Absicherung der Worker-13-Prüfpunkte (Crystal 1.5 bleibt unverändert):
   - ID 82 (F5): FREMDSPRACHEN_HINWEISE (pl/tr Terminologie- & Lehnübersetzungs-
     korrektur: kein „uprawnioną osobę“-Fehlgriff in pl, kein „ana dili konuşan“-
     Lehnübersetzungskalque in tr), Platzhalter-Parität, NFC, 2026/2028
     sprachenStrukturPruefen, sowie strikt ehrliches geprueft: false und
     muttersprachlichFreigegeben: false (E6 Option A 2026-12-31 gibt nur den festen Katalog
     mit geprueft: true frei; KI-Review ersetzt keinen Muttersprachler, sprachenStrukturPruefen bleibt false!).
   - ID 81 (B3-B8): Struktur-Pins für den aktuellen technischen Ist-Stand
     (B3 Planzellen 34px Desktop / 44px <=560px, B4 Field aria-invalid/describedby,
     B5 Seg gruppe-Option, B6 main.jsx role="group" + aria-labelledby,
     B8 abrechnungsdaten.jsx Scrollbereich + raster-stapel).
   - ID 74/77: SwUpdateBanner & AnwendungsFehlerSchutz weiter vorhanden.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  NACHRICHTEN_SPRACHEN,
  ERLAUBTE_VORLAGEN_PLATZHALTER,
  UEBERSETZUNG_FREIGABE_HINWEIS,
  UEBERSETZUNG_PRUEFSTAND,
  sprachdaten,
  uebersetzteVorlage,
  sprachenStrukturPruefen,
  enthaeltSteuerOderHtml,
  htmlTextEscapen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { FREMDSPRACHEN_HINWEISE } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { SwUpdateBanner, AnwendungsFehlerSchutz } from "../src/komponenten/sw-update-banner.jsx";

const lies = (rel) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("Wave-30 / ID 82: FREMDSPRACHEN_HINWEISE KI-Review-Korrekturen & ehrliches geprueft: false", () => {
  it("pl und tr nutzen präzise, idiomatische Formulierungen ohne Fehlübersetzung oder Kalque", () => {
    // Polnisch: kein „native speakera“, kein „uprawnioną osobę“ (rechtlich befugt), kein „biegle“ (nur fließend statt Muttersprachlichkeit)
    for (const feld of ["hinweis", "modellHinweis"]) {
      const plText = FREMDSPRACHEN_HINWEISE.pl[feld];
      expect(plText, `pl.${feld}`).not.toContain("native speakera");
      expect(plText, `pl.${feld}`).not.toContain("uprawnioną osobę");
      expect(plText, `pl.${feld}`).not.toContain("biegle");
      expect(plText, `pl.${feld}`).toContain("osobę, dla której ten język jest ojczysty, ani przez inną wykwalifikowaną osobę");
    }

    // Englisch: expliziter Entwurfshinweis und Prüfung durch sprachkundige Person
    for (const feld of ["hinweis", "modellHinweis"]) {
      const enText = FREMDSPRACHEN_HINWEISE.en[feld];
      expect(enText, `en.${feld}`).toContain("draft translation");
      expect(enText, `en.${feld}`).not.toContain("native speaker");
      expect(enText, `en.${feld}`).toContain("has not been reviewed by a qualified speaker");
      expect(enText, `en.${feld}`).toContain("Please have a qualified speaker review it before sending.");
    }

    // Türkisch: kein unvollständiger Lehnausdruck „ve ana dili konuşan“
    for (const feld of ["hinweis", "modellHinweis"]) {
      const trText = FREMDSPRACHEN_HINWEISE.tr[feld];
      expect(trText, `tr.${feld}`).not.toContain("ve ana dili konuşan");
      expect(trText, `tr.${feld}`).toContain("bu dili ana dili olarak konuşan veya yetkin bir kişi");
    }
  });

  it("alle en/pl/tr UI-Hinweise bleiben NFC-sauber, frei von HTML/Steuerzeichen und verbotenen Begriffen", () => {
    expect(NACHRICHTEN_SPRACHEN).toEqual(["de", "en", "pl", "tr"]);
    for (const sprache of ["en", "pl", "tr"]) {
      const ui = FREMDSPRACHEN_HINWEISE[sprache];
      expect(Object.isFrozen(ui), sprache).toBe(true);
      for (const feld of ["label", "entwurfLabel", "hinweis", "modellHinweis"]) {
        const w = ui[feld];
        expect(w.trim(), `${sprache}.${feld}`).toBe(w);
        expect(w, `${sprache}.${feld}:NFC`).toBe(w.normalize("NFC"));
        expect(enthaeltSteuerOderHtml(w), `${sprache}.${feld}:sauber`).toBe(false);
        expect(w, `${sprache}.${feld}:doppelleer`).not.toMatch(/ {2,}/);
      }
      expect(ui.hinweis, `${sprache}.hinweis`).not.toMatch(/\bKI\b|Intelligence|Senden|Versenden|Abschicken/);
      expect(ui.modellHinweis, `${sprache}.modellHinweis`).not.toMatch(/\bKI\b|Intelligence|Senden|Versenden|Abschicken/);
    }
  });

  it("sprachenStrukturPruefen bleibt für 2026 & 2028 grün und hält geprueft/muttersprachlichFreigegeben ehrlich auf false (Option A nur auf UEBERSETZUNG_PRUEFSTAND)", () => {
    expect(UEBERSETZUNG_PRUEFSTAND.strukturGeprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    expect(UEBERSETZUNG_PRUEFSTAND.hinweis).toBe(UEBERSETZUNG_FREIGABE_HINWEIS);
    for (const jahr of [2026, 2028]) {
      const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr });
      expect(r.ok, String(jahr)).toBe(true);
      expect(r.fehler, String(jahr)).toEqual([]);
      expect(r.geprueft, String(jahr)).toBe(false);
      expect(r.muttersprachlichFreigegeben, String(jahr)).toBe(false);
    }
  });
});

describe("W13 / ID 82: Strikte Paritäts-, Diakritika-, Terminologie- & XSS-/BiDi-Prüfung (en/pl/tr)", () => {
  const PLATZHALTER = /\{([A-Za-zÄÖÜäöüß]+)\}/g;
  const platzhalterMultimenge = (s) => [...String(s).matchAll(PLATZHALTER)].map((m) => m[1]).sort();

  it("Key- und Platzhalter-Multimengen-Parität, Eindeutigkeit der Kalendernamen, NFC und kein U+FFFD", () => {
    const refIds = NACHRICHTEN_VORLAGEN.map((v) => v.id).sort();
    const erlaubt = new Set(ERLAUBTE_VORLAGEN_PLATZHALTER);
    for (const sprache of ["en", "pl", "tr"]) {
      const sd = sprachdaten(sprache);
      expect(sd, sprache).not.toBeNull();
      expect(Object.keys(sd.texte).sort(), `${sprache}:keys`).toEqual(refIds);
      expect(new Set(sd.wochentage).size, `${sprache}:wochentage-unique`).toBe(7);
      expect(new Set(sd.monate).size, `${sprache}:monate-unique`).toBe(12);
      if (sd.monateNominativ) {
        expect(new Set(sd.monateNominativ).size, `${sprache}:monateNominativ-unique`).toBe(12);
      }
      for (const eintrag of [...sd.wochentage, ...sd.monate, ...(sd.monateNominativ || []), sd.freitextBetreff]) {
        expect(eintrag, `${sprache}:${eintrag}:nfc`).toBe(eintrag.normalize("NFC"));
        expect(eintrag, `${sprache}:${eintrag}:fffd`).not.toContain("\ufffd");
        expect(enthaeltSteuerOderHtml(eintrag), `${sprache}:${eintrag}:xss`).toBe(false);
      }
      for (const ref of NACHRICHTEN_VORLAGEN) {
        const u = uebersetzteVorlage(sprache, ref.id);
        expect(u, `${sprache}:${ref.id}`).not.toBeNull();
        for (const feld of ["betreff", "text"]) {
          const wert = u[feld];
          expect(wert, `${sprache}:${ref.id}:${feld}:nfc`).toBe(wert.normalize("NFC"));
          expect(wert, `${sprache}:${ref.id}:${feld}:fffd`).not.toContain("\ufffd");
          expect(wert.trim(), `${sprache}:${ref.id}:${feld}:trim`).toBe(wert);
          expect(wert, `${sprache}:${ref.id}:${feld}:doppelleer`).not.toMatch(/ {2,}/);
          expect(enthaeltSteuerOderHtml(wert), `${sprache}:${ref.id}:${feld}:xss`).toBe(false);
          const phZiel = platzhalterMultimenge(wert);
          expect(phZiel, `${sprache}:${ref.id}:${feld}:ph`).toEqual(platzhalterMultimenge(ref[feld]));
          for (const ph of phZiel) expect(erlaubt.has(ph), `${sprache}:${ref.id}:${feld}:${ph}`).toBe(true);
        }
      }
    }
  });

  it("polnische und türkische UTF-8-Diakritika sind vollständig und korrekt als NFC kodiert", () => {
    const plSd = sprachdaten("pl");
    const trSd = sprachdaten("tr");
    const plKorpus = [
      ...plSd.wochentage,
      ...plSd.monate,
      ...plSd.monateNominativ,
      plSd.freitextBetreff,
      ...Object.values(plSd.texte).flatMap((v) => [v.betreff, v.text]),
    ].join(" ");
    const trKorpus = [
      ...trSd.wochentage,
      ...trSd.monate,
      trSd.freitextBetreff,
      ...Object.values(trSd.texte).flatMap((v) => [v.betreff, v.text]),
    ].join(" ");

    // Polnisch: alle vorkommenden Diakritika (ą ę ł ń ś ź) + keine ASCII-Ersatzformen / Mojibake / „dyżur“
    for (const ch of ["ą", "ę", "ł", "ń", "ś", "ź"]) {
      expect(plKorpus, `pl:${ch}`).toContain(ch);
    }
    expect(plKorpus).not.toMatch(/dyżur/i);
    expect(plKorpus).not.toMatch(/\b(Dzien|sroda|piatek|poniedzialek|dyzur|dyzuru|miesiac|sprawdzic|jesli|poczatku|Dziekujemy|Panstwo|dzialu|nastapila|zostal|pazdziernik|wrzesien|styczen|kwiecien|sierpien|grudzien)\b/i);

    // Türkisch: alle vorkommenden Diakritika (ç Ç ğ ı ö ş Ş ü) + keine ASCII-Ersatzformen / Mojibake
    for (const ch of ["ç", "Ç", "ğ", "ı", "ö", "ş", "Ş", "ü"]) {
      expect(trKorpus, `tr:${ch}`).toContain(ch);
    }
    expect(trKorpus).not.toMatch(/\b(Calisma|calisma|plani|yayinlandi|yayimlandi|degisikligi|degisiklik|Lutfen|lutfen|Tesekkurler|bolum|bolumunun|hatirlatma|hatirlatmasi|Carsamba|Persembe|Subat|Agustos|Eylul|Kasim|Aralik|Sali|Mayis|baslangici)\b/);
    expect(trKorpus).not.toContain("yayınlandı");
    expect(trKorpus).not.toContain("vardiyaya planlandıysanız");
    expect(plKorpus).not.toMatch(/Ã|Å|Ä|\ufffd/);
    expect(trKorpus).not.toMatch(/Ã|Å|Ä|\ufffd/);
  });

  it("idiomatische & arbeitsrechtliche Fachterminologie in en/pl/tr (keine Komma-Betreffe, klares falls/if, TDK-Satzanfang)", () => {
    expect(uebersetzteVorlage("en", "schichtwechsel").text).not.toContain("there is a shift change");
    expect(uebersetzteVorlage("en", "schichtwechsel").text).toContain("the shift schedule has changed for {Datum}. Shift: {Dienstart} ({Uhrzeit}). Area: {Einheit}.");
    expect(uebersetzteVorlage("en", "planaenderung").text).toContain("Area: {Einheit}.");
    expect(uebersetzteVorlage("en", "dienstbeginn_erinnerung").text).toContain("if you are scheduled");
    expect(uebersetzteVorlage("en", "dienstbeginn_erinnerung").text).not.toContain("in case you are scheduled");

    expect(uebersetzteVorlage("pl", "schichtwechsel").betreff).toBe("Aktualizacja dotycząca zmiany roboczej: {Datum}");
    expect(uebersetzteVorlage("pl", "schichtwechsel").text).toContain("Dzień dobry, zaktualizowano informacje o poniższej zmianie roboczej. Data: {Datum}.");
    expect(uebersetzteVorlage("pl", "schichtwechsel").text).not.toContain("na dzień {Datum}");
    expect(uebersetzteVorlage("pl", "planaenderung").betreff).toBe("Zmiana w grafiku pracy: {Datum}");
    expect(uebersetzteVorlage("pl", "dienstplan_veroeffentlicht").betreff).toBe("Opublikowano grafik pracy: {Monat}");
    expect(uebersetzteVorlage("pl", "dienstplan_veroeffentlicht").text).toContain("Prosimy o sprawdzenie swoich zmian w CENTRIC.");
    expect(uebersetzteVorlage("pl", "erinnerung_dienstplan").betreff).toBe("Przypomnienie o grafiku pracy: {Monat}");
    expect(uebersetzteVorlage("pl", "dienstbeginn_erinnerung").betreff).toBe("Przypomnienie o zmianie roboczej: {Datum}");
    expect(uebersetzteVorlage("pl", "dienstbeginn_erinnerung").text).toContain("jeśli są Państwo wpisani do grafiku pracy");
    for (const [id, v] of Object.entries(sprachdaten("pl").texte)) {
      expect(v.text, `pl:${id}`).toMatch(/[Pp]rosimy o sprawdzenie .+ w CENTRIC\./);
      expect(v.text, `pl:${id}`).not.toMatch(/dyżur/i);
      expect(v.betreff, `pl:${id}`).not.toMatch(/dyżur/i);
    }

    expect(uebersetzteVorlage("tr", "planaenderung").betreff).toBe("Çalışma planı değişikliği: {Datum}");
    expect(uebersetzteVorlage("tr", "dienstplan_veroeffentlicht").betreff).toBe("Çalışma planı yayımlandı: {Monat}");
    expect(uebersetzteVorlage("tr", "dienstplan_veroeffentlicht").text).toContain("çalışma planı yayımlandı.");
    expect(uebersetzteVorlage("tr", "erinnerung_dienstplan").betreff).toBe("Çalışma planı hatırlatması: {Monat}");
    expect(uebersetzteVorlage("tr", "dienstbeginn_erinnerung").betreff).toBe("Vardiya hatırlatması: {Datum}");
    expect(uebersetzteVorlage("tr", "dienstbeginn_erinnerung").text).toContain("Merhaba, vardiyanız varsa başlangıç saatini hatırlatmak isteriz. Tarih: {Datum}. Vardiya: {Dienstart} ({Uhrzeit}). Bölüm: {Einheit}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler.");
    expect(uebersetzteVorlage("tr", "erinnerung_dienstplan").text).toContain("hatırlatma: Lütfen CENTRIC'teki çalışma planınızı kontrol edin.");
  });

  it("enthaeltSteuerOderHtml und sprachenStrukturPruefen blockieren C1-Steuerzeichen, Soft-Hyphen, BiDi-Isolates/Formatzeichen, U+FFFD und HTML-/URI-XSS", () => {
    const gift = [
      "Text\u0085NEL",
      "Text\u009bCSI",
      "Text\u00adSHY",
      "Text\u061cALM",
      "Text\u2066LRI\u2069",
      "Text\u2067RLI\u2069",
      "Text\u2068FSI\u2069",
      "Text\u206aFMT\u206f",
      "<?xml version='1.0'?>",
      "vbscript:msgbox(1)",
      "data:text/html,<svg onload=void(0)>",
      "data:text/javascript,void(0)",
      "data:image/svg+xml,<svg/>",
      "data:application/xhtml+xml,<html/>",
      "<svg/onload=void(0)>",
    ];
    for (const g of gift) {
      expect(enthaeltSteuerOderHtml(g), g).toBe(true);
    }
    expect(htmlTextEscapen("A\u0085B\u00adC\u2066D\u2069\u206aE\u206f<x>")).toBe("ABCDE&lt;x&gt;");

    // Negativproben: legitime Texte, Umlaute, ß/ẞ, Typografie, Apostroph & polnisches „Data:“ dürfen nicht blockiert werden
    const erlaubt = [
      "ÄÖÜ äöü Straße MAẞNAHME",
      "„Dienstplan“ – 06:00 · 14:00 … 10 €",
      "Lütfen CENTRIC'teki çalışma planınızı kontrol edin.",
      "Data: środa, 4 listopada 2026",
      "Data: 2026-11-04",
    ];
    for (const ok of erlaubt) {
      expect(enthaeltSteuerOderHtml(ok), ok).toBe(false);
    }

    const defekt = [{
      id: "schichtwechsel",
      betreff: " Shiftwechsel  {Datum} ",
      text: "Hallo\ufffd {Datum} {Dienstart} ({Uhrzeit}) {Einheit}.",
    }];
    const r = sprachenStrukturPruefen(defekt);
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain("de:schichtwechsel:betreff:RAND_LEERRAUM");
    expect(r.fehler).toContain("de:schichtwechsel:betreff:DOPPEL_LEERZEICHEN");
    expect(r.fehler).toContain("de:schichtwechsel:text:ERSETZUNGSZEICHEN");
  });
});

describe("Wave-30 / ID 81 (B3-B8) & ID 74/77: Technische Ist-Stands-Pins ohne Crystal-1.5-Regression", () => {
  it("B3/B4/B5/B6/B8 entsprechen dem dokumentierten Code-Stand", () => {
    const appCss = lies("src/App.jsx");
    expect(appCss).toContain(".planzelle{min-height:44px !important;}");

    const bausteine = lies("src/ui/bausteine.jsx");
    expect(bausteine).toContain('...(fehler ? { "aria-invalid": "true" } : {})');
    expect(bausteine).toContain('"aria-describedby": [children.props["aria-describedby"], hinweisId, fehlerId]');
    expect(bausteine).toContain('? { "aria-pressed": aktiv }');

    const main = lies("src/main.jsx");
    expect(main).toContain('<div id="zugaenge-titel"');
    expect(main).toContain('role="group" aria-labelledby="zugaenge-titel" aria-describedby="zugaenge-hinweis"');

    const abr = lies("src/ansichten/abrechnungsdaten.jsx");
    expect(abr).toContain('<Scrollbereich label="Abrechnungsdaten, Zuschläge je Person">');
    expect(abr).toContain('className="raster raster-stapel"');
  });

  it("ID 74/77 PWA-Schutzkomponenten (SwUpdateBanner, AnwendungsFehlerSchutz) bleiben exportiert", () => {
    expect(typeof SwUpdateBanner).toBe("function");
    expect(typeof AnwendungsFehlerSchutz).toBe("function");
  });
});
