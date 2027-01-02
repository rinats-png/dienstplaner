/* ==========================================================================
   E7-W: KONTOWIEDERHERSTELLUNG MIT HINTERLEGTER VERTRETUNG — KERN (ohne HTTP)

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md. Der Kern (lib/kontowiederherstellung.mjs) kennt die Vertretung nur,
   wenn der Aufrufer `vertretung` übergibt (Schalter CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG) UND der Fall bei der
   Eröffnung als Vertretungsfall vermerkt wurde. Geprüft:
     - Zählregel: n Leitungen außer dem Träger → höchstens max(0, 2 − n) Vertretungen; n ≥ 2: keine
     - genau zwei Freigaben; eine Vertretung allein reicht nie; zwei Vertretungen nur ohne weitere Leitung
     - Freigabe (Token) frühestens 24 h nach der Eröffnung; der Vertretungsfall läuft 48 h
     - nie „schriftlich"; Benennung und Faktor müssen VOR der Eröffnung wirksam sein
     - keine Selbstfreigabe; ohne `vertretung` (Schalter aus) ist die Rolle `freigabe` ein Nein wie bisher
     - ändert sich die Zahl der Leitungen, verfällt eine nicht mehr zählende Vertretungsfreigabe
   Feste Uhr: alle Zeitpunkte als `ms` (keine Serveruhr).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.CENTRIC_PFEFFER = "pfeffer-e7w-kern-0123456789abcdef";
const TMP = mkdtempSync(path.join(tmpdir(), "centric-e7w-kern-"));
process.env.CENTRIC_DATEN = path.join(TMP, "daten");
process.env.CENTRIC_ZUSTAND = path.join(TMP, "zustand");
/* L4: Die Sonderregeln des Vertretungsfalls (48 h, 24-h-Wartefrist, nie „schriftlich") richten sich nach dem
   Schalterstand im Moment der Prüfung — für die Tests unten ist er an; „Schalter aus" schaltet ihn gezielt ab. */
const schalterAn = () => { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1"; process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
  process.env.CENTRIC_ABLOESEBUCH = "true"; };
const schalterAus = () => { delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG; };
schalterAn();

const T0 = Date.UTC(2026, 10, 10, 8, 0, 0);
const MIN = 60 * 1000;
const H = 60 * MIN;

let KW;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  KW = await import("../server/lib/kontowiederherstellung.mjs");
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

const TRAEGER = { id: "traeger-e7w", kennung: "k-traeger", schluessel: "s-traeger", person: "t1", raum: "r1",
  mandantId: "m1", betrieb: 0, rolle: "leitung" };
const LANGE_VORHER = Date.UTC(2026, 0, 1);
const leitung = (n, extra = {}) => ({ kennung: `k-l${n}`, schluessel: `s-l${n}`, person: `l${n}`, raum: "r1",
  mandantId: "m1", betrieb: 0, rolle: "leitung", einheiten: [`e${n}`], faktorAktiviertMs: LANGE_VORHER, ...extra });
const vertretung = (n, extra = {}) => ({ kennung: `k-v${n}`, schluessel: `s-v${n}`, person: `vertretung:v${n}`, raum: "r1",
  mandantId: "m1", betrieb: 0, rolle: "freigabe", einheiten: [], faktorAktiviertMs: LANGE_VORHER,
  vertretungWirksamAbMs: LANGE_VORHER, benanntVon: `benenner-v${n}`, ...extra });
/* Die Prüfung früherer Freigaben meldet für eine Vertretung den jetzigen Wirksamkeitszeitpunkt ihrer Benennung. */
const gueltig = async (fr) => (fr.rolle === "freigabe"
  ? { vertretungWirksamAbMs: fr.vertretungWirksamAbMs, benanntVon: fr.benanntVon } : true);
const passt = async () => true;
const mitLeitungen = (n) => ({ leitungen: async () => n });

async function eroeffnet(store, { vertretungsfall = true, ms = T0 } = {}) {
  const r = await KW.fallEroeffnen(store, { traeger: TRAEGER, faktorKennung: "g:gen1:x", ms,
    ...(vertretungsfall ? { vertretung: true } : {}) });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r;
}
const freigeben = (store, fall, w, ms, opt = {}) => KW.fallFreigeben(store, { fall, freigebender: w,
  verfahren: "persoenlich", ms, nochGueltig: gueltig, identitaetPassend: passt, ...opt });

