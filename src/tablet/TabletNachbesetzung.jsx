/* ==========================================================================
   TABLET-08 — Ref 03: Nachbesetzung & Anfragekette (Crystal 1.5)
   Hochformat-Glaskette mit großem Dienstkopf, serverzeitgestütztem Countdown
   (expiresAt / fristBis, überlebt Reload & Orientierungswechsel),
   Mehrfachketten-Priorisierung und striktem Datenschutz (kein Name /
   Krankheitsgrund für Beschäftigte).
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../crystal15/CrystalFormen.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { Btn, Pill } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { fLang, zeitpunktText } from "../lib/datum.js";
import { zeitText } from "../lib/format.js";
import { sitzungsKopf, zugangsdaten } from "../speicher.js";
import "./tablet-kernansichten.css";

const ENDZUSTAENDE = new Set(["BESETZT", "UEBERNOMMEN", "GELOEST_EXTERN", "ABGEBROCHEN", "besetzt", "abgebrochen"]);
const ESKALIERT_ZUSTAENDE = new Set(["ESKALIERT", "KONFLIKT_MANUELL", "eskaliert", "keine_kandidaten", "konflikt"]);

const DRINGLICHKEIT_RANG = Object.freeze({
  kritisch: 0,
  dringend: 1,
  normal: 2,
});

const AUSLOESER_NEUTRAL = Object.freeze({
  krankmeldung_endgueltig: "Kurzfristiger Ausfall",
  abwesenheit: "Abwesenheit",
  planaenderung: "Planänderung",
  bedarfserhoehung: "Bedarfserhöhung",
  austritt_oder_quali: "Besetzungsprüfung",
});

const STATUS_LABEL = Object.freeze({
  ERKANNT: "Erkannt",
  KANDIDATEN_GEPRUEFT: "Kandidaten geprüft",
  ANFRAGE_AUSSTEHEND: "Anfrage ausstehend",
  WARTET_ANTWORT: "Wartet auf Antwort",
  WEITERLEITUNG: "Weiterleitung",
  ZUSAGE_NACHPRUEFUNG: "Zusage in Nachprüfung",
  BESETZT: "Besetzt",
  UEBERNOMMEN: "Manuell übernommen",
  GELOEST_EXTERN: "Anderweitig besetzt",
  ABGEBROCHEN: "Abgebrochen",
  PAUSIERT: "Suche pausiert",
  ESKALIERT: "Eskaliert",
  KONFLIKT_MANUELL: "Konflikt — manuell prüfen",
});

const SCHRITT_LABEL = Object.freeze({
  kontaktiert: "Kontaktiert",
  abgelehnt: "Abgelehnt",
  aktiv: "Aktiv angefragt",
  naechster: "Als Nächster",
  besetzt: "Besetzt",
});

const SCHRITT_SYMBOL = Object.freeze({
  kontaktiert: "•",
  abgelehnt: "×",
  aktiv: "◆",
  naechster: <Icon n="chevron-rechts" size={14} />,
  besetzt: <Icon n="haken" size={14} />,
});

/** Liest die maßgebliche Server-Frist (ISO-String) einer Kette oder eines Angebots. */
export function ermittleFristIso(eintrag) {
  if (!eintrag || typeof eintrag !== "object") return null;
  if (typeof eintrag.expiresAt === "string" && Number.isFinite(Date.parse(eintrag.expiresAt))) {
    return eintrag.expiresAt;
  }
  if (typeof eintrag.fristBis === "string" && Number.isFinite(Date.parse(eintrag.fristBis))) {
    return eintrag.fristBis;
  }
  if (Array.isArray(eintrag.offeneAnfragen)) {
    const zeiten = eintrag.offeneAnfragen
      .map((a) => (a && (a.expiresAt || a.fristBis)) || null)
      .filter((x) => typeof x === "string" && Number.isFinite(Date.parse(x)))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    if (zeiten.length > 0) return zeiten[0];
  }
  if (typeof eintrag.frist === "string" && Number.isFinite(Date.parse(eintrag.frist))) {
    return eintrag.frist;
  }
  return null;
}

