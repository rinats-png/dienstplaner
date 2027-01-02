/* ==========================================================================
   PLAN-GUTACHTEN (WP-I34, F18) — Knopf „Gutachten erstellen“ im Monatsplan

   Zeigt die BERECHNETEN Sätze des Servers (server/lib/intelligence/funktionen/gutachten.mjs). Es steht nichts von „KI“ darauf.
   Nur Leitung und Planung; ohne Freigabe des Servers wird nichts gerendert. Ändert nichts am Plan.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import { Btn, Card } from "../../ui/bausteine.jsx";
import { fLang } from "../../lib/datum.js";
import { VERBESSERN_OEFFNEN } from "../../komponenten/planer-verbessern.jsx";
import { gutachtenStatus, gutachtenLaden, planerAuftragSenden, zugangsdaten } from "../../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./fehler-meldungen.js";

export const istDemoGutachten = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};

export const GUTACHTEN_KI_CREDITS = 8;
export const GUTACHTEN_ROLLEN = Object.freeze(["leitung", "planer"]);
export const GUTACHTEN_UI = Object.freeze({
  titel: "Plan-Gutachten", knopf: "Gutachten erstellen", wartet: "Wird berechnet …", gut: "Gut aufgebaut", konflikte: "Konflikte",
  eng: "Wo es eng werden kann", empfehlung: "Empfehlung", tage: "Tage", weitere: "weitere", schritt: "Möglicher Schritt",
  probe: "Tage ohne Ersatz bei Ausfall", belege: "Prüfbelege (Zählwerte)",
  kiKnopf: `KI-Zusammenfassung erstellen (${GUTACHTEN_KI_CREDITS} Credits)`,
  kiBestaetigung: `Die KI-Zusammenfassung verbraucht bis zu ${GUTACHTEN_KI_CREDITS} Credits. Bitte ausdrücklich freigeben, um fortzufahren.`,
  kiFreigeben: `Mit ${GUTACHTEN_KI_CREDITS} Credits freigeben`,
  kiAbbrechen: "Abbrechen",
  kiRueckfall: "Die KI-Zusammenfassung ist derzeit nicht verfügbar. Das berechnete Gutachten bleibt unverändert.",
  kiTransparenz: "KI-gestützter Entwurf · nicht veröffentlicht · rechtlich nicht geprüft · keine Personenbewertung.",
  verbessern: "Weg zum verbesserten Plan", verbessernLaeuft: "Verbesserungen werden berechnet …",
  verbessernFehlt: "Die Verbesserungen konnten nicht berechnet werden.", ansehen: "Optimierten Vorschlag ansehen",
  aus: "Das Plan-Gutachten ist derzeit nicht freigeschaltet oder pausiert.",
  verboten: "Das Plan-Gutachten steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  ungueltig: "Die Anfrage konnte nicht verarbeitet werden. Bitte den gewählten Monat prüfen.",
  voruebergehend: "Das Plan-Gutachten ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.", fehler: "Das Gutachten konnte nicht erstellt werden. Bitte noch einmal versuchen.",
});

export async function gutachtenHolen(ym, laden = gutachtenLaden, opt = null) {
  try {
    const freigabe = opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe)
      && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
      ? opt.creditsFreigabe
      : undefined;
    const r = opt && typeof opt === "object" ? await laden(ym, opt) : await laden(ym);
    if (r && r.status === 200 && r.daten && Array.isArray(r.daten.konflikte)) {
      const z = r.daten.zusammenfassung;
      const hatKi = Boolean(
        z && z.verfuegbar === true && typeof z.text === "string" && z.text.trim()
        && z.kennzeichnung && z.kennzeichnung.kiGestuetzt === true
        && z.kennzeichnung.entwurf === true && z.kennzeichnung.veroeffentlicht === false,
      );
      return {
        ergebnis: r.daten,
        meldung: freigabe !== undefined && freigabe > 0 && !hatKi ? GUTACHTEN_UI.kiRueckfall : "",
      };
    }
    const strukt = r ? strukturiertenFehlerText(r, r.status, GUTACHTEN_UI) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && r.status === 400) return { ergebnis: null, meldung: GUTACHTEN_UI.ungueltig };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: GUTACHTEN_UI.voruebergehend };
    return { ergebnis: null, meldung: GUTACHTEN_UI.fehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: GUTACHTEN_UI.voruebergehend };
    return { ergebnis: null, meldung: GUTACHTEN_UI.fehler };
  }
}

/** Zahlen zum Verbessern-Modus aus dem Planer-Auftrag; null: nicht zustande gekommen oder überholt (`gilt`). Höchstens rund zwei Minuten. */
export async function verbesserungHolen(auftragId, { abfragen = planerAuftragSenden, warte = () => new Promise((f) => setTimeout(f, 1000)), gilt = () => true } = {}) {
  for (let i = 0; i < 120 && gilt(); i++) {
    let a;
    try { a = await abfragen(auftragId); } catch { return null; }
    const d = a && a.status === 200 ? a.daten : null;
    if (!d) return null;
    if (d.zustand === "fertig") return d.ergebnis && Array.isArray(d.ergebnis.saetze) ? d.ergebnis : null;
    if (d.zustand !== "wartet" && d.zustand !== "laeuft") return null;
    await warte();
  }
  return null;
}

