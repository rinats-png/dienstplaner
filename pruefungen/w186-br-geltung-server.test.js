/* ==========================================================================
   W186 = F32 (Betreiberentscheidung 2026-12-05 11:00): Der Server begrenzt die Daten eines Betriebsrats OHNE
   Personenbindung auf seinen Geltungsbereich (server/lib/sicht.mjs brGeltungFiltern) — nur in der Antwort.

   - Eindeutige Einheit (brGeltung, F26/W171): Personen, die je der Einheit angehörten, dazu die Mitglieder des Betriebsrats
     (Sitzungsperson der Oberfläche); Einträge einer Person tagesgenau nur an Tagen in der Einheit.
   - Betriebsweit ausdrücklich eingeräumt („ALLE“): wie bisher, ungefiltert.
   - Nicht eindeutig (keine, unbekannte, fremde Einheit): keine Erweiterung — keine Einzelpersonendaten (minimal).
   - Unverändert: personengebundener Betriebsrat, alle anderen Rollen, die Aggregate (bestaetigungen), nichts gespeichert.
   Über HTTP (GET /api/bestand) und den Teilweg (Versionen aus derselben Sicht; Schreiben bleibt dem Betriebsrat verwehrt).
   Nur synthetische Daten (Demobestand, Temp-Ordner), feste Uhr.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { zugehoerigkeitsAbschnitte, brGeltungFiltern, BR_BETRIEBSWEIT } from "../server/lib/sicht.mjs";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";

/* Korrektur (c): Die Begrenzung steht hinter CENTRIC_BR_GELTUNG_SERVER (Vorgabe aus); diese Datei prüft sie eingeschaltet,
   das Verhalten ohne Schalter prüft w186-br-geltung-korrektur.test.js. */
