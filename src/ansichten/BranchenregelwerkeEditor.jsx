/* Crystal 1.5 — Editor für branchenbezogene Regelwerke (BDSW & AVR Diakonie)
   Ausschließlich Tokens über automatisierung-ui.css & CrystalFormen.jsx:
   0 Inline-Stile, 0 Farb-Literale, 0 Versionslabels, 44-px-Touch-Ziele, vollständige ARIA-Auszeichnung. */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalEinlass, CrystalHinweisKompakt } from "../crystal15/CrystalFormen.jsx";
import { BranchenTarifAssistent } from "../komponenten/branchen-tarif-assistent.jsx";
import { H1, Btn, Pill, Sel, Inp, Field } from "../ui/bausteine.jsx";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_VORLAGEN,
  BUNDESLAENDER,
  MAX_IMPORT_BYTES,
  MAX_REGELWERKE_JE_MANDANT,
  QUELLE_BETRIEBLICH,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
  enthaeltPersonenmerkmal,
  erkenneRegelwerkKonflikte,
  erklaereRegelwerkKonflikte,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  istRegelwerkGrundgeruest,
  offenePflegefelderZaehlen,
  pruefePflegePersonalquoteS113c,
  pruefeVersionsKette,
  regelwerkFreigabeBereitschaft,
  regelwerkGeltungAmStichtag,
  regelwerkWirkungStatus,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
  waehleRegelwerkFuerStichtag,
} from "../../server/lib/branchenregelwerke.mjs";
import { PEBEM_BUNDESANHALTSWERTE_S113C, PEBEM_BUNDESLAENDER_LRV_STATUS, PEBEM_STANDARD_VERSIONEN } from "../../server/lib/modul-pebem.mjs";
import {
  EBENEN_LABEL,
  VORRANG_LABEL,
  erstelleNachfolgefassung,
  extrahiereServerDiagnose,
  feldFehlerText,
  importBestaetigungsText,
  mandantBranchenpaket,
  pruefeGespeicherteIntegritaet,
  regelwerkGueltigAbAnzeige,
  setzeGueltigAbNormalisiert,
} from "../lib/branchenregelwerk-ui-hilfen.js";
import { heute, fDatum } from "../lib/datum.js";
import { brancheVon } from "../../server/lib/branchen.mjs";
import "../crystal15/automatisierung-ui.css";

const ENDPOINT = "/api/branchenregelwerke";

const FELD_LABELS = Object.freeze({
  pauseAb6hMinuten: "Mindestpause ab 6 Std.",
  pauseAb9hMinuten: "Mindestpause ab 9 Std.",
  ruhezeitMinStunden: "Mindestruhezeit",
  betrieblichePauseAb6hMinuten: "Betriebliche Pause ab 6 Std.",
  betrieblichePauseAb9hMinuten: "Betriebliche Pause ab 9 Std.",
  betrieblicheRuhezeitStunden: "Betriebliche Ruhezeit",
  gesetzlichMaxTagOhneAusgleichStunden: "Tägliche Höchstarbeitszeit ohne Ausgleich",
  gesetzlichMaxTagMitAusgleichStunden: "Tägliche Höchstarbeitszeit mit Ausgleich",
  gesetzlichAusgleichWochenMax: "Max. Ausgleichszeitraum",
  betrieblichMaxSchichtStunden: "Betriebliche Höchstschichtdauer",
  minSchichtStunden: "Mindestschichtdauer",
  maxNachtschichtenFolge: "Max. aufeinanderfolgende Nachtschichten",
  nachtfensterVon: "Nachtfenster Beginn",
  nachtfensterBis: "Nachtfenster Ende",
  wochenstunden: "Wochenarbeitszeit",
  optOutMaxWochenstunden: "Opt-out-Obergrenze Woche",
  pauschaleWerktagFaktor: "Pauschale Werktag",
  pauschaleWochenendeFaktor: "Pauschale Wochenende/Feiertag",
  inanspruchnahmeMindestMinuten: "Mindestanrechnung je Einsatz",
  wegezeitAnrechnung: "Wegezeit anrechnen",
  ruhezeitNachEinsatzStunden: "Ruhezeit nach Einsatzende",
  ersatzruhetagSonntagTage: "Ersatzruhetag Sonntag (Frist)",
  ersatzruhetagFeiertagWochen: "Ersatzruhetag Feiertag (Frist)", mindestSonntageFreiImJahr: "Beschäftigungsfreie Sonntage je Jahr",
  feiertagsausgleichTage: "Feiertagsausgleich (Zeitraum)",
  wochenendausgleichMindestFreiImMonat: "Freie Wochenenden je Monat",
  freizeitausgleichVorVerguetung: "Freizeitausgleich vor Vergütung",
  ueberstundenFaktor: "Überstunden-Faktor",
  urlaubstageBasis: "Jahresurlaub (Basis)",
  zusatzurlaubWechselschichtTage: "Zusatzurlaub Wechselschicht",
});

const feldLabel = (key, feld) => (feld && typeof feld.bezeichnung === "string" && feld.bezeichnung) || FELD_LABELS[key] || key;

function wertZuEingabe(feld) {
  if (!feld || feld.wert === null || feld.wert === undefined) return "";
  if (typeof feld.wert === "boolean") return feld.wert ? "ja" : "nein";
  return String(feld.wert);
}

function eingabeZuWert(roh, einheit) {
  const t = String(roh ?? "").trim();
  if (t === "") return null;
  if (einheit === "uhrzeit") return t;
  if (einheit === "boolean") return t === "ja" ? true : t === "nein" ? false : null;
  const norm = t.replace(",", ".");
  const n = Number(norm);
  return Number.isFinite(n) ? n : Number.NaN;
}

function statusTon(offen, fehler) {
  if (fehler) return "danger";
  if (offen) return "warn";
  return "ok";
}

function feldEinheitLabel(einheit) {
  switch (einheit) {
    case "prozent": return "%";
    case "eur_je_stunde": return "€/Std.";
    case "stunden": return "Std.";
    case "minuten": return "Min.";
    case "tage": return "Tage";
    case "wochen": return "Wochen";
    case "faktor": return "Faktor";
    case "uhrzeit": return "HH:MM";
    default: return "";
  }
}

const PEBEM_PG_LABELS = Object.freeze([
  ["pg1", "PG 1"],
  ["pg2", "PG 2"],
  ["pg3", "PG 3"],
  ["pg4", "PG 4"],
  ["pg5", "PG 5"],
]);
const PEBEM_BUNDES_GRUPPEN = Object.freeze([
  ["hilfskraftOhneAusbildung", "Hilfskraftpersonal ohne Ausbildung (§ 113c Abs. 1 Nr. 1 SGB XI)"],
  ["assistenzMinEinJahr", "Assistenzpersonal mit mind. 1-jähriger Ausbildung (§ 113c Abs. 1 Nr. 2 SGB XI)"],
  ["fachkraft", "Fachkraftpersonal (§ 113c Abs. 1 Nr. 3 SGB XI)"],
]);

function leerePebemEingabe(versorgungsform = "") {
  return {
    versorgungsform,
    fachkraefte: "",
    pflegekraefte: "",
    assistenten: "",
    betreuung: "",
    pg1: "",
    pg2: "",
    pg3: "",
    pg4: "",
    pg5: "",
  };
}

function formatVzaeWert(wert) {
  return typeof wert === "number" && Number.isFinite(wert) ? wert.toFixed(4).replace(".", ",") : "offen";
}

function formatVzaeReihe(eintrag) {
  return PEBEM_PG_LABELS.map(([pgKey, pgLabel]) => `${pgLabel}: ${formatVzaeWert(eintrag?.[pgKey])}`).join(" · ");
}

function bereinigePebemHinweis(hinweis) {
  if (typeof hinweis !== "string") return "";
  return hinweis
    .replace(/\(bundesanhaltswerte,\s*0\s+null-Felder\)/gi, "(alle 15 gesetzlichen Obergrenzen vollständig hinterlegt)")
    .trim();
}
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const AUSWAHL_STATUS_LABEL = Object.freeze({
  AKTIV: "aktive Fassung",
  MEHRERE_GRUPPEN: "mehrere Gruppen aktiv",
  ABGELAUFEN: "abgelaufen (ArbZG-Rückfall)",
  NOCH_NICHT_GUELTIG: "noch nicht gültig (ArbZG-Rückfall)",
  UEBERLAPPUNG: "Überlappung (ArbZG-Rückfall)",
  KEINE_FASSUNG: "keine Fassung hinterlegt",
  STICHTAG_UNGUELTIG: "ungültiger Stichtag",
});

