/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { heute, fLang, DOW, fKurz } from "../lib/datum.js";
import { useEffect, useMemo, useState } from "react";
import { besetzung, befundeFuer, pruefen, simulation, aktive, abwesenheitAm, kontoSichtbar, stundenkonto, darfEinheit, personTag, sollAnzeige, BEDARF_OFFEN_TEXT, abwMonateFuer } from "../lib/fachlogik.js";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import { addDays, dow, pad, pISO } from "../regelwerk.js";
import { zeitraumBisMonat, istVerfuegbar, ISTDATEN_TEXT } from "../istdaten.js";
import { einheitAm, einheitDienst, abweichendVomBetriebsmodell, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { schichtmodellHinweis } from "../lib/schichtmodell-schalter.js";
import { H1, Btn, klickbar, Pill, Avatar, Card, CardHead, Leer } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { Abschnittskopf, Leitraster, Seitenkarte, Namenschip, Punkt, Kennzahlen } from "../gestalt/ansichten.jsx";
import { Zelle } from "../ui/leisten.jsx";
import { NUM, lesbar } from "../ui/thema.js";
import { C } from "../farben.js";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { mehrzahl } from "../lib/rollen.js";
import { n2, n1, zweiterZeiten } from "../lib/format.js";
import { darf } from "../lib/berechtigung.js";
import { KrankmeldungenOffen } from "./krankmeldungen-offen.jsx";
import { LeitstandHinweise } from "../komponenten/leitstand-hinweise.jsx";
import { AltplanVorschau } from "../komponenten/altplan-vorschau.jsx";
import { AltplanUploadPanel, standardStatusLaden } from "./AltplanUploadPanel.jsx";
import { zugangsdaten } from "../speicher.js";
import { SchichtRing } from "../komponenten/uebersichten-2.jsx";
import { StartBereich, bereichsAuswahl, bereichAusWahl, KeinBereich } from "../komponenten/startkacheln.jsx";
import "../crystal15/crystal-formen.css";
import { besetzungsVerlaufEinheit, pruefenEinheit, einheitVon } from "../../server/lib/engine/bereich.mjs";
import { kontoGrenzen } from "../../server/lib/kontogrenzen.mjs";
import { AusfallketteLeitstand } from "./automatisierung/AusfallketteLeitstand.jsx";
import { TabletNachbesetzung } from "../tablet/TabletNachbesetzung.jsx";

/** Befunde eines Zeitraums für die Sitzung — mit Einheit (E-15) die Bereichsprüfung, sonst wie bisher; ohne gültigen
 *  eigenen Bereich (W14 L-3) keine. */
export function befundeImBereich(sitz, m, einheit, von, bis, { ohneBereich = false } = {}) {
  if (ohneBereich) return [];
  return befundeFuer(sitz, einheit ? pruefenEinheit(m, einheit, von, bis) : pruefen(m, von, bis));
}

/** Besetzungsverlauf einer Einheit (E-15): je Tag Ist gegen den Bedarf der Einheit; ohne Bedarf „kein Bedarf hinterlegt“. */
export function BereichsVerlauf({ m, einheit, d0, tage = 14 }) {
  const e = einheitVon(m, einheit);
  const name = (e && e.name) || einheit;
  const v = besetzungsVerlaufEinheit(m, einheit, d0, tage);
  return (
    <Seitenkarte titel={`Besetzungsverlauf ${name}`} sub="Nur Bedarf und Besetzung dieses Bereichs, Einsatzbereich am Tag.">
      <table aria-label={`Besetzungsverlauf ${name}`} style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, ...NUM }}>
        <thead><tr>
          <th scope="col" style={{ textAlign: "left", padding: "4px 10px 8px 0", borderBottom: `1px solid ${C.lineSoft}` }}>Tag</th>
          <th scope="col" style={{ textAlign: "left", padding: "4px 10px 8px 0", borderBottom: `1px solid ${C.lineSoft}` }}>Besetzt</th>
          <th scope="col" style={{ textAlign: "left", padding: "4px 0 8px", borderBottom: `1px solid ${C.lineSoft}` }}>Lücken</th>
        </tr></thead>
        <tbody>
          {v.map((x, i) => {
            const border = i < v.length - 1 ? `1px solid ${C.lineSoft}` : "none";
            return (
            <tr key={x.datum}>
              <td style={{ padding: "7px 10px 7px 0", borderBottom: border }}>{DOW[dow(x.datum)]} {fKurz(x.datum)}</td>
              <td style={{ padding: "7px 10px 7px 0", borderBottom: border }}>{x.soll === null ? <span className="leise">kein Bedarf hinterlegt ({x.ist} eingeteilt)</span> : `${x.ist} von ${x.soll}`}</td>
              <td style={{ padding: "7px 0", borderBottom: border }}>{x.soll === null ? "–" : x.luecken ? <Pill size="sm" tone="danger">{x.luecken}</Pill> : "keine"}</td>
            </tr>);
          })}
        </tbody>
      </table>
    </Seitenkarte>);
}