/** Berechnet Restzeit strikt aus `fristIso` und aktueller Serverzeit (ms). */
export function berechneRestZeit(fristIso, serverJetztMs) {
  if (!fristIso) return { restMs: null, abgelaufen: false, text: "Keine Frist", dringend: false };
  const zielMs = Date.parse(fristIso);
  if (!Number.isFinite(zielMs) || !Number.isFinite(serverJetztMs)) {
    return { restMs: null, abgelaufen: false, text: "Keine Frist", dringend: false };
  }
  const restMs = zielMs - serverJetztMs;
  if (restMs <= 0) {
    return { restMs: 0, abgelaufen: true, text: "Frist abgelaufen", dringend: true };
  }
  const gesamtSek = Math.ceil(restMs / 1000);
  const std = Math.floor(gesamtSek / 3600);
  const min = Math.floor((gesamtSek % 3600) / 60);
  const sek = gesamtSek % 60;
  const pad2 = (n) => String(n).padStart(2, "0");
  const text = std > 0 ? `${pad2(std)}:${pad2(min)}:${pad2(sek)}` : `${pad2(min)}:${pad2(sek)}`;
  return { restMs, abgelaufen: false, text, dringend: restMs <= 15 * 60 * 1000 };
}

/** Sortiert mehrere Ketten deterministisch nach Handlungsdruck (Priorisierung). */
export function sortiereKettenNachPrioritaet(ketten) {
  if (!Array.isArray(ketten)) return [];
  return [...ketten]
    .filter((k) => k && typeof k === "object")
    .sort((a, b) => {
      const aSt = a.status || a.zustand || "";
      const bSt = b.status || b.zustand || "";
      const aEnd = ENDZUSTAENDE.has(aSt) ? 1 : 0;
      const bEnd = ENDZUSTAENDE.has(bSt) ? 1 : 0;
      if (aEnd !== bEnd) return aEnd - bEnd;

      const aEsk = ESKALIERT_ZUSTAENDE.has(aSt) ? 0 : 1;
      const bEsk = ESKALIERT_ZUSTAENDE.has(bSt) ? 0 : 1;
      if (aEsk !== bEsk) return aEsk - bEsk;

      const aDr = DRINGLICHKEIT_RANG[a.dringlichkeit] ?? 3;
      const bDr = DRINGLICHKEIT_RANG[b.dringlichkeit] ?? 3;
      if (aDr !== bDr) return aDr - bDr;

      const aFrist = ermittleFristIso(a);
      const bFrist = ermittleFristIso(b);
      const aMs = aFrist ? Date.parse(aFrist) : Number.POSITIVE_INFINITY;
      const bMs = bFrist ? Date.parse(bFrist) : Number.POSITIVE_INFINITY;
      if (aMs !== bMs) return aMs - bMs;

      return String(a.datum || "").localeCompare(String(b.datum || ""));
    });
}

/**
 * Entfernt personenbezogene Ausfalldaten aus einer Kette (Defense in Depth).
 * Ausfallperson & Krankheitsgrund werden niemals in die UI-Schicht weitergereicht.
 */
export function bereinigeKetteDatenschutz(kette) {
  if (!kette || typeof kette !== "object") return null;
  const { ausfallPersonId: _ausfall, krankheitsgrund: _grund, diagnose: _diag, ...rest } = kette;
  return {
    ...rest,
    anlassLabel: AUSLOESER_NEUTRAL[kette.ausloeser] || "Besetzungsbedarf",
  };
}

