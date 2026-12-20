/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { useListenFenster, ListenFensterLeiste } from "../lib/listenfenster.js";
import { aktiveImZeitraum, istStunden, sollStunden, teilzeitProfil, personTag } from "../lib/fachlogik.js";
import { einheitenImZeitraum } from "../../server/lib/fachpruefung.mjs";
import { H1, Seg, Card, klickbar, Pill } from "../ui/bausteine.jsx";
import { Zeitwahl, Legende } from "../gestalt/ansichten.jsx";
import { istVerfuegbar, zeitraumJahr, ISTDATEN_TEXT } from "../istdaten.js";
import { pad } from "../regelwerk.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { n1, sgn } from "../lib/format.js";
import { MON, heute } from "../lib/datum.js";
import { JahresKarten } from "../komponenten/uebersichten-2.jsx";
import { urlaubskonto } from "../lib/fachlogik.js";
import { dim_ } from "../regelwerk.js";
import { GELTUNG_UNKLAR_TEXT } from "./einsatzplan.jsx";
import { JahresUebersicht } from "../komponenten/jahresuebersicht.jsx";

/* W197 (Befund B3, Regel F26/W171): derselbe Hinweis wie im Personaleinsatz, mit dem Namen dieser Ansicht. */
export const GELTUNG_UNKLAR_JAHR_TEXT = GELTUNG_UNKLAR_TEXT.replace("der Personaleinsatz", "die Jahresansicht");

const MONATE_INDIZES = Array.from({ length: 12 }, (_, i) => i);

