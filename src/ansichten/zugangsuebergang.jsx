/* ==========================================================================
   B3-2 — GEMEINSAME ZUGANGSCODES: LESEANSICHT UND ASSISTENT FÜR DIE LEITUNG
   (Betreiberentscheidung 04.12.2026 11:00 Nr. 4; P18-SCHNITT B-3; Server: GET /api/zugaenge-gemeinsam)

   Nach dem Muster der Betriebslage (Card, CardHead mit Lab, Kennzahlen, Pill) — keine neuen Bausteine. Zeigt, welche
   gemeinsam nutzbaren Codes der eigene Betrieb noch hat und seit wann, Tag und Fälligkeit der Übergangsfrist, und die
   Schritte zum persönlichen Zugang über die vorhandenen Wege: Person hinzufügen bzw. öffnen (Personalliste),
   Einladung (Karte „Zugang einladen“, die Person bekommt beim Einlösen ihren eigenen Code), gemeinsamen Code sperren
   (POST /api/zugang-sperren). Nichts geschieht automatisch: Jeder Schritt ist ein Klick der Leitung, das Sperren
   zusätzlich mit Rückfrage. Sichtbar nur mit aktivem Übergang (Entwurfsmodell aktiviert, heute dunkel) und
   mindestens einem gemeinsamen Code.
   ========================================================================== */
import { useEffect, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Lab, Pill, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { ROLLENBEZEICHNUNG } from "../lib/rollen.js";

const ART = { ohnePerson: "ohne Person", platzhalter: "Platzhalterperson" };
const BR_ART = { einheit: "Einheit", alle: "Alle Einheiten", keine: "nicht festgelegt", unbekannt: "unbekannte Einheit" };

/* W198 (F32): Geltungsbereich der Betriebsratscodes ohne Person — nur, wenn der Server `brGeltung` liefert
   (CENTRIC_BR_GELTUNG_SERVER). Die Leitung wählt je Code eine Einheit oder „Alle Einheiten“; der Server prüft und protokolliert. */
function BrGeltung({ br, api, nachher }) {
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const setzen = async (c, wert) => {
    if (laeuft || !wert || !c.kennung) return;
    if (typeof window !== "undefined" && window.confirm
      && !window.confirm(`Geltungsbereich des Betriebsratszugangs …${c.kennung} festlegen? Wer ihn gerade nutzt, wird abgemeldet.`)) return;
    setLaeuft(true); setFehler(null);
    try { await api.brEinheitSetzen({ kennung: c.kennung, einheit: wert }); if (nachher) await nachher(); }
    catch (e) { setFehler(String((e && e.message) || e)); }
    finally { setLaeuft(false); }
  };
  return (
    <Card style={{ marginTop: 16 }} data-br-geltung>
      <CardHead right={<Lab>{br.offen ? `${br.offen} offen` : "alle festgelegt"}</Lab>}>Betriebsratszugänge ohne Person</CardHead>
      <div style={{ padding: "12px var(--pad-x) 18px" }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55, marginBottom: 10, maxWidth: "70ch" }}>
          Ein Betriebsratszugang ohne Person sieht Einzelpersonendaten nur für den eingeräumten Geltungsbereich: eine Einheit
          oder alle Einheiten. Ohne Festlegung sieht er keine. Die Änderung gilt ab der nächsten Anmeldung.</div>
        <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
          <thead><tr style={{ textAlign: "left", color: C.dim }}><th>Kennung</th><th>Geltungsbereich</th><th>Seit</th><th /></tr></thead>
          <tbody>
            {br.codes.map((c, i) => (
              <tr key={c.kennung || `aelter-${i}`} data-kennung={c.kennung || undefined} style={{ borderTop: `1px solid ${C.line}` }}>
                <td style={NUM}>{c.kennung ? `…${c.kennung}` : "älterer Code"}</td>
                <td><Pill size="sm" tone={c.art === "keine" || c.art === "unbekannt" ? "warn" : "neutral"}>{BR_ART[c.art] || c.art}</Pill>
                  {c.art === "einheit" ? ` ${(br.einheiten.find((e) => e.id === c.einheit) || {}).name || c.einheit}` : ""}</td>
                <td>{c.seit ? fDatum(c.seit) : "—"}</td>
                <td style={{ textAlign: "right" }}>
                  {c.kennung ? <Sel aria-label={`Geltungsbereich …${c.kennung}`} disabled={laeuft} value=""
                    onChange={(e) => setzen(c, e.target.value)}>
                    <option value="">Festlegen …</option>
                    {br.einheiten.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    <option value="ALLE">Alle Einheiten</option>
                  </Sel> : <span style={{ color: C.dim }}>über den Betreiber</span>}</td>
              </tr>))}
          </tbody>
        </table>
        {fehler && <div role="alert" style={{ marginTop: 8, fontSize: 13, color: C.danger }}>{fehler}</div>}
      </div>
    </Card>);
}

/** Bestehende Einladungsmaske ansteuern (Karte „Zugang einladen“ derselben Seite). */
const zurEinladung = (doc = typeof document !== "undefined" ? document : null) => {
  const feld = doc && doc.querySelector('[aria-label="Person für die Einladung"]');
  if (feld && typeof feld.focus === "function") feld.focus();
};
const nachOben = () => { if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0); };

