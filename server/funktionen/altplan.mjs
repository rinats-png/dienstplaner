import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant, bestandFuerRolle } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { laufenderTag } from "../lib/planfreigabe.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { pilotAktiv } from "../lib/paketstand-basis.mjs";
import { pilotBudgetAktivPruefen } from "../lib/intelligence/monitoring/pilot-budget.mjs";
import { altplanVorschauAn, kiNotschalterGreift } from "../lib/schalter.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { altplanZeilenAusTabelle, KOPF_SUCHE, legendeAusTabelle } from "../lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanTabelleMaskieren, F7A_MASKIERUNG_VERSION } from "../lib/intelligence/funktionen/altplan-maskierung.mjs";
import { AltplanMappingsFehler, altplanMappingsFuerScope } from "../lib/import/altplan-mappings-store.mjs";
import { sperrlisteBilden } from "../lib/intelligence/leckpruefung.mjs";
import { altplanVorschau, ALTPLAN_GRENZEN, historischeAbgrenzung } from "../lib/intelligence/funktionen/altplan.mjs";
import { norm as bezNorm } from "../lib/bezeichnungen.mjs";
import { befundKategorie, geschuetzteStellen, nichtBeurteilbarAus } from "../lib/import/schichtuebernahme.mjs";
import { mitMerkmalen, pruefen } from "../lib/engine/befunde.mjs";
import { personTag } from "../lib/engine/plan.mjs";
import { mitTagesdatum } from "../lib/engine/zeit.mjs";
import { addDays } from "../lib/regelwerk.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { KI_HINWEIS_CODES, mitKiHinweis } from "../lib/ki-route-schutz.mjs";
import { mitTarifHinweis, tarifWegPruefen, tarifZugriffPruefen } from "../lib/tarif-weg.mjs";
import { TARIF_FEHLERCODES } from "../lib/tarifzugriff.mjs";

/* ==========================================================================
   ALTPLAN-TABELLE: NUR VORSCHAU (WP-I19 Teil 3, F7A ohne Modell)

     POST /api/altplan-vorschau   { tabelle: Zelle[][], jahr? } → Zeilen der Tabelle, Zuordnung und Unterschied zum heutigen Plan

   Schalter CENTRIC_ALTPLAN_VORSCHAU, nur genau "true" (Vorgabe AUS: nicht eingehängt, 404). Nur die WIRKSAME Leitung; Raum und
   Betrieb stammen nur aus der Sitzung. Der Rumpf trägt die bereits gelesenen Zellen EINES Tabellenblatts — keine Datei, kein
   Upload. Vor der Verarbeitung läuft eine serverseitige Maskierungs- und Leckprüfungs-Vorstufe (altplanTabelleMaskieren mit
   sperrlisteBilden aus dem Betrieb, fail closed, proben: 0). Nichts wird gespeichert oder übernommen, kein Inhalt protokolliert
   (bei einem Fehler nur eine feste Zeile bzw. Code); kein Modell, kein Netz. Antworten nennen keine Zellinhalte.
   Der Betreiber-Notschalter CENTRIC_KI_NOTSCHALTER sperrt auch diesen Weg (404 für den gesperrten Betrieb).
   ========================================================================== */

/** Grenzen der Zellen: Titelzeilen und Kopf zusätzlich zu den Vorschau-Zeilen (chunkweise bis gesamtZeilen); Spalten für 93 Tage plus Personenfelder. */
const TABELLE_GRENZEN = Object.freeze({ zeilen: ALTPLAN_GRENZEN.gesamtZeilen + 100, spalten: 128, zelle: 200 });
export const ALTPLAN_DATENSCHUTZ_HINWEIS = "Krankheits- und Gesundheitsdaten (Art. 9 DSGVO, inkl. K/KK/BV/AU/MS) sowie Abwesenheitsgründe sind ausnahmslos von der Übermittlung ausgeschlossen; Abwesenheitskürzel werden ohne Art verworfen. Eine optionale KI-Analyse übermittelt für die Analyse erforderliche Angaben einschließlich Klarnamen erst nach aktiver Freigabe (kein Modelltraining, Interactions-API-Speicherung aus [nur generateContent, kein store], Missbrauchskontrolle Google ≤ 55 Tage, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg).";

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const UNGUELTIG = () => antwort({ fehler: "Ungültig.", text: `Bitte eine Tabelle mit höchstens ${ALTPLAN_GRENZEN.gesamtZeilen} Diensten aus ${ALTPLAN_GRENZEN.tage} Tagen senden.` }, 400);
const ZU_GROSS = () => antwort({ fehler: "Ungültig.", text: `Zu viele Einträge (höchstens ${ALTPLAN_GRENZEN.gesamtZeilen}). Bei > 20.000 Einträgen je Bereich/Abteilung importieren.` }, 400);

