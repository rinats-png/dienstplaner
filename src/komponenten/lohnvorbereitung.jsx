/* W9-Lohn 2: Lohnarten des Betriebs mit Quelle, Gültigkeit und Änderungshistorie. Nur mit Schalter
   CENTRIC_LOHNARTEN_EDITOR (src/lib/lohn-schalter.js) und nur für die Leitung (org.edit) — sonst nichts. Gespeichert
   wird über POST /api/lohnarten (akt.lohnartenSpeichern); den Verlauf schreibt der Server. Die Startwerte heißen so:
   keine DATEV- oder Gesetzesvorgabe.
   W9-Lohn 3: Mit CENTRIC_LOHN_MEHRARBEIT_WAHL zusätzlich die Form der Mehrarbeit (Kontostand oder Zuwachs); ohne den
   Schalter schickt der Entwurf immer den Kontostand. */
import { useState } from "react";
import { lohnartenWirksam, LOHNART_SCHLUESSEL, STARTWERT_TEXT } from "../../server/lib/lohnarten.mjs";
import { lohnSchalter } from "../lib/lohn-schalter.js";
import { zuschlagsbasisWirksam, ZUSCHLAGSARTEN, PAUSE_ANNAHME } from "../../server/lib/zuschlagsbasis.mjs";
import { Card, CardHead, Inp, Btn, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";

const FELDER = [["nr", "Nummer", 90], ["text", "Bezeichnung", 190], ["quelle", "Quelle", 220], ["gueltigAb", "gültig ab", 140],
  ["gueltigBis", "gültig bis", 140]];
const zuwachsWaehlbar = () => lohnSchalter("mehrarbeitWahl");
const entwurfVon = (m) => Object.fromEntries(Object.entries(lohnartenWirksam(m)).map(([k, e]) =>
  [k, { ...Object.fromEntries(FELDER.map(([f]) => [f, typeof e[f] === "string" ? e[f] : ""])),
    ...(k === "mehrarbeit" ? { form: zuwachsWaehlbar() && e.form === "zuwachs" ? "zuwachs" : "kontostand" } : {}) }]));
const zeit = (t) => (typeof t === "string" ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : "?");

export function LohnartenEditor({ m, akt, darf }) {
  const [entwurf, setEntwurf] = useState(() => entwurfVon(m));
  const [offen, setOffen] = useState(null);
  if (!lohnSchalter("lohnartenEditor") || !darf) return null;
  const wirksam = lohnartenWirksam(m);
  const setze = (k, f, v) => setEntwurf((e) => ({ ...e, [k]: { ...e[k], [f]: v } }));
  return (
    <Card style={{ marginTop: 18 }}>
      <CardHead right={<Btn size="sm" kind="primary" onClick={async () => {
        const ok = await akt.lohnartenSpeichern(entwurf);
        if (ok && ok.lohnarten) setEntwurf(entwurfVon({ lohnarten: ok.lohnarten }));
      }}>Lohnarten speichern</Btn>}>Lohnarten des Betriebs</CardHead>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        Je Lohnart die Nummer aus dem Lohnartenschlüssel des Lohnbüros und die Quelle dieser Angabe. Die Gültigkeit ist
        eine Angabe für die Lohnausgabe — sie rechnet nichts um. Ein abgeschlossener Monat behält seine Lohnarten.
      </div>
      <table className="raster">
        <thead><tr>{["Lohnart", ...FELDER.map(([, t]) => t), "Verlauf"].map((t) => <th key={t} style={{ textAlign: "left" }}>{t}</th>)}</tr></thead>
        <tbody>
          {LOHNART_SCHLUESSEL.map((k) => {
            const e = wirksam[k];
            const verlauf = Array.isArray(e.verlauf) ? e.verlauf : [];
            return (
              <tr key={k}>
                <td style={NUM}>{k}{e.startwert && <div style={{ fontSize: 11.5, color: C.warn }}>{STARTWERT_TEXT.split(" — ")[0]}</div>}</td>
                {FELDER.map(([f, t, breite]) => (
                  <td key={f}><Inp value={entwurf[k][f]} type={f.startsWith("gueltig") ? "date" : "text"} style={{ width: breite }}
                    aria-label={`${k}: ${t}`} onChange={(ev) => setze(k, f, ev.target.value)} /></td>))}
                <td>
                  {verlauf.length === 0 ? <span style={{ color: C.dim }}>—</span>
                    : <Btn size="sm" kind="quiet" aria-expanded={offen === k} onClick={() => setOffen(offen === k ? null : k)}>
                      {verlauf.length} {verlauf.length === 1 ? "Änderung" : "Änderungen"}</Btn>}
                  {offen === k && verlauf.slice().reverse().map((v, i) => (
                    <div key={i} style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>
                      bis {zeit(v.bis)}: {v.nr} {v.text}{v.quelle ? ` · ${v.quelle}` : " · Startwert"}
                      {v.geaendertVon && v.geaendertVon.name ? ` · geändert von ${v.geaendertVon.name}` : ""}</div>))}
                </td>
              </tr>);
          })}
        </tbody>
      </table>
      {zuwachsWaehlbar() && (
        <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim }}>
          Lohnart {wirksam.mehrarbeit.nr} (Mehrarbeit) ausgeben als{" "}
          <Sel value={entwurf.mehrarbeit.form} aria-label="Mehrarbeit: Form" onChange={(ev) => setze("mehrarbeit", "form", ev.target.value)}>
            <option value="kontostand">Kontostand zum Monatsende</option>
            <option value="zuwachs">Zuwachs im Monat</option>
          </Sel>{" "}— gilt ab dem nächsten Abschluss; abgeschlossene Monate behalten ihre Form.
        </div>)}
      <div style={{ padding: "10px 20px 14px", fontSize: 12, color: C.dim }}>{STARTWERT_TEXT}. Lohnart {wirksam.mehrarbeit.nr} (Mehrarbeit) ist {
        wirksam.mehrarbeit.form === "zuwachs" && zuwachsWaehlbar() ? "der Zuwachs des Kontos im Monat" : "der Kontostand zum Monatsende"}.</div>
    </Card>);
}

