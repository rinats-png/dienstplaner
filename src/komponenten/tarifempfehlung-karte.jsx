/* ==========================================================================
   TARIFEMPFEHLUNG-KARTE (Crystal 1.5 Light & Midnight Amber)

   Modulare Anzeige aller 12 §-9-Darstellungspunkte der deterministischen
   Tarifempfehlung aus server/lib/tarifempfehlung.mjs.
   - 0 Hex-Farbliterale, 0 Inline-borderRadius-Literale
   - Kompatibel mit data-thema="dunkel" über tokenisierte Crystal-1.5-Klassen
   - Barrierefrei (role="status", aria-live="polite", klare Abschnitte)
   - Keine automatische Buchung, keine Rabattzeile bei Individual/Kontakt
   ========================================================================== */
import { useMemo } from "react";
import { Card, CardHead, Pill, Lab, Btn } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { eur } from "../lib/format.js";
import { NUM } from "../ui/thema.js";
import { tarifEmpfehlen } from "../../server/lib/tarifempfehlung.mjs";
import "../crystal15/kaufmaennisch.css";

const euroNetto = (betrag, abPreis = false) => {
  if (betrag === null || betrag === undefined) return "auf Anfrage";
  const text = eur(betrag);
  return abPreis ? `ab ${text}` : text;
};

const rabattBezeichnung = (art, prozent) => {
  if (art === "pilot") return `Pilotrabatt (${prozent} %)`;
  if (art === "jahresvorauszahlung") return `Jahresvorauszahlung (${prozent} %)`;
  if (art === "individuell") return `Individueller Rabatt (${prozent} %)`;
  return `Rabatt (${prozent} %)`;
};

const paketTon = (status, buchbar) => {
  if (status === "inklusive") return "ok";
  if (status === "angerechnet") return "accent";
  if (status && status.startsWith("in ")) return "ok";
  if (!buchbar) return "warn";
  return "neutral";
};

/**
 * Zeigt eine unverbindliche Tarifempfehlung inkl. §-11-D-07-Testphasenvorschau
 * und Alternativvergleich an.
 *
 * @param {{
 *   empfehlungErgebnis?: ReturnType<typeof tarifEmpfehlen>|null,
 *   eingabe?: object,
 *   titel?: string,
 *   onKontaktAnfragen?: (ergebnis: object) => void,
 * }} props
 */
