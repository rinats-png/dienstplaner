/* ==========================================================================
   W62 — KUNDENGENEHMIGTER EINRICHTUNGSZUGRIFF (Crystal 1.5, 0 Farbliterale)

   Zwei Modi:
     - modus="betreiber" (Nav-ID: einrichtungszugriff)
     - modus="kunde"     (Nav-ID: einrichtung, Bereich Verwaltung)

   Vollständiger 16-Schritte-Ablauf mit echter Server-Persistenz, harter 4h-Frist,
   CSV/JSON-Upload, Konflikterkennung, Rollenentwurf, Tarif-/Preisauswirkung,
   atomarer Übergabe/Übernahme, Sofort-Widerruf und unveränderlichem Audit.
   ========================================================================== */

import { useCallback, useEffect, useState } from "react";
import { C } from "../farben.js";
import { Supporteinsicht } from "./supportzugriff.jsx";
import { H1, Card, CardHead, Pill, Btn, Inp, Sel, Field, Leer, Laden, Kpi, KpiRow } from "../ui/bausteine.jsx";
import { eur } from "../lib/format.js";
import { NUM } from "../ui/thema.js";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";
import "../crystal15/betreiber-mobil.css";
import {
  einrichtungszugriffListe,
  einrichtungszugriffDetail,
  einrichtungszugriffAnfragen,
  einrichtungszugriffEntscheiden,
  einrichtungszugriffPersonalUpload,
  einrichtungszugriffSchichtplanUpload,
  einrichtungszugriffRollen,
  einrichtungszugriffUebergeben,
  einrichtungszugriffBearbeiten,
  einrichtungszugriffUebernehmen,
  einrichtungszugriffWiderrufen,
  zugangsdaten,
} from "../speicher.js";

const ROLLEN_OPTIONEN = [
  ["leitung", "Leitung"],
  ["planer", "Planer"],
  ["subplaner", "Sub-Planer"],
  ["mitarbeiter", "Mitarbeiter"],
  ["betriebsrat", "Betriebsrat"],
];
const ROLLEN_LABEL = Object.freeze({
  ...Object.fromEntries(ROLLEN_OPTIONEN),
  betreiber: "Betreiber",
});
export const rolleAnzeige = (id) => (typeof id === "string" && Object.hasOwn(ROLLEN_LABEL, id) ? ROLLEN_LABEL[id] : (id || "—"));

const SCHRITTE = [
  "Anfrage",
  "Sichtbar",
  "Freigabe",
  "Aktiv",
  "4h-Limit",
  "Personal",
  "Schichtplan",
  "Rollen",
  "Konflikte",
  "Übergabe",
  "Stopp",
  "Korrektur",
  "Preise",
  "Übernahme",
  "Widerruf",
  "Audit",
];

const STATUS_META = {
  beantragt: { label: "Angefragt", ton: "warn" },
  aktiv: { label: "Aktiv (max. 4h)", ton: "ok" },
  uebergeben: { label: "Übergeben", ton: "accent" },
  uebernommen: { label: "Übernommen", ton: "ok" },
  abgelehnt: { label: "Abgelehnt", ton: "danger" },
  widerrufen: { label: "Widerrufen", ton: "danger" },
  abgelaufen: { label: "Abgelaufen", ton: "danger" },
};

const BEENDET_LABEL = {
  uebergeben: "Übergeben",
  uebernommen: "Übernommen",
  widerrufen: "Widerrufen",
  abgelaufen: "Abgelaufen",
  abgelehnt: "Abgelehnt",
};

function statusTon(status) {
  const m = STATUS_META[status] || { label: status || "Unbekannt", ton: "neutral" };
  return m;
}

function restzeitText(restMs) {
  if (!restMs || restMs <= 0) return "0 Min.";
  const gesamtMin = Math.ceil(restMs / 60000);
  const std = Math.floor(gesamtMin / 60);
  const min = gesamtMin % 60;
  return std > 0 ? `${std} Std. ${min} Min.` : `${min} Min.`;
}

function schrittStand(v) {
  if (!v) return 1;
  if (v.status === "uebernommen") return 16;
  if (v.status === "widerrufen" || v.status === "abgelaufen") return 15;
  if (v.status === "uebergeben") return 13;
  if (v.status === "abgelehnt") return 3;
  if (v.status === "beantragt") return 2;
  if (v.anzahlSchichtplan > 0 && v.anzahlPersonal > 0) return 9;
  if (v.anzahlPersonal > 0) return 7;
  return 5;
}

function zeitAnzeige(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
  } catch {
    return String(iso);
  }
}