describe("E7-W Zählregel (rein)", () => {
  it("n Leitungen außer dem Träger → erlaubte Vertretungen", () => {
    expect(KW.vertretungenErlaubt(0)).toBe(2);
    expect(KW.vertretungenErlaubt(1)).toBe(1);
    expect(KW.vertretungenErlaubt(2)).toBe(0);
    expect(KW.vertretungenErlaubt(7)).toBe(0);
    /* fail-closed: unbekannt zählt wie „genug Leitungen" — keine Vertretung. */
    for (const x of [NaN, -1, 1.5, null, undefined, "0", Infinity]) expect(KW.vertretungenErlaubt(x)).toBe(0);
  });
  it("Konstanten: Rolle, Wartefrist 24 h, Vertretungsfall 48 h", () => {
    expect(KW.VERTRETUNG_ROLLE).toBe("freigabe");
    expect(KW.VERTRETUNG_WARTEFRIST_MS).toBe(24 * H);
    expect(KW.VERTRETUNG_ANTRAG_FRIST_MS).toBe(48 * H);
  });
});

describe("E7-W Kern: Schalter aus (ohne `vertretung`) — Verhalten wie bisher", () => {
  it("Rolle freigabe gibt nie frei, auch im Vertretungsfall", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await freigeben(s, fall, vertretung(1), T0 + 25 * H);
    expect(r).toMatchObject({ ok: false, grund: "rolle" });
  });
  it("gewöhnlicher Fall: Frist 24 h, bisMs wie bisher", async () => {
    const s = speicher();
    const r = await eroeffnet(s, { vertretungsfall: false });
    expect(r.bisMs).toBe(T0 + 24 * H);
  });
});

describe("E7-W Kern: eine weitere Leitung (n = 1)", () => {
  it("Leitung + Vertretung → frühestens 24 h nach Eröffnung freigegeben", async () => {
    const s = speicher();
    const r0 = await eroeffnet(s);
    expect(r0.bisMs).toBe(T0 + 48 * H);
    const opt = { vertretung: mitLeitungen(1) };
    expect(await freigeben(s, r0.fall, leitung(1), T0 + H, opt)).toMatchObject({ ok: true, stand: "teilfreigegeben" });
    const frueh = await freigeben(s, r0.fall, vertretung(1), T0 + 24 * H - 1, opt);
    expect(frueh).toMatchObject({ ok: false, grund: "wartefrist" });
    const r = await freigeben(s, r0.fall, vertretung(1), T0 + 24 * H, opt);
    expect(r).toMatchObject({ ok: true, stand: "freigegeben" });
    expect(r.bisMs).toBe(T0 + 24 * H + 15 * MIN);
  });
  it("zwei Vertretungen allein reichen nicht (die Leitung muss dabei sein)", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(1) };
    expect(await freigeben(s, fall, vertretung(1), T0 + H, opt)).toMatchObject({ ok: true, stand: "teilfreigegeben" });
    expect(await freigeben(s, fall, vertretung(2), T0 + 25 * H, opt)).toMatchObject({ ok: false, grund: "vertretung-zaehlt-nicht" });
  });
  it("nie „schriftlich“ im Vertretungsfall — auch nicht für die Leitung", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await freigeben(s, fall, leitung(1), T0 + H, { vertretung: mitLeitungen(1), verfahren: "schriftlich" });
    expect(r).toMatchObject({ ok: false, grund: "verfahren-vertretung" });
  });
});

