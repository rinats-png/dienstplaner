/* ==========================================================================
   INTELLIGENCE — F5 NACHRICHTEN-WERKSTATT: VORFORMULIERTE ÜBERSETZUNGEN (WP-I30 Rest)

   Rein regelbasiert und ohne Modell: Für jede Vorlage des geschlossenen Katalogs (nachrichten-werkstatt.mjs) gibt es hier die
   Fassung in einer kleinen, geschlossenen Menge von Sprachen. Platzhalter ({Datum} {Monat} {Dienstart} {Uhrzeit} {Einheit}) stehen
   in jeder Fassung genau wie in der deutschen Vorlage; Dienstart- und Einheitsnamen bleiben unübersetzt (Namen aus dem Betrieb).
   Datum und Monat werden hier in der jeweiligen Sprache geschrieben (reine Namenstabellen).

   WICHTIG: Diese Texte sind vorformuliert, NICHT fachlich von Muttersprachlern geprüft. Die Antwort kennzeichnet das
   (`uebersetzung.geprueft: false`, Hinweis UEBERSETZUNG_HINWEIS); die Absenderin sieht daneben die deutsche Fassung.
   Hinweis zur Leck-Prüfung: Sie liest „zwei Buchstaben, zwei Ziffern, elf Zeichen“ (ohne Leerzeichen) als Kontonummer. Deshalb steht in den
   Betreffen die Angabe von Datum oder Monat am Ende und nicht vor einem Fließtext (die Prüfung über ein ganzes Jahr belegt das).
   Weitere Sprachen (auch solche in nicht lateinischer Schrift) sind eine Produktentscheidung (Plan: docs/acc45/wp-i30-nachweis.md).
   Kein Netz, keine Umgebung, kein Schreiben, keine Abhängigkeit.
   ========================================================================== */

export const NACHRICHTEN_SPRACHEN = Object.freeze(["de", "en", "pl", "tr"]);
export const UEBERSETZUNG_HINWEIS = "Diese Übersetzung ist vorformuliert und nicht von einer sprachkundigen Person geprüft. Bitte vor dem Versand prüfen lassen.";

const ENGLISCH = {
  wochentage: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  monate: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  datum: (w, t, m, j) => `${w}, ${t} ${m} ${j}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `${s} to ${e}`,
  freitextBetreff: "Note from the planning team",
  texte: {
    schichtwechsel: { betreff: "Shift change on {Datum}",
      text: "Hello, there is a shift change. Date: {Datum}. Affected shift: {Dienstart} ({Uhrzeit}) in the area {Einheit}. Please check your schedule in CENTRIC. Thank you." },
    planaenderung: { betreff: "Schedule change on {Datum}",
      text: "Hello, there is a change in the schedule for the area {Einheit}. Date: {Datum}. Please check your schedule in CENTRIC. Thank you." },
    dienstplan_veroeffentlicht: { betreff: "Schedule published: {Monat}",
      text: "Hello, the schedule has been published. Month: {Monat}. Please check your shifts in CENTRIC. Thank you." },
    erinnerung_dienstplan: { betreff: "Reminder, schedule: {Monat}",
      text: "Hello, a friendly reminder: please check your schedule in CENTRIC. Month: {Monat}. Thank you." },
    dienstbeginn_erinnerung: { betreff: "Reminder, shift: {Datum}",
      text: "Hello, a friendly reminder about the start of your shift, in case you are scheduled. Date: {Datum}. Shift: {Dienstart} ({Uhrzeit}), area: {Einheit}. Please check the schedule in CENTRIC. Thank you." },
  },
};

const POLNISCH = {
  wochentage: ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"],
  /* Datum mit Monat im Genitiv („4 listopada 2026“), Monatsangabe mit Monat im Nominativ („listopad 2026“). */
  monate: ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"],
  monateNominativ: ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"],
  datum: (w, t, m, j) => `${w}, ${t} ${m} ${j}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `od ${s} do ${e}`,
  freitextBetreff: "Informacja od planowania",
  texte: {
    schichtwechsel: { betreff: "Zmiana dyżuru: {Datum}",
      text: "Dzień dobry, nastąpiła zmiana dyżuru. Data: {Datum}. Dotyczy dyżuru {Dienstart} ({Uhrzeit}) w obszarze {Einheit}. Prosimy sprawdzić grafik w CENTRIC. Dziękujemy." },
    planaenderung: { betreff: "Zmiana w grafiku: {Datum}",
      text: "Dzień dobry, w grafiku dla obszaru {Einheit} nastąpiła zmiana. Data: {Datum}. Prosimy sprawdzić grafik w CENTRIC. Dziękujemy." },
    dienstplan_veroeffentlicht: { betreff: "Opublikowano grafik: {Monat}",
      text: "Dzień dobry, grafik został opublikowany. Miesiąc: {Monat}. Prosimy sprawdzić swoje dyżury w CENTRIC. Dziękujemy." },
    erinnerung_dienstplan: { betreff: "Przypomnienie, grafik: {Monat}",
      text: "Dzień dobry, uprzejme przypomnienie: prosimy sprawdzić grafik w CENTRIC. Miesiąc: {Monat}. Dziękujemy." },
    dienstbeginn_erinnerung: { betreff: "Przypomnienie, dyżur: {Datum}",
      text: "Dzień dobry, uprzejme przypomnienie o początku dyżuru, jeśli są Państwo wpisani do grafiku. Data: {Datum}. Dyżur: {Dienstart} ({Uhrzeit}), obszar: {Einheit}. Prosimy sprawdzić grafik w CENTRIC. Dziękujemy." },
  },
};

