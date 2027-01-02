/* ==========================================================================
   SURGE-W06 (IDs 70/72): DSGVO Art. 16/17 + Externer Hashketten-Anker & Audit-Log
   1. Hard-Gate-Invarianten: LOESCHWIRKUNG_FREIGEGEBEN=false, REGELREGISTER_WIRKSAM=false
   2. Regelregister & Ablage: CENTRIC_PFEFFER-Fail-Closed, Symlink-Sperre, Stichtag-Guard, Store-Monotonie
   3. Vertragsstatus-Ablage: nurImAnker-Löscherkennung (Auflisten + Kennungs-Eindeutigkeit), Symlink- & Store-Schutz
   4. KI-Löschkontrolle: Präfix-/Mittelkürzung + Re-Hash, Key-ID-Bindung, Sequenz-/Fork-Schutz, CSV-Kopfzeile
   5. Löschbuch (Art. 17): Restore-Replay (Monatsabschluss-Abgewiesen, Bereichsprotokoll-Pseudonym, Side-Blobs) & ausnahmeFreigeben-Guards
   6. Art. 16 Berichtigung, Löschlauf-Kategorien & Mandanten-/Leer-ID-Isolation (Auskunft, Plan-Nachtrag, Support-Audit)
   Rein synthetisch, deterministische Zeiten, keine echten Personendaten oder Pfade.
   ========================================================================== */
// zeit-ok: feste Zeitstempel übergeben bzw. fake timers (nur Date).

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as RR from "../server/lib/regelregister.mjs";
import * as RRA from "../server/lib/regelregister-ablage.mjs";
import { REGELREGISTER_WIRKSAM_STANDARD } from "../server/lib/branchenregelwerke.mjs";
import * as VS from "../server/lib/vertragsstatus.mjs";
import * as VA from "../server/lib/vertragsstatus-ablage.mjs";
import { freigegebeneUnterlagen } from "../server/lib/vertragsannahme.mjs";
import * as L from "../server/lib/loeschregeln.mjs";
import * as AUF from "../server/lib/aufbewahrung.mjs";
import * as SL from "../server/lib/standortloeschung.mjs";
import * as LB from "../server/lib/loeschbuch.mjs";
import * as LL from "../server/lib/loeschlauf.mjs";
import * as MB from "../server/lib/modul-berichtigung.mjs";
import * as MS from "../server/lib/modulschreibwege.mjs";
import * as AUSK from "../server/lib/auskunft.mjs";
import * as PND from "../server/lib/plan-nachtrag-daten.mjs";
import * as SZ from "../server/lib/supportzugriff.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import * as C from "../server/lib/codes.mjs";
import * as K from "../server/lib/konten.mjs";
import * as WB from "../server/lib/widerrufbuch.mjs";
import * as R from "../server/lib/rechte.mjs";
import {
  LOESCH_LOG_KOPF_SCHLUESSEL,
  LOESCH_PRAEFIX_LOG,
  LoeschkontrolleFehler,
  erzeugeKiLoeschkontrolle,
  pruefeProtokollKette,
} from "../server/lib/ki-loeschkontrolle.mjs";
import {
  KI_LOESCHKONTROLLE_BASIS,
  kiLoeschkontrolleBehandeln,
} from "../server/funktionen/ki-loeschkontrolle.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = ["pfeffer", "nur-zum-pruefen", "surge-w06", "0123456789abcdef"].join("-");
const HEUTE = "2026-12-20";
const TAG2 = "2026-12-21";
const AB1 = "2027-02-01";
const AB2 = "2027-03-10";
const T0 = Date.UTC(2026, 11, 20, 10, 0, 0);
const GRUND1 = "Synthetische Prüfung der Datenschutzstelle für Regelbestätigung.";
const GRUND2 = "Synthetische Rückstufung der Aufbewahrungsregel auf vorläufig.";
const RECHT = {
  quelle: "Synthetische Prüfstelle",
  fundstelle: "Prüfvermerk SURGE-W06",
  fassung: "1",
  geprueftAm: "2026-12-19",
};

let tempDirs = [];
let altEnv = {};

