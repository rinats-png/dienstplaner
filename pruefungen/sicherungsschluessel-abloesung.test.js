/* ==========================================================================
   S2 — Vorzeitiger Widerruf älterer Sicherungsschlüssel (Vorbereitung)

   Ältere Schlüssel werden nur beendet, wenn ein neuer Schlüssel desselben
   Betriebs geprüft ist, nur nach einer Vorschau und nur mit deren
   Bestätigung. Es gibt dafür keinen Endpunkt und kein neues Recht: Die
   Funktionen ruft nur auf, wer Zugriff auf die Ablage hat.

   Auflagen aus dem Review (B1, B2), seit 15.12.2026 in den Funktionen selbst:
   B1  Beendet wird nur, was der Betreiber ausdrücklich nennt (`beenden`, achtstellige Kennungen); der Plan ist die
       Schnittmenge aus dem Genannten und dem, was der Ersatz ablösen darf. Ohne Liste gibt es nur eine Vorschau der
       Kandidaten und keine Bestätigung.
   B2  `ausfuehrung` ist Pflicht: "serverprozess" oder "server-gestoppt". Bei "server-gestoppt" muss der Aufrufer einen
       Nachweis (`serverGestoppt`) übergeben, der genau `true` liefert; er wird vor der Vorschau und vor jedem einzelnen
       Widerruf wieder gefragt. Läuft der Server (oder ist es unklar), geschieht nichts, auch keine Prüfung des Ersatzes
       (sie könnte eine neue Schlüsselepoche beginnen).
   H3  Ein zweiter Betrieb im selben Raum wird weder beendet noch als Ersatz anerkannt.

   Aufruf: npx vitest run pruefungen/sicherungsschluessel-abloesung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { aufbauen, hash } from "./hilfen/szenario.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;
const JETZT = Date.parse("2027-03-01T09:00:00Z");
let Z, AS, SK;
let ms = JETZT;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  Z = await aufbauen("skabloesung");
  AS = await import("../server/lib/arbeitssitzung.mjs");
  SK = await import("../server/lib/sicherungsschluessel.mjs");
}, LIMIT);
afterAll(async () => { vi.useRealTimers(); await Z.abbauen(); });
beforeEach(async () => { await Z.taktLeeren(); });

const vollausgabe = (roh, qs = "") => Z.bearer(Z.daten, qs ? `/api/vollausgabe?${qs}` : "/api/vollausgabe", roh);
const satz = (roh) => Z.ablageArbeit().get(`sk:${hash(roh)}`, { type: "json" });
const kennung = (roh) => hash(roh).slice(0, 8);
const kennungen = (liste) => liste.map((k) => k.kennung).sort();
const grundVon = (plan, roh) => plan.behalten.find((k) => k.kennung === kennung(roh))?.grund;
const pruefen = (sk) => AS.sicherungsschluesselPruefen(Z.laden(), sk);

/** Schlüssel über den echten Weg anlegen; jeder ist eine Minute jünger als der vorige. */
async function anlegen(b, rumpf = {}) {
  ms += 60_000;
  vi.setSystemTime(new Date(ms));
  const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: { tage: 30, ...rumpf } });
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  return a.daten.schluessel;
}

/** Schlüssel aus der Zeit vor Nr. 46: ohne Umfang und Zweck (Vollausgabe mit dem großen Katalog). */
async function altbestand(b) {
  const roh = await anlegen(b);
  const s = await satz(roh);
  delete s.umfang;
  delete s.zweck;
  await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, s);
  return roh;
}

const auftrag = async (b, ersatz, mehr = {}) => ({
  raum: b.raum, mandantId: "m1", ersatz: ersatz.map(kennung), pruefen, ausfuehrung: "serverprozess", ...mehr,
});
const nenne = (...roh) => ({ beenden: roh.map(kennung) });

