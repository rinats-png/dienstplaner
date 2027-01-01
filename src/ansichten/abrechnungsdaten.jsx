/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef, useEffect } from "react";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { kontoSichtbar, planAnteilHinweis, zuschlagWert, zuschlagHerkunft, zuschlagHerkunftText, zuschlagGrundlageHinweis, ausgleichBedarf, istStunden, darfEinheit, pauseAnwesenheitFaelle, ungepruefteIstZeiten, betriebMitKonten, personAktivInLohnausgabe, freezeStatus } from "../lib/fachlogik.js";
import { pruefHinweis, ZUR_PRUEFUNG_TEXT } from "../istdaten.js";
import { H1, Seg, Btn, Card, CardHead, Avatar, Inp, Sel, Leer, Pill } from "../ui/bausteine.jsx";
import { MON, heute } from "../lib/datum.js";
import { Hinweisband, Kennzahlen, Leitraster } from "../gestalt/ansichten.jsx";
import { n1, n1Ist, sgn } from "../lib/format.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { darf } from "../lib/berechtigung.js";
import { Icon } from "../gestalt/icons.jsx";
import { vormonateMitPruefung } from "../istdaten.js";
import { UNGEPLANT_PRUEFUNG_TEXT, PRUEFUNG_OHNE_PLAN_TEXT, PAUSE_ANWESENHEIT_TEXT } from "../istdaten.js";
import { Lohnausgabe } from "./lohnausgabe.jsx";
import { StempelBefunde } from "./korrekturen.jsx";
import { ZuschlagsregelnEditor } from "../komponenten/lohnvorbereitung.jsx";
import { VierAugenKarte } from "../komponenten/vier-augen-karte.jsx";
import { lohnSchalter } from "../lib/lohn-schalter.js";
import { MonatsKnopf } from "../komponenten/monatsknopf.jsx";
import { ZeitkontenUebersicht } from "../komponenten/zeitkonten.jsx";
import { UNBESTIMMT_WERT_LABEL } from "../../server/lib/tarifvorlagen.mjs";
import { MEHRARBEIT_ANNAHMEN_HINWEIS } from "../../server/lib/lohnarten.mjs";

const ZUSCHLAG_ANLASS = { nacht: "Nachtarbeit", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };

