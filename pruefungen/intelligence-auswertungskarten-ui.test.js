/* ==========================================================================
   Auswertungskarten der Leitung (nur lesend bzw. probeweise): Vorgaben-Probelauf, Leitstand-Hinweise,
   Einsatzauswertung.
   Dunkel: ohne Kennzeichen des Servers (GET /api/bestand) bleibt die Oberfläche unverändert. Rechte liegen bei den Wegen
   (intelligence-vorgaben-probelauf.test.js). Hier: Rendern, Rolle, Kennzeichen, Client. Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { umgebung, stab } from "./hilfen/auswertung-raum.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import { auswertungSchalterSetzen, auswertungAn } from "../src/lib/auswertung-schalter.js";
import { VorgabenProbelauf } from "../src/komponenten/vorgaben-probelauf.jsx";
import { LeitstandHinweise, NICHT_BEWERTET } from "../src/komponenten/leitstand-hinweise.jsx";
import { EinsatzAuswertungKarte } from "../src/komponenten/einsatz-auswertung.jsx";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { vorgabenProbelauf, leitstandHinweise, einsatzAuswertung } from "../src/speicher.js";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const sitz = (rolle = "leitung") => ({ person: { id: "l1", rolle }, mandant: { personen: [], vorgaben: [{ id: "vg-1", name: "Ruhiges Wochenende" }] } });
const zeig = (C, props) => renderToStaticMarkup(h(C, props));

afterEach(() => { auswertungSchalterSetzen(null); vi.unstubAllGlobals(); });

describe("Kennzeichen des Servers", () => {
  it("nur genau true schaltet ein; fehlt die Angabe, ist alles aus", () => {
    auswertungSchalterSetzen({ vorgabenProbelauf: "true" });
    expect(auswertungAn("vorgabenProbelauf")).toBe(false);
    auswertungSchalterSetzen({ vorgabenProbelauf: true });
    expect(auswertungAn("vorgabenProbelauf")).toBe(true);
    auswertungSchalterSetzen({});
    expect(auswertungAn("vorgabenProbelauf")).toBe(false);
  });

  it("der Client übernimmt die Antwort von GET /api/bestand", () => {
    expect(lies("../src/speicher.js")).toContain("auswertungSchalterSetzen(daten);");
  });
});

describe("Karte Probelauf", () => {
  it("Schalter aus: nichts; an: nur Leitung und nur mit Vorgaben", () => {
    expect(zeig(VorgabenProbelauf, { sitz: sitz() })).toBe("");
    auswertungSchalterSetzen({ vorgabenProbelauf: true });
    expect(zeig(VorgabenProbelauf, { sitz: sitz("planer") })).toBe("");
    expect(zeig(VorgabenProbelauf, { sitz: { ...sitz(), mandant: { vorgaben: [] } } })).toBe("");
    const html = zeig(VorgabenProbelauf, { sitz: sitz() });
    expect(html).toContain("data-vorgaben-probelauf");
    expect(html).toContain("Ruhiges Wochenende");
    expect(html).not.toContain("style=\"margin");
  });

  it("Ergebnis: Zählwerte und Tage, unvollständig wird genannt; ohne Wirkung ein Satz", () => {
    auswertungSchalterSetzen({ vorgabenProbelauf: true });
    const start = { ok: true, vorgabeId: "vg-1", ym: "2026-12", wirktImPlan: true, geprueft: 40, mitBefund: 2, offen: 1, vollstaendig: false, tage: ["2026-12-05"] };
    const html = zeig(VorgabenProbelauf, { sitz: sitz(), start });
    expect(html).toContain("40 Einteilungen geprüft, 2 mit Befund.");
    expect(html).toContain("Nicht vollständig geprüft");
    expect(html).toContain("Betroffene Tage");
    expect(zeig(VorgabenProbelauf, { sitz: sitz(), start: { ...start, wirktImPlan: false } })).toContain("wirkt derzeit nicht im Plan");
  });

  it("Client: POST mit Vorgabe und Monat, Fehlercode wird weitergereicht", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (u, o) => { aufrufe.push([u, o]); return { ok: false, status: 422, json: async () => ({ code: "aufwand", fehler: "aufwand" }) }; });
    await expect(vorgabenProbelauf({ id: "vg-1", ym: "2026-12" })).rejects.toMatchObject({ status: 422, code: "aufwand" });
    expect(aufrufe[0][0]).toBe("/api/vorgaben-probelauf");
    expect(aufrufe[0][1].method).toBe("POST");
    expect(JSON.parse(aufrufe[0][1].body)).toEqual({ id: "vg-1", ym: "2026-12" });
  });
});

describe("Karte Leitstand-Hinweise", () => {
  it("Schalter aus: nichts; an: Leitung, Planung ohne Wochenbriefing", () => {
    expect(zeig(LeitstandHinweise, { sitz: sitz() })).toBe("");
    auswertungSchalterSetzen({ leitstandHinweise: true });
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(zeig(LeitstandHinweise, { sitz: sitz(r) }), r).toBe("");
    const planung = zeig(LeitstandHinweise, { sitz: sitz("planer") });
    expect(planung).toContain("Frühwarnungen");
    expect(planung).toContain("Abschluss-Prüfliste");
    expect(planung).not.toContain("Wochenbriefing");
    const html = zeig(LeitstandHinweise, { sitz: sitz() });
    expect(html).toContain("data-leitstand-hinweise");
    expect(html).toContain("Wochenbriefing");
    expect(lies("../src/ansichten/lagebild.jsx")).toContain("<LeitstandHinweise sitz={sitz} />");
  });

  it("Sätze des Servers, leeres Ergebnis und Nichtbewertetes werden gezeigt", () => {
    auswertungSchalterSetzen({ leitstandHinweise: true });
    const html = zeig(LeitstandHinweise, { sitz: sitz(), start: { art: "fruehwarnungen", von: "2026-12-12", bis: "2027-01-02",
      ereignisse: [{ id: "u|1", satz: "Nacht am 13.12.2026: 1 Person fehlt." }], abgeschnitten: false, nichtBewertet: ["ueberstundengrenze"] } });
    expect(html).toContain("Nacht am 13.12.2026: 1 Person fehlt.");
    expect(html).toContain("Nicht bewertet: Überstundengrenze.");
    expect(zeig(LeitstandHinweise, { sitz: sitz(), start: { art: "abschluss", ym: "2026-11", punkte: [], nichtBewertet: [] } })).toContain("Keine Hinweise.");
  });

  it("jede nicht bewertete Größe des Servers hat einen Text", () => {
    const quelle = lies("../server/lib/leitstand-hinweise.mjs");
    const namen = [...quelle.matchAll(/nichtBewertet: \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]));
    expect(namen.length).toBeGreaterThanOrEqual(4);
    for (const n of namen) expect(NICHT_BEWERTET[n], n).toBeTruthy();
  });

  it("Client: POST mit Art, Monat nur wenn angegeben", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (u, o) => { aufrufe.push([u, o]); return { ok: true, status: 200, json: async () => ({ ok: true }) }; });
    await leitstandHinweise({ art: "briefing" });
    await leitstandHinweise({ art: "abschluss", ym: "2026-11" });
    expect(aufrufe.map((a) => a[0])).toEqual(["/api/leitstand-hinweise", "/api/leitstand-hinweise"]);
    expect(aufrufe.map((a) => JSON.parse(a[1].body))).toEqual([{ art: "briefing" }, { art: "abschluss", ym: "2026-11" }]);
  });
});

describe("Karte Einsatzauswertung", () => {
  const props = () => ({ sitz: sitz(), personId: "p_2", ym: "2026-11" });
  /* Echte Rechnung des Servers auf synthetischem Stand: die Karte liest dieselben Felder. */
  const stand = () => einsatzUebersicht({ einstellungen: {}, erfassung: {}, einstempeln: {
    "p_2|2026-11-10": { start: "07:00", ende: "19:30", startAm: "2026-11-10T06:00:00.000Z", endeAm: "2026-11-10T18:30:00.000Z", pause: 30 } } },
  { id: "p_2" }, "2026-11");

  it("Schalter aus: nichts; an: nur die Leitung, ohne Abruf vor dem Knopf", () => {
    expect(zeig(EinsatzAuswertungKarte, props())).toBe("");
    auswertungSchalterSetzen({ einsatzAuswertung: true });
    expect(zeig(EinsatzAuswertungKarte, { ...props(), sitz: sitz("planer") })).toBe("");
    const api = { einsatzAuswertung: vi.fn() };
    const html = zeig(EinsatzAuswertungKarte, { ...props(), api });
    expect(html).toContain("data-einsatz-auswertung");
    expect(html).toContain("Jeder Abruf wird protokolliert.");
    expect(api.einsatzAuswertung).not.toHaveBeenCalled();
    expect(lies("../src/ansichten/personalakte.jsx")).toContain("<EinsatzAuswertungKarte sitz={sitz} personId={p.id} ym={ym} />");
  });

  it("zeigt Einsätze der Serverrechnung; fremde Person oder anderer Monat wird nicht gezeigt", () => {
    auswertungSchalterSetzen({ einsatzAuswertung: true });
    const d = stand();
    const html = zeig(EinsatzAuswertungKarte, { ...props(), start: d });
    expect(html).toMatch(/data-einsatz="2026-11-10"/);
    expect(html).toContain("noch nicht bestätigt");
    expect(html).toContain("12 h (Pause 30 min)");
    expect(zeig(EinsatzAuswertungKarte, { ...props(), start: { ...d, person: "p_9" } })).not.toContain("data-einsatz=");
    expect(zeig(EinsatzAuswertungKarte, { ...props(), ym: "2026-12", start: d })).not.toContain("data-einsatz=");
  });

  it("Client: GET mit Person und Monat, ohne Rumpf", async () => {
    const aufrufe = [];
    vi.stubGlobal("fetch", async (u, o) => { aufrufe.push([u, o]); return { ok: false, status: 403, json: async () => ({ fehler: "Keine Berechtigung." }) }; });
    await expect(einsatzAuswertung({ person: "p_2", monat: "2026-11" })).rejects.toMatchObject({ status: 403, message: "Keine Berechtigung." });
    expect(aufrufe[0][0]).toBe("/api/einsatzauswertung?person=p_2&monat=2026-11");
    expect(aufrufe[0][1].method).toBeUndefined();
    expect(aufrufe[0][1].body).toBeUndefined();
  });
});

