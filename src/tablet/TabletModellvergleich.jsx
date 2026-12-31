/* ==========================================================================
   TABLET-07 — Ref 02: Dienstmodellvergleich (Crystal 1.5)
   Querformat: 2–3 Glaskarten nebeneinander; Hochformat: gestapelt.
   Ausschließlich reale Serverdaten aus POST /api/dienstmodell/vergleichen,
   /uebernehmen-vorschau und /uebernehmen — keine erfundenen Prozentzahlen.
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../crystal15/CrystalFormen.jsx";
import { Btn, Pill, Sel, Inp } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { heute as heuteTag } from "../lib/datum.js";
import { n1, n2 } from "../lib/format.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import { bestandAlsModell, modellById } from "../../server/lib/engine/dienstmodell-bibliothek.mjs";
import { kiBetriebsEntscheidung } from "../../server/lib/ki-steuerung.mjs";
import { istZeitfehler, strukturiertenFehlerText } from "../ansichten/intelligence/fehler-meldungen.js";
import "./tablet-kernansichten.css";

export const AUSFALL_STUFEN_PCT = Object.freeze([0, 5, 10, 20, 30]);
export const HORIZONT_OPTIONEN = Object.freeze([
  { id: "vollzyklus", label: "Vollzyklus" },
  { id: "monat", label: "Monat (31 Tage)" },
  { id: "quartal", label: "Quartal (91 Tage)" },
  { id: "jahr", label: "Jahr" },
]);
export const STRESS_MODI = Object.freeze([
  { id: "gleichmaessig", label: "Gleichmäßiger Ausfall" },
  { id: "seeded_welle", label: "Wellen-Szenario (p50/p95)" },
  { id: "kritische_quals", label: "Kritische Qualifikationen" },
]);

/** Nächster zulässiger Tag (frühester Start für eine Übernahme ohne Rückwirkung). */
export function naechsterTagIso(iso) {
  const teile = String(iso || "").split("-").map(Number);
  if (teile.length !== 3 || teile.some((x) => !Number.isFinite(x))) return "";
  const dt = new Date(Date.UTC(teile[0], teile[1] - 1, teile[2] + 1));
  return dt.toISOString().slice(0, 10);
}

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

/** Ordnet einen Schichtcode semantisch für Token-Farben zu (Früh/Spät/Nacht/Frei). */
export function schichtArt(code) {
  const c = String(code || "").toUpperCase().trim();
  if (!c || c === "-") return "frei";
  if (c.includes("N")) return "nacht";
  if (c.includes("S")) return "spaet";
  if (c.includes("F") || c.includes("T")) return "frueh";
  return "sonst";
}

/** Löst die echte Schichtfolge (Array von Schichtcodes) für eine Modell-ID auf. */
export function loeseSchichtfolge(mandant, kandidat) {
  const sim = kandidat && kandidat.simulation;
  if (sim && Array.isArray(sim.tageFolge) && sim.tageFolge.length > 0) return sim.tageFolge;
  const id = kandidat && kandidat.modellId;
  if (id === "bestand" && mandant) {
    const b = bestandAlsModell(mandant);
    return b && Array.isArray(b.tage) ? b.tage : [];
  }
  const mod = id ? modellById(id) : null;
  return mod && Array.isArray(mod.tage) ? mod.tage : [];
}

/** Liest den realen Stresstest-Eintrag zur gewählten Ausfallquote & Modus (nie erfunden). */
export function findeStressEintrag(sim, ausfallPct, stressModus = "gleichmaessig") {
  if (!sim || !Array.isArray(sim.stresstest)) return null;
  const zielAnteil = Math.max(0, Number(ausfallPct) || 0) / 100;
  const exakt = sim.stresstest.find(
    (e) => e && e.modus === stressModus && Math.abs(Number(e.anteil) - zielAnteil) < 0.001,
  );
  if (exakt) return exakt;
  return sim.stresstest.find((e) => e && Math.abs(Number(e.anteil) - zielAnteil) < 0.001) || null;
}

