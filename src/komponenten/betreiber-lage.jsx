/* ==========================================================================
   BETREIBERKONSOLE — Sicherungsstatus, Registrierung, Zugangsinventur und Protokoll-Einsicht (Betreiber, Meldungen)

   Der Server (GET /lage, server/funktionen/lage.mjs) lieferte diese Felder schon, die Konsole zeigte sie nicht:
   - `meldungen.betrieb`: Zustand der Überwachung, darunter das Alter der letzten Sicherung
     (server/lib/betrieb-lage.mjs, nur Stufe und freigegebene Zahlen);
   - `registrierung`: Tageszahlen der öffentlichen Registrierung (heute, gestern UTC) mit Warnungen
     (server/lib/registrierung-lage.mjs, keine Kennungen oder Adressen);
   - `zugangsinventur`: Zahlen der Zugangscodes ohne Person / mit Platzhalter je Raum, Betriebskennung und Rolle
     (server/lib/zugangsinventur.mjs, keine Codes, Prüfsummen, Namen oder Personenkennungen);
   - `protokoll`: die Zeilen des Betriebsprotokolls, nach Art und Ausgang gefiltert, ohne Personenbezug.
   Angezeigt wird nichts, was der Server nicht ausdrücklich freigibt: keine Zugangscodes, keine Herkunft, im Protokoll
   keine Betriebskennung; die Kennung einer Protokollzeile ist auf acht Zeichen gekürzt. Fehlende oder unvollständige
   Angaben werden als „nicht lesbar“ bzw. „unvollständig“ gezeigt (fail-closed, nie als 0). Nur vorhandene Bausteine
   und Tokens.
   ========================================================================== */
import { useState, useEffect } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Leer, Pill, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { zahl } from "../lib/format.js";

const NAMEN = { sperre: "Raumsperre", ablage: "Ablage", platz: "Plattenplatz", sicherung: "Sicherung", loeschlauf: "Löschlauf",
  loeschbuch: "Löschbuch",
  fehler: "Fehlerhäufung", anmeldebremse: "Anmeldeflut", planer: "Planungsrechnung", zustellung: "Zustellung",
  bestandgroesse: "Bestandsgröße", kapazitaet: "Kapazität", schluessel: "Schlüsselepoche", zustand: "Zustandsverzeichnis",
  widerrufbuch: "Widerrufbuch", kontowiderrufbuch: "Konto-Widerrufbuch", widerrufbuchsicherung: "Sicherung der Widerrufbücher",
  op09zustellung: "OP-09 · Zustellreferenz und Versandstatus prüfen",
  "ki-pilotbudget": "KI-Pilotbudget",
  umgebung: "Umgebung", verwalter: "Verwalterzugang", zugangseintraege: "Zugangseinträge" };
export const pruefName = (k) => NAMEN[k] || k;

const ART = { anmelden: "Anmeldung", demo: "Demo", einrichten: "Einrichtung", schreiben: "Speichern", zustellen: "Zustellung",
  sicherung: "Sicherung", zugaenge: "Zugänge", starten: "Selbststart", fehler: "Fehler", registrierung: "Registrierung",
  verifizieren: "Bestätigung", kontakt: "Kontakt", lohnfreigabe: "Lohnfreigabe", info: "Altplan-Upload", ki: "KI-Gateway" };
export const artName = (a) => ART[a] || a;

export const TAGE = [["1", "Letzter Tag"], ["7", "Letzte 7 Tage"], ["30", "Letzte 30 Tage"]];

