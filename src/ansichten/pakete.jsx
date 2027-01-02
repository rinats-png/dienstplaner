/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState } from "react";
import { H1, Card, CardHead, klickbar, Pill, Schalter, Btn, Rubrik, Seg } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { paketVon, PAKETE, paketZustand, pilotAktiv, merkmalNutzbar, paketAnzeige, merkmalName, paketZustandText } from "../stufen.js";
import { NUM } from "../ui/thema.js";
import { eur0 } from "../lib/format.js";
import { mandantPaketkosten, folgemonatsanfang, paketTag, pilotModusVon } from "../paketlogik.js";
import { kanonischesPaket, paketKuendigung, paketGekuendigtZum } from "../../server/lib/paketstand.mjs";
import { preisversion, preisversionImMonat, tarifImMonat, tarifVon } from "../../server/lib/preise.mjs";



/** Welche Pakete schlägt eine Branche vor? */
const paketeFuerBranche = (b) => ({
  sicherheit: ["sicherheit"], pflege: ["pflege"], klinik: ["klinik"],
  produktion: ["industrie"], logistik: ["logistik"], rettung: ["pflege"],
  ambulante_pflege: ["ambulante_pflege"], werk_objektschutz: ["werk_objektschutz"],
  komplexe_wechselschicht: ["komplexe_wechselschicht"],
}[b] || []);

/* ==========================================================================
   PAKETVERWALTUNG (Betreiber)
   ========================================================================== */
