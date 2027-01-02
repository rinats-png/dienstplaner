/* ==========================================================================
   V21 — Einrichtung bis Kündigung mit Export: die Lücken neben den vorhandenen Prüfungen

   - Vollausgabe und Auskunft je Rolle (nur die Leitung bekommt den Betrieb).
   - Trennung zwischen zwei Betrieben eines Raums einschließlich der Nebendaten (Einsatznachweise, Planhistorie).
   - Fehlerfälle: unlesbarer Monatsstand ergibt keinen Teilexport; ein entfernter Betrieb beendet nur seinen Schlüssel.
   - Raumlöschung (Kündigung): offene Einladungen enden mit dem Raum, auch nach Neuanlage unter demselben Namen;
     der Nachbarraum bleibt vollständig nutzbar.
   Über die echten Handler, nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { aufbauen } from "./hilfen/szenario.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;
const RAUM = "r-v21-kuendigt", NACHBAR = "r-v21-bleibt";
let Z, einladung, V, ablage, dateiname, H, nr = 0;

const person = (id, rolle) => ({ id, vorname: "V", nachname: `Zzmarke-${id}`, rolle, status: "aktiv", bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB" }], personen,
  abweichungen: {}, nachrichten: [], notrufe: [], anfragen: [] });
const haus1 = () => betrieb("m1", [person("al", "leitung"), person("ap", "planer"), person("as", "subplaner"),
  person("am", "mitarbeiter"), person("ar", "betriebsrat")]);
const haus2 = () => betrieb("m2", [person("bl", "leitung"), person("bm", "mitarbeiter")]);
const schreiben = async (raum, mandanten) => {
  const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 9, mandanten }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
};

/** Zugangscode wie aus /api/zugaenge, dann die gewöhnliche Anmeldung. */
async function zugang(raum, rolle, personId, { mandantId = "m1", stelle = 0, demo = false } = {}) {
  const code = `VEIN-${String(++nr).padStart(4, "0")}-CODE`;
  await Z.K.kontoSchreiben(Z.laden(), ablage(code), { name: rolle, bestand: raum, rolle, person: personId, betrieb: stelle,
    ...(mandantId ? { mandantId } : {}), demo });
  const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.daten.token, `${rolle}: ${JSON.stringify(a.daten)}`).toBeTruthy();
  return a.daten.token;
}
const lesen = (pfad, token) => Z.bearer(Z.daten, pfad, token);
const post = (pfad, token, rumpf) => Z.bearer(Z.daten, pfad, token, { methode: "POST", rumpf });
const schluessel = async (token) => {
  const s = await post("/api/sicherungsschluessel", token, {});
  expect(s.status, JSON.stringify(s.daten)).toBe(200);
  return s.daten.schluessel;
};
const einladen = async (token, personId) => {
  const e = await Z.bearer(einladung, "/api/einladung", token, { methode: "POST", rumpf: { personId } });
  expect(e.status, JSON.stringify(e.daten)).toBe(200);
  return e.daten.einladung;
};
const annehmen = (wert) => Z.bearer(einladung, "/api/einladung/annehmen", null, { methode: "POST", rumpf: { einladung: wert } });
const eintraege = async (praefix) => {
  const aus = [];
  for (const b of (await Z.laden().list({ prefix: praefix })).blobs) aus.push([b.key, await Z.laden().get(b.key, { type: "json" })]);
  return aus;
};
async function betreiber() {
  const eigen = `op-v21-${nr + 1}`;
  return zugang(eigen, "betreiber", null, { mandantId: null });
}
async function loeschen(raum) {
  const t = await betreiber();
  const v = await lesen(`/api/raum-loeschen-vorschau?bestand=${raum}`, t);
  expect(v.status, JSON.stringify(v.daten)).toBe(200);
  const l = await post("/api/raum-loeschen", t, { bestand: raum, bestaetigung: v.daten.bestaetigung, vorschau: v.daten.stand });
  return { vorschau: v.daten, ...l };
}

beforeAll(async () => {
  Z = await aufbauen("v21");
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  H = await import("../server/lib/einsatz-nachweis.mjs");
  ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
  ({ dateiname } = await import("../server/lib/ablage.mjs"));
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });

