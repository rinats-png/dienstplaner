/* ==========================================================================
   INTELLIGENCE-GATEWAY — CREDITS, TARIFE, VORABANZEIGE (Stufe 1)

   Quelle: Betreiberentscheidung vom 03.12.2026 (Kurzfassung
   docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md), Nummern I-2 und I-3:
     I-2  Tarife netto/Monat · Credits · hartes API-Budget je Betrieb:
          Intelligence 19 € · 1.000 · 8 €; Plus 39 € · 2.500 · 20 €; Max 89 € · 5.000 · 35 €.
     I-3  Credits: lokal 0, einfach 1, erweitert 8, Tiefenanalyse 40. Verbrauchsanzeige, Restguthaben,
          Vorabanzeige vor größeren Analysen, Warnungen 70/90/100 %, monatliche Erneuerung, kein Übertrag,
          keine automatische Überschreitung. Zusatzpaket 500 Credits für 15 € (nur vorbereitet).
          Die bisherigen Einheiten werden überführt, keine zweite Währung.

   Reine Konstanten und Funktionen: kein Speicher, keine Umgebung, keine Buchung. Gezählt wird in
   limits.mjs (Credits und Mikroeuro je Betrieb und Monat, streng), persistiert in zaehlerspeicher.mjs.

   FESTLEGUNGEN (Koordination 03.12.)
   C1  Streng: Es gibt KEINE Überschreitung — weder Toleranz noch Reserve noch eine Ausnahme für
       Klasse A. Ist das Kontingent oder das Budget erreicht, gibt es den festen Rückfall; die
       Planung (Rechenkern) bleibt unverändert nutzbar. Lokale Funktionen (0 Credits) bleiben immer möglich.
   C2  Analyseart = Modellstufe: Stufe 1 (Haiku-Klasse) „einfach“, Stufe 2 (Sonnet-Klasse) „erweitert“,
       Stufe 3 (Opus-Klasse) „Tiefenanalyse“. Gebucht wird die höchste tatsächlich aufgerufene Stufe,
       einmal je Aktion (B2). Eine höhere Stufe wird nur mit der Freigabe der Nutzerin erreicht
       (kein heimliches Hochstufen, gateway.mjs); ab BESTAETIGUNG_AB_CREDITS ist die Freigabe Pflicht.
   C3  Hartes API-Budget in Mikroeuro (1 € = 1.000.000): vor dem Aufruf wird der HÖCHSTWERT reserviert
       (konservative Preise, Stufe 2), abgerechnet wird der tatsächliche Wert; ist er unbekannt, bleibt
       der Höchstwert gebucht.
   C4  Monat = Kalendermonat in UTC (wie alle Intelligence-Zähler); am Monatsanfang beginnt der Betrieb
       wieder bei 0, nichts wird übertragen.
   C5  Zusatzpaket: nur als Beschreibung. Es gibt hier und in limits.mjs keine Funktion, die es bucht;
       kostenpflichtig wird nichts ohne ausdrückliche Zustimmung (P-7). Die zugehörige Budgeterhöhung
       ist begrenzt: anteilig zum kleinsten Tarif (8 € je 1.000 Credits → 4 € je 500 Credits).
       Wert vom Betreiber am 11.12.2026 BESTÄTIGT (Preisversion 2026-12-11); buchbar wird das Paket erst mit der kommerziellen Freigabe.

   ÜBERFÜHRUNG DER ALTEN EINHEITEN (IE → Credits)
   Die IE (klein 1 / mittel 3 / groß 7 nach Eingabegröße) gibt es nicht mehr. Altzähler werden beim
   Laden 1:1 übernommen (IE_ZU_CREDITS): ein Monatsstand von n IE gilt als n verbrauchte Credits, die
   Kosten als 0 (IE wurden nur mit der Attrappe verbraucht, nie mit einem Anbieter). Die Größenklassen
   bleiben nur als Sicherheitsgrenze der Eingabe (limits.mjs EINGABE_GRENZEN), nicht als Preis.
   ========================================================================== */

import { preisversion, AKTUELLE_PREISVERSION } from "../../preise.mjs";

const tief = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") tief(v); return Object.freeze(o); };

/** 1 € in Mikroeuro. */
export const MIKRO_JE_EURO = 1_000_000;

/** I-2: Tarife (netto je Monat) — abgeleitet aus der versionierten Preisquelle (server/lib/preise.mjs, aktuelle Version);
 *  die Zahlen stehen nur dort. Credits und hartes API-Budget gelten je Betrieb. */
export const TARIFE = tief(Object.fromEntries(preisversion(AKTUELLE_PREISVERSION).intelligence.map((t) =>
  [t.id, { preisNettoEuro: t.preis, credits: t.credits, budgetMikroEuro: t.apiBudget * MIKRO_JE_EURO }])));

