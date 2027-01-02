/* ==========================================================================
   IMP-6 / A2 — Arbeitszeitrechtliche Prüfung der Schichtmodelle außerhalb des Anfragefadens

   Die Prüfung (schichtpruefung.mjs, bestehende Planprüfung) rechnet bis etwa 1,5 s (Budget `pruefTage` 20.000,
   gemessen auf dem Entwicklungsrechner; auf dem Server langsamer). Synchron im Anfragefaden würde sie für diese
   Zeit alle Anfragen aller Betriebe blockieren. Deshalb rechnet sie in einem eigenen Faden
   (schichtpruefung-worker.mjs), wie Planvorschlag und Verbessern (planer-rechenpool.mjs):

   - je Prüfung ein frischer Faden, prozessweit höchstens `gleichzeitig` (1) — sonst sofort 503
     `ZU_VIEL_GLEICHZEITIG` (der Aufrufer wiederholt), keine Warteschlange;
   - Laufzeitgrenze `laufzeitMs` (terminate) → `PRUEFUNG_ZEITLIMIT`, kein Teilergebnis;
   - Speichergrenze je Faden (resourceLimits) → `PRUEFUNG_SPEICHERLIMIT`; ist sie durch ein prozessweites
     --max-old-space-size unwirksam, rechnet der Faden nicht (`PRUEFUNG_SPEICHER_UNWIRKSAM`, fail closed);
   - Absturz, Exit ohne Ergebnis, Protokollfehler → `PRUEFUNG_FEHLGESCHLAGEN`; der Anfrageprozess läuft weiter.
   - Umgebung des Fadens: nur die Schalter, die die Importkette der Prüfung liest (UMGEBUNG_ERLAUBT; Drift-Prüfung in
     pruefungen/import-schichtzyklus-uebernahme.test.js), keine Geheimnisse. stdout/stderr des Fadens werden verworfen.

   Grenzen: technisch, keine Geschäftsregel. Speicher: 128 MB Old Space + 16 MB Young je Faden (Prüfkopie eines
   Betriebs mit 400 Personen: gemessen deutlich darunter); neben Planer-Fäden (2 × 192 MB) und Parser-Kindprozessen
   im Container (2048 MB, deploy/compose.yml).
   ========================================================================== */
import { Worker } from "node:worker_threads";
import { SCHICHTPRUEFUNG_MARKE } from "./schichtpruefung-worker.mjs";
import { fadenSlotNehmen, idleFadenRaeumen, FADEN_GRUNDLAST_MB } from "../faden-budget.mjs";

export const PRUEF_FADEN = Object.freeze({ gleichzeitig: 1, laufzeitMs: 15000, speicherMb: 128, jungMb: 16 });
/** Sicherheitsfrist (ms) für die Freigabe des Speicherbudgets, falls `w.terminate()` in nativem Code hängt. */
const PRUEF_BUDGET_TERMINATE_MS = 5000;
/** Schalter, die die Importkette der Prüfung liest (sonst nichts). */
export const UMGEBUNG_ERLAUBT = Object.freeze(["CENTRIC_NOTRUF_JE_STUNDE"]);
export const PRUEF_WORKER_DATEI = new URL("./schichtpruefung-worker.mjs", import.meta.url);

/** Nur für Prüfungen: andere Faden-Datei (etwa ein Faden, der nie antwortet) bzw. andere Grenzen. Im Betrieb null. */
export const _pruefhaken = { datei: null, grenzen: null };

let laufend = 0;
export const _laufend = () => laufend;

const umgebung = () => {
  const u = {};
  for (const k of UMGEBUNG_ERLAUBT) if (typeof process.env[k] === "string") u[k] = process.env[k];
  return u;
};

/**
 * Prüfung im Faden rechnen.
 * @param {{ mandant: any, modellZeilen: any[][], zuordnungZeilen?: any[][]|null, modellSpalten?: any, von: string, bis: string }} eingabe
 * @returns {Promise<{ ok: true, ergebnis: any } | { ok: false, code: string }>}
 */
