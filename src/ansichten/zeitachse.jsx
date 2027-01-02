/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { zweiterZeiten, ohneUhrzeit, zeitText } from "../lib/format.js";
import { useState, useMemo, Fragment } from "react";
import { heute, fLang, fDatum, fKurz, DOW } from "../lib/datum.js";
import { addDays, montag, pad, toMin, dow } from "../regelwerk.js";
import { tagesband, aktive, personTag, abwArt, sollAnzeige, besetztText } from "../lib/fachlogik.js";

import { klickbar, H1, Seg, Card, Lab, Leer, Avatar, Filterleiste, Schalter, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { lesbar, NUM } from "../ui/thema.js";
import { einheitAm, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { Zeitwahl } from "../gestalt/ansichten.jsx";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { ZeitachseWoche } from "../komponenten/uebersichten-3.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import { wochenBand, tagMitVortag, bandPasst, jetztMinBerlin } from "../komponenten/uebersichten-daten.js";



/* =========================== TAGES- UND WOCHENBAND ====================== */
export function Zeitachse({ sitz, oeffneTag, akt }) {
  const m = sitz.mandant;
  const [datum, setDatum] = useState(heute());
  const [modus, setModus] = useState("woche");
  const [suche, setSuche] = useState("");
  const [nurKnapp, setNurKnapp] = useState(false);
  const woche = Array.from({ length: 7 }, (_, i) => addDays(montag(datum), i));
  const VON = 0, BIS = 24;                      // dargestellter Zeitraum
  const STD = Array.from({ length: BIS - VON + 1 }, (_, i) => VON + i);
  const ZH = 30;                                // Höhe einer Stunde in Pixeln

  const spuren = useMemo(() => {
    const roh = modus === "tag" ? [{ d: datum, b: tagMitVortag(tagesband(m, datum), tagesband(m, addDays(datum, -1))) }]
      : woche.map((d) => ({ d, b: tagesband(m, d) }));
    const s2 = suche.trim().toLowerCase();
    if (!s2) return roh;
    return roh.map((x) => ({ ...x, b: x.b.filter((y) => bandPasst(y, s2)) }));
  }, [m, datum, modus, suche]);

  /** Ein Dienst als senkrechter Balken auf der Stundenachse. */
  const Balken = ({ s, spalten, index, tag }) => {
    const oben = ((s.von / 60) - VON) * ZH;
    const hoehe = Math.max(20, ((Math.min(s.bis, BIS * 60) - s.von) / 60) * ZH);
    const breite = 100 / Math.max(1, spalten);
    const namen = s.personen.slice(0, 3).map((p) => p.nachname).join(", ");
    return (
      <div {...klickbar(() => oeffneTag(tag),
        `${s.da.name} ${s.da.start}–${s.da.ende}${zweiterZeiten(s.da)}${s.fortsetzung ? " (vom Vortag)" : ""}, ${s.bedarfOffen ? besetztText(s) : `${s.anzahl} von ${s.soll} besetzt`}${namen ? ` · ${namen}` : ""}`)}
        title={`${s.da.name} ${s.da.start}–${s.da.ende}${zweiterZeiten(s.da)} · ${besetztText(s)}${namen ? ` · ${namen}` : ""}`}
        style={{ position: "absolute", top: oben, height: hoehe,
          left: `calc(${index * breite}% + 2px)`, width: `calc(${breite}% - 4px)`,
          background: `${s.da.farbe}1C`, borderLeft: `3px solid ${s.da.farbe}`,
          borderRadius: "var(--v4-r-klein)", padding: "5px 7px", overflow: "hidden", cursor: "pointer",
          outline: s.status === "danger" ? `2px solid ${C.danger}` : s.status === "warn" ? `2px solid ${C.warn}` : "none" }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--v4-text)", lineHeight: 1.2,
          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.da.kurz}</div>
        {hoehe > 40 && (
          <div style={{ fontSize: 10.5, marginTop: 2, lineHeight: 1.25,
            color: s.status === "ok" || s.status === "offen" ? "var(--v4-dim)" : s.status === "warn" ? "var(--v4-warn)" : "var(--v4-danger)", ...NUM }}>
            {s.anzahl}/{sollAnzeige(s)}</div>)}
        {hoehe > 62 && namen && (
          <div style={{ fontSize: 10, color: "var(--v4-dim)", marginTop: 2, lineHeight: 1.25,
            overflow: "hidden" }}>{namen}</div>)}
      </div>);
  };

  const spalten = modus === "tag" ? 1 : 7;
  const knapp = (b) => b.some((x) => x.status !== "ok");

  /* Waagerechte Belegung eines Tages: eine Zeile je Person, Balken über die
     Stundenachse. Zeigt Überschneidungen und Übergaben unmittelbar. */
  const einheitMap = useMemo(() => new Map((m.einheiten || []).map((x) => [x.id, x])), [m.einheiten]);
  const zeilen = useMemo(() => {
    if (modus !== "personen") return [];
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
    const s2 = suche.trim().toLowerCase();
    return aktive(m, datum)
      .filter((p) => p.imSchichtdienst !== false)
      .map((p) => {
        const t = personTag(m, p, datum);
        const da = t.dienstId && map[t.dienstId];
        const e = einheitMap.get(einheitAm(p, datum));
        return { p, da, e, abw: t.abwesenheit };
      })
      .filter((z) => z.da || z.abw)
      .filter((z) => !s2 || `${z.p.vorname} ${z.p.nachname} ${z.da ? z.da.name : ""}`
        .toLowerCase().includes(s2))
      .sort((a, b) => {
        if (!!a.da !== !!b.da) return a.da ? -1 : 1;
        if (a.da && b.da && a.da.start !== b.da.start) return String(a.da.start || "") < String(b.da.start || "") ? -1 : 1;
        return a.p.nachname < b.p.nachname ? -1 : 1;
      });
  }, [m, einheitMap, datum, modus, suche]);
  const zeilenFenster = useListenFenster(zeilen.length, LISTEN_SCHWELLE, `${modus}|${datum}|${suche}`);
  const sichtbareZeilen = useMemo(() => zeilen.slice(0, zeilenFenster.zeigen), [zeilen, zeilenFenster.zeigen]);

  return (
    <div className="plan-kompakt za-kompakt">
      <H1 rubrik="Belegung"
        sub={`${modus === "tag" ? fLang(datum) : `Woche ab ${fDatum(montag(datum))}`} · ${modus === "tag"
          ? "Wann gearbeitet wird, nicht nur ob. Die Stundenachse steht links, überlappende Dienste nebeneinander."
          : "Wann gearbeitet wird, nicht nur ob. Je Tag eine Zeile — Übergaben werden sichtbar."}`}
        right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Seg value={modus} onChange={setModus} options={[{ id: "tag", label: "Tag" },
            { id: "woche", label: "Woche" }, { id: "personen", label: "Personen" }]} />
          <Zeitwahl onZurueck={() => setDatum(addDays(datum, modus === "tag" ? -1 : -7))}
            onHeute={() => setDatum(heute())}
            onWeiter={() => setDatum(addDays(datum, modus === "tag" ? 1 : 7))} />
        </div>}>
        Zeitachse</H1>{/* W3-Abgleich (Referenz 07): Titel fest, der Zeitraum steht vorn in der Unterzeile. */}

      {modus === "personen" ? (
        <Card>
          <Scrollbereich label="Zeitachse, Personen mit Dienstzeiten über den Tag">
          <div style={{ minWidth: 940 }}>
            {/* Stundenleiste */}
            <div style={{ display: "flex", position: "sticky", top: 0, zIndex: 2,
              background: C.bg, borderBottom: `1px solid ${C.line}` }}>
              <div style={{ width: 210, flexShrink: 0, padding: "10px 16px" }}>
                <Lab>{zeilen.length} Personen</Lab></div>
              <div style={{ flex: 1, display: "flex" }}>
                {Array.from({ length: 12 }, (_, i) => i * 2).map((h) => (
                  <div key={h} style={{ flex: 1, padding: "10px 0 10px 6px", fontSize: 11,
                    color: C.dim, borderLeft: `1px solid ${C.line}`, ...NUM }}>
                    {pad(h)}:00</div>))}
              </div>
            </div>
            {zeilen.length === 0
              ? <Leer titel="Niemand im Dienst" text="An diesem Tag ist keine Person eingeteilt." />
              : sichtbareZeilen.map((z, i) => {
                const lage = z.da && !ohneUhrzeit(z.da);
                const von = lage ? toMin(z.da.start) : 0;
                let bis = lage ? toMin(z.da.ende) : 0;
                if (lage && bis <= von) bis += 1440;
                const links = (von / 1440) * 100;
                const breite = z.da ? Math.min(100 - links, ((bis - von) / 1440) * 100) : 0;
                const ueber = z.da && bis > 1440;      // läuft über Mitternacht
                return (
                  <div key={z.p.id} className="zeile-hover"
                    style={{ display: "flex", alignItems: "center", minHeight: "var(--zeile)",
                      borderBottom: i < sichtbareZeilen.length - 1 ? `1px solid ${C.lineSoft}` : "none" }}>
                    <div style={{ width: 210, flexShrink: 0, padding: "0 16px", minWidth: 0,
                      display: "flex", alignItems: "center", gap: 10 }}>
                      <Avatar person={z.p} size="sm" />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 550, whiteSpace: "nowrap",
                          overflow: "hidden", textOverflow: "ellipsis" }}>
                          {z.p.nachname}, {z.p.vorname.slice(0, 1)}.</div>
                        <div style={{ fontSize: 11.5, color: C.dim }}>{z.e ? z.e.name : ""}</div>
                      </div>
                    </div>
                    <div style={{ flex: 1, position: "relative", height: "var(--zeile)" }}>
                      {/* Stundenraster */}
                      {Array.from({ length: 12 }, (_, k) => (
                        <div key={k} style={{ position: "absolute", left: `${(k / 12) * 100}%`,
                          top: 0, bottom: 0, width: 1, background: C.lineSoft }} />))}
                      {z.da && ohneUhrzeit(z.da) ? (
                        <Btn size="sm" kind="quiet" aria-label={`${z.da.kurz} · ohne Uhrzeit · ${fKurz(datum)}: ${z.da.name}`}
                          onClick={() => oeffneTag(datum)}>{z.da.kurz} · ohne Uhrzeit</Btn>
                      ) : z.da ? (
                        <div {...klickbar(() => oeffneTag(datum),
                          `${fKurz(datum)}: ${z.da.name} ${z.da.start}–${z.da.ende}${zweiterZeiten(z.da)}`)}
                          title={`${z.da.name} ${z.da.start}–${z.da.ende}${zweiterZeiten(z.da)}`}
                          style={{ position: "absolute", left: `${links}%`, width: `${breite}%`,
                            top: 6, bottom: 6, borderRadius: "var(--v4-r-klein)", cursor: "pointer",
                            background: `${z.da.farbe}14`, borderLeft: `3px solid ${z.da.farbe}`,
                            display: "flex", alignItems: "center", padding: "0 10px", overflow: "hidden" }}>
                          <span style={{ fontSize: 11.5, fontWeight: 650, color: "var(--v4-text)",
                            whiteSpace: "nowrap" }}>{z.da.kurz}</span>
                          <span style={{ fontSize: 11, color: "var(--v4-dim)", marginLeft: 8,
                            whiteSpace: "nowrap", ...NUM }}>{z.da.start}–{z.da.ende}{zweiterZeiten(z.da)}</span>
                        </div>
                      ) : (
                        <div style={{ position: "absolute", left: 0, right: 0, top: 12, bottom: 12,
                          borderRadius: "var(--v4-r-klein)", background: `${abwArt(z.abw.art).farbe}12`,
                          display: "flex", alignItems: "center", padding: "0 10px" }}>
                          <span style={{ fontSize: 11.5, color: lesbar(abwArt(z.abw.art).farbe, 5.5) }}>
                            {abwArt(z.abw.art).label}</span>
                        </div>)}
                      {ueber && (
                        <div {...klickbar(() => oeffneTag(datum),
                          `${fKurz(datum)}: ${z.da.name} ${z.da.start}–${z.da.ende}${zweiterZeiten(z.da)} (über Mitternacht)`)}
                          title={`${z.da.name} ${z.da.start}–${z.da.ende}${zweiterZeiten(z.da)} (über Mitternacht)`}
                          style={{ position: "absolute", left: 0, width: `${((bis - 1440) / 1440) * 100}%`,
                            top: 7, bottom: 7, borderRadius: "var(--v4-r-klein)", cursor: "pointer",
                            background: `${z.da.farbe}18`, borderLeft: `3px solid ${z.da.farbe}`, opacity: .65 }} />)}
                    </div>
                  </div>);
              })}
          </div>
          </Scrollbereich>
          <ListenFensterLeiste fenster={zeilenFenster} gesamt={zeilen.length} einheit="Personen" />
        </Card>
      ) : null}

      {modus !== "personen" && <Filterleiste suche={suche} setSuche={setSuche} platzhalter="Dienstart oder Person …"
        rechts={<>
          <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
            <Schalter an={nurKnapp} label="nur knappe Tage" onChange={() => setNurKnapp(!nurKnapp)} />
            <span style={{ fontSize: 13, color: C.dim }}>nur knappe Tage</span>
          </label>
          <Btn size="sm" kind="quiet" onClick={() => { setSuche(""); setNurKnapp(false); }}>Zurücksetzen</Btn>
        </>} />}

      {/* Designreferenz 07: die Woche waagerecht, eine Zeile je Tag (src/komponenten/uebersichten-3.jsx). */}
      {modus === "woche" && (() => {
        /* W9: Die Sonntagsnacht läuft am Montag immer weiter (nur der Suchfilter gilt); die Jetzt-Linie in Berliner Zeit. */
        const vortag = tagesband(m, addDays(woche[0], -1)).filter((y) => bandPasst(y, suche.trim().toLowerCase()));
        return <ZeitachseWoche zeilen={wochenBand(spuren, vortag)} heuteD={heute()}
          jetztMin={jetztMinBerlin()} oeffneTag={oeffneTag}
          aus={(d) => { const e = spuren.find((x) => x.d === d); return nurKnapp && !(e && knapp(e.b)); }} />;
      })()}

      {modus === "tag" && (
      <Card style={{ padding: "20px 20px 14px" }}>
        <Scrollbereich label="Zeitachse, Dienste des Tages">
        <div style={{ minWidth: 300 }}>
          {/* Kopfzeile mit den Tagen */}
          <div style={{ display: "flex", marginBottom: 10 }}>
            <div style={{ width: 58, flexShrink: 0 }} />
            {(modus === "tag" ? [datum] : woche).map((d) => {
              const fei = feiertag(d, landFuerEinheit(m, (sitz.person && sitz.person.bereich && sitz.person.bereich !== "ALLE") ? sitz.person.bereich : (Array.isArray(m.einheiten) && m.einheiten.length === 1 && m.einheiten[0] ? m.einheiten[0].id : undefined)));
              const eintrag = spuren.find((x) => x.d === d);
              const eng = eintrag && knapp(eintrag.b);
              const aus = nurKnapp && !eng;
              return (
                /* WP-40 (WCAG 2.5.3): Name beginnt mit dem sichtbaren Text (Wochentag, Tag, Feiertag, knapp), danach das
                   Datum; unsichtbare Leerzeichen zwischen den Blöcken. */
                <div key={d} {...klickbar(() => oeffneTag(d),
                  `${DOW[dow(d)]} ${Number(d.slice(8))}${fei ? " Feiertag" : ""}${eng ? " knapp" : ""} · ${fKurz(d)} öffnen`)}
                  style={{ flex: 1, textAlign: "center",
                  cursor: "pointer", opacity: aus ? .3 : 1, padding: "0 3px" }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: dow(d) >= 5 ? C.dim : C.text }}>
                    {DOW[dow(d)]}</div>
                  {" "}<div style={{ fontSize: 15, fontWeight: d === heute() ? 700 : 400, ...NUM,
                    color: d === heute() ? C.accent : fei ? C.danger : C.text, marginTop: 2 }}>
                    {Number(d.slice(8))}</div>
                  {fei && <>{" "}<div style={{ fontSize: 10, color: C.danger }}>Feiertag</div></>}
                  {eng && <>{" "}<div style={{ fontSize: 10, color: C.warn }}>knapp</div></>}
                </div>);
            })}
          </div>

          {/* Ohne Uhrzeit kein Platz auf der Stundenachse: eigene Zeile darüber. */}
          {spuren.flatMap((x) => x.b).some((s) => s.ohneUhrzeit) && <p className="leise">
            {spuren.flatMap((x) => x.b.filter((s) => s.ohneUhrzeit).map((s) => <Fragment key={`${x.d}${s.da.id}`}>
              <Btn size="sm" kind="quiet" onClick={() => oeffneTag(x.d)}>
                {s.da.name} · ohne Uhrzeit · {s.bedarfOffen ? besetztText(s) : `${s.anzahl} von ${s.soll} besetzt`}</Btn>{" "}
            </Fragment>))}
          </p>}

          {/* Stundenachse links, Tagesspalten rechts */}
          <div style={{ display: "flex", position: "relative" }}>
            <div style={{ width: 58, flexShrink: 0, position: "relative", height: (BIS - VON) * ZH }}>
              {STD.map((h) => (
                <div key={h} style={{ position: "absolute", top: (h - VON) * ZH - 7, right: 11,
                  fontSize: 11, color: h % 6 === 0 ? C.dim : C.dimmer, fontWeight: h % 6 === 0 ? 600 : 400, ...NUM }}>
                  {h < 24 ? `${pad(h)}:00` : ""}</div>))}
            </div>
            <div style={{ flex: 1, display: "flex", gap: 5, position: "relative", height: (BIS - VON) * ZH }}>
              {/* Waagerechte Stundenlinien über die ganze Breite */}
              {STD.map((h) => (
                <div key={h} style={{ position: "absolute", left: 0, right: 0, top: (h - VON) * ZH,
                  height: 1, background: h % 6 === 0 ? C.lineStark : C.bg,
                  pointerEvents: "none" }} />))}
              {(modus === "tag" ? [datum] : woche).map((d) => {
                const eintrag = spuren.find((x) => x.d === d) || { b: [] };
                const eng = knapp(eintrag.b);
                const aus = nurKnapp && !eng;
                // Überlappende Dienste nebeneinander legen
                const sortiert = eintrag.b.filter((s) => !s.ohneUhrzeit).sort((a, b) => a.von - b.von);
                const lagen = [];
                for (const sp of sortiert) {
                  let l = 0;
                  while (lagen[l] && lagen[l].some((o) => sp.von < o.bis && o.von < sp.bis)) l++;
                  (lagen[l] = lagen[l] || []).push(sp);
                }
                const anzahlLagen = Math.max(1, lagen.length);
                return (
                  <div key={d} style={{ flex: 1, position: "relative", opacity: aus ? .22 : 1,
                    background: d === heute() ? C.flaecheStill : "transparent", borderRadius: "var(--v4-r-klein)" }}>
                    {lagen.map((lage, li) => lage.map((sp) => (
                      <Balken key={`${d}${sp.da.id}${sp.fortsetzung ? "-v" : ""}`} s={sp} spalten={anzahlLagen} index={li} tag={d} />)))}
                  </div>);
              })}
            </div>
          </div>
        </div>
        </Scrollbereich>
      </Card>)}

      {/* W9-B8: Die Woche trägt ihre Legende in der Karte (Referenz 07); diese hier gilt für Tag und Personen. */}
      {modus !== "woche" && <div style={{ display: "flex", gap: 20, flexWrap: "wrap", marginTop: 18 }}>
        {m.dienstarten.map((d) => (
          <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span style={{ width: 14, height: 14, borderRadius: "var(--v4-r-mikro)", background: `${d.farbe}2A`,
              borderLeft: `3px solid ${d.farbe}` }} />
            <span style={{ fontSize: 13, color: C.dim, ...NUM }}>{d.name} · {zeitText(d)}</span>
          </div>))}
        {modus === "tag" && <span style={{ fontSize: 12.5, color: C.dimmer, marginLeft: "auto" }}>
          Dienste über Mitternacht enden an der unteren Kante und beginnen am Folgetag oben.
        </span>}
      </div>}
    </div>);
}
