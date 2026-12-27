/* ==========================================================================
   LOHNRECHNUNG — Konstanten und Monatswerte für Abschluss und Oberfläche
   (WP-16, Nachtrag dritter Opus-Delta-Review: H-1, N-d)

   Der Monatsabschluss friert seit diesem Nachtrag nicht nur Tage, Soll und
   Zuschläge ein, sondern auch die Ist-Summe, das Stundenkonto zum Monatsende
   (mit dem Übertrag und den Vormonaten, wie sie zum Abschluss galten), die
   Bereitschafts- und Rufstunden und die Personalangaben für die Lohnausgabe.
   Dafür muss der Server dieselbe Ist-Rechnung kennen wie die Oberfläche
   (src/App.jsx istStunden): Anrechnungsfaktor je Dienstform, Entgeltstatus
   und Rang je Abwesenheitsart, Standard-Lohnarten.

   Dienstformen und Standard-Lohnarten stehen nur hier (die Oberfläche
   importiert sie). Die Abwesenheitsarten bleiben in src/App.jsx und
   src/abwesenheitsarten.js (Farben, Texte, Quelltext-Prüfungen); hier steht
   nur, was die Rechnung braucht — Entgeltstatus und Rang —, und
   pruefungen/monatsabschluss-nachtrag3.test.js vergleicht beides Eintrag für
   Eintrag.

   RECHEN_STAND: Fassung dieser Konstanten. Der Abschluss schreibt sie ins
   Verzeichnis des Monats („*|JJJJ-MM".rv). Ändert ein Softwarestand die
   Konstanten, steigt die Zahl — die Lohnausgabe eines älteren Abschlusses
   sagt dann, dass er mit einem anderen Rechenstand entstand (N-d). Die
   eingefrorenen Summen (Ist, Konto, Zuschläge, Bereitschaft) ändern sich
   dadurch nicht.

   Stand 2 (WP-16, Nachtrag vierter Review N-1): Bereitschafts- und
   Rufstunden der Lohnausgabe aus der Ist-Zeit des Tages (Sommerzeit,
   erfasste Zeit) statt aus der Plandauer der Dienstart.

   Stand 3 (WP-ZEIT, ZEIT-E / E6, Befund Z47): Sonntags-, Feiertags- und
   Samstagsanteile je Kalendertag mit wirklichen Minuten in Europe/Berlin
   (Zeitumstellung) statt Wanduhr-Minuten (isteinfrieren.mjs tagesanteile).
   Nur offene Monate; abgeschlossene bleiben beim Stand ihres Abschlusses
   (zuschlagStand) und ihren eingefrorenen Zuschlägen.

   Stand 4 (E-6 D-1/D-1b, Branchenmodul geteilterdienst): Ein geteilter Dienst
   zählt beide Abschnitte — Plan- und Ist-Dauer (dauer/dauerAm) sowie Nacht-,
   Sonntags-, Feiertags- und Samstagsanteile des zweiten Abschnitts mit seiner
   eigenen Lage (zuschlagTagAddieren ab RECHEN_STAND_GETEILT). Ein ungültiger
   zweiter Abschnitt zählt nicht. Abgeschlossene Monate behalten ihre
   eingefrorenen Werte; ihre Lohnausgabe nennt den älteren Rechenstand.

   Stand 5 (Betreiberentscheidung 13.12. Nr. 5B): Nacht-, Sonntags- und
   Feiertagsanteile liegen auf der bestätigten Ist-Zeit des Tages statt auf
   der Planlage; ohne bestätigte Ist-Zeit und für Samstag die Planlage wie
   bisher, gekennzeichnet (isteinfrieren.mjs zuschlagTagNachGrundlage, `zh`).
   Nur offene Monate; abgeschlossene behalten Stand und Zuschläge.
   ========================================================================== */

export const RECHEN_STAND = 5;

/**
 * Dienstformen. Bereitschaftsdienst (Anwesenheit am Arbeitsplatz) und
 * Rufbereitschaft (Erreichbarkeit von zu Hause) zählen unterschiedlich. Beide
 * sind Arbeitszeit im Sinne des Arbeitsschutzes, aber nicht in voller Höhe
 * vergütungs- oder kontenwirksam.
 */
