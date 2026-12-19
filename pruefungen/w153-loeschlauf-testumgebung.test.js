/* ==========================================================================
   W153: Testumgebung der Löschlauf-Oberfläche (e2e/loeschlauf-testumgebung.mjs, e2e/loeschlauf-seed.mjs) — nur lokal und
   synthetisch. Geprüft ohne Browser:
   - Server „an“ öffnet genau CENTRIC_TEILSPEICHERUNG, Server „aus“ keinen Schalter; nichts aus dem Aufrufer (auch nicht
     CENTRIC_KONTOWIEDERHERSTELLUNG), keine Produktion (NODE_ENV development, Ablage in Dateien).
   - Der Seed trägt nur erfundene Daten (example.invalid) und ergibt mit derselben Rechnung wie der Server im Raum
     „gesperrt“ „Nicht ausführbar“ (W149), im Raum „frei“ einen ausführbaren Löschlauf.
   Aufruf: npx vitest run pruefungen/w153-loeschlauf-testumgebung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { loeschlaufServerUmgebung, LOESCHLAUF_SCHALTER } from "../e2e/loeschlauf-testumgebung.mjs";
import { loeschlaufBestand, LL_RAEUME, LL_ZUGAENGE } from "../e2e/loeschlauf-seed.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { loeschlaufVorbereiten } from "../server/lib/loeschlauf.mjs";
import { ABNAHMETAG } from "../e2e/zeitbasis.mjs";

describe("W153 Testumgebung des Löschlaufs", () => {
  it("Schalter: „an“ genau CENTRIC_TEILSPEICHERUNG=true, „aus“ keiner; nichts aus dem Aufrufer", () => {
    const fremd = { PATH: "/bin", CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_DATENSCHUTZLAUF: "an", CENTRIC_LOHN_FREIGABE_PERSON: "true", NODE_ENV: "production" };
    for (const art of ["an", "aus"]) {
      const env = loeschlaufServerUmgebung({ art, daten: "/tmp/x", dist: "/tmp/d", admin: "a", pfeffer: "p", versatz: 0, basis: fremd });
      const schalter = Object.entries(env).filter(([k, v]) => k.startsWith("CENTRIC_") && v === "true").map(([k]) => k);
      expect(schalter).toEqual(art === "an" ? ["CENTRIC_TEILSPEICHERUNG"] : []);
      expect(env.CENTRIC_KONTOWIEDERHERSTELLUNG).toBeUndefined();
      expect(env.CENTRIC_DATENSCHUTZLAUF).toBeUndefined();
      expect(env.NODE_ENV).toBe("development");
      expect(env.CENTRIC_ABLAGE).toBe("dateien");
    }
    expect(LOESCHLAUF_SCHALTER).toEqual({ an: { CENTRIC_TEILSPEICHERUNG: "true" }, aus: {} });
  });
  it("Seed: synthetisch; „gesperrt“ → Nicht ausführbar, „frei“ → ausführbar (dieselbe Rechnung wie der Server)", () => {
    expect(Object.keys(LL_ZUGAENGE)).toEqual(["leitung", "kunde"]);
    for (const [raum, gesperrt] of Object.entries(LL_RAEUME)) {
      const g = loeschlaufBestand(baueLeerenBetrieb, gesperrt);
      expect(JSON.stringify(g)).not.toMatch(/@(?!example\.invalid)[a-z0-9-]+\.[a-z]/i);
      const v = loeschlaufVorbereiten(g, "m-ll", ABNAHMETAG, { vorschau: true }, { roh: g.mandanten[0] });
      expect("nichts" in v || "fehlt" in v || "ungueltig" in v, raum).toBe(false);   // fällig
      expect(v.vorschau, raum).toBe(true);
      expect(v.zahlen.gesperrt > 0, raum).toBe(gesperrt);
      expect(String(v.bericht).startsWith("Nicht ausführbar: "), raum).toBe(gesperrt);
    }
  });
});
