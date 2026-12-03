/* ==========================================================================
   E-15 SCHRITT 3 — Tageszuordnung zum Einsatzbereich (`einsatzbereiche`, server/lib/einsatzbereiche.mjs)

   { "Person|Tag": Einheit }: Springer und Aushilfen zählen am Tag in dieser Einheit (engine/bereich.mjs).
   - Form: Schlüssel mit echtem Tag (±2 Jahre), bekannte Person, bekannte Einheit; nur Neues/Geändertes streng.
   - Schreiben: Planung/Leitung/Kundenrolle; Schichtverantwortung nur in die eigene Einheit und nur Personen ihres
     Bereichs oder des Springerpools; Beschäftigte und Betriebsrat ohne Wirkung.
   - Sicht: Beschäftigte die eigenen, Schichtverantwortung die ihrer Einheit (und die eigenen), Betriebsrat wie Plan.
   - Personenbezug: Plandatenfrist im Löschlauf, Selbstauskunft, außerhalb des Entwurfsmodells (P18).

   Aufruf: npx vitest run pruefungen/e15-einsatzbereiche.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { einsatzbereicheFehler, einsatzbereicheSchicht, einsatzbereicheSchichtSicht, einsatzSchluessel } from "../server/lib/einsatzbereiche.mjs";
import { pruefeGestalt } from "../server/lib/gestalt.mjs";
import { raeumen, PLAN_FELDER } from "../server/lib/aufbewahrung.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { umgebung, betrieb } from "./hilfen/e15-raum.mjs";

const HEUTE = heuteBerlin();
const T1 = tagePlus(HEUTE, 1);
const M = (extra) => betrieb({ extra }).mandanten[0];

describe("Form (rein)", () => {
  it("Schlüssel, Person, Einheit, Zeitfenster; Altstand unverändert nie geprüft", () => {
    expect(einsatzSchluessel(`sp|${T1}`)).toEqual({ pid: "sp", tag: T1 });
    expect(einsatzSchluessel("sp|2026-02-30")).toBeNull();
    expect(einsatzbereicheFehler(M({ einsatzbereiche: { [`sp|${T1}`]: "e1", [`b1|${T1}`]: "pool" } }))).toBeNull();
    expect(einsatzbereicheFehler(M({}))).toBeNull();
    for (const [w, text] of [[[], /erwartet/], [{ [`sp|${T1}`]: "e9" }, /Einheit ist unbekannt/], [{ [`xx|${T1}`]: "e1" }, /Person gehört nicht/],
      [{ "sp|2026-2-3": "e1" }, /Form/], [{ "sp|2019-01-01": "e1" }, /zwei Jahre/], [{ [`sp|${T1}`]: null }, /Einheit ist unbekannt/]])
      expect(einsatzbereicheFehler(M({ einsatzbereiche: w })), JSON.stringify(w)).toMatch(text);
    const alt = M({ einsatzbereiche: { "sp|2019-01-01": "e9" } });
    expect(einsatzbereicheFehler(alt, alt)).toBeNull();
    expect(pruefeGestalt({ mandanten: [M({ einsatzbereiche: { [`sp|${T1}`]: "e9" } })] }).feld).toBe("mandanten[0].einsatzbereiche");
  });
  it("Schichtverantwortung: nur eigene Einheit, nur erlaubte Personen, fremde Einträge unberührt", () => {
    const erlaubt = (pid) => pid !== "b1";
    const o = { eigene: "e1", personErlaubt: erlaubt };
    expect(einsatzbereicheSchicht({}, { [`sp|${T1}`]: "e1" }, o)).toMatchObject({ ok: true });
    expect(einsatzbereicheSchicht({ [`sp|${T1}`]: "e1" }, {}, o)).toMatchObject({ ok: true });
    expect(einsatzbereicheSchicht({}, { [`sp|${T1}`]: "e2" }, o).ok).toBe(false);
    expect(einsatzbereicheSchicht({ [`sp|${T1}`]: "e2" }, {}, o).ok).toBe(false);
    expect(einsatzbereicheSchicht({}, { [`b1|${T1}`]: "e1" }, o).ok).toBe(false);
    expect(einsatzbereicheSchicht({ x: "e2" }, { x: "e2" }, o)).toMatchObject({ ok: true });
  });
  it("Sicht der Schichtverantwortung: Einträge der eigenen Einheit und die eigenen", () => {
    const w = { [`sp|${T1}`]: "e1", [`b1|${T1}`]: "e2", [`s1|${T1}`]: "e2", [`m0|${T1}`]: "e2" };
    expect(einsatzbereicheSchichtSicht(w, { eigene: "e1", ich: "s1" })).toEqual({ [`sp|${T1}`]: "e1", [`s1|${T1}`]: "e2" });
    expect(einsatzbereicheSchichtSicht(w, { eigene: null, ich: null })).toEqual({});
  });
  it("Löschlauf: Plandatenfrist wie abweichungen; ohne Feld entsteht keins; Selbstauskunft nennt die eigenen", () => {
    expect(PLAN_FELDER).toContain("einsatzbereiche");
    const m = M({ einsatzbereiche: { "sp|2020-01-01": "e1", [`sp|${T1}`]: "e2" }, aufbewahrung: { plandatenMonate: 24 } });
    const r = raeumen(m, HEUTE);
    expect(r.mandant.einsatzbereiche).toEqual({ [`sp|${T1}`]: "e2" });
    expect(raeumen(M({}), HEUTE).mandant).not.toHaveProperty("einsatzbereiche");
    const a = auskunftBauen(m, m.personen.find((p) => p.id === "sp"), { raum: "r", erstellt: HEUTE, umfang: "selbst" });
    expect(a.einsatzbereiche).toEqual([{ datum: "2020-01-01", einheit: "e1" }, { datum: T1, einheit: "e2" }]);
  });
});

let U;
beforeAll(async () => { U = await umgebung("e15-einsatz"); });
afterAll(async () => { if (U) await U.ende(); });

describe("Handler", { timeout: 180000 }, () => {
  const eb = async (raum) => JSON.stringify((await U.roh(raum)).mandanten[0].einsatzbereiche || {});
  it("Planung, Leitung, Kundenrolle setzen und löschen; ungültig 422 mit Feld, nichts geändert", async () => {
    for (const k of ["PL", "LT", "KU"]) {
      const { raum, token } = await U.neuerRaum();
      const r = await U.putMit(token[k], (m) => { m.einsatzbereiche = { [`sp|${T1}`]: "e2", [`m0|${T1}`]: "e2" }; });
      expect(r.status, `${k} ${JSON.stringify(r).slice(0, 200)}`).toBe(200);
      expect(await eb(raum), k).toBe(JSON.stringify({ [`sp|${T1}`]: "e2", [`m0|${T1}`]: "e2" }));
      const vorher = await eb(raum);
      const f = await U.putMit(token[k], (m) => { m.einsatzbereiche[`sp|${T1}`] = "e9"; });
      expect(f.status, k).toBe(422);
      expect(await eb(raum), k).toBe(vorher);
      const weg = await U.putMit(token[k], (m) => { delete m.einsatzbereiche[`sp|${T1}`]; });
      expect(weg.status, k).toBe(200);
      expect(await eb(raum), k).toBe(JSON.stringify({ [`m0|${T1}`]: "e2" }));
    }
  });
  it("Schichtverantwortung: Springer und eigene Leute in die eigene Einheit — ja; fremde Einheit, fremde Person — nein", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`b1|${T1}`]: "e2" } } });
    const ok = await U.putMit(token.SV, (m) => { m.einsatzbereiche = { ...m.einsatzbereiche, [`sp|${T1}`]: "e1", [`m0|${T1}`]: "e1" }; });
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    /* Der fremde Eintrag (b1 → e2) war unsichtbar und bleibt. */
    expect(JSON.parse(await eb(raum))).toEqual({ [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e1", [`m0|${T1}`]: "e1" });
    const vorher = await eb(raum);
    for (const fn of [(m) => { m.einsatzbereiche[`sp|${T1}`] = "e2"; }, (m) => { m.einsatzbereiche[`b1|${tagePlus(HEUTE, 2)}`] = "e1"; },
      (m) => { m.einsatzbereiche[`p1|${T1}`] = "e1"; }]) {
      const r = await U.putMit(token.SV, fn);
      expect(r.status, JSON.stringify(r).slice(0, 200)).toBe(403);
      expect(await eb(raum)).toBe(vorher);
    }
    const weg = await U.putMit(token.SV, (m) => { delete m.einsatzbereiche[`sp|${T1}`]; });
    expect(weg.status).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`b1|${T1}`]: "e2", [`m0|${T1}`]: "e1" });
  });
  it("Beschäftigte und Betriebsrat: keine Wirkung", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`m0|${T1}`]: "e2" } } });
    const vorher = await eb(raum);
    for (const k of ["MA", "BR"]) {
      const r = await U.putMit(token[k], (m) => { m.einsatzbereiche = { [`m0|${T1}`]: "e1", [`sp|${T1}`]: "e1" }; });
      expect(r.status, k).not.toBe(422);
      expect(await eb(raum), k).toBe(vorher);
    }
  });
  it("Sicht: Beschäftigte die eigenen, Schichtverantwortung die ihrer Einheit, Betriebsrat und Planung alle", async () => {
    const alle = { [`m0|${T1}`]: "e2", [`sp|${T1}`]: "e1", [`b1|${T1}`]: "e2" };
    const { token } = await U.neuerRaum({ extra: { einsatzbereiche: alle } });
    const sicht = async (k) => (await U.anfrage("/api/bestand", { token: token[k] })).bestand.mandanten[0].einsatzbereiche;
    expect(await sicht("MA")).toEqual({ [`m0|${T1}`]: "e2" });
    expect(await sicht("SV")).toEqual({ [`sp|${T1}`]: "e1" });
    for (const k of ["BR", "PL", "LT", "KU"]) expect(await sicht(k), k).toEqual(alle);
  });
});
