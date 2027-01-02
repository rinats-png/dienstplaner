/* ==========================================================================
   W8-A: Kunden-UI für Lohnfreigabe-Einzelrecht & Datenrettungsauftrag

   Geprüft wird gegen den echten Server-Handler (server/funktionen/daten.mjs),
   src/speicher.js (fetch → Handler), src/app/aktionen/plan.js und die echt
   gerenderten Komponenten (Lohnausgabe, LohnfreigabeRechtEditor, Monatsabschluss,
   MonatsKorrektur, KorrekturAntraege, SelbstauskunftFreigabe):
     (1) Vergabe durch Leitung (Ein-Leitungs-Betrieb) → wartet auf Betreiberfreigabe
         (mit Kennung) → Betreiber gibt frei (nach Eigenkontakt + Ausweis) →
         nach 14 Tagen Karenz sieht und nutzt die Planungskraft „Lohnexport freigeben“
         und „Differenz ansehen / freigeben“; „Lohnexport bestätigen“, „Wiederöffnen“,
         „Korrektur beginnen“ und „Korrektur verwerfen“ bleiben gesperrt;
     (2) Entzug durch Leitung → Widerrufbuch greift sofort (UI + Server 403);
     (3) Datenrettungsauftrag durch fremde Leitung an Antrag und Selbstauskunft
         mit Klärungsfrist; eigener Fall wird 403 abgewiesen und in der UI ausgeblendet;
     (4) Ohne Umgebungsschalter bleibt alles dunkel (null / 404 / keine Knöpfe).
   Nur erfundene Daten, Wegwerfablage im Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";
import { darf } from "../src/lib/berechtigung.js";
import { MATRIX_STD } from "../src/lib/rollen.js";
import { ansichtErlaubt, NAV_KUNDE } from "../src/app/navigation.js";
import { lohnSchalterSetzen, hatLohnfreigabeEinzelrecht } from "../src/lib/lohn-schalter.js";
import { lohnSchalterFuer } from "../server/lib/schalter.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const SCHALTER = [
  "CENTRIC_LOHN_FREIGABE_PERSON",
  "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_KORREKTUR_KLAERUNGSFRIST",
];
const BEZUG = "Rückfrage am 10.04.2027 an bestätigte Kontoadresse, Antwort aus eigenem Konto";
const AUSWEIS = { art: "ausweis", bezug: "Personalausweis am 10.04.2027 per Videogespräch vorgezeigt, Name passt" };
const GRUND_AUFTRAG = "Auftrag der Leitung: Stempeldaten nach Tabletausfall prüfen und sichern (erfunden)";

let wurzel, zustand, laden, daten, B, K, ZF, BZ, AC, sitzungAnlegen, A, SP, aktionenPlan, FL;
let LohnVorbereitung, LohnausgabeMod, MonatsabschlussMod, MonatskorrekturMod, KorrekturAntraegeMod, SelbstauskunftMod;
let nr = 0;

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.88.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const url = `http://${WIRT}${pfad.startsWith("/api/") ? pfad : `/api/${pfad}`}`;
  const a = await daten(new Request(url, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const mitFetchZuServer = async (token, fn) => {
  const prevFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url, init = {}) => {
    nr += 1;
    const ziel = String(url).startsWith("http") ? String(url) : `http://${WIRT}${String(url).startsWith("/") ? url : `/${url}`}`;
    const headers = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.89.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      ...(init.headers || {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
    return daten(new Request(ziel, { ...init, headers }), {});
  });
  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
  }
};

const ROLLEN_LOHN = { l1: "leitung", p1: "planer", a1: "mitarbeiter" };
function betriebLohn() {
  const m = A.leererMandant("W8A Lohnfreigabe (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  const ohneVorgabe = { mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], ...ohneVorgabe, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11,
    lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(ROLLEN_LOHN).map((id, i) => ({
    ...A.zugangsPerson(ROLLEN_LOHN[id], e1, i + 1),
    id, vorname: "Test", nachname: id.toUpperCase(),
    personalnummer: `W8A-${i + 1}`, rolle: ROLLEN_LOHN[id],
    eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01",
    angelegtAm: "2020-01-01T00:00:00.000Z",
  }));
  m.abweichungen = {};
  m.erfassung = {};
  for (const t of ["01", "02", "03", "04", "06"]) {
    m.abweichungen[`a1|2027-02-${t}`] = "F";
    m.erfassung[`a1|2027-02-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {};
  m.abwesenheiten = [];
  m.anfragen = [];
  m.nachrichten = [];
  m.monatsabschluss = {};
  m.matrix = structuredClone(MATRIX_STD);
  return m;
}

const zugangAnlegen = async (raum, id, rolle, { alterTage = 60 } = {}) => {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  const am = new Date(Date.now() - alterTage * 86400000).toISOString();
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle, person: id, betrieb: 0, mandantId: "m1",
    name: `Test ${id.toUpperCase()}`, angelegt: am });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid),
    generation: 1, aktiviert: am });
  return schluessel;
};

const tokenFuer = async (raum, id, rolle, konto) => (await sitzungAnlegen({
  bestand: raum, name: `Test ${id.toUpperCase()}`, rolle, person: id, betrieb: 0, mandantId: "m1",
  einheit: null, ...(konto ? { konto } : {}), zweifaktor: true,
}, 24 * 3600 * 1000)).token;

const eigenkontaktAnlegen = async (raum, person, email, rolle) => {
  const jetztMs = Date.now();
  vi.setSystemTime(new Date(jetztMs - 60 * 86400000));
  const a = await AC.accountAnlegen(laden(), { email, status: "aktiv", emailVerifiziertAm: new Date(jetztMs - 60 * 86400000).toISOString() });
  vi.setSystemTime(new Date(jetztMs));
  expect(a.ok, JSON.stringify(a)).toBe(true);
  const mg = await AC.mitgliedschaftAnlegen(laden(), { accountId: a.account.id, raum, betrieb: 0, mandantId: "m1", person, rolle, status: "aktiv" });
  expect(mg.ok, JSON.stringify(mg)).toBe(true);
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
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
};

const sitzAus = (m, personId) => {
  const p = m.personen.find((x) => String(x.id) === String(personId));
  return { rolle: "kunde", zugangRolle: p.rolle, person: p, mandant: m, db: { mandanten: [m], session: { mandantId: m.id, personId: p.id, rolle: p.rolle } } };
};

const aktFuerTest = (m, token, meldungen) => {
  let stand = m;
  let nachgeladen = 0;
  const akt = aktionenPlan({
    sitz: { mandant: m, person: m.personen[0] },
    ref: { current: { mandanten: [m], session: { mandantId: m.id } } },
    jetzt: () => new Date().toISOString(),
    wer: () => "Test",
    mUpd: () => {},
    melde: (t) => meldungen.push(t),
    setKrank: () => {},
    setView: () => {},
    setVorbelegung: () => {},
    setEinteilungsfragen: () => {},
    serverstandNachladen: async (spiegeln) => {
      nachgeladen += 1;
      const erg = await mitFetchZuServer(token, () => anfrage("/api/bestand", { methode: "GET", token }));
      expect(erg.status).toBe(200);
      stand = erg.bestand.mandanten[0];
      if (typeof spiegeln === "function") spiegeln({ mandanten: [stand], session: { mandantId: stand.id } });
      return true;
    },
    get akt() { return akt; },
  });
  return { akt, getMandant: () => stand, getNachgeladen: () => nachgeladen };
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w8a-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w8a-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w8a-0123456789";
  for (const k of SCHALTER) delete process.env[k];
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AC = await import("../server/lib/accounts.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  A = await import("../src/App.jsx");
  SP = await import("../src/speicher.js");
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
  FL = await import("../src/lib/fachlogik.js");
  LohnVorbereitung = await import("../src/komponenten/lohnvorbereitung.jsx");
  LohnausgabeMod = await import("../src/ansichten/lohnausgabe.jsx");
  MonatsabschlussMod = await import("../src/ansichten/monatsabschluss.jsx");
  MonatskorrekturMod = await import("../src/ansichten/monatskorrektur.jsx");
  KorrekturAntraegeMod = await import("../src/ansichten/korrekturantraege.jsx");
  SelbstauskunftMod = await import("../src/ansichten/selbstauskunft.jsx");
}, 120000);

afterAll(async () => {
  for (const k of SCHALTER) delete process.env[k];
  lohnSchalterSetzen(undefined);
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(() => {
  for (const k of SCHALTER) delete process.env[k];
  lohnSchalterSetzen(undefined);
  vi.setSystemTime(new Date(JETZT));
  vi.unstubAllGlobals();
});

describe("W8-A (4): Ohne Env-Schalter bleibt alles dunkel", { timeout: 120000 }, () => {
  it("lohnSchalterFuer liefert null, Endpunkte liefern 404, Oberfläche blendet alles aus", async () => {
    const raum = "w8a-dunkel";
    const m = betriebLohn();
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const tL1 = await tokenFuer(raum, "l1", "leitung", await zugangAnlegen(raum, "l1", "leitung"));

    /* Variante C (01.01.2027): vierAugen ist für Leitung/Kunde ohne Umgebungsschalter immer aktiv; alle übrigen Schalter bleiben aus. */
    expect(lohnSchalterFuer("leitung")).toEqual({ vierAugen: true });
    expect(lohnSchalterFuer("planer")).toBeNull();
    expect(lohnSchalterFuer("mitarbeiter")).toBeNull();

    expect((await anfrage("/api/lohnfreigabe-recht", { token: tL1, rumpf: { personId: "p1", erteilen: true } })).status).toBe(404);
    expect((await anfrage("/api/korrektur-datenrettungsauftrag", { token: tL1,
      rumpf: { art: "antrag", personId: "a1", datum: "2027-02-01", antragId: "ka-1", grund: GRUND_AUFTRAG } })).status).toBe(404);

    lohnSchalterSetzen(undefined);
    const sitzL1 = sitzAus(m, "l1");
    const sitzP1 = sitzAus({ ...m, personen: m.personen.map((p) => (p.id === "p1" ? { ...p, lohnfreigabe: { am: JETZT, rolle: "planer" } } : p)) }, "p1");
    expect(hatLohnfreigabeEinzelrecht(sitzP1)).toBe(false);
    expect(renderToStaticMarkup(h(LohnVorbereitung.LohnfreigabeRechtEditor, { m, sitz: sitzL1, akt: {}, darf: true }))).toBe("");
    const mZu = { ...m, monatsabschluss: { "2027-02": { abgeschlossen: true, abdruck: "a".repeat(32),
      korrektur: { offen: true, am: JETZT, anlass: "nachmeldung" }, lohnexport: { am: JETZT, wer: { personId: "l1" } } } } };
    expect(renderToStaticMarkup(h(MonatskorrekturMod.MonatsKorrektur, { sitz: sitzAus(mZu, "p1"), ym: "2027-02", akt: { monatKorrektur: async () => ({}) } }))).toBe("");
    const mOffen = { ...m, monatsabschluss: { "2027-02": { abgeschlossen: true, abdruck: "a".repeat(32) } } };
    expect(text(h(MonatsabschlussMod.Monatsabschluss, { sitz: sitzAus(mOffen, "p1"), ym: "2027-02",
      akt: { lohnexportFreigeben: async () => true, lohnexportBestaetigen: async () => true, monatWiederoeffnen: async () => true } }))).not.toContain("Lohnexport freigeben");
  });
});