describe("Export je Rolle und je Betrieb", () => {
  const T = {};
  beforeAll(async () => {
    await schreiben(RAUM, [haus1(), haus2()]);
    await schreiben(NACHBAR, [haus1()]);
    for (const [n, rolle, p] of [["leitung", "leitung", "al"], ["planer", "planer", "ap"], ["sv", "subplaner", "as"],
      ["mitarbeiter", "mitarbeiter", "am"], ["br", "betriebsrat", "ar"]]) T[n] = await zugang(RAUM, rolle, p);
    T.leitung2 = await zugang(RAUM, "leitung", "bl", { mandantId: "m2", stelle: 1 });
    T.betreiber = await betreiber();
    for (const [m, marke, p] of [["m1", "NACHWEIS-EINS", "am"], ["m2", "NACHWEIS-ZWEI", "bm"]]) {
      await Z.laden().setJSON(H.nachweisSchluessel(RAUM, m), { v: 1, mandantId: m, eintraege: [{ id: marke, personId: p }] });
      await Z.laden().setJSON(`planhistorie:${RAUM}:${m}`, { v: 1, mandantId: m, eintraege: [
        { id: `PLAN-${m}`, von: "2026-01-01", bis: "2026-01-31", dienste: [], personen: [{ personId: p, tage: [["2026-01-02", "F"]] }] }] });
    }
  }, LIMIT);

  it("Vollausgabe: jede andere Rolle und der Betreiber bekommen 403 ohne Inhalt; Auskunft über Dritte nur die Leitung", async () => {
    for (const rolle of ["planer", "sv", "mitarbeiter", "br", "betreiber"]) {
      const v = await lesen("/api/vollausgabe", T[rolle]);
      expect(v.status, rolle).toBe(403);
      expect(JSON.stringify(v.daten), rolle).not.toContain("Zzmarke-");
      const a = await lesen("/api/auskunft?person=al", T[rolle]);
      expect(a.status, `${rolle}: Auskunft`).toBe(403);
      expect(JSON.stringify(a.daten), rolle).not.toContain("Zzmarke-");
    }
  }, LIMIT);

  it("zwei Betriebe eines Raums: Sitzung und Schlüssel liefern nur den eigenen, auch Nachweise und Planhistorie", async () => {
    const sk1 = await schluessel(T.leitung), sk2 = await schluessel(T.leitung2);
    const va1 = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: RAUM, mandantId: "m1" });
    const va2 = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: RAUM, mandantId: "m2" });
    for (const [wer, token, eigen, fremd] of [["Leitung 1", T.leitung, "m1", "m2"], ["Leitung 2", T.leitung2, "m2", "m1"],
      ["Schlüssel 1", sk1, "m1", "m2"], ["Schlüssel 2", sk2, "m2", "m1"]]) {
      const pfad = wer === "Leitung 1" ? `/api/vollausgabe?${va1.qs}` : wer === "Leitung 2" ? `/api/vollausgabe?${va2.qs}` : "/api/vollausgabe";
      const v = await lesen(pfad, token);
      expect(v.status, `${wer}: ${JSON.stringify(v.daten)}`).toBe(200);
      expect(v.daten.bestand.mandanten.map((m) => m.id), wer).toEqual([eigen]);
      const text = JSON.stringify(v.daten);
      expect(text, wer).toContain(eigen === "m1" ? "NACHWEIS-EINS" : "NACHWEIS-ZWEI");
      expect(text, wer).toContain(`PLAN-${eigen}`);
      for (const marke of fremd === "m1" ? ["NACHWEIS-EINS", "PLAN-m1", "Zzmarke-al"] : ["NACHWEIS-ZWEI", "PLAN-m2", "Zzmarke-bl"])
        expect(text, `${wer}: ${marke}`).not.toContain(marke);
    }
  }, LIMIT);
});

