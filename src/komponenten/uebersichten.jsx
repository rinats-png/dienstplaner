/* ==========================================================================
   ÜBERSICHTEN NACH DER DESIGNREFERENZ (W8) — Oberfläche

     29 Prüfung      PruefUebersicht: Gesamtbild (Ring), Ausgleichszeitraum (Halbkreis), Befunde, Untergrenzen-Raster,
                     Belastung je Person (Säulen)
     30 Untergrenzen UntergrenzenUebersicht: Verhältnis je Schicht, Wochenraster, „Was gilt“
     11 Bereitschaft BereitschaftUebersicht: Kennzahlreihe, Tageskarten der Woche, Vorschlag
     12 Selbstplanung SelbstplanRunde: Runde mit Ring, offene Wochenenddienste, Eingetragen
     31 Lenkzeiten   LenkzeitDiagramm: Lenkzeit je Tag mit Linie bei neun Stunden
     33 Belastbarkeit ReserveDiagramm: Ausfälle, die jede Woche verkraftet

   Zahlen: src/komponenten/uebersichten-daten.js (nur bestehende Fachlogik). Aussehen: uebersichten-stil.js (nur
   Tokens). Handlungen nur mit dem Recht, das die Ansicht schon prüft (darfEinteilen, darfFuehren); die Rechte der
   Ansichten selbst (src/app/navigation.js) bleiben unverändert. Test: pruefungen/w8-uebersichten.test.js.
   ========================================================================== */
import { Icon } from "../gestalt/icons.jsx";
import { klickbar } from "../ui/bausteine.jsx";
import { n1, zweiterZeiten } from "../lib/format.js";
import { fKurz, DOW, MON, heute } from "../lib/datum.js";
import { dow } from "../regelwerk.js";
import { ersatzVorschlaege } from "../lib/fachlogik.js";
import { SELBSTPLAN_STATUS } from "../lib/selbstplanung.js";
import { uebersichtStil } from "./uebersichten-stil.js";
import { pruefGesamtbild, ausgleichTeam, besetzungRaster, belastungJePerson, untergrenzenSchichten, untergrenzenWoche,
  bereitschaftUebersicht, selbstplanUebersicht, lenkzeitTage, reserveJeWoche, kuerzelVon } from "./uebersichten-daten.js";

export function UebersichtStil() { return <style>{uebersichtStil()}</style>; }

/* ------------------------------- Bausteine ------------------------------ */
export function Kopf({ icon, ton, titel, sub, rechts }) {
  return (
    <div className="uv-kopf">
      {icon && <span className={`uv-chip${ton ? ` ${ton}` : ""}`}><Icon n={icon} size={18} /></span>}
      <div><h2>{titel}</h2>{sub && <small>{sub}</small>}</div>
      {rechts && <span className="rechts">{rechts}</span>}
    </div>);
}

/** Ring: Anteil 0..1, große Zahl und Beschriftung in der Mitte. */
export function Ring({ anteil, gross, klein, label, groesse = 132, staerke = 12, ton }) {
  const r = (groesse - staerke) / 2, u = 2 * Math.PI * r;
  const a = Math.max(0, Math.min(1, Number(anteil) || 0));
  return (
    <div className={`uv-ring${ton ? ` ${ton}` : ""}`} role="img" aria-label={label} style={{ width: groesse, height: groesse }}>
      <svg width={groesse} height={groesse} viewBox={`0 0 ${groesse} ${groesse}`} aria-hidden="true">
        <circle className="spur" cx={groesse / 2} cy={groesse / 2} r={r} fill="none" strokeWidth={staerke} />
        {a > 0 && <circle className="wert" cx={groesse / 2} cy={groesse / 2} r={r} fill="none" strokeWidth={staerke}
          strokeLinecap="round" strokeDasharray={`${u * a} ${u}`} />}
      </svg>
      <div><b>{gross}</b>{klein && <small>{klein}</small>}</div>
    </div>);
}

