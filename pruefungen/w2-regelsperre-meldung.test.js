/* ==========================================================================
   Regelsperre statt „Rolle“ (W1-Livelauf, Befund 5, 2026-12-03)

   Eine Einteilung, die eine sperrende Regel verletzt (etwa Ruhezeit unter 11 Stunden, § 5 ArbZG), weist der Server
   mit 403 ab. Die Antwort hieß „Keine Schreibberechtigung.“, und die Oberfläche zeigte „Diese Änderung ist mit deiner
   Rolle nicht zulässig“ — falsch: Die Rolle darf planen, die Regel lässt diese Einteilung nicht zu.

   Jetzt (Rechte unverändert, weiter 403, nichts gespeichert):
     - Server: stabiler Code REGEL_SPERRE, `fehler` „Eine Regel lässt diese Änderung nicht zu.“, Grund in `text` —
       für die Fachprüfung beim Speichern (schutzdurchsetzung.mjs) und für eine Bestätigung eines sperrenden Befunds
       (rechte.mjs). Die Bereichsgrenze der Schichtverantwortung bleibt eine Berechtigungsfrage (ohne Code).
     - Oberfläche: Lage „regel“ mit eigenem Titel; der Grund des Servers steht darunter. Eine 403 ohne Code (älterer
       Server) bleibt „keinRecht“ mit Begründung (fail-safe, speicher-403-begruendung.test.js).

   Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/w2-regelsperre-meldung.test.js
   ========================================================================== */
import { describe, it, expect, vi, afterEach, afterAll } from "vitest";
import { readFile } from "node:fs/promises";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { fachpruefungUebermittlung, sperreAntwort } from "../server/lib/schutzdurchsetzung.mjs";
import { REGEL_SPERRE_CODE, REGEL_SPERRE_FEHLER } from "../server/lib/regelwerk.mjs";

afterEach(() => { vi.useRealTimers(); });

const RUHEZEIT = (tag) => `Einteilung am ${tag} nicht möglich: Ruhezeit unter 11 Stunden. Sperrende Regeln lassen sich nicht bestätigen.`;

describe("Server: Regelsperre mit eigenem Code und richtiger Ursache", () => {
  it("Code und Text sind stabil", () => {
    expect(REGEL_SPERRE_CODE).toBe("REGEL_SPERRE");
    expect(REGEL_SPERRE_FEHLER).toBe("Eine Regel lässt diese Änderung nicht zu.");
  });

  it("Ruhezeit unter 11 Stunden: Sperre trägt REGEL_SPERRE (Szenario wie qs-b8-zeitbasis)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T09:00:00.000Z"));   // zeit-ok: feste Uhr der Prüfung
    const m = demobestand().mandanten[0];
    const ma = m.personen.filter((x) => x.rolle === "mitarbeiter" && x.status !== "inaktiv" && x.imSchichtdienst !== false)[0];
    const neu = JSON.parse(JSON.stringify(m));
    neu.abweichungen = { ...(neu.abweichungen || {}), [`${ma.id}|2026-11-18`]: "F" };
    expect(fachpruefungUebermittlung(m, neu, "2026-11-15")).toStrictEqual({ sperre: RUHEZEIT("2026-11-18"), code: REGEL_SPERRE_CODE,
      ziel: { personId: ma.id, datum: "2026-11-18" } });   // W9-B7: betroffener Eintrag
  });

  it("Antwortrumpf: Regel → REGEL_SPERRE mit Regeltext; ohne Code (etwa Bereichsgrenze) wie bisher Berechtigung", () => {
    expect(sperreAntwort({ sperre: RUHEZEIT("2026-11-18"), code: REGEL_SPERRE_CODE }))
      .toStrictEqual({ fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: RUHEZEIT("2026-11-18") });
    const bereich = "Diese Änderung wirkt auf Einteilungen außerhalb deines Bereichs. Bitte mit der Planung klären.";
    expect(sperreAntwort({ sperre: bereich })).toStrictEqual({ fehler: "Keine Schreibberechtigung.", text: bereich });
  });
});

