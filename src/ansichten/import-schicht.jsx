/* ==========================================================================
   A2 — Schichtmodelle aus Datei importieren (Art `schichtzyklus`)

   Datei hochladen → Strukturvorschau und Prüfzeitraum → arbeitszeitrechtlich geprüfte Vorschau mit Wahl je Modell und je
   Zeile → ausdrückliche Bestätigung → Übernahme. Die Logik steht in src/lib/import-schicht-ablauf.js, der Transport in
   src/lib/import-schnittstelle.js; maßgeblich ist der Server (server/lib/import/schichtuebernahme.mjs). Diese Datei zeigt
   nur an.

   Keine Personendaten: Modelle erscheinen nur als „Modell #n“, Zuordnungen nur als Zeilennummer der Zuordnungstabelle
   (so liefert sie der Server). Ohne Inline-Stile und ohne Farbliterale (V4: nur Bausteine und Klassen).
   Barrierefrei: Zustände als Text, Fehler als role=alert, Ergebnis als role=status, jede Wahl mit Namen.
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, CardHead, Btn, Sel, Inp, Field, Pill, Kpi, KpiRow } from "../ui/bausteine.jsx";
import { Sheet } from "../ui/leisten.jsx";
import { IMPORT_ACCEPT, ImportFuss } from "./import-datei.jsx";
import { IMPORT_AUS_TEXT } from "../lib/import-schnittstelle.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { planhistorie } from "../speicher.js";
import { erzeugePlanhistorieAblauf, modelltabelle, PLAN_FELD_TEXT } from "../lib/import-planhistorie-ablauf.js";
import { erzeugeSchichtAblauf, SCHICHT_AKTION_TEXT, konfliktText, befundeText, zeitraumFehler } from "../lib/import-schicht-ablauf.js";

const datum = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join(".");
const anzahl = (n, ez, mz) => `${n} ${n === 1 ? ez : mz}`;

function Meldung({ z }) {
  return z.fehler ? <p role="alert">{z.fehler}</p> : null;
}

function Wahl({ z, a }) {
  return (
    <section aria-label="Datei wählen">
      <Meldung z={z} />
      <p>Excel-Datei (.xlsx, .xls) oder CSV/TSV-Datei mit einer Modelltabelle (Modell, Tag, Dienst; eine Zeile je Zyklustag, „-“ für frei)
        und optional einem zweiten Blatt mit Zuordnungen (Personalnummer, Modell, Beginn, Versatz). Die Datei wird nur zum Lesen an den Server
        gesendet und nicht gespeichert. Nichts wird übernommen, bevor du die geprüfte Vorschau ausdrücklich bestätigt hast.</p>
      <p><strong>Datenschutz (Art. 9 DSGVO):</strong> Bitte entfernen Sie vor dem Import Gesundheitsangaben, Abwesenheitsgründe und alle für die Schichtzuordnung entbehrlichen Spalten.</p>
      <Field label="Datei mit Schichtmodellen">
        <input type="file" accept={IMPORT_ACCEPT} disabled={z.laeuft}
          onChange={(e) => { const d = e.target.files && e.target.files[0]; e.target.value = ""; if (d) a.hochladen(d); }} />
      </Field>
      {z.laeuft && <p role="status">Datei wird gelesen …</p>}
    </section>);
}

function Struktur({ an }) {
  const zy = (an && an.zyklen) || [];
  const zu = an && an.zuordnungen;
  const unbekanntZeilen = an && an.unbekannteBezeichnungen ? an.unbekannteBezeichnungen.flatMap((u) => u.zeilen) : [];
  return (
    <Card role="region" aria-label="Erkannte Schichtmodelle">
      <CardHead right={<Pill tone={zy.some((x) => !x.pruefbar) ? "warn" : "ok"}>{anzahl(an ? an.zyklenGesamt : 0, "Modell", "Modelle")}</Pill>}>Erkannte Schichtmodelle</CardHead>
      {(an && an.fehlendePflicht && an.fehlendePflicht.length > 0) && <p role="alert">Es fehlen Spalten der Modelltabelle: {an.fehlendePflicht.join(", ")}.</p>}
      <ul>{zy.map((m) => (
        <li key={m.nr}>Modell #{m.nr}: {anzahl(m.laenge, "Tag", "Tage")}, {anzahl(m.dienste, "Dienst", "Dienste")}{m.pruefbar ? "" : " — fehlerhaft, wird nicht übernommen"}</li>))}</ul>
      {zu ? <p>Zuordnungstabelle: {anzahl(zu.gesamt, "Zeile", "Zeilen")}, davon {zu.uebernehmbar ?? 0} ohne Fehler und Konflikt, {anzahl(zu.personen ?? 0, "Person", "Personen")}.</p>
        : <p>Keine Zuordnungstabelle: Es werden nur Modelle angelegt.</p>}
      {an && an.unbekannteBezeichnungen && an.unbekannteBezeichnungen.length > 0
        && <p>Unbekannte Dienstbezeichnungen: {an.unbekannteBezeichnungen.length} (Zeilen {unbekanntZeilen.slice(0, 20).join(", ")}{unbekanntZeilen.length > 20 ? ` und ${unbekanntZeilen.length - 20} weitere` : ""}).</p>}
    </Card>);
}

function Zeitraum({ z, a }) {
  const f = zeitraumFehler(z.von, z.bis);
  const an = z.analyse;
  const pflichtFehlt = !!(an && an.fehlendePflicht && an.fehlendePflicht.length > 0);
  const keinPruefbares = !!(an && Array.isArray(an.zyklen) && !an.zyklen.some((m) => m.pruefbar));
  return (
    <section aria-label="Prüfzeitraum">
      <Meldung z={z} />
      <Struktur an={an} />
      <p>Die Modelle und Zuordnungen werden für den Prüfzeitraum mit den Regeln des Betriebs geprüft (Ruhezeit, Dienste und Nachtdienste
        in Folge, Pause, Tagesgrenze, Ersatzruhetag, freie Sonntage, Schutzvorschriften). Ein Beginn außerhalb des Zeitraums wird nicht übernommen.</p>
      <Field label="Prüfzeitraum von">
        <Inp type="date" value={z.von} disabled={z.laeuft} onChange={(e) => a.zeitraumSetzen(e.target.value, z.bis)} />
      </Field>
      <Field label="Prüfzeitraum bis">
        <Inp type="date" value={z.bis} disabled={z.laeuft} onChange={(e) => a.zeitraumSetzen(z.von, e.target.value)} />
      </Field>
      {f && <p role="alert">{f}</p>}
      <p>
        <Btn kind="quiet" disabled={z.laeuft} onClick={() => a.verwerfen()}>Andere Datei wählen</Btn>{" "}
        <Btn kind="primary" disabled={z.laeuft || !!f || pflichtFehlt || keinPruefbares} onClick={() => a.pruefen()}>Prüfen und Vorschau erstellen</Btn>
      </p>
      {z.laeuft && <p role="status">Prüfung läuft …</p>}
    </section>);
}

function WahlFeld({ label, eintrag, z, onWahl }) {
  return (
    <Sel aria-label={label} value={eintrag.wahl} disabled={z.laeuft || eintrag.erlaubt.length < 2} onChange={(e) => onWahl(e.target.value)}>
      {eintrag.erlaubt.map((x) => <option key={x} value={x}>{SCHICHT_AKTION_TEXT[x] || x}</option>)}
    </Sel>);
}

function Vorschau({ z, a }) {
  const d = z.vorschau || {};
  const p = (d.vorschau && d.vorschau.pruefung) || { modelle: [], zuordnungen: [] };
  const zl = d.zaehler || {};
  return (
    <section aria-label="Geprüfte Vorschau">
      <Meldung z={z} />
      <p>Geprüft für {d.vorschau && d.vorschau.zeitraum ? `${datum(d.vorschau.zeitraum.von)} bis ${datum(d.vorschau.zeitraum.bis)}` : "—"}. {d.hinweis}</p>
      <KpiRow min={150}>
        <Kpi label="Modelle neu" value={zl.modelleNeu ?? 0} tone="ok" />
        <Kpi label="Modelle vorhanden" value={zl.modelleVorhanden ?? 0} />
        <Kpi label="Zuordnungen neu" value={zl.zuordnungenNeu ?? 0} tone="ok" />
        <Kpi label="Noch klären" value={zl.zuordnungenKlaeren ?? 0} tone={zl.zuordnungenKlaeren ? "warn" : "ok"} />
      </KpiRow>
      <Card role="region" aria-label="Schichtmodelle">
        <CardHead>Schichtmodelle</CardHead>
        <ul>{(p.modelle || []).map((m) => (
          <li key={m.nr}>
            <strong>Modell #{m.nr}</strong> ({anzahl(m.laenge, "Tag", "Tage")}{m.vorhanden ? ", im Betrieb schon vorhanden" : ""}) — Befunde: {befundeText(m.befunde, m.befundeGesamt)}
            {(m.konflikte || []).length > 0 && <> — {m.konflikte.map(konfliktText).join(", ")}</>}{" "}
            <WahlFeld label={`Wahl für Modell ${m.nr}`} eintrag={m} z={z} onWahl={(w) => a.modellWaehlen(m.nr, w)} />
          </li>))}</ul>
      </Card>
      {(p.zuordnungen || []).length > 0 && (
        <Card role="region" aria-label="Zuordnungen">
          <CardHead>Zuordnungen (Zeilen der Zuordnungstabelle)</CardHead>
          <ul>{(p.zuordnungen || []).map((r) => (
            <li key={r.datensatz}>
              <strong>Zeile {r.datensatz}</strong>{r.modellNr ? ` → Modell #${r.modellNr}` : ""} — Befunde: {befundeText(r.befunde, r.befundeGesamt)}
              {(r.fehler || []).length > 0 && <> — Fehler: {r.fehler.join(", ")}</>}
              {(r.konflikte || []).length > 0 && <> — {r.konflikte.map(konfliktText).join(", ")}</>}{" "}
              <WahlFeld label={`Wahl für Zeile ${r.datensatz}`} eintrag={r} z={z} onWahl={(w) => a.zeileWaehlen(r.datensatz, w)} />
            </li>))}</ul>
        </Card>)}
      <p>
        <label>
          <input type="checkbox" checked={z.bestaetigt} disabled={z.laeuft || !d.bereit} onChange={(e) => a.bestaetigtSetzen(e.target.checked)} />{" "}
          Ich habe die geprüfte Vorschau gesehen und möchte genau diese Schichtmodelle und Zuordnungen jetzt übernehmen.
        </label>
      </p>
      {!d.bereit && <p role="status">Es gibt nichts zu übernehmen. Bitte Wahlen oder Prüfzeitraum ändern.</p>}
      <p>
        <Btn kind="quiet" disabled={z.laeuft} onClick={() => a.zurueck()}>Zeitraum ändern</Btn>{" "}
        <Btn kind="primary" disabled={z.laeuft || !d.bereit || !z.bestaetigt} onClick={() => a.uebernehmen()}>Jetzt übernehmen</Btn>
      </p>
      {z.laeuft && <p role="status">Wird berechnet …</p>}
    </section>);
}

function Fertig({ z, nachUebernahme, onClose }) {
  const e = z.ergebnis || {};
  return (
    <section aria-label="Ergebnis">
      <p role="status">Übernommen: {anzahl(e.modelleNeu || 0, "Schichtmodell", "Schichtmodelle")} neu, {anzahl(e.zuordnungenNeu || 0, "Zuordnung", "Zuordnungen")} für {anzahl(e.personen || 0, "Person", "Personen")};
        {" "}{anzahl(e.zuordnungenKlaeren || 0, "Zeile", "Zeilen")} noch zu klären, {e.zuordnungenUebersprungen || 0} übersprungen.{e.planFristNichtUebernommen ? ` ${anzahl(e.planFristNichtUebernommen, "Eintrag", "Einträge")} vor dem Beginn der Aufbewahrungsfrist ${e.planFristNichtUebernommen === 1 ? "wurde" : "wurden"} wegen der Plandatenfrist nicht übernommen.` : ""}</p>
      <p><Btn kind="primary" onClick={() => { if (nachUebernahme) nachUebernahme(e); if (onClose) onClose(); }}>Fertig</Btn></p>
    </section>);
}

/** Reine Anzeige zu einem Zustand des Ablaufs (auch ohne React-Zustand renderbar). */
export function ImportSchichtAnsicht({ z, a, onClose, nachUebernahme }) {
  return (<>
    {z.schritt === "wahl" && <Wahl z={z} a={a} />}
    {z.schritt === "zeitraum" && <Zeitraum z={z} a={a} />}
    {z.schritt === "vorschau" && <Vorschau z={z} a={a} />}
    {z.schritt === "fertig" && <Fertig z={z} nachUebernahme={nachUebernahme} onClose={onClose} />}
  </>);
}

