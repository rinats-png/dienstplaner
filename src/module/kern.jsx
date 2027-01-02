/* ==========================================================================
   BRANCHENMODULE IN DER BETRIEBSVERWALTUNG (WP-19.0)

   Eine Komponente, an genau einer Stelle in App.jsx eingehängt (Betrieb,
   für Leitung und Planung):

     1. Aktivierung (G1, G2, G6): je Modul der ehrliche Stand — „in
        Vorbereitung" (geplant, nicht einschaltbar), nicht gebucht, aus, an.
        Schalten nur mit org.edit; bei Mitbestimmung nur mit Bestätigung und
        Grundlage. Wann und Wer setzt der Server; er prüft alles noch einmal
        (branchenmoduleZusammen) — diese Ansicht vertraut sich selbst nicht.
     1a. Betriebliche Arbeitszeitgrenzen (E-3): je Parameter mit Grundlagenpflicht Wert, Art der Grundlage
        (Tarifvertrag/Betriebsvereinbarung), Bezeichnung, Fundstelle, Gültigkeit — angezeigt als „betriebliche
        Grenze nach <Grundlage>“, nie als gesetzlich; nie über der gesetzlichen Obergrenze (Server prüft erneut).
     2. Betriebliche Regelwerte (G4): Wert, Quelle, Fundstelle, Fassung,
        Gültigkeit, Prüfstatus, Stufe. Ungeprüftes steht als „ungeprüft — kein
        geltendes Recht", „Achtung" nur geprüft, nie „recht".
     3. Moduloberflächen (Einhängepunkte aus ./index.js): aktive Module, nach
        dem Abschalten nur lesend mit Export (G3).
     4. Ausnahmeweg Art. 16/17/18 DSGVO (AusnahmewegKarte, nur Leitung mit
        org.edit, nur für nur lesbare Moduldaten): Art, Grund als Kategorie,
        optionales Aktenzeichen (keine Namen), Auswahl der Datensätze,
        Bestätigungsschritt. Die Angabe geht einmal mit dem Speichern hinaus
        (akt.moduldatenAusnahme → src/speicher.js), nie in den lokalen Stand.

   Gespeichert wird über akt.setzeEinstellung (der gewöhnliche Schreibweg).
   Keine festen Breiten (360 px ohne Querscrollen).
   ========================================================================== */
import { useState } from "react"; import { ausnahmeAusfuehren } from "./modul-pflege.js";
import { BRANCHENMODULE, modulEinstellung, modulGebucht, modulZustand, modulNurLesen, MITBESTIMMUNG_HINWEIS, GRUNDLAGE_MAX,
  pruefeRegelwert, regelwertMigrieren, pruefeModulEinstellung, betrieblicheGrenzeStand, grenzeText, grundlageGueltigText,
  grenzeNichtWirksamText, GRENZE_GRUNDLAGE_ARTEN, GRENZ_TEXT_MAX } from "../../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN } from "../../server/lib/branchenkatalog.mjs";
import { oberflaechenFuer, hatModuldaten, moduldatenExport } from "./index.js";
import { AUSNAHME_GRUENDE, AUSNAHME_GRUND_ARTEN, ausnahmeAngabe, eintraegeListe, leeresFormular, datensatzObjektText } from "./ausnahmeweg.js";
import { modulKontext } from "./zugriff.js";
import { objektberichtDienstzeit } from "./dienstzeit.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { kanonischesPaket } from "../../server/lib/paketstand.mjs";

export { ausnahmeAngabe };

