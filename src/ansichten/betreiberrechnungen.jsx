/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { heute, fDatum } from "../lib/datum.js";
import { stat, BETREIBER_LEER } from "../lib/fachlogik.js";
import { H1, Inp, Btn, KpiRow, Kpi, Card, CardHead, Leer, Lab, Field } from "../ui/bausteine.jsx";
import { eur0, zahl, eur } from "../lib/format.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { ZahlungsstatusKarte } from "../komponenten/zahlungsstatus-karte.jsx";
import { BankAbgleichKarte } from "../komponenten/bank-abgleich-karte.jsx";
import { BetreiberAbrechnungHub } from "../komponenten/abrechnung/betreiber-abrechnung-hub.jsx";
import { AbrechnungDashboard } from "../komponenten/abrechnung/abrechnung-dashboard.jsx";
import { KundenVertraegePanel, SPERREN_STANDARD } from "../komponenten/abrechnung/kunden-vertraege-panel.jsx";
import { QaTestausgangKarte } from "../komponenten/qa-testausgang-karte.jsx";
import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";

export function BetreiberRechnungen({ db, akt }) {
  const [monat, setMonat] = useState(heute().slice(0, 7));
  const [abrechnungRefreshKey, setAbrechnungRefreshKey] = useState(0);
  const stichtag = heute();
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten : [];
  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];
  const offen = mandanten.filter((m) => stat(m?.status).zahlt);
  const summe = rechnungen.reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0);
  const betreiber = db?.betreiber || BETREIBER_LEER;
  const steuersatz = Number.isFinite(Number(betreiber.steuersatz)) ? Number(betreiber.steuersatz) : 0;
  const zahlungsziel = Number.isFinite(Number(betreiber.zahlungsziel)) ? Number(betreiber.zahlungsziel) : 0;
  return (
    <div>
      <H1 sub="Die Rechnung entsteht aus dem Zugangsbestand zum Zeitpunkt der Erstellung. Ausgabe als PDF oder als Word-Dokument."
        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Inp type="month" aria-label="Rechnungsmonat" value={monat} onChange={(e) => setMonat(e.target.value)} style={{ minWidth: 185, maxWidth: "100%" }} />
          <Btn kind="primary" onClick={() => akt.rechnungslauf(monat)}>Rechnungslauf starten</Btn>
        </div>}>Rechnungen</H1>

      <KpiRow min={200}>
        <Kpi label="Erzeugte Rechnungen" value={rechnungen.length} />
        <Kpi label="Gesamtbetrag brutto" value={eur0(summe)} tone="accent" />
        <Kpi label="Abzurechnende Mandanten" value={offen.length} sub="Status aktiv oder gekündigt" />
        <Kpi label="Umsatzsteuer" value={`${steuersatz} %`} sub={`Zahlungsziel ${zahlungsziel} Tage`} />
      </KpiRow>

      <Card style={{ marginTop: 20 }}>
        <CardHead>Rechnungsausgang</CardHead>
        {rechnungen.length === 0
          ? <Leer titel="Noch keine Rechnungen" text="Der Rechnungslauf erzeugt für jeden abzurechnenden Mandanten eine Rechnung aus dem aktuellen Zugangsbestand." />
          : <Scrollbereich label="Rechnungsausgang, Tabelle der Rechnungen">
            <table className="raster-stapel" style={{ borderCollapse: "collapse", width: "100%", minWidth: 860 }}>
              <thead><tr>{["Nummer", "Mandant", "Zeitraum", "Zugänge", "Netto", "USt", "Brutto", "Fällig", ""].map((h, i) => (
                <th key={i} scope="col" style={{ textAlign: i > 2 ? "right" : "left", padding: "13px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
                  <Lab>{h}</Lab></th>))}</tr></thead>
              <tbody>{rechnungen.map((r) => (
                <tr key={r.nummer} className="row">
                  <td data-label="Nummer" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13, ...NUM }}>{r.nummer}</td>
                  <td data-label="Mandant" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13.5 }}>{r.mandant}</td>
                  <td data-label="Zeitraum" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 13, color: C.dim }}>{r.zeitraum}</td>
                  <td data-label="Zugänge" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13, ...NUM }}>{zahl(r.personen)}</td>
                  <td data-label="Netto" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13, ...NUM }}>{eur(r.netto)}</td>
                  <td data-label="USt" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 13, color: C.dim, ...NUM }}>{eur(r.steuer)}</td>
                  <td data-label="Brutto" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 14, fontWeight: 600, ...NUM }}>{eur(r.brutto)}</td>
                  <td data-label="Fällig" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", fontSize: 12.5, color: C.dim, ...NUM }}>{fDatum(r.faellig)}</td>
                  <td data-label="Ausgabe" style={{ padding: "12px 18px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", whiteSpace: "nowrap" }}>
                    <Btn size="sm" onClick={() => akt.rechnungPDF(r)}>PDF</Btn>{" "}
                    <Btn size="sm" kind="quiet" onClick={() => akt.rechnungWord(r)}>Word</Btn></td>
                </tr>))}</tbody>
            </table></Scrollbereich>}
      </Card>

      <Card style={{ marginTop: 18 }}>
        <CardHead>Angaben auf der Rechnung</CardHead>
        <div style={{ padding: 22, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 230px), 1fr))", gap: 15 }}>
          <Field label="Firma"><Inp value={(db?.betreiber || BETREIBER_LEER).firma} onChange={(e) => akt.setzeBetreiber("firma", e.target.value)} /></Field>
          <Field label="Umsatzsteuer-Identifikationsnummer"><Inp value={(db?.betreiber || BETREIBER_LEER).ustId} onChange={(e) => akt.setzeBetreiber("ustId", e.target.value)} /></Field>
          <Field label="IBAN"><Inp value={(db?.betreiber || BETREIBER_LEER).iban} onChange={(e) => akt.setzeBetreiber("iban", e.target.value)} /></Field>
          <Field label="Umsatzsteuersatz in Prozent"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).steuersatz}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("steuersatz", v); }} /></Field>
          <Field label="Zahlungsziel in Tagen"><Inp type="number" value={(db?.betreiber || BETREIBER_LEER).zahlungsziel}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) akt.setzeBetreiber("zahlungsziel", v); }} /></Field>
          <Field label="Anschrift"><textarea className="inp" rows={3} value={(db?.betreiber || BETREIBER_LEER).anschrift}
            onChange={(e) => akt.setzeBetreiber("anschrift", e.target.value)} /></Field>
        </div>
      </Card>

      <div style={{ marginTop: 18, display: "grid", gap: 18 }}>
        <ZahlungsstatusKarte
          modus="betreiber"
          mandanten={betreiberMandantenAuswahl(db)}
          standardSteuersatz={betreiber.steuersatz}
          standardMonat={monat}
          rechnungsausgang={rechnungen}
          betreiberFirma={betreiber.firma}
        />
        <BankAbgleichKarte
          rechnungen={rechnungen}
          standardMonat={monat}
        />
        <BetreiberAbrechnungHub
          standardMonat={monat}
          stichtag={stichtag}
          sperren={SPERREN_STANDARD}
          refreshKey={abrechnungRefreshKey}
          onDatenGeaendert={() => setAbrechnungRefreshKey((k) => k + 1)}
          dashboardSlot={<AbrechnungDashboard stichtag={stichtag} />}
          kundenVertraegeSlot={({ bereich, stichtag: hubStichtag, sperren: hubSperren, refreshKey: hubRefreshKey, onDatenGeaendert: hubRefresh }) => (
            <KundenVertraegePanel
              key={bereich}
              initialTab={bereich}
              stichtag={hubStichtag || stichtag}
              sperren={hubSperren ?? SPERREN_STANDARD}
              refreshKey={hubRefreshKey}
              onDatenGeaendert={hubRefresh}
            />
          )}
          rechnungenSlot={
            <Card className="c15-abr-karte">
              <CardHead>Rechnungsausgang ({monat})</CardHead>
              <div className="c15-abr-bereich">
                <div className="c15-abr-kpis">
                  <div className="c15-abr-kachel c15-abr-kachel-fakturiert">
                    <span className="c15-abr-kachel-label">Erzeugte Rechnungen</span>
                    <span className="c15-abr-kachel-wert">{zahl(rechnungen.length)}</span>
                    <span className="c15-abr-kachel-sub">Aktueller Rechnungsausgang</span>
                  </div>
                  <div className="c15-abr-kachel c15-abr-kachel-fakturiert">
                    <span className="c15-abr-kachel-label">Gesamtbetrag brutto</span>
                    <span className="c15-abr-kachel-wert">{eur0(summe)}</span>
                    <span className="c15-abr-kachel-sub">{`USt ${steuersatz} %`}</span>
                  </div>
                  <div className="c15-abr-kachel c15-abr-kachel-vertraege">
                    <span className="c15-abr-kachel-label">Abzurechnende Mandanten</span>
                    <span className="c15-abr-kachel-wert">{zahl(offen.length)}</span>
                    <span className="c15-abr-kachel-sub">Status aktiv oder gekündigt</span>
                  </div>
                </div>
                <p className="c15-abr-hinweis">
                  {rechnungen.length > 0
                    ? "PDF- und Word-Exporte sowie der Monatslauf stehen im Bereich Rechnungsausgang bereit."
                    : "Es liegen noch keine erzeugten Rechnungen im aktuellen Bestand vor."}
                </p>
              </div>
            </Card>
          }
          zahlungenSlot={
            <Card className="c15-abr-karte">
              <CardHead>Zahlungsstatus &amp; Bankabgleich</CardHead>
              <div className="c15-abr-bereich">
                <div className="c15-abr-kpis">
                  <div className="c15-abr-kachel c15-abr-kachel-zahlung">
                    <span className="c15-abr-kachel-label">Zahlungsziel</span>
                    <span className="c15-abr-kachel-wert">{`${zahlungsziel} Tage`}</span>
                    <span className="c15-abr-kachel-sub">Aus Betreiberangaben</span>
                  </div>
                  <div className="c15-abr-kachel c15-abr-kachel-zahlung">
                    <span className="c15-abr-kachel-label">IBAN-Stammdaten</span>
                    <span className="c15-abr-kachel-wert">{betreiber.iban ? "Hinterlegt" : "Fehlt"}</span>
                    <span className="c15-abr-kachel-sub">Bankverbindung auf der Rechnung</span>
                  </div>
                  <div className="c15-abr-kachel c15-abr-kachel-warn">
                    <span className="c15-abr-kachel-label">Live-Zahlung</span>
                    <span className="c15-abr-kachel-wert">Gesperrt</span>
                    <span className="c15-abr-kachel-sub">LIVE_GESPERRT · kein automatischer Einzug</span>
                  </div>
                </div>
                <p className="c15-abr-hinweis">
                  GRENKE-/EBICS-Status, Rücklastschriften und XML-Import werden in der Zahlungsstatus- und Bankabgleichskarte verwaltet.
                </p>
              </div>
            </Card>
          }
        />
        {auswertungAn("qaTestausgang") && <QaTestausgangKarte aktiv />}
      </div>
    </div>);
}
