/* ==========================================================================
   RESTURLAUB UND FRISTEN (Betreiberauftrag 13.12.2026)

   Oberfläche zur Rechnung in server/lib/urlaubsfristen.mjs. Geschrieben wird nur
   über POST /api/urlaubskonto (akt.urlaubskonto); Rechte und Sichtbarkeit prüft
   der Server. Hier wird nichts gebucht, versendet oder automatisch als verfallen festgestellt; einen Verfall stellt nur die Leitung
   ausdrücklich je Posten fest (VerfallFeststellen), und nur, wenn der Server die Voraussetzungen bestätigt.
   ========================================================================== */
import { useRef, useState } from "react";
import { heute, fDatum } from "../lib/datum.js";
import { darf } from "../lib/berechtigung.js";
import { urlaubsfristen } from "../lib/fachlogik.js";
import { einstellungVon, einstellungFehler, hinweisEntwurf, EREIGNIS_FORMEN, ART_TEXT, STORNIERBAR, TILGUNG, TILGUNG_STANDARD, KONTEN_FELD, EINSTELLUNG_FELD, HINWEIS_VORLAUF_STANDARD } from "../../server/lib/urlaubsfristen.mjs";
import { Card, CardHead, Btn, Field, Inp, Sel, Pill, Lab } from "../ui/bausteine.jsx";
import { Hinweisband } from "../gestalt/ansichten.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { urlaubsfristenDruckHtml } from "../../server/lib/crystal-druckmarke.mjs";
export { urlaubsfristenDruckHtml };

const NACHWEIS_SATZ = "Eine versendete Nachricht allein ist kein vollständiger Nachweis. Nichts verfällt automatisch.";
const ARTEN = ["mindest", "zusatz", "tarif", "vertrag"];
const KANAELE = { app: "in CENTRIC bereitgestellt", aushaendigung: "persönlich ausgehändigt", post: "Post", email: "E-Mail" };
const WEGE = { app: "in CENTRIC zur Kenntnis genommen", unterschrift: "Unterschrift", empfangsbestaetigung: "Empfangsbestätigung", zugangsnachweis: "Zugangsnachweis" };
const TILGUNG_TEXT = { fruehesteFrist: "früheste Frist zuerst", gesetzlichZuerst: "gesetzlicher Urlaub zuerst", mehrurlaubZuerst: "Mehrurlaub zuerst" };
/* Wer was erfassen darf (der Server prüft dasselbe). Verfall hat im Erfassungsformular keinen Weg: Er wird je Posten über VerfallFeststellen gestellt. */
const NUR_LEITUNG = { aufteilung: "Anspruch nach Arten aufteilen", uebernahme: "Anfangsbestand übernehmen", korrektur: "Korrektur",
  uebertragungsgrund: "Übertragungsgrund", arbeitsunfaehigkeit: "Arbeitsunfähigkeit", pruefvermerk: "Prüfvermerk", halbtag: "Halber Urlaubstag (nur Mehrurlaub)" };
const TYP_TEXT = { ...NUR_LEITUNG, hinweis: "Hinweis", kenntnisnahme: "Kenntnisnahme / Zugang", storno: "Storno",
  verfall: "Festgestellter Verfall", jahresstand: "Jahresstand" };

const tage = (x) => `${String(Math.round(x * 100) / 100).replace(".", ",")} ${x === 1 ? "Tag" : "Tage"}`;
const zahlVon = (s) => { const t = String(s ?? "").trim().replace(",", "."); return t ? Number(t) : NaN; };
const datumVon = (s) => (typeof s === "string" && s.length >= 10 ? fDatum(s.slice(0, 10)) : "—");
const artText = (a) => ART_TEXT[a] || "Urlaub";
const ereignisseVon = (m, pid) => { const k = m[KONTEN_FELD] && m[KONTEN_FELD][pid]; return k && Array.isArray(k.ereignisse) ? k.ereignisse : []; };
const fuerAlle = (rolle) => rolle !== "betriebsrat" && rolle !== "subplaner";
/* Stand über alle Posten: mehr genommen als vorhanden zählt ab (r.rest summiert nur die offenen Posten). */
const saldo = (r) => r.posten.reduce((s, p) => s + p.rest, 0);

/* Als Funktionen: Die Farben in C wechseln mit dem Design; ein Wert auf Modulebene behielte die helle Farbe. */
const text = () => ({ fontSize: 12.5, color: C.dim, lineHeight: 1.55 });
const zeile = () => ({ borderBottom: `1px solid ${C.lineSoft}`, padding: "10px 0" });
const reihe = { display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center" };
const felder = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12, alignItems: "end" };

/** Senden mit Rückmeldung; `fertig` nur nach Erfolg. */
function useSenden(akt) {
  const [stand, setStand] = useState(/** @type {{fehler?: string, meldung?: string, laeuft?: boolean}} */ ({}));
  const laeuftRef = useRef(false);
  const senden = async (aktion, angaben, fertig) => {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setStand({ laeuft: true });
    try {
      const r = await akt.urlaubskonto(aktion, angaben);
      if (r && r.fehler) { setStand({ fehler: r.fehler }); return; }
      setStand({ meldung: r && r.neu ? "Gespeichert." : "Gespeichert. Bitte die Seite neu laden, um den neuen Stand zu sehen." });
      if (fertig) fertig();
    } catch (err) {
      setStand({ fehler: (err && err.message) || "Speichern fehlgeschlagen." });
    } finally {
      laeuftRef.current = false;
    }
  };
  const anzeige = stand.fehler ? <div role="alert" style={{ color: C.danger, fontSize: 13, fontWeight: 600 }}>{stand.fehler}</div>
    : stand.meldung ? <div role="status" style={{ ...text(), color: C.ok }}>{stand.meldung}</div> : null;
  return { senden, anzeige, laeuft: !!stand.laeuft, fehlerSetzen: (fehler) => setStand({ fehler }) };
}

