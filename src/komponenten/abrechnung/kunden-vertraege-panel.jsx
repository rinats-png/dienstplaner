/* Crystal-1.5-Komponente: Kunden, Angebote, Verträge & Excel-V4-Import-Vorschau (W-R18 Teil 1).
   Tabs:
     1. Kunden
     2. Angebote (Versionshistorie + Umwandlungsvorschau Angebot -> Vertrag)
     3. Verträge (zeitliche Versionen, 60-Tage-Pilot / 30-Tage-Test Countdown, Verlängerung/Kündigung)
     4. Excel-V4-Import-Vorschau (Dateiauswahl, Dry-Run-Vorschautabelle, Duplikatwarnungen,
        Bestätigungsbutton mit 2FA-Code & LIVE_GESPERRT-Badge; leert veralteten Dateistatus bei Fehler/Übergröße)
   Null-sicher, SSR-sicher, 0 Demo-Fetches, 0 Inline-Stile, 0 Farb-Literale, 0 freie Systemuhr. */
import { useState, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Inp, Field, Leer, Seg } from "../../ui/bausteine.jsx";
import { euroFormat } from "../../lib/testrechnung-html.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { CODEFELD } from "../../lib/eingabefelder.js";
import "../../crystal15/abrechnung-modul.css";

export const STANDARD_API_BASE = "/api/abrechnung";
export const EXCEL_IMPORT_MAX_BYTES = 740 * 1024;
const ERLAUBTE_ENDUNGEN = Object.freeze([".xlsx"]);
const TAG_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const SPERREN_STANDARD = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN: false,
  SEPA_AUTO_EINZUG_ERLAUBT: false,
  BUCHUNG_AKTIV: false,
  SELBSTBUCHUNG_FREIGEGEBEN: false,
});

export function sichereApiBase(wert) {
  if (typeof wert !== "string" || !wert || wert.startsWith("//") || !/^\/[A-Za-z0-9/_-]*$/.test(wert)) {
    return STANDARD_API_BASE;
  }
  return wert.length > 1 && wert.endsWith("/") ? wert.slice(0, -1) : wert;
}

function sperrenNormalisieren(sperrenRoh) {
  const basis = { ...SPERREN_STANDARD };
  if (istObjekt(sperrenRoh)) {
    for (const k of Object.keys(SPERREN_STANDARD)) basis[k] = sperrenRoh[k] === true;
    for (const [k, v] of Object.entries(sperrenRoh)) {
      if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) basis[k] = v === true;
    }
  }
  return basis;
}

function istLiveGesperrt(sperren) {
  const s = istObjekt(sperren) ? sperren : SPERREN_STANDARD;
  for (const k of Object.keys(SPERREN_STANDARD)) {
    if (s[k] !== true) return true;
  }
  for (const [k, v] of Object.entries(s)) {
    if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k) && v !== true) return true;
  }
  return false;
}

const TABS = Object.freeze([
  { id: "kunden", label: "Kunden" },
  { id: "angebote", label: "Angebote" },
  { id: "vertraege", label: "Verträge" },
  { id: "import", label: "Excel-V4-Import" },
]);

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

/** Strikter UTC-Kalendertag ohne Systemuhr (`Date.UTC` + Schaltjahresprüfung). */
function tagZuUtcMs(tag) {
  if (typeof tag !== "string" || !TAG_REGEX.test(tag)) return null;
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const t = Number(tag.slice(8, 10));
  if (!Number.isInteger(j) || !Number.isInteger(m) || !Number.isInteger(t)) return null;
  if (m < 1 || m > 12 || t < 1 || t > 31) return null;
  const ms = Date.UTC(j, m - 1, t);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== j || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== t) return null;
  return ms;
}

/** Reine Resttageberechnung zwischen `stichtag` und `zielDatum` (0 freie Uhr). */
export function tageBisFrist(stichtag, zielDatum) {
  const startMs = tagZuUtcMs(stichtag);
  const zielMs = tagZuUtcMs(zielDatum);
  if (startMs === null || zielMs === null) return null;
  return Math.round((zielMs - startMs) / 86_400_000);
}

function bytesZuBase64(bytes) {
  let binaer = "";
  const schritt = 0x8000;
  for (let i = 0; i < bytes.length; i += schritt) {
    binaer += String.fromCharCode(...bytes.subarray(i, i + schritt));
  }
  return btoa(binaer);
}

