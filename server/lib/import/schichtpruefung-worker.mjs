/* ==========================================================================
   IMP-6 / A2 — Faden der arbeitszeitrechtlichen Prüfung (node:worker_threads)

   Läuft in einem eigenen Faden, gestartet nur von schichtpruefung-faden.mjs. Rechnet genau EINEN Auftrag
   (schichtmodelleAnalysieren, rein) auf einer Kopie (structured clone) des eigenen Betriebs und der Tabellen und
   schickt ein gekürztes Ergebnis zurück:

   - kein Schreibzugriff: der Faden kennt weder Ablage noch Sitzung; das Ergebnis ist nur Grundlage der Vorschau;
   - nur, was die Vorschau braucht: Modelle (Name, Länge, Tage, prüfbar, Befunde ohne Titel/Text), Zuordnungszeilen
     (Datensatz, Person-Kennung, Modellname, Beginn, Versatz, Fehler, Konfliktarten, Wahl, Befunde ohne Titel/Text),
     Zähler, Hinweise, Hash. Befundtexte der Planprüfung können Namen tragen; sie verlassen den Faden nicht;
   - Speichergrenze (resourceLimits) setzt der Aufrufer; ein prozessweites --max-old-space-size hebt sie auf (V8).
     Der Faden prüft deshalb seine wirksame Heap-Grenze und rechnet nicht, wenn sie über der verlangten liegt
     (`PRUEFUNG_SPEICHER_UNWIRKSAM`, fail closed) — gleiche Regel wie der Planer-Faden (planer-rechenworker.mjs).

   Nachricht (Faden → Aufrufer): { typ: "fertig", ergebnis } | { typ: "fehler", code }
   ========================================================================== */
import { parentPort, workerData } from "node:worker_threads";
import { getHeapStatistics } from "node:v8";
import { schichtmodelleAnalysieren } from "./schichtpruefung.mjs";

/** Kennung, mit der der Aufrufer diesen Faden startet (ohne sie tut das Modul beim Import nichts, etwa in Prüfungen). */
export const SCHICHTPRUEFUNG_MARKE = "centric-schichtpruefung-1";

/** Befund ohne Titel und Text (die Planprüfung nennt darin Personen). */
const befundKurz = (b) => ({ art: String(b.art), schwere: b.schwere ?? null, datum: typeof b.datum === "string" ? b.datum : null,
  quelle: b.quelle ?? null, ...(Number.isInteger(b.zyklusTag) ? { zyklusTag: b.zyklusTag } : {}) });

/**
 * Prüfung rechnen und für die Rückgabe kürzen. Rein, wirft nie (dieselbe Funktion rechnet im Faden und in Prüfungen direkt).
 * @param {{ mandant: any, modellZeilen: any[][], zuordnungZeilen?: any[][]|null, modellSpalten?: any, von: string, bis: string, grenzen?: any }} e
 * @returns {{ ok: true, ergebnis: any } | { ok: false, code: string }}
 */
export function pruefungRechnen(e) {
  try {
    const r = /** @type {any} */ (schichtmodelleAnalysieren(e));
    if (!r.ok) return { ok: true, ergebnis: { ok: false, code: String(r.code), nachricht: String(r.nachricht || ""),
      ...(r.grenze ? { grenze: r.grenze, wert: r.wert, hoechstens: r.hoechstens } : {}) } };
    return { ok: true, ergebnis: {
      ok: true, zeitraum: r.zeitraum, hash: r.hash, zaehler: r.zaehler,
      hinweise: (r.hinweise || []).map((h) => ({ art: h.art, feld: h.feld, wert: h.wert })),
      modelle: r.modelle.map((m) => ({ name: m.name, laenge: m.laenge, tage: m.tage, pruefbar: m.pruefbar,
        befunde: (m.befunde || []).map(befundKurz) })),
      zuordnungen: r.zuordnungTabelle.datensaetze.map((d) => ({ datensatz: d.datensatz, personId: d.personId,
        werte: { modell: d.werte.modell, beginn: d.werte.beginn, versatz: d.werte.versatz },
        fehler: [...(d.fehler || [])], konflikte: (d.konflikte || []).map((k) => ({ art: String(k.art) })),
        hinweise: (d.hinweise || []).map((h) => ({ art: String(h.art), ...(Number.isInteger(h.anzahl) ? { anzahl: h.anzahl } : {}) })),
        erlaubt: [...(d.erlaubt || [])], vorgabe: d.vorgabe, befunde: (d.befunde || []).map(befundKurz) })),
      fehlendePflicht: [...(r.modellTabelle.fehlendePflicht || [])],
      zuordnungFehlendePflicht: [...(r.zuordnungTabelle.fehlendePflicht || [])],
    } };
  } catch {
    return { ok: false, code: "PRUEFUNG_FEHLGESCHLAGEN" };
  }
}

if (parentPort && workerData && workerData.marke === SCHICHTPRUEFUNG_MARKE) {
  const port = parentPort;
  const heapMb = getHeapStatistics().heap_size_limit / 1048576;
  if (!(typeof workerData.speicherHoechstMb === "number" && heapMb <= workerData.speicherHoechstMb)) {
    port.postMessage({ typ: "fehler", code: "PRUEFUNG_SPEICHER_UNWIRKSAM" });
  } else {
    const r = pruefungRechnen(workerData.eingabe);
    try {
      port.postMessage(r.ok ? { typ: "fertig", ergebnis: r.ergebnis } : { typ: "fehler", code: r.code });
    } catch {
      port.postMessage({ typ: "fehler", code: "PRUEFUNG_FEHLGESCHLAGEN" });
    }
  }
}
