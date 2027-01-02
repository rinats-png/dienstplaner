/* ==========================================================================
   SURGE W10 — End-to-End & Integrationsprüfung für Branchenpakete 5–8 (BE-12)

   Branchenpakete 5–8 (alle Zustand 5, buchbar seit 2026-12-24):
     BP 5: ambulante_pflege        (49 €, Standard)     → tourenplan, pflegequal, geteilterdienst, fachkraftquote, uebergabe
     BP 6: logistik                (99 €, Professional) → lagerwellen, anlagen, maschinenqual, kontimodelle
     BP 7: werk_objektschutz       (99 €, Professional) → revierkontrolle, posten, wachbuch, objektbericht (+ § 34a GewO, BewachV)
     BP 8: komplexe_wechselschicht (99 €, Professional) → wechselschicht, kontimodelle, bereitschaftsdienst, rotation

   Prüft mit echtem Anwendungscode (Server-Handler, Dateispeicher, Rechenkern,
   Lohn-/Zuschlagslogik, Monatsabschluss, Branchenregelwerke, DSGVO-Aufbewahrung
   und Crystal-1.5-SSR-Oberflächen):
     1. Paket-Definitionen, Preisarchitektur 2027/BE-02, Kündigung & Regelwerks-Grundgerüste
     2. BP 5 (`ambulante_pflege`): End-to-End Tourenplan, Geteilte Dienste, Fachkraftquote,
        Pflegequalifikation (§ 43b SGB XI), Übergaben, Zuschläge (inkl. 2. Abschnitt & Ist-Zeit)
     3. BP 6 (`logistik`): End-to-End Lagerwellen, Spitzenlast/Rampen, Anlagen & Maschinenqual,
        Kontimodelle, Nacht-/Feiertagszuschläge & Monatsabschluss-Freeze
     4. BP 7 (`werk_objektschutz`): End-to-End Revierkontrolle (§ 87 BetrVG Mitbestimmung,
        BewachV-Aufbewahrungsschutz), Wachbuch-Synergie, Posten, Objektbericht, § 34a GewO & BDSW-Zuschläge
     5. BP 8 (`komplexe_wechselschicht`): End-to-End 4-/5-/6-Schicht-Wechselgruppen,
        `wechselschichtSollDienstFuer` → Einteilung → Planprüfung → Bereitschaftsanrechnung → Zuschläge
     6. Rollenmatrix (RBAC), Datenminimierung (`sicht.mjs`), Cross-Package-/Cross-Tenant-Isolation
        sowie Art.-16/17-DSGVO-Ausnahmeweg & Nur-Lesen-Schutz nach Abschalten.

   Ausschließlich synthetische Testdaten im isolierten Temp-Verzeichnis.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  BRANCHENMODULE,
  MITBESTIMMUNG_HINWEIS,
  modulAktiv,
  modulGebucht,
  modulNurLesen,
  modulZustand,
  pruefeModulRegistry,
  pruefeModulStatus,
} from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  paketBuchbar,
  paketNutzbar,
  paketZustand,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import {
  AKTIVE_BRANCHEN_Z5,
  REGELN_BRANCHEN,
  pruefeBranchenkatalog,
} from "../server/lib/branchenkatalog.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  funktionErlaubtFuerBetrieb,
  preisRechnen,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
} from "../server/lib/tarifzugriff.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  ARBZG_HARTE_GRENZEN,
  QUELLE_BETRIEBLICH,
  REGELREGISTER_WIRKSAM_STANDARD,
  Z5_BRANCHENPAKET_PROFILE,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  pruefePlanMitBranchenregelwerk,
  regelwerkWirkungStatus,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { einteilungsBefunde, dienstAm, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { besetzung, personTag, sollStunden, istStunden } from "../server/lib/engine/plan.mjs";
import { fachkraftLage, pruefen } from "../server/lib/engine/befunde.mjs";
import {
  RECHEN_STAND_IST,
  zuschlagHerkunftLeer,
  zuschlagTagNachGrundlage,
} from "../server/lib/isteinfrieren.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import {
  BERICHTIGUNG_PROTOKOLL_ART,
  berichtigungAnwenden,
  berichtigungenSicht,
  berichtigungenWirken,
} from "../server/lib/modul-berichtigung.mjs";
import * as MA from "../server/lib/monatsabschluss.mjs";
import * as ZR from "../server/lib/zuschlagsregeln.mjs";
import { vorschau as loeschVorschau, raeumen as loeschRaeumen } from "../server/lib/aufbewahrung.mjs";
import { s34aEinrichten, s34aFehlt, S34A_REGEL } from "../server/lib/s34a.mjs";
import { kontiKennzahlen, versatzVorschlag, jahresabgleich } from "../server/lib/modul-kontimodelle.mjs";
import { bereitschaftAnrechnung, bereitschaftMonatsMinuten } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { geteilteZeiten, istJeAbschnitt } from "../server/lib/modul-geteilterdienst.mjs";
import { pflegeVerteilung } from "../server/lib/modul-pflegequal.mjs";
import { wechselschichtSollDienstFuer } from "../server/lib/modul-wechselschicht.mjs";
import {
  mandantPaketkosten,
  paketPositionen,
  paketSchalten,
  zustimmungErfassen,
} from "../src/paketlogik.js";
import { kannMerkmal } from "../server/lib/paketliste.mjs";
import { MODUL_OBERFLAECHEN, oberflaechenFuer, pruefeOberflaechen } from "../src/module/index.js";
import { BranchenModule } from "../src/module/kern.jsx";
import { VERSION } from "../src/migration.js";

const BP5_8 = Object.freeze([
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

const ORI = "https://centric.test";
const WIRT = "centric.test";
const MONAT = "2027-05";
const TAG_SA = "2027-05-01"; // Samstag + Tag der Arbeit (gesetzlicher Feiertag bundesweit)
const TAG_SO = "2027-05-02"; // Sonntag
const TAG_MO = "2027-05-03"; // Montag (Werktag)
const TAG_DI = "2027-05-04"; // Dienstag (Werktag)
const JETZT_ISO = "2027-05-03T08:00:00.000Z";

const DIENSTE_BASIS = Object.freeze([
  {
    id: "F",
    kurz: "F",
    name: "Frühdienst",
    start: "06:00",
    ende: "14:00",
    pause: 30,
    form: "regel",
    posten: false,
    quelle: null,
    faktor: 1,
    fachkraftQuote: null,
    zweiterAbschnitt: null,
    mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    mindestQual: {},
  },
  {
    id: "S",
    kurz: "S",
    name: "Spätdienst",
    start: "14:00",
    ende: "22:00",
    pause: 30,
    form: "regel",
    posten: false,
    quelle: null,
    faktor: 1,
    fachkraftQuote: null,
    zweiterAbschnitt: null,
    mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    mindestQual: {},
  },
  {
    id: "N",
    kurz: "N",
    name: "Nachtdienst",
    start: "22:00",
    ende: "06:00",
    pause: 30,
    form: "regel",
    posten: false,
    quelle: null,
    faktor: 1,
    fachkraftQuote: null,
    zweiterAbschnitt: null,
    mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    mindestQual: {},
  },
]);

const ZUSCHLAEGE_STD = Object.freeze([
  { id: "z-nacht", art: "nacht", name: "Nachtzuschlag", prozent: 25, aktiv: true, quelle: "TV Synthetik § 4", gueltigAb: "2027-01-01" },
  { id: "z-sonntag", art: "sonntag", name: "Sonntagszuschlag", prozent: 50, aktiv: true, quelle: "TV Synthetik § 5", gueltigAb: "2027-01-01" },
  { id: "z-feiertag", art: "feiertag", name: "Feiertagszuschlag", prozent: 100, aktiv: true, quelle: "TV Synthetik § 6", gueltigAb: "2027-01-01" },
  { id: "z-samstag", art: "samstag", name: "Samstagszuschlag", prozent: 15, aktiv: true, quelle: "TV Synthetik § 7", gueltigAb: "2027-01-01" },
]);

const kopie = (x) => JSON.parse(JSON.stringify(x));

function modulEinstellungen(ids, { mitbestimmung = true, parameter = {} } = {}) {
  const mbSet = new Set(["wachbuch", "objektbericht", "revierkontrolle"]);
  return Object.fromEntries(ids.map((id) => [
    id,
    {
      an: true,
      geaendertAm: "2027-01-10T08:00:00.000Z",
      eingeschaltetAm: "2027-01-10T08:00:00.000Z",
      ...(parameter[id] ? { parameter: parameter[id] } : {}),
      ...(mitbestimmung && mbSet.has(id)
        ? {
          mitbestimmung: {
            grundlage: `BV Synthetik ${id} 2027-01`,
            bestaetigtAm: "2027-01-10T08:00:00.000Z",
            bestaetigtVon: "lt",
          },
        }
        : {}),
    },
  ]));
}

function bauePerson(id, rolle, einheitId, quals = [], extra = {}) {
  return {
    id,
    vorname: `Vor-${id}`,
    nachname: `Nach-${id}`,
    personalnummer: `PN-${id.toUpperCase()}`,
    rolle,
    status: "aktiv",
    eintritt: "2025-01-01",
    austritt: null,
    geburtstag: "1988-06-15",
    wochenstunden: 40,
    imSchichtdienst: false,
    springer: false,
    teilzeit: null,
    bereich: rolle === "leitung" ? "ALLE" : einheitId,
    einheitId,
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId }],
    qualifikationen: quals,
    qualNachweise: [],
    kompetenzNachweise: [],
    einschraenkungen: { keineNacht: false, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
    ...extra,
  };
}

function baueMandant(id, branche, pakete, moduleIds, extra = {}) {
  const stId = `st-${id}`;
  const e1 = `e1-${id}`;
  const e2 = `e2-${id}`;
  return {
    id,
    name: `Synthetik ${id}`,
    branche,
    bundesland: "NW",
    status: "aktiv",
    seit: "2026-12-01",
    tarif: "pro",
    preisversion: PREISVERSION_BE02,
    preisversionZustimmungen: [],
    pakete: [...pakete],
    paketZustimmungen: [],
    preisgestaltung: {},
    standorte: [{ id: stId, name: `Standort ${id}`, bundesland: "NW" }],
    einheiten: [
      { id: e1, name: "Einheit Nord", standortId: stId, pool: false },
      { id: e2, name: "Einheit Süd", standortId: stId, pool: false },
    ],
    dienstarten: kopie(DIENSTE_BASIS),
    zuschlaege: kopie(ZUSCHLAEGE_STD),
    qualifikationen: [],
    kompetenzen: [],
    betriebsmittel: [],
    personen: [
      bauePerson(`${id}-lt`, "leitung", e1),
      bauePerson(`${id}-pl`, "planer", e1),
      bauePerson(`${id}-sv`, "subplaner", e1),
      bauePerson(`${id}-ma1`, "mitarbeiter", e1),
      bauePerson(`${id}-ma2`, "mitarbeiter", e1),
      bauePerson(`${id}-ma3`, "mitarbeiter", e2),
      bauePerson(`${id}-br`, "betriebsrat", e1),
    ],
    zyklus: { wochen: 1, tage: [null, null, null, null, null, null, null] },
    anker: "2027-01-04",
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    uebergaben: [],
    freigaben: { [MONAT]: { am: "2027-04-20T10:00:00.000Z", von: `${id}-lt` } },
    einstellungen: {
      wochenstunden: 40,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      nachtVon: "23:00",
      nachtBis: "06:00",
      planFreigabePflicht: true,
      branchenmodule: modulEinstellungen(moduleIds),
    },
    ...extra,
  };
}

let anfrageZaehler = 0;
async function httpAnfrage(handler, pfad, { methode = "GET", token, rumpf, origin = ORI } = {}) {
  anfrageZaehler += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.110.${Math.floor(anfrageZaehler / 250) % 250}.${(anfrageZaehler % 250) + 1}`,
  };
  if (origin !== null) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`${ORI}${pfad}`, {
    method: methode,
    headers,
    body: rumpf !== undefined ? (typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf)) : undefined,
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, text, json, headers: res.headers };
}

/* ==========================================================================
   1. PAKET-DEFINITIONEN, PREISE, TARIFGATES & REGELWERKS-GRUNDGERÜSTE (BP 5–8)
   ========================================================================== */
