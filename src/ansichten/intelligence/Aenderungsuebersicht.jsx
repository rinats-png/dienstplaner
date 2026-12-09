/* ==========================================================================
   ÄNDERUNGSÜBERSICHT (WP-I24 Teil 1, F15) — Ansicht für Planung und Leitung

   Eigenständige Komponente, in App.jsx nicht eingehängt (Einhängepunkt: Leitstand, wie KiEntwurf).
   Zeigt die BERECHNETE Liste „Was hat sich im Plan geändert" (server/lib/intelligence/funktionen/aenderungsuebersicht.mjs).
   Es steht nichts von „KI" darauf: die Liste ist gerechnet; die Textzusammenfassung ist (noch) nicht verfügbar
   und sagt das.

   A1  Nur Leitung und Planung bekommen etwas gerendert; jede andere Rolle null (kein Platzhalter).
   A2  Texte nur als Text (React-Escaping), keine Links, kein Roh-HTML.
   A3  Barrierefrei: Liste als ul/li, Status per role=status, keine reine Farbkodierung; schmale Bildschirme:
       umbrechender Text (overflow-wrap), keine feste Breite, nichts Klickbares kleiner als 24 px (hier nichts Klickbares).
   A4  Kein console.*, kein Netz.
   A5  Eingehängt in Prioritäten über AenderungenKarte (unten): sie fragt zuerst den Server, ob es das hier gibt; ohne
       „ja“ wird nichts gezeigt. Der Aufruf geht nur über speicher.js (kein eigenes Netz in dieser Datei).
   ========================================================================== */
import { useCallback, useEffect, useRef, useState } from "react";
import { Btn } from "../../ui/bausteine.jsx";
import { heute } from "../../lib/datum.js";
import { addDays } from "../../regelwerk.js";
import { aenderungenStatus, aenderungenLaden, aenderungenGesehen } from "../../speicher.js";

export const AENDERUNG_TEXTE = Object.freeze({
  titel: "Änderungen im Plan",
  leer: "Im gewählten Zeitraum hat sich nichts geändert.",
  keinVergleich: "Es gibt noch keinen früheren Planstand zum Vergleichen.",
  neu: "neu eingeplant", geaendert: "geändert", entfernt: "nicht mehr eingeplant",
  frei: "frei", entwurf: "Entwurf, noch nicht veröffentlicht",
  gekuerzt: "Die Liste ist gekürzt, weil sie sehr lang ist.",
  fehler: "Die Änderungen konnten nicht angezeigt werden.",
});
export const AENDERUNG_ROLLEN = Object.freeze(["leitung", "planer"]);
const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, maxWidth: "100%", overflowWrap: "anywhere" };
const ARTEN = ["neu", "geaendert", "entfernt"];
const datumDe = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "");
const dienst = (x) => (x && typeof x.kurz === "string" ? x.kurz : AENDERUNG_TEXTE.frei);
const zeit = (z) => (z && z.beginn && z.ende ? `${z.beginn}–${z.ende}` : "");

/** @param {{ rolle: string, uebersicht?: any }} props */
export function Aenderungsuebersicht({ rolle, uebersicht }) {
  if (!AENDERUNG_ROLLEN.includes(rolle)) return null;
  const u = uebersicht;
  const rumpf = (() => {
    if (!u || typeof u !== "object" || !Array.isArray(u.ereignisse) || (u.status !== "ok" && u.status !== "kein_vergleich"))
      return <p role="status">{AENDERUNG_TEXTE.fehler}</p>;
    if (u.status === "kein_vergleich") return <p role="status">{AENDERUNG_TEXTE.keinVergleich}</p>;
    if (!u.ereignisse.length) return <p role="status">{AENDERUNG_TEXTE.leer}</p>;
    return (
      <>
        <p role="status">{ARTEN.map((a) => `${u.zaehler && Number.isFinite(u.zaehler[a]) ? u.zaehler[a] : 0} ${AENDERUNG_TEXTE[a]}`).join(" · ")}</p>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {u.ereignisse.map((e, i) => (
            <li key={`${e.personId}|${e.datum}|${i}`} style={{ marginBottom: 6, overflowWrap: "anywhere" }}>
              <strong>{datumDe(e.datum)}</strong>{" "}{typeof e.name === "string" && e.name ? e.name : ""}{": "}
              {AENDERUNG_TEXTE[e.art] || ""}{" ("}{dienst(e.von)}{" → "}{dienst(e.nach)}
              {e.zeiten ? `, ${zeit(e.zeiten.vorher)} → ${zeit(e.zeiten.nachher)}` : ""}{")"}
              {e.entwurf ? ` – ${AENDERUNG_TEXTE.entwurf}` : ""}
            </li>
          ))}
        </ul>
        {u.gekuerzt ? <p role="status">{AENDERUNG_TEXTE.gekuerzt}</p> : null}
      </>
    );
  })();
  return (
    <section aria-label={AENDERUNG_TEXTE.titel} style={RAHMEN}>
      <h3 style={{ marginTop: 0 }}>{AENDERUNG_TEXTE.titel}</h3>
      {rumpf}
      {u && u.zusammenfassung && u.zusammenfassung.verfuegbar === false && typeof u.zusammenfassung.text === "string"
        ? <p>{u.zusammenfassung.text}</p> : null}
    </section>
  );
}

