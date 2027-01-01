/* ==========================================================================
   STARTSEITE (Desktop) — Kacheln nach der Designreferenz, Ansicht 00 „Start“ (design/referenz/)

   Gruß, Schnellwege und ein Raster aus Kacheln: „Heute im Dienst“ (Heldenkachel), „Heute zu erledigen“, „Diese Woche“
   und „Prüfung“. Eingehängt in Prioritaeten (src/ansichten/prioritaeten.jsx); was dort darunter steht (Mein Dienst,
   Korrekturen, Einrichtung, Untergrenzen, Alles Weitere, Dienstbuch), bleibt.

   Keine erfundene Zahl: jede Angabe kommt aus einer bestehenden Funktion (besetzung, pruefen, abwesenheitAm,
   belastbarkeit) oder aus dem Bestand, den der Server dieser Rolle gibt (einstempeln, anfragen). Fehlt die Grundlage
   oder das Recht, fehlt die Kachel bzw. der Weg. Aussehen: src/app/start-stil.js (nur Tokens).

   Bereichsumschalter (E-15, docs/acc45/E15-SCHNITT.md): Mit einer Einheit rechnen „Heute im Dienst“, „Diese Woche“,
   „Prüfung“ und „Intelligence“ nur aus server/lib/engine/bereich.mjs — Bedarf der Einheit, Einsatzbereich am Tag.
   Ohne Bedarf steht „kein Bedarf hinterlegt“; betriebsweite Werte (Belastbarkeit, betriebsweite Dienstbefunde)
   erscheinen dann nicht. Welche Bereiche wählbar sind: bereichsAuswahl (plan.view.all: alle; Schichtverantwortung:
   die eigene Einheit). Der Server begrenzt die Daten ohnehin (sicht.mjs).
   ========================================================================== */
import { useState, useEffect, useId } from "react";
import { Icon } from "../gestalt/icons.jsx";
import { PlanGlas } from "../crystal15/PlanGlas.jsx";
import { CrystalAussparung } from "../crystal15/CrystalFormen.jsx";
import { Btn } from "../ui/bausteine.jsx";
import { addDays, dow, ausgleichWochenWirksam } from "../regelwerk.js";
import { DOW, fLang, fKurz } from "../lib/datum.js";
import { dauerAm } from "../regelwerk.js";
import { besetzung, pruefen, abwesenheitAm, belastbarkeit, aktiveImAusgleich, ausgleichPruefen, ausgleichVon, ersatzVorschlaege, eigeneEinheitVon, BEDARF_OFFEN_TEXT } from "../lib/fachlogik.js";
import { C } from "../farben.js";
import { imDienst, einheitAm, schichtmodellWirkungAm } from "../../server/lib/fachpruefung.mjs";
import { darf, darfKrankMelden } from "../lib/berechtigung.js";
import { importErlaubt } from "../lib/import-recht.js";
import { ansichtErlaubt } from "../app/navigation.js";
import { planerZustand } from "../lib/planer-oberflaeche.js";
import { n1, zweiterZeiten } from "../lib/format.js";
import { wanduhr } from "../../server/lib/betriebszeit.mjs";
import { bereichsLageTag, besetzungEinheit, pruefenEinheit, aktiveInEinheit, bereichsEinheiten, einheitHatBedarf, einheitVon,
  einsatzEinheitAm }
  from "../../server/lib/engine/bereich.mjs";

/** Kürzel aus Vor- und Nachname (zwei Buchstaben). */
export const kuerzel = (p) => (((p && p.vorname) || " ")[0] + ((p && p.nachname) || " ")[0]).trim().toUpperCase() || "?";

/** Tageszeitgruß wie bisher (Prioritaeten, MHeute) — nach der betrieblichen Uhr (Europe/Berlin, ZEIT-C) wie Datum und
    Tagesplan daneben, nicht nach der Zeitzone des Geräts (W60). */
export function gruss(stunde = Number(wanduhr(new Date()).slice(0, 2))) {
  return stunde < 5 ? "Gute Nacht" : stunde < 11 ? "Guten Morgen" : stunde < 18 ? "Guten Tag" : "Guten Abend";
}

/** Lage des Tages für die Heldenkachel — nur aus besetzung und dem Bestand der Sitzung. */
export function tageslage(m, d0) {
  const bes = Object.values(besetzung(m, d0));
  /* W79 F7: Dienste ohne festgelegten Bedarf zählen nie als besetzt — eigene Zahl, eigene Zeile, grau. */
  const ohneBedarf = bes.filter((b) => b.bedarfOffen).length;
  const mitBedarf = bes.filter((b) => !b.bedarfOffen && b.soll > 0);
  const soll = mitBedarf.reduce((a, b) => a + b.soll, 0);
  const ist = mitBedarf.reduce((a, b) => a + Math.min(b.anzahl, b.soll), 0);
  const luecken = mitBedarf.filter((b) => b.diff < 0);
  const offen = luecken.reduce((a, b) => a + Math.abs(b.diff), 0);
  const eingeteilt = bes.flatMap((b) => b.personen);
  /* Fremde Stempel nur mit allen Ist-Daten (sichtIstDaten fehlt, server/lib/istdaten.mjs). Sonst hat diese Rolle nur
     die eigenen (Schichtverantwortung, Betriebsrat) — eine Zählung wäre falsch; dann steht „eingeteilt“. */
  const stempelSicht = !m.sichtIstDaten;
  const stempel = m.einstempeln || {};
  const eingestempelt = stempelSicht
    ? eingeteilt.filter((p) => stempel[`${p.id}|${d0}`] && stempel[`${p.id}|${d0}`].start).length : null;
  const abwesend = (m.personen || []).filter((x) => imDienst(x, d0) && abwesenheitAm(m, x.id, d0)).length;
  let kommend = 0, kommendOhneBedarf = 0;
  for (let i = 1; i <= 7; i++) {
    const bt = Object.values(besetzung(m, addDays(d0, i)));
    kommend += bt.filter((b) => !b.bedarfOffen && b.soll > 0 && b.diff < 0).length;
    /* W80 F7: ein Tag, an dem für einen Dienst kein Bedarf festgelegt ist, gilt nie als gedeckt. */
    if (bt.some((b) => b.bedarfOffen)) kommendOhneBedarf++;
  }
  const zeilen = bes.filter((b) => b.bedarfOffen || b.soll > 0 || b.anzahl > 0);
  return { soll, ist, luecken, offen, eingeteilt: eingeteilt.length, eingestempelt, stempelSicht, abwesend, kommend, kommendOhneBedarf, zeilen, ohneBedarf };
}

/** Lage des Tages für eine Einheit (E-15): nur Bedarf und Besetzung dieser Einheit. soll null = kein Bedarf hinterlegt. */
export function einheitsLage(m, eid, d0) {
  const l = bereichsLageTag(m, eid, d0);
  const stempelSicht = !m.sichtIstDaten;
  const stempel = m.einstempeln || {};
  const eingestempelt = stempelSicht
    ? l.eingeteilt.filter((p) => stempel[`${p.id}|${d0}`] && stempel[`${p.id}|${d0}`].start).length : null;
  const abwesend = aktiveInEinheit(m, eid, d0).filter((x) => abwesenheitAm(m, x.id, d0)).length;
  let kommend = 0, kommendOhneBedarf = 0;
  const ein = einheitVon(m, eid);
  const teilBedarf = (daId) => !!(ein && ein.bedarf && typeof ein.bedarf === "object" && ein.bedarf[daId] && typeof ein.bedarf[daId] === "object");
  for (let i = 1; i <= 7; i++) {
    const bt = Object.values(besetzungEinheit(m, eid, addDays(d0, i)));
    kommend += bt.filter((b) => b.soll !== null && b.soll > 0 && b.diff < 0).length;
    /* W80 F7: ohne Bereichsbedarf zählt ein Tag, an dem jemand eingeteilt ist oder der Bereichsbedarf der Dienstart nur
       teilweise festgelegt ist — Dienstarten, die der Bereich gar nicht führt, bleiben außen vor. */
    if (bt.some((b) => b.bedarfOffen && (b.anzahl > 0 || teilBedarf(b.da.id)))) kommendOhneBedarf++;
  }
  return { soll: l.soll, ist: l.ist, luecken: l.luecken, offen: l.offen, eingeteilt: l.eingeteilt.length, eingestempelt, stempelSicht,
    abwesend, kommend, kommendOhneBedarf, zeilen: l.zeilen, bedarfHinterlegt: l.bedarfHinterlegt, einheit: einheitVon(m, eid) };
}

