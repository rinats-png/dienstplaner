/* ==========================================================================
   P18-10a (Leseteil, vorgezogen) — GESTUFTE LESESICHT DES ENTWURFS UND SCHREIBSPERRE IM VOLLPFAD
   (WP-23 Option C; Koordinator 2026-12-03, Entscheidung 2)

   - Planung und Leitung sehen Entwürfe (`entwuerfe`) und Entwurfszellen (`entwurfAbweichungen`) ganz.
   - Die Schichtverantwortung: nur die Zellen von Personen ihres Bereichs am Tag der Zelle (wie die übrigen
     tagesgenauen Einträge, imScopeAm) und den Entwurfsstand je Monat ohne Prüfvermerk (Hash für den Entwurfsweg, I-3).
   - Beschäftigte nie. Der Betriebsrat vorerst nicht (offene Rechtsfrage „Betriebsratsrechte“, P18-SCHNITT).
     Die Altrolle „kunde“ nicht (kein plan.publish, nicht Planung oder Leitung).
   - `veroeffentlichung` bleibt ein reines Serverfeld (die Version liest die Oberfläche aus freigaben[ym].stand).
   - Nur in der Antwort (bestandFuerAntwort, wie `klaerung`), nicht in bestandFuerRolle (Auskunft, Import, Faktenpaket).
   - Dunkel: ohne ENTWURFSMODELL_AN oder ohne Marke nichts.
   - Schreibsperre: Über PUT /api/bestand kommen die drei Serverfelder für jede schreibende Rolle aus dem gespeicherten
     Stand (Muster krankmeldungen) — auch eine gekürzte Kopie aus der Sicht der Schichtverantwortung löscht nichts.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const R = "p18-10a-raum";
const HASH = `sha256:${"c".repeat(64)}`;
const HASH2 = `sha256:${"d".repeat(64)}`;
let wurzel, laden, daten, sitzungAnlegen, B, rechte, S, EM, MK;

let nr = 0;
const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.183.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const person = (id, rolle = "mitarbeiter", einheit = "e1") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit,
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const MARKE = { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" };
const VEROEFF = { "2099-05": { version: 1, inhalt: HASH, am: "2099-04-30T08:00:00Z", von: "p1", rolle: "planer", art: "migration",
  verlauf: [{ version: 1, art: "migration", am: "2099-04-30T08:00:00Z", von: "p1", inhalt: HASH, geaendert: 0 }] } };
const ENTWUERFE = { "2099-05": { status: "offen", basisVersion: 1, entwurf: HASH2, geaendertAm: "2099-04-30T09:00:00Z",
  zurPruefung: { am: "2099-04-30T09:30:00Z", von: "p1" } } };
const zelle = (wert, von = "p1") => ({ wert, basis: "F", herkunft: "mensch", am: "2099-04-30T09:00:00Z", von });
/* a1 in e1 (Bereich der Schichtverantwortung s1), x1 in e2 (fremd); w1 wechselt am 2099-05-15 von e1 nach e2. */
const ZELLEN = { "a1|2099-05-10": zelle("S"), "x1|2099-05-10": zelle("S"), "w1|2099-05-12": zelle("S"), "w1|2099-05-20": zelle("S") };
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB1" }, { id: "e2", name: "WB2" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  personen: [person("a1"), person("x1", "mitarbeiter", "e2"),
    { ...person("w1"), zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2099-05-15", einheitId: "e2" }] },
    person("s1", "subplaner"), person("r1", "betriebsrat"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: { "a1|2099-05-10": "F" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
  einstellungen: { entwurfsmodell: MARKE },
  veroeffentlichung: VEROEFF, entwuerfe: ENTWUERFE, entwurfAbweichungen: ZELLEN, ...extra });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const SITZ = (rolle, person) => ({ rolle, person, betrieb: 0, mandantId: "m1" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-10a-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  rechte = await import("../server/lib/rechte.mjs");
  S = await import("../server/lib/sicht.mjs");
  EM = await import("../server/lib/entwurfsmodell.mjs");
  MK = await import("../server/lib/entwurfsmarke.mjs");
}, 60000);
const MARKE_FORM = /^em1:[0-9a-f]{64}$/;
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("P18-10a Lesesicht (rein): entwurfLesesicht", () => {
  /* Kontext der Schichtverantwortung s1 (Einheit e1) am 2099-05-10 — wie rechte.mjs schichtSichtKontext. */
  const ctx = (m) => S.schichtKontext(m, SITZ("subplaner", "s1"), "e1", "2099-05-10");
  const an = (rolle, person, m = betrieb()) => S.entwurfLesesicht(m, SITZ(rolle, person), true, ctx(m));
  it("Pflicht-Mutation: Planung und Leitung sehen Entwürfe und Entwurfszellen ganz — nie die Version", () => {
    for (const [rolle, pid] of [["planer", "p1"], ["leitung", "l1"]]) {
      const v = an(rolle, pid);
      /* Dazu die Entwurfsmarke (undurchsichtig, für den Entwurfsweg) — dieselbe für alle Rollen. */
      expect(v, rolle).toEqual({ entwuerfe: { "2099-05": { ...ENTWUERFE["2099-05"], marke: MK.entwurfMarke(betrieb(), "2099-05") } },
        entwurfAbweichungen: ZELLEN });
      expect(v.entwuerfe["2099-05"].marke).toMatch(MARKE_FORM);
    }
  });
  it("Pflicht-Mutation: die Schichtverantwortung sieht nur die Zellen ihres Bereichs am Tag der Zelle, den Stand ohne Prüfvermerk", () => {
    const v = an("subplaner", "s1");
    expect(Object.keys(v.entwurfAbweichungen).sort()).toEqual(["a1|2099-05-10", "w1|2099-05-12"]);
    expect(v.entwurfAbweichungen["a1|2099-05-10"]).toEqual(ZELLEN["a1|2099-05-10"]);
    /* Review Koordinator (Hash-Leck): kein Inhaltshash, kein Zeitpunkt — nur Status, Basisversion und die Marke. */
    expect(v.entwuerfe).toEqual({ "2099-05": { status: "offen", basisVersion: 1, marke: MK.entwurfMarke(betrieb(), "2099-05") } });
  });
  it("Pflicht-Mutation: Beschäftigte nie; Betriebsrat vorerst nicht; Kundenrolle, Betreiber, unbekannte Rolle nicht", () => {
    for (const [rolle, pid] of [["mitarbeiter", "a1"], ["betriebsrat", "r1"], ["kunde", "l1"], ["betreiber", null], ["gast", "a1"]])
      expect(an(rolle, pid), rolle).toEqual({});
    expect(S.entwurfLesesicht(betrieb(), null, true)).toEqual({});
  });
  it("dunkel: ohne Schalter (Parameter false; die Konstante gilt als Vorgabe und ist seit 17.12.2026 true) oder ohne Marke nichts, auch nicht für die Planung", () => {
    expect(S.entwurfLesesicht(betrieb(), SITZ("planer", "p1"))).toEqual(S.entwurfLesesicht(betrieb(), SITZ("planer", "p1"), true));
    expect(Object.keys(S.entwurfLesesicht(betrieb(), SITZ("planer", "p1"))).length).toBeGreaterThan(0);
    expect(S.entwurfLesesicht(betrieb({ einstellungen: {} }), SITZ("planer", "p1"))).toEqual({});
    expect(S.entwurfLesesicht(betrieb(), SITZ("planer", "p1"), false)).toEqual({});
    expect(S.entwurfLesesicht(betrieb(), SITZ("planer", "p1"), "true")).toEqual({});
    expect(S.entwurfLesesicht(betrieb({ einstellungen: {} }), SITZ("planer", "p1"), true)).toEqual({});
  });
  it("ohne Felder: nichts (keine leeren Objekte); ungültige Formen fallen weg", () => {
    expect(S.entwurfLesesicht(betrieb({ entwuerfe: undefined, entwurfAbweichungen: undefined }), SITZ("planer", "p1"), true)).toEqual({});
    const m1 = betrieb({ entwuerfe: [1], entwurfAbweichungen: "x" });
    expect(S.entwurfLesesicht(m1, SITZ("subplaner", "s1"), true, ctx(m1))).toEqual({});
    /* Ohne Kontext rät die Funktion ihn nicht: nichts. */
    expect(S.entwurfLesesicht(betrieb(), SITZ("subplaner", "s1"), true)).toEqual({});
    /* Zellschlüssel ohne gültigen Tag geht an die Schichtverantwortung nicht hinaus. */
    const m2 = betrieb({ entwurfAbweichungen: { "a1|kein-tag": zelle("S"), "a1|2099-05-10": zelle("S") } });
    const v2 = S.entwurfLesesicht(m2, SITZ("subplaner", "s1"), true, ctx(m2));
    expect(Object.keys(v2.entwurfAbweichungen)).toEqual(["a1|2099-05-10"]);
  });
});

describe("P18-10a Antwort: bestandFuerAntwort", () => {
  const b = () => ({ version: 9, mandanten: [betrieb()] });
  it("mit Schalter: Planung ganz, Schichtverantwortung ihr Bereich, Beschäftigte und Betriebsrat nichts; nie die Version", () => {
    const p = rechte.bestandFuerAntwort(b(), SITZ("planer", "p1"), true).mandanten[0];
    expect(p.entwurfAbweichungen).toEqual(ZELLEN);
    expect(p.entwuerfe["2099-05"]).toEqual({ ...ENTWUERFE["2099-05"], marke: MK.entwurfMarke(betrieb(), "2099-05") });
    expect(p.veroeffentlichung).toBeUndefined();
    const s = rechte.bestandFuerAntwort(b(), SITZ("subplaner", "s1"), true).mandanten[0];
    expect(Object.keys(s.entwurfAbweichungen).sort()).toEqual(["a1|2099-05-10", "w1|2099-05-12"]);
    for (const [rolle, pid] of [["mitarbeiter", "a1"], ["betriebsrat", "r1"], ["kunde", "l1"]]) {
      const m = rechte.bestandFuerAntwort(b(), SITZ(rolle, pid), true).mandanten[0];
      for (const f of ["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]) expect(m[f], `${rolle} ${f}`).toBeUndefined();
    }
  });
  it("ohne Schalter (Parameter false): wie bisher keine Rolle; ohne Parameter gilt die Konstante (true) wie mit Schalter", () => {
    const vorgabe = rechte.bestandFuerAntwort(b(), SITZ("planer", "p1")).mandanten[0];
    expect(vorgabe.entwurfAbweichungen).toEqual(ZELLEN);
    for (const [rolle, pid] of [["planer", "p1"], ["leitung", "l1"], ["subplaner", "s1"]]) {
      const m = rechte.bestandFuerAntwort(b(), SITZ(rolle, pid), false).mandanten[0];
      for (const f of ["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]) expect(m[f], `${rolle} ${f}`).toBeUndefined();
    }
  });
  it("bestandFuerRolle (Auskunft, Import, Faktenpaket) bleibt ohne Entwurf, auch mit Marke", () => {
    const m = rechte.bestandFuerRolle(b(), SITZ("planer", "p1")).mandanten[0];
    for (const f of ["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]) expect(m[f], f).toBeUndefined();
  });
});

describe("P18-10a Schreibsperre im Vollpfad", () => {
  it("entwurfsfelderAusGespeichert (rein): gespeichert gewinnt, fehlend im gespeicherten heißt fehlend", () => {
    const alt = betrieb();
    const neu = { ...betrieb(), entwuerfe: {}, entwurfAbweichungen: { "a1|2099-05-10": zelle("F") }, veroeffentlichung: undefined };
    const x = rechte.entwurfsfelderAusGespeichert(alt, neu);
    expect(x.entwuerfe).toEqual(ENTWUERFE);
    expect(x.entwurfAbweichungen).toEqual(ZELLEN);
    expect(x.veroeffentlichung).toEqual(VEROEFF);
    const ohne = rechte.entwurfsfelderAusGespeichert(betrieb({ veroeffentlichung: undefined, entwuerfe: undefined, entwurfAbweichungen: undefined }), neu);
    for (const f of ["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]) expect(f in ohne, f).toBe(false);
    expect(rechte.entwurfsfelderAusGespeichert(alt, null)).toBeNull();
  });

  const sitzung = async (pid, rolle) => (await sitzungAnlegen({ bestand: R, name: pid, rolle, person: pid, betrieb: 0,
    mandantId: "m1", einheit: null }, 60 * 60 * 1000)).token;
  const gespeichert = async () => (await B.bestandLesen(laden(), R)).bestand.mandanten[0];
  const anlegen = () => B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });

  for (const [rolle, pid] of [["subplaner", "s1"], ["planer", "p1"], ["leitung", "l1"]])
    it(`Pflicht-Mutation: ${rolle} schickt die gekürzte Sicht des Entwurfs mit — gespeichert, nichts gelöscht, keine Absage`, async () => {
      await anlegen();
      const t = await sitzung(pid, rolle);
      const g = await anfrage("/api/bestand", { token: t });
      expect(g.status).toBe(200);
      const b = kopie(g.bestand);
      /* Was die Sicht mit Schalter zeigte (gekürzt) — und eine gewöhnliche Änderung im eigenen Bereich. */
      Object.assign(b.mandanten[0], S.entwurfLesesicht(betrieb(), SITZ(rolle, pid), true, S.schichtKontext(betrieb(), SITZ(rolle, pid), "e1", "2099-05-10")));
      b.mandanten[0].entwurfAbweichungen = { "a1|2099-05-10": zelle("F", pid) };
      b.mandanten[0].abweichungen = { ...b.mandanten[0].abweichungen, "a1|2099-06-11": "F" };   // Monat ohne Version: gewöhnliche Änderung (im veröffentlichten Monat verlangt das Entwurfsmodell den Entwurfsweg)
      const p = await anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
      expect(p.status, JSON.stringify(p).slice(0, 300)).toBe(200);
      const m = await gespeichert();
      expect(m.abweichungen["a1|2099-06-11"]).toBe("F");
      expect(m.entwurfAbweichungen).toEqual(ZELLEN);
      expect(m.entwuerfe).toEqual(ENTWUERFE);
      expect(m.veroeffentlichung).toEqual(VEROEFF);
    });
});

describe("Review Koordinator: kein Inhaltshash an die Schichtverantwortung (Entwurfsmarke)", () => {
  /* Ein echter Entwurf: Hash passt zu den Zellen. Die SV kennt den veröffentlichten Stand und ihre eigenen Zellen. */
  const echt = (zellen, geaendertAm = "2099-04-30T09:00:00Z") => {
    const m = betrieb({ entwurfAbweichungen: zellen });
    m.entwuerfe = { "2099-05": { status: "offen", basisVersion: 1, entwurf: EM.entwurfZellenHash(m, "2099-05"), geaendertAm, zurPruefung: null } };
    return m;
  };
  const svSicht = (m) => S.entwurfLesesicht(m, SITZ("subplaner", "s1"), true, S.schichtKontext(m, SITZ("subplaner", "s1"), "e1", "2099-05-10"));

  it("Pflicht-Mutation: offline durchprobiert — kein Kandidat für eine fremde Änderung findet seinen Hash in der Sicht", () => {
    const geheim = { "a1|2099-05-10": zelle("S"), "x1|2099-05-21": zelle("F") };    // x1: fremde Einheit
    const m = echt(geheim);
    const json = JSON.stringify(svSicht(m));
    expect(json).not.toContain(m.entwuerfe["2099-05"].entwurf.slice(7));
    let versuche = 0;
    for (let t = 11; t <= 31; t++) for (const wert of ["F", "S", "-"]) {
      const kand = { "a1|2099-05-10": zelle("S"), [`x1|2099-05-${String(t).padStart(2, "0")}`]: zelle(wert) };
      const h = EM.entwurfZellenHash(echt(kand), "2099-05");
      versuche += 1;
      expect(json.includes(h.slice(7)), `Kandidat ${t} ${wert}`).toBe(false);
    }
    expect(versuche).toBe(63);
  });
  it("gleicher Inhalt in verschiedenen Zuständen: verschiedene Marken (die Marke ist keine Funktion des Inhalts)", () => {
    const z = { "a1|2099-05-10": zelle("S") };
    const a = MK.entwurfMarke(echt(z, "2099-04-30T09:00:00Z"), "2099-05");
    const b = MK.entwurfMarke(echt(z, "2099-04-30T09:05:00Z"), "2099-05");
    expect(a).toMatch(MARKE_FORM);
    expect(b).toMatch(MARKE_FORM);
    expect(a).not.toBe(b);
  });
  it("ohne den Serverschlüssel nicht nachrechenbar: mit anderem Pfeffer eine andere Marke; ohne Pfeffer keine (fail-closed)", () => {
    const m = echt({ "a1|2099-05-10": zelle("S"), "x1|2099-05-21": zelle("F") });
    const richtig = MK.entwurfMarke(m, "2099-05");
    expect(MK.entwurfMarke(m, "2099-05", "geraten-0123456789abcdef")).not.toBe(richtig);
    expect(MK.entwurfMarke(m, "2099-05", "")).toBeUndefined();
    expect(MK.entwurfMarke(m, "2099-05", "kurz")).toBeUndefined();
    /* Ohne Pfeffer: die Sicht trägt keine Marke (und nie den Hash). */
    const alt = process.env.CENTRIC_PFEFFER;
    try {
      delete process.env.CENTRIC_PFEFFER;
      const v = svSicht(m);
      expect(v.entwuerfe["2099-05"]).toEqual({ status: "offen", basisVersion: 1 });
      expect(S.entwurfLesesicht(m, SITZ("planer", "p1"), true).entwuerfe["2099-05"].marke).toBeUndefined();
    } finally { process.env.CENTRIC_PFEFFER = alt; }
  });
  it("kein Entwurf im Monat: null; ungültige Form: null", () => {
    expect(MK.entwurfMarke(betrieb({ entwuerfe: {} }), "2099-05")).toBeNull();
    expect(MK.entwurfMarke(betrieb({ entwuerfe: { "2099-05": { entwurf: "x" } } }), "2099-05")).toBeNull();
    expect(MK.entwurfMarke(null, "2099-05")).toBeNull();
    /* W13 L-1: ohne Pfeffer zuerst undefined — auch ohne Entwurf (sonst legte marke:null den ersten Entwurf an). */
    expect(MK.entwurfMarke(betrieb({ entwuerfe: {} }), "2099-05", "")).toBeUndefined();
    expect(MK.entwurfMarke(null, "2099-05", "kurz")).toBeUndefined();
  });
  it("die Marke hängt am Betrieb und am Monat", () => {
    const m = echt({ "a1|2099-05-10": zelle("S") });
    const n = { ...m, id: "m2" };
    expect(MK.entwurfMarke(m, "2099-05")).not.toBe(MK.entwurfMarke(n, "2099-05"));
  });
});
