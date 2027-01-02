/* ==========================================================================
   Betreiberentscheidung 9 (15.12.2026): kürzere Höchstlaufzeiten der Sicherungsschlüssel

   Datensicherung: Höchstlaufzeit 180 statt 365 Tage. Einzelfall (einmaliger Export mit Personaldaten): 7 statt 14 Tage.
   Unverändert: Standard 90 Tage, Lohnabrechnung 90, Anbieterwechsel 14, höchstens fünf aktive je Betrieb.

   Die Verkürzung betrifft nur NEUE Schlüssel. Ein bestehender Schlüssel behält seinen Ablauf (sonst bräche eine laufende
   Sicherung ohne Vorwarnung ab): Er wird weder verkürzt noch beim Auflisten oder Anlegen eines anderen angefasst, und
   ein Widerrufsvermerk zu einem Schlüssel ohne lesbaren Ablauf reicht weiter über die bisherige Höchstdauer.

   Aufruf: npx vitest run pruefungen/sicherungsschluessel-laufzeit.test.js
   ========================================================================== */
// zeit-ok: Es werden nur Abstände zur laufenden Uhr geprüft (180 Tage ± 60 s bzw. ein Wert, der aus Date.now() gebildet und unverändert zurückgelesen wird); ein fester Zeitpunkt würde die Prüfung der Höchstlaufzeit nicht stärker machen.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { aufbauen, hash } from "./hilfen/szenario.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;
const TAG = 86400000;
let Z;
let SK;

beforeAll(async () => {
  Z = await aufbauen("sklaufzeit");
  SK = await import("../server/lib/sicherungsschluessel.mjs");
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });
beforeEach(async () => { await Z.taktLeeren(); });

const anlegen = (token, tage) => Z.bearer(Z.daten, "/api/sicherungsschluessel", token,
  { methode: "POST", rumpf: tage === undefined ? {} : { tage } });
const liste = (token) => Z.bearer(Z.daten, "/api/sicherungsschluessel", token);
const vollausgabe = (roh, qs = "") => Z.bearer(Z.daten, qs ? `/api/vollausgabe?${qs}` : "/api/vollausgabe", roh);
const satz = (roh) => Z.ablageArbeit().get(`sk:${hash(roh)}`, { type: "json" });

describe("Grenzen (rein)", () => {
  it("Datensicherung höchstens 180, Einzelfall höchstens 7; der Rest bleibt", () => {
    expect(SK.SK_HOECHST_TAGE).toBe(180);
    expect(SK.SK_STANDARD_TAGE).toBe(90);
    expect(SK.SK_HOECHSTZAHL).toBe(5);
    expect(SK.SK_ZWECKE.datensicherung.hoechstTage).toBe(180);
    expect(SK.SK_ZWECKE.einzelfall.hoechstTage).toBe(7);
    expect(SK.SK_ZWECKE.lohnabrechnung.hoechstTage).toBe(90);
    expect(SK.SK_ZWECKE.anbieterwechsel.hoechstTage).toBe(14);
  });

  it("skAnlageLesen kappt auf die neuen Höchstwerte", () => {
    expect(SK.skAnlageLesen({})).toMatchObject({ ok: true, tage: 90 });
    expect(SK.skAnlageLesen({ tage: 180 })).toMatchObject({ ok: true, tage: 180 });
    expect(SK.skAnlageLesen({ tage: 181 })).toMatchObject({ ok: true, tage: 180 });
    expect(SK.skAnlageLesen({ tage: 365 })).toMatchObject({ ok: true, tage: 180 });
    expect(SK.skAnlageLesen({ tage: 1000 })).toMatchObject({ ok: true, tage: 180 });
    const einzel = { umfang: "personal", zweck: "einzelfall", anmerkung: "Prüfung durch die Steuerberatung" };
    expect(SK.skAnlageLesen(einzel), "ohne Angabe: der Höchstwert, weil kürzer als der Standard").toMatchObject({ ok: true, tage: 7 });
    expect(SK.skAnlageLesen({ ...einzel, tage: 14 })).toMatchObject({ ok: true, tage: 7 });
    expect(SK.skAnlageLesen({ ...einzel, tage: 3 })).toMatchObject({ ok: true, tage: 3 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "anbieterwechsel", tage: 30 })).toMatchObject({ ok: true, tage: 14 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "lohnabrechnung", tage: 365 })).toMatchObject({ ok: true, tage: 90 });
  });
});