/** Berechnet alle Anzeige-Kennzahlen strikt aus dem realen Server-Ergebnis. */
export function modellKennzahlen(kandidat, ausfallPct = 0, stressModus = "gleichmaessig") {
  const sim = (kandidat && kandidat.simulation) || {};
  const bes = sim.besetzung || {};
  const zuo = sim.zuordnung || {};
  const leg = sim.legalitaet || {};
  const soll = sim.sollzeit || {};
  const stress = findeStressEintrag(sim, ausfallPct, stressModus);
  const blocker = Array.isArray(kandidat && kandidat.harteBlocker) ? kandidat.harteBlocker : [];

  const messbar = bes.status === "gemessen";
  const defizit = stress
    ? stress.unterdeckteSchichten
    : (messbar ? bes.unterdeckteSchichten : null);
  const leer = stress
    ? stress.leereSchichten
    : (messbar ? bes.leereSchichten : null);
  const qualiLuecken = stress
    ? stress.qualLuecken
    : (messbar ? bes.qualifikationsLuecken : null);
  const kleingruppe = Boolean((stress && stress.hinweisKleingruppe) || sim.kleingruppeHinweis);

  const wochenstunden = Number.isFinite(Number(soll.modellWochenstunden)) ? Number(soll.modellWochenstunden) : null;
  const sollWochenstunden = Number.isFinite(Number(soll.sollWochenstunden)) ? Number(soll.sollWochenstunden) : null;
  const abw = Number.isFinite(Number(soll.abweichungWochenstunden)) ? Number(soll.abweichungWochenstunden) : null;
  const ueberstunden = abw === null ? null : Math.max(0, abw);

  const konflikte = blocker.length
    + (Number(leg.ruhezeitVerletzungen) || 0)
    + (Number(leg.tageUeberZehnStunden) || 0)
    + (Number(leg.wochenstundenUeberschritten) || 0)
    + (Number(leg.serieUeberschritten) || 0);

  return {
    messbar,
    bedarfSlots: messbar && Number.isFinite(Number(bes.slotsGesamt)) ? Number(bes.slotsGesamt) : null,
    deckungPct: messbar && Number.isFinite(Number(bes.deckungsgradPct)) ? Number(bes.deckungsgradPct) : null,
    regulaer: Number.isFinite(Number(zuo.regulaerAnzahl)) ? Number(zuo.regulaerAnzahl) : null,
    reserve: Number.isFinite(Number(zuo.reserveAnzahl)) ? Number(zuo.reserveAnzahl) : null,
    defizit: Number.isFinite(Number(defizit)) ? Number(defizit) : null,
    leer: Number.isFinite(Number(leer)) ? Number(leer) : null,
    betroffen: stress && Number.isFinite(Number(stress.betroffenAnzahl)) ? Number(stress.betroffenAnzahl) : 0,
    haltbar: stress ? Boolean(stress.haltbar) : null,
    p95: stress && Number.isFinite(Number(stress.p95Unterdeckung)) ? Number(stress.p95Unterdeckung) : null,
    qualiLuecken: qualiLuecken === null || qualiLuecken === undefined ? null : Number(qualiLuecken),
    kleingruppe,
    wochenstunden,
    sollWochenstunden,
    abw,
    ueberstunden,
    ausgleichstageJahr: Number.isFinite(Number(soll.freischichtenVorschlagJahr)) ? Number(soll.freischichtenVorschlagJahr) : 0,
    konflikte,
    blocker,
  };
}