describe("Fehlerfälle beim Export", () => {
  it("unlesbarer Monatsstand: kein Teilexport, weder für die Leitung noch für den Schlüssel noch als Auskunft", async () => {
    const raum = "r-v21-defekt";
    await schreiben(raum, [{ ...haus1(), abweichungen: { "am|2026-10-05": "F" } }]);
    const t = await zugang(raum, "leitung", "al");
    const sk = await schluessel(t);
    const vaDefekt = await vollausgabeFreigabeEinrichten(Z.laden(), { raum, mandantId: "m1" });
    expect((await lesen("/api/vollausgabe", sk)).status).toBe(200);
    const name = dateiname(`scherbe:${raum}:m1:2026-10`);
    const datei = (await readdir(Z.wurzel, { recursive: true })).find((f) => path.basename(f).startsWith(name));
    expect(datei, "Scherbe gefunden").toBeTruthy();
    await writeFile(path.join(Z.wurzel, datei), "{kaputt");
    for (const [wer, pfad, token] of [["Leitung", `/api/vollausgabe?${vaDefekt.qs}`, t], ["Schlüssel", "/api/vollausgabe", sk],
      ["Auskunft", "/api/auskunft?person=am", t]]) {
      const r = await lesen(pfad, token);
      expect(r.status, wer).toBe(503);
      expect(JSON.stringify(r.daten), wer).not.toContain("Zzmarke-");
    }
  }, LIMIT);

  it("ein aus dem Raum entfernter Betrieb: sein Schlüssel liest nichts mehr, der des anderen Betriebs weiter nur den eigenen", async () => {
    const raum = "r-v21-entfernt";
    await schreiben(raum, [haus1(), haus2()]);
    const sk1 = await schluessel(await zugang(raum, "leitung", "al"));
    const sk2 = await schluessel(await zugang(raum, "leitung", "bl", { mandantId: "m2", stelle: 1 }));
    await schreiben(raum, [haus1()]);
    const weg = await lesen("/api/vollausgabe", sk2);
    expect([401, 404]).toContain(weg.status);
    expect(JSON.stringify(weg.daten)).not.toContain("Zzmarke-");
    const da = await lesen("/api/vollausgabe", sk1);
    expect(da.status).toBe(200);
    expect(da.daten.bestand.mandanten.map((m) => m.id)).toEqual(["m1"]);
  }, LIMIT);
});

