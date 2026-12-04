/* W59 — Betreiberentscheidung 04.12.2026 11:00 Nr. 1 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1100.md):
   In Betrieben mit genau einer aktiven Leitung wird die Vergabe des Einzelrechts „Lohnfreigabe“ (auch an eine andere Person
   oder nach einem Entzug) erst wirksam, wenn der BETREIBER sie freigibt — mit frischem zweitem Faktor (bestehender
   Betreiberweg, Code in derselben Anfrage) und einem vermerkten, unabhängigen Nachweis der Personenidentität. Der Entzug
   wirkt sofort. Die bestehenden Prüfungen (Bindung, Faktor 30 Tage, Personenstempel, Widerrufbuch, keine Selbstfreigabe,
   keine Mehrfachidentität) bleiben zusätzlich. Gewöhnliche Lohnexporte und Freigaben sind nicht betroffen.
   Dunkel: CENTRIC_LOHN_FREIGABE_PERSON (der ganze Einzelrechtsweg). Echter Serverweg, Wegwerfablage, erfundene Daten. */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const SCHALTER = ["CENTRIC_LOHN_ZWEITE_FREIGABE", "CENTRIC_LOHN_STORNO", "CENTRIC_LOHN_FOLGEMONATE", "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_LOHN_AUSNAHME_GESETZLICH", "CENTRIC_LOHN_FREIGABE_PERSON"];
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, FL, S, LP, LSt, K, ZF, BZ, AC;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w59-lohnrecht-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w59-lohnrecht-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
  S = await import("../server/lib/schalter.mjs");
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  LSt = await import("../server/lib/lohn-standard.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AC = await import("../server/lib/accounts.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; vi.setSystemTime(new Date(JETZT)); });

