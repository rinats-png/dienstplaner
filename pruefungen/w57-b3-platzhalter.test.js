// zeit-ok: Tage relativ zur echten Uhr (Aktivierung vor 59/61 Tagen); kein fester Kalendertag.
/* ==========================================================================
   W57 — B-3 nach der Betreiberentscheidung 04.12.2026 Nr. 6
   (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04.md)

   (a) Platzhalterpersonen sind nicht personengebunden: Eine Sitzung aus einem Platzhaltercode (Selbststart, Rolle nicht
       Leitung, Person gesetzt — platzhalterZugang) trägt `platzhalter: true`; die P18-Wege (Veröffentlichen, Sofortweg,
       Entwurf, Planer-Übernahme, Aktivierung/Migration) behandeln sie wie eine Sitzung ohne Person (benutzerkennung-fehlt
       bzw. keine-berechtigung). Ein persönlicher Code (Leitung) bleibt personengebunden.
   (b) Ab Tag 61 nach der Aktivierung des Entwurfsmodells im Betrieb: Hinweis an die Leitung (Mitteilung nur in der App)
       und Ausweis in der Inventur (/lage) — kein automatischer Entzug, kein neuer Zugangsweg.
   Der Schalter ENTWURFSMODELL_AN bleibt aus; die P18-Prüfungen übergeben `an = true` nur als Argument.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

let wurzel, getStore, starten, daten, lage, bestandLesen, bestandSchreiben, alleKonten, betriebstag, sitzungLesen, sitzungAnlegen;
let veroeffentlichungPruefen, sofortAktion, entwurfSchreibenAktion, benutzerAus, sitzungFehler, PZ, UE;
let st, m;
const alt = {};
const laden = () => getStore({ name: "centric", consistency: "strong" });
let n = 0;
const herkunft = () => `10.57.${Math.floor(++n / 250) + 1}.${(n % 250) + 1}`;
const TAG = 86400000;

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_SELBSTSTART", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN"]) alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w57-b3-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w57-b3-nur-zum-pruefen-01";
  process.env.CENTRIC_SELBSTSTART = "true";
  delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ bestandLesen, bestandSchreiben } = await import("../server/lib/bestand.mjs"));
  ({ alleKonten } = await import("../server/lib/konten.mjs"));
  ({ betriebstag } = await import("../server/lib/betriebszeit.mjs"));
  ({ sitzungLesen, sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ veroeffentlichungPruefen } = await import("../server/lib/plan-veroeffentlichen.mjs"));
  ({ sofortAktion } = await import("../server/lib/plan-sofort.mjs"));
  ({ entwurfSchreibenAktion } = await import("../server/lib/plan-entwurf.mjs"));
  ({ benutzerAus } = await import("../server/lib/planer-verbessern-aktion.mjs"));
  ({ sitzungFehler } = await import("../server/lib/entwurfsmodell-aktivierung.mjs"));
  PZ = await import("../server/lib/platzhalter.mjs");
  UE = await import("../server/lib/b3-uebergang.mjs");
  starten = (await import("../server/funktionen/starten.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  lage = (await import("../server/funktionen/lage.mjs")).default;
  const a = await starten(new Request("http://127.0.0.1:3000/starten", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() },
    body: JSON.stringify(mitEinw({ name: "W57 B3 GmbH", branche: "pflege", rollen: ["subplaner"] })) }));
  st = await a.json();
  expect(a.status, JSON.stringify(st)).toBe(200);
  m = (await bestandLesen(laden(), st.raum)).bestand.mandanten[0];
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});

const tokenFuer = async (code) => {
  const a = await daten(new Request("http://127.0.0.1:3000/api/anmelden", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() }, body: JSON.stringify({ zugangscode: code }) }));
  const d = await a.json();
  expect(a.status, JSON.stringify(d)).toBe(200);
  return d.token;
};
const anmelden = async (code) => {
  const token = await tokenFuer(code);
  return sitzungLesen(new Request("http://127.0.0.1:3000/api/bestand", { headers: { authorization: `Bearer ${token}` } }));
};
const senden = async (pfad, token, rumpf) => {
  const a = await daten(new Request(`http://127.0.0.1:3000/api/${pfad}`, { method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": herkunft() },
    body: JSON.stringify(rumpf) }));
  return { status: a.status, d: await a.json().catch(() => ({})) };
};
const zugang = (rolle) => st.zugaenge.find((z) => z.rolle === rolle);
const sitzungZu = (rolle, person, extra = {}) => ({ bestand: st.raum, rolle, person, betrieb: 0, mandantId: m.id, name: rolle, ...extra });

describe("B-3 (a): Platzhalterpersonen sind nicht personengebunden", () => {
  it("die Anmeldung mit einem Platzhaltercode trägt platzhalter: true; der Leitungscode nicht", async () => {
    const sp = await anmelden(zugang("planer").code);
    expect(sp.person).toBeTruthy();                 // die Platzhalterperson bleibt Person der Sitzung (Sicht, eigene Daten)
    expect(sp.platzhalter).toBe(true);
    const sl = await anmelden(zugang("leitung").code);
    expect(sl.platzhalter).toBeUndefined();
    expect(PZ.personDerSitzung(sp)).toBeNull();
    expect(PZ.personDerSitzung(sl)).toBe(sl.person);
  });

  it("Veröffentlichen, Sofortweg, Entwurf: eine Platzhaltersitzung → benutzerkennung-fehlt (wie ohne Person)", async () => {
    const heute = betriebstag(new Date());
    const konten = Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === st.raum);
    for (const rolle of ["planer", "subplaner"]) {
      const p = konten.find((k) => k.rolle === rolle).person;
      const s = sitzungZu(rolle, p, { platzhalter: true });
      if (rolle === "planer") expect(veroeffentlichungPruefen(m, {}, { sitzung: s, heute }, true).daten.code).toBe("benutzerkennung-fehlt");
      expect((await sofortAktion({ store: laden(), sitzung: s, rumpf: {}, jetzt: new Date() }, true)).daten.code, rolle).toBe("benutzerkennung-fehlt");
      expect((await entwurfSchreibenAktion({ store: laden(), sitzung: s, rumpf: {}, jetzt: new Date() }, true)).daten.code, rolle).toBe("benutzerkennung-fehlt");
      /* Gegenprobe: dieselbe Person ohne Merkmal kommt bis zur Rumpfprüfung (persönlicher Zugang). */
      expect((await sofortAktion({ store: laden(), sitzung: sitzungZu(rolle, p), rumpf: {}, jetzt: new Date() }, true)).daten.code, rolle).toBe("anfrage-ungueltig");
    }
  });

  it("Planer-Übernahme und Aktivierung/Migration: keine Benutzerkennung, keine Berechtigung", () => {
    expect(benutzerAus(sitzungZu("planer", "p-x", { platzhalter: true }))).toBeNull();
    expect(benutzerAus(sitzungZu("planer", "p-x"))).toBe("p-x");
    const leitung = sitzungZu("leitung", "l-x", { zweifaktor: true });
    expect(sitzungFehler(leitung)).toBeNull();
    expect(sitzungFehler({ ...leitung, platzhalter: true })).toBe("keine-berechtigung");
  });

  it("kein neuer Zugangsweg: die Anmeldung ändert keinen Code", async () => {
    const vorher = JSON.stringify(Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === st.raum)
      .map(({ zuletzt: _z, ...k }) => k));
    await anmelden(zugang("planer").code);
    const nach = JSON.stringify(Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === st.raum)
      .map(({ zuletzt: _z, ...k }) => k));
    expect(nach).toBe(vorher);
  });
});