/* ---------------- IMP-7: Alte Dienstpläne auf wiederkehrende Muster auswerten (nur lesend) ----------------
   Datei (Personalnummer, Datum, Dienst) → erkannte Muster und Ergebnis je Person → Zeitraum wählen → Vorschau. Nichts wird
   gespeichert oder an vorhandenen Plänen geändert. Logik: src/lib/import-planhistorie-ablauf.js. Namen stammen aus dem
   Bestand des Browsers; der Server nennt nur Kennungen. */
const ERGEBNIS_TEXT = { "kein-muster": "kein wiederkehrendes Muster", "zu-wenig-daten": "zu wenig Daten" };

function HistorieWahl({ z, a }) {
  return (
    <section aria-label="Datei wählen">
      <p>Excel- oder CSV/TSV-Datei mit den Spalten Personalnummer, Datum und Dienst (eine Zeile je Person und Tag; „-“ für frei).
        Ausgewertet werden nur vergangene Tage. {auswertungAn("planhistorieArchiv") && auswertungAn("planmusterImport")
          ? "Gespeichert wird nur, wenn du es ausdrücklich wählst; kein vorhandener Plan wird verändert."
          : "Nichts wird gespeichert und kein vorhandener Plan verändert."}</p>
      <p><strong>Datenschutz (Art. 9 DSGVO):</strong> Bitte entfernen Sie vor dem Import Gesundheitsangaben, Abwesenheitsgründe und alle für die Schichtzuordnung entbehrlichen Spalten.</p>
      <Field label="Datei mit alten Dienstplänen">
        <input type="file" accept={IMPORT_ACCEPT} disabled={z.laeuft}
          onChange={(e) => { const d = e.target.files && e.target.files[0]; e.target.value = ""; if (d) a.hochladen(d); }} />
      </Field>
    </section>);
}

