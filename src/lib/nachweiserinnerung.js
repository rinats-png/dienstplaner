/* ==========================================================================
   NACHWEIS-ERINNERUNG — der Warnweg von der Leitung zur Person

   Die Liste „Nachweise“ zeigt der Planung, welche Qualifikationen abgelaufen
   sind, bald ablaufen oder fehlen — die betroffene Person erfuhr davon nur,
   wenn sie selbst nachsah. Die Art `nachweisLaeuftAb` war vorgesehen, wurde
   aber nirgends erzeugt.

   Jetzt kann die Planung je Zeile eine Erinnerung an die Person senden (Mitteilung
   im Postfach der Person, Zielansicht „Meine Schichten“). Eine Erinnerung je Person und
   Nachweis in sieben Tagen; die Planung sieht, wann die letzte ging. Der Text
   nennt nur Qualifikation und Stand — nie Grundlage oder Fundstelle (Nur-Status-
   Nachweise bleiben Nur-Status). Wer erinnern darf, entscheidet wie bei der
   Pflege der Nachweise das Recht `staff.edit` in der Oberfläche; der Server
   prüft das Schreiben der Mitteilung an Fremde wie jede andere Mitteilung
   (mitteilungen.mjs, rechte.mjs).
   ========================================================================== */
import { nachweisStand } from "./fachlogik.js";
import { baueMitteilung } from "./zustellung.js";
import { fDatum } from "./datum.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";

export const ERINNERUNG_SPERRE_TAGE = 7;

/**
 * Letzte Erinnerung zu einer Person und Qualifikation (für Anzeige und Sperrfrist).
 * @param {any} m Betrieb @param {any} personId @param {any} qualId
 * @param {{ jetzt?: number }} [o] `jetzt`: Zeitpunkt in ms (Prüfungen)
 * @returns {null | { zeit: number, datum: string, gesperrt: boolean }}
 */
export function letzteNachweisErinnerung(m, personId, qualId, o = {}) {
  const bezug = `${personId}|${qualId}`;
  const jetzt = typeof o.jetzt === "number" ? o.jetzt : Date.now();   // zeit-ok: Sperrfrist gegen Mehrfachversand, kein Fachdatum
  const zeit = (m && Array.isArray(m.nachrichten) ? m.nachrichten : [])
    .filter((n) => n && n.art === "nachweisLaeuftAb" && n.bezug === bezug)
    .map((n) => Date.parse(n.erstellt || "")).filter((t) => t > 0).sort((a, b) => b - a)[0];
  if (!zeit) return null;
  return { zeit, datum: betriebstag(new Date(zeit)), gesperrt: jetzt - zeit < ERINNERUNG_SPERRE_TAGE * 86400000 };
}

/**
 * @param {any} m Betrieb @param {any} personId @param {any} qualId
 * @param {{ jetzt?: number }} [o] `jetzt`: Zeitpunkt in ms (Prüfungen)
 * @returns {{ ok: true, nachricht: any } | { ok: false, grund: string }}
 */
export function nachweisErinnerung(m, personId, qualId, o = {}) {
  const p = m && (m.personen || []).find((x) => x && x.id === personId);
  const q = m && (m.qualifikationen || []).find((x) => x && x.id === qualId);
  if (!p || !q || !(p.qualifikationen || []).includes(qualId)) return { ok: false, grund: "Diese Person oder dieser Nachweis ist nicht mehr vorhanden." };
  const st = nachweisStand(m, p, qualId);
  if (!st || st.stand === "gueltig") return { ok: false, grund: "Der Nachweis ist gültig. Es gibt nichts zu erinnern." };
  const bezug = `${personId}|${qualId}`;
  const letzte = letzteNachweisErinnerung(m, personId, qualId, o);
  if (letzte && letzte.gesperrt)
    return { ok: false, grund: `Die letzte Erinnerung ging am ${fDatum(letzte.datum)} an die Person. Eine neue ist erst nach ${ERINNERUNG_SPERRE_TAGE} Tagen möglich.` };
  const text = st.stand === "abgelaufen" ? `Dein Nachweis „${q.name}“ ist seit ${fDatum(st.ablauf)} abgelaufen. Bitte reiche einen neuen bei der Planung ein; bis dahin zählt die Qualifikation nicht für die Besetzung.`
    : st.stand === "laeuft_ab" ? `Dein Nachweis „${q.name}“ läuft am ${fDatum(st.ablauf)} ab (noch ${st.tage} Tage). Bitte reiche rechtzeitig einen neuen bei der Planung ein.`
    : st.nurStatus ? `Für „${q.name}“ ist noch nicht bestätigt, dass der Nachweis vorliegt. Bitte melde dich bei der Planung.`
    : `Für „${q.name}“ liegt noch kein Nachweis vor. Bitte reiche ihn bei der Planung ein.`;
  const n = baueMitteilung(m, personId, "nachweisLaeuftAb", "Nachweis prüfen", text, "meine");
  return n ? { ok: true, nachricht: { ...n, bezug } } : { ok: false, grund: "Die Person ist nicht mehr vorhanden." };
}
