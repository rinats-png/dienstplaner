/* ==========================================================================
   W62 — Nacharbeit zu W59 und W61 nach dem Opus-Review (Koordinator 04.12.2026):
   1. MITTEL: Identitätsnachweis an die Person gebunden — der Betreiber sieht im Freigabeweg (und nur dort, nach frischem
      zweitem Faktor) Namen und einen Kontaktweg, den die Person SELBST bestätigt hat (bestätigte Kontoadresse ihres eigenen
      Kontos, Muster W53 vertragsKanal); die Freigabe referenziert ihn, der Server gleicht ab; ohne Eigenkontakt keine
      Freigabe. Lage und Spur ohne Personenkennung.
   2. MITTEL: Tarifwechsel per Betreiber-PUT nur unter der aktuellen Preisversion (422 PREISVERSION_NICHT_AKTUELL).
   3. NIEDRIG: TOTP erst nach der Rumpfprüfung verbrauchen; wartende Vergaben verfallen nach 30 Tagen (Hinweis an die Leitung).
   4. NIEDRIG: B3-2 zeigt bei Altcodes (ungesalzenes SHA-256) keine Hash-Ziffern, nur „älterer Code“.
   Echte Handler, Wegwerfablage, synthetische Daten (erfundene Namen und Adressen unter example.org).
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/migration.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const SCHALTER = ["CENTRIC_LOHN_FREIGABE_STANDARD_AB", "CENTRIC_LOHN_FREIGABE_PERSON"];
const EIGEN = "Person muss zuerst einen eigenen bestätigten Kontakt hinterlegen.";
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, LP, K, ZF, BZ, AC, V;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w62-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w62-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w62-nur-zum-pruefen-0123456789";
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
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AC = await import("../server/lib/accounts.mjs");
  V = await import("../server/lib/lohnfreigabe-vergabe.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; vi.setSystemTime(new Date(JETZT)); });

const ROLLEN = { l1: "leitung", p1: "planer", p2: "planer", a1: "mitarbeiter" };
function betrieb() {
  const m = A.leererMandant("W62 Lohnrecht (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  m.id = "m1";
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "Vera", nachname: `Muster-${id.toUpperCase()}`,
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    wochenstunden: 39, geburtstag: "1985-01-01", angelegtAm: "2020-01-01T00:00:00.000Z" }));
  m.einstellungen = { ...m.einstellungen, lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } };
  m.nachrichten = [];
  return m;
}
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.62.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const zugangAnlegen = async (id, raum, { alterTage = 60 } = {}) => {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `V ${id.toUpperCase()}`, angelegt: new Date(Date.now() - alterTage * 86400000).toISOString() });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid), generation: 1,
    aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString() });
  return schluessel;
};
const token = async (id, raum) => {
  const konto = await zugangAnlegen(id, raum);
  return (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    einheit: null, konto, zweifaktor: true }, 24 * 3600 * 1000)).token;
};
/** Ein Konto (Login mit E-Mail) mit aktiver Mitgliedschaft der Person im Betrieb; `bestaetigt`: Adresse über das Konto bestätigt. */
const kontoMitAdresse = async (raum, person, email, { bestaetigt = true, rolle = ROLLEN[person] } = {}) => {
  /* W65 (1 c): Konto und Adressbestätigung der Zielperson müssen mindestens 30 Tage alt sein — das Konto entsteht deshalb
     60 Tage vor JETZT (die Bestätigung 2027-01-01 war schon alt genug). */
  vi.setSystemTime(new Date(Date.parse(JETZT) - 60 * 86400000));
  const a = await AC.accountAnlegen(laden(), { email, status: "aktiv", emailVerifiziertAm: bestaetigt ? "2027-01-01T00:00:00.000Z" : null });
  vi.setSystemTime(new Date(JETZT));
  expect(a.ok, JSON.stringify(a)).toBe(true);
  const mg = await AC.mitgliedschaftAnlegen(laden(), { accountId: a.account.id, raum, betrieb: 0, mandantId: "m1", person, rolle, status: "aktiv" });
  expect(mg.ok, JSON.stringify(mg)).toBe(true);
  return a.account.id;
};
const betreiberMitFaktor = async (raum) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  /** derselbe Code noch einmal (ohne neuen Zeitschritt) */
  const nochmal = () => ZF.hotp(geheim, ZF.schrittZu(ms));
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code, nochmal };
};
const an = () => { process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true"; process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02"; };
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const schreiben = async (raum, m) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
/** Betrieb mit genau einer Leitung; l1 erteilt p1 das Recht — es wartet auf den Betreiber. */
const wartendeVergabe = async (raum) => {
  await schreiben(raum, betrieb());
  const tL1 = await token("l1", raum);
  await zugangAnlegen("p1", raum);
  const r = await anfrage("/api/lohnfreigabe-recht", { token: tL1, rumpf: { personId: "p1", erteilen: true } });
  expect(r.status, r.roh).toBe(200);
  expect(r.ereignis.betreiberFreigabe).toBe("ausstehend");
  return { tL1, kennung: r.ereignis.kennung };
};
const ansicht = (t, rumpf) => anfrage("/api/lohnfreigabe-freigabeansicht", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
const freigabe = (t, rumpf) => anfrage("/api/lohnfreigabe-betreiberfreigabe", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
const BEZUG = "Rückfrage 10.04. an die bestätigte Kontoadresse der Person, Antwort aus ihrem Konto";
/* W65 (1 b): zusätzlich zur Kontoadresse ist der Ausweisnachweis Pflicht. */
const AUSWEIS = { art: "ausweis", bezug: "Personalausweis am 10.04. im Videogespräch vorgezeigt, Lichtbild und Name passen" };
const spurText = async () => {
  const { readdir } = await import("node:fs/promises");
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

describe("W62 Nr. 1: Identitätsnachweis an die Person gebunden (eigener bestätigter Kontakt)", { timeout: 240000 }, () => {
  it("Freigabeansicht nach frischem Code: Name der Zielperson und ihr selbst bestätigter Kontakt — sonst nichts", async () => {
    an();
    const raum = "w62-ansicht";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-eigen@example.org");
    await kontoMitAdresse(raum, "p1", "p1-offen@example.org", { bestaetigt: false });   // nicht bestätigt: kein Kontakt
    const { t, code } = await betreiberMitFaktor(raum);
    expect((await ansicht(t, { kennung })).status).toBe(401);                 // ohne frischen Code
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.status, a.roh).toBe(200);
    expect(a.person).toEqual({ name: "Vera Muster-P1" });
    expect(a.kontakte).toEqual([{ art: "mail", adresse: "p1-eigen@example.org", kontakt: expect.stringMatching(/^kw-[0-9a-f]{24}$/) }]);
    expect(a.meldung).toBeUndefined();
    expect(a.roh).not.toContain("personalnummer");
    expect(a.roh).not.toMatch(/"p1"/);   // Personenkennung als JSON-Wert (QS-5)
    /* Spur: Vorgang, Betrieb, Kennung — kein Name, keine Adresse, keine Personenkennung */
    const spur = await spurText();
    expect(spur).toContain(`Lohnfreigaberecht Freigabeansicht · Betrieb m1 · ${kennung}`);
    expect(spur).not.toContain("p1-eigen@example.org");
    expect(spur).not.toContain("Muster-P1");
  });

  it("nur der Betreiber mit Faktor sieht die Ansicht; Leitung und Planung nicht; unbekannte Kennung 404", async () => {
    an();
    const raum = "w62-ansicht-wer";
    const { tL1, kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-wer@example.org");
    expect((await ansicht(tL1, { kennung, zweifaktor: "123456" })).status).toBe(403);
    expect((await ansicht(await token("p2", raum), { kennung, zweifaktor: "123456" })).status).toBe(403);
    const { t, code } = await betreiberMitFaktor(raum);
    expect((await ansicht(t, { kennung: `lf-${"0".repeat(24)}`, zweifaktor: code() })).status).toBe(404);
    expect((await ansicht(t, { kennung: "p1", zweifaktor: code() })).status).toBe(400);
    delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    expect((await ansicht(t, { kennung, zweifaktor: code() })).status).toBe(404);   // Schalter aus: kein Weg
  });

  it("ohne bestätigten Eigenkontakt keine Freigabe (fail-closed) — mit der Meldung an den Betreiber", async () => {
    an();
    const raum = "w62-ohne";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-unbestaetigt@example.org", { bestaetigt: false });
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.status, a.roh).toBe(200);
    expect(a.kontakte).toEqual([]);
    expect(a.meldung).toBe(EIGEN);
    const f = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(),
      nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt: `kw-${"a".repeat(24)}` } });
    expect(f.status, f.roh).toBe(409);
    expect(f.code).toBe("EINZELRECHT_EIGENKONTAKT");
    expect(f.fehler).toBe(EIGEN);
    expect(LP.einzelrechtStand(await mandant(raum), "p1", "2027-04-20")).toBe("wartet");
    /* Ablehnen geht weiter ohne Kontakt */
    expect((await freigabe(t, { kennung, entscheidung: "ablehnen", zweifaktor: code() })).status).toBe(200);
  });

  it("Freigabe referenziert den gezeigten Kontakt; der Server gleicht ab (fremde Referenz, geänderte Adresse: 409)", async () => {
    an();
    const raum = "w62-frei";
    const { kennung } = await wartendeVergabe(raum);
    const acc = await kontoMitAdresse(raum, "p1", "p1-frei@example.org");
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    const kontakt = a.kontakte[0].kontakt;
    /* ohne Referenz, mit falscher Form, mit alter Art „rueckruf“: 422 (Rumpf) */
    for (const nachweis of [{ art: "kontoadresse", bezug: BEZUG }, { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt: "p1-frei@example.org" },
      { art: "rueckruf", bezug: BEZUG, kontakt }]) {
      const f = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis });
      expect(f.status, JSON.stringify(nachweis)).toBe(422);
      expect(f.code).toBe("EINZELRECHT_NACHWEIS");
    }
    /* Referenz, die zu keinem heutigen Eigenkontakt passt: 409 */
    const fremd = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(),
      nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt: `kw-${"b".repeat(24)}` } });
    expect(fremd.status, fremd.roh).toBe(409);
    expect(fremd.code).toBe("EINZELRECHT_KONTAKT");
    /* Die Adresse ändert sich nach der Ansicht (unbestätigt): die gezeigte Referenz gilt nicht mehr */
    await AC.accountAendern(laden(), acc, { emailVerifiziertAm: null });
    const alt = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt } });
    expect(alt.status, alt.roh).toBe(409);
    expect(alt.code).toBe("EINZELRECHT_EIGENKONTAKT");
    /* W65 (1 c): eine heute neu bestätigte Adresse wäre „jung“ — hier die alte Bestätigung zurück (derselbe Kontakt wie gezeigt). */
    await AC.accountAendern(laden(), acc, { emailVerifiziertAm: "2027-01-02T00:00:00.000Z" });
    const ok = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt } });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.roh).not.toContain("p1-frei@example.org");
    const bf = (await mandant(raum)).personen.find((p) => p.id === "p1").lohnfreigabe.betreiberFreigabe;
    expect(bf).toMatchObject({ status: "freigegeben", nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt } });
    expect(JSON.stringify(bf)).not.toContain("p1-frei@example.org");     // am Recht nur die Referenz, nie die Adresse
    const spur = await spurText();
    expect(spur).not.toContain("p1-frei@example.org");
    expect(spur).not.toContain(BEZUG);
  });

  it("die Referenz ist an die Vergabe gebunden: dieselbe Adresse, andere Kennung, andere Referenz", () => {
    const E = import("../server/lib/lohnfreigabe-eigenkontakt.mjs");
    return E.then((m) => {
      const a = m.kontaktBezug(`lf-${"1".repeat(24)}`, "x@example.org");
      expect(a).toMatch(/^kw-[0-9a-f]{24}$/);
      expect(m.kontaktBezug(`lf-${"1".repeat(24)}`, " X@Example.org ")).toBe(a);
      expect(m.kontaktBezug(`lf-${"2".repeat(24)}`, "x@example.org")).not.toBe(a);
      expect(m.EIGENKONTAKT_MELDUNG).toBe(EIGEN);
    });
  });

  it("Lage bleibt ohne Personenkennung; die Ansicht steht nur im Freigabeweg (Quelltext)", async () => {
    const lage = await readFile(path.join(WURZEL, "server/funktionen/lage.mjs"), "utf8");
    expect(lage).not.toMatch(/eigenkontakt|kontakte/i);
    const d = await readFile(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    const i = d.indexOf('pfad === "lohnfreigabe-freigabeansicht"');
    expect(i).toBeGreaterThan(0);
    const blk = d.slice(i, d.indexOf("\n    }\n", i));
    /* Reihenfolge: Rolle/Faktor eingerichtet → frisch → Bremse → frischer Code → erst dann Bestand und Kontakte */
    const iCode = blk.indexOf("betreiberFaktorFrisch("), iKontakt = blk.indexOf("eigenkontakte(");
    expect(iCode).toBeGreaterThan(0);
    expect(iKontakt).toBeGreaterThan(iCode);
  });
});