/** Halbkreis: Anteil 0..1 der Skala, Wert und Beschriftung darunter. */
export function Halbkreis({ anteil, wert, sub, ton, label }) {
  const a = Math.max(0, Math.min(1, Number(anteil) || 0));
  return (
    <div className="uv-halb" role="img" aria-label={label}>
      <svg viewBox="0 0 220 122" aria-hidden="true">
        <path className="spur" d="M 15 110 A 95 95 0 0 1 205 110" fill="none" strokeWidth="18" strokeLinecap="round" pathLength="100" />
        {a > 0 && <path className={`wert${ton ? ` ${ton}` : ""}`} d="M 15 110 A 95 95 0 0 1 205 110" fill="none" strokeWidth="18"
          strokeLinecap="round" pathLength="100" strokeDasharray={`${a * 100} 100`} />}
      </svg>
      <div><b>{wert}</b>{sub && <small>{sub}</small>}</div>
    </div>);
}

/** Säulen: werte [{key, label, wert (Zahl oder null), text, ton, unten}], Skala max, optional eine Linie. */
export function Saeulen({ werte, max, linie, hoehe = 200, beschriftung }) {
  const oben = Math.max(1e-9, max || Math.max(...werte.map((w) => Number(w.wert) || 0), linie ? linie.wert : 0));
  const pct = (v) => `${Math.max(0, Math.min(100, (v / oben) * 100))}%`;
  return (
    <div className="uv-saeulen" role="img" aria-label={beschriftung}>
      {werte.map((w) => (
        <div key={w.key} className="uv-saeule" title={w.titel}>
          <span className={`w${w.wert === null ? " leise" : ""}`}>{w.text}</span>
          <div className="flaeche" style={{ height: hoehe }}>
            {linie && <span className="uv-linie" style={{ bottom: pct(linie.wert), left: -6, right: -6 }} />}
            <span className={`balken ${w.wert === null ? "leer" : w.ton || ""}`}
              style={w.wert === null ? undefined : { height: pct(w.wert) }} />
          </div>
          {w.unten || <span className="l">{w.label}</span>}
        </div>))}
    </div>);
}

const tonVon = (u) => (u === "rot" ? "rot" : u === "gruen" || u === "ok" ? "ok" : u === "warn" ? "warn" : "grau");
const zelleIcon = (ton) => (ton === "ok" ? "haken" : ton === "rot" || ton === "warn" ? "warnung" : null);
const scrolle = (id) => { if (typeof document !== "undefined") { const e = document.getElementById(id); if (e) e.scrollIntoView({ block: "start" }); } };