export const DIENSTFORMEN = [
  { id: "regel", name: "Regeldienst", faktor: 1, ruhezeitNeutral: false,
    aufenthalt: "arbeitsplatz",
    hinweis: "Volle Arbeitszeit, unterbricht die Ruhezeit." },
  { id: "bereitschaft", name: "Bereitschaftsdienst", faktor: 0.6, ruhezeitNeutral: false,
    aufenthalt: "arbeitsplatz", abrufMinuten: 0,
    hinweis: "Anwesenheit am Arbeitsplatz oder an einer vom Betrieb bestimmten Stelle. "
      + "Arbeitszeit im Sinne des ArbZG, auf dem Konto anteilig." },
  { id: "ruf", name: "Rufbereitschaft", faktor: 0.125, ruhezeitNeutral: true,
    aufenthalt: "frei", abrufMinuten: 30,
    hinweis: "Aufenthalt frei wählbar, nur Erreichbarkeit geschuldet. Unterbricht die "
      + "Ruhezeit nicht, solange kein Einsatz erfolgt." },
  { id: "geteilt", name: "Geteilter Dienst", faktor: 1, ruhezeitNeutral: false, geteilt: true,
    aufenthalt: "arbeitsplatz",
    hinweis: "Zwei Abschnitte mit Unterbrechung. Die Pause dazwischen ist keine Arbeitszeit." },
];
export const dienstform = (id) => DIENSTFORMEN.find((x) => x.id === id) || DIENSTFORMEN[0];

/**
 * Womit wird diese Dienstart auf das Konto gerechnet?
 *
 * Der Betrieb kann einen Faktor setzen. Ist stattdessen ein Einsatzanteil
 * erfasst — wie viel der Bereitschaft erfahrungsgemäß Einsatz ist —, ist
 * das die ehrlichere Zahl: Sie stammt aus der Beobachtung und nicht aus
 * einer Verhandlung. Sie greift nur, wenn kein eigener Faktor gesetzt ist.
 */
export function anrechnungsfaktor(da) {
  if (!da) return 1;
  if (typeof da.faktor === "number" && Number.isFinite(da.faktor) && da.faktor >= 0) return da.faktor;
  const anteil = Number(da.einsatzAnteil);
  if ((da.form === "ruf" || da.form === "bereitschaft") && Number.isFinite(anteil) && anteil > 0)
    return Math.min(1, anteil);
  return dienstform(da.form).faktor;
}
/** Gewertete Stunden eines Dienstes (Rufbereitschaft nicht voll). Nicht-endliche Werte ergeben 0 (fail-closed). */
export const gewertet = (da, std) => {
  if (typeof std !== "number" || !Number.isFinite(std) || std === 0) return 0;
  const prod = std * anrechnungsfaktor(da);
  return Number.isFinite(prod) && prod !== 0 ? Math.round(Number((prod * 100).toPrecision(15))) / 100 : 0;
};

/**
 * Erlaubte Konto-Modi des Bereitschaftsdienst-Moduls (entspricht KONTO_MODI in modul-bereitschaftsdienst.mjs).
 * @type {readonly ("aus" | "arbeitszeit" | "faktor")[]}
 */
export const BEREITSCHAFT_KONTO_MODI = Object.freeze(["aus", "arbeitszeit", "faktor"]);

/**
 * Einheitliche Schlüssel der Bereitschafts-Begleitfelder zwischen Planrechnung (plan.mjs),
 * Monatsabschluss-Freeze (isteinfrieren.mjs) und Lohnhinweisen (datevHinweise).
 * Alt-Schlüssel bleiben nur als Kompatibilitätsaliase erhalten:
 *   - `bereitschaftOhneStufe` (bisher in plan.mjs für fehlende Stufen im offenen Monat)
 *   - `bereitschaftOhneGrundlage` (bisher im Schema-3-Freeze für fehlende E-3-Grundlage)
 */
export const BEREITSCHAFT_SCHLUESSEL = Object.freeze({
  arbeitszeit: "bereitschaftArbeitszeit",
  konto: "bereitschaftKonto",
  kontoModus: "bereitschaftKontoModus",
  ungeklaert: "bereitschaftUngeklaert",
  ohneGrundlage: "bereitschaftKontoOhneGrundlage",
  ohneStufeAlt: "bereitschaftOhneStufe",
  ohneGrundlageAlt: "bereitschaftOhneGrundlage",
});

const r2Lohn = (x) => Math.round(x * 100) / 100;
const posZahl = (x) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
const istBereitschaftKontoModus = (w) => typeof w === "string" && BEREITSCHAFT_KONTO_MODI.includes(/** @type {any} */ (w));

/**
 * Summiert bewertete Bereitschafts-Kontominuten aus einem bereitschaftKontoTage-Ergebnis.
 * Fail-closed: Modus „aus“ oder unbekannt sowie nicht-endliche/negative Tageswerte zählen 0.
 * @param {any} bk
 * @returns {number}
 */
export function bereitschaftKontoMinuten(bk) {
  if (!bk || typeof bk !== "object" || !istBereitschaftKontoModus(bk.modus) || bk.modus === "aus") return 0;
  if (!bk.tage || typeof bk.tage !== "object" || Array.isArray(bk.tage)) return 0;
  let summe = 0;
  for (const x of Object.values(bk.tage)) summe += posZahl(x);
  return summe;
}

