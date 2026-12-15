/* ==========================================================================
   Betreiberentscheidung 9 (15.12.2026): Warnung vor dem Ablauf von Sicherungsschlüsseln

   `sicherungsschluesselAblauf` (server/lib/sicherungsschluessel-ablauf.mjs) liefert den Statuswert, den die
   Alarmierung später nutzt. Die Funktion

   - liest nur (kein Schreiben, kein Widerruf, keine neue Epoche) und versendet nichts,
   - fasst Schlüssel je Betrieb und Zweck zu einer KETTE zusammen: Ein Nachfolger mit genügend Restlaufzeit entschärft den
     Ablauf des Vorgängers (Übergang), erst wenn kein wirksamer Schlüssel mehr da ist, ist die Kette unterbrochen,
   - kennt Stufen ok < hinweis < bald < dringend < unterbrochen (und unbekannt, wenn die Ablage nicht lesbar ist),
   - gibt nie einen Schlüssel oder eine ganze Prüfsumme aus, nur die achtstellige Kennung der Liste der Leitung.

   Dazu `schluesselEpocheLesen` (schluesselepoche.mjs): die Epoche ohne jede Wirkung lesen, damit eine zurückgespielte
   Ablage als Unterbrechung erkannt wird, ohne dass die Statusabfrage selbst eine neue Epoche beginnt.

   Aufruf: npx vitest run pruefungen/sicherungsschluessel-ablauf.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, stat, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen, hash } from "./hilfen/szenario.mjs";

const LIMIT = 60000;
const TAG = 86400000;
const T0 = Date.parse("2027-03-01T09:00:00Z");
let Z, AS, SK, AB, E;
let ms = T0;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  Z = await aufbauen("skablauf");
  AS = await import("../server/lib/arbeitssitzung.mjs");
  SK = await import("../server/lib/sicherungsschluessel.mjs");
  E = await import("../server/lib/schluesselepoche.mjs");
  AB = await import("../server/lib/sicherungsschluessel-ablauf.mjs");
}, LIMIT);
afterAll(async () => { vi.useRealTimers(); await Z.abbauen(); });
beforeEach(async () => { await Z.taktLeeren(); });

const kennung = (roh) => hash(roh).slice(0, 8);
const satz = (roh) => Z.ablageArbeit().get(`sk:${hash(roh)}`, { type: "json" });
const aendern = async (roh, felder) => Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, { ...(await satz(roh)), ...felder });
const nach = (tage) => () => T0 + tage * TAG;
const status = (tage, mehr = {}) => AB.sicherungsschluesselAblauf({ ablage: Z.ablageArbeit(), jetzt: nach(tage), ...mehr });
const betriebVon = (r, b) => r.betriebe.find((x) => x.raum === b.raum && x.mandantId === "m1");
const kette = (r, b, zweck = "datensicherung") => betriebVon(r, b)?.ketten.find((k) => k.zweck === zweck);
const meldungenVon = (r, b) => r.meldungen.filter((m) => m.raum === b.raum);

/** Einen Schlüssel über den echten Weg anlegen, zur gerade eingestellten Zeit. */
async function anlegen(b, tage = 180, rumpf = {}) {
  const a = await Z.bearer(Z.daten, "/api/sicherungsschluessel", b.token, { methode: "POST", rumpf: { tage, ...rumpf } });
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  return a.daten.schluessel;
}
/** Ein Schlüssel, der erst an Tag `tag` angelegt wurde (die Sitzung der Leitung hielte so lange nicht): am Anfang über den
    echten Weg angelegt, dann auf den späteren Anlegezeitpunkt und Ablauf gesetzt. */
async function spaeter(b, tag, tage = 180, felder = {}) {
  const roh = await anlegen(b, 30);
  await aendern(roh, { angelegt: new Date(T0 + tag * TAG).toISOString(), bis: T0 + (tag + tage) * TAG, ...felder });
  return roh;
}
const zeitStellen = (tage) => { ms = T0 + tage * TAG; vi.setSystemTime(new Date(ms)); };

describe("Stufen bei einem einzelnen Schlüssel", () => {
  it("180 Tage Laufzeit: ok, dann bald (ab 30 Tagen), dringend (ab 7 Tagen), abgelaufen = unterbrochen", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-stufen");
    const roh = await anlegen(b);

    const frisch = await status(0);
    expect(frisch.ok).toBe(true);
    expect(kette(frisch, b)).toMatchObject({ stufe: "ok", tageBis: 180 });
    expect(meldungenVon(frisch, b)).toEqual([]);

    expect(kette(await status(149), b)).toMatchObject({ stufe: "ok", tageBis: 31 });
    const bald = await status(150);
    expect(kette(bald, b)).toMatchObject({ stufe: "bald", tageBis: 30 });
    expect(betriebVon(bald, b).stufe).toBe("bald");
    expect(meldungenVon(bald, b)).toHaveLength(1);
    expect(meldungenVon(bald, b)[0]).toMatchObject({ art: "sk-ablauf-bald", stufe: "bald", zweck: "datensicherung",
      kennung: kennung(roh), tageBis: 30, mandantId: "m1" });

    expect(kette(await status(172), b)).toMatchObject({ stufe: "bald", tageBis: 8 });
    const dringend = await status(173);
    expect(kette(dringend, b)).toMatchObject({ stufe: "dringend", tageBis: 7 });
    expect(meldungenVon(dringend, b)[0]).toMatchObject({ art: "sk-ablauf-dringend", stufe: "dringend" });

    const aus = await status(185);
    expect(kette(aus, b)).toMatchObject({ stufe: "unterbrochen", tageBis: null });
    expect(betriebVon(aus, b).stufe).toBe("unterbrochen");
    expect(meldungenVon(aus, b)[0]).toMatchObject({ art: "sk-kette-unterbrochen", stufe: "unterbrochen" });
    expect(aus.stufe, "der schlechteste Wert über alle Betriebe").toBe("unterbrochen");
  }, LIMIT);

  it("die Meldung hat eine feste Kennung je Schlüssel und Stufe (für das Begrenzen von Wiederholungen)", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-id");
    await anlegen(b);
    const eins = meldungenVon(await status(160), b)[0];
    const zwei = meldungenVon(await status(161), b)[0];
    expect(eins.id).toBe(zwei.id);
    expect(eins.tageBis).not.toBe(zwei.tageBis);
    expect(meldungenVon(await status(175), b)[0].id, "andere Stufe, andere Kennung").not.toBe(eins.id);
  }, LIMIT);

  it("nach der Unterbrechung wird es still: 30 Tage nach dem Ablauf gilt die Kette als ruhend", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-ruhend");
    await anlegen(b);
    expect(kette(await status(210), b)).toMatchObject({ stufe: "unterbrochen" });
    const ruhend = await status(211);
    expect(kette(ruhend, b)).toMatchObject({ stufe: "ruhend" });
    expect(betriebVon(ruhend, b).stufe).toBe("ok");
    expect(meldungenVon(ruhend, b)).toEqual([]);
  }, LIMIT);

  it("Lohnabrechnung (90 Tage) warnt ab 21 Tagen; einmalige Zwecke warnen nie", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-zwecke");
    const lohn = await anlegen(b, 90);
    await aendern(lohn, { umfang: "personal", zweck: "lohnabrechnung" });
    const einmal = await anlegen(b, 7);
    await aendern(einmal, { umfang: "personal", zweck: "einzelfall" });
    const wechsel = await anlegen(b, 14);
    await aendern(wechsel, { umfang: "personal", zweck: "anbieterwechsel" });

    expect(kette(await status(68), b, "lohnabrechnung")).toMatchObject({ stufe: "ok", tageBis: 22 });
    expect(kette(await status(69), b, "lohnabrechnung")).toMatchObject({ stufe: "bald", tageBis: 21 });
    const spaet = await status(6);
    expect(kette(spaet, b, "einzelfall"), "einmalig: keine Kette").toBeUndefined();
    expect(kette(spaet, b, "anbieterwechsel")).toBeUndefined();
    const nachEnde = await status(40);
    expect(meldungenVon(nachEnde, b).map((m) => m.zweck), "das Ende eines Einmal-Schlüssels ist keine Störung").toEqual([]);
  }, LIMIT);
});

