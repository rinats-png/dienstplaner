/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { personTag } from "../lib/fachlogik.js";
import { Icon } from "../gestalt/icons.jsx";
import { GEO_DATENSCHUTZ_TEXT } from "../../server/lib/geo.mjs";
import { geplanterDienst, heuteBerlin, stempelZiel } from "../../server/lib/zeiterfassung.mjs";
import { geteilterPlanDienst } from "../../server/lib/modul-stempelabschnitt.mjs";
import { C } from "../farben.js";
import { Inp, Btn, Pill } from "../ui/bausteine.jsx";
import { stempelVorgang, geoPruefungAn, positionHolen, koordMitGrund, MARKIERUNG_TEXT, vorlaeufigText, mitVorlaeufigen, einsatzortAnzeige } from "../stempelvorgang.js";
import { vorlaeufige } from "../stempelpuffer.js";
import { stempelInhaber } from "../speicher.js";
import { addDays } from "../regelwerk.js";
import { heute, uhrzeitText } from "../lib/datum.js";
import { useEffect, useRef, useState } from "react";
import { NUM } from "../ui/thema.js";

/* ==========================================================================
   TAGESSTART — der Einstieg für jede Rolle
   Nicht was alles existiert, sondern was heute ansteht.
   ========================================================================== */
export const AUFGABE_SYMBOL = { stempel: "uhr", zeiten: "uhr", nachweis: "warnung", nachweise: "warnung", post: "brief",
  einsatz: "warnung", antrag: "haken", boerse: "tausch", besetzung: "warnung", pruefung: "warnung",
  freigabe: "kreis-haken", konto: "saeulen", kontobeginn: "saeulen" };
export const AufgabeSymbol = ({ art }) => AUFGABE_SYMBOL[art]
  ? <Icon n={AUFGABE_SYMBOL[art]} size={18} /> : <span aria-hidden="true">·</span>;

/* ------------------------------- Stempeluhr ------------------------------ */
/* Was bei eingeschalteter Geo-Prüfung gespeichert wird — und was nicht. */
export const GEO_HINWEIS = GEO_DATENSCHUTZ_TEXT;

/* Bei eingeschalteter Prüfung entfällt die Messung nur bei eindeutigem Außendienst.
   Maßgeblich ist der Stempeltag wie auf dem Server, auch bei Nachtdiensten und
   geteilten Diensten. Das Geo-Urteil selbst bleibt dem Server vorbehalten. */
export function stempelOrtungNoetig(m, p, art, tag) {
  if (!geoPruefungAn(m)) return false;
  try {
    const inhaber = stempelInhaber();
    const eigene = inhaber ? vorlaeufige().filter((e) => e && e.inhaber === inhaber) : [];
    const einstempeln = mitVorlaeufigen(m.einstempeln, p.id, eigene);
    const jetzt = new Date();
    const d = heuteBerlin(jetzt);
    const zweiterAbschnittOffen = art === "start" && !einstempeln[`${p.id}|${d}`]
      && !!geteilterPlanDienst(m, p, addDays(d, -1));
    const ziel = stempelZiel({ ...m, einstempeln }, p, art, jetzt, tag, { zweiterAbschnittOffen });
    if ("status" in ziel) return true;
    const id = geplanterDienst(m, p, ziel.datum);
    const da = id ? (m.dienstarten || []).find((x) => x && x.id === id) : null;
    if (id && !da) return true;
    return einsatzortAnzeige(m, p, ziel.datum, da).art !== "aussendienst";
  } catch {
    /* Bei unvollständigem Plan bleibt die betriebliche Prüfung erhalten. */
    return true;
  }
}

