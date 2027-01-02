/* ==========================================================================
   W28-PB35-BACKEND — Regressionstests für PB-35 Backend-Lücken
   (#1, #5, #6-server, #8, #11, #12, #13, #15)

   Alle externen Rechts-/Tarifpunkte bleiben unverändert:
     grundgeruest: true, wert: null, pruefstatus: "vorlaeufig",
     REGELREGISTER_WIRKSAM === false.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_SCHEMA,
  BRANCHENREGELWERK_SCHEMA_VERSION,
  REGELREGISTER_WIRKSAM_STANDARD,
  berechneRegelwerkPruefsumme,
  bereinigeBranchenregelwerkFuerBetriebsrat,
  branchenregelwerkeSchluessel,
  erkenneRegelwerkKonflikte,
  erzeugeBaukastenRegeln,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  pruefePflegePersonalquoteS113c,
  pruefePlanMitBranchenregelwerk,
  pruefeVersionsKette,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
  waehleRegelwerkFuerStichtag,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import {
  blockregel,
  musterregel,
  wunschregel,
} from "../server/lib/regelbaukasten-erweitert.mjs";

const WIRT = "127.0.0.1:3000";

function regelwerkFuerJahr(paketId, jahr, extra = {}) {
  const rw = vorlageFuerBranchenpaket(paketId);
  rw.id = `paket-${paketId.replace(/_/g, "-")}-${jahr}`;
  rw.name = `${paketId} ${jahr}`;
  rw.version = `${jahr}-1`;
  rw.gueltigAb = `${jahr}-01-01`;
  rw.gueltigBis = `${jahr}-12-31`;
  return Object.assign(rw, extra);
}

describe("W28-PB35-BACKEND #1: Multi-Branch-Versionskette (Regression)", () => {
  it("gruppiert pruefeVersionsKette nach (familie, sortierte branchen) ohne Cross-Branch-Kollision", () => {
    const si26 = regelwerkFuerJahr("sicherheit", 2026);
    const pf26 = regelwerkFuerJahr("pflege", 2026);
    const kette = pruefeVersionsKette([si26, pf26], { stichtag: "2026-06-01" });
    expect(kette.ok).toBe(true);
    expect(kette.nahtlos).toBe(true);
    expect(kette.ueberlappungen).toEqual([]);
    expect(kette.gruppen).toHaveLength(2);

    const ausw = waehleRegelwerkFuerStichtag([si26, pf26], "2026-06-01");
    expect(ausw.ok).toBe(true);
    expect(ausw.code).toBe("MEHRERE_GRUPPEN");

    const siFilter = waehleRegelwerkFuerStichtag([si26, pf26], "2026-06-01", { branche: "sicherheit", familie: "bdsw" });
    expect(siFilter.ok).toBe(true);
    expect(siFilter.aktiv.id).toBe(si26.id);

    // Dieselbe Branche in derselben Familie mit umgekehrter branchen-Reihenfolge kollidiert weiterhin
    const a = regelwerkFuerJahr("sicherheit", 2026, { id: "bdsw-a", branchen: ["werk_objektschutz", "sicherheit"] });
    const b = regelwerkFuerJahr("sicherheit", 2026, { id: "bdsw-b", branchen: ["sicherheit", "werk_objektschutz"] });
    const koll = pruefeVersionsKette([a, b], { stichtag: "2026-06-01" });
    expect(koll.ok).toBe(false);
    expect(koll.ueberlappungen).toHaveLength(1);
  });
});

describe("W28-PB35-BACKEND #5: Strikte Allowlist & Freitext-PII (Regression)", () => {
  it("weist unbekannte Schlüssel und PII in hinweise, offeneFreigaben und fundstelle ab und bereinigt sie für den Betriebsrat", () => {
    const base = regelwerkFuerJahr("sicherheit", 2026);
    expect(validiereBranchenregelwerk({ ...base, mitarbeiterNotiz: "Max Mustermann krank PN-12345" }).ok).toBe(false);

    const piiHinweis = regelwerkFuerJahr("sicherheit", 2026);
    piiHinweis.hinweise.push("Diagnose: burn-out bei Erika");
    expect(validiereBranchenregelwerk(piiHinweis).ok).toBe(false);

    const piiFreigabe = regelwerkFuerJahr("sicherheit", 2026);
    piiFreigabe.offeneFreigaben.push("Fehlzeit von Erika prüfen");
    expect(validiereBranchenregelwerk(piiFreigabe).ok).toBe(false);

    const piiFundstelle = regelwerkFuerJahr("sicherheit", 2026);
    piiFundstelle.zuschlaege.nacht.fundstelle = "Krankheitsliste 2026";
    expect(validiereBranchenregelwerk(piiFundstelle).ok).toBe(false);

    const br = bereinigeBranchenregelwerkFuerBetriebsrat({
      id: base.id,
      familie: base.familie,
      name: base.name,
      regelwerk: {
        ...base,
        mitarbeiterNotiz: "Max Mustermann krank PN-12345",
        hinweise: ["Zulässiger Hinweis", "Diagnose: burn-out bei Erika"],
        offeneFreigaben: ["Zulässige Freigabe", "Krankmeldungen prüfen"],
        zuschlaege: { ...base.zuschlaege, nacht: { ...base.zuschlaege.nacht, fundstelle: "Diagnose-Akte" } },
      },
    });
    expect(JSON.stringify(br)).not.toContain("mitarbeiterNotiz");
    expect(JSON.stringify(br)).not.toContain("PN-12345");
    expect(JSON.stringify(br)).not.toContain("Diagnose");
    expect(JSON.stringify(br)).not.toContain("Krankmeldungen");
    expect(br.regelwerk.zuschlaege.nacht.fundstelle).toBeNull();
  });
});

describe("W28-PB35-BACKEND #6-server: Prüfsumme auf GET & Versionsketten-Diagnose auf POST", () => {
  let wurzel;
  let zustand;
  let handler;
  let store;
  let tokenL;
  let tokenBr;
  let raum;
  let seq = 0;

  const call = async (pfad, { methode = "GET", rumpf = null, token = tokenL } = {}) => {
    seq += 1;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        authorization: `Bearer ${token}`,
        "x-forwarded-for": `10.88.${Math.floor(seq / 250) % 250}.${(seq % 250) + 1}`,
        ...(methode === "GET" ? {} : { "content-type": "application/json" }),
      },
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const text = await res.text();
    let daten = {};
    try { daten = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, daten };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w28-pb35-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w28-pb35-backend-test-0123456789abcd";

    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 200_000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    raum = "w28-pb35-backend";
    await B.bestandSchreiben(store, raum, G.personenAngleichen(G.uebergabenAngleichen({
      version: 9,
      mandanten: [{
        id: "m-w28",
        name: "W28 Testbetrieb",
        branche: "sicherheit",
        pakete: ["sicherheit", "pflege"],
        bundesland: "NW",
        status: "aktiv",
        einheiten: [{ id: "e1", name: "Bereich 1", versatzTage: 0 }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
        zyklus: ["F", "-"],
        anker: "2026-01-05",
        einstellungen: { ruhezeit: 11, maxFolge: 6 },
        qualifikationen: [],
        personen: [
          { id: "l1", rolle: "leitung", vorname: "Anna", nachname: "Leitung", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
          { id: "br1", rolle: "betriebsrat", vorname: "Bert", nachname: "Rat", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
        ],
        abweichungen: {},
        abwesenheiten: [],
        anfragen: [],
        erfassung: {},
        einstempeln: {},
        protokoll: [],
      }],
    })), { durch: "W28Test" });

    tokenL = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-w28" }, 3600 * 1000)).token;
    tokenBr = (await sitzungAnlegen({ bestand: raum, name: "BR1", rolle: "betriebsrat", person: "br1", betrieb: 0, mandantId: "m-w28" }, 3600 * 1000)).token;
  }, 120_000);

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  it("liefert versionsKette & ueberlappungen bei speichern/importieren (inkl. Vorschau uebernehmen: false) und verifiziert gespeicherte Prüfsummen auf GET", async () => {
    const si26 = regelwerkFuerJahr("sicherheit", 2026);
    const sp1 = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "speichern", regelwerk: si26, stichtag: "2026-06-01" },
    });
    expect(sp1.status).toBe(200);
    expect(sp1.daten.versionsKette.ok).toBe(true);
    expect(sp1.daten.ueberlappungen).toEqual([]);

    // Zweite überlappende Fassung derselben Branche -> HTTP 200 mit Diagnose
    const si26b = regelwerkFuerJahr("sicherheit", 2026, { id: "paket-sicherheit-2026-b", gueltigAb: "2026-07-01" });
    const sp2 = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "speichern", regelwerk: si26b, stichtag: "2026-08-01" },
    });
    expect(sp2.status).toBe(200);
    expect(sp2.daten.versionsKette.ok).toBe(false);
    expect(sp2.daten.ueberlappungen).toHaveLength(1);
    expect(sp2.daten.versionsKette.aktivAmStichtag.code).toBe("UEBERLAPPUNG");

    // Ungültiger stichtag beim Speichern -> 422 STICHTAG_UNGUELTIG
    const badStichtag = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "speichern", regelwerk: si26, stichtag: "2026-02-30" },
    });
    expect([badStichtag.status, badStichtag.daten.code]).toEqual([422, "STICHTAG_UNGUELTIG"]);

    // Import-Vorschau (uebernehmen: false) liefert Overlap-Diagnose und persistiert nicht
    const si26Imp = regelwerkFuerJahr("sicherheit", 2026, { id: "paket-sicherheit-2026-imp", gueltigAb: "2026-10-01" });
    const exp = exportiereBranchenregelwerk(si26Imp, { exportiertAm: "2026-12-26T12:00:00.000Z" });
    expect(exp.ok).toBe(true);
    const impPreview = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "importieren", paket: exp.json, uebernehmen: false, stichtag: "2026-11-01" },
    });
    expect(impPreview.status).toBe(200);
    expect(impPreview.daten.vorschau).toBe(true);
    expect(impPreview.daten.ueberschreibtBestehendes).toBe(false);
    expect(impPreview.daten.versionsKette.ok).toBe(false);
    expect(impPreview.daten.ueberlappungen.length).toBeGreaterThanOrEqual(1);

    // Import mit uebernehmen: true (Überschreibung) meldet ueberschreibtBestehendes: true und versionsKette
    const expOverwrite = exportiereBranchenregelwerk(si26, { exportiertAm: "2026-12-26T12:00:00.000Z" });
    const impSave = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "importieren", paket: expOverwrite.json, uebernehmen: true },
    });
    expect(impSave.status).toBe(200);
    expect(impSave.daten.vorschau).toBe(false);
    expect(impSave.daten.ueberschreibtBestehendes).toBe(true);
    expect(impSave.daten.versionsKette.ok).toBe(false);

    // Vor Manipulation: GET meldet integritaetOk: true
    const gClean = await call("/api/branchenregelwerke?branche=sicherheit&familie=bdsw&stichtag=2026-08-01");
    expect(gClean.status).toBe(200);
    expect(gClean.daten.regelwerke).toHaveLength(2);
    expect(gClean.daten.integritaet.ok).toBe(true);
    expect(gClean.daten.integritaet.fehlerAnzahl).toBe(0);
    expect(gClean.daten.regelwerke.every((e) => e.integritaetOk === true && e.integritaetCode === "OK" && e.integritaetWarnung === null)).toBe(true);
    expect(gClean.daten.pebem.versorgungsformGeltung).toBe("vollstationaer");
    expect(gClean.daten.pebem.abgrenzungFn12Code).toBe("FN-12");
    expect(gClean.daten.pebem.hinweis).toMatch(/vollstationär/i);
    expect(gClean.daten.pebem.hinweis).toMatch(/KEINE Mindestpersonalausstattung/);
    expect(gClean.daten.pebem.hinweis).toMatch(/KEINE bundeseinheitliche Mindest-Fachkraftquote/);
    expect(gClean.daten.pebem.hinweis).not.toContain("bundesanhaltswerte");
    expect(gClean.daten.pebem.hinweis).not.toContain("0 null-Felder");
    expect(gClean.daten.pebem.bundesanhaltswerte.hilfskraftOhneAusbildung.pg1).toBe(0.0872);
    expect(JSON.stringify(gClean.daten.pebem.bundesanhaltswerte)).not.toContain(":null");
    expect(gClean.daten.tarifdatenKatalog.bdsw.laenderGesamt).toBe(16);
    expect(Object.keys(gClean.daten.tarifdatenKatalog.pakete)).toHaveLength(8);
    expect(gClean.daten.tarifdatenKatalog.pruefstatus).toBe("vorlaeufig");
    expect(gClean.daten.tarifdatenKatalog.sperrt).toBe(false);

    // Manipuliere gespeicherten Inhalt ohne Prüfsumme zu aktualisieren -> fail-closed Warnung auf GET (Leitung & BR)
    const key = branchenregelwerkeSchluessel(raum, "m-w28");
    const abl = await store.get(key, { type: "json" });
    abl.regelwerke[0].regelwerk.name = "Manipuliert im Speicher";
    abl.regelwerke[1].pruefsumme = "nicht-gueltig";
    await store.setJSON(key, abl);

    const gCorrupt = await call("/api/branchenregelwerke");
    expect(gCorrupt.status).toBe(200);
    expect(gCorrupt.daten.integritaet.ok).toBe(false);
    expect(gCorrupt.daten.integritaet.fehlerAnzahl).toBe(2);
    expect(gCorrupt.daten.regelwerke[0].integritaetOk).toBe(false);
    expect(gCorrupt.daten.regelwerke[0].integritaetCode).toBe("PRUEFSUMME_ABWEICHUNG");
    expect(gCorrupt.daten.regelwerke[0].integritaetWarnung).toBeTruthy();
    expect(gCorrupt.daten.regelwerke[1].integritaetOk).toBe(false);
    expect(gCorrupt.daten.regelwerke[1].integritaetCode).toBe("PRUEFSUMME_FEHLT");

    // BR erhält Integritätswarnung, aber keinerlei manipulierte Roh-Prüfsumme/PII
    const gBr = await call("/api/branchenregelwerke", { token: tokenBr });
    expect(gBr.status).toBe(200);
    expect(gBr.daten.integritaet.ok).toBe(false);
    expect(gBr.daten.integritaet.fehlerAnzahl).toBe(2);
    expect(gBr.daten.regelwerke[0].integritaetOk).toBe(false);
    expect(gBr.daten.regelwerke[0].integritaetCode).toBe("PRUEFSUMME_ABWEICHUNG");
    expect(gBr.text).not.toContain("nicht-gueltig");
  }, 60_000);
});

describe("W28-PB35-BACKEND #8: Kalendervalidität von exportiertAm", () => {
  it("weist unmögliche Kalenderdaten wie 2026-02-30T12:00:00Z bei Export und Import ab", () => {
    const rw = vorlageFuerBranchenpaket("industrie");
    for (const badTs of [
      "2026-02-30T12:00:00Z",
      "2025-02-29T12:00:00Z",
      "2026-04-31T00:00:00.000Z",
      "2026-02-30",
    ]) {
      const exp = exportiereBranchenregelwerk(rw, { exportiertAm: badTs });
      expect(exp.ok, `export ${badTs}`).toBe(false);
      expect(exp.code, `export ${badTs}`).toBe("ZEITSTEMPEL_UNGUELTIG");

      const imp = importiereBranchenregelwerk(JSON.stringify({
        schema: BRANCHENREGELWERK_SCHEMA,
        schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
        exportiertAm: badTs,
        pruefsumme: berechneRegelwerkPruefsumme(rw),
        regelwerk: rw,
      }));
      expect(imp.ok, `import ${badTs}`).toBe(false);
      expect(imp.code, `import ${badTs}`).toBe("ZEITSTEMPEL_UNGUELTIG");
    }

    // Schaltjahr und gültige Zeitzonen werden akzeptiert
    for (const okTs of ["2024-02-29T12:00:00Z", "2026-12-26T18:00:00.123+01:00", "2026-12-26"]) {
      const exp = exportiereBranchenregelwerk(rw, { exportiertAm: okTs });
      expect(exp.ok, `export ${okTs}`).toBe(true);
      const imp = importiereBranchenregelwerk(exp.json);
      expect(imp.ok, `import ${okTs}`).toBe(true);
    }
  });
});

describe("W28-PB35-BACKEND #11: pruefeFeldGeltung für bereitschaftsdienstStufen & qualifikationS34a", () => {
  it("meldet FELD_GELTUNG_AUSSERHALB_REGELWERK bei disjunkten 2027-Daten in Bereitschaftsstufen und § 34a", () => {
    const avr26 = regelwerkFuerJahr("pflege", 2026);
    avr26.bereitschaftsdienstStufen[0].bewertungsFaktor.gueltigAb = "2027-01-01";
    avr26.bereitschaftsdienstStufen[0].bewertungsFaktor.gueltigBis = "2027-12-31";
    const avrKonf = erkenneRegelwerkKonflikte(avr26);
    expect(avrKonf.some((k) => k.code === "FELD_GELTUNG_AUSSERHALB_REGELWERK" && k.pfad === "bereitschaftsdienstStufen.I.bewertungsFaktor")).toBe(true);

    const bdsw26 = regelwerkFuerJahr("sicherheit", 2026);
    bdsw26.qualifikationS34a.pruefungAktivieren.gueltigAb = "2027-01-01";
    const bdswKonf = erkenneRegelwerkKonflikte(bdsw26);
    expect(bdswKonf.some((k) => k.code === "FELD_GELTUNG_AUSSERHALB_REGELWERK" && k.pfad === "qualifikationS34a.pruefungAktivieren")).toBe(true);
  });
});

describe("W28-PB35-BACKEND #12: Jahreswechsel-Woche ohne expliziten Stichtag", () => {
  it("erkennt Nachtfolge-Verstoß am 28.–30.12.2026 auch bei Woche 2026-12-28..2027-01-03 ohne stichtag", () => {
    const rw26 = regelwerkFuerJahr("sicherheit", 2026);
    rw26.schichtKorridore.maxNachtschichtenFolge.wert = 2;

    const verletztErg = pruefePlanMitBranchenregelwerk(rw26, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      tage: {
        "2026-12-28": "N",
        "2026-12-29": "N",
        "2026-12-30": "N",
        "2026-12-31": "frei",
        "2027-01-01": "frei",
        "2027-01-02": "frei",
        "2027-01-03": "frei",
      },
      von: "2026-12-28",
      bis: "2027-01-03",
    });
    const nf = verletztErg.ergebnisse.find((e) => e.regelId.endsWith("-NACHTFOLGE"));
    expect(nf?.status).toBe("verletzt");
    expect(verletztErg.befunde.some((b) => b.regelId.endsWith("-NACHTFOLGE") && b.sperrt === false)).toBe(true);
  });

  it("liefert fail-closed offen (nie grün) wenn ein Jahreswechsel-Zeitraum gueltigBis überschreitet ohne Verletzung im 2026-Abschnitt", () => {
    const rw26 = regelwerkFuerJahr("sicherheit", 2026);
    rw26.schichtKorridore.maxNachtschichtenFolge.wert = 2;

    const offenErg = pruefePlanMitBranchenregelwerk(rw26, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      tage: {
        "2026-12-28": "frei",
        "2026-12-29": "frei",
        "2026-12-30": "N",
        "2026-12-31": "N",
        "2027-01-01": "N",
        "2027-01-02": "frei",
        "2027-01-03": "frei",
      },
      von: "2026-12-28",
      bis: "2027-01-03",
    });
    const nf = offenErg.ergebnisse.find((e) => e.regelId.endsWith("-NACHTFOLGE"));
    expect(nf?.status).toBe("offen");
    expect(nf?.fakten?.zeitraumUeberlapptGrenze).toBe(true);
    expect(openStatusIsNotGreen(offenErg.status)).toBe(true);
  });

  it("wendet denselben fail-closed Grenzschutz direkt in musterregel, blockregel und wunschregel an", () => {
    const basis = { ebene: "betrieb", pruefstatus: "provisional", hoechsteStufe: "hinweis", folge: "keine", gueltigAb: "2026-01-01", gueltigBis: "2026-12-31" };
    const m = musterregel(
      { ...basis, id: "M-1", bezeichnung: "Nachtfolge", typ: "musterregel", parameter: { art: "hoechstensFolge", klassen: ["N"], max: 2 } },
      { tage: { "2026-12-28": "N", "2026-12-29": "N", "2026-12-30": "N", "2026-12-31": "frei", "2027-01-01": "frei" }, von: "2026-12-28", bis: "2027-01-01" },
    );
    expect(m.status).toBe("verletzt");

    const b = blockregel(
      { ...basis, id: "B-1", bezeichnung: "WE-Block", typ: "blockregel", parameter: { wochentage: [5, 6] } },
      { tage: { "2026-12-26": "F", "2026-12-27": "F", "2026-12-28": "frei", "2027-01-02": "F", "2027-01-03": "S" }, von: "2026-12-26", bis: "2027-01-03" },
    );
    expect(b.status).toBe("offen");
    expect(b.fakten?.zeitraumUeberlapptGrenze).toBe(true);

    const w = wunschregel(
      { ...basis, id: "W-1", bezeichnung: "Wunschfrei", typ: "wunschregel", parameter: { wunsch: "frei", daten: ["2026-12-30"] } },
      { tage: { "2026-12-30": "frei", "2026-12-31": "frei", "2027-01-01": "F" }, von: "2026-12-30", bis: "2027-01-01" },
    );
    expect(w.status).toBe("offen");
    expect(w.fakten?.zeitraumUeberlapptGrenze).toBe(true);

    // Vollständig außerhalb bleibt nicht_anwendbar
    const aus = musterregel(
      { ...basis, id: "M-2", bezeichnung: "Nachtfolge", typ: "musterregel", parameter: { art: "hoechstensFolge", klassen: ["N"], max: 2 } },
      { tage: { "2027-01-02": "N", "2027-01-03": "N", "2027-01-04": "N" }, von: "2027-01-02", bis: "2027-01-04" },
    );
    expect(aus.status).toBe("nicht_anwendbar");
  });
});

function openStatusIsNotGreen(status) {
  return status !== "erfuellt";
}

describe("W28-PB35-BACKEND #13: Einheitliche Priorität stichtag vor heute", () => {
  it("bewertet sowohl geltungAmStichtag als auch PeBeM gegen stichtag statt heute", () => {
    const rw = regelwerkFuerJahr("pflege", 2026);
    const pebemFassung = {
      version: "113c-test-2026",
      gueltigVon: "2026-01-01",
      gueltigBis: "2026-12-31",
      bundesland: "NW",
      quelle: "Synthetische Quelle",
      fundstelle: "Test § 113c",
      quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
      stand: "2026-12-01",
      pruefstatus: "geprueft",
      geprueftAm: "2026-12-01",
      mappingNiveaus: {},
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
    };

    const erg = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: "2026-12-31",
      heute: "2027-01-01",
      pebemFassung,
      pebem: { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
    });
    expect(erg.geltungAmStichtag.status).toBe("aktiv");
    expect(erg.pebemPruefung.pruefstatus).toBe("geprueft");

    const direkt = pruefePflegePersonalquoteS113c(rw, {
      stichtag: "2026-12-31",
      heute: "2027-01-01",
      pebemFassung,
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
    });
    expect(direkt.pruefstatus).toBe("geprueft");

    // Ungültiger stichtag darf in pruefePlanMitBranchenregelwerk nicht still auf heute zurückfallen
    const bad = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      stichtag: "2027-02-30",
      heute: "2026-12-31",
      pebemFassung,
      pebem: { versorgungsform: "vollstationaer", fachkraefte: 2, pflegekraefte: 4 },
    });
    expect(bad.ok).toBe(false);
    expect(bad.pebemPruefung.pruefstatus).toBe("vorlaeufig");
    expect(bad.befunde.some((b) => b.art === "eingabe")).toBe(true);
  });
});

describe("W28-PB35-BACKEND #15: ArbZG § 11 Regeln in erzeugeBaukastenRegeln", () => {
  it("emittiert alle drei unbefristeten § 11 ArbZG-Regeln und sperrt bei übergebenen Verstößen", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);

    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    const regeln = erzeugeBaukastenRegeln(rw);
    const soErsatz = regeln.find((r) => r.id === "BDSW-WACH-SICHERHEIT-ARBZG-ERSATZRUHETAG-SONNTAG");
    const ftErsatz = regeln.find((r) => r.id === "BDSW-WACH-SICHERHEIT-ARBZG-ERSATZRUHETAG-FEIERTAG");
    const soFrei = regeln.find((r) => r.id === "BDSW-WACH-SICHERHEIT-ARBZG-SONNTAGE-FREI");

    expect(soErsatz).toMatchObject({
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 11 Abs. 3 Satz 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { hoechstens: ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage },
    });
    expect(ftErsatz).toMatchObject({
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 11 Abs. 3 Satz 2",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { hoechstens: ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen },
    });
    expect(soFrei).toMatchObject({
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 11 Abs. 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { mindestens: ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr },
    });

    // Werden § 11-Kennzahlen im Plan-Kontext übergeben, greift ArbZG zwingend (sperrt: true)
    const verstoss = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      ersatzruhetagSonntagTage: 16,
      ersatzruhetagFeiertagWochen: 10,
      mindestSonntageFreiImJahr: 12,
    });
    expect(verstoss.ok).toBe(false);
    expect(verstoss.sperrt).toBe(true);
    expect(verstoss.befunde.filter((b) => b.art === "arbzg" && b.sperrt === true)).toHaveLength(3);

    // Explizites null -> offen (nie grün)
    const offenS11 = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      mindestSonntageFreiImJahr: null,
    });
    expect(offenS11.status).toBe("offen");
    expect(offenS11.offene).toContain("BDSW-WACH-SICHERHEIT-ARBZG-SONNTAGE-FREI");

    // Weggelassene § 11-Kennzahlen erzeugen keine falschen Schicht-Befunde
    const schichtOk = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
    });
    expect(schichtOk.status).toBe("erfuellt");
    expect(schichtOk.befunde).toEqual([]);
  });
});