/* ------------------------------ 29 Prüfung ------------------------------ */
export function PruefUebersicht({ sitz, befunde, von, bis, oeffneTag }) {
  const m = sitz.mandant;
  const g = pruefGesamtbild(m, befunde, von, bis);
  const a = ausgleichTeam(m, bis);
  const raster = besetzungRaster(m, heuteIn(von, bis));
  const last = belastungJePerson(m, von, bis, 7);
  const grenzeWoche = 6 * (a ? a.grenze : 8);
  const liste = befunde.slice().sort((x, y) => (x.schwere === "danger" ? 0 : 1) - (y.schwere === "danger" ? 0 : 1)
    || String(x.datum).localeCompare(String(y.datum))).slice(0, 5);
  const aTon = a && a.spielraum < 0 ? "rot" : a && a.spielraum < 0.5 ? "warn" : undefined;
  return (<>
    <UebersichtStil />
    <div className="uv uv-pruef">
      <section className="uv-k dunkel" aria-label="Gesamtbild">
        <Kopf icon="schild" titel="Gesamtbild" sub={`${fKurz(von)} bis ${fKurz(bis)}`} />
        <div className="uv-ringzeile">
          {g.quote === null
            ? <Ring anteil={0} gross="–" klein="kein Dienst im Plan" label="Kein Dienst im Zeitraum" />
            : <Ring anteil={g.quote / 100} gross={`${g.quote} %`} klein="regelkonform" label={`${g.quote} Prozent der Dienste ohne Befund`} />}
          <div className="uv-pillen">
            <span className={`uv-pill ${g.verstoesse ? "rot" : "ok"}`}>{`${g.verstoesse} ${g.verstoesse === 1 ? "Verstoß" : "Verstöße"}`}</span>
            <span className={`uv-pill ${g.hinweise ? "warn" : "ok"}`}>{`${g.hinweise} ${g.hinweise === 1 ? "Hinweis" : "Hinweise"}`}</span>
            <span className="uv-pill still">{`${g.ohneBefund} von ${g.dienste} Diensten`}</span>
          </div>
        </div>
        <p className="uv-leise" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
          Regelkonform heißt: an diesem Tag kein Befund an der Person. Befunde zur Besetzung einer Schicht zählen als
          Verstoß oder Hinweis, nicht gegen einen einzelnen Dienst.</p>
      </section>

      <section className="uv-k" aria-label="Ausgleichszeitraum">
        <Kopf icon="uhr" titel="Ausgleichszeitraum"
          sub={a ? `${a.wochen} Wochen · Grenze ${a.grenze} h je Werktag` : "§ 3 Arbeitszeitgesetz"} />
        {a ? (<>
          <Halbkreis anteil={a.mittel / a.grenze} ton={aTon} wert={`${n1(a.mittel)} h`} sub="Ø je Werktag im Team"
            label={`Durchschnitt ${n1(a.mittel)} Stunden je Werktag bei einer Grenze von ${a.grenze} Stunden`} />
          <div className="uv-werte">
            <div className="uv-wert"><small>Höchster</small><b>{`${n1(a.hoechst)} h`}</b></div>
            <div className="uv-wert"><small>Niedrigster</small><b>{`${n1(a.niedrigst)} h`}</b></div>
            <div className="uv-wert"><small>Spielraum</small><b>{`${n1(a.spielraum)} h`}</b></div>
          </div>
        </>) : (
          <Halbkreis anteil={0} wert="–" sub="nicht bewertbar: ohne Ist-Daten kein Durchschnitt" label="Ausgleichszeitraum nicht bewertbar" />)}
      </section>

      <section className="uv-k uv-befunde" aria-label="Befunde">
        <Kopf icon="warnung" ton={befunde.length ? "rot" : "ok"} titel="Befunde"
          sub={befunde.length ? `${befunde.length} im Zeitraum` : "keine im Zeitraum"} />
        <div className="uv-liste">
          {liste.map((b, i) => (
            <button key={`${b.id || b.art}|${i}`} type="button" className="uv-eintrag" onClick={() => oeffneTag(b.datum)}>
              <span className={`uv-chip ${b.schwere === "danger" ? "rot" : b.schwere === "info" ? "blau" : "warn"}`}>
                <Icon n={b.schwere === "danger" ? "x" : b.schwere === "info" ? "info" : "warnung"} size={16} /></span>
              <span><b>{b.titel}</b><small>{`${DOW[dow(b.datum)]} ${fKurz(b.datum)}${b.text ? ` · ${b.text}` : ""}`}</small></span>
            </button>))}
          {!liste.length && (
            <div className="uv-eintrag"><span className="uv-chip ok"><Icon n="haken" size={16} /></span>
              <span><b>Keine Befunde</b><small>Der Zeitraum erfüllt alle hinterlegten Regeln.</small></span></div>)}
        </div>
        {befunde.length > 0 && (
          <button type="button" className="uv-knopf uv-unten" onClick={() => scrolle("pruef-befunde")}>
            {`Alle ${befunde.length} Befunde mit Filter`}</button>)}
      </section>

      <section className="uv-k" aria-label="Untergrenzen">
        <Kopf icon="kalender" ton="blau" titel="Untergrenzen" sub={`Mindestbesetzung · KW ${raster.kw}`} />
        {raster.zeilen.length === 0
          ? <p className="uv-leise" style={{ margin: 0, fontSize: 13.5 }}>Für diese Woche ist keine Mindestbesetzung hinterlegt.</p>
          : (
            <div className="uv-raster" style={{ gridTemplateColumns: "minmax(48px, auto) repeat(7, minmax(0, 1fr))" }}>
              <span />
              {raster.tage.map((d) => <span key={d} className="kopf">{DOW[dow(d)]}</span>)}
              {raster.zeilen.map((z) => [
                <span key={`${z.da.id}-n`} className="zeile" title={z.da.name}>{z.da.name}</span>,
                ...z.zellen.map((c) => {
                  const ton = c.urteil === "ok" ? "ok" : c.urteil === "fehlt" ? "rot" : "grau";
                  const txt = c.urteil === "frei" ? "kein Bedarf" : c.urteil === "offen" ? `${c.anzahl} eingeteilt, Bedarf nicht festgelegt` : `${c.anzahl} von ${c.soll}`;
                  return (
                    <button key={`${z.da.id}|${c.datum}`} type="button" className={`uv-zelle ${ton}`}
                      aria-label={`${z.da.name} ${DOW[dow(c.datum)]} ${fKurz(c.datum)}: ${txt}`} title={txt}
                      onClick={() => oeffneTag(c.datum)}>
                      {zelleIcon(ton) ? <Icon n={zelleIcon(ton)} size={15} /> : "–"}</button>);
                })])}
            </div>)}
      </section>

      <section className="uv-k" aria-label="Belastung je Person">
        <Kopf icon="personen" ton="warn" titel="Belastung je Person" sub="Ø geplante Stunden je Woche" />
        {last.length === 0
          ? <p className="uv-leise" style={{ margin: 0, fontSize: 13.5 }}>Im Zeitraum ist niemand eingeteilt.</p>
          : <Saeulen hoehe={170} max={Math.max(grenzeWoche, ...last.map((x) => x.schnitt))}
              beschriftung={`Durchschnittliche geplante Wochenstunden: ${last.map((x) => `${x.kuerzel} ${n1(x.schnitt)}`).join(", ")}`}
              werte={last.map((x) => ({ key: x.person.id, wert: x.schnitt, text: n1(x.schnitt), ton: x.schnitt > grenzeWoche ? "warn" : "",
                titel: `${x.person.vorname} ${x.person.nachname}: Ø ${n1(x.schnitt)} h je Woche`,
                unten: <span className="ava">{x.kuerzel}</span> }))} />}
      </section>
    </div>
  </>);
}