const ton = (stufe) => (stufe === "kritisch" ? "danger" : stufe === "warnung" ? "warn" : "ok");
const ausgangTon = (a) => (/fehler|kritisch/.test(a) ? "danger" : /abgewiesen|gebremst|gesperrt/.test(a) ? "warn" : undefined);
const zeitText = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) : "—";
};
const dezimal = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
const zeile = () => ({ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center", padding: "10px var(--pad-x)",
  borderTop: `1px solid ${C.line}`, fontSize: 13.5, overflowWrap: "anywhere" });
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ganzzahl = (v) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const RAUM_MUSTER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const BETRIEB_MUSTER = /^(?:#\d{1,6}|[A-Za-z0-9][A-Za-z0-9_-]{0,79})$/;
const ROLLE_MUSTER = /^[a-z]{2,24}$/;

const REG_WARNUNGEN = {
  "testbetriebe-grenze-erreicht": "Tagesgrenze der Konto-Testbetriebe erreicht",
  "testbetriebe-nahe-grenze": "Konto-Testbetriebe nahe Tagesgrenze",
  "registrierung-viele-gebremst": "Viele gebremste Registrierungen (429)",
  "registrierung-fehler": "Gehäufte Registrierungsfehler",
};

const ROLLEN_NAMEN = {
  leitung: "Leitung",
  planer: "Planung",
  subplaner: "Sub-Planung",
  mitarbeiter: "Beschäftigte",
  betriebsrat: "Betriebsrat",
  betreiber: "Betreiber",
  unbekannt: "Unbekannt",
};

/** Der Satz zu einer Prüfung — nur aus den Zahlen und festen Texten, die der Server freigibt. */
export function pruefDetail(p) {
  if (!p) return "";
  if (p.kennung === "sicherung") {
    if (typeof p.alterStunden === "number") return `Letzte erfolgreiche Sicherung vor ${dezimal(p.alterStunden)} Stunden`;
    return p.text || "Kein Sicherungsstand bekannt";
  }
  const teile = [];
  if (typeof p.alterStunden === "number") teile.push(`letzter Lauf vor ${dezimal(p.alterStunden)} Stunden`);
  if (typeof p.freiProzent === "number") teile.push(`${dezimal(p.freiProzent)} % frei`);
  if (typeof p.freiMb === "number") teile.push(`${p.freiMb} MB frei`);
  if (typeof p.fehler === "number" && p.fehler > 0) teile.push(`${p.fehler} Fehler`);
  if (typeof p.haengend === "number" && p.haengend > 0) teile.push(`${p.haengend} hängend`);
  if (p.text) teile.push(p.text);
  return teile.join(", ");
}

/** Karte „Betriebszustand und Sicherung“ (ohne Zustand, prüfbar ohne Server). */
export function BetriebszustandKarte({ b }) {
  if (!b || !Array.isArray(b.pruefungen)) return null;
  const rang = { kritisch: 0, warnung: 1, ok: 2 };
  const pruefungen = b.pruefungen.filter((p) => p && typeof p === "object" && typeof p.kennung === "string");
  const sicherung = pruefungen.find((p) => p.kennung === "sicherung");
  const uebrige = pruefungen.filter((p) => p.kennung !== "sicherung").sort((x, y) => (rang[x.stufe] ?? 1) - (rang[y.stufe] ?? 1) || x.kennung.localeCompare(y.kennung));
  const zeilen = (liste) => liste.map((p) => (
    <div key={p.kennung} style={zeile()}>
      <Pill size="sm" tone={ton(p.stufe)}>{p.stufe}</Pill>
      <span style={{ fontWeight: 600 }}>{pruefName(p.kennung)}</span>
      {pruefDetail(p) && <span style={{ color: C.dim }}>{pruefDetail(p)}</span>}
    </div>));
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={b.zeit ? <span style={{ fontSize: 12, color: C.dim }}>{`Stand ${zeitText(b.zeit)}`}</span> : null}>
        Betriebszustand und Sicherung</CardHead>
      <div style={zeile()}>
        <Pill size="sm" tone={ton(b.stufe)}>{b.stufe}</Pill>
        <span style={{ fontWeight: 600 }}>Gesamtzustand</span>
      </div>
      {sicherung && zeilen([sicherung])}
      {zeilen(uebrige)}
      <div style={{ ...zeile(), color: C.dim }}>
        Die Sicherung außer Haus läuft auf dem Server; hier steht nur ihr gemeldeter Stand. Ein Ausfall des Servers selbst wird
        von innen nicht gemeldet.
      </div>
    </Card>);
}

/** Arten und Ausgänge aus den Zählern der Lage (`art:ausgang` → Anzahl). */
export function filterOptionen(zaehl, art) {
  const arten = new Set();
  const ausgaenge = new Set();
  for (const k of Object.keys(zaehl || {})) {
    const [a, ...rest] = k.split(":");
    arten.add(a);
    if (!art || a === art) ausgaenge.add(rest.join(":"));
  }
  return { arten: [...arten].sort(), ausgaenge: [...ausgaenge].filter(Boolean).sort() };
}

