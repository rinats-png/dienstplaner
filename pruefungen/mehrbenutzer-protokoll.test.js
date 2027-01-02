/* ==========================================================================
   MEHRBENUTZER: Betriebsprotokoll bei gleichzeitiger Änderung zweier Sitzungen (e2e/mehrbenutzer-fachablauf.spec.mjs, M2b)

   Befund: Änderten zwei Sitzungen derselben Leitung dieselbe Angabe, stellte die Oberfläche auch „Stammdaten: Protokoll“ als Frage
   („Meins setzen“ ersetzt das ganze Feld). Wer „Meins“ wählte, löschte den Protokolleintrag der anderen Sitzung (der Server nimmt den
   Voll-PUT mit der ersetzten Liste an). Jetzt bleibt das Protokoll bei beiden: Stand des Servers plus die eigenen neuen Einträge, ohne Frage.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";

const eintrag = (id, text) => ({ id, zeit: "14.11.2026, 10:00:00", text });
const person = (funktion) => ({ id: "a1", vorname: "Ana", nachname: "Alt", funktion });
const betrieb = (funktion, protokoll) => ({ id: "m1", name: "Haus", personen: [person(funktion)], abweichungen: {}, erfassung: {}, anfragen: [], protokoll });
const antwort = (m) => ({ bestand: { session: { mandantId: "m1", rolle: "leitung" }, mandanten: [m] }, etag: 3,
  teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:personen": "c".repeat(32) } } });

describe("logMischen", () => {
  it("Stand des Servers plus die eigenen neuen Einträge obenauf; doppelte Kennungen nur einmal", () => {
    const basis = [eintrag("l_0", "alt")];
    const meins = [eintrag("l_x", "meins"), ...basis];
    const fremd = [eintrag("l_y", "fremd"), ...basis];
    expect(T.logMischen(basis, meins, fremd).map((e) => e.id)).toEqual(["l_x", "l_y", "l_0"]);
    expect(T.logMischen(basis, [eintrag("l_y", "fremd"), ...basis], fremd).map((e) => e.id)).toEqual(["l_y", "l_0"]);
  });
});

describe("Voll-PUT-Vorbereitung: gleichzeitige Protokolleinträge", () => {
  it("beide Einträge bleiben; gefragt wird nur nach der echten Angabe (Funktion), nicht nach dem Protokoll", () => {
    const basis = betrieb("Verkauf", [eintrag("l_0", "alt")]);
    const z = T.teilwegStart(antwort(basis), "m1");
    const lokal = betrieb("Erste Sitzung", [eintrag("l_x", "Stammdaten geändert"), eintrag("l_0", "alt")]);
    const frisch = betrieb("Zweite Sitzung", [eintrag("l_y", "Stammdaten geändert"), eintrag("l_0", "alt")]);
    const v = W.vollVorbereiten(z, lokal, antwort(frisch));
    expect(v.ergebnis).toBe("konflikt");
    expect(v.zustand.konflikte.map((f) => f.id)).toEqual(["e:personen:a1:funktion"]);   // je Eigenschaft gefragt (B-TW1), keine Frage zum Protokoll
    expect(v.lokal.protokoll.map((e) => e.id)).toEqual(["l_x", "l_y", "l_0"]);
  });
  it("nur ich ändere das Protokoll: wie bisher meine Liste; nur der andere: seine", () => {
    const basis = betrieb("Verkauf", [eintrag("l_0", "alt")]);
    const z = T.teilwegStart(antwort(basis), "m1");
    const meins = betrieb("Verkauf", [eintrag("l_x", "neu"), eintrag("l_0", "alt")]);
    expect(W.vollVorbereiten(z, meins, antwort(basis)).lokal.protokoll.map((e) => e.id)).toEqual(["l_x", "l_0"]);
    const fremd = betrieb("Verkauf", [eintrag("l_y", "neu"), eintrag("l_0", "alt")]);
    expect(W.vollVorbereiten(z, basis, antwort(fremd)).lokal.protokoll.map((e) => e.id)).toEqual(["l_y", "l_0"]);
  });
});