export function TarifempfehlungKarte({
  empfehlungErgebnis = null,
  eingabe = null,
  titel = "Tarifempfehlung",
  onKontaktAnfragen = undefined,
}) {
  const ergebnis = useMemo(() => {
    if (empfehlungErgebnis) return empfehlungErgebnis;
    return tarifEmpfehlen(eingabe || {});
  }, [empfehlungErgebnis, eingabe]);

  const { empfehlung, alternativen, preisversion } = ergebnis;
  const zeigeRabattzeile = !empfehlung.kontaktEmpfohlen && empfehlung.rabattJahr > 0;
  const istPilot = empfehlung.testphaseDetails && empfehlung.testphaseDetails.modus === "pilot";
  const bannerKlasse = empfehlung.kontaktEmpfohlen ? "c15-km-box c15-km-box--accent" : "c15-km-box c15-km-box--ok";
  const testphaseKlasse = istPilot ? "c15-km-box c15-km-box--ok" : "c15-km-box";

  return (
    <Card className="c15-km-root" data-testid="tarifempfehlung-karte">
      <CardHead
        right={
          <div className="c15-tw-hinweise">
            <Pill ton={empfehlung.kontaktEmpfohlen ? "accent" : "ok"} size="sm">
              {empfehlung.kontaktEmpfohlen ? "Individuelles Angebot" : "Empfohlener Tarif"}
            </Pill>
            <Pill ton="neutral" size="sm">
              {`Preisversion ${preisversion}`}
            </Pill>
          </div>
        }
      >
        <span className="c15-km-zeile-rechts">
          <Icon n="tarif" size={18} />
          <span>{titel}</span>
        </span>
      </CardHead>

      <div className="c15-km-pad">
        {/* Pflichthinweis: Unverbindlich, keine automatische Buchung */}
        <div className="c15-km-gk-note" role="note" aria-label="Hinweis zur Unverbindlichkeit">
          <span className="c15-km-zeile-rechts">
            <Icon n="info" size={16} />
            <strong>Unverbindliche Empfehlung — keine automatische Buchung</strong>
          </span>
        </div>

        {/* 1. Grundtarif & 2. Begründung (Barrierefreie Live-Zusammenfassung) */}
        <div className={bannerKlasse} role="status" aria-live="polite" aria-atomic="true">
          <div className="c15-km-zeile">
            <div className="c15-km-zeile-links">
              <Lab>1. Empfohlener Grundtarif</Lab>
              <div className="c15-km-preis">
                {empfehlung.tarifName}
              </div>
            </div>
            <div className="c15-km-zeile-rechts">
              <div className="c15-km-num c15-km-preis">
                {euroNetto(empfehlung.monatNetto, empfehlung.abPreis)}
              </div>
              <span className="c15-km-meta">netto / Monat</span>
            </div>
          </div>
          <p className="c15-km-meta">
            <strong>2. Begründung:</strong> {empfehlung.begruendung}
          </p>
          {empfehlung.kennzahlen && (
            <div className="c15-tw-hinweise">
              <Pill ton="neutral" size="sm">{`${empfehlung.kennzahlen.mitarbeiter} MA`}</Pill>
              <Pill ton="neutral" size="sm">
                {`${empfehlung.kennzahlen.standorte} ${empfehlung.kennzahlen.standorte === 1 ? "Standort" : "Standorte"}`}
              </Pill>
              <Pill ton="neutral" size="sm">{`${empfehlung.kennzahlen.gezaehltePlaner} gezählte Planer`}</Pill>
              {empfehlung.kennzahlen.betriebsleitungen > 0 && empfehlung.kennzahlen.kostenloseBetriebsleitungen > 0 && (
                <Pill ton="ok" size="sm">
                  {empfehlung.kennzahlen.kostenloseBetriebsleitungen === 1
                    ? "1. Betriebsleitung kostenlos"
                    : `${empfehlung.kennzahlen.kostenloseBetriebsleitungen} Betriebsleitungen kostenlos`}
                </Pill>
              )}
            </div>
          )}
        </div>

        {/* 7. Monatspreis, 8. Jahrespreis & Rabatt, 9. Einmalige Kosten, 11. Preis nach Testphase */}
        <div className="c15-km-grid">
          <div className="c15-km-box">
            <Lab>7. Monatlich netto</Lab>
            <div className="c15-km-preis" style={NUM}>
              {euroNetto(empfehlung.monatNetto, empfehlung.abPreis)}
            </div>
            {empfehlung.monatNettoOhneRabatt !== empfehlung.monatNetto && !empfehlung.kontaktEmpfohlen && (
              <div className="c15-km-meta">{`Listenpreis: ${euroNetto(empfehlung.monatNettoOhneRabatt)}`}</div>
            )}
          </div>

          <div className="c15-km-box">
            <Lab>8. Jährlich netto &amp; Rabatt</Lab>
            {empfehlung.kontaktEmpfohlen ? (
              <div className="c15-km-meta">Auf Anfrage — kein Standardrabatt.</div>
            ) : (
              <>
                <div className="c15-km-preis" style={NUM}>
                  {euroNetto(empfehlung.jahrNetto)}
                </div>
                {zeigeRabattzeile && (
                  <div className="c15-km-meta" data-testid="rabatt-zeile">
                    {`Ersparnis: ${euroNetto(empfehlung.rabattJahr)} / Jahr · ${rabattBezeichnung(empfehlung.rabattArt, empfehlung.rabattProzent)}`}
                  </div>
                )}
                {!zeigeRabattzeile && empfehlung.jahresVergleich && (
                  <div className="c15-km-meta">
                    {`Optional bei Jahreszahlung (${empfehlung.jahresVergleich.rabattProzent} %): ${euroNetto(empfehlung.jahresVergleich.jahrNetto)} / Jahr`}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="c15-km-box">
            <Lab>9. Einmalige Kosten</Lab>
            <div className="c15-km-preis" style={NUM}>
              {euroNetto(empfehlung.einmalKosten)}
            </div>
            {empfehlung.einmalPosten && empfehlung.einmalPosten.length > 0 ? (
              <div className="c15-km-meta">
                {empfehlung.einmalPosten.map((p) => `${p.text}: ${p.nachAngebot ? "nach Angebot" : euroNetto(p.betrag, p.abPreis)}`).join(" · ")}
              </div>
            ) : (
              <div className="c15-km-meta">Selbsteinrichtung kostenlos</div>
            )}
          </div>

          <div className="c15-km-box">
            <Lab>11. Preis nach Testphase</Lab>
            <div className="c15-km-preis" style={NUM}>
              {euroNetto(empfehlung.preisNachTestphase, empfehlung.abPreis)}
            </div>
            <div className="c15-km-meta">
              {empfehlung.kontaktEmpfohlen ? "netto / Monat nach Einzelangebot" : "netto / Monat regulär"}
            </div>
          </div>
        </div>

        {/* 10. Testphase (§ 11 D-07 Vorschau) */}
        <section className={testphaseKlasse} aria-label="Testphase nach § 11 D-07">
          <div className="c15-km-zeile">
            <div className="c15-km-zeile-links">
              <Lab>{`10. Testphase (${empfehlung.testphaseTage} Tage)`}</Lab>
              <div className="c15-km-preis" style={NUM}>
                {euroNetto(empfehlung.preisWaehrendTestphase)}
                <span className="c15-km-meta"> während Testphase / Monat</span>
              </div>
            </div>
            <Pill ton={istPilot ? "ok" : "accent"} size="sm">
              {istPilot ? `Pilot · ${empfehlung.testphaseTage} Tage frei` : `Regulär · ${empfehlung.testphaseTage} Tage Grundtarif`}
            </Pill>
          </div>
          <p className="c15-km-meta">{empfehlung.testphaseRegel}</p>
          {empfehlung.testphaseDetails && empfehlung.testphaseDetails.kostenlosEnthalten.length > 0 && (
            <div className="c15-km-meta">
              <strong>Kostenlos in der Testphase:</strong> {empfehlung.testphaseDetails.kostenlosEnthalten.join(", ")}
            </div>
          )}
          {empfehlung.testphaseDetails && empfehlung.testphaseDetails.separatBestellteZusatzleistungen.length > 0 && (
            <div className="c15-km-meta">
              <strong>Separat ausgewiesene Zusatz- / Einmalleistungen:</strong>{" "}
              {empfehlung.testphaseDetails.separatBestellteZusatzleistungen
                .map((p) => `${p.text} (${p.nachAngebot ? "nach Angebot" : euroNetto(p.betrag, p.abPreis)}${p.einmalig ? " einmalig" : "/Monat"})`)
                .join(" · ")}
            </div>
          )}
        </section>

        {/* 3. Enthaltene Leistungen & 4. Inklusiv-Branchenpakete */}
        <div className="c15-km-grid-wide">
          <section className="c15-km-box" aria-label="Enthaltene Leistungen">
            <Lab>3. Enthaltene Leistungen</Lab>
            <ul className="c15-km-list">
              {empfehlung.enthalteneLeistungen.map((text, idx) => (
                <li key={idx} className="c15-km-zeile-rechts">
                  <Icon n="haken" size={15} />
                  <span className="c15-km-meta">{text}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="c15-km-box" aria-label="Inklusiv-Branchenpakete">
            <Lab>4. Inklusiv- &amp; Branchenpakete</Lab>
            {empfehlung.inklusivPakete.length === 0 ? (
              <div className="c15-km-meta">Keine Branchenpakete ausgewählt.</div>
            ) : (
              <ul className="c15-km-list">
                {empfehlung.inklusivPakete.map((p) => (
                  <li key={p.id} className="c15-km-zeile">
                    <span className="c15-km-meta">
                      <strong>{p.label}</strong>
                      {` (${euroNetto(p.listenPreis)} Listenpreis)`}
                    </span>
                    <div className="c15-tw-hinweise">
                      <Pill ton={paketTon(p.status, p.buchbar)} size="sm">{p.status}</Pill>
                      {!p.buchbar && <Pill ton="warn" size="sm">{p.stufe}</Pill>}
                      <span className="c15-km-num c15-km-meta">{euroNetto(p.restbetrag)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 5. Erforderliche & 6. Optionale Zusatzleistungen */}
        <div className="c15-km-grid-wide">
          <section className="c15-km-box" aria-label="Erforderliche Zusatzleistungen">
            <Lab>5. Erforderliche Zusatzleistungen</Lab>
            {empfehlung.erforderlicheZusatzleistungen.length === 0 ? (
              <div className="c15-km-meta">Keine zusätzlichen Pflichtpositionen erforderlich.</div>
            ) : (
              <ul className="c15-km-list">
                {empfehlung.erforderlicheZusatzleistungen.map((z, idx) => (
                  <li key={`${z.art}-${z.id || idx}`} className="c15-km-zeile">
                    <span className="c15-km-meta">
                      {`${z.text}${z.menge ? ` (${z.menge} × ${euroNetto(z.einzel)})` : ""}`}
                    </span>
                    <span className="c15-km-num c15-km-meta">{`${euroNetto(z.betrag)} / Monat`}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="c15-km-box" aria-label="Optionale Zusatzleistungen">
            <Lab>6. Optionale Zusatzleistungen</Lab>
            {empfehlung.optionaleZusatzleistungen.length === 0 ? (
              <div className="c15-km-meta">Keine optionalen Zusatzleistungen gewählt.</div>
            ) : (
              <ul className="c15-km-list">
                {empfehlung.optionaleZusatzleistungen.map((z, idx) => (
                  <li key={`${z.art}-${z.id || idx}`} className="c15-km-zeile">
                    <span className="c15-km-meta">
                      {`${z.text}${z.credits ? ` (${z.credits} Einheiten)` : ""}${z.hinweis ? ` — ${z.hinweis}` : ""}`}
                    </span>
                    <span className="c15-km-num c15-km-meta">
                      {z.nachAngebot || z.buchbar === false ? "auf Anfrage" : `${euroNetto(z.betrag, z.abPreis)} / Monat`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 12. Alternativen & Ersparnis */}
        <section className="c15-km-box" aria-label="Tarifalternativen und Ersparnis">
          <Lab>12. Alternativen &amp; Ersparnis</Lab>
          <div className="c15-km-table-wrap">
            <table className="c15-km-table">
              <thead>
                <tr>
                  <th scope="col">Tarif</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="c15-km-num">Monat netto</th>
                  <th scope="col" className="c15-km-num">Ersparnis vs. Alternative</th>
                  <th scope="col">Einschätzung</th>
                </tr>
              </thead>
              <tbody>
                {alternativen.map((alt) => (
                  <tr key={alt.grundtarif}>
                    <td><strong>{alt.tarifName}</strong></td>
                    <td>
                      <Pill ton={alt.zulaessig ? (alt.kontaktEmpfohlen ? "accent" : "neutral") : "warn"} size="sm">
                        {alt.zulaessig ? (alt.kontaktEmpfohlen ? "Auf Anfrage" : "Zulässig") : "Nicht ausreichend"}
                      </Pill>
                    </td>
                    <td className="c15-km-num">{euroNetto(alt.monatNetto, alt.abPreis)}</td>
                    <td className="c15-km-num">
                      {alt.ersparnisMonatNetto === null
                        ? "—"
                        : alt.ersparnisMonatNetto > 0
                          ? `${alt.abPreis ? "mind. " : ""}${euroNetto(alt.ersparnisMonatNetto)} günstiger`
                          : alt.ersparnisMonatNetto < 0
                            ? `+${euroNetto(Math.abs(alt.ersparnisMonatNetto))} teurer`
                            : `${euroNetto(0)} (gleich)`}
                    </td>
                    <td>{alt.begruendung}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Hinweise & Kontakt */}
        {empfehlung.hinweise.length > 0 && (
          <section className="c15-km-box" aria-label="Hinweise">
            <Lab>Hinweise</Lab>
            <ul className="c15-km-list">
              {empfehlung.hinweise.map((text, idx) => (
                <li key={idx} className="c15-km-meta">{text}</li>
              ))}
            </ul>
          </section>
        )}

        {empfehlung.kontaktEmpfohlen && (
          <div className="c15-km-box c15-km-box--accent">
            <div className="c15-km-zeile">
              <div className="c15-km-zeile-links">
                <div className="c15-km-meta">
                  <strong>Beratung &amp; individuelles Angebot empfohlen:</strong> Für Ihre Anforderungen erstellen wir ein maßgeschneidertes Angebot ohne automatische Buchung.
                </div>
              </div>
              {typeof onKontaktAnfragen === "function" && (
                <Btn kind="primary" size="sm" onClick={() => onKontaktAnfragen(ergebnis)}>
                  Angebot anfragen
                </Btn>
              )}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export default TarifempfehlungKarte;
