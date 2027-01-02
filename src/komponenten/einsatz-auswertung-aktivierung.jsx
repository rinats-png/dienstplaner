/* ==========================================================================
   EINSATZAUSWERTUNG & NACHWEISE — 2-SCHRITT-OPT-IN-KARTE (E7.3, PB-37-Analog)

   Reused PB-37's structured `einstellungen.mitbestimmungsnachweis` record and
   2FA activation pattern for `20.03` & `22.02` (`GET`/`POST /api/einsatzauswertung`):
     1  Mitbestimmungsnachweis (`POST /api/mitbestimmungsnachweis`): Vertretung
        (`betriebsrat`, `personalrat`, `mav`) mit Vereinbarungen oder `keine`
        mit Begründung (`ohne_vertretung`).
     2  Freischaltung (`POST /api/einsatzauswertung-aktivierung`, 2FA, frisch):
        - `mit_vertretung`: Dokumentationsreferenz + Rechtsgrundlage
        - `ohne_vertretung`: ausdrückliche Erklärung + Rechtsgrundlage
        Deaktivierung ist jederzeit ohne Fristsperre möglich.

   Sichtbar nur für die Leitung (`org.edit` und `plan.publish`), nicht in Demo-/
   Sonder-Sitzungen und nur, wenn der Server `einsatzAuswertungSchalter` meldet.
   Alle Rechte, 2FA, Frische und Integrität prüft der Server.
   ========================================================================== */
