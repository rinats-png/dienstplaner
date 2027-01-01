/* ==========================================================================
   BE-18 / BE-19: Exportverlängerung (0–14 Tage) & Mitnahmefristen (ID 04.04, 72)

   Crystal-Karte für `datenmitnahme.jsx` sowie zur direkten Weiterverwendung
   in Betreiber-Detailansichten nach Merge von #218/#221.
   - Betreiber mit zweitem Faktor (ohne Demo/Sonderzugang): Vertragsstand laden,
     `mitnahmeTermine`, `exportVerlaengerungZugriff`, Fristen (Nr. 70) und
     Benachrichtigungsplan (rein lesend) einsehen sowie einmalige
     Exportverlängerung (0–14 ganze Tage) verbindlich über POST /api/vertrag-aendern
     mit frischem Einmalcode speichern.
   - Betriebsleitung / Kundenrolle: transparente Nur-Lesen-Information zu den
     Exportfristen (optional mit Vertragsunterlagen-Status, sofern der Server
     `vertragsunterlagen` freigibt). Keine vorgetäuschten Anträge oder Löschungen.
   - Demo / Sonderzugänge / Betreiber ohne 2FA: klarer Hinweis ohne Netzaufruf.
   ========================================================================== */

import { useState, useEffect, useCallback, useRef } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { fDatum, heute } from "../lib/datum.js";
import { CODEFELD } from "../lib/eingabefelder.js";
import { C } from "../farben.js";
import { Card, CardHead, Lab, Btn, Field, Inp, Sel, Pill } from "../ui/bausteine.jsx";
import { Hinweisband, NUM } from "../gestalt/ansichten.jsx";
import {
  EXPORT_REGULAER_TAGE,
  EXPORT_VERLAENGERUNG_MAX_TAGE,
  EXPORT_VERLAENGERUNG_STATUS,
  LOESCHZIEL_TAG,
  VERTRAG_STATUS_TEXT,
  VERTRAGS_EREIGNIS_TEXT,
  BENACHR_STATUS_TEXT,
  BENACHR_ROLLE_TEXT,
  BENACHR_KANAL_TEXT,
  datumGueltig,
  kennungGueltig,
  entscheidungVorhanden,
  letztesHistorienDatum,
  exportverlaengerungEingabePruefen,
  exportverlaengerungSicht,
  vertraegeListeLaden,
  vertragExportStandLaden,
  exportverlaengerungEntscheiden,
  vertragsBenachrichtigungenStatusLaden,
} from "../lib/datenmitnahme-exportverlaengerung.js";

const S9_STANDARD =
  "Das Vertragsende löst keine automatische Löschung aus. Welche Frist danach gilt (S-9), ist eine rechtliche Prüfung und keine Festlegung dieser Ansicht.";

const datumAnzeige = (wert) => (datumGueltig(wert) ? fDatum(wert) : "—");
const statusText = (s) => (s && VERTRAG_STATUS_TEXT[s]) || s || "unbekannt";

const benachrTon = (status) => {
  if (status === "zugestellt") return "ok";
  if (status === "unzustellbar" || status === "nicht_erreichbar") return "danger";
  if (status === "gesperrt" || status === "kein_vollzug" || status === "datum_fehlt") return "warn";
  return "neutral";
};

function fristenZeilenAusMitnahme(termine) {
  if (!termine || typeof termine !== "object") return [];
  return [
    { id: "eingang", label: "Kündigungseingang", datum: termine.eingang, hinweis: "Aus dem aktuellen Kündigungsvorgang." },
    { id: "ende", label: "Vertragsende (Tag 0)", datum: termine.ende, hinweis: "Reguläre Nutzung endet; Lesen und Export vorgesehen." },
    { id: "erinnerung14", label: "Erinnerung Datenmitnahme (14 Tage vor Exportende)", datum: termine.erinnerung14, hinweis: "Berechnet nur aus bestätigten Verlängerungstagen." },
    { id: "erinnerung3", label: "Letzte Export-Erinnerung (3 Tage vor Exportende)", datum: termine.erinnerung3, hinweis: "Berechnet nur aus bestätigten Verlängerungstagen." },
    { id: "exportEnde", label: "Ende des Exportfensters", datum: termine.exportEnde, hinweis: "30 Tage regulär zuzüglich bestätigter Verlängerung." },
    { id: "vorwarnung", label: "Löschwarnung bei zulässigem Zieltermin", datum: termine.vorwarnung, hinweis: "Nur bei belegter Zulässigkeit zum Zieltermin. Sonst sieben Tage vor dem verschobenen zulässigen Termin." },
    { id: "loeschziel", label: `Zieltermin Löschprüfung (Tag ${LOESCHZIEL_TAG})`, datum: termine.loeschziel, hinweis: "Zieltermin — belegt keine erfolgte Löschung." },
  ];
}