/** Zerlegt große Tabellen (> ALTPLAN_GRENZEN.chunkZeilen Dienstzeilen) in speicherbegrenzte Blöcke für den unveränderten Tabellen-Parser. */
function tabelleInChunksParsen(tabelle, { jahr }) {
  const kopfSuche = Math.min(tabelle.length, KOPF_SUCHE);
  let kopfIdx = -1;
  let aufbau = null;
  let transponiert = false;
  for (let i = 0; i < kopfSuche; i += 1) {
    if (!Array.isArray(tabelle[i])) continue;
    let naechsteIdx = -1;
    for (let j = i + 1; j < tabelle.length; j += 1) {
      if (Array.isArray(tabelle[j]) && tabelle[j].some((c) => c !== null && c !== undefined && String(c).trim() !== "")) {
        naechsteIdx = j;
        break;
      }
    }
    const ausschnitt = naechsteIdx >= 0 ? [tabelle[i], tabelle[naechsteIdx]] : [tabelle[i]];
    const probe = altplanZeilenAusTabelle(ausschnitt, { jahr, mitKopfIdx: true });
    if (probe.status === "ok") {
      const lokalerIdx = Number.isInteger(probe.kopfIdx) ? probe.kopfIdx : 0;
      const kandidatIdx = lokalerIdx === 0 ? i : (naechsteIdx >= 0 ? naechsteIdx : i);
      if (kandidatIdx >= kopfSuche) continue;
      kopfIdx = kandidatIdx;
      aufbau = probe.aufbau;
      transponiert = probe.aufbau === "matrix" && ausschnitt.length === 2
        && altplanZeilenAusTabelle([tabelle[kopfIdx]], { jahr }).status !== "ok";
      break;
    }
    if (probe.grund === "jahr_fehlt" || probe.grund === "spalten_mehrdeutig" || probe.grund === "wochentag_konflikt") {
      if (naechsteIdx >= kopfSuche) {
        const allein = altplanZeilenAusTabelle([tabelle[i]], { jahr });
        const alleinNaechste = altplanZeilenAusTabelle([tabelle[naechsteIdx]], { jahr });
        if (allein.grund !== probe.grund && alleinNaechste.grund === probe.grund) continue;
      }
      return probe;
    }
  }
  if (kopfIdx < 0) return { status: "nicht_erkannt", grund: "kopf" };
  const kopf = tabelle[kopfIdx];
  if (aufbau === "matrix" && !transponiert && kopfIdx > 0) {
    let vorIdx = kopfIdx - 1;
    while (vorIdx >= 0 && (!Array.isArray(tabelle[vorIdx])
      || tabelle[vorIdx].every((c) => c === null || c === undefined || String(c).trim() === ""))) {
      vorIdx -= 1;
    }
    if (vorIdx >= 0) {
      const wtPruef = altplanZeilenAusTabelle([tabelle[vorIdx], kopf], { jahr });
      if (wtPruef.status !== "ok" && wtPruef.grund === "wochentag_konflikt") return wtPruef;
    }
  }
  const datenStart = kopfIdx + 1;
  const maxSpalten = Math.max(1, kopf.length - 1);
  const chunkZeilen = aufbau === "matrix"
    ? Math.max(1, Math.floor(ALTPLAN_GRENZEN.chunkZeilen / maxSpalten))
    : ALTPLAN_GRENZEN.chunkZeilen;
  const zeilen = [], herkunft = [], uebersprungen = [], hinweise = [], hinweiseKeys = new Set();
  const seenDaten = transponiert ? new Set() : null;
  const matrixPersonErsteZeile = aufbau === "matrix" && !transponiert ? new Map() : null;
  let offset = datenStart;
  let aktChunk = chunkZeilen;
  while (offset < tabelle.length) {
    const ende = Math.min(offset + aktChunk, tabelle.length);
    const teil = altplanZeilenAusTabelle([kopf, ...tabelle.slice(offset, ende)], { jahr });
    if (teil.status !== "ok") {
      if (teil.grund === "zu_gross" && ende - offset > 1) {
        aktChunk = Math.max(1, Math.floor((ende - offset) / 2));
        continue;
      }
      return teil;
    }
    if (Array.isArray(teil.hinweise)) {
      for (const h of teil.hinweise) {
        const hNorm = {
          ...h,
          ...(Array.isArray(h.zeilen) ? { zeilen: h.zeilen.map((zn) => offset + (zn - 1)) } : {}),
          ...(Number.isInteger(h.zeile) ? { zeile: offset + (h.zeile - 1) } : {}),
          ...(Number.isInteger(h.ersteZeile) ? { ersteZeile: offset + (h.ersteZeile - 1) } : {}),
        };
        const hk = JSON.stringify([hNorm.code, hNorm.spalte ?? null, hNorm.zeilen ?? hNorm.zeile ?? null]);
        if (!hinweiseKeys.has(hk) && hinweise.length < ALTPLAN_GRENZEN.bericht) {
          hinweiseKeys.add(hk);
          hinweise.push(hNorm);
        }
      }
    }
    if (seenDaten) {
      const chunkDaten = new Set();
      for (const zl of teil.zeilen) {
        if (zl.datum) {
          if (seenDaten.has(zl.datum)) return { status: "nicht_erkannt", grund: "spalten_mehrdeutig" };
          chunkDaten.add(zl.datum);
        }
      }
      for (const d of chunkDaten) seenDaten.add(d);
    }
    const chunkPersonZeilen = matrixPersonErsteZeile ? new Map() : null;
    for (let i = 0; i < teil.zeilen.length; i += 1) {
      const zl = teil.zeilen[i];
      zeilen.push(zl);
      const h = teil.herkunft[i];
      const absZeile = h ? offset + (h.zeile - 1) : offset + 1;
      herkunft.push(h ? { ...h, zeile: absZeile } : { zeile: absZeile });
      if (chunkPersonZeilen && !chunkPersonZeilen.has(absZeile)) {
        const pnr = bezNorm(zl.personalnummer);
        const nn = bezNorm(zl.nachname);
        const vn = bezNorm(zl.vorname);
        const nm = bezNorm(zl.name);
        const pKey = pnr ? `pnr:${pnr}` : (nn && vn ? `name:${nn}|${vn}` : (nm ? `name:${nm}` : null));
        if (pKey) chunkPersonZeilen.set(absZeile, pKey);
      }
    }
    if (matrixPersonErsteZeile && chunkPersonZeilen) {
      for (const [absZeile, pKey] of chunkPersonZeilen.entries()) {
        const vorZeile = matrixPersonErsteZeile.get(pKey);
        if (vorZeile !== undefined && vorZeile !== absZeile) {
          const hNorm = {
            code: "DOPPELTE_PERSONENZEILE",
            zeile: absZeile,
            ersteZeile: vorZeile,
            zeilen: [vorZeile, absZeile],
            hinweis: `Zeile ${absZeile} nennt dieselbe Personenkennung wie Zeile ${vorZeile}. Bitte auf Namensgleichheit oder geteilte Zeilen prüfen.`,
          };
          const hk = JSON.stringify([hNorm.code, null, hNorm.zeilen]);
          if (!hinweiseKeys.has(hk) && hinweise.length < ALTPLAN_GRENZEN.bericht) {
            hinweiseKeys.add(hk);
            hinweise.push(hNorm);
          }
        } else if (vorZeile === undefined) {
          matrixPersonErsteZeile.set(pKey, absZeile);
        }
      }
    }
    for (const u of teil.uebersprungen) {
      uebersprungen.push({ ...u, zeile: offset + (u.zeile - 1) });
    }
    if (zeilen.length > ALTPLAN_GRENZEN.gesamtZeilen) return { status: "nicht_erkannt", grund: "zu_gross" };
    offset = ende;
    aktChunk = chunkZeilen;
  }
  return { status: "ok", aufbau, zeilen, herkunft, uebersprungen, ...(hinweise.length ? { hinweise } : {}) };
}
const MASKIERUNG_TEXT = Object.freeze({
  KI_GROESSE: "Die maskierte Tabellenbeschreibung ist zu groß und wird nicht weitergegeben.",
  KI_LECK: "Die Tabellenangaben enthalten möglicherweise Personendaten und werden nicht weitergegeben.",
});