describe("Anlegen und Anzeige", () => {
  it("365 Tage gewünscht: 180 gelten, und Antwort und Liste nennen die neue Grenze", async () => {
    const b = await Z.arbeitsbereich("lz-neu");
    const a = await anlegen(b.token, 365);
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    expect(a.daten).toMatchObject({ tage: 180, hoechstTage: 180, standardTage: 90 });
    expect(Math.abs(new Date(a.daten.gueltigBis).getTime() - (Date.now() + 180 * TAG))).toBeLessThan(60000);
    const l = await liste(b.token);
    expect(l.daten).toMatchObject({ hoechstTage: 180, standardTage: 90 });
    expect(l.daten.zwecke.find((z) => z.id === "datensicherung").hoechstTage).toBe(180);
    expect(l.daten.zwecke.find((z) => z.id === "einzelfall").hoechstTage).toBe(7);
    expect(l.daten.zwecke.find((z) => z.id === "lohnabrechnung").hoechstTage).toBe(90);
    expect(l.daten.zwecke.find((z) => z.id === "anbieterwechsel").hoechstTage).toBe(14);
  }, LIMIT);

  it("ohne Angabe weiter 90 Tage", async () => {
    const b = await Z.arbeitsbereich("lz-standard");
    const a = await anlegen(b.token);
    expect(a.daten.tage).toBe(90);
  }, LIMIT);
});

describe("Übergang: bestehende Schlüssel", () => {
  it("ein Schlüssel mit 365 Tagen Laufzeit gilt unverändert weiter, auch nach Auflisten und Anlegen", async () => {
    const b = await Z.arbeitsbereich("lz-bestand");
    const a = await anlegen(b.token, 30);
    const roh = a.daten.schluessel;
    /* Ein Schlüssel, wie er vor dem 15.12.2026 mit der damaligen Höchstlaufzeit entstehen konnte. */
    const alt = { ...(await satz(roh)), bis: Date.now() + 365 * TAG };
    await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, alt);
    const l = await liste(b.token);
    const eintrag = l.daten.schluessel.find((k) => k.kennung === hash(roh).slice(0, 8));
    expect(eintrag.abgelaufen).toBe(false);
    expect(new Date(eintrag.gueltigBis).getTime()).toBe(alt.bis);
    expect((await anlegen(b.token, 365)).status).toBe(200);
    expect((await satz(roh)).bis, "nicht verkürzt").toBe(alt.bis);
    expect((await vollausgabe(roh)).status, "gilt weiter").toBe(200);
  }, LIMIT);

  it("der Vermerk zu einem Schlüssel ohne lesbaren Ablauf überdauert die bisherige Höchstlaufzeit", async () => {
    const vermerke = new Map();
    const ablage = {
      setJSON: async (k, v) => { vermerke.set(k, v); },
      delete: async () => {},
      get: async () => null,
      list: async () => ({ blobs: [] }),
    };
    const jetzt = Date.parse("2027-01-01T00:00:00Z");
    const r = await SK.schluesselWiderrufen(`sk:${"a".repeat(64)}`, { bestand: "r", mandantId: "m1" }, "von-der-leitung-widerrufen",
      { ablage, jetzt: () => jetzt });
    expect(r).not.toBe(false);
    const v = vermerke.get(`skw:${"a".repeat(64)}`);
    expect(v.bis, "mindestens ein Jahr (die frühere Höchstdauer) plus Zuschlag").toBeGreaterThanOrEqual(jetzt + 365 * TAG);
  });
});

