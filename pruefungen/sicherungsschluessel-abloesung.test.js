/* ==========================================================================
   S2 — Vorzeitiger Widerruf älterer Sicherungsschlüssel (Vorbereitung)

   Ältere Schlüssel werden nur beendet, wenn ein neuer Schlüssel desselben
   Betriebs geprüft ist, nur nach einer Vorschau und nur mit deren
   Bestätigung. Es gibt dafür keinen Endpunkt und kein neues Recht: Die
   Funktionen ruft nur auf, wer Zugriff auf die Ablage hat.

   Aufruf: npx vitest run pruefungen/sicherungsschluessel-abloesung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { aufbauen, hash } from "./hilfen/szenario.mjs";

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

const vollausgabe = (roh) => Z.bearer(Z.daten, "/api/vollausgabe", roh);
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
  raum: b.raum, mandantId: "m1", ersatz: ersatz.map(kennung), pruefen, ...mehr,
});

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
    expect(plan.bestaetigung).toMatch(/^[0-9a-f]{16}$/);
    for (const roh of [alt, bisher, neu, spaeter, fremdAlt]) expect((await vollausgabe(roh)).status).toBe(200);
  }, LIMIT);

  it("ein schmalerer Ersatz löst den Altbestand nur ausdrücklich ab", async () => {
    const b = await Z.arbeitsbereich("schmal");
    const bisher = await altbestand(b);
    const neu = await anlegen(b);
    const plan = await SK.altschluesselPlan(await auftrag(b, [neu], { schmalerErlaubt: true }));
    expect(kennungen(plan.widerrufen)).toEqual([kennung(bisher)]);
    expect(plan.widerrufen[0].umfangSchmaler).toBe(true);
    const ohne = await SK.altschluesselPlan(await auftrag(b, [neu]));
    expect(plan.bestaetigung).not.toBe(ohne.bestaetigung);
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

    const plan = await SK.altschluesselPlan(await auftrag(b, [neu]));
    expect(plan.ok, JSON.stringify(plan)).toBe(true);
    expect(kennungen(plan.widerrufen)).toEqual([kennung(alt)]);
    expect(JSON.stringify(plan), "kein Schlüssel des anderen Betriebs").not.toMatch(new RegExp(`${kennung(andereAlt)}|${kennung(andereNeu)}`));
    expect((await SK.altschluesselPlan({ ...(await auftrag(b, [andereNeu])) })).grund, "Ersatz aus dem anderen Betrieb").toBe("ersatz-unbekannt");

    const r = await SK.altschluesselWiderrufen({ ...(await auftrag(b, [neu])), bestaetigung: plan.bestaetigung });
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
      const r = await SK.altschluesselWiderrufen(await auftrag(b, [neu], { bestaetigung }));
      expect(r).toMatchObject({ ok: false, grund: "plan-geaendert", widerrufen: [] });
    }
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);

  it("beendet die alten mit erkennbarem Grund, der Ersatz gilt weiter; eine Rückkopie belebt nichts", async () => {
    const b = await Z.arbeitsbereich("ja");
    const alt = await anlegen(b);
    const kopie = await satz(alt);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu]);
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

  it("bricht ab, wenn sich der Bestand seit der Vorschau geändert hat", async () => {
    const b = await Z.arbeitsbereich("geaendert");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu]);
    const plan = await SK.altschluesselPlan(a);
    await SK.schluesselWiderrufen(`sk:${hash(eins)}`, await satz(eins), "von-der-leitung-widerrufen");
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "plan-geaendert", widerrufen: [] });
    expect((await vollausgabe(zwei)).status).toBe(200);
  }, LIMIT);

  it("hört auf, sobald der Ersatz unterwegs nicht mehr gilt", async () => {
    const b = await Z.arbeitsbereich("unterwegs");
    const eins = await anlegen(b);
    const zwei = await anlegen(b);
    const neu = await anlegen(b);
    const a = await auftrag(b, [neu]);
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
    const a = await auftrag(b, [neu], { ablage: taub });
    const plan = await SK.altschluesselPlan(a);
    const r = await SK.altschluesselWiderrufen({ ...a, bestaetigung: plan.bestaetigung });
    expect(r).toMatchObject({ ok: false, grund: "widerruf-unvollstaendig", widerrufen: [] });
    expect(r.fehler).toEqual([{ kennung: kennung(alt), grund: "nicht-gespeichert" }]);
    expect((await vollausgabe(alt)).status).toBe(200);
  }, LIMIT);
});