beforeAll(() => { process.env.CENTRIC_BR_GELTUNG_SERVER = "true"; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { delete process.env.CENTRIC_BR_GELTUNG_SERVER; vi.useRealTimers(); });

const kopie = (x) => JSON.parse(JSON.stringify(x));
const ROH = demobestand();
const M0 = ROH.mandanten[0];
const EA = M0.einheiten[1].id;
const EB = M0.einheiten[0].id;
const FREMD_E = ROH.mandanten[1].einheiten[0].id;
const BR = M0.personen.find((p) => p.rolle === "betriebsrat" && p.status === "aktiv");
const ID = new Set(M0.personen.map((p) => String(p.id)));
const PERSON = new Map(M0.personen.map((p) => [String(p.id), p]));
const gremium = (p) => p && p.rolle === "betriebsrat";
/** Gehört p am Tag t (oder irgendwann, ohne t) der Einheit e an? Erwartung unabhängig vom Prüfling. */
function inE(p, e, t) {
  const z = zugehoerigkeitsAbschnitte(p);
  if (!z) return String(p.bereich) === String(e);
  return z.some((x) => x.einheitId === String(e) && (!t || (x.von <= t && x.bis >= t)));
}
const sicht = (sitzung, roh = ROH) => bestandFuerAntwort(kopie(roh), { betrieb: 0, ...sitzung });
const br = (einheit, extra = {}) => sicht({ rolle: "betriebsrat", person: null, einheit, ...extra }).mandanten[0];

function geltungPruefen(m, e) {
  for (const p of m.personen) expect(inE(PERSON.get(String(p.id)), e) || gremium(PERSON.get(String(p.id))), p.id).toBe(true);
  for (const k of Object.keys(m.abweichungen)) {
    const [pid, tag] = k.split("|");
    if (ID.has(pid)) expect(inE(PERSON.get(pid), e, tag), k).toBe(true);
  }
  for (const a of m.abwesenheiten) if (ID.has(String(a.personId))) expect(inE(PERSON.get(String(a.personId)), e), a.id).toBe(true);
}

describe("W186 F32: Daten des Betriebsrats ohne Person im Geltungsbereich (Server)", () => {
  it("Vorbedingung: beide Einheiten haben eigene Personen, Einträge und Abwesenheiten", () => {
    const nur = (e) => M0.personen.filter((p) => !gremium(p) && inE(p, e) && !inE(p, e === EA ? EB : EA));
    expect(nur(EA).length).toBeGreaterThan(1);
    expect(nur(EB).length).toBeGreaterThan(1);
    expect(Object.keys(M0.abweichungen).length).toBeGreaterThan(10);
    expect(M0.abwesenheiten.length).toBeGreaterThan(2);
  });
  for (const [name, e, anders] of [["Einheit A", EA, EB], ["Einheit B", EB, EA]]) {
    it(`${name}: nur Personen und Tage der Einheit, Personen nur der anderen Einheit fehlen`, () => {
      const m = br(e);
      expect(m.sichtGeltung).toEqual({ einheit: e });
      geltungPruefen(m, e);
      const ids = new Set(m.personen.map((p) => String(p.id)));
      for (const p of M0.personen.filter((x) => !gremium(x) && inE(x, anders) && !inE(x, e))) {
        expect(ids.has(String(p.id)), p.id).toBe(false);
        expect(JSON.stringify(m)).not.toContain(`"${p.id}|`);
      }
      for (const p of M0.personen.filter((x) => inE(x, e))) expect(ids.has(String(p.id)), p.id).toBe(true);
      const erwartet = Object.keys(M0.abweichungen).filter((k) => { const [pid, tag] = k.split("|"); return !ID.has(pid) || inE(PERSON.get(pid), e, tag); });
      expect(Object.keys(m.abweichungen).sort()).toEqual(erwartet.sort());
      expect(m.abwesenheiten.length).toBe(M0.abwesenheiten.filter((a) => inE(PERSON.get(String(a.personId)), e)).length);
      expect(m.abwesenheiten.length).toBeLessThan(M0.abwesenheiten.length);
    });
  }
  it("„ALLE“ (ausdrücklich betriebsweit): wie bisher — alle Personen, alle Einträge, keine Filterung", () => {
    expect(BR_BETRIEBSWEIT).toBe("ALLE");
    const m = br("ALLE");
    expect(m.personen.map((p) => p.id)).toEqual(M0.personen.map((p) => p.id));
    expect(m.abweichungen).toEqual(M0.abweichungen);
    expect(m.abwesenheiten.length).toBe(M0.abwesenheiten.length);
    expect(m.sichtGeltung).toEqual({ einheit: "ALLE" });             // W197: betriebsweit eingeräumt, Anzeige aller Einheiten; Daten wie oben
  });
  it("nicht eindeutig (keine, leer, unbekannt, fremde Einheit, doppelt): keine Einzelpersonendaten, nur das Gremium", () => {
    const doppelt = kopie(ROH);
    doppelt.mandanten[0].einheiten.push({ ...doppelt.mandanten[0].einheiten[1] });
    const faelle = [[undefined], [null], [""], ["e_gibt_es_nicht"], [FREMD_E], [["x"]], [EA, doppelt]];
    for (const [einheit, roh] of faelle) {
      const m = sicht({ rolle: "betriebsrat", person: null, einheit }, roh).mandanten[0];
      const t = JSON.stringify(einheit);
      expect(m.sichtGeltung, t).toEqual({ einheit: null });
      for (const p of m.personen) expect(gremium(PERSON.get(String(p.id))), `${t} ${p.id}`).toBe(true);
      for (const k of Object.keys(m.abweichungen)) expect(ID.has(k.split("|")[0]), `${t} ${k}`).toBe(false);
      for (const a of m.abwesenheiten) expect(ID.has(String(a.personId)), t).toBe(false);
    }
  });
  it("Aggregate und Stammdaten ohne Personenbezug bleiben (Informationsrechte): Bestätigungen, Dienstarten, Einheiten", () => {
    const alle = br("ALLE");
    for (const e of [EA, null, "e_gibt_es_nicht"]) {
      const m = br(e);
      expect(m.bestaetigungen).toEqual(alle.bestaetigungen);
      expect(m.dienstarten).toEqual(alle.dienstarten);
      expect(m.einheiten).toEqual(alle.einheiten);
      expect(m.monatsabschluss).toEqual(alle.monatsabschluss);
    }
  });
  it("tagesgenau: eine Person, die mitten im Monat in die Einheit wechselt, nur an den Tagen dort", () => {
    const roh = kopie(ROH);
    const m0 = roh.mandanten[0];
    const x = m0.personen.find((p) => !gremium(p) && inE(p, EB) && !inE(p, EA));
    x.zugehoerigkeit = [{ ab: "2020-01-01", einheitId: EB }, { ab: "2026-09-15", einheitId: EA }];
    m0.abweichungen[`${x.id}|2026-09-10`] = "F"; m0.abweichungen[`${x.id}|2026-09-20`] = "F";
    const m = sicht({ rolle: "betriebsrat", person: null, einheit: EA }, roh).mandanten[0];
    expect(m.personen.map((p) => p.id)).toContain(x.id);
    expect(m.abweichungen).toHaveProperty(`${x.id}|2026-09-20`);
    expect(m.abweichungen).not.toHaveProperty(`${x.id}|2026-09-10`);
    const b = sicht({ rolle: "betriebsrat", person: null, einheit: EB }, roh).mandanten[0];
    expect(b.abweichungen).toHaveProperty(`${x.id}|2026-09-10`);
    expect(b.abweichungen).not.toHaveProperty(`${x.id}|2026-09-20`);
  });
  it("fremder Betrieb: Sitzung im Betrieb 1 mit Einheit von Betrieb 0 — nicht eindeutig, nichts aus Betrieb 0", () => {
    const a = sicht({ rolle: "betriebsrat", person: null, betrieb: 1, einheit: EA });
    expect(a.mandanten.map((m) => m.id)).toEqual([ROH.mandanten[1].id]);
    const m = a.mandanten[0];
    expect(m.sichtGeltung).toEqual({ einheit: null });
    const t = JSON.stringify(a);
    for (const p of M0.personen) expect(t).not.toContain(`"${p.id}"`);
    const g1 = new Set(ROH.mandanten[1].personen.filter(gremium).map((p) => String(p.id)));
    for (const p of m.personen) expect(g1.has(String(p.id))).toBe(true);
  });
  it("personengebundener Betriebsrat: unverändert (Einheit der Sitzung wirkt nicht, alle Personen)", () => {
    const a = sicht({ rolle: "betriebsrat", person: BR.id, einheit: EA });
    expect(a).toEqual(sicht({ rolle: "betriebsrat", person: BR.id }));
    expect(a.mandanten[0].personen.length).toBe(M0.personen.length);
    expect(a.mandanten[0]).not.toHaveProperty("sichtGeltung");
  });
  it("andere Rollen: unverändert, mit Einheit A, „ALLE“ und ohne gleich", () => {
    const mit = (r) => M0.personen.find((x) => x.rolle === r && x.status === "aktiv").id;
    for (const s of [{ rolle: "mitarbeiter", person: mit("mitarbeiter") }, { rolle: "subplaner", person: mit("subplaner") },
      { rolle: "planer", person: mit("planer") }, { rolle: "leitung", person: mit("leitung") }, { rolle: "kunde", person: null }]) {
      const ohne = sicht(s);
      expect(sicht({ ...s, einheit: EA }), s.rolle).toEqual(ohne);
      expect(sicht({ ...s, einheit: "ALLE" }), s.rolle).toEqual(ohne);
    }
    expect(sicht({ rolle: "leitung", person: mit("leitung") }).mandanten[0].abweichungen).toEqual(M0.abweichungen);
  });
  it("nur in der Antwort: der gespeicherte Bestand bleibt unberührt; brGeltungFiltern ist rein", () => {
    const roh = kopie(ROH);
    const vorher = JSON.stringify(roh);
    bestandFuerAntwort(roh, { betrieb: 0, rolle: "betriebsrat", person: null, einheit: EA });
    expect(JSON.stringify(roh)).toBe(vorher);
    const s = br("ALLE");
    const sv = JSON.stringify(s);
    brGeltungFiltern(s, M0, EA);
    expect(JSON.stringify(s)).toBe(sv);
  });
});

describe("W186 F32: über HTTP und den Teilweg", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, lesenGespeichert, teileVersionen, token = {};
  let nr = 0;
  async function anfrage(pfad, t, methode = "GET", rumpf) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.86.1.${nr % 250}`, authorization: `Bearer ${t}`,
      ...(methode === "GET" ? {} : { "content-type": "application/json" }) };
    const a = await imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }), {}));
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  }
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w186-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w186-0123456789";
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    ({ teileVersionen } = await import("../server/lib/teilweg.mjs"));
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const raum = "w186-br-geltung";
    lesenGespeichert = async () => (await B.bestandLesenStreng(getStore({ name: "centric", consistency: "strong" }), raum)).bestand;
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, G.personenAngleichen(kopie(ROH)), { durch: "Pruefung" });
    const S = { A: { einheit: EA }, B: { einheit: EB }, ALLE: { einheit: "ALLE" }, OHNE: { einheit: null }, UNBEKANNT: { einheit: "e_x" },
      FREMD: { einheit: FREMD_E } };
    for (const [k, s] of Object.entries(S))
      token[k] = (await sitzungAnlegen({ bestand: raum, name: k, betrieb: 0, mandantId: M0.id, rolle: "betriebsrat", person: null, ...s }, 2 * 3600 * 1000)).token;
    token.P = (await sitzungAnlegen({ bestand: raum, name: "P", betrieb: 0, mandantId: M0.id, rolle: "betriebsrat", person: BR.id, einheit: EA }, 2 * 3600 * 1000)).token;
  });
  afterAll(async () => { delete process.env.CENTRIC_TEILSPEICHERUNG; if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("GET /api/bestand: Einheit A/B gefiltert, ALLE und personengebunden vollständig, unklar ohne Einzelpersonen", async () => {
    const vorher = await lesenGespeichert();
    const r = {};
    for (const k of Object.keys(token)) { r[k] = await anfrage("/api/bestand", token[k]); expect(r[k].status, k).toBe(200); }
    const gespeichert = vorher.mandanten.find((m) => m.id === M0.id);
    geltungPruefen(r.A.bestand.mandanten[0], EA);
    geltungPruefen(r.B.bestand.mandanten[0], EB);
    expect(r.ALLE.bestand.mandanten[0].personen.length).toBe(gespeichert.personen.length);
    expect(r.P.bestand.mandanten[0].personen.length).toBe(gespeichert.personen.length);
    /* Die Oberfläche sagt zur begrenzten Sicht nur dann etwas, wenn der Server den Zuschnitt meldet (src/lib/br-geltung.js). */
    for (const k of Object.keys(token)) expect(r[k].brGeltungServer, k).toBe(true);
    for (const k of ["A", "B", "OHNE", "UNBEKANNT", "FREMD"]) expect(r[k].bestand.mandanten[0].sichtGeltung, k).toBeDefined();
    for (const k of ["OHNE", "UNBEKANNT", "FREMD"]) {
      const m = r[k].bestand.mandanten[0];
      for (const p of m.personen) expect(gremium(PERSON.get(String(p.id))), `${k} ${p.id}`).toBe(true);
      for (const key of Object.keys(m.abweichungen)) expect(ID.has(key.split("|")[0]), `${k} ${key}`).toBe(false);
    }
    expect(await lesenGespeichert()).toEqual(vorher);                // nichts gespeichert
  });
  /* Teilweg (WP-48.3): Der Betriebsrat nutzt ihn nicht (teilwegNutzbar) — er bekommt keine Versionen (auch keine Monatsscherbe,
     die fremde Einträge verriete), und ein Teilschreiben wird abgewiesen, ohne etwas zu speichern oder fremde Daten zu nennen. */
  it("Teilweg: keine Versionen für den Betriebsrat, Teilschreiben abgewiesen, nichts gespeichert, nichts Fremdes in der Antwort", async () => {
    const a = await anfrage("/api/bestand", token.A);
    expect(a.status).toBe(200);
    expect(a).not.toHaveProperty("teile");
    const vorher = await lesenGespeichert();
    for (const k of ["A", "ALLE", "OHNE"]) {
      const t = await anfrage("/api/bestand/teile", token[k], "POST", { format: 1, epoche: "x", durch: "Pruefung",
        kern: { name: { basis: "x", wert: "W186" } } });
      expect(t.status, k).toBeGreaterThanOrEqual(400);
      for (const p of M0.personen.filter((x) => !gremium(x))) expect(JSON.stringify(t), k).not.toContain(`"${p.id}`);
    }
    expect(await lesenGespeichert()).toEqual(vorher);
    void teileVersionen;
  });
});
