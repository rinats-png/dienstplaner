/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef, useEffect } from "react";
import { LoeschlaufNachweise } from "../komponenten/einsatz-auswertung.jsx";
import { vorschau as loeschVorschau, berichtstext as loeschBericht, raeumen as loeschlaufAusfuehren, FRIST_GRENZEN, PLANDATEN_MINDEST, LOHNUNTERLAGEN_RECHTSSTATUS } from "../aufbewahrung.js";
import { LOESCHREGELN, gesperrteArten } from "../../server/lib/loeschregeln.mjs";
import { loeschlaufSperre, loeschlaufTeilplan } from "../../server/lib/loeschlauf-sperre.mjs";
import { heute, fDatum } from "../lib/datum.js";
import { Field, Inp, Card, CardHead, Lab, Pill, Btn, Sel } from "../ui/bausteine.jsx";
import { Fenster } from "./fenster.jsx";

import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Hinweisband } from "../gestalt/ansichten.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { FristReihe, FristKachel, LoeschlaufRing } from "../komponenten/uebersichten-2.jsx";
import { ModulBerichtigung } from "../komponenten/modul-berichtigung.jsx";
import { LoeschKategorien, LoeschProtokoll, PlanhistorieVerwaltung, WAHL_KATEGORIEN } from "../komponenten/datenschutz-zusatz.jsx";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { darf, nurPruefzugang } from "../lib/berechtigung.js";
import { zugangsdaten } from "../speicher.js";
import { Supportzugriff } from "./supportzugriff.jsx";
import { FristenSelbstverwaltung } from "../komponenten/fristen-selbstverwaltung.jsx";

/* Kachel je Frist (Designreferenz 41): große Zahl, darunter der Knopf „Frist ändern“; er öffnet das Feld — derselbe
   Aufruf wie bisher. Außerhalb der Ansicht definiert, damit der offene Zustand ein Neuzeichnen übersteht. */
function FristFeldKachel({ schluessel, label, hint, wert, akt }) {
  const [offen, setOffen] = useState(false);
  return (
    <FristKachel label={label} wert={wert} hint={hint}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
        <Btn size="sm" kind="quiet" className="frist-knopf" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          {offen ? "Fertig" : "Frist ändern"}</Btn>
        {offen && (
          <Field label={`Neue Frist in Monaten (${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max})`}>
            <Inp type="number" min={FRIST_GRENZEN.min} max={FRIST_GRENZEN.max} step="1" value={wert} autoFocus
              aria-label={`${label}: Frist ändern`}
              onChange={(e) => akt.setzeAufbewahrung(schluessel, Number(e.target.value))} />
          </Field>)}
      </div>
    </FristKachel>);
}

/* Lohnunterlagen (W9-Lohn 1): eigene Aufbewahrungsklasse mit Frist je Betrieb, ohne Vorgabe. Solange die Frist rechtlich
   nicht bestätigt ist, löscht kein Lauf daraus etwas — die Frist steht hier, wirkt aber noch nicht. Leeres Feld: nicht
   festgelegt. Eigener Knopf („Frist festlegen“), damit die drei Fristkacheln oben unverändert bleiben. */