/** Heute, falls im Zeitraum; sonst der erste Tag. */
function heuteIn(von, bis) {
  const h = heute();
  return h >= von && h <= bis ? h : von;
}

/* ---------------------------- 30 Untergrenzen --------------------------- */
const URTEIL_TEXT = { gruen: "eingehalten", rot: "unterschritten", grau: "nicht bewertbar" };
const verhaeltnis = (r) => (r === null ? "–" : r === Infinity ? "keine Kraft" : `1 : ${n1(r)}`);

export function UntergrenzenUebersicht({ zeilen, bereich, woche }) {
  const s = untergrenzenSchichten(zeilen);
  const w = untergrenzenWoche(zeilen, woche);
  const z = { gruen: 0, rot: 0, grau: 0 };
  for (const x of zeilen) z[x.urteil === "gruen" || x.urteil === "rot" ? x.urteil : "grau"]++;
  const g = (sch) => ((zeilen.find((x) => x.schicht === sch && x.grenze) || {}).grenze || null);
  const gt = g("tag"), gn = g("nacht");
  const hkTag = gt ? Math.round((gt.hilfskraftAnteil || 0) * 100) : null;
  const hkNacht = gn ? Math.round((gn.hilfskraftAnteil || 0) * 100) : null;
  const hkText = hkTag === null && hkNacht === null
    ? ""
    : hkTag !== null && hkNacht !== null && hkTag !== hkNacht
      ? ` Hilfskräfte zählen höchstens zu ${hkTag} Prozent (Tag) bzw. ${hkNacht} Prozent (Nacht).`
      : ` Hilfskräfte zählen höchstens zu ${hkTag !== null ? hkTag : hkNacht} Prozent.`;
  return (<>
    <UebersichtStil />
    <div className="uv uv-3">
      {s.map((x) => (
        <section key={x.schicht} className="uv-k" aria-label={x.schicht === "nacht" ? "Nachtschicht" : "Tagschicht"}>
          <div className="uv-zeile-k">
            <div className="uv-kopf"><div><h2>{x.schicht === "nacht" ? "Nachtschicht" : "Tagschicht"}</h2>
              <small>schlechtester Wert im Monat{x.datum ? `, ${fKurz(x.datum)}` : ""}</small></div></div>
            <span className={`uv-pill ${tonVon(x.urteil)}`}>{URTEIL_TEXT[x.urteil]}</span>
          </div>
          <div className={`uv-zahl gross ${x.urteil === "rot" ? "rot" : ""}`}>{verhaeltnis(x.ratio)}</div>
          <small className="uv-leise" style={{ fontSize: 13 }}>
            {x.erlaubt ? `Patienten je Pflegekraft · erlaubt 1 : ${x.erlaubt}` : "Ohne Belegung kein Verhältnis"}</small>
        </section>))}
      <section className="uv-k" aria-label="Schichten im Monat">
        <div className="uv-kopf"><div><h2>Schichten im Monat</h2><small>Tag und Nacht</small></div></div>
        <div className="uv-zahl gross">{z.gruen}<small>{`von ${zeilen.length}`}</small></div>
        <small className="uv-leise" style={{ fontSize: 13 }}>{`eingehalten · ${z.rot} unterschritten · ${z.grau} nicht bewertbar`}</small>
      </section>
    </div>
    <div className="uv uv-2-1">
      <section className="uv-k" aria-label={`Woche KW ${w.kw}`}>
        <Kopf icon="kalender" ton="blau" titel={`Wochenraster KW ${w.kw}`} sub="Urteil je Schicht und Tag" />
        <div className="uv-raster" style={{ gridTemplateColumns: "minmax(44px, auto) repeat(7, minmax(0, 1fr))" }}>
          <span />
          {w.tage.map((t) => <span key={t.datum} className="kopf">{`${DOW[dow(t.datum)]} ${fKurz(t.datum)}`}</span>)}
          {["tag", "nacht"].map((sch) => [
            <span key={`${sch}-n`} className="zeile">{sch === "nacht" ? "Nacht" : "Tag"}</span>,
            ...w.tage.map((t) => {
              const ton = tonVon(t[sch]);
              return (
                <span key={`${sch}|${t.datum}`} className={`uv-zelle hoch ${ton}`} role="img"
                  aria-label={`${sch === "nacht" ? "Nacht" : "Tag"} ${fKurz(t.datum)}: ${URTEIL_TEXT[t[sch]] || "nicht bewertbar"}`}>
                  {zelleIcon(ton) ? <Icon n={zelleIcon(ton)} size={15} /> : "–"}</span>);
            })])}
        </div>
      </section>
      <section className="uv-k dunkel" aria-label="Was gilt">
        <Kopf icon="buch" titel="Was gilt" sub={bereich ? `${bereich.paragraf}, ${bereich.name}` : "PpUGV"} />
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
          {gt ? `Tag 1 : ${gt.patientenJeKraft}` : "Tag ohne Regelsatz"}{gn ? `, Nacht 1 : ${gn.patientenJeKraft}` : ""}.
          {hkText}
          {" "}Ohne Ist-Belegung heißt es „nicht bewertbar“, nie „eingehalten“.</p>
        {gt && gt.fassung && <small className="uv-leise">{`Fassung: ${gt.fassung}`}</small>}
      </section>
    </div>
  </>);
}