/**
 * Einheitliche Bereitschafts-Begleitfelder aus `bereitschaftMonatsMinuten` (`bd`) und
 * `bereitschaftKontoTage` (`bk`) — ohne erfundene Faktoren oder Zuschläge.
 * Ungeklärte Einträge (fehlende Stufe oder fehlender Tarifwert unter `faktor`) und Tage ohne
 * gültige E-3-Grundlage werden fail-closed unter den einheitlichen Schlüsseln ausgewiesen.
 * @param {any} bd
 * @param {any} bk
 * @param {{ mitOhneStufe?: boolean, mitOhneGrundlageAlt?: boolean }} [opt]
 * @returns {{ kontoMinuten: number, ungeklaert: number, ohneGrundlage: number, unklar: boolean, felder: Record<string, any> }}
 */
export function bereitschaftBegleitfelder(bd, bk, opt = {}) {
  const S = BEREITSCHAFT_SCHLUESSEL;
  const bdMin = posZahl(bd && bd.minuten);
  const bdUngeklaert = posZahl(bd && bd.ungeklaert);
  const rohModus = bk && bk.modus;
  const modusVorhanden = rohModus !== undefined && rohModus !== null;
  const modusGueltig = !modusVorhanden || istBereitschaftKontoModus(rohModus);
  const modus = modusVorhanden && modusGueltig ? rohModus : "aus";
  const modusAktiv = modus !== "aus";
  const kontoMinuten = modusAktiv ? bereitschaftKontoMinuten(bk) : 0;
  const bkUngeklaert = posZahl(bk && bk.ungeklaert);
  const ohneGrundlage = posZahl(bk && bk.ohneGrundlage);
  const ungeklaert = Math.max(bdUngeklaert, bkUngeklaert);
  const unklar = ungeklaert > 0 || ohneGrundlage > 0 || !modusGueltig;
  /** @type {Record<string, any>} */
  const felder = {};
  if (bdMin > 0 || bdUngeklaert > 0) felder[S.arbeitszeit] = r2Lohn(bdMin / 60);
  if (modusAktiv && (kontoMinuten > 0 || bkUngeklaert > 0 || ohneGrundlage > 0)) {
    felder[S.konto] = r2Lohn(kontoMinuten / 60);
    felder[S.kontoModus] = modus;
  }
  if (ungeklaert > 0) felder[S.ungeklaert] = ungeklaert;
  if (opt.mitOhneStufe && bdUngeklaert > 0) felder[S.ohneStufeAlt] = bdUngeklaert;
  if (ohneGrundlage > 0) {
    felder[S.ohneGrundlage] = ohneGrundlage;
    if (opt.mitOhneGrundlageAlt) felder[S.ohneGrundlageAlt] = ohneGrundlage;
  }
  return { kontoMinuten, ungeklaert, ohneGrundlage, unklar, felder };
}

/**
 * Liest Bereitschafts-Begleitfelder aus einem eingefrorenen Monatseintrag (`fm`) unter
 * den einheitlichen Schlüsseln (mit Lese-Fallback auf Alt-Schlüssel). Fail-closed: ein
 * unbekannter `bereitschaftKontoModus` gibt keinen Kontowert zurück und markiert `unklar`.
 * @param {any} fm
 * @returns {{ arbeitszeit: number | null, konto: number | null, kontoModus: "arbeitszeit" | "faktor" | null, ungeklaert: number, ohneGrundlage: number, unklar: boolean, felder: Record<string, any> }}
 */
export function bereitschaftAusFreeze(fm) {
  const S = BEREITSCHAFT_SCHLUESSEL;
  if (!fm || typeof fm !== "object") {
    return { arbeitszeit: null, konto: null, kontoModus: null, ungeklaert: 0, ohneGrundlage: 0, unklar: false, felder: {} };
  }
  const arbeitszeit = typeof fm[S.arbeitszeit] === "number" && Number.isFinite(fm[S.arbeitszeit]) && fm[S.arbeitszeit] >= 0
    ? fm[S.arbeitszeit] : null;
  const ungeklaert = Math.max(posZahl(fm[S.ungeklaert]), posZahl(fm[S.ohneStufeAlt]));
  const ohneStufeAlt = posZahl(fm[S.ohneStufeAlt]);
  const ohneGrundlage = Math.max(posZahl(fm[S.ohneGrundlage]), posZahl(fm[S.ohneGrundlageAlt]));
  const rohModus = fm[S.kontoModus];
  const modusVorhanden = rohModus !== undefined && rohModus !== null;
  const modusGueltig = !modusVorhanden || istBereitschaftKontoModus(rohModus);
  const kontoModus = modusVorhanden && modusGueltig && rohModus !== "aus"
    ? /** @type {"arbeitszeit" | "faktor"} */ (rohModus) : null;
  const konto = kontoModus && typeof fm[S.konto] === "number" && Number.isFinite(fm[S.konto]) && fm[S.konto] >= 0
    ? fm[S.konto] : null;
  const unklar = ungeklaert > 0 || ohneGrundlage > 0 || !modusGueltig || (kontoModus !== null && konto === null);
  /** @type {Record<string, any>} */
  const felder = {};
  if (arbeitszeit !== null) felder[S.arbeitszeit] = arbeitszeit;
  if (ungeklaert > 0) felder[S.ungeklaert] = ungeklaert;
  if (ohneStufeAlt > 0) felder[S.ohneStufeAlt] = ohneStufeAlt;
  if (kontoModus !== null) {
    if (konto !== null) felder[S.konto] = konto;
    felder[S.kontoModus] = kontoModus;
  }
  if (ohneGrundlage > 0) felder[S.ohneGrundlage] = ohneGrundlage;
  return { arbeitszeit, konto, kontoModus, ungeklaert, ohneGrundlage, unklar, felder };
}