function LohnFrist({ wert, zurueck, akt }) {
  const [offen, setOffen] = useState(false);
  return (
    <div className="karte-still" role="group" aria-label="Lohnunterlagen" style={{ display: "grid", gap: 8,
      padding: "12px 14px", borderRadius: "var(--r)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <b style={{ fontSize: 14 }}>Lohnunterlagen</b>
        <span style={{ fontSize: 13, color: C.dim, flex: "1 1 180px", minWidth: 0, ...NUM }}>
          Frist des Betriebs: {wert ? `${wert} Monate` : "nicht festgelegt"}</span>
        <Pill size="sm" tone="warn">{LOHNUNTERLAGEN_RECHTSSTATUS}</Pill>
        <Btn size="sm" kind="quiet" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          {offen ? "Fertig" : "Frist festlegen"}</Btn>
      </div>
      {offen && (
        <Field label={`Frist in Monaten (${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max}; leer: nicht festgelegt)`}>
          <Inp type="number" min={FRIST_GRENZEN.min} max={FRIST_GRENZEN.max} step="1" value={wert ?? ""} autoFocus
            aria-label="Lohnunterlagen: Frist festlegen"
            onChange={(e) => akt.setzeAufbewahrung("lohnunterlagenMonate", e.target.value === "" ? null : Number(e.target.value))} />
        </Field>)}
      <small style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
        Lohnzeilen, exportierte Revisionen, Korrekturfassungen und das eingefrorene Ist exportierter Monate. Bis die Frist
        rechtlich bestätigt ist, löscht kein Lauf daraus etwas. Die Anwendung gibt keine Frist vor.
        {zurueck > 0 && ` ${zurueck === 1 ? "1 Eintrag" : `${zurueck} Einträge`} jenseits der Plandatenfrist zurückgehalten.`}</small>
    </div>);
}

/* Vorzeitige Löschung nach Art. 17 DSGVO bleibt gesperrt, solange die produktive Löschwirkung im Regelregister
   (server/lib/regelregister.mjs: LOESCHWIRKUNG_FREIGEGEBEN = false) nicht gesondert freigegeben ist. */
export const ART17_VORZEITIG_FREIGEGEBEN = false;
const PERSONEN_AUSWAHL_SCHWELLE = 200;
const PERSONEN_AUSWAHL_FENSTER = 100;

function auswahlAusschnitt(liste, suche, ausgewaehltId) {
  if (liste.length <= PERSONEN_AUSWAHL_SCHWELLE) {
    return { eintraege: liste, gekuerzt: false, treffer: liste.length };
  }
  const q = suche.trim().toLowerCase();
  const gefiltert = q
    ? liste.filter((p) => p && `${p.nachname || ""} ${p.vorname || ""} ${p.personalnummer || ""}`.toLowerCase().includes(q))
    : liste;
  const ausschnitt = gefiltert.slice(0, PERSONEN_AUSWAHL_FENSTER);
  if (ausgewaehltId && !ausschnitt.some((p) => p && String(p.id) === String(ausgewaehltId))) {
    const gewaehlt = liste.find((p) => p && String(p.id) === String(ausgewaehltId));
    if (gewaehlt) ausschnitt.push(gewaehlt);
  }
  return { eintraege: ausschnitt, gekuerzt: gefiltert.length > ausschnitt.length, treffer: gefiltert.length };
}

const ANONYM_HINWEIS = "Name und Kontaktdaten werden ersetzt; das lässt sich nicht rückgängig machen. "
  + "Frühere Personalnummern können noch bis zu einem Löschlauf gespeichert bleiben, alte Angaben auch in abgeschlossenen Monaten und Sicherungen. "
  + "Planungsdaten bleiben als Statistik erhalten.";

const PILOT_LOESCH_KANAELE = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich", "centric_in_app"];
const PILOT_ZWEITER_WEG = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich"];
const PILOT_REF_MUSTER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;

function pilotFreigabeStatus(richtlinie, freigabe) {
  const berechtigte = Array.isArray(richtlinie && richtlinie.loeschberechtigte) ? richtlinie.loeschberechtigte : [];
  const fehler = [];
  if (!freigabe.berechtigtePersonId || !berechtigte.some((b) => b && b.id === freigabe.berechtigtePersonId)) {
    fehler.push("Bitte eine ausdrücklich löschberechtigte Person wählen.");
  }
  if (!PILOT_LOESCH_KANAELE.includes(freigabe.primaerKanal)) {
    fehler.push("Bitte einen gültigen primären Kanal wählen.");
  }
  if (!PILOT_ZWEITER_WEG.includes(freigabe.bestaetigungsKanal)) {
    fehler.push("Bitte einen gültigen zweiten Kontaktweg wählen.");
  } else if (freigabe.primaerKanal === freigabe.bestaetigungsKanal) {
    fehler.push("Der zweite Kontaktweg muss sich vom primären Kanal unterscheiden.");
  }
  const ref = String(freigabe.bestaetigungsRef || "").trim();
  if (!PILOT_REF_MUSTER.test(ref)) {
    fehler.push("Bitte eine gültige neutrale Nachweiskennung angeben (Buchstaben, Ziffern, ., _, :, -).");
  }
  if (freigabe.zweiterKontaktwegBestaetigt !== true) {
    fehler.push("Bitte die Bestätigung über den zweiten Kontaktweg abhaken.");
  }
  return { ok: fehler.length === 0, fehler };
}

function PilotLoeschfreigabe({ richtlinie, freigabe, onChange, status }) {
  const berechtigte = Array.isArray(richtlinie.loeschberechtigte) ? richtlinie.loeschberechtigte : [];
  const ve = richtlinie.vertragsempfaenger && typeof richtlinie.vertragsempfaenger === "object" ? richtlinie.vertragsempfaenger : null;
  const setzen = (feld, wert) => onChange((alt) => {
    if (feld === "zweiterKontaktwegBestaetigt") return { ...alt, zweiterKontaktwegBestaetigt: wert };
    return { ...alt, [feld]: wert, zweiterKontaktwegBestaetigt: false,
      bestaetigungsRef: feld === "bestaetigungsRef" ? wert : "" };
  });
  return (
    <Card data-pilot-loeschfreigabe="">
      <CardHead right={<Pill size="sm" tone={status.ok ? "ok" : "warn"}>{status.ok ? "Freigabe vollständig" : "Freigabe erforderlich"}</Pill>}>
        Pilot-Löschfreigabe (Richtlinien #28–#30)</CardHead>
      <div style={{ padding: "var(--pad-y) var(--pad-x)", display: "grid", gap: 12, fontSize: 13.5, lineHeight: 1.55 }}>
        <div style={{ color: C.dim }}>
          Für eine Löschung genügt eine ausdrücklich löschberechtigte Person mit Bestätigung über einen zweiten, getrennten Kontaktweg.
          {ve ? ` Separater Vertragsempfänger: ${ve.id} (${ve.kanal}${ve.getrenntVonRechnungsempfaenger ? ", getrennt vom Rechnungsempfänger" : ""}).` : ""}
          {" Den maßgeblichen Zeitstempel bestaetigtAm setzt der Server beim Ausführen."}
        </div>
        <Field label="Ausdrücklich löschberechtigte Person">
          <Sel value={freigabe.berechtigtePersonId} onChange={(e) => setzen("berechtigtePersonId", e.target.value)}
            aria-label="Löschberechtigte Person">
            <option value="">{berechtigte.length ? "— Person wählen —" : "— Keine hinterlegt —"}</option>
            {berechtigte.map((b) => <option key={b.id} value={b.id}>{`${b.id} (${b.kanal})`}</option>)}
          </Sel>
        </Field>
        <Field label="Primärer Kanal">
          <Sel value={freigabe.primaerKanal} onChange={(e) => setzen("primaerKanal", e.target.value)}
            aria-label="Primärer Kanal der Löschfreigabe">
            {PILOT_LOESCH_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}
          </Sel>
        </Field>
        <Field label="Zweiter, getrennter Kontaktweg">
          <Sel value={freigabe.bestaetigungsKanal} onChange={(e) => setzen("bestaetigungsKanal", e.target.value)}
            aria-label="Zweiter Kontaktweg der Löschfreigabe">
            {PILOT_ZWEITER_WEG.map((k) => <option key={k} value={k}>{k}</option>)}
          </Sel>
        </Field>
        <Field label="Nachweiskennung des zweiten Kontaktwegs" hint="Neutrale Ticket- oder Gesprächsreferenz, kein Passwort.">
          <Inp value={freigabe.bestaetigungsRef} onChange={(e) => setzen("bestaetigungsRef", e.target.value)}
            maxLength={120} placeholder="z. B. rueckruf-2026-01" aria-label="Nachweiskennung des zweiten Kontaktwegs" />
        </Field>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={freigabe.zweiterKontaktwegBestaetigt === true}
            onChange={(e) => setzen("zweiterKontaktwegBestaetigt", e.target.checked)} />
          <span>Bestätigung über den zweiten, getrennten Kontaktweg liegt vor.</span>
        </label>
        {!status.ok && (
          <div role="note" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
            Solange diese Angaben unvollständig sind, bleibt „Löschlauf ausführen“ deaktiviert. {status.fehler[0]}
          </div>
        )}
      </div>
    </Card>
  );
}

/* ========================== DATENSCHUTZBETRIEB ========================== */
export function Datenschutz({ sitz, akt }) {
  const m = sitz.mandant;
  const [pid, setPid] = useState("");
  const [auskunftSuche, setAuskunftSuche] = useState("");
  const [art17Pid, setArt17Pid] = useState("");
  const [art17Suche, setArt17Suche] = useState("");
  const [art17Dialog, setArt17Dialog] = useState(null);
  const [anonymZiel, setAnonymZiel] = useState(null);
  const [rueckfrage, setRueckfrage] = useState(null);
  const rueckfrageRef = useRef(null);
  const [sichert, setSichert] = useState(false);
  const sichertRef = useRef(false);
  /* F23: Löschlauf je Kategorie (nur, wenn der Server es anbietet); Vorgabe: alle. */
  const [wahl, setWahl] = useState([...WAHL_KATEGORIEN]);
  const pilotRichtlinie = m && m.pilotRichtlinie && typeof m.pilotRichtlinie === "object" ? m.pilotRichtlinie : null;
  const standardZweiterKanal = pilotRichtlinie && PILOT_ZWEITER_WEG.includes(pilotRichtlinie.zweiterKontaktwegKanal)
    ? pilotRichtlinie.zweiterKontaktwegKanal : "telefon";
  const [pilotFreigabe, setPilotFreigabe] = useState(() => ({
    berechtigtePersonId: "",
    primaerKanal: "centric_in_app",
    bestaetigungsKanal: standardZweiterKanal,
    bestaetigungsRef: "",
    zweiterKontaktwegBestaetigt: false,
  }));
  const kategorien = auswertungAn("loeschlaufKategorien");
  // Nur im Arbeitsspeicher vergleichen. Auch eine Neubenennung mit gleicher Kennung
  // oder ein Wechsel der Leitung macht die bisherige Bestätigung ungültig.
  const pilotKey = JSON.stringify([m.id, sitz.person?.id, sitz.rolle, kategorien,
    standardZweiterKanal, pilotRichtlinie?.loeschberechtigte, !!pilotRichtlinie]);
  const pilotKeyRef = useRef(pilotKey);
  useEffect(() => {
    if (pilotKeyRef.current === pilotKey) return;
    pilotKeyRef.current = pilotKey;
    setPilotFreigabe({
      berechtigtePersonId: "",
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: standardZweiterKanal,
      bestaetigungsRef: "",
      zweiterKontaktwegBestaetigt: false,
    });
  }, [pilotKey, standardZweiterKanal]);
  const pilotStatus = pilotRichtlinie ? pilotFreigabeStatus(pilotRichtlinie, pilotFreigabe) : { ok: true, fehler: [] };
  const nachweisVerwerfen = () => setPilotFreigabe((alt) => ({
    ...alt, bestaetigungsRef: "", zweiterKontaktwegBestaetigt: false,
  }));
  // Eine verspätete Servervorschau darf nach dem Verlassen oder Ändern
  // der Auswahl keinen Bestätigungsdialog mehr öffnen.
  const vorschauStand = useMemo(() => ({ pilotKey, pilotFreigabe, wahl }), [pilotKey, pilotFreigabe, wahl]);
  const aktuellerStand = useRef(vorschauStand);
  useEffect(() => {
    aktuellerStand.current = vorschauStand;
    setRueckfrage(null);
    return () => {
      aktuellerStand.current = null;
      if (rueckfrageRef.current) { rueckfrageRef.current(false); rueckfrageRef.current = null; }
    };
  }, [vorschauStand]);
  const schliesseRueckfrage = (ja) => {
    const loesen = rueckfrageRef.current;
    rueckfrageRef.current = null;
    setRueckfrage(null);
    if (loesen) loesen(!!ja && rueckfrage?.stand === vorschauStand);
    if (ja && pilotRichtlinie) nachweisVerwerfen();
  };
  const fragBestaetigung = (text, opt = {}) => new Promise((resolve) => {
    if (aktuellerStand.current !== vorschauStand) { resolve(false); return; }
    if (rueckfrageRef.current) rueckfrageRef.current(false);
    rueckfrageRef.current = resolve;
    setRueckfrage({
      stand: vorschauStand,
      text,
      titel: opt.titel || "Bestätigung",
      jaText: opt.jaText || "Bestätigen",
      neinText: opt.neinText || "Abbrechen",
      gefahr: opt.gefahr !== false,
    });
  });

  /* Vorschau und Ausführung rechnen mit demselben Code — inklusive der vorläufigen Sperren aus LOESCHREGELN (S-8)
     und der Sperrprüfungen der Schreibkette (loeschlaufSperre / loeschlaufTeilplan), damit Gesperrtes nie als fällig erscheint. */
  const tagHeute = heute();
  const regelSperren = useMemo(() => gesperrteArten(LOESCHREGELN, tagHeute), [tagHeute]);
  const vRoh = useMemo(() => loeschVorschau(m, tagHeute), [m, tagHeute]);
  const vBasis = useMemo(() => loeschVorschau(m, tagHeute, { gesperrt: regelSperren }), [m, tagHeute, regelSperren]);
  const ich = sitz && sitz.person ? sitz.person.id : undefined;
  const ketteOpt = useMemo(() => ({
    roh: m,
    eigen: (id) => ich !== null && ich !== undefined && String(id) === String(ich),
  }), [m, ich]);
  const sperre = useMemo(() => {
    if (!vBasis.gesamt) return null;
    try {
      return loeschlaufSperre(
        m,
        loeschlaufAusfuehren(m, tagHeute, { gesperrt: regelSperren }).mandant,
        tagHeute,
        vBasis,
        loeschBericht(vBasis, { faellig: true }),
        ketteOpt,
      );
    } catch {
      return null;
    }
  }, [m, tagHeute, regelSperren, vBasis, ketteOpt]);
  const teilplan = useMemo(() => {
    if (!sperre) return null;
    try {
      return loeschlaufTeilplan(m, tagHeute, ketteOpt, regelSperren);
    } catch {
      return null;
    }
  }, [m, tagHeute, ketteOpt, regelSperren, sperre]);
  const nichtZuordenbar = !!(teilplan && "nichtZuordenbar" in teilplan);
  const wirksameSperren = teilplan && !nichtZuordenbar ? teilplan.gesperrt : regelSperren;
  const v = useMemo(() => (
    wirksameSperren === regelSperren ? vBasis : loeschVorschau(m, tagHeute, { gesperrt: wirksameSperren })
  ), [m, tagHeute, wirksameSperren, regelSperren, vBasis]);
  const f = v.stichtage.fristen;
  const zurueckGesperrt = Math.max(0, vRoh.gesamt - vBasis.gesamt);
  const gesperrteKategorien = teilplan && !nichtZuordenbar ? teilplan.liste : [];
  /* M22-SPLIT-S3-UX (FN:S3): Bei aktivem kontrolliertem Server-Löschweg (loeschlaufKategorien) entfernt POST /api/loeschlauf
     Standort-Ergebnisse (STEMPEL_UNVERAENDERLICH) in seinem eigenen Server-Schritt (standortloeschung.mjs, W183). */
  const standortServer = kategorien && !nichtZuordenbar
    ? gesperrteKategorien
      .filter((g) => g.kategorie === "standort" && g.code === "STEMPEL_UNVERAENDERLICH")
      .reduce((summe, g) => summe + (typeof g.anzahl === "number" ? g.anzahl : 0), 0)
    : 0;
  const echteSperren = kategorien && !nichtZuordenbar
    ? gesperrteKategorien.filter((g) => !(g.kategorie === "standort" && g.code === "STEMPEL_UNVERAENDERLICH"))
    : gesperrteKategorien;
  const hatZurueckgehalten = zurueckGesperrt > 0
    || (v.moduldatenZurueckgehalten || 0) > 0
    || (v.modulprotokollZurueckgehalten || 0) > 0
    || (v.uebergabenZurueckgehalten || 0) > 0
    || (v.lohnunterlagenZurueckgehalten || 0) > 0;
  const sperrHinweis = gesperrteKategorien.length > 0 && kategorien && !nichtZuordenbar
    ? [
      echteSperren.length > 0
        ? `Zurückgehalten (gesperrt, nicht fällig): ${echteSperren.map((g) => `${g.grund} (${g.code})`).join(" ")}`
        : "",
      standortServer > 0
        ? `Im kontrollierten Server-Löschschritt berücksichtigt: ${standortServer === 1 ? "1 Standort-Ergebnis" : `${standortServer} Standort-Ergebnisse`} (STEMPEL_UNVERAENDERLICH; im Browser-Speicherweg gesperrt, serverseitig mit Prüfvermerk entfernt).`
        : "",
      echteSperren.length > 0 || v.gesamt > 0 ? "Das Übrige bleibt ausführbar." : "",
    ].filter(Boolean).join(" ")
    : sperre ? `${sperre.bericht} ${sperre.warnung}` : "";
  const gesperrtePersonen = useMemo(() => {
    if (!wirksameSperren.has("stamm")) return [];
    const freiIds = new Set(v.personen.map((p) => String(p.id)));
    return vBasis.personen.filter((p) => !freiIds.has(String(p.id)));
  }, [wirksameSperren, v.personen, vBasis.personen]);
  const vorzeitigePersonen = useMemo(() => {
    const faelligIds = new Set(vBasis.personen.map((p) => String(p.id)));
    return (m.personen || []).filter((p) => p && p.anonym !== true && !faelligIds.has(String(p.id)));
  }, [m.personen, vBasis.personen]);
  const allePersonen = useMemo(() => m.personen || [], [m.personen]);
  const art17AuswahlListe = useMemo(
    () => auswahlAusschnitt(vorzeitigePersonen, art17Suche, art17Pid),
    [vorzeitigePersonen, art17Suche, art17Pid],
  );
  const auskunftAuswahlListe = useMemo(
    () => auswahlAusschnitt(allePersonen, auskunftSuche, pid),
    [allePersonen, auskunftSuche, pid],
  );
  const blockiert = !!sperre && (!kategorien || nichtZuordenbar);
  const art17Auswahl = vorzeitigePersonen.find((p) => String(p.id) === String(art17Pid)) || null;

  const Posten = ({ zahl, was, ab }) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", padding: "7px 0",
      borderBottom: `1px solid ${C.lineSoft}` }}>
      <span style={{ fontSize: 15, fontWeight: 640, minWidth: 44, textAlign: "right",
        color: zahl ? C.text : C.dim, ...NUM }}>{zahl}</span>
      <span style={{ fontSize: 13.5, flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>{was}</span>
      <span style={{ fontSize: 12, color: C.dimmer, ...NUM }}>vor {fDatum(ab)}</span>
    </div>);

  /* Designreferenz 41 (W4-Abgleich): oben die drei Fristen als eigene Kacheln über die volle Breite, darunter zwei
     gleich breite Karten — Löschlauf und Auskunft nach Artikel 15 — mit Symbolfeld und Unterzeile im Kopf. Inhalt und
     Aufrufe unverändert; der Erklärtext zu Artikel 17 steht als leise Zeile unten (W70). */
  return (
    <div className="ds-raster">
      <FristReihe>
        <FristFeldKachel akt={akt} schluessel="plandatenMonate" wert={f.plandatenMonate}
          label="Plandaten"
          hint={`§ 16 Abs. 2 ArbZG verlangt mindestens ${PLANDATEN_MINDEST} Monate.`} />
        <FristFeldKachel akt={akt} schluessel="stammdatenMonate" wert={f.stammdatenMonate}
          label="Stammdaten nach Austritt"
          hint="Danach anonymisiert, nicht gelöscht." />
        <FristFeldKachel akt={akt} schluessel="gruendeMonate" wert={f.gruendeMonate}
          label="Abwesenheitsgründe"
          hint="Gesundheitsangaben nach Artikel 9 DSGVO." />
      </FristReihe>
      {v.warnung && <Hinweisband ton="danger" style={{ boxShadow: "none", marginBottom: 0 }}>{v.warnung}</Hinweisband>}

      <div className="ds-zwei">
      <Card>
        <CardHead right={v.gesamt ? <Pill size="sm" tone="warn">{`${v.gesamt} fällig`}</Pill> : null}>
          <span className="kartenkopf"><span className={`symbolfeld klein ${v.gesamt ? "warn" : "a2"}`}><Icon n={v.gesamt ? "warnung" : "haken"} size={17} /></span>
            <span>Löschlauf<small>von Hand ausgelöst · die Vorschau rechnet wie der Lauf</small></span></span></CardHead>
        <div style={{ padding: "var(--pad-y) var(--pad-x) calc(var(--pad-y) + 8px)", display: "grid", gap: 18 }}>
          <LoeschlaufRing gesamt={v.gesamt} zuletzt={f.zuletztGeraeumt ? fDatum(f.zuletztGeraeumt) : null} />
          <LoeschlaufNachweise sitz={sitz} stand={m} />
          {sperre && (
            <Hinweisband ton="warn" style={{ boxShadow: "none", marginBottom: 0 }}>
              {sperrHinweis}
            </Hinweisband>)}
          {zurueckGesperrt > 0 && (
            <div role="note" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
              {`${zurueckGesperrt === 1 ? "1 Eintrag" : `${zurueckGesperrt} Einträge`} durch vorläufige Löschregel zurückgehalten (nicht fällig)`}
              {vRoh.planerRueckgaengig > 0 && regelSperren.has("planerRueckgaengig") ? " — darunter Rückgängig-Daten der Planvorschlag-Übernahme." : "."}
            </div>)}
          {v.pruefhinweis && (
            <div role="note" className="ds-notiz">{v.pruefhinweis}</div>)}
          <div>
            {v.gesamt === 0 && standortServer === 0
              ? <div role="status" style={{ fontSize: 13, color: C.dim }}>
                  {sperre || hatZurueckgehalten
                    ? "Keine ausführbaren Löschungen fällig. Zurückgehaltene Einträge sind oben aufgeführt."
                    : "Nichts über der Frist. Alle Aufbewahrungsfristen sind eingehalten."}</div>
              : (<div>
                {v.personen.length > 0 && <Posten zahl={v.personen.length} ab={v.stichtage.stamm}
                  was={`${v.personen.length === 1 ? "Person wird" : "Personen werden"} anonymisiert — Name, Kontakt und Schutzangaben`} />}
                {v.planSumme > 0 && <Posten zahl={v.planSumme} ab={v.stichtage.plan}
                  was="Plan-, Zeit- und Stempeleinträge werden gelöscht" />}
                {v.aenderungen > 0 && <Posten zahl={v.aenderungen} ab={v.stichtage.plan}
                  was="Änderungsvermerke werden gelöscht" />}
                {v.planNachtraege > 0 && <Posten zahl={v.planNachtraege} ab={v.stichtage.plan}
                  was="Einträge im Nachtragsprotokoll werden bereinigt" />}
                {v.standort > 0 && <Posten zahl={v.standort} ab={v.stichtage.standort}
                  was="Standort-Ergebnisse an Stempeln werden entfernt" />}
                {v.gruende > 0 && <Posten zahl={v.gruende} ab={v.stichtage.grund}
                  was="Abwesenheitsgründe werden entfernt — Art und Zeitraum bleiben" />}
                {v.krankmeldungen > 0 && <Posten zahl={v.krankmeldungen} ab={v.stichtage.grund}
                  was="Krankmeldungsfälle werden bereinigt" />}
                {v.abgewiesen > 0 && <Posten zahl={v.abgewiesen} ab={v.stichtage.grund}
                  was="Abgewiesene Stempel am Monatsabschluss werden entfernt" />}
                {v.moduldaten > 0 && <Posten zahl={v.moduldaten} ab={v.stichtage.plan}
                  was="Modulzuordnungen werden entfernt" />}
                {v.modulprotokoll > 0 && <Posten zahl={v.modulprotokoll} ab={v.stichtage.plan}
                  was="Einträge im Modulprotokoll werden entfernt" />}
                {v.uebergaben > 0 && <Posten zahl={v.uebergaben} ab={v.stichtage.plan}
                  was="Übergabe- und Dienstbucheinträge werden gelöscht" />}
                {v.planerRueckgaengig > 0 && <Posten zahl={v.planerRueckgaengig} ab={v.stichtage.plan}
                  was="Rückgängig-Datensätze der Planvorschlag-Übernahme werden entfernt" />}
                <LoeschKategorien v={v} wahl={wahl} setWahl={(neu) => {
                  setWahl(neu);
                  if (pilotRichtlinie) nachweisVerwerfen();
                }} standortServer={standortServer} />
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
                  <Btn kind="danger" disabled={blockiert || (kategorien && wahl.length === 0) || !pilotStatus.ok}
                    onClick={() => {
                      if (pilotRichtlinie) {
                        const pf = {
                          mandantId: m.id,
                          berechtigtePersonId: pilotFreigabe.berechtigtePersonId,
                          primaerKanal: pilotFreigabe.primaerKanal,
                          bestaetigungsKanal: pilotFreigabe.bestaetigungsKanal,
                          bestaetigungsRef: pilotFreigabe.bestaetigungsRef.trim(),
                          zweiterKontaktwegBestaetigt: pilotFreigabe.zweiterKontaktwegBestaetigt === true,
                          bestaetigtAm: new Date().toISOString(),
                        };
                        return akt.loeschlauf(kategorien ? wahl : undefined, { bestaetigen: fragBestaetigung, pilotFreigabe: pf });
                      }
                      return akt.loeschlauf(kategorien ? wahl : undefined, { bestaetigen: fragBestaetigung });
                    }}>Löschlauf ausführen</Btn>
                  <Btn kind="quiet" disabled={sichert} aria-busy={sichert ? "true" : undefined} onClick={async () => {
                    if (sichertRef.current) return;
                    sichertRef.current = true;
                    setSichert(true);
                    try { await akt.sicherungAnlegen(); }
                    catch { /* Fehler meldet akt.sicherungAnlegen über Toast/Banner */ }
                    finally { sichertRef.current = false; setSichert(false); }
                  }}>{sichert ? "Wird gesichert …" : "Vorher sichern"}</Btn>
                </div>
              </div>)}
          </div>

          {v.personen.length > 0 && (
            <div>
              <Lab style={{ marginBottom: 8 }}>Einzeln anonymisieren</Lab>
              {v.personen.map((p) => (
                <div key={p.id} className="karte-still" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
                  padding: "10px 13px", marginBottom: 7, borderRadius: "var(--r)" }}>
                  <span style={{ fontSize: 13.5, flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>{p.nachname}, {p.vorname}</span>
                  <span style={{ fontSize: 12, color: C.dim, ...NUM }}>ausgetreten {fDatum(p.austritt)}</span>
                  <Btn size="sm" kind="danger" onClick={() => setAnonymZiel(p)}>Anonymisieren</Btn>
                </div>))}
            </div>)}

          {gesperrtePersonen.length > 0 && (
            <div>
              <Lab style={{ marginBottom: 8 }}>Zurückgehaltene Personen (gesperrt)</Lab>
              {gesperrtePersonen.map((p) => (
                <div key={p.id} className="karte-still" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
                  padding: "10px 13px", marginBottom: 7, borderRadius: "var(--r)" }}>
                  <span style={{ fontSize: 13.5, flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>{p.nachname}, {p.vorname}</span>
                  <span style={{ fontSize: 12, color: C.dim, ...NUM }}>ausgetreten {fDatum(p.austritt)}</span>
                  <Pill size="sm" tone="warn">gesperrt</Pill>
                </div>))}
            </div>)}

          {vorzeitigePersonen.length > 0 && (
            <div role="region" aria-label="Vorzeitiger Antrag nach Artikel 17 DSGVO" style={{ display: "grid", gap: 10,
              paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Lab style={{ margin: 0 }}>Vorzeitiger Antrag nach Artikel 17 DSGVO</Lab>
                {!ART17_VORZEITIG_FREIGEGEBEN && <Pill size="sm" tone="warn">Nicht freigegeben</Pill>}
              </div>
              <small style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
                Für Personen vor Ablauf der Aufbewahrungsfrist. Die produktive Löschwirkung für vorzeitige Löschungen ist derzeit nicht freigegeben — es wird nichts geändert oder gelöscht.
              </small>
              {vorzeitigePersonen.length > PERSONEN_AUSWAHL_SCHWELLE && (
                <Field label="Suche für Artikel 17">
                  <Inp type="search" value={art17Suche} onChange={(e) => setArt17Suche(e.target.value)}
                    placeholder="Name oder Personalnummer …" aria-label="Personen für Artikel 17 filtern" />
                </Field>)}
              <Field label="Person (vor Fristablauf)">
                <Sel value={art17Pid} onChange={(e) => setArt17Pid(e.target.value)}
                  aria-label="Person für vorzeitigen Antrag nach Artikel 17 DSGVO" style={{ width: "100%", maxWidth: "100%" }}>
                  <option value="">— Person wählen —</option>
                  {art17AuswahlListe.eintraege.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nachname}, {p.vorname}{p.austritt ? ` (Austrittsdatum ${fDatum(p.austritt)})` : " (aktiv)"}
                    </option>))}
                </Sel>
              </Field>
              {art17AuswahlListe.gekuerzt && (
                <small role="status" aria-live="polite" style={{ fontSize: 12, color: C.dim }}>
                  {art17AuswahlListe.eintraege.length} von {art17AuswahlListe.treffer} Personen angezeigt — Suche eingrenzen.
                </small>)}
              <div>
                <Btn size="sm" kind="quiet" disabled={!art17Auswahl}
                  onClick={() => { if (art17Auswahl) setArt17Dialog(art17Auswahl); }}>Vorzeitigen Antrag prüfen</Btn>
              </div>
            </div>)}
        </div>
      </Card>

      <Card>
        <CardHead><span className="kartenkopf"><span className="symbolfeld klein a1"><Icon n="person" size={17} /></span>
          <span>Datenauskunft nach Artikel 15<small>vollständige Aufstellung als Datei</small></span></span></CardHead>
        <div style={{ padding: "var(--pad-y) var(--pad-x) calc(var(--pad-y) + 8px)", display: "grid", gap: 12 }}>
          {allePersonen.length > PERSONEN_AUSWAHL_SCHWELLE && (
            <Field label="Suche für Datenauskunft">
              <Inp type="search" value={auskunftSuche} onChange={(e) => setAuskunftSuche(e.target.value)}
                placeholder="Name oder Personalnummer …" aria-label="Personen für Datenauskunft filtern" />
            </Field>)}
          <Field label="Person">
            <Sel value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Person für die Datenauskunft" style={{ width: "100%", maxWidth: "100%" }}>
              <option value="">— Person wählen —</option>
              {auskunftAuswahlListe.eintraege.map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname}</option>)}</Sel>
          </Field>
          {auskunftAuswahlListe.gekuerzt && (
            <small role="status" aria-live="polite" style={{ fontSize: 12, color: C.dim }}>
              {auskunftAuswahlListe.eintraege.length} von {auskunftAuswahlListe.treffer} Personen angezeigt — Suche eingrenzen.
            </small>)}
          <Btn type="button" kind="primary" disabled={!pid} onClick={() => akt.datenauskunft(pid)}><Icon n="export" size={16} />Auskunft erzeugen</Btn>
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
            Vollständige Aufstellung aller zu einer Person gespeicherten Daten, als Datei zur Aushändigung.</div>
        </div>
      </Card>
      </div>
      {/* W36 (Referenz 41): Löschlauf und Auskunft stehen wie in der Referenz direkt unter den Fristen; die Lohnunterlagen
          (eigene Aufbewahrungsklasse, in der Referenz nicht gezeigt) folgen darunter. Inhalt und Aufruf unverändert. */}
      <LohnFrist wert={f.lohnunterlagenMonate} zurueck={v.lohnunterlagenZurueckgehalten} akt={akt} />
      {darf(sitz, "org.edit") && !sitz?.demo && !(typeof zugangsdaten === "function" && zugangsdaten()?.demo === true) && !sitz?.nurSicherung && !sitz?.intelligence && !sitz?.platzhalter && !sitz?.support && !nurPruefzugang(sitz) && sitz?.rolle !== "betreiber" && <FristenSelbstverwaltung sitz={sitz} />}
      {pilotRichtlinie && (
        <PilotLoeschfreigabe richtlinie={pilotRichtlinie} freigabe={pilotFreigabe}
          onChange={setPilotFreigabe} status={pilotStatus} />)}
      <PlanhistorieVerwaltung m={m} akt={akt} />
      <LoeschProtokoll m={m} />
      {/* W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): Berichtigung nach Art. 16 als Nachtrag — nur, wenn der Server den Weg anbietet. */}
      <ModulBerichtigung m={m} akt={akt} />
      {/* W70 (Referenz 41): Erklärungen, die vorher im Untertitel und in den Fristkacheln standen, als leise Zeilen unten —
          die Kacheln tragen wie die Referenz nur eine kurze Zeile; kein Inhalt entfällt. */}
      <p className="ds-notiz">
        Plandaten sind Schichten, Zeiten und Stempelungen. Nach der Stammdatenfrist wird eine Person anonymisiert, nicht
        gelöscht — sonst zerfallen alte Pläne. Freitexte zu Abwesenheiten sind Gesundheitsangaben und werden am kürzesten
        aufbewahrt.
      </p>
      <p className="ds-notiz">
        Artikel 17 DSGVO verlangt, dass personenbezogene Daten gelöscht werden,
        sobald der Zweck entfällt. Drei Fristen, drei verschiedene Eingriffe —
        und alle drei sind hier nachrechenbar, bevor etwas geschieht. Was hier steht, ist nachgerechnet — die Vorschau
        benutzt denselben Code wie die Ausführung.
      </p>
      {darf(sitz, "org.edit") && !sitz?.demo && !(typeof zugangsdaten === "function" && zugangsdaten()?.demo === true) && !sitz?.nurSicherung && !sitz?.intelligence && !sitz?.platzhalter && !nurPruefzugang(sitz) && sitz?.rolle !== "betreiber" && <Supportzugriff eingebettet sitz={sitz} />}

      {rueckfrage && rueckfrage.stand === vorschauStand && (
        <Fenster titel={rueckfrage.titel} breit={520} onClose={() => schliesseRueckfrage(false)}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
            {String(rueckfrage.text).split("\n\n").map((absatz, i) => (
              <p key={i} style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6, whiteSpace: "pre-line" }}>{absatz}</p>))}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="quiet" onClick={() => schliesseRueckfrage(false)}>{rueckfrage.neinText}</Btn>
              <Btn kind={rueckfrage.gefahr ? "danger" : "primary"} onClick={() => schliesseRueckfrage(true)}>{rueckfrage.jaText}</Btn>
            </div>
          </div>
        </Fenster>)}

      {anonymZiel && (
        <Fenster titel="Person anonymisieren?" breit={480} onClose={() => setAnonymZiel(null)}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>
              {anonymZiel.nachname}, {anonymZiel.vorname} (ausgetreten {fDatum(anonymZiel.austritt)})
            </p>
            <p style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>{ANONYM_HINWEIS}</p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="quiet" onClick={() => setAnonymZiel(null)}>Abbrechen</Btn>
              <Btn kind="danger" onClick={() => {
                const zielId = anonymZiel.id;
                setAnonymZiel(null);
                akt.anonymisiere(zielId, { bestaetigt: true });
              }}>Jetzt anonymisieren</Btn>
            </div>
          </div>
        </Fenster>)}

      {art17Dialog && (
        <Fenster titel="Vorzeitiger Antrag nach Artikel 17 DSGVO" breit={500} onClose={() => setArt17Dialog(null)}>
          <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>
              {art17Dialog.nachname}, {art17Dialog.vorname}
              {art17Dialog.austritt ? ` (Austrittsdatum ${fDatum(art17Dialog.austritt)})` : " (aktiv)"}
            </p>
            <Hinweisband ton="warn" style={{ boxShadow: "none", marginBottom: 0 }}>
              Die produktive Löschwirkung ist derzeit nicht freigegeben. Es wird keine vorzeitige Löschung oder Anonymisierung ausgeführt.
            </Hinweisband>
            <p style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>
              {art17Dialog.austritt
                ? `Die Stammdatenfrist beträgt ${f.stammdatenMonate} Monate nach dem Austritt.`
                : "Für aktive Personen liegt kein Austritt vor."} Vor einer vorzeitigen Löschung sind gesetzliche Aufbewahrungspflichten (§ 16 Abs. 2 ArbZG, § 17 Abs. 1 MiLoG, § 147 AO, § 257 HGB) und abgeschlossene Monate rechtlich zu prüfen. Nach Fristablauf erscheint der Datensatz automatisch in der regulären Löschvorschau.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
              <Btn kind="primary" onClick={() => setArt17Dialog(null)}>Schließen</Btn>
            </div>
          </div>
        </Fenster>)}
    </div>);
}
