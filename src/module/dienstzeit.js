/* ==========================================================================
   DIENSTZEIT DES OBJEKTBERICHTS AUS DER BESTÄTIGTEN IST-ZEIT (WP-19.3, OB-2)

   Der Objektbericht (server/lib/modul-objektbericht.mjs, O3 a) zählt als Ist
   nur, wer an dem Tag nachweislich im Dienst war. Quelle ist allein die
   bestätigte Ist-Erfassung (Stempel/Selbstauskunft/Korrektur;
   m.erfassung["Person|Tag"], bestaetigt === true, WP-16) — nie die Planzeit.
   `bestaetigt` setzt auch das gewöhnliche Ausstempeln (außer Prüffällen wie
   LANGER_DIENST) und die eigene Selbstauskunft (server/lib/zeiterfassung.mjs),
   nicht nur die Leitung. Fehlt sie, ist sie unbestätigt oder ohne Beginn/Ende
   (etwa Selbstauskunft „wie geplant“), ist die Dienstzeit null mit einem
   Grundcode; der Bericht zeigt dann „ungeklärt“, nie „0“ und nie den Plan.
   Bei offenem Korrekturantrag gilt der zuletzt übernommene bestätigte Wert.

   Rollenschutz (E1, H8+, „Ist-Zeiten unter Rollenschutz: nicht verfügbar
   statt Planzeit“): Ob die Ist-Zeit einer Person zugänglich ist, entscheidet
   dieselbe Regel wie überall — istVerfuegbar (server/lib/istdaten.mjs) auf
   dem Bestand, den der Server der Rolle liefert (sichtIstDaten aus
   server/lib/sicht.mjs): Beschäftigte nur die eigene, Schichtverantwortung
   sich und den eigenen Bereich (tagesgenau), Betriebsrat keine, Planung und
   Leitung alle. Die Quelle für den Bericht selbst gibt es zusätzlich nur bei
   Berichtszugriff „voll“ (Planung, Leitung; berichtZugriffFuer, R-5) und nur
   für den Betrieb der Sitzung (R-8) — restriktivste Lesart, keine neuen Rechte.

   Datensparsam: Ergebnis ist Beginn und Ende der bestätigten Erfassung, keine
   Pause, kein Korrekturgrund, keine Abwesenheit, keine Gesundheitsangabe.
   Für den Bericht gehen nur Personenkennungen hinaus (wie bisher die Schnitt-
   stelle `dienstzeit(datum, dienstId)`).

   Rein: keine Ablage, keine Uhr. Das Modul bleibt „geplant“ (keine Wirkung).
   ========================================================================== */
import { berichtZugriffFuer, sitzungsRolle } from "./zugriff.js";
import { DIENSTZEIT_GRUND, bestaetigteDienstzeit, dienstzeitImBetrieb, echterTag, kontext } from "../../server/lib/modul-objektbericht-dienstzeit.mjs";

/* Der Kern (bestätigte Dienstzeit, Dienst-Überschneidung) liegt seit M-OB1 in server/lib/modul-objektbericht-dienstzeit.mjs und
   wird vom Endpunkt GET /api/objektbericht mitbenutzt; hier bleibt die Sitzungsprüfung der Browser-Ausgabe. */
export { DIENSTZEIT_GRUND, bestaetigteDienstzeit };

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Gleicher Betrieb wie die Sitzung? Ohne Sitzungsbetrieb nein (fail-closed). */
function eigenerBetrieb(sitz, m) {
  const sm = sitz && istObjekt(sitz.mandant) ? sitz.mandant : null;
  if (!sm || !istObjekt(m)) return false;
  if (sm === m) return true;
  return sm.id !== undefined && sm.id !== null && m.id !== undefined && m.id !== null && String(sm.id) === String(m.id);
}

/**
 * Wer war in diesem Dienst an diesem Tag nachweislich im Dienst? Mit Rollen- und Betriebsprüfung der Sitzung; die Rechnung
 * selbst macht der Serverkern (dienstzeitImBetrieb). Alle für den Dienst Eingeteilten brauchen eine überschneidende bestätigte
 * Dienstzeit, sonst ist der Dienst „ungeklärt“ (personen null).
 * @param {any} m
 * @param {any} sitz Sitzung (rolle, mandant)
 * @param {string} datum
 * @param {string} dienstId
 * @param {ReturnType<typeof kontext>} [ctx] Zwischenspeicher einer Rechnung (Rechenaufwand begrenzen)
 * @param {any} [objektId] optionale Objektkennung (nur Personen mit Postenzuteilung dieses Objekts)
 * @returns {{ personen: string[], grund: null } | { personen: null, grund: string }}
 */
export function dienstzeitStand(m, sitz, datum, dienstId, ctx, objektId) {
  const rolle = sitzungsRolle(sitz);   // Zugangsrolle wie der Server (M-UI-2, zugriff.js)
  if (berichtZugriffFuer(rolle) !== "voll" || !eigenerBetrieb(sitz, m)) return { personen: null, grund: DIENSTZEIT_GRUND.KEIN_ZUGRIFF };
  if (!echterTag(datum)) return { personen: null, grund: DIENSTZEIT_GRUND.TAG_UNGUELTIG };
  return dienstzeitImBetrieb(m, datum, dienstId, ctx, objektId);
}

/**
 * Die Quelle `dienstzeit(datum, dienstId, objektId?)` für den Objektbericht (modulKontext, kontext.dienstzeit).
 * Ohne Berichtszugriff oder für einen fremden Betrieb liefert sie immer null („ungeklärt“).
 * @param {any} m
 * @param {any} sitz
 * @param {any} [objektId]
 * @returns {(datum: string, dienstId: string, aufrufObjektId?: any) => string[] | null}
 */
export function objektberichtDienstzeit(m, sitz, objektId) {
  const ctx = kontext();
  return (datum, dienstId, aufrufObjektId = objektId) => dienstzeitStand(m, sitz, datum, dienstId, ctx, aufrufObjektId).personen;
}