function httpsUrlGueltig(url) {
  if (typeof url !== "string" || !url.startsWith("https:") || url[6] !== "/" || url[7] !== "/" || url.length <= 8 || url[8] === "/") return false;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    if (c <= 0x20 || c === 0x7F) return false;
  }
  if (/\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function pebemZahlAusEingabe(roh) {
  const t = String(roh ?? "").trim();
  if (t === "") return undefined;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : Number.NaN;
}

function kloneRegelwerk(rw) {
  return JSON.parse(JSON.stringify(rw));
}

const UHRZEIT_EINGABE_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UHRZEIT_BIS_EINGABE_RE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

function RegelFeldZeile({
  label,
  feld,
  pfadId,
  disabled,
  readOnly = false,
  rohWert = undefined,
  fehlerText = "",
  showZeitraum = false,
  onWertChange,
  onFundstelleChange,
  onMetaChange = null,
}) {
  const offen = feld.wert === null && feld.quelle === QUELLE_BETRIEBLICH;
  const gesetzlich = feld.quelle === "gesetzlich_arbzg";
  const ohneFundstelle = !gesetzlich && !offen && !fehlerText && !String(feld.fundstelle || "").trim();
  const einheit = feldEinheitLabel(feld.einheit);
  const inputId = `${pfadId}-wert`;
  const hintId = `${pfadId}-hinweis`;
  const errId = `${pfadId}-fehler`;
  const fundstelleId = `${pfadId}-fundstelle`;
  const metaFehler = [];
  if (!gesetzlich && feld.quellenUrl && !httpsUrlGueltig(feld.quellenUrl)) {
    metaFehler.push("Quellen-URL muss mit HTTPS beginnen (ohne Leerzeichen oder Zugangsdaten).");
  }
  if (!gesetzlich && feld.gueltigAb && !TAG_RE.test(feld.gueltigAb)) {
    metaFehler.push("Gültig ab muss im Format JJJJ-MM-TT angegeben werden.");
  }
  if (!gesetzlich && feld.gueltigBis && !TAG_RE.test(feld.gueltigBis)) {
    metaFehler.push("Gültig bis muss im Format JJJJ-MM-TT angegeben werden.");
  }
  if (!gesetzlich && feld.gueltigAb && feld.gueltigBis && feld.gueltigBis < feld.gueltigAb) {
    metaFehler.push("Gültig bis liegt vor Gültig ab.");
  }
  if (!gesetzlich && showZeitraum) {
    const hatVon = Boolean(feld.zeitraumVon);
    const hatBis = Boolean(feld.zeitraumBis);
    if (hatVon && !UHRZEIT_EINGABE_RE.test(feld.zeitraumVon)) metaFehler.push("Zeitraum von muss im Format HH:MM angegeben werden.");
    else if (hatBis && !UHRZEIT_BIS_EINGABE_RE.test(feld.zeitraumBis)) metaFehler.push("Zeitraum bis muss im Format HH:MM (oder 24:00) angegeben werden.");
    else if (hatVon !== hatBis) metaFehler.push("Zeitraum von und bis müssen gemeinsam gepflegt oder beide leer sein.");
    else if (hatVon && feld.zeitraumVon === feld.zeitraumBis) metaFehler.push("Zeitraum von und bis dürfen nicht identisch sein.");
  }
  const kombinierterFehler = fehlerText || metaFehler[0] || "";
  const beschreibung = [hintId, kombinierterFehler ? errId : null].filter(Boolean).join(" ");
  const anzeigeWert = rohWert !== undefined ? rohWert : wertZuEingabe(feld);
  const zeitraumInfo = (feld.gueltigAb || feld.gueltigBis)
    ? `Gültig: ${feld.gueltigAb || "offen"} bis ${feld.gueltigBis || "offen"}`
    : "";
  const uhrzeitInfo = showZeitraum && (feld.zeitraumVon || feld.zeitraumBis)
    ? `Zeitfenster: ${feld.zeitraumVon || "offen"}–${feld.zeitraumBis || "offen"}`
    : "";
  const stepWert = feld.einheit === "tage" || feld.einheit === "wochen" || feld.einheit === "minuten"
    ? "1"
    : feld.einheit === "faktor"
      ? "0.0001"
      : "0.01";

  return (
    <li className="p0-reife-zeile" data-prio={kombinierterFehler ? "kritisch" : gesetzlich ? undefined : (offen || ohneFundstelle) ? "hoch" : undefined}>
      <div className="p0-reife-text">
        <div className="p0-auto-pills">
          <label htmlFor={inputId}><b>{label}{einheit ? ` (${einheit})` : ""}</b></label>
          {gesetzlich && <Pill size="sm" tone="accent">Gesetzlich (nicht abschwächbar)</Pill>}
          {offen && !kombinierterFehler && <Pill size="sm" tone="warn">noch zu pflegen</Pill>}
          {ohneFundstelle && !kombinierterFehler && <Pill size="sm" tone="warn">ohne Fundstelle</Pill>}
          {kombinierterFehler && <Pill size="sm" tone="danger">ungültig</Pill>}
          {!gesetzlich && !offen && !ohneFundstelle && !kombinierterFehler && <Pill size="sm" tone="ok">eingetragen</Pill>}
        </div>
        <small id={hintId}>{feld.hinweis}</small>
        {ohneFundstelle && <small>Primärquelle bzw. Fundstelle bitte ergänzen, bevor dieser Wert verwendet wird.</small>}
        {feld.fundstelle && <small>Fundstelle: {feld.fundstelle}</small>}
        {zeitraumInfo && <small>{zeitraumInfo}</small>}
        {uhrzeitInfo && <small>{uhrzeitInfo}</small>}
        {httpsUrlGueltig(feld.quellenUrl) && <small> <a className="p0-quellenlink" href={feld.quellenUrl} target="_blank" rel="noopener noreferrer">{gesetzlich ? "Gesetzliche Quelle" : "Hinterlegte Quelle"}</a></small>}
        {kombinierterFehler && <small id={errId} role="alert" className="p0-regel-hinweis">{kombinierterFehler}</small>}
        {!gesetzlich && onMetaChange && (
          <details className="p0-details">
            <summary>Nachweis &amp; Zeitraum</summary>
            <CrystalEinlass className="p0-einlass">
              <div className="p0-raster">
                <Field label={`Quellen-URL für ${label}`} hint="Optionaler HTTPS-Verweis auf den Tarifvertrag oder Beschluss.">
                  <Inp
                    id={`${pfadId}-quellenUrl`}
                    type="url"
                    aria-label={`Quellen-URL für ${label}`}
                    placeholder="HTTPS-Adresse eingeben"
                    value={feld.quellenUrl || ""}
                    disabled={disabled}
                    onChange={(e) => onMetaChange({ quellenUrl: e.target.value })}
                  />
                </Field>
                <Field label={`Gültig ab (${label})`}>
                  <Inp
                    id={`${pfadId}-gueltigAb`}
                    type="date"
                    aria-label={`Gültig ab für ${label}`}
                    value={feld.gueltigAb || ""}
                    disabled={disabled}
                    onChange={(e) => onMetaChange({ gueltigAb: e.target.value })}
                  />
                </Field>
                <Field label={`Gültig bis (${label})`}>
                  <Inp
                    id={`${pfadId}-gueltigBis`}
                    type="date"
                    aria-label={`Gültig bis für ${label}`}
                    value={feld.gueltigBis || ""}
                    disabled={disabled}
                    onChange={(e) => onMetaChange({ gueltigBis: e.target.value })}
                  />
                </Field>
                {showZeitraum && (
                  <>
                    <Field label={`Zeitraum von (${label})`} hint="Format HH:MM (z. B. 22:00).">
                      <Inp
                        id={`${pfadId}-zeitraumVon`}
                        type="text"
                        aria-label={`Zeitraum von für ${label}`}
                        placeholder="HH:MM"
                        value={feld.zeitraumVon || ""}
                        disabled={disabled}
                        onChange={(e) => onMetaChange({ zeitraumVon: e.target.value })}
                      />
                    </Field>
                    <Field label={`Zeitraum bis (${label})`} hint="Format HH:MM oder 24:00.">
                      <Inp
                        id={`${pfadId}-zeitraumBis`}
                        type="text"
                        aria-label={`Zeitraum bis für ${label}`}
                        placeholder="HH:MM"
                        value={feld.zeitraumBis || ""}
                        disabled={disabled}
                        onChange={(e) => onMetaChange({ zeitraumBis: e.target.value })}
                      />
                    </Field>
                    <Field label={`Kumulativ mit Nachtzuschlag (${label})`}>
                      <Sel
                        id={`${pfadId}-kumulativMitNacht`}
                        aria-label={`Kumulativ mit Nachtzuschlag für ${label}`}
                        value={feld.kumulativMitNacht === true ? "ja" : feld.kumulativMitNacht === false ? "nein" : ""}
                        disabled={disabled}
                        onChange={(e) => onMetaChange({ kumulativMitNacht: e.target.value === "ja" ? true : e.target.value === "nein" ? false : null })}
                      >
                        <option value="">noch zu pflegen</option>
                        <option value="ja">Ja</option>
                        <option value="nein">Nein</option>
                      </Sel>
                    </Field>
                  </>
                )}
              </div>
            </CrystalEinlass>
          </details>
        )}
      </div>
      <div className="p0-zeile-aktion">
        {feld.einheit === "boolean" ? (
          <Sel
            id={inputId}
            aria-describedby={beschreibung}
            aria-invalid={kombinierterFehler ? "true" : undefined}
            value={anzeigeWert}
            disabled={disabled || readOnly}
            onChange={(e) => onWertChange(e.target.value)}
          >
            <option value="">noch zu pflegen</option>
            <option value="ja">Ja</option>
            <option value="nein">Nein</option>
          </Sel>
        ) : (
          <Inp
            id={inputId}
            type={feld.einheit === "uhrzeit" ? "text" : "number"}
            step={stepWert}
            inputMode={feld.einheit === "uhrzeit" ? "text" : "decimal"}
            aria-describedby={beschreibung}
            aria-invalid={kombinierterFehler ? "true" : undefined}
            placeholder={offen ? "noch zu pflegen" : ""}
            value={anzeigeWert}
            readOnly={readOnly}
            disabled={disabled || readOnly}
            onChange={(e) => onWertChange(e.target.value)}
          />
        )}
        {!gesetzlich && onFundstelleChange && (
          <Inp
            id={fundstelleId}
            type="text"
            aria-label={`Fundstelle für ${label}`}
            placeholder="Fundstelle / Quelle"
            value={feld.fundstelle || ""}
            disabled={disabled}
            onChange={(e) => onFundstelleChange(e.target.value)}
          />
        )}
      </div>
    </li>
  );
}

/** Branchenregelwerke-Editor für alle 8 aktiven Z5-Pakete (Crystal 1.5, BR-Ansicht strikt personenfrei). */
function neutralesArbzgRegelwerk(brancheInfo) {
  const basis = vorlageFuerBranchenpaket("industrie");
  const label = brancheInfo && brancheInfo.name ? brancheInfo.name : "Allgemein";
  return {
    ...basis,
    id: "gesetzlich-arbzg-rahmen",
    name: `${label} (ArbZG-Grundgerüst)`,
    branchen: brancheInfo && brancheInfo.id ? [brancheInfo.id] : [],
    hinweise: [
      "Kein Branchentarifvertrag eingebettet: gesetzliches ArbZG-Grundgerüst; alle tariflichen und betrieblichen Werte bleiben null.",
    ],
  };
}

export function BranchenregelwerkeEditor({
  sitz = null,
  apiFetch = null,
  initialVorlageId = undefined,
  initialRegelwerk = null,
  initialRegelwerke = null,
  darfSchreibenOverride = null,
  eingebettet = false,
  stichtag = null,
}) {
  const uid = useId();
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const rolle = sitz && sitz.person ? sitz.person.rolle : (sitz ? sitz.rolle : null);
  const istBetriebsrat = rolle === "betriebsrat";
  const rolleDarfLesen = !sitz || ["leitung", "planer", "betriebsrat"].includes(rolle);
  const [darfSchreibenServer, setDarfSchreibenServer] = useState(null);
  const darfSchreiben = darfSchreibenOverride !== null
    ? !!darfSchreibenOverride
    : (darfSchreibenServer !== null ? (darfSchreibenServer && !istDemo) : (rolle === "leitung" && !istDemo));

  const mandantBranche = sitz && sitz.mandant && sitz.mandant.branche ? brancheVon(sitz.mandant.branche) : null;
  const mandantGruppe = mandantBranche ? mandantBranche.gruppe : null;
  const istSicherheitsMandant = !mandantGruppe || mandantGruppe === "sicherheit";
  const istPflegeMandant = !mandantGruppe || mandantGruppe === "pflege";
  const mandantPaket = mandantBranchenpaket(sitz && sitz.mandant ? sitz.mandant : null);
  const effektiveStartId = initialVorlageId !== undefined
    ? initialVorlageId
    : (mandantPaket || (mandantBranche ? "gesetzlich" : "bdsw-wach-sicherheit"));

  const [vorlagen, setVorlagen] = useState(BRANCHENREGELWERK_VORLAGEN);
  const [gespeicherte, setGespeicherte] = useState(Array.isArray(initialRegelwerke) ? initialRegelwerke : []);
  const [versionsKetteServer, setVersionsKetteServer] = useState(null);
  const [versionsAuswahlServer, setVersionsAuswahlServer] = useState(null);
  const [pebemUebersicht, setPebemUebersicht] = useState(null);
  const [arbzgGrenzen, setArbzgGrenzen] = useState(null);
  const [paketProfile, setPaketProfile] = useState(null);
  const [tarifdatenKatalogServer, setTarifdatenKatalogServer] = useState(null);
  const [quellenKlassifikationServer, setQuellenKlassifikationServer] = useState(null);
  const [tarifdatenReferenzServer, setTarifdatenReferenzServer] = useState(null);
  const [regelregisterStatusServer, setRegelregisterStatusServer] = useState(null);
  const [parameterZustaendeServer, setParameterZustaendeServer] = useState(null);
  const [aktivierungsStatusServer, setAktivierungsStatusServer] = useState(null);
  const [gruppenBereitschaftServer, setGruppenBereitschaftServer] = useState(null);
  const [auslaufHinweiseServer, setAuslaufHinweiseServer] = useState(null);
  const [serverIntegritaetsWarnungen, setServerIntegritaetsWarnungen] = useState([]);
  const [serverPruefErgebnis, setServerPruefErgebnis] = useState(null);
  const effektiverStichtag = (typeof stichtag === "string" && TAG_RE.test(stichtag)) ? stichtag : heute();
  const effektivePaketProfile = paketProfile || Z5_BRANCHENPAKET_PROFILE;
  const effektiveArbzgGrenzen = arbzgGrenzen || ARBZG_HARTE_GRENZEN;
  const startRegelwerk = () => {
    if (initialRegelwerk) return kloneRegelwerk(initialRegelwerk);
    if (effektiveStartId === "gesetzlich") return neutralesArbzgRegelwerk(mandantBranche);
    return vorlageKlonen(effektiveStartId) || vorlageFuerBranchenpaket(effektiveStartId) || neutralesArbzgRegelwerk(mandantBranche);
  };
  const [basisRegelwerk, setBasisRegelwerk] = useState(startRegelwerk);
  const [basisAusGespeichert, setBasisAusGespeichert] = useState(false);
  const [regelwerk, setRegelwerk] = useState(startRegelwerk);
  const [roheingaben, setRoheingaben] = useState({});
  const [paketAuswahl, setPaketAuswahl] = useState(() => (
    AKTIVE_Z5_BRANCHENPAKETE.includes(effektiveStartId)
      ? effektiveStartId
      : (mandantPaket || AKTIVE_Z5_BRANCHENPAKETE[0])
  ));
  const [bestaetigung, setBestaetigung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [importText, setImportText] = useState("");
  const [exportJson, setExportJson] = useState("");
  const [exportSumme, setExportSumme] = useState("");
  const [pebemEingabe, setPebemEingabe] = useState(() => {
    const start = startRegelwerk();
    const istAmb = Array.isArray(start?.branchen) && start.branchen.includes("ambulante_pflege");
    return leerePebemEingabe(istAmb ? "ambulant" : (start?.pflegePersonalbemessungS113c?.versorgungsform || ""));
  });
  const fileRef = useRef(null);
  const bestaetigungRef = useRef(null);
  const gespeicherteRef = useRef(gespeicherte);
  gespeicherteRef.current = gespeicherte;
  const panelId = `${uid}-tabpanel`;

  useEffect(() => {
    if (!bestaetigung || !bestaetigungRef.current) return;
    if (typeof bestaetigungRef.current.focus === "function") {
      bestaetigungRef.current.focus({ preventScroll: true });
    }
    if (typeof bestaetigungRef.current.scrollIntoView === "function") {
      bestaetigungRef.current.scrollIntoView({ behavior: "auto", block: "center" });
    }
  }, [bestaetigung]);

  const fetcher = apiFetch || (typeof fetch === "function" ? fetch : null);
  const hatSitz = Boolean(sitz);
  const sitzMandantId = sitz && sitz.mandant && (typeof sitz.mandant.id === "string" || typeof sitz.mandant.id === "number")
    ? String(sitz.mandant.id)
    : "";
  const sitzPersonId = sitz && sitz.person && (typeof sitz.person.id === "string" || typeof sitz.person.id === "number")
    ? String(sitz.person.id)
    : "";
  const sitzZugangRolle = sitz && typeof sitz.zugangRolle === "string" ? sitz.zugangRolle : "";
  const sitzDemoFlag = Boolean(sitz && sitz.demo === true);
  const hatInitialRegelwerke = Array.isArray(initialRegelwerke);

  useEffect(() => {
    if (!fetcher || !hatSitz || !rolleDarfLesen || hatInitialRegelwerke) return undefined;
    let abgebrochen = false;
    setVersionsKetteServer(null);
    setVersionsAuswahlServer(null);
    setServerIntegritaetsWarnungen([]);
    const url = `${ENDPOINT}?stichtag=${encodeURIComponent(effektiverStichtag)}`;
    fetcher(url, {
      method: "GET",
      credentials: "same-origin",
      headers: sitzungsKopf(),
    })
      .then(async (r) => {
        if (!r.ok) {
          const fehlerDaten = await r.json().catch(() => null);
          if (!abgebrochen) {
            setVersionsKetteServer(null);
            setVersionsAuswahlServer(null);
            setTarifdatenKatalogServer(null);
            setQuellenKlassifikationServer(null);
            setTarifdatenReferenzServer(null);
            setRegelregisterStatusServer(null);
            setParameterZustaendeServer(null);
            setAktivierungsStatusServer(null);
            setGruppenBereitschaftServer(null);
            setAuslaufHinweiseServer(null);
            setMeldung({
              ton: "danger",
              quelle: "laden",
              text: (fehlerDaten && typeof fehlerDaten.fehler === "string" && fehlerDaten.fehler.trim())
                ? fehlerDaten.fehler.trim()
                : `Gespeicherte Branchenregelwerke konnten nicht geladen werden (HTTP ${r.status}).`,
            });
          }
          return;
        }
        const d = await r.json().catch(() => null);
        if (abgebrochen || !d || !d.ok) {
          if (!abgebrochen) {
            setVersionsKetteServer(null);
            setVersionsAuswahlServer(null);
            setTarifdatenKatalogServer(null);
            setQuellenKlassifikationServer(null);
            setTarifdatenReferenzServer(null);
            setRegelregisterStatusServer(null);
            setParameterZustaendeServer(null);
            setAktivierungsStatusServer(null);
            setGruppenBereitschaftServer(null);
            setAuslaufHinweiseServer(null);
            setMeldung({
              ton: "danger",
              quelle: "laden",
              text: (d && typeof d.fehler === "string" && d.fehler.trim())
                ? d.fehler.trim()
                : "Gespeicherte Branchenregelwerke konnten nicht geladen werden (ungültige Serverantwort).",
            });
          }
          return;
        }
        if (Array.isArray(d.vorlagen) && d.vorlagen.length) setVorlagen(d.vorlagen);
        if (Array.isArray(d.regelwerke)) setGespeicherte(d.regelwerke);
        setVersionsKetteServer(d.versionsKette && typeof d.versionsKette === "object" ? d.versionsKette : null);
        setVersionsAuswahlServer(d.versionsAuswahl && typeof d.versionsAuswahl === "object" ? d.versionsAuswahl : null);
        setServerIntegritaetsWarnungen(pruefeGespeicherteIntegritaet(Array.isArray(d.regelwerke) ? d.regelwerke : [], d));
        if (d.pebem && typeof d.pebem === "object") setPebemUebersicht(d.pebem);
        if (d.arbzgGrenzen && typeof d.arbzgGrenzen === "object") setArbzgGrenzen(d.arbzgGrenzen);
        if (d.paketProfile && typeof d.paketProfile === "object") setPaketProfile(d.paketProfile);
        setTarifdatenKatalogServer(d.tarifdatenKatalog && typeof d.tarifdatenKatalog === "object" ? d.tarifdatenKatalog : null);
        setQuellenKlassifikationServer(d.quellenKlassifikation && typeof d.quellenKlassifikation === "object" ? d.quellenKlassifikation : null);
        setTarifdatenReferenzServer(d.tarifdatenReferenz && typeof d.tarifdatenReferenz === "object" ? d.tarifdatenReferenz : null);
        setRegelregisterStatusServer(d.regelregisterStatus && typeof d.regelregisterStatus === "object" ? d.regelregisterStatus : null);
        setParameterZustaendeServer(d.parameterZustaende && typeof d.parameterZustaende === "object" ? d.parameterZustaende : null);
        setAktivierungsStatusServer(d.aktivierungsStatus && typeof d.aktivierungsStatus === "object" ? d.aktivierungsStatus : null);
        setGruppenBereitschaftServer(d.gruppenBereitschaft && typeof d.gruppenBereitschaft === "object" ? d.gruppenBereitschaft : null);
        setAuslaufHinweiseServer(Array.isArray(d.auslaufHinweise) ? d.auslaufHinweise : null);
        if (typeof d.darfSchreiben === "boolean") setDarfSchreibenServer(d.darfSchreiben);
        setMeldung((alt) => (alt && alt.quelle === "laden" ? null : alt));
      })
      .catch(() => {
        if (!abgebrochen) {
          setVersionsKetteServer(null);
          setVersionsAuswahlServer(null);
          setTarifdatenKatalogServer(null);
          setQuellenKlassifikationServer(null);
          setTarifdatenReferenzServer(null);
          setRegelregisterStatusServer(null);
          setParameterZustaendeServer(null);
          setAktivierungsStatusServer(null);
          setGruppenBereitschaftServer(null);
          setAuslaufHinweiseServer(null);
          setMeldung({
            ton: "danger",
            quelle: "laden",
            text: "Gespeicherte Branchenregelwerke konnten nicht geladen werden. Bitte Verbindung prüfen und erneut versuchen.",
          });
        }
      });
    return () => { abgebrochen = true; };
  }, [
    fetcher,
    hatSitz,
    sitzMandantId,
    sitzPersonId,
    rolle,
    sitzZugangRolle,
    sitzDemoFlag,
    rolleDarfLesen,
    hatInitialRegelwerke,
    effektiverStichtag,
  ]);

  const validierung = useMemo(() => validiereBranchenregelwerk(regelwerk), [regelwerk]);
  const konflikte = useMemo(
    () => erkenneRegelwerkKonflikte(regelwerk, sitz && sitz.mandant ? sitz.mandant : null, { stichtag: effektiverStichtag }),
    [regelwerk, sitz, effektiverStichtag],
  );
  const konfliktErklaerung = useMemo(
    () => erklaereRegelwerkKonflikte(regelwerk, sitz && sitz.mandant ? sitz.mandant : null, { stichtag: effektiverStichtag }),
    [regelwerk, sitz, effektiverStichtag],
  );
  const geltungStatus = useMemo(
    () => regelwerkGeltungAmStichtag(regelwerk, effektiverStichtag),
    [regelwerk, effektiverStichtag],
  );
  const versionsKette = useMemo(
    () => versionsKetteServer || (gespeicherte.length > 0 ? pruefeVersionsKette(gespeicherte, { stichtag: effektiverStichtag }) : null),
    [versionsKetteServer, gespeicherte, effektiverStichtag],
  );
  const versionsAuswahl = useMemo(
    () => versionsAuswahlServer || (gespeicherte.length > 0 ? waehleRegelwerkFuerStichtag(gespeicherte, effektiverStichtag) : null),
    [versionsAuswahlServer, gespeicherte, effektiverStichtag],
  );
  const integritaetsWarnungen = useMemo(
    () => [...new Set([...serverIntegritaetsWarnungen, ...pruefeGespeicherteIntegritaet(gespeicherte)])],
    [serverIntegritaetsWarnungen, gespeicherte],
  );
  const hatUngueltigeRoheingabe = Object.keys(roheingaben).length > 0;
  const offene = useMemo(() => offenePflegefelderZaehlen(regelwerk), [regelwerk]);
  const istGrundgeruest = useMemo(() => istRegelwerkGrundgeruest(regelwerk), [regelwerk]);
  const serverRegelregisterNotAus = regelregisterStatusServer
    ? (regelregisterStatusServer.notAus === true || regelregisterStatusServer.notAusRegelregister === true)
    : undefined;
  const serverRegelregisterWirksam = regelregisterStatusServer
    ? (serverRegelregisterNotAus ? false : regelregisterStatusServer.wirksam === true)
    : undefined;
  const wirkung = useMemo(
    () => regelwerkWirkungStatus(regelwerk, {
      regelregisterWirksam: serverRegelregisterWirksam,
      notAus: serverRegelregisterNotAus,
      stichtag: effektiverStichtag,
    }),
    [regelwerk, serverRegelregisterWirksam, serverRegelregisterNotAus, effektiverStichtag],
  );
  const freigabeBereitschaft = useMemo(
    () => regelwerkFreigabeBereitschaft(regelwerk, {
      regelregisterWirksam: serverRegelregisterWirksam,
      notAus: serverRegelregisterNotAus,
      stichtag: effektiverStichtag,
    }),
    [regelwerk, serverRegelregisterWirksam, serverRegelregisterNotAus, effektiverStichtag],
  );
  const istGeaendert = useMemo(() => {
    if (Object.keys(roheingaben).length > 0) return true;
    try {
      return berechneRegelwerkPruefsumme(regelwerk) !== berechneRegelwerkPruefsumme(basisRegelwerk);
    } catch {
      return true;
    }
  }, [regelwerk, basisRegelwerk, roheingaben]);
  const nameFehler = useMemo(() => {
    const n = String(regelwerk?.name || "").trim();
    if (!n) return "Bitte eine Bezeichnung eingeben.";
    if (n.length > 120) return "Die Bezeichnung darf höchstens 120 Zeichen lang sein.";
    if (enthaeltPersonenmerkmal(n)) return "Die Bezeichnung darf kein Personenmerkmal (Gesundheit, Leistung, Fehlzeit, Verhalten) nennen.";
    return "";
  }, [regelwerk?.name]);
  const idFehler = useMemo(() => {
    const id = String(regelwerk?.id || "").trim();
    if (!ID_RE.test(id)) return "Kennung muss 2–63 Zeichen (a–z, 0–9, Punkt, Minus, Unterstrich) enthalten.";
    return "";
  }, [regelwerk?.id]);

  const setzeZustand = (neu, text = null, ton = "accent", optionen = {}) => {
    const klon = kloneRegelwerk(neu);
    const { basisBehalten = false, exportSumme: neueSumme = "", serverDiagnose = null } = optionen;
    const { ausGespeichert = false } = optionen;
    setRegelwerk(klon);
    if (!basisBehalten) {
      setBasisRegelwerk(klon);
      setBasisAusGespeichert(Boolean(ausGespeichert));
    }
    setRoheingaben({});
    setExportJson("");
    setExportSumme(neueSumme);
    setBestaetigung(null);
    setServerPruefErgebnis(serverDiagnose);
    const istAmb = Array.isArray(klon?.branchen) && klon.branchen.includes("ambulante_pflege");
    if (Array.isArray(klon?.branchen) && klon.branchen.length === 1 && AKTIVE_Z5_BRANCHENPAKETE.includes(klon.branchen[0])) {
      setPaketAuswahl(klon.branchen[0]);
    }
    setPebemEingabe(leerePebemEingabe(istAmb ? "ambulant" : (klon?.pflegePersonalbemessungS113c?.versorgungsform || "")));
    if (text) setMeldung({ ton, text });
  };

  const leereServerDiagnose = () => {
    setServerPruefErgebnis((prev) => (prev === null ? prev : null));
  };

  const aktualisiereRegelwerk = (updater) => {
    leereServerDiagnose();
    setRegelwerk(updater);
  };

  const speichernAnfragen = () => {
    if (laeuft || !darfSchreiben || !validierung.ok || hatUngueltigeRoheingabe) return;
    const zielId = String(regelwerk?.id || "").trim();
    const kollision = gespeicherteRef.current.find((e) => e && e.id === zielId);
    const fremdeIdKollision = Boolean(kollision && (!basisAusGespeichert || String(basisRegelwerk?.id || "").trim() !== zielId));
    if (fremdeIdKollision) {
      setBestaetigung({
        label: `Ein anderes gespeichertes Regelwerk mit der Kennung „${zielId}“ („${kollision.name || zielId}“) existiert bereits und wird durch das Speichern überschrieben. Möchten Sie es wirklich überschreiben?`,
        aktionLabel: "Ja, überschreiben und speichern",
        ausfuehren: () => serverAktion("speichern", { regelwerk, stichtag: effektiverStichtag }),
      });
      return;
    }
    serverAktion("speichern", { regelwerk, stichtag: effektiverStichtag });
  };

  const mitVerwerfenSchutz = (label, ausfuehren, aktionLabel = "Ja, verwerfen") => {
    if (!istGeaendert) {
      ausfuehren();
      return;
    }
    setBestaetigung({ label, ausfuehren, aktionLabel });
  };

  const nachfolgefassungAnlegen = () => {
    const starten = () => {
      const neu = erstelleNachfolgefassung(regelwerk, gespeicherte, effektiverStichtag);
      if (!neu) return;
      setzeZustand(
        neu,
        `Nachfolgefassung „${neu.id}“ (${neu.gueltigAb} bis ${neu.gueltigBis}) als vorläufiger Entwurf angelegt — bitte prüfen und speichern.`,
        "accent",
        { basisBehalten: true },
      );
    };
    mitVerwerfenSchutz(
      "Ungespeicherte Änderungen verwerfen und eine neue Nachfolgefassung auf Basis der aktuellen Werte anlegen?",
      starten,
    );
  };

  const loeschenAnfragen = (zielId, zielName) => {
    if (!darfSchreiben || istDemo || !zielId) return;
    setBestaetigung({
      label: `Gespeichertes Regelwerk „${zielName || zielId}“ (${zielId}) endgültig aus dem Betrieb löschen?`,
      aktionLabel: "Ja, löschen",
      ausfuehren: () => serverAktion("loeschen", { id: zielId, stichtag: effektiverStichtag }),
    });
  };

  const waehleVorlage = (id) => {
    const neu = vorlageKlonen(id);
    if (!neu) return;
    mitVerwerfenSchutz(
      `Ungespeicherte Änderungen verwerfen und Vorlage „${neu.name}“ laden?`,
      () => setzeZustand(neu, `Vorlage „${neu.name}“ geladen. Nicht belegte Tarifwerte bleiben bewusst leer („noch zu pflegen“).`),
    );
  };

  const ladeBranchenpaket = (paketId) => {
    const neu = vorlageFuerBranchenpaket(paketId);
    if (!neu) return;
    mitVerwerfenSchutz(
      `Ungespeicherte Änderungen verwerfen und Grundgerüst für „${effektivePaketProfile[paketId]?.label || paketId}“ laden?`,
      () => setzeZustand(neu, `Grundgerüst „${neu.name}“ geladen. Nicht belegte Tarifwerte bleiben bewusst leer („noch zu pflegen“).`),
    );
  };

  const aenderungenVerwerfenAnfragen = () => {
    if (!istGeaendert) return;
    setBestaetigung({
      label: "Alle ungespeicherten Änderungen verwerfen und den letzten Stand wiederherstellen?",
      ausfuehren: () => setzeZustand(basisRegelwerk, "Ungespeicherte Änderungen verworfen.", "ok", { basisBehalten: true }),
    });
  };

  const aufGrundgeruestZuruecksetzen = () => {
    const paketId = Array.isArray(regelwerk.branchen) && regelwerk.branchen.length === 1
      ? regelwerk.branchen[0]
      : null;
    const ziel = (paketId && regelwerk.id === `paket-${paketId.replace(/_/g, "-")}` && vorlageFuerBranchenpaket(paketId))
      || vorlageKlonen(regelwerk.id)
      || (regelwerk.familie === "avr-diakonie"
        ? vorlageKlonen("avr-diakonie-rahmen")
        : regelwerk.familie === "gesetzlich"
          ? neutralesArbzgRegelwerk(mandantBranche)
          : vorlageKlonen("bdsw-wach-sicherheit"));
    if (!ziel) return;
    mitVerwerfenSchutz(
      `Regelwerk auf das leere Grundgerüst „${ziel.name}“ zurücksetzen? Alle eingetragenen Werte gehen dabei verloren.`,
      () => setzeZustand(ziel, `Auf Grundgerüst „${ziel.name}“ zurückgesetzt. Alle Tarifwerte stehen wieder auf „noch zu pflegen“.`, "ok"),
    );
  };

  const sichtbareVorlagen = useMemo(
    () => vorlagen.filter((v) => {
      if (v.familie === "bdsw") return istSicherheitsMandant;
      if (v.familie === "avr-diakonie") return istPflegeMandant;
      return true;
    }),
    [vorlagen, istSicherheitsMandant, istPflegeMandant],
  );
  const sichtbarePakete = useMemo(
    () => AKTIVE_Z5_BRANCHENPAKETE.filter((pid) => {
      const fam = (effektivePaketProfile[pid] || {}).familie;
      if (fam === "bdsw") return istSicherheitsMandant;
      if (fam === "avr-diakonie") return istPflegeMandant;
      return true;
    }),
    [effektivePaketProfile, istSicherheitsMandant, istPflegeMandant],
  );
  const tabTaste = (e, idx) => {
    if (!sichtbareVorlagen.length) return;
    let ziel = null;
    if (e.key === "ArrowRight") ziel = (idx + 1) % sichtbareVorlagen.length;
    else if (e.key === "ArrowLeft") ziel = (idx - 1 + sichtbareVorlagen.length) % sichtbareVorlagen.length;
    else if (e.key === "Home") ziel = 0;
    else if (e.key === "End") ziel = sichtbareVorlagen.length - 1;
    if (ziel === null) return;
    e.preventDefault();
    const zielVorlage = sichtbareVorlagen[ziel];
    if (zielVorlage) waehleVorlage(zielVorlage.id);
    if (!istGeaendert) {
      const tabs = e.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
      if (tabs && tabs[ziel] && typeof tabs[ziel].focus === "function") {
        tabs[ziel].focus();
      }
    }
  };

  const aktualisiereGeltung = (schluessel, wert) => {
    aktualisiereRegelwerk((prev) => ({
      ...prev,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      geltung: { ...prev.geltung, [schluessel]: wert === "" ? null : wert },
    }));
  };

  const merkeRoheingabe = (key, rohWert, wert) => {
    leereServerDiagnose();
    setRoheingaben((prev) => {
      if (typeof wert === "number" && Number.isNaN(wert)) {
        return { ...prev, [key]: String(rohWert ?? "") };
      }
      if (!Object.prototype.hasOwnProperty.call(prev, key)) return prev;
      const kopie = { ...prev };
      delete kopie[key];
      return kopie;
    });
  };

  const aktualisiereGruppenFeld = (gruppe, schluessel, rohWert, fundstelle = undefined, meta = undefined) => {
    const rohKey = `${gruppe}.${schluessel}`;
    const zielFeld = regelwerk?.[gruppe]?.[schluessel];
    if (rohWert !== undefined && zielFeld) {
      const w = eingabeZuWert(rohWert, zielFeld.einheit);
      merkeRoheingabe(rohKey, rohWert, w);
    }
    aktualisiereRegelwerk((prev) => {
      const altFeld = prev[gruppe][schluessel];
      const nextFeld = { ...altFeld };
      if (rohWert !== undefined) {
        const w = eingabeZuWert(rohWert, altFeld.einheit);
        nextFeld.wert = w;
        if (gruppe === "zuschlaege") nextFeld.aktiv = w !== null && !Number.isNaN(w);
      }
      if (fundstelle !== undefined) {
        nextFeld.fundstelle = fundstelle.trim() === "" ? null : fundstelle;
      }
      if (meta && typeof meta === "object") {
        for (const [mk, mv] of Object.entries(meta)) {
          if (mk === "kumulativMitNacht") nextFeld[mk] = mv;
          else if (typeof mv === "string") nextFeld[mk] = mv.trim() === "" ? null : mv.trim();
        }
      }
      nextFeld.pruefstatus = "vorlaeufig";
      return {
        ...prev,
        pruefstatus: "vorlaeufig",
        grundgeruest: true,
        [gruppe]: { ...prev[gruppe], [schluessel]: nextFeld },
      };
    });
  };

  const aktualisiereBereitschaft = (idx, schluessel, rohWert, fundstelle = undefined, meta = undefined) => {
    const rohKey = `bd.${idx}.${schluessel}`;
    const zielFeld = regelwerk?.bereitschaftsdienstStufen?.[idx]?.[schluessel];
    if (rohWert !== undefined && zielFeld) {
      const w = eingabeZuWert(rohWert, zielFeld.einheit);
      merkeRoheingabe(rohKey, rohWert, w);
    }
    aktualisiereRegelwerk((prev) => {
      const stufen = prev.bereitschaftsdienstStufen.map((s, i) => {
        if (i !== idx) return s;
        const altFeld = s[schluessel];
        const nextFeld = { ...altFeld };
        if (rohWert !== undefined) {
          nextFeld.wert = eingabeZuWert(rohWert, altFeld.einheit);
        }
        if (fundstelle !== undefined) {
          nextFeld.fundstelle = fundstelle.trim() === "" ? null : fundstelle;
        }
        if (meta && typeof meta === "object") {
          for (const [mk, mv] of Object.entries(meta)) {
            if (typeof mv === "string") nextFeld[mk] = mv.trim() === "" ? null : mv.trim();
          }
        }
        nextFeld.pruefstatus = "vorlaeufig";
        return { ...s, [schluessel]: nextFeld };
      });
      return { ...prev, pruefstatus: "vorlaeufig", grundgeruest: true, bereitschaftsdienstStufen: stufen };
    });
  };

  const aktualisiereS34aAktiv = (rohWert, fundstelle = undefined, meta = undefined) => {
    aktualisiereRegelwerk((prev) => {
      const altFeld = prev.qualifikationS34a.pruefungAktivieren;
      const nextFeld = { ...altFeld };
      if (rohWert !== undefined) nextFeld.wert = eingabeZuWert(rohWert, "boolean");
      if (fundstelle !== undefined) nextFeld.fundstelle = fundstelle.trim() === "" ? null : fundstelle;
      if (meta && typeof meta === "object") {
        for (const [mk, mv] of Object.entries(meta)) {
          if (typeof mv === "string") nextFeld[mk] = mv.trim() === "" ? null : mv.trim();
        }
      }
      nextFeld.pruefstatus = "vorlaeufig";
      return {
        ...prev,
        pruefstatus: "vorlaeufig",
        grundgeruest: true,
        qualifikationS34a: {
          ...prev.qualifikationS34a,
          pruefungAktivieren: nextFeld,
        },
      };
    });
  };

  const aktualisiereRegion = (code, tarifgebiet) => {
    if (!darfSchreiben || laeuft) return;
    aktualisiereRegelwerk((prev) => ({
      ...prev,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      regionalStruktur: (prev.regionalStruktur || []).map((r) => (
        r.code === code
          ? { ...r, tarifgebiet: tarifgebiet.trim() === "" ? null : tarifgebiet, quelle: QUELLE_BETRIEBLICH }
          : r
      )),
    }));
  };

  const aktualisiereAnlage = (schluessel, anlagenBezug) => {
    if (!darfSchreiben || laeuft) return;
    aktualisiereRegelwerk((prev) => ({
      ...prev,
      pruefstatus: "vorlaeufig",
      grundgeruest: true,
      anlagenStruktur: (prev.anlagenStruktur || []).map((a) => (
        a.schluessel === schluessel
          ? { ...a, anlagenBezug: anlagenBezug.trim() === "" ? null : anlagenBezug, quelle: QUELLE_BETRIEBLICH }
          : a
      )),
    }));
  };

  const aktualisierePebemMeta = (schluessel, rohWert) => {
    if (!darfSchreiben || laeuft) return;
    const roh = String(rohWert ?? "");
    const sauber = roh.trim();
    const naechsterWert = sauber === "" ? null : (schluessel === "fundstelle" ? roh : sauber);
    aktualisiereRegelwerk((prev) => {
      if (!prev.pflegePersonalbemessungS113c) return prev;
      return {
        ...prev,
        pruefstatus: "vorlaeufig",
        grundgeruest: true,
        pflegePersonalbemessungS113c: {
          ...prev.pflegePersonalbemessungS113c,
          [schluessel]: naechsterWert,
          pruefstatus: "vorlaeufig",
          sperrt: false,
        },
      };
    });
  };

  const aktualisierePebemZielanteil = (rohWert) => {
    if (!darfSchreiben || laeuft) return;
    const rohKey = "pebem.fachkraftAnteilZiel";
    const w = eingabeZuWert(rohWert, "faktor");
    merkeRoheingabe(rohKey, rohWert, w);
    aktualisiereRegelwerk((prev) => {
      if (!prev.pflegePersonalbemessungS113c) return prev;
      return {
        ...prev,
        pruefstatus: "vorlaeufig",
        grundgeruest: true,
        pflegePersonalbemessungS113c: {
          ...prev.pflegePersonalbemessungS113c,
          fachkraftAnteilZiel: w,
          pruefstatus: "vorlaeufig",
          sperrt: false,
        },
      };
    });
  };

  const aktualisierePebemAnhaltswert = (pgKey, rohWert) => {
    if (!darfSchreiben || laeuft) return;
    const rohKey = `pebem.anhaltswerte.${pgKey}`;
    const w = eingabeZuWert(rohWert, "faktor");
    merkeRoheingabe(rohKey, rohWert, w);
    aktualisiereRegelwerk((prev) => {
      if (!prev.pflegePersonalbemessungS113c) return prev;
      const altAh = prev.pflegePersonalbemessungS113c.anhaltswerte && typeof prev.pflegePersonalbemessungS113c.anhaltswerte === "object"
        ? { ...prev.pflegePersonalbemessungS113c.anhaltswerte }
        : {};
      if (w === null) {
        delete altAh[pgKey];
      } else {
        altAh[pgKey] = w;
      }
      const nextAh = Object.keys(altAh).length > 0 ? altAh : null;
      return {
        ...prev,
        pruefstatus: "vorlaeufig",
        grundgeruest: true,
        pflegePersonalbemessungS113c: {
          ...prev.pflegePersonalbemessungS113c,
          anhaltswerte: nextAh,
          pruefstatus: "vorlaeufig",
          sperrt: false,
        },
      };
    });
  };

  const serverAktion = async (aktion, extra = {}) => {
    if (istDemo || !darfSchreiben) {
      setMeldung({ ton: "warn", text: "Im Nur-Lesen- oder Demobetrieb sind Änderungen gesperrt." });
      return { ok: false, daten: null };
    }
    if (!fetcher) {
      setMeldung({ ton: "warn", text: "Keine Serververbindung verfügbar." });
      return { ok: false, daten: null };
    }
    setLaeuft(true);
    setMeldung(null);
    try {
      const r = await fetcher(ENDPOINT, {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ aktion, ...extra }),
      });
      const d = await r.json().catch(() => ({}));
      const diagnose = extrahiereServerDiagnose(d, { aktion, ok: r.ok && d.ok });
      if (!r.ok || !d.ok) {
        setServerPruefErgebnis(diagnose);
        setBestaetigung(null);
        const fehlerText = d.fehler
          || d.validierung?.arbzgVerstoesse?.[0]
          || d.validierung?.fehler?.[0]
          || d.fehlerListe?.[0]
          || "Die Aktion wurde abgewiesen.";
        setMeldung({ ton: "danger", text: fehlerText });
        return { ok: false, daten: d };
      }
      if (aktion === "pruefen") {
        setServerPruefErgebnis(diagnose);
        const anzahlOffen = d.offenePflegefelder ? d.offenePflegefelder.anzahl : offene.anzahl;
        const anzahlKonflikte = Array.isArray(d.konfliktErklaerung?.konflikte) ? d.konfliktErklaerung.konflikte.length : (Array.isArray(d.konflikte) ? d.konflikte.length : 0);
        setMeldung({
          ton: anzahlKonflikte > 0 ? "warn" : "ok",
          text: `Prüfung abgeschlossen. Offene Pflegefelder: ${anzahlOffen}${anzahlKonflikte > 0 ? ` · Konflikte/Hinweise: ${anzahlKonflikte}` : ""}.`,
        });
        return { ok: true, daten: d };
      }
      if (aktion === "importieren" && extra.uebernehmen === false) {
        setServerPruefErgebnis(diagnose);
        setMeldung({ ton: "accent", text: "Importvorschau vom Server geprüft (noch nicht gespeichert) — bitte Übernahme bestätigen." });
        return { ok: true, daten: d };
      }
      if (aktion === "speichern" || aktion === "importieren") {
        if (d.eintrag) {
          setGespeicherte((prev) => {
            const idx = prev.findIndex((e) => e && e.id === d.eintrag.id);
            return idx >= 0 ? prev.map((e, i) => (i === idx ? d.eintrag : e)) : [...prev, d.eintrag];
          });
          setVersionsKetteServer(d.versionsKette && typeof d.versionsKette === "object" ? d.versionsKette : null);
          setVersionsAuswahlServer(d.versionsAuswahl && typeof d.versionsAuswahl === "object" ? d.versionsAuswahl : null);
        }
        const ueberlappungen = Array.isArray(d.ueberlappungen)
          ? d.ueberlappungen
          : (Array.isArray(d.versionsKette?.ueberlappungen) ? d.versionsKette.ueberlappungen : []);
        const basisText = aktion === "speichern"
          ? "Branchenregelwerk gespeichert (Prüfstatus: vorläufig)."
          : "Regelwerk importiert und gespeichert (Prüfstatus: vorläufig).";
        const hinweisText = ueberlappungen.length > 0
          ? `${basisText} Hinweis: ${ueberlappungen.length} Überlappung(en) in der Geltungskette erkannt.`
          : basisText;
        if (d.regelwerk) {
          setzeZustand(d.regelwerk, hinweisText, ueberlappungen.length > 0 ? "warn" : "ok", { serverDiagnose: diagnose, ausGespeichert: true });
        } else {
          setServerPruefErgebnis(diagnose);
          setBestaetigung(null);
          setMeldung({ ton: ueberlappungen.length > 0 ? "warn" : "ok", text: hinweisText });
        }
        return { ok: true, daten: d };
      }
      if (aktion === "loeschen") {
        const geloeschtId = d.geloescht || extra.id;
        setGespeicherte((prev) => prev.filter((e) => e && e.id !== geloeschtId));
        setVersionsKetteServer(d.versionsKette && typeof d.versionsKette === "object" ? d.versionsKette : null);
        setVersionsAuswahlServer(d.versionsAuswahl && typeof d.versionsAuswahl === "object" ? d.versionsAuswahl : null);
        setBestaetigung(null);
        if (regelwerk.id === geloeschtId) {
          const verbleibend = (Array.isArray(gespeicherteRef.current) ? gespeicherteRef.current : []).filter((e) => e && e.id !== geloeschtId);
          const ersatz = verbleibend[0]?.regelwerk || startRegelwerk();
          setzeZustand(ersatz, `Gespeichertes Regelwerk „${geloeschtId}“ wurde gelöscht.`, "ok", { ausGespeichert: Boolean(verbleibend[0]?.regelwerk) });
        } else {
          setMeldung({ ton: "ok", text: `Gespeichertes Regelwerk „${geloeschtId}“ wurde gelöscht.` });
        }
        return { ok: true, daten: d };
      }
      return { ok: true, daten: d };
    } catch {
      setMeldung({ ton: "danger", text: "Server derzeit nicht erreichbar." });
      return { ok: false, daten: null };
    } finally {
      setLaeuft(false);
    }
  };

  const exportieren = () => {
    const erg = exportiereBranchenregelwerk(regelwerk, { exportiertAm: new Date().toISOString() });
    if (!erg.ok) {
      setMeldung({ ton: "danger", text: erg.fehler[0] || "Export nicht möglich." });
      return;
    }
    setExportJson(erg.json);
    setExportSumme(erg.pruefsumme);
    setMeldung({ ton: "ok", text: "JSON-Export mit Prüfsumme erstellt." });
    if (typeof Blob !== "undefined" && typeof URL !== "undefined" && typeof document !== "undefined") {
      try {
        const blob = new Blob([erg.json], { type: "application/json;charset=utf-8" });
        const href = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.download = `${regelwerk.id}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(href);
      } catch {
        /* Fallback-Textfeld bleibt sichtbar */
      }
    }
  };

  const importAusText = async (rohText) => {
    if (!String(rohText ?? "").trim()) {
      setMeldung({ ton: "warn", text: "Bitte zuerst ein JSON-Exportpaket einfügen oder eine Datei wählen." });
      return;
    }
    const imp = importiereBranchenregelwerk(rohText);
    if (!imp.ok) {
      setServerPruefErgebnis(extrahiereServerDiagnose({ fehlerListe: imp.fehler, fehler: imp.fehler[0] }, { aktion: "importieren", ok: false }));
      setMeldung({ ton: "danger", text: `Import abgewiesen: ${imp.fehler[0]}` });
      return;
    }
    const ueberschreibt = gespeicherteRef.current.some((e) => e && e.id === imp.regelwerk.id);
    if (darfSchreiben && fetcher && sitz) {
      let paketObj = null;
      try { paketObj = JSON.parse(rohText); } catch { paketObj = null; }
      if (paketObj) {
        const vorschau = await serverAktion("importieren", { paket: paketObj, uebernehmen: false, stichtag: effektiverStichtag });
        if (!vorschau.ok) return;
        const vd = vorschau.daten || {};
        const zielRw = vd.regelwerk || imp.regelwerk;
        const ueberlappungen = Array.isArray(vd.ueberlappungen)
          ? vd.ueberlappungen
          : (Array.isArray(vd.versionsKette?.ueberlappungen) ? vd.versionsKette.ueberlappungen : []);
        const label = importBestaetigungsText({
          regelwerk: zielRw,
          ueberschreibt: gespeicherteRef.current.some((e) => e && e.id === zielRw.id),
          ungespeichert: istGeaendert,
          offeneAnzahl: vd.offenePflegefelder?.anzahl ?? null,
          konfliktAnzahl: Array.isArray(vd.konfliktErklaerung?.konflikte) ? vd.konfliktErklaerung.konflikte.length : (Array.isArray(vd.konflikte) ? vd.konflikte.length : 0),
          ueberlappungsAnzahl: ueberlappungen.length,
          istLokal: false,
        });
        setBestaetigung({
          label,
          aktionLabel: gespeicherteRef.current.some((e) => e && e.id === zielRw.id)
            ? "Ja, überschreiben und speichern"
            : "Ja, importieren und speichern",
          ausfuehren: () => serverAktion("importieren", { paket: paketObj, uebernehmen: true, stichtag: effektiverStichtag }),
        });
        return;
      }
    }
    const lokalLabel = importBestaetigungsText({
      regelwerk: imp.regelwerk,
      ueberschreibt,
      ungespeichert: istGeaendert,
      offeneAnzahl: imp.validierung?.offenePflegefelder?.anzahl ?? null,
      istLokal: true,
    });
    const lokalUebernehmen = () => setzeZustand(
      imp.regelwerk,
      "Import geprüft (lokale Vorschau — noch nicht gespeichert, Prüfstatus: vorläufig, Grundgerüst).",
      "warn",
      { basisBehalten: true, exportSumme: imp.pruefsumme },
    );
    if (ueberschreibt) {
      setBestaetigung({ label: lokalLabel, aktionLabel: "Ja, Vorschau übernehmen", ausfuehren: lokalUebernehmen });
      return;
    }
    mitVerwerfenSchutz(lokalLabel, lokalUebernehmen, "Ja, Vorschau übernehmen");
  };

  const dateiGewaehlt = (e) => {
    const inputEl = e.target;
    const datei = inputEl.files && inputEl.files[0];
    if (!datei) return;
    if (typeof datei.size === "number" && datei.size > MAX_IMPORT_BYTES) {
      inputEl.value = "";
      setMeldung({ ton: "danger", text: `Import abgewiesen: Datei überschreitet das Größenlimit von ${MAX_IMPORT_BYTES} Bytes.` });
      return;
    }
    if (typeof datei.text !== "function") {
      inputEl.value = "";
      setMeldung({ ton: "danger", text: "Dateilesen wird in dieser Umgebung nicht unterstützt." });
      return;
    }
    datei.text()
      .then((inhalt) => {
        setImportText(inhalt);
        return importAusText(inhalt);
      })
      .catch(() => setMeldung({ ton: "danger", text: "Datei konnte nicht gelesen werden." }))
      .finally(() => {
        inputEl.value = "";
      });
  };

  const istBdsw = regelwerk.familie === "bdsw";
  const istGesetzlich = regelwerk.familie === "gesetzlich";
  const zeigePebem = !istBdsw && !istGesetzlich && !!regelwerk.pflegePersonalbemessungS113c;
  const pebemKonfig = zeigePebem ? regelwerk.pflegePersonalbemessungS113c : null;
  const pebemKonfigOffen = Boolean(
    pebemKonfig
    && pebemKonfig.anwendbar !== false
    && !pebemKonfig.versorgungsform,
  );
  const pebemKonfigAktiv = Boolean(
    pebemKonfig
    && pebemKonfig.anwendbar !== false
    && pebemKonfig.versorgungsform === "vollstationaer",
  );
  const pebemBewohnerAktiv = Boolean(
    pebemKonfigAktiv && pebemEingabe.versorgungsform === "vollstationaer",
  );
  const pebemZielWert = pebemKonfig?.fachkraftAnteilZiel;
  const pebemZielAnzeige = roheingaben["pebem.fachkraftAnteilZiel"] !== undefined
    ? roheingaben["pebem.fachkraftAnteilZiel"]
    : (typeof pebemZielWert === "number" && Number.isFinite(pebemZielWert) ? String(pebemZielWert) : "");
  const pebemZielFehler = !pebemKonfigAktiv
    ? ""
    : roheingaben["pebem.fachkraftAnteilZiel"] !== undefined
      ? "Bitte eine gültige Zahl zwischen 0 und 1 eingeben oder das Feld leer lassen."
      : (pebemZielWert !== null && pebemZielWert !== undefined
        && (typeof pebemZielWert !== "number" || !Number.isFinite(pebemZielWert) || pebemZielWert < 0 || pebemZielWert > 1))
        ? "Der Fachkraft-Zielanteil muss zwischen 0 und 1 liegen (z. B. 0,5 für 50 %)."
        : "";
  const pebemAnhaltswertFehler = (pgKey) => {
    if (!pebemKonfigAktiv) return "";
    const rohKey = `pebem.anhaltswerte.${pgKey}`;
    if (roheingaben[rohKey] !== undefined) {
      return "Bitte eine gültige nicht-negative Zahl eingeben oder das Feld leer lassen.";
    }
    const val = pebemKonfig?.anhaltswerte?.[pgKey];
    if (val !== undefined && val !== null && (typeof val !== "number" || !Number.isFinite(val) || val < 0)) {
      return "Der Anhaltswert muss eine Zahl größer oder gleich 0 sein.";
    }
    return "";
  };
  const pebemRichtwerteOffen = Boolean(
    pebemKonfig && (pebemKonfig.anhaltswerte === null || pebemKonfig.fachkraftAnteilZiel === null),
  );
  const pebemRichtwerteUngueltig = Boolean(pebemZielFehler)
    || PEBEM_PG_LABELS.some(([pgKey]) => Boolean(pebemAnhaltswertFehler(pgKey)));
  const pebemPruefung = useMemo(() => {
    if (!zeigePebem) return null;
    const pg = {};
    for (const k of ["pg1", "pg2", "pg3", "pg4", "pg5"]) {
      const w = pebemZahlAusEingabe(pebemEingabe[k]);
      if (w !== undefined) pg[k] = w;
    }
    const einheit = {
      versorgungsform: pebemEingabe.versorgungsform || null,
      fachkraefte: pebemZahlAusEingabe(pebemEingabe.fachkraefte),
      pflegekraefte: pebemZahlAusEingabe(pebemEingabe.pflegekraefte),
      assistenten: pebemZahlAusEingabe(pebemEingabe.assistenten),
      betreuung: pebemZahlAusEingabe(pebemEingabe.betreuung),
      bewohnerNachPflegegrad: Object.keys(pg).length > 0 ? pg : undefined,
    };
    return pruefePflegePersonalquoteS113c(regelwerk, {
      einheit,
      mandant: sitz && sitz.mandant ? sitz.mandant : null,
      stichtag: effektiverStichtag,
    });
  }, [zeigePebem, pebemEingabe, regelwerk, sitz, effektiverStichtag]);
  const pebemUrlFehler = pebemKonfigAktiv && pebemKonfig?.quellenUrl && !httpsUrlGueltig(pebemKonfig.quellenUrl)
    ? "Die Quellen-URL muss mit HTTPS beginnen (ohne Leerzeichen oder Zugangsdaten)."
    : "";
  const pebemGeltungFehler = pebemKonfigAktiv && pebemKonfig?.gueltigVon && pebemKonfig?.gueltigBis && pebemKonfig.gueltigBis < pebemKonfig.gueltigVon
    ? "LRV gültig bis liegt vor LRV gültig ab."
    : "";
  const zuschlagEintraege = Object.entries(regelwerk.zuschlaege || {});
  const pausenEintraege = Object.entries(regelwerk.pausenUndRuhezeit || {});
  const schichtEintraege = Object.entries(regelwerk.schichtKorridore || {});
  const ausgleichEintraege = Object.entries(regelwerk.ausgleich || {});
  const aktiverTabId = sichtbareVorlagen.some((v) => v.id === regelwerk.id) ? `${uid}-tab-${regelwerk.id}` : undefined;
  const untertitel = istSicherheitsMandant && istPflegeMandant
    ? "Branchenbezogene Regelwerke für BDSW und AVR Diakonie mit zwingenden ArbZG-Grenzen und ehrlicher Pflegekennzeichnung."
    : istSicherheitsMandant
      ? "Branchenbezogene Regelwerke für das Wach- und Sicherheitsgewerbe (BDSW) mit zwingenden ArbZG-Grenzen und ehrlicher Pflegekennzeichnung."
      : istPflegeMandant
        ? "Branchenbezogene Regelwerke für Pflege und Klinik (AVR Diakonie) mit zwingenden ArbZG-Grenzen und ehrlicher Pflegekennzeichnung."
        : "Gesetzliche ArbZG-Grenzen und betriebliche Regelwerke mit ehrlicher Pflegekennzeichnung (ohne vorgegebene Tarifwerte).";
  const aktivesPaket = sichtbarePakete.includes(paketAuswahl) ? paketAuswahl : (sichtbarePakete[0] || "");
  const aktuellesPaketProfil = effektivePaketProfile[aktivesPaket] || null;
  const aktuellGespeichertEintrag = useMemo(
    () => gespeicherte.find((e) => e && e.id === regelwerk.id) || null,
    [gespeicherte, regelwerk.id],
  );
  const aktuellGespeichert = Boolean(aktuellGespeichertEintrag);
  const kollisionEintrag = useMemo(() => {
    const zielId = String(regelwerk?.id || "").trim();
    if (!zielId) return null;
    if (basisAusGespeichert && String(basisRegelwerk?.id || "").trim() === zielId) return null;
    return gespeicherte.find((e) => e && e.id === zielId) || null;
  }, [gespeicherte, regelwerk?.id, basisRegelwerk?.id, basisAusGespeichert]);
  const hatServerPebemBundes = Boolean(pebemUebersicht && Object.prototype.hasOwnProperty.call(pebemUebersicht, "bundesanhaltswerte"));
  const pebemBundesanhaltswerte = pebemKonfigAktiv
    ? (hatServerPebemBundes
      ? pebemUebersicht.bundesanhaltswerte
      : (tarifdatenKatalogServer?.pebem?.bundesanhaltswerte ?? PEBEM_BUNDESANHALTSWERTE_S113C))
    : null;
  const pebemBundeslandCode = typeof regelwerk?.geltung?.bundesland === "string"
    ? regelwerk.geltung.bundesland.trim().toUpperCase()
    : "";
  const pebemLrvBasis = pebemKonfigAktiv && pebemBundeslandCode && Object.prototype.hasOwnProperty.call(PEBEM_BUNDESLAENDER_LRV_STATUS, pebemBundeslandCode)
    ? PEBEM_BUNDESLAENDER_LRV_STATUS[pebemBundeslandCode]
    : null;
  const pebemKundenLrvAktiv = pebemKonfigAktiv && Boolean(
    pebemPruefung?.kundenLrvEingabe
    || (pebemKonfig && (
      (pebemKonfig.anhaltswerte && typeof pebemKonfig.anhaltswerte === "object" && Object.keys(pebemKonfig.anhaltswerte).length > 0)
      || pebemKonfig.fachkraftAnteilZiel !== null
      || pebemKonfig.stand
      || (pebemKonfig.fundstelle && pebemKonfig.fundstelle !== PEBEM_STANDARD_VERSIONEN[0]?.fundstelle)
    )),
  );
  const pebemKundenLrvStand = pebemPruefung?.kundenLrvEingabe?.stand || pebemKonfig?.stand || null;
  const pebemKundenLrvFundstelle = pebemPruefung?.kundenLrvEingabe?.fundstelle
    || (pebemKonfig?.fundstelle && pebemKonfig.fundstelle !== PEBEM_STANDARD_VERSIONEN[0]?.fundstelle ? pebemKonfig.fundstelle : null);
  const pebemLrvHinweis = pebemPruefung?.landesrahmenvertrag || pebemLrvBasis;
  const pebemHinweisText = bereinigePebemHinweis(pebemUebersicht?.hinweis);
  const istZahl = (v) => typeof v === "number" && Number.isFinite(v);
  const audit25 = tarifdatenKatalogServer?.auditZusammenfassung25 && typeof tarifdatenKatalogServer.auditZusammenfassung25 === "object"
    ? tarifdatenKatalogServer.auditZusammenfassung25
    : null;
  const auditBasisDetails = audit25
    ? [
      istZahl(audit25.basisAufgeloestPrimaer) ? `${audit25.basisAufgeloestPrimaer} Primärquelle` : null,
      istZahl(audit25.basisOeffentlichVorlaeufig) ? `${audit25.basisOeffentlichVorlaeufig} vorläufig` : null,
      istZahl(audit25.basisNochNull) ? `${audit25.basisNochNull} offen` : null,
    ].filter(Boolean)
    : [];
  const auditRegelDetails = audit25
    ? [
      istZahl(audit25.regelnAufgeloestGesetzlich) ? `${audit25.regelnAufgeloestGesetzlich} gesetzlich` : null,
      istZahl(audit25.regelnTeilaufgeloest) ? `${audit25.regelnTeilaufgeloest} teilweise` : null,
      istZahl(audit25.regelnNochNull) ? `${audit25.regelnNochNull} offen` : null,
    ].filter(Boolean)
    : [];
  const auditZusammenfassungText = audit25
    ? [
      istZahl(audit25.basisGesamt)
        ? `${audit25.basisGesamt} Basiswerte${auditBasisDetails.length ? ` (${auditBasisDetails.join(", ")})` : ""}`
        : (auditBasisDetails.length ? `Basiswerte (${auditBasisDetails.join(", ")})` : null),
      istZahl(audit25.regeln25Gesamt)
        ? `${audit25.regeln25Gesamt} Regelbereiche${auditRegelDetails.length ? ` (${auditRegelDetails.join(", ")})` : ""}`
        : (auditRegelDetails.length ? `Regelbereiche (${auditRegelDetails.join(", ")})` : null),
    ].filter(Boolean).join(" · ")
    : "";
  const pebemBundesversion = (tarifdatenReferenzServer?.pebem?.bundesversion && typeof tarifdatenReferenzServer.pebem.bundesversion === "object")
    ? tarifdatenReferenzServer.pebem.bundesversion
    : (tarifdatenKatalogServer?.pebem?.bundesversion && typeof tarifdatenKatalogServer.pebem.bundesversion === "object"
      ? tarifdatenKatalogServer.pebem.bundesversion
      : null);
  const gesetzlicheBasisListe = Array.isArray(tarifdatenReferenzServer?.gesetzlicheBasis)
    ? tarifdatenReferenzServer.gesetzlicheBasis.filter((e) => e && typeof e === "object" && typeof e.id === "string")
    : [];

  const uebernimmAssistentErgebnis = (aktion, d) => {
    if (!d || typeof d !== "object") return;
    if (d.eintrag) {
      setGespeicherte((prev) => {
        const idx = prev.findIndex((e) => e && e.id === d.eintrag.id);
        return idx >= 0 ? prev.map((e, i) => (i === idx ? d.eintrag : e)) : [...prev, d.eintrag];
      });
    }
    if (d.versionsKette && typeof d.versionsKette === "object") setVersionsKetteServer(d.versionsKette);
    if (d.versionsAuswahl && typeof d.versionsAuswahl === "object") setVersionsAuswahlServer(d.versionsAuswahl);
    if (d.parameterZustaende && typeof d.parameterZustaende === "object") setParameterZustaendeServer(d.parameterZustaende);
    if (d.aktivierungsStatus && typeof d.aktivierungsStatus === "object") setAktivierungsStatusServer(d.aktivierungsStatus);
    if (d.gruppenBereitschaft && typeof d.gruppenBereitschaft === "object" && d.id) {
      setGruppenBereitschaftServer((prev) => ({ ...(prev || {}), [d.id]: d.gruppenBereitschaft }));
    }
    if (Array.isArray(d.auslaufHinweise)) setAuslaufHinweiseServer(d.auslaufHinweise);
    if (d.regelwerk) {
      const text = aktion === "aktivieren"
        ? "Ausgewählte Regelgruppen wurden geschützt aktiviert."
        : aktion === "deaktivieren"
          ? "Regelwerk deaktiviert — es gelten ausschließlich die gesetzlichen Grenzen."
          : "Parameterzustand aktualisiert.";
      setzeZustand(d.regelwerk, text, "ok", { ausGespeichert: true });
    }
  };

  if (!rolleDarfLesen) return null;

  return (
    <div data-branchenregelwerke="">
      {eingebettet ? (
        <CrystalKarte className="p0-karte">
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h2 className="p0-titel">Branchenregelwerke</h2>
              <p className="p0-unter">{untertitel}</p>
            </div>
          </div>
        </CrystalKarte>
      ) : (
        <H1 rubrik="Betrieb" sub={untertitel}>
          Branchenregelwerke
        </H1>
      )}

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Vorlage und Status</h2>
            <p className="p0-unter">
              Regionale Tarifwerte werden niemals vorgegeben oder geschätzt. Offene Felder bleiben ausdrücklich leer („noch zu pflegen“).
            </p>
          </div>
          <div className="p0-auto-pills">
            <Pill size="sm" tone={statusTon(offene.anzahl > 0, !validierung.ok)}>
              {!validierung.ok ? `${validierung.fehler.length} Fehler` : offene.anzahl > 0 ? `${offene.anzahl} noch zu pflegen` : "vollständig"}
            </Pill>
            {istGrundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
            <Pill size="sm" tone={wirkung.darfProduktivAktivieren ? "ok" : "warn"}>
              {wirkung.notAusAktiv
                ? "Not-Aus · nur ArbZG-Grenzen aktiv"
                : wirkung.regelregisterWirksam && !istGrundgeruest
                  ? "eingeschränkt aktiv"
                  : "nur ArbZG-Grenzen aktiv"}
            </Pill>
            <Pill size="sm" tone={regelwerk.pruefstatus === "geprueft" && !istGrundgeruest ? "ok" : "warn"}>
              {regelwerk.pruefstatus === "geprueft" && !istGrundgeruest ? "geprüft" : "vorläufig"}
            </Pill>
            {geltungStatus.status === "abgelaufen" && <Pill size="sm" tone="danger">abgelaufen</Pill>}
            {geltungStatus.status === "noch_nicht_gueltig" && <Pill size="sm" tone="warn">noch nicht gültig</Pill>}
            {istDemo && <Pill size="sm" tone="accent">Demo · schreibgeschützt</Pill>}
            <Pill size="sm" tone="accent">Stichtag: {fDatum(effektiverStichtag)}</Pill>
            {istGeaendert && <Pill size="sm" tone="accent">ungespeicherte Änderungen</Pill>}
          </div>
        </div>

        {istDemo && (
          <div role="note" className="p0-auto-bestaetigung">
            <b>Vorführbetrieb (schreibgeschützt)</b>
            <p className="p0-hinweis">
              Im Demo-Modus können Branchenregelwerke eingesehen und lokal verglichen, aber nicht gespeichert oder aktiviert werden.
            </p>
          </div>
        )}

        {(istGrundgeruest || offene.anzahl > 0 || !wirkung.regelregisterWirksam) && (
          <div role="note" className="p0-auto-bestaetigung">
            <b>
              {wirkung.notAusAktiv
                ? "Hinweis: Not-Aus aktiv — nicht produktiv wirksam"
                : "Hinweis: Ungeprüftes Grundgerüst — nicht produktiv wirksam"}
            </b>
            <p className="p0-hinweis">
              {offene.anzahl > 0
                ? `${offene.anzahl} Feld(er) sind noch leer („noch zu pflegen“). `
                : ""}
              {wirkung.grund}
            </p>
            {freigabeBereitschaft.blockierer.length > 0 && (
              <details className="p0-details">
                <summary>Aktivierungsvoraussetzungen ({freigabeBereitschaft.blockierer.length} offen)</summary>
                <ul className="p0-liste">
                  {freigabeBereitschaft.blockierer.map((b, i) => (
                    <li key={i} className="p0-zeile">{b}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {sichtbareVorlagen.length > 0 && (
          <div className="p0-aktionen" role="tablist" aria-label="Branchenvorlage wählen">
            {sichtbareVorlagen.map((v, idx) => {
              const ausgewaehlt = regelwerk.id === v.id;
              const hatAuswahl = sichtbareVorlagen.some((x) => x.id === regelwerk.id);
              return (
                <Btn
                  key={v.id}
                  id={`${uid}-tab-${v.id}`}
                  role="tab"
                  aria-selected={ausgewaehlt}
                  aria-controls={panelId}
                  tabIndex={ausgewaehlt || (!hatAuswahl && idx === 0) ? 0 : -1}
                  kind={ausgewaehlt ? "primary" : "plain"}
                  disabled={laeuft}
                  onKeyDown={(e) => tabTaste(e, idx)}
                  onClick={() => waehleVorlage(v.id)}
                >
                  {v.name}
                </Btn>
              );
            })}
          </div>
        )}

        <CrystalEinlass className="p0-einlass">
          <div className="p0-raster">
            <Field
              label="Branchenpaket (Grundgerüst)"
              hint={aktuellesPaketProfil ? aktuellesPaketProfil.hinweis : "Wählen Sie ein Branchenpaket, um ein ehrliches Grundgerüst ohne erfundene Tarifwerte zu laden."}
            >
              <Sel
                value={sichtbarePakete.includes(paketAuswahl) ? paketAuswahl : (sichtbarePakete[0] || "")}
                disabled={laeuft}
                onChange={(e) => setPaketAuswahl(e.target.value)}
              >
                {sichtbarePakete.map((pid) => {
                  const p = effektivePaketProfile[pid];
                  return <option key={pid} value={pid}>{p ? p.label : pid}</option>;
                })}
              </Sel>
            </Field>
            <div className="p0-aktionen">
              <Btn kind="plain" disabled={laeuft} onClick={() => ladeBranchenpaket(sichtbarePakete.includes(paketAuswahl) ? paketAuswahl : sichtbarePakete[0])}>
                Paket-Grundgerüst laden
              </Btn>
            </div>
          </div>
        </CrystalEinlass>

        {gespeicherte.length > 0 && (
          <div className="p0-einlass">
            <p className="p0-feldtag">Gespeicherte Regelwerke im Betrieb ({gespeicherte.length}/{MAX_REGELWERKE_JE_MANDANT})</p>
            <div className="p0-aktionen">
              {gespeicherte.map((e) => (
                <Btn
                  key={e.id}
                  size="sm"
                  kind={regelwerk.id === e.id ? "primary" : "plain"}
                  disabled={laeuft}
                  onClick={() => e.regelwerk && mitVerwerfenSchutz(
                    `Ungespeicherte Änderungen verwerfen und „${e.name}“ öffnen?`,
                    () => setzeZustand(e.regelwerk, `Gespeichertes Regelwerk „${e.name}“ geladen.`, "accent", { ausGespeichert: true }),
                  )}
                >
                  {e.name}
                </Btn>
              ))}
            </div>
            {aktuellGespeichertEintrag && (aktuellGespeichertEintrag.gespeichertAm || aktuellGespeichertEintrag.geaendertDurchRolle) && (
              <p className="p0-hinweis">
                {`Zuletzt gespeichert: ${aktuellGespeichertEintrag.gespeichertAm || "unbekannt"}`}
                {aktuellGespeichertEintrag.geaendertDurchRolle ? ` · Rolle: ${aktuellGespeichertEintrag.geaendertDurchRolle}` : ""}
                {!istBetriebsrat && aktuellGespeichertEintrag.geaendertDurchId ? ` · Autor-ID: ${aktuellGespeichertEintrag.geaendertDurchId}` : ""}
              </p>
            )}
          </div>
        )}

        {(versionsAuswahl || versionsKette) && (
          <CrystalEinlass className="p0-einlass">
            <div className="p0-auto-pills">
              <p className="p0-feldtag">Geltungskette am Stichtag {fDatum(effektiverStichtag)}</p>
              {versionsAuswahl && (
                <Pill
                  size="sm"
                  tone={!versionsAuswahl.ok || versionsAuswahl.code === "UEBERLAPPUNG" ? "danger" : versionsAuswahl.code === "AKTIV" ? "ok" : "warn"}
                >
                  {AUSWAHL_STATUS_LABEL[versionsAuswahl.code] || versionsAuswahl.code}
                </Pill>
              )}
              {versionsKette && versionsKette.nahtlos && <Pill size="sm" tone="ok">nahtlos</Pill>}
              {versionsKette && versionsKette.luecken.length > 0 && (
                <Pill size="sm" tone="warn">{versionsKette.luecken.length} Geltungslücke(n)</Pill>
              )}
              {versionsKette && versionsKette.ueberlappungen.length > 0 && (
                <Pill size="sm" tone="danger">{versionsKette.ueberlappungen.length} Überlappung(en)</Pill>
              )}
            </div>
            {versionsAuswahl && <p className="p0-hinweis">{versionsAuswahl.hinweis}</p>}
            {versionsAuswahl && (versionsAuswahl.vorherigeFassung || versionsAuswahl.naechsteFassung) && (
              <p className="p0-hinweis">
                {versionsAuswahl.vorherigeFassung ? `Vorherige Fassung: ${versionsAuswahl.vorherigeFassung.name || versionsAuswahl.vorherigeFassung.id} (${versionsAuswahl.vorherigeFassung.gueltigAb || "offen"} bis ${versionsAuswahl.vorherigeFassung.gueltigBis || "offen"}). ` : ""}
                {versionsAuswahl.naechsteFassung ? `Nächste Fassung: ${versionsAuswahl.naechsteFassung.name || versionsAuswahl.naechsteFassung.id} (${versionsAuswahl.naechsteFassung.gueltigAb || "offen"} bis ${versionsAuswahl.naechsteFassung.gueltigBis || "offen"}).` : ""}
              </p>
            )}
            {versionsKette && versionsKette.ueberlappungen.length > 0 && (
              <ul role="alert" className="p0-liste">
                {versionsKette.ueberlappungen.map((u, i) => (
                  <li key={i} className="p0-zeile" data-prio="kritisch">{u.text}</li>
                ))}
              </ul>
            )}
            {versionsKette && versionsKette.luecken.length > 0 && (
              <ul role="status" className="p0-liste">
                {versionsKette.luecken.map((l, i) => (
                  <li key={i} className="p0-zeile" data-prio="hoch">{l.text}</li>
                ))}
              </ul>
            )}
          </CrystalEinlass>
        )}

        {(tarifdatenKatalogServer || quellenKlassifikationServer || tarifdatenReferenzServer || regelregisterStatusServer) && (
          <CrystalEinlass className="p0-einlass">
            {tarifdatenKatalogServer && (
              <>
                <div className="p0-auto-pills">
                  <p className="p0-feldtag">Tarifdaten-Referenzregister (nur lesend)</p>
                  <Pill size="sm" tone="warn">
                    {tarifdatenKatalogServer.pruefstatus === "vorlaeufig" ? "vorläufig" : String(tarifdatenKatalogServer.pruefstatus || "vorläufig")}
                  </Pill>
                  {tarifdatenKatalogServer.sperrt === false && <Pill size="sm" tone="ok">nicht sperrend</Pill>}
                </div>
                <p className="p0-hinweis">
                  {`Erfasste Branchenpakete: ${tarifdatenKatalogServer.pakete && typeof tarifdatenKatalogServer.pakete === "object" ? Object.keys(tarifdatenKatalogServer.pakete).length : 0}`}
                  {istSicherheitsMandant && tarifdatenKatalogServer.bdsw && istZahl(tarifdatenKatalogServer.bdsw.laenderGesamt)
                    ? ` · Sicherheitsgewerbe-Länderregister: ${tarifdatenKatalogServer.bdsw.laenderGesamt} Länder`
                    : ""}
                  {istSicherheitsMandant && tarifdatenKatalogServer.bdsw && istZahl(tarifdatenKatalogServer.bdsw.verifizierteLaenderGesamt)
                    ? ` (${tarifdatenKatalogServer.bdsw.verifizierteLaenderGesamt} mit verifizierten Quellen)`
                    : ""}
                  {istSicherheitsMandant && tarifdatenKatalogServer.bdsw && istZahl(tarifdatenKatalogServer.bdsw.offeneEintraegeGesamt)
                    ? ` (${tarifdatenKatalogServer.bdsw.offeneEintraegeGesamt} offen)`
                    : ""}
                  {istPflegeMandant && tarifdatenKatalogServer.avr && istZahl(tarifdatenKatalogServer.avr.regionenGesamt)
                    ? ` · AVR-Regionenregister: ${tarifdatenKatalogServer.avr.regionenGesamt} Regionen`
                    : ""}
                  {istPflegeMandant && tarifdatenKatalogServer.avr && istZahl(tarifdatenKatalogServer.avr.anlagenGesamt)
                    ? ` (${tarifdatenKatalogServer.avr.anlagenGesamt} Anlagen im Katalog)`
                    : ""}
                  {". Referenzdaten sind schreibgeschützt und ersetzen keine betriebliche Tarifprüfung."}
                </p>
              </>
            )}
            {auditZusammenfassungText && (
              <p className="p0-hinweis">{`Quellenabdeckung (nur lesend): ${auditZusammenfassungText}.`}</p>
            )}
            {quellenKlassifikationServer
              && istZahl(quellenKlassifikationServer.eindeutigeUrsachen?.gesamt)
              && istZahl(quellenKlassifikationServer.globalBlockierendAnzahl) && (
              <p className="p0-hinweis">
                {`Tarifquellen-Klassifikation (T1–T10, keine Tarif- oder Lohnsätze; nur lesend): ${quellenKlassifikationServer.eindeutigeUrsachen.gesamt} eindeutige Quellenursachen, ${quellenKlassifikationServer.globalBlockierendAnzahl} global blockierend.`}
              </p>
            )}
            {istPflegeMandant && pebemBundesversion && typeof pebemBundesversion.version === "string" && pebemBundesversion.version.trim() && (
              <p className="p0-hinweis">
                {`Bundeseinstufung Pflegepersonalbemessung: ${pebemBundesversion.version}`}
                {typeof pebemBundesversion.gueltigVon === "string" && TAG_RE.test(pebemBundesversion.gueltigVon)
                  ? ` · gültig ab ${fDatum(pebemBundesversion.gueltigVon)}`
                  : ""}
                {typeof pebemBundesversion.gueltigBis === "string" && TAG_RE.test(pebemBundesversion.gueltigBis)
                  ? ` bis ${fDatum(pebemBundesversion.gueltigBis)}`
                  : ""}
                {pebemBundesversion.pruefstatus === "vorlaeufig" ? " (vorläufig, nur lesend)" : ""}
              </p>
            )}
            {regelregisterStatusServer && (
              <>
                <div className="p0-auto-pills">
                  <p className="p0-feldtag">Regelregister-Status (nur lesend)</p>
                  <Pill size="sm" tone={serverRegelregisterNotAus ? "danger" : (serverRegelregisterWirksam ? "ok" : "warn")}>
                    {serverRegelregisterNotAus ? "Not-Aus aktiv (gesperrt)" : (serverRegelregisterWirksam ? "aktiv" : "gesperrt")}
                  </Pill>
                  {typeof regelregisterStatusServer.paritaetOk === "boolean" && (
                    serverRegelregisterWirksam && !serverRegelregisterNotAus && regelregisterStatusServer.standardSpiegel === false && !regelregisterStatusServer.paritaetOk
                      ? <Pill size="sm" tone="accent">dynamisch freigegeben (Standard: aus)</Pill>
                      : (
                        <Pill size="sm" tone={regelregisterStatusServer.paritaetOk ? "ok" : "danger"}>
                          {regelregisterStatusServer.paritaetOk ? "Abgleich synchron" : "Abgleich weicht ab"}
                        </Pill>
                      )
                  )}
                  {!serverRegelregisterNotAus
                    && (regelregisterStatusServer.freigabeSperre === "compile_time_lock"
                      || regelregisterStatusServer.freigabeSperre === "betreiber_freigabe"
                      || regelregisterStatusServer.freigabeSperre === "notaus") && (
                      <Pill size="sm" tone="warn">Freigabesperre aktiv</Pill>
                  )}
                </div>
                <p className="p0-hinweis">
                  {serverRegelregisterNotAus
                    ? "Der Not-Aus für zentrale Freigaben ist aktiv: Das Regelregister wirkt derzeit nicht; es gelten ausschließlich gesetzliche ArbZG-Grenzen."
                    : serverRegelregisterWirksam
                      ? "Die zentrale Freigabe ist dynamisch aktiv. Unvollständige Grundgerüste und Felder ohne Fundstelle bleiben weiterhin unwirksam; ein Not-Aus sperrt jederzeit sofort."
                      : "Die Freigabe wird zentral zur Laufzeit gesteuert und ist standardmäßig geschlossen (ausfallgeschützt). Ohne aktive Freigabe gelten ausschließlich gesetzliche ArbZG-Grenzen; ein Not-Aus sperrt jederzeit sofort."}
                </p>
              </>
            )}
            {gesetzlicheBasisListe.length > 0 && (
              <>
                <p className="p0-feldtag">
                  {`Gesetzliche Basisreferenzen${typeof tarifdatenReferenzServer?.paketId === "string" ? ` (${effektivePaketProfile[tarifdatenReferenzServer.paketId]?.label || tarifdatenReferenzServer.paketId})` : ""} — ${gesetzlicheBasisListe.length} Einträge (nur lesend)`}
                </p>
                <ul className="p0-liste">
                  {gesetzlicheBasisListe.map((e) => (
                    <li key={e.id} className="p0-zeile">
                      <div className="p0-reife-text">
                        <div className="p0-auto-pills">
                          <span>{typeof e.quelle === "string" && e.quelle.trim() ? e.quelle : e.id}</span>
                          <Pill size="sm" tone={e.pruefstatus === "geprueft" ? "ok" : "warn"}>
                            {e.pruefstatus === "geprueft" ? "geprüft" : "vorläufig"}
                          </Pill>
                        </div>
                        <small>
                          {e.id}
                          {typeof e.fundstelle === "string" && e.fundstelle.trim() ? ` · ${e.fundstelle}` : ""}
                          {typeof e.gueltigAb === "string" && TAG_RE.test(e.gueltigAb) ? ` · ab ${fDatum(e.gueltigAb)}` : ""}
                          {typeof e.gueltigBis === "string" && TAG_RE.test(e.gueltigBis) ? ` bis ${fDatum(e.gueltigBis)}` : ""}
                        </small>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CrystalEinlass>
        )}

        <CrystalEinlass className="p0-einlass">
          <p className="p0-feldtag">Gesetzliche ArbZG-Unter- und Obergrenzen (unveränderlich)</p>
          <p className="p0-hinweis">
            Ruhezeit mind. {effektiveArbzgGrenzen.ruhezeitMinStunden} Std. (§ 5) · Werktag max. {effektiveArbzgGrenzen.maxWerktagOhneAusgleichStunden} Std. ohne / {effektiveArbzgGrenzen.maxWerktagMitAusgleichStunden} Std. mit Ausgleich innerhalb von {effektiveArbzgGrenzen.ausgleichWochenMax} Wochen (§ 3) · Pause ab 6 Std. {effektiveArbzgGrenzen.pauseAb6hMinMinuten} Min. / ab 9 Std. {effektiveArbzgGrenzen.pauseAb9hMinMinuten} Min. (§ 4) · Ersatzruhetag Sonntag {effektiveArbzgGrenzen.ersatzruhetagSonntagTage} Tage, Feiertag {effektiveArbzgGrenzen.ersatzruhetagFeiertagWochen} Wochen, mind. {effektiveArbzgGrenzen.mindestSonntageFreiImJahr} freie Sonntage/Jahr (§ 11).
          </p>
        </CrystalEinlass>

        <div className="p0-kennzahlen">
          <div className="p0-wert">
            <small>Noch zu pflegende Felder</small>
            <b>{offene.anzahl}</b>
          </div>
          <div className="p0-wert">
            <small>Validierungsfehler / Konflikte</small>
            <b>{validierung.fehler.length + konflikte.length}</b>
          </div>
        </div>

        {!darfSchreiben && (
          <p className="p0-zeile-rechtehinweis">
            {istBetriebsrat
              ? "Nur-Lesen-Ansicht (Betriebsrat, ohne personenbezogene Daten): Regelwerke, gesetzliche Grenzen und Konflikterklärungen sind personenfrei einsehbar; Speichern, Importieren und Freigeben sind der Leitung vorbehalten."
              : "Nur-Lesen-Ansicht: Speichern, Importieren und Freigeben sind ausschließlich der Leitung vorbehalten."}
          </p>
        )}

        {meldung && (
          <div
            role={meldung.ton === "danger" ? "alert" : "status"}
            aria-live={meldung.ton === "danger" ? "assertive" : "polite"}
            className="p0-auto-bestaetigung"
          >
            {meldung.text}
          </div>
        )}

        {!validierung.ok && (
          <div role="alert" className="p0-auto-bestaetigung">
            <b>Validierungsfehler ({validierung.fehler.length})</b>
            <ul className="p0-liste">
              {validierung.fehler.map((f, i) => (
                <li key={i} className="p0-zeile" data-prio="kritisch">{f}</li>
              ))}
            </ul>
          </div>
        )}

        {konfliktErklaerung.konflikte.length > 0 && (
          <div role="status" aria-live="polite" className="p0-einlass">
            <p className="p0-feldtag">Hinweise und Konflikte ({konfliktErklaerung.konflikte.length})</p>
            <p className="p0-hinweis">{konfliktErklaerung.zusammenfassung}</p>
            <ul className="p0-liste">
              {konfliktErklaerung.konflikte.map((k, i) => (
                <li key={i} className="p0-zeile" data-prio={k.schwere === "fehler" ? "kritisch" : "hoch"}>
                  <div className="p0-reife-text">
                    <div className="p0-auto-pills">
                      {(k.ebenen || []).map((eb) => (
                        <Pill key={eb} size="sm" tone={eb === "gesetzlich" ? "accent" : "warn"}>
                          {EBENEN_LABEL[eb] || eb}
                        </Pill>
                      ))}
                      {k.vorrang && (
                        <Pill size="sm" tone={k.vorrang === "gesetzlich" ? "danger" : "warn"}>
                          {VORRANG_LABEL[k.vorrang] || k.vorrang}
                        </Pill>
                      )}
                    </div>
                    <div>{k.text}</div>
                    {k.erklaerung && <small>{k.erklaerung}</small>}
                    {k.rechtsgrundlage && <small>Grundlage: {k.rechtsgrundlage}</small>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {integritaetsWarnungen.length > 0 && (
          <div role="alert" className="p0-auto-bestaetigung">
            <b>Integritätswarnung (Prüfsumme)</b>
            <ul className="p0-liste">
              {integritaetsWarnungen.map((w, i) => (
                <li key={i} className="p0-zeile" data-prio="kritisch">{w}</li>
              ))}
            </ul>
          </div>
        )}

        {serverPruefErgebnis && (
          <CrystalEinlass className="p0-einlass">
            <div className="p0-auto-pills">
              <p className="p0-feldtag">Server-Diagnose</p>
              <Pill size="sm" tone={serverPruefErgebnis.ok ? "ok" : "danger"}>
                {serverPruefErgebnis.code || (serverPruefErgebnis.ok ? "geprüft" : "abgewiesen")}
              </Pill>
              {serverPruefErgebnis.offeneAnzahl !== null && (
                <Pill size="sm" tone={serverPruefErgebnis.offeneAnzahl > 0 ? "warn" : "ok"}>
                  {serverPruefErgebnis.offeneAnzahl} offene Pflegefelder
                </Pill>
              )}
              {serverPruefErgebnis.planpruefung?.status && (
                <Pill size="sm" tone={serverPruefErgebnis.planpruefung.status === "verletzt" ? "danger" : serverPruefErgebnis.planpruefung.status === "offen" ? "warn" : "ok"}>
                  Planprüfung: {serverPruefErgebnis.planpruefung.status}{serverPruefErgebnis.planpruefung.sperrt ? " (sperrt)" : ""}
                </Pill>
              )}
            </div>
            {serverPruefErgebnis.arbzgVerstoesse.length > 0 && (
              <div role="alert" className="p0-auto-bestaetigung">
                <b>ArbZG-Verstöße ({serverPruefErgebnis.arbzgVerstoesse.length})</b>
                <ul className="p0-liste">
                  {serverPruefErgebnis.arbzgVerstoesse.map((v, i) => (
                    <li key={i} className="p0-zeile" data-prio="kritisch">{v}</li>
                  ))}
                </ul>
              </div>
            )}
            {serverPruefErgebnis.validierungFehler.length > 0 && (
              <div role="alert" className="p0-auto-bestaetigung">
                <b>Validierungsfehler vom Server ({serverPruefErgebnis.validierungFehler.length})</b>
                <ul className="p0-liste">
                  {serverPruefErgebnis.validierungFehler.map((f, i) => (
                    <li key={i} className="p0-zeile" data-prio="kritisch">{f}</li>
                  ))}
                </ul>
              </div>
            )}
            {serverPruefErgebnis.fehlerListe.length > 0 && (
              <div role="alert" className="p0-auto-bestaetigung">
                <b>Import-Fehler ({serverPruefErgebnis.fehlerListe.length})</b>
                <ul className="p0-liste">
                  {serverPruefErgebnis.fehlerListe.map((f, i) => (
                    <li key={i} className="p0-zeile" data-prio="kritisch">{f}</li>
                  ))}
                </ul>
              </div>
            )}
            {serverPruefErgebnis.ueberlappungen.length > 0 && (
              <ul role="alert" className="p0-liste">
                {serverPruefErgebnis.ueberlappungen.map((u, i) => (
                  <li key={i} className="p0-zeile" data-prio="kritisch">{typeof u === "string" ? u : u.text}</li>
                ))}
              </ul>
            )}
            {serverPruefErgebnis.konfliktErklaerung && (serverPruefErgebnis.konfliktErklaerung.zusammenfassung || (Array.isArray(serverPruefErgebnis.konfliktErklaerung.konflikte) && serverPruefErgebnis.konfliktErklaerung.konflikte.length > 0)) && (
              <div>
                {serverPruefErgebnis.konfliktErklaerung.zusammenfassung && (
                  <p className="p0-hinweis">{serverPruefErgebnis.konfliktErklaerung.zusammenfassung}</p>
                )}
                {Array.isArray(serverPruefErgebnis.konfliktErklaerung.konflikte) && serverPruefErgebnis.konfliktErklaerung.konflikte.length > 0 && (
                  <ul className="p0-liste">
                    {serverPruefErgebnis.konfliktErklaerung.konflikte.map((k, i) => (
                      <li key={i} className="p0-zeile" data-prio={k.schwere === "fehler" ? "kritisch" : "hoch"}>
                        <div className="p0-reife-text">
                          <div>{k.text}</div>
                          {k.erklaerung && <small>{k.erklaerung}</small>}
                          {k.rechtsgrundlage && <small>Grundlage: {k.rechtsgrundlage}</small>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {serverPruefErgebnis.planpruefung && Array.isArray(serverPruefErgebnis.planpruefung.befunde) && serverPruefErgebnis.planpruefung.befunde.length > 0 && (
              <ul className="p0-liste">
                {serverPruefErgebnis.planpruefung.befunde.map((b, i) => (
                  <li key={i} className="p0-zeile" data-prio={b.sperrt || b.stufe === "recht" ? "kritisch" : "hoch"}>
                    <div className="p0-reife-text">
                      <div>{b.bezeichnung ? `${b.bezeichnung}: ` : ""}{b.text}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {serverPruefErgebnis.freigabeBereitschaft && (
              <div role="note" className="p0-auto-bestaetigung">
                <b>
                  {serverPruefErgebnis.aktion === "importieren"
                    ? "Aktivierungsbereitschaft (Servervorschau)"
                    : "Aktivierungsbereitschaft (Serverprüfung)"}
                </b>
                <p className="p0-hinweis">
                  {serverPruefErgebnis.freigabeBereitschaft.bereitZurAktivierung
                    ? "Alle Aktivierungsvoraussetzungen laut Server erfüllt."
                    : "Aktivierung noch nicht möglich — offene Voraussetzungen laut Server."}
                </p>
                {serverPruefErgebnis.freigabeBereitschaft.blockierer.length > 0 && (
                  <ul className="p0-liste">
                    {serverPruefErgebnis.freigabeBereitschaft.blockierer.map((b, i) => (
                      <li key={i} className="p0-zeile">{b}</li>
                    ))}
                  </ul>
                )}
                {serverPruefErgebnis.freigabeBereitschaft.felderOhneFundstelle.length > 0 && (
                  <p className="p0-hinweis">
                    Felder ohne Fundstelle/Stand: {serverPruefErgebnis.freigabeBereitschaft.felderOhneFundstelle.join(", ")}
                  </p>
                )}
              </div>
            )}
          </CrystalEinlass>
        )}

        {hatUngueltigeRoheingabe && !istBetriebsrat && (
          <p role="alert" className="p0-hinweis">
            Mindestens eine Eingabe ist keine gültige Zahl. Bitte zuerst korrigieren, bevor geprüft, gespeichert oder exportiert wird.
          </p>
        )}

        {bestaetigung && (
          <div ref={bestaetigungRef} tabIndex={-1} role="region" aria-label="Aktion bestätigen" className="p0-auto-bestaetigung">
            <p className="p0-hinweis">{bestaetigung.label}</p>
            <div className="p0-aktionen">
              <Btn kind="primary" disabled={laeuft} onClick={bestaetigung.ausfuehren}>
                {bestaetigung.aktionLabel || "Ja, verwerfen"}
              </Btn>
              <Btn kind="plain" disabled={laeuft} onClick={() => setBestaetigung(null)}>
                Abbrechen
              </Btn>
            </div>
          </div>
        )}

        <div className="p0-aktionen">
          {!istBetriebsrat && (
            <Btn kind="plain" disabled={laeuft || !darfSchreiben || hatUngueltigeRoheingabe} onClick={() => serverAktion("pruefen", { regelwerk, stichtag: effektiverStichtag })}>
              Gegen Server prüfen
            </Btn>
          )}
          {!istBetriebsrat && (
            <Btn kind="primary" disabled={laeuft || !darfSchreiben || !validierung.ok || hatUngueltigeRoheingabe} onClick={speichernAnfragen}>
              Speichern
            </Btn>
          )}
          {!istBetriebsrat && darfSchreiben && (
            <Btn kind="plain" disabled={laeuft} onClick={nachfolgefassungAnlegen}>
              Nachfolgefassung anlegen
            </Btn>
          )}
          {!istBetriebsrat && darfSchreiben && aktuellGespeichert && (
            <Btn kind="danger" disabled={laeuft} onClick={() => loeschenAnfragen(regelwerk.id, regelwerk.name)}>
              Regelwerk löschen
            </Btn>
          )}
          {!istBetriebsrat && (
            <Btn kind="plain" disabled={laeuft || !istGeaendert} onClick={aenderungenVerwerfenAnfragen}>
              Änderungen verwerfen
            </Btn>
          )}
          {!istBetriebsrat && darfSchreiben && (
            <Btn kind="plain" disabled={laeuft} onClick={aufGrundgeruestZuruecksetzen}>
              Auf Grundgerüst zurücksetzen
            </Btn>
          )}
          <Btn kind="plain" disabled={laeuft || !validierung.ok || hatUngueltigeRoheingabe} onClick={exportieren}>
            Als JSON exportieren
          </Btn>
        </div>
      </CrystalKarte>

      <BranchenTarifAssistent
        regelwerk={regelwerk}
        gespeicherte={gespeicherte}
        paketAuswahl={aktivesPaket}
        onPaketAuswahlChange={setPaketAuswahl}
        onPaketLaden={ladeBranchenpaket}
        sichtbarePakete={sichtbarePakete}
        paketProfile={effektivePaketProfile}
        tarifdatenKatalog={tarifdatenKatalogServer}
        istSicherheitsMandant={istSicherheitsMandant}
        istPflegeMandant={istPflegeMandant}
        darfSchreiben={darfSchreiben}
        istDemo={istDemo}
        istBetriebsrat={istBetriebsrat}
        stichtag={effektiverStichtag}
        parameterZustaendeServer={parameterZustaendeServer || aktuellGespeichertEintrag?.parameterMeta || null}
        aktivierungsStatusServer={aktivierungsStatusServer || (aktuellGespeichertEintrag ? { aktiv: aktuellGespeichertEintrag.betrieblichAktiviert === true, gruppen: gruppenBereitschaftServer?.[aktuellGespeichertEintrag.id] || null, auslaufHinweise: auslaufHinweiseServer || null } : null)}
        onServerErgebnis={uebernimmAssistentErgebnis}
        onFassungOeffnen={(e) => e.regelwerk && mitVerwerfenSchutz(
          `Ungespeicherte Änderungen verwerfen und „${e.name}“ öffnen?`,
          () => setzeZustand(e.regelwerk, `Gespeichertes Regelwerk „${e.name}“ geladen.`, "accent", { ausGespeichert: true }),
        )}
        onNachfolgefassung={darfSchreiben && !istDemo && !istBetriebsrat ? nachfolgefassungAnlegen : null}
        feldLabels={FELD_LABELS}
      />

      <div id={panelId} role="tabpanel" aria-labelledby={aktiverTabId}>
      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Geltungsbereich</h2>
            <p className="p0-unter">
              {istBdsw
                ? "Bundesland, Tarifgebiet und Sparte des BDSW-Regelwerks zuordnen."
                : istGesetzlich
                  ? "Bundesland, Tarifgebiet und betrieblichen Geltungsbereich zuordnen."
                  : "Träger, Regionalverband und zutreffende Bereichsanlage festlegen."}
            </p>
          </div>
        </div>
        <div className="p0-raster">
          <Field label="Bezeichnung" fehler={nameFehler || undefined}>
            <Inp
              value={regelwerk.name || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => ({ ...prev, name: e.target.value, pruefstatus: "vorlaeufig", grundgeruest: true }))}
            />
          </Field>
          <Field
            label="Kennung (ID)"
            hint={kollisionEintrag
              ? `Achtung: Kennung wird bereits von „${kollisionEintrag.name || kollisionEintrag.id}“ genutzt — Speichern erfordert eine Überschreib-Bestätigung.`
              : "Eindeutige Kennung je Fassung (z. B. paket-sicherheit-2027)."}
            fehler={idFehler || undefined}
          >
            <Inp
              aria-label="Kennung (ID)"
              value={regelwerk.id || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => ({ ...prev, id: e.target.value.trim(), pruefstatus: "vorlaeufig", grundgeruest: true }))}
            />
          </Field>
          <Field label="Fassung" hint="Optionale Stichtagsfassung (z. B. 2026-entwurf oder 2027-entwurf).">
            <Inp
              placeholder="noch zu pflegen"
              value={regelwerk.version || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => ({ ...prev, version: e.target.value.trim() === "" ? null : e.target.value, pruefstatus: "vorlaeufig", grundgeruest: true }))}
            />
          </Field>
          <Field label="Vorgänger-Kennung" hint="Optionale Kennung der abgelösten Fassung.">
            <Inp
              aria-label="Vorgänger-Kennung"
              placeholder="keine"
              value={regelwerk.vorgaengerId || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => ({ ...prev, vorgaengerId: e.target.value.trim() === "" ? null : e.target.value.trim(), pruefstatus: "vorlaeufig", grundgeruest: true }))}
            />
          </Field>
          <Field label="Vorgänger-Fassung" hint="Optionale Fassungsangabe des Vorgängers.">
            <Inp
              aria-label="Vorgänger-Fassung"
              placeholder="keine"
              value={regelwerk.vorgaengerVersion || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => ({ ...prev, vorgaengerVersion: e.target.value.trim() === "" ? null : e.target.value, pruefstatus: "vorlaeufig", grundgeruest: true }))}
            />
          </Field>
          <Field label="Gültig ab" hint="Optionaler Beginn des Geltungszeitraums (JJJJ-MM-TT).">
            <Inp
              type="date"
              aria-label="Gültig ab"
              value={regelwerkGueltigAbAnzeige(regelwerk)}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => setzeGueltigAbNormalisiert(prev, e.target.value))}
            />
          </Field>
          <Field label="Gültig bis" hint="Optionales Ende des Geltungszeitraums (JJJJ-MM-TT; ArbZG gilt stets fort).">
            <Inp
              type="date"
              aria-label="Gültig bis"
              value={regelwerk.gueltigBis || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => aktualisiereRegelwerk((prev) => ({ ...prev, gueltigBis: e.target.value === "" ? null : e.target.value, pruefstatus: "vorlaeufig", grundgeruest: true }))}
            />
          </Field>
          {istBdsw ? (
            <>
              <Field label="Bundesland" hint="Regionalstruktur ohne vorgegebene Tarifwerte.">
                <Sel
                  aria-label="Bundesland"
                  value={regelwerk.geltung?.bundesland || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("bundesland", e.target.value)}
                >
                  <option value="">noch zu pflegen</option>
                  {BUNDESLAENDER.map((b) => (
                    <option key={b.code} value={b.code}>{b.name} ({b.code})</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Tarifgebiet">
                <Inp
                  placeholder="noch zu pflegen"
                  value={regelwerk.geltung?.tarifgebiet || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("tarifgebiet", e.target.value)}
                />
              </Field>
              <Field label="Sparte">
                <Inp
                  placeholder="z. B. Objektschutz, Revierdienst"
                  value={regelwerk.geltung?.sparte || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("sparte", e.target.value)}
                />
              </Field>
            </>
          ) : istGesetzlich ? (
            <>
              <Field label="Bundesland" hint="Optionaler Bezug — keine Tarifwerte hinterlegt.">
                <Sel
                  aria-label="Bundesland"
                  value={regelwerk.geltung?.bundesland || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("bundesland", e.target.value)}
                >
                  <option value="">noch zu pflegen</option>
                  {BUNDESLAENDER.map((b) => (
                    <option key={b.code} value={b.code}>{b.name} ({b.code})</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Tarifgebiet / Tarifvertrag">
                <Inp
                  placeholder="noch zu pflegen"
                  value={regelwerk.geltung?.tarifgebiet || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("tarifgebiet", e.target.value)}
                />
              </Field>
              <Field label="Betrieblicher Bereich">
                <Inp
                  placeholder="z. B. Werk, Lager, Schichtgruppe"
                  value={regelwerk.geltung?.sparte || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("sparte", e.target.value)}
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="Bundesland" hint="Regionalbezug für den Landesrahmenvertrag (§ 75 Abs. 1 / § 113c Abs. 5 SGB XI) — keine Tarifwerte hinterlegt.">
                <Sel
                  aria-label="Bundesland"
                  value={regelwerk.geltung?.bundesland || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("bundesland", e.target.value)}
                >
                  <option value="">noch zu pflegen</option>
                  {BUNDESLAENDER.map((b) => (
                    <option key={b.code} value={b.code}>{b.name} ({b.code})</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Regionalverband / Kommission" hint="Optional aus dem AVR-Regionenregister wählen oder eigene Bezeichnung eintragen.">
                <Inp
                  list={Array.isArray(tarifdatenKatalogServer?.avr?.regionen) && tarifdatenKatalogServer.avr.regionen.length > 0 ? `${uid}-avr-regionen` : undefined}
                  placeholder="noch zu pflegen"
                  value={regelwerk.geltung?.regionalverband || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("regionalverband", e.target.value)}
                />
              </Field>
              <Field label="Träger">
                <Inp
                  placeholder="noch zu pflegen"
                  value={regelwerk.geltung?.traeger || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("traeger", e.target.value)}
                />
              </Field>
              <Field label="Anlage / Bereichsbezug">
                <Inp
                  placeholder="noch zu pflegen"
                  value={regelwerk.geltung?.anlage || ""}
                  disabled={!darfSchreiben || laeuft}
                  onChange={(e) => aktualisiereGeltung("anlage", e.target.value)}
                />
              </Field>
            </>
          )}
        </div>
        {!istBdsw && !istGesetzlich && Array.isArray(tarifdatenKatalogServer?.avr?.regionen) && tarifdatenKatalogServer.avr.regionen.length > 0 && (
          <datalist id={`${uid}-avr-regionen`}>
            {tarifdatenKatalogServer.avr.regionen.filter((r) => typeof r === "string" && r.trim()).map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        )}
        {istBdsw && Array.isArray(regelwerk.regionalStruktur) && regelwerk.regionalStruktur.length > 0 && (
          <details className="p0-details">
            <summary>Regionale Tarifgebiete ({regelwerk.regionalStruktur.length} Bundesländer)</summary>
            <CrystalEinlass className="p0-einlass">
              <div className="p0-raster">
                {regelwerk.regionalStruktur.map((r) => (
                  <Field key={r.code} label={`${r.name} (${r.code})`} hint={r.tarifgebiet ? "Hinterlegtes Tarifgebiet." : "noch zu pflegen"}>
                    <Inp
                      id={`${uid}-reg-${r.code}`}
                      aria-label={`Tarifgebiet ${r.name} (${r.code})`}
                      placeholder="noch zu pflegen"
                      value={r.tarifgebiet || ""}
                      disabled={!darfSchreiben || laeuft}
                      onChange={(e) => aktualisiereRegion(r.code, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </CrystalEinlass>
          </details>
        )}
        {!istBdsw && !istGesetzlich && Array.isArray(regelwerk.anlagenStruktur) && regelwerk.anlagenStruktur.length > 0 && (
          <details className="p0-details">
            <summary>Anlagen- und Beschlussbezüge ({regelwerk.anlagenStruktur.length} Bereiche)</summary>
            <CrystalEinlass className="p0-einlass">
              <div className="p0-raster">
                {regelwerk.anlagenStruktur.map((a) => (
                  <Field key={a.schluessel} label={a.bezeichnung} hint={a.anlagenBezug ? "Hinterlegter Anlagenbezug." : "noch zu pflegen"}>
                    <Inp
                      id={`${uid}-anl-${a.schluessel}`}
                      aria-label={`Anlagenbezug ${a.bezeichnung}`}
                      placeholder="noch zu pflegen"
                      value={a.anlagenBezug || ""}
                      disabled={!darfSchreiben || laeuft}
                      onChange={(e) => aktualisiereAnlage(a.schluessel, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </CrystalEinlass>
          </details>
        )}
      </CrystalKarte>

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Zuschläge</h2>
            <p className="p0-unter">Offene Zuschlagssätze sind mit „noch zu pflegen“ markiert. Ohne eingetragenen Wert bleibt ein Zuschlag inaktiv.</p>
          </div>
        </div>
        <ul className="p0-reife-liste">
          {zuschlagEintraege.map(([k, f]) => (
            <RegelFeldZeile
              key={k}
              label={f.bezeichnung || k}
              feld={f}
              pfadId={`${uid}-z-${k}`}
              disabled={!darfSchreiben || laeuft}
              rohWert={roheingaben[`zuschlaege.${k}`]}
              fehlerText={feldFehlerText(f, "zuschlaege", k, roheingaben[`zuschlaege.${k}`])}
              showZeitraum={true}
              onWertChange={(v) => aktualisiereGruppenFeld("zuschlaege", k, v)}
              onFundstelleChange={(fs) => aktualisiereGruppenFeld("zuschlaege", k, undefined, fs)}
              onMetaChange={(meta) => aktualisiereGruppenFeld("zuschlaege", k, undefined, undefined, meta)}
            />
          ))}
        </ul>
      </CrystalKarte>

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Schichtkorridore, Pausen und Ruhezeiten</h2>
            <p className="p0-unter">Gesetzliche ArbZG-Unter- und Obergrenzen sind schreibgeschützt und niemals abschwächbar.</p>
          </div>
        </div>
        <ul className="p0-reife-liste">
          {pausenEintraege.map(([k, f]) => (
            <RegelFeldZeile
              key={k}
              label={feldLabel(k, f)}
              feld={f}
              pfadId={`${uid}-p-${k}`}
              disabled={!darfSchreiben || laeuft}
              readOnly={f.hart === true}
              rohWert={roheingaben[`pausenUndRuhezeit.${k}`]}
              fehlerText={feldFehlerText(f, "pausenUndRuhezeit", k, roheingaben[`pausenUndRuhezeit.${k}`])}
              onWertChange={(v) => aktualisiereGruppenFeld("pausenUndRuhezeit", k, v)}
              onFundstelleChange={f.hart === true ? null : (fs) => aktualisiereGruppenFeld("pausenUndRuhezeit", k, undefined, fs)}
              onMetaChange={f.hart === true ? null : (meta) => aktualisiereGruppenFeld("pausenUndRuhezeit", k, undefined, undefined, meta)}
            />
          ))}
          {schichtEintraege.map(([k, f]) => (
            <RegelFeldZeile
              key={k}
              label={feldLabel(k, f)}
              feld={f}
              pfadId={`${uid}-s-${k}`}
              disabled={!darfSchreiben || laeuft}
              readOnly={f.hart === true}
              rohWert={roheingaben[`schichtKorridore.${k}`]}
              fehlerText={feldFehlerText(f, "schichtKorridore", k, roheingaben[`schichtKorridore.${k}`])}
              onWertChange={(v) => aktualisiereGruppenFeld("schichtKorridore", k, v)}
              onFundstelleChange={f.hart === true ? null : (fs) => aktualisiereGruppenFeld("schichtKorridore", k, undefined, fs)}
              onMetaChange={f.hart === true ? null : (meta) => aktualisiereGruppenFeld("schichtKorridore", k, undefined, undefined, meta)}
            />
          ))}
        </ul>
      </CrystalKarte>

      {!istBdsw && Array.isArray(regelwerk.bereitschaftsdienstStufen) && regelwerk.bereitschaftsdienstStufen.length > 0 && (
        <CrystalKarte className="p0-karte">
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h2 className="p0-titel">Bereitschaftsdienststufen I bis III</h2>
              <p className="p0-unter">Reine Schablonen ohne vorgegebene Faktoren — aktive Stufen des Betriebs bleiben unverändert.</p>
            </div>
          </div>
          {regelwerk.bereitschaftsdienstStufen.map((s, idx) => (
            <CrystalEinlass key={s.stufe} className="p0-einlass">
              <p className="p0-feldtag">{s.bezeichnung}</p>
              <ul className="p0-reife-liste">
                <RegelFeldZeile
                  label={`Stufe ${s.stufe} Einsatzanteil von`}
                  feld={s.einsatzanteilVonProzent}
                  pfadId={`${uid}-bd-${s.stufe}-von`}
                  disabled={!darfSchreiben || laeuft}
                  rohWert={roheingaben[`bd.${idx}.einsatzanteilVonProzent`]}
                  fehlerText={feldFehlerText(s.einsatzanteilVonProzent, "bereitschaftsdienstStufen", "einsatzanteilVonProzent", roheingaben[`bd.${idx}.einsatzanteilVonProzent`])}
                  onWertChange={(v) => aktualisiereBereitschaft(idx, "einsatzanteilVonProzent", v)}
                  onFundstelleChange={(fs) => aktualisiereBereitschaft(idx, "einsatzanteilVonProzent", undefined, fs)}
                  onMetaChange={(meta) => aktualisiereBereitschaft(idx, "einsatzanteilVonProzent", undefined, undefined, meta)}
                />
                <RegelFeldZeile
                  label={`Stufe ${s.stufe} Einsatzanteil bis`}
                  feld={s.einsatzanteilBisProzent}
                  pfadId={`${uid}-bd-${s.stufe}-bis`}
                  disabled={!darfSchreiben || laeuft}
                  rohWert={roheingaben[`bd.${idx}.einsatzanteilBisProzent`]}
                  fehlerText={feldFehlerText(s.einsatzanteilBisProzent, "bereitschaftsdienstStufen", "einsatzanteilBisProzent", roheingaben[`bd.${idx}.einsatzanteilBisProzent`])}
                  onWertChange={(v) => aktualisiereBereitschaft(idx, "einsatzanteilBisProzent", v)}
                  onFundstelleChange={(fs) => aktualisiereBereitschaft(idx, "einsatzanteilBisProzent", undefined, fs)}
                  onMetaChange={(meta) => aktualisiereBereitschaft(idx, "einsatzanteilBisProzent", undefined, undefined, meta)}
                />
                <RegelFeldZeile
                  label={`Stufe ${s.stufe} Bewertungsfaktor`}
                  feld={s.bewertungsFaktor}
                  pfadId={`${uid}-bd-${s.stufe}-fak`}
                  disabled={!darfSchreiben || laeuft}
                  rohWert={roheingaben[`bd.${idx}.bewertungsFaktor`]}
                  fehlerText={feldFehlerText(s.bewertungsFaktor, "bereitschaftsdienstStufen", "bewertungsFaktor", roheingaben[`bd.${idx}.bewertungsFaktor`])}
                  onWertChange={(v) => aktualisiereBereitschaft(idx, "bewertungsFaktor", v)}
                  onFundstelleChange={(fs) => aktualisiereBereitschaft(idx, "bewertungsFaktor", undefined, fs)}
                  onMetaChange={(meta) => aktualisiereBereitschaft(idx, "bewertungsFaktor", undefined, undefined, meta)}
                />
              </ul>
            </CrystalEinlass>
          ))}
        </CrystalKarte>
      )}

      {!istBdsw && regelwerk.rufbereitschaft && (
        <CrystalKarte className="p0-karte">
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h2 className="p0-titel">Rufbereitschaft</h2>
              <p className="p0-unter">Faktoren, Mindestanrechnung und Ruhezeit nach Einsatz betrieblich pflegen.</p>
            </div>
          </div>
          <ul className="p0-reife-liste">
            {Object.entries(regelwerk.rufbereitschaft).map(([k, f]) => (
              <RegelFeldZeile
                key={k}
                label={feldLabel(k, f)}
                feld={f}
                pfadId={`${uid}-rb-${k}`}
                disabled={!darfSchreiben || laeuft}
                rohWert={roheingaben[`rufbereitschaft.${k}`]}
                fehlerText={feldFehlerText(f, "rufbereitschaft", k, roheingaben[`rufbereitschaft.${k}`])}
                onWertChange={(v) => aktualisiereGruppenFeld("rufbereitschaft", k, v)}
                onFundstelleChange={(fs) => aktualisiereGruppenFeld("rufbereitschaft", k, undefined, fs)}
                onMetaChange={(meta) => aktualisiereGruppenFeld("rufbereitschaft", k, undefined, undefined, meta)}
              />
            ))}
          </ul>
        </CrystalKarte>
      )}

      {zeigePebem && pebemPruefung && (
        <CrystalKarte className="p0-karte">
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h2 className="p0-titel">Personalbemessung (§ 113c SGB XI)</h2>
              <p className="p0-unter">
                Rein hinweisgebende Quote ohne vorgegebene Richtwerte. Betreuungskräfte nach § 43b SGB XI werden strikt getrennt geführt.
              </p>
            </div>
            <div className="p0-auto-pills">
              <Pill size="sm" tone="accent">nur Hinweis (keine Sperre)</Pill>
              <Pill size="sm" tone="warn">vorläufig</Pill>
              {pebemKonfigOffen && <Pill size="sm" tone="warn">Versorgungsform offen</Pill>}
              {pebemPruefung.zustand === "nicht_anwendbar" && <Pill size="sm" tone="warn">nicht anwendbar</Pill>}
              {(regelwerk.pflegePersonalbemessungS113c.anhaltswerte === null || regelwerk.pflegePersonalbemessungS113c.fachkraftAnteilZiel === null) && (
                <Pill size="sm" tone="warn">Richtwerte offen</Pill>
              )}
            </div>
          </div>
          <p className="p0-hinweis">
            {regelwerk.pflegePersonalbemessungS113c.hinweis}{" "}
            {pebemHinweisText ? `${pebemHinweisText} ` : ""}
            {httpsUrlGueltig(regelwerk.pflegePersonalbemessungS113c.quellenUrl) && (
              <a className="p0-quellenlink" href={regelwerk.pflegePersonalbemessungS113c.quellenUrl} target="_blank" rel="noopener noreferrer">
                Gesetzliche Quelle (§ 113c SGB XI)
              </a>
            )}
          </p>
          {pebemKonfigOffen && (
            <p role="note" className="p0-hinweis">
              Versorgungsform ist noch nicht festgelegt — es erfolgt keine automatische Annahme als vollstationäre Pflege (§ 113c SGB XI).
            </p>
          )}
          {pebemKonfigAktiv && pebemBundesanhaltswerte && (
            <CrystalEinlass className="p0-einlass">
              <div className="p0-auto-pills">
                <b>Bundesrechtliche § 113c-VZÄ-Obergrenzen (15 gesetzliche Richtwerte)</b>
                <Pill size="sm" tone="accent">nur Lesehinweis</Pill>
              </div>
              <p className="p0-hinweis">
                VZÄ je Pflegebedürftigem (vollstationär) — Obergrenzen für Pflegesatzvereinbarungen, keine Mindestpersonalausstattung und keine bundeseinheitliche Mindest-Fachkraftquote. Verbindliche Untergrenzen regelt der jeweilige Landesrahmenvertrag.
              </p>
              <ul className="p0-reife-liste">
                {PEBEM_BUNDES_GRUPPEN.map(([gruppenKey, gruppenTitel]) => (
                  <li key={gruppenKey} className="p0-reife-zeile">
                    <div className="p0-reife-text">
                      <b>{gruppenTitel}</b>
                      <small>{formatVzaeReihe(pebemBundesanhaltswerte[gruppenKey])}</small>
                    </div>
                  </li>
                ))}
                {pebemBundesanhaltswerte.gesamtVzaeObergrenzeJePg && (
                  <li className="p0-reife-zeile">
                    <div className="p0-reife-text">
                      <b>Gesamt-Obergrenze (rechnerische Summe, VZÄ je Pflegebedürftigem)</b>
                      <small>{formatVzaeReihe(pebemBundesanhaltswerte.gesamtVzaeObergrenzeJePg)}</small>
                    </div>
                  </li>
                )}
              </ul>
            </CrystalEinlass>
          )}
          {pebemKonfigAktiv && (
            <CrystalEinlass className="p0-einlass">
              <div className="p0-auto-pills">
                <b>Betriebliche / LRV-Richtwerte (§ 113c SGB XI)</b>
                <Pill
                  size="sm"
                  tone={pebemRichtwerteUngueltig ? "danger" : pebemRichtwerteOffen ? "warn" : "ok"}
                >
                  {pebemRichtwerteUngueltig ? "ungültig" : pebemRichtwerteOffen ? "noch zu pflegen" : "eingetragen"}
                </Pill>
              </div>
              <p className="p0-hinweis">
                Freiwillige Pflege betrieblicher oder im Landesrahmenvertrag belegter Werte (leer lassen = offen). Keine harte Sperre; jede Änderung bleibt vorläufig.
                {pebemLrvHinweis ? ` Landesrahmenvertrag (${pebemLrvHinweis.bundesland}): amtlich noch nicht hinterlegt — eigene Eingabe unten nachvollziehbar erfassen.` : ""}
              </p>
              {pebemKundenLrvAktiv && (
                <div className="p0-auto-pills">
                  <Pill size="sm" tone="accent">eigene LRV-Angabe aktiv (vorläufig)</Pill>
                  {pebemKundenLrvStand && <Pill size="sm" tone="ok">Stand: {pebemKundenLrvStand}</Pill>}
                  {!pebemKundenLrvFundstelle && <Pill size="sm" tone="warn">Fundstelle offen</Pill>}
                </div>
              )}
              <div className="p0-raster">
                <Field
                  label="Fachkraft-Zielanteil (0–1)"
                  hint="Verhältnis zwischen 0 und 1 (z. B. 0,5 für 50 %) — leer lassen für offen."
                  fehler={pebemZielFehler || undefined}
                >
                  <Inp
                    id={`${uid}-pebem-ziel`}
                    type="number"
                    step="0.0001"
                    min="0"
                    max="1"
                    inputMode="decimal"
                    placeholder="noch zu pflegen"
                    value={pebemZielAnzeige}
                    disabled={!darfSchreiben || laeuft}
                    onChange={(e) => aktualisierePebemZielanteil(e.target.value)}
                  />
                </Field>
                {PEBEM_PG_LABELS.map(([pgKey, pgLabel]) => {
                  const rohKey = `pebem.anhaltswerte.${pgKey}`;
                  const pgWert = pebemKonfig?.anhaltswerte?.[pgKey];
                  const pgAnzeige = roheingaben[rohKey] !== undefined
                    ? roheingaben[rohKey]
                    : (typeof pgWert === "number" && Number.isFinite(pgWert) ? String(pgWert) : "");
                  return (
                    <Field
                      key={pgKey}
                      label={`Anhaltswert ${pgLabel}`}
                      hint="Faktor (nicht-negative Zahl) — leer lassen für offen."
                      fehler={pebemAnhaltswertFehler(pgKey) || undefined}
                    >
                      <Inp
                        id={`${uid}-pebem-ah-${pgKey}`}
                        type="number"
                        step="0.0001"
                        min="0"
                        inputMode="decimal"
                        placeholder="offen"
                        value={pgAnzeige}
                        disabled={!darfSchreiben || laeuft}
                        onChange={(e) => aktualisierePebemAnhaltswert(pgKey, e.target.value)}
                      />
                    </Field>
                  );
                })}
              </div>
              <details className="p0-details">
                <summary>LRV-Nachweis &amp; Geltungszeitraum</summary>
                <CrystalEinlass className="p0-einlass">
                  <div className="p0-raster">
                    <Field label="Fundstelle (Landesrahmenvertrag)" hint="Konkreter Vertrag, Paragraf oder Anlage des Bundeslands.">
                      <Inp
                        id={`${uid}-pebem-fundstelle`}
                        aria-label="Fundstelle Landesrahmenvertrag"
                        placeholder="noch zu pflegen"
                        value={pebemKonfig?.fundstelle || ""}
                        disabled={!darfSchreiben || laeuft}
                        onChange={(e) => aktualisierePebemMeta("fundstelle", e.target.value)}
                      />
                    </Field>
                    <Field label="Stand (LRV)" hint="Datum des zugrunde gelegten Landesrahmenvertrags.">
                      <Inp
                        id={`${uid}-pebem-stand`}
                        type="date"
                        aria-label="Stand Landesrahmenvertrag"
                        value={pebemKonfig?.stand || ""}
                        disabled={!darfSchreiben || laeuft}
                        onChange={(e) => aktualisierePebemMeta("stand", e.target.value)}
                      />
                    </Field>
                    <Field label="Quellen-URL (LRV)" hint="Optionaler HTTPS-Verweis auf den Landesrahmenvertrag." fehler={pebemUrlFehler || undefined}>
                      <Inp
                        id={`${uid}-pebem-quellenUrl`}
                        type="url"
                        aria-label="Quellen-URL Landesrahmenvertrag"
                        placeholder="HTTPS-Adresse eingeben"
                        value={pebemKonfig?.quellenUrl || ""}
                        disabled={!darfSchreiben || laeuft}
                        onChange={(e) => aktualisierePebemMeta("quellenUrl", e.target.value)}
                      />
                    </Field>
                    <Field label="LRV gültig ab" fehler={pebemGeltungFehler || undefined}>
                      <Inp
                        id={`${uid}-pebem-gueltigVon`}
                        type="date"
                        aria-label="LRV gültig ab"
                        value={pebemKonfig?.gueltigVon || ""}
                        disabled={!darfSchreiben || laeuft}
                        onChange={(e) => aktualisierePebemMeta("gueltigVon", e.target.value)}
                      />
                    </Field>
                    <Field label="LRV gültig bis" fehler={pebemGeltungFehler || undefined}>
                      <Inp
                        id={`${uid}-pebem-gueltigBis`}
                        type="date"
                        aria-label="LRV gültig bis"
                        value={pebemKonfig?.gueltigBis || ""}
                        disabled={!darfSchreiben || laeuft}
                        onChange={(e) => aktualisierePebemMeta("gueltigBis", e.target.value)}
                      />
                    </Field>
                  </div>
                </CrystalEinlass>
              </details>
            </CrystalEinlass>
          )}
          <div className="p0-raster">
            <Field label="Versorgungsform (Prüfkontext)" hint="Nur vollstationäre Pflege unterliegt § 113c SGB XI; ambulante Pflege richtet sich nach dem Landesrahmenvertrag.">
              <Sel
                value={pebemEingabe.versorgungsform}
                disabled={laeuft}
                onChange={(e) => setPebemEingabe((prev) => ({ ...prev, versorgungsform: e.target.value }))}
              >
                <option value="">bitte wählen</option>
                <option value="vollstationaer">vollstationär</option>
                <option value="ambulant">ambulant (getrennt / Landesrahmenvertrag)</option>
                <option value="gemischt">gemischt (nicht vermischbar)</option>
              </Sel>
            </Field>
            <Field label="Fachkräfte (Anzahl)">
              <Inp
                type="number"
                step="0.01"
                min="0"
                placeholder="optional"
                value={pebemEingabe.fachkraefte}
                disabled={laeuft}
                onChange={(e) => setPebemEingabe((prev) => ({ ...prev, fachkraefte: e.target.value }))}
              />
            </Field>
            <Field label="Pflegekräfte gesamt (Anzahl)">
              <Inp
                type="number"
                step="0.01"
                min="0"
                placeholder="optional"
                value={pebemEingabe.pflegekraefte}
                disabled={laeuft}
                onChange={(e) => setPebemEingabe((prev) => ({ ...prev, pflegekraefte: e.target.value }))}
              />
            </Field>
            <Field label="Assistenten (Anzahl)">
              <Inp
                type="number"
                step="0.01"
                min="0"
                placeholder="optional"
                value={pebemEingabe.assistenten}
                disabled={laeuft}
                onChange={(e) => setPebemEingabe((prev) => ({ ...prev, assistenten: e.target.value }))}
              />
            </Field>
            <Field label="Betreuung § 43b SGB XI (getrennt)">
              <Inp
                type="number"
                step="0.01"
                min="0"
                placeholder="getrennt gezählt"
                value={pebemEingabe.betreuung}
                disabled={laeuft}
                onChange={(e) => setPebemEingabe((prev) => ({ ...prev, betreuung: e.target.value }))}
              />
            </Field>
          </div>
          {pebemBewohnerAktiv && (
            <CrystalEinlass className="p0-einlass">
              <p className="p0-feldtag">Bewohner nach Pflegegrad (Prüfkontext)</p>
              <p className="p0-hinweis">
                Optionale Anzahl Pflegebedürftiger je Pflegegrad (PG 1–5) für die Auswertung der Obergrenzen und fehlender Pflegegrade.
              </p>
              <div className="p0-raster">
                {PEBEM_PG_LABELS.map(([pgKey, pgLabel]) => (
                  <Field key={pgKey} label={`Bewohner ${pgLabel}`}>
                    <Inp
                      id={`${uid}-pebem-bewohner-${pgKey}`}
                      type="number"
                      step="1"
                      min="0"
                      inputMode="numeric"
                      placeholder="optional"
                      value={pebemEingabe[pgKey]}
                      disabled={laeuft}
                      onChange={(e) => setPebemEingabe((prev) => ({ ...prev, [pgKey]: e.target.value }))}
                    />
                  </Field>
                ))}
              </div>
            </CrystalEinlass>
          )}
          <CrystalEinlass className="p0-einlass">
            <div className="p0-kennzahlen">
              <div className="p0-wert">
                <small>Fachkraftanteil (Ist)</small>
                <b>{pebemPruefung.kennzahlen && typeof pebemPruefung.kennzahlen.fachkraftAnteilIst === "number"
                  ? `${(pebemPruefung.kennzahlen.fachkraftAnteilIst * 100).toFixed(1)} %`
                  : "offen"}</b>
              </div>
              <div className="p0-wert">
                <small>Zielanteil</small>
                <b>{pebemPruefung.kennzahlen && typeof pebemPruefung.kennzahlen.fachkraftAnteilZiel === "number"
                  ? `${(pebemPruefung.kennzahlen.fachkraftAnteilZiel * 100).toFixed(1)} %`
                  : "noch zu pflegen"}</b>
              </div>
            </div>
            {pebemBewohnerAktiv && pebemPruefung.kennzahlen && typeof pebemPruefung.kennzahlen.bewohnerGesamt === "number" && (
              <p className="p0-hinweis">
                Erfasste Bewohner gesamt: {pebemPruefung.kennzahlen.bewohnerGesamt}
              </p>
            )}
            {!pebemPruefung.ok && pebemPruefung.fehler.length > 0 && (
              <div role="alert" className="p0-auto-bestaetigung">
                <ul className="p0-liste">
                  {pebemPruefung.fehler.map((f, i) => (
                    <li key={i} className="p0-zeile" data-prio="kritisch">{f}</li>
                  ))}
                </ul>
              </div>
            )}
            {pebemPruefung.warnungen.length > 0 && (
              <ul className="p0-liste">
                {pebemPruefung.warnungen.map((w, i) => (
                  <li key={i} className="p0-zeile" data-prio="hoch">{w}</li>
                ))}
              </ul>
            )}
          </CrystalEinlass>
        </CrystalKarte>
      )}

      {istBdsw && istSicherheitsMandant && regelwerk.qualifikationS34a && (
        <CrystalKarte className="p0-karte">
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h2 className="p0-titel">Qualifikationsverknüpfung (§ 34a GewO)</h2>
              <p className="p0-unter">Verknüpfung mit der tätigkeitsbezogenen Nachweisprüfung im Betrieb.</p>
            </div>
          </div>
          <ul className="p0-reife-liste">
            <RegelFeldZeile
              label="§ 34a-Prüfprofil vorsehen"
              feld={regelwerk.qualifikationS34a.pruefungAktivieren}
              pfadId={`${uid}-s34a`}
              disabled={!darfSchreiben || laeuft}
              onWertChange={(v) => aktualisiereS34aAktiv(v)}
              onFundstelleChange={(fs) => aktualisiereS34aAktiv(undefined, fs)}
              onMetaChange={(meta) => aktualisiereS34aAktiv(undefined, undefined, meta)}
            />
          </ul>
          <CrystalHinweisKompakt titel="Sachkundepflichtige Tätigkeiten (§ 34a Abs. 1a Satz 2 GewO)" detailsLabel="Anzeigen">
            <ul className="p0-liste">
              {regelwerk.qualifikationS34a.sachkundeTaetigkeiten.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </CrystalHinweisKompakt>
        </CrystalKarte>
      )}

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Ausgleich, Überstunden und Urlaub</h2>
            <p className="p0-unter">Gesetzliche Ersatzruhetage bleiben zwingend; weitergehende Ausgleichs- und Urlaubswerte pflegt der Betrieb.</p>
          </div>
        </div>
        <ul className="p0-reife-liste">
          {ausgleichEintraege.map(([k, f]) => (
            <RegelFeldZeile
              key={k}
              label={feldLabel(k, f)}
              feld={f}
              pfadId={`${uid}-a-${k}`}
              disabled={!darfSchreiben || laeuft}
              readOnly={f.hart === true}
              rohWert={roheingaben[`ausgleich.${k}`]}
              fehlerText={feldFehlerText(f, "ausgleich", k, roheingaben[`ausgleich.${k}`])}
              onWertChange={(v) => aktualisiereGruppenFeld("ausgleich", k, v)}
              onFundstelleChange={f.hart === true ? null : (fs) => aktualisiereGruppenFeld("ausgleich", k, undefined, fs)}
              onMetaChange={f.hart === true ? null : (meta) => aktualisiereGruppenFeld("ausgleich", k, undefined, undefined, meta)}
            />
          ))}
        </ul>
      </CrystalKarte>
      </div>

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">{istBetriebsrat ? "Export (JSON mit Prüfsumme)" : "Import und Export (JSON mit Prüfsumme)"}</h2>
            <p className="p0-unter">
              {istBetriebsrat
                ? "Personenfreier Export als JSON-Paket mit Prüfsumme (Import ist der Leitung vorbehalten)."
                : "Importe werden auf Größe, Tiefe, Schlüssel, Prüfsumme und ArbZG-Grenzen geprüft und stets als „vorläufig“ übernommen."}
            </p>
          </div>
        </div>
        <div className="p0-aktionen">
          <Btn kind="plain" disabled={laeuft || !validierung.ok || hatUngueltigeRoheingabe} onClick={exportieren}>
            JSON-Export erstellen
          </Btn>
          {!istBetriebsrat && (
            <>
              <Btn kind="plain" disabled={laeuft || !darfSchreiben || !importText.trim()} onClick={() => importAusText(importText)}>
                JSON-Text importieren
              </Btn>
              {importText && (
                <Btn kind="plain" disabled={laeuft} onClick={() => setImportText("")}>
                  Importtext leeren
                </Btn>
              )}
              <Btn kind="plain" disabled={laeuft || !darfSchreiben} onClick={() => fileRef.current && fileRef.current.click()}>
                JSON-Datei wählen
              </Btn>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                aria-label="Branchenregelwerk-JSON-Datei importieren"
                hidden
                onChange={dateiGewaehlt}
              />
            </>
          )}
        </div>
        {!istBetriebsrat && (
          <Field label="JSON einfügen (Import)" hint="Nur gültige Exportpakete mit passender Prüfsumme werden akzeptiert.">
            <textarea
              className="inp"
              rows={5}
              aria-label="JSON für Import"
              value={importText}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => setImportText(e.target.value)}
            />
          </Field>
        )}
        {exportJson && (
          <Field label="Erstellter JSON-Export" hint={exportSumme ? `Prüfsumme: ${exportSumme}` : undefined}>
            <textarea
              className="inp"
              rows={6}
              readOnly
              aria-label="Exportiertes JSON"
              value={exportJson}
            />
          </Field>
        )}
      </CrystalKarte>
    </div>
  );
}

export default BranchenregelwerkeEditor;
