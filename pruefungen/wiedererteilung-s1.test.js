/* ==========================================================================
   Betreiberwerkzeug „Beendeten Zugang neu erteilen“ (Stabilisierung S1). Synthetische Daten. Geprüft über das
   Werkzeug selbst (server/werkzeug/zugang-neu-erteilen.mjs) und die echten Handler.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { readFile, writeFile, rm, mkdtemp, cp, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";

/* Für den Abbruch mitten im Ablauf: die Code-Erzeugung kann auf Ansage scheitern. */
const stoerung = vi.hoisted(() => ({ code: false, abgleich: false, sperren: false }));
vi.mock("../server/lib/wiedereintritt-zugaenge.mjs", async (echt) => {
  const m = /** @type {any} */ (await echt());
  return { ...m, zugaengeDerPersonenZurueckziehen: (...a) => {
    if (stoerung.abgleich) throw new Error("Störung");
    return m.zugaengeDerPersonenZurueckziehen(...a);
  } };
});
/* Für den Abbruch zwischen Widerrufbuch und Sperre des Codes: nur das Sperren eines Kontos scheitert auf Ansage. */
vi.mock("../server/lib/konten.mjs", async (echt) => {
  const m = /** @type {any} */ (await echt());
  return { ...m, kontoAendern: (store, s, f) => (stoerung.sperren && f({ probe: true })?.gesperrt
    ? Promise.reject(new Error("Störung")) : m.kontoAendern(store, s, f)) };
});
vi.mock("../server/lib/zugangscode-ersteinrichtung.mjs", async (echt) => {
  const m = /** @type {any} */ (await echt());
  return { ...m, codeErzeugen: () => { if (stoerung.code) throw new Error("Störung"); return m.codeErzeugen(); } };
});

const LIMIT = 180000;
const FORT = "2024-03-31";
const TAG = 86_400_000;
const HEUTE = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
const kopie = (x) => JSON.parse(JSON.stringify(x));

let Z, W, L, TF, ZW, KO, SCH, V, WBMod, KBMod, LBMod, ABMod, BMMod;
const alleZ = [];
/** Getrennte Wegwerf-Ablage je Gruppe (bzw. je Sicherungsfall) verhindert O(N²)-Wachstum bei Scan, Sicherung und Wiederherstellung. */
async function frischeAblage(name) {
  if (Z) {
    WBMod.widerrufbuchVergessen();
    KBMod.kontowiderrufbuchVergessen();
    LBMod.loeschbuchVergessen();
    ABMod.geteiltLeeren();
    BMMod.geteilterStandLeeren();
  }
  Z = await aufbauen(name);
  alleZ.push(Z);
  process.env.CENTRIC_ZUSTAND = `${Z.wurzel}-zustand`;
}
beforeAll(async () => {
  await frischeAblage("wiedererteilung");
  W = await import("../server/werkzeug/zugang-neu-erteilen.mjs");
  L = await import("../server/lib/betreiber-wiedererteilung.mjs");
  TF = await import("../server/lib/zweifaktor.mjs");
  ZW = await import("../server/lib/betreiber-zweifaktor.mjs");
  KO = await import("../server/lib/konten.mjs");
  SCH = await import("../server/lib/codes.mjs");
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  WBMod = await import("../server/lib/widerrufbuch.mjs");
  KBMod = await import("../server/lib/kontowiderrufbuch.mjs");
  LBMod = await import("../server/lib/loeschbuch.mjs");
  ABMod = await import("../server/lib/ablage.mjs");
  BMMod = await import("../server/lib/bestand.mjs");
}, LIMIT);
afterAll(async () => {
  delete process.env.CENTRIC_ZUSTAND;
  for (const z of alleZ) await z.abbauen();
});

let nr = 0;
/** Ein Betreiberzugang mit aktivem zweiten Faktor; jeder Aufruf liefert einen frischen Einmalcode. */
async function betreiber({ faktor = true, rolle = "betreiber" } = {}) {
  const code = `betreiber-werkzeug-${++nr}-1846`;
  const s = SCH.ablageSchluessel(code);
  await KO.kontoSchreiben(Z.laden(), s, { name: "Betrieb", bestand: "betreiber-raum", rolle, person: null, betrieb: 0, angelegt: new Date().toISOString() });
  if (!faktor) return { code, totp: "000000", schluessel: s };
  const id = ZW.betreiberZweifaktorId(s);
  const b = await TF.zweifaktorBeginnen(Z.laden(), id, "B");
  const c = await TF.zweifaktorBestaetigen(Z.laden(), id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()));
  return { code, totp: c.wiederherstellung[0], rest: c.wiederherstellung.slice(1), schluessel: s };
}

/** Das Werkzeug aufrufen, mit frischem Betreibernachweis. */
async function werkzeug(argv, { nachweis, terminal = true } = {}) {
  await Z.taktLeeren();
  const n = nachweis || await betreiber();
  return W.ausfuehren(argv, process.env, { eingabe: async () => ({ code: n.code, totp: n.totp }), terminal });
}
const angaben = (w) => [...(w.sperre ? ["--sperre-uebergehen"] : []), "--raum", w.raum, "--betrieb", w.betrieb || "m1", "--person", w.person || "p_2", "--art", w.art || "code",
  "--anfrage-am", HEUTE, ...(w.email ? ["--email", w.email] : []), ...(w.aufheben ? ["--austritt-aufheben"] : [])];
const vorschau = (w, o) => werkzeug(["vorschau", ...angaben(w)], o);
const abdruck = (r) => /--bestaetigung: ([0-9a-f]{16})/.exec(r.text)?.[1];
const kanaele = (r) => [...r.text.matchAll(/^ {2}((?:rueckruf|leitung|eigen|kontakt):\S+)/gm)].map((m) => m[1]);
let az = 0;
/** Vorschau, dann Ausführung über den ersten (oder genannten) Kontaktweg. */
async function erteilen(w, { kanal, aktenzeichen = `AZ-${++az}`, o } = {}) {
  const v = await vorschau(w);
  expect(v.ok, v.text).toBe(true);
  const befehl = ["ausfuehren", ...angaben(w), "--kanal", kanal || kanaele(v)[0], "--zustimmung-am", HEUTE,
    "--aktenzeichen", aktenzeichen, "--bestaetigung", abdruck(v)];
  const r = await werkzeug(befehl, o);
  return { v, r, befehl, aktenzeichen };
}
const neuerCode = (r) => /Neuer Zugangscode[^\n]*\n {2}(\S+)/.exec(r.text)?.[1];

const raumStand = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum));
async function personAendern(raum, id, aendern) {
  const g = await raumStand(raum);
  const b = kopie(g.bestand);
  aendern(b.mandanten[0].personen.find((p) => p.id === id), b.mandanten[0]);
  const e = await Z.B.bestandSchreiben(Z.laden(), raum, b, { erwarteterStand: g.stand, durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
}
const austritt = (raum, id = "p_2") => personAendern(raum, id, (p) => { p.austritt = FORT; });
const zurueck = (raum, id = "p_2") => personAendern(raum, id, (p) => { delete p.austritt; });

async function anmeldenMitCode(code, extra = {}) {
  await Z.taktLeeren();
  return Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code, ...extra } });
}

/** Konto-Zeiten zurückdatieren: Adresse und Mitgliedschaft bestanden schon lange vor der Anfrage. */
async function altern(konto, raum, tage = 30) {
  const am = new Date(Date.now() - tage * TAG).toISOString();
  const s = Z.A.accountSchluessel(konto.email);
  await Z.laden().setJSON(s, { ...await Z.laden().get(s, { type: "json" }), emailVerifiziertAm: am });
  if (!raum) return;
  const m = Z.A.mitgliedSchluessel(konto.id, raum);
  await Z.laden().setJSON(m, { ...await Z.laden().get(m, { type: "json" }), aktiviertAm: am, eingeladenAm: am });
}
async function kontoAlt(was) {
  const k = await Z.kontoAnlegen(adresse(was));
  await altern(k, null);
  return k;
}

/** Ein Betrieb, in dem p_1 (mit `zwei`) und p_2 Leitung sind; p_2 hat Code und Sitzung. */
async function betrieb(was, { zwei = true, kontoP2 = false } = {}) {
  const raum = Z.raum(was);
  await Z.betriebAnlegen(raum, { rolle: "leitung" });
  await personAendern(raum, "p_2", (p) => { p.rolle = "leitung"; });
  let k1 = null;
  if (zwei) {
    k1 = await Z.kontoAnlegen(adresse(`l1-${was}`));
    await Z.mitgliedAnlegen(k1.id, raum, "leitung", "p_1");
    await altern(k1, raum);
  }
  const code = `alt-${was}-zugang-1846`;
  await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(code), { name: "p_2", bestand: raum, rolle: "leitung", person: "p_2", betrieb: 0, mandantId: "m1" });
  const anm = await anmeldenMitCode(code);
  expect(anm.status, JSON.stringify(anm.daten)).toBe(200);
  let k2 = null;
  if (kontoP2) {
    k2 = await Z.kontoAnlegen(adresse(`l2-${was}`));
    await Z.mitgliedAnlegen(k2.id, raum, "leitung", "p_2");
    await altern(k2, raum);
  }
  return { raum, k1, k2, code, sitzung: anm.daten.token };
}
/** Versehentlich wirksamer Austritt, bemerkt und zurückgenommen: alle alten Zugänge von p_2 sind beendet. */
async function versehen(l) { await austritt(l.raum); await zurueck(l.raum); }

/** Der Code öffnet nichts: keine Anmeldung, oder eine Sitzung, mit der der Betrieb nicht lesbar ist. */
async function codeOeffnetNichts(code, was = "") {
  const a = await anmeldenMitCode(code);
  if (a.status === 200) expect((await Z.bearer(Z.daten, "/api/bestand", a.daten.token)).status, `${was}: Sitzung`).not.toBe(200);
}

async function alterZugangTot(l) {
  expect((await anmeldenMitCode(l.code)).status, "alter Code").not.toBe(200);
  expect((await Z.bearer(Z.daten, "/api/bestand", l.sitzung)).status, "alte Sitzung").toBe(401);
}

/** Der neue Code verlangt zuerst die Einrichtung eines zweiten Faktors und führt danach hinein. */
async function codeFuehrtNurMitNeuemFaktorHinein(code) {
  const ohne = await anmeldenMitCode(code);
  expect(ohne.status, JSON.stringify(ohne.daten)).toBe(403);
  expect(ohne.daten.zweifaktor).toBe("einrichten");
  const b = await anmeldenMitCode(code, { zweifaktorAktion: "beginnen" });
  expect(b.status, JSON.stringify(b.daten)).toBe(200);
  const geheim = b.daten.geheimnis || b.daten.zweifaktor?.geheimnis;
  const c = await anmeldenMitCode(code, { zweifaktorAktion: "bestaetigen", zweifaktor: TF.totp(TF.base32Dekodieren(geheim), Date.now()) });
  expect(c.status, JSON.stringify(c.daten)).toBe(200);
}

describe("S1-Werkzeug: Leitungszugang nach versehentlich wirksamem Austritt", () => {
  it("Vorschau ändert nichts; Ausführung gibt einen neuen Code mit neuem Faktor, alles Alte bleibt tot", async () => {
    const l = await betrieb("versehen");
    await versehen(l);
    const vorher = (await raumStand(l.raum)).stand;
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(true);
    expect(v.text).toMatch(/nichts geändert/);
    expect(v.text).toMatch(/Rolle leitung/);
    expect(kanaele(v)).toEqual([expect.stringMatching(/^leitung:/)]);
    expect((await raumStand(l.raum)).stand).toBe(vorher);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));

    const { r, aktenzeichen } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    const code = neuerCode(r);
    expect(code).toBeTruthy();
    await alterZugangTot(l);
    await codeFuehrtNurMitNeuemFaktorHinein(code);

    const buch = (await L.vorgangsbuchLesen()).filter((x) => x.raum === l.raum);
    expect(buch.map((x) => x.schritt)).toEqual(["beginn", "fertig"]);
    expect(buch[1]).toMatchObject({ aktenzeichen, rolle: "leitung", personId: "p_2", kanal: expect.stringMatching(/^leitung:/), zustimmungAm: HEUTE });
    const roh = await readFile(path.join(process.env.CENTRIC_ZUSTAND, L.VORGANGSBUCH), "utf8");
    expect(roh).not.toContain(code);
    expect(roh).not.toContain("@"); // kollision-ok: die Datei darf gar keine Adresse enthalten
  }, LIMIT);

  it("doppelte Ausführung: derselbe Befehl, dasselbe Aktenzeichen und ein zweiter Vorgang erteilen nichts", async () => {
    const l = await betrieb("doppelt");
    await versehen(l);
    const { r, befehl, aktenzeichen } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
    const nochmal = await werkzeug(befehl);
    expect(nochmal.ok).toBe(false);
    expect(nochmal.text).toMatch(/schon erteilt/);
    const anders = await werkzeug(befehl.map((x) => (x === aktenzeichen ? "AZ-anders" : x)));
    expect(anders.ok).toBe(false);
    expect(anders.text).toMatch(/geltenden Zugang/);
  }, LIMIT);

  it("Betrieb mit einer Leitung: die frühere bestätigte Adresse zählt erst, wenn die Person wieder gilt", async () => {
    const l = await betrieb("einzig", { zwei: false, kontoP2: true });
    await versehen(l);
    const v = await vorschau({ raum: l.raum });
    expect(kanaele(v), v.text).toEqual([expect.stringMatching(/^eigen:/)]);
    const { r } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    await alterZugangTot(l);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
  }, LIMIT);

  /* Betreiberentscheidung 15.12. Nr. 10: Ein eingetragener Austritt wird durch keine Neuerteilung aufgehoben. Der Betrieb
     nimmt ihn selbst zurück (Datensatz korrigieren oder Wiedereintritt im Programm); erst danach erteilt das Werkzeug neu. */
  it("Betrieb mit einer Leitung, Austritt noch wirksam: das Werkzeug erteilt nichts; erst nach der Rücknahme durch den Betrieb, über den Rückrufweg", async () => {
    const l = await betrieb("rueckruf", { zwei: false, kontoP2: true });
    await austritt(l.raum);
    const ohneFlag = await vorschau({ raum: l.raum });
    expect(ohneFlag.ok).toBe(false);
    expect(ohneFlag.text).toMatch(/gilt laut Daten nicht/);
    const mitFlag = await vorschau({ raum: l.raum, aufheben: true });
    expect(mitFlag.ok).toBe(false);
    expect(mitFlag.text).toMatch(/--austritt-aufheben gibt es nicht mehr/);
    expect((await personVon(l.raum)).austritt).toBe(FORT);

    const alt = Date.now() - 30 * TAG;
    const w = await V.rueckrufwegHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", betrieb: 0, art: "telefon", bezug: "V-2024/7", person: "inhaber", von: "betreiber:x", ms: alt });
    expect(w.ok, JSON.stringify(w)).toBe(true);
    expect((await V.rueckrufwegBestaetigen(Z.laden(), { id: w.id, von: "p_9", ms: alt })).ok).toBe(true);
    /* Auch mit unabhängigem Rückrufweg bleibt es dabei: Der Austritt steht noch. */
    const erzwungen = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum }), "--kanal", `rueckruf:${w.id}`,
      "--zustimmung-am", HEUTE, "--aktenzeichen", "AZ-erzwungen", "--bestaetigung", "0000000000000000"]);
    expect(erzwungen.ok).toBe(false);
    expect((await personVon(l.raum)).austritt).toBe(FORT);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));

    /* Der Betrieb nimmt den Austritt selbst zurück (im Programm, mit eigener Berechtigung und Protokoll). */
    await zurueck(l.raum);
    const { v, r } = await erteilen({ raum: l.raum }, { kanal: `rueckruf:${w.id}` });
    expect(kanaele(v)).toContain(`rueckruf:${w.id}`);
    expect(r.ok, r.text).toBe(true);
    await alterZugangTot(l);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status).toBe("entzogen");
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
  }, LIMIT);

  /* Dasselbe für das E-Mail-Konto: erster Austritt, eine Leitung. */
  it("wirksamer Austritt bei einer Leitung: das eigene Konto wird nicht zugeordnet; nach der Rücknahme durch den Betrieb schon", async () => {
    const l = await betrieb("erstkonto", { zwei: false, kontoP2: true });
    const alt = Date.now() - 30 * TAG;
    const w = await V.rueckrufwegHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", betrieb: 0, art: "telefon", bezug: "V-2024/8", person: "inhaber", von: "betreiber:x", ms: alt });
    await V.rueckrufwegBestaetigen(Z.laden(), { id: w.id, von: "p_9", ms: alt });
    await austritt(l.raum);
    for (const aufheben of [false, true]) {
      const v = await vorschau({ raum: l.raum, aufheben, art: "konto", email: l.k2.email });
      expect(v.ok, v.text).toBe(false);
    }
    expect((await personVon(l.raum)).austritt).toBe(FORT);
    await zurueck(l.raum);
    const { v, r } = await erteilen({ raum: l.raum, art: "konto", email: l.k2.email });
    expect(v.text).toMatch(/dasselbe wie zuvor/);
    expect(r.ok, r.text).toBe(true);
    await alterZugangTot(l);
    const m = await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum);
    expect([m.status, m.rolle, m.person]).toEqual(["aktiv", "leitung", "p_2"]);
    const anm = await Z.anmelden(l.k2.email);
    expect(anm.status, JSON.stringify(anm.daten)).toBe(200);
  }, LIMIT);

  it("Austritt bei mehreren Zugängen verschiedener Rollen: nichts, der Umfang bleibt unberührt", async () => {
    const l = await betrieb("ruhtstreit", { zwei: false });
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel("alt-ruhtstreit-planer-1846"), { name: "p_2", bestand: l.raum, rolle: "planer", person: "p_2", betrieb: 0, mandantId: "m1" });
    await austritt(l.raum);
    for (const aufheben of [false, true]) {
      const v = await vorschau({ raum: l.raum, aufheben });
      expect(v.ok).toBe(false);
      expect(v.text).toMatch(aufheben ? /--austritt-aufheben gibt es nicht mehr/ : /gilt laut Daten nicht/);
    }
    expect((await personVon(l.raum)).austritt).toBe(FORT);
  }, LIMIT);

  /* Betreiberentscheidung 14.12.: Nach verstrichener Frist für die erste Anmeldung wird kontrolliert neu erteilt. */
  it("nie benutzter, verfristeter Leitungscode: das Werkzeug erteilt neu, ohne --sperre-uebergehen", async () => {
    const raum = Z.raum("verfristet");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "leitung"; });
    const k1 = await Z.kontoAnlegen(adresse("l1-verfristet"));
    await Z.mitgliedAnlegen(k1.id, raum, "leitung", "p_1");
    await altern(k1, raum);
    const alt = "alt-verfristet-zugang-1846";
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(alt), { name: "p_2", bestand: raum, rolle: "leitung", person: "p_2",
      betrieb: 0, mandantId: "m1", erstanmeldungBis: new Date(Date.now() - 3600000).toISOString() });
    expect((await anmeldenMitCode(alt)).status).toBe(403);
    const { v, r } = await erteilen({ raum });
    expect(v.text).not.toMatch(/ACHTUNG: Nicht durch eine Rückkehr/);
    expect(r.ok, r.text).toBe(true);
    expect((await anmeldenMitCode(alt)).status).toBe(403);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
  }, LIMIT);

  /* Ein älteres Image kennt die Erstanmeldefrist nicht (Rückweg): Was nur verfristet ist, gälte dort wieder. */
  it("die Neuerteilung sperrt verfristete Codes mit; ein älteres Image öffnet damit nichts, erneutes Erteilen bleibt möglich", async () => {
    const raum = Z.raum("mitsperren");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "leitung"; });
    const k1 = await Z.kontoAnlegen(adresse("l1-mitsperren"));
    await Z.mitgliedAnlegen(k1.id, raum, "leitung", "p_1");
    await altern(k1, raum);
    const alt = "alt-mitsperren-zugang-1846", s = SCH.ablageSchluessel(alt);
    await KO.kontoSchreiben(Z.laden(), s, { name: "p_2", bestand: raum, rolle: "leitung", person: "p_2",
      betrieb: 0, mandantId: "m1", erstanmeldungBis: new Date(Date.now() - 3600000).toISOString() });
    const eins = await erteilen({ raum });
    expect(eins.r.ok, eins.r.text).toBe(true);
    const gesperrt = await KO.kontoLesen(Z.laden(), s);
    expect(gesperrt).toMatchObject({ gesperrt: true, gesperrtDurch: "wiedererteilung-verfristet" });
    expect(eins.v.text).toMatch(/1 verfristeter, nie benutzter Code wird mitgesperrt/);
    const { erstanmeldungBis: _frist, ...ohneFrist } = gesperrt;
    await KO.kontoSchreiben(Z.laden(), s, ohneFrist);
    expect((await anmeldenMitCode(alt)).status, "wie unter einem Image ohne Frist").toBe(403);
    await KO.kontoSchreiben(Z.laden(), s, gesperrt);
    /* Ausgabe verloren: Der mitgesperrte Code belegt weiter den Umfang, ohne --sperre-uebergehen. */
    const zwei = await erteilen({ raum });
    expect(zwei.v.text).not.toMatch(/ACHTUNG: Nicht durch eine Rückkehr/);
    expect(zwei.r.ok, zwei.r.text).toBe(true);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(zwei.r));
  }, LIMIT);

  it("bewusst gesperrter Zugang: nur mit eigener, vermerkter Entscheidung", async () => {
    const l = await betrieb("bewusst", { zwei: true });
    const s = SCH.ablageSchluessel(l.code);
    await KO.kontoSchreiben(Z.laden(), s, { ...await KO.kontoLesen(Z.laden(), s), gesperrt: true,
      gesperrtAm: new Date().toISOString(), gesperrtDurch: "missbrauch" });
    const ohne = await vorschau({ raum: l.raum });
    expect(ohne.ok).toBe(false);
    expect(ohne.text).toMatch(/nicht erkennbar durch eine Rückkehr.*missbrauch.*--sperre-uebergehen/s);
    const { v, r, aktenzeichen } = await erteilen({ raum: l.raum, sperre: true });
    expect(v.text).toMatch(/ACHTUNG: Nicht durch eine Rückkehr/);
    expect(r.ok, r.text).toBe(true);
    const buch = await L.vorgangsbuchLesen(process.env.CENTRIC_ZUSTAND);
    expect(buch.filter((x) => x.aktenzeichen === aktenzeichen).map((x) => x.sperreUebergangen)).toEqual([true, true]);
  }, LIMIT);

  it("ein frisch hinterlegter Kontaktweg und eine frisch bestätigte Adresse zählen nicht", async () => {
    const l = await betrieb("frisch", { zwei: true });
    await altern(l.k1, l.raum, 1);
    await versehen(l);
    const w = await V.rueckrufwegHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", betrieb: 0, art: "telefon", bezug: "V-neu", person: "inhaber", von: "betreiber:x" });
    await V.rueckrufwegBestaetigen(Z.laden(), { id: w.id, von: "p_9" });
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(true);
    expect(kanaele(v)).toEqual([]);
  }, LIMIT);
});

