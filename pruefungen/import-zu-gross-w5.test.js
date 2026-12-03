/* ==========================================================================
   W5 — Befund I-1 aus dem Browsernachweis Import (2026-12-03)

   Eine Datei über 10 MB: server.mjs weist den Rumpf vor dem Importweg mit 413 {fehler: "Anfrage zu groß."} ohne Code ab.
   Die Oberfläche zeigte deshalb „Anfrage zu groß.“ statt ihres eigenen Satzes (FEHLER_TEXT.DATEI_ZU_GROSS: „Die Datei
   ist zu groß (höchstens 10 MB).“) — und schickte vorher die ganzen 10 MB über die Leitung (am Telefon im Mobilnetz).
   Jetzt: Prüfung der Größe vor dem Senden (kein Netz) und 413 des Servers als DATEI_ZU_GROSS.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { erzeugeImportSchnittstelle, IMPORT_DATEI_MAX } from "../src/lib/import-schnittstelle.js";
import { fehlerText } from "../src/lib/import-ablauf.js";
import { config } from "../server/funktionen/import.mjs";

const antwort = (status, d) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });

describe("I-1: zu große Datei", () => {
  it("Grenze der Oberfläche = Grenze des Servers für den Upload", () => {
    expect(IMPORT_DATEI_MAX).toBe(config.rumpfMaxJeWeg["/api/import/upload"]);
  });

  it("über der Grenze: nichts gesendet, Code DATEI_ZU_GROSS, Satz mit 10 MB", async () => {
    const aufrufe = [];
    const s = erzeugeImportSchnittstelle({ fetchFn: async (...a) => { aufrufe.push(a); return antwort(201, { vorgang: "v" }); } });
    const r = await s.upload({ name: "gross.csv", size: IMPORT_DATEI_MAX + 1 });
    expect(aufrufe).toHaveLength(0);
    expect(r).toMatchObject({ ok: false, status: 413, code: "DATEI_ZU_GROSS" });
    expect(fehlerText(r)).toBe("Die Datei ist zu groß (höchstens 10 MB).");
  });

  it("genau an der Grenze: wird gesendet", async () => {
    const aufrufe = [];
    const s = erzeugeImportSchnittstelle({ fetchFn: async (...a) => { aufrufe.push(a); return antwort(201, { vorgang: "v" }); } });
    expect((await s.upload({ name: "genau.csv", size: IMPORT_DATEI_MAX })).ok).toBe(true);
    expect(aufrufe).toHaveLength(1);
  });

  it("413 des Servers ohne Code (Rumpfgrenze in server.mjs) wird DATEI_ZU_GROSS", async () => {
    const s = erzeugeImportSchnittstelle({ fetchFn: async () => antwort(413, { fehler: "Anfrage zu groß." }) });
    const r = await s.upload({ name: "x.csv", size: 5 });
    expect(r).toMatchObject({ ok: false, status: 413, code: "DATEI_ZU_GROSS" });
    expect(fehlerText(r)).toBe("Die Datei ist zu groß (höchstens 10 MB).");
  });
});
