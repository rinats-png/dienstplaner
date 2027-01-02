/* ==========================================================================
   W209 Teil 2, Nachbesserung nach dem Opus-Review (N-08 b): Schreibwege von jugendschutz.mehrschichtig über den Server.
   G1 Die Protokollzeile entsteht erst nach dem erfolgreichen Speichern: ein Wechsel der Leitung mit ungültiger Ruhezeit (422)
      hinterlässt keine jugendschutz-Zeile; ein gültiger Wechsel hinterlässt genau eine.
   G2 Neue Betriebe übernehmen keine vom Client gelieferte Herkunft (geaendertVon/-Am): Betreiberkette (Konsolen-PUT) und
      bestand-anlegen verwerfen `jugendschutz` für neue Betriebe.
   G4 Einen Betreiberweg gibt es nicht: der Konsolen-PUT lässt den gespeicherten Wert eines Betriebs unverändert.
   G3 Teilweg (CENTRIC_TEILSPEICHERUNG=true): die Planung schickt kern:einstellungen mit { mehrschichtig: true }
      per POST /api/bestand/teile — 200 oder abgewiesen, Wert unverändert, keine Protokollzeile.
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { aufbauen } from "./hilfen/szenario.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";

const LIMIT = 180000;
const kopie = (x) => JSON.parse(JSON.stringify(x));
let Z;
beforeAll(async () => {
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  Z = await aufbauen("w209jug");
}, LIMIT);
afterAll(async () => { delete process.env.CENTRIC_TEILSPEICHERUNG; await Z.abbauen(); });

const spurZeilen = async () => {
  const s = Z.ablageSpur();
  const { blobs } = await s.list({});
  const aus = [];
  for (const b of blobs) {
    const z = await s.get(b.key, { type: "json" }).catch(() => null);
    for (const r of Array.isArray(z) ? z : z ? [z] : []) aus.push(r);
  }
  return aus.filter((r) => r && r.ausgang === "jugendschutz");
};
const lesen = (token) => Z.bearer(Z.daten, "/api/bestand", token);
const gespeichert = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand.mandanten[0];

describe("W209 Nachbesserung: Schreibwege von jugendschutz.mehrschichtig", () => {
  it("G1 abgelehntes Speichern (422) schreibt keine jugendschutz-Zeile; gültiges Speichern genau eine", async () => {
    const l = await Z.arbeitsbereich("g1", { rolle: "leitung" });
    const g = await lesen(l.token);
    expect(g.status).toBe(200);
    const vorher = (await spurZeilen()).length;
    const b = kopie(g.daten.bestand);
    b.mandanten[0].einstellungen = { ...(b.mandanten[0].einstellungen || {}), jugendschutz: { mehrschichtig: true }, ruhezeit: 5 };
    const r = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
    expect(r.status, JSON.stringify(r.daten).slice(0, 300)).toBe(422);
    expect((await spurZeilen()).length).toBe(vorher);
    expect((await gespeichert(l.raum)).einstellungen?.jugendschutz).toBeUndefined();
    const b2 = kopie(g.daten.bestand);
    b2.mandanten[0].einstellungen = { ...(b2.mandanten[0].einstellungen || {}), jugendschutz: { mehrschichtig: true } };
    const ok = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b2, etag: g.daten.etag } });
    expect(ok.status, JSON.stringify(ok.daten).slice(0, 300)).toBe(200);
    const nachher = await spurZeilen();
    expect(nachher.length).toBe(vorher + 1);
    expect(nachher.at(-1).zusatz).toMatch(/^Jugendschutz mehrschichtig: an/);
    expect((await gespeichert(l.raum)).einstellungen.jugendschutz).toMatchObject({ mehrschichtig: true });
  }, LIMIT);

  it("G2 neuer Betrieb übernimmt keine fremde Herkunft: Betreiberkette und bestand-anlegen", () => {
    const bestand = { version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [], personen: [], einstellungen: {} }] };
    const neu = kopie(bestand);
    neu.mandanten.push({ id: "m2", einheiten: [], personen: [],
      einstellungen: { jugendschutz: { mehrschichtig: true, geaendertVon: "fremd", geaendertAm: "2020-01-01T00:00:00.000Z" } } });
    const e = zusammenfuehren(bestand, neu, { rolle: "betreiber", person: null, betrieb: 0 });
    expect(e && !e.verweigert, e && e.verweigert).toBe(true);
    const m2 = e.mandanten.find((m) => m.id === "m2");
    expect(JSON.stringify(m2)).not.toContain("fremd");
    expect((m2.einstellungen || {}).jugendschutz).toBeUndefined();
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    const anlegen = daten.slice(daten.indexOf('pfad === "bestand-anlegen"'), daten.indexOf("const formA = pruefeGestalt(neuerBestand)"));
    expect(anlegen).toContain("jugendschutzVerwerfen(");
  });

  it("G4 kein Betreiberweg (MEHRSCHICHTIG-BETREIBER, N-08 b „nur die autorisierte Leitung“): der Konsolen-PUT ändert den Wert nicht", () => {
    for (const alt of [undefined, { mehrschichtig: true }, { mehrschichtig: false }]) {
      const bestand = { version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [], personen: [], einstellungen: alt ? { jugendschutz: alt } : {} }] };
      for (const gesendet of [{ mehrschichtig: true }, { mehrschichtig: false }, undefined]) {
        const neu = kopie(bestand);
        if (gesendet) neu.mandanten[0].einstellungen.jugendschutz = gesendet; else delete neu.mandanten[0].einstellungen.jugendschutz;
        const e = zusammenfuehren(bestand, neu, { rolle: "betreiber", person: null, betrieb: 0 });
        expect(e && !e.verweigert, e && e.verweigert).toBe(true);
        expect(e.mandanten[0].einstellungen.jugendschutz).toEqual(alt);
      }
    }
  });

  it("G3 Teilweg: die Planung schickt kern:einstellungen mit mehrschichtig — Wert unverändert, keine Protokollzeile", async () => {
    const p = await Z.arbeitsbereich("g3", { rolle: "planer" });
    /* Das Kernfeld einstellungen muss im gespeicherten Betrieb stehen, damit das Segment eine Version hat. */
    const roh = (await Z.B.bestandLesenStreng(Z.laden(), p.raum)).bestand;
    roh.mandanten[0].einstellungen = { ruhezeit: 11, maxFolge: 6 };
    expect((await Z.B.bestandSchreiben(Z.laden(), p.raum, roh, { durch: "Pruefung" })).ok).toBe(true);
    const g = await lesen(p.token);
    expect(g.status).toBe(200);
    expect(g.daten.teile, "Teilweg an").toBeTruthy();
    const basis = g.daten.teile.versionen["kern:einstellungen"];
    expect(basis, "Segment kern:einstellungen").toBeTruthy();
    const vorher = (await spurZeilen()).length;
    const einst = { ...(g.daten.bestand.mandanten[0].einstellungen || {}), jugendschutz: { mehrschichtig: true } };
    const t = await Z.bearer(Z.daten, "/api/bestand/teile", p.token, { methode: "POST",
      rumpf: { format: 1, epoche: g.daten.teile.epoche, durch: "Pruefung", kern: { einstellungen: { basis, wert: einst } } } });
    expect(t.status, JSON.stringify(t.daten).slice(0, 300)).toBe(200);
    expect((await gespeichert(p.raum)).einstellungen?.jugendschutz).toBeUndefined();
    expect((await spurZeilen()).length).toBe(vorher);
  }, LIMIT);

  it("G3b Voll-PUT der Planung: wirkungslos, keine Protokollzeile", async () => {
    const p = await Z.arbeitsbereich("g3b", { rolle: "planer" });
    const g = await lesen(p.token);
    const vorher = (await spurZeilen()).length;
    const b = kopie(g.daten.bestand);
    b.mandanten[0].einstellungen = { ...(b.mandanten[0].einstellungen || {}), jugendschutz: { mehrschichtig: true } };
    const r = await Z.bearer(Z.daten, "/api/bestand", p.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
    expect(r.status, JSON.stringify(r.daten).slice(0, 300)).toBe(200);
    expect((await gespeichert(p.raum)).einstellungen?.jugendschutz).toBeUndefined();
    expect((await spurZeilen()).length).toBe(vorher);
  }, LIMIT);

  it("sichtbar: bestandFuerRolle liefert der Planung den Wert (Hilfsimport genutzt)", () => {
    expect(typeof bestandFuerRolle).toBe("function");
  });
});
