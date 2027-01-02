/* ==========================================================================
   INTELLIGENCE — F5 NACHRICHTEN-WERKSTATT: VORFORMULIERTE ÜBERSETZUNGEN (WP-I30 Rest)

   Rein regelbasiert und ohne Modell: Für jede Vorlage des geschlossenen Katalogs (nachrichten-werkstatt.mjs) gibt es hier die
   Fassung in einer kleinen, geschlossenen Menge von Sprachen. Platzhalter ({Datum} {Monat} {Dienstart} {Uhrzeit} {Einheit}) stehen
   in jeder Fassung genau wie in der deutschen Vorlage; Dienstart- und Einheitsnamen bleiben unübersetzt (Namen aus dem Betrieb).
   Datum und Monat werden hier in der jeweiligen Sprache geschrieben (reine Namenstabellen).

   WICHTIG (Betreiberentscheidung E6 – ID 82, Option A, 2026-12-31): Der geschlossene Katalog (en, pl, tr) ist nach
   abgeschlossener Fach-/Codex-Sichtprüfung freigegeben (`uebersetzung.geprueft: true`, `muttersprachlichFreigegeben: false`,
   Hinweis UEBERSETZUNG_FREIGABE_HINWEIS); die Absenderin sieht daneben die deutsche Fassung. Es liegt ausdrücklich KEINE
   muttersprachliche Zertifizierung und KEINE Freigabe für KI-Freitext-/Modellübersetzungen vor (`sprachenStrukturPruefen()`,
   `status: "modell"` und `status: "nicht_verfuegbar"` bleiben `geprueft: false`, `muttersprachlichFreigegeben: false`).
   Hinweis zur Leck-Prüfung: Sie liest „zwei Buchstaben, zwei Ziffern, elf Zeichen“ (ohne Leerzeichen) als Kontonummer. Deshalb steht in den
   Betreffen die Angabe von Datum oder Monat am Ende und nicht vor einem Fließtext (die Prüfung über ein ganzes Jahr belegt das).
   Weitere Sprachen (auch solche in nicht lateinischer Schrift) sind eine Produktentscheidung (Plan: docs/acc45/wp-i30-nachweis.md).
   Kein Netz, keine Umgebung, kein Schreiben, keine Abhängigkeit.
   ========================================================================== */

export const NACHRICHTEN_SPRACHEN = Object.freeze(["de", "en", "pl", "tr"]);
export const UEBERSETZUNG_FREIGABE_HINWEIS = "Diese vorformulierte Übersetzung wurde durch den Betreiber fachlich sichtgeprüft und freigegeben (keine muttersprachliche Zertifizierung).";
export const UEBERSETZUNG_HINWEIS = "Diese Übersetzung ist vorformuliert und nicht von einer sprachkundigen Person geprüft. Bitte vor dem Versand prüfen lassen.";
export const UEBERSETZUNG_MODELL_HINWEIS = "Diese Übersetzung wurde automatisch erstellt und ist nicht von einer sprachkundigen Person geprüft. Bitte vor dem Versand prüfen lassen.";
export const UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS = "Eine Übersetzung ist für diese eigenen Stichworte derzeit nicht verfügbar; gezeigt wird die deutsche Fassung.";