function Spalten({ z, a }) {
  return (
    <Card role="region" aria-label="Spalten zuordnen">
      <CardHead>Spalten zuordnen</CardHead>
      {z.fehlendePflicht.length > 0 && <p role="alert">Bitte zuordnen: {z.fehlendePflicht.map((f) => PLAN_FELD_TEXT[f] || f).join(", ")}.</p>}
      {Object.entries(PLAN_FELD_TEXT).map(([feld, text]) => (
        <Field key={feld} label={text}>
          <Sel value={z.zuordnung[feld] ?? ""} disabled={z.laeuft} onChange={(e) => a.zuordnen(feld, e.target.value)}>
            <option value="">— nicht zugeordnet —</option>
            {z.spalten.map((s) => <option key={s.index} value={s.index}>{s.kopf || `Spalte ${s.index + 1}`}</option>)}
          </Sel>
        </Field>))}
    </Card>);
}

function Muster({ e, personen }) {
  const name = new Map((personen || []).map((p) => [String(p.id), [p.vorname, p.nachname].filter(Boolean).join(" ") || p.name]));
  const wer = (p) => (p.personId !== null && name.get(p.personId)) || `Person ${p.nr} der Datei${p.imBetrieb ? "" : " (nicht im Betrieb)"}`;
  const za = e.zaehler || {};
  const gruppen = Array.isArray(e.gruppen) ? e.gruppen : [];
  const ePersonen = Array.isArray(e.personen) ? e.personen : [];
  return (<>
    <KpiRow min={150}>
      <Kpi label="Personen" value={za.personen ?? 0} />
      <Kpi label="Mit Muster" value={za.mitMuster ?? 0} tone="ok" />
      <Kpi label="Ohne Muster" value={(za.keinMuster ?? 0) + (za.zuWenigDaten ?? 0)} tone={(za.keinMuster ?? 0) + (za.zuWenigDaten ?? 0) ? "warn" : "ok"} />
      <Kpi label="Ausgewertete Tage" value={za.tageAusgewertet ?? 0} />
    </KpiRow>
    <p>Nicht ausgewertet: {za.fehlerhaft ?? 0} fehlerhafte {za.fehlerhaft === 1 ? "Zeile" : "Zeilen"}, {anzahl(za.zukunft ?? 0, "Zeile", "Zeilen")} ab heute, {za.ausserhalbZeitraum ?? 0} außerhalb des Zeitraums,
      {" "}{za.widerspruch ?? 0} widersprüchliche {za.widerspruch === 1 ? "Tag" : "Tage"}. Unbekannte Dienstkürzel: {e.unbekannteDienste ?? 0}.</p>
    <Card role="region" aria-label="Erkannte Muster">
      <CardHead right={<Pill tone={gruppen.length ? "ok" : "warn"}>{za.gruppen ?? gruppen.length} Muster</Pill>}>Erkannte Muster</CardHead>
      {!gruppen.length && <p>Kein wiederkehrendes Muster erkannt.</p>}
      <ul>{gruppen.map((g) => (
        <li key={g.nr}><strong>Muster {g.nr}</strong> ({anzahl(g.laenge, "Tag", "Tage")}, {anzahl(g.personen, "Person", "Personen")}): {(g.kuerzel || []).map((k) => (k === "-" ? "frei" : k)).join(" · ")}
          {g.mitAbweichungen ? ` — ${g.abweichungenGesamt} abweichende ${g.abweichungenGesamt === 1 ? "Tag" : "Tage"}` : ""}{g.modellFaehig ? "" : " — enthält unbekannte Kürzel, nicht übernehmbar"}</li>))}</ul>
    </Card>
    <Card role="region" aria-label="Ergebnis je Person">
      <CardHead>Ergebnis je Person</CardHead>
      <ul>{ePersonen.map((p) => (
        <li key={p.nr}><strong>{wer(p)}</strong>: {p.ergebnis === "muster" ? `Muster ${p.gruppe}, ${Math.round(p.uebereinstimmung * 100)} % Übereinstimmung` : ERGEBNIS_TEXT[p.ergebnis]}
          {p.von ? `, ${datum(p.von)} bis ${datum(p.bis)}` : ""}{p.luecken ? `, ${p.luecken} unbekannte ${p.luecken === 1 ? "Tag" : "Tage"}` : ""}
          {p.abweichungen ? ` — abweichend u. a. ${(p.abweichungstage || []).map(datum).join(", ")}` : ""}</li>))}</ul>
      {e.personenGesamt > ePersonen.length && <p>Angezeigt werden {ePersonen.length} von {e.personenGesamt} Personen.</p>}
    </Card>
  </>);
}

