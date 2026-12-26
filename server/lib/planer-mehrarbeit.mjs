/* ==========================================================================
   MEHRARBEIT IM PLANVORSCHLAG JE BETRIEB (Betreiberentscheidung, Planer Nr. 1)

   Der Planvorschlag teilt eine Person bis zu ihrem Monatssoll ein und darüber
   hinaus höchstens eine Zahl zusätzlicher Dienste („Mehrarbeit“). Diese Zahl
   war fest 3; jetzt stellt sie die Leitung je Betrieb ein
   (`einstellungen.kiSteuerung.planerMehrarbeit`, Schreibweg, Rechte und
   Protokoll in ki-steuerung.mjs). Ohne Einstellung gilt weiter 3.

   Was die Zahl ist: Dienste über dem Monatssoll je Vollzeitkraft und Monat.
   Teilzeit erhält sie im Verhältnis ihres Solls (mindestens 1, bei 0 keine).

   Was sie NICHT lockert: Jede einzelne Einteilung besteht unverändert dieselbe
   Einsatzprüfung (Ruhezeit § 5 ArbZG, Tages- und Wochengrenzen, Dienste in
   Folge, Nachtfolge, freie Sonntage, Ersatzruhe, Schutzregeln, Vorgaben). Die
   Einstellung bestimmt nur, WIE VIELE Dienste eine Person bekommen darf, nie,
   WELCHE zulässig sind.

   Obergrenzen der Einstellung (mehrarbeitGrenzen):
   - Gesetz: werktäglich 8 h im Durchschnitt (§ 3 ArbZG) = 48 h je Woche. Über
     dem vertraglichen Vollzeitmaß des Betriebs bleiben (48 − Wochenstunden) h
     je Woche, im Monat das 52/12-fache; geteilt durch die mittlere
     Dienstdauer ist das die höchste Zahl zusätzlicher Dienste, die sich
     Monat für Monat halten ließe. Mehr nimmt der Server nicht an.
   - Feste Obergrenze MEHRARBEIT.hoechst (auch ohne Dienstarten).
   - Stundenkonto: Die Ausgleichsgrenze des Betriebs (`ausgleichGrenze`)
     begrenzt die Mehrarbeit je Person im Planer selbst (engine/planer.mjs):
     kein zusätzlicher Dienst, der das Konto am Monatsende über die Grenze
     hebt. Das gilt für jeden Wert der Einstellung, auch für den Standard.
     Sie ist eine Warnschwelle; eine hinterlegte harte Grenze
     (`kontoGrenzeHart`, kontogrenzen.mjs) sperrt Mehrarbeit stattdessen und
     immer, auch ohne Einstellung (Betreiberentscheidung 15.12.2026).

   Rein: keine Uhr, keine Ablage. Liest keine Personen.
   ========================================================================== */
import { dauer } from "./schutzpruefung.mjs";

/** Standard (bisheriges Verhalten), feste Obergrenze, gesetzliche Wochenarbeitszeit im Durchschnitt (6 Werktage × 8 h, § 3 ArbZG). */
export const MEHRARBEIT = Object.freeze({ standard: 3, hoechst: 10, gesetzWoche: 48 });
/** Feld der Steuerung. */
export const MEHRARBEIT_FELD = "planerMehrarbeit";

const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const rund2 = (x) => Math.round(x * 100) / 100;

/** Mittlere Dauer der Dienste, die der Planer anbietet (nicht archiviert, keine Rufbereitschaft, Dauer > 0); 0 ohne solche. */
export function mittlereDienstdauer(m) {
  const l = [];
  for (const da of m && Array.isArray(m.dienstarten) ? m.dienstarten : []) {
    if (!da || da.archiviert === true || da.rufbereitschaft) continue;
    let h = 0;
    try { h = Number(dauer(da)); } catch { h = 0; }
    if (Number.isFinite(h) && h > 0) l.push(h);
  }
  return l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0;
}

/**
 * Die Grenzen der Einstellung für einen Betrieb.
 *   wochenstunden    Vollzeitmaß des Betriebs (einstellungen.sollWochenstunden, sonst 40)
 *   gesetzWoche      48 h (§ 3 ArbZG, Durchschnitt)
 *   mittlereDauer    mittlere Dienstdauer in Stunden (0: keine Dienstart)
 *   stundenJeMonat   Stunden über dem Vollzeitmaß, die der gesetzliche Durchschnitt im Monat lässt
 *   hoechst          höchste einstellbare Zahl zusätzlicher Dienste
 *   ausgleichGrenze  Ausgleichsgrenze des Stundenkontos in Stunden (einstellungen.ausgleichGrenze, sonst 40)
 *   standard         3
 * @param {any} m Betrieb
 */
export function mehrarbeitGrenzen(m) {
  const e = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {};
  const w = alsZahl(e.sollWochenstunden);
  const wochenstunden = w !== null && w > 0 && w <= 60 ? w : 40;
  const mittel = mittlereDienstdauer(m);
  const stundenJeMonat = Math.max(0, MEHRARBEIT.gesetzWoche - wochenstunden) * 52 / 12;
  const hoechst = mittel > 0 ? Math.max(0, Math.min(MEHRARBEIT.hoechst, Math.floor(stundenJeMonat / mittel + 1e-9))) : MEHRARBEIT.hoechst;
  const g = alsZahl(e.ausgleichGrenze);
  return { wochenstunden, gesetzWoche: MEHRARBEIT.gesetzWoche, mittlereDauer: rund2(mittel), stundenJeMonat: rund2(stundenJeMonat), hoechst,
    ausgleichGrenze: g !== null && g > 0 ? g : 40, standard: MEHRARBEIT.standard };
}

/** Ist der Wert als Einstellung zulässig (ganze Zahl von 0 bis zur festen Obergrenze)? Die Grenze des Betriebs prüft der Schreibweg dazu. */
export const mehrarbeitWertOk = (x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= MEHRARBEIT.hoechst;

/**
 * Der im Betrieb wirksame Wert: ohne gespeicherte Einstellung der Standard (bisheriges Verhalten); eine gespeicherte Einstellung gilt
 * höchstens bis zur Grenze des Betriebs (sie kann nachträglich sinken, etwa durch längere Dienste) — dann `gekuerzt`.
 * @param {any} m Betrieb @param {number | null | undefined} gespeichert Wert der Einstellung (dienste) oder null
 * @returns {{ dienste: number, quelle: "standard" | "einstellung", gekuerzt: boolean, grenzen: ReturnType<typeof mehrarbeitGrenzen> }}
 */
export function mehrarbeitWirksam(m, gespeichert) {
  const grenzen = mehrarbeitGrenzen(m);
  if (!mehrarbeitWertOk(gespeichert)) return { dienste: MEHRARBEIT.standard, quelle: "standard", gekuerzt: false, grenzen };
  const dienste = Math.min(/** @type {number} */ (gespeichert), grenzen.hoechst);
  return { dienste, quelle: "einstellung", gekuerzt: dienste < /** @type {number} */ (gespeichert), grenzen };
}
