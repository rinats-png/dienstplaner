/* ==========================================================================
   ABLAUF DER SICHERUNGSSCHLÜSSEL: STATUS UND VORWARNUNG (Betreiberentscheidung 9, 15.12.2026)

   Mit den kürzeren Höchstlaufzeiten (180 Tage Datensicherung, 7 Tage Einzelfall) läuft ein Schlüssel öfter ab. Eine
   Sicherungsautomatisierung, die dann still ausfällt, wäre der Preis. Diese Datei beantwortet für die Alarmierung (ein
   späterer Dienst, der Betreiber benachrichtigt): Welche Sicherungskette ist bald zu erneuern, welche ist unterbrochen?

   WICHTIG: Bis die Alarmierung (Betreiberentscheidung 8) diese Funktion aufruft, wirkt keine Vorwarnung. Hier ist nur die
   Datenfunktion bereitgestellt; die Warnung gilt erst mit dem Anschluss als geliefert.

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
import { SK_HOECHST_TAGE, SK_HOECHSTZAHL, SK_ZWECKE, widerrufText } from "./sicherungsschluessel.mjs";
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
/** Außerhalb dessen, was ein Date darstellt (±8,64e15 ms), wirft toISOString: dort gibt es keine Zeitangabe. */
const iso = (ms) => (Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : null);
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

  /** @type {Record<string, {raum: string, mandantId: string, keys: {hashHex: string, sk: any}[], vermerke: any[]}>} */
  const betriebe = Object.create(null);
  const betrieb = (raum, mandantId) => {
    const k = `${raum}\u0000${mandantId}`;
    return betriebe[k] || (betriebe[k] = { raum, mandantId, keys: [], vermerke: [] });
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
  const reihenfolge = Object.values(betriebe).sort((x, y) => `${x.raum}|${x.mandantId}`.localeCompare(`${y.raum}|${y.mandantId}`));
  for (const bt of reihenfolge) {
    try {
      const r = await betriebBewerten(bt, { t, epocheWert, pruefen });
      if (r.eintrag) ausgabe.push(r.eintrag);
      meldungen.push(...r.meldungen);
    } catch {
      /* Eine Ausnahme bei diesem Betrieb betrifft nur ihn. */
      ausgabe.push({ raum: bt.raum, mandantId: bt.mandantId, stufe: "unbekannt", grund: "auswertung-fehlgeschlagen", ketten: [] });
      meldungen.push(meldung({ stufe: "unbekannt", art: "sk-ablauf-unbekannt", raum: bt.raum, mandantId: bt.mandantId,
        grund: "auswertung-fehlgeschlagen", text: "Der Ablauf der Sicherungsschlüssel dieses Betriebs lässt sich nicht feststellen." }));
    }
  }
  /* Ein unlesbarer Schlüssel lässt sich keinem Betrieb zuordnen: ob eine Kette fehlt, ist unbekannt, nicht ok. */
  if (unlesbar > 0) {
    meldungen.push(meldung({ stufe: "unbekannt", art: "sk-ablauf-unbekannt", raum: "-", mandantId: "-", kennung: "unlesbar",
      grund: "schluessel-unlesbar", text: `${unlesbar} Sicherungsschlüssel oder Widerrufsvermerk(e) lassen sich nicht lesen; ob dadurch eine Sicherungskette fehlt, ist unbekannt.` }));
  }

  const gesamt = ausgabe.reduce((s, b) => schlimmer(s, b.stufe), unlesbar > 0 ? "unbekannt" : "ok");
  return { ok: true, stufe: gesamt, erhoben: iso(t), epoche: epocheAus, betriebe: ausgabe, meldungen, unlesbar };
}

/**
 * Ein Betrieb: Ketten je Zweck, dann die Widerrufsvermerke je Zweck. Wirft nur bei einem Fehler im Code; der Aufrufer macht
 * daraus „unbekannt" für genau diesen Betrieb.
 */