/* ---------------------------- 11 Bereitschaft --------------------------- */
function vorschlagFuer(m, tag) {
  const e = tag.eintraege.find((x) => x.personen.length === 0);
  if (!e) return null;
  let l = [];
  try { l = ersatzVorschlaege(m, tag.datum, e.da.id) || []; } catch { l = []; }
  const gut = l.filter((x) => x.moeglich).sort((a, b) => b.punkte - a.punkte).slice(0, 2);
  return gut.length ? { datum: tag.datum, da: e.da, leute: gut } : null;
}

export function BereitschaftUebersicht({ m, plan, ab, darfEinteilen, oeffneTag }) {
  const u = bereitschaftUebersicht(m, plan, ab);
  const ersterOffen = u.woche.find((t) => !t.besetzt);
  const vorschlag = darfEinteilen && ersterOffen ? vorschlagFuer(m, ersterOffen) : null;
  return (<>
    <UebersichtStil />
    <div className="uv uv-3">
      <section className="uv-k uv-kz" aria-label="Diese Woche besetzt">
        <span className="l"><span className={`uv-punkt ${u.besetztWoche < u.woche.length ? "warn" : ""}`} />Diese Woche besetzt</span>
        <span className="uv-zahl">{u.besetztWoche}<small>{`/ ${u.woche.length}`}</small></span>
        <span className="u">{u.woche.length - u.besetztWoche ? `${u.woche.length - u.besetztWoche} Tage offen` : "alle Tage besetzt"}</span>
      </section>
      <section className="uv-k uv-kz" aria-label="Offen">
        <span className="l"><span className={`uv-punkt ${u.offen ? "rot" : ""}`} />{`Offen in den nächsten ${u.tageGesamt} Tagen`}</span>
        <span className="uv-zahl">{u.offen}</span>
        <span className="u">{u.ersterOffen ? `erster offener Tag ${fKurz(u.ersterOffen)}` : "alles besetzt"}</span>
      </section>
      {u.anrechnung !== null && (
        <section className="uv-k uv-kz" aria-label="Anrechnung">
          <span className="l">Anrechnung</span>
          <span className="uv-zahl">{u.anrechnung}<small>%</small></span>
          <span className="u">der Bereitschaftszeit auf die Arbeitszeit (Faktor der Dienstart)</span>
        </section>)}
    </div>
    <div className="uv uv-4">
      {u.woche.map((t) => (
        <section key={t.datum} className="uv-k uv-tag"
          {...(!t.besetzt && darfEinteilen
            /* Mit eigenem Knopf „Person einteilen“ darf die Karte kein Knopf sein (verschachtelt, axe nested-interactive); die Maus
               öffnet den Tag weiter über die Karte, die Tastatur über den Knopf. */
            ? { "aria-label": `${DOW[dow(t.datum)]} ${fKurz(t.datum)}`, onClick: () => oeffneTag(t.datum) }
            /* Als Knopf trägt sie ihren Namen aus dem Inhalt (ein kürzerer aria-label verletzt „Beschriftung im Namen“, 2.5.3). */
            : klickbar(() => oeffneTag(t.datum)))}>
          <div className="uv-zeile-k">
            <div className="datum"><small>{DOW[dow(t.datum)]}</small><b>{fKurz(t.datum)}</b></div>
            <span className={`uv-pill ${t.besetzt ? "ok" : "rot"}`}>{t.besetzt ? "besetzt" : "nicht besetzt"}</span>
          </div>
          {t.eintraege.flatMap((e) => e.personen.map((p, k) => (
            <div key={`${e.da.id}|${p.id}`} className="person">
              <span className="uv-ava">{kuerzelVon(p)}</span>
              <span><b>{`${p.vorname} ${p.nachname}`}</b>
                <small>{k === 0 ? `erreichbar ${e.da.start || ""}–${e.da.ende || ""}${zweiterZeiten(e.da)}` : "Rückfallebene"}</small></span>
            </div>)))}
          {!t.besetzt && darfEinteilen && (
            <button type="button" className="uv-knopf" onClick={(ev) => { ev.stopPropagation(); oeffneTag(t.datum); }}>
              <Icon n="plus" size={16} />Person einteilen</button>)}
        </section>))}
      {vorschlag && (
        <section className="uv-k" aria-label="Vorschlag">
          <Kopf icon="stern" titel="Vorschlag" sub={`für ${DOW[dow(vorschlag.datum)]} ${fKurz(vorschlag.datum)}`} />
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
            {`${vorschlag.leute.map((x) => `${x.person.vorname} ${x.person.nachname}`).join(" und ")} ${vorschlag.leute.length > 1 ? "dürften" : "dürfte"} einspringen`}
            {vorschlag.leute[0].gruende.length ? ` (${vorschlag.leute[0].gruende.slice(0, 2).join(", ")}).` : "."}</p>
          <button type="button" className="uv-knopf voll uv-unten" onClick={() => oeffneTag(vorschlag.datum)}>Tag öffnen</button>
        </section>)}
    </div>
  </>);
}