/* Betreiberentscheidung 14.12., Abschnitt 4: Betriebe nur mit Zugangscodes. */
describe("S1-Werkzeug: Betrieb nur mit Zugangscodes, vorab bekannter Kundenkontakt", () => {
  beforeAll(() => frischeAblage("wiedererteilung-kontakt"), LIMIT);
  const vermerken = async (raum, tageHer, bezug = "V-2024/17") => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(new Date().getTime() - tageHer * TAG));
      const r = await werkzeug(["kontakt-hinterlegen", "--raum", raum, "--betrieb", "m1", "--bezug", bezug]);
      expect(r.ok, r.text).toBe(true);
      return /(kontakt:\S+)/.exec(r.text)?.[1];
    } finally { vi.useRealTimers(); }
  };
  const ausfuehrung = (raum, v, kanal, extra) => werkzeug(["ausfuehren", ...angaben({ raum }), "--kanal", kanal, "--zustimmung-am", HEUTE,
    "--aktenzeichen", `AZ-k${++az}`, "--bestaetigung", abdruck(v), ...extra]);

  it("ohne vorab vermerkten Kontakt und mit erst jetzt vermerktem: kein Weg, nichts erteilt", async () => {
    const l = await betrieb("nurcodes", { zwei: false });
    await versehen(l);
    expect(kanaele(await vorschau({ raum: l.raum }))).toEqual([]);
    for (const tage of [0, 6]) await vermerken(l.raum, tage, `V-neu/${tage}`);
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(true);
    expect(v.text).not.toMatch(/kontakt:K-/);
    const r = await ausfuehrung(l.raum, v, "kontakt:K-000000000000", ["--rueckruf-am", HEUTE, "--nachweis", "N-1"]);
    expect(r.ok).toBe(false);
    expect((await anmeldenMitCode(l.code)).status).not.toBe(200);
  }, LIMIT);

  it("vorab vermerkter Kontakt: erteilt wird nur mit Rückrufdatum und Nachweis; beides steht im Vorgangsbuch", async () => {
    const l = await betrieb("codekontakt", { zwei: false });
    const id = await vermerken(l.raum, 30);
    await versehen(l);
    const v = await vorschau({ raum: l.raum });
    expect(v.text).toContain(id);
    expect(v.text).toMatch(/--rueckruf-am.*--nachweis/s);
    for (const extra of [[], ["--rueckruf-am", HEUTE], ["--nachweis", "N-2024/1"],
      ["--rueckruf-am", "2020-01-01", "--nachweis", "N-2024/1"]]) {
      const r = await ausfuehrung(l.raum, v, id, extra);
      expect(r.ok, `${extra}: ${r.text}`).toBe(false);
      expect(r.text).toMatch(/Rückruf|Nachweis/);
    }
    const r = await ausfuehrung(l.raum, v, id, ["--rueckruf-am", HEUTE, "--nachweis", "N-2024/1"]);
    expect(r.ok, r.text).toBe(true);
    await alterZugangTot(l);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
    const fertig = (await L.vorgangsbuchLesen()).find((x) => x.raum === l.raum && x.schritt === "fertig");
    expect(fertig).toMatchObject({ kanal: id, rueckrufAm: HEUTE, nachweis: "N-2024/1" });
  }, LIMIT);

  it("widerrufener Kontakt zählt nicht; er gilt nur für seinen Betrieb", async () => {
    const l = await betrieb("kontaktweg", { zwei: false });
    const anderer = await betrieb("kontaktfremd", { zwei: false });
    const id = await vermerken(l.raum, 30);
    await versehen(l);
    await versehen(anderer);
    expect(kanaele(await vorschau({ raum: l.raum }))).toEqual([id]);
    expect(kanaele(await vorschau({ raum: anderer.raum }))).toEqual([]);
    const w = await werkzeug(["kontakt-widerrufen", "--raum", l.raum, "--betrieb", "m1", "--kontakt", id]);
    expect(w.ok, w.text).toBe(true);
    expect(kanaele(await vorschau({ raum: l.raum }))).toEqual([]);
  }, LIMIT);

  it("wird der Betrieb nach dem Vermerk entfernt und wieder eingefügt, zählt der Kontakt nicht mehr", async () => {
    const l = await betrieb("kontaktbindung", { zwei: false });
    const id = await vermerken(l.raum, 30);
    await versehen(l);
    expect(kanaele(await vorschau({ raum: l.raum }))).toEqual([id]);
    const schreiben = async (aendern) => {
      const g = await raumStand(l.raum);
      const b = kopie(g.bestand);
      aendern(b);
      const e = await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: g.stand, durch: "Pruefung" });
      expect(e.ok, JSON.stringify(e)).toBe(true);
    };
    let m1 = null;
    await schreiben((b) => { m1 = b.mandanten.find((m) => m && m.id === "m1"); b.mandanten = b.mandanten.filter((m) => m !== m1); });
    await schreiben((b) => { b.mandanten.push(m1); });
    const v = await vorschau({ raum: l.raum });
    expect(kanaele(v)).not.toContain(id);
  }, LIMIT);
});

describe("S1-Werkzeug: erneute Zuordnung eines E-Mail-Kontos", () => {
  beforeAll(() => frischeAblage("wiedererteilung-mail"), LIMIT);
  it("anderes, bestätigtes Konto: Zuordnung mit Ersteinrichtungscode, das alte Konto bleibt draußen", async () => {
    const l = await betrieb("neuesmail", { kontoP2: true });
    await versehen(l);
    const neu = await kontoAlt("neu");
    const w = { raum: l.raum, art: "konto", email: neu.email };
    const { v, r } = await erteilen(w);
    expect(v.text).toMatch(/anderes als zuvor/);
    expect(kanaele(v)).not.toContainEqual(expect.stringMatching(/^eigen:/));
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/Ersteinrichtungscode/);
    const m = await Z.A.mitgliedschaftLesen(Z.laden(), neu.id, l.raum);
    expect(m).toMatchObject({ status: "aktiv", rolle: "leitung", person: "p_2", mandantId: "m1" });
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status).toBe("entzogen");
    await alterZugangTot(l);
    const a = await Z.anmelden(neu.email);
    const oeffnen = await Z.betriebOeffnen(a.keks, l.raum);
    expect(oeffnen.status, "ohne zweiten Faktor kein Betrieb").not.toBe(200);
    /* Der ausgegebene Code richtet den Faktor ein; danach öffnet der Betrieb. */
    const code = /Ersteinrichtungscode \([^\n]*\n {2}(\S+)/.exec(r.text)?.[1];
    const schritt = async (extra) => {
      await Z.taktLeeren();
      return Z.anfrageKonto({ pfad: "/api/account/anmelden", rumpf: { email: neu.email, passwort: GUT, ersteinrichtungscode: code, ...extra } });
    };
    const b = await schritt({ zweifaktorAktion: "beginnen" });
    expect(b.status, JSON.stringify(b.daten)).toBe(200);
    const f = await schritt({ zweifaktorAktion: "bestaetigen", zweifaktor: TF.totp(TF.base32Dekodieren(b.daten.geheimnis), Date.now()) });
    expect(f.status, JSON.stringify(f.daten)).toBe(200);
  }, LIMIT);

  it("dasselbe Konto mit Faktor: neuer Faktor, Gerätewechsel erzwungen, alter Code aus der App tot", async () => {
    const l = await betrieb("selbes", { kontoP2: true });
    const KF = await import("../server/lib/kontofaktor.mjs");
    const b = await KF.kontoFaktorBeginnen(Z.laden(), l.k2.id);
    const alt = await KF.kontoFaktorBestaetigen(Z.laden(), l.k2.id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()));
    expect(alt.ok).toBe(true);
    await versehen(l);
    const { r } = await erteilen({ raum: l.raum, art: "konto", email: l.k2.email });
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/Neuer zweiter Faktor/);
    expect(await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).toMatchObject({ status: "aktiv", rolle: "leitung", fruehere: [expect.objectContaining({ rolle: "leitung" })] });
    expect((await KF.kontoFaktorPruefen(Z.laden(), l.k2.id, alt.wiederherstellung[1])).ok).toBe(false);
    expect((await KF.kontoFaktorStand(Z.laden(), l.k2.id)).uebergeben).toBe(true);
  }, LIMIT);
});

describe("S1-Werkzeug: Fehlzuordnung, fremder Mandant, Rechteumfang", () => {
  beforeAll(() => frischeAblage("wiedererteilung-fehl"), LIMIT);
  it("Konto mit Rolle in einem anderen Raum, auch ohne Faktor: nichts, dort bleibt alles wie es war", async () => {
    const l = await betrieb("fremdkonto", { kontoP2: true });
    await versehen(l);
    const andere = await betrieb("fremdraum", { zwei: false });
    const k = await kontoAlt("fremd-leitung");
    await Z.mitgliedAnlegen(k.id, andere.raum, "leitung", "p_1");
    const dort = await Z.anmelden(k.email);
    expect((await Z.betriebOeffnen(dort.keks, andere.raum)).status).toBe(200);
    const vorher = await Z.A.accountLesenPerId(Z.laden(), k.id);

    const v = await vorschau({ raum: l.raum, art: "konto", email: k.email });
    expect(v.ok).toBe(false);
    expect(v.text).toMatch(/Rolle in einem anderen Raum/);
    const nachher = await Z.A.accountLesenPerId(Z.laden(), k.id);
    expect([nachher.epoche, nachher.faktorPflicht]).toEqual([vorher.epoche, vorher.faktorPflicht]);
    expect((await Z.betriebOeffnen(dort.keks, andere.raum)).status).toBe(200);
    expect(await Z.A.mitgliedschaftLesen(Z.laden(), k.id, l.raum)).toBeNull();
  }, LIMIT);

  it("fremde Person, fremder Betrieb, belegtes Konto, niedrigere Rolle, abweichender Datensatz: nichts", async () => {
    const l = await betrieb("fehl", { kontoP2: true });
    const fremd = await betrieb("fremd", { kontoP2: true });
    await versehen(l);
    await versehen(fremd);
    const nicht = async (w, muster) => {
      const v = await vorschau(w);
      expect(v.ok, `${muster}: ${v.text}`).toBe(false);
      expect(v.text).toMatch(muster);
    };
    await nicht({ raum: l.raum, person: "p_1" }, /geltenden Zugang/);
    await nicht({ raum: l.raum, person: "p_9" }, /nicht genau einmal/);
    await nicht({ raum: l.raum, betrieb: "m2" }, /diesen Betrieb nicht/);
    await nicht({ raum: "t-sb-gibtsnicht-1" }, /keinen Bestand|unbekannt/);
    /* Konto der ersten Leitung: in diesem Raum einer anderen Person zugeordnet. */
    await nicht({ raum: l.raum, art: "konto", email: l.k1.email }, /anderen Person/);
    /* Konto aus dem fremden Betrieb mit Faktor: hier nicht anzufassen. */
    await personAendern(fremd.raum, "p_2", () => {});
    const KF = await import("../server/lib/kontofaktor.mjs");
    const b = await KF.kontoFaktorBeginnen(Z.laden(), fremd.k1.id);
    await KF.kontoFaktorBestaetigen(Z.laden(), fremd.k1.id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()));
    await nicht({ raum: l.raum, art: "konto", email: fremd.k1.email }, /anderen Raum/);
    await nicht({ raum: l.raum, art: "konto", email: "niemand@example.org" }, /kein aktives Konto/);
    /* Die Leitung eines fremden Betriebs ist hier kein Kontaktweg. */
    const v = await vorschau({ raum: l.raum });
    expect(kanaele(v)).toHaveLength(1);
    expect(v.text).not.toContain(fremd.k1.email);

    /* Datensatz heute mit anderer Rolle als der beendete Zugang: unklar. */
    await personAendern(l.raum, "p_2", (p) => { p.rolle = "mitarbeiter"; });
    await nicht({ raum: l.raum }, /Unklar/);
  }, LIMIT);

  it("wurde nach der Leitung nur ein niedrigerer Zugang beendet, entsteht keine Leitung", async () => {
    const l = await betrieb("abstieg");
    const s = SCH.ablageSchluessel(l.code);
    const am = new Date(Date.now() - 90 * TAG).toISOString();
    await KO.kontoSchreiben(Z.laden(), s, { ...await KO.kontoLesen(Z.laden(), s), gesperrt: true, gesperrtAm: am });
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel("alt-abstieg-planer-1846"), { name: "p_2", bestand: l.raum, rolle: "planer", person: "p_2", betrieb: 0, mandantId: "m1" });
    await versehen(l);
    const v = await vorschau({ raum: l.raum });
    expect(v.ok).toBe(false);
    expect(v.text).toMatch(/keine Leitung/);
  }, LIMIT);

  it("die Zeit der ersten Sperre zählt, auch wenn die Ablage später neu gesperrt wurde", async () => {
    const l = await betrieb("umdatiert");
    const s = SCH.ablageSchluessel(l.code);
    const WB = await import("../server/lib/widerrufbuch.mjs");
    const frueher = new Date(Date.now() - 90 * TAG).toISOString();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(frueher) });
    try { await WB.widerrufen(Z.laden(), [s], "zugang-gesperrt"); } finally { vi.useRealTimers(); }
    /* Wie nach dem Nachziehen einer älteren Sicherung: in der Ablage erst heute gesperrt. */
    await KO.kontoSchreiben(Z.laden(), s, { ...await KO.kontoLesen(Z.laden(), s), gesperrt: true, gesperrtAm: new Date(Date.now() + 1000).toISOString() });
    const planer = SCH.ablageSchluessel("alt-umdatiert-planer-1846");
    await KO.kontoSchreiben(Z.laden(), planer, { name: "p_2", bestand: l.raum, rolle: "planer", person: "p_2", betrieb: 0, mandantId: "m1" });
    await versehen(l);
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(false);
    expect(v.text).toMatch(/keine Leitung/);
  }, LIMIT);
});

describe("S1-Werkzeug: Berechtigung, Gleichzeitigkeit, Abbruch", () => {
  beforeAll(() => frischeAblage("wiedererteilung-abbruch"), LIMIT);
  it("ohne Betreibernachweis nichts: falscher Code, Leitungscode, ohne Faktor, falscher und wiederholter Faktor", async () => {
    const l = await betrieb("nachweis");
    await versehen(l);
    const w = { raum: l.raum };
    const gut = await betreiber();
    const faelle = [
      { code: "nie-gesehen-1846", totp: gut.totp },
      await betreiber({ rolle: "leitung" }),
      await betreiber({ faktor: false }),
      { code: gut.code, totp: "123456" },
      { code: gut.code, totp: "" },
    ];
    for (const n of faelle) {
      const v = await vorschau(w, { nachweis: n });
      expect(v.ok, v.text).toBe(false);
      expect(v.text).toMatch(/Betreibernachweis abgelehnt/);
      expect(v.text).not.toContain(n.code);
    }
    expect((await vorschau(w, { nachweis: gut })).ok).toBe(true);
    expect((await vorschau(w, { nachweis: gut })).ok, "verbrauchter Einmalcode").toBe(false);

    const argument = await werkzeug(["vorschau", ...angaben(w), "--code", "geheim-1846"]);
    expect(argument.ok).toBe(false);
    expect(argument.text).not.toContain("geheim-1846");
    const { r } = await erteilen(w, { o: { terminal: false } });
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Terminal/);
    expect(neuerCode(r)).toBeUndefined();
  }, LIMIT);

  it("Server läuft (Prozesssperre): das Werkzeug verweigert, auch die Vorschau", async () => {
    const l = await betrieb("sperre");
    await versehen(l);
    const datei = path.join(Z.wurzel, ".prozess");
    const { hostname } = await import("node:os");
    for (const halter of [{ pid: process.ppid, rechner: hostname() }, { pid: 1, rechner: "anderer-container" }]) {
      await writeFile(datei, JSON.stringify({ ...halter, start: new Date().toISOString() }));
      const v = await vorschau({ raum: l.raum });
      expect(v.ok).toBe(false);
      expect(v.text).toMatch(/Den Server zuerst stoppen/);
    }
    await rm(datei);
    expect((await vorschau({ raum: l.raum })).ok).toBe(true);
    await expect(readFile(datei)).rejects.toMatchObject({ code: "ENOENT" });
  }, LIMIT);

  it("Änderung zwischen Vorschau und Ausführung: abgewiesen, nichts erteilt", async () => {
    const l = await betrieb("parallel");
    await versehen(l);
    const v = await vorschau({ raum: l.raum });
    await personAendern(l.raum, "p_2", (p) => { p.wochenstunden = 12; });
    const r = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum }), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-parallel", "--bestaetigung", abdruck(v)]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/bestätigten Vorschau/);
    expect((await vorschau({ raum: l.raum })).text).not.toMatch(/geltenden Zugang/);
  }, LIMIT);

  it("Zustimmung vor der Anfrage oder ungültiges Aktenzeichen: nichts", async () => {
    const l = await betrieb("zustimmung");
    await versehen(l);
    const v = await vorschau({ raum: l.raum });
    const befehl = (zustimmung, akte) => ["ausfuehren", ...angaben({ raum: l.raum }), "--kanal", kanaele(v)[0],
      "--zustimmung-am", zustimmung, "--aktenzeichen", akte, "--bestaetigung", abdruck(v)];
    expect((await werkzeug(befehl("2024-01-01", "AZ-frueh"))).text).toMatch(/--zustimmung-am/);
    expect((await werkzeug(befehl("2099-01-01", "AZ-spaet"))).text).toMatch(/--zustimmung-am/);
    expect((await werkzeug(befehl(HEUTE, "Frau Weber"))).text).toMatch(/--aktenzeichen/);
    expect((await vorschau({ raum: l.raum })).ok).toBe(true);
  }, LIMIT);

  it("Abbruch vor dem Code: nichts offen, Wiederholung gelingt", async () => {
    const l = await betrieb("abbruch");
    await versehen(l);
    const w = { raum: l.raum };
    stoerung.code = true;
    let erster;
    try { erster = await erteilen(w, { aktenzeichen: "AZ-abbruch" }); }
    finally { stoerung.code = false; }
    expect(erster.r.ok).toBe(false);
    expect(erster.r.text).toMatch(/Abgebrochen/);
    expect((await L.vorgangsbuchLesen()).filter((x) => x.raum === l.raum).map((x) => x.schritt)).toEqual(["beginn"]);
    await alterZugangTot(l);
    await expect(readFile(path.join(Z.wurzel, ".prozess"))).rejects.toMatchObject({ code: "ENOENT" });
    const zweiter = await erteilen({ raum: l.raum }, { aktenzeichen: "AZ-abbruch" });
    expect(zweiter.r.ok, zweiter.r.text).toBe(true);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(zweiter.r));
  }, LIMIT);

  it("verlorene Ausgabe: der ungenutzte Code wird beim nächsten Vorgang ersetzt", async () => {
    const l = await betrieb("verloren");
    await versehen(l);
    const eins = await erteilen({ raum: l.raum });
    const zwei = await erteilen({ raum: l.raum });
    expect(zwei.v.text).toMatch(/ungenutzter Code wird gesperrt/);
    expect(zwei.r.ok, zwei.r.text).toBe(true);
    expect((await anmeldenMitCode(neuerCode(eins.r), { zweifaktorAktion: "beginnen" })).status).not.toBe(200);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(zwei.r));
  }, LIMIT);

  it("Abbruch beim Sperren des ersetzten Codes: er steht schon im Widerrufbuch, Wiederholung gelingt", async () => {
    const WB = await import("../server/lib/widerrufbuch.mjs");
    const l = await betrieb("abbruch-ersetzt");
    await versehen(l);
    const eins = await erteilen({ raum: l.raum });
    const alt = SCH.ablageSchluessel(neuerCode(eins.r));
    stoerung.sperren = true;
    let zwei;
    try { zwei = await erteilen({ raum: l.raum }); } finally { stoerung.sperren = false; }
    expect(zwei.r.ok).toBe(false);
    expect(await WB.istWiderrufen(Z.laden(), [alt], { betreiber: true }), "erst Buch, dann Sperre").toBe(true);
    expect((await anmeldenMitCode(neuerCode(eins.r), { zweifaktorAktion: "beginnen" })).status).not.toBe(200);
    const drei = await erteilen({ raum: l.raum });
    expect(drei.r.ok, drei.r.text).toBe(true);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(drei.r));
  }, LIMIT);

  it("verändertes Vorgangsbuch: nichts wird erteilt", async () => {
    const datei = path.join(process.env.CENTRIC_ZUSTAND, L.VORGANGSBUCH);
    const l = await betrieb("buch");
    await versehen(l);
    const roh = await readFile(datei, "utf8");
    const v = await vorschau({ raum: l.raum });
    await writeFile(datei, roh.replace('"rolle":"leitung"', '"rolle":"planer"'));
    try {
      /* Auch die Vorschau liest das Buch (vermerkte Kundenkontakte) und verweigert. */
      for (const r of [await vorschau({ raum: l.raum }), await werkzeug(["ausfuehren", ...angaben({ raum: l.raum }), "--kanal", kanaele(v)[0],
        "--zustimmung-am", HEUTE, "--aktenzeichen", "AZ-buch", "--bestaetigung", abdruck(v)])]) {
        expect(r.ok).toBe(false);
        expect(r.text).toMatch(/Vorgangsbuch/);
      }
    } finally { await writeFile(datei, roh); }
  }, LIMIT);

  it("im Produktionsbild lauffähig: alle Einbindungen liegen unter server/ und das Bild kopiert server/ ganz", async () => {
    const wurzel = path.resolve(".");
    const offen = [path.join(wurzel, "server/werkzeug/zugang-neu-erteilen.mjs")], gesehen = new Set();
    while (offen.length) {
      const d = offen.pop();
      if (gesehen.has(d)) continue;
      gesehen.add(d);
      expect(path.relative(wurzel, d).startsWith(`server${path.sep}`), d).toBe(true);
      const text = await readFile(d, "utf8");
      for (const m of text.matchAll(/(?:from\s+|import\(\s*)"(\.[^"]+)"/g)) offen.push(path.resolve(path.dirname(d), m[1]));
    }
    expect(await readFile("Dockerfile", "utf8")).toMatch(/^COPY server \.\/server$/m);
    /* Als eigener Prozess nur mit dem Inhalt des Bildes (server/, package.json): lädt und verweigert ohne Angaben. */
    const bild = await mkdtemp(path.join(tmpdir(), "centric-bild-"));
    try {
      await cp("server", path.join(bild, "server"), { recursive: true });
      await cp("package.json", path.join(bild, "package.json"));
      await cp("node_modules", path.join(bild, "node_modules"), { recursive: true, verbatimSymlinks: true, filter: (s) => !/node_modules\/(\.|typescript|vite|vitest|eslint|@types|playwright|@playwright)/.test(s) });
      const p = spawnSync(process.execPath, ["server/werkzeug/zugang-neu-erteilen.mjs", "vorschau"], { cwd: bild, encoding: "utf8", env: { PATH: process.env.PATH } });
      expect(p.stderr).toMatch(/FEHLER: Pflichtangaben/);
      expect(p.status).toBe(1);
      expect((await readdir(bild)).sort()).toEqual(["node_modules", "package.json", "server"]);
    } finally { await rm(bild, { recursive: true, force: true }); }
  }, LIMIT);
});