describe("Vorschau", () => {
  it("nennt nur ältere Schlüssel gleichen Zwecks und ändert nichts", async () => {
    const b = await Z.arbeitsbereich("plan");
    const fremd = await Z.arbeitsbereich("plan-fremd");
    const fremdAlt = await anlegen(fremd);
    const alt = await anlegen(b);
    const bisher = await altbestand(b);
    const neu = await anlegen(b);
    const spaeter = await anlegen(b);

    const plan = await SK.altschluesselPlan(await auftrag(b, [neu]));
    expect(plan.ok, JSON.stringify(plan)).toBe(true);
    expect(kennungen(plan.widerrufen)).toEqual([kennung(alt)]);
    expect(grundVon(plan, neu)).toBe("ersatz");
    expect(grundVon(plan, spaeter)).toBe("neuer-als-ersatz");
    expect(grundVon(plan, bisher), "der Ersatz liefert weniger Daten").toBe("umfang-schmaler");
    expect(JSON.stringify(plan), "kein fremder Betrieb").not.toContain(kennung(fremdAlt));
    expect(JSON.stringify(plan), "weder Schlüssel noch ganze Prüfsumme").not.toContain(hash(alt));
    expect(plan.bestaetigung, "ohne Liste der zu beendenden Kennungen keine Bestätigung").toBeNull();
    const mitListe = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(alt)));
    expect(mitListe.bestaetigung).toMatch(/^[0-9a-f]{16}$/);
    const bisherOhne = await vollausgabe(bisher);
    expect(bisherOhne.status).toBe(403);
    expect(bisherOhne.daten.code).toBe("BETREIBER_FREIGABE_FEHLT");
    const vaBisher = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: b.raum, mandantId: "m1" });
    for (const roh of [alt, bisher, neu, spaeter, fremdAlt]) {
      expect((await vollausgabe(roh, roh === bisher ? vaBisher.qs : "")).status).toBe(200);
    }
  }, LIMIT);

  it("ein schmalerer Ersatz löst den Altbestand nur ausdrücklich ab", async () => {
    const b = await Z.arbeitsbereich("schmal");
    const bisher = await altbestand(b);
    const neu = await anlegen(b);
    const plan = await SK.altschluesselPlan(await auftrag(b, [neu], { schmalerErlaubt: true, ...nenne(bisher) }));
    expect(kennungen(plan.widerrufen)).toEqual([kennung(bisher)]);
    expect(plan.widerrufen[0].umfangSchmaler).toBe(true);
    expect(plan.bestaetigung).toMatch(/^[0-9a-f]{16}$/);
    const ohne = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(bisher)));
    expect(ohne.widerrufen).toEqual([]);
    expect(ohne.nichtBeendbar).toEqual([{ kennung: kennung(bisher), grund: "umfang-schmaler" }]);
    expect(ohne.bestaetigung).toBeNull();
  }, LIMIT);

  it("trennt nach Zweck; wirkungslose bleiben außen vor", async () => {
    const b = await Z.arbeitsbereich("zweck");
    const aendern = async (roh, felder) => Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, { ...(await satz(roh)), ...felder });
    const bisher = await altbestand(b);
    const lohnAlt = await anlegen(b);
    await aendern(lohnAlt, { umfang: "personal", zweck: "lohnabrechnung" });
    const sichern = await anlegen(b);
    const ohneEpoche = await anlegen(b);
    const neu = await anlegen(b);
    /* Erst jetzt: Das Anlegen widerriefe einen wirkungslosen Schlüssel sonst gleich selbst. */
    await aendern(ohneEpoche, { epoche: undefined });

    const nurSicherung = await SK.altschluesselPlan(await auftrag(b, [neu]));
    expect(grundVon(nurSicherung, lohnAlt)).toBe("kein-ersatz-gleichen-zwecks");
    expect(grundVon(nurSicherung, ohneEpoche)).toBe("wirkungslos");
    expect(kennungen(nurSicherung.widerrufen)).toEqual([kennung(sichern)]);

    const lohnNeu = await anlegen(b);
    await aendern(lohnNeu, { umfang: "personal", zweck: "lohnabrechnung" });
    const beide = await SK.altschluesselPlan(await auftrag(b, [neu, lohnNeu]));
    expect(kennungen(beide.widerrufen), "der Lohn-Ersatz deckt auch den Altbestand")
      .toEqual(kennungen([bisher, lohnAlt, sichern].map((r) => ({ kennung: kennung(r) }))));
    expect(beide.widerrufen.every((w) => w.umfangSchmaler === false)).toBe(true);
  }, LIMIT);

  it("weist einen ungeeigneten Ersatz ab", async () => {
    const b = await Z.arbeitsbereich("ungeeignet");
    const fremd = await Z.arbeitsbereich("ungeeignet-fremd");
    const fremdNeu = await anlegen(fremd);
    await anlegen(b);
    const bisher = await altbestand(b);
    const grund = async (ersatz, mehr) => (await SK.altschluesselPlan({ ...(await auftrag(b, []) ), ersatz, ...mehr })).grund;
    expect(await grund([])).toBe("ersatz-fehlt");
    expect(await grund(["zzzz"])).toBe("ersatz-fehlt");
    expect(await grund(["00000000"])).toBe("ersatz-unbekannt");
    expect(await grund([kennung(fremdNeu)])).toBe("ersatz-unbekannt");
    expect(await grund([kennung(bisher)]), "selbst Altbestand").toBe("ersatz-nicht-geeignet");
    const neu = await anlegen(b);
    expect(await grund([kennung(neu)], { pruefen: undefined })).toBe("pruefung-fehlt");
    expect(await grund([kennung(neu)], { jetzt: () => ms + 31 * 86400000 }), "abgelaufen").toBe("ersatz-ungueltig");
    expect(await grund([kennung(neu)], { pruefen: async () => ({ ok: false, grund: "x", endgueltig: false }) }))
      .toBe("ersatz-ungueltig");
    await SK.schluesselWiderrufen(`sk:${hash(neu)}`, await satz(neu), "von-der-leitung-widerrufen");
    expect(await grund([kennung(neu)])).toBe("ersatz-unbekannt");
  }, LIMIT);
});

