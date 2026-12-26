import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  baueQaBestand,
  qaSeedAusfuehren,
  zielPruefen,
  QA_ALLE_MODULE,
  QA_RAUM_STANDARD,
} from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";
import { pruefeObjekte, pruefePostenPlan } from "../server/lib/modul-posten.mjs";
import { pruefeWachbuchEintrag, wachbuchListe } from "../server/lib/modul-wachbuch.mjs";
import { objektberichtDaten } from "../server/lib/modul-objektbericht.mjs";
import { pruefeBereiche, pruefeBereichsPlan } from "../server/lib/modul-bereichsplan.mjs";
import { pruefePflegeNiveaus } from "../server/lib/modul-pflegequal.mjs";
import { pruefeBereitschaftStufe, pruefeBereitschaftEintrag } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefeGeteiltenDienst } from "../server/lib/modul-geteilterdienst.mjs";
import { pruefeFunktionsbereiche, pruefeFunktionsPlan } from "../server/lib/modul-funktionsdienst.mjs";
import { pruefeRotationEintrag } from "../server/lib/modul-rotation.mjs";
import { pruefeAnlage } from "../server/lib/modul-anlagen.mjs";
import { pruefeMaschinenKompetenz } from "../server/lib/modul-maschinenqual.mjs";
import { pruefeKontiModell } from "../server/lib/modul-kontimodelle.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandLesen } from "../server/lib/bestand.mjs";
import { alleKonten } from "../server/lib/konten.mjs";
import { s34aAktiv, s34aFehlt } from "../server/lib/s34a.mjs";
import { nachweisStand, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TESTDATEN = path.join(WURZEL, "werkzeug", "qa-abnahme", "testdaten");
const DEPLOY_QA = path.join(WURZEL, "deploy", "qa-abnahme");

const tempOrdner = [];
function neuerTempOrdner(prefix = "w62-qa-") {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempOrdner.push(dir);
  return dir;
}

afterEach(() => {
  while (tempOrdner.length) {
    rmSync(tempOrdner.pop(), { recursive: true, force: true });
  }
});

function parseCsvSemicolon(text) {
  const lines = text.trim().split(/\r?\n/);
  const headers = lines[0].split(";");
  return lines.slice(1).map((line) => {
    const cols = line.split(";");
    return Object.fromEntries(headers.map((h, i) => [h, cols[i] ?? ""]));
  });
}

describe("W62 QA-Seed & isolierte Testumgebung", () => {
  it("erzeugt deterministisch alle 7 Testbetriebe (0, 99, 199, 499, 1000, 75, 75 negativ) inkl. 12 Module valide", () => {
    const b1 = baueQaBestand({ stichtag: "2026-12-20" });
    const b2 = baueQaBestand({ stichtag: "2026-12-20" });
    expect(JSON.stringify(b1)).toBe(JSON.stringify(b2));
    expect(b1.mandanten).toHaveLength(7);

    const leer = b1.mandanten.find((m) => m.id === "qa-leer-2026");
    const basis = b1.mandanten.find((m) => m.id === "qa-sicherheit-99");
    const pflege = b1.mandanten.find((m) => m.id === "qa-pflege-199");
    const enterprise = b1.mandanten.find((m) => m.id === "qa-klinik-499");
    const industrie = b1.mandanten.find((m) => m.id === "qa-industrie-1000");
    const referenz = b1.mandanten.find((m) => m.id === "qa-referenz-75");
    const referenzNegativ = b1.mandanten.find((m) => m.id === "qa-referenz-75-negativ");

    expect(leer.personen).toHaveLength(0);
    expect(pflege.personen).toHaveLength(199);
    expect(pflege.tarif).toBe("pro");
    expect(pflege.preisversion).toBe("2026-12-19");
    expect(pflege.standorte).toHaveLength(2);
    expect(pflege.qaHinweis.tarif).toBe("pro");
    expect(pflege.qaHinweis.nettoMonatVorbereitet).toBe(199);
    expect(pflege.qaHinweis.mitarbeiterMax).toBe(200);
    expect(pflege.qaHinweis.mitarbeiterMaxProStandort).toBe(100);
    expect(pflege.qaHinweis.standortVerteilung).toEqual([100, 99]);
    expect(modulAktiv(pflege, "pflegequal")).toBe(true);
    expect(modulAktiv(pflege, "bereichsplan")).toBe(true);
    expect(industrie.personen).toHaveLength(1000);
    expect(industrie.standorte).toHaveLength(5);
    expect(referenz.personen).toHaveLength(75);
    expect(referenz.einstellungen.sollWochenstunden).toBe(41);
    expect(referenz.personen.filter((p) => p.springer)).toHaveLength(5);
    expect(referenzNegativ).toBeTruthy();
    expect(referenzNegativ.personen).toHaveLength(75);
    expect(referenzNegativ.einstellungen.sollWochenstunden).toBe(41);
    expect(referenzNegativ.personen.filter((p) => p.springer)).toHaveLength(5);

    /* Testbetrieb Sicherheit — Basisbetrieb (99 MA) */
    expect(basis.name).toBe("CENTRIC QA – Sicherheit (99 MA)");
    expect(basis.tarif).toBe("basis");
    expect(basis.standorte).toHaveLength(1);
    expect(basis.personen).toHaveLength(99);
    expect(basis.personen.every((p) => p.status === "aktiv")).toBe(true);
    expect(basis.personen.every((p) => p.email.endsWith("@example.invalid"))).toBe(true);
    expect(basis.personen.filter((p) => p.rolle === "planer")).toHaveLength(2);
    expect(basis.personen.filter((p) => p.rolle === "leitung")).toHaveLength(1);
    expect(basis.personen.some((p) => p.teilzeit !== null)).toBe(true);
    expect(basis.personen.some((p) => p.teilzeit === null)).toBe(true);
    expect(basis.personen.some((p) => p.kontobuchungen.length > 0)).toBe(true);
    expect(basis.schichtmodelle.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(basis.freigaben)).toContain("2026-12");
    expect(basis.freigaben["2026-12"].stand).toBeTypeOf("number");
    expect(basis.freigaben["2026-12"].zeit).toBeTruthy();
    expect(basis.freigaben["2026-12"].durch).toBeTruthy();
    expect(Object.keys(basis.freigaben)).not.toContain("2027-01");
    expect(Object.keys(basis.abweichungen).some((k) => k.endsWith("|2027-01-15"))).toBe(true);
    expect(basis.anfragen.filter((a) => a.status === "offen").length).toBeGreaterThanOrEqual(3);
    for (const a of [...basis.anfragen, ...enterprise.anfragen]) {
      expect(["abwesenheit", "tausch", "einsatz"]).toContain(a.typ);
      expect(a.von).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (a.typ === "abwesenheit") expect(a.bis).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (a.typ === "tausch") expect(a.partnerAntwort).toBeTruthy();
    }
    expect(new Set(basis.abwesenheiten.map((a) => a.art)).size).toBeGreaterThanOrEqual(4);
    expect(basis.preisversion).toBe("2026-12-19");
    expect(basis.qaHinweis.preisversionVorbereitet).toBe("2026-12-19");
    expect(basis.qaHinweis.nettoMonatVorbereitet).toBe(79);
    expect(s34aAktiv(basis)).toBe(true);
    for (const p of basis.personen) {
      for (const da of basis.dienstarten) {
        expect(s34aFehlt(basis, p, da, (qid) => qualGueltig(basis, p, qid, "2026-12-20")), `${p.id}/${da.id}`).toBeNull();
      }
    }
    const basisPersonIds = new Set(basis.personen.map((p) => p.id));
    expect(Object.keys(basis.abweichungen).every((k) => basisPersonIds.has(k.split("|")[0]))).toBe(true);
    expect(basis.abwesenheiten.every((a) => basisPersonIds.has(a.personId))).toBe(true);
    expect(basis.anfragen.every((a) => basisPersonIds.has(a.personId) && (!a.partnerId || basisPersonIds.has(a.partnerId)))).toBe(true);
    expect(basis.nachrichten.every((n) => basisPersonIds.has(n.von))).toBe(true);
    expect(basis.personen.every((p) => (p.kontobuchungen || []).every((kb) => !kb.von || basisPersonIds.has(kb.von)))).toBe(true);

    /* Testbetrieb Klinik — Enterprisebetrieb (499 MA, alle 12 Module) */
    expect(enterprise.name).toBe("CENTRIC QA – Klinikbetrieb (499 MA)");
    expect(enterprise.tarif).toBe("enterprise");
    expect(enterprise.preisversion).toBe("2026-12-19");
    expect(enterprise.standorte).toHaveLength(4);
    expect(enterprise.personen).toHaveLength(499);
    expect(enterprise.personen.every((p) => p.status === "aktiv")).toBe(true);
    expect(enterprise.personen.every((p) => p.email.endsWith("@example.invalid"))).toBe(true);
    expect(enterprise.personen.filter((p) => p.rolle === "planer")).toHaveLength(6);
    expect(enterprise.personen.filter((p) => p.rolle === "leitung")).toHaveLength(1);
    expect(enterprise.monatsabschluss["2026-10"].abgeschlossen).toBe(true);
    expect(enterprise.monatsabschluss["2026-11"].abgeschlossen).toBe(true);
    expect(b1.rechnungen.length).toBeGreaterThanOrEqual(3);
    expect(b1.tarife.find((t) => t.id === "basis").grund).toBe(79);
    expect(b1.tarife.find((t) => t.id === "pro").grund).toBe(199);
    expect(b1.tarife.find((t) => t.id === "pro").mitarbeiterMax).toBe(200);
    expect(b1.tarife.find((t) => t.id === "pro").mitarbeiterMaxProStandort).toBe(100);
    expect(b1.tarife.find((t) => t.id === "enterprise").grund).toBe(379);

    /* Alle 12 Branchenmodule aktiv */
    expect(QA_ALLE_MODULE).toHaveLength(12);
    for (const id of QA_ALLE_MODULE) {
      expect(modulAktiv(enterprise, id), `Modul ${id} muss aktiv sein`).toBe(true);
    }

    /* Alle 12 Module mit schema-validen Beispieldaten */
    expect(pruefeObjekte(enterprise.objekte)).toBeNull();
    expect(pruefePostenPlan(enterprise.postenPlan)).toBeNull();
    expect(Object.keys(enterprise.postenPlan).length).toBeGreaterThan(0);

    const wb = wachbuchListe(enterprise.wachbuch);
    expect(wb.length).toBeGreaterThanOrEqual(4);
    for (const e of wb) {
      expect(pruefeWachbuchEintrag(e, { objekte: enterprise.objekte, liste: wb })).toBeNull();
    }

    const bericht = objektberichtDaten(enterprise, {
      objektId: "obj-1",
      von: "2026-12-18",
      bis: "2026-12-20",
      zugriff: "voll",
      dienstzeit: () => [],
    });
    expect(bericht.tage).toHaveLength(3);
    expect(bericht.ereignisse.length).toBeGreaterThanOrEqual(2);

    expect(pruefeBereiche(enterprise.einheiten)).toBeNull();
    expect(pruefeBereichsPlan(enterprise.bereichsPlan)).toBeNull();
    expect(Object.keys(enterprise.bereichsPlan).length).toBeGreaterThan(0);

    expect(pruefePflegeNiveaus(enterprise.pflegeNiveaus, enterprise.qualifikationen)).toBeNull();
    expect(enterprise.pflegeNiveaus).toHaveLength(3);

    for (const s of enterprise.bereitschaftStufen) {
      expect(pruefeBereitschaftStufe(s, enterprise.bereitschaftStufen)).toBeNull();
    }
    for (const e of Object.values(enterprise.bereitschaft)) {
      expect(pruefeBereitschaftEintrag(e, enterprise.bereitschaftStufen)).toBeNull();
    }

    const gd = enterprise.dienstarten.find((d) => d.id === "GD");
    expect(gd).toBeTruthy();
    expect(pruefeGeteiltenDienst(gd)).toBeNull();
    expect(Object.values(enterprise.abweichungen).includes("GD")).toBe(true);

    expect(pruefeFunktionsbereiche(enterprise.funktionsbereiche)).toBeNull();
    expect(pruefeFunktionsPlan(enterprise.funktionsPlan)).toBeNull();
    expect(Object.keys(enterprise.funktionsPlan).length).toBeGreaterThan(0);

    const rot = Object.values(enterprise.rotationen);
    expect(rot).toHaveLength(3);
    for (const e of rot) {
      expect(pruefeRotationEintrag(e, { einheiten: enterprise.einheiten })).toBeNull();
    }

    expect(enterprise.betriebsmittel.filter((bm) => bm.art === "anlage")).toHaveLength(2);
    for (const bm of enterprise.betriebsmittel) {
      expect(pruefeAnlage(bm)).toBeNull();
    }

    expect(enterprise.kompetenzen.filter((k) => k.art === "geraet")).toHaveLength(3);
    for (const k of enterprise.kompetenzen) {
      expect(pruefeMaschinenKompetenz(k)).toBeNull();
    }
    expect(enterprise.personen.some((p) => p.kompetenzNachweise.length > 0)).toBe(true);

    const konti = enterprise.schichtmodelle.find((s) => s.id === "sm-e1");
    expect(pruefeKontiModell(konti)).toBeNull();
  });

  it("qa-referenz-75 plant real mit gültigen §-34a-Nachweisen; qa-referenz-75-negativ blockt fail-closed", () => {
    const b = baueQaBestand({ stichtag: "2026-12-20" });
    const referenz = b.mandanten.find((m) => m.id === "qa-referenz-75");
    const referenzNegativ = b.mandanten.find((m) => m.id === "qa-referenz-75-negativ");

    expect(s34aAktiv(referenz)).toBe(true);
    for (const p of referenz.personen) {
      expect(p.email.endsWith("@example.invalid")).toBe(true);
      for (const da of referenz.dienstarten) {
        expect(s34aFehlt(referenz, p, da, (qid) => qualGueltig(referenz, p, qid, "2026-12-20")), `${p.id}/${da.id}`).toBeNull();
      }
      for (const qid of p.qualifikationen) {
        expect(nachweisStand(referenz, p, qid, "2026-12-20").stand, `${p.id}/${qid}`).toBe("gueltig");
      }
    }
    const refPlan = mitTagesdatum("2026-12-20", () => planeVorschlag(referenz, "2027-01", { freigabe: true, sollOrientiert: true }));
    expect(refPlan.status).toBe("ok");
    expect(refPlan.gesetzt.length).toBeGreaterThan(0);
    expect(refPlan.rang.gesetz).toBe(0);
    expect(refPlan.rang.muss).toBe(0);

    expect(s34aAktiv(referenzNegativ)).toBe(true);
    let hatFehlend = false;
    let hatAbgelaufen = false;
    for (const p of referenzNegativ.personen) {
      expect(p.email.endsWith("@example.invalid")).toBe(true);
      for (const da of referenzNegativ.dienstarten) {
        expect(s34aFehlt(referenzNegativ, p, da, (qid) => qualGueltig(referenzNegativ, p, qid, "2026-12-20")), `${p.id}/${da.id}`).not.toBeNull();
      }
      for (const q of referenzNegativ.qualifikationen) {
        if (!p.qualifikationen.includes(q.id)) continue;
        const st = nachweisStand(referenzNegativ, p, q.id, "2026-12-20").stand;
        if (st === "fehlt") hatFehlend = true;
        if (st === "abgelaufen") hatAbgelaufen = true;
      }
    }
    expect(hatFehlend).toBe(true);
    expect(hatAbgelaufen).toBe(true);
    const negPlan = mitTagesdatum("2026-12-20", () => planeVorschlag(referenzNegativ, "2027-01", { freigabe: true, sollOrientiert: true }));
    expect(negPlan.status).toBe("ok");
    expect(negPlan.gesetzt).toHaveLength(0);
    expect(negPlan.offen.length).toBeGreaterThan(0);
    expect(negPlan.rang.gesetz).toBe(0);
  }, 30000);

  it("schreibt server-ladbaren Bestand (7 Betriebe) und exakt 10 isolierte Zugänge (chmod 600)", async () => {
    const dir = neuerTempOrdner("w62-store-");
    const datenDir = path.join(dir, "data");
    const zugaengeDatei = path.join(dir, "qa-zugaenge.json");

    const res = await qaSeedAusfuehren({
      ziel: datenDir,
      zugaenge: zugaengeDatei,
      stichtag: "2026-12-20",
    });

    expect(res.raum).toBe(QA_RAUM_STANDARD);
    expect(res.betriebe).toHaveLength(7);
    expect(res.betriebe.map((b) => b.mitarbeiter)).toEqual([0, 99, 199, 499, 1000, 75, 75]);
    expect(res.betriebe.find((b) => b.id === "qa-klinik-499").moduleAktiv).toBe(12);
    expect(res.kontenGesamt).toBe(10);

    const mode = statSync(zugaengeDatei).mode & 0o777;
    expect(mode).toBe(0o600);
    const z = JSON.parse(readFileSync(zugaengeDatei, "utf8"));
    const codes = z.zugaenge.map((e) => e.code);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes.every((c) => /^[A-Z2-9]{12}$/.test(c))).toBe(true);

    const vorherDaten = process.env.CENTRIC_DATEN;
    const vorherAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const store = getStore({ name: "centric", consistency: "strong" });
      const gelesen = await bestandLesen(store, QA_RAUM_STANDARD);
      const geladen = gelesen && gelesen.bestand;
      expect(geladen.mandanten).toHaveLength(7);
      expect(geladen.mandanten.map((m) => m.personen.length)).toEqual([0, 99, 199, 499, 1000, 75, 75]);

      const konten = await alleKonten(store);
      const betreiber = Object.values(konten).filter((k) => k.rolle === "betreiber");
      expect(betreiber).toHaveLength(1);
      expect(betreiber[0].bestand).toBe(QA_RAUM_STANDARD);
      expect(betreiber[0].mandantId).toBeNull();
      expect(Object.values(konten)).toHaveLength(10);
      expect(Object.values(konten).every((k) => k.bestand === QA_RAUM_STANDARD)).toBe(true);
    } finally {
      if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = vorherDaten;
      if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = vorherAblage;
    }
  });

  it("verweigert fail-closed Produktionspfade, Systempfade, Produktionshosts, nicht-leere Fremdordner und Repo-Zugangsdateien", () => {
    expect(zielPruefen({ ziel: "/opt/apps/centric-dienstplanung" }).ok).toBe(false);
    expect(zielPruefen({ ziel: "/opt/apps/centric-dienstplanung/data" }).ok).toBe(false);
    expect(zielPruefen({ ziel: "/opt/apps" }).ok).toBe(false);
    expect(zielPruefen({ ziel: "/" }).ok).toBe(false);
    expect(zielPruefen({ ziel: "" }).ok).toBe(false);
    expect(zielPruefen({ ziel: path.join(tmpdir(), "qa-host-check"), basisUrl: "https://centric-dienstplanung.de" }).ok).toBe(false);
    expect(zielPruefen({ ziel: path.join(tmpdir(), "qa-host-check"), basisUrl: "https://qa.centric-dienstplanung.de" }).ok).toBe(true);
    expect(zielPruefen({
      ziel: path.join(tmpdir(), "qa-repo-check"),
      zugaenge: path.join(WURZEL, "qa-zugaenge.json"),
    }).ok).toBe(false);

    const voll = neuerTempOrdner("w62-nonempty-");
    writeFileSync(path.join(voll, "bestehend.txt"), "nicht leer");
    expect(zielPruefen({ ziel: voll }).ok).toBe(false);
    expect(zielPruefen({ ziel: voll, ueberschreiben: true }).ok).toBe(false);
  });

  it("enthält parsebare synthetische Import-CSV/JSON-Testdaten inkl. erwarteter Dubletten und Konflikte", () => {
    const basisCsv = parseCsvSemicolon(readFileSync(path.join(TESTDATEN, "personal-basis-100-101.csv"), "utf8"));
    const basisJson = JSON.parse(readFileSync(path.join(TESTDATEN, "personal-basis-100-101.json"), "utf8"));
    expect(basisCsv).toHaveLength(2);
    expect(basisJson.datensaetze).toHaveLength(2);
    expect(basisCsv.map((r) => r.Personalnummer)).toEqual(["QAB-0100", "QAB-0101"]);

    const entCsv = parseCsvSemicolon(readFileSync(path.join(TESTDATEN, "personal-enterprise-500-501.csv"), "utf8"));
    const entJson = JSON.parse(readFileSync(path.join(TESTDATEN, "personal-enterprise-500-501.json"), "utf8"));
    expect(entCsv).toHaveLength(2);
    expect(entJson.datensaetze).toHaveLength(2);
    expect(entCsv.map((r) => r.Personalnummer)).toEqual(["QAE-0500", "QAE-0501"]);

    const einrCsv = parseCsvSemicolon(readFileSync(path.join(TESTDATEN, "personal-einrichtung-mit-konflikten.csv"), "utf8"));
    const einrJson = JSON.parse(readFileSync(path.join(TESTDATEN, "personal-einrichtung-mit-konflikten.json"), "utf8"));
    expect(einrCsv).toHaveLength(einrJson.datensaetze.length);
    /* Personalnummer-Dublette QAEI-0004 */
    expect(einrCsv.filter((r) => r.Personalnummer === "QAEI-0004")).toHaveLength(2);
    /* Namens-Dublette ohne Personalnummer */
    expect(einrCsv.filter((r) => r.Nachname === "OhneNummer" && r.Vorname === "Timo" && r.Personalnummer === "")).toHaveLength(2);
    /* Fehlende Pflichtfelder */
    expect(einrCsv.some((r) => r.Personalnummer === "QAEI-0008" && r.Nachname === "")).toBe(true);
    expect(einrCsv.some((r) => r.Personalnummer === "QAEI-0009" && r.Einheit === "")).toBe(true);
    /* Gemischte Rollen */
    expect(new Set(einrCsv.map((r) => r.Rolle))).toEqual(new Set(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]));
    /* Ausschließlich synthetische Mails */
    for (const r of [...basisCsv, ...entCsv, ...einrCsv]) {
      expect(r.Email.endsWith("@example.invalid")).toBe(true);
    }

    const planCsv = parseCsvSemicolon(readFileSync(path.join(TESTDATEN, "schichtplan-beispiel.csv"), "utf8"));
    const planJson = JSON.parse(readFileSync(path.join(TESTDATEN, "schichtplan-beispiel.json"), "utf8"));
    expect(planCsv).toHaveLength(planJson.eintraege.length);
    expect(new Set(planCsv.map((r) => r.Dienst))).toEqual(new Set(["F", "S", "N", "BD", "-"]));
    expect(planCsv.filter((r) => r.Personalnummer === "QAE-0021" && r.Datum === "2026-12-14")).toHaveLength(2);
  });

  it("deploy/qa-abnahme enthält keine echten Secrets oder Produktions-URLs", () => {
    const dateien = ["compose.yml", "Caddyfile.vorlage", "env.qa.beispiel", "qa-starten.sh", "qa-reset.sh", "qa-abschalten.sh", "RUNBOOK.md", "README.md"];
    const secretMuster = [
      /sk_live_[A-Za-z0-9]+/,
      /ghp_[A-Za-z0-9]{20,}/,
      /AKIA[0-9A-Z]{16}/,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    ];
    const prodUrlMuster = /https?:\/\/(www\.|app\.)?centric-dienstplanung\.de/i;

    for (const name of dateien) {
      const text = readFileSync(path.join(DEPLOY_QA, name), "utf8");
      for (const m of secretMuster) expect(m.test(text), `${name}: Secret-Treffer ${m}`).toBe(false);
      expect(prodUrlMuster.test(text), `${name}: Produktions-URL gefunden`).toBe(false);
    }
    const compose = readFileSync(path.join(DEPLOY_QA, "compose.yml"), "utf8");
    expect(compose).toContain("centric-qa-web");
    expect(compose).toContain("/opt/apps/centric-qa/data:/data");
    expect(compose).toContain("env_file: .env");
    expect(compose).not.toMatch(/^\s*CENTRIC_QA_MODUS:\s*["']?(1|true|an|on)/mi);
    expect(compose).not.toMatch(/-\s*\/opt\/apps\/centric-dienstplanung/);
    const caddy = readFileSync(path.join(DEPLOY_QA, "Caddyfile.vorlage"), "utf8");
    expect(caddy).toContain("noindex, nofollow");
    expect(caddy).toContain("31.70.142.71");
    const readme = readFileSync(path.join(DEPLOY_QA, "README.md"), "utf8");
    expect(readme).toContain("qa.centric-dienstplanung.de");
    expect(readme).toContain("staging.centric-dienstplanung.de");
    expect(readme).toContain("Betreiberfreigabe");
    const runbook = readFileSync(path.join(DEPLOY_QA, "RUNBOOK.md"), "utf8");
    expect(runbook).toContain("staging.centric-dienstplanung.de");
    expect(runbook).toContain("Betreiberfreigabe");
  });
});