/** Baut die visuelle Anfragekette (kontaktiert/abgelehnt/aktiv/nächster/besetzt). */
export function baueAnfragekette(kette, personenMap, anfragenMap) {
  if (!kette || typeof kette !== "object") return [];
  const offene = new Map();
  for (const oa of Array.isArray(kette.offeneAnfragen) ? kette.offeneAnfragen : []) {
    if (oa && oa.personId !== undefined) offene.set(String(oa.personId), oa);
  }
  const rangliste = Array.isArray(kette.rangliste) ? kette.rangliste : [];
  const cursor = Number.isInteger(kette.cursor) ? kette.cursor : 0;
  const status = kette.status || kette.zustand || "";
  const istBesetzt = status === "BESETZT" || status === "UEBERNOMMEN" || status === "besetzt";
  const besetztSet = new Set(
    (Array.isArray(kette.besetztDurchListe) ? kette.besetztDurchListe : [])
      .concat(kette.besetztDurch !== undefined && kette.besetztDurch !== null ? [kette.besetztDurch] : [])
      .map(String),
  );

  if (rangliste.length > 0) {
    return rangliste.slice(0, 10).map((kandidat, idx) => {
      const pid = String(kandidat.personId || kandidat.id || idx);
      const p = personenMap && personenMap.get(pid);
      const name = p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : (kandidat.name || "Kandidat");
      const offen = offene.get(pid);
      const anf = offen && offen.anfrageId && anfragenMap ? anfragenMap.get(offen.anfrageId) : null;

      let stand = "naechster";
      let detail = "Wartet in der fairen Reihenfolge";
      if (istBesetzt && (kandidat.besetzt || besetztSet.has(pid) || (anf && anf.status === "genehmigt"))) {
        stand = "besetzt";
        detail = "Schicht übernommen";
      } else if (kandidat.status === "abgelehnt" || (anf && anf.status === "abgelehnt")) {
        stand = "abgelehnt";
        detail = anf && anf.antwort ? String(anf.antwort) : "Abgelehnt oder Frist abgelaufen";
      } else if (offen || kandidat.status === "aktiv") {
        stand = "aktiv";
        const frist = offen && (offen.expiresAt || offen.fristBis);
        detail = frist ? `Antwort bis ${zeitpunktText(frist)}` : "Anfrage läuft";
      } else if (idx < cursor || kandidat.status === "kontaktiert") {
        stand = "kontaktiert";
        detail = "Bereits angefragt";
      } else if (idx === cursor && !ENDZUSTAENDE.has(status)) {
        stand = "naechster";
        detail = "Als Nächster an der Reihe";
      }
      return {
        id: `${kette.id}-${pid}`,
        position: idx + 1,
        label: name,
        stand,
        standText: SCHRITT_LABEL[stand] || stand,
        symbol: SCHRITT_SYMBOL[stand] || "•",
        detail,
      };
    });
  }

  // Fallback auf explizite Schritte (wenn Server nur offeneAnfragen / schritte liefert)
  if (Array.isArray(kette.schritte) && kette.schritte.length > 0) {
    return kette.schritte.map((s, idx) => {
      const stand = SCHRITT_LABEL[s.stand] ? s.stand : "kontaktiert";
      return {
        id: s.id || `${kette.id}-s-${idx}`,
        position: idx + 1,
        label: s.label || `Schritt ${idx + 1}`,
        stand,
        standText: SCHRITT_LABEL[stand],
        symbol: SCHRITT_SYMBOL[stand],
        detail: s.detail || "",
      };
    });
  }

  return Array.from(offene.values()).map((oa, idx) => {
    const p = personenMap && personenMap.get(String(oa.personId));
    const frist = oa.expiresAt || oa.fristBis;
    return {
      id: `${kette.id}-oa-${oa.personId}`,
      position: idx + 1,
      label: p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "Angefragte Person",
      stand: "aktiv",
      standText: SCHRITT_LABEL.aktiv,
      symbol: SCHRITT_SYMBOL.aktiv,
      detail: frist ? `Antwort bis ${zeitpunktText(frist)}` : "Anfrage läuft",
    };
  });
}

function dringlichkeitTon(dringlichkeit, eskaliert) {
  if (eskaliert || dringlichkeit === "kritisch") return "danger";
  if (dringlichkeit === "dringend") return "warn";
  return "accent";
}

function leseServerZeitOffset(response, daten) {
  // zeit-ok: Drift-Abgleich zwischen Serverzeit-Header/Feld und lokaler Anzeigeuhr
  const lokalMs = Date.now();
  const bodyIso = daten && (daten.serverZeit || daten.jetzt);
  if (typeof bodyIso === "string" && Number.isFinite(Date.parse(bodyIso))) {
    return Date.parse(bodyIso) - lokalMs;
  }
  const dateHeader = response && response.headers && typeof response.headers.get === "function"
    ? response.headers.get("date")
    : null;
  if (dateHeader && Number.isFinite(Date.parse(dateHeader))) {
    return Date.parse(dateHeader) - lokalMs;
  }
  return 0;
}

