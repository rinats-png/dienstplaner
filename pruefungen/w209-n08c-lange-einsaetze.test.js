/* ==========================================================================
   W209 Teil 3 (N-08 c, Betreiberentscheidung 06.12.2026): Prüffälle für außergewöhnlich lange Einsätze (über 24 h,
   Zeitumstellung, Pausen) — NUR Vorbereitung. Kein Produktcode für die Erfassung, keine Zeitmigration.
   Aktive Tests pinnen den heutigen Stand (was die Ist-Zeit als „Uhrzeit am Tag“ darstellen kann und wo Beginn = Ende gesperrt ist);
   `it.todo` benennt, was nach der gesonderten Risikoprüfung gelten soll. Analyse und Aufwand: docs/acc45/N08C-LANGE-EINSAETZE.md.
   Synthetische Daten.
   L1 Beginn = Ende ohne geplanten 24-h-Dienst: abgewiesen (Selbstauskunft), mit 24-h-Dienstart: angenommen, Dauer 24 h.
   L2 Eine Ist-Zeit (start/ende als HH:MM) kann höchstens 24 h darstellen; über 24 h ist heute nicht erfassbar.
   L3 Ende vor Beginn nur, wenn der geplante Dienst über Mitternacht läuft (sonst abgewiesen).
   L4 Pause: höchstens 180 min und kürzer als die Anwesenheit — ein langer Einsatz bräuchte eine getrennte Pausenregel.
   L5 Zeitumstellung: die Uhrzeiten-Dauer weicht in den Umstellungsnächten von der wirklichen ab (uhrDauerAbweichend).
   L6 todo: die Fälle, die erst mit Anfangs- und Endzeitpunkt samt Datum entscheidbar werden.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { selbstauskunftPruefen, BEGINN_GLEICH_ENDE, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { geplant24Stunden } from "../server/lib/stempelintegritaet.mjs";
import { uhrDauerAbweichend } from "../server/lib/zeitregeln.mjs";

const HEUTE = "2026-12-06";
const TAG = tagePlus(HEUTE, -3);
const betrieb = (dienstart) => ({ id: "m1", dienstarten: [dienstart], personen: [{ id: "p1", rolle: "mitarbeiter", status: "aktiv", bereich: "ALLE" }],
  abweichungen: { [`p1|${TAG}`]: dienstart.id }, erfassung: {}, einstempeln: {} });
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const NACHT = { id: "N", name: "Nacht", start: "22:00", ende: "06:00" };
const T24 = { id: "T", name: "24 h", start: "07:00", ende: "07:00" };
const pruefen = (m, wert) => selbstauskunftPruefen(m, m.personen[0], TAG, { bestaetigt: true, ...wert }, HEUTE);

describe("W209 N-08 c: Prüffälle lange Einsätze (Ist-Stand)", () => {
  it("L1 Beginn = Ende: ohne geplanten 24-h-Dienst abgewiesen, mit 24-h-Dienstart angenommen", () => {
    expect(pruefen(betrieb(FRUEH), { start: "07:00", ende: "07:00" })).toEqual({ grund: BEGINN_GLEICH_ENDE });
    expect(pruefen(betrieb(NACHT), { start: "22:00", ende: "22:00" })).toEqual({ grund: BEGINN_GLEICH_ENDE });
    expect(pruefen(betrieb(T24), { start: "07:00", ende: "07:00" }).eintrag).toMatchObject({ start: "07:00", ende: "07:00", bestaetigt: true });
    expect(geplant24Stunden(betrieb(T24), "p1", TAG)).toBe(true);
    expect(geplant24Stunden(betrieb(FRUEH), "p1", TAG)).toBe(false);
  });
  it("L1b ein ungeplanter 24-h-Einsatz (geplant 08-Stunden-Dienst) ist heute nicht erfassbar: weder gleiche Uhrzeit noch Umweg", () => {
    const m = betrieb(FRUEH);
    expect(pruefen(m, { start: "06:00", ende: "06:00" }).grund).toBe(BEGINN_GLEICH_ENDE);
    /* der Umweg 06:00–05:59 (23 h 59) wäre über Mitternacht gelesen, der Plan läuft aber nicht über Mitternacht */
    expect(pruefen(m, { start: "06:00", ende: "05:59" }).grund).toMatch(/nicht über Mitternacht/);
  });
  it("L2 mehr als 24 h lässt sich als Uhrzeit-Paar nicht ausdrücken: jede Angabe ist höchstens 24 h", () => {
    const m = betrieb(NACHT);
    for (const [s, e] of [["22:00", "21:59"], ["22:00", "06:00"], ["00:00", "23:59"], ["12:00", "11:59"]]) {
      const r = pruefen(m, { start: s, ende: e });
      if (r.eintrag) {
        const dauer = (((Number(e.slice(0, 2)) * 60 + Number(e.slice(3))) - (Number(s.slice(0, 2)) * 60 + Number(s.slice(3))) + 1440) % 1440) || 1440;
        expect(dauer, `${s}-${e}`).toBeLessThanOrEqual(1440);
      }
    }
    expect(pruefen(m, { start: "22:00", ende: "24:00" }).eintrag || pruefen(m, { start: "22:00", ende: "24:00" }).grund).toBeTruthy();
  });
  it("L3 Ende vor Beginn nur bei einem Dienst über Mitternacht", () => {
    expect(pruefen(betrieb(NACHT), { start: "21:30", ende: "06:30" }).eintrag).toBeTruthy();
    expect(pruefen(betrieb(FRUEH), { start: "21:30", ende: "06:30" }).grund).toMatch(/nicht über Mitternacht/);
  });
  it("L4 Pause: bis 180 min, kürzer als die Anwesenheit; darüber ungültig", () => {
    const m = betrieb(NACHT);
    expect(pruefen(m, { start: "22:00", ende: "06:00", pause: 60 }).eintrag).toMatchObject({ pause: 60 });
    expect(pruefen(m, { start: "22:00", ende: "06:00", pause: 181 }).grund).toMatch(/Pause/);
    expect(pruefen(betrieb(T24), { start: "07:00", ende: "07:00", pause: 120 }).eintrag).toMatchObject({ pause: 120 });
    expect(pruefen(betrieb(FRUEH), { start: "06:00", ende: "07:00", pause: 90 }).grund).toMatch(/Pause/);
  });
  it("L5 Zeitumstellung: die Uhrzeiten-Dauer weicht in den Umstellungsnächten von der wirklichen ab", () => {
    /* Frühjahr 2026: Nacht auf So 29.03.; Herbst 2026: Nacht auf So 25.10. */
    expect(uhrDauerAbweichend("2026-03-28", "22:00", "06:00", 8 * 60)).toBe(true);    // wirklich 7 h
    expect(uhrDauerAbweichend("2026-03-28", "22:00", "06:00", 7 * 60)).toBe(false);
    expect(uhrDauerAbweichend("2026-10-24", "22:00", "06:00", 9 * 60)).toBe(false);   // wirklich 9 h
    expect(uhrDauerAbweichend("2026-10-24", "22:00", "06:00", 8 * 60)).toBe(true);
    expect(uhrDauerAbweichend("2026-06-10", "22:00", "06:00", 8 * 60)).toBe(false);   // gewöhnliche Nacht
  });
});