/** Protokoll-Einsicht (ohne Zustand, prüfbar ohne Server). `d` ist die Antwort von GET /lage. */
export function ProtokollInhalt({ d, tage, art, ausgang, setze, laeuft }) {
  const o = filterOptionen(d && d.zaehl, art);
  const p = { treffer: Number(d?.protokoll?.treffer) || 0, zeilen: Array.isArray(d?.protokoll?.zeilen) ? d.protokoll.zeilen.filter((z) => z && typeof z === "object") : [] };
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead>Protokoll-Einsicht</CardHead>
      <div style={{ ...zeile(), alignItems: "flex-end" }}>
        <label style={{ display: "grid", gap: 4, fontSize: 12.5, color: C.dim }}>Zeitraum
          <Sel aria-label="Zeitraum des Protokolls" value={String(tage)} disabled={laeuft}
            onChange={(e) => setze({ tage: Number(e.target.value) })}>
            {TAGE.map(([w, t]) => <option key={w} value={w}>{t}</option>)}</Sel></label>
        <label style={{ display: "grid", gap: 4, fontSize: 12.5, color: C.dim }}>Art
          <Sel aria-label="Art der Protokollzeilen" value={art} disabled={laeuft}
            onChange={(e) => setze({ art: e.target.value, ausgang: "" })}>
            <option value="">Alle Arten</option>
            {o.arten.map((a) => <option key={a} value={a}>{artName(a)}</option>)}</Sel></label>
        <label style={{ display: "grid", gap: 4, fontSize: 12.5, color: C.dim }}>Ausgang
          <Sel aria-label="Ausgang der Protokollzeilen" value={ausgang} disabled={laeuft}
            onChange={(e) => setze({ ausgang: e.target.value })}>
            <option value="">Alle Ausgänge</option>
            {o.ausgaenge.map((a) => <option key={a} value={a}>{a}</option>)}</Sel></label>
        {(art || ausgang) && <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => setze({ art: "", ausgang: "" })}>Filter zurücksetzen</Btn>}
      </div>
      <div style={{ ...zeile(), color: C.dim }} role="status">
        {p.treffer === 0 ? "Keine Zeilen im gewählten Zeitraum."
          : `${p.treffer} ${p.treffer === 1 ? "Zeile" : "Zeilen"}${p.zeilen.length < p.treffer ? `, die neuesten ${p.zeilen.length} werden gezeigt` : ""}.`}
      </div>
      {p.zeilen.map((z, i) => (
        <div key={`${z.zeit}-${i}`} style={zeile()}>
          <span style={{ color: C.dim, whiteSpace: "nowrap" }}>{zeitText(z.zeit)}</span>
          <Pill size="sm">{artName(z.art)}</Pill>
          {z.ausgang && <Pill size="sm" tone={ausgangTon(z.ausgang)}>{z.ausgang}</Pill>}
          {z.rolle && <span style={{ color: C.dim }}>{z.rolle}</span>}
          {z.weg && <span style={{ color: C.dim }}>{z.weg}</span>}
          {z.zusatz && <span>{z.zusatz}</span>}
          {z.kennung && <span style={{ color: C.dimmer }} title="gekürzte Prüfsumme, keine Adresse">{`Kennung ${z.kennung}`}</span>}
        </div>))}
      <div style={{ ...zeile(), color: C.dim }}>
        Ohne Personenbezug: keine Namen, Adressen, Zugangscodes oder Arbeitszeiten. Kennungen sind gekürzte Prüfsummen.
      </div>
    </Card>);
}