/**
 * Pause beim Ausstempeln (WP-16): vorbelegt mit der Pause der geplanten Dienstart, sonst leer.
 * Beim zweiten Ausstempeln eines geteilten Dienstes (abschnitt 2, GD-B1) gilt die Angabe als Pause des ganzen Tages und ERSETZT
 * die bisherige: das Feld zeigt dort die schon erfasste Tagespause (Ist-Zeit, sonst Stempel des ersten Paars), erst danach die
 * der Dienstart — sonst überschriebe ein unberührter Vorgabewert still eine abweichende, schon angegebene Pause.
 */
export function pauseVorgabe(m, p, datum, abschnitt = 1, ereignisse = vorlaeufige()) {
  if (abschnitt === 2 && p && datum) {
    const k = `${p.id}|${datum}`;
    /* Auch das noch wartende erste „Gehen“ (Offline-Puffer) trägt seine Pause: die Anzeige verbindet Bestand und Puffer. */
    const stempel = mitVorlaeufigen((m && m.einstempeln) || {}, p.id, ereignisse)[k];
    for (const q of [m && m.erfassung && m.erfassung[k], stempel]) {
      if (q && q.pause !== undefined && q.pause !== null && q.pause !== "" && Number.isFinite(Number(q.pause))) return String(q.pause);
    }
  }
  const t = datum ? personTag(m, p, datum) : null;
  const da = t && t.dienstId ? (m.dienstarten || []).find((x) => x.id === t.dienstId) : null;
  return da && Number.isFinite(Number(da.pause)) && Number(da.pause) > 0 ? String(da.pause) : "";
}
/**
 * Welche Pause geht mit dem Stempel hinaus? Nur beim Ausstempeln eines
 * gestempelten Beginns — dort steht das Pausenfeld sichtbar daneben. Beim
 * „Dienstende stempeln“ ohne Beginn (nachtEnde, st null) gibt es kein Feld;
 * die vorbelegte Pause der Dienstart ginge sonst ungesehen als „genommene
 * Pause“ in das unveränderliche Original (WP-06). Dann: keine Angabe.
 */
export const pauseZumStempel = (art, st, pause) => (art === "ende" && st ? pause : null);
/** Eingabe der genommenen Pause neben „Ausstempeln“ (WP-16). Der Server prüft; eine ungültige Angabe kostet nie den Stempel. */
export function PauseFeld({ wert, setWert, gross, tag = false }) {
  return (
    <label style={{ fontSize: gross ? 13.5 : 12, color: C.dim, display: "inline-flex", alignItems: "center", gap: 6 }}>
      {tag ? "Pause des Tages (min)" : "Pause (min)"}
      <Inp type="number" min="0" max="180" inputMode="numeric" value={wert} onChange={(e) => setWert(e.target.value)}
        aria-label={tag ? "Pause des Tages in Minuten" : "Pause in Minuten"} style={{ width: gross ? 84 : 70 }} />
    </label>);
}