export function TabletNachbesetzung({ sitz, akt, initialKetten = null, onManuellBesetzen }) {
  const m = sitz && sitz.mandant;
  const mId = m && m.id;
  const ich = sitz && sitz.person;
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSicherung = !!(sitz && sitz.nurSicherung === true) || !!(z && z.nurSicherung === true);
  const istSonder = !!(sitz && (sitz.intelligence === true || sitz.platzhalter === true))
    || !!(z && (z.intelligence === true || z.platzhalter === true));
  const serverRolle = (sitz && sitz.zugangRolle) || (z && z.rolle)
    || (sitz && sitz.rolle === "betreiber" ? "betreiber" : null)
    || (sitz && sitz.person && sitz.person.rolle) || null;
  /* Exakter Abgleich mit server/funktionen/daten.mjs (/api/ausfallkette-status) und AusfallketteLeitstand.jsx:
     nur plan.edit.all/plan.edit.unit, nie demo/nurSicherung/intelligence/platzhalter/mitarbeiter/betriebsrat. */
  const darfSteuern = !!(sitz && !istDemo && !istSicherung && !istSonder
    && serverRolle !== "mitarbeiter" && serverRolle !== "betriebsrat"
    && (darf(sitz, "plan.edit.all") || darf(sitz, "plan.edit.unit")));
  /* Ohne Betriebs-Opt-in (ausfallkette.an === true) und Server-Master gibt es keine aktiven Ketten; vermeidet unnötige 404. */
  const ausfallketteOptIn = !!(m && m.einstellungen && m.einstellungen.ausfallkette && m.einstellungen.ausfallkette.an === true);
  const ausfallketteMaster = auswertungAn("ausfallketteMaster");
  const ausfallketteAktiv = ausfallketteOptIn && ausfallketteMaster;

  const [serverKetten, setServerKetten] = useState(
    () => (Array.isArray(initialKetten) ? initialKetten.map(bereinigeKetteDatenschutz).filter(Boolean) : null),
  );
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  // zeit-ok: Initialer Serverzeit-Bezugspunkt für Live-Countdown aus expiresAt/fristBis
  const [jetztMs, setJetztMs] = useState(() => Date.now());
  const [auswahlId, setAuswahlId] = useState(null);
  const [meldung, setMeldung] = useState("");
  const [fehler, setFehler] = useState("");
  const [ladend, setLadend] = useState(false);
  const [antwortLaeuft, setAntwortLaeuft] = useState(null);
  const offsetRef = useRef(0);

  const ladeStatus = useCallback(async () => {
    if (!mId || !darfSteuern || !ausfallketteAktiv || typeof fetch !== "function") return;
    setLadend(true);
    try {
      const r = await fetch("/api/ausfallkette-status", { method: "GET", credentials: "same-origin", headers: sitzungsKopf() });
      if (!r.ok) return;
      const d = await r.json().catch(() => null);
      const offset = leseServerZeitOffset(r, d);
      offsetRef.current = offset;
      setServerOffsetMs(offset);
      // zeit-ok: Sofortige Aktualisierung nach Serverzeit-Abgleich
      setJetztMs(Date.now() + offset);
      if (d && d.ok === true && Array.isArray(d.ketten)) {
        setServerKetten(d.ketten.map(bereinigeKetteDatenschutz).filter(Boolean));
      }
    } catch {
      /* offline / dunkel geschaltet */
    } finally {
      setLadend(false);
    }
  }, [mId, darfSteuern, ausfallketteAktiv]);

  useEffect(() => {
    if (darfSteuern && ausfallketteAktiv && initialKetten === null) ladeStatus();
  }, [darfSteuern, ausfallketteAktiv, initialKetten, ladeStatus]);

  // Countdown tickt gegen echte Serverzeit (überlebt Reload & Orientierungswechsel!)
  useEffect(() => {
    const syncJetzt = () => {
      // zeit-ok: Neuberechnung der Restzeit gegen unverändertes Server-expiresAt/fristBis
      setJetztMs(Date.now() + offsetRef.current);
    };
    const timer = setInterval(syncJetzt, 1000);
    if (typeof window !== "undefined") {
      window.addEventListener("orientationchange", syncJetzt);
      window.addEventListener("resize", syncJetzt);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", syncJetzt);
    }
    return () => {
      clearInterval(timer);
      if (typeof window !== "undefined") {
        window.removeEventListener("orientationchange", syncJetzt);
        window.removeEventListener("resize", syncJetzt);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", syncJetzt);
      }
    };
  }, [serverOffsetMs]);

  const dienstartMap = useMemo(
    () => new Map(((m && m.dienstarten) || []).map((d) => [String(d.id), d])),
    [m],
  );
  const einheitMap = useMemo(
    () => new Map(((m && m.einheiten) || []).map((e) => [String(e.id), e])),
    [m],
  );
  const personenMap = useMemo(
    () => new Map(((m && m.personen) || []).map((p) => [String(p.id), p])),
    [m],
  );
  const anfragenMap = useMemo(
    () => new Map(((m && m.anfragen) || []).map((a) => [String(a.id), a])),
    [m],
  );

  // Mitarbeiteransicht (strikt anonymisiert: niemals Name, ID oder Grund der ausgefallenen Person!)
  if (!m) return null;

  const antwortenAufAngebot = async (id, ja) => {
    if (!akt || typeof akt.beantworteEinsatz !== "function" || antwortLaeuft !== null) return;
    setAntwortLaeuft(id);
    setFehler("");
    setMeldung("");
    try {
      const erg = await akt.beantworteEinsatz(id, ja);
      if (erg === false || (erg && typeof erg === "object" && erg.ok === false)) {
        setFehler((erg && (erg.text || erg.fehler)) || "Die Antwort konnte nicht gespeichert werden.");
      } else if (erg === true || (erg && typeof erg === "object" && erg.ok === true)) {
        setMeldung((erg && erg.text) || (ja
          ? "Zusage erfasst, du bist eingeteilt."
          : "Angebot abgelehnt — die Anfrage wird bei Bedarf automatisch weitergeleitet."));
      }
    } catch (e) {
      setFehler((e && e.message) || "Die Antwort konnte nicht gespeichert werden.");
    } finally {
      setAntwortLaeuft(null);
    }
  };

  if (!darfSteuern) {
    const meineAngebote = (Array.isArray(m.anfragen) ? m.anfragen : [])
      .filter((a) => a && a.typ === "einsatz" && a.status === "offen" && ich && String(a.personId) === String(ich.id));

    return (
      <section className="tk-ansicht" aria-label="Offene Einsatzangebote">
        <div className="tnb-layout">
          <CrystalKarte className="tnb-dienstkopf">
            <div className="tnb-dienstkopf-oben">
              <div className="tk-kopf-text">
                <h2 className="tnb-diensttitel">Offene Einsatzangebote</h2>
                <p className="tnb-dienstmeta">
                  Passende Schichten nach Ruhezeit und Qualifikation. Aus Datenschutzgründen ohne Angaben zu Ausfällen.
                </p>
              </div>
              <Pill tone={meineAngebote.length > 0 ? "accent" : "ok"} size="sm">
                {meineAngebote.length} offen
              </Pill>
            </div>
          </CrystalKarte>

          {meineAngebote.length === 0 ? (
            <CrystalKarte>
              <p className="tk-leer">Aktuell liegen keine offenen Einsatzangebote für dich vor.</p>
            </CrystalKarte>
          ) : (
            meineAngebote.map((a) => {
              const da = dienstartMap.get(String(a.dienstId));
              const fristIso = ermittleFristIso(a);
              const rest = berechneRestZeit(fristIso, jetztMs);
              return (
                <CrystalKarte key={a.id} className="tnb-dienstkopf" aria-label={`Einsatzangebot ${da ? da.name : "Dienst"}`}>
                  <div className="tnb-dienstkopf-oben">
                    <div className="tk-kopf-text">
                      <h2 className="tnb-diensttitel">{da ? da.name : "Einsatzdienst"}</h2>
                      <p className="tnb-dienstmeta">
                        {a.von ? fLang(a.von) : "Termin"}
                        {da ? ` · ${zeitText(da)}` : ""}
                        {da && da.ort ? ` · ${da.ort}` : ""}
                      </p>
                    </div>
                    <Pill tone="accent" size="sm">Freiwillig</Pill>
                  </div>

                  {fristIso && (
                    <div className="tnb-countdown" data-dringend={rest.dringend ? "true" : "false"}>
                      <div>
                        <span className="tk-label">Antwortfrist (Serverzeit)</span>
                        <div className="tk-hinweis">{zeitpunktText(fristIso)}</div>
                      </div>
                      <span className="tnb-countdown-uhr" data-testid="tnb-countdown">
                        {rest.text}
                      </span>
                    </div>
                  )}

                  <div className="tnb-aktionen">
                    <Btn
                      kind="primary"
                      disabled={rest.abgelaufen || antwortLaeuft !== null}
                      onClick={() => antwortenAufAngebot(a.id, true)}
                    >
                      Annehmen
                    </Btn>
                    <Btn
                      kind="quiet"
                      disabled={antwortLaeuft !== null}
                      onClick={() => antwortenAufAngebot(a.id, false)}
                    >
                      Ablehnen
                    </Btn>
                  </div>

                  <p className="tnb-datenschutz-hinweis">
                    Hinweis zum Datenschutz: Es werden weder Namen noch Gründe einer Abwesenheit angezeigt.
                  </p>
                </CrystalKarte>
              );
            })
          )}
          {fehler && <p className="tk-fehler" role="alert">{fehler}</p>}
          {meldung && <p className="tk-status" role="status" aria-live="polite">{meldung}</p>}
        </div>
      </section>
    );
  }

  // Leitungs-/Planeransicht mit Mehrfachketten-Priorisierung
  const rohKetten = serverKetten !== null
    ? serverKetten
    : (Array.isArray(m.nachbesetzungsketten) ? m.nachbesetzungsketten.map(bereinigeKetteDatenschutz).filter(Boolean) : []);
  const ketten = sortiereKettenNachPrioritaet(rohKetten);
  const aktivKette = ketten.find((k) => k.id === auswahlId) || ketten[0] || null;

  const steuern = async (kette, aktion, textOk) => {
    if (!kette) return;
    setFehler("");
    setMeldung("");
    if (akt && typeof akt.ketteAktion === "function") {
      akt.ketteAktion(kette.id, aktion);
      setMeldung(textOk);
      return;
    }
    try {
      const r = await fetch("/api/ausfallkette-steuern", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ ketteId: kette.id, aktion }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok !== false) {
        setMeldung(textOk);
        await ladeStatus();
      } else {
        setFehler(d.fehler || d.code || "Aktion konnte nicht ausgeführt werden.");
      }
    } catch {
      setFehler("Server derzeit nicht erreichbar.");
    }
  };

  /* S2-01: Öffnen von Schnellbesetzung beendet die Kette nicht vorzeitig; Übernahme erfolgt erst explizit. */
  const manuellOeffnen = (kette) => {
    if (!kette) return;
    setFehler("");
    if (typeof onManuellBesetzen === "function") {
      onManuellBesetzen(kette);
      setMeldung("Schnellbesetzung geöffnet — die Kette bleibt aktiv, bis besetzt oder manuell beendet wird.");
      return;
    }
    steuern(kette, "uebernehmen", "Manuelle Übernahme erfasst.");
  };

  const renderKette = (k) => {
    const status = k.status || k.zustand || "ERKANNT";
    const da = dienstartMap.get(String(k.dienstId));
    const eh = einheitMap.get(String(k.einheitId));
    const eskaliert = ESKALIERT_ZUSTAENDE.has(status);
    const abgeschlossen = ENDZUSTAENDE.has(status);
    const pausiert = status === "PAUSIERT";
    const fristIso = ermittleFristIso(k);
    const rest = berechneRestZeit(fristIso, jetztMs);
    const schritte = baueAnfragekette(k, personenMap, anfragenMap);
    const verlauf = Array.isArray(k.verlauf) ? k.verlauf : [];

    return (
      <div style={{ display: "grid", gap: 14 }}>
        <CrystalKarte className="tnb-dienstkopf" aria-label={`Nachbesetzung ${da ? da.name : k.dienstName || k.dienstId}`}>
          <div className="tnb-dienstkopf-oben">
            <div className="tk-kopf-text">
              <h2 className="tnb-diensttitel">
                {da ? da.name : (k.dienstName || k.dienstId || "Offener Dienst")}
              </h2>
              <p className="tnb-dienstmeta">
                {k.datum ? fLang(k.datum) : (k.tag || "Datum offen")}
                {da ? ` · ${zeitText(da)}` : ""}
                {eh ? ` · ${eh.name}` : ""}
              </p>
            </div>
            <div className="tk-badge-zeile">
              <Pill tone={dringlichkeitTon(k.dringlichkeit, eskaliert)} size="sm">
                {k.dringlichkeit ? k.dringlichkeit.toUpperCase() : "NORMAL"}
              </Pill>
              <Pill tone={eskaliert ? "danger" : abgeschlossen ? "ok" : pausiert ? "warn" : "accent"} size="sm">
                {STATUS_LABEL[status] || status}
              </Pill>
            </div>
          </div>

          <div className="tmv-kennzahlen">
            <div className="tmv-wert" data-ton={k.fehlt > 0 && !abgeschlossen ? "danger" : "ok"}>
              <small>Offener Bedarf</small>
              <b>{k.fehlt ? `${k.fehlt} fehlt` : "0 fehlt"}{k.soll ? ` (Soll ${k.soll})` : ""}</b>
            </div>
            <div className="tmv-wert">
              <small>Anlass (neutral)</small>
              <b>{k.anlassLabel || "Besetzungsbedarf"}</b>
            </div>
          </div>

          <div
            className="tnb-countdown"
            data-dringend={!abgeschlossen && rest.dringend ? "true" : "false"}
            aria-label="Serverzeitgestützter Antwort-Countdown"
          >
            <div>
              <span className="tk-label">Antwortfrist (Serverzeit)</span>
              <div className="tk-hinweis">{fristIso ? zeitpunktText(fristIso) : "Keine laufende Frist"}</div>
            </div>
            <span className="tnb-countdown-uhr" data-testid="tnb-countdown" role="timer" aria-live="off">
              {abgeschlossen ? "Beendet" : pausiert ? "Pausiert" : rest.text}
            </span>
          </div>

          {!abgeschlossen && (
            <div className="tnb-aktionen">
              {pausiert ? (
                <Btn kind="quiet" onClick={() => steuern(k, "fortsetzen", "Suche wurde fortgesetzt.")}>
                  Suche fortsetzen
                </Btn>
              ) : (
                <Btn kind="quiet" onClick={() => steuern(k, "pause", "Suche wurde pausiert.")}>
                  Suche pausieren
                </Btn>
              )}
              <Btn kind="primary" onClick={() => manuellOeffnen(k)}>
                Manuell besetzen
              </Btn>
              {typeof onManuellBesetzen === "function" && (
                <Btn kind="quiet" onClick={() => steuern(k, "uebernehmen", "Manuelle Übernahme erfasst.")}>
                  Übernahme bestätigen
                </Btn>
              )}
              <Btn kind="danger" onClick={() => steuern(k, "abbrechen", "Nachbesetzung abgebrochen.")}>
                Abbruch
              </Btn>
            </div>
          )}
        </CrystalKarte>

        <CrystalKarte className="tnb-kette-karte" aria-label="Anfragekette">
          <div className="tk-kopf">
            <h3 className="tmv-karte-titel">Anfragekette</h3>
            <span className="tk-hinweis">{schritte.length} Schritt{schritte.length === 1 ? "" : "e"}</span>
          </div>

          {schritte.length === 0 ? (
            <p className="tk-hinweis">Derzeit noch keine Kandidaten in der Anfragekette.</p>
          ) : (
            <ol className="tnb-kette">
              {schritte.map((s) => (
                <li key={s.id} className="tnb-schritt" data-stand={s.stand}>
                  <span className="tnb-knoten" aria-hidden="true">{s.symbol}</span>
                  <div className="tnb-schritt-text">
                    <b>{s.position}. {s.label}</b>
                    {s.detail && <small>{s.detail}</small>}
                  </div>
                  <Pill
                    size="sm"
                    tone={
                      s.stand === "besetzt"
                        ? "ok"
                        : s.stand === "abgelehnt"
                          ? "danger"
                          : s.stand === "aktiv"
                            ? "accent"
                            : "info"
                    }
                  >
                    {s.standText}
                  </Pill>
                </li>
              ))}
            </ol>
          )}

          <p className="tnb-datenschutz-hinweis">
            Datenschutz: Push- und In-App-Anfragen an Beschäftigte enthalten niemals Namen oder Gründe eines Ausfalls.
          </p>

          {verlauf.length > 0 && (
            <CrystalHinweisKompakt titel={`Protokollverlauf (${verlauf.length})`} detailsLabel="Öffnen">
              <ul style={{ margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
                {verlauf.slice(-13).map((e, i) => (
                  <li key={i} className="tk-hinweis">
                    <b>{e.nach || e.zustand || e.text}</b>
                    {e.zeit ? ` · ${zeitpunktText(e.zeit)}` : ""}
                  </li>
                ))}
              </ul>
            </CrystalHinweisKompakt>
          )}
        </CrystalKarte>
      </div>
    );
  };

  return (
    <section className="tk-ansicht" aria-label="Tablet Nachbesetzung">
      <div className="tk-kopf">
        <div className="tk-kopf-text">
          <h2 className="tk-titel">Nachbesetzung</h2>
          <p className="tk-unter">
            Priorisierte Nachbesetzungsketten mit serverzeitgestütztem Frist-Countdown.
          </p>
        </div>
        <div className="tk-badge-zeile">
          {ladend && <Pill tone="info" size="sm">Aktualisiert …</Pill>}
          <Pill tone={ketten.length > 0 ? "warn" : (!ausfallketteAktiv && initialKetten === null ? "neutral" : "ok")} size="sm">
            {ketten.length > 0
              ? `${ketten.length} ${ketten.length === 1 ? "Kette" : "Ketten"}`
              : (!ausfallketteAktiv && initialKetten === null ? "Ausgeschaltet" : "0 Ketten")}
          </Pill>
        </div>
      </div>

      {fehler && <p className="tk-fehler" role="alert">{fehler}</p>}
      {meldung && <p className="tk-status" role="status" aria-live="polite">{meldung}</p>}

      {!aktivKette ? (
        <CrystalKarte>
          <p className="tk-leer">
            {!ausfallketteAktiv && initialKetten === null
              ? (!ausfallketteMaster
                ? "Automatische Nachbesetzung ist serverseitig ausgeschaltet."
                : "Automatische Nachbesetzung ist für diesen Betrieb nicht aktiviert.")
              : "Aktuell laufen keine Nachbesetzungsketten."}
          </p>
        </CrystalKarte>
      ) : (
        <div className="tnb-layout">
          {ketten.length > 1 && (
            <CrystalKarte className="tmv-steuerung" aria-label="Priorisierte Nachbesetzungsketten">
              <span className="tk-label">Priorität ({ketten.length} Ketten)</span>
              <ul className="tnb-prio-liste">
                {ketten.map((k) => {
                  const st = k.status || k.zustand || "";
                  const da = dienstartMap.get(String(k.dienstId));
                  const fristIso = ermittleFristIso(k);
                  const rest = berechneRestZeit(fristIso, jetztMs);
                  const eskaliert = ESKALIERT_ZUSTAENDE.has(st);
                  const istAktiv = k.id === aktivKette.id;
                  return (
                    <li key={k.id}>
                      <button
                        type="button"
                        className={`tnb-prio-knopf${istAktiv ? " tnb-prio-knopf--aktiv" : ""}${eskaliert ? " tnb-prio-knopf--kritisch" : ""}`}
                        aria-current={istAktiv ? "true" : undefined}
                        onClick={() => setAuswahlId(k.id)}
                      >
                        <div className="tnb-prio-text">
                          <b>{da ? da.name : (k.dienstName || k.dienstId)}</b>
                          <small>{k.datum || "Datum"} · {ENDZUSTAENDE.has(st) ? "Beendet" : rest.text}</small>
                        </div>
                        <Pill tone={dringlichkeitTon(k.dringlichkeit, eskaliert)} size="sm">
                          {eskaliert ? "Esk." : (k.dringlichkeit || "normal")}
                        </Pill>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </CrystalKarte>
          )}
          {renderKette(aktivKette)}
        </div>
      )}
    </section>
  );
}