/* ==========================================================================
   Mutationsprüfung mu1 (Stabilisierung 15.12.2026): die Frist des Widerrufsvermerks auf die Millisekunde. Der Vermerk ist
   der Grund, warum ein widerrufener Schlüssel nie wieder aufleben kann; seine Frist darf weder kürzer sein als die des
   Schlüssels noch früher enden.
   ========================================================================== */
describe("Mutationsprüfung mu1: Frist des Widerrufsvermerks", () => {
  const speicher = () => {
    const m = new Map();
    return { m,
      get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null),
      setJSON: async (k, v) => { m.set(k, structuredClone(v)); },
      delete: async (k) => { m.delete(k); },
      list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
  };
  const roh = "mu1-vermerkfrist-roh";

  it("der Vermerk gilt bis einen Tag nach dem Ablauf des Schlüssels, auf die Millisekunde genau", async () => {
    const a = speicher();
    const bis = Date.parse("2027-06-01T00:00:00Z");
    const r = await SK.schluesselWiderrufen(`sk:${hash(roh)}`, { bestand: "r", mandantId: "m1", bis }, "sicherheitsreset",
      { ablage: a, jetzt: () => bis - 10 * TAG });
    expect(r).not.toBe(false);
    expect(a.m.get(`skw:${hash(roh)}`).bis).toBe(bis + TAG);
    expect(await SK.widerrufsVermerk(roh, { ablage: a, jetzt: () => bis - 1 })).toMatchObject({ grund: "sicherheitsreset" });
    expect(await SK.widerrufsVermerk(roh, { ablage: a, jetzt: () => bis + TAG }), "genau am Ende: noch gültig").toMatchObject({ grund: "sicherheitsreset" });
    expect(await SK.widerrufsVermerk(roh, { ablage: a, jetzt: () => bis + TAG + 1 }), "danach: abgelaufen").toBeNull();
  });

  it("ohne lesbaren Ablauf des Schlüssels: ein Jahr und einen Tag über die frühere Höchstdauer, nicht kürzer", async () => {
    const a = speicher();
    const jetzt = Date.parse("2027-01-01T00:00:00Z");
    await SK.schluesselWiderrufen(`sk:${hash(roh)}`, { bestand: "r", mandantId: "m1" }, "von-der-leitung-widerrufen",
      { ablage: a, jetzt: () => jetzt });
    expect(a.m.get(`skw:${hash(roh)}`).bis).toBe(jetzt + 366 * TAG);
    expect(await SK.widerrufsVermerk(roh, { ablage: a, jetzt: () => jetzt + 300 * TAG })).not.toBeNull();
  });
  it("das Zählen der Schlüssel eines Kontos: ein Schlüssel zählt bis einschließlich seines Ablaufs, nur der des Kontos", async () => {
    const a = speicher();
    const jetzt = 1_800_000_000_000;
    const satzFuer = (accountId, bis) => ({ bestand: "r", mandantId: "m1", bis, ersteller: { art: "konto", accountId } });
    a.m.set(`sk:${"1".repeat(64)}`, satzFuer("k1", jetzt));            // läuft genau jetzt ab: zählt noch
    a.m.set(`sk:${"2".repeat(64)}`, satzFuer("k1", jetzt - 1));        // schon abgelaufen
    a.m.set(`sk:${"3".repeat(64)}`, satzFuer("k1", jetzt + TAG));
    a.m.set(`sk:${"4".repeat(64)}`, satzFuer("k2", jetzt + TAG));      // anderes Konto
    expect((await SK.schluesselDesKontosZaehlen("k1", { ablage: a, jetzt: () => jetzt })).anzahl).toBe(2);
  });

  it("Angaben zum Anlegen: Laufzeit mindestens 1 Tag, Anlass genau bis zur Höchstlänge, Zweck nur aus dem Katalog (nicht aus dem Prototyp)", () => {
    expect(SK.skAnlageLesen({ tage: -5 })).toMatchObject({ ok: true, tage: 1 });
    expect(SK.skAnlageLesen({ tage: 0.4 })).toMatchObject({ ok: true, tage: 90 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "einzelfall", anmerkung: "x".repeat(SK.SK_ANMERKUNG_MAX) }).ok).toBe(true);
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "einzelfall", anmerkung: "x".repeat(SK.SK_ANMERKUNG_MAX + 1) }).ok).toBe(false);
    for (const zweck of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(SK.skAnlageLesen({ umfang: "personal", zweck }), zweck).toEqual({ ok: false, fehler: "Unbekannter Zweck." });
    }
  });

  it("schluesselDerZugaenge trifft nur Schlüssel, die ein Zugangscode (Art code) der genannten Zugänge angelegt hat", () => {
    const trifft = SK.schluesselDerZugaenge(new Set(["z1"]));
    expect(trifft({ ersteller: { art: "code", konto: "z1" } })).toBe(true);
    expect(trifft({ ersteller: { art: "code", konto: "z2" } })).toBe(false);
    expect(trifft({ ersteller: { art: "konto", konto: "z1", accountId: "z1" } }), "ein Konto ist kein Zugangscode").toBe(false);
    expect(trifft({})).toBe(false);
    expect(trifft(null)).toBe(false);
  });

  it("schluesselWiderrufenWenn: lässt sich die Liste der Schlüssel nicht lesen, zählt das als Fehler, nicht als „nichts zu tun“", async () => {
    const a = { ...speicher(), list: async () => { throw new Error("nicht lesbar"); } };
    expect(await SK.schluesselWiderrufenWenn(() => true, "sicherheitsreset", { ablage: a })).toEqual({ widerrufen: 0, fehler: 1 });
  });

  it("schluesselWiderrufenWenn: ein Fehler nach erfolgreichem Lesen zählt immer als Fehler, auch bei beschaedigteUebergehen", async () => {
    const a = speicher();
    a.m.set(`sk:${"b".repeat(64)}`, { bestand: "r", mandantId: "m1", bis: Date.now() + TAG });
    const r = await SK.schluesselWiderrufenWenn(() => { throw new Error("Prädikat scheitert"); }, "sicherheitsreset",
      { ablage: a, beschaedigteUebergehen: true });
    expect(r).toEqual({ widerrufen: 0, fehler: 1 });
    expect(a.m.has(`sk:${"b".repeat(64)}`), "nichts beendet").toBe(true);
  });
});