describe("Kündigung: Raumlöschung nach dem Export", () => {
  const EINL = {};
  let sk, skN, leitung, nachbarLeitung;
  const RAEUME = ["r-v21-ende", "r-v21-weiter"];

  beforeAll(async () => {
    const [ende, weiter] = RAEUME;
    await schreiben(ende, [haus1()]);
    await schreiben(weiter, [haus1()]);
    leitung = await zugang(ende, "leitung", "al");
    nachbarLeitung = await zugang(weiter, "leitung", "al");
    sk = await schluessel(leitung);
    skN = await schluessel(nachbarLeitung);
    EINL.ende = await einladen(leitung, "am");
    EINL.zweite = await einladen(leitung, "ap");
    EINL.weiter = await einladen(nachbarLeitung, "am");
    for (const raum of RAEUME) {
      const w = await V.rueckrufwegHinterlegen(Z.laden(), { raum, mandantId: "m1", betrieb: 0, art: "telefon",
        bezug: "VERTRAG-1", person: "al", von: "ap" });
      expect(w.ok, JSON.stringify(w)).toBe(true);
      await Z.laden().setJSON(`vertretung:V-${raum}`, { v: 2, id: `V-${raum}`, raum, mandantId: "m1", person: "al" });
    }
  }, LIMIT);

  it("nach der Löschung bleibt vom Raum keine Einladung, kein Token, kein Rückrufweg; der Nachbarraum bleibt ganz", async () => {
    const [ende, weiter] = RAEUME;
    const vorher = (await lesen(`/api/raum-loeschen-vorschau?bestand=${ende}`, await betreiber())).daten.umfang.weitere;
    const l = await loeschen(ende);
    expect(l.status, JSON.stringify(l.daten)).toBe(200);
    /* Die Vorschau zählt Einladungen, Rückrufweg und Benennung mit. */
    expect(vorher).toBeGreaterThanOrEqual(4);
    for (const praefix of ["einladung:", "token:", "rueckrufweg:", "vertretung:"]) {
      const rest = await eintraege(praefix);
      expect(rest.filter(([, v]) => v && (v.raum === ende || v.bestand === ende)), praefix).toEqual([]);
      expect(rest.filter(([, v]) => v && (v.raum === weiter || v.bestand === weiter)).length, `Nachbar ${praefix}`).toBeGreaterThan(0);
    }
    expect((await lesen("/api/vollausgabe", sk)).status).toBe(401);
    expect((await lesen("/api/vollausgabe", leitung)).status).toBe(401);
    expect((await lesen("/api/vollausgabe", skN)).status).toBe(200);
    expect((await annehmen(EINL.weiter)).status).toBe(200);
  }, LIMIT);

  it("eine alte Einladung gilt auch nach Neuanlage unter demselben Namen mit denselben Kennungen nicht", async () => {
    const [ende] = RAEUME;
    await schreiben(ende, [haus1()]);
    for (const wert of [EINL.ende, EINL.zweite]) {
      const r = await annehmen(wert);
      expect(r.status, JSON.stringify(r.daten)).toBe(410);
      expect(r.daten.zugangscode).toBeUndefined();
    }
    const konten = Object.values(await Z.K.alleKonten(Z.laden())).filter((k) => k && k.bestand === ende);
    expect(konten).toEqual([]);
  }, LIMIT);

  it("bleibt ein Token liegen, ist die Löschung unvollständig und wiederholbar; ein fremdes, kaputtes Token hält nicht auf", async () => {
    const raum = "r-v21-haengt";
    await schreiben(raum, [haus1()]);
    await einladen(await zugang(raum, "leitung", "al"), "am");
    const [tokenSchluessel] = (await eintraege("token:")).find(([, v]) => v.bestand === raum);
    await Z.laden().setJSON("token:v21-fremd-kaputt", {});
    const name = dateiname("token:v21-fremd-kaputt");
    const datei = (await readdir(Z.wurzel, { recursive: true })).find((f) => path.basename(f).startsWith(name));
    await writeFile(path.join(Z.wurzel, datei), "{kaputt");

    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    const echt = Z.laden();
    const stoert = new Proxy(echt, { get: (ziel, feld) => {
      if (feld === "delete") return async (k) => {
        if (k === tokenSchluessel) throw Object.assign(new Error("Platte"), { code: "EBUSY" });
        return ziel.delete(k);
      };
      const wert = ziel[feld];
      return typeof wert === "function" ? wert.bind(ziel) : wert;
    } });
    const erst = await raumLoeschen(stoert, Z.ablageArbeit(), raum);
    expect(erst.vollstaendig).toBe(false);
    expect(erst.fehler.map((f) => f.schluessel)).toContain(tokenSchluessel);
    expect((await eintraege("einladung:")).filter(([, v]) => v.raum === raum)).toHaveLength(1);
    expect(await echt.get(`kern:${raum}`, { type: "json" })).toBeTruthy();

    const zweit = await raumLoeschen(echt, Z.ablageArbeit(), raum);
    expect(zweit, JSON.stringify(zweit)).toMatchObject({ vollstaendig: true });
    expect((await eintraege("einladung:")).filter(([, v]) => v.raum === raum)).toEqual([]);
    expect(await echt.get(tokenSchluessel, { type: "json" })).toBeFalsy();
  }, LIMIT);
});

/* RG (W17, N4 und N2): Der Export lässt Nachweise nie still weg, und die Raumlöschung lässt keinen zweiten Faktor eines
   Code-Zugangs des Raums und keine offene Datenrettungsfreigabe liegen. */