describe("Zweiter Betrieb im selben Raum", () => {
  it("bleibt in Vorschau und Ausführung unberührt und kann kein Ersatz sein", async () => {
    const b = await Z.arbeitsbereich("zweiter-betrieb");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    /* Ein gleich angelegter Schlüssel, aber für einen anderen Betrieb desselben Raums (m2). */
    const andereAlt = await anlegen(b);
    const andereNeu = await anlegen(b);
    for (const roh of [andereAlt, andereNeu]) await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, { ...(await satz(roh)), mandantId: "m2" });

    const plan = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(alt)));
    expect(plan.ok, JSON.stringify(plan)).toBe(true);
    expect(kennungen(plan.widerrufen)).toEqual([kennung(alt)]);
    expect(JSON.stringify(plan), "kein Schlüssel des anderen Betriebs").not.toMatch(new RegExp(`${kennung(andereAlt)}|${kennung(andereNeu)}`));
    expect((await SK.altschluesselPlan({ ...(await auftrag(b, [andereNeu], nenne(alt))) })).grund, "Ersatz aus dem anderen Betrieb").toBe("ersatz-unbekannt");

    const r = await SK.altschluesselWiderrufen({ ...(await auftrag(b, [neu], nenne(alt))), bestaetigung: plan.bestaetigung });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.widerrufen).toEqual([kennung(alt)]);
    expect((await vollausgabe(alt)).status, "der eigene ältere ist beendet").toBe(401);
    for (const roh of [andereAlt, andereNeu]) expect(await satz(roh), "der andere Betrieb bleibt").toMatchObject({ mandantId: "m2" });
  }, LIMIT);
});

