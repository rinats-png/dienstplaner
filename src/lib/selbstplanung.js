/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { imDienst } from "../../server/lib/fachpruefung.mjs";
import { selbstEintragPruefen, ruhezeitVerletzt } from "../../server/lib/selbstplanung-sperre.mjs";
import { pad, dim_, dauer, addDays, montag } from "../regelwerk.js";
import { MON } from "./datum.js";
import { mindestFuer, mindestTagOffen } from "../../server/lib/isteinfrieren.mjs";
import { sollStunden, personTag } from "./fachlogik.js";
import { istArchiviert } from "./dienstart-archiv.js";


/* ==========================================================================
   SELBSTPLANUNG

   Die Belegschaft macht den Erstentwurf, die Planung schließt den Rest.
   Das ist mehr als offene Schichten: Es ist ein eigenes Verfahren mit
   Anfang, Ende und klaren Grenzen.

   Der Unterschied zu einem freien Wunschzettel: Wer sich einträgt, bekommt
   den Dienst — sofern die Regeln es hergeben. Geprüft wird beim Eintragen,
   nicht hinterher. Sonst entsteht ein Entwurf, den die Planung ohnehin
   verwerfen muss, und niemand macht ein zweites Mal mit.
   ========================================================================== */

export const SELBSTPLAN_STATUS = {
  vorbereitet: { label: "vorbereitet", ton: null,
    text: "Noch nicht geöffnet. Die Belegschaft sieht nichts." },
  offen: { label: "läuft", ton: "accent",
    text: "Die Belegschaft trägt sich ein." },
  geschlossen: { label: "geschlossen", ton: "warn",
    text: "Keine Eintragungen mehr. Die Planung füllt die Lücken." },
  uebernommen: { label: "übernommen", ton: "ok",
    text: "In den Plan übernommen." },
};

/* Ruhezeit und die sperrenden Regeln stehen in server/lib/selbstplanung-sperre.mjs: Der Server prüft mit derselben Funktion. */
export { ruhezeitVerletzt };

/**
 * Darf für diesen Monat eine Runde geöffnet werden? null oder die Meldung (W9-B5, 2026-12-03).
 * Annahme (nicht in den Unterlagen belegt): eine Runde je Monat. Nach einer geschlossenen oder übernommenen Runde
 * gibt es keine zweite für denselben Monat — sonst stünden „läuft“ und „geschlossen“ nebeneinander, und Einträge der
 * zweiten Runde träfen auf einen schon verteilten Monat. Lücken danach gehen über „Offene Schichten“.
 */
export function rundeSperre(m, monat) {
  const r = (Array.isArray(m && m.selbstplanung) ? m.selbstplanung : []).find((x) => x && x.monat === monat && x.status !== "offen");
  if (!r) return null;
  const name = `${MON[Number(monat.slice(5)) - 1]} ${monat.slice(0, 4)}`;
  const stand = (SELBSTPLAN_STATUS[r.status] || { label: r.status }).label;
  return `Für ${name} gab es schon eine Runde (${stand}). Eine zweite Runde für denselben Monat ist nicht vorgesehen — `
    + "einzelne Dienste kannst du über „Offene Schichten“ ausschreiben.";
}

/** RB-P217 (Review #530 H-1): Soll eines Dienstes an einem Tag für die Selbstplanung. `mindestFuer` liefert bei
    unvollständigem `mindest` (Altdaten, Tagesfeld fehlt) NaN; hier zählt ein nicht festgelegter Bedarf als 0
    (kein Deckel, nichts „offen“), nie als NaN. Gemeldet wird er über `bedarfOffen` in der Lage der Runde — es
    wird kein Ersatzwert erfunden, und die Besetzungsrechnung des Servers bleibt unverändert (P2-17 offen). */
