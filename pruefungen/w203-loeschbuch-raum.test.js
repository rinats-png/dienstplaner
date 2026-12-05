/* ==========================================================================
   W203 (Bestandsanalyse Punkt 4, Koordinator 05.12.2026): Raumlöschungen (Art. 17) im Löschbuch.
   A-8: „Restore macht Löschungen und Widerrufe nicht unkontrolliert wieder wirksam“ — bisher standen nur Personen,
   Löschläufe und Konten im Buch; ein zurückgespieltes Bild brachte einen gelöschten Raum vollständig zurück.
   Jetzt: Art „raum“, nur HMAC-Kennungen (kein Raumname, keine Personendaten). Ein Raum mit diesem Eintrag wird bei
   eingeschaltetem Löschbuch nicht freigegeben (fail-closed, „raum-geloescht“), auch nicht für die In-App-Wiederherstellung;
   neu gelöscht wird dabei nichts automatisch — das entscheidet der Betreiber. Synthetische Daten, Temp-Verzeichnisse.
   ========================================================================== */
// zeit-ok: Tage werden fest übergeben.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const P = "pfeffer-w203-loeschbuch-raum-0123456789";
let L, B, R, wurzel, zustand, laden, sitzungen;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w203-lr-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = P;
  L = await import("../server/lib/loeschbuch.mjs");
  B = await import("../server/lib/bestand.mjs");
  R = await import("../server/lib/raumloeschung.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  sitzungen = () => getStore({ name: "centric-sitzungen", consistency: "strong" });
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  delete process.env.CENTRIC_LOESCHBUCH;
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});

const betrieb = (id) => ({ version: 9, mandanten: [{ id, name: "Probehaus", personen: [{ id: "p1", vorname: "Annegret", nachname: "Probe" }] }] });