export function Stempeluhr({ sitz, akt, vorgang }) {
  const m = sitz && sitz.mandant, p = sitz && sitz.person;
  const { datum, st, vortag, veraltet, nachtEnde, abschnitt } = vorgang || (m && p ? stempelVorgang(m, p, heute()) : { datum: null, st: null, vortag: false, veraltet: false, nachtEnde: false });
  const [ortung, setOrtung] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [pause, setPause] = useState(() => (m && p ? pauseVorgabe(m, p, datum, abschnitt) : ""));
  const schluessel = `${p ? p.id : ""}|${datum || ""}|${abschnitt || 1}`;
  const letzterSchluessel = useRef(schluessel);
  useEffect(() => {
    if (letzterSchluessel.current === schluessel) return;
    letzterSchluessel.current = schluessel;
    setPause(m && p ? pauseVorgabe(m, p, datum, abschnitt) : "");
  }, [schluessel, m, p, datum, abschnitt]);
  if (!m || !p) return null;

  /* Position nur bei eingeschalteter Geo-Prüfung; die Stempelzeit hängt nie davon ab. */
  const stempeln = (art, tag = datum) => {
    if (laeuft) return;
    const geoAn = stempelOrtungNoetig(m, p, art, tag);
    setOrtung(geoAn);
    setLaeuft(true);
    /* Gesperrt bis zum Ende — auch der Wiederholungen nach 429 (WP-47,
       Review-Auflage N1); sonst tippt man währenddessen ein zweites Mal. */
    const pz = pauseZumStempel(art, st, pause);
    positionHolen(geoAn, (koord, grund) => {
      const ort = koordMitGrund(koord, grund);
      setOrtung(false);
      try { Promise.resolve(akt.stempeln(p.id, tag, art, ort, pz)).finally(() => setLaeuft(false)); }
      catch { setLaeuft(false); }
    });
  };
  const wartet = ortung ? "Standort wird geprüft …" : "Wird gespeichert …";

  /* Nachtdienst von gestern ohne Einstempeln (F1): Dienstende anbieten. */
  if (!st && nachtEnde) return (
    <div style={{ textAlign: "right", maxWidth: 300 }}>
      <div style={{ fontSize: 13, color: C.dim, marginBottom: 8, lineHeight: 1.4 }}>
        Nachtdienst von gestern ohne Einstempeln? Das Dienstende lässt sich noch erfassen; den Beginn ergänzt die Leitung.</div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <Btn kind="ok" disabled={laeuft} onClick={() => stempeln("ende")}>{laeuft ? wartet : "Dienstende stempeln"}</Btn>
        <Btn kind="quiet" disabled={laeuft} onClick={() => stempeln("start", heute())}>Einstempeln</Btn>
      </div>
    </div>);
  if (!st) return (
    <div style={{ textAlign: "right" }}>
      <Btn kind="primary" disabled={laeuft} onClick={() => stempeln("start")}>
        {laeuft ? wartet : "Einstempeln"}</Btn>
      {stempelOrtungNoetig(m, p, "start", datum) && <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 7, maxWidth: 230, lineHeight: 1.4 }}>
        {GEO_HINWEIS}</div>}
    </div>);
  /* Wie MStempel: ein veralteter Beginn ist kein normaler Abschluss. */
  if (!st.ende && veraltet) return (
    <div style={{ textAlign: "right", maxWidth: 280 }}>
      <div role="status" style={{ fontSize: 13, color: C.warn, marginBottom: 8, lineHeight: 1.4, ...NUM }}>
        {MARKIERUNG_TEXT.START_VERALTET} (Beginn {uhrzeitText(st.start)}). Die Arbeitszeit ergänzt die Leitung.</div>
      <Btn kind="quiet" disabled={laeuft} onClick={() => stempeln("ende")}>
        {laeuft ? wartet : "Ende trotzdem erfassen"}</Btn>
    </div>);
  if (!st.ende) return (
    <div style={{ textAlign: "right" }}>
      <div role="status" style={{ fontSize: 13, color: C.dim, marginBottom: 8, ...NUM }}>
        Eingestempelt {vortag ? "gestern " : ""}{uhrzeitText(st.start)}{st.ortStart ? ` · ${st.ortStart}` : ""}{st.vorlaeufig ? ` · ${vorlaeufigText(st)}` : ""}</div>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
        <PauseFeld wert={pause} setWert={setPause} tag={abschnitt === 2} />
        <Btn kind="ok" disabled={laeuft} onClick={() => stempeln("ende")}>
          {laeuft ? wartet : "Ausstempeln"}</Btn>
      </div>
    </div>);
  return (
    <div role="status" style={{ textAlign: "right" }}>
      {st.vorlaeufig ? <Pill tone="warn">{vorlaeufigText(st)}</Pill> : <Pill tone="ok">Dienst erfasst</Pill>}
      <div style={{ fontSize: 12.5, color: C.dim, marginTop: 7, ...NUM }}>
        {uhrzeitText(st.start)} – {uhrzeitText(st.ende)}{st.ortStart ? ` · ${st.ortStart}` : ""}</div>
    </div>);
}

/* ============================= BETRIEBSMITTEL ========================== */