function MitnahmeTermineBlock({ termine, genehmigteTage, zugriff, folge, fristen }) {
  const zeilen = fristenZeilenAusMitnahme(termine);
  const tageWert = Number.isInteger(genehmigteTage) && genehmigteTage >= 0 && genehmigteTage <= EXPORT_VERLAENGERUNG_MAX_TAGE
    ? genehmigteTage : 0;
  const loeschHinweis = (folge && typeof folge.hinweis === "string" && folge.hinweis.trim())
    ? folge.hinweis.trim() : S9_STANDARD;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Pill size="sm" tone={tageWert > 0 ? "ok" : "neutral"}>
          <span style={NUM}>{tageWert} {tageWert === 1 ? "Tag" : "Tage"} bestätigte Verlängerung</span>
        </Pill>
        {zugriff && zugriff.imVerlaengertenExport === true && (
          <Pill size="sm" tone="warn">Im verlängerten Exportfenster (nur Lesen & Export)</Pill>
        )}
        <Pill size="sm" tone="neutral">Keine automatische Löschung</Pill>
      </div>

      {zeilen.length > 0 ? (
        <div role="region" aria-label="Termine für Datenmitnahme und Exportfenster" style={{ overflowX: "auto" }}>
          <table className="raster" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.lineSoft}`, textAlign: "left" }}>
                <th style={{ padding: "8px 10px 8px 0", fontWeight: 600 }}>Meilenstein</th>
                <th style={{ padding: "8px 10px", fontWeight: 600, whiteSpace: "nowrap" }}>Datum</th>
                <th style={{ padding: "8px 0 8px 10px", fontWeight: 600 }}>Einordnung</th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.id} data-mitnahme-termin={z.id} style={{ borderBottom: `1px solid ${C.lineSoft}` }}>
                  <td style={{ padding: "8px 10px 8px 0", fontWeight: 500 }}>{z.label}</td>
                  <td style={{ padding: "8px 10px", whiteSpace: "nowrap", ...NUM }}>{datumAnzeige(z.datum)}</td>
                  <td style={{ padding: "8px 0 8px 10px", color: C.dim }}>{z.hinweis}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div role="note" style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Derzeit liegen keine berechenbaren Mitnahmetermine vor (erst nach hinterlegtem Vertragsende im Kündigungsvorgang verfügbar).
        </div>
      )}

      {zugriff && typeof zugriff === "object" && (
        <div className="karte-still" style={{ padding: "12px 14px", borderRadius: "var(--r)", fontSize: 13, lineHeight: 1.55, display: "grid", gap: 4 }}>
          <Lab>Zugriffsrahmen für das Exportfenster</Lab>
          <div>
            Modus: {zugriff.imVerlaengertenExport ? "Nur Lesen und Export (Schreibzugriffe gesperrt)" : "Kein aktives verlängertes Exportfenster"}
            {datumGueltig(zugriff.exportEnde) ? ` · Exportende: ${datumAnzeige(zugriff.exportEnde)}` : ""}
          </div>
          <div style={{ color: C.dim }}>
            Keine neue Aktivierung · Keine Gebühr · Keine automatische Vollausgabe.
          </div>
        </div>
      )}

      <div role="note" data-s9-hinweis="" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        {loeschHinweis}
      </div>

      {fristen && Array.isArray(fristen.termine) && fristen.termine.length > 0 && (
        <details style={{ fontSize: 13, lineHeight: 1.55 }}>
          <summary style={{ cursor: "pointer", fontWeight: 550 }}>
            Vergleichsübersicht nach Vertragsende (Entwurfsfassung Nr. 70)
          </summary>
          <ul aria-label="Historische Vergleichsfristen" style={{ margin: "8px 0 4px", paddingLeft: 20, display: "grid", gap: 3 }}>
            {fristen.termine.map((t) => (
              <li key={t.tag} style={NUM}>
                Tag {t.tag}, {datumAnzeige(t.datum)}: {t.text}{t.erreicht ? " (Termin erreicht — löst nichts automatisch aus)" : ""}
              </li>
            ))}
          </ul>
          {fristen.hinweis && <div style={{ color: C.dim, marginTop: 4 }}>{fristen.hinweis}</div>}
        </details>
      )}
    </div>
  );
}

function BenachrichtigungenBlock({ stand, fehler, nichtAusgerollt, laedt, onNeuLaden }) {
  return (
    <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 16, display: "grid", gap: 10 }} data-vertragsbenachrichtigungen="">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Lab>Geplante Vertragsbenachrichtigungen (nur Lesestatus, BE-18/19)</Lab>
        <Btn size="sm" kind="quiet" type="button" disabled={laedt} aria-busy={laedt ? "true" : undefined} onClick={onNeuLaden}>
          {laedt ? "Lädt …" : "Status aktualisieren"}
        </Btn>
      </div>

      {nichtAusgerollt ? (
        <Hinweisband ton="info" role="note">
          Der Status-Endpunkt für Vertragsbenachrichtigungen (<code>/zustellung/vertragsbenachrichtigungen</code>) ist auf diesem Server
          derzeit nicht freigeschaltet oder noch nicht ausgerollt (404).
        </Hinweisband>
      ) : fehler ? (
        <Hinweisband ton="warn" role="alert">
          Status der Vertragsbenachrichtigungen nicht geladen: {fehler}
        </Hinweisband>
      ) : stand ? (
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Pill size="sm" tone="neutral">
              {stand.versandAktiv === true ? "Versand freigegeben" : "Automatischer Versand deaktiviert"}
            </Pill>
            <Pill size="sm" tone="neutral">
              {stand.loeschlaufAktiv === true ? "Löschlauf aktiv" : "Automatischer Löschlauf deaktiviert"}
            </Pill>
          </div>

          {Array.isArray(stand.eintraege) && stand.eintraege.length > 0 ? (
            <ul aria-label="Geplante Vertragsbenachrichtigungen" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
              {stand.eintraege.map((e, idx) => (
                <li
                  key={e.schluessel || `vb-${idx}`}
                  className="karte-still"
                  style={{
                    padding: "9px 12px",
                    borderRadius: "var(--r)",
                    display: "flex",
                    gap: 10,
                    alignItems: "center",
                    flexWrap: "wrap",
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ fontWeight: 550, flex: "1 1 220px" }}>
                    {VERTRAGS_EREIGNIS_TEXT[e.ereignis] || e.ereignis}
                  </span>
                  <span style={{ color: C.dim }}>
                    {BENACHR_ROLLE_TEXT[e.empfaengerRolle] || e.empfaengerRolle} · {BENACHR_KANAL_TEXT[e.kanal] || e.kanal}
                  </span>
                  <span style={NUM}>{datumAnzeige(e.faelligAm)}</span>
                  <Pill size="sm" tone={benachrTon(e.status)}>
                    {BENACHR_STATUS_TEXT[e.status] || e.status}
                  </Pill>
                  {e.ereignis === "loeschung_bestaetigt" && e.loeschNachweisVollzogen !== true && (
                    <span style={{ color: C.dim, width: "100%" }}>
                      Kein Löschvollzug belegt — eine erfolgte Löschung wird aus keinem Termin abgeleitet.
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div role="note" style={{ fontSize: 13, color: C.dim }}>
              Für diesen Betrieb sind derzeit keine Vertragsbenachrichtigungen eingetragen.
            </div>
          )}

          {Array.isArray(stand.unzustellbar) && stand.unzustellbar.length > 0 && (
            <Hinweisband ton="warn" role="alert" titel={`${stand.unzustellbar.length} Meldung(en) zu unzustellbaren Nachrichten`}>
              Mindestens ein Pflichtempfänger konnte laut Planungsstand nicht erreicht werden. Es werden hier keine Klartext-Adressen angezeigt.
            </Hinweisband>
          )}
        </div>
      ) : null}
    </div>
  );
}

function LeitungAnsicht({ sitz, vorgabe }) {
  const [unterlagen, setUnterlagen] = useState(null);
  const [ladeFehler, setLadeFehler] = useState(null);
  const aktivRef = useRef(true);
  const kannUnterlagenLesen = !vorgabe
    && auswertungAn("vertragsunterlagen")
    && sitz && sitz.zweifaktor === true
    && sitz.demo !== true
    && typeof SP.vertragsunterlagenLesen === "function";

  useEffect(() => {
    aktivRef.current = true;
    if (!kannUnterlagenLesen) return () => { aktivRef.current = false; };
    SP.vertragsunterlagenLesen()
      .then((d) => {
        if (!aktivRef.current) return;
        setUnterlagen(d && typeof d === "object" ? d : null);
      })
      .catch((e) => {
        if (!aktivRef.current) return;
        if (e && (e.status === 503 || e.status === 409)) {
          setLadeFehler(String(e.message || "Vertragsstatus derzeit nicht abrufbar."));
        }
      });
    return () => { aktivRef.current = false; };
  }, [kannUnterlagenLesen]);

  const vInfo = unterlagen && unterlagen.vertrag && typeof unterlagen.vertrag === "object"
    ? unterlagen.vertrag : null;

  return (
    <Card style={{ marginBottom: 16 }} data-exportverlaengerung-karte="leitung">
      <CardHead right={<Pill size="sm" tone="neutral">Nur Information</Pill>}>
        Exportfristen & Exportverlängerung nach Vertragsende
      </CardHead>
      <div style={{ padding: 22, display: "grid", gap: 12, fontSize: 13.5, lineHeight: 1.6 }}>
        <p style={{ margin: 0, color: C.dim, maxWidth: "74ch" }}>
          Nach einem Vertragsende ist ein reguläres Exportfenster von{" "}
          <strong style={NUM}>{EXPORT_REGULAER_TAGE} Tagen</strong> vorgesehen. Je Kündigungsvorgang kann der
          Betreiber eine einmalige, begründete Exportverlängerung von{" "}
          <strong style={NUM}>0 bis {EXPORT_VERLAENGERUNG_MAX_TAGE} ganzen Tagen</strong> gewähren —
          ausschließlich für Lesen und Export, ohne neue Aktivierung, ohne Gebühr und ohne automatische Vollausgabe.
        </p>

        {vInfo && (
          <div className="karte-still" style={{ padding: "12px 14px", borderRadius: "var(--r)", fontSize: 13, lineHeight: 1.55 }}>
            <div>
              Aktueller Vertragsstatus: <strong>{statusText(vInfo.status)}</strong>
              {vInfo.offeneKuendigung
                ? ` · Kündigungserklärung liegt vor${datumGueltig(vInfo.offeneKuendigungZum) ? ` (rechnerisch zum ${datumAnzeige(vInfo.offeneKuendigungZum)})` : " (Ende noch offen)"}.`
                : ""}
            </div>
            <div style={{ color: C.dim, marginTop: 4 }}>
              Verbindliche Mitnahmetermine und eine etwaige Verlängerungsentscheidung verwaltet ausschließlich der Betreiber mit zweitem Faktor.
            </div>
          </div>
        )}

        {ladeFehler && (
          <Hinweisband ton="warn" role="alert">
            Vertragsstatus konnte nicht geladen werden: {ladeFehler}
          </Hinweisband>
        )}

        <div role="note" data-s9-hinweis="" style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
          {S9_STANDARD} Eine Verlängerung kann über diese Betriebsansicht weder selbst freigegeben noch als genehmigt vorgemerkt werden;
          bei Bedarf bitte an den Betreiber wenden.
        </div>
      </div>
    </Card>
  );
}

/**
 * Karte für BE-18/19 Exportverlängerung & Mitnahmefristen (ID 04.04, 72).
 * @param {{ sitz?: any, akt?: any, raumVorgabe?: string, mandantIdVorgabe?: string, vorgabe?: any }} props
 */
export function ExportverlaengerungKarte({
  sitz,
  akt,
  raumVorgabe = "",
  mandantIdVorgabe = "",
  vorgabe = null,
} = {}) {
  const zugang = typeof SP.zugangsdaten === "function" ? SP.zugangsdaten() : null;
  const sicht = vorgabe ? "betreiber" : exportverlaengerungSicht(sitz, zugang);

  const [listeStand, setListeStand] = useState({ laedt: false, eintraege: [], fehler: null, nichtAusgerollt: false });
  const [raumEingabe, setRaumEingabe] = useState(String(raumVorgabe || "").trim());
  const [mandantEingabe, setMandantEingabe] = useState(String(mandantIdVorgabe || "").trim());
  const [detail, setDetail] = useState(vorgabe || null);
  const [detailStand, setDetailStand] = useState({ laedt: false, fehler: null, nichtAusgerollt: false, keinVertrag: false });
  const [benachrStand, setBenachrStand] = useState({ laedt: false, daten: null, fehler: null, nichtAusgerollt: false });

  const [tage, setTage] = useState("");
  const [grund, setGrund] = useState("");
  const [am, setAm] = useState(() => heute());
  const [vermerk, setVermerk] = useState("");
  const [code, setCode] = useState("");
  const [formFehler, setFormFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [speichert, setSpeichert] = useState(false);

  const aktivRef = useRef(true);
  const sendeRef = useRef(false);

  const benachrLaden = useCallback(async (r, m) => {
    if (!kennungGueltig(r) || !kennungGueltig(m)) return;
    setBenachrStand({ laedt: true, daten: null, fehler: null, nichtAusgerollt: false });
    const erg = await vertragsBenachrichtigungenStatusLaden({ raum: r, mandantId: m });
    if (!aktivRef.current) return;
    if (erg.ok) {
      setBenachrStand({ laedt: false, daten: erg.daten, fehler: null, nichtAusgerollt: false });
    } else {
      setBenachrStand({
        laedt: false,
        daten: null,
        fehler: erg.nichtAusgerollt ? null : erg.fehler,
        nichtAusgerollt: erg.nichtAusgerollt === true,
      });
    }
  }, []);

  const detailLaden = useCallback(async (rRaw, mRaw) => {
    const r = String(rRaw || "").trim();
    const m = String(mRaw || "").trim();
    setFormFehler(null);
    setMeldung(null);
    if (!kennungGueltig(r) || !kennungGueltig(m)) {
      setDetail(null);
      setDetailStand({
        laedt: false,
        fehler: "Bitte gültige Kennungen für Datenraum und Betrieb eingeben.",
        nichtAusgerollt: false,
        keinVertrag: false,
      });
      return;
    }
    setDetailStand({ laedt: true, fehler: null, nichtAusgerollt: false, keinVertrag: false });
    const erg = await vertragExportStandLaden({ raum: r, mandantId: m });
    if (!aktivRef.current) return;
    if (!erg.ok) {
      setDetail(null);
      setBenachrStand({ laedt: false, daten: null, fehler: null, nichtAusgerollt: false });
      setDetailStand({
        laedt: false,
        fehler: erg.fehler,
        nichtAusgerollt: erg.nichtAusgerollt === true,
        keinVertrag: erg.keinVertrag === true,
      });
      return;
    }
    setDetail(erg.daten);
    setDetailStand({ laedt: false, fehler: null, nichtAusgerollt: false, keinVertrag: false });
    setRaumEingabe(r);
    setMandantEingabe(m);
    benachrLaden(r, m);
  }, [benachrLaden]);

  const listeLaden = useCallback(async () => {
    setListeStand((alt) => ({ ...alt, laedt: true, fehler: null, nichtAusgerollt: false }));
    const erg = await vertraegeListeLaden();
    if (!aktivRef.current) return;
    if (!erg.ok) {
      setListeStand({
        laedt: false,
        eintraege: [],
        fehler: erg.fehler,
        nichtAusgerollt: erg.nichtAusgerollt === true,
      });
      return;
    }
    const eintraege = erg.daten.vertraege.filter((v) => v && typeof v === "object" && kennungGueltig(v.raum) && kennungGueltig(v.mandantId));
    setListeStand({ laedt: false, eintraege, fehler: null, nichtAusgerollt: false });
  }, []);

  useEffect(() => {
    aktivRef.current = true;
    if (vorgabe || sicht !== "betreiber") {
      return () => { aktivRef.current = false; };
    }
    listeLaden();
    if (raumVorgabe && mandantIdVorgabe) {
      detailLaden(raumVorgabe, mandantIdVorgabe);
    }
    return () => { aktivRef.current = false; };
  }, [vorgabe, sicht, raumVorgabe, mandantIdVorgabe, listeLaden, detailLaden]);

  if (sicht === "leitung") {
    return <LeitungAnsicht sitz={sitz} vorgabe={vorgabe} />;
  }

  if (sicht === "betreiber_ohne_2fa") {
    return (
      <Card style={{ marginBottom: 16 }} data-exportverlaengerung-karte="ohne-2fa">
        <CardHead right={<Pill size="sm" tone="warn">Zweiter Faktor erforderlich</Pill>}>
          Exportverlängerung & Mitnahmefristen (BE-18/19)
        </CardHead>
        <div style={{ padding: 22 }}>
          <Hinweisband ton="warn" role="note">
            Für den Abruf von Vertragsfristen und die verbindliche Entscheidung über eine Exportverlängerung (0–14 Tage)
            ist eine Betreibersitzung mit eingerichtetem zweitem Faktor (Authenticator-App) erforderlich.
          </Hinweisband>
        </div>
      </Card>
    );
  }

  if (sicht !== "betreiber") {
    return (
      <Card style={{ marginBottom: 16 }} data-exportverlaengerung-karte="eingeschraenkt">
        <CardHead right={<Pill size="sm" tone="neutral">Nicht verfügbar</Pill>}>
          Exportverlängerung & Mitnahmefristen (BE-18/19)
        </CardHead>
        <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>
          Im Vorführbetrieb oder mit eingeschränktem Sonderzugang stehen Vertragsfristen und Exportverlängerung nicht zur Verfügung.
        </div>
      </Card>
    );
  }

  const vertrag = detail && detail.vertrag && typeof detail.vertrag === "object" ? detail.vertrag : null;
  const vorgangId = detail && typeof detail.kuendigungsVorgangId === "string" && detail.kuendigungsVorgangId
    ? detail.kuendigungsVorgangId : null;
  const bereitsEntschieden = !!(vertrag && vorgangId && entscheidungVorhanden(vertrag, vorgangId));
  const statusErlaubt = !!(vertrag && EXPORT_VERLAENGERUNG_STATUS.includes(vertrag.status));
  const kannEntscheiden = !!(vertrag && vorgangId && statusErlaubt && !bereitsEntschieden);
  const minDatum = letztesHistorienDatum(vertrag);
  const aktuelleEntscheidung = vertrag && vertrag.exportVerlaengerung && typeof vertrag.exportVerlaengerung === "object"
    ? vertrag.exportVerlaengerung : null;
  const heuteTag = heute();

  const wahlWert = vertrag && kennungGueltig(vertrag.raum) && kennungGueltig(vertrag.mandantId)
    ? `${vertrag.raum}\t${vertrag.mandantId}`
    : (raumEingabe && mandantEingabe ? `${raumEingabe}\t${mandantEingabe}` : "");

  const speichern = async () => {
    if (sendeRef.current || !vertrag || !kannEntscheiden) return;
    if (akt?.gebunden && (vertrag.raum !== raumVorgabe || vertrag.mandantId !== mandantIdVorgabe)) {
      setFormFehler("Vertragsauswahl geändert. Bitte das Detail erneut öffnen.");
      return;
    }
    setFormFehler(null);
    setMeldung(null);
    const pruefung = exportverlaengerungEingabePruefen({
      tage,
      grund,
      vermerk,
      am,
      vorgangId,
      heuteTag,
      minDatum,
    });
    if (!pruefung.ok) {
      setFormFehler(pruefung.fehler);
      return;
    }
    const faktor = code.trim();
    if (!faktor) {
      setFormFehler("Bitte zuerst einen frischen Code aus der Authenticator-App eingeben.");
      return;
    }
    sendeRef.current = true;
    setSpeichert(true);
    try {
      const erg = await exportverlaengerungEntscheiden({
        raum: vertrag.raum,
        mandantId: vertrag.mandantId,
        tage: pruefung.werte.tage,
        grund: pruefung.werte.grund,
        vermerk: pruefung.werte.vermerk,
        am: pruefung.werte.am,
        vorgangId,
        zweifaktor: faktor,
      });
      if (!aktivRef.current) return;
      if (!erg.ok) {
        setFormFehler(erg.fehler);
        if (akt && typeof akt.melde === "function") akt.melde(erg.fehler);
        return;
      }
      setDetail((alt) => ({
        ...(alt && typeof alt === "object" ? alt : {}),
        ...erg.daten,
      }));
      const tageBestaetigt = Number.isInteger(erg.daten.genehmigteExportVerlaengerungTage)
        ? erg.daten.genehmigteExportVerlaengerungTage
        : pruefung.werte.tage;
      const text = `Exportverlängerung verbindlich gespeichert: ${tageBestaetigt} ${tageBestaetigt === 1 ? "Tag" : "Tage"} für Vorgang ${vorgangId}.`;
      setMeldung(text);
      setTage("");
      setGrund("");
      setVermerk("");
      if (akt && typeof akt.melde === "function") akt.melde(text);
      if (aktivRef.current) akt?.gespeichert?.();
      benachrLaden(vertrag.raum, vertrag.mandantId);
    } finally {
      sendeRef.current = false;
      if (aktivRef.current) {
        setCode("");
        setSpeichert(false);
      }
    }
  };

  return (
    <Card style={{ marginBottom: 16 }} data-exportverlaengerung-karte="betreiber">
      <CardHead
        right={
          <Pill size="sm" tone={vertrag ? (statusErlaubt ? "warn" : "neutral") : "neutral"}>
            {vertrag ? statusText(vertrag.status) : "Betreiber · 2FA"}
          </Pill>
        }
      >
        Exportverlängerung & Mitnahmefristen (BE-18/19)
      </CardHead>

      <div style={{ padding: 22, display: "grid", gap: 18 }}>
        <p style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.6, maxWidth: "74ch" }}>
          Einmalige, begründete Verlängerung des Exportfensters (0 bis {EXPORT_VERLAENGERUNG_MAX_TAGE} ganze Tage)
          je Kündigungsvorgang. Die Entscheidung wird hashverkettet im Vertragsdatensatz gespeichert und gilt
          ausschließlich für Lesen und Export — keine neue Aktivierung, keine Gebühr, keine automatische Vollausgabe.
        </p>

        {listeStand.nichtAusgerollt && !detailStand.fehler && (
          <Hinweisband
            ton="info"
            role="note"
            aktion={<Btn size="sm" type="button" onClick={listeLaden}>Erneut prüfen</Btn>}
          >
            {listeStand.fehler}
          </Hinweisband>
        )}

        {listeStand.fehler && !listeStand.nichtAusgerollt && (
          <Hinweisband
            ton="warn"
            role="alert"
            aktion={<Btn size="sm" type="button" onClick={listeLaden}>Erneut laden</Btn>}
          >
            {listeStand.fehler}
          </Hinweisband>
        )}

        {!vorgabe && !akt?.gebunden && (
          <div style={{ display: "grid", gap: 12 }}>
            {listeStand.eintraege.length > 0 && (
              <Field label="Vorhandenen Vertrag auswählen">
                <Sel
                  aria-label="Vertrag auswählen"
                  value={listeStand.eintraege.some((v) => `${v.raum}\t${v.mandantId}` === wahlWert) ? wahlWert : ""}
                  onChange={(e) => {
                    const wert = e.target.value;
                    if (!wert) return;
                    const [r, m] = wert.split("\t");
                    setRaumEingabe(r);
                    setMandantEingabe(m);
                    detailLaden(r, m);
                  }}
                >
                  <option value="">Bitte wählen …</option>
                  {listeStand.eintraege.map((v) => (
                    <option key={`${v.raum}\t${v.mandantId}`} value={`${v.raum}\t${v.mandantId}`}>
                      {v.raum} / {v.mandantId} ({statusText(v.status)})
                    </option>
                  ))}
                </Sel>
              </Field>
            )}

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <Field label="Datenraum" style={{ flex: "1 1 180px" }}>
                <Inp
                  value={raumEingabe}
                  maxLength={120}
                  onChange={(e) => setRaumEingabe(e.target.value)}
                  placeholder="z. B. kunde-01"
                />
              </Field>
              <Field label="Betriebskennung (mandantId)" style={{ flex: "1 1 180px" }}>
                <Inp
                  value={mandantEingabe}
                  maxLength={120}
                  onChange={(e) => setMandantEingabe(e.target.value)}
                  placeholder="z. B. m1"
                />
              </Field>
              <Btn
                type="button"
                disabled={detailStand.laedt || !raumEingabe.trim() || !mandantEingabe.trim()}
                aria-busy={detailStand.laedt ? "true" : undefined}
                onClick={() => detailLaden(raumEingabe, mandantEingabe)}
              >
                {detailStand.laedt ? "Lädt …" : "Vertragsstand laden"}
              </Btn>
            </div>
          </div>
        )}

        {detailStand.fehler && (
          <Hinweisband
            ton={detailStand.nichtAusgerollt || detailStand.keinVertrag ? "info" : "warn"}
            role={detailStand.nichtAusgerollt || detailStand.keinVertrag ? "note" : "alert"}
          >
            {detailStand.fehler}
          </Hinweisband>
        )}

        {meldung && (
          <Hinweisband ton="ok" role="status">
            {meldung}
          </Hinweisband>
        )}

        {vertrag && (
          <div style={{ display: "grid", gap: 18, borderTop: `1px solid ${C.lineSoft}`, paddingTop: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ fontSize: 15, fontWeight: 620 }}>
                {vertrag.raum} / {vertrag.mandantId} — {statusText(vertrag.status)}
              </div>
              {vorgangId ? (
                <code style={{ fontSize: 12, color: C.dim, fontFamily: "ui-monospace, monospace" }}>
                  Vorgang: {vorgangId}
                </code>
              ) : (
                <span style={{ fontSize: 12.5, color: C.dim }}>Kein aktiver Kündigungsvorgang</span>
              )}
            </div>

            <MitnahmeTermineBlock
              termine={detail.mitnahmeTermine}
              genehmigteTage={detail.genehmigteExportVerlaengerungTage}
              zugriff={detail.exportVerlaengerungZugriff}
              folge={detail.folge}
              fristen={detail.fristen}
            />

            {aktuelleEntscheidung && (
              <div
                data-exportverlaengerung-entscheidung=""
                className="karte-still"
                style={{ padding: "12px 14px", borderRadius: "var(--r)", fontSize: 13, lineHeight: 1.55, display: "grid", gap: 4 }}
              >
                <Lab>Verbindlich gespeicherte Exportverlängerung</Lab>
                <div style={NUM}>
                  <strong>{aktuelleEntscheidung.tage} {aktuelleEntscheidung.tage === 1 ? "Tag" : "Tage"}</strong>
                  {datumGueltig(aktuelleEntscheidung.genehmigtAm) ? ` · entschieden am ${datumAnzeige(aktuelleEntscheidung.genehmigtAm)}` : ""}
                  {aktuelleEntscheidung.durch ? ` · durch ${aktuelleEntscheidung.durch}` : ""}
                </div>
                {aktuelleEntscheidung.grund && <div>Begründung: {aktuelleEntscheidung.grund}</div>}
                {aktuelleEntscheidung.vorgangId && (
                  <div style={{ fontSize: 12, color: C.dim }}>Vorgangskennung: {aktuelleEntscheidung.vorgangId}</div>
                )}
                <div style={{ fontSize: 12, color: C.dim }}>
                  Schutzvorgaben: nur Lesen & Export · keine Aktivierung · keine Gebühr · keine automatische Vollausgabe.
                </div>
              </div>
            )}

            <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 16, display: "grid", gap: 12 }}>
              <Lab>Einmalige Entscheidung über Exportverlängerung</Lab>
              {bereitsEntschieden ? (
                <div role="note" style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
                  Für den Kündigungsvorgang <code>{vorgangId}</code> wurde die einmalige Exportverlängerung bereits verbindlich entschieden.
                  Eine zweite Entscheidung ist für denselben Vorgang ausgeschlossen.
                </div>
              ) : !statusErlaubt || !vorgangId ? (
                <div role="note" style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
                  Eine Exportverlängerung ist nur im Status Gekündigt, Vertragsende oder Abwicklung mit aktivem Kündigungsvorgang möglich.
                </div>
              ) : (
                <div style={{ display: "grid", gap: 12, maxWidth: 520 }}>
                  <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
                    Hinweis: Auch 0 Tage schließen die Entscheidung für diesen Kündigungsvorgang endgültig ab.
                    Nur ganze Tage von 0 bis {EXPORT_VERLAENGERUNG_MAX_TAGE}.
                  </div>

                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                    <Field
                      label="Verlängerung in Tagen (0–14)"
                      hint="Nur ganze Tage."
                      style={{ width: 210 }}
                    >
                      <Inp
                        type="number"
                        min={0}
                        max={EXPORT_VERLAENGERUNG_MAX_TAGE}
                        step={1}
                        value={tage}
                        onChange={(e) => setTage(e.target.value)}
                        placeholder="0 bis 14"
                      />
                    </Field>
                    <Field
                      label="Entscheidungsdatum"
                      hint={minDatum ? `Mindestens ${datumAnzeige(minDatum)}, nicht in der Zukunft.` : "Nicht in der Zukunft."}
                      style={{ width: 210 }}
                    >
                      <Inp
                        type="date"
                        value={am}
                        min={minDatum || undefined}
                        max={heuteTag}
                        onChange={(e) => setAm(e.target.value)}
                      />
                    </Field>
                  </div>

                  <Field
                    label="Begründung (Pflicht)"
                    hint="5 bis 200 Zeichen, sachlich, ohne E-Mail-Adressen (@) oder Personenangaben."
                  >
                    <Inp
                      value={grund}
                      maxLength={200}
                      onChange={(e) => setGrund(e.target.value)}
                      placeholder="z. B. Abstimmung zum Datenexport nach Vertragsende"
                    />
                  </Field>

                  <Field
                    label="Vermerk für die Historie (freiwillig)"
                    hint="Falls leer, übernimmt der Server die Begründung. Keine Adressen oder Personenangaben."
                  >
                    <Inp
                      value={vermerk}
                      maxLength={200}
                      onChange={(e) => setVermerk(e.target.value)}
                    />
                  </Field>

                  <Field
                    label="Code aus der Authenticator-App (zweiter Faktor)"
                    hint="Für jede Entscheidung ein frischer Einmalcode."
                  >
                    <Inp
                      {...CODEFELD}
                      value={code}
                      maxLength={16}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="6-stelliger Code"
                      style={{ maxWidth: 220 }}
                    />
                  </Field>

                  {formFehler && (
                    <Hinweisband ton="danger" role="alert">
                      {formFehler}
                    </Hinweisband>
                  )}

                  <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    <Btn
                      kind="primary"
                      type="button"
                      disabled={speichert || !code.trim()}
                      aria-busy={speichert ? "true" : undefined}
                      onClick={speichern}
                    >
                      {speichert ? "Wird gespeichert …" : "Exportverlängerung verbindlich speichern"}
                    </Btn>
                  </div>
                </div>
              )}
            </div>

            <BenachrichtigungenBlock
              stand={benachrStand.daten}
              fehler={benachrStand.fehler}
              nichtAusgerollt={benachrStand.nichtAusgerollt}
              laedt={benachrStand.laedt}
              onNeuLaden={() => benachrLaden(vertrag.raum, vertrag.mandantId)}
            />
          </div>
        )}
      </div>
    </Card>
  );
}