/**
 * Welche Bereiche die Startseite zeigen darf (E-15): mit plan.view.all „Alle Bereiche“ und jede Einheit außer dem
 * Springerpool; die Schichtverantwortung (plan.edit.unit ohne plan.view.all) nur die eigene Einheit — hat sie an dem Tag
 * keine gültige (Pool oder keine), `ohneBereich` (W14 L-1: kein Rückfall auf betriebsweite Werte); sonst null (kein
 * Umschalter, Startseite wie bisher).
 * @returns {{ alle: boolean, einheiten: { id: string, name: string }[], ohneBereich?: boolean } | null}
 */
export function bereichsAuswahl(sitz) {
  const m = sitz.mandant;
  const kurz = (e) => ({ id: e.id, name: e.name || e.id });
  if (!darf(sitz, "plan.view.unit")) return null;
  if (ansichtErlaubt(sitz, "plan.view.all")) {
    const l = bereichsEinheiten(m).map(kurz);
    return l.length ? { alle: true, einheiten: l } : null;
  }
  if (!darf(sitz, "plan.edit.unit")) return null;
  const e = einheitVon(m, eigeneEinheitVon(sitz));
  return e && e.pool !== true ? { alle: false, einheiten: [kurz(e)] } : { alle: false, einheiten: [], ohneBereich: true };
}

/** Umschalter „Alle Bereiche“ / Einheiten (Segmentleiste). wert null = Alle Bereiche. */
export function StartBereich({ auswahl, wert, setWert }) {
  if (!auswahl || (!auswahl.alle && !auswahl.einheiten.length)) return null;
  const knopf = (id, name) => (
    <button key={id === null ? "alle" : id} type="button" className="st-bereich-knopf" aria-pressed={wert === id ? "true" : "false"}
      onClick={() => setWert(id)}>{name}</button>);
  return (
    <nav className="st-bereich" aria-label="Bereich">
      {auswahl.alle && knopf(null, "Alle Bereiche")}
      {auswahl.einheiten.map((e) => knopf(e.id, e.name))}
    </nav>);
}

/** W14 L-1/L-3: Hinweis für eine Schichtverantwortung ohne gültige eigene Einheit (Lagebild, Prüfansicht). */
export function KeinBereich({ was }) {
  return (
    <section className="karte" aria-label="Kein Bereich zugeordnet" style={{ padding: "18px 22px", marginBottom: 18 }}>
      <b>Kein Bereich zugeordnet</b>
      <p className="leise" style={{ margin: "6px 0 0" }}>Für heute ist dir keine Einheit zugeordnet. {was} zeigt
        Bedarf, Besetzung und Befunde nur für deinen Bereich. Die Leitung ordnet dich einer Einheit zu.</p>
    </section>);
}

/** Gewählter Bereich aus Auswahl und Wunsch: nur Erlaubtes; ohne „Alle Bereiche“ die erste (einzige) Einheit. */
export function bereichAusWahl(auswahl, wunsch) {
  if (!auswahl || !auswahl.einheiten.length) return null;
  if (auswahl.einheiten.some((e) => e.id === wunsch)) return wunsch;
  return auswahl.alle ? null : auswahl.einheiten[0].id;
}

/** Schnellwege: nach operativer Relevanz geordnet (höchstens vier, die diese Sitzung gehen darf). */
export function schnellwege(sitz, akt, gehZu) {
  const p = sitz.person;
  const l = [];
  if (p.imSchichtdienst !== false && darfKrankMelden(sitz) && akt && akt.oeffneKrankmeldung)
    l.push({ id: "krank", titel: "Krank melden", sub: "Krankmeldung erfassen", icon: "krank", ton: "rot", weg: () => akt.oeffneKrankmeldung(p.id) });
  if (ansichtErlaubt(sitz, "req.approve.unit"))
    l.push({ id: "antraege", titel: "Anträge entscheiden", sub: "Urlaub, Tausch, Krank", icon: "haken", ton: "orange", weg: () => gehZu("antraege") });
  if (darf(sitz, "plan.publish") && ansichtErlaubt(sitz, "plan.view.all"))
    l.push({ id: "freigeben", titel: "Plan freigeben", sub: "Im Monatsplan an das Team", icon: "kalender", ton: "gruen", weg: () => gehZu("plan") });
  if (ansichtErlaubt(sitz, "req.create"))
    l.push({ id: "tausch", titel: "Dienst tauschen", sub: "Anfrage stellen", icon: "tausch", ton: "blau", weg: () => gehZu("boerse") });
  if (importErlaubt(sitz) && akt && akt.oeffneImport)
    l.push({ id: "import", titel: "Daten importieren", sub: "Personal aus einer Datei", icon: "export", ton: "gruen", weg: () => akt.oeffneImport() });
  if (ansichtErlaubt(sitz, "SCHICHT_WUNSCH"))
    l.push({ id: "wuensche", titel: "Wunschdienste", sub: "Gern oder lieber nicht", icon: "stern", ton: "orange", weg: () => gehZu("wuensche") });
  l.push({ id: "aushang", titel: "Schwarzes Brett", sub: "Aushänge im Betrieb", icon: "nadel", ton: "blau", weg: () => gehZu("aushang") });
  return l.slice(0, 4);
}

/** Rechts: optional rechts neben dem Gruß (W36, Referenz 00). */
export function StartGruss({ anrede, text, rechts = null }) {
  return (
    <div className="st-gruss">
      <div>
        <h1>{anrede ? <>{gruss()}, {anrede}</> : <>{gruss()}</>}</h1>
        <p>{text}</p>
      </div>
      {rechts}
    </div>);
}

/** Direkter, rollenerlaubter Zugang zum Dienstplan (W-C02). Fail-closed: ohne gültige Einheit kein fremder Planlink. */
export function startPlanZiel(sitz, ohneBereich = false) {
  if (!sitz) return null;
  if (ohneBereich) {
    return sitz.person && sitz.person.imSchichtdienst !== false && ansichtErlaubt(sitz, "plan.view.own")
      ? { ziel: "meine", label: "Meine Schichten" }
      : null;
  }
  if (ansichtErlaubt(sitz, "plan.view.all")) return { ziel: "plan", label: "Dienstplan öffnen" };
  if (ansichtErlaubt(sitz, "plan.view.unit")) return { ziel: "einsatz", label: "Personaleinsatz öffnen" };
  if (ansichtErlaubt(sitz, "plan.view.own")) return { ziel: "meine", label: "Meine Schichten" };
  return null;
}

export function StartPlanZugang({ sitz, gehZu, ohneBereich = false }) {
  const ziel = startPlanZiel(sitz, ohneBereich);
  if (!ziel || !gehZu) return null;
  return (
    <button type="button" className="st-planlink" onClick={() => gehZu(ziel.ziel)}>
      <Icon n="kalender" size={16} aria-hidden="true" />
      <span>{ziel.label}</span>
      <Icon n="pfeil-rechts" size={15} aria-hidden="true" />
    </button>);
}

export function StartAktionen({ wege }) {
  if (!wege.length) return null;
  return (
    <section aria-label="Schnellwege">
      <div className="c15f-schnellwege-kopf">Schnellwege</div>
      <nav className="st-aktionen c15f-schnellwege" aria-label="Schnellwege">
        {wege.map((w) => (
          <button key={w.id} type="button" className="st-aktion" onClick={w.weg}>
            <span className={`st-chip ${w.ton}`} aria-hidden="true"><Icon n={w.icon} size={18} /></span>
            <span style={{ minWidth: 0 }}><b>{w.titel}</b><small>{w.sub}</small></span>
            <span className="st-pfeil c15f-pfeil--ausgespart" aria-hidden="true"><Icon n="pfeil-rechts" size={16} /></span>
          </button>))}
      </nav>
    </section>);
}