export function Pakete({ db, akt }) {
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];
  const [gewaehlt, setGewaehlt] = useState(mandanten[0] ? mandanten[0].id : null);
  const m = mandanten.find((x) => x.id === gewaehlt);
  const monat = m ? paketTag().slice(0, 7) : null;
  const pvId = m && monat ? preisversionImMonat(m, monat) : null;
  const pv = pvId ? preisversion(pvId) : null;
  const tarif = pv && monat ? tarifVon(pv, tarifImMonat(m, monat)) : null;
  const tarifInklusive = tarif ? tarif.paketeInklusive || 0 : 0;
  const kosten = (m ? mandantPaketkosten(m, tarifInklusive) : null) || { summe: 0, frei: [] };

  return (
    <div>
      <H1 rubrik="Betreiber"
        sub="Ein Kern, mehrere Branchen. Was ein Betrieb braucht, wird als Paket freigeschaltet — der Rechenkern bleibt für alle derselbe.">
        Branchenpakete</H1>

      <div className="zweispaltig" style={{ display: "grid", gridTemplateColumns: "260px minmax(0,1fr)", gap: 18, alignItems: "start" }}>
        <Card>
          <CardHead>Betriebe</CardHead>
          {mandanten.map((x) => (
            <div key={x.id} aria-pressed={x.id === gewaehlt} {...klickbar(() => setGewaehlt(x.id))}
              style={{ padding: "12px 16px", cursor: "pointer", borderBottom: `1px solid ${C.lineSoft}`,
                background: x.id === gewaehlt ? C.accentLight : "transparent",
                borderLeft: x.id === gewaehlt ? `3px solid ${C.accent}` : "3px solid transparent" }}>
              <div style={{ fontSize: 13.5, fontWeight: 550 }}>{x.name}</div>
              <div style={{ fontSize: 11.5, color: C.dim, marginTop: 3 }}>
                {(Array.isArray(x.pakete) ? x.pakete : []).length ? [...new Set((Array.isArray(x.pakete) ? x.pakete : []).map((p) => paketVon(p).name))].join(", ") : "nur Kern"}
              </div>
            </div>))}
        </Card>

        {!m && <Card style={{ padding: 20, fontSize: 13.5, color: C.dim }}>Kein Betrieb ausgewählt.</Card>}
        {m && (
          <div style={{ display: "grid", gap: 14 }}>
            {PAKETE.map((p) => {
              const anAliase = (Array.isArray(m.pakete) ? m.pakete : []).filter((id) => kanonischesPaket(id) === p.id);
              const an = p.pflicht || anAliase.length > 0;
              /* G9: nur Zustand 5 (buchbar und abrechenbar) wird empfohlen, gebucht
                 und berechnet. */
              const zustand = p.pflicht ? 5 : paketZustand(p.id);
              const nutzbar = zustand === 5;
              const pilot = pilotAktiv(m);
              const empfohlen = nutzbar && paketeFuerBranche(m.branche).includes(p.id);
              const pkObj = m.preisgestaltung && typeof m.preisgestaltung === "object"
                && m.preisgestaltung.paketKuendigungen && typeof m.preisgestaltung.paketKuendigungen === "object"
                ? m.preisgestaltung.paketKuendigungen
                : null;
              const kuendigungKey = (pkObj && Object.keys(pkObj).find((k) => kanonischesPaket(k) === p.id && paketKuendigung(m, k)))
                || anAliase.find((id) => paketKuendigung(m, id))
                || p.id;
              const kuendigung = !p.pflicht && an ? paketKuendigung(m, kuendigungKey) : null;
              const kuendigungRuecknehmbar = !!kuendigung && !paketGekuendigtZum(m, kuendigungKey, paketTag());
              const aufpreis = p.pflicht ? 0 : (pv && Object.hasOwn(pv.pakete, p.id) ? pv.pakete[p.id] : p.aufpreis);
              return (
                <Card key={p.id} style={{ padding: 20, borderColor: an ? C.accent : C.line }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap",
                    alignItems: "flex-start" }}>
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 16, fontWeight: 650 }}>{p.name}</span>
                        {p.pflicht && <Pill size="sm">immer enthalten</Pill>}
                        {empfohlen && !an && <Pill size="sm" tone="accent">für diese Branche empfohlen</Pill>}
                      </div>
                      <div style={{ fontSize: 13.5, color: C.dim, marginTop: 7, lineHeight: 1.55 }}>
                        {p.beschreibung}</div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 11 }}>
                        {p.merkmale.map((x) => <Pill key={x} size="sm">
                          {merkmalNutzbar(x) ? merkmalName(x) : `${merkmalName(x)} (in Vorbereitung)`}</Pill>)}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", minWidth: 130 }}>
                      {!nutzbar
                        ? <div style={{ fontSize: 13, color: C.dim }}>{paketZustandText(zustand, { an, pilot })}
                            {an && pilot && <div>{paketAnzeige(p.id, { pilot: true })}</div>}</div>
                        : aufpreis
                        ? <div style={{ fontSize: 19, fontWeight: 650, ...NUM }}>+{eur0(aufpreis)}
                            <span style={{ fontSize: 12, color: C.dim, fontWeight: 400 }}> /Monat</span></div>
                        : <div style={{ fontSize: 13, color: C.dim }}>im Grundpreis</div>}
                      {!p.pflicht && nutzbar && pilot && an && (
                        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
                          Pilot – freigeschaltet, nicht berechnet.
                        </div>)}
                      {/* Unter Zustand 5 lässt sich ein Paket nur im Pilot zubuchen („freigeschaltet, nicht berechnet");
                          ein gebuchtes lässt sich immer abschalten (der Bestand bleibt). */}
                      {!p.pflicht && (nutzbar || an || pilot) && (
                        <div style={{ marginTop: 12 }}>
                          <Schalter an={an} label={`Paket ${p.name}`}
                            onChange={() => akt.setzePaket(m.id, p.id, !an)} />
                        </div>)}
                      {!p.pflicht && an && nutzbar && !kuendigung && (
                        <div style={{ marginTop: 10 }}>
                          <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigenZumMonatsende(m.id, p.id)}>
                            Zum Monatsende kündigen
                          </Btn>
                        </div>)}
                      {kuendigung && (
                        <div style={{ marginTop: 10, fontSize: 12.5, color: C.dim }}>
                          gekündigt zum {kuendigung.zum} (aktiv bis {kuendigung.bis})
                          {kuendigungRuecknehmbar && (
                            <div style={{ marginTop: 6 }}>
                              <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigungZuruecknehmen(m.id, p.id)}>
                                Kündigung zurücknehmen
                              </Btn>
                            </div>)}
                        </div>)}
                      {/* Zustand 5, gebucht, aber ohne Abrechnungsgrund: nicht berechnet, bis der Kunde
                          ausdrücklich zugestimmt hat oder eine vertragliche Grundlage dokumentiert ist. */}
                      {!p.pflicht && an && nutzbar && !pilot && mandantPaketkosten(m, 0, undefined, undefined, folgemonatsanfang(paketTag())).ohneGrund.some((x) => x.id === p.id) && (
                        <div style={{ marginTop: 10, fontSize: 12.5, color: C.dim }}>
                          Zustimmung erforderlich – nicht berechnet.
                          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 6 }}>
                            <Btn size="sm" onClick={() => akt.erfasseZustimmung(m.id, p.id)}>Zustimmung festhalten</Btn>
                            <Btn size="sm" onClick={() => akt.setzeGrundlage(m.id, p.id)}>Vertragsgrundlage festhalten</Btn>
                          </div>
                        </div>)}
                    </div>
                  </div>
                </Card>);
            })}

            <Card style={{ padding: 20 }}>
              <Rubrik style={{ marginBottom: 10 }}>Monatlicher Aufpreis</Rubrik>
              <div style={{ fontSize: 26, fontWeight: 300, letterSpacing: "-.03em", ...NUM }}>
                {eur0(kosten.summe)}
              </div>
              <div style={{ fontSize: 12.5, color: C.dim, marginTop: 8, lineHeight: 1.55 }}>
                Zusätzlich zur Grundgebühr und den Zugängen. Neue Paketbuchungen und Herabstufungen werden ab dem Folgemonat
                monatlich berechnet; autorisierte Tarif-Upgrades wirken sofort (bei Jahresvorauszahlung anteilig taggenau);
                Kündigungen wirken zum Monatsende. Im Pilotbetrieb und für noch
                nicht regulär freigegebene Pakete werden keine Gebühren berechnet.
                {tarifInklusive > 0 && (Array.isArray(kosten?.frei) && kosten.frei.length
                  ? ` Im Tarif ${tarif.name} inklusive (bereits abgezogen): ${kosten.frei.map((x) => x.name).join(", ")}.`
                  : ` Im Tarif ${tarif.name} ${tarifInklusive === 1
                    ? "ist ein Branchenpaket inklusive (wird direkt abgezogen)."
                    : `sind ${tarifInklusive} Branchenpakete inklusive (werden direkt abgezogen).`}`)}
                {pvId && ` Vertragliche Preisversion: ${pvId}.`}
              </div>
            </Card>

            {/* Pilot: kostenlos, eingeschränkter Umfang; nur der Betreiber setzt ihn (Protokoll),
                keine Rechnungspositionen, kein Anschein des vollen Funktionsumfangs. */}
            <Card style={{ padding: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center" }}>
                <div>
                  <Rubrik style={{ marginBottom: 6 }}>Pilotbetrieb</Rubrik>
                  <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
                    Branchenpakete werden im Pilot nicht berechnet; alle übrigen Positionen laufen laut
                    Vertrag weiter (Grundgebühr, Planer, Standorte — außer Status, Sonderpreis oder
                    Aussetzung greifen). Gebuchte Pakete erscheinen als „Pilot – freigeschaltet, nicht
                    berechnet“ mit nutzbaren und noch nicht nutzbaren Funktionen; im Pilot darf der
                    Betreiber auch noch nicht regulär freigegebene Pakete zubuchen. Ab Preisversion
                    2026-12-21 (D-07) sind im Pilotzeitraum zusätzlich Grundtarif, Intelligence-Paket,
                    Zusatzplaner, Zusatzbetriebsleiter und Zusatzstandorte auf 0 € gesetzt; Altversionen
                    bleiben im Bestandsschutz.
                    {pilotAktiv(m) && m?.preisgestaltung?.pilot?.seit && ` Aktiv seit ${m.preisgestaltung.pilot.seit}.`}
                  </div>
                </div>
                <Schalter an={pilotAktiv(m)} label="Pilotbetrieb" onChange={() => akt.setzePilot(m.id, !pilotAktiv(m))} />
              </div>
              {pilotAktiv(m) && (
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 8 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Onboarding-Modus</div>
                  <Seg
                    value={pilotModusVon(m) || ""}
                    options={[
                      { id: "parallelbetrieb", label: "Parallelbetrieb" },
                      { id: "fuehrend", label: "Führend" },
                    ]}
                    onChange={(v) => akt.setzePilotModus && akt.setzePilotModus(m.id, v)}
                  />
                  <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.5 }}>
                    {pilotModusVon(m) === "fuehrend"
                      ? "CENTRIC wird im Pilotbetrieb als führendes Planungssystem genutzt."
                      : pilotModusVon(m) === "parallelbetrieb"
                        ? "CENTRIC läuft im Pilotbetrieb parallel zum bisherigen Verfahren."
                        : "Bitte festlegen, ob CENTRIC führend oder im Parallelbetrieb getestet wird."}
                  </div>
                </div>
              )}
            </Card>
          </div>)}
      </div>
    </div>);
}
