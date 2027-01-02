/* Crystal 1.5 — Betreiberkonsole: Dienstmodellanalyse & -übernahme je Mandant (P0-B, FB6-08)
   Nutzt die bestehenden Endpunkte POST /api/dienstmodell/{vergleichen,uebernehmen-vorschau,uebernehmen}.
   Ausschließlich Tokens (--v4-*, --c15-*) über automatisierung-ui.css, keine Farb-Literale, keine personenbezogenen Daten. */
import { useEffect, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalEinlass, CrystalHinweisKompakt } from "../crystal15/CrystalFormen.jsx";
import { H1, Btn, Pill, Sel, Field, Inp } from "../ui/bausteine.jsx";
import { n2 } from "../lib/format.js";
import { heute as heuteTag } from "../lib/datum.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import { modellAusServerEintrag } from "./automatisierung/Modellvergleich.jsx";
import "../crystal15/automatisierung-ui.css";

const HORIZONTE = [
  { id: "vollzyklus", label: "Vollzyklus" },
  { id: "monat", label: "Monat" },
  { id: "quartal", label: "Quartal" },
  { id: "jahr", label: "Jahr" },
];

export function naechsterTagIso(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

/**
 * Bewertet die Abbildbarkeit eines Server-Kandidaten auf die Dienstarten des Betriebs.
 * Kompatibel vor und nach Integration von 2fb3392b7 (`aufBetriebAbbildbar`, `betriebsFehlend`).
 * @param {any} eintrag
 * @returns {{ abbildbar: boolean, betriebsFehlend: string[] }}
 */
export function abbildungBewerten(eintrag) {
  const sim = eintrag && eintrag.simulation && typeof eintrag.simulation === "object" ? eintrag.simulation : {};
  const abb = sim.abbildung && typeof sim.abbildung === "object" ? sim.abbildung : null;
  const betriebsFehlend = abb && Array.isArray(abb.betriebsFehlend)
    ? abb.betriebsFehlend.filter((x) => typeof x === "string" && x)
    : (abb && Array.isArray(abb.fehlend) ? abb.fehlend.filter((x) => typeof x === "string" && x) : []);
  if (abb && typeof abb.aufBetriebAbbildbar === "boolean") {
    return { abbildbar: abb.aufBetriebAbbildbar && betriebsFehlend.length === 0, betriebsFehlend };
  }
  if (abb && abb.vollstaendig === false) {
    return { abbildbar: false, betriebsFehlend };
  }
  return { abbildbar: true, betriebsFehlend };
}

function fehlerTextAusAntwort(d, fallback) {
  if (d && d.zweifaktor === "neu-anmelden") {
    return d.fehler || "Für Betreibersitzungen ist ein zweiter Faktor Pflicht. Bitte neu anmelden.";
  }
  if (d && typeof d.fehler === "string" && d.fehler) return d.fehler;
  if (d && typeof d.code === "string" && d.code) return d.code;
  return fallback;
}

export function BetreiberDienstmodelle({
  db,
  sitz,
  initialMandantId = null,
  initialRangfolge = null,
  initialVorschau = null,
}) {
  const mandanten = useMemo(
    () => (db && Array.isArray(db.mandanten) ? db.mandanten.filter((x) => x && typeof x.id === "string" && x.id) : []),
    [db],
  );
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSicherung = !!(sitz && sitz.nurSicherung === true) || !!(z && z.nurSicherung === true);
  const istSonder = !!(sitz && (sitz.intelligence === true || sitz.platzhalter === true))
    || !!(z && (z.intelligence === true || z.platzhalter === true));
  const darfBetreiber = !!(sitz && sitz.rolle === "betreiber" && !istDemo && !istSicherung && !istSonder);

  const fruehestens = useMemo(() => naechsterTagIso(heuteTag()), []);
  const startMandantId = useMemo(() => {
    if (initialMandantId && mandanten.some((m) => m.id === initialMandantId)) return initialMandantId;
    return mandanten[0] ? mandanten[0].id : "";
  }, [initialMandantId, mandanten]);

  const [mandantId, setMandantId] = useState(startMandantId);
  const [horizont, setHorizont] = useState("vollzyklus");
  const [abDatum, setAbDatum] = useState(fruehestens);
  const [serverRangfolge, setServerRangfolge] = useState(Array.isArray(initialRangfolge) ? initialRangfolge : null);
  const [laeuftVergleich, setLaeuftVergleich] = useState(false);
  const [ladeFehler, setLadeFehler] = useState("");
  const [vorschauId, setVorschauId] = useState(initialVorschau && initialVorschau.modellId ? initialVorschau.modellId : null);
  const [serverVorschau, setServerVorschau] = useState(initialVorschau || null);
  const [vorschauFuer, setVorschauFuer] = useState(
    initialVorschau && initialVorschau.modellId
      ? {
          mandantId: initialVorschau.mandantId || startMandantId,
          modellId: initialVorschau.modellId,
          abDatum: initialVorschau.abDatum || fruehestens,
          horizont: initialVorschau.horizont || "vollzyklus",
        }
      : null,
  );
  const [laeuftVorschau, setLaeuftVorschau] = useState(false);
  const [checklisteOk, setChecklisteOk] = useState(false);
  const [laeuftUebernahme, setLaeuftUebernahme] = useState(false);
  const [fehler, setFehler] = useState("");
  const [statusMeldung, setStatusMeldung] = useState("");
  const [ergebnis, setErgebnis] = useState(null);

  const vergleichSeqRef = useRef(0);
  const vorschauSeqRef = useRef(0);
  const vorschauUeberschriftRef = useRef(null);
  const statusRef = useRef(null);

  const aktMandant = mandanten.find((x) => x.id === mandantId) || null;

  useEffect(() => {
    if (!mandantId && startMandantId) {
      setMandantId(startMandantId);
    } else if (mandantId && !mandanten.some((m) => m.id === mandantId)) {
      setMandantId(startMandantId);
    }
  }, [mandantId, mandanten, startMandantId]);

  const vorschauZuruecksetzen = () => {
    vorschauSeqRef.current += 1;
    setVorschauId(null);
    setServerVorschau(null);
    setVorschauFuer(null);
    setChecklisteOk(false);
    setLaeuftVorschau(false);
    setFehler("");
  };

  useEffect(() => {
    if (Array.isArray(initialRangfolge)) return;
    if (!darfBetreiber || !aktMandant || typeof fetch !== "function") return;
    const seq = vergleichSeqRef.current + 1;
    vergleichSeqRef.current = seq;
    setLaeuftVergleich(true);
    setLadeFehler("");
    setServerRangfolge(null);
    fetch("/api/dienstmodell/vergleichen", {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf(),
      body: JSON.stringify({ mandantId: aktMandant.id, horizont }),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (vergleichSeqRef.current !== seq) return;
        if (r.ok && d && d.ok === true && Array.isArray(d.rangfolge)) {
          setServerRangfolge(d.rangfolge);
          setLadeFehler("");
        } else {
          setLadeFehler(fehlerTextAusAntwort(d, "Serververgleich derzeit nicht verfügbar — keine Schätzwerte angezeigt."));
        }
      })
      .catch(() => {
        if (vergleichSeqRef.current === seq) {
          setLadeFehler("Serververgleich derzeit nicht erreichbar — keine Schätzwerte angezeigt.");
        }
      })
      .finally(() => {
        if (vergleichSeqRef.current === seq) setLaeuftVergleich(false);
      });
  }, [aktMandant, darfBetreiber, horizont, initialRangfolge]);

  const modelle = useMemo(() => {
    if (!aktMandant || !Array.isArray(serverRangfolge)) return [];
    return serverRangfolge.filter((k) => k && typeof k === "object").slice(0, 6).map((k) => {
      const basis = modellAusServerEintrag(k, aktMandant);
      const abb = abbildungBewerten(k);
      const abbildbar = typeof basis.abbildbar === "boolean" ? basis.abbildbar && abb.abbildbar : abb.abbildbar;
      const betriebsFehlend = Array.isArray(basis.betriebsFehlend) && basis.betriebsFehlend.length
        ? basis.betriebsFehlend
        : abb.betriebsFehlend;
      return { ...basis, abbildbar, betriebsFehlend };
    });
  }, [aktMandant, serverRangfolge]);

  const gewaehlt = modelle.find((x) => x.id === vorschauId) || null;
  const vorschauPasst = !!(
    aktMandant
    && gewaehlt
    && serverVorschau
    && serverVorschau.vorschauHash
    && vorschauFuer
    && vorschauFuer.mandantId === aktMandant.id
    && vorschauFuer.modellId === gewaehlt.id
    && vorschauFuer.abDatum === abDatum
    && vorschauFuer.horizont === horizont
    && (!serverVorschau.mandantId || serverVorschau.mandantId === aktMandant.id)
  );

  const mandantWechseln = (neuId) => {
    setMandantId(neuId);
    vorschauZuruecksetzen();
    setStatusMeldung("");
    setErgebnis(null);
  };

  const horizontWechseln = (neuHorizont) => {
    setHorizont(neuHorizont);
    vorschauZuruecksetzen();
    setStatusMeldung("");
    setErgebnis(null);
  };

  const datumWechseln = (neuDatum) => {
    setAbDatum(neuDatum);
    vorschauZuruecksetzen();
    setStatusMeldung("");
    setErgebnis(null);
  };

  const vorschauPruefen = async (id) => {
    if (!aktMandant || !darfBetreiber || laeuftVorschau || laeuftUebernahme) return;
    const item = modelle.find((x) => x.id === id);
    if (!item || !item.abbildbar) return;
    const seq = vorschauSeqRef.current + 1;
    vorschauSeqRef.current = seq;
    setVorschauId(id);
    setServerVorschau(null);
    setVorschauFuer(null);
    setChecklisteOk(false);
    setFehler("");
    setStatusMeldung("");
    setErgebnis(null);
    if (!abDatum || abDatum < fruehestens) {
      setFehler(`Startdatum darf nicht rückwirkend sein. Frühestens zulässig ist ${fruehestens}.`);
      return;
    }
    if (typeof fetch !== "function") return;
    setLaeuftVorschau(true);
    try {
      const r = await fetch("/api/dienstmodell/uebernehmen-vorschau", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ mandantId: aktMandant.id, modellId: id, abDatum, horizont }),
      });
      const d = await r.json().catch(() => ({}));
      if (vorschauSeqRef.current !== seq) return;
      if (r.ok && d && d.ok === true && d.vorschau) {
        setServerVorschau(d.vorschau);
        setVorschauFuer({ mandantId: aktMandant.id, modellId: id, abDatum, horizont });
        setTimeout(() => {
          if (vorschauUeberschriftRef.current) vorschauUeberschriftRef.current.focus();
        }, 0);
      } else {
        setFehler(fehlerTextAusAntwort(d, "Auswirkungsvorschau derzeit nicht verfügbar."));
      }
    } catch {
      if (vorschauSeqRef.current === seq) setFehler("Server derzeit nicht erreichbar.");
    } finally {
      if (vorschauSeqRef.current === seq) setLaeuftVorschau(false);
    }
  };

  const uebernehmen = async () => {
    if (!aktMandant || !gewaehlt || !gewaehlt.abbildbar || laeuftUebernahme) return;
    if (!checklisteOk) {
      setFehler("Bitte zuerst die rechtliche Checkliste und den Mandanten ausdrücklich bestätigen.");
      return;
    }
    if (!vorschauPasst) {
      setFehler("Die Vorschau ist nicht aktuell oder gehört zu einem anderen Mandanten/Startdatum. Bitte erneut prüfen.");
      return;
    }
    setLaeuftUebernahme(true);
    setFehler("");
    setStatusMeldung("");
    try {
      const r = await fetch("/api/dienstmodell/uebernehmen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({
          mandantId: aktMandant.id,
          modellId: gewaehlt.id,
          abDatum,
          horizont,
          checklisteBestaetigt: true,
          vorschauHash: serverVorschau.vorschauHash,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d && d.ok === true && d.uebernommen) {
        setErgebnis({
          mandantName: aktMandant.name,
          modellName: gewaehlt.name,
          modellId: d.uebernommen.id,
          gueltigAb: d.uebernommen.gueltigAb || abDatum,
          hinweis: d.entwurfHinweis || "",
        });
        setStatusMeldung(`${gewaehlt.name} wurde für ${aktMandant.name} ab ${d.uebernommen.gueltigAb || abDatum} übernommen (ID ${d.uebernommen.id}).`);
        setServerVorschau(null);
        setVorschauFuer(null);
        setVorschauId(null);
        setChecklisteOk(false);
        setTimeout(() => {
          if (statusRef.current) statusRef.current.focus();
        }, 0);
      } else {
        setFehler(fehlerTextAusAntwort(d, "Übernahme nicht möglich."));
      }
    } catch {
      setFehler("Server derzeit nicht erreichbar.");
    } finally {
      setLaeuftUebernahme(false);
    }
  };

  if (!darfBetreiber) {
    return (
      <section aria-label="Dienstmodelle">
        <H1 rubrik="Betreiber" sub="Aggregierte Modellanalyse und kontrollierte Übernahme für Mandanten dieses Datenraums.">
          Dienstmodelle
        </H1>
        <p className="p0-hinweis" role="alert">
          Die Betreiber-Dienstmodellanalyse ist nur mit einer aktiven Betreibersitzung außerhalb von Demo- und Sicherungsmodus verfügbar.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Dienstmodelle für Mandanten" style={{ display: "grid", gap: 14 }}>
      <H1
        rubrik="Betreiber"
        sub="Vergleich und Übernahme von Schichtmodellen ohne personenbezogene Daten. Änderungen wirken frühestens ab morgen und werden protokolliert."
      >
        Dienstmodelle
      </H1>

      <CrystalHinweisKompakt titel="Schutzregeln, Datenraum & Zwei-Faktor" detailsLabel="Hinweis">
        Es werden ausschließlich Kennzahlen und Aggregate des gewählten Mandanten aus diesem Datenraum berechnet — keine Namen, keine E-Mail-Adressen und keine Einzelpläne.
        Betriebe in eigenen Datenräumen sind hier bewusst nicht auswählbar. Eine Übernahme setzt eine aktuelle Vorschau, die Bestätigung der rechtlichen Checkliste und in der Auslieferung eine mit zweitem Faktor geprüfte Betreibersitzung voraus.
      </CrystalHinweisKompakt>

      {mandanten.length === 0 ? (
        <CrystalKarte className="p0-karte">
          <p className="p0-hinweis" role="status">
            In diesem Datenraum sind aktuell keine Mandanten vorhanden.
          </p>
        </CrystalKarte>
      ) : (
        <>
          <CrystalKarte className="p0-karte">
            <div className="p0-raster">
              <Field label="Mandant" hint="Zielbetrieb für Vergleich und Übernahme.">
                <Sel
                  id="dm-betreiber-mandant"
                  aria-label="Mandant für Dienstmodellvergleich auswählen"
                  value={mandantId}
                  onChange={(e) => mandantWechseln(e.target.value)}
                >
                  {mandanten.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Vergleichshorizont" hint="Bestimmt Simulationszeitraum und Vorschau.">
                <Sel
                  id="dm-betreiber-horizont"
                  aria-label="Vergleichshorizont auswählen"
                  value={horizont}
                  onChange={(e) => horizontWechseln(e.target.value)}
                >
                  {HORIZONTE.map((h) => (
                    <option key={h.id} value={h.id}>{h.label}</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Startdatum (Übernahme)" hint={`Frühestens ${fruehestens} (nie rückwirkend).`}>
                <Inp
                  id="dm-betreiber-abdatum"
                  type="date"
                  min={fruehestens}
                  aria-label="Startdatum für Übernahme"
                  value={abDatum}
                  onChange={(e) => datumWechseln(e.target.value)}
                />
              </Field>
            </div>
          </CrystalKarte>

          {statusMeldung && (
            <CrystalKarte className="p0-karte" role="status" tabIndex={-1} ref={statusRef}>
              <p className="p0-hinweis" style={{ color: "var(--v4-text)", fontWeight: 600 }}>{statusMeldung}</p>
              {ergebnis && ergebnis.hinweis && (
                <p className="p0-hinweis">{ergebnis.hinweis}</p>
              )}
            </CrystalKarte>
          )}

          {ladeFehler && (
            <CrystalKarte className="p0-karte">
              <p className="p0-hinweis" role="alert">{ladeFehler}</p>
            </CrystalKarte>
          )}

          {!Array.isArray(serverRangfolge) && !ladeFehler && (
            <p className="p0-hinweis" role="status">
              {laeuftVergleich
                ? `Modellvergleich für ${aktMandant ? aktMandant.name : "den Mandanten"} wird über den Server berechnet …`
                : "Noch kein Serververgleich geladen."}
            </p>
          )}

          {modelle.length > 0 && (
            <div className="p0-raster" role="list" aria-label={`Modellkandidaten für ${aktMandant ? aktMandant.name : "Mandant"}`}>
              {modelle.map((item, idx) => (
                <CrystalKarte key={item.id} className="p0-karte" role="listitem">
                  <div className="p0-kopf">
                    <div className="p0-titelgruppe">
                      <h3 className="p0-titel">{item.rang ?? idx + 1}. {item.name}</h3>
                      <p className="p0-unter">{item.erklaerung}</p>
                    </div>
                    <Pill tone={item.status === "empfohlen" ? "ok" : item.status === "nicht_ohne_ausnahme_zulaessig" ? "danger" : "warn"} size="sm">
                      <span aria-hidden="true">{item.status === "empfohlen" ? "● " : item.status === "nicht_ohne_ausnahme_zulaessig" ? "▲ " : "◆ "}</span>
                      {item.gesamtScore !== null ? `${item.gesamtScore} Pkt.` : item.statusLabel}
                    </Pill>
                  </div>

                  <div className="p0-kennzahlen">
                    <div className="p0-wert"><small>Abdeckung</small><b>{item.deckung !== null ? `${item.deckung} %` : "nicht bewertbar"}</b></div>
                    <div className="p0-wert"><small>Wochenstunden</small><b>{item.wochenstunden !== null ? `${n2(item.wochenstunden)} h` : "nicht bewertbar"}</b></div>
                    <div className="p0-wert"><small>Rechtskonformität</small><b>{item.rechtScore !== null ? `${item.rechtScore} %` : "nicht bewertbar"}</b></div>
                    <div className="p0-wert"><small>Quali-Risiko</small><b>{item.qualRisiko}</b></div>
                  </div>

                  {item.harteBlocker.length > 0 && (
                    <p className="p0-hinweis" role="alert">{item.harteBlocker.join(" · ")}</p>
                  )}

                  <div>
                    <p className="p0-hinweis" style={{ marginBottom: 6 }}>Belastbarkeit bei Ausfallquote</p>
                    <div className="p0-resilienz" role="list" aria-label={`Belastbarkeit ${item.name}`}>
                      {item.stufen.map((st) => (
                        <div key={st.pct} className="p0-stufe" data-ton={st.ton} role="listitem">
                          <small>{st.pct} %</small>
                          <b>{st.label}</b>
                        </div>
                      ))}
                    </div>
                  </div>

                  {item.id !== "bestand" && (
                    !item.abbildbar ? (
                      <div className="p0-aktionen" style={{ display: "grid", gap: 6 }}>
                        <p className="p0-hinweis" role="note">
                          Übernahme derzeit nicht direkt möglich: Im Betrieb fehlen passende Dienstarten
                          {item.betriebsFehlend.length > 0 ? ` (${item.betriebsFehlend.join(", ")})` : ""}.
                          Bitte zuerst die fehlenden Dienstarten im Mandantenbetrieb anlegen.
                        </p>
                        <div>
                          <Btn size="sm" kind="quiet" disabled aria-label={`Auswirkung prüfen für ${item.name} nicht verfügbar`}>
                            Auswirkung prüfen
                          </Btn>
                        </div>
                      </div>
                    ) : (
                      <div className="p0-aktionen">
                        <Btn
                          size="sm"
                          kind={idx === 0 ? "primary" : "quiet"}
                          disabled={laeuftVorschau || laeuftUebernahme}
                          aria-label={`Auswirkung prüfen für ${item.name}`}
                          onClick={() => vorschauPruefen(item.id)}
                        >
                          Auswirkung prüfen
                        </Btn>
                      </div>
                    )
                  )}
                </CrystalKarte>
              ))}
            </div>
          )}

          {gewaehlt && (
            <CrystalEinlass role="region" aria-label={`Auswirkungsvorschau ${gewaehlt.name}`} className="p0-karte">
              <div className="p0-kopf">
                <div className="p0-titelgruppe">
                  <h3 className="p0-titel" tabIndex={-1} ref={vorschauUeberschriftRef}>
                    Auswirkungsvorschau: {gewaehlt.name} ({aktMandant ? aktMandant.name : mandantId})
                  </h3>
                  <p className="p0-unter">
                    Benötigt {gewaehlt.gruppen !== null ? gewaehlt.gruppen : "unbekannt"} Bereiche (aktuell {gewaehlt.einheiten}) · {gewaehlt.wochenstunden !== null ? `${n2(gewaehlt.wochenstunden)} h/Woche` : "Wochenstunden nicht bewertbar"}
                  </p>
                </div>
              </div>

              {laeuftVorschau && <p className="p0-hinweis" role="status">Vorschau wird vom Server berechnet …</p>}

              {serverVorschau && (
                <div className="p0-kennzahlen">
                  <div className="p0-wert"><small>Betroffene Personen</small><b>{serverVorschau.betroffenePersonen ?? "—"}</b></div>
                  <div className="p0-wert"><small>Reservepool unverändert</small><b>{serverVorschau.reservePoolUnveraendert ?? "—"}</b></div>
                  <div className="p0-wert"><small>Deckungsgrad</small><b>{serverVorschau.deckungsgradVorher ?? "—"} % → {serverVorschau.deckungsgradNachher ?? "—"} %</b></div>
                  <div className="p0-wert"><small>Ruhezeitverstöße</small><b>{serverVorschau.ruhezeitVorher ?? "—"} → {serverVorschau.ruhezeitNachher ?? "—"}</b></div>
                </div>
              )}

              <p className="p0-hinweis">
                {gewaehlt.erklaerung} Vergangene und abgeschlossene Monate, bestehende Abweichungen und Abwesenheiten bleiben unverändert.
                {serverVorschau && serverVorschau.vorschauHash ? ` (Vorschau-ID ${serverVorschau.vorschauHash}, ab ${serverVorschau.abDatum})` : ""}
              </p>

              {serverVorschau && Array.isArray(serverVorschau.checklisteRecht) && serverVorschau.checklisteRecht.length > 0 && (
                <ul className="p0-reife-liste" aria-label="Rechtliche Prüfpunkte vor Übernahme">
                  {serverVorschau.checklisteRecht.map((punkt, i) => (
                    <li key={i} className="p0-reife-zeile">
                      <span className="p0-reife-text">{punkt}</span>
                    </li>
                  ))}
                </ul>
              )}

              <label className="p0-hinweis" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="dm-betreiber-checkliste"
                  type="checkbox"
                  checked={checklisteOk}
                  onChange={(e) => setChecklisteOk(e.target.checked)}
                />
                Rechtliche Voraussetzungen und Startdatum ({serverVorschau ? serverVorschau.abDatum : abDatum}) für {aktMandant ? aktMandant.name : mandantId} geprüft
              </label>

              <div className="p0-aktionen">
                <Btn
                  kind="primary"
                  size="sm"
                  disabled={!gewaehlt.abbildbar || !checklisteOk || !vorschauPasst || laeuftUebernahme}
                  onClick={uebernehmen}
                >
                  {laeuftUebernahme ? "Wird übernommen …" : "Für Mandant übernehmen"}
                </Btn>
                <Btn kind="quiet" size="sm" disabled={laeuftUebernahme} onClick={vorschauZuruecksetzen}>
                  Schließen
                </Btn>
              </div>

              {fehler && <p className="p0-hinweis" role="alert">{fehler}</p>}
            </CrystalEinlass>
          )}
        </>
      )}
    </section>
  );
}
