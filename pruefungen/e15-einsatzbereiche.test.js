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
import { EINSATZ_ANDERE, besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { pruefeGestalt } from "../server/lib/gestalt.mjs";
import { raeumen, PLAN_FELDER } from "../server/lib/aufbewahrung.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { version } from "../server/lib/teilweg.mjs";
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
    /* W13 Info: die Schichtverantwortung ab heute; gestern nicht (auch nicht löschen). */
    const gestern = tagePlus(HEUTE, -1);
    expect(einsatzbereicheSchicht({}, { [`sp|${gestern}`]: "e1" }, { ...o, ab: HEUTE }).ok).toBe(false);
    expect(einsatzbereicheSchicht({ [`sp|${gestern}`]: "e1" }, {}, { ...o, ab: HEUTE }).ok).toBe(false);
    expect(einsatzbereicheSchicht({}, { [`sp|${HEUTE}`]: "e1" }, { ...o, ab: HEUTE }).ok).toBe(true);
    expect(einsatzbereicheSchicht({ x: "e2" }, { x: "e2" }, o)).toMatchObject({ ok: true });
    /* W10 H-2: fehlt das Feld, bleibt der gespeicherte Stand — auch mit fremden Einträgen. */
    for (const leer of [undefined, null]) expect(einsatzbereicheSchicht({ [`b1|${T1}`]: "e2" }, leer, o)).toEqual({ ok: true, plan: { [`b1|${T1}`]: "e2" } });
  });
  it("Sicht der Schichtverantwortung: eigene, in die eigene Einheit, eigener Bereich anderswo nur als Marker", () => {
    const w = { [`sp|${T1}`]: "e1", [`b1|${T1}`]: "e2", [`s1|${T1}`]: "e2", [`m0|${T1}`]: "e2" };
    expect(einsatzbereicheSchichtSicht(w, { eigene: "e1", ich: "s1" })).toEqual({ [`sp|${T1}`]: "e1", [`s1|${T1}`]: "e2" });
    expect(einsatzbereicheSchichtSicht(w, { eigene: "e1", ich: "s1", imBereich: (pid) => pid === "m0" }))
      .toEqual({ [`sp|${T1}`]: "e1", [`s1|${T1}`]: "e2", [`m0|${T1}`]: EINSATZ_ANDERE });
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

/* W13 M-1: Die Schichtverantwortung rechnet ihre Einheit aus ihrer eigenen Sicht genauso wie die Planung. */
describe("Sicht der Schichtverantwortung trägt die Bereichsrechnung (W13 M-1, L-1)", () => {
  const svSicht = (b) => bestandFuerRolle(personenAngleichen(b), { rolle: "subplaner", person: "s1", betrieb: 0, einheit: "e1" }).mandanten[0];
  const ids = (m, eid) => (besetzungEinheit(m, eid, T1).F || { personen: [] }).personen.map((p) => p.id).sort();
  it("abgeordnet nach e2 zählt nicht in e1; aus e2 nach e1 gezogen zählt in e1 — wie in der vollen Sicht", () => {
    const b = betrieb({ extra: { abweichungen: { [`m0|${T1}`]: "F", [`b1|${T1}`]: "F", [`s1|${T1}`]: "F" },
      einsatzbereiche: { [`m0|${T1}`]: "e2", [`b1|${T1}`]: "e1" } } });
    const voll = personenAngleichen(b).mandanten[0];
    expect(ids(voll, "e1")).toEqual(["b1", "s1"]);
    expect(ids(svSicht(b), "e1")).toEqual(ids(voll, "e1"));
  });
  it("die fremde Einheit einer abgeordneten Person bleibt verborgen; kein Eintrag fremder Personen in fremden Einheiten", () => {
    const b = betrieb({ extra: { einsatzbereiche: { [`m0|${T1}`]: "e2", [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e2" } } });
    const w = svSicht(b).einsatzbereiche;
    expect(Object.keys(w)).toEqual([`m0|${T1}`]);
    expect(w[`m0|${T1}`]).toBe(EINSATZ_ANDERE);
    expect(JSON.stringify(w)).not.toContain("e2");
  });
  it("Rundweg: die Schichtverantwortung schickt den Marker unverändert zurück — keine Wirkung, kein 403", () => {
    const alt = { [`m0|${T1}`]: "e2" };
    const o = { eigene: "e1", personErlaubt: () => true };
    expect(einsatzbereicheSchicht(alt, { [`m0|${T1}`]: EINSATZ_ANDERE }, o)).toEqual({ ok: true, plan: alt });
    expect(einsatzbereicheSchicht(alt, {}, o).ok).toBe(false);
    expect(einsatzbereicheSchicht(alt, { [`m0|${T1}`]: "e1" }, o).ok).toBe(false);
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
  /* W10 H-2 (E-11): Eine Oberfläche ohne das Feld darf nichts still löschen. Löschen nur ausdrücklich ({} oder Eintrag weg). */
  it("fehlt einsatzbereiche ganz (oder null), bleibt der gespeicherte Stand — alle Schreibrollen", async () => {
    const stand = { [`m0|${T1}`]: "e1", [`b1|${T1}`]: "e2" };
    for (const k of ["PL", "LT", "KU", "SV"]) {
      for (const weg of [(m) => { delete m.einsatzbereiche; }, (m) => { m.einsatzbereiche = null; }]) {
        const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: stand } });
        const r = await U.putMit(token[k], (m) => { weg(m); m.name = "Haus"; });
        expect(r.status, `${k} ${JSON.stringify(r).slice(0, 200)}`).toBe(200);
        expect(JSON.parse(await eb(raum)), k).toEqual(stand);
      }
    }
    /* Ausdrücklich leeren bleibt möglich (Planung). */
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: stand } });
    expect((await U.putMit(token.PL, (m) => { m.einsatzbereiche = {}; })).status).toBe(200);
    expect(await eb(raum)).toBe("{}");
  });
  it("fehlt bedarf an einer Einheit oder fehlen alle Einheiten-Bedarfe, bleibt der gespeicherte Stand", async () => {
    const { raum, token } = await U.neuerRaum();
    const vorher = JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null));
    const r = await U.putMit(token.PL, (m) => { for (const e of m.einheiten) delete e.bedarf; });
    expect(r.status).toBe(200);
    expect(JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null))).toBe(vorher);
  });
  it("Teilweg (kern:einsatzbereiche): setzen wie der Vollweg, null lässt den Stand, SV fremde Einheit 403", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`b1|${T1}`]: "e2" } } });
    const kern = async (k, wert) => {
      const g = await U.anfrage("/api/bestand", { token: token[k] });
      const m = g.bestand.mandanten[0];
      return U.teile(token[k], { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        kern: { einsatzbereiche: { basis: g.teile.versionen["kern:einsatzbereiche"] ?? version(m.einsatzbereiche), wert } } });
    };
    const ok = await kern("PL", { [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e1" });
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e1" });
    const vorher = await eb(raum);
    const nul = await kern("PL", null);
    expect(nul.status, JSON.stringify(nul).slice(0, 200)).not.toBe(500);
    expect(await eb(raum)).toBe(vorher);
    expect((await kern("PL", { [`sp|${T1}`]: "e9" })).status).toBe(422);
    const sv = await kern("SV", { [`sp|${T1}`]: "e2" });
    expect(sv.status, JSON.stringify(sv).slice(0, 200)).toBe(403);
    expect(await eb(raum)).toBe(vorher);
  });
  it("Wiederherstellen: Zuordnungen der Sicherung kommen zurück; eine Sicherung ohne das Feld löscht nichts", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`sp|${T1}`]: "e1" } } });
    const zurueck = async (marke) => {
      const g = await U.anfrage("/api/bestand", { token: token.LT });
      return U.anfrage("/api/wiederherstellen", { methode: "POST", token: token.LT, rumpf: { marke, etag: g.etag } });
    };
    const marke = await U.sicherungAblegen(raum);
    expect((await U.putMit(token.PL, (m) => { m.einsatzbereiche = { [`sp|${T1}`]: "e2" }; })).status).toBe(200);
    const w = await zurueck(marke);
    expect(w.status, JSON.stringify(w).slice(0, 300)).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`sp|${T1}`]: "e1" });
    const alt = await U.sicherungAblegen(raum, (m) => { delete m.einsatzbereiche; for (const e of m.einheiten) delete e.bedarf; });
    const bedarfVorher = JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null));
    const w2 = await zurueck(alt);
    expect(w2.status, JSON.stringify(w2).slice(0, 300)).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`sp|${T1}`]: "e1" });
    expect(JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null))).toBe(bedarfVorher);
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
    /* W13 M-1: m0 (eigener Bereich) ist nach e2 abgeordnet — die SV sieht das als Marker, ohne die Einheit e2. */
    const sv = await sicht("SV");
    expect(sv).toEqual({ [`sp|${T1}`]: "e1", [`m0|${T1}`]: EINSATZ_ANDERE });
    expect(JSON.stringify(sv)).not.toContain("e2");
    for (const k of ["BR", "PL", "LT", "KU"]) expect(await sicht(k), k).toEqual(alle);
  });
});