/** Normalisiert die Vorschau-Antwort von `excelV4ImportVorschau` auf Tabellenzeilen und Duplikatwarnungen. */
export function excelVorschauAusApiNormalisieren(payload) {
  const p = istObjekt(payload) ? payload : {};
  let vorschau = [];
  if (Array.isArray(p.vorschau)) {
    vorschau = p.vorschau.filter(istObjekt);
  } else if (istObjekt(p.blaetter)) {
    const kunden = istObjekt(p.blaetter.Kunden) && Array.isArray(p.blaetter.Kunden.eintraege)
      ? p.blaetter.Kunden.eintraege.filter(istObjekt)
      : [];
    const vertraege = istObjekt(p.blaetter.Vertraege) && Array.isArray(p.blaetter.Vertraege.eintraege)
      ? p.blaetter.Vertraege.eintraege.filter(istObjekt)
      : [];
    for (const k of kunden) {
      vorschau.push({
        zeile: k._zeile ?? vorschau.length + 1,
        kundeName: k.Unternehmensname || k.unternehmensname || k["Kunden-ID"] || k.kundeId || "Kunde",
        kundeId: k["Kunden-ID"] || k.kundeId || "",
        tarif: "Kundenstamm",
        preisversion: "V4",
        monatNetto: null,
        status: "ok",
      });
    }
    for (const v of vertraege) {
      vorschau.push({
        zeile: v._zeile ?? vorschau.length + 1,
        kundeName: v.Unternehmensname || v["Kunden-ID"] || v.kundeId || v["Vertrags-ID"] || "Vertrag",
        kundeId: v["Kunden-ID"] || v.kundeId || "",
        tarif: v.Tarif || v.tarif || "Vertrag",
        preisversion: v.Preisversion || v.preisversion || "V4",
        monatNetto: v.monatNetto ?? null,
        status: "ok",
      });
    }
    if (vorschau.length === 0) {
      for (const [blattName, blatt] of Object.entries(p.blaetter)) {
        if (istObjekt(blatt) && Number(blatt.zeilenAnzahl) > 0) {
          vorschau.push({
            zeile: Number(blatt.zeilenAnzahl),
            kundeName: `${blattName} (${Number(blatt.zeilenAnzahl)} Zeilen)`,
            tarif: "Blatt erkannt",
            preisversion: "V4",
            monatNetto: null,
            status: "ok",
          });
        }
      }
    }
  }
  const dubRoh = Array.isArray(p.duplikate)
    ? p.duplikate
    : (Array.isArray(p.dubletten) ? p.dubletten : []);
  const duplikate = dubRoh.filter(istObjekt).map((dup) => ({
    ...dup,
    zeile: dup.zeile ?? "—",
    hinweis: dup.hinweis || `${dup.blatt || "Blatt"}: ${dup.art || "Dublette"}${dup.schluessel ? ` (${dup.schluessel})` : ""}`,
  }));
  return {
    vorschauId: typeof p.vorschauId === "string" && p.vorschauId.trim() ? p.vorschauId.trim() : "",
    vorschau,
    duplikate,
  };
}