/** Karte „Öffentliche Registrierung“ (ohne Zustand, prüfbar ohne Server). Fail-closed bei fehlenden Feldern. */
export function RegistrierungKarte({ eintraege }) {
  const gueltigListe = Array.isArray(eintraege) && eintraege.length > 0;
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<span style={{ fontSize: 12, color: C.dim }}>UTC-Tageszahlen</span>}>
        Öffentliche Registrierung</CardHead>
      {!gueltigListe ? (
        <div style={zeile()} role="status">
          <Pill size="sm" tone="warn">nicht lesbar</Pill>
          <span style={{ color: C.dim }}>Registrierungsdaten nicht verfügbar.</span>
        </div>
      ) : eintraege.map((e, i) => {
        const tag = istObjekt(e) && typeof e.tag === "string" && TAG_MUSTER.test(e.tag) ? e.tag : "—";
        if (!istObjekt(e) || e.fehler) {
          return (
            <div key={`${tag}-${i}`} style={zeile()}>
              <span style={{ fontWeight: 600, ...NUM }}>{tag}</span>
              <Pill size="sm" tone="warn">nicht lesbar</Pill>
              <span style={{ color: C.dim }}>Tageswerte konnten nicht gelesen werden.</span>
            </div>);
        }
        const reg = istObjekt(e.registrierung) ? e.registrierung : null;
        const ver = istObjekt(e.verifizieren) ? e.verifizieren : null;
        const tb = istObjekt(e.testbetriebe) ? e.testbetriebe : null;
        const rOk = reg ? ganzzahl(reg.erfolg) : null;
        const rGebr = reg ? ganzzahl(reg.gebremst) : null;
        const rFehl = reg ? ganzzahl(reg.fehler) : null;
        const vOk = ver ? ganzzahl(ver.erfolg) : null;
        const vGebr = ver ? ganzzahl(ver.gebremst) : null;
        const vAbg = ver ? ganzzahl(ver.abgewiesen) : null;
        const tAng = tb ? ganzzahl(tb.angelegt) : null;
        const tGr = tb ? ganzzahl(tb.grenze) : null;
        const tAbg = tb ? ganzzahl(tb.tagesgrenzeAbgewiesen) : null;
        const warnungen = Array.isArray(e.warnungen) ? e.warnungen : null;
        const vollstaendig = rOk !== null && rGebr !== null && rFehl !== null
          && vOk !== null && vGebr !== null && vAbg !== null
          && tAng !== null && tGr !== null && tAbg !== null
          && typeof e.gedeckelt === "boolean"
          && warnungen !== null;
        if (!vollstaendig) {
          return (
            <div key={`${tag}-${i}`} style={zeile()}>
              <span style={{ fontWeight: 600, ...NUM }}>{tag}</span>
              <Pill size="sm" tone="warn">unvollständig</Pill>
              <span style={{ color: C.dim }}>Tageswerte unvollständig oder nicht lesbar.</span>
            </div>);
        }
        const gedeckelt = e.gedeckelt === true;
        return (
          <div key={`${tag}-${i}`} style={zeile()}>
            <span style={{ fontWeight: 600, ...NUM }}>{tag}</span>
            {warnungen.length === 0 && !gedeckelt && <Pill size="sm" tone="ok">ok</Pill>}
            {gedeckelt && <Pill size="sm" tone="warn">gezählt bis zum Deckel</Pill>}
            {warnungen.map((w, wi) => (
              <Pill key={wi} size="sm" tone="warn">
                {typeof w === "string" && Object.hasOwn(REG_WARNUNGEN, w) ? REG_WARNUNGEN[w] : "Weitere Warnung"}
              </Pill>))}
            <span style={{ color: C.dim, ...NUM }}>
              {`Registrierungen: ${zahl(rOk)} ok, ${zahl(rGebr)} gebremst (429), ${zahl(rFehl)} Fehler`}
            </span>
            <span style={{ color: C.dim, ...NUM }}>
              {`Bestätigungen: ${zahl(vOk)} ok, ${zahl(vGebr)} gebremst, ${zahl(vAbg)} abgewiesen`}
            </span>
            <span style={{ color: C.dim, ...NUM }}>
              {`Konto-Testbetriebe: ${zahl(tAng)}/${zahl(tGr)}, ${zahl(tAbg)} an der Grenze abgewiesen`}
            </span>
          </div>);
      })}
      <div style={{ ...zeile(), color: C.dim }}>
        Nur Tageszahlen (UTC) ohne Kennungen, Adressen oder Namen.
      </div>
    </Card>);
}