describe("Export: unlesbare Einsatznachweise ergeben keinen Teilexport", () => {
  it("falsch geformte Ablage: Vollausgabe (Sitzung, Schlüssel) und Auskunft 503 ohne Inhalt, die Betriebssicherung scheitert sichtbar", async () => {
    const raum = "r-v21-nachweisdefekt";
    await schreiben(raum, [haus1()]);
    await Z.laden().setJSON(H.nachweisSchluessel(raum, "m1"), { v: 1, mandantId: "m1", eintraege: [{ id: "NACHWEIS-DEFEKT", personId: "am" }] });
    const t = await zugang(raum, "leitung", "al");
    const sk = await schluessel(t);
    const vaNw = await vollausgabeFreigabeEinrichten(Z.laden(), { raum, mandantId: "m1" });
    for (const [wer, pfad, token] of [["Leitung", `/api/vollausgabe?${vaNw.qs}`, t], ["Schlüssel", "/api/vollausgabe", sk], ["Auskunft", "/api/auskunft?person=am", t]]) {
      const r = await lesen(pfad, token);
      expect(r.status, `${wer} (heil)`).toBe(200);
      /* Die Vollausgabe nennt die Nachweise, die Auskunft der Leitung zählt sie ohne Namen Dritter. */
      expect(r.daten.einsatzNachweise, wer).toHaveLength(1);
    }
    /* Die Ablage ist da, hat aber nicht die erwartete Form. */
    await Z.laden().setJSON(H.nachweisSchluessel(raum, "m1"), { v: 1, mandantId: "m1", eintraege: "kaputt" });
    for (const [wer, pfad, token] of [["Leitung", `/api/vollausgabe?${vaNw.qs}`, t], ["Schlüssel", "/api/vollausgabe", sk], ["Auskunft", "/api/auskunft?person=am", t]]) {
      const r = await lesen(pfad, token);
      expect(r.status, `${wer}: ${JSON.stringify(r.daten).slice(0, 200)}`).toBe(503);
      expect(JSON.stringify(r.daten), wer).not.toContain("Zzmarke-");
    }
    const sich = await post("/api/sicherung", t, {});
    expect(sich.status, JSON.stringify(sich.daten)).toBe(503);
    expect(sich.daten.code).toBe("SICHERUNG_FEHLGESCHLAGEN");
    /* Gegenprobe: fehlt die Ablage ganz, ist das kein Fehler (kein Nachweis vorhanden). */
    await Z.laden().delete(H.nachweisSchluessel(raum, "m1"));
    expect((await lesen(`/api/vollausgabe?${vaNw.qs}`, t)).status).toBe(200);
  }, LIMIT);
});

describe("Kündigung: zweiter Faktor der Code-Zugänge und Datenrettungsfreigabe gehen mit dem Raum", () => {
  it("nach der Löschung liegt weder zweifaktor: der Codes des Raums noch datenrettung: des Raums; Nachbarraum unberührt", async () => {
    const [raum, nachbar] = ["r-v21-faktor", "r-v21-faktor-nachbar"];
    const { rollenZweifaktorId, betreiberZweifaktorId } = await import("../server/lib/betreiber-zweifaktor.mjs");
    const { datenrettungFreigeben } = await import("../server/lib/sicherungen.mjs");
    await schreiben(raum, [haus1()]);
    await schreiben(nachbar, [haus1()]);
    const code = (n) => ablage(`VEIN-${String(n).padStart(4, "0")}-CODE`);
    await zugang(raum, "leitung", "al"); const eigen1 = code(nr);
    await zugang(raum, "planer", "ap"); const eigen2 = code(nr);
    await zugang(nachbar, "leitung", "al"); const fremd = code(nr);
    const faktoren = [`zweifaktor:${rollenZweifaktorId(eigen1)}`, `zweifaktor:${betreiberZweifaktorId(eigen2)}`];
    const fremdFaktor = `zweifaktor:${rollenZweifaktorId(fremd)}`;
    for (const k of [...faktoren, fremdFaktor]) await Z.laden().setJSON(k, { stand: "aktiv", geheimnis: "synthetisch" });
    for (const r of [raum, nachbar]) await datenrettungFreigeben(Z.laden(), { raum: r, betrieb: "m1", marke: "m", grund: "x".repeat(25), durch: "Pruefung" });

    const l = await loeschen(raum);
    expect(l.status, JSON.stringify(l.daten)).toBe(200);
    for (const k of faktoren) expect(await Z.laden().get(k, { type: "json" }), k).toBeFalsy();
    expect(await Z.laden().get(`datenrettung:${raum}`, { type: "json" })).toBeFalsy();
    expect(await Z.laden().get(fremdFaktor, { type: "json" }), "Nachbar: Faktor").toBeTruthy();
    expect(await Z.laden().get(`datenrettung:${nachbar}`, { type: "json" }), "Nachbar: Freigabe").toBeTruthy();
  }, LIMIT);
});

