/* ==========================================================================
   S-8 (Betreiberentscheidung Datensicherung 2026-12-03): Datenschutzlauf „an“ vorbereiten — bestätigte und vorläufige
   Fristen unterschieden; vorläufige Fristen löschen nichts. Zählvorschau auf einer Kopie, getrennt nach Datenart und Regel.

     L1  Tafel (server/lib/loeschregeln.mjs): jede Regel mit Kennung, Status, Datenarten, Frist, gesetzlicher
         Aufbewahrung, Wiederherstellung; Unbekanntes ist vorläufig; Moduldaten/Modulprotokoll nach Regelstatus.
     L2  aufbewahrung.mjs: Option `gesperrt` — eine gesperrte Art wird nicht fällig und nicht gelöscht; ohne Option wie bisher.
     L3  Datenschutzlauf „an“ mit der Tafel: Bestätigtes wird gelöscht, Vorläufiges (In-App-Sicherungen außer Vorlauf,
         Rückgängig-Daten, Spur) bleibt und steht als zurückgehalten im Vermerk. Mit allen Regeln bestätigt wie bisher.
     L4  Wiederherstellungsschutz: Zurückspielen einer Sicherung wendet nur bestätigte Regeln an.
     L5  werkzeug/datenschutzlauf-zaehlvorschau.mjs: nur auf einer Kopie, nur lesend, Zahlen je Datenart und Regel mit
         Status, gesetzlicher Aufbewahrung und „würde löschen“/„zurückgehalten“; keine Namen und keine Raumkennungen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOESCHREGELN, regelStatus, loeschtRegel, gesperrteArten, vorlaeufigeRegeln, alleBestaetigt } from "../server/lib/loeschregeln.mjs";
import { vorschau, raeumen } from "../server/lib/aufbewahrung.mjs";

const HEUTE = "2026-12-03";

describe("L1 — Tafel der Löschregeln", () => {
  it("jede Regel vollständig; Einstufung wie vorgeschlagen; Unbekanntes vorläufig", () => {
    for (const [n, r] of Object.entries(LOESCHREGELN)) {
      expect(r.regelId, n).toMatch(/^AUFB-/);
      expect(Array.isArray(r.arten) && r.arten.length > 0, n).toBe(true);
      for (const f of ["frist", "beleg", "wiederherstellung"]) expect(typeof r[f], `${n}.${f}`).toBe("string");
      expect(r.gesetzlich === null || typeof r.gesetzlich === "string", n).toBe(true);
    }
    const st = (n) => regelStatus(LOESCHREGELN[n], HEUTE);
    for (const n of ["plandaten", "stammdaten", "gruende", "vorlauf", "feeddaten", "individuelleDemo"]) expect(st(n), n).toBe("bestaetigt");
    for (const n of ["planerRueckgaengig", "inAppSicherungen", "spur", "moduldaten", "modulprotokoll", "lohnunterlagen", "uebergaben"]) expect(st(n), n).toBe("vorlaeufig");
    expect(regelStatus(undefined)).toBe("vorlaeufig");
    expect(regelStatus({ status: "geprueft" })).toBe("vorlaeufig");
    expect(loeschtRegel(LOESCHREGELN, "gibtsnicht", HEUTE)).toBe(false);
    expect([...gesperrteArten(LOESCHREGELN, HEUTE)]).toEqual(["planerRueckgaengig"]);
    /* W200: + lohnunterlagen (AUFB-LOHN-01) und uebergaben (AUFB-UEBERGABE-01), Regelstatus vorläufig; löschen nichts. */
    /* W205: + testanspruch (AUFB-TESTANSPRUCH-01), vorläufig bis zur Bestätigung; löscht nichts. */
    /* OP09 W4-2: + vertragsAlarmStand (AUFB-VERTRAG-ALARM-01), vertragsKommunikation (AUFB-VERTRAG-KOMM-01), vorfallErstinformation (AUFB-VORFALL-INFO-01), vorläufig; löschen nichts. */
    /* S-9 (01.01.2027): 55 Datenklassen gesamt — 7 bestätigt (inkl. individuelleDemo), 48 vorläufig. */
    expect(Object.keys(LOESCHREGELN)).toHaveLength(55);
    expect(vorlaeufigeRegeln(LOESCHREGELN, HEUTE)).toEqual([
      "abwesenheitsantraege", "aenderungsuebersicht", "antraegeZurueckgezogen", "aushaenge", "aushaengeOhneAblauf",
      "beauftragungen", "fehlerprotokoll", "inAppSicherungen", "interessenten", "korrekturabrechnungen",
      "loeschSperrmerker", "loeschVollzugsnachweis", "lohnunterlagen", "lokaleServerkopien", "mitteilungen",
      "moduldaten", "modulprotokoll", "notrufe", "objektberichte", "objektversionenAlt",
      "oeffentlicheDemo", "pilotbetrieb", "planerRueckgaengig", "qualifikationenAbgelaufen", "resticTaeglich",
      "resticWoechentlich", "restoreTemp", "rueckwegkopien", "schichttausch", "selbststartHerkunft",
      "spur", "supportOhneVertrag", "systembenachrichtigungen", "tarifversionen", "testanspruch",
      "testbetriebRegulaer", "uebergaben", "unterweisungen", "uploadNachweisE26", "uploadOriginalE26",
      "vertragsAlarmStand", "vertragsKommunikation", "vorfallErstinformation", "vorfallUntersuchung", "wachbuch",
      "wiedervorlagen", "wuensche", "zustellprotokoll",
    ]);
    expect(gesperrteArten(alleBestaetigt(), HEUTE).size).toBe(0);
    expect(LOESCHREGELN.plandaten.gesetzlich).toMatch(/§ 16 Abs\. 2 ArbZG/);
  });
});

