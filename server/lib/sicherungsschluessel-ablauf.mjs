/* ==========================================================================
   ABLAUF DER SICHERUNGSSCHLÜSSEL: STATUS UND VORWARNUNG (Betreiberentscheidung 9, 15.12.2026)

   Mit den kürzeren Höchstlaufzeiten (180 Tage Datensicherung, 7 Tage Einzelfall) läuft ein Schlüssel öfter ab. Eine
   Sicherungsautomatisierung, die dann still ausfällt, wäre der Preis. Diese Datei beantwortet für die Alarmierung (ein
   späterer Dienst, der Betreiber benachrichtigt): Welche Sicherungskette ist bald zu erneuern, welche ist unterbrochen?

   Sie liefert nur Werte. Sie benachrichtigt niemanden, schreibt nichts, widerruft nichts, beginnt keine neue
   Schlüsselepoche und nennt keine Schlüssel (nur die achtstellige Kennung der Liste der Leitung). Aufrufer ist
   kein Endpunkt und kein Zeitlauf; der Dienst, der sie nutzt, entscheidet über Kanal, Takt und Begrenzung von
   Wiederholungen. Dafür trägt jede Meldung eine feste `id` je Schlüssel und Stufe.

   KETTE. Ein Betrieb hat je Zweck mit wiederkehrendem Abruf (Datensicherung, Lohnabrechnung) eine Kette von Schlüsseln.
   Ein Nachfolger mit genügend Restlaufzeit entschärft den Ablauf seines Vorgängers (Übergang, höchstens fünf aktive
   je Betrieb). Erst wenn kein wirksamer Schlüssel mehr da ist, ist die Kette unterbrochen. Schlüssel ohne Zweck (vor
   Nr. 46) zählen zur Datensicherung. Einmalige Zwecke (Einzelfall, Anbieterwechsel) enden planmäßig und warnen nie.

   STUFEN (Reihenfolge): ok, hinweis, bald, dringend, unterbrochen; dazu „unbekannt", wenn die Ablage nicht lesbar ist
   (das ist selbst meldepflichtig, nicht „ok"). „ruhend" ist nur der Zustand einer Kette, die vor mehr als 30 Tagen
   endete: Wer seine Automatisierung aufgegeben hat, wird nicht ewig erinnert.
   - bald: Restlaufzeit höchstens `baldTage` (Datensicherung 30, Lohnabrechnung 21): jetzt erneuern.
   - dringend: höchstens 7 Tage.
   - hinweis: kein Handlungsdruck, aber der beste Schlüssel ist länger angelegt als die heutige Höchstlaufzeit (Übergang,
     er läuft bis zu seinem Ende weiter), oder die Leitung hat den letzten Schlüssel bewusst beendet.

   WIRKSAM. Ein Schlüssel zählt nicht, wenn er abgelaufen ist, einen Widerrufsvermerk hat, nicht in der heutigen
   Schlüsselepoche angelegt wurde (nach einer Wiederherstellung gilt keiner mehr) oder keinen Ersteller trägt. Mit
   `pruefen` (die Prüfung beim Gebrauch, arbeitssitzung.mjs) kommt hinzu, dass sein Ersteller noch Leitung ist. Ohne
   `pruefen` wird das nicht beurteilt; die Funktion ist dann ein Befund aus der Ablage allein. `pruefen` kann die
   Schlüsselepoche beginnen und gehört deshalb nur in den Serverprozess (siehe B2 in sicherungsschluessel.mjs).

   WIEDERANLAUF. Eine zurückgespielte Ablage zeigt die Epoche (nur gelesen, schluesselepoche.mjs) als ungültig: Alle
   Ketten gelten dann als unterbrochen. Hat der Dienst danach die frühere Schlüssel beendet, bleibt die Unterbrechung
   über die Widerrufsvermerke sichtbar, bis die Leitung einen neuen Schlüssel angelegt hat.
   ========================================================================== */

import { sitzungsSpeicher } from "./sitzungen.mjs";
import { dauerhaftUnlesbar } from "./konten.mjs";
import { SK_HOECHST_TAGE, SK_ZWECKE, widerrufText } from "./sicherungsschluessel.mjs";
import { schluesselEpocheLesen } from "./schluesselepoche.mjs";

const TAG = 86400000;

