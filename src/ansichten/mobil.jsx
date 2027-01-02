/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect, useMemo, useRef } from "react";
import * as SP from "../speicher.js";
import { istUngeplant } from "../istdaten.js";
import { positionHolen, stempelVorgang, MARKIERUNG_TEXT, koordMitGrund, vorlaeufigText } from "../stempelvorgang.js";
import { nachtschwelle, nachtAnteil, einheitAm, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { verknuepfungAnwenden, reiterHoeren, mitteilungsSprung } from "../verknuepfung.js";
import { meineMitteilungen, angezeigte } from "../lib/mitteilungsliste.js";
import { pad, addDays, dow, between, dim_, dauer } from "../regelwerk.js";
import { C } from "../farben.js";
import { klickbar, Rubrik, Schalter, Btn, Inp, Sel, Field, Seg, Pill } from "../ui/bausteine.jsx";
import { lesbar, NUM } from "../ui/thema.js";
import { useDialogFokus, useVerwerfSchutz } from "../ui/dialogfokus.js";
import { VerwerfFrage } from "./fenster.jsx";
import { DOW, MON, heute, fLang, fKurz, fDatum, zeitpunktText } from "../lib/datum.js";
import { n1, zweiterZeiten, ohneUhrzeit, zeitText } from "../lib/format.js";
import { Icon } from "../gestalt/icons.jsx";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { Antragsvorschau } from "../komponenten/antragsvorschau.jsx";
import { EinsatzNachweisKarte } from "../komponenten/einsatz-auswertung.jsx";
import { SelbstauskunftStatus, blattAbsenden, abweichendVorgabe, zweiterWert, ZweitesPaar } from "./selbstauskunft.jsx";
import { AufgabeSymbol, GEO_HINWEIS, stempelOrtungNoetig, pauseVorgabe, PauseFeld, pauseZumStempel } from "./stempeluhr.jsx";
import { KorrekturKarte } from "./korrekturen.jsx";
import { AenderungenKarte } from "./intelligence/Aenderungsuebersicht.jsx";
import { Kontoblatt } from "./kontoblatt.jsx";
import { KontoVerlaufTabelle } from "../komponenten/zeitkonten.jsx";
import { ZeitnachweisKarte } from "../komponenten/zeitnachweis.jsx";
import { EigenerUrlaub } from "./urlaubsfristen.jsx";
import { KontobeginnHinweis } from "../komponenten/kontobeginn-hinweis.jsx";
import { StempelPuffer, StempelHinweis } from "./stempelpuffer.jsx";
import { MailBestaetigung } from "./mailbestaetigung.jsx";
import { UngeplantHinweis } from "./ungeplanthinweis.jsx";
import { Zelle } from "../ui/leisten.jsx";
import { ABW, abwArt, personTag, besetzung, urlaubskonto, offeneErfassung, freigabeStand, nachweisStand, auslastung, tagesaufgaben, wunschAm, kontoVerlauf } from "../lib/fachlogik.js";
import { darf, nurPruefzugang } from "../lib/berechtigung.js";
import { ohnePersonenbezug } from "../lib/tour.js";
import { ZUSTELLARTEN, zustellwege } from "../lib/zustellung.js";
import { darfSichBewerben, meineOffenenSchichten, meldungsStand } from "../lib/offene-schichten.js";
import { CHECK_ZEITPUNKTE, checkStand } from "../lib/checklisten.js";
import { darfSelbstEintragen, laufendeRunde, selbstplanStand } from "../lib/selbstplanung.js";
import { NOTRUF_ARTEN } from "../lib/notrufe.js";
import { NAV_BETREIBER, NAV_KUNDE, ansichtErlaubt, modulArbeitBeschriftung } from "../app/navigation.js";
import { mobilStartansichtFuer } from "../app/persoenliche-wirkung.js";
import { ModulArbeitsplatz } from "../module/arbeitsplatz.js";
import { EigenerBereich } from "../module/eigener-bereich.js";
import { EigenerEinsatz } from "../module/eigener-einsatz.js";
import { urlaubAntragFehler } from "../lib/antragpruefung.js";
import { beschaeftigungHinweis } from "../lib/veraltet.js";
import { Fehlerband } from "../gestalt/ansichten.jsx";
import { KrankmeldungenOffen } from "./krankmeldungen-offen.jsx";
import { festEingeplant, FEST_EINGEPLANT_TEXT } from "./anheftungen.jsx";
import { TelefonKopf, TelefonWoche, TelefonKacheln, naechsterDienst, heldOrt, pauseText, dauerText } from "../komponenten/telefon-heute.jsx";
import { MehrListe } from "../komponenten/uebersichten-2.jsx";
import { v4GlasGemerkt, v4GlasMerken, v4GlasAufloesen, v4GlasAnwenden } from "../v4/thema.js";
import { KalenderAbo, kalenderAboErlaubt } from "../komponenten/kalender-abo.jsx";
import { ZustellStatus } from "../komponenten/zustellstatus.jsx";
import { MeineDaten, meineDatenErlaubt } from "../komponenten/meine-daten.jsx";
import { PlanWoche } from "../komponenten/uebersichten-3.jsx";
import { planWoche, wocheAb, telefonDienstort } from "../komponenten/uebersichten-daten.js";
import { standHinweis } from "../lib/entwurfsansicht.js";
import { offeneGesuche, gesuchVorbei, abwesendHinweis, anfragenAnMich, gegenseiteStand } from "../lib/tauschgesuche.js";
import { TauschAnfragenAnDich, TauschFrageTelefon, TauschStandTelefon } from "./tauschboerse.jsx";
import { TauschVorwarnung } from "./tauschboerse.jsx";

/* „Fest eingeplant“ (WP-I7 Teil 7): sichtbarer Text, keine Aktion; nur an eigenen Einteilungen (Kennzeichen des Servers, anheftungen.jsx). */
const MFest = () => (
  <div className="ssub" data-fest-eingeplant=""><Pill size="sm">{FEST_EINGEPLANT_TEXT}</Pill></div>);

export const M_TABS = [
  { id: "heute", label: "Heute", icon: "haus" },
  { id: "plan", label: "Plan", vor: "Mein ", icon: "kalender" },
  { id: "anliegen", label: "Anliegen", icon: "tausch" },
  { id: "mehr", label: "Mehr", icon: "mehr" },
];

/* ------------------------------- Bausteine ------------------------------- */
export const MKarte = ({ children, onClick, ton, style }) => (
  <div {...klickbar(onClick)} style={{ background: ton === "warn" ? C.warnLight : C.flaeche,
    border: `1px solid ${ton === "danger" ? `${C.danger}66` : ton === "warn" ? `${C.warn}66` : C.line}`,
    borderRadius: "var(--v4-r-gross)", padding: ton === "warn" ? "2px 14px" : 16, marginBottom: 10, cursor: onClick ? "pointer" : "default",
    boxShadow: "var(--schatten)", ...style }}>{children}</div>);

/* zeiger: Zeile ohne eigene Bedienung in einer bedienbaren Karte (WP-40, kein Knopf im Knopf) behält den Zeiger. */
export const MZeile = ({ links, rechts, unten, onClick, ton, zeiger }) => (
  <div {...klickbar(onClick)} style={{ display: "flex", alignItems: "center", gap: 14, padding: "15px 4px",
    minHeight: 46, cursor: onClick || zeiger ? "pointer" : "default", borderBottom: `1px solid ${C.lineSoft}` }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 15.5, fontWeight: 500,
        color: ton === "danger" ? C.danger : ton === "warn" ? C.warn : C.text }}>{links}</div>
      {unten && <div style={{ fontSize: 13, color: C.dimmer, marginTop: 3, lineHeight: 1.4 }}>{unten}</div>}
    </div>
    {rechts}
    {onClick && <span aria-hidden="true" style={{ color: C.dimmer, display: "flex", flexShrink: 0 }}><Icon n="chevron-rechts" size={20} /></span>}
  </div>);

export const MTitel = ({ children, rubrik, rechts }) => (
  <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between",
    gap: 12, marginBottom: 18 }}>
    <div>
      {rubrik && <Rubrik style={{ marginBottom: 6 }}>{rubrik}</Rubrik>}
      <h1 style={{ fontSize: 27, fontWeight: 600, letterSpacing: "-.035em", margin: 0, lineHeight: 1.15 }}>
        {children}</h1>
    </div>
    {rechts}
  </div>);

/** Blatt, das von unten hereinfährt — auf dem Telefon die übliche Form. */
export const MBlatt = ({ offen, onClose: zumachen, titel, children, schutz = false }) => {
  /* WP-40: Fokus hinein, Tab bleibt darin, Escape schließt, Fokus zurück. */
  const blattRef = useRef(null);
  /* schutz: nur für Blätter, deren Eingaben erst beim Absenden gespeichert werden. "markiert": nur solange im Blatt
     etwas als data-ungespeichert steht (Felder daneben, etwa die Tageswahl, sind keine Eingaben). */
  const frage = useVerwerfSchutz(offen, zumachen);
  const onClose = !schutz ? zumachen : () => (schutz === "markiert" && !blattRef.current?.querySelector("[data-ungespeichert]")
    ? zumachen() : frage.schliessen());
  useDialogFokus(blattRef, offen, onClose);
  if (!offen) return null;
  return (<>
    <div onClick={onClose} className="m-blattrahmen" role="dialog" aria-modal="true" aria-label={titel || "Blatt"}>
      <div ref={blattRef} tabIndex={-1} style={{ outline: "none" }} onClick={(e) => e.stopPropagation()} onChange={frage.merke} className="m-blatt">
        <div className="m-griff" aria-hidden="true" />
        {titel && <div className="m-blatttitel">{titel}</div>}
        {children}
      </div>
    </div>
    {frage.frage && <VerwerfFrage onWeiter={frage.weiter} onVerwerfen={frage.verwerfen} />}</>);
};

