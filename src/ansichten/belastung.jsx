/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { C } from "../farben.js";
import { Leer, Card, Avatar, Seg, H1, Pill } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { zahl } from "../lib/format.js";
import { Sparkline, Fortschritt, Erklaerkasten } from "../gestalt/bausteine.jsx";
import { Kennzahlen, Leitraster, Seitenkarte } from "../gestalt/ansichten.jsx";
import { UebersichtStil } from "../komponenten/uebersichten.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { ERMUEDUNG_STUFEN, belastungNurBereich, belastungsBildFuerSitz } from "../lib/belastung.js";


/* ==========================================================================
   BELASTUNG — Ansicht für Planung und Leitung (und Schichtverantwortung für den eigenen Bereich)
   Wer trägt gerade zu viel? Nicht als Sperre, sondern als Hinweis vor der
   nächsten Planungsrunde.
   ========================================================================== */
export function Belastung({ sitz, akt, gehZu }) {
  const nurBereich = belastungNurBereich(sitz);
  const [tage, setTage] = useState(28);
  const bild = useMemo(() => belastungsBildFuerSitz(sitz, tage), [sitz, tage]);
  const [offen, setOffen] = useState(null);

  const zaehl = {
    hoch: bild.filter((x) => x.e.stufe === "hoch").length,
    erhoeht: bild.filter((x) => x.e.stufe === "erhoeht").length,
    normal: bild.filter((x) => x.e.stufe === "normal").length,
  };

  return (
    <div className="plan-kompakt bl-kompakt">
      <H1 rubrik="Auswertung"
        sub="Die Ruhezeitprüfung sieht immer nur zwei Dienste. Hier steht, was sich über Wochen aufbaut — Nachtanteil, Serien, Rückwärtswechsel, Stundenkonto."
        right={<Seg value={String(tage)} onChange={(v) => setTage(Number(v))}
          options={[{ id: "14", label: "14 Tage" }, { id: "28", label: "28 Tage" },
            { id: "56", label: "8 Wochen" }]} />}>
        Belastung</H1>

      <Kennzahlen kacheln={[
        { label: "Hoch", wert: zahl(zaehl.hoch), ton: "danger", hervor: zaehl.hoch ? "danger" : undefined,
          sub: "vor weiteren Einsätzen ansprechen" },
        { label: "Erhöht", wert: zahl(zaehl.erhoeht), ton: "warn", hervor: zaehl.erhoeht ? "warn" : undefined,
          sub: "bei der nächsten Planung beachten" },
        { label: "Unauffällig", wert: zahl(zaehl.normal), ton: "ok", sub: "im üblichen Rahmen" },
        { label: "Betrachtet", wert: zahl(bild.length), sub: `Personen über ${tage} Tage` }]} />

      <Leitraster seiteBreite={340}
        haupt={bild.length === 0 ? (
          <Card><Leer titel="Keine Daten"
            text="Sobald Dienste geplant und gefahren wurden, entsteht hier das Bild." /></Card>
        ) : (
          /* Referenz 32: je Person eine Karte (Kürzel, Name, Dienste · Nachtanteil · Serie, Stufe, Punktebalken mit Zahl);
             ein Klick klappt die Gründe in der Karte auf. Leitung/Planung nach Belastung; Schichtverantwortung nach Namen (R-03). */
          <div className="kartenraster" role="list" aria-label={nurBereich ? "Personen deines Bereichs, nach Namen geordnet" : "Personen, nach Belastung geordnet"}>
            {bild.map(({ person: p, e }) => {
              const st = ERMUEDUNG_STUFEN[e.stufe];
              const auf = offen === p.id;
              const ton = e.stufe === "hoch" ? "danger" : e.stufe === "erhoeht" ? "warn" : "ok";
              return (
                <div key={p.id} role="listitem" className={`karte kachel-karte${auf ? " kachel-karte-breit" : ""}`}>
                  <button type="button" className="kachel-karte-knopf" onClick={() => setOffen(auf ? null : p.id)} aria-expanded={auf}>
                    <span className="kachel-karte-kopf">
                      <Avatar person={p} size="sm" />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 14.5, fontWeight: 640 }}>
                          {p.vorname} {p.nachname}</span>
                        <span style={{ display: "block", fontSize: 12.5, color: C.dim, marginTop: 2 }}>
                          {zahl(e.dienste)} Dienste · {e.nachtanteil} % nachts
                          {e.serie > 0 ? ` · Serie ${e.serie}` : ""}</span>
                      </span>
                      <Pill size="sm" tone={st.ton}>{st.label}</Pill>
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span style={{ flex: 1 }}>
                        <Fortschritt wert={Math.min(100, e.punkte)} hoehe={8} ton={ton}
                          label={`Belastung ${Math.round(e.punkte)} von 100 Punkten`} /></span>
                      <span aria-hidden="true" style={{ fontSize: 13.5, fontWeight: 660, minWidth: 26, textAlign: "right", ...NUM }}>{Math.round(e.punkte)}</span>
                    </span>
                  </button>

                  {auf && (
                    <div>
                      <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6,
                        marginBottom: 14 }}>{st.text}</div>
                      {e.gruende.length === 0 ? (
                        <div style={{ fontSize: 13.5, color: C.dim }}>
                          Keine auffälligen Einzelwerte.</div>
                      ) : (
                        <div style={{ display: "grid", gap: 9 }}>
                          {e.gruende.map((g, gi) => (
                            <div key={gi} style={{ display: "flex", alignItems: "center", gap: 12,
                              fontSize: 13.5, flexWrap: "wrap" }}>
                              <span style={{ minWidth: 180, fontWeight: 550 }}>{g.was}</span>
                              <span style={{ flex: 1, color: C.dim }}>{g.wert}</span>
                              <span style={{ color: C.dim, ...NUM }}>+{g.punkte}</span>
                            </div>))}
                        </div>)}
                      <div style={{ display: "flex", gap: 20, marginTop: 16, fontSize: 12.5,
                        color: C.dim, flexWrap: "wrap" }}>
                        <span>Nachtanteil {e.nachtanteil} %</span>
                        <span>Wochenenden {e.wochenendanteil} %</span>
                        <span>Rückwärtswechsel {zahl(e.wechsel)}</span>
                        <span>Stundenkonto {e.konto} h</span>
                      </div>
                    </div>)}
                </div>);
            })}
          </div>)}
        seite={<>
          {bild.length > 0 && (
            <Seitenkarte titel={nurBereich ? "Verteilung im Bereich" : "Verteilung im Betrieb"} sub="Personen je Punktebereich, von 0 bis 100.">
              <Sparkline art="saeulen" hoehe={70} hervor={10}
                daten={Array.from({ length: 10 }, (_, k) => bild.filter((x) =>
                  Math.min(99, Math.floor(x.e.punkte)) >= k * 10 && Math.min(99, Math.floor(x.e.punkte)) < (k + 1) * 10).length)}
                beschriftung={`Verteilung der Belastungspunkte auf zehn Bereiche: ${zaehl.normal} unauffällig, ${zaehl.erhoeht} erhöht, ${zaehl.hoch} hoch`} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: C.dim, marginTop: 6 }}>
                <span>0 Punkte</span><span>100 Punkte</span></div>
            </Seitenkarte>)}
          {/* Referenz 32: Legende als dunkle Karte (Bausteine aus komponenten/uebersichten.jsx), je Stufe eine Zeile mit Schwelle. */}
          <UebersichtStil />
          <section className="uv-k dunkel" aria-label="Was die Stufen bedeuten" style={{ marginBottom: 16 }}>
            <div className="uv-kopf">
              <span className="uv-chip" aria-hidden="true"><Icon n="saeulen" size={18} /></span>
              <div><h2>Was die Stufen bedeuten</h2><small>Punkte 0 bis 100</small></div>
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              {Object.entries(ERMUEDUNG_STUFEN).map(([id, st]) => (
                <div key={id} className="stufenzeile">
                  <span className="uv-pill" style={{ flex: "none" }}>ab {st.ab}</span>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ fontSize: 13.5 }}>{st.label}</b>
                    <div className="uv-leise" style={{ fontSize: 12.5, lineHeight: 1.45, marginTop: 2 }}>{st.text}</div>
                  </div>
                </div>))}
            </div>
          </section>
          <Erklaerkasten>
            Die Bewertung sperrt niemanden. Wer sperrt, wo das Gesetz es nicht verlangt,
            erzeugt Umgehungen — und dann steht die Belastung nirgends mehr. Sie ist als
            Hinweis vor der nächsten Planungsrunde gedacht, nicht als Urteil.
          </Erklaerkasten>
        </>} />
    </div>);
}
