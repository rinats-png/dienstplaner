/* ==========================================================================
   W136 c′: Stempel bei Last (429, 503 SPEICHERN_BELEGT) im Client — ehrliche Meldung, wachsender Abstand

   Entscheidung W135 (docs/acc45/STEMPELPFAD.md, Variante c′):
   - Wartet ein Stempel, weil der Server ausgelastet war (429 oder 503 SPEICHERN_BELEGT), sagt die Oberfläche das so —
     nicht „offline gespeichert“. Ohne Netz bleibt der bisherige Text.
   - Die Wiederholung kommt mit wachsendem Abstand (nie kürzer als Retry-After, höchstens LAST_WARTEN_MAX_MS, außer
     der Server verlangt mehr) plus 0–20 % Streuung.
   - Kennung und Zeitregel (60 s Online-Fenster, sonst OFFLINE_ERFASST) bleiben unverändert (w135-stempel-503-folgen).

   Aufruf: npx vitest run pruefungen/w136-stempel-last-client.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";
import * as PUF from "../src/stempelpuffer.js";
import { pufferZustandText, mitVorlaeufigen, vorlaeufigText, stempelWarteMeldung } from "../src/stempelvorgang.js";

const BELEGT = { fehler: "Gerade wird sehr viel gespeichert.", text: "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.",
  code: "SPEICHERN_BELEGT" };
const T0 = Date.parse("2026-12-05T06:00:00Z");
const LAST = "vorläufig (Server ausgelastet, wird automatisch erneut gesendet)";
const OFFLINE = "vorläufig (offline gespeichert)";

/** Ein Ereignis n-mal mit derselben Antwort abweisen lassen; gibt die Wartezeiten je Versuch zurück. */
async function abstaende(antwort, n, zufall = () => 0) {
  const sp = PUF.speicherFluechtig();
  const ev = await PUF.erfassen(sp, { art: "start", inhaber: "i1", jetzt: new Date(T0) });
  const aus = [];
  let jetzt = T0;
  for (let i = 0; i < n; i++) {
    await PUF.abarbeiten(sp, "i1", async () => antwort, { jetzt: () => jetzt, zufall });
    const [e] = await PUF.ereignisseVon(sp, "i1");
    expect(e.id).toBe(ev.id);
    aus.push(e.naechsterVersuchAm - jetzt);
    jetzt = e.naechsterVersuchAm;
  }
  return aus;
}

describe("wachsender Abstand bei Last", () => {
  it("503 SPEICHERN_BELEGT mit Retry-After 5 s: 5, 5, 8, 16, 32, 60, 60 s (ohne Streuung)", async () => {
    expect(PUF.LAST_WARTEN_MAX_MS).toBe(60000);
    expect(await abstaende({ status: 503, daten: BELEGT, warteMs: 5000 }, 7))
      .toEqual([5000, 5000, 8000, 16000, 32000, 60000, 60000]);
  });

  it("Streuung 0–20 % obendrauf, nie kürzer als Retry-After", async () => {
    const w = await abstaende({ status: 503, daten: BELEGT, warteMs: 5000 }, 4, () => 1);
    expect(w).toEqual([6000, 6000, 9600, 19200]);
  });

  it("429 der Lastbremse wächst genauso; verlangt der Server mehr als die Obergrenze, gilt seine Angabe", async () => {
    expect(await abstaende({ status: 429, daten: { fehler: "Zu viele Anfragen." }, warteMs: 15000 }, 4)).toEqual([15000, 15000, 15000, 16000]);
    expect(await abstaende({ status: 503, daten: BELEGT, warteMs: 120000 }, 2)).toEqual([120000, 120000]);
  });

  it("ohne Netz (Status 0) unverändert: 2, 4, 8 s … wie bisher", async () => {
    const sp = PUF.speicherFluechtig();
    await PUF.erfassen(sp, { art: "start", inhaber: "i1", jetzt: new Date(T0) });
    const w = [];
    let jetzt = T0;
    for (let i = 0; i < 3; i++) {
      await PUF.abarbeiten(sp, "i1", async () => { throw new Error("kein Netz"); }, { jetzt: () => jetzt });
      const [e] = await PUF.ereignisseVon(sp, "i1");
      w.push(e.naechsterVersuchAm - jetzt); jetzt = e.naechsterVersuchAm;
    }
    expect(w).toEqual([2000, 4000, 8000]);
  });
});

