/* § 34a GewO (Betreiberentscheidung 12.12.2026): Bedienweg der Leitung — Dienstarten einordnen, Nachweise pflegen,
   Bestandsprüfung lesen und die verbindliche Prüfung bewusst aktivieren. Regeln: server/lib/s34a.mjs. */
import { useMemo, useState } from "react";
import { s34aAktiv, s34aEinrichten, s34aEinordnung, s34aNachweise, S34A_ARTEN, S34A_MARKEN, S34A_MIT_FUNDSTELLE,
  S34A_SACHKUNDE_TAETIGKEITEN } from "../../server/lib/s34a.mjs";
import { s34aBestand } from "../../server/lib/s34a-bestand.mjs";
import { imDienst, qualGueltig } from "../../server/lib/fachpruefung.mjs";
import { heute, fDatum } from "../lib/datum.js";
import { DEMO_34A_TESTFALL } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { Card, CardHead, Btn, Inp, Sel, Pill } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { C } from "../farben.js";

const SPALTE = { zuverlaessigkeit: "Zuverlässigkeit (behördlich bestätigt)", unterrichtung: "Unterrichtung", sachkunde: "Sachkundeprüfung",
  gleichUnterrichtung: "Gleichwertig / Ausnahme: Unterrichtung", gleichSachkunde: "Gleichwertig / Ausnahme: Sachkunde" };
const text = { fontSize: 13, color: C.dim, lineHeight: 1.55 };
const block = { padding: "0 22px 18px" };

function Nachweis({ m, p, marke, pflege, akt }) {
  const q = m.qualifikationen.find((x) => x.s34a === marke);
  const eintrag = q && (p.qualNachweise || []).find((x) => x.qualId === q.id);
  const [fundstelle, setFundstelle] = useState((eintrag && eintrag.datei) || "");
  if (!q) return <span style={text}>Nachweisart fehlt</span>;
  const gilt = s34aNachweise(m, p, (id) => qualGueltig(m, p, id, heute()))[marke];
  const hat = (p.qualifikationen || []).includes(q.id);
  const bezeichnung = `${SPALTE[marke]} · ${p.vorname} ${p.nachname}`;
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <Pill size="sm" tone={gilt ? "ok" : "warn"}>{gilt ? "liegt vor" : hat ? "nicht gültig" : "fehlt"}</Pill>
      {pflege && S34A_MIT_FUNDSTELLE.includes(marke) && !gilt && (
        <Inp value={fundstelle} onChange={(e) => setFundstelle(e.target.value)} placeholder="Art / Fundstelle"
          aria-label={`Fundstelle: ${bezeichnung}`} style={{ width: 150 }} />)}
      {pflege && (q.gueltigMonate && !q.nurStatus
        ? <Btn size="sm" onClick={() => { if (!hat) akt.setzeS34aNachweis(p.id, q.id, true, ""); akt.oeffneNachweis(p.id, q.id); }}
            aria-label={`Pflegen: ${bezeichnung}`}>Pflegen</Btn>
        : <Btn size="sm" kind={gilt ? "quiet" : "plain"} aria-label={`${gilt ? "Entfernen" : "Erfassen"}: ${bezeichnung}`}
            disabled={!gilt && S34A_MIT_FUNDSTELLE.includes(marke) && !fundstelle.trim()}
            onClick={() => akt.setzeS34aNachweis(p.id, q.id, !gilt, fundstelle.trim())}>{gilt ? "Entfernen" : "Erfassen"}</Btn>)}
    </span>);
}