/* ---------------------------- 12 Selbstplanung -------------------------- */
export function SelbstplanRunde({ m, r, f, darfFuehren, akt }) {
  const u = selbstplanUebersicht(m, r, 6);
  const st = SELBSTPLAN_STATUS[r.status] || SELBSTPLAN_STATUS.offen;
  const monat = `${MON[Number(r.monat.slice(5)) - 1]} ${r.monat.slice(0, 4)}`;
  return (<>
    <UebersichtStil />
    <div className="uv uv-sp">
      <section className="uv-k dunkel" aria-label="Runde">
        <Kopf icon="kalender" titel={`Runde ${monat}`}
          sub={r.status === "offen" && r.schliesst ? `offen bis ${DOW[dow(r.schliesst)]} ${fKurz(r.schliesst)}` : st.label} />
        <div style={{ display: "grid", placeItems: "center" }}>
          <Ring groesse={168} staerke={14} anteil={f.gesamt ? f.belegt / f.gesamt : 0} gross={`${f.belegt}/${f.gesamt}`}
            klein="Dienste belegt" label={`${f.belegt} von ${f.gesamt} Diensten belegt`} />
        </div>
        <span className="uv-pill still" style={{ width: "auto", maxWidth: "100%", padding: "12px 16px", fontSize: 14, whiteSpace: "normal", textAlign: "center", lineHeight: 1.35, boxSizing: "border-box" }}>
          {`${f.beteiligt} von ${f.moeglich} haben sich eingetragen`}</span>
        {darfFuehren && r.status === "offen" && akt && akt.rundeSchliessen && (
          <button type="button" className="uv-knopf" onClick={() => akt.rundeSchliessen(r.id)}>Runde schließen</button>)}
        {darfFuehren && r.status === "offen" && !(akt && akt.rundeSchliessen) && (
          <button type="button" className="uv-knopf" disabled>Runde schließen</button>)}
      </section>

      <div style={{ minWidth: 0 }}>
        <h2 className="uv-rubrik">Noch offene Wochenenddienste</h2>
        {u.wochenende.length === 0
          ? <div className="uv-k"><span className="uv-leise">Am Wochenende ist alles gedeckt oder kein Bedarf festgelegt.</span></div>
          : (
            <div className="uv uv-3" style={{ margin: "0 0 16px" }}>
              {u.wochenende.map((x) => (
                <section key={`${x.datum}|${x.dienst.id}`} className="uv-k" style={{ padding: 18, gap: 12 }}
                  aria-label={`${x.dienst.name} ${fKurz(x.datum)}: ${x.drin} von ${x.soll}`}>
                  <div className="uv-zeile-k">
                    <small className="uv-leise">{`${DOW[dow(x.datum)]} ${fKurz(x.datum)}`}</small>
                    <span className={`uv-pill ${x.drin ? "warn" : "rot"}`}>{`${x.drin}/${x.soll}`}</span>
                  </div>
                  <b style={{ fontSize: 16 }}>{x.dienst.name}</b>
                  <div className="uv-fortschritt"><span style={{ width: `${Math.round((x.drin / x.soll) * 100)}%` }} /></div>
                </section>))}
            </div>)}
        <section className="uv-k uv-hinweis" aria-label="Noch offen" style={{ flexDirection: "row" }}>
          <span className="uv-chip"><Icon n="stern" size={18} /></span>
          <span><b>{`${f.offen} ${f.offen === 1 ? "Dienst" : "Dienste"} noch offen`}</b>
            <small className="uv-leise" style={{ display: "block", fontSize: 13 }}>
              {u.wochenendeOffen ? `davon ${u.wochenendeOffen} am Wochenende. ` : ""}Nach dem Schließen übernimmst du den Entwurf und füllst die Lücken.</small></span>
        </section>
      </div>

      <section className="uv-k" aria-label="Eingetragen">
        <Kopf icon="personen" ton="blau" titel="Eingetragen" sub="die meisten zuerst" />
        <div className="uv-liste">
          {u.rangliste.slice(0, 8).map((x) => (
            <div key={x.person.id} className="uv-eintrag">
              <span className="uv-ava">{kuerzelVon(x.person)}</span>
              <span><b>{`${x.person.vorname} ${x.person.nachname}`}</b>
                <small>{`${x.anzahl} ${x.anzahl === 1 ? "Dienst" : "Dienste"} eingetragen`}</small></span>
            </div>))}
          {u.rangliste.length === 0 && <span className="uv-leise">Noch niemand.</span>}
          {u.rangliste.length > 8 && <span className="uv-leise">{`und ${u.rangliste.length - 8} weitere`}</span>}
        </div>
      </section>
    </div>
  </>);
}