const SCOPE_KEYS = new Set(["tabelle", "jahr", "standortId", "vorlageId"]);
const scopeFeldOk = (v) => v === undefined || (typeof v === "string" && v.trim().length >= 1 && v.trim().length <= 64);
const zelleOk = (z) => z === null || (typeof z === "string" && z.length <= TABELLE_GRENZEN.zelle) || (typeof z === "number" && Number.isFinite(z));
const rumpfOk = (r) => !!r && typeof r === "object" && !Array.isArray(r) && Object.keys(r).every((k) => SCOPE_KEYS.has(k))
  && (r.jahr === undefined || Number.isInteger(r.jahr))
  && scopeFeldOk(r.standortId)
  && scopeFeldOk(r.vorlageId)
  && Array.isArray(r.tabelle) && r.tabelle.length <= TABELLE_GRENZEN.zeilen
  && r.tabelle.every((z) => Array.isArray(z) && z.length <= TABELLE_GRENZEN.spalten && z.every(zelleOk));

const PILOT_INTERN_LECK_RE = /(€|\bEUR\b|\beuro\b|mikroeuro|marge|finanzierung|global(?:es|en|er|e)?\s*(?:monats|betriebs|kosten)?limit|gesamt(?:betriebs)?limit|api-?budget)/i;

function pilotFehlerText(pilotStatus) {
  if (pilotStatus?.abgelaufen) {
    return "Ihr 60-tägiger Pilotzeitraum ist beendet. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
  }
  if (pilotStatus?.pausiert) {
    return "Ihr KI-Pilotkontingent ist derzeit pausiert. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
  }
  const hinweis = pilotStatus?.kundenStand?.erschoepfungsGrundKunde;
  if (typeof hinweis === "string" && hinweis.trim() && !PILOT_INTERN_LECK_RE.test(hinweis)) {
    return hinweis.trim();
  }
  return "Ihr verfügbares KI-Pilotkontingent ist ausgeschöpft. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
}

async function pilotStatusLaden(s, mandant) {
  if (!s || !mandant || s.demo === true) return null;
  const raum = typeof s.bestand === "string" ? s.bestand : "";
  const mandantId = mandant.id !== undefined && mandant.id !== null ? String(mandant.id) : "";
  if (!raum || !mandantId || raum.startsWith("demo-") || raum.startsWith("pt-") || mandantId.startsWith("pt-")) {
    return null;
  }
  try {
    return await pilotBudgetAktivPruefen(store(), { raum, mandantId });
  } catch {
    return pilotAktiv(mandant)
      ? { istPilot: true, aktiv: false, abgelaufen: false, pausiert: false, kundenStand: null }
      : null;
  }
}

function creditsGesperrt(mandant, monat = laufenderTag().slice(0, 7), pilotStatus = null) {
  if (pilotStatus && pilotStatus.istPilot === true) {
    return pilotStatus.aktiv !== true;
  }
  const b = kiBuchungAuswerten(mandant, monat);
  if (b.quelle === "keine") return false;
  if (b.gesperrt) return true;
  if (b.quelle === "preisgestaltung") return false;
  const stand = geminiKundenCreditStand(b.standEingabe);
  return !stand || stand.gesperrt === true;
}

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const objektListe = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const befundSig = (b) => `${b.art}|${b.datum}|${b.personId ?? ""}|${b.ref ?? ""}`;
const schutzGrundFuerTag = (schutz, personId, datum) => {
  const ym = datum.slice(0, 7);
  if (schutz.abgeschlosseneMonate.includes(ym)) return "abgeschlossen";
  if (schutz.veroeffentlichteMonate.includes(ym)) return "veroeffentlicht";
  const pid = String(personId);
  if (schutz.genehmigteTausche.get(pid)?.has(datum)) return "tausch";
  if ((schutz.abwesenheiten.get(pid) || []).some((a) => a.von <= datum && a.bis >= datum)) return "abwesenheit";
  return null;
};
const randtageFuerPruefung = (e) => {
  const n = (x) => (Number.isInteger(x) && x > 0 ? Math.min(x, 31) : 0);
  return Math.max(2, n(e.maxFolge) + 1, n(e.maxNachtFolge) + 1);
};