/* =============================== JAHRESANSICHT ========================== */
export function Jahresansicht({ sitz, ym, oeffnePerson }) {
  const m = sitz.mandant;
  const [jahr, setJahr] = useState(Number(ym.slice(0, 4)));
  /* W197 (Befund B3): Beim Betriebsrat ohne Personenbindung trägt die Sitzungsperson keinen Bereich; dann gilt allein der
     vom Server bestimmte Geltungsbereich (sichtGeltung, wie einsatzplan.jsx, F26/W171). Nicht eindeutig: keine Einheit,
     ein Hinweis statt einer stummen Liste. Keine Erweiterung auf den Betrieb, keine zusätzlichen Daten. */
  const geltung = m.sichtGeltung && typeof m.sichtGeltung === "object" ? m.sichtGeltung : null;
  /* W197: „ALLE“ (ausdrücklich betriebsweit eingeräumt): alle Einheiten wählbar, Start bei der ersten. */
  const [eid, setEid] = useState(geltung && geltung.einheit !== "ALLE" ? geltung.einheit
    : !geltung && sitz.person && sitz.person.bereich !== "ALLE" ? sitz.person.bereich : (m.einheiten[0] && m.einheiten[0].id) || "");
  /* Wer an irgendeinem Tag des Jahres beschäftigt ist und dabei der Einheit angehört (W1-Livelauf 2026-12-03: vorher
     Stichtag 15.06., ein Eintritt danach fehlte im ganzen laufenden Jahr). */
  const leute = useMemo(() => {
    const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
    return aktiveImZeitraum(m, von, bis).filter((p) => einheitenImZeitraum(p, von, bis).includes(eid));
  }, [m, jahr, eid]);
  const monate = MONATE_INDIZES;
  /* Designreferenz 10: Karten mit Säulen (Stunden je Monat). Die bisherige Abweichung vom Soll bleibt wählbar. */
  const [form, setForm] = useState("saeulen");
  const fenster = useListenFenster(leute.length, 60, `${eid}|${jahr}|${form}`);
  const sichtbareLeute = useMemo(() => leute.slice(0, fenster.zeigen), [leute, fenster.zeigen]);

  return (
    <div className="plan-kompakt ja-kompakt">
      <H1 sub="Zwölf Monate auf einen Blick — für Urlaubsgespräche, Belastungsvergleiche und die Jahresplanung."
        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Seg value={eid} onChange={setEid}
            options={m.einheiten.filter((e) => !geltung || geltung.einheit === "ALLE" || e.id === geltung.einheit).map((e) => ({ id: e.id, label: e.name.replace(m.einheitLabel, "").trim() || e.name }))} />
          <Seg value={form} onChange={setForm}
            options={[{ id: "saeulen", label: "Säulen" }, { id: "abweichung", label: "Abweichung" }, { id: "tabelle", label: "Tabelle" }]} />
          <Zeitwahl mitte={String(jahr)} onZurueck={() => setJahr(jahr - 1)} onWeiter={() => setJahr(jahr + 1)} />
        </div>}>Jahresansicht</H1>

      {geltung && !geltung.einheit ? (
        <p role="status" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: C.dim, maxWidth: "80ch" }}>{GELTUNG_UNKLAR_JAHR_TEXT}</p>
      ) : form === "tabelle" ? (
      <JahresUebersicht sitz={sitz} m={m} jahr={jahr} einheitId={eid} />
      ) : form === "saeulen" ? (<>
      <JahresKarten m={m} leute={sichtbareLeute} jahr={jahr} ymHeute={heute().slice(0, 7)} oeffnePerson={oeffnePerson} />
      <ListenFensterLeiste fenster={fenster} gesamt={leute.length} schwelle={60} einheit="Personen" />
      <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 8 }}>
        Säule: Stunden je Monat · grün: Monat mit Urlaub · blass: geplant. Karte antippen öffnet die Person.</div>
      </>) : (<>
      <Card style={{ overflowX: "auto" }}>
        <div style={{ padding: 20, display: "grid", gap: "22px 40px",
          gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,540px),1fr))" }}>
          {sichtbareLeute.map((p) => {
            const ohneIst = !istVerfuegbar(m, p, zeitraumJahr(jahr));
            const istJe = ohneIst ? null : monate.map((i) => istStunden(m, p, `${jahr}-${pad(i + 1)}`).gesamt);
            const jahresIst = !istJe || istJe.some((x) => x === null || x === undefined) ? null : istJe.reduce((a, x) => a + x, 0);
            /* Ein Monat ohne verfügbares Soll (abgeschlossen, Eintrag nicht sichtbar — Nachtrag dritter Review N-e):
               keine Jahressumme statt einer zu kleinen. */
            const sollJe = monate.map((i) => sollStunden(m, p, `${jahr}-${pad(i + 1)}`));
            const jahresSoll = sollJe.some((x) => x === null || x === undefined) ? null : sollJe.reduce((a, x) => a + x, 0);
            const url = urlaubskonto(m, p, jahr);
            return (
              <div key={p.id} style={{ minWidth: 0 }}>
                {/* WP-40 (WCAG 2.5.3): kein eigener Name; die Zeile heißt, was sichtbar in ihr steht. */}
                <div {...klickbar(() => oeffnePerson(p.id))}
                  style={{ display: "flex", alignItems: "baseline",
                  gap: 12, marginBottom: 7, cursor: "pointer", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{p.nachname}, {p.vorname}</span>
                  {p.teilzeit && p.teilzeit.aktiv && <Pill size="sm">Teilzeit {Math.round(teilzeitProfil(m, p).quote * 100)} %</Pill>}
                  {p.springer && <Pill size="sm" tone="violet">Springer</Pill>}
                  <span style={{ fontSize: 12, color: C.dimmer, ...NUM }}>
                    {jahresIst === null ? `Ist nicht verfügbar · Soll ${jahresSoll === null ? "nicht verfügbar" : `${n1(jahresSoll)} h`}`
                      : jahresSoll === null ? `${n1(jahresIst)} h · Soll nicht verfügbar` : `${n1(jahresIst)} von ${n1(jahresSoll)} h · ${sgn(jahresIst - jahresSoll)} h`}{url.anspruch === null ? "" : ` · Urlaub ${url.genommen}/${url.anspruch}`}</span>
                </div>
                {/* Zwölf Blöcke statt 365 Härchen.

                    Vorher wurde je Tag ein Balken von fünf Pixeln gezeichnet,
                    und der Unterschied zwischen Dienst und Abwesenheit lief
                    allein über die Deckkraft — der schwächste Kanal, den es
                    gibt, und bei dieser Breite praktisch unsichtbar.

                    Die Überschrift verspricht Belastungsvergleiche. Vergleichen
                    heißt: zwischen Personen. Dafür braucht es eine Größe je
                    Monat, die man quer lesen kann, kein Tagesdetail. Das
                    Tagesdetail steht weiterhin im Titel jedes Blocks. */}
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "flex-end" }}>
                  {monate.map((mo) => {
                    const ist = istJe ? istJe[mo] : null;
                    const soll = sollJe[mo];
                    const ohneSoll = soll === null || soll === undefined;
                    /* Ohne Ist- oder Soll-Daten kein Ausschlag — weder Mehrarbeit noch Unterdeckung. */
                    const quote = ist === null || ohneSoll ? 1 : soll > 0 ? ist / soll : 0;
                    const tage = dim_(jahr, mo);
                    let abwTage = 0, urlaubTage = 0;
                    for (let i = 1; i <= tage; i++) {
                      const t = personTag(m, p, `${jahr}-${pad(mo + 1)}-${pad(i)}`);
                      if (t.abwesenheit) { abwTage++; if (t.abwesenheit.art === "urlaub") urlaubTage++; }
                    }
                    /* Gezeigt wird die Abweichung vom Soll, nicht die
                       Auslastung selbst.

                       Der erste Entwurf füllte den Block proportional zur
                       Auslastung — bei Werten um hundert Prozent sahen dann
                       alle Monate gleich aus, und genau der Unterschied
                       zwischen 98 und 106 Prozent ist die Information, um
                       die es geht. Jetzt liegt die Nulllinie in der Mitte:
                       nach oben Mehrarbeit, nach unten Unterdeckung. Ein
                       Ausschlag von fünf Prozent ist damit sichtbar. */
                    const abw = quote - 1;
                    const ueber = abw >= 0;
                    /* Zwanzig Prozent Abweichung füllen die halbe Höhe aus. */
                    const balken = soll > 0
                      ? Math.max(2, Math.min(16, Math.round(Math.abs(abw) / 0.2 * 16))) : 0;
                    const ton = abw > 0.15 ? C.danger : abw > 0.08 ? C.warn
                      : abw < -0.15 ? "var(--v4-info)" : C.accent;
                    const prozent = soll > 0 ? Math.round(quote * 100) : 0;
                    return (
                      <div key={mo} title={(ist === null ? `${MON[mo]} ${jahr} · Soll ${ohneSoll ? "nicht verfügbar" : `${n1(soll)} h`} · ${ISTDATEN_TEXT}`
                        : `${MON[mo]} ${jahr} · ${ohneSoll ? `${n1(ist)} h · Soll nicht verfügbar` : `${n1(ist)} von ${n1(soll)} h` + (soll > 0 ? ` (${prozent} %, ${sgn(Math.round(ist - soll))} h)` : " (kein Soll)")}`)
                        + (abwTage ? ` · ${abwTage} Tage abwesend${urlaubTage ? `, davon ${urlaubTage} Urlaub` : ""}` : "")}
                        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "default" }}>
                        <div style={{ width: 40, height: 36, background: C.flaecheStill, borderRadius: "var(--v4-r-klein)",
                          position: "relative", overflow: "hidden" }}>
                          {/* Die Nulllinie: hundert Prozent des Monatssolls */}
                          <span style={{ position: "absolute", left: 0, right: 0, top: 18, height: 1,
                            background: C.lineStark, opacity: .8 }} />
                          {soll > 0 && ist !== null && (
                            <span style={{ position: "absolute", left: 4, right: 4,
                              ...(ueber ? { bottom: 18 } : { top: 19 }),
                              height: balken, background: ton,
                              opacity: ton === C.accent ? .6 : .95, borderRadius: 1 }} />)}
                          {abwTage > 0 && (
                            <span title={`${abwTage} Tage abwesend`} style={{ position: "absolute", top: 0, left: 0,
                              height: 3, width: `${Math.min(100, Math.round(abwTage / tage * 100))}%`,
                              background: C.ok }} />)}
                        </div>
                        <span style={{ fontSize: 9, color: C.dimmer, ...NUM }}>{MON[mo].slice(0, 3)}</span>
                      </div>);
                  })}
                </div>
              </div>);
          })}
        </div>
        <ListenFensterLeiste fenster={fenster} gesamt={leute.length} schwelle={60} einheit="Personen" />
      </Card>
      <Legende style={{ marginTop: 16 }} punkte={[
        { ton: "accent", label: "im Rahmen", farbig: false },
        { ton: "warn", label: "über Soll", farbig: false },
        { ton: "danger", label: "deutlich über Soll", farbig: false },
        { ton: "violet", label: "unter Soll", farbig: false },
        { ton: "ok", label: "Abwesenheit", farbig: false }]} />
      <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 8 }}>
        Die Mittellinie ist das Monatssoll. Nach oben Mehrarbeit, nach unten Unterdeckung.</div>
      </>)}
    </div>);
}
