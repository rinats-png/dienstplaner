/* ==========================================================================
   W142: pruefungen/stempeln.test.js ein zweites Mal, mit CENTRIC_STEMPEL_SEGMENTWEISE=true

   Mit Schalter schreibt /api/stempeln über den Segmentschreiber (teileSchreiben). Die Konflikte schleust das Gerüst der
   eingebundenen Datei seit W138 auch dort ein; ihre Assertions bleiben unverändert. Geprüft sind damit für den Segmentweg
   der Konflikt- und Wiederholungsweg (C, D, G: dauerhaft 409; H: einmalig, Wiederholung, 200) und das Protokoll.
   Aufruf: npx vitest run pruefungen/w142-stempeln-schalter-an.test.js
   ========================================================================== */
import { afterAll } from "vitest";

const vorher = process.env.CENTRIC_STEMPEL_SEGMENTWEISE;
process.env.CENTRIC_STEMPEL_SEGMENTWEISE = "true";
afterAll(() => { if (vorher === undefined) delete process.env.CENTRIC_STEMPEL_SEGMENTWEISE; else process.env.CENTRIC_STEMPEL_SEGMENTWEISE = vorher; });

await import("./stempeln.test.js");
