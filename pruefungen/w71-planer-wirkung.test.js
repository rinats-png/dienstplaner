/* W71 [S]: Der Planer-Faden rechnet die Planwirkung wie der Hauptprozess.
   Bisher lud der Faden (planer-rechenworker.mjs, leere Umgebung, kein AsyncLocalStorage) schichtmodell-wirkung.mjs nicht
   und rechnete immer wie AUS. Jetzt ermittelt der Hauptprozess den wirksamen Zustand je Betrieb unter dem Raum der Anfrage
   (planwirkungFuerFaden: an, Raum, Betrieb, Stichtag) und gibt ihn ALS DATEN mit; der Faden liest keinen Schalter.
   Nur synthetische Daten. */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { kleinerBetrieb } from "./hilfen/rechenpool-betrieb.mjs";

const YM = "2027-01", HEUTE = "2026-12-15";
const FELD = "schichtmodellWirkungAb";
const NAMEN = ["CENTRIC_SCHICHTMODELL_WIRKUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_AB", "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE", "CENTRIC_DATEN"];
const alt = {};
let FP, SP, SW, PA, PW, PR, basis;

/** Betrieb mit einem Modell „nur Nacht“ für jede zweite Person ab 2026-11-01, festgeschriebener Beginn 2027-01-01. */
function betriebMitModell() {
  const m = kleinerBetrieb(12);
  const nacht = m.dienstarten[2].id;
  m.schichtmodelle = [{ id: "nacht", name: "Nacht", tage: [nacht] }];
  m.personen.forEach((p, i) => { if (i % 2 === 0) p.schichtmodellZuordnungen = [{ id: `z${i}`, modellId: "nacht", gueltigAb: "2026-11-01", gueltigBis: null, versatz: 0 }]; });
  m[FELD] = "2027-01-01";
  return m;
}
const tage = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const wirksam = (liste) => {
  process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true"; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
  if (liste === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = liste;
};
const aus = () => { for (const k of NAMEN.slice(0, 3)) delete process.env[k]; };

beforeAll(async () => {
  for (const k of NAMEN) alt[k] = process.env[k];
  basis = await mkdtemp(path.join(tmpdir(), "centric-w71-planer-"));
  process.env.CENTRIC_DATEN = basis; process.env.CENTRIC_ABLAGE = "dateien";
  FP = await import("../server/lib/fachpruefung.mjs");
  SP = await import("../server/lib/schichtmodell-sperre.mjs");
  SW = await import("../server/lib/schichtmodell-wirkung.mjs");
  PA = await import("../server/lib/planer-auftrag.mjs");
  PW = await import("../server/lib/planer-rechenworker.mjs");
  PR = await import("../server/lib/planer-rechenpool.mjs");
});
afterEach(() => { aus(); SW.schichtmodellWirkungVerbinden(); });
afterAll(async () => {
  for (const k of NAMEN) if (alt[k] === undefined) delete process.env[k]; else process.env[k] = alt[k];
  if (PA) await PA.planerAuftraegeSchliessen();
  if (basis) await rm(basis, { recursive: true, force: true });
});

/** Was der Hauptprozess unter diesem Zustand rechnet (planDienst je Person und Tag). */
const planImHaupt = (m, w) => FP.mitPlanwirkung(w, () => m.personen.map((p) => tage.map((d) => FP.planDienst(m, p, d))));
/** Der Planvorschlag (rein, wie im Faden) unter diesem Zustand. */
const vorschlag = (m, w) => PW.rechnen({ art: "vorschlag", bestand: PW.tiefEinfrieren(structuredClone(m)), ym: YM, heute: HEUTE, optionen: { freigabe: true }, wirkung: w });

describe("W71: Planwirkung als Daten an den Planer-Faden", () => {
  it("P1 Zustand je Betrieb im Hauptprozess, unter dem Raum der Anfrage; ohne Schalter, ohne Raum oder fremder Raum: AUS bzw. gesperrt", () => {
    const m = betriebMitModell();
    expect(PA.planwirkungFuerFaden(m, "raum-a")).toEqual({ an: false, raum: null, betrieb: null, stichtag: null });
    wirksam(`raum-a/${m.id}=2027-01-01`);
    SW.schichtmodellWirkungVerbinden();
    expect(SP.imWirkungsRaum("raum-a", () => PA.planwirkungFuerFaden(m, "raum-a"))).toEqual({ an: true, raum: "raum-a", betrieb: m.id, stichtag: "2027-01-01" });
    /* Raum der Anfrage passt nicht zum Besitz, kein Kontext, nicht freigegebener Raum: gesperrt (false). */
    expect(SP.imWirkungsRaum("raum-b", () => PA.planwirkungFuerFaden(m, "raum-a"))).toEqual({ an: true, raum: "raum-a", betrieb: m.id, stichtag: false });
    expect(PA.planwirkungFuerFaden(m, "raum-a")).toEqual({ an: true, raum: "raum-a", betrieb: m.id, stichtag: false });
    expect(SP.imWirkungsRaum("raum-b", () => PA.planwirkungFuerFaden(m, "raum-b"))).toEqual({ an: true, raum: "raum-b", betrieb: m.id, stichtag: false });
    expect(Object.isFrozen(PA.planwirkungFuerFaden(m, "raum-a"))).toBe(true);
  });

  it("P2 mitPlanwirkung: nur für den genannten Betrieb, ungültige Daten wie AUS, danach unverändert der vorige Zustand", () => {
    const m = betriebMitModell();
    const frei = { an: true, raum: "raum-a", betrieb: m.id, stichtag: "2027-01-01" };
    const nAus = planImHaupt(m, undefined), nFrei = planImHaupt(m, frei);
    expect(nFrei).not.toEqual(nAus);
    expect(nFrei[0].every((x) => x === m.dienstarten[2].id)).toBe(true);           // Person 0: Modell „nur Nacht“
    expect(nFrei[1]).toEqual(nAus[1]);                                               // Person 1 ohne Zuordnung: Betriebsfolge
    for (const w of [{ ...frei, stichtag: false }, { ...frei, betrieb: "anderer" }, { ...frei, an: false }, { ...frei, stichtag: "kaputt" },
      { ...frei, stichtag: "2027-01-15" }, null, "true", { an: "true", stichtag: "2027-01-01", betrieb: m.id }])
      expect(planImHaupt(m, w), JSON.stringify(w)).toEqual(nAus);
    /* Der Zustand des Hauptprozesses bleibt (hier: verbunden, Schalter aus). */
    expect(FP.schichtmodellWirkungAktiv()).toBe(false);
    FP.schichtmodellWirkungSetzen(true); FP.schichtmodellStichtagSetzen("2027-01-01");
    FP.mitPlanwirkung(undefined, () => expect(FP.schichtmodellWirkungAktiv()).toBe(false));
    expect(FP.schichtmodellWirkungAktiv()).toBe(true);
    expect(FP.schichtmodellStichtag(m)).toBe("2027-01-01");
  });

  it("P3 Planvorschlag (rein, wie im Faden): freigegeben = Rechnung des Hauptprozesses mit Wirkung, nicht freigegeben = wie AUS", async () => {
    const m = betriebMitModell();
    const frei = { an: true, raum: "raum-a", betrieb: m.id, stichtag: "2027-01-01" };
    const gesperrt = { ...frei, stichtag: false };
    const rFrei = vorschlag(m, frei), rGesperrt = vorschlag(m, gesperrt), rOhne = vorschlag(m, undefined);
    expect(rFrei.ok && rGesperrt.ok && rOhne.ok).toBe(true);
    expect(rFrei.ergebnis.planer.status).toBe("ok");
    /* Abgleich mit dem Hauptprozess: derselbe Vorschlag unter demselben Zustand. */
    const { planerEinstieg } = await import("../server/lib/engine/planer.mjs");
    const { mitTagesdatum } = await import("../server/lib/engine/zeit.mjs");
    const direkt = (w) => { const k = structuredClone(m); return FP.mitPlanwirkung(w, () => mitTagesdatum(HEUTE, () => planerEinstieg(k, YM, { freigabe: true, knopf: true, heute: HEUTE }))); };   // je Lauf eine eigene Kopie (Zwischenspeicher der Engine hängt am Bestand)
    expect(rFrei.ergebnis.planer).toEqual(structuredClone(direkt(frei)));
    expect(rGesperrt.ergebnis.planer).toEqual(structuredClone(direkt(undefined)));
    expect(rGesperrt).toEqual(rOhne);
    expect(rFrei).not.toEqual(rGesperrt);
    /* Kein Vorschlag setzt eine Modellperson an einem freien Tag ein, den planDienst unter der Wirkung nicht vorsieht — und die Grundlage
       folgt planDienst: Tage ohne Vorschlag tragen bei Modellpersonen den Nachtdienst. */
    const gesetzt = new Set((rFrei.ergebnis.planer.gesetzt || []).map((g) => `${g.personId}|${g.datum}`));
    const plan = planImHaupt(m, frei);
    m.personen.forEach((p, i) => tage.forEach((d, k) => {
      if (i % 2 === 0 && !gesetzt.has(`${p.id}|${d}`)) expect(plan[i][k], `${p.id} ${d}`).toBe(m.dienstarten[2].id);
    }));
  });

  it("P4 echter Faden über den Pool: der mitgegebene Zustand wirkt dort; er gehört zum Fingerprint", { timeout: 180000 }, async () => {
    const m = betriebMitModell();
    const frei = { an: true, raum: "raum-a", betrieb: m.id, stichtag: "2027-01-01" };
    const pool = PR.rechenpoolErzeugen({ grenzen: { laufzeitMs: 170000, speicherMb: 2048, jungMb: 64 } });
    try {
      const besitz = { raum: "raum-a", mandantId: m.id, wer: "p:1" };
      const a = pool.einreihen({ art: "vorschlag", besitz, bestand: m, ym: YM, heute: HEUTE, optionen: { freigabe: true }, wirkung: frei });
      const b = pool.einreihen({ art: "vorschlag", besitz, bestand: m, ym: YM, heute: HEUTE, optionen: { freigabe: true }, wirkung: { ...frei, stichtag: false } });
      expect(a.ok && b.ok).toBe(true);
      expect(b.auftragId).not.toBe(a.auftragId);
      const [ea, eb] = await Promise.all([pool.warten(a.auftragId, besitz), pool.warten(b.auftragId, besitz)]);
      expect(ea.zustand).toBe("fertig"); expect(eb.zustand).toBe("fertig");
      const ohneAbw = (res) => {
        expect("abweichungen" in res.ergebnis.planer).toBe(true);
        const { abweichungen: _ab, ...planer } = res.ergebnis.planer;
        void _ab;
        return { ...res.ergebnis, planer };
      };
      expect("abweichungen" in ea.ergebnis.planer).toBe(false);
      expect("abweichungen" in eb.ergebnis.planer).toBe(false);
      expect(ea.ergebnis).toEqual(ohneAbw(vorschlag(m, frei)));
      expect(eb.ergebnis).toEqual(ohneAbw(vorschlag(m, undefined)));
      /* Ungültiger Zustand: abgewiesen, nicht still AUS. */
      expect(pool.einreihen({ art: "vorschlag", besitz, bestand: m, ym: YM, heute: HEUTE, wirkung: { an: true, stichtag: 5 } }))
        .toMatchObject({ ok: false, code: "planer-auftrag-ungueltig" });
    } finally { await pool.schliessen(); }
  });

  it("P5 auftragStarten ermittelt den Zustand selbst (Raum der Anfrage) und gibt ihn dem Faden mit", { timeout: 180000 }, async () => {
    const m = betriebMitModell();
    wirksam(`raum-a/${m.id}=2027-01-01`);
    SW.schichtmodellWirkungVerbinden();
    const { vorschlagBasis } = await import("../server/lib/engine/planer-uebernahme.mjs");
    const lauf = (raum) => new Promise((fertig, fehl) => {
      const st = SP.imWirkungsRaum(raum, () => PA.auftragStarten({ art: "vorschlag", besitz: { raum: "raum-a", mandantId: m.id, wer: `p:${raum}` }, m, ym: YM, heute: HEUTE,
        basis: vorschlagBasis(m, YM), optionen: { freigabe: true },
        abschluss: async (ergebnis) => { fertig(ergebnis); return { zustand: "fertig", status: 200, daten: {} }; } }));
      if (!st.ok) fehl(new Error(JSON.stringify(st)));
    });
    const [frei, fremd] = await Promise.all([lauf("raum-a"), lauf("raum-b")]);
    const ohneAbw = (res) => {
      expect("abweichungen" in res.ergebnis.planer).toBe(true);
      const { abweichungen: _ab, ...planer } = res.ergebnis.planer;
      void _ab;
      return { ...res.ergebnis, planer };
    };
    expect("abweichungen" in frei.planer).toBe(false);
    expect("abweichungen" in fremd.planer).toBe(false);
    expect(frei).toEqual(ohneAbw(vorschlag(m, { an: true, raum: "raum-a", betrieb: m.id, stichtag: "2027-01-01" })));
    expect(fremd).toEqual(ohneAbw(vorschlag(m, undefined)));
  });

  it("P6 der Faden liest keinen Schalter der Planwirkung und lädt schichtmodell-wirkung.mjs nicht; die Umgebung des Fadens bleibt ohne sie", async () => {
    const { readFile } = await import("node:fs/promises");
    const quelle = await readFile(new URL("../server/lib/planer-rechenworker.mjs", import.meta.url), "utf8");
    expect(quelle).not.toMatch(/schichtmodell-wirkung|schalter\.mjs|wirkungsraum|CENTRIC_SCHICHTMODELL/);
    expect(PR.UMGEBUNG_ERLAUBT.filter((k) => /SCHICHTMODELL/.test(k))).toEqual([]);
  });

  /* Opus-Nacharbeit W71 (1): Der Nachweis des Wirkungsbeginns (wer, Rolle, wann) ist für die Rechnung ohne Belang. Er bleibt an
     BEIDEN Stellen gemeinsam draußen — in der Projektion für den Faden und in der Basis des Vorschlags —, damit der Faden keinen
     Namen und keine Rolle trägt und der Basisabgleich stabil bleibt. */
  it("P7 kein Nachweisfeld im Faden-Auftrag; Basis aus Projektion = Basis aus dem Betrieb; ein neuer Nachweis ändert die Basis nicht", async () => {
    const { vorschlagBasis } = await import("../server/lib/engine/planer-uebernahme.mjs");
    const m = betriebMitModell();
    m[SP.NACHWEIS_FELD] = { durch: "Vera Leitwerk (leitung)", am: "2026-12-01T08:00:00.000Z", quelle: "festgeschrieben" };
    const proj = PA.projektionFuerFaden(m);
    expect(Object.keys(proj)).not.toContain(SP.NACHWEIS_FELD);
    expect(Object.keys(proj).filter((k) => /nachweis/i.test(k))).toEqual([]);
    expect(JSON.stringify(proj)).not.toContain("Vera Leitwerk");
    expect(JSON.stringify(proj)).not.toContain("(leitung)");
    /* die übrigen Schichtmodellfelder bleiben im Faden */
    expect(proj[FELD]).toBe("2027-01-01");
    expect(proj.schichtmodelle).toEqual(m.schichtmodelle);
    const b = vorschlagBasis(m, YM);
    expect(vorschlagBasis(proj, YM)).toBe(b);
    expect(vorschlagBasis({ ...m, [SP.NACHWEIS_FELD]: { durch: "Otto Zweit (planung)", am: "2026-12-02T09:00:00.000Z" } }, YM)).toBe(b);
    const ohne = { ...m }; delete ohne[SP.NACHWEIS_FELD];
    expect(vorschlagBasis(ohne, YM)).toBe(b);
    /* der Wirkungsbeginn selbst bleibt Teil der Basis */
    expect(vorschlagBasis({ ...m, [FELD]: "2027-02-01" }, YM)).not.toBe(b);
  });

  /* Opus-Nacharbeit W71 (2): mitPlanwirkung setzt den Zustand und stellt ihn im finally zurück. Das trägt nur, solange rechnen()
     strikt synchron ist — ein await darin ließe den Zustand für fremde Arbeit stehen. */
  it("P8 rechnen() ist synchron: kein async/await in rechnen und rechnenOhneRahmen, das Ergebnis ist kein Promise", async () => {
    const { readFile } = await import("node:fs/promises");
    const quelle = await readFile(new URL("../server/lib/planer-rechenworker.mjs", import.meta.url), "utf8");
    const rumpf = (name) => {
      const i = quelle.search(new RegExp(`function ${name}\\(`));
      expect(i, name).toBeGreaterThan(-1);
      const rest = quelle.slice(i);
      const ende = rest.search(/\n}\n/);
      expect(ende, name).toBeGreaterThan(-1);
      return { vor: quelle.slice(Math.max(0, i - 6), i), text: rest.slice(0, ende) };
    };
    for (const name of ["rechnen", "rechnenOhneRahmen"]) {
      const { vor, text } = rumpf(name);
      expect(vor, name).not.toMatch(/async\s*$/);
      expect(text, name).not.toMatch(/\bawait\b|\basync\b|\.then\(/);
    }
    expect(quelle).toMatch(/nur synchron, nie async/);
    const r = vorschlag(betriebMitModell(), undefined);
    expect(r).not.toBeInstanceOf(Promise);
    expect(typeof (/** @type {any} */ (r)).then).toBe("undefined");
    expect(r.ok).toBe(true);
  });
});