/* ================================ HEUTE ================================= */
export function MHeute({ sitz, akt, setTab, oeffnen, zeige = (z) => setTab(z.tab), aufRechner }) {
  const m = sitz.mandant, p = sitz.person;
  const d0 = heute();
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const t = personTag(m, p, d0);
  const da = t.dienstId && map[t.dienstId];
  const vorgang = stempelVorgang(m, p, d0);
  const stempelAktiv = p.imSchichtdienst !== false;
  const morgen = personTag(m, p, addDays(d0, 1));
  const morgenDa = morgen.dienstId && map[morgen.dienstId];
  const aufgaben = useMemo(() => tagesaufgaben(sitz).filter((a) => a.art !== "stempel"), [m, p.id]);
  const wichtig = (m.aushang || []).filter((x) => x.wichtig && (!x.bis || x.bis >= d0));
  const ungeplant = istUngeplant((m.erfassung || {})[`${p.id}|${d0}`]);
  const naechster = da ? null : naechsterDienst(m, p, d0);   // W3 (W4-Abnahme 43): nächster veröffentlichter Dienst
  const naechsterOrt = naechster && telefonDienstort(m, p.id, naechster.d, naechster.da);
  const vorDienst = vorgang.vortag && personTag(m, p, vorgang.datum);
  const vorOrt = vorDienst && vorDienst.dienstId && telefonDienstort(m, p.id, vorgang.datum, map[vorDienst.dienstId]);
  const istFuehrung = !!(p && (p.rolle === "leitung" || p.rolle === "planer" || p.rolle === "subplaner"));
  const kannPlanSehen = istFuehrung && darf(sitz, "plan.view.unit");
  const kannAntraegeEntscheiden = istFuehrung && darf(sitz, "req.approve.unit");
  const dringende = aufgaben.filter((a) => a.dringend);
  const restAufgaben = istFuehrung ? aufgaben.filter((a) => a !== dringende[0]) : aufgaben;
  const anfragenListe = m.anfragen || [];
  const eigeneAntraege = anfragenListe.filter((a) => a.personId === p.id && a.status === "offen" && a.typ !== "einsatz").length;
  const tauschAnMich = anfragenAnMich(anfragenListe, p.id, d0).length;
  const tauschOffen = offeneGesuche(anfragenListe, d0).filter((a) => a.personId !== p.id).length;
  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;
  const besHeute = useMemo(() => {
    if (!kannPlanSehen) return null;
    const eintraege = Object.values(besetzung(m, d0) || {});
    let soll = 0, ist = 0, luecken = 0;
    for (const b of eintraege) {
      if (b && b.soll > 0) {
        soll += b.soll;
        ist += b.anzahl;
        if (b.diff < 0) luecken += Math.abs(b.diff);
      }
    }
    return { soll, ist, luecken };
  }, [kannPlanSehen, m, d0]);
  const offeneAusschreibungen = kannPlanSehen ? (m.ausschreibungen || []).filter((a) => a.status === "offen").length : 0;
  const offeneAntraegeAlle = kannAntraegeEntscheiden ? anfragenListe.filter((a) => a.status === "offen" && a.typ !== "einsatz").length : 0;
  const gehZuAnsicht = (ziel, mobilFallback) => { if (typeof aufRechner === "function") aufRechner(ziel); else mobilFallback(); };

  /* Aufgaben der eigenen Person öffnen das Blatt, in dem sie sich erledigen lassen — nicht nur den Plan. */
  const zuAufgabe = (a) => {
    const blatt = a.ziel === "meine" && { zeiten: "zeiten", post: "post", nachweis: "nachweise" }[a.art];
    if (blatt) oeffnen(blatt);
    else if (a.art === "einsatz" || a.ziel === "antraege" || a.ziel === "boerse") setTab("anliegen");
    else if (a.ziel === "meine") setTab("plan");
    else oeffnen(a.ziel);
  };

  /* W-C03: Eigene Schichtkarte inkl. Zeiterfassung (falls aktiviert). Bei Führung/Planung steht sie
     unter den betrieblichen Prioritäten als „Eigene Schichten“, bei Beschäftigten ganz oben. */
  const schichtBlock = (<>
      {/* Der Dienst des Tages — die wichtigste Karte, immer oben (Referenz 43). Ohne Dienst heute zeigt sie den nächsten
          veröffentlichten Dienst (ohne Stempeln). Ein offener Dienst von gestern (über Mitternacht) steht darunter und
          trägt dann allein das Stempeln: zuerst ausstempeln. */}
      {da ? (
        <section className="th-held" aria-label="Dein Dienst heute">
          <div className="th-oben"><span className="th-rubrik">Dein Dienst heute</span><span className="th-marke">{da.name}</span></div>
          <div className="th-zeit">{ohneUhrzeit(da) ? "ohne Uhrzeit" : `${da.start} – ${da.ende}${zweiterZeiten(da, " – ")}`}</div>
          <div className="th-ort">{heldOrt(m, p, d0, da)}</div>
          {pauseText(da) && <div className="th-ort">{pauseText(da)}</div>}
          {festEingeplant(m, p.id, d0) && <MFest />}
          {!vorgang.vortag && stempelAktiv && <div className="th-stempel"><MStempel sitz={sitz} akt={akt} vorgang={vorgang} /><StempelPuffer akt={akt} /></div>}
        </section>
      ) : naechster && !vorgang.offen ? (
        <section className="th-held" aria-label="Nächster Dienst">
          <button type="button" className="th-heldknopf" onClick={() => zeige({ tab: "plan", tag: naechster.d })}>
            <span className="th-oben"><span className="th-rubrik">Nächster Dienst</span><span className="th-marke">{naechster.da.name}</span></span>
            <span className="th-zeit">{naechster.da.start} – {naechster.da.ende}{zweiterZeiten(naechster.da, " – ")}</span>
            <span className="th-ort">{DOW[dow(naechster.d)]}, {fKurz(naechster.d)} · {dauerText(naechster.da)}{naechsterOrt ? ` · ${naechsterOrt}` : ""}</span>
            <span className="th-weiter">Tag im Plan öffnen<Icon n="chevron-rechts" size={16} /></span>
          </button>
        </section>
      ) : null}
      {stempelAktiv && vorgang.vortag ? (
        <MKarte style={{ padding: 22 }}>
          <Rubrik>Offener Dienst von gestern</Rubrik>
          {vorOrt && <div>{vorOrt}</div>}
          <div style={{ fontSize: 23, fontWeight: 650, letterSpacing: "-.03em", margin: "9px 0 4px" }}>
            {vorgang.st ? `Eingestempelt gestern ${vorgang.st.start}` : "Nachtdienst von gestern ohne Einstempeln"}</div>
          <div style={{ marginTop: 18 }}><MStempel sitz={sitz} akt={akt} vorgang={vorgang} /><StempelPuffer akt={akt} /></div>
        </MKarte>
      ) : da || (naechster && !t.abwesenheit && !vorgang.offen && !ungeplant) ? null : stempelAktiv && vorgang.offen ? (
        /* Eingestempelt, aber heute kein Dienst (mehr) im Plan — etwa nach
           einer Planänderung. Der Beginn bleibt sichtbar und beendbar. */
        <MKarte style={{ padding: 22 }}>
          <Rubrik>Offener Dienst ohne Plan</Rubrik>
          <div style={{ fontSize: 23, fontWeight: 650, letterSpacing: "-.03em", margin: "9px 0 4px", ...NUM }}>
            Eingestempelt {vorgang.st.start}</div>
          <div style={{ marginTop: 18 }}><MStempel sitz={sitz} akt={akt} vorgang={vorgang} /><StempelPuffer akt={akt} /></div>
        </MKarte>
      ) : ungeplant ? (
        <MKarte style={{ padding: 22 }}><UngeplantHinweis m={m} p={p} d={d0} /></MKarte>
      ) : (
        <div className="th-held th-frei">
          <div className="th-zeit">
            {t.abwesenheit ? abwArt(t.abwesenheit.art).label : "Heute frei"}</div>
          <div className="th-ort">
            {t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}`
              : morgenDa ? `Nächster Dienst morgen: ${morgenDa.name} ab ${morgenDa.start}`
                : morgen.quelle === "entwurf" ? "Der Plan für morgen ist noch nicht veröffentlicht." : "Auch morgen kein Dienst."}
          </div>
        </div>)}
  </>);

  return (
    <div>
      <TelefonKopf p={p} d0={d0} />

      {istFuehrung ? (<>
        {/* W-C03 Reihenfolge Führung/Planung: heutige Besetzung → offene Schichten → dringende Entscheidungen → aktuelle Anträge → direkter Dienstplanzugang → eigene Schichten. */}
        <section aria-label="Überblick für heute" data-mobil-prioritaet="leitung">
          <MKarte style={{ padding: "2px 14px" }}>
            {kannPlanSehen && besHeute && (
              <MZeile links="Heutige Besetzung"
                ton={besHeute.luecken > 0 ? "danger" : undefined}
                unten={besHeute.soll === 0 ? "Kein Soll-Bedarf für heute hinterlegt"
                  : besHeute.luecken > 0 ? `${besHeute.luecken} ${besHeute.luecken === 1 ? "Platz" : "Plätze"} unbesetzt` : "Vollständig besetzt"}
                rechts={besHeute.soll > 0 ? <Pill size="sm" tone={besHeute.luecken > 0 ? "danger" : "ok"}>{besHeute.ist}/{besHeute.soll}</Pill> : undefined}
                onClick={() => gehZuAnsicht("lage", () => setTab("plan"))} />)}
            {kannPlanSehen && (
              <MZeile links="Offene Schichten"
                ton={(besHeute && besHeute.luecken > 0) || offeneAusschreibungen > 0 ? "warn" : undefined}
                unten={offeneAusschreibungen > 0 ? `${offeneAusschreibungen} ${offeneAusschreibungen === 1 ? "Ausschreibung" : "Ausschreibungen"} offen`
                  : besHeute && besHeute.luecken > 0 ? "Lücken in der heutigen Besetzung" : "Keine offenen Ausschreibungen"}
                rechts={offeneAusschreibungen > 0 ? <Pill size="sm" tone="warn">{offeneAusschreibungen}</Pill> : undefined}
                onClick={() => gehZuAnsicht("offene", () => oeffnen("offene"))} />)}
            <MZeile links="Dringende Entscheidungen"
              ton={dringende.length > 0 ? "danger" : undefined}
              unten={dringende.length > 1 ? `${dringende[0].titel} (+${dringende.length - 1} weitere)`
                : dringende.length > 0 ? dringende[0].titel : "Keine dringenden Vorgänge"}
              rechts={dringende.length > 0 ? <Pill size="sm" tone="danger">{dringende.length}</Pill> : undefined}
              onClick={() => dringende.length > 0 ? zuAufgabe(dringende[0]) : gehZuAnsicht("lage", () => setTab("plan"))} />
            {kannAntraegeEntscheiden && (
              <MZeile links="Aktuelle Anträge"
                ton={offeneAntraegeAlle > 0 ? "warn" : undefined}
                unten={offeneAntraegeAlle > 0 ? "Warten auf Entscheidung" : "Keine offenen Anträge"}
                rechts={offeneAntraegeAlle > 0 ? <Pill size="sm" tone="warn">{offeneAntraegeAlle}</Pill> : undefined}
                onClick={() => gehZuAnsicht("antraege", () => setTab("anliegen"))} />)}
            {kannPlanSehen && (
              <MZeile links="Dienstplan öffnen"
                unten="Direkter Zugang zur Einsatz- und Monatsplanung"
                onClick={() => gehZuAnsicht("plan", () => setTab("plan"))} />)}
          </MKarte>
        </section>
        <Rubrik style={{ margin: "20px 0 10px" }}>Eigene Schichten</Rubrik>
        {schichtBlock}
      </>) : (<>
        {/* W-C03 Reihenfolge Beschäftigte: nächster Dienst → aktuelle Schicht → Zeiterfassung (falls aktiv) → eigene Anträge → Diensttausch → persönliche Mitteilungen. */}
        {schichtBlock}
        <section aria-label="Deine Prioritäten" data-mobil-prioritaet="mitarbeiter">
          <MKarte style={{ padding: "2px 14px" }}>
            <MZeile links="Eigene Anträge"
              unten={eigeneAntraege > 0 ? "Status & Verlauf ansehen" : "Keine offenen Anträge"}
              rechts={eigeneAntraege > 0 ? <Pill size="sm" tone="warn">{eigeneAntraege}</Pill> : undefined}
              onClick={() => setTab("anliegen")} />
            <MZeile links="Diensttausch"
              unten={tauschAnMich > 0 ? `${tauschAnMich} ${tauschAnMich === 1 ? "Anfrage" : "Anfragen"} an dich`
                : tauschOffen > 0 ? `${tauschOffen} offene ${tauschOffen === 1 ? "Suche" : "Suchen"} in der Tauschbörse` : "Keine offenen Tauschanfragen"}
              rechts={(tauschAnMich + tauschOffen) > 0 ? <Pill size="sm" tone={tauschAnMich > 0 ? "warn" : undefined}>{tauschAnMich + tauschOffen}</Pill> : undefined}
              onClick={() => setTab("anliegen")} />
            <MZeile links="Persönliche Mitteilungen"
              unten={ungelesen > 0 ? `${ungelesen} ungelesen` : "Alles gelesen"}
              rechts={ungelesen > 0 ? <Pill size="sm" tone="danger">{ungelesen}</Pill> : undefined}
              onClick={() => oeffnen("post")} />
          </MKarte>
        </section>
      </>)}

      <KorrekturKarte sitz={sitz} akt={akt} />
      {p && p.rolle === "mitarbeiter" && <AenderungenKarte rolle={p.rolle} />}
      <TelefonWoche m={m} p={p} d0={d0} onPlan={() => setTab("plan")} />
      <TelefonKacheln m={m} p={p} d0={d0} setTab={setTab} zeigeKonto={() => zeige({ tab: "anliegen", konto: true })} />

      {da && morgenDa && (
        <MKarte style={{ padding: "15px 18px", display: "flex", alignItems: "center", gap: 13 }}>
          <Zelle da={morgenDa} size={34} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12.5, color: C.dimmer }}>Morgen</div>
            <div style={{ fontSize: 15, fontWeight: 500, ...NUM }}>
              {morgenDa.name} · {zeitText(morgenDa)}</div>
          </div>
        </MKarte>)}

      {wichtig.length > 0 && wichtig.map((x) => (
        <MKarte key={x.id} ton="danger" onClick={() => oeffnen("aushang")}>
          <div style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
            <span style={{ color: C.danger, fontSize: 17, fontWeight: 700 }}>!</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 15.5, fontWeight: 620 }}>{x.titel}</div>
              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 4, lineHeight: 1.45 }}>{x.text}</div>
            </div>
          </div>
        </MKarte>))}

      {restAufgaben.length > 0 && (<>
        <Rubrik style={{ margin: "26px 0 12px" }}>Das wartet auf dich</Rubrik>
        {restAufgaben.map((a, i) => (
          <MKarte key={i} ton={a.dringend ? "danger" : undefined}
            onClick={() => zuAufgabe(a)}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ width: 40, height: 40, borderRadius: "var(--v4-r-mittel)", flexShrink: 0, display: "flex",
                alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 700,
                background: a.dringend ? C.dangerLight : C.bg,
                color: a.dringend ? C.danger : C.dim }}><AufgabeSymbol art={a.art} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15.5, fontWeight: 620 }}>{a.titel}</div>
                <div style={{ fontSize: 13, color: C.dim, marginTop: 3, lineHeight: 1.4 }}>{a.text}</div>
              </div>
              <span aria-hidden="true" style={{ color: C.dimmer, display: "flex", flexShrink: 0 }}><Icon n="chevron-rechts" size={20} /></span>
            </div>
          </MKarte>))}
      </>)}

      {aufgaben.length === 0 && (
        <MKarte style={{ textAlign: "center", padding: 30 }}>
          <div style={{ color: C.ok, marginBottom: 8, display: "flex", justifyContent: "center" }}><Icon n="kreis-haken" size={36} /></div>
          <div style={{ fontSize: 15.5, fontWeight: 600 }}>Nichts zu erledigen</div>
        </MKarte>)}
    </div>);
}

/** Große Stempelfläche — das häufigste Tippen überhaupt. */
export function MStempel({ sitz, akt, vorgang }) {
  const m = sitz.mandant, p = sitz.person;
  const { datum, st, vortag, veraltet, nachtEnde, abschnitt } = vorgang || stempelVorgang(m, p, heute());
  const [ortung, setOrtung] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [pause, setPause] = useState(() => pauseVorgabe(m, p, datum, abschnitt));
  const schluessel = `${p ? p.id : ""}|${datum || ""}|${abschnitt || 1}`;
  const letzterSchluessel = useRef(schluessel);
  useEffect(() => {
    if (letzterSchluessel.current === schluessel) return;
    letzterSchluessel.current = schluessel;
    setPause(pauseVorgabe(m, p, datum, abschnitt));
  }, [schluessel, m, p, datum, abschnitt]);
  const stempeln = (art, tag = datum) => {
    if (laeuft) return;
    const geoAn = stempelOrtungNoetig(m, p, art, tag);
    setOrtung(geoAn);
    setLaeuft(true);
    /* Gesperrt bis zum Ende, auch der Wiederholungen nach 429 (Review-Auflage N1). */
    const pz = pauseZumStempel(art, st, pause);
    positionHolen(geoAn, (k, grund) => {
      const ort = koordMitGrund(k, grund);
      setOrtung(false);
      try { Promise.resolve(akt.stempeln(p.id, tag, art, ort, pz)).finally(() => setLaeuft(false)); }
      catch { setLaeuft(false); }
    });
  };
  const Flaeche = ({ kind, onClick, children }) => (
    <button onClick={onClick} disabled={laeuft} className={`btn btn-${kind}`}
      style={{ width: "100%", height: 56, fontSize: 16.5, fontWeight: 650, borderRadius: "var(--v4-r-gross)" }}>
      {laeuft ? (ortung ? "Standort wird geprüft …" : "Wird gespeichert …") : children}</button>);

  /* Nachtdienst von gestern ohne Einstempeln (WP-17, F1/W3). */
  if (!st && nachtEnde) return (<>
    <div style={{ fontSize: 14, color: C.dim, marginBottom: 11, lineHeight: 1.45 }}>
      Nachtdienst von gestern ohne Einstempeln? Das Dienstende lässt sich noch erfassen; den Beginn ergänzt die Leitung.</div>
    <Flaeche kind="ok" onClick={() => stempeln("ende")}>Dienstende stempeln</Flaeche>
    <div style={{ height: 10 }} />
    <Flaeche kind="quiet" onClick={() => stempeln("start", heute())}>Einstempeln</Flaeche></>);
  if (!st) return (<>
    <Flaeche kind="primary" onClick={() => stempeln("start")}>Einstempeln</Flaeche>
    {stempelOrtungNoetig(m, p, "start", datum) && <div style={{ fontSize: 12, color: C.dimmer, marginTop: 9, lineHeight: 1.45 }}>{GEO_HINWEIS}</div>}</>);
  /* Beginn über 20 Stunden alt: kein normaler Abschluss. Das Ende lässt sich
     trotzdem erfassen (der Server markiert es START_VERALTET), damit nichts
     verloren geht; die Arbeitszeit ergänzt die Leitung. */
  if (!st.ende && veraltet) return (<>
    <div style={{ fontSize: 14, color: C.warn, marginBottom: 11, lineHeight: 1.45, ...NUM }}>
      {MARKIERUNG_TEXT.START_VERALTET} (Beginn {st.start}). Die Arbeitszeit ergänzt die Leitung.</div>
    <Flaeche kind="quiet" onClick={() => stempeln("ende")}>Ende trotzdem erfassen</Flaeche></>);
  if (!st.ende) return (<>
    <div style={{ fontSize: 14, color: C.dim, marginBottom: 11, ...NUM }}>
      Eingestempelt {vortag ? "gestern " : ""}{st.start}{st.ortStart ? ` · ${st.ortStart}` : ""}{st.vorlaeufig ? ` · ${vorlaeufigText(st)}` : ""}</div>
    <div style={{ marginBottom: 10 }}><PauseFeld wert={pause} setWert={setPause} gross tag={abschnitt === 2} /></div>
    <Flaeche kind="ok" onClick={() => stempeln("ende")}>Ausstempeln</Flaeche></>);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
      {st.vorlaeufig ? <Pill tone="warn">{vorlaeufigText(st)}</Pill> : <Pill tone="ok">Dienst erfasst</Pill>}
      <span style={{ fontSize: 14, color: C.dim, ...NUM }}>{st.start || "–"} – {st.ende}</span>
    </div>);
}

/* WCAG 2.5.3 (axe label-content-name-mismatch): Der Name einer Tageskachel beginnt mit ihrem sichtbaren Text, Tageszahl und
   Kürzel, durch ein Leerzeichen getrennt (ohne Trennung liest axe „1F“ als ein Wort). */
const kachelSicht = (d, kurz) => `${Number(String(d).slice(8))}${kurz ? ` ${kurz}` : ""} · `;

/* =============================== MEIN PLAN ============================== */
export function MPlan({ sitz, akt, oeffnen, startTag, startGenutzt }) {
  const m = sitz.mandant, ich = sitz.person;
  const [ansicht, setAnsicht] = useState("woche");   // W3 (W4-Abnahme 44): Woche mit KW-Tageskarten zuerst, wie Referenz
  const [schnell, setSchnell] = useState("alle");
  const [ym, setYm] = useState(heute().slice(0, 7));
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const [gewaehlt, setGewaehlt] = useState(() => (startTag ? { datum: startTag, t: personTag(m, ich, startTag) } : null));
  useEffect(() => { if (startTag && startGenutzt) startGenutzt(); }, []);   // Sprung von „Heute“ gilt einmal
  /* Rückfrage vor dem Veröffentlichen eines Tauschgesuchs: Fokus auf „Abbrechen“. */
  const abbrechen = useRef(null);
  useEffect(() => { if (gewaehlt && gewaehlt.frage && abbrechen.current) abbrechen.current.focus(); }, [gewaehlt]);
  const [woche, setWoche] = useState(() => wocheAb(startTag || heute()));   // W8: Ansicht „Woche“, Blättern nach KW (Referenz 44)
  const offen = offeneErfassung(m, ich, addDays(heute(), -1));
  const frei = freigabeStand(m, ym);

  const tage = Array.from({ length: 42 }, (_, i) => addDays(heute(), i))
    .map((d) => ({ d, t: personTag(m, ich, d) }))
    .filter((x) => {
      const da = x.t.dienstId && map[x.t.dienstId];
      if (schnell === "dienst") return !!x.t.dienstId;
      if (schnell === "frei") return !x.t.dienstId && x.t.quelle !== "extern" && (x.t.quelle !== "entwurf" || x.t.abwesenheit);
      if (schnell === "nacht") return da && nachtAnteil(da, m.einstellungen) >= nachtschwelle(m.einstellungen);
      if (schnell === "we") return dow(x.d) >= 5;
      return x.t.dienstId || x.t.abwesenheit;
    });

  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const erster = dow(`${ym}-01`);
  const zellen = [];
  for (let i = 0; i < erster; i++) zellen.push(null);
  for (let i = 1; i <= n; i++) zellen.push(`${ym}-${pad(i)}`);
  const shift = (k) => { const d = new Date(y, mo - 1 + k, 1); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };

  return (
    <div>
      <MTitel rubrik={standHinweis(m, ym) || (frei ? `Freigegeben · Stand ${frei.stand}` : "Entwurf")}
        rechts={<Seg value={ansicht} onChange={setAnsicht}
          options={[{ id: "liste", label: "Liste" }, { id: "woche", label: "Woche" }, { id: "monat", label: "Monat" }]} />}>
        Mein Plan</MTitel>

      {/* Swipebare Schnellfilter — auf dem Telefon schneller als jedes Auswahlfeld. Sie filtern die Liste; aus Woche und
          Monat führt ein Tipp dorthin. */}
      <div className="reiterreihe reiterreihe-umbruch" style={{ marginBottom: 16 }}>
        {[["alle", "Alle"], ["dienst", "Nur Dienste"], ["frei", "Nur frei"],
          ["nacht", "Nachtdienste"], ["we", "Wochenende"]].map(([id, l]) => (
          <button key={id} onClick={() => { setSchnell(id); setAnsicht("liste"); }} aria-pressed={schnell === id}
            className={`m-filter${schnell === id ? " an" : ""}`}>
            {l}</button>))}
      </div>

      {/* WP-15: eigene Zeiten-Anträge (Selbstauskunft) — auch in der Smartphone-Ansicht. */}
      <SelbstauskunftStatus m={m} ich={ich} onErgebnis={akt.uebernehmeSelbstauskunft} melde={akt.melde} />
      {ich && <EinsatzNachweisKarte sitz={sitz} m={m} personId={ich.id} />}

      {/* BP-B1: eigener Bereich, nur bei wirkendem Modul */}
      <EigenerBereich m={m} ich={ich} />
      {/* Posten, Bereitschaft und Rotation: nur bei wirkendem Modul */}
      <EigenerEinsatz m={m} ich={ich} />

      {/* WP-40 (WCAG 4.1.2, nested-interactive): Nur die Karte ist bedienbar; die Zeile darin ist reiner Inhalt, kein
          zweiter Knopf im Knopf. Klick und Tastatur öffnen wie bisher die Zeiten. */}
      {offen.length > 0 && (
        <MKarte ton="warn" onClick={() => oeffnen("zeiten")}>
          <MZeile ton="warn" zeiger links={offen.length === 1 ? "1 Zeit bestätigen" : `${offen.length} Zeiten bestätigen`}
            unten="Solange offen, bleibt dein Stundenkonto eine Hochrechnung" />
        </MKarte>)}

      {ansicht === "woche" ? (
        <PlanWoche m={m} woche={planWoche(m, ich, woche)} heuteD={heute()} blaettern={(k) => setWoche(wocheAb(woche, k))}
          waehle={(datum, t) => setGewaehlt({ datum, t })} fest={(d) => festEingeplant(m, ich.id, d)} />
      ) : ansicht === "liste" ? (
        tage.length === 0
          ? <MKarte style={{ textAlign: "center", padding: 30 }}>
              <div style={{ fontSize: 15.5, fontWeight: 600 }}>{(() => { const ts = Array.from({ length: 42 }, (_, i) => personTag(m, ich, addDays(heute(), i))).filter((t) => t.quelle !== "extern"); const e = ts.filter((t) => t.quelle === "entwurf").length; return !e ? "Keine Dienste in den nächsten sechs Wochen" : e === ts.length ? "Plan für diesen Zeitraum noch nicht veröffentlicht" : "Teile des Zeitraums sind noch nicht veröffentlicht"; })()}</div>
            </MKarte>
          : tage.map(({ d, t }) => {
            const da = t.dienstId && map[t.dienstId];
            const ort = telefonDienstort(m, ich.id, d, da);
            const istHeute = d === heute();
            return (
              <MKarte key={d} onClick={() => setGewaehlt({ datum: d, t })}
                style={{ padding: 16, display: "flex", alignItems: "center", gap: 15,
                  outline: istHeute ? `2px solid ${C.accent}` : "none" }}>
                <div style={{ width: 50, flexShrink: 0, textAlign: "center" }}>
                  <div style={{ fontSize: 11.5, color: C.dimmer, textTransform: "uppercase",
                    letterSpacing: ".07em" }}>{DOW[dow(d)]}</div>
                  <div style={{ fontSize: 23, fontWeight: 650, lineHeight: 1.1, ...NUM,
                    color: istHeute ? C.accent : feiertag(d, ich ? landFuerEinheit(m, einheitAm(ich, d)) : m.bundesland) ? C.danger : C.text }}>
                    {Number(d.slice(8))}</div>
                  <div style={{ fontSize: 10.5, color: C.dimmer, ...NUM }}>{MON[Number(d.slice(5, 7)) - 1].slice(0, 3)}</div>
                </div>
                <div style={{ width: 3, alignSelf: "stretch", borderRadius: "var(--v4-r-pille)",
                  background: da ? lesbar(da.farbe, 3) : t.abwesenheit ? lesbar(abwArt(t.abwesenheit.art).farbe, 3) : "transparent" }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16.5, fontWeight: 600, letterSpacing: "-.015em" }}>
                    {da ? da.name : t.abwesenheit ? abwArt(t.abwesenheit.art).label : t.quelle === "extern" ? "nicht beschäftigt" : t.quelle === "entwurf" ? "noch nicht veröffentlicht" : "frei"}</div>
                  <div style={{ fontSize: 14, color: C.dim, marginTop: 3, ...NUM }}>
                    {da ? (ohneUhrzeit(da) ? "ohne Uhrzeit" : `${da.start} – ${da.ende}${zweiterZeiten(da, " – ")} · ${dauerText(da)}`) : t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : ""}
                  </div>
                  {ort && <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 2 }}>{ort}</div>}
                  {da && festEingeplant(m, ich.id, d) && <MFest />}
                </div>
                <span aria-hidden="true" style={{ color: C.dimmer, display: "flex", flexShrink: 0 }}><Icon n="chevron-rechts" size={20} /></span>
              </MKarte>);
          })
      ) : (
        <MKarte style={{ padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
            <Btn size="sm" onClick={() => shift(-1)} aria-label="Zurück"><Icon n="chevron-links" size={16} /></Btn>
            <span style={{ fontSize: 16, fontWeight: 600 }}>{MON[mo - 1]} {y}</span>
            <Btn size="sm" onClick={() => shift(1)} aria-label="Weiter"><Icon n="chevron-rechts" size={16} /></Btn>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, marginBottom: 6 }}>
            {DOW.map((d, i) => <div key={d} style={{ textAlign: "center", fontSize: 11,
              fontWeight: 600, color: i >= 5 ? C.dimmer : C.dim }}>{d.slice(0, 2)}</div>)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
            {zellen.map((d, i) => {
              if (!d) return <div key={i} />;
              const t = personTag(m, ich, d);
              const da = t.dienstId && map[t.dienstId];
              return (
                <div key={d} {...klickbar(() => setGewaehlt({ datum: d, t }),
                  `${kachelSicht(d, da ? da.kurz : t.abwesenheit ? abwArt(t.abwesenheit.art).kurz : "")}${fKurz(d)}: ${da ? da.name : t.abwesenheit ? abwArt(t.abwesenheit.art).label : t.quelle === "extern" ? "nicht beschäftigt" : t.quelle === "entwurf" ? "noch nicht veröffentlicht" : "frei"}${da && festEingeplant(m, ich.id, d) ? `, ${FEST_EINGEPLANT_TEXT}` : ""}`)}
                  style={{ aspectRatio: "1", borderRadius: "var(--v4-r-mittel)", display: "flex", flexDirection: "column",
                    alignItems: "center", justifyContent: "center", cursor: "pointer", gap: 2,
                    background: da ? `${da.farbe}1C` : t.abwesenheit ? `${abwArt(t.abwesenheit.art).farbe}1C` : C.bg,
                    outline: d === heute() ? `2px solid ${C.accent}` : "none" }}>
                  <span style={{ fontSize: 12, color: C.dim, ...NUM }}>{Number(String(d).slice(8))}</span>{" "}
                  {(da || t.abwesenheit) && <span style={{ fontSize: 11, fontWeight: 700, ...NUM,
                    color: da ? lesbar(da.farbe, 5.5) : lesbar(abwArt(t.abwesenheit.art).farbe, 5.5) }}>
                    {da ? da.kurz : abwArt(t.abwesenheit.art).kurz}</span>}
                </div>);
            })}
          </div>
        </MKarte>)}

      <MBlatt offen={!!gewaehlt} onClose={() => setGewaehlt(null)}
        titel={gewaehlt ? fLang(gewaehlt.datum) : ""}>
        {gewaehlt && (() => {
          const tag = personTag(m, ich, gewaehlt.datum);
          const da = tag.dienstId && map[tag.dienstId];
          const ort = telefonDienstort(m, ich.id, gewaehlt.datum, da);
          const w = wunschAm(m, ich.id, gewaehlt.datum);
          const gesuch = m.anfragen.find((a) => a.personId === ich.id && a.typ === "tausch" && a.status === "offen" && a.von === gewaehlt.datum);
          return (<>
            {da && (
              <MKarte style={{ background: `${da.farbe}0E`, border: `1px solid ${da.farbe}33` }}>
                <div style={{ fontSize: 20, fontWeight: 650 }}>{da.name}</div>
                <div style={{ fontSize: 15.5, color: C.dim, marginTop: 4, ...NUM }}>
                  {ohneUhrzeit(da) ? "ohne Uhrzeit" : `${da.start} – ${da.ende}${zweiterZeiten(da, " – ")} · ${dauerText(da)}`}</div>
                {ort && <div style={{ fontSize: 13.5, color: C.dimmer, marginTop: 4 }}>{ort}</div>}
                {festEingeplant(m, ich.id, gewaehlt.datum) && <MFest />}
                {nachtAnteil(da, m.einstellungen) > 0 && <div style={{ fontSize: 13, color: "var(--v4-nacht)", marginTop: 8, ...NUM }}>
                  davon {n1(nachtAnteil(da, m.einstellungen))} h Nachtarbeit</div>}
              </MKarte>)}
            {!da && <div className="th-frage">{tag.abwesenheit ? `${abwArt(tag.abwesenheit.art).label} bis ${fDatum(tag.abwesenheit.bis)}`
              : tag.quelle === "extern" ? "Nicht beschäftigt." : tag.quelle === "entwurf" ? "Noch nicht veröffentlicht." : "Kein Dienst."}</div>}
            {da && (
              <div style={{ display: "grid", gap: 10 }}>
                {gesuch ? (
                  <TauschStandTelefon m={m} gesuch={gesuch} akt={akt} fertig={() => setGewaehlt(null)} />
                ) : gewaehlt.datum < heute() ? null : gewaehlt.frage ? (
                  <TauschFrageTelefon sitz={sitz} akt={akt} gewaehlt={gewaehlt} setGewaehlt={setGewaehlt} abbrechenRef={abbrechen} />
                ) : (
                <Btn kind="primary" style={{ height: 50, borderRadius: "var(--v4-r-gross)", fontSize: 15.5 }}
                  onClick={() => setGewaehlt({ ...gewaehlt, frage: true })}>
                  Tausch für diesen Tag suchen</Btn>)}
                <Btn style={{ height: 50, borderRadius: "var(--v4-r-gross)", fontSize: 15.5 }}
                  onClick={() => { akt.oeffneAntrag(gewaehlt.datum); setGewaehlt(null); }}>
                  Frei beantragen</Btn>
              </div>)}
            {!da && gewaehlt.datum >= heute() && (
              <div style={{ display: "grid", gap: 10 }}>
                <Btn kind={w && w.art === "moechte" ? "primary" : "plain"}
                  style={{ height: 50, borderRadius: "var(--v4-r-gross)", fontSize: 15.5 }}
                  onClick={() => { akt.setzeWunsch(ich.id, gewaehlt.datum, "moechte"); setGewaehlt(null); }}>
                  {w && w.art === "moechte" ? "Wunsch zurücknehmen" : "Würde an diesem Tag gern arbeiten"}</Btn>
              </div>)}
            {da && gewaehlt.datum >= heute() && (
              <div style={{ marginTop: 10 }}>
                <Btn kind={w && w.art === "lieber_nicht" ? "danger" : "quiet"}
                  style={{ width: "100%", height: 46, borderRadius: "var(--v4-r-gross)", fontSize: 14.5 }}
                  onClick={() => { akt.setzeWunsch(ich.id, gewaehlt.datum, "lieber_nicht"); setGewaehlt(null); }}>
                  {w && w.art === "lieber_nicht" ? "Wunsch zurücknehmen" : "Lieber nicht arbeiten"}</Btn>
              </div>)}
          </>);
        })()}
      </MBlatt>
    </div>);
}

/* =============================== ANLIEGEN =============================== */
export function MAnliegen({ sitz, akt, oeffnen, zumKonto, kontoGezeigt }) {
  const m = sitz.mandant, ich = sitz.person;
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const meine = m.anfragen.filter((a) => a.personId === ich.id)
    .sort((a, b) => (a.erstellt < b.erstellt ? 1 : -1));
  const einsatz = meine.filter((a) => a.typ === "einsatz" && a.status === "offen");
  const boerse = offeneGesuche(m.anfragen, heute()).filter((a) => a.personId !== ich.id);
  const ktoV = useMemo(() => kontoVerlauf(m, ich, heute().slice(0, 7), 6), [m, ich.id]);
  const ktoJetzt = ktoV.length ? ktoV[ktoV.length - 1].kto : 0;
  const ktoTrend = ktoV.length > 1 ? ktoJetzt - ktoV[0].kto : 0;
  const [alleAntraege, setAlleAntraege] = useState(false);
  const konto = useRef(null);
  useEffect(() => {
    if (!zumKonto || !konto.current) return;
    konto.current.focus({ preventScroll: true });
    konto.current.scrollIntoView({ block: "start" });
    if (kontoGezeigt) kontoGezeigt();
  }, []);
  /* Offene Anträge stehen immer in der Liste, sonst ließe sich ein älteres Gesuch nicht zurücknehmen. */
  const antraege = meine.filter((a) => a.typ !== "einsatz");
  const offene = antraege.filter((a) => a.status === "offen");
  const zeilen = alleAntraege ? [...offene, ...antraege.filter((a) => a.status !== "offen")]
    : [...offene, ...antraege.filter((a) => a.status !== "offen")].slice(0, Math.max(8, offene.length));

  return (
    <div>
      <MTitel rubrik="Deine Vorgänge">Anliegen</MTitel>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
        <Btn className="m-tinte" style={{ height: 52, borderRadius: "var(--v4-r-gross)", fontSize: 15 }}
          onClick={() => akt.oeffneAntrag(null)}>Frei beantragen</Btn>
        <Btn className="m-neutral" style={{ height: 52, borderRadius: "var(--v4-r-gross)", fontSize: 15 }}
          onClick={() => akt.oeffneKrankmeldung(ich.id)}><Icon n="krank" size={16} />Krank melden</Btn>
      </div>
      {/* RB-2: Status der eigenen Krankmeldung (eingegangen / vorläufig bestätigt). */}
      <KrankmeldungenOffen sitz={sitz} akt={akt} />

      {einsatz.length > 0 && (<>
        <Rubrik style={{ marginBottom: 11 }}>Einsatzanfragen</Rubrik>
        {einsatz.map((a) => {
          const da = map[a.dienstId];
          return (
            <MKarte key={a.id} ton="danger">
              <div style={{ fontSize: 16, fontWeight: 620 }}>{fLang(a.von)}</div>
              <div style={{ fontSize: 14, color: C.dim, marginTop: 4, ...NUM }}>
                {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)} · ${n1(dauer(da))} h` : a.dienstId}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 14 }}>
                <Btn kind="ok" style={{ height: 46, borderRadius: "var(--v4-r-gross)" }}
                  onClick={() => akt.beantworteEinsatz(a.id, true)}>Zusagen</Btn>
                <Btn kind="quiet" style={{ height: 46, borderRadius: "var(--v4-r-gross)" }}
                  onClick={() => akt.beantworteEinsatz(a.id, false)}>Absagen</Btn>
              </div>
            </MKarte>);
        })}
      </>)}

      {anfragenAnMich(m.anfragen, ich.id, heute()).length > 0 && (<>
        <Rubrik style={{ margin: "24px 0 11px" }}>Tauschanfragen an dich</Rubrik>
        <TauschAnfragenAnDich sitz={sitz} akt={akt} mobil />
      </>)}

      {boerse.length > 0 && (<>
        <Rubrik style={{ margin: "24px 0 11px" }}>Tauschbörse · {boerse.length} offen</Rubrik>
        {boerse.slice(0, 6).map((a) => {
          const p = m.personen.find((x) => String(x.id) === String(a.personId));
          const t = p && personTag(m, p, a.von);
          const da = t && map[t.dienstId];
          const gemeldet = (a.interessenten || []).some((x) => String(x) === String(ich.id));
          const meinTag = personTag(m, ich, a.von);
          const meinDienst = map[meinTag.dienstId];
          const abwesend = String(a.personId) !== String(ich.id) && meinTag.abwesenheit;
          /* Derselbe Dienst: es gäbe nichts zu tauschen (lib/veraltet.js) — dann keine Meldung anbieten. */
          const gleich = !!da && meinDienst === da;
          return (
            <MKarte key={a.id}>
              <div style={{ display: "flex", gap: 13, alignItems: "center" }}>
                {da ? <Zelle da={da} size={36} /> : <span className="tausch-platzhalter klein" aria-hidden="true"><Icon n="tausch" size={16} /></span>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 600 }}>{fKurz(a.von)}{da ? ` · ${da.name}` : ""}</div>
                  <div style={{ fontSize: 13, color: C.dim, marginTop: 3 }}>
                    {p ? `${p.vorname} ${p.nachname}` : "?"} sucht Tausch{da ? ` · ${zeitText(da)}` : ""}</div>
                </div>
              </div>
              {a.text && <div style={{ fontSize: 13, color: C.dimmer, marginTop: 9 }}>„{a.text}“</div>}
              {(meinDienst || abwesend) && <div className="hinweisfeld warn" style={{ marginTop: 9 }}>
                <Icon n="warnung" size={15} />
                <span>{meinDienst && <>Du hast an diesem Tag bereits {meinDienst.name} ({zeitText(meinDienst)}) — {gleich ? "denselben Dienst, es gibt nichts zu tauschen." : "bei einer Meldung würden die Dienste getauscht."}{abwesend ? " " : ""}</>}{abwesend && abwesendHinweis(abwArt(abwesend.art).label)}</span>
              </div>}
              {!gemeldet && !gleich && String(a.personId) !== String(ich.id) && <TauschVorwarnung m={m} ich={ich} oben={9}
                a={{ typ: "tausch", personId: a.personId, partnerId: ich.id, von: a.von }} />}
              {(gemeldet || !gleich) && <Btn kind={gemeldet ? "quiet" : "primary"} style={{ width: "100%", height: 46, marginTop: 13, borderRadius: "var(--v4-r-gross)" }}
                onClick={() => gemeldet ? akt.tauschAbmelden(a.id) : akt.tauschMelden(a.id)}>
                {gemeldet ? "Meldung zurücknehmen" : "Ich übernehme"}</Btn>}
            </MKarte>);
        })}
      </>)}

      <EigenerUrlaub sitz={sitz} akt={akt} />

      <section ref={konto} tabIndex={-1} aria-label="Mein Stundenkonto" className="th-sprungziel">
        <Rubrik style={{ margin: "28px 0 12px" }}>Mein Stundenkonto</Rubrik>
        {Number.isFinite(ktoJetzt) && <KontobeginnHinweis sitz={sitz} akt={akt} person={ich} ym={heute().slice(0, 7)} />}
        <Kontoblatt m={m} p={ich} verlauf={ktoV} jetzt={ktoJetzt} trend={ktoTrend} />
        <KontoVerlaufTabelle sitz={sitz} m={m} p={ich} ym={heute().slice(0, 7)} akt={akt} />
        <ZeitnachweisKarte sitz={sitz} m={m} p={ich} ym={heute().slice(0, 7)} akt={akt} />
      </section>

      {antraege.length > 0 && (<>
        <Rubrik style={{ margin: "24px 0 11px" }}>Meine Anträge</Rubrik>
        <MKarte style={{ padding: "4px 18px" }}>
          {zeilen.map((a) => (
            <MZeile key={a.id}
              links={`${a.typ === "tausch" ? "Tausch" : abwArt(a.art).label} ${fKurz(a.von)}`}
              unten={a.typ === "tausch" && a.status === "offen" && gesuchVorbei(a, heute()) ? "Tag vorbei — wird nicht mehr angeboten"
                : [a.bis !== a.von ? `bis ${fKurz(a.bis)}` : "", a.antwort
                  || gegenseiteStand(a, (m.personen.find((x) => x.id === a.partnerId) || {}).nachname || (a.partnerAntwort === "offen" ? "dem Partner" : "der Partner"))].filter(Boolean).join(" · ") || null}
              rechts={<span className="th-zeilenende"><Pill size="sm" tone={a.status === "offen" ? "warn" : a.status === "genehmigt" ? "ok" : "danger"}>
                {a.status}</Pill>
                {(a.typ === "tausch" || a.typ === "abwesenheit") && a.status === "offen" && (
                  <Btn size="sm" kind="quiet" className="th-zurueck" aria-label={`Zurücknehmen: ${a.typ === "tausch" ? "Tauschgesuch" : abwArt(a.art).label} ${fKurz(a.von)}`}
                    onClick={() => akt.zieheAntragZurueck(a.id)}>Zurücknehmen</Btn>)}</span>} />))}
          {(antraege.length > zeilen.length || (alleAntraege && antraege.length > Math.max(8, offene.length))) && (
            <MZeile
              unten={alleAntraege ? `Alle ${antraege.length} Anträge angezeigt.` : `${zeilen.length} von ${antraege.length} Anträgen angezeigt.`}
              rechts={<Btn size="sm" kind="quiet" onClick={() => setAlleAntraege((x) => !x)}>
                {alleAntraege ? "Weniger anzeigen" : `Alle ${antraege.length} anzeigen`}
              </Btn>} />)}
        </MKarte>
      </>)}
    </div>);
}