function Bestand({ bericht }) {
  return (
    <div>
      <div style={{ ...text, marginBottom: 8 }}>
        Ab heute bis {fDatum(bericht.bis)} und spätere ausdrückliche Einteilungen: <b>{bericht.einteilungen}</b> {bericht.einteilungen === 1 ? "Einteilung" : "Einteilungen"}{" "}
        von <b>{bericht.personen.length}</b> {bericht.personen.length === 1 ? "Person" : "Personen"} ohne erforderlichen Nachweis.
        {bericht.offeneDienstarten.length > 0 && ` Noch nicht eingeordnet (gelten als Bewachungsaufgabe): ${bericht.offeneDienstarten.join(", ")}.`}
      </div>
      {bericht.personen.length > 0 && (
        <Scrollbereich label="Bestandsprüfung § 34a, Tabelle der Einteilungen ohne Nachweis">
          <table className="raster raster-stapel" style={{ minWidth: 640 }}>
            <thead><tr>{["Person", "Wo", "Zeitraum", "Es fehlt"].map((h) => <th key={h} style={{ textAlign: "left" }}>{h}</th>)}</tr></thead>
            <tbody>{bericht.personen.map((x) => (
              <tr key={x.personId}>
                <td>{x.name}</td>
                <td data-label="Wo" style={text}>{[...x.einheiten, ...x.dienstarten].join(" · ")}</td>
                <td data-label="Zeitraum" style={text}>{fDatum(x.erster)} bis {fDatum(x.letzter)} ({x.anzahl}{x.abwesend ? `, davon ${x.abwesend} mit Abwesenheit` : ""})</td>
                <td data-label="Es fehlt" style={text}>{x.fehlt.join("; ")}</td>
              </tr>))}</tbody>
          </table>
        </Scrollbereich>)}
    </div>);
}