/** Reine Anzeige zu einem Zustand des Ablaufs (auch ohne React-Zustand renderbar). */
export function ImportPlanhistorieAnsicht({ z, a, personen, onModelle }) {
  const tabelle = z.ergebnis ? modelltabelle(z.ergebnis.gruppen) : "";
  return (<>
    {z.fehler && <p role="alert">{z.fehler}</p>}
    {z.schritt === "wahl" && <HistorieWahl z={z} a={a} />}
    {z.schritt === "ergebnis" && (<>
      {/* Eine falsche Datei (keine Tabelle, falsche Spalten) ließ nur „Zurück“ und damit den Weg über zwei Blätter zurück. */}
      <p><Btn kind="quiet" disabled={z.laeuft} onClick={() => a.verwerfen()}>Andere Datei wählen</Btn></p>
      <Spalten z={z} a={a} />
      {z.ergebnis && (<>
        <Card role="region" aria-label="Zeitraum wählen">
          <CardHead>Zeitraum wählen</CardHead>
          <Field label="Von"><Inp type="date" value={z.von} disabled={z.laeuft} onChange={(e) => a.zeitraumSetzen(e.target.value, z.bis)} /></Field>
          <Field label="Bis"><Inp type="date" value={z.bis} disabled={z.laeuft} onChange={(e) => a.zeitraumSetzen(z.von, e.target.value)} /></Field>
          <p><Btn disabled={z.laeuft} onClick={() => a.zeitraumAuswerten()}>Zeitraum auswerten</Btn></p>
          {z.zeitraum && <p role="status">Ausgewertet: {datum(z.zeitraum.von)} bis {datum(z.zeitraum.bis)}.</p>}
        </Card>
        <Muster e={z.ergebnis} personen={personen} />
        {tabelle && onModelle && <p><Btn kind="primary" disabled={z.laeuft}
          onClick={() => onModelle(new File([tabelle], "erkannte-muster.csv", { type: "text/csv" }))}>Muster als Schichtmodelle prüfen</Btn></p>}
      </>)}
    </>)}
    {z.laeuft && <p role="status">Wird ausgewertet …</p>}
  </>);
}

