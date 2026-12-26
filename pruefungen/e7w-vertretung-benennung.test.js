/* ==========================================================================
   E7-W: BENENNUNG DER VERTRETUNG (lib/kontowiederherstellung-vertretung.mjs)

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md, Punkt 1. Geprüft ohne HTTP:
     - die Leitung benennt; wirksam erst nach einem protokollierten, verifizierten Rückruf UND 72 h ab Benennung
       (Betreiberentscheidung 03.12.2026 abends: kein Bestätigungscode an die Vertragsadresse mehr)
     - Rückruf nur über einen hinterlegten Rückrufweg, der VOR der Benennung hinterlegt und von einer zweiten Person
       bestätigt war, zu einer anderen Person als der benennenden Leitung, von ihr weder hinterlegt, bestätigt noch
       geändert; vier Augen beim Vermerk; einmalig, nur innerhalb der 72 h
     - ohne solchen Weg: keine Benennung, kein Vermerk (fail-closed)
     - Widerspruch jeder Leitung desselben Betriebs → nie wirksam; fremder Betrieb: nein
     - höchstens zwei offene/wirksame Benennungen je Betrieb
     - andere Schlüsselepoche (zurückgespielte Sicherung) → nicht wirksam
     - Vertragsadresse nur aus dem Betreiberstamm (`kontakt`) — nur noch für die Nachricht im Vertretungsfall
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
const VORHER = T0 - 30 * 24 * H;

let V;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
});
afterAll(() => { vi.useRealTimers(); rmSync(TMP, { recursive: true, force: true }); });

function speicher() {
  /* W246: Die Bibliothek ordnet über den gespeicherten Bestand zu (Betrieb vorhanden, seither nicht entfernt). */
  const m = new Map([["bestand:r1", JSON.stringify({ version: 9, mandanten: [{ id: "m1" }, { id: "m2" }] })]]);
  return {
    m,
    /** @type {string|null} der Rückrufweg dieses Speichers */
    weg: null,
    async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
    async getMetadata(k) { return m.has(k) ? { metadata: {}, etag: "e" } : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: JSON.parse(m.get(k)), metadata: {}, etag: "e" } : null; },
    async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
}
const BETRIEB = { raum: "r1", mandantId: "m1", betrieb: 0 };

/** Ein hinterlegter Rückrufweg (vor T0) zur Person „vertragspartner-gf", bestätigt von einer zweiten Person. */
async function rueckrufweg(s, extra = {}, bestaetigtVon = "leitung-l2") {
  const w = await V.rueckrufwegHinterlegen(s, { ...BETRIEB, art: "telefon", bezug: "VERTRAG-2026-0815",
    person: "vertragspartner-gf", von: "betreiber:b1", ms: VORHER, ...extra });
  expect(w, JSON.stringify(w)).toMatchObject({ ok: true });
  if (bestaetigtVon) expect(await V.rueckrufwegBestaetigen(s, { id: w.id, von: bestaetigtVon, ms: (extra.ms ?? VORHER) + H }))
    .toMatchObject({ ok: true });
  return w.id;
}
const anlegen = async (s, ms = T0, extra = {}) => {
  if (!s.weg) s.weg = await rueckrufweg(s);
  return V.benennungAnlegen(s, { ...BETRIEB, kennung: `code-${ms}-${Math.random()}`, von: "leitung-l1", ms, ...extra });
};
/** Der Rückruf: über den Weg, verifiziert durch eine Person, gegengezeichnet durch eine zweite. */
const rueckruf = (s, id, ms, extra = {}) => V.benennungRueckrufVermerken(s, { id, rueckrufweg: s.weg,
  verifiziertVon: "betreiber:b1", zweitesAugeVon: "leitung-l2", ms, ...extra });
const UNGEBUNDEN = { gebunden: false };

