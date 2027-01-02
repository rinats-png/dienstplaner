/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useRef, useState } from "react";
import { Sheet } from "../ui/leisten.jsx";
import { Leer, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { meineMitteilungen } from "../lib/mitteilungsliste.js";
import { darf } from "../lib/berechtigung.js";
import { rechteDerRolle } from "../lib/rollen.js";
import { zugangsdaten } from "../speicher.js";
import { mitteilungsSprung } from "../verknuepfung.js";
import { ZustellStatus } from "../komponenten/zustellstatus.jsx";

/** E-13: Hinweis am Knopf „Verwerfen“ — wörtlich wie VERWERFEN_HINWEIS in server/lib/plan-vorlaeufig.mjs. */
export const VERWERFEN_HINWEIS = "Mitteilung verwerfen – die Planänderung selbst bleibt, bitte ggf. im Plan korrigieren.";

/** E-13: Ist eine Bestätigungsaufgabe noch offen? Wie aufgabeOffen am Server: erledigt durch Entscheidung, oder von
    selbst, wenn ihr Tag bei der Anlage Entwurf war und der Monat inzwischen freigegeben ist. */
export function aufgabeOffen(n, m) {
  const q = n && n.art === "planBestaetigen" && n.quelle && n.quelle.art === "vorlaeufig" ? n.quelle : null;
  if (!q || q.erledigt) return false;
  const ym = typeof q.tag === "string" ? q.tag.slice(0, 7) : "";
  return !(q.entwurf === true && ym && m && m.freigaben && m.freigaben[ym]);
}

/** E-13 (W10 Info 1): Was „Bestätigen“ verschickt — genau wie aufgabeEntscheiden in server/lib/plan-vorlaeufig.mjs
    (Titel ersatzweise „Dienstplan geändert“, Text ersatzweise leer). Die Leitung sieht beides getrennt und vollständig. */
export function bestaetigungsInhalt(n, m) {
  const q = n && n.quelle && n.quelle.art === "vorlaeufig" ? n.quelle : {};
  const p = ((m && m.personen) || []).find((x) => String(x.id) === String(q.personId));
  const an = p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "";
  return { an, titel: q.titel || "Dienstplan geändert", text: q.text || "" };
}

/** E-13: Verständliche Fehlermeldung für POST /api/plan-mitteilung-bestaetigen ohne verschluckte 409-Gründe. */
export function planMitteilungFehlertext(status, daten) {
  const d = daten && typeof daten === "object" ? daten : {};
  if (typeof d.meldung === "string" && d.meldung.trim()) return d.meldung;
  if (typeof d.fehler === "string" && d.fehler.trim()) return d.fehler;
  if (status === 409) {
    if (d.code === "monat-abgeschlossen") return "Dieser Monat ist abgeschlossen. Die Mitteilung kann nicht mehr geändert werden.";
    if (d.code === "monat-nicht-freigegeben") return "Der Monat ist noch nicht freigegeben. Verbindlich informiert die Freigabe; die Aufgabe erledigt sich dann von selbst.";
    if (d.code === "konflikt") return "Gleichzeitig geändert — bitte neu laden und erneut versuchen.";
    return "Diese Aufgabe ist schon erledigt.";
  }
  if (status === 403) return "Nur Leitung und Planung bestätigen Planänderungen.";
  return "Die Aufgabe ließ sich nicht erledigen.";
}

/* E-13: Die Aufgabe kann nach einem Rollenwechsel im Postfach bleiben.
   Maßgeblich bleiben die Sitzung und die Entscheidung des Servers. */
function darfEntscheiden(sitz, n) {
  if (!darf(sitz, "plan.publish") || sitz.demo || sitz.platzhalter) return false;
  const z = zugangsdaten();
  if (!z || z.demo || z.platzhalter || (z.schreiben && z.schreiben !== "voll")
    || !rechteDerRolle(sitz.mandant.matrix, z.rolle).includes("plan.publish") || z.person == null) return false;
  const ich = String(z.person);
  return !!ich.trim() && ich === String(sitz.person.id) && ich === String(n.personId)
    && n.quelle.von != null && ich !== String(n.quelle.von);
}

function Entscheidungsstand({ n }) {
  if (n.art !== "planBestaetigen" || n.quelle?.art !== "vorlaeufig") return null;
  const status = n.quelle.erledigt;
  if (status !== "bestaetigt" && status !== "verworfen") return null;
  return <div style={{ marginTop: 8, fontWeight: 600 }}>{status === "bestaetigt"
    ? "Bestätigt. Die verbindliche Mitteilung wurde erstellt."
    : "Mitteilung verworfen. Die Planänderung bleibt bestehen."}</div>;
}

/* ============================== NACHRICHTEN ============================== */
export function Nachrichten({ sitz, akt, onClose }) {
  const m = sitz.mandant;
  const meine = meineMitteilungen(m, sitz.person.id);
  const ungelesen = meine.filter((n) => !n.gelesen).length;
  const [entscheideId, setEntscheideId] = useState(null);
  const entscheideRef = useRef(null);
  const entscheiden = async (id, ausfuehren) => {
    if (entscheideRef.current !== null) return;
    entscheideRef.current = id;
    setEntscheideId(id);
    try {
      await ausfuehren();
    } catch {
      /* Fehler meldet akt.planMitteilungEntscheiden; Sperre im finally sicher freigeben. */
    } finally {
      entscheideRef.current = null;
      setEntscheideId(null);
    }
  };
  return (
    <Sheet open onClose={onClose} titel="Mitteilungen" width={600}>
      {meine.length === 0
        ? <Leer titel="Nichts Neues" text="Hier erscheinen Entscheidungen zu deinen Anträgen und Änderungen an deinen Diensten." />
        : (<>
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
            <Btn size="sm" kind="quiet" disabled={ungelesen === 0} onClick={akt.alleGelesen}>Alle als gelesen markieren</Btn></div>
          {meine.map((n) => (
            <div key={n.id} className="karte" style={{ padding: 14, marginBottom: 9,
              borderLeft: `3px solid ${n.gelesen ? "transparent" : n.art === "warn" ? C.warn : C.accent}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ fontSize: 14, fontWeight: n.gelesen ? 500 : 650, minWidth: 0, overflowWrap: "anywhere" }}>{n.titel}</div>
                <span style={{ fontSize: 11.5, color: C.dimmer, whiteSpace: "nowrap", ...NUM }}>{n.zeit}</span>
              </div>
              <div style={{ fontSize: 13, color: C.dim, marginTop: 5, lineHeight: 1.45, overflowWrap: "anywhere" }}>{n.text}</div>
              <ZustellStatus id={n.id} />
              {(() => {
                const s = akt.mitteilungAnsehen && mitteilungsSprung(sitz, n);
                /* „start“: nur ein Telefonreiter, keine Ansicht am Rechner. */
                return s && s.id !== "start" ? (
                  <div style={{ marginTop: 8 }}>
                    <Btn size="sm" kind="quiet" aria-label={`Ansehen: ${n.titel}`} onClick={() => { onClose(); akt.mitteilungAnsehen(s.id); }}>Ansehen</Btn>
                  </div>) : null;
              })()}
              {aufgabeOffen(n, m) && (() => {
                const v = bestaetigungsInhalt(n, m);
                return (
                  <dl style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.45 }}>
                    <dt style={{ fontSize: 12, color: C.dimmer }}>Wird bei Bestätigung verbindlich verschickt{v.an ? ` an ${v.an}` : ""} — Titel</dt>
                    <dd style={{ margin: "2px 0 8px", fontWeight: 600, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{v.titel}</dd>
                    <dt style={{ fontSize: 12, color: C.dimmer }}>Text</dt>
                    <dd style={{ margin: "2px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{v.text || "(ohne Text)"}</dd>
                  </dl>);
              })()}
              <Entscheidungsstand n={n} />
              {aufgabeOffen(n, m) && akt.planMitteilungEntscheiden && darfEntscheiden(sitz, n) && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center" }} aria-busy={entscheideId === n.id ? "true" : undefined}>
                  <Btn size="sm" disabled={entscheideId !== null} onClick={() => entscheiden(n.id, () => akt.planMitteilungEntscheiden(n.id, "bestaetigen"))}>Bestätigen und verbindlich mitteilen</Btn>
                  <Btn size="sm" kind="quiet" disabled={entscheideId !== null} title={VERWERFEN_HINWEIS} onClick={() => entscheiden(n.id, () => akt.planMitteilungEntscheiden(n.id, "verwerfen"))}>Mitteilung verwerfen</Btn>
                  <span style={{ fontSize: 12, color: C.dimmer, overflowWrap: "anywhere" }}>{VERWERFEN_HINWEIS}</span>
                </div>)}
            </div>))}
        </>)}
    </Sheet>);
}