describe("W62 Nr. 3: TOTP erst nach der Rumpfprüfung; wartende Vergaben verfallen nach 30 Tagen", { timeout: 240000 }, () => {
  it("eine 422 kostet keinen Code: derselbe Code gilt danach für die gültige Anfrage", async () => {
    an();
    const raum = "w62-totp";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-totp@example.org");
    const { t, code, nochmal } = await betreiberMitFaktor(raum);
    /* Ansicht: eine 400 kostet keinen Code */
    const c0 = code();
    expect((await ansicht(t, { kennung: "kaputt", zweifaktor: c0 })).status).toBe(400);
    const a0 = await ansicht(t, { kennung, zweifaktor: c0 });
    expect(a0.status, a0.roh).toBe(200);
    const kontakt = a0.kontakte[0].kontakt;
    const c = code();
    const schlecht = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: c, nachweis: { art: "kontoadresse", bezug: "x", kontakt } });
    expect(schlecht.status).toBe(422);
    expect((await freigabe(t, { kennung, entscheidung: "vielleicht", zweifaktor: c })).status).toBe(400);
    expect(nochmal()).toBe(c);
    const ok = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: c, nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt } });
    expect(ok.status, ok.roh).toBe(200);
  });

  it("rein: nach 30 Tagen ohne Freigabe „verfallen“ — nicht mehr freigebbar, Ablehnen bleibt", async () => {
    const LB = await import("../server/lib/lohnfreigabe-zugang.mjs");
    await LB.widerrufbuchLaden();
    expect(LP.WARTEN_TAGE).toBe(30);
    const m0 = betrieb();
    const kennung = `lf-${"c".repeat(24)}`;
    const m = { ...m0, personen: m0.personen.map((p) => (p.id === "p1" ? { ...p, lohnfreigabe: { am: "2027-03-01T08:00:00.000Z", von: "l1",
      rolle: "planer", kennung, buch: LB.buchStand().generation, betreiberFreigabe: { status: "ausstehend", seit: "2027-03-01T08:00:00.000Z" } } } : p)) };
    expect(LP.einzelrechtStand(m, "p1", "2027-03-30")).toBe("wartet");
    expect(LP.einzelrechtStand(m, "p1", "2027-03-31")).toBe("verfallen");
    const f = V.betreiberFreigabeEntscheiden(m, { kennung, entscheidung: "freigeben", nachweis: { art: "kontoadresse", bezug: BEZUG, ausweis: AUSWEIS, kontakt: `kw-${"d".repeat(24)}` } },
      new Date("2027-03-31T10:00:00Z"), "2027-03-31", { kontakte: [`kw-${"d".repeat(24)}`] });
    expect(f).toMatchObject({ status: 409, code: "EINZELRECHT_FREIGABE_VERFALLEN" });
    const ab = V.betreiberFreigabeEntscheiden(m, { kennung, entscheidung: "ablehnen" }, new Date("2027-03-31T10:00:00Z"), "2027-03-31");
    expect("status" in ab).toBe(false);
    /* ohne lesbares „seit“: verfallen (fail-closed) */
    const ohne = { ...m, personen: m.personen.map((p) => (p.id === "p1" ? { ...p, lohnfreigabe: { ...p.lohnfreigabe, betreiberFreigabe: { status: "ausstehend" } } } : p)) };
    expect(LP.einzelrechtStand(ohne, "p1", "2027-03-02")).toBe("verfallen");
  });

  it("Verfallslauf: entfernt verfallene wartende Vergaben, vermerkt „verfallen“ im Verlauf, Hinweis an Leitung und Person", async () => {
    an();
    const raum = "w62-verfall";
    const { kennung } = await wartendeVergabe(raum);
    const L = await import("../server/lib/lohnfreigabe-verfall.mjs");
    /* Tag 29: nichts */
    let r = await L.verfallLauf(laden(), { jetzt: new Date("2027-05-09T10:00:00Z") });
    expect(r.verfallen).toBe(0);
    expect((await mandant(raum)).personen.find((p) => p.id === "p1").lohnfreigabe).toBeTruthy();
    r = await L.verfallLauf(laden(), { jetzt: new Date("2027-05-10T10:00:00Z") });
    expect(r.fehler).toBe(0);
    expect(r.verfallen).toBeGreaterThanOrEqual(1);   // auch wartende Vergaben der übrigen Räume dieser Datei (gleicher Tag)
    const m = await mandant(raum);
    expect(m.personen.find((p) => p.id === "p1").lohnfreigabe).toBeUndefined();
    expect(m.lohnfreigabeVerlauf.at(-1)).toMatchObject({ aktion: "verfallen", person: "p1", von: "server" });
    const n = m.nachrichten.filter((x) => x.art === "lohnfreigabeRecht" && /verfallen/.test(x.text));
    expect(n.map((x) => x.personId).sort()).toEqual(["l1", "p1"]);
    for (const x of n) expect(x.text).toContain("30 Tage");
    /* zweiter Lauf: nichts mehr; die alte Kennung ist nicht mehr freigebbar */
    expect((await L.verfallLauf(laden(), { jetzt: new Date("2027-05-11T10:00:00Z") })).verfallen).toBe(0);
    vi.setSystemTime(new Date("2027-05-11T10:00:00Z"));
    const { t, code } = await betreiberMitFaktor(raum);
    expect((await freigabe(t, { kennung, entscheidung: "ablehnen", zweifaktor: code() })).status).toBe(404);
  });

  it("Verfallslauf ist dunkel: ohne Schalter schreibt er nichts; im Aufräumtakt verdrahtet", async () => {
    const raum = "w62-verfall-aus";
    an();
    await wartendeVergabe(raum);
    delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    const L = await import("../server/lib/lohnfreigabe-verfall.mjs");
    const r = await L.verfallLauf(laden(), { jetzt: new Date("2027-06-30T10:00:00Z") });
    expect(r).toMatchObject({ verfallen: 0, aus: true });
    expect((await mandant(raum)).personen.find((p) => p.id === "p1").lohnfreigabe).toBeTruthy();
    const s = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    expect(s).toMatch(/import \{ verfallLauf \} from "\.\/server\/lib\/lohnfreigabe-verfall\.mjs";/);
    expect(s).toMatch(/await verfallLauf\(getStore\(\{ name: "centric", consistency: "strong" \}\), \{ abbruch: \(\) => beendet \}\)/);
  });
});