const M1 = "2027-02", M2 = "2027-03";
const ROLLEN = { l1: "leitung", p1: "planer", p2: "planer", a1: "mitarbeiter", a2: "mitarbeiter" };
const TAGE = { "2027-02": ["01", "02", "03", "04", "06"], "2027-03": ["01", "02", "03", "04", "06"] };
/** Ein Betrieb mit genau einer Leitung (l1), zwei Planungen (p1, p2) und zwei Beschäftigten. */
function betrieb({ standard = null, mitP1 = false, rollen = ROLLEN, extra = {} } = {}) {
  const m = A.leererMandant("Lohn S7 Person (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  const ohneVorgabe = { mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], ...ohneVorgabe, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11,
    ...(standard ? { lohnFreigabeStandard: { ab: standard, eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } } : {}) };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(rollen).map((id, i) => ({ ...A.zugangsPerson(rollen[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: rollen[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01",
    /* Nacharbeit 2: Serverstempel der Anlage (ohne Stempel gilt eine Person als „jung“); die Personen bestehen seit 2020. */
    angelegtAm: "2020-01-01T00:00:00.000Z" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const id of mitP1 ? ["a1", "a2", "p1"] : ["a1", "a2"]) for (const [mon, tage] of Object.entries(TAGE)) for (const t of tage) {
    m.abweichungen[`${id}|${mon}-${t}`] = "F";
    m.erfassung[`${id}|${mon}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  return { ...m, ...extra };
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.59.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad.startsWith("/api/") ? pfad : `/api/${pfad}`}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
/** W52-Review: ein persönlicher Zugangscode der Person (Konto in der Ablage) mit aktivem zweitem Faktor — `alterTage`:
    wie lange der Zugang besteht, `geheimnis`: das TOTP-Geheimnis (erfunden). Gibt den Speicherschlüssel des Codes zurück. */
const zugangAnlegen = async (id, raum, { alterTage = 60, faktorTage = alterTage, geheimnis = `geheim-${raum}-${id}`, faktor = true, rolle } = {}) => {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: rolle || ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `V ${id.toUpperCase()}`, angelegt: new Date(Date.now() - alterTage * 86400000).toISOString() });
  if (faktor) {
    const fid = BZ.rollenZweifaktorId(schluessel);
    await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(geheimnis), fid), generation: 1,
      aktiviert: new Date(Date.now() - faktorTage * 86400000).toISOString() });
  }
  return schluessel;
};
/** Sitzung einer Person; `zf`: mit bestandenem zweitem Faktor (personengebunden); `zugang`: Angaben für zugangAnlegen,
    ein Speicherschlüssel (vorhandener Code) oder `false` (ohne Zugangscode). */
const token = async (id, raum, { zf = true, rolle, zugang = {} } = {}) => {
  const konto = zugang === false ? null : (typeof zugang === "string" ? zugang : await zugangAnlegen(id, raum, { rolle, ...zugang }));
  return (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: rolle || ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    einheit: null, ...(konto ? { konto } : {}), ...(zf ? { zweifaktor: true } : {}) }, 24 * 3600 * 1000)).token;
};
/** Das Einzelrecht direkt im Bestand, vergeben vor `tage` Tagen (nach Karenz und Mindestalter wirksam; der Vergabeweg selbst
    ist eigens geprüft). */
const vergeben = async (raum, id, tage = 20) => {
  const m = await mandant(raum);
  const LB = await import("../server/lib/lohnfreigabe-zugang.mjs");
  await LB.widerrufbuchLaden();
  await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === id
    ? { ...p, lohnfreigabe: { am: new Date(Date.now() - tage * 86400000).toISOString(), von: "l1", rolle: p.rolle,
      kennung: `lf-${randomBytes(12).toString("hex")}`, buch: LB.buchStand().generation } } : p)) });
};
const betreiber = async (raum, { zf = true } = {}) => (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null,
  betrieb: 0, mandantId: null, einheit: null, ...(zf ? { zweifaktor: true } : {}) }, 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const schreiben = async (raum, m) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const GRUND = "Berichtigung nach Betriebsprüfung der Rentenversicherung, Bescheid vom 01.04.2027";
const post = (t, monat, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat, ...rumpf } });
const recht = (t, personId, erteilen = true) => anfrage("/api/lohnfreigabe-recht", { token: t, rumpf: { personId, erteilen } });
const sicht = async (t) => (await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0];
const stand = async (t, monat) => FL.lohnexportStand(await sicht(t), monat);
const person = async (raum, id) => (await mandant(raum)).personen.find((p) => p.id === id);
/** Einzelrecht an und Standard ab M1 (Betrieb eingeführt). */
const an = () => { process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true"; process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1; };
/** Den Ist-Stand einer Person an einem Samstag ändern (PUT durch die Person mit dem Token). */
const istAendern = async (t, tag = "a1|2027-02-06") => {
  const g = await anfrage("bestand", { methode: "GET", token: t });
  const b = JSON.parse(JSON.stringify(g.bestand));
  delete b.mandanten[0].abweichungen[tag];
  delete b.mandanten[0].erfassung[tag];
  const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
  expect(put.status, put.roh).toBe(200);
};

const zweiLeitungen = (m) => ({ ...m, personen: [...m.personen,
  { ...m.personen.find((p) => p.id === "l1"), id: "l2", nachname: "L2", personalnummer: "P8" }] });
/* W62 (Nacharbeit nach Opus-Review): „rueckruf“ über eine Nummer der Leitung ist kein unabhängiger Nachweis mehr — der Nachweis
   nennt den Eigenkontakt der Person aus der Freigabeansicht (kontakt: kw-…). NACHWEIS ohne Referenz ist nur noch die Grundform. */
/* W65 (Opus-Review W62, 1 b): zusätzlich zur Kontoadresse ist der Ausweisnachweis Pflicht (ohne Nummer, ohne Adresse). */
const NACHWEIS = { art: "kontoadresse", bezug: "Rückfrage 10.04. an die bestätigte Kontoadresse der Person",
  ausweis: { art: "ausweis", bezug: "Personalausweis am 10.04. im Videogespräch vorgezeigt" } };
/** Form gültig, aber zu keinem Kontakt passend (für Wege, die vor dem Abgleich enden). */
const NACHWEIS_FORM = { ...NACHWEIS, kontakt: `kw-${"e".repeat(24)}` };

/** Betreiber mit eigenem Code und (wahlweise) eingerichtetem zweitem Faktor; Token und eine Funktion für frische Codes. */
const betreiberMitFaktor = async (raum, { faktor = true } = {}) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  let code = () => "000000";
  if (faktor) {
    const id = BZ.betreiberZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    let ms = Date.now();
    expect((await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms)).ok ?? true).toBeTruthy();
    /* je Aufruf ein neuer Zeitschritt (ein Code gilt nur einmal) */
    code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  }
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const freigabe = (t, rumpf) => anfrage("/api/lohnfreigabe-betreiberfreigabe", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
/** W62: eigenes Konto der Person mit bestätigter Adresse; die Freigabeansicht (frischer Code) liefert die Referenz. */
const eigenkontakt = async (raum, personId, t, code, kennung) => {
  /* W65 (1 c): Konto und Adressbestätigung mindestens 30 Tage alt — das Konto entsteht 60 Tage vor der Freigabe. */
  const vor = Date.now();
  vi.setSystemTime(new Date(vor - 60 * 86400000));
  const a = await AC.accountAnlegen(laden(), { email: `${personId}-${raum}@example.org`, status: "aktiv", emailVerifiziertAm: "2027-01-01T00:00:00.000Z" });
  vi.setSystemTime(new Date(vor));
  expect(a.ok).toBe(true);
  expect((await AC.mitgliedschaftAnlegen(laden(), { accountId: a.account.id, raum, betrieb: 0, mandantId: "m1", person: personId, rolle: ROLLEN[personId], status: "aktiv" })).ok).toBe(true);
  const v = await anfrage("/api/lohnfreigabe-freigabeansicht", { token: t, rumpf: { mandantId: "m1", kennung, zweifaktor: code() } });
  expect(v.status, v.roh).toBe(200);
  return { ...NACHWEIS, kontakt: v.kontakte[0].kontakt };
};
/** Ein Betrieb mit genau einer Leitung, p1 mit 60 Tage altem Zugang; l1 erteilt das Recht — es wartet. */
const wartendeVergabe = async (raum) => {
  await schreiben(raum, betrieb({ standard: M1 }));
  const tL1 = await token("l1", raum);
  await zugangAnlegen("p1", raum);
  const r = await recht(tL1, "p1");
  expect(r.status, r.roh).toBe(200);
  return { tL1, r };
};
const spurText = async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const aus = [];
  const geh = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await geh(p); else if (p.includes("centric-spur")) aus.push(await readFile(p, "utf8").catch(() => ""));
    }
  };
  await geh(wurzel);
  return aus.join("\n");
};

describe("W59 Nr. 1: Vergabe bei genau einer Leitung wartet auf die Betreiberfreigabe", { timeout: 240000 }, () => {
  it("eine Leitung: Vergabe 200, „wartet auf Betreiberfreigabe“, wirkt nicht (auch nicht nach 14 Tagen)", async () => {
    an();
    const raum = "w59-wartet";
    const { r } = await wartendeVergabe(raum);
    expect(r.ereignis.betreiberFreigabe).toBe("ausstehend");
    expect(r.ereignis.kennung).toMatch(/^lf-[0-9a-f]{24}$/);
    expect(r.hinweis).toBe("Wartet auf Betreiberfreigabe.");
    const m = await mandant(raum);
    const p1 = m.personen.find((p) => p.id === "p1");
    expect(p1.lohnfreigabe.betreiberFreigabe).toEqual({ status: "ausstehend", seit: new Date(JETZT).toISOString() });
    /* W62: nach 30 Tagen ohne Freigabe verfallen (vorher hier 2027-06-30 „wartet“) */
    for (const tag of ["2027-04-10", "2027-04-24", "2027-05-09"]) expect(LP.einzelrechtStand(m, "p1", tag), tag).toBe("wartet");
    expect(LP.einzelrechtStand(m, "p1", "2027-05-10")).toBe("verfallen");
    const { freigabeBerechtigte } = await import("../server/lib/rechte.mjs");
    expect(freigabeBerechtigte(m, "2027-06-30")).toEqual(["l1"]);
    /* Die Leitung (und die Person) sehen „wartet auf Betreiberfreigabe“ (Mitteilung nur in der App). */
    const n = m.nachrichten.filter((x) => x.art === "lohnfreigabeRecht");
    expect(n.map((x) => x.personId).sort()).toEqual(["l1", "p1"]);
    for (const x of n) expect(x.text).toContain("wartet auf Betreiberfreigabe");
    /* Spur für die Betreiberlage: Vorgang, Betrieb und die zufällige Kennung — keine Personenkennung. */
    const spur = await spurText();
    expect(spur).toContain(`wartet auf Betreiberfreigabe ${r.ereignis.kennung}`);
    expect(spur).not.toMatch(/Lohnfreigaberecht[^"]*\bp1\b/);
  });

  it("zwei aktive Leitungen: keine Betreiberfreigabe nötig (Karenz wie bisher)", async () => {
    an();
    const raum = "w59-zwei";
    await schreiben(raum, zweiLeitungen(betrieb({ standard: M1 })));
    const tL1 = await token("l1", raum);
    await zugangAnlegen("p1", raum);
    const r = await recht(tL1, "p1");
    expect(r.status, r.roh).toBe(200);
    expect(r.ereignis.betreiberFreigabe).toBeUndefined();
    const m = await mandant(raum);
    expect(m.personen.find((p) => p.id === "p1").lohnfreigabe.betreiberFreigabe).toBeUndefined();
    expect(LP.einzelrechtStand(m, "p1", "2027-04-24")).toBe("ok");
  });

  it("Betreiberfreigabe: frischer Code, vermerkter Nachweis — erst dann wirksam, Karenz ab der Freigabe", async () => {
    an();
    const raum = "w59-frei";
    const { r } = await wartendeVergabe(raum);
    const { t, code } = await betreiberMitFaktor(raum);
    const kennung = r.ereignis.kennung;
    const nachweis1 = await eigenkontakt(raum, "p1", t, code, kennung);
    /* ohne frischen Code: 401; ohne Nachweis, ohne Bezug, mit fremder Art oder Zusatzfeld: 422 */
    expect((await freigabe(t, { kennung, entscheidung: "freigeben", nachweis: nachweis1 })).status).toBe(401);
    for (const nachweis of [undefined, { art: "rueckruf" }, { art: "rueckruf", bezug: "ok" }, { art: "selbstauskunft", bezug: NACHWEIS.bezug },
      { ...nachweis1, extra: 1 }, { art: "rueckruf", bezug: NACHWEIS.bezug, kontakt: nachweis1.kontakt }]) {
      const a = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), ...(nachweis ? { nachweis } : {}) });
      expect(a.status, JSON.stringify(nachweis)).toBe(422);
      expect(a.code).toBe("EINZELRECHT_NACHWEIS");
    }
    expect(LP.einzelrechtStand(await mandant(raum), "p1", "2027-05-09")).toBe("wartet");
    const ok = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: nachweis1 });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok).toMatchObject({ ok: true, aktion: "betreiberfreigabe", kennung });
    expect(ok.roh).not.toMatch(/"p1"/);                       // Antwort ohne Personenkennung (als JSON-Wert; kein Zufallskollisionsrisiko)
    const m = await mandant(raum);
    const bf = m.personen.find((p) => p.id === "p1").lohnfreigabe.betreiberFreigabe;
    expect(bf).toMatchObject({ status: "freigegeben", nachweis: nachweis1 });
    const freiAm = bf.am.slice(0, 10);
    expect(LP.einzelrechtStand(m, "p1", freiAm)).toBe("karenz");
    const tag14 = new Date(Date.parse(`${freiAm}T00:00:00Z`) + 14 * 86400000).toISOString().slice(0, 10);
    expect(LP.einzelrechtStand(m, "p1", tag14)).toBe("ok");
    expect(m.lohnfreigabeVerlauf.map((x) => x.aktion)).toEqual(["erteilt", "betreiberfreigabe"]);
    /* ein zweites Mal: 409 */
    expect((await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: nachweis1 })).status).toBe(409);
    /* Spur: Vorgang, Betrieb, Kennung, Art des Nachweises — kein Bezugstext, keine Personenkennung */
    const spur = await spurText();
    expect(spur).toContain(`Lohnfreigaberecht betreiberfreigabe · Betrieb m1 · ${kennung} · Nachweis kontoadresse`);
    expect(spur).not.toContain(NACHWEIS.bezug);
  });

  it("nur der Betreiber mit eingerichtetem Faktor; Leitung, Planung, Betreiber ohne Faktor: abgewiesen", async () => {
    an();
    const raum = "w59-wer";
    const { tL1, r } = await wartendeVergabe(raum);
    const rumpf = { kennung: r.ereignis.kennung, entscheidung: "freigeben", zweifaktor: "123456", nachweis: NACHWEIS_FORM };
    expect((await freigabe(tL1, rumpf)).status).toBe(403);                     // keine Selbstfreigabe durch die Leitung
    expect((await freigabe(await token("p1", raum), rumpf)).status).toBe(403);
    expect((await freigabe(await betreiber(raum, { zf: false }), rumpf)).status).toBe(403);
    const ohne = await betreiberMitFaktor(raum, { faktor: false });
    expect((await freigabe(ohne.t, rumpf)).status).toBe(403);
    expect(LP.einzelrechtStand(await mandant(raum), "p1", "2027-05-09")).toBe("wartet");
  });

  it("Ablehnung wirkt wie ein Entzug; Wiedervergabe wartet erneut; Entzug eines wartenden Rechts sofort", async () => {
    an();
    const raum = "w59-ab";
    const { tL1, r } = await wartendeVergabe(raum);
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await freigabe(t, { kennung: r.ereignis.kennung, entscheidung: "ablehnen", zweifaktor: code() });
    expect(a.status, a.roh).toBe(200);
    let m = await mandant(raum);
    expect(m.personen.find((p) => p.id === "p1").lohnfreigabe).toBeUndefined();
    expect(LP.einzelrechtStand(m, "p1", "2027-06-30")).toBe("fehlt");
    const neu = await recht(tL1, "p1");
    expect(neu.status).toBe(200);
    expect(neu.ereignis.betreiberFreigabe).toBe("ausstehend");
    expect(neu.ereignis.kennung).not.toBe(r.ereignis.kennung);
    expect((await freigabe(t, { kennung: r.ereignis.kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: NACHWEIS_FORM })).status).toBe(404);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    m = await mandant(raum);
    expect(LP.einzelrechtStand(m, "p1", "2027-06-30")).toBe("fehlt");
    expect((await freigabe(t, { kennung: neu.ereignis.kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: NACHWEIS_FORM })).status).toBe(404);
  });

  it("Freigabe prüft Zugang und Faktor (30 Tage) erneut; Personenwechsel braucht eine eigene Freigabe", async () => {
    an();
    const raum = "w59-zugang";
    const { tL1, r } = await wartendeVergabe(raum);
    const { t, code } = await betreiberMitFaktor(raum);
    const n1 = await eigenkontakt(raum, "p1", t, code, r.ereignis.kennung);
    expect((await freigabe(t, { kennung: r.ereignis.kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: n1 })).status).toBe(200);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    await zugangAnlegen("p2", raum);
    const r2 = await recht(tL1, "p2");
    expect(r2.ereignis.betreiberFreigabe).toBe("ausstehend");
    expect(LP.einzelrechtStand(await mandant(raum), "p2", "2027-05-09")).toBe("wartet");
    const n2 = await eigenkontakt(raum, "p2", t, code, r2.ereignis.kennung);
    /* Der Zugang von p2 wird nachträglich gesperrt (keiner mehr mit 30 Tagen): die Freigabe scheitert. */
    const konten = await K.alleKonten(laden());
    for (const [k, v] of Object.entries(konten)) if (v && v.bestand === raum && v.person === "p2") await K.kontoSchreiben(laden(), k, { ...v, gesperrt: true });
    const a = await freigabe(t, { kennung: r2.ereignis.kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: n2 });
    expect(a.status, a.roh).toBe(409);
    expect(a.code).toBe("EINZELRECHT_ZUGANG");
  });

  it("PUT kann die Betreiberfreigabe nicht setzen (Serverfeld)", async () => {
    an();
    const raum = "w59-put";
    const { tL1 } = await wartendeVergabe(raum);
    const vorher = (await person(raum, "p1")).lohnfreigabe;
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "p1"
      ? { ...p, lohnfreigabe: { ...vorher, betreiberFreigabe: { status: "freigegeben", am: "2027-01-01T00:00:00.000Z", nachweis: NACHWEIS } } } : p));
    const put = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    expect((await person(raum, "p1")).lohnfreigabe).toEqual(vorher);
  });

  it("Schalter aus: die Route gibt es nicht (404)", async () => {
    const raum = "w59-aus";
    await schreiben(raum, betrieb({ standard: M1 }));
    const { t } = await betreiberMitFaktor(raum);
    expect((await freigabe(t, { kennung: `lf-${"0".repeat(24)}`, entscheidung: "ablehnen" })).status).toBe(404);
    expect(S.lohnfreigabePersonAn()).toBe(false);
  });

  it("rein: unbekannte Kennung 404, falsche Angaben 400, Stand in unbekannter Form gilt als „fehlt“", async () => {
    const V = await import("../server/lib/lohnfreigabe-vergabe.mjs");
    const m = betrieb();
    expect(V.betreiberFreigabeEntscheiden(m, { kennung: `lf-${"a".repeat(24)}`, entscheidung: "ablehnen" }, new Date(), "2027-04-10").status).toBe(404);
    expect(V.betreiberFreigabeEntscheiden(m, { kennung: "p1", entscheidung: "ablehnen" }, new Date(), "2027-04-10").status).toBe(400);
    expect(V.betreiberFreigabeEntscheiden(m, { kennung: `lf-${"a".repeat(24)}`, entscheidung: "ja" }, new Date(), "2027-04-10").status).toBe(400);
    const LB = await import("../server/lib/lohnfreigabe-zugang.mjs");
    await LB.widerrufbuchLaden();
    const mit = (bf) => ({ ...m, personen: m.personen.map((p) => (p.id === "p1" ? { ...p, lohnfreigabe: { am: "2027-01-01T00:00:00.000Z", von: "l1",
      rolle: "planer", kennung: `lf-${"b".repeat(24)}`, buch: LB.buchStand().generation, betreiberFreigabe: bf } } : p)) });
    expect(LP.einzelrechtStand(mit({ status: "ausstehend", seit: "2027-06-20T00:00:00.000Z" }), "p1", "2027-06-30")).toBe("wartet");   // W62: mit „seit“, < 30 Tage
    expect(LP.einzelrechtStand(mit({ status: "irgendwas" }), "p1", "2027-06-30")).toBe("fehlt");
    expect(LP.einzelrechtStand(mit(null), "p1", "2027-06-30")).toBe("fehlt");
    expect(LP.einzelrechtStand(mit({ status: "freigegeben", am: "2027-03-01T00:00:00.000Z" }), "p1", "2027-03-14")).toBe("karenz");
    expect(LP.einzelrechtStand(mit({ status: "freigegeben", am: "2027-03-01T00:00:00.000Z" }), "p1", "2027-03-15")).toBe("ok");
  });
});
