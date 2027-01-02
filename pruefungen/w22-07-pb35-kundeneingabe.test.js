/* ==========================================================================
   W22-07 — E7.4 PB-35 Kundeneingabe, Nachvollziehbarkeit, gesetzliche
   Referenzen & REGELREGISTER_WIRKSAM-Bereitschaft
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  BUNDESLAENDER,
  QUELLE_BETRIEBLICH,
  REGELREGISTER_WIRKSAM_STANDARD,
  berechneRegelwerkPruefsumme,
  exportiereBranchenregelwerk,
  felderOhneFundstelleAuflisten,
  pruefePflegePersonalquoteS113c,
  regelwerkFreigabeBereitschaft,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import {
  PEBEM_BUNDESLAND_CODES,
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  avrDiakonieFuerRegion,
  holeGesetzlichenWertAmStichtag,
  pruefeBranchenRegeln25Stand,
} from "../server/lib/tarifdaten/index.mjs";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { extrahiereServerDiagnose } from "../src/lib/branchenregelwerk-ui-hilfen.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";

function eintragMitSumme(rw, extra = {}) {
  return {
    id: rw.id,
    name: rw.name,
    familie: rw.familie,
    version: rw.version ?? null,
    gueltigAb: rw.gueltigAb ?? null,
    gueltigBis: rw.gueltigBis ?? null,
    pruefstatus: "vorlaeufig",
    pruefsumme: berechneRegelwerkPruefsumme(rw),
    gespeichertAm: "2026-12-31T08:00:00.000Z",
    geaendertDurchRolle: "leitung",
    geaendertDurchId: "l-trace-1",
    regelwerk: rw,
    ...extra,
  };
}

describe("W22-07: Gesetzliche Bundesreferenzen (W17-06, null-Erhalt für Tarifwerte)", () => {
  it("ergänzt gesetzliche Referenznormen auf den 4 AVR-Mischfällen ohne Tarifwerte zu erfinden", () => {
    const ktd = avrDiakonieFuerRegion("ktd-nord", "2026-12-27").daten;
    expect(ktd.ruhezeitUndPausen.ruhezeitStunden.wert).toBeNull();
    expect(ktd.ruhezeitUndPausen.ruhezeitStunden.epistemischerStatus).toBe("offen");
    expect(ktd.ruhezeitUndPausen.ruhezeitStunden.gesetzlicherReferenzwert).toMatchObject({
      wert: 11,
      einheit: "stunden",
      norm: "§ 5 Abs. 1 ArbZG",
      quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__5.html",
    });

    const aerzte = avrDiakonieFuerRegion("avr-dd-bund-aerzte", "2026-12-27").daten;
    expect(aerzte.ruhezeitUndPausen.ruhezeitStunden.wert).toBeNull();
    expect(aerzte.ruhezeitUndPausen.ruhezeitStunden.gesetzlicherReferenzwert.norm).toBe("§ 5 Abs. 1 ArbZG");
    expect(aerzte.ruhezeitUndPausen.ruhezeitStunden.gesetzlicherReferenzwert.wert).toBe(11);

    const wue = avrDiakonieFuerRegion("avr-wuerttemberg", "2026-12-27").daten;
    expect(wue.ruhezeitUndPausen.ruhezeitStunden.wert).toBeNull();
    expect(wue.ruhezeitUndPausen.ruhezeitStunden.gesetzlicherReferenzwert.norm).toBe("§ 5 Abs. 1 ArbZG");

    const baden = avrDiakonieFuerRegion("avr-baden", "2026-12-27").daten;
    expect(baden.urlaub.erholungsurlaub5TageWoche.wert).toBeNull();
    expect(baden.urlaub.erholungsurlaub5TageWoche.gesetzlicherReferenzwert).toMatchObject({
      wert: 20,
      wert6TageWoche: 24,
      norm: "§ 3 Abs. 1 BUrlG",
      quellenUrl: "https://www.gesetze-im-internet.de/burlg/__3.html",
    });

    // Verlagsgeschützte AVR-Mitteldeutschland bleibt strikt unverändert null/offen ohne Überschreiben
    const md = avrDiakonieFuerRegion("avr-mitteldeutschland", "2026-12-27").daten;
    expect(md.arbeitszeit.wert).toBeNull();
    expect(md.ruhezeitUndPausen.wert).toBeNull();
    expect(md.urlaub.wert).toBeNull();
    expect(md.ruhezeitUndPausen.gesetzlicherReferenzwert).toBeUndefined();
  });

  it("verlinkt bundesrechtlicheReferenz in den 3 Mischfällen von branchen-regeln-25 bei wert: null", () => {
    expect(pruefeBranchenRegeln25Stand()).toEqual({ ok: true, fehler: [] });

    const pebem = holeGesetzlichenWertAmStichtag("SGBXI-113C-PEBEM-RAHMEN", "2026-12-27");
    expect(pebem.wert).toBeNull();
    expect(pebem.pruefstatus).toBe("vorlaeufig");
    expect(pebem.bundesrechtlicheReferenz).toMatchObject({
      norm: "§ 113c Abs. 1 Nr. 1–3 SGB XI",
      anzahlWerte: 15,
    });

    const ppugv = holeGesetzlichenWertAmStichtag("KLINIK-PPUGV-PPPRL-VERWEIS", "2026-12-27");
    expect(ppugv.wert).toBeNull();
    expect(ppugv.bundesrechtlicheReferenz.norm).toContain("PpUGV");
    expect(ppugv.bundesrechtlicheReferenz.verweisModule).toEqual(["src/ppugv.js", "src/ppprl.js"]);

    const bewach = holeGesetzlichenWertAmStichtag("GEWO-34A-BEWACHV", "2026-12-27");
    expect(bewach.wert).toBeNull();
    expect(bewach.bundesrechtlicheReferenz.norm).toContain("§ 34a Abs. 1a Satz 2 GewO");
    expect(bewach.bundesrechtlicheReferenz.aufbewahrungJahre).toBe(3);
  });
});

describe("W22-07: Kundeneingabe Save / Validation / Reload / Traceability & LRV", () => {
  let wurzel;
  let zustand;
  let handler;
  let tokenL;
  let tokenBr;
  let seq = 0;

  const call = async (pfad, { methode = "GET", rumpf = null, token = tokenL } = {}) => {
    seq += 1;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        authorization: `Bearer ${token}`,
        "x-forwarded-for": `10.99.${Math.floor(seq / 250) % 250}.${(seq % 250) + 1}`,
        ...(methode === "GET" ? {} : { "content-type": "application/json" }),
      },
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const text = await res.text();
    return { status: res.status, text, daten: JSON.parse(text) };
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w22-07-pb35-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w22-07-pb35-test-0123456789abcdef";

    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 200_000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    const raum = "w22-07-pb35";
    await B.bestandSchreiben(store, raum, G.personenAngleichen(G.uebergabenAngleichen({
      version: 9,
      mandanten: [{
        id: "m-w22",
        name: "W22 Pflegebetrieb",
        branche: "pflege",
        pakete: ["pflege", "sicherheit"],
        bundesland: "NW",
        status: "aktiv",
        einheiten: [{ id: "e1", name: "Station A", versatzTage: 0 }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
        zyklus: ["F", "-"],
        anker: "2026-01-05",
        einstellungen: { ruhezeit: 11, maxFolge: 6 },
        qualifikationen: [],
        personen: [
          { id: "l-trace-1", rolle: "leitung", vorname: "Klara", nachname: "Leitung", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
          { id: "br-trace-1", rolle: "betriebsrat", vorname: "Uwe", nachname: "Rat", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
        ],
        abweichungen: {},
        abwesenheiten: [],
        anfragen: [],
        erfassung: {},
        einstempeln: {},
        protokoll: [],
      }],
    })), { durch: "W22Test" });

    tokenL = (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l-trace-1", betrieb: 0, mandantId: "m-w22" }, 3600 * 1000)).token;
    tokenBr = (await sitzungAnlegen({ bestand: raum, name: "BR1", rolle: "betriebsrat", person: "br-trace-1", betrieb: 0, mandantId: "m-w22" }, 3600 * 1000)).token;
  }, 120_000);

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  it("speichert, lädt und validiert kundeneigene Tarif-/LRV-Werte ohne null-Verlust und trennt Autor-ID vor Betriebsrat", async () => {
    const rw = vorlageFuerBranchenpaket("pflege");
    rw.id = "pflege-nw-kunde-2027";
    rw.version = "2027-kunde-1";
    rw.gueltigAb = "2027-01-01";
    rw.gueltigBis = "2027-12-31";
    rw.geltung.bundesland = "NW";
    rw.anlagenStruktur[0].anlagenBezug = "Anlage 8 (Kundenbeschluss)";
    rw.zuschlaege.nacht.wert = 25;
    rw.zuschlaege.nacht.aktiv = true;
    rw.zuschlaege.nacht.fundstelle = "Betrieblicher Tarifauszug § 20a";
    rw.zuschlaege.nacht.quellenUrl = "https://example.org/tarifauszug.pdf";
    rw.zuschlaege.nacht.gueltigAb = "2027-01-01";
    rw.zuschlaege.nacht.gueltigBis = "2027-12-31";
    rw.zuschlaege.nacht.zeitraumVon = "21:00";
    rw.zuschlaege.nacht.zeitraumBis = "06:00";
    rw.zuschlaege.nacht.kumulativMitNacht = true;
    rw.bereitschaftsdienstStufen[0].bewertungsFaktor.wert = 0.375;
    rw.rufbereitschaft.pauschaleWerktagFaktor.wert = 0.125;
    // Ungepflegte Felder bleiben strikt null
    expect(rw.zuschlaege.sonntag.wert).toBeNull();
    // Kundeneigene LRV-Werte für NW (statisches PEBEM_BUNDESLAENDER_LRV_STATUS.NW bleibt null!)
    rw.pflegePersonalbemessungS113c.versorgungsform = "vollstationaer";
    rw.pflegePersonalbemessungS113c.anwendbar = true;
    rw.pflegePersonalbemessungS113c.anhaltswerte = { pg3: 0.4074 };
    rw.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
    rw.pflegePersonalbemessungS113c.fundstelle = "LRV NW § 75 SGB XI (Kundenbeleg)";
    rw.pflegePersonalbemessungS113c.stand = "2026-12-01";
    rw.pflegePersonalbemessungS113c.quellenUrl = "https://example.org/lrv-nw";
    rw.pflegePersonalbemessungS113c.gueltigVon = "2027-01-01";
    rw.pflegePersonalbemessungS113c.gueltigBis = "2027-12-31";

    expect(validiereBranchenregelwerk(rw).ok).toBe(true);

    // Speichern
    const saveRes = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "speichern", regelwerk: rw, stichtag: "2027-02-01" },
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.daten.eintrag.geaendertDurchRolle).toBe("leitung");
    expect(saveRes.daten.eintrag.geaendertDurchId).toBe("l-trace-1");
    expect(saveRes.daten.eintrag.gespeichertAm).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(saveRes.daten.freigabeBereitschaft.bereitZurAktivierung).toBe(false);
    expect(saveRes.daten.freigabeBereitschaft.compileTimeSperre).toBe(true);
    expect(saveRes.daten.freigabeBereitschaft.regelregisterWirksam).toBe(false);
    expect(saveRes.daten.freigabeBereitschaft.felderOhneFundstelle).toEqual(expect.arrayContaining([
      "bereitschaftsdienstStufen.I.bewertungsFaktor",
      "rufbereitschaft.pauschaleWerktagFaktor",
    ]));

    // Reload über GET (Leitung)
    const getL = await call("/api/branchenregelwerke?stichtag=2027-02-01");
    expect(getL.status).toBe(200);
    expect(getL.daten.regelregisterStatus).toEqual({
      wirksam: false,
      CENTRIC_REGELREGISTER_WIRKSAM: false,
      ankerVorhanden: false,
      standardSpiegel: false,
      paritaetOk: true,
      freigabeSperre: "compile_time_lock",
      notAusRegelregister: false,
      quelleRegelregister: "default",
    });
    const geladen = getL.daten.regelwerke.find((e) => e.id === "pflege-nw-kunde-2027");
    expect(geladen.geaendertDurchId).toBe("l-trace-1");
    expect(geladen.regelwerk.zuschlaege.nacht).toMatchObject({
      wert: 25,
      fundstelle: "Betrieblicher Tarifauszug § 20a",
      quellenUrl: "https://example.org/tarifauszug.pdf",
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-12-31",
      zeitraumVon: "21:00",
      zeitraumBis: "06:00",
      kumulativMitNacht: true,
    });
    expect(geladen.regelwerk.zuschlaege.sonntag.wert).toBeNull();
    expect(geladen.regelwerk.zuschlaege.sonntag.quelle).toBe(QUELLE_BETRIEBLICH);
    expect(geladen.regelwerk.anlagenStruktur[0].anlagenBezug).toBe("Anlage 8 (Kundenbeschluss)");
    expect(geladen.regelwerk.bereitschaftsdienstStufen[0].bewertungsFaktor.wert).toBe(0.375);
    expect(geladen.regelwerk.rufbereitschaft.pauschaleWerktagFaktor.wert).toBe(0.125);
    expect(geladen.regelwerk.pflegePersonalbemessungS113c).toMatchObject({
      fundstelle: "LRV NW § 75 SGB XI (Kundenbeleg)",
      stand: "2026-12-01",
      quellenUrl: "https://example.org/lrv-nw",
      gueltigVon: "2027-01-01",
      gueltigBis: "2027-12-31",
      anhaltswerte: { pg3: 0.4074 },
      fachkraftAnteilZiel: 0.5,
      pruefstatus: "vorlaeufig",
      sperrt: false,
    });

    // Backend-Wirkung in pruefePflegePersonalquoteS113c — statische 16 LRV bleiben unverändert null!
    expect(PEBEM_BUNDESLAND_CODES).toHaveLength(16);
    expect(PEBEM_BUNDESLAENDER_LRV_STATUS.NW.mindestPersonalausstattung).toBeNull();
    expect(PEBEM_BUNDESLAENDER_LRV_STATUS.NW.epistemischerStatus).toBe("offen_landesrechtlich");
    const pebemErg = pruefePflegePersonalquoteS113c(geladen.regelwerk, {
      stichtag: "2027-02-01",
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 5, pflegekraefte: 10 },
    });
    expect(pebemErg.ok).toBe(true);
    expect(pebemErg.sperrt).toBe(false);
    expect(pebemErg.kennzahlen.fachkraftAnteilZiel).toBe(0.5);
    expect(pebemErg.kennzahlen.anhaltswerte).toEqual({ pg3: 0.4074 });
    expect(pebemErg.kundenLrvEingabe).toMatchObject({
      bundesland: "NW",
      fundstelle: "LRV NW § 75 SGB XI (Kundenbeleg)",
      stand: "2026-12-01",
      quellenUrl: "https://example.org/lrv-nw",
      gueltigVon: "2027-01-01",
      gueltigBis: "2027-12-31",
      anhaltswerte: { pg3: 0.4074 },
      fachkraftAnteilZiel: 0.5,
      pruefstatus: "vorlaeufig",
      sperrt: false,
    });

    // Betriebsrat sieht keine Autor-ID und keine Klarnamen
    const getBr = await call("/api/branchenregelwerke?stichtag=2027-02-01", { token: tokenBr });
    expect(getBr.status).toBe(200);
    const brEintrag = getBr.daten.regelwerke.find((e) => e.id === "pflege-nw-kunde-2027");
    expect("geaendertDurchId" in brEintrag).toBe(false);
    expect(getBr.text).not.toContain("l-trace-1");
    expect(getBr.text).not.toContain("Klara");

    // Ungültige Quellen-URL / umgekehrter Zeitraum -> 422
    const badUrl = structuredClone(rw);
    badUrl.zuschlaege.nacht.quellenUrl = "http://unsicher.example.org";
    const rBadUrl = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "speichern", regelwerk: badUrl },
    });
    expect(rBadUrl.status).toBe(422);

    const badDate = structuredClone(rw);
    badDate.zuschlaege.nacht.gueltigAb = "2027-12-31";
    badDate.zuschlaege.nacht.gueltigBis = "2027-01-01";
    const rBadDate = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "speichern", regelwerk: badDate },
    });
    expect(rBadDate.status).toBe(422);

    // Import-Vorschau liefert ebenfalls freigabeBereitschaft (fail-closed)
    const exp = exportiereBranchenregelwerk(rw, { exportiertAm: "2026-12-31T08:00:00.000Z" });
    expect(exp.ok).toBe(true);
    const impPreview = await call("/api/branchenregelwerke", {
      methode: "POST",
      rumpf: { aktion: "importieren", paket: exp.json, uebernehmen: false, stichtag: "2027-02-01" },
    });
    expect(impPreview.status).toBe(200);
    expect(impPreview.daten.freigabeBereitschaft).toMatchObject({
      bereitZurAktivierung: false,
      compileTimeSperre: true,
      regelregisterWirksam: false,
    });
  }, 60_000);
});

describe("W22-07: REGELREGISTER_WIRKSAM-Sperre, Bereitschaftsprüfung & UI/320px-Guards", () => {
  it("hält REGELREGISTER_WIRKSAM fail-closed auf false und listet fehlende Fundstellen/Stand ehrlich auf", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);

    const rw = vorlageFuerBranchenpaket("pflege");
    rw.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
    expect(felderOhneFundstelleAuflisten(rw)).toEqual(expect.arrayContaining([
      "pflegePersonalbemessungS113c.fundstelle",
      "pflegePersonalbemessungS113c.stand",
    ]));

    const b1 = regelwerkFreigabeBereitschaft(rw, { regelregisterWirksam: false, ankerVorhanden: false });
    expect(b1.bereitZurAktivierung).toBe(false);
    expect(b1.compileTimeSperre).toBe(true);
    expect(b1.ankerVorhanden).toBe(false);
    expect(b1.blockierer.length).toBeGreaterThanOrEqual(4);

    // Auch mit simuliertem Opt-In bleibt Aktivierung ohne Anker/Fundstellen/Freigabe blockiert
    const b2 = regelwerkFreigabeBereitschaft(rw, { regelregisterWirksam: true, ankerVorhanden: false });
    expect(b2.bereitZurAktivierung).toBe(false);
    expect(b2.blockierer.some((x) => /Hash-Anker/.test(x))).toBe(true);

    // Nicht vollstationäre Versorgungsformen werden wie in modul-pebem.mjs / W18-02 ausgeschlossen
    for (const form of ["ambulant", "gemischt", "teilstationaer", "tagespflege", "nachtpflege", "beides"]) {
      const rwForm = vorlageFuerBranchenpaket("pflege");
      rwForm.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
      rwForm.pflegePersonalbemessungS113c.versorgungsform = form;
      const fehlend = felderOhneFundstelleAuflisten(rwForm);
      expect(fehlend, form).not.toContain("pflegePersonalbemessungS113c.fundstelle");
      expect(fehlend, form).not.toContain("pflegePersonalbemessungS113c.stand");
    }
    for (const form of [null, "vollstationaer"]) {
      const rwStat = vorlageFuerBranchenpaket("pflege");
      rwStat.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
      rwStat.pflegePersonalbemessungS113c.versorgungsform = form;
      expect(felderOhneFundstelleAuflisten(rwStat), String(form)).toEqual(expect.arrayContaining([
        "pflegePersonalbemessungS113c.fundstelle",
        "pflegePersonalbemessungS113c.stand",
      ]));
    }
  });

  it("rendert Nachweis-/LRV-/Regional-/Anlagen-Eingaben, Autor-Spur (nur Leitung) und wahrt W21-03 320px-CSS", async () => {
    const pflegeRw = vorlageFuerBranchenpaket("pflege");
    pflegeRw.geltung.bundesland = "BY";
    pflegeRw.pflegePersonalbemessungS113c.anhaltswerte = { pg2: 0.2914 };
    const eintrag = eintragMitSumme(pflegeRw);

    const leitungHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { rolle: "leitung", person: { id: "l-trace-1", rolle: "leitung" }, mandant: { id: "m-pf", branche: "pflege", pakete: ["pflege"] } },
      initialRegelwerk: pflegeRw,
      initialRegelwerke: [eintrag],
      stichtag: "2026-12-31",
      eingebettet: true,
    }));
    expect(leitungHtml).toContain("Nachweis &amp; Zeitraum");
    expect(leitungHtml).toContain("LRV-Nachweis &amp; Geltungszeitraum");
    expect(leitungHtml).toContain("Landesrahmenvertrag (BY): amtlich noch nicht hinterlegt");
    expect(leitungHtml).toContain("eigene LRV-Angabe aktiv (vorläufig)");
    expect(leitungHtml).toContain("Anlagen- und Beschlussbezüge (6 Bereiche)");
    expect(leitungHtml).toContain("Aktivierungsvoraussetzungen");
    expect(leitungHtml).toContain("Autor-ID: l-trace-1");
    expect(leitungHtml).toMatch(/step="0\.0001"[^>]*id="[^"]*-bd-I-fak-wert"|id="[^"]*-bd-I-fak-wert"[^>]*step="0\.0001"/);
    expect(leitungHtml).toContain("Zeitraum von für Nachtzuschlag");
    expect(leitungHtml).toContain("Kumulativ mit Nachtzuschlag für Nachtzuschlag");
    expect(leitungHtml).not.toMatch(/\b(?:PB-35|W12|P31|REGELREGISTER_WIRKSAM|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);

    const brHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "br1", rolle: "betriebsrat" }, mandant: { id: "m-pf", branche: "pflege", pakete: ["pflege"] } },
      initialRegelwerk: pflegeRw,
      initialRegelwerke: [eintrag],
      stichtag: "2026-12-31",
      eingebettet: true,
    }));
    expect(brHtml).not.toContain("Autor-ID:");
    expect(brHtml).not.toContain("l-trace-1");

    const bdswRw = vorlageFuerBranchenpaket("sicherheit");
    const bdswHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: bdswRw,
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(bdswHtml).toContain("Regionale Tarifgebiete (16 Bundesländer)");
    for (const b of BUNDESLAENDER) {
      expect(bdswHtml).toContain(`Tarifgebiet ${b.name} (${b.code})`);
    }

    const ambHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "ambulante_pflege",
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(ambHtml).not.toContain("LRV-Nachweis &amp; Geltungszeitraum");

    // W21-03 320px-CSS-Guard unverändert wirksam
    const css = await readFile(path.join(WURZEL, "src/crystal15/automatisierung-ui.css"), "utf8");
    expect(css).toMatch(/\.p0-einlass[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)/);
    expect(css).toMatch(/@media\s*\(max-width:\s*359px\)/);

    // Crystal 1.5 + setRegelwerk-Disziplin + Leerzeichen-Erhalt bei mehrteiliger LRV-Fundstelle
    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const ohneKommentar = editorQuelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);
    expect(editorQuelle.match(/\bsetRegelwerk\(/g) || []).toHaveLength(2);
    expect(editorQuelle).toContain('const naechsterWert = sauber === "" ? null : (schluessel === "fundstelle" ? roh : sauber);');

    // Mehrteilige LRV-Fundstelle mit nachlaufendem Leerzeichen beim Tippen bleibt erhalten
    const rwMulti = vorlageFuerBranchenpaket("pflege");
    rwMulti.pflegePersonalbemessungS113c.fundstelle = "LRV NW § 75 ";
    const multiHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: rwMulti,
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(multiHtml).toContain('value="LRV NW § 75 "');
  });
});

function erstelleHooksTreiber() {
  const states = [];
  const callbacks = [];
  const effects = [];
  let cursor = 0;
  let cbCursor = 0;
  let effectCursor = 0;

  const reactMock = {
    createElement: h,
    isValidElement: (x) => Boolean(x && typeof x === "object" && "$$typeof" in x),
    cloneElement: (el, props) => ({ ...el, props: { ...el.props, ...props } }),
    useId: () => "w2207-id",
    useRef: (init) => {
      const idx = cursor;
      cursor += 1;
      if (!(idx in states)) states[idx] = { current: init };
      return states[idx];
    },
    useState: (init) => {
      const idx = cursor;
      cursor += 1;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      const setState = (wert) => {
        states[idx] = typeof wert === "function" ? wert(states[idx]) : wert;
      };
      return [states[idx], setState];
    },
    useCallback: (fn, deps) => {
      const idx = cbCursor;
      cbCursor += 1;
      const alt = callbacks[idx];
      const geaendert = !alt
        || !Array.isArray(deps)
        || !Array.isArray(alt.deps)
        || deps.length !== alt.deps.length
        || deps.some((d, i) => !Object.is(d, alt.deps[i]));
      if (geaendert) callbacks[idx] = { fn, deps };
      return callbacks[idx].fn;
    },
    useMemo: (fn) => fn(),
    useEffect: (fn, deps) => {
      const idx = effectCursor;
      effectCursor += 1;
      const alt = effects[idx];
      const geaendert = !alt
        || !Array.isArray(deps)
        || !Array.isArray(alt.deps)
        || deps.length !== alt.deps.length
        || deps.some((d, i) => !Object.is(d, alt.deps[i]));
      if (geaendert) effects[idx] = { fn, deps, pending: true };
    },
  };

  const render = (Komponente, props) => {
    cursor = 0;
    cbCursor = 0;
    effectCursor = 0;
    const baum = Komponente(props);
    for (const eff of effects) {
      if (eff && eff.pending) {
        eff.pending = false;
        eff.fn();
      }
    }
    return baum;
  };

  return { reactMock, render };
}

function findeAlle(knoten, praedikat, ergebnis = []) {
  if (!knoten || typeof knoten !== "object") return ergebnis;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, praedikat, ergebnis);
    return ergebnis;
  }
  if (praedikat(knoten)) ergebnis.push(knoten);
  if (knoten.props && knoten.props.children) findeAlle(knoten.props.children, praedikat, ergebnis);
  return ergebnis;
}

function textInhalt(knoten) {
  if (knoten === null || knoten === undefined || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(textInhalt).join("");
  if (typeof knoten === "object" && knoten.props && knoten.props.children !== undefined) {
    return textInhalt(knoten.props.children);
  }
  return "";
}

describe("W23-02 #8: Interaktive Leerzeichen-/320px-Prüfung & freigabeBereitschaft im Import-Flow", () => {
  afterEach(() => {
    vi.doUnmock("react");
    vi.resetModules();
  });

  it("extrahiereServerDiagnose übernimmt freigabeBereitschaft auch als einziges Diagnosefeld und weist ungültige Typen ab", () => {
    const bereitschaft = {
      bereitZurAktivierung: false,
      regelregisterWirksam: false,
      compileTimeSperre: true,
      offeneFelderAnzahl: 2,
      felderOhneFundstelle: ["pflegePersonalbemessungS113c.fundstelle"],
      blockierer: ["Zentrale Regelregister-Überlagerung ist im Build noch gesperrt."],
    };
    const diag = extrahiereServerDiagnose({ freigabeBereitschaft: bereitschaft }, { aktion: "importieren", ok: true });
    expect(diag).not.toBeNull();
    expect(diag.freigabeBereitschaft).toMatchObject({
      bereitZurAktivierung: false,
      regelregisterWirksam: false,
      compileTimeSperre: true,
      offeneFelderAnzahl: 2,
      felderOhneFundstelle: ["pflegePersonalbemessungS113c.fundstelle"],
      blockierer: ["Zentrale Regelregister-Überlagerung ist im Build noch gesperrt."],
    });
    expect(extrahiereServerDiagnose({ freigabeBereitschaft: "ungueltig" }, { aktion: "importieren", ok: true })).toBeNull();
  });

  it("erhält Leerzeichen beim interaktiven Tippen in LRV-Fundstelle, trimmt stand und wahrt 320px-Regeln", async () => {
    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const { BranchenregelwerkeEditor: InteraktivEditor } = await import("../src/ansichten/BranchenregelwerkeEditor.jsx");

    const rw = vorlageFuerBranchenpaket("pflege");
    const props = {
      initialRegelwerk: rw,
      darfSchreibenOverride: true,
      eingebettet: true,
      stichtag: "2026-12-31",
    };

    let baum = treiber.render(InteraktivEditor, props);
    const fundstelleInput = findeAlle(baum, (n) => n.props?.["aria-label"] === "Fundstelle Landesrahmenvertrag")[0];
    expect(fundstelleInput).toBeTruthy();
    fundstelleInput.props.onChange({ target: { value: "LRV NW § 75 " } });

    baum = treiber.render(InteraktivEditor, props);
    const fundstelleNach = findeAlle(baum, (n) => n.props?.["aria-label"] === "Fundstelle Landesrahmenvertrag")[0];
    expect(fundstelleNach.props.value).toBe("LRV NW § 75 ");

    const standInput = findeAlle(baum, (n) => n.props?.["aria-label"] === "Stand Landesrahmenvertrag")[0];
    expect(standInput).toBeTruthy();
    standInput.props.onChange({ target: { value: "2026-12-31 " } });

    baum = treiber.render(InteraktivEditor, props);
    const standNach = findeAlle(baum, (n) => n.props?.["aria-label"] === "Stand Landesrahmenvertrag")[0];
    expect(standNach.props.value).toBe("2026-12-31");

    const css = await readFile(path.join(WURZEL, "src/crystal15/automatisierung-ui.css"), "utf8");
    expect(css).toMatch(/\.p0-einlass[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(css).toMatch(/\.p0-auto-bestaetigung[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(css).toMatch(/\.p0-hinweis[\s\S]*?min-width:\s*0;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(css).toMatch(/\.p0-reife-text[\s\S]*?min-width:\s*0;[\s\S]*?overflow-wrap:\s*anywhere;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)[\s\S]*?\.p0-aktionen\s*\{\s*width:\s*100%;\s*\}/);
    expect(css).toMatch(/@media\s*\(max-width:\s*420px\)[\s\S]*?white-space:\s*normal;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*359px\)[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  });

  it("rendert freigabeBereitschaft aus der Server-Importvorschau (uebernehmen: false) ohne interne Kennungen", async () => {
    const treiber = erstelleHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({ default: treiber.reactMock, ...treiber.reactMock }));
    const { BranchenregelwerkeEditor: InteraktivEditor } = await import("../src/ansichten/BranchenregelwerkeEditor.jsx");

    const rw = vorlageFuerBranchenpaket("pflege");
    rw.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 0.5;
    rw.pflegePersonalbemessungS113c.versorgungsform = "vollstationaer";
    const exp = exportiereBranchenregelwerk(rw);
    expect(exp.ok).toBe(true);

    const serverBereitschaft = {
      bereitZurAktivierung: false,
      regelregisterWirksam: false,
      compileTimeSperre: true,
      ankerVorhanden: false,
      validierungOk: true,
      geltungStatus: "gueltig",
      grundgeruest: true,
      offeneFelderAnzahl: 3,
      felderOhneFundstelle: ["pflegePersonalbemessungS113c.fundstelle", "pflegePersonalbemessungS113c.stand"],
      blockierer: [
        "Zentrale Regelregister-Überlagerung ist im Build noch gesperrt.",
        "2 gepflegter Wert(e) ohne Fundstelle oder Stand-Datum.",
      ],
    };

    const apiFetch = vi.fn(async (_url, opt = {}) => {
      if (opt.method === "GET") {
        return { ok: true, status: 200, json: async () => ({ ok: true, regelwerke: [] }) };
      }
      const body = JSON.parse(opt.body);
      expect(body.aktion).toBe("importieren");
      expect(body.uebernehmen).toBe(false);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          vorschau: true,
          regelwerk: rw,
          offenePflegefelder: { anzahl: 3 },
          freigabeBereitschaft: serverBereitschaft,
        }),
      };
    });

    const props = {
      sitz: { rolle: "leitung", person: { id: "l-imp", rolle: "leitung" }, mandant: { id: "m-pf", branche: "pflege", pakete: ["pflege"] } },
      apiFetch,
      initialRegelwerk: rw,
      darfSchreibenOverride: true,
      eingebettet: true,
      stichtag: "2026-12-31",
    };

    let baum = treiber.render(InteraktivEditor, props);
    await new Promise((r) => setTimeout(r, 0));
    baum = treiber.render(InteraktivEditor, props);

    const textarea = findeAlle(baum, (n) => n.props?.["aria-label"] === "JSON für Import")[0];
    expect(textarea).toBeTruthy();
    textarea.props.onChange({ target: { value: exp.json } });

    baum = treiber.render(InteraktivEditor, props);
    const importBtn = findeAlle(baum, (n) => typeof n.props?.onClick === "function" && textInhalt(n).includes("JSON-Text importieren"))[0];
    expect(importBtn).toBeTruthy();
    await importBtn.props.onClick();

    baum = treiber.render(InteraktivEditor, props);
    const txt = textInhalt(baum);
    expect(apiFetch.mock.calls.some(([, opt]) => opt?.method === "POST")).toBe(true);
    expect(txt).toContain("Aktivierungsbereitschaft (Servervorschau)");
    expect(txt).toContain("Zentrale Regelregister-Überlagerung ist im Build noch gesperrt.");
    expect(txt).toContain("2 gepflegter Wert(e) ohne Fundstelle oder Stand-Datum.");
    expect(txt).toContain("pflegePersonalbemessungS113c.fundstelle");
    expect(txt).not.toMatch(/\b(?:PB-35|W12|P31|REGELREGISTER_WIRKSAM|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);

    expect(extrahiereServerDiagnose({ freigabeBereitschaft: { offeneFelderAnzahl: Number.NaN } })?.freigabeBereitschaft?.offeneFelderAnzahl).toBeNull();
    expect(extrahiereServerDiagnose({ freigabeBereitschaft: { offeneFelderAnzahl: Number.POSITIVE_INFINITY } })?.freigabeBereitschaft?.offeneFelderAnzahl).toBeNull();
    expect(extrahiereServerDiagnose({ freigabeBereitschaft: { offeneFelderAnzahl: 0 } })?.freigabeBereitschaft?.offeneFelderAnzahl).toBe(0);
  });
});
