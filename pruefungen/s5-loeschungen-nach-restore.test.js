/* ==========================================================================
   S-5 (Betreiberentscheidung 2026-12-03, ENTSCHEIDUNG-SICHERUNG-2026-12-03.md): Nachweis, isoliert und mit
   synthetischen Daten, dass dokumentierte Löschungen jede Wiederherstellung überleben — In-App-Wiederherstellung UND
   Server-Restore (ältere Ablage, Start). Die neun Schritte der Entscheidung:
     1 synthetische Personen   2 Sicherungen   3 löschen/anonymisieren   4 ältere Sicherung zurückspielen
     5 Löschungen automatisch angewandt   6 weder in Oberfläche noch API verfügbar   7 der Rest vollständig
     8 Ausfall und Manipulation des Zustands   9 keine mandantenübergreifende Wirkung
   Schalter CENTRIC_LOESCHBUCH=true (nur hier; Vorgabe aus). Erfassen ist in NODE_ENV=test nur auf Wunsch an.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, cp, readFile, writeFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const R1 = "s5-raum-eins";
const R2 = "s5-raum-zwei";
let wurzel, zustand, laden, daten, B, G, LB, AUF, A, sitzungAnlegen;
let nr = 0;
const T = {};
const MARKE = "2026-12-01-08-00-00";

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.125.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
}

/* Schritt 1: synthetische Personen. Dieselbe Personenkennung „a1“ in zwei Betrieben und zwei Räumen (für Schritt 9). */
const person = (id, vorname, rolle = "mitarbeiter") => ({ id, vorname, nachname: `Probe${id}`, rolle, bereich: "e1",
  status: "aktiv", email: `${vorname.toLowerCase()}@example.org`, telefon: "0300000000", personalnummer: `PN-${id}`,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, branche: "pflege", bundesland: "BE", status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["F", "-"], anker: "2026-01-05", einstellungen: { ruhezeit: 11, maxFolge: 6 }, qualifikationen: [], personen,
  abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstempeln: {}, protokoll: [] });
const bestandEins = () => ({ version: 9, mandanten: [
  mandant("m1", [person("l1", "Leonie", "leitung"), person("a1", "Annegret"), person("a2", "Bertram"), person("a3", "Cordula")]),
  mandant("m2", [person("l2", "Ludger", "leitung"), person("a1", "Annegret")]) ] });
const bestandZwei = () => ({ version: 9, mandanten: [mandant("m1", [person("l1", "Leonie", "leitung"), person("a1", "Annegret")])] });

const roh = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
const p = (b, m, id) => b.mandanten.find((x) => x.id === m).personen.find((x) => x.id === id);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s5-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-s5-nachweis-0123456789abcdef";
  process.env.CENTRIC_LOESCHBUCH = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  AUF = await import("../server/lib/aufbewahrung.mjs");
  A = await import("../server/lib/accounts.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  LB.loeschbuchErfassungSetzen(true);
  for (const [raum, b] of [[R1, bestandEins()], [R2, bestandZwei()]])
    await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(b)), { durch: "S5" });
  const sitzung = async (raum, mandantId, betrieb, person) => (await sitzungAnlegen({ bestand: raum, name: "Leitung",
    rolle: "leitung", person, betrieb, mandantId, einheit: null }, 4 * 3600 * 1000)).token;
  T.L1 = await sitzung(R1, "m1", 0, "l1");
  T.L2 = await sitzung(R1, "m2", 1, "l2");
  T.R2 = await sitzung(R2, "m1", 0, "l1");
}, 120000);

afterAll(async () => {
  delete process.env.CENTRIC_LOESCHBUCH;
  LB.loeschbuchErfassungSetzen(undefined);
  LB.loeschbuchVergessen();
  for (const d of [wurzel, zustand, `${wurzel}-sicherung`, `${zustand}-alt`]) await rm(d, { recursive: true, force: true });
});

/** Anonymisiert eine Person über die Oberfläche (GET, anonymisieren wie ausgaben.js, PUT). */
async function anonymisierenUeberApi(token, id) {
  const g = await anfrage("/api/bestand", { token });
  expect(g.status, g.roh.slice(0, 200)).toBe(200);
  const b = structuredClone(g.bestand);
  const m = b.mandanten.find((x) => (x.personen || []).some((y) => y.id === id));
  m.personen = m.personen.map((x) => (x.id === id ? { ...AUF.anonymisiere(x), anonymSeit: "2026-12-03" } : x));
  const w = await anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "S5" } });
  expect(w.status, w.roh.slice(0, 300)).toBe(200);
}

