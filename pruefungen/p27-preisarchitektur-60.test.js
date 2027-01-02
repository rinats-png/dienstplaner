/* ==========================================================================
   P27-PREISARCHITEKTUR-60 — Verbindliche Abnahmetests (PREISARCHITEKTUR 2027)

   Deckt alle 60 Mindestabnahmefälle (§ 33 AUFTRAG-PREISARCHITEKTUR-2027-VOLLTEXT.md)
   sowie Sicherheits-, Runtime-Staffel-, Migrations-, Gateway- und Import-Ban-Prüfungen ab.
   Ausschließlich synthetische Platzhalter — KEINERLEI reale interne Individual-Staffeln!
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, chmodSync, symlinkSync, rmSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSIONEN,
  TARIF_RANG,
  TARIF_RANG_VOLL,
  preisversion,
  preisversionFuer,
  preisRechnen,
  passenderTarif,
  automatischeHochstufungZumFolgemonat,
  jahresVorauszahlungBerechnen,
  pilotVertragsbeginn,
  rabattfaehig,
  funktionErlaubtFuerBetrieb,
  websitePreise,
  paketPosten,
  tarifHatFunktion,
  zuCent,
} from "../server/lib/preise.mjs";
import { paketkosten } from "../src/stufen.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";
import {
  INDIVIDUAL_STAFFELN_KEY,
  INDIVIDUAL_STAFFELN_AUDIT_KEY,
  INDIVIDUAL_STAFFELN_ENV,
  INDIVIDUAL_FALLBACK_ANZEIGE,
  individualStaffelnValidieren,
  individualStaffelnLaden,
  individualStaffelnSpeichern,
  individualStaffelEmpfehlen,
} from "../server/lib/individual-staffeln.mjs";
import { mitarbeiterZaehlen, standortuebergreifendErlaubt } from "../server/lib/mitarbeiter-zaehlung.mjs";
import {
  WACHSTUMSSCHUTZ_VERBOTE,
  wachstumsschutzGrenzen,
  wachstumsschutzBewerten,
  wachstumsschutzAnzeige,
} from "../server/lib/wachstumsschutz.mjs";
import {
  PREISVERSION_ZUSTAENDE,
  PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY,
  PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY,
  PREISVERWALTUNG_HISTORIE_KEY,
  overrideDarfSicherheitUmgehen,
  preisverwaltungVertragKey,
  preisversionEntwurfErstellen,
  preisversionStatusSetzen,
  preisversionVeroeffentlichen,
  preisverwaltungEntwuerfeLesen,
  preisverwaltungHistoriePruefen,
  kundenOverrideSpeichern,
  kundenOverrideLesen,
  kundenOverrideValidieren,
  effektiverPreisAufloesen,
  auswirkungsUebersicht,
  oeffentlichenSnapshotErstellen,
  oeffentlichenSnapshotLesen,
} from "../server/lib/preisverwaltung.mjs";
import { migrationTrockenlauf } from "../server/lib/preismigration-2027.mjs";
import {
  TARIFE,
  TARIFE_2027,
  NACHBUCHUNGEN_2027,
  WARNSTUFEN,
  WARNSTUFEN_2027,
  VERBRAUCH_KALKULATION_2027,
  warnstufe,
  intelligenceMargeKalkulieren,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import { intelligenceImMonat, intelligenceGrenzen, intelligenceBuchungFehler } from "../server/lib/intelligence-buchung.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { AnbieterFehler } from "../server/lib/intelligence/gateway/anbieter.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { VORGABEN_STUFENGRENZE, vorgabenGrenze } from "../server/lib/vorgaben.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { angebotRechnen, mandantGrenzpruefung } from "../server/funktionen/grosskunden.mjs";
import { tarifwechselStichtagPruefen, TARIFWECHSEL_ZUSTAND_KEY } from "../server/funktionen/tarifwechsel.mjs";
import { VERSIONEN, ZR, bestand as gwBestand, S as gwS, vollQuelle, schluesselbundTest, registryTest, NAMENSPOLITIK_TEST, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const V = PREISVERSION_2027;
const WURZEL = resolve(import.meta.dirname, "..");
const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");
const memStore = () => {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
  };
};
const BETREIBER = { rolle: "betreiber", konto: "betreiber-synth-1", name: "Betreiber (synthetisch)" };
const LEITUNG_A = { rolle: "leitung", bestand: "raum-a", mandantId: "m-a", betrieb: "m-a" };
const LEITUNG_B = { rolle: "leitung", bestand: "raum-b", mandantId: "m-b", betrieb: "m-b" };
const MITARBEITER = { rolle: "mitarbeiter", bestand: "raum-a", mandantId: "m-a" };
const faktorOk = async () => ({ aktiv: true });
const faktorVerweigert = async () => ({ antwort: new Response(JSON.stringify({ fehler: "2FA fehlt" }), { status: 401 }) });
const rechne = (e) => preisRechnen(V, e);
const maArray = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({
  id: `p_${i}`, rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01", ...extra,
}));
const tageNach = (startTag, anzahl) => {
  const out = [];
  const d = new Date(`${startTag}T00:00:00Z`);
  for (let i = 0; i < anzahl; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
};

describe("P27-3 Grundinvarianten & unveränderliche Altversionen", () => {
  it("AKTUELLE_PREISVERSION ist 2026-12-24 (BE-02); Altversionen byte-exakt", () => {
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    expect(PREISVERSION_2027).toBe("2026-12-21");
    expect(Object.isFrozen(PREISVERSIONEN[PREISVERSION_2027])).toBe(true);
    expect(sha256(PREISVERSIONEN[ALTE_PREISVERSION])).toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1203])).toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1211])).toBe("ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5");
    expect(preisversion(PREISVERSION_1219).rabatte.pilot.kostenloseTage).toBe(60);
    expect(preisversion(PREISVERSION_2027).rabatte.pilot.kostenloseTage).toBe(60);
    expect(TARIF_RANG).toEqual(["basis", "pro", "enterprise"]);
    expect(TARIF_RANG_VOLL).toEqual(["basis", "pro", "enterprise", "corporate", "individual"]);
    expect(VORGABEN_STUFENGRENZE.corporate).toBe(50);
    expect(VORGABEN_STUFENGRENZE.individual).toBe(50);
    expect(vorgabenGrenze("corporate")).toBe(50);
    expect(tarifHatFunktion(PREISVERSION_1219, "corporate", "R7")).toBe(false);
    expect(tarifHatFunktion(PREISVERSION_2027, "corporate", "T6")).toBe(true);
  });
});

describe("§ 33 Verbindliche 60 Abnahmefälle (01–60)", () => {
  it("01. Basis mit 1 Mitarbeiter = 89 Euro", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [1] });
    expect(r.gesamt).toBe(89);
    expect(r.individuellesAngebot).toBe(false);
  });

  it("02. Basis mit 20 Mitarbeitern = 89 Euro", () => {
    expect(rechne({ tarif: "basis", planer: 2, standortPersonen: [20] }).gesamt).toBe(89);
  });

  it("03. Basis mit 35 Mitarbeitern = 89 Euro", () => {
    expect(rechne({ tarif: "basis", planer: 2, standortPersonen: [35] }).gesamt).toBe(89);
  });

  it("04. Basis mit 50 Mitarbeitern = 89 Euro", () => {
    expect(rechne({ tarif: "basis", planer: 2, standortPersonen: [50] }).gesamt).toBe(89);
    expect(passenderTarif(V, { aktiveMitarbeiter: 50, standorte: 1, planer: 2 }).tarif).toBe("basis");
  });

  it("05. Basis mit 51 Mitarbeitern startet Wachstumsschutz", () => {
    const b = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 51, stichtag: "2027-02-01" });
    expect(b.status).toBe("wachstumsschutz_aktiv");
    expect(b.verbrauchtTage).toBe(1);
    expect(b.restTage).toBe(68);
    expect(b.hinweisArt).toBe("hinweis_1");
    expect(b.rueckwirkendeGebuehr).toBe(0);
  });

  it("06. Basis mit 55 Mitarbeitern innerhalb der Toleranz", () => {
    const b = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 55, stichtag: "2027-02-01" });
    expect(b.status).toBe("wachstumsschutz_aktiv");
    expect(b.sofortKlaerung).toBe(false);
    expect(b.toleranzMax).toBe(55);
  });

  it("07. Basis mit 56 Mitarbeitern erfordert Tarifklärung", () => {
    const b = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 56, stichtag: "2027-02-01" });
    expect(b.status).toBe("toleranz_ueberschritten");
    expect(b.sofortKlaerung).toBe(true);
    expect(b.autoUmstellung).toBe(false);
    expect(b.betriebEingeschraenkt).toBe(false);
    expect(b.rueckwirkendeGebuehr).toBe(0);
  });

  it("08. Business mit 150 Mitarbeitern = 249 Euro", () => {
    expect(rechne({ tarif: "pro", planer: 3, standortPersonen: [100, 50] }).gesamt).toBe(249);
    expect(passenderTarif(V, { aktiveMitarbeiter: 150, standorte: 2, planer: 3 }).tarif).toBe("pro");
  });

  it("09. Enterprise mit 300 Mitarbeitern = 599 Euro", () => {
    expect(rechne({ tarif: "enterprise", planer: 6, standortPersonen: [100, 100, 50, 50] }).gesamt).toBe(599);
    expect(passenderTarif(V, { aktiveMitarbeiter: 300, standorte: 4, planer: 6 }).tarif).toBe("enterprise");
  });

  it("10. Corporate mit 500 Mitarbeitern = 999 Euro", () => {
    const r = rechne({ tarif: "corporate", planer: 10, standortPersonen: [100, 100, 100, 100, 50, 50] });
    expect(r.gesamt).toBe(999);
    expect(r.individuellesAngebot).toBe(false);
    expect(passenderTarif(V, { aktiveMitarbeiter: 500, standorte: 6, planer: 10 }).tarif).toBe("corporate");
  });

  it("11. Neukunde mit 501 Mitarbeitern erhält Individual", () => {
    expect(passenderTarif(V, { aktiveMitarbeiter: 501, standorte: 2, planer: 5 }).tarif).toBe("individual");
    expect(rechne({ tarif: "corporate", planer: 5, standortPersonen: [501] }).individuellesAngebot).toBe(true);
    const ws = wachstumsschutzBewerten(null, { versionId: V, tarifId: "corporate", aktiveMitarbeiter: 501, stichtag: "2027-02-01", istNeukunde: true });
    expect(ws.status).toBe("individual_erforderlich");
    expect(ws.empfohlenerTarif).toBe("individual");
    const m = { id: "nk-501", tarif: "corporate", preisversion: V, personen: maArray(501), standorte: [{ id: "s1" }] };
    expect(mandantGrenzpruefung(m, "2027-02-01", { istNeukunde: true }).maUeberschritten).toBe(true);
  });

  it("12. Bestehender Corporate-Kunde mit 501 Mitarbeitern erhält Wachstumsschutz", () => {
    const ws = wachstumsschutzBewerten(null, { versionId: V, tarifId: "corporate", aktiveMitarbeiter: 501, stichtag: "2027-02-01", istNeukunde: false });
    expect(ws.status).toBe("wachstumsschutz_aktiv");
    expect(ws.sofortKlaerung).toBe(false);
    expect(ws.restTage).toBe(68);
    expect(rechne({ tarif: "corporate", planer: 5, standortPersonen: [501], bestandsschutz: true }).individuellesAngebot).toBe(false);
    const m = { id: "bk-501", tarif: "corporate", preisversion: V, personen: maArray(501), standorte: [{ id: "s1" }] };
    expect(mandantGrenzpruefung(m, "2027-02-01").maUeberschritten).toBe(false);
  });

  it("13. Basis mit zwei Standorten = 138 Euro", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [25, 20] });
    expect(r.gesamt).toBe(138);
    expect(r.posten.find((p) => p.art === "standort")).toMatchObject({ menge: 1, einzel: 49, betrag: 49 });
  });

  it("14. Basis mit zwei Standorten und ambulanter Pflege = 187 Euro (mit modulbezogener Berechtigung)", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [25, 20], pakete: ["ambulante_pflege"] });
    expect(r.gesamt).toBe(187);
    const betrieb = { tarif: "basis", pakete: ["ambulante_pflege"] };
    expect(funktionErlaubtFuerBetrieb(V, betrieb, "qualifikationsmanagement")).toBe(true);
    expect(funktionErlaubtFuerBetrieb(V, betrieb, "qualifikation_ablauf")).toBe(true);
    expect(funktionErlaubtFuerBetrieb(V, betrieb, "fachkraftquote")).toBe(true);
    /* Keine pauschale Freischaltung von Business! */
    expect(funktionErlaubtFuerBetrieb(V, betrieb, "T6")).toBe(false);
    expect(funktionErlaubtFuerBetrieb(V, betrieb, "lohnvorbereitung")).toBe(false);
    expect(funktionErlaubtFuerBetrieb(V, betrieb, "monatsabschluss_erweitert")).toBe(false);
    /* Ohne Paket bleiben Qualifikationsfunktionen im Basis-Tarif gesperrt. */
    expect(funktionErlaubtFuerBetrieb(V, { tarif: "basis", pakete: [] }, "qualifikationsmanagement")).toBe(false);
    /* Gesetzliche Prüfungen immer aktiv. */
    expect(funktionErlaubtFuerBetrieb(V, { tarif: "basis", pakete: [] }, "sperreGesetz")).toBe(true);
  });

  it("15. Basis mit drei Standorten = 187 Euro", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [15, 15, 15] });
    expect(r.gesamt).toBe(187);
    expect(r.posten.find((p) => p.art === "standort")).toMatchObject({ menge: 2, einzel: 49, betrag: 98 });
  });

  it("16. Basis mit zwei Standorten und zentraler Dienstplanung funktioniert vollständig", () => {
    const basisTarif = preisversion(V).tarife.find((t) => t.id === "basis");
    expect(standortuebergreifendErlaubt(basisTarif)).toBe(true);
    expect(passenderTarif(V, { aktiveMitarbeiter: 45, standorte: 2, planer: 1 }).tarif).toBe("basis");
    const m = { id: "b-2st", tarif: "basis", preisversion: V, personen: maArray(45), standorte: Array.from({ length: 8 }, (_, i) => ({ id: `s${i}` })) };
    expect(mandantGrenzpruefung(m, "2027-02-01").standorteUeberschritten).toBe(false);
    expect(mandantGrenzpruefung(m, "2027-02-01").schwellenUeberschritten).toBe(false);
  });

  it("17. Ein Mitarbeiter an mehreren Standorten zählt einmal (nie Namens-Merge)", () => {
    const z = mitarbeiterZaehlen({
      personen: [
        { id: "a1", natuerlichePersonId: "np-1", name: "Alex Muster", standortIds: ["s1", "s2"], beschaeftigungsart: "vollzeit", status: "aktiv", eintritt: "2025-01-01" },
        { id: "a2", natuerlichePersonId: "np-1", name: "Alex Muster", standortIds: ["s2"], beschaeftigungsart: "teilzeit", status: "aktiv", eintritt: "2025-01-01" },
        { id: "b1", name: "Sam Beispiel", standortId: "s1", status: "aktiv", eintritt: "2025-01-01" },
        { id: "b2", name: "Sam Beispiel", standortId: "s1", status: "aktiv", eintritt: "2025-01-01" },
      ],
    }, "2027-02-01");
    expect(z.aktiveGesamt).toBe(3);
    expect(z.deduplizierteMehrfachzuordnungen).toBe(1);
    expect(z.namensKollisionenNichtZusammengefuehrt).toBe(1);
  });

  it("18. Ein Mitarbeiter mit Planerrolle zählt einmal", () => {
    const z = mitarbeiterZaehlen({
      personen: [
        { id: "p1", natuerlichePersonId: "np-p1", rolle: "mitarbeiter", rollen: ["mitarbeiter", "planer"], status: "aktiv", eintritt: "2025-01-01" },
        { id: "p1-dup", natuerlichePersonId: "np-p1", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      ],
    }, "2027-02-01");
    expect(z.aktiveGesamt).toBe(1);
    expect(z.deduplizierteMehrfachzuordnungen).toBe(1);
  });

  it("19. Ausgeschiedene Mitarbeiter zählen nicht (inkl. Ausschlusskategorien)", () => {
    const z = mitarbeiterZaehlen({
      personen: [
        { id: "v1", status: "aktiv", beschaeftigungsart: "vollzeit", eintritt: "2025-01-01" },
        { id: "k1", status: "krank", eintritt: "2025-01-01" },
        { id: "u1", status: "urlaub", eintritt: "2025-01-01" },
        { id: "m1", status: "aktiv", beschaeftigungsart: "minijob", eintritt: "2025-01-01" },
        { id: "az1", status: "aktiv", beschaeftigungsart: "azubi", eintritt: "2025-01-01" },
        { id: "au1", status: "aktiv", beschaeftigungsart: "aushilfe", eintritt: "2025-01-01" },
        { id: "ex1", status: "ausgeschieden", eintritt: "2025-01-01" },
        { id: "ex2", status: "aktiv", eintritt: "2025-01-01", austritt: "2027-01-31" },
        { id: "ar1", status: "aktiv", archiviert: true, eintritt: "2025-01-01" },
        { id: "bw1", status: "bewerber" },
        { id: "te1", status: "aktiv", technischerTestzugang: true, verifiziert: true },
        { id: "ru1", status: "aktiv", zugangRuht: true, eintritt: "2025-01-01" },
      ],
    }, "2027-02-01");
    expect(z.aktiveGesamt).toBe(6);
    expect(z.ausgeschlossen).toEqual({ ausgeschieden: 2, archiviert: 1, bewerber: 1, testzugang: 1, ruhend: 1 });
  });

  it("20. Reaktivierungen werden korrekt berücksichtigt", () => {
    const z = mitarbeiterZaehlen({
      personen: [
        { id: "r1", status: "aktiv", archiviert: false, eintritt: "2024-01-01", archiviertAm: "2026-06-01", reaktiviertAm: "2027-01-15" },
      ],
    }, "2027-02-01");
    expect(z.aktiveGesamt).toBe(1);
    expect(z.antiUmgehungFlags).toEqual([]);
  });

  it("21. Kurzzeitige Archivierung setzt Schutzfrist nicht zurück", () => {
    const z = mitarbeiterZaehlen({
      personen: [
        { id: "u1", status: "aktiv", eintritt: "2025-01-01", archiviertAm: "2027-01-10", reaktiviertAm: "2027-01-18" },
      ],
    }, "2027-01-20");
    expect(z.aktiveGesamt).toBe(1);
    expect(z.antiUmgehungFlags).toHaveLength(1);
    expect(z.antiUmgehungFlags[0]).toMatchObject({ grund: "kurzzeit_archiv_reaktivierung", zaehltTrotzdem: true });
    const b1 = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 52, stichtag: "2027-01-10", antiUmgehungFlags: z.antiUmgehungFlags });
    const b2 = wachstumsschutzBewerten(b1.zustand, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 49, stichtag: "2027-01-11" });
    const b3 = wachstumsschutzBewerten(b2.zustand, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 52, stichtag: "2027-01-18", antiUmgehungFlags: z.antiUmgehungFlags });
    expect(b2.verbrauchtTage).toBe(1);
    expect(b3.verbrauchtTage).toBe(2);
    expect(b3.antiUmgehungAktiv).toBe(true);
  });

  it("22. Wachstumsschutz Tag 69 korrekt", () => {
    const tage = tageNach("2027-01-01", 69);
    let state = null;
    let res = null;
    for (const tag of tage) {
      res = wachstumsschutzBewerten(state, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 52, stichtag: tag });
      state = res.zustand;
    }
    expect(res.verbrauchtTage).toBe(69);
    expect(res.restTage).toBe(0);
    expect(res.hinweisArt).toBe("letzter_schutztag_69");
    expect(res.status).toBe("wachstumsschutz_aktiv");
    expect(res.sofortKlaerung).toBe(false);
    expect(state.ausgeloesteHinweise.map((h) => h.tagNr)).toEqual([1, 30, 55, 62, 68, 69]);
  });

  it("23. Wachstumsschutz Tag 70 korrekt", () => {
    const tage = tageNach("2027-01-01", 70);
    let state = null;
    let res = null;
    for (const tag of tage) {
      res = wachstumsschutzBewerten(state, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 52, stichtag: tag });
      state = res.zustand;
    }
    expect(res.verbrauchtTage).toBe(70);
    expect(res.restTage).toBe(0);
    expect(res.hinweisArt).toBe("tarifklaerung_70");
    expect(res.status).toBe("tarifklaerung_erforderlich");
    expect(res.sofortKlaerung).toBe(true);
    expect(res.autoUmstellung).toBe(false);
    expect(res.betriebEingeschraenkt).toBe(false);
    expect(wachstumsschutzAnzeige(res).verbote).toEqual(WACHSTUMSSCHUTZ_VERBOTE);
  });

  it("24. Keine rückwirkende Mitarbeiterabrechnung", async () => {
    expect(WACHSTUMSSCHUTZ_VERBOTE).toEqual({
      rueckwirkendeMaGebuehren: false,
      autoTarifumstellung: false,
      autoMitarbeiterLoeschung: false,
      planSperrung: false,
      zeiterfassungUnterbrechung: false,
      datenverlust: false,
    });
    const auto = automatischeHochstufungZumFolgemonat(
      { tarif: "basis", preisversion: V },
      { aktiveMitarbeiter: 60, standorte: 1 },
      "2027-02-15",
      { versionId: V },
    );
    expect(auto.automatischWirksam).toBe(false);
    expect(auto.klaerungErforderlich).toBe(true);
    const store = memStore();
    await store.setJSON(TARIFWECHSEL_ZUSTAND_KEY, {
      mandanten: {
        "raum-a::m-27": {
          mandantId: "m-27",
          bestand: "raum-a",
          tarif: "basis",
          preisversion: V,
          vorgemerkt: { zielTarif: "pro", wirksamAb: "2027-03-01", grund: "ma_grenze", version: V, kennzahlen: { aktiveMitarbeiter: 60, standorte: 1 } },
          historie: [],
        },
      },
      audit: [],
    });
    const stErg = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-03-01",
      systemLauf: true,
      bestandLesenFn: async () => null,
    });
    expect(stErg.angewendet).toHaveLength(0);
    expect(stErg.klaerungErforderlich).toHaveLength(1);
  });

  it("25. Pflegeeinrichtungen = 49 Euro", () => {
    expect(preisversion(V).pakete.pflegeeinrichtungen).toBe(49);
    expect(preisversion(V).pakete.pflege).toBe(49);
  });

  it("26. Ambulante Pflege = 49 Euro", () => {
    expect(preisversion(V).pakete.ambulante_pflege).toBe(49);
  });

  it("27. Enterprise mit zwei Professional-Paketen = 599 Euro", () => {
    const r = rechne({ tarif: "enterprise", planer: 6, standortPersonen: [100, 100], pakete: ["sicherheit", "industrie"] });
    expect(r.gesamt).toBe(599);
    expect(r.posten.filter((p) => p.art === "paket").every((p) => p.betrag === 0 && p.status === "inklusive")).toBe(true);
  });

  it("28. Enterprise mit Rettungsdienst als Inklusivpaket = 699 Euro", () => {
    const r = rechne({ tarif: "enterprise", planer: 6, standortPersonen: [100, 100], pakete: ["rettungsdienst"] });
    expect(r.gesamt).toBe(699);
    const p = r.posten.find((x) => x.id === "rettungsdienst");
    expect(p).toMatchObject({ status: "angerechnet", anrechnung: 99, betrag: 100 });
    expect(p.frei).toBeUndefined();
  });

  it("29. Corporate mit Rettungsdienst und Krankentransport als Inklusivpakete = 1.149 Euro", () => {
    const r = rechne({ tarif: "corporate", planer: 10, standortPersonen: [100, 100], pakete: ["rettungsdienst", "krankentransport"] });
    expect(r.gesamt).toBe(1149);
    expect(paketPosten(preisversion(V), ["rettungsdienst", "krankentransport"], { inklusive: 3 }).map((p) => [p.id, p.betrag]))
      .toEqual([["rettungsdienst", 100], ["krankentransport", 50]]);
  });

  it("30. Basis mit Intelligence Assist = 108 Euro", () => {
    expect(rechne({ tarif: "basis", planer: 1, standortPersonen: [10], intelligence: "assist" }).gesamt).toBe(108);
  });

  it("31. Basis mit Intelligence Advanced = 288 Euro", () => {
    expect(rechne({ tarif: "basis", planer: 1, standortPersonen: [10], intelligence: "advanced" }).gesamt).toBe(288);
  });

  it("32. Corporate ohne KI = 999 Euro", () => {
    expect(rechne({ tarif: "corporate", planer: 10, standortPersonen: [200] }).gesamt).toBe(999);
  });

  it("33. Keine zusätzlichen KI-Nutzergebühren", () => {
    const a = rechne({ tarif: "basis", planer: 1, standortPersonen: [10], intelligence: "assist" });
    const b = rechne({ tarif: "basis", planer: 2, standortPersonen: [50], intelligence: "assist" });
    expect(a.posten.find((p) => p.art === "intelligence").betrag).toBe(19);
    expect(b.posten.find((p) => p.art === "intelligence").betrag).toBe(19);
    expect(a.gesamt).toBe(b.gesamt);
  });

  it("34. Erschöpfte KI-Kontingente blockieren keine reguläre Dienstplanung", () => {
    const l = new Limits({
      jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10000,
      gesamtHartTagesCredits: 20000,
      tageslimitAnteil: 1,
      warnstufen: WARNSTUFEN_2027,
    });
    const r = l.reservieren({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 0, fingerprint: "k1", credits: 1000 });
    expect(r.ok).toBe(true);
    l.abschliessen(r.beleg, { verbraucht: true });
    expect(l.reservieren({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 0, fingerprint: "k2", credits: 1 }).ok).toBe(false);
    expect(l.reservieren({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 0, fingerprint: "k3", credits: 0 }).ok).toBe(true);
  });

  it("35. Keine automatische KI-Nachbuchung", () => {
    const m = {
      id: "m1",
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2027-03",
          zustimmung: { von: "Leitung", datum: "2027-02-20" },
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 2 }], // ohne Zustimmung!
        },
      },
    };
    const im = intelligenceImMonat(V, m, "2027-03");
    expect(im.nachbuchungen).toEqual([]);
    expect(im.creditsGesamt).toBe(500);
    expect(intelligenceBuchungFehler(m.preisgestaltung.intelligence, V)).toMatch(/Zustimmung/);
    /* apiBudget: null in 2027 -> fail-closed null bei intelligenceGrenzen! */
    expect(intelligenceGrenzen(V, m, "2027-03")).toBeNull();
  });

  it("36. Jahresrabatte centgenau korrekt", () => {
    expect(jahresVorauszahlungBerechnen(89, 10)).toMatchObject({ jahresNettoOhneRabatt: 1068, jahresNetto: 961.2, effektiverMonatsNetto: 80.1 });
    expect(jahresVorauszahlungBerechnen(249, 10)).toMatchObject({ jahresNettoOhneRabatt: 2988, jahresNetto: 2689.2, effektiverMonatsNetto: 224.1 });
    expect(jahresVorauszahlungBerechnen(599, 10)).toMatchObject({ jahresNettoOhneRabatt: 7188, jahresNetto: 6469.2, effektiverMonatsNetto: 539.1 });
    expect(jahresVorauszahlungBerechnen(999, 10)).toMatchObject({ jahresNettoOhneRabatt: 11988, jahresNetto: 10789.2, effektiverMonatsNetto: 899.1 });
  });

  it("37. Pilotkundenrabatte centgenau korrekt", () => {
    expect(pilotVertragsbeginn(V, "2027-01-01")).toBe("2027-03-02");
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [10], pilotrabatt: { seit: "2027-02-01", nummer: 1 }, stichtag: "2027-02-01" });
    expect(r.rabatt).toMatchObject({ art: "pilot", prozent: 20, basis: 89, betrag: 17.8 });
    expect(r.gesamt).toBe(71.2);
  });

  it("38. Keine unzulässige Rabattkombination", () => {
    const r = rechne({
      tarif: "basis",
      planer: 1,
      standortPersonen: [10],
      addons: ["branding"],
      support: "premium",
      intelligence: "assist",
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      einmalig: [{ art: "einrichtung", betrag: 199 }],
      zahlweise: "jahr",
      pilotrabatt: { seit: "2027-02-01", nummer: 2 },
      stichtag: "2027-02-01",
    });
    expect(r.rabatt.art).toBe("pilot");
    expect(r.rabatt.prozent).toBe(20);
    expect(r.rabatt.basis).toBe(89 + 49 + 149);
    expect(rabattfaehig(preisversion(V), "addon")).toBe(true);
    expect(rabattfaehig(preisversion(V), "support")).toBe(true);
    for (const art of ["intelligence", "creditZusatzpaket", "creditNachbuchung", "einrichtung", "migration", "services"]) {
      expect(rabattfaehig(preisversion(V), art), art).toBe(false);
    }
  });

  it("39. Individueller Vertragspreis überschreibt Listenpreis", () => {
    const r = effektiverPreisAufloesen({
      versionId: V,
      kundenOverride: { festpreis: 777 },
      eingabe: { tarif: "corporate", planer: 10, standortPersonen: [400] },
    });
    expect(r.quelle).toBe("kunden_override");
    expect(r.gesamt).toBe(777);
    expect(r.zwischensumme).toBe(999);
    const mitFest = rechne({
      tarif: "corporate",
      planer: 10,
      standortPersonen: [400],
      intelligence: "assist",
      einmalig: [{ art: "einrichtung", betrag: 199 }],
      override: { festpreis: 777 },
    });
    expect(mitFest.festpreisAngewendet).toBe(true);
    expect(mitFest.festbetrag).toBe(19 + 199);
    expect(mitFest.gesamt).toBe(777 + 19 + 199);
  });

  it("40. Spätere Listenpreisänderung verändert Altvertrag nicht", () => {
    const alt = { preisversion: PREISVERSION_1219 };
    expect(preisversionFuer(alt, "2027-05")).toBe(PREISVERSION_1219);
    expect(preisRechnen(preisversionFuer(alt, "2027-05"), { tarif: "basis", planer: 1, standortPersonen: [20] }).gesamt).toBe(79);
  });

  it("41. Historische Rechnungen bleiben unverändert", () => {
    const altRechnung = { nummer: "RE-2026-0001", gesamt: 79 };
    const r = effektiverPreisAufloesen({
      versionId: V,
      rechnungsStand: altRechnung,
      kundenOverride: { festpreis: 999 },
      eingabe: { tarif: "basis", planer: 1, standortPersonen: [20] },
    });
    expect(r.unveraenderlich).toBe(true);
    expect(r.gesamt).toBe(79);
  });

  it("42. Individuell kostenlose Zusatzleistungen funktionieren", () => {
    const r = rechne({
      tarif: "basis",
      planer: 3,
      standortPersonen: [15, 15],
      override: { kostenloseLeistungen: ["standort", "planer"] },
    });
    expect(r.gesamt).toBe(89);
    const frei = rechne({ tarif: "basis", planer: 1, standortPersonen: [10], override: { kostenlosesKonto: true } });
    expect(frei.gesamt).toBe(0);
  });

  it("43. Individuelle Mitarbeitergrenzen funktionieren", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [10], override: { maxMitarbeiter: 100 } });
    expect(r.effektiveMaxMitarbeiter).toBe(100);
    expect(wachstumsschutzGrenzen(V, "basis", { maxMitarbeiter: 100 })).toMatchObject({ regulaerMax: 100, toleranzMax: 110 });
  });

  it("44. Individuelle Wachstumsschutzverlängerung funktioniert", () => {
    const g = wachstumsschutzGrenzen(V, "basis", { verlaengerungTage: 31, kulanzBis: "2027-06-30" });
    expect(g.schutzTage).toBe(100);
    const b = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 56, stichtag: "2027-03-01", override: { kulanzBis: "2027-06-30" } });
    expect(b.status).toBe("kulanz_override");
    expect(b.sofortKlaerung).toBe(false);
  });

  it("45. Individuelle Standortgrenzen funktionieren", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [10, 10, 10], override: { standorteInklusive: 3 } });
    expect(r.gesamt).toBe(89);
  });

  it("46. Individuelle KI-Kontingente funktionieren", () => {
    const r = rechne({
      tarif: "basis",
      planer: 1,
      standortPersonen: [10],
      intelligence: "assist",
      override: { kiKontingent: 4000, kostenfreieKiEinheiten: 250 },
    });
    expect(r.posten.find((p) => p.art === "intelligence").credits).toBe(4000);
    expect(r.posten.find((p) => p.id === "kostenfreie_ki_einheiten")).toMatchObject({ credits: 250, betrag: 0 });
  });

  it("47. Preisversion mit zukünftigem Gültigkeitsdatum", async () => {
    const store = memStore();
    const entw = await preisversionEntwurfErstellen(store, {
      id: "2027-04-01",
      daten: preisversion(V),
      gueltigAb: "2027-04-01",
      aenderungsgrund: "Synthetischer Test",
      sitzung: BETREIBER,
      jetzt: "2027-01-10T10:00:00Z",
    });
    expect(entw.ok).toBe(true);
    expect((await preisversionStatusSetzen(store, { versionId: "2027-04-01", zielStatus: "in_pruefung", sitzung: BETREIBER })).ok).toBe(true);
    expect((await preisversionStatusSetzen(store, { versionId: "2027-04-01", zielStatus: "freigegeben", sitzung: BETREIBER })).ok).toBe(true);
    expect((await preisversionVeroeffentlichen(store, { versionId: "2027-04-01", sitzung: BETREIBER, jetzt: "2027-01-10T10:05:00Z", faktorPruefFn: faktorVerweigert })).ok).toBe(false);
    const pub = await preisversionVeroeffentlichen(store, { versionId: "2027-04-01", sitzung: BETREIBER, jetzt: "2027-01-10T10:05:00Z", faktorPruefFn: faktorOk });
    expect(pub.ok).toBe(true);
    expect(pub.status).toBe("geplant");
    expect((await oeffentlichenSnapshotLesen(store)).quelle).toBe("statisch_2027");
    /* Vor Fälligkeit: 409 NOCH_NICHT_FAELLIG */
    const zuFrueh = await preisversionVeroeffentlichen(store, { versionId: "2027-04-01", sitzung: BETREIBER, jetzt: "2027-03-31T23:59:00Z", faktorPruefFn: faktorOk });
    expect(zuFrueh).toMatchObject({ ok: false, status: 409, code: "NOCH_NICHT_FAELLIG" });
    /* Ab Gültigkeitsdatum: geplant -> aktiv */
    const aktiv = await preisversionVeroeffentlichen(store, { versionId: "2027-04-01", sitzung: BETREIBER, jetzt: "2027-04-01T00:00:00Z", faktorPruefFn: faktorOk });
    expect(aktiv).toMatchObject({ ok: true, status: "aktiv" });
    expect((await oeffentlichenSnapshotLesen(store)).quelle).toBe("public");
  });

  it("48. Angebotsübernahme ohne Preisabweichung", () => {
    const ang = angebotRechnen({ preisversion: V, tarif: "enterprise", planer: 6, standortPersonen: [100, 100], pakete: ["rettungsdienst"] });
    expect(ang.ok).toBe(true);
    const direkt = rechne({ tarif: "enterprise", planer: 6, standortPersonen: [100, 100], pakete: ["rettungsdienst"] });
    expect(ang.berechnung.gesamtNetto).toBe(direkt.gesamt);
    expect(direkt.gesamt).toBe(699);
  });

  it("49. Rechnungs- und Angebotsberechnung stimmen überein", () => {
    const eingabe = { tarif: "corporate", planer: 10, standortPersonen: [80, 80, 80], pakete: ["rettungsdienst", "krankentransport"], zahlweise: "jahr" };
    const r1 = rechne(eingabe);
    const r2 = angebotRechnen({ preisversion: V, ...eingabe });
    expect(r2.ok).toBe(true);
    expect(r2.berechnung.gesamtNetto).toBe(r1.gesamt);
  });

  it("50. Website-Ableitung und Betreiber-Snapshot zeigen denselben veröffentlichten Listenpreis (Live-Website Cutover in P27-3)", async () => {
    const w = websitePreise(V);
    const snap = oeffentlichenSnapshotErstellen(preisversion(V));
    expect(w.tarife.liste.map((t) => [t.id, t.grund])).toEqual(snap.tarife.map((t) => [t.id, t.grund]));
    const store = memStore();
    await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, snap);
    expect((await oeffentlichenSnapshotLesen(store)).snapshot.tarife).toEqual(snap.tarife);
    const ausw = await auswirkungsUebersicht(store, V, { mandanten: [{ tarif: "basis", sondervertrag: true }] });
    expect(ausw.unveraenderteSondervertraege).toBe(1);
    expect(ausw.hinweis).toMatch(/Keine automatische Änderung/);
  });

  it("51. Unveröffentlichte Preisentwürfe bleiben vertraulich", async () => {
    const store = memStore();
    await preisversionEntwurfErstellen(store, {
      id: "entwurf-geheim",
      daten: preisversion(V),
      gueltigAb: "2027-06-01",
      aenderungsgrund: "Intern",
      sitzung: BETREIBER,
    });
    expect((await preisverwaltungEntwuerfeLesen(store, { sitzung: LEITUNG_A })).status).toBe(403);
    expect((await preisverwaltungEntwuerfeLesen(store, { sitzung: MITARBEITER })).status).toBe(403);
    expect((await preisverwaltungEntwuerfeLesen(store, { sitzung: null })).status).toBe(403);
    expect((await preisverwaltungEntwuerfeLesen(store, { sitzung: BETREIBER })).entwuerfe).toHaveLength(1);
  });

  it("52. Kunden sehen keine fremden Sonderverträge", async () => {
    const store = memStore();
    await kundenOverrideSpeichern(store, { raum: "raum-a", mandantId: "m-a", override: { festpreis: 555 }, sitzung: BETREIBER, faktorPruefFn: faktorOk });
    expect((await kundenOverrideLesen(store, { raum: "raum-a", mandantId: "m-a", sitzung: LEITUNG_A })).ok).toBe(true);
    expect((await kundenOverrideLesen(store, { raum: "raum-a", mandantId: "m-a", sitzung: LEITUNG_B })).status).toBe(403);
    expect((await kundenOverrideLesen(store, { raum: "raum-a", mandantId: "m-a", sitzung: MITARBEITER })).status).toBe(403);
  });

  it("53. Unberechtigte Rollen können keine Preise ändern", async () => {
    const store = memStore();
    expect((await preisversionEntwurfErstellen(store, { id: "x", daten: {}, gueltigAb: "2027-06-01", aenderungsgrund: "x", sitzung: LEITUNG_A })).status).toBe(403);
    expect((await preisversionStatusSetzen(store, { versionId: "x", zielStatus: "freigegeben", sitzung: LEITUNG_A })).status).toBe(403);
    expect((await preisversionVeroeffentlichen(store, { versionId: "x", sitzung: LEITUNG_A })).status).toBe(403);
    expect((await kundenOverrideSpeichern(store, { raum: "raum-a", mandantId: "m-a", override: { festpreis: 1 }, sitzung: LEITUNG_A })).status).toBe(403);
    /* Auch ein Betreiber ohne frischen 2. Faktor wird auf kundenOverrideSpeichern abgewiesen! */
    expect((await kundenOverrideSpeichern(store, { raum: "raum-a", mandantId: "m-a", override: { festpreis: 1 }, sitzung: BETREIBER, faktorPruefFn: faktorVerweigert })).ok).toBe(false);
    /* Ohne faktorPruefFn/Code schlägt betreiberFaktorFrisch fail-closed (wenn Pflicht/Faktor fehlt) oder erzwingt Prüfung. */
    expect(() => preisverwaltungVertragKey("a:b", "m-1")).toThrow();
    expect(() => preisverwaltungVertragKey("a..b", "m-1")).toThrow();
    expect(preisverwaltungVertragKey("a_b", "m-1")).toBe("preisverwaltung:vertraege:a_b:m-1");
  });

  it("54. Öffentliche Buchungssperren bleiben geschlossen", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(oeffentlichenSnapshotErstellen(preisversion(V)).buchungAktiv).toBe(false);
    const w = websitePreise(V);
    expect(w.pakete.liste.find((p) => p.id === "luftrettung").stufe).toBe("geplant");
    expect(w.pakete.liste.find((p) => p.id === "veranstaltung").stufe).toBe("geplant");
  });

  it("55. Sämtliche bestehenden Rechts- und Kommerzsperren bleiben wirksam", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(overrideDarfSicherheitUmgehen).toBe(false);
    expect(kundenOverrideValidieren({ sperreGesetz: false }).ok).toBe(false);
    expect(preisversion(V).support.find((s) => s.id === "priority").aktiv).toBe(false);
    expect(preisversion(V).intelligence.every((t) => t.apiBudget === null)).toBe(true);
  });

  it("56. Keine alten öffentlichen Standardpreise 79/199/379 mehr in der 2027-Preisansicht", () => {
    const w = websitePreise(V);
    expect(w.tarife.liste.map((t) => t.grund)).toEqual([89, 249, 599, 999]);
    expect(w.tarife.liste.map((t) => t.grund)).not.toContain(79);
    expect(w.tarife.liste.map((t) => t.grund)).not.toContain(379);
  });

  it("57. Kein öffentliches Angebot für erweiterten API-Zugang", () => {
    expect(JSON.stringify(websitePreise(V))).not.toMatch(/erweiterter_api_zugang/i);
  });

  it("58. Keine öffentliche individuelle Schnittstellenentwicklung", () => {
    expect(JSON.stringify(websitePreise(V))).not.toMatch(/individuelle_schnittstellenentwicklung|individuelle_schnittstellenbetreuung/i);
  });

  it("59. Keine öffentlich angebotenen Mitarbeiter-Zusatzpakete oder KI-Nutzerlizenzen", () => {
    expect(JSON.stringify(websitePreise(V))).not.toMatch(/kostenpflichtige_mitarbeiterpakete|kostenpflichtige_ki_nutzer/i);
  });

  it("60. Sämtliche öffentlichen Preisangaben stimmen mit der freigegebenen zentralen Preisversion überein (0 Leaks)", () => {
    const w = websitePreise(V);
    const json = JSON.stringify(w);
    expect(json).not.toMatch(/apiBudget|"gilt"|hoechstKunden|staffeln|bisMitarbeiter|kostenloseTage/i);
    expect(w.individual).toEqual({
      id: "individual",
      name: "Individual",
      grund: 1299,
      abPreis: true,
      aufAnfrage: true,
      text: "ab 1.299 €/Mon., Preis auf Anfrage",
    });
    expect(w.intelligence.liste.map((t) => [t.id, t.preis, t.einheiten])).toEqual([
      ["assist", 19, 500],
      ["smart", 49, 2000],
      ["intel_pro", 99, 5000],
      ["advanced", 199, 12000],
      ["intel_enterprise", 399, null],
    ]);
    expect(w.intelligenceWarnstufen).toEqual([75, 90, 100]);
  });
});