/* ------------------------------- Diagramme ------------------------------ */
export function LenkzeitDiagramm({ lage, tage }) {
  const w = lenkzeitTage(lage, tage);
  return (<>
    <UebersichtStil />
    <section className="uv-k" aria-label="Lenkzeit je Tag" style={{ marginBottom: 16 }}>
      <Kopf icon="fahrzeug" ton="blau" titel="Lenkzeit je Tag" sub="Linie: 9 Stunden (Art. 6 Abs. 1)" />
      <Saeulen hoehe={190} max={Math.max(10.5, ...w.map((x) => x.stunden || 0))} linie={{ wert: 9 }}
        beschriftung={`Lenkzeit je Tag: ${w.map((x) => `${DOW[dow(x.datum)]} ${x.stunden === null ? "nicht erfasst" : `${n1(x.stunden)} Stunden`}`).join(", ")}`}
        werte={w.map((x) => ({ key: x.datum, label: DOW[dow(x.datum)], wert: x.stunden,
          text: x.stunden === null ? "–" : n1(x.stunden),
          ton: x.urteil === "rot" ? "rot" : x.verlaengert ? "warn" : "",
          titel: `${DOW[dow(x.datum)]} ${fKurz(x.datum)}: ${x.stunden === null ? "nicht erfasst" : `${n1(x.stunden)} h`}` }))} />
      <div className="uv-legende"><span><span className="uv-punkt warn" />verlängert (über 9 h)</span>
        <span><span className="uv-punkt rot" />unzulässig</span><span>– nicht erfasst (nicht 0 h)</span></div>
    </section>
  </>);
}