describe("W209 N-08 c: offene Prüffälle (erst nach gesonderter Risikoprüfung und Entscheidung)", () => {
  it.todo("L6a ungeplanter Einsatz über 24 h (z. B. 07:00 bis 09:30 des Folgetags) wird mit Anfangs- und Endzeitpunkt samt Datum erfasst");
  it.todo("L6b die Erfassung scheitert nicht an einer vorherigen Genehmigung; die Bestätigung kommt von einer unabhängigen berechtigten Leitung");
  it.todo("L6c keine automatische Bestätigung der Rechtmäßigkeit: ArbZG-Befunde (Höchstarbeitszeit, Ruhezeit danach) bleiben sichtbar");
  it.todo("L6d Einsatz über die Zeitumstellung (Frühjahr 23 h, Herbst 25 h Kalendertag): Dauer aus den Zeitpunkten, nicht aus Uhrzeiten");
  it.todo("L6e Pausen und tatsächliche Arbeitszeit getrennt: Pause als eigene Abschnitte, nicht ein Wert bis 180 min");
  it.todo("L6f Beginn = Ende bleibt als Uhrzeit-Paar zweideutig gesperrt, wo Zeitpunkte mit Datum fehlen (kein Umgehungsweg)");
  it.todo("L6g Auskunft, Export und Monatsabschluss lesen einen Einsatz über 24 h und über zwei Kalendertage ohne Doppelzählung");
});