describe("W8-A (1+2): Lohnfreigabe-Einzelrecht durchgängig (Server, Aktion, UI, Entzug)", { timeout: 240000 }, () => {
  it("Vergabe → wartet auf Betreiber → Betreiberfreigabe → Planer sieht & nutzt Freigaben → Entzug wirkt sofort", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    process.env.CENTRIC_LOHN_ZWEITE_FREIGABE = "true";
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";

    const raum = "w8a-flow";
    const m0 = betriebLohn();
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m0] }, { durch: "Pruefung" });
    const kL1 = await zugangAnlegen(raum, "l1", "leitung");
    const kP1 = await zugangAnlegen(raum, "p1", "planer");
    await eigenkontaktAnlegen(raum, "p1", "planer-w8a@beispiel.invalid", "planer");
    const tL1 = await tokenFuer(raum, "l1", "leitung", kL1);
    const tP1 = await tokenFuer(raum, "p1", "planer", kP1);

    /* Schalter im Server-Bestand */
    expect(lohnSchalterFuer("leitung", m0)).toMatchObject({ freigabePerson: true, zweiteFreigabe: true });
    expect(lohnSchalterFuer("planer", m0)).toMatchObject({ freigabePerson: true, zweiteFreigabe: true });
    expect(lohnSchalterFuer("mitarbeiter", m0)).toBeNull();
    lohnSchalterSetzen(lohnSchalterFuer("leitung", m0));

    /* Planer mit staff.edit + account.view.all darf Abrechnungsdaten/Lohnausgabe/Monatsabschluss öffnen */
    const sitzP1Init = sitzAus(m0, "p1");
    expect(darf(sitzP1Init, "staff.edit")).toBe(true);
    expect(darf(sitzP1Init, "account.view.all")).toBe(true);
    const rechtAbrechnung = NAV_KUNDE.find(([id]) => id === "abrechnung")[2];
    expect(ansichtErlaubt(sitzP1Init, rechtAbrechnung)).toBe(true);
    expect(renderToStaticMarkup(h(LohnVorbereitung.LohnfreigabeRechtEditor, { m: m0, sitz: sitzP1Init, akt: {}, darf: darf(sitzP1Init, "org.edit") }))).toBe("");

    /* Leitung sieht LohnfreigabeRechtEditor in Lohnausgabe */
    const lohnHtml = text(h(LohnausgabeMod.Lohnausgabe, { sitz: sitzAus(m0, "l1"), ym: "2027-02", akt: { exportDATEV: () => {}, exportLohnBlatt: () => {} } }));
    expect(lohnHtml).toContain("Einzelrecht Lohnfreigabe");
    expect(lohnHtml).toContain("30 Tagen");
    expect(lohnHtml).toContain("zweitem Faktor");
    expect(lohnHtml).toContain("Recht erteilen");

    /* Monat 2027-02 abschließen */
    const ab = await anfrage("/api/monatsabschluss", { token: tL1, rumpf: { aktion: "abschliessen", monat: "2027-02" } });
    expect(ab.status, ab.roh).toBe(200);

    /* (1a) Leitung vergibt Einzelrecht über akt.lohnfreigabeRechtSetzen → wartet auf Betreiberfreigabe */
    const meldungen = [];
    const helferL1 = aktFuerTest(m0, tL1, meldungen);
    const vergeben = await mitFetchZuServer(tL1, () => helferL1.akt.lohnfreigabeRechtSetzen("p1", true));
    expect(vergeben.ok).toBe(true);
    expect(helferL1.getNachgeladen()).toBe(1);
    const mWartet = helferL1.getMandant();
    const lfWartet = mWartet.personen.find((p) => p.id === "p1").lohnfreigabe;
    const kennung = lfWartet.kennung;
    expect(kennung).toMatch(/^lf-[0-9a-f]{24}$/);
    expect(lfWartet).not.toHaveProperty("buch");
    expect(mWartet.lohnfreigabeVerlauf).toEqual(expect.arrayContaining([expect.objectContaining({ aktion: "erteilt", person: "p1" })]));

    /* Planer bekommt keinen Verlauf (nur Leitung/Kunde) */
    const bP1Wartet = await anfrage("/api/bestand", { methode: "GET", token: tP1 });
    expect(bP1Wartet.bestand.mandanten[0].lohnfreigabeVerlauf).toBeUndefined();

    const editorWartet = text(h(LohnVorbereitung.LohnfreigabeRechtEditor, { m: mWartet, sitz: sitzAus(mWartet, "l1"), akt: helferL1.akt, darf: true }));
    expect(editorWartet).toContain("wartet auf Betreiberfreigabe");
    expect(editorWartet).toContain(kennung);
    expect(editorWartet).toContain("Recht entziehen");

    /* Solange es wartet: Planer hat noch KEIN Einzelrecht in UI und Server */
    const sitzP1Wartet = sitzAus(mWartet, "p1");
    expect(hatLohnfreigabeEinzelrecht(sitzP1Wartet)).toBe(false);
    expect(text(h(MonatsabschlussMod.Monatsabschluss, { sitz: sitzP1Wartet, ym: "2027-02",
      akt: { lohnexportFreigeben: async () => true, lohnexportBestaetigen: async () => true, monatWiederoeffnen: async () => true } })))
      .not.toContain("Lohnexport freigeben");

    /* (1b) Betreiber prüft Freigabeansicht und gibt frei */
    const { t: tB, code: codeB } = await betreiberMitFaktor(raum);
    const ansicht = await anfrage("/api/lohnfreigabe-freigabeansicht", { token: tB, rumpf: { mandantId: "m1", kennung, zweifaktor: codeB() } });
    expect(ansicht.status, ansicht.roh).toBe(200);
    const kontakt = ansicht.kontakte[0].kontakt;
    const bf = await anfrage("/api/lohnfreigabe-betreiberfreigabe", { token: tB,
      rumpf: { mandantId: "m1", kennung, entscheidung: "freigeben",
        nachweis: { art: "kontoadresse", bezug: BEZUG, kontakt, ausweis: AUSWEIS }, zweifaktor: codeB() } });
    expect(bf.status, bf.roh).toBe(200);

    /* 15 Tage weiter (nach 14-Tage-Karenz): Recht ist wirksam */
    vi.setSystemTime(new Date(Date.now() + 15 * 86400000));
    const tL1Neu = await tokenFuer(raum, "l1", "leitung", kL1);
    const tP1Neu = await tokenFuer(raum, "p1", "planer", kP1);
    const bestandNach = await anfrage("/api/bestand", { methode: "GET", token: tP1Neu });
    expect(bestandNach.status).toBe(200);
    const mAktiv = bestandNach.bestand.mandanten[0];
    expect(mAktiv.personen.find((p) => p.id === "p1").lohnfreigabe).not.toHaveProperty("buch");
    expect(mAktiv.personen.find((p) => p.id === "p1").lohnfreigabe.betreiberFreigabe).not.toHaveProperty("nachweis");
    const sitzP1Aktiv = sitzAus(mAktiv, "p1");
    expect(hatLohnfreigabeEinzelrecht(sitzP1Aktiv)).toBe(true);

    /* Editor für Leitung zeigt „wirksam“ */
    const editorAktiv = text(h(LohnVorbereitung.LohnfreigabeRechtEditor, { m: mAktiv, sitz: sitzAus(mAktiv, "l1"), akt: helferL1.akt, darf: true }));
    expect(editorAktiv).toContain("wirksam");
    expect(editorAktiv).toContain("Recht entziehen");

    /* UI Monatsabschluss für Planer: „Lohnexport freigeben“ JA, „Lohnexport bestätigen“ & „Wiederöffnen“ NEIN */
    const maHtml = text(h(MonatsabschlussMod.Monatsabschluss, { sitz: sitzP1Aktiv, ym: "2027-02",
      akt: { lohnexportFreigeben: async () => true, lohnexportBestaetigen: async () => true, monatWiederoeffnen: async () => true } }));
    expect(maHtml).toContain("Lohnexport freigeben");
    expect(maHtml).not.toContain("Lohnexport bestätigen");
    expect(maHtml).not.toContain("Wiederöffnen");

    /* Server: Planer gibt Lohnexport frei; Bestätigen & Wiederöffnen bleiben 403 */
    const stdPayload = FL.lohnexportStand(mAktiv, "2027-02");
    const fgP1 = await anfrage("/api/monatsabschluss", { token: tP1Neu, rumpf: { aktion: "lohnexport-freigeben", monat: "2027-02", ...stdPayload } });
    expect(fgP1.status, fgP1.roh).toBe(200);
    expect((await anfrage("/api/monatsabschluss", { token: tP1Neu, rumpf: { aktion: "lohnexport", monat: "2027-02", ...stdPayload } })).status).toBe(403);
    expect((await anfrage("/api/monatsabschluss", { token: tP1Neu, rumpf: { aktion: "wiederoeffnen", monat: "2027-02", grund: "Versuch ohne Recht" } })).status).toBe(403);

    /* Leitung bestätigt Lohnexport und beginnt Korrektur */
    const best = await anfrage("/api/monatsabschluss", { token: tL1Neu, rumpf: { aktion: "lohnexport", monat: "2027-02", ...stdPayload,
      trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" } });
    expect(best.status, best.roh).toBe(200);

    /* Ohne laufende Korrektur sieht Planer MonatsKorrektur nicht */
    const mExportiert = (await anfrage("/api/bestand", { methode: "GET", token: tP1Neu })).bestand.mandanten[0];
    expect(renderToStaticMarkup(h(MonatskorrekturMod.MonatsKorrektur, { sitz: sitzAus(mExportiert, "p1"), ym: "2027-02",
      akt: { monatKorrektur: async () => ({ ok: true }) } }))).toBe("");

    /* Korrektur beginnen (Leitung); Planer versucht beginnen/verwerfen → 403 */
    expect((await anfrage("/api/monatsabschluss", { token: tP1Neu, rumpf: { aktion: "korrektur-beginnen", monat: "2027-02", anlass: "nachtrag", grund: "Versuch durch Planung" } })).status).toBe(403);
    const kb = await anfrage("/api/monatsabschluss", { token: tL1Neu, rumpf: { aktion: "korrektur-beginnen", monat: "2027-02", anlass: "nachtrag", grund: "Nachmeldung eines Dienstes im Februar" } });
    expect(kb.status, kb.roh).toBe(200);
    /* Eine echte Änderung in der offenen Korrektur (zusätzlicher Samstagdienst für a1), damit eine Differenz entsteht */
    const mitAend = await B.bestandLesen(laden(), raum);
    const mAend = mitAend.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raum, {
      ...mitAend.bestand,
      mandanten: [{ ...mAend, abweichungen: { ...mAend.abweichungen, "a1|2027-02-13": "F" },
        erfassung: { ...mAend.erfassung, "a1|2027-02-13": { start: null, ende: null, bestaetigt: true, grund: "" } } }],
    }, { erwarteterStand: mitAend.stand, durch: "Pruefung" });
    const mKorrektur = (await anfrage("/api/bestand", { methode: "GET", token: tP1Neu })).bestand.mandanten[0];
    expect((await anfrage("/api/monatsabschluss", { token: tP1Neu, rumpf: { aktion: "korrektur-verwerfen", monat: "2027-02", grund: "Versuch durch Planung" } })).status).toBe(403);

    /* UI MonatsKorrektur für Planer: „Differenz ansehen / freigeben“ JA; Beginnen/Verwerfen NEIN */
    const mkHtml = text(h(MonatskorrekturMod.MonatsKorrektur, { sitz: sitzAus(mKorrektur, "p1"), ym: "2027-02",
      akt: { monatKorrektur: async () => ({ ok: true }) } }));
    expect(mkHtml).toContain("Differenz ansehen / freigeben");
    expect(mkHtml).not.toContain("Korrektur beginnen");
    expect(mkHtml).not.toContain("Korrektur neu beginnen");
    expect(mkHtml).not.toContain("Korrektur verwerfen");

    /* Server: korrektur-freigeben durch Planer liefert 409 KORREKTUR_DIFFERENZ_FEHLT mit Differenz (also zugelassen!) */
    const kfVorschau = await anfrage("/api/monatsabschluss", { token: tP1Neu, rumpf: { aktion: "korrektur-freigeben", monat: "2027-02" } });
    expect(kfVorschau.status, kfVorschau.roh).toBe(409);
    expect(kfVorschau.code).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    const kfOk = await anfrage("/api/monatsabschluss", { token: tP1Neu,
      rumpf: { aktion: "korrektur-freigeben", monat: "2027-02", differenz: kfVorschau.differenz.abdruck } });
    expect(kfOk.status, kfOk.roh).toBe(200);

    /* (2) Leitung entzieht Recht → Widerrufbuch greift sofort in UI und Server */
    const helferL1Neu = aktFuerTest(mKorrektur, tL1Neu, meldungen);
    const entzogen = await mitFetchZuServer(tL1Neu, () => helferL1Neu.akt.lohnfreigabeRechtSetzen("p1", false));
    expect(entzogen.ok, JSON.stringify(entzogen)).toBe(true);
    const mNachEntzug = helferL1Neu.getMandant();
    expect(hatLohnfreigabeEinzelrecht(sitzAus(mNachEntzug, "p1"))).toBe(false);
    const editorNachEntzug = text(h(LohnVorbereitung.LohnfreigabeRechtEditor, { m: mNachEntzug, sitz: sitzAus(mNachEntzug, "l1"), akt: helferL1Neu.akt, darf: true }));
    expect(editorNachEntzug).toContain("entzogen");
    expect(editorNachEntzug).toContain("Recht erteilen");
    expect((await anfrage("/api/monatsabschluss", { token: tP1Neu,
      rumpf: { aktion: "korrektur-freigeben", monat: "2027-02", differenz: kfVorschau.differenz.abdruck } })).status).toBe(403);

    /* Mit abgeschaltetem Schalter werden auch gespeicherte Felder im Bestand ausgeblendet */
    delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    const bAus = await anfrage("/api/bestand", { methode: "GET", token: tL1Neu });
    expect(bAus.bestand.mandanten[0].lohnfreigabeVerlauf).toBeUndefined();
    expect(bAus.bestand.mandanten[0].personen.find((p) => p.id === "p1").lohnfreigabe).toBeUndefined();
  });

  it("zeigt verfallen und abgelehnt korrekt im LohnfreigabeRechtEditor", () => {
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    lohnSchalterSetzen({ freigabePerson: true });
    const m = betriebLohn();
    const mStat = {
      ...m,
      personen: m.personen.map((p) => (p.id === "p1" ? {
        ...p,
        lohnfreigabe: { am: "2027-01-01T09:00:00.000Z", rolle: "planer", kennung: `lf-${"b".repeat(24)}`,
          betreiberFreigabe: { status: "ausstehend", seit: "2027-01-01T09:00:00.000Z" } },
      } : p)),
      lohnfreigabeVerlauf: [{ aktion: "betreiberablehnung", person: "p2", am: "2027-04-01T09:00:00.000Z" }],
    };
    mStat.personen.push({ ...m.personen[1], id: "p2", vorname: "Alex", nachname: "Abgelehnt", lohnfreigabe: undefined });
    const html = text(h(LohnVorbereitung.LohnfreigabeRechtEditor, { m: mStat, sitz: sitzAus(mStat, "l1"), akt: {}, darf: true }));
    expect(html).toContain("verfallen");
    expect(html).toContain("abgelehnt");
  });

  it("W18-05: hatLohnfreigabeEinzelrecht gleicht 14-Tage-Karenz, lohnfreigabe.rolle, personAktiv und betreiberFreigabe ab", () => {
    lohnSchalterSetzen({ freigabePerson: true });
    const basisSitz = (p = {}, extra = {}) => ({
      demo: false,
      mandant: { id: "m1", demo: false },
      person: { id: "p1", rolle: "planer", lohnfreigabe: { am: "2027-04-01T09:00:00.000Z", rolle: "planer" }, ...p },
      ...extra,
    });
    // 2-Leitungs-Recht ohne betreiberFreigabe: Karenz 14 Tage ab r.am
    expect(hatLohnfreigabeEinzelrecht(basisSitz(), "2027-04-01")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz(), "2027-04-14")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz(), "2027-04-15")).toBe(true);
    // Mit Betreiberfreigabe: Karenz 14 Tage ab betreiberFreigabe.am (nicht ab r.am)
    const mitBf = (bf) => basisSitz({ lohnfreigabe: { am: "2027-02-01T09:00:00.000Z", rolle: "planer", betreiberFreigabe: bf } });
    expect(hatLohnfreigabeEinzelrecht(mitBf({ status: "freigegeben", am: "2027-04-01T09:00:00.000Z" }), "2027-04-14")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(mitBf({ status: "freigegeben", am: "2027-04-01T09:00:00.000Z" }), "2027-04-15")).toBe(true);
    expect(hatLohnfreigabeEinzelrecht(mitBf({ status: "freigegeben" }), "2027-05-01")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(mitBf({ status: "abgelehnt", am: "2027-03-01T09:00:00.000Z" }), "2027-05-01")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(mitBf({ status: "unbekannt", am: "2027-03-01T09:00:00.000Z" }), "2027-05-01")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(mitBf(null), "2027-05-01")).toBe(false);
    // lohnfreigabe.rolle muss p.rolle entsprechen
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ lohnfreigabe: { am: "2027-03-01T09:00:00.000Z", rolle: "leitung" } }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ lohnfreigabe: { am: "2027-03-01T09:00:00.000Z" } }), "2027-04-15")).toBe(false);
    // personAktiv & Demo-Ausschluss
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ anonym: true }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ demo: true }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ austritt: "2027-04-14" }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ austritt: "2027-04-15" }), "2027-04-15")).toBe(true);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({}, { demo: true }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({}, { mandant: { id: "m1", demo: true } }), "2027-04-15")).toBe(false);
    // Ungültiges Datum -> fail-closed
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ lohnfreigabe: { am: "kein-datum", rolle: "planer" } }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz(), "kein-datum")).toBe(false);
    // W18-05 P3: sitzRolle(sitz) (zugangRolle vor person.rolle)
    expect(hatLohnfreigabeEinzelrecht(basisSitz({}, { zugangRolle: "mitarbeiter" }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({}, { zugangRolle: "leitung" }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({}, { zugangRolle: "planer" }), "2027-04-15")).toBe(true);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ rolle: "mitarbeiter" }, { zugangRolle: "planer" }), "2027-04-15")).toBe(false);
    // W21-01: Parität zu lohnfreigabe-person.mjs (EINZELRECHT_ROLLEN=["planer"]): auch bei zugangRolle="planer"
    // darf weder p.rolle noch r.rolle von "planer" abweichen.
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ rolle: "mitarbeiter", lohnfreigabe: { am: "2027-03-01T09:00:00.000Z", rolle: "mitarbeiter" } }, { zugangRolle: "planer" }), "2027-04-15")).toBe(false);
    expect(hatLohnfreigabeEinzelrecht(basisSitz({ rolle: "leitung", lohnfreigabe: { am: "2027-03-01T09:00:00.000Z", rolle: "leitung" } }, { zugangRolle: "planer" }), "2027-04-15")).toBe(false);
  });
});