const Kopf = ({ icon, ton, titel, sub, weg, wegName }) => (
  <div className="st-kk">
    <span className={`st-chip ${ton || ""}`} aria-hidden="true"><Icon n={icon} size={20} /></span>
    <div style={{ minWidth: 0 }}><h2>{titel}</h2>{sub && <small>{sub}</small>}</div>
    {weg && <button type="button" className="st-pfeil" onClick={weg} aria-label={wegName}><Icon n="pfeil-rechts" size={17} /></button>}
  </div>);

/** Zustand der Besetzung für „Heute im Dienst“ (Crystal 1.5: statt des Rings Zahl, Balken und Statusbaustein, nie nur Farbe).
 *  Rot = Unterbesetzung (kritisch), Gelb = Prüfbedarf (Bedarf nicht überall festgelegt), Grün = erfüllt. Jeder Zustand trägt
 *  ein eigenes Zeichen und ein Wort; die Farbe verdoppelt es nur.
 *  @param {{ ist: number, soll: number, offen?: number, ohneBedarf?: number }} lage */
export function besetzungStatus({ ist, soll, offen = 0, ohneBedarf = 0 }) {
  if (offen > 0) return { ton: "danger", klasse: "rot", zeichen: "▲", wort: "Unterbesetzt",
    detail: `${offen} ${offen === 1 ? "Platz" : "Plätze"} offen` };
  if (ohneBedarf > 0) return { ton: "warn", klasse: "gelb", zeichen: "◆", wort: "Prüfbedarf",
    detail: `${ohneBedarf === 1 ? "ein Dienst" : `${ohneBedarf} Dienste`} ohne festgelegten Bedarf` };
  return { ton: "ok", klasse: "gruen", icon: "haken", wort: "Erfüllt", detail: `${ist} von ${soll} besetzt` };
}

/** Besetzung als Zahl „ist/soll“, Balken (role=meter mit Beschriftung) und Statusbaustein. Ersetzt den früheren Ring;
 *  jede Angabe des Rings (ist, soll, Anteil) steht weiter da, dazu der Zustand als Wort. */
export function BesetzungStand({ ist, soll, offen = 0, ohneBedarf = 0 }) {
  const st = besetzungStatus({ ist, soll, offen, ohneBedarf });
  const anteil = soll > 0 ? Math.max(0, Math.min(100, Math.round((ist / soll) * 100))) : 0;
  const text = `${ist} von ${soll} Plätzen besetzt`;
  return (
    <div className="st-bes" data-ton={st.ton}>
      <div className="st-bes-zahl"><b>{ist}/{soll}</b><span>besetzt</span></div>
      <div className="st-bes-balken" role="meter" aria-label={text} aria-valuemin={0} aria-valuemax={soll}
        aria-valuenow={Math.min(ist, soll)} aria-valuetext={`${text} (${anteil} Prozent)`}>
        <i style={{ width: `${anteil}%` }} /></div>
      <span className={`st-pill ${st.klasse} st-bes-pille`}>{st.icon ? <Icon n={st.icon} size={12} strokeWidth={2.6} className="zeichen" /> : <span aria-hidden="true" className="zeichen">{st.zeichen}</span>}
        <span>{st.wort}<span className="st-bes-detail">: {st.detail}</span></span></span>
    </div>);
}

/** Heldenkachel „Heute im Dienst“ (Crystal 1.5: Besetzung als Zahl, Balken und Statusbaustein statt Ring; Status, Zeilen je Dienst, drei Werte, zwei Knöpfe). */
/**
 * W80 F7: Text „Nächste 7 Tage“ — Tage ohne festgelegten Bedarf gelten nie als gedeckt.
 * @param {{ kommend: number, kommendOhneBedarf?: number }} lage
 */
export function naechsteTageText(lage) {
  const n = lage.kommendOhneBedarf || 0;
  if (n >= 7 && !lage.kommend) return BEDARF_OFFEN_TEXT;
  const basis = lage.kommend ? `${lage.kommend} Lücken` : "gedeckt";
  return n ? `${basis} · ${n} ${n === 1 ? "Tag" : "Tage"} ohne Bedarf` : basis;
}

/** Ermittelt die nächste Übergabezeit aus den echten Dienstzeiten des Tages (ohne erfundene Zeitangabe). */
export function naechsteUebergabe(zeilen = []) {
  const jetzt = wanduhr(new Date()).slice(0, 5);
  const enden = zeilen
    .map((b) => b && b.da && b.da.ende)
    .filter((t) => typeof t === "string" && /^\d{2}:\d{2}$/.test(t))
    .sort();
  if (!enden.length) return null;
  return enden.find((t) => t > jetzt) || enden[0];
}