import { Fragment, useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { Card, CardHead, Pill, Btn, Inp, Sel, Field } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { fDatum } from "../lib/datum.js";
import {
  VERTRETUNG_WAHL, VEREINBARUNG_WAHL, VEREINBARUNGEN_MAX, NACHWEIS_HINWEIS,
  leereVereinbarung, nachweisFormularAus, nachweisSpeichern, absageText,
} from "../lib/entwurfsmodell-steuerung.js";
import "../crystal15/einsatz-auswertung-aktivierung.css";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const text = (w) => (typeof w === "string" ? w : "");
const gueltigerText = (w, min, max) => typeof w === "string" && w.trim().length >= min && w.length <= max;
const tag = (iso) => { try { return typeof iso === "string" && iso ? fDatum(iso.slice(0, 10)) : ""; } catch { return ""; } };
const wer = (m, id) => {
  const personen = m && Array.isArray(m.personen) ? m.personen : [];
  const p = personen.find((x) => x && String(x.id) === String(id));
  return p ? `${text(p.vorname)} ${text(p.nachname)}`.trim() : "";
};
const vertretungName = (id) => { const x = VERTRETUNG_WAHL.find(([k]) => k === id); return x ? x[1] : text(id); };
const sitzGesperrt = (sitz) => !sitz || sitz.demo === true || sitz.nurSicherung === true
  || sitz.intelligence === true || sitz.platzhalter === true || sitz.support === true;
const bestaetigen = (frage) => typeof window === "undefined" || window.confirm(frage);

export const EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE = Object.freeze({
  titel: "Einsatzauswertung & Nachweise freischalten",
  einfuehrung: "Die zeitabschnittsbezogene Einsatzauswertung und die Nachweise verlängerter Einsätze sind je Betrieb standardmäßig aus. Zur Freischaltung braucht es denselben Mitbestimmungsnachweis wie beim Freigabemodell und eine Bestätigung der Leitung mit zweitem Faktor (2FA).",
  aus: "aus",
  an: "an",
  neuPruefen: "neu zu bestätigen",
  schritt1: "1. Mitbestimmungsnachweis",
  schritt2: "2. Freischaltung mit 2FA",
  nachweisStand: "Aktueller Nachweis",
  keinNachweis: "Noch kein Nachweis erfasst.",
  nachweisBearbeiten: "Nachweis bearbeiten",
  nachweisSchliessen: "Bearbeitung schließen",
  modusMit: "Modus: Mit Vertretung",
  modusOhne: "Modus: Ohne Vertretung",
  vertretung: "Welche Vertretung besteht?",
  keineGrund: "Begründung ohne Vertretung (mindestens 10 Zeichen)",
  vereinbarung: "Vereinbarung",
  art: "Art",
  bezeichnung: "Bezeichnung",
  datum: "Abgeschlossen am",
  gegenstand: "Gegenstand",
  fundstelle: "Fundstelle",
  hinzu: "Vereinbarung hinzufügen",
  weg: "Entfernen",
  gelesen: "Ich habe den Hinweis gelesen.",
  speichern: "Nachweis speichern",
  dokumentationRef: "Dokumentationsreferenz (§ 87 Abs. 1 Nr. 6 BetrVG / PersVG / MAV)",
  dokumentationHinweis: "Aktenzeichen, Titel oder Fundstelle der Beteiligung bzw. Vereinbarung für Einsatzauswertung und Nachweise (3 bis 300 Zeichen).",
  ohneErklaerung: "Ich erkläre ausdrücklich, dass aktuell keine Arbeitnehmervertretung (Betriebsrat, Personalrat oder MAV) besteht. Sobald eine Vertretung gewählt wird, ist die Freischaltung sofort neu zu prüfen.",
  rechtsgrundlage: "Rechtsgrundlage (mindestens 10 Zeichen)",
  rechtsHinweis: "Dokumentiere die geltende Rechtsgrundlage für die Nutzung in diesem Betrieb. Die Angabe wird mit Datum und Person im Verlauf festgehalten.",
  einschalten: "Mit 2FA freischalten",
  neuBestaetigen: "Erneut mit 2FA bestätigen",
  deaktivieren: "Deaktivieren",
  deaktivierenGrund: "Grund für die Deaktivierung (optional)",
  einschaltenFrage: "Einsatzauswertung und Nachweise für diesen Betrieb freischalten?",
  deaktivierenFrage: "Einsatzauswertung und Nachweise für diesen Betrieb sofort deaktivieren? Der Verlauf bleibt erhalten.",
  erstNachweis: "Zuerst Schritt 1 (Mitbestimmungsnachweis) speichern.",
  seit: "freigeschaltet seit",
  von: "von",
  standGeaendert: "Der Mitbestimmungsnachweis wurde seit der letzten Freischaltung geändert. Auswertung und Nachweise sind automatisch gesperrt, bis die Leitung sie gegen den aktuellen Stand erneut bestätigt.",
});

const EA_ABSAGE = Object.freeze({
  "einsatzauswertung-aus": "Die Einsatzauswertung ist auf diesem Server nicht freigegeben.",
  "dokumentation-fehlt": "Bitte eine gültige Dokumentationsreferenz (3 bis 300 Zeichen) angeben.",
  "erklaerung-fehlt": "Ohne Vertretung muss die ausdrückliche Erklärung bestätigt werden.",
});
const T = EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE;

/** Liest den Aktivierungs- und Nachweisstand aus den Serverfeldern (nur lesend). @param {any} m */
export function einsatzAuswertungLage(m) {
  const ein = istObjekt(m) && istObjekt(m.einstellungen) ? m.einstellungen : {};
  const n = istObjekt(ein.mitbestimmungsnachweis) && Number.isInteger(ein.mitbestimmungsnachweis.stand) && ein.mitbestimmungsnachweis.stand >= 1
    ? ein.mitbestimmungsnachweis : null;
  const e = istObjekt(ein.einsatzAuswertung) ? ein.einsatzAuswertung : {};
  const modusAusNachweis = !n ? null : (n.vertretung === "keine" ? "ohne_vertretung" : "mit_vertretung");
  const nachweisGueltig = !!n && (n.vertretung === "keine"
    ? gueltigerText(n.keineVertretungGrund, 10, 500)
    : Array.isArray(n.vereinbarungen) && n.vereinbarungen.length >= 1
      && n.vereinbarungen.every((v) => istObjekt(v) && gueltigerText(v.fundstelle, 3, 300)));
  const aktiviert = e.aktiv === true;
  const standStimmt = !!n && e.nachweisStand === n.stand && nachweisGueltig;
  const aktiv = aktiviert && standStimmt
    && gueltigerText(e.rechtsgrundlage, 10, 1000)
    && (n.vertretung === "keine"
      ? e.vertretungsModus === "ohne_vertretung" && e.ohneVertretungBestaetigt === true
      : e.vertretungsModus === "mit_vertretung" && gueltigerText(e.dokumentationRef, 3, 300));
  return {
    nachweis: n,
    modus: modusAusNachweis,
    aktiviert,
    aktiv,
    neuZuBestaetigen: aktiviert && !aktiv,
    aktiviertAm: typeof e.am === "string" ? e.am : null,
    aktiviertVon: typeof e.von === "string" ? e.von : null,
    nachweisStandAktiviert: Number.isInteger(e.nachweisStand) ? e.nachweisStand : null,
    dokumentationRef: typeof e.dokumentationRef === "string" ? e.dokumentationRef : null,
    rechtsgrundlage: typeof e.rechtsgrundlage === "string" ? e.rechtsgrundlage : null,
    vertretungsModus: typeof e.vertretungsModus === "string" ? e.vertretungsModus : null,
  };
}

function eaAbsageText(d) {
  if (istObjekt(d) && typeof d.code === "string" && Object.hasOwn(EA_ABSAGE, d.code)) return EA_ABSAGE[d.code];
  return absageText(d);
}

async function eaRufen(k, rumpf, api = SP) {
  let r;
  try { r = await api.einsatzAuswertungAktivierungSenden(rumpf); }
  catch (e) {
    if (e && e.message === "nicht-angemeldet") return { ok: false, daten: {}, text: "Abgemeldet — bitte neu anmelden. Es wurde nichts geschrieben." };
    if (k && typeof k.serverstandNachladen === "function") await k.serverstandNachladen((s) => s);
    return { ok: false, daten: {}, text: "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen." };
  }
  const d = r && istObjekt(r.daten) ? r.daten : {};
  if (!r || !Number.isInteger(r.status) || r.status >= 500 || !Object.keys(d).length) {
    if (k && typeof k.serverstandNachladen === "function") await k.serverstandNachladen((s) => s);
    return { ok: false, daten: {}, text: "Ausgang unklar: Möglicherweise wurde gespeichert. Der Stand ist neu geladen — bitte prüfen." };
  }
  if (r.status === 200 && d.ok === true) {
    if (k && typeof k.serverstandNachladen === "function") await k.serverstandNachladen((s) => s);
    return { ok: true, daten: d, text: "" };
  }
  if ((d.code === "nachweis-geaendert" || d.code === "konflikt") && k && typeof k.serverstandNachladen === "function") {
    await k.serverstandNachladen((s) => s);
  }
  return { ok: false, daten: d, text: eaAbsageText(d) };
}

export function EinsatzAuswertungAktivierung({ sitz, akt, api = SP }) {
  const m = sitz && sitz.mandant;
  if (!auswertungAn("einsatzAuswertungSchalter") || !m || !sitz.person || sitzGesperrt(sitz) || sitz.rolle === "betreiber") return null;
  if (!(darf(sitz, "org.edit") && darf(sitz, "plan.publish"))) return null;
  /* Auch im selben Betrieb dürfen Erklärungen und Formulare nicht auf eine
     andere Leitung oder einen neuen Mitbestimmungsnachweis übergehen. */
  const nachweis = m.einstellungen?.mitbestimmungsnachweis;
  const stand = JSON.stringify([sitz.person.id, sitz.zugangRolle, sitz.zweifaktor, nachweis?.stand, nachweis?.vertretung]);
  return (
    <Fragment key={String(m.id)}>
      <Karte key={stand} akt={akt} m={m} api={api} />
    </Fragment>);
}

function Karte({ akt, m, api }) {
  const lage = einsatzAuswertungLage(m);
  const [meldung, setMeldung] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [nachweisOffen, setNachweisOffen] = useState(!lage.nachweis);
  const [form, setForm] = useState(() => nachweisFormularAus(lage.nachweis));
  const [dokumentationRef, setDokumentationRef] = useState("");
  const [ohneBestaetigt, setOhneBestaetigt] = useState(false);
  const [rechts, setRechts] = useState("");
  const [deaktGrund, setDeaktGrund] = useState("");
  const k = akt && typeof akt.entwurfKontext === "function" ? akt.entwurfKontext() : null;

  const lauf = async (fn, nachher) => {
    if (laeuft) return;
    setLaeuft(true); setMeldung("");
    try {
      const e = await fn();
      setMeldung(e.text || "");
      if (nachher) nachher(e);
    } finally { setLaeuft(false); }
  };

  const feld = (name) => (ev) => setForm((f) => ({ ...f, [name]: ev.target.value }));
  const vereinbarung = (i, name) => (ev) => {
    const wert = ev.target.value;
    setForm((f) => ({ ...f, vereinbarungen: f.vereinbarungen.map((v, j) => (j === i ? { ...v, [name]: wert } : v)) }));
  };
  const keineImForm = form.vertretung === "keine";
  const modusOhne = lage.modus === "ohne_vertretung";
  const aktivierenMoeglich = !!lage.nachweis && gueltigerText(rechts, 10, 1000)
    && (modusOhne ? ohneBestaetigt === true : gueltigerText(dokumentationRef, 3, 300));
  const pillTon = lage.aktiv ? "ok" : (lage.neuZuBestaetigen ? "warn" : undefined);
  const pillText = lage.aktiv ? T.an : (lage.neuZuBestaetigen ? T.neuPruefen : T.aus);

  const einschalten = () => {
    if (!lage.nachweis || !aktivierenMoeglich || !bestaetigen(T.einschaltenFrage)) return;
    const rumpf = modusOhne
      ? { aktion: "aktivieren", nachweisStand: lage.nachweis.stand, ohneVertretungBestaetigt: true, rechtsgrundlage: rechts.trim() }
      : { aktion: "aktivieren", nachweisStand: lage.nachweis.stand, dokumentationRef: dokumentationRef.trim(), rechtsgrundlage: rechts.trim() };
    lauf(() => eaRufen(k, rumpf, api), (e) => {
      if (e.ok) {
        setMeldung("Einsatzauswertung und Nachweise sind für diesen Betrieb freigeschaltet.");
        setDokumentationRef(""); setOhneBestaetigt(false); setRechts("");
      }
    });
  };

  const deaktivieren = () => {
    if (!bestaetigen(T.deaktivierenFrage)) return;
    const grund = deaktGrund.trim();
    const rumpf = grund ? { aktion: "deaktivieren", grund } : { aktion: "deaktivieren" };
    lauf(() => eaRufen(k, rumpf, api), (e) => {
      if (e.ok) {
        setMeldung("Einsatzauswertung und Nachweise sind für diesen Betrieb deaktiviert.");
        setDeaktGrund("");
      }
    });
  };

  return (
    <Card className="c15-ea-akt-karte" data-einsatzauswertung-aktivierung style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={pillTon}>{pillText}</Pill>}>{T.titel}</CardHead>
      <div className="c15-ea-akt">
        <div>{T.einfuehrung}</div>
        {meldung && <div role="status" className="c15-ea-status">{meldung}</div>}
        {lage.neuZuBestaetigen && <div role="alert" className="c15-ea-warn">{T.standGeaendert}</div>}

        <section className="c15-ea-abschnitt" aria-label={T.schritt1}>
          <h2 className="c15-ea-ueberschrift">{T.schritt1}</h2>
          <div>
            {lage.nachweis
              ? `${T.nachweisStand}: Stand ${lage.nachweis.stand}, ${vertretungName(lage.nachweis.vertretung)}, ${tag(lage.nachweis.am)}${wer(m, lage.nachweis.von) ? `, ${wer(m, lage.nachweis.von)}` : ""}`
              : T.keinNachweis}
          </div>
          {lage.nachweis && modusOhne && text(lage.nachweis.keineVertretungGrund) && (
            <div>{`Begründung: ${lage.nachweis.keineVertretungGrund}`}</div>
          )}
          <div className="c15-ea-aktionen">
            <Btn size="sm" disabled={laeuft} onClick={() => setNachweisOffen((o) => !o)}>
              {nachweisOffen ? T.nachweisSchliessen : T.nachweisBearbeiten}
            </Btn>
          </div>
          {nachweisOffen && (
            <div className="c15-ea-box">
              <div>{NACHWEIS_HINWEIS}</div>
              <Field label={T.vertretung}>
                <Sel value={form.vertretung} className="c15-ea-feld" onChange={(ev) => setForm((f) => ({
                  ...f,
                  vertretung: ev.target.value,
                  vereinbarungen: ev.target.value === "keine" ? [] : (f.vereinbarungen.length ? f.vereinbarungen : [leereVereinbarung()]),
                }))}>
                  {VERTRETUNG_WAHL.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </Sel>
              </Field>
              {keineImForm ? (
                <Field label={T.keineGrund}>
                  <textarea className="inp c15-ea-feld" rows={3} value={form.keineVertretungGrund} maxLength={500} onChange={feld("keineVertretungGrund")} />
                </Field>
              ) : (
                form.vereinbarungen.map((v, i) => (
                  <fieldset key={i} className="c15-ea-box">
                    <legend>{`${T.vereinbarung} ${i + 1}`}</legend>
                    <Field label={T.art}>
                      <Sel value={v.art} className="c15-ea-feld" onChange={vereinbarung(i, "art")}>
                        {VEREINBARUNG_WAHL.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </Sel>
                    </Field>
                    <Field label={T.bezeichnung}><Inp value={v.bezeichnung} maxLength={200} className="c15-ea-feld" onChange={vereinbarung(i, "bezeichnung")} /></Field>
                    <Field label={T.datum}><Inp type="date" value={v.abgeschlossenAm} className="c15-ea-feld" onChange={vereinbarung(i, "abgeschlossenAm")} /></Field>
                    <Field label={T.gegenstand}><Inp value={v.gegenstand} maxLength={500} className="c15-ea-feld" onChange={vereinbarung(i, "gegenstand")} /></Field>
                    <Field label={T.fundstelle}><Inp value={v.fundstelle} maxLength={300} className="c15-ea-feld" onChange={vereinbarung(i, "fundstelle")} /></Field>
                    {form.vereinbarungen.length > 1 && (
                      <div className="c15-ea-aktionen">
                        <Btn size="sm" kind="quiet" onClick={() => setForm((f) => ({ ...f, vereinbarungen: f.vereinbarungen.filter((_, j) => j !== i) }))}>{T.weg}</Btn>
                      </div>
                    )}
                  </fieldset>
                ))
              )}
              {!keineImForm && form.vereinbarungen.length < VEREINBARUNGEN_MAX && (
                <div className="c15-ea-aktionen">
                  <Btn size="sm" onClick={() => setForm((f) => ({ ...f, vereinbarungen: [...f.vereinbarungen, leereVereinbarung()] }))}>{T.hinzu}</Btn>
                </div>
              )}
              <label className="c15-ea-check">
                <input type="checkbox" checked={form.hinweisGelesen} onChange={(ev) => setForm((f) => ({ ...f, hinweisGelesen: ev.target.checked }))} />
                <span>{T.gelesen}</span>
              </label>
              <div className="c15-ea-aktionen">
                <Btn kind="primary" disabled={laeuft} onClick={() => lauf(() => nachweisSpeichern(k, form), (e) => {
                  if (e.ok) { setForm((f) => ({ ...f, hinweisGelesen: false })); setNachweisOffen(false); }
                })}>{T.speichern}</Btn>
              </div>
            </div>
          )}
        </section>

        <section className="c15-ea-abschnitt" aria-label={T.schritt2}>
          <h2 className="c15-ea-ueberschrift">{T.schritt2}</h2>
          {lage.aktiv ? (
            <div className="c15-ea-meta">
              <div>{`${lage.vertretungsModus === "ohne_vertretung" ? T.modusOhne : T.modusMit} · Nachweis Stand ${lage.nachweisStandAktiviert}`}</div>
              <div>{`${T.seit} ${tag(lage.aktiviertAm)}${wer(m, lage.aktiviertVon) ? `, ${T.von} ${wer(m, lage.aktiviertVon)}` : ""}`}</div>
              {lage.dokumentationRef && <div>{`Dokumentationsreferenz: ${lage.dokumentationRef}`}</div>}
              {lage.vertretungsModus === "ohne_vertretung" && <div>Ohne Vertretung ausdrücklich erklärt.</div>}
              {lage.rechtsgrundlage && <div>{`Rechtsgrundlage: ${lage.rechtsgrundlage}`}</div>}
            </div>
          ) : (
            <div className="c15-ea-box">
              {!lage.nachweis && <div>{T.erstNachweis}</div>}
              {lage.nachweis && (
                <div className="c15-ea-status">{modusOhne ? T.modusOhne : T.modusMit}</div>
              )}
              {lage.nachweis && !modusOhne && (
                <Field label={T.dokumentationRef} hint={T.dokumentationHinweis}>
                  <Inp value={dokumentationRef} maxLength={300} className="c15-ea-feld" onChange={(ev) => setDokumentationRef(ev.target.value)} />
                </Field>
              )}
              {lage.nachweis && modusOhne && (
                <label className="c15-ea-check">
                  <input type="checkbox" checked={ohneBestaetigt} onChange={(ev) => setOhneBestaetigt(ev.target.checked)} />
                  <span>{T.ohneErklaerung}</span>
                </label>
              )}
              <Field label={T.rechtsgrundlage} hint={T.rechtsHinweis}>
                <textarea className="inp c15-ea-feld" rows={3} value={rechts} maxLength={1000} onChange={(ev) => setRechts(ev.target.value)} />
              </Field>
              <div className="c15-ea-aktionen">
                <Btn kind="primary" disabled={laeuft || !aktivierenMoeglich} onClick={einschalten}>
                  {lage.neuZuBestaetigen ? T.neuBestaetigen : T.einschalten}
                </Btn>
              </div>
            </div>
          )}
          {lage.aktiviert && (
            <div className="c15-ea-meta">
              <Field label={T.deaktivierenGrund}>
                <Inp value={deaktGrund} maxLength={500} className="c15-ea-feld" onChange={(ev) => setDeaktGrund(ev.target.value)} />
              </Field>
              <div className="c15-ea-aktionen">
                <Btn kind="danger" disabled={laeuft} onClick={deaktivieren}>{T.deaktivieren}</Btn>
              </div>
            </div>
          )}
        </section>
      </div>
    </Card>
  );
}