/**
 * Übliche Lohnartennummern als unbestätigte Startwerte. Sie sind keine Vorgabe von
 * DATEV, keine Steuer- oder Tarifbewertung (auch Zusätze wie „steuerfrei“ und die
 * Behandlung von Mehrarbeit 1200 als Kontostand vs. Zuwachs sind vor dem produktiven
 * Lohnlauf mit Lohnbüro, Steuerberatung bzw. Tarifvertrag abzustimmen), sondern in
 * deutschen Lohnbüros verbreitete Hausnummern — jeder Betrieb führt seinen eigenen
 * Lohnartenschlüssel, deshalb sind sie einstellbar.
 * Der Abschluss friert die wirksamen Lohnarten ein (eigene oder diese).
 */
export const LOHNARTEN_STD = {
  grund: { nr: "1000", text: "Gehalt" },
  nacht: { nr: "1400", text: "Nachtzuschlag steuerfrei" },
  sonntag: { nr: "1410", text: "Sonntagszuschlag steuerfrei" },
  feiertag: { nr: "1420", text: "Feiertagszuschlag steuerfrei" },
  samstag: { nr: "1430", text: "Samstagszuschlag" },
  bereitschaft: { nr: "1500", text: "Bereitschaftsdienst" },
  ruf: { nr: "1510", text: "Rufbereitschaft" },
  mehrarbeit: { nr: "1200", text: "Mehrarbeit (Kontostand, vorläufig)" },
};

/**
 * Was die Ist-Rechnung von einer Abwesenheitsart braucht: Entgeltstatus
 * (true/false/„ungeklaert", siehe entgeltStatus) und Rang (die höchste Art
 * eines Tages zählt). Gleich mit ABW in src/App.jsx (geprüft).
 */
export const ABW_RECHNUNG = {
  urlaub: { bezahlt: true, rang: 3 },
  krank: { bezahlt: true, rang: 5 },
  schulung: { bezahlt: true, rang: 4 },
  frei: { bezahlt: false, rang: 1 },
  sonst: { bezahlt: true, rang: 2 },
  ausgleich: { bezahlt: false, rang: 2 },
  elternzeit: { bezahlt: "ungeklaert", rang: 3 },
  pflegezeit: { bezahlt: "ungeklaert", rang: 3 },
  familienpflegezeit: { bezahlt: "ungeklaert", rang: 3 },
  arbeitsverhinderung: { bezahlt: "ungeklaert", rang: 4 },
  mutterschutz: { bezahlt: "ungeklaert", rang: 5 },
  ehrenamt: { bezahlt: "ungeklaert", rang: 2 },
  personalvertretung: { bezahlt: "ungeklaert", rang: 2 },
  berufsschule: { bezahlt: "ungeklaert", rang: 4 },
  atzfreistellung: { bezahlt: "ungeklaert", rang: 3 },
};
/* Wie abwArt in der Oberfläche: „abwesend" (gekürzte Sicht) bezahlt mit Rang 1, Unbekanntes wie „Sonstiges". */
const ABW_NEUTRAL_RECHNUNG = { bezahlt: true, rang: 1 };
export const abwRechnung = (id) => ABW_RECHNUNG[id] || (id === "abwesend" ? ABW_NEUTRAL_RECHNUNG : ABW_RECHNUNG.sonst);
/** Wird eine Abwesenheit dieser Art gutgeschrieben? Nur bei `bezahlt === true` (wie entgeltStatus). */
export const abwBezahlt = (id) => abwRechnung(id).bezahlt === true;
/** Die zählende Art eines Tages: die mit dem höchsten Rang, bei Gleichstand die erste. */
export const abwHoechste = (arten) => (Array.isArray(arten) ? arten : [])
  .reduce((best, x) => (best === null || abwRechnung(x).rang > abwRechnung(best).rang ? x : best), null);
