/* ==========================================================================
   P18-10 b — Entwurfsansicht des Monats (WP-23 Option C). Eingehängt genau einmal in App.jsx als Steckplatz `entwurf` des
   Monatsplans (monatsplan.jsx, unter der Freigabeleiste; 17399e55, W3), nicht in der Navigation. „Stand vom … (Version N)“
   für Beschäftigte (P18-10 c) steht nicht hier, sondern in standHinweis (src/lib/entwurfsansicht.js).

   Differenzliste (veröffentlicht → Entwurf, Herkunft), Verwerfen je Zelle oder ganz, Konflikt je Zelle lösen
   („Meinen Entwurf behalten“ / „Veröffentlichten Wert übernehmen“) und der Veröffentlichungsdialog in zwei Schritten:
   erst der Prüfmodus des Servers (Änderungen, Betroffene, Konflikte, Befunde, geänderte Stammdaten), dann Veröffentlichen.
   Verlangt der Server Bestätigungen, fragt die bekannte Bestätigungsfrage; der zweite Versuch trägt sie mit.
   Dunkel: ohne ENTWURFSMODELL_AN genau true, ohne Marke des Betriebs oder ohne plan.publish nichts.
   Props: sitz (Sitzung der Oberfläche), ym, kontext (Kontext der Aktionen: ref, melde, wer, serverstandNachladen).
   ========================================================================== */
import { useState, useEffect } from "react";
import { C } from "../farben.js";
import { fKurz } from "../lib/datum.js";
import { darf, krankRolle } from "../lib/berechtigung.js";
import { Card, Btn, Pill } from "../ui/bausteine.jsx";
import { abs2Teile } from "../../server/lib/ruhezeit-ausnahme.mjs";
import { Bestaetigungsfrage } from "../ansichten/bestaetigungsfrage.jsx";
import { entwurfAktiv, differenzListe, HERKUNFT_TEXT, entwurfVerwerfen, konfliktLoesen, veroeffentlichungPruefen,
  veroeffentlichen, bestaetigungenFuer, pruefungGilt } from "../lib/entwurfsansicht.js";

