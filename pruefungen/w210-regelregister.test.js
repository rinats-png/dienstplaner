/* ==========================================================================
   W210 Teil 1 (N-07 a): geschütztes Laufzeitregister der Aufbewahrungsregeln — BIBLIOTHEK (server/lib/regelregister.mjs).
   Entscheidung 06.12.2026 N-07 a: Pflichtbegründung, dokumentierte Rechtsgrundlage, Versionierung, nachvollziehbare
   Änderungshistorie, Auswirkungsvorschau, KEINE sofortige Löschung durch eine Regeländerung, gesonderte Freigabe produktiver
   Löschwirkung, zulässige Sperren berücksichtigen. Das Register wirkt NICHT auf `darf`/den Löschlauf.
   Rein und synthetisch; die Stichtage stehen fest im Test.
   ========================================================================== */
// zeit-ok: Stichtag fest übergeben.
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

let RR, L;
const HEUTE = "2026-12-06";
const AB = "2027-01-15";            // heute + mehr als 30 Tage
const GRUND = "Prüfung durch die Datenschutzstelle abgeschlossen, Frist bestätigt.";
const RECHT = { quelle: "Datenschutzstelle des Betreibers", fundstelle: "Prüfvermerk 2026-12 Nr. 4", fassung: "1", geprueftAm: "2026-12-05" };
const antrag = (o = {}) => ({ name: "uebergaben", status: "bestaetigt", monate: null, begruendung: GRUND, rechtsgrundlage: RECHT, gueltigAb: AB, ...o });

beforeAll(async () => {
  RR = await import("../server/lib/regelregister.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
});

const ok = (a, o = {}) => { const r = RR.antragPruefen(a, { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE, ...o }); return r; };

/* Ein Betrieb mit alten Übergaben (an der vorläufigen Regel), einer alten ausgeschiedenen Person und einem alten Grund. */
const betrieb = () => ({ id: "b1", name: "Haus Erfunden", personen: [
  { id: "p1", vorname: "Vera", nachname: "Erfunden", austritt: "2020-01-31" },
  { id: "p2", vorname: "Uwe", nachname: "Ausgedacht" }],
  abwesenheiten: [{ id: "a1", personId: "p2", von: "2020-02-01", bis: "2020-02-02", notiz: "erfunden" }],
  uebergaben: [{ id: "u1", datum: "2020-03-01", text: "x" }, { id: "u2", datum: "2020-03-02", text: "y" }],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 } });
const raeume = () => [{ raum: "r1", mandanten: [betrieb()] }];

