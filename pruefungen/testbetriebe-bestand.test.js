/* ==========================================================================
   TESTBETRIEBE: synthetische Bestandsdaten für vier Testunternehmen (werkzeug/testbetriebe-bestand.mjs)

   Betreiberfreigabe für synthetische Testunternehmen vom 17.12.2026. Geprüft wird gegen die echten Wege:
   - Format: POST /api/bestand-anlegen (Handler server/funktionen/daten.mjs, Wegwerf-Ablage) nimmt den Inhalt an,
     und die gespeicherten Betriebe behalten Plan, Personen und Pakete; Schalter der Branchenmodule fehlen danach
     (sie setzt nur die Leitung), die Moduldaten bestehen die Prüfungen der Module.
   - Prüfengine (pruefen): je Betrieb genau die bewusst gesetzten Beispielbefunde, kein Massenbefund; die zwei
     Engine-Hinweise (freie Sonntage im Januar, Katalog-Hinweise) werden gesondert ausgewiesen.
   - Inhalt: Personenzahl und Rollen, nur erfundene Adressen (.invalid), Pausen nach § 4 ArbZG, Determinismus.
   Feste Uhr (nur Date) am Stichtag; synthetische Daten, kein Netz, keine Geheimnisse.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pruefen, dienstartPause } from "../src/lib/fachlogik.js";
import { pauseGenuegt } from "../server/lib/regelwerk.mjs";
import { modulAktiv, modulGebucht, BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeObjekte } from "../server/lib/modul-posten.mjs";
import { pruefeBereiche } from "../server/lib/modul-bereichsplan.mjs";
import { pruefePflegeNiveaus } from "../server/lib/modul-pflegequal.mjs";
import { pruefeBereitschaftStufe } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefeFunktionsbereiche } from "../server/lib/modul-funktionsdienst.mjs";
import { pruefeRotationEintrag } from "../server/lib/modul-rotation.mjs";
import {
  BESTAND_VERSION, BEWUSSTE_BEFUNDE, ENGINE_HINWEISE, PLAN_BIS, PLAN_VON, STICHTAG, TESTBETRIEBE, TESTBETRIEBE_PERSONEN,
  moduldaten, testbetriebBestand, testhausLinde, testklinikMitte, testladenEck, testwacheNord, testwerkOst,
} from "../werkzeug/testbetriebe-bestand.mjs";

vi.setConfig({ testTimeout: 120000 });

/* Kundenrollen wie server/lib/rechte.mjs (KUNDENROLLEN). */
const KUNDENROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const WIRT = "127.0.0.1:3000";
const kopie = (x) => JSON.parse(JSON.stringify(x));
/** Erwartung je Betrieb: Personenzahl, Mindestzahl Schichtverantwortliche und Mitarbeitende, Pakete. */
const ERWARTUNG = {
  sicherheit: { personen: 25, subplaner: 3, mitarbeiter: 15, pakete: ["sicherheit"], erzeuge: testwacheNord },
  pflege: { personen: 30, subplaner: 3, mitarbeiter: 20, pakete: ["pflege"], erzeuge: testhausLinde },
  klinik: { personen: 45, subplaner: 4, mitarbeiter: 30, pakete: ["klinik"], erzeuge: testklinikMitte },
  laden: { personen: 6, subplaner: 1, mitarbeiter: 2, pakete: [], erzeuge: testladenEck },
  industrie: { personen: 36, subplaner: 3, mitarbeiter: 25, pakete: ["industrie"], erzeuge: testwerkOst },
};
const BETRIEBE = Object.keys(ERWARTUNG);

/* Feste Uhr (nur Date): Ablaufdaten der Nachweise rechnen gegen „heute“. */
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`${STICHTAG}T10:00:00Z`)); });
afterAll(() => { vi.useRealTimers(); });