/* ================================= MEHR ================================= */
export function MMehr({ sitz, akt, oeffnen, aufRechner }) {
  const m = sitz.mandant, p = sitz.person;
  const zugangInfo = (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()) || null;
  const istPruefzugang = nurPruefzugang(sitz) || !!(zugangInfo && zugangInfo.rolle === "betriebsrat") || !!(sitz && sitz.zugangRolle === "betriebsrat");
  const istDemo = !!(sitz && sitz.demo === true) || !!(zugangInfo && zugangInfo.demo === true);
  const zugangOhnePerson = !!zugangInfo && (zugangInfo.person === null || zugangInfo.person === undefined || zugangInfo.person === "");
  const kannMailBestaetigung = !!m && sitz.rolle !== "betreiber" && !istDemo && !ohnePersonenbezug(sitz) && !zugangOhnePerson;
  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;
  const nachweise = p.qualifikationen.map((q) => nachweisStand(m, p, q))
    .filter((s) => s.stand === "abgelaufen" || s.stand === "laeuft_ab" || s.stand === "fehlt");
  const e = m.einheiten.find((x) => x.id === einheitAm(p, heute()));
  const ausl = auslastung(m, p, heute().slice(0, 7));

  return (
    <div>
      <MTitel rubrik={e ? e.name : ""}>{p.vorname} {p.nachname}</MTitel>

      <MKarte style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
        {[["Auslastung", ausl.pct == null ? "–" : `${ausl.pct} %`], ["Wochenstunden", `${n1(p.wochenstunden)} h`],
          ["Urlaub übrig", (() => { const r = urlaubskonto(m, p, Number(heute().slice(0, 4))).rest; return r == null ? "–" : `${r} Tage`; })()]].map(([l, v]) => (
          <div key={l} style={{ flex: "1 1 90px" }}>
            <div style={{ fontSize: 11.5, color: C.dimmer }}>{l}</div>
            <div style={{ fontSize: 19, fontWeight: 650, marginTop: 3, ...NUM }}>{v}</div>
          </div>))}
      </MKarte>

      <MehrListe eintraege={(() => {
        const t = personTag(m, p, heute());
        const st = t && t.dienstId ? checkStand(m, p.id, heute(), t.dienstId) : null;
        const runde = laufendeRunde(m), offeneS = meineOffenenSchichten(m, p.id).length;
        return [
          { key: "notruf", icon: "notruf", ton: "rot", titel: "Hilfe anfordern", unten: "Notruf an die Schichtverantwortung", onClick: () => oeffnen("notruf") },
          st && { key: "checkliste", icon: "pruefliste", ton: st.vollstaendig ? "ok" : "warn", titel: "Checkliste heute",
            unten: st.vollstaendig ? "alles erledigt" : `noch ${st.pflichtGesamt - st.pflichtFertig} Pflichtpunkte`,
            rechts: st.vollstaendig ? undefined : `${st.fertig}/${st.gesamt}`, onClick: () => oeffnen("checkliste") },
          runde && { key: "selbstplan", icon: "kalender", titel: "Selbstplanung", rechts: selbstplanStand(m, runde, p.id).eingetragen || undefined,
            unten: `Bis ${fKurz(runde.schliesst)} deine Dienste wählen`, onClick: () => oeffnen("selbstplan") },
          { key: "offene", icon: "sonne", ton: "blau", titel: "Offene Schichten", rechts: offeneS || undefined,
            unten: offeneS ? "Dienste, die du übernehmen kannst" : "gerade nichts frei", onClick: () => oeffnen("offene") },
          { key: "wuensche", icon: "stern", ton: "warn", titel: "Wunschdienste", unten: "Gern oder lieber nicht", onClick: () => oeffnen("wuensche") },
          { key: "verfuegbar", icon: "uhr", titel: "Verfügbarkeit", unten: "Wann kannst du arbeiten?", onClick: () => akt.oeffneVerfuegbarkeit(p.id) },
          { key: "nachweise", icon: "schild", ton: nachweise.some((x) => x.stand === "abgelaufen") ? "rot" : "ok", titel: "Meine Nachweise",
            unten: nachweise.length ? nachweise.map((x) => `${x.qual.name} ${x.stand === "abgelaufen" ? "abgelaufen" : x.stand === "fehlt" ? "fehlt" : "läuft bald ab"}`).join(", ") : "alle gültig", onClick: () => oeffnen("nachweise") },
          ansichtErlaubt(sitz, "MODULARBEIT") && { key: "module", icon: "buch", titel: modulArbeitBeschriftung(sitz).titel,
            unten: modulArbeitBeschriftung(sitz).unten, onClick: () => oeffnen("module") },
          { key: "aushang", icon: "nadel", ton: "violett", titel: "Schwarzes Brett", unten: `${(m.aushang || []).length} Aushänge`, onClick: () => oeffnen("aushang") },
          { key: "post", icon: "brief", titel: "Mitteilungen", unten: ungelesen ? `${ungelesen} ungelesen` : "keine neuen",
            rechts: ungelesen > 0 ? <Pill size="sm" tone="danger">{ungelesen}</Pill> : undefined, onClick: () => oeffnen("post") },
          (!istPruefzugang || kannMailBestaetigung) && { key: "melden", icon: "glocke", ton: "blau",
            titel: istPruefzugang ? "E-Mail-Bestätigung" : "Benachrichtigungen",
            unten: istPruefzugang ? "Eigene E-Mail-Adresse bestätigen" : "E-Mail und Gerät einstellen", onClick: () => oeffnen("melden") },
          /* Dieselbe Bedingung wie der Reiter „Hilfe“ der Rechneransicht (navigation.js: ohne Recht für jede Rolle). */
          ansichtErlaubt(sitz, null) && { key: "hilfe", icon: "info", ton: "blau", titel: "Hilfe", unten: "Suche, Handbuch und Ablauf", onClick: () => aufRechner("hilfe") },
          kalenderAboErlaubt(sitz) && { key: "ics", icon: "export", titel: "Kalender abonnieren", unten: "Dienste im Telefonkalender, aktualisiert sich von selbst", onClick: () => oeffnen("kalender") },   // W9-B2: Abo statt Monatsdatei
          meineDatenErlaubt(sitz) && { key: "daten", icon: "person", titel: "Meine Daten", unten: "Auskunft nach Artikel 15 als Datei", onClick: () => oeffnen("daten") },
        ];
      })()} />

      <MKarte style={{ padding: "4px 18px" }}>
        <MZeile links="Feldmodus" unten="Größere Schrift, maximaler Kontrast"
          rechts={<Schalter an={!!p.kontrastmodus} label="Feldmodus" onChange={() => akt.setzeKontrastmodus(!p.kontrastmodus)} />} />
        {/* Erscheinungsbild: Hell, Dunkel oder dem Gerät folgen — die Wahl bleibt gespeichert. */}
        <div style={{ padding: "15px 4px", borderBottom: `1px solid ${C.lineSoft}` }}>
          <div style={{ fontSize: 15.5, fontWeight: 500 }}>Erscheinungsbild</div>
          <div style={{ fontSize: 13, color: C.dimmer, marginTop: 3, lineHeight: 1.4 }}>„Wie das Gerät“ folgt der Systemeinstellung, auch wenn sie sich später ändert.</div>
          <div style={{ marginTop: 10 }}>
            <Seg value={p.thema || "auto"} onChange={(v) => akt.setzeMeineEinstellung("thema", v)}
              options={[{ id: "hell", label: "Hell" }, { id: "dunkel", label: "Dunkel" }, { id: "auto", label: "Wie das Gerät" }]} />
          </div>
        </div>
        <div style={{ padding: "15px 4px", borderBottom: `1px solid ${C.lineSoft}` }}>
          <div style={{ fontSize: 15.5, fontWeight: 500 }}>Glasintensität</div>
          <div style={{ fontSize: 13, color: C.dimmer, marginTop: 3, lineHeight: 1.4 }}>Legt fest, wie stark Glasflächen durchscheinen. Bei erhöhtem Kontrast oder reduzierter Transparenz bleiben Flächen deckend.</div>
          <div style={{ marginTop: 10 }}>
            <Seg value={v4GlasAufloesen(p.glasIntensitaet || v4GlasGemerkt())}
              onChange={(v) => { v4GlasMerken(v); v4GlasAnwenden(v); akt.setzeMeineEinstellung("glasIntensitaet", v); }}
              options={[{ id: "dezent", label: "Dezent" }, { id: "standard", label: "Standard" }, { id: "intensiv", label: "Intensiv" }]} />
          </div>
        </div>
        <MZeile links="Rundgang wiederholen" unten="Wie CENTRIC funktioniert, in fünf Schritten"
          onClick={akt.starteEinfuehrung} />
        <MZeile links="Rechneransicht" unten="Alle Tabellen und Auswertungen"
          onClick={aufRechner} />
      </MKarte>

      <div style={{ padding: "10px 4px 0" }}>
        <Btn kind="quiet" style={{ width: "100%", height: 46, borderRadius: "var(--v4-r-gross)" }}
          onClick={akt.abmelden}>Abmelden</Btn>
      </div>
      <div style={{ textAlign: "center", fontSize: 11.5, color: C.dimmer, padding: "18px 0 6px" }}>
        CENTRIC · {m.name}
      </div>
    </div>);
}