describe("Kündigung: scheitert das Entfernen des zweiten Faktors, bleibt die Löschung wiederholbar", () => {
  it("der Faktor bleibt gesperrt-sichtbar im Ergebnis, die Code-Einträge stehen noch; der zweite Lauf räumt alles", async () => {
    const raum = "r-v21-faktor-haengt";
    const { rollenZweifaktorId } = await import("../server/lib/betreiber-zweifaktor.mjs");
    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    await schreiben(raum, [haus1()]);
    await zugang(raum, "leitung", "al");
    const codeSchl = ablage(`VEIN-${String(nr).padStart(4, "0")}-CODE`);
    const faktor = `zweifaktor:${rollenZweifaktorId(codeSchl)}`;
    await Z.laden().setJSON(faktor, { stand: "aktiv", geheimnis: "synthetisch" });
    const echt = Z.laden();
    const stoert = new Proxy(echt, { get: (ziel, feld) => {
      if (feld === "delete") return async (k) => {
        if (k === faktor) throw Object.assign(new Error("Platte"), { code: "EBUSY" });
        return ziel.delete(k);
      };
      const wert = ziel[feld];
      return typeof wert === "function" ? wert.bind(ziel) : wert;
    } });
    const erst = await raumLoeschen(stoert, Z.ablageArbeit(), raum);
    expect(erst.vollstaendig).toBe(false);
    expect(erst.fehler.map((f) => f.schluessel)).toContain("zweifaktor:*");
    expect(await echt.get(faktor, { type: "json" })).toBeTruthy();
    expect(await echt.get(`konto:${codeSchl}`, { type: "json" }), "Code-Eintrag als Wegweiser").toBeTruthy();
    const zweit = await raumLoeschen(echt, Z.ablageArbeit(), raum);
    expect(zweit, JSON.stringify(zweit)).toMatchObject({ vollstaendig: true });
    expect(await echt.get(faktor, { type: "json" })).toBeFalsy();
    expect(await echt.get(`konto:${codeSchl}`, { type: "json" })).toBeFalsy();
  }, LIMIT);
});

describe("Kündigung: ein Lesefehler an einem Faktor hält die übrigen Codes nicht auf", () => {
  it("der zweite Code verliert seinen Faktor trotzdem, der Fehler wird gemeldet, der Wiederholungslauf räumt den Rest", async () => {
    const raum = "r-v21-faktor-lesefehler";
    const { rollenZweifaktorId } = await import("../server/lib/betreiber-zweifaktor.mjs");
    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    await schreiben(raum, [haus1()]);
    await zugang(raum, "leitung", "al"); const c1 = ablage(`VEIN-${String(nr).padStart(4, "0")}-CODE`);
    await zugang(raum, "planer", "ap"); const c2 = ablage(`VEIN-${String(nr).padStart(4, "0")}-CODE`);
    const [f1, f2] = [c1, c2].map((c) => `zweifaktor:${rollenZweifaktorId(c)}`);
    for (const k of [f1, f2]) await Z.laden().setJSON(k, { stand: "aktiv", geheimnis: "synthetisch" });
    const echt = Z.laden();
    /* Der Faktor des ersten Codes ist nicht lesbar (Lesefehler); die Reihenfolge der Codes ist nicht festgelegt. */
    const stoert = new Proxy(echt, { get: (ziel, feld) => {
      if (feld === "get") return async (k, o) => { if (k === f1) throw Object.assign(new Error("Platte"), { code: "EIO" }); return ziel.get(k, o); };
      const w = ziel[feld];
      return typeof w === "function" ? w.bind(ziel) : w;
    } });
    const erst = await raumLoeschen(stoert, Z.ablageArbeit(), raum);
    expect(erst.vollstaendig).toBe(false);
    expect(erst.fehler.map((f) => f.schluessel)).toContain("zweifaktor:*");
    expect(await echt.get(f2, { type: "json" }), "der übrige Faktor ist trotz des Fehlers weg").toBeFalsy();
    expect(await echt.get(f1, { type: "json" }), "der nicht lesbare bleibt bis zum Wiederholungslauf").toBeTruthy();
    expect(await echt.get(`konto:${c1}`, { type: "json" }), "Wegweiser bleibt").toBeTruthy();
    const zweit = await raumLoeschen(echt, Z.ablageArbeit(), raum);
    expect(zweit, JSON.stringify(zweit)).toMatchObject({ vollstaendig: true });
    expect(await echt.get(f1, { type: "json" })).toBeFalsy();
  }, LIMIT);
});