export function TabletModellvergleich({ sitz, akt, initialRangfolge = null, onUebernommen }) {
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
  /* Exakter Abgleich mit server/funktionen/dienstmodell.mjs (VERGLEICH_ROLLEN / UEBERNAHME_ROLLEN / wirksameRolle) und Modellvergleich.jsx. */
  const personenRolle = sitz && sitz.person && sitz.person.rolle ? sitz.person.rolle : null;
  const darfVergleichen = !!(sitz && !istDemo && !istSicherung && !istSonder
    && ["leitung", "planer", "kunde", "betreiber"].includes(serverRolle)
    && (serverRolle === "betreiber" || !personenRolle || ["leitung", "planer"].includes(personenRolle)));
  /* Exakter Abgleich mit server/lib/schichtmodell-analyse.mjs (F8_ROLLEN = ["leitung"]) und Modellvergleich.jsx. */
  const f8Aktiv = !!(sitz && !istDemo && !istSicherung && !istSonder
    && serverRolle === "leitung"
    && (!personenRolle || personenRolle === "leitung")
    && kiBetriebsEntscheidung(m && m.einstellungen, "F8") === "OK");
  const editierbar = !!(sitz && !istDemo && !istSicherung && !istSonder
    && ["leitung", "kunde", "betreiber"].includes(serverRolle)
    && (darf(sitz, "pattern.edit") || darf(sitz, "org.edit")));

  const [ausfallPct, setAusfallPct] = useState(0);
  const [horizont, setHorizont] = useState("vollzyklus");
  const [stressModus, setStressModus] = useState("gleichmaessig");
  const [rangfolge, setRangfolge] = useState(() => (Array.isArray(initialRangfolge) ? initialRangfolge : []));
  const [meta, setMeta] = useState(null);
  const [ladend, setLadend] = useState(false);
  const [fehler, setFehler] = useState("");
  const [vorschauModellId, setVorschauModellId] = useState(null);
  const [vorschau, setVorschau] = useState(null);
  const [vorschauLadend, setVorschauLadend] = useState(false);
  const [abDatum, setAbDatum] = useState(() => naechsterTagIso(heuteTag()));
  const [checklisteOk, setChecklisteOk] = useState(false);
  const [meldung, setMeldung] = useState("");
  const [rueckweg, setRueckweg] = useState(null);
  const [f8Zustand, setF8Zustand] = useState(null);
  const [f8Fehler, setF8Fehler] = useState(null);
  const [f8Rev, setF8Rev] = useState(0);

  const abortRef = useRef(null);
  const debounceRef = useRef(null);
  const initialGeladenRef = useRef(Array.isArray(initialRangfolge) && initialRangfolge.length > 0);

  const ladeVergleich = useCallback(async (zielQuote, zielHorizont, zielModus) => {
    if (!mId || !darfVergleichen || typeof fetch !== "function") return;
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLadend(true);
    setFehler("");
    try {
      const r = await fetch("/api/dienstmodell/vergleichen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        signal: ctrl.signal,
        body: JSON.stringify({
          mandantId: mId,
          horizont: zielHorizont,
          ausfallquote: zielQuote / 100,
          ausfallModi: [zielModus],
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (ctrl.signal.aborted) return;
      if (!r.ok || d.ok !== true || !Array.isArray(d.rangfolge)) {
        const strukt = strukturiertenFehlerText({ daten: d }, r.status);
        setFehler(
          r.status === 401
            ? "Die Anmeldung ist abgelaufen. Bitte neu anmelden."
            : strukt
              ? strukt
              : r.status === 503 || r.status === 504
                ? "Der Dienstmodellvergleich ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen."
                : d.fehler || "Der Dienstmodellvergleich konnte derzeit nicht geladen werden.",
        );
        return;
      }
      setRangfolge(d.rangfolge);
      setMeta(d.meta || null);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setFehler(istZeitfehler(err)
        ? "Der Dienstmodellvergleich hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
        : "Server für den Dienstmodellvergleich derzeit nicht erreichbar.");
    } finally {
      if (abortRef.current === ctrl) setLadend(false);
    }
  }, [mId, darfVergleichen]);

  // Nicht-blockierender Live-Abruf beim ersten Öffnen und jeder Regler-/Filteränderung
  useEffect(() => {
    if (!mId || !darfVergleichen) return undefined;
    if (initialGeladenRef.current) {
      initialGeladenRef.current = false;
      return undefined;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      ladeVergleich(ausfallPct, horizont, stressModus);
    }, 120);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [mId, darfVergleichen, ausfallPct, horizont, stressModus, ladeVergleich]);

  useEffect(() => () => {
    if (abortRef.current) abortRef.current.abort();
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  useEffect(() => {
    if (!mId || !f8Aktiv || typeof fetch !== "function") {
      setF8Zustand(null);
      setF8Fehler(null);
      return undefined;
    }
    const ctrl = new AbortController();
    setF8Fehler(null);
    fetch("/api/schichtmodell-analyse", {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf(),
      signal: ctrl.signal,
      body: JSON.stringify({}),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (ctrl.signal.aborted) return;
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
        if (ctrl.signal.aborted) return;
        setF8Zustand(null);
        setF8Fehler({
          mandantId: mId,
          text: istZeitfehler(err)
            ? "Die Schichtmodell-Analyse hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
            : "Die Schichtmodell-Analyse ist derzeit nicht erreichbar.",
        });
      });
    return () => { ctrl.abort(); };
  }, [mId, f8Aktiv, f8Rev]);

  const topKandidaten = useMemo(() => rangfolge.slice(0, 3), [rangfolge]);
  const weitereKandidaten = useMemo(() => rangfolge.slice(3), [rangfolge]);
  const empfohlenId = useMemo(() => {
    const first = rangfolge.find((k) => k && k.status === "empfohlen");
    return first ? first.modellId : null;
  }, [rangfolge]);

  const vorschauOeffnen = async (modellId) => {
    if (!m || !editierbar || modellId === "bestand") return;
    setVorschauModellId(modellId);
    setVorschau(null);
    setChecklisteOk(false);
    setMeldung("");
    setRueckweg(null);
    setFehler("");
    if (typeof fetch !== "function") return;
    setVorschauLadend(true);
    try {
      const r = await fetch("/api/dienstmodell/uebernehmen-vorschau", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ mandantId: m.id, modellId, abDatum, horizont }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok === true && d.vorschau) {
        setVorschau(d.vorschau);
      } else {
        const strukt = strukturiertenFehlerText({ daten: d }, r.status);
        setFehler(strukt || (r.status === 503 || r.status === 504
          ? "Die Auswirkungsvorschau ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen."
          : d.fehler || "Auswirkungsvorschau konnte nicht berechnet werden."));
      }
    } catch (err) {
      setFehler(istZeitfehler(err)
        ? "Die Auswirkungsvorschau hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
        : "Server für die Vorschau derzeit nicht erreichbar.");
    } finally {
      setVorschauLadend(false);
    }
  };

  const uebernehmen = async () => {
    if (!m || !editierbar || !vorschauModellId) return;
    if (!checklisteOk) {
      setFehler("Bitte zuerst die rechtliche Checkliste und das Startdatum bestätigen.");
      return;
    }
    setFehler("");
    setMeldung("");
    if (akt && typeof akt.uebernehmeVorlage === "function" && typeof fetch !== "function") {
      akt.uebernehmeVorlage(vorschauModellId);
      setMeldung("Modell als Planungsgrundlage übernommen.");
      return;
    }
    if (!vorschau || typeof vorschau.vorschauHash !== "string" || !vorschau.vorschauHash.trim()) {
      setFehler("Bitte zuerst die aktuelle Auswirkungsvorschau vom Server laden.");
      return;
    }
    try {
      const r = await fetch("/api/dienstmodell/uebernehmen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({
          mandantId: m.id,
          modellId: vorschauModellId,
          abDatum,
          horizont,
          checklisteBestaetigt: true,
          vorschauHash: vorschau && vorschau.vorschauHash,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok === true) {
        let aktualisiert = null;
        const kontext = akt && typeof akt.entwurfKontext === "function" ? akt.entwurfKontext() : null;
        const nachladen = (kontext && typeof kontext.serverstandNachladen === "function")
          ? () => kontext.serverstandNachladen(null)
          : (akt && typeof akt.serverstandNachladen === "function" ? () => akt.serverstandNachladen(null) : null);
        if (nachladen) aktualisiert = await nachladen().catch(() => false);
        setMeldung(aktualisiert === false
          ? `${(d.uebernommen && d.uebernommen.name) || vorschauModellId} ab ${abDatum} übernommen. Bestand konnte nicht automatisch aktualisiert werden — bitte neu laden.`
          : `${(d.uebernommen && d.uebernommen.name) || vorschauModellId} ab ${abDatum} übernommen.`);
        setRueckweg(d.rueckweg || null);
        setVorschau(null);
        setChecklisteOk(false);
        setF8Rev((n) => n + 1);
        if (typeof onUebernommen === "function") await onUebernommen(d);
      } else {
        const strukt = strukturiertenFehlerText({ daten: d }, r.status);
        setFehler(strukt || (r.status === 503 || r.status === 504
          ? "Die Übernahme ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen."
          : d.fehler || "Übernahme nicht möglich."));
      }
    } catch (err) {
      setFehler(istZeitfehler(err)
        ? "Die Übernahme hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
        : "Server für die Übernahme derzeit nicht erreichbar.");
    }
  };

  if (!m) return null;

  const f8Analyse = f8Aktiv && f8Zustand && f8Zustand.mandantId === mId ? f8Zustand.daten : null;
  const f8FehlerText = f8Aktiv && !f8Analyse && f8Fehler && f8Fehler.mandantId === mId ? f8Fehler.text : "";
  const f8Erklaerung = f8Analyse && istValideF8Erklaerung(f8Analyse.erklaerung) ? f8Analyse.erklaerung : null;
  const gewaehlt = rangfolge.find((k) => k.modellId === vorschauModellId) || null;
  const minAbDatum = naechsterTagIso(heuteTag());

  return (
    <section className="tk-ansicht" aria-label="Tablet Dienstmodellvergleich">
      <div className="tk-kopf">
        <div className="tk-kopf-text">
          <h2 className="tk-titel">Dienstmodellvergleich</h2>
          <p className="tk-unter">
            Echte Simulation gegen Personalbestand, Qualifikationen und Mindestbesetzung — ohne erfundene Werte.
          </p>
        </div>
        <div className="tk-badge-zeile">
          {ladend && <Pill tone="info" size="sm" role="status" aria-live="polite">Aktualisiert …</Pill>}
          {meta && meta.seed !== undefined && (
            <Pill size="sm">Seed {meta.seed}</Pill>
          )}
        </div>
      </div>

      <CrystalKarte className="tmv-steuerung" aria-label="Simulationsregler">
        <div className="tmv-regler-kopf">
          <label htmlFor="tmv-ausfall-regler" className="tk-label">
            Personalausfallquote (Live-Stresstest)
          </label>
          <span className="tmv-regler-wert" data-testid="tmv-ausfall-wert">
            {ausfallPct} %
          </span>
        </div>

        <div className="tmv-regler-zeile">
          <input
            id="tmv-ausfall-regler"
            type="range"
            className="tmv-slider"
            min={0}
            max={30}
            step={5}
            value={ausfallPct}
            aria-label="Personalausfallquote in Prozent"
            aria-valuetext={`${ausfallPct} Prozent Ausfallquote`}
            onChange={(e) => {
              const roh = Number(e.target.value);
              const stufe = AUSFALL_STUFEN_PCT.reduce((best, cur) =>
                (Math.abs(cur - roh) < Math.abs(best - roh) ? cur : best), 0);
              setAusfallPct(stufe);
            }}
          />
          <div className="tmv-skala" aria-hidden="true">
            {AUSFALL_STUFEN_PCT.map((s) => (
              <span key={s}>{s} %</span>
            ))}
          </div>
        </div>

        <div className="tmv-filterleiste">
          <div className="tmv-feld">
            <label htmlFor="tmv-horizont" className="tk-label">Horizont</label>
            <Sel id="tmv-horizont" value={horizont} onChange={(e) => setHorizont(e.target.value)}>
              {HORIZONT_OPTIONEN.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </Sel>
          </div>
          <div className="tmv-feld">
            <label htmlFor="tmv-modus" className="tk-label">Ausfallszenario</label>
            <Sel id="tmv-modus" value={stressModus} onChange={(e) => setStressModus(e.target.value)}>
              {STRESS_MODI.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </Sel>
          </div>
        </div>
      </CrystalKarte>

      {fehler && <p className="tk-fehler" role="alert">{fehler}</p>}
      {meldung && (
        <p className="tk-status" role="status" aria-live="polite">
          {meldung}
          {rueckweg && rueckweg.modellId ? ` (Rückweg-ID: ${rueckweg.modellId}, ab ${rueckweg.beendenAb})` : ""}
        </p>
      )}

      {topKandidaten.length === 0 ? (
        <CrystalKarte>
          <p className="tk-leer" role="status">
            {ladend
              ? "Vergleichsdaten werden vom Server berechnet …"
              : !darfVergleichen
                ? "Noch keine Simulationsergebnisse verfügbar. Der serverseitige Modellvergleich ist nur für Leitung, Planung und Betreiber außerhalb des Demo-Modus verfügbar."
                : "Noch keine Simulationsergebnisse verfügbar."}
          </p>
        </CrystalKarte>
      ) : (
        <div
          className={`tmv-raster${ladend ? " tmv-aktualisiert" : ""}`}
          role="list"
          aria-label="Verglichene Dienstmodelle"
          aria-busy={ladend ? "true" : "false"}
        >
          {topKandidaten.map((k) => {
            const kz = modellKennzahlen(k, ausfallPct, stressModus);
            const folge = loeseSchichtfolge(m, k);
            const istEmpfohlen = k.modellId === empfohlenId;
            const hatBlocker = kz.blocker.length > 0;
            const kannUebernehmen = editierbar && k.modellId !== "bestand";

            return (
              <CrystalKarte
                key={k.modellId}
                als="article"
                role="listitem"
                className={`tmv-karte${istEmpfohlen ? " tmv-karte--empfohlen" : ""}${hatBlocker ? " tmv-karte--blocker" : ""}`}
                data-modell-id={k.modellId}
                data-empfohlen={istEmpfohlen ? "true" : "false"}
              >
                <div className="tmv-karte-kopf">
                  <div className="tk-kopf-text">
                    <h2 className="tmv-karte-titel">{k.rang}. {k.modellName || k.modellId}</h2>
                    <div className="tk-badge-zeile" style={{ marginTop: 6 }}>
                      {istEmpfohlen && <Pill tone="ok" size="sm">Empfohlen</Pill>}
                      {k.modellId === "bestand" && <Pill size="sm">Ist-Modell</Pill>}
                      {hatBlocker && <Pill tone="danger" size="sm">Prüfung nötig</Pill>}
                      {kz.haltbar === true && ausfallPct > 0 && <Pill tone="ok" size="sm">Bei {ausfallPct} % stabil</Pill>}
                      {kz.haltbar === false && ausfallPct > 0 && <Pill tone="danger" size="sm">Bei {ausfallPct} % Lücke</Pill>}
                    </div>
                  </div>
                  <div className="tmv-score" aria-label={k.gesamtScore !== null ? `Score ${n1(k.gesamtScore)} von 100` : "Kein Gesamtscore"}>
                    <b>{k.gesamtScore !== null && k.gesamtScore !== undefined ? n1(k.gesamtScore) : "–"}</b>
                    <small>/ 100</small>
                  </div>
                </div>

                {folge.length > 0 && (
                  <div className="tmv-schichtfolge" role="list" aria-label={`Schichtfolge ${k.modellName || k.modellId}`}>
                    {folge.slice(0, 21).map((code, idx) => (
                      <span
                        key={`${k.modellId}-t-${idx}`}
                        role="listitem"
                        className="tmv-tag"
                        data-art={schichtArt(code)}
                        title={`Tag ${idx + 1}: ${code === "-" ? "Frei" : code}`}
                      >
                        {code === "-" ? "–" : code}
                      </span>
                    ))}
                    {folge.length > 21 && (
                      <span className="tmv-tag" title={`${folge.length} Tage gesamt`}>+{folge.length - 21}</span>
                    )}
                  </div>
                )}

                <div className="tmv-kennzahlen">
                  <div className="tmv-wert">
                    <small>Bedarf / Reserve</small>
                    <b>
                      {kz.bedarfSlots !== null ? `${kz.bedarfSlots} Sch.` : "–"}
                      {" · "}
                      {kz.reserve !== null ? `${kz.reserve} Res.` : "–"}
                    </b>
                  </div>
                  <div className="tmv-wert" data-ton={kz.defizit === null ? undefined : kz.defizit === 0 ? "ok" : "danger"}>
                    <small>Defizit ({ausfallPct} % Ausfall)</small>
                    <b>
                      {kz.defizit !== null ? `${kz.defizit} Sch.` : "nicht bewertbar"}
                      {kz.p95 !== null ? ` (p95: ${kz.p95})` : ""}
                    </b>
                  </div>
                  <div
                    className="tmv-wert"
                    data-ton={kz.qualiLuecken === null ? undefined : kz.qualiLuecken === 0 ? "ok" : "warn"}
                  >
                    <small>Quali-Engpässe</small>
                    <b>
                      {kz.kleingruppe
                        ? "geschützt"
                        : kz.qualiLuecken !== null
                          ? `${kz.qualiLuecken}`
                          : "nicht bewertbar"}
                    </b>
                  </div>
                  <div className="tmv-wert">
                    <small>Wochenstunden</small>
                    <b>
                      {kz.wochenstunden !== null ? `${n2(kz.wochenstunden)} h` : "–"}
                      {kz.sollWochenstunden !== null ? ` / ${n1(kz.sollWochenstunden)}` : ""}
                    </b>
                  </div>
                  <div className="tmv-wert" data-ton={kz.ueberstunden !== null && kz.ueberstunden > 0.2 ? "warn" : undefined}>
                    <small>Überstunden / Ausgleich</small>
                    <b>
                      {kz.ueberstunden !== null ? `+${n2(kz.ueberstunden)} h/W` : "–"}
                      {kz.ausgleichstageJahr > 0 ? ` · ${kz.ausgleichstageJahr} T/J` : ""}
                    </b>
                  </div>
                  <div className="tmv-wert" data-ton={kz.konflikte === 0 ? "ok" : "danger"}>
                    <small>Konflikte</small>
                    <b>{kz.konflikte}</b>
                  </div>
                </div>

                {hatBlocker && (
                  <ul className="tmv-blocker-liste" aria-label="Rechtliche Blocker">
                    {kz.blocker.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}

                {Array.isArray(k.erklaerSaetze) && k.erklaerSaetze.length > 0 && (
                  <p className="tk-hinweis">{k.erklaerSaetze[0]}</p>
                )}

                <div className="tmv-karte-fuss">
                  {kannUebernehmen ? (
                    <Btn
                      kind={istEmpfohlen ? "primary" : "quiet"}
                      onClick={() => vorschauOeffnen(k.modellId)}
                    >
                      Modell übernehmen
                    </Btn>
                  ) : (
                    <span className="tk-hinweis">
                      {k.modellId === "bestand" ? "Aktuelle Referenz" : "Nur Lesezugriff"}
                    </span>
                  )}
                </div>
              </CrystalKarte>
            );
          })}
        </div>
      )}

      {gewaehlt && (
        <CrystalKarte className="tmv-vorschau" aria-label={`Übernahmevorschau ${gewaehlt.modellName}`}>
          <div className="tk-kopf">
            <div className="tk-kopf-text">
              <h2 className="tmv-karte-titel">Übernahme bestätigen: {gewaehlt.modellName || gewaehlt.modellId}</h2>
              <p className="tk-hinweis">
                Vergangene Pläne, Abweichungen und Abwesenheiten bleiben unverändert.
              </p>
            </div>
            <Btn kind="quiet" size="sm" onClick={() => { setVorschauModellId(null); setVorschau(null); }}>
              Schließen
            </Btn>
          </div>

          <div className="tmv-filterleiste">
            <div className="tmv-feld">
              <label htmlFor="tmv-ab-datum" className="tk-label">Gültig ab (frühestens {minAbDatum})</label>
              <Inp
                id="tmv-ab-datum"
                type="date"
                min={minAbDatum}
                value={abDatum}
                onChange={(e) => {
                  setAbDatum(e.target.value);
                  setVorschau(null);
                  setChecklisteOk(false);
                }}
              />
            </div>
            <Btn kind="quiet" disabled={vorschauLadend} onClick={() => vorschauOeffnen(gewaehlt.modellId)}>
              {vorschauLadend ? "Prüft …" : "Vorschau aktualisieren"}
            </Btn>
          </div>

          {vorschau && (
            <div className="tmv-kennzahlen">
              <div className="tmv-wert">
                <small>Betroffene Personen</small>
                <b>{vorschau.betroffenePersonen}</b>
              </div>
              <div className="tmv-wert">
                <small>Reservepool unverändert</small>
                <b>{vorschau.reservePoolUnveraendert}</b>
              </div>
              <div className="tmv-wert">
                <small>Deckung vorher → nachher</small>
                <b>
                  {vorschau.deckungsgradVorher !== null ? `${n1(vorschau.deckungsgradVorher)} %` : "–"}
                  {" → "}
                  {vorschau.deckungsgradNachher !== null ? `${n1(vorschau.deckungsgradNachher)} %` : "–"}
                </b>
              </div>
              <div className="tmv-wert">
                <small>Vorschau-ID</small>
                <b>{vorschau.vorschauHash || "–"}</b>
              </div>
            </div>
          )}

          <label className="tmv-check">
            <input
              type="checkbox"
              checked={checklisteOk}
              onChange={(e) => setChecklisteOk(e.target.checked)}
            />
            <span>Rechtliche Voraussetzungen und Startdatum ({abDatum}) geprüft</span>
          </label>

          <div className="tk-aktionen">
            <Btn kind="primary" disabled={!checklisteOk || !vorschau || typeof vorschau.vorschauHash !== "string" || !vorschau.vorschauHash.trim()} onClick={uebernehmen}>
              Verbindlich übernehmen
            </Btn>
            <Btn kind="quiet" onClick={() => { setVorschauModellId(null); setVorschau(null); }}>
              Abbrechen
            </Btn>
          </div>
        </CrystalKarte>
      )}

      {f8FehlerText && (
        <p className="tk-fehler" role="alert" data-f8-fehler>{f8FehlerText}</p>
      )}

      {f8Analyse && (
        <CrystalKarte
          className="tmv-vorschau"
          data-funktion="F8"
          aria-label={f8Erklaerung ? "Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)" : "Schichtmodell-Analyse (ohne KI)"}
        >
          <div className="tk-kopf">
            <div className="tk-kopf-text">
              <h2 className="tmv-karte-titel">
                {f8Erklaerung ? "Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)" : "Schichtmodell-Analyse (deterministisch, ohne KI)"}
              </h2>
              <p className="tk-hinweis">
                Stichtag {f8Analyse.stichtag} · Zyklus {f8Analyse.zyklusTage} Tage
                {typeof f8Analyse.betrachteteTage === "number" ? ` · betrachtet: ${f8Analyse.betrachteteTage} Tage` : ""}
              </p>
            </div>
            {f8Analyse.zustaende.length > 0 && (
              <div className="tk-badge-zeile">
                {f8Analyse.zustaende.filter((zItem) => typeof zItem === "string" && zItem).map((zItem) => (
                  <Pill key={zItem} tone={f8ZustandTon(zItem)} size="sm">{zItem}</Pill>
                ))}
              </div>
            )}
          </div>

          {f8Analyse.ebenen.legalitaet && (
            <div className="tmv-kennzahlen">
              <div className="tmv-wert">
                <small>Wochenstunden (Mittel)</small>
                <b>
                  {typeof f8Analyse.ebenen.legalitaet.wochenstunden === "number"
                    ? `${n2(f8Analyse.ebenen.legalitaet.wochenstunden)} h`
                    : "nicht prüfbar"}
                </b>
              </div>
              <div className="tmv-wert">
                <small>Ruhezeit-Verletzungen</small>
                <b>
                  {typeof f8Analyse.ebenen.legalitaet.ruhezeitVerletzungen === "number"
                    ? String(f8Analyse.ebenen.legalitaet.ruhezeitVerletzungen)
                    : "nicht prüfbar"}
                </b>
              </div>
              <div className="tmv-wert">
                <small>Deckungsgrad</small>
                <b>
                  {!f8Analyse.ebenen.machbarkeit
                    ? "nicht ausgewiesen"
                    : (typeof f8Analyse.ebenen.machbarkeit.deckungsgrad === "number"
                      ? `${n2(f8Analyse.ebenen.machbarkeit.deckungsgrad)} %`
                      : "keine Vorgabe")}
                </b>
              </div>
              <div className="tmv-wert">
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
            <ul>
              {f8Analyse.bewertung.filter((s) => typeof s === "string" && s).map((satz, i) => (
                <li key={i} className="tk-hinweis">{satz}</li>
              ))}
            </ul>
          )}

          {f8Erklaerung && (
            <section aria-label="KI-Entwurf (nicht veröffentlicht)" data-f8-erklaerung={f8Erklaerung.quelle}>
              <div className="tk-badge-zeile">
                <Pill tone="warn" size="sm">KI-Entwurf · nicht veröffentlicht</Pill>
                <Pill tone={f8Erklaerung.kennzeichnung.geprueft === true ? "ok" : "neutral"} size="sm">
                  {f8Erklaerung.kennzeichnung.geprueft === true ? "geprüft" : "ungeprüft"}
                </Pill>
              </div>
              <p className="tk-hinweis">{f8Erklaerung.text.trim()}</p>
            </section>
          )}

          <p className="tk-hinweis">{f8Analyse.hinweis}</p>
        </CrystalKarte>
      )}

      {weitereKandidaten.length > 0 && (
        <CrystalHinweisKompakt
          titel={`Weitere geprüfte Modelle (${weitereKandidaten.length})`}
          detailsLabel="Rangfolge anzeigen"
        >
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 6 }}>
            {weitereKandidaten.map((k) => (
              <li key={k.modellId} className="tk-hinweis">
                <b>{k.rang}. {k.modellName || k.modellId}</b>
                {k.gesamtScore !== null ? ` — ${n1(k.gesamtScore)} / 100` : ""}
                {k.status === "empfohlen" ? " (empfohlen)" : " (rechtl. Prüfung nötig)"}
                {editierbar && k.modellId !== "bestand" && (
                  <>
                    {" "}
                    <Btn size="sm" kind="quiet" onClick={() => vorschauOeffnen(k.modellId)}>
                      Auswählen
                    </Btn>
                  </>
                )}
              </li>
            ))}
          </ul>
        </CrystalHinweisKompakt>
      )}
    </section>
  );
}
