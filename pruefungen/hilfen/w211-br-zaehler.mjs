/* W211 (N-09 b/c): Der Betriebsrat bekommt die Bestätigungszähler nur für abschließende Monate (abgeschlossen, Nachbestätigungsfrist
   vorbei, nie wiedergeöffnet). Prüfungen, die das Zählformat der Sicht pinnen, machen den Monat dafür abschließend: Abschluss im Bestand
   und die Uhr (nur Date) auf 20 Tage nach dem Monatsende. Nur Date wird gefälscht; `ende()` stellt die echte Uhr wieder her. */
import { vi } from "vitest";

/** @param {any} gesamt Bestand (mandanten[0..]) @param {string[]} monate JJJJ-MM @returns {{ ende: () => void }} */
export function monateAbschliessend(gesamt, monate) {
  for (const m of gesamt.mandanten) {
    m.monatsabschluss = { ...(m.monatsabschluss || {}) };
    for (const mon of monate) m.monatsabschluss[mon] = { abgeschlossen: true, am: `${mon}-28T08:00:00.000Z`, verlauf: [{ art: "abschluss" }] };
  }
  const spaetester = [...monate].sort().at(-1);
  const [j, mo] = spaetester.split("-").map(Number);
  vi.useFakeTimers({ now: new Date(Date.UTC(j, mo, 0) + 20 * 86400000 + 10 * 3600000), toFake: ["Date"] });
  return { ende: () => vi.useRealTimers() };
}