/** Steht für die Person ein nicht aufgehobener Austritt im Widerrufbuch (Konto-Widerrufbuch, widerrufstand.mjs)? */
async function buchAustritt(raum, id = "p_2") {
  const KB = await import("../server/lib/kontowiderrufbuch.mjs");
  const WS = await import("../server/lib/widerrufstand.mjs");
  const zeilen = WS.offeneEinschraenkungen(await KB.kontobuchGeprueft(Z.laden())).get(KB.personKennung(raum, "m1", id)) || [];
  return zeilen.some((x) => x.art === "austritt");
}
const sperren = (raum, id = "p_2") => personAendern(raum, id, (p) => { p.status = "gesperrt"; });
const aktivieren = (raum, id = "p_2") => personAendern(raum, id, (p) => { p.status = "aktiv"; });
const personVon = async (raum, id = "p_2") => (await raumStand(raum)).bestand.mandanten[0].personen.find((p) => p.id === id);
const entsperrAngaben = (raum) => ["--raum", raum, "--betrieb", "m1", "--person", "p_2", "--anfrage-am", HEUTE];
const entsperrVorschau = (raum, o) => werkzeug(["entsperren-vorschau", ...entsperrAngaben(raum)], o);
async function entsperren(raum, { aktenzeichen = `AZ-E-${++az}`, o } = {}) {
  const v = await entsperrVorschau(raum);
  expect(v.ok, v.text).toBe(true);
  const befehl = ["entsperren", ...entsperrAngaben(raum), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
    "--aktenzeichen", aktenzeichen, "--bestaetigung", abdruck(v)];
  return { v, befehl, r: await werkzeug(befehl, o) };
}