describe("Ausführung", () => {
  it("ohne passende Bestätigung geschieht nichts", async () => {
    const b = await Z.arbeitsbereich("ohne-ja");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    for (const bestaetigung of [undefined, "", "0".repeat(16)]) {
      const r = await SK.altschluesselWiderrufen(await auftrag(b, [neu], { bestaetigung, ...nenne(alt) }));
      expect(r).toMatchObject({ ok: false, grund: "plan-geaendert", widerrufen: [] });
    }
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);

  it("beendet die alten mit erkennbarem Grund, der Ersatz gilt weiter; eine Rückkopie belebt nichts", async () => {
    const b = await Z.arbeitsbereich("ja");
    const alt = await anlegen(b);
    const kopie = await satz(alt);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu], nenne(alt));
    const plan = await SK.altschluesselPlan(a);
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: true, widerrufen: [kennung(alt)], fehler: [] });

    const nach = await vollausgabe(alt);
    expect(nach.status).toBe(401);
    expect(JSON.stringify(nach.daten)).toContain("durch einen neueren, geprüften Schlüssel ersetzt");
    expect((await vollausgabe(neu)).status).toBe(200);

    await Z.ablageArbeit().setJSON(`sk:${hash(alt)}`, kopie);
    expect((await vollausgabe(alt)).status).toBe(401);
    expect((await vollausgabe(neu)).status).toBe(200);
  }, LIMIT);

  it("bricht ab, wenn sich ein genannter Schlüssel seit der Vorschau geändert hat", async () => {
    const b = await Z.arbeitsbereich("geaendert");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu], nenne(eins, zwei));
    const plan = await SK.altschluesselPlan(a);
    await SK.schluesselWiderrufen(`sk:${hash(eins)}`, await satz(eins), "von-der-leitung-widerrufen");
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "beenden-nicht-moeglich", widerrufen: [] });
    expect((await vollausgabe(zwei)).status).toBe(200);
  }, LIMIT);

  it("hört auf, sobald der Ersatz unterwegs nicht mehr gilt", async () => {
    const b = await Z.arbeitsbereich("unterwegs");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu], nenne(eins, zwei));
    const plan = await SK.altschluesselPlan(a);
    expect(plan.widerrufen).toHaveLength(2);
    /* Der Ersatz besteht die Vorschau und den ersten Widerruf, dann nicht mehr. */
    let ersatzGeprueft = 0;
    const kippt = async (sk) => {
      if (sk.angelegt === (await satz(neu)).angelegt && ++ersatzGeprueft > 2) return { ok: false, grund: "x", endgueltig: true };
      return pruefen(sk);
    };
    const r = await SK.altschluesselWiderrufen({ ...a, pruefen: kippt, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "ersatz-ungueltig" });
    expect(r.widerrufen).toHaveLength(1);
    const stand = [(await vollausgabe(eins)).status, (await vollausgabe(zwei)).status].sort();
    expect(stand).toEqual([200, 401]);
  }, LIMIT);

  it("meldet einen nicht speicherbaren Widerruf als Fehler", async () => {
    const b = await Z.arbeitsbereich("schreibfehler");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    const echt = Z.ablageArbeit();
    const taub = {
      get: (...x) => echt.get(...x),
      list: (...x) => echt.list(...x),
      setJSON: (k, v) => (k.startsWith("skw:") ? Promise.reject(new Error("voll")) : echt.setJSON(k, v)),
      delete: (k) => (k === `sk:${hash(alt)}` ? Promise.reject(new Error("voll")) : echt.delete(k)),
    };
    const a = await auftrag(b, [neu], { ablage: taub, ...nenne(alt) });
    const plan = await SK.altschluesselPlan(a);
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "widerruf-unvollstaendig", widerrufen: [] });
    expect(r.fehler).toEqual([{ kennung: kennung(alt), grund: "nicht-gespeichert" }]);
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);
});

