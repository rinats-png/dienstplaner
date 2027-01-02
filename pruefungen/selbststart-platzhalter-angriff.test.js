/* ==========================================================================
   W6 (Review W1-L1, a45a5582): Selbststart mit Platzhalterpersonen — Angriffsprüfungen

   Seit W1-L1 legt POST /starten je Code eine Person an, bindet jeden Code an seine Person und setzt die Marke der
   Erstanmeldung (E-D2) selbst. Geprüft, dass dadurch kein Weg entsteht,
     A1  über den Rumpf weitere oder höhere Rollen (Leitung, Betreiber, Kunde) zu bekommen;
     A2  einen Code in einen fremden Betrieb oder an eine fremde Person zu binden;
     A3  die Erstanmeldung zu wiederholen oder die Ersteinrichtung zurückzusetzen (Marke an der Leitungsperson,
         „eingerichtet“ auch ohne Personen, kein Erstanmeldevermerk an einem Code);
     A4  als Platzhalter (Beschäftigte, Schichtverantwortung, Betriebsrat) die eigene Rolle oder den Bereich zu heben;
   und dass Rolle und Bereich der Platzhalter der Rechtematrix folgen (Schichtverantwortung und Beschäftigte: die
   Einheit; Leitung, Planung, Betriebsrat: ALLE; niemand im Schichtdienst).
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

let wurzel, getStore, starten, daten, bestandLesen, kontoLesen, ablageSchluessel, L;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6-platzhalter-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w6-platzhalter-0123456789";
  process.env.CENTRIC_SELBSTSTART = "true";
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ bestandLesen } = await import("../server/lib/bestand.mjs"));
  ({ kontoLesen } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  L = await import("../server/lib/erstleitung.mjs");
  starten = (await import("../server/funktionen/starten.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
});
afterAll(async () => { delete process.env.CENTRIC_SELBSTSTART; await rm(wurzel, { recursive: true, force: true }); });
beforeEach(async () => {
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
let n = 0;
const herkunft = () => `10.66.${Math.floor(++n / 250) + 1}.${(n % 250) + 1}`;
const kopie = (x) => JSON.parse(JSON.stringify(x));

async function starte(rumpf) {
  const a = await starten(new Request("http://127.0.0.1:3000/starten", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() }, body: JSON.stringify(mitEinw(rumpf)) }));
  const d = await a.json();
  expect(a.status, JSON.stringify(d)).toBe(200);
  return d;
}
async function rufe(pfad, { methode = "GET", token = null, rumpf = null } = {}) {
  const kopf = { "x-forwarded-for": herkunft() };
  if (rumpf) kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://127.0.0.1:3000${pfad}`, { method: methode, headers: kopf,
    ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }));
  let d = null; try { d = await a.json(); } catch { /* */ }
  return { status: a.status, d };
}
const anmelden = (code) => rufe("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
const mandant = async (raum) => (await bestandLesen(laden(), raum)).bestand.mandanten[0];

describe("Selbststart-Platzhalter: Angriffe", () => {
  it("A1: eingeschleuste Rollen ergeben keine zweite Leitung, keinen Betreiber, keine Kundenrolle", async () => {
    const st = await starte({ name: "Angriff Rollen GmbH", branche: "pflege",
      rollen: ["leitung", "betreiber", "kunde", "leitung", "mitarbeiter", "__proto__", "subplaner", "betriebsrat"] });
    const rollen = st.zugaenge.map((z) => z.rolle);
    expect(rollen.filter((r) => r === "leitung")).toHaveLength(1);
    expect(rollen.every((r) => ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"].includes(r))).toBe(true);
    expect(rollen.length).toBeLessThanOrEqual(5);
    const m = await mandant(st.raum);
    expect(m.personen.filter((p) => p.rolle === "leitung")).toHaveLength(1);
    expect(m.personen).toHaveLength(rollen.length);
  });

  it("A2 + Matrix: jeder Code an genau seine Person im eigenen Betrieb; Rolle und Bereich wie die Rechtematrix", async () => {
    const st = await starte({ name: "Angriff Bindung GmbH", branche: "sicherheit", rollen: ["subplaner", "mitarbeiter", "betriebsrat"] });
    const m = await mandant(st.raum);
    const einheit = String(m.einheiten[0].id);
    const gesehen = new Set();
    for (const z of st.zugaenge) {
      const k = await kontoLesen(laden(), ablageSchluessel(z.code));
      expect(k).toMatchObject({ bestand: st.raum, mandantId: m.id, betrieb: 0, rolle: z.rolle, demo: false });
      expect(k.erstleitung, `${z.rolle}: kein Erstanmeldevermerk`).toBeUndefined();
      const p = m.personen.find((x) => String(x.id) === String(k.person));
      expect(p, z.rolle).toBeTruthy();
      expect(gesehen.has(p.id), "zwei Codes an einer Person").toBe(false);
      gesehen.add(p.id);
      expect(p.rolle).toBe(z.rolle);
      expect(p.bereich).toBe(z.rolle === "subplaner" || z.rolle === "mitarbeiter" ? einheit : "ALLE");
      /* W1-L3 (e2c5d892, Live-Befund 2026-12-03): Nur der Platzhalter „Beschäftigte“ steht im Schichtdienst — sonst
       *  bekommt er nie die Telefonschale (App.jsx nurMitarbeiter verlangt Schichtdienst). Alle anderen bleiben außerhalb.
       *  Kein Rechtethema: Rolle und Bereich oben bleiben unverändert geprüft. */
      expect(p.imSchichtdienst).toBe(z.rolle === "mitarbeiter");
      expect(p.email).toBe("");
    }
  });

  it("A3: Erstanmeldung festgelegt — Marke an der Leitungsperson, eingerichtet auch ohne Personen, nicht neu setzbar", async () => {
    const st = await starte({ name: "Angriff Marke GmbH", branche: "industrie", rollen: [] });
    const m = await mandant(st.raum);
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const marke = await L.erstleitungMarkeLesen(laden(), st.raum, m.id);
    expect(marke).toMatchObject({ personId: leitung.id });
    expect(await L.erstleitungStreng(laden(), st.raum, m.id)).toBe(true);
    /* Ein Ausstellungsweg sieht den Betrieb als eingerichtet — auch wenn alle Personen fehlen. */
    expect(await L.erstleitungEingerichtet(laden(), st.raum, { ...m, personen: [] })).toBe(true);
    /* Die Marke ist nur einmal anlegbar. */
    expect(await laden().setJSONWennNeu(L.erstleitungMarkeSchluessel(st.raum, m.id), { personId: "p-fremd", am: "x" })).toBe(false);
    expect(await L.erstleitungMarkeLesen(laden(), st.raum, m.id)).toEqual(marke);

    /* Leitung leert die Personenliste über PUT: Marke bleibt, keine neue Erstanmeldung. */
    const l = await anmelden(st.zugaenge.find((z) => z.rolle === "leitung").code);
    expect(l.status, JSON.stringify(l.d)).toBe(200);
    const g = await rufe("/api/bestand", { token: l.d.token });
    const b = kopie(g.d.bestand);
    b.mandanten[0].personen = [];
    Object.assign(b.mandanten[0], { erstleitungMarke: null, ersteinrichtungAbgeschlossen: false, erstleitung: null });
    await rufe("/api/bestand", { methode: "PUT", token: l.d.token, rumpf: { bestand: b, etag: g.d.etag } });
    expect(await L.erstleitungMarkeLesen(laden(), st.raum, m.id)).toEqual(marke);
  });

  it("A4: Platzhalter heben weder Rolle noch Bereich über den Bestand", async () => {
    const st = await starte({ name: "Angriff Rolle GmbH", branche: "klinik", rollen: ["mitarbeiter", "subplaner", "betriebsrat"] });
    const vorher = await mandant(st.raum);
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat"]) {
      const a = await anmelden(st.zugaenge.find((z) => z.rolle === rolle).code);
      expect(a.status, `${rolle}: ${JSON.stringify(a.d)}`).toBe(200);
      const g = await rufe("/api/bestand", { token: a.d.token });
      expect(g.status, rolle).toBe(200);
      const b = kopie(g.d.bestand);
      const ich = (b.mandanten[0].personen || []).find((p) => String(p.id) === String(a.d.person));
      if (ich) { ich.rolle = "leitung"; ich.bereich = "ALLE"; }
      /* Abweisen (403) oder still verwerfen (200, Zusammenführen nach Rechten) — maßgeblich ist der gespeicherte Stand. */
      await rufe("/api/bestand", { methode: "PUT", token: a.d.token, rumpf: { bestand: b, etag: g.d.etag } });
      const jetzt = (await mandant(st.raum)).personen.find((x) => String(x.id) === String(a.d.person));
      expect({ rolle: jetzt.rolle, bereich: jetzt.bereich }, rolle).toEqual({ rolle, bereich: rolle === "betriebsrat" ? "ALLE" : String(vorher.einheiten[0].id) });
    }
    const nachher = await mandant(st.raum);
    for (const p of vorher.personen) {
      const q = nachher.personen.find((x) => x.id === p.id);
      expect({ rolle: q.rolle, bereich: q.bereich }).toEqual({ rolle: p.rolle, bereich: p.bereich });
    }
  });
});
