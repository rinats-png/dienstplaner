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
import "../crystal15/betreiber-governance.css";

const SICHERUNG_PRUEFUNGEN = new Set(["sicherung", "widerrufbuchsicherung", "ablage", "zustand", "schluessel"]);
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
  vorgabeDaten = undefined,
  vorgabeProtokoll = undefined,
  vorgabeWr4 = undefined,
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
      <LohnfreigabeFreigaben />
      <VertragsdatenKarte />
      <RegelregisterKarte />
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
  vorgabeDaten = undefined,
  vorgabeProtokoll = undefined,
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
