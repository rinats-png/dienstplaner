/* FB6-14: Eigene Betreiber-Bereiche für Sicherungen, Datenschutz und Löschbuch.
   Bindet ausschließlich bestehende Komponenten und Serverwege (GET /lage, /api/regelregister,
   /api/vertraege, /api/identitaetsklaerungen, /api/lohnfreigabe-wartend) direkt in der Navigation ein —
   mit ausdrücklichem Rollen- und 2FA-Guard (UI + Server). Keine Inline-Stile, keine Farb-/Formliterale. */
import { useState, useEffect, useCallback } from "react";
import * as SP from "../speicher.js";
import { H1, Btn, Card, CardHead, Leer, Pill } from "../ui/bausteine.jsx";
import { BetriebszustandKarte, ProtokollInhalt } from "../komponenten/betreiber-lage.jsx";
import {
  Identitaetsklaerung,
  LohnfreigabeFreigaben,
  VertragsdatenKarte,
  RegelregisterKarte,
} from "./lohnfreigabe-freigaben.jsx";
import { betreiberZugangPruefen } from "../lib/betreiber-zugang.js";
import { BetreiberKiLoeschkontrolle, kiLoeschkontrolleHerunterladen } from "./betreiber-ki-loeschkontrolle.jsx";
import { PilotDublettenKarte } from "../komponenten/pilot-dubletten-karte.jsx";
import { BetreiberDokStatus } from "../komponenten/betreiber-dok-status.jsx";
import { S9BetreiberUebersicht } from "../komponenten/s9-betreiber-uebersicht.jsx";
import "../crystal15/betreiber-governance.css";

const SICHERUNG_PRUEFUNGEN = new Set(["sicherung", "widerrufbuchsicherung", "op09zustellung", "ablage", "zustand", "schluessel"]);
const LOESCHBUCH_PRUEFUNGEN = new Set(["loeschbuch", "loeschlauf", "widerrufbuch", "kontowiderrufbuch", "sperre"]);

const VORFALL_STAND = {
  erfasst: "erfasst",
  bewertet: "bewertet",
  gemeldet: "gemeldet",
  "nicht-meldepflichtig": "nicht meldepflichtig",
  abgeschlossen: "abgeschlossen",
};

const WR4_STAND = {
  aktiv: { label: "aktiv", tone: "ok" },
  ausstehend: { label: "ausstehend", tone: "warn" },
  inaktiv: { label: "inaktiv", tone: undefined },
  fehler: { label: "Fehler (fail-closed)", tone: "danger" },
};

const FREIGABE_QUELLE_LABEL = {
  notaus: "Quelle: Not-Aus",
  snapshot: "Quelle: Betreiber-Snapshot",
  env: "Quelle: Umgebung",
  default: "Quelle: Vorgabe (aus)",
  integritaet: "Quelle: Integritätsfehler",
};

const FREIGABEN_STAND_REIHENFOLGE = [
  "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN",
  "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
  "AUTO_MAHNUNG_LIVE_FREIGEGEBEN",
  "LIVE_ZAHLUNG_FREIGEGEBEN",
  "SEPA_AUTO_EINZUG_ERLAUBT",
  "BUCHUNG_AKTIV",
  "SELBSTBUCHUNG_FREIGEGEBEN",
  "SELBSTSTART_BUCHT_PAKET",
  "LOESCHWIRKUNG_FREIGEGEBEN",
  "REGELREGISTER_WIRKSAM",
  "ALTPLAN_UPLOAD_AN",
  "FREIGEGEBENE_UNTERLAGEN",
  "FREIGEGEBENER_STAND",
];

function freigabeWertText(eintrag) {
  if (!eintrag) return "—";
  if (eintrag.typ === "boolean") return eintrag.wert === true ? "freigegeben" : "gesperrt";
  if (!eintrag.wert) return "nicht gesetzt (null)";
  if (typeof eintrag.wert === "string") return eintrag.wert;
  if (typeof eintrag.wert === "object") {
    return eintrag.wert.fassung || eintrag.wert.stand || "gesetzt (SHA-256 geprüft)";
  }
  return "gesetzt";
}

function zeitKurz(iso) {
  if (typeof iso !== "string" || !iso) return "—";
  return iso.replace("T", " ").slice(0, 19);
}

function wertKurz(wert) {
  if (wert === null || wert === undefined) return "null";
  if (typeof wert === "boolean") return wert ? "true" : "false";
  if (typeof wert === "string") return wert.length > 36 ? `${wert.slice(0, 33)}…` : wert;
  if (typeof wert === "object") {
    return wert.fassung || wert.stand || JSON.stringify(wert).slice(0, 36);
  }
  return String(wert);
}