describe("E7-W Kern: „Rückruf“ im Vertretungsfall nur über einen hinterlegten Rückrufweg (Betreiberentscheidung 03.12. abends)", () => {
  /* Der Aufrufer prüft den Weg (rueckrufwegPruefen); hier eine Attrappe, die nur „R-GUT“ gelten lässt und mitschreibt. */
  const geprueft = [];
  const pruefer = async (id, f, fr) => { geprueft.push({ id, fall: f.fall, person: fr.person }); return id === "R-GUT"; };
  it("ohne Weg, mit ungeeignetem Weg oder ohne Prüfung: nein — persönlich bleibt möglich", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(1), verfahren: "rueckruf" };
    expect(await freigeben(s, fall, leitung(1), T0 + H, opt)).toMatchObject({ ok: false, grund: "rueckruf-ohne-weg" });
    expect(await freigeben(s, fall, leitung(1), T0 + H, { ...opt, rueckrufweg: "R-GUT" }))
      .toMatchObject({ ok: false, grund: "rueckruf-ohne-weg" });
    expect(await freigeben(s, fall, leitung(1), T0 + H, { ...opt, rueckrufweg: "R-SCHLECHT", rueckrufwegPruefen: pruefer }))
      .toMatchObject({ ok: false, grund: "rueckruf-ohne-weg" });
    expect(await freigeben(s, fall, leitung(1), T0 + H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: true, stand: "teilfreigegeben" });
  });
  it("mit geeignetem Weg: zählt, der Weg steht in der Freigabe; wird er ungeeignet, verfällt die Freigabe", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(1), verfahren: "rueckruf", rueckrufweg: "R-GUT", rueckrufwegPruefen: pruefer };
    expect(await freigeben(s, fall, leitung(1), T0 + H, opt)).toMatchObject({ ok: true, stand: "teilfreigegeben" });
    expect(geprueft.at(-1)).toMatchObject({ id: "R-GUT", fall, person: "l1" });
    const roh = JSON.parse([...s.m.entries()].find(([k]) => k.includes(fall))[1]);
    expect(roh.freigaben[0]).toMatchObject({ verfahren: "rueckruf", rueckrufweg: "R-GUT" });
    /* Der Weg gilt nicht mehr (widerrufen): die frühere Rückruf-Freigabe verfällt bei der nächsten Freigabe. */
    const danach = { ...opt, rueckrufwegPruefen: async () => false, verfahren: "persoenlich" };
    const r = await freigeben(s, fall, vertretung(1), T0 + 25 * H, danach);
    expect(r).toMatchObject({ ok: true, stand: "teilfreigegeben", verfallen: 1 });
  });
  it("gewöhnlicher Fall: „Rückruf“ wie bisher ohne Weg", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s, { vertretungsfall: false });
    expect(await freigeben(s, fall, leitung(1), T0 + H, { verfahren: "rueckruf" })).toMatchObject({ ok: true, stand: "teilfreigegeben" });
  });
});

describe("E7-W Kern: Träger ist die einzige Leitung (n = 0)", () => {
  it("eine Vertretung allein reicht nie; zwei Vertretungen nach 24 h", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(0) };
    expect(await freigeben(s, fall, vertretung(1), T0 + H, opt)).toMatchObject({ ok: true, stand: "teilfreigegeben" });
    expect(await freigeben(s, fall, vertretung(2), T0 + 26 * H, opt)).toMatchObject({ ok: true, stand: "freigegeben" });
  });
  it("dieselbe Vertretung zweimal: nein", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(0) };
    await freigeben(s, fall, vertretung(1), T0 + H, opt);
    expect(await freigeben(s, fall, vertretung(1, { kennung: "k-v1b", schluessel: "s-v1b" }), T0 + 26 * H, opt))
      .toMatchObject({ ok: false, grund: "schon-freigegeben" });
  });
  it("Selbstfreigabe: der Zugang des Trägers in der Rolle freigabe zählt nicht", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await freigeben(s, fall, vertretung(1, { kennung: TRAEGER.kennung }), T0 + H, { vertretung: mitLeitungen(0) });
    expect(r).toMatchObject({ ok: false, grund: "selbst" });
  });
});