describe("W210 Antrag: Pflichtangaben und Grenzen", () => {
  it("A1 ein vollständiger Antrag wird angenommen und normalisiert (keine fremden Felder)", () => {
    const r = ok(antrag());
    expect(r.ok).toBe(true);
    expect(Object.keys(r.antrag).sort()).toEqual(["begruendung", "gueltigAb", "monate", "name", "rechtsgrundlage", "status"]);
  });
  it("A2 unbekannte Regel, Prototypnamen und fremde Felder: abgewiesen", () => {
    for (const name of ["gibtsnicht", "__proto__", "constructor", "toString", "", null, 7]) expect(ok(antrag({ name })).ok).toBe(false);
    const r = ok({ ...antrag(), durch: "x" });
    expect(r.ok).toBe(false);
    expect(r.code).toBe("ANGABEN");
  });
  it("A3 Status nur bestaetigt oder vorlaeufig", () => {
    for (const status of ["geprueft", "BESTAETIGT", "", null, true]) expect(ok(antrag({ status })).code).toBe("STATUS");
    expect(ok(antrag({ name: "gruende", status: "vorlaeufig" })).ok).toBe(true);   // Rückstufung einer bestätigten Regel
  });
  it("A4 Pflichtbegründung: fehlt, zu kurz, zu lang, Leerzeichen allein: abgewiesen", () => {
    for (const begruendung of [undefined, "", "kurz", " ".repeat(40), "x".repeat(501), 5]) expect(ok(antrag({ begruendung })).code).toBe("BEGRUENDUNG");
    expect(ok(antrag({ begruendung: "x".repeat(20) })).ok).toBe(true);
  });
  it("A5 dokumentierte Rechtsgrundlage ist bei „bestaetigt“ Pflicht (Quelle, Fundstelle, Fassung, Prüftag, nicht in der Zukunft)", () => {
    expect(ok(antrag({ rechtsgrundlage: undefined })).code).toBe("RECHTSGRUNDLAGE");
    for (const f of ["quelle", "fundstelle", "fassung", "geprueftAm"]) expect(ok(antrag({ rechtsgrundlage: { ...RECHT, [f]: "" } })).code).toBe("RECHTSGRUNDLAGE");
    expect(ok(antrag({ rechtsgrundlage: { ...RECHT, geprueftAm: "2026-12-07" } })).code).toBe("RECHTSGRUNDLAGE");
    expect(ok(antrag({ rechtsgrundlage: { ...RECHT, geprueftAm: "2026-02-31" } })).code).toBe("RECHTSGRUNDLAGE");
    expect(ok(antrag({ rechtsgrundlage: { ...RECHT, extra: "x" } })).code).toBe("RECHTSGRUNDLAGE");
    /* Rückstufung auf „vorlaeufig“ ist die sichere Richtung: ohne Rechtsgrundlage zulässig, die Begründung bleibt Pflicht. */
    expect(ok(antrag({ name: "gruende", status: "vorlaeufig", rechtsgrundlage: undefined })).ok).toBe(true);
    expect(ok(antrag({ name: "gruende", status: "vorlaeufig", rechtsgrundlage: undefined, begruendung: "" })).code).toBe("BEGRUENDUNG");
  });
  it("A6 keine sofortige Wirkung: Gültigkeit frühestens nach der Karenz; Datum muss ein Tag sein", () => {
    expect(RR.KARENZ_TAGE).toBe(30);
    for (const gueltigAb of [HEUTE, "2026-12-20", "2027-01-04", "gestern", "2027-02-30", undefined]) expect(ok(antrag({ gueltigAb })).code).toBe("KARENZ");
    expect(ok(antrag({ gueltigAb: "2027-01-05" })).ok).toBe(true);
  });
  it("A7 Regelfrist (Monate): nur für Betriebsfristen, 1 bis 600, Plandaten nie unter der Mindestfrist", () => {
    expect(ok(antrag({ name: "plandaten", monate: 24 })).ok).toBe(true);
    expect(ok(antrag({ name: "plandaten", monate: 23 })).code).toBe("FRIST");
    for (const monate of [0, 601, 1.5, "12", -1]) expect(ok(antrag({ name: "stammdaten", monate })).code).toBe("FRIST");
    expect(ok(antrag({ name: "stammdaten", monate: 600 })).ok).toBe(true);
    expect(ok(antrag({ name: "uebergaben", monate: 24 })).ok).toBe(true);
    expect(ok(antrag({ name: "uebergaben", monate: 23 })).code).toBe("FRIST");
    expect(ok(antrag({ name: "vorlauf", status: "vorlaeufig", rechtsgrundlage: undefined, monate: 24 })).code).toBe("FRIST");
  });
  it("A8 eine Änderung ohne Änderung (gleicher Status und gleiche Frist wie die wirksame Fassung) wird abgewiesen", () => {
    expect(ok(antrag({ name: "plandaten", status: "bestaetigt" })).code).toBe("KEINE_AENDERUNG");   // die Tafel sagt schon „bestätigt“
    expect(ok(antrag({ name: "uebergaben", status: "vorlaeufig", rechtsgrundlage: undefined })).code).toBe("KEINE_AENDERUNG");
  });
});

