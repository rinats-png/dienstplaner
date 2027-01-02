/* W179 (F23, Befund T-a4): Der Datenschutzlauf im Modus `an` schreibt `raeumen` direkt (datenschutzlauf.mjs), ohne die
   Schreibkette. Entfernt er Standort-Ergebnisse an Stempeln eines ABGESCHLOSSENEN Monats, ändert sich die Prüfsumme der
   Ist-Daten (monatsabschluss.mjs istAbdruck über einstempeln, erfassung, istEingefroren) — ohne Vermerk. Lohnexport und
   Korrektur dieses Monats enden danach mit 409 ABDRUCK_ABWEICHEND.

   Latent: Der Lauf steht auf `vorschau` (Vorgabe) und schreibt nichts. Dieser Test ist ein Wächter, kein Umbau:
   - Die Vorgabe bleibt `vorschau` (grün).
   - Der Rot-Test (it.fails) hält fest, dass `raeumen` die Prüfsumme bricht. Er wird erst grün, wenn F23 (a)/(b) den
     Prüfvermerk mit neuer Prüfsumme liefert — vorher darf der Schalter nicht auf `an`.
   Nur synthetische Daten, feste Uhr. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { raeumen, datenschutzModus, STANDORT_FELDER } from "../server/lib/aufbewahrung.mjs";
import { istAbdruck } from "../server/lib/monatsabschluss.mjs";

const HEUTE = "2026-11-20";
const MONAT = "2026-06";

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-20T03:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

/** Betrieb mit einem abgeschlossenen Monat; ein Stempel darin trägt Standort-Ergebnisse jenseits der Gründe-Frist. */
function betrieb() {
  const m = {
    id: "haus-abdruck",
    personen: [{ id: "pers-a4", vorname: "Probina", nachname: "Musterfrau" }],
    aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    einstempeln: { [`pers-a4|${MONAT}-10`]: { start: "08:00", startAm: `${MONAT}-10T06:00:00.000Z`, ende: "16:00",
      endeAm: `${MONAT}-10T14:00:00.000Z`, ortStart: "Probeort Nord", geoStart: { status: "INNERHALB", entfernungM: 40 } } },
    erfassung: { [`pers-a4|${MONAT}-10`]: { von: "08:00", bis: "16:00" } },
  };
  m.monatsabschluss = { [MONAT]: { abgeschlossen: true, am: `${MONAT}-30T18:00:00.000Z`, abdruck: istAbdruck(m, MONAT) } };
  return m;
}

describe("W179 T-a4: Datenschutzlauf und Prüfsumme abgeschlossener Monate", () => {
  it("Wächter: ohne Angabe steht der Datenschutzlauf auf vorschau", () => {
    expect(datenschutzModus(undefined)).toBe("vorschau");
    expect(datenschutzModus("")).toBe("vorschau");
    expect(datenschutzModus("unbekannt")).toBe("vorschau");
  });

  it("Vorbedingung: raeumen entfernt die Standort-Ergebnisse, Zeiten bleiben", () => {
    const k = `pers-a4|${MONAT}-10`;
    const neu = raeumen(betrieb(), HEUTE).mandant.einstempeln[k];
    for (const f of STANDORT_FELDER) expect(neu).not.toHaveProperty(f);
    expect(neu).toMatchObject({ start: "08:00", ende: "16:00" });
  });

  it.fails("die Prüfsumme des abgeschlossenen Monats passt nach dem Lauf noch (Befund, rot bis F23 (a)/(b))", () => {
    const neu = raeumen(betrieb(), HEUTE).mandant;
    expect(istAbdruck(neu, MONAT)).toBe(neu.monatsabschluss[MONAT].abdruck);
  });
});
