/* ==========================================================================
   VARIANTE C, Schritt C4: HINWEISLAUF FÜR ALTFEHLER (F22, Entscheidung 1b)

   Unter Variante C (CENTRIC_TEILPUT_INKREMENTELL, Vorgabe aus) prüft ein Teil-PUT nur noch die Monate der Auswahl. Ein
   Altfehler in einem früheren Monat sperrt das Speichern dann nicht mehr — dafür meldet ihn dieser Lauf der Leitung des
   eigenen Betriebs. Er ändert weder Plan, Ist noch Stempel und sperrt nichts; geschrieben werden nur die Mitteilung und
   die Marke `einstellungen.altfehlerHinweis` (derselbe Befundstand wird nur einmal gemeldet, auch nach dem Löschen der
   Mitteilung). Nur in der App (keine Zustellart in ZUSTELLARTEN). Schalter aus: Der Lauf liest und schreibt nichts.

   Geprüft werden Einträge in Monaten vor dem laufenden: Kalendertag, Person, Dienstart, Art des Werts, Uhrzeiten, Pause,
   bestätigte Ist-Zeit ohne Beginn oder Ende, überlange Texte. Nicht geprüft: Regelverstöße (Ruhezeit u. a.) und der
   Vergleich mit dem eingefrorenen Ist. Die Mitteilung nennt nur Monate, Fehlerarten und Anzahlen, keine Personen.
   ========================================================================== */

import { createHash } from "node:crypto";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { laengeFehlerSchritte, unechterTag } from "./gestalt.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { pauseAngabe } from "./zeiterfassung.mjs";
import { teilputInkrementellAn } from "./schalter.mjs";
import { inHaeppchen, TAKT } from "./nachgeben.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";

export const HINWEIS_ART = "datenHinweis";
export const HINWEIS_QUELLE = "altfehler";
const UHR = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const MONATE_IM_TEXT = 6;
const TEXTE = Object.freeze({
  kalendertag: "Datum gibt es nicht", person: "Person unbekannt", dienstart: "Dienstart unbekannt", typ: "falscher Wert",
  zeit: "ungültige Uhrzeit", pause: "ungültige Pause", unvollstaendig: "Ist-Zeit unvollständig", laenge: "überlanger Text",
});
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const leer = (x) => x === undefined || x === null || x === "";

/** Die Fehlerarten eines Eintrags. */
function* eintragFehlerSchritte(feld, wert, { bekannt, dienste }) {
  const arten = [];
  if (!bekannt.person) arten.push("person");
  if (feld === "abweichungen") {
    if (typeof wert !== "string") arten.push("typ");
    else if (wert !== "" && wert !== "-" && !dienste.has(wert)) arten.push("dienstart");
  } else if (!istObjekt(wert)) arten.push("typ");
  else {
    if ([wert.start, wert.ende].some((u) => !leer(u) && !UHR.test(String(u)))) arten.push("zeit");
    /* Wie beim Speichern (gestalt.mjs): keine Angabe ist erlaubt, eine leere oder unmögliche Pause nicht. */
    if (wert.pause !== undefined && wert.pause !== null && !Number.isInteger(pauseAngabe(wert.pause))) arten.push("pause");
    if (feld === "erfassung" && wert.bestaetigt === true && leer(wert.start) !== leer(wert.ende)) arten.push("unvollstaendig");
  }
  if (yield* laengeFehlerSchritte(wert)) arten.push("laenge");
  return arten;
}

/** Befunde eines Betriebs in Monaten vor `heute`: [{ monat, art, feld, k }]. Rein, ändert nichts. */
export function* altfehlerSchritte(m, heute) {
  const befunde = [];
  if (!istObjekt(m)) return befunde;
  const laufend = String(heute).slice(0, 7);
  const personen = new Set((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => String(p.id)));
  const dienste = new Set((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(istObjekt).map((d) => String(d.id)));
  let z = 0;
  for (const feld of ["abweichungen", "erfassung", "einstempeln"]) {
    if (!istObjekt(m[feld])) continue;
    for (const [k, wert] of Object.entries(m[feld])) {
      if ((++z & (TAKT - 1)) === 0) yield;
      const [pid, tag = ""] = k.split("|");
      const monat = tag.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(monat) || monat >= laufend || wert === null) continue;
      const arten = yield* eintragFehlerSchritte(feld, wert, { bekannt: { person: personen.has(pid) }, dienste });
      if (unechterTag(tag)) arten.push("kalendertag");
      for (const art of arten) befunde.push({ monat, art, feld, k });
    }
  }
  return befunde;
}

/** Kennung eines Befundstands. */
export const befundAbdruck = (befunde) => createHash("sha256")
  .update(befunde.map((b) => `${b.monat} ${b.art} ${b.feld} ${b.k}`).sort().join("\n")).digest("hex").slice(0, 16);

