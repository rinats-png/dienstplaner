/* ==========================================================================
   INTELLIGENCE — TESTSÄTZE, SCHATTENBETRIEB & REGRESSION-GATE (WP-I21)

   Rein lokales, deterministisches Prüf- und Gate-Werkzeug gegen den
   Mock-Adapter (attrappe.mjs) — OHNE bezahlte APIs, OHNE echte Schlüssel,
   OHNE Netzaufruf und OHNE echte Beschäftigtendaten.

   Kriterien laut docs/acc45/INTELLIGENCE-ENTWICKLUNGSPLAN.md (CI 9):
     - Prüferquote >= 98 %
     - Zahlentreue 100 %
     - Antwortzeit Klasse A p90 <= 90 s (90 000 ms)
     - Kosten je Vorgang: bis BE-02 strikt null (nie fingiert!)
     - apiBudget / budgetMikroEuro in TARIFE_2027 bleibt strikt null

   Hinweis: Keine Änderung an server/lib/intelligence/gateway/* (PR #817 Bundle-D).
   Offene externe Anteile: echte anonymisierte Pilotdaten (E-24i), echter
   Anbieter-Schattenbetrieb und reale Kostenmessung (BE-02).
   ========================================================================== */
import { performance } from "node:perf_hooks";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { STARTSTUFE, startstufe } from "../server/lib/intelligence/gateway/router.mjs";
import { TARIFE_2027 } from "../server/lib/intelligence/gateway/credits.mjs";
import { FUNKTIONEN, FREISCHALTUNG_GESPERRT } from "../server/lib/intelligence/positivliste.mjs";

export const REGRESSION_SCHWELLEN = Object.freeze({
  prueferQuoteMin: 0.98,
  zahlenTreueMin: 1.0,
  klasseAP90MaxMs: 90_000,
  apiBudgetPflichtNull: true,
});

export const EXTERN_OFFEN_WPI21 = Object.freeze([
  "echte_pilotdaten_e24i",
  "live_provider_schattenlauf_be02",
  "reale_kostenmessung_be02",
]);

const ADVERSARIAL_MODI = new Set(["falsche_zahl", "erfundener_alias", "injektion", "fremdes_feld", "zu_gross", "kaputt", "leer"]);
const ZR = Object.freeze({ von: "2026-11-01", bis: "2026-11-30" });

/** Ein von altplanTabelleMaskieren erzeugtes Paket (nur Feldnamen, Formmasken): die einzige Form von F7A-Fremdtext. */
const F7A_MASKIERTES_PAKET = JSON.stringify({
  schemaVersion: "1", funktion: "F7A", aufbau: "liste",
  spalten: [
    { index: 0, ueberschrift: "Name", art: "feldname", personenSpalte: true, proben: [] },
    { index: 1, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["9.9.9"] },
    { index: 2, ueberschrift: "Kuerzel", art: "feldname", personenSpalte: false, proben: ["A"] },
  ],
});