const RESERVE_TON = { robust: "", knapp: "warn", "ohne Reserve": "rot" };
export function ReserveDiagramm({ bl }) {
  const r = reserveJeWoche(bl);
  const oben = Math.max(3, ...r.map((x) => Math.max(0, x.min || 0)));
  const eng = oben > 6;
  const luecke = eng ? 3 : 6;
  const blockHoehe = eng ? Math.max(10, Math.floor((228 - (oben - 1) * luecke) / oben)) : 32;
  const flaecheHoehe = eng ? oben * blockHoehe + (oben - 1) * luecke : oben * 38;
  return (<>
    <UebersichtStil />
    <section className="uv-k" aria-label="Ausfälle, die jede Woche verkraftet">
      <Kopf icon="saeulen" ton="blau" titel="Ausfälle, die jede Woche verkraftet" sub="gleichzeitig, je schwächster Schicht" />
      <div className="uv-saeulen" role="img"
        aria-label={r.map((x) => `KW ${x.kw}: ${x.min === null ? "keine Mindestbesetzung" : `${x.min} Ausfälle`}`).join(", ")}>
        {r.map((x) => (
          <div key={x.von} className="uv-saeule" title={x.dienst ? `${x.dienst.name}: ${x.min} gleichzeitige Ausfälle (${x.stufe})` : "keine Mindestbesetzung"}>
            <span className={`w${x.min === null ? " leise" : ""}`} style={{ fontSize: 18 }}>{x.min === null ? "–" : x.min}</span>
            <div className="flaeche" style={{ height: flaecheHoehe }}>
              <div className="uv-bloecke" style={eng ? { gap: luecke } : undefined}>
                {Array.from({ length: Math.max(0, x.min || 0) }, (_, i) => (
                  <span key={i} className={`uv-block ${RESERVE_TON[x.stufe] || ""}`} style={eng ? { height: blockHoehe } : undefined} />))}
              </div>
            </div>
            <span className="l">{`KW ${x.kw}`}</span>
          </div>))}
      </div>
      <div className="uv-legende"><span><span className="uv-punkt" />robust (3 und mehr)</span>
        <span><span className="uv-punkt warn" />knapp</span><span><span className="uv-punkt rot" />ohne Reserve (0)</span></div>
    </section>
  </>);
}
