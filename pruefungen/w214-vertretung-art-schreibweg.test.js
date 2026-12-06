/* ==========================================================================
   W214 Teil 1 (N-09): Schreibwege der Art der Vertretung über den Server (Muster w209-jugendschutz-schreibweg).
   S1 PUT /api/bestand: die Leitung setzt die Art (Schalter an) — 200, genau eine Protokollzeile „vertretung-art“; die Planung kann sie nicht
      setzen (Wert unverändert, keine Zeile); ein abgelehntes Speichern (422) hinterlässt keine Zeile
   S2 die Antwort von GET /api/bestand trägt mit Schalter Kennzeichen und Wert; ohne Schalter weder noch (der gespeicherte Wert bleibt)
   S3 neuer Betrieb (bestand-anlegen) und Betreiberkette bringen keine Art der Vertretung mit
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { aufbauen } from "./hilfen/szenario.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";

const LIMIT = 180000;
const kopie = (x) => JSON.parse(JSON.stringify(x));
let Z;
beforeAll(async () => { process.env.CENTRIC_VERTRETUNG_ART = "true"; Z = await aufbauen("w214art"); }, LIMIT);
afterAll(async () => { delete process.env.CENTRIC_VERTRETUNG_ART; await Z.abbauen(); });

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
const speichern = (token, bestand, etag) => Z.bearer(Z.daten, "/api/bestand", token, { methode: "PUT", rumpf: { bestand, etag } });
const gespeichert = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand.mandanten[0];
const mitArt = (g, art, extra = {}) => {
  const b = kopie(g.daten.bestand);
  b.mandanten[0].einstellungen = { ...(b.mandanten[0].einstellungen || {}), vertretungArt: art, ...extra };
  return b;
};

describe("W214 Art der Vertretung: Schreibwege", () => {
  it("S1 Leitung setzt (eine Zeile), Planung nicht, abgelehntes Speichern ohne Zeile", async () => {
    const l = await Z.arbeitsbereich("s1", { rolle: "leitung" });
    const g = await lesen(l.token);
    expect(g.status).toBe(200);
    const vorher = (await spurZeilen()).length;
    const r422 = await speichern(l.token, mitArt(g, { art: "personalrat" }, { ruhezeit: 5 }), g.daten.etag);
    expect(r422.status, JSON.stringify(r422.daten).slice(0, 200)).toBe(422);
    expect((await spurZeilen()).length).toBe(vorher);
    expect((await gespeichert(l.raum)).einstellungen?.vertretungArt).toBeUndefined();
    const ok = await speichern(l.token, mitArt(g, { art: "personalrat" }), g.daten.etag);
    expect(ok.status, JSON.stringify(ok.daten).slice(0, 200)).toBe(200);
    const nach = await spurZeilen();
    expect(nach.length).toBe(vorher + 1);
    expect(nach.at(-1).zusatz).toMatch(/^Art der Vertretung: personalrat/);
    expect((await gespeichert(l.raum)).einstellungen.vertretungArt).toMatchObject({ art: "personalrat" });
    const p = await Z.arbeitsbereich("s1p", { rolle: "planer" });
    const gp = await lesen(p.token);
    const zp = (await spurZeilen()).length;
    const rp = await speichern(p.token, mitArt(gp, { art: "mav" }), gp.daten.etag);
    expect([200, 403, 409]).toContain(rp.status);
    expect((await gespeichert(p.raum)).einstellungen?.vertretungArt).toBeUndefined();
    expect((await spurZeilen()).length).toBe(zp);
  }, LIMIT);

  it("S2 die Antwort trägt mit Schalter Kennzeichen und Wert, ohne Schalter weder noch", async () => {
    const l = await Z.arbeitsbereich("s2", { rolle: "leitung" });
    const g = await lesen(l.token);
    expect(g.daten.bestand.mandanten[0].sichtVertretungArt).toBe(true);
    expect((await speichern(l.token, mitArt(g, { art: "mav" }), g.daten.etag)).status).toBe(200);
    const an = await lesen(l.token);
    expect(an.daten.bestand.mandanten[0].einstellungen.vertretungArt).toMatchObject({ art: "mav" });
    delete process.env.CENTRIC_VERTRETUNG_ART;
    try {
      const aus = await lesen(l.token);
      expect(aus.daten.bestand.mandanten[0].sichtVertretungArt).toBeUndefined();
      expect(JSON.stringify(aus.daten.bestand)).not.toContain("vertretungArt");
      expect((await gespeichert(l.raum)).einstellungen.vertretungArt).toMatchObject({ art: "mav" });   // gespeichert bleibt er
      const b = kopie(aus.daten.bestand);
      expect((await speichern(l.token, b, aus.daten.etag)).status).toBe(200);                       // Rückschreiben ohne den Wert löscht ihn nicht
      expect((await gespeichert(l.raum)).einstellungen.vertretungArt).toMatchObject({ art: "mav" });
    } finally { process.env.CENTRIC_VERTRETUNG_ART = "true"; }
  }, LIMIT);

  it("S3 neuer Betrieb und Betreiberkette bringen keine Art der Vertretung mit", () => {
    const bestand = { version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [], personen: [], einstellungen: {} }] };
    const neu = kopie(bestand);
    neu.mandanten.push({ id: "m2", einheiten: [], personen: [], einstellungen: { vertretungArt: { art: "mav", geaendertVon: "fremd" } } });
    const e = zusammenfuehren(bestand, neu, { rolle: "betreiber", person: null, betrieb: 0 });
    expect(e && !e.verweigert, e && e.verweigert).toBe(true);
    expect(JSON.stringify(e.mandanten.find((m) => m.id === "m2"))).not.toContain("fremd");
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten).toContain("vertretungArtVerwerfen(jugendschutzVerwerfen(x))");
  });
});