const betrieb = (extra = {}) => ({ id: "m1", name: "Betrieb Eins",
  personen: [{ id: "p1", vorname: "Anna", nachname: "Muster", austritt: "2025-01-31" }, { id: "p2", vorname: "Bert", nachname: "Bleibt" }],
  abweichungen: { "p2|2023-05-01": "F", "p2|2026-11-01": "F" }, erfassung: {}, einstempeln: {}, aenderungen: [],
  abwesenheiten: [{ id: "a1", personId: "p2", von: "2026-01-10", bis: "2026-01-12", art: "krank", notiz: "Grippe" }],
  planerRueckgaengig: [{ id: `pu-${"a".repeat(32)}`, ym: "2026-01", daten: {} }], ...extra });

describe("L2 — aufbewahrung.mjs: gesperrte Arten", () => {
  it("ohne Option wie bisher; gesperrt: nichts fällig, nichts gelöscht", () => {
    const m = betrieb();
    const frei = vorschau(m, HEUTE);
    expect(frei.planSumme).toBe(1);
    expect(frei.personen).toHaveLength(1);
    expect(frei.gruende).toBe(1);
    expect(frei.planerRueckgaengig).toBe(1);
    const zu = vorschau(m, HEUTE, { gesperrt: new Set(["plan", "stamm", "grund", "planerRueckgaengig"]) });
    expect(zu.gesamt).toBe(0);
    const r = raeumen(m, HEUTE, { gesperrt: new Set(["plan", "planerRueckgaengig"]) });
    expect(r.mandant.abweichungen["p2|2023-05-01"]).toBe("F");              // Plan gesperrt
    expect(r.mandant.planerRueckgaengig).toHaveLength(1);                     // Rückgängig gesperrt
    expect(r.mandant.personen.find((p) => p.id === "p1").anonym).toBe(true);  // Stammdaten bestätigt
    expect(r.mandant.abwesenheiten[0].notiz).toBe("");                        // Gründe bestätigt
    const alles = raeumen(m, HEUTE);
    expect(alles.mandant.abweichungen["p2|2023-05-01"]).toBeUndefined();
    expect(alles.mandant.planerRueckgaengig).toBeUndefined();
  });
});