export function schichtPruefungImFaden(eingabe) {
  const g = { ...PRUEF_FADEN, ...(_pruefhaken.grenzen || {}) };
  if (laufend >= g.gleichzeitig) return Promise.resolve({ ok: false, code: "ZU_VIEL_GLEICHZEITIG" });
  const pruefMb = g.speicherMb + 1.5 * g.jungMb + 8 + FADEN_GRUNDLAST_MB;
  const budgetFrei = fadenSlotNehmen("pruef", pruefMb);
  if (!budgetFrei) {
    idleFadenRaeumen();
    return Promise.resolve({ ok: false, code: "ZU_VIEL_GLEICHZEITIG" });
  }
  laufend += 1;
  return new Promise((loesen) => {
    let fertig = false, w = null, uhr = null, freigegeben = false, budgetTerminiert = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let budgetTimer = null;
    const frei = () => { if (freigegeben) return; freigegeben = true; laufend = Math.max(0, laufend - 1); };
    const speicherFrei = () => {
      if (budgetTimer) { clearTimeout(budgetTimer); budgetTimer = null; }
      budgetFrei();
    };
    const terminieren = () => {
      if (budgetTerminiert) return;
      budgetTerminiert = true;
      if (!w) { frei(); speicherFrei(); return; }
      budgetTimer = setTimeout(speicherFrei, PRUEF_BUDGET_TERMINATE_MS);
      budgetTimer.unref();
      w.terminate().then(() => { frei(); speicherFrei(); }, () => { frei(); speicherFrei(); });
    };
    /* CI #690: Der Platz `laufend` wird VOR der Antwort frei, wenn der Faden nicht mehr rechnet (Ergebnis, eigene Fehlermeldung,
       Absturz, Speicherabbruch). Vorher erst nach terminate() (asynchron): eine Anfrage direkt nach einer fertigen Prüfung
       bekam 503 ZU_VIEL_GLEICHZEITIG. Nur beim Zeitlimit rechnet der Faden noch — dann bleibt `laufend` belegt, bis er
       beendet ist (sonst liefen zwei rechnende Fäden). Das gemeinsame Speicherbudget (`faden-budget.mjs`) wird erst nach
       terminate() (oder nach 5 s Sicherheitsfrist) freigegeben. */
    const ende = (r, { rechnetNoch = false } = {}) => {
      if (fertig) return;
      fertig = true;
      if (uhr) clearTimeout(uhr);
      if (!rechnetNoch) frei();
      loesen(r);
      terminieren();
    };
    try {
      w = new Worker(_pruefhaken.datei || PRUEF_WORKER_DATEI, {
        workerData: { marke: SCHICHTPRUEFUNG_MARKE, eingabe, speicherHoechstMb: g.speicherMb + 1.5 * g.jungMb + 8 },
        env: umgebung(), stdout: true, stderr: true,
        resourceLimits: { maxOldGenerationSizeMb: g.speicherMb, maxYoungGenerationSizeMb: g.jungMb },
      });
    } catch {
      ende({ ok: false, code: "PRUEFUNG_FEHLGESCHLAGEN" });
      return;
    }
    w.stdout.resume(); w.stderr.resume();
    uhr = setTimeout(() => ende({ ok: false, code: "PRUEFUNG_ZEITLIMIT" }, { rechnetNoch: true }), g.laufzeitMs);
    w.on("message", (n) => {
      if (n && n.typ === "fertig" && n.ergebnis && typeof n.ergebnis === "object") ende({ ok: true, ergebnis: n.ergebnis });
      else ende({ ok: false, code: n && typeof n.code === "string" && /^PRUEFUNG_[A-Z_]+$/.test(n.code) ? n.code : "PRUEFUNG_FEHLGESCHLAGEN" });
    });
    w.on("error", (e) => ende({ ok: false, code: e && e.code === "ERR_WORKER_OUT_OF_MEMORY" ? "PRUEFUNG_SPEICHERLIMIT" : "PRUEFUNG_FEHLGESCHLAGEN" }));
    w.on("exit", () => { if (!fertig) { fertig = true; if (uhr) clearTimeout(uhr); frei(); loesen({ ok: false, code: "PRUEFUNG_FEHLGESCHLAGEN" }); terminieren(); } });
  });
}