/** Validiert eine ausgewählte Excel-V4-Importdatei (.xlsx) fail-closed. */
export function excelImportDateiPruefen(datei, maxBytes = EXCEL_IMPORT_MAX_BYTES) {
  if (!datei || typeof datei !== "object") {
    return { ok: false, grund: "Keine Datei ausgewählt." };
  }
  const name = typeof datei.name === "string" ? datei.name.trim() : "";
  const lower = name.toLowerCase();
  if (!name || !ERLAUBTE_ENDUNGEN.some((end) => lower.endsWith(end))) {
    return { ok: false, grund: "Nur .xlsx Dateien sind zulässig." };
  }
  const groesse = Number(datei.size);
  if (!Number.isFinite(groesse) || groesse <= 0) {
    return { ok: false, grund: "Die ausgewählte Datei ist leer oder unlesbar." };
  }
  if (groesse > maxBytes) {
    return {
      ok: false,
      grund: `Die Datei überschreitet das Größenlimit (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    };
  }
  return { ok: true, name, groesse };
}

function euroText(wert) {
  if (wert === null || wert === undefined || wert === "") return "—";
  const n = Number(wert);
  return Number.isFinite(n) ? euroFormat(n) : "—";
}

function statusTon(status) {
  const s = String(status || "").toLowerCase();
  if (s === "aktiv" || s === "angenommen" || s === "ok" || s === "gueltig") return "ok";
  if (s === "pilot" || s === "test" || s === "pruefen" || s === "warnung" || s === "auslaufend") return "warn";
  if (s === "gekuendigt" || s === "fehler" || s === "abgelehnt" || s === "gesperrt") return "danger";
  return "neutral";
}

function fristText(label, gesamtTage, endeDatum, stichtag) {
  if (!endeDatum) return null;
  const rest = tageBisFrist(stichtag, endeDatum);
  if (rest === null) return `${label} (${gesamtTage} Tage): bis ${endeDatum} (Stichtag fehlt)`;
  if (rest < 0) return `${label} (${gesamtTage} Tage): seit ${Math.abs(rest)} Tagen abgelaufen (${endeDatum})`;
  if (rest === 0) return `${label} (${gesamtTage} Tage): endet heute (${endeDatum})`;
  return `${label} (${gesamtTage} Tage): ${rest} Tage verbleibend (bis ${endeDatum})`;
}

function normalisiereDaten(eingang) {
  const d = istObjekt(eingang) ? eingang : {};
  return {
    kunden: Array.isArray(d.kunden) ? d.kunden.filter(istObjekt) : [],
    angebote: Array.isArray(d.angebote) ? d.angebote.filter(istObjekt) : [],
    vertraege: Array.isArray(d.vertraege) ? d.vertraege.filter(istObjekt) : [],
    importVorschau: Array.isArray(d.importVorschau) ? d.importVorschau.filter(istObjekt) : [],
    vorschauId: typeof d.vorschauId === "string" && d.vorschauId.trim() ? d.vorschauId.trim() : "",
    duplikate: Array.isArray(d.duplikate) ? d.duplikate.filter(istObjekt) : [],
  };
}

export function KundenVertraegePanel({
  daten = null,
  initialDaten = null,
  stichtag = "",
  demo = false,
  headers = null,
  sperren = null,
  initialTab = "kunden",
  maxImportBytes = EXCEL_IMPORT_MAX_BYTES,
  apiBase = STANDARD_API_BASE,
}) {
  const basisId = useId();
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const effApiBase = sichereApiBase(apiBase);
  const quelle = daten ?? initialDaten;
  const basis = normalisiereDaten(quelle);

  const effSperren = sperrenNormalisieren(sperren);
  const liveGesperrt = istLiveGesperrt(effSperren);

  const gueltigerStartTab = TABS.some((t) => t.id === initialTab) ? initialTab : "kunden";
  const [tab, setTab] = useState(gueltigerStartTab);
  const [suchbegriff, setSuchbegriff] = useState("");

  const [dateiName, setDateiName] = useState("");
  const [dateiGroesse, setDateiGroesse] = useState(0);
  const [dateiObj, setDateiObj] = useState(null);
  const [vorschauId, setVorschauId] = useState(() => basis.vorschauId);
  const [vorschau, setVorschau] = useState(() => basis.importVorschau);
  const [duplikate, setDuplikate] = useState(() => basis.duplikate);
  const [zweifaktorCode, setZweifaktorCode] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const dateiInputRef = useRef(null);

  const headersRef = useRef(headers);
  headersRef.current = headers;

  const dateiStatusLeeren = () => {
    setDateiName("");
    setDateiGroesse(0);
    setDateiObj(null);
    setVorschauId("");
    setVorschau([]);
    setDuplikate([]);
    if (dateiInputRef.current) dateiInputRef.current.value = "";
  };

  const kundenGefiltert = basis.kunden.filter((k) => {
    const q = suchbegriff.trim().toLowerCase();
    if (!q) return true;
    const text = [k.id, k.name, k.tarif, k.status, k.preisversion].filter(Boolean).join(" ").toLowerCase();
    return text.includes(q);
  });

  const dateiAuswaehlen = (ev) => {
    setFehler(null);
    setMeldung(null);
    const datei = ev.target && ev.target.files ? ev.target.files[0] : null;
    if (!datei) {
      dateiStatusLeeren();
      return;
    }
    const pruef = excelImportDateiPruefen(datei, maxImportBytes);
    if (!pruef.ok) {
      dateiStatusLeeren();
      setFehler(pruef.grund);
      return;
    }
    setDateiName(pruef.name);
    setDateiGroesse(pruef.groesse);
    setDateiObj(datei);
    setVorschau([]);
    setDuplikate([]);
  };

  const vorschauLaden = async (ev) => {
    ev.preventDefault();
    if (istDemo) return;
    if (!dateiObj) {
      dateiStatusLeeren();
      setFehler("Bitte zuerst eine gültige Excel-V4-Datei (.xlsx, .xls, .csv) auswählen.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const puffer = typeof dateiObj.arrayBuffer === "function" ? new Uint8Array(await dateiObj.arrayBuffer()) : null;
      if (!puffer || puffer.byteLength === 0) {
        throw new Error("Die ausgewählte Datei konnte nicht gelesen werden.");
      }
      const res = await fetch(`${effApiBase}/excel-import`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "vorschau",
          modus: "vorschau",
          dateiname: dateiObj.name,
          xlsxBase64: bytesZuBase64(puffer),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        dateiStatusLeeren();
        throw new Error((json && json.fehler) || "Trockenlauf-Vorschau fehlgeschlagen.");
      }
      const payload = istObjekt(json.daten) ? json.daten : json;
      const norm = excelVorschauAusApiNormalisieren(payload);
      setVorschauId(norm.vorschauId);
      setVorschau(norm.vorschau);
      setDuplikate(norm.duplikate);
      setMeldung("Trockenlauf-Vorschau erstellt. Es wurden keine Verträge oder Rechnungen geändert.");
    } catch (e) {
      dateiStatusLeeren();
      setFehler((e && e.message) || "Trockenlauf-Vorschau fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const importBestaetigen = async (ev) => {
    ev.preventDefault();
    if (istDemo || liveGesperrt) return;
    if (!zweifaktorCode.trim()) {
      setFehler("Bitte einen frischen 2FA-Bestätigungscode eingeben.");
      return;
    }
    if (vorschau.length === 0 || (!dateiName && !vorschauId)) {
      setFehler("Keine geprüfte Vorschau mit Dateiname oder Vorschau-ID vorhanden.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${effApiBase}/excel-import`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "uebernehmen",
          modus: "vorschau",
          ...(dateiName ? { dateiname: dateiName } : {}),
          ...(vorschauId ? { vorschauId } : {}),
          vorschauBestaetigt: true,
          zweifaktorCode: zweifaktorCode.trim(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Excel-V4-Import konnte nicht bestätigt werden.");
      }
      setZweifaktorCode("");
      dateiStatusLeeren();
      setMeldung("Excel-V4-Import bestätigt.");
    } catch (e) {
      setZweifaktorCode("");
      setFehler((e && e.message) || "Excel-V4-Import konnte nicht bestätigt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const panelId = `${basisId}-panel`;
  const panelTitelId = `${basisId}-panel-titel`;

  return (
    <Card className="c15-kv-karte">
      <CardHead>Kunden, Angebote, Verträge &amp; Excel-V4-Import (W-R18)</CardHead>

      <div className="c15-kv-kopf">
        <div className="c15-kv-kopf-gruppe">
          <Pill size="sm" tone={liveGesperrt ? "warn" : "danger"}>
            {liveGesperrt ? "LIVE_GESPERRT" : "Live-Flag aktiv"}
          </Pill>
          {typeof stichtag === "string" && TAG_REGEX.test(stichtag) && (
            <Pill size="sm" tone="neutral">{`Stichtag: ${stichtag}`}</Pill>
          )}
        </div>
        <div className="c15-kv-sperren">
          <Pill size="sm" tone="neutral">{`Kunden: ${basis.kunden.length}`}</Pill>
          <Pill size="sm" tone="neutral">{`Angebote: ${basis.angebote.length}`}</Pill>
          <Pill size="sm" tone="neutral">{`Verträge: ${basis.vertraege.length}`}</Pill>
        </div>
      </div>

      {istDemo && (
        <p className="c15-kv-meldung-ok" role="status">
          Demo-Ansicht: Keine Netzabfragen, keine Imports und keine Vertragsänderungen.
        </p>
      )}
      {fehler && <p className="c15-kv-meldung-fehler" role="alert">{fehler}</p>}
      {meldung && <p className="c15-kv-meldung-ok" role="status" aria-live="polite">{meldung}</p>}

      <div className="c15-kv-tabs">
        <Seg
          value={tab}
          onChange={setTab}
          options={TABS}
          panelId={panelId}
          label="Bereiche für Kunden, Angebote, Verträge und Excel-V4-Import"
        />
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={panelTitelId} className="c15-kv-bereich">
        {tab === "kunden" && (
          <>
            <h3 id={panelTitelId} className="c15-kv-titel">Kundenbestand</h3>
            <div className="c15-kv-form-reihe">
              <Field label="Kunden filtern (Name, ID, Tarif, Status)">
                <Inp
                  type="search"
                  value={suchbegriff}
                  placeholder="z. B. Pflege, Basis, aktiv"
                  onChange={(e) => setSuchbegriff(e.target.value)}
                />
              </Field>
            </div>
            {kundenGefiltert.length === 0 ? (
              <Leer
                titel="Keine Kunden im aktuellen Filter"
                text="Sobald Kundendaten geladen sind, erscheinen Tarif, Preisversion und Neukunden-/Bestandskundenstatus."
              />
            ) : (
              <div className="c15-kv-liste">
                {kundenGefiltert.map((k, idx) => (
                  <div key={typeof k.id === "string" && k.id ? k.id : `k-${idx}`} className="c15-kv-zeile">
                    <div className="c15-kv-zeile-info">
                      <div className="c15-kv-zeile-kopf">
                        <span className="c15-kv-zeile-titel">{String(k.name || k.id || `Kunde ${idx + 1}`)}</span>
                        <Pill size="sm" tone={statusTon(k.status)}>{String(k.status || "unbekannt")}</Pill>
                        {typeof k.istNeukunde === "boolean" ? (
                          <Pill size="sm" tone={k.istNeukunde ? "accent" : "ok"}>
                            {k.istNeukunde ? "Neukunde" : "Bestandskunde"}
                          </Pill>
                        ) : (
                          <Pill size="sm" tone="warn">Altbestand prüfen</Pill>
                        )}
                      </div>
                      <span className="c15-kv-zeile-meta">
                        {`ID: ${k.id || "—"} · Tarif: ${k.tarif || "—"} · Preisversion: ${k.preisversion || "—"}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "angebote" && (
          <>
            <h3 id={panelTitelId} className="c15-kv-titel">Angebote (Versionshistorie &amp; Umwandlungsvorschau)</h3>
            {basis.angebote.length === 0 ? (
              <Leer
                titel="Keine Angebote vorhanden"
                text="Angebote werden mit vollständiger Versionshistorie und unverbindlicher Umwandlungsvorschau angezeigt."
              />
            ) : (
              <div className="c15-kv-liste">
                {basis.angebote.map((a, idx) => {
                  const versionen = Array.isArray(a.versionen) ? a.versionen.filter(istObjekt) : [];
                  const umw = istObjekt(a.umwandlungsvorschau) ? a.umwandlungsvorschau : null;
                  return (
                    <div key={typeof a.id === "string" && a.id ? a.id : `a-${idx}`} className="c15-kv-zeile">
                      <div className="c15-kv-zeile-info">
                        <div className="c15-kv-zeile-kopf">
                          <span className="c15-kv-zeile-titel">{String(a.titel || a.kundeName || a.id || `Angebot ${idx + 1}`)}</span>
                          <Pill size="sm" tone={statusTon(a.status)}>{String(a.status || "entwurf")}</Pill>
                          {liveGesperrt && <Pill size="sm" tone="warn">LIVE_GESPERRT</Pill>}
                        </div>
                        <span className="c15-kv-zeile-meta">
                          {`ID: ${a.id || "—"} · Kunde: ${a.kundeName || a.kundeId || "—"} · Gültig bis: ${a.gueltigBis || "—"}`}
                        </span>

                        {versionen.length > 0 && (
                          <div className="c15-kv-unterbox">
                            <strong className="c15-kv-zeile-meta">Versionshistorie</strong>
                            <ul className="c15-kv-versionen">
                              {versionen.map((ver, vIdx) => (
                                <li key={`${a.id || idx}-v-${vIdx}`} className="c15-kv-version">
                                  <span>
                                    {`v${ver.version || vIdx + 1} · ${ver.datum || "—"} · ${ver.status || "entwurf"}${ver.notiz ? ` · ${ver.notiz}` : ""}`}
                                  </span>
                                  <span>{euroText(ver.monatNetto)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {umw && (
                          <div className="c15-kv-unterbox">
                            <strong className="c15-kv-zeile-meta">Umwandlungsvorschau (Angebot → Vertrag, unverbindlich)</strong>
                            <span className="c15-kv-zeile-meta">
                              {`Zieltarif: ${umw.tarif || "—"} · Monatlich: ${euroText(umw.monatNetto)} · Jährlich: ${euroText(umw.jahrNetto)} · Kondition: ${umw.kondition || "—"}`}
                            </span>
                            <div className="c15-kv-aktionen">
                              <Btn size="sm" kind="quiet" disabled>
                                Umwandlung gesperrt (Vorschau)
                              </Btn>
                            </div>
                          </div>
                        )}
                      </div>
                      <span className="c15-kv-betrag">{euroText(a.monatNetto)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "vertraege" && (
          <>
            <h3 id={panelTitelId} className="c15-kv-titel">Verträge (zeitliche Versionen, Pilot-/Test-Countdowns, Verlängerung &amp; Kündigung)</h3>
            {basis.vertraege.length === 0 ? (
              <Leer
                titel="Keine Verträge vorhanden"
                text="Zeitliche Vertragsversionen, 60-Tage-Pilotfristen, 30-Tage-Testphasen sowie Verlängerungs- und Kündigungsdaten erscheinen hier."
              />
            ) : (
              <div className="c15-kv-liste">
                {basis.vertraege.map((v, idx) => {
                  const versionen = Array.isArray(v.versionen) ? v.versionen.filter(istObjekt) : [];
                  const pilotHinweis = fristText("Pilotphase", 60, v.pilotEnde, stichtag);
                  const testHinweis = fristText("Testphase", 30, v.testEnde, stichtag);
                  const pilotRest = v.pilotEnde ? tageBisFrist(stichtag, v.pilotEnde) : null;
                  const testRest = v.testEnde ? tageBisFrist(stichtag, v.testEnde) : null;
                  return (
                    <div key={typeof v.id === "string" && v.id ? v.id : `v-${idx}`} className="c15-kv-zeile">
                      <div className="c15-kv-zeile-info">
                        <div className="c15-kv-zeile-kopf">
                          <span className="c15-kv-zeile-titel">{String(v.kundeName || v.id || `Vertrag ${idx + 1}`)}</span>
                          <Pill size="sm" tone={statusTon(v.status)}>{String(v.status || "aktiv")}</Pill>
                          {pilotHinweis && (
                            <Pill size="sm" tone={pilotRest !== null && pilotRest <= 14 ? "warn" : "neutral"}>
                              {pilotHinweis}
                            </Pill>
                          )}
                          {testHinweis && (
                            <Pill size="sm" tone={testRest !== null && testRest <= 7 ? "warn" : "neutral"}>
                              {testHinweis}
                            </Pill>
                          )}
                        </div>
                        <span className="c15-kv-zeile-meta">
                          {`ID: ${v.id || "—"} · Tarif: ${v.tarif || "—"} · Verlängerung: ${v.verlaengerung || "—"} · Kündigungsfrist: ${v.kuendigungsfrist || "—"}${v.gekuendigtZum ? ` · Gekündigt zum: ${v.gekuendigtZum}` : ""}`}
                        </span>

                        {versionen.length > 0 && (
                          <div className="c15-kv-unterbox">
                            <strong className="c15-kv-zeile-meta">Zeitliche Vertragsversionen</strong>
                            <ul className="c15-kv-versionen">
                              {versionen.map((tv, tvIdx) => (
                                <li key={`${v.id || idx}-tv-${tvIdx}`} className="c15-kv-version">
                                  <span>
                                    {`v${tv.version || tvIdx + 1} · ${tv.gueltigAb || "—"} bis ${tv.gueltigBis || "offen"} · ${tv.tarif || "—"}${tv.grund ? ` · ${tv.grund}` : ""}`}
                                  </span>
                                  <span>{euroText(tv.monatNetto)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                      <span className="c15-kv-betrag">{euroText(v.monatNetto)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "import" && (
          <>
            <div className="c15-kv-zeile-kopf">
              <h3 id={panelTitelId} className="c15-kv-titel">Excel-V4-Import-Vorschau (Trockenlauf)</h3>
              {liveGesperrt && <Pill size="sm" tone="warn">LIVE_GESPERRT</Pill>}
            </div>
            <p className="c15-kv-hinweis">
              Dateiauswahl (.xlsx, max. {Math.floor(maxImportBytes / 1024)} KB). Fehlerhafte, leere oder zu große Dateien werden sofort abgewiesen und leeren den bisherigen Dateistatus.
            </p>

            <form className="c15-kv-form" onSubmit={vorschauLaden}>
              <div className="c15-kv-form-reihe">
                <Field label="Excel-V4-Datei auswählen">
                  <input
                    ref={dateiInputRef}
                    type="file"
                    accept=".xlsx"
                    className="c15-kv-datei"
                    disabled={istDemo || laeuft}
                    onChange={dateiAuswaehlen}
                  />
                </Field>
                <div className="c15-kv-aktionen">
                  <Btn type="submit" size="sm" disabled={istDemo || laeuft || !dateiObj}>
                    Trockenlauf-Vorschau laden
                  </Btn>
                  {dateiName && (
                    <Pill size="sm" tone="neutral">{`${dateiName} (${Math.ceil(dateiGroesse / 1024)} KB)`}</Pill>
                  )}
                </div>
              </div>
            </form>

            {duplikate.length > 0 && (
              <div className="c15-kv-liste" role="alert" aria-label="Duplikatwarnungen">
                {duplikate.map((dup, idx) => (
                  <div key={`dup-${idx}`} className="c15-kv-duplikat">
                    {`! Duplikatwarnung (Zeile ${dup.zeile ?? "—"}): ${dup.hinweis || dup.schluessel || "Möglicher Doppeleintrag erkannt."}`}
                  </div>
                ))}
              </div>
            )}

            {vorschau.length === 0 ? (
              <Leer
                titel="Keine Import-Vorschau geladen"
                text="Nach einer erfolgreichen Trockenlauf-Prüfung erscheinen erkannte Zeilen, Zieltarife und Duplikatwarnungen hier."
              />
            ) : (
              <div className="c15-kv-scroll">
                <table className="c15-kv-tabelle">
                  <thead>
                    <tr>
                      <th scope="col">Zeile</th>
                      <th scope="col">Kunde</th>
                      <th scope="col">Tarif</th>
                      <th scope="col">Preisversion</th>
                      <th scope="col" className="c15-kv-zahl">Monat (netto)</th>
                      <th scope="col">Prüfung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vorschau.map((z, idx) => (
                      <tr key={`imp-${idx}`}>
                        <td>{z.zeile ?? idx + 1}</td>
                        <td>{String(z.kundeName || z.kundeId || "—")}</td>
                        <td>{String(z.tarif || "—")}</td>
                        <td>{String(z.preisversion || "—")}</td>
                        <td className="c15-kv-zahl">{euroText(z.monatNetto)}</td>
                        <td>
                          <Pill size="sm" tone={statusTon(z.status)}>
                            {String(z.status || "pruefen")}
                          </Pill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <form className="c15-kv-form" onSubmit={importBestaetigen}>
              <div className="c15-kv-form-reihe">
                <Field label="2FA-Bestätigungscode (Pflicht für Import-Übernahme)">
                  <Inp
                    {...CODEFELD}
                    value={zweifaktorCode}
                    maxLength={16}
                    placeholder="6-stelliger Code"
                    disabled={istDemo || laeuft}
                    onChange={(e) => setZweifaktorCode(e.target.value)}
                  />
                </Field>
                <div className="c15-kv-aktionen">
                  <Btn
                    type="submit"
                    size="sm"
                    kind="primary"
                    disabled={istDemo || liveGesperrt || laeuft || vorschau.length === 0 || (!dateiName && !vorschauId) || !zweifaktorCode.trim()}
                  >
                    {liveGesperrt ? "Import gesperrt (LIVE_GESPERRT)" : "Import mit 2FA bestätigen"}
                  </Btn>
                  {liveGesperrt && <Pill size="sm" tone="warn">LIVE_GESPERRT</Pill>}
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </Card>
  );
}