export function EntwurfAnsicht({ sitz, ym, kontext }) {
  const m = sitz && sitz.mandant;
  const [laeuft, setLaeuft] = useState(false);
  const [pruefung, setPruefung] = useState(null);
  const [lage, setLage] = useState(null);
  /* Review W10 L-40: ändert sich der Stand (Basisversion oder Entwurf), gilt die Prüfung nicht mehr — Dialog und Bestätigungsfrage zu. */
  const gilt = pruefungGilt(pruefung, m, ym);
  useEffect(() => { if (pruefung && !gilt) { setPruefung(null); setLage(null); } }, [pruefung, gilt]);
  /* W70: Escape schließt den Prüf-Dialog (nur solange keine Bestätigungsfrage darüber liegt). */
  useEffect(() => {
    if (!pruefung || !gilt || lage) return;
    const onTaste = (e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); setPruefung(null); } };
    window.addEventListener("keydown", onTaste);
    return () => window.removeEventListener("keydown", onTaste);
  }, [pruefung, gilt, lage]);
  if (!entwurfAktiv(m) || !darf(sitz, "plan.publish")) return null;
  const d = differenzListe(m, ym, new Date());
  const dienst = (id) => { if (id === "-") return "frei"; const x = (m.dienstarten || []).find((y) => y.id === id); return x ? x.name : String(id ?? "—"); };
  const mit = (f) => async (...a) => { setLaeuft(true); try { return await f(...a); } finally { setLaeuft(false); } };
  const pruefen = mit(async () => { setPruefung(await veroeffentlichungPruefen(kontext, ym)); });
  const freigeben = mit(async (best) => {
    if (!pruefung) return;
    const e = await veroeffentlichen(kontext, ym, best, pruefung.stand);
    if (e.bestaetigen) { setLage(e.bestaetigen); return; }
    setLage(null);
    setPruefung(null);
  });
  const verwerfen = mit(async (keys) => { setPruefung(null); await entwurfVerwerfen(kontext, ym, keys); });
  const loesen = mit(async (k, wahl) => { setPruefung(null); await konfliktLoesen(kontext, ym, k, wahl); });

  return (
    <Card style={{ padding: "14px 20px", marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ fontWeight: 650, flex: 1 }}>Entwurf · {d.zeilen.length} Änderung{d.zeilen.length === 1 ? "" : "en"}</div>
        {d.konflikte > 0 && <Pill tone="danger">{d.konflikte} Konflikt{d.konflikte === 1 ? "" : "e"}</Pill>}
        {d.verfallen > 0 && <Pill tone="warn">{d.verfallen} verfallen</Pill>}
        <Btn kind="quiet" disabled={laeuft || !d.zeilen.length} onClick={() => {
          if (typeof window === "undefined" || window.confirm("Den ganzen Entwurf dieses Monats verwerfen?")) verwerfen(null); }}>Alles verwerfen</Btn>
        <Btn kind="primary" disabled={laeuft || !d.zeilen.length} onClick={pruefen}>Veröffentlichen …</Btn>
      </div>
      {d.zeilen.length === 0 && <div style={{ fontSize: 13, color: C.dim }}>Kein offener Entwurf in diesem Monat.</div>}
      <div style={{ display: "grid", gap: 6 }}>
        {d.zeilen.map((z) => (
          <div key={z.schluessel} className="karte" style={{ padding: "8px 12px", fontSize: 13, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600, minWidth: 160 }}>{z.name}</span>
            <span style={{ minWidth: 70 }}>{fKurz(z.tag)}</span>
            <span style={{ flex: 1 }}>{dienst(z.vorher)} → <b>{dienst(z.nachher)}</b></span>
            <span style={{ color: C.dim }}>{HERKUNFT_TEXT[z.herkunft] || z.herkunft}</span>
            {z.konflikt ? (<>
              <Pill tone="danger">Konflikt</Pill>
              <Btn size="sm" disabled={laeuft} onClick={() => loesen(z.schluessel, "meins")}>Meinen Entwurf behalten</Btn>
              <Btn size="sm" disabled={laeuft} onClick={() => loesen(z.schluessel, "veroeffentlicht")}>Veröffentlichten Wert übernehmen</Btn>
            </>) : (
              <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => verwerfen([z.schluessel])}>Verwerfen</Btn>)}
          </div>))}
      </div>
      {pruefung && gilt && (
        <div role="dialog" aria-label="Veröffentlichung prüfen" className="karte" style={{ marginTop: 14, padding: "12px 14px", fontSize: 13.5 }}>
          <div style={{ fontWeight: 650, marginBottom: 6 }}>Prüfung vor der Veröffentlichung</div>
          <div>{pruefung.aenderungen} Änderung{pruefung.aenderungen === 1 ? "" : "en"} für {pruefung.betroffene} Person{pruefung.betroffene === 1 ? "" : "en"}</div>
          {pruefung.konflikte > 0 && <div style={{ color: C.danger }}>{pruefung.konflikte} Konflikt{pruefung.konflikte === 1 ? "" : "e"} — bitte zuerst oben lösen.</div>}
          {pruefung.sperrend > 0 && <div style={{ color: C.danger }}>Eine Regel sperrt die Veröffentlichung — bitte den Entwurf ändern.</div>}
          {pruefung.ruheUnter > 0 && <div style={{ color: C.danger }}>{pruefung.ruheUnter} Ruhezeit{pruefung.ruheUnter === 1 ? "" : "en"} unter 11 Stunden (§ 5 ArbZG) — sie werden an der Veröffentlichung vermerkt und gelten nicht als regelkonform. Eine Bestätigung ist keine rechtliche Ausnahme.</div>}
          {pruefung.ruheAbs2 > 0 && <div>{pruefung.ruheAbs2} Verkürzung{pruefung.ruheAbs2 === 1 ? "" : "en"} nach § 5 Abs. 2 ArbZG mit hinterlegten Voraussetzungen und erfülltem oder eingeplantem Ausgleich{abs2Teile({ abs2: pruefung.ruheAbs2Zustaende }, ["erfuellt", "geplant"])}.</div>}
          {pruefung.warnend > 0 && <div>{pruefung.warnend} Warnung{pruefung.warnend === 1 ? "" : "en"} — sie werden beim Veröffentlichen bestätigt.</div>}
          {pruefung.stammdatenGeaendert && <div>Stammdaten (etwa die Schichtfolge) haben sich seit der letzten Veröffentlichung geändert; diese Wirkung geht mit.</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 10 }}>
            <Btn kind="quiet" onClick={() => setPruefung(null)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={laeuft || !pruefung.freigebbar} onClick={() => freigeben()}>Jetzt veröffentlichen</Btn>
          </div>
        </div>)}
      {lage && (
        <Bestaetigungsfrage lage={lage} m={m} rolle={krankRolle(sitz)} onSchliessen={() => setLage(null)}
          onBestaetigen={(gelesen, sammel, begruendung) => freigeben(bestaetigungenFuer(m, lage, gelesen, sammel, kontext.wer(), begruendung))} />)}
    </Card>);
}