describe("W8-A (3): Datenrettungsauftrag an Antrag & Selbstauskunft", { timeout: 120000 }, () => {
  it("fremde Leitung sieht und setzt Auftrag an Antrag & Selbstauskunft; eigener Fall 403 und ausgeblendet", async () => {
    process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "true";
    const raum = "w8a-rettung";
    const m0 = A.leererMandant("W8A Rettung (erfunden)", "pflege");
    const e1 = m0.einheiten[0].id;
    m0.id = "m1";
    m0.dienstarten = [{ ...m0.dienstarten[0], id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
    m0.personen = [
      { ...A.zugangsPerson("leitung", e1, 1), id: "l9", vorname: "Laura", nachname: "L9", personalnummer: "9009", rolle: "leitung", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }], angelegtAm: "2026-01-01T00:00:00.000Z" },
      { ...A.zugangsPerson("leitung", e1, 2), id: "l7", vorname: "Lukas", nachname: "L7", personalnummer: "9007", rolle: "leitung", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }], angelegtAm: "2026-01-01T00:00:00.000Z" },
    ];
    m0.einstempeln = { "l9|2027-04-01": { start: "06:02", startAm: "2027-04-01T04:02:00.000Z", ende: "14:01", endeAm: "2027-04-01T12:01:00.000Z" } };
    m0.erfassung = { "l9|2027-04-01": { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" } };
    m0.abweichungen = { "l9|2027-04-02": "F" };
    m0.abwesenheiten = []; m0.anfragen = []; m0.nachrichten = []; m0.monatsabschluss = {};
    m0.matrix = structuredClone(MATRIX_STD);
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m0] }, { durch: "Pruefung" });

    const tL9 = await tokenFuer(raum, "l9", "leitung", null);
    const tL7 = await tokenFuer(raum, "l7", "leitung", null);

    /* l9 stellt Korrekturantrag und Selbstauskunft in eigener Sache → beide erhalten klaerungBis */
    const ka = await anfrage("/api/korrektur-antrag", { token: tL9,
      rumpf: { datum: "2027-04-01", start: "05:55", ende: "14:30", pause: 30, grund: "Übergabe dauerte länger als geplant" } });
    expect(ka.status, ka.roh).toBe(200);
    expect(ka.antrag.klaerungBis).toBe("2027-06");
    const sa = await anfrage("/api/zeit-bestaetigen", { token: tL9,
      rumpf: { datum: "2027-04-02", start: "06:00", ende: "14:30", grund: "Spätere Übergabe nach Dienstende" } });
    expect(sa.status, sa.roh).toBe(200);
    expect(sa.eintrag.selbstauskunft.klaerungBis).toBe("2027-06");

    const mOffen = (await anfrage("/api/bestand", { methode: "GET", token: tL7 })).bestand.mandanten[0];
    const helferL7 = aktFuerTest(mOffen, tL7, []);
    const helferL9 = aktFuerTest(mOffen, tL9, []);

    /* Eigene Leitung (l9) sieht den Knopf nicht und wird vom Server mit 403 abgewiesen */
    expect(text(h(KorrekturAntraegeMod.KorrekturAntraege, { sitz: sitzAus(mOffen, "l9"), akt: helferL9.akt }))).not.toContain("Datenrettung beauftragen");
    expect(text(h(SelbstauskunftMod.SelbstauskunftFreigabe, { m: mOffen, ichId: "l9", sitz: sitzAus(mOffen, "l9"), onDatenrettung: helferL9.akt.datenrettungBeauftragen })))
      .not.toContain("Datenrettung beauftragen");
    const eigenAntrag = await mitFetchZuServer(tL9, () => SP.korrekturDatenrettungsauftrag({
      art: "antrag", personId: "l9", datum: "2027-04-01", antragId: ka.antrag.id, grund: GRUND_AUFTRAG,
    }).catch((e) => e));
    expect(eigenAntrag.status).toBe(403);
    expect(eigenAntrag.code).toBe("DATENRETTUNG_EIGENER_FALL");

    /* Fremde Leitung (l7) sieht „Datenrettung beauftragen“ bei beiden Fällen */
    expect(text(h(KorrekturAntraegeMod.KorrekturAntraege, { sitz: sitzAus(mOffen, "l7"), akt: helferL7.akt }))).toContain("Datenrettung beauftragen");
    expect(text(h(SelbstauskunftMod.SelbstauskunftFreigabe, { m: mOffen, ichId: "l7", sitz: sitzAus(mOffen, "l7"), onDatenrettung: helferL7.akt.datenrettungBeauftragen })))
      .toContain("Datenrettung beauftragen");

    /* l7 beauftragt beide über akt.datenrettungBeauftragen → Bestand nachgeladen → Hinweis sichtbar, Knopf weg */
    const rAntrag = await mitFetchZuServer(tL7, () => helferL7.akt.datenrettungBeauftragen({
      art: "antrag", personId: "l9", datum: "2027-04-01", antragId: ka.antrag.id, grund: GRUND_AUFTRAG,
    }));
    expect(rAntrag.ok).toBe(true);
    const rSelbst = await mitFetchZuServer(tL7, () => helferL7.akt.datenrettungBeauftragen({
      art: "selbstauskunft", personId: "l9", datum: "2027-04-02", antragId: sa.eintrag.selbstauskunft.id, grund: GRUND_AUFTRAG,
    }));
    expect(rSelbst.ok).toBe(true);
    expect(helferL7.getNachgeladen()).toBe(2);

    const mNach = helferL7.getMandant();
    const kaHtml = text(h(KorrekturAntraegeMod.KorrekturAntraege, { sitz: sitzAus(mNach, "l7"), akt: helferL7.akt }));
    expect(kaHtml).toContain("Datenrettungsauftrag vermerkt");
    expect(kaHtml).toContain(GRUND_AUFTRAG);
    expect(kaHtml).not.toContain("Datenrettung beauftragen");

    const saHtml = text(h(SelbstauskunftMod.SelbstauskunftFreigabe, { m: mNach, ichId: "l7", sitz: sitzAus(mNach, "l7"), onDatenrettung: helferL7.akt.datenrettungBeauftragen }));
    expect(saHtml).toContain("Datenrettungsauftrag vermerkt");
    expect(saHtml).toContain(GRUND_AUFTRAG);
    expect(saHtml).not.toContain("Datenrettung beauftragen");
  });
});