describe("Betriebe und Personenliste", () => {
  it("fünf Betriebe mit den vereinbarten Kennungen und Funktionen", () => {
    expect(TESTBETRIEBE.map((b) => b.schluessel)).toEqual(BETRIEBE);
    expect(TESTBETRIEBE.map((b) => b.name)).toEqual(["Testwache Nord", "Testhaus Linde", "Testklinik Mitte", "Testladen Eck", "Testwerk Ost"]);
    expect(TESTBETRIEBE.map((b) => b.branche)).toEqual(["sicherheit", "pflege", "klinik", "handel", "produktion"]);
    for (const b of TESTBETRIEBE) expect(b.erzeuge().id).toBe(b.mandantId);
  });

  it.each(BETRIEBE)("%s: Personenzahl, Rollenvollständigkeit, Kennungen", (k) => {
    const e = ERWARTUNG[k];
    const m = e.erzeuge();
    expect(m.personen).toHaveLength(e.personen);
    const rolle = (r) => m.personen.filter((p) => p.rolle === r);
    expect(rolle("leitung")).toHaveLength(1);
    expect(rolle("planer")).toHaveLength(1);
    expect(rolle("betriebsrat")).toHaveLength(1);
    expect(rolle("subplaner").length).toBeGreaterThanOrEqual(e.subplaner);
    expect(rolle("mitarbeiter").length).toBeGreaterThanOrEqual(e.mitarbeiter);
    for (const p of m.personen) expect(KUNDENROLLEN).toContain(p.rolle);
    expect(new Set(m.personen.map((p) => p.id)).size).toBe(m.personen.length);
    expect(new Set(m.personen.map((p) => p.email)).size).toBe(m.personen.length);
    expect(new Set(m.personen.map((p) => `${p.vorname} ${p.nachname}`)).size).toBe(m.personen.length);
    expect(m.einstellungen.wochenstunden).toBeGreaterThan(0);
    for (const p of m.personen) {
      expect(p.wochenstunden, p.id).toBeGreaterThan(0);
      expect(p.urlaubsanspruch, p.id).toBeGreaterThan(0);
    }
  });

  it("die Personenliste für Zugangscodes deckt alle Personen ab und passt zu den Betrieben", () => {
    expect(TESTBETRIEBE_PERSONEN).toHaveLength(Object.values(ERWARTUNG).reduce((s, e) => s + e.personen, 0));
    for (const k of BETRIEBE) {
      const m = ERWARTUNG[k].erzeuge();
      const liste = TESTBETRIEBE_PERSONEN.filter((x) => x.betrieb === k);
      expect(liste.map((x) => x.personId)).toEqual(m.personen.map((p) => p.id));
      for (const x of liste) {
        const p = m.personen.find((y) => y.id === x.personId);
        expect([x.mandantId, x.name, x.rolle, x.bereich]).toEqual([m.id, `${p.vorname} ${p.nachname}`, p.rolle, p.bereich]);
      }
      const rollen = new Set(liste.map((x) => x.rolle));
      for (const r of ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]) expect(rollen.has(r), `${k} ${r}`).toBe(true);
    }
  });

  it("nur erfundene Adressen: E-Mail endet auf @beispiel.invalid, keine echten Adressen in den Texten", () => {
    for (const k of BETRIEBE) {
      const text = JSON.stringify(ERWARTUNG[k].erzeuge());
      const adressen = text.match(/[^\s"\\,;]*@[^\s"\\,;]+/g) || [];
      expect(adressen.length).toBeGreaterThan(0);
      for (const a of adressen) expect(a, `${k} ${a}`).toMatch(/@beispiel\.invalid$/);
      expect(text).not.toMatch(/https?:\/\//);
      expect(text).not.toMatch(/\+?\d{2,4}[ /-]\d{3,}[ /-]?\d{3,}/);
    }
  });

  it("keine Zahlungs- und Mailwirkung: keine Rechnungen, keine Zahlungsdaten, keine Benachrichtigung", () => {
    const b = testbetriebBestand();
    expect(b.rechnungen).toEqual([]);
    expect(b.tarife).toEqual([]);
    for (const m of b.mandanten) {
      expect(JSON.stringify(m)).not.toMatch(/iban|bic|stripe|smtp|passwort|password|token/i);
      for (const p of m.personen) expect(p.benachrichtigung.push).toBe(false);
      if (m.preisgestaltung) expect(m.preisgestaltung.pilot.grund).toContain("keine Berechnung");
    }
  });
});