describe("Übergang: Erneuerung ohne Unterbrechung", () => {
  it("ein Nachfolger mit genügend Restlaufzeit entschärft den Vorgänger; danach läuft die Kette über ihn", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-uebergang");
    const alt = await anlegen(b);
    const neu = await spaeter(b, 160);

    const r = await status(160);
    expect(kette(r, b)).toMatchObject({ stufe: "ok", tageBis: 180 });
    const zeilen = kette(r, b).schluessel;
    expect(zeilen.find((k) => k.kennung === kennung(alt))).toMatchObject({ tageBis: 20, ersetzt: true, zustand: "gueltig" });
    expect(zeilen.find((k) => k.kennung === kennung(neu))).toMatchObject({ tageBis: 180, ersetzt: false });
    expect(meldungenVon(r, b)).toEqual([]);

    /* Der Vorgänger läuft aus: nichts bricht ab. */
    expect(kette(await status(185), b)).toMatchObject({ stufe: "ok" });
    expect(meldungenVon(await status(185), b)).toEqual([]);
    /* Auch der Nachfolger wird irgendwann gewarnt. */
    expect(kette(await status(160 + 160), b)).toMatchObject({ stufe: "bald" });
  }, LIMIT);

  it("ein Nachfolger, der selbst bald abläuft, entschärft nichts", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-kurz");
    await anlegen(b);
    await spaeter(b, 165, 10);
    expect(kette(await status(165), b)).toMatchObject({ stufe: "bald", tageBis: 15 });
  }, LIMIT);

  it("ein bestehender Schlüssel über der neuen Höchstlaufzeit läuft bis zu seinem Ende weiter, wird aber gekennzeichnet", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-ueberlang");
    const roh = await anlegen(b);
    const alt = await satz(roh);
    await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, { ...alt, bis: T0 + 365 * TAG });
    const r = await status(100);
    const zeile = kette(r, b).schluessel[0];
    expect(zeile).toMatchObject({ ueberlang: true, zustand: "gueltig", tageBis: 265 });
    expect(zeile.erneuernEmpfohlenBis).toBe(new Date(T0 + 180 * TAG).toISOString());
    expect(zeile.gueltigBis).toBe(new Date(T0 + 365 * TAG).toISOString());
    expect(kette(r, b), "keine Warnung, solange das Ende fern ist").toMatchObject({ stufe: "hinweis" });
    expect(meldungenVon(r, b), "ein Hinweis ist keine Meldung").toEqual([]);
    expect(kette(await status(335), b)).toMatchObject({ stufe: "bald", tageBis: 30 });
    zeitStellen(0);
  }, LIMIT);

  it("die Kette zählt je Betrieb: ein Schlüssel eines anderen Betriebs oder Zwecks hilft nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-eigen");
    const fremd = await Z.arbeitsbereich("ab-fremd");
    await anlegen(b);
    await spaeter(fremd, 160);
    await spaeter(b, 160, 90, { umfang: "personal", zweck: "lohnabrechnung" });
    const r = await status(160);
    expect(kette(r, b, "datensicherung")).toMatchObject({ stufe: "bald", tageBis: 20 });
    expect(kette(r, fremd)).toMatchObject({ stufe: "ok" });
    expect(meldungenVon(r, b).map((m) => m.zweck)).toEqual(["datensicherung"]);
  }, LIMIT);
});

describe("Was keinen Ersatz bedeutet", () => {
  it("ein Schlüssel ohne Wirkung (Prüfung sagt endgültig nein) hält die Kette nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-wirkungslos");
    await anlegen(b);
    const tot = async () => ({ ok: false, grund: "sk-zugang-gesperrt", endgueltig: true });
    const r = await status(1, { pruefen: tot });
    expect(kette(r, b).schluessel[0]).toMatchObject({ zustand: "ohne-wirkung" });
    expect(kette(r, b)).toMatchObject({ stufe: "unterbrochen" });
    expect(meldungenVon(r, b)[0].art).toBe("sk-kette-unterbrochen");
  }, LIMIT);

  it("nicht prüfbar (Lesefehler) zählt als gültig, ist aber gekennzeichnet", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-unklar");
    await anlegen(b);
    const unklar = async () => ({ ok: false, grund: "sk-account-fehler", endgueltig: false });
    const r = await status(1, { pruefen: unklar });
    expect(kette(r, b).schluessel[0].zustand).toBe("nicht-pruefbar");
    expect(kette(r, b).stufe).toBe("ok");
  }, LIMIT);

  it("ein Altschlüssel ohne Epoche gilt nicht und hält die Kette nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-altbestand");
    const roh = await anlegen(b);
    await aendern(roh, { epoche: undefined });
    const r = await status(1);
    expect(kette(r, b).schluessel[0].zustand).toBe("ohne-wirkung");
    expect(kette(r, b).stufe).toBe("unterbrochen");
  }, LIMIT);

  it("ein Schlüssel ohne Zweck (vor Nr. 46) gehört zur Kette der Datensicherung", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-ohnezweck");
    const roh = await anlegen(b, 100);
    await aendern(roh, { umfang: undefined, zweck: undefined });
    const r = await status(80);
    expect(kette(r, b)).toMatchObject({ stufe: "bald", tageBis: 20 });
  }, LIMIT);
});