/**
 * Erstellt die strikt getrennte, anonymisierte Altplan-Analyse zur Vorschau (nur lesend, keine zweite Regelmaschine):
 * 1. `lesefehler`, 2. `altplanKonflikte` (bestehende UND neue!), 3. `abweichungen` (inkl. Schutz & Auslassungen),
 * 4. `nichtBeurteilbar`, 5. `schutz`. Keine Zellinhalte, Namen oder Personalnummern.
 */
export function baueAltplanAnalyse({ mandant, mandantSchutz = mandant, vorschau, uebersprungen, heute, legendeStatus = null }) {
  const basis = {
    ...mandant,
    personen: objektListe(mandant?.personen).sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)),
    dienstarten: objektListe(mandant?.dienstarten),
    abwesenheiten: objektListe(mandant?.abwesenheiten),
    abweichungen: istObj(mandant?.abweichungen) ? mandant.abweichungen : {},
    einspruenge: objektListe(mandant?.einspruenge),
    qualifikationen: objektListe(mandant?.qualifikationen),
    einheiten: objektListe(mandant?.einheiten),
    einstellungen: istObj(mandant?.einstellungen) ? mandant.einstellungen : {},
  };
  const von = vorschau.zeitraum.von;
  const bis = vorschau.zeitraum.bis;
  const schutz = geschuetzteStellen(mandantSchutz, von, bis);
  const nz = vorschau.nichtZugeordnet || {};
  const uebersprungenKurz = (Array.isArray(uebersprungen) ? uebersprungen : []).slice(0, ALTPLAN_GRENZEN.bericht);
  const lesefehler = {
    uebersprungenAnzahl: Array.isArray(uebersprungen) ? uebersprungen.length : 0,
    unbekanntKuerzel: vorschau.zahlen?.unbekanntKuerzel || 0,
    mehrdeutigKuerzel: vorschau.zahlen?.mehrdeutigKuerzel || 0,
    unbekanntePerson: vorschau.zahlen?.unbekanntePerson || 0,
    mehrdeutigePerson: vorschau.zahlen?.mehrdeutigePerson || 0,
    doppelt: vorschau.zahlen?.doppelt || 0,
    zeitAbweichung: Array.isArray(nz.zeitAbweichung) ? nz.zeitAbweichung.length : 0,
    ...(Array.isArray(nz.pausenAbweichung) && nz.pausenAbweichung.length > 0 ? { pausenAbweichung: nz.pausenAbweichung.length } : {}),
    ...(Array.isArray(nz.zeilenNurZeitfenster) && nz.zeilenNurZeitfenster.length > 0 ? { nurZeitfenster: nz.zeilenNurZeitfenster.length } : {}),
    ...(Array.isArray(nz.zeilenDoppeltePersonenzeile) && nz.zeilenDoppeltePersonenzeile.length > 0 ? { doppeltePersonenzeile: nz.zeilenDoppeltePersonenzeile.length } : {}),
    ...(Array.isArray(nz.zeilenHistorisch) && nz.zeilenHistorisch.length > 0 ? { historisch: nz.zeilenHistorisch.length } : {}),
    neuBestaetigen: Array.isArray(nz.neuBestaetigen) ? nz.neuBestaetigen.length : 0,
    uebersprungen: uebersprungenKurz,
    details: nz,
  };

  const diffZeilen = Array.isArray(vorschau.unterschied?.zeilen) ? vorschau.unterschied.zeilen : [];
  const abgedeckt = new Set();
  const abwMap = { ...basis.abweichungen };
  const abweichungen = [];
  const abwZaehler = {
    neu: 0, geaendert: 0, entfaellt: 0, gleich: 0, nicht_vergleichbar: 0,
    geschuetzt: 0, ausgelassen: 0, geloeschtAusLeer: 0, gegenVeroeffentlicht: 0, gegenAktuell: 0,
  };
  for (const d of diffZeilen) {
    const tagSchl = `${d.personId}|${d.datum}`;
    if (!abgedeckt.has(tagSchl)) {
      abgedeckt.add(tagSchl);
      abwMap[tagSchl] = d.vorschlag === null ? "-" : String(d.vorschlag);
    }
    const ym = d.datum.slice(0, 7);
    const istVeroeff = schutz.veroeffentlichteMonate.includes(ym) || schutz.abgeschlosseneMonate.includes(ym);
    const sg = d.status === "gleich" ? null : schutzGrundFuerTag(schutz, d.personId, d.datum);
    if (d.status !== "gleich") {
      if (istVeroeff) abwZaehler.gegenVeroeffentlicht += 1;
      else abwZaehler.gegenAktuell += 1;
    }
    if (sg) {
      abwZaehler.geschuetzt += 1;
      abweichungen.push({
        zeile: d.zeile, datum: d.datum, status: "geschuetzt",
        geschuetztGrund: sg, vorher: d.heute ?? null, nachher: d.vorschlag ?? null,
      });
    } else {
      if (Object.prototype.hasOwnProperty.call(abwZaehler, d.status)) abwZaehler[d.status] += 1;
      abweichungen.push({
        zeile: d.zeile, datum: d.datum, status: d.status,
        geschuetztGrund: null, vorher: d.heute ?? null, nachher: d.vorschlag ?? null,
      });
    }
  }

  /* Auslassungen: bestehende Dienste im Zeitraum ohne lesbare Importzeile bleiben unberührt (nie gelöscht). */
  const ausgelassenePersonen = new Set();
  const auslassungenBeispiele = [];
  let auslassungenGeschuetzt = 0;
  const nichtBeurteilbar = nichtBeurteilbarAus(basis);
  if ((vorschau.zahlen?.abwesenheit || 0) > 0) {
    nichtBeurteilbar.push({
      bereich: "abwesenheitsarten",
      status: "nicht beurteilbar",
      grund: "abwesenheitskuerzel werden im altplan ohne art nicht uebernommen",
    });
  }
  if (vorschau.vollstaendigkeit?.abgeschnitten === true) {
    nichtBeurteilbar.push({
      bereich: "vollstaendigkeit",
      status: "nicht beurteilbar",
      grund: "die vorschau wurde wegen mengen- oder zeitgrenzen abgeschnitten und ist nicht vollstaendig",
    });
  }
  if (vorschau.vollstaendigkeit?.kiZeitfensterAbgeschnitten === true) {
    nichtBeurteilbar.push({
      bereich: "kiZeitfenster",
      status: "nicht beurteilbar",
      grund: "das ki-zusammenfassungsfenster wurde wegen zeitgrenzen abgeschnitten",
    });
  }

  let altplanKonflikte = [];
  let altplanKonflikteStatus = "ok";
  const altplanKonflikteZaehler = { gesamt: 0, bereitsImAltplan: 0, neu: 0, geloest: 0 };
  const nachKategorie = {};
  try {
    mitTagesdatum(heute, () => mitMerkmalen(() => false, () => {
      for (const p of basis.personen) {
        if (p.status === "gesperrt") continue;
        const pid = String(p.id);
        for (let d = von; d <= bis; d = addDays(d, 1)) {
          if (abgedeckt.has(`${pid}|${d}`)) continue;
          let tag;
          try { tag = personTag(basis, p, d); } catch { continue; }
          if (!tag || !tag.dienstId || tag.abwesenheit) continue;
          abwZaehler.ausgelassen += 1;
          ausgelassenePersonen.add(pid);
          const sg = schutzGrundFuerTag(schutz, pid, d);
          if (sg) auslassungenGeschuetzt += 1;
          if (auslassungenBeispiele.length < 50) {
            auslassungenBeispiele.push({ datum: d, geschuetztGrund: sg, vorher: String(tag.dienstId) });
          }
        }
      }
      if (vorschau.konflikteStatus !== "ok") {
        altplanKonflikteStatus = "nicht beurteilbar";
        nichtBeurteilbar.push({
          bereich: "altplanKonflikte",
          status: "nicht beurteilbar",
          grund: "konfliktpruefung der vorschau war nicht rechenbar",
        });
        return;
      }
      const gedacht = { ...basis, abweichungen: abwMap };
      const rand = randtageFuerPruefung(basis.einstellungen);
      const vorherSigs = new Set();
      const nachherMap = new Map();
      const fensterTage = ALTPLAN_GRENZEN.evalFensterTage;
      for (let fVon = von; fVon <= bis; fVon = addDays(fVon, fensterTage)) {
        const fBisKand = addDays(fVon, fensterTage - 1);
        const fBis = fBisKand <= bis ? fBisKand : bis;
        const wStart = addDays(fVon, -rand);
        const wEnde = addDays(fBis, rand);
        for (const b of pruefen(basis, wStart, wEnde)) vorherSigs.add(befundSig(b));
        for (const b of pruefen(gedacht, wStart, wEnde)) {
          const sig = befundSig(b);
          if (!nachherMap.has(sig)) nachherMap.set(sig, b);
        }
      }
      const sortiert = [...nachherMap.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      for (const [sig, b] of sortiert) {
        const istNeu = !vorherSigs.has(sig);
        const kategorie = befundKategorie(b.art);
        nachKategorie[kategorie] = (nachKategorie[kategorie] || 0) + 1;
        altplanKonflikteZaehler.gesamt += 1;
        if (istNeu) altplanKonflikteZaehler.neu += 1;
        else altplanKonflikteZaehler.bereitsImAltplan += 1;
        if (altplanKonflikte.length < ALTPLAN_GRENZEN.bericht) {
          const geschuetzt = b.personId !== null && b.personId !== undefined && typeof b.datum === "string"
            ? schutzGrundFuerTag(schutz, b.personId, b.datum) !== null : false;
          altplanKonflikte.push({
            art: String(b.art),
            kategorie,
            schwere: b.schwere ?? null,
            datum: typeof b.datum === "string" ? b.datum : null,
            quelle: "altplan",
            istNeu,
            imBestand: !istNeu,
            ...(geschuetzt ? { geschuetzt: true } : {}),
          });
        }
      }
      altplanKonflikteZaehler.geloest = [...vorherSigs].filter((sig) => !nachherMap.has(sig)).length;
    }));
  } catch {
    altplanKonflikte = [];
    altplanKonflikteStatus = "nicht beurteilbar";
    nichtBeurteilbar.push({
      bereich: "altplanKonflikte",
      status: "nicht beurteilbar",
      grund: "vollpruefung der konflikte konnte nicht ausgefuehrt werden",
    });
  }

  const datenabgrenzung = istObj(vorschau.datenabgrenzung)
    ? vorschau.datenabgrenzung
    : historischeAbgrenzung(von, bis, heute);
  const entwurfKonflikte = Array.isArray(nz.zeilenEntwurfKonflikt) ? nz.zeilenEntwurfKonflikt.length : 0;
  const basisKlaerGruende = Array.isArray(vorschau.klaerungspflicht?.gruende)
    ? [...vorschau.klaerungspflicht.gruende]
    : [];
  const klaerSet = new Set(basisKlaerGruende);
  if (lesefehler.uebersprungenAnzahl > 0) klaerSet.add("uebersprungene_zeilen");
  if (abwZaehler.geschuetzt > 0) klaerSet.add("schutz_bestand");
  if (legendeStatus && legendeStatus.konflikteAnzahl > 0) klaerSet.add("legende_konflikt");
  if ((lesefehler.unbekanntKuerzel > 0 || lesefehler.mehrdeutigKuerzel > 0) && legendeStatus && legendeStatus.vorhanden === false) {
    klaerSet.add("legende_fehlt");
  }
  if (datenabgrenzung.historischTage > 0) klaerSet.add("historischer_plan_getrennt");
  if (entwurfKonflikte > 0) klaerSet.add("entwurf_konflikt");

  return {
    lesefehler,
    altplanKonflikte,
    altplanKonflikteStatus,
    altplanKonflikteZaehler,
    altplanKonflikteNachKategorie: nachKategorie,
    abweichungen: abweichungen.slice(0, ALTPLAN_GRENZEN.bericht),
    abweichungenZaehler: abwZaehler,
    auslassungen: {
      anzahl: abwZaehler.ausgelassen,
      personenAnzahl: ausgelassenePersonen.size,
      geschuetztAnzahl: auslassungenGeschuetzt,
      beispiele: auslassungenBeispiele,
    },
    nichtBeurteilbar,
    schutz: schutz.zaehler,
    planStatus: "entwurf",
    veroeffentlichterPlanUnveraendert: true,
    datenschutzHinweis: ALTPLAN_DATENSCHUTZ_HINWEIS,
    datenabgrenzung,
    bestandsschutz: {
      planStatus: "entwurf",
      veroeffentlichterPlanUnveraendert: true,
      gegenVeroeffentlicht: abwZaehler.gegenVeroeffentlicht,
      gegenAktuell: abwZaehler.gegenAktuell,
      geschuetzteAenderungen: abwZaehler.geschuetzt,
      ausgelasseneBestandsdienste: abwZaehler.ausgelassen,
      entwurfKonflikte,
    },
    ...(legendeStatus ? { legendeStatus } : {}),
    klaerungspflicht: {
      erforderlich: klaerSet.size > 0,
      gruende: [...klaerSet],
      offeneZeilen: Number.isInteger(vorschau.klaerungspflicht?.offeneZeilen)
        ? vorschau.klaerungspflicht.offeneZeilen
        : (lesefehler.uebersprungenAnzahl + lesefehler.unbekanntKuerzel + lesefehler.mehrdeutigKuerzel + lesefehler.unbekanntePerson + lesefehler.mehrdeutigePerson + lesefehler.doppelt),
    },
    hinweis: "drei getrennte klassen (lesefehler, konflikte im altplan, abweichungen); fehlende grundlagen sind als nicht beurteilbar markiert.",
  };
}