const ZUSTAND = {
  "in-vorbereitung": "in Vorbereitung — noch nicht einschaltbar",
  "nicht-gebucht": "Paket nicht gebucht",
  aus: "aus",
  an: "an",
  "mitbestimmung-offen": "eingeschaltet, aber ohne Bestätigung der Mitbestimmung — wirkt nicht",
  "abhaengigkeit-fehlt": "eingeschaltet, wirkt aber nicht: ein benötigtes Modul ist aus",
  unbekannt: "unbekannt",
};
const datum = (iso) => (typeof iso === "string" && iso.length >= 10 ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
/* Betrieblicher Kalendertag (Europe/Berlin), nicht das UTC-Datum: sonst zeigte die Modulansicht zwischen
   00:00 und 01:00/02:00 Uhr den Vortag (WP-ZEIT, Z18). */
const heuteTag = () => betriebstag();
const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere", maxWidth: "100%" };
const FELD = { display: "grid", gap: 4, maxWidth: "100%" };
const EINGABE = { maxWidth: "100%", boxSizing: "border-box", width: "100%" };

function nameVon(m, id) {
  const p = (Array.isArray(m && m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(id));
  return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "";
}

function herunterladen(name, daten) {
  if (typeof document === "undefined" || typeof Blob === "undefined") return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(daten, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Bestätigung der Mitbestimmung (G6) und Einschalten. */
function MitbestimmungEinschalten({ mod, onEinschalten }) {
  const [bestaetigt, setBestaetigt] = useState(false);
  const [grundlage, setGrundlage] = useState("");
  const bereit = bestaetigt && grundlage.trim().length > 0;
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      <p style={{ margin: 0 }}>{MITBESTIMMUNG_HINWEIS}</p>
      <label style={FELD}>Dokumentierte Grundlage (z. B. Betriebsvereinbarung, Datum, Abschnitt)
        <textarea value={grundlage} maxLength={GRUNDLAGE_MAX} rows={2} style={EINGABE}
          onChange={(e) => setGrundlage(e.target.value)} /></label>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
        <span>Ich bestätige, dass die Voraussetzungen der Mitbestimmung für „{mod.name}“ geklärt sind.</span>
      </label>
      <div><button type="button" disabled={!bereit} onClick={() => onEinschalten({ bestaetigt: true, grundlage: grundlage.trim() })}>Einschalten</button></div>
    </div>);
}

/** Anzeige eines Datensatzes: Personenfelder „Person, Tag: Wert", Listen nach Name oder Kennung. */
function datensatzText(m, x) {
  if (x.wert && typeof x.wert === "object") return datensatzObjektText(m, x, nameVon, datum);
  const [pid, tag] = String(x.schluessel).split("|");
  const wer = nameVon(m, pid) || pid;
  return `${wer}${tag ? `, ${datum(tag) || tag}` : ""}: ${String(x.wert)}`;
}

/**
 * Ausnahmeweg Art. 16/17/18 DSGVO für die Daten eines nur lesbaren Moduls (nur Leitung).
 * onAusfuehren(ausnahme, aendern, erkennt) — der Aufrufer speichert (akt.moduldatenAusnahme).
 * @param {{ m: any, mod: any, onAusfuehren: (ausnahme: any, aendern: (m: any) => any, erkennt: (m: any) => boolean) => void,
 *   anfang?: any }} props anfang: Formularstand (Prüfungen)
 */
export function AusnahmewegKarte({ m, mod, onAusfuehren, anfang }) {
  const nachtragAn = Array.isArray(m && m.modulBerichtigungen);
  const [f, setF] = useState(() => {
    const start = anfang || leeresFormular();
    return nachtragAn && start.art === "berichtigung" ? { ...start, art: "loeschung", grund: "art17" } : start;
  });
  const [schritt, setSchritt] = useState(anfang && anfang.schritt === "bestaetigen" && !(nachtragAn && anfang.art === "berichtigung") ? "bestaetigen" : "formular");
  const [erledigt, setErledigt] = useState(false);
  const liste = eintraegeListe(m, mod);
  const angabe = nachtragAn && f.art === "berichtigung"
    ? { fehler: "Berichtigungen nach Art. 16 DSGVO laufen als Nachtrag im Bereich „Datenschutz“." }
    : ausnahmeAngabe(m, mod, f);
  const gruende = Object.keys(AUSNAHME_GRUENDE).filter((g) => AUSNAHME_GRUND_ARTEN[g].includes(f.art));
  const setze = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const waehle = (feld, k, an) => setF((x) => ({ ...x, auswahl: { ...x.auswahl, [feld]: { ...(x.auswahl[feld] || {}), [k]: an } } }));
  const neuWert = (feld, k, v) => setF((x) => ({ ...x, neu: { ...x.neu, [feld]: { ...((x.neu || {})[feld] || {}), [k]: v } } }));
  const art = (a) => setF((x) => ({ ...x, art: nachtragAn ? "loeschung" : a, grund: AUSNAHME_GRUND_ARTEN[x.grund] && AUSNAHME_GRUND_ARTEN[x.grund].includes(nachtragAn ? "loeschung" : a) ? x.grund
    : ((nachtragAn ? "loeschung" : a) === "loeschung" ? "art17" : "art16") }));
  if (erledigt) return <p role="status" style={{ margin: "8px 0 0" }}>{erledigt}</p>;
  return (
    <section aria-label={`Datenschutz-Ausnahmeweg ${mod.name}`} style={{ ...RAHMEN, marginTop: 8, display: "grid", gap: 8 }}>
      <h4 style={{ margin: 0, fontSize: 14 }}>Datenschutz-Ausnahmeweg (Art. 16/17/18 DSGVO)</h4>
      <p style={{ margin: 0 }}>Nur für Anträge betroffener Personen. Gelöscht oder berichtigt werden genau die ausgewählten
        Datensätze; der Vorgang wird ohne Personenbezug protokolliert und bleibt auch nach einer Wiederherstellung wirksam.</p>
      {schritt === "formular" && (<>
        <label style={FELD}>Art<select value={f.art} onChange={(e) => art(e.target.value)} style={EINGABE}>
          <option value="loeschung">Löschung</option>{!nachtragAn && <option value="berichtigung">Berichtigung</option>}</select></label>
        {nachtragAn && <p style={{ margin: 0 }}>Berichtigungen nach Art. 16 DSGVO laufen als Nachtrag im Bereich „Datenschutz“ (das Original bleibt erhalten).</p>}
        <label style={FELD}>Grund<select value={f.grund} onChange={(e) => setze("grund", e.target.value)} style={EINGABE}>
          {gruende.map((g) => <option key={g} value={g}>{AUSNAHME_GRUENDE[g]}</option>)}</select></label>
        <label style={FELD}>Aktenzeichen (optional — keine Namen; Ziffern, wahlweise mit 2 bis 5 Großbuchstaben davor, z. B. DS-2026-014)
          <input value={f.aktenzeichen} maxLength={20} inputMode="text" autoComplete="off" style={EINGABE}
            onChange={(e) => setze("aktenzeichen", e.target.value)} /></label>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 6, minWidth: 0 }}>
          <legend style={{ padding: 0 }}>Datensätze</legend>
          {!liste.length && <p style={{ margin: 0 }}>Keine Datensätze.</p>}
          {liste.map((x) => {
            const an = !!(f.auswahl[x.feld] && f.auswahl[x.feld][x.schluessel]);
            const sperre = f.art === "berichtigung" && !x.berichtigbar;
            return (
              <div key={`${x.feld}|${x.schluessel}`} style={{ display: "grid", gap: 4 }}>
                <label style={{ display: "flex", gap: 8, alignItems: "flex-start", minWidth: 0 }}>
                  <input type="checkbox" checked={an} disabled={sperre} onChange={(e) => waehle(x.feld, x.schluessel, e.target.checked)} />
                  <span style={{ overflowWrap: "anywhere" }}>{datensatzText(m, x)}{sperre ? " (nur löschbar)" : ""}</span>
                </label>
                {an && f.art === "berichtigung" && x.berichtigbar && (
                  <label style={FELD}>Berichtigter Wert<input value={((f.neu || {})[x.feld] || {})[x.schluessel] || ""} style={EINGABE}
                    onChange={(e) => neuWert(x.feld, x.schluessel, e.target.value)} /></label>)}
              </div>);
          })}
        </fieldset>
        {angabe.fehler && <p role="alert" style={{ margin: 0 }}>{angabe.fehler}</p>}
        <div><button type="button" disabled={!!angabe.fehler} onClick={() => setSchritt("bestaetigen")}>Weiter zur Bestätigung</button></div>
      </>)}
      {schritt === "bestaetigen" && !angabe.fehler && (
        <div role="alertdialog" aria-label="Ausnahmeweg bestätigen" style={{ display: "grid", gap: 8 }}>
          <p style={{ margin: 0 }}><strong>{f.art === "loeschung" ? "Endgültig löschen" : "Berichtigen"}:</strong> {angabe.anzahl}
            {angabe.anzahl === 1 ? " Datensatz" : " Datensätze"} · {AUSNAHME_GRUENDE[f.grund]}
            {angabe.ausnahme.aktenzeichen ? ` · Aktenzeichen ${angabe.ausnahme.aktenzeichen}` : ""}.
            {f.art === "loeschung" ? " Das lässt sich nicht rückgängig machen, auch nicht über eine Sicherung." : ""}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className={f.art === "loeschung" ? "btn btn-danger" : undefined} onClick={() => ausnahmeAusfuehren(m, angabe, onAusfuehren, setErledigt)}>
              {f.art === "loeschung" ? "Löschen bestätigen" : "Berichtigung bestätigen"}</button>
            <button type="button" onClick={() => setSchritt("formular")}>Zurück</button>
          </div>
        </div>)}
    </section>);
}

const zahlText = (n) => String(n).replace(".", ",");
const RECHTSGRUNDLAGE_TEXT = Object.freeze({
  abs5: "§ 7 Abs. 5 ArbZG (höchstens 6 Kalendermonate)",
  abs1: "§ 7 Abs. 1 ArbZG (i. V. m. § 7 Abs. 8, höchstens 12 Kalendermonate)",
  abs2: "§ 7 Abs. 2 ArbZG (i. V. m. § 7 Abs. 8, höchstens 12 Kalendermonate)",
  abs3: "§ 7 Abs. 3 ArbZG (i. V. m. § 7 Abs. 8, höchstens 12 Kalendermonate)",
  abs8: "§ 7 Abs. 8 ArbZG (höchstens 12 Kalendermonate)",
});

/**
 * Einstellungsmaske einer betrieblichen Arbeitszeitgrenze (E-3). Dieselbe Prüfung wie der Server
 * (pruefeModulEinstellung); gespeichert wird über setze (branchenmoduleZusammen prüft org.edit und alles noch einmal).
 * @param {{ m: any, mod: any, k: string, schema: any, e: any, liste: readonly any[], darfAendern: boolean, setze: (id: string, wert: any) => void }} props
 */
export function GrenzeEinstellung({ m, mod, k, schema, e, liste, darfAendern, setze }) {
  const gespeichert = e && e.grundlagen && typeof e.grundlagen === "object" ? e.grundlagen[k] : undefined;
  const wertGespeichert = e && e.parameter && typeof e.parameter === "object" ? e.parameter[k] : undefined;
  const gs = schema.grundlage;
  const rechtsgrundlagen = Array.isArray(gs && gs.rechtsgrundlagen) && gs.rechtsgrundlagen.length ? gs.rechtsgrundlagen : null;
  const start = {
    wert: typeof wertGespeichert === "number" && wertGespeichert !== schema.standard ? String(wertGespeichert).replace(".", ",") : "",
    art: (gespeichert && gespeichert.art) || "tarifvertrag", bezeichnung: (gespeichert && gespeichert.bezeichnung) || "",
    fundstelle: (gespeichert && gespeichert.fundstelle) || "", gueltigVon: (gespeichert && gespeichert.gueltigVon) || "",
    gueltigBis: (gespeichert && gespeichert.gueltigBis) || "",
    ...(rechtsgrundlagen ? { rechtsgrundlage: (gespeichert && gespeichert.rechtsgrundlage) || "" } : {}) };
  const quelle = JSON.stringify([mod.id, k, wertGespeichert === undefined ? null : [wertGespeichert],
    gespeichert ? [gespeichert.art || "", gespeichert.bezeichnung || "", gespeichert.fundstelle || "", gespeichert.gueltigVon || "", gespeichert.gueltigBis || "", ...(rechtsgrundlagen ? [gespeichert.rechtsgrundlage || ""] : [])] : null]);
  const [fStand, setF] = useState(() => ({ ...start, _quelle: quelle }));
  const f = fStand._quelle === quelle ? fStand : { ...start, _quelle: quelle };
  if (fStand._quelle !== quelle) setF(f);
  const feld = (x) => (ev) => setF((y) => ({ ...(y._quelle === quelle ? y : { ...start, _quelle: quelle }), [x]: ev.target.value }));
  const stand = betrieblicheGrenzeStand(m, mod.id, k, heuteTag(), liste);
  const einheit = gs.einheit || "h";
  const maxWert = rechtsgrundlagen && f.rechtsgrundlage === "abs5"
    ? (typeof gs.gesetzMax === "number" ? Math.min(gs.gesetzMax, 6) : 6)
    : (typeof gs.gesetzMax === "number" ? gs.gesetzMax : schema.max);
  const feldLabel = einheit === "h" ? "Grenze in Stunden" : `Wert in ${einheit}`;
  const t = f.wert.trim().replace(",", ".");
  const wert = /^\d+(?:\.\d+)?$/.test(t) ? Number(t) : NaN;
  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,
    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}),
    ...(rechtsgrundlagen && f.rechtsgrundlage ? { rechtsgrundlage: f.rechtsgrundlage } : {}) };
  const basis = e && typeof e === "object" ? e : { an: false };
  const neu = { ...basis, parameter: { ...(basis.parameter || {}), [k]: wert }, grundlagen: { ...(basis.grundlagen || {}), [k]: grundlage } };
  const fehler = !t ? `${feldLabel} fehlt.` : Number.isNaN(wert) || !(wert > 0) ? `${feldLabel}: eine Zahl größer 0.` : pruefeModulEinstellung(mod.id, neu, liste);
  const entfernen = () => {
    const { [k]: _w, ...parameter } = basis.parameter || {}; void _w;
    const { [k]: _g, ...grundlagen } = basis.grundlagen || {}; void _g;
    const { parameter: _p, grundlagen: _gg, ...rest } = basis; void _p; void _gg;
    setze(mod.id, { ...rest,
      ...(Object.keys(parameter).length || wertGespeichert !== undefined ? { parameter } : {}),
      ...(Object.keys(grundlagen).length || gespeichert !== undefined ? { grundlagen } : {}) });
  };
  const id = `grenze-${mod.id}-${k}`;
  const standRgText = stand.grundlage && stand.grundlage.rechtsgrundlage
    ? ` · ${RECHTSGRUNDLAGE_TEXT[stand.grundlage.rechtsgrundlage] || stand.grundlage.rechtsgrundlage}` : "";
  return (
    <section aria-label={gs.bezeichnung} style={{ ...RAHMEN, marginTop: 8, display: "grid", gap: 6 }}>
      <h4 style={{ margin: 0, fontSize: 14 }}>{gs.bezeichnung}</h4>
      <p style={{ margin: 0 }}>
        {stand.zustand === "keine" && (einheit === "h" ? "Keine betriebliche Grenze eingetragen — keine Prüfung." : `Keine Abweichung eingetragen (Vorgabe: ${zahlText(schema.standard)}).`)}
        {stand.zustand === "wirksam" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}${standRgText}.`}
        {stand.zustand === "ausserhalb" && `${zahlText(stand.wert)} ${einheit} · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}${standRgText} — gilt heute nicht, nicht geprüft.`}
        {(stand.zustand === "ohneGrundlage" || stand.zustand === "ueberGesetz") && grenzeNichtWirksamText(stand, heuteTag())}
      </p>
      {gs.nichtGeprueft && <p style={{ margin: 0 }}><strong>Wird erfasst, aber noch nicht geprüft:</strong> CENTRIC meldet eine Überschreitung derzeit nirgends.</p>}
      <p style={{ margin: 0 }}>{gs.gesetzText
        ? `Ohne Grundlage gilt keine betriebliche Grenze. Das gesetzliche Schutzniveau darf nicht unterschritten werden: ${gs.gesetzText}. Die gesetzlichen Prüfungen der Arbeitszeit bleiben unverändert.`
        : `Ohne Grundlage gilt keine betriebliche Abweichung.${schema.text ? ` ${schema.text}` : ""}`}</p>
      {darfAendern && (
        <div style={{ display: "grid", gap: 6 }}>
          <label style={FELD}>{feldLabel}{typeof maxWert === "number" ? ` (höchstens ${zahlText(maxWert)})` : ""}
            <input id={`${id}-wert`} value={f.wert} inputMode="decimal" onChange={feld("wert")} style={EINGABE} /></label>
          <label style={FELD}>Art der Grundlage<select value={f.art} onChange={feld("art")} style={EINGABE}>
            {Object.entries(GRENZE_GRUNDLAGE_ARTEN).map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>
          {rechtsgrundlagen && (
            <label style={FELD} htmlFor={`${id}-rechtsgrundlage`}>Rechtsgrundlage (§ 7 ArbZG)
              <select id={`${id}-rechtsgrundlage`} value={f.rechtsgrundlage} onChange={feld("rechtsgrundlage")} style={EINGABE}>
                <option value="">nicht ausdrücklich gewählt (Fallback über Fundstelle)</option>
                {rechtsgrundlagen.map((rg) => <option key={rg} value={rg}>{RECHTSGRUNDLAGE_TEXT[rg] || rg}</option>)}
              </select></label>)}
          <label style={FELD}>Bezeichnung (z. B. Name und Stand des Tarifvertrags)
            <input value={f.bezeichnung} maxLength={GRENZ_TEXT_MAX} onChange={feld("bezeichnung")} style={EINGABE} /></label>
          <label style={FELD}>Fundstelle (z. B. § oder Abschnitt)
            <input value={f.fundstelle} maxLength={GRENZ_TEXT_MAX} onChange={feld("fundstelle")} style={EINGABE} /></label>
          <label style={FELD}>Gültig ab<input type="date" value={f.gueltigVon} onChange={feld("gueltigVon")} style={EINGABE} /></label>
          <label style={FELD}>Gültig bis (optional)<input type="date" value={f.gueltigBis} onChange={feld("gueltigBis")} style={EINGABE} /></label>
          {fehler && <p role="alert" style={{ margin: 0 }}>{fehler}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" disabled={!!fehler} onClick={() => setze(mod.id, neu)}>Grenze speichern</button>
            {(wertGespeichert !== undefined || gespeichert !== undefined) && <button type="button" onClick={entfernen}>Grenze entfernen</button>}
          </div>
        </div>)}
    </section>);
}

/**
 * Einstellungsmaske eines Auswahlparameters mit E-3-Grundlagenpflicht (z. B. bereitschaftsdienst.kontoModus).
 * Dieselbe Prüfung wie der Server (pruefeModulEinstellung); gespeichert wird über setze.
 * @param {{ m: any, mod: any, k: string, schema: any, e: any, liste: readonly any[], darfAendern: boolean, setze: (id: string, wert: any) => void }} props
 */
export function AuswahlGrenzeEinstellung({ m, mod, k, schema, e, liste, darfAendern, setze }) {
  const gespeichert = e && e.grundlagen && typeof e.grundlagen === "object" ? e.grundlagen[k] : undefined;
  const wertGespeichert = e && e.parameter && typeof e.parameter === "object" ? e.parameter[k] : undefined;
  const standard = schema.standard;
  const werte = Array.isArray(schema.werte) ? schema.werte : [];
  const start = {
    wert: typeof wertGespeichert === "string" && werte.includes(wertGespeichert) ? wertGespeichert : standard,
    art: (gespeichert && gespeichert.art) || "tarifvertrag", bezeichnung: (gespeichert && gespeichert.bezeichnung) || "",
    fundstelle: (gespeichert && gespeichert.fundstelle) || "", gueltigVon: (gespeichert && gespeichert.gueltigVon) || "",
    gueltigBis: (gespeichert && gespeichert.gueltigBis) || "" };
  const quelle = JSON.stringify([mod.id, k, wertGespeichert === undefined ? null : [wertGespeichert],
    gespeichert ? [gespeichert.art || "", gespeichert.bezeichnung || "", gespeichert.fundstelle || "", gespeichert.gueltigVon || "", gespeichert.gueltigBis || ""] : null]);
  const [fStand, setF] = useState(() => ({ ...start, _quelle: quelle }));
  const f = fStand._quelle === quelle ? fStand : { ...start, _quelle: quelle };
  if (fStand._quelle !== quelle) setF(f);
  const feld = (x) => (ev) => setF((y) => ({ ...(y._quelle === quelle ? y : { ...start, _quelle: quelle }), [x]: ev.target.value }));
  const stand = betrieblicheGrenzeStand(m, mod.id, k, heuteTag(), liste);
  const gs = schema.grundlage;
  const weichtAb = f.wert !== standard;
  const grundlage = { art: f.art, bezeichnung: f.bezeichnung.trim(), fundstelle: f.fundstelle.trim(), gueltigVon: f.gueltigVon,
    ...(f.gueltigBis ? { gueltigBis: f.gueltigBis } : {}) };
  const basis = e && typeof e === "object" ? e : { an: false };
  const { [k]: _gAlt, ...grundlagenOhne } = basis.grundlagen || {}; void _gAlt;
  const neuGrundlagen = weichtAb ? { ...grundlagenOhne, [k]: grundlage } : grundlagenOhne;
  const { parameter: _pAlt, grundlagen: _ggAlt, ...basisRest } = basis; void _pAlt; void _ggAlt;
  const hatGrundlageAlt = !!(basis.grundlagen && typeof basis.grundlagen === "object" && Object.prototype.hasOwnProperty.call(basis.grundlagen, k));
  const neu = { ...basisRest, parameter: { ...(basis.parameter || {}), [k]: f.wert },
    ...(Object.keys(neuGrundlagen).length || hatGrundlageAlt ? { grundlagen: neuGrundlagen } : {}) };
  const fehler = pruefeModulEinstellung(mod.id, neu, liste);
  const entfernen = () => {
    const { [k]: _w, ...parameter } = basis.parameter || {}; void _w;
    setze(mod.id, { ...basisRest,
      ...(Object.keys(parameter).length || wertGespeichert !== undefined ? { parameter } : {}),
      ...(Object.keys(grundlagenOhne).length || gespeichert !== undefined ? { grundlagen: grundlagenOhne } : {}) });
  };
  const id = `auswahl-${mod.id}-${k}`;
  const aktuellerWert = stand.wert !== undefined ? String(stand.wert) : (typeof wertGespeichert === "string" ? wertGespeichert : String(standard));
  const wertLabel = (w) => (w === "aus" ? "aus (Vorgabe, nur neben dem Ist)"
    : w === "arbeitszeit" ? "arbeitszeit (Bereitschaft voll, Rufbereitschaft nur Inanspruchnahme)"
    : w === "faktor" ? "faktor (Inanspruchnahme voll, übrige Zeit mit Stufenfaktor)"
    : w);
  return (
    <section aria-label={gs.bezeichnung} style={RAHMEN}>
      <h4>{gs.bezeichnung}</h4>
      <p>
        {stand.zustand === "keine" && `Vorgabe „${aktuellerWert}“ — keine Abweichung eingetragen.`}
        {stand.zustand === "wirksam" && `„${aktuellerWert}“ · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)}.`}
        {stand.zustand === "ausserhalb" && `„${aktuellerWert}“ · ${grenzeText(stand.grundlage)}, ${grundlageGueltigText(stand.grundlage)} — gilt heute nicht, nicht wirksam.`}
        {(stand.zustand === "ohneGrundlage" || stand.zustand === "ueberGesetz") && grenzeNichtWirksamText(stand, heuteTag())}
      </p>
      {schema.text && <p>{schema.text}</p>}
      <p>Ohne Grundlage gilt keine Abweichung von „{standard}“.</p>
      {darfAendern && (
        <div style={FELD}>
          <label style={FELD} htmlFor={`${id}-wert`}>Auswahl
            <select id={`${id}-wert`} value={f.wert} onChange={feld("wert")} style={EINGABE}>
              {werte.map((w) => <option key={w} value={w}>{wertLabel(w)}</option>)}
            </select></label>
          {weichtAb && (<>
            <label style={FELD}>Art der Grundlage<select value={f.art} onChange={feld("art")} style={EINGABE}>
              {Object.entries(GRENZE_GRUNDLAGE_ARTEN).map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>
            <label style={FELD}>Bezeichnung (z. B. Name und Stand des Tarifvertrags)
              <input value={f.bezeichnung} maxLength={GRENZ_TEXT_MAX} onChange={feld("bezeichnung")} style={EINGABE} /></label>
            <label style={FELD}>Fundstelle (z. B. § oder Abschnitt)
              <input value={f.fundstelle} maxLength={GRENZ_TEXT_MAX} onChange={feld("fundstelle")} style={EINGABE} /></label>
            <label style={FELD}>Gültig ab<input type="date" value={f.gueltigVon} onChange={feld("gueltigVon")} style={EINGABE} /></label>
            <label style={FELD}>Gültig bis (optional)<input type="date" value={f.gueltigBis} onChange={feld("gueltigBis")} style={EINGABE} /></label>
          </>)}
          {fehler && <p role="alert">{fehler}</p>}
          <div style={FELD}>
            <button type="button" disabled={!!fehler} onClick={() => setze(mod.id, neu)}>Auswahl speichern</button>
            {(wertGespeichert !== undefined || gespeichert !== undefined) && <button type="button" onClick={entfernen}>Auf Vorgabe zurücksetzen</button>}
          </div>
        </div>)}
    </section>);
}

/** Kanonische Kopie der Paketliste eines Mandanten (nur für lesende Modul-/Gebucht-Prüfungen). */
export const gebuchteModulIds = (m, liste = BRANCHENMODULE) => {
  const mPruef = mandantKanonischePakete(m);
  return new Set(liste.filter((x) => modulGebucht(mPruef, x.id, liste)).map((x) => x.id));
};
const mandantKanonischePakete = (m) => (m && Array.isArray(m.pakete)
  ? { ...m, pakete: [...new Set(m.pakete.map((p) => kanonischesPaket(p)))] }
  : m);

/** Eine Zeile je Modul. */
function ModulZeile({ m, mod, liste, darfSchalten, darfExport, setze, onAusnahme }) {
  const mPruef = mandantKanonischePakete(m);
  const zustand = modulZustand(mPruef, mod.id, liste);
  const e = modulEinstellung(m, mod.id);
  const nurLesen = modulNurLesen(mPruef, mod.id, liste);
  const schaltbar = darfSchalten && !["in-vorbereitung", "nicht-gebucht", "unbekannt"].includes(zustand);
  const an = !!e && e.an === true;
  const b = e && e.mitbestimmung && typeof e.mitbestimmung === "object" ? e.mitbestimmung : null;
  return (
    <article style={RAHMEN} aria-label={mod.name}>
      <h3 style={{ margin: 0, fontSize: 15 }}>{mod.name}</h3>
      <p style={{ margin: "4px 0 0" }}>Stand: <strong>{ZUSTAND[zustand]}</strong>{zustand === "abhaengigkeit-fehlt" && ` (benötigt: ${mod.abhaengigVon.map((id) => `„${(liste.find((x) => x.id === id) || { name: id }).name}“`).join(", ")})`}
        {mod.mitbestimmung && " · mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)"}</p>
      {mod.beschreibung && <p style={{ margin: "4px 0 0" }}>{mod.beschreibung}</p>}
      {e && e.geaendertAm && (
        <p style={{ margin: "4px 0 0" }}>Zuletzt geschaltet am {datum(e.geaendertAm)}{nameVon(m, e.geaendertVon) ? ` von ${nameVon(m, e.geaendertVon)}` : ""}.</p>)}
      {b && b.bestaetigtAm && (
        <p style={{ margin: "4px 0 0" }}>Mitbestimmung bestätigt am {datum(b.bestaetigtAm)}
          {nameVon(m, b.bestaetigtVon) ? ` von ${nameVon(m, b.bestaetigtVon)}` : ""}{b.grundlage ? ` · Grundlage: ${b.grundlage}` : ""}.</p>)}
      {nurLesen && (
        <p style={{ margin: "4px 0 0" }}>Ausgeschaltet: Die Daten des Moduls bleiben erhalten und sind nur lesbar; sie wirken nicht
          auf Planung und Prüfungen. Einträge mit Personenbezug löscht der Löschlauf erst nach einer geprüften Aufbewahrungsregel (Wachbuch
          und Objektbericht vorerst gar nicht); Anträge nach Art. 16, 17 oder 18 DSGVO bearbeitet die Leitung über den Ausnahmeweg.</p>)}
      {nurLesen && darfExport && hatModuldaten(m, mod.id, liste) && (
        <div style={{ marginTop: 8 }}><button type="button"
          onClick={() => herunterladen(`${mod.id}-daten.json`, moduldatenExport(m, mod.id, liste))}>Daten exportieren (JSON)</button></div>)}
      {nurLesen && darfSchalten && onAusnahme && hatModuldaten(m, mod.id, liste) && (
        <AusnahmewegKarte m={m} mod={mod} onAusfuehren={onAusnahme} />)}
      {zustand === "an" && !nurLesen && Object.entries(mod.parameter || {}).filter(([, s]) => s && s.grundlage && (s.typ === "zahl" || s.typ === "auswahl")).map(([k, s]) => (
        s.typ === "auswahl"
          ? <AuswahlGrenzeEinstellung key={k} m={m} mod={mod} k={k} schema={s} e={e} liste={liste} darfAendern={schaltbar} setze={setze} />
          : <GrenzeEinstellung key={k} m={m} mod={mod} k={k} schema={s} e={e} liste={liste} darfAendern={schaltbar} setze={setze} />))}
      {schaltbar && an && (
        <div style={{ marginTop: 8 }}><button type="button" onClick={() => setze(mod.id, { ...e, an: false })}>Ausschalten</button></div>)}
      {schaltbar && !an && mod.mitbestimmung && (
        <MitbestimmungEinschalten mod={mod} onEinschalten={(mitbestimmung) => setze(mod.id, { an: true, mitbestimmung })} />)}
      {schaltbar && !an && !mod.mitbestimmung && (
        <div style={{ marginTop: 8 }}><button type="button" onClick={() => setze(mod.id, { an: true })}>Einschalten</button></div>)}
    </article>);
}

/**
 * Der zu speichernde Regelwert aus dem Formular. Der Wert geht nicht verloren
 * (Review-Nachtrag): Ein Wahrheitswert bleibt einer, eine Eingabe, die eine
 * Zahl ist, wird Zahl, sonst Text; leer heißt ohne Wert.
 * @param {Record<string, any>} f Formularstand
 * @param {Record<string, any> | null} [vorher] gespeicherter Regelwert
 */
export function regelwertSauber(f, vorher = null) {
  let wert = f.wert;
  if (typeof wert === "string") {
    const t = wert.trim();
    if (!t) wert = undefined;
    else if (vorher && typeof vorher.wert === "boolean" && (t === "true" || t === "false")) wert = t === "true";
    else if (/^-?\d+(?:[.,]\d+)?$/.test(t)) wert = Number(t.replace(",", "."));
    else wert = t;
  } else if (wert === null) wert = undefined;
  return { pruefstatus: f.pruefstatus, stufe: f.stufe,
    ...(wert === undefined ? {} : { wert }),
    ...Object.fromEntries(["quelle", "fundstelle", "version"].filter((k) => f[k]).map((k) => [k, f[k]])),
    gueltigAb: f.gueltigAb || null, gueltigBis: f.gueltigBis || null };
}

/** Formular für einen betrieblichen Regelwert (nur org.edit). */
function RegelwertFormular({ regel, wert, onSpeichern, onEntfernen }) {
  const [f, setF] = useState(() => ({ quelle: "", fundstelle: "", version: "", gueltigAb: "", gueltigBis: "",
    pruefstatus: "vorlaeufig", stufe: "hinweis", ...(regelwertMigrieren(wert) || {}),
    wert: wert && wert.wert !== undefined && wert.wert !== null ? String(wert.wert) : "" }));
  const feld = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const sauber = regelwertSauber(f, wert);
  const fehler = pruefeRegelwert(regel.id, sauber);
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      <label style={FELD}>Wert<input value={f.wert} onChange={feld("wert")} style={EINGABE} /></label>
      {[["quelle", "Quelle"], ["fundstelle", "Fundstelle"], ["version", "Fassung"]].map(([k, t]) => (
        <label key={k} style={FELD}>{t}<input value={f[k] || ""} onChange={feld(k)} style={EINGABE} /></label>))}
      <label style={FELD}>Gültig ab<input type="date" value={f.gueltigAb || ""} onChange={feld("gueltigAb")} style={EINGABE} /></label>
      <label style={FELD}>Gültig bis<input type="date" value={f.gueltigBis || ""} onChange={feld("gueltigBis")} style={EINGABE} /></label>
      <label style={FELD}>Prüfstatus<select value={f.pruefstatus} onChange={feld("pruefstatus")}>
        <option value="vorlaeufig">ungeprüft (vorläufig)</option><option value="geprueft">Quelle geprüft</option><option value="zurueckgezogen">zurückgezogen (wirkt nicht)</option></select></label>
      <label style={FELD}>Stufe<select value={f.stufe} onChange={feld("stufe")}>
        <option value="hinweis">Hinweis</option><option value="achtung">Achtung (nur geprüft)</option></select></label>
      {fehler && <p role="alert" style={{ margin: 0 }}>{fehler}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" disabled={!!fehler} onClick={() => onSpeichern(sauber)}>Regelwert speichern</button>
        {wert && <button type="button" onClick={onEntfernen}>Regelwert entfernen</button>}
      </div>
    </div>);
}

function RegelwertZeile({ m, regel, darfSchalten, setzeRegelwert }) {
  const [offen, setOffen] = useState(false);
  const rw = m && m.einstellungen && m.einstellungen.regelwerte ? m.einstellungen.regelwerte[regel.id] : null;
  const status = rw ? regelwertMigrieren(rw).pruefstatus : null;
  const geprueft = rw && status === "geprueft" && rw.geprueftAm;
  const abgelaufen = geprueft && rw.gueltigBis && heuteTag() > rw.gueltigBis;
  return (
    <li style={{ marginBottom: 8 }}>
      <strong>{regel.bezeichnung}</strong> <span>({regel.id})</span>
      <div>{!rw && "Kein betrieblicher Wert — Hinweis nach Registervorgabe (ungeprüft, kein geltendes Recht)."}
        {rw && status === "zurueckgezogen" && "Betrieblicher Wert zurückgezogen — wirkt nicht."}
        {rw && !geprueft && status !== "zurueckgezogen" && `Betrieblicher Wert ungeprüft — kein geltendes Recht, höchstens Hinweis${rw.quelle ? ` (Quelle: ${rw.quelle})` : ""}.`}
        {abgelaufen && `Abgelaufen am ${datum(rw.gueltigBis)} — wirkt nicht mehr; höchstens Hinweis nach Registervorgabe. `}
        {rw && geprueft && `Geprüft am ${datum(rw.geprueftAm)}: ${rw.quelle} ${rw.fundstelle}, Fassung ${rw.version}, gültig ab ${datum(rw.gueltigAb)}`
          + `${rw.gueltigBis ? ` bis ${datum(rw.gueltigBis)}` : ""} — Stufe ${rw.stufe === "achtung" ? "Achtung" : "Hinweis"}. Keine Feststellung eines Rechtsverstoßes, keine Sperre.`}</div>
      {darfSchalten && !offen && <button type="button" onClick={() => setOffen(true)}>Regelwert bearbeiten</button>}
      {darfSchalten && offen && (
        <RegelwertFormular regel={regel} wert={rw}
          onSpeichern={(w) => { setzeRegelwert(regel.id, w); setOffen(false); }}
          onEntfernen={() => { setzeRegelwert(regel.id, null); setOffen(false); }} />)}
    </li>);
}

/** Moduloberflächen an den Einhängepunkten (./index.js). */
function Oberflaechen({ m, sitz, darf, kontext, liste, akt }) {
  const dienstarten = (Array.isArray(m.dienstarten) ? m.dienstarten : []).filter((d) => d && d.id);
  const einheiten = (Array.isArray(m.einheiten) ? m.einheiten : []).filter((e) => e && e.id);
  const [{ feld, tag }, setTagWahl] = useState(() => ({ feld: heuteTag(), tag: heuteTag() }));   // geleertes Datumsfeld: letzter Tag bleibt (keine Masken ohne Datum)
  const [dienstWahl, setDienstId] = useState(dienstarten[0] ? dienstarten[0].id : "");
  const [einheitWahl, setEinheitId] = useState(einheiten[0] ? einheiten[0].id : "");
  const dienstId = (dienstarten.find((d) => String(d.id) === String(dienstWahl)) || dienstarten[0] || { id: "" }).id;
  const einheitId = (einheiten.find((e) => String(e.id) === String(einheitWahl)) || einheiten[0] || { id: "" }).id;
  const o = { darf, liste };
  const betrieb = oberflaechenFuer(m, "betrieb", o), tagE = oberflaechenFuer(m, "tag", o), da = oberflaechenFuer(m, "dienstart", o);
  if (!betrieb.length && !tagE.length && !da.length) return <p>Keine Moduloberfläche: Kein Branchenmodul wirkt in diesem Betrieb.</p>;
  const personen = kontext && typeof kontext.personenImDienst === "function" ? (kontext.personenImDienst(tag, dienstId) || []) : [];
  /* Basiskontext der Ansichten (zugriff.js): Zugriffsstufen, Person, Qualifikationsprüfung, Personen, Dienstzeit — fail-closed. */
  /* Dienstzeit des Objektberichts (OB-2): nur aus der bestätigten Ist-Zeit (dienstzeit.js), nie aus dem Plan;
     modulKontext reicht sie nur bei Berichtszugriff „voll“ (Planung, Leitung) weiter. */
  const basis = { m, heute: heuteTag(), darf, akt,
    ...modulKontext({ sitz, kontext: { ...(kontext || {}), dienstzeit: objektberichtDienstzeit(m, sitz) } }) };
  const rahmen = (x, inhalt, schluessel) => (
    <section key={schluessel} style={RAHMEN} aria-label={x.eintrag.titel}>
      <h3 style={{ margin: 0, fontSize: 15 }}>{x.eintrag.titel}</h3>
      {x.modus === "nurLesen" && <p style={{ margin: "4px 0" }}>Modul ausgeschaltet — nur lesen.</p>}
      {inhalt}
    </section>);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {betrieb.map((x) => rahmen(x, x.eintrag.ansicht(basis), `b-${x.eintrag.modul}`))}
      {tagE.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label style={FELD}>Tag<input type="date" value={feld} onChange={(e) => { const v = e.target.value; setTagWahl((w) => ({ feld: v, tag: v || w.tag })); }} /></label>
            <label style={FELD}>Dienst<select value={dienstId} onChange={(e) => setDienstId(e.target.value)}>
              {dienstarten.map((d) => <option key={d.id} value={d.id}>{d.name || d.id}</option>)}</select></label>
            <label style={FELD}>Einheit<select value={einheitId} onChange={(e) => setEinheitId(e.target.value)}>
              {einheiten.map((e) => <option key={e.id} value={e.id}>{e.name || e.id}</option>)}</select></label>
          </div>{!feld && <p>Kein Tag gewählt — angezeigt wird weiter der {datum(tag)}.</p>}
          {tagE.map((x) => rahmen(x, x.eintrag.ansicht({ ...basis, datum: tag, dienstId, einheitId, personenImDienst: personen }), `t-${x.eintrag.modul}`))}
        </div>)}
      {da.map((x) => rahmen(x, dienstarten.map((d) => <div key={d.id}>{x.eintrag.ansicht({ ...basis, da: d })}</div>), `d-${x.eintrag.modul}`))}
    </div>);
}

/**
 * Branchenmodule in der Betriebsverwaltung.
 * @param {{ sitz: any, akt: any, darf: (recht: string) => boolean, kontext?: { personenImDienst?: (tag: string, dienstId: any) => any[] },
 *   liste?: readonly any[] }} props
 */
export function BranchenModule({ sitz, akt, darf, kontext, liste = BRANCHENMODULE }) {
  const m = sitz && sitz.mandant;
  if (!m) return null;
  const darfSchalten = darf("org.edit");
  const darfExport = darf("export.data");
  const e = m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {};
  const setze = (id, wert) => (akt.branchenmoduleSetzen || ((v) => akt.setzeEinstellung("branchenmodule", v)))({ ...(e.branchenmodule || {}), [id]: wert });
  const setzeRegelwert = (id, wert) => akt.setzeEinstellung("regelwerte", { ...(e.regelwerte || {}), [id]: wert });
  /* Ausnahmeweg: nur wenn der Aufrufer den einmaligen Schreibweg anbietet (App.jsx → src/speicher.js). */
  const onAusnahme = darfSchalten && akt && typeof akt.moduldatenAusnahme === "function"
    ? (ausnahme, aendern, erkennt) => akt.moduldatenAusnahme(ausnahme, aendern, erkennt) : null;
  const gebuchteModule = gebuchteModulIds(m, liste);
  const regeln = REGELN_BRANCHEN.filter((r) => gebuchteModule.has(r.modul));
  return (
    <section aria-label="Branchenmodule" style={{ display: "grid", gap: 12, marginBottom: 20, maxWidth: "100%" }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Branchenmodule</h2>
      <p style={{ margin: 0 }}>Ein Modul ist nach der Buchung des Pakets verfügbar und zunächst aus. Module „in Vorbereitung“ sind noch
        nicht fertig und lassen sich nicht einschalten. Bestehende Funktionen hängen an keinem Modul.
        {!darfSchalten && " Ein- und Ausschalten und betriebliche Regelwerte: Organisationsleitung (Recht „Betrieb verwalten“)."}</p>
      <div style={{ display: "grid", gap: 10 }}>
        {liste.map((mod) => <ModulZeile key={mod.id} m={m} mod={mod} liste={liste} darfSchalten={darfSchalten} darfExport={darfExport} setze={setze} onAusnahme={onAusnahme} />)}
      </div>
      {regeln.length > 0 && (
        <div>
          <h3 style={{ margin: "8px 0 4px", fontSize: 16 }}>Betriebliche Regelwerte</h3>
          <p style={{ margin: 0 }}>Branchenregeln sind Hinweise. Nach dokumentierter Quellenprüfung kann die Leitung eine Regel auf „Achtung“
            setzen — mit Quelle, Fundstelle, Fassung und Gültigkeit. Ungeprüfte Werte gelten nicht als geltendes Recht. „Achtung“ ist keine
            Feststellung eines Rechtsverstoßes und keine Sperre.</p>
          <ul style={{ paddingLeft: 18 }}>
            {regeln.map((r) => <RegelwertZeile key={r.id} m={m} regel={r} darfSchalten={darfSchalten} setzeRegelwert={setzeRegelwert} />)}
          </ul>
        </div>)}
      <div>
        <h3 style={{ margin: "8px 0 4px", fontSize: 16 }}>Moduloberflächen</h3>
        <Oberflaechen m={mandantKanonischePakete(m)} sitz={sitz} darf={darf} kontext={kontext} liste={liste} akt={akt} />
      </div>
    </section>);
}