describe("Auflage B1: nur beenden, was ausdrücklich genannt ist", () => {
  it("zwei ältere Schlüssel, einer genannt: nur dieser endet, der andere bleibt mit Grund", async () => {
    const b = await Z.arbeitsbereich("b1-eins");
    const lohnbuero = await anlegen(b);
    const steuerberatung = await anlegen(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu], nenne(lohnbuero));
    const plan = await SK.altschluesselPlan(a);
    expect(kennungen(plan.widerrufen)).toEqual([kennung(lohnbuero)]);
    expect(grundVon(plan, steuerberatung)).toBe("nicht-genannt");
    expect(plan.nichtBeendbar).toEqual([]);
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: true, widerrufen: [kennung(lohnbuero)] });
    expect((await vollausgabe(lohnbuero)).status).toBe(401);
    expect((await vollausgabe(steuerberatung)).status, "nicht genannt, nicht beendet").toBe(200);
    expect((await vollausgabe(neu)).status).toBe(200);
  }, LIMIT);

  it("Altbestand ohne Zweck wird nur beendet, wenn man ihn nennt", async () => {
    const b = await Z.arbeitsbereich("b1-altbestand");
    const bisher = await altbestand(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu], { schmalerErlaubt: true });
    const vorschau = await SK.altschluesselPlan(a);
    expect(kennungen(vorschau.widerrufen), "die Vorschau nennt den Kandidaten").toEqual([kennung(bisher)]);
    expect(vorschau.bestaetigung).toBeNull();
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: "0".repeat(16) });
    expect(r).toMatchObject({ ok: false, grund: "beenden-fehlt", widerrufen: [] });
    const bisherOhne = await vollausgabe(bisher);
    expect(bisherOhne.status).toBe(403);
    expect(bisherOhne.daten.code).toBe("BETREIBER_FREIGABE_FEHLT");
    const vaBisher = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: b.raum, mandantId: "m1" });
    expect((await vollausgabe(bisher, vaBisher.qs)).status).toBe(200);
    const genannt = await SK.altschluesselPlan({ ...a, ...nenne(bisher) });
    expect(kennungen(genannt.widerrufen)).toEqual([kennung(bisher)]);
    expect(genannt.bestaetigung).toMatch(/^[0-9a-f]{16}$/);
  }, LIMIT);

  it("ohne oder mit unbrauchbarer Liste wird nichts ausgeführt", async () => {
    const b = await Z.arbeitsbereich("b1-ohne");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    const grund = async (beenden) => {
      const a = await auftrag(b, [neu], beenden === undefined ? {} : { beenden });
      return SK.altschluesselWiderrufen({ ...a, bestaetigung: "0".repeat(16) });
    };
    expect(await grund(undefined)).toMatchObject({ ok: false, grund: "beenden-fehlt", widerrufen: [] });
    expect(await grund([])).toMatchObject({ ok: false, grund: "beenden-fehlt" });
    expect(await grund(["zz"])).toMatchObject({ ok: false, grund: "beenden-ungueltig" });
    expect(await grund("alle")).toMatchObject({ ok: false, grund: "beenden-ungueltig" });
    expect(await grund([kennung(alt), 5])).toMatchObject({ ok: false, grund: "beenden-ungueltig" });
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);

  it("Genanntes, das nicht beendet werden darf, bricht alles ab: Ersatz, Neueres, Unbekanntes, Fremdes", async () => {
    const b = await Z.arbeitsbereich("b1-unmoeglich");
    const fremd = await Z.arbeitsbereich("b1-unmoeglich-fremd");
    const fremdAlt = await anlegen(fremd);
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    const spaeter = await anlegen(b);
    const probe = async (...roh) => {
      const a = await auftrag(b, [neu], { beenden: [kennung(alt), ...roh] });
      const plan = await SK.altschluesselPlan(a);
      const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung ?? "0".repeat(16) });
      return { plan, r };
    };
    const { plan, r } = await probe(kennung(neu), kennung(spaeter), "00000000", kennung(fremdAlt));
    expect(plan.nichtBeendbar).toEqual([
      { kennung: kennung(neu), grund: "ersatz" },
      { kennung: kennung(spaeter), grund: "neuer-als-ersatz" },
      { kennung: "00000000", grund: "unbekannt" },
      { kennung: kennung(fremdAlt), grund: "unbekannt" },
    ]);
    expect(plan.bestaetigung).toBeNull();
    expect(r).toMatchObject({ ok: false, grund: "beenden-nicht-moeglich", widerrufen: [] });
    for (const roh of [alt, neu, spaeter, fremdAlt]) expect((await vollausgabe(roh)).status).toBe(200);
  }, LIMIT);

  it("eine Bestätigung gilt nur für genau die genannten Kennungen", async () => {
    const b = await Z.arbeitsbereich("b1-bestaetigung");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    const planEins = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(eins)));
    const r = await SK.altschluesselWiderrufen({ ...(await auftrag(b, [neu], nenne(eins, zwei))), bestaetigung: planEins.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "plan-geaendert", widerrufen: [] });
    expect((await vollausgabe(zwei)).status).toBe(200);
  }, LIMIT);
});