async function betriebBewerten(bt, { t, epocheWert, pruefen }) {
  /** @type {any[]} */ const meldungen = [];
  /** @type {Record<string, any[]>} */
  const reihen = Object.create(null);
  /** @type {string[]} */ const defekt = [];
  let aktiv = 0;
  for (const { hashHex, sk } of bt.keys) {
    /* Ein Ablauf, der keine Zeit ist (Text, Unendlich, weit jenseits jeder erlaubten Laufzeit): beschädigt, nicht „ok". */
    const roh = sk.bis;
    const bis = typeof roh === "number" ? roh : NaN;
    if (roh !== undefined && roh !== null && (!Number.isFinite(bis) || bis > t + 400 * TAG || bis > 8.64e15)) {
      defekt.push(hashHex.slice(0, 8));
      continue;
    }
    const zweck = ketteVon(sk);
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
    /* Wie beim Anlegen gezählt (daten.mjs): aktiv, wer nicht abgelaufen und nicht endgültig wirkungslos ist; auch Einmal-Zwecke. */
    if (zustand === "gueltig" || zustand === "nicht-pruefbar") aktiv++;
    if (!zweck) continue;
    const zeile = { kennung: hashHex.slice(0, 8), zustand, angelegt: iso(angelegt), gueltigBis: iso(bis),
      tageBis: zustand === "abgelaufen" || !Number.isFinite(bis) ? null : Math.ceil((bis - t) / TAG),
      ersetzt: false, ueberlang, ...(ueberlang ? { erneuernEmpfohlenBis: iso(angelegt + hoechst * TAG) } : {}), _bis: bis };
    (reihen[zweck] || (reihen[zweck] = [])).push(zeile);
  }

  /** @type {any[]} */ const kettenAus = [];
  const wirksameZwecke = new Set();
  for (const zweck of Object.keys(reihen)) {
    const zeilen = reihen[zweck];
    zeilen.sort((x, y) => (y._bis || 0) - (x._bis || 0) || x.kennung.localeCompare(y.kennung));
    const warn = warnungFuer(zweck);
    const wirksam = zeilen.filter((z) => z.zustand === "gueltig" || z.zustand === "nicht-pruefbar");
    /** @type {any} */
    let k;
    if (wirksam.length) {
      wirksameZwecke.add(zweck);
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
        /* Review N2: Mit fünf aktiven Schlüsseln liefert das Anlegen 409; die Erneuerung scheitert, bevor sie beginnt. */
        if (aktiv >= SK_HOECHSTZAHL) {
          meldungen.push(meldung({ stufe: kStufe, art: "sk-erneuerung-blockiert", raum: bt.raum, mandantId: bt.mandantId, zweck,
            kennung: bester.kennung, tageBis: bester.tageBis,
            text: `Es gibt schon ${aktiv} aktive Sicherungsschlüssel (höchstens ${SK_HOECHSTZAHL}): Ein neuer Schlüssel für ${zweckText(zweck)} `
              + "lässt sich erst anlegen, wenn die Leitung einen nicht mehr benötigten widerruft." }));
        }
      }
    } else {
      const juengstesEnde = Math.max(...zeilen.map((z) => (Number.isFinite(z._bis) ? z._bis : 0)));
      const aktuell = juengstesEnde + SK_UNTERBRECHUNG_TAGE * TAG >= t;
      k = { zweck, stufe: aktuell ? "unterbrochen" : "ruhend", tageBis: null, naechsterAblauf: null,
        seit: juengstesEnde && juengstesEnde <= t ? iso(juengstesEnde) : null };
      if (aktuell) {
        meldungen.push(meldung({ stufe: "unterbrochen", art: "sk-kette-unterbrochen", raum: bt.raum, mandantId: bt.mandantId,
          zweck, kennung: zeilen[0].kennung, text: `Für ${zweckText(zweck)} gilt kein wirksamer Sicherungsschlüssel mehr. Eine automatische Sicherung `
            + "damit fällt aus, bis die Leitung einen neuen Schlüssel anlegt." }));
      }
    }
    k.schluessel = zeilen.map(({ _bis, ...z }) => z);
    kettenAus.push(k);
  }

  /* Review A1: Die Widerrufsvermerke je Zweck, unabhängig davon, ob ein anderer Zweck noch wirksam ist. Nach einer
     Wiederherstellung sind alle Schlüssel gelöscht, die Vermerke sind das, was bleibt. Einmalige Zwecke zählen nicht;
     Vermerke ohne Zweck (älter) zählen für die Datensicherung. Ein wirksamer Schlüssel desselben Zwecks beendet die Sache. */
  /** @type {Record<string, any[]>} */
  const vermerkeJeZweck = Object.create(null);
  for (const v of bt.vermerke) {
    const z = v.zweck && Object.prototype.hasOwnProperty.call(SK_ZWECKE, v.zweck) ? v.zweck : "datensicherung";
    if (!SK_ZWECKE[z].wiederkehrend) continue;
    (vermerkeJeZweck[z] || (vermerkeJeZweck[z] = [])).push(v);
  }
  /** @type {string|null} */
  let grund = null;
  for (const zweck of Object.keys(vermerkeJeZweck)) {
    if (wirksameZwecke.has(zweck)) continue;
    const vorhanden = kettenAus.find((k) => k.zweck === zweck);
    if (vorhanden && vorhanden.stufe === "unterbrochen") continue;
    const liste = vermerkeJeZweck[zweck].sort((x, y) => y.am - x.am);
    const system = liste.find((v) => !GEWOLLT.has(v.grund));
    /** @type {any} */
    let k = null;
    if (system) {
      k = { zweck, stufe: "unterbrochen", tageBis: null, naechsterAblauf: null, seit: iso(system.am), grund: system.grund, schluessel: [] };
      meldungen.push(meldung({ stufe: "unterbrochen", art: "sk-kette-unterbrochen", raum: bt.raum, mandantId: bt.mandantId, zweck,
        kennung: system.kennung, grund: system.grund, text: `Es gilt kein Sicherungsschlüssel (${zweckText(zweck)}) mehr: ${widerrufText(system.grund)} `
          + "Eine automatische Sicherung fällt aus, bis die Leitung einen neuen Schlüssel anlegt." }));
    } else if (!vorhanden) {
      k = { zweck, stufe: "hinweis", tageBis: null, naechsterAblauf: null, seit: iso(liste[0].am), grund: liste[0].grund, schluessel: [] };
    }
    if (!k) continue;
    if (vorhanden) kettenAus.splice(kettenAus.indexOf(vorhanden), 1);
    kettenAus.push(k);
    if (k.stufe === "unterbrochen" || !grund) grund = k.grund;
  }

  let stufe = kettenAus.reduce((s, k) => schlimmer(s, k.stufe), "ok");
  if (defekt.length) {
    stufe = "unbekannt";
    grund = "schluessel-defekt";
    meldungen.push(meldung({ stufe: "unbekannt", art: "sk-ablauf-unbekannt", raum: bt.raum, mandantId: bt.mandantId, kennung: defekt[0],
      grund: "schluessel-defekt", text: `Der Sicherungsschlüssel ${defekt[0]} hat einen unbrauchbaren Ablauf; der Stand dieses Betriebs lässt sich nicht feststellen.` }));
  }
  if (!kettenAus.length && !grund) return { eintrag: null, meldungen };
  kettenAus.sort((x, y) => x.zweck.localeCompare(y.zweck));
  return { eintrag: { raum: bt.raum, mandantId: bt.mandantId, stufe, ...(grund ? { grund } : {}), aktiv, grenze: SK_HOECHSTZAHL, ketten: kettenAus },
    meldungen };
}
