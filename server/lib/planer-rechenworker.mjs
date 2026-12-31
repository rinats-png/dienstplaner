/* ==========================================================================
   PLANER-RECHENWORKER (B-4 Schritt 1, Betreiberentscheidung 2026-11-29)

   Läuft in einem eigenen Faden (node:worker_threads), gestartet nur von
   server/lib/planer-rechenpool.mjs. Rechnet einen Auftrag nach dem anderen
   auf einer übergebenen Kopie des Bestands (structured clone, hier zusätzlich
   tief eingefroren) mit den reinen Engine-Funktionen — mehr nicht:

   - kein Schreibzugriff: der Faden kennt weder Ablage noch Store noch Sitzung;
     das Ergebnis geht als Nachricht zurück und wird im Hauptfaden NIE direkt
     übernommen (Übernahme nur über die bestehende serverseitige Prüfung,
     uebernahmePruefen/verbesserungNachrechnen, Schritt 2);
   - kein Datei-, Netz- oder Prozesszugriff über die Engine hinaus: dieser
     Faden importiert nur node:worker_threads, node:v8 (Heap-Grenze) und
     Engine-Dateien; die ganze Importkette enthält sonst kein node:-Modul
     (Prüfung pruefungen/intelligence-rechenpool-planer.test.js);
   - Umgebung: gestartet mit leerer Umgebung; je Auftrag nur die erlaubten
     Schalter (UMGEBUNG_ERLAUBT im Pool), nie Geheimnisse;
   - Laufzeit- und Speichergrenze setzt der Pool (terminate, resourceLimits).
     Ein prozessweites --max-old-space-size (etwa über NODE_OPTIONS) hebt die
     Speichergrenze des Fadens auf (V8); deshalb prüft der Faden vor jedem
     Auftrag seine wirksame Heap-Grenze und rechnet nicht, wenn sie über der
     vom Pool verlangten liegt (`planer-speicher-unwirksam`, fail closed).

   - Planwirkung der Schichtmodelle (W71): nur als Daten `wirkung` { an, raum, betrieb, stichtag }, ermittelt im Hauptprozess unter
     dem Raum der Anfrage (planer-auftrag.mjs planwirkungFuerFaden); der Faden liest dafür keinen Schalter (mitPlanwirkung,
     fachpruefung.mjs). Fehlt sie oder ist sie ungültig: wie AUS.

   Nachrichten (Pool → Faden): { typ: "rechnen", id, art, bestand, ym, heute, optionen, eingabe?, umgebung, wirkung, speicherHoechstMb }
   Nachrichten (Faden → Pool): { typ: "fortschritt", id, phase, erledigt, gesamt }
                               { typ: "fertig", id, ergebnis } | { typ: "fehler", id, code }
   ========================================================================== */
import { parentPort, workerData } from "node:worker_threads";
import { getHeapStatistics } from "node:v8";
import { planerEinstieg, PLANER_EINTEILUNGEN_HOECHST, ALTERNATIVE_ERGEBNIS, VARIANTEN_SCHLUESSEL } from "./engine/planer.mjs";
import { planVerbessern } from "./engine/planer-verbessern.mjs";
import { uebernahmePruefen, uebernahmeAnwenden } from "./engine/planer-uebernahme.mjs";
import { erfuellungsbericht } from "./engine/erfuellungsbericht.mjs";
import { mitTagesdatum } from "./engine/zeit.mjs";
import { mitPlanwirkung } from "./fachpruefung.mjs";

/** Kennung, mit der der Pool diesen Faden startet (ohne sie hängt sich das Modul nirgends an, etwa beim Import in Prüfungen). */
export const RECHENWORKER_MARKE = "centric-planer-rechenworker-1";

/** Einfaches Objekt oder Feld rekursiv einfrieren (ohne Rekursion über den Aufrufstapel, auch für große Bestände). */
export function tiefEinfrieren(wert) {
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (x === null || typeof x !== "object" || Object.isFrozen(x)) continue;
    Object.freeze(x);
    for (const k of Object.keys(x)) stapel.push(x[k]);
  }
  return wert;
}