/** Rein: die Schritte des Assistenten, je mit der bestehenden Aktion. */
export const SCHRITTE = [
  { id: "person", titel: "Person anlegen", text: "Jede Person, die heute einen gemeinsamen Code nutzt, steht einzeln in der Personalliste — oben „Person hinzufügen“. Eine Platzhalterperson aus dem Selbststart öffnen und auf den echten Namen umbenennen.", aktion: "Zur Personalliste" },
  { id: "einladung", titel: "Persönlich einladen", text: "In der Karte „Zugang einladen“ die Person wählen und die Einladung ausstellen. Nur der Person selbst geben.", aktion: "Zur Einladung" },
  { id: "code", titel: "Eigener Code je Person", text: "Beim Einlösen bekommt die Person ihren persönlichen Zugangscode. In der Liste der Einladungen steht dann „eingelöst“." },
  { id: "sperren", titel: "Gemeinsamen Code sperren", text: "Erst wenn alle, die ihn genutzt haben, persönlich angemeldet sind: den gemeinsamen Code unten sperren. Er wird nie automatisch gesperrt. Einen „älteren Code“ ohne Kennung sperrt der Betreiber auf Bitte der Leitung." },
];

/** `vorgabe`: ein schon geladener Stand (Prüfung des Renderns; sonst lädt die Ansicht selbst). */
export function ZugangsUebergang({ sitz, api = SP, oeffnePerson, vorgabe = null }) {
  const [stand, setStand] = useState(vorgabe);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const laden = async () => {
    try { setStand(await api.gemeinsameZugaenge()); setFehler(null); }
    catch (e) { if (!(e && (e.status === 401 || e.status === 403 || e.status === 404))) setFehler(String((e && e.message) || e)); }
  };
  useEffect(() => { laden(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  if (fehler && !stand) return null;
  const br = stand && stand.brGeltung && Array.isArray(stand.brGeltung.codes) && stand.brGeltung.codes.length
    && Array.isArray(stand.brGeltung.einheiten) ? <BrGeltung br={stand.brGeltung} api={api} nachher={laden} /> : null;
  if (!stand || !stand.uebergang || !Array.isArray(stand.codes) || !stand.codes.length) return br;
  const u = stand.uebergang;
  const personen = (sitz && sitz.mandant && Array.isArray(sitz.mandant.personen)) ? sitz.mandant.personen : [];
  const personVon = (id) => personen.find((x) => x && String(x.id) === String(id)) || null;
  const name = (id) => { const p = personVon(id); return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : null; };

  const sperren = async (c) => {
    if (laeuft) return;
    const rolle = ROLLENBEZEICHNUNG[c.rolle] || c.rolle;
    if (typeof window !== "undefined" && window.confirm
      && !window.confirm(`Gemeinsamen Code (${rolle}, Kennung …${c.kennung}) jetzt sperren? Wer ihn noch nutzt, ist danach abgemeldet.`)) return;
    setLaeuft(true); setFehler(null);
    try { await api.zugangSperren({ kennung: c.kennung }); await laden(); }
    catch (e) { setFehler(String((e && e.message) || e)); }
    finally { setLaeuft(false); }
  };

  return (<>
    <Card style={{ marginTop: 16 }} data-zugangsuebergang>
      <CardHead right={<Lab>Tag {u.tag} von {u.frist}</Lab>}>Gemeinsame Zugangscodes</CardHead>
      <div style={{ padding: "18px var(--pad-x)", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 18 }}>
        {[["Gemeinsame Codes", String(stand.codes.length), "warn"],
          ["Übergangstag", `${u.tag} von ${u.frist}`, u.faellig ? "danger" : null],
          [u.faellig ? "Fällig seit" : "Fällig ab", fDatum(u.faelligAb), u.faellig ? "danger" : null]].map(([label, wert, ton]) => (
          <div key={label}>
            <div style={{ fontSize: 12.5, color: C.dim }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 300, marginTop: 5, ...NUM,
              color: ton === "danger" ? C.danger : ton === "warn" ? C.warn : C.text }}>{wert}</div>
          </div>))}
      </div>
      <div style={{ padding: "0 var(--pad-x) 18px" }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55, marginBottom: 10, maxWidth: "70ch" }}>
          Diese Codes sind an keine Person gebunden und werden gemeinsam genutzt. Sie bleiben gültig und werden nicht
          entzogen; für Veröffentlichen, Entwurf und Planer-Übernahme zählen sie aber nicht als Person.</div>
        <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
          <thead><tr style={{ textAlign: "left", color: C.dim }}><th>Rolle</th><th>Art</th><th>Seit</th><th>Kennung</th><th /></tr></thead>
          <tbody>
            {stand.codes.map((c, i) => (
              <tr key={c.kennung || `aelter-${i}`} data-kennung={c.kennung || undefined} style={{ borderTop: `1px solid ${C.line}` }}>
                <td>{ROLLENBEZEICHNUNG[c.rolle] || c.rolle}</td>
                <td><Pill size="sm" tone={c.art === "ohnePerson" ? "warn" : "neutral"}>{ART[c.art] || c.art}</Pill>
                  {c.person && name(c.person) ? ` ${name(c.person)}` : ""}</td>
                <td>{c.seit ? fDatum(c.seit) : "—"}</td>
                <td style={NUM}>{c.kennung ? `…${c.kennung}` : "älterer Code"}</td>
                <td style={{ textAlign: "right" }}>
                  {c.person && oeffnePerson && personVon(c.person) && <Btn size="sm" onClick={() => oeffnePerson(personVon(c.person).id)}>Person öffnen</Btn>}{" "}
                  {c.kennung ? <Btn size="sm" disabled={laeuft} onClick={() => sperren(c)}>Sperren</Btn> : null}</td>
              </tr>))}
          </tbody>
        </table>
        {fehler && <div role="alert" style={{ marginTop: 8, fontSize: 13, color: C.danger }}>{fehler}</div>}
        <Lab style={{ marginTop: 18 }}>Schritte zum persönlichen Zugang</Lab>
        <ol style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 13.5, lineHeight: 1.6, color: C.text, maxWidth: "70ch" }}>
          {SCHRITTE.map((s) => (
            <li key={s.id} data-schritt={s.id} style={{ marginBottom: 8 }}>
              <strong>{s.titel}.</strong> <span style={{ color: C.dim }}>{s.text}</span>
              {s.aktion && <> <Btn size="sm" onClick={s.id === "person" ? nachOben : () => zurEinladung()}>{s.aktion}</Btn></>}
            </li>))}
        </ol>
      </div>
    </Card>
    {br}</>);
}