/** Karte „Zugangsinventur“ (ohne Zustand, prüfbar ohne Server). Fail-closed bei fehlenden Feldern. */
export function ZugangsinventurKarte({ inventur }) {
  const stand = istObjekt(inventur) && typeof inventur.stand === "string" ? zeitText(inventur.stand) : null;
  const lesbar = istObjekt(inventur) && !inventur.fehler;
  const s = lesbar && istObjekt(inventur.summe) ? inventur.summe : null;
  const a = lesbar && istObjekt(inventur.ausgenommen) ? inventur.ausgenommen : null;
  const betriebe = lesbar && Array.isArray(inventur.betriebe) ? inventur.betriebe : null;
  const sOhne = s ? ganzzahl(s.ohnePerson) : null;
  const sMit = s ? ganzzahl(s.mitPerson) : null;
  const sPlatz = s ? ganzzahl(s.mitPlatzhalter) : null;
  const sErst = s ? ganzzahl(s.erstanmeldung) : null;
  const sFaellig = s ? (s.uebergangFaellig === undefined ? null : ganzzahl(s.uebergangFaellig)) : null;
  const sFaelligOk = s && (s.uebergangFaellig === undefined || sFaellig !== null);
  const aDemo = a ? ganzzahl(a.demo) : null;
  const aGesp = a ? ganzzahl(a.gesperrt) : null;
  const aAbg = a ? ganzzahl(a.abgelaufen) : null;
  const aBetr = a ? ganzzahl(a.betreiber) : null;
  const aSich = a ? ganzzahl(a.sicherung) : null;
  const aUnl = a ? ganzzahl(a.unlesbar) : null;
  const vollstaendig = lesbar
    && sOhne !== null && sMit !== null && sPlatz !== null && sErst !== null && sFaelligOk
    && aDemo !== null && aGesp !== null && aAbg !== null && aBetr !== null && aSich !== null && aUnl !== null
    && betriebe !== null;
  const gemeinsamGesamt = vollstaendig ? sOhne + sPlatz : 0;

  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={stand && stand !== "—" ? <span style={{ fontSize: 12, color: C.dim }}>{`Stand ${stand}`}</span> : null}>
        Zugangsinventur</CardHead>
      {!lesbar ? (
        <div style={zeile()} role="status">
          <Pill size="sm" tone="warn">nicht lesbar</Pill>
          <span style={{ color: C.dim }}>Zugangsinventur nicht verfügbar.</span>
        </div>
      ) : !vollstaendig ? (
        <div style={zeile()} role="status">
          <Pill size="sm" tone="warn">unvollständig</Pill>
          <span style={{ color: C.dim }}>Zugangsinventur unvollständig oder nicht lesbar.</span>
        </div>
      ) : (<>
        <div style={zeile()}>
          {sFaellig !== null && sFaellig > 0
            ? <Pill size="sm" tone="warn">{`${zahl(sFaellig)} Übergang fällig`}</Pill>
            : gemeinsamGesamt > 0
              ? <Pill size="sm" tone="warn">{`${zahl(gemeinsamGesamt)} gemeinsam nutzbar`}</Pill>
              : aUnl > 0
                ? <Pill size="sm" tone="warn">{`${zahl(aUnl)} unlesbar`}</Pill>
                : <Pill size="sm" tone="ok">ok</Pill>}
          <span style={{ fontWeight: 600 }}>Gesamt</span>
          <span style={{ color: C.dim, ...NUM }}>
            {`Ohne Person: ${zahl(sOhne)}, Platzhalter: ${zahl(sPlatz)}, mit Person: ${zahl(sMit)}, Erstanmeldung offen: ${zahl(sErst)}`}
          </span>
        </div>
        <div style={{ ...zeile(), color: C.dim, ...NUM }}>
          {`Ausgenommen: Demo ${zahl(aDemo)}, gesperrt ${zahl(aGesp)}, abgelaufen ${zahl(aAbg)}, Betreiber ${zahl(aBetr)}, Sicherung ${zahl(aSich)}, unlesbar ${zahl(aUnl)}`}
        </div>
        {betriebe.length === 0 ? (
          <div style={{ ...zeile(), color: C.dim }}>Keine aktiven Betriebszugänge gezählt.</div>
        ) : betriebe.map((b, i) => {
          if (!istObjekt(b)) {
            return (
              <div key={`unvollst-${i}`} style={zeile()}>
                <Pill size="sm" tone="warn">unvollständig</Pill>
                <span style={{ color: C.dim }}>Betriebseintrag unvollständig oder nicht lesbar.</span>
              </div>);
          }
          const bOhne = ganzzahl(b.ohnePerson);
          const bMit = ganzzahl(b.mitPerson);
          const bPlatz = ganzzahl(b.mitPlatzhalter);
          const bErst = ganzzahl(b.erstanmeldung);
          const raum = typeof b.raum === "string" && RAUM_MUSTER.test(b.raum) ? b.raum : "—";
          const betrieb = typeof b.betrieb === "string" && BETRIEB_MUSTER.test(b.betrieb) ? b.betrieb : "—";
          const rollenObj = istObjekt(b.rollen) ? b.rollen : null;
          let rollenOk = rollenObj !== null;
          const rollenTexte = [];
          if (rollenObj) {
            for (const [r, w] of Object.entries(rollenObj).sort(([x], [y]) => x.localeCompare(y))) {
              if (!ROLLE_MUSTER.test(r) || !istObjekt(w)) { rollenOk = false; break; }
              const ro = ganzzahl(w.ohnePerson);
              const rm = ganzzahl(w.mitPerson);
              const rp = ganzzahl(w.mitPlatzhalter);
              if (ro === null || rm === null || rp === null) { rollenOk = false; break; }
              const teile = [];
              if (ro > 0) teile.push(`${zahl(ro)} ohne`);
              if (rp > 0) teile.push(`${zahl(rp)} Platzhalter`);
              if (rm > 0) teile.push(`${zahl(rm)} mit`);
              if (teile.length) {
                const name = Object.hasOwn(ROLLEN_NAMEN, r) ? ROLLEN_NAMEN[r] : "Unbekannt";
                rollenTexte.push(`${name}: ${teile.join(", ")}`);
              }
            }
          }
          const ue = b.uebergang;
          const ueGueltig = istObjekt(ue) && typeof ue.tag === "number" && Number.isInteger(ue.tag) && ue.tag >= 1
            && typeof ue.faellig === "boolean";
          const ueFehler = ue !== undefined && !ueGueltig;
          if (bOhne === null || bMit === null || bPlatz === null || bErst === null || !rollenOk || raum === "—" || betrieb === "—") {
            return (
              <div key={`${raum}-${betrieb}-${i}`} style={zeile()}>
                <Pill size="sm" tone="warn">unvollständig</Pill>
                <span style={{ color: C.dim }}>Betriebseintrag unvollständig oder nicht lesbar.</span>
              </div>);
          }
          const gemeinsam = bOhne + bPlatz;
          return (
            <div key={`${raum}-${betrieb}-${i}`} style={zeile()}>
              <span style={{ fontWeight: 600, ...NUM }}>{`${raum} / ${betrieb}`}</span>
              {ueGueltig && (
                <Pill size="sm" tone={ue.faellig ? "warn" : undefined}>
                  {ue.faellig ? `Übergang Tag ${zahl(ue.tag)} (fällig)` : `Übergang Tag ${zahl(ue.tag)}`}
                </Pill>)}
              {ueFehler && <Pill size="sm" tone="warn">Übergang unvollständig</Pill>}
              {!ueGueltig && !ueFehler && gemeinsam > 0 && <Pill size="sm" tone="warn">{`${zahl(gemeinsam)} gemeinsam`}</Pill>}
              <span style={{ color: C.dim, ...NUM }}>
                {`ohne Person ${zahl(bOhne)}, Platzhalter ${zahl(bPlatz)}, mit Person ${zahl(bMit)}, Erstanmeldung ${zahl(bErst)}`}
              </span>
              {rollenTexte.length > 0 && (
                <span style={{ color: C.dimmer, ...NUM }}>{rollenTexte.join(" · ")}</span>)}
            </div>);
        })}
      </>)}
      <div style={{ ...zeile(), color: C.dim }}>
        Nur Zahlen der Zugangscodes je Raum, Betriebskennung und Rolle — keine Codes, Prüfsummen, Namen oder Personenkennungen.
      </div>
    </Card>);
}