async function neuesVerz(kuerzel) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-w06-${kuerzel}-`));
  tempDirs.push(d);
  return d;
}

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async setJSON(key, val) {
      daten.set(key, structuredClone(val));
    },
    async delete(key) {
      daten.delete(key);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...daten.keys()]
          .filter((k) => k.startsWith(prefix))
          .sort()
          .map((key) => ({ key })),
      };
    },
  };
}

function registerPaarBauen(name = "uebergaben") {
  const a1 = RR.antragPruefen(
    { name, status: "bestaetigt", monate: null, begruendung: GRUND1, rechtsgrundlage: RECHT, gueltigAb: AB1 },
    { register: RR.registerLeer(), regeln: L.LOESCHREGELN, heute: HEUTE },
  ).antrag;
  const v1 = RR.auswirkungsvorschau([], a1, { regeln: L.LOESCHREGELN, heute: HEUTE });
  const r1 = RR.aenderungAnwenden(RR.registerLeer(), a1, v1, {
    regeln: L.LOESCHREGELN,
    heute: HEUTE,
    durch: "betreiber-w06",
  }).register;

  const a2 = RR.antragPruefen(
    { name, status: "vorlaeufig", monate: null, begruendung: GRUND2, rechtsgrundlage: null, gueltigAb: AB2 },
    { register: r1, regeln: L.LOESCHREGELN, heute: TAG2 },
  ).antrag;
  const v2 = RR.auswirkungsvorschau([], a2, { regeln: L.LOESCHREGELN, heute: TAG2 });
  const r2 = RR.aenderungAnwenden(r1, a2, v2, {
    regeln: L.LOESCHREGELN,
    heute: TAG2,
    durch: "betreiber-w06",
  }).register;
  return { r1, r2 };
}

beforeAll(() => {
  ZF.wiederherstellungEpocheQuelle(async () => "w06-epoche-1");
});

afterAll(() => {
  ZF.wiederherstellungEpocheQuelle(undefined);
});

beforeEach(() => {
  altEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_LOESCHBUCH: process.env.CENTRIC_LOESCHBUCH,
    CENTRIC_BERICHTIGUNG_NACHTRAG: process.env.CENTRIC_BERICHTIGUNG_NACHTRAG,
  };
  delete process.env.CENTRIC_ZUSTAND;
  delete process.env.CENTRIC_LOESCHBUCH;
  delete process.env.CENTRIC_BERICHTIGUNG_NACHTRAG;
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ABLAGE = "dateien";
});

afterEach(async () => {
  LB.loeschbuchErfassungSetzen(undefined);
  LB.loeschbuchVergessen();
  for (const [k, v] of Object.entries(altEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const d of tempDirs.splice(0)) {
    await rm(d, { recursive: true, force: true });
  }
});

/* ==========================================================================
   1. Hard-Gates & geschlossene DSGVO-Schranken
   ========================================================================== */
describe("1. SURGE-W06: Hard-Gate-Invarianten bleiben strikt geschlossen", () => {
  it("LOESCHWIRKUNG_FREIGEGEBEN=false, REGELREGISTER_WIRKSAM=false und abhängige Gates bleiben zu", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(freigegebeneUnterlagen()).toBeNull();
    expect(AUF.datenschutzModus({})).toBe("vorschau");

    const dsQuelltext = await readFile(path.join(WURZEL, "src/ansichten/datenschutz.jsx"), "utf8");
    expect(dsQuelltext).toContain("export const ART17_VORZEITIG_FREIGEGEBEN = false;");

    const { r1 } = registerPaarBauen();
    expect(RR.wirksameRegeln(L.LOESCHREGELN, r1, AB1)).toBe(L.LOESCHREGELN);
  });
});

/* ==========================================================================
   2. Regelregister & externer Hash-Anker (Fail-Closed, Symlink, Stichtag, Store)
   ========================================================================== */
describe("2. SURGE-W06: Regelregister & externer Hash-Anker", () => {
  it("sperrt fail-closed bei gesetztem CENTRIC_ZUSTAND ohne gültiges CENTRIC_PFEFFER; explizites opt.pfeffer funktioniert", async () => {
    const daten = await neuesVerz("rr-pf-d");
    const zustand = await neuesVerz("rr-pf-z");
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    const store = speicherAttrappe();
    const { r1 } = registerPaarBauen();

    await RRA.registerSchreiben(store, r1, { mitAnker: true, pfeffer: PFEFFER });

    for (const leer of [undefined, "", "   "]) {
      if (leer === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = leer;

      await expect(RR.registerAnkerPfad()).rejects.toThrow(RR.RegelregisterAnkerFehler);
      await expect(RRA.registerSchreiben(store, r1, { mitAnker: true })).rejects.toThrow(RR.RegelregisterAnkerFehler);
      const gelesen = await RRA.registerLesen(store, { mitAnker: true });
      expect(gelesen.ok).toBe(false);
      expect(gelesen.grund).toMatch(/CENTRIC_PFEFFER/);

      const mitExplizit = await RRA.registerLesen(store, { mitAnker: true, pfeffer: PFEFFER });
      expect(mitExplizit).toMatchObject({ ok: true, verankert: true });
    }
  });

  it("weist Symlink-Ankerdateien (Symlink-Rollback-Angriff) fail-closed ab", async () => {
    const zustand = await neuesVerz("rr-sym-z");
    const fremd = await neuesVerz("rr-sym-alt");
    const store = speicherAttrappe();
    const { r1, r2 } = registerPaarBauen();

    // Alter Ankerstand (anzahl 1) liegt außerhalb, aktueller Anker (anzahl 2) wird durch Symlink ersetzt
    const altAnkerPfad = path.join(fremd, "alt-anker.json");
    await RR.registerAnkerSchreiben(r1, { ankerPfad: altAnkerPfad, pfeffer: PFEFFER });
    await RRA.registerSchreiben(store, r2, { zustandVerz: zustand, pfeffer: PFEFFER });

    const echtAnkerPfad = path.join(zustand, RR.REGISTER_ANKER_DATEI);
    await rm(echtAnkerPfad, { force: true });
    await symlink(altAnkerPfad, echtAnkerPfad);
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r1);

    await expect(RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(RR.RegelregisterAnkerFehler);
    const gelesen = await RRA.registerLesen(store, { zustandVerz: zustand, pfeffer: PFEFFER });
    expect(gelesen.ok).toBe(false);
  });

  it("wirksameVersion & wirksameRegeln({ wirksam: true }) aktivieren bei ungültigem Stichtag keine künftigen Regeln", () => {
    const { r1 } = registerPaarBauen();
    const anker = RR.registerAnkerErzeugen(r1, { pfeffer: PFEFFER });

    for (const kaputtTag of ["ungueltig", "heute", "2026-02-29", "9999-99-99", "", null, undefined]) {
      expect(RR.wirksameVersion(r1, "uebergaben", /** @type {any} */ (kaputtTag))).toBeNull();
      expect(() =>
        RR.wirksameRegeln(L.LOESCHREGELN, r1, /** @type {any} */ (kaputtTag), {
          wirksam: true,
          anker,
          pfeffer: PFEFFER,
        }),
      ).toThrow(RR.RegelregisterAnkerFehler);
    }
  });

  it("registerSchreiben (mitAnker) überschreibt weder ein beschädigtes noch ein längeres/abweichendes Register in der Ablage", async () => {
    const zustand = await neuesVerz("rr-monoton");
    const store = speicherAttrappe();
    const { r1, r2 } = registerPaarBauen();

    // 1. Beschädigtes Register in der Ablage darf bei aktivem Ankerweg nie still überschrieben werden
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, { format: 1, regeln: "kaputt", historie: [] });
    await expect(RRA.registerSchreiben(store, r1, { zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(
      RR.RegelregisterAnkerFehler,
    );

    // 2. Längeres Register in der Ablage ohne vorhandene Ankerdatei darf nicht auf r1 zurückgerollt und neu verankert werden
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r2);
    await expect(RRA.registerSchreiben(store, r1, { zustandVerz: zustand, pfeffer: PFEFFER })).rejects.toThrow(
      RR.RegelregisterAnkerFehler,
    );
    expect((await store.get(RRA.REGISTER_SCHLUESSEL)).historie).toHaveLength(2);
    expect(await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER })).toBeNull();
  });
});

/* ==========================================================================
   3. Vertragsstatus-Ablage: nurImAnker-Löscherkennung, Symlink & Store-Monotonie
   ========================================================================== */
describe("3. SURGE-W06: Vertragsstatus-Ablage & Mandanten-Kennungsschutz", () => {
  it("erkennt aus dem Store gelöschte verankerte Verträge in vertraegeAuflisten und sperrt vertragsKennungenPruefen fail-closed (503)", async () => {
    const zustand = await neuesVerz("vt-missing");
    const store = speicherAttrappe();
    const opt = { zustandVerz: zustand, pfeffer: PFEFFER };

    const v1 = VS.vertragAnlegen({
      raum: "raum-a",
      mandantId: "betrieb-1",
      heute: HEUTE,
      durch: "betreiber-w06",
      kundenId: "K-1000",
      vertragsId: "V-1000",
    }).vertrag;
    const v2 = VS.vertragAnlegen({
      raum: "raum-b",
      mandantId: "betrieb-2",
      heute: HEUTE,
      durch: "betreiber-w06",
      kundenId: "K-2000",
      vertragsId: "V-2000",
    }).vertrag;

    await VA.vertragSchreiben(store, v1, opt);
    await VA.vertragSchreiben(store, v2, opt);

    // Solange beide da sind: unlesbar 0, Duplikat wird mit 409 erkannt
    expect(await VA.vertraegeAuflisten(store, opt)).toMatchObject({ unlesbar: 0 });
    expect(
      await VA.vertragsKennungenPruefen(store, { raum: "raum-c", mandantId: "betrieb-3", vertragsId: "v-1000" }, opt),
    ).toMatchObject({ ok: false, status: 409, code: "VERTRAGS_ID_VERGEBEN" });

    // Selektives Löschen von v1 aus der Ablage (Anker kennt weiterhin 2 Verträge!)
    await store.delete(VA.vertragSchluessel("raum-a", "betrieb-1"));

    const liste = await VA.vertraegeAuflisten(store, opt);
    expect(liste.vertraege).toHaveLength(1);
    expect(liste.unlesbar).toBe(1);

    // Eindeutigkeitsprüfung darf K-1000 / V-1000 NICHT freigeben, sondern muss 503 BESTAND_UNLESBAR liefern
    const pruef = await VA.vertragsKennungenPruefen(
      store,
      { raum: "raum-c", mandantId: "betrieb-3", kundenId: "K-1000", vertragsId: "V-1000" },
      opt,
    );
    expect(pruef).toMatchObject({ ok: false, status: 503, code: "BESTAND_UNLESBAR" });
  });

  it("weist Symlink-Vertragsanker und das Überschreiben beschädigter/längerer Vertragsdatensätze fail-closed ab", async () => {
    const zustand = await neuesVerz("vt-sym");
    const fremd = await neuesVerz("vt-alt");
    const store = speicherAttrappe();
    const opt = { zustandVerz: zustand, pfeffer: PFEFFER };

    const v1 = VS.vertragAnlegen({ raum: "raum-s", mandantId: "m-s", heute: HEUTE, durch: "betreiber-w06" }).vertrag;
    const v2 = VS.statusWechseln(v1, {
      nach: "aktiv",
      am: TAG2,
      heute: TAG2,
      durch: "betreiber-w06",
      vertragsbeginn: "2027-01-01",
    }).vertrag;

    // 1. Beschädigter oder längerer Stand im Store darf auch ohne Anker nicht durch v1 überschrieben werden
    await store.setJSON(VA.vertragSchluessel("raum-s", "m-s"), { kaputt: true });
    await expect(VA.vertragSchreiben(store, v1, opt)).rejects.toThrow();

    await store.setJSON(VA.vertragSchluessel("raum-s", "m-s"), v2);
    await expect(VA.vertragSchreiben(store, v1, opt)).rejects.toThrow();

    // 2. Regulär verankern, dann Ankerdatei durch Symlink auf alten Anker ersetzen
    await VA.vertragSchreiben(store, v2, opt);
    const altPfad = path.join(fremd, "alt-vertrag-anker.json");
    await VA.vertragAnkerSchreiben(v1, { ankerPfad: altPfad, pfeffer: PFEFFER });

    const echtPfad = path.join(zustand, VA.VERTRAG_ANKER_DATEI);
    await rm(echtPfad, { force: true });
    await symlink(altPfad, echtPfad);

    await expect(VA.vertragAnkerLesen(opt)).rejects.toThrow(VA.VertragAnkerFehler);
    expect((await VA.vertragLesen(store, "raum-s", "m-s", opt)).ok).toBe(false);
  });
});

/* ==========================================================================
   4. KI-Löschkontrolle: Audit-Log-Hashkette, Key-ID, Fork-Schutz & CSV-Kopfzeile
   ========================================================================== */
describe("4. SURGE-W06: KI-Löschkontrolle Audit-Log-Hashkette", () => {
  const basisUebermittlung = (nr = 1) => ({
    id: `lk-w06-000${nr}`,
    anbieter: "ext-synth",
    modell: "m-synth-1",
    betriebHash: "abcdef0123456789",
    raumRef: "raum-w06-1",
    vorgangsRef: `vg-w06-000${nr}`,
    enthaeltKlarnamen: true,
    uebermitteltAm: T0,
    fristTage: 7,
  });

  it("erkennt Präfix-Kürzung mit Re-Hashing sowie Schlüssel-ID-Manipulation und setzt x-centric-kette-ok beim CSV-Export", async () => {
    const store = speicherAttrappe();
    const dienst = erzeugeKiLoeschkontrolle({ store, jetzt: () => T0 });
    await dienst.erfasseUebermittlung(basisUebermittlung(1));
    await dienst.erfasseUebermittlung(basisUebermittlung(2));
    await dienst.erfasseUebermittlung(basisUebermittlung(3));

    const okCsvResp = await kiLoeschkontrolleBehandeln(
      new Request(`http://127.0.0.1:3000${KI_LOESCHKONTROLLE_BASIS}/export?format=csv`, {
        headers: { host: "127.0.0.1:3000" },
      }),
      {
        store,
        dienst,
        bremsePruefen: false,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }),
      },
    );
    expect(okCsvResp.status).toBe(200);
    expect(okCsvResp.headers.get("x-centric-kette-ok")).toBe("true");

    // Präfix-Kürzung: Einträge 1 und 2 löschen, Eintrag 3 auf hashVorher = 0...0 umrechnen und kopf.hash anpassen
    const logKeys = [...store.daten.keys()].filter((k) => k.startsWith(LOESCH_PRAEFIX_LOG)).sort();
    expect(logKeys).toHaveLength(3);
    const e3 = structuredClone(store.daten.get(logKeys[2]));
    await store.delete(logKeys[0]);
    await store.delete(logKeys[1]);

    const { createHash } = await import("node:crypto");
    const kanonisch = (w) => {
      if (w === null || typeof w !== "object") return JSON.stringify(w);
      if (Array.isArray(w)) return `[${w.map(kanonisch).join(",")}]`;
      return `{${Object.keys(w).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(w[k])}`).join(",")}}`;
    };
    const { hash: _alt, ...ohneHash } = e3;
    void _alt;
    ohneHash.hashVorher = "0".repeat(64);
    const neuHash = createHash("sha256").update(`ki-lk-log-v1|${kanonisch(ohneHash)}`).digest("hex");
    const e3Manip = { ...ohneHash, hash: neuHash };
    await store.setJSON(logKeys[2], e3Manip);
    await store.setJSON(LOESCH_LOG_KOPF_SCHLUESSEL, { version: 1, hash: neuHash, seq: 3 });

    expect(pruefeProtokollKette([e3Manip]).ok).toBe(false);
    const expTampered = await dienst.exportiereProtokoll({ format: "json" });
    expect(expTampered.ketteOk).toBe(false);

    const badCsvResp = await kiLoeschkontrolleBehandeln(
      new Request(`http://127.0.0.1:3000${KI_LOESCHKONTROLLE_BASIS}/export?format=csv`, {
        headers: { host: "127.0.0.1:3000" },
      }),
      {
        store,
        dienst,
        bremsePruefen: false,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }),
      },
    );
    expect(badCsvResp.headers.get("x-centric-kette-ok")).toBe("false");

    // Schlüssel-ID-Spoofing (Blob-Key passt nicht zu eintrag.id) → KI_LK_SPEICHER
    await store.delete(logKeys[2]);
    await store.setJSON(`${LOESCH_PRAEFIX_LOG}0001797760800-000001-deadbeef`, e3Manip);
    await expect(dienst.exportiereProtokoll({ format: "json" })).rejects.toThrow(LoeschkontrolleFehler);
  });

  it("hält Sequenznummern und Hashkette nach transientem Kopf-Schreibfehler lückenlos und unverzweigt", async () => {
    const store = speicherAttrappe();
    let blockiereKopfEinmal = false;
    const origSet = store.setJSON.bind(store);
    store.setJSON = async (k, v) => {
      if (blockiereKopfEinmal && k === LOESCH_LOG_KOPF_SCHLUESSEL) {
        blockiereKopfEinmal = false;
        throw new Error("Kopf-Schreibfehler");
      }
      return origSet(k, v);
    };

    const dienst = erzeugeKiLoeschkontrolle({ store, jetzt: () => T0 });
    await dienst.erfasseUebermittlung(basisUebermittlung(1));

    // Zweiter Vorgang scheitert beim Fortschreiben von LOESCH_LOG_KOPF_SCHLUESSEL → Waisen-Log muss abgeräumt werden
    blockiereKopfEinmal = true;
    await expect(dienst.erfasseUebermittlung(basisUebermittlung(2))).rejects.toThrow("Kopf-Schreibfehler");

    // Dritter Vorgang muss lückenlos mit seq=2 fortsetzen, ohne dass eine Waise die Kette spaltet
    await dienst.erfasseUebermittlung(basisUebermittlung(3));
    const exp = await dienst.exportiereProtokoll({ format: "json" });
    expect(exp.ketteOk).toBe(true);
    const parsed = JSON.parse(exp.daten);
    expect(parsed.eintraege).toHaveLength(2);
    expect(pruefeProtokollKette(parsed.eintraege)).toEqual({ ok: true, fehlerIndex: null });
  });
});

