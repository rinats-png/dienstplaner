/* ==========================================================================
   WP-I29 — F11 Frühwarnungen, F12 Abschluss-Prüfliste, F4 Wochenbriefing: deterministisch, ohne KI

   Nur Ereignisse, die eine Schwelle verletzen (K-40/K-42: 21 Tage; Spezifikation), gezählt und ohne Personen. Was sich ohne
   neue Festlegung nicht bestimmen lässt, steht unter `nichtBewertet` — nie still. Hinter CENTRIC_LEITSTAND_HINWEISE
   (Vorgabe AUS); F11/F12 Leitung und Planung, F4 nur Leitung; nie Demo.
   Aufruf: npx vitest run pruefungen/intelligence-leitstand-hinweise.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { umgebung, stab } from "./hilfen/auswertung-raum.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { fruehwarnungen, abschlussPruefliste, wochenbriefing, LEITSTAND_SCHWELLEN, LEITSTAND_GRENZE } from "../server/lib/leitstand-hinweise.mjs";
import { leitstandHinweiseAn } from "../server/lib/schalter.mjs";

const HEUTE = "2026-12-10", JETZT = "2026-12-10T10:00:00.000Z";
beforeAll(() => { vi.useFakeTimers({ now: new Date(JETZT), toFake: ["Date"] }); });   // zeit-ok: feste Uhr der Prüfung
afterAll(() => { vi.useRealTimers(); });

const je = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
function betrieb({ bedarf = 0 } = {}) {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.id = "m1"; m.status = "aktiv";
  m.personen = [1, 2, 3].map((i) => ({ id: `p${i}`, vorname: "A", nachname: `Zuname${i}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: je(d.id === "N" ? bedarf : 0), mindestQual: {} }));
  return m;
}
const arten = (l) => l.map((x) => x.art);

describe("F11 Frühwarnungen", () => {
  it("Schwellen wie in der Spezifikation: 21 Tage", () => {
    expect(LEITSTAND_SCHWELLEN).toMatchObject({ unterdeckungTage: 21, nachweisTage: 21 });
  });
  it("ohne Ereignis: leere Liste; Überstundengrenze ehrlich nicht bewertet", () => {
    const r = fruehwarnungen(betrieb(), HEUTE);
    expect(r).toMatchObject({ ok: true, von: HEUTE, bis: "2026-12-31", ereignisse: [], abgeschnitten: false });
    expect(r.nichtBewertet).toContain("ueberstundengrenze");
  });
  it("Unterdeckung nur bis zur Schwelle, je Tag und Dienst, ohne Personen", () => {
    const r = fruehwarnungen(betrieb({ bedarf: 1 }), HEUTE);
    const u = r.ereignisse.filter((e) => e.art === "unterdeckung");
    expect(u).toHaveLength(22);
    expect(u[0]).toMatchObject({ datum: HEUTE, anzahl: 1, ziel: "plan" });
    expect(u[0].satz).toContain("1 Person fehlt");
    expect(JSON.stringify(r)).not.toMatch(/"p[123]"|Zuname/);
  });
  it("Ruhezeit (Spät, dann Früh) und ablaufender Nachweis innerhalb der Schwelle", () => {
    const m = betrieb();
    const q = { id: "qx", name: "Nachweis", gueltigMonate: 12 };
    m.qualifikationen = [...m.qualifikationen, q];
    m.personen[0] = { ...m.personen[0], qualifikationen: ["qx"], qualNachweise: [{ qualId: "qx", ablauf: "2026-12-20" }] };
    m.personen[1] = { ...m.personen[1], qualifikationen: ["qx"], qualNachweise: [{ qualId: "qx", ablauf: "2027-03-01" }] };
    m.abweichungen = { "p3|2026-12-14": "N", "p3|2026-12-15": "F" };
    const r = fruehwarnungen(m, HEUTE);
    expect(r.ereignisse.find((e) => e.art === "nachweisablauf")).toMatchObject({ datum: "2026-12-20", anzahl: 1 });
    expect(r.ereignisse.filter((e) => e.art === "nachweisablauf")).toHaveLength(1);
    expect(r.ereignisse.find((e) => e.art === "ruhezeit")).toMatchObject({ datum: "2026-12-15", anzahl: 1 });
  });
  it("zu groß: Kennung statt halber Liste", () => {
    const m = betrieb();
    const zuViele = Math.floor(LEITSTAND_GRENZE.personenTage / (LEITSTAND_SCHWELLEN.unterdeckungTage + 1)) + 1;
    m.personen = Array.from({ length: zuViele }, (_, i) => ({ ...m.personen[0], id: `x${i}` }));
    expect(fruehwarnungen(m, HEUTE)).toEqual({ ok: false, grund: "aufwand" });
  });
});

describe("F12 Abschluss-Prüfliste", () => {
  it("offene Tauschanfragen und negative Konten als Zählwerte; vier Punkte nennt die Prüfliste, was fehlt, steht daneben", () => {
    const m = betrieb();
    m.anfragen = [{ id: "r1", personId: "p1", typ: "tausch", status: "offen", von: "2026-11-05" },
      { id: "r2", personId: "p2", typ: "tausch", status: "genehmigt", von: "2026-11-06" }];
    const r = abschlussPruefliste(m, "2026-11", HEUTE);
    expect(r.ok).toBe(true);
    expect(r.punkte.find((p) => p.art === "tausch_offen")).toMatchObject({ anzahl: 1, ziel: "tauschboerse" });
    expect(r.punkte.find((p) => p.art === "konto_negativ").anzahl).toBe(3);   // kein Dienst: alle im Minus
    expect(r.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(JSON.stringify(r)).not.toMatch(/"p[123]"|Zuname/);
  });
  it("Reihenfolge fest (Schwere vor Art), gleiche Eingabe = gleiche Ausgabe; falscher Monat abgewiesen", () => {
    const m = betrieb();
    expect(abschlussPruefliste(m, "2026-11", HEUTE)).toEqual(abschlussPruefliste(m, "2026-11", HEUTE));
    expect(abschlussPruefliste(m, "2026-13", HEUTE)).toEqual({ ok: false, grund: "monat-ungueltig" });
  });
  it("additive reale Prüfpunkte aus einstempeln/erfassung/anfragen ohne nichtBewertet zu verfälschen und ohne Personen-/Diagnose-Lecks", () => {
    const m = betrieb();
    m.einstempeln = {
      "p1|2026-11-05": { start: "06:00", ende: "14:00", antraege: [
        { id: "k1", status: "offen" },
        { id: "k2", status: "genehmigt" },
      ] },
      "p2|2026-11-06": { start: "06:00", ende: "14:00", antraege: [{ id: "k3", status: "offen", selbstKlaerung: true }] },
      "p3|2026-11-07": { start: "06:00" }, // unvollständiger Stempel
      "p1|2026-10-05": { start: "06:00", antraege: [{ id: "k-alt", status: "offen" }] }, // Vormonat: nicht gezählt
    };
    m.erfassung = {
      "p1|2026-11-08": { start: "06:00", ende: "14:00", bestaetigt: false }, // unbestätigt
      "p2|2026-11-09": { start: "06:00", ende: "14:00", bestaetigt: true }, // bestätigt
      "p3|2026-11-10": { start: "06:00", ende: "14:00", bestaetigt: false, selbstauskunft: { status: "offen" } }, // Antrag, nicht unbestätigt
    };
    m.anfragen = [
      { id: "r1", personId: "p1", typ: "tausch", status: "offen", von: "2026-11-05" },
      { id: "r2", personId: "p2", typ: "abwesenheit", status: "offen", von: "2026-11-12", notiz: "Geheimdiagnose" },
      { id: "r3", personId: "p3", typ: "abwesenheit", status: "genehmigt", von: "2026-11-12" },
    ];
    const r = abschlussPruefliste(m, "2026-11");
    expect(r.ok).toBe(true);
    expect(r.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(r.punkte.find((p) => p.art === "antrag_offen")).toMatchObject({ anzahl: 1, schwere: "pruefen", ziel: "antraege" });
    expect(r.punkte.find((p) => p.art === "korrektur_offen")).toMatchObject({ anzahl: 2, schwere: "pruefen", ziel: "zeiten" });
    expect(r.punkte.find((p) => p.art === "selbstklaerung_offen")).toMatchObject({ anzahl: 1, schwere: "pruefen", ziel: "zeiten" });
    expect(r.punkte.find((p) => p.art === "stempel_unvollstaendig")).toMatchObject({ anzahl: 1, schwere: "pruefen", ziel: "zeiten" });
    expect(r.punkte.find((p) => p.art === "erfassung_unbestaetigt")).toMatchObject({ anzahl: 1, schwere: "hinweis", ziel: "zeiten" });
    expect(r.punkte.find((p) => p.art === "tausch_offen")).toMatchObject({ anzahl: 1, schwere: "pruefen", ziel: "tauschboerse" });
    expect(JSON.stringify(r)).not.toMatch(/"p[123]"|Zuname|Geheimdiagnose|abwesenheit/i);
    // Leerbetrieb ohne diese Felder erfindet keine neuen Prüfpunkte
    const leer = abschlussPruefliste(betrieb(), "2026-11");
    expect(leer.punkte.map((p) => p.art)).toEqual(["konto_negativ"]);
  });
});

describe("F4 Wochenbriefing", () => {
  it("sieben Tage, Priorität durch Rechenkern: Verstoß vor Lücke vor offenem Vorgang vor Frist", () => {
    const m = betrieb({ bedarf: 2 });
    m.abweichungen = { "p3|2026-12-11": "N", "p3|2026-12-12": "F" };
    m.anfragen = [{ id: "r1", personId: "p1", typ: "tausch", status: "offen", von: "2026-12-12" }];
    m.qualifikationen = [...m.qualifikationen, { id: "qx", name: "Nachweis", gueltigMonate: 12 }];
    m.personen[0] = { ...m.personen[0], qualifikationen: ["qx"], qualNachweise: [{ qualId: "qx", ablauf: "2026-12-12" }] };
    const r = wochenbriefing(m, HEUTE);
    expect(r).toMatchObject({ ok: true, von: HEUTE, bis: "2026-12-16" });
    const a = arten(r.punkte);
    expect(a.indexOf("verstoss")).toBe(0);
    expect(a.indexOf("verstoss")).toBeLessThan(a.indexOf("luecke"));
    expect(a.indexOf("luecke")).toBeLessThan(a.indexOf("vorgang"));
    expect(a.indexOf("vorgang")).toBeLessThan(a.indexOf("frist"));
    expect(r.punkte.map((p) => p.prioritaet)).toEqual(r.punkte.map((_, i) => i + 1));
    expect(JSON.stringify(r)).not.toMatch(/"p[123]"|Zuname/);
  });
});

describe("Schalter und Weg POST /api/leitstand-hinweise (echter Handler)", () => {
  let U, r;
  beforeAll(async () => {
    U = await umgebung();
    const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
    const m = betrieb({ bedarf: 1 });
    g.mandanten[0] = { ...m, personen: [...m.personen, ...stab(m.einheiten[0].id)] };
    r = await U.raum("wpi29-hinweise", g);
  }, 180000);
  afterAll(async () => { await U?.aufraeumen(); });
  afterEach(() => { delete process.env.CENTRIC_LEITSTAND_HINWEISE; });
  const an = () => { process.env.CENTRIC_LEITSTAND_HINWEISE = "true"; };
  const rufe = (wer, rumpf) => U.post("leitstand-hinweise", rumpf, r.t[wer]);

  it("nur genau true; aus: den Weg gibt es nicht", async () => {
    for (const w of ["1", "TRUE", ""]) { process.env.CENTRIC_LEITSTAND_HINWEISE = w; expect(leitstandHinweiseAn(), w).toBe(false); }
    delete process.env.CENTRIC_LEITSTAND_HINWEISE;
    expect((await rufe("LT", { art: "fruehwarnungen" })).status).toBe(404);
  });
  it("Leitung: alle drei; Planung: Frühwarnungen und Prüfliste, kein Briefing; nichts wird geschrieben", async () => {
    an();
    const vorher = await U.abdruck(r.name);
    for (const rumpf of [{ art: "fruehwarnungen" }, { art: "abschluss", ym: "2026-11" }, { art: "briefing" }])
      expect(await rufe("LT", rumpf), rumpf.art).toMatchObject({ status: 200, ok: true, art: rumpf.art });
    expect((await rufe("PL", { art: "fruehwarnungen" })).status).toBe(200);
    expect((await rufe("PL", { art: "abschluss", ym: "2026-11" })).status).toBe(200);
    expect((await rufe("PL", { art: "briefing" })).status).toBe(403);
    expect(await U.abdruck(r.name)).toBe(vorher);
  });
  it("Leitung und Planung: gerechnet auf ihrer vollen Sicht, auch was andere Personen betrifft", async () => {
    an();
    const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
    const m = betrieb();
    m.qualifikationen = [...m.qualifikationen, { id: "qx", name: "Nachweis", gueltigMonate: 12 }];
    m.personen[0] = { ...m.personen[0], qualifikationen: ["qx"], qualNachweise: [{ qualId: "qx", ablauf: "2026-12-12" }] };
    m.abweichungen = { "p3|2026-12-14": "N", "p3|2026-12-15": "F" };
    m.anfragen = [{ id: "r1", personId: "p2", typ: "tausch", status: "offen", von: "2026-11-05" }];
    g.mandanten[0] = { ...m, personen: [...m.personen, ...stab(m.einheiten[0].id)] };
    const s = await U.raum("wpi29-sicht", g);
    const hole = (wer, rumpf) => U.post("leitstand-hinweise", rumpf, s.t[wer]);
    for (const wer of ["LT", "PL"]) {
      const f = await hole(wer, { art: "fruehwarnungen" });
      expect(f.ereignisse.find((e) => e.art === "ruhezeit"), wer).toMatchObject({ datum: "2026-12-15", anzahl: 1 });
      expect(f.ereignisse.find((e) => e.art === "nachweisablauf"), wer).toMatchObject({ datum: "2026-12-12", anzahl: 1 });
      const a = await hole(wer, { art: "abschluss", ym: "2026-11" });
      expect(a.punkte.find((p) => p.art === "tausch_offen"), wer).toMatchObject({ anzahl: 1 });
      expect(JSON.stringify([f, a]), wer).not.toMatch(/"p[123]"|Zuname/);
    }
    const b = await hole("LT", { art: "briefing" });
    expect(arten(b.punkte)).toEqual(expect.arrayContaining(["verstoss", "vorgang", "frist"]));
  });
  it("Schichtverantwortung, Beschäftigte, Betriebsrat, Demo: 403; ohne Sitzung 401; fremde Felder und Art abgewiesen", async () => {
    an();
    for (const wer of ["SV", "MA", "BR", "DLT"]) expect((await rufe(wer, { art: "fruehwarnungen" })).status, wer).toBe(403);
    expect((await U.post("leitstand-hinweise", { art: "fruehwarnungen" })).status).toBe(401);
    expect(await rufe("LT", { art: "fruehwarnungen", betrieb: 1 })).toMatchObject({ status: 422, code: "anfrage-ungueltig" });
    expect(await rufe("LT", { art: "prognose" })).toMatchObject({ status: 422, code: "anfrage-ungueltig" });
    const { hinweiseAusgeben, probelaufAusgeben } = await import("../server/lib/auswertung-aktion.mjs");
    const sup = { bestand: r.name, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: false, support: true };
    expect((await hinweiseAusgeben({ store: null, sitzung: sup, rumpf: { art: "fruehwarnungen" }, jetzt: new Date(HEUTE) })).status).toBe(403);
    expect((await probelaufAusgeben({ store: null, sitzung: sup, rumpf: { id: "v1", ym: "2026-12" }, jetzt: new Date(HEUTE) })).status).toBe(403);
  });

  it("verdrahtet F4/F11/F12 auf POST /api/leitstand-hinweise bei CENTRIC_KI_MODUS=an über context.dispatcher (fail-closed)", async () => {
    an();
    const vorherModus = process.env.CENTRIC_KI_MODUS;
    const vorherNot = process.env.CENTRIC_KI_NOTSCHALTER;
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const g = baueLeerenBetrieb({ name: "T-KI", branche: "pflege", email: "ki@example.org", land: "HE", raum: "r" });
    const m = betrieb({ bedarf: 1 });
    const kiAm = "2026-12-01T08:00:00.000Z";
    m.einstellungen = {
      ...m.einstellungen,
      kiSteuerung: {
        betrieb: { an: true, am: kiAm, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: kiAm, vonRolle: "leitung" },
        funktionen: {
          F4: { an: true, am: kiAm, vonRolle: "leitung" },
          F11: { an: true, am: kiAm, vonRolle: "leitung" },
          F12: { an: true, am: kiAm, vonRolle: "leitung" },
        },
      },
    };
    g.mandanten[0] = { ...m, personen: [...m.personen, ...stab(m.einheiten[0].id)] };
    const s = await U.raum("wpi29-ki-wire", g);
    const aufrufe = [];
    const disp = {
      status: () => ({ bereit: true }),
      ausfuehren: async (e) => {
        aufrufe.push(e.funktion);
        const text = e.funktion === "F4"
          ? "Zusammenfassung: 7 offene Lücken im Zeitraum."
          : e.funktion === "F11"
            ? "Zusammenfassung: 22 Unterdeckungen im Zeitraum."
            : "Zusammenfassung: Hinweise zum Abschluss; Zuschlagszuordnung, Vormonatsabweichung und fehlende Zeiterfassung wurden nicht bewertet.";
        return {
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        };
      },
    };
    const postCtx = async (wer, rumpf, ctx) => {
      const req = new Request("http://127.0.0.1:3000/api/leitstand-hinweise", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "x-forwarded-for": "10.83.99.1",
          "content-type": "application/json",
          authorization: `Bearer ${s.t[wer]}`,
        },
        body: JSON.stringify(rumpf),
      });
      const res = await daten(req, ctx);
      return { status: res.status, ...(await res.json()) };
    };
    try {
      // Ohne CENTRIC_KI_MODUS=an: deterministisch ohne zusammenfassung, 0 Dispatcher-Aufrufe
      delete process.env.CENTRIC_KI_MODUS;
      delete process.env.CENTRIC_KI_NOTSCHALTER;
      const aus = await postCtx("LT", { art: "briefing" }, { dispatcher: disp });
      expect(aus.status).toBe(200);
      expect(aus.zusammenfassung).toBeUndefined();
      expect(aufrufe).toHaveLength(0);

      // Mit CENTRIC_KI_MODUS=an: F4, F11, F12 erhalten geprüfte KI-Zusammenfassung
      process.env.CENTRIC_KI_MODUS = "an";
      const rF4 = await postCtx("LT", { art: "briefing" }, { dispatcher: disp });
      const rF11 = await postCtx("PL", { art: "fruehwarnungen" }, { dispatcher: disp });
      const rF12 = await postCtx("LT", { art: "abschluss", ym: "2026-11" }, { dispatcher: disp });
      for (const r of [rF4, rF11, rF12]) {
        expect(r.status).toBe(200);
        expect(r.zusammenfassung).toMatchObject({
          verfuegbar: true,
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        });
      }
      expect(aufrufe).toEqual(["F4", "F11", "F12"]);

      // Mit Notschalter: deterministisch 200 ohne zusammenfassung, 0 weitere Aufrufe
      process.env.CENTRIC_KI_NOTSCHALTER = "true";
      const rNot = await postCtx("LT", { art: "briefing" }, { dispatcher: disp });
      expect(rNot.status).toBe(200);
      expect(rNot.zusammenfassung).toBeUndefined();
      expect(aufrufe).toHaveLength(3);
    } finally {
      if (vorherModus === undefined) delete process.env.CENTRIC_KI_MODUS; else process.env.CENTRIC_KI_MODUS = vorherModus;
      if (vorherNot === undefined) delete process.env.CENTRIC_KI_NOTSCHALTER; else process.env.CENTRIC_KI_NOTSCHALTER = vorherNot;
    }
  });
});
