/* ==========================================================================
   W138: pruefungen/datenintegritaet.test.js ein zweites Mal, mit CENTRIC_STEMPEL_SEGMENTWEISE=true

   Mit Schalter schreibt /api/stempeln über den Segmentschreiber (teileSchreiben). Die Konflikte schleust das Gerüst der
   eingebundenen Datei seit W138 auch dort ein; ihre Assertions bleiben unverändert. Geprüft sind damit für den Segmentweg
   der Konflikt- und Wiederholungsweg (R4: vier Versuche, 409; R5: zweiter Versuch, 200) sowie R1 und R3 (parallele Stempel).
   Aufruf: npx vitest run pruefungen/w138-datenintegritaet-schalter-an.test.js
   ========================================================================== */
import { afterAll } from "vitest";

const vorher = process.env.CENTRIC_STEMPEL_SEGMENTWEISE;
process.env.CENTRIC_STEMPEL_SEGMENTWEISE = "true";
afterAll(() => { if (vorher === undefined) delete process.env.CENTRIC_STEMPEL_SEGMENTWEISE; else process.env.CENTRIC_STEMPEL_SEGMENTWEISE = vorher; });

await import("./datenintegritaet.test.js");