/* ---------------- 1B: gespeicherte historische Dienstpläne, nur lesend (Speichern und Löschen über /api/planhistorie) ---------------- */
export const dienstText = (k) => (k === "-" ? "frei" : k === "?" ? "nicht übernommen" : k);

/** Löschen erst nach der zweiten Bestätigung. */
function Loeschen({ text, onJa, disabled }) {
  const [sicher, setSicher] = useState(false);
  if (!sicher) return <Btn kind="quiet" disabled={disabled} onClick={() => setSicher(true)}>{text}</Btn>;
  return (<>
    <Btn disabled={disabled} onClick={() => { setSicher(false); onJa(); }}>Endgültig löschen</Btn>{" "}
    <Btn kind="quiet" onClick={() => setSicher(false)}>Abbrechen</Btn>
  </>);
}

/** Reine Anzeige (auch ohne React-Zustand renderbar). */
export function PlanhistorieListe({ eintraege, personen, onLoeschen, laeuft }) {
  const namen = new Map((personen || []).map((p) => [String(p.id), [p.vorname, p.nachname].filter(Boolean).join(" ") || p.name]));
  if (!Array.isArray(eintraege) || !eintraege.length) return <p>Noch keine historischen Pläne gespeichert.</p>;
  return (<ul>{eintraege.map((e) => (
    <li key={e.id}>
      <strong>{datum(e.von)} bis {datum(e.bis)}</strong>, importiert am {datum(e.angelegtAm)}. Aufbewahrung prüfen ab {datum(e.pruefTermin)}
      {e.pruefFaellig ? " (Prüftermin erreicht)" : ""}.{" "}
      {onLoeschen && <Loeschen text="Eintrag löschen" disabled={laeuft} onJa={() => onLoeschen({ id: e.id })} />}
      <ul>{(e.personen || []).map((p) => (
        <li key={p.personId}>
          <details>
            <summary>{namen.get(p.personId) || "Person ohne Namen im Bestand"} ({anzahl((p.tage || []).length, "Tag", "Tage")})</summary>
            <ul>{(p.tage || []).map(([d, k]) => <li key={d}>{datum(d)}: {dienstText(k)}</li>)}</ul>
            {onLoeschen && <Loeschen text="Tage dieser Person löschen" disabled={laeuft} onJa={() => onLoeschen({ id: e.id, personId: p.personId })} />}
          </details>
        </li>))}</ul>
    </li>))}</ul>);
}