/* Nachtrag (Opus-Nachprüfung W57, MITTEL): die E-13-Bestätigung macht aus einer vorläufigen Änderung die verbindliche
   Mitteilung — Klasse „Veröffentlichen“. Ohne Personenbindung keine Bestätigung, keine Aufgabe an Platzhalterpersonen,
   keine Eigenbestätigung der eigenen Änderung. */
describe("B-3 Nachtrag: E-13-Bestätigung nur personengebunden", () => {
  const aufgabe = (id, an, von) => ({ id, personId: an, art: "planBestaetigen", titel: "t", text: "x", ziel: "pruef",
    quelle: { art: "vorlaeufig", nachricht: `orig-${id}`, personId: "p-betroffen", von, entwurf: false } });
  const betriebMit = (nachrichten) => ({ id: "m1", personen: [{ id: "p-l", rolle: "leitung" }, { id: "p-pl", rolle: "planer" },
    { id: "p-betroffen", rolle: "mitarbeiter" }], nachrichten });
  const ja = () => true;

  it("Platzhaltersitzung: 403 keine-berechtigung, bevor der Bestand gelesen wird; ohne Person ebenso", async () => {
    const { aufgabeEntscheidenAktion } = await import("../server/lib/plan-vorlaeufig-aktion.mjs");
    const leer = { get: async () => { throw new Error("nicht lesen"); } };
    for (const s of [sitzungZu("planer", "p-pl", { platzhalter: true }), sitzungZu("planer", null)]) {
      const r = await aufgabeEntscheidenAktion({ store: leer, sitzung: s, rumpf: { id: "n-1", entscheidung: "bestaetigen" },
        jetzt: new Date(), darfFreigeben: ja });
      expect(r.status).toBe(403);
      expect(r.daten.code).toBe("keine-berechtigung");
    }
  });

  it("keine Eigenbestätigung: wer die Änderung geschrieben hat, bestätigt sie nicht (auch nicht über eine zweite Kennung der Aufgabe)", async () => {
    const { aufgabeEntscheiden } = await import("../server/lib/plan-vorlaeufig.mjs");
    const m = betriebMit([aufgabe("n-a", "p-l", "p-l"), aufgabe("n-b", "p-l", "p-pl")]);
    const eigen = aufgabeEntscheiden(m, { id: "n-a", entscheidung: "bestaetigen", ich: "p-l", rolle: "leitung", darfFreigeben: ja, heute: "2026-12-04" });
    expect(eigen.absage && eigen.absage.daten.code).toBe("keine-berechtigung");
    const fremd = aufgabeEntscheiden(m, { id: "n-b", entscheidung: "bestaetigen", ich: "p-l", rolle: "leitung", darfFreigeben: ja, heute: "2026-12-04" });
    expect(fremd.absage).toBeUndefined();
    expect(fremd.ergebnis).toBe("bestaetigt");
  });

  it("Verteilung: keine Aufgabe an Platzhalterpersonen (Personen hinter einem Platzhaltercode)", async () => {
    const PV = await import("../server/lib/plan-vorlaeufig.mjs");
    const { platzhalterPersonen } = await import("../server/lib/zugangsinventur.mjs");
    const ohne = await platzhalterPersonen(laden(), st.raum);
    const konten = Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === st.raum);
    const planer = konten.find((k) => k.rolle === "planer").person;
    const leitung = konten.find((k) => k.rolle === "leitung").person;
    expect(ohne.has(String(planer))).toBe(true);
    expect(ohne.has(String(leitung))).toBe(false);
    const original = [{ id: "orig-1", personId: m.personen.find((p) => p.rolle === "subplaner").id, titel: "Dienst", text: "neu", tag: "2026-12-20" }];
    const darf = (r) => r === "leitung" || r === "planer";
    const mit = PV.vorlaeufigAufgaben(m, { ...m, nachrichten: [] }, original, "p-schreibt", { darfFreigeben: darf, heute: "2026-12-04", ohne });
    const an = mit.nachrichten.filter(PV.istAufgabe).map((x) => String(x.personId));
    expect(an).toContain(String(leitung));
    expect(an).not.toContain(String(planer));
    /* Der PUT-Weg (rechte.mjs, synchron) filtert danach in daten.mjs: neue Aufgaben an Platzhalterpersonen fallen weg. */
    const ohneFilter = PV.vorlaeufigAufgaben(m, { ...m, nachrichten: [] }, original, "p-schreibt", { darfFreigeben: darf, heute: "2026-12-04" });
    expect(ohneFilter.nachrichten.filter(PV.istAufgabe).map((x) => String(x.personId))).toContain(String(planer));
    const gefiltert = PV.aufgabenOhnePlatzhalter(m, ohneFilter, ohne);
    expect(gefiltert.filter(PV.istAufgabe).map((x) => String(x.personId))).toEqual(an);
    /* Gespeicherte Aufgaben bleiben (kein stilles Löschen im Altbestand). */
    expect(PV.aufgabenOhnePlatzhalter(ohneFilter, ohneFilter, ohne)).toBeNull();
  });
});