/** Karte „Tarif-Durchsetzung (Shadow-Telemetrie)“ aus GET /lage.tarifShadow (fail-closed, PII-frei). */
export function TarifShadowKarte({ shadow }) {
  const gueltig = istObjekt(shadow)
    && (shadow.durchsetzung === "aus" || shadow.durchsetzung === "protokoll" || shadow.durchsetzung === "strikt")
    && typeof shadow.befundeImFenster === "boolean"
    && ganzzahl(shadow.gesamt) !== null
    && istObjekt(shadow.prozessZaehler)
    && ganzzahl(shadow.prozessZaehler.gesamt) !== null;
  const modusTon = gueltig ? (shadow.durchsetzung === "strikt" ? "ok" : shadow.durchsetzung === "aus" ? "warn" : undefined) : "warn";
  const topListe = (arr, feld) => (Array.isArray(arr) ? arr : [])
    .filter((x) => istObjekt(x) && typeof x[feld] === "string" && /^[A-Za-z0-9_:/-]{1,60}$/.test(x[feld]) && ganzzahl(x.anzahl) !== null)
    .slice(0, 6)
    .map((x) => `${x[feld]} (${zahl(x.anzahl)})`);
  const nachFunktion = gueltig ? topListe(shadow.nachFunktion, "funktionsNr") : [];
  const nachCode = gueltig ? topListe(shadow.nachCode, "code") : [];
  const nachTarif = gueltig ? topListe(shadow.prozessZaehler.nachTarif, "tarif") : [];
  const nachWeg = gueltig ? topListe(shadow.nachWeg, "weg") : [];

  const striktRoh = gueltig ? shadow.striktAbgewiesen : undefined;
  const zeigeStrikt = gueltig && (striktRoh !== undefined || shadow.durchsetzung === "strikt");
  const striktGueltig = istObjekt(striktRoh)
    && ganzzahl(striktRoh.gesamt) !== null
    && istObjekt(striktRoh.prozessZaehler)
    && ganzzahl(striktRoh.prozessZaehler.gesamt) !== null;
  const striktHatSperren = striktGueltig && (striktRoh.gesamt > 0 || striktRoh.prozessZaehler.gesamt > 0);
  const striktUnklar = zeigeStrikt && !striktGueltig;
  const sNachFunktion = striktGueltig ? topListe(striktRoh.nachFunktion, "funktionsNr") : [];
  const sNachCode = striktGueltig ? topListe(striktRoh.nachCode, "code") : [];
  const sNachTarif = striktGueltig ? topListe(striktRoh.prozessZaehler.nachTarif, "tarif") : [];
  const sNachWeg = striktGueltig ? topListe(striktRoh.nachWeg, "weg") : [];
  const sNachRolle = striktGueltig ? topListe(striktRoh.nachRolle, "rolle") : [];
  const shadowTon = gueltig && (shadow.befundeImFenster || striktHatSperren || (shadow.durchsetzung === "strikt" && striktUnklar)) ? "warn" : "ok";
  const shadowLabel = gueltig && shadow.befundeImFenster
    ? "Befunde offen"
    : striktHatSperren
      ? "Shadow: 0, 403 aktiv"
      : (gueltig && shadow.durchsetzung === "strikt" && striktUnklar)
        ? "Shadow: 0, 403 unklar"
        : "0 Befunde";

  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={gueltig ? <Pill size="sm" tone={modusTon}>{`Modus ${shadow.durchsetzung}`}</Pill> : null}>
        Tarif-Durchsetzung (Shadow)</CardHead>
      {!gueltig ? (
        <div style={zeile()} role="status">
          <Pill size="sm" tone="warn">nicht lesbar</Pill>
          <span style={{ color: C.dim }}>Tarif-Shadow-Daten nicht verfügbar.</span>
        </div>
      ) : (<>
        <div style={zeile()} role="status">
          <Pill size="sm" tone={shadowTon}>{shadowLabel}</Pill>
          <span style={{ color: C.dim, ...NUM }}>
            {`Protokollfenster: ${zahl(shadow.gesamt)}, seit Neustart: ${zahl(shadow.prozessZaehler.gesamt)}`}
          </span>
          {typeof shadow.letztesEreignis === "string" && shadow.letztesEreignis && (
            <span style={{ color: C.dimmer }}>{`Zuletzt ${zeitText(shadow.letztesEreignis)}`}</span>
          )}
        </div>
        {(nachFunktion.length > 0 || nachCode.length > 0 || nachTarif.length > 0 || nachWeg.length > 0) && (
          <div style={{ ...zeile(), color: C.dim, ...NUM }}>
            {nachFunktion.length > 0 && <span>{`Funktionen: ${nachFunktion.join(", ")}`}</span>}
            {nachCode.length > 0 && <span>{`Codes: ${nachCode.join(", ")}`}</span>}
            {nachTarif.length > 0 && <span>{`Tarife (Prozess): ${nachTarif.join(", ")}`}</span>}
            {nachWeg.length > 0 && <span>{`Pfade: ${nachWeg.join(", ")}`}</span>}
          </div>
        )}
        {zeigeStrikt && (striktGueltig ? (<>
          <div style={zeile()} role="status">
            <Pill size="sm" tone={striktHatSperren ? "warn" : "ok"}>
              {striktHatSperren ? "403 abgewiesen" : "0 Abweisungen (403)"}
            </Pill>
            <span style={{ color: C.dim, ...NUM }}>
              {`Strikt-Abweisungen (403) — Protokollfenster: ${zahl(striktRoh.gesamt)}, seit Neustart: ${zahl(striktRoh.prozessZaehler.gesamt)}`}
            </span>
            {typeof striktRoh.letztesEreignis === "string" && striktRoh.letztesEreignis && (
              <span style={{ color: C.dimmer }}>{`Zuletzt ${zeitText(striktRoh.letztesEreignis)}`}</span>
            )}
          </div>
          {(sNachFunktion.length > 0 || sNachCode.length > 0 || sNachTarif.length > 0 || sNachWeg.length > 0 || sNachRolle.length > 0) && (
            <div style={{ ...zeile(), color: C.dim, ...NUM }}>
              {sNachFunktion.length > 0 && <span>{`Funktionen (403): ${sNachFunktion.join(", ")}`}</span>}
              {sNachCode.length > 0 && <span>{`Codes (403): ${sNachCode.join(", ")}`}</span>}
              {sNachTarif.length > 0 && <span>{`Tarife (403, Prozess): ${sNachTarif.join(", ")}`}</span>}
              {sNachWeg.length > 0 && <span>{`Pfade (403): ${sNachWeg.join(", ")}`}</span>}
              {sNachRolle.length > 0 && <span>{`Rollen (403): ${sNachRolle.join(", ")}`}</span>}
            </div>
          )}
        </>) : (
          <div style={zeile()} role="status">
            <Pill size="sm" tone="warn">nicht lesbar</Pill>
            <span style={{ color: C.dim }}>Strikt-Abweisungen (403) nicht verfügbar.</span>
          </div>
        ))}
      </>)}
      <div style={{ ...zeile(), color: C.dim }}>
        Aggregiert ohne Personen- oder Mandantenbezug. Lese-Pfade erscheinen nicht im dauerhaften Protokoll; der Prozesszähler gilt seit dem letzten Neustart.
      </div>
    </Card>);
}

