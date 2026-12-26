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
import { UNBESTIMMT_WERT_LABEL } from "../../server/lib/tarifvorlagen.mjs";
import { Card, CardHead, Inp, Btn, Sel, Pill } from "../ui/bausteine.jsx";
import { heute } from "../lib/datum.js";
import { isoKalendertag } from "../../server/lib/betriebszeit.mjs";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { werName } from "../lib/wer-name.js";

const FELDER = [["nr", "Nummer", 88], ["text", "Bezeichnung", 230], ["quelle", "Quelle", 176], ["gueltigAb", "gültig ab", 156],
  ["gueltigBis", "gültig bis", 156]];
const zuwachsWaehlbar = () => lohnSchalter("mehrarbeitWahl");
const entwurfVon = (m) => Object.fromEntries(Object.entries(lohnartenWirksam(m)).map(([k, e]) =>
  [k, { ...Object.fromEntries(FELDER.map(([f]) => [f, typeof e[f] === "string" ? e[f] : ""])),
    ...(k === "mehrarbeit" ? { form: zuwachsWaehlbar() && e.form === "zuwachs" ? "zuwachs" : "kontostand" } : {}) }]));
const zeit = (t) => (typeof t === "string" ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : "?");

export function LohnartenEditor({ m, akt, darf }) {
  const [entwurf, setEntwurf] = useState(() => entwurfVon(m));
  const [offen, setOffen] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  if (!lohnSchalter("lohnartenEditor") || !darf) return null;
  const wirksam = lohnartenWirksam(m);
  const setze = (k, f, v) => setEntwurf((e) => ({ ...e, [k]: { ...e[k], [f]: v } }));
  const speichern = async () => {
    if (laeuft) return;
    setLaeuft(true);
    try {
      const ok = await akt.lohnartenSpeichern(entwurf);
      if (ok && ok.lohnarten) setEntwurf(entwurfVon({ lohnarten: ok.lohnarten }));
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Card style={{ marginTop: 18 }}>
      <CardHead right={<Btn size="sm" kind="primary" disabled={laeuft} onClick={speichern}>Lohnarten speichern</Btn>}>Lohnarten des Betriebs</CardHead>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        Je Lohnart die Nummer aus dem Lohnartenschlüssel des Lohnbüros und die Quelle dieser Angabe. Die Gültigkeit ist
        eine Angabe für die Lohnausgabe — sie rechnet nichts um. Ein abgeschlossener Monat behält seine Lohnarten.
      </div>
      <Scrollbereich label="Lohnarten des Betriebs, Tabelle">
      <table className="raster raster-stapel lohn-editor-tabelle" aria-label="Lohnarten des Betriebs">
        <thead><tr>{["Lohnart", ...FELDER.map(([, t]) => t), "Verlauf"].map((t) => <th key={t} scope="col" style={{ textAlign: "left" }}>{t}</th>)}</tr></thead>
        <tbody>
          {LOHNART_SCHLUESSEL.map((k) => {
            const e = wirksam[k];
            const verlauf = Array.isArray(e.verlauf) ? e.verlauf : [];
            return (
              <tr key={k}>
                <td style={NUM}>{k}{e.startwert && <div style={{ fontSize: 11.5, color: C.warn }}>{STARTWERT_TEXT.split(" — ")[0]}</div>}</td>
                {FELDER.map(([f, t, breite]) => (
                  <td key={f} data-label={t}><Inp value={entwurf[k][f]} type={f.startsWith("gueltig") ? "date" : "text"} style={{ width: breite, minWidth: breite, maxWidth: "100%" }}
                    aria-label={`${k}: ${t}`} onChange={(ev) => setze(k, f, ev.target.value)} /></td>))}
                <td data-label="Verlauf">
                  {verlauf.length === 0 ? <span style={{ color: C.dim }}>—</span>
                    : <Btn size="sm" kind="quiet" aria-expanded={offen === k} onClick={() => setOffen(offen === k ? null : k)}>
                      {verlauf.length} {verlauf.length === 1 ? "Änderung" : "Änderungen"}</Btn>}
                  {offen === k && verlauf.slice().reverse().map((v, i) => (
                    <div key={i} style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>
                      bis {zeit(v.bis)}: {v.nr} {v.text}{v.quelle ? ` · ${v.quelle}` : " · Startwert"}
                      {werName(m, v.geaendertVon) ? ` · geändert von ${werName(m, v.geaendertVon)}` : ""}</div>))}
                </td>
              </tr>);
          })}
        </tbody>
      </table>
      </Scrollbereich>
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
  const [laeuft, setLaeuft] = useState(false);
  if (!lohnSchalter("zuschlagsbasis") || !darf) return null;
  const setze = (k, f, v) => setEntwurf((e) => ({ ...e, [k]: { ...e[k], [f]: v } }));
  const speichern = async () => {
    if (laeuft) return;
    setLaeuft(true);
    try {
      const ok = await akt.zuschlagsbasisSpeichern(zbSenden(entwurf));
      if (ok && ok.zuschlagsbasis) setEntwurf(zbEntwurfVon({ zuschlagsbasis: ok.zuschlagsbasis }));
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Card style={{ marginTop: 18 }}>
      <CardHead right={<Btn size="sm" kind="primary" disabled={laeuft} onClick={speichern}>Zuschlagsbasis speichern</Btn>}>Zuschlagsbasis je Zuschlagsart</CardHead>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        Anwesenheit zählt Beginn bis Ende. Arbeitszeit zieht die Pause des Dienstes anteilig über die Dienstzeit ab.{" "}
        <b>{PAUSE_ANNAHME}.</b> Tarif nur mit Quelle und Fundstelle des Belegs. Gilt ab dem nächsten Abschluss.
      </div>
      <Scrollbereich label="Zuschlagsbasis je Zuschlagsart, Tabelle">
      <table className="raster">
        <thead><tr>{["Zuschlag", "Basis", "Tarif schreibt vor", "Quelle", "Fundstelle"].map((t) => <th key={t} scope="col" style={{ textAlign: "left" }}>{t}</th>)}</tr></thead>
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
      </Scrollbereich>
    </Card>);
}

/* W71 S6: Zuschlagsregeln mit Quelle, gültig ab und Verlauf — nur mit Schalter CENTRIC_LOHNARTEN_EDITOR und org.edit.
   Gespeichert über POST /api/zuschlagsregeln (akt.zuschlagsregelnSpeichern); den Verlauf (wer, wann, alt → neu) schreibt
   der Server. Neue und geänderte Regeln brauchen eine Quelle. */
const ZR_ANLASS = { nacht: "Nachtarbeit", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
export const zrEntwurfVon = (m) => (Array.isArray(m && m.zuschlaege) ? m.zuschlaege : []).map((z) => ({ id: z.id, name: z.name || "",
  art: z.art, prozent: typeof z.prozent === "number" && Number.isFinite(z.prozent) ? z.prozent : null, aktiv: z.aktiv === true,
  quelle: typeof z.quelle === "string" ? z.quelle : "", gueltigAb: typeof z.gueltigAb === "string" ? z.gueltigAb : "" }));
const zrSenden = (liste) => liste.map(({ quelle, gueltigAb, ...z }) => ({ ...z, ...(quelle.trim() ? { quelle: quelle.trim() } : {}),
  ...(gueltigAb ? { gueltigAb } : {}) }));
export const zrKurz = (z) => (z ? `${z.name} ${typeof z.prozent === "number" && Number.isFinite(z.prozent) ? `${z.prozent} %` : UNBESTIMMT_WERT_LABEL}${z.aktiv ? "" : " (aus)"}` : "—");
let zrZaehler = 0;

export function ZuschlagsregelnEditor({ m, akt, darf }) {
  const [entwurf, setEntwurf] = useState(() => zrEntwurfVon(m));
  const [verlaufOffen, setVerlaufOffen] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  if (!lohnSchalter("lohnartenEditor") || !darf) return null;
  const verlauf = Array.isArray(m.zuschlaegeVerlauf) ? m.zuschlaegeVerlauf : [];
  const setze = (i, f, v) => setEntwurf((e) => e.map((z, j) => (j === i ? { ...z, [f]: v } : z)));
  const speichern = async () => {
    if (laeuft) return;
    setLaeuft(true);
    try {
      const ok = await akt.zuschlagsregelnSpeichern(zrSenden(entwurf));
      if (ok && ok.zuschlaege) setEntwurf(zrEntwurfVon({ zuschlaege: ok.zuschlaege }));
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <Card style={{ marginTop: 18 }}>
      <CardHead right={<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Btn size="sm" onClick={() => setEntwurf((e) => [...e, { id: `z-${Date.now().toString(36)}-${(zrZaehler += 1)}`, name: "Neue Regel",
          art: "nacht", prozent: null, aktiv: false, quelle: "", gueltigAb: "" }])}>Regel hinzufügen</Btn>
        <Btn size="sm" kind="primary" disabled={laeuft} onClick={speichern}>Zuschlagsregeln speichern</Btn></div>}>Zuschlagsregeln mit Quelle</CardHead>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        Je Regel die Quelle (woher Anlass und Prozentsatz stammen, etwa Tarifvertrag mit Paragraf). Neue und geänderte Regeln
        brauchen sie. „gültig ab“ ist eine Angabe — sie rechnet nichts um. Jede Änderung hält der Server mit Zeitpunkt und Person fest.
      </div>
      <div style={{ padding: "10px 20px 0" }}>
        {entwurf.map((z, i) => (
          <div key={z.id} style={{ padding: "12px 0", borderBottom: `1px solid ${C.lineSoft}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: C.dim, flexShrink: 0 }}>
                <input type="checkbox" checked={z.aktiv} aria-label={`Zuschlag ${z.name} berücksichtigen`} onChange={(ev) => setze(i, "aktiv", ev.target.checked)} />
                aktiv
              </label>
              <Btn size="sm" kind="danger" aria-label={`Regel ${z.name} entfernen`} title="Entfernen"
                onClick={() => setEntwurf((e) => e.filter((_, j) => j !== i))}>Entfernen</Btn>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 160px", minWidth: 140 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.dim, marginBottom: 4 }}>Bezeichnung</div>
                <Inp value={z.name} style={{ width: "100%", minWidth: 140 }} aria-label={`Bezeichnung des Zuschlags (${z.name})`} onChange={(ev) => setze(i, "name", ev.target.value)} />
              </div>
              <div style={{ flex: "1 1 140px", minWidth: 136 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.dim, marginBottom: 4 }}>Anlass</div>
                <Sel value={z.art} style={{ width: "100%", minWidth: 136 }} aria-label={`Anlass des Zuschlags ${z.name}`} onChange={(ev) => setze(i, "art", ev.target.value)}>
                  {Object.entries(ZR_ANLASS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Sel>
              </div>
              <div style={{ flex: "0 0 84px", minWidth: 76 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.dim, marginBottom: 4 }}>Prozent</div>
                <Inp type="number" value={typeof z.prozent === "number" && Number.isFinite(z.prozent) ? z.prozent : ""}
                  placeholder={UNBESTIMMT_WERT_LABEL} style={{ width: "100%" }} aria-label={`Zuschlag ${z.name} in Prozent`}
                  onChange={(ev) => {
                    const roh = String(ev.target.value).trim();
                    if (roh === "") setze(i, "prozent", null);
                    else if (Number.isFinite(Number(roh))) setze(i, "prozent", Number(roh));
                  }} />
              </div>
            </div>
            {z.prozent === null && (
              <div style={{ fontSize: 12, color: C.warn }}>
                {UNBESTIMMT_WERT_LABEL} — erst nach Festlegung des Prozentsatzes aktivierbar.
              </div>
            )}
            <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 180px", minWidth: 160 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.dim, marginBottom: 4 }}>Quelle</div>
                <Inp value={z.quelle} style={{ width: "100%", minWidth: 160 }} aria-label={`Zuschlag ${z.name}: Quelle`} onChange={(ev) => setze(i, "quelle", ev.target.value)} />
              </div>
              <div style={{ flex: "0 1 158px", minWidth: 156 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: C.dim, marginBottom: 4 }}>gültig ab</div>
                <Inp type="date" value={z.gueltigAb} style={{ width: "100%", minWidth: 156 }} aria-label={`Zuschlag ${z.name}: gültig ab`} onChange={(ev) => setze(i, "gueltigAb", ev.target.value)} />
              </div>
            </div>
          </div>))}
      </div>
      <div style={{ padding: "10px 20px 14px", fontSize: 12.5, color: C.dim }}>
        {verlauf.length === 0 ? "Noch keine Änderung über diesen Weg."
          : <Btn size="sm" kind="quiet" aria-expanded={verlaufOffen} onClick={() => setVerlaufOffen(!verlaufOffen)}>
            {verlauf.length} {verlauf.length === 1 ? "Änderung" : "Änderungen"}</Btn>}
        {verlaufOffen && verlauf.slice(-50).reverse().map((v, i) => (
          <div key={i} style={{ fontSize: 12, marginTop: 4 }}>
            {zeit(v.am)}: {zrKurz(v.alt)} → {zrKurz(v.neu)}{v.neu && v.neu.quelle ? ` · ${v.neu.quelle}` : ""}
            {v.neu && v.neu.gueltigAb ? ` · gültig ab ${zeit(v.neu.gueltigAb)}` : ""}
            {v.von && v.von.name ? ` · ${v.von.name}` : ""}</div>))}
      </div>
    </Card>);
}

/* W8-A: Einzelrecht „Lohnfreigabe“ vergeben und entziehen (nur mit CENTRIC_LOHN_FREIGABE_PERSON und org.edit).
   Ohne Inline-Stile, Form-/Farbliterale oder Übergänge; alle Prüfungen trifft allein der Server. */
const LF_KARENZ_TAGE = 14;
const LF_WARTEN_TAGE = 30;
const LF_TAG_MS = 86400000;
const lfTagPlus = (iso, n) => {
  const tag = isoKalendertag(iso);
  const ms = tag ? Date.parse(`${tag}T00:00:00Z`) : NaN;
  return Number.isFinite(ms) ? new Date(ms + n * LF_TAG_MS).toISOString().slice(0, 10) : "";
};
const lfAktiv = (p, heuteTag) => !!p && typeof p === "object" && !p.anonym
  && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heuteTag);
const lfHatRecht = (p) => !!p && typeof p === "object" && !!p.lohnfreigabe && typeof p.lohnfreigabe === "object";
function lfStand(p, verlauf, heuteTag) {
  if (lfHatRecht(p)) {
    const r = p.lohnfreigabe;
    const bf = r.betreiberFreigabe && typeof r.betreiberFreigabe === "object" ? r.betreiberFreigabe : null;
    if (bf && bf.status === "ausstehend") {
      const frist = lfTagPlus(bf.seit, LF_WARTEN_TAGE);
      if (frist && frist > heuteTag) return { art: "wartet", ton: "warn", text: "wartet auf Betreiberfreigabe", kennung: r.kennung || "" };
      return { art: "verfallen", ton: "danger", text: "verfallen", kennung: r.kennung || "" };
    }
    if (bf && bf.status === "abgelehnt") return { art: "abgelehnt", ton: "danger", text: "abgelehnt", kennung: "" };
    if (bf && bf.status !== "freigegeben") return { art: "unwirksam", ton: "danger", text: "abgelehnt", kennung: "" };
    const start = bf ? bf.am : r.am;
    const wirksamAb = lfTagPlus(start, LF_KARENZ_TAGE);
    if (wirksamAb && wirksamAb > heuteTag) return { art: "karenz", ton: "warn", text: `Karenz (wirksam ab ${zeit(wirksamAb)})`, kennung: "" };
    return { art: "wirksam", ton: "ok", text: "wirksam", kennung: "" };
  }
  const letztes = (Array.isArray(verlauf) ? verlauf : []).filter((v) => v && String(v.person) === String(p.id)).slice(-1)[0];
  if (letztes && letztes.aktion === "betreiberablehnung") return { art: "abgelehnt", ton: "danger", text: "abgelehnt", kennung: "" };
  if (letztes && letztes.aktion === "entzogen") return { art: "entzogen", ton: "neutral", text: "entzogen", kennung: "" };
  if (letztes && letztes.aktion === "entfallen") return { art: "entfallen", ton: "neutral", text: "entfallen", kennung: "" };
  return { art: "keins", ton: "neutral", text: "nicht erteilt", kennung: "" };
}

export function LohnfreigabeRechtEditor({ m, sitz, akt, darf }) {
  const [laeuft, setLaeuft] = useState("");
  const [fehler, setFehler] = useState("");
  if (!darf || !lohnSchalter("freigabePerson")) return null;
  const heuteTag = heute();
  const verlauf = Array.isArray(m && m.lohnfreigabeVerlauf) ? m.lohnfreigabeVerlauf : [];
  const personen = (Array.isArray(m && m.personen) ? m.personen : [])
    .filter((p) => (p && p.rolle === "planer" && lfAktiv(p, heuteTag)) || lfHatRecht(p));
  const setzen = async (personId, erteilen) => {
    if (laeuft || !akt || !akt.lohnfreigabeRechtSetzen) return;
    setLaeuft(String(personId));
    setFehler("");
    try {
      const r = await akt.lohnfreigabeRechtSetzen(String(personId), erteilen);
      if (!r || !r.ok) setFehler((r && r.fehler) || "Das Lohnfreigaberecht ließ sich nicht ändern.");
    } catch (e) {
      setFehler((e && e.message) || "Das Lohnfreigaberecht ließ sich nicht ändern.");
    } finally {
      setLaeuft("");
    }
  };
  return (
    <Card data-lohnfreigabe-recht-editor="">
      <CardHead>Einzelrecht Lohnfreigabe</CardHead>
      <p className="leise">
        Nur für aktive Personen der Planung mit persönlichem Zugang und eingerichtetem zweitem Faktor, beides seit mindestens 30 Tagen
        an diesen Betrieb gebunden. Nach der Vergabe gilt eine Karenz von 14 Tagen; in Betrieben mit genau einer aktiven Leitung wartet
        das Recht zusätzlich auf die Betreiberfreigabe. Entziehen wirkt sofort.
      </p>
      {fehler && <p className="leise" role="alert">{fehler}</p>}
      {personen.length === 0 ? (
        <p className="leise">Keine aktive Person der Planung vorhanden.</p>
      ) : (
        <Scrollbereich label="Einzelrecht Lohnfreigabe, Tabelle">
          <table className="raster" aria-label="Einzelrecht Lohnfreigabe">
            <thead><tr><th scope="col">Person</th><th scope="col">Stand</th><th scope="col">Kennung</th><th scope="col">Aktion</th></tr></thead>
            <tbody>
              {personen.map((p) => {
                const st = lfStand(p, verlauf, heuteTag);
                const pid = String(p.id);
                const name = `${p.vorname || ""} ${p.nachname || ""}`.trim() || pid;
                const hatRecht = lfHatRecht(p);
                const darfErteilen = (!hatRecht || st.art === "verfallen") && p.rolle === "planer" && lfAktiv(p, heuteTag)
                  && !(sitz && sitz.person && String(sitz.person.id) === pid);
                return (
                  <tr key={pid}>
                    <td>{name}</td>
                    <td><Pill size="sm" tone={st.ton}>{st.text}</Pill></td>
                    <td>{st.kennung || "—"}</td>
                    <td>
                      {darfErteilen && (
                        <Btn size="sm" disabled={laeuft === pid} onClick={() => setzen(pid, true)}>Recht erteilen</Btn>
                      )}
                      {hatRecht && (
                        <Btn size="sm" kind="danger" disabled={laeuft === pid} onClick={() => setzen(pid, false)}>Recht entziehen</Btn>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Scrollbereich>
      )}
    </Card>
  );
}
