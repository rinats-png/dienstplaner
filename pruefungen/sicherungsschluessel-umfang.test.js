/* ==========================================================================
   Nr. 46 — Umfang, Zweck, zweiter Faktor und Mitteilung beim Sicherungsschlüssel

   - Ohne Angabe: Umfang „betrieb", Zweck „datensicherung", kein zweiter Faktor; die Vollausgabe liefert den Katalog
     der Leitung (keine Personaldaten anderer Personen).
   - Umfang „personal": nur mit Zweck und frischem Code aus der App; ohne eingerichteten Faktor 403 (einrichten),
     Schlüssel im Umfang „betrieb" bleibt möglich. Eine bestandene Bestätigung gilt fünf Minuten für dieselbe Sitzung.
   - Laufzeit je Zweck begrenzt.
   - Einmaliger Zweck: Mitteilung an jede aktive Person (ohne Anlass im Wortlaut); Lohnabrechnung: keine Mitteilung.
   - Ältere Schlüssel ohne Umfang behalten ihren Katalog (laufende Sicherungen fallen nicht aus).
   Aufruf: npx vitest run pruefungen/sicherungsschluessel-umfang.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { aufbauen, hash } from "./hilfen/szenario.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;
const JETZT = Date.parse("2027-03-01T09:00:00Z");
let Z, ZF, BZ, SK, MT;
let ms = JETZT;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  Z = await aufbauen("skumfang");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  SK = await import("../server/lib/sicherungsschluessel.mjs");
  MT = await import("../server/lib/mitteilungen.mjs");
}, LIMIT);
afterAll(async () => { vi.useRealTimers(); await Z.abbauen(); });
beforeEach(async () => { await Z.taktLeeren(); });

const anlegen = (token, rumpf = {}) => Z.bearer(Z.daten, "/api/sicherungsschluessel", token, { methode: "POST", rumpf });
const vollausgabe = (roh, qs = "") => Z.bearer(Z.daten, qs ? `/api/vollausgabe?${qs}` : "/api/vollausgabe", roh);
const satz = (roh) => Z.ablageArbeit().get(`sk:${hash(roh)}`, { type: "json" });
const vollausgabeZeilen = async () => {
  const { blobs } = await Z.ablageSpur().list({ prefix: `${new Date().toISOString().slice(0, 10)}/vollausgabe/` });
  return Promise.all(blobs.map((b) => Z.ablageSpur().get(b.key, { type: "json" })));
};
const nachrichten = async (raum) => (await Z.B.bestandLesen(Z.laden(), raum)).bestand.mandanten[0].nachrichten || [];

/** Leitung p_1 über einen Zugangscode; mit `faktor` ein eingerichteter zweiter Faktor und ein Codegeber. */
async function leitung(was, { faktor = false } = {}) {
  const raum = Z.raum(was);
  await Z.betriebAnlegen(raum);
  const g = (await Z.B.bestandLesen(Z.laden(), raum)).bestand;
  g.mandanten[0].personen = g.mandanten[0].personen.map((p) => (p.id === "p_2" ? { ...p, iban: "DE00SYNTHETISCH" } : p));
  await Z.B.bestandSchreiben(Z.laden(), raum, g, { durch: "Pruefung" });
  const konto = await Z.zugangskonto(raum, { rolle: "leitung", person: "p_1" });
  let code = () => "000000";
  if (faktor) {
    const id = BZ.rollenZweifaktorId(konto);
    const ein = await ZF.zweifaktorBeginnen(Z.laden(), id, { name: "Leitung" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    await ZF.zweifaktorBestaetigen(Z.laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  }
  const s = await Z.S.sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "p_1", betrieb: 0, konto, name: "Leitung",
    ...(faktor ? { zweifaktor: true } : {}) }, 24 * 3600 * 1000);
  return { raum, token: s.token, code };
}

describe("Angaben (rein)", () => {
  it("ohne Angabe: betrieb/datensicherung; Personaldaten nur mit Zweck; Laufzeit je Zweck", () => {
    expect(SK.skAnlageLesen({})).toMatchObject({ ok: true, umfang: "betrieb", zweck: "datensicherung", tage: 90 });
    expect(SK.skAnlageLesen({ tage: 365 })).toMatchObject({ ok: true, tage: 180 });   // seit 15.12.2026 höchstens 180
    expect(SK.skAnlageLesen({ umfang: "personal" }).ok).toBe(false);
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "datensicherung" }).ok).toBe(false);
    expect(SK.skAnlageLesen({ umfang: "betrieb", zweck: "lohnabrechnung" }).ok).toBe(false);
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "lohnabrechnung", tage: 365 })).toMatchObject({ ok: true, tage: 90 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "anbieterwechsel" })).toMatchObject({ ok: true, tage: 14 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "einzelfall" }).ok, "Anlass Pflicht").toBe(false);
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "einzelfall", anmerkung: "x".repeat(121) }).ok).toBe(false);
    expect(SK.skAnlageLesen({ umfang: "alles" }).ok).toBe(false);
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "__proto__" }).ok).toBe(false);
  });
  it("die Mitteilung ist dem Server vorbehalten", () => {
    expect(MT.nurVomServer({ id: "n-pexport-abc-p_1" })).toBe(true);
    expect(MT.nurVomServer({ id: "x", art: "personalexportEingerichtet" })).toBe(true);
  });
});