export function HeuteImDienst({ sitz, lage, d0, oeffneTag, gehZu = null, einheit = null }) {
  const m = sitz.mandant;
  const { soll, ist, luecken, offen, zeilen } = lage;
  /* E-15: Einheit ohne Bedarf — nichts erfinden, keine Besetzungsanzeige. */
  const ohneB = lage.ohneBedarf || 0;
  const uebergabe = naechsteUebergabe(zeilen);
  const standorte = !einheit && ansichtErlaubt(sitz, "plan.view.all")
    ? bereichsEinheiten(m)
    : [];
  const zeigeStandorte = standorte.length > 1;
  const sortierteZeilen = [...zeilen].sort((a, b) => {
    const aOffen = !a.bedarfOffen && a.soll > 0 && a.diff < 0;
    const bOffen = !b.bedarfOffen && b.soll > 0 && b.diff < 0;
    if (aOffen !== bOffen) return aOffen ? -1 : 1;
    if (aOffen && bOffen && a.diff !== b.diff) return a.diff - b.diff;
    return 0;
  });
  const sichtbareZeilen = sortierteZeilen.slice(0, 6);
  const weitereZeilen = Math.max(0, sortierteZeilen.length - sichtbareZeilen.length);
  const weitereStandorte = Math.max(0, standorte.length - 4);
  const status = soll === null ? "Für diesen Bereich ist kein Bedarf hinterlegt."
    : soll === 0 ? (ohneB ? "Bedarf nicht festgelegt." : "Heute ist kein Bedarf festgelegt.")
    : offen === 0 ? (ohneB ? `Besetzt, soweit Bedarf festgelegt ist; ${ohneB === 1 ? "ein Dienst" : `${ohneB} Dienste`} ohne festgelegten Bedarf.` : "Alle Dienste sind besetzt.")
      : offen === 1 ? `Ein Platz ${luecken[0].da.name.toLowerCase().endsWith("schicht") ? "in der" : "im"} ${luecken[0].da.name} ist noch offen.`
        : `${offen} Plätze sind noch offen.`;
  const unter = luecken.length ? luecken.map((b) => `${b.da.name} ${b.anzahl}/${b.soll}`).join(" · ")
    : lage.stempelSicht ? `${lage.eingestempelt} von ${lage.eingeteilt} eingestempelt.` : `${lage.eingeteilt} eingeteilt.`;
  const karte = (
    <section className="st-k st-held" aria-label="Heute im Dienst">
      <Kopf icon="haus" titel="Heute im Dienst" sub={`${fLang(d0)} · ${(lage.einheit && lage.einheit.name) || m.name || ""}`.replace(/ · $/, "")}
        weg={() => oeffneTag(d0)} wegName="Tagesplan öffnen" />
      <div className="st-status">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <small>Status</small>
          {uebergabe && (
            <span className="c15f-uebergabe">
              <Icon n="uhr" size={13} aria-hidden="true" />
              Übergabe {uebergabe}
            </span>)}
        </div>
        <b>{status}</b>
        {soll > 0 && <p className="leise" style={{ margin: "8px 0 0" }}>{unter}</p>}
        {luecken.length > 0 && (
          <div className="st-status-luecken" aria-label="Fehlende Besetzung nach Dienst">
            {luecken.map((b) => {
              const fehlt = Number.isFinite(b.diff) ? Math.abs(b.diff) : Math.max(0, (b.soll || 0) - (b.anzahl || 0));
              return (
                <span key={(b.da && b.da.id) || b.da.name} className="st-pill rot">
                  {b.da.name}: {fehlt} offen ({b.anzahl}/{b.soll})
                </span>);
            })}
          </div>)}
      </div>
      {sichtbareZeilen.length > 0 && (
        <div className="st-zeilen">
          {sichtbareZeilen.map((b) => {
            const fehlt = !b.bedarfOffen && b.soll > 0 && b.diff < 0 ? Math.abs(b.diff) : 0;
            return (
              <div key={b.da.id} className="st-zeile">
                <span className="st-punkt" style={{ background: b.da.farbe }} aria-hidden="true" />
                <span className="name">{b.da.name}</span>
                {b.da.start && <span className="zeit">{b.da.start}–{b.da.ende}{zweiterZeiten(b.da)}</span>}
                <span className="st-leute" role="group" aria-label={`${b.anzahl} eingeteilt`}>
                  {b.personen.slice(0, 5).map((p) => <span key={p.id} className="st-ava" role="img" aria-label={`${p.vorname} ${p.nachname}`} title={`${p.vorname} ${p.nachname}`}>{kuerzel(p)}</span>)}
                  {b.personen.length > 5 && <span className="st-ava st-ava-mehr" role="img" aria-label={`${b.personen.length - 5} weitere eingeteilt`} title={b.personen.slice(5).map((p) => `${p.vorname} ${p.nachname}`).join(", ")}>+{b.personen.length - 5}</span>}
                </span>
                {b.bedarfOffen
                  ? <span className="st-anz leise" style={{ color: C.dim }} title={BEDARF_OFFEN_TEXT}>{b.anzahl}/–</span>
                  : b.soll > 0 && (
                    <span className={`st-anz${fehlt > 0 ? " fehlt" : ""}`}
                      aria-label={fehlt > 0 ? `${b.anzahl} von ${b.soll}, ${fehlt} offen` : `${b.anzahl} von ${b.soll} besetzt`}>
                      {fehlt > 0 && <span aria-hidden="true" className="st-anz-zeichen">▲ </span>}
                      {b.anzahl}/{b.soll}
                    </span>)}
              </div>);
          })}
          {weitereZeilen > 0 && (
            <button type="button" className="st-mehr-zeile" onClick={() => oeffneTag(d0)}>
              +{weitereZeilen} {weitereZeilen === 1 ? "weiterer Dienst" : "weitere Dienste"} im Tagesplan
            </button>)}
        </div>)}
      <div className="st-werte">
        {lage.stempelSicht
          ? <div className="st-wert"><small>Eingestempelt</small><b>{lage.eingestempelt} von {lage.eingeteilt}</b></div>
          : <div className="st-wert"><small>Eingeteilt</small><b>{lage.eingeteilt}</b></div>}
        <div className="st-wert"><small>Abwesend</small><b>{lage.abwesend}</b></div>
        <div className="st-wert"><small>Nächste 7 Tage</small><b>{naechsteTageText(lage)}</b></div>
      </div>
      {zeigeStandorte && (
        <div className="c15f-standortlage" aria-label="Standortlage">
          <div className="c15f-standortlage-kopf">
            <h3>Standortlage</h3>
            {gehZu && <button type="button" className="st-pfeil c15f-pfeil--ausgespart" onClick={() => gehZu("lage")} aria-label="Lagebild öffnen"><Icon n="pfeil-rechts" size={15} /></button>}
          </div>
          <div className="c15f-standort-liste">
            {standorte.slice(0, 4).map((e) => {
              const el = bereichsLageTag(m, e.id, d0);
              const hatBedarf = el.soll !== null && el.soll > 0;
              const st = hatBedarf ? besetzungStatus({ ist: el.ist, soll: el.soll, offen: el.offen }) : null;
              return (
                <div key={e.id} className="c15f-standort-zeile">
                  <span className="c15f-standort-name">{e.name || e.id}</span>
                  <span className="c15f-standort-zahl">{hatBedarf ? `${el.ist}/${el.soll}` : `${el.eingeteilt.length}/–`}</span>
                  {st
                    ? <span className={`st-pill ${st.klasse}`}>{st.icon ? <Icon n={st.icon} size={11} strokeWidth={2.6} aria-hidden="true" /> : null}{st.wort}</span>
                    : <span className="st-anz leise">kein Bedarf</span>}
                </div>);
            })}
            {weitereStandorte > 0 && gehZu && (
              <button type="button" className="st-mehr-zeile" onClick={() => gehZu("lage")}>
                +{weitereStandorte} {weitereStandorte === 1 ? "weiterer Bereich" : "weitere Bereiche"} im Lagebild
              </button>)}
          </div>
        </div>)}
      <div className="st-knoepfe st-unten">
        {offen > 0 && darf(sitz, "plan.edit.unit") && <Btn kind="primary" onClick={() => oeffneTag(d0)}>Lücken schließen</Btn>}
        <Btn className="st-glas" onClick={() => oeffneTag(d0)}>Tagesplan öffnen</Btn>
      </div>
    </section>);
  /* Der geschwungene Absatz (Crystal 1.5) trägt die Besetzung: Zahl, Balken, Statusbaustein. Derselbe Baustein wie in Monats- und
     Wochenplan (PlanGlas, eine Form); ohne Bedarf gibt es keine Besetzungsanzeige und damit keinen Absatz. */
  return soll > 0
    ? <PlanGlas kompakt className="st-held-wrap" label="Besetzung heute" filter={<BesetzungStand ist={ist} soll={soll} offen={offen} ohneBedarf={ohneB} />}>{karte}</PlanGlas>
    : karte;
}

const TON_PILL = { danger: ["rot", "dringend"], warn: ["gelb", "offen"], accent: ["", "Schritt"] };

/** „Heute zu erledigen“: die priorisierten Aufgaben aus Prioritaeten (höchstens drei) + Anträge-Zusammenfassung, falls verdrängt. */
export function HeuteErledigen({ oben, antraegeStand = null, offeneLuecken = 0 }) {
  const dringend = oben.filter((x) => x.ton === "danger").length;
  const zeigeAntraegeZeile = antraegeStand && !antraegeStand.inOben && antraegeStand.anzahl > 0;
  const zeigeKeineAntraege = antraegeStand && !antraegeStand.inOben && antraegeStand.anzahl === 0 && oben.length > 0;
  return (
    <section className="st-k st-erledigen" aria-label="Heute zu erledigen">
      <Kopf icon="haken" ton="rot" titel="Heute zu erledigen"
        sub={oben.length === 0 ? (offeneLuecken > 0 ? "nur zur Kenntnis" : "nichts offen") : dringend ? `${dringend} dringend` : "nach Dringlichkeit"} />
      {oben.length === 0 ? (
        <div className="c15f-einlass c15f-leer-mulde">
          <div className="st-mittel">{offeneLuecken > 0 ? "Nichts direkt zu bearbeiten" : "Alles im Lauf"}</div>
          <p className="st-leise" style={{ margin: "8px 0 0" }}>{offeneLuecken > 0
            ? (offeneLuecken === 1
              ? "Heute ist 1 Platz unbesetzt. Details stehen in „Heute im Dienst“."
              : `Heute sind ${offeneLuecken} Plätze unbesetzt. Details stehen in „Heute im Dienst“.`)
            : "Keine offenen Entscheidungen, keine Lücken, keine abgelaufenen Nachweise."}</p>
        </div>
      ) : (<>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="st-gross">{oben.length}</span>
          <span className="st-leise">{oben.length === 1 ? "Sache steht an" : "Sachen stehen an"}</span>
        </div>
        <CrystalAussparung aktiv={oben.length > 0} zeigerIcon="pfeil-rechts" zeigerVariante="akzent">
          <div className="c15f-aussparung-liste">
            {oben.map((x) => (
              <button key={x.id} type="button" className="st-eintrag" data-c15f-zeile="" onClick={x.weg}>
                <span className="st-eintrag-koerper">
                  <b>{x.titel}</b>
                  <small>{x.zahl} {x.einheit} · {x.knopf}</small>
                  {x.text && <span className="st-eintrag-detail">{x.text}</span>}
                </span>
                <span className={`st-pill ${(TON_PILL[x.ton] || TON_PILL.accent)[0]}`}>{(TON_PILL[x.ton] || TON_PILL.accent)[1]}</span>
              </button>))}
          </div>
        </CrystalAussparung>
      </>)}
      {zeigeAntraegeZeile && (
        <button type="button" className="st-antraege-zeile" onClick={antraegeStand.weg}>
          <span className="st-eintrag-koerper">
            <b>{antraegeStand.anzahl} {antraegeStand.anzahl === 1 ? "Antrag liegt vor" : "Anträge liegen vor"}</b>
            <small>{antraegeStand.details ? `${antraegeStand.details} · Anträge ansehen` : "Anträge ansehen"}</small>
          </span>
          <span className="st-pill gelb">offen</span>
        </button>)}
      {zeigeKeineAntraege && (
        <div className="st-antraege-ruhig">
          <span>Keine offenen Anträge</span>
        </div>)}
    </section>);
}