export function PlanhistorieArchiv({ personen, auftrag, dienst = planhistorie }) {
  const [eintraege, setEintraege] = useState(null);
  const [monate, setMonate] = useState(24);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const aktiv = useRef(true);
  const sendetRef = useRef(false);
  const laden = useCallback(async () => {
    try {
      const d = await dienst();
      if (!aktiv.current) return;
      setEintraege(d && Array.isArray(d.eintraege) ? d.eintraege : []);
      if (d && d.aufbewahrung && Number.isInteger(d.aufbewahrung.monate)) setMonate(d.aufbewahrung.monate);
    } catch (e) {
      if (aktiv.current) setMeldung({ fehler: true, text: (e && e.message) || "Die historischen Pläne sind gerade nicht verfügbar." });
    }
  }, [dienst]);
  useEffect(() => {
    aktiv.current = true;
    laden();
    return () => { aktiv.current = false; };
  }, [laden]);
  const senden = async (rumpf, erfolg) => {
    if (sendetRef.current || laeuft) return;
    sendetRef.current = true;
    setLaeuft(true); setMeldung(null);
    try {
      const d = await dienst(rumpf);
      if (aktiv.current) setMeldung({ text: erfolg(d) });
      await laden();
    } catch (e) {
      const speicherAus = rumpf && rumpf.aktion === "speichern" && e && e.status === 404
        && e.code === "NICHT_GEFUNDEN" && /Gibt es nicht/i.test(String(e.message || ""));
      if (aktiv.current) setMeldung({
        fehler: true,
        text: speicherAus
          ? "Das Speichern historischer Pläne ist derzeit nicht freigeschaltet (Dateiimport und Musteranalyse erforderlich). Lesen und Löschen bleiben möglich."
          : ((e && e.message) || "Die historischen Pläne sind gerade nicht verfügbar."),
      });
    } finally {
      sendetRef.current = false;
      if (aktiv.current) setLaeuft(false);
    }
  };
  return (
    <Card role="region" aria-label="Gespeicherte historische Pläne">
      <CardHead>Gespeicherte historische Pläne</CardHead>
      <p>Nur zur Ansicht. Sie ändern keine Soll- oder Ist-Zeiten, Konten, Urlaubsstände oder Abschlüsse. Die Aufbewahrung von
        {` ${monate}`} Monaten ist vorläufig; es wird nichts automatisch gelöscht.</p>
      {meldung && <p role={meldung.fehler ? "alert" : "status"}>{meldung.text}</p>}
      {eintraege === null && !meldung && <p role="status">Wird geladen …</p>}
      {auftrag && (auswertungAn("planmusterImport")
        ? <p><Btn disabled={laeuft} onClick={() => senden({ aktion: "speichern", ...auftrag },
          (d) => `Gespeichert: ${anzahl(d.zaehler.tage, "Tag", "Tage")} von ${anzahl(d.zaehler.personen, "Person", "Personen")}. Nicht gespeichert, weil nicht eindeutig zugeordnet: ${d.zaehler.ohneZuordnung}.`)}>
          {datum(auftrag.von)} bis {datum(auftrag.bis)} getrennt speichern</Btn></p>
        : <p role="status">Das Speichern historischer Pläne ist derzeit nicht freigeschaltet (Dateiimport und Musteranalyse erforderlich). Lesen und Löschen bleiben möglich.</p>)}
      {eintraege && <PlanhistorieListe eintraege={eintraege} personen={personen} laeuft={laeuft}
        onLoeschen={(was) => senden({ aktion: "loeschen", ...was }, (d) => `Gelöscht: ${anzahl(d.entfernt, "Tag", "Tage")}.`)} />}
    </Card>);
}

