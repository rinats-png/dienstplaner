/* Crystal 1.5 — AutomatikEinstellungen (P0-A § 4.3, P0-C § 6.6)
   Gebündelter Opt-in-Bereich in verwaltung -> einstellungen.
   Nur org.edit (nicht Demo) darf ändern; Planung liest; andere Rollen erhalten null.
   Speichert Planer-Modus ausschließlich über kiSteuerung (Default konservativ: knopfdruck / deaktiviert). */
import { useState, useEffect, useMemo } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Seg, Schalter, Pill, Btn, Field, Inp } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import { zugangsdaten } from "../../speicher.js";
import { auswertungAn } from "../../lib/auswertung-schalter.js";
import { heute as heuteTag } from "../../lib/datum.js";
import { reifeFuerMonat } from "../planungsreife.jsx";
import { reifePunkteFuerAnzeige, sprungAusfuehren } from "../../lib/planungsreife-konfig.js";
import { kiSteuerungLesen, kiSteuerungUnlesbar } from "../../../server/lib/ki-steuerung.mjs";
import "../../crystal15/automatisierung-ui.css";

const MODI = [
  { id: "deaktiviert", label: "Deaktiviert" },
  { id: "knopfdruck", label: "Knopfdruck" },
  { id: "automatisch", label: "Automatisch" },
];

function leseGespeichert(m) {
  const einst = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {};
  const ak = einst.ausfallkette && typeof einst.ausfallkette === "object" ? einst.ausfallkette : {};
  let ki = null;
  let unlesbar = false;
  try {
    unlesbar = kiSteuerungUnlesbar(einst);
    ki = unlesbar ? null : kiSteuerungLesen(einst);
  } catch {
    unlesbar = true;
    ki = null;
  }
  const schalterAn = !!(ki && ki.planerSchalter && ki.planerSchalter.an === true);
  const rohModus = ki && ki.planerModus && !ki.planerModusUngueltig ? ki.planerModus.modus : null;
  const modus = !schalterAn || rohModus === "aus" ? "deaktiviert" : rohModus === "automatisch" ? "automatisch" : "knopfdruck";
  const sperrGruende = [];
  if (unlesbar) {
    sperrGruende.push("Die Intelligence-Steuerung ist nicht lesbar (fail-closed gesperrt).");
  } else {
    const pauseAktiv = !!(
      ki && (
        ki.pauseUngueltig || (ki.pause && ki.pause.aktiv === true)
        || ki.leitungPauseUngueltig || (ki.leitungPause && ki.leitungPause.aktiv === true)
        || ki.systemSperreUngueltig || (ki.systemSperre && ki.systemSperre.aktiv === true)
      )
    );
    if (pauseAktiv) {
      sperrGruende.push("Eine Pause oder Systemsperre ist in der Intelligence-Steuerung aktiv.");
    }
    if (!ki || !ki.betrieb || ki.betrieb.an !== true) {
      sperrGruende.push("Der Hauptschalter der Intelligence-Steuerung ist aus.");
    }
    if (!ki || !ki.betriebsratFrage) {
      sperrGruende.push("Die Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung ist noch offen.");
    } else if (
      ki.betriebsratFrage.antwort === "ja"
      && !((ki.leitungPause && ki.leitungPause.aktiv === false) || (ki.pause && ki.pause.aktiv === false))
    ) {
      sperrGruende.push("Bei bejahter Vertretung bleibt der Planer gesperrt, bis die Leitung die Pause ausdrücklich aufhebt.");
    }
  }
  const freigabeRef = typeof ak.freigabeRef === "string" ? ak.freigabeRef.trim() : "";
  const zustellpruefungOk = ak.zustellpruefungOk === true;
  const zustellpruefungRef = typeof ak.zustellpruefungRef === "string" ? ak.zustellpruefungRef.trim() : "";
  const zustellpruefungAm = typeof ak.zustellpruefungAm === "string" ? ak.zustellpruefungAm.trim() : "";
  const zustellpruefungVollstaendig = zustellpruefungOk && zustellpruefungRef.length > 0 && zustellpruefungAm.length > 0;
  const ausfallketteGespeichertAn = ak.an === true;
  const ausfallketteAn = ausfallketteGespeichertAn && freigabeRef.length > 0 && zustellpruefungVollstaendig;
  return {
    modus,
    notfallParallel: ak.notfallParallel === true,
    ausfallketteAn,
    ausfallketteGespeichertAn,
    freigabeRef,
    zustellpruefungOk,
    zustellpruefungRef,
    zustellpruefungAm,
    zustellpruefungVollstaendig,
    unlesbar,
    sperrGruende,
  };
}