describe("E7-W Kern: Vertretung bei zwei Leitungen und weitere Bremsen", () => {
  it("n = 2: die Vertretung zählt nicht", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, vertretung(1), T0 + H, { vertretung: mitLeitungen(2) }))
      .toMatchObject({ ok: false, grund: "vertretung-zaehlt-nicht" });
  });
  it("fail-closed: unlesbare Zahl der Leitungen → die Vertretung zählt nicht", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, vertretung(1), T0 + H, { vertretung: { leitungen: async () => NaN } }))
      .toMatchObject({ ok: false, grund: "vertretung-zaehlt-nicht" });
  });
  it("Vertretung in einem gewöhnlichen Fall (nicht als Vertretungsfall eröffnet): nein", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s, { vertretungsfall: false });
    expect(await freigeben(s, fall, vertretung(1), T0 + H, { vertretung: mitLeitungen(0) }))
      .toMatchObject({ ok: false, grund: "rolle" });
  });
  it("Benennung erst nach der Eröffnung wirksam: nein", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await freigeben(s, fall, vertretung(1, { vertretungWirksamAbMs: T0 }), T0 + H, { vertretung: mitLeitungen(0) });
    expect(r).toMatchObject({ ok: false, grund: "benennung-nach-eroeffnung" });
    const ohne = await freigeben(s, fall, vertretung(2, { vertretungWirksamAbMs: undefined }), T0 + H, { vertretung: mitLeitungen(0) });
    expect(ohne).toMatchObject({ ok: false, grund: "benennung-nach-eroeffnung" });
  });
  it("Faktor der Vertretung erst nach der Eröffnung: nein", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await freigeben(s, fall, vertretung(1, { faktorAktiviertMs: T0 + MIN }), T0 + H, { vertretung: mitLeitungen(0) });
    expect(r).toMatchObject({ ok: false, grund: "faktor-nach-eroeffnung" });
  });
  it("kommt eine zweite Leitung hinzu, verfällt die Vertretungsfreigabe", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    await freigeben(s, fall, vertretung(1), T0 + H, { vertretung: mitLeitungen(1) });
    const r = await freigeben(s, fall, leitung(1), T0 + 25 * H, { vertretung: mitLeitungen(2) });
    expect(r).toMatchObject({ ok: true, stand: "teilfreigegeben", verfallen: 1 });
  });
  it("frühere Vertretungsfreigabe ohne bestätigte Benennung (Prüfung meldet nur true) verfällt", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(0) };
    await freigeben(s, fall, vertretung(1), T0 + H, opt);
    const r = await freigeben(s, fall, vertretung(2), T0 + 26 * H, { ...opt, nochGueltig: async () => true });
    expect(r).toMatchObject({ ok: true, stand: "teilfreigegeben", verfallen: 1 });
  });
  it("Vertretungsfall läuft nach 48 h ab", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(0) };
    await freigeben(s, fall, vertretung(1), T0 + H, opt);
    expect(await freigeben(s, fall, vertretung(2), T0 + 48 * H, opt)).toMatchObject({ ok: false, grund: "stand:abgelaufen" });
  });
  it("Token im Vertretungsfall endet spätestens mit dem Fall (48 h)", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const opt = { vertretung: mitLeitungen(0) };
    await freigeben(s, fall, vertretung(1), T0 + H, opt);
    const r = await freigeben(s, fall, vertretung(2), T0 + 48 * H - 5 * MIN, opt);
    expect(r).toMatchObject({ ok: true, stand: "freigegeben" });
    expect(r.bisMs).toBe(T0 + 48 * H);
  });
  it("Ablehnung durch eine Vertretung im Vertretungsfall ist möglich (Endzustand)", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await KW.fallAblehnen(s, { fall, freigebender: vertretung(1), grund: "nicht-veranlasst", ms: T0 + H,
      identitaetPassend: passt, vertretung: mitLeitungen(0) });
    expect(r).toMatchObject({ ok: true, stand: "abgelehnt" });
  });
  it("Ablehnung durch eine Vertretung ohne `vertretung` (Schalter aus): nein", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await KW.fallAblehnen(s, { fall, freigebender: vertretung(1), grund: "nicht-veranlasst", ms: T0 + H,
      identitaetPassend: passt });
    expect(r).toMatchObject({ ok: false, grund: "rolle" });
  });
});