describe("FB5-20: frische Anmeldung für GET /api/vollausgabe", () => {
  it("Leitungssitzung frisch -> 200; älter als 20 Minuten -> 403 neuAnmelden; Sicherungsschlüssel -> 200", async () => {
    const b = await Z.arbeitsbereich("va-frisch");
    const sk = await anlegen(b.token, 30);
    expect(sk.status, JSON.stringify(sk.daten)).toBe(200);
    const roh = sk.daten.schluessel;

    const va = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: b.raum, mandantId: "m1" });
    const frischAntwort = await vollausgabe(b.token, va.qs);
    expect(frischAntwort.status, JSON.stringify(frischAntwort.daten)).toBe(200);

    const sitzKey = `t:${hash(b.token)}`;
    const aktivKey = `ta:${hash(b.token)}`;
    const sitzAlt = await Z.ablageArbeit().get(sitzKey, { type: "json" });
    expect(sitzAlt, "Sitzung in centric-sitzungen vorhanden").toBeTruthy();
    const jetzt = Date.now();
    await Z.ablageArbeit().setJSON(sitzKey, { ...sitzAlt, seit: jetzt - 21 * 60 * 1000, zuletzt: jetzt });
    await Z.ablageArbeit().setJSON(aktivKey, { zuletzt: jetzt });

    const altAntwort = await vollausgabe(b.token, va.qs);
    expect(altAntwort.status).toBe(403);
    expect(altAntwort.daten).toMatchObject({ neuAnmelden: true, fehler: "Bitte neu anmelden." });

    const skSatz = await satz(roh);
    await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, { ...skSatz, seit: jetzt - 21 * 60 * 1000 });
    const skAntwort = await vollausgabe(roh);
    expect(skAntwort.status, "Sicherungsschlüssel bleibt von frisch(s) ausgenommen").toBe(200);
  }, LIMIT);
});