/* =========================== MOBILE SCHALE ============================== */
/** Verknüpfung des Manifests für diese Sitzung (WP-37): Navigation samt Rechten wie in der Oberfläche. */
export function verknuepfungFuer(sitz, ziel) {
  if (!sitz || !ziel) return null;
  const betreiber = sitz.rolle === "betreiber";
  const nav = betreiber ? NAV_BETREIBER : NAV_KUNDE.filter(([, , recht]) => ansichtErlaubt(sitz, recht));
  const mobil = !betreiber && sitz.person.rolle === "mitarbeiter" && sitz.person.imSchichtdienst !== false;
  return verknuepfungAnwenden({ betreiber, navIds: nav.map(([id]) => id),
    personId: betreiber ? null : sitz.person.id, mobil }, ziel);
}

export function MobilSchale({ sitz, akt: aktRoh, aufRechner, dialoge, startTab, hinweise }) {
  const [tab, setTab] = useState(() => startTab || mobilStartansichtFuer(sitz) || "heute");
  /* Startansicht einmal je Anmeldung (wie Desktop in persoenliche-wirkung.js); Verknüpfung (startTab) hat Vorrang. */
  const startErledigtFuer = useRef(sitz && sitz.person ? sitz.person.id : null);
  useEffect(() => {
    const pid = sitz && sitz.person ? sitz.person.id : null;
    if (pid === null || pid === undefined || startErledigtFuer.current === pid) return;
    startErledigtFuer.current = pid;
    if (!startTab) setTab(mobilStartansichtFuer(sitz) || "heute");
  }, [sitz, startTab]);
  useEffect(() => { if (startTab) setTab(startTab); }, [startTab]);   // Verknüpfung (WP-37)
  useEffect(() => reiterHoeren(setTab), []);   // Klick auf eine Push-Mitteilung bei offenem Fenster (W5)
  const [blatt, setBlatt] = useState(null);
  const [antrag, setAntrag] = useState(null);
  const [korrektur, setKorrektur] = useState(null);   // abweichende Ist-Zeit im Blatt „Zeiten bestätigen“
  const [antragFehler, setAntragFehler] = useState("");
  const m = sitz.mandant, p = sitz.person;
  const zugangInfo = (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()) || null;
  const istPruefzugang = nurPruefzugang(sitz) || !!(zugangInfo && zugangInfo.rolle === "betriebsrat") || !!(sitz && sitz.zugangRolle === "betriebsrat");
  const istDemo = !!(sitz && sitz.demo === true) || !!(zugangInfo && zugangInfo.demo === true);
  const zugangOhnePerson = !!zugangInfo && (zugangInfo.person === null || zugangInfo.person === undefined || zugangInfo.person === "");
  const kannMailBestaetigung = !!m && sitz.rolle !== "betreiber" && !istDemo && !ohnePersonenbezug(sitz) && !zugangOhnePerson;
  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;
  const oeffnen = (was) => setBlatt(was);
  /* Sprungziel innerhalb eines Reiters (Tag im Plan, Stundenkonto); der Zielreiter verbraucht es beim Öffnen. */
  const [ziel, setZiel] = useState(null);
  const zeige = (z) => { setZiel(z); setTab(z.tab); };
  /* „Einschalten“ nur anbieten, wenn der Server Mitteilungen auf dem Gerät eingerichtet hat (Schlüssel vorhanden). */
  const [pushBereit, setPushBereit] = useState(null);
  useEffect(() => {
    if (blatt !== "melden" || !SP.pushMoeglich()) return undefined;
    let aktiv = true;
    SP.zustellwerte().then((w) => { if (aktiv) setPushBereit(!!(w && w.vapid) && !(w && w.pushAnmeldung === false)); });
    return () => { aktiv = false; };
  }, [blatt]);
  /* AB-2 (W9): Nach dem Reiterwechsel steht der Fokus am Anfang des neuen Inhalts, nicht unten auf dem Reiter. */
  const inhalt = useRef(null);
  const wechsle = (id) => { setTab(id); if (inhalt.current) inhalt.current.focus({ preventScroll: true }); };
  // Der Antrag wird hier als Blatt gezeigt, nicht als Ansichtswechsel
  const akt = { ...aktRoh, oeffneAntrag: (d) => setAntrag({ art: "urlaub",
    von: d || heute(), bis: d || heute(), text: "" }) };

  return (
    <div className="m-schale">
      <a href="#m-inhalt" className="sprung">Zum Inhalt springen</a>
      <main id="m-inhalt" ref={inhalt} tabIndex={-1} style={{ padding: "20px 18px 10px" }}>
        {/* B-P2: Hinweise der Schale (Offlineleiste) über jedem Reiter, nicht nur in der Rechneransicht. */}
        {hinweise}
        <StempelHinweis />
        {tab === "heute" && <MHeute sitz={sitz} akt={akt} setTab={setTab} oeffnen={oeffnen} zeige={zeige} aufRechner={aufRechner} />}
        {tab === "plan" && <MPlan sitz={sitz} akt={akt} oeffnen={oeffnen} startTag={ziel && ziel.tag} startGenutzt={() => setZiel(null)} />}
        {tab === "anliegen" && <MAnliegen sitz={sitz} akt={akt} oeffnen={oeffnen} zumKonto={!!(ziel && ziel.konto)} kontoGezeigt={() => setZiel(null)} />}
        {tab === "mehr" && <MMehr sitz={sitz} akt={akt} oeffnen={oeffnen} aufRechner={aufRechner} />}
      </main>

      <nav className="m-tabs" aria-label="Bereiche">
        {M_TABS.map((t) => (
          <button key={t.id} onClick={() => wechsle(t.id)} className={tab === t.id ? "on" : ""}
            aria-current={tab === t.id ? "page" : undefined} aria-label={t.vor ? `${t.vor}${t.label}` : undefined}>
            <Icon n={t.icon} size={22} />{t.label}
            {t.id === "mehr" && ungelesen > 0 && <span className="m-zahl">{" "}{ungelesen}<span className="nurLeser"> ungelesen</span></span>}
          </button>))}
      </nav>

      {/* Blätter für die selteneren Ansichten */}
      <MBlatt offen={blatt === "post"} onClose={() => { akt.alleGelesen(); setBlatt(null); }} titel="Mitteilungen">
        {meineMitteilungen(m, p.id).length === 0
          ? <div style={{ fontSize: 14.5, color: C.dim, padding: "10px 0 24px" }}>
              Hier erscheinen Entscheidungen zu deinen Anträgen und Änderungen an deinen Diensten.</div>
          : angezeigte(meineMitteilungen(m, p.id), 30).map((n) => (
            <MKarte key={n.id} ton={n.art === "warn" ? "warn" : undefined}>
              <div className="m-post-titel" style={{ fontSize: 15.5, fontWeight: n.gelesen ? 500 : 650 }}>
                {!n.gelesen && <><span className={`m-ungelesen-punkt${n.art === "warn" ? " warn" : ""}`} aria-hidden="true" /><span className="nurLeser">Ungelesen: </span></>}
                <span>{n.titel}</span></div>
              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 5, lineHeight: 1.45 }}>{n.text}</div>
              <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 8, ...NUM }}>
                {/^\d{4}-\d{2}-\d{2}T/.test(n.zeit || "") ? `${zeitpunktText(n.zeit)} Uhr` : n.zeit}</div>
              <ZustellStatus id={n.id} />
              {(mitteilungsSprung(sitz, n) || {}).mobilTab && (
                <Btn size="sm" kind="quiet" aria-label={`Ansehen: ${n.titel}`} onClick={() => {
                  const tab = mitteilungsSprung(sitz, n).mobilTab;
                  akt.alleGelesen(); setBlatt(null); setTab(tab); }}>Ansehen</Btn>)}
            </MKarte>))}
      </MBlatt>

      <MBlatt offen={blatt === "module"} onClose={() => setBlatt(null)} schutz="markiert" titel={modulArbeitBeschriftung(sitz).titel}><ModulArbeitsplatz sitz={sitz} akt={akt} ohneTitel /></MBlatt>

      <MBlatt offen={blatt === "checkliste"} onClose={() => setBlatt(null)} titel="Checkliste">
        {(() => {
          const t = personTag(m, p, heute());
          const st = t && t.dienstId ? checkStand(m, p.id, heute(), t.dienstId) : null;
          if (!st) return (
            <div style={{ fontSize: 14.5, color: C.dim, padding: "10px 0 24px", lineHeight: 1.6 }}>
              Für deinen heutigen Dienst ist keine Checkliste hinterlegt.</div>);
          const gruppen = {};
          for (const z of st.zeilen) (gruppen[z.zeitpunkt] = gruppen[z.zeitpunkt] || []).push(z);
          return (<>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 620 }}>
                  {st.fertig} von {st.gesamt} erledigt</div>
                <div style={{ fontSize: 13, color: st.vollstaendig ? C.ok : C.dim, marginTop: 3 }}>
                  {st.vollstaendig ? "Alle Pflichtpunkte erledigt"
                    : `noch ${st.pflichtGesamt - st.pflichtFertig} Pflichtpunkte offen`}</div>
              </div>
              <div style={{ width: 54, height: 54, borderRadius: "var(--v4-r-pille)", flexShrink: 0,
                display: "flex", alignItems: "center", justifyContent: "center",
                background: st.vollstaendig ? C.okLight : C.flaecheStill,
                color: st.vollstaendig ? C.ok : C.dim, fontSize: 16, fontWeight: 700, ...NUM }}>
                {st.anteil}%</div>
            </div>

            {Object.entries(CHECK_ZEITPUNKTE).map(([id, zp]) => {
              const liste = gruppen[id];
              if (!liste || !liste.length) return null;
              return (
                <div key={id} style={{ marginBottom: 22 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
                    textTransform: "uppercase", color: C.dim, marginBottom: 10 }}>{zp.label}</div>
                  {liste.map((z) => (
                    <button key={z.id} disabled={z.erledigt}
                      onClick={() => akt.hakeAb(p.id, heute(), t.dienstId, z.id, "")}
                      style={{ display: "flex", alignItems: "flex-start", gap: 14, width: "100%",
                        padding: "16px 18px", marginBottom: 8, borderRadius: "var(--v4-r-mittel)", minHeight: 56,
                        border: `1px solid ${z.erledigt ? C.okLight : C.line}`,
                        background: z.erledigt ? C.okLight : C.flaeche, textAlign: "left",
                        fontFamily: "inherit", color: C.text,
                        cursor: z.erledigt ? "default" : "pointer" }}>
                      <span style={{ width: 26, height: 26, borderRadius: "var(--v4-r-pille)", flexShrink: 0,
                        marginTop: 1, display: "flex", alignItems: "center", justifyContent: "center",
                        border: `1.5px solid ${z.erledigt ? C.ok : C.lineStark}`,
                        background: z.erledigt ? C.ok : "transparent", color: C.aufAkzent,
                        fontSize: 14 }}>{z.erledigt ? <Icon n="haken" size={14} strokeWidth={2.4} /> : ""}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 15.5,
                          fontWeight: z.erledigt ? 500 : 600,
                          opacity: z.erledigt ? .65 : 1 }}>{z.text}</span>
                        {z.uhrzeit && !z.erledigt && (
                          <span style={{ display: "block", fontSize: 13, color: C.dim,
                            marginTop: 3 }}>fällig um {z.uhrzeit}</span>)}
                        {z.erledigt && (
                          <span style={{ display: "block", fontSize: 12.5, color: C.dim,
                            marginTop: 4 }}>
                            {new Date(z.zeit).toLocaleTimeString("de-DE",
                              { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })} Uhr
                            {z.nachtraeglich ? " · nachgetragen" : ""}</span>)}
                        {!z.pflicht && !z.erledigt && (
                          <span style={{ display: "block", fontSize: 12.5, color: C.dimmer,
                            marginTop: 3 }}>freiwillig</span>)}
                      </span>
                    </button>))}
                </div>);
            })}

            <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, paddingBottom: 20 }}>
              Ein Haken lässt sich nicht zurücknehmen. Wenn du dich vertan hast,
              melde es der Schichtverantwortung — eine nachträglich änderbare
              Dokumentation wäre als Nachweis wertlos.
            </div>
          </>);
        })()}
      </MBlatt>

      {/* ------------------------ Selbstplanung ---------------------- */}
      <MBlatt offen={blatt === "selbstplan"} onClose={() => setBlatt(null)} titel="Selbstplanung">
        {(() => {
          const r = laufendeRunde(m);
          if (!r) return (
            <div style={{ fontSize: 14.5, color: C.dim, padding: "10px 0 24px", lineHeight: 1.6 }}>
              Gerade läuft keine Runde. Wenn die Planung eine öffnet, bekommst du
              eine Mitteilung und kannst dir deine Dienste selbst aussuchen.
            </div>);
          const st = selbstplanStand(m, r, p.id);
          const [j, mo] = r.monat.split("-").map(Number);
          const tage = dim_(j, mo - 1);
          return (<>
            <MKarte style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 640 }}>
                {MON[mo - 1]} {j}</div>
              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 5, lineHeight: 1.5 }}>
                Bis {fKurz(r.schliesst)} kannst du dir deine Dienste aussuchen.
                Was du einträgst, bekommst du auch.
              </div>
              <div style={{ display: "flex", gap: 18, marginTop: 14, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontSize: 22, fontWeight: 300, ...NUM }}>{st.eingetragen}</div>
                  <div style={{ fontSize: 12, color: C.dim }}>Dienste gewählt</div>
                </div>
                <div>
                  <div style={{ fontSize: 22, fontWeight: 300, ...NUM,
                    color: st.fertig ? C.ok : C.text }}>{n1(st.stunden)} h</div>
                  <div style={{ fontSize: 12, color: C.dim }}>von {n1(st.soll)} h</div>
                </div>
                {!st.fertig && (
                  <div>
                    <div style={{ fontSize: 22, fontWeight: 300, ...NUM,
                      color: C.warn }}>{st.etwaNochDienste}</div>
                    <div style={{ fontSize: 12, color: C.dim }}>fehlen etwa</div>
                  </div>)}
              </div>
              {st.fertig && (
                <div style={{ marginTop: 12, fontSize: 13.5, color: C.ok, fontWeight: 550 }}>
                  Dein Stundenziel ist erreicht.</div>)}
            </MKarte>

            {st.eintraege.length > 0 && (<>
              <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
                textTransform: "uppercase", color: C.dim, margin: "20px 0 11px" }}>
                Deine Wahl</div>
              {st.eintraege.map((e) => {
                const da = m.dienstarten.find((x) => x.id === e.dienstId);
                return (
                  <MKarte key={e.datum} style={{ marginBottom: 9 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 600 }}>{fLang(e.datum)}</div>
                        <div style={{ fontSize: 13.5, color: C.dim, marginTop: 3 }}>
                          {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)}` : e.dienstId}</div>
                      </div>
                      <button onClick={() => akt.selbstAustragen(e.datum)}
                        style={{ padding: "9px 14px", borderRadius: "var(--v4-r-mittel)", minHeight: 44,
                          border: `1px solid ${C.line}`, background: "transparent",
                          color: C.dim, fontFamily: "inherit", fontSize: 13.5,
                          fontWeight: 600, cursor: "pointer" }}>Weg</button>
                    </div>
                  </MKarte>);
              })}
            </>)}

            <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
              textTransform: "uppercase", color: C.dim, margin: "24px 0 11px" }}>
              Freie Dienste</div>
            {Array.from({ length: tage }, (_, i) => `${r.monat}-${pad(i + 1)}`)
              .map((d) => {
                const moeglich = m.dienstarten.filter((da) => !da.posten)
                  .map((da) => ({ da, pruef: darfSelbstEintragen(m, r, p.id, d, da.id) }))
                  .filter((x) => x.pruef.darf);
                if (!moeglich.length) return null;
                return (
                  <MKarte key={d} style={{ marginBottom: 9 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 600, marginBottom: 9 }}>
                      {fLang(d)}</div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {moeglich.map(({ da, pruef }) => (
                        <button key={da.id} onClick={() => akt.selbstEintragen(d, da.id)}
                          style={{ flex: "1 1 auto", minWidth: 100, minHeight: 48,
                            padding: "11px 14px", borderRadius: "var(--v4-r-mittel)", cursor: "pointer",
                            border: `1px solid ${da.farbe}`, background: `${da.farbe}12`,
                            color: C.text, fontFamily: "inherit", textAlign: "left" }}>
                          <span style={{ display: "block", fontSize: 14, fontWeight: 600 }}>
                            {da.name}</span>
                          <span style={{ display: "block", fontSize: 12, color: C.dim,
                            marginTop: 2 }}>{da.start}–{da.ende}{zweiterZeiten(da)}
                            {pruef.offen ? ` · ${pruef.offen} frei` : ""}</span>
                          {(pruef.hinweise || []).length > 0 && (
                            <span style={{ display: "flex", gap: 5, alignItems: "flex-start", fontSize: 12, color: C.warn,
                              marginTop: 5, lineHeight: 1.35 }}>
                              <Icon n="warnung" size={13} />{pruef.hinweise[0]}</span>)}
                        </button>))}
                    </div>
                  </MKarte>);
              })}
            <div style={{ fontSize: 12.5, color: C.dim, marginTop: 16, lineHeight: 1.55,
              paddingBottom: 20 }}>
              Ruhezeit, Qualifikationen und deine Abwesenheiten sind bereits geprüft. Spricht
              etwas dagegen, steht ein Hinweis am Dienst. Du kannst dich trotzdem eintragen;
              die Planung entscheidet.
            </div>
          </>);
        })()}
      </MBlatt>

      {/* --------------------------- Notruf -------------------------- */}
      <MBlatt offen={blatt === "notruf"} onClose={() => setBlatt(null)} titel="Hilfe anfordern">
        <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, marginBottom: 22 }}>
          {/* Bis der Server selbst zustellt, wird niemand aktiv benachrichtigt —
              der Text verspricht nur, was geschieht. */}
          Dein Hilferuf wird erfasst und ist für Schichtverantwortung, Planung und
          Leitung in CENTRIC sichtbar. Dienst und Einsatzort werden vermerkt.
        </div>
        {Object.entries(NOTRUF_ARTEN).map(([id, a]) => (
          <button key={id} onClick={() => { akt.notrufSenden(id, ""); setBlatt(null); }}
            style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 11,
              padding: "18px 20px", borderRadius: "var(--v4-r-mittel)", cursor: "pointer", minHeight: 64,
              border: `1px solid ${a.dringend ? C.danger : C.line}`,
              background: a.dringend ? C.dangerLight : "transparent",
              fontFamily: "inherit", color: C.text }}>
            <span style={{ display: "block", fontSize: 16, fontWeight: 640,
              color: a.dringend ? C.danger : C.text }}>{a.label}</span>
            <span style={{ display: "block", fontSize: 13.5, color: C.dim, marginTop: 4,
              lineHeight: 1.45 }}>{a.text}</span>
          </button>))}
        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 18, lineHeight: 1.55,
          paddingBottom: 20 }}>
          Bei Gefahr für Leib und Leben wähle zuerst 112. Diese Meldung ersetzt
          keinen Notruf bei Polizei oder Rettungsdienst.
        </div>
      </MBlatt>

      <MBlatt offen={blatt === "offene"} onClose={() => setBlatt(null)} titel="Offene Schichten">
        {(() => {
          const meine = meineOffenenSchichten(m, p.id);
          const beworben = (m.ausschreibungen || []).filter((a) => a.status === "offen"
            && (a.bewerbungen || []).some((b) => b.personId === p.id));
          if (!meine.length && !beworben.length)
            return (
              <div style={{ fontSize: 14.5, color: C.dim, padding: "10px 0 24px", lineHeight: 1.6 }}>
                Gerade ist nichts offen, das du übernehmen könntest. Sobald eine Schicht
                ausgeschrieben wird, die zu deinem Plan passt, erscheint sie hier.
              </div>);
          return (<>
            {beworben.length > 0 && (<>
              <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
                textTransform: "uppercase", color: C.dim, margin: "4px 0 12px" }}>Beworben</div>
              {beworben.map((a) => {
                const da = m.dienstarten.find((x) => x.id === a.dienstId);
                const anzahl = (a.bewerbungen || []).length;
                return (
                  <MKarte key={a.id} style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 16, fontWeight: 620 }}>
                      {fLang(a.datum)}</div>
                    <div style={{ fontSize: 14.5, color: C.dim, marginTop: 4 }}>
                      {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)}` : a.dienstId}</div>
                    <div style={{ fontSize: 13, color: C.dim, marginTop: 8 }}>
                      {meldungsStand(anzahl)}</div>
                    <button onClick={() => akt.ziehBewerbungZurueck(a.id)}
                      style={{ marginTop: 12, padding: "11px 18px", borderRadius: "var(--v4-r-mittel)",
                        border: `1px solid ${C.line}`, background: "transparent", color: C.dim,
                        fontFamily: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer",
                        minHeight: 48 }}>Zurückziehen</button>
                  </MKarte>);
              })}
            </>)}

            {meine.length > 0 && (<>
              <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
                textTransform: "uppercase", color: C.dim, margin: "22px 0 12px" }}>Frei</div>
              {meine.map((a) => {
                const da = m.dienstarten.find((x) => x.id === a.dienstId);
                const tage = between(heute(), a.datum);
                return (
                  <MKarte key={a.id} style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 16, fontWeight: 620 }}>{fLang(a.datum)}</div>
                    <div style={{ fontSize: 14.5, color: C.dim, marginTop: 4 }}>
                      {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)}` : a.dienstId}
                      {da ? ` · ${n1(dauer(da))} h` : ""}</div>
                    {a.hinweis && <div style={{ fontSize: 13.5, color: C.dim, marginTop: 8,
                      lineHeight: 1.5, fontStyle: "italic" }}>„{a.hinweis}"</div>}
                    {(() => { const h = darfSichBewerben(m, p.id, a).hinweise || [];
                      return h.length > 0 && (
                        <div style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: 13.5, color: C.warn,
                          marginTop: 8, lineHeight: 1.45 }}>
                          <Icon n="warnung" size={15} />
                          <span>{h[0]}{h.length > 1 ? ` (und ${h.length - 1} weitere)` : ""}. Du kannst dich trotzdem melden; die Planung entscheidet.</span>
                        </div>); })()}
                    <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 8 }}>
                      {tage <= 1 ? "morgen" : `in ${tage} Tagen`}
                      {(a.bewerbungen || []).length > 0
                        ? ` · ${(a.bewerbungen || []).length} haben sich schon gemeldet` : ""}</div>
                    <button onClick={() => akt.bewirbDich(a.id, "")}
                      style={{ marginTop: 14, width: "100%", padding: "14px", borderRadius: "var(--v4-r-mittel)",
                        border: "none", background: C.accent, color: C.aufAkzent, fontFamily: "inherit",
                        fontSize: 15.5, fontWeight: 600, cursor: "pointer", minHeight: 48 }}>
                      Ich übernehme das</button>
                  </MKarte>);
              })}
              <div style={{ fontSize: 12.5, color: C.dim, marginTop: 16, lineHeight: 1.55,
                paddingBottom: 20 }}>
                Ruhezeit, Qualifikationen und deine Abwesenheiten sind bereits geprüft. Spricht
                etwas dagegen, steht es dabei — melden kannst du dich trotzdem.
              </div>
            </>)}
          </>);
        })()}
      </MBlatt>

      <MBlatt offen={blatt === "melden" && (!istPruefzugang || kannMailBestaetigung)} onClose={() => setBlatt(null)} titel={istPruefzugang ? "E-Mail-Bestätigung" : "Benachrichtigungen"}>
        {!istPruefzugang && (<>
        <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, marginBottom: 20 }}>
          Wähle, worüber du unterrichtet werden willst. Im Postfach erscheint alles —
          hier geht es nur um E-Mail und Mitteilungen auf dem Gerät.
        </div>

        {/* Push zuerst: ohne Erlaubnis nützt jede Einstellung nichts */}
        <MKarte style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <span aria-hidden="true" style={{ color: C.accent, display: "flex" }}><Icon n="glocke" size={22} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15.5, fontWeight: 620 }}>Mitteilungen auf diesem Gerät</div>
              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 5, lineHeight: 1.5 }}>
                {!SP.pushMoeglich()
                  ? "Dieses Gerät unterstützt keine Mitteilungen im Browser. Auf dem iPhone oder iPad: Teilen → „Zum Home-Bildschirm“ wählen und CENTRIC von dort öffnen."
                  : SP.pushAktiv()
                    ? "Eingeschaltet. Du wirst bei kurzfristigen Änderungen unterrichtet."
                    : pushBereit === false
                      ? "Derzeit nicht verfügbar: nicht eingerichtet oder keine Verbindung. Frag bei Planung oder Leitung nach."
                      : SP.pushBlockiert()
                        ? "Mitteilungen sind in den Browser- oder App-Einstellungen blockiert. Erlaube sie dort, um sie hier einzuschalten."
                        : "Ausgeschaltet. Du erfährst von Änderungen erst beim nächsten Öffnen."}
              </div>
              {SP.pushMoeglich() && (SP.pushAktiv() || pushBereit) && (
                <button disabled={!SP.pushAktiv() && SP.pushBlockiert()} onClick={() => akt.pushUmschalten(!SP.pushAktiv())}
                  style={{ marginTop: 12, padding: "11px 18px", borderRadius: "var(--v4-r-mittel)", border: "none",
                    background: SP.pushAktiv() ? C.flaecheStill : C.accent,
                    color: SP.pushAktiv() ? C.text : C.aufAkzent, fontFamily: "inherit",
                    fontSize: 14.5, fontWeight: 600,
                    cursor: !SP.pushAktiv() && SP.pushBlockiert() ? "not-allowed" : "pointer",
                    opacity: !SP.pushAktiv() && SP.pushBlockiert() ? 0.55 : 1, minHeight: 48 }}>
                  {SP.pushAktiv() ? "Ausschalten" : "Einschalten"}</button>)}
            </div>
          </div>
        </MKarte>
        </>)}

        {/* E-Mail-Adresse */}
        <MKarte style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 15.5, fontWeight: 620, marginBottom: 8 }}>E-Mail-Adresse</div>
          <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 12, lineHeight: 1.5 }}>
            {istPruefzugang
              ? (p.email ? `Hinterlegte Adresse: ${p.email}` : "Es ist keine E-Mail-Adresse hinterlegt.")
              : (p.email ? "Entscheidungen zu deinen Anträgen gehen hierhin."
                : "Ohne Adresse bekommst du keine E-Mails. Das ist in Ordnung — im Postfach steht alles.")}
          </div>
          {!istPruefzugang && (
          <input key={`${p.id || ""}|${p.email || ""}`} type="email" aria-label="E-Mail-Adresse" defaultValue={p.email || ""} placeholder="name@betrieb.de"
            onBlur={(e) => { const w = e.target.value.trim();
              if (w && !w.includes("@")) { akt.melde("Das sieht nicht nach einer Adresse aus."); e.target.value = p.email || ""; return; }
              if ((p.email || "") !== w) akt.setzeAnmeldeadresse(w); }}
            style={{ width: "100%", padding: "13px 15px", fontSize: 16, borderRadius: "var(--v4-r-mittel)",
              border: `1px solid ${C.steuer}`, fontFamily: "inherit", boxSizing: "border-box",
              background: C.bg, color: C.text, minHeight: 48 }} />
          )}
          {kannMailBestaetigung && <MailBestaetigung email={p.email || ""} />}
        </MKarte>

        {!istPruefzugang && (<>
        {/* Je Art getrennt */}
        <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",
          textTransform: "uppercase", color: C.dim, margin: "22px 0 12px" }}>Wobei</div>
        {Object.entries(ZUSTELLARTEN).map(([id, a]) => {
          const w = zustellwege(p, id, SP.pushAktiv());
          return (
            <MKarte key={id} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{a.titel}</div>
              <div style={{ fontSize: 13, color: C.dim, marginTop: 4, lineHeight: 1.45 }}>{a.text}</div>
              <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
                {[["mail", "E-Mail", w.mail], ["push", "Gerät", w.push]].map(([weg, label, an]) => (
                  <button key={weg} aria-pressed={!!an} onClick={() => akt.setzeZustellung(p.id, id, weg, !an)}
                    style={{ flex: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
                      padding: "10px 12px", borderRadius: "var(--v4-r-mittel)", minHeight: 44,
                      border: `1px solid ${an ? C.accent : C.line}`, cursor: "pointer",
                      background: an ? C.accentLight : "transparent", color: an ? C.accent : C.dim,
                      fontFamily: "inherit", fontSize: 13.5, fontWeight: 600 }}>
                    {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{label}</button>))}
              </div>
            </MKarte>);
        })}
        </>)}
      </MBlatt>

      <MBlatt offen={blatt === "kalender" && kalenderAboErlaubt(sitz)} onClose={() => setBlatt(null)} titel="Kalender abonnieren">
        <KalenderAbo p={p} akt={akt} melde={akt.melde} />
      </MBlatt>

      <MBlatt offen={blatt === "daten" && meineDatenErlaubt(sitz)} onClose={() => setBlatt(null)} titel="Meine Daten">
        <MeineDaten p={p} melde={akt.melde} lokal={akt.auskunftErzeugen} />
      </MBlatt>

      <MBlatt offen={blatt === "nachweise"} onClose={() => setBlatt(null)} titel="Meine Nachweise">
        {p.qualifikationen.map((q) => {
          const s = nachweisStand(m, p, q);
          if (!s.qual) return null;
          const tone = s.stand === "abgelaufen" ? "danger" : s.stand === "laeuft_ab" || s.stand === "fehlt" ? "warn" : "ok";
          return (
            <MKarte key={q} ton={tone === "ok" ? undefined : tone}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 600 }}>{s.qual.name}</div>
                  <div style={{ fontSize: 13, color: C.dim, marginTop: 4 }}>
                    {s.stand === "abgelaufen" ? `abgelaufen am ${fDatum(s.ablauf)}`
                      : s.stand === "laeuft_ab" ? `läuft in ${s.tage} Tagen ab`
                      : s.stand === "fehlt" ? (s.nurStatus ? "noch nicht bestätigt" : "nicht hinterlegt")
                      : s.nurStatus ? "liegt vor"
                      : s.unbefristet ? "unbefristet gültig" : `gültig bis ${fDatum(s.ablauf)}`}</div>
                </div>
                <Pill size="sm" tone={tone}>{s.stand === "gueltig" ? "gültig" : s.stand === "laeuft_ab" ? "bald" : s.stand === "fehlt" ? "fehlt" : "abgelaufen"}</Pill>
              </div>
              {s.stand === "abgelaufen" && (
                <div style={{ fontSize: 12.5, color: C.danger, marginTop: 10, lineHeight: 1.45 }}>
                  Bitte einen neuen Nachweis bei der Planung einreichen. Bis dahin zählt diese Qualifikation
                  nicht für die Besetzung.</div>)}
            </MKarte>);
        })}
      </MBlatt>

      <MBlatt offen={blatt === "aushang"} onClose={() => setBlatt(null)} titel="Schwarzes Brett">
        {(m.aushang || []).length === 0
          ? <div style={{ fontSize: 14.5, color: C.dim, padding: "10px 0 24px" }}>Nichts angeschlagen.</div>
          : (m.aushang || []).map((x) => (
            <MKarte key={x.id} ton={x.wichtig ? "danger" : undefined}>
              {x.wichtig && <Pill size="sm" tone="danger" style={{ marginBottom: 8 }}>wichtig</Pill>}
              <div style={{ fontSize: 16.5, fontWeight: 650 }}>{x.titel}</div>
              <div style={{ fontSize: 14, color: C.dim, marginTop: 7, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>
                {x.text}</div>
              <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 10, ...NUM }}>{[x.von, x.zeit].filter(Boolean).join(" · ")}</div>
            </MKarte>))}
      </MBlatt>

      <MBlatt offen={blatt === "zeiten"} onClose={() => { setBlatt(null); setKorrektur(null); }} schutz="markiert" titel="Zeiten bestätigen">
        {korrektur ? (
          <div className="th-zeitform" data-ungespeichert>
            <div className="th-frage">{fLang(korrektur.datum)}</div>
            <Field label="Beginn"><Inp type="time" value={korrektur.start}
              onChange={(e) => setKorrektur({ ...korrektur, start: e.target.value })} /></Field>
            <Field label="Ende"><Inp type="time" value={korrektur.ende}
              onChange={(e) => setKorrektur({ ...korrektur, ende: e.target.value })} /></Field>
            <ZweitesPaar wert={korrektur} setWert={setKorrektur} />
            <Field label="Grund" hint="Zum Beispiel verlängerte Übergabe oder Einsatz über die Schicht hinaus.">
              <Inp value={korrektur.grund} onChange={(e) => setKorrektur({ ...korrektur, grund: e.target.value })} /></Field>
            {korrektur.fehler && <Fehlerband>{korrektur.fehler}</Fehlerband>}
            <Btn kind="primary" className="th-aktion" disabled={!!korrektur.sendet} onClick={() => blattAbsenden(korrektur,
              (w) => akt.bestaetigeZeit(p.id, w.datum, w.start, w.ende, w.grund, zweiterWert(w)), setKorrektur)}>Bestätigen</Btn>
            <Btn kind="quiet" className="th-aktion" onClick={() => setKorrektur(null)}>Zurück</Btn>
          </div>
        ) : (<>
        <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 16, lineHeight: 1.5 }}>
          Solange die tatsächliche Zeit nicht bestätigt ist, bleibt dein Stundenkonto eine Hochrechnung.
        </div>
        {offeneErfassung(m, p, addDays(heute(), -1)).map((d) => {
          const t = personTag(m, p, d);
          const da = m.dienstarten.find((x) => x.id === t.dienstId);
          if (!da) return null;
          return (
            <MKarte key={d}>
              <div style={{ fontSize: 15.5, fontWeight: 600, ...NUM }}>{fLang(d)}</div>
              <div style={{ fontSize: 13.5, color: C.dim, marginTop: 4, ...NUM }}>
                geplant {da.start}–{da.ende}{zweiterZeiten(da)} · {dauerText(da)}</div>
              <Btn kind="ok" style={{ width: "100%", height: 46, marginTop: 13, borderRadius: "var(--v4-r-gross)" }}
                onClick={() => akt.bestaetigeZeit(p.id, d, null, null, "")}>Wie geplant</Btn>
              <Btn className="th-aktion th-abweichend" onClick={() => setKorrektur(abweichendVorgabe(d, da))}>Abweichend</Btn>
            </MKarte>);
        })}
        </>)}
      </MBlatt>

      <MBlatt offen={blatt === "wuensche"} onClose={() => setBlatt(null)} titel="Wunschdienste">
        <MWuensche sitz={sitz} akt={akt} />
      </MBlatt>

      <MBlatt offen={!!antrag} onClose={() => { setAntrag(null); setAntragFehler(""); }} titel="Frei beantragen" schutz>
        {antrag && (
          <div style={{ display: "grid", gap: 14 }}>
            <Field label="Art">
              <Sel value={antrag.art} onChange={(e) => setAntrag({ ...antrag, art: e.target.value })}>
                {ABW.filter((a) => a.id !== "krank" && a.id !== "ausgleich" && a.selbst !== false)
                  .map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Sel></Field>
            <Field label="Von"><Inp type="date" value={antrag.von} aria-describedby={antragFehler ? "antrag-fehler" : undefined}
              onChange={(e) => { setAntragFehler(""); setAntrag({ ...antrag, von: e.target.value }); }} /></Field>
            <Field label="Bis" hint={beschaeftigungHinweis(p, antrag.von, antrag.bis)}><Inp type="date" value={antrag.bis} aria-invalid={antragFehler ? "true" : undefined} aria-describedby={antragFehler ? "antrag-fehler" : undefined}
              onChange={(e) => { setAntragFehler(""); setAntrag({ ...antrag, bis: e.target.value }); }} /></Field>
            <Field label="Anmerkung"><Inp value={antrag.text}
              onChange={(e) => setAntrag({ ...antrag, text: e.target.value })} /></Field>
            <Antragsvorschau m={m} person={p} antrag={antrag} />
            {/* Ende vor Beginn und Überschneidungen wie in der Rechneransicht: Fehlertext im Blatt, das Blatt bleibt offen. */}
            {antragFehler && <Fehlerband id="antrag-fehler">{antragFehler}</Fehlerband>}
            {antrag.fehler && <Fehlerband>{antrag.fehler}</Fehlerband>}
            <Btn kind="primary" disabled={!!antrag.sendet} style={{ height: 52, borderRadius: "var(--v4-r-gross)", fontSize: 15.5 }}
              onClick={() => { const fe = urlaubAntragFehler(m, p.id, antrag); if (fe) { setAntragFehler(fe); return; }
                blattAbsenden(antrag, (w) => akt.stelleAntrag({ typ: "abwesenheit", art: w.art,
                  von: w.von, bis: w.bis, text: w.text }), setAntrag); }}>
              Antrag stellen</Btn>
          </div>)}
      </MBlatt>

      {dialoge}
    </div>);
}

/** Wunschraster in kompakter Form fürs Telefon. */
export function MWuensche({ sitz, akt }) {
  const m = sitz.mandant, ich = sitz.person;
  const [ym, setYm] = useState(heute().slice(0, 7));
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const erster = dow(`${ym}-01`);
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const zellen = [];
  for (let i = 0; i < erster; i++) zellen.push(null);
  for (let i = 1; i <= n; i++) zellen.push(`${ym}-${pad(i)}`);
  const shift = (k) => { const d = new Date(y, mo - 1 + k, 1); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };

  return (<>
    <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 16, lineHeight: 1.5 }}>
      Tippen wechselt zwischen „würde gern“, „lieber nicht“ und leer. Kein Antrag — nur ein Hinweis
      an die Planung.
    </div>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
      <Btn size="sm" onClick={() => shift(-1)} aria-label="Zurück"><Icon n="chevron-links" size={16} /></Btn>
      <span style={{ fontSize: 16, fontWeight: 600 }}>{MON[mo - 1]} {y}</span>
      <Btn size="sm" onClick={() => shift(1)} aria-label="Weiter"><Icon n="chevron-rechts" size={16} /></Btn>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, marginBottom: 6 }}>
      {DOW.map((d, i) => <div key={d} style={{ textAlign: "center", fontSize: 11, fontWeight: 600,
        color: i >= 5 ? C.dimmer : C.dim }}>{d.slice(0, 2)}</div>)}
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, marginBottom: 20 }}>
      {zellen.map((d, i) => {
        if (!d) return <div key={i} />;
        const w = wunschAm(m, ich.id, d);
        const t = personTag(m, ich, d);
        const da = t.dienstId && map[t.dienstId];
        const vergangen = d < heute();
        return (
          <div key={d}
            {...(vergangen ? {} : klickbar(() => akt.setzeWunsch(ich.id, d),
              `${w || !da ? "" : kachelSicht(d, da.kurz)}${fLang(d)}${w ? `, ${w.art === "moechte" ? "möchte arbeiten" : "lieber nicht"}` : ""}`))}
            style={{ aspectRatio: "1", borderRadius: "var(--v4-r-mittel)", display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center", gap: 1,
              background: w ? (w.art === "moechte" ? C.okLight : C.warnLight)
                : vergangen ? "transparent" : C.bg }}>
            <span style={{ fontSize: 12, color: vergangen ? C.aus : C.dim, ...NUM }}>{Number(d.slice(8))}</span>{" "}
            {w ? <span style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", color: w.art === "moechte" ? C.ok : C.warn }}>
              {w.art === "moechte" ? <><Icon n="haken" size={13} strokeWidth={2.4} /><span className="nurLeser">möchte arbeiten</span></> : <><Icon n="x" size={13} strokeWidth={2.4} /><span className="nurLeser">lieber nicht</span></>}</span>
              : da && <span style={{ fontSize: 11, color: lesbar(da.farbe, 5.5), fontWeight: 700, ...NUM }}>{da.kurz}</span>}
          </div>);
      })}
    </div>
  </>);
}
