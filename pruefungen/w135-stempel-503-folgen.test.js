/* ==========================================================================
   W135: Was eine Person heute bei 503 SPEICHERN_BELEGT erlebt (Analyse, docs/acc45/STEMPELPFAD.md)

   Pinnt das heutige Verhalten, auf das sich die Analyse stützt, ohne Produktcode zu ändern:
   - Der Puffer behandelt 503 SPEICHERN_BELEGT als vorübergehend: Das Ereignis bleibt „wartet“ (dieselbe Kennung),
     der nächste Versuch kommt nach Retry-After (5 s) plus 0–20 % Streuung.
   - Die Anzeige nannte den wartenden Stempel „vorläufig (offline gespeichert)“, obwohl Netz da war (seit W136:
     „Server ausgelastet“, siehe w136-stempel-last-client.test.js).
   - Welche Uhrzeit gespeichert wird: innerhalb von 60 s nach dem Drücken die Serverzeit des erfolgreichen Versuchs,
     danach die Gerätezeit des Drückens mit OFFLINE_ERFASST. Bricht der Client nach 20 s ab (keine Antwort), wird das
     Ereignis als offline markiert.
   Idempotenz (genau ein Stempel bei Wiederholung) prüfen schon wp07b-stempel-500.test.js und stempelpuffer.test.js.

   Aufruf: npx vitest run pruefungen/w135-stempel-503-folgen.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";
import * as PUF from "../src/stempelpuffer.js";
import { pufferZustandText } from "../src/stempelvorgang.js";
import { stempelEreignis, ONLINE_FENSTER_MS } from "../server/lib/zeiterfassung.mjs";

const BELEGT = { fehler: "Gerade wird sehr viel gespeichert.",
  text: "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.", code: "SPEICHERN_BELEGT" };

describe("Puffer bei 503 SPEICHERN_BELEGT", () => {
  it("vorübergehend: bleibt wartend, gleiche Kennung, nächster Versuch nach Retry-After mit Streuung", async () => {
    expect(PUF.antwortArt(503, BELEGT)).toBe("voruebergehend");
    const sp = PUF.speicherFluechtig();
    const t0 = Date.parse("2026-12-05T06:00:00Z");
    const ev = await PUF.erfassen(sp, { art: "start", inhaber: "i1", jetzt: new Date(t0) });
    const gesendet = [];
    const senden = async (v) => { gesendet.push(v.id); return { status: 503, daten: BELEGT, warteMs: 5000 }; };
    const r = await PUF.abarbeiten(sp, "i1", senden, { jetzt: () => t0 + 15500, zufall: () => 1 });
    expect(r.angehalten).toBe("voruebergehend");
    const [nach] = await PUF.ereignisseVon(sp, "i1");
    expect(nach.zustand).toBe("wartet");
    expect(nach.offline).toBe(false);
    expect(nach.naechsterVersuchAm - (t0 + 15500)).toBe(6000);   // 5 s × 1,2
    /* W136 (c′): Der Code wird mitgeführt, und die Anzeige sagt „Server ausgelastet“ statt „offline gespeichert“
       (Entscheidung STEMPELPFAD.md). Kennung, Retry-After und Zeitregel bleiben wie hier gepinnt. */
    expect(nach.fehler).toEqual({ grund: "Server vorübergehend nicht bereit (Status 503).", status: 503, code: "SPEICHERN_BELEGT" });
    expect(pufferZustandText(nach)).toBe("vorläufig (Server ausgelastet, wird automatisch erneut gesendet)");
    /* Zweiter Versuch: dieselbe Kennung, jetzt angenommen. */
    const ok = await PUF.abarbeiten(sp, "i1", async (v) => { gesendet.push(v.id); return { status: 200, daten: { ok: true } }; },
      { jetzt: () => t0 + 22000 });
    expect(ok.ergebnisse[ev.id].art).toBe("ok");
    expect(gesendet).toEqual([ev.id, ev.id]);
  });

  it("Abbruch nach 20 s ohne Antwort (Status 0) markiert das Ereignis als offline", async () => {
    const sp = PUF.speicherFluechtig();
    const t0 = Date.parse("2026-12-05T06:00:00Z");
    await PUF.erfassen(sp, { art: "start", inhaber: "i1", jetzt: new Date(t0) });
    await PUF.abarbeiten(sp, "i1", async () => { throw new Error("abgebrochen"); }, { jetzt: () => t0 + 20000 });
    const [nach] = await PUF.ereignisseVon(sp, "i1");
    expect(nach.zustand).toBe("wartet");
    expect(nach.offline).toBe(true);
  });
});

describe("Gespeicherte Uhrzeit nach einer Wiederholung", () => {
  const erfasst = new Date("2026-12-05T06:00:00Z");
  const rumpf = (verzugMs, offline = false) => ({ clientEventId: "0b8e3c4a-1d2f-4a3b-8c9d-0e1f2a3b4c5d", erfasstAm: erfasst.toISOString(),
    gesendetAm: new Date(erfasst.getTime() + verzugMs).toISOString(), offline });

  it("innerhalb des Online-Fensters (60 s): Serverzeit des erfolgreichen Versuchs, keine Markierung", () => {
    expect(ONLINE_FENSTER_MS).toBe(60000);
    const eingang = new Date(erfasst.getTime() + 21000);
    const e = stempelEreignis(rumpf(21000), eingang);
    expect(e.offline).toBe(false);
    expect(e.zeitpunkt.toISOString()).toBe(eingang.toISOString());
    expect(e.markierungen).toEqual([]);
  });

  it("nach dem Online-Fenster: Gerätezeit des Drückens, markiert OFFLINE_ERFASST", () => {
    const eingang = new Date(erfasst.getTime() + 90000);
    const e = stempelEreignis(rumpf(90000), eingang);
    expect(e.offline).toBe(true);
    expect(e.zeitpunkt.toISOString()).toBe(erfasst.toISOString());
    expect(e.markierungen).toEqual(["OFFLINE_ERFASST"]);
  });

  it("nach Abbruch (offline markiert) auch früh: Gerätezeit des Drückens", () => {
    const eingang = new Date(erfasst.getTime() + 26000);
    const e = stempelEreignis(rumpf(26000, true), eingang);
    expect(e.zeitpunkt.toISOString()).toBe(erfasst.toISOString());
    expect(e.markierungen).toEqual(["OFFLINE_ERFASST"]);
  });
});
