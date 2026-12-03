/* ==========================================================================
   E7-W: BENENNUNG DER VERTRETUNG (lib/kontowiederherstellung-vertretung.mjs)

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md, Punkt 1. Geprüft ohne HTTP:
     - die Leitung benennt; wirksam erst nach Bestätigung über die Vertragsadresse UND 72 h ab Benennung
     - Bestätigungstoken: nur als Hash gespeichert, einmalig, nur innerhalb der 72 h
     - Widerspruch jeder Leitung desselben Betriebs → nie wirksam; fremder Betrieb: nein
     - höchstens zwei offene/wirksame Benennungen je Betrieb
     - andere Schlüsselepoche (zurückgespielte Sicherung) → nicht wirksam
     - Vertragsadresse nur aus dem Betreiberstamm (`kontakt`), sonst keine Benennung
   Feste Uhr: alle Zeitpunkte als `ms`.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.CENTRIC_PFEFFER = "pfeffer-e7w-benennung-0123456789abcdef";
const TMP = mkdtempSync(path.join(tmpdir(), "centric-e7w-benennung-"));
process.env.CENTRIC_DATEN = path.join(TMP, "daten");
process.env.CENTRIC_ZUSTAND = path.join(TMP, "zustand");

const T0 = Date.UTC(2026, 10, 10, 8, 0, 0);
const H = 60 * 60 * 1000;

let V;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
});
afterAll(() => { vi.useRealTimers(); rmSync(TMP, { recursive: true, force: true }); });

function speicher() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}
const BETRIEB = { raum: "r1", mandantId: "m1", betrieb: 0 };
const anlegen = (s, ms = T0, extra = {}) => V.benennungAnlegen(s, { ...BETRIEB, kennung: `code-${ms}-${Math.random()}`,
  von: "leitung-l1", ms, ...extra });
const UNGEBUNDEN = { gebunden: false };

describe("E7-W Benennung", () => {
  it("Konstanten: 72 h Wartefrist, höchstens zwei Benennungen", () => {
    expect(V.BENENNUNG_WARTEFRIST_MS).toBe(72 * H);
    expect(V.BENENNUNGEN_HOECHSTENS).toBe(2);
  });

  it("wirksam erst nach Bestätigung UND 72 h ab Benennung; Token nur als Hash", async () => {
    const s = speicher();
    const a = await anlegen(s);
    expect(a).toMatchObject({ ok: true });
    expect(a.token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const roh = [...s.m.values()].join("");
    expect(roh).not.toContain(a.token.split(".")[1]);
    let b = await V.benennungLesen(s, a.id);
    expect(V.benennungWirksamAb(b, T0 + 80 * H, UNGEBUNDEN)).toBeNull();
    expect(await V.benennungBestaetigen(s, { token: a.token, ms: T0 + H })).toMatchObject({ ok: true, id: a.id });
    b = await V.benennungLesen(s, a.id);
    expect(V.benennungWirksamAb(b, T0 + 72 * H - 1, UNGEBUNDEN)).toBeNull();
    expect(V.benennungWirksamAb(b, T0 + 72 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
  });

  it("Bestätigung einmalig, falsches Token nein, nach 72 h nein", async () => {
    const s = speicher();
    const a = await anlegen(s);
    const falsch = `${a.id}.${"A".repeat(43)}`;
    expect(await V.benennungBestaetigen(s, { token: falsch, ms: T0 + H })).toMatchObject({ ok: false });
    expect(await V.benennungBestaetigen(s, { token: "kaputt", ms: T0 + H })).toMatchObject({ ok: false });
    const b = await anlegen(s);
    expect(await V.benennungBestaetigen(s, { token: b.token, ms: T0 + 72 * H })).toMatchObject({ ok: false });
    expect(await V.benennungBestaetigen(s, { token: a.token, ms: T0 + 2 * H })).toMatchObject({ ok: true });
    expect(await V.benennungBestaetigen(s, { token: a.token, ms: T0 + 3 * H })).toMatchObject({ ok: false });
  });

  it("Widerspruch jeder Leitung desselben Betriebs → nie wirksam; fremder Betrieb: nein", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await V.benennungBestaetigen(s, { token: a.token, ms: T0 + H });
    expect(await V.benennungWidersprechen(s, { raum: "r1", mandantId: "m2", betrieb: 0, id: a.id, von: "x", ms: T0 + 2 * H }))
      .toMatchObject({ ok: true, widersprochen: 0 });
    expect(V.benennungWirksamAb(await V.benennungLesen(s, a.id), T0 + 73 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
    expect(await V.benennungWidersprechen(s, { ...BETRIEB, id: a.id, von: "leitung-l2", ms: T0 + 2 * H }))
      .toMatchObject({ ok: true, widersprochen: 1 });
    expect(V.benennungWirksamAb(await V.benennungLesen(s, a.id), T0 + 73 * H, UNGEBUNDEN)).toBeNull();
  });

  it("Widerspruch ohne Kennung trifft alle Benennungen des Betriebs", async () => {
    const s = speicher();
    const a = await anlegen(s);
    const b = await anlegen(s);
    expect(await V.benennungWidersprechen(s, { ...BETRIEB, von: "leitung-l2", ms: T0 + H }))
      .toMatchObject({ ok: true, widersprochen: 2 });
    expect(await V.benennungBestaetigen(s, { token: a.token, ms: T0 + 2 * H })).toMatchObject({ ok: false });
    expect(await V.benennungBestaetigen(s, { token: b.token, ms: T0 + 2 * H })).toMatchObject({ ok: false });
  });

  it("höchstens zwei Benennungen je Betrieb (widersprochene zählen nicht)", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await anlegen(s);
    expect(await anlegen(s)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    expect(await anlegen(s, T0, { mandantId: "m2" })).toMatchObject({ ok: true });
    await V.benennungWidersprechen(s, { ...BETRIEB, id: a.id, von: "l", ms: T0 + H });
    expect(await anlegen(s, T0 + 2 * H)).toMatchObject({ ok: true });
  });

  it("L3: nicht binnen 72 h bestätigte Benennungen belegen keinen Platz mehr", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await anlegen(s);
    expect(await anlegen(s, T0 + 72 * H - 1)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    /* Ab 72 h: die unbestätigten sind verfallen — zwei neue Plätze. */
    expect(await anlegen(s, T0 + 72 * H)).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 72 * H)).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 72 * H)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    /* Eine bestätigte (wirksame) Benennung belegt ihren Platz dauerhaft. */
    const t = speicher();
    const b = await anlegen(t);
    expect(await V.benennungBestaetigen(t, { token: b.token, ms: T0 + H })).toMatchObject({ ok: true });
    await anlegen(t);
    expect(await anlegen(t, T0 + 500 * H)).toMatchObject({ ok: true });
    expect(await anlegen(t, T0 + 500 * H)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    expect(a.ok).toBe(true);
  });

  it("L3: Benennungen aus einer anderen Schlüsselepoche belegen keinen Platz", async () => {
    const Z = await import("../server/lib/zweifaktor.mjs");
    Z.wiederherstellungEpocheQuelle(async () => "epoche-jetzt");
    try {
    const s = speicher();
    const a = await anlegen(s);
    const b = await anlegen(s);
    expect(await V.benennungBestaetigen(s, { token: a.token, ms: T0 + H })).toMatchObject({ ok: true });
    expect(await V.benennungBestaetigen(s, { token: b.token, ms: T0 + H })).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 2 * H)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    /* Wie nach einer zurückgespielten Sicherung: die gespeicherten Benennungen tragen eine fremde Epoche. */
    for (const id of [a.id, b.id]) {
      const roh = JSON.parse(s.m.get(`vertretung:${id}`));
      s.m.set(`vertretung:${id}`, JSON.stringify({ ...roh, epoche: "fremde-epoche" }));
    }
    expect(await Z.faktorEpoche()).toEqual({ gebunden: true, epoche: "epoche-jetzt" });
    expect(await anlegen(s, T0 + 3 * H)).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 3 * H)).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 3 * H)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    } finally { Z.wiederherstellungEpocheQuelle(undefined); }
  });

  it("andere Schlüsselepoche: nicht wirksam (zurückgespielte Sicherung)", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await V.benennungBestaetigen(s, { token: a.token, ms: T0 + H });
    const b = await V.benennungLesen(s, a.id);
    const ep = b.epoche ?? "e-1";
    expect(V.benennungWirksamAb({ ...b, epoche: ep }, T0 + 73 * H, { gebunden: true, epoche: ep })).toBe(T0 + 72 * H);
    expect(V.benennungWirksamAb({ ...b, epoche: ep }, T0 + 73 * H, { gebunden: true, epoche: "e-2" })).toBeNull();
    expect(V.benennungWirksamAb({ ...b, epoche: ep }, T0 + 73 * H, { gebunden: true, epoche: null })).toBeNull();
  });

  it("Vertragsadresse nur aus `kontakt` des Betriebs (gültige Adresse), sonst null", () => {
    expect(V.vertragsadresse({ kontakt: "vertrag@beispiel.test" })).toBe("vertrag@beispiel.test");
    expect(V.vertragsadresse({ kontakt: "  Vertrag@Beispiel.test " })).toBe("vertrag@beispiel.test");
    for (const m of [null, {}, { kontakt: "" }, { kontakt: "keine adresse" }, { kontakt: "a@b" }, { email: "x@y.de" }])
      expect(V.vertragsadresse(m)).toBeNull();
  });

  it("Nachricht an die Vertragsadresse: Betrieb, Bestätigungscode, Widerspruchshinweis — kein Zugangscode", () => {
    const n = V.benennungsNachricht({ id: "B-1", token: "B-1.geheim", betrieb: "Pflege Nord" });
    expect(n.titel).toMatch(/Vertretung/);
    expect(n.text).toContain("B-1.geheim");
    expect(n.text).toContain("Pflege Nord");
    expect(n.text).toMatch(/72 Stunden/);
  });
});