describe("W8-A: Stil- und Verdrahtungsschutz", () => {
  it("LohnfreigabeRechtEditor hat keine Inline-Stile, Form-/Farbliterale oder Übergänge", () => {
    const q = lies("src/komponenten/lohnvorbereitung.jsx");
    const editor = q.slice(q.indexOf("export function LohnfreigabeRechtEditor"));
    expect(editor).not.toMatch(/style=\{\{/);
    expect(editor).not.toMatch(/#[0-9a-f]{3,8}|rgba?\(|borderRadius|boxShadow|transition/i);
  });
  it("speicher.js gibt d.text || d.fehler inkl. status und code bei korrekturDatenrettungsauftrag weiter", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      fehler: "Keine Schreibberechtigung.", text: "Den Auftrag zur Datenrettung gibt nur die Leitung.", code: "DATENRETTUNG_TEST",
    }), { status: 403, headers: { "content-type": "application/json" } }));
    await expect(SP.korrekturDatenrettungsauftrag({ art: "antrag", personId: "l9", datum: "2027-03-10", antragId: "x", grund: GRUND_AUFTRAG }))
      .rejects.toMatchObject({ message: "Den Auftrag zur Datenrettung gibt nur die Leitung.", status: 403, code: "DATENRETTUNG_TEST" });
  });
});
