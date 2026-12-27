/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { gestaltung, monateZwischen, lagetext } from "../preisgestaltung.js";
import { useState } from "react";
import { Card, CardHead, Lab, Field, Inp, Btn, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { eur } from "../lib/format.js";
import { fDatum, heute } from "../lib/datum.js";
import { ROLLEN, ROLLEN_VORGABE } from "../lib/rollen.js";
import {
  preisversion,
  preisversionFuer,
  tarifImMonat,
  tarifVon,
  inklusivPaketeVon,
  inklusivPaketeAuswaehlen,
} from "../../server/lib/preise.mjs";
import { paketVon } from "../stufen.js";
import {
  PAKET_FREIGABEN,
  abrechnungsGrund,
  folgemonatsanfang,
  kanonischesPaket,
  paketBuchbar,
  paketGekuendigtZum,
  pilotImZeitraum,
} from "../../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";
import "../crystal15/betreiber-mobil.css";

/* ==========================================================================
   PREISGESTALTUNG — was jenseits der drei Tarifstufen vereinbart wurde

   Drei Dinge, die verschieden genug sind, um getrennt zu bleiben: ein
   fester Betrag statt der Tarifrechnung, eine befristet kostenlose Zeit,
   und einzelne Monate, in denen nicht abgerechnet wird.

   Alle drei greifen sofort und wirken auf jede künftige Rechnung. Deshalb
   steht neben jedem Feld, was es bedeutet — und deshalb zeigt der Kopf
   dieser Karte immer, was der Tarif ergeben hätte.
   ========================================================================== */
/**
 * Der Monatsletzte, n Monate nach dem angegebenen Tag.
 *
 * „Ein Monat kostenlos" endet nicht am 14. September, sondern am 30. Ein
 * halber Abrechnungsmonat ist eine Rechnung, die niemand erklären kann.
 */
function monatsende(isoTag, n) {
  const [j, mo] = String(isoTag).slice(0, 10).split("-").map(Number);
  const ziel = new Date(Date.UTC(j, mo - 1 + n + 1, 0));   // Tag 0 = letzter des Vormonats
  return ziel.toISOString().slice(0, 10);
}

export function Preisgestaltung({ m, p, akt }) {
  const g = gestaltung(m);
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [grund, setGrund] = useState("");

  const sonder = !!g.sonderpreis;
  const heuteTag = heute();
  const laufenderMonat = heuteTag.slice(0, 7);
  const wirksamAb = folgemonatsanfang(heuteTag);
  const wirkungsMonat = wirksamAb.slice(0, 7);
  const pv = preisversion(preisversionFuer(m, wirkungsMonat));
  const tarifInfo = tarifVon(pv, m ? tarifImMonat(m, laufenderMonat) : undefined);
  const maxInkl = tarifInfo && tarifInfo.paketeInklusive > 0 ? tarifInfo.paketeInklusive : 0;
  const hatInklusiv = maxInkl > 0;
  const paketPreis = (id) => (Object.hasOwn(pv.pakete, id) ? pv.pakete[id] : pv.pakete[kanonischesPaket(id)]);
  const gebuchtePakete = (() => {
    const aus = [];
    const gesehen = new Set();
    for (const roh of (Array.isArray(m && m.pakete) ? m.pakete : [])) {
      if (typeof roh !== "string" || roh === "" || roh === "kern") continue;
      const kId = kanonischesPaket(roh);
      const zielId = Object.hasOwn(pv.pakete, kId) ? kId : (Object.hasOwn(pv.pakete, roh) ? roh : "");
      if (!zielId || gesehen.has(kId) || paketGekuendigtZum(m, roh, wirksamAb)) continue;
      gesehen.add(kId);
      aus.push(zielId);
    }
    return aus;
  })();
  const hatAbrechnungsgruende = !!(
    (Array.isArray(m && m.paketZustimmungen) && m.paketZustimmungen.length > 0)
    || (Array.isArray(m && m.paketGrundlage) && m.paketGrundlage.length > 0)
    || pilotImZeitraum(m, wirksamAb)
  );
  const berechenbar = (id) => {
    if (pilotImZeitraum(m, wirksamAb)) return false;
    if (!paketBuchbar(id, BRANCHENMODULE, PAKET_FREIGABEN)) return false;
    if (!hatAbrechnungsgruende) return true;
    return abrechnungsGrund(m, id, wirksamAb, paketPreis(id)) !== null;
  };
  const gespeicherteAuswahl = inklusivPaketeVon(m);
  const wahlAktiv = Array.isArray(gespeicherteAuswahl)
    ? [...new Set(gespeicherteAuswahl.map((id) => kanonischesPaket(id)))].slice(0, maxInkl)
    : [];
  const auswahlAuto = hatInklusiv
    ? inklusivPaketeAuswaehlen(pv, gebuchtePakete, { inklPakete: maxInkl, berechenbar })
    : null;
  const auswahlIst = hatInklusiv
    ? inklusivPaketeAuswaehlen(pv, gebuchtePakete, { inklPakete: maxInkl, berechenbar, inklusivPakete: wahlAktiv.length ? wahlAktiv : null })
    : null;
  const paketName = (id) => (paketVon(id)?.name || id);
  const istEnthalten = (id) => !!(auswahlIst && auswahlIst.enthalten.includes(id));
  const enthaeltQuelle = (id) => (pv.paketEnthaelt && Object.keys(pv.paketEnthaelt).find((x) => gebuchtePakete.includes(x) && berechenbar(x) && (pv.paketEnthaelt[x] || []).includes(id))) || "klinik";
  const slotWerte = Array.from({ length: maxInkl }, (_, idx) => wahlAktiv[idx] || "");
  const setzeInklusivSlot = (idx, wert) => {
    const neuSlots = [...slotWerte];
    neuSlots[idx] = wert;
    const bereinigt = [];
    for (const id of neuSlots) {
      if (id && !bereinigt.includes(id) && gebuchtePakete.includes(id) && !istEnthalten(id)) bereinigt.push(id);
    }
    akt.setzeGestaltung(m.id, "inklusivPakete", bereinigt.length ? bereinigt : null);
  };
  const differenzVsAuto = auswahlIst && auswahlAuto ? Math.round((auswahlIst.summe - auswahlAuto.summe) * 100) / 100 : 0;
  const modusText = !auswahlIst
    ? ""
    : auswahlIst.gewuenscht.length === 0
      ? "Automatisch (teuerste berechenbare Pakete)"
      : auswahlIst.automatisch.length > 0
        ? "Teilweise manuell gewählt (freier Platz automatisch)"
        : "Manuell gewählt";
  const basisOhnePakete = p && p.rechnung && Array.isArray(p.rechnung.posten)
    ? Math.round(p.rechnung.posten.filter((x) => x.art !== "paket").reduce((a, x) => a + x.betrag, 0) * 100) / 100
    : null;
  const gesamtWirkung = basisOhnePakete !== null && auswahlIst
    ? Math.round((basisOhnePakete + auswahlIst.summe) * 100) / 100
    : null;

  return (
    <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
      <Card>
        <CardHead right={<Lab>{p.gestaltung.herkunft === "sonderpreis" ? "individuell" : "nach Tarif"}</Lab>}>
          Preisgestaltung</CardHead>
        <div style={{ padding: 22, display: "grid", gap: 18 }}>

          {/* ---------------------------- Sonderpreis ------------------- */}
          <div>
            <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
              <input type="checkbox" checked={sonder}
                onChange={(e) => akt.setzeGestaltung(m.id, "sonderpreis",
                  e.target.checked ? { betrag: p.tarifwert, bezeichnung: "" } : null)} />
              <span style={{ fontSize: 14, fontWeight: 550 }}>Fester Monatspreis statt Tarifrechnung</span>
            </label>
            <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 6, marginLeft: 26 }}>
              Ersetzt Grundgebühr, Zusatzplaner, Zusatzstandorte und Pakete. Der Tarifwert
              bleibt zum Vergleich sichtbar.
            </div>
            {sonder && (
              <div style={{ marginLeft: 26, marginTop: 12, display: "grid", gap: 11 }}>
                <Field label="Netto je Monat in Euro">
                  <Inp type="number" min={0} step="0.01" value={g.sonderpreis.betrag}
                    onChange={(e) => akt.setzeGestaltung(m.id, "sonderpreis",
                      { ...g.sonderpreis, betrag: Math.max(0, Number(e.target.value)) })} /></Field>
                <Field label="Bezeichnung auf der Rechnung"
                  hint="Erscheint als Positionstext. Leer lassen für die Vorgabe.">
                  <Inp value={g.sonderpreis.bezeichnung === "Individuelle Vereinbarung" ? "" : g.sonderpreis.bezeichnung}
                    placeholder="Rahmenvertrag 2026"
                    onChange={(e) => akt.setzeGestaltung(m.id, "sonderpreis",
                      { ...g.sonderpreis, bezeichnung: e.target.value })} /></Field>
                <div style={{ fontSize: 12.5, color: p.gestaltung.abweichung < 0 ? C.ok : C.warn, ...NUM }}>
                  {p.gestaltung.abweichung === 0 ? "Entspricht dem Tarif."
                    : p.gestaltung.abweichung < 0
                      ? `${eur(Math.abs(p.gestaltung.abweichung))} günstiger als der Tarif.`
                      : `${eur(p.gestaltung.abweichung)} über dem Tarif.`}
                </div>
              </div>)}
          </div>

          {/* ------------------------------ Rabatt ---------------------- */}
          <div style={{ paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>
            <Field label="Nachlass in Prozent"
              hint="Wirkt auf den Sonderpreis, wenn einer gesetzt ist — sonst auf die Tarifrechnung.">
              <Inp type="number" min={0} max={100} value={Math.round((m.rabattGrund || 0) * 100)}
                onChange={(e) => akt.setzeMandantFeld(m.id, "rabattGrund",
                  Math.min(100, Math.max(0, Number(e.target.value))) / 100)} /></Field>
          </div>

          {/* ------------------------- Inklusivpakete ------------------- */}
          {hatInklusiv && (
            <div style={{ paddingTop: 16, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 12, minWidth: 0 }}>
              <div>
                <Lab style={{ marginBottom: 4 }}>
                  {maxInkl === 1
                    ? `Inklusivpaket (${(tarifInfo && tarifInfo.name) || "Enterprise"})`
                    : `Inklusivpakete (${(tarifInfo && tarifInfo.name) || "Enterprise"} · ${maxInkl} Plätze)`}
                </Lab>
                <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
                  {gebuchtePakete.length > 0
                    ? `Enthält ${maxInkl} ${maxInkl === 1 ? "eigenständiges Branchenpaket" : "eigenständige Branchenpakete"} nach Wahl. Ohne Auswahl gelten automatisch die teuersten berechenbaren Pakete.`
                    : "Derzeit sind keine zusätzlichen Branchenpakete gebucht."}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
                {slotWerte.map((wert, idx) => (
                  <Field
                    key={`inkl-slot-${idx}`}
                    label={maxInkl === 1 ? "Inklusivpaket" : `${idx + 1}. Inklusivpaket`}
                    hint={idx === 0 && maxInkl > 1
                      ? "Vorrangiger Inklusivplatz"
                      : (maxInkl > 1 ? (idx === 1 ? "Zweiter unabhängiger Platz" : `${idx + 1}. unabhängiger Platz`) : undefined)}>
                    <Sel
                      value={wert}
                      aria-label={maxInkl === 1 ? "Inklusivpaket auswählen" : `${idx + 1}. Inklusivpaket auswählen`}
                      onChange={(e) => setzeInklusivSlot(idx, e.target.value || "")}>
                      <option value="">Automatisch (teuerstes berechenbares Paket)</option>
                      {gebuchtePakete.map((id) => {
                        const enthalten = istEnthalten(id);
                        const anderswo = slotWerte.some((s, j) => j !== idx && s === id);
                        const nichtBerech = !!(auswahlIst && auswahlIst.nichtBerechnet.includes(id));
                        const hinweis = enthalten
                          ? ` — in ${paketName(enthaeltQuelle(id))} enthalten (kein 2. Platz)`
                          : anderswo
                            ? " — bereits im anderen Platz gewählt"
                            : nichtBerech
                              ? " — derzeit nicht berechenbar"
                              : ` (${eur(paketPreis(id))})`;
                        return (
                          <option key={id} value={id} disabled={enthalten || anderswo}>
                            {`${paketName(id)}${hinweis}`}
                          </option>);
                      })}
                    </Sel>
                  </Field>
                ))}
              </div>

              {auswahlIst && (
                <div className="c15-pg-zusammenfassung">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ color: C.dimmer }}>Auswahlmodus</span>
                    <span style={{ color: C.dim, fontWeight: 550 }}>{modusText}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ color: C.dimmer }}>
                      {auswahlIst.posten.some((x) => x.status === "angerechnet") ? "Inklusive / Anrechnung" : "Inklusive (0,00 €)"}
                    </span>
                    <span style={{ color: C.ok, fontWeight: 550 }}>
                      {auswahlIst.inklusive.length > 0
                        ? auswahlIst.inklusive.map((id) => {
                            const posten = auswahlIst.posten.find((x) => x.id === id);
                            const art = auswahlIst.gewuenscht.includes(id) ? "manuell" : "automatisch";
                            return posten && posten.status === "angerechnet" && typeof posten.anrechnung === "number"
                              ? `${paketName(id)} (${eur(posten.anrechnung)} angerechnet, ${art})`
                              : `${paketName(id)} (${art})`;
                          }).join(", ")
                        : "—"}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ color: C.dimmer }}>Berechnet</span>
                    <span style={{ color: C.dim, ...NUM }}>
                      {(() => {
                        const angerechnete = auswahlIst.posten
                          .filter((x) => x.status === "angerechnet" && x.betrag > 0)
                          .map((x) => `${paketName(x.id)} (${eur(x.betrag)} Restbetrag)`);
                        const vollBerechnet = auswahlIst.berechnet.map((id) => `${paketName(id)} (${eur(paketPreis(id))})`);
                        const teile = [...angerechnete, ...vollBerechnet];
                        return teile.length > 0 ? teile.join(", ") : "0,00 € (keine weiteren Pakete)";
                      })()}
                    </span>
                  </div>
                  {auswahlIst.enthalten.length > 0 && (
                    <div style={{ color: C.dim, paddingTop: 6, borderTop: `1px solid ${C.lineSoft}` }}>
                      {auswahlIst.enthalten.map((id) => (
                        <div key={id}>
                          {paketName(id)} ist in {paketName(enthaeltQuelle(id))} enthalten — kein 2. Inklusivplatz erforderlich, keine Doppelberechnung (0,00 €).
                        </div>
                      ))}
                    </div>
                  )}
                  {auswahlIst.nichtBerechnet.length > 0 && (
                    <div style={{ color: C.dimmer }}>
                      Nicht berechnet (belegt keinen Inklusivplatz): {auswahlIst.nichtBerechnet.map((id) => paketName(id)).join(", ")}
                      {pilotImZeitraum(m, wirksamAb) ? " (Pilotbetrieb)." : " (Zustimmung/Grundlage fehlt oder nicht buchbar)."}
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap",
                    paddingTop: 6, borderTop: `1px solid ${C.lineSoft}` }}>
                    <span style={{ color: C.dimmer }}>Preisänderung ggü. Automatik</span>
                    <span style={{ color: differenzVsAuto > 0 ? C.warn : C.ok, fontWeight: 600, ...NUM }}>
                      {differenzVsAuto > 0 ? `+${eur(differenzVsAuto)}` : eur(differenzVsAuto)} / Monat
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ color: C.dimmer }}>Paketkosten netto / Monat</span>
                    <span style={{ color: C.dim, fontWeight: 600, ...NUM }}>{eur(auswahlIst.summe)}</span>
                  </div>
                  {gesamtWirkung !== null && (
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <span style={{ color: C.dimmer }}>Gesamtrechnungswirkung (Tarif + Pakete, vor Rabatt)</span>
                      <span style={{ color: C.dim, fontWeight: 650, ...NUM }}>{eur(gesamtWirkung)} netto / Monat</span>
                    </div>
                  )}
                  <div style={{ color: C.dimmer }}>
                    Wirksam ab {fDatum(wirksamAb)} (keine Rückwirkung auf abgeschlossene Monate).
                  </div>
                </div>
              )}
            </div>)}

          {/* -------------------------- Kostenlose Zeit ----------------- */}
          <div style={{ paddingTop: 16, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 11 }}>
            <Field label="Kostenlos bis einschließlich"
              hint="Frei wählbar. Bis dahin entsteht keine Rechnung; danach gilt wieder, was oben steht.">
              <Inp type="date" value={g.freiBis || ""}
                onChange={(e) => akt.setzeGestaltung(m.id, "freiBis", e.target.value || null)} /></Field>
            {g.freiBis && (<>
              <Field label="Grund">
                <Inp value={g.freiGrund} placeholder="Einführungsphase"
                  onChange={(e) => akt.setzeGestaltung(m.id, "freiGrund", e.target.value)} /></Field>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[1, 3, 6].map((n) => (
                  <Btn key={n} size="sm" onClick={() => akt.setzeGestaltung(m.id, "freiBis",
                    monatsende(heute(), n))}>{n} {n === 1 ? "Monat" : "Monate"} ab heute</Btn>))}
                <Btn size="sm" kind="danger" onClick={() => akt.setzeGestaltung(m.id, "freiBis", null)}>
                  Aufheben</Btn>
              </div>
            </>)}
            {!g.freiBis && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[1, 3, 6].map((n) => (
                  <Btn key={n} size="sm" onClick={() => akt.setzeGestaltung(m.id, "freiBis",
                    monatsende(heute(), n))}>{n} {n === 1 ? "Monat" : "Monate"} kostenlos</Btn>))}
              </div>)}
          </div>

          {/* ---------------------------- Aussetzungen ------------------ */}
          <div style={{ paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>
            <Lab style={{ marginBottom: 10 }}>Zahlung aussetzen</Lab>
            <div style={{ fontSize: 12.5, color: C.dimmer, marginBottom: 12 }}>
              Ganze Monate, in denen nicht abgerechnet wird. Der Vertrag läuft
              weiter — der Betrieb bleibt nutzbar, es entsteht nur keine Rechnung.
            </div>
            {g.aussetzungen.length > 0 && (
              <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                {g.aussetzungen.map((a, i) => (
                  <div key={`${a.von}-${i}`} style={{ display: "flex", alignItems: "center", gap: 10,
                    background: C.bg, borderRadius: "var(--v4-r-mittel)", padding: "10px 12px" }}>
                    <span style={{ fontSize: 13, ...NUM }}>
                      {a.von}{a.bis !== a.von ? ` – ${a.bis}` : ""}</span>
                    <span style={{ fontSize: 12, color: C.dimmer }}>
                      {monateZwischen(a.von, a.bis)} {monateZwischen(a.von, a.bis) === 1 ? "Monat" : "Monate"}
                      {a.grund ? ` · ${a.grund}` : ""}</span>
                    <span style={{ flex: 1 }} />
                    <Btn size="sm" kind="danger" onClick={() => akt.aussetzungWeg(m.id, i)}>Zurücknehmen</Btn>
                  </div>))}
              </div>)}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 10 }}>
              <Field label="Von (JJJJ-MM)">
                <Inp type="month" value={von} onChange={(e) => setVon(e.target.value)} /></Field>
              <Field label="Bis (leer = ein Monat)">
                <Inp type="month" value={bis} onChange={(e) => setBis(e.target.value)} /></Field>
            </div>
            <div style={{ marginTop: 10, display: "flex", gap: 10, alignItems: "flex-end" }}>
              <Field label="Grund" style={{ flex: 1 }}>
                <Inp value={grund} placeholder="Umbau, Saisonpause …"
                  onChange={(e) => setGrund(e.target.value)} /></Field>
              <Btn kind="primary" disabled={!von}
                onClick={() => { akt.aussetzungHinzu(m.id, von, bis, grund);
                  setVon(""); setBis(""); setGrund(""); }}>Aussetzen</Btn>
            </div>
          </div>

          <div style={{ paddingTop: 14, borderTop: `1px solid ${C.lineSoft}`,
            fontSize: 12.5, color: C.dim }}>{lagetext(m, heute())}</div>
        </div>
      </Card>

      {/* ---------------------- Rollenbezeichnungen ----------------------
          Beim Einrichten eines Hauses weiß der Betreiber, ob dort
          Stationsleitung oder Wohnbereichsleitung gesagt wird. Später
          pflegt der Betrieb es selbst.                                    */}
      <Card>
        <CardHead right={Object.keys(m.rollennamen || {}).length > 0
          ? <Btn size="sm" onClick={() => akt.setzeMandantFeld(m.id, "rollennamen", undefined)}>
            Auf Vorgabe</Btn>
          : null}>Rollenbezeichnungen</CardHead>
        <div style={{ padding: "14px 22px 0", fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
          Nur die Anzeige im Betrieb. Rechte, Vergaberang und Preisberechnung
          hängen an der Kennung darunter und bleiben unberührt.
        </div>
        <div style={{ padding: 22, display: "grid", gap: 12 }}>
          {ROLLEN.filter((r) => !r.extern).map((r) => (
            <Field key={r.id} label={ROLLEN_VORGABE[r.id]} hint={r.id}>
              <Inp value={(m.rollennamen || {})[r.id] || ""} placeholder={ROLLEN_VORGABE[r.id]}
                onChange={(e) => {
                  const wert = e.target.value;
                  const alt = { ...(m.rollennamen || {}) };
                  if (wert.trim()) alt[r.id] = wert; else delete alt[r.id];
                  akt.setzeMandantFeld(m.id, "rollennamen", alt);
                }}
                onBlur={(e) => {
                  const roh = e.target.value;
                  const wert = roh.trim();
                  if (wert === roh) return;
                  const alt = { ...(m.rollennamen || {}) };
                  if (wert) alt[r.id] = wert; else delete alt[r.id];
                  akt.setzeMandantFeld(m.id, "rollennamen", alt);
                }} /></Field>))}
        </div>
      </Card>
    </div>);
}