/** I-3: Credits je Analyseart. */
export const CREDITS_JE_ART = tief({ lokal: 0, einfach: 1, erweitert: 8, tiefenanalyse: 40 });
/** C2: Analyseart je Modellstufe (router.mjs: 1 Haiku-, 2 Sonnet-, 3 Opus-Klasse). */
export const ART_JE_STUFE = tief({ 1: "einfach", 2: "erweitert", 3: "tiefenanalyse" });
/** I-3 „größere Analysen“: ab hier zeigt die Oberfläche den Verbrauch vorab und das Gateway verlangt die Freigabe. */
export const BESTAETIGUNG_AB_CREDITS = CREDITS_JE_ART.erweitert;
/** I-3: Warnstufen in Prozent des Monatskontingents bzw. -budgets. */
export const WARNSTUFEN = tief([70, 90, 100]);
/** C5: Zusatzpaket — vorbereitet, nicht buchbar; Zahlen aus der Preisquelle. Die 4 € Budgeterhöhung je 500 Credits hat der
 *  Betreiber am 11.12.2026 bestätigt. Gebucht wird nur mit ausdrücklicher Zustimmung (server/lib/intelligence-buchung.mjs). */
export const ZUSATZPAKET = tief((() => {
  const z = preisversion(AKTUELLE_PREISVERSION).creditZusatzpaket;
  return { credits: z.credits, preisNettoEuro: z.preis, budgetErhoehungMikroEuro: z.apiBudgetErhoehung * MIKRO_JE_EURO,
    status: "vorbereitet", buchbar: false, budgetErhoehungBestaetigt: true };
})());
/** Überführung der Altzähler: 1 IE = 1 Credit. */
export const IE_ZU_CREDITS = 1;

/** @returns {number|null} Credits einer Modellstufe (1–3), sonst null. */
export function creditsFuerStufe(stufe) {
  return Object.prototype.hasOwnProperty.call(ART_JE_STUFE, stufe) && Number.isInteger(stufe) ? CREDITS_JE_ART[ART_JE_STUFE[stufe]] : null;
}

/** @returns {string|null} Tarifkennung, wenn bekannt. */
export const tarifGueltig = (t) => (typeof t === "string" && Object.prototype.hasOwnProperty.call(TARIFE, t) ? t : null);

/** Höchste erreichte Warnstufe zu einem Anteil (0…1+). Unlesbar zählt als 100 (fail closed). */
export function warnstufe(anteil) {
  if (typeof anteil !== "number" || !Number.isFinite(anteil) || anteil < 0) return 100;
  let w = 0;
  for (const s of WARNSTUFEN) if (anteil * 100 >= s - 1e-9) w = s;
  return w;
}

/**
 * Vorabanzeige (I-3): was eine Aktion kostet und was danach bleibt. Bucht nichts.
 * @param {{ tarif: string|null, grenzen?: { credits: number, budgetMikroEuro: number }|null, verbrauchtCredits: number, verbrauchtMikroEuro: number, credits: number, kostenMaxMikroEuro?: number }} a
 */
export function vorabanzeige(a) {
  const credits = a.credits;
  const bestaetigen = credits >= BESTAETIGUNG_AB_CREDITS;
  /* `grenzen` (gebuchte Credits und Budget je Betrieb, einschließlich Zusatzpaketen) geht vor dem Klartarif; ohne gültigen Wert kein Tarif. */
  const tarif = a.grenzen !== undefined && a.grenzen !== null ? a.grenzen : (tarifGueltig(a.tarif) ? TARIFE[a.tarif] : null);
  if (!tarif) {
    const lokal = credits === 0 && !(a.kostenMaxMikroEuro > 0);
    return { credits, rest: 0, restNach: 0, warnstufeNach: lokal ? 0 : 100, bestaetigen, moeglich: lokal, grund: lokal ? null : "kein_tarif" };
  }
  const rest = Math.max(0, tarif.credits - a.verbrauchtCredits);
  const restNach = Math.max(0, rest - credits);
  const kosten = a.kostenMaxMikroEuro || 0;
  const budgetNach = a.verbrauchtMikroEuro + kosten;
  const anteil = Math.max((a.verbrauchtCredits + credits) / tarif.credits, budgetNach / tarif.budgetMikroEuro);
  let grund = null;
  if (credits > rest) grund = "credits";
  else if (budgetNach > tarif.budgetMikroEuro) grund = "budget";
  return { credits, rest, restNach, warnstufeNach: warnstufe(anteil), bestaetigen, moeglich: grund === null, grund };
}
