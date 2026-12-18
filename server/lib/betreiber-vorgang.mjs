/* ==========================================================================
   WIEDERHOLSCHUTZ FÜR BETREIBERAKTIONEN (nur im Arbeitsspeicher)

   Geht die Antwort auf „Betrieb anlegen" oder „Zugänge erzeugen" verloren,
   legte ein neuer Versuch einen zweiten Datenraum bzw. zusätzliche Codes an.
   Der Client schickt deshalb eine zufällige Vorgangskennung (`vorgang`); wer
   sie nicht schickt, wird wie bisher behandelt.

   Muster wie bei den Importvorgängen (import/vorgaenge.mjs): nur Speicher,
   an die Sitzung gebunden, begrenzt, mit Ablauf. Es läuft genau ein Prozess
   je Ablage (prozesssperre.mjs). Ein Neustart vergisst alles.

   Gespeichert werden nur Prüfsummen (Schlüssel aus Sitzungsmerkmal, Weg und
   Kennung; Fingerabdruck der Angaben) und ein Ergebnis OHNE Geheimnisse —
   nie Codes, nie der Code des zweiten Faktors.

   Die Aufrufer fragen erst NACH Anmeldung, Recht, Bremse und zweitem Faktor.
   ========================================================================== */

import { createHash } from "node:crypto";
import { DAUER_BETREIBER } from "./sitzungen.mjs";

/** Länger als eine Betreibersitzung muss kein Vermerk leben. */
export const FRIST_MS = DAUER_BETREIBER;
/** Höchstzahl der Vermerke: gesamt und je Sitzung. Voll heißt abweisen, nicht verdrängen. */
export const HOECHST = Object.freeze({ gesamt: 500, jeSitzung: 50 });

const KENNUNG = /^[0-9a-f]{32}$/;
const hash = (s) => createHash("sha256").update(s).digest("hex");

/** @type {Map<string, {sitzung: string, abdruck: string, angelegt: number, zustand: "laeuft"|"offen"|"fertig", ergebnis: any}>} */
const VORGAENGE = new Map();

function aufraeumen(jetzt) {
  for (const [k, v] of VORGAENGE)
    if (v.zustand !== "laeuft" && jetzt - v.angelegt > FRIST_MS) VORGAENGE.delete(k);
}

const OHNE = Object.freeze({ ok: true, beginnen() {}, erledigt() {}, freigeben() {} });

/**
 * Den Vorgang belegen. Ohne `await` zwischen Nachsehen und Belegen: Zwei gleichzeitige Anfragen mit derselben Kennung
 * führen nie beide aus.
 *
 * `ok: true`: ausführen. `beginnen()` unmittelbar vor dem ersten sichtbaren Schreiben, `erledigt(ergebnis)` nach dem
 * Erfolg, `freigeben()` immer am Ende (ohne Schreiben wird die Kennung wieder frei, nach begonnenem Schreiben bleibt sie
 * als „offen" belegt).
 *
 * @param {{merkmal: string|null, weg: string, vorgang: unknown, angaben: unknown}} anfrage
 * @returns {{ok: true, beginnen: () => void, erledigt: (ergebnis: any) => void, freigeben: () => void}
 *   | {ok: false, grund: "ungueltig"|"abweichend"|"laeuft"|"offen"|"fertig"|"voll", ergebnis?: any}}
 */
export function vorgangBelegen({ merkmal, weg, vorgang, angaben }, jetzt = Date.now()) {
  if (vorgang === undefined) return OHNE;
  if (typeof vorgang !== "string" || !KENNUNG.test(vorgang) || !merkmal) return { ok: false, grund: "ungueltig" };
  aufraeumen(jetzt);
  const sitzung = hash(merkmal);
  const schluessel = hash(`${sitzung}\0${weg}\0${vorgang}`);
  const abdruck = hash(JSON.stringify(angaben));
  const alt = VORGAENGE.get(schluessel);
  if (alt) {
    if (alt.abdruck !== abdruck) return { ok: false, grund: "abweichend" };
    return { ok: false, grund: alt.zustand, ergebnis: alt.ergebnis };
  }
  if (VORGAENGE.size >= HOECHST.gesamt
      || [...VORGAENGE.values()].filter((v) => v.sitzung === sitzung).length >= HOECHST.jeSitzung)
    return { ok: false, grund: "voll" };
  /** @type {{sitzung: string, abdruck: string, angelegt: number, zustand: "laeuft"|"offen"|"fertig", ergebnis: any}} */
  const eintrag = { sitzung, abdruck, angelegt: jetzt, zustand: "laeuft", ergebnis: null };
  VORGAENGE.set(schluessel, eintrag);
  let begonnen = false;
  return {
    ok: true,
    beginnen() { begonnen = true; },
    erledigt(ergebnis) { eintrag.zustand = "fertig"; eintrag.ergebnis = ergebnis; },
    freigeben() {
      if (eintrag.zustand !== "laeuft") return;
      if (begonnen) eintrag.zustand = "offen"; else VORGAENGE.delete(schluessel);
    },
  };
}

/** Nur für die Prüfung. */
export const _vorgaenge = () => VORGAENGE;
