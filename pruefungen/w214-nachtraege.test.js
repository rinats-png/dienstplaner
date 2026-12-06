/* ==========================================================================
   W214 Nachträge zum Opus-Review (N-09, Art der Vertretung; „Integrieren: ja“, G1 bis G4).
   G1 Sicht der Herkunft: Bei Schalter an gehen geaendertAm und geaendertVon (Kennung der Leitung) an ALLE Betriebsrollen — wie bei
      jugendschutz (W209). Gewählt wird das Festschreiben per Test statt Entfernen: die Kennung ist eine Personenkennung des eigenen Betriebs,
      keine Daten Dritter; die Karte zeigt Name nur der Leitung. Ändert sich das, fällt dieser Test.
   G2 Teilweg (POST /api/bestand/teile, CENTRIC_TEILSPEICHERUNG=true): die Leitung setzt (200, genau eine Zeile), die Planung ohne Wirkung;
      das Kennzeichen sichtVertretungArt wird nie gespeichert.
   G3 Wiederherstellung bei Schalter aus setzt den Wert zurück und hinterlässt genau eine Zeile „vertretung-art“.
   G4 Wächter: Quelltexte mit Normzitat laufen nie durch vertretungText (Normzitate bleiben je Art ungeprüft).
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { aufbauen } from "./hilfen/szenario.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { markeNeu } from "../server/lib/sicherungen.mjs";

const LIMIT = 180000;
const kopie = (x) => JSON.parse(JSON.stringify(x));
let Z;
beforeAll(async () => { process.env.CENTRIC_VERTRETUNG_ART = "true"; process.env.CENTRIC_TEILSPEICHERUNG = "true"; Z = await aufbauen("w214nach"); }, LIMIT);
afterAll(async () => { delete process.env.CENTRIC_VERTRETUNG_ART; delete process.env.CENTRIC_TEILSPEICHERUNG; await Z.abbauen(); });

const spurZeilen = async () => {
  const s = Z.ablageSpur();
  const { blobs } = await s.list({});
  const aus = [];
  for (const b of blobs) {
    const z = await s.get(b.key, { type: "json" }).catch(() => null);
    for (const r of Array.isArray(z) ? z : z ? [z] : []) aus.push(r);
  }
  return aus.filter((r) => r && r.ausgang === "vertretung-art");
};
const lesen = (token) => Z.bearer(Z.daten, "/api/bestand", token);
const gespeichert = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand.mandanten[0];

describe("W214 Nachträge", () => {
  it("G1 geaendertAm/geaendertVon gehen bei Schalter an an alle Betriebsrollen (festgeschrieben)", () => {
    const person = (id, rolle) => ({ id, vorname: "V", nachname: id, rolle, bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
    const b = { version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [{ id: "e1", name: "E" }], dienstarten: [],
      personen: [person("l1", "leitung"), person("p1", "planer"), person("m1", "mitarbeiter"), person("b1", "betriebsrat")],
      einstellungen: { ruhezeit: 11, vertretungArt: { art: "mav", geaendertAm: "2026-12-06T08:00:00.000Z", geaendertVon: "l1" } }, abweichungen: {} }] };
    for (const rolle of ["leitung", "planer", "mitarbeiter", "betriebsrat"]) {
      const person_ = { leitung: "l1", planer: "p1", mitarbeiter: "m1", betriebsrat: "b1" }[rolle];
      const s = bestandFuerRolle(kopie(b), { rolle, person: person_, betrieb: 0 }).mandanten[0].einstellungen.vertretungArt;
      expect(s, rolle).toMatchObject({ art: "mav", geaendertVon: "l1", geaendertAm: "2026-12-06T08:00:00.000Z" });
    }
  });

  it("G2 Teilweg: die Leitung setzt (200, eine Zeile), die Planung ohne Wirkung, das Kennzeichen wird nie gespeichert", async () => {
    const teil = async (w, art) => {
      const roh = (await Z.B.bestandLesenStreng(Z.laden(), w.raum)).bestand;
      roh.mandanten[0].einstellungen = { ruhezeit: 11, maxFolge: 6, ...(roh.mandanten[0].einstellungen || {}) };
      expect((await Z.B.bestandSchreiben(Z.laden(), w.raum, roh, { durch: "Pruefung" })).ok).toBe(true);
      const g = await lesen(w.token);
      expect(g.status).toBe(200);
      expect(g.daten.bestand.mandanten[0].sichtVertretungArt).toBe(true);
      const basis = g.daten.teile.versionen["kern:einstellungen"];
      expect(basis, "Segment kern:einstellungen").toBeTruthy();
      const einst = { ...(g.daten.bestand.mandanten[0].einstellungen || {}), vertretungArt: { art } };
      return Z.bearer(Z.daten, "/api/bestand/teile", w.token, { methode: "POST",
        rumpf: { format: 1, epoche: g.daten.teile.epoche, durch: "Pruefung", kern: { einstellungen: { basis, wert: einst } } } });
    };
    const l = await Z.arbeitsbereich("g2l", { rolle: "leitung" });
    const v0 = (await spurZeilen()).length;
    const t = await teil(l, "personalrat");
    expect(t.status, JSON.stringify(t.daten).slice(0, 300)).toBe(200);
    const m = await gespeichert(l.raum);
    expect(m.einstellungen.vertretungArt).toMatchObject({ art: "personalrat" });
    expect(JSON.stringify(m)).not.toContain("sichtVertretungArt");
    expect((await spurZeilen()).length).toBe(v0 + 1);
    const p = await Z.arbeitsbereich("g2p", { rolle: "planer" });
    const v1 = (await spurZeilen()).length;
    const tp = await teil(p, "mav");
    expect([200, 403, 409]).toContain(tp.status);
    const mp = await gespeichert(p.raum);
    expect(mp.einstellungen?.vertretungArt).toBeUndefined();
    expect(JSON.stringify(mp)).not.toContain("sichtVertretungArt");
    expect((await spurZeilen()).length).toBe(v1);
  }, LIMIT);

  it("G3 Wiederherstellung bei Schalter aus setzt den Wert zurück: genau eine Zeile", async () => {
    const l = await Z.arbeitsbereich("g3", { rolle: "leitung" });
    const g = await lesen(l.token);
    const marke = markeNeu(new Date("2026-10-01T08:00:00Z"));
    await Z.laden().setJSON(`sicherung:${l.raum}:${marke}`, (await Z.B.bestandLesen(Z.laden(), l.raum)).bestand,
      { metadata: { zeit: "2026-10-01T08:00:00.000Z", durch: "Leitung" } });
    const b = kopie(g.daten.bestand);
    b.mandanten[0].einstellungen = { ...(b.mandanten[0].einstellungen || {}), vertretungArt: { art: "mav" } };
    const ok = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
    expect(ok.status, JSON.stringify(ok.daten).slice(0, 200)).toBe(200);
    expect((await gespeichert(l.raum)).einstellungen.vertretungArt).toMatchObject({ art: "mav" });
    const vorher = (await spurZeilen()).length;
    delete process.env.CENTRIC_VERTRETUNG_ART;
    try {
      const g2 = await lesen(l.token);
      const w = await Z.bearer(Z.daten, "/api/wiederherstellen", l.token, { methode: "POST", rumpf: { marke, etag: g2.daten.etag } });
      expect(w.status, JSON.stringify(w.daten).slice(0, 300)).toBe(200);
    } finally { process.env.CENTRIC_VERTRETUNG_ART = "true"; }
    expect((await gespeichert(l.raum)).einstellungen?.vertretungArt).toBeUndefined();
    const nach = await spurZeilen();
    expect(nach.length).toBe(vorher + 1);
    expect(nach.at(-1).zusatz).toMatch(/^wiederhergestellt aus .*: Art der Vertretung: keine/);
  }, LIMIT);

  it("G4 Wächter: Quelltexte mit Normzitat laufen nie durch vertretungText", () => {
    const dateien = [];
    const geh = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) geh(p); else if (/\.(js|jsx|mjs)$/.test(n)) dateien.push(p); } };
    geh(new URL("../src", import.meta.url).pathname);
    const NORM = /BetrVG|BPersVG|\bMVG\b|\bMAVO\b|\bKODA\b/;
    const nutzer = dateien.filter((p) => !p.endsWith("src/lib/rollen.js") && /\bvertretungText\b/.test(readFileSync(p, "utf8")));
    expect(nutzer.length).toBeGreaterThan(0);                       // der Wächter sieht die Nutzer
    for (const p of nutzer) expect(NORM.test(readFileSync(p, "utf8")), `${p} nutzt vertretungText und zitiert eine Norm`).toBe(false);
    expect(readFileSync(new URL("../src/module/betriebsrat-sicht.js", import.meta.url), "utf8")).not.toMatch(/\bvertretungText\b/);
  });
});