/** Wann je Zweck gewarnt wird: Restlaufzeit in Tagen. Gilt nur für Zwecke mit wiederkehrendem Abruf. */
export const SK_ABLAUF_WARNUNG = Object.freeze({
  datensicherung: Object.freeze({ baldTage: 30, dringendTage: 7 }),
  lohnabrechnung: Object.freeze({ baldTage: 21, dringendTage: 7 }),
});
const WARNUNG_STANDARD = Object.freeze({ baldTage: 30, dringendTage: 7 });
/** So lange nach dem Ende einer Kette oder eines Widerrufs gilt die Unterbrechung als aktuell. */
export const SK_UNTERBRECHUNG_TAGE = 30;
/** Gründe, die die Leitung selbst gewollt hat: ein Hinweis, keine Störung. */
const GEWOLLT = new Set(["von-der-leitung-widerrufen", "vorzeitig-abgeloest"]);
/** Schwere der Stufen; „ruhend" zählt wie „ok". */
const RANG = { ok: 0, ruhend: 0, hinweis: 1, bald: 2, dringend: 3, unterbrochen: 4, unbekannt: 5 };
const schlimmer = (a, b) => (RANG[a] >= RANG[b] ? a : b);

const warnungFuer = (zweck) => (Object.prototype.hasOwnProperty.call(SK_ABLAUF_WARNUNG, zweck) ? SK_ABLAUF_WARNUNG[zweck] : WARNUNG_STANDARD);
const zweckText = (zweck) => (Object.prototype.hasOwnProperty.call(SK_ZWECKE, zweck) ? SK_ZWECKE[zweck].text : "Datensicherung");
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const nichtLeer = (x) => typeof x === "string" && x.length > 0;

/** Die Kette, zu der ein Schlüssel gehört: sein Zweck, ohne Zweck die Datensicherung; `null`: einmaliger Zweck. */
function ketteVon(sk) {
  const zweck = typeof sk.zweck === "string" && Object.prototype.hasOwnProperty.call(SK_ZWECKE, sk.zweck) ? sk.zweck : "datensicherung";
  return SK_ZWECKE[zweck].wiederkehrend ? zweck : null;
}

function meldung({ stufe, art, raum, mandantId, zweck = null, kennung = null, tageBis = null, grund = null, text }) {
  return { id: ["sk-ablauf", stufe, raum, mandantId, zweck || "-", kennung || "-"].join("|"), art, stufe, raum, mandantId,
    zweck, kennung, tageBis, grund, text };
}

/**
 * Den Stand der Sicherungsschlüssel aller Betriebe erheben. Nur lesend.
 * @param {{ablage?: any, jetzt?: () => number, pruefen?: ((sk: any) => Promise<{ok: boolean, endgueltig?: boolean}>)|null}} [o]
 * @returns {Promise<any>}  `{ ok, stufe, erhoben, epoche, betriebe, meldungen, unlesbar }`; bei nicht lesbarer Ablage
 *   `{ ok: false, stufe: "unbekannt", grund: "ablage-nicht-lesbar", ... }`
 */