describe("Dienstarten und Plan", () => {
  it.each(BETRIEBE)("%s: Pausen nach § 4 ArbZG, Dienstarten vollständig", (k) => {
    const m = ERWARTUNG[k].erzeuge();
    expect(m.dienstarten.length).toBeGreaterThanOrEqual(2);
    for (const d of m.dienstarten) {
      if (d.form === "ruf") continue;
      expect(pauseGenuegt({ start: d.start, ende: d.ende, pause: d.pause }), `${k} ${d.id}`).toBe(true);
      expect(d.pause, `${k} ${d.id}`).toBeGreaterThanOrEqual(dienstartPause(d.start, d.ende));
    }
    /* Beispiele der Vorschrift: bis 6 h keine Pflicht, über 6 h mindestens 30 min, über 9 h mindestens 45 min. */
    expect([dienstartPause("07:00", "13:00"), dienstartPause("06:00", "14:15"), dienstartPause("06:00", "16:00")]).toEqual([0, 30, 45]);
  });

  it.each(BETRIEBE)("%s: Plan lückenlos für das Planfenster, nur bekannte Dienstarten und Personen", (k) => {
    const m = ERWARTUNG[k].erzeuge();
    const dienste = new Set(m.dienstarten.map((d) => d.id));
    const ids = new Set(m.personen.map((p) => p.id));
    const eintraege = Object.entries(m.abweichungen);
    expect(eintraege.length).toBeGreaterThan(m.personen.length * 10);
    for (const [schluessel, dienst] of eintraege) {
      const [pid, tag] = schluessel.split("|");
      expect(ids.has(pid), schluessel).toBe(true);
      expect(dienste.has(dienst), schluessel).toBe(true);
      expect(tag >= PLAN_VON && tag <= PLAN_BIS, schluessel).toBe(true);
    }
    /* Der Plan reicht über beide Monate. */
    expect(eintraege.some(([s]) => s.split("|")[1].startsWith("2026-12"))).toBe(true);
    expect(eintraege.some(([s]) => s.split("|")[1].startsWith("2027-01"))).toBe(true);
    /* Abwesende sind nicht eingeteilt; Urlaub und Krankheit kommen vor. */
    for (const a of m.abwesenheiten)
      for (const [schluessel] of eintraege) {
        const [pid, tag] = schluessel.split("|");
        expect(pid === a.personId && tag >= a.von && tag <= a.bis, `${schluessel} in ${a.art}`).toBe(false);
      }
    expect(new Set(m.abwesenheiten.map((a) => a.art))).toEqual(expect.objectContaining(new Set(["urlaub", "krank"])));
    for (const p of m.personen) expect(p.qualNachweise.length, p.id).toBe(p.qualifikationen.length);
  });

  it("Qualifikationen mit Ablaufdaten kommen vor, in jedem Betrieb mit Qualifikationsnachweisen", () => {
    for (const k of BETRIEBE) {
      const m = ERWARTUNG[k].erzeuge();
      const abl = m.personen.flatMap((p) => p.qualNachweise).filter((n) => typeof n.ablauf === "string");
      expect(abl.length, k).toBeGreaterThan(3);
      for (const n of abl) expect(n.ablauf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("Mehrfachzugehörigkeit und Vertretung: Klinik und Pflege nutzen Springer, die Klinik zusätzlich eine Zugehörigkeit mit Wechsel", () => {
    for (const k of ["sicherheit", "pflege", "klinik"]) {
      const m = ERWARTUNG[k].erzeuge();
      expect(m.personen.filter((p) => p.springer).length, k).toBeGreaterThanOrEqual(2);
      expect(Object.keys(m.einsatzbereiche).length, k).toBeGreaterThan(0);
      const pool = m.einheiten.filter((e) => e.pool).map((e) => e.id);
      for (const p of m.personen.filter((x) => x.springer)) expect(pool).toContain(p.zugehoerigkeit[0].einheitId);
    }
    const klinik = testklinikMitte();
    expect(klinik.personen.some((p) => p.zugehoerigkeit.length > 1)).toBe(true);
    expect(klinik.einheiten.length).toBeGreaterThanOrEqual(5);
  });
});

describe("Prüfengine", () => {
  const befunde = (m) => pruefen(m, PLAN_VON, PLAN_BIS);
  const zaehle = (liste) => {
    const z = {};
    for (const b of liste) z[`${b.art}/${b.schwere}`] = (z[`${b.art}/${b.schwere}`] || 0) + 1;
    return z;
  };
  const hinweisArt = new Set(ENGINE_HINWEISE.map((h) => h.art));

  it.each(BETRIEBE)("%s: genau die bewusst gesetzten Beispielbefunde, daneben nur die Engine-Hinweise", (k) => {
    const m = ERWARTUNG[k].erzeuge();
    const alle = befunde(m);
    const eigene = alle.filter((b) => !hinweisArt.has(b.art));
    const erwartet = BEWUSSTE_BEFUNDE[k];
    expect(erwartet.length).toBeGreaterThanOrEqual(2);
    expect(erwartet.length).toBeLessThanOrEqual(4);
    expect(eigene.map((b) => `${b.art}/${b.schwere}`).sort(), JSON.stringify(zaehle(eigene))).toEqual(erwartet.map((e) => `${e.art}/${e.schwere}`).sort());
    /* Engine-Hinweise: freie Sonntage nur als Warnung, Katalog-Hinweise nur als Information; nie ein Verstoß. */
    for (const b of alle.filter((x) => hinweisArt.has(x.art)))
      expect(["warn", "info"], `${k} ${b.art}`).toContain(b.schwere);
    expect(alle.filter((b) => b.art === "sonntagsfrei" && b.datum < "2027-01-01")).toEqual([]);
    expect(alle.length).toBeLessThanOrEqual(erwartet.length + m.personen.length + 4);
  });

  it.each(BETRIEBE)("%s: keine Lücke in der Besetzung, kein Pausen-, Schutz- oder Tagesgrenzenbefund", (k) => {
    const alle = befunde(ERWARTUNG[k].erzeuge());
    for (const art of ["pause", "schutz", "tagesgrenze", "arbeitszeitverteilung", "urlaub", "vorsorge", "entgelt", "nachtfolge", "sonntagsfrei-gesperrt"])
      expect(alle.filter((b) => b.art === art), `${k} ${art}`).toEqual([]);
    expect(alle.filter((b) => b.art === "besetzung" && b.schwere === "danger")).toEqual([]);
  });

  it("jeder Betrieb zeigt seine Beispielbefunde mit verständlichem Text (Nachweis, Ruhezeit, Fachkraft, Sperre, Folge, Besetzung)", () => {
    const arten = new Set(BETRIEBE.flatMap((k) => befunde(ERWARTUNG[k].erzeuge()).map((b) => b.art)));
    for (const a of ["nachweis", "ruhezeit", "fachkraft", "sperre", "folge", "besetzung"]) expect(arten.has(a), a).toBe(true);
    for (const k of BETRIEBE)
      for (const b of befunde(ERWARTUNG[k].erzeuge()).filter((x) => !hinweisArt.has(x.art))) {
        expect(String(b.titel).length, `${k} ${b.art}`).toBeGreaterThan(10);
        expect(String(b.text).length, `${k} ${b.art}`).toBeGreaterThan(10);
      }
  });

  it("Befundzahlen sind unabhängig von der Systemzeit des Aufrufs, solange der Stichtag gilt", () => {
    const vorher = befunde(testladenEck());
    vi.setSystemTime(new Date(`${STICHTAG}T23:30:00Z`));
    try { expect(befunde(testladenEck())).toEqual(vorher); } finally { vi.setSystemTime(new Date(`${STICHTAG}T10:00:00Z`)); }
  });
});

describe("Determinismus", () => {
  it("zweimal erzeugt ist byte-gleich, auch bei anderer Systemzeit", () => {
    const a = JSON.stringify(testbetriebBestand({ mitModulen: true }));
    vi.setSystemTime(new Date("2031-03-05T04:05:06Z"));
    try { expect(JSON.stringify(testbetriebBestand({ mitModulen: true }))).toBe(a); } finally { vi.setSystemTime(new Date(`${STICHTAG}T10:00:00Z`)); }
  });
  it("jeder Aufruf liefert eine eigene Kopie", () => {
    const a = testladenEck();
    a.personen.length = 0;
    a.abweichungen = {};
    expect(testladenEck().personen).toHaveLength(6);
    expect(Object.keys(testladenEck().abweichungen).length).toBeGreaterThan(0);
  });
  it("Bestandsform: Version, leere Listen, vier Mandanten", () => {
    const b = testbetriebBestand();
    expect([b.version, b.stand, b.session]).toEqual([BESTAND_VERSION, 0, null]);
    expect(b.mandanten.map((m) => m.id)).toEqual(TESTBETRIEBE.map((x) => x.mandantId));
    expect(testbetriebBestand({ betriebe: ["laden"] }).mandanten).toHaveLength(1);
    expect(() => testbetriebBestand({ betriebe: ["gibtsnicht"] })).toThrow();
  });
});

describe("Branchenmodule", () => {
  it("Pakete und Pilot stehen im Betrieb, Schalter nicht (nur die Leitung setzt sie)", () => {
    for (const k of BETRIEBE) {
      const m = ERWARTUNG[k].erzeuge();
      expect(m.pakete, k).toEqual(ERWARTUNG[k].pakete);
      expect(m.einstellungen.branchenmodule, k).toBeUndefined();
      if (m.pakete.length) expect(m.preisgestaltung.pilot.von).toBe("Betreiber");
    }
    const alleModule = (m) => BRANCHENMODULE.filter((x) => modulGebucht(m, x.id)).map((x) => x.id);
    expect(alleModule(testwacheNord())).toEqual(expect.arrayContaining(["posten", "wachbuch", "objektbericht"]));
    expect(alleModule(testhausLinde())).toEqual(expect.arrayContaining(["bereichsplan", "pflegequal"]));
    expect(alleModule(testklinikMitte())).toEqual(expect.arrayContaining(["bereitschaftsdienst", "funktionsdienst", "rotation"]));
    expect(alleModule(testladenEck())).toEqual([]);
  });

  it("Moduldaten bestehen die Prüfungen der Module", () => {
    const wache = testwacheNord({ mitModulen: true });
    expect(pruefeObjekte(wache.objekte)).toBeNull();
    const einheiten = new Set(wache.einheiten.map((e) => e.id));
    for (const o of wache.objekte) {
      expect(einheiten.has(o.einheitId)).toBe(true);
      for (const p of o.posten) {
        expect(einheiten.has(p.einheitId)).toBe(true);
        for (const d of Object.keys(p.soll)) expect(wache.dienstarten.some((x) => x.id === d), `${p.id} ${d}`).toBe(true);
        for (const q of p.qualifikationen || []) expect(wache.qualifikationen.some((x) => x.id === q)).toBe(true);
      }
    }
    const linde = testhausLinde({ mitModulen: true });
    expect(pruefeBereiche(linde.einheiten)).toBeNull();
    expect(pruefePflegeNiveaus(linde.pflegeNiveaus, linde.qualifikationen)).toBeNull();
    const klinik = testklinikMitte({ mitModulen: true });
    expect(pruefeBereiche(klinik.einheiten)).toBeNull();
    expect(pruefePflegeNiveaus(klinik.pflegeNiveaus, klinik.qualifikationen)).toBeNull();
    for (const s of klinik.bereitschaftStufen) expect(pruefeBereitschaftStufe(s, klinik.bereitschaftStufen)).toBeNull();
    expect(pruefeFunktionsbereiche(klinik.funktionsbereiche)).toBeNull();
    for (const e of Object.values(klinik.rotationen)) expect(pruefeRotationEintrag(e, { einheiten: klinik.einheiten })).toBeNull();
    for (const e of Object.values(klinik.rotationen)) expect(klinik.personen.some((p) => p.id === e.personId)).toBe(true);
  });

  it("mit Modulen: die Schalter wirken, nur Wachbuch und Objektbericht warten auf die Bestätigung der Leitung", () => {
    const wache = testwacheNord({ mitModulen: true });
    expect(modulAktiv(wache, "posten")).toBe(true);
    expect(modulAktiv(wache, "wachbuch")).toBe(false);
    expect(modulAktiv(wache, "objektbericht")).toBe(false);
    expect(moduldaten("sicherheit").offeneBestaetigung).toEqual(["wachbuch", "objektbericht"]);
    expect(wache.einstellungen.branchenmodule.wachbuch.mitbestimmung).toBeUndefined();
    expect(modulAktiv(testhausLinde({ mitModulen: true }), "pflegequal")).toBe(true);
    const klinik = testklinikMitte({ mitModulen: true });
    for (const id of ["bereichsplan", "pflegequal", "bereitschaftsdienst", "funktionsdienst", "rotation"]) expect(modulAktiv(klinik, id), id).toBe(true);
    expect(() => moduldaten("gibtsnicht")).toThrow();
  });

  it("mit Modulen bleiben die Befunde der Betriebe dieselben (Moduldaten erzeugen keinen Massenbefund)", () => {
    const hinweisArt = new Set(ENGINE_HINWEISE.map((h) => h.art));
    const istPresse3Info = (b) => b.art === "branche" && b.schwere === "info" && b.modul === "anlagen"
      && b.regelId === "ANLAGEN-BESETZUNG-01" && b.text === "Laufzeit unbekannt (Presse 3) — Anlagenbesetzung nicht bewertbar";
    for (const k of BETRIEBE) {
      const ohne = pruefen(ERWARTUNG[k].erzeuge(), PLAN_VON, PLAN_BIS).filter((b) => !hinweisArt.has(b.art));
      const mitRoh = pruefen(ERWARTUNG[k].erzeuge({ mitModulen: true }), PLAN_VON, PLAN_BIS).filter((b) => !hinweisArt.has(b.art));
      /* W4-A (4a2188633) verdrahtet ANLAGEN-BESETZUNG-01 in pruefen(); testwerkOst lässt Presse 3 bewusst ohne Laufzeitkalender. */
      const presse3 = mitRoh.filter(istPresse3Info);
      expect(presse3.length, `${k}: Presse 3 Info-Hinweise`).toBe(k === "industrie" ? 62 : 0);
      const mit = mitRoh.filter((b) => !istPresse3Info(b));
      expect(mit.length, k).toBeLessThanOrEqual(ohne.length + 3);
    }
  });
});

describe("Anlage über den Server (POST /api/bestand-anlegen)", () => {
  let wurzel, laden, daten, B, betreiber;
  let nr = 0;
  const alt = {};
  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: { host: WIRT, origin: `http://${WIRT}`,
      "x-forwarded-for": `10.36.0.${nr}`, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
    return { status: a.status, ...(await a.json().catch(() => ({}))) };
  };
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-testbetriebe-"));
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"]) alt[k] = process.env[k];
    Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const code = "TBET-AAAA-0001";
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: "betr", bestand: "tbet-betreiber", rolle: "betreiber",
      person: null, betrieb: 0, angelegt: "2026-01-01T00:00:00.000Z" });
    betreiber = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
    expect(betreiber).toBeTruthy();
  }, 120000);
  afterAll(async () => {
    for (const [k, v] of Object.entries(alt)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it.each(BETRIEBE)("%s: wird als eigener Inhalt angenommen und gespeichert, Plan und Personen bleiben", async (k) => {
    const m = ERWARTUNG[k].erzeuge({ mitModulen: true });
    const ziel = `tbet-${k}-pruefung`;
    const a = await anfrage("/api/bestand-anlegen", { rumpf: { bestand: ziel, inhalt: testbetriebBestand({ betriebe: [k], mitModulen: true }) }, token: betreiber });
    expect(a.status, JSON.stringify(a).slice(0, 600)).toBe(200);
    const gespeichert = (await B.bestandLesen(laden(), ziel)).bestand.mandanten;
    expect(gespeichert).toHaveLength(1);
    const g = gespeichert[0];
    expect(g.id).toBe(m.id);
    expect(g.personen.map((p) => p.id)).toEqual(m.personen.map((p) => p.id));
    expect(g.personen.map((p) => p.rolle)).toEqual(m.personen.map((p) => p.rolle));
    expect(g.abweichungen).toEqual(m.abweichungen);
    expect(g.abwesenheiten).toEqual(m.abwesenheiten);
    expect(g.dienstarten.map((d) => [d.id, d.pause])).toEqual(m.dienstarten.map((d) => [d.id, d.pause]));
    expect(g.pakete).toEqual(m.pakete);
    /* Schalter und Bestätigungen bringt ein Inhalt nicht mit; auch Moduldaten entstehen erst über die Schreibwege der Leitung. */
    expect((g.einstellungen || {}).branchenmodule).toBeUndefined();
    for (const f of ["objekte", "pflegeNiveaus", "bereitschaftStufen", "funktionsbereiche", "rotationen"]) expect(g[f], f).toBeUndefined();
    /* Die gespeicherte Fassung besteht dieselbe Prüfung wie die erzeugte. */
    const hinweisArt = new Set(ENGINE_HINWEISE.map((h) => h.art));
    const gespeichertBefunde = pruefen(g, PLAN_VON, PLAN_BIS).filter((b) => !hinweisArt.has(b.art));
    expect(gespeichertBefunde.map((b) => b.art).sort()).toEqual(BEWUSSTE_BEFUNDE[k].map((e) => e.art).sort());
  }, 120000);

  it("die Anlage ist wiederholbar bestimmt: dieselbe Kennung ist danach belegt", async () => {
    const a = await anfrage("/api/bestand-anlegen", { rumpf: { bestand: "tbet-laden-pruefung", inhalt: testbetriebBestand({ betriebe: ["laden"] }) }, token: betreiber });
    expect(a.status).toBe(409);
  }, 120000);

  it("alle vier Betriebe in einem Bestand", async () => {
    const a = await anfrage("/api/bestand-anlegen", { rumpf: { bestand: "tbet-alle-pruefung", inhalt: testbetriebBestand() }, token: betreiber });
    expect(a.status, JSON.stringify(a).slice(0, 600)).toBe(200);
    const g = (await B.bestandLesen(laden(), "tbet-alle-pruefung")).bestand.mandanten;
    expect(g.map((m) => m.id)).toEqual(TESTBETRIEBE.map((x) => x.mandantId));
  }, 120000);
});