/** Frist eines Postens in Worten — „möglich“, nie als eingetreten. */
function fristText(p) {
  if (p.naechsteFrist) return `Mögliche Verfallsfrist ${datumVon(p.naechsteFrist.am)}`;
  if (p.verfallReif.length) return `Frist ${datumVon(p.verfallReif[p.verfallReif.length - 1].frist)} abgelaufen, Voraussetzungen dokumentiert; kein Verfall festgestellt`;
  if (p.status === "abgeltung") return "Austritt: Abgeltung prüfen";
  return "Keine Frist berechnet";
}

/** Text des Hinweises, wie er dokumentiert wurde (sonst aus den Posten). */
const hinweisText = (h) => h.text || hinweisEntwurf(h.posten, String(h.am || heute()).slice(0, 10)).text;
const kenntnisZu = (liste, h) => liste.find((k) => k.typ === "kenntnisnahme" && String(k.hinweisId) === String(h.id));
const storniertIn = (liste) => new Set(liste.filter((e) => e.typ === "storno").map((e) => String(e.bezug)));

function drucken(inhalt, fehler) {
  try {
    const rahmen = document.createElement("iframe");
    rahmen.setAttribute("sandbox", "allow-modals");
    rahmen.setAttribute("title", "Druckvorschau Hinweis zum Urlaubsanspruch");
    rahmen.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
    rahmen.srcdoc = urlaubsfristenDruckHtml(inhalt);
    document.body.appendChild(rahmen);
    const aufraeumen = () => { if (rahmen.parentNode) rahmen.parentNode.removeChild(rahmen); };
    const starten = () => {
      try {
        rahmen.contentWindow?.focus();
        rahmen.contentWindow?.print();
      } catch {
        fehler("Das Drucken war nicht möglich. Bitte den Text kopieren.");
      } finally {
        setTimeout(aufraeumen, 1000);
      }
    };
    rahmen.addEventListener("load", starten, { once: true });
    setTimeout(aufraeumen, 60_000);
  } catch {
    fehler("Das Drucken war nicht möglich. Bitte den Text kopieren.");
  }
}

/* ------------------------------ Posten ------------------------------ */
/** Verfall eines Postens feststellen (nur Leitung, nur bei „verfallReif“: Frist abgelaufen, Hinweis und Kenntnisnahme dokumentiert, keine offenen
    Prüfpunkte). Der Server prüft dasselbe noch einmal; ein festgestellter Verfall ist über ein Storno mit Grund aufhebbar. */
function VerfallFeststellen({ posten, reif, person, akt }) {
  const [offen, setOffen] = useState(false);
  const [grund, setGrund] = useState("");
  const { senden, anzeige, laeuft } = useSenden(akt);
  const zu = () => { setOffen(false); setGrund(""); };
  if (!offen) return <Btn size="sm" kind="quiet" onClick={() => setOffen(true)}>Verfall feststellen</Btn>;
  return (
    <div data-entwurf="" data-verfall="" style={felder}>
      <Hinweisband ton="warn" titel="Verfall feststellen">
        Der Anspruch auf {tage(reif.tage)} ({posten.jahr} · {artText(posten.art)}) erlischt zum {datumVon(reif.frist)}. Das ist eine Rechtsfolge für die Person:
        bitte nur feststellen, wenn Hinweis und Kenntnisnahme wie dokumentiert vorliegen. Aufheben lässt sich der Eintrag nur durch ein Storno mit Grund.
      </Hinweisband>
      <Field label="Begründung"><Inp value={grund} onChange={(e) => setGrund(e.target.value)} /></Field>
      <div style={reihe}>
        <Btn size="sm" kind="primary" disabled={laeuft || !grund.trim()}
          onClick={() => senden("ereignis", { personId: person.id, ereignis: { typ: "verfall", jahr: posten.jahr, art: posten.art, fristEnde: reif.frist, tage: reif.tage, begruendung: grund.trim() } }, zu)}>
          Verfall speichern</Btn>
        <Btn size="sm" kind="quiet" onClick={zu}>Abbrechen</Btn>
      </div>
      {anzeige}
    </div>);
}

/**
 * Warum eine bereits vergangene Frist (trotz dokumentiertem Hinweis) nicht gezählt hat, etwa „Rechtzeitigkeit nicht prüfbar: Arbeitstage je Woche
 * unbekannt“. Ohne diese Zeile zeigt der Posten nur die nächste mögliche Frist, und die Leitung sieht nicht, warum „Verfall feststellen“ fehlt.
 * Nur die jüngste solche Frist; „Kein Hinweis dokumentiert“ allein ist keine eigene Zeile wert.
 * Angaben zur Arbeitsunfähigkeit sieht nur die Leitung (wie bei den Prüfpunkten).
 * @param {any} p Posten @param {boolean} [leitung]
 * @returns {string | null}
 */
const gruendeVon = (x, leitung) => x.gruende.filter((g) => typeof g === "string" && g && g !== "Kein Hinweis dokumentiert."
  && (leitung || !/arbeitsunfähig/i.test(g)));
export function uebergangenGrund(p, leitung = true) {
  const kette = Array.isArray(p && p.kette) ? p.kette : [];
  const nahe = kette.filter((x) => x && x.ergebnis === "uebertragen" && typeof x.frist === "string" && Array.isArray(x.gruende)
    && gruendeVon(x, leitung).length).pop();
  if (!nahe) return null;
  return `Frist ${datumVon(nahe.frist)} hat nicht gezählt: ${gruendeVon(nahe, leitung).join(" ")}`;
}