/* Nachtrag (Opus-Nachprüfung W57): Vier-Augen-Wege mit Platzhalter. Korrektur- und Selbstauskunftsentscheidung immer
   gesperrt; der Monatsabschluss wird nicht gesperrt (Selbststart-Betriebe planen mit dem Platzhaltercode der Planung —
   eine Sperre änderte ihr Verhalten), sondern protokolliert und als offene Entscheidung gemeldet. */
describe("B-3 Nachtrag: Vier-Augen-Wege aus einer Platzhaltersitzung", () => {
  it("Korrekturantrag und Selbstauskunft entscheiden: 403 mit Grund und Hinweis auf einen persönlichen Zugang", async () => {
    const t = await tokenFuer(zugang("planer").code);
    for (const pfad of ["korrektur-entscheiden", "selbstauskunft-entscheiden"]) {
      const r = await senden(pfad, t, { entscheidung: "genehmigt", id: "x", personId: "y", datum: "2026-12-01" });
      expect(r.status, pfad).toBe(403);
      expect(r.d.code, pfad).toBe("platzhalter-zugang");
      expect(r.d.text, pfad).toMatch(/persönlich/);
    }
    /* Gegenprobe: der persönliche Leitungscode kommt an der Sperre vorbei (Fehler danach aus der Sache, nicht 403). */
    const tl = await tokenFuer(zugang("leitung").code);
    for (const pfad of ["korrektur-entscheiden", "selbstauskunft-entscheiden"]) {
      const r = await senden(pfad, tl, { entscheidung: "genehmigt", id: "x", personId: "y", datum: "2026-12-01" });
      expect(r.d.code, pfad).not.toBe("platzhalter-zugang");
    }
  });

  /* W67 (Opus-Review R9, HOCH): Die Stempelkorrektur ist wie die Korrekturentscheidung ein Vier-Augen-Weg — aus einer
     Platzhaltersitzung bliebe eine Korrektur der eigenen echten Person über den gemeinsamen Code ungezählt. */
  it("Stempelkorrektur aus der Platzhaltersitzung: 403 platzhalter-zugang; der persönliche Leitungscode kommt an der Sperre vorbei", async () => {
    const t = await tokenFuer(zugang("planer").code);
    const rumpf = { personId: "y", datum: "2026-12-01", start: "06:00", ende: "14:00", grund: "Zeit laut Dienstbuch korrigiert" };
    const r = await senden("stempel-korrektur", t, rumpf);
    expect(r.status).toBe(403);
    expect(r.d.code).toBe("platzhalter-zugang");
    expect(r.d.text).toMatch(/persönlich/);
    const tl = await tokenFuer(zugang("leitung").code);
    const rl = await senden("stempel-korrektur", tl, rumpf);
    expect(rl.d.code).not.toBe("platzhalter-zugang");
  });

  it("Monatsabschluss aus der Platzhaltersitzung: gesperrt (Nachtrag W79 F1, Entscheidung 04.12.2026 15:00), mit Spur", async () => {
    /* Bis W79 war der Abschluss aus einer Platzhaltersitzung offen (B-3) und nur im Protokoll vermerkt. F1 sperrt ihn:
       403 ABSCHLUSS_PERSON_FEHLT, nichts abgeschlossen, Spur „keine personengebundene Sitzung“ (pruefungen/w79-f1-abschluss-platzhalter.test.js). */
    const t = await tokenFuer(zugang("planer").code);
    const heute = betriebstag(new Date());
    const vm = new Date(Date.UTC(+heute.slice(0, 4), +heute.slice(5, 7) - 2, 15)).toISOString().slice(0, 7);
    const r = await senden("monatsabschluss", t, { aktion: "abschliessen", monat: vm, trotzPrueffaellen: true });
    expect(r.status, JSON.stringify(r.d)).toBe(403);
    expect(r.d.code).toBe("ABSCHLUSS_PERSON_FEHLT");
    expect(((await bestandLesen(laden(), st.raum)).bestand.mandanten[0].monatsabschluss || {})[vm]).toBeUndefined();
    const spur = getStore({ name: "centric-spur" });
    const { blobs } = await spur.list({ prefix: `${heute.slice(0, 4)}` });
    const zeilen = [];
    for (const b of blobs) { const z = await spur.get(b.key, { type: "json" }); zeilen.push(...(Array.isArray(z) ? z : [z])); }
    expect(zeilen.filter((z) => z && typeof z.zusatz === "string" && z.zusatz.startsWith(`Monatsabschluss ${vm} abgeschlossen`))).toHaveLength(0);
    expect(zeilen.some((z) => z && typeof z.zusatz === "string" && z.zusatz === `Monatsabschluss abschliessen ${vm}: keine personengebundene Sitzung`)).toBe(true);
  });
});