describe("Oberfläche: Lage „regel“ statt „keinRecht“", () => {
  const antwort = (status, d) => ({ status, headers: { get: () => null }, json: async () => d });
  async function lageZu(status, d) {
    const SP = await import("../src/speicher.js");
    const vorher = globalThis.fetch;
    globalThis.fetch = async () => antwort(status, d);
    try {
      let lage = null;
      await SP.schreib({ version: 9, mandanten: [] }, { durch: "Test", sofort: true, onFehler: (l) => { lage = l; } });
      return lage;
    } finally { SP.ausstehendVerwerfen(); globalThis.fetch = vorher; }
  }

  it("403 REGEL_SPERRE: Lage „regel“, Text ist der Grund des Servers", async () => {
    const g = RUHEZEIT("2026-11-02");
    const lage = await lageZu(403, { fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: g });
    expect(lage.art).toBe("regel");
    expect(lage.text).toBe(g);
    expect(lage.status).toBe(403);
  });

  it("403 ohne Code bleibt „keinRecht“ (älterer Server, fail-safe)", async () => {
    const lage = await lageZu(403, { fehler: "Keine Schreibberechtigung.", text: RUHEZEIT("2026-11-02") });
    expect(lage.art).toBe("keinRecht");
  });

  it("Render: Titel nennt die Regel, nicht die Rolle; Grund als Text darunter; kein „Noch einmal senden“", async () => {
    const L = await import("../src/ansichten/speicherlage.jsx");
    expect(L.SPEICHERLAGE.regel).toMatchObject({ verwerfen: true });
    expect(L.SPEICHERLAGE.regel.nochmal).toBeUndefined();
    const lage = { art: "regel", text: "Ruhezeit <b>unter</b> 11 Stunden.", status: 403, zeit: "2026-12-03T10:00:00Z" };
    const html = renderToStaticMarkup(h(L.NichtGespeichert, { lage, melde: () => {}, aufGeloest: () => {} }));
    expect(html).toContain("Eine Regel lässt diese Änderung nicht zu");
    expect(html).not.toMatch(/mit deiner Rolle nicht zulässig/);
    expect(html).toContain("Ruhezeit &lt;b&gt;unter&lt;/b&gt; 11 Stunden.");
    expect(html).not.toContain("Noch einmal senden");
  });

  it("§ 34a: nennt den Weg zu den Nachweisen statt „umplanen“ (neuer Betrieb, erste Schichtfolge)", async () => {
    const L = await import("../src/ansichten/speicherlage.jsx");
    const text = "Einteilung am 2026-12-12 nicht möglich: Nachweis nach § 34a GewO für die Bewachungsaufgabe fehlt.";
    const html = renderToStaticMarkup(h(L.NichtGespeichert, { lage: { art: "regel", text }, melde: () => {}, aufGeloest: () => {} }));
    expect(html).toContain("Team → Nachweise");
    expect(html).toContain("Keine Bewachungsaufgabe");
    expect(html).toContain(text.replace("2026-12-12", "12.12.2026"));
    expect(html).not.toContain("Plane die Einteilung so um");
  });
});

/* 12.12.2026: Antrag scheitert am Netz, „erneut senden“ im Blatt gelingt — die Leiste geht mit. Echter Client und echte Aktion. */
const ablage = () => { const m = new Map([["centric:token", "t"]]); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

describe("Leiste „Nicht gespeichert“ nach erneutem Senden", () => {
  afterAll(() => vi.unstubAllGlobals());

  it("verschwindet, sobald der Antrag angenommen ist", async () => {
    let netzWeg = true;
    vi.stubGlobal("sessionStorage", ablage());
    vi.stubGlobal("localStorage", ablage());
    vi.stubGlobal("window", { addEventListener: () => {} });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
    vi.stubGlobal("fetch", async () => {
      if (netzWeg) throw new TypeError("fetch failed");
      return new Response(JSON.stringify({ ok: true, etag: "2" }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const SP = await import("../src/speicher.js");
    const { aktionenPlan } = await import("../src/app/aktionen/plan.js");

    let m = { id: "m1", anfragen: [] }, leiste = null;
    const meldungen = [];
    const mUpd = (f) => { m = f(m); SP.schreib({ mandanten: [m] }, { sofort: true, onFehler: (l) => { leiste = l; },
      onGespeichert: () => { leiste = SP.lageNachSpeichern(leiste); } }); };
    const akt = aktionenPlan({ sitz: { mandant: m, person: { id: "a1" } }, mUpd, melde: (t) => meldungen.push(t), jetzt: () => "2026-12-12" });
    const antrag = { typ: "abwesenheit", art: "urlaub", von: "2027-01-04", bis: "2027-01-05" };

    expect(await akt.stelleAntrag(antrag)).toHaveProperty("fehler");
    expect(leiste && leiste.art).toBe("netz");
    netzWeg = false;
    expect(await akt.stelleAntrag(antrag)).toBe(true);
    expect(meldungen).toContain("Antrag abgesendet.");
    expect(leiste).toBeNull();
    /* Andere Lagen bleiben stehen. */
    expect(SP.lageNachSpeichern({ art: "ausnahmeZurueck" })).toEqual({ art: "ausnahmeZurueck" });
    expect(await readFile(new URL("../src/App.jsx", import.meta.url), "utf8")).toContain("setNichtGespeichert(SP.lageNachSpeichern)");
  });
});
