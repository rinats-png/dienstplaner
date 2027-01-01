/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useRef, useState } from "react";
import { heute, fKurz, fLang, fDatum, DOW } from "../lib/datum.js";
import { istStunden, sollStunden, urlaubskonto, stundenkonto, kontoZeitraum, offeneErfassung, freigabeStand, abwArt, kontoVerlauf, personTag, pauseAnwesenheitFaelle, ABW } from "../lib/fachlogik.js";
import { kontoStandText } from "../lib/kontostand.js";
import { KontobeginnHinweis } from "../komponenten/kontobeginn-hinweis.jsx";
import { addDays, dauer, dow } from "../regelwerk.js";
import { einheitAm, nachtAnteil, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { H1, Btn, Card, CardHead, Pill, Lab, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { rolle } from "../lib/rollen.js";
import { darf, darfKrankMelden, nurPruefzugang } from "../lib/berechtigung.js";
import { EinsatzNachweisKarte } from "../komponenten/einsatz-auswertung.jsx";
import { SelbstauskunftStatus, abweichendVorgabe, zweiterWert, ZweitesPaar, blattAbsenden } from "./selbstauskunft.jsx";
import { Kennzahlen, Fehlerband } from "../gestalt/ansichten.jsx";
import { urlaubAntragFehler } from "../lib/antragpruefung.js";
import { beschaeftigungHinweis } from "../lib/veraltet.js";
import { n1Ist, n1, sgn, sgnIst, ohneUhrzeit, zeitText } from "../lib/format.js";
import { ISTDATEN_TEXT, pruefHinweis, pruefFallText, vormonateMitPruefung, PAUSE_ANWESENHEIT_TEXT } from "../istdaten.js";
import { C } from "../farben.js";
import { Zelle, Sheet } from "../ui/leisten.jsx";
import { NUM } from "../ui/thema.js";
import { Icon } from "../gestalt/icons.jsx";
import { LinienDiagramm } from "../ui/diagramme.jsx";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { nachtschwelle } from "../../server/lib/fachpruefung.mjs";
import { KrankmeldungenOffen } from "./krankmeldungen-offen.jsx";
import { festEingeplant, FEST_EINGEPLANT_TEXT } from "./anheftungen.jsx"; import { standHinweis } from "../lib/entwurfsansicht.js";
import { dienstartAnzeige } from "../lib/dienstart-archiv.js";
import { EigenerBereich } from "../module/eigener-bereich.js";
import { EigenerEinsatz } from "../module/eigener-einsatz.js";
import { EigenerUrlaub } from "./urlaubsfristen.jsx";
import { UngeprueftHinweis } from "../komponenten/ungeprueft-hinweis.jsx";
import { ZeitnachweisKarte } from "../komponenten/zeitnachweis.jsx";
import { Antragsvorschau } from "../komponenten/antragsvorschau.jsx";
import { gegenseiteStand } from "../lib/tauschgesuche.js";
import { tauschPartnerKandidaten, TauschVorwarnung } from "./tauschboerse.jsx";

/* ==========================================================================
   MEINE SCHICHTEN — die Sicht der Mitarbeiterrolle
   ========================================================================== */
export function MeineSchichten({ sitz, akt, ym }) {
  const { mandant: m, person: ich } = sitz;
  const [antrag, setAntrag] = useState(null);
  const [alleAntraege, setAlleAntraege] = useState(false);
  const [form, setForm] = useState({ art: "urlaub", von: heute(), bis: heute(), text: "" });
  const [tausch, setTausch] = useState({ datum: "", partnerId: "", text: "" });
  const [fehler, setFehler] = useState(null);
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const ist = istStunden(m, ich, ym), soll = sollStunden(m, ich, ym);
  const url = urlaubskonto(m, ich, Number(ym.slice(0, 4)));
  const kto = stundenkonto(m, ich, ym);
  const tage = Array.from({ length: 28 }, (_, i) => addDays(heute(), i));
  const meine = m.anfragen.filter((a) => a.personId === ich.id && !(a.typ === "einsatz" && a.status === "offen")).sort((a, b) => (a.erstellt < b.erstellt ? 1 : -1));
  const offeneAntraege = meine.filter((a) => a.status === "offen");
  const gezeigteAntraege = alleAntraege ? meine : [...offeneAntraege, ...meine.filter((a) => a.status !== "offen")].slice(0, Math.max(6, offeneAntraege.length));
  const offen = nurPruefzugang(sitz) ? [] : offeneErfassung(m, ich, addDays(heute(), -1));
  const einsatz = m.anfragen.filter((a) => a.personId === ich.id && a.typ === "einsatz" && a.status === "offen");
  const [korrektur, setKorrektur] = useState(null);
  const frei = freigabeStand(m, ym);
  const einheit = m.einheiten.find((e) => e.id === einheitAm(ich, heute()));

  const [sendet, setSendet] = useState(false);
  const sendetRef = useRef(false);
  const sendeUrlaub = async () => {
    if (sendetRef.current || sendet) return;
    setFehler(null);
    const fe = urlaubAntragFehler(m, ich.id, form);
    if (fe) return setFehler(fe);
    sendetRef.current = true;
    setSendet(true);
    try {
      const r = await akt.stelleAntrag({ typ: "abwesenheit", art: form.art, von: form.von, bis: form.bis, text: form.text });
      if (r && r.fehler) return setFehler(r.fehler);
      setAntrag((x) => (x === "abwesenheit" ? null : x)); setForm({ art: "urlaub", von: heute(), bis: heute(), text: "" });
    } catch (e) {
      setFehler((e && e.message) || "Der Antrag konnte nicht gesendet werden.");
    } finally {
      sendetRef.current = false;
      setSendet(false);
    }
  };
  const sendeTausch = async () => {
    if (sendetRef.current || sendet) return;
    setFehler(null);
    const kandidaten = tausch.datum ? tauschPartnerKandidaten(m, ich, tausch.datum) : [];
    const partnerGueltig = kandidaten.some((p) => String(p.id) === String(tausch.partnerId));
    if (!tausch.datum || !partnerGueltig) {
      if (tausch.partnerId && !partnerGueltig) setTausch((alt) => ({ ...alt, partnerId: "" }));
      return setFehler("Datum und gültiger Tauschpartner werden benötigt.");
    }
    sendetRef.current = true;
    setSendet(true);
    try {
      const meinDienstId = personTag(m, ich, tausch.datum).dienstId || "";
      const r = await akt.stelleAntrag({
        typ: "tausch",
        von: tausch.datum,
        bis: tausch.datum,
        partnerId: tausch.partnerId,
        ...(meinDienstId ? { dienstId: meinDienstId } : {}),
        text: tausch.text,
      });
      if (r && r.fehler) return setFehler(r.fehler);
      setAntrag((x) => (x === "tausch" ? null : x)); setTausch({ datum: "", partnerId: "", text: "" });
    } catch (e) {
      setFehler((e && e.message) || "Die Tauschanfrage konnte nicht gesendet werden.");
    } finally {
      sendetRef.current = false;
      setSendet(false);
    }
  };

  return (
    <div>
      <H1 sub={`${ich.vorname} ${ich.nachname} · ${einheit ? einheit.name : "ohne Zuordnung"} · ${rolle(ich.rolle).label}`}
        right={<div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          {!nurPruefzugang(sitz) && <>
            <Btn onClick={() => akt.oeffneWunsch(ich.id)}>Wunschdienste</Btn>
            <Btn onClick={() => akt.oeffneVerfuegbarkeit(ich.id)}>Verfügbarkeit</Btn></>}
          {darfKrankMelden(sitz) &&
            <Btn className="m-neutral" onClick={() => akt.oeffneKrankmeldung(ich.id)}><Icon n="krank" size={15} />Krank melden</Btn>}
          {darf(sitz, "req.create") && <>
            <Btn kind="primary" onClick={() => { setFehler(null); setAntrag("abwesenheit"); }}>Antrag stellen</Btn>
            <Btn onClick={() => { setFehler(null); setAntrag("tausch"); }}>Tausch anfragen</Btn></>}
          <Btn kind="quiet" onClick={() => akt.kalenderAbo(ich.id)}>Kalender</Btn>
        </div>}>Meine Schichten</H1>
      {/* RB-2: Status der eigenen Krankmeldung (eingegangen / vorläufig bestätigt). */}
      <KrankmeldungenOffen sitz={sitz} akt={akt} />

      {/* Ohne Ist-Daten (Betriebsrat, E1) steht „–" und der Grund — keine 0. */}
      <Kennzahlen min={200} kacheln={[
        { label: "Stunden im Monat", wert: n1Ist(ist.gesamt), einheit: "h",
          sub: ist.nichtVerfuegbar ? `Soll ${n1(soll)} h · ${ISTDATEN_TEXT}` : `Soll ${n1(soll)} h · ${sgn(ist.gesamt - soll)} h`,
          ton: ist.nichtVerfuegbar ? undefined : Math.abs(ist.gesamt - soll) < 7 ? "ok" : "warn" },
        { label: "Stundenkonto", wert: sgnIst(kto), einheit: "h", ton: kto === null ? undefined : Math.abs(kto) < 18 ? "ok" : "warn",
          /* ANW-T01-1: ab wann und bis wann gerechnet wird; vor dem Kontobeginn gibt es kein Konto (nicht: keine Ist-Daten). */
          sub: kto === null && kontoZeitraum(m, ich, ym).begonnen ? ISTDATEN_TEXT : kontoStandText(m, ich, ym) },
        { label: "Resturlaub", wert: url.beiLeitung || url.rest === null ? "–" : url.rest, einheit: url.beiLeitung || url.rest === null ? "" : "Tage", ton: url.beiLeitung || url.rest === null ? undefined : url.rest < 5 ? "warn" : "ok", sub: url.beiLeitung ? url.vermerk : url.anspruch === null ? "nicht hinterlegt" : `von ${url.anspruch} Tagen` },
        { label: "Nachtstunden", wert: n1Ist(ist.nacht), einheit: "h",
          sub: ist.nichtVerfuegbar ? ISTDATEN_TEXT : `${ist.naechte} Nachtdienste im Monat` }]} />
      {kto !== null && <KontobeginnHinweis sitz={sitz} akt={akt} person={ich} ym={ym} />}

      {einsatz.length > 0 && (
        <Card style={{ marginBottom: 16, borderColor: C.danger, borderWidth: 2 }}>
          <CardHead right={<Pill tone="danger">{einsatz.length}</Pill>}>Einsatzanfragen</CardHead>
          {einsatz.map((a) => {
            const da = map[a.dienstId];
            return (
              <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 22px",
                borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
                <Zelle da={da} size={32} />
                <div style={{ flex: 1, minWidth: 150 }}>
                  <div style={{ fontSize: 14, fontWeight: 500 }}>{fLang(a.von)}</div>
                  <div style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>
                    {da ? `${dienstartAnzeige(da)} · ${ohneUhrzeit(da) ? "ohne Uhrzeit" : `${zeitText(da)} · ${n1(dauer(da))} h`}` : a.dienstId}
                    {(a.fristBis || a.frist) ? (() => {
                      const f = a.fristBis || a.frist;
                      const txt = typeof f === "string" && /^\d{4}-\d{2}-\d{2}T/.test(f) && Number.isFinite(Date.parse(f))
                        ? `${new Date(Date.parse(f)).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} Uhr`
                        : typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f) ? fDatum(f) : f;
                      return ` · Antwort bis ${txt}`;
                    })() : ""}
                  </div>
                </div>
                <Btn size="sm" kind="ok" onClick={() => akt.beantworteEinsatz(a.id, true)}>Zusagen</Btn>
                <Btn size="sm" kind="quiet" onClick={() => akt.beantworteEinsatz(a.id, false)}>Absagen</Btn>
              </div>); })}
        </Card>)}

      {/* W3-Abgleich (Referenz 05): offene Zeiten rechts neben dem Stundenkonto; ohne offene Zeiten volle Breite. */}
      <div className={offen.length > 0 ? "ms-paar" : undefined}>
      <Card style={{ marginBottom: 16 }}>
        <CardHead right={<Lab>zwölf Monate</Lab>}>Mein Stundenkonto</CardHead>
        <div style={{ padding: "22px 24px 18px" }}>
          {kto !== null && (() => { const h = pruefHinweis(m, ym, ich.id); return h && (
            <div style={{ fontSize: 13, color: C.warn, marginBottom: 12, lineHeight: 1.5 }}>
              {h.faelle.map((f) => `${fKurz(f.datum)} (${pruefFallText(f.art, f.ohnePlan)})`).join(", ")} — die Leitung prüft die gestempelte Zeit.
            </div>); })()}
          {kto !== null && (() => { const v = vormonateMitPruefung(m, ym, ich.id); return v.length > 0 && (
            <div style={{ fontSize: 13, color: C.warn, marginBottom: 12, lineHeight: 1.5 }}>
              Vormonate mit offenen Prüffällen: {v.map((x) => `${x.monat} (${x.anzahl})`).join(", ")} — dort zählt vorläufig die Planzeit, soweit ein Dienst geplant ist.
            </div>); })()}
          {kto !== null && (() => { const pa = pauseAnwesenheitFaelle(m, ym); const eigene = pa ? pa.faelle.filter((f) => f.personId === ich.id) : []; return eigene.length > 0 && (
            <div data-hinweis="pause-anwesenheit" style={{ fontSize: 13, color: C.warn, marginBottom: 12, lineHeight: 1.5 }}>
              {eigene.map((f) => fKurz(f.datum)).join(", ")} ({PAUSE_ANWESENHEIT_TEXT}) — bitte mit der Leitung klären.
            </div>); })()}
          <UngeprueftHinweis m={m} ym={ym} personId={ich.id} style={{ marginBottom: 12 }} />
          {kto === null
            ? <div style={{ fontSize: 13.5, color: C.dim }}>{ISTDATEN_TEXT}</div>
            : <LinienDiagramm daten={kontoVerlauf(m, ich, ym, 12)} wert="kto" label="label" einheit=" h"
                hoehe={140} farbe={kto > 0 ? C.warn : C.ok} />}
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 12, lineHeight: 1.5 }}>
            Steigt die Linie über Monate, steht Freizeitausgleich an. Sprich das mit der Planung ab.
          </div>
          <ZeitnachweisKarte sitz={sitz} m={m} p={ich} ym={ym} akt={akt} />
        </div>
      </Card>
      {offen.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <CardHead right={<Pill tone="warn">{offen.length}</Pill>}>Zeiten bestätigen</CardHead>
          <div style={{ padding: "14px 22px 6px", fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
            Solange die tatsächliche Zeit nicht bestätigt ist, bleibt das Stundenkonto eine Hochrechnung.
          </div>
          {offen.slice(0, 6).map((d) => {
            const t = personTag(m, ich, d), da = map[t.dienstId];
            return (
              <div key={d} className="row" style={{ display: "flex", alignItems: "center", gap: 14,
                padding: "12px 22px", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
                <Zelle da={da} size={30} />
                <div style={{ flex: 1, minWidth: 130 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 500, ...NUM }}>{fKurz(d)} · {dienstartAnzeige(da)}</div>
                  <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>geplant {zeitText(da)}{ohneUhrzeit(da) ? "" : ` · ${n1(dauer(da))} h`}</div>
                </div>
                <Btn size="sm" kind="ok" onClick={() => akt.bestaetigeZeit(ich.id, d, null, null, "")}>Wie geplant</Btn>
                <Btn size="sm" onClick={() => setKorrektur(abweichendVorgabe(d, da))}>Abweichend</Btn>
              </div>); })}
        </Card>)}
      </div>

      {akt && <SelbstauskunftStatus m={m} ich={ich} onErgebnis={akt.uebernehmeSelbstauskunft} melde={akt.melde} />}
      {akt && ich && <EinsatzNachweisKarte sitz={sitz} m={m} personId={ich.id} />}

      {meine.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <CardHead>Meine Anträge</CardHead>
          <div>{gezeigteAntraege.map((a) => {
            const einsatzEintrag = a.typ === "einsatz";
            const edienst = einsatzEintrag ? map[a.dienstId] : null;
            const partner = a.typ === "tausch" && a.partnerId ? m.personen.find((x) => String(x.id) === String(a.partnerId)) : null;
            const gegen = a.typ === "tausch" ? gegenseiteStand(a, partner ? partner.nachname : (a.partnerAntwort === "offen" ? "der Gegenseite" : "die Gegenseite")) : null;
            return (
              <div key={a.id} className="row" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "13px 22px", borderBottom: `1px solid ${C.lineSoft}` }}>
                <Pill size="sm" tone={a.status === "offen" ? "warn" : a.status === "genehmigt" ? "ok" : "danger"}>
                  {einsatzEintrag ? (a.status === "genehmigt" ? "zugesagt" : "nicht zugesagt") : (a.status === "offen" ? "offen" : a.status === "genehmigt" ? "genehmigt" : "abgelehnt")}</Pill>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5 }}>
                    {einsatzEintrag ? "Einspringen" : a.typ === "tausch" ? "Tauschanfrage" : abwArt(a.art).label}
                    <span style={{ color: C.dimmer, ...NUM }}> · {fKurz(a.von)}{a.bis !== a.von ? ` – ${fKurz(a.bis)}` : ""}</span>
                    {edienst && <span style={{ color: C.dimmer }}> · {dienstartAnzeige(edienst)}</span>}
                    {partner && <span style={{ color: C.dimmer }}> · mit {partner.vorname} {partner.nachname}</span>}
                  </div>
                  {gegen && <div style={{ fontSize: 12, color: C.dim, marginTop: 2 }}>{gegen}</div>}
                  {a.text && <div style={{ fontSize: 12, color: C.dimmer, marginTop: 2 }}>{a.text}</div>}
                  {a.antwort && <div style={{ fontSize: 12, color: C.dim, marginTop: 2 }}>Antwort: {a.antwort}</div>}
                </div>
                {a.status === "offen" && <Btn size="sm" kind="quiet" onClick={() => akt.zieheAntragZurueck(a.id)}>Zurückziehen</Btn>}
              </div>);
          })}</div>
          {(meine.length > gezeigteAntraege.length || (alleAntraege && meine.length > Math.max(6, offeneAntraege.length))) && (
            <div style={{ padding: "10px 22px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", fontSize: 12.5, color: C.dim }}>
              <span>{alleAntraege ? `Alle ${meine.length} Anträge angezeigt.` : `${gezeigteAntraege.length} von ${meine.length} Anträgen angezeigt (alle offenen).`}</span>
              <Btn size="sm" kind="quiet" onClick={() => setAlleAntraege((x) => !x)}>
                {alleAntraege ? "Weniger anzeigen" : `Alle ${meine.length} anzeigen`}
              </Btn>
            </div>)}
        </Card>)}

      {akt && <EigenerUrlaub sitz={sitz} akt={akt} />}

      <EigenerBereich m={m} ich={ich} />
      <EigenerEinsatz m={m} ich={ich} />

      <Card>
        <CardHead right={<Pill size="sm" tone={frei ? "ok" : "warn"}>{standHinweis(m, ym) || (frei ? "freigegeben" : "Entwurf")}</Pill>}>
          Kommende Dienste</CardHead>
        <div>{tage.map((d) => {
          const t = personTag(m, ich, d), da = map[t.dienstId], fei = feiertag(d, ich ? landFuerEinheit(m, einheitAm(ich, d)) : m.bundesland);
          return (
            /* flexWrap: Bei 320 px passten Datum, Dienst und die Marken
               „Nacht" und „geändert" nicht in eine Zeile und schoben die
               Seite in die Breite. Umgebrochen wird nur, wenn es eng wird. */
            <div key={d} className="row" style={{ display: "flex", alignItems: "center", gap: 18, rowGap: 8, flexWrap: "wrap", padding: "14px 22px",
              borderBottom: `1px solid ${C.lineSoft}`, background: d === heute() ? C.accentLight : "transparent" }}>
              <div style={{ width: 104, flexShrink: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: d === heute() ? 650 : 500, ...NUM }}>{fKurz(d)}</div>
                <div style={{ fontSize: 11.5, color: fei ? C.danger : C.dimmer }}>{DOW[dow(d)]}{fei ? " · Feiertag" : ""}</div>
              </div>
              <Zelle da={da} abw={t.abwesenheit} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 500, color: t.quelle === "entwurf" && !t.abwesenheit ? C.dimmer : undefined }}>
                  {t.abwesenheit ? abwArt(t.abwesenheit.art).label
                    : t.quelle === "entwurf" ? "noch nicht veröffentlicht" : da ? dienstartAnzeige(da) : "frei"}</div>
                {da && <div style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>{zeitText(da)}{ohneUhrzeit(da) ? "" : ` · ${n1(dauer(da))} h`}{da.ort ? ` · ${da.ort}` : ""}</div>}
              </div>
              {da && nachtAnteil(da, m.einstellungen) >= nachtschwelle(m.einstellungen)
                && <Pill size="sm" tone="violet">Nacht</Pill>}
              {t.quelle === "abweichung" && <Pill size="sm" tone="warn">geändert</Pill>}
              {festEingeplant(m, ich.id, d) && <Pill size="sm">{FEST_EINGEPLANT_TEXT}</Pill>}
            </div>);
        })}</div>
      </Card>

      <Sheet open={!!korrektur} onClose={() => setKorrektur(null)} titel="Tatsächliche Zeit" width={520}>
        {korrektur && (<div style={{ display: "grid", gap: 15 }}>
          <div style={{ fontSize: 13.5, color: C.dim }}>{fLang(korrektur.datum)}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: 13 }}>
            <Field label="Beginn"><Inp type="time" value={korrektur.start}
              onChange={(e) => setKorrektur({ ...korrektur, start: e.target.value })} /></Field>
            <Field label="Ende"><Inp type="time" value={korrektur.ende}
              onChange={(e) => setKorrektur({ ...korrektur, ende: e.target.value })} /></Field>
          </div>
          <ZweitesPaar wert={korrektur} setWert={setKorrektur} />
          <Field label="Grund" hint="Zum Beispiel verlängerte Übergabe oder Einsatz über die Schicht hinaus.">
            <Inp value={korrektur.grund} onChange={(e) => setKorrektur({ ...korrektur, grund: e.target.value })} /></Field>
          {korrektur.fehler && <Fehlerband>{korrektur.fehler}</Fehlerband>}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={() => setKorrektur(null)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!!korrektur.sendet} onClick={() => blattAbsenden(korrektur,
              (w) => akt.bestaetigeZeit(ich.id, w.datum, w.start, w.ende, w.grund, zweiterWert(w)), setKorrektur)}>
              Bestätigen</Btn>
          </div>
        </div>)}
      </Sheet>

      <Sheet open={!!antrag} onClose={() => { setAntrag(null); setFehler(null); }}
        titel={antrag === "tausch" ? "Tausch anfragen" : "Antrag stellen"} width={560}
        onVerwerfen={() => { setAntrag(null); setFehler(null); setForm({ art: "urlaub", von: heute(), bis: heute(), text: "" }); setTausch({ datum: "", partnerId: "", text: "" }); }}>
        {antrag === "abwesenheit" ? (
          <div style={{ display: "grid", gap: 15 }}>
            <Field label="Art"><Sel value={form.art} onChange={(e) => { setFehler(null); setForm({ ...form, art: e.target.value }); }}>
              {ABW.filter((a) => a.id !== "krank" && a.selbst !== false).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</Sel></Field>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: 13 }}>
              <Field label="Von"><Inp type="date" value={form.von} onChange={(e) => { setFehler(null); setForm({ ...form, von: e.target.value }); }} /></Field>
              <Field label="Bis"><Inp type="date" value={form.bis} onChange={(e) => { setFehler(null); setForm({ ...form, bis: e.target.value }); }} /></Field>
            </div>
            <Field label="Anmerkung"><Inp value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="freiwillig" /></Field>
            {fehler && <Fehlerband>{fehler}</Fehlerband>}
            {beschaeftigungHinweis(ich, form.von, form.bis) &&
              <div role="status" style={{ fontSize: 13, color: C.warn, lineHeight: 1.5 }}>Hinweis: {beschaeftigungHinweis(ich, form.von, form.bis)}</div>}
            <Antragsvorschau m={m} person={ich} antrag={form} />
            <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
              Beim Urlaub werden nur Tage angerechnet, an denen laut Schichtfolge Dienst gewesen wäre.
              Der Antrag geht an die Planung der eigenen Einheit.
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Btn kind="quiet" onClick={() => { setAntrag(null); setFehler(null); }}>Abbrechen</Btn>
              <Btn kind="primary" disabled={sendet} onClick={sendeUrlaub}>Absenden</Btn></div>
          </div>) : (
          <div style={{ display: "grid", gap: 15 }}>
            <Field label="Dienst am" hint="Nur Tage, an denen du eingeteilt bist.">
              <Sel value={tausch.datum} onChange={(e) => {
                setFehler(null);
                const neuesDatum = e.target.value;
                const partnerGueltig = tausch.partnerId && tauschPartnerKandidaten(m, ich, neuesDatum || heute())
                  .some((p) => String(p.id) === String(tausch.partnerId));
                setFehler(null);
                setTausch({ ...tausch, datum: neuesDatum, partnerId: partnerGueltig ? tausch.partnerId : "" });
              }}>
                <option value="">— wählen —</option>
                {tage.filter((d) => personTag(m, ich, d).dienstId).map((d) => {
                  const da = map[personTag(m, ich, d).dienstId];
                  return <option key={d} value={d}>{fLang(d)} — {da.name}</option>; })}</Sel></Field>
            <Field label="Tauschpartner">
              <Sel value={tausch.partnerId} onChange={(e) => { setFehler(null); setTausch({ ...tausch, partnerId: e.target.value }); }}>
                <option value="">— wählen —</option>
                {tauschPartnerKandidaten(m, ich, tausch.datum || heute())
                  .map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname}</option>)}</Sel></Field>
            {tausch.datum && tausch.partnerId && (
              <TauschVorwarnung m={m} ich={ich} a={{ typ: "tausch", personId: ich.id, partnerId: tausch.partnerId, von: tausch.datum }} />)}
            <Field label="Anmerkung"><Inp value={tausch.text} onChange={(e) => setTausch({ ...tausch, text: e.target.value })} /></Field>
            {fehler && <Fehlerband>{fehler}</Fehlerband>}
            <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
              Bei Genehmigung werden beide Dienste getauscht. Ruhezeit und Besetzung werden dabei geprüft.
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Btn kind="quiet" onClick={() => { setAntrag(null); setFehler(null); }}>Abbrechen</Btn>
              <Btn kind="primary" disabled={sendet} onClick={sendeTausch}>Absenden</Btn></div>
          </div>)}
      </Sheet>
    </div>);
}
