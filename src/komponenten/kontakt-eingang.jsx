import { useState } from "react";
import { C } from "../farben.js";
import { Btn, Card, CardHead, Lab } from "../ui/bausteine.jsx";
import { mitFrischemBetreiberFaktorAntwort } from "../lib/betreiber-faktor-prompt.js";

/* ==========================================================================
   EINGANG ÜBER DIE WEBSITE (Betreiberkonsole, „Rückmeldungen“; Paket B2, 18.12.2026)

   Anfragen des Kontaktformulars der Website, die ohne E-Mail-Zustellung eingegangen sind (kein Postfach oder kein Mailweg
   eingerichtet; server/lib/kontakt-eingang.mjs). Nur der Betreiber sieht sie. Der Betreiber setzt „erledigt“ oder löscht;
   nach der Aufbewahrungsfrist entfernt der Server sie von selbst. Es wird nichts versendet und nichts beantwortet — die
   Antwort an die Person ist Sache des Betreibers.
   ========================================================================== */

const ANLIEGEN = Object.freeze({
  kontakt: "Kontaktanfrage",
  vorfuehrung: "Produktvorführung",
  testzugang: "Testzugang anfordern",
  angebot: "Angebot anfordern",
  av: "AV-Unterlagen anfordern",
  support: "Support",
});
const zeit = (iso) => { const t = Date.parse(iso); return Number.isFinite(t)
  ? new Date(t).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) : ""; };

/** Eine Anfrage mit den Angaben der Person und den zwei Handgriffen. */
export function KontaktEintrag({ e, senden, neu }) {
  const [fehler, setFehler] = useState(null);
  const handeln = async (rumpf) => {
    setFehler(null);
    try {
      const r = await mitFrischemBetreiberFaktorAntwort(
        (zweifaktor) => senden({ aktion: "kontakt", id: e.id, ...rumpf, ...(zweifaktor ? { zweifaktor } : {}) }),
        { aktion: "Die Bearbeitung des Kontakteingangs" },
      );
      if (r.status === 200) await neu();
      else setFehler((r.daten && (r.daten.text || r.daten.fehler)) || "Nicht gespeichert.");
    } catch { setFehler("Nicht gespeichert."); }
  };
  const zeilen = [["Name", e.name], ["Betrieb", e.betrieb], ["Antwort an", e.mail], ["Telefon", e.tel], ["Branche", e.branche],
    ["Standorte", e.standorte], ["Terminwunsch", e.termin]].filter(([, w]) => w !== undefined && w !== null && w !== "");
  return (
    <li style={{ borderTop: `1px solid ${C.lineSoft}`, padding: "10px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14, color: C.text }}>{Object.hasOwn(ANLIEGEN, e.anliegen) ? ANLIEGEN[e.anliegen] : e.anliegen}</strong>
        <Lab>{zeit(e.am)} · {e.status === "erledigt" ? "Erledigt" : "Neu"}</Lab>
      </div>
      {zeilen.map(([k, w]) => <Lab key={k}>{k}: {String(w)}</Lab>)}
      {e.nachricht && <div style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: C.text }}>{e.nachricht}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
        {e.status === "erledigt"
          ? <Btn size="sm" onClick={() => handeln({ status: "neu" })}>Wieder öffnen</Btn>
          : <Btn size="sm" onClick={() => handeln({ status: "erledigt" })}>Als erledigt markieren</Btn>}
        <Btn size="sm" onClick={() => handeln({ loeschen: true })}>Löschen</Btn>
        {fehler && <span role="alert" style={{ color: C.danger, fontSize: 12.5 }}>{fehler}</span>}
      </div>
    </li>);
}

/**
 * Die Karte. Ohne Angabe des Servers (ältere Antwort) und ohne Eintrag erscheint nur ein ruhiger Hinweis, wenn der Server
 * die Ablage meldet; sonst nichts.
 * @param {{kontakt?: {eintraege: any[], fehler: boolean, tage: number}, senden: Function, neu: Function}} p
 */
export function KontaktEingang({ kontakt, senden, neu }) {
  if (!kontakt || typeof kontakt !== "object") return null;
  const liste = Array.isArray(kontakt.eintraege) ? kontakt.eintraege.filter((e) => e && typeof e === "object") : [];
  const offen = liste.filter((e) => e.status !== "erledigt").length;
  return (
    <Card>
      <CardHead right={<Lab>{kontakt.fehler ? "Ablage nicht lesbar" : `${offen} neu`}</Lab>}>Eingang über die Website</CardHead>
      <div style={{ padding: "0 var(--pad-x) 12px" }}>
        <Lab>Anfragen des Kontaktformulars, die ohne E-Mail-Zustellung eingegangen sind. Nur der Betreiber sieht sie; sie werden
          nach {kontakt.tage || 30} Tagen von selbst entfernt. Eine Antwort an die Person geht nicht von hier aus.</Lab>
        {liste.length === 0
          ? <Lab>Keine Anfragen gespeichert.</Lab>
          : <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
            {liste.map((e) => <KontaktEintrag key={e.id} e={e} senden={senden} neu={neu} />)}
          </ul>}
      </div>
    </Card>);
}