/** Tage als Knöpfe, die den Tag im Monatsplan öffnen; ohne `oeffneTag` als Text. */
const Tage = ({ tage, oeffneTag }) => tage.map((d, i) => <span key={d}>{i ? ", " : ""}{oeffneTag
  ? <Btn size="sm" kind="quiet" onClick={() => oeffneTag(d)}>{fLang(d)}</Btn> : fLang(d)}</span>);

const Saetze = ({ titel, saetze }) => (Array.isArray(saetze) && saetze.length
  ? <><h3>{titel}</h3><ul>{saetze.map((s, i) => <li key={i}>{s}</li>)}</ul></> : null);

const belegZeile = (b) => {
  if (!b || typeof b !== "object") return null;
  if (b.bereich === "besetzung" && Number.isInteger(b.stellen) && Number.isInteger(b.offen)) {
    return `Besetzung: ${b.stellen} Stellen mit Bedarf, ${b.offen} offen, ${Number.isInteger(b.ohneReserve) ? b.ohneReserve : 0} ohne Reserve.`;
  }
  if (b.bereich === "konflikt" && typeof b.stufe === "string" && Number.isInteger(b.anzahl)) {
    return `Konfliktgruppe (${b.stufe}): ${b.anzahl} Befunde.`;
  }
  if (b.bereich === "belastbarkeit" && Number.isInteger(b.geprueft)) {
    return `Belastbarkeitsprobe: ${b.geprueft} geprüft, ${Number.isInteger(b.diensteOhneErsatz) ? b.diensteOhneErsatz : 0} Dienste ohne Ersatz.`;
  }
  if (b.bereich === "verteilung" && Number.isInteger(b.gesamt)) {
    return `Verteilung: ${Number.isInteger(b.eingehalten) ? b.eingehalten : 0} von ${b.gesamt} eingehalten, ${Number.isInteger(b.verletzt) ? b.verletzt : 0} verletzt.`;
  }
  return null;
};

export function GutachtenText({ ergebnis, oeffneTag = null }) {
  if (!ergebnis || !Array.isArray(ergebnis.konflikte)) return null;
  const T = GUTACHTEN_UI;
  const belegZeilen = Array.isArray(ergebnis.belege) ? ergebnis.belege.map(belegZeile).filter(Boolean) : [];
  return (
    <div>
      <Saetze titel={T.gut} saetze={ergebnis.gut} />
      {ergebnis.konflikte.length > 0 && <>
        <h3>{T.konflikte}</h3>
        <ul>{ergebnis.konflikte.map((k) => <li key={`${k.stufe}|${k.art}`}>
          <strong>{k.stufe} ({k.anzahl}):</strong> {k.thema} {T.tage}: <Tage tage={k.tage} oeffneTag={oeffneTag} />
          {k.weitereTage > 0 ? ` und ${k.weitereTage} ${T.weitere}` : ""}. {T.schritt}: {k.naechsterSchritt}</li>)}</ul>
      </>}
      <Saetze titel={T.eng} saetze={ergebnis.eng} />
      {ergebnis.probe && ergebnis.probe.dienste.length > 0 && <>
        <h3>{T.probe}</h3>
        <ul>{ergebnis.probe.dienste.map((d, i) => <li key={i}>{d.dienst}: <Tage tage={d.tage} oeffneTag={oeffneTag} />
          {d.weitereTage > 0 ? ` und ${d.weitereTage} ${T.weitere}` : ""}</li>)}</ul>
      </>}
      {belegZeilen.length > 0 && <section aria-label={T.belege} data-testid="gutachten-belege">
        <h3>{T.belege}</h3>
        <ul>{belegZeilen.map((z, i) => <li key={i}>{z}</li>)}</ul>
      </section>}
      <p><strong>{T.empfehlung}:</strong> {ergebnis.empfehlung}</p>
      {ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === true
        && typeof ergebnis.zusammenfassung.text === "string" && ergebnis.zusammenfassung.text.trim()
        && ergebnis.zusammenfassung.kennzeichnung && ergebnis.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && ergebnis.zusammenfassung.kennzeichnung.entwurf === true
        && ergebnis.zusammenfassung.kennzeichnung.veroeffentlicht === false && (
        <section aria-label="KI-Entwurf (nicht veröffentlicht)">
          <h3>KI-Entwurf (nicht veröffentlicht)</h3>
          <p>{ergebnis.zusammenfassung.text}</p>
          <p data-testid="gutachten-ki-transparenz">{T.kiTransparenz}</p>
        </section>
      )}
      <p>{ergebnis.hinweis}</p>
    </div>);
}