/** Blatt mit Ablauf. `onClose` führt zurück zum Schichtmodell-Import. */
export function ImportPlanhistorie({ schnittstelle, personen, onClose, onModelle }) {
  const a = useMemo(() => erzeugePlanhistorieAblauf(schnittstelle), [schnittstelle]);
  const [z, setZ] = useState(a.zustand());
  useEffect(() => a.abonnieren(setZ), [a]);
  const zurueck = () => { a.verwerfen(); onClose(); };
  return (
    <Sheet open onClose={zurueck} titel="Alte Dienstpläne auswerten" width={900}>
      <ImportPlanhistorieAnsicht z={z} a={a} personen={personen}
        onModelle={onModelle && ((datei) => { a.verwerfen(); onModelle(datei); })} />
      {auswertungAn("planhistorieArchiv") && <PlanhistorieArchiv personen={personen}
        auftrag={z.zeitraum && !z.laeuft ? { vorgang: z.vorgang, ...z.zeitraum } : null} />}
      <p><Btn kind="quiet" onClick={zurueck}>Zurück</Btn></p>
    </Sheet>);
}

/** Blatt mit Ablauf. `schnittstelle` kommt aus erzeugeImportSchnittstelle() (im Test: Testdouble). */
export function ImportSchicht({ schnittstelle, onClose, nachUebernahme, personen }) {
  const a = useMemo(() => erzeugeSchichtAblauf(schnittstelle), [schnittstelle]);
  const [z, setZ] = useState(a.zustand());
  useEffect(() => a.abonnieren(setZ), [a]);
  /* IMP-7: Musteranalyse alter Pläne; erkannte Muster gehen als Modelltabelle in denselben geprüften Ablauf. */
  const [historie, setHistorie] = useState(false);
  if (!auswertungAn("importAktiv"))
    return <Sheet open onClose={onClose} titel="Schichtmodelle aus Datei importieren" width={900}>
      <p role="status">{IMPORT_AUS_TEXT}</p>
      <p><Btn kind="quiet" onClick={onClose}>Schließen</Btn></p>
    </Sheet>;
  if (historie)
    return <ImportPlanhistorie schnittstelle={schnittstelle} personen={personen} onClose={() => setHistorie(false)}
      onModelle={(datei) => { setHistorie(false); a.hochladen(datei); }} />;
  const schliessen = () => { const r = a.beenden(); if (!r.zu) return; onClose(); if (r.neuLaden && nachUebernahme) nachUebernahme(); };
  return (
    <Sheet open onClose={schliessen} titel="Schichtmodelle aus Datei importieren" width={900} erledigt={z.schritt === "fertig"}>
      <ImportSchichtAnsicht z={z} a={a} onClose={onClose} nachUebernahme={nachUebernahme} />
      {z.schritt === "wahl" && !z.laeuft && auswertungAn("planmusterImport")
        && <p><Btn kind="quiet" onClick={() => setHistorie(true)}>Alte Dienstpläne auf Muster auswerten</Btn></p>}
      <ImportFuss z={z} onSchliessen={schliessen} />
    </Sheet>);
}