describe("Review W46 (HOCH): keine Selbstfreigabe über die Benennung (Kern)", () => {
  it("Nachprüfung (i): Ablehnungen von Leitung l1 und der von l1 benannten Vertretung zählen als EINE Person (keine Sperre)", async () => {
    const ablehnen = (st, fall, w, ms) => KW.fallAblehnen(st, { fall, freigebender: w, grund: "nicht-veranlasst", ms,
      identitaetPassend: passt, vertretung: mitLeitungen(1) });
    const s = speicher();
    const f1 = (await eroeffnet(s)).fall;
    expect(await ablehnen(s, f1, leitung(1), T0 + H)).toMatchObject({ ok: true, stand: "abgelehnt" });
    const f2 = (await eroeffnet(s, { ms: T0 + 2 * H })).fall;
    expect(await ablehnen(s, f2, vertretung(1, { benanntVon: "l1" }), T0 + 3 * H)).toMatchObject({ ok: true });
    /* dieselbe Person hinter beiden Ablehnungen: der Träger kann neu eröffnen */
    await eroeffnet(s, { ms: T0 + 4 * H });
    /* Gegenprobe: von einer anderen Person benannt — zwei Personen, gesperrt */
    const s2 = speicher();
    const g1 = (await eroeffnet(s2)).fall;
    expect(await ablehnen(s2, g1, leitung(1), T0 + H)).toMatchObject({ ok: true });
    const g2 = (await eroeffnet(s2, { ms: T0 + 2 * H })).fall;
    expect(await ablehnen(s2, g2, vertretung(1, { benanntVon: "lx" }), T0 + 3 * H)).toMatchObject({ ok: true });
    expect(await KW.fallEroeffnen(s2, { traeger: TRAEGER, faktorKennung: "g:gen1:x", ms: T0 + 4 * H, vertretung: true }))
      .toMatchObject({ ok: false, grund: "gesperrt" });
  });

  it("vom Träger benannt oder ohne benennende Person: nie", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, vertretung(1, { benanntVon: "t1" }), T0 + 25 * H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: false, grund: "selbst-benannt" });
    expect(await freigeben(s, fall, vertretung(1, { benanntVon: undefined }), T0 + 25 * H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: false, grund: "selbst-benannt" });
  });
  it("Leitung l1 und die von l1 benannte Vertretung: nein (beide Reihenfolgen)", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, leitung(1), T0 + H, { vertretung: mitLeitungen(1) })).toMatchObject({ ok: true });
    expect(await freigeben(s, fall, vertretung(1, { benanntVon: "l1" }), T0 + 25 * H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: false, grund: "selbst-benannt" });
    const s2 = speicher();
    const f2 = (await eroeffnet(s2)).fall;
    expect(await freigeben(s2, f2, vertretung(1, { benanntVon: "l1" }), T0 + H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: true });
    expect(await freigeben(s2, f2, leitung(1), T0 + 25 * H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: false, grund: "selbst-benannt" });
  });
  it("zwei Vertretungen derselben benennenden Person: nein", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, vertretung(1, { benanntVon: "lx" }), T0 + H, { vertretung: mitLeitungen(0) }))
      .toMatchObject({ ok: true });
    expect(await freigeben(s, fall, vertretung(2, { benanntVon: "lx" }), T0 + 25 * H, { vertretung: mitLeitungen(0) }))
      .toMatchObject({ ok: false, grund: "selbst-benannt" });
  });
  it("die benennende Person einer früheren Vertretungsfreigabe ändert sich: die Freigabe verfällt", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, vertretung(1), T0 + H, { vertretung: mitLeitungen(1) })).toMatchObject({ ok: true });
    const anders = async (fr) => (fr.rolle === "freigabe"
      ? { vertretungWirksamAbMs: fr.vertretungWirksamAbMs, benanntVon: "jemand-anders" } : true);
    const r = await freigeben(s, fall, leitung(1), T0 + 25 * H, { vertretung: mitLeitungen(1), nochGueltig: anders });
    expect(r).toMatchObject({ ok: true, stand: "teilfreigegeben" });
  });
});