export const WOCHE_DIREKT_LIMIT = 6;

/** Sortiert und begrenzt sichtbare Dienstarten für „Diese Woche“ (W-C04), ohne stilles Abschneiden.
 *  Alle Dienstarten mit soll > 0 werden gezählt; unterbesetzte bleiben immer oben angepinnt sichtbar. */
export function wochenDiensteAufbereiten(dienstarten, je, zeigeAlle = false, limit = WOCHE_DIREKT_LIMIT) {
  const alle = (dienstarten || []).map((da, index) => {
    let lueckenTage = 0;
    let fehltGesamt = 0;
    let ersteLueckeIdx = -1;
    for (let i = 0; i < je.length; i += 1) {
      const e = je[i] && je[i][da.id];
      if (e && e.soll > 0 && e.diff < 0) {
        lueckenTage += 1;
        fehltGesamt += Math.abs(e.diff);
        if (ersteLueckeIdx === -1) ersteLueckeIdx = i;
      }
    }
    const hatBedarf = je.some((b) => b && b[da.id] && b[da.id].soll > 0);
    return { da, index, hatBedarf, lueckenTage, fehltGesamt, ersteLueckeIdx, unterbesetzt: fehltGesamt > 0 };
  }).filter((x) => x.hatBedarf);

  const sortiert = [...alle].sort((a, b) => {
    if (a.unterbesetzt !== b.unterbesetzt) return a.unterbesetzt ? -1 : 1;
    if (a.fehltGesamt !== b.fehltGesamt) return b.fehltGesamt - a.fehltGesamt;
    if (a.ersteLueckeIdx !== b.ersteLueckeIdx) return a.ersteLueckeIdx - b.ersteLueckeIdx;
    return a.index - b.index;
  });

  const unterbesetzt = sortiert.filter((x) => x.unterbesetzt);
  const gedeckt = sortiert.filter((x) => !x.unterbesetzt);
  if (zeigeAlle || sortiert.length <= limit) {
    return { alle: sortiert, sichtbar: sortiert, versteckt: 0, unterbesetztAnzahl: unterbesetzt.length };
  }
  const restPlaetze = Math.max(0, limit - unterbesetzt.length);
  const sichtbar = [...unterbesetzt, ...gedeckt.slice(0, restPlaetze)];
  return {
    alle: sortiert,
    sichtbar,
    versteckt: Math.max(0, sortiert.length - sichtbar.length),
    unterbesetztAnzahl: unterbesetzt.length,
  };
}

/** „Diese Woche“ (W-C04): vollständige Wochenübersicht ohne stilles .slice(0, 4).
 *  Unterbesetzte Dienstarten sind immer sichtbar angepinnt; > 6 Dienstarten erhalten eine zugängliche Aufklapp-Schaltfläche. */
