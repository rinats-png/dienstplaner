/* ==========================================================================
   SENDEFRIST — eine Gegenstelle, die nicht liest, hält keinen Speicher fest

   Was der Server noch nicht gesendet hat, liegt in seinem Speicher. Node setzt
   dem Senden von sich aus keine Grenze. Hier gelten zwei:
   - STILLSTAND: Nimmt die Gegenstelle so lange kein weiteres Stück an, endet
     die Verbindung.
   - HÖCHSTDAUER: auch wer tröpfchenweise liest, ist nach dieser Zeit fertig.
   Beide sind so weit gewählt, dass eine schwache Leitung sie nicht reißt
   (server/lib/antwortpuffer.mjs begrenzt, wie viel zugleich offen sein darf).
   ========================================================================== */
import { Transform } from "node:stream";

/** Stellschrauben; nur für Prüfungen verstellbar. */
export const SENDEFRIST = {
  /* Zwei Minuten ohne Fortschritt. Puffer im Betriebssystem leeren sich schubweise (bis rund 1 bis 2 MB je Schub) —
     bei 20 KB/s liegen dazwischen höchstens etwa 100 Sekunden. */
  stillstandMs: 120_000,
  /* 15 Minuten für die ganze Antwort: auch die größte gemessene Antwort kommt damit bei geringer Übertragungsrate zwischen
     Server und Proxy an; vom Proxy zum Gerät geht sie verdichtet, also mit einem Bruchteil davon. */
  hoechstMs: 15 * 60_000,
  /** In Stücken dieser Größe wird weitergereicht, damit Fortschritt sichtbar ist. */
  stueck: 64 * 1024,
};

/** Große Stücke (ein Text von vielen Megabyte) ohne Kopie zerlegen. */
function zerlegt(groesse) {
  return new Transform({
    writableHighWaterMark: groesse,
    readableHighWaterMark: groesse,
    transform(stueck, _enc, fertig) {
      for (let i = 0; i < stueck.length; i += groesse) this.push(stueck.subarray(i, i + groesse));
      fertig();
    },
  });
}

/**
 * Den Strom an `ziel` senden. Erfüllt, sobald `ziel` geschlossen ist; bricht `ziel` ab, wenn eine Frist reißt. In jedem
 * Ausgang wird die Quelle geschlossen.
 * @param {import("node:stream").Readable} quelle
 * @param {import("node:stream").Writable} ziel  die Antwort (ServerResponse)
 * @returns {Promise<void>}
 */
export function mitSendefristSenden(quelle, ziel) {
  return new Promise((erfuellt, verworfen) => {
    const teiler = zerlegt(SENDEFRIST.stueck);
    let stillstand = /** @type {any} */ (null);
    let hoechst = /** @type {any} */ (null);
    const raeumen = () => {
      clearTimeout(stillstand);
      clearTimeout(hoechst);
      quelle.destroy();
      teiler.destroy();
    };
    const abbrechen = () => ziel.destroy();
    const weiter = () => {
      clearTimeout(stillstand);
      stillstand = setTimeout(abbrechen, SENDEFRIST.stillstandMs);
    };
    ziel.once("close", () => { raeumen(); erfuellt(); });
    ziel.on("error", (e) => { raeumen(); verworfen(e); });
    quelle.on("error", (e) => { raeumen(); verworfen(e); });
    /* Schon weg: nichts senden, nur die Quelle freigeben. */
    if (ziel.destroyed || ziel.closed) { raeumen(); erfuellt(); return; }
    hoechst = setTimeout(abbrechen, SENDEFRIST.hoechstMs);
    weiter();
    /* Ein Stück geht erst weiter, wenn das Ziel Platz hat (pipe): Jedes ist ein Fortschritt. */
    teiler.on("data", weiter);
    quelle.pipe(teiler).pipe(ziel);
  });
}