describe("Wiederanlauf: nach einer Wiederherstellung", () => {
  it("eine zurückgespielte Ablage ist eine Unterbrechung; die Statusabfrage ändert dabei nichts", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-rueckspielung");
    const roh = await anlegen(b);
    expect((await status(1)).epoche.ok).toBe(true);

    /* Wie ablage-sicherung.mjs vor dem Zurückspielen: neue Epoche in E, die Bindung in der Ablage ist alt. */
    await E.epocheDateiErneuern(E.zustandsVerzeichnis(), "pruefung-rueckspielung");
    const eDatei = path.join(E.zustandsVerzeichnis(), E.EPOCHE_DATEI);
    const vorher = await readFile(eDatei, "utf8");
    const r = await status(1);
    expect(r.epoche).toMatchObject({ ok: false, grund: "ablage-zurueckgespielt" });
    expect(r.stufe).toBe("unterbrochen");
    expect(betriebVon(r, b).stufe).toBe("unterbrochen");
    expect(meldungenVon(r, b).map((m) => m.art)).toContain("sk-kette-unterbrochen");
    expect(await readFile(eDatei, "utf8"), "keine neue Epoche durch die Abfrage").toBe(vorher);
    expect(await satz(roh), "nichts widerrufen").not.toBeNull();

    /* Der Server beginnt beim nächsten Gebrauch die neue Epoche und beendet alle früheren Schlüssel. */
    await E.schluesselEpoche();
    const danach = await status(1);
    expect(danach.epoche.ok).toBe(true);
    expect(await satz(roh)).toBeNull();
    expect(betriebVon(danach, b)).toMatchObject({ stufe: "unterbrochen", grund: "ablage-wiederhergestellt" });
    expect(meldungenVon(danach, b)[0]).toMatchObject({ art: "sk-kette-unterbrochen", grund: "ablage-wiederhergestellt" });

    /* Die Leitung legt einen neuen an: die Kette steht wieder. */
    const neu = await anlegen(b);
    expect(betriebVon(await status(1), b)).toMatchObject({ stufe: "ok" });
    expect(kette(await status(1), b).schluessel.map((k) => k.kennung)).toEqual([kennung(neu)]);
  }, LIMIT);

  it("der Vermerk eines einmaligen Schlüssels löst keine Unterbrechung aus; der Vermerk trägt den Zweck", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-einmalig-weg");
    const roh = await anlegen(b, 7);
    await aendern(roh, { umfang: "personal", zweck: "einzelfall" });
    await SK.schluesselWiderrufen(`sk:${hash(roh)}`, await satz(roh), "passwort-geaendert");
    expect(await Z.ablageArbeit().get(`skw:${hash(roh)}`, { type: "json" })).toMatchObject({ zweck: "einzelfall", grund: "passwort-geaendert" });
    const r = await status(1);
    expect(betriebVon(r, b)?.stufe ?? "ok").toBe("ok");
    expect(meldungenVon(r, b)).toEqual([]);
  }, LIMIT);

  it("ein bewusster Widerruf der Leitung ist ein Hinweis, keine Störung; ein Systemgrund ist eine", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-widerruf");
    const c = await Z.arbeitsbereich("ab-reset");
    const eins = await anlegen(b);
    const zwei = await anlegen(c);
    await SK.schluesselWiderrufen(`sk:${hash(eins)}`, await satz(eins), "von-der-leitung-widerrufen");
    await SK.schluesselWiderrufen(`sk:${hash(zwei)}`, await satz(zwei), "sicherheitsreset");
    const r = await status(1);
    expect(betriebVon(r, b)).toMatchObject({ stufe: "hinweis", grund: "von-der-leitung-widerrufen" });
    expect(meldungenVon(r, b)).toEqual([]);
    expect(betriebVon(r, c)).toMatchObject({ stufe: "unterbrochen", grund: "sicherheitsreset" });
    expect(meldungenVon(r, c)).toHaveLength(1);
    /* Nach 31 Tagen ist auch das erledigt. */
    expect(betriebVon(await status(32), c)?.stufe ?? "ok").toBe("ok");
  }, LIMIT);
});

describe("Review A1: Vermerke je Zweck auswerten", () => {
  const lohnSchluessel = (b) => spaeter(b, 0, 90, { umfang: "personal", zweck: "lohnabrechnung" });

  it("Systemgrund-Widerruf der Datensicherung bleibt sichtbar, auch wenn die Lohnabrechnung noch wirksam ist", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-a1-system");
    const sicherung = await anlegen(b);
    await lohnSchluessel(b);
    await SK.schluesselWiderrufen(`sk:${hash(sicherung)}`, await satz(sicherung), "sicherheitsreset");
    const r = await status(1);
    expect(kette(r, b, "lohnabrechnung")).toMatchObject({ stufe: "ok" });
    expect(kette(r, b, "datensicherung")).toMatchObject({ stufe: "unterbrochen", grund: "sicherheitsreset" });
    expect(betriebVon(r, b)).toMatchObject({ stufe: "unterbrochen" });
    expect(meldungenVon(r, b)).toHaveLength(1);
    expect(meldungenVon(r, b)[0]).toMatchObject({ art: "sk-kette-unterbrochen", zweck: "datensicherung", grund: "sicherheitsreset" });
  }, LIMIT);

  it("ein älterer Vermerk ohne Zweck zählt für die Datensicherung", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-a1-alt");
    const sicherung = await anlegen(b);
    await lohnSchluessel(b);
    await SK.schluesselWiderrufen(`sk:${hash(sicherung)}`, await satz(sicherung), "konto-gesperrt");
    const v = await Z.ablageArbeit().get(`skw:${hash(sicherung)}`, { type: "json" });
    delete v.zweck;
    await Z.ablageArbeit().setJSON(`skw:${hash(sicherung)}`, v);
    expect(kette(await status(1), b, "datensicherung")).toMatchObject({ stufe: "unterbrochen", grund: "konto-gesperrt" });
  }, LIMIT);

  it("ein bewusster Widerruf bei noch wirksamem anderem Zweck ist ein Hinweis, der Lohnschlüssel eines anderen Zwecks hält die Datensicherung nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-a1-gewollt");
    const sicherung = await anlegen(b);
    await lohnSchluessel(b);
    await SK.schluesselWiderrufen(`sk:${hash(sicherung)}`, await satz(sicherung), "von-der-leitung-widerrufen");
    const r = await status(1);
    expect(kette(r, b, "datensicherung")).toMatchObject({ stufe: "hinweis", grund: "von-der-leitung-widerrufen" });
    expect(betriebVon(r, b).stufe).toBe("hinweis");
    expect(meldungenVon(r, b)).toEqual([]);
  }, LIMIT);

  it("ein neuer Schlüssel desselben Zwecks beendet die Unterbrechung, ein anderer Zweck nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-a1-erneuert");
    const sicherung = await anlegen(b);
    await SK.schluesselWiderrufen(`sk:${hash(sicherung)}`, await satz(sicherung), "sicherheitsreset");
    expect(kette(await status(1), b, "datensicherung").stufe).toBe("unterbrochen");
    await anlegen(b);
    const r = await status(1);
    expect(kette(r, b, "datensicherung")).toMatchObject({ stufe: "ok" });
    expect(betriebVon(r, b).stufe).toBe("ok");
  }, LIMIT);
});