/* Opus-Nacharbeit W71 (2): rechnen() und rechnenOhneRahmen() sind nur synchron, nie async. mitPlanwirkung setzt den Zustand der
   Planwirkung für die Dauer des Aufrufs und stellt ihn im finally zurück; ein await darin ließe ihn für fremde Arbeit stehen
   (und das finally liefe zu früh). Wächter: pruefungen/w71-planer-wirkung.test.js, P8. */
/**
 * Ein Auftrag, rein und synchron (dieselbe Funktion rechnet im Faden und in Prüfungen direkt). Wirft nie.
 * @param {{ art: string, bestand: any, ym: string, heute: string, optionen?: Record<string, any>, eingabe?: { vorschlag?: any, auswahl?: any, kontext?: any }, wirkung?: any }} a
 * @param {(s: { phase: string, erledigt: number, gesamt: number }) => void} [melden]
 * @returns {{ ok: true, ergebnis: any } | { ok: false, code: string }}
 */
export function rechnen(a, melden = () => {}) {
  try {
    return mitPlanwirkung(a.wirkung, () => rechnenOhneRahmen(a, melden));
  } catch {
    return { ok: false, code: "planer-rechenfehler" };
  }
}

/**
 * @param {{ art: string, bestand: any, ym: string, heute: string, optionen?: Record<string, any>, eingabe?: { vorschlag?: any, auswahl?: any, kontext?: any } }} a @param {(s: any) => void} melden
 * @returns {{ ok: true, ergebnis: any } | { ok: false, code: string }}
 */
function rechnenOhneRahmen(a, melden) {
  try {
    const opt = a.optionen && typeof a.optionen === "object" ? a.optionen : {};
    const m = a.bestand;
    if (a.art === "vorschlag") {
      const { bericht: mitBericht, berichtWunsch, ...planerOpt } = opt;
      /* P0-A: knopf explizit übergeben (default true für bestehende Aufrufer); autonome Systemläufe senden knopf: false. */
      const r = mitTagesdatum(a.heute, () => planerEinstieg(m, a.ym, {
        ...planerOpt,
        maxEinteilungen: planerOpt.maxEinteilungen !== undefined ? planerOpt.maxEinteilungen : PLANER_EINTEILUNGEN_HOECHST,
        knopf: planerOpt.knopf !== false,
        heute: a.heute,
        fortschritt: melden,
      }));
      let bericht = null, berichtFehler = false;
      if (r && (r.status === "ok" || r.status === "teilplan") && mitBericht !== false) {
        melden({ phase: "bericht", erledigt: 0, gesamt: 1 });
        try { bericht = mitTagesdatum(a.heute, () => erfuellungsbericht(m, r, { wunsch: berichtWunsch === true })); } catch { berichtFehler = true; }
      }
      /* 54-F13 Variantenvergleich: je Alternative (wunschnah, stabil) der Erfüllungsbericht auf demselben Bestand — nur auf ausdrückliche Anfrage
         (`alternativen`), nur bei Status „ok“ (ein Teilplan rechnet auf einem Teilbestand), nie ein halber Bericht: ohne Bericht steht `berichtFehler`. */
      let varianten = null;
      if (r && r.status === "ok" && Array.isArray(r.alternativen) && r.alternativen.length && mitBericht !== false) {
        melden({ phase: "bericht", erledigt: 0, gesamt: 1 });
        varianten = r.alternativen.filter((x) => x && Object.hasOwn(VARIANTEN_SCHLUESSEL, x.profil)).map((x) => {
          const e = x[ALTERNATIVE_ERGEBNIS];
          let b = null, f = false;
          if (!e) f = true;
          else { try { b = mitTagesdatum(a.heute, () => erfuellungsbericht(m, e, { wunsch: berichtWunsch === true })); } catch { f = true; } }
          return { schluessel: VARIANTEN_SCHLUESSEL[x.profil], bericht: b, berichtFehler: f };
        });
      }
      return { ok: true, ergebnis: { planer: r, bericht, berichtFehler, ...(varianten ? { varianten } : {}) } };
    }
    if (a.art === "verbessern") {
      melden({ phase: "verbessern", erledigt: 0, gesamt: 1 });
      return { ok: true, ergebnis: { verbessern: planVerbessern(m, a.ym, { ...opt, heute: a.heute }) } };
    }
    if (a.art === "uebernahme-pruefen") {
      melden({ phase: "pruefen", erledigt: 0, gesamt: 1 });
      const e = a.eingabe && typeof a.eingabe === "object" ? a.eingabe : {};
      return { ok: true, ergebnis: { uebernahme: uebernahmePruefen(m, a.ym, e.vorschlag, e.auswahl, e.kontext) } };
    }
    if (a.art === "uebernahme-anwenden") {
      melden({ phase: "anwenden", erledigt: 0, gesamt: 1 });
      const e = a.eingabe && typeof a.eingabe === "object" ? a.eingabe : {};
      return { ok: true, ergebnis: { uebernahme: uebernahmeAnwenden(m, a.ym, e.vorschlag, e.auswahl, e.kontext) } };
    }
    return { ok: false, code: "planer-auftrag-ungueltig" };
  } catch {
    return { ok: false, code: "planer-rechenfehler" };
  }
}