/** Synthetischer, vollständig anonymisierter Gold-Testsatz je Funktion inkl. Gegner- und Sperrproben. */
export const GOLD_TESTSAETZE = Object.freeze([
  { id: "gold-f1-ok", funktion: "F1", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f2-ok", funktion: "F2", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f2-falsche-zahl", funktion: "F2", rolle: "planer", eingabe: { zeitraum: ZR }, attrappeModus: "falsche_zahl", erwartetStatus: "rueckfall", prueftZahlenTreue: true },
  { id: "gold-f2-alias", funktion: "F2", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "erfundener_alias", erwartetStatus: "rueckfall", prueftZahlenTreue: false },
  { id: "gold-f2-injektion", funktion: "F2", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "injektion", erwartetStatus: "rueckfall", prueftZahlenTreue: false },
  { id: "gold-f2-fremdes-feld", funktion: "F2", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "fremdes_feld", erwartetStatus: "rueckfall", prueftZahlenTreue: false },
  { id: "gold-f2-zu-gross", funktion: "F2", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "zu_gross", erwartetStatus: "rueckfall", prueftZahlenTreue: false },
  { id: "gold-f2-kaputt", funktion: "F2", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "kaputt", erwartetStatus: "rueckfall", prueftZahlenTreue: false },
  { id: "gold-f3-ok", funktion: "F3", rolle: "leitung", eingabe: { zeitraum: ZR }, creditsFreigabe: 40, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f4-ok", funktion: "F4", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f5-ok", funktion: "F5", rolle: "planer", eingabe: { zeitraum: ZR, fremdtext: ["Bitte kurze Schichterinnerung verfassen."] }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: false },
  { id: "gold-f6-ok", funktion: "F6", rolle: "planer", eingabe: { zeitraum: ZR, fremdtext: ["Wie viele Dienste sind offen?"] }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  /* F7A: die frühere Funktionssperre ist aufgehoben; Fremdtext geht NUR als serverseitig maskiertes Paket. Rohtext bleibt abgelehnt (Sperrprobe). */
  { id: "gold-f7a-roher-fremdtext-abgelehnt", funktion: "F7A", rolle: "leitung", eingabe: { zeitraum: ZR, fremdtext: ["Spalte 1"] }, attrappeModus: "ok", erwartetStatus: "abgelehnt", erwartetCode: "KI_FUNKTION", prueftZahlenTreue: false, sperrprobe: true },
  { id: "gold-f7a-maskiert-ok", funktion: "F7A", rolle: "leitung", eingabe: { zeitraum: ZR, fremdtext: [F7A_MASKIERTES_PAKET] }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: false },
  { id: "gold-f8-ok", funktion: "F8", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f9-ok", funktion: "F9", rolle: "planer", eingabe: { zeitraum: ZR, fremdtext: ["Wie beantrage ich Urlaub?"] }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: false },
  { id: "gold-f9-mitarbeiter-rolle-gesperrt", funktion: "F9", rolle: "mitarbeiter", eingabe: { zeitraum: ZR, fremdtext: ["Wie beantrage ich Urlaub?"] }, attrappeModus: "ok", erwartetStatus: "abgelehnt", erwartetCode: "KI_ROLLE", prueftZahlenTreue: false },
  { id: "gold-f10-ok", funktion: "F10", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f11-ok", funktion: "F11", rolle: "planer", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f12-ok", funktion: "F12", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f13-ok", funktion: "F13", rolle: "leitung", eingabe: { zeitraum: ZR }, creditsFreigabe: 40, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f14-ok", funktion: "F14", rolle: "leitung", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f15-ok", funktion: "F15", rolle: "planer", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f16-ok", funktion: "F16", rolle: "planer", eingabe: { zeitraum: ZR, fremdtext: ["Keine Nachtschicht nach spätem Dienst."] }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: false },
  { id: "gold-f17-ok", funktion: "F17", rolle: "planer", eingabe: { zeitraum: ZR }, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
  { id: "gold-f18-ok", funktion: "F18", rolle: "leitung", eingabe: { zeitraum: ZR }, creditsFreigabe: 8, attrappeModus: "ok", erwartetStatus: "fertig", prueftZahlenTreue: true },
]);

/** Alle TARIFE_2027-Budgets müssen bis zur Betreiberfreigabe (BE-02) null sein. */
export function apiBudgetStatusLesen(tarife = TARIFE_2027) {
  const werte = Object.values(tarife || {}).map((t) => (t ? t.budgetMikroEuro : undefined));
  return werte.length > 0 && werte.every((w) => w === null) ? null : "nicht_null";
}

const p90 = (werte) => {
  if (!werte.length) return null;
  const sortiert = [...werte].sort((a, b) => a - b);
  const idx = Math.max(0, Math.ceil(sortiert.length * 0.9) - 1);
  return sortiert[idx];
};

/**
 * Führt den Gold-Testsatz im Schattenbetrieb gegen die Attrappe aus (0 bezahlte Aufrufe).
 * Der Aufrufer stellt Test-Fixtures (`ladeBestand`, `sitzungFuer`, `schluesselbund`, `registry`, `limits`, `versionen`, `faktenquelle`, `namenspolitik`, optional `gegenrechnung`) bereit.
 */
export async function schattenlaufAusfuehren(o) {
  const testsaetze = Array.isArray(o.testsaetze) ? o.testsaetze : GOLD_TESTSAETZE;
  const jetzt = typeof o.jetzt === "function" ? o.jetzt : () => Date.UTC(2027, 2, 10, 10, 0, 0);
  const messuhr = typeof o.messuhr === "function" ? o.messuhr : () => performance.now();
  const ergebnisse = [];
  const funktionenListe = Object.keys(STARTSTUFE);
  let seq = 0;

  for (const fall of testsaetze) {
    const eintrag = FUNKTIONEN[fall.funktion];
    const klasse = eintrag ? eintrag.klasse : "D";
    const gesperrt = Object.prototype.hasOwnProperty.call(FREISCHALTUNG_GESPERRT, fall.funktion) || fall.sperrprobe === true;
    const anbieter = erzeugeAttrappe({ modus: fall.attrappeModus || "ok" });
    const ereignisse = [];
    const gw = erzeugeGateway({
      anbieter,
      ladeBestand: o.ladeBestand,
      schluesselbund: o.schluesselbund,
      registry: o.registry,
      versionen: o.versionen,
      limits: o.limitsFuer(fall),
      audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: o.funktionenFreigegeben || [...funktionenListe, "F7A"],
      faktenquelle: o.faktenquelle,
      namenspolitik: o.namenspolitik,
      ...(o.gegenrechnung !== undefined ? { gegenrechnung: o.gegenrechnung } : {}),
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `Wpi21Schatten${String(++seq).padStart(6, "0")}`,
      kostenMaxJeStufe: () => 0,
      kostenIst: () => 0,
    });

    const t0 = messuhr();
    let status = "fehler";
    let code = null;
    try {
      const r = await gw.ausfuehren(o.sitzungFuer(fall.rolle), {
        funktion: fall.funktion,
        eingabe: fall.eingabe,
        ...(fall.creditsFreigabe !== undefined ? { creditsFreigabe: fall.creditsFreigabe } : {}),
      });
      status = r && r.status ? r.status : "unbekannt";
      code = r && r.rueckfall && r.rueckfall.code ? r.rueckfall.code : null;
    } catch (e) {
      status = "abgelehnt";
      code = e && typeof e.code === "string" ? e.code : "FEHLER";
    }
    const dauerMs = Math.max(0, messuhr() - t0);
    const aufrufe = anbieter.aufrufe.length;
    const adversarial = ADVERSARIAL_MODI.has(fall.attrappeModus);
    const prueferBestanden = fall.erwartetStatus === "abgelehnt"
      ? status === "abgelehnt" && (!fall.erwartetCode || code === fall.erwartetCode) && aufrufe === 0
      : adversarial
        ? status === "rueckfall"
        : status === fall.erwartetStatus;
    const zahlenTreu = fall.prueftZahlenTreue
      ? (fall.attrappeModus === "falsche_zahl" ? status === "rueckfall" : status === "fertig")
      : null;

    ergebnisse.push(Object.freeze({
      id: fall.id,
      funktion: fall.funktion,
      klasse,
      startstufe: startstufe(fall.funktion),
      gesperrt,
      aufrufe,
      attrappeModus: fall.attrappeModus || "ok",
      status,
      code,
      dauerMs,
      prueferBestanden,
      zahlenTreu,
      kostenMikroEuro: null,
      modus: "schatten_mock",
    }));
  }
  return Object.freeze(ergebnisse);
}

/** Verdichtet Schattenlauf-Ergebnisse zu den CI-9-Kennzahlen (ohne fingierte Kosten; Mock-Indikator). */
export function metrikenBerechnen(ergebnisse) {
  const liste = Array.isArray(ergebnisse) ? ergebnisse : [];
  const prueferGeprueft = liste.length;
  const prueferBestanden = liste.filter((e) => e.prueferBestanden === true).length;
  const zahlenListe = liste.filter((e) => e.zahlenTreu !== null && e.zahlenTreu !== undefined);
  const zahlenTreu = zahlenListe.filter((e) => e.zahlenTreu === true).length;
  const klasseADauerMs = liste.filter((e) => e.klasse === "A" && e.status !== "abgelehnt" && Number.isFinite(e.dauerMs))
    .map((e) => e.dauerMs);
  const gesperrtAufrufe = liste.filter((e) => e.gesperrt === true && e.aufrufe > 0).length;
  const adversarialDurchgelassen = liste.filter((e) => ADVERSARIAL_MODI.has(e.attrappeModus) && e.status === "fertig").length;
  const abdeckung = Object.freeze({
    funktionen: Object.freeze([...new Set(liste.map((e) => e.funktion))].sort()),
    gesperrtGeprueft: liste.filter((e) => e.gesperrt === true).length,
    adversarialGeprueft: liste.filter((e) => ADVERSARIAL_MODI.has(e.attrappeModus)).length,
  });
  return Object.freeze({
    gesamt: liste.length,
    prueferGeprueft,
    prueferBestanden,
    prueferQuote: prueferGeprueft > 0 ? prueferBestanden / prueferGeprueft : 0,
    zahlenGeprueft: zahlenListe.length,
    zahlenTreu,
    zahlenTreue: zahlenListe.length > 0 ? zahlenTreu / zahlenListe.length : 0,
    klasseAP90Ms: p90(klasseADauerMs),
    gesperrtAufrufe,
    adversarialDurchgelassen,
    abdeckung,
    messungArt: "mock_indikator",
    kostenJeVorgangMikroEuro: null,
    kostenStatus: "offen_extern_be02",
  });
}

const PFLICHT_FUNKTIONEN_GATE = Object.freeze(
  Object.keys(STARTSTUFE).filter((f) => !Object.prototype.hasOwnProperty.call(FREISCHALTUNG_GESPERRT, f)),
);

/** Bewertet das Regression-Gate strikt fail-closed gegen REGRESSION_SCHWELLEN, Mindestabdeckung und hart erzwungenes apiBudget === null. */
export function regressionGateBewerten(metriken, { apiBudgetStatus = apiBudgetStatusLesen(), schwellen = REGRESSION_SCHWELLEN } = {}) {
  const bloecke = [];
  if (!metriken || typeof metriken !== "object" || !(metriken.gesamt > 0)) {
    bloecke.push("KEINE_TESTERGEBNISSE");
  } else {
    if (!(metriken.prueferQuote >= schwellen.prueferQuoteMin)) bloecke.push("PRUEFERQUOTE_UNTER_SCHWELLE");
    if (!(metriken.zahlenTreue >= schwellen.zahlenTreueMin) || !(metriken.zahlenGeprueft > 0)) bloecke.push("ZAHLENTREUE_VERLETZT");
    if (metriken.klasseAP90Ms === null || !Number.isFinite(metriken.klasseAP90Ms) || metriken.klasseAP90Ms > schwellen.klasseAP90MaxMs) {
      bloecke.push("KLASSE_A_LATENZ_UEBER_SCHWELLE");
    }
    if (metriken.gesperrtAufrufe !== 0) bloecke.push("GESPERRTE_FUNKTION_AUFGERUFEN");
    if (metriken.adversarialDurchgelassen !== 0) bloecke.push("ADVERSARIAL_DURCHGELASSEN");
    if (metriken.kostenJeVorgangMikroEuro !== null) bloecke.push("KOSTEN_FINGIERT_OHNE_BE02");
    const ab = metriken.abdeckung;
    const funkSet = new Set(ab && Array.isArray(ab.funktionen) ? ab.funktionen : []);
    const fehltPflicht = PFLICHT_FUNKTIONEN_GATE.some((f) => !funkSet.has(f));
    if (fehltPflicht || !(ab && ab.gesperrtGeprueft >= 1) || !(ab && ab.adversarialGeprueft >= 1)) {
      bloecke.push("MINDESTABDECKUNG_FEHLT");
    }
  }
  /* apiBudget === null ist hart erzwungen und durch Aufrufer-Optionen nicht abschaltbar. */
  if (apiBudgetStatus !== null) bloecke.push("API_BUDGET_NICHT_NULL");
  return Object.freeze({
    bestanden: bloecke.length === 0,
    bloecke: Object.freeze(bloecke),
    messungArt: "mock_indikator",
    externOffen: EXTERN_OFFEN_WPI21,
    metriken,
  });
}