/* --------------------------------------------------------------------------
   Sicht für Beschäftigte (WP-I24): nur die EIGENEN Änderungen, so wie der Server sie liefert (keine Namen, keine
   fremden Personen, keine Entwurfstage). Gezeigt wird nur für die Rolle „mitarbeiter“; der Server entscheidet ohnehin.
   -------------------------------------------------------------------------- */
export const MEINE_AENDERUNG_TEXTE = Object.freeze({
  titel: "Was sich an meinen Diensten geändert hat",
  leer: "Seit deinem letzten Besuch hat sich an deinen Diensten nichts geändert.",
  keinVergleich: "Sobald du „Gesehen“ gewählt hast, zeigen wir dir hier, was sich danach ändert.",
  fehler: "Die Änderungen konnten nicht angezeigt werden.",
});

/** @param {{ rolle: string, uebersicht?: any }} props */
export function MeineAenderungen({ rolle, uebersicht }) {
  if (rolle !== "mitarbeiter") return null;
  const u = uebersicht;
  const rumpf = (() => {
    if (!u || typeof u !== "object" || !Array.isArray(u.ereignisse) || (u.status !== "ok" && u.status !== "kein_vergleich"))
      return <p role="status">{MEINE_AENDERUNG_TEXTE.fehler}</p>;
    if (u.status === "kein_vergleich") return <p role="status">{MEINE_AENDERUNG_TEXTE.keinVergleich}</p>;
    if (!u.ereignisse.length) return <p role="status">{MEINE_AENDERUNG_TEXTE.leer}</p>;
    return (
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {u.ereignisse.map((e, i) => (
          <li key={`${e.datum}|${i}`} style={{ marginBottom: 6, overflowWrap: "anywhere" }}>
            <strong>{datumDe(e.datum)}</strong>{": "}{AENDERUNG_TEXTE[e.art] || ""}{" ("}{dienst(e.von)}{" → "}{dienst(e.nach)}
            {e.zeiten ? `, ${zeit(e.zeiten.vorher)} → ${zeit(e.zeiten.nachher)}` : ""}{")"}
          </li>
        ))}
      </ul>
    );
  })();
  return (
    <section aria-label={MEINE_AENDERUNG_TEXTE.titel} style={RAHMEN}>
      <h3 style={{ marginTop: 0 }}>{MEINE_AENDERUNG_TEXTE.titel}</h3>
      {rumpf}
    </section>
  );
}

/* --------------------------------------------------------------------------
   Karte „Änderungen seit dem letzten Besuch“ (Einhängepunkt Prioritäten). Beschäftigte sehen nur die eigenen Änderungen
   (der Server filtert), Planung und Leitung die Liste des Plans. Zeitraum: heute bis in vier Wochen. „Gesehen“ merkt den
   heutigen Stand auf dem Server. Nein, unklar oder Fehler des Status heißt: nichts zeigen, auch keinen Platzhalter.
   -------------------------------------------------------------------------- */
export const AENDERUNGEN_TAGE = 28;
export const AENDERUNGEN_KNOPF = "Gesehen";

export function AenderungenKarte({ rolle, status = aenderungenStatus, laden = aenderungenLaden, merken = aenderungenGesehen }) {
  const [art, setArt] = useState(null);
  const [u, setU] = useState(null);
  const [busy, setBusy] = useState(false);
  const aktiv = useRef(true);
  const zeitraum = useCallback(() => { const von = heute(); return { von, bis: addDays(von, AENDERUNGEN_TAGE - 1) }; }, []);
  const lesen = useCallback(async () => {
    try {
      const r = await laden(zeitraum());
      if (aktiv.current) setU(r.status === 200 && r.daten ? r.daten : { fehler: true });
    } catch { if (aktiv.current) setU({ fehler: true }); }
  }, [laden, zeitraum]);
  useEffect(() => {
    aktiv.current = true;
    status().then((s) => {
      if (aktiv.current && s && s.verfuegbar === true && (s.art === "planung" || s.art === "eigene")) { setArt(s.art); lesen(); }
    }).catch(() => {});
    return () => { aktiv.current = false; };
  }, [status, lesen]);
  if (!art) return null;
  if (art === "planung" && !AENDERUNG_ROLLEN.includes(rolle)) return null;
  if (art === "eigene" && rolle !== "mitarbeiter") return null;
  const gesehen = async () => {
    setBusy(true);
    try { await merken(zeitraum()); } catch { /* der Stand bleibt, wie er war */ }
    if (aktiv.current) setBusy(false);
  };
  return (
    <div className="abschnitt">
      {art === "planung" ? <Aenderungsuebersicht rolle={rolle} uebersicht={u} /> : <MeineAenderungen rolle={rolle} uebersicht={u} />}
      <div className="abschnitt-sub"><Btn onClick={gesehen} disabled={busy}>{AENDERUNGEN_KNOPF}</Btn></div>
    </div>
  );
}