export async function sicherungsschluesselAblauf({ ablage = null, jetzt = Date.now, pruefen = null } = {}) {
  const a = ablage || sitzungsSpeicher();
  const t = jetzt();
  const epoche = await schluesselEpocheLesen({ ablage: a });
  const epocheWert = "epoche" in epoche ? epoche.epoche : null;
  const epocheAus = "epoche" in epoche ? { ok: true } : { ok: false, grund: epoche.grund };
  const unbekannt = () => ({ ok: false, stufe: "unbekannt", grund: "ablage-nicht-lesbar", erhoben: iso(t), epoche: epocheAus,
    betriebe: [], unlesbar: 0, meldungen: [meldung({ stufe: "unbekannt", art: "sk-ablauf-unbekannt", raum: "-", mandantId: "-",
      text: "Der Ablauf der Sicherungsschlüssel lässt sich nicht feststellen (Ablage nicht lesbar)." })] });

  /** @type {Map<string, {raum: string, mandantId: string, keys: {hashHex: string, sk: any}[], vermerke: any[]}>} */
  const betriebe = new Map();
  const betrieb = (raum, mandantId) => {
    const k = `${raum}\u0000${mandantId}`;
    if (!betriebe.has(k)) betriebe.set(k, { raum, mandantId, keys: [], vermerke: [] });
    return /** @type {any} */ (betriebe.get(k));
  };
  let unlesbar = 0;
  const widerrufen = new Set();
  try {
    const { blobs: vBlobs } = await a.list({ prefix: "skw:" });
    for (const b of vBlobs) {
      widerrufen.add(b.key.slice(4));
      let v;
      try { v = await a.get(b.key, { type: "json" }); } catch (e) { if (!dauerhaftUnlesbar(e)) throw e; unlesbar++; continue; }
      if (!v || !nichtLeer(v.bestand) || !nichtLeer(v.mandantId)) continue;
      const am = Date.parse(v.am);
      if (!Number.isFinite(am) || am + SK_UNTERBRECHUNG_TAGE * TAG < t || am > t + TAG) continue;
      if (Number.isFinite(v.bis) && v.bis < t) continue;
      betrieb(v.bestand, v.mandantId).vermerke.push({ kennung: b.key.slice(4, 12), grund: String(v.grund || ""), am,
        zweck: typeof v.zweck === "string" ? v.zweck : null });
    }
    const { blobs } = await a.list({ prefix: "sk:" });
    for (const b of blobs) {
      let sk;
      try { sk = await a.get(b.key, { type: "json" }); } catch (e) { if (!dauerhaftUnlesbar(e)) throw e; unlesbar++; continue; }
      if (!sk || typeof sk !== "object" || !nichtLeer(sk.bestand) || !nichtLeer(sk.mandantId)) continue;
      if (widerrufen.has(b.key.slice(3))) continue;
      betrieb(sk.bestand, sk.mandantId).keys.push({ hashHex: b.key.slice(3), sk });
    }
  } catch { return unbekannt(); }

  /** @type {any[]} */ const ausgabe = [];
  /** @type {any[]} */ const meldungen = [];
  const reihenfolge = [...betriebe.values()].sort((x, y) => `${x.raum}|${x.mandantId}`.localeCompare(`${y.raum}|${y.mandantId}`));
  for (const bt of reihenfolge) {
    /** @type {Map<string, any[]>} */
    const ketten = new Map();
    for (const { hashHex, sk } of bt.keys) {
      const zweck = ketteVon(sk);
      if (!zweck) continue;
      const bis = Number(sk.bis);
      const angelegt = Date.parse(sk.angelegt);
      const hoechst = (Object.prototype.hasOwnProperty.call(SK_ZWECKE, sk.zweck) ? SK_ZWECKE[sk.zweck].hoechstTage : SK_HOECHST_TAGE);
      const ueberlang = Number.isFinite(bis) && Number.isFinite(angelegt) && bis - angelegt > (hoechst + 1) * TAG;
      /** @type {"gueltig"|"abgelaufen"|"ohne-wirkung"|"nicht-pruefbar"} */
      let zustand = "gueltig";
      if (!(bis >= t)) zustand = "abgelaufen";
      else if (epocheWert === null || !nichtLeer(sk.epoche) || sk.epoche !== epocheWert || sk.ersteller === undefined || sk.ersteller === null) zustand = "ohne-wirkung";
      else if (typeof pruefen === "function") {
        try {
          const p = await pruefen(sk);
          if (!p.ok) zustand = p.endgueltig ? "ohne-wirkung" : "nicht-pruefbar";
        } catch { zustand = "nicht-pruefbar"; }
      }
      const zeile = { kennung: hashHex.slice(0, 8), zustand, angelegt: iso(angelegt), gueltigBis: iso(bis),
        tageBis: zustand === "abgelaufen" || !Number.isFinite(bis) ? null : Math.ceil((bis - t) / TAG),
        ersetzt: false, ueberlang, ...(ueberlang ? { erneuernEmpfohlenBis: iso(angelegt + hoechst * TAG) } : {}), _bis: bis };
      if (!ketten.has(zweck)) ketten.set(zweck, []);
      /** @type {any[]} */ (ketten.get(zweck)).push(zeile);
    }

    const kettenAus = [];
    let stufe = "ok";
    let hatWirksam = false;
    for (const [zweck, zeilen] of ketten) {
      zeilen.sort((x, y) => (y._bis || 0) - (x._bis || 0) || x.kennung.localeCompare(y.kennung));
      const warn = warnungFuer(zweck);
      const wirksam = zeilen.filter((z) => z.zustand === "gueltig" || z.zustand === "nicht-pruefbar");
      /** @type {any} */
      let k;
      if (wirksam.length) {
        hatWirksam = true;
        const bester = wirksam[0];
        for (const z of wirksam) z.ersetzt = z !== bester && bester.tageBis > warn.baldTage;
        const kStufe = bester.tageBis <= warn.dringendTage ? "dringend" : bester.tageBis <= warn.baldTage ? "bald"
          : (bester.ueberlang ? "hinweis" : "ok");
        k = { zweck, stufe: kStufe, tageBis: bester.tageBis, naechsterAblauf: bester.gueltigBis,
          erneuernAb: iso(bester._bis - warn.baldTage * TAG), erneuernSpaetestens: iso(bester._bis - warn.dringendTage * TAG) };
        if (kStufe === "bald" || kStufe === "dringend") {
          meldungen.push(meldung({ stufe: kStufe, art: kStufe === "bald" ? "sk-ablauf-bald" : "sk-ablauf-dringend", raum: bt.raum,
            mandantId: bt.mandantId, zweck, kennung: bester.kennung, tageBis: bester.tageBis,
            text: `Der Sicherungsschlüssel ${bester.kennung} (${zweckText(zweck)}) läuft in ${bester.tageBis} Tagen ab. `
              + (kStufe === "bald" ? "Bitte rechtzeitig einen neuen anlegen, einen Lauf von Hand prüfen und die Automatisierung umstellen."
                : "Ohne neuen Schlüssel fällt die automatische Sicherung bald aus.") }));
        }
      } else {
        const juengstesEnde = Math.max(...zeilen.map((z) => (Number.isFinite(z._bis) ? z._bis : 0)));
        const aktuell = juengstesEnde + SK_UNTERBRECHUNG_TAGE * TAG >= t;
        k = { zweck, stufe: aktuell ? "unterbrochen" : "ruhend", tageBis: null, naechsterAblauf: null,
          seit: juengstesEnde && juengstesEnde <= t ? iso(juengstesEnde) : null };
        if (aktuell) {
          const kennung = zeilen[0].kennung;
          meldungen.push(meldung({ stufe: "unterbrochen", art: "sk-kette-unterbrochen", raum: bt.raum, mandantId: bt.mandantId,
            zweck, kennung, text: `Für ${zweckText(zweck)} gilt kein wirksamer Sicherungsschlüssel mehr. Eine automatische Sicherung `
              + "damit fällt aus, bis die Leitung einen neuen Schlüssel anlegt." }));
        }
      }
      k.schluessel = zeilen.map(({ _bis, ...z }) => z);
      stufe = schlimmer(stufe, k.stufe);
      kettenAus.push(k);
    }

    /* Ohne jeden wirksamen Schlüssel: Was haben die jüngsten Widerrufe gesagt? Nach einer Wiederherstellung sind alle
       Schlüssel gelöscht, die Vermerke sind das, was bleibt. Einmalige Zwecke zählen nicht. */
    let grund = null;
    if (!hatWirksam) {
      const relevant = bt.vermerke
        .filter((v) => !(v.zweck && Object.prototype.hasOwnProperty.call(SK_ZWECKE, v.zweck) && !SK_ZWECKE[v.zweck].wiederkehrend))
        .sort((x, y) => y.am - x.am);
      const system = relevant.find((v) => !GEWOLLT.has(v.grund));
      const gewollt = relevant[0];
      if (system && !kettenAus.some((k) => k.stufe === "unterbrochen")) {
        grund = system.grund;
        stufe = schlimmer(stufe, "unterbrochen");
        meldungen.push(meldung({ stufe: "unterbrochen", art: "sk-kette-unterbrochen", raum: bt.raum, mandantId: bt.mandantId,
          kennung: system.kennung, grund: system.grund, text: `Es gilt kein Sicherungsschlüssel mehr: ${widerrufText(system.grund)} `
            + "Eine automatische Sicherung fällt aus, bis die Leitung einen neuen Schlüssel anlegt." }));
      } else if (gewollt && !system && !kettenAus.length) {
        grund = gewollt.grund;
        stufe = schlimmer(stufe, "hinweis");
      }
    }
    if (!kettenAus.length && !grund) continue;
    ausgabe.push({ raum: bt.raum, mandantId: bt.mandantId, stufe, ...(grund ? { grund } : {}), ketten: kettenAus });
  }

  const gesamt = ausgabe.reduce((s, b) => schlimmer(s, b.stufe), "ok");
  return { ok: true, stufe: gesamt, erhoben: iso(t), epoche: epocheAus, betriebe: ausgabe, meldungen, unlesbar };
}