describe("W10 (1): Branchenpakete 5–8 — Definitionen, Preise 2027/BE-02, Abrechnung & Regelwerke", () => {
  it("verankert BP 5–8 auf Zustand 5 mit exakten Merkmalen, Preiskategorien und Inklusivanrechnung", () => {
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
    expect(pruefeModulRegistry(BRANCHENMODULE, { regelIds: REGELN_BRANCHEN.map((r) => r.id) })).toEqual([]);
    expect(pruefeModulStatus(BRANCHENMODULE)).toEqual([]);
    expect(pruefeBranchenkatalog(REGELN_BRANCHEN, { pruefePaketAbdeckung: true })).toEqual([]);
    expect(pruefeOberflaechen(MODUL_OBERFLAECHEN, BRANCHENMODULE)).toEqual([]);

    for (const pid of BP5_8) {
      expect(AKTIVE_BRANCHEN_Z5).toContain(pid);
      expect(AKTIVE_Z5_BRANCHENPAKETE).toContain(pid);
      expect(paketZustand(pid)).toBe(5);
      expect(paketBuchbar(pid)).toBe(true);
      expect(paketNutzbar(pid)).toBe(true);
      expect(PAKET_FREIGABEN[pid]).toMatchObject({ stufe: "buchbar", datum: "2026-12-24" });
    }

    expect(PAKET_MERKMALE.ambulante_pflege).toEqual(["tourenplan", "fachkraftquote", "uebergabe", "pflegequal", "geteilterdienst"]);
    expect(PAKET_MERKMALE.logistik).toEqual(["lagerwellen", "anlagen", "maschinenqual", "kontimodelle"]);
    expect(PAKET_MERKMALE.werk_objektschutz).toEqual(["revierkontrolle", "posten", "wachbuch", "objektbericht"]);
    expect(PAKET_MERKMALE.komplexe_wechselschicht).toEqual(["wechselschicht", "kontimodelle", "bereitschaftsdienst", "rotation"]);

    // Historische Version 2026-12-19 kennt BP 5–8 noch nicht; ab 2027 / BE-02 exakt 49 € bzw. 99 €
    const v19 = preisversion(PREISVERSION_1219);
    for (const pid of BP5_8) expect(v19.pakete[pid]).toBeUndefined();

    for (const vid of [PREISVERSION_2027, PREISVERSION_BE02, AKTUELLE_PREISVERSION]) {
      const v = preisversion(vid);
      expect(v.pakete.ambulante_pflege).toBe(49);
      expect(v.pakete.logistik).toBe(99);
      expect(v.pakete.werk_objektschutz).toBe(99);
      expect(v.pakete.komplexe_wechselschicht).toBe(99);
      expect(v.paketKategorien.standard.ids).toContain("ambulante_pflege");
      expect(v.paketKategorien.professional.ids).toEqual(
        expect.arrayContaining(["logistik", "werk_objektschutz", "komplexe_wechselschicht"]),
      );
    }

    // Enterprise enthält 2 Inklusivpakete (bis 99 € voll abgedeckt), 3. Paket zahlt regulär
    const enterpriseRechnung = preisRechnen(PREISVERSION_BE02, {
      tarif: "enterprise",
      planer: 2,
      standortPersonen: [80],
      pakete: ["logistik", "werk_objektschutz", "ambulante_pflege"],
    });
    const paketPosten = enterpriseRechnung.posten.filter((p) => p.art === "paket");
    expect(paketPosten).toHaveLength(3);
    expect(paketPosten.filter((p) => p.betrag === 0)).toHaveLength(2);
    expect(paketPosten.reduce((s, p) => s + p.betrag, 0)).toBe(49);
  });

  it("rechnet Paket-Zustimmung, Abrechnungsgrund, Rechnungspositionen & Kündigung für BP 5–8 sauber durch", () => {
    let m = {
      id: "m-abrechnung-bp58",
      tarif: "pro",
      preisversion: PREISVERSION_BE02,
      pakete: [],
      paketZustimmungen: [],
      preisgestaltung: {},
    };

    for (const pid of BP5_8) {
      const schalt = paketSchalten(m, pid, true);
      expect(schalt.ok, pid).toBe(true);
      m = { ...m, pakete: schalt.pakete };
    }
    expect(m.pakete).toEqual(BP5_8);

    // Ohne Zustimmung: 0 € berechnet, alle 4 in ohneGrund
    const ohneGrund = mandantPaketkosten(m, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-05-01");
    expect(ohneGrund.summe).toBe(0);
    expect(ohneGrund.ohneGrund.map((p) => p.id).sort()).toEqual([...BP5_8].sort());

    // Zustimmung im April 2027 → ab 2027-05-01 wirksam (49 + 99 + 99 + 99 = 346 €)
    const zustimmungen = [];
    for (const pid of BP5_8) {
      const z = zustimmungErfassen(m, pid, "2027-04-15", "Lea Leitung");
      expect(z.ok, pid).toBe(true);
      zustimmungen.push(z.eintrag);
    }
    m = { ...m, paketZustimmungen: zustimmungen };

    const mitGrund = mandantPaketkosten(m, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-05-01");
    expect(mitGrund.summe).toBe(49 + 99 + 99 + 99);
    expect(mitGrund.ohneGrund).toEqual([]);

    const pos = paketPositionen({
      pakete: mitGrund.gewaehlt,
      paketeFrei: mitGrund.frei,
      paketeNichtBerechnet: mitGrund.nichtBerechnet,
      paketeZahlend: mitGrund.zahlend,
      anteil: 1,
    });
    expect(pos).toHaveLength(4);
    expect(pos.reduce((acc, x) => acc + x.betrag, 0)).toBe(346);

    // Vorgemerkte Kündigung von logistik zum 2027-06: im Mai noch aktiv & berechnet, ab Juni weg
    const mGek = {
      ...m,
      preisgestaltung: {
        paketKuendigungen: {
          logistik: { bis: "2027-05", zum: "2027-06", von: "Lea Leitung", datum: "2027-05-10" },
        },
      },
    };
    expect(mandantPaketkosten(mGek, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-05-01").summe).toBe(346);
    expect(mandantPaketkosten(mGek, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-06-01").summe).toBe(346 - 99);
    expect(modulGebucht(mGek, "lagerwellen", BRANCHENMODULE, "2027-05-15")).toBe(true);
    expect(modulGebucht(mGek, "lagerwellen", BRANCHENMODULE, "2027-06-01")).toBe(false);
  });

  it("wahrt Hard-Gates (REGELREGISTER_WIRKSAM=false, CENTRIC_TARIFDURCHSETZUNG=protokoll) und ehrliche Regelwerks-Grundgerüste für BP 5–8", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
    expect(tarifDurchsetzungModus({})).toBe("protokoll");

    const erwarteteFamilien = {
      ambulante_pflege: "avr-diakonie",
      logistik: "gesetzlich",
      werk_objektschutz: "bdsw",
      komplexe_wechselschicht: "gesetzlich",
    };

    for (const pid of BP5_8) {
      expect(Z5_BRANCHENPAKET_PROFILE[pid].familie).toBe(erwarteteFamilien[pid]);
      const rw = vorlageFuerBranchenpaket(pid);
      expect(rw, pid).toBeTruthy();
      expect(rw.branchen).toEqual([pid]);
      expect(rw.pruefstatus).toBe("vorlaeufig");
      expect(rw.grundgeruest).toBe(true);

      // Alle Zuschlagsfelder sind ehrlich null (betrieblich_zu_pflegen), keine erfundenen Tarifwerte!
      for (const [zKey, feld] of Object.entries(rw.zuschlaege)) {
        expect(feld.wert, `${pid}.zuschlaege.${zKey}`).toBeNull();
        expect(feld.quelle, `${pid}.zuschlaege.${zKey}`).toBe(QUELLE_BETRIEBLICH);
      }
      // Gesetzliche ArbZG-Untergrenzen sind hart und nicht abschwächbar
      expect(rw.pausenUndRuhezeit.ruhezeitMinStunden.wert).toBe(ARBZG_HARTE_GRENZEN.ruhezeitMinStunden);
      expect(rw.pausenUndRuhezeit.ruhezeitMinStunden.abschwaechbar).toBe(false);
      expect(rw.schichtKorridore.gesetzlichMaxTagMitAusgleichStunden.wert).toBe(10);

      const val = validiereBranchenregelwerk(rw);
      expect(val.ok, `${pid} validierung: ${val.fehler.join("; ")}`).toBe(true);
      expect(val.arbzgVerstoesse).toEqual([]);

      const wirkung = regelwerkWirkungStatus(rw);
      expect(wirkung.regelregisterWirksam).toBe(false);
      expect(wirkung.darfProduktivAktivieren).toBe(false);
      expect(wirkung.tarifWirkung).toBe("keine");

      // FN-12: ambulante_pflege ist strikt von vollstationärer PeBeM (§ 113c SGB XI) getrennt
      if (pid === "ambulante_pflege") {
        expect(rw.pflegePersonalbemessungS113c.versorgungsform).toBe("ambulant");
        expect(rw.pflegePersonalbemessungS113c.anwendbar).toBe(false);
      }

      // Export -> Import Roundtrip bleibt vorläufig und prüfsummengesichert
      const exp = exportiereBranchenregelwerk(rw, { exportiertAm: JETZT_ISO });
      expect(exp.ok, pid).toBe(true);
      const imp = importiereBranchenregelwerk(exp.json);
      expect(imp.ok, pid).toBe(true);
      expect(imp.regelwerk.pruefstatus).toBe("vorlaeufig");

      // ArbZG-Abschwächung (z. B. Ruhezeit 9 h < 11 h) wird fail-closed abgelehnt
      const manipuliert = kopie(rw);
      manipuliert.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 9;
      const valBad = validiereBranchenregelwerk(manipuliert);
      expect(valBad.ok, `${pid} Ruhezeit 9h muss scheitern`).toBe(false);
      expect(valBad.arbzgVerstoesse.length).toBeGreaterThan(0);
    }
  });
});

/* ==========================================================================
   2.–6. E2E-SERVER- & ENGINE-SUITEN FÜR BP 5–8 MIT ECHTER ABLAGE
   ========================================================================== */
describe("W10 (2–6): End-to-End Flows über BP 5–8 (HTTP, Persistenz, Schichten, Besetzung, Zuschläge, RBAC)", () => {
  let wurzel;
  let laden;
  let schutz;
  let alteGrenzen;
  let B;
  let F;
  let daten;
  let hTouren;
  let hLager;
  let hRevier;
  let hWechsel;
  let hRegelwerke;
  let kontoSchreiben;
  let ablageSchluessel;
  let origDaten;
  let origAblage;
  let origPfeffer;
  let origDurchsetzung;
  let origLohnEditor;

  const TOK = {};

  async function sitzungFuer(code, rolle, personId, mandantId, raum, betriebIdx = 0, extra = {}) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `Zugang ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: betriebIdx,
      mandantId,
      angelegt: "2027-01-01T00:00:00.000Z",
      ...extra,
    });
    const res = await httpAnfrage(daten, "/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: code },
    });
    expect(res.status, res.text).toBe(200);
    expect(res.json?.token).toBeTruthy();
    return res.json.token;
  }

  beforeAll(async () => {
    origDaten = process.env.CENTRIC_DATEN;
    origAblage = process.env.CENTRIC_ABLAGE;
    origPfeffer = process.env.CENTRIC_PFEFFER;
    origDurchsetzung = process.env.CENTRIC_TARIFDURCHSETZUNG;
    origLohnEditor = process.env.CENTRIC_LOHNARTEN_EDITOR;

    wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w10-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w10-0123456789abcdef";

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    alteGrenzen = Object.fromEntries(Object.entries(schutz.GRENZEN).map(([k, v]) => [k, { ...v }]));
    for (const k of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 200_000 };
    }

    daten = (await import("../server/funktionen/daten.mjs")).default;
    hTouren = (await import("../server/funktionen/tourenplan.mjs")).default;
    hLager = (await import("../server/funktionen/lagerwellen.mjs")).default;
    hRevier = (await import("../server/funktionen/revierkontrolle.mjs")).default;
    hWechsel = (await import("../server/funktionen/wechselschicht.mjs")).default;
    hRegelwerke = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");
    F = await import("../src/lib/fachlogik.js");

    /* --- Mandant 0 (BP 5: ambulante_pflege) --- */
    const daGeteilt = {
      id: "GT",
      kurz: "GT",
      name: "Geteilte Pflegetour",
      start: "06:30",
      ende: "10:30",
      pause: 0,
      form: "regel",
      posten: false,
      quelle: null,
      faktor: 1,
      fachkraftQuote: 0.5,
      zweiterAbschnitt: { start: "16:30", ende: "20:30" },
      mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 },
      mindestQual: {},
    };
    const mBp5 = baueMandant(
      "bp5",
      "pflege",
      ["ambulante_pflege"],
      ["tourenplan", "pflegequal", "geteilterdienst"],
      {
        dienstarten: [...kopie(DIENSTE_BASIS), daGeteilt],
        qualifikationen: [
          { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true, gueltigMonate: null, nachweisPflicht: false },
          { id: "q-fs", name: "Führerschein Klasse B", fachkraft: false, gueltigMonate: null, nachweisPflicht: false },
          { id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, gueltigMonate: null, nachweisPflicht: false },
          { id: "q-ass", name: "Pflegeassistenz", fachkraft: false, gueltigMonate: null, nachweisPflicht: false },
        ],
        pflegeNiveaus: [
          { id: "niv-fk", name: "Examinierte Fachkräfte", gruppe: "fachkraft", qualifikationen: ["q-pfk"] },
          { id: "niv-ass", name: "Assistenzkräfte", gruppe: "assistenz", qualifikationen: ["q-ass"] },
          { id: "niv-betr", name: "Betreuung § 43b SGB XI", gruppe: "betreuung", qualifikationen: ["q-43b"] },
        ],
      },
    );
    mBp5.einstellungen.branchenmodule.pflegequal.parameter = { mindestFachkraefte: 1, mindestPflegekraefte: 2 };
    mBp5.personen.find((p) => p.id === "bp5-ma1").qualifikationen = ["q-pfk", "q-fs"];
    mBp5.personen.find((p) => p.id === "bp5-ma2").qualifikationen = ["q-43b", "q-fs"]; // § 43b zählt nicht als Pflegekraft!
    mBp5.personen.find((p) => p.id === "bp5-ma3").qualifikationen = ["q-ass", "q-fs"];

    /* --- Mandant 1 (BP 6: logistik) --- */
    const mBp6 = baueMandant(
      "bp6",
      "logistik",
      ["logistik"],
      ["lagerwellen", "anlagen", "maschinenqual", "kontimodelle"],
      {
        qualifikationen: [
          { id: "flurfoerderzeug", name: "Flurförderzeug (Staplerschein)", fachkraft: false, gueltigMonate: 12, nachweisPflicht: true },
          { id: "adr_gefahrgut", name: "ADR Gefahrgut", fachkraft: false, gueltigMonate: 60, nachweisPflicht: true },
          { id: "ladungssicherung", name: "Ladungssicherung", fachkraft: false, gueltigMonate: null, nachweisPflicht: false },
        ],
        betriebsmittel: [
          {
            id: "anl-sort1",
            art: "anlage",
            name: "Hochregal-Sorter 1",
            mindestBesetzung: { F: 2, S: 1, N: 1 },
            laufzeit: { wochentage: [true, true, true, true, true, true, false] },
          },
        ],
        kompetenzen: [
          {
            id: "komp-sort1",
            name: "Bedienung Hochregal-Sorter 1",
            art: "geraet",
            betriebsmittelId: "anl-sort1",
            wiederholungMonate: 12,
            befaehigtePerson: false,
            pflichtFuer: [],
            zugedacht: [],
          },
        ],
      },
    );
    const bp6Ma1 = mBp6.personen.find((p) => p.id === "bp6-ma1");
    bp6Ma1.qualifikationen = ["flurfoerderzeug", "adr_gefahrgut", "ladungssicherung"];
    bp6Ma1.qualNachweise = [
      { qualId: "flurfoerderzeug", ablauf: "2028-01-01" },
      { qualId: "adr_gefahrgut", ablauf: "2029-01-01" },
    ];
    bp6Ma1.kompetenzNachweise = [{ kompetenzId: "komp-sort1", datum: "2027-01-15", gueltigBis: "2028-01-15" }];

    const bp6Ma2 = mBp6.personen.find((p) => p.id === "bp6-ma2");
    bp6Ma2.qualifikationen = ["flurfoerderzeug"];
    bp6Ma2.qualNachweise = [{ qualId: "flurfoerderzeug", ablauf: "2026-12-31" }]; // abgelaufen am 2027-05-03!
    bp6Ma2.kompetenzNachweise = [];

    /* --- Mandant 2 (BP 7: werk_objektschutz) --- */
    let mBp7 = baueMandant(
      "bp7",
      "sicherheit",
      ["werk_objektschutz"],
      ["revierkontrolle", "posten", "wachbuch", "objektbericht"],
      {
        objekte: [
          {
            id: "obj-werk1",
            name: "Chemiepark Werk 1",
            posten: [
              { id: "po-tor1", name: "Haupttor LKW", soll: { F: 2, N: 1 }, qualifikationen: ["sachkunde_34a"] },
            ],
          },
        ],
        postenPlan: {
          [`bp7-ma1|${TAG_MO}`]: "po-tor1",
        },
        abweichungen: {
          [`bp7-ma1|${TAG_MO}`]: "F",
        },
      },
    );
    mBp7 = s34aEinrichten(mBp7, { seit: "2027-01-01", von: "bp7-lt" });
    mBp7.qualifikationen.push(
      { id: "sachkunde_34a", name: "Sachkunde § 34a GewO (Revier)", fachkraft: true, gueltigMonate: null },
      { id: "brandschutzhelfer", name: "Brandschutzhelfer", fachkraft: false, gueltigMonate: 36 },
    );
    // Dienstart F verlangt § 34a Sachkunde, S nur allgemeine Bewachung, N Verwaltung ("keine")
    mBp7.dienstarten.find((d) => d.id === "F").s34a = "sachkunde";
    mBp7.dienstarten.find((d) => d.id === "S").s34a = "bewachung";
    const qZuv = mBp7.qualifikationen.find((q) => q.s34a === "zuverlaessigkeit");
    const qSk = mBp7.qualifikationen.find((q) => q.s34a === "sachkunde");
    const bp7Ma1 = mBp7.personen.find((p) => p.id === "bp7-ma1");
    bp7Ma1.qualifikationen = [qZuv.id, qSk.id, "sachkunde_34a", "brandschutzhelfer"];
    bp7Ma1.qualNachweise = [
      { qualId: qZuv.id, vorhanden: true },
      { qualId: "brandschutzhelfer", ablauf: "2029-01-01" },
    ];
    // bp7-ma2 hat KEINE § 34a-Nachweise und keinen Brandschutzhelfer
    mBp7.personen.find((p) => p.id === "bp7-ma2").qualifikationen = [];

    /* --- Mandant 3 (BP 8: komplexe_wechselschicht) --- */
    const mBp8 = baueMandant(
      "bp8",
      "produktion",
      ["komplexe_wechselschicht"],
      ["wechselschicht", "kontimodelle", "bereitschaftsdienst", "rotation"],
      {
        bereitschaftStufen: [
          { id: "bd-st1", name: "Bereitschaft Stufe I", art: "bereitschaft", faktor: 0.5 },
          { id: "rb-st1", name: "Rufbereitschaft Werk", art: "rufbereitschaft", faktor: 0.125 },
        ],
        bereitschaft: {
          [`bp8-ma1|${TAG_SO}`]: {
            stufe: "bd-st1",
            beginn: "18:00",
            ende: "06:00",
            inanspruchnahmen: [{ von: "22:00", bis: "00:00" }],
          },
        },
        rotationen: {
          [`rot-bp8-1|${TAG_MO}`]: {
            id: "rot-bp8-1",
            personId: "bp8-ma1",
            art: "einsatz",
            einheitId: "e2-bp8",
            von: TAG_MO,
            bis: "2027-05-10",
          },
        },
      },
    );
    mBp8.einstellungen.branchenmodule.bereitschaftsdienst.parameter = {
      ruhezeitNachEinsatzStunden: 11,
    };

    await B.bestandSchreiben(
      laden(),
      "raum-w10",
      { version: VERSION, mandanten: [mBp5, mBp6, mBp7, mBp8] },
      { durch: "Surge-W10-Setup" },
    );

    // Sitzungen für alle 4 Mandanten im selben Raum anlegen
    for (const [idx, kuerzel, mid] of [
      [0, "bp5", "bp5"],
      [1, "bp6", "bp6"],
      [2, "bp7", "bp7"],
      [3, "bp8", "bp8"],
    ]) {
      TOK[`${kuerzel}Lt`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-LT01`, "leitung", `${mid}-lt`, mid, "raum-w10", idx);
      TOK[`${kuerzel}Pl`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-PL02`, "planer", `${mid}-pl`, mid, "raum-w10", idx);
      TOK[`${kuerzel}Sv`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-SV03`, "subplaner", `${mid}-sv`, mid, "raum-w10", idx);
      TOK[`${kuerzel}Ma1`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-MA04`, "mitarbeiter", `${mid}-ma1`, mid, "raum-w10", idx);
      TOK[`${kuerzel}Ma2`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-MA05`, "mitarbeiter", `${mid}-ma2`, mid, "raum-w10", idx);
      TOK[`${kuerzel}Br`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-BR06`, "betriebsrat", `${mid}-br`, mid, "raum-w10", idx);
      TOK[`${kuerzel}Demo`] = await sitzungFuer(`W10-${kuerzel.toUpperCase()}-DM07`, "leitung", `${mid}-lt`, mid, "raum-w10", idx, { demo: true });
    }
  }, 90_000);

  afterEach(() => {
    if (origDurchsetzung === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    else process.env.CENTRIC_TARIFDURCHSETZUNG = origDurchsetzung;
    if (origLohnEditor === undefined) delete process.env.CENTRIC_LOHNARTEN_EDITOR;
    else process.env.CENTRIC_LOHNARTEN_EDITOR = origLohnEditor;
  });

  afterAll(async () => {
    if (schutz && alteGrenzen) {
      for (const [k, v] of Object.entries(alteGrenzen)) schutz.GRENZEN[k] = v;
    }
    if (origDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = origDaten;
    if (origAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = origAblage;
    if (origPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
    else process.env.CENTRIC_PFEFFER = origPfeffer;
    if (origDurchsetzung === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    else process.env.CENTRIC_TARIFDURCHSETZUNG = origDurchsetzung;
    if (origLohnEditor === undefined) delete process.env.CENTRIC_LOHNARTEN_EDITOR;
    else process.env.CENTRIC_LOHNARTEN_EDITOR = origLohnEditor;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  /* ------------------------------------------------------------------------
     BP 5: AMBULANTE PFLEGE (`ambulante_pflege`)
     ------------------------------------------------------------------------ */
  it("BP 5 (ambulante_pflege): Tourenplan E2E, Datenschutz-Gate, Geteilter Dienst, Pflegequal (§ 43b) & Zuschläge", async () => {
    const touren = [
      {
        id: "tour-nord-f",
        name: "Frühtour Nord",
        gebiet: "Nordstadt",
        zeitfenster: { von: "06:30", bis: "10:00" },
        fahrzeitpufferMinuten: 25,
        sollbesetzung: 2,
        pflichtqualifikationen: ["q-pfk", "q-fs"],
      },
      {
        id: "tour-sued-m",
        name: "Mittagstour Süd",
        gebiet: "Südstadt",
        zeitfenster: { von: "10:15", bis: "13:30" },
        fahrzeitpufferMinuten: 15,
        sollbesetzung: 1,
        pflichtqualifikationen: ["q-fs"],
      },
    ];

    // 1. Negativ: Patienten-Klardaten in Tour werden fail-closed (422) abgewiesen
    const mitPatient = await httpAnfrage(hTouren, "/api/tourenplan", {
      methode: "POST",
      token: TOK.bp5Lt,
      rumpf: {
        tag: TAG_MO,
        touren: [{ ...touren[0], patientenName: "Erika Mustermann" }],
      },
    });
    expect(mitPatient.status).toBe(422);
    expect(mitPatient.json?.fehler).toMatch(/Patienten-Klardaten|unerlaubtes Feld/i);

    // 2. Negativ: Planer darf keine Touren-Stammdaten (`touren`) anlegen (nur `org.edit` / Leitung -> 403)
    const planerTouren = await httpAnfrage(hTouren, "/api/tourenplan", {
      methode: "POST",
      token: TOK.bp5Pl,
      rumpf: { tag: TAG_MO, touren },
    });
    expect(planerTouren.status).toBe(403);

    // 3. Positiv: Leitung legt Touren über POST /api/tourenplan an
    const leitungTouren = await httpAnfrage(hTouren, "/api/tourenplan", {
      methode: "POST",
      token: TOK.bp5Lt,
      rumpf: { tag: TAG_MO, touren },
    });
    expect(leitungTouren.status, leitungTouren.text).toBe(200);
    expect(leitungTouren.json.touren).toHaveLength(2);

    // 4. Positiv: Planer teilt Personal ein — ma2 (nur § 43b + FS, keine PFK!) hat knappen Übergang (10:00 -> 10:15 = 15 Min < 25 Min Puffer!)
    const planerPlan = await httpAnfrage(hTouren, "/api/tourenplan", {
      methode: "POST",
      token: TOK.bp5Pl,
      rumpf: {
        tag: TAG_MO,
        tourenPlan: {
          [`bp5-ma2|${TAG_MO}`]: [
            { tour: "tour-nord-f", von: "06:30", bis: "10:00" },
            { tour: "tour-sued-m", von: "10:15", bis: "13:30" },
          ],
        },
      },
    });
    expect(planerPlan.status, planerPlan.text).toBe(200);
    const befIds = planerPlan.json.befunde.map((b) => b.regelId);
    // Erwartet: Unterdeckung Tour Nord (1 von 2), fehlende Pflichtqualifikation q-pfk bei ma2, zu knapper Fahrzeitpuffer (15 < 25 Min)
    expect(befIds).toContain("TOUREN-BESETZUNG-01");
    expect(befIds).toContain("TOUREN-QUAL-01");
    expect(befIds).toContain("TOUREN-WEGEZEIT-01");
    for (const b of planerPlan.json.befunde) {
      expect(b.art).toBe("branche");
      expect(b.stufe).toBe("hinweis");
      expect(b.text).not.toContain("Nach-bp5"); // keine PII im Befundtext
    }

    // 5. Waisenschutz: Leitung kann besetzte Tour nicht löschen (422 TOUREN_WAISE)
    const waiseRes = await httpAnfrage(hTouren, "/api/tourenplan", {
      methode: "POST",
      token: TOK.bp5Lt,
      rumpf: { tag: TAG_MO, touren: [touren[1]] },
    });
    expect(waiseRes.status).toBe(422);
    expect(waiseRes.json.code).toBe("TOUREN_WAISE");

    // 6. Einteilung im Hauptplan (PUT /api/bestand) auf geteilten Dienst GT (06:30–10:30 + 16:30–20:30)
    const gBestand = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp5Pl });
    expect(gBestand.status).toBe(200);
    const bNeu = kopie(gBestand.json.bestand);
    const m5 = bNeu.mandanten[0];
    m5.abweichungen[`bp5-ma1|${TAG_SA}`] = "GT"; // Sa 01.05. (Feiertag!) -> ma1 (PFK)
    m5.abweichungen[`bp5-ma1|${TAG_MO}`] = "GT"; // Mo 03.05. -> ma1 (PFK)
    m5.abweichungen[`bp5-ma2|${TAG_MO}`] = "GT"; // Mo 03.05. -> ma2 (§ 43b)
    m5.abweichungen[`bp5-ma2|${TAG_DI}`] = "F";  // Di 04.05. 06:00 nach GT-Ende 20:30 -> 9,5 h Ruhezeit (< 11 h!)
    const putPlan = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp5Pl,
      rumpf: { bestand: bNeu, etag: gBestand.json.etag },
    });
    expect(putPlan.status, putPlan.text).toBe(200);

    // 7. Reale Engine-Auswertung auf gespeichertem Mandanten
    const gespeichert = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[0];
    expect(kannMerkmal(gespeichert, "fachkraftquote")).toBe(true);
    expect(kannMerkmal(gespeichert, "uebergabe")).toBe(true);
    expect(kannMerkmal(gespeichert, "geteilterdienst")).toBe(true);
    expect(kannMerkmal(gespeichert, "pflegequal")).toBe(true);

    // Geteilte Zeiten & Zwei-Paar-Stempelzuordnung
    const gtDa = gespeichert.dienstarten.find((d) => d.id === "GT");
    expect(geteilteZeiten(gtDa)).toMatchObject({ arbeitH: 8, lueckeH: 6, spanneH: 14 });
    const stempelPaare = istJeAbschnitt(gtDa, [
      { start: "06:30", ende: "10:30" },
      { start: "16:30", ende: "20:30" },
    ]);
    expect(stempelPaare.abschnitte).toEqual([{ istH: 4 }, { istH: 4 }]);
    expect(stempelPaare.fehlt).toEqual([]);

    // Fachkraftquote am Mo (ma1 = PFK, ma2 = § 43b -> 1 von 2 = 50 %, Quote 0.5 erfüllt)
    const fkMo = fachkraftLage(gespeichert, TAG_MO, "GT");
    expect(fkMo).toMatchObject({ fk: 1, gesamt: 2, ist: 50, soll: 50, erfuellt: true });

    // Pflegequalifikation (§ 43b SGB XI zählt getrennt als Betreuung, NICHT als Pflegekraft -> 1 Pflegekraft < Mindestwert 2!)
    const imDienstMo = besetzung(gespeichert, TAG_MO).GT.personen;
    const vert = pflegeVerteilung(gespeichert, imDienstMo, {
      qualGueltig: (m, p, qid) => qualGueltig(m, p, qid, TAG_MO),
      heute: TAG_MO,
    });
    expect(vert.fachkraefte).toBe(1);
    expect(vert.pflegekraefte).toBe(1);
    expect(vert.betreuung).toBe(1);

    // Ruhezeit-Prüfung nach Ende des 2. Abschnitts (20:30 -> 06:00 Folgetag = 9,5 h < 11 h ArbZG § 5)
    const pMa2 = gespeichert.personen.find((p) => p.id === "bp5-ma2");
    const daF = gespeichert.dienstarten.find((d) => d.id === "F");
    const einBef = einteilungsBefunde(gespeichert, pMa2, daF, TAG_DI, {
      dienstAm: (p, d) => dienstAm(gespeichert, p, d),
      alleinOhnePartner: () => false,
      heute: TAG_MO,
      branchen: {
        personenImDienst: (d, id) => besetzung(gespeichert, d)[id]?.personen || [],
      },
    });
    expect(einBef.some((b) => b.regel === "ruhezeitGeteilt" && b.stufe === "recht")).toBe(true);
    expect(einBef.some((b) => b.regelId === "GETEILT-RUHE-01" && b.stufe === "hinweis")).toBe(true);

    // Branchenbefunde am Mo enthalten Tourenplan + Pflegequalifikation (alle art: "branche", stufe: "hinweis")
    const brBefMo = branchenBefunde(gespeichert, gtDa, TAG_MO, {
      personenImDienst: (d, id) => besetzung(gespeichert, d)[id]?.personen || [],
      person: pMa2,
      dienstAm: (p, d) => dienstAm(gespeichert, p, d),
      qualGueltig: (m, p, qid, h) => qualGueltig(m, p, qid, h),
      einheitAm: () => "e1-bp5",
      heute: TAG_MO,
    });
    expect(brBefMo.map((b) => b.regelId)).toEqual(
      expect.arrayContaining(["PFLEGEQUAL-BESETZUNG-01", "TOUREN-BESETZUNG-01", "TOUREN-QUAL-01", "TOUREN-WEGEZEIT-01"]),
    );
    expect(brBefMo.every((b) => b.art === "branche" && b.stufe === "hinweis")).toBe(true);

    // 8. Zuschläge für geteilten Dienst am Feiertag (01.05.) & Spät-Ist-Zeit bis 23:30 (Nachtfenster 23:00–06:00)
    const pMa1 = gespeichert.personen.find((p) => p.id === "bp5-ma1");
    const mMitIst = kopie(gespeichert);
    mMitIst.erfassung[`bp5-ma1|${TAG_MO}`] = {
      start: "06:30",
      ende: "10:30",
      pause: 0,
      bestaetigt: true,
      grund: "Abendtour länger",
      zweiterAbschnitt: { start: "17:30", ende: "23:30" }, // 0,5 h im Nachtfenster (23:00–23:30)
    };
    const rSa = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    const qSa = zuschlagTagNachGrundlage(mMitIst, pMa1, TAG_SA, gtDa, rSa, RECHEN_STAND_IST);
    expect(qSa).toBe("plan");
    expect(rSa).toEqual({ nacht: 0, sonntag: 0, feiertag: 8, samstag: 0 }); // beide Abschnitte (4h + 4h) am 1. Mai = 8h Feiertag!

    const rMo = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    const hMo = zuschlagHerkunftLeer();
    const qMo = zuschlagTagNachGrundlage(mMitIst, pMa1, TAG_MO, gtDa, rMo, RECHEN_STAND_IST, null, hMo);
    expect(qMo).toBe("bestaetigt");
    expect(rMo.nacht).toBe(0.5);

    const zMonat = F.zuschlagStunden(mMitIst, pMa1, MONAT);
    expect(zMonat.feiertag).toBe(8);
    expect(zMonat.nacht).toBe(0.5);
    const zWert = F.zuschlagWert(mMitIst, pMa1, MONAT);
    // 8h * 100% Feiertag = 8.0 Ausgleichsstunden + 0.5h * 25% Nacht = 0.13 Ausgleichsstunden -> 8.13
    expect(zWert.summe).toBe(8.13);
  });

  /* ------------------------------------------------------------------------
     BP 6: LOGISTIK (`logistik`)
     ------------------------------------------------------------------------ */
  it("BP 6 (logistik): Lagerwellen E2E, Spitzenlast & Rampen, Anlagen/Maschinenqual, Kontimodelle, Zuschläge & Freeze", async () => {
    const bereiche = [
      {
        id: "halle-nord",
        name: "Umschlaghalle Nord",
        rampen: 1, // Nur 1 Rampe, aber 2 zeitgleiche Wellen 06:00–10:00 -> Rampen-Überbelegung!
        nachweise: ["flurfoerderzeug"],
        wellen: [
          { id: "w-inbound", name: "Inbound Früh", von: "06:00", bis: "10:00", soll: 2, qualifikationen: ["ladungssicherung"], spitzenlast: false },
          { id: "w-adr", name: "ADR Gefahrgut Peak", von: "08:00", bis: "12:00", soll: 2, qualifikationen: ["adr_gefahrgut"], spitzenlast: true },
          { id: "w-outbound", name: "Outbound Spät", von: "14:00", bis: "18:00", soll: 1, qualifikationen: [], spitzenlast: false },
        ],
      },
    ];

    // 1. Negativ: Planer darf keine Lagerbereiche anlegen (403 BERECHTIGUNG_FEHLT)
    const plVersuch = await httpAnfrage(hLager, "/api/lagerwellen", {
      methode: "POST",
      token: TOK.bp6Pl,
      rumpf: { tag: TAG_MO, lagerbereiche: bereiche },
    });
    expect(plVersuch.status).toBe(403);

    // 2. Positiv: Leitung legt Lagerbereich & Verladewellen über POST /api/lagerwellen an
    const ltBereiche = await httpAnfrage(hLager, "/api/lagerwellen", {
      methode: "POST",
      token: TOK.bp6Lt,
      rumpf: { tag: TAG_MO, lagerbereiche: bereiche },
    });
    expect(ltBereiche.status, ltBereiche.text).toBe(200);
    expect(ltBereiche.json.lage.bereiche[0].rampenUeberbelegt).toBe(true);
    expect(ltBereiche.json.lage.bereiche[0].maxParalleleWellen).toBe(2);

    // 3. Negativ: Überlappende Doppelbuchung derselben Person im POST wird mit 422 DOPPELBUCHUNG abgewiesen
    const doppelPost = await httpAnfrage(hLager, "/api/lagerwellen", {
      methode: "POST",
      token: TOK.bp6Pl,
      rumpf: {
        tag: TAG_MO,
        wellenPlan: {
          [`bp6-ma1|${TAG_MO}`]: [
            { bereich: "halle-nord", welle: "w-inbound" },
            { bereich: "halle-nord", welle: "w-adr" }, // 06–10 überlappt 08–12
          ],
        },
      },
    });
    expect(doppelPost.status).toBe(422);
    expect(doppelPost.json.code).toBe("DOPPELBUCHUNG");

    // 4. Positiv: Planer teilt ma1 (voll qualifiziert) auf w-adr + w-outbound (überschneidungsfrei) und ma2 (Staplerschein abgelaufen!) auf w-inbound ein
    const plWellen = await httpAnfrage(hLager, "/api/lagerwellen", {
      methode: "POST",
      token: TOK.bp6Pl,
      rumpf: {
        tag: TAG_MO,
        wellenPlan: {
          [`bp6-ma1|${TAG_MO}`]: [
            { bereich: "halle-nord", welle: "w-adr" },
            { bereich: "halle-nord", welle: "w-outbound" },
          ],
          [`bp6-ma2|${TAG_MO}`]: { bereich: "halle-nord", welle: "w-inbound" },
        },
      },
    });
    expect(plWellen.status, plWellen.text).toBe(200);
    const lwBefIds = plWellen.json.befunde.map((b) => b.regelId);
    // Unterdeckung (1 von 2 bei w-inbound & w-adr), Spitzenlast-Unterdeckung & Rampenüberbelegung, fehlende/abgelaufene Nachweise bei ma2
    expect(lwBefIds).toContain("LAGER-BESETZUNG-01");
    expect(lwBefIds).toContain("LAGER-SPITZENLAST-01");
    expect(lwBefIds).toContain("LAGER-QUAL-01");
    expect(plWellen.json.befunde.every((b) => b.art === "branche" && b.stufe === "hinweis" && b.sperrt === false)).toBe(true);

    // 5. Waisenschutz: Entfernen der belegten Welle w-outbound wird mit 422 WAISEN_VERWEIS blockiert
    const ohneOutbound = kopie(bereiche);
    ohneOutbound[0].wellen = ohneOutbound[0].wellen.slice(0, 2);
    const waiseLager = await httpAnfrage(hLager, "/api/lagerwellen", {
      methode: "POST",
      token: TOK.bp6Lt,
      rumpf: { tag: TAG_MO, lagerbereiche: ohneOutbound },
    });
    expect(waiseLager.status).toBe(422);
    expect(waiseLager.json.code).toBe("WAISEN_VERWEIS");

    // 6. Synergie-Module des Logistik-Pakets: Anlagen, Maschinenqualifikation & Kontimodelle
    const g6 = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp6Pl });
    const b6 = kopie(g6.json.bestand);
    // ma2 (ohne Maschinen-Kompetenznachweis) allein in Frühschicht am Mo (Anlage verlangt Mindestbesetzung 2 + Kompetenz!)
    b6.mandanten[0].abweichungen[`bp6-ma2|${TAG_MO}`] = "F";
    // ma1 fährt Nachtschicht Sa 01.05. (22:00–06:00 von Feiertag in Sonntag!)
    b6.mandanten[0].abweichungen[`bp6-ma1|${TAG_SA}`] = "N";
    const put6 = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp6Pl,
      rumpf: { bestand: b6, etag: g6.json.etag },
    });
    expect(put6.status, put6.text).toBe(200);

    const m6 = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[1];
    const daF = m6.dienstarten.find((d) => d.id === "F");
    const kombiBefunde = branchenBefunde(m6, daF, TAG_MO, {
      personenImDienst: (d, id) => besetzung(m6, d)[id]?.personen || [],
      qualGueltig: (m, p, qid, h) => qualGueltig(m, p, qid, h),
      heute: TAG_MO,
    });
    expect(kombiBefunde.map((b) => b.regelId)).toEqual(
      expect.arrayContaining([
        "ANLAGEN-BESETZUNG-01",
        "MASCHQUAL-BESETZUNG-01",
        "LAGER-BESETZUNG-01",
        "LAGER-QUAL-01",
        "LAGER-SPITZENLAST-01",
      ]),
    );

    // Planprüfung `pruefen` bindet Anlagen-Besetzungshinweise ebenfalls ein
    const planPruef = pruefen(m6, TAG_MO, TAG_MO);
    expect(planPruef.some((x) => x.modul === "anlagen" || x.regelId === "ANLAGEN-BESETZUNG-01")).toBe(true);

    // Kontimodell-Assistent (3-Schicht Logistik-Vollkonti: 4 Gruppen, 8-Tage-Folge)
    const kontiFolge = ["F", "F", "S", "S", "N", "N", "-", "-"];
    const vorschlag = versatzVorschlag(kontiFolge, 4);
    expect(vorschlag).toMatchObject({ versatzTage: 2, gleichmaessig: true, besetzung: { F: 1, S: 1, N: 1 } });
    const kz = kontiKennzahlen(
      { tage: kontiFolge, gruppen: 4, versatzTage: 2, vollkonti: true },
      { F: { start: "06:00", ende: "14:00" }, S: { start: "14:00", ende: "22:00" }, N: { start: "22:00", ende: "06:00" } },
      { stichtag: TAG_MO },
    );
    expect(kz.luecken).toBe(0);
    expect(kz.ruheUnter11).toBe(0);
    expect(kz.rueckwaerts).toBe(0);
    expect(kz.wochenstunden).toBe(42);
    const abgleich = jahresabgleich(kz, 40, 8, { jahr: 2027 });
    expect(abgleich.offen).toBe(false);
    expect(abgleich.freischichtenVorschlag).toBe(13);

    // 7. Nacht-/Feiertags-/Sonntagszuschläge über Mitternacht (Sa 01.05. 22:00 -> So 02.05. 06:00) + Monatsabschluss-Freeze
    const pMa1 = m6.personen.find((p) => p.id === "bp6-ma1");
    const zOffen = F.zuschlagStunden(m6, pMa1, MONAT);
    // 01.05. (Feiertag) 22:00–24:00 = 2 h Feiertag; 02.05. (Sonntag) 00:00–06:00 = 6 h Sonntag; Nachtfenster 23:00–06:00 = 7 h Nacht
    expect(zOffen).toMatchObject({ nacht: 7, feiertag: 2, sonntag: 6, samstag: 0 });

    const abgeschlossen = MA.abschliessen(
      m6,
      { monat: MONAT, trotzPrueffaellen: true },
      { personId: "bp6-lt", name: "Leitung BP6", rolle: "leitung" },
      new Date("2027-06-02T09:00:00.000Z"),
      "w10-bp6-freeze",
      "2027-06-02",
    );
    expect("mandant" in abgeschlossen).toBe(true);
    const mGefroren = abgeschlossen.mandant;
    expect(F.zuschlagStunden(mGefroren, pMa1, MONAT)).toEqual(zOffen);
  });

  /* ------------------------------------------------------------------------
     BP 7: WERK- & OBJEKTSCHUTZ (`werk_objektschutz`)
     ------------------------------------------------------------------------ */
  it("BP 7 (werk_objektschutz): Revierkontrolle (§ 87 BetrVG & BewachV), Wachbuch-Synergie, Posten, Objektbericht, § 34a & Zuschläge", async () => {
    // 1. Mitbestimmungs-Gate (§ 87 Abs. 1 Nr. 6 BetrVG): Ohne bestätigte Mitbestimmung sperrt /api/revierkontrolle mit 404
    const vor = (await B.bestandLesen(laden(), "raum-w10")).bestand;
    const ohneMbBestand = kopie(vor);
    delete ohneMbBestand.mandanten[2].einstellungen.branchenmodule.revierkontrolle.mitbestimmung;
    await B.bestandSchreiben(laden(), "raum-w10", ohneMbBestand, { durch: "Test-OhneMB" });

    expect(modulZustand(ohneMbBestand.mandanten[2], "revierkontrolle")).toBe("mitbestimmung-offen");
    expect(modulAktiv(ohneMbBestand.mandanten[2], "revierkontrolle")).toBe(false);
    expect((await httpAnfrage(hRevier, `/api/revierkontrolle?tag=${TAG_MO}`, { token: TOK.bp7Lt })).status).toBe(404);

    // Mitbestimmung wiederherstellen
    await B.bestandSchreiben(laden(), "raum-w10", vor, { durch: "Test-MitMB" });

    // 2. Leitung legt Revier mit Pflicht-Kontrollpunkten, 60-Min-Intervall, Soll 2 und Pflichtqualifikationen an
    const reviere = [
      {
        id: "rev-nord",
        bezeichnung: "Werk Nord Gefahrgutlager",
        kontrollintervallMinuten: 60,
        sollbesetzung: 2,
        objektId: "obj-werk1",
        qualifikationen: ["sachkunde_34a", "brandschutzhelfer"],
        kontrollpunkte: [
          { id: "kp-tor", bezeichnung: "Haupttor LKW", pflicht: true },
          { id: "kp-tank", bezeichnung: "Tanklager Ost", pflicht: true },
        ],
      },
    ];
    expect((await httpAnfrage(hRevier, "/api/revierkontrolle", { methode: "POST", token: TOK.bp7Pl, rumpf: { tag: TAG_MO, reviere } })).status).toBe(403);
    const revAnlage = await httpAnfrage(hRevier, "/api/revierkontrolle", {
      methode: "POST",
      token: TOK.bp7Lt,
      rumpf: { tag: TAG_MO, reviere },
    });
    expect(revAnlage.status, revAnlage.text).toBe(200);
    expect(revAnlage.json.reviere).toHaveLength(1);

    // 3. Planer teilt Kontrollgang-Abschnitte ein: nur 1 Person (bp7-ma2 ohne Quals!), Lücke 07:00->09:00 = 120 Min (> 60 Min), kp-tank fehlt!
    const revPlanRes = await httpAnfrage(hRevier, "/api/revierkontrolle", {
      methode: "POST",
      token: TOK.bp7Pl,
      rumpf: {
        tag: TAG_MO,
        revierPlan: {
          [`bp7-ma2|${TAG_MO}`]: [
            { revier: "rev-nord", von: "06:00", bis: "07:00", kontrollpunkte: ["kp-tor"] },
            { revier: "rev-nord", von: "09:00", bis: "10:00", kontrollpunkte: ["kp-tor"] },
          ],
        },
      },
    });
    expect(revPlanRes.status, revPlanRes.text).toBe(200);
    const rvRegeln = revPlanRes.json.befunde.map((b) => b.regelId);
    expect(rvRegeln).toContain("REVIER-BESETZUNG-01"); // 1 von 2 besetzt
    expect(rvRegeln).toContain("REVIER-QUAL-01");      // sachkunde_34a & brandschutzhelfer fehlen bei ma2
    expect(rvRegeln).toContain("REVIER-INTERVALL-01"); // kp-tank fehlt + 120 Min Lücke > 60 Min Intervall
    for (const b of revPlanRes.json.befunde) {
      expect(b.art).toBe("branche");
      expect(b.stufe).toBe("hinweis");
      expect(b.text).not.toContain("Nach-bp7");
    }

    // Mitarbeiter GET /api/revierkontrolle sieht ausschließlich eigene Einträge, keine fremden Plandaten und keine Stammdaten-Reviere
    const ma1GetRev = await httpAnfrage(hRevier, `/api/revierkontrolle?tag=${TAG_MO}`, { token: TOK.bp7Ma1 });
    expect(ma1GetRev.status).toBe(200);
    expect(ma1GetRev.json.reviere).toEqual([]);
    expect(ma1GetRev.json.revierPlan[`bp7-ma2|${TAG_MO}`]).toBeUndefined();
    expect(ma1GetRev.json.hinweise.mitbestimmung).toBe(MITBESTIMMUNG_HINWEIS);

    // 4. Synergie unter CENTRIC_TARIFDURCHSETZUNG=strikt: werk_objektschutz schaltet Wachbuch (M2) & Objektbericht (M3) frei!
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-26T12:00:00+01:00"));
    try {
      const tagHeute = betriebstag();
      // bp7-ma1 für den heutigen Servertag auf Posten po-tor1 einteilen (Wachbuch erlaubt nur heute/gestern)
      const g7VorWb = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp7Pl });
      const b7VorWb = kopie(g7VorWb.json.bestand);
      b7VorWb.mandanten[0].abweichungen[`bp7-ma1|${tagHeute}`] = "F";
      b7VorWb.mandanten[0].postenPlan[`bp7-ma1|${tagHeute}`] = "po-tor1";
      const put7VorWb = await httpAnfrage(daten, "/api/bestand", {
        methode: "PUT",
        token: TOK.bp7Pl,
        rumpf: { bestand: b7VorWb, etag: g7VorWb.json.etag },
      });
      expect(put7VorWb.status, put7VorWb.text).toBe(200);

      const wbRes = await httpAnfrage(daten, "/api/wachbuch", {
        methode: "POST",
        token: TOK.bp7Ma1, // bp7-ma1 ist auf po-tor1 (obj-werk1) am heutigen Betriebstag eingeteilt!
        rumpf: {
          objektId: "obj-werk1",
          datum: tagHeute,
          uhrzeit: "08:00",
          art: "kontrollgang",
          text: "Kontrollgang Tanklager Ost ohne Befund",
        },
      });
      expect(wbRes.status, wbRes.text).toBe(200);
      expect(wbRes.json.eintrag.vonId).toBe("bp7-ma1");

      // Zukunftsdatum im Wachbuch wird fail-closed mit 422 WACHBUCH_TAG abgewiesen
      const wbZukunft = await httpAnfrage(daten, "/api/wachbuch", {
        methode: "POST",
        token: TOK.bp7Ma1,
        rumpf: { objektId: "obj-werk1", datum: TAG_MO, uhrzeit: "08:00", art: "kontrollgang", text: "Zukunft" },
      });
      expect(wbZukunft.status).toBe(422);
      expect(wbZukunft.json.code).toBe("WACHBUCH_TAG");

      // Nicht auf Posten eingeteilter Mitarbeiter bp7-ma2 darf NICHT ins Wachbuch schreiben (403)
      const wbFremd = await httpAnfrage(daten, "/api/wachbuch", {
        methode: "POST",
        token: TOK.bp7Ma2,
        rumpf: { objektId: "obj-werk1", datum: tagHeute, uhrzeit: "08:15", art: "hinweis", text: "Unbefugt" },
      });
      expect(wbFremd.status).toBe(403);

      // Objektbericht (JSON + CSV) enthält Soll/Ist und Kontrollgang-Ereignis, aber KEINE Personennamen und KEINEN Wachbuch-Freitext
      const obRes = await httpAnfrage(
        daten,
        `/api/objektbericht?objekt=obj-werk1&von=${tagHeute}&bis=${tagHeute}&format=csv`,
        { token: TOK.bp7Lt },
      );
      expect(obRes.status, obRes.text).toBe(200);
      expect(obRes.json.csv.inhalt).toContain("Chemiepark Werk 1");
      expect(obRes.json.csv.inhalt).toContain("kontrollgang");
      expect(obRes.json.csv.inhalt).not.toContain("Tanklager Ost ohne Befund");
      expect(obRes.json.csv.inhalt).not.toContain("Nach-bp7");
    } finally {
      vi.useRealTimers();
    }

    // 5. § 34a GewO Tätigkeitsprüfung (harte Rechtsprüfung in einteilungsBefunde) + Posten-Besetzungsbefund
    const m7 = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[2];
    const daFrueh = m7.dienstarten.find((d) => d.id === "F"); // s34a: "sachkunde"
    const pQual = m7.personen.find((p) => p.id === "bp7-ma1");
    const pOhne = m7.personen.find((p) => p.id === "bp7-ma2");

    expect(s34aFehlt(m7, pQual, daFrueh, (qid) => qualGueltig(m7, pQual, qid, TAG_MO))).toBeNull();
    const fehlt34a = s34aFehlt(m7, pOhne, daFrueh, (qid) => qualGueltig(m7, pOhne, qid, TAG_MO));
    expect(fehlt34a?.art).toBe("sachkunde");
    expect(fehlt34a?.fehlt.length).toBe(2);

    const befOhne34a = einteilungsBefunde(m7, pOhne, daFrueh, TAG_DI, {
      dienstAm: (p, d) => dienstAm(m7, p, d),
      alleinOhnePartner: () => false,
      heute: TAG_MO,
    });
    expect(befOhne34a.some((b) => b.regel === S34A_REGEL && b.stufe === "recht")).toBe(true);

    // 6. BewachV-Aufbewahrungsschutz (T-08): Alte `revierPlan`- und `wachbuch`-Daten werden im Löschlauf zurückgehalten (nie blind gelöscht)
    const m7Alt = kopie(m7);
    m7Alt.revierPlan["bp7-ma1|2024-01-10"] = "rev-nord";
    m7Alt.wachbuch = {
      ...m7Alt.wachbuch,
      "wb-alt|2024-01-10": { id: "wb-alt", objektId: "obj-werk1", datum: "2024-01-10", uhrzeit: "08:00", art: "kontrollgang", text: "Alt", vonId: "bp7-ma1" },
    };
    const gepruefteModulRegel = {
      regelId: "AUFB-MODUL-TEST",
      pruefstatus: "geprueft",
      monate: 24,
      quelle: "Testquelle",
      fundstelle: "§ 1",
      fassung: "2027-01",
      gueltigAb: "2026-01-01",
      geprueftAm: "2027-01-01",
    };
    const vorschau7 = loeschVorschau(m7Alt, "2027-05-03", { regeln: { moduldaten: gepruefteModulRegel } });
    expect(vorschau7.bewachvZurueckgehalten).toBeGreaterThanOrEqual(2);
    const geraeumt7 = loeschRaeumen(m7Alt, "2027-05-03", { regeln: { moduldaten: gepruefteModulRegel } });
    expect(geraeumt7.mandant.revierPlan["bp7-ma1|2024-01-10"]).toBe("rev-nord");
    expect(geraeumt7.mandant.wachbuch["wb-alt|2024-01-10"]).toBeDefined();

    // 7. Zuschlagsregeln-Editor (POST /api/zuschlagsregeln) für BDSW-Betrieb mit Server-Änderungsverlauf
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    expect(
      (await httpAnfrage(daten, "/api/zuschlagsregeln", {
        methode: "POST",
        token: TOK.bp7Pl,
        rumpf: { zuschlaege: kopie(ZUSCHLAEGE_STD) },
      })).status,
    ).toBe(403);

    const neueZuschlaege = kopie(ZUSCHLAEGE_STD);
    neueZuschlaege[0] = { ...neueZuschlaege[0], prozent: 23, quelle: "BDSW MTV NRW § 6 Synthetik", gueltigAb: "2027-05-01" };
    const zrRes = await httpAnfrage(daten, "/api/zuschlagsregeln", {
      methode: "POST",
      token: TOK.bp7Lt,
      rumpf: { zuschlaege: neueZuschlaege },
    });
    expect(zrRes.status, zrRes.text).toBe(200);
    expect(zrRes.json.zuschlaege[0].prozent).toBe(23);
    expect(zrRes.json.zuschlaegeVerlauf).toHaveLength(1);
    expect(zrRes.json.zuschlaegeVerlauf[0]).toMatchObject({
      id: "z-nacht",
      alt: expect.objectContaining({ prozent: 25 }),
      neu: expect.objectContaining({ prozent: 23, quelle: "BDSW MTV NRW § 6 Synthetik" }),
    });
    expect(ZR.zuschlagsregelnFehler(zrRes.json.zuschlaege)).toBeNull();
  });

  /* ------------------------------------------------------------------------
     BP 8: KOMPLEXE WECHSELSCHICHT (`komplexe_wechselschicht`)
     ------------------------------------------------------------------------ */
  it("BP 8 (komplexe_wechselschicht): 5-Schicht & Rückwärtswechsel E2E, SollDienst->Plan, Bereitschaftsanrechnung, Rotation & Zuschläge", async () => {
    const wechselgruppen = [
      {
        id: "wg-5s-vor",
        name: "5-Schicht Vorwärts",
        schichtsystem: "5-schicht",
        rotationsrichtung: "vorwaerts",
        zyklusfolge: ["F", "F", "S", "S", "N", "N", "FREI", "FREI", "FREI", "FREI"],
        maxNachtschichtfolge: 2,
        sollGruppenstaerke: 2,
        zielWochenendquote: 40,
        anker: "2027-05-01",
      },
      {
        id: "wg-4s-krit",
        name: "4-Schicht Kritisch",
        schichtsystem: "4-schicht",
        rotationsrichtung: "vorwaerts",
        zyklusfolge: ["N", "N", "N", "N", "S", "F", "FREI", "FREI"], // 4 Nächte > max 3 + Rückwärtswechsel N->S und S->F!
        maxNachtschichtfolge: 3,
        sollGruppenstaerke: 1,
        zielWochenendquote: null,
        anker: "2027-05-01",
      },
    ];

    // 1. Negativ: Planer darf keine Wechselgruppen-Stammdaten ändern (403 KEINE_BERECHTIGUNG)
    expect(
      (await httpAnfrage(hWechsel, "/api/wechselschicht", {
        methode: "POST",
        token: TOK.bp8Pl,
        rumpf: { tag: TAG_MO, wechselgruppen },
      })).status,
    ).toBe(403);

    // 2. Positiv: Leitung speichert Wechselgruppen über POST /api/wechselschicht
    const ltWg = await httpAnfrage(hWechsel, "/api/wechselschicht", {
      methode: "POST",
      token: TOK.bp8Lt,
      rumpf: { tag: TAG_MO, wechselgruppen },
    });
    expect(ltWg.status, ltWg.text).toBe(200);
    expect(ltWg.json.wechselgruppen).toHaveLength(2);
    const stand1 = ltWg.json.stand;

    // 3. Optimistic-Concurrency-Gate: veralteter `erwarteterStand` liefert 409 KONFLIKT
    const veraltet = await httpAnfrage(hWechsel, "/api/wechselschicht", {
      methode: "POST",
      token: TOK.bp8Pl,
      rumpf: {
        tag: TAG_MO,
        erwarteterStand: 999999,
        wechselPlan: { [`bp8-ma1|${TAG_MO}`]: { gruppe: "wg-5s-vor", phase: 0 } },
      },
    });
    expect(veraltet.status).toBe(409);
    expect(veraltet.json.code).toBe("KONFLIKT");

    // 4. Planer speichert `wechselPlan` über 10 Tage mit Phasenversatz (ma1 Phase 0, ma2 Phase 4, ma3 auf wg-4s-krit)
    const wechselPlan = {};
    for (let i = 0; i < 10; i += 1) {
      const tag = `2027-05-${String(i + 1).padStart(2, "0")}`;
      if (tag !== TAG_MO) wechselPlan[`bp8-ma1|${tag}`] = { gruppe: "wg-5s-vor", phase: 0 }; // am TAG_MO nur 1 Person -> Unterdeckung 1 von 2!
      wechselPlan[`bp8-ma2|${tag}`] = { gruppe: "wg-5s-vor", phase: 4 };
    }
    wechselPlan[`bp8-ma3|${TAG_MO}`] = { gruppe: "wg-4s-krit", phase: 0 };

    const plWg = await httpAnfrage(hWechsel, "/api/wechselschicht", {
      methode: "POST",
      token: TOK.bp8Pl,
      rumpf: { tag: TAG_MO, erwarteterStand: stand1, wechselPlan },
    });
    expect(plWg.status, plWg.text).toBe(200);
    const wsRegeln = plWg.json.befunde.map((b) => b.regelId);
    expect(wsRegeln).toContain("WECHSEL-ROTATION-01");   // N->S und S->F in wg-4s-krit
    expect(wsRegeln).toContain("WECHSEL-NACHTBLOCK-01"); // 4 Nächte > 3 in wg-4s-krit
    expect(wsRegeln).toContain("WECHSEL-GRUPPE-01");     // 1 von 2 besetzt in wg-5s-vor am TAG_MO
    expect(plWg.json.befunde.every((b) => b.art === "branche" && b.stufe === "hinweis")).toBe(true);

    // Subplaner sieht auf GET /api/wechselschicht nur eigenen Bereich (e1-bp8: ma1/ma2), NICHT ma3 aus Einheit e2-bp8!
    const svGet = await httpAnfrage(hWechsel, `/api/wechselschicht?tag=${TAG_MO}`, { token: TOK.bp8Sv });
    expect(svGet.status).toBe(200);
    expect(svGet.json.wechselPlan[`bp8-ma2|${TAG_MO}`]).toBeDefined();
    expect(svGet.json.wechselPlan[`bp8-ma3|${TAG_MO}`]).toBeUndefined();

    // Betriebsrat erhält auf GET /api/wechselschicht aggregierte Befunde ohne personenbezogenen `wechselPlan`
    const brGet = await httpAnfrage(hWechsel, `/api/wechselschicht?tag=${TAG_MO}`, { token: TOK.bp8Br });
    expect(brGet.status).toBe(200);
    expect(brGet.json.wechselPlan).toEqual({});
    expect(brGet.json.wechselgruppen).toEqual([]);
    expect(brGet.json.befunde.length).toBeGreaterThan(0);

    // 5. Deterministische Schichtgenerierung über `wechselschichtSollDienstFuer` -> Hauptplan -> Soll/Ist & Zuschläge
    const g8 = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp8Pl });
    const b8 = kopie(g8.json.bestand);
    const m8 = b8.mandanten[0];
    const erzeugteCodes = [];
    for (let i = 0; i < 10; i += 1) {
      const tag = `2027-05-${String(i + 1).padStart(2, "0")}`;
      const code = wechselschichtSollDienstFuer(wechselgruppen[0], tag, 0);
      erzeugteCodes.push(code);
      if (code && code !== "FREI") {
        m8.abweichungen[`bp8-ma1|${tag}`] = code;
      }
    }
    expect(erzeugteCodes).toEqual(["F", "F", "S", "S", "N", "N", "FREI", "FREI", "FREI", "FREI"]);

    const put8 = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp8Pl,
      rumpf: { bestand: b8, etag: g8.json.etag },
    });
    expect(put8.status, put8.text).toBe(200);

    const gespeichert8 = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[3];
    const p8Ma1 = gespeichert8.personen.find((p) => p.id === "bp8-ma1");
    expect(personTag(gespeichert8, p8Ma1, "2027-05-05").dienstId).toBe("N");
    expect(personTag(gespeichert8, p8Ma1, "2027-05-07").dienstId).toBeNull();

    // 6. Synergie Bereitschaftsdienst: 12h Bereitschaft (So 18:00–06:00, Faktor 0.5) mit 2h Einsatz (22:00–00:00)
    // Bereitschaft: dauerMinuten = 720, arbeitszeitMinuten = 720, verguetungsMinuten = 720 * 0.5 = 360
    const bdEintrag = gespeichert8.bereitschaft[`bp8-ma1|${TAG_SO}`];
    const bdStufe = gespeichert8.bereitschaftStufen[0];
    const bdAnr = bereitschaftAnrechnung(bdEintrag, bdStufe);
    expect(bdAnr).toEqual({
      dauerMinuten: 720,
      arbeitszeitMinuten: 720,
      verguetungsMinuten: 360,
      status: "ok",
    });
    // Rufbereitschaft (Faktor 0.125): Arbeitszeit zählt nur die Inanspruchnahme (120 Min), Vergütung = 720 * 0.125 = 90 Min
    const rbAnr = bereitschaftAnrechnung(bdEintrag, gespeichert8.bereitschaftStufen[1]);
    expect(rbAnr).toEqual({
      dauerMinuten: 720,
      arbeitszeitMinuten: 120,
      verguetungsMinuten: 90,
      status: "ok",
    });
    const bdMonat = bereitschaftMonatsMinuten(gespeichert8, "bp8-ma1", MONAT);
    expect(bdMonat.dienste).toBe(1);
    expect(bdMonat.minuten).toBe(720);

    // Ruhezeit nach Bereitschaftseinsatz (Ende 00:00 am Mo -> Spätdienst S am Mo 14:00 = 14h Ruhe -> OK; wäre Frühdienst 06:00 -> 6h < 11h Hinweis!)
    const daFrueh8 = gespeichert8.dienstarten.find((d) => d.id === "F");
    const bdRuheBef = branchenBefunde(gespeichert8, daFrueh8, TAG_MO, {
      personenImDienst: () => [p8Ma1],
      person: p8Ma1,
      dienstAm: (p, d) => (d === TAG_MO ? "F" : dienstAm(gespeichert8, p, d)),
      heute: TAG_MO,
    });
    expect(bdRuheBef.some((b) => b.regelId === "BEREITSCHAFT-RUHE-01" && b.stufe === "hinweis")).toBe(true);
    expect(bdRuheBef.some((b) => b.modul === "wechselschicht")).toBe(true);

    // 7. Zuschläge über den 10-Tage-Wechselschichtzyklus (01.05. Feiertag F=7.5h, 02.05. Sonntag F=7.5h, 05./06.05. 2x Nacht N -> je 7h Nacht, 06.05. Christi Himmelfahrt!)
    // Hinweis: 2027-05-06 ist Christi Himmelfahrt (bundesweiter Feiertag)! N am 05.05. (22–06) hat 6h am 06.05. (Feiertag), N am 06.05. (22–06) hat 2h am 06.05. (Feiertag)!
    const z8 = F.zuschlagStunden(gespeichert8, p8Ma1, MONAT);
    expect(z8.nacht).toBe(14); // 2 Nachtschichten à 7h im Fenster 23:00–06:00
    expect(z8.sonntag).toBe(8); // So 02.05. Frühdienst 06:00–14:00 (8h Anwesenheit)
    expect(z8.feiertag).toBe(16); // 8h am 01.05. (Tag der Arbeit) + 6h + 2h am 06.05. (Christi Himmelfahrt)
    expect(istStunden(gespeichert8, p8Ma1, MONAT).gesamt).toBe(45); // 6 Schichten à 7,5h Netto-Arbeitszeit
    expect(istStunden(gespeichert8, p8Ma1, MONAT).dienste).toBe(6);
    expect(sollStunden(gespeichert8, p8Ma1, MONAT)).toBeGreaterThan(0);

    // 8. Branchenregelwerk-Planprüfung mit ArbZG-Grundgerüst für komplexe_wechselschicht
    const rwWechsel = vorlageFuerBranchenpaket("komplexe_wechselschicht");
    const rwPruef = await httpAnfrage(hRegelwerke, "/api/branchenregelwerke", {
      methode: "POST",
      token: TOK.bp8Lt,
      rumpf: {
        aktion: "pruefen",
        regelwerk: rwWechsel,
        kontext: { ruhezeitStunden: 12, tagesarbeitszeitStunden: 7.5, pauseMinuten: 30 },
      },
    });
    expect(rwPruef.status, rwPruef.text).toBe(200);
    expect(rwPruef.json.ok).toBe(true);
    const verletzt = pruefePlanMitBranchenregelwerk(rwWechsel, {
      ruhezeitStunden: 8.5,
      tagesarbeitszeitStunden: 11,
      pauseMinuten: 15,
    });
    expect(verletzt.status).toBe("verletzt");
  });

  /* ------------------------------------------------------------------------
     6. ROLLENMATRIX, CROSS-TENANT-ISOLATION, SSR & ART.-16/17-AUSNAHMEWEG
     ------------------------------------------------------------------------ */
  it("Cross-Package-, Cross-Tenant- & RBAC-Matrix, Sicht-Datenminimierung, Art.-16/17-Ausnahmeweg & Crystal-1.5-SSR", async () => {
    // 1. Strikte Cross-Package-Isolation: Kein Mandant erreicht Endpunkte der anderen 3 Branchenpakete
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const crossChecks = [
      // [Handler, Pfad, fremde Tokens (haben dieses Paket NICHT), eigenes Leitungs-Token]
      [hTouren, `/api/tourenplan?tag=${TAG_MO}`, [TOK.bp6Lt, TOK.bp7Lt, TOK.bp8Lt], TOK.bp5Lt],
      [hLager, `/api/lagerwellen?tag=${TAG_MO}`, [TOK.bp5Lt, TOK.bp7Lt, TOK.bp8Lt], TOK.bp6Lt],
      [hRevier, `/api/revierkontrolle?tag=${TAG_MO}`, [TOK.bp5Lt, TOK.bp6Lt, TOK.bp8Lt], TOK.bp7Lt],
      [hWechsel, `/api/wechselschicht?tag=${TAG_MO}`, [TOK.bp5Lt, TOK.bp6Lt, TOK.bp7Lt], TOK.bp8Lt],
    ];
    for (const [handler, pfad, fremdeTokens, eigenToken] of crossChecks) {
      expect((await httpAnfrage(handler, pfad, { token: eigenToken })).status, `eigen ${pfad}`).toBe(200);
      for (const ft of fremdeTokens) {
        expect((await httpAnfrage(handler, pfad, { token: ft })).status, `fremd ${pfad}`).toBe(404);
      }
      // Cross-Tenant Query-Parameter ?mandantId=... im selben Raum liefert immer 404
      expect((await httpAnfrage(handler, `${pfad}&mandantId=bp999`, { token: eigenToken })).status).toBe(404);
    }

    // Tarifzugriff-Parität: Shadow-Mode (`protokoll`) blockiert nie, meldet aber `waereBlockiert: true`; `strikt` liefert 403
    const rohBestand = (await B.bestandLesen(laden(), "raum-w10")).bestand;
    for (const [mIdx, eigenFn, fremdFn] of [
      [0, "tourenplan", "lagerwellen"],
      [1, "lagerwellen", "revierkontrolle"],
      [2, "revierkontrolle", "wechselschicht"],
      [3, "wechselschicht", "tourenplan"],
    ]) {
      const m = rohBestand.mandanten[mIdx];
      expect(funktionErlaubtFuerBetrieb(PREISVERSION_BE02, m, eigenFn, { stichtag: TAG_MO })).toBe(true);
      expect(funktionErlaubtFuerBetrieb(PREISVERSION_BE02, m, fremdFn, { stichtag: TAG_MO })).toBe(false);

      const shadow = pruefeTarifZugriff({ betrieb: m, funktionsNr: fremdFn, stichtag: TAG_MO, durchsetzung: "protokoll" });
      expect(shadow).toMatchObject({ erlaubt: true, blockiert: false, waereBlockiert: true, pruefStatus: 403, code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT });

      const strikt = pruefeTarifZugriff({ betrieb: m, funktionsNr: fremdFn, stichtag: TAG_MO, durchsetzung: "strikt" });
      expect(strikt).toMatchObject({ erlaubt: false, blockiert: true, status: 403, code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT });
    }

    // 2. RBAC & CSRF auf allen 4 Endpunkten (401 ohne Token, 403 Demo, 403 CSRF-Origin, 403 Mitarbeiter-POST, 403 BR-POST)
    const postChecks = [
      [hTouren, "/api/tourenplan", { tag: TAG_MO, tourenPlan: {} }, TOK.bp5Lt, TOK.bp5Demo, TOK.bp5Ma1, TOK.bp5Br],
      [hLager, "/api/lagerwellen", { tag: TAG_MO, wellenPlan: {} }, TOK.bp6Lt, TOK.bp6Demo, TOK.bp6Ma1, TOK.bp6Br],
      [hRevier, "/api/revierkontrolle", { tag: TAG_MO, revierPlan: {} }, TOK.bp7Lt, TOK.bp7Demo, TOK.bp7Ma1, TOK.bp7Br],
      [hWechsel, "/api/wechselschicht", { tag: TAG_MO, wechselPlan: {} }, TOK.bp8Lt, TOK.bp8Demo, TOK.bp8Ma1, TOK.bp8Br],
    ];
    for (const [handler, pfad, body, tLt, tDemo, tMa, tBr] of postChecks) {
      expect((await httpAnfrage(handler, pfad, { methode: "POST", rumpf: body })).status, `401 ${pfad}`).toBe(401);
      expect((await httpAnfrage(handler, pfad, { methode: "POST", token: tLt, rumpf: body, origin: "https://evil.example" })).status, `csrf ${pfad}`).toBe(403);
      expect((await httpAnfrage(handler, pfad, { methode: "POST", token: tDemo, rumpf: body })).status, `demo ${pfad}`).toBe(403);
      expect((await httpAnfrage(handler, pfad, { methode: "POST", token: tMa, rumpf: body })).status, `ma ${pfad}`).toBe(403);
      expect((await httpAnfrage(handler, pfad, { methode: "POST", token: tBr, rumpf: body })).status, `br ${pfad}`).toBe(403);
    }

    // 3. Sicht-Datenminimierung auf GET /api/bestand über BP 5–8:
    // Mitarbeiter sieht nur eigene Personenplan-Schlüssel und keine Sachfelder; Betriebsrat sieht weder Sachfelder noch Personenpläne
    for (const [tokMa, tokBr, eigenPid, fremdPid, planFeld, sachFeld] of [
      [TOK.bp5Ma2, TOK.bp5Br, "bp5-ma2", "bp5-ma1", "tourenPlan", "touren"],
      [TOK.bp6Ma1, TOK.bp6Br, "bp6-ma1", "bp6-ma2", "wellenPlan", "lagerbereiche"],
      [TOK.bp7Ma2, TOK.bp7Br, "bp7-ma2", "bp7-ma1", "revierPlan", "reviere"],
      [TOK.bp8Ma2, TOK.bp8Br, "bp8-ma2", "bp8-ma3", "wechselPlan", "wechselgruppen"],
    ]) {
      const resMa = await httpAnfrage(daten, "/api/bestand", { token: tokMa });
      expect(resMa.status).toBe(200);
      const mMa = resMa.json.bestand.mandanten[0];
      expect(mMa[planFeld]?.[`${eigenPid}|${TAG_MO}`], `MA eigen ${planFeld}`).toBeDefined();
      expect(mMa[planFeld]?.[`${fremdPid}|${TAG_MO}`], `MA fremd ${planFeld}`).toBeUndefined();
      expect(mMa[sachFeld] === undefined || mMa[sachFeld].length === 0, `MA WEG ${sachFeld}`).toBe(true);

      const resBr = await httpAnfrage(daten, "/api/bestand", { token: tokBr });
      expect(resBr.status).toBe(200);
      const mBr = resBr.json.bestand.mandanten[0];
      expect(mBr[planFeld], `BR leer ${planFeld}`).toEqual({});
      expect(mBr[sachFeld] === undefined || mBr[sachFeld].length === 0, `BR WEG ${sachFeld}`).toBe(true);
    }

    // 4. Crystal-1.5-SSR für alle 4 aktiven BP 5–8 Ansichten (aktiv + Nur-Lesen nach Abschalten + Art.-16/17-Ausnahmeweg)
    const frisch = (await B.bestandLesen(laden(), "raum-w10")).bestand;
    for (const [mIdx, modId, erwartetText] of [
      [0, "tourenplan", "Frühtour Nord"],
      [1, "lagerwellen", "Umschlaghalle Nord"],
      [2, "revierkontrolle", "Werk Nord Gefahrgutlager"],
      [3, "wechselschicht", "5-Schicht Vorwärts"],
    ]) {
      const m = frisch.mandanten[mIdx];
      const oberfl = oberflaechenFuer(m, "tag", { darf: () => true });
      const treffer = oberfl.find((o) => o.eintrag.modul === modId);
      expect(treffer?.modus, modId).toBe("aktiv");
      const html = renderToStaticMarkup(
        treffer.eintrag.ansicht({
          m,
          datum: TAG_MO,
          heute: TAG_MO,
          dienstId: "F",
          einheitId: m.einheiten[0].id,
          personenImDienst: [],
          darf: () => true,
          akt: {},
        }),
      );
      expect(html, modId).toContain(erwartetText);
      // BranchenModule-Gesamtansicht rendert fehlerfrei für jeden der 4 Betriebe
      const kernHtml = renderToStaticMarkup(
        h(BranchenModule, {
          sitz: { rolle: "kunde", zugangRolle: "leitung", person: m.personen[0], mandant: m },
          akt: { setzeEinstellung: () => {} },
          darf: () => true,
          kontext: { datum: TAG_MO, heute: TAG_MO, dienstId: "F", einheitId: m.einheiten[0].id, personenImDienst: () => [] },
        }),
      );
      expect(kernHtml).toContain(erwartetText);
    }

    // 5. Abschalten (G3 Nur-Lesen), Art.-16-Nachtragsberichtigung (`berichtigungAnwenden`) & Art.-17-Löschung über PUT /api/bestand
    const g5VorAus = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp5Lt });
    const b5Aus = kopie(g5VorAus.json.bestand);
    b5Aus.mandanten[0].einstellungen.branchenmodule.tourenplan.an = false;
    const putAus = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp5Lt,
      rumpf: { bestand: b5Aus, etag: g5VorAus.json.etag },
    });
    expect(putAus.status, putAus.text).toBe(200);

    const m5Aus = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[0];
    expect(modulNurLesen(m5Aus, "tourenplan")).toBe(true);
    expect(oberflaechenFuer(m5Aus, "tag", { darf: (r) => r === "export.data" }).find((o) => o.eintrag.modul === "tourenplan")?.modus).toBe("nurLesen");

    // Gewöhnliches Überschreiben im Nur-Lesen-Zustand wird mit 403 abgewiesen
    const g5NurLesen = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp5Lt });
    const b5Verboten = kopie(g5NurLesen.json.bestand);
    b5Verboten.mandanten[0].tourenPlan = {};
    const putVerboten = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp5Lt,
      rumpf: { bestand: b5Verboten, etag: g5NurLesen.json.etag },
    });
    expect(putVerboten.status).toBe(403);

    // Art.-16-Berichtigung als Nachtrag (`berichtigungAnwenden`): prüft Wertschema (`bekannteTourOderAbschnittReg`) und bewahrt Original
    const berBad = berichtigungAnwenden(
      m5Aus,
      {
        modul: "tourenplan",
        feld: "tourenPlan",
        schluessel: `bp5-ma2|${TAG_MO}`,
        wert: "unbekannte-tour",
        grund: "art16",
        aktenzeichen: "DS-2027-0503",
      },
      { id: "mb-bp5-bad", jetzt: JETZT_ISO, von: "bp5-lt" },
    );
    expect(berBad.status).toBe(400);
    expect(berBad.code).toBe("BERICHTIGUNG_WERT");

    const berOk = berichtigungAnwenden(
      m5Aus,
      {
        modul: "tourenplan",
        feld: "tourenPlan",
        schluessel: `bp5-ma2|${TAG_MO}`,
        wert: "tour-sued-m",
        grund: "art16",
        aktenzeichen: "DS-2027-0503",
      },
      { id: "mb-bp5-1", jetzt: JETZT_ISO, von: "bp5-lt" },
    );
    expect("mandant" in berOk).toBe(true);
    expect(berichtigungenWirken(berOk.mandant).tourenPlan[`bp5-ma2|${TAG_MO}`]).toBe("tour-sued-m");
    expect(berOk.mandant.tourenPlan[`bp5-ma2|${TAG_MO}`]).toHaveLength(2); // Original bleibt byte-gleich erhalten
    expect(berichtigungenSicht(berOk.mandant)[0]).toMatchObject({
      modul: "tourenplan",
      feld: "tourenPlan",
      wert: "tour-sued-m",
      aktenzeichen: "DS-2027-0503",
    });
    expect(berOk.mandant.einstellungen.modulprotokoll.at(-1)?.art).toBe(BERICHTIGUNG_PROTOKOLL_ART);

    // Geprüfte Art.-17-Löschung über PUT /api/bestand am ausgeschalteten Modul (`wechselschicht`, BP 8) entfernt den Eintrag und schreibt HMAC-Löschvermerk (`k1:...`)
    // Hinweis: Für `tourenplan` ist in server/lib/modul-wege.mjs:162 ein echter Core-Befund dokumentiert (`module:` wird auch bei Art.-17-Löschung übergeben -> siehe Befundbericht).
    const g8VorAus = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp8Lt });
    const b8Aus = kopie(g8VorAus.json.bestand);
    b8Aus.mandanten[0].einstellungen.branchenmodule.wechselschicht.an = false;
    const put8Aus = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp8Lt,
      rumpf: { bestand: b8Aus, etag: g8VorAus.json.etag },
    });
    expect(put8Aus.status, put8Aus.text).toBe(200);

    const g8NurLesen = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp8Lt });
    const b8Art17 = kopie(g8NurLesen.json.bestand);
    delete b8Art17.mandanten[0].wechselPlan[`bp8-ma3|${TAG_MO}`];
    b8Art17.mandanten[0].moduldatenAusnahme = {
      modul: "wechselschicht",
      art: "loeschung",
      grund: "art17",
      aktenzeichen: "DS-2027-0504",
      eintraege: { wechselPlan: [`bp8-ma3|${TAG_MO}`] },
    };
    const putArt17 = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp8Lt,
      rumpf: { bestand: b8Art17, etag: g8NurLesen.json.etag },
    });
    expect(putArt17.status, putArt17.text).toBe(200);
    const m8Geloescht = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[3];
    expect(m8Geloescht.wechselPlan[`bp8-ma3|${TAG_MO}`]).toBeUndefined();
    expect(m8Geloescht.moduldatenAusnahme).toBeUndefined();
    expect(
      m8Geloescht.einstellungen.moduldatenLoeschvermerke?.some(
        (v) => v.modul === "wechselschicht" && v.art === "loeschung" && String(v.h).startsWith("k1:"),
      ),
    ).toBe(true);

    // Auch für `revierkontrolle` (BP 7) funktioniert Art.-17-Löschung nach Abschalten (weil `ausnahme: ktx.ausnahme` weitergereicht wird)
    const g7VorAus = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp7Lt });
    const b7Aus = kopie(g7VorAus.json.bestand);
    b7Aus.mandanten[0].einstellungen.branchenmodule.revierkontrolle.an = false;
    expect((await httpAnfrage(daten, "/api/bestand", { methode: "PUT", token: TOK.bp7Lt, rumpf: { bestand: b7Aus, etag: g7VorAus.json.etag } })).status).toBe(200);

    const g7NurLesen = await httpAnfrage(daten, "/api/bestand", { token: TOK.bp7Lt });
    const b7Art17 = kopie(g7NurLesen.json.bestand);
    delete b7Art17.mandanten[0].revierPlan[`bp7-ma2|${TAG_MO}`];
    b7Art17.mandanten[0].moduldatenAusnahme = {
      modul: "revierkontrolle",
      art: "loeschung",
      grund: "art17",
      aktenzeichen: "DS-2027-0505",
      eintraege: { revierPlan: [`bp7-ma2|${TAG_MO}`] },
    };
    const put7Art17 = await httpAnfrage(daten, "/api/bestand", {
      methode: "PUT",
      token: TOK.bp7Lt,
      rumpf: { bestand: b7Art17, etag: g7NurLesen.json.etag },
    });
    expect(put7Art17.status, put7Art17.text).toBe(200);
    const m7Geloescht = (await B.bestandLesen(laden(), "raum-w10")).bestand.mandanten[2];
    expect(m7Geloescht.revierPlan[`bp7-ma2|${TAG_MO}`]).toBeUndefined();
  });
});