describe("W210 Auswirkungsvorschau", () => {
  it("V1 Bestätigen der Übergaben-Regel: die fälligen Einträge werden gezählt, nichts wird verändert", () => {
    const rs = raeume();
    const vorher = JSON.stringify(rs);
    const a = ok(antrag()).antrag;
    const v = RR.auswirkungsvorschau(rs, a, { regeln: L.LOESCHREGELN, heute: HEUTE });
    expect(JSON.stringify(rs)).toBe(vorher);
    expect(v.zusaetzlich).toBe(2);
    expect(v.entfaellt).toBe(0);
    expect(v.durchSperreZurueck).toBeNull();
    expect(v.keineWirkung).toBe(true);
    expect(v.je).toEqual([{ raum: "r1", betrieb: "b1", zusaetzlich: 2, entfaellt: 0, durchSperreZurueck: null }]);
    expect(JSON.stringify(v)).not.toMatch(/Vera|Erfunden|Uwe|Ausgedacht|erfunden/);   // nur Zahlen und Kennungen
  });
  it("V2 zulässige Sperren werden berücksichtigt: gesperrte Plandaten halten die Übergaben zurück", () => {
    const a = ok(antrag()).antrag;
    const v = RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE, sperren: new Set(["plan"]) });
    expect(v.zusaetzlich).toBe(0);
    expect(v.durchSperreZurueck).toBe(2);
    expect(v.je[0].durchSperreZurueck).toBe(2);
  });
  it("V3 Rückstufen und längere Fristen: was entfiele, wird als „entfaellt“ gezählt", () => {
    const a = ok(antrag({ name: "stammdaten", monate: 600, rechtsgrundlage: RECHT })).antrag;
    const v = RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE });
    expect(v.entfaellt).toBeGreaterThanOrEqual(1);
    expect(v.zusaetzlich).toBe(0);
    const b = ok(antrag({ name: "gruende", status: "vorlaeufig", rechtsgrundlage: undefined })).antrag;
    const w = RR.auswirkungsvorschau(raeume(), b, { regeln: L.LOESCHREGELN, heute: HEUTE });
    expect(w.entfaellt).toBeGreaterThanOrEqual(1);
  });
  it("V4 unlesbare Betriebe werden übersprungen und gezählt, nicht geraten", () => {
    const rs = [{ raum: "r1", mandanten: [betrieb(), null, { id: "kaputt" }] }];
    const v = RR.auswirkungsvorschau(rs, ok(antrag()).antrag, { regeln: L.LOESCHREGELN, heute: HEUTE });
    expect(v.betriebe).toBe(1);
    expect(v.uebersprungen).toBe(2);
  });
  it("V5 Hash: bindet Antrag, Tag und Zahlen; gleiche Eingabe gleicher Hash, andere Eingabe anderer Hash", () => {
    const a = ok(antrag()).antrag;
    const v1 = RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE });
    const v2 = RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE });
    expect(v1.hash).toBe(v2.hash);
    expect(v1.hash).toMatch(/^[0-9a-f]{64}$/);
    const rs = raeume(); rs[0].mandanten[0].uebergaben.pop();
    expect(RR.auswirkungsvorschau(rs, a, { regeln: L.LOESCHREGELN, heute: HEUTE }).hash).not.toBe(v1.hash);
  });
});