describe("E7-W Benennung", () => {
  it("Konstanten: 72 h Wartefrist, höchstens zwei Benennungen", () => {
    expect(V.BENENNUNG_WARTEFRIST_MS).toBe(72 * H);
    expect(V.BENENNUNGEN_HOECHSTENS).toBe(2);
  });

  it("wirksam erst nach verifiziertem Rückruf UND 72 h ab Benennung; kein Bestätigungscode mehr", async () => {
    const s = speicher();
    const a = await anlegen(s);
    expect(a).toMatchObject({ ok: true });
    /* Betreiberentscheidung 03.12. abends: kein Token für eine Mail an die Vertragsadresse, keine Funktion dafür. */
    expect(a.token).toBeUndefined();
    expect(V.benennungBestaetigen).toBeUndefined();
    expect(V.benennungsNachricht).toBeUndefined();
    let b = await V.benennungLesen(s, a.id);
    expect(V.benennungWirksamAb(b, T0 + 80 * H, UNGEBUNDEN)).toBeNull();
    expect(await V.benennungWirksamPruefen(s, b, T0 + 80 * H, UNGEBUNDEN)).toBeNull();
    expect(await rueckruf(s, a.id, T0 + H)).toMatchObject({ ok: true, id: a.id });
    b = await V.benennungLesen(s, a.id);
    /* Protokolliert: wer, wann, über welchen hinterlegten Weg, wer als zweites Augenpaar. */
    expect(b.rueckruf).toMatchObject({ rueckrufweg: s.weg, person: "vertragspartner-gf", verifiziertVon: "betreiber:b1",
      zweitesAugeVon: "leitung-l2", ms: T0 + H });
    expect(V.benennungWirksamAb(b, T0 + 72 * H - 1, UNGEBUNDEN)).toBeNull();
    expect(V.benennungWirksamAb(b, T0 + 72 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
    expect(await V.benennungWirksamPruefen(s, b, T0 + 72 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
  });

  it("Rückruf einmalig, nur binnen 72 h, nur mit vier Augen, nie durch die benennende Leitung", async () => {
    const s = speicher();
    const a = await anlegen(s);
    expect(await rueckruf(s, a.id, T0 + H, { zweitesAugeVon: "betreiber:b1" })).toMatchObject({ ok: false, grund: "vier-augen" });
    expect(await rueckruf(s, a.id, T0 + H, { zweitesAugeVon: "" })).toMatchObject({ ok: false, grund: "vier-augen" });
    expect(await rueckruf(s, a.id, T0 + H, { verifiziertVon: "leitung-l1" })).toMatchObject({ ok: false, grund: "selbst" });
    expect(await rueckruf(s, a.id, T0 + H, { zweitesAugeVon: "leitung-l1" })).toMatchObject({ ok: false, grund: "selbst" });
    /* Wer angerufen wird, verifiziert sich nicht selbst. */
    expect(await rueckruf(s, a.id, T0 + H, { verifiziertVon: "vertragspartner-gf" })).toMatchObject({ ok: false, grund: "selbst" });
    expect(await rueckruf(s, "B-AAAAAAAAAAAAAAAA", T0 + H)).toMatchObject({ ok: false });
    const b = await anlegen(s);
    expect(await rueckruf(s, b.id, T0 + 72 * H)).toMatchObject({ ok: false, grund: "frist" });
    expect(await rueckruf(s, a.id, T0 + 2 * H)).toMatchObject({ ok: true });
    expect(await rueckruf(s, a.id, T0 + 3 * H)).toMatchObject({ ok: false, grund: "stand" });
  });

  it("ohne hinterlegten, bestätigten Rückrufweg: keine Benennung (fail-closed)", async () => {
    const s = speicher();
    s.weg = "R-AAAAAAAAAAAAAAAA";
    expect(await anlegen(s)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    /* hinterlegt, aber nicht von einer zweiten Person bestätigt */
    s.weg = await rueckrufweg(s, {}, null);
    expect(await anlegen(s)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    /* Bestätigung durch dieselbe Person, die hinterlegt hat: nein */
    expect(await V.rueckrufwegBestaetigen(s, { id: s.weg, von: "betreiber:b1", ms: VORHER + H }))
      .toMatchObject({ ok: false, grund: "vier-augen" });
    expect(await anlegen(s)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    /* nur Telefon (Rückruf), keine Mailadresse — ein Postfach kann die Leitung selbst lesen */
    expect(await V.rueckrufwegHinterlegen(s, { ...BETRIEB, art: "mail", bezug: "VERTRAG-1", person: "gf", von: "b1", ms: VORHER }))
      .toMatchObject({ ok: false, grund: "angaben" });
  });

  it("Rückrufweg der Leitung selbst, von ihr hinterlegt, bestätigt oder geändert: zählt nicht", async () => {
    for (const extra of [{ person: "leitung-l1" }, { von: "leitung-l1" }]) {
      const s = speicher();
      s.weg = await rueckrufweg(s, extra);
      expect(await anlegen(s)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    }
    const t = speicher();
    t.weg = await rueckrufweg(t, {}, "leitung-l1");
    expect(await anlegen(t)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    /* Geändert durch die Leitung (Vermerk am Weg): zählt nicht mehr, auch nicht für eine schon angelegte Benennung. */
    const u = speicher();
    const a = await anlegen(u);
    const roh = JSON.parse(u.m.get(`rueckrufweg:${u.weg}`));
    u.m.set(`rueckrufweg:${u.weg}`, JSON.stringify({ ...roh, aenderungen: [{ von: "leitung-l1", ms: VORHER + 2 * H }] }));
    expect(await rueckruf(u, a.id, T0 + H)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
  });

  it("Rückrufweg erst nach der Benennung hinterlegt oder bestätigt, oder aus einem fremden Betrieb: zählt nicht", async () => {
    const s = speicher();
    s.weg = await rueckrufweg(s, { ms: T0 + H });
    expect(await anlegen(s, T0 + H)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    const t = speicher();
    t.weg = await rueckrufweg(t);
    const a = await anlegen(t);
    const spaet = await V.rueckrufwegHinterlegen(t, { ...BETRIEB, art: "telefon", bezug: "VERTRAG-2", person: "gf-2",
      von: "betreiber:b1", ms: T0 + H });
    await V.rueckrufwegBestaetigen(t, { id: spaet.id, von: "leitung-l2", ms: T0 + 2 * H });
    expect(await rueckruf(t, a.id, T0 + 3 * H, { rueckrufweg: spaet.id })).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    const fremd = await V.rueckrufwegHinterlegen(t, { ...BETRIEB, mandantId: "m2", art: "telefon", bezug: "VERTRAG-3",
      person: "gf-3", von: "betreiber:b1", ms: VORHER });
    await V.rueckrufwegBestaetigen(t, { id: fremd.id, von: "leitung-l2", ms: VORHER + H });
    expect(await rueckruf(t, a.id, T0 + 3 * H, { rueckrufweg: fremd.id })).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    expect(await rueckruf(t, a.id, T0 + 3 * H)).toMatchObject({ ok: true });
  });

  it("widerrufener Rückrufweg: die Benennung wird bzw. bleibt nicht wirksam", async () => {
    const s = speicher();
    const a = await anlegen(s);
    expect(await rueckruf(s, a.id, T0 + H)).toMatchObject({ ok: true });
    const b = await V.benennungLesen(s, a.id);
    expect(await V.benennungWirksamPruefen(s, b, T0 + 73 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
    expect(await V.rueckrufwegWiderrufen(s, { id: s.weg, von: "betreiber:b1", ms: T0 + 2 * H })).toMatchObject({ ok: true });
    expect(await V.benennungWirksamPruefen(s, b, T0 + 73 * H, UNGEBUNDEN)).toBeNull();
    const c = await anlegen(s, T0 + 3 * H);
    expect(c).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
  });

  it("Widerspruch jeder Leitung desselben Betriebs → nie wirksam; fremder Betrieb: nein", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await rueckruf(s, a.id, T0 + H);
    expect(await V.benennungWidersprechen(s, { raum: "r1", mandantId: "m2", betrieb: 0, id: a.id, von: "x", ms: T0 + 2 * H }))
      .toMatchObject({ ok: true, widersprochen: 0 });
    expect(V.benennungWirksamAb(await V.benennungLesen(s, a.id), T0 + 73 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
    expect(await V.benennungWidersprechen(s, { ...BETRIEB, id: a.id, von: "leitung-l2", ms: T0 + 2 * H }))
      .toMatchObject({ ok: true, widersprochen: 1 });
    expect(V.benennungWirksamAb(await V.benennungLesen(s, a.id), T0 + 73 * H, UNGEBUNDEN)).toBeNull();
  });

  it("Widerspruch ohne Kennung trifft alle Benennungen des Betriebs; danach kein Rückrufvermerk", async () => {
    const s = speicher();
    const a = await anlegen(s);
    const b = await anlegen(s);
    expect(await V.benennungWidersprechen(s, { ...BETRIEB, von: "leitung-l2", ms: T0 + H }))
      .toMatchObject({ ok: true, widersprochen: 2 });
    expect(await rueckruf(s, a.id, T0 + 2 * H)).toMatchObject({ ok: false });
    expect(await rueckruf(s, b.id, T0 + 2 * H)).toMatchObject({ ok: false });
  });

  it("höchstens zwei Benennungen je Betrieb (widersprochene zählen nicht)", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await anlegen(s);
    expect(await anlegen(s)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    const w2 = await rueckrufweg(s, { mandantId: "m2" });
    expect(await V.benennungAnlegen(s, { ...BETRIEB, mandantId: "m2", kennung: "c-m2", von: "leitung-l1", ms: T0 }))
      .toMatchObject({ ok: true });
    expect(w2).toBeTruthy();
    await V.benennungWidersprechen(s, { ...BETRIEB, id: a.id, von: "l", ms: T0 + H });
    expect(await anlegen(s, T0 + 2 * H)).toMatchObject({ ok: true });
  });

  it("L3: nicht binnen 72 h per Rückruf bestätigte Benennungen belegen keinen Platz mehr", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await anlegen(s);
    expect(await anlegen(s, T0 + 72 * H - 1)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    /* Ab 72 h: die unbestätigten sind verfallen — zwei neue Plätze. */
    expect(await anlegen(s, T0 + 72 * H)).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 72 * H)).toMatchObject({ ok: true });
    expect(await anlegen(s, T0 + 72 * H)).toMatchObject({ ok: false, grund: "hoechstzahl" });
    /* Eine per Rückruf bestätigte (wirksame) Benennung belegt ihren Platz dauerhaft. */
    const t = speicher();
    const b = await anlegen(t);
    expect(await rueckruf(t, b.id, T0 + H)).toMatchObject({ ok: true });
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
    expect(await rueckruf(s, a.id, T0 + H)).toMatchObject({ ok: true });
    expect(await rueckruf(s, b.id, T0 + H)).toMatchObject({ ok: true });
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
    /* Ein Rückrufweg aus einer fremden Epoche zählt ebenfalls nicht. */
    const roh = JSON.parse(s.m.get(`rueckrufweg:${s.weg}`));
    s.m.set(`rueckrufweg:${s.weg}`, JSON.stringify({ ...roh, epoche: "fremde-epoche" }));
    const t = speicher();
    t.weg = s.weg;
    t.m.set(`rueckrufweg:${s.weg}`, s.m.get(`rueckrufweg:${s.weg}`));
    expect(await anlegen(t, T0 + 3 * H)).toMatchObject({ ok: false, grund: "kein-rueckrufweg" });
    } finally { Z.wiederherstellungEpocheQuelle(undefined); }
  });

  it("andere Schlüsselepoche: nicht wirksam (zurückgespielte Sicherung)", async () => {
    const s = speicher();
    const a = await anlegen(s);
    await rueckruf(s, a.id, T0 + H);
    const b = await V.benennungLesen(s, a.id);
    const ep = b.epoche ?? "e-1";
    expect(V.benennungWirksamAb({ ...b, epoche: ep }, T0 + 73 * H, { gebunden: true, epoche: ep })).toBe(T0 + 72 * H);
    expect(V.benennungWirksamAb({ ...b, epoche: ep }, T0 + 73 * H, { gebunden: true, epoche: "e-2" })).toBeNull();
    expect(V.benennungWirksamAb({ ...b, epoche: ep }, T0 + 73 * H, { gebunden: true, epoche: null })).toBeNull();
  });

  it("Vertragsadresse (nur noch Nachricht im Vertretungsfall) nur aus `kontakt` des Betriebs, sonst null", () => {
    expect(V.vertragsadresse({ kontakt: "vertrag@beispiel.test" })).toBe("vertrag@beispiel.test");
    expect(V.vertragsadresse({ kontakt: "  Vertrag@Beispiel.test " })).toBe("vertrag@beispiel.test");
    for (const m of [null, {}, { kontakt: "" }, { kontakt: "keine adresse" }, { kontakt: "a@b" }, { email: "x@y.de" }])
      expect(V.vertragsadresse(m)).toBeNull();
  });
});

describe("Nr. 1 (Betreiberentscheidung 04.12.2026): Karenz, ein Betreiber, Vermerk in zwei Schritten", () => {
  const roh = (extra = {}) => ({ id: "R-AAAAAAAAAAAAAAAA", ...BETRIEB, art: "telefon", person: "gf", hinterlegtVon: "betreiber:b1",
    hinterlegtMs: T0 - 20 * 24 * H, bestaetigtVon: "leitung-l2", bestaetigtMs: T0 - 10 * 24 * H, aenderungen: [], widerrufen: null, ...extra });
  const pruef = (w, vorMs) => V.rueckrufwegGeeignet(w, { ...BETRIEB, vorMs, ausgeschlossen: ["leitung-l1"], ep: UNGEBUNDEN });

  it("Karenz: geeignet erst RUECKRUFWEG_KARENZ_MS (7 Tage) nach der Bestätigung — genau an der Grenze ja, davor nein", () => {
    expect(V.RUECKRUFWEG_KARENZ_MS).toBe(7 * 24 * H);
    const w = roh();
    expect(pruef(w, w.bestaetigtMs + V.RUECKRUFWEG_KARENZ_MS)).toBe(true);
    expect(pruef(w, w.bestaetigtMs + V.RUECKRUFWEG_KARENZ_MS - 1)).toBe(false);
  });

  it("zwei Betreiber-Kennungen bestätigen keinen Weg (es gibt nur einen Betreiber)", () => {
    expect(pruef(roh({ bestaetigtVon: "betreiber:b2" }), T0)).toBe(false);
    expect(pruef(roh(), T0)).toBe(true);
  });

  it("Vermerk ohne Betreiber oder Gegenzeichnung durch einen Betreiber: nie wirksam; zwei Schritte über Vormerken", async () => {
    const s = speicher();
    const a = await anlegen(s);
    expect(await rueckruf(s, a.id, T0 + H, { verifiziertVon: "leitung-l3" })).toMatchObject({ ok: false, grund: "kein-betreiber" });
    expect(await rueckruf(s, a.id, T0 + H, { zweitesAugeVon: "betreiber:b2" })).toMatchObject({ ok: false, grund: "zweiter-betreiber" });
    /* Ein alter Vermerk ohne Betreiber (etwa aus einem älteren Stand) macht die Benennung nicht wirksam. */
    const b0 = await V.benennungLesen(s, a.id);
    const alt = { ...b0, rueckruf: { rueckrufweg: s.weg, person: "vertragspartner-gf", verifiziertVon: "leitung-l3",
      zweitesAugeVon: "leitung-l2", ms: T0 + H } };
    expect(V.benennungWirksamAb(alt, T0 + 73 * H, UNGEBUNDEN)).toBeNull();
    /* Gegenzeichnen ohne Vormerken: kein-vermerk; Vormerken nur durch den Betreiber. */
    expect(await V.benennungGegenzeichnen(s, { id: a.id, von: "leitung-l2", ms: T0 + H })).toMatchObject({ ok: false, grund: "kein-vermerk" });
    expect(await V.benennungRueckrufVormerken(s, { id: a.id, rueckrufweg: s.weg, von: "leitung-l2", ms: T0 + H }))
      .toMatchObject({ ok: false, grund: "kein-betreiber" });
    expect(await V.benennungRueckrufVormerken(s, { id: a.id, rueckrufweg: s.weg, von: "betreiber:b1", ms: T0 + H }))
      .toMatchObject({ ok: true });
    expect(V.benennungWirksamAb(await V.benennungLesen(s, a.id), T0 + 73 * H, UNGEBUNDEN)).toBeNull();
    expect(await V.benennungGegenzeichnen(s, { id: a.id, von: "leitung-l1", ms: T0 + 2 * H })).toMatchObject({ ok: false, grund: "selbst" });
    expect(await V.benennungGegenzeichnen(s, { id: a.id, von: "leitung-l2", ms: T0 + 2 * H })).toMatchObject({ ok: true });
    const b = await V.benennungLesen(s, a.id);
    expect(b.rueckruf).toMatchObject({ verifiziertVon: "betreiber:b1", zweitesAugeVon: "leitung-l2" });
    expect(b.rueckrufVorgemerkt).toBeNull();
    expect(await V.benennungWirksamPruefen(s, b, T0 + 73 * H, UNGEBUNDEN)).toBe(T0 + 72 * H);
  });

  it("Review W46 (b): die Gegenzeichnung liest den Betreibervermerk unter der Sperre (nicht einen älteren Stand)", async () => {
    const s = speicher();
    const a = await anlegen(s);
    const weg1 = s.weg;
    const weg2 = await rueckrufweg(s, { person: "gf-zwei" });
    expect(await V.benennungRueckrufVormerken(s, { id: a.id, rueckrufweg: weg1, von: "betreiber:b1", ms: T0 + H }))
      .toMatchObject({ ok: true });
    /* Nach dem ERSTEN Lesen der Benennung ändert ein zweiter Vermerk des Betreibers den Weg (wie ein paralleler Aufruf). */
    const schluessel = `vertretung:${a.id}`;
    const get = s.get.bind(s);
    let erst = true;
    s.get = async (k) => {
      const v = await get(k);
      if (k === schluessel && erst) {
        erst = false;
        const roh = JSON.parse(s.m.get(k));
        s.m.set(k, JSON.stringify({ ...roh, rueckrufVorgemerkt: { ...roh.rueckrufVorgemerkt, rueckrufweg: weg2 } }));
      }
      return v;
    };
    expect(await V.benennungGegenzeichnen(s, { id: a.id, von: "leitung-l2", ms: T0 + 2 * H })).toMatchObject({ ok: true });
    expect((await V.benennungLesen(s, a.id)).rueckruf).toMatchObject({ rueckrufweg: weg2, person: "gf-zwei" });
  });
});