export function AutomatikEinstellungen({ sitz, akt, gehZu = null }) {
  const m = sitz && sitz.mandant;
  const istDemo = !!(sitz && sitz.demo === true) || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const darfBearbeiten = darf(sitz, "org.edit") && !istDemo;
  const darfLesen = darfBearbeiten
    || (istDemo && darf(sitz, "org.edit"))
    || (sitz && sitz.person && sitz.person.rolle === "planer");
  const stand = leseGespeichert(m);
  /* Vom Server gemeldet (GET /api/bestand `ausfallketteMaster`, nur Leitung/Planung); fehlt die Angabe, gilt der Master als aus. */
  const ausfallketteMaster = auswertungAn("ausfallketteMaster");
  const [modus, setModus] = useState(stand.modus);
  const [notfallParallel, setNotfallParallel] = useState(stand.notfallParallel);
  const [ausfallketteAn, setAusfallketteAn] = useState(stand.ausfallketteAn);
  const [freigabeRef, setFreigabeRef] = useState(stand.freigabeRef);
  const [zustellpruefungOk, setZustellpruefungOk] = useState(stand.zustellpruefungOk);
  const [zustellpruefungRef, setZustellpruefungRef] = useState(stand.zustellpruefungRef);
  const [zustellpruefungAm, setZustellpruefungAm] = useState(stand.zustellpruefungAm);
  const [hinweis, setHinweis] = useState("");
  const [laeuft, setLaeuft] = useState(false);

  const luecken = useMemo(() => {
    if (!m || !darfLesen) return { eintraege: [], gesamt: 0, weitere: 0, konfigFehlerAnzahl: 0 };
    const heute = heuteTag();
    let reife = null;
    try { reife = reifeFuerMonat(m, heute.slice(0, 7), heute).reife; } catch { reife = null; }
    return reifePunkteFuerAnzeige(reife, m, { max: 6 });
  }, [m, darfLesen]);

  useEffect(() => {
    setModus(stand.modus);
    setNotfallParallel(stand.notfallParallel);
    setAusfallketteAn(stand.ausfallketteAn);
    setFreigabeRef(stand.freigabeRef);
    setZustellpruefungOk(stand.zustellpruefungOk);
    setZustellpruefungRef(stand.zustellpruefungRef);
    setZustellpruefungAm(stand.zustellpruefungAm);
  }, [stand.modus, stand.notfallParallel, stand.ausfallketteAn, stand.freigabeRef,
    stand.zustellpruefungOk, stand.zustellpruefungRef, stand.zustellpruefungAm]);

  if (!m || !darfLesen) return null;

  const speichern = async (teil, rollback, okText = null) => {
    if (!darfBearbeiten || laeuft) return;
    if (stand.unlesbar && (teil.modus !== undefined || teil.planerGewichte !== undefined)) {
      if (rollback) rollback();
      setHinweis("Die Intelligence-Steuerung ist nicht lesbar. Es wird nichts geändert.");
      return;
    }
    if (!akt || typeof akt.setzeAutomatisierung !== "function") {
      if (rollback) rollback();
      setHinweis("Speicherweg ist in dieser Ansicht nicht verbunden.");
      return;
    }
    setLaeuft(true);
    try {
      const res = await akt.setzeAutomatisierung(teil);
      if (res && res.ok === false) {
        if (rollback) rollback();
        setHinweis(res.text || "Die Änderung wurde vom Server nicht übernommen.");
      } else if (okText) {
        setHinweis(okText);
      } else if ((teil.modus === "automatisch" || teil.modus === "knopfdruck") && stand.sperrGruende.length > 0) {
        const pflichtZusatz = teil.modus === "automatisch" && luecken.gesamt > 0
          ? " Zudem sind offene Pflichtangaben noch unvollständig."
          : "";
        setHinweis(`Vorgemerkt, aber noch gesperrt (Wirksam jetzt: AUS): ${stand.sperrGruende.join(" ")}${pflichtZusatz}`);
      } else if (teil.modus === "automatisch" && luecken.gesamt > 0) {
        setHinweis("Änderung an den Server übergeben. Automatische Entwürfe entstehen erst, wenn alle offenen Pflichtangaben vollständig festgelegt sind.");
      } else {
        setHinweis("Änderung an den Server übergeben.");
      }
    } catch {
      if (rollback) rollback();
      setHinweis("Die Änderung konnte nicht gespeichert werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const kontrollenGesperrt = !darfBearbeiten || laeuft;
  const planerGesperrt = stand.sperrGruende.length > 0;
  const refSauber = freigabeRef.trim();
  const zpRefSauber = zustellpruefungRef.trim();
  const zpAmSauber = zustellpruefungAm.trim();
  const zpOkBereit = zustellpruefungOk && zpRefSauber.length > 0 && zpAmSauber.length > 0;

  return (
    <CrystalKarte className="p0-karte" aria-label="Automatisierungseinstellungen">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Automatisierung (Opt-in)</h2>
          <p className="p0-unter">
            Steuert autonome Dienstplanung und Ausfall-Nachbesetzung. Bestehende Betriebe bleiben bis zur ausdrücklichen Freigabe deaktiviert.
          </p>
        </div>
        <Pill tone={planerGesperrt && modus !== "deaktiviert" ? "warn" : modus === "automatisch" ? "accent" : modus === "knopfdruck" ? "warn" : "neutral"} size="sm">
          {planerGesperrt && modus !== "deaktiviert"
            ? "Vorgemerkt (AUS)"
            : modus === "automatisch" ? "Automatisch" : modus === "knopfdruck" ? "Knopfdruck" : "Deaktiviert"}
        </Pill>
      </div>

      {istDemo && (
        <div className="p0-einlass" role="note" data-testid="automatik-demo-hinweis">
          <Pill tone="warn" size="sm">● Nur Lesen (Demo)</Pill>
          <p className="p0-hinweis" style={{ marginTop: 6 }}>
            Im Demo-Modus sind alle Automatisierungseinstellungen gesperrt und können nicht geändert werden.
          </p>
        </div>
      )}

      <div className="p0-einlass">
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Planungsmodus</div>
        <Seg
          value={modus}
          options={MODI}
          disabled={kontrollenGesperrt}
          onChange={(v) => {
            if (kontrollenGesperrt) return;
            const vorher = modus;
            setModus(v);
            speichern({ modus: v }, () => setModus(vorher));
          }}
        />
        {!darfBearbeiten && !istDemo && (
          <p className="p0-hinweis" style={{ marginTop: 8 }}>Nur die Leitung darf diesen Modus ändern.</p>
        )}
      </div>

      {planerGesperrt && (
        <div className="p0-einlass" role="status" aria-live="polite" data-testid="automatik-ki-blocker">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
            <Pill tone="warn" size="sm"><span aria-hidden="true">◆ </span>Wirksam jetzt: AUS</Pill>
            <b style={{ fontSize: 13.5 }}>Planer durch Intelligence-Steuerung gesperrt</b>
          </div>
          <ul className="p0-hinweis" style={{ margin: 0, paddingLeft: 18 }}>
            {stand.sperrGruende.map((grund, i) => (
              <li key={i}>{grund}</li>
            ))}
          </ul>
          <p className="p0-hinweis" style={{ marginTop: 6 }}>
            Der Planungsmodus wird gespeichert, wirkt aber erst, sobald Hauptschalter, Vertretungsfrage und eventuelle Pausen in der Intelligence-Steuerung freigegeben sind.
          </p>
        </div>
      )}

      <div className="p0-einlass" role="region" aria-label="Automatische Ausfallkette (Betriebs-Opt-in)" data-testid="automatik-ausfallkette">
        <div className="p0-kopf" style={{ marginBottom: 8 }}>
          <div className="p0-zeile-text">
            <b>Automatische Ausfallkette (Betriebs-Opt-in)</b>
            <small>
              Betriebs-Opt-in: {stand.ausfallketteAn
                ? "aktiv"
                : stand.ausfallketteGespeichertAn
                  ? (!stand.freigabeRef ? "aus (Freigabereferenz fehlt)" : "aus (Zustellprüfung offen)")
                  : "aus"}.
              {" "}Server-Master-Schalter <code>CENTRIC_AUSFALLKETTE_AN</code> (Betreiber): {ausfallketteMaster ? "an" : "aus"}.
              {" "}{ausfallketteMaster
                ? "Der Opt-in wirkt, sobald Freigabereferenz und Zustellprüfung dokumentiert sind."
                : "Solange er aus ist, bleibt der Opt-in gespeichert, die Kette startet und versendet aber nichts."}
            </small>
          </div>
          <Schalter
            an={ausfallketteAn}
            disabled={kontrollenGesperrt}
            label="Automatische Ausfallkette für diesen Betrieb aktivieren"
            onChange={() => {
              if (kontrollenGesperrt) return;
              const vorher = ausfallketteAn;
              const naechst = !ausfallketteAn;
              if (naechst) {
                if (!refSauber) {
                  setHinweis("Aktivierung abgelehnt: Bitte zuerst eine nicht-leere Freigabereferenz (freigabeRef) eintragen.");
                  return;
                }
                if (!zpOkBereit) {
                  setHinweis("Aktivierung abgelehnt: Bitte zuerst die technische Zustellprüfung (Bestätigung, Datum und Referenz) dokumentieren.");
                  return;
                }
                setAusfallketteAn(true);
                speichern(
                  {
                    ausfallketteAn: true,
                    freigabeRef: refSauber,
                    zustellpruefungOk: true,
                    zustellpruefungRef: zpRefSauber,
                    zustellpruefungAm: zpAmSauber,
                  },
                  () => setAusfallketteAn(vorher),
                  "Ausfallkette-Opt-in gespeichert. Wirksam nur, wenn auch der Server-Master-Schalter CENTRIC_AUSFALLKETTE_AN durch den Betreiber aktiviert ist.",
                );
              } else {
                setAusfallketteAn(false);
                speichern(
                  { ausfallketteAn: false },
                  () => setAusfallketteAn(vorher),
                  "Ausfallkette-Opt-in deaktiviert.",
                );
              }
            }}
          />
        </div>
        <Field
          label="Freigabereferenz (Pflicht zum Aktivieren)"
          hint="Eindeutiger Verweis auf die interne Freigabe (z. B. Protokoll- oder Beschlussnummer). Einschalten nur mit nicht-leerer Referenz; Ausschalten ist jederzeit sofort möglich."
        >
          <Inp
            id="ausfallkette-freigabe-ref"
            type="text"
            value={freigabeRef}
            disabled={kontrollenGesperrt}
            placeholder="z. B. BR-2026-042"
            onChange={(e) => setFreigabeRef(e.target.value)}
          />
        </Field>
        <div className="p0-einlass" style={{ marginTop: 10 }} data-testid="automatik-zustellpruefung">
          <div className="p0-kopf" style={{ marginBottom: 8 }}>
            <div className="p0-zeile-text">
              <b>Technische Zustellprüfung (Pflicht vor Opt-in)</b>
              <small>
                Status: {stand.zustellpruefungVollstaendig ? "dokumentiert" : "offen"}.
                {" "}Ohne bestätigte Zustellprüfung (E-Mail/Push) mit Datum und Referenz bleibt die Ausfallkette gesperrt.
              </small>
            </div>
            <Schalter
              an={zustellpruefungOk}
              disabled={kontrollenGesperrt}
              label="Technische Zustellprüfung bestanden"
              onChange={() => {
                if (kontrollenGesperrt) return;
                const naechst = !zustellpruefungOk;
                setZustellpruefungOk(naechst);
                if (naechst && !zpAmSauber) setZustellpruefungAm(heuteTag());
              }}
            />
          </div>
          <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
            <Field label="Prüfdatum (JJJJ-MM-TT oder ISO)" hint="Zeitpunkt der letzten erfolgreichen Zustellprüfung.">
              <Inp
                id="ausfallkette-zp-am"
                type="text"
                value={zustellpruefungAm}
                disabled={kontrollenGesperrt}
                placeholder="z. B. 2026-12-22"
                onChange={(e) => setZustellpruefungAm(e.target.value)}
              />
            </Field>
            <Field label="Prüfreferenz (Pflicht)" hint="Beleg- oder Ticketnummer der Zustellprüfung.">
              <Inp
                id="ausfallkette-zp-ref"
                type="text"
                value={zustellpruefungRef}
                disabled={kontrollenGesperrt}
                placeholder="z. B. ZP-2026-01"
                onChange={(e) => setZustellpruefungRef(e.target.value)}
              />
            </Field>
          </div>
        </div>
        {darfBearbeiten && ausfallketteAn && (
          refSauber !== stand.freigabeRef
          || zpRefSauber !== stand.zustellpruefungRef
          || zpAmSauber !== stand.zustellpruefungAm
          || zustellpruefungOk !== stand.zustellpruefungOk
        ) && (
          <div style={{ marginTop: 8 }}>
            <Btn
              size="sm"
              kind="quiet"
              disabled={kontrollenGesperrt}
              onClick={() => {
                if (!refSauber) {
                  setHinweis("Die Freigabereferenz darf im aktiven Zustand nicht leer sein. Bitte zuerst die Ausfallkette deaktivieren.");
                  return;
                }
                if (!zpOkBereit) {
                  setHinweis("Im aktiven Zustand muss die technische Zustellprüfung dokumentiert bleiben.");
                  return;
                }
                speichern(
                  {
                    ausfallketteAn: true,
                    freigabeRef: refSauber,
                    zustellpruefungOk: true,
                    zustellpruefungRef: zpRefSauber,
                    zustellpruefungAm: zpAmSauber,
                  },
                  null,
                  "Freigabe- und Prüfdaten aktualisiert.",
                );
              }}
            >
              Referenz aktualisieren
            </Btn>
          </div>
        )}
      </div>

      <div className="p0-zeile">
        <div className="p0-zeile-text">
          <b>Notfall-Parallelausschreibung</b>
          <small>
            Sendet bei dringenden Lücken zeitgleich mehrere Anfragen (nur wirksam bei explizitem Betriebsschalter „Ausfallkette aktiv“: {stand.ausfallketteAn ? "aktiv" : "aus"}).
          </small>
        </div>
        <Schalter
          an={notfallParallel}
          disabled={kontrollenGesperrt}
          label="Notfall-Parallelausschreibung erlauben"
          onChange={() => {
            if (kontrollenGesperrt) return;
            const vorher = notfallParallel;
            const naechst = !notfallParallel;
            setNotfallParallel(naechst);
            speichern({ notfallParallel: naechst }, () => setNotfallParallel(vorher));
          }}
        />
      </div>

      {luecken.eintraege.length > 0 && (
        <div className="p0-einlass" role="region" aria-label="Offene Pflichtangaben für die automatische Planung">
          <div style={{ fontSize: 13.5, fontWeight: 620, marginBottom: 6 }}>
            Voraussetzungen noch unvollständig ({luecken.gesamt})
          </div>
          <p className="p0-hinweis" style={{ marginBottom: 10 }}>
            Es werden keine Standardwerte still vorausgesetzt. Fehlende oder ungültige Angaben können hier direkt geöffnet und festgelegt werden.
          </p>
          <ul className="p0-liste">
            {luecken.eintraege.map((e) => {
              const erlaubt = darf(sitz, e.sprung.recht);
              return (
                <li key={e.id} className="p0-zeile" data-prio={e.prioritaet}>
                  <div className="p0-zeile-text">
                    <div className="p0-zeile-meta">
                      <Pill tone={e.prioritaet === "kritisch" ? "danger" : e.prioritaet === "hoch" ? "warn" : "neutral"} size="sm">
                        <span aria-hidden="true">{e.prioritaet === "kritisch" ? "▲ " : e.prioritaet === "hoch" ? "◆ " : "● "}</span>
                        {e.prioritaet === "kritisch" ? "Kritisch" : e.prioritaet === "hoch" ? "Wichtig" : "Hinweis"}
                      </Pill>
                      <span className="p0-feldtag">Feld: {e.sprung.feldLabel}</span>
                    </div>
                    <b>{e.text}</b>
                    {e.detail && <small>{e.detail}</small>}
                  </div>
                  <div className="p0-zeile-aktion">
                    {gehZu && erlaubt ? (
                      <Btn
                        size="sm"
                        kind={e.prioritaet === "kritisch" ? "primary" : "quiet"}
                        aria-label={`${e.sprung.label}: ${e.sprung.feldLabel}`}
                        onClick={() => sprungAusfuehren(gehZu, e.sprung)}
                      >
                        {e.sprung.label}
                      </Btn>
                    ) : !erlaubt ? (
                      <span className="p0-zeile-rechtehinweis">Änderung durch die Leitung</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {luecken.weitere > 0 && (
            <p className="p0-hinweis" style={{ marginTop: 8 }}>
              Und {luecken.weitere} weitere{luecken.weitere === 1 ? "r Punkt" : " Punkte"} vor der vollständigen Planung.
            </p>
          )}
        </div>
      )}

      <CrystalHinweisKompakt titel="Schutz veröffentlichter Pläne & Datenschutz" detailsLabel="Mehr erfahren">
        Automatische Läufe erzeugen ausschließlich Entwürfe und verändern keine veröffentlichten Pläne oder manuellen Fixierungen.
        Anfragen an Beschäftigte enthalten weder Namen noch Grund einer ausgefallenen Person.
      </CrystalHinweisKompakt>

      {hinweis && (
        <p className="p0-hinweis" role="status" aria-live="polite">{hinweis}</p>
      )}
    </CrystalKarte>
  );
}
