/* ==========================================================================
   ENTWURFSMARKE — undurchsichtiges Versionstoken eines Monatsentwurfs (WP-23 Option C, P18-7/P18-10a)

   Review Koordinator 2026-12-03 (Hash-Leck): Der Entwurfsweg verlangte den Inhaltshash `entwuerfe[ym].entwurf`
   (I-3, Optimistic Concurrency). Die Schichtverantwortung sieht nur die Zellen ihres Bereichs, kennt aber den
   veröffentlichten Stand — mit dem Hash ließen sich Einzeländerungen in fremden Einheiten offline durchprobieren
   (etwa Personen × Tage × Dienstarten, wenige zehntausend Versuche). Jetzt geht kein Inhaltshash mehr hinaus:

   - Marke = HMAC-SHA256 mit einem aus CENTRIC_PFEFFER abgeleiteten Schlüssel über Betrieb, Monat, gespeicherten Hash,
     Zeitpunkt der letzten Entwurfsänderung und Basisversion. Ohne den Serverschlüssel lässt sich nichts über den Inhalt
     ableiten; gleicher Inhalt in einem anderen Zustand (anderer Zeitpunkt) ergibt eine andere Marke.
   - Der Server vergleicht die Marke der Anfrage mit der des gespeicherten Stands (die Concurrency bleibt erhalten) und
     prüft weiter selbst, dass der gespeicherte Hash zu den Zellen passt.
   - Ohne Pfeffer (fehlend oder kürzer als 16 Zeichen) gibt es keine Marke: `undefined` — die Sicht liefert keine, der
     Entwurfsweg antwortet fail-closed `einrichtung-fehlt`. Nie ein reiner Hash.
   - Kein Entwurf im Monat (oder ungültige Form): `null`.
   Nur Server (node:crypto); die Oberfläche reicht die Marke unverändert durch.
   ========================================================================== */
import { createHash, createHmac } from "node:crypto";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const HASH = /^sha256:[0-9a-f]{64}$/;
/** Form einer Marke (für die Formprüfung der Anfrage). */
export const MARKE = /^em1:[0-9a-f]{64}$/;

const schluessel = (pfeffer) => createHash("sha256").update(`centric-entwurfsmarke-v1:${pfeffer}`).digest();

/**
 * @param {any} m Betrieb (gespeichert) @param {string} ym JJJJ-MM
 * @param {string} [pfeffer] nur für Prüfungen; sonst CENTRIC_PFEFFER
 * @returns {string | null | undefined} Marke, null (kein Entwurf) oder undefined (kein Serverschlüssel)
 */
export function entwurfMarke(m, ym, pfeffer = process.env.CENTRIC_PFEFFER || "") {
  const e = istObjekt(m) && istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  if (!e || typeof e.entwurf !== "string" || !HASH.test(e.entwurf)) return null;
  if (typeof pfeffer !== "string" || pfeffer.length < 16) return undefined;
  const text = JSON.stringify([String(m.id), ym, e.entwurf, String(e.geaendertAm ?? ""), Number(e.basisVersion) || 0]);
  return `em1:${createHmac("sha256", schluessel(pfeffer)).update(text).digest("hex")}`;
}