describe("W210 Anwenden, Versionen und Historie", () => {
  const vorschauZu = (a, rs = raeume(), heute = HEUTE) => RR.auswirkungsvorschau(rs, a, { regeln: L.LOESCHREGELN, heute });
  const anwenden = (reg, a, v, o = {}) => RR.aenderungAnwenden(reg, a, v, { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-ab12", ...o });

  it("N1 ohne Vorschau, mit fremder, geänderter oder veralteter Vorschau: abgewiesen, nichts geschrieben", () => {
    const a = ok(antrag()).antrag;
    const reg = RR.registerLeer();
    for (const v of [undefined, null, {}, "x", { ...vorschauZu(a), hash: "0".repeat(64) }, { ...vorschauZu(a), zusaetzlich: 99 },
      vorschauZu(ok(antrag({ name: "moduldaten" })).antrag), vorschauZu(a, raeume(), "2026-12-07")]) {
      const r = anwenden(reg, a, v);
      expect(r.ok).toBe(false);
      expect(["VORSCHAU_FEHLT", "VORSCHAU_ABWEICHEND"]).toContain(r.code);
    }
    expect(reg).toEqual(RR.registerLeer());
  });
  it("N2 mit passender Vorschau: neue Fassung 1, Historie mit Begründung, Rechtsgrundlage, Vorschau und Hashkette", () => {
    const a = ok(antrag()).antrag;
    const r = anwenden(RR.registerLeer(), a, vorschauZu(a));
    expect(r.ok).toBe(true);
    expect(r.version.nr).toBe(1);
    expect(r.version.loeschwirkung).toEqual({ freigegeben: false });
    expect(r.register.historie).toHaveLength(1);
    const e = r.register.historie[0];
    expect(e).toMatchObject({ nr: 1, art: "regel-geaendert", regel: "uebergaben", version: 1, am: HEUTE, durch: "betreiber-ab12", begruendung: GRUND });
    expect(e.vorschau).toMatchObject({ tag: AB, zusaetzlich: 2 });
    expect(e.vorher).toBe("0".repeat(64));
    expect(RR.registerPruefen(r.register)).toEqual({ ok: true });
  });
  it("N3 Versionierung: die zweite Änderung hängt eine Fassung an, die erste bleibt unverändert; die Kette hält", () => {
    const a1 = ok(antrag()).antrag;
    const r1 = anwenden(RR.registerLeer(), a1, vorschauZu(a1));
    const a2 = RR.antragPruefen(antrag({ status: "vorlaeufig", rechtsgrundlage: undefined, gueltigAb: "2027-02-20" }), { register: r1.register, regeln: L.LOESCHREGELN, heute: "2026-12-07" }).antrag;
    const r2 = RR.aenderungAnwenden(r1.register, a2, RR.auswirkungsvorschau(raeume(), a2, { regeln: L.LOESCHREGELN, heute: "2026-12-07" }),
      { regeln: L.LOESCHREGELN, heute: "2026-12-07", durch: "betreiber-ab12" });
    expect(r2.ok).toBe(true);
    expect(r2.register.regeln.uebergaben.versionen.map((v) => v.nr)).toEqual([1, 2]);
    expect(r2.register.regeln.uebergaben.versionen[0]).toEqual(r1.register.regeln.uebergaben.versionen[0]);
    expect(r2.register.historie.map((h) => h.nr)).toEqual([1, 2]);
    expect(r2.register.historie[1].vorher).toBe(r1.register.historie[0].hash);
    expect(RR.registerPruefen(r2.register)).toEqual({ ok: true });
    /* der alte Stand ist unverändert (kein Überschreiben) */
    expect(r1.register.regeln.uebergaben.versionen).toHaveLength(1);
  });
  it("N4 Manipulation fällt auf: geänderte Begründung, entfernter oder vertauschter Eintrag, falsches Format", () => {
    const a = ok(antrag()).antrag;
    const reg = anwenden(RR.registerLeer(), a, vorschauZu(a)).register;
    const kopie = () => JSON.parse(JSON.stringify(reg));
    const t1 = kopie(); t1.historie[0].begruendung = "anders anders anders anders";
    const t2 = kopie(); t2.historie = [];
    const t3 = kopie(); t3.regeln.uebergaben.versionen[0].status = "vorlaeufig";
    const t4 = kopie(); t4.format = 2;
    const t5 = kopie(); t5.regeln.gibtsnicht = { versionen: [] };
    const t6 = kopie(); t6.regeln.uebergaben.versionen[0].loeschwirkung.freigegeben = true;
    for (const t of [t1, t2, t3, t4, t5, t6, null, [], "x"]) expect(RR.registerPruefen(t).ok).toBe(false);
  });
  it("N5 wirksame Fassung: erst ab „gueltigAb“; vorher gilt weiter die Tafel", () => {
    const a = ok(antrag()).antrag;
    const reg = anwenden(RR.registerLeer(), a, vorschauZu(a)).register;
    expect(RR.wirksameVersion(reg, "uebergaben", HEUTE)).toBeNull();
    expect(RR.wirksameVersion(reg, "uebergaben", "2027-01-14")).toBeNull();
    expect(RR.wirksameVersion(reg, "uebergaben", AB).nr).toBe(1);
    const ansicht = RR.registerAnsicht(reg, L.LOESCHREGELN, HEUTE);
    const u = ansicht.find((x) => x.name === "uebergaben");
    expect(u).toMatchObject({ tafelStatus: "vorlaeufig", wirksam: null, wirktAufLoeschlauf: false });
    expect(u.geplant).toMatchObject({ nr: 1, status: "bestaetigt", gueltigAb: AB });
    expect(ansicht.every((x) => x.wirktAufLoeschlauf === false)).toBe(true);
  });
  it("N6 „durch“ ist Pflicht und kurz; ein Nachweis des zweiten Faktors gehört nicht in die Historie", () => {
    const a = ok(antrag()).antrag;
    for (const durch of [undefined, "", "x".repeat(81), 5]) expect(anwenden(RR.registerLeer(), a, vorschauZu(a), { durch }).ok).toBe(false);
  });
});

describe("W210 keine Löschwirkung (gesonderte Freigabe fehlt)", () => {
  it("W1 die Konstante steht auf aus; die wirksamen Regeln des Löschlaufs sind dieselbe Tafel", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    const a = ok(antrag()).antrag;
    const reg = RR.aenderungAnwenden(RR.registerLeer(), a, RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE }),
      { regeln: L.LOESCHREGELN, heute: HEUTE, durch: "betreiber-ab12" }).register;
    expect(RR.wirksameRegeln(L.LOESCHREGELN, reg, AB)).toBe(L.LOESCHREGELN);
    expect(L.loeschtRegel(RR.wirksameRegeln(L.LOESCHREGELN, reg, AB), "uebergaben", AB)).toBe(false);
    expect(L.regelStatus(L.LOESCHREGELN.uebergaben, AB)).toBe("vorlaeufig");
  });
  it("W2 Aufbewahrung/Löschregeln/Löschlauf kennen das Register nicht; datenschutzlauf/sicherungen sind nur inaktiv (REGELREGISTER_WIRKSAM=false) verdrahtet (R-1)", () => {
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    const lies = (p) => readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
    for (const p of ["server/lib/aufbewahrung.mjs", "server/lib/loeschregeln.mjs", "server/lib/loeschlauf.mjs"])
      expect(lies(p), p).not.toMatch(/regelregister/);
    for (const p of ["server/lib/datenschutzlauf.mjs", "server/lib/sicherungen.mjs"]) {
      const q = lies(p);
      expect(q, p).toMatch(/import \{ regelregisterWirksam, wirksameRegeln(?:, registerAnkerLesen)? \} from "\.\/regelregister\.mjs";/);
      expect(q, p).toMatch(/wirksameRegeln\([^)]*wirksam:\s*(?:rrWirksam|regelregisterWirksam\(\))/);
    }
  });
});