/* ============================== LAGEBILD ================================= */
export function Lagebild({ sitz, oeffneTag, akt, istTablet = false }) {
  const m = sitz.mandant;
  const d0 = heute();
  const bes = useMemo(() => besetzung(m, d0), [m]);
  /* Bereichsumschalter (E-15): wie auf der Startseite. */
  const auswahl = bereichsAuswahl(sitz);
  const [bereichWahl, setBereich] = useState(null);
  const bereich = bereichAusWahl(auswahl, bereichWahl);
  const ohneBereich = !!(auswahl && auswahl.ohneBereich);
  const kommend = useMemo(() => befundeImBereich(sitz, m, bereich, d0, addDays(d0, 13), { ohneBereich }), [m, sitz, bereich, ohneBereich]);
  const sim = useMemo(() => simulation(m), [m]);
  const map = useMemo(() => Object.fromEntries(m.dienstarten.map((d) => [d.id, d])), [m.dienstarten]);
  const aktiv = useMemo(() => aktive(m, d0), [m, d0]);
  const abwesend = useMemo(() => aktiv.filter((p) => abwesenheitAm(m, p.id, d0)).length, [m, aktiv, d0]);
  const kritisch = useMemo(() => kommend.filter((b) => b.schwere === "danger").length, [kommend]);
  const offen = useMemo(() => (Array.isArray(m.anfragen) ? m.anfragen.filter((a) => a && a.status === "offen" && a.typ !== "einsatz").length : null), [m.anfragen]);
  /* Ohne Ist-Daten (Rollenschutz, src/istdaten.js) gibt es keine Konten — „0 über der Grenze" wäre falsch.
     Gezählt wird weiterhin nur, wessen Konto die Rolle sehen darf (kontoSichtbar). */
  /* WP-43 (N1): Konten, die für den Kontozeitraum nicht verfügbar sind (etwa nach
     einer Versetzung in diesem Jahr), werden ausgeklammert und genannt, statt die
     ganze Zahl zu verwerfen. Ist kein Konto verfügbar, bleibt es bei „–". */
  const hartGrenze = kontoGrenzen(m).hart;
  const { kontenOhneIst, kontenHoch, kontenHart } = useMemo(() => {
    const ymJetzt = d0.slice(0, 7);
    const kontenZeitraum = zeitraumBisMonat(ymJetzt);
    const kontenMit = aktiv.filter((p) => kontoSichtbar(sitz, p));
    const grenze = m.einstellungen.ausgleichGrenze || 40;
    let kontenOhneIst = 0, hoch = 0, hart = 0;
    const kontoOpt = kontenMit.length ? { abwMonate: abwMonateFuer(m) } : null;
    for (let i = 0; i < kontenMit.length; i += 1) {
      const p = kontenMit[i];
      if (!istVerfuegbar(m, p, kontenZeitraum)) {
        kontenOhneIst += 1;
        continue;
      }
      const k = kontoSichtbar(sitz, p) && stundenkonto(m, p, ymJetzt, kontoOpt);
      if (k > grenze) hoch += 1;
      if (hartGrenze !== null && k > hartGrenze) hart += 1;
    }
    const kontenHoch = kontenMit.length && kontenOhneIst === kontenMit.length ? null : hoch;
    return {
      kontenOhneIst,
      kontenHoch,
      kontenHart: kontenHoch === null || hartGrenze === null ? 0 : hart,
    };
  }, [m, sitz, aktiv, d0, hartGrenze]);
  const woche = Array.from({ length: 14 }, (_, i) => addDays(d0, i));
  const darfBesetzen = darfEinheit(sitz, sitz.person.bereich);
  const istDemo = sitz?.demo === true || zugangsdaten()?.demo === true;
  const darfAltplanUpload = !istDemo && !!sitz?.person && ["leitung", "planer"].includes(sitz.person.rolle);
  const [altplanUploadStatus, setAltplanUploadStatus] = useState(null);
  const [altplanVorschauBestaetigt, setAltplanVorschauBestaetigt] = useState(null);
  const [altplanEntwurfErgebnis, setAltplanEntwurfErgebnis] = useState(null);
  const bestaetigeAltplanVorschau = (payload) => {
    if (!payload || payload.bestaetigt !== true || typeof payload.id !== "string" || !payload.id.trim()) return;
    const hash = typeof payload.vorschauHash === "string" && /^[0-9a-f]{64}$/.test(payload.vorschauHash)
      ? payload.vorschauHash
      : null;
    setAltplanVorschauBestaetigt({ id: payload.id.trim(), vorschauHash: hash });
  };
  const uebernimmAltplanEntwurf = (payload) => {
    if (!payload || payload.entwurfGespeichert !== true) return;
    setAltplanVorschauBestaetigt(null);
    setAltplanEntwurfErgebnis({
      id: typeof payload.id === "string" ? payload.id : null,
      stand: payload.stand ?? null,
      monate: Array.isArray(payload.monate) ? payload.monate : [],
      zellen: Number.isInteger(payload.zellen) ? payload.zellen : 0,
      bereinigungOffen: payload.bereinigungOffen === true,
    });
    if (akt && typeof akt.serverstandNachladen === "function") {
      akt.serverstandNachladen();
    }
  };
  const verwerfeAltplanVorschau = (id) => {
    setAltplanVorschauBestaetigt((alt) => (alt && alt.id === id ? null : alt));
    setAltplanEntwurfErgebnis((alt) => (alt && alt.bereinigungOffen && alt.id === id ? null : alt));
  };
  useEffect(() => {
    if (!darfAltplanUpload) return undefined;
    let aktiv = true;
    standardStatusLaden()
      .then((d) => {
        if (!aktiv) return;
        const kannBetriebEinstellen = sitz?.person?.rolle === "leitung" && d && d.varianteC === true;
        if (d && typeof d === "object" && (d.lokalBereit === true || d.bereit === true || kannBetriebEinstellen)) setAltplanUploadStatus(d);
        else { setAltplanUploadStatus(null); setAltplanVorschauBestaetigt(null); }
      })
      .catch(() => { if (aktiv) { setAltplanUploadStatus(null); setAltplanVorschauBestaetigt(null); } });
    return () => { aktiv = false; };
  }, [darfAltplanUpload, sitz?.person?.rolle]);

  /* Wer heute eingeteilt ist, nach Einheit. Dieselbe Antwort wie im Plan
     (personTag), nur nach Einheiten gruppiert; eine Uhrzeit wird nicht
     unterstellt — „im Dienst" heißt hier: für heute eingeteilt. */
  const imDienstHeute = useMemo(() => {
    const je = m.einheiten.map((e) => ({ einheit: e, personen: [] }));
    const jeById = new Map(je.map((x) => [x.einheit.id, x]));
    for (let i = 0; i < aktiv.length; i += 1) {
      const p = aktiv[i];
      if (p.imSchichtdienst === false) continue;
      const t = personTag(m, p, d0);
      if (!t.dienstId || t.abwesenheit) continue;
      const g = jeById.get(einheitAm(p, d0));
      if (g) g.personen.push({ person: p, da: map[t.dienstId] });
    }
    for (const g of je) g.personen.sort((a, b) => a.person.nachname.localeCompare(b.person.nachname, "de"));
    return je.filter((g) => g.personen.length);
  }, [m, aktiv, map, d0]);
  const summeImDienst = useMemo(() => imDienstHeute.reduce((a, g) => a + g.personen.length, 0), [imDienstHeute]);
  const dienstFenster = useListenFenster(summeImDienst, LISTEN_SCHWELLE, `${d0}|${bereich || ""}`);
  const gerendertImDienst = useMemo(() => {
    if (!dienstFenster.hatMehr) return imDienstHeute;
    let rest = dienstFenster.zeigen;
    const out = [];
    for (let i = 0; i < imDienstHeute.length && rest > 0; i += 1) {
      const g = imDienstHeute[i];
      if (g.personen.length <= rest) {
        out.push({ einheit: g.einheit, gesamt: g.personen.length, personen: g.personen });
        rest -= g.personen.length;
      } else {
        out.push({ einheit: g.einheit, gesamt: g.personen.length, personen: g.personen.slice(0, rest) });
        rest = 0;
      }
    }
    return out;
  }, [imDienstHeute, dienstFenster.hatMehr, dienstFenster.zeigen]);

  /* W14 L-3: ohne gültige eigene Einheit weder betriebsweite Besetzung noch Ausblick (wie die Startseite, W14 L-1). */
  if (ohneBereich) return (
    <div>
      <H1 sub={fLang(d0)}>Lagebild</H1>
      <KrankmeldungenOffen sitz={sitz} akt={akt} oeffneTag={oeffneTag} />
      <KeinBereich was="Das Lagebild" />
    </div>);

  return (
    <div>
      <H1 sub={fLang(d0)} right={darfEinheit(sitz, sitz.person.bereich) &&
        <Btn kind="primary" className="kopf-akzent" onClick={() => akt.oeffneKrankmeldung(null)}>Krankmeldung erfassen</Btn>}>Lagebild</H1>
      {/* RB-2: eingegangene und vorläufig bestätigte Krankmeldungen mit dem Schritt, den diese Rolle gehen darf. */}
      <KrankmeldungenOffen sitz={sitz} akt={akt} oeffneTag={oeffneTag} />
      <LeitstandHinweise sitz={sitz} />
      <AltplanVorschau sitz={sitz} />
      {darfAltplanUpload && altplanUploadStatus && (<>
        <AltplanUploadPanel initialStatus={altplanUploadStatus} monat={d0.slice(0, 7)} sitz={sitz}
          onZuordnungBestaetigen={bestaetigeAltplanVorschau}
          onEntwurfGespeichert={uebernimmAltplanEntwurf}
          onVerworfen={verwerfeAltplanVorschau} />
        {altplanEntwurfErgebnis && (
          <div role="status" aria-live="polite" style={{ marginTop: 8, fontSize: 13, color: C.dim }}>
            Tagesplan-Entwurf gespeichert (nicht veröffentlicht, Stand {altplanEntwurfErgebnis.stand ?? "—"}, {altplanEntwurfErgebnis.zellen} Zelle(n)
            {altplanEntwurfErgebnis.monate.length > 0
              ? ` · ${altplanEntwurfErgebnis.monate.map((x) => x.ym).filter(Boolean).join(", ")}`
              : ""})
            {altplanEntwurfErgebnis.bereinigungOffen
              ? " — Originalbereinigung noch offen; bitte nur die Löschung nachholen."
              : " — Originaldatei gelöscht."}
          </div>
        )}
        {altplanVorschauBestaetigt && (
          <div role="status" aria-live="polite" style={{ marginTop: 8, fontSize: 13, color: C.dim }}>
            Vorschau ausdrücklich bestätigt (nur Vorschau, kein Produktivplan geändert) — keine Übernahme in „Altplan prüfen“
            {altplanVorschauBestaetigt.vorschauHash
              ? ` · Prüfsumme ${altplanVorschauBestaetigt.vorschauHash.slice(0, 12)}`
              : ""}
            .
          </div>
        )}
      </>)}
      <StartBereich auswahl={auswahl} wert={bereich} setWert={setBereich} />
      {bereich && <BereichsVerlauf m={m} einheit={bereich} d0={d0} />}

      <Abschnittskopf titel="Besetzung heute"
        rechts={<Btn size="sm" onClick={() => oeffneTag(d0)}>Tag öffnen</Btn>} />
      {(!Array.isArray(m.dienstarten) || m.dienstarten.length === 0) ? (
        <Card className="c15f-karte">
          <Leer titel="Noch keine Dienstarten"
            text="Lege zunächst mindestens eine Dienstart an, damit die Besetzung für heute berechnet werden kann." />
        </Card>
      ) : (
      <div className="schichtreihe">
        {m.dienstarten.map((d) => {
          const b = bes[d.id];
          const e = m.einheiten.find((x) => einheitDienst(m, x.id, d0) === (d.posten ? d.quelle : d.id));
          const luecke = b.diff < 0 || b.qualFehlt;
          return (
            <div key={d.id} className={`karte c15f-karte c15f-asym schichtkarte${luecke ? " luecke" : ""}`}
              {...(luecke && darfBesetzen ? {} : klickbar(() => oeffneTag(d0)))}>
              <div className="kopf" style={{ flexWrap: "wrap", alignItems: "flex-start", gap: "8px 10px" }}>
                <Zelle da={d} size={24} />
                <div style={{ minWidth: 0, flex: "1 1 130px" }}>
                  <div className="name" style={{ overflowWrap: "break-word" }}>{d.name}</div>
                  <div className="zeit" style={NUM}>{d.start}–{d.ende}{zweiterZeiten(d)}</div>
                </div>
                {b.soll > 0 && (b.diff < 0
                  ? <Pill size="sm" tone={b.status === "danger" ? "danger" : "warn"} style={{ flexShrink: 0, marginLeft: "auto" }}>{Math.abs(b.diff)} offen</Pill>
                  : <Pill size="sm" tone="ok" style={{ flexShrink: 0, marginLeft: "auto" }}>vollständig</Pill>)}
              </div>
              <SchichtRing b={b} sollText={sollAnzeige(b)} name={d.name} />
              {b.bedarfOffen && <div style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>{BEDARF_OFFEN_TEXT}</div>}
              <div style={{ fontSize: 12, color: C.dim, marginTop: 10 }}>{e ? `${e.name} im Regeldienst` : "aus Abweichungen besetzt"}</div>
              {/* IMP-6 Planwirkung (Vorgabe aus): „im Regeldienst“ meint die Folge der Einheit (Betriebsmodell). */}
              {(() => { const t = e && schichtmodellHinweis(abweichendVomBetriebsmodell(m, e.id, [d0]));
                return t && <div style={{ fontSize: 11.5, color: C.warn, marginTop: 4 }}>{t}</div>; })()}
              {b.qualFehlt && <div style={{ marginTop: 9 }}><Pill size="sm" tone="danger">Qualifikation fehlt</Pill></div>}
              {luecke && darfBesetzen && (
                <div style={{ marginTop: 11 }}>
                  <Btn size="sm" kind="primary" aria-label={`Besetzen oder anfragen: ${d.name}`} onClick={(ev) => { if (ev) ev.stopPropagation();
                    akt.oeffneSchnellbesetzung(d0, d.id); }}>Besetzen oder anfragen</Btn>
                </div>)}
            </div>);
        })}
      </div>
      )}

      <Leitraster seiteBreite={380}
        haupt={<>
          {imDienstHeute.length > 0 && (
            <Seitenkarte titel="Heute im Dienst"
              rechts={<span style={{ fontSize: 12.5, color: C.dim, ...NUM }}>{summeImDienst} Personen</span>}>
              <div className="dienstliste">
                {gerendertImDienst.map((g) => (
                  <div key={g.einheit.id} className="zeile">
                    <div className="einheit">
                      <div className="n">{g.einheit.name}</div>
                      <div className="s">{g.gesamt ?? g.personen.length} im Dienst</div>
                    </div>
                    <div className="chips">
                      {g.personen.map(({ person: p, da }) => (
                        <Namenschip key={p.id} title={da ? `${da.name} ${da.start}–${da.ende}${zweiterZeiten(da)}` : undefined}
                          avatar={<Avatar person={p} size="sm" style={{ width: 24, height: 24, fontSize: 10 }} />}
                          rechts={da ? <span className="kurz">{da.kurz}</span> : null}>
                          {p.nachname}, {(p.vorname || " ").slice(0, 1)}.</Namenschip>))}
                    </div>
                  </div>))}
              </div>
              <ListenFensterLeiste fenster={dienstFenster} gesamt={summeImDienst} einheit="Personen" />
            </Seitenkarte>)}

          <Card className="c15f-karte">
            <CardHead>Schichtfolge der kommenden zwei Wochen</CardHead>
            <Scrollbereich label="Schichtfolge der kommenden zwei Wochen" style={{ padding: "18px 24px 22px" }}>
              <table style={{ borderCollapse: "collapse" }}>
                <thead><tr><th scope="col"><span className="nurLeser">Einheit</span></th>{woche.map((d) => (
                  <th key={d} scope="col" style={{ padding: "0 4px 11px", minWidth: 40 }}>
                    <div style={{ fontSize: 10.5, color: feiertag(d, landFuerEinheit(m, bereich || (Array.isArray(m.einheiten) && m.einheiten.length === 1 && m.einheiten[0] ? m.einheiten[0].id : undefined))) ? C.danger : C.dim }}>{DOW[dow(d)]}</div>
                    <div style={{ fontSize: 12, color: d === d0 ? C.accent : C.dim, fontWeight: 500, ...NUM }}>{pad(pISO(d).getDate())}</div>
                  </th>))}</tr></thead>
                <tbody>{m.einheiten.map((e) => (
                  <tr key={e.id}><td style={{ paddingRight: 18, whiteSpace: "nowrap", fontSize: 13.5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "var(--v4-r-pille)", background: lesbar(e.farbe, 3), display: "inline-block", marginRight: 9 }} />{e.name}</td>
                    {woche.map((d) => <td key={d} style={{ padding: 3, textAlign: "center" }}>
                      <div style={{ display: "flex", justifyContent: "center" }}><Zelle da={map[einheitDienst(m, e.id, d)]} size={25} /></div></td>)}
                  </tr>))}</tbody>
              </table>
              {/* IMP-6 Planwirkung (Vorgabe aus): die Zeilen sind die Folge der Einheit (Betriebsmodell); AUS: nichts. */}
              {m.einheiten.map((e) => { const t = schichtmodellHinweis(abweichendVomBetriebsmodell(m, e.id, woche));
                return t && <div key={e.id} style={{ fontSize: 11.5, color: C.warn, marginTop: 8 }}>{e.name}: {t}</div>; })}
            </Scrollbereich>
          </Card>
        </>}
        seite={
          <Seitenkarte titel="Nächste 14 Tage"
            rechts={<Pill size="sm" tone={kritisch ? "danger" : kommend.length ? (kommend.some((b) => b.schwere !== "info") ? "warn" : "accent") : "ok"}>{kommend.length} {kommend.length === 1 ? "Befund" : "Befunde"}</Pill>}
            className="achtung">
            <div style={{ maxHeight: 420, overflowY: "auto" }}>
              {kommend.length === 0 && <div style={{ padding: "4px 0 8px", fontSize: 13.5, color: C.ok }}>
                Keine Befunde. Besetzung, Qualifikationen, Ruhezeiten und Urlaubsgrenzen sind eingehalten.</div>}
              {kommend.slice(0, 40).map((b, i) => (
                <div key={b.id + i} className="achtungszeile c15f-einlass c15f-achtung-zeile"
                  {...klickbar(() => (b.art === "besetzung" || b.art === "qualifikation") && b.ref && darfEinheit(sitz, sitz.person.bereich)
                    ? akt.oeffneSchnellbesetzung(b.datum, String(b.ref).split("|")[0]) : oeffneTag(b.datum))}>
                  {/* WP-40 (WCAG 2.5.3): kein eigener Name; die Zeile heißt, was sichtbar in ihr steht (Titel, Datum). */}
                  <Punkt ton={b.schwere === "danger" ? "danger" : b.schwere === "info" ? "info" : "warn"} />
                  <span className="t">{b.titel}</span>
                  <span className="d" style={{ ...NUM, flexShrink: 0 }}>{fKurz(b.datum)}</span>
                </div>))}
            </div>
          </Seitenkarte>} />

      <Kennzahlen style={{ marginTop: 18, marginBottom: 0 }} min={170} kacheln={[
        { label: "Personalstärke", wert: aktiv.length, ton: "accent", sub: `${m.einheiten.length} ${mehrzahl(m.einheitLabel)}` },
        { label: "Heute abwesend", wert: abwesend, ton: abwesend > aktiv.length * .2 ? "warn" : "ok" },
        { label: "Wochenarbeitszeit", wert: n2(sim.wochenstunden), einheit: "h", sub: "aus dem Modell" },
        /* Beide Zahlen rechnen mit fremden Anträgen bzw. Stundenkonten — die
           liefert der Server nur Rollen, die sie bearbeiten (sicht.mjs). */
        darf(sitz, "req.approve.unit") && { label: "Offene Anträge", wert: offen === null ? "–" : offen, ton: offen === null ? undefined : offen ? "warn" : "ok" },
        darf(sitz, "account.view.all") && { label: "Konten über Grenze", wert: kontenHoch === null ? "–" : kontenHoch,
          ton: kontenHoch === null ? undefined : kontenHart ? "danger" : kontenHoch ? "warn" : "ok",
          sub: kontenHoch === null ? ISTDATEN_TEXT : `ab ${n1(m.einstellungen.ausgleichGrenze || 40)} h · Freizeitausgleich${kontenHart ? ` · ${kontenHart} über der harten Grenze (${n1(hartGrenze)} h)` : ""}`
            + (kontenOhneIst ? ` · ohne ${kontenOhneIst} ${kontenOhneIst === 1 ? "Konto" : "Konten"} (Ist-Daten nicht verfügbar)` : "") }]} />
      {istTablet ? (
        <TabletNachbesetzung
          sitz={sitz}
          akt={akt}
          onManuellBesetzen={(k) => k && k.datum && k.dienstId && akt.oeffneSchnellbesetzung && akt.oeffneSchnellbesetzung(k.datum, k.dienstId)}
        />
      ) : (
        <AusfallketteLeitstand sitz={sitz} akt={akt} />
      )}
    </div>);
}
