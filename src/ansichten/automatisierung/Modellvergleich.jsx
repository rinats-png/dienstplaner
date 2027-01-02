/* Crystal 1.5 — Modellvergleich (P0-B § 5)
   Eingebunden in planung -> folge über Seg („Aktive Modelle | Vergleichen“).
   4 Kennzahlen je Modellkarte, 0/5/10/20/30-%-Belastbarkeitsstreifen, deutsche Erklärung,
   Auswirkungsvorschau vor Übernahme (0 Entwicklertabellen). */
import { useEffect, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalAussparung, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { n2 } from "../../lib/format.js";
import { heute as heuteTag } from "../../lib/datum.js";
import { darf } from "../../lib/berechtigung.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { kiBetriebsEntscheidung } from "../../../server/lib/ki-steuerung.mjs";
import { istZeitfehler, strukturiertenFehlerText } from "../intelligence/fehler-meldungen.js";
import "../../crystal15/automatisierung-ui.css";

function naechsterTagIso(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

const AUSFALL_STUFEN = [0, 5, 10, 20, 30];

function istValideF8Antwort(d) {
  return !!(d
    && d.ok === true
    && typeof d.stichtag === "string"
    && typeof d.zyklusTage === "number"
    && Array.isArray(d.zustaende)
    && Array.isArray(d.bewertung)
    && d.ebenen && typeof d.ebenen === "object"
    && typeof d.hinweis === "string");
}

function istValideF8Erklaerung(e) {
  return !!(e
    && typeof e === "object"
    && e.verfuegbar === true
    && e.quelle === "gemini"
    && typeof e.text === "string"
    && e.text.trim().length > 0
    && e.kennzeichnung
    && typeof e.kennzeichnung === "object"
    && e.kennzeichnung.kiGestuetzt === true
    && e.kennzeichnung.entwurf === true
    && e.kennzeichnung.veroeffentlicht === false);
}

function f8ZustandTon(zustand) {
  if (zustand === "regelkonform") return "ok";
  if (zustand === "Regelbefunde") return "danger";
  if (zustand === "rechnerisch unterdeckt" || zustand === "geringe Reserve" || zustand === "hohe Wechselbelastung") {
    return "warn";
  }
  return "neutral";
}

export function modellAusServerEintrag(k, m) {
  const sim = k && k.simulation && typeof k.simulation === "object" ? k.simulation : {};
  const leg = sim.legalitaet && typeof sim.legalitaet === "object" ? sim.legalitaet : {};
  const bes = sim.besetzung && typeof sim.besetzung === "object" ? sim.besetzung : {};
  const zuo = sim.zuordnung && typeof sim.zuordnung === "object" ? sim.zuordnung : {};
  const soll = sim.sollzeit && typeof sim.sollzeit === "object" ? sim.sollzeit : {};
  const stress = Array.isArray(sim.stresstest) ? sim.stresstest : [];
  const kat = k && k.kategorien && typeof k.kategorien === "object" ? k.kategorien : {};
  const blocker = Array.isArray(k && k.harteBlocker) ? k.harteBlocker : [];
  const saetze = Array.isArray(k && k.erklaerSaetze) ? k.erklaerSaetze : [];

  const deckung = bes.status === "gemessen" && typeof bes.deckungsgradPct === "number"
    ? Math.round(bes.deckungsgradPct)
    : null;
  const wochenstunden = typeof leg.wochenstunden === "number"
    ? leg.wochenstunden
    : (typeof soll.modellWochenstunden === "number" ? soll.modellWochenstunden : null);
  const sollWochenstunden = typeof soll.sollWochenstunden === "number" ? soll.sollWochenstunden : null;
  const rechtScore = kat.rechtskonformitaet && kat.rechtskonformitaet.status === "gemessen" && typeof kat.rechtskonformitaet.score === "number"
    ? Math.round(kat.rechtskonformitaet.score)
    : null;
  const gesamtScore = typeof k.gesamtScore === "number" ? Math.round(k.gesamtScore) : null;
  const statusLabel = k.status === "empfohlen"
    ? "empfohlen"
    : k.status === "nicht_ohne_ausnahme_zulaessig"
      ? "Blocker"
      : "nicht bewertbar";
  const qualLuecken = typeof bes.qualifikationsLuecken === "number" ? bes.qualifikationsLuecken : null;
  const qualRisiko = bes.status !== "gemessen" || qualLuecken === null
    ? (sim.kleingruppeHinweis ? "verdeckt" : "nicht bewertbar")
    : qualLuecken === 0 ? "Gering" : qualLuecken <= 2 ? "Mittel" : "Hoch";

  const stufen = AUSFALL_STUFEN.map((pct) => {
    const anteil = pct / 100;
    const eintrag = stress.find((x) => x && x.modus === "gleichmaessig" && Math.abs(Number(x.anteil) - anteil) < 0.001)
      || stress.find((x) => x && Math.abs(Number(x.anteil) - anteil) < 0.001)
      || null;
    if (!eintrag || bes.status !== "gemessen") return { pct, ton: "neutral", label: "offen" };
    if (eintrag.haltbar === true) return { pct, ton: "ok", label: "● stabil" };
    if (Number(eintrag.leereSchichten) > 0) return { pct, ton: "danger", label: "▲ Lücke" };
    return { pct, ton: "warn", label: "◆ eng" };
  });

  const abb = sim.abbildung && typeof sim.abbildung === "object" ? sim.abbildung : null;
  const betriebsFehlend = abb && Array.isArray(abb.betriebsFehlend)
    ? abb.betriebsFehlend.filter((x) => typeof x === "string" && x)
    : [];
  const abbildbar = abb && typeof abb.aufBetriebAbbildbar === "boolean"
    ? abb.aufBetriebAbbildbar && betriebsFehlend.length === 0
    : !(abb && abb.vollstaendig === false);

  return {
    id: k.modellId,
    rang: Number.isInteger(k.rang) ? k.rang : null,
    name: k.modellName || k.modellId,
    status: k.status || "nicht_bewertbar",
    statusLabel,
    gesamtScore,
    harteBlocker: blocker,
    kategorien: kat,
    erklaerung: saetze.length ? saetze[0] : (blocker.length ? blocker[0] : "Keine Bewertung verfügbar."),
    erklaerSaetze: saetze,
    gruppen: typeof zuo.gruppenAnzahl === "number" ? zuo.gruppenAnzahl : null,
    einheiten: Math.max(0, ((m && m.einheiten) || []).filter((e) => e && !e.pool).length),
    wochenstunden,
    sollWochenstunden,
    deckung,
    rechtScore,
    ruhezeitVerletzungen: typeof leg.ruhezeitVerletzungen === "number" ? leg.ruhezeitVerletzungen : null,
    qualRisiko,
    stufen,
    abbildbar,
    betriebsFehlend,
  };
}

export function Modellvergleich({ sitz, akt, gehZu = null, initialRangfolge = null }) {
  const m = sitz && sitz.mandant;
  const mId = m && m.id;
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSicherung = !!(sitz && sitz.nurSicherung === true) || !!(z && z.nurSicherung === true);
  const istSonder = !!(sitz && (sitz.intelligence === true || sitz.platzhalter === true || sitz.support === true))
    || !!(z && (z.intelligence === true || z.platzhalter === true || z.support === true));
  const serverRolle = (sitz && sitz.zugangRolle) || (z && z.rolle)
    || (sitz && sitz.rolle === "betreiber" ? "betreiber" : null)
    || (sitz && sitz.person && sitz.person.rolle) || null;
  /* Exakter Abgleich mit server/funktionen/dienstmodell.mjs (VERGLEICH_ROLLEN / UEBERNAHME_ROLLEN / wirksameRolle). */
  const personenRolle = sitz && sitz.person && sitz.person.rolle ? sitz.person.rolle : null;
  const darfVergleichen = !!(sitz && !istDemo && !istSicherung && !istSonder
    && ["leitung", "planer", "kunde", "betreiber"].includes(serverRolle)
    && (serverRolle === "betreiber" || !personenRolle || ["leitung", "planer"].includes(personenRolle)));
  /* Exakter Abgleich mit server/lib/schichtmodell-analyse.mjs (F8_ROLLEN = ["leitung"]),
     server/lib/intelligence/positivliste.mjs und server/funktionen/schichtmodell-analyse.mjs. */
  const f8Aktiv = !!(sitz && !istDemo && !istSicherung && !istSonder
    && serverRolle === "leitung"
    && (!personenRolle || personenRolle === "leitung")
    && kiBetriebsEntscheidung(m && m.einstellungen, "F8") === "OK");
  const editierbar = !!(sitz && !istDemo && !istSicherung && !istSonder
    && ["leitung", "kunde", "betreiber"].includes(serverRolle)
    && (darf(sitz, "pattern.edit") || darf(sitz, "org.edit")));
  const darfDienste = darf(sitz, "org.edit");
  const entwurfKontext = akt && typeof akt.entwurfKontext === "function" ? akt.entwurfKontext() : null;
  const zielSprung = typeof gehZu === "function"
    ? gehZu
    : (entwurfKontext && typeof entwurfKontext.setView === "function" ? entwurfKontext.setView : null);
  const [vorschauId, setVorschauId] = useState(null);
  const [serverVorschau, setServerVorschau] = useState(null);
  const [vorschauLaedt, setVorschauLaedt] = useState(false);
  const [checklisteOk, setChecklisteOk] = useState(false);
  const [serverRangfolge, setServerRangfolge] = useState(Array.isArray(initialRangfolge) ? initialRangfolge : null);
  const [f8Zustand, setF8Zustand] = useState(null);
  const [f8Fehler, setF8Fehler] = useState(null);
  const [f8Rev, setF8Rev] = useState(0);
  const [ladeFehler, setLadeFehler] = useState("");
  const [meldung, setMeldung] = useState("");
  const [uebernimmt, setUebernimmt] = useState(false);
  const aktivRef = useRef(true);
  const uebernimmtRef = useRef(false);
  const vorschauSeqRef = useRef(0);
  const mandantRef = useRef(mId);
  const vorherMandantRef = useRef(mId);
  mandantRef.current = mId;
  const abDatum = useMemo(() => naechsterTagIso(heuteTag()), []);

  useEffect(() => {
    aktivRef.current = true;
    return () => {
      aktivRef.current = false;
      vorschauSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (vorherMandantRef.current === mId) return;
    vorherMandantRef.current = mId;
    vorschauSeqRef.current += 1;
    setVorschauId(null);
    setServerVorschau(null);
    setVorschauLaedt(false);
    setChecklisteOk(false);
    setMeldung("");
    setLadeFehler("");
    setF8Zustand(null);
    setF8Fehler(null);
    if (!Array.isArray(initialRangfolge)) setServerRangfolge(null);
  }, [mId, initialRangfolge]);

  useEffect(() => {
    if (Array.isArray(initialRangfolge)) return;
    if (!mId || !darfVergleichen || typeof fetch !== "function") return;
    let aktiv = true;
    setLadeFehler("");
    fetch("/api/dienstmodell/vergleichen", {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf(),
      body: JSON.stringify({ mandantId: mId }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!aktiv) return;
        if (d && d.ok === true && Array.isArray(d.rangfolge)) {
          setServerRangfolge(d.rangfolge);
          setLadeFehler("");
        } else {
          setLadeFehler("Serververgleich derzeit nicht verfügbar — keine Schätzwerte angezeigt.");
        }
      })
      .catch(() => {
        if (aktiv) setLadeFehler("Serververgleich derzeit nicht erreichbar — keine Schätzwerte angezeigt.");
      });
    return () => { aktiv = false; };
  }, [mId, darfVergleichen, initialRangfolge]);

  useEffect(() => {
    if (!mId || !f8Aktiv || typeof fetch !== "function") {
      setF8Zustand(null);
      setF8Fehler(null);
      return;
    }
    let aktiv = true;
    setF8Fehler(null);
    fetch("/api/schichtmodell-analyse", {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf(),
      body: JSON.stringify({}),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!aktiv) return;
        if (r.ok && istValideF8Antwort(d)) {
          setF8Zustand({ mandantId: mId, daten: d });
          setF8Fehler(null);
          return;
        }
        setF8Zustand(null);
        if (r.ok) {
          setF8Fehler({ mandantId: mId, text: "Die Schichtmodell-Analyse konnte nicht verarbeitet werden." });
          return;
        }
        const strukt = strukturiertenFehlerText({ daten: d }, r.status);
        const text = r.status === 401
          ? "Die Anmeldung ist abgelaufen. Bitte neu anmelden."
          : strukt
            ? strukt
            : r.status === 422 && d && d.code === "KEIN_ZYKLUS"
              ? "Es ist keine prüfbare Schichtfolge hinterlegt."
              : r.status === 503 || r.status === 504
                ? "Die Schichtmodell-Analyse ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen."
                : "Die Schichtmodell-Analyse konnte derzeit nicht geladen werden.";
        setF8Fehler({ mandantId: mId, text });
      })
      .catch((err) => {
        if (!aktiv) return;
        setF8Zustand(null);
        setF8Fehler({
          mandantId: mId,
          text: istZeitfehler(err)
            ? "Die Schichtmodell-Analyse hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
            : "Die Schichtmodell-Analyse ist derzeit nicht erreichbar.",
        });
      });
    return () => { aktiv = false; };
  }, [mId, f8Aktiv, f8Rev]);

  const modelle = useMemo(() => {
    if (!m || !Array.isArray(serverRangfolge)) return [];
    return serverRangfolge.map((k) => modellAusServerEintrag(k, m));
  }, [m, serverRangfolge]);

  if (!m) return null;
  const f8Analyse = f8Aktiv && f8Zustand && f8Zustand.mandantId === mId ? f8Zustand.daten : null;
  const f8FehlerText = f8Aktiv && !f8Analyse && f8Fehler && f8Fehler.mandantId === mId ? f8Fehler.text : "";
  const f8Erklaerung = f8Analyse && istValideF8Erklaerung(f8Analyse.erklaerung) ? f8Analyse.erklaerung : null;
  const gewaehlt = modelle.find((x) => x.id === vorschauId) || null;

  const vorschauPruefen = async (id) => {
    if (uebernimmtRef.current) return;
    const seq = ++vorschauSeqRef.current;
    setVorschauId(id);
    setServerVorschau(null);
    setChecklisteOk(false);
    setMeldung("");
    if (typeof fetch !== "function") {
      setVorschauLaedt(false);
      return;
    }
    setVorschauLaedt(true);
    try {
      const r = await fetch("/api/dienstmodell/uebernehmen-vorschau", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ mandantId: m.id, modellId: id, abDatum }),
      });
      const d = await r.json().catch(() => ({}));
      if (!aktivRef.current || seq !== vorschauSeqRef.current) return;
      if (r.ok && d.ok === true && d.vorschau) setServerVorschau(d.vorschau);
      else setMeldung(d.fehler || d.code || "Vorschau derzeit nicht verfügbar.");
    } catch {
      if (aktivRef.current && seq === vorschauSeqRef.current) setMeldung("Server derzeit nicht erreichbar.");
    } finally {
      if (aktivRef.current && seq === vorschauSeqRef.current) setVorschauLaedt(false);
    }
  };

  const uebernehmen = async () => {
    if (uebernimmtRef.current || !gewaehlt || !gewaehlt.abbildbar) return;
    if (!checklisteOk) {
      setMeldung("Bitte zuerst die rechtliche Checkliste bestätigen.");
      return;
    }
    if (!serverVorschau || !serverVorschau.vorschauHash) {
      setMeldung("Bitte zuerst die aktuelle Auswirkungsvorschau vom Server laden.");
      return;
    }
    const reqMandant = m.id;
    uebernimmtRef.current = true;
    setUebernimmt(true);
    try {
      const r = await fetch("/api/dienstmodell/uebernehmen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({
          mandantId: reqMandant,
          modellId: gewaehlt.id,
          abDatum,
          checklisteBestaetigt: true,
          vorschauHash: serverVorschau.vorschauHash,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok === true) {
        const kontext = akt && typeof akt.entwurfKontext === "function" ? akt.entwurfKontext() : null;
        const nachladen = kontext && typeof kontext.serverstandNachladen === "function"
          ? kontext.serverstandNachladen
          : null;
        let nachgeladen = false;
        if (nachladen) {
          try {
            nachgeladen = (await nachladen(null)) === true;
          } catch {
            nachgeladen = false;
          }
        }
        if (aktivRef.current && mandantRef.current === reqMandant) {
          setServerVorschau(null);
          setChecklisteOk(false);
          setF8Rev((n) => n + 1);
          setMeldung(
            nachgeladen
              ? `${gewaehlt.name} ab ${abDatum} übernommen.`
              : `${gewaehlt.name} ab ${abDatum} übernommen. Die Ansicht konnte nicht automatisch aktualisiert werden — bitte neu laden.`,
          );
        }
      } else if (aktivRef.current && mandantRef.current === reqMandant) {
        setMeldung(d.fehler || d.code || "Übernahme nicht möglich.");
      }
    } catch {
      if (aktivRef.current && mandantRef.current === reqMandant) setMeldung("Server derzeit nicht erreichbar.");
    } finally {
      uebernimmtRef.current = false;
      if (aktivRef.current) setUebernimmt(false);
    }
  };

  return (
    <section aria-label="Dienstmodelle vergleichen" style={{ display: "grid", gap: 14 }}>
      <CrystalHinweisKompakt titel="Vergleichsbasis & reproduzierbarer Seed" detailsLabel="Hinweis">
        Die Rangfolge bewertet Abdeckung, Wochenarbeitszeit, Rechtskonformität, Belastbarkeit und Qualifikationsträger-Risiko über den realen Bestand.
        Fehlende Eingangsdaten werden ehrlich als „nicht bewertbar“ ausgewiesen. Eine Übernahme erfolgt erst nach bestätigter Auswirkungsvorschau.
      </CrystalHinweisKompakt>

      {!Array.isArray(serverRangfolge) && (
        <p className="p0-hinweis" role="status">
          {!darfVergleichen
            ? "Der serverseitige Modellvergleich ist nur für Leitung, Planung und Betreiber außerhalb des Demo-Modus verfügbar."
            : (ladeFehler || "Modellvergleich wird über den Server berechnet …")}
        </p>
      )}

      <div className="p0-raster">
        {modelle.map((item, idx) => (
          <CrystalKarte key={item.id} className="p0-karte">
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

            {editierbar && item.id !== "bestand" && (
              !item.abbildbar ? (
                <div className="p0-aktionen" style={{ display: "grid", gap: 6 }}>
                  <p className="p0-hinweis" role="note">
                    Übernahme derzeit nicht direkt möglich: Im Betrieb fehlen passende Dienstarten
                    {item.betriebsFehlend.length > 0 ? ` (${item.betriebsFehlend.join(", ")})` : ""}.
                    Bitte zuerst die fehlenden Dienstarten unter „Dienste“ anlegen.
                  </p>
                  {darfDienste && zielSprung ? (
                    <div>
                      <Btn size="sm" kind="plain" onClick={() => zielSprung("dienste")}>
                        Dienstarten öffnen
                      </Btn>
                    </div>
                  ) : !darfDienste ? (
                    <p className="p0-hinweis" role="note">
                      Änderung durch die Organisationsleitung.
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="p0-aktionen">
                  <Btn size="sm" kind={idx === 0 ? "primary" : "plain"} disabled={uebernimmt} aria-label={`Auswirkung prüfen: ${item.name}`} onClick={() => vorschauPruefen(item.id)}>
                    Auswirkung prüfen
                  </Btn>
                </div>
              )
            )}
          </CrystalKarte>
        ))}
      </div>

      {gewaehlt && (
        <CrystalAussparung
          aria-label={`Auswirkungsvorschau: ${gewaehlt.name}`}
          style={{ paddingRight: 64 }}
        >
          <div className="p0-kopf" style={{ marginBottom: 10 }}>
            <div className="p0-titelgruppe">
              <h3 className="p0-titel">Auswirkungsvorschau: {gewaehlt.name}</h3>
              <p className="p0-unter">
                Benötigt {gewaehlt.gruppen !== null ? gewaehlt.gruppen : "unbekannt"} Bereiche (aktuell {gewaehlt.einheiten}) · {gewaehlt.wochenstunden !== null ? `${n2(gewaehlt.wochenstunden)} h/Woche` : "Wochenstunden nicht bewertbar"}
              </p>
            </div>
          </div>
          <p className="p0-hinweis" style={{ marginBottom: 10 }}>
            {gewaehlt.erklaerung} Veröffentlichte Tage bleiben bis zur nächsten Freigabe unverändert.
            {serverVorschau && serverVorschau.vorschauHash ? ` (Vorschau-ID ${serverVorschau.vorschauHash}, ab ${serverVorschau.abDatum})` : ""}
          </p>
          <label className="p0-hinweis" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
            <input type="checkbox" checked={checklisteOk} disabled={uebernimmt} onChange={(e) => setChecklisteOk(e.target.checked)} />
            Rechtliche Voraussetzungen und Startdatum ({abDatum}) geprüft
          </label>
          <div className="p0-aktionen">
            <Btn kind="primary" size="sm" disabled={uebernimmt || vorschauLaedt || !gewaehlt.abbildbar || !checklisteOk || !serverVorschau || !serverVorschau.vorschauHash} onClick={uebernehmen}>
              {uebernimmt ? "Übernimmt …" : "Als Planungsgrundlage übernehmen"}
            </Btn>
            <Btn kind="quiet" size="sm" disabled={uebernimmt} aria-label={`Auswirkungsvorschau schließen: ${gewaehlt.name}`} onClick={() => { vorschauSeqRef.current += 1; setVorschauId(null); setServerVorschau(null); setVorschauLaedt(false); setChecklisteOk(false); setMeldung(""); }}>Schließen</Btn>
          </div>
          {vorschauLaedt && <p className="p0-hinweis" role="status" style={{ marginTop: 8 }}>Auswirkungsvorschau wird vom Server geladen …</p>}
          {meldung && <p className="p0-hinweis" role="status" style={{ marginTop: 8 }}>{meldung}</p>}
        </CrystalAussparung>
      )}

      {f8FehlerText && (
        <p className="p0-hinweis" role="alert" data-f8-fehler>{f8FehlerText}</p>
      )}

      {f8Analyse && (
        <section
          className="karte-still p0-karte"
          data-funktion="F8"
          aria-label={f8Erklaerung ? "Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)" : "Schichtmodell-Analyse (ohne KI)"}
        >
          <div className="p0-kopf">
            <div className="p0-titelgruppe">
              <h3 className="p0-titel">
                {f8Erklaerung ? "Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)" : "Schichtmodell-Analyse (deterministisch, ohne KI)"}
              </h3>
              <p className="p0-unter">
                Stichtag {f8Analyse.stichtag} · Zyklus {f8Analyse.zyklusTage} Tage
                {typeof f8Analyse.betrachteteTage === "number" ? ` · betrachtet: ${f8Analyse.betrachteteTage} Tage` : ""}
              </p>
            </div>
            {f8Analyse.zustaende.length > 0 && (
              <div className="p0-auto-pills">
                {f8Analyse.zustaende.filter((z) => typeof z === "string" && z).map((z) => (
                  <Pill key={z} tone={f8ZustandTon(z)} size="sm">{z}</Pill>
                ))}
              </div>
            )}
          </div>

          {f8Analyse.ebenen.legalitaet && (
            <div className="p0-kennzahlen">
              <div className="p0-wert">
                <small>Wochenstunden (Mittel)</small>
                <b>
                  {typeof f8Analyse.ebenen.legalitaet.wochenstunden === "number"
                    ? `${n2(f8Analyse.ebenen.legalitaet.wochenstunden)} h`
                    : "nicht prüfbar"}
                </b>
              </div>
              <div className="p0-wert">
                <small>Ruhezeit-Verletzungen</small>
                <b>
                  {typeof f8Analyse.ebenen.legalitaet.ruhezeitVerletzungen === "number"
                    ? String(f8Analyse.ebenen.legalitaet.ruhezeitVerletzungen)
                    : "nicht prüfbar"}
                </b>
              </div>
              <div className="p0-wert">
                <small>Deckungsgrad</small>
                <b>
                  {!f8Analyse.ebenen.machbarkeit
                    ? "nicht ausgewiesen"
                    : (typeof f8Analyse.ebenen.machbarkeit.deckungsgrad === "number"
                      ? `${n2(f8Analyse.ebenen.machbarkeit.deckungsgrad)} %`
                      : "keine Vorgabe")}
                </b>
              </div>
              <div className="p0-wert">
                <small>Rückwärtswechsel / Zyklus</small>
                <b>
                  {f8Analyse.ebenen.wechselbelastung && typeof f8Analyse.ebenen.wechselbelastung.rueckwaertswechsel === "number"
                    ? String(f8Analyse.ebenen.wechselbelastung.rueckwaertswechsel)
                    : "nicht prüfbar"}
                </b>
              </div>
            </div>
          )}

          {f8Analyse.bewertung.length > 0 && (
            <ul className="p0-auto-eintraege">
              {f8Analyse.bewertung.filter((s) => typeof s === "string" && s).map((satz, i) => (
                <li key={i} className="p0-auto-eintrag"><span>{satz}</span></li>
              ))}
            </ul>
          )}

          {f8Erklaerung && (
            <section
              className="p0-einlass p0-auto-entwurf"
              aria-label="KI-Entwurf (nicht veröffentlicht)"
              data-f8-erklaerung={f8Erklaerung.quelle}
            >
              <div className="p0-auto-pills">
                <Pill tone="warn" size="sm">KI-Entwurf · nicht veröffentlicht</Pill>
                <Pill tone={f8Erklaerung.kennzeichnung.geprueft === true ? "ok" : "neutral"} size="sm">
                  {f8Erklaerung.kennzeichnung.geprueft === true ? "geprüft" : "ungeprüft"}
                </Pill>
              </div>
              <p className="p0-hinweis p0-auto-entwurf-text">{f8Erklaerung.text.trim()}</p>
            </section>
          )}

          <p className="p0-hinweis">{f8Analyse.hinweis}</p>
        </section>
      )}
    </section>
  );
}