/** Text der Mitteilung: je Monat die Fehlerarten mit Anzahl (neueste Monate zuerst), ohne Personenbezug. */
export function befundText(befunde) {
  const je = new Map();
  for (const b of befunde) {
    const x = je.get(b.monat) || new Map();
    x.set(b.art, (x.get(b.art) || 0) + 1);
    je.set(b.monat, x);
  }
  const monate = [...je.keys()].sort().reverse();
  const zeilen = monate.slice(0, MONATE_IM_TEXT).map((mo) => `${mo.slice(5)}/${mo.slice(0, 4)}: `
    + [...je.get(mo)].map(([art, n]) => `${TEXTE[art]} (${n})`).join(", "));
  const mehr = monate.length - zeilen.length;
  return `Nichts wurde geändert oder gesperrt. ${befunde.length} Fehler in früheren Monaten. ${zeilen.join("; ")}`
    + `${mehr > 0 ? `; dazu ${mehr} weitere Monate` : ""}.`;
}

/**
 * Der Betrieb mit neuer Mitteilung an jede aktive Leitung, oder null (nichts zu melden). Frühere Hinweise dieses Laufs
 * werden dabei ersetzt. Ohne aktive Leitung keine Marke. Rein.
 */
export function betriebMitHinweis(m, befunde, { heute, jetzt }) {
  if (!befunde.length) return null;
  const fuer = befundAbdruck(befunde);
  const e = istObjekt(m.einstellungen) ? m.einstellungen : {};
  if (istObjekt(e.altfehlerHinweis) && e.altfehlerHinweis.fuer === fuer) return null;
  const aktiv = (p) => istObjekt(p) && p.rolle === "leitung" && !p.anonym
    && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);
  const neu = (Array.isArray(m.personen) ? m.personen : []).filter(aktiv).map((p) => servermitteilung({
    id: `n-altfehler-${m.id}-${p.id}-${fuer}`, personId: p.id, art: HINWEIS_ART,
    titel: "Prüfhinweis: fehlerhafte Einträge in früheren Monaten", text: befundText(befunde),
    ziel: "betrieb", quelle: { art: HINWEIS_QUELLE } }));
  if (!neu.length) return null;
  const alt = (Array.isArray(m.nachrichten) ? m.nachrichten : [])
    .filter((n) => !(istObjekt(n) && istObjekt(n.quelle) && n.quelle.art === HINWEIS_QUELLE));
  return { ...m, einstellungen: { ...e, altfehlerHinweis: { fuer, am: jetzt.toISOString() } }, nachrichten: [...alt, ...neu] };
}

/**
 * Der Lauf im täglichen Takt. Je Raum unter der Raumsperre streng lesen; geschrieben wird nur, wenn es etwas Neues zu
 * melden gibt. Ein unlesbarer oder gerade gesperrter Raum zählt als Fehler und hält die anderen nicht auf.
 * @param {any} store @param {{ jetzt?: Date, abbruch?: () => boolean }} [o]
 * @returns {Promise<{ raeume: number, gemeldet: number, fehler: number, abgebrochen?: boolean }>}
 */
export async function altfehlerLauf(store, { jetzt = new Date(), abbruch = () => false } = {}) {
  const ergebnis = { raeume: 0, gemeldet: 0, fehler: 0 };
  if (!teilputInkrementellAn()) return ergebnis;
  if (abbruch()) return { ...ergebnis, abgebrochen: true };
  const heute = betriebstag(jetzt);
  const raeume = (await store.list({ prefix: "kern:" })).blobs.map((b) => b.key.slice("kern:".length));
  let abgebrochen = false;
  for (const raum of raeume) {
    if (abbruch()) { abgebrochen = true; break; }
    try {
      await unterRaumsperre(raum, async () => {
        if (abbruch()) { abgebrochen = true; return; }
        const mit = await bestandLesenStreng(store, raum);
        if (!mit || !mit.bestand || !Array.isArray(mit.bestand.mandanten)) return;
        ergebnis.raeume += 1;
        let neu = 0;
        const mandanten = [];
        for (const m of mit.bestand.mandanten) {
          if (abbruch()) { abgebrochen = true; return; }
          if (istObjekt(m) && m.id !== undefined && m.id !== null && !(await vertragLaufendFuerHintergrund(store, raum, m.id, heute))) {
            mandanten.push(m);
            continue;
          }
          const mitHinweis = betriebMitHinweis(m, await inHaeppchen(altfehlerSchritte(m, heute)), { heute, jetzt });
          if (mitHinweis) neu += 1;
          mandanten.push(mitHinweis || m);
        }
        if (!neu) return;
        if (abbruch()) { abgebrochen = true; return; }
        const erg = await bestandSchreiben(store, raum, { ...mit.bestand, mandanten },
          { erwarteterStand: mit.stand, durch: "Hinweislauf Altfehler" });
        if (erg && erg.ok === false) { ergebnis.fehler += 1; return; }
        ergebnis.gemeldet += neu;
      });
    } catch { ergebnis.fehler += 1; }
  }
  return abgebrochen ? { ...ergebnis, abgebrochen: true } : ergebnis;
}
