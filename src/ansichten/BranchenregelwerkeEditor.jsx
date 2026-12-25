/* Crystal 1.5 — Editor für branchenbezogene Regelwerke (BDSW & AVR Diakonie)
   Ausschließlich Tokens über automatisierung-ui.css & CrystalFormen.jsx:
   0 Inline-Stile, 0 Farb-Literale, 0 Versionslabels, 44-px-Touch-Ziele, vollständige ARIA-Auszeichnung. */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalEinlass, CrystalHinweisKompakt } from "../crystal15/CrystalFormen.jsx";
import { H1, Btn, Pill, Sel, Inp, Field } from "../ui/bausteine.jsx";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import {
  BRANCHENREGELWERK_VORLAGEN,
  BUNDESLAENDER,
  QUELLE_BETRIEBLICH,
  erkenneRegelwerkKonflikte,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  offenePflegefelderZaehlen,
  validiereBranchenregelwerk,
  vorlageKlonen,
} from "../../server/lib/branchenregelwerke.mjs";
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

function RegelFeldZeile({ label, feld, pfadId, disabled, readOnly = false, onWertChange, onFundstelleChange }) {
  const offen = feld.wert === null && feld.quelle === QUELLE_BETRIEBLICH;
  const gesetzlich = feld.quelle === "gesetzlich_arbzg";
  const einheit = feldEinheitLabel(feld.einheit);
  const inputId = `${pfadId}-wert`;
  const hintId = `${pfadId}-hinweis`;

  return (
    <li className="p0-reife-zeile" data-prio={gesetzlich ? undefined : offen ? "hoch" : undefined}>
      <div className="p0-reife-text">
        <div className="p0-auto-pills">
          <b>{label}{einheit ? ` (${einheit})` : ""}</b>
          {gesetzlich && <Pill size="sm" tone="accent">Gesetzlich (nicht abschwächbar)</Pill>}
          {offen && <Pill size="sm" tone="warn">noch zu pflegen</Pill>}
          {!gesetzlich && !offen && <Pill size="sm" tone="ok">eingetragen</Pill>}
        </div>
        <small id={hintId}>{feld.hinweis}</small>
        {feld.fundstelle && <small>Fundstelle: {feld.fundstelle}</small>}{typeof feld.quellenUrl === "string" && /^https:\/\/[^\s]+$/.test(feld.quellenUrl) && <small> <a href={feld.quellenUrl} target="_blank" rel="noopener noreferrer">Gesetzliche Quelle</a></small>}
      </div>
      <div className="p0-zeile-aktion">
        {feld.einheit === "boolean" ? (
          <Sel
            id={inputId}
            aria-label={label}
            aria-describedby={hintId}
            value={wertZuEingabe(feld)}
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
            step={feld.einheit === "tage" || feld.einheit === "wochen" || feld.einheit === "minuten" ? "1" : "0.01"}
            inputMode={feld.einheit === "uhrzeit" ? "text" : "decimal"}
            aria-label={label}
            aria-describedby={hintId}
            placeholder={offen ? "noch zu pflegen" : ""}
            value={wertZuEingabe(feld)}
            readOnly={readOnly}
            disabled={disabled || readOnly}
            onChange={(e) => onWertChange(e.target.value)}
          />
        )}
        {!gesetzlich && onFundstelleChange && (
          <Inp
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

export function BranchenregelwerkeEditor({
  sitz = null,
  apiFetch = null,
  initialVorlageId = "bdsw-wach-sicherheit",
  initialRegelwerk = null,
  initialRegelwerke = null,
  darfSchreibenOverride = null,
  eingebettet = false,
}) {
  const uid = useId();
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const rolle = sitz && sitz.person ? sitz.person.rolle : (sitz ? sitz.rolle : null);
  const rolleDarfLesen = !sitz || ["leitung", "planer", "betriebsrat"].includes(rolle);
  const [darfSchreibenServer, setDarfSchreibenServer] = useState(null);
  const darfSchreiben = darfSchreibenOverride !== null
    ? !!darfSchreibenOverride
    : (darfSchreibenServer !== null ? (darfSchreibenServer && !istDemo) : (rolle === "leitung" && !istDemo));

  const [vorlagen, setVorlagen] = useState(BRANCHENREGELWERK_VORLAGEN);
  const [gespeicherte, setGespeicherte] = useState(Array.isArray(initialRegelwerke) ? initialRegelwerke : []);
  const [regelwerk, setRegelwerk] = useState(() => (
    initialRegelwerk || vorlageKlonen(initialVorlageId) || vorlageKlonen("bdsw-wach-sicherheit")
  ));
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [importText, setImportText] = useState("");
  const [exportJson, setExportJson] = useState("");
  const [exportSumme, setExportSumme] = useState("");
  const fileRef = useRef(null);

  const fetcher = apiFetch || (typeof fetch === "function" ? fetch : null);

  useEffect(() => {
    if (!fetcher || !sitz || !rolleDarfLesen || istDemo || Array.isArray(initialRegelwerke)) return undefined;
    let abgebrochen = false;
    fetcher(ENDPOINT, {
      method: "GET",
      credentials: "same-origin",
      headers: sitzungsKopf(),
    })
      .then(async (r) => {
        if (!r.ok) return;
        const d = await r.json().catch(() => null);
        if (abgebrochen || !d || !d.ok) return;
        if (Array.isArray(d.vorlagen) && d.vorlagen.length) setVorlagen(d.vorlagen);
        if (Array.isArray(d.regelwerke)) setGespeicherte(d.regelwerke);
        if (typeof d.darfSchreiben === "boolean") setDarfSchreibenServer(d.darfSchreiben);
      })
      .catch(() => {});
    return () => { abgebrochen = true; };
  }, [fetcher, sitz, rolleDarfLesen, istDemo, initialRegelwerke]);

  const validierung = useMemo(() => validiereBranchenregelwerk(regelwerk), [regelwerk]);
  const konflikte = useMemo(
    () => erkenneRegelwerkKonflikte(regelwerk, sitz && sitz.mandant ? sitz.mandant : null),
    [regelwerk, sitz],
  );
  const offene = useMemo(() => offenePflegefelderZaehlen(regelwerk), [regelwerk]);

  const waehleVorlage = (id) => {
    const neu = vorlageKlonen(id);
    if (!neu) return;
    setRegelwerk(neu);
    setExportJson("");
    setExportSumme("");
    setMeldung({ ton: "accent", text: `Vorlage „${neu.name}“ geladen. Nicht belegte Tarifwerte bleiben bewusst leer („noch zu pflegen“).` });
  };

  const aktualisiereGeltung = (schluessel, wert) => {
    setRegelwerk((prev) => ({
      ...prev,
      geltung: { ...prev.geltung, [schluessel]: wert === "" ? null : wert },
    }));
  };

  const aktualisiereGruppenFeld = (gruppe, schluessel, rohWert, fundstelle = undefined) => {
    setRegelwerk((prev) => {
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
      return {
        ...prev,
        pruefstatus: "vorlaeufig",
        [gruppe]: { ...prev[gruppe], [schluessel]: nextFeld },
      };
    });
  };

  const aktualisiereBereitschaft = (idx, schluessel, rohWert) => {
    setRegelwerk((prev) => {
      const stufen = prev.bereitschaftsdienstStufen.map((s, i) => {
        if (i !== idx) return s;
        const altFeld = s[schluessel];
        return {
          ...s,
          [schluessel]: { ...altFeld, wert: eingabeZuWert(rohWert, altFeld.einheit) },
        };
      });
      return { ...prev, pruefstatus: "vorlaeufig", bereitschaftsdienstStufen: stufen };
    });
  };

  const aktualisiereS34aAktiv = (rohWert) => {
    setRegelwerk((prev) => ({
      ...prev,
      pruefstatus: "vorlaeufig",
      qualifikationS34a: {
        ...prev.qualifikationS34a,
        pruefungAktivieren: {
          ...prev.qualifikationS34a.pruefungAktivieren,
          wert: eingabeZuWert(rohWert, "boolean"),
        },
      },
    }));
  };

  const serverAktion = async (aktion, extra = {}) => {
    if (istDemo || !darfSchreiben) {
      setMeldung({ ton: "warn", text: "Im Nur-Lesen- oder Demobetrieb sind Änderungen gesperrt." });
      return;
    }
    if (!fetcher) {
      setMeldung({ ton: "warn", text: "Keine Serververbindung verfügbar." });
      return;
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
      if (!r.ok || !d.ok) {
        setMeldung({ ton: "danger", text: d.fehler || "Die Aktion wurde abgewiesen." });
        return;
      }
      if (aktion === "pruefen") {
        setMeldung({ ton: "ok", text: `Prüfung abgeschlossen. Offene Pflegefelder: ${d.offenePflegefelder ? d.offenePflegefelder.anzahl : offene.anzahl}.` });
      } else if (aktion === "speichern" || aktion === "importieren") {
        if (d.eintrag) {
          setGespeicherte((prev) => {
            const idx = prev.findIndex((e) => e && e.id === d.eintrag.id);
            return idx >= 0 ? prev.map((e, i) => (i === idx ? d.eintrag : e)) : [...prev, d.eintrag];
          });
        }
        if (d.regelwerk) setRegelwerk(d.regelwerk);
        setMeldung({ ton: "ok", text: aktion === "speichern" ? "Branchenregelwerk gespeichert (Prüfstatus: vorläufig)." : "Regelwerk importiert und gespeichert (Prüfstatus: vorläufig)." });
      }
    } catch {
      setMeldung({ ton: "danger", text: "Server derzeit nicht erreichbar." });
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
    const imp = importiereBranchenregelwerk(rohText);
    if (!imp.ok) {
      setMeldung({ ton: "danger", text: `Import abgewiesen: ${imp.fehler[0]}` });
      return;
    }
    setRegelwerk(imp.regelwerk);
    setExportJson("");
    setExportSumme(imp.pruefsumme);
    setMeldung({ ton: "ok", text: "Import geprüft und übernommen (Prüfstatus: vorläufig)." });
    if (darfSchreiben && fetcher && sitz) {
      let paketObj = null;
      try { paketObj = JSON.parse(rohText); } catch { paketObj = null; }
      if (paketObj) await serverAktion("importieren", { paket: paketObj });
    }
  };

  const dateiGewaehlt = (e) => {
    const datei = e.target.files && e.target.files[0];
    if (!datei) return;
    if (typeof datei.text !== "function") {
      setMeldung({ ton: "danger", text: "Dateilesen wird in dieser Umgebung nicht unterstützt." });
      return;
    }
    datei.text()
      .then((inhalt) => {
        setImportText(inhalt);
        return importAusText(inhalt);
      })
      .catch(() => setMeldung({ ton: "danger", text: "Datei konnte nicht gelesen werden." }));
  };

  const istBdsw = regelwerk.familie === "bdsw";
  const zuschlagEintraege = Object.entries(regelwerk.zuschlaege || {});
  const pausenEintraege = Object.entries(regelwerk.pausenUndRuhezeit || {});
  const schichtEintraege = Object.entries(regelwerk.schichtKorridore || {});
  const ausgleichEintraege = Object.entries(regelwerk.ausgleich || {});

  if (!rolleDarfLesen) return null;

  return (
    <div data-branchenregelwerke="">
      {eingebettet ? (
        <CrystalKarte className="p0-karte">
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h2 className="p0-titel">Branchenregelwerke</h2>
              <p className="p0-unter">
                Branchenbezogene Regelwerke für BDSW und AVR Diakonie mit zwingenden ArbZG-Grenzen und ehrlicher Pflegekennzeichnung.
              </p>
            </div>
          </div>
        </CrystalKarte>
      ) : (
        <H1
          rubrik="Betrieb"
          sub="Branchenbezogene Regelwerke für BDSW und AVR Diakonie mit zwingenden ArbZG-Grenzen und ehrlicher Pflegekennzeichnung."
        >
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
            <Pill size="sm" tone="warn">vorläufig</Pill>
          </div>
        </div>

        <div className="p0-aktionen" role="tablist" aria-label="Branchenvorlage wählen">
          {vorlagen.map((v) => (
            <Btn
              key={v.id}
              role="tab"
              aria-selected={regelwerk.id === v.id}
              kind={regelwerk.id === v.id ? "primary" : "plain"}
              disabled={laeuft}
              onClick={() => waehleVorlage(v.id)}
            >
              {v.name}
            </Btn>
          ))}
        </div>

        {gespeicherte.length > 0 && (
          <div className="p0-einlass">
            <p className="p0-feldtag">Gespeicherte Regelwerke im Betrieb</p>
            <div className="p0-aktionen">
              {gespeicherte.map((e) => (
                <Btn
                  key={e.id}
                  size="sm"
                  kind={regelwerk.id === e.id ? "primary" : "plain"}
                  onClick={() => e.regelwerk && setRegelwerk(e.regelwerk)}
                >
                  {e.name}
                </Btn>
              ))}
            </div>
          </div>
        )}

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
            Nur-Lesen-Ansicht: Speichern, Importieren und Freigeben sind ausschließlich der Leitung vorbehalten.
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

        {konflikte.length > 0 && (
          <div role="status" aria-live="polite" className="p0-einlass">
            <p className="p0-feldtag">Hinweise und Konflikte ({konflikte.length})</p>
            <ul className="p0-liste">
              {konflikte.map((k, i) => (
                <li key={i} className="p0-zeile" data-prio={k.schwere === "fehler" ? "kritisch" : "hoch"}>
                  {k.text}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="p0-aktionen">
          <Btn kind="plain" disabled={laeuft} onClick={() => serverAktion("pruefen", { regelwerk })}>
            Gegen Server prüfen
          </Btn>
          <Btn kind="primary" disabled={laeuft || !darfSchreiben || !validierung.ok} onClick={() => serverAktion("speichern", { regelwerk })}>
            Speichern
          </Btn>
          <Btn kind="plain" disabled={laeuft || !validierung.ok} onClick={exportieren}>
            Als JSON exportieren
          </Btn>
        </div>
      </CrystalKarte>

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Geltungsbereich</h2>
            <p className="p0-unter">
              {istBdsw
                ? "Bundesland, Tarifgebiet und Sparte des BDSW-Regelwerks zuordnen."
                : "Träger, Regionalverband und zutreffende Bereichsanlage festlegen."}
            </p>
          </div>
        </div>
        <div className="p0-raster">
          <Field label="Bezeichnung">
            <Inp
              value={regelwerk.name || ""}
              disabled={!darfSchreiben || laeuft}
              onChange={(e) => setRegelwerk((prev) => ({ ...prev, name: e.target.value, pruefstatus: "vorlaeufig" }))}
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
          ) : (
            <>
              <Field label="Regionalverband / Kommission">
                <Inp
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
              onWertChange={(v) => aktualisiereGruppenFeld("zuschlaege", k, v)}
              onFundstelleChange={(fs) => aktualisiereGruppenFeld("zuschlaege", k, undefined, fs)}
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
              onWertChange={(v) => aktualisiereGruppenFeld("pausenUndRuhezeit", k, v)}
              onFundstelleChange={f.hart === true ? null : (fs) => aktualisiereGruppenFeld("pausenUndRuhezeit", k, undefined, fs)}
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
              onWertChange={(v) => aktualisiereGruppenFeld("schichtKorridore", k, v)}
              onFundstelleChange={f.hart === true ? null : (fs) => aktualisiereGruppenFeld("schichtKorridore", k, undefined, fs)}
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
                  onWertChange={(v) => aktualisiereBereitschaft(idx, "einsatzanteilVonProzent", v)}
                />
                <RegelFeldZeile
                  label={`Stufe ${s.stufe} Einsatzanteil bis`}
                  feld={s.einsatzanteilBisProzent}
                  pfadId={`${uid}-bd-${s.stufe}-bis`}
                  disabled={!darfSchreiben || laeuft}
                  onWertChange={(v) => aktualisiereBereitschaft(idx, "einsatzanteilBisProzent", v)}
                />
                <RegelFeldZeile
                  label={`Stufe ${s.stufe} Bewertungsfaktor`}
                  feld={s.bewertungsFaktor}
                  pfadId={`${uid}-bd-${s.stufe}-fak`}
                  disabled={!darfSchreiben || laeuft}
                  onWertChange={(v) => aktualisiereBereitschaft(idx, "bewertungsFaktor", v)}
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
                onWertChange={(v) => aktualisiereGruppenFeld("rufbereitschaft", k, v)}
                onFundstelleChange={(fs) => aktualisiereGruppenFeld("rufbereitschaft", k, undefined, fs)}
              />
            ))}
          </ul>
        </CrystalKarte>
      )}

      {istBdsw && regelwerk.qualifikationS34a && (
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
              onWertChange={aktualisiereS34aAktiv}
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
              onWertChange={(v) => aktualisiereGruppenFeld("ausgleich", k, v)}
              onFundstelleChange={f.hart === true ? null : (fs) => aktualisiereGruppenFeld("ausgleich", k, undefined, fs)}
            />
          ))}
        </ul>
      </CrystalKarte>

      <CrystalKarte className="p0-karte">
        <div className="p0-kopf">
          <div className="p0-titelgruppe">
            <h2 className="p0-titel">Import und Export (JSON mit Prüfsumme)</h2>
            <p className="p0-unter">Importe werden auf Größe, Tiefe, Schlüssel, Prüfsumme und ArbZG-Grenzen geprüft und stets als „vorläufig“ übernommen.</p>
          </div>
        </div>
        <div className="p0-aktionen">
          <Btn kind="plain" disabled={laeuft || !validierung.ok} onClick={exportieren}>
            JSON-Export erstellen
          </Btn>
          <Btn kind="plain" disabled={laeuft || !darfSchreiben || !importText.trim()} onClick={() => importAusText(importText)}>
            JSON-Text importieren
          </Btn>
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
        </div>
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