describe("Auflage B2: Ausführungsart und Nachweis, dass der Server steht", () => {
  const beide = async (a) => [await SK.altschluesselPlan(a), await SK.altschluesselWiderrufen({ ...a, bestaetigung: "0".repeat(16) })];

  it("ohne gültige Ausführungsart geschieht nichts, auch keine Prüfung", async () => {
    const b = await Z.arbeitsbereich("b2-art");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    let geprueft = 0;
    const zaehlt = async (sk) => { geprueft++; return pruefen(sk); };
    for (const ausfuehrung of [undefined, "", "lokal", "Serverprozess", 1, true]) {
      const a = await auftrag(b, [neu], { ...nenne(alt), ausfuehrung, pruefen: zaehlt });
      for (const r of await beide(a)) expect(r).toMatchObject({ ok: false, grund: "ausfuehrung-fehlt" });
    }
    expect(geprueft).toBe(0);
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);

  it("bei gestopptem Server ist der Nachweis Pflicht und muss genau true liefern", async () => {
    const b = await Z.arbeitsbereich("b2-nachweis");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    let geprueft = 0;
    const zaehlt = async (sk) => { geprueft++; return pruefen(sk); };
    const mit = (serverGestoppt) => auftrag(b, [neu], { ...nenne(alt), ausfuehrung: "server-gestoppt", pruefen: zaehlt,
      ...(serverGestoppt === undefined ? {} : { serverGestoppt }) });
    for (const r of await beide(await mit(undefined))) expect(r).toMatchObject({ ok: false, grund: "server-nachweis-fehlt" });
    for (const nachweis of [async () => false, async () => "ja", async () => 1, async () => undefined, async () => ({}),
      async () => { throw new Error("unklar"); }]) {
      for (const r of await beide(await mit(nachweis))) expect(r, String(nachweis)).toMatchObject({ ok: false, grund: "server-laeuft" });
    }
    for (const kein of ["ja", true, {}]) {
      for (const r of await beide(await mit(kein))) expect(r).toMatchObject({ ok: false, grund: "server-nachweis-fehlt" });
    }
    expect(geprueft, "solange der Server läuft oder unklar ist, wird nichts geprüft (das könnte eine Epoche beginnen)").toBe(0);
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);

  it("mit Nachweis läuft es, und der Nachweis wird vor der Vorschau und vor jedem Widerruf wiederholt", async () => {
    const b = await Z.arbeitsbereich("b2-ja");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    let fragen = 0;
    const gestoppt = async () => { fragen++; return true; };
    const a = await auftrag(b, [neu], { ...nenne(eins, zwei), ausfuehrung: "server-gestoppt", serverGestoppt: gestoppt });
    const plan = await SK.altschluesselPlan(a);
    expect(plan.ok).toBe(true);
    expect(fragen).toBe(1);
    fragen = 0;
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: true });
    expect(r.widerrufen).toHaveLength(2);
    expect(fragen, "einmal vorab, einmal je Widerruf").toBe(3);
  }, LIMIT);

  it("startet der Server mitten in der Ausführung, hört sie sofort auf", async () => {
    const b = await Z.arbeitsbereich("b2-mitten");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    let fragen = 0;
    const gestoppt = async () => ++fragen <= 3;
    const a = await auftrag(b, [neu], { ...nenne(eins, zwei), ausfuehrung: "server-gestoppt", serverGestoppt: gestoppt });
    const plan = await SK.altschluesselPlan(a);
    fragen = 1;
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "server-laeuft" });
    expect(r.widerrufen).toHaveLength(1);
    expect([(await vollausgabe(eins)).status, (await vollausgabe(zwei)).status].sort()).toEqual([200, 401]);
  }, LIMIT);
});

describe("H3: mehrere Betriebe im selben Raum", () => {
  it("ein Schlüssel eines zweiten Betriebs wird weder beendet noch als Ersatz anerkannt", async () => {
    const b = await Z.arbeitsbereich("h3-betriebe");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    /* Zuletzt und ohne weiteren Schreibweg danach: Der Abgleich des Servers würde einen Schlüssel eines Betriebs, den es
       in diesem Raum gar nicht gibt, sonst gleich selbst beenden. Älter als alle anderen, damit er ein Kandidat wäre. */
    const anderer = await anlegen(b);
    await Z.ablageArbeit().setJSON(`sk:${hash(anderer)}`, { ...(await satz(anderer)), mandantId: "m2", angelegt: "2027-01-01T00:00:00.000Z" });
    const plan = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(alt)));
    expect(kennungen(plan.widerrufen)).toEqual([kennung(alt)]);
    expect(JSON.stringify(plan), "nicht einmal genannt").not.toContain(kennung(anderer));
    const nennt = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(alt, anderer)));
    expect(nennt.nichtBeendbar).toEqual([{ kennung: kennung(anderer), grund: "unbekannt" }]);
    const alsErsatz = await SK.altschluesselPlan(await auftrag(b, [anderer], nenne(alt)));
    expect(alsErsatz).toMatchObject({ ok: false, grund: "ersatz-unbekannt" });
    expect(await satz(anderer), "und bleibt, wie er war").toMatchObject({ mandantId: "m2" });
    expect(await Z.ablageArbeit().get(`skw:${hash(anderer)}`, { type: "json" })).toBeNull();
  }, LIMIT);
});

