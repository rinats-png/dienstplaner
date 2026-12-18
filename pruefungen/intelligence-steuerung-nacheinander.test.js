/* W31-B1 (Live-Prüfung 03.12.2026, centric-dp:8a365cb3, e2e/live/ablaeufe-4.live.mjs M1): Zwei Änderungen der Planer-Steuerung kurz
   nacheinander (Hauptschalter „Intelligence für diesen Betrieb“ an, gleich danach „Planer für diesen Betrieb“ an, bevor die erste bestätigt
   ist) überlappen im Speicherweg. Folgen live und lokal mit 1,2 s Latenz nachgestellt: Die Bestätigung der ersten Änderung setzt die
   lokale Steuerung auf den damals gelesenen Serverstand zurück und verliert die zweite; das automatische Speichern schreibt das als
   „planer-aus“ (bzw. im Rückbau „betrieb-an“) im Namen der Leitung; die zweite Änderung wartet 45 s auf eine Rückmeldung, die nicht kommt.
   Fix (src/lib/planer-aktionen.js): Solange eine Änderung der Steuerung auf ihre Bestätigung wartet, nimmt die Oberfläche keine weitere
   an (Meldung, nichts lokal geändert, nichts gesendet). */
import { describe, it, expect, vi, beforeEach } from "vitest";

const SPM = vi.hoisted(() => ({ aufrufe: [], server: null }));
vi.mock("../src/speicher.js", () => ({
  schreib: (bestand, opt) => { SPM.aufrufe.push({ bestand, opt }); return Promise.resolve(); },
  liesZumVergleich: async () => SPM.server,
  zugangsdaten: () => ({}),
}));

import { planerAktionen } from "../src/lib/planer-aktionen.js";

const steuerung = () => ({ betriebsratFrage: { antwort: "ja", am: "2026-12-03T20:00:00.000Z", vonRolle: "leitung" },
  leitungPause: { aktiv: false, nr: 2, am: "2026-12-03T20:00:01.000Z", vonRolle: "leitung" }, protokoll: [] });
const bestand = (ki) => ({ session: { mandantId: "m" }, mandanten: [{ id: "m", name: "PRUEF", einstellungen: { kiSteuerung: ki }, personen: [] }] });

function oberflaeche() {
  const ref = { current: bestand(steuerung()) };
  const meldungen = [];
  const k = { ref, melde: (t) => meldungen.push(t), upd: (fn) => { ref.current = fn(ref.current); },
    sitz: { rolle: "kunde", zugangRolle: "leitung", person: { id: "l1", rolle: "leitung" } } };
  return { ref, meldungen, akt: planerAktionen(k), ki: () => ref.current.mandanten[0].einstellungen.kiSteuerung };
}
/** Der Server übernimmt den gesendeten Stand der Steuerung (mit eigenem Stempel) und meldet „gespeichert“. */
const annehmen = (a) => {
  const ki = JSON.parse(JSON.stringify(a.bestand.mandanten[0].einstellungen.kiSteuerung));
  for (const f of ["betrieb", "planerSchalter", "planerModus"]) if (ki[f]) ki[f] = { ...ki[f], am: "2026-12-03T20:55:29.000Z", vonRolle: "leitung" };
  SPM.server = bestand(ki);
  a.opt.onGespeichert(a.bestand);
};

describe("W31-B1: Änderungen der Planer-Steuerung nacheinander, nie überlappend", () => {
  beforeEach(() => { SPM.aufrufe.length = 0; SPM.server = bestand(steuerung()); });

  it("eine zweite Änderung, solange die erste nicht bestätigt ist: abgewiesen, nichts lokal geändert, nichts gesendet", async () => {
    const o = oberflaeche();
    const p1 = o.akt.setzeKiGrundsteuerung({ betrieb: { an: true } });
    const p2 = o.akt.setzePlanerSteuerung({ planerSchalter: { an: true } });
    const r2 = await p2;
    expect(r2.ok).toBe(false);
    expect(r2.text).toMatch(/wird noch gespeichert/);
    expect(SPM.aufrufe).toHaveLength(1);
    expect(o.ki().planerSchalter).toBeUndefined();
    annehmen(SPM.aufrufe[0]);
    const r1 = await p1;
    expect(r1.ok).toBe(true);
    expect(o.ki().betrieb.an).toBe(true);
    /* danach wieder frei */
    const p3 = o.akt.setzePlanerSteuerung({ planerSchalter: { an: true } });
    expect(SPM.aufrufe).toHaveLength(2);
    annehmen(SPM.aufrufe[1]);
    expect((await p3).ok).toBe(true);
    expect(o.ki().planerSchalter.an).toBe(true);
    expect(o.ki().betrieb.an).toBe(true);
  });

  it("auch nach einer Absage des Servers ist der Weg wieder frei", async () => {
    const o = oberflaeche();
    const p1 = o.akt.setzeKiGrundsteuerung({ betrieb: { an: true } });
    SPM.aufrufe[0].opt.onFehler({ status: 403, text: "nicht erlaubt" });
    expect((await p1).ok).toBe(false);
    const p2 = o.akt.setzePlanerSteuerung({ planerSchalter: { an: true } });
    expect(SPM.aufrufe).toHaveLength(2);
    annehmen(SPM.aufrufe[1]);
    expect((await p2).ok).toBe(true);
  });
});