describe("Anlegen und Vollausgabe", () => {
  it("ohne Angabe: Umfang betrieb, kein Faktor nötig, Vollausgabe ohne Personaldaten", async () => {
    const l = await leitung("ohne");
    const a = await anlegen(l.token, { tage: 30 });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    expect(a.daten).toMatchObject({ umfang: "betrieb", zweck: "datensicherung", tage: 30 });
    expect(await satz(a.daten.schluessel)).toMatchObject({ umfang: "betrieb", zweck: "datensicherung" });
    const v = await vollausgabe(a.daten.schluessel);
    expect(v.status).toBe(200);
    expect(v.daten.inhalt).toBe("leitung");
    expect(v.daten).toMatchObject({ personaldaten: false, zweck: "datensicherung" });
    expect(v.daten.bestand.mandanten[0].personen.some((p) => "iban" in p), "keine Bankangaben").toBe(false);
    expect((await vollausgabeZeilen()).map((z) => z.zusatz)).toContain("Schlüssel · betrieb · datensicherung · m1");
    expect(await nachrichten(l.raum), "keine Mitteilung").toEqual([]);
  }, LIMIT);

  it("Personaldaten ohne eingerichteten Faktor: 403 einrichten, kein Schlüssel", async () => {
    const l = await leitung("ohnefaktor");
    const a = await anlegen(l.token, { umfang: "personal", zweck: "lohnabrechnung" });
    expect(a.status).toBe(403);
    expect(a.daten.zweifaktor).toBe("einrichten");
    expect((await anlegen(l.token)).status, "Umfang betrieb bleibt möglich").toBe(200);
  }, LIMIT);

  it("Personaldaten mit frischem Code; fünf Minuten wiederverwendbar; danach wieder Code", async () => {
    const l = await leitung("lohn", { faktor: true });
    expect((await anlegen(l.token, { umfang: "personal", zweck: "lohnabrechnung" })).status, "ohne Code").toBe(403);
    expect((await anlegen(l.token, { umfang: "personal", zweck: "lohnabrechnung", zweifaktor: "123456" })).status).not.toBe(200);
    const a = await anlegen(l.token, { umfang: "personal", zweck: "lohnabrechnung", tage: 365, zweifaktor: l.code() });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    expect(a.daten).toMatchObject({ umfang: "personal", zweck: "lohnabrechnung", tage: 90 });
    const vOhne = await vollausgabe(a.daten.schluessel);
    expect(vOhne.status).toBe(403);
    expect(vOhne.daten.code).toBe("BETREIBER_FREIGABE_FEHLT");
    const vaLohn = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: l.raum, mandantId: "m1" });
    const v = await vollausgabe(a.daten.schluessel, vaLohn.qs);
    expect(v.status, JSON.stringify(v.daten)).toBe(200);
    expect(v.daten).toMatchObject({ inhalt: "sicherung", personaldaten: true, zweck: "lohnabrechnung" });
    expect((await vollausgabeZeilen()).map((z) => z.zusatz)).toContain("Schlüssel · personal · lohnabrechnung · m1");
    expect(v.daten.bestand.mandanten[0].personen.find((p) => p.id === "p_2").iban).toBe("DE00SYNTHETISCH");
    expect(await nachrichten(l.raum), "Lohnabrechnung: keine Mitteilung").toEqual([]);
    ms += 60_000; vi.setSystemTime(new Date(ms));
    expect((await anlegen(l.token, { umfang: "personal", zweck: "lohnabrechnung" })).status, "innerhalb fünf Minuten").toBe(200);
    expect((await anlegen(l.token, { umfang: "personal", zweck: "anbieterwechsel" })).status, "anderer Zweck: neuer Code").toBe(403);
    ms += 5 * 60_000; vi.setSystemTime(new Date(ms));
    expect((await anlegen(l.token, { umfang: "personal", zweck: "lohnabrechnung" })).status, "danach").toBe(403);
  }, LIMIT);

  it("einmaliger Zweck: Mitteilung an jede aktive Person, ohne Anlass im Wortlaut", async () => {
    const l = await leitung("einmal", { faktor: true });
    const a = await anlegen(l.token, { umfang: "personal", zweck: "einzelfall", anmerkung: "Anfrage Steuerberatung Akte 7", zweifaktor: l.code() });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    expect(a.daten.tage, "Einzelfall: seit 15.12.2026 höchstens 7 Tage").toBe(7);
    const n = (await nachrichten(l.raum)).filter((x) => x.art === "personalexportEingerichtet");
    expect(n.map((x) => x.personId).sort()).toEqual(["p_1", "p_2"]);
    expect(JSON.stringify(n)).not.toContain("Steuerberatung");
    expect(JSON.stringify(n)).not.toContain(a.daten.schluessel);
    const liste = await Z.bearer(Z.daten, "/api/sicherungsschluessel", l.token);
    expect(liste.daten.schluessel.find((x) => x.zweck === "einzelfall")).toMatchObject({ umfang: "personal", anmerkung: "Anfrage Steuerberatung Akte 7" });
    expect(liste.daten.zwecke.filter((z) => z.wiederkehrend === false).map((z) => z.id), "die Ansicht kündigt die Mitteilung vorher an")
      .toEqual(["anbieterwechsel", "einzelfall"]);
  }, LIMIT);

  it("älterer Schlüssel ohne Umfang: Katalog unverändert, in der Liste als „bisher“", async () => {
    const l = await leitung("alt");
    const a = await anlegen(l.token);
    const roh = a.daten.schluessel;
    const { umfang, zweck, ...alt } = await satz(roh);
    await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, alt);
    const vOhne = await vollausgabe(roh);
    expect(vOhne.status).toBe(403);
    expect(vOhne.daten.code).toBe("BETREIBER_FREIGABE_FEHLT");
    const vaAlt = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: l.raum, mandantId: "m1" });
    const v = await vollausgabe(roh, vaAlt.qs);
    expect(v.status, JSON.stringify(v.daten)).toBe(200);
    expect(v.daten.inhalt).toBe("sicherung");
    const liste = await Z.bearer(Z.daten, "/api/sicherungsschluessel", l.token);
    expect(liste.daten.schluessel[0].umfang).toBe("bisher");
  }, LIMIT);
});
