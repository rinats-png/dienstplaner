/* ==========================================================================
   W-B07 (AUD-04 / AUD-05): Gezielte Verhaltensprüfungen für PB-41, 22.01,
   PB-28, 24.01, 24.03, PB-32, PB-29, 23.01 und 21.02.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

globalThis.React = React;
const WURZEL = path.join(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("W-B07 Quell- und Oberflächenprüfungen", () => {
  it("PB-28: selbstplanung.jsx nutzt zweispaltig für 390px-Umbruch", () => {
    const q = lies("src/ansichten/selbstplanung.jsx");
    expect(q).toContain('className="zweispaltig" style={{ display: "grid", gridTemplateColumns: "minmax(240px,300px) minmax(0,1fr)"');
  });

  it("24.01: antraegegeteilt.jsx prüft und zeigt einheitAm(p, a.von) statt heute()", () => {
    const q = lies("src/ansichten/antraegegeteilt.jsx");
    expect(q).toContain("einheitAm(p, a.von)");
    expect(q).not.toContain("einheitAm(p, d0)");
    expect(q).not.toContain("einheitAm(p, heute())");
  });

  it("24.03: UrlaubsanspruchKarte prüft sitz.zugangRolle und sitz.rolle === \"betreiber\" fail-closed neben sitz.person.rolle", async () => {
    const { UrlaubsanspruchKarte } = await import("../src/ansichten/urlaubsanspruch.jsx");
    const m = { id: "m1", einstellungen: { urlaubsanspruch: 30 }, einheiten: [{ id: "e1", name: "E1" }] };
    const p = { id: "p1", vorname: "Ada", nachname: "Test", eintritt: "2020-01-01", urlaubsanspruch: 30 };
    expect(renderToStaticMarkup(h(UrlaubsanspruchKarte, {
      sitz: { rolle: "kunde", zugangRolle: "planer", person: { id: "l1", rolle: "leitung" } }, m, p, akt: {}, jahr: 2026,
    }))).toBe("");
    expect(renderToStaticMarkup(h(UrlaubsanspruchKarte, {
      sitz: { rolle: "betreiber", person: { id: "l1", rolle: "leitung" } }, m, p, akt: {}, jahr: 2026,
    }))).toBe("");
    expect(renderToStaticMarkup(h(UrlaubsanspruchKarte, {
      sitz: { rolle: "kunde", zugangRolle: "leitung", person: { id: "l1", rolle: "leitung" } }, m, p, akt: {}, jahr: 2026,
    }))).toContain("data-urlaubsanspruch");
  });

  it("PB-32: planeFreischicht verhindert Dubletten, prüft Beschäftigung/Abwesenheit/Monatsabschluss; setzeZuschlag weist negative/NaN Prozentwerte ab", async () => {
    const { aktionenAssistenz } = await import("../src/app/aktionen/assistenz.js");
    const m0 = { id: "m1", personen: [{ id: "p1", eintritt: "2020-01-01" }, { id: "pEx", eintritt: "2020-01-01", austritt: "2026-12-01" }],
      abwesenheiten: [{ id: "k1", personId: "p1", art: "krank", von: "2026-12-12", bis: "2026-12-14" }],
      monatsabschluss: { "2026-11": { abgeschlossen: true } },
      zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }] };
    let zustand = m0;
    const melde = vi.fn();
    const mUpd = (fn) => { zustand = fn(zustand); };
    const akt = aktionenAssistenz({ mUpd, melde, sitz: { person: { vorname: "Ada", nachname: "Test" } }, setAusgl: () => {}, k: {} });

    akt.planeFreischicht("p1", "2026-11-10");
    expect(zustand.abwesenheiten).toHaveLength(1);
    expect(melde).toHaveBeenLastCalledWith("Dieser Monat ist abgeschlossen. Es wurde keine Freischicht eingetragen.");

    akt.planeFreischicht("pEx", "2026-12-10");
    expect(zustand.abwesenheiten).toHaveLength(1);
    expect(melde).toHaveBeenLastCalledWith("Die Person ist an diesem Tag nicht beschäftigt. Es wurde keine Freischicht eingetragen.");

    akt.planeFreischicht("p1", "2026-12-13");
    expect(zustand.abwesenheiten).toHaveLength(1);
    expect(melde).toHaveBeenLastCalledWith("Für diesen Tag ist bereits eine Abwesenheit eingetragen.");

    akt.planeFreischicht("p1", "2026-12-10");
    akt.planeFreischicht("p1", "2026-12-10");
    expect(zustand.abwesenheiten).toHaveLength(2);
    expect(melde).toHaveBeenLastCalledWith("Für diesen Tag ist bereits eine Freischicht eingetragen.");

    akt.setzeZuschlag("z1", "prozent", -10);
    akt.setzeZuschlag("z1", "prozent", Number.NaN);
    expect(zustand.zuschlaege[0].prozent).toBe(25);
    akt.setzeZuschlag("z1", "prozent", 0);
    expect(zustand.zuschlaege[0].prozent).toBe(0);
    akt.setzeZuschlag("z1", "prozent", null);
    expect(zustand.zuschlaege[0].prozent).toBeNull();
  });

  it("23.01: Lagebild zeigt Crystal-1.5-Leerzustand bei 0 Dienstarten", async () => {
    const { Lagebild } = await import("../src/ansichten/lagebild.jsx");
    const m = {
      id: "m1", name: "Test", dienstarten: [], einheiten: [{ id: "e1", name: "Station A" }],
      personen: [{ id: "l1", vorname: "Ada", nachname: "Test", rolle: "leitung", bereich: "e1", status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstellungen: {}, zyklus: { tage: [] }, anker: "2026-01-05",
    };
    const html = renderToStaticMarkup(h(Lagebild, {
      sitz: { rolle: "leitung", mandant: m, person: m.personen[0] },
      oeffneTag: () => {}, akt: { oeffneKrankmeldung: () => {}, oeffneSchnellbesetzung: () => {} },
    }));
    expect(html).toContain("Noch keine Dienstarten");
    expect(html).not.toContain('class="schichtreihe"');
  });

  it("21.02: offeneschichten.jsx nutzt React-State statt document.getElementById('as-hinweis')", () => {
    const q = lies("src/ansichten/offeneschichten.jsx");
    expect(q).not.toContain("getElementById");
    expect(q).not.toContain('id="as-hinweis"');
    expect(q).toContain("useState(\"\")");
  });

  it("22.01: EinsatzangeboteKarte wartet auf beantworteEinsatz und zeigt Fehler über role=alert", () => {
    const q = lies("src/ansichten/automatisierung/EinsatzangeboteKarte.jsx");
    expect(q).toContain("await akt.beantworteEinsatz(id, ja)");
    expect(q).toContain('role="alert"');
    expect(q).not.toContain("Zusage wird live gegen Ruhezeit und Planstatus geprüft …");
  });

  it("PB-41: kalenderDaten meldet Fehler auch bei nicht-JSON-Antwort und kalender-umstellung.jsx hat aktuellen Kommentar", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response("kaputt", { status: 502 }));
    try {
      const { kalenderDaten } = await import("../src/speicher.js");
      await expect(kalenderDaten("g", "n", "b", [])).rejects.toThrow("Die Termine konnten nicht übertragen werden.");
    } finally { globalThis.fetch = origFetch; }
    const ku = lies("src/komponenten/kalender-umstellung.jsx");
    expect(ku).toContain("25.12.2026");
    expect(ku).not.toContain("01.02.2027");
  });
});

describe("W-B07 Server: PB-41 Bremse & PB-29 Version/CAS", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, zustand, laden, daten, kalender, mitbestimmung, schutz, B, G, sitzungAnlegen, kontoSchreiben, ablageSchluessel;
  let nr = 0;

  const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const headers = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.97.0.${nr}` };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode, headers, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: res.status, headers: res.headers, text, ...json };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-b07-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    schutz = await import("../server/lib/schutz.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    kalender = (await import("../server/funktionen/kalender.mjs")).default;
    mitbestimmung = (await import("../server/funktionen/mitbestimmung.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  }, 60000);

  afterAll(async () => {
    delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
    delete process.env.CENTRIC_ZUSTAND;
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
  });

  it("PB-41: bremse('schreiben') drosselt POST /kalender/einrichten mit 429", async () => {
    const raum = "b07kal";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{
      id: "m1", name: "Haus", status: "aktiv", einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [{ id: "p1", vorname: "Ada", nachname: "Test", rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: {}, anfragen: [], nachrichten: [],
    }] }, { durch: "Pruefung" });
    await kontoSchreiben(laden(), ablageSchluessel("B07K-0001-AAAA"), {
      name: "p1", bestand: raum, rolle: "mitarbeiter", person: "p1", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: "B07K-0001-AAAA" } });
    expect(login.token).toBeTruthy();

    const alt = schutz.GRENZEN.schreiben;
    schutz.GRENZEN.schreiben = { ...alt, versuche: 1 };
    try {
      const r1 = await anfrage(kalender, "/kalender/einrichten", { token: login.token, rumpf: {} });
      const r2 = await anfrage(kalender, "/kalender/einrichten", { token: login.token, rumpf: {} });
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(429);
    } finally { schutz.GRENZEN.schreiben = alt; }
  });

  it("PB-29: /api/mitbestimmung liefert ETag/version und weist veraltete erwarteteVersion mit 409 ab", async () => {
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    const raum = "b07mb";
    await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen({
      version: 9, mandanten: [{ id: "m1", name: "Haus", status: "aktiv", einheiten: [{ id: "e1" }],
        personen: [{ id: "l1", vorname: "Ada", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv" }],
        dienstarten: [], abweichungen: {}, abwesenheiten: [], anfragen: [] }],
    })), { durch: "Pruefung" });
    const tok = (await sitzungAnlegen({
      bestand: raum, name: "V leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: "ALLE",
    }, 3600 * 1000)).token;

    const g0 = await anfrage(mitbestimmung, "/api/mitbestimmung", { methode: "GET", token: tok });
    expect(g0.status).toBe(200);
    expect(g0.version).toBe(0);
    expect(g0.headers.get("etag")).toBe('"mb-0"');

    const p1 = await anfrage(mitbestimmung, "/api/mitbestimmung", { token: tok, rumpf: {
      aktion: "anlegen", gegenstand: "regelwerk", titel: "Testregel", geltungsbereich: "ALLE", snapshot: { v: 1 }, erwarteteVersion: 0,
    } });
    expect(p1.status, p1.text).toBe(200);
    expect(p1.version).toBe(1);
    expect(p1.headers.get("etag")).toBe('"mb-1"');

    const konflikt = await anfrage(mitbestimmung, "/api/mitbestimmung", { token: tok, rumpf: {
      aktion: "anlegen", gegenstand: "regelwerk", titel: "Veraltet", geltungsbereich: "ALLE", snapshot: { v: 2 }, erwarteteVersion: 0,
    } });
    expect(konflikt.status).toBe(409);
    expect(konflikt.code).toBe("VERSION_KONFLIKT");
    expect(konflikt.version).toBe(1);
  });
});