describe("GET /api/bestand meldet die Kennzeichen (echter Handler)", () => {
  const SCHALTER = ["CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_LEITSTAND_HINWEISE", "CENTRIC_EINSATZ_AUSWERTUNG"];
  const KENNZEICHEN = ["vorgabenProbelauf", "leitstandHinweise", "einsatzAuswertung"];
  let U, r, daten;
  beforeAll(async () => {
    U = await umgebung();
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
    g.mandanten[0] = { ...g.mandanten[0], id: "m1", status: "aktiv", personen: stab(g.mandanten[0].einheiten[0].id),
      einstellungen: { ...(g.mandanten[0].einstellungen || {}), ...einsatzOptInEinstellungen() } };
    r = await U.raum("auswertungskarten", g);
  }, 180000);
  afterAll(async () => { for (const s of SCHALTER) delete process.env[s]; await U?.aufraeumen(); });
  const lesen = async (wer) => {
    const a = await daten(new Request("http://127.0.0.1:3000/api/bestand", { headers: { host: "127.0.0.1:3000", authorization: `Bearer ${r.t[wer]}` } }), {});
    expect(a.status, wer).toBe(200);
    const d = await a.json();
    return KENNZEICHEN.filter((k) => k in d);
  };

  it("Schalter aus: kein Kennzeichen, auch nicht für die Leitung", async () => {
    for (const s of SCHALTER) delete process.env[s];
    expect(await lesen("LT")).toEqual([]);
  });
  it("Schalter an: die Leitung alle, die Planung nur die Hinweise, nie die Demo", async () => {
    for (const s of SCHALTER) process.env[s] = "true";
    expect(await lesen("LT")).toEqual(KENNZEICHEN);
    expect(await lesen("PL")).toEqual(["leitstandHinweise"]);
    for (const wer of ["SV", "MA", "BR", "DLT"]) expect(await lesen(wer), wer).toEqual([]);
  });
});
