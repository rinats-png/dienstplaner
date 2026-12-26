/* ==========================================================================
   SELBSTAUSKUNFT ALS ANTRAG (WP-15) — Oberfläche

   - SelbstauskunftStatus: „Meine Zeiten-Anträge" in „Meine Schichten": offener Antrag
     (zählt noch nicht), freigegeben, abgelehnt mit Begründung; „Zurückziehen".
   - SelbstauskunftFreigabe: Leitung und Planung — offene Selbstauskünfte mit Plan,
     Vorschlag und der vom Server gerechneten Abweichung; „Freigeben" (nie die eigene)
     und „Ablehnen" mit Begründung.

   Die Daten kommen aus erfassung[Person|Tag].selbstauskunft, so wie der Server sie
   der Rolle liefert (Beschäftigte nur die eigenen, Betriebsrat und Dritte keine).
   Gespeichert wird über POST /api/selbstauskunft-entscheiden; `onErgebnis(pid, datum, erg)`
   übernimmt den neuen Stand (erg.eintrag) in den Zustand der Anwendung, `melde(text)`
   zeigt die Meldung.

   - abweichendVorgabe, zweiterWert, ZweitesPaar (GD2): am geteilten Dienst Beginn und Ende des zweiten Abschnitts
     (vorbelegt mit dem Plan) oder „nicht gearbeitet“. An jedem anderen Dienst fehlen Felder und Angabe.
   ========================================================================== */
import { useState } from "react";
import { Card, CardHead, Pill, Btn, Inp, Field } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { selbstauskunftEntscheiden } from "../speicher.js";
import { zweiterAbschnittLage } from "../../server/lib/schutzpruefung.mjs";

const STATUS_TEXT = { offen: "offen — zählt noch nicht", genehmigt: "freigegeben", abgelehnt: "abgelehnt", zurueckgezogen: "zurückgezogen" };
const STATUS_TON = { offen: "warn", genehmigt: "ok", abgelehnt: "danger" };
const MARKEN = { BEGINN: "Beginn", ENDE: "Ende", ABSCHNITT2: "Zweiter Abschnitt", DAUER: "Dauer", PAUSE: "Pause" };

/** Alle Selbstauskünfte aus erfassung, optional nur einer Person; neueste Tage zuerst. */
export function selbstauskuenfteVon(m, personId) {
  return Object.entries((m && m.erfassung) || {})
    .filter(([k, e]) => e && typeof e === "object" && e.selbstauskunft && typeof e.selbstauskunft === "object"
      && (personId === undefined || k.split("|")[0] === String(personId)))
    .map(([k, e]) => ({ personId: k.split("|")[0], datum: k.split("|")[1], antrag: e.selbstauskunft }))
    .sort((a, b) => b.datum.localeCompare(a.datum));
}

/* GD2: zweiter Abschnitt eines geteilten Dienstes; null = ausdrücklich nicht gearbeitet; ohne Feld nichts. */
const zweiterText = (z) => (z === undefined ? "" : z === null ? ", zweiter Abschnitt nicht gearbeitet" : ` und ${z.start}–${z.ende}`);
const zeitText = (v) => (!v || (v.start === null && v.ende === null)
  ? "wie geplant" : `${v.start}–${v.ende}${zweiterText(v.zweiterAbschnitt)}${v.pause !== undefined ? `, Pause ${v.pause} min` : ""}`);
const min = (n) => `${n > 0 ? "+" : ""}${n} min`;

function Abweichung({ a }) {
  const ab = a && a.abweichung;
  if (!ab) return <span style={{ color: C.dim }}>kein Plan hinterlegt</span>;
  if (!ab.abweichend) return <span style={{ color: C.dim }}>keine Abweichung vom Plan</span>;
  return (<span>
    <b>Abweichung vom Plan</b> ({ab.plan.start}–{ab.plan.ende}{zweiterText(ab.plan.zweiterAbschnitt)}, Pause {ab.plan.pause} min):{" "}
    {ab.marken.map((x) => MARKEN[x] || x).join(", ")}
    {" "}(Beginn {min(ab.beginnMin)}, Ende {min(ab.endeMin)}, Dauer {min(ab.dauerMin)}{ab.pauseMin ? `, Pause ${min(ab.pauseMin)}` : ""})</span>);
}