describe("P27-1 Sicherheit: individual-staffeln.mjs (nur synthetische Platzhalter!)", () => {
  const SYNTH = [
    { bisMitarbeiter: 600, monatsNettoEuro: 1234 },
    { bisMitarbeiter: 800, monatsNettoEuro: 2345 },
    { bisMitarbeiter: null, monatsNettoEuro: null },
  ];

  it("Default [] fail-closed, Store-Vorrang vor Env, 403 Nicht-Betreiber, 2FA-Pflicht", async () => {
    const store = memStore();
    expect((await individualStaffelnLaden({ store, env: {}, sitzung: LEITUNG_A })).status).toBe(403);
    expect((await individualStaffelnLaden({ store, env: {}, sitzung: null })).status).toBe(403);
    const fb = await individualStaffelnLaden({ store, env: {}, sitzung: BETREIBER });
    expect(fb).toMatchObject({ ok: true, quelle: "fallback", staffeln: [], anzeige: INDIVIDUAL_FALLBACK_ANZEIGE });
    expect(individualStaffelEmpfehlen(fb.staffeln, 600)).toMatchObject({ gefunden: false, aufAnfrage: true, hinweis: INDIVIDUAL_FALLBACK_ANZEIGE.text });

    const dir = mkdtempSync(join(tmpdir(), "centric-staffel-"));
    try {
      const datei = join(dir, "staffeln.json");
      writeFileSync(datei, JSON.stringify(SYNTH), "utf8");
      chmodSync(datei, 0o600);
      const ausEnv = await individualStaffelnLaden({ store, env: { [INDIVIDUAL_STAFFELN_ENV]: datei, NODE_ENV: "production" }, sitzung: BETREIBER });
      expect(ausEnv.quelle).toBe("env");
      expect(individualStaffelEmpfehlen(ausEnv.staffeln, 590)).toMatchObject({ gefunden: true, monatsNettoEuro: 1234 });
      expect(individualStaffelEmpfehlen(ausEnv.staffeln, 900)).toMatchObject({ gefunden: false, aufAnfrage: true });

      /* Store schlägt Env! */
      expect((await individualStaffelnSpeichern({ store, staffeln: SYNTH, sitzung: BETREIBER, faktorPruefFn: faktorVerweigert })).ok).toBe(false);
      expect((await individualStaffelnSpeichern({ store, staffeln: [{ bisMitarbeiter: 600, monatsNettoEuro: 1111 }], sitzung: BETREIBER, faktorPruefFn: faktorOk })).ok).toBe(true);
      const ausStore = await individualStaffelnLaden({ store, env: { [INDIVIDUAL_STAFFELN_ENV]: datei }, sitzung: BETREIBER });
      expect(ausStore.quelle).toBe("store");
      expect(ausStore.staffeln[0].monatsNettoEuro).toBe(1111);
      expect(await store.get(INDIVIDUAL_STAFFELN_KEY)).toBeTruthy();

      /* Symlink, offene Rechte in Prod & > 16 KiB ablehnen (fail-closed) */
      const leerStore = memStore();
      const sym = join(dir, "link.json");
      symlinkSync(datei, sym);
      expect((await individualStaffelnLaden({ store: leerStore, env: { [INDIVIDUAL_STAFFELN_ENV]: sym }, sitzung: BETREIBER })).quelle).toBe("fallback");
      chmodSync(datei, 0o644);
      expect((await individualStaffelnLaden({ store: leerStore, env: { [INDIVIDUAL_STAFFELN_ENV]: datei, NODE_ENV: "production" }, sitzung: BETREIBER })).quelle).toBe("fallback");
      const gross = join(dir, "gross.json");
      writeFileSync(gross, " ".repeat(17 * 1024), "utf8");
      chmodSync(gross, 0o600);
      expect((await individualStaffelnLaden({ store: leerStore, env: { [INDIVIDUAL_STAFFELN_ENV]: gross }, sitzung: BETREIBER })).quelle).toBe("fallback");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("Schema-Guard lehnt Prototyp-Schlüssel, unsortierte Bänder & null nicht am Ende ab", () => {
    expect(individualStaffelnValidieren(JSON.parse('[{"bisMitarbeiter":600,"monatsNettoEuro":1234,"__proto__":{}}]')).ok).toBe(false);
    expect(individualStaffelnValidieren([{ bisMitarbeiter: 800, monatsNettoEuro: 1000 }, { bisMitarbeiter: 600, monatsNettoEuro: 900 }]).ok).toBe(false);
    expect(individualStaffelnValidieren([{ bisMitarbeiter: null, monatsNettoEuro: null }, { bisMitarbeiter: 900, monatsNettoEuro: 1000 }]).ok).toBe(false);
  });

  it("Import-Ban: individual-staffeln.mjs nirgends in src/, website/ oder werkzeug/website-preise.mjs", () => {
    const checkFiles = [];
    const walk = (d) => {
      if (!existsSync(d)) return;
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.name === "node_modules") continue;
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(m?js|jsx|ts|tsx|py|html)$/.test(e.name)) checkFiles.push(p);
      }
    };
    walk(join(WURZEL, "src"));
    walk(join(WURZEL, "website"));
    checkFiles.push(join(WURZEL, "werkzeug/website-preise.mjs"));
    const treffer = checkFiles.filter((p) => readFileSync(p, "utf8").includes("individual-staffeln"));
    expect(treffer).toEqual([]);
  });
});