describe("ehrliche Anzeige", () => {
  it("Puffer merkt sich Status und Code; Ergebnis des Laufs nennt beides", async () => {
    const sp = PUF.speicherFluechtig();
    const ev = await PUF.erfassen(sp, { art: "start", inhaber: "i1", jetzt: new Date(T0) });
    const r = await PUF.abarbeiten(sp, "i1", async () => ({ status: 503, daten: BELEGT, warteMs: 5000 }), { jetzt: () => T0 });
    expect(r.ergebnisse[ev.id]).toEqual({ art: "wartet", status: 503, code: "SPEICHERN_BELEGT" });
    const [e] = await PUF.ereignisseVon(sp, "i1");
    expect(e.fehler).toEqual({ grund: "Server vorübergehend nicht bereit (Status 503).", status: 503, code: "SPEICHERN_BELEGT" });
    expect(e.offline).toBe(false);
    expect(pufferZustandText(e)).toBe(LAST);
  });

  it("Pufferliste: Last gegen Netz", () => {
    expect(pufferZustandText({ zustand: "wartet", fehler: { status: 429, code: null } })).toBe(LAST);
    expect(pufferZustandText({ zustand: "wartet", fehler: { status: 503, code: "SPEICHERN_BELEGT" } })).toBe(LAST);
    expect(pufferZustandText({ zustand: "wartet", fehler: { status: 0 } })).toBe(OFFLINE);
    expect(pufferZustandText({ zustand: "wartet", fehler: null })).toBe(OFFLINE);
    /* Ein anderer 503 (etwa BESTAND_UNLESBAR) ist keine Last, aber auch nicht „offline“: Der Server ist erreichbar und nimmt den
       Stempel nicht an (Stabilisierung 15.12.2026, Entscheidung 3; pruefungen/fehlerzustaende-ui-1215.test.js). */
    expect(pufferZustandText({ zustand: "wartet", fehler: { status: 503, code: "BESTAND_UNLESBAR" } }))
      .toBe("vorläufig (Server nimmt den Stempel gerade nicht an, wird automatisch erneut gesendet)");
  });

  it("Stempeluhr: vorläufiger Eintrag trägt den Grund, der Text folgt ihm", () => {
    const evLast = { id: "a", art: "start", zustand: "wartet", erfasstAm: "2026-12-05T05:00:00.000Z", fehler: { status: 503, code: "SPEICHERN_BELEGT" } };
    const evNetz = { id: "b", art: "start", zustand: "wartet", erfasstAm: "2026-12-06T05:00:00.000Z", fehler: { status: 0 } };
    const t = mitVorlaeufigen({}, "p1", [evLast, evNetz]);
    expect(vorlaeufigText(t["p1|2026-12-05"])).toBe(LAST);
    expect(vorlaeufigText(t["p1|2026-12-06"])).toBe(OFFLINE);
    expect(vorlaeufigText({ start: "06:00" })).toBe("");
  });

  it("Meldung nach dem Tippen: bei Last ehrlich, ohne Netz wie bisher", () => {
    expect(stempelWarteMeldung("start", { art: "wartet", status: 503, code: "SPEICHERN_BELEGT" }))
      .toBe("Einstempeln vorläufig — der Server ist gerade ausgelastet. Der Stempel ist auf dem Gerät gespeichert und wird automatisch erneut gesendet.");
    expect(stempelWarteMeldung("ende", { art: "wartet", status: 429 }))
      .toBe("Ausstempeln vorläufig — der Server ist gerade ausgelastet. Der Stempel ist auf dem Gerät gespeichert und wird automatisch erneut gesendet.");
    expect(stempelWarteMeldung("start", { art: "wartet", status: 0 }))
      .toBe("Einstempeln vorläufig (offline gespeichert) — wird gesendet, sobald Netz da ist.");
    expect(stempelWarteMeldung("ende", undefined))
      .toBe("Ausstempeln vorläufig (offline gespeichert) — wird gesendet, sobald Netz da ist.");
  });
});
