/* ==========================================================================
   W142: pruefungen/lesefehler.test.js ein zweites Mal, mit CENTRIC_STEMPEL_SEGMENTWEISE=true

   Vorlage docs/acc45/STEMPEL-SCHALTER-VORLAGE.md (b): Die beschädigte Scherbe eines fremden Monats hält den Stempel
   auf dem Segmentweg nicht auf (Soll 200, begründet in der eingebundenen Datei); die Datei bleibt unverändert, und das
   milde Lesen zählt sie als „unlesbar“ (/gesund). Alle übrigen Fälle gelten unverändert auch mit Schalter an.
   Aufruf: npx vitest run pruefungen/w142-lesefehler-schalter-an.test.js
   ========================================================================== */
import { afterAll } from "vitest";

const vorher = process.env.CENTRIC_STEMPEL_SEGMENTWEISE;
process.env.CENTRIC_STEMPEL_SEGMENTWEISE = "true";
afterAll(() => { if (vorher === undefined) delete process.env.CENTRIC_STEMPEL_SEGMENTWEISE; else process.env.CENTRIC_STEMPEL_SEGMENTWEISE = vorher; });

await import("./lesefehler.test.js");