describe("Review A2: beschädigte Werte stürzen nichts ab", () => {
  it("bis 1e20, als Text und -1e20: nur dieser Betrieb ist unbekannt, die anderen bleiben, es gibt keine Ausnahme", async () => {
    zeitStellen(0);
    const kaputt = await Z.arbeitsbereich("ab-a2-kaputt");
    const heil = await Z.arbeitsbereich("ab-a2-heil");
    const roh = await anlegen(kaputt);
    await anlegen(heil);
    for (const bis of [1e20, "1e20", 8.64e15 + 1, Number.MAX_VALUE]) {
      await aendern(roh, { bis });
      const r = await status(1);
      expect(r.ok, String(bis)).toBe(true);
      expect(betriebVon(r, kaputt), String(bis)).toMatchObject({ stufe: "unbekannt" });
      expect(meldungenVon(r, kaputt).map((m) => m.art), String(bis)).toEqual(["sk-ablauf-unbekannt"]);
      expect(betriebVon(r, heil).stufe).toBe("ok");
      expect(kette(r, heil)).toMatchObject({ stufe: "ok" });
      expect(meldungenVon(r, heil)).toEqual([]);
      expect(JSON.stringify(r)).not.toContain(roh);
    }
    await aendern(roh, { bis: -1e20 });
    const alt = await status(1);
    expect(kette(alt, kaputt).schluessel[0]).toMatchObject({ zustand: "abgelaufen", gueltigBis: null });
  }, LIMIT);

  it("wirft die Prüfung bei einem Betrieb, zählt der Schlüssel als nicht prüfbar, die anderen Betriebe bleiben", async () => {
    zeitStellen(0);
    const a = await Z.arbeitsbereich("ab-a2-pruef-a");
    const c = await Z.arbeitsbereich("ab-a2-pruef-c");
    await anlegen(a);
    await anlegen(c);
    const wirft = async (sk) => { if (sk.bestand === a.raum) throw new Error("kaputt"); return { ok: true }; };
    const r = await status(1, { pruefen: wirft });
    expect(r.ok).toBe(true);
    expect(kette(r, c)).toMatchObject({ stufe: "ok" });
    /* Wirft nur `pruefen`, gilt der Schlüssel als nicht prüfbar (zählt als gültig): unbekannt ist es nur bei defekten Werten. */
    expect(kette(r, a).schluessel[0].zustand).toBe("nicht-pruefbar");
  }, LIMIT);
});

describe("Review N2: die Erneuerung kann an der Grenze von fünf Schlüsseln scheitern", () => {
  it("fünf aktive Schlüssel und einer in der Warnzone: eine eigene Meldung; mit vier nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-n2-voll");
    await spaeter(b, -160, 180);
    for (let i = 0; i < 3; i++) {
      const roh = await anlegen(b, 7);
      await aendern(roh, { umfang: "personal", zweck: "einzelfall" });
    }
    const vier = await status(0);
    expect(kette(vier, b)).toMatchObject({ stufe: "bald" });
    expect(meldungenVon(vier, b).map((m) => m.art)).toEqual(["sk-ablauf-bald"]);
    expect(betriebVon(vier, b)).toMatchObject({ aktiv: 4, grenze: 5 });

    const roh = await anlegen(b, 7);
    await aendern(roh, { umfang: "personal", zweck: "einzelfall" });
    const fuenf = await status(0);
    expect(betriebVon(fuenf, b)).toMatchObject({ aktiv: 5, grenze: 5 });
    const arten = meldungenVon(fuenf, b).map((m) => m.art).sort();
    expect(arten).toEqual(["sk-ablauf-bald", "sk-erneuerung-blockiert"]);
    const blockiert = meldungenVon(fuenf, b).find((m) => m.art === "sk-erneuerung-blockiert");
    expect(blockiert).toMatchObject({ zweck: "datensicherung", stufe: "bald" });
    expect(blockiert.text).toMatch(/widerruf/i);

    /* Nach dem Ende der Einmal-Schlüssel (7 Tage) ist wieder Platz: keine Blockade mehr. */
    const spaet = await status(8);
    expect(meldungenVon(spaet, b).map((m) => m.art)).toEqual(["sk-ablauf-bald"]);
  }, LIMIT);

  it("fünf aktive Schlüssel ohne nahen Ablauf melden nichts", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-n2-ruhig");
    for (let i = 0; i < 5; i++) await anlegen(b, 180);
    const r = await status(0);
    expect(betriebVon(r, b)).toMatchObject({ aktiv: 5, stufe: "ok" });
    expect(meldungenVon(r, b)).toEqual([]);
  }, LIMIT);
});

describe("Zusagen der Funktion", () => {
  it("schreibt nichts, versendet nichts und nennt keine Geheimnisse", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-lesend");
    const roh = await anlegen(b);
    const echt = Z.ablageArbeit();
    const schreibt = [];
    const nurLesen = {
      get: (...x) => echt.get(...x),
      list: (...x) => echt.list(...x),
      setJSON: (k) => { schreibt.push(k); return Promise.reject(new Error("schreiben verboten")); },
      set: (k) => { schreibt.push(k); return Promise.reject(new Error("schreiben verboten")); },
      delete: (k) => { schreibt.push(k); return Promise.reject(new Error("löschen verboten")); },
    };
    const r = await AB.sicherungsschluesselAblauf({ ablage: nurLesen, jetzt: nach(160) });
    expect(schreibt).toEqual([]);
    expect(r.ok).toBe(true);
    const text = JSON.stringify(r);
    expect(text).not.toContain(roh);
    expect(text).not.toContain(hash(roh));
    expect(text).toContain(kennung(roh));
    expect(text).not.toMatch(/[0-9a-f]{12,}/);
    const quelle = await readFile(new URL("../server/lib/sicherungsschluessel-ablauf.mjs", import.meta.url), "utf8");
    expect(quelle, "kein Versand: weder Mail noch Netz noch Push").not.toMatch(/zustell|mail|webpush|web-push|fetch\(|node:https?|node:net|nodemailer/i);
  }, LIMIT);

  it("lässt sich die Ablage nicht lesen, ist der Status unbekannt (und damit melde-pflichtig), nicht ok", async () => {
    const kaputt = { list: () => Promise.reject(new Error("weg")), get: () => Promise.reject(new Error("weg")) };
    const r = await AB.sicherungsschluesselAblauf({ ablage: kaputt, jetzt: nach(0) });
    expect(r).toMatchObject({ ok: false, stufe: "unbekannt", grund: "ablage-nicht-lesbar" });
    expect(r.meldungen.map((m) => m.art)).toEqual(["sk-ablauf-unbekannt"]);
  });

  it("ein unlesbarer einzelner Schlüssel lässt den Status nicht auf ok: unbekannt, mit Meldung (Review A3)", async () => {
    /* Ein dauerhaft unlesbarer Schlüssel lässt sich keinem Betrieb zuordnen: Ob dadurch eine Kette fehlt, ist unbekannt,
       nicht ok. Der frühere Test sicherte `ok` ab; das war gegen die Anforderung "defekt = unbekannt". */
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-defekt");
    await anlegen(b);
    const echt = Z.ablageArbeit();
    const fehler = Object.assign(new Error("kaputt"), { code: "EIO" });
    const mitDefekt = {
      list: async (o) => {
        const l = await echt.list(o);
        return o && o.prefix === "sk:" ? { blobs: [...l.blobs, { key: `sk:${"f".repeat(64)}` }] } : l;
      },
      get: (k, o) => (k === `sk:${"f".repeat(64)}` ? Promise.reject(fehler) : echt.get(k, o)),
    };
    const r = await AB.sicherungsschluesselAblauf({ ablage: mitDefekt, jetzt: nach(1) });
    expect(r.ok, "gelesen werden konnte der Rest").toBe(true);
    expect(r.unlesbar).toBe(1);
    expect(r.stufe).toBe("unbekannt");
    expect(r.meldungen.filter((m) => m.art === "sk-ablauf-unbekannt" && m.grund === "schluessel-unlesbar")).toHaveLength(1);
    expect(kette(r, b).stufe, "die lesbaren Betriebe sind unberührt").toBe("ok");
    expect(betriebVon(r, b).stufe).toBe("ok");
  }, LIMIT);

  it("die Prüfung beim Gebrauch (arbeitssitzung) lässt sich als `pruefen` einsetzen", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-echtpruefung");
    await anlegen(b);
    const r = await status(1, { pruefen: (sk) => AS.sicherungsschluesselPruefen(Z.laden(), sk) });
    expect(kette(r, b).schluessel[0].zustand).toBe("gueltig");
  }, LIMIT);
});