export function DieseWoche({ sitz, d0, gehZu, oeffneTag = null, einheit = null, belastbar = undefined }) {
  const m = sitz.mandant;
  const [zeigeAlle, setZeigeAlle] = useState(false);
  const tabelleId = useId();
  const mo = addDays(d0, -dow(d0));
  const tage = Array.from({ length: 7 }, (_, i) => addDays(mo, i));
  /* E-15: mit Einheit nur ihr Bedarf und ihre Besetzung (soll null = kein Bedarf, zählt nicht). */
  const je = tage.map((d) => (einheit ? besetzungEinheit(m, einheit, d) : besetzung(m, d)));
  const aufbereitet = wochenDiensteAufbereiten(m.dienstarten, je, zeigeAlle, WOCHE_DIREKT_LIMIT);
  const { alle, sichtbar, versteckt, unterbesetztAnzahl } = aufbereitet;
  const offen = je.reduce((a, b) => a + Object.values(b).filter((x) => x.soll > 0 && x.diff < 0).length, 0);
  const fehltPlaetze = alle.reduce((a, x) => a + x.fehltGesamt, 0);
  /* Belastbarkeit ist betriebsweit — nie als Bereichswert. Bei großen Betrieben verzögert über Prop geliefert. */
  const blLaedt = !einheit && belastbar === null;
  const bl = einheit ? [] : (belastbar !== undefined ? (belastbar || []) : belastbarkeit(m, 4));
  const ohnePuffer = bl.filter((w) => w.stufe !== "robust").length;
  const leerText = einheit && !einheitHatBedarf(m, einheit) ? "Für diesen Bereich ist kein Bedarf hinterlegt."
    : "Für diese Woche ist kein Bedarf festgelegt.";
  const ziel = ansichtErlaubt(sitz, "plan.view.all") ? "plan" : ansichtErlaubt(sitz, "plan.view.unit") ? "einsatz" : null;
  const darfTagOeffnen = typeof oeffneTag === "function" && darf(sitz, "plan.view.unit");
  const kopfSub = alle.length === 0
    ? `${fKurz(tage[0])} – ${fKurz(tage[6])}`
    : `${fKurz(tage[0])} – ${fKurz(tage[6])} · ${alle.length} ${alle.length === 1 ? "Dienstart" : "Dienstarten"}${fehltPlaetze > 0 ? ` · ${fehltPlaetze} ${fehltPlaetze === 1 ? "Platz" : "Plätze"} offen` : " · alle gedeckt"}`;
  const zeigeMehrKnopf = alle.length > WOCHE_DIREKT_LIMIT && (versteckt > 0 || zeigeAlle);
  return (
    <section className="st-k st-woche" aria-label="Diese Woche">
      <Kopf icon="kalender" ton="blau" titel="Diese Woche" sub={kopfSub}
        weg={ziel && gehZu ? () => gehZu(ziel) : undefined} wegName={ziel === "plan" ? "Monatsplan öffnen" : "Personaleinsatz öffnen"} />
      {alle.length === 0 ? <p className="st-leise" style={{ margin: 0 }}>{leerText}</p> : (<>
        {versteckt > 0 && unterbesetztAnzahl > 0 && (
          <p className="st-woche-status-hinweis" role="status">
            <span aria-hidden="true">▲</span>{" "}
            {unterbesetztAnzahl === 1
              ? "Die unterbesetzte Dienstart ist oben sichtbar angepinnt."
              : `Alle ${unterbesetztAnzahl} unterbesetzten Dienstarten sind oben sichtbar angepinnt.`}
          </p>)}
        <div className="st-woche-scroll">
          <div id={tabelleId} className="st-wgrid st-wgrid-8 c15f-woche-mulde" role="table"
            aria-label={`Besetzung je Dienst, ${offen} ${offen === 1 ? "Schicht" : "Schichten"} offen, ${fehltPlaetze} ${fehltPlaetze === 1 ? "Platz" : "Plätze"} offen`}>
            <div role="row" style={{ display: "contents" }}>
              <span role="columnheader" className="kopf kopf-name">Dienstart</span>
              {tage.map((d, i) => <span key={d} role="columnheader" className="kopf">{DOW[i]}</span>)}
            </div>
            <div role="row" style={{ display: "contents" }}>
              <span role="cell" className="tag tag-leer" aria-hidden="true" />
              {tage.map((d) => <span key={d} role="cell" className={`tag${d === d0 ? " heute" : ""}`}>{d === d0 && <><Icon n="heute" size={11} strokeWidth={2.2} className="st-heute-zeichen" /><span className="nurLeser">heute </span></>}{Number(d.slice(8))}</span>)}
            </div>
            {sichtbar.map(({ da, fehltGesamt, ersteLueckeIdx, unterbesetzt }) => (
              <div key={da.id} role="row" className="st-wreihe" style={{ display: "contents" }}>
                <span role="rowheader" className="st-wname">
                  <span className="st-wname-oben">
                    <i className="st-punkt" style={{ background: da.farbe }} aria-hidden="true" />
                    <span className="st-wname-text" title={da.name}>{da.name}</span>
                  </span>
                  {unterbesetzt && (
                    darfTagOeffnen && ersteLueckeIdx >= 0 ? (
                      <button type="button" className="st-wname-fehlt"
                        onClick={() => oeffneTag(tage[ersteLueckeIdx])}
                        aria-label={`${fehltGesamt} offen · ${da.name}, ersten offenen Tag ${fKurz(tage[ersteLueckeIdx])} öffnen`}>
                        <span aria-hidden="true">▲</span> {fehltGesamt} offen
                      </button>
                    ) : ziel && gehZu ? (
                      <button type="button" className="st-wname-fehlt" onClick={() => gehZu(ziel)}>
                        <span aria-hidden="true">▲</span> {fehltGesamt} offen
                      </button>
                    ) : (
                      <span className="st-wname-fehlt"><span aria-hidden="true">▲</span> {fehltGesamt} offen</span>
                    ))}
                </span>
                {je.map((b, i) => {
                  const e = b[da.id];
                  const zustand = !e || !(e.soll > 0) ? "leer" : e.diff < 0 ? "offen" : "voll";
                  const fehltTag = zustand === "offen" ? Math.abs(e.diff) : 0;
                  const tagKurz = `${DOW[i]} ${Number(tage[i].slice(8))}.`;
                  const cellLabel = zustand === "leer"
                    ? `${tagKurz} · ${da.name} (${fKurz(tage[i])}): kein Bedarf`
                    : zustand === "offen"
                      ? `${tagKurz} ${e.anzahl}/${e.soll} -${fehltTag} · ${da.name} (${fKurz(tage[i])}) offen`
                      : `${tagKurz} ${e.anzahl}/${e.soll} · ${da.name} (${fKurz(tage[i])}) besetzt`;
                  const stil = zustand === "voll" ? { borderBottomColor: da.farbe } : undefined;
                  const inhalt = zustand === "leer" ? (
                    <>
                      <span className="st-wz-tag" aria-hidden="true">{tagKurz}</span>
                      <span aria-hidden="true">–</span>
                    </>
                  ) : zustand === "offen" ? (
                    <>
                      <span className="st-wz-tag" aria-hidden="true">{tagKurz}</span>
                      <span className="st-wz-wert"><span aria-hidden="true">▲</span> {e.anzahl}/{e.soll}</span>
                      <span className="st-wz-fehlt" aria-hidden="true">-{fehltTag}</span>
                    </>
                  ) : (
                    <>
                      <span className="st-wz-tag" aria-hidden="true">{tagKurz}</span>
                      <span className="st-wz-wert">{e.anzahl}/{e.soll}</span>
                    </>
                  );
                  return (
                    <span key={i} role="cell" className="st-wz-zelle">
                      {zustand !== "leer" && darfTagOeffnen ? (
                        <button type="button" className={`st-wz st-wz-btn ${zustand}`} style={stil}
                          onClick={() => oeffneTag(tage[i])} title={cellLabel} aria-label={`${cellLabel}, Tag öffnen`}>
                          {inhalt}
                        </button>
                      ) : zustand !== "leer" && ziel && gehZu ? (
                        <button type="button" className={`st-wz st-wz-btn ${zustand}`} style={stil}
                          onClick={() => gehZu(ziel)} title={cellLabel} aria-label={cellLabel}>
                          {inhalt}
                        </button>
                      ) : (
                        <span className={`st-wz ${zustand}`} style={stil} title={cellLabel} aria-label={cellLabel}>
                          {inhalt}
                        </span>
                      )}
                    </span>);
                })}
              </div>))}
          </div>
        </div>
        {zeigeMehrKnopf && (
          <div className="st-woche-meta">
            <button type="button" className="st-woche-mehr" aria-expanded={zeigeAlle} aria-controls={tabelleId}
              onClick={() => setZeigeAlle((v) => !v)}>
              <Icon n={zeigeAlle ? "chevron-oben" : "chevron-unten"} size={14} aria-hidden="true" />
              <span>{zeigeAlle ? "Weniger anzeigen" : `+${versteckt} weitere ${versteckt === 1 ? "Dienstart" : "Dienstarten"}`}</span>
            </button>
            {versteckt > 0 && unterbesetztAnzahl === 0 && (
              <span className="st-leise">keine weiteren offenen Lücken</span>)}
          </div>)}
        <div className="st-legende">
          <span><i className="st-wz-muster voll" aria-hidden="true" />besetzt (Dienstfarbe)</span>
          <span><i className="st-wz-muster offen" aria-hidden="true"><span aria-hidden="true">▲</span></i>offen</span>
          <span><i className="st-wz-muster leer" aria-hidden="true">–</i>kein Bedarf</span>
        </div>
      </>)}
      {einheit ? <p className="st-leise st-unten" style={{ margin: 0, fontSize: 13 }}>Nur Bedarf und Besetzung dieses Bereichs.</p> : (
      <p className="st-leise st-unten" style={{ margin: 0, fontSize: 13 }}>
        {blLaedt ? "Puffer für die nächsten vier Wochen wird geprüft …"
          : ohnePuffer ? `${ohnePuffer} ${ohnePuffer === 1 ? "Woche" : "Wochen"} ohne Puffer in den nächsten vier` : "Die nächsten vier Wochen haben Puffer"}
        {!blLaedt && bl.some((w) => w.vorgabenUnvollstaendig) ? " · Reserve evtl. zu hoch" : ""}.</p>)}
    </section>);
}

/** Ausgleichszeitraum (§ 3 ArbZG, ausgleichPruefen): der höchste Durchschnitt je Werktag im Team, als Wochenwert (× 6
 *  Werktage) gegen die Grenze 48 h. Nur Personen mit verfügbaren Ist-Daten; ohne sie null (dann kein Halbkreis). */