export function Abrechnungsdaten({ sitz, ym, setYm, akt }) {
  const m = sitz.mandant;
  const [reiter, setReiter] = useState("zuschlaege");
  const [regelnBearbeiten, setRegelnBearbeiten] = useState(false);
  const fokusKlaerung = useRef(false);
  useEffect(() => {
    if (reiter !== "stempel" || !fokusKlaerung.current) return;
    fokusKlaerung.current = false;
    const el = typeof document !== "undefined" ? document.querySelector('[data-vermerk="klaerung"]') : null;
    if (!el) return;
    if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
    const ziel = el.querySelector("button, input, select, textarea") || el;
    if (ziel === el && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    if (typeof ziel.focus === "function") ziel.focus();
  }, [reiter]);
  const oeffneKlaerung = () => {
    fokusKlaerung.current = true;
    setReiter("stempel");
  };
  /* Nur Personen, deren Kontodaten die Sicht enthält (kontoSichtbar) — für
     andere Bereiche fehlt der Schichtverantwortung die Erfassung seit 1e.2. */
  const zeilen = useMemo(() => {
    const st = freezeStatus(m, ym);
    return m.personen.filter((p) => personAktivInLohnausgabe(m, p, ym, st) && kontoSichtbar(sitz, p))
      .map((p) => ({ p, z: zuschlagWert(m, p, ym), a: ausgleichBedarf(m, p, ym), ist: istStunden(m, p, ym) }));
  }, [m, ym, sitz]);
  const summe = (f) => (zeilen.some((z) => !z.z.std || typeof z.z.std[f] !== "number" || !Number.isFinite(z.z.std[f]))
    ? null
    : zeilen.reduce((a, z) => a + z.z.std[f], 0));
  const faellig = zeilen.filter((z) => z.a.faellig);
  const plan = planAnteilHinweis(m, ym);
  const stundenKopf = plan ? "Gearbeitet und geplant" : "Gearbeitet";
  /* Hinweise (Prüffälle, ungeprüfte Zeiten) zählen nur Personen im Sichtumfang der Tabelle (K3-30). */
  const mk = useMemo(() => betriebMitKonten(sitz, m), [sitz, m]);
  const pruefOffen = useMemo(() => pruefHinweis(mk, ym), [mk, ym]);
  const pruefVor = useMemo(() => vormonateMitPruefung(mk, ym), [mk, ym]);
  /* WP-14c-Nachbesserung: bestätigte Ist-Zeiten mit Pause ≥ Anwesenheit (zählen 0 h) — sichtbar, nicht still. */
  const pauseFaelle = useMemo(() => pauseAnwesenheitFaelle(mk, ym), [mk, ym]);

  const ungeprueft = useMemo(() => ungepruefteIstZeiten(mk, ym), [mk, ym]);
  const unbestimmteZuschlaege = useMemo(() => (m.zuschlaege || []).some((z) => z && z.aktiv && !(typeof z.prozent === "number" && Number.isFinite(z.prozent)))
    || zeilen.some(({ z }) => z.zeilen.some((l) => l.unbestimmt)), [m.zuschlaege, zeilen]);

  return (
    <div>
      {/* Designreferenz 36: Titel ohne Monat, der Monat führt die Unterzeile an; Export als Kopfknopf (dunkle Pille) mit Symbol.
          Der Name des Knopfs bleibt „Export“ (e2e hauptfunktionen-zeit-abrechnung, live/funktionen). */}
      <H1 sub={`${MON[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)} · Was die Lohnstelle braucht — und was das Stundenkonto verlangt. Entgelte bleiben bewusst außerhalb: Löhne gehören in die Lohnabrechnung, nicht in die Dienstplanung.`}
        right={<div className="seg-umbruch" style={{ display: "flex", gap: 10, flexWrap: "wrap", minWidth: 0 }}>
          {/* Abschluss, Lohnexport und Korrektur gelten für vergangene Monate: der Monat muss hier wählbar sein. */}
          {setYm && <MonatsKnopf ym={ym} setYm={setYm} />}
          <Seg value={reiter} onChange={setReiter} options={[{ id: "zuschlaege", label: "Zuschläge" },
            { id: "ausgleich", label: "Freizeitausgleich" }, { id: "zeitkonten", label: "Zeitkonten" }, { id: "lohn", label: "Lohnausgabe" },
            { id: "stempel", label: "Stempelbefunde" }]} />
          <Btn kind="primary" onClick={() => akt.exportZuschlaege(ym)}><Icon n="export" size={16} />Export</Btn></div>}>
        Abrechnungsdaten</H1>

      {plan && (reiter === "zuschlaege" || reiter === "lohn") && (
        <Hinweisband titel="Enthält Planzeit" style={{ marginBottom: 18 }}>{plan}</Hinweisband>)}
      {!pruefOffen && pruefVor.length > 0 && reiter !== "stempel" && (
        <Hinweisband ton="warn" titel="Vormonate mit offenen Prüffällen" style={{ marginBottom: 18 }}
          aktion={<Btn size="sm" onClick={() => setReiter("stempel")}>Zur Prüfliste</Btn>}>
          {pruefVor.map((v) => `${v.monat} (${v.anzahl})`).join(", ")}. Dort zählt im Stundenkonto vorläufig die Planzeit, soweit ein Dienst geplant ist.
        </Hinweisband>)}
      {pruefOffen && reiter !== "stempel" && (
        <Hinweisband ton="warn" titel={`${pruefOffen.anzahl} Ist-Zeit${pruefOffen.anzahl === 1 ? "" : "en"} zur Prüfung · ${pruefOffen.monat}`}
          style={{ marginBottom: 18 }}
          aktion={<Btn size="sm" onClick={() => setReiter("stempel")}>Zur Prüfliste</Btn>}>
          {pruefOffen.text} Betroffene Tage sind in der Lohnausgabe gekennzeichnet („{ZUR_PRUEFUNG_TEXT}" bzw. „{UNGEPLANT_PRUEFUNG_TEXT}"){pruefOffen.faelle.some((f) => f.ohnePlan) && ` — an Tagen ohne geplanten Dienst „${PRUEFUNG_OHNE_PLAN_TEXT}“`}.
          Der Export (Zuschläge) und die Lohnausgabe fragen vor dem Download nach.
        </Hinweisband>)}
      {pauseFaelle && reiter !== "stempel" && (
        <Hinweisband ton="warn" titel={`${pauseFaelle.anzahl} Ist-Zeit${pauseFaelle.anzahl === 1 ? "" : "en"} mit zu langer Pause · ${pauseFaelle.monat}`}
          style={{ marginBottom: 18 }}
          aktion={<Btn size="sm" onClick={() => setReiter("stempel")}>Zu den Stempelbefunden</Btn>}>
          {pauseFaelle.text} Betroffen: {pauseFaelle.faelle.map((f) => f.datum).join(", ")}. In der Lohnausgabe gekennzeichnet („{PAUSE_ANWESENHEIT_TEXT}");
          der Export (Zuschläge) und die Lohnausgabe fragen vor dem Download nach.
        </Hinweisband>)}

      {ungeprueft && reiter !== "stempel" && (
        <Hinweisband ton="warn" titel={`${ungeprueft.anzahl} Ist-Zeit${ungeprueft.anzahl === 1 ? "" : "en"} nicht geprüft · ${ungeprueft.monat}`}
          style={{ marginBottom: 18 }}>
          {ungeprueft.text} Die Tage je Person stehen im Blatt zum Gegenlesen (Lohnausgabe). Die CSV-Dateien enthalten dazu
          keine Kennzeichnung; vor dem Download wird nachgefragt.
        </Hinweisband>)}

      {reiter === "zuschlaege" && (<>
        {unbestimmteZuschlaege && (
          <Hinweisband ton="warn" titel="Zuschlagsregeln unvollständig" style={{ marginBottom: 18 }}>
            Mindestens eine aktive Zuschlagsregel ist {UNBESTIMMT_WERT_LABEL}. Der Zuschlagswert wird nicht durch 0 ersetzt.
          </Hinweisband>)}
        <Kennzahlen min={170} kacheln={[
          { label: "Nachtstunden", wert: n1(summe("nacht")), einheit: "h", sub: "23 bis 6 Uhr" },
          { label: "Sonntagsstunden", wert: n1(summe("sonntag")), einheit: "h" },
          { label: "Feiertagsstunden", wert: n1(summe("feiertag")), einheit: "h" },
          { label: "Samstagsstunden", wert: n1(summe("samstag")), einheit: "h" }]} />

        <Leitraster seiteBreite={480}
          haupt={<>
        <Card>
          <CardHead><span className="kartenkopf"><span className="symbolfeld klein a1"><Icon n="personen" size={17} /></span>
            <span>Je Person<small>Zuschlagswert in Stunden · {zeilen.length} {zeilen.length === 1 ? "Person" : "Personen"}</small></span></span></CardHead>
          {/* WP-21 Teil 2: zwischen 481 und 792 px (Tablet hoch) scrollt die Tabelle (760 px) quer; als benannter, per Tastatur erreichbarer Bereich mit Hinweis. Bis 480 px bleibt die Stapelung (WP-35). */}
          {/* 5B: Grundlage der Zuschläge (bestätigtes Ist, Plan, vorläufiges Ist) — je Person darunter, was nicht auf bestätigtem Ist beruht. */}
          {zuschlagGrundlageHinweis(m, ym) && <div data-zuschlag-grundlage style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>{zuschlagGrundlageHinweis(m, ym)}</div>}
          <Scrollbereich label="Abrechnungsdaten, Zuschläge je Person">
          <table className="raster raster-stapel" style={{ minWidth: 760 }}>
            <thead><tr>{["Person", stundenKopf, "Nacht", "Sonntag", "Feiertag", "Samstag", "Zuschlagswert"].map((h, i) => (
              <th key={i} scope="col" style={{ textAlign: i ? "right" : "left" }}>{h}</th>))}</tr></thead>
            <tbody>{zeilen.map(({ p, z }) => (
              <tr key={p.id}>
                <td style={{ fontSize: 13.5, fontWeight: 600 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                    <Avatar person={p} size="sm" style={{ width: 26, height: 26, fontSize: 10 }} />
                    {p.nachname}, {p.vorname}</span>
                  {zuschlagHerkunftText(zuschlagHerkunft(m, p, ym)) && <div data-zuschlag-herkunft style={{ fontSize: 11.5, fontWeight: 400, color: C.dim, marginTop: 3 }}>
                    {zuschlagHerkunftText(zuschlagHerkunft(m, p, ym))}</div>}</td>
                {[["gesamt", stundenKopf], ["nacht", "Nacht"], ["sonntag", "Sonntag"], ["feiertag", "Feiertag"], ["samstag", "Samstag"]].map(([f, kopf]) => (
                  <td key={f} data-label={kopf} style={{ textAlign: "right", fontSize: 13,
                    color: z.std[f] ? C.text : C.dim, ...NUM }}>{n1Ist(z.std[f])}</td>))}
                <td data-label="Zuschlagswert" style={{ textAlign: "right", fontSize: 14, fontWeight: 600, ...NUM }}>
                  {z.zeilen.some((l) => l.unbestimmt) ? UNBESTIMMT_WERT_LABEL : (z.summe === null ? "–" : `${n1Ist(z.summe)} h`)}</td>
              </tr>))}</tbody>
          </table>
          </Scrollbereich>
        </Card>
          </>}
          seite={<>
        <Card>
          {/* W71 S6: Mit CENTRIC_LOHNARTEN_EDITOR ändert die Regeln nur der Editor darunter (Serverweg mit Verlauf). */}
          <CardHead right={darf(sitz, "org.edit") && !lohnSchalter("lohnartenEditor") && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn size="sm" aria-expanded={regelnBearbeiten} onClick={() => setRegelnBearbeiten(!regelnBearbeiten)}>
              {regelnBearbeiten ? "Fertig" : "Regeln bearbeiten"}</Btn>
            {regelnBearbeiten && <Btn size="sm" onClick={akt.neueZuschlagsregel}>Regel hinzufügen</Btn>}</div>}>
            <span className="kartenkopf"><span className="symbolfeld klein a4"><Icon n="tarif" size={17} /></span>
              <span>Zuschlagsregeln<small>{(m.zuschlaege || []).filter((z) => z.aktiv).length} von {(m.zuschlaege || []).length} berücksichtigt</small></span></span></CardHead>
          <div style={{ padding: 22 }}>
            {/* Designreferenz 36: je Regel eine kompakte Zeile mit Prozent-Pille. Bearbeiten (nur org.edit) öffnet
                dieselben Felder wie bisher — dieselben Aufrufe setzeZuschlag/loescheZuschlag. */}
            {!regelnBearbeiten && (m.zuschlaege || []).map((z) => (
              <div key={z.id} className={`zuschlag-zeile${z.aktiv ? "" : " aus"}`}>
                <Icon n={z.aktiv ? "haken" : "x"} size={14} strokeWidth={2.2} />
                <span style={{ flex: 1, minWidth: 120, fontSize: 13.5, fontWeight: 560 }}>{z.name}</span>
                <span style={{ fontSize: 12.5, color: C.dim }}>{ZUSCHLAG_ANLASS[z.art] || z.art}{z.aktiv ? "" : " · nicht berücksichtigt"}</span>
                <span className="zuschlag-pille">{typeof z.prozent === "number" && Number.isFinite(z.prozent) ? `${z.prozent} %` : UNBESTIMMT_WERT_LABEL}</span>
              </div>))}
            {regelnBearbeiten && (m.zuschlaege || []).map((z) => (
              <div key={z.id} style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 11, flexWrap: "wrap" }}>
                {/* Vier Felder nebeneinander, ohne eine einzige Beschriftung:
                    Für das Auge trägt die Zeile ihren Namen im ersten Feld,
                    einer Vorlesesoftware sagt sie nur „Kontrollkästchen,
                    Eingabefeld, Auswahlfeld, Zahlenfeld". Jedes Feld nennt
                    deshalb die Regel, zu der es gehört. */}
                <input type="checkbox" checked={z.aktiv} disabled={!darf(sitz, "org.edit")}
                  aria-label={`Zuschlag ${z.name} berücksichtigen`}
                  onChange={(e) => akt.setzeZuschlag(z.id, "aktiv", e.target.checked)} />
                <Inp value={z.name} disabled={!darf(sitz, "org.edit")} style={{ flex: 1, minWidth: 160 }}
                  aria-label={`Bezeichnung des Zuschlags (${z.name})`}
                  onChange={(e) => akt.setzeZuschlag(z.id, "name", e.target.value)} />
                <Sel value={z.art} disabled={!darf(sitz, "org.edit")} style={{ width: 150 }}
                  aria-label={`Anlass des Zuschlags ${z.name}`}
                  onChange={(e) => akt.setzeZuschlag(z.id, "art", e.target.value)}>
                  {Object.entries(ZUSCHLAG_ANLASS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Sel>
                <Inp type="number" min={0} value={typeof z.prozent === "number" && Number.isFinite(z.prozent) ? z.prozent : ""}
                  placeholder={UNBESTIMMT_WERT_LABEL} disabled={!darf(sitz, "org.edit")} style={{ width: 96 }}
                  aria-label={`Zuschlag ${z.name} in Prozent`}
                  onChange={(e) => { const roh = String(e.target.value).trim(); if (roh === "") akt.setzeZuschlag(z.id, "prozent", null); else if (Number.isFinite(Number(roh)) && Number(roh) >= 0) akt.setzeZuschlag(z.id, "prozent", Number(roh)); }} />
                <span style={{ fontSize: 13, color: C.dimmer }}>%</span>
                {darf(sitz, "org.edit") && <Btn size="sm" kind="danger" onClick={() => akt.loescheZuschlag(z.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>}
              </div>))}
            <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 12, lineHeight: 1.5 }}>
              Der Zuschlagswert wird in Stunden ausgegeben: geleistete Stunden mal Prozentsatz. Die Umrechnung
              in Entgelt erfolgt in der Lohnabrechnung mit dem dort hinterlegten Stundensatz.
            </div>
          </div>
        </Card>
        <ZuschlagsregelnEditor key={`zr-${m.id}-${(m.zuschlaegeVerlauf || []).length}`} m={m} akt={akt} darf={darf(sitz, "org.edit")} />
          </>} />
      </>)}

      {reiter === "lohn" && (<>
        <Hinweisband ton="warn" titel="Lohnart 1200 (Mehrarbeit, Kontostand, vorläufig)" style={{ marginBottom: 18 }}>
          {MEHRARBEIT_ANNAHMEN_HINWEIS}
        </Hinweisband>
        {lohnSchalter("vierAugen") && darf(sitz, "org.edit") && <VierAugenKarte akt={akt} />}
        <Lohnausgabe sitz={sitz} ym={ym} akt={akt} onOeffneKlaerung={oeffneKlaerung} />
      </>)}
      {reiter === "stempel" && <StempelBefunde sitz={sitz} ym={ym} akt={akt} />}
      {reiter === "zeitkonten" && (<>
        <Hinweisband ton="warn" titel="Lohnart 1200 (Mehrarbeit, Kontostand, vorläufig)" style={{ marginBottom: 18 }}>
          {MEHRARBEIT_ANNAHMEN_HINWEIS}
        </Hinweisband>
        <ZeitkontenUebersicht sitz={sitz} ym={ym} akt={akt} />
      </>)}
      {reiter === "ausgleich" && (<>
        <Kennzahlen min={190} kacheln={[
          { label: "Über der Ausgleichsgrenze", wert: faellig.length, ton: faellig.length ? "warn" : "ok",
            hervor: faellig.length ? "warn" : undefined, sub: `Grenze ${n1(m.einstellungen.ausgleichGrenze || 40)} h` },
          { label: "Summe Überhang", wert: n1(faellig.reduce((a, z) => a + z.a.ueber, 0)), einheit: "h" },
          { label: "Entspricht Freischichten", wert: faellig.reduce((a, z) => a + Math.ceil(z.a.ueber / (z.a.mittel || 8)), 0) }]} />
        <Card>
          <CardHead>Konten mit Ausgleichsbedarf</CardHead>
          {faellig.length === 0
            ? <Leer titel="Alle Konten im Rahmen" text="Kein Stundenkonto liegt über der eingestellten Ausgleichsgrenze." />
            : faellig.map(({ p, a }) => (
              <div key={p.id} className="row" style={{ display: "flex", alignItems: "center", gap: 14,
                padding: "13px 22px", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 170 }}>
                  <div style={{ fontSize: 13.5 }}>{p.nachname}, {p.vorname}</div>
                  <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>
                    {sgn(a.kto)} h · {a.ueberHart > 0 ? `${n1(a.ueberHart)} h über der harten Grenze (${n1(a.hart)} h)` : a.ueber > 0 ? `${n1(a.ueber)} h über der Grenze` : "im Rahmen"}</div>
                </div>
                <Pill tone={a.ueberHart > 0 || a.kto > (a.grenze * 1.5) ? "danger" : "warn"}>{Math.ceil(a.ueber / (a.mittel || 8))} Freischichten</Pill>
                {darfEinheit(sitz, einheitAm(p, heute())) &&
                  <Btn size="sm" kind="primary" onClick={() => akt.oeffneAusgleich(p.id)}>Freischicht planen</Btn>}
              </div>))}
        </Card>
      </>)}
    </div>);
}