describe("schluesselEpocheLesen: nur lesen", () => {
  let verz;
  let alt;
  const leer = { get: async () => null, list: async () => ({ blobs: [] }) };
  beforeAll(async () => {
    alt = process.env.CENTRIC_ZUSTAND;
    verz = await mkdtemp(path.join(tmpdir(), "centric-skablauf-zustand-"));
    process.env.CENTRIC_ZUSTAND = path.join(verz, "z");
  });
  afterAll(async () => {
    if (alt === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = alt;
    await rm(verz, { recursive: true, force: true });
  });

  it("ohne Epoche: keine, und das Verzeichnis wird nicht angelegt", async () => {
    expect(await E.schluesselEpocheLesen({ ablage: leer })).toEqual({ ok: false, grund: "keine-epoche" });
    expect(await readdir(verz)).toEqual([]);
  });

  it("E und D passen zusammen: ok mit Epoche; E ohne D, D ohne E, beide verschieden: Grund, nichts geschrieben", async () => {
    const z = E.zustandsVerzeichnis();
    const neu = await E.epocheDateiErneuern(z, "pruefung");
    const mitD = { get: async () => ({ bindung: neu.bindung }) };
    expect(await E.schluesselEpocheLesen({ ablage: mitD })).toEqual({ ok: true, epoche: neu.epoche });
    expect(await E.schluesselEpocheLesen({ ablage: { get: async () => null } })).toEqual({ ok: false, grund: "bindung-fehlt" });
    expect(await E.schluesselEpocheLesen({ ablage: { get: async () => ({ bindung: "0".repeat(32) }) } }))
      .toEqual({ ok: false, grund: "ablage-zurueckgespielt" });
    const roh = await readFile(path.join(z, E.EPOCHE_DATEI), "utf8");
    expect(JSON.parse(roh).epoche).toBe(neu.epoche);
    await rm(path.join(z, E.EPOCHE_DATEI));
    expect(await E.schluesselEpocheLesen({ ablage: mitD })).toEqual({ ok: false, grund: "epoche-fehlt" });
  });

  it("nicht lesbar: kein Wurf, sondern ein Befund", async () => {
    const z = E.zustandsVerzeichnis();
    await mkdir(path.join(z, E.EPOCHE_DATEI), { recursive: true });
    expect(await E.schluesselEpocheLesen({ ablage: leer })).toEqual({ ok: false, grund: "nicht-lesbar" });
    const boese = { get: async () => { throw new Error("weg"); } };
    await rm(path.join(z, E.EPOCHE_DATEI), { recursive: true });
    await writeFile(path.join(z, E.EPOCHE_DATEI), JSON.stringify({ epoche: "a".repeat(32), bindung: "b".repeat(32) }));
    expect(await E.schluesselEpocheLesen({ ablage: boese })).toEqual({ ok: false, grund: "nicht-lesbar" });
  });
});

/* ==========================================================================
   Mutationsprüfung mu1 (Stabilisierung 15.12.2026): Grenzen der Vermerk- und Ablaufrechnung, die die Tests bisher nur
   zwischen den Grenzen prüften. Jeder Test benennt die Rechnung, die er bindet.
   ========================================================================== */
describe("Mutationsprüfung mu1: Grenzen der Ablaufrechnung", () => {
  /** Die Datensicherung eines frischen Betriebs wird zur Zeit `wann` aus Systemgrund widerrufen (Vermerk `am` = wann). */
  async function widerrufenUm(was, wann) {
    zeitStellen(0);
    const b = await Z.arbeitsbereich(was);
    const roh = await anlegen(b);
    await SK.schluesselWiderrufen(`sk:${hash(roh)}`, await satz(roh), "sicherheitsreset", { jetzt: () => wann });
    return b;
  }
  const status2 = (ms2) => AB.sicherungsschluesselAblauf({ ablage: Z.ablageArbeit(), jetzt: () => ms2 });

  it("ein Systemgrund-Vermerk gilt genau 30 Tage als aktuelle Unterbrechung, nicht eine Millisekunde länger", async () => {
    const b = await widerrufenUm("ab-mu1-fenster", T0);
    const genau = await status2(T0 + 30 * TAG);
    expect(kette(genau, b)).toMatchObject({ stufe: "unterbrochen", grund: "sicherheitsreset" });
    expect(meldungenVon(genau, b)).toHaveLength(1);
    const danach = await status2(T0 + 30 * TAG + 1);
    expect(betriebVon(danach, b), "30 Tage und eine Millisekunde: keine Meldung mehr").toBeUndefined();
    expect(meldungenVon(danach, b)).toEqual([]);
  }, LIMIT);

  it("ein Vermerk mit Zeit in der Zukunft (mehr als ein Tag Uhrabweichung) zählt nicht, bei genau einem Tag schon", async () => {
    const weit = await widerrufenUm("ab-mu1-zukunft", T0 + TAG + 1);
    expect(betriebVon(await status2(T0), weit), "mehr als ein Tag voraus: ignoriert").toBeUndefined();
    const knapp = await widerrufenUm("ab-mu1-zukunft2", T0 + TAG);
    expect(kette(await status2(T0), knapp)).toMatchObject({ stufe: "unterbrochen", grund: "sicherheitsreset" });
  }, LIMIT);

  it("ein Vermerk gilt nur bis zu seinem eigenen Ende (Ablauf des Schlüssels plus ein Tag), auch wenn er jünger als 30 Tage ist", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-vermerkende");
    const roh = await anlegen(b);
    await aendern(roh, { bis: T0 + TAG });
    await SK.schluesselWiderrufen(`sk:${hash(roh)}`, await satz(roh), "sicherheitsreset", { jetzt: () => T0 });
    expect(kette(await status2(T0 + 2 * TAG), b), "genau am Ende des Vermerks gilt er noch").toMatchObject({ stufe: "unterbrochen" });
    const danach = await status2(T0 + 2 * TAG + 1);
    expect(betriebVon(danach, b), "eine Millisekunde danach nicht mehr").toBeUndefined();
    expect(meldungenVon(danach, b)).toEqual([]);
  }, LIMIT);

  it("überlang ist ein Schlüssel erst ab einem Tag über der Höchstlaufzeit (Toleranz genau ein Tag)", async () => {
    zeitStellen(0);
    for (const [was, ueber, erwartet] of [["genau ein Tag Toleranz", 181 * TAG, false], ["eine Millisekunde mehr", 181 * TAG + 1, true]]) {
      const b = await Z.arbeitsbereich(`ab-mu1-ueberlang-${erwartet}`);
      const roh = await anlegen(b);
      await aendern(roh, { angelegt: new Date(T0).toISOString(), bis: T0 + ueber });
      const r = await status(0);
      expect(kette(r, b).schluessel[0].ueberlang, was).toBe(erwartet);
      expect(kette(r, b).stufe, was).toBe(erwartet ? "hinweis" : "ok");
    }
  }, LIMIT);

  it("ein älterer Schlüssel gilt als ersetzt, wenn der beste noch MEHR als die Vorwarnzeit (30 Tage) vor sich hat, bei genau 30 nicht", async () => {
    zeitStellen(0);
    for (const [tage, ersetzt] of [[30, false], [31, true]]) {
      const b = await Z.arbeitsbereich(`ab-mu1-ersetzt-${tage}`);
      const alt = await spaeter(b, 0, 20);
      const neu = await spaeter(b, 0, tage);
      const zeilen = kette(await status(0), b).schluessel;
      expect(zeilen.find((k) => k.kennung === kennung(neu)), `${tage} Tage`).toMatchObject({ tageBis: tage, ersetzt: false });
      expect(zeilen.find((k) => k.kennung === kennung(alt)), `${tage} Tage`).toMatchObject({ tageBis: 20, ersetzt });
    }
  }, LIMIT);

  it("die Tage bis zum Ablauf werden aufgerundet: eine Millisekunde vor dem Ende ist es noch 1 Tag, am Ende 0", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-aufrunden");
    const roh = await anlegen(b);
    await aendern(roh, { bis: T0 + 10 * TAG });
    expect(kette(await status2(T0 + 9 * TAG + 12 * 3600000), b).tageBis).toBe(1);
    expect(kette(await status2(T0 + 10 * TAG - 1), b).tageBis).toBe(1);
    expect(kette(await status2(T0 + 10 * TAG), b).tageBis).toBe(0);
  }, LIMIT);

  it("vom Betrieb gewollte Gründe (Widerruf durch die Leitung, vorzeitige Ablösung) sind ein Hinweis, keine Unterbrechung; Systemgründe schon", async () => {
    for (const [grund, stufe] of [["von-der-leitung-widerrufen", "hinweis"], ["vorzeitig-abgeloest", "hinweis"], ["sicherheitsreset", "unterbrochen"]]) {
      zeitStellen(0);
      const b = await Z.arbeitsbereich(`ab-mu1-grund-${grund}`);
      const roh = await anlegen(b);
      await SK.schluesselWiderrufen(`sk:${hash(roh)}`, await satz(roh), grund, { jetzt: () => T0 });
      expect(kette(await status2(T0 + TAG), b), grund).toMatchObject({ stufe });
    }
  }, LIMIT);

  it("ein Widerrufsvermerk ohne Betrieb (Raum oder Betriebskennung fehlen) zählt für keinen Betrieb", async () => {
    zeitStellen(0);
    const ab = (z) => Z.ablageArbeit().setJSON(`skw:${"d".repeat(64)}`, z);
    for (const [was, z] of [["ohne Raum", { mandantId: "m1" }], ["ohne Betriebskennung", { bestand: "irgendein-raum" }], ["beides leer", {}]]) {
      await ab({ ...z, grund: "sicherheitsreset", am: new Date(T0).toISOString(), bis: T0 + 5 * TAG, angelegt: null, ersteller: null, zweck: null });
      const r = await status2(T0 + TAG);
      expect(r.betriebe.filter((x) => x.raum === "irgendein-raum" || x.raum === undefined || x.raum === null || x.raum === ""), was).toEqual([]);
      expect(r.meldungen.filter((m) => m.kennung === "dddddddd"), was).toEqual([]);
    }
    await Z.ablageArbeit().delete(`skw:${"d".repeat(64)}`);
  }, LIMIT);

  it("ein nur vorübergehender Lesefehler eines Schlüssels macht den Status unbekannt; ein dauerhafter wird gezählt und der Rest bewertet", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-lesefehler");
    await anlegen(b);
    const echt = Z.ablageArbeit();
    const mit = (code) => ({ get: async (k, ...x) => { if (String(k).startsWith("sk:")) throw Object.assign(new Error("Lesefehler"), { code }); return echt.get(k, ...x); },
      list: (...x) => echt.list(...x) });
    const vorueber = await AB.sicherungsschluesselAblauf({ ablage: mit("EBUSY"), jetzt: nach(1) });
    expect(vorueber).toMatchObject({ ok: false, stufe: "unbekannt", grund: "ablage-nicht-lesbar" });
    const dauer = await AB.sicherungsschluesselAblauf({ ablage: mit("EIO"), jetzt: nach(1) });
    expect(dauer.ok, "kein Abbruch der ganzen Abfrage").toBe(true);
    expect(dauer.unlesbar).toBeGreaterThan(0);
    expect(dauer.meldungen.some((m) => m.kennung === "unlesbar")).toBe(true);
  }, LIMIT);

  it("ein Ablauf mehr als 400 Tage in der Zukunft ist beschädigt (unbekannt), genau 400 Tage noch nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-defekt");
    const roh = await anlegen(b);
    await aendern(roh, { bis: T0 + 450 * TAG });
    const r450 = await status(0);
    expect(betriebVon(r450, b)).toMatchObject({ stufe: "unbekannt", grund: "schluessel-defekt" });
    expect(meldungenVon(r450, b).map((m) => m.art)).toEqual(["sk-ablauf-unbekannt"]);
    await aendern(roh, { bis: T0 + 400 * TAG });
    const r400 = await status(0);
    expect(betriebVon(r400, b).stufe, "400 Tage: überlang (Hinweis), aber lesbar").toBe("hinweis");
    expect(meldungenVon(r400, b)).toEqual([]);
  }, LIMIT);
  it("ein Schlüssel, der genau jetzt abläuft, gilt noch (dringend, 0 Tage); eine Millisekunde später ist die Kette unterbrochen", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-genau");
    await spaeter(b, 0, 10);
    expect(kette(await status2(T0 + 10 * TAG), b)).toMatchObject({ stufe: "dringend", tageBis: 0 });
    expect(kette(await status2(T0 + 10 * TAG + 1), b)).toMatchObject({ stufe: "unterbrochen", tageBis: null });
  }, LIMIT);

  it("ein Schlüssel aus einer anderen Epoche (zurückgespielte Ablage) zählt nicht und hält die Kette nicht", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-epoche");
    const roh = await anlegen(b);
    await aendern(roh, { epoche: "f".repeat(32) });
    const r = await status(1);
    expect(kette(r, b)).toMatchObject({ stufe: "unterbrochen" });
    expect(kette(r, b).schluessel[0].zustand).toBe("ohne-wirkung");
  }, LIMIT);

  it("ein Schlüssel ohne Ersteller (null oder fehlend) zählt nicht", async () => {
    zeitStellen(0);
    for (const [was, felder] of [["null", { ersteller: null }], ["fehlend", null]]) {
      const b = await Z.arbeitsbereich(`ab-mu1-ersteller-${was}`);
      const roh = await anlegen(b);
      if (felder) await aendern(roh, felder);
      else { const { ersteller, ...rest } = await satz(roh); await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, rest); }
      const r = await status(1);
      expect(kette(r, b), was).toMatchObject({ stufe: "unterbrochen" });
      expect(kette(r, b).schluessel[0].zustand, was).toBe("ohne-wirkung");
    }
  }, LIMIT);

  it("ein widerrufener Schlüssel, dessen Datensatz wieder auftaucht, zählt nicht: der Vermerk entscheidet", async () => {
    zeitStellen(0);
    const b = await Z.arbeitsbereich("ab-mu1-vermerk");
    const roh = await anlegen(b);
    const sk = await satz(roh);
    await SK.schluesselWiderrufen(`sk:${hash(roh)}`, sk, "sicherheitsreset");
    await Z.ablageArbeit().setJSON(`sk:${hash(roh)}`, sk);
    const r = await status(1);
    expect(kette(r, b)).toMatchObject({ stufe: "unterbrochen", grund: "sicherheitsreset" });
    expect(kette(r, b).schluessel).toEqual([]);
  }, LIMIT);
});