describe("E7-W Kern L4: Schalter nach der Eröffnung ausgeschaltet — die gewöhnlichen Regeln gelten", () => {
  const ohneSchalter = async (arbeit) => { schalterAus(); try { return await arbeit(); } finally { schalterAn(); } };
  it("Review W46 (c): ohne CENTRIC_ABLOESEBUCH=true gelten die Sonderregeln nicht (Z10 zu) — Frist 24 h", async () => {
    const s = speicher();
    await eroeffnet(s);
    const f = JSON.parse([...s.m.entries()].find(([k]) => k.startsWith("verlustfall:F-"))[1]);
    expect(KW.wirksamerStand(f, T0 + 30 * H, { gebunden: false })).toBe("offen");
    delete process.env.CENTRIC_ABLOESEBUCH;
    try { expect(KW.wirksamerStand(f, T0 + 30 * H, { gebunden: false })).toBe("abgelaufen"); }
    finally { schalterAn(); }
  });
  it("„schriftlich“ ist wieder möglich (Träger benachrichtigt, G-3 erfüllt)", async () => {
    const s = speicher();
    const r0 = await KW.fallEroeffnen(s, { traeger: TRAEGER, faktorKennung: "g:gen1:x", ms: T0, vertretung: true,
      benachrichtigung: ["mail"] });
    expect(r0.ok).toBe(true);
    const { fall } = r0;
    expect(await KW.fallZustellungVermerken(s, { traegerId: TRAEGER.id, fall, kanaele: ["mail"] })).toMatchObject({ ok: true });
    /* Schalter an: im Vertretungsfall nie „schriftlich" — auch mit Benachrichtigung. */
    expect(await freigeben(s, fall, leitung(1), T0 + H, { verfahren: "schriftlich", vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: false, grund: "verfahren-vertretung" });
    const r = await ohneSchalter(() => freigeben(s, fall, leitung(1), T0 + H, { verfahren: "schriftlich" }));
    expect(r).toMatchObject({ ok: true, stand: "teilfreigegeben" });
  });
  it("keine 24-h-Wartefrist: zwei Leitungen geben sofort frei; Token endet spätestens nach 24 h", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    const r = await ohneSchalter(async () => {
      expect(await freigeben(s, fall, leitung(1), T0 + H)).toMatchObject({ ok: true, stand: "teilfreigegeben" });
      return freigeben(s, fall, leitung(2), T0 + 24 * H - 5 * MIN);
    });
    expect(r).toMatchObject({ ok: true, stand: "freigegeben" });
    expect(r.bisMs).toBe(T0 + 24 * H);
  });
  it("Frist 24 h statt 48 h: nach 24 h abgelaufen, kein laufender Fall mehr", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    await ohneSchalter(async () => {
      expect(await freigeben(s, fall, leitung(1), T0 + 30 * H)).toMatchObject({ ok: false, grund: "stand:abgelaufen" });
      expect(await KW.laufenderFall(s, TRAEGER.id, T0 + 30 * H)).toBeFalsy();
    });
    /* Wieder an: der Fall ist schon als abgelaufen festgehalten (Endzustand) — er lebt nicht wieder auf. */
    expect(await freigeben(s, fall, leitung(1), T0 + 31 * H)).toMatchObject({ ok: false });
  });
  it("Schalter mitten im Fall ausgeschaltet: die Vertretungsfreigabe fällt weg", async () => {
    const s = speicher();
    const { fall } = await eroeffnet(s);
    expect(await freigeben(s, fall, vertretung(1), T0 + H, { vertretung: mitLeitungen(1) }))
      .toMatchObject({ ok: true, stand: "teilfreigegeben" });
    /* Aus: der Aufrufer übergibt keine Zählung (vertretung: null) — wie verlustAktion bei Schalter aus. */
    const r = await ohneSchalter(() => freigeben(s, fall, leitung(1), T0 + 2 * H));
    expect(r).toMatchObject({ ok: true, stand: "teilfreigegeben", verfallen: 1 });
  });
});

describe("E7-W Rolle `freigabe` im Rechtemodell (wörtliche Sonde)", () => {
  it("keine bekannte, keine vergebbare Rolle, kein Recht, kein Schreiben", async () => {
    const R = await import("../server/lib/rechte.mjs");
    expect(R.VERTRETUNG_ROLLE).toBe("freigabe");
    expect(KW.VERTRETUNG_ROLLE).toBe(R.VERTRETUNG_ROLLE);
    expect(R.VERTRETUNG_RECHTE).toEqual([]);
    expect(R.rolleBekannt("freigabe")).toBe(false);
    expect(R.sitzungsRolleBekannt("freigabe")).toBe(false);
    expect(R.rolleVergebbar("freigabe")).toBe(false);
    expect(Object.keys(R.MATRIX)).not.toContain("freigabe");
    for (const recht of ["plan.view.own", "plan.view.all", "staff.view", "org.edit", "roles.assign", "plan.publish", "audit.view"])
      expect(R.darf("freigabe", recht)).toBe(false);
    expect(R.schreibumfang("freigabe")).toBe(R.SCHREIBEN_NEIN);
    expect(R.darfPlanFreigeben("freigabe")).toBe(false);
  });
  it("RECHTEMATRIX.md trägt die Zeilen wörtlich", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const text = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "RECHTEMATRIX.md"), "utf8");
    expect(text).toContain("| Rolle `freigabe` (Zugangscode der Vertretung, über `POST /api/anmelden`) |");
    for (const w of ["/api/vertretung/benennen", "/api/vertretung/bestaetigen", "/api/vertretung/widersprechen"])
      expect(text).toContain(`\`POST ${w}\``);
  });
});