function waehleDispatcher(optionen, mandant, pilotStatus = null) {
  if (creditsGesperrt(mandant, undefined, pilotStatus)) return null;
  const injiziert = optionen && optionen.dispatcher && typeof optionen.dispatcher.ausfuehren === "function"
    && typeof optionen.dispatcher.status === "function"
    ? optionen.dispatcher
    : null;
  if (injiziert) {
    try { return injiziert.status()?.bereit === true ? injiziert : null; } catch { return null; }
  }
  try {
    const st = geminiBetriebsStatus();
    if (!st || st.bereit !== true) return null;
  } catch { /* fail closed */ }
  return null;
}

/** @param {Request} req @param {{ dispatcher?: any }} [optionen] */
export async function altplanBehandeln(req, optionen = {}) {
  if (new URL(req.url).pathname !== "/api/altplan-vorschau" || !altplanVorschauAn()) return antwort({ fehler: "Gibt es nicht." }, 404);
  if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true || s.intelligence === true
      || s.platzhalter === true || s.support === true || (typeof s.person !== "string" && typeof s.person !== "number"))
      return antwort({ fehler: "Keine Berechtigung." }, 403);

    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (rolleWirksam !== "leitung") return antwort({ fehler: "Keine Berechtigung." }, 403);
    const mandant = eigenerMandant(bestand, s);
    if (!mandant || kiNotschalterGreift(s.bestand, mandant.id)) return antwort({ fehler: "Gibt es nicht." }, 404);
    const tarifAP = await tarifWegPruefen({
      store: store(), s: { ...s, rolle: rolleWirksam }, betrieb: mandant, funktionsNr: "R16",
      pfad: "/api/altplan-vorschau", art: "lesen", k: kennungPerson(s), wer: { rolle: rolleWirksam, weg: "/api/altplan-vorschau", verfahren: req.method },
    });
    if (!tarifAP.ok) return tarifAP.response;

    const bz = await bremse("altplanvorschau", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const rumpf = await req.json().catch(() => null);
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) && Array.isArray(rumpf.tabelle) && rumpf.tabelle.length > TABELLE_GRENZEN.zeilen) return ZU_GROSS();
    if (!rumpfOk(rumpf)) return UNGUELTIG();

    const sperrliste = sperrlisteBilden(mandant, { raum: s.bestand });
    const maskiert = altplanTabelleMaskieren({ tabelle: rumpf.tabelle, sperrliste, jahr: rumpf.jahr, proben: 0 });
    if (!maskiert.ok) {
      if (maskiert.code === "KI_EINGABE") return UNGUELTIG();
      const code = maskiert.code === "KI_GROESSE" ? "KI_GROESSE" : "KI_LECK";
      await protokoll("fehler", kennungPerson(s), "altplanvorschau", `Maskierung abgewiesen: ${code}`).catch(() => {});
      return antwort({
        fehler: "Nicht verarbeitet.",
        code,
        text: MASKIERUNG_TEXT[code],
        maskierung: { angewandt: false, version: F7A_MASKIERUNG_VERSION, spaltenGeprueft: 0, spaltenZugelassen: 0, ausgeschlossen: 0, freischaltungGesperrt: true },
      }, code === "KI_GROESSE" ? 413 : 422);
    }
    const maskierung = {
      angewandt: true,
      version: F7A_MASKIERUNG_VERSION,
      aufbau: maskiert.aufbau,
      spaltenGeprueft: maskiert.indizes.length + maskiert.ausgeschlossen,
      spaltenZugelassen: maskiert.indizes.length,
      ausgeschlossen: maskiert.ausgeschlossen,
      freischaltungGesperrt: maskiert.freischaltungGesperrt === true,
    };

    const t = tabelleInChunksParsen(rumpf.tabelle, { jahr: rumpf.jahr });
    if (t.status !== "ok") {
      if (t.grund === "zu_gross") return ZU_GROSS();
      return mitTarifHinweis(antwort({ status: "nicht_erkannt", grund: t.grund, maskierung }), tarifAP.erg);
    }
    if (!t.zeilen.length) return mitTarifHinweis(antwort({ status: "nicht_erkannt", grund: "leer", uebersprungen: t.uebersprungen.slice(0, ALTPLAN_GRENZEN.bericht), maskierung }), tarifAP.erg);

    /* Nach Bremse, req.json(), Maskierung und Parsing Raumtor, Bestand, Pflicht-2FA, Rolle und Notschalter erneut prüfen (fail-closed). */
    const vorTor = await sitzungsRaumTor(store(), s);
    if (vorTor) return vorTor;
    const vorGelesen = await bestandLesenStreng(store(), s.bestand);
    const vorBestand = vorGelesen && vorGelesen.bestand;
    const vorRolle = wirksameRolle(s, vorBestand);
    if (rollenSitzungOhneFaktor(s, vorRolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (vorRolle !== "leitung") return antwort({ fehler: "Keine Berechtigung." }, 403);
    const vorMandant = eigenerMandant(vorBestand, s);
    if (!vorMandant || kiNotschalterGreift(s.bestand, vorMandant.id)) return antwort({ fehler: "Gibt es nicht." }, 404);
    const einstellungen = vorMandant.einstellungen;
    const f7aOptIn = kiBetriebsEntscheidung(einstellungen, "F7A") === "OK";
    const vorPilot = f7aOptIn ? await pilotStatusLaden(s, vorMandant) : null;
    const dispatcher = f7aOptIn ? waehleDispatcher(optionen, vorMandant, vorPilot) : null;
    const standortId = typeof rumpf.standortId === "string" ? rumpf.standortId.trim() : null;
    const vorlageId = typeof rumpf.vorlageId === "string" ? rumpf.vorlageId.trim() : null;
    const scopeAktiv = Boolean(standortId && vorlageId);
    const legInfo = legendeAusTabelle(rumpf.tabelle);
    const legendeHash = scopeAktiv ? legInfo.legendeHash : null;
    const legendeStatusBasis = {
      vorhanden: legInfo.eintraege.length > 0,
      eintraegeAnzahl: legInfo.eintraege.length,
      konflikteAnzahl: legInfo.konflikte.length,
      legendeHash: legInfo.legendeHash,
    };
    let mappings = null;
    if (scopeAktiv) {
      mappings = await altplanMappingsFuerScope({
        storeHolen: store,
        raum: s.bestand,
        mandantId: vorMandant.id,
        standortId,
        vorlageId,
        nurAktiv: true,
      });
    }
    const doppelteTabellenZeilen = new Set();
    if (Array.isArray(t.hinweise)) {
      for (const h of t.hinweise) {
        if (!h || h.code !== "DOPPELTE_PERSONENZEILE") continue;
        if (Array.isArray(h.zeilen)) {
          for (const zn of h.zeilen) if (Number.isInteger(zn)) doppelteTabellenZeilen.add(zn);
        } else {
          if (Number.isInteger(h.ersteZeile)) doppelteTabellenZeilen.add(h.ersteZeile);
          if (Number.isInteger(h.zeile)) doppelteTabellenZeilen.add(h.zeile);
        }
      }
    }
    const doppeltePersonenZeilen = new Set();
    if (doppelteTabellenZeilen.size > 0 && Array.isArray(t.herkunft)) {
      for (let idx = 0; idx < t.herkunft.length; idx += 1) {
        if (doppelteTabellenZeilen.has(t.herkunft[idx]?.zeile)) doppeltePersonenZeilen.add(idx + 1);
      }
    }
    const heute = laufenderTag();
    const vorschau = await altplanVorschau({
      sitzung: { ...s, rolle: vorRolle, person: String(s.person) }, anfrage: { zeilen: t.zeilen }, heute,
      ladeBestand: async () => vorBestand,
      /* Die Freigabe des deterministischen Weges ist der Schalter oben; Gemini läuft nur bei Betriebs-Opt-in und offenem BE-02-Gate. */
      schalter: { prozess: () => "an", laufzeit: () => "an" }, funktionenFreigegeben: ["F7A"],
      dispatcher,
      maskiertesPaket: JSON.stringify(maskiert.paket),
      legendeStatus: legendeStatusBasis,
      ...(doppeltePersonenZeilen.size > 0 ? { doppeltePersonenZeilen } : {}),
      ...(dispatcher ? { sperrliste: sperrlisteBilden(vorMandant, { raum: s.bestand }) } : {}),
      ...(scopeAktiv ? { mappings, mandantId: vorMandant.id, standortId, vorlageId, legendeHash } : {}),
    });
    const legendeStatus = {
      ...legendeStatusBasis,
      legendeFehltBeiUnbekannt: !legendeStatusBasis.vorhanden
        && ((vorschau.zahlen?.unbekanntKuerzel || 0) > 0 || (vorschau.zahlen?.mehrdeutigKuerzel || 0) > 0),
    };
    const sichtAnalyse = bestandFuerRolle(vorBestand, { ...s, rolle: vorRolle });
    const mandantAnalyse = (sichtAnalyse && Array.isArray(sichtAnalyse.mandanten)
      && sichtAnalyse.mandanten.find((x) => x && String(x.id) === String(vorMandant.id))) || vorMandant;
    const analyse = baueAltplanAnalyse({ mandant: mandantAnalyse, mandantSchutz: vorMandant, vorschau, uebersprungen: t.uebersprungen, heute, legendeStatus });
    /* Nach optionalem KI-Aufruf Raumtor, Rolle, Notschalter, Betriebssteuerung, Tarif und Credit-Sperre erneut prüfen (fail-closed). */
    if (vorschau.zusammenfassung && vorschau.zusammenfassung.verfuegbar === true) {
      const nachTor = await sitzungsRaumTor(store(), s);
      if (nachTor) return nachTor;
      const nachGelesen = await bestandLesenStreng(store(), s.bestand);
      const nachBestand = nachGelesen && nachGelesen.bestand;
      const nachRolle = wirksameRolle(s, nachBestand);
      if (rollenSitzungOhneFaktor(s, nachRolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (nachRolle !== "leitung") return antwort({ fehler: "Keine Berechtigung." }, 403);
      const nachMandant = eigenerMandant(nachBestand, s);
      if (!nachMandant || kiNotschalterGreift(s.bestand, nachMandant.id)
        || kiBetriebsEntscheidung(nachMandant.einstellungen, "F7A") !== "OK") {
        return antwort({ fehler: "Gibt es nicht." }, 404);
      }
      const nachTarif = await tarifZugriffPruefen({
        store: store(),
        s: { ...s, rolle: nachRolle },
        betrieb: nachMandant,
        funktionsNr: "R16",
        pfad: "/api/altplan-vorschau",
        art: "lesen",
        k: kennungPerson(s),
      });
      if (nachTarif.blockiert) {
        if (nachTarif.status === 503) {
          return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal." }, 503);
        }
        return antwort({
          ok: false,
          code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
          fehler: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
        }, 403);
      }
      const nachPilot = await pilotStatusLaden(s, nachMandant);
      if (creditsGesperrt(nachMandant, undefined, nachPilot)) {
        return antwort(mitKiHinweis({
          ok: false,
          code: "KI_KONTINGENT",
          fehler: nachPilot?.istPilot === true
            ? pilotFehlerText(nachPilot)
            : "Das monatliche Credit-Kontingent ist ausgeschöpft.",
        }, KI_HINWEIS_CODES.creditsErschoepft), 402);
      }
    }
    return mitTarifHinweis(antwort({
      status: "ok",
      aufbau: t.aufbau,
      herkunft: t.herkunft,
      uebersprungen: t.uebersprungen.slice(0, ALTPLAN_GRENZEN.bericht),
      ...(Array.isArray(t.hinweise) && t.hinweise.length ? { hinweise: t.hinweise } : {}),
      maskierung,
      legendeStatus,
      ...(scopeAktiv ? { legendeHash, zuordnungsScope: { standortId, vorlageId } } : {}),
      vorschau,
      analyse,
    }), tarifAP.erg);
  } catch (e) {
    /* Nie ein Text aus dem Kern (er könnte Daten nennen). */
    if (e instanceof AltplanMappingsFehler) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal.", code: e.code }, 503);
    const c = e && typeof e.code === "string" ? e.code : "";
    if (c === "KI_EINGABE") return (typeof e?.message === "string" && e.message.includes("20.000")) ? ZU_GROSS() : UNGUELTIG();
    if (c === "KI_NICHT_GEFUNDEN") return antwort({ fehler: "Gibt es nicht." }, 404);
    if (c === "KI_ROLLE") return antwort({ fehler: "Keine Berechtigung." }, 403);
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal." }, 503);
    /* Nie der Text der Ausnahme, auch nicht ins Serverprotokoll: er könnte Zellinhalte oder Plandaten nennen. */
    await protokoll("fehler", kennungPerson(null), "altplanvorschau", "Fehler in der Altplan-Vorschau").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export default (req, kontext) => altplanBehandeln(req, kontext && kontext.dispatcher ? { dispatcher: kontext.dispatcher } : {});

export const config = { path: "/api/altplan-vorschau", rumpfMax: 512 * 1024, aktiv: () => altplanVorschauAn(), lesegrenze: true, kiDispatcher: true };
