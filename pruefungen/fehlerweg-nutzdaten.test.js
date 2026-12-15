/* ==========================================================================
   I13 (RG) — Der Fehlerweg und protokoll() tragen keine Nutzdaten

   Ein Fehler beim Lesen einer gespeicherten Datei (JSON.parse) nennt in seiner Meldung einen Ausschnitt des Inhalts
   (`Unexpected token 'x', "…Ausschnitt…" is not valid JSON`). bestand.mjs hängt diese Meldung an BESTAND_UNLESBAR; die Route
   schreibt sie in die Spur (protokoll) und in die Konsole, server.mjs gibt bei jedem unerwarteten Fehler den Stack aus.
   Hier: ein Monatsstand mit Personendaten und einem Syntaxfehler. Weder Antwort noch Spur noch Konsole nennen die Daten.
   Nur synthetische Daten, eigene temporäre Ablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { aufbauen } from "./hilfen/szenario.mjs";

const LIMIT = 60000;
const RAUM = "r-rg-i13";
/* Bei einem Wert ohne Anführungszeichen nennt V8 den Inhalt (bis etwa 40 Zeichen) in der Meldung. */
const GEHEIM = "Zzmarke";
let Z, nr = 0, ablage;

const person = (id, rolle) => ({ id, vorname: "V", nachname: `${GEHEIM}-${id}`, rolle, status: "aktiv", bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] });
const betrieb = () => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  personen: [person("al", "leitung"), person("am", "mitarbeiter")], abweichungen: { "am|2026-10-05": "F" }, nachrichten: [], notrufe: [], anfragen: [] });

beforeAll(async () => {
  Z = await aufbauen("rg-i13");
  ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
  const e = await Z.B.bestandSchreiben(Z.laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
}, LIMIT);
afterAll(async () => { vi.restoreAllMocks(); await Z.abbauen(); });

async function leitung() {
  const code = `RGIN-${String(++nr).padStart(4, "0")}-CODE`;
  await Z.K.kontoSchreiben(Z.laden(), ablage(code), { name: "leitung", bestand: RAUM, rolle: "leitung", person: "al", betrieb: 0, mandantId: "m1" });
  const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.daten.token).toBeTruthy();
  return a.daten.token;
}

describe("unlesbarer Monatsstand mit Personendaten", () => {
  it("Antwort, Konsole und Spur nennen keinen Ausschnitt der Daten, wohl aber Art und Ort des Fehlers", async () => {
    const t = await leitung();
    const { scherbenSchluessel } = await import("../server/lib/scherben.mjs");
    const [schluessel] = (await Z.laden().list({ prefix: `scherbe:${RAUM}:` })).blobs.map((b) => b.key);
    expect(schluessel, "Scherbe vorhanden").toBeTruthy();
    expect(typeof scherbenSchluessel).toBe("function");
    /* Als Text abgelegt, aber kein gültiges JSON: das Lesen als JSON nennt einen Ausschnitt in der Meldung. */
    await Z.laden().set(schluessel, `{"vorname":"V","nachname":${GEHEIM} Meier}`);
    const aus = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    /* Wie server.mjs beim Start: die Konsole gibt nur noch Bereinigtes aus (die Mocks sehen es). */
    (await import("../server/lib/fehlertext.mjs")).konsoleBereinigen(console);
    try {
      const r = await Z.bearer(Z.daten, "/api/vollausgabe", t);
      expect(r.status, JSON.stringify(r.daten)).toBe(503);
      expect(JSON.stringify(r.daten)).not.toContain(GEHEIM);
      const konsole = JSON.stringify([...aus.mock.calls, ...warn.mock.calls]);
      expect(konsole, "es wurde etwas zum Fehler ausgegeben").toContain("nicht lesbar");
      expect(konsole, "Konsole").not.toContain(GEHEIM);
      const spur = await (await import("../server/lib/schutz.mjs")).spurLesen(1);
      const fehler = spur.filter((z) => z.art === "fehler");
      expect(fehler.length, "Spur: Fehlerzeile").toBeGreaterThan(0);
      expect(JSON.stringify(spur), "Spur").not.toContain(GEHEIM);
    } finally { aus.mockRestore(); warn.mockRestore(); }
  }, LIMIT);
});

describe("die Bereinigung selbst", () => {
  it("server.mjs bereinigt die Konsole beim Start, vor dem ersten Handler", async () => {
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/import \{ konsoleBereinigen \} from "\.\/server\/lib\/fehlertext\.mjs"/);
    const i = q.indexOf("\nkonsoleBereinigen();");
    expect(i, "Aufruf vorhanden").toBeGreaterThan(0);
    expect(i, "vor dem Pfeffer-Start und den Handlern").toBeLessThan(q.indexOf("pfefferStartFehler()"));
  });
  it("die Konsole bleibt für andere Werte unverändert, die Bereinigung ist einmalig", async () => {
    const { konsoleBereinigen } = await import("../server/lib/fehlertext.mjs");
    const aus = [];
    const k = { error: (...a) => aus.push(a), warn: (...a) => aus.push(a) };
    konsoleBereinigen(k); konsoleBereinigen(k);
    const obj = { a: 1 };
    k.error("Frage: \"x\" is not valid JSON", obj, 3);
    expect(aus).toHaveLength(1);
    expect(aus[0][1]).toBe(obj);
    expect(aus[0][2]).toBe(3);
    expect(aus[0][0]).not.toContain('"x"');
  });
  it("fehlerBereinigen entfernt den Inhaltsausschnitt von JSON-Fehlern, nicht die Art des Fehlers", async () => {
    const { fehlerBereinigen } = await import("../server/lib/fehlertext.mjs");
    let meldung = "";
    try { JSON.parse(`{"n":${GEHEIM} Meier}`); } catch (e) { meldung = e.message; }
    expect(meldung, "Annahme: V8 nennt einen Ausschnitt").toContain(GEHEIM);
    const rein = fehlerBereinigen(`Bestand r: Monat nicht lesbar (${meldung})`);
    expect(rein).not.toContain(GEHEIM);
    expect(rein).toContain("Bestand r: Monat nicht lesbar");
    expect(fehlerBereinigen(new SyntaxError(meldung))).not.toContain(GEHEIM);
    const stapel = new SyntaxError(meldung).stack;
    expect(fehlerBereinigen(stapel)).not.toContain(GEHEIM);
    expect(fehlerBereinigen("ENOENT: Datei fehlt")).toBe("ENOENT: Datei fehlt");
    expect(fehlerBereinigen(undefined)).toBe("undefined");
  });
});