function notAusBannerText(daten) {
  if (daten.integritaetOk === false) {
    return "Integritätsfehler in der Hashkette erkannt — fail-closed sind alle 13 Schalter gesperrt. Protokoll prüfen, bevor Änderungen erfolgen.";
  }
  if (daten.notAusQuelle === "env") {
    return `Not-Aus ist über die Umgebungsvariable (${daten.notAusEnvName || "CENTRIC_BETREIBER_FREIGABEN_NOTAUS"}=true) erzwungen — alle 13 Schalter liefern fail-closed false/null.`;
  }
  return `Globaler Not-Aus ist aktiv${daten.notAusAm ? ` seit ${zeitKurz(daten.notAusAm)}` : ""} — alle 13 Schalter liefern fail-closed false/null.${daten.notAusGrund ? ` Grund: ${daten.notAusGrund}` : ""}`;
}

export function BetreiberFreigabenKarte({
  sitz,
  ladeDaten = SP.betreiberFreigabenLesen,
  sendeAktion = SP.betreiberFreigabeSenden,
  vorgabeDaten = undefined,
} = {}) {
  const zugang = betreiberGovernanceZugang(sitz);
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [fehler, setFehler] = useState(null);
  const [erfolg, setErfolg] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);
  const [speichert, setSpeichert] = useState(false);
  const [bereichFilter, setBereichFilter] = useState("alle");
  const [offenSchalter, setOffenSchalter] = useState(null);
  const [formWert, setFormWert] = useState("");
  const [formGrund, setFormGrund] = useState("");
  const [formRef, setFormRef] = useState("");
  const [formCode, setFormCode] = useState("");
  const [notAusOffen, setNotAusOffen] = useState(false);
  const [notAusGrund, setNotAusGrund] = useState("");
  const [notAusRef, setNotAusRef] = useState("");
  const [notAusCode, setNotAusCode] = useState("");

  const laden = useCallback(async () => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const erg = await ladeDaten();
      setDaten(erg || null);
    } catch (e) {
      setDaten(null);
      setFehler(fehlerText(e, "Freigabeschalter konnten nicht geladen werden (fail-closed: gesperrt)."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden();
  }, [zugang.ok, vorgabeDaten]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) return null;

  const schalterObj = daten && daten.schalter && typeof daten.schalter === "object" ? daten.schalter : {};
  const alleNamen = [
    ...FREIGABEN_STAND_REIHENFOLGE.filter((n) => Object.prototype.hasOwnProperty.call(schalterObj, n)),
    ...Object.keys(schalterObj).filter((n) => !FREIGABEN_STAND_REIHENFOLGE.includes(n)),
  ];
  const eintraege = alleNamen.map((n) => schalterObj[n]).filter((e) => e && typeof e === "object");
  const bereiche = Array.from(new Set(eintraege.map((e) => e.bereich).filter(Boolean)));
  const gefiltert = bereichFilter === "alle" ? eintraege : eintraege.filter((e) => e.bereich === bereichFilter);
  const aktivAnzahl = eintraege.filter((e) => e.aktiv === true).length;
  const historie = daten && Array.isArray(daten.historie) ? daten.historie.filter((h) => h && typeof h === "object") : [];

  const aktionOeffnen = (e) => {
    if (offenSchalter === e.name) {
      setOffenSchalter(null);
      return;
    }
    setOffenSchalter(e.name);
    setFormWert(e.typ === "json" && e.konfiguriertWert ? JSON.stringify(e.konfiguriertWert, null, 2) : "");
    setFormGrund("");
    setFormRef("");
    setFormCode("");
    setErfolg(null);
    setFehler(null);
  };

  const schalterSenden = async (e, modus) => {
    setSpeichert(true);
    setFehler(null);
    setErfolg(null);
    try {
      const payload = {
        aktion: modus === "zuruecknehmen" ? "zuruecknehmen" : "setzen",
        schalter: e.name,
        begruendung: formGrund.trim(),
        referenz: formRef.trim() || null,
        code: formCode.trim(),
      };
      if (payload.aktion === "setzen") {
        if (e.typ === "boolean") {
          payload.wert = true;
        } else {
          const text = formWert.trim();
          if (!text) {
            setFehler("Bitte eine echte SHA-256-Fassung als JSON oder SHA-256-String eingeben.");
            setSpeichert(false);
            return;
          }
          payload.wert = text.startsWith("{") ? JSON.parse(text) : text;
        }
      }
      const erg = await sendeAktion(payload);
      setDaten(erg || null);
      setOffenSchalter(null);
      setFormCode("");
      setFormGrund("");
      setFormRef("");
      setErfolg(
        payload.aktion === "zuruecknehmen"
          ? `${e.titel || e.name} wurde kontrolliert zurückgenommen (fail-closed).`
          : `${e.titel || e.name} wurde aktualisiert.`,
      );
    } catch (err) {
      setFehler(fehlerText(err, "Änderung konnte nicht gespeichert werden (fail-closed unverändert)."));
    } finally {
      setSpeichert(false);
    }
  };

  const notAusSenden = async (zielAktiv) => {
    setSpeichert(true);
    setFehler(null);
    setErfolg(null);
    try {
      const erg = await sendeAktion({
        aktion: "notaus",
        aktiv: zielAktiv,
        begruendung: notAusGrund.trim(),
        referenz: notAusRef.trim() || null,
        code: notAusCode.trim(),
      });
      setDaten(erg || null);
      setNotAusOffen(false);
      setNotAusCode("");
      setNotAusGrund("");
      setNotAusRef("");
      setErfolg(zielAktiv ? "Globaler Not-Aus wurde aktiviert — alle 13 Schalter sind sofort gesperrt." : "Globaler Not-Aus wurde aufgehoben.");
    } catch (err) {
      setFehler(fehlerText(err, "Not-Aus konnte nicht geändert werden."));
    } finally {
      setSpeichert(false);
    }
  };

  return (
    <Card data-betreiber-freigaben="">
      <CardHead
        right={<div className="c15-bgov-aktionen">
          {daten && (
            <Pill size="sm" tone={daten.notAus ? "danger" : aktivAnzahl > 0 ? "warn" : "ok"}>
              {daten.notAus ? "Not-Aus aktiv" : `${aktivAnzahl} / ${eintraege.length || 13} aktiv`}
            </Pill>
          )}
          <Pill size="sm" tone={daten && daten.integritaetOk === false ? "danger" : "ok"}>
            {daten && daten.integritaetOk === false ? "Hashkette: Fehler" : "Hashkette: ok"}
          </Pill>
          <Btn size="sm" disabled={laeuft || speichert} onClick={laden}>
            {laeuft ? "Lädt …" : "Neu laden"}
          </Btn>
          <Btn
            size="sm"
            disabled={speichert || !daten}
            onClick={() => {
              setNotAusOffen((alt) => !alt);
              setNotAusCode("");
              setNotAusGrund("");
              setNotAusRef("");
            }}
          >
            {daten && daten.notAusSnapshot ? "Not-Aus aufheben" : "Not-Aus aktivieren"}
          </Btn>
        </div>}
      >
        Zentrale Freigabeschalter (13 P0-Sperren, 2FA-geschützt)
      </CardHead>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}
      {erfolg && <div role="status" className="c15-bgov-ok">{erfolg}</div>}

      {daten && daten.notAus && (
        <div role="alert" className="c15-bgov-fehler">{notAusBannerText(daten)}</div>
      )}

      <div className="c15-bgov-hinweis">
        Alle 13 Schalter stehen fail-closed auf <strong>false</strong> bzw. <strong>null</strong>.
        Auswertungsrangfolge zur Laufzeit: Not-Aus ({(daten && daten.notAusEnvName) || "CENTRIC_BETREIBER_FREIGABEN_NOTAUS"}=true oder Snapshot)
        → Betreiber-Snapshot → Umgebungsvariable → Vorgabe.
        Änderungen erfordern eine frische Betreibersitzung, einen aktuellen 2FA-Code sowie eine Begründung und werden mit
        SHA-256-Hashkette und Aktivierungszeitpunkt protokolliert (keine rückwirkenden Geschäftsvorgänge).
      </div>

      {daten && (
        <div className="c15-bgov-zeile">
          <span>Gesamt: {eintraege.length || 13} Schalter</span>
          <span>Aktiv: {aktivAnzahl}</span>
          <span>Protokoll-Einträge: {Number.isFinite(daten.historieGesamt) ? daten.historieGesamt : historie.length}</span>
          <span className="c15-bgov-code">Letzter Hash: {typeof daten.letzterHash === "string" ? daten.letzterHash.slice(0, 16) : "—"}</span>
        </div>
      )}

      {notAusOffen && daten && (
        <div className="c15-bgov-schalter">
          <div className="c15-bgov-form">
            <strong>{daten.notAusSnapshot ? "Snapshot-Not-Aus aufheben (2FA Pflicht)" : "Globalen Not-Aus aktivieren (2FA Pflicht)"}</strong>
            <div className="c15-bgov-form-reihe">
              <label className="c15-bgov-feld">
                <span>Begründung ({daten.notAusSnapshot ? "mind. 10 Zeichen" : "mind. 3 Zeichen"})</span>
                <input
                  className="inp"
                  value={notAusGrund}
                  maxLength={500}
                  onChange={(ev) => setNotAusGrund(ev.target.value)}
                  placeholder="Grund der Not-Aus-Schaltung"
                />
              </label>
              <label className="c15-bgov-feld">
                <span>Referenz (optional)</span>
                <input
                  className="inp"
                  value={notAusRef}
                  maxLength={120}
                  onChange={(ev) => setNotAusRef(ev.target.value)}
                  placeholder="Akten- oder Beschlussnummer"
                />
              </label>
              <label className="c15-bgov-feld">
                <span>Frischer 2FA-Code</span>
                <input
                  className="inp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={notAusCode}
                  maxLength={24}
                  onChange={(ev) => setNotAusCode(ev.target.value)}
                  placeholder="Code aus Authenticator-App"
                />
              </label>
            </div>
            <div className="c15-bgov-aktionen">
              <Btn size="sm" disabled={speichert} onClick={() => notAusSenden(!daten.notAusSnapshot)}>
                {speichert ? "Speichert …" : daten.notAusSnapshot ? "Not-Aus aufheben" : "Jetzt alle Schalter sperren"}
              </Btn>
              <Btn size="sm" disabled={speichert} onClick={() => setNotAusOffen(false)}>Abbrechen</Btn>
            </div>
          </div>
        </div>
      )}

      {bereiche.length > 1 && (
        <div className="c15-bgov-zeile">
          <label className="c15-bgov-feld">
            <span>Bereich filtern</span>
            <select className="sel" value={bereichFilter} onChange={(ev) => setBereichFilter(ev.target.value)}>
              <option value="alle">Alle Bereiche ({eintraege.length})</option>
              {bereiche.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {!daten && !fehler && laeuft ? (
        <div className="c15-bgov-hinweis">Freigabeschalter werden geladen …</div>
      ) : eintraege.length === 0 ? (
        <div className="c15-bgov-hinweis">Keine Freigabeschalter gemeldet (fail-closed: alle 13 Sperren gelten als geschlossen).</div>
      ) : (
        <div className="c15-bgov-schalter-liste">
          {gefiltert.map((e) => {
            const istOffen = offenSchalter === e.name;
            const tone = e.quelle === "notaus" ? "danger" : e.aktiv ? "ok" : undefined;
            const label = e.quelle === "notaus" ? "gesperrt (Not-Aus)" : freigabeWertText(e);
            return (
              <div key={e.name} className="c15-bgov-schalter" data-freigabe-schalter={e.name}>
                <div className="c15-bgov-schalter-kopf">
                  <div className="c15-bgov-schalter-titel">
                    <strong>{e.titel || e.name}</strong>
                    <span className="c15-bgov-code">{e.name} · Env: {e.envName || e.env}</span>
                    {e.beschreibung && <span>{e.beschreibung}</span>}
                  </div>
                  <div className="c15-bgov-aktionen">
                    <Pill size="sm" tone={tone}>{label}</Pill>
                    <Pill size="sm">{FREIGABE_QUELLE_LABEL[e.quelle] || `Quelle: ${e.quelle}`}</Pill>
                    <Btn size="sm" disabled={speichert} onClick={() => aktionOeffnen(e)}>
                      {istOffen ? "Schließen" : "Verwalten (2FA)"}
                    </Btn>
                  </div>
                </div>

                <div className="c15-bgov-meta">
                  <span>Bereich: {e.bereich || "—"}</span>
                  <span>Typ: {e.typ === "json" ? "JSON/SHA-256" : "boolesch"}</span>
                  <span>Aktiviert ab: {zeitKurz(e.aktiviertAm)}</span>
                  {e.geaendertAm && <span>Zuletzt geändert: {zeitKurz(e.geaendertAm)}</span>}
                  {e.referenz && <span>Referenz: {e.referenz}</span>}
                </div>

                {Array.isArray(e.voraussetzungen) && e.voraussetzungen.length > 0 && (
                  <ul className="c15-bgov-liste">
                    {e.voraussetzungen.map((v, i) => <li key={`${e.name}-v-${i}`}>{v}</li>)}
                  </ul>
                )}

                {istOffen && (
                  <div className="c15-bgov-form">
                    {e.typ === "json" && (
                      <label className="c15-bgov-feld">
                        <span>Freigegebene Fassung (JSON mit echten 64-stelligen SHA-256-Prüfsummen, keine Platzhalter)</span>
                        <textarea
                          className="c15-bgov-textarea"
                          value={formWert}
                          onChange={(ev) => setFormWert(ev.target.value)}
                          placeholder={e.name === "FREIGEGEBENE_UNTERLAGEN"
                            ? '{"fassung":"F1","dokumente":[{"id":"agb","sha256":"<64-hex>"},{"id":"avv","sha256":"<64-hex>"}]}'
                            : '{"stand":"R4-…","sha256":"<64-hex>"}'}
                        />
                      </label>
                    )}
                    <div className="c15-bgov-form-reihe">
                      <label className="c15-bgov-feld">
                        <span>Begründung (10–500 Zeichen, Pflicht)</span>
                        <input
                          className="inp"
                          value={formGrund}
                          maxLength={500}
                          onChange={(ev) => setFormGrund(ev.target.value)}
                          placeholder="Sachliche Begründung der Entscheidung"
                        />
                      </label>
                      <label className="c15-bgov-feld">
                        <span>Referenz (optional)</span>
                        <input
                          className="inp"
                          value={formRef}
                          maxLength={120}
                          onChange={(ev) => setFormRef(ev.target.value)}
                          placeholder="Beschluss- oder Prüfungsreferenz"
                        />
                      </label>
                      <label className="c15-bgov-feld">
                        <span>Frischer 2FA-Code</span>
                        <input
                          className="inp"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          value={formCode}
                          maxLength={24}
                          onChange={(ev) => setFormCode(ev.target.value)}
                          placeholder="Code aus Authenticator-App"
                        />
                      </label>
                    </div>
                    <div className="c15-bgov-aktionen">
                      <Btn
                        size="sm"
                        disabled={speichert || Boolean(daten && daten.notAus)}
                        onClick={() => schalterSenden(e, "setzen")}
                      >
                        {speichert ? "Speichert …" : e.typ === "json" ? "Fassung freigeben" : "Freigeben (ab jetzt)"}
                      </Btn>
                      <Btn
                        size="sm"
                        disabled={speichert}
                        onClick={() => schalterSenden(e, "zuruecknehmen")}
                      >
                        Kontrolliert zurücknehmen
                      </Btn>
                      <Btn size="sm" disabled={speichert} onClick={() => setOffenSchalter(null)}>Abbrechen</Btn>
                    </div>
                    {daten && daten.notAus && (
                      <div className="c15-bgov-hinweis">Während des aktiven Not-Aus ist nur das Zurücknehmen erlaubt.</div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="c15-bgov-abschnitt-kopf">Änderungsverlauf (SHA-256-Hashkette)</div>
      {historie.length === 0 ? (
        <div className="c15-bgov-hinweis">Noch keine protokollierten Änderungen im Betreiber-Snapshot. Alle Schalter folgen Umgebung oder fail-closed Vorgabe.</div>
      ) : (
        <div className="c15-bgov-verlauf">
          {historie.map((h, i) => (
            <div key={h.hash || `hist-${h.nr || i}`} className="c15-bgov-verlauf-zeile">
              <div className="c15-bgov-meta">
                <strong>#{h.nr || "—"} · {h.art === "notAus" ? "Not-Aus" : h.schalter}</strong>
                <span>{zeitKurz(h.am)}</span>
                <span>{wertKurz(h.vorherWert)} → {wertKurz(h.wert)}</span>
                <span>{h.akteur || "—"}</span>
                <span className="c15-bgov-code">Hash: {typeof h.hash === "string" ? h.hash.slice(0, 14) : "—"}</span>
              </div>
              <span>{h.begruendung || "—"}{h.referenz ? ` (Ref.: ${h.referenz})` : ""}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function BetreiberFreigaben({ sitz, ladeDaten, sendeAktion, vorgabeDaten } = {}) {
  const zugang = betreiberGovernanceZugang(sitz);
  if (!zugang.ok) {
    return (
      <ZugangsSperre
        titel="Freigaben"
        sub="Zentrale Steuerung der 13 kommerziellen und rechtlichen P0-Freigabeschalter."
        meldung={zugang.meldung}
      />
    );
  }
  return (
    <div className="c15-bgov-seite">
      <H1
        rubrik="Betreiber"
        sub="Zentrale, 2FA-geschützte Verwaltung aller 13 Freigabeschalter mit Not-Aus, Voraussetzungen und SHA-256-Änderungsverlauf."
      >
        Freigaben
      </H1>
      <BetreiberFreigabenKarte
        sitz={sitz}
        ladeDaten={ladeDaten}
        sendeAktion={sendeAktion}
        vorgabeDaten={vorgabeDaten}
      />
    </div>
  );
}

export function Wr4StatusKarte({
  sitz,
  ladeDaten = SP.wr4StatusLesen,
  vorgabeDaten = undefined,
} = {}) {
  const zugang = betreiberGovernanceZugang(sitz);
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);

  const laden = useCallback(async () => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const erg = await ladeDaten();
      setDaten(erg || null);
    } catch (e) {
      setDaten(null);
      setFehler(fehlerText(e, "WR-4-Status konnte nicht geladen werden (fail-closed: gesperrt)."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden();
  }, [zugang.ok, vorgabeDaten]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) return null;

  const standInfo = daten && typeof daten.stand === "string" ? (WR4_STAND[daten.stand] || WR4_STAND.fehler) : null;
  const vpAktiv = daten && Number.isFinite(daten.vertrauenspersonen) ? daten.vertrauenspersonen : 0;
  const vpGesamt = daten && Number.isFinite(daten.vertrauenspersonenGesamt) ? daten.vertrauenspersonenGesamt : null;
  const offen = daten && Number.isFinite(daten.offeneFaelle) ? daten.offeneFaelle : null;
  const frei = daten && Number.isFinite(daten.freigegebeneFaelle) ? daten.freigegebeneFaelle : null;

  return (
    <Card data-wr4-status="">
      <CardHead right={standInfo ? <Pill size="sm" tone={standInfo.tone}>{standInfo.label}</Pill> : <Pill size="sm">offline-only</Pill>}>
        Betreiber-Wiederherstellung (WR-4, Vier-Augen-Prinzip)
      </CardHead>
      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}
      {!daten && !fehler && laeuft ? (
        <div className="c15-bgov-hinweis">WR-4-Status wird geladen …</div>
      ) : daten ? (
        <div className="c15-bgov-zeile">
          <Pill size="sm" tone={daten.schalterAn ? "ok" : undefined}>
            {daten.schalterAn ? "Schalter: AN" : "Schalter: AUS"}
          </Pill>
          <Pill size="sm" tone={daten.buchOk ? "ok" : "danger"}>
            {daten.buchOk ? "Vorgangsbuch: ok" : "Vorgangsbuch: Fehler"}
          </Pill>
          <span>Aktive Vertrauenspersonen: {vpAktiv}{vpGesamt !== null ? ` / ${vpGesamt}` : ""}</span>
          <span>Fälle offen: {offen !== null ? offen : "—"} · freigegeben: {frei !== null ? frei : "—"}</span>
        </div>
      ) : null}
      <div className="c15-bgov-hinweis">
        Optionaler zusätzlicher Schutz für den Totalverlust (Authenticator-App und alle Wiederherstellungscodes verloren).
        Für den laufenden Betrieb und die Anmeldung mit persönlichen Wiederherstellungscodes ist keine zweite Person erforderlich.
        Die WR-4-Wiederherstellung erfolgt ausschließlich offline (Einrichtung/Freigabe: werkzeug/betreiber-wr4.mjs; Reset: werkzeug/betreiber-2fa-zuruecksetzen.mjs),
        nur mit aktiviertem Schalter (CENTRIC_BETREIBER_WR4_FREIGABE=1) und unabhängiger Zweitfreigabe (bei deaktiviertem Schalter gesperrt, kein Solo-Reset; keine E-Mail- oder Netz-Umgehung).
      </div>
    </Card>
  );
}

/**
 * Rollen- und 2FA-Schranke für Betreiber-Compliance-Ansichten (fail-closed).
 * @param {any} sitz
 * @returns {{ ok: true } | { ok: false, grund: "rolle" | "zweifaktor", meldung: string }}
 */
export function betreiberGovernanceZugang(sitz) {
  return betreiberZugangPruefen(sitz, { streng2fa: false });
}

function ZugangsSperre({ titel, sub, meldung }) {
  return (
    <div className="c15-bgov-seite">
      <H1 rubrik="Betreiber" sub={sub}>{titel}</H1>
      <Card>
        <div role="alert" className="c15-bgov-fehler">{meldung}</div>
      </Card>
    </div>
  );
}

function betriebGefiltert(betrieb, kennungen) {
  if (!betrieb || !Array.isArray(betrieb.pruefungen)) return null;
  const pruefungen = betrieb.pruefungen.filter((p) => p && kennungen.has(p.kennung));
  if (!pruefungen.length) return null;
  return { ...betrieb, pruefungen };
}

function fehlerText(e, fallback) {
  if (e && e.zweifaktor === "neu-anmelden") {
    return "Für diesen Betreiber-Bereich ist ein zweiter Faktor (2FA) Pflicht. Bitte neu anmelden.";
  }
  return (e && e.message) || fallback;
}

export function BetreiberSicherungen({
  sitz,
  ladeDaten = () => SP.lage(7),
  ladeProtokoll = SP.lageProtokoll,
  ladeWr4 = SP.wr4StatusLesen,
  ladeFreigaben = SP.betreiberFreigabenLesen,
  sendeFreigabe = SP.betreiberFreigabeSenden,
  vorgabeDaten = undefined,
  vorgabeProtokoll = undefined,
  vorgabeWr4 = undefined,
  vorgabeFreigaben = undefined,
} = {}) {
  const zugang = betreiberGovernanceZugang(sitz);
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [protokollDaten, setProtokollDaten] = useState(vorgabeProtokoll === undefined ? null : vorgabeProtokoll);
  const [filter, setFilter] = useState({ tage: 7, art: "sicherung", ausgang: "" });
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);

  const laden = useCallback(async (f = filter) => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const [lage, proto] = await Promise.all([
        ladeDaten(),
        ladeProtokoll({ ...f, zeilen: 100 }),
      ]);
      setDaten(lage || null);
      setProtokollDaten(proto || null);
    } catch (e) {
      setFehler(fehlerText(e, "Sicherungsstatus konnte nicht geladen werden."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten, ladeProtokoll, filter]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden(filter);
  }, [zugang.ok, vorgabeDaten, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) {
    return <ZugangsSperre titel="Sicherungen" sub="Server-Sicherungsstand und Integritätsprüfungen." meldung={zugang.meldung} />;
  }

  const betrieb = daten && daten.meldungen ? betriebGefiltert(daten.meldungen.betrieb, SICHERUNG_PRUEFUNGEN) : null;

  return (
    <div className="c15-bgov-seite" aria-busy={laeuft ? "true" : undefined}>
      <H1
        rubrik="Betreiber"
        sub="Gemeldeter Sicherungsstand des Servers sowie Prüfungen von Ablage, Schlüsseln und Widerrufbuch-Sicherung."
        right={<div className="c15-bgov-aktionen">
          <Pill size="sm">2FA geschützt</Pill>
          <Btn size="sm" disabled={laeuft} onClick={() => laden(filter)}>{laeuft ? "Lädt …" : "Neu laden"}</Btn>
        </div>}
      >
        Sicherungen
      </H1>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}

      {!daten && !fehler && laeuft ? (
        <Leer titel="Sicherungsstatus wird geladen." />
      ) : betrieb ? (
        <BetriebszustandKarte b={betrieb} />
      ) : !fehler ? (
        <Card>
          <CardHead>Sicherungsstand</CardHead>
          <div className="c15-bgov-hinweis">Kein Sicherungsstand vom Server gemeldet (fail-closed: wird nicht als fehlerfrei angenommen).</div>
        </Card>
      ) : null}

      {protokollDaten && (
        <ProtokollInhalt
          d={protokollDaten}
          tage={filter.tage}
          art={filter.art}
          ausgang={filter.ausgang}
          laeuft={laeuft}
          setze={(teil) => setFilter((alt) => ({ ...alt, ...teil }))}
        />
      )}

      <Wr4StatusKarte sitz={sitz} ladeDaten={ladeWr4} vorgabeDaten={vorgabeWr4} />

      <BetreiberFreigabenKarte
        sitz={sitz}
        ladeDaten={ladeFreigaben}
        sendeAktion={sendeFreigabe}
        vorgabeDaten={vorgabeFreigaben}
      />

      <Card>
        <CardHead>Trennung zwischen Server- und Mandantensicherung</CardHead>
        <div className="c15-bgov-hinweis">
          Mandantenbezogene Einzelsicherungen und Wiederherstellungen bleiben auf die Rolle „Leitung“ des jeweiligen Betriebs
          begrenzt (/api/sicherungen). Die Betreiberkonsole zeigt ausschließlich den übergreifenden Server-Sicherungsstatus
          und löst keine mandantenübergreifende Rückspielung aus.
        </div>
      </Card>
    </div>
  );
}

export function BetreiberDatenschutz({
  sitz,
  ladeDaten = () => SP.lage(1),
  ladeDokStatus = SP.betreiberDokStatusLesen,
  sendeDokNotschalter = SP.betreiberDokNotschalterSetzen,
  vorgabeDaten = undefined,
  vorgabeDokStatus = undefined,
} = {}) {
  const zugang = betreiberGovernanceZugang(sitz);
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);

  const laden = useCallback(async () => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const lage = await ladeDaten();
      setDaten(lage || null);
    } catch (e) {
      setFehler(fehlerText(e, "Datenschutzlage konnte nicht geladen werden."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden();
  }, [zugang.ok, vorgabeDaten]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) {
    return <ZugangsSperre titel="Datenschutz" sub="Datenschutzvorfälle, Vertragsdaten, Identitätsklärung und Register." meldung={zugang.meldung} />;
  }

  const vorfaelle = daten && daten.meldungen && Array.isArray(daten.meldungen.vorfaelle) ? daten.meldungen.vorfaelle.filter((v) => v && typeof v === "object") : null;

  return (
    <div className="c15-bgov-seite" aria-busy={laeuft ? "true" : undefined}>
      <H1
        rubrik="Betreiber"
        sub="Zentrale Übersicht für Datenschutzvorfälle (Art. 33 DSGVO), Identitätsklärung, Freigaben, Vertragsdaten und Aufbewahrungsregister."
        right={<div className="c15-bgov-aktionen">
          <Pill size="sm">2FA geschützt</Pill>
          <Btn size="sm" disabled={laeuft} onClick={laden}>{laeuft ? "Lädt …" : "Neu laden"}</Btn>
        </div>}
      >
        Datenschutz
      </H1>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}

      <Card>
        <CardHead right={vorfaelle ? <Pill size="sm" tone={vorfaelle.some((v) => v && (v.status === "erfasst" || v.status === "bewertet")) ? "danger" : "ok"}>{vorfaelle.length} Vorfälle</Pill> : null}>
          Datenschutzvorfälle (Art. 33 DSGVO)
        </CardHead>
        {!vorfaelle && !fehler && laeuft ? (
          <div className="c15-bgov-hinweis">Wird geladen …</div>
        ) : !vorfaelle ? (
          <div className="c15-bgov-hinweis">Keine Vorfallsdaten verfügbar.</div>
        ) : vorfaelle.length === 0 ? (
          <div className="c15-bgov-hinweis">Keine offenen Datenschutzvorfälle vermerkt. Erfassung und Fortschreibung erfolgen unter „Meldungen“.</div>
        ) : vorfaelle.filter(Boolean).map((v, i) => (
          <div key={v.id || `vorfall-${v.kenntnis || ""}-${i}`} className="c15-bgov-zeile">
            <Pill size="sm" tone={["erfasst", "bewertet"].includes(v.status) ? "danger" : undefined}>
              {VORFALL_STAND[v.status] || v.status}
            </Pill>
            <span>Kenntnis: {String(v.kenntnis || "—").slice(0, 16)}</span>
          </div>
        ))}
      </Card>

      <Identitaetsklaerung />
      <PilotDublettenKarte sitz={sitz} />
      <LohnfreigabeFreigaben />
      <VertragsdatenKarte />
      <RegelregisterKarte />
      <BetreiberDokStatus
        sitz={sitz}
        ladeDaten={ladeDokStatus}
        sendeNotschalter={sendeDokNotschalter}
        vorgabeDaten={vorgabeDokStatus}
      />
      <BetreiberKiLoeschkontrolle
        sitz={sitz}
        ladeDaten={SP.kiLoeschkontrolleUebersicht}
        sendeAnfrage={SP.kiLoeschkontrolleAnfrage}
        sendeNachweis={SP.kiLoeschkontrolleNachweis}
        sendeWiederfreigabe={SP.kiLoeschkontrolleWiederfreigabe}
        exportiere={kiLoeschkontrolleHerunterladen}
      />
    </div>
  );
}

export function BetreiberLoeschbuch({
  sitz,
  ladeDaten = () => SP.lage(30),
  ladeProtokoll = SP.lageProtokoll,
  ladeS9Vorlage = SP.s9ErstfreigabeVorlageLaden,
  vorgabeDaten = undefined,
  vorgabeProtokoll = undefined,
  vorgabeS9Vorlage = undefined,
} = {}) {
  const zugang = betreiberGovernanceZugang(sitz);
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [protokollDaten, setProtokollDaten] = useState(vorgabeProtokoll === undefined ? null : vorgabeProtokoll);
  const [filter, setFilter] = useState({ tage: 30, art: "loeschbuch", ausgang: "" });
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);

  const laden = useCallback(async (f = filter) => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const [lage, proto] = await Promise.all([
        ladeDaten(),
        ladeProtokoll({ ...f, zeilen: 100 }),
      ]);
      setDaten(lage || null);
      setProtokollDaten(proto || null);
    } catch (e) {
      setFehler(fehlerText(e, "Löschbuch-Status konnte nicht geladen werden."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten, ladeProtokoll, filter]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden(filter);
  }, [zugang.ok, vorgabeDaten, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok) {
    return <ZugangsSperre titel="Löschbuch" sub="Prüfstatus des Löschbuchs, Löschlaufs und des Aufbewahrungsregisters." meldung={zugang.meldung} />;
  }

  const betrieb = daten && daten.meldungen ? betriebGefiltert(daten.meldungen.betrieb, LOESCHBUCH_PRUEFUNGEN) : null;
  const loeschwirkungFreigegeben = daten && daten.loeschwirkung && daten.loeschwirkung.freigegeben === true;

  return (
    <div className="c15-bgov-seite" aria-busy={laeuft ? "true" : undefined}>
      <H1
        rubrik="Betreiber"
        sub="Status von Löschbuch, Löschlauf, Widerrufbüchern und Aufbewahrungsregister (ohne personenbezogene Inhalte)."
        right={<div className="c15-bgov-aktionen">
          <Pill size="sm" tone={loeschwirkungFreigegeben ? "warn" : undefined}>
            {loeschwirkungFreigegeben ? "Löschwirkung freigegeben" : "Löschwirkung gesperrt"}
          </Pill>
          <Pill size="sm">2FA geschützt</Pill>
          <Btn size="sm" disabled={laeuft} onClick={() => laden(filter)}>{laeuft ? "Lädt …" : "Neu laden"}</Btn>
        </div>}
      >
        Löschbuch
      </H1>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}

      {!daten && !fehler && laeuft ? (
        <Leer titel="Löschbuch-Status wird geladen." />
      ) : betrieb ? (
        <BetriebszustandKarte b={betrieb} />
      ) : !fehler ? (
        <Card>
          <CardHead>Löschbuch und Löschlauf</CardHead>
          <div className="c15-bgov-hinweis">Kein Prüfstand für Löschbuch oder Löschlauf vom Server gemeldet.</div>
        </Card>
      ) : null}

      <RegelregisterKarte />

      <S9BetreiberUebersicht
        sitz={sitz}
        ladeDaten={ladeS9Vorlage}
        vorgabeDaten={vorgabeS9Vorlage}
      />

      {protokollDaten && (
        <ProtokollInhalt
          d={protokollDaten}
          tage={filter.tage}
          art={filter.art}
          ausgang={filter.ausgang}
          laeuft={laeuft}
          setze={(teil) => setFilter((alt) => ({ ...alt, ...teil }))}
        />
      )}
    </div>
  );
}
