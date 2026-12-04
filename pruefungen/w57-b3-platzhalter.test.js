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
    body: JSON.stringify({ name: "W57 B3 GmbH", branche: "pflege", rollen: ["subplaner"] }) }));
  st = await a.json();
  expect(a.status, JSON.stringify(st)).toBe(200);
  m = (await bestandLesen(laden(), st.raum)).bestand.mandanten[0];
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});

const anmelden = async (code) => {
  const a = await daten(new Request("http://127.0.0.1:3000/api/anmelden", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() }, body: JSON.stringify({ zugangscode: code }) }));
  const d = await a.json();
  expect(a.status, JSON.stringify(d)).toBe(200);
  return sitzungLesen(new Request("http://127.0.0.1:3000/api/bestand", { headers: { authorization: `Bearer ${d.token}` } }));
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

describe("B-3 (b): ab Tag 61 Hinweis an die Leitung und Ausweis in der Inventur, kein Entzug", () => {
  const aktivieren = async (vorTagen) => {
    const g = await bestandLesen(laden(), st.raum);
    const b = g.bestand;
    const mm = b.mandanten[0];
    const am = new Date(Date.now() - vorTagen * TAG).toISOString();
    const neu = { ...mm, einstellungen: { ...mm.einstellungen, entwurfsmodell: { aktiv: true, am, von: "x", verlauf: [{ aktion: "aktiviert", am, von: "x" }] } } };
    await bestandSchreiben(laden(), st.raum, { ...b, mandanten: [neu] }, { durch: "Pruefung" });
  };
  const leitungen = (mm) => mm.personen.filter((p) => p.rolle === "leitung").map((p) => p.id);

  it("Tag der Übergangsfrist: erst ab Tag 61 fällig; ohne Aktivierung nie", () => {
    const jetzt = Date.now();
    const mit = (tage, aktiv = true) => ({ einstellungen: { entwurfsmodell: { aktiv, am: new Date(jetzt - tage * TAG).toISOString() } } });
    expect(UE.UEBERGANG_TAGE).toBe(60);
    expect(UE.uebergangTag(mit(0), jetzt)).toBe(1);
    expect(UE.uebergangFaellig(mit(59.5), jetzt)).toBe(false);   // Tag 60
    expect(UE.uebergangFaellig(mit(60), jetzt)).toBe(true);      // Tag 61
    expect(UE.uebergangFaellig(mit(90, false), jetzt)).toBe(false);
    expect(UE.uebergangTag({ einstellungen: {} }, jetzt)).toBeNull();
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
    /* Ein zweiter Lauf meldet nichts doppelt. */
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