function PostenListe({ r, leitung, fuerLeitung, verfall = null }) {
  const offen = r.posten.filter((p) => p.rest !== 0);
  if (!offen.length) return <div style={text()}>Kein offener Resturlaub.</div>;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Resturlaub nach Anspruchsjahr und Art">
      {offen.map((p) => (
        <li key={p.schluessel} data-posten={p.schluessel} style={zeile()}>
          <div style={{ ...reihe, justifyContent: "space-between" }}>
            <b style={{ fontSize: 13.5 }}>{p.jahr} · {artText(p.art)}</b>
            <b style={{ fontSize: 14, ...NUM }}>{tage(p.rest)}</b>
          </div>
          <div style={{ ...reihe, ...text(), marginTop: 4 }}>
            <span style={NUM}>{fristText(p)}</span>
            {fuerLeitung && p.pruefen.length > 0 && <Pill size="sm" tone="warn">zur Prüfung</Pill>}
            {fuerLeitung && p.naechsteFrist && p.naechsteFrist.mitwirkungNoetig && (p.naechsteFrist.erfuellt
              ? <Pill size="sm" tone="ok">Hinweis nachgewiesen</Pill> : <Pill size="sm">Nachweis offen</Pill>)}
          </div>
          {fuerLeitung && ((p.naechsteFrist && p.naechsteFrist.fehlt.length > 0) || uebergangenGrund(p, leitung)) && (
            <div style={{ ...text(), marginTop: 4 }}>
              {p.naechsteFrist && p.naechsteFrist.fehlt.length > 0 && <div>Offen: {p.naechsteFrist.fehlt.join(" ")}</div>}
              {uebergangenGrund(p, leitung) && <div data-frist-uebergangen="">{uebergangenGrund(p, leitung)}</div>}
            </div>)}
          {fuerLeitung && p.pruefen.length > 0 && (
            <ul style={{ ...text(), color: C.warn, margin: "4px 0 0", paddingLeft: 18 }} aria-label="Zur Prüfung">
              {pruefTexte(p.pruefen, leitung).map((t) => <li key={t}>{t}</li>)}</ul>)}
          {verfall && p.pruefen.length === 0 && p.verfallReif.map((x) => (
            <VerfallFeststellen key={x.frist} posten={p} reif={x} person={verfall.person} akt={verfall.akt} />))}
        </li>))}
    </ul>);
}
/* Angaben zur Arbeitsunfähigkeit sieht nur die Leitung. */
const pruefTexte = (liste, leitung) => (leitung ? liste
  : [...new Set(liste.map((t) => (/arbeitsunfähigkeit:|arbeitsunfähig /i.test(t) ? "Zur Prüfung durch die Leitung." : t)))]);