const STEUER_BEREICHE = [[0x00, 0x1f], [0x7f, 0x9f], [0x00ad, 0x00ad], [0x061c, 0x061c], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x2069], [0x206a, 0x206f], [0xfeff, 0xfeff]];
const hex4 = (n) => n.toString(16).padStart(4, "0");
const STEUER_KLASSE = `[${STEUER_BEREICHE.map(([a, b]) => `\\u${hex4(a)}-\\u${hex4(b)}`).join("")}]`;
const STEUER_TEST = new RegExp(STEUER_KLASSE);
const STEUER_ALLE = new RegExp(STEUER_KLASSE, "g");
const HTML_MUSTER = /<\s*\/?\s*[A-Za-z!?]|<!--|-->|(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/(?:html|javascript)|image\/svg\+xml|application\/xhtml\+xml)/i;
const HTML_ESCAPE = Object.freeze({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" });
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const MONAT_MUSTER = /^\d{4}-(0[1-9]|1[0-2])$/;
const UHR_MUSTER = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Entfernt ASCII-Steuerzeichen und unsichtbare Format-/BiDi-Zeichen. */
export function steuerzeichenEntfernen(text) {
  return typeof text === "string" ? text.replace(STEUER_ALLE, "") : "";
}

/** Prüft, ob Text Steuer-/Formatzeichen oder HTML-/Skriptmuster enthält. */
export function enthaeltSteuerOderHtml(text) {
  return typeof text === "string" && (STEUER_TEST.test(text) || HTML_MUSTER.test(text));
}

/** Escapet HTML-Sonderzeichen (nur für HTML-Ausgabekontexte, nicht für Klartext-Vorlagen). */
export function htmlTextEscapen(text) {
  return steuerzeichenEntfernen(text).replace(/[&<>"']/g, (z) => HTML_ESCAPE[z]);
}

function spracheEinfrieren(s) {
  const texte = {};
  for (const [id, v] of Object.entries(s.texte || {})) texte[id] = Object.freeze({ ...v });
  return Object.freeze({
    ...s,
    wochentage: Object.freeze([...s.wochentage]),
    monate: Object.freeze([...s.monate]),
    ...(s.monateNominativ ? { monateNominativ: Object.freeze([...s.monateNominativ]) } : {}),
    texte: Object.freeze(texte),
  });
}

const DEUTSCH = spracheEinfrieren({
  wochentage: ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"],
  monate: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  datum: (w, t, m, j) => `${w}, ${t}. ${m} ${j}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `${s} bis ${e}`,
  freitextBetreff: "Hinweis der Planung",
  texte: {},
});

const ENGLISCH = spracheEinfrieren({
  wochentage: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  monate: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  datum: (w, t, m, j) => `${w}, ${t} ${m} ${j}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `${s} to ${e}`,
  freitextBetreff: "Note from the planning team",
  texte: {
    schichtwechsel: { betreff: "Shift change on {Datum}",
      text: "Hello, the shift schedule has changed for {Datum}. Shift: {Dienstart} ({Uhrzeit}). Area: {Einheit}. Please check your schedule in CENTRIC. Thank you." },
    planaenderung: { betreff: "Schedule change on {Datum}",
      text: "Hello, the schedule has changed for {Datum}. Area: {Einheit}. Please check your schedule in CENTRIC. Thank you." },
    dienstplan_veroeffentlicht: { betreff: "Schedule published: {Monat}",
      text: "Hello, the schedule has been published. Month: {Monat}. Please check your shifts in CENTRIC. Thank you." },
    erinnerung_dienstplan: { betreff: "Schedule reminder: {Monat}",
      text: "Hello, a friendly reminder: please check your schedule in CENTRIC. Month: {Monat}. Thank you." },
    dienstbeginn_erinnerung: { betreff: "Shift reminder: {Datum}",
      text: "Hello, a friendly reminder about the start of your shift, if you are scheduled. Date: {Datum}. Shift: {Dienstart} ({Uhrzeit}). Area: {Einheit}. Please check the schedule in CENTRIC. Thank you." },
  },
});

const POLNISCH = spracheEinfrieren({
  wochentage: ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"],
  /* Datum mit Monat im Genitiv („4 listopada 2026“), Monatsangabe mit Monat im Nominativ („listopad 2026“). */
  monate: ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"],
  monateNominativ: ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"],
  datum: (w, t, m, j) => `${w}, ${t} ${m} ${j}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `od ${s} do ${e}`,
  freitextBetreff: "Informacja z działu planowania",
  texte: {
    schichtwechsel: { betreff: "Aktualizacja dotycząca zmiany roboczej: {Datum}",
      text: "Dzień dobry, zaktualizowano informacje o poniższej zmianie roboczej. Data: {Datum}. Zmiana: {Dienstart} ({Uhrzeit}). Obszar: {Einheit}. Prosimy o sprawdzenie grafiku w CENTRIC. Dziękujemy." },
    planaenderung: { betreff: "Zmiana w grafiku pracy: {Datum}",
      text: "Dzień dobry, w grafiku pracy dla obszaru {Einheit} nastąpiła zmiana. Data: {Datum}. Prosimy o sprawdzenie grafiku w CENTRIC. Dziękujemy." },
    dienstplan_veroeffentlicht: { betreff: "Opublikowano grafik pracy: {Monat}",
      text: "Dzień dobry, grafik pracy został opublikowany. Miesiąc: {Monat}. Prosimy o sprawdzenie swoich zmian w CENTRIC. Dziękujemy." },
    erinnerung_dienstplan: { betreff: "Przypomnienie o grafiku pracy: {Monat}",
      text: "Dzień dobry, uprzejme przypomnienie: prosimy o sprawdzenie grafiku pracy w CENTRIC. Miesiąc: {Monat}. Dziękujemy." },
    dienstbeginn_erinnerung: { betreff: "Przypomnienie o zmianie roboczej: {Datum}",
      text: "Dzień dobry, uprzejme przypomnienie o początku zmiany roboczej, jeśli są Państwo wpisani do grafiku pracy. Data: {Datum}. Zmiana: {Dienstart} ({Uhrzeit}). Obszar: {Einheit}. Prosimy o sprawdzenie grafiku pracy w CENTRIC. Dziękujemy." },
  },
});

const TUERKISCH = spracheEinfrieren({
  wochentage: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"],
  monate: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
  /* Türkische Datumsfolge (Tag Monat Jahr, Wochentag); Komma verhindert IBAN-Falschtreffer (z. B. „4 Ocak 2026 Pazartesi“ → AK2026PAZARTESI). */
  datum: (w, t, m, j) => `${t} ${m} ${j}, ${w}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `${s} - ${e}`,
  freitextBetreff: "Planlamadan bilgi",
  texte: {
    schichtwechsel: { betreff: "Vardiya değişikliği: {Datum}",
      text: "Merhaba, vardiya değişikliği var. Tarih: {Datum}. Etkilenen vardiya: {Dienstart} ({Uhrzeit}), bölüm: {Einheit}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler." },
    planaenderung: { betreff: "Çalışma planı değişikliği: {Datum}",
      text: "Merhaba, {Einheit} bölümünün çalışma planında bir değişiklik var. Tarih: {Datum}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler." },
    dienstplan_veroeffentlicht: { betreff: "Çalışma planı yayımlandı: {Monat}",
      text: "Merhaba, çalışma planı yayımlandı. Ay: {Monat}. Lütfen CENTRIC'te vardiyalarınıza bakın. Teşekkürler." },
    erinnerung_dienstplan: { betreff: "Çalışma planı hatırlatması: {Monat}",
      text: "Merhaba, nazik bir hatırlatma: Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Ay: {Monat}. Teşekkürler." },
    dienstbeginn_erinnerung: { betreff: "Vardiya hatırlatması: {Datum}",
      text: "Merhaba, vardiyanız varsa başlangıç saatini hatırlatmak isteriz. Tarih: {Datum}. Vardiya: {Dienstart} ({Uhrzeit}). Bölüm: {Einheit}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler." },
  },
});

const SPRACHEN = Object.freeze({ en: ENGLISCH, pl: POLNISCH, tr: TUERKISCH });

/** Löst unbekannte, leere oder ungültige Sprachcodes sicher auf „de“ auf. */
export function spracheAufloesen(sprache) {
  if (typeof sprache === "string" && (sprache === "de" || Object.prototype.hasOwnProperty.call(SPRACHEN, sprache))) {
    return sprache;
  }
  return "de";
}

/** Sprachdaten (Namenstabellen, Vorlagen); `null` für „de“ und Unbekanntes. */
export function sprachdaten(sprache) {
  return typeof sprache === "string" && Object.prototype.hasOwnProperty.call(SPRACHEN, sprache) ? SPRACHEN[sprache] : null;
}

const datenOderDeutsch = (sprache) => sprachdaten(spracheAufloesen(sprache)) || DEUTSCH;

/** Vorlage (Betreff, Text mit Platzhaltern) in der Sprache; `null`, wenn es keine gibt. */
export function uebersetzteVorlage(sprache, vorlageId) {
  const s = sprachdaten(sprache);
  return s && typeof vorlageId === "string" && Object.prototype.hasOwnProperty.call(s.texte, vorlageId) ? s.texte[vorlageId] : null;
}

/** „Mittwoch, 4. November 2026“ entsprechend in der Sprache (Fallback „de“). */
export function datumInSprache(sprache, tag) {
  if (typeof tag !== "string" || !TAG_MUSTER.test(tag)) throw new RangeError("Ungültiges Datum.");
  const d = new Date(`${tag}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== tag) throw new RangeError("Ungültiges Datum.");
  const s = datenOderDeutsch(sprache);
  return s.datum(s.wochentage[d.getUTCDay()], d.getUTCDate(), s.monate[d.getUTCMonth()], d.getUTCFullYear());
}

/** „November 2026“ entsprechend in der Sprache (Fallback „de“). */
export function monatInSprache(sprache, monat) {
  if (typeof monat !== "string" || !MONAT_MUSTER.test(monat)) throw new RangeError("Ungültiger Monat.");
  const s = datenOderDeutsch(sprache);
  const i = Number(monat.slice(5)) - 1;
  return s.monat((s.monateNominativ || s.monate)[i], monat.slice(0, 4));
}

/** „06:00 bis 14:00“-Entsprechung ohne das deutsche „Uhr“ (Fallback „de“). */
export function uhrzeitInSprache(sprache, start, ende) {
  if (typeof start !== "string" || typeof ende !== "string" || !UHR_MUSTER.test(start) || !UHR_MUSTER.test(ende)) {
    throw new RangeError("Ungültige Uhrzeit.");
  }
  return datenOderDeutsch(sprache).uhrzeit(start, ende);
}

/** Betreff einer freien Mitteilung (Stichworte) in der Sprache (Fallback „de“). */
export function freitextBetreffInSprache(sprache) {
  return datenOderDeutsch(sprache).freitextBetreff;
}

/** Erlaubte Platzhalter für Vorlagen des geschlossenen Katalogs. */
export const ERLAUBTE_VORLAGEN_PLATZHALTER = Object.freeze(["Datum", "Monat", "Dienstart", "Uhrzeit", "Einheit"]);

/**
 * Einziger zentraler Freigabeschalter (E6 – ID 82 / F5, Betreiberentscheidung Option A vom 2026-12-31) für den
 * geschlossenen Katalog (`status: "vorformuliert"` in `en`, `pl`, `tr`):
 * Maschinelle Struktur-, Platzhalter- und IBAN-Falschtrefferprüfung ist abgeschlossen (`strukturGeprueft: true`);
 * der feste Katalog ist nach abgeschlossener Fach- und Codex-Gegenprüfung freigegeben (`geprueft: true`,
 * `hinweis: UEBERSETZUNG_FREIGABE_HINWEIS`).
 * NICHT umfasst: `muttersprachlichFreigegeben` bleibt ausdrücklich `false` (keine muttersprachliche Zertifizierung);
 * `sprachenStrukturPruefen()` sowie Freitext-/Modell-Übersetzungen (`status: "modell"` / `"nicht_verfuegbar"`) bleiben `false`.
 */
export const UEBERSETZUNG_PRUEFSTAND = Object.freeze({
  strukturGeprueft: true,
  geprueft: true,
  muttersprachlichFreigegeben: false,
  sprachen: Object.freeze(["en", "pl", "tr"]),
  hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
});

const PLATZHALTER_MUSTER = /\{([A-Za-zÄÖÜäöüß]+)\}/g;
const IBAN_FALSCHTREFFER_MUSTER = /[A-Z]{2}\d{2}[A-Z0-9]{11,30}/;
const AUSLASSUNG_MUSTER = /\.\.\.|…/;
const platzhalterSortiert = (text) => [...String(text).matchAll(PLATZHALTER_MUSTER)].map((m) => m[1]).sort();
const istNichtLeererText = (w) => typeof w === "string" && w.trim().length > 0;
const istSaubererEintrag = (w) => istNichtLeererText(w) && w.trim() === w && w.normalize("NFC") === w && !w.includes("\ufffd") && !/ {2,}/.test(w) && !enthaeltSteuerOderHtml(w);
const hatOffeneKlammer = (text) => {
  const rest = String(text).replace(PLATZHALTER_MUSTER, "");
  return rest.includes("{") || rest.includes("}");
};
const istSchaltjahr = (j) => (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;

function textRohPruefen(fehler, praefix, feld, wert, erlaubt) {
  if (!istNichtLeererText(wert)) {
    fehler.push(`${praefix}:${feld}:LEERER_TEXT`);
    return;
  }
  if (wert.trim() !== wert) fehler.push(`${praefix}:${feld}:RAND_LEERRAUM`);
  if (/ {2,}/.test(wert)) fehler.push(`${praefix}:${feld}:DOPPEL_LEERZEICHEN`);
  if (wert.includes("\ufffd")) fehler.push(`${praefix}:${feld}:ERSETZUNGSZEICHEN`);
  if (wert.normalize("NFC") !== wert) fehler.push(`${praefix}:${feld}:NICHT_NFC`);
  if (STEUER_TEST.test(wert)) fehler.push(`${praefix}:${feld}:STEUER_ZEICHEN`);
  if (HTML_MUSTER.test(wert)) fehler.push(`${praefix}:${feld}:HTML_INHALT`);
  if (AUSLASSUNG_MUSTER.test(wert) || (feld === "text" && !/[.!?]$/.test(wert.trim()))) {
    fehler.push(`${praefix}:${feld}:ABGESCHNITTEN`);
  }
  if (hatOffeneKlammer(wert)) fehler.push(`${praefix}:${feld}:OFFENER_PLATZHALTER`);
  const ph = platzhalterSortiert(wert);
  if (ph.some((p) => !erlaubt.has(p))) fehler.push(`${praefix}:${feld}:UNBEKANNTER_PLATZHALTER`);
}

/**
 * Reine Struktur-, Platzhalter-, Escaping-, Längen- und IBAN-Falschtrefferprüfung für alle
 * Fremdsprachfassungen gegen eine übergebene Referenzliste deutscher Vorlagen (`{ id, betreff, text }[]`,
 * ohne Rückimport auf `nachrichten-werkstatt.mjs`). Setzt `geprueft` und
 * `muttersprachlichFreigegeben` stets ehrlich auf `false`.
 * @param {readonly { id: string, betreff: string, text: string }[]} referenzVorlagen
 * @param {{ jahr?: number, maxBetreff?: number, maxText?: number }} [opt]
 */
export function sprachenStrukturPruefen(referenzVorlagen, { jahr = 2026, maxBetreff = 120, maxText = 500 } = {}) {
  const fehler = [];
  const zielSprachen = NACHRICHTEN_SPRACHEN.filter((s) => s !== "de");
  const vorlagen = Array.isArray(referenzVorlagen) ? referenzVorlagen : [];
  if (!vorlagen.length) fehler.push("REFERENZ_VORLAGEN_LEER");
  const pruefJahr = Number.isInteger(jahr) && jahr >= 2000 && jahr <= 2100 ? jahr : 2026;
  const maxB = Number.isInteger(maxBetreff) && maxBetreff > 0 ? maxBetreff : 120;
  const maxT = Number.isInteger(maxText) && maxText > 0 ? maxText : 500;
  const tageImJahr = istSchaltjahr(pruefJahr) ? 366 : 365;
  const erlaubt = new Set(ERLAUBTE_VORLAGEN_PLATZHALTER);
  const startMs = Date.UTC(pruefJahr, 0, 1);

  const refIds = new Set();
  for (const ref of vorlagen) {
    if (!ref || !istNichtLeererText(ref.id) || typeof ref.betreff !== "string" || typeof ref.text !== "string") {
      fehler.push("de:REFERENZ_UNGUELTIG");
      continue;
    }
    if (refIds.has(ref.id)) fehler.push(`de:${ref.id}:DOPPELTE_VORLAGE`);
    refIds.add(ref.id);
    for (const feld of ["betreff", "text"]) textRohPruefen(fehler, `de:${ref.id}`, feld, ref[feld], erlaubt);
  }

  for (const sprache of zielSprachen) {
    const s = sprachdaten(sprache);
    if (!s) {
      fehler.push(`${sprache}:SPRACHDATEN_FEHLEN`);
      continue;
    }
    if (!Array.isArray(s.wochentage) || s.wochentage.length !== 7 || new Set(s.wochentage).size !== 7 || !s.wochentage.every(istSaubererEintrag)) {
      fehler.push(`${sprache}:WOCHENTAGE_UNGUELTIG`);
    }
    if (!Array.isArray(s.monate) || s.monate.length !== 12 || new Set(s.monate).size !== 12 || !s.monate.every(istSaubererEintrag)) {
      fehler.push(`${sprache}:MONATE_UNGUELTIG`);
    }
    if (s.monateNominativ !== undefined
      && (!Array.isArray(s.monateNominativ) || s.monateNominativ.length !== 12 || new Set(s.monateNominativ).size !== 12 || !s.monateNominativ.every(istSaubererEintrag))) {
      fehler.push(`${sprache}:MONATE_NOMINATIV_UNGUELTIG`);
    }
    if (!istSaubererEintrag(s.freitextBetreff) || AUSLASSUNG_MUSTER.test(s.freitextBetreff) || hatOffeneKlammer(s.freitextBetreff) || [...s.freitextBetreff].length > maxB) {
      fehler.push(`${sprache}:FREITEXT_BETREFF_FEHLT`);
    }
    for (const k of Object.keys(s.texte || {})) {
      if (!refIds.has(k)) fehler.push(`${sprache}:${k}:UEBERZAEHLIGE_VORLAGE`);
    }
    for (const ref of vorlagen) {
      if (!ref || !istNichtLeererText(ref.id) || typeof ref.betreff !== "string" || typeof ref.text !== "string") {
        fehler.push(`${sprache}:REFERENZ_UNGUELTIG`);
        continue;
      }
      const u = uebersetzteVorlage(sprache, ref.id);
      if (!u || !istNichtLeererText(u.betreff) || !istNichtLeererText(u.text)) {
        fehler.push(`${sprache}:${ref.id}:VORLAGE_FEHLT`);
        continue;
      }
      for (const feld of ["betreff", "text"]) {
        textRohPruefen(fehler, `${sprache}:${ref.id}`, feld, u[feld], erlaubt);
        const refPh = platzhalterSortiert(ref[feld]);
        const zielPh = platzhalterSortiert(u[feld]);
        if (refPh.join("|") !== zielPh.join("|")) fehler.push(`${sprache}:${ref.id}:${feld}:PLATZHALTER_ABWEICHUNG`);
      }
      for (const feld of ["betreff", "text"]) {
        const grenze = feld === "betreff" ? maxB : maxT;
        for (let i = 0; i < tageImJahr; i++) {
          const tag = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
          const werte = {
            Datum: datumInSprache(sprache, tag),
            Monat: monatInSprache(sprache, tag.slice(0, 7)),
            Dienstart: "Früh",
            Uhrzeit: uhrzeitInSprache(sprache, "06:00", "14:00"),
            Einheit: "Station A",
          };
          let offen = false;
          const gefuellt = u[feld].replace(PLATZHALTER_MUSTER, (_, k) => {
            if (Object.prototype.hasOwnProperty.call(werte, k)) return werte[k];
            offen = true;
            return "";
          });
          if (offen || gefuellt.includes("{") || gefuellt.includes("}")) {
            fehler.push(`${sprache}:${ref.id}:${feld}:OFFENER_PLATZHALTER:${tag}`);
            break;
          }
          if (enthaeltSteuerOderHtml(gefuellt)) {
            fehler.push(`${sprache}:${ref.id}:${feld}:STEUER_ODER_HTML:${tag}`);
            break;
          }
          if ([...gefuellt].length > grenze) {
            fehler.push(`${sprache}:${ref.id}:${feld}:${feld === "betreff" ? "BETREFF_ZU_LANG" : "TEXT_ZU_LANG"}:${tag}`);
            break;
          }
          if (IBAN_FALSCHTREFFER_MUSTER.test(gefuellt.replace(/\s+/g, "").toUpperCase())) {
            fehler.push(`${sprache}:${ref.id}:${feld}:IBAN_FALSCHTREFFER:${tag}`);
            break;
          }
        }
      }
    }
  }
  const ok = fehler.length === 0;
  return Object.freeze({
    ok,
    strukturGeprueft: ok,
    geprueft: false,
    muttersprachlichFreigegeben: false,
    sprachenGeprueft: Object.freeze(zielSprachen),
    vorlagenGeprueft: vorlagen.length,
    tageGeprueft: tageImJahr,
    fehler: Object.freeze(fehler),
  });
}