describe("W62 Nr. 2: Tarifwechsel per Betreiber-PUT nur unter der aktuellen Preisversion", () => {
  const HEUTE = "2026-12-04";
  const alt = (extra = {}) => ({ id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", tarif: "pro", pakete: [], paketZustimmungen: [], ...extra });
  it("rein: Tarifänderung unter der alten Version 422, unter der aktuellen zulässig; unveränderter Tarif bleibt unberührt", async () => {
    const P = await import("../server/lib/preise.mjs");
    const a = alt();
    expect(P.buchungPreisversionPruefen(a, a, HEUTE)).toBeNull();                         // Bestand mit altem Tarif: unberührt
    const r = P.buchungPreisversionPruefen({ ...a, tarif: "basis" }, a, HEUTE);
    expect(r && r.code).toBe("PREISVERSION_NICHT_AKTUELL");
    expect(r.grund).toMatch(/Tarifwechsel/);
    expect(r.grund).toContain("2026-11-24");
    const neu = alt({ preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [] });
    expect(P.buchungPreisversionPruefen({ ...neu, tarif: "basis" }, neu, HEUTE)).toBeNull();
    /* neuer Betrieb (ohne gespeicherten Stand): kein Wechsel */
    expect(P.buchungPreisversionPruefen({ ...a, tarif: "basis" }, null, HEUTE)).toBeNull();
    /* W19-01: Altvertrag mit tarif: null unter alter Preisversion bleibt fail-closed 422 (Versionsschutz W59/W62 unvermindert);
       unverändertes tarif: null bleibt speicherbar; sicherer Reparaturweg ist erst versionWechseln, dann Tarif setzen. */
    const altNull = alt({ tarif: null });
    expect(P.buchungPreisversionPruefen(altNull, altNull, HEUTE)).toBeNull();
    const rep = P.buchungPreisversionPruefen({ ...altNull, tarif: "basis" }, altNull, HEUTE);
    expect(rep && rep.code).toBe("PREISVERSION_NICHT_AKTUELL");
    const wechsel = P.versionWechseln(altNull, "Leitung (synthetisch)", HEUTE);
    expect(wechsel.ok).toBe(true);
    const umgestellt = { ...altNull, ...wechsel.felder };
    expect(P.buchungPreisversionPruefen({ ...umgestellt, tarif: "basis" }, umgestellt, HEUTE)).toBeNull();
  });
  it("Betreiber-Zusammenführung: Tarifänderung unter der alten Version 422, Zusammenführung ohne Tarifänderung wie bisher", async () => {
    const R = await import("../server/lib/rechte.mjs");
    const b = { version: 9, mandanten: [{ ...alt(), einheiten: [], personen: [], dienstarten: [] }] };
    const u = JSON.parse(JSON.stringify(b));
    u.mandanten[0].tarif = "basis";
    expect(R.zusammenfuehren(b, u, { rolle: "betreiber", person: null, betrieb: 0 })).toMatchObject({ code: "PREISVERSION_NICHT_AKTUELL", status: 422 });
    const g = JSON.parse(JSON.stringify(b));
    g.mandanten[0].name = "Umbenannt (synthetisch)";
    const ok = R.zusammenfuehren(b, g, { rolle: "betreiber", person: null, betrieb: 0 });
    expect(ok && ok.mandanten && ok.mandanten[0].tarif).toBe("pro");
  });
  it("als konservative Auslegung der Entscheidung Nr. 2 dokumentiert", async () => {
    const h = await readFile(path.join(WURZEL, "docs/BETRIEBSHANDBUCH.md"), "utf8");
    expect(h).toMatch(/Tarifwechsel[^\n]*konservative Auslegung[^\n]*Nr\. 2/);
  });
});

describe("W62 Nr. 4: B3-2 — bei Altcodes keine Hash-Ziffern", () => {
  it("ungesalzener Schlüssel (nicht umgeschlüsselt): „älterer Code“ ohne Kennung; gepfefferter: Kennung wie bisher", async () => {
    const BA = await import("../server/lib/b3-assistent.mjs");
    const C = await import("../server/lib/codes.mjs");
    const ort = { betrieb: { id: "m1" }, index: 0 };
    const k = { bestand: "r", rolle: "planer", person: null, mandantId: "m1", angelegt: "2026-12-01T10:00:00.000Z" };
    const alt = C.altHash("ALT-CODE-0001"), neu = C.neuHash("NEU-CODE-0001");
    const r = BA.gemeinsameZugaenge({ [alt]: k, [neu]: { ...k, rolle: "mitarbeiter" } }, "r", ort, Date.parse("2026-12-05T10:00:00Z"));
    const a = r.codes.find((c) => c.rolle === "planer"), n = r.codes.find((c) => c.rolle === "mitarbeiter");
    expect(a.kennung).toBeNull();
    expect(a.aelter).toBe(true);
    expect(JSON.stringify(a)).not.toContain(alt.slice(-8));
    expect(n.kennung).toBe(neu.slice(-8));
    expect(n.aelter).toBeUndefined();
  });
  it("Oberfläche: „älterer Code“ statt Kennung, kein Sperren-Knopf ohne Kennung (Quelltext)", async () => {
    const t = await readFile(path.join(WURZEL, "src/ansichten/zugangsuebergang.jsx"), "utf8");
    expect(t).toContain("älterer Code");
    expect(t).toMatch(/c\.kennung \?/);
  });
});