describe("P27-1 Intelligence 2027, Migration § 32 & Preisverwaltung-Integrität", () => {
  it("WARNSTUFEN_2027, TARIFE_2027, NACHBUCHUNGEN_2027, Marge fail-closed & Gateway tageslimitAnteil/rueckbuchung", async () => {
    expect(WARNSTUFEN).toEqual([70, 90, 100]);
    expect(WARNSTUFEN_2027).toEqual([75, 90, 100]);
    expect(warnstufe(0.74, WARNSTUFEN_2027)).toBe(0);
    expect(warnstufe(0.75, WARNSTUFEN_2027)).toBe(75);
    expect(Object.keys(TARIFE)).toEqual(["intelligence", "plus", "max"]);
    expect(Object.keys(TARIFE_2027)).toEqual(["assist", "smart", "intel_pro", "advanced", "intel_enterprise"]);
    expect(NACHBUCHUNGEN_2027).toHaveLength(5);
    expect(VERBRAUCH_KALKULATION_2027.ki_dienstplanentwurf).toEqual({ min: 50, max: 150 });
    expect(intelligenceMargeKalkulieren({ einheiten: 500, preisNettoEuro: 19 })).toMatchObject({ ok: false, grund: "kostendaten_fehlen" });
    expect(intelligenceMargeKalkulieren({ einheiten: 500, preisNettoEuro: 19, modellKostenJe1000Cent: 500 }).ok).toBe(true);

    /* Assist 500 E mit tageslimitAnteil: 1 erlaubt 150-E-Entwurf. */
    const lAssist = new Limits({
      jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
      tarifFuer: () => null,
      grenzenFuer: () => ({ credits: 500, budgetMikroEuro: 5_000_000 }),
      gesamtTagesCredits: 10000,
      gesamtHartTagesCredits: 20000,
      tageslimitAnteil: 1,
      warnstufen: WARNSTUFEN_2027,
    });
    expect(lAssist.reservieren({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 100, fingerprint: "d1", credits: 150 }).ok).toBe(true);

    /* Opt-in rueckbuchungBeiTechnischemFehler: nur Credits der fehlgeschlagenen Stufe erstattet, API-Kosten bleiben gebucht! */
    const auditEvents = [];
    const limitsRueck = testLimits({
      jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 100000,
      gesamtHartTagesCredits: 200000,
      tageslimitAnteil: 1,
    });
    const gw = erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter: erzeugeAttrappe({ modus: "skript", skript: () => { throw new AnbieterFehler("nicht_verfuegbar", "boom"); } }),
      ladeBestand: () => gwBestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits: limitsRueck,
      audit: erzeugeAudit({ senke: (e) => auditEvents.push(e), jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0) }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F2"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      kostenMaxJeStufe: () => 500_000,
      rueckbuchungBeiTechnischemFehler: true,
    });
    const erg = await gw.ausfuehren(gwS.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
    expect(erg.status).toBe("rueckfall");
    expect(limitsRueck.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(limitsRueck.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(500_000);
    expect(auditEvents.find((e) => e.art === "ki.ende")).toMatchObject({ credits: 0, creditsErstattet: 1 });

    /* § 4 B7-Fix: zu_gross nach Generierung wird dem Kunden vollständig erstattet (0 Credits); interne Providerkosten bleiben gebucht! */
    const limitsGross = testLimits({
      jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 100000,
      gesamtHartTagesCredits: 200000,
      tageslimitAnteil: 1,
    });
    const gwGross = erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter: erzeugeAttrappe({ modus: "skript", skript: () => { throw new AnbieterFehler("zu_gross", "oversize"); } }),
      ladeBestand: () => gwBestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits: limitsGross,
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0) }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F2"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      kostenMaxJeStufe: () => 500_000,
    });
    await gwGross.ausfuehren(gwS.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
    expect(limitsGross.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(limitsGross.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(500_000);

    /* § 4 B7-Fix mehrstufig: Stufe 1 KI_PRUEFER + Stufe 2 nicht_verfuegbar -> 0 Kundencredits, 1_000_000 µ€ interne Providerkosten bleiben gebucht! */
    const limitsMulti = testLimits({
      jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0),
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 100000,
      gesamtHartTagesCredits: 200000,
      tageslimitAnteil: 1,
    });
    const gwMulti = erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter: erzeugeAttrappe({
        modus: "skript",
        skript: (nr) => {
          if (nr === 1) return { ausgabe: { text: "Es fehlen 99 Personen." }, nutzung: { eingabeToken: 10, ausgabeToken: 10 } };
          throw new AnbieterFehler("nicht_verfuegbar", "stage2-fail");
        },
      }),
      ladeBestand: () => gwBestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits: limitsMulti,
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => Date.UTC(2027, 2, 10, 10, 0, 0) }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F2"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      kostenMaxJeStufe: () => 500_000,
      rueckbuchungBeiTechnischemFehler: true,
    });
    await gwMulti.ausfuehren(gwS.leitung, { funktion: "F2", eingabe: { zeitraum: ZR }, creditsFreigabe: 8 });
    expect(limitsMulti.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(limitsMulti.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(1_000_000);
  });

  it("Snapshot-Fallback & Hash-Kette; § 32 Trockenlauf schützt Basis mit 100 MA", async () => {
    const store = memStore();
    const fb = oeffentlichenSnapshotErstellen(preisversion(V));
    await store.setJSON(PREISVERWALTUNG_SNAPSHOT_FALLBACK_KEY, fb);
    await store.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, { tarife: [{ grund: 0 }] });
    expect((await oeffentlichenSnapshotLesen(store)).quelle).toBe("fallback");

    await preisversionEntwurfErstellen(store, { id: "v-hash-1", daten: preisversion(V), gueltigAb: "2027-05-01", aenderungsgrund: "Test", sitzung: BETREIBER });
    const hist = await store.get(PREISVERWALTUNG_HISTORIE_KEY);
    expect(preisverwaltungHistoriePruefen(hist).ok).toBe(true);
    hist[0].ereignis = "manipuliert";
    expect(preisverwaltungHistoriePruefen(hist).ok).toBe(false);

    const bestandAlt = {
      mandanten: [
        { id: "m-basis-100", tarif: "basis", preisversion: PREISVERSION_1219, personen: maArray(100) },
        { id: "m-ohne-ver", tarif: "basis", personen: maArray(10) },
      ],
      rechnungen: [{ nummer: "RE-1", gesamt: 79 }],
    };
    const vorHash = sha256(bestandAlt);
    const lauf1 = migrationTrockenlauf(bestandAlt, { heute: "2027-01-01" });
    const lauf2 = migrationTrockenlauf(bestandAlt, { heute: "2027-01-01" });
    expect(sha256(bestandAlt)).toBe(vorHash);
    expect(lauf1).toEqual(lauf2);
    expect(lauf1.aenderungen).toEqual([]);
    expect(lauf1.fehlendeVersionMarkiert.map((x) => x.mandantId)).toEqual(["m-ohne-ver"]);
    expect(lauf1.rechtsverlustRisiken[0]).toMatchObject({
      mandantId: "m-basis-100",
      alteGrenze: 100,
      neueGrenze: 50,
      bestandsschutzErforderlich: true,
      rechteVerloren: false,
      empfohlenerOverride: { maxMitarbeiter: 100 },
    });
  });

  it("PREISVERSION_ZUSTAENDE enthält alle 7 Zustände", () => {
    expect(PREISVERSION_ZUSTAENDE).toEqual(["entwurf", "in_pruefung", "freigegeben", "geplant", "aktiv", "abgeloest", "archiviert"]);
  });

  it("Review-Nachbesserung: exakte Halb-Cent-Rundung, Betriebsleiter rabattfähig, stufen.paketkosten angerechnet, corporate-Leistungen", () => {
    expect(zuCent(1.005)).toBe(101);
    expect(zuCent(35.855)).toBe(3586);
    expect(zuCent(-35.855)).toBe(-3586);
    expect(zuCent(2.675)).toBe(268);
    expect(rabattfaehig(preisversion(V), "betriebsleiter")).toBe(true);
    const rBL = rechne({ tarif: "basis", planer: 1, betriebsleiter: 2, standortPersonen: [10], zahlweise: "jahr" });
    expect(rBL.rabatt.basis).toBe(89 + 39);
    const pk = paketkosten(["klinik"], 2, BRANCHENMODULE, PAKET_FREIGABEN, false, () => true, V);
    expect(pk.summe).toBe(50);
    expect(pk.zahlend.map((p) => [p.id, p.restbetrag])).toEqual([["klinik", 50]]);
    expect(websitePreise(V).leistungen.corporate.length).toBeGreaterThan(0);
  });

  it("Review-Nachbesserung: Audit-Kette fail-closed, kundenOverrideValidieren Schema, E-Mail-Konflikt, Wachstumsschutz NaN", async () => {
    /* Korrupte Audit-Kette darf weder in preisverwaltung noch in individual-staffeln still resettet werden! */
    const sCorrupt = memStore();
    await sCorrupt.setJSON(PREISVERWALTUNG_HISTORIE_KEY, [{ nr: 1, hash: "kaputt", vorher: "falsch" }]);
    await expect(preisversionEntwurfErstellen(sCorrupt, { id: "v-fail", daten: preisversion(V), gueltigAb: "2027-06-01", aenderungsgrund: "t", sitzung: BETREIBER })).rejects.toThrow(/Audit-Kette/);

    const sStaffelCorrupt = memStore();
    await sStaffelCorrupt.setJSON(INDIVIDUAL_STAFFELN_AUDIT_KEY, [{ hash: "kaputt", vorher: "falsch" }]);
    const stRes = await individualStaffelnSpeichern({ store: sStaffelCorrupt, staffeln: [{ bisMitarbeiter: 600, monatsNettoEuro: 1234 }], sitzung: BETREIBER, faktorPruefFn: faktorOk });
    expect(stRes).toMatchObject({ ok: false, status: 500, code: "AUDIT_FEHLER" });
    expect(await sStaffelCorrupt.get(INDIVIDUAL_STAFFELN_KEY)).toBeNull();

    /* kundenOverrideValidieren */
    expect(kundenOverrideValidieren({ begruendung: "<script>x</script>" }).ok).toBe(false);
    expect(kundenOverrideValidieren({ kostenloseLeistungen: ["ok", "bad\u0000"] }).ok).toBe(false);
    expect(kundenOverrideValidieren({ stundensaetze: { beratung: -1 } }).ok).toBe(false);
    expect(kundenOverrideValidieren({ einmaligeLeistungen: [{ text: "Setup", betrag: 100, fremd: true }] }).ok).toBe(false);
    expect(kundenOverrideValidieren({ funktionsumfang: { sperreGesetz: false } }).ok).toBe(false);
    expect(kundenOverrideValidieren({ funktionsumfang: { qualifikationsmanagement: true }, begruendung: "Vertrag 2027" }).ok).toBe(true);

    /* Verschiedene explizite natuerlichePersonId mit geteilter E-Mail NICHT zusammenführen! */
    const mz = mitarbeiterZaehlen({
      personen: [
        { id: "x1", natuerlichePersonId: "np-a", email: "shared@example.invalid", status: "aktiv", eintritt: "2025-01-01" },
        { id: "x2", natuerlichePersonId: "np-b", email: "shared@example.invalid", status: "aktiv", eintritt: "2025-01-01" },
      ],
    }, "2027-02-01");
    expect(mz.aktiveGesamt).toBe(2);

    /* Wachstumsschutz: NaN fail-closed, >toleranzMax zählt Tag, Anzeige beachtet Override schutzTage */
    expect(() => wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: Number.NaN, stichtag: "2027-02-01" })).toThrow(/Ungültige Mitarbeiterzahl/);
    const over = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 56, stichtag: "2027-02-01" });
    expect(over.verbrauchtTage).toBe(1);
    expect(over.zustand.ueberschreitungsTage).toEqual(["2027-02-01"]);
    const custom = wachstumsschutzBewerten(null, { versionId: V, tarifId: "basis", aktiveMitarbeiter: 52, stichtag: "2027-02-01", override: { verlaengerungTage: 31 } });
    expect(wachstumsschutzAnzeige(custom).schutzTage).toBe(100);
    /* auswirkungsUebersicht vergleicht explizit PREISVERSION_1219 als aktiven Bestand gegen PREISVERSION_2027 */
    const sAusw = memStore();
    await sAusw.setJSON("preisverwaltung:aktiv", { versionId: PREISVERSION_1219, geplant: [] });
    const ausw = await auswirkungsUebersicht(sAusw, V, { mandanten: [] });
    expect(ausw.vergleiche.some((v) => v.produkt === "tarif:basis" && v.alt === 79 && v.neu === 89)).toBe(true);
    expect(ausw.vergleiche.some((v) => v.produkt === "zusatzPlaner" && v.alt === 25 && v.neu === 29)).toBe(true);
    expect(ausw.vergleiche.some((v) => v.produkt === "paket:ambulante_pflege" && v.alt === null && v.neu === 49)).toBe(true);
    /* Fail-closed: fehlerhafte/unbekannte oder bare-string aktivInfo wirft explizit */
    const sBadStr = memStore();
    await sBadStr.setJSON("preisverwaltung:aktiv", PREISVERSION_1219);
    await expect(auswirkungsUebersicht(sBadStr, V, { mandanten: [] })).rejects.toThrow(/Ungültige aktive Preisversion/);
    const sBadArr = memStore();
    await sBadArr.setJSON("preisverwaltung:aktiv", [PREISVERSION_1219]);
    await expect(auswirkungsUebersicht(sBadArr, V, { mandanten: [] })).rejects.toThrow(/Ungültige aktive Preisversion/);
    const sBadVer = memStore();
    await sBadVer.setJSON("preisverwaltung:aktiv", { versionId: "2099-01-01", geplant: [] });
    await expect(auswirkungsUebersicht(sBadVer, V, { mandanten: [] })).rejects.toThrow(/Unbekannte aktive Preisversion/);
  });

  it("P27-3 Live-Website-Dateien (preise.json & tarife-vorschau.json) erfüllen #50, #56–#60 & Alias-Regel ohne Leaks", () => {
    const pjRoh = readFileSync(join(WURZEL, "website", "preise.json"), "utf8");
    const tvRoh = readFileSync(join(WURZEL, "website", "tarife-vorschau.json"), "utf8");
    const pj = JSON.parse(pjRoh);
    const tv = JSON.parse(tvRoh);
    expect(pj.version).toBe("2026-12-24");
    expect(pj.tarife.liste.map((t) => t.grund)).toEqual([89, 249, 599, 999]);
    expect(pj.individual).toMatchObject({ grund: 1299, abPreis: true, aufAnfrage: true });
    expect(tv.preisversion).toBe("2026-12-24");
    expect(tv.buchungAktiv).toBe(false);
    expect(tv.tarife.map((t) => t.grund)).toEqual([89, 249, 599, 999]);
    expect(pjRoh).not.toMatch(/apiBudget|apiBudgetErhoehung|"gilt"|hoechstKunden|staffeln|individualStaffeln|bisMitarbeiter|kostenloseTage/i);
    expect(pjRoh + tvRoh).not.toMatch(/erweiterter[_ ]API[- ]Zugang|individuelle[_ ]Schnittstellen(?:entwicklung|betreuung)|kostenpflichtige[_ ]Mitarbeiterpakete|kostenpflichtige[_ ]KI[- ]Nutzer/i);
    /* Alias-Fix: pflege/pflegeeinrichtungen & klinik/krankenhaus bleiben Z5 buchbar; ambulante_pflege ist per BE-12 Z3 (alsPreis: false), luftrettung bleibt Z1 geplant! */
    for (const id of ["sicherheit", "pflege", "pflegeeinrichtungen", "klinik", "krankenhaus", "industrie"]) {
      expect(pj.pakete.liste.find((p) => p.id === id)?.stufe, id).toBe("buchbar");
    }
    expect(pj.pakete.liste.find((p) => p.id === "ambulante_pflege")).toMatchObject({ stufe: "buchbar", alsPreis: true });
    // Z04 (2026-12-27): zurückgestellte Z1-Branchenpakete (z. B. luftrettung) nicht in öffentlicher website/preise.json
    expect(pj.pakete.liste.find((p) => p.id === "luftrettung")).toBeUndefined();
  });
});