/* Mutationsprüfung mu1 (15.12.2026): die Prüfungen von Ersatz und Altschlüsseln, jede für sich. */
describe("Mutationsprüfung mu1: Ersatz und Altschlüssel, Einzelprüfungen", () => {
  const vermerk = (roh) => Z.ablageArbeit().setJSON(`skw:${hash(roh)}`, { bestand: "x", mandantId: "m1", grund: "pruefung", am: new Date(ms).toISOString(),
    bis: ms + 400 * 86400000 });

  it("ein Ersatz mit Widerrufsvermerk ist „unbekannt“ (nicht erst „ungültig“): kein Plan, nichts beendet", async () => {
    const b = await Z.arbeitsbereich("mu1-ersatz-vermerk");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    await vermerk(neu);
    const plan = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(alt)));
    expect(plan).toEqual({ ok: false, grund: "ersatz-unbekannt" });
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);

  it("bekommt der Ersatz unterwegs einen Widerrufsvermerk (der Schlüsselsatz bleibt), endet kein weiterer Altschlüssel", async () => {
    const b = await Z.arbeitsbereich("mu1-ersatz-spaeter");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu], nenne(eins, zwei));
    const plan = await SK.altschluesselPlan(a);
    expect(plan.widerrufen).toHaveLength(2);
    /* Der Vermerk entsteht, während der erste Widerruf läuft (zweite Prüfung des Ersatzes in der Ausführung: die erste gehört
       zum erneuten Erheben, die zweite zum ersten Widerruf): Der Satz des Ersatzes (sk:) bleibt unverändert gültig. */
    const angelegt = (await satz(neu)).angelegt;
    let geprueft = 0;
    const mitVermerk = async (sk) => {
      if (sk.angelegt === angelegt && ++geprueft === 2) await vermerk(neu);
      return pruefen(sk);
    };
    const r = await SK.altschluesselWiderrufen({ ...a, pruefen: mitVermerk, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "ersatz-ungueltig" });
    expect(r.widerrufen, "der erste endete, der zweite nicht mehr").toHaveLength(1);
    expect([(await vollausgabe(eins)).status, (await vollausgabe(zwei)).status].sort()).toEqual([200, 401]);
  }, LIMIT);

  it("der Ersatz gilt nur bei ausdrücklichem „ok: true“ der Prüfung; Betrieb und Raum werden beide verlangt", async () => {
    const b = await Z.arbeitsbereich("mu1-ersatz-strikt");
    const alt = await anlegen(b);
    const neu = await anlegen(b);
    const plan = (mehr) => SK.altschluesselPlan({ ...(auftrag_(b, neu, alt)), ...mehr });
    const auftrag_ = (bb, ersatzRoh) => ({ raum: bb.raum, mandantId: "m1", ersatz: [kennung(ersatzRoh)], pruefen, ausfuehrung: "serverprozess" });
    expect((await plan({ pruefen: async () => ({ ok: true }) })).ok, "Gegenprobe: ok true gilt").toBe(true);
    for (const [was, antwort] of [["leer", {}], ["ok fehlt", { grund: "x" }], ["ok als Zahl", { ok: 1 }], ["ok als Text", { ok: "ja" }]]) {
      expect(await plan({ pruefen: async () => antwort }), was).toEqual({ ok: false, grund: "ersatz-ungueltig" });
    }
    expect(await plan({ mandantId: undefined }), "ohne Betrieb").toEqual({ ok: false, grund: "betrieb-fehlt" });
    expect(await plan({ raum: undefined }), "ohne Raum").toEqual({ ok: false, grund: "betrieb-fehlt" });
    expect(await plan({ raum: "", mandantId: "" }), "beides leer").toEqual({ ok: false, grund: "betrieb-fehlt" });
  }, LIMIT);

  it("eine Kennung, die zu zwei Schlüsseln des Betriebs passt, ist als Ersatz nicht eindeutig", async () => {
    const b = await Z.arbeitsbereich("mu1-kennung-doppelt");
    await anlegen(b);
    const neu = await anlegen(b);
    const eintrag = await satz(neu);
    const k = kennung(neu);
    const zwilling = `${k}${"0".repeat(56)}`;
    expect(zwilling.length).toBe(64);
    expect(`sk:${zwilling}`).not.toBe(`sk:${hash(neu)}`);
    await Z.ablageArbeit().setJSON(`sk:${zwilling}`, eintrag);
    try {
      expect(await SK.altschluesselPlan({ raum: b.raum, mandantId: "m1", ersatz: [k], pruefen, ausfuehrung: "serverprozess" }))
        .toEqual({ ok: false, grund: "ersatz-unbekannt" });
    } finally { await Z.ablageArbeit().delete(`sk:${zwilling}`); }
    expect((await SK.altschluesselPlan({ raum: b.raum, mandantId: "m1", ersatz: [k], pruefen, ausfuehrung: "serverprozess" })).grund,
      "ohne den Zwilling ist sie eindeutig").not.toBe("ersatz-unbekannt");
  }, LIMIT);

  it("grundAusPruefung bildet jeden Prüfgrund auf den festen Widerrufsgrund ab, alles Unbekannte auf die Berechtigung des Erstellers", () => {
    for (const [pruef, erwartet] of [["sk-epoche", "passwort-geaendert"], ["sk-account-status", "konto-gesperrt"],
      ["sk-zugang-gesperrt", "zugang-gesperrt"], ["sk-wiederherstellung", "ablage-wiederhergestellt"], ["sk-ohne-epoche", "ohne-epoche"],
      ["irgendwas", "ersteller-berechtigung"], ["", "ersteller-berechtigung"], [undefined, "ersteller-berechtigung"]]) {
      expect(SK.grundAusPruefung(pruef), String(pruef)).toBe(erwartet);
    }
  });

  it("ohne Angabe von Tagen gilt der Standard, höchstens aber die Höchstdauer des Zwecks (einmalig 7, Lohnabrechnung 90 Tage)", () => {
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "einzelfall", anmerkung: "Anlass" })).toMatchObject({ ok: true, tage: 7 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "anbieterwechsel" })).toMatchObject({ ok: true, tage: 14 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "lohnabrechnung" })).toMatchObject({ ok: true, tage: 90 });
    expect(SK.skAnlageLesen({ umfang: "personal", zweck: "einzelfall", anmerkung: "Anlass", tage: 30 })).toMatchObject({ ok: true, tage: 7 });
  });

  it("ein Schlüssel für einen einmaligen Zweck kann nie Ersatz sein, ein wiederkehrender (Lohnabrechnung) schon", async () => {
    const b = await Z.arbeitsbereich("mu1-einmalig");
    const alt = await anlegen(b);
    for (const [zweck, geeignet] of [["einzelfall", false], ["anbieterwechsel", false], ["lohnabrechnung", true]]) {
      const neu = await anlegen(b);
      await Z.ablageArbeit().setJSON(`sk:${hash(neu)}`, { ...(await satz(neu)), umfang: "personal", zweck });
      const plan = await SK.altschluesselPlan(await auftrag(b, [neu], nenne(alt)));
      if (geeignet) expect(plan.grund, zweck).not.toBe("ersatz-nicht-geeignet");
      else expect(plan, zweck).toEqual({ ok: false, grund: "ersatz-nicht-geeignet" });
    }
  }, LIMIT);

  it("ein abgelaufener Altschlüssel wird nicht beendet (Grund „abgelaufen“), einer, der genau jetzt abläuft, schon", async () => {
    const b = await Z.arbeitsbereich("mu1-abgelaufen");
    const abgelaufen = await anlegen(b);
    const genau = await anlegen(b);
    const neu = await anlegen(b);
    await Z.ablageArbeit().setJSON(`sk:${hash(abgelaufen)}`, { ...(await satz(abgelaufen)), bis: Date.now() - 1 });
    await Z.ablageArbeit().setJSON(`sk:${hash(genau)}`, { ...(await satz(genau)), bis: Date.now() });
    const plan = await SK.altschluesselPlan(await auftrag(b, [neu]));
    expect(plan.ok, JSON.stringify(plan)).toBe(true);
    expect(grundVon(plan, abgelaufen)).toBe("abgelaufen");
    expect(kennungen(plan.widerrufen)).toEqual([kennung(genau)]);
  }, LIMIT);

  it("ein Widerruf, der nur teilweise gelingt (ohne Vermerk, ohne Bindung), gilt nicht als vollständig", async () => {
    for (const [was, kaputt] of [["ohne-vermerk", (k) => k.startsWith("skw:")], ["ohne-bindung", (k) => k === "skbindung"]]) {
      const b = await Z.arbeitsbereich(`mu1-teil-${was}`);
      const alt = await anlegen(b);
      const neu = await anlegen(b);
      const echt = Z.ablageArbeit();
      const lueckenhaft = {
        get: (k, ...x) => (was === "ohne-bindung" && kaputt(k) ? Promise.reject(new Error("nicht lesbar")) : echt.get(k, ...x)),
        list: (...x) => echt.list(...x),
        setJSON: (k, v) => (was === "ohne-vermerk" && kaputt(k) ? Promise.reject(new Error("voll")) : echt.setJSON(k, v)),
        delete: (...x) => echt.delete(...x),
      };
      const a = await auftrag(b, [neu], { ablage: lueckenhaft, ...nenne(alt) });
      const plan = await SK.altschluesselPlan(a);
      const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
      expect(r, was).toMatchObject({ ok: false, grund: "widerruf-unvollstaendig", widerrufen: [] });
      expect(r.fehler, was).toEqual([{ kennung: kennung(alt), grund: was }]);
    }
  }, LIMIT);
});