/* ------------------------------ Hinweis erstellen ------------------------------ */
function HinweisErstellen({ r, p, akt, onOffen }) {
  const offene = r.posten.filter((x) => x.rest > 0 && x.naechsteFrist && x.naechsteFrist.mitwirkungNoetig && !x.naechsteFrist.erfuellt)
    .map((x) => ({ jahr: x.jahr, art: x.art, tage: x.rest, fristEnde: x.naechsteFrist.am }));
  const faellig = r.hinweiseFaellig;
  const kandidaten = faellig.length ? faellig : offene;
  const [f, setF] = useState(/** @type {any} */ (null));
  const { senden, anzeige, laeuft, fehlerSetzen } = useSenden(akt);
  const [kopiert, setKopiert] = useState("");
  const schliessen = () => { setF(null); setKopiert(""); onOffen(false); };
  const oeffnen = () => {
    const e = hinweisEntwurf(kandidaten, heute());
    setF({ text: e.text, posten: e.posten, aufforderung: false, belehrung: false, kanal: "aushaendigung" }); onOffen(true);
  };
  const kopieren = async () => {
    try { await navigator.clipboard.writeText(f.text); setKopiert("Text kopiert."); }
    catch { fehlerSetzen("Kopieren nicht möglich. Bitte den Text markieren und kopieren."); }
  };
  return (
    <div style={{ display: "grid", gap: 9 }}>
      <Lab>Hinweise</Lab>
      {faellig.length > 0
        ? <div style={{ ...text(), color: C.warn }}>Fällig: {faellig.map((x) => `${tage(x.tage)} aus ${x.jahr} bis ${datumVon(x.fristEnde)}`).join("; ")}.</div>
        : <div style={text()}>Derzeit ist kein Hinweis fällig.</div>}
      {!f && kandidaten.length > 0 && <div><Btn size="sm" kind={faellig.length ? "primary" : "plain"} onClick={oeffnen}>Hinweis erstellen</Btn></div>}
      {f && (
        <div data-entwurf="" data-hinweisentwurf="" style={{ display: "grid", gap: 9 }}>
          <Field label={`Entwurf für ${p.vorname} ${p.nachname}`} hint="Entwurf: Der Wortlaut ist rechtlich nicht geprüft. Bitte vor der Übergabe prüfen.">
            <textarea className="inp" rows={8} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
          <div style={reihe}>
            <Btn size="sm" onClick={kopieren}>Kopieren</Btn>
            <Btn size="sm" onClick={() => drucken(f.text, fehlerSetzen)}>Drucken</Btn>
            {kopiert && <span role="status" style={text()}>{kopiert}</span>}
          </div>
          <label style={{ ...reihe, fontSize: 13 }}><input type="checkbox" checked={f.aufforderung} onChange={(e) => setF({ ...f, aufforderung: e.target.checked })} />
            Der übergebene Text fordert zur Inanspruchnahme auf.</label>
          <label style={{ ...reihe, fontSize: 13 }}><input type="checkbox" checked={f.belehrung} onChange={(e) => setF({ ...f, belehrung: e.target.checked })} />
            Der übergebene Text belehrt über den möglichen Verfall.</label>
          <Field label="Übergeben über"><Sel value={f.kanal} onChange={(e) => setF({ ...f, kanal: e.target.value })}>
            {Object.entries(KANAELE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Sel></Field>
          <div style={text()}>Der Eintrag hält fest, dass der Hinweis übergeben oder bereitgestellt wurde. Die Person kann ihn in CENTRIC lesen
            und bekommt dazu eine Mitteilung (nicht, wenn die Resturlaub-Hinweise ausgeschaltet sind). {NACHWEIS_SATZ}</div>
          <div style={reihe}>
            <Btn size="sm" kind="primary" disabled={laeuft || !f.text.trim()}
              onClick={() => senden("ereignis", { personId: p.id, ereignis: { typ: "hinweis", ...f } }, schliessen)}>Hinweis dokumentieren</Btn>
            <Btn size="sm" kind="quiet" onClick={schliessen}>Verwerfen</Btn>
          </div>
        </div>)}
      {anzeige}
    </div>);
}

/* ------------------------------ Zustellung dokumentieren ------------------------------ */
function Hinweisliste({ p, akt, liste, onOffen }) {
  const storniert = storniertIn(liste);
  const hinweise = liste.filter((e) => e.typ === "hinweis" && !storniert.has(String(e.id))).slice().reverse();
  const [f, setF] = useState(/** @type {any} */ (null));
  const { senden, anzeige, laeuft } = useSenden(akt);
  const zu = () => { setF(null); onOffen(false); };
  if (!hinweise.length) return null;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <Lab>Dokumentierte Hinweise und Zustellung</Lab>
      {hinweise.map((h) => { const k = kenntnisZu(liste, h); return (
        <div key={h.id} data-hinweis={h.id} style={zeile()}>
          <div style={{ fontSize: 13 }}>Hinweis vom {datumVon(h.am)} · {KANAELE[h.kanal] || h.kanal}</div>
          <div style={text()}>{h.nachrichtId ? "Mitteilung an die Person erstellt (kein Nachweis)." : "Keine Mitteilung erstellt."}</div>
          <details style={text()}><summary style={{ cursor: "pointer" }}>Text</summary><div style={{ whiteSpace: "pre-wrap" }}>{hinweisText(h)}</div></details>
          <div style={{ ...text(), color: k ? C.ok : C.warn }}>
            {k ? `Nachgewiesen am ${datumVon(k.datum || k.am)}: ${WEGE[k.weg] || k.weg}${k.nachweis ? ` · ${k.nachweis}` : ""}`
              : "Kein Nachweis über Zugang oder Kenntnisnahme."}</div>
          {!k && (!f || f.hinweisId !== h.id) && <Btn size="sm" onClick={() => { setF({ hinweisId: h.id, weg: "unterschrift", nachweis: "", datum: heute() }); onOffen(true); }}>Zustellung dokumentieren</Btn>}
          {!k && f && f.hinweisId === h.id && (
            <div data-entwurf="" style={{ ...felder, marginTop: 8 }}>
              <Field label="Art des Nachweises"><Sel value={f.weg} onChange={(e) => setF({ ...f, weg: e.target.value })}>
                {Object.entries(WEGE).filter(([w]) => w !== "app").map(([w, t]) => <option key={w} value={w}>{t}</option>)}</Sel></Field>
              <Field label="Zugegangen am"><Inp type="date" max={heute()} value={f.datum} onChange={(e) => setF({ ...f, datum: e.target.value })} /></Field>
              <Field label="Beschreibung des Nachweises"><Inp value={f.nachweis} onChange={(e) => setF({ ...f, nachweis: e.target.value })} /></Field>
              <div style={reihe}>
                <Btn size="sm" kind="primary" disabled={laeuft || !f.nachweis.trim() || !f.datum}
                  onClick={() => senden("ereignis", { personId: p.id, ereignis: { typ: "kenntnisnahme", ...f, nachweis: f.nachweis.trim() } }, zu)}>Nachweis speichern</Btn>
                <Btn size="sm" kind="quiet" onClick={zu}>Abbrechen</Btn>
              </div>
            </div>)}
        </div>); })}
      {anzeige}
    </div>);
}

/* ------------------------------ Ereignisse erfassen (Leitung) ------------------------------ */
const LEER = { typ: "", jahr: "", art: "mindest", tage: "", grund: "", text: "", uGrund: "betrieblich", vonTag: "", bisTag: "",
  nachweis: false, langandauernd: false, datum: "", mindest: "", zusatz: "", tarif: "", vertrag: "" };

/** Formularstand → Ereignis (ohne id, Zeit und Person; die setzt der Server). */
export function ereignisAus(f) {
  const jahr = zahlVon(f.jahr);
  switch (f.typ) {
    case "aufteilung": return { typ: f.typ, jahr, tage: Object.fromEntries(ARTEN.filter((a) => String(f[a]).trim()).map((a) => [a, zahlVon(f[a])])) };
    case "uebernahme": case "korrektur": return { typ: f.typ, jahr, art: f.art, tage: zahlVon(f.tage), grund: f.grund.trim() };
    case "uebertragungsgrund": return { typ: f.typ, jahr, grund: f.uGrund, text: f.text.trim() };
    case "arbeitsunfaehigkeit": return { typ: f.typ, vonTag: f.vonTag, bisTag: f.bisTag || null, nachweis: f.nachweis, langandauernd: f.langandauernd };
    case "halbtag": return { typ: f.typ, datum: f.datum };
    case "pruefvermerk": return { typ: f.typ, ...(String(f.jahr).trim() ? { jahr } : {}), text: f.text.trim() };
    default: return null;
  }
}

function Erfassen({ p, akt, onOffen, halbeTage }) {
  const [f, setF] = useState(LEER);
  const { senden, anzeige, laeuft, fehlerSetzen } = useSenden(akt);
  const setze = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const zu = () => { setF(LEER); onOffen(false); };
  const speichern = () => {
    const e = ereignisAus(f);
    if (!e || !EREIGNIS_FORMEN[e.typ]) return;
    const fehler = EREIGNIS_FORMEN[e.typ](e);
    if (fehler) { fehlerSetzen(fehler); return; }
    senden("ereignis", { personId: p.id, ereignis: e }, zu);
  };
  const jahrFeld = <Field label={f.typ === "uebernahme" || f.typ === "korrektur" ? "Anspruchsjahr" : "Jahr"}><Inp inputMode="numeric" value={f.jahr} onChange={setze("jahr")} /></Field>;
  return (
    <div data-entwurf="" data-erfassen="" style={{ display: "grid", gap: 9 }}>
      <Field label="Eintrag erfassen">
        <Sel value={f.typ} onChange={(e) => { setF({ ...LEER, typ: e.target.value, jahr: String(heute().slice(0, 4)) }); onOffen(!!e.target.value); }}>
          <option value="">Bitte wählen</option>
          {Object.entries(NUR_LEITUNG).filter(([k]) => halbeTage || k !== "halbtag").map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </Sel></Field>
      {f.typ && (<>
        <div style={felder}>
          {f.typ !== "arbeitsunfaehigkeit" && f.typ !== "halbtag" && jahrFeld}
          {f.typ === "halbtag" && <Field label="Tag des halben Urlaubs"><Inp type="date" value={f.datum} onChange={setze("datum")} /></Field>}
          {f.typ === "aufteilung" && ARTEN.map((a) => <Field key={a} label={`Tage ${artText(a)}`}><Inp inputMode="decimal" value={f[a]} onChange={setze(a)} /></Field>)}
          {(f.typ === "uebernahme" || f.typ === "korrektur") && (<>
            <Field label="Anspruchsart"><Sel value={f.art} onChange={setze("art")}>
              {[...ARTEN, "unbestimmt"].map((a) => <option key={a} value={a}>{artText(a)}</option>)}</Sel></Field>
            <Field label={f.typ === "korrektur" ? "Tage (+ Gutschrift, − Abzug)" : "Tage"}><Inp inputMode="decimal" value={f.tage} onChange={setze("tage")} /></Field>
            <Field label="Grund"><Inp value={f.grund} onChange={setze("grund")} /></Field></>)}
          {f.typ === "uebertragungsgrund" && (<>
            <Field label="Art des Grundes"><Sel value={f.uGrund} onChange={setze("uGrund")}>
              <option value="betrieblich">betrieblich</option><option value="persoenlich">persönlich</option></Sel></Field>
            <Field label="Begründung"><Inp value={f.text} onChange={setze("text")} /></Field></>)}
          {f.typ === "arbeitsunfaehigkeit" && (<>
            <Field label="Arbeitsunfähig von"><Inp type="date" value={f.vonTag} onChange={setze("vonTag")} /></Field>
            <Field label="bis (leer: andauernd)"><Inp type="date" value={f.bisTag} onChange={setze("bisTag")} /></Field></>)}
          {f.typ === "pruefvermerk" && <Field label="Vermerk"><Inp value={f.text} onChange={setze("text")} /></Field>}
        </div>
        {f.typ === "arbeitsunfaehigkeit" && (<div style={reihe}>
          <label style={{ ...reihe, fontSize: 13 }}><input type="checkbox" checked={f.nachweis} onChange={setze("nachweis")} />Ärztlicher Nachweis liegt vor</label>
          <label style={{ ...reihe, fontSize: 13 }}><input type="checkbox" checked={f.langandauernd} onChange={setze("langandauernd")} />langandauernd (Frist gesondert)</label>
          <span style={text()}>Keine Diagnose erfassen. Sichtbar nur für die Leitung.</span></div>)}
        <div style={reihe}>
          <Btn size="sm" kind="primary" disabled={laeuft} onClick={speichern}>Eintrag speichern</Btn>
          <Btn size="sm" kind="quiet" onClick={zu}>Abbrechen</Btn>
        </div>
      </>)}
      {anzeige}
    </div>);
}

/* ------------------------------ Historie ------------------------------ */
function beschreibung(e) {
  switch (e.typ) {
    case "aufteilung": return `${e.jahr}: ${Object.entries(e.tage || {}).map(([a, t]) => `${artText(a)} ${tage(t)}`).join(", ")}`;
    case "uebernahme": case "korrektur": return `${e.jahr} · ${artText(e.art)}: ${tage(e.tage)} (${e.grund})`;
    case "uebertragungsgrund": return `${e.jahr}: ${e.grund === "persoenlich" ? "persönlich" : "betrieblich"} — ${e.text}`;
    case "arbeitsunfaehigkeit": return `${datumVon(e.vonTag)} bis ${e.bisTag ? datumVon(e.bisTag) : "andauernd"}${e.nachweis ? ", mit Nachweis" : ""}${e.langandauernd ? ", langandauernd" : ""}`;
    case "hinweis": return (e.posten || []).map((x) => `${x.jahr}${x.art ? ` · ${artText(x.art)}` : ""}: ${tage(x.tage)} bis ${datumVon(x.fristEnde)}`).join("; ");
    case "kenntnisnahme": return `${WEGE[e.weg] || e.weg}${e.nachweis ? ` · ${e.nachweis}` : ""}`;
    case "halbtag": return `${datumVon(e.datum)}: ${tage(0.5)}`;
    case "pruefvermerk": return `${e.jahr ? `${e.jahr}: ` : ""}${e.text}`;
    case "verfall": return `${e.jahr} · ${artText(e.art)}: ${tage(e.tage)} zum ${datumVon(e.fristEnde)}`;
    case "jahresstand": return `Stand zum 31.12.${e.jahr}: ${tage((e.posten || []).reduce((s, x) => s + (x.rest || 0), 0))}`;
    case "storno": return e.grund;
    default: return "";
  }
}

function Historie({ p, akt, liste, leitung, onOffen }) {
  const [storno, setStorno] = useState(/** @type {{bezug: string, grund: string} | null} */ (null));
  const { senden, anzeige, laeuft } = useSenden(akt);
  const storniert = storniertIn(liste);
  const au = new Set(liste.filter((e) => e.typ === "arbeitsunfaehigkeit").map((e) => String(e.id)));
  const sichtbar = liste.filter((e) => leitung || (e.typ !== "arbeitsunfaehigkeit" && !(e.typ === "storno" && au.has(String(e.bezug))))).slice().reverse();
  const zu = () => { setStorno(null); onOffen(false); };
  return (
    <details data-historie="">
      <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Historie ({sichtbar.length})</summary>
      {!sichtbar.length && <div style={text()}>Noch keine Einträge.</div>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {sichtbar.map((e) => (
          <li key={e.id} style={zeile()}>
            <div style={{ fontSize: 13 }}><b>{TYP_TEXT[e.typ] || e.typ}</b> · {beschreibung(e)}</div>
            <div style={text()}>{datumVon(e.am)}{e.von && e.von.name ? ` · ${e.von.name}` : ""}{storniert.has(String(e.id)) ? " · storniert" : ""}</div>
            {leitung && STORNIERBAR.includes(e.typ) && !storniert.has(String(e.id)) && (!storno || storno.bezug !== e.id) && (
              <Btn size="sm" kind="quiet" onClick={() => { setStorno({ bezug: e.id, grund: "" }); onOffen(true); }}>Stornieren</Btn>)}
            {storno && storno.bezug === e.id && (
              <div data-entwurf="" style={{ ...felder, marginTop: 8 }}>
                <Field label="Grund des Stornos"><Inp value={storno.grund} onChange={(ev) => setStorno({ ...storno, grund: ev.target.value })} /></Field>
                <div style={reihe}>
                  <Btn size="sm" disabled={laeuft || !storno.grund.trim()}
                    onClick={() => senden("ereignis", { personId: p.id, ereignis: { typ: "storno", bezug: storno.bezug, grund: storno.grund.trim() } }, zu)}>Storno speichern</Btn>
                  <Btn size="sm" kind="quiet" onClick={zu}>Abbrechen</Btn>
                </div>
              </div>)}
          </li>))}
      </ul>
      {anzeige}
    </details>);
}

/* ------------------------------ Karte je Person (Personalakte) ------------------------------ */
export function UrlaubsfristenKarte({ sitz, m, p, akt, onOffen = null }) {
  const [offen, setOffen] = useState({});
  if (!darf(sitz, "staff.edit") || !fuerAlle(sitz.person.rolle)) return null;
  const r = urlaubsfristen(m, p, heute());
  if (!r) return null;
  /* Nicht rechenbar für diese Sitzung: neutraler Vermerk statt Zahlen, Fristen oder Gründe. */
  if (r.beiLeitung) return <div data-urlaubsfristen=""><Hinweisband ton="accent" titel="Resturlaub und Fristen">{r.vermerk}.</Hinweisband></div>;
  const leitung = darf(sitz, "org.edit");
  const liste = ereignisseVon(m, p.id);
  const melden = (teil) => (an) => {
    const neu = { ...offen, [teil]: an };
    setOffen(neu);
    if (onOffen) onOffen(Object.values(neu).some(Boolean));
  };
  return (
    <details data-urlaubsfristen="" style={{ marginBottom: 22 }}>
      <summary style={{ cursor: "pointer", fontSize: 13.5, fontWeight: 600 }}>
        Resturlaub und Fristen: {tage(saldo(r))}{r.hinweiseFaellig.length ? " · Hinweis fällig" : ""}{r.pruefenAnzahl ? " · zur Prüfung" : ""}</summary>
      <div style={{ display: "grid", gap: 14, marginTop: 10 }}>
        <Hinweisband ton="accent" titel="Nachweis und Verfall">{NACHWEIS_SATZ} Geführt ab {r.ab}; Fristen sind mögliche Fristen.</Hinweisband>
        {r.pruefen.length > 0 && <ul style={{ ...text(), color: C.warn, margin: 0, paddingLeft: 18 }} aria-label="Zur Prüfung zur Person">
          {pruefTexte(r.pruefen, leitung).map((t) => <li key={t}>{t}</li>)}</ul>}
        <PostenListe r={r} leitung={leitung} fuerLeitung verfall={leitung && r.pruefen.length === 0 ? { person: p, akt } : null} />
        <HinweisErstellen r={r} p={p} akt={akt} onOffen={melden("hinweis")} />
        <Hinweisliste p={p} akt={akt} liste={liste} onOffen={melden("zustellung")} />
        {leitung && <Erfassen p={p} akt={akt} onOffen={melden("erfassen")} halbeTage={!!einstellungVon(m)?.halbeTage} />}
        <Historie p={p} akt={akt} liste={liste} leitung={leitung} onOffen={melden("storno")} />
      </div>
    </details>);
}

/* ------------------------------ Übersicht (Personal) ------------------------------ */
/** Verlauf der Einstellung zur Anrechnung. Er sagt nicht, wie früher gerechnet wurde: Die Rechnung wendet immer die heute
    wirksame Reihenfolge auf alle Jahre an. Eine abweichende Reihenfolge ohne Grundlage (vor der Umstellung) ist markiert. */
function anrechnungsVerlauf(roh, wirksam, ab) {
  const v = Array.isArray(roh.verlauf) ? roh.verlauf : [];
  const zeilen = v.map((x, i) => {
    const stand = (i + 1 < v.length ? v[i + 1].vorher : roh) || {};
    const t = TILGUNG_TEXT[stand.tilgung] || TILGUNG_TEXT[TILGUNG_STANDARD];
    const zusatz = stand.tilgungGrundlage ? ` (Grundlage: ${stand.tilgungGrundlage})`
      : stand.tilgung && stand.tilgung !== TILGUNG_STANDARD ? " ohne Grundlage — Umstellung: wird nicht mehr so gerechnet" : "";
    return `${datumVon(x.am)} eingestellt: ${t}${zusatz}`;
  }).reverse();
  return [`Heute wird alles ab ${ab} so gerechnet, auch zurückliegende Zeiträume: ${TILGUNG_TEXT[wirksam]}.`, ...zeilen];
}
/* Die Rückmeldung liegt beim Aufrufer: Beim ersten Einschalten wird dieses Formular neu aufgebaut (es rückt in „Einstellung“). */
function Einstellung({ m, sende }) {
  const e = einstellungVon(m);
  const roh = (m.einstellungen || {})[EINSTELLUNG_FELD];
  const [f, setF] = useState({ ab: String(e ? e.ab : heute().slice(0, 4)), vorlauf: String(e ? e.hinweisVorlaufTage : HINWEIS_VORLAUF_STANDARD), tilgung: e ? e.tilgung : TILGUNG_STANDARD, grundlage: (roh && roh.tilgungGrundlage) || "",
    halb: !!(e && e.halbeTage), halbGrundlage: (e && e.halbeTage && e.halbeTage.grundlage) || "" });
  const { senden, laeuft, fehlerSetzen } = sende;
  const speichern = () => {
    const neu = { ab: zahlVon(f.ab), hinweisVorlaufTage: zahlVon(f.vorlauf), tilgung: f.tilgung, ...(f.tilgung !== TILGUNG_STANDARD ? { tilgungGrundlage: f.grundlage.trim() } : {}), ...(roh && roh.regeln ? { regeln: roh.regeln } : {}),
      ...(f.halb ? { halbeTage: { grundlage: f.halbGrundlage.trim() } } : {}) };
    const fehler = einstellungFehler(neu);
    if (fehler) { fehlerSetzen(fehler); return; }
    senden("einstellung", { einstellung: neu });
  };
  return (
    <div data-entwurf="" data-fristeneinstellung="" style={{ display: "grid", gap: 9 }}>
      <div style={felder}>
        <Field label="Fristen führen ab Jahr"><Inp inputMode="numeric" value={f.ab} onChange={(x) => setF({ ...f, ab: x.target.value })} /></Field>
        <Field label="Hinweis fällig (Tage vor der Frist)"><Inp inputMode="numeric" value={f.vorlauf} onChange={(x) => setF({ ...f, vorlauf: x.target.value })} /></Field>
        <Field label="Urlaub wird angerechnet auf"><Sel aria-label="Urlaub wird angerechnet auf" value={f.tilgung} onChange={(x) => setF({ ...f, tilgung: x.target.value })}>
          {TILGUNG.map((t) => <option key={t} value={t}>{TILGUNG_TEXT[t]}</option>)}</Sel></Field>
        {f.tilgung !== TILGUNG_STANDARD && <Field label="Grundlage der abweichenden Reihenfolge"><Inp value={f.grundlage} onChange={(x) => setF({ ...f, grundlage: x.target.value })} /></Field>}
        <Field label="Halbe Urlaubstage"><Sel aria-label="Halbe Urlaubstage" value={f.halb ? "ein" : "aus"} onChange={(x) => setF({ ...f, halb: x.target.value === "ein" })}>
          <option value="aus">aus</option><option value="ein">ein, nur Mehrurlaub</option></Sel></Field>
        {f.halb && <Field label="Rechtsgrundlage für halbe Tage" hint="Nur tariflicher und vertraglicher Mehrurlaub. Selbst zu klären: Trägt die Grundlage halbe Tage, ist der Betriebsrat beteiligt? Arbeitszeit und Entgelt des halben Tages werden nicht gerechnet.">
          <Inp value={f.halbGrundlage} onChange={(x) => setF({ ...f, halbGrundlage: x.target.value })} /></Field>}
      </div>
      <Hinweisband ton="accent" role="note" titel="Abweichende Mehrurlaubsregeln">
        Bereits hinterlegte Regeln für tariflichen oder vertraglichen Mehrurlaub (tarif/vertrag) werden beim Speichern unverändert übernommen und können derzeit noch nicht über dieses Formular gepflegt werden.
        {e && Object.keys(e.regeln).length > 0 && ` Derzeit hinterlegt: ${Object.keys(e.regeln).map((k) => `${artText(k)} (${k}: ${e.regeln[k].verfallMonate} Monate, Fundstelle: ${e.regeln[k].fundstelle})`).join("; ")}.`}
      </Hinweisband>
      {e && roh.verlauf && <ul aria-label="Verlauf der Anrechnung" style={{ ...text(), margin: 0, paddingLeft: 18 }}>
        {anrechnungsVerlauf(roh, e.tilgung, e.ab).map((z) => <li key={z}>{z}</li>)}</ul>}
      <div><Btn size="sm" disabled={laeuft} onClick={speichern}>{e ? "Einstellung speichern" : "Fristenkonto einschalten"}</Btn></div>
    </div>);
}

function Uebersichtszeilen({ m, personen, oeffnePerson }) {
  const alle = personen.map((p) => ({ p, r: urlaubsfristen(m, p, heute()) })).filter((x) => x.r);
  const zeilen = alle.filter((x) => !x.r.beiLeitung)
    .map(({ p, r }) => ({ p, r, frist: r.posten.filter((x) => x.rest > 0 && x.naechsteFrist).map((x) => x.naechsteFrist.am).sort()[0] || null }))
    .sort((a, b) => (b.r.hinweiseFaellig.length ? 1 : 0) - (a.r.hinweiseFaellig.length ? 1 : 0) || (a.frist || "9999").localeCompare(b.frist || "9999"));
  /* Nicht rechenbare Konten: am Ende, nur mit dem neutralen Vermerk (keine Zahlen, keine Frist, kein Grund). */
  zeilen.push(...alle.filter((x) => x.r.beiLeitung).map(({ p, r }) => ({ p, r, frist: null })));
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Resturlaub je Person">
      {zeilen.map(({ p, r, frist }) => (
        <li key={p.id} style={{ ...zeile(), ...reihe, justifyContent: "space-between" }}>
          <Btn size="sm" kind="quiet" onClick={() => oeffnePerson(p.id)}>{p.nachname}, {p.vorname}</Btn>
          <div style={{ ...reihe, ...text() }}>{r.beiLeitung ? r.vermerk : (<>
            <span style={NUM}>{tage(saldo(r))}</span>
            <span style={NUM}>{frist ? `mögliche Frist ${datumVon(frist)}` : "keine Frist"}</span>
            {r.hinweiseFaellig.length > 0 && <Pill size="sm" tone="warn">Hinweis fällig</Pill>}
            {r.pruefenAnzahl > 0 && <Pill size="sm">zur Prüfung</Pill>}</>)}
          </div>
        </li>))}
    </ul>);
}

export function UrlaubsfristenUebersicht({ sitz, m, personen, akt, oeffnePerson }) {
  const [auf, setAuf] = useState(false);
  const { senden, anzeige, laeuft } = useSenden(akt);
  const einstellen = useSenden(akt);
  if (!darf(sitz, "staff.edit") || !fuerAlle(sitz.person.rolle)) return null;
  const leitung = darf(sitz, "org.edit");
  const e = einstellungVon(m);
  if (!e && !leitung) return null;
  const vorjahr = Number(heute().slice(0, 4)) - 1;
  return (
    <Card style={{ marginBottom: 22 }}>
      <CardHead right={<Pill size="sm" tone={e ? "ok" : "warn"}>{e ? `ab ${e.ab}` : "aus"}</Pill>}>Resturlaub und Fristen</CardHead>
      <div style={{ padding: 22, display: "grid", gap: 12 }}>
        <div style={text()}>Resturlaub je Anspruchsjahr und -art, mögliche Verfallsfristen und dokumentierte Hinweise. {NACHWEIS_SATZ}</div>
        {e && (<>
          <details onToggle={(x) => setAuf(x.currentTarget.open)}>
            <summary style={{ cursor: "pointer", fontSize: 13.5, fontWeight: 600 }}>Übersicht je Person</summary>
            {auf && <Uebersichtszeilen m={m} personen={personen} oeffnePerson={oeffnePerson} />}
          </details>
          {vorjahr >= e.ab && (<div style={reihe}>
            <Btn size="sm" disabled={laeuft} onClick={() => senden("jahreswechsel", { jahr: vorjahr })}>Stand zum 31.12.{vorjahr} festhalten</Btn>
            <span style={text()}>Hält den Stand in der Historie fest; bucht nichts und ändert keinen Anspruch.</span></div>)}
          {anzeige}
        </>)}
        {leitung && (e ? <details><summary style={{ cursor: "pointer", fontSize: 13 }}>Einstellung</summary>
          <div style={{ marginTop: 10 }}><Einstellung m={m} sende={einstellen} /></div></details> : <Einstellung m={m} sende={einstellen} />)}
        {einstellen.anzeige}
      </div>
    </Card>);
}

/* ------------------------------ Eigener Urlaub (Beschäftigte, Rechner und Telefon) ------------------------------ */
export function EigenerUrlaub({ sitz, akt }) {
  const { senden, anzeige, laeuft } = useSenden(akt);
  if (!sitz || !sitz.person || !fuerAlle(sitz.person.rolle)) return null;
  const m = sitz.mandant, ich = sitz.person;
  const r = urlaubsfristen(m, ich, heute());
  if (!r) return null;
  const liste = ereignisseVon(m, ich.id);
  const storniert = storniertIn(liste);
  const hinweise = liste.filter((e) => e.typ === "hinweis" && !storniert.has(String(e.id))).slice().reverse();
  return (
    <Card style={{ marginBottom: 16 }}>
      <CardHead right={<Pill size="sm">{tage(saldo(r))}</Pill>}>Mein Resturlaub</CardHead>
      <div data-eigener-urlaub="" style={{ padding: "14px 18px", display: "grid", gap: 10 }}>
        <PostenListe r={r} leitung={false} fuerLeitung={false} />
        {r.pruefenAnzahl > 0 && <div style={text()}>Einzelne Angaben sind noch zu prüfen.</div>}
        {hinweise.map((h) => { const k = kenntnisZu(liste, h); return (
          <div key={h.id} data-hinweis={h.id} style={{ display: "grid", gap: 6 }}>
            <b style={{ fontSize: 13.5 }}>Hinweis vom {datumVon(h.am)}</b>
            <div style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{hinweisText(h)}</div>
            {k ? <div style={{ ...text(), color: C.ok }}>{k.weg === "app" ? "Zur Kenntnis genommen" : "Zugang dokumentiert"} am {datumVon(k.datum || k.am)}.</div>
              : <Btn size="sm" kind="primary" disabled={laeuft}
                onClick={() => senden("ereignis", { personId: ich.id, ereignis: { typ: "kenntnisnahme", hinweisId: h.id, weg: "app" } })}>Zur Kenntnis genommen</Btn>}
          </div>); })}
        <div style={text()}>Fristen sind mögliche Fristen; nichts verfällt automatisch. „Zur Kenntnis genommen“ bestätigt nur, dass du den Hinweis gelesen hast.</div>
        {anzeige}
      </div>
    </Card>);
}