export function PlanGutachten({ ym, sitz, oeffneTag = null, zeigeVerbessern = () => window.dispatchEvent(new Event(VERBESSERN_OEFFNEN)), status = gutachtenStatus, laden = gutachtenLaden }) {
  const rolle = sitz && sitz.person && sitz.person.rolle;
  const [frei, setFrei] = useState(false);
  const [s, setS] = useState({ busy: false, ergebnis: null, meldung: "" });
  const [kiBestaetigungOffen, setKiBestaetigungOffen] = useState(false);
  const nr = useRef(0);
  useEffect(() => {
    let aktiv = true;
    if (istDemoGutachten()) return () => { aktiv = false; };
    if (GUTACHTEN_ROLLEN.includes(rolle)) status().then((w) => { if (aktiv) setFrei(w === true); }).catch(() => {});
    return () => { aktiv = false; };
  }, [status, rolle]);
  /* Ein Gutachten gehört zu genau einem Monat; beim Verlassen laufende Auftragsabfragen beenden. */
  useEffect(() => { const z = nr; z.current++; setS({ busy: false, ergebnis: null, meldung: "" }); return () => { z.current++; }; }, [ym]);
  useEffect(() => { setKiBestaetigungOffen(false); }, [ym]);
  if (!frei || !GUTACHTEN_ROLLEN.includes(rolle)) return null;
  const holen = async (opt = null) => {
    const meins = ++nr.current;
    const istKi = Boolean(opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe) && opt.creditsFreigabe > 0);
    setKiBestaetigungOffen(false);
    setS((prev) => ({
      busy: true,
      ergebnis: istKi ? prev.ergebnis : null,
      meldung: "",
      ...(istKi ? { verbessert: prev.verbessert, ohneZahlen: prev.ohneZahlen } : {}),
    }));
    const r = opt ? await gutachtenHolen(ym, laden, opt) : await gutachtenHolen(ym, laden);
    if (nr.current !== meins) return;
    const id = r.ergebnis && r.ergebnis.verbesserung && r.ergebnis.verbesserung.auftragId;
    const behalten = (prev) => (r.ergebnis !== null || !istKi ? r.ergebnis : prev.ergebnis);
    setS((prev) => ({
      busy: false,
      ergebnis: behalten(prev),
      meldung: r.meldung,
      rechnet: !!id,
      ...(r.ergebnis === null && istKi ? { verbessert: prev.verbessert, ohneZahlen: prev.ohneZahlen } : {}),
    }));
    if (!id) return;
    const v = await verbesserungHolen(id, { gilt: () => nr.current === meins });
    if (nr.current === meins) setS((prev) => ({ busy: false, ergebnis: behalten(prev), meldung: r.meldung, rechnet: false, verbessert: v, ohneZahlen: !v }));
  };
  const kannKiAnfordern = Boolean(
    s.ergebnis
    && !s.ergebnis.leer
    && !(s.ergebnis.zusammenfassung && s.ergebnis.zusammenfassung.verfuegbar === true),
  );
  return (
    <Card still className="noprint planer-panel" data-testid="plan-gutachten" role="region" aria-label={GUTACHTEN_UI.titel}>
      <h2 className="abschnitt-titel">{GUTACHTEN_UI.titel}</h2>
      <Btn disabled={s.busy} onClick={() => holen()}>{GUTACHTEN_UI.knopf}</Btn>
      {kannKiAnfordern && !kiBestaetigungOffen && (
        <Btn size="sm" kind="quiet" disabled={s.busy} data-testid="gutachten-ki-anfordern" onClick={() => setKiBestaetigungOffen(true)}>
          {GUTACHTEN_UI.kiKnopf}
        </Btn>
      )}
      {kannKiAnfordern && kiBestaetigungOffen && (
        <div role="group" aria-label={GUTACHTEN_UI.kiKnopf} data-testid="gutachten-ki-bestaetigung">
          <p>{GUTACHTEN_UI.kiBestaetigung}</p>
          <Btn size="sm" disabled={s.busy} data-testid="gutachten-ki-freigeben" onClick={() => holen({ creditsFreigabe: GUTACHTEN_KI_CREDITS })}>
            {GUTACHTEN_UI.kiFreigeben}
          </Btn>
          <Btn size="sm" kind="quiet" disabled={s.busy} onClick={() => setKiBestaetigungOffen(false)}>
            {GUTACHTEN_UI.kiAbbrechen}
          </Btn>
        </div>
      )}
      <div role="status" aria-live="polite">{s.busy ? GUTACHTEN_UI.wartet : s.meldung}<GutachtenText ergebnis={s.ergebnis} oeffneTag={oeffneTag} />
        {s.rechnet && <p>{GUTACHTEN_UI.verbessernLaeuft}</p>}{s.ohneZahlen && <p>{GUTACHTEN_UI.verbessernFehlt}</p>}
        {s.verbessert && <Saetze titel={GUTACHTEN_UI.verbessern} saetze={s.verbessert.saetze} />}
        {s.verbessert && s.verbessert.aenderungen > 0 && <Btn onClick={zeigeVerbessern}>{GUTACHTEN_UI.ansehen}</Btn>}
      </div>
    </Card>);
}