async function entscheide(p, entscheidung, begruendung, onErgebnis, melde, nachklaerung) {
  try {
    const erg = await selbstauskunftEntscheiden(p.personId, p.datum, p.antrag.id, entscheidung, begruendung, nachklaerung);
    if (onErgebnis) onErgebnis(p.personId, p.datum, erg);
    const hinweise = Array.isArray(erg.hinweise) ? erg.hinweise.map((h) => h.text).join(" ") : "";
    if (melde) melde(entscheidung === "genehmigt" ? `Zeit freigegeben.${hinweise ? ` Hinweise: ${hinweise}` : ""}`
      : entscheidung === "abgelehnt" ? "Antrag abgelehnt — die Begründung steht am Antrag." : "Antrag zurückgezogen.");
    return true;
  } catch (e) {
    if (melde) melde(e.message || "Die Entscheidung ließ sich nicht speichern.");
    /* W193 (F12 C): Klärungsfrist abgelaufen — die Freigabeliste bietet den nachträglichen Klärungsweg an. */
    return e && e.code === "KLAERUNGSFRIST_ABGELAUFEN" ? { nachklaerung: true } : false;
  }
}

/** Die eigenen Zeiten-Anträge der angemeldeten Person. */
export function SelbstauskunftStatus({ m, ich, onErgebnis, melde }) {
  const liste = ich ? selbstauskuenfteVon(m, ich.id).slice(0, 10) : [];
  if (!liste.length) return null;
  const offen = liste.filter((x) => x.antrag.status === "offen").length;
  return (
    <Card style={{ marginBottom: 16 }}>
      <CardHead right={<Pill tone={offen ? "warn" : undefined}>{offen} offen</Pill>}>Meine Zeiten-Anträge</CardHead>
      <div style={{ padding: "6px 18px 14px" }}>
        {liste.map((p) => (
          <div key={`${p.personId}|${p.datum}`} style={{ padding: "10px 0", borderTop: `1px solid ${C.line}`, fontSize: 13.5 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <b style={NUM}>{fDatum(p.datum)}</b>
              <Pill tone={STATUS_TON[p.antrag.status]}>{STATUS_TEXT[p.antrag.status] || p.antrag.status}</Pill>
              <span>{zeitText(p.antrag.vorschlag)}</span>
              {p.antrag.status === "offen" && (
                <Btn kind="quiet" onClick={() => entscheide(p, "zurueckgezogen", "", onErgebnis, melde)}>Antrag zurückziehen</Btn>)}
            </div>
            {p.antrag.status === "offen" && <div style={{ color: C.dim, marginTop: 4 }}>
              Bis zur Freigabe durch die Leitung zählt für diesen Tag die Planzeit.</div>}
            {p.antrag.status === "abgelehnt" && p.antrag.entschieden && p.antrag.entschieden.begruendung && (
              <div style={{ color: C.dim, marginTop: 4 }}>Begründung: {p.antrag.entschieden.begruendung}</div>)}
          </div>))}
      </div>
    </Card>);
}

/** Offene Selbstauskünfte zur Freigabe (Leitung, Planung). `ichId`: die eigene Person — ihr Antrag bleibt unfreigebbar. */
export function SelbstauskunftFreigabe({ m, ichId, onErgebnis, melde, sitz, onDatenrettung }) {
  const [grund, setGrund] = useState({});
  /* W193 (F12 C): nachträgliche Klärung je Antrag — { k, entscheidung, begruendung, text } */
  const [nach, setNach] = useState(null);
  const [auftrag, setAuftrag] = useState(null);
  const [auftragGrund, setAuftragGrund] = useState("");
  const [auftragFehler, setAuftragFehler] = useState("");
  const [auftragLaeuft, setAuftragLaeuft] = useState(false);
  const kannDatenrettung = (p) => !!p.antrag.klaerungBis && !!onDatenrettung
    && !!sitz && !!sitz.person && sitz.person.rolle === "leitung"
    && sitz.person.id !== null && sitz.person.id !== undefined
    && String(sitz.person.id) !== String(p.personId);
  const offen = selbstauskuenfteVon(m).filter((x) => x.antrag.status === "offen").reverse();
  const klaeren = async (p, k, entscheidung, begruendung, nachklaerung) => {
    const grundAkt = nachklaerung && entscheidung === "abgelehnt" && (grund[k] || "").trim() ? grund[k] : begruendung;
    const r = await entscheide(p, entscheidung, grundAkt, onErgebnis, melde, nachklaerung);
    if (r && r.nachklaerung) setNach({ k, entscheidung, begruendung: grundAkt, text: "" });
    else if (r === true) setNach(null);
  };
  if (!offen.length) return null;
  const name = (pid) => {
    const p = (m.personen || []).find((x) => String(x.id) === String(pid));
    return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "?";
  };
  return (
    <Card style={{ marginBottom: 16 }}>
      <CardHead right={<Pill tone="warn">{offen.length}</Pill>}>Selbstauskünfte zur Freigabe</CardHead>
      <div style={{ padding: "6px 18px 14px" }}>
        {offen.map((p) => {
          const k = `${p.personId}|${p.datum}`;
          const eigene = ichId !== undefined && ichId !== null && String(ichId) === String(p.personId);
          return (
            <div key={k} style={{ padding: "10px 0", borderTop: `1px solid ${C.line}`, fontSize: 13.5 }}>
              <div><b>{name(p.personId)}</b> · <span style={NUM}>{fDatum(p.datum)}</span> · {zeitText(p.antrag.vorschlag)}</div>
              <div style={{ marginTop: 3 }}><Abweichung a={p.antrag} /></div>
              {p.antrag.grund ? <div style={{ color: C.dim, marginTop: 3 }}>Grund: {p.antrag.grund}</div> : null}
              <div style={{ color: C.dim, marginTop: 3 }}>
                Stempelabgleich beim Stellen: kein Stempel für diesen Tag. Bei der Freigabe prüft der Server erneut.</div>
              {p.antrag.klaerungBis && <p className="leise">Klärungsfall: Es zählt der Originalwert. Klärungsfrist bis zum Monatsabschluss {p.antrag.klaerungBis}, danach nur nachträgliche Klärung mit Begründung.</p>}
              {p.antrag.datenrettung && <p className="leise">Datenrettung durch den Betreiber vermerkt (keine Entscheidung).</p>}
              {p.antrag.datenrettungAuftrag && <p className="leise" data-befund="datenrettungsauftrag-vermerkt">Datenrettungsauftrag vermerkt{p.antrag.datenrettungAuftrag.grund ? `: ${p.antrag.datenrettungAuftrag.grund}` : ""}.</p>}
              {!p.antrag.datenrettungAuftrag && kannDatenrettung(p) && auftrag !== k && (
                <div><Btn size="sm" onClick={() => { setAuftrag(k); setAuftragGrund(""); setAuftragFehler(""); }}>Datenrettung beauftragen</Btn></div>)}
              {!p.antrag.datenrettungAuftrag && kannDatenrettung(p) && auftrag === k && (
                <div data-befund="datenrettungsauftrag">
                  <Inp value={auftragGrund} maxLength={300} onChange={(e) => { setAuftragGrund(e.target.value); setAuftragFehler(""); }}
                    aria-label="Begründung des Datenrettungsauftrags" placeholder="Begründung (40–300 Zeichen)" />
                  <Btn size="sm" disabled={auftragLaeuft || auftragGrund.trim().length < 40 || auftragGrund.trim().length > 300}
                    onClick={async () => {
                      setAuftragLaeuft(true);
                      const r = await onDatenrettung({ art: "selbstauskunft", personId: p.personId, datum: p.datum, antragId: p.antrag.id, grund: auftragGrund.trim() });
                      setAuftragLaeuft(false);
                      if (r && r.ok) { setAuftrag(null); setAuftragGrund(""); setAuftragFehler(""); }
                      else setAuftragFehler((r && r.fehler) || "Der Datenrettungsauftrag ließ sich nicht speichern.");
                    }}>Auftrag speichern</Btn>
                  <Btn size="sm" onClick={() => { setAuftrag(null); setAuftragFehler(""); }}>Abbrechen</Btn>
                  {auftragFehler && <p className="leise" role="alert">{auftragFehler}</p>}
                </div>)}
              {eigene ? <div style={{ marginTop: 6, color: C.dim }}>Die eigene Selbstauskunft gibt eine andere Person frei.</div> : (
                <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <Btn kind="primary" onClick={() => klaeren(p, k, "genehmigt", "")}>Freigeben</Btn>
                  <input aria-label={`Begründung für ${name(p.personId)}`} placeholder="Begründung der Ablehnung (mind. 10 Zeichen)"
                    value={grund[k] || ""} onChange={(e) => setGrund({ ...grund, [k]: e.target.value })}
                    style={{ flex: "1 1 290px", minWidth: "min(290px, 100%)", maxWidth: 420, boxSizing: "border-box",
                      padding: "7px 9px", border: `1px solid ${C.line}`, borderRadius: "var(--v4-r-klein)" }} />
                  <Btn onClick={() => klaeren(p, k, "abgelehnt", grund[k] || "")}>Ablehnen</Btn>
                </div>)}
              {!eigene && nach && nach.k === k && (
                <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }} data-befund="nachklaerung">
                  <span style={{ color: C.warn, fontWeight: 600 }}>Klärungsfrist abgelaufen — nur noch als nachträgliche Klärung mit Begründung.</span>
                  <Inp value={nach.text} onChange={(e) => setNach({ ...nach, text: e.target.value })} aria-label="Begründung der nachträglichen Klärung"
                    placeholder="Begründung (mindestens 20 Zeichen)" style={{ flex: 1, minWidth: 240 }} />
                  <Btn kind="primary" disabled={nach.text.trim().length < 20}
                    onClick={() => klaeren(p, k, nach.entscheidung, nach.begruendung, nach.text.trim())}>Nachträglich klären</Btn>
                  <Btn onClick={() => setNach(null)}>Abbrechen</Btn>
                </div>)}
            </div>);
        })}
      </div>
    </Card>);
}