describe("S-5: Löschungen überleben jede Wiederherstellung", { timeout: 180000 }, () => {
  let kontoId;
  let buchNachEinem;

  it("Schritte 1–3: Personen, Sicherungen (In-App und Server), dann anonymisieren, Löschlauf, Konto löschen", async () => {
    /* 1: Ausgangslage über die API sichtbar. */
    const g = await anfrage("/api/bestand", { token: T.L1 });
    expect(g.status, g.roh.slice(0, 200)).toBe(200);
    expect(JSON.stringify(g.bestand)).toContain("Annegret");
    /* Ein unbestätigtes, altes Konto (Selbstregistrierung), das der Löschlauf entfernt. */
    const k = await A.accountAnlegen(laden(), { email: "s5-konto@example.org" });
    kontoId = k.account.id;
    const { blobs } = await laden().list({ prefix: "account:" });
    for (const x of blobs) {
      const a = await laden().get(x.key, { type: "json" });
      if (a && a.id === kontoId)
        await laden().setJSON(x.key, { ...a, status: "eingeladen", testbetriebOffenSeit: "2026-01-01T00:00:00.000Z",
          erstellt: "2026-01-01T00:00:00.000Z", aktualisiert: "2026-01-01T00:00:00.000Z", passwort: null, emailVerifiziertAm: null });
    }
    /* 2: In-App-Sicherung von R1 und eine Server-Sicherung der ganzen Ablage. */
    await laden().setJSON(`sicherung:${R1}:${MARKE}`, await roh(R1), { metadata: { zeit: "2026-12-01T08:00:00.000Z", durch: "Leitung" } });
    await cp(wurzel, `${wurzel}-sicherung`, { recursive: true });
    /* 3: anonymisieren (Oberfläche), dann Löschlauf (Datenschutzlauf), dann das Konto löschen. */
    await anonymisierenUeberApi(T.L1, "a1");
    buchNachEinem = await readFile(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8");
    const jetzt = await B.bestandLesenStreng(laden(), R1);
    const b = structuredClone(jetzt.bestand);
    b.mandanten[0] = AUF.raeumen(b.mandanten[0], "2026-12-03").mandant;
    expect((await B.bestandSchreiben(laden(), R1, b, { erwarteterStand: jetzt.stand, durch: "Datenschutzlauf" })).ok).toBe(true);
    const weg = await A.unbestaetigteSelbstregistrierungenLoeschen(laden(), { jetzt: () => Date.parse("2027-06-01T00:00:00Z") });
    expect(weg.geloescht).toBeGreaterThanOrEqual(1);
    /* Das Buch kennt die Löschungen — ohne Namen, Adressen oder Kennungen im Klartext. */
    const buchText = await readFile(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8");
    const buch = JSON.parse(buchText);
    expect(buch.eintraege.map((e) => e.art).sort()).toEqual(["konto", "loeschlauf", "person"]);
    /* Kurze Kennungen kämen zufällig in Hexwerten vor — geprüft wird deshalb jeder Wert einzeln. */
    const werte = [];
    const sammeln = (x) => { if (typeof x === "string") werte.push(x); else if (x && typeof x === "object") Object.values(x).forEach(sammeln); };
    sammeln(buch);
    for (const geheim of ["a1", "m1", R1, kontoId]) expect(werte).not.toContain(geheim);
    for (const geheim of ["Annegret", R1, kontoId, "s5-konto@example.org"]) expect(buchText).not.toContain(geheim);
  });

  it("Schritt 5 (In-App, Baustein): der zurückzuspielende Stand wird VOR dem Schreiben bereinigt", async () => {
    /* betriebWiederherstellen (sicherungen.mjs) trägt Anonymisierungen des HEUTIGEN Stands schon mit; das Löschbuch
       wirkt zusätzlich unabhängig davon — hier ohne den heutigen Stand geprüft. */
    const alt = await laden().get(`sicherung:${R1}:${MARKE}`, { type: "json" });
    expect(p(alt, "m1", "a1").vorname).toBe("Annegret");
    const v = await LB.bestandVorFreigabe(laden(), R1, structuredClone(alt));
    expect(v.ok).toBe(true);
    expect(p(v.bestand, "m1", "a1").anonym).toBe(true);
    expect(p(v.bestand, "m2", "a1").vorname).toBe("Annegret");
    expect(p(v.bestand, "m1", "a2").vorname).toBe("Bertram");
  });

  it("Schritte 4–7 (In-App): ältere Sicherung zurückspielen — die Anonymisierung bleibt, der Rest ist vollständig", async () => {
    const g = await anfrage("/api/bestand", { token: T.L1 });
    const w = await anfrage("/api/wiederherstellen", { methode: "POST", token: T.L1, rumpf: { marke: MARKE, etag: g.etag } });
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    /* 5: automatisch angewandt. */
    const b = await roh(R1);
    expect(p(b, "m1", "a1").anonym).toBe(true);
    expect(p(b, "m1", "a1").vorname || "").not.toBe("Annegret");
    expect(b.mandanten[0].aufbewahrung?.zuletztGeraeumt).toBe("2026-12-03");
    /* 6: nicht über die API (und damit nicht in der Oberfläche). */
    const nach = await anfrage("/api/bestand", { token: T.L1 });
    expect(nach.status).toBe(200);
    expect(JSON.stringify(nach.bestand.mandanten.find((m) => m.id === "m1"))).not.toContain("Annegret");
    /* 7: der Rest vollständig. */
    expect(p(b, "m1", "a2").vorname).toBe("Bertram");
    expect(p(b, "m1", "a3").vorname).toBe("Cordula");
    expect(p(b, "m1", "l1").vorname).toBe("Leonie");
    /* 9: dieselbe Kennung in einem anderen Betrieb und einem anderen Raum bleibt unberührt. */
    expect(p(b, "m2", "a1").vorname).toBe("Annegret");
    expect(p(b, "m2", "a1").anonym).not.toBe(true);
    expect(p(await roh(R2), "m1", "a1").vorname).toBe("Annegret");
  });

  it("Schritte 4–7 (Server-Restore, Start mit älterer Ablage): angewandt vor der Freigabe, Konto bleibt gelöscht", async () => {
    await rm(wurzel, { recursive: true, force: true });
    await cp(`${wurzel}-sicherung`, wurzel, { recursive: true });
    /* Start: Konten (raumlos) und alle Räume. */
    const st = await LB.loeschbuchStart(laden());
    expect(st).toMatchObject({ an: true, gesperrt: 0 });
    expect(st.angewandt).toBeGreaterThanOrEqual(2);
    const { blobs } = await laden().list({ prefix: "account:" });
    for (const x of blobs) expect((await laden().get(x.key, { type: "json" }))?.id).not.toBe(kontoId);
    const g = await anfrage("/api/bestand", { token: T.L1 });
    expect(g.status, g.roh.slice(0, 200)).toBe(200);
    const m1 = g.bestand.mandanten.find((m) => m.id === "m1");
    expect(JSON.stringify(m1)).not.toContain("Annegret");
    expect(m1.personen.find((x) => x.id === "a2").vorname).toBe("Bertram");
    /* 9 */
    const g2 = await anfrage("/api/bestand", { token: T.R2 });
    expect(JSON.stringify(g2.bestand)).toContain("Annegret");
    const gm2 = await anfrage("/api/bestand", { token: T.L2 });
    expect(JSON.stringify(gm2.bestand.mandanten.find((m) => m.id === "m2"))).toContain("Annegret");
  });

  it("Schritt 8: Buch fehlt, verändert oder gekürzt → keine Freigabe (503), auch keine In-App-Wiederherstellung", async () => {
    const datei = path.join(zustand, LB.LOESCHBUCH_DATEI);
    const echt = await readFile(datei, "utf8");
    const pruefe = async (wie) => {
      LB.loeschbuchVergessen();
      const g = await anfrage("/api/bestand", { token: T.L1 });
      expect(g.status, `${wie}: ${g.roh.slice(0, 200)}`).toBe(503);
      expect(g.code).toBe("LOESCHBUCH");
      expect(g.roh).not.toContain("Annegret");
      const w = await anfrage("/api/wiederherstellen", { methode: "POST", token: T.L1, rumpf: { marke: MARKE, etag: "x" } });
      expect(w.status, wie).toBe(503);
    };
    try {
      /* fehlt */
      await rename(datei, `${datei}.weg`);
      await pruefe("fehlt");
      await rename(`${datei}.weg`, datei);
      /* verändert (ein Zeichen in einem Eintrag) */
      const o = JSON.parse(echt);
      o.eintraege[0].am = "2020-01-01";
      await writeFile(datei, JSON.stringify(o));
      await pruefe("verändert");
      /* gekürzt: ein älterer, gültig gesiegelter Stand des Buchs (Rücksprung des Zustands) */
      await writeFile(datei, buchNachEinem);
      await pruefe("gekürzt");
    } finally { await writeFile(datei, echt); LB.loeschbuchVergessen(); }
    /* Wieder in Ordnung: frei. */
    const g = await anfrage("/api/bestand", { token: T.L1 });
    expect(g.status).toBe(200);
  });

  it("Schritt 8, Ausnahmeweg: ohne Betreibercode und zweiten Faktor keine Ausnahme; die Leitung allein genügt nie", async () => {
    expect(await LB.ausnahmeFreigeben({ store: laden(), raum: R1, betreiberCode: "", zweifaktor: "123456",
      grund: "Prüfung des Ausnahmewegs" })).toEqual({ ok: false, grund: "betreibercode" });
    expect(await LB.ausnahmeFreigeben({ store: laden(), raum: R1, betreiberCode: "irgendwas", zweifaktor: "",
      grund: "Prüfung des Ausnahmewegs" })).toEqual({ ok: false, grund: "zweifaktor" });
    expect(await LB.ausnahmeFreigeben({ store: laden(), raum: R1, betreiberCode: "irgendwas", zweifaktor: "123456",
      grund: "kurz" })).toEqual({ ok: false, grund: "begruendung" });
  });

  it("Schalter aus (Vorgabe): keine Wirkung — kein 503, nichts angewandt", async () => {
    delete process.env.CENTRIC_LOESCHBUCH;
    try {
      expect(LB.loeschbuchAn()).toBe(false);
      expect(await LB.raumFreigabe(laden(), R1)).toEqual({ frei: true, angewandt: 0 });
      expect(LB.loeschbuchAn({ CENTRIC_LOESCHBUCH: "1" })).toBe(false);
      expect(LB.loeschbuchAn({ CENTRIC_LOESCHBUCH: "TRUE" })).toBe(false);
    } finally { process.env.CENTRIC_LOESCHBUCH = "true"; }
  });
});
