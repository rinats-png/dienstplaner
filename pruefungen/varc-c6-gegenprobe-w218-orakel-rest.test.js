/* ==========================================================================
   Variante C, C6: N-14-Orakel als Gegenprobe (docs/acc45/VARIANTE-C-PLAN.md §6 Nr. 2)
   W218 (übrige Wege) läuft unverändert gegen dieselbe Basis, hier mit CENTRIC_TEILPUT_INKREMENTELL=true. Die Orakeldatei wird nur
   geladen (nicht umgebaut); der Schalter wird nach dem Laden gesetzt, weil sie CENTRIC_-Variablen beim Laden entfernen darf.
   Gezählt wird, was der C-Weg tut, damit die Gegenprobe nicht leer läuft. Eine Abweichung ist ein Befund.
   Benannte Ausnahme (Plan 1.3 Nr. 2, I5): Verliert unter C jedes Schreiben, ist der Teilweg 503 TEILWEG_ABLAGE statt 409
   (Widerspruch der Ablage unter der gehaltenen Sperre; nichts gespeichert). Diesen Fall prüft varc-c2-kette.test.js.
   ========================================================================== */
import { afterAll, beforeEach, expect, vi } from "vitest";

const zaehler = vi.hoisted(() => ({ versucht: 0, geschrieben: 0 }));
vi.mock("../server/lib/teilweg-auswahl.mjs", async (orig) => {
  const o = await orig();
  return { ...o,
    c2Rueckfall: (rumpf) => { zaehler.versucht += 1; return o.c2Rueckfall(rumpf); },
    teilwegTeile: async (...a) => { const t = await o.teilwegTeile(...a); if (t) zaehler.geschrieben += 1; return t; } };
});

import "./w218-orakel-rest.test.js";

process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
beforeEach((ctx) => {
  if (ctx.task.name === "teilweg" && ctx.task.suite?.name === "N14-REST: 409, wenn jedes Schreiben verliert")
    ctx.skip("Benannte Ausnahme unter C: 503 statt 409 (varc-c2-kette.test.js)");
});
afterAll(() => {
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  expect(zaehler.versucht).toBeGreaterThan(0);
});