describe("L3/L4 — Datenschutzlauf und Zurückspielen mit der Tafel", () => {
  let wurzel, laden, B, D, S;
  const TAG = 86400000;
  const JETZT = new Date("2026-12-03T03:00:00Z");
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s8-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    D = await import("../server/lib/datenschutzlauf.mjs");
    S = await import("../server/lib/sicherungen.mjs");
  });
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  const alteSicherungen = async (raum) => {
    /* 25 automatische Sicherungen, die ältesten über 90 Tage: der Plan nähme 5 weg. Dazu eine Vorlaufkopie, 9 Tage alt. */
    for (let i = 0; i < 25; i++) {
      const zeit = new Date(JETZT.getTime() - (100 + i) * TAG).toISOString();
      await laden().setJSON(`sicherung:${raum}:alt-${i}`, { centric: "sicherung" }, { metadata: { zeit, automatisch: "ja", durch: "automatisch vor Verlust von 40 %" } });
    }
    await laden().setJSON(`sicherung:${raum}:vorlauf`, { centric: "sicherung" }, { metadata: { zeit: new Date(JETZT.getTime() - 9 * TAG).toISOString(),
      automatisch: "ja", durch: S.VORLAUF_DURCH, vorlauf: "datenschutzlauf", mandantId: "m1" } });
  };
  const sicherungen = async (raum) => (await laden().list({ prefix: `sicherung:${raum}:` })).blobs.map((b) => b.key);

  it("L3: an — Bestätigtes gelöscht, Vorläufiges zurückgehalten und vermerkt", async () => {
    const R = "s8-tafel";
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
    await alteSicherungen(R);
    const v = await D.datenschutzLauf(laden(), { jetzt: JETZT, spur: false, modus: "an" });
    const m = (await B.bestandLesenStreng(laden(), R)).bestand.mandanten[0];
    expect(m.abweichungen["p2|2023-05-01"]).toBeUndefined();               // Plandaten: bestätigt
    expect(m.personen.find((p) => p.id === "p1").anonym).toBe(true);        // Stammdaten: bestätigt
    expect(m.planerRueckgaengig).toHaveLength(1);                            // vorläufig: bleibt
    const nachher = await sicherungen(R);
    expect(nachher).not.toContain(`sicherung:${R}:vorlauf`);                 // Vorlauf (S-3): bestätigt
    for (let i = 0; i < 25; i++) expect(nachher, `alt-${i}`).toContain(`sicherung:${R}:alt-${i}`); // In-App: vorläufig
    expect(v.sicherungenGeloescht).toBe(1);
    expect(v.sicherungenZurueckgehalten).toBe(5);
    expect(v.regelnVorlaeufig).toEqual([
      "abwesenheitsantraege", "aenderungsuebersicht", "antraegeZurueckgezogen", "aushaenge", "aushaengeOhneAblauf",
      "beauftragungen", "fehlerprotokoll", "inAppSicherungen", "interessenten", "korrekturabrechnungen",
      "loeschSperrmerker", "loeschVollzugsnachweis", "lohnunterlagen", "lokaleServerkopien", "mitteilungen",
      "moduldaten", "modulprotokoll", "notrufe", "objektberichte", "objektversionenAlt",
      "oeffentlicheDemo", "pilotbetrieb", "planerRueckgaengig", "qualifikationenAbgelaufen", "resticTaeglich",
      "resticWoechentlich", "restoreTemp", "rueckwegkopien", "schichttausch", "selbststartHerkunft",
      "spur", "supportOhneVertrag", "systembenachrichtigungen", "tarifversionen", "testanspruch",
      "testbetriebRegulaer", "uebergaben", "unterweisungen", "uploadNachweisE26", "uploadOriginalE26",
      "vertragsAlarmStand", "vertragsKommunikation", "vorfallErstinformation", "vorfallUntersuchung", "wachbuch",
      "wiedervorlagen", "wuensche", "zustellprotokoll",
    ]);
    expect(v.zurueckgehalten).toEqual(expect.arrayContaining([expect.objectContaining({ raum: R, betrieb: "m1", planerRueckgaengig: 1 })]));
  });

  it("L3: mit allen Regeln bestätigt löscht der Lauf wie bisher", async () => {
    const R = "s8-alle";
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
    await alteSicherungen(R);
    const v = await D.datenschutzLauf(laden(), { jetzt: JETZT, spur: false, modus: "an", regeln: alleBestaetigt() });
    const m = (await B.bestandLesenStreng(laden(), R)).bestand.mandanten[0];
    expect(m.planerRueckgaengig).toBeUndefined();
    expect(v.sicherungenZurueckgehalten).toBe(0);
    expect(v.regelnVorlaeufig).toEqual([]);
    expect((await sicherungen(R)).filter((k) => k.includes(":alt-"))).toHaveLength(20);
  });

  it("L4: Zurückspielen wendet nur bestätigte Regeln an (Quelle)", async () => {
    const q = await readFile("server/lib/sicherungen.mjs", "utf8");
    expect(q).toMatch(/const rrWirksam = registerWirksam !== undefined \? Boolean\(registerWirksam\) : regelregisterWirksam\(\);/);
    expect(q).toMatch(/wirksameRegeln\(basisRegeln, register, heuteIso, \{\s*wirksam: rrWirksam,/);
    expect(q).toMatch(/gesperrteArten\(aktiveRegeln, heuteIso\)/);
    expect(q).toMatch(/raeumen\(mitFristen, heuteIso, \{ gesperrt \}\)/);
    expect(q).toMatch(/vorschau\(mitFristen, heuteIso, \{ gesperrt \}\)/);
  });

  it("L5: Zählvorschau auf einer Kopie — je Datenart und Regel, nur lesend, ohne Namen", async () => {
    const R = "s8-zaehlen-Musterbetrieb";
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
    await alteSicherungen(R);
    const kopie = await mkdtemp(path.join(tmpdir(), "centric-s8-kopie-"));
    try {
      await cp(wurzel, kopie, { recursive: true });
      await rm(path.join(kopie, ".prozess"), { force: true, recursive: true });
      const Z = await import("../werkzeug/datenschutzlauf-zaehlvorschau.mjs");
      let aus = "";
      const fehler = [];
      const code = await Z.main([kopie, "--stichtag", HEUTE], { aus: (s) => { aus += s; }, fehler: (s) => fehler.push(s),
        env: { ...process.env, CENTRIC_DATEN: wurzel } });
      expect(code, fehler.join("\n")).toBe(0);
      /* In-App: der Raum dieses Falls (5 über dem Plan); die Räume aus L3 hat der Lauf mit allen Regeln schon ausgedünnt. */
      expect(aus).toMatch(/AUFB-PLAN-01 · bestaetigt/);
      expect(aus).toMatch(/AUFB-INAPP-01 · vorlaeufig/);
      expect(aus).toMatch(/AUFB-PLANER-RUECK-01 · vorlaeufig/);
      expect(aus).toMatch(/§ 16 Abs\. 2 ArbZG/);
      expect(aus).toMatch(/In-App-Sicherungen.*würde löschen 0 · zurückgehalten 5/);
      expect(aus).toMatch(/Rückgängig-Daten.*würde löschen 0 · zurückgehalten 1/);
      expect(aus).toMatch(/Sicherungen vor dem Datenschutzlauf.*würde löschen 1 · zurückgehalten 0/);
      expect(aus).toMatch(/Nichts gelöscht/);
      for (const geheim of ["Musterbetrieb", "Anna", "Muster", "Grippe", "Betrieb Eins"]) expect(aus).not.toContain(geheim);
      /* Nie auf der Ablage aus CENTRIC_DATEN. */
      expect(await Z.main([wurzel], { aus: () => {}, fehler: () => {}, env: { ...process.env, CENTRIC_DATEN: wurzel } })).not.toBe(0);
    } finally { await rm(kopie, { recursive: true, force: true }); }
  });

  it("L5b: Zählvorschau erfasst auch übrige Tafelregeln (uebergaben, testanspruch, selbststartHerkunft, kalenderAltlinks) und datenschutzLauf meldet lohnunterlagen", async () => {
    const R = "s8-vollstaendig";
    const altTag = "2020-01-15";
    const bVoll = betrieb({
      uebergaben: [{ id: "u1", datum: altTag, text: "Geheime Übergabe" }],
      erfassung: { [`p2|${altTag}`]: { start: "06:00", ende: "14:00", bestaetigt: true } },
      istEingefroren: { "p2|2020-01": { soll: 160, ist: 160 } },
      monatsabschluss: { "2020-01": { abgeschlossen: true, am: "2020-02-01T10:00:00.000Z", lohnexportiert: true } },
    });
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: [bVoll] }, { durch: "Pruefung" });
    await laden().setJSON("testanspruch:abc123", { zeit: "2025-01-01T00:00:00.000Z", konto: "k-geheim" });
    await laden().setJSON("selbststarts", [{ raum: "t-geheim", angelegt: "2026-01-01T00:00:00.000Z", herkunft: "h-geheim" }]);
    await laden().setJSON("feed:altfeed123", { bestand: R, mandantId: "m1" });

    const origUmstellung = process.env.CENTRIC_KALENDER_UMSTELLUNG;
    const origBetriebe = process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
    process.env.CENTRIC_KALENDER_UMSTELLUNG = "true";
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = `${R}/m1=2027-02-01`;
    const kopie = await mkdtemp(path.join(tmpdir(), "centric-s8-voll-kopie-"));
    try {
      const v = await D.datenschutzLauf(laden(), { jetzt: JETZT, spur: false, modus: "vorschau" });
      expect(v.zurueckgehalten).toEqual(expect.arrayContaining([
        expect.objectContaining({ raum: R, betrieb: "m1", uebergaben: 1 }),
        expect.objectContaining({ raum: R, betrieb: "m1", lohnunterlagenZurueckgehalten: 1 }),
      ]));
      await cp(wurzel, kopie, { recursive: true });
      await rm(path.join(kopie, ".prozess"), { force: true, recursive: true });
      const Z = await import("../werkzeug/datenschutzlauf-zaehlvorschau.mjs");
      let aus = "";
      const fehler = [];
      const code = await Z.main([kopie, "--stichtag", "2027-05-03"], { aus: (s) => { aus += s; }, fehler: (s) => fehler.push(s),
        env: { ...process.env, CENTRIC_DATEN: wurzel } });
      expect(code, fehler.join("\n")).toBe(0);
      expect(aus).toMatch(/AUFB-LOHN-01 · vorlaeufig[\s\S]*fällig 1 · würde löschen 0 · zurückgehalten 1/);
      expect(aus).toMatch(/AUFB-UEBERGABE-01 · vorlaeufig[\s\S]*fällig 1 · würde löschen 0 · zurückgehalten 1/);
      expect(aus).toMatch(/AUFB-TESTANSPRUCH-01 · vorlaeufig[\s\S]*fällig 1 · würde löschen 0 · zurückgehalten 1/);
      expect(aus).toMatch(/AUFB-SELBSTSTART-HERKUNFT-01 · vorlaeufig[\s\S]*fällig 1 · würde löschen 0 · zurückgehalten 1/);
      expect(aus).toMatch(/AUFB-KALENDER-ALTLINK-01 · bestaetigt[\s\S]*fällig 1 · würde löschen 1 · zurückgehalten 0/);
      for (const geheim of ["Geheime Übergabe", "k-geheim", "t-geheim", "h-geheim"]) expect(aus).not.toContain(geheim);
    } finally {
      if (origUmstellung === undefined) delete process.env.CENTRIC_KALENDER_UMSTELLUNG; else process.env.CENTRIC_KALENDER_UMSTELLUNG = origUmstellung;
      if (origBetriebe === undefined) delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE; else process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = origBetriebe;
      await rm(kopie, { recursive: true, force: true });
    }
  });
});