function sollTag(m, da, datum) {
  const n = mindestFuer(m, da, datum);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Die andere Dienstart, mit der die Person an dem Tag des Eintrags ausdrücklich eingeteilt ist (Einspringen, Tausch,
 * Planung), sonst null. Die Übernahme überschreibt das nicht; der Warndialog zeigt es vorher.
 */
export const belegtDurch = (m, e) => {
  const w = (m.abweichungen || {})[`${e.personId}|${e.datum}`];
  return w && w !== e.dienstId ? m.dienstarten.find((x) => x.id === w) || null : null;
};

/**
 * Höchstzahl Dienste je Woche über alle Einträge der Runde zusammen: je Eintrag der Hinweis, wenn Plan und Einträge
 * der Person in seiner Woche (Montag bis Sonntag, ein Tag zählt einmal) darüber liegen, sonst null. Die Übernahme prüft
 * jeden Eintrag nur gegen den Plan; diese Markierung gehört davor in den Warndialog. Sie sperrt nicht.
 */
export const ueberHoechstzahl = (m, eintraege) => {
  const zaehlt = (e) => !belegtDurch(m, e) && m.dienstarten.some((x) => x.id === e.dienstId);
  return eintraege.map((e) => {
    const p = m.personen.find((x) => x.id === e.personId);
    const max = p && p.einschraenkungen && p.einschraenkungen.maxDiensteWoche;
    if (!max || !zaehlt(e)) return null;
    const vorgemerkt = new Set(eintraege.filter((x) => x.personId === e.personId && zaehlt(x)).map((x) => x.datum));
    const mo = montag(e.datum);
    let n = 0;
    for (let i = 0; i < 7; i++) { const t = addDays(mo, i); if (vorgemerkt.has(t) || personTag(m, p, t).dienstId) n++; }
    return n > max ? `mit Plan und allen Einträgen der Runde ${n} Dienste in der Woche, vereinbart höchstens ${max}` : null;
  });
};

/** Die laufende Selbstplanungsrunde, falls es eine gibt. */
export const laufendeRunde = (m) =>
  (m.selbstplanung || []).find((r) => r.status === "offen") || null;

/**
 * Was darf diese Person in dieser Runde noch eintragen?
 * Gibt die Zahl zurück, nicht nur ja oder nein — die Person soll sehen,
 * wie viele Dienste ihr noch fehlen.
 */
export function selbstplanStand(m, runde, personId) {
  const p = m.personen.find((x) => x.id === personId);
  if (!p || !runde) return null;
  const eigene = (runde.eintraege || []).filter((e) => e.personId === personId);
  const ym = runde.monat;

  /* Das Ziel ergibt sich aus dem Vertrag, nicht aus einer festen Zahl.
     Eine Teilzeitkraft mit 20 Stunden soll nicht dieselbe Zahl Dienste
     eintragen wie eine Vollzeitkraft. */
  const soll = sollStunden(m, p, ym);
  const bisher = eigene.reduce((s, e) => {
    const da = m.dienstarten.find((x) => x.id === e.dienstId);
    return s + (da ? dauer(da) : 0);
  }, 0);
  const rest = Math.max(0, soll - bisher);
  const mittel = m.dienstarten.length
    ? m.dienstarten.reduce((s, d) => s + dauer(d), 0) / m.dienstarten.length : 8;

  /* Rohwerte, keine formatierten Zeichenketten — sonst rechnet niemand
     mehr damit, und deutsche Kommazahlen werden zu NaN. */
  return {
    eingetragen: eigene.length,
    stunden: Math.round(bisher * 10) / 10,
    soll: Math.round(soll * 10) / 10,
    fehlt: Math.round(rest * 10) / 10,
    etwaNochDienste: Math.round(rest / (mittel || 8)),
    fertig: rest <= mittel * 0.5,
    zuViel: bisher > soll + mittel,
    eintraege: eigene.sort((a, b) => a.datum.localeCompare(b.datum)),
  };
}

/**
 * Darf sich diese Person an diesem Tag für diesen Dienst eintragen?
 * Sperren und Regelhinweise kommen aus selbstEintragPruefen (Browser und Server); dazu die Hinweise der Runde.
 */
export function darfSelbstEintragen(m, runde, personId, datum, dienstId) {
  const pruef = selbstEintragPruefen(m, runde, personId, datum, dienstId);
  if (pruef.grund !== null) return { darf: false, grund: pruef.grund };
  const { da, hinweise } = pruef;

  /* Ist der Dienst schon voll? Über die Mindestbesetzung hinaus soll sich
     niemand eintragen, ohne es zu wissen. */
  const drin = (runde.eintraege || []).filter((e) =>
    e.datum === datum && e.dienstId === dienstId).length;
  const soll = sollTag(m, da, datum);
  if (runde.deckelung !== false && soll > 0 && drin >= soll)
    hinweise.push("dieser Dienst ist bereits gedeckt");

  /* Wer sein Stundenziel deutlich überschreitet, erfährt es */
  const st = selbstplanStand(m, runde, personId);
  if (st && st.zuViel) hinweise.push("dein Stundenziel ist erreicht");

  return hinweise.length
    ? { darf: true, hinweise, offen: Math.max(0, soll - drin) }
    : { darf: true, offen: Math.max(0, soll - drin) };
}

/** Wie viele fehlen noch je Tag und Dienst? Die Karte der Runde. */
export function selbstplanLage(m, runde) {
  if (!runde) return [];
  const [j, mo] = runde.monat.split("-").map(Number);
  const tage = dim_(j, mo - 1);
  const out = [];
  for (let t = 1; t <= tage; t++) {
    const d = `${runde.monat}-${pad(t)}`;
    const dienste = m.dienstarten.filter((da) => !da.posten && !istArchiviert(da)).map((da) => {
      const drin = (runde.eintraege || []).filter((e) =>
        e.datum === d && e.dienstId === da.id).length;
      const soll = sollTag(m, da, d);
      return { dienst: da, drin, soll, fehlt: Math.max(0, soll - drin),
        gedeckt: soll > 0 && drin >= soll,
        /* RB-P217: Bedarf an diesem Tag nicht festgelegt — rein zur Kennzeichnung, ändert keine Zahl. */
        bedarfOffen: mindestTagOffen(m, da, d) };
    });
    out.push({ datum: d, dienste,
      offen: dienste.reduce((s, x) => s + x.fehlt, 0) });
  }
  return out;
}

/** Zusammenfassung für die Planung: Wie weit ist die Runde? */
export function selbstplanFortschritt(m, runde) {
  const lage = selbstplanLage(m, runde);
  const gesamt = lage.reduce((s, t) =>
    s + t.dienste.reduce((a, x) => a + x.soll, 0), 0);
  const belegt = lage.reduce((s, t) =>
    s + t.dienste.reduce((a, x) => a + Math.min(x.drin, x.soll), 0), 0);
  const beteiligt = new Set((runde.eintraege || []).map((e) => e.personId)).size;
  const moeglich = m.personen.filter((p) =>
    imDienst(p, `${runde.monat}-15`) && p.imSchichtdienst !== false).length;
  return { gesamt, belegt, offen: gesamt - belegt,
    anteil: gesamt ? Math.round((belegt / gesamt) * 100) : 0,
    beteiligt, moeglich,
    beteiligung: moeglich ? Math.round((beteiligt / moeglich) * 100) : 0,
    eintraege: (runde.eintraege || []).length };
}