/** Zusammenfassung der Lage-Karten aus GET /lage (ohne Zustand, prüfbar ohne Server). */
export function BetreiberLageInhalt({ d, tage, art, ausgang, setze, laeuft }) {
  return (<>
    <RegistrierungKarte eintraege={d && d.registrierung} />
    <ZugangsinventurKarte inventur={d && d.zugangsinventur} />
    <TarifShadowKarte shadow={d && d.tarifShadow} />
    <ProtokollInhalt d={d} tage={tage} art={art} ausgang={ausgang} setze={setze} laeuft={laeuft} />
  </>);
}

/** Protokoll-Einsicht mit Laden und Filter, ergänzt um Registrierung und Zugangsinventur aus GET /lage. */
export function BetreiberProtokoll({ laden = SP.lageProtokoll }) {
  const [f, setF] = useState({ tage: 7, art: "", ausgang: "" });
  const [d, setD] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(true);
  useEffect(() => {
    let weg = false;
    setLaeuft(true); setFehler(null);
    laden({ ...f, zeilen: 100 })
      .then((x) => { if (!weg) setD(x); })
      .catch((e) => { if (!weg) setFehler((e && e.message) || "Das Protokoll konnte nicht geladen werden."); })
      .finally(() => { if (!weg) setLaeuft(false); });
    return () => { weg = true; };
  }, [f.tage, f.art, f.ausgang]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (<>
    {fehler && <div role="alert" style={{ color: C.danger, marginBottom: 12, fontSize: 13.5 }}>{fehler}</div>}
    {d ? <BetreiberLageInhalt d={d} laeuft={laeuft} setze={(x) => setF((alt) => ({ ...alt, ...x }))} {...f} />
      : !fehler && <Leer titel="Das Protokoll wird geladen." />}
  </>);
}