/** Vorbelegung von „Tatsächliche Zeit“ aus der geplanten Dienstart. */
export function abweichendVorgabe(datum, da) {
  const basis = { datum, start: da.start, ende: da.ende, grund: "" };
  if (!zweiterAbschnittLage(da)) return basis;
  return { ...basis, zweiter: { start: da.zweiterAbschnitt.start, ende: da.zweiterAbschnitt.ende }, ohneZweiten: false };
}

/** Was an den Server geht: undefined (kein geteilter Dienst), null (nicht gearbeitet) oder { start, ende }. */
export const zweiterWert = (w) => (!w.zweiter ? undefined : w.ohneZweiten ? null : w.zweiter);

/** Ein Blatt senden: Es schließt erst bei Erfolg; bei einer Absage bleiben die Angaben, der Grund steht im Blatt. */
export async function blattAbsenden(wert, senden, setWert) {
  const lauf = {};   // ein inzwischen neu geöffnetes Blatt trägt ihn nicht und bleibt unberührt
  setWert({ ...wert, sendet: lauf, fehler: null });
  const r = await senden(wert);
  setWert((x) => (!x || x.sendet !== lauf ? x : r && r.fehler ? { ...x, sendet: false, fehler: r.fehler } : null));
}

export function ZweitesPaar({ wert, setWert }) {
  if (!wert.zweiter) return null;
  const setze = (feld, v) => setWert({ ...wert, zweiter: { ...wert.zweiter, [feld]: v } });
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {!wert.ohneZweiten && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 13 }}>
          <Field label="Beginn zweiter Abschnitt"><Inp type="time" value={wert.zweiter.start} onChange={(e) => setze("start", e.target.value)} /></Field>
          <Field label="Ende zweiter Abschnitt"><Inp type="time" value={wert.zweiter.ende} onChange={(e) => setze("ende", e.target.value)} /></Field>
        </div>)}
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, minHeight: 32 }}>
        <input type="checkbox" checked={wert.ohneZweiten} onChange={(e) => setWert({ ...wert, ohneZweiten: e.target.checked })} />
        Zweiten Abschnitt nicht gearbeitet
      </label>
    </div>);
}