describe("W210 Review G1/G2: Vorschau ehrlich, Register prüft die Regeln der Fassung selbst", () => {
  const kanon = (x) => (x === null || typeof x !== "object" ? JSON.stringify(x) : Array.isArray(x) ? `[${x.map(kanon).join(",")}]`
    : `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${kanon(x[k])}`).join(",")}}`);
  /* Ein in sich stimmendes Register mit frei wählbaren Werten der einen Fassung (Hash neu gerechnet). */
  const bauen = (name, f, am = HEUTE) => {
    const version = { nr: 1, status: "bestaetigt", monate: null, begruendung: GRUND, rechtsgrundlage: RECHT, gueltigAb: AB, beschlossenAm: am, durch: "betreiber-ab12",
      loeschwirkung: { freigegeben: false }, ...f };
    const e0 = { nr: 1, art: "regel-geaendert", regel: name, version: 1, am: version.beschlossenAm, durch: version.durch, status: version.status, monate: version.monate,
      gueltigAb: version.gueltigAb, begruendung: version.begruendung, rechtsgrundlage: version.rechtsgrundlage,
      vorschau: { tag: AB, hash: "a".repeat(64), betriebe: 0, zusaetzlich: 0, entfaellt: 0, durchSperreZurueck: null }, vorher: "0".repeat(64) };
    return { format: 1, regeln: { [name]: { versionen: [version] } }, historie: [{ ...e0, hash: createHash("sha256").update(kanon(e0)).digest("hex") }] };
  };
  it("G2 die Prüfung kennt Mindestfrist, Fristregeln und Karenz — auch bei in sich stimmender Hashkette", () => {
    expect(RR.registerPruefen(bauen("uebergaben", {}))).toEqual({ ok: true });
    expect(RR.registerPruefen(bauen("plandaten", { monate: 24 }))).toEqual({ ok: true });
    expect(RR.registerPruefen(bauen("plandaten", { monate: 12 })).ok).toBe(false);           // unter PLANDATEN_MINDEST
    expect(RR.registerPruefen(bauen("uebergaben", { monate: 24 })).ok).toBe(true);
    expect(RR.registerPruefen(bauen("uebergaben", { monate: 23 })).ok).toBe(false);          // unter PLANDATEN_MINDEST
    expect(RR.registerPruefen(bauen("vorlauf", { monate: 24 })).ok).toBe(false);             // keine Betriebsfrist
    expect(RR.registerPruefen(bauen("uebergaben", { gueltigAb: "2026-12-20" })).ok).toBe(false);   // weniger als 30 Tage nach dem Beschluss
    expect(RR.registerPruefen(bauen("uebergaben", { gueltigAb: "2027-01-05" })).ok).toBe(true);    // genau 30 Tage
    expect(RR.registerPruefen(bauen("uebergaben", { rechtsgrundlage: { ...RECHT, geprueftAm: "2026-12-07" } })).ok).toBe(false);   // Prüftag nach dem Beschluss
  });
  it("G1 ohne übergebene Sperren ist „durch Sperre zurückgehalten“ nicht erhoben (null), nicht 0", () => {
    const a = ok(antrag()).antrag;
    const v = RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE });
    expect(v.sperrenErhoben).toBe(false);
    expect(v.durchSperreZurueck).toBeNull();
    expect(v.je[0].durchSperreZurueck).toBeNull();
    const w = RR.auswirkungsvorschau(raeume(), a, { regeln: L.LOESCHREGELN, heute: HEUTE, sperren: new Set() });
    expect(w.sperrenErhoben).toBe(true);
    expect(w.durchSperreZurueck).toBe(0);
  });
});