/** Umgebung des Fadens genau auf die übergebenen (vom Pool gefilterten) Schalter setzen. */
function umgebungSetzen(u) {
  for (const k of Object.keys(process.env)) delete process.env[k];
  if (u && typeof u === "object") for (const [k, v] of Object.entries(u)) if (typeof v === "string") process.env[k] = v;
}

if (parentPort && workerData && workerData.marke === RECHENWORKER_MARKE) {
  const port = parentPort;
  port.on("message", (n) => {
    if (!n || n.typ !== "rechnen") return;
    const id = n.id;
    /* Speichergrenze wirksam? (Heap-Grenze dieses Fadens in MB gegen die vom Pool verlangte) */
    const heapMb = getHeapStatistics().heap_size_limit / 1048576;
    if (!(typeof n.speicherHoechstMb === "number" && heapMb <= n.speicherHoechstMb)) { port.postMessage({ typ: "fehler", id, code: "planer-speicher-unwirksam" }); return; }
    umgebungSetzen(n.umgebung);
    const melden = (/** @type {any} */ s) => {
      try { port.postMessage({ typ: "fortschritt", id, phase: String(s.phase), erledigt: Number(s.erledigt), gesamt: Number(s.gesamt) }); } catch { /* nur Anzeige */ }
    };
    melden({ phase: "gestartet", erledigt: 0, gesamt: 1 });
    const r = /** @type {any} */ (rechnen({ ...n, bestand: tiefEinfrieren(n.bestand), ...(n.eingabe !== undefined ? { eingabe: tiefEinfrieren(n.eingabe) } : {}) }, melden));
    /* `r.abweichungen` wird nach dem Erfüllungsbericht (in rechnenOhneRahmen) auf dem Worker-Rückkanal nicht benötigt und sprengt sonst
       bei großen Betrieben die Ergebnisgrenze (`ergebnisMb`). Direkte `rechnen()`-Aufrufe behalten ihr vollständiges Ergebnis. */
    const ergebnis = r.ok && n.art === "vorschlag" && r.ergebnis && r.ergebnis.planer && typeof r.ergebnis.planer === "object"
      ? { ...r.ergebnis, planer: { ...r.ergebnis.planer } }
      : r.ergebnis;
    if (r.ok && n.art === "vorschlag" && ergebnis && ergebnis.planer && typeof ergebnis.planer === "object") {
      delete ergebnis.planer.abweichungen;
    }
    try {
      port.postMessage(r.ok ? { typ: "fertig", id, ergebnis } : { typ: "fehler", id, code: r.code });
    } catch {
      port.postMessage({ typ: "fehler", id, code: "planer-rechenfehler" });   // Ergebnis nicht übertragbar (etwa eine Funktion darin)
    }
  });
}
