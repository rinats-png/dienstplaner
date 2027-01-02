/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect, useRef } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { Card, CardHead, Lab, Schalter, Btn, Inp, Sel, Seg, H1, Pill } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { fLang, fKurz, heute } from "../lib/datum.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";

const berlinTag = (iso) => {
  const s = String(iso || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s.slice(0, 10) : betriebstag(d);
};
import { Icon } from "../gestalt/icons.jsx";
import { darfSicherungenSehen } from "../sicherungen-ui.js";
import { SicherungenVerwalten } from "./sicherungenverwalten.jsx";
import { darf, nurPruefzugang } from "../lib/berechtigung.js";
import { ROLLEN } from "../lib/rollen.js";
import { ZUSTELLARTEN, zustellwege } from "../lib/zustellung.js";
import { kommendeWeckzeiten } from "../lib/verfuegbarkeit.js";
import { tourKapitel, tourStand, ohnePersonenbezug } from "../lib/tour.js";

/* W197 (B4): Zugang ohne Personenbezug — nichts, was sich der Schalter merken könnte. */
export const TOUR_OHNE_PERSON_TEXT = "Dein Zugang ist keiner Person zugeordnet. Die Tour startet deshalb nicht von selbst; "
  + "mit „Starten“ läuft sie jederzeit für diese Sitzung.";
import { BEREICHE, ansichtErlaubt } from "../app/navigation.js";
import { useTour } from "./tourleiste.jsx";
import { InterneVorgaben } from "./vorgaben.jsx";
import { RuhezeitAbs2Karte } from "../app/ruhezeit-abs2.jsx";
import { MailBestaetigung } from "./mailbestaetigung.jsx";
import { KiSteuerung } from "./ki-steuerung.jsx";
import { EntwurfsmodellSteuerung } from "./entwurfsmodell-steuerung.jsx";
import { EinsatzAuswertungAktivierung } from "../komponenten/einsatz-auswertung-aktivierung.jsx";
import { Governance } from "./intelligence/Governance.jsx";
import { PlanerSteuerung } from "./planer-steuerung.jsx";
import { AutomatikEinstellungen } from "./automatisierung/AutomatikEinstellungen.jsx";
import { UebersichtStil } from "../komponenten/uebersichten.jsx";
import { KalenderUmstellung } from "../komponenten/kalender-umstellung.jsx";
import { KundenKonditionenKarte } from "../komponenten/kundenkonditionen-karte.jsx";
import { TarifwechselKarte } from "../komponenten/tarifwechsel-karte.jsx";
import { personAktivAm, planerEingabenFuerTarif } from "../../server/lib/planer-zaehlung.mjs";
import { preisversion, preisversionImMonat, tarifImMonat, tarifVon, PREISVERSION_1219 } from "../../server/lib/preise.mjs";
import { ZahlungsstatusKarte } from "../komponenten/zahlungsstatus-karte.jsx";
import { Preiswiedervorlage } from "../komponenten/Preiswiedervorlage.jsx";
import { VertragsunterlagenKarte, SelbstbuchungKarte } from "./lohnfreigabe-freigaben.jsx";
import { v4GlasGemerkt, v4GlasMerken, v4GlasAufloesen, v4GlasAnwenden } from "../v4/thema.js";
import { sitzungsendeKontoweg } from "../app/sitzungsende.js";
import { arbeitsbereichWechselnMitHinweis } from "../app/abmelden.js";


/* ==========================================================================
   EINSTELLUNGEN
   Was jede Rolle für sich ändern darf. Bewusst getrennt von der Verwaltung:
   Hier stehen persönliche Vorlieben, dort betriebliche Festlegungen.
   ========================================================================== */
export function Einstellungen({ sitz, akt, gehZu }) {
  /* Der Betreiber hat keinen Mandanten und keine Person im Betrieb —
     für ihn bleibt nur, was ohne beides auskommt. */
  const p = sitz.person || { id: "betreiber", rolle: "betreiber", vorname: "", nachname: "" };
  const m = sitz.mandant;
  const rolleId = sitz.rolle === "betreiber" ? "betreiber" : (p.rolle || "mitarbeiter");
  const tour = useTour(true);
  const st = tourStand(p, rolleId, tour);
  const t = (tour || {})[rolleId] || (tour || {}).mitarbeiter;
  const [gespeichert, setGespeichert] = useState(null);
  const istBetreiber = !sitz.person || sitz.rolle === "betreiber";
  const [betreiberGlas, setBetreiberGlas] = useState(() => v4GlasAufloesen(v4GlasGemerkt()));
  const glasWert = istBetreiber ? betreiberGlas : v4GlasAufloesen(p.glasIntensitaet || v4GlasGemerkt());
  const [mail, setMail] = useState(p.email || "");
  useEffect(() => { setMail(p.email || ""); }, [p.id, p.email]);
  const meldeTimerRef = useRef(null);
  useEffect(() => () => { if (meldeTimerRef.current) clearTimeout(meldeTimerRef.current); }, []);
  const melde = (was) => {
    setGespeichert(was);
    if (meldeTimerRef.current) clearTimeout(meldeTimerRef.current);
    meldeTimerRef.current = setTimeout(() => { meldeTimerRef.current = null; setGespeichert(null); }, 2200);
  };
  /* Sicherungen (WP-25): Was die Rolle darf, sagt der Server über den
     Zugang (rolle aus dem Zugangscode), nicht die Rolle der Person im Plan. */
  const zugangInfo = SP.zugangsdaten() || null;
  const serverRolle = zugangInfo ? zugangInfo.rolle || null : null;
  const istDemo = !!(sitz && sitz.demo === true) || !!(zugangInfo && zugangInfo.demo === true);
  /* Analog Backend betriebsratSchreiben (server/lib/rechte.mjs): Prüfzugang schreibt nur BETRIEBSRAT_EIGENE_FELDER + kiPauseDurchBetriebsrat. */
  const istBetriebsrat = nurPruefzugang(sitz) || serverRolle === "betriebsrat";
  /* § 15: E-Mail-Bestätigung (/zustellung/mailbestaetigung*) gilt serverseitig für alle nicht-demo, personengebundenen
     Bestandskonten — einschließlich persönlicher Betriebsratszugänge, auch wenn deren Schreib-UI ausgeblendet bleibt. */
  const zugangOhnePerson = !!zugangInfo && (zugangInfo.person === null || zugangInfo.person === undefined || zugangInfo.person === "");
  const kannMailBestaetigung = !!sitz.mandant && !istBetreiber && !istDemo && !ohnePersonenbezug(sitz) && !zugangOhnePerson;
  const [sicherungsRunde, setSicherungsRunde] = useState(0);
  const [sichert, setSichert] = useState(false);
  const [wsStand, setWsStand] = useState(null);
  const wsMandantId = sitz.mandant && sitz.mandant.id ? sitz.mandant.id : null;
  useEffect(() => {
    if (!wsMandantId || serverRolle !== "leitung" || !SP.angemeldet() || istDemo) { setWsStand(null); return; }
    let aktiv = true;
    SP.kundenWachstumsschutzLesen()
      .then((res) => {
        if (!aktiv) return;
        const eintrag = res && Array.isArray(res.eintraege)
          ? res.eintraege.find((e) => e && e.mandantId === wsMandantId) || res.eintraege[0] || null
          : null;
        setWsStand(eintrag);
      })
      .catch(() => { if (aktiv) setWsStand(null); });
    return () => { aktiv = false; };
  }, [wsMandantId, serverRolle, istDemo]);
  const [laeuftAktion, setLaeuftAktion] = useState(false);
  const aktionAusfuehren = async (fn, fehlerText) => {
    if (laeuftAktion) return;
    setLaeuftAktion(true);
    try { await fn(); } catch { melde(fehlerText); } finally { setLaeuftAktion(false); }
  };
  /* Eine schlichte Rückmeldung am oberen Rand — die Anwendung hat dafür
     keinen eigenen Baustein, und für zwei Zeilen lohnt keiner. */
  const Hinweis = ({ children }) => <div role="status" aria-live="polite" className="toast">{children}</div>;

  /* Die Beschriftung steht links, das Bedienelement rechts — für das Auge
     eindeutig, für eine Vorlesesoftware zunächst nicht: Sie liest den Titel
     als Fließtext und danach ein namenloses Feld. Die Verbindung entsteht
     erst durch die Auszeichnung als Gruppe mit benanntem Titel. */
  const Zeile = ({ titel, text, children }) => {
    const kennung = `einst-${String(titel).replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}`;
    return (
      /* Designreferenz 39: jede Einstellung als getönte Kachel (uv-einst-zeile, uebersichten-stil.js). */
      <div className="uv-einst-zeile">
        <div style={{ flex: "1 1 140px", minWidth: 0 }}>
          <div id={kennung} className="titel">{titel}</div>
          {text && <div className="text">{text}</div>}
        </div>
        <div role="group" aria-labelledby={kennung} style={{ flexShrink: 1, minWidth: 0, maxWidth: "100%" }}>{children}</div>
      </div>);
  };


  return (
    <div>
      <H1 rubrik="Verwaltung"
        sub="Was du für dich einstellen kannst. Betriebliche Festlegungen wie Arbeitszeitregeln stehen unter Betrieb.">
        Einstellungen</H1>

      {gespeichert && <Hinweis>{gespeichert}</Hinweis>}

      {/* Designreferenz 39: drei Spalten — Darstellung | Benachrichtigungen | CENTRIC Intelligence. */}
      <UebersichtStil />
      <div className="uv-spalten3">
      <div>
      {/* ------------------------- Darstellung ------------------------- */}
      <Card>
        <CardHead>Darstellung</CardHead>
        <Zeile titel="Dichte"
          text="Kompakt zeigt mehr auf einmal, komfortabel ist ruhiger zu lesen.">
          <Seg value={p.dichte || "komfortabel"}
            onChange={(v) => { akt.setzeMeineEinstellung("dichte", v); melde("Dichte geändert."); }}
            options={[{ id: "komfortabel", label: "Komfortabel" }, { id: "kompakt", label: "Kompakt" }]} />
        </Zeile>
        <Zeile titel="Farbstimmung"
          text={"Vorgabe ist die Einstellung des Geräts. Dunkel schont die Augen im Nachtdienst — wer will, legt Hell oder Dunkel fest."}>
          <Seg value={p.thema || "auto"}
            onChange={(v) => { akt.setzeMeineEinstellung("thema", v);
              melde(v === "dunkel" ? "Dunkle Ansicht." : v === "hell" ? "Helle Ansicht."
                : "Folgt dem Gerät."); }}
            options={[{ id: "hell", label: "Hell" }, { id: "dunkel", label: "Dunkel" },
              { id: "auto", label: "Wie das Gerät" }]} />
        </Zeile>
        <Zeile titel="Glasintensität"
          text="Legt fest, wie stark Glasflächen durchscheinen. Bei erhöhtem Kontrast oder reduzierter Transparenz bleiben Flächen deckend.">
          <Seg value={glasWert}
            onChange={(v) => {
              v4GlasMerken(v);
              v4GlasAnwenden(v);
              if (istBetreiber) setBetreiberGlas(v);
              else akt.setzeMeineEinstellung("glasIntensitaet", v);
              melde("Glasintensität geändert.");
            }}
            options={[{ id: "dezent", label: "Dezent" }, { id: "standard", label: "Standard" },
              { id: "intensiv", label: "Intensiv" }]} />
        </Zeile>
        <Zeile titel="Erhöhter Kontrast"
          text="Verstärkt Ränder und Schrift. Hilft bei hellem Umgebungslicht und schwacher Sicht.">
          <Schalter an={!!p.kontrastmodus} label="Erhöhter Kontrast"
            onChange={(v) => { akt.setzeMeineEinstellung("kontrastmodus", v);
              melde(v ? "Kontrast erhöht." : "Kontrast normal."); }} />
        </Zeile>
        <Zeile titel="Bewegung reduzieren"
          text="Schaltet Übergänge und Animationen ab.">
          <Schalter an={!!p.wenigerBewegung} label="Bewegung reduzieren"
            onChange={(v) => { akt.setzeMeineEinstellung("wenigerBewegung", v); melde("Übernommen."); }} />
        </Zeile>
        <Zeile titel="Startansicht"
          text="Womit die Anwendung nach dem Anmelden öffnet.">
          <Sel value={p.startansicht || "start"} aria-label="Startansicht"
            onChange={(e) => { akt.setzeMeineEinstellung("startansicht", e.target.value);
              melde("Startansicht geändert."); }}>
            {sitz.mandant && BEREICHE.map((b) => {
              const erlaubte = b.views.filter((v) => ansichtErlaubt(sitz, v[2]));
              if (!erlaubte.length) return null;
              return (
                <optgroup key={b.id} label={b.label}>
                  {erlaubte.map(([id, label]) => (
                    <option key={id} value={id}>{label}</option>))}
                </optgroup>);
            })}
          </Sel>
        </Zeile>
      </Card>

      {/* --------------------------- Zugang ---------------------------- */}
      <Card aria-busy={laeuftAktion ? "true" : undefined}>
        <CardHead>Zugang</CardHead>
        {!istBetriebsrat && (<>
        <Zeile titel="Anmeldeadresse"
          text="Unter dieser Adresse erreichen dich Mitteilungen. Eine Änderung wird dem Betreiber angezeigt.">
          <div style={{ display: "flex", gap: 9, alignItems: "center", flexWrap: "wrap", width: "100%", minWidth: 0 }}>
            <Inp type="email" value={mail} onChange={(e) => setMail(e.target.value)} id="ein-mail" aria-label="Anmeldeadresse"
              placeholder="name@betrieb.de" style={{ minWidth: 0, flex: "1 1 200px" }} />
            <Btn size="sm" disabled={laeuftAktion} onClick={() => aktionAusfuehren(async () => {
              const wert = mail.trim();
              if (wert && !wert.includes("@")) { melde("Das sieht nicht nach einer Adresse aus."); return; }
              if (wert === (p.email || "")) { melde("Keine Änderung."); return; }
              if ((await akt.setzeAnmeldeadresse(wert)) === true) melde("Adresse geändert.");
            }, "Adresse konnte nicht geändert werden.")}>Übernehmen</Btn>
          </div>
        </Zeile>
        {p.emailGeaendert && (
          <Zeile titel="Zuletzt geändert"
            text={`Am ${fLang(berlinTag(p.emailGeaendert))} — der Betreiber wurde unterrichtet.`}>
            <Pill size="sm" tone="accent">vermerkt</Pill>
          </Zeile>)}
        </>)}
        <Zeile titel="Rolle"
          text="Wird von der Organisationsleitung vergeben und lässt sich hier nicht ändern.">
          <Pill tone="accent">{ROLLEN.find((r) => r.id === p.rolle)?.label || sitz.rolle}</Pill>
        </Zeile>
        {istBetriebsrat && kannMailBestaetigung && (
          <div data-br-mailbestaetigung="" style={{ padding: "0 var(--pad-x) 16px" }}>
            {p.email && (
              <div style={{ fontSize: 13, color: C.dim, marginTop: 8, overflowWrap: "anywhere" }}>
                Hinterlegte Adresse: {p.email}
              </div>
            )}
            <MailBestaetigung email={p.email || ""} />
          </div>
        )}
      </Card>

      {/* ------------------------ Geführte Tour ------------------------
          Der Inhalt kommt nachgeladen. Bis er da ist, bleibt die Karte weg —
          eine Karte mit leeren Feldern sieht aus wie ein Fehler. */}
      {t && (<Card>
        <CardHead right={st.anteil > 0 ? <Lab>{st.anteil} % durch</Lab> : null}>
          Geführte Tour</CardHead>
        <Zeile titel={t.titel}
          text={`${t.einleitung} Dauer: ${t.dauer}, ${st.gesamt} Schritte.`}>
          <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
            {st.gesehen.length > 0 && !st.fertig && (
              <Btn size="sm" onClick={() => { akt.tourStarten(false); melde("Tour fortgesetzt."); }}>
                Fortsetzen</Btn>)}
            <Btn size="sm" kind="primary" onClick={() => { akt.tourStarten(true);
              melde("Tour beginnt von vorn."); }}>
              {st.gesehen.length ? "Von vorn" : "Starten"}</Btn>
          </div>
        </Zeile>
        {ohnePersonenbezug(sitz) ? <Zeile titel="Beim Anmelden anzeigen" text={TOUR_OHNE_PERSON_TEXT} /> : (
        <Zeile titel="Beim Anmelden anzeigen"
          text="Solange die Tour nicht abgeschlossen ist, startet sie beim Öffnen von selbst.">
          <Schalter an={!st.unterdrueckt} label="Tour beim Anmelden"
            onChange={(v) => { akt.setzeTourAnzeige(v);
              melde(v ? "Tour wird wieder angezeigt." : "Tour wird nicht mehr angezeigt."); }} />
        </Zeile>)}
        {st.fertig && (
          <Zeile titel="Abgeschlossen"
            text="Du hast die Tour vollständig durchlaufen. Sie lässt sich jederzeit erneut starten.">
            <Pill size="sm" tone="ok">fertig</Pill>
          </Zeile>)}

        {/* Kapitelweise einsteigen. Vierundvierzig Schritte am Stück macht
            niemand; ein Kapitel von sechs schon. */}
        <div style={{ padding: "16px var(--pad-x) 20px" }}>
          <Lab style={{ marginBottom: 9 }}>Kapitel</Lab>
          <div style={{ display: "grid", gap: 7 }}>
            {tourKapitel(tour, rolleId, st.gesehen).map((k) => (
              <div key={k.idx} style={{ display: "flex", gap: 12, alignItems: "center",
                padding: "9px 12px", borderRadius: "var(--r)", border: `1px solid ${C.lineSoft}`,
                flexWrap: "wrap" }}>
                <span style={{ fontSize: 13.5, flex: 1, minWidth: "min(160px, 100%)", display: "inline-flex", gap: 7,
                  alignItems: "center", color: k.fertig ? C.dim : C.text, overflowWrap: "anywhere" }}>
                  {k.fertig && <Icon n="haken" size={14} strokeWidth={2.3} />}{k.name}</span>
                <span style={{ fontSize: 12, color: C.dimmer, ...NUM }}>
                  {k.gesehen} von {k.anzahl}</span>
                <Btn size="sm" kind={k.fertig ? "plain" : "quiet"}
                  onClick={() => { akt.tourAbKapitel(k.von); melde(`„${k.name}" gestartet.`); }}>
                  {k.gesehen ? "Erneut" : "Starten"}</Btn>
              </div>))}
          </div>
        </div>
      </Card>)}

      {/* W80 F6: Leitung ohne eigene Kalenderkarte — Hinweis zu alten Kalender-Links im Betrieb (Zahl kommt nur für die Leitung; ohne Hinweis keine leere Karte). */}
      {sitz.mandant && sitz.person && sitz.person.imSchichtdienst === false && serverRolle === "leitung" && (
        <KalenderUmstellung titel="Kalender-Links" demo={istDemo} />)}

      {sitz.mandant && serverRolle === "leitung" && SP.angemeldet() && <VertragsunterlagenKarte />}
      {sitz.mandant && !istDemo && serverRolle === "leitung" && SP.angemeldet() && <Preiswiedervorlage key={JSON.stringify([sitz.mandant.id, sitz.person?.id])} />}
      {sitz.mandant && serverRolle === "leitung" && SP.angemeldet() && <SelbstbuchungKarte />}

      {/* ------------------- Kalender und Weckzeiten ------------------- */}
      {sitz.mandant && sitz.person && sitz.person.imSchichtdienst !== false && !istBetriebsrat && (
        <Card aria-busy={laeuftAktion ? "true" : undefined}>
          <CardHead>Kalender und Weckzeiten</CardHead>

          <Zeile titel="Dienstplan im eigenen Kalender"
            text={p.kalenderVerweis
              ? "Der Verweis ist eingerichtet. Er aktualisiert sich von selbst, wenn sich dein Plan ändert."
              : "Abonniere deinen Plan in Apple, Google oder Outlook. Er aktualisiert sich dann von selbst — du musst nichts abtippen."}>
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
              {p.kalenderVerweis && (
                <Btn size="sm" onClick={async () => {
                  try { await navigator.clipboard.writeText(p.kalenderVerweis); melde("Verweis kopiert."); }
                  catch { melde("Kopieren nicht möglich."); }
                }}>Verweis kopieren</Btn>)}
              <Btn size="sm" disabled={laeuftAktion} kind={p.kalenderVerweis ? undefined : "primary"}
                onClick={() => aktionAusfuehren(async () => {
                  if (await akt.kalenderEinrichten() !== false)
                    melde(p.kalenderVerweis ? "Neuer Verweis erzeugt." : "Kalender eingerichtet.");
                }, "Kalender konnte nicht eingerichtet werden.")}>
                {p.kalenderVerweis ? "Neu erzeugen" : "Einrichten"}</Btn>
            </div>
          </Zeile>
          {/* W80 F6: Umstellung alter Kalender-Links — nur wenn der Server sie meldet (Schalter, eigener Altlink). */}
          <KalenderUmstellung neuErzeugen={akt.kalenderEinrichten} melde={melde} demo={istDemo} />

          {p.kalenderVerweis && (<>
            <Zeile titel="Dein Verweis"
              text="Wer ihn hat, sieht deine Dienste. Nicht öffentlich teilen — bei Verdacht neu erzeugen.">
              <code style={{ fontSize: 11.5, padding: "7px 11px", borderRadius: "var(--v4-r-klein)",
                background: C.bg, border: `1px solid ${C.line}`, maxWidth: "min(300px, 100%)",
                display: "block", overflow: "hidden", textOverflow: "ellipsis",
                whiteSpace: "nowrap", ...NUM }}>{p.kalenderVerweis}</code>
            </Zeile>
            <Zeile titel="Abschalten"
              text="Der Verweis wird ungültig, abonnierte Kalender leeren sich.">
              <Btn size="sm" disabled={laeuftAktion} onClick={() => aktionAusfuehren(async () => {
                if (await akt.kalenderLoeschen() !== false) melde("Kalender abgeschaltet.");
              }, "Kalender konnte nicht entfernt werden.")}>Entfernen</Btn>
            </Zeile>
          </>)}

          <Zeile titel="Weckruf zur Schicht"
            text="CENTRIC kennt deinen Plan — der Weckruf richtet sich danach, ohne dass du etwas einträgst.">
            <Schalter an={!!(p.weckzeit || {}).aktiv} label="Weckruf"
              onChange={(v) => { akt.setzeWeckzeit({ aktiv: v });
                melde(v ? "Weckruf eingeschaltet." : "Weckruf aus."); }} />
          </Zeile>
          {(p.weckzeit || {}).aktiv && (<>
            <Zeile titel="Vorlauf zum Aufstehen"
              text="Wie lange du vom Wecken bis zum Losfahren brauchst.">
              <Sel value={(p.weckzeit || {}).vorlauf || 75} aria-label="Vorlauf zum Aufstehen"
                onChange={(e) => akt.setzeWeckzeit({ vorlauf: Number(e.target.value) })}>
                {[30, 45, 60, 75, 90, 120].map((v) => (
                  <option key={v} value={v}>{v} Minuten</option>))}</Sel>
            </Zeile>
            <Zeile titel="Anfahrt"
              text="Wird zum Vorlauf addiert.">
              <Sel value={(p.weckzeit || {}).anfahrt ?? 20} aria-label="Anfahrt"
                onChange={(e) => akt.setzeWeckzeit({ anfahrt: Number(e.target.value) })}>
                {[0, 10, 15, 20, 30, 45, 60].map((v) => (
                  <option key={v} value={v}>{v === 0 ? "keine" : `${v} Minuten`}</option>))}</Sel>
            </Zeile>
            {(() => {
              const k = kommendeWeckzeiten(m, p.id, 7);
              return (
                <Zeile titel="Die nächsten Weckrufe"
                  text={k.length ? "" : "In den nächsten sieben Tagen hast du keinen Dienst."}>
                  {k.length > 0 && (
                    <div style={{ display: "grid", gap: 5, fontSize: 13, textAlign: "right", minWidth: 0, overflowWrap: "anywhere" }}>
                      {k.slice(0, 4).map((w, i) => (
                        <div key={i}>
                          <b style={{ ...NUM }}>{w.zeit}</b>
                          <span style={{ color: C.dim }}>
                            {" "}{fKurz(w.datum)}{w.vortag ? " (Vortag)" : ""} · {w.dienst}</span>
                        </div>))}
                    </div>)}
                </Zeile>);
            })()}
          </>)}

          <Zeile titel="Verfügbarkeit teilen"
            text="Zeigt der Familie nur, wann du frei bist — keine Dienstart, kein Ort, kein Betriebsname.">
            <Btn size="sm" onClick={() => akt.verfuegbarkeitTeilen(14)}>
              Nächste 14 Tage</Btn>
          </Zeile>
        </Card>)}


      {/* ----------------------- Datenschutz --------------------------- */}
      {sitz.mandant ? (<Card>
        <CardHead>Deine Daten</CardHead>
        <Zeile titel="Auskunft nach Artikel 15"
          text="Alles, was über dich gespeichert ist, als Datei.">
          <Btn size="sm" onClick={() => akt.auskunftErzeugen(p.id)}>
            Erzeugen</Btn>
        </Zeile>
        <Zeile titel="Was gespeichert wird"
          text="Dienste, Zeiten, Anträge, Qualifikationen und Nachweise. Beim Stempeln werden Ergebnis, grob gerundete Entfernung, Messgenauigkeit und Prüfort festgehalten — keine Koordinate, kein Verlauf.">
          <Btn size="sm" kind="quiet" onClick={() => gehZu("handbuch")}>Im Handbuch</Btn>
        </Zeile>
        {sitzungsendeKontoweg() && (
          <Zeile titel="Arbeitsbereich wechseln"
            text="Kehrt zur Konto-Übersicht zurück (Betriebswechsel, Testbetrieb und Zwei-Faktor-Schutz), ohne dich vom Konto abzumelden.">
            <Btn size="sm" data-arbeitsbereich-wechseln="" onClick={() => arbeitsbereichWechselnMitHinweis()}>Wechseln</Btn>
          </Zeile>)}
        <Zeile titel="Verbindung trennen"
          text="Meldet dich auf diesem Gerät ab. Der Zugangscode bleibt gültig.">
          <Btn size="sm" onClick={() => akt.verbindungTrennen()}>Abmelden</Btn>
        </Zeile>
      </Card>) : (<Card>
        <CardHead>Zugang</CardHead>
        {sitzungsendeKontoweg() && (
          <Zeile titel="Arbeitsbereich wechseln"
            text="Kehrt zur Konto-Übersicht zurück, ohne dich vom Konto abzumelden.">
            <Btn size="sm" data-arbeitsbereich-wechseln="" onClick={() => arbeitsbereichWechselnMitHinweis()}>Wechseln</Btn>
          </Zeile>)}
        <Zeile titel="Verbindung trennen"
          text="Meldet dich auf diesem Gerät ab.">
          <Btn size="sm" onClick={() => akt.verbindungTrennen()}>Abmelden</Btn>
        </Zeile>
      </Card>)}
      </div>
      <div>
      {/* ---------------------- Benachrichtigungen --------------------- */}
      {sitz.mandant && !istBetriebsrat && <Card>
        <CardHead>Benachrichtigungen</CardHead>
        <Zeile titel="Mitteilungen auf diesem Gerät"
          text={!SP.pushMoeglich()
            ? "Dieses Gerät unterstützt keine Mitteilungen im Browser. Auf dem iPhone oder iPad: Teilen → „Zum Home-Bildschirm“ wählen und CENTRIC von dort öffnen."
            : SP.pushBlockiert() && !SP.pushAktiv()
              ? "Mitteilungen sind in den Browser- oder App-Einstellungen blockiert. Erlaube sie dort, um sie hier einzuschalten."
              : "Bei kurzfristigen Änderungen wirst du sofort unterrichtet."}>
          <Schalter an={SP.pushAktiv()} label="Mitteilungen"
            disabled={!SP.pushAktiv() && (!SP.pushMoeglich() || SP.pushBlockiert())}
            onChange={(v) => akt.pushUmschalten(v)} />
        </Zeile>
        {/* E-9: Bestätigung der eigenen E-Mail-Adresse (nur wenn der Server den Weg anbietet). */}
        {kannMailBestaetigung && <div style={{ padding: "0 var(--pad-x)" }}><MailBestaetigung email={p.email || ""} /></div>}
        {/* WP-30: Sammelschalter je Kanal — aus bedeutet: über diesen Weg geht nichts hinaus. */}
        {[["mail", "E-Mail insgesamt", "Aus: keine Benachrichtigung per E-Mail, gleich welche Art."],
          ["push", "Gerätemitteilungen insgesamt", "Aus: keine Benachrichtigung auf dieses oder ein anderes Gerät."]].map(([weg, titel, text]) => {
          const an = !(p.zustellung && p.zustellung.kanal && p.zustellung.kanal[weg] === false);
          return (
            <Zeile key={weg} titel={titel} text={text}>
              <Schalter an={an} label={titel} onChange={(v) => akt.setzeZustellungKanal(p.id, weg, v)} />
            </Zeile>);
        })}
        {Object.entries(ZUSTELLARTEN).map(([id, a]) => {
          const w = zustellwege(p, id, SP.pushAktiv());
          return (
            <Zeile key={id} titel={a.titel} text={a.text}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[["mail", "E-Mail", w.mail], ["push", "Gerät", w.push]].map(([weg, label, an]) => (
                  <button key={weg} type="button" className="chip" aria-pressed={!!an}
                    onClick={() => akt.setzeZustellung(p.id, id, weg, !an)}
                    style={{ minWidth: 82, justifyContent: "center", fontWeight: 600,
                      borderColor: an ? C.accent : undefined,
                      background: an ? C.accentLight : C.flaeche, color: an ? C.accent : C.dim }}>
                    {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{label}</button>))}
              </div>
            </Zeile>);
        })}
      </Card>}

      {/* Leitung: Karte wie der Server (SICHERUNG_ROLLEN), Verweise mit org.edit wie die Navigation */}
      {sitz.mandant && SP.angemeldet() && darfSicherungenSehen(serverRolle) && (
        <Card aria-busy={sichert ? "true" : undefined}>
          <CardHead>Für den Betrieb</CardHead>
          {darf(sitz, "org.edit") && <Zeile titel="Arbeitszeitregeln, Standorte, Dienstarten"
            text="Betriebliche Festlegungen stehen getrennt — sie gelten für alle, nicht nur für dich.">
            <Btn size="sm" onClick={() => gehZu("betrieb")}>Zum Betrieb</Btn>
          </Zeile>}
          {darf(sitz, "org.edit") && <Zeile titel="Datenmitnahme"
            text="Alle Daten als CSV, jederzeit, ohne Gebühr.">
            <Btn size="sm" onClick={() => gehZu("mitnahme")}>Öffnen</Btn>
          </Zeile>}
          <Zeile titel="Sicherung anlegen"
            text="Legt eine Kopie des heutigen Standes an. Zurückspielen kann die Leitung unten unter „Sicherungen“.">
            <Btn size="sm" disabled={sichert} onClick={async () => { setSichert(true);
              try { if (await akt.sicherungAnlegen()) melde("Sicherung angelegt."); } finally { setSichert(false); }
              setSicherungsRunde((n) => n + 1); }}>
              {sichert ? "Wird gesichert …" : "Jetzt sichern"}</Btn>
          </Zeile>
        </Card>)}

      {/* WP-I16 Teil 1: Steuerung und Transparenz; ohne Prozessschalter nur „nicht verfügbar“, für Beschäftigte nichts. */}
      </div>
      <div className="uv-spalten3-rest">
      {/* WP-I4: interne Vorgaben — verwalten nur org.edit (Leitung, Kundenrolle), lesen die Planung; die Komponente und der Server entscheiden ebenso. */}
      {sitz.mandant && <div id="einstellungen-vorgaben" className="p0-anker"><InterneVorgaben sitz={sitz} akt={akt} /></div>}
      {sitz.mandant && <RuhezeitAbs2Karte sitz={sitz} akt={akt} />}
      {sitz.mandant && sitz.rolle !== "betreiber" && <KiSteuerung sitz={sitz} akt={akt} />}
      {/* WP-23 Option C (P18, A-4): Freigabemodell mit Entwurf je Betrieb — Nachweis, Einschalten, Migration; nur Leitung (schaltet) und Planung (sieht). */}
      {sitz.mandant && sitz.rolle !== "betreiber" && <EntwurfsmodellSteuerung sitz={sitz} akt={akt} />}
      {sitz.mandant && sitz.rolle !== "betreiber" && <EinsatzAuswertungAktivierung sitz={sitz} akt={akt} />}
      {sitz.mandant && sitz.rolle !== "betreiber" && SP.angemeldet() && <Governance sitz={sitz} demo={istDemo} />}
      {sitz.mandant && sitz.rolle !== "betreiber" && <PlanerSteuerung sitz={sitz} akt={akt} gehZu={gehZu} />}
      {sitz.mandant && sitz.rolle !== "betreiber" && <AutomatikEinstellungen sitz={sitz} akt={akt} gehZu={gehZu} />}
      {sitz.mandant && sitz.rolle !== "betreiber" && <KundenKonditionenKarte sitz={sitz} demo={istDemo} />}
      {sitz.mandant && serverRolle === "leitung" && SP.angemeldet() && (
        <TarifwechselKarte
          mandant={sitz.mandant}
          kennzahlen={tarifwechselKennzahlen(sitz.mandant, heute())}
          stichtag={heute()}
          pakete={Array.isArray(sitz.mandant.pakete) ? sitz.mandant.pakete : []}
          mitServer={!istDemo}
          demo={istDemo}
          authToken={SP.sitzungsToken() || undefined}
          wachstumsschutz={wsStand && wsStand.bewertung ? wsStand.bewertung.zustand || null : null}
          wachstumsschutzOverride={wsStand ? wsStand.override || null : null}
        />)}
      {sitz.mandant && serverRolle === "leitung" && SP.angemeldet() && !istDemo && <ZahlungsstatusKarte modus="kunde" />}

      {/* ------------- Sicherungen: Liste und Zurückspielen (WP-25) ------------- */}
      {sitz.mandant && SP.angemeldet() && darfSicherungenSehen(serverRolle) && (
        <SicherungenVerwalten key={sicherungsRunde} rolle={serverRolle}
          laden={akt.sicherungenLaden} zurueckspielen={akt.zurueckspielen} />)}

      </div>
      </div>
    </div>);
}

/** Kanonische Kennzahlen für die Tarifwechsel-Karte (FB2-11 / P0-ABRECHNUNG-02):
 *  aktive Beschäftigte via `personAktivAm`, gezählte Planer via `planerEingabenFuerTarif`
 *  (ab 2026-12-19: 1. BL kostenlos & nicht gegen die 15/16-Schwelle, weitere BL & SUB-Planer
 *  mit eigenen Planungsrechten +1, jede natürliche Person nur 1×; Altversionen ohne Rückwirkung). */
export function tarifwechselKennzahlen(mandant, stichtag = heute()) {
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen : [];
  const aktiveMitarbeiter = personen.filter((x) => personAktivAm(x, stichtag)).length;
  const standorte = Math.max(
    1,
    (Array.isArray(mandant && mandant.standorte) ? mandant.standorte : []).filter((x) => x && typeof x === "object").length,
  );
  const monat = typeof stichtag === "string" && /^\d{4}-(0[1-9]|1[0-2])/.test(stichtag) ? stichtag.slice(0, 7) : "";
  let versionId = PREISVERSION_1219;
  let tarifId = mandant && mandant.tarif;
  try {
    if (mandant && mandant.preisversion) {
      versionId = monat ? preisversionImMonat(mandant, monat) : mandant.preisversion;
    }
    if (mandant && monat) {
      tarifId = tarifImMonat(mandant, monat);
    }
  } catch {
    versionId = mandant && mandant.preisversion ? mandant.preisversion : PREISVERSION_1219;
    tarifId = mandant && mandant.tarif;
  }
  const v = preisversion(versionId);
  const tarifObj = tarifVon(v, tarifId) || v.tarife[0];
  const planer = planerEingabenFuerTarif(mandant, tarifObj, stichtag).gezaehltePlaner;
  return { aktiveMitarbeiter, standorte, planer };
}