export function Bewachung34a({ sitz, akt }) {
  const m = sitz.mandant;
  const aktiv = s34aAktiv(m);
  const pflege = darf(sitz, "org.edit");
  const [bestandOffen, setBestandOffen] = useState(false);
  const [geprueft, setGeprueft] = useState(false);
  /* Vor der Aktivierung pflegt die Leitung mit denselben Nachweisarten, die die Aktivierung nutzt. */
  const sicht = useMemo(() => (aktiv ? m : s34aEinrichten(m)), [m, aktiv]);
  const artenFehlen = S34A_MARKEN.some((k) => !(m.qualifikationen || []).some((q) => q.s34a === k));
  const bericht = useMemo(() => (bestandOffen ? s34aBestand(m, heute()) : null), [m, bestandOffen]);
  const personen = (m.personen || []).filter((p) => imDienst(p, heute()));
  const testfaelle = personen.filter((p) => String(p.notiz || "").startsWith(DEMO_34A_TESTFALL));
  const pauschal = (m.qualifikationen || []).filter((q) => q.harteSperre && sicht.qualifikationen.some((x) => x.id === q.id && x.s34a));

  return (
    <Card style={{ marginBottom: 16 }}>
      <CardHead right={<Pill size="sm" tone={aktiv ? "ok" : "warn"}>{aktiv ? "verbindliche Prüfung aktiv" : "nicht aktiv"}</Pill>}>
        § 34a GewO — Bewachungsaufgaben</CardHead>
      <div style={block}>
        <div style={text}>
          {aktiv
            ? "Eine neue Einteilung zu einer Bewachungsaufgabe ohne erforderlichen Nachweis wird abgewiesen. Bestehende Einteilungen, Personalanlage und andere Tätigkeiten bleiben möglich."
            : "Noch wird nichts gesperrt. Zuerst Dienstarten einordnen und Nachweise erfassen, dann die Bestandsprüfung lesen und die Prüfung bewusst aktivieren. Vorhandene Pläne werden dabei nicht gesperrt."}
          {" "}CENTRIC entscheidet nicht über Zuverlässigkeit oder Gleichwertigkeit, sondern hält fest, was der Betrieb nachweist.
          {!pflege && " Ändern kann das nur die Leitung."}
          {testfaelle.length > 0 && (
            <>
              <p><b>Zum Ausprobieren (erfundene Testdaten):</b></p>
              <ul>
                {testfaelle.map((p) => (
                  <li key={p.id}>{p.vorname} {p.nachname} — {p.notiz.slice(DEMO_34A_TESTFALL.length).trim()}</li>))}
              </ul>
            </>)}
        </div>
      </div>
      {artenFehlen && (aktiv || pflege) && (
        <div style={block}>
          <div style={{ ...text, marginBottom: 8 }}>Die Nachweisarten sind noch nicht vollständig angelegt. Damit lassen sich die
            Nachweise erfassen, auch gleichwertige und Ausnahmen.</div>
          {pflege && <Btn size="sm" onClick={akt.legeS34aArtenAn}>Nachweisarten anlegen</Btn>}
        </div>)}

      <div style={block}>
        <b style={{ fontSize: 13.5 }}>Dienstarten einordnen</b>
        <div style={{ ...text, margin: "4px 0 8px" }}>
          Sachkunde verlangt das Gesetz nur für bestimmte Tätigkeiten (§ 34a Abs. 1a Satz 2 GewO): {S34A_SACHKUNDE_TAETIGKEITEN.join("; ")}.
        </div>
        {(m.dienstarten || []).filter((d) => !d.archiviert).map((d) => {
          const e = s34aEinordnung(d);
          return (
            <div key={d.id} style={{ display: "flex", gap: "6px 12px", alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
              <span style={{ fontSize: 13.5, flex: "0 0 220px", maxWidth: "100%" }}>{d.name}</span>
              <Sel value={d.s34a || ""} disabled={!pflege} aria-label={`Einordnung der Dienstart ${d.name}`}
                style={{ flex: "1 1 320px", minWidth: 0, maxWidth: 480, width: "100%" }}
                onChange={(ev) => akt.setzeS34aEinordnung(d.id, ev.target.value)}>
                <option value="">{e.art === "keine" ? "nicht eingeordnet (Rufbereitschaft: keine Prüfung)" : "nicht eingeordnet (gilt als Bewachungsaufgabe)"}</option>
                {Object.entries(S34A_ARTEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Sel>
            </div>);
        })}
      </div>

      {pflege && !artenFehlen && (
        <div style={block}>
          <b style={{ fontSize: 13.5 }}>Nachweise je Person</b>
          <Scrollbereich label="Nachweise nach § 34a je Person">
            <table className="raster raster-stapel" style={{ minWidth: 760 }}>
              <thead><tr>{["Person", ...S34A_MARKEN.map((k) => SPALTE[k])].map((h) => <th key={h} style={{ textAlign: "left" }}>{h}</th>)}</tr></thead>
              <tbody>{personen.map((p) => (
                <tr key={p.id}>
                  <td>{p.nachname}, {p.vorname}</td>
                  {S34A_MARKEN.map((k) => <td key={k} data-label={SPALTE[k]}><Nachweis m={m} p={p} marke={k} pflege={pflege} akt={akt} /></td>)}
                </tr>))}</tbody>
            </table>
          </Scrollbereich>
        </div>)}

      <div style={block}>
        <Btn size="sm" onClick={() => setBestandOffen(!bestandOffen)} aria-expanded={bestandOffen}>
          {bestandOffen ? "Bestandsprüfung ausblenden" : "Bestandsprüfung anzeigen"}</Btn>
        {bericht && <div style={{ marginTop: 10 }}><Bestand bericht={bericht} /></div>}
      </div>

      {!aktiv && pflege && (
        <div style={block}>
          {pauschal.length > 0 && <div style={{ ...text, marginBottom: 8 }}>
            Die bisherige pauschale Sperre bei jedem Dienst ({pauschal.map((q) => q.name).join(", ")}) entfällt mit der Aktivierung;
            an ihre Stelle tritt die Prüfung je Dienstart.</div>}
          <label style={{ display: "flex", gap: 8, alignItems: "center", ...text, marginBottom: 8 }}>
            <input type="checkbox" checked={geprueft} disabled={!bestandOffen} onChange={(e) => setGeprueft(e.target.checked)} />
            Ich habe die Bestandsprüfung gelesen. Die Aktivierung lässt sich nicht zurücknehmen.
          </label>
          <Btn kind="primary" size="sm" disabled={!geprueft} onClick={akt.aktiviereS34a}>Verbindliche Prüfung aktivieren</Btn>
          <div style={{ ...text, marginTop: 8 }}>Schon vorhandene Qualifikationen mit „34a“ im Namen zählen mit.</div>
        </div>)}
    </Card>);
}