describe("W203 Raumlöschung im Löschbuch", () => {
  it("LR1 Art „raum“: nur HMAC-Kennungen, idempotent, Kette und Siegel gültig", async () => {
    expect(L.ARTEN).toContain("raum");
    const b = L.loeschbuchNeu();
    expect(L.eintragAnhaengen(b, { art: "raum", raum: "raum-geheimname" }, "2026-12-05", P)).toBe(true);
    expect(L.eintragAnhaengen(b, { art: "raum", raum: "raum-geheimname" }, "2026-12-05", P)).toBe(false);
    expect(L.eintragAnhaengen(b, { art: "person", raum: "raum-geheimname", mandantId: "m", personId: "p1" }, "2026-12-05", P)).toBe(true);
    const verz = `${wurzel}-buch`;
    await L.loeschbuchSchreiben(verz, b, { pfeffer: P });
    const roh = await readFile(path.join(verz, L.LOESCHBUCH_DATEI), "utf8");
    expect(roh).not.toContain("geheimname");
    expect(roh).not.toContain("Annegret");
    expect((await L.loeschbuchLesen(verz, { pfeffer: P })).eintraege.map((e) => e.art)).toEqual(["raum", "person"]);
    await rm(verz, { recursive: true, force: true });
  });

  it("LR2 raumLoeschen vermerkt die vollständige Löschung im Buch (ohne Klartext)", async () => {
    await B.bestandSchreiben(laden(), "raum-weg", betrieb("haus-weg"), { durch: "Pruefung" });
    await B.bestandSchreiben(laden(), "raum-bleibt", betrieb("haus-bleibt"), { durch: "Pruefung" });
    const e = await R.raumLoeschen(laden(), sitzungen(), "raum-weg");
    expect(e.vollstaendig, JSON.stringify(e.fehler)).toBe(true);
    const b = await L.loeschbuchGeprueft(laden());
    expect(L.eintraegeDesRaums(b, "raum-weg", P).map((x) => x.art)).toContain("raum");
    expect(L.eintraegeDesRaums(b, "raum-bleibt", P).map((x) => x.art)).not.toContain("raum");
    const roh = await readFile(path.join(zustand, L.LOESCHBUCH_DATEI), "utf8");
    expect(roh).not.toContain("raum-weg");
  });

  it("LR3 an: ein zurückgespielter gelöschter Raum wird nicht freigegeben (auch nicht In-App); andere Räume schon; aus: unverändert", async () => {
    await B.bestandSchreiben(laden(), "raum-weg", betrieb("haus-weg"), { durch: "Wiederherstellung (Probe)" });   // altes Bild zurück
    expect(await L.raumFreigabe(laden(), "raum-weg")).toEqual({ frei: true, angewandt: 0 });   // Schalter aus: wie bisher
    process.env.CENTRIC_LOESCHBUCH = "true";
    try {
      const KB = await import("../server/lib/kontowiderrufbuch.mjs");
      const WB = await import("../server/lib/widerrufbuch.mjs");
      await KB.kontobuchGeprueft(laden()); await WB.buchGeprueft(laden());
      expect(await L.raumFreigabe(laden(), "raum-weg")).toEqual({ frei: false, grund: "raum-geloescht" });
      expect(await L.bestandVorFreigabe(laden(), "raum-weg", betrieb("haus-weg"))).toEqual({ ok: false, grund: "raum-geloescht" });
      expect((await L.raumFreigabe(laden(), "raum-bleibt")).frei).toBe(true);
    } finally { delete process.env.CENTRIC_LOESCHBUCH; }
  });

  it("LR4 Ausnahme des Betreibers (Opus W203): der gelöschte Raum wird freigegeben UND Löschungen seit der Sicherung werden angewandt", async () => {
    const { createHash, createHmac } = await import("node:crypto");
    const { writeFile, mkdir } = await import("node:fs/promises");
    const st = laden();
    /* Seit der Sicherung: p1 im gelöschten Raum anonymisiert (Eintrag im Buch); die Ablage (altes Bild) kennt nur den Raumeintrag. */
    expect((await L.loeschungenVermerken(st, [{ art: "person", raum: "raum-weg", mandantId: "haus-weg", personId: "p1" }])).geschrieben).toBe(true);
    const b = await L.loeschbuchGeprueft(st);
    await st.setJSON(L.LOESCHBUCH_STAND("raum-weg"), { id: b.id, n: 1 });
    await B.bestandSchreiben(st, "raum-weg", betrieb("haus-weg"), { durch: "Wiederherstellung (Probe)" });
    /* Ausnahme gesiegelt wie ausnahmeFreigeben (der Weg mit Betreibercode und TOTP ist in s4-loeschbuch.test.js geprüft). */
    const k = createHash("sha256").update(`centric-loeschbuch-ausnahme-v1:${P}`).digest();
    const h = (t) => createHmac("sha256", k).update(t).digest("hex");
    const ms = Date.now();
    const raeume = { [h("raum|raum-weg")]: { bisMs: ms + 3600_000, am: new Date(ms).toISOString() } };
    await mkdir(zustand, { recursive: true });
    await writeFile(path.join(zustand, L.AUSNAHME_DATEI), JSON.stringify({ raeume, siegel: h(JSON.stringify(raeume)) }));
    process.env.CENTRIC_LOESCHBUCH = "true";
    try {
      const f = await L.raumFreigabe(st, "raum-weg", { ms: ms + 1000 });
      expect(f).toMatchObject({ frei: true, ausnahme: true });
      expect(f.angewandt).toBeGreaterThan(0);
      const g = await B.bestandLesenStreng(st, "raum-weg");
      const p1 = g.bestand.mandanten[0].personen.find((x) => x.id === "p1");
      expect(p1.anonym).toBe(true);
      expect(JSON.stringify(g.bestand)).not.toContain("Annegret");
      /* In-App: dieselbe Ausnahme bereinigt den zurückgespielten Bestand, statt ihn unverändert durchzulassen. */
      const v = await L.bestandVorFreigabe(st, "raum-weg", betrieb("haus-weg"), { ms: ms + 2000 });
      expect(v.ok).toBe(true);
      expect(JSON.stringify(v.bestand)).not.toContain("Annegret");
      /* abgelaufen: wieder gesperrt */
      expect(await L.raumFreigabe(st, "raum-weg", { ms: ms + 3600_000 + 1 })).toEqual({ frei: false, grund: "raum-geloescht" });
    } finally { delete process.env.CENTRIC_LOESCHBUCH; }
  });
});