const TUERKISCH = {
  wochentage: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"],
  monate: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
  datum: (w, t, m, j) => `${w}, ${t} ${m} ${j}`,
  monat: (m, j) => `${m} ${j}`,
  uhrzeit: (s, e) => `${s} - ${e}`,
  freitextBetreff: "Planlamadan bilgi",
  texte: {
    schichtwechsel: { betreff: "Vardiya değişikliği: {Datum}",
      text: "Merhaba, vardiya değişikliği var. Tarih: {Datum}. Etkilenen vardiya: {Dienstart} ({Uhrzeit}), bölüm: {Einheit}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler." },
    planaenderung: { betreff: "Plan değişikliği: {Datum}",
      text: "Merhaba, {Einheit} bölümünün çalışma planında bir değişiklik var. Tarih: {Datum}. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler." },
    dienstplan_veroeffentlicht: { betreff: "Çalışma planı yayınlandı: {Monat}",
      text: "Merhaba, çalışma planı yayınlandı. Ay: {Monat}. Lütfen CENTRIC'te vardiyalarınıza bakın. Teşekkürler." },
    erinnerung_dienstplan: { betreff: "Hatırlatma, çalışma planı: {Monat}",
      text: "Merhaba, nazik bir hatırlatma: lütfen CENTRIC'teki çalışma planınızı kontrol edin. Ay: {Monat}. Teşekkürler." },
    dienstbeginn_erinnerung: { betreff: "Hatırlatma, vardiya: {Datum}",
      text: "Merhaba, vardiyaya planlandıysanız vardiya başlangıcı için nazik bir hatırlatma. Tarih: {Datum}. Vardiya: {Dienstart} ({Uhrzeit}), bölüm: {Einheit}. Lütfen CENTRIC'teki çalışma planına bakın. Teşekkürler." },
  },
};

const SPRACHEN = Object.freeze({ en: ENGLISCH, pl: POLNISCH, tr: TUERKISCH });

/** Sprachdaten (Namenstabellen, Vorlagen); `null` für „de“ und Unbekanntes. */
export function sprachdaten(sprache) {
  return Object.prototype.hasOwnProperty.call(SPRACHEN, sprache) ? SPRACHEN[sprache] : null;
}

/** Vorlage (Betreff, Text mit Platzhaltern) in der Sprache; `null`, wenn es keine gibt. */
export function uebersetzteVorlage(sprache, vorlageId) {
  const s = sprachdaten(sprache);
  return s && Object.prototype.hasOwnProperty.call(s.texte, vorlageId) ? s.texte[vorlageId] : null;
}

/** „Mittwoch, 4. November 2026“ entsprechend in der Sprache. */
export function datumInSprache(sprache, tag) {
  const s = sprachdaten(sprache);
  const d = new Date(`${tag}T00:00:00Z`);
  return s.datum(s.wochentage[d.getUTCDay()], d.getUTCDate(), s.monate[d.getUTCMonth()], d.getUTCFullYear());
}

/** „November 2026“ entsprechend in der Sprache. */
export function monatInSprache(sprache, monat) {
  const s = sprachdaten(sprache);
  const i = Number(monat.slice(5)) - 1;
  return s.monat((s.monateNominativ || s.monate)[i], monat.slice(0, 4));
}

/** „06:00 bis 14:00“-Entsprechung ohne das deutsche „Uhr“. */
export function uhrzeitInSprache(sprache, start, ende) {
  return sprachdaten(sprache).uhrzeit(start, ende);
}

/** Betreff einer freien Mitteilung (Stichworte) in der Sprache. */
export function freitextBetreffInSprache(sprache) {
  return sprachdaten(sprache).freitextBetreff;
}