describe("B-3 (b): ab Tag 61 Hinweis an die Leitung und Ausweis in der Inventur, kein Entzug", () => {
  const aktivieren = async (vorTagen) => {
    const g = await bestandLesen(laden(), st.raum);
    const b = g.bestand;
    const mm = b.mandanten[0];
    /* Mittag (Berlin) des Kalendertags vor `vorTagen` Tagen: der Tag der Frist hängt nicht an der Uhrzeit des Laufs. */
    const tag = new Date(Date.parse(`${betriebstag(new Date())}T12:00:00Z`) - vorTagen * TAG).toISOString().slice(0, 10);
    const am = `${tag}T11:00:00.000Z`;
    const neu = { ...mm, einstellungen: { ...mm.einstellungen, entwurfsmodell: { aktiv: true, am, von: "x", verlauf: [{ aktion: "aktiviert", am, von: "x" }] } } };
    await bestandSchreiben(laden(), st.raum, { ...b, mandanten: [neu] }, { durch: "Pruefung" });
  };
  const leitungen = (mm) => mm.personen.filter((p) => p.rolle === "leitung").map((p) => p.id);

  it("Tag der Übergangsfrist: erst ab Tag 61 fällig; ohne Aktivierung nie", () => {
    const jetzt = Date.now();
    const mit = (tage, aktiv = true) => ({ einstellungen: { entwurfsmodell: { aktiv, am: new Date(jetzt - tage * TAG).toISOString() } } });
    expect(UE.UEBERGANG_TAGE).toBe(60);
    expect(UE.uebergangTag(mit(0), jetzt)).toBe(1);
    expect(UE.uebergangFaellig(mit(90, false), jetzt)).toBe(false);
    expect(UE.uebergangTag({ einstellungen: {} }, jetzt)).toBeNull();
  });

  /* Nachtrag (Opus-Nachprüfung W57, NIEDRIG): der Tag ist ein Kalendertag in Europe/Berlin — nicht 24-Stunden-Blöcke
     ab der Aktivierung, nicht der UTC-Tag. Feste Zeitpunkte statt „vor 59,5 / 60 Tagen“ (die hingen an der Uhrzeit). */
  it("Kalendertag Europe/Berlin: Tag 1 = Berliner Tag der Aktivierung; Tag 61 ab Mitternacht Berlin", () => {
    const mit = (am) => ({ einstellungen: { entwurfsmodell: { aktiv: true, am } } });
    const ms = (s) => Date.parse(s);
    /* Aktivierung 06.10. 23:00 Berlin (Sommerzeit). 05.12. 08:00 Berlin: 59 Tage 10 Stunden später, aber Kalendertag 61. */
    expect(UE.uebergangTag(mit("2026-10-06T21:00:00.000Z"), ms("2026-12-05T07:00:00.000Z"))).toBe(61);
    expect(UE.uebergangFaellig(mit("2026-10-06T21:00:00.000Z"), ms("2026-12-05T07:00:00.000Z"))).toBe(true);
    /* 04.12. 23:59 Berlin: noch Tag 60. */
    expect(UE.uebergangTag(mit("2026-10-06T21:00:00.000Z"), ms("2026-12-04T22:59:00.000Z"))).toBe(60);
    expect(UE.uebergangFaellig(mit("2026-10-06T21:00:00.000Z"), ms("2026-12-04T22:59:00.000Z"))).toBe(false);
    /* Aktivierung 05.10. 22:30 UTC = 06.10. 00:30 Berlin: Tag 1 ist der 06.10. (UTC-Tag wäre der 05.10. → hier 62). */
    expect(UE.uebergangTag(mit("2026-10-05T22:30:00.000Z"), ms("2026-12-05T10:00:00.000Z"))).toBe(61);
    expect(UE.uebergangTag(mit("2026-10-05T22:30:00.000Z"), ms("2026-10-06T10:00:00.000Z"))).toBe(1);
  });

  it("Tag 60: kein Hinweis; Tag 61: Mitteilung an jede aktive Leitung (nur App), einmal; Codes bleiben unverändert", async () => {
    const konten0 = JSON.stringify(Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === st.raum));
    await aktivieren(59);
    expect((await UE.uebergangLauf(laden(), { jetzt: new Date() })).gemeldet).toBe(0);
    await aktivieren(61);
    const r = await UE.uebergangLauf(laden(), { jetzt: new Date() });
    const mm = (await bestandLesen(laden(), st.raum)).bestand.mandanten[0];
    const n1 = mm.nachrichten.filter((x) => x.art === "zugangUebergang");
    expect(n1.map((x) => x.personId).sort()).toEqual(leitungen(mm).sort());
    expect(r.gemeldet).toBe(n1.length);
    for (const x of n1) {
      expect(x.id).toMatch(/^n-b3uebergang-/);
      expect(x.text).toMatch(/nicht entzogen|bleiben gültig/);
      expect(x.text).not.toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}/);   // kein Code im Text
    }
    const { nurVomServer } = await import("../server/lib/mitteilungen.mjs");
    expect(nurVomServer(n1[0])).toBe(true);
    const { gewuenscht } = await import("../server/lib/versand.mjs");
    expect(gewuenscht({}, "zugangUebergang")).toEqual({ mail: false, push: false });
    /* quelle setzt der Server — die Mitteilung ist damit gegen Änderungen vom Client geschützt. */
    for (const x of n1) expect(x.quelle).toEqual({ art: "b3uebergang" });
    const { mitteilungenVorfiltern } = await import("../server/lib/mitteilungen.mjs");
    const gefaelscht = { ...mm, nachrichten: mm.nachrichten.map((x) => (x.art === "zugangUebergang"
      ? { ...x, titel: "anders", text: "anders", quelle: { art: "anders" }, gelesen: true } : x)) };
    const vf = mitteilungenVorfiltern(mm, gefaelscht).mandant.nachrichten.filter((x) => x.art === "zugangUebergang");
    for (const x of vf) {
      const orig = n1.find((y) => y.id === x.id);
      expect({ ...x, gelesen: orig.gelesen }).toEqual(orig);                 // nur „gelesen“ darf der Client ändern
    }
    /* Einmalig über eine eigene Marke im Betrieb (Serverfeld), nicht über die gespeicherten Mitteilungen. */
    const marke = mm.einstellungen.entwurfsmodell.uebergangGemeldet;
    expect(marke).toEqual({ am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), fuer: mm.einstellungen.entwurfsmodell.am });
    const { entwurfsmodellAusGespeichert } = await import("../server/lib/rechte.mjs");
    const ohneMarke = { ...mm, einstellungen: { ...mm.einstellungen, entwurfsmodell: { aktiv: true, am: mm.einstellungen.entwurfsmodell.am } } };
    expect(entwurfsmodellAusGespeichert(mm, ohneMarke).einstellungen.entwurfsmodell.uebergangGemeldet).toEqual(marke);
    /* Ein zweiter Lauf meldet nichts doppelt — auch nicht, wenn die Mitteilungen inzwischen gelöscht sind. */
    expect((await UE.uebergangLauf(laden(), { jetzt: new Date() })).gemeldet).toBe(0);
    {
      const g = await bestandLesen(laden(), st.raum);
      const m0 = g.bestand.mandanten[0];
      await bestandSchreiben(laden(), st.raum, { ...g.bestand, mandanten: [{ ...m0,
        nachrichten: m0.nachrichten.filter((x) => x.art !== "zugangUebergang") }] }, { durch: "Pruefung" });
    }
    expect((await UE.uebergangLauf(laden(), { jetzt: new Date() })).gemeldet).toBe(0);
    /* Kein automatischer Entzug: alle Codes des Raums wie vorher. */
    expect(JSON.stringify(Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === st.raum))).toBe(konten0);
  });

  it("Inventur (/lage): der Betrieb trägt Tag und Fälligkeit, ohne Codes, Namen oder Personenkennungen", async () => {
    await aktivieren(61);
    const token = (await sitzungAnlegen({ bestand: st.raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0 }, 600000)).token;
    const a = await lage(new Request("http://127.0.0.1:3000/lage?tage=1", { headers: { authorization: `Bearer ${token}`, "x-forwarded-for": herkunft() } }), {});
    expect(a.status).toBe(200);
    const inv = (await a.json()).zugangsinventur;
    const b = inv.betriebe.find((x) => x.raum === st.raum);
    expect(b.mitPlatzhalter).toBeGreaterThan(0);
    expect(b.uebergang).toEqual({ tag: 62, faellig: true });
    expect(inv.summe.uebergangFaellig).toBeGreaterThanOrEqual(1);
    const roh = JSON.stringify(inv);
    for (const z of st.zugaenge) expect(roh).not.toContain(z.code);
    for (const p of m.personen) expect(roh).not.toContain(`"${p.id}"`);
  });
});