describe("S1-Werkzeug: ruhenden Zugang entsperren", () => {
  beforeAll(() => frischeAblage("wiedererteilung-entsperren"), LIMIT);
  it("Vorschau ändert nichts; entsperrt wird nur ausdrücklich: alte Sitzungen bleiben beendet, Anmeldung mit allen Faktoren", async () => {
    const l = await betrieb("entsperren", { kontoP2: true });
    /* Der Zugang trägt vor der Sperre einen zweiten Faktor. */
    const beginn = await anmeldenMitCode(l.code, { zweifaktorAktion: "beginnen" });
    expect(beginn.status, JSON.stringify(beginn.daten)).toBe(200);
    const geheim = beginn.daten.geheimnis || beginn.daten.zweifaktor?.geheimnis;
    const fertig = await anmeldenMitCode(l.code, { zweifaktorAktion: "bestaetigen", zweifaktor: TF.totp(TF.base32Dekodieren(geheim), Date.now()) });
    expect(fertig.status, JSON.stringify(fertig.daten)).toBe(200);
    const widerrufen = "alt-entsperren-gesperrt-1846";
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(widerrufen), { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2",
      betrieb: 0, mandantId: "m1", gesperrt: true, gesperrtAm: new Date().toISOString(), gesperrtDurch: "Leitung" });
    const konto = await Z.anmelden(l.k2.email);
    expect(konto.status).toBe(200);
    /* Ein Kalender-Feed, der während der Sperre nie abgerufen wird, darf mit dem Entsperren nicht weiterlaufen. */
    const vorSperre = await anmeldenMitCode(l.code, { zweifaktor: fertig.daten.wiederherstellung[1] });
    expect(vorSperre.status, JSON.stringify(vorSperre.daten)).toBe(200);
    const f = await Z.bearer(Z.kalender, "/kalender/einrichten", vorSperre.daten.token, { methode: "POST", rumpf: {} });
    expect(f.status, JSON.stringify(f.daten)).toBe(200);
    await Z.bearer(Z.kalender, "/kalender/daten", vorSperre.daten.token, { methode: "POST", rumpf: { geheim: f.daten.geheim, name: "J", betrieb: "H", termine: [] } });
    const feed = async () => (await Z.kalender(new Request(`http://127.0.0.1:3000/kalender/feed/${f.daten.geheim}.ics`), {})).status;
    expect(await feed()).toBe(200);

    const vorzeitig = await entsperrVorschau(l.raum);
    expect(vorzeitig.text).toMatch(/ruht nicht/);
    await sperren(l.raum);
    expect((await entsperrVorschau(l.raum)).text).toMatch(/gilt laut Daten nicht/);
    await aktivieren(l.raum);
    const stand = (await raumStand(l.raum)).stand;
    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(true);
    expect(v.text).toMatch(/nichts geändert/);
    expect(v.text).toMatch(/Konto-Zugang/);
    expect((await raumStand(l.raum)).stand).toBe(stand);
    expect((await anmeldenMitCode(l.code)).status, "vor dem Entsperren").toBe(403);
    /* Die Neuerteilung umgeht das nicht. */
    expect((await vorschau({ raum: l.raum, art: "konto", email: l.k2.email })).text).toMatch(/ruht/);

    const { r, befehl } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    expect((await personVon(l.raum)).zugangRuht).toBeUndefined();
    expect(await feed(), "alter Kalender-Link").toBe(404);
    expect((await Z.bearer(Z.daten, "/api/bestand", l.sitzung)).status, "alte Sitzung").toBe(401);
    expect((await Z.betriebOeffnen(konto.keks, l.raum)).status, "alte Kontoanmeldung").not.toBe(200);
    const neu = await anmeldenMitCode(l.code);
    expect(neu.status, "Code wieder nutzbar, aber mit Faktor").not.toBe(200);
    expect(neu.daten.zweifaktor).toBeTruthy();
    expect(neu.daten.token).toBeUndefined();
    const mit = await anmeldenMitCode(l.code, { zweifaktor: fertig.daten.wiederherstellung[0] });
    expect(mit.status, JSON.stringify(mit.daten)).toBe(200);
    expect((await anmeldenMitCode(widerrufen)).status, "widerrufener Code bleibt widerrufen").toBe(403);
    expect((await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(widerrufen))).gesperrt).toBeTruthy();
    const buch = (await L.vorgangsbuchLesen()).filter((x) => x.raum === l.raum);
    expect(buch.map((x) => x.schritt)).toEqual(["beginn", "fertig"]);
    expect(buch[1]).toMatchObject({ art: "entsperren", personId: "p_2" });
    expect((await werkzeug(befehl)).text).toMatch(/schon erteilt/);
  }, LIMIT);

  /* Betreiberentscheidung 14.12., Abschnitt 3: Nach vorübergehender Sperre bleiben die Zugangsmittel; nichts wird neu erteilt. */
  it("nach dem Entsperren gelten dieselben Zugangsmittel: Konto mit Passwort und Faktor öffnet den Betrieb wieder", async () => {
    const l = await betrieb("behalten", { kontoP2: true });
    const KF = await import("../server/lib/kontofaktor.mjs");
    const b = await KF.kontoFaktorBeginnen(Z.laden(), l.k2.id);
    const faktor = await KF.kontoFaktorBestaetigen(Z.laden(), l.k2.id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()));
    expect(faktor.ok).toBe(true);
    const anmeldung = async (zweifaktor) => {
      await Z.taktLeeren();
      const e = await Z.anfrageKonto({ pfad: "/api/account/anmelden", rumpf: { email: l.k2.email, passwort: GUT, ...(zweifaktor ? { zweifaktor } : {}) } });
      const keks = new RegExp(`${Z.KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(String(e.antwort.headers.get("set-cookie") || ""))?.[1];
      return { ...e, keks };
    };
    const zugaenge = async () => Object.entries(await KO.alleKonten(Z.laden())).filter(([, k]) => k.bestand === l.raum)
      .map(([h, k]) => `${h}|${k.rolle}|${!!k.gesperrt}`).sort();
    const vorher = await zugaenge();
    const mitgliedVorher = await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum);
    await sperren(l.raum);
    await aktivieren(l.raum);
    const { r } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    expect(neuerCode(r)).toBeUndefined();
    expect(r.text).not.toMatch(/Ersteinrichtungscode|Neuer zweiter Faktor/);

    expect((await anmeldung()).status, "Passwort allein genügt nicht").not.toBe(200);
    const a = await anmeldung(faktor.wiederherstellung[0]);
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    const w = await Z.betriebOeffnen(a.keks, l.raum);
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
    expect(w.token).toBeTruthy();
    expect((await anmeldenMitCode(l.code)).status, "derselbe Code").toBe(200);
    expect(await zugaenge()).toEqual(vorher);
    const m = await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum);
    expect([m.status, m.rolle, m.person, m.generation]).toEqual(["aktiv", "leitung", "p_2", mitgliedVorher.generation]);
  }, LIMIT);

  it("Betrieb nur mit Zugangscodes: entsperrt wird über den vorab vermerkten Kontakt, der Code bleibt derselbe", async () => {
    const l = await betrieb("codesentsperren", { zwei: false });
    vi.useFakeTimers({ toFake: ["Date"] });
    let id;
    try {
      vi.setSystemTime(new Date(new Date().getTime() - 30 * TAG));
      const k = await werkzeug(["kontakt-hinterlegen", "--raum", l.raum, "--betrieb", "m1", "--bezug", "V-2024/21"]);
      expect(k.ok, k.text).toBe(true);
      id = /(kontakt:\S+)/.exec(k.text)?.[1];
    } finally { vi.useRealTimers(); }
    await sperren(l.raum);
    await aktivieren(l.raum);
    const v = await entsperrVorschau(l.raum);
    expect(kanaele(v), v.text).toEqual([id]);
    const befehl = ["entsperren", ...entsperrAngaben(l.raum), "--kanal", id, "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-codes-entsperren", "--bestaetigung", abdruck(v)];
    expect((await werkzeug(befehl)).text).toMatch(/--rueckruf-am/);
    expect((await anmeldenMitCode(l.code)).status).toBe(403);
    const r = await werkzeug([...befehl, "--rueckruf-am", HEUTE, "--nachweis", "N-2024/9"]);
    expect(r.ok, r.text).toBe(true);
    expect((await Z.bearer(Z.daten, "/api/bestand", l.sitzung)).status, "alte Sitzung").toBe(401);
    expect((await anmeldenMitCode(l.code)).status).toBe(200);
  }, LIMIT);

  it("Neuerteilung hebt auch eine bloße Statussperre nicht auf: Status und Ruhe bleiben, das Ruhende bleibt ruhend", async () => {
    const l = await betrieb("gesperrtneu");
    await sperren(l.raum);
    for (const aufheben of [false, true]) {
      const v = await vorschau({ raum: l.raum, aufheben });
      expect(v.ok, v.text).toBe(false);
    }
    const p = await personVon(l.raum);
    expect([p.status, p.zugangRuht]).toEqual(["gesperrt", true]);
    expect((await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(l.code))).gesperrt).toBeFalsy();
    /* Erst der Betrieb setzt den Status zurück; dann entsperrt das Werkzeug, es erteilt nicht neu. */
    await aktivieren(l.raum);
    const nach = await vorschau({ raum: l.raum });
    expect(nach.ok).toBe(false);
    expect(nach.text).toMatch(/entsperrt/);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));
  }, LIMIT);

  it("abgewiesen ohne frischen Faktor, bei geändertem Stand und ohne Kontaktweg; nichts ändert sich", async () => {
    const l = await betrieb("entsperrnein");
    await sperren(l.raum);
    await aktivieren(l.raum);
    const ohneFaktor = await entsperrVorschau(l.raum, { nachweis: await betreiber({ faktor: false }) });
    expect(ohneFaktor.ok).toBe(false);
    const v = await entsperrVorschau(l.raum);
    await personAendern(l.raum, "p_2", (p) => { p.wochenstunden = 11; });
    const alt = await werkzeug(["entsperren", ...entsperrAngaben(l.raum), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-alt", "--bestaetigung", abdruck(v)]);
    expect(alt.text).toMatch(/bestätigten Vorschau/);
    const allein = await betrieb("entsperrallein", { zwei: false });
    await sperren(allein.raum);
    await aktivieren(allein.raum);
    expect((await entsperrVorschau(allein.raum)).text).toMatch(/Kein zulässiger Kontaktweg/);
    expect((await personVon(l.raum)).zugangRuht).toBe(true);
    expect((await anmeldenMitCode(l.code)).status).toBe(403);
  }, LIMIT);

  /** p_2 (Planung) hat nur ein Konto; vor der Sperre wurden eine Einladung und ein Ersteinrichtungscode ausgestellt. */
  async function mitOffenem(was) {
    const E = await import("../server/lib/einladungen.mjs");
    const EC = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
    const raum = Z.raum(was);
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "planer"; });
    const k1 = await Z.kontoAnlegen(adresse(`l1-${was}`));
    await Z.mitgliedAnlegen(k1.id, raum, "leitung", "p_1");
    await altern(k1, raum);
    const k2 = await Z.kontoAnlegen(adresse(`p2-${was}`));
    await Z.mitgliedAnlegen(k2.id, raum, "planer", "p_2");
    const sitzung = { rolle: "leitung", bestand: raum, mandantId: "m1", person: "p_1", betrieb: 0, herkunft: { accountId: k1.id } };
    const einladung = await E.einladungAusstellen(Z.laden(), { sitzung, bestand: (await raumStand(raum)).bestand, personId: "p_2" });
    expect(einladung.ok, JSON.stringify(einladung)).toBe(true);
    const ec = await EC.ersteinrichtungscodeAnlegen(Z.laden(), { raum, mandantId: "m1", person: "p_2", accountId: k2.id, rolle: "planer" });
    expect(ec.ok, JSON.stringify(ec)).toBe(true);
    const einloesen = () => E.einladungEinloesen(Z.laden(), { einladung: einladung.einladung,
      bestandLesen: async (r) => (await raumStand(r)).bestand });
    const einrichten = () => EC.ersteinrichtungFuerKonto(Z.laden(), { code: ec.code, accountId: k2.id });
    const offeneEinladungen = () => E.personenMitOffenerEinladung(Z.laden(), { raum, mandantId: "m1", personen: ["p_2"] });
    await sperren(raum);
    await aktivieren(raum);
    return { E, EC, raum, k2, sitzung, einladung, ec, einloesen, einrichten, offeneEinladungen };
  }

  it("offene Einladung und Ersteinrichtungscode: die Vorschau nennt sie, mit dem Entsperren gelten sie nie wieder", async () => {
    const l = await mitOffenem("offen");
    const push = [`push:${l.raum}:m1:p_2`, `push:${l.raum}:p_2`];
    for (const s of push) await Z.laden().setJSON(s, { endpoint: "https://push.example.org/alt", keys: {} });

    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(true);
    expect(v.text).toMatch(/werden widerrufen/);
    expect(v.text).toMatch(/offene Einladung .*Rolle planer/);
    expect(v.text).toMatch(/offener Ersteinrichtungscode .*Rolle planer/);
    for (const geheim of [l.einladung.einladung, l.ec.code]) expect(v.text).not.toContain(geheim);
    expect(await l.offeneEinladungen(), "Vorschau ändert nichts").toEqual(["p_2"]);

    const { r } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    expect((await personVon(l.raum)).zugangRuht).toBeUndefined();
    for (const s of push) expect(await Z.laden().get(s, { type: "json" }), s).toBeNull();
    const ein = await l.einloesen();
    expect(ein.ok, "alte Einladung").toBe(false);
    expect(ein.status).toBe(410);
    expect((await l.einrichten()).ok, "alter Ersteinrichtungscode").toBe(false);
    expect(await l.offeneEinladungen()).toEqual([]);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status, "Konto-Zugang bleibt").toBe("aktiv");
  }, LIMIT);

  it("Abbruch beim Sperren des Ersteinrichtungscodes: er steht schon im Widerrufbuch, die Person ruht weiter, Wiederholung gelingt", async () => {
    const WB = await import("../server/lib/widerrufbuch.mjs");
    const l = await mitOffenem("abbruch-sperre");
    const s = SCH.ablageSchluessel(l.ec.code);
    stoerung.sperren = true;
    let e;
    try { e = await entsperren(l.raum); } finally { stoerung.sperren = false; }
    expect(e.r.ok).toBe(false);
    expect(await WB.istWiderrufen(Z.laden(), [s], { betreiber: true }), "erst Buch, dann Sperre").toBe(true);
    expect((await personVon(l.raum)).zugangRuht, "nichts entsperrt").toBe(true);
    expect((await l.einrichten()).ok, "der Code ist schon unbrauchbar").toBe(false);
    const { r } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    expect((await personVon(l.raum)).zugangRuht).toBeUndefined();
  }, LIMIT);

  it("Einladung mit unlesbarer Frist: Vorschau und Entsperren brechen nicht ab, die Einladung wird widerrufen", async () => {
    const l = await mitOffenem("frist-kaputt");
    const { keys } = await Z.laden().list({ prefix: "einladung:" }).then((x) => ({ keys: x.blobs.map((b) => b.key) }));
    let n = 0;
    for (const key of keys) {
      const d = await Z.laden().get(key, { type: "json" });
      if (d && d.raum === l.raum && d.id === l.einladung.id) { await Z.laden().setJSON(key, { ...d, bis: "kaputt" }); n++; }
    }
    expect(n, "Eintrag gefunden").toBe(1);
    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(true);
    expect(v.text).toMatch(/offene Einladung .*gültig bis unlesbar/);
    const { r } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    expect(await l.offeneEinladungen()).toEqual([]);
    expect((await l.einloesen()).ok, "alte Einladung").toBe(false);
  }, LIMIT);

  it("Änderung an Einladungen oder Ersteinrichtungscodes zwischen Vorschau und Ausführung: abgewiesen", async () => {
    const l = await mitOffenem("zwischen");
    const ausfuehrenMit = (v, aktenzeichen) => werkzeug(["entsperren", ...entsperrAngaben(l.raum), "--kanal", kanaele(v)[0],
      "--zustimmung-am", HEUTE, "--aktenzeichen", aktenzeichen, "--bestaetigung", abdruck(v)]);

    /* Die Leitung widerruft nach der Vorschau die Einladung. */
    const v1 = await entsperrVorschau(l.raum);
    const weg = await l.E.einladungWiderrufen(Z.laden(), { sitzung: l.sitzung, bestand: (await raumStand(l.raum)).bestand, id: l.einladung.id });
    expect(weg.ok, JSON.stringify(weg)).toBe(true);
    expect((await ausfuehrenMit(v1, "AZ-zw-1")).text).toMatch(/bestätigten Vorschau/);

    /* Nach der Vorschau taucht ein weiterer offener Ersteinrichtungscode auf (etwa aus einer Rücksicherung). */
    const v2 = await entsperrVorschau(l.raum);
    const alt = await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(l.ec.code));
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel("zweiter-ersteinrichtungscode-1846"), alt);
    expect((await ausfuehrenMit(v2, "AZ-zw-2")).text).toMatch(/bestätigten Vorschau/);
    expect((await personVon(l.raum)).zugangRuht).toBe(true);
    expect((await l.einrichten()).ok, "noch ruhend").toBe(false);

    const { r } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    for (const code of [l.ec.code, "zweiter-ersteinrichtungscode-1846"])
      expect((await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(code))).gesperrt).toBeTruthy();
  }, LIMIT);
});

/* Zuletzt: Diese Fälle tauschen die ganze Ablage der Prüfung aus. */
describe("S1: ältere Sicherung zurückspielen", () => {
  let R;
  const sicherungsOrdner = [];
  beforeAll(async () => { R = await import("../werkzeug/ablage-sicherung.mjs"); });
  beforeEach(() => frischeAblage("wiedererteilung-sich"), LIMIT);
  afterEach(async () => {
    for (const d of sicherungsOrdner.splice(0)) await rm(d, { recursive: true, force: true });
  });

  const sichern = async () => {
    const ziel = await mkdtemp(path.join(tmpdir(), "centric-s1-sicherung-"));
    sicherungsOrdner.push(ziel);
    return (await R.sichern({ quelle: Z.wurzel, ziel, ruhe: 0 })).pfad;
  };
  const zurueckspielen = async (sicherung, extra = {}) => {
    const meldungen = [];
    await R.wiederherstellen({ sicherung, ziel: Z.wurzel, ersetzen: true, serverPruefen: false,
      zustand: process.env.CENTRIC_ZUSTAND, meldung: (s) => meldungen.push(s), ...extra });
    /* Wie beim Serverstart. */
    await (await import("../server/lib/widerrufbuch.mjs")).widerrufbuchStart(Z.laden());
    await (await import("../server/lib/kontowiderrufbuch.mjs")).kontobuchStart(Z.laden());
    for (const n of await readdir(Z.wurzel)) if (n.startsWith(".vor-wiederherstellung")) await rm(path.join(Z.wurzel, n), { recursive: true, force: true });
    return meldungen.join("\n");
  };

  it("Sicherung von VOR dem Austritt: die Person steht wieder da, ihre Zugänge bleiben beendet; neu nur über das Werkzeug", async () => {
    const l = await betrieb("sicherung", { kontoP2: true });
    const alt = await sichern();
    await austritt(l.raum);
    const meldung = await zurueckspielen(alt);
    expect(meldung).toMatch(/Austrittsabgleich: 1 Person/);
    const p = (await raumStand(l.raum)).bestand.mandanten[0].personen.find((x) => x.id === "p_2");
    expect(p.austritt ?? null).toBeNull();
    await alterZugangTot(l);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status).toBe("entzogen");
    const a = await Z.anmelden(l.k2.email);
    if (a.status === 200) expect((await Z.betriebOeffnen(a.keks, l.raum)).status).not.toBe(200);

    /* Die Sicherung noch einmal: auch jetzt nichts wieder offen. */
    await zurueckspielen(alt);
    await alterZugangTot(l);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status).toBe("entzogen");

    /* Der Austritt steht im Widerrufbuch, auch wenn die zurückgespielte Ablage ihn nicht mehr trägt: Eine Neuerteilung
       hebt ihn nicht auf (Betreiberentscheidung 15.12. Nr. 10), auch nicht mit --sperre-uebergehen. */
    for (const sperre of [false, true]) {
      const ohne = await vorschau({ raum: l.raum, art: "konto", email: l.k2.email, sperre });
      expect(ohne.ok, ohne.text).toBe(false);
      expect(ohne.text).toMatch(/eingetragenen Austritt/);
    }
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status).toBe("entzogen");
    expect(await buchAustritt(l.raum)).toBe(true);
  }, LIMIT);

  /** Ein Raum mit einem persönlichen Konto als Leitung, ohne Zugangscodes (so nimmt ihn auch der Löschlauf). */
  const raumMitKonto = async (was) => {
    const raum = Z.raum(was);
    await Z.betriebAnlegen(raum);
    const k = await Z.kontoAnlegen(adresse(was));
    await Z.mitgliedAnlegen(k.id, raum);
    return { raum, k };
  };
  const oeffnet = async ({ raum, k }) => {
    const a = await Z.anmelden(k.email);
    return a.status === 200 && (await Z.betriebOeffnen(a.keks, raum)).status === 200;
  };
  const raumLoeschen = async (raum) => (await import("../server/lib/raumloeschung.mjs")).raumLoeschen(Z.laden(), Z.S.sitzungsSpeicher(), raum);

  it.each([
    ["Betreiber-Löschung", async (raum) => { expect((await raumLoeschen(raum)).vollstaendig).toBe(true); }],
    ["automatischer Löschlauf", async (raum) => {
      await personAendern(raum, "p_1", (p, m) => { Object.assign(m, { selbstAngelegt: true, status: "test", laeuftAb: "2024-01-01" }); });
      expect((await Z.AUF.testbetriebeAufraeumen(Z.laden(), Z.S.sitzungsSpeicher())).geloescht).toContain(raum);
    }],
  ])("Sicherung von VOR der Raumlöschung (%s): der Raum ist wieder da, die Mitgliedschaft gilt nicht", async (weg, loeschen) => {
    const r = await raumMitKonto(weg === "Betreiber-Löschung" ? "raumweg" : "raumlauf");
    expect(await oeffnet(r), "vor der Löschung").toBe(true);
    const alt = await sichern();
    await loeschen(r.raum);
    expect(await Z.A.mitgliedschaftLesen(Z.laden(), r.k.id, r.raum)).toBeNull();
    await zurueckspielen(alt);
    expect((await raumStand(r.raum)).bestand, "Raum zurück").toBeTruthy();
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), r.k.id, r.raum)).status).toBe("entzogen");
    expect(await oeffnet(r), "nach dem Zurückspielen").toBe(false);
  }, LIMIT);

  it("Raumlöschung ohne Widerrufsvermerk: die Mitgliedschaft bleibt; beim zweiten Lauf geht sie, der Name ist wieder frei", async () => {
    const r = await raumMitKonto("raumbuch");
    const buch = path.join(process.env.CENTRIC_ZUSTAND, "konto-widerrufe.json");
    const heil = await readFile(buch, "utf8").catch(async () => {
      await (await import("../server/lib/kontowiderrufbuch.mjs")).kontobuchStart(Z.laden());
      return readFile(buch, "utf8");
    });
    await writeFile(buch, "{kaputt");
    let erg;
    try { erg = await raumLoeschen(r.raum); } finally { await writeFile(buch, heil); }
    expect(erg.vollstaendig).toBe(false);
    expect(erg.fehler.map((f) => f.schluessel)).toContain(`mitglied:*:${r.raum}`);
    expect(await Z.A.mitgliedschaftLesen(Z.laden(), r.k.id, r.raum), "nicht gelöscht").toBeTruthy();
    expect(await Z.laden().get(`kern:${r.raum}`), "Kern bleibt als Marker").toBeTruthy();

    expect((await raumLoeschen(r.raum)).vollstaendig).toBe(true);
    expect(await Z.A.mitgliedschaftLesen(Z.laden(), r.k.id, r.raum)).toBeNull();
    /* Ein neuer Betrieb unter demselben Namen: eine neue Mitgliedschaft liegt über der Mindestgeneration. */
    await Z.betriebAnlegen(r.raum);
    await Z.mitgliedAnlegen(r.k.id, r.raum);
    expect(await oeffnet(r)).toBe(true);
  }, LIMIT);

  /* Raum ohne bisherigen Stand (Kern verloren), Zugänge noch offen: nichts wird verglichen. */
  it("Raum ohne bisherigen Stand mit offenen Zugängen: abgewiesen; nur ausdrücklich, und dann gemeldet", async () => {
    const l = await betrieb("ohnestand", { kontoP2: true });
    const sicherung = await sichern();
    await austritt(l.raum);
    const kern = (await import("../server/lib/ablage.mjs")).dateiname(`kern:${l.raum}`);
    const treffer = (await readdir(Z.wurzel, { recursive: true })).filter((n) => n === kern || n.endsWith(`/${kern}`));
    expect(treffer.length).toBe(1);
    await rm(path.join(Z.wurzel, treffer[0]));

    await expect(zurueckspielen(sicherung)).rejects.toThrow(/ohne bisherigen Stand, aber mit offenen Zugängen/);
    expect((await readdir(Z.wurzel, { recursive: true })).filter((n) => n.endsWith(kern))).toEqual([]);

    const meldung = await zurueckspielen(sicherung, { austritteUngeprueft: true });
    expect(meldung).toMatch(/NICHT abgeglichen/);
    /* Im Bestand ist der Austritt hier nicht erkennbar; der Widerrufstand kennt ihn trotzdem (Stabilisierung S1,
       Abschnitt 5): Der Zugang gilt nicht wieder. */
    expect((await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(l.code))).gesperrt).toBe(true);
    expect((await anmeldenMitCode(l.code)).status).not.toBe(200);
  }, LIMIT);

  it("Sicherung von VOR dem Entfernen eines Betriebs: seine Zugänge gelten nicht wieder, auch der ohne Person", async () => {
    const l = await betrieb("entfernt");
    const g = await raumStand(l.raum);
    const b = kopie(g.bestand);
    const m2 = { ...kopie(b.mandanten[0]), id: "m2", name: "Zweiter Betrieb" };
    m2.personen = m2.personen.filter((p) => p.id === "p_2").map((p) => ({ ...p, id: "q_1" }));
    b.mandanten.push(m2);
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    const mit = "alt-entfernt-q1-zugang-1846", ohne = "alt-entfernt-ohne-zugang-1846";
    const basis = { bestand: l.raum, rolle: "leitung", betrieb: 1, mandantId: "m2", angelegt: new Date(Date.now() - 1000).toISOString() };
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(mit), { ...basis, name: "q_1", person: "q_1" });
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(ohne), { ...basis, name: "Betrieb", person: null });
    const k = await Z.kontoAnlegen(adresse("entfernt-q1"));
    expect((await Z.A.mitgliedschaftAnlegen(Z.laden(), { accountId: k.id, raum: l.raum, betrieb: 1, mandantId: "m2",
      person: "q_1", rolle: "leitung", status: "aktiv" })).ok).toBe(true);
    for (const code of [mit, ohne]) expect((await anmeldenMitCode(code)).status, "vor dem Entfernen").toBe(200);
    const sicherung = await sichern();
    const g2 = await raumStand(l.raum);
    const b2 = kopie(g2.bestand);
    b2.mandanten = b2.mandanten.filter((m) => m.id !== "m2");
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b2, { erwarteterStand: g2.stand, durch: "Pruefung" })).ok).toBe(true);
    for (const code of [mit, ohne]) expect((await anmeldenMitCode(code)).status, "nach dem Entfernen").not.toBe(200);

    const pruefen = async (wann) => {
      expect((await raumStand(l.raum)).bestand.mandanten.map((m) => m.id), wann).toEqual(["m1", "m2"]);
      for (const code of [mit, ohne]) expect((await anmeldenMitCode(code)).status, `${wann}: Code des Betriebs`).not.toBe(200);
      const a = await Z.anmelden(k.email);
      if (a.status === 200) expect((await Z.betriebOeffnen(a.keks, l.raum)).status, `${wann}: Konto`).not.toBe(200);
    };
    const meldung = await zurueckspielen(sicherung);
    await pruefen("zurückgespielt");
    expect(meldung).toMatch(/1 Betrieb/);
    /* Das Entfernen steht im Widerrufbuch als Austritt (Betreiberentscheidung 15.12. Nr. 10): Auch mit --sperre-uebergehen
       erteilt das Werkzeug nicht neu; der Betrieb trägt die Person selbst wieder ein. */
    for (const w of [{ art: "code" }, { art: "konto", email: k.email }])
      for (const sperre of [false, true]) {
        const v = await vorschau({ raum: l.raum, betrieb: "m2", person: "q_1", sperre, ...w });
        expect(v.ok, v.text).toBe(false);
        expect(v.text, w.art).toMatch(/eingetragenen Austritt/);
      }
    expect((await anmeldenMitCode(l.code)).status, "anderer Betrieb unberührt").toBe(200);
    await zurueckspielen(sicherung);
    await pruefen("ein zweites Mal");
  }, LIMIT);

  it("unlesbarer Zugang eines entfernten Betriebs: endet nach der Reparatur ebenfalls als „Betrieb entfernt“", async () => {
    const l = await betrieb("entfernt-unlesbar");
    const s = SCH.ablageSchluessel("alt-entfernt-unlesbar-zugang-1846");
    await KO.kontoSchreiben(Z.laden(), s, { name: "q_1", bestand: l.raum, rolle: "leitung", person: "q_1", betrieb: 1, mandantId: "m2" });
    const datei = path.join(Z.wurzel, "centric", `${encodeURIComponent(`konto:${s}`)}.json`);
    const heil = await readFile(datei, "utf8");
    await writeFile(datei, "{kaputt");
    try {
      const Q = await import("../server/lib/wiedereintritt-zugaenge.mjs");
      await Q.zugaengeDerPersonenZurueckziehen(Z.laden(), { raum: l.raum, personen: [{ mandantId: "m2", personId: "q_1" }], durch: "Betrieb entfernt" });
    } finally { await writeFile(datei, heil); }
    await (await import("../server/lib/fruehere-kennungen.mjs")).vorbehaltAnwenden(Z.laden());
    expect(await KO.kontoLesen(Z.laden(), s)).toMatchObject({ gesperrt: true, gesperrtDurch: "Betrieb entfernt" });
  }, LIMIT);

  it("Betrieb fehlt im bisherigen Stand ohne Vermerk: abgewiesen, nur ausdrücklich und gemeldet", async () => {
    const l = await betrieb("vorwaerts");
    const frueh = await sichern();
    const g = await raumStand(l.raum);
    const b = kopie(g.bestand);
    b.mandanten.push({ ...kopie(b.mandanten[0]), id: "m2", name: "Zweiter Betrieb" });
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    const spaet = await sichern();
    await zurueckspielen(frueh);
    await expect(zurueckspielen(spaet)).rejects.toThrow(/fehlen im bisherigen Stand ohne Vermerk/);
    expect(await zurueckspielen(spaet, { austritteUngeprueft: true })).toMatch(/NICHT abgeglichen/);
  }, LIMIT);

  it("Sicherung von VOR der Statussperre: die Person ruht auch im zurückgespielten Stand, beendet ist nichts", async () => {
    const l = await betrieb("sperrsicherung", { kontoP2: true });
    const vorSperre = await sichern();
    await sperren(l.raum);
    await zurueckspielen(vorSperre);
    expect(await personVon(l.raum)).toMatchObject({ status: "aktiv", zugangRuht: true });
    expect((await anmeldenMitCode(l.code)).status).toBe(403);
    expect((await Z.bearer(Z.daten, "/api/bestand", l.sitzung)).status).toBe(401);
    expect((await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(l.code))).gesperrt).toBeFalsy();
    /* Auch wenn der bisherige Stand schon wieder „aktiv“ sagt, die Ruhe aber besteht. */
    await zurueckspielen(vorSperre);
    expect((await personVon(l.raum)).zugangRuht).toBe(true);
    const ruhend = await sichern();
    const { r } = await entsperren(l.raum);
    expect(r.ok, r.text).toBe(true);
    /* Eine ruhende Sicherung bringt die Ruhe zurück: lieber noch einmal entsperren als still öffnen. */
    await zurueckspielen(ruhend);
    expect((await anmeldenMitCode(l.code)).status).toBe(403);
  }, LIMIT);

  it("ein Raum ohne vergleichbaren Stand wird nicht still übergangen", async () => {
    const l = await betrieb("leerstand");
    const sicherung = await sichern();
    const vorher = await Z.laden().getWithMetadata(`kern:${l.raum}`, { type: "json" });
    await Z.laden().setJSON(`kern:${l.raum}`, null, { metadata: vorher.metadata });
    await expect(zurueckspielen(sicherung)).rejects.toThrow(/nicht lesbar/);
    await Z.laden().setJSON(`kern:${l.raum}`, vorher.data, { metadata: vorher.metadata });
  }, LIMIT);

  it("Sicherung von VOR der Neuerteilung: das Neue fehlt, nichts Altes lebt, das Aktenzeichen bleibt verbraucht", async () => {
    const l = await betrieb("nachher");
    await versehen(l);
    const vor = await sichern();
    const erst = await erteilen({ raum: l.raum }, { aktenzeichen: "AZ-nachher" });
    expect(erst.r.ok, erst.r.text).toBe(true);
    await zurueckspielen(vor);
    await alterZugangTot(l);
    expect((await anmeldenMitCode(neuerCode(erst.r), { zweifaktorAktion: "beginnen" })).status).not.toBe(200);
    const nochmal = await erteilen({ raum: l.raum }, { aktenzeichen: "AZ-nachher" });
    expect(nochmal.r.ok).toBe(false);
    expect(nochmal.r.text).toMatch(/schon erteilt/);
  }, LIMIT);

  it("ohne Zustandsverzeichnis oder mit unlesbarem Raum wird nicht getauscht; beschädigte Monatsdateien halten nicht auf", async () => {
    const l = await betrieb("abbruchsicherung");
    const alt = await sichern();
    await austritt(l.raum);
    const stand = (await raumStand(l.raum)).stand;
    await expect(zurueckspielen(alt, { zustand: null })).rejects.toThrow(/braucht --zustand/);
    expect((await raumStand(l.raum)).stand).toBe(stand);

    const kern = path.join(Z.wurzel, "centric", `${encodeURIComponent(`kern:${l.raum}`)}.json`);
    const roh = await readFile(kern, "utf8");
    await writeFile(kern, "{kaputt");
    await expect(zurueckspielen(alt)).rejects.toThrow(/Nichts wurde angefasst|kein gültiger JSON-Umschlag/);
    expect(await readFile(kern, "utf8")).toBe("{kaputt");
    await writeFile(kern, roh);

    /* Neuer Rechner: kein bisheriger Stand — nicht erkennbar, also gemeldet. */
    const leer = await mkdtemp(path.join(tmpdir(), "centric-s1-neu-"));
    const meldungen = [];
    await R.wiederherstellen({ sicherung: alt, ziel: leer, serverPruefen: false, meldung: (s) => meldungen.push(s) });
    expect(meldungen.join("\n")).toMatch(/keinen bisherigen Stand/);
    await rm(leer, { recursive: true, force: true });
  }, LIMIT);

  /* Total verlorene Bücher: Ob ein Zugang aus der Zeit davor inzwischen widerrufen war, weiß niemand. */
  it("nach einem Lauf ohne Widerrufstand wird nicht entsperrt; nur eine Neuerteilung, danach gilt wieder das Gewohnte", async () => {
    const l = await betrieb("ohnewiderruf", { zwei: false, kontoP2: true });
    const entzogen = "alt-ohnewiderruf-entzogen-1846";
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(entzogen), { name: "p_2", bestand: l.raum, rolle: "leitung",
      person: "p_2", betrieb: 0, mandantId: "m1", angelegt: new Date().toISOString() });
    const nurKonto = await betrieb("ohnewiderrufkonto", { zwei: false, kontoP2: true });
    const weg = SCH.ablageSchluessel(nurKonto.code);
    await KO.kontoSchreiben(Z.laden(), weg, { ...await KO.kontoLesen(Z.laden(), weg), gesperrt: true,
      gesperrtAm: new Date().toISOString(), gesperrtDurch: "Leitung" });
    const sicherung = await sichern();
    /* Nach der Sicherung widerrufen — Daten und Bücher mit diesem Stand gehen verloren. */
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(entzogen), { ...await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(entzogen)),
      gesperrt: true, gesperrtAm: new Date().toISOString(), gesperrtDurch: "Leitung" });

    const bisher = { daten: process.env.CENTRIC_DATEN, zustand: process.env.CENTRIC_ZUSTAND };
    /* Neuer Server: leeres Ziel, leeres Zustandsverzeichnis. */
    const neueDaten = await mkdtemp(path.join(tmpdir(), "centric-s1-daten-"));
    const neuerZustand = await mkdtemp(path.join(tmpdir(), "centric-s1-zustand-"));
    const vergessen = async () => {
      (await import("../server/lib/widerrufbuch.mjs")).widerrufbuchVergessen();
      (await import("../server/lib/kontowiderrufbuch.mjs")).kontowiderrufbuchVergessen();
    };
    try {
      await vergessen();
      await R.wiederherstellen({ sicherung, ziel: neueDaten, serverPruefen: false, zustand: neuerZustand,
        ohneWiderrufstand: "PRUEF-OHNE-1", meldung: () => {} });
      Object.assign(process.env, { CENTRIC_DATEN: neueDaten, CENTRIC_ZUSTAND: neuerZustand });
      await (await import("../server/lib/widerrufbuch.mjs")).widerrufbuchStart(Z.laden());
      await (await import("../server/lib/kontowiderrufbuch.mjs")).kontobuchStart(Z.laden());
      let kontakt;
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(new Date().getTime() - 30 * TAG));
        const k = await werkzeug(["kontakt-hinterlegen", "--raum", l.raum, "--betrieb", "m1", "--bezug", "V-2024/31"]);
        expect(k.ok, k.text).toBe(true);
        kontakt = /(kontakt:\S+)/.exec(k.text)?.[1];
      } finally { vi.useRealTimers(); }
      const nachweis = ["--rueckruf-am", HEUTE, "--nachweis", "N-2024/31"];
      const entsperrBefehl = (v, az2) => ["entsperren", ...entsperrAngaben(l.raum), "--kanal", kontakt, "--zustimmung-am", HEUTE,
        "--aktenzeichen", az2, "--bestaetigung", abdruck(v), ...nachweis];

      const v = await entsperrVorschau(l.raum);
      /* Ließe die Vorschau es zu, zeigt der Versuch die Wirkung. */
      if (v.ok) await werkzeug(entsperrBefehl(v, "AZ-ohne-0"));
      expect((await anmeldenMitCode(entzogen)).status, "widerrufener Code").not.toBe(200);
      expect(v.ok, v.text).toBe(false);
      expect(v.text).toMatch(/ohne verlässlichen Widerrufstand.*neu erteilen/s);
      expect((await entsperrVorschau(nurKonto.raum)).text, "auch ein Konto allein").toMatch(/ohne verlässlichen Widerrufstand/);
      expect((await personVon(l.raum)).zugangRuht).toBe(true);

      const n = await vorschau({ raum: l.raum });
      expect(n.ok, n.text).toBe(true);
      expect(kanaele(n)).toEqual([kontakt]);
      expect(n.text).toMatch(/ruht seit einem Lauf ohne Widerrufstand/);
      const r = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum }), "--kanal", kontakt, "--zustimmung-am", HEUTE,
        "--aktenzeichen", "AZ-ohne-1", "--bestaetigung", abdruck(n), ...nachweis]);
      expect(r.ok, r.text).toBe(true);
      for (const code of [entzogen, l.code]) expect((await anmeldenMitCode(code)).status, "alter Code").toBe(403);
      expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status).toBe("entzogen");
      await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));

      /* Eine spätere vorübergehende Sperre: Das seit dem Lauf Erteilte wird wie gewohnt entsperrt. */
      await sperren(l.raum);
      await aktivieren(l.raum);
      const spaeter = await entsperrVorschau(l.raum);
      expect(spaeter.ok, spaeter.text).toBe(true);
      const e = await werkzeug(entsperrBefehl(spaeter, "AZ-ohne-2"));
      expect(e.ok, e.text).toBe(true);
      expect((await anmeldenMitCode(neuerCode(r))).daten.zweifaktor).toBeTruthy();

      /* Unlesbare Protokollzeile: Der Zeitpunkt ist unbekannt, also wird nicht entsperrt. */
      await sperren(l.raum);
      await aktivieren(l.raum);
      await writeFile(path.join(neuerZustand, "widerrufstand-protokoll.jsonl"), "{abgerissen\n", { flag: "a" });
      expect((await entsperrVorschau(l.raum)).text).toMatch(/ohne verlässlichen Widerrufstand/);
    } finally {
      Object.assign(process.env, { CENTRIC_DATEN: bisher.daten, CENTRIC_ZUSTAND: bisher.zustand });
      await vergessen();
      for (const d of [neueDaten, neuerZustand]) await rm(d, { recursive: true, force: true });
    }
  }, LIMIT);

  /* Umzug ohne die Datei, neu angelegtes oder anderes CENTRIC_ZUSTAND, Abbruch vor dem Vermerk: Die Sperre steht am Zugang. */
  it("Protokoll fehlt nach einem Lauf ohne Widerrufstand: trotzdem wird nichts Altes entsperrt", async () => {
    const l = await betrieb("ohneprotokoll", { zwei: false, kontoP2: true });
    const entzogen = "alt-ohneprotokoll-entzogen-1846";
    const s = SCH.ablageSchluessel(entzogen);
    await KO.kontoSchreiben(Z.laden(), s, { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2", betrieb: 0,
      mandantId: "m1", angelegt: new Date().toISOString() });
    const nurKonto = await betrieb("ohneprotokollkonto", { zwei: false, kontoP2: true });
    const weg = SCH.ablageSchluessel(nurKonto.code);
    await KO.kontoSchreiben(Z.laden(), weg, { ...await KO.kontoLesen(Z.laden(), weg), gesperrt: true,
      gesperrtAm: new Date().toISOString(), gesperrtDurch: "Leitung" });
    const sicherung = await sichern();
    await KO.kontoSchreiben(Z.laden(), s, { ...await KO.kontoLesen(Z.laden(), s), gesperrt: true,
      gesperrtAm: new Date().toISOString(), gesperrtDurch: "Leitung" });

    const bisher = { daten: process.env.CENTRIC_DATEN, zustand: process.env.CENTRIC_ZUSTAND };
    const neueDaten = await mkdtemp(path.join(tmpdir(), "centric-s1-daten-"));
    const neuerZustand = await mkdtemp(path.join(tmpdir(), "centric-s1-zustand-"));
    const vergessen = async () => {
      (await import("../server/lib/widerrufbuch.mjs")).widerrufbuchVergessen();
      (await import("../server/lib/kontowiderrufbuch.mjs")).kontowiderrufbuchVergessen();
    };
    try {
      await vergessen();
      await R.wiederherstellen({ sicherung, ziel: neueDaten, serverPruefen: false, zustand: neuerZustand,
        ohneWiderrufstand: "PRUEF-OHNE-2", meldung: () => {} });
      Object.assign(process.env, { CENTRIC_DATEN: neueDaten, CENTRIC_ZUSTAND: neuerZustand });
      await (await import("../server/lib/widerrufbuch.mjs")).widerrufbuchStart(Z.laden());
      await (await import("../server/lib/kontowiderrufbuch.mjs")).kontobuchStart(Z.laden());
      await rm(path.join(neuerZustand, "widerrufstand-protokoll.jsonl"));

      const v = await entsperrVorschau(l.raum);
      /* Ließe die Vorschau es zu, zeigt der Versuch die Wirkung. */
      if (v.ok) await werkzeug(["entsperren", ...entsperrAngaben(l.raum), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
        "--aktenzeichen", "AZ-ohneprotokoll", "--bestaetigung", abdruck(v)]);
      expect((await anmeldenMitCode(entzogen)).status, "widerrufener Code").not.toBe(200);
      expect(v.ok, v.text).toBe(false);
      expect(v.text).toMatch(/ohne verlässlichen Widerrufstand.*neu erteilen/s);
      expect((await entsperrVorschau(nurKonto.raum)).text, "auch ein Konto allein").toMatch(/ohne verlässlichen Widerrufstand/);
      expect((await vorschau({ raum: l.raum })).text, "die Neuerteilung bleibt der Weg").not.toMatch(/entsperren-vorschau/);
    } finally {
      Object.assign(process.env, { CENTRIC_DATEN: bisher.daten, CENTRIC_ZUSTAND: bisher.zustand });
      await vergessen();
      for (const d of [neueDaten, neuerZustand]) await rm(d, { recursive: true, force: true });
    }
  }, LIMIT);
});

/* SM-1: Das Werkzeug läuft in einem eigenen Prozess ohne Raumsperre. Die Ablage ist hier älter als das Buch: Sie kennt nur
   die Ruhe, das Buch auch den Austritt. */
describe("S1-Werkzeug: Raum mit nicht angewandtem Widerrufstand", () => {
  beforeAll(() => frischeAblage("wiedererteilung-stand"), LIMIT);
  async function ablageAelterAlsBuch(was) {
    const l = await betrieb(was);
    await sperren(l.raum);
    await aktivieren(l.raum);
    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(true);
    const WS = await import("../server/lib/widerrufstand.mjs");
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const wer = KB.personKennung(l.raum, "m1", "p_2");
    await WS.einschraenkungenNachtragen(Z.laden(), [{ wer, soll: [{ art: "austritt", ab: FORT }] }]);
    const offen = async () => (WS.offeneEinschraenkungen(await KB.kontobuchGeprueft(Z.laden())).get(wer) || [])
      .map((x) => x.art).sort();
    expect(await offen()).toEqual(["austritt", "ruht"]);
    const befehl = ["entsperren", ...entsperrAngaben(l.raum), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", `AZ-${was}`, "--bestaetigung", abdruck(v)];
    return { l, v, befehl, offen, WS };
  }

  it("Entsperren wendet den Stand zuerst an: Ein Austritt aus dem Buch bleibt, der Zugang endet", async () => {
    const { l, befehl, offen } = await ablageAelterAlsBuch("abgleichzuerst");
    const r = await werkzeug(befehl);
    expect(r.ok, r.text).toBe(false);
    expect(await offen()).toContain("austritt");
    expect((await anmeldenMitCode(l.code)).status).not.toBe(200);
    /* Der Austritt steht im Buch: Entsperren bleibt abgewiesen, auch ohne ruhenden Zugang. */
    expect((await entsperrVorschau(l.raum)).text).toMatch(/eingetragenen Austritt/);
  }, LIMIT);

  it("scheitert das Anwenden, geschieht nichts: weder Vorschau noch Entsperren", async () => {
    const { l, befehl, offen } = await ablageAelterAlsBuch("abgleichfehler");
    stoerung.abgleich = true;
    try {
      for (const r of [await entsperrVorschau(l.raum), await werkzeug(befehl), await vorschau({ raum: l.raum })]) {
        expect(r.ok, r.text).toBe(false);
        expect(r.text).toMatch(/Widerrufstand dieses Raums/);
      }
    } finally { stoerung.abgleich = false; }
    expect((await personVon(l.raum)).zugangRuht).toBe(true);
    expect(await offen()).toEqual(["austritt", "ruht"]);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));
  }, LIMIT);

  it("Entsperren und Neuerteilung weisen einen im Buch eingetragenen Austritt ab — auch ohne vorheriges Anwenden", async () => {
    const { l, v, offen } = await ablageAelterAlsBuch("nurruhe");
    const wunsch = (art) => ({ raum: l.raum, mandantId: "m1", personId: "p_2", art, anfrageAm: HEUTE });
    await expect(L.wiedererteilen(Z.laden(), { wunsch: wunsch("entsperren"),
      bestaetigung: abdruck(v), kanal: kanaele(v)[0], zustimmungAm: HEUTE, aktenzeichen: "AZ-nurruhe-direkt", betreiber: "pruefung" }))
      .rejects.toThrow(/eingetragenen Austritt/);
    for (const art of ["code", "konto"])
      for (const sperreUebergehen of [false, true])
        await expect(L.wiedererteilen(Z.laden(), { wunsch: { ...wunsch(art), sperreUebergehen, ...(art === "konto" ? { email: "x@example.test" } : {}) },
          bestaetigung: "0000000000000000", kanal: "leitung:0000000000", zustimmungAm: HEUTE, aktenzeichen: `AZ-nurruhe-${art}-${sperreUebergehen}`,
          betreiber: "pruefung" })).rejects.toThrow(/eingetragenen Austritt/);
    expect(await offen()).toEqual(["austritt", "ruht"]);
    expect((await personVon(l.raum)).zugangRuht).toBe(true);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));
    await codeOeffnetNichts(l.code, "alter Code");
  }, LIMIT);

  it("Neuerteilung über das Werkzeug bei einem Austritt nur im Buch: abgewiesen, der alte Zugang endet, nichts Neues, der Austritt bleibt", async () => {
    const { l, offen } = await ablageAelterAlsBuch("neuerteilbuch");
    for (const sperre of [false, true]) {
      const r = await vorschau({ raum: l.raum, sperre });
      expect(r.ok, r.text).toBe(false);
      expect(r.text).toMatch(/eingetragenen Austritt/);
      expect(r.text).not.toMatch(/Neuer Zugangscode/);
    }
    const aus = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum, sperre: true }), "--kanal", "leitung:0000000000",
      "--zustimmung-am", HEUTE, "--aktenzeichen", "AZ-neuerteilbuch", "--bestaetigung", "0000000000000000"]);
    expect(aus.ok).toBe(false);
    expect(aus.text).not.toMatch(/Neuer Zugangscode/);
    expect(await offen()).toContain("austritt");
    await codeOeffnetNichts(l.code, "alter Code");
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));
  }, LIMIT);
});

/* Betreiberentscheidung 15.12.2026 Nr. 10: Personenstatus, Austritt, Zugangsberechtigung, Widerrufstatus und Neuerteilung sind
   getrennt. Ein eingetragener Austritt bleibt, bis der Betrieb ihn selbst zurücknimmt (Datensatz im Programm, Wiedereintritt). */
describe("S1-Werkzeug: Neuerteilung hebt keinen eingetragenen Austritt auf", () => {
  beforeAll(() => frischeAblage("wiedererteilung-austritt"), LIMIT);
  const FAELLE = [
    ["Austrittsdatum", (p) => { p.austritt = FORT; }],
    ["Status „ausgeschieden“", (p) => { p.status = "ausgeschieden"; }],
    ["Status „ausgetreten“", (p) => { p.status = "ausgetreten"; }],
  ];
  const vorher = async (raum) => { const p = await personVon(raum); return JSON.stringify([p.status ?? null, p.austritt ?? null, p.zugangRuht ?? null]); };

  it.each(FAELLE)("%s: weder Code noch Konto, weder mit noch ohne --austritt-aufheben noch --sperre-uebergehen; nichts ändert sich", async (name, setzen) => {
    const l = await betrieb(`austritt-${name.length}`, { zwei: false, kontoP2: true });
    await personAendern(l.raum, "p_2", setzen);
    const bisher = await vorher(l.raum);
    const stand = (await raumStand(l.raum)).stand;
    for (const art of ["code", "konto"])
      for (const aufheben of [false, true])
        for (const sperre of [false, true]) {
          const v = await vorschau({ raum: l.raum, art, aufheben, sperre, ...(art === "konto" ? { email: l.k2.email } : {}) });
          expect(v.ok, `${art} ${aufheben} ${sperre}: ${v.text}`).toBe(false);
          expect(v.text).toMatch(aufheben ? /--austritt-aufheben gibt es nicht mehr/ : /gilt laut Daten nicht/);
        }
    expect(await vorher(l.raum)).toBe(bisher);
    expect((await raumStand(l.raum)).stand).toBe(stand);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ raum: l.raum }));
    /* Der Kontakt zum Betrieb ändert daran nichts: auch die Ausführung mit einem gültigen Rückrufweg weist ab. */
    const alt = Date.now() - 30 * TAG;
    const w = await V.rueckrufwegHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", betrieb: 0, art: "telefon", bezug: "V-2024/21", person: "inhaber", von: "betreiber:x", ms: alt });
    await V.rueckrufwegBestaetigen(Z.laden(), { id: w.id, von: "p_9", ms: alt });
    const r = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum, aufheben: true }), "--kanal", `rueckruf:${w.id}`, "--zustimmung-am", HEUTE,
      "--aktenzeichen", `AZ-austritt-${name.length}`, "--bestaetigung", "0000000000000000"]);
    expect(r.ok).toBe(false);
    expect(await vorher(l.raum)).toBe(bisher);
    await codeOeffnetNichts(l.code, "alter Code");
  }, LIMIT);

  it("Betrieb nur mit Zugangscodes (Kontaktweg kontakt:): auch mit vermerktem Kontakt, Rückrufdatum und Nachweis wird bei Austritt nichts erteilt", async () => {
    const l = await betrieb("austrittkontakt", { zwei: false });
    vi.useFakeTimers({ toFake: ["Date"] });
    let kontakt;
    try {
      vi.setSystemTime(new Date(Date.now() - 8 * TAG));
      const k = await werkzeug(["kontakt-hinterlegen", "--raum", l.raum, "--betrieb", "m1", "--bezug", "V-2024/22"]);
      expect(k.ok, k.text).toBe(true);
      kontakt = /(kontakt:\S+)/.exec(k.text)?.[1];
    } finally { vi.useRealTimers(); }
    await austritt(l.raum);
    const bisher = await vorher(l.raum);
    for (const aufheben of [false, true]) {
      const v = await vorschau({ raum: l.raum, aufheben });
      expect(v.ok, v.text).toBe(false);
    }
    const r = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum, aufheben: true }), "--kanal", kontakt, "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-austrittkontakt", "--bestaetigung", "0000000000000000", "--rueckruf-am", HEUTE, "--nachweis", "N-2024/22"]);
    expect(r.ok).toBe(false);
    const r2 = await werkzeug(["ausfuehren", ...angaben({ raum: l.raum }), "--kanal", kontakt, "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-austrittkontakt", "--bestaetigung", "0000000000000000", "--rueckruf-am", HEUTE, "--nachweis", "N-2024/22"]);
    expect(r2.ok).toBe(false);
    expect(await vorher(l.raum)).toBe(bisher);
    expect((await L.vorgangsbuchLesen()).filter((x) => x.raum === l.raum).map((x) => x.schritt)).toEqual(["kontakt"]);
    await codeOeffnetNichts(l.code, "alter Code");
  }, LIMIT);

  it("ein erst künftiger Austritt bleibt bei der Neuerteilung unberührt: Datensatz und Widerrufbuch", async () => {
    const l = await betrieb("austrittkuenftig");
    await versehen(l);
    const spaeter = new Date(Date.now() + 60 * TAG).toISOString().slice(0, 10);
    await personAendern(l.raum, "p_2", (p) => { p.austritt = spaeter; });
    expect(await buchAustritt(l.raum)).toBe(true);
    const { r } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    expect((await personVon(l.raum)).austritt).toBe(spaeter);
    expect(await buchAustritt(l.raum)).toBe(true);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
  }, LIMIT);

  it("Wiedereinstellung ist eine eigene Handlung des Betriebs: danach, und nur danach, erteilt das Werkzeug neu", async () => {
    const l = await betrieb("austrittzurueck");
    await austritt(l.raum);
    expect((await vorschau({ raum: l.raum })).ok).toBe(false);
    await zurueck(l.raum);
    expect(await buchAustritt(l.raum)).toBe(false);
    const { r } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    await alterZugangTot(l);
    await codeFuehrtNurMitNeuemFaktorHinein(neuerCode(r));
  }, LIMIT);

});

/* Auflagen der unabhängigen Prüfung von 48cdb12c (Betreiberentscheidung 15.12.2026 Nr. 10). */
describe("S1: Austritt im Widerrufbuch und die übrigen Zugangswege", () => {
  beforeAll(() => frischeAblage("wiedererteilung-buch"), LIMIT);
  const WSM = async () => ({ WS: await import("../server/lib/widerrufstand.mjs"), KB: await import("../server/lib/kontowiderrufbuch.mjs") });
  const buchZeilen = async (raum) => {
    const { WS, KB } = await WSM();
    return (WS.offeneEinschraenkungen(await KB.kontobuchGeprueft(Z.laden())).get(KB.personKennung(raum, "m1", "p_2")) || [])
      .map((x) => x.art).sort();
  };
  const buchAustrittNachtragen = async (raum, ab = FORT) => {
    const { WS, KB } = await WSM();
    await WS.einschraenkungenNachtragen(Z.laden(), [{ wer: KB.personKennung(raum, "m1", "p_2"), soll: [{ art: "austritt", ab }] }]);
  };

  /** Betrieb mit einer Leitung p_1 (Sitzung) und p_2 als Planung, ruhend nach Statussperre; mit E-Mail-Konto oder nur mit Code. */
  async function planungRuht(was, { konto }) {
    const raum = Z.raum(was);
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "planer"; });
    let sitzung = { rolle: "leitung", bestand: raum, mandantId: "m1", person: "p_1", betrieb: 0 };
    if (konto) {
      const k1 = await Z.kontoAnlegen(adresse(`l1-${was}`));
      await Z.mitgliedAnlegen(k1.id, raum, "leitung", "p_1");
      await altern(k1, raum);
      const k2 = await Z.kontoAnlegen(adresse(`p2-${was}`));
      await Z.mitgliedAnlegen(k2.id, raum, "planer", "p_2");
      sitzung = { ...sitzung, herkunft: { accountId: k1.id } };
    } else {
      await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(`alt-${was}-planer-1846`), { name: "p_2", bestand: raum, rolle: "planer",
        person: "p_2", betrieb: 0, mandantId: "m1" });
    }
    await sperren(raum);
    await aktivieren(raum);
    const E = await import("../server/lib/einladungen.mjs");
    const einladen2 = async () => E.einladungAusstellen(Z.laden(), { sitzung, bestand: (await raumStand(raum)).bestand, personId: "p_2" });
    return { raum, einladen2, sitzung };
  }

  it.each([["mit E-Mail-Konto", true], ["Betrieb nur mit Zugangscodes", false]])(
    "neue Einladung der Leitung hebt keinen Austritt im Buch auf (%s): 409, Buch und Person unverändert", async (name, konto) => {
      const { raum, einladen2 } = await planungRuht(`einladungbuch-${konto}`, { konto });
      await buchAustrittNachtragen(raum);
      expect(await buchZeilen(raum)).toEqual(["austritt", "ruht"]);
      const r = await einladen2();
      expect(r.ok, JSON.stringify(r)).toBe(false);
      expect(r.status).toBe(409);
      expect(r.fehler).toMatch(/Austritt/);
      expect(await buchZeilen(raum)).toEqual(["austritt", "ruht"]);
      expect((await personVon(raum)).zugangRuht).toBe(true);
    }, LIMIT);

  it("Gegenprobe: ohne Austritt im Buch ersetzt die neue Einladung den ruhenden Zugang wie bisher", async () => {
    const { raum, einladen2 } = await planungRuht("einladungohnebuch", { konto: true });
    const r = await einladen2();
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect((await personVon(raum)).zugangRuht).toBeUndefined();
    expect(await buchZeilen(raum)).toEqual([]);
  }, LIMIT);

  it("ein nicht lesbares Widerrufbuch: keine neue Einladung (503)", async () => {
    const { raum, einladen2 } = await planungRuht("einladungbuchkaputt", { konto: true });
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const spion = vi.spyOn(KB, "kontobuchGeprueft").mockRejectedValue(new Error("unlesbar"));
    try {
      const r = await einladen2();
      expect(r.ok).toBe(false);
      expect(r.status).toBe(503);
    } finally { spion.mockRestore(); }
    expect((await personVon(raum)).zugangRuht).toBe(true);
  }, LIMIT);

  /* mu1: Die Ruhe-Zweige der neuen Einladung (Betriebsstand lesen, alte Zugänge beenden, Ruhe aufheben) schlagen bei
     jedem Fehler fehl-geschlossen aus: keine Einladung, die Ruhe bleibt. */
  it("mu1: neue Einladung für eine ruhende Person: die alten Zugänge sind danach beendet, eine alte Einladung ersetzt", async () => {
    const { raum, einladen2 } = await planungRuht("einladungalt", { konto: false });
    const alt = SCH.ablageSchluessel("alt-einladungalt-planer-1846");
    expect((await KO.kontoLesenStreng(Z.laden(), alt)).gesperrt, "vorher: ruhend, nicht endgültig beendet").toBeFalsy();
    const r = await einladen2();
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const danach = await KO.kontoLesenStreng(Z.laden(), alt);
    expect(danach.gesperrt, "der alte Zugang ist beendet").toBe(true);
    expect((await personVon(raum)).zugangRuht).toBeUndefined();
  }, LIMIT);

  it.each([
    ["der Betriebsstand ist nicht lesbar", "bestand-lesen"],
    ["die alten Zugänge lassen sich nicht beenden", "zurueckziehen"],
    ["die Ruhe lässt sich nicht aufheben (Betrieb inzwischen geändert)", "ruhe-aufheben"],
  ])("mu1: ruhende Person, %s: keine Einladung, die Ruhe bleibt", async (name, was) => {
    const { raum, einladen2 } = await planungRuht(`einladungfehler-${was}`, { konto: false });
    const Q = await import("../server/lib/wiedereintritt-zugaenge.mjs");
    const meta = await import("../server/lib/einladungen.mjs");
    const offen = async () => (await meta.offeneEinladungen(Z.laden(), { raum, mandantId: "m1", personId: "p_2" })).length;
    const vorher = await offen();
    /* Der erste Lesevorgang (Stand für den Aufruf) bleibt echt; erst das Lesen unter der Sperre scheitert. */
    const echt = Z.B.bestandLesenStreng;
    let lesen = 0;
    const spion = was === "bestand-lesen" ? vi.spyOn(Z.B, "bestandLesenStreng")
      .mockImplementation((...a) => (++lesen === 1 ? echt(...a) : Promise.reject(new Error("unlesbar"))))
      : was === "zurueckziehen" ? vi.spyOn(Q, "zugaengeDerPersonenZurueckziehen").mockRejectedValue(new Error("nicht beendet"))
        : vi.spyOn(Z.B, "ruheAufheben").mockResolvedValue({ ok: false });
    try {
      const r = await einladen2();
      expect(r.ok, JSON.stringify(r)).toBe(false);
      expect(r.status).toBe(was === "ruhe-aufheben" ? 409 : 503);
    } finally { spion.mockRestore(); }
    expect((await personVon(raum)).zugangRuht, "die Ruhe bleibt").toBe(true);
    expect(await offen(), "keine Einladung entstanden").toBe(vorher);
  }, LIMIT);

  it("mu1: wer nicht ruht und schon einen Zugang hat, bekommt keine neue Einladung; ein Lesefehler der Konten ist 503", async () => {
    const E = await import("../server/lib/einladungen.mjs");
    const raum = Z.raum("einladungzugang");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "planer"; });
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel("alt-einladungzugang-planer-1846"), { name: "p_2", bestand: raum, rolle: "planer",
      person: "p_2", betrieb: 0, mandantId: "m1" });
    const sitzung = { rolle: "leitung", bestand: raum, mandantId: "m1", person: "p_1", betrieb: 0 };
    const stelle = async () => E.einladungAusstellen(Z.laden(), { sitzung, bestand: (await raumStand(raum)).bestand, personId: "p_2" });
    const a = await stelle();
    expect(a.ok, JSON.stringify(a)).toBe(false);
    expect(a.status).toBe(409);
    const K = await import("../server/lib/konten.mjs");
    /* Nur das Lesen der Konten für die Prüfung „schon ein Zugang" scheitert; spätere Lesevorgänge sind echt. */
    const spion = vi.spyOn(K, "alleKontenStreng").mockRejectedValueOnce(new Error("unlesbar"));
    try {
      const b = await stelle();
      expect(b.ok, JSON.stringify(b)).toBe(false);
      expect(b.status).toBe(503);
    } finally { spion.mockRestore(); }
  }, LIMIT);

  it("mu1: eine ältere Einladung hat die Ruhe schon beendet und einen neuen Zugang entstehen lassen: eine Einladung nach altem Stand beendet ihn nicht", async () => {
    const E = await import("../server/lib/einladungen.mjs");
    const { raum, einladen2, sitzung } = await planungRuht("einladungueberholt", { konto: false });
    const alterStand = (await raumStand(raum)).bestand;
    expect(alterStand.mandanten[0].personen.find((p) => p.id === "p_2").zugangRuht, "der alte Stand zeigt noch die Ruhe").toBe(true);
    const erste = await einladen2();
    expect(erste.ok, JSON.stringify(erste)).toBe(true);
    const neu = SCH.ablageSchluessel("neu-einladungueberholt-planer-1846");
    await KO.kontoSchreiben(Z.laden(), neu, { name: "p_2", bestand: raum, rolle: "planer", person: "p_2", betrieb: 0, mandantId: "m1" });
    const zweite = await E.einladungAusstellen(Z.laden(), { sitzung, bestand: alterStand, personId: "p_2" });
    expect(zweite.ok, JSON.stringify(zweite)).toBe(false);
    expect(zweite.status).toBe(409);
    expect((await KO.kontoLesenStreng(Z.laden(), neu)).gesperrt, "der neue Zugang bleibt").toBeFalsy();
  }, LIMIT);

  /* Ein erst künftiger Austritt im Buch (die Ablage trägt ihn nicht) wird vom Plan nicht abgewiesen; dann hält allein
     nurRuheAufheben die Austrittszeile. Ohne diesen Parameter hebt ruheAufheben sie mit auf (Mutation). */
  it("Entsperren und Neuerteilung heben im Buch nur die Ruhe auf, auch einen künftigen Austritt nie", async () => {
    const spaeter = new Date(Date.now() + 60 * TAG).toISOString().slice(0, 10);
    const Q = await import("../server/lib/wiedereintritt-zugaenge.mjs");
    for (const art of ["entsperren", "code"]) {
      const l = await betrieb(`nurruhe-${art}`);
      await sperren(l.raum);
      await aktivieren(l.raum);
      await buchAustrittNachtragen(l.raum, spaeter);
      expect(await buchZeilen(l.raum), art).toEqual(["austritt", "ruht"]);
      if (art === "code") await Q.zugaengeDerPersonenZurueckziehen(Z.laden(), { raum: l.raum, personen: [{ mandantId: "m1", personId: "p_2" }], durch: "Rückkehr der Person" });
      const wunsch = { raum: l.raum, mandantId: "m1", personId: "p_2", art, anfrageAm: HEUTE };
      const plan = await L.planErmitteln(Z.laden(), wunsch);
      await L.wiedererteilen(Z.laden(), { wunsch, bestaetigung: plan.abdruck, kanal: plan.kanaele[0].id, zustimmungAm: HEUTE,
        aktenzeichen: `AZ-nurruhe-unit-${art}`, betreiber: "pruefung" });
      expect(await buchZeilen(l.raum), `${art}: nur die Ruhe ist aufgehoben`).toEqual(["austritt"]);
    }
  }, LIMIT);

  it("ein Ersteinrichtungscode entsteht nicht für eine ausgetretene Person", async () => {
    const EC = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
    const raum = Z.raum("ecaustritt");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "leitung"; });
    const k = await Z.kontoAnlegen(adresse("ecaustritt"));
    await Z.mitgliedAnlegen(k.id, raum, "leitung", "p_2");
    const anlegen = () => EC.ersteinrichtungscodeAnlegen(Z.laden(), { raum, mandantId: "m1", person: "p_2", accountId: k.id, rolle: "leitung" });
    expect((await anlegen()).ok, "Gegenprobe vor dem Austritt").toBe(true);
    await austritt(raum);
    const r = await anlegen();
    expect(r.ok, JSON.stringify(r)).toBe(false);
  }, LIMIT);

  /* Mutationsprüfung mu1: Ein Austritt „ab heute“ im Buch gilt noch nicht (der Tag zählt noch zur Zugehörigkeit); ab gestern
     gilt er. Gleiche Grenze in der Einladung (einladungen.mjs) und im Plan des Werkzeugs (austrittImBuch). */
  it("mu1: Austritt im Buch ab heute hält Einladung und Entsperren nicht auf, ab gestern schon", async () => {
    const gestern = new Date(Date.parse(`${HEUTE}T00:00:00Z`) - TAG).toISOString().slice(0, 10);
    const heute = await planungRuht("buchab-heute", { konto: true });
    await buchAustrittNachtragen(heute.raum, HEUTE);
    const ein = await heute.einladen2();
    expect(ein.ok, JSON.stringify(ein)).toBe(true);
    expect(await buchZeilen(heute.raum), "die Austrittszeile bleibt, nur die Ruhe endet").toEqual(["austritt"]);
    const spaeter = new Date(Date.parse(`${HEUTE}T00:00:00Z`) + 60 * TAG).toISOString().slice(0, 10);
    const fern = await planungRuht("buchab-spaeter", { konto: true });
    await buchAustrittNachtragen(fern.raum, spaeter);
    const fernEin = await fern.einladen2();
    expect(fernEin.ok, "ein erst künftiger Austritt hält die Einladung nicht auf: " + JSON.stringify(fernEin)).toBe(true);
    expect(await buchZeilen(fern.raum)).toEqual(["austritt"]);
    const frueher = await planungRuht("buchab-gestern", { konto: true });
    await buchAustrittNachtragen(frueher.raum, gestern);
    const nein = await frueher.einladen2();
    expect(nein.ok).toBe(false);
    expect(nein.status).toBe(409);
    expect(await buchZeilen(frueher.raum)).toEqual(["austritt", "ruht"]);

    for (const [ab, erlaubt] of [[HEUTE, true], [gestern, false]]) {
      const l = await betrieb(`buchab-entsperren-${erlaubt}`);
      await sperren(l.raum);
      await aktivieren(l.raum);
      await buchAustrittNachtragen(l.raum, ab);
      const wunsch = { raum: l.raum, mandantId: "m1", personId: "p_2", art: "entsperren", anfrageAm: HEUTE };
      if (erlaubt) expect((await L.planErmitteln(Z.laden(), wunsch)).art).toBe("entsperren");
      else await expect(L.planErmitteln(Z.laden(), wunsch)).rejects.toThrow(/Austritt/);
    }
  }, LIMIT);
});

/* ==========================================================================
   Mutationsprüfung mu1 (Stabilisierung 15.12.2026): Grenzwerte der Zustimmungsfrist und der Umgebungsprüfung des
   Werkzeugs, die die Tests bisher nur weit von der Grenze entfernt prüften.
   ========================================================================== */
describe("Mutationsprüfung mu1: Zustimmungsfrist und Umgebung", () => {
  beforeAll(() => frischeAblage("wiedererteilung-mu1a"), LIMIT);
  const tagVor = (n) => new Date(Date.parse(`${HEUTE}T00:00:00Z`) - n * TAG).toISOString().slice(0, 10);

  it("die Zustimmung darf genau 14 Tage alt sein, einen Tag älter nicht", async () => {
    expect(L.ZUSTIMMUNG_TAGE).toBe(14);
    const l = await betrieb("zustfrist");
    await versehen(l);
    const args = angaben({ raum: l.raum }).map((x, i, a) => (a[i - 1] === "--anfrage-am" ? tagVor(20) : x));
    const v = await werkzeug(["vorschau", ...args]);
    expect(v.ok, v.text).toBe(true);
    const befehl = (zustimmung, aktenzeichen) => ["ausfuehren", ...args, "--kanal", kanaele(v)[0], "--zustimmung-am", zustimmung,
      "--aktenzeichen", aktenzeichen, "--bestaetigung", abdruck(v)];
    const alt = await werkzeug(befehl(tagVor(15), "AZ-zustfrist-15"));
    expect(alt.ok, alt.text).toBe(false);
    expect(alt.text).toMatch(/älter als 14 Tage/);
    expect(await L.vorgangsbuchLesen()).not.toContainEqual(expect.objectContaining({ aktenzeichen: "AZ-zustfrist-15" }));
    const genau = await werkzeug(befehl(tagVor(14), "AZ-zustfrist-14"));
    expect(genau.ok, genau.text).toBe(true);
    expect(neuerCode(genau)).toBeTruthy();
  }, LIMIT);

  it("Umgebung unvollständig (Daten, Zustand oder Pfeffer fehlen): nichts geschieht, auch keine Abfrage der Codes", async () => {
    const l = await betrieb("umgebung");
    await versehen(l);
    for (const fehlt of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_PFEFFER"]) {
      let gefragt = false;
      const r = await W.ausfuehren(["vorschau", ...angaben({ raum: l.raum })], { ...process.env, [fehlt]: "" },
        { eingabe: async () => { gefragt = true; return { code: "x", totp: "y" }; }, terminal: true });
      expect(r.ok, fehlt).toBe(false);
      expect(r.text, fehlt).toMatch(/müssen gesetzt sein/);
      expect(gefragt, `${fehlt}: keine Abfrage`).toBe(false);
    }
  }, LIMIT);

  /** Das Werkzeug mit Argumenten aufrufen, die schon beim Lesen der Argumente scheitern müssen: Es darf nichts abfragen. */
  const ohneAbfrage = async (argv) => {
    let gefragt = false;
    const r = await W.ausfuehren(argv, process.env, { eingabe: async () => { gefragt = true; return { code: "x", totp: "y" }; }, terminal: true });
    return { r, gefragt };
  };

  it("doppelte Argumente und Werte, die wie ein Argument aussehen, werden schon beim Lesen abgewiesen", async () => {
    const l = await betrieb("argumente");
    await versehen(l);
    const gut = angaben({ raum: l.raum });
    for (const [was, argv] of [
      ["doppelt", ["vorschau", ...gut, "--person", "p_1"]],
      ["Wert wie ein Argument", ["vorschau", ...angaben({ raum: l.raum, art: "konto", email: "--foo" })]],
    ]) {
      const { r, gefragt } = await ohneAbfrage(argv);
      expect(r.ok, was).toBe(false);
      expect(r.text, was).toMatch(/Unbekanntes, doppeltes oder unvollständiges Argument/);
      expect(gefragt, `${was}: keine Abfrage`).toBe(false);
    }
  }, LIMIT);

  it("Rückruf-Angaben gehören nur zu ausfuehren; die Kontakt-Befehle kennen nur ihre eigenen Argumente und keine Sperre-Übergehen", async () => {
    const l = await betrieb("argumente-kontakt");
    for (const [name, wert] of [["--rueckruf-am", HEUTE], ["--nachweis", "N-1"]]) {
      const v = await ohneAbfrage(["vorschau", ...angaben({ raum: l.raum }), name, wert]);
      expect(v.r.ok, `vorschau mit ${name}`).toBe(false);
      expect(v.r.text, `vorschau mit ${name}`).toMatch(/gehören zu ausfuehren/);
      expect(v.gefragt, `vorschau mit ${name}: keine Abfrage`).toBe(false);
    }
    for (const [wort, eigen] of [["kontakt-hinterlegen", ["--bezug", "Vertrag-1"]], ["kontakt-widerrufen", ["--kontakt", "kontakt:K-0000000000"]]]) {
      const basis = [wort, "--raum", l.raum, "--betrieb", "m1", ...eigen];
      for (const [was, mehr] of [["--sperre-uebergehen", ["--sperre-uebergehen"]], ["--art", ["--art", "code"]], ["--person", ["--person", "p_2"]],
        ["--kanal", ["--kanal", "leitung:x"]]]) {
        const a = await ohneAbfrage([...basis, ...mehr]);
        expect(a.r.ok, `${wort} mit ${was}`).toBe(false);
        expect(a.r.text, `${wort} mit ${was}`).toMatch(/Genau: --raum --betrieb/);
        expect(a.gefragt, `${wort} mit ${was}: keine Abfrage`).toBe(false);
      }
    }
  }, LIMIT);

  it("Vorschau kennt keine Ausführungsangaben, Ausführen verlangt alle vier; --art entsperren gibt es nur über die Entsperr-Befehle", async () => {
    const l = await betrieb("argumente-ausfuehren");
    const gut = angaben({ raum: l.raum });
    const vier = [["--kanal", "leitung:x"], ["--zustimmung-am", HEUTE], ["--aktenzeichen", "AZ-mu1-args"], ["--bestaetigung", "0".repeat(16)]];
    for (const [name, wert] of vier) {
      const a = await ohneAbfrage(["vorschau", ...gut, name, wert]);
      expect(a.r.ok, `vorschau mit ${name}`).toBe(false);
      expect(a.r.text, `vorschau mit ${name}`).toMatch(/gehören zu ausfuehren, alle vier/);
      expect(a.gefragt, `vorschau mit ${name}: keine Abfrage`).toBe(false);
      const ohne = vier.filter(([n]) => n !== name).flat();
      const b = await ohneAbfrage(["ausfuehren", ...gut, ...ohne]);
      expect(b.r.ok, `ausfuehren ohne ${name}`).toBe(false);
      expect(b.r.text, `ausfuehren ohne ${name}`).toMatch(/gehören zu ausfuehren, alle vier/);
      expect(b.gefragt, `ausfuehren ohne ${name}: keine Abfrage`).toBe(false);
    }
    const nachweis = await ohneAbfrage(["vorschau", ...gut, "--nachweis", "N-1"]);
    expect(nachweis.r.text).toMatch(/gehören zu ausfuehren/);
    const art = await ohneAbfrage(["vorschau", ...angaben({ raum: l.raum, art: "entsperren" })]);
    expect(art.r.ok).toBe(false);
    expect(art.r.text).toMatch(/--art ist code oder konto\./);
    expect(art.gefragt).toBe(false);
  }, LIMIT);

  it("Entsperren kennt weder --sperre-uebergehen noch --art noch --email", async () => {
    const l = await betrieb("entsperrargumente");
    for (const extra of [["--sperre-uebergehen"], ["--art", "code"], ["--email", "a@example.org"]]) {
      const { r, gefragt } = await ohneAbfrage(["entsperren-vorschau", ...entsperrAngaben(l.raum), ...extra]);
      expect(r.ok, extra.join(" ")).toBe(false);
      expect(r.text, extra.join(" ")).toMatch(/Entsperren kennt weder/);
      expect(gefragt, `${extra.join(" ")}: keine Abfrage`).toBe(false);
    }
  }, LIMIT);

  it("der Plan selbst weist --austritt-aufheben ab (nicht nur das Werkzeug), für Neuerteilung und Entsperren", async () => {
    const l = await betrieb("planaufheben");
    await versehen(l);
    for (const art of ["code", "konto", "entsperren"])
      await expect(L.planErmitteln(Z.laden(), { raum: l.raum, mandantId: "m1", personId: "p_2", art, anfrageAm: HEUTE, austrittAufheben: true }),
        art).rejects.toThrow(/--austritt-aufheben gibt es nicht mehr/);
  }, LIMIT);

  it("Betreibernachweis: ein gesperrter, ersetzter, abgelaufener oder im Widerrufbuch stehender Betreiberzugang gilt nicht", async () => {
    const WB = await import("../server/lib/widerrufbuch.mjs");
    const ablehnen = async (n, was) => {
      await expect(L.betreiberNachweis(Z.laden(), { code: n.code, totp: n.totp }), was).rejects.toThrow(/Betreibernachweis abgelehnt/);
    };
    for (const [was, felder] of [["gesperrt", { gesperrt: true }], ["ersetzt", { ersetztDurch: "neuer-betreiberzugang" }],
      ["abgelaufen", { laeuftAb: "2020-01-01" }]]) {
      const n = await betreiber();
      await KO.kontoSchreiben(Z.laden(), n.schluessel, { ...(await KO.kontoLesenStreng(Z.laden(), n.schluessel)), ...felder });
      await ablehnen(n, was);
    }
    const widerrufen = await betreiber();
    await WB.widerrufen(Z.laden(), [widerrufen.schluessel], "pruefung");
    await ablehnen(widerrufen, "im Widerrufbuch");
    /* Gegenprobe: ein bis heute gültiger Betreiberzugang mit frischem Faktor wird angenommen. */
    const gut = await betreiber();
    await KO.kontoSchreiben(Z.laden(), gut.schluessel, { ...(await KO.kontoLesenStreng(Z.laden(), gut.schluessel)), laeuftAb: HEUTE });
    await Z.taktLeeren();
    expect(await L.betreiberNachweis(Z.laden(), { code: gut.code, totp: gut.totp })).toBe(String(gut.schluessel).slice(-8));
  }, LIMIT);
});

/* mu1, Teil 2: Zugänge des Betriebs, Kanäle und Lesefehler des Widerrufstands in der Planung des Werkzeugs. */
describe("Mutationsprüfung mu1: Planung des Werkzeugs, Zugänge und Kanäle", () => {
  beforeAll(() => frischeAblage("wiedererteilung-mu1b"), LIMIT);
  it("ein Zugang derselben Personenkennung in einem anderen Betrieb des Raums zählt weder als geltend noch wird er beendet", async () => {
    const l = await betrieb("mu1-fremderbetrieb");
    await versehen(l);
    const fremd = SCH.ablageSchluessel("fremd-mu1-fremderbetrieb-1846");
    await KO.kontoSchreiben(Z.laden(), fremd, { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2", betrieb: 1, mandantId: "m-fremd" });
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(true);
    const { r } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    expect((await KO.kontoLesenStreng(Z.laden(), fremd)).gesperrt, "der Zugang des anderen Betriebs bleibt, wie er war").toBeFalsy();
  }, LIMIT);

  it("ein Zugang, der nur im Widerrufbuch steht (ohne Sperrvermerk in der Ablage), gilt als beendet", async () => {
    const l = await betrieb("mu1-nurbuch");
    await versehen(l);
    const schl = SCH.ablageSchluessel(l.code);
    const konto = await KO.kontoLesenStreng(Z.laden(), schl);
    expect(konto.gesperrt, "Ausgangslage: die Rückkehr hat den alten Zugang gesperrt").toBe(true);
    const { gesperrt, ...ohne } = konto;
    await KO.kontoSchreiben(Z.laden(), schl, ohne);
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(true);
  }, LIMIT);

  it("ein hinterlegter Rückrufweg bei der betroffenen Person selbst ist kein Kanal; bei einer anderen Person schon", async () => {
    const l = await betrieb("mu1-kanal", { zwei: false, kontoP2: true });
    await versehen(l);
    const alt = Date.now() - 30 * TAG;
    const fuer = async (person, bezug) => {
      const w = await V.rueckrufwegHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", betrieb: 0, art: "telefon", bezug, person, von: "betreiber:x", ms: alt });
      expect(w.ok, JSON.stringify(w)).toBe(true);
      expect((await V.rueckrufwegBestaetigen(Z.laden(), { id: w.id, von: "p_9", ms: alt })).ok).toBe(true);
      return w;
    };
    const selbst = await fuer("p_2", "V-mu1/1");
    const andere = await fuer("inhaber", "V-mu1/2");
    const v = await vorschau({ raum: l.raum });
    expect(v.ok, v.text).toBe(true);
    expect(kanaele(v)).toContain(`rueckruf:${andere.id}`);
    expect(kanaele(v), "die betroffene Person bestätigt sich nicht selbst").not.toContain(`rueckruf:${selbst.id}`);
  }, LIMIT);

  const tagVor = (n) => new Date(Date.now() - n * TAG).toISOString().slice(0, 10);

  it("eine anonymisierte oder nicht genau einmal geführte Person wird nicht beplant", async () => {
    const l = await betrieb("mu1-person-form");
    await versehen(l);
    const wunsch = (personId) => ({ raum: l.raum, mandantId: "m1", personId, art: "code", anfrageAm: HEUTE });
    await expect(L.planErmitteln(Z.laden(), wunsch("p_gibt_es_nicht"))).rejects.toThrow(/nicht genau einmal/);
    await personAendern(l.raum, "p_2", (p, m) => { m.personen.push({ ...p }); });
    await expect(L.planErmitteln(Z.laden(), wunsch("p_2")), "doppelt geführt").rejects.toThrow(/nicht genau einmal/);
    await personAendern(l.raum, "p_2", (p, m) => { m.personen = m.personen.filter((x, i, alle) => x.id !== "p_2" || alle.findIndex((y) => y.id === "p_2") === i); });
    expect((await L.planErmitteln(Z.laden(), wunsch("p_2"))).personGilt, "Gegenprobe: nur einmal geführt").toBe(true);
    await personAendern(l.raum, "p_2", (p) => { p.anonym = true; });
    await expect(L.planErmitteln(Z.laden(), wunsch("p_2"))).rejects.toThrow("Diese Person ist anonymisiert.");
  }, LIMIT);

  it("die Zustimmung darf nicht vor der Anfrage liegen (auch wenn sie jünger als 14 Tage ist); am Tag der Anfrage geht sie", async () => {
    const l = await betrieb("mu1-zustimmung-vorher");
    await versehen(l);
    const wunsch = { raum: l.raum, mandantId: "m1", personId: "p_2", art: "code", anfrageAm: tagVor(3) };
    const plan = await L.planErmitteln(Z.laden(), wunsch);
    const gemeinsam = { wunsch, bestaetigung: plan.abdruck, kanal: plan.kanaele[0].id, betreiber: "pruefung" };
    await expect(L.wiedererteilen(Z.laden(), { ...gemeinsam, zustimmungAm: tagVor(4), aktenzeichen: "AZ-mu1-vorher" }))
      .rejects.toThrow(/liegt vor der Anfrage/);
    await L.wiedererteilen(Z.laden(), { ...gemeinsam, zustimmungAm: tagVor(3), aktenzeichen: "AZ-mu1-gleicher-tag" });
    expect((await L.vorgangsbuchLesen()).some((x) => x.aktenzeichen === "AZ-mu1-gleicher-tag" && x.schritt === "fertig")).toBe(true);
  }, LIMIT);

  it("das Vorgangsbuch ist eine Kette: fehlt ein Eintrag davor oder sind Einträge vertauscht, wird nichts mehr erteilt", async () => {
    const l = await betrieb("mu1-buchkette");
    await versehen(l);
    await erteilen({ raum: l.raum });
    const buchDatei = path.join(process.env.CENTRIC_ZUSTAND, L.VORGANGSBUCH);
    const original = await readFile(buchDatei, "utf8");
    const zeilen = original.split("\n").filter(Boolean);
    expect(zeilen.length, "mindestens beginn und fertig").toBeGreaterThanOrEqual(2);
    try {
      await writeFile(buchDatei, `${zeilen.slice(1).join("\n")}\n`);
      await expect(L.vorgangsbuchLesen(), "erster Eintrag fehlt").rejects.toThrow(/verändert/);
      await writeFile(buchDatei, `${[zeilen[1], zeilen[0], ...zeilen.slice(2)].join("\n")}\n`);
      await expect(L.vorgangsbuchLesen(), "Einträge vertauscht").rejects.toThrow(/verändert/);
    } finally { await writeFile(buchDatei, original); }
    expect((await L.vorgangsbuchLesen()).length).toBe(zeilen.length);
  }, LIMIT);

  it("ist der Widerrufstand der Personen nicht lesbar, wird nichts erteilt (die Planung weist ab)", async () => {
    const l = await betrieb("mu1-standunlesbar");
    await versehen(l);
    const wunsch = { raum: l.raum, mandantId: "m1", personId: "p_2", art: "code", anfrageAm: HEUTE };
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const spion = vi.spyOn(KB, "kontobuchGeprueft").mockRejectedValue(new Error("unlesbar"));
    try {
      await expect(L.planErmitteln(Z.laden(), wunsch)).rejects.toThrow(/Der Widerrufstand der Personen ist nicht lesbar\. Nichts erteilt oder entsperrt\./);
    } finally { spion.mockRestore(); }
    expect((await L.planErmitteln(Z.laden(), wunsch)).abdruck, "Gegenprobe: wieder lesbar").toBeTruthy();
  }, LIMIT);

  it("Konto zuordnen: ein Konto im Widerrufbuch wird nicht zugeordnet; ebenso keines, das in diesem Raum einer anderen Person gehört (auch nicht entzogen)", async () => {
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const l = await betrieb("mu1-konto", { zwei: false, kontoP2: true });
    await versehen(l);
    const gut = await vorschau({ raum: l.raum, art: "konto", email: l.k2.email });
    expect(gut.ok, gut.text).toBe(true);

    const buch = await kontoAlt("mu1-buch");
    await KB.kontoSperreVermerken(Z.laden(), buch.id);
    const imBuch = await vorschau({ raum: l.raum, art: "konto", email: buch.email });
    expect(imBuch.ok).toBe(false);
    expect(imBuch.text).toMatch(/Dieses Konto ist laut Widerrufbuch gesperrt\./);

    const fremd = await kontoAlt("mu1-fremd");
    await Z.mitgliedAnlegen(fremd.id, l.raum, "leitung", "p_1");
    await Z.A.mitgliedschaftEntziehen(Z.laden(), fremd.id, l.raum);
    const andere = await vorschau({ raum: l.raum, art: "konto", email: fremd.email });
    expect(andere.ok).toBe(false);
    expect(andere.text).toMatch(/schon einer anderen Person oder einem anderen Betrieb zugeordnet/);
  }, LIMIT);

  it("Entsperren: lässt sich die Ruhe nicht aufheben (Stand geändert), wird nichts entsperrt", async () => {
    const l = await betrieb("mu1-ruheaufheben");
    await sperren(l.raum);
    await aktivieren(l.raum);
    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(true);
    const befehl = ["entsperren", ...entsperrAngaben(l.raum), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-mu1-ruheaufheben", "--bestaetigung", abdruck(v)];
    const spion = vi.spyOn(Z.B, "ruheAufheben").mockResolvedValue({ ok: false });
    try {
      const r = await werkzeug(befehl);
      expect(r.ok).toBe(false);
      expect(r.text).toMatch(/Die Ruhe ließ sich nicht aufheben \(Stand geändert\)\. Nichts entsperrt\./);
    } finally { spion.mockRestore(); }
    expect((await personVon(l.raum)).zugangRuht, "die Ruhe bleibt").toBe(true);
    expect((await anmeldenMitCode(l.code)).status, "der Zugang bleibt zu").not.toBe(200);
  }, LIMIT);
});

/* Mutationsprüfung mu1 (15.12.2026): Wer der Neuerteilung zustimmen darf (Kanäle), wann mehrere beendete Zugänge als "gleiches Ende"
   zählen, welche Konten zugeordnet werden dürfen und dass der Raum und der Betrieb stimmen müssen. Nur erfundene Testdaten. */
describe("Mutationsprüfung mu1: Wege der Zustimmung, gleiches Ende, Konto-Zuordnung", () => {
  beforeAll(() => frischeAblage("wiedererteilung-mu1c"), LIMIT);
  const wunsch = (raum, mehr = {}) => ({ raum, mandantId: "m1", personId: "p_2", art: "code", anfrageAm: HEUTE, ...mehr });
  const kontoDatensatz = async (k) => Z.laden().get(Z.A.accountSchluessel(k.email), { type: "json" });
  const kontoSetzen = async (k, aenderung) => Z.laden().setJSON(Z.A.accountSchluessel(k.email), { ...(await kontoDatensatz(k)), ...aenderung });

  it("Raum und Betrieb müssen stimmen: Demo- und unbekannte Räume, fehlender oder doppelter Betrieb weisen ab", async () => {
    const l = await betrieb("mu1-raumform", { zwei: false });
    await versehen(l);
    for (const raum of ["demo-test", "DEMO-test", "a/b", ""]) {
      await expect(L.planErmitteln(Z.laden(), wunsch(raum)), raum).rejects.toThrow("Dieser Raum ist unbekannt oder ein Demoraum.");
    }
    await expect(L.planErmitteln(Z.laden(), wunsch(l.raum, { mandantId: "m-gibt-es-nicht" }))).rejects.toThrow(/diesen Betrieb nicht \(genau einmal\)/);
    const g = await raumStand(l.raum);
    const neu = kopie(g.bestand);
    neu.mandanten.push({ ...kopie(neu.mandanten[0]) });
    const w = await Z.B.bestandSchreiben(Z.laden(), l.raum, neu, { erwarteterStand: g.stand, durch: "Pruefung" });
    if (w && w.ok !== false) {
      await expect(L.planErmitteln(Z.laden(), wunsch(l.raum)), "Betrieb doppelt").rejects.toThrow(/diesen Betrieb nicht \(genau einmal\)/);
    }
  }, LIMIT);

  it("die Adresse einer anderen Leitung zählt nur, wenn ihr Zugang gilt, ihr Konto aktiv ist und die Person aktive Leitung ist", async () => {
    const fall = async (was, aendern) => {
      const l = await betrieb(`mu1-kanal-${was}`);
      await versehen(l);
      expect(kanaele(await vorschau({ raum: l.raum })), `${was}: Gegenprobe`).toEqual([expect.stringMatching(/^leitung:/)]);
      await aendern(l);
      expect(kanaele(await vorschau({ raum: l.raum })), was).toEqual([]);
    };
    await fall("entzogen", (l) => Z.A.mitgliedschaftEntziehen(Z.laden(), l.k1.id, l.raum));
    await fall("ausgetreten", (l) => personAendern(l.raum, "p_1", (p) => { p.austritt = FORT; }));
    await fall("konto-gesperrt-ohne-buch", (l) => kontoSetzen(l.k1, { status: "gesperrt" }));
  }, LIMIT);

  it("ein vorab vermerkter Kundenkontakt zählt nur für seinen Betrieb und nur, solange dessen Bindung seit dem Vermerk gilt", async () => {
    const l = await betrieb("mu1-kontakt", { zwei: false });
    await versehen(l);
    const vermerken = async (raum, mandantId) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(Date.now() - 30 * TAG));
        return (await L.kontaktHinterlegen(Z.laden(), { raum, mandantId, bezug: "V-2024/55", betreiber: "pruefung" })).id;
      } finally { vi.useRealTimers(); }
    };
    /* Ein zweiter Betrieb im selben Raum, mit eigenem Kontakt: er gehört nicht zu m1. */
    const g = await raumStand(l.raum);
    const neu = kopie(g.bestand);
    neu.mandanten.push({ ...kopie(neu.mandanten[0]), id: "m2", name: "Zweiter Betrieb" });
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, neu, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    const fremd = await vermerken(l.raum, "m2");
    expect(kanaele(await vorschau({ raum: l.raum })), "Kontakt des anderen Betriebs").toEqual([]);
    const eigen = await vermerken(l.raum, "m1");
    expect(kanaele(await vorschau({ raum: l.raum })), "eigener Kontakt").toEqual([eigen]);
    expect(fremd).not.toBe(eigen);
    /* Wurde der Betrieb nach dem Vermerk entfernt (und steht unter der Kennung wieder da), gilt der Kontakt nicht. */
    await Z.B.betriebsfolgeNachtragen(Z.laden(), l.raum, { geaendert: null, entfernt: { m1: new Date().toISOString() } });
    expect(kanaele(await vorschau({ raum: l.raum })), "Bindung seit dem Vermerk entwertet").toEqual([]);
  }, LIMIT);

  it("gleiches Ende: ein weiterer beendeter Zugang zählt bis genau zehn Minuten vor dem jüngsten Ende, nicht darüber", async () => {
    const l = await betrieb("mu1-gleichesende", { zwei: true });
    await versehen(l);
    const ende = Date.now() - 3 * 3_600_000;
    const alt = SCH.ablageSchluessel(l.code);
    await KO.kontoSchreiben(Z.laden(), alt, { ...await KO.kontoLesen(Z.laden(), alt), gesperrtAm: new Date(ende).toISOString() });
    const zweit = SCH.ablageSchluessel("mu1-zweiter-zugang-p2-1846");
    const setzen = (ms) => KO.kontoSchreiben(Z.laden(), zweit, { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2", betrieb: 0,
      mandantId: "m1", angelegt: new Date(ende - 48 * 3_600_000).toISOString(), gesperrt: true, gesperrtAm: new Date(ms).toISOString(),
      gesperrtDurch: "Leitung" });
    await setzen(ende - 600_000);
    const genau = await vorschau({ raum: l.raum });
    expect(genau.ok, "genau zehn Minuten: der bewusst gesperrte Zugang gehört zum Ende").toBe(false);
    expect(genau.text).toMatch(/nicht erkennbar durch eine Rückkehr/);
    await setzen(ende - 600_001);
    const knapp = await vorschau({ raum: l.raum });
    expect(knapp.ok, knapp.text).toBe(true);
    await setzen(ende - 30 * 60_000);
    expect((await vorschau({ raum: l.raum })).ok, "eine halbe Stunde davor: gehört nicht mehr dazu").toBe(true);
  }, LIMIT);

  it("Konto-Zuordnung: die Adresse muss bestätigt sein, der Stand an die Widerrufbücher angeglichen und die Zuordnungen lesbar", async () => {
    const l = await betrieb("mu1-konto-stand", { kontoP2: true });
    await versehen(l);
    const mit = (mehr = {}) => vorschau({ raum: l.raum, art: "konto", email: l.k2.email, ...mehr });
    const gut = await mit();
    expect(gut.ok, `Gegenprobe: ${gut.text}`).toBe(true);

    /* nicht bestätigte Adresse */
    const bestaetigt = (await kontoDatensatz(l.k2)).emailVerifiziertAm;
    await kontoSetzen(l.k2, { emailVerifiziertAm: null });
    const unbestaetigt = await mit();
    expect(unbestaetigt.ok).toBe(false);
    expect(unbestaetigt.text).toMatch(/kein aktives Konto mit bestätigter Adresse/);
    await kontoSetzen(l.k2, { emailVerifiziertAm: bestaetigt });

    /* Mitgliedslauf fehlt: der Stand ist nicht angeglichen */
    const lauf = Z.A.mitgliedlaufSchluessel(l.k2.id, l.raum);
    const laufSatz = await Z.laden().get(lauf, { type: "json" });
    expect(laufSatz, "der Lauf besteht").toBeTruthy();
    await Z.laden().delete(lauf);
    const ohneLauf = await mit();
    expect(ohneLauf.ok).toBe(false);
    expect(ohneLauf.text).toMatch(/noch nicht an die Widerrufbücher angeglichen/);
    await Z.laden().setJSON(lauf, laufSatz);
    expect((await mit()).ok, "wieder hergestellt").toBe(true);

    /* Zuordnung in einem anderen Raum nicht lesbar: nichts wird erteilt */
    const anderswo = Z.A.mitgliedSchluessel(l.k2.id, "mu1-anderer-raum");
    const m = await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum);
    await Z.laden().setJSON(anderswo, { ...m, raum: "mu1-anderer-raum", status: "entzogen" });
    const store = Z.laden();
    const defekt = new Proxy(store, { get: (ziel, name) => (name === "get"
      ? async (k, ...rest) => { if (k === anderswo) throw new Error("EIO"); return ziel.get(k, ...rest); }
      : typeof ziel[name] === "function" ? ziel[name].bind(ziel) : ziel[name]) });
    await expect(L.planErmitteln(defekt, wunsch(l.raum, { art: "konto", email: l.k2.email })), "Lesefehler")
      .rejects.toThrow(/nicht vollständig lesen/);
    expect((await L.planErmitteln(store, wunsch(l.raum, { art: "konto", email: l.k2.email }))).art, "lesbar und entzogen: kein Hindernis").toBe("konto");
  }, LIMIT);

  it("Neuerteilung bei ruhender Person: lässt sich die Ruhe nicht aufheben, wird nichts erteilt", async () => {
    const l = await betrieb("mu1-ruhe-neu", { zwei: true });
    const alt = SCH.ablageSchluessel(l.code);
    await KO.kontoSchreiben(Z.laden(), alt, { ...await KO.kontoLesen(Z.laden(), alt), ohneWiderrufstand: true });
    await Z.B.ruheNachtragen(Z.laden(), l.raum, [{ mandantId: "m1", personId: "p_2" }]);
    const plan = await L.planErmitteln(Z.laden(), wunsch(l.raum));
    expect(plan.ruhtBisher, "die Person ruht").toBe(true);
    const spion = vi.spyOn(Z.B, "ruheAufheben").mockResolvedValue({ ok: false });
    try {
      await expect(L.wiedererteilen(Z.laden(), { wunsch: wunsch(l.raum), bestaetigung: plan.abdruck, kanal: plan.kanaele[0].id,
        zustimmungAm: HEUTE, aktenzeichen: "AZ-mu1-ruhe-neu", betreiber: "pruefung" }))
        .rejects.toThrow("Die Ruhe ließ sich nicht aufheben (Stand geändert). Nichts erteilt.");
    } finally { spion.mockRestore(); }
    expect((await L.vorgangsbuchLesen()).some((x) => x.aktenzeichen === "AZ-mu1-ruhe-neu" && x.schritt === "fertig"), "nicht abgeschlossen").toBe(false);
    expect((await personVon(l.raum)).zugangRuht, "die Ruhe bleibt").toBe(true);
  }, LIMIT);
});

describe("Mutationsprüfung mu1: Ausführung und Entsperren im Einzelnen", () => {
  beforeAll(() => frischeAblage("wiedererteilung-mu1d"), LIMIT);
  const wunsch = (raum, mehr = {}) => ({ raum, mandantId: "m1", personId: "p_2", art: "code", anfrageAm: HEUTE, ...mehr });

  it("Rückrufdatum und Nachweis gehören nur zum Kontaktweg: bei einem anderen Kanal wird nichts erteilt", async () => {
    const l = await betrieb("mu1-rueckruf-kanal", { zwei: true });
    await versehen(l);
    const plan = await L.planErmitteln(Z.laden(), wunsch(l.raum));
    const kanal = plan.kanaele[0].id;
    expect(kanal).toMatch(/^leitung:/);
    await expect(L.wiedererteilen(Z.laden(), { wunsch: wunsch(l.raum), bestaetigung: plan.abdruck, kanal, zustimmungAm: HEUTE,
      aktenzeichen: "AZ-mu1-rueckruf-kanal", betreiber: "pruefung", rueckrufAm: HEUTE, nachweis: "N-1" }))
      .rejects.toThrow(/gehören nur zum Kontaktweg/);
    expect((await L.vorgangsbuchLesen()).some((x) => x.aktenzeichen === "AZ-mu1-rueckruf-kanal"), "nichts vermerkt").toBe(false);
  }, LIMIT);

  it("verfristete, nie benutzte Codes werden bei der Neuerteilung auch ins Widerrufbuch eingetragen", async () => {
    const WB = await import("../server/lib/widerrufbuch.mjs");
    const raum = Z.raum("mu1-verfristet-buch");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "leitung"; });
    const k1 = await Z.kontoAnlegen(adresse("l1-mu1-verfristet-buch"));
    await Z.mitgliedAnlegen(k1.id, raum, "leitung", "p_1");
    await altern(k1, raum);
    const s = SCH.ablageSchluessel("alt-mu1-verfristet-buch-zugang-1846");
    await KO.kontoSchreiben(Z.laden(), s, { name: "p_2", bestand: raum, rolle: "leitung", person: "p_2", betrieb: 0, mandantId: "m1",
      erstanmeldungBis: new Date(Date.now() - 3600000).toISOString() });
    expect(await WB.istWiderrufen(Z.laden(), [s]), "vorher steht er nicht im Buch").toBe(false);
    const { r } = await erteilen({ raum });
    expect(r.ok, r.text).toBe(true);
    expect(await WB.istWiderrufen(Z.laden(), [s]), "nachher steht er im Widerrufbuch").toBe(true);
  }, LIMIT);

  it("Entsperren: lassen sich die Sitzungen des Kontos nicht beenden, oder weicht die Rolle des Datensatzes ab, wird nichts entsperrt", async () => {
    const AA = await import("../server/lib/accountanmeldung.mjs");
    const l = await betrieb("mu1-entsperren-abmelden", { kontoP2: true });
    await sperren(l.raum);
    await aktivieren(l.raum);
    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(true);
    const befehl = ["entsperren", ...entsperrAngaben(l.raum), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-mu1-abmelden", "--bestaetigung", abdruck(v)];
    const spion = vi.spyOn(AA, "ueberallAbmelden").mockResolvedValue({ fehler: "nicht beendet" });
    try {
      const r = await werkzeug(befehl);
      expect(r.ok).toBe(false);
      expect(r.text).toMatch(/Die Sitzungen des Kontos ließen sich nicht beenden\. Nichts entsperrt\./);
    } finally { spion.mockRestore(); }
    expect((await personVon(l.raum)).zugangRuht, "die Ruhe bleibt").toBe(true);

    await personAendern(l.raum, "p_2", (p) => { p.rolle = "planer"; });
    const abweichend = await entsperrVorschau(l.raum);
    expect(abweichend.ok).toBe(false);
    expect(abweichend.text).toMatch(/Rolle des Personendatensatzes weicht von der eines ruhenden Zugangs ab/);
  }, LIMIT);

  it("ein Lauf ohne Widerrufstand: unlesbare Zeit und unbelegte Anlagezeit zählen als eben erst, der Zugang gilt als älter und wird nicht entsperrt", async () => {
    const l = await betrieb("mu1-ohnestand", { zwei: true });
    const protokoll = path.join(process.env.CENTRIC_ZUSTAND, "widerrufstand-protokoll.jsonl");
    const alt = SCH.ablageSchluessel(l.code);
    const mitAngelegt = async (angelegt) => {
      const { angelegt: _alt, ...rest } = await KO.kontoLesen(Z.laden(), alt);
      await KO.kontoSchreiben(Z.laden(), alt, { ...rest, ...(angelegt ? { angelegt } : {}) });
    };
    await sperren(l.raum);
    await aktivieren(l.raum);
    try {
      await mitAngelegt(new Date().toISOString());
      expect((await entsperrVorschau(l.raum)).ok, "ohne Protokoll: entsperrbar").toBe(true);
      /* Gültiger Eintrag, aber unlesbare Zeit: eben erst. */
      await writeFile(protokoll, `${JSON.stringify({ weg: "ohne", zeit: "kein-datum" })}\n`);
      const unlesbar = await entsperrVorschau(l.raum);
      expect(unlesbar.ok, unlesbar.text).toBe(false);
      expect(unlesbar.text).toMatch(/ohne verlässlichen Widerrufstand/);
      /* Gültige Zeit vor der Anlage des Zugangs: er entstand nach dem Lauf, er gilt als neu. */
      await writeFile(protokoll, `${JSON.stringify({ weg: "ohne", zeit: new Date(Date.now() - 3_600_000).toISOString() })}\n`);
      expect((await entsperrVorschau(l.raum)).ok, "Zugang jünger als der Lauf").toBe(true);
      /* Anlage und Lauf zur selben Millisekunde: im Zweifel vor dem Lauf. */
      const gleich = new Date(Date.now() - 1_800_000).toISOString();
      await mitAngelegt(gleich);
      await writeFile(protokoll, `${JSON.stringify({ weg: "ohne", zeit: gleich })}\n`);
      const gleichzeitig = await entsperrVorschau(l.raum);
      expect(gleichzeitig.ok, gleichzeitig.text).toBe(false);
      expect(gleichzeitig.text).toMatch(/ohne verlässlichen Widerrufstand/);
      /* Ohne belegte Anlagezeit: vor dem Lauf angenommen. */
      await mitAngelegt(null);
      const ohneAnlage = await entsperrVorschau(l.raum);
      expect(ohneAnlage.ok, ohneAnlage.text).toBe(false);
      expect(ohneAnlage.text).toMatch(/ohne verlässlichen Widerrufstand/);
    } finally { await rm(protokoll, { force: true }); }
  }, LIMIT);
});

const sha256kurz = (t) => createHash("sha256").update(String(t)).digest("hex").slice(0, 10);

describe("Mutationsprüfung mu1: Entsperren und Konto-Zuordnung, weitere Fälle", () => {
  beforeAll(() => frischeAblage("wiedererteilung-mu1e"), LIMIT);
  it("Entsperren: ein Konto, das nie angenommen wurde (eingeladen), ist kein ruhender Zugang", async () => {
    const l = await betrieb("mu1-eingeladen", { zwei: false, kontoP2: true });
    const alt = SCH.ablageSchluessel(l.code);
    await KO.kontoSchreiben(Z.laden(), alt, { ...await KO.kontoLesen(Z.laden(), alt), gesperrt: true,
      gesperrtAm: new Date().toISOString(), gesperrtDurch: "Leitung" });
    await sperren(l.raum);
    await aktivieren(l.raum);
    const m = await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum);
    await Z.laden().setJSON(Z.A.mitgliedSchluessel(l.k2.id, l.raum), { ...m, status: "eingeladen" });
    const v = await entsperrVorschau(l.raum);
    expect(v.ok, v.text).toBe(false);
    expect(v.text).toMatch(/Es gibt keinen ruhenden Zugang dieser Person/);
    await Z.laden().setJSON(Z.A.mitgliedSchluessel(l.k2.id, l.raum), m);
    expect((await entsperrVorschau(l.raum)).ok, "Gegenprobe: ein aktives Konto ist ruhend und entsperrbar").toBe(true);
  }, LIMIT);

  it("Entsperren: genannt werden nur die offenen Ersteinrichtungscodes des eigenen Betriebs, nicht die eines anderen Betriebs desselben Raums", async () => {
    const l = await betrieb("mu1-ec-betrieb", { zwei: true });
    await sperren(l.raum);
    await aktivieren(l.raum);
    const bis = new Date(Date.now() + 24 * 3_600_000).toISOString();
    const ec = (name, mandantId) => KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(name), { name: "p_2", bestand: l.raum, rolle: "leitung",
      person: "p_2", betrieb: mandantId === "m1" ? 0 : 1, mandantId, ersteinrichtung: { bis, pruefwert: "x".repeat(64) } });
    await ec("MU1E-IGEN-0001", "m1");
    await ec("MU1E-FREM-0002", "m2");
    /* Abgelaufen und im Widerrufbuch: beide zählen nicht als offen. */
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel("MU1E-ABGL-0003"), { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2",
      betrieb: 0, mandantId: "m1", ersteinrichtung: { bis: new Date(Date.now() - 3_600_000).toISOString(), pruefwert: "x".repeat(64) } });
    await ec("MU1E-WIDR-0004", "m1");
    const WB = await import("../server/lib/widerrufbuch.mjs");
    await WB.widerrufen(Z.laden(), [SCH.ablageSchluessel("MU1E-WIDR-0004")], "pruefung");
    const plan = await L.planErmitteln(Z.laden(), { raum: l.raum, mandantId: "m1", personId: "p_2", art: "entsperren", anfrageAm: HEUTE });
    expect(plan.ersteinrichtung, JSON.stringify(plan.ersteinrichtung)).toHaveLength(1);
    expect(plan.ersteinrichtung[0].kennung).toBe(sha256kurz(SCH.ablageSchluessel("MU1E-IGEN-0001")));
  }, LIMIT);

  it("ein neu erteilter Leitungscode bekommt eine Frist für die erste Anmeldung", async () => {
    const l = await betrieb("mu1-erstfrist", { zwei: true });
    await versehen(l);
    const { r } = await erteilen({ raum: l.raum });
    expect(r.ok, r.text).toBe(true);
    const k = await KO.kontoLesen(Z.laden(), SCH.ablageSchluessel(neuerCode(r)));
    expect(typeof k.erstanmeldungBis, JSON.stringify(k)).toBe("string");
    expect(Date.parse(k.erstanmeldungBis), "in der Zukunft").toBeGreaterThan(Date.now());
    expect(k.faktorPflicht).toBe(true);
  }, LIMIT);

  it("ruhende Zugänge aus der Zeit vor einem Lauf ohne Widerrufstand, die sich im Umfang widersprechen, belegen nichts: es wird nichts erteilt", async () => {
    const l = await betrieb("mu1-umfang-konflikt", { zwei: true });
    const alt = SCH.ablageSchluessel(l.code);
    await KO.kontoSchreiben(Z.laden(), alt, { ...await KO.kontoLesen(Z.laden(), alt), ohneWiderrufstand: true });
    const zweit = SCH.ablageSchluessel("mu1-umfang-zweit-zugang-1846");
    const zweiter = (einheit) => KO.kontoSchreiben(Z.laden(), zweit, { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2", betrieb: 0,
      mandantId: "m1", ohneWiderrufstand: true, ...(einheit ? { einheit } : {}) });
    await Z.B.ruheNachtragen(Z.laden(), l.raum, [{ mandantId: "m1", personId: "p_2" }]);
    await zweiter(null);
    expect((await L.planErmitteln(Z.laden(), { raum: l.raum, mandantId: "m1", personId: "p_2", art: "code", anfrageAm: HEUTE })).ruhtBisher,
      "Gegenprobe: gleicher Umfang belegt den Umfang").toBe(true);
    await zweiter("einheit-x");
    await expect(L.planErmitteln(Z.laden(), { raum: l.raum, mandantId: "m1", personId: "p_2", art: "code", anfrageAm: HEUTE }))
      .rejects.toThrow(/widersprechen sich; der Umfang ist nicht eindeutig/);
  }, LIMIT);

  it("Konto mit Faktor: lässt sich die Pflicht nicht ins Konto-Widerrufbuch schreiben oder der neue Faktor nicht anlegen, wird nichts zugeordnet", async () => {
    const KF = await import("../server/lib/kontofaktor.mjs");
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const l = await betrieb("mu1-faktor-fehler", { kontoP2: true });
    const b = await KF.kontoFaktorBeginnen(Z.laden(), l.k2.id);
    expect((await KF.kontoFaktorBestaetigen(Z.laden(), l.k2.id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()))).ok).toBe(true);
    await versehen(l);
    const w = { raum: l.raum, art: "konto", email: l.k2.email };
    const v = await vorschau(w);
    expect(v.ok, v.text).toBe(true);
    const befehl = (az) => ["ausfuehren", ...angaben(w), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", az, "--bestaetigung", abdruck(v)];
    const eins = [vi.spyOn(KB, "kontoFaktorPflichtImBuch").mockResolvedValue(false),
      vi.spyOn(KB, "kontoFaktorPflichtVermerken").mockResolvedValue({ geschrieben: false })];
    try {
      const r = await werkzeug(befehl("AZ-mu1-pflicht"));
      expect(r.ok, r.text).toBe(false);
      expect(r.text).toMatch(/Die Faktorpflicht ließ sich nicht ins Konto-Widerrufbuch schreiben\./);
    } finally { for (const x of eins) x.mockRestore(); }
    const zwei = vi.spyOn(KF, "kontoFaktorUebergeben").mockResolvedValue({ ok: false, grund: "mu1-test" });
    try {
      const r = await werkzeug(befehl("AZ-mu1-faktor"));
      expect(r.ok, r.text).toBe(false);
      expect(r.text).toMatch(/Kein neuer zweiter Faktor \(mu1-test\)\./);
    } finally { zwei.mockRestore(); }
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.k2.id, l.raum)).status, "nichts zugeordnet").toBe("entzogen");
  }, LIMIT);

  it("ein Kontakt wird nur mit einer Fundstelle in der gültigen Form vermerkt, nicht mit Namen oder Leerem", async () => {
    const l = await betrieb("mu1-kontakt-form", { zwei: false });
    const vorher = (await L.vorgangsbuchLesen()).length;
    for (const bezug of ["Max Mustermann", "Frau Müller, 0171 1234567", "", undefined, null, "x".repeat(300)]) {
      await expect(L.kontaktHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", bezug, betreiber: "pruefung" }), String(bezug))
        .rejects.toThrow(/--bezug fehlt oder hat eine ungültige Form/);
    }
    expect((await L.vorgangsbuchLesen()).length, "nichts vermerkt").toBe(vorher);
    expect((await L.kontaktHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m1", bezug: "V-2024/77", betreiber: "pruefung" })).id)
      .toMatch(/^kontakt:K-/);
  }, LIMIT);

  it("ein Kontakt lässt sich nur für seinen eigenen Betrieb widerrufen", async () => {
    const l = await betrieb("mu1-kontakt-widerruf", { zwei: false });
    const g = await raumStand(l.raum);
    const neu = kopie(g.bestand);
    neu.mandanten.push({ ...kopie(neu.mandanten[0]), id: "m2", name: "Zweiter Betrieb" });
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, neu, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    const { id } = await L.kontaktHinterlegen(Z.laden(), { raum: l.raum, mandantId: "m2", bezug: "V-2024/66", betreiber: "pruefung" });
    await expect(L.kontaktWiderrufen({ raum: l.raum, mandantId: "m1", kontakt: id, betreiber: "pruefung" }), "anderer Betrieb")
      .rejects.toThrow("Diesen Kontakt gibt es für diesen Betrieb nicht.");
    await expect(L.kontaktWiderrufen({ raum: l.raum, mandantId: "m2", kontakt: id, betreiber: "pruefung" }), "eigener Betrieb").resolves.toBeUndefined();
  }, LIMIT);

  it("Konto-Zuordnung ohne Faktor: trägt der Personendatensatz nicht die frühere Rolle, wäre der Ersteinrichtungscode nicht möglich", async () => {
    const l = await betrieb("mu1-ec-rolle", { kontoP2: true });
    await versehen(l);
    const neu = await kontoAlt("mu1-ec-rolle-neu");
    await personAendern(l.raum, "p_2", (p) => { p.rolle = "planer"; });
    const v = await vorschau({ raum: l.raum, art: "konto", email: neu.email });
    expect(v.ok, v.text).toBe(false);
    expect(v.text).toMatch(/trägt nicht die frühere Rolle; der Ersteinrichtungscode wäre nicht möglich/);
  }, LIMIT);

  it("Konto-Zuordnung: lassen sich die Sitzungen des Kontos nicht beenden, wird nichts zugeordnet", async () => {
    const AA = await import("../server/lib/accountanmeldung.mjs");
    const l = await betrieb("mu1-konto-abmelden", { kontoP2: true });
    await versehen(l);
    const neu = await kontoAlt("mu1-neu");
    const w = { raum: l.raum, art: "konto", email: neu.email };
    const v = await vorschau(w);
    expect(v.ok, v.text).toBe(true);
    const befehl = ["ausfuehren", ...angaben(w), "--kanal", kanaele(v)[0], "--zustimmung-am", HEUTE,
      "--aktenzeichen", "AZ-mu1-konto-abmelden", "--bestaetigung", abdruck(v)];
    const spion = vi.spyOn(AA, "ueberallAbmelden").mockResolvedValue({ fehler: "nicht beendet" });
    try {
      const r = await werkzeug(befehl);
      expect(r.ok, r.text).toBe(false);
      expect(r.text).toMatch(/Die Sitzungen des Kontos ließen sich nicht beenden\./);
    } finally { spion.mockRestore(); }
    expect((await L.vorgangsbuchLesen()).some((x) => x.aktenzeichen === "AZ-mu1-konto-abmelden" && x.schritt === "fertig"), "nicht abgeschlossen").toBe(false);
  }, LIMIT);

  it("W18-05: Konto-Zuordnung widerruft eigene epochenlose Kalender-Feeds nach der Epochenerhöhung", async () => {
    const l = await betrieb("w1805-feed-revoke", { kontoP2: true });
    await versehen(l);
    const index = `feedperson:${l.raum}:m1:p_2`;
    await Z.laden().setJSON(index, { hash: "h-w1805-regrant" });
    await Z.laden().setJSON("feed:h-w1805-regrant", { bestand: l.raum, mandantId: "m1", personId: "p_2", herkunft: { art: "account", accountId: l.k2.id } });
    await Z.laden().setJSON("feeddaten:h-w1805-regrant", { ics: "BEGIN:VCALENDAR" });
    const { r } = await erteilen({ raum: l.raum, art: "konto", email: l.k2.email }, { aktenzeichen: "AZ-w1805-feed" });
    expect(r.ok, r.text).toBe(true);
    expect(await Z.laden().get("feed:h-w1805-regrant", { type: "json" })).toBeNull();
    expect(await Z.laden().get("feeddaten:h-w1805-regrant", { type: "json" })).toBeNull();
    expect(await Z.laden().get(index, { type: "json" })).toBeNull();
  }, LIMIT);
});