export function ausgleichSpitze(m, d0, einheit = null) {
  /* Ohne alle Ist-Daten (sichtIstDaten, wie bei den Stempeln oben) wäre „höchster Wert in deiner Sicht“ nur der eigene. Gerechnet wird über die Sitzungssicht (I-2). */
  if (m.sichtIstDaten) return null;
  let spitze = null;
  const kannSchnell = !m.erfassung && !m.sichtEntwuerfe
    && !(m.istEingefroren && typeof m.istEingefroren === "object" && Object.keys(m.istEingefroren).length > 0)
    && !(Array.isArray(m.dienstarten) && m.dienstarten.some((x) => x && x.posten && x.quelle))
    && !schichtmodellWirkungAm(d0, m);
  let abwByPerson = null;
  let absByPerson = null;
  let daById = null;
  let vonTag = "";
  let werktageGesamt = 0;
  if (kannSchnell) {
    vonTag = ausgleichVon(m, d0);
    if (!schichtmodellWirkungAm(vonTag, m)) {
      abwByPerson = new Map();
      const abw = m.abweichungen;
      if (abw && typeof abw === "object") {
        for (const k in abw) {
          if (!Object.prototype.hasOwnProperty.call(abw, k)) continue;
          const sep = k.lastIndexOf("|");
          if (sep <= 0) continue;
          const tag = k.slice(sep + 1);
          if (tag < vonTag || tag > d0) continue;
          const pid = k.slice(0, sep);
          let l = abwByPerson.get(pid);
          if (!l) { l = []; abwByPerson.set(pid, l); }
          l.push([tag, abw[k]]);
        }
      }
      absByPerson = new Map();
      const abws = Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [];
      for (let i = 0; i < abws.length; i += 1) {
        const a = abws[i];
        if (!a || a.bis < vonTag || a.von > d0) continue;
        let l = absByPerson.get(a.personId);
        if (!l) { l = []; absByPerson.set(a.personId, l); }
        l.push(a);
      }
      daById = new Map();
      const das = Array.isArray(m.dienstarten) ? m.dienstarten : [];
      for (let i = 0; i < das.length; i += 1) if (das[i]) daById.set(das[i].id, das[i]);
      const wochen = ausgleichWochenWirksam((m.einstellungen || {}).ausgleichWochen);
      werktageGesamt = wochen * 6;
    }
  }
  /* Auch wer im Zeitraum ausgetreten ist (Folgeauftrag zu Befund 3/4); mit Einheit (E-15) nur, wer am Tag dort eingesetzt ist. */
  const kandidaten = aktiveImAusgleich(m, d0);
  for (let i = 0; i < kandidaten.length; i += 1) {
    const p = kandidaten[i];
    if (p.imSchichtdienst === false) continue;
    if (einheit && einsatzEinheitAm(m, p, d0) !== einheit) continue;
    if (abwByPerson && werktageGesamt > 0
      && !(Array.isArray(p.zugehoerigkeit) && p.zugehoerigkeit.length > 0)
      && (!Array.isArray(p.unterbrechungen) || p.unterbrechungen.length === 0)) {
      const eintraege = abwByPerson.get(String(p.id));
      let summe = 0;
      if (eintraege) {
        const pAbs = absByPerson.get(p.id);
        for (let j = 0; j < eintraege.length; j += 1) {
          const [tag, did] = eintraege[j];
          if (!did || did === "-" || !imDienst(p, tag)) continue;
          let abwesend = false;
          if (pAbs) {
            for (let aIdx = 0; aIdx < pAbs.length; aIdx += 1) {
              const a = pAbs[aIdx];
              if (a.von <= tag && a.bis >= tag) { abwesend = true; break; }
            }
          }
          if (abwesend) continue;
          const da = daById.get(did);
          if (da) summe += dauerAm(tag, da);
        }
      }
      const durchschnitt = Math.round((summe / werktageGesamt) * 100) / 100;
      const eingehalten = summe <= werktageGesamt * 8;
      if (!spitze || durchschnitt > spitze.durchschnitt) spitze = { durchschnitt, eingehalten };
      continue;
    }
    const e = ausgleichPruefen(m, p, d0);
    if (!e || e.nichtVerfuegbar || typeof e.durchschnitt !== "number") continue;
    if (!spitze || e.durchschnitt > spitze.durchschnitt) spitze = { durchschnitt: e.durchschnitt, eingehalten: e.eingehalten };
  }
  return spitze && { woche: Math.round(spitze.durchschnitt * 6 * 10) / 10, grenze: 48, eingehalten: spitze.eingehalten };
}

/** Halbkreis wie in der Referenz (Prüfung, Ausgleichszeitraum): Füllung = Wert / Grenze. */
function Halbkreis({ wert, grenze, warn }) {
  const r = 96, laenge = Math.PI * r;
  const anteil = Math.max(0, Math.min(1, wert / grenze));
  return (
    <div className={`st-halb${warn ? " warn" : ""}`} role="img" aria-label={`${n1(wert)} Stunden im Schnitt pro Woche, Grenze ${grenze} Stunden`}>
      <svg width="220" height="122" viewBox="0 0 220 122" aria-hidden="true">
        <path className="spur" d="M14 112 A96 96 0 0 1 206 112" fill="none" strokeWidth="14" strokeLinecap="round" />
        <path className="wert" d="M14 112 A96 96 0 0 1 206 112" fill="none" strokeWidth="14" strokeLinecap="round"
          strokeDasharray={`${laenge * anteil} ${laenge}`} />
      </svg>
      <div aria-hidden="true"><b>{n1(wert)} h</b><small>Ø pro Woche · Grenze {grenze} h</small></div>
    </div>);
}

/** „Prüfung“: Befunde des laufenden Monats bis heute (pruefen); Ausgleichszeitraum als Halbkreis, wenn Ist-Daten da sind,
 *  sonst die Ruhezeit gegen die 28 Tage davor. */