/* ==========================================================================
   5. Löschbuch (Art. 17): Restore-Replay & ausnahmeFreigeben-Fail-Closed
   ========================================================================== */
describe("5. SURGE-W06: Löschbuch Art.-17-Restore-Vollständigkeit & Ausnahme-Guards", () => {
  it("bestandBereinigen & raumFreigabe räumen nach Restore auch abgewiesene Stempel, Bereichsprotokoll-Kennungen und Personen-Sideblobs", async () => {
    const daten = await neuesVerz("lb-d");
    const zustand = await neuesVerz("lb-z");
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_PFEFFER = PFEFFER;
    process.env.CENTRIC_LOESCHBUCH = "true";
    LB.loeschbuchErfassungSetzen(true);

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const MB_MAIL = await import("../server/lib/mailbestaetigung.mjs");
    const AS = await import("../server/lib/aenderungsstand.mjs");
    const { BEREICH_PROTOKOLL_ART, BEREICH_LUECKE_ART } = await import("../server/lib/branchenmodule.mjs");

    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "r-w06-restore";

    const altBestand = {
      version: 9,
      stand: 1,
      mandanten: [
        {
          id: "m1",
          name: "Haus Synth",
          personen: [
            {
              id: "person-klar-a1",
              vorname: "Alex",
              nachname: "Synthetisch",
              email: "alex@example.invalid",
              rolle: "mitarbeiter",
              austritt: "2024-01-31",
            },
            { id: "l1", vorname: "Leit", nachname: "Person", rolle: "leitung" },
          ],
          abweichungen: {},
          erfassung: {},
          einstempeln: {},
          monatsabschluss: {
            "2026-10": {
              abgeschlossen: true,
              abgewiesen: [{ personId: "person-klar-a1", datum: "2026-10-05", art: "start", zeit: "06:02" }],
              abgewiesenGezaehlt: { "person-klar-a1": 2, l1: 1 },
            },
          },
          einstellungen: {
            modulprotokoll: [
              {
                art: BEREICH_PROTOKOLL_ART,
                modul: "bereichsplan",
                am: "2026-10-05T08:00:00.000Z",
                von: "person-klar-a1",
                einheit: "e1",
                anzahl: 1,
                zuordnungen: [
                  { person: "person-klar-a1", tag: "2026-10-05", vorher: null, nachher: "b1" },
                  { person: "l1", tag: "2026-10-05", vorher: null, nachher: "b2" },
                ],
              },
              {
                art: BEREICH_LUECKE_ART,
                modul: "bereichsplan",
                am: "2026-10-06T08:00:00.000Z",
                rolle: "leitung",
                von: "person-klar-a1",
                anzahl: 1,
              },
            ],
          },
        },
      ],
    };

    // 1. Reine Prüfung von bestandBereinigen für Art. 17 Einzelanonymisierung (art: "person")
    const buch = LB.loeschbuchNeu();
    LB.eintragAnhaengen(buch, { art: "person", raum, mandantId: "m1", personId: "person-klar-a1" }, HEUTE, PFEFFER);
    const rein = LB.bestandBereinigen(buch, structuredClone(altBestand), raum, {
      raeumen: SL.raeumen,
      anonymisiere: AUF.anonymisiere,
      pfeffer: PFEFFER,
    });
    const mRein = rein.bestand.mandanten[0];
    expect(mRein.personen[0].anonym).toBe(true);
    expect(mRein.monatsabschluss["2026-10"].abgewiesen).toBeUndefined();
    expect(mRein.monatsabschluss["2026-10"].abgewiesenGezaehlt).toEqual({ l1: 1 });
    expect(JSON.stringify(mRein.einstellungen.modulprotokoll)).not.toContain("person-klar-a1");
    expect(mRein.einstellungen.modulprotokoll[0].zuordnungen[0].person.startsWith(MS.PSEUDONYM_PRAEFIX)).toBe(true);
    expect(mRein.einstellungen.modulprotokoll[1].von.startsWith(MS.PSEUDONYM_PRAEFIX)).toBe(true);

    // 2. Vollständiger Restore-Durchlauf mit Side-Blobs (mailbest & aenderungsstand)
    await B.bestandSchreiben(store, raum, structuredClone(altBestand), { durch: "Seed" });
    await store.setJSON(`mailbest:${raum}:m1:dummy`, { adresse: "x", am: HEUTE });
    // Echte Schlüssel über die Modulhelfer anlegen und prüfen, dass raumFreigabe sie nach Restore entfernt
    const { createHash } = await import("node:crypto");
    const hPid = createHash("sha256").update("person-klar-a1").digest("hex").slice(0, 24);
    await store.setJSON(`mailbest:${raum}:m1:${hPid}`, { adresse: "abc", am: HEUTE });
    await store.setJSON(`mailbestcode:${raum}:m1:${hPid}`, { hash: "def", ablauf: T0 + 60_000 });
    await store.setJSON(AS.standSchluessel(raum, "person-klar-a1"), {
      v: AS.STAND_VERSION,
      raum,
      person: "person-klar-a1",
      betrieb: "m1",
      art: "eigen",
      am: "2026-12-01T10:00:00.000Z",
    });
    await store.setJSON(AS.standSchluessel(raum, "fremd-mandant-p"), {
      v: AS.STAND_VERSION,
      raum,
      person: "fremd-mandant-p",
      betrieb: "m2",
      art: "eigen",
      am: "2026-12-01T10:00:00.000Z",
    });
    void MB_MAIL;

    // Löschung im Buch vermerken, dann alten Stand ohne Stand-Marke einspielen (simulierter Backup-Restore)
    await LB.loeschungenVermerken(store, [{ art: "person", raum, mandantId: "m1", personId: "person-klar-a1" }]);
    await store.delete(LB.LOESCHBUCH_STAND(raum));

    const fg = await LB.raumFreigabe(store, raum, { ms: T0 });
    expect(fg).toMatchObject({ frei: true });
    expect(await store.get(`mailbest:${raum}:m1:${hPid}`, { type: "json" })).toBeNull();
    expect(await store.get(`mailbestcode:${raum}:m1:${hPid}`, { type: "json" })).toBeNull();
    expect(await store.get(AS.standSchluessel(raum, "person-klar-a1"), { type: "json" })).toBeNull();
    // Anderer Betrieb (m2) bleibt isoliert unberührt
    expect(await store.get(AS.standSchluessel(raum, "fremd-mandant-p"), { type: "json" })).not.toBeNull();
  });

  it("ausnahmeFreigeben weist ersetzte, abgelaufene und widerrufene Betreibercodes ab; loeschbuchLesen sperrt Symlinks", async () => {
    const daten = await neuesVerz("lb-aus-d");
    const zustand = await neuesVerz("lb-aus-z");
    const fremd = await neuesVerz("lb-aus-fremd");
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_PFEFFER = PFEFFER;

    const { getStore } = await import("../server/lib/ablage.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });

    async function betreiberMit2fa(code, extra = {}, ms = T0) {
      const schl = C.ablageSchluessel(code);
      await K.kontoSchreiben(store, schl, {
        name: "Betreiber W06",
        bestand: "r-op",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-01-01T00:00:00.000Z",
        ...extra,
      });
      const zfId = BZ.betreiberZweifaktorId(schl);
      const beg = await ZF.zweifaktorBeginnen(store, zfId, "W06");
      const sec = ZF.base32Dekodieren(beg.geheimnis);
      await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(sec, ZF.schrittZu(ms)), ms);
      return { schl, sec };
    }

    const stepNext = T0 + 30_000;
    const { sec: secErsetzt } = await betreiberMit2fa("W06-OP-ERSETZT-1", { ersetztDurch: "neuer-key" });
    const { sec: secAbgel } = await betreiberMit2fa("W06-OP-ABGELAUF-2", { laeuftAb: "2026-12-19" });
    const { schl: schlWider, sec: secWider } = await betreiberMit2fa("W06-OP-WIDERRUF-3");
    await WB.widerrufen(store, [schlWider], "test-widerruf");

    for (const [code, sec] of [
      ["W06-OP-ERSETZT-1", secErsetzt],
      ["W06-OP-ABGELAUF-2", secAbgel],
      ["W06-OP-WIDERRUF-3", secWider],
    ]) {
      const totp = ZF.hotp(/** @type {Buffer} */ (sec), ZF.schrittZu(stepNext));
      const res = await LB.ausnahmeFreigeben({
        store,
        raum: "raum-gesperrt",
        betreiberCode: /** @type {string} */ (code),
        zweifaktor: totp,
        grund: "Begründete Notfallprüfung W06",
        ms: stepNext,
      });
      expect(res.ok, String(code)).toBe(false);
      expect(res.grund).toBe("betreibercode");
    }

    // Symlink als loeschungen.json wird abgewiesen
    const altBuch = path.join(fremd, "alt-loeschungen.json");
    await writeFile(altBuch, "{}");
    await symlink(altBuch, path.join(zustand, LB.LOESCHBUCH_DATEI));
    await expect(LB.loeschbuchLesen(zustand, { pfeffer: PFEFFER })).rejects.toThrow(LB.LoeschbuchFehler);
  });
});