/* W9-Lohn 4: Zuschlagsbasis je Zuschlagsart — nur mit Schalter CENTRIC_LOHN_ZUSCHLAGSBASIS und org.edit. Tarif nur mit
   Beleg (Quelle, Fundstelle) und der Angabe, was er vorschreibt; CENTRIC kennt keine Tarifinhalte. */
const ZB_NAMEN = { nacht: "Nacht", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
const zbEntwurfVon = (m) => Object.fromEntries(Object.entries(zuschlagsbasisWirksam(m)).map(([k, e]) =>
  [k, { basis: e.basis, rechnet: e.rechnet || "anwesenheit", quelle: e.quelle || "", fundstelle: e.fundstelle || "" }]));
const zbSenden = (e) => Object.fromEntries(Object.entries(e).map(([k, x]) => [k, x.basis === "tarif" ? x : { basis: x.basis }]));

export function ZuschlagsbasisEditor({ m, akt, darf }) {
  const [entwurf, setEntwurf] = useState(() => zbEntwurfVon(m));
  if (!lohnSchalter("zuschlagsbasis") || !darf) return null;
  const setze = (k, f, v) => setEntwurf((e) => ({ ...e, [k]: { ...e[k], [f]: v } }));
  return (
    <Card style={{ marginTop: 18 }}>
      <CardHead right={<Btn size="sm" kind="primary" onClick={async () => {
        const ok = await akt.zuschlagsbasisSpeichern(zbSenden(entwurf));
        if (ok && ok.zuschlagsbasis) setEntwurf(zbEntwurfVon({ zuschlagsbasis: ok.zuschlagsbasis }));
      }}>Zuschlagsbasis speichern</Btn>}>Zuschlagsbasis je Zuschlagsart</CardHead>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        Anwesenheit zählt Beginn bis Ende. Arbeitszeit zieht die Pause des Dienstes anteilig über die Dienstzeit ab.{" "}
        <b>{PAUSE_ANNAHME}.</b> Tarif nur mit Quelle und Fundstelle des Belegs. Gilt ab dem nächsten Abschluss.
      </div>
      <table className="raster">
        <thead><tr>{["Zuschlag", "Basis", "Tarif schreibt vor", "Quelle", "Fundstelle"].map((t) => <th key={t} style={{ textAlign: "left" }}>{t}</th>)}</tr></thead>
        <tbody>
          {ZUSCHLAGSARTEN.map((k) => {
            const e = entwurf[k];
            const tarif = e.basis === "tarif";
            return (
              <tr key={k}>
                <td>{ZB_NAMEN[k]}</td>
                <td><Sel value={e.basis} aria-label={`${ZB_NAMEN[k]}: Basis`} onChange={(ev) => setze(k, "basis", ev.target.value)}>
                  <option value="anwesenheit">Anwesenheit</option>
                  <option value="arbeitszeit">Arbeitszeit</option>
                  <option value="tarif">Tarif (mit Beleg)</option>
                </Sel></td>
                <td>{tarif ? <Sel value={e.rechnet} aria-label={`${ZB_NAMEN[k]}: Tarif schreibt vor`} onChange={(ev) => setze(k, "rechnet", ev.target.value)}>
                  <option value="anwesenheit">Anwesenheit</option>
                  <option value="arbeitszeit">Arbeitszeit</option>
                </Sel> : <span style={{ color: C.dim }}>—</span>}</td>
                <td>{tarif ? <Inp value={e.quelle} style={{ width: 220 }} aria-label={`${ZB_NAMEN[k]}: Quelle`} onChange={(ev) => setze(k, "quelle", ev.target.value)} />
                  : <span style={{ color: C.dim }}>—</span>}</td>
                <td>{tarif ? <Inp value={e.fundstelle} style={{ width: 160 }} aria-label={`${ZB_NAMEN[k]}: Fundstelle`} onChange={(ev) => setze(k, "fundstelle", ev.target.value)} />
                  : <span style={{ color: C.dim }}>—</span>}</td>
              </tr>);
          })}
        </tbody>
      </table>
    </Card>);
}