export function PruefungKachel({ sitz, d0, gehZu, einheit = null }) {
  const m = sitz.mandant;
  const darfPruef = ansichtErlaubt(sitz, "plan.view.all");
  const gross = typeof window !== "undefined" && Array.isArray(m && m.personen) && m.personen.length > 250;
  const schluessel = `${m && m.id}|${d0}|${einheit || ""}`;
  const rechnePruefung = () => {
    const pr = (von, bis) => (einheit ? pruefenEinheit(m, einheit, von, bis) : pruefen(m, von, bis));
    const befunde = pr(`${d0.slice(0, 7)}-01`, d0);
    return {
      anzahl: befunde.length,
      verstoesse: befunde.filter((x) => x.schwere === "danger").length,
      hinweise: befunde.filter((x) => x.schwere === "warn" || x.schwere === "info").length,
      ruheJetzt: pr(addDays(d0, -27), d0).filter((x) => x.art === "ruhezeit").length,
      ruheVorher: pr(addDays(d0, -55), addDays(d0, -28)).filter((x) => x.art === "ruhezeit").length,
      ausgl: ausgleichSpitze(m, d0, einheit),
    };
  };
  const [asyncDaten, setAsyncDaten] = useState(() => ({ key: null, data: null }));
  useEffect(() => {
    if (!gross) return undefined;
    let aktiv = true;
    const t = setTimeout(() => {
      if (!aktiv) return;
      setAsyncDaten({ key: schluessel, data: rechnePruefung() });
    }, 200);
    return () => { aktiv = false; clearTimeout(t); };
  }, [gross, m, schluessel]);
  const daten = gross ? (asyncDaten.key === schluessel ? asyncDaten.data : null) : rechnePruefung();
  if (!daten) {
    return (
      <section className="st-k st-pruefung" aria-label="Prüfung">
        <Kopf icon="schild" ton="orange" titel="Prüfung" sub="Dieser Monat bis heute"
          weg={darfPruef ? () => gehZu("pruef") : undefined} wegName="Prüfung öffnen" />
        <p className="st-leise st-unten" style={{ margin: 0, fontSize: 13 }}>Befunde werden geprüft …</p>
      </section>);
  }
  const { anzahl, verstoesse, hinweise, ruheJetzt, ruheVorher, ausgl } = daten;
  return (
    <section className="st-k st-pruefung" aria-label="Prüfung">
      <Kopf icon="schild" ton="orange" titel="Prüfung" sub={ausgl ? "Ausgleichszeitraum, höchster Wert in deiner Sicht" : "Dieser Monat bis heute"}
        weg={darfPruef ? () => gehZu("pruef") : undefined} wegName="Prüfung öffnen" />
      {ausgl ? <Halbkreis wert={ausgl.woche} grenze={ausgl.grenze} warn={!ausgl.eingehalten} /> : (
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span className="st-gross">{anzahl}</span><span className="st-leise">{anzahl === 1 ? "Befund" : "Befunde"}</span>
      </div>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {verstoesse > 0 && <span className="st-pill rot">{verstoesse} {verstoesse === 1 ? "Verstoß" : "Verstöße"}</span>}
        {hinweise > 0 && <span className="st-pill gelb">{hinweise} {hinweise === 1 ? "Hinweis" : "Hinweise"}</span>}
        {anzahl === 0 && <span className="st-pill gruen"><Icon n="haken" size={12} strokeWidth={2.6} />keine Befunde</span>}
      </div>
      <p className="st-leise st-unten" style={{ margin: 0, fontSize: 13 }}>
        {ausgl ? "Befunde: dieser Monat bis heute. " : ""}Ruhezeit: {ruheJetzt} in den letzten 28 Tagen{ruheJetzt + ruheVorher > 0 ? `, davor ${ruheVorher}` : ""}.</p>
    </section>);
}

/** Nächste Lücke ab heute (sieben Tage) mit den zwei bestgeeigneten Personen aus ersatzVorschlaege (Regeln des Betriebs).
 *  Mit `einheit` (Schichtverantwortung ohne plan.edit.all) nur Personen dieser Einheit am Tag; die erste Lücke, für die es
 *  dort jemanden gibt, sonst die erste Lücke mit leerer Liste. */
export function naechsterVorschlag(m, d0, einheit = null, bereich = null) {
  let erste = null;
  for (let i = 0; i < 7; i++) {
    const d = addDays(d0, i);
    /* E-15: mit `bereich` die Lücken gegen den Bedarf dieser Einheit. */
    const bes = bereich ? besetzungEinheit(m, bereich, d) : besetzung(m, d);
    for (const luecke of Object.values(bes).filter((b) => b.soll > 0 && b.diff < 0)) {
      const personen = ersatzVorschlaege(m, d, luecke.da.id).filter((x) => x.moeglich
        && (!einheit || einheitAm(x.person, d) === einheit)).slice(0, 2);
      const v = { d, da: luecke.da, personen };
      if (personen.length || !einheit) return v;
      if (!erste) erste = v;
    }
  }
  return erste;
}

/** Einheit, auf die sich die Ersatzsuche beschränkt: null mit plan.edit.all (betriebsweit), sonst die eigene
 *  (eigeneEinheitVon, wie beim Server). */
export function vorschlagEinheit(sitz) {
  return darf(sitz, "plan.edit.all") ? null : eigeneEinheitVon(sitz) || null;
}

/** „Intelligence“ (Referenz 00): nur, wenn der Planer in diesem Betrieb wirksam ist (Freigabe, Hauptschalter, keine Pause —
 *  planerZustand) und die Sitzung planen darf. Inhalt: die nächste Lücke und die Reihung der Ersatzsuche mit Gründen. */
export function intelligenceSichtbar(sitz) {
  if (!darf(sitz, "plan.edit.unit")) return false;
  try { return planerZustand((sitz.mandant || {}).einstellungen).wirksam !== "aus"; } catch { return false; }
}
export function IntelligenceKachel({ sitz, d0, oeffneTag, gehZu, einheit = vorschlagEinheit(sitz), bereich = null }) {
  const m = sitz.mandant;
  const gross = typeof window !== "undefined" && Array.isArray(m && m.personen) && m.personen.length > 250;
  const schluessel = `${m && m.id}|${d0}|${einheit || ""}|${bereich || ""}`;
  const [asyncV, setAsyncV] = useState(() => ({ key: null, data: null }));
  useEffect(() => {
    if (!gross) return undefined;
    let aktiv = true;
    const t = setTimeout(() => {
      if (!aktiv) return;
      setAsyncV({ key: schluessel, data: naechsterVorschlag(m, d0, einheit, bereich) });
    }, 280);
    return () => { aktiv = false; clearTimeout(t); };
  }, [gross, m, schluessel]);
  const v = gross ? (asyncV.key === schluessel ? asyncV.data : undefined) : naechsterVorschlag(m, d0, einheit, bereich);
  if (v === undefined) {
    return (
      <section className="st-k st-intelligence" aria-label="Intelligence">
        <Kopf icon="stern" ton="gruen" titel="Intelligence" sub="Vorschläge werden geprüft …"
          weg={() => gehZu("plan")} wegName="Monatsplan öffnen" />
        <p className="st-leise st-unten" style={{ margin: 0, fontSize: 13 }}>Begründung nur aus deinen Regeln</p>
      </section>);
  }
  return (
    <section className="st-k st-intelligence" aria-label="Intelligence">
      <Kopf icon="stern" ton="gruen" titel="Intelligence" sub={v ? `Vorschlag für ${DOW[dow(v.d)]}, ${v.da.name}` : "Keine Lücke in den nächsten sieben Tagen"}
        weg={() => (v ? oeffneTag(v.d) : gehZu("plan"))} wegName={v ? "Tag mit Vorschlägen öffnen" : "Monatsplan öffnen"} />
      {v && v.personen.length > 0 && (<>
        <p style={{ margin: 0 }}>{v.personen.length === 1 ? "Eine Person erfüllt alle Regeln." : "Zwei Personen erfüllen alle Regeln. CENTRIC ordnet sie und nennt die Gründe."}</p>
        <div className="st-liste">
          {v.personen.map((x, i) => (
            <button key={x.person.id} type="button" className="st-eintrag" onClick={() => oeffneTag(v.d)}>
              <span className="st-ava" aria-hidden="true">{kuerzel(x.person)}</span>
              <span style={{ minWidth: 0 }}><b>{x.person.vorname} {x.person.nachname}</b><small>{(x.gruende || []).slice(0, 2).join(" · ")}</small></span>
              <span className="st-pill">Vorschlag {i + 1}</span>
            </button>))}
        </div></>)}
      {v && v.personen.length === 0 && <p className="st-leise" style={{ margin: 0 }}>{einheit ? "Niemand aus deiner Einheit verfügbar" : "Niemand verfügbar"}, der Ruhezeit und Einschränkungen einhält.</p>}
      <p className="st-leise st-unten" style={{ margin: 0, fontSize: 13 }}>Begründung nur aus deinen Regeln</p>
    </section>);
}

/** Das Raster. Ohne Planansicht (plan.view.unit) nur „Heute zu erledigen“. `einheit`: gewählter Bereich (E-15), null = alle. */
export function StartBento({ sitz, oben, d0, gehZu, oeffneTag, einheit = null, ohneBereich = false, belastbar = undefined, antraegeStand = null }) {
  /* W14 L-1: ohne eigene Einheit keine Kacheln für Bedarf und Besetzung (auch nicht betriebsweit). */
  if (ohneBereich) return (
    <div className="st-bento">
      <section className="st-k st-held" aria-label="Kein Bereich zugeordnet">
        <Kopf icon="haus" titel="Kein Bereich zugeordnet" sub={fLang(d0)} />
        <div className="st-status"><small>Status</small><b>Für heute ist dir keine Einheit zugeordnet.</b>
          <p className="leise" style={{ margin: "8px 0 0" }}>Bedarf und Besetzung zeigt die Startseite nur für deinen Bereich. Die Leitung ordnet dich einer Einheit zu.</p></div>
      </section>
      <HeuteErledigen oben={oben} antraegeStand={antraegeStand} />
    </div>);
  const lageRecht = darf(sitz, "plan.view.unit");
  const lage = !lageRecht ? null : einheit ? einheitsLage(sitz.mandant, einheit, d0) : tageslage(sitz.mandant, d0);
  const intelligence = lageRecht && intelligenceSichtbar(sitz);
  return (
    <div className={`st-bento${lageRecht ? "" : " ohne-held"}${intelligence ? " mit-intelligence" : ""}`}>
      {lageRecht && <HeuteImDienst sitz={sitz} lage={lage} d0={d0} oeffneTag={oeffneTag} gehZu={gehZu} einheit={einheit} />}
      <HeuteErledigen oben={oben} antraegeStand={antraegeStand} offeneLuecken={lage && lage.offen ? lage.offen : 0} />
      {lageRecht && <DieseWoche sitz={sitz} d0={d0} gehZu={gehZu} oeffneTag={oeffneTag} einheit={einheit} belastbar={belastbar} />}
      {intelligence && <IntelligenceKachel sitz={sitz} d0={d0} oeffneTag={oeffneTag} gehZu={gehZu} bereich={einheit} />}
      {lageRecht && <PruefungKachel sitz={sitz} d0={d0} gehZu={gehZu} einheit={einheit} />}
    </div>);
}