/* Mutationsprüfung mu1: Anfangs- und Fehlerzustände der Schlüsselepoche (schluesselepoche.mjs), jeweils mit eigener
   Ablage im Speicher und eigenem Zustandsverzeichnis. */
describe("Mutationsprüfung mu1: Schlüsselepoche und Widerruf, Anfangs- und Fehlerzustände", () => {
  let verz;
  let alt;
  let n = 0;
  const speicher = () => {
    const m = new Map();
    return { m, sperre: new Set(),
      get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null),
      setJSON: async function (k, v) { if (this.sperre.has(k)) throw new Error("nicht beschreibbar"); m.set(k, structuredClone(v)); },
      delete: async (k) => { m.delete(k); },
      list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
  };
  beforeAll(async () => {
    alt = process.env.CENTRIC_ZUSTAND;
    verz = await mkdtemp(path.join(tmpdir(), "centric-skmu1-zustand-"));
  });
  afterAll(async () => {
    if (alt === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = alt;
    await rm(verz, { recursive: true, force: true });
  });
  beforeEach(() => { process.env.CENTRIC_ZUSTAND = path.join(verz, `z${++n}`); });
  const skSatz = (epoche) => ({ bestand: "r", mandantId: "m1", bis: Date.now() + 30 * TAG, ...(epoche ? { epoche } : {}) });
  const SK1 = `sk:${"a".repeat(64)}`;

  it("erste Epoche: ein Altschlüssel ohne Epoche bleibt liegen (er gilt nicht, wird aber erst beim Gebrauch beendet)", async () => {
    const a = speicher();
    a.m.set(SK1, skSatz(null));
    const r = await E.schluesselEpoche({ ablage: a });
    expect(r.erneuert).toBe("erstmals");
    expect(a.m.has(SK1), "nicht widerrufen").toBe(true);
    expect(a.m.has(`skw:${"a".repeat(64)}`), "kein Vermerk").toBe(false);
  });

  it("bindungErneuern ohne Epoche und ohne Bindung (nurWennVorhanden): nichts wird angelegt", async () => {
    const a = speicher();
    expect(await E.bindungErneuern({ ablage: a, nurWennVorhanden: true })).toEqual({ erneuert: false });
    expect(a.m.size, "keine Bindung geschrieben").toBe(0);
    await expect(readFile(path.join(E.zustandsVerzeichnis(), E.EPOCHE_DATEI))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("scheitert das Schreiben der Bindung, bleibt E vorn: die nächste Abfrage meldet eine Unstimmigkeit, nicht ok", async () => {
    const a = speicher();
    const erste = await E.schluesselEpoche({ ablage: a });
    expect((await E.schluesselEpocheLesen({ ablage: a })).ok).toBe(true);
    a.sperre.add(E.BINDUNG_SCHLUESSEL);
    await expect(E.bindungErneuern({ ablage: a })).rejects.toThrow(/Schlüsselbindung nicht schreibbar/);
    expect(await E.schluesselEpocheLesen({ ablage: a })).toEqual({ ok: false, grund: "ablage-zurueckgespielt" });
    a.sperre.clear();
    expect((await E.schluesselEpoche({ ablage: a })).epoche, "neue Epoche statt der alten").not.toBe(erste.epoche);
  });

  it("passt die Bindung nicht zur Epoche, wird bei bindungErneuern eine NEUE Epoche begonnen und der Schlüssel der alten widerrufen", async () => {
    const a = speicher();
    const erste = await E.schluesselEpoche({ ablage: a });
    a.m.set(SK1, skSatz(erste.epoche));
    a.m.set(E.BINDUNG_SCHLUESSEL, { bindung: "0".repeat(32) });   // eine zurückgespielte Ablage
    const r = await E.bindungErneuern({ ablage: a });
    expect(r).toMatchObject({ erneuert: true, neueEpoche: true });
    expect(a.m.has(SK1), "der Schlüssel der alten Epoche ist beendet").toBe(false);
    expect(a.m.get(`skw:${"a".repeat(64)}`)).toMatchObject({ grund: "ablage-wiederhergestellt" });
    const lesen = await E.schluesselEpocheLesen({ ablage: a });
    expect(lesen.ok).toBe(true);
    expect(lesen.epoche, "wirklich eine neue Epoche").not.toBe(erste.epoche);
  });
  it("schluesselWiderrufen: lässt sich die Bindung nicht erneuern, wird der Widerruf nicht als vollständig gemeldet", async () => {
    const a = speicher();
    await E.schluesselEpoche({ ablage: a });
    a.sperre.add(E.BINDUNG_SCHLUESSEL);
    const sk = { bestand: "r", mandantId: "m1", bis: Date.now() + 30 * TAG, epoche: "x" };
    a.m.set(SK1, sk);
    expect(await SK.schluesselWiderrufen(SK1, sk, "sicherheitsreset", { ablage: a })).toBe("ohne-bindung");
    expect(a.m.has(SK1), "der Schlüssel ist trotzdem gelöscht").toBe(false);
    expect(a.m.get(`skw:${"a".repeat(64)}`), "und der Vermerk steht").toMatchObject({ grund: "sicherheitsreset" });
  });

  it("schluesselWiderrufen ohne bestehende Epoche legt keine an", async () => {
    const a = speicher();
    const sk = { bestand: "r", mandantId: "m1", bis: Date.now() + 30 * TAG };
    a.m.set(SK1, sk);
    expect(await SK.schluesselWiderrufen(SK1, sk, "sicherheitsreset", { ablage: a })).toBe("voll");
    expect(a.m.has(E.BINDUNG_SCHLUESSEL), "keine Bindung angelegt").toBe(false);
    await expect(readFile(path.join(E.zustandsVerzeichnis(), E.EPOCHE_DATEI))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("schluesselWiderrufen: nur Ablageschlüssel sk:… werden widerrufen, nichts anderes (auch kein Vermerk skw:… oder Index)", async () => {
    const a = speicher();
    a.m.set("skw:abc", { grund: "x" });
    a.m.set("skraum:r:abc", { x: 1 });
    for (const schluessel of ["skw:abc", "skraum:r:abc", "abc", "", 7]) {
      expect(await SK.schluesselWiderrufen(schluessel, { bestand: "r", mandantId: "m1" }, "sicherheitsreset", { ablage: a })).toBe(false);
    }
    expect([...a.m.keys()].sort(), "nichts gelöscht oder geschrieben").toEqual(["skraum:r:abc", "skw:abc"]);
  });
});

/* mu1, Teil 2: Pfade, Epochendatei und Lesefehler der Schlüsselepoche. */
describe("Mutationsprüfung mu1: Zustandsverzeichnis, Epochendatei und Lesefehler", () => {
  let wurzel;
  let alt;
  let n = 0;
  const speicher = (o = {}) => {
    const m = new Map();
    return { m,
      get: async (k) => { if (o.lesefehler) throw new Error("nicht lesbar"); return m.has(k) ? structuredClone(m.get(k)) : null; },
      setJSON: async (k, v) => { if (o.schreibfehler) throw new Error("nicht beschreibbar"); m.set(k, structuredClone(v)); },
      delete: async (k) => { m.delete(k); },
      list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
  };
  beforeAll(async () => {
    alt = process.env.CENTRIC_ZUSTAND;
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-skmu1b-"));
  });
  afterAll(async () => {
    if (alt === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = alt;
    await rm(wurzel, { recursive: true, force: true });
  });
  beforeEach(() => { process.env.CENTRIC_ZUSTAND = path.join(wurzel, `z${++n}`); });

  it("Zustandsverzeichnis und Ablage dürfen sich in keiner Richtung überlappen; Namensvettern gelten nicht als überlappend", async () => {
    const oben = path.join(wurzel, "oben");
    const unten = path.join(oben, "unten");
    await mkdir(unten, { recursive: true });
    expect(E.ueberlappen(oben, unten)).toBe(true);
    expect(E.ueberlappen(unten, oben)).toBe(true);
    expect(E.ueberlappen(oben, oben)).toBe(true);
    expect(E.ueberlappen(path.join(wurzel, "ab"), path.join(wurzel, "abc"))).toBe(false);
  });

  it("eine Epochendatei ohne gültige Bindung (oder Epoche) zählt als unbrauchbar: neue Epoche, nicht die alte", async () => {
    const verz = path.join(wurzel, `epoche-form-${n}`);
    await mkdir(verz, { recursive: true });
    const datei = path.join(verz, E.EPOCHE_DATEI);
    const gut = "a".repeat(32);
    for (const [was, inhalt] of [["ohne Bindung", { epoche: gut }], ["Bindung falsch geformt", { epoche: gut, bindung: "xyz" }],
      ["Epoche zu lang", { epoche: `${gut}a`, bindung: gut }], ["Bindung zu kurz", { epoche: gut, bindung: gut.slice(1) }],
      ["Großbuchstaben", { epoche: gut.toUpperCase().replace(/A/g, "F"), bindung: gut }],
      ["Epoche falsch geformt", { epoche: "xyz", bindung: gut }], ["kein JSON", "{ kaputt"]]) {
      await writeFile(datei, typeof inhalt === "string" ? inhalt : JSON.stringify(inhalt));
      expect(await E.epocheDateiLesen(verz), was).toBeNull();
    }
    await writeFile(datei, JSON.stringify({ epoche: gut, bindung: "b".repeat(32) }));
    expect(await E.epocheDateiLesen(verz)).toMatchObject({ epoche: gut });
  });

  it("ein Lesefehler der Epochendatei (nicht: fehlt) wirft, statt als fehlend zu gelten", async () => {
    const verz = path.join(wurzel, `epoche-fehler-${n}`);
    await mkdir(path.join(verz, E.EPOCHE_DATEI), { recursive: true });   // ein Verzeichnis statt der Datei: EISDIR
    await expect(E.epocheDateiLesen(verz)).rejects.toMatchObject({ code: "BESTAND_UNLESBAR" });
    process.env.CENTRIC_ZUSTAND = verz;
    const a = speicher();
    await expect(E.schluesselEpoche({ ablage: a })).rejects.toMatchObject({ code: "BESTAND_UNLESBAR" });
    expect(a.m.size, "keine Bindung geschrieben, keine neue Epoche begonnen").toBe(0);
  });

  it("die Epochendatei ist nur für den Dienst lesbar und schreibbar (Modus 0600)", async () => {
    if (process.platform === "win32") return;
    await E.schluesselEpoche({ ablage: speicher() });
    const modus = (await stat(path.join(E.zustandsVerzeichnis(), E.EPOCHE_DATEI))).mode & 0o777;
    expect(modus.toString(8)).toBe("600");
  });

  it("ein nicht schreibbares Zustandsverzeichnis ist „kritisch“ (der Dienst meldet 503), ein noch nicht angelegtes nicht", async () => {
    if (process.platform === "win32" || (process.getuid && process.getuid() === 0)) return;   // Root darf immer schreiben
    const verz = process.env.CENTRIC_ZUSTAND;
    expect((await E.zustandsVerzeichnisPruefen()).stufe, "noch nicht angelegt, Elternverzeichnis schreibbar").toBe("ok");
    await mkdir(verz, { recursive: true });
    expect((await E.zustandsVerzeichnisPruefen()).stufe).toBe("ok");
    await chmod(verz, 0o500);
    try {
      expect(await E.zustandsVerzeichnisPruefen()).toEqual({ stufe: "kritisch", text: "Zustandsverzeichnis nicht schreibbar" });
    } finally { await chmod(verz, 0o700); }
  });

  it("ein Lesefehler oder Schreibfehler der Bindung beginnt keine Epoche, sondern wirft (der Dienst antwortet 503)", async () => {
    await expect(E.schluesselEpoche({ ablage: speicher({ lesefehler: true }) })).rejects.toThrow(/Schlüsselbindung nicht lesbar/);
    const a = speicher({ schreibfehler: true });
    await expect(E.schluesselEpoche({ ablage: a })).rejects.toThrow(/Schlüsselbindung nicht schreibbar/);
    expect(a.m.size, "keine Bindung steht").toBe(0);
  });

  it("der Grund der neuen Epoche folgt aus dem Zustand von Epochendatei und Bindung (erstmals, Datei fehlt, zurückgespielt, Bindung fehlt)", async () => {
    const a = speicher();
    const erste = await E.schluesselEpoche({ ablage: a });
    expect(erste.erneuert).toBe("erstmals");
    expect((await E.schluesselEpoche({ ablage: a })).erneuert, "unverändert: keine neue Epoche").toBeNull();
    const datei = path.join(E.zustandsVerzeichnis(), E.EPOCHE_DATEI);
    await rm(datei);
    expect((await E.schluesselEpoche({ ablage: a })).erneuert, "Datei weg, Bindung da").toBe("epoche-fehlt");
    a.m.set(E.BINDUNG_SCHLUESSEL, { bindung: "0".repeat(32) });
    expect((await E.schluesselEpoche({ ablage: a })).erneuert, "Bindung passt nicht").toBe("ablage-zurueckgespielt");
    a.m.delete(E.BINDUNG_SCHLUESSEL);
    expect((await E.schluesselEpoche({ ablage: a })).erneuert, "Bindung fehlt, Datei da").toBe("bindung-fehlt");
  });

  it("schluesselEpocheLesen: ein Lesefehler der Bindung ist nicht-lesbar, nie ok; eine Bindung, die nicht zur Datei passt, ist zurückgespielt", async () => {
    const a = speicher();
    const erste = await E.schluesselEpoche({ ablage: a });
    expect(await E.schluesselEpocheLesen({ ablage: a })).toEqual({ ok: true, epoche: erste.epoche });
    expect(await E.schluesselEpocheLesen({ ablage: speicher({ lesefehler: true }) })).toEqual({ ok: false, grund: "nicht-lesbar" });
    a.m.set(E.BINDUNG_SCHLUESSEL, { bindung: "0".repeat(32) });
    expect(await E.schluesselEpocheLesen({ ablage: a })).toEqual({ ok: false, grund: "ablage-zurueckgespielt" });
    a.m.delete(E.BINDUNG_SCHLUESSEL);
    expect(await E.schluesselEpocheLesen({ ablage: a })).toEqual({ ok: false, grund: "bindung-fehlt" });
  });
});