export function Einrichtungszugriff({ modus = "kunde", sitz, db, demo = false }) {
  const istBetreiber = modus === "betreiber";
  const betreiberZugang = istBetreiber && typeof zugangsdaten === "function" ? zugangsdaten() : null;
  const istDemo = demo === true || !!(sitz && sitz.demo === true)
    || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const [liste, setListe] = useState([]);
  const [auswahlId, setAuswahlId] = useState("");
  const [detail, setDetail] = useState(null);
  const [initialLaedt, setInitialLaedt] = useState(true);
  const [laedt, setLaedt] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [fehler, setFehler] = useState(null);

  /* Formular: Neue Anfrage (Schritt 1, Betreiber) */
  const [anfrageRaum, setAnfrageRaum] = useState("");
  const [anfrageMandantId, setAnfrageMandantId] = useState("");
  const [anfrageGrund, setAnfrageGrund] = useState("Ersteinrichtung Personal & Schichtplan");
  const [anfrageUmfang, setAnfrageUmfang] = useState("Personal, Schichtplan, Rollenentwurf");

  /* Ablehnung / Widerruf */
  const [ablehnungGrund, setAblehnungGrund] = useState("");
  const [widerrufGrund, setWiderrufGrund] = useState("");

  /* Uploads (Schritte 6 & 7) */
  const [personalText, setPersonalText] = useState("");
  const [personalFormat, setPersonalFormat] = useState("csv");
  const [personalDateiname, setPersonalDateiname] = useState("personal.csv");
  const [schichtText, setSchichtText] = useState("");
  const [schichtFormat, setSchichtFormat] = useState("csv");
  const [schichtDateiname, setSchichtDateiname] = useState("schichtplan.csv");

  /* Rollenentwurf (Schritt 8) */
  const [rollenEntwurf, setRollenEntwurf] = useState({});

  const mandantVorschlaege = istBetreiber ? betreiberMandantenAuswahl(db, { mitRaumSchluessel: true }) : [];
  const optionWert = (m) => (m.eigenerDatenraum && m.raum ? `${m.raum}::${m.id}` : m.id);
  const gewaehlterMandantWert = (() => {
    const eigen = mandantVorschlaege.find((m) => m.eigenerDatenraum && m.id === anfrageMandantId && m.raum === anfrageRaum);
    if (eigen) return optionWert(eigen);
    const bestand = mandantVorschlaege.find((m) => !m.eigenerDatenraum && m.id === anfrageMandantId);
    return bestand ? optionWert(bestand) : "";
  })();

  const ladeListe = useCallback(async (behalteId) => {
    if (istDemo) {
      setListe([]);
      setDetail(null);
      setFehler(null);
      setLaedt(false);
      setInitialLaedt(false);
      return;
    }
    setLaedt(true);
    try {
      const res = await einrichtungszugriffListe();
      const eintraege = Array.isArray(res?.vorgaenge) ? res.vorgaenge.filter((x) => x && typeof x === "object") : [];
      setListe(eintraege);
      const ziel = behalteId || auswahlId || (eintraege[0] && eintraege[0].id) || "";
      if (ziel && eintraege.some((x) => x.id === ziel)) {
        setAuswahlId(ziel);
        const d = await einrichtungszugriffDetail(ziel);
        setDetail((d && d.vorgang) || null);
        setRollenEntwurf((d && d.vorgang && d.vorgang.rollenEntwurf) || {});
      } else {
        setDetail(null);
      }
    } catch (e) {
      setFehler(e?.message || "Daten konnten nicht geladen werden.");
    } finally {
      setLaedt(false);
      setInitialLaedt(false);
    }
  }, [auswahlId, istDemo]);

  useEffect(() => {
    ladeListe();
  }, [istDemo]); // eslint-disable-line react-hooks/exhaustive-deps

  const oeffneVorgang = async (id) => {
    if (istDemo) return;
    setFehler(null);
    setMeldung(null);
    setAuswahlId(id);
    setLaedt(true);
    try {
      const d = await einrichtungszugriffDetail(id);
      setDetail((d && d.vorgang) || null);
      setRollenEntwurf((d && d.vorgang && d.vorgang.rollenEntwurf) || {});
    } catch (e) {
      setFehler(e?.message || "Vorgang konnte nicht geladen werden.");
    } finally {
      setLaedt(false);
    }
  };

  const ausfuehren = async (aktion, erfolgsText) => {
    if (istDemo) return;
    setFehler(null);
    setMeldung(null);
    setLaedt(true);
    try {
      const erg = await aktion();
      if (erg && erg.vorgang) {
        setDetail(erg.vorgang);
        setAuswahlId(erg.vorgang.id);
        setRollenEntwurf(erg.vorgang.rollenEntwurf || {});
      }
      if (erfolgsText) setMeldung(erfolgsText);
      const res = await einrichtungszugriffListe();
      setListe(Array.isArray(res?.vorgaenge) ? res.vorgaenge.filter((x) => x && typeof x === "object") : []);
    } catch (e) {
      setFehler(e?.message || "Aktion fehlgeschlagen.");
    } finally {
      setLaedt(false);
    }
  };

  const dateiEinlesen = (event, ziel) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const fmt = file.name.toLowerCase().endsWith(".json") ? "json" : "csv";
    const reader = new FileReader();
    reader.onload = () => {
      const inhalt = String(reader.result || "");
      if (ziel === "personal") {
        setPersonalText(inhalt);
        setPersonalFormat(fmt);
        setPersonalDateiname(file.name);
      } else {
        setSchichtText(inhalt);
        setSchichtFormat(fmt);
        setSchichtDateiname(file.name);
      }
    };
    reader.readAsText(file, "utf-8");
  };

  const aktiverSchritt = schrittStand(detail);
  const st = detail ? statusTon(detail.status) : null;
  const preis = detail && detail.preisVorschau;
  const personal = Array.isArray(detail?.personal) ? detail.personal.filter((p) => p && typeof p === "object") : [];
  const konflikte = Array.isArray(detail?.konflikte) ? detail.konflikte.filter((k) => k && typeof k === "object") : [];
  const audit = Array.isArray(detail?.audit) ? detail.audit.filter((a) => a && typeof a === "object") : [];
  const fehlerAnzahl = konflikte.filter((k) => k.schwere === "fehler").length;

  return (
    <div className="c15-einr-seite" aria-busy={laedt ? "true" : undefined}>
      <H1
        rubrik={istBetreiber ? "Betreiber" : "Verwaltung"}
        sub={
          istBetreiber
            ? "Kundengenehmigter Einrichtungszugriff mit harter 4-Stunden-Grenze, sicherem Import, Konfliktprüfung und sofortigem Zugriffsstopp bei Übergabe."
            : `Freigabe, Prüfung, Tarifauswirkung, Widerruf und unveränderliches Audit-Protokoll für ${
                (sitz && sitz.mandant && sitz.mandant.name) || "Ihren Betrieb"
              }.`
        }
        right={<Btn onClick={() => ladeListe(auswahlId)} disabled={laedt}>Aktualisieren</Btn>}
      >
        {istBetreiber ? "Einrichtungszugriff" : "Einrichtung & Freigabe"}
      </H1>

      {fehler && (
        <Card role="alert" still style={{ padding: "14px var(--pad-x, 20px)", borderLeft: `3px solid ${C.danger}`, background: C.dangerLight }}>
          <div style={{ fontSize: 13.5, color: C.danger, fontWeight: 600 }}>{fehler}</div>
        </Card>
      )}
      {meldung && (
        <Card role="status" aria-live="polite" still style={{ padding: "14px var(--pad-x, 20px)", borderLeft: `3px solid ${C.ok}`, background: C.okLight }}>
          <div style={{ fontSize: 13.5, color: C.ok, fontWeight: 600 }}>{meldung}</div>
        </Card>
      )}

      {!istDemo && betreiberZugang?.rolle === "betreiber" && (
        <Supporteinsicht key={betreiberZugang.inhaber} zweifaktor={betreiberZugang.zweifaktor === true} />
      )}

      {/* Schrittanzeige 1–16 */}
      <Card style={{ padding: "14px var(--pad-x, 20px)" }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: C.dim, marginBottom: 10 }}>
          Ablauf (Schritte 1–16)
        </div>
        <ol className="c15-einr-schritte" aria-label="Ablaufschritte 1 bis 16" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {SCHRITTE.map((name, idx) => {
            const nr = idx + 1;
            const erledigt = detail && nr < aktiverSchritt;
            const aktuell = detail && nr === aktiverSchritt;
            return (
              <li
                key={name}
                aria-current={aktuell ? "step" : undefined}
                style={{
                  fontSize: 11.5,
                  padding: "4px 9px",
                  borderRadius: "var(--v4-r-pille)",
                  border: `1px solid ${aktuell ? C.accent : erledigt ? C.ok : C.lineSoft}`,
                  background: aktuell ? C.accentLight : erledigt ? C.okLight : C.flaecheStill,
                  color: aktuell ? C.accentDeep : erledigt ? C.ok : C.dim,
                  fontWeight: aktuell ? 650 : 500,
                }}
              >
                {nr}. {name}
              </li>
            );
          })}
        </ol>
      </Card>

      {/* Schritt 1: Betreiber beantragt Einrichtung */}
      {istBetreiber && (
        <Card>
          <CardHead>1. Einrichtung anfragen</CardHead>
          <div className="c15-einr-anfrage-grid">
            <Field label="Datenraum">
              <Inp
                aria-label="Datenraum"
                value={anfrageRaum}
                onChange={(e) => setAnfrageRaum(e.target.value)}
                placeholder="z. B. raum-nordwacht"
              />
            </Field>
            <Field label="Mandant-ID">
              {mandantVorschlaege.length > 0 ? (
                <Sel
                  aria-label="Mandant auswählen"
                  value={gewaehlterMandantWert}
                  onChange={(e) => {
                    const wert = e.target.value;
                    const treffer = mandantVorschlaege.find((m) => optionWert(m) === wert);
                    if (!treffer) { setAnfrageMandantId(""); return; }
                    setAnfrageMandantId(treffer.id);
                    if (treffer.eigenerDatenraum && treffer.raum) {
                      setAnfrageRaum(treffer.raum);
                    } else if (mandantVorschlaege.some((m) => m.eigenerDatenraum && m.raum === anfrageRaum)) {
                      setAnfrageRaum(treffer.raum || "");
                    }
                  }}
                >
                  <option value="">Mandant wählen …</option>
                  {mandantVorschlaege.map((m) => (
                    <option key={`${m.raum || ""}:${m.id}`} value={optionWert(m)}>
                      {m.name} ({m.id}){m.eigenerDatenraum && m.raum ? ` · eigener Datenraum ${m.raum}` : ""}
                    </option>
                  ))}
                </Sel>
              ) : (
                <Inp
                  aria-label="Mandant-ID"
                  value={anfrageMandantId}
                  onChange={(e) => setAnfrageMandantId(e.target.value)}
                  placeholder="z. B. m1"
                />
              )}
            </Field>
            <Field label="Grund">
              <Inp
                aria-label="Grund"
                value={anfrageGrund}
                onChange={(e) => setAnfrageGrund(e.target.value)}
              />
            </Field>
            <Field label="Umfang">
              <Inp
                aria-label="Umfang"
                value={anfrageUmfang}
                onChange={(e) => setAnfrageUmfang(e.target.value)}
              />
            </Field>
          </div>
          <div style={{ padding: "0 24px 18px", display: "flex", justifyContent: "flex-end" }}>
            <Btn
              kind="primary"
              disabled={laedt || !anfrageRaum.trim() || !anfrageMandantId.trim() || anfrageGrund.trim().length < 3}
              onClick={() =>
                ausfuehren(
                  () =>
                    mitFrischemBetreiberFaktor(
                      (zweifaktor) =>
                        einrichtungszugriffAnfragen({
                          raum: anfrageRaum.trim(),
                          mandantId: anfrageMandantId.trim(),
                          grund: anfrageGrund.trim(),
                          umfang: anfrageUmfang.trim(),
                          ...(zweifaktor ? { zweifaktor } : {}),
                        }),
                      { aktion: "Die Einrichtungsanfrage" },
                    ),
                  "Einrichtungsanfrage erstellt und für den Kunden sichtbar."
                )
              }
            >
              Einrichtung beantragen
            </Btn>
          </div>
        </Card>
      )}

      {/* Liste der Vorgänge */}
      <Card>
        <CardHead right={<Pill size="sm">{liste.length} {liste.length === 1 ? "Vorgang" : "Vorgänge"}</Pill>}>
          {istBetreiber ? "Einrichtungsanfragen" : "Anfragen für Ihren Betrieb"}
        </CardHead>
        {initialLaedt && liste.length === 0 ? (
          <Laden zeilen={3} text="Einrichtungsanfragen werden geladen …" />
        ) : liste.length === 0 ? (
          <Leer
            titel="Keine Einrichtungsanfragen vorhanden"
            text={
              istBetreiber
                ? "Erstellen Sie oben eine neue Anfrage für einen Kundenmandanten."
                : "Derzeit liegt keine Anfrage des Betreibers für Ihren Betrieb\u00a0vor."
            }
          />
        ) : (
          <Scrollbereich label="Einrichtungsanfragen, Übersicht der Vorgänge">
            <table className="c15-einr-tabelle" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left", color: C.dim }}>
                  <th scope="col" style={{ padding: "12px 20px" }}>Mandant</th>
                  <th scope="col" style={{ padding: "12px 12px" }}>Grund</th>
                  <th scope="col" style={{ padding: "12px 12px" }}>Status</th>
                  <th scope="col" style={{ padding: "12px 12px" }}>Restzeit</th>
                  <th scope="col" style={{ padding: "12px 20px", textAlign: "right" }}>Aktion</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((item) => {
                  const meta = statusTon(item.status);
                  const aktiv = item.id === auswahlId;
                  return (
                    <tr
                      key={item.id}
                      style={{
                        borderBottom: `1px solid ${C.lineSoft}`,
                        background: aktiv ? C.flaecheStill : "transparent",
                      }}
                    >
                      <td style={{ padding: "12px 20px", fontWeight: 600 }}>
                        {item.mandantName}
                        <div style={{ fontSize: 12, color: C.dim, wordBreak: "break-all", ...NUM }}>{item.id}</div>
                      </td>
                      <td style={{ padding: "12px 12px", color: C.dim }}>{item.grund}</td>
                      <td style={{ padding: "12px 12px" }}><Pill size="sm" tone={meta.ton}>{meta.label}</Pill></td>
                      <td style={{ padding: "12px 12px", ...NUM }}>
                        {item.zugriffAktiv ? restzeitText(item.restMs) : BEENDET_LABEL[item.beendetGrund] || item.beendetGrund || "—"}
                      </td>
                      <td style={{ padding: "12px 20px", textAlign: "right" }}>
                        <Btn size="sm" aria-pressed={aktiv} disabled={laedt} onClick={() => oeffneVorgang(item.id)}>
                          {aktiv ? "Geöffnet" : "Öffnen"}
                        </Btn>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Scrollbereich>
        )}
      </Card>

      {/* Detailbereich */}
      {detail && (
        <>
          <KpiRow min={180}>
            <Kpi label="Status" value={st ? st.label : detail.status} />
            <Kpi label="Restzeit (max. 4h)" value={detail.zugriffAktiv ? restzeitText(detail.restMs) : "Beendet"} />
            <Kpi label="Personalzeilen" value={String(detail.anzahlPersonalAktiv)} sub={`von ${detail.anzahlPersonal}`} />
            <Kpi label="Offene Fehler" value={String(fehlerAnzahl)} tone={fehlerAnzahl > 0 ? "danger" : "ok"} />
          </KpiRow>

          {/* Kunde: Zustimmen / Ablehnen (Schritt 3) */}
          {!istBetreiber && detail.status === "beantragt" && (
            <Card style={{ borderLeft: `3px solid ${C.warn}` }}>
              <CardHead>3. Anfrage prüfen & entscheiden</CardHead>
              <div style={{ padding: "18px 24px", display: "grid", gap: 14 }}>
                <div style={{ fontSize: 14, lineHeight: 1.55 }}>
                  <strong>Grund:</strong> {detail.grund}<br />
                  <strong>Umfang:</strong> {detail.umfang}<br />
                  <span style={{ color: C.dim }}>
                    Bei Zustimmung wird der Betreiberzugriff für maximal <strong>4 Stunden</strong> freigeschaltet und endet
                    automatisch nach Ablauf, bei Übergabe oder jederzeit durch Ihren Widerruf.
                  </span>
                </div>
                <Field label="Begründung (optional bei Ablehnung)">
                  <Inp
                    aria-label="Ablehnungsgrund"
                    value={ablehnungGrund}
                    onChange={(e) => setAblehnungGrund(e.target.value)}
                    placeholder="Optionaler Hinweis"
                  />
                </Field>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <Btn
                    disabled={laedt}
                    onClick={() =>
                      ausfuehren(
                        () => einrichtungszugriffEntscheiden({ id: detail.id, zustimmen: false, begruendung: ablehnungGrund }),
                        "Anfrage abgelehnt."
                      )
                    }
                  >
                    Ablehnen
                  </Btn>
                  <Btn
                    kind="primary"
                    disabled={laedt}
                    onClick={() =>
                      ausfuehren(
                        () => einrichtungszugriffEntscheiden({ id: detail.id, zustimmen: true }),
                        "Zugriff für maximal 4 Stunden freigeschaltet."
                      )
                    }
                  >
                    Zustimmen (max. 4 Std.)
                  </Btn>
                </div>
              </div>
            </Card>
          )}

          {/* Kunde: Sofort-Widerruf (Schritt 15) */}
          {!istBetreiber && ["aktiv", "uebergeben"].includes(detail.status) && (
            <Card>
              <CardHead right={<Pill size="sm" tone={detail.zugriffAktiv ? "ok" : "neutral"}>{detail.zugriffAktiv ? "Zugriff aktiv" : "Zugriff beendet"}</Pill>}>
                15. Sofortiger Widerruf
              </CardHead>
              <div style={{ padding: "16px 24px", display: "grid", gap: 12 }}>
                {!detail.zugriffAktiv && (
                  <div style={{ fontSize: 13, color: C.dim }}>
                    Der Betreiberzugriff wurde bereits bei Übergabe atomar beendet. Sie können den Vorgang hier optional endgültig als widerrufen markieren.
                  </div>
                )}
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                  <div className="c15-einr-flex">
                    <Field label="Grund für Widerruf (optional)">
                      <Inp
                        aria-label="Widerrufsgrund"
                        value={widerrufGrund}
                        onChange={(e) => setWiderrufGrund(e.target.value)}
                        placeholder="z. B. Einrichtung wird selbst fortgeführt"
                      />
                    </Field>
                  </div>
                  <Btn
                    disabled={laedt}
                    onClick={() =>
                      ausfuehren(
                        () => einrichtungszugriffWiderrufen(detail.id, widerrufGrund || "Widerruf durch Kunden"),
                        "Betreiberzugriff sofort atomar widerrufen."
                      )
                    }
                  >
                    {detail.zugriffAktiv ? "Zugriff sofort widerrufen" : "Vorgang als widerrufen markieren"}
                  </Btn>
                </div>
              </div>
            </Card>
          )}

          {/* Betreiber: Uploads (Schritte 6 & 7) */}
          {istBetreiber && detail.zugriffAktiv && (
            <div className="c15-einr-uploads">
              <Card>
                <CardHead right={<Pill size="sm">CSV / JSON</Pill>}>6. Personaldatei hochladen</CardHead>
                <div style={{ padding: "16px 24px", display: "grid", gap: 12 }}>
                  <Field label="Personaldatei (CSV oder JSON)" hint={`Ausgewählt: ${personalDateiname} · max. 2 MB`}>
                    <input
                      type="file"
                      accept=".csv,.json,.txt"
                      aria-label="Personaldatei auswählen"
                      style={{ maxWidth: "100%", fontSize: 13 }}
                      onChange={(e) => dateiEinlesen(e, "personal")}
                    />
                  </Field>
                  <Field label="Format">
                    <Sel aria-label="Personalformat" value={personalFormat} onChange={(e) => setPersonalFormat(e.target.value)}>
                      <option value="csv">CSV</option>
                      <option value="json">JSON</option>
                    </Sel>
                  </Field>
                  <Field label="Dateiinhalt" hint="CSV mit Semikolon/Komma oder JSON-Array (Formelschutz aktiv)">
                    <textarea
                      className="inp"
                      rows={5}
                      aria-label="Personaldaten Inhalt"
                      style={{ width: "100%", boxSizing: "border-box", minHeight: 112, resize: "vertical" }}
                      value={personalText}
                      onChange={(e) => setPersonalText(e.target.value)}
                      placeholder="personalnummer;vorname;nachname;email;einheit;rolle;schichtmodell"
                    />
                  </Field>
                  <Btn
                    kind="primary"
                    disabled={laedt || !personalText.trim()}
                    onClick={() =>
                      ausfuehren(
                        () =>
                          mitFrischemBetreiberFaktor(
                            (zweifaktor) =>
                              einrichtungszugriffPersonalUpload({
                                id: detail.id,
                                format: personalFormat,
                                dateiname: personalDateiname,
                                inhalt: personalText,
                                ...(zweifaktor ? { zweifaktor } : {}),
                              }),
                            { aktion: "Der Personal-Upload" },
                          ),
                        "Personaldatei sicher geprüft und gespeichert."
                      )
                    }
                  >
                    Personal hochladen
                  </Btn>
                </div>
              </Card>

              <Card>
                <CardHead right={<Pill size="sm">CSV / JSON</Pill>}>7. Schichtplandatei hochladen</CardHead>
                <div style={{ padding: "16px 24px", display: "grid", gap: 12 }}>
                  <Field label="Schichtplandatei (CSV oder JSON)" hint={`Ausgewählt: ${schichtDateiname} · max. 2 MB`}>
                    <input
                      type="file"
                      accept=".csv,.json,.txt"
                      aria-label="Schichtplandatei auswählen"
                      style={{ maxWidth: "100%", fontSize: 13 }}
                      onChange={(e) => dateiEinlesen(e, "schichtplan")}
                    />
                  </Field>
                  <Field label="Format">
                    <Sel aria-label="Schichtplanformat" value={schichtFormat} onChange={(e) => setSchichtFormat(e.target.value)}>
                      <option value="csv">CSV</option>
                      <option value="json">JSON</option>
                    </Sel>
                  </Field>
                  <Field label="Dateiinhalt" hint="CSV mit Semikolon/Komma oder JSON-Array (Formelschutz aktiv)">
                    <textarea
                      className="inp"
                      rows={5}
                      aria-label="Schichtplandaten Inhalt"
                      style={{ width: "100%", boxSizing: "border-box", minHeight: 112, resize: "vertical" }}
                      value={schichtText}
                      onChange={(e) => setSchichtText(e.target.value)}
                      placeholder="personalnummer;datum;dienst;schichtmodell"
                    />
                  </Field>
                  <Btn
                    kind="primary"
                    disabled={laedt || !schichtText.trim()}
                    onClick={() =>
                      ausfuehren(
                        () =>
                          mitFrischemBetreiberFaktor(
                            (zweifaktor) =>
                              einrichtungszugriffSchichtplanUpload({
                                id: detail.id,
                                format: schichtFormat,
                                dateiname: schichtDateiname,
                                inhalt: schichtText,
                                ...(zweifaktor ? { zweifaktor } : {}),
                              }),
                            { aktion: "Der Schichtplan-Upload" },
                          ),
                        "Schichtplan sicher geprüft und gespeichert."
                      )
                    }
                  >
                    Schichtplan hochladen
                  </Btn>
                </div>
              </Card>
            </div>
          )}

          {/* Rollenentwurf & Kundenbearbeitung (Schritte 8 & 12) */}
          {!detail.rohdatenVerborgen && personal.length > 0 && (
            <Card>
              <CardHead
                right={
                  istBetreiber && detail.zugriffAktiv ? (
                    <Btn
                      size="sm"
                      kind="primary"
                      disabled={laedt}
                      onClick={() =>
                        ausfuehren(
                          () =>
                            mitFrischemBetreiberFaktor(
                              (zweifaktor) =>
                                einrichtungszugriffRollen({
                                  id: detail.id,
                                  rollen: rollenEntwurf,
                                  ...(zweifaktor ? { zweifaktor } : {}),
                                }),
                              { aktion: "Die Rollenentwurf-Änderung" },
                            ),
                          "Rollenentwurf gespeichert."
                        )
                      }
                    >
                      Rollen speichern
                    </Btn>
                  ) : null
                }
              >
                {istBetreiber ? "8. Rollenentwurf" : "12. Entwurf prüfen & bearbeiten"}
              </CardHead>
              <Scrollbereich label="Einrichtungszugriff, Personal- und Rollenentwurf">
                <table className="c15-einr-tabelle" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left", color: C.dim }}>
                      <th scope="col" style={{ padding: "10px 16px" }}>Key</th>
                      <th scope="col" style={{ padding: "10px 10px" }}>PNr</th>
                      <th scope="col" style={{ padding: "10px 10px" }}>Name</th>
                      <th scope="col" style={{ padding: "10px 10px" }}>E-Mail</th>
                      <th scope="col" style={{ padding: "10px 10px" }}>Einheit</th>
                      <th scope="col" style={{ padding: "10px 10px" }}>Modell</th>
                      <th scope="col" style={{ padding: "10px 10px" }}>Rolle</th>
                      {!istBetreiber && detail.status !== "uebernommen" && <th scope="col" style={{ padding: "10px 16px" }}>Status</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {personal.map((p) => (
                      <tr
                        key={p.key}
                        style={{
                          borderBottom: `1px solid ${C.lineSoft}`,
                          opacity: p.ausgeschlossen ? 0.55 : 1,
                        }}
                      >
                        <td style={{ padding: "10px 16px", ...NUM }}>{p.key}</td>
                        <td style={{ padding: "10px 10px", ...NUM }}>{p.personalnummer || "—"}</td>
                        <td style={{ padding: "10px 10px", fontWeight: 550 }}>{p.vorname} {p.nachname}</td>
                        <td style={{ padding: "10px 10px", color: C.dim }}>{p.email || "—"}</td>
                        <td style={{ padding: "10px 10px" }}>{p.einheit || "—"}</td>
                        <td style={{ padding: "10px 10px" }}>{p.schichtmodell || "—"}</td>
                        <td style={{ padding: "10px 10px" }}>
                          {istBetreiber && detail.zugriffAktiv ? (
                            <Sel
                              aria-label={`Rolle für ${p.key}`}
                              value={rollenEntwurf[p.key] ?? p.rolle}
                              onChange={(e) => setRollenEntwurf((alt) => ({ ...alt, [p.key]: e.target.value }))}
                            >
                              {ROLLEN_OPTIONEN.map(([val, lbl]) => (
                                <option key={val} value={val}>{lbl}</option>
                              ))}
                            </Sel>
                          ) : !istBetreiber && detail.status !== "uebernommen" ? (
                            <Sel
                              aria-label={`Rolle anpassen für ${p.key}`}
                              value={p.rolle}
                              disabled={laedt}
                              onChange={(e) =>
                                ausfuehren(
                                  () =>
                                    einrichtungszugriffBearbeiten({
                                      id: detail.id,
                                      personalAenderungen: [{ key: p.key, rolle: e.target.value }],
                                    }),
                                  `Rolle für ${p.key} aktualisiert.`
                                )
                              }
                            >
                              {ROLLEN_OPTIONEN.map(([val, lbl]) => (
                                <option key={val} value={val}>{lbl}</option>
                              ))}
                            </Sel>
                          ) : (
                            <Pill size="sm">{rolleAnzeige(p.rolle)}</Pill>
                          )}
                        </td>
                        {!istBetreiber && detail.status !== "uebernommen" && (
                          <td style={{ padding: "10px 16px" }}>
                            <Btn
                              size="sm"
                              disabled={laedt}
                              onClick={() =>
                                ausfuehren(
                                  () =>
                                    einrichtungszugriffBearbeiten({
                                      id: detail.id,
                                      personalAenderungen: [{ key: p.key, ausgeschlossen: !p.ausgeschlossen }],
                                    }),
                                  p.ausgeschlossen ? `Zeile ${p.key} wieder aktiviert.` : `Zeile ${p.key} ausgeschlossen.`
                                )
                              }
                            >
                              {p.ausgeschlossen ? "Reaktivieren" : "Ausschließen"}
                            </Btn>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scrollbereich>
            </Card>
          )}

          {/* Konflikte & Dubletten (Schritt 9) */}
          {!detail.rohdatenVerborgen && (
            <Card>
              <CardHead right={<Pill size="sm" tone={fehlerAnzahl > 0 ? "danger" : "ok"}>{konflikte.length} Befund(e)</Pill>}>
                9. Konflikte & Dubletten
              </CardHead>
              {konflikte.length === 0 ? (
                <div style={{ padding: "18px 24px", fontSize: 13.5, color: C.ok }}>
                  Keine Konflikte oder Dubletten erkannt.
                </div>
              ) : (
                <Scrollbereich label="Einrichtungszugriff, Konflikte und Dubletten">
                  <table className="c15-einr-tabelle" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left", color: C.dim }}>
                        <th scope="col" style={{ padding: "10px 20px" }}>Typ</th>
                        <th scope="col" style={{ padding: "10px 12px" }}>Schwere</th>
                        <th scope="col" style={{ padding: "10px 12px" }}>Quelle</th>
                        <th scope="col" style={{ padding: "10px 20px" }}>Hinweis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {konflikte.map((k, idx) => (
                        <tr key={`${k.typ}-${k.key}-${idx}`} style={{ borderBottom: `1px solid ${C.lineSoft}` }}>
                          <td style={{ padding: "10px 20px", fontWeight: 600 }}>{k.typ}</td>
                          <td style={{ padding: "10px 12px" }}>
                            <Pill size="sm" tone={k.schwere === "fehler" ? "danger" : "warn"}>{k.schwere}</Pill>
                          </td>
                          <td style={{ padding: "10px 12px", ...NUM }}>{k.quelle}:{k.key}</td>
                          <td style={{ padding: "10px 20px" }}>{k.nachricht}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Scrollbereich>
              )}
            </Card>
          )}

          {/* Betreiber: Übergabe an Kunden (Schritte 10 & 11) */}
          {istBetreiber && detail.zugriffAktiv && (
            <Card>
              <CardHead>10. Übergabe an Kunden (beendet Zugriff sofort)</CardHead>
              <div style={{ padding: "16px 24px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ fontSize: 13.5, color: C.dim, maxWidth: 620 }}>
                  Mit der Übergabe wird Ihr Schreibzugriff atomar beendet. Weitere Änderungen sind nur noch durch den Kunden möglich.
                </div>
                <Btn
                  kind="primary"
                  disabled={laedt}
                  onClick={() =>
                    ausfuehren(
                      () =>
                        mitFrischemBetreiberFaktor(
                          (zweifaktor) => einrichtungszugriffUebergeben(detail.id, zweifaktor),
                          { aktion: "Die Entwurfsübergabe" },
                        ),
                      "Entwurf übergeben — Betreiberzugriff sofort atomar beendet."
                    )
                  }
                >
                  Entwurf übergeben & Zugriff beenden
                </Btn>
              </div>
            </Card>
          )}

          {/* Preis- und Tarifauswirkungen (Schritt 13) */}
          {preis && (
            <Card>
              <CardHead right={<Pill size="sm">Version {preis.version}</Pill>}>
                13. Preis- und Tarifauswirkungen
              </CardHead>
              <div style={{ padding: "18px 24px", display: "grid", gap: 14 }}>
                <KpiRow min={170}>
                  <Kpi label="Aktueller Monatspreis" value={eur(preis.vorher?.gesamt)} />
                  <Kpi label="Nach Übernahme" value={eur(preis.nachher?.gesamt)} />
                  <Kpi
                    label="Differenz / Monat"
                    value={`${preis.differenzMonatlich >= 0 ? "+" : ""}${eur(preis.differenzMonatlich)}`}
                  />
                  <Kpi
                    label="Mitarbeiter / Planer"
                    value={`${preis.mitarbeiter?.nachher ?? "—"} / ${preis.planer?.nachher ?? "—"}`}
                    sub={`vorher ${preis.mitarbeiter?.vorher ?? "—"} / ${preis.planer?.vorher ?? "—"}`}
                  />
                </KpiRow>
                {Array.isArray(preis.schwellenHinweise) && preis.schwellenHinweise.length > 0 && (
                  <div style={{ display: "grid", gap: 8 }}>
                    {preis.schwellenHinweise.map((h, i) => (
                      <div
                        key={i}
                        style={{
                          padding: "10px 14px",
                          borderRadius: "var(--v4-r-mittel)",
                          background: C.warnLight,
                          border: `1px solid ${C.warn}`,
                          fontSize: 13,
                        }}
                      >
                        {h?.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Übernahme abgeschlossen (Schritt 14 Ergebnis) */}
          {detail.status === "uebernommen" && detail.uebernahmeErgebnis && (
            <Card still style={{ borderLeft: `3px solid ${C.ok}`, background: C.okLight }}>
              <CardHead right={<Pill size="sm" tone="ok">Abgeschlossen</Pill>}>
                14. Übernahme abgeschlossen
              </CardHead>
              <div style={{ padding: "16px var(--pad-x, 20px)", fontSize: 13.5, lineHeight: 1.55 }}>
                <strong>{detail.uebernahmeErgebnis.personenAngelegt}</strong> Person(en),{" "}
                <strong>{detail.uebernahmeErgebnis.schichtplaeneAngelegt}</strong> Schicht(en) und{" "}
                <strong>{detail.uebernahmeErgebnis.einheitenAngelegt}</strong> Einheit(en) wurden atomar und idempotent übernommen
                {detail.uebernahmeErgebnis.uebersprungen > 0
                  ? ` (${detail.uebernahmeErgebnis.uebersprungen} ausgeschlossene Zeile(n) übersprungen).`
                  : "."}
              </div>
            </Card>
          )}

          {/* Kunde: Atomare Übernahme (Schritt 14) */}
          {!istBetreiber && ["uebergeben", "aktiv", "widerrufen", "abgelaufen"].includes(detail.status) && (
            <Card style={{ borderLeft: `3px solid ${fehlerAnzahl > 0 ? C.warn : C.ok}` }}>
              <CardHead>14. Entwurf bestätigen & übernehmen</CardHead>
              <div style={{ padding: "16px var(--pad-x, 20px)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ fontSize: 13.5, color: C.dim, maxWidth: 620, minWidth: 0, flex: "1 1 200px" }}>
                  {fehlerAnzahl > 0
                    ? `Es sind noch ${fehlerAnzahl} offene Fehler vorhanden. Bitte zuerst korrigieren oder ausschließen.`
                    : "Die Übernahme erfolgt atomar und idempotent in Ihren Mandantenbestand. Eine doppelte Übernahme ist ausgeschlossen."}
                </div>
                <Btn
                  kind="primary"
                  disabled={laedt || fehlerAnzahl > 0}
                  title={fehlerAnzahl > 0 ? `Zuerst ${fehlerAnzahl} offene Fehler beheben` : undefined}
                  onClick={() =>
                    ausfuehren(
                      () =>
                        einrichtungszugriffUebernehmen(detail.id, {
                          entwurfsHash: detail.entwurfsHash,
                          vorschauHash: detail.vorschauHash,
                        }),
                      "Daten vollständig und atomar übernommen."
                    )
                  }
                >
                  Entwurf bestätigen & übernehmen
                </Btn>
              </div>
            </Card>
          )}

          {/* Audit-Protokoll (Schritt 16) */}
          <Card>
            <CardHead right={<Pill size="sm">{audit.length} Einträge</Pill>}>
              16. Unveränderliches Audit-Protokoll
            </CardHead>
            {audit.length === 0 ? (
              <div style={{ padding: "16px 24px", fontSize: 13, color: C.dim }}>Noch keine Einträge.</div>
            ) : (
              <Scrollbereich label="Einrichtungszugriff, unveränderliches Audit-Protokoll">
                <table className="c15-einr-tabelle" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left", color: C.dim }}>
                      <th scope="col" style={{ padding: "10px 16px" }}>Nr.</th>
                      <th scope="col" style={{ padding: "10px 12px" }}>Zeitpunkt</th>
                      <th scope="col" style={{ padding: "10px 12px" }}>Wer</th>
                      <th scope="col" style={{ padding: "10px 12px" }}>Aktion</th>
                      <th scope="col" style={{ padding: "10px 12px" }}>Anzahl</th>
                      <th scope="col" style={{ padding: "10px 16px" }}>Hinweis</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map((a) => (
                      <tr key={a.nr} style={{ borderBottom: `1px solid ${C.lineSoft}` }}>
                        <td style={{ padding: "10px 16px", ...NUM }}>{a.nr}</td>
                        <td style={{ padding: "10px 12px", ...NUM }}>{zeitAnzeige(a.zeitpunkt)}</td>
                        <td style={{ padding: "10px 12px" }}>{a.wer && a.wer.name} ({a.wer && rolleAnzeige(a.wer.rolle)})</td>
                        <td style={{ padding: "10px 12px", fontWeight: 550 }}>{a.aktion}</td>
                        <td style={{ padding: "10px 12px", ...NUM }}>{a.anzahl}</td>
                        <td style={{ padding: "10px 16px", color: C.dim }}>{a.hinweis}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scrollbereich>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