/* ==========================================================================
   6. Art. 16 Objekt-Kanonisierung, Löschlauf-Kategorien & Mandanten-/Leer-ID-Guards
   ========================================================================== */
describe("6. SURGE-W06: Art. 16 Kanonisierung, Löschlauf-Kategorien & Mandanten-Isolation", () => {
  it("Art. 16 Objekt-Nachtrag (Postenwechsel): Schlüsselreihenfolge bricht weder gewöhnliches Speichern noch Überholungslogik", () => {
    const EIN = "2026-10-01T08:00:00.000Z";
    const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
    const AN = { an: true, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
    const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: AUS } });
    const m0 = g.mandanten[0];
    const zelle = "a1|2026-04-06";
    m0.abweichungen = { ...m0.abweichungen, [zelle]: "F" };
    m0.objekte = [
      {
        id: "ob1",
        name: "Werk",
        posten: [
          { id: "po1", name: "Tor", soll: { F: 1 } },
          { id: "po2", name: "Halle", soll: { F: 1 } },
        ],
      },
    ];
    m0.postenPlan = { [zelle]: "po1" };

    const wechselA = [{ posten: "po1" }, { ab: "10:00", posten: "po2" }];
    const wechselUmgekehrt = [{ posten: "po1" }, { posten: "po2", ab: "10:00" }];

    const r = MB.berichtigungAnwenden(
      m0,
      {
        modul: "posten",
        feld: "postenPlan",
        schluessel: zelle,
        wert: wechselA,
        grund: "art16",
        aktenzeichen: "DS-2026-601",
      },
      { id: "mb-w06-1", jetzt: "2026-12-20T10:00:00.000Z", von: "l1" },
    );
    expect("mandant" in r).toBe(true);
    const mBerichtigt = /** @type {any} */ (r).mandant;

    // 1. Gleicher Wert mit gedrehter Schlüsselreihenfolge gilt als BERICHTIGUNG_UNVERAENDERT
    const doppelt = MB.berichtigungAnwenden(
      mBerichtigt,
      {
        modul: "posten",
        feld: "postenPlan",
        schluessel: zelle,
        wert: wechselUmgekehrt,
        grund: "art16",
        aktenzeichen: "DS-2026-602",
      },
      { id: "mb-w06-2", jetzt: "2026-12-20T10:05:00.000Z", von: "l1" },
    );
    expect(doppelt).toMatchObject({ status: 409, code: "BERICHTIGUNG_UNVERAENDERT" });

    // 2. Client schickt bei ausgeschaltetem Modul denselben Postenwechsel mit gedrehter Schlüsselreihenfolge zurück → kein 403!
    process.env.CENTRIC_BERICHTIGUNG_NACHTRAG = "true";
    const bestandAus = { ...g, mandanten: [mBerichtigt] };
    const clientPayload = structuredClone(R.bestandFuerAntwort(bestandAus, SITZUNGEN.LT));
    clientPayload.mandanten[0].postenPlan[zelle] = wechselUmgekehrt;
    clientPayload.mandanten[0].name = "Umbenannt ohne Moduländerung";
    const zusammen = R.zusammenfuehren(bestandAus, clientPayload, SITZUNGEN.LT);
    expect(zusammen.verweigert).toBeUndefined();
    expect(zusammen.mandanten[0].postenPlan[zelle]).toBe("po1"); // Original bleibt byte-gleich!

    // 3. Bei wieder eingeschaltetem Modul überholt gedrehte Schlüsselreihenfolge den Nachtrag NICHT fälschlich
    const mWiederAn = {
      ...mBerichtigt,
      einstellungen: { ...mBerichtigt.einstellungen, branchenmodule: { posten: AN } },
    };
    expect(
      MB.berichtigungenUeberholtDurch(mWiederAn, { ...mWiederAn, postenPlan: { [zelle]: wechselUmgekehrt } }, { an: true }),
    ).toEqual([]);
  });

  it("POST /api/modul-berichtigung weist Platzhalter-, Intelligence- und leere Personen-Sitzungen mit 403 ab", async () => {
    const datenVerz = await neuesVerz("mb-http-d");
    const zustandVerz = await neuesVerz("mb-http-z");
    process.env.CENTRIC_DATEN = datenVerz;
    process.env.CENTRIC_ZUSTAND = zustandVerz;
    process.env.CENTRIC_BERICHTIGUNG_NACHTRAG = "true";

    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const datenHandler = (await import("../server/funktionen/daten.mjs")).default;

    for (const extra of [{ platzhalter: true }, { intelligence: true }, { person: "" }]) {
      const s = await sitzungAnlegen(
        {
          bestand: "r-mb-guard",
          name: "Leitung Synth",
          rolle: "leitung",
          person: "l1",
          betrieb: 0,
          mandantId: "m1",
          einheit: null,
          ...extra,
        },
        3600_000,
      );
      const resp = await datenHandler(
        new Request("http://127.0.0.1:3000/api/modul-berichtigung", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            origin: "http://127.0.0.1:3000",
            "content-type": "application/json",
            authorization: `Bearer ${s.token}`,
          },
          body: JSON.stringify({
            mandantId: "m1",
            modul: "posten",
            feld: "postenPlan",
            schluessel: "a1|2026-04-06",
            wert: "po2",
            grund: "art16",
            aktenzeichen: "DS-2026-99",
            zweifaktor: "123456",
          }),
        }),
        {},
      );
      expect(resp.status, JSON.stringify(extra)).toBe(403);
      const body = await resp.json();
      expect(body.zweifaktor, JSON.stringify(extra)).toBeUndefined();
      expect(body.fehler, JSON.stringify(extra)).toMatch(/Leitung persönlich/);
    }
  });

  it("loeschlaufVorbereiten mit kategorien & nichtZuordenbar: falsche Bestätigung → veraltet; echte Bestätigung tastet abgewählte Kategorien nicht an", () => {
    const sichtM = {
      id: "m1",
      personen: [
        { id: "l1", vorname: "Leit", nachname: "Eins", rolle: "leitung" },
        { id: "a2", vorname: "Alt", nachname: "Zwei", rolle: "mitarbeiter", austritt: "2020-01-31" },
      ],
      abweichungen: { "l1|2022-01-10": "F" },
      erfassung: { "l1|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true } },
      einstempeln: {},
      abwesenheiten: [{ id: "ab1", personId: "l1", von: "2025-01-01", bis: "2025-01-02", grund: "Altgrund" }],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    };
    const rohM = {
      ...sichtM,
      erfassung: { "l1|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "intern" } },
    };
    const kette = {
      roh: rohM,
      eigen: (pid) => pid === "l1",
      entscheidend: () => false,
      entscheidetAlt: true,
    };
    expect(LL.loeschlaufTeilplan(sichtM, HEUTE, kette, new Set(["stamm", "grund"]))).toEqual({ nichtZuordenbar: true });

    const vor = LL.loeschlaufVorbereiten({ mandanten: [sichtM] }, "m1", HEUTE, { vorschau: true, kategorien: ["plan"] }, kette, {
      teilweise: true,
    });
    expect("vorschau" in vor).toBe(true);
    expect(vor.bericht).toMatch(/nicht sicher einzeln/);

    // Falsche Bestätigungskennung muss veraltet melden (409), nicht still vorschau (200)!
    const falsch = LL.loeschlaufVorbereiten(
      { mandanten: [sichtM] },
      "m1",
      HEUTE,
      { bestaetigt: "0".repeat(32), kategorien: ["plan"] },
      kette,
      { teilweise: true },
    );
    expect("veraltet" in falsch).toBe(true);

    // Bestätigung mit vor.kennung darf NICHT unbemerkt stamm/grund miträumen
    const echt = LL.loeschlaufVorbereiten(
      { mandanten: [sichtM] },
      "m1",
      HEUTE,
      { bestaetigt: vor.kennung, kategorien: ["plan"] },
      kette,
      { teilweise: true },
    );
    expect("vorschau" in echt).toBe(false);
    expect("virtuell" in echt).toBe(true);
    if ("virtuell" in echt) {
      const mVirt = echt.virtuell.mandanten[0];
      expect(mVirt.personen.find((p) => p.id === "a2").anonym).not.toBe(true);
      expect(mVirt.abwesenheiten[0].grund).toBe("Altgrund");
    }
  });

  it("Mandanten- & Leer-ID-Isolation in protokollZurPerson, nachtraegeFuerAuskunft und supportAuditFuerMandant", async () => {
    // 1. protokollZurPerson: leere/fehlende raumKennung, mandantId oder personId liefert sofort [] ohne Leak
    let listAufrufe = 0;
    const spur = {
      list: async () => {
        listAufrufe++;
        return { blobs: [{ key: "2026-12-20/auskunft/1" }] };
      },
      get: async () => ({ zeit: "2026-12-20T10:00:00Z", art: "auskunft", zusatz: "Person " }),
    };
    expect(
      await AUSK.protokollZurPerson(spur, {
        raumKennung: undefined,
        mandantId: "m1",
        personId: "p1",
        einBetrieb: true,
        jetzt: new Date(T0),
      }),
    ).toEqual([]);
    expect(
      await AUSK.protokollZurPerson(spur, {
        raumKennung: "R1",
        mandantId: "m1",
        personId: "",
        einBetrieb: true,
        jetzt: new Date(T0),
      }),
    ).toEqual([]);
    expect(listAufrufe).toBe(0);

    // 2. nachtraegeFuerAuskunft: null/undefined/"" matcht keine "null|..."- oder "undefined|..."-Zellen
    const liste = [
      { k: "null|2026-12-01", alt: "F", neu: "S", am: "2026-12-10T08:00:00Z", von: "null", grund: "Leak" },
      { k: "undefined|2026-12-01", alt: "F", neu: "S", am: "2026-12-10T08:00:00Z", von: "l1", grund: "Leak" },
    ];
    for (const leerPid of [null, undefined, ""]) {
      expect(PND.nachtraegeFuerAuskunft(liste, /** @type {any} */ (leerPid), new Map())).toEqual([]);
    }

    // 3. supportAuditFuerMandant & supportAuditLesen: leere Mandanten-/Raumfilter liefern []; Symlink wird abgewiesen
    const zustand = await neuesVerz("sz-audit");
    const fremd = await neuesVerz("sz-fremd");
    await SZ.supportAuditSchreiben(
      { ereignis: "grant-erstellt", grantId: "g1", supportfallId: "SF-1", raum: "", mandantId: "", zweck: "Test" },
      { verz: zustand },
    );
    await SZ.supportAuditSchreiben(
      { ereignis: "grant-erstellt", grantId: "g2", supportfallId: "SF-2", raum: "r1", mandantId: "m1", zweck: "Test" },
      { verz: zustand },
    );
    expect(await SZ.supportAuditFuerMandant({ raum: "", mandantId: "", verz: zustand })).toEqual([]);
    expect(await SZ.supportAuditFuerMandant({ raum: "r1", mandantId: "", verz: zustand })).toEqual([]);
    expect(await SZ.supportAuditFuerMandant({ raum: "r1", mandantId: "m2", verz: zustand })).toEqual([]);
    expect(await SZ.supportAuditFuerMandant({ raum: "r1", mandantId: "m1", verz: zustand })).toHaveLength(1);

    const auditPfad = path.join(zustand, SZ.SUPPORT_AUDIT_DATEI);
    const fremdPfad = path.join(fremd, "alt.jsonl");
    await writeFile(fremdPfad, "");
    await rm(auditPfad, { force: true });
    await symlink(fremdPfad, auditPfad);
    await expect(SZ.supportAuditLesen({ verz: zustand })).rejects.toThrow(SZ.SupportzugriffFehler);
  });
});
