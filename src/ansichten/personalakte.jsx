/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { kuenftigerBeginn, luecken, zeitraeume, aktuellerBeginn } from "../../server/lib/beschaeftigung.mjs";
import { austrittWertFehler } from "../../server/lib/austritt.mjs";
import { useState } from "react";
import { heute, fKurz, fDatum, MON, DOW } from "../lib/datum.js";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { kontoStandText, kontoVerlaufImJahr } from "../lib/kontostand.js";
import { neuVergebenText, NEU_VERGEBEN_LEITUNG } from "../lib/zugangstexte.js";
import { KontobeginnHinweis } from "../komponenten/kontobeginn-hinweis.jsx";
import { kontoZeitraum, urlaubskonto, istStunden, sollStunden, stundenkonto, nachtJahr, darfEinheit, kontoSichtbar, abwArt, teilzeitProfil, kontoVerlauf, pauseAnwesenheitFaelle, offeneErfassung, ABW, eintrittUebernehmen, FENSTER } from "../lib/fachlogik.js";
import { monatsgrenzeUeberschritten } from "../lib/zeitkonten.js";
import { letzteOffeneZeitenErinnerung } from "../lib/betriebserinnerungen.js";
import { darf, krankRolle, nurPruefzugang } from "../lib/berechtigung.js";
import { pad, alterAm, addDays } from "../regelwerk.js";
import { Sheet } from "../ui/leisten.jsx";
import { Pill, KpiRow, Kpi, Lab, Field, Inp, Sel, Schalter, Card, Btn } from "../ui/bausteine.jsx";
import { rollenName } from "../lib/rollen.js";
import { n1, sgn, sgnIst, n1Ist } from "../lib/format.js";
import { UngeprueftHinweis } from "../komponenten/ungeprueft-hinweis.jsx";
import { KontoVerlaufTabelle } from "../komponenten/zeitkonten.jsx";
import { ZeitnachweisKarte } from "../komponenten/zeitnachweis.jsx";
import { PersonStammdaten } from "../komponenten/stammdaten-person.jsx";
import { PersonZugang } from "../komponenten/person-zugang.jsx";
import { ISTDATEN_TEXT, stundenText, pruefHinweis, pruefFallText, vormonateMitPruefung, PAUSE_ANWESENHEIT_TEXT } from "../istdaten.js";
import { C } from "../farben.js";
import { Icon } from "../gestalt/icons.jsx";
import { BESCHAEFTIGUNGSMODELLE, modellVon } from "../beschaeftigung.js";
import { Einwilligungen, einwilligungenOffen } from "../ansichten/einwilligungen.jsx";
import { Hinweisband, Fehlerband } from "../gestalt/ansichten.jsx";
import { NUM, lesbar } from "../ui/thema.js";
import { LinienDiagramm } from "../ui/diagramme.jsx";
import { entgeltHinweis, entgeltZusatz } from "../abwesenheitsarten.js";
import { EinsatzregelListe } from "./einsatzregelliste.jsx";
import { EinsatzAuswertungKarte, EinsatzNachweisKarte } from "../komponenten/einsatz-auswertung.jsx";
import { ArbeitszeitverteilungKarte, OhneGutschriftHinweis } from "./arbeitszeitverteilung.jsx";
import { UrlaubsanspruchKarte } from "./urlaubsanspruch.jsx";
import { UrlaubsfristenKarte } from "./urlaubsfristen.jsx";
import { Verfuegbarkeit } from "./verfuegbarkeit.jsx";
import { darfHoechstzahlUeberschreiten } from "../warnstufen.js";
import { pruefeBereitschaftOptOut, optOutWirksamAm, OPT_OUT_WIDERRUFSFRIST_MONATE, OPT_OUT_MAX_STUNDEN } from "../../server/lib/modul-bereitschaftsdienst.mjs";

const OPT_OUT_STATUS_META = Object.freeze({
  aktiv: { tone: "ok", text: "Wirksam" },
  widerrufen_in_frist: { tone: "warn", text: "Widerrufen (Frist läuft)" },
  widerrufen_abgelaufen: { tone: "neutral", text: "Widerrufen (abgelaufen)" },
  befristung_abgelaufen: { tone: "neutral", text: "Befristung abgelaufen" },
  noch_nicht_gueltig: { tone: "warn", text: "Noch nicht gültig" },
  ungueltig: { tone: "danger", text: "Ungültiger Eintrag" },
  keine_einwilligung: { tone: "neutral", text: "Kein Opt-out" },
});

/** PB-34 / FEHL-01: Freitextfreie Opt-out-Einwilligung für Bereitschaftsdienst (§ 7 Abs. 2a, Abs. 7 ArbZG). */
export function BereitschaftOptOutKarte({ p, akt, darfBearbeiten = false }) {
  const aktuell = p && p.bereitschaftOptOut && typeof p.bereitschaftOptOut === "object" ? p.bereitschaftOptOut : null;
  const [erteilt, setErteilt] = useState(aktuell ? aktuell.erteilt === true : false);
  const [schriftlich, setSchriftlich] = useState(aktuell ? aktuell.schriftlich === true : false);
  const [seit, setSeit] = useState(aktuell && typeof aktuell.seit === "string" ? aktuell.seit : "");
  const [widerrufenAm, setWiderrufenAm] = useState(aktuell && typeof aktuell.widerrufenAm === "string" ? aktuell.widerrufenAm : "");
  const [wirksamBis, setWirksamBis] = useState(aktuell && typeof aktuell.wirksamBis === "string" ? aktuell.wirksamBis : "");
  const [fehler, setFehler] = useState(/** @type {string | null} */ (null));

  const stand = optOutWirksamAm(p, heute());
  const meta = OPT_OUT_STATUS_META[stand.grund] || OPT_OUT_STATUS_META.keine_einwilligung;

  const speichern = () => {
    const kandidat = {
      erteilt,
      schriftlich,
      ...(seit ? { seit } : {}),
      ...(widerrufenAm ? { widerrufenAm } : {}),
      ...(wirksamBis ? { wirksamBis } : {}),
    };
    const grund = pruefeBereitschaftOptOut(kandidat);
    if (grund) { setFehler(grund); return; }
    setFehler(null);
    akt.setzePerson(p.id, "bereitschaftOptOut", kandidat);
  };

  const entfernen = () => {
    setErteilt(false);
    setSchriftlich(false);
    setSeit("");
    setWiderrufenAm("");
    setWirksamBis("");
    setFehler(null);
    akt.setzePerson(p.id, "bereitschaftOptOut", null);
  };

  return (
    <Card data-testid="bereitschaft-optout-karte" style={{ padding: "13px 15px", background: C.bg }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <Lab>Bereitschafts-Opt-out (§ 7 Abs. 2a/7 ArbZG)</Lab>
        <Pill size="sm" tone={meta.tone} data-testid="bereitschaft-optout-status">
          {meta.text}{stand.endetAm ? ` (bis ${fDatum(stand.endetAm)})` : ""}
        </Pill>
      </div>
      <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
        Schriftliche Einwilligung für Bereitschaftsdienst über 48 h bis höchstens {OPT_OUT_MAX_STUNDEN} h/Woche.
        Widerrufsfrist: {OPT_OUT_WIDERRUFSFRIST_MONATE} Monate (§ 7 Abs. 2a/7 ArbZG). Keine Freitextangaben.
      </div>
      {darfBearbeiten ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
              <Schalter an={erteilt} onChange={() => setErteilt((v) => !v)} />
              <span style={{ fontSize: 13.5 }}>Einwilligung erteilt</span>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
              <Schalter an={schriftlich} onChange={() => setSchriftlich((v) => !v)} />
              <span style={{ fontSize: 13.5 }}>Schriftlich vorliegend</span>
            </label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
            <Field label="Gültig seit">
              <Inp type="date" value={seit} onChange={(e) => setSeit(e.target.value)} />
            </Field>
            <Field label="Widerrufen am">
              <Inp type="date" value={widerrufenAm} onChange={(e) => setWiderrufenAm(e.target.value)} />
            </Field>
            <Field label="Befristet bis">
              <Inp type="date" value={wirksamBis} onChange={(e) => setWirksamBis(e.target.value)} />
            </Field>
          </div>
          {fehler && <div role="alert" style={{ fontSize: 12.5, color: C.danger }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn size="sm" kind="primary" onClick={speichern}>Opt-out speichern</Btn>
            {aktuell && <Btn size="sm" kind="quiet" onClick={entfernen}>Opt-out entfernen</Btn>}
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: C.dim, ...NUM }}>
          {aktuell && aktuell.seit ? `Gültig seit ${fDatum(aktuell.seit)}` : "Kein Opt-out hinterlegt"}
          {aktuell && aktuell.widerrufenAm ? ` · Widerrufen am ${fDatum(aktuell.widerrufenAm)}` : ""}
          {aktuell && aktuell.wirksamBis ? ` · Befristet bis ${fDatum(aktuell.wirksamBis)}` : ""}
        </div>
      )}
    </Card>
  );
}



/** S1: Was mit dem Zugang geschieht (server/lib/rueckkehr.mjs). */
export function austrittZugangText(austritt, tag, rolleDerPerson) {
  const leitung = rolleDerPerson === "leitung";
  if (!austritt) return "Nach dem Austrittstag endet der Zugang. Er lebt nicht wieder auf, auch wenn der Austritt danach zurückgenommen wird."
    + (leitung ? ` ${NEU_VERGEBEN_LEITUNG}` : "");
  if (austritt < tag) return `Der frühere Zugang ist beendet und bleibt es, auch nach einer Rücknahme. ${neuVergebenText(rolleDerPerson)}`;
  return `Der Zugang gilt bis einschließlich ${fDatum(austritt)}. Eine Rücknahme bis dahin lässt ihn unverändert.`
    + (leitung ? ` Danach gilt: ${NEU_VERGEBEN_LEITUNG}` : "");
}

/** Wiedereintritt (13.12. Nr. 7B): nur Leitung. Der Server führt die Zeiträume; alte Ansprüche sind Prüfpunkte, nie Übertrag. */
function Wiedereintritt({ sitz, m, p, akt }) {
  const [ab, setAb] = useState("");
  const [einheitId, setEinheit] = useState("");
  const [fehler, setFehler] = useState(/** @type {string | null} */ (null));
  const [laeuft, setLaeuft] = useState(false);
  const [bestaetigen, setBestaetigen] = useState(false);
  if (!sitz || !["leitung", "kunde"].includes(krankRolle(sitz)) || p.anonym) return null;
  const perioden = luecken(p).length ? zeitraeume(p) : null;
  const ausgetreten = !!p.austritt && p.austritt < heute() && !!akt.wiedereintritt && darf(sitz, "staff.edit");
  if (!perioden && !ausgetreten) return null;

  /* Prüfpunkte: Stand am Ende des früheren Zeitraums. */
  const ende = ausgetreten ? p.austritt : perioden && addDays(luecken(p)[luecken(p).length - 1].von, -1);
  const stunden = ende ? stundenkonto(m, p, ende.slice(0, 7)) : null;
  const url = ende ? urlaubskonto(m, p, Number(ende.slice(0, 4))) : null;
  const punkte = [
    typeof stunden === "number" && `Stundenkonto zum ${fDatum(ende)}: ${n1(stunden)} h`,
    /* Austritt und Wiedereintritt im selben Jahr: Ein Jahresrest wäre keinem Zeitraum zuzuordnen. */
    ende && luecken(p).some((u) => u.ab.slice(0, 4) === ende.slice(0, 4)) ? `Urlaub ${ende.slice(0, 4)}: Anspruch beider Zeiträume prüfen`
      : url && typeof url.rest === "number" && `Resturlaub ${ende.slice(0, 4)}: ${n1(url.rest)} Tage`,
  ].filter(Boolean);

  const eintragen = () => {
    if (laeuft) return;
    setFehler(null);
    if (!ab || !einheitId) return setFehler("Bitte Datum und Einheit wählen.");
    setBestaetigen(true);
  };

  const bestaetigtEintragen = async () => {
    if (laeuft) return;
    setFehler(null);
    if (!ab || !einheitId) { setBestaetigen(false); return setFehler("Bitte Datum und Einheit wählen."); }
    setLaeuft(true);
    try {
      const r = await akt.wiedereintritt({ personId: p.id, ab, einheitId });
      if (r && r.fehler) setFehler(r.fehler);
      else setBestaetigen(false);
    } catch (err) {
      setFehler((err && err.message) || "Der Wiedereintritt ließ sich nicht eintragen.");
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div data-wiedereintritt="">
      {perioden && <p>Beschäftigungszeiträume: {perioden.map((z) => `${z.von ? fDatum(z.von) : "?"} – ${z.bis ? fDatum(z.bis) : "laufend"}`).join(" · ")}</p>}
      {punkte.length > 0 && <Hinweisband role="note" titel="Zur Prüfung, nicht automatisch übertragen">
        {punkte.join(" · ")}. Stundenkonto und Urlaub beginnen im neuen Zeitraum neu. Ein Fortbestand wird als Korrektur erfasst.</Hinweisband>}
      {ausgetreten && (<>
        <p>Wiedereintritt: dieselbe Person, neuer Zeitraum. Rolle danach „Beschäftigte“, alte Zugänge und Rechte leben nicht auf. {neuVergebenText("mitarbeiter")}{" "}
          „Austritt zurücknehmen“ ist nur für einen falsch eingetragenen Austritt gedacht.</p>
        <div data-entwurf="">
          <Field label="Wiedereintritt ab"><Inp type="date" value={ab} min={addDays(p.austritt, 1)} onChange={(e) => { setAb(e.target.value); setBestaetigen(false); setFehler(null); }} /></Field>
          <Field label={m.einheitLabel}><Sel value={einheitId} onChange={(e) => { setEinheit(e.target.value); setBestaetigen(false); setFehler(null); }}>
            <option value="">— wählen —</option>
            {m.einheiten.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel></Field>
          <Btn kind="primary" disabled={laeuft} onClick={eintragen}>Wiedereintritt eintragen</Btn>
        </div>
        {bestaetigen && (
          <Hinweisband ton="warn" titel="Wiedereintritt bestätigen" style={{ marginTop: 11 }}>
            <div>Wiedereintritt ab {fDatum(ab)} eintragen? Alle früheren Zugänge dieser Person enden endgültig.</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              <Btn kind="primary" disabled={laeuft} onClick={bestaetigtEintragen}>Verbindlich eintragen</Btn>
              <Btn kind="quiet" disabled={laeuft} onClick={() => setBestaetigen(false)}>Abbrechen</Btn>
            </div>
          </Hinweisband>
        )}
      </>)}
      {fehler && <Fehlerband>{fehler}</Fehlerband>}
    </div>);
}

/** Wer erst später eintritt, hat Einheit und Standort am Eintrittstag (wie die Personalliste) — davor ist er nirgends. */
const stichtag = (p, d0) => (!p.austritt && kuenftigerBeginn(p, d0)) || d0;

/** Fasst das wöchentliche Verfügbarkeitsraster (7 × 3 Fenster, vgl. server/lib/engine/einsatz.mjs) lesbar zusammen. */
function verfuegbarkeitZusammenfassung(v) {
  if (!v || !v.aktiv) {
    return { eingeschraenkt: false, frei: DOW.length * FENSTER.length, gesperrt: [] };
  }
  const raster = Array.isArray(v.raster) ? v.raster : [];
  let frei = 0;
  const gesperrt = [];
  for (let d = 0; d < DOW.length; d++) {
    for (const f of FENSTER) {
      if (raster[d * 3 + f.id] !== false) frei += 1;
      else gesperrt.push(`${DOW[d]} ${f.name}`);
    }
  }
  return { eingeschraenkt: true, frei, gesperrt };
}

/** Steht in einem Feld mit eigenem Knopf etwas noch nicht Gespeichertes? Gespeichert ist, was im Bestand steht — auch
    nach der Rückfrage zu Einteilungen; wird sie abgebrochen, bleibt es ein Entwurf. */
export function akteEntwurfOffen(m, p, { form, vers, eintrittRoh, einw = null, wochenstundenEntwurf = null }, d0) {
  const abwesenheit = (form.art !== "urlaub" || form.von !== d0 || form.bis !== d0)
    && !(m.abwesenheiten || []).some((a) => a.personId === p.id && a.art === form.art && a.von === form.von && a.bis === form.bis);
  const ab = vers.ab || stichtag(p, d0);
  const versetzung = (vers.einheitId !== "" || (ab !== stichtag(p, d0) && ab !== d0))
    && !(p.zugehoerigkeit || []).some((z) => z.einheitId === vers.einheitId && z.ab === ab);
  const wsRoh = wochenstundenEntwurf !== null ? String(wochenstundenEntwurf).trim() : null;
  const wochenstundenOffen = wsRoh !== null && (wsRoh === "" || !Number.isFinite(Number(wsRoh)) || Number(wsRoh) < 0 || Number(wsRoh) !== Number(p.wochenstunden));
  return abwesenheit || versetzung || (eintrittRoh !== "" && eintrittRoh !== p.eintritt)
    || wochenstundenOffen
    || (!!p.mutterschutz && einwilligungenOffen(p, einw));
}

export function Personalakte({ sitz, personId, ym, onClose, akt }) {
  const m = sitz.mandant;
  const p = m.personen.find((x) => x.id === personId);
  const [form, setForm] = useState({ art: "urlaub", von: heute(), bis: heute() });
  const [vers, setVers] = useState({ einheitId: "", ab: "" });
  const [fehler, setFehler] = useState(null);
  const [versFehler, setVersFehler] = useState(null);
  const [eintrittRoh, setEintrittRoh] = useState((p && p.eintritt) || "");
  const [eintrittFehler, setEintrittFehler] = useState(null);
  const [wochenstundenEntwurf, setWochenstundenEntwurf] = useState(/** @type {string | null} */ (null));
  const [einw, setEinw] = useState(null);
  const [urlaubOffen, setUrlaubOffen] = useState(false);
  const [fristenOffen, setFristenOffen] = useState(false);
  const [stammOffen, setStammOffen] = useState(false);
  const [austrittOffen, setAustrittOffen] = useState(false);
  const [austrittDatum, setAustrittDatum] = useState("");
  const [austrittFehler, setAustrittFehler] = useState(/** @type {string | null} */ (null));
  const [verfOffen, setVerfOffen] = useState(false);
  if (!p) return null;
  const jahr = Number(ym.slice(0, 4)), d0 = heute();
  const st = stichtag(p, d0), ab = vers.ab || st;
  const e = m.einheiten.find((x) => x.id === einheitAm(p, st));
  const url = urlaubskonto(m, p, jahr), ist = istStunden(m, p, ym), soll = sollStunden(m, p, ym);
  const kto = stundenkonto(m, p, ym), nacht = nachtJahr(m, p, jahr);
  /* Schreibwege in der Personalakte entsprechen server/lib/rechte.mjs (einheitZusammen): nur mit staff.edit. */
  const editierbar = darf(sitz, "staff.edit");
  const zeigt = kontoSichtbar(sitz, p);
  /* Verfügbarkeit: Bearbeiten exakt nach server/lib/rechte.mjs — SCHREIBEN_VOLL (leitung/planer/kunde mit staff.edit)
     oder eigene Person (SELBST_FELDER, ohne Prüfzugang Betriebsrat). Fremde Personen für subplaner/betriebsrat: nur lesend. */
  const istEigenePerson = !!sitz.person && p.id === sitz.person.id;
  const kannVerfuegbarkeitBearbeiten = (editierbar && ["leitung", "planer", "kunde"].includes(krankRolle(sitz)))
    || (istEigenePerson && !nurPruefzugang(sitz) && p.imSchichtdienst !== false);
  const kannVerfuegbarkeitSehen = editierbar
    || istEigenePerson
    || darfEinheit(sitz, einheitAm(p, st))
    || !!(p.verfuegbarkeit && typeof p.verfuegbarkeit === "object");
  const verfZusammen = verfuegbarkeitZusammenfassung(p.verfuegbarkeit);
  const nm = Array.from({ length: 12 }, (_, i) => istStunden(m, p, `${jahr}-${pad(i + 1)}`).nacht);
  const maxN = Math.max(1, ...nm);
  /* A11Y-2 (Review #445): Monat der Ansicht; die Monatswerte als Text für Vorlesesoftware (nicht nur im title). */
  const mAkt = Number(ym.slice(5)) - 1;
  const nachtText = `Nachtstunden je Monat ${jahr}: ${nm.map((v, i) =>
    `${MON[i]} ${v === null || v === undefined ? "keine Angabe" : `${n1(v)} Stunden`}`).join(", ")}; Monat der Ansicht: ${MON[mAkt]}`;

  const eintragen = () => {
    setFehler(null);
    if (form.bis < form.von) return setFehler("Das Ende liegt vor dem Beginn.");
    const k = (m.abwesenheiten || []).find((a) => a.personId === p.id && a.von <= form.bis && form.von <= a.bis);
    if (k) return setFehler(`Überschneidet sich mit ${abwArt(k.art).label} vom ${fKurz(k.von)} bis ${fKurz(k.bis)}. Bestehenden Eintrag zuerst kürzen oder löschen.`);
    akt.neueAbwesenheit(p.id, form.art, form.von, form.bis);
  };

  const austrittUebernehmen = () => {
    const datum = austrittDatum.trim();
    if (!datum) { setAustrittFehler("Bitte ein Austrittsdatum (JJJJ-MM-TT) eingeben."); return; }
    const grund = austrittWertFehler(datum, aktuellerBeginn(p));
    if (grund) { setAustrittFehler(grund); return; }
    const aktivL = (x) => x.rolle === "leitung" && (x.status === undefined || x.status === null || x.status === "aktiv")
      && !x.anonym && !x.austritt && !x.zugangRuht;
    if (p.rolle === "leitung" && !(m.personen || []).some((x) => x.id !== p.id && aktivL(x))) {
      setAustrittFehler("Für die letzte Organisationsleitung kann kein Austritt eingetragen werden. Erst eine Nachfolge bestimmen.");
      return;
    }
    setAustrittFehler(null);
    setAustrittOffen(false);
    akt.setzeAustritt(p.id, datum);
  };

  const wsRoh = wochenstundenEntwurf !== null ? wochenstundenEntwurf.trim() : null;
  const wochenstundenFehler = wsRoh !== null && (wsRoh === "" || !Number.isFinite(Number(wsRoh)) || Number(wsRoh) < 0)
    ? "Bitte gültige Wochenstunden (ab 0) angeben."
    : null;
  const andereEinheiten = m.einheiten.filter((x) => x.id !== einheitAm(p, st));
  const keineWeitereEinheit = andereEinheiten.length === 0;
  return (<>
    <Sheet open onClose={onClose} titel={`${p.vorname} ${p.nachname}`} width={800} sofort
      erledigt={!akteEntwurfOffen(m, p, { form, vers, eintrittRoh, einw, wochenstundenEntwurf }, d0) && !urlaubOffen && !fristenOffen && !stammOffen && !verfOffen}>
      <div style={{ display: "flex", gap: 9, alignItems: "center", marginBottom: 22, flexWrap: "wrap" }}>
        <Pill tone="accent">{e ? e.name : "ohne Zuordnung"}</Pill>{p.funktion && <Pill>{p.funktion}</Pill>}
        {(p.eintritt === null || p.eintritt === "") && <Pill tone="warn">Eintritt fehlt</Pill>}
        {(m.standorte || []).length > 1 && <Pill>{((m.standorte || []).find((x) => x.id === (e || {}).standortId) || {}).name || "—"}</Pill>}
        {p.springer && <Pill>Springer</Pill>}
        {p.teilzeit && p.teilzeit.aktiv && <Pill>Teilzeit {Math.round(teilzeitProfil(m, p).quote * 100)} %</Pill>}
        <Pill>{rollenName(m, p.rolle)}</Pill><Pill>{n1(p.wochenstunden)} h/Woche</Pill>
        {st !== d0 && <Pill tone="warn">Eintritt am {fDatum(st)}</Pill>}
        {p.austritt && <Pill tone="danger">{p.austritt < d0 ? "ausgetreten" : "Austritt zum"} {fDatum(p.austritt)}</Pill>}
      </div>

      {zeigt && (<>
        <KpiRow min={190}>
          <Kpi label="Resturlaub" value={url.beiLeitung || url.rest === null ? "–" : url.rest} unit={url.beiLeitung || url.rest === null ? "" : "Tage"} tone={url.beiLeitung || url.rest === null ? undefined : url.rest < 5 ? "warn" : "ok"} sub={url.beiLeitung ? url.vermerk : url.anspruch === null ? "nicht hinterlegt" : `${url.genommen} von ${url.anspruch} genommen${url.verteilungOffen ? ` · ${url.verteilungOffen} davon vorläufig (Arbeitstage nicht hinterlegt)` : ""}${url.verteilungUngezaehlt ? ` · ${url.verteilungUngezaehlt} Urlaubstag(e) nicht bewertbar, Arbeitszeitverteilung fehlt` : ""}${url.pruefen ? ` · Zur Prüfung: ${url.pruefen.join("; ")}` : ""}`} />
          <Kpi label={`Stunden ${MON[Number(ym.slice(5)) - 1]}`} value={ist.nichtVerfuegbar ? "–" : sgn(ist.gesamt - soll)} unit="h"
            tone={ist.nichtVerfuegbar ? undefined : Math.abs(ist.gesamt - soll) < 7 ? "ok" : "warn"}
            sub={ist.nichtVerfuegbar ? ISTDATEN_TEXT : `${n1(ist.gesamt)} von ${n1(soll)} h${ist.verteilungOffen ? ` · ${ist.verteilungOffen} Abwesenheitstag(e) ohne Arbeitszeitverteilung` : ""}`} />
          <Kpi label="Konto kumuliert" value={sgnIst(kto)} unit="h" tone={kto === null ? undefined : Math.abs(kto) < 18 ? "ok" : "warn"}
            sub={kto === null && kontoZeitraum(m, p, ym).begonnen ? ISTDATEN_TEXT : kontoStandText(m, p, ym)} />
          <Kpi label={`Nachtstunden ${jahr}`} value={n1Ist(nacht.stunden)} unit="h" sub={`${stundenText(nacht.anzahl, String)} Nachtdienste`} />
        </KpiRow>
        {kto !== null && <KontobeginnHinweis sitz={sitz} akt={akt} person={p} ym={ym} onWeg={onClose} style={{ marginTop: 14 }} />}
        {(() => {
          const mg = !ist.nichtVerfuegbar ? monatsgrenzeUeberschritten(p, ist.gesamt) : null;
          return mg && (
            <Hinweisband ton="warn" titel={`Zulässige Monatsstunden überschritten · ${MON[mAkt]} ${jahr}`}>
              {n1(mg.ist)} h von zulässigen {n1(mg.grenze)} h ({n1(mg.ueberschreitung)} h darüber).
            </Hinweisband>);
        })()}
        <div style={{ margin: "24px 0" }}>
          <Lab style={{ marginBottom: 11 }}>Nachtarbeit im Jahresverlauf</Lab>
          {/* A11Y-2: eine Grafik mit Namen (alle Monatswerte); die Spalten sind aria-hidden (keine doppelte Ansage).
              Der Monat der Ansicht ist zusätzlich ohne Farbe markiert: Buchstabe fett und unterstrichen (1.4.1). */}
          <div role="img" aria-label={nachtText} style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 72 }}>
            {nm.map((v, i) => (<div key={i} aria-hidden="true" style={{ flex: 1, textAlign: "center" }}>
              <div title={`${MON[i]}: ${n1Ist(v)} h`} style={{ height: Math.max(3, ((v || 0) / maxN) * 56),
                background: i === mAkt ? C.accent : C.steuer, borderRadius: "var(--v4-r-klein) var(--v4-r-klein) 0 0",
                transition: "height .4s" }} />
              <div style={{ fontSize: 10, color: i === mAkt ? C.text : C.dimmer, marginTop: 5,
                fontWeight: i === mAkt ? 700 : undefined, textDecoration: i === mAkt ? "underline" : undefined }}>{MON[i].slice(0, 1)}</div></div>))}
          </div>
        </div>
      </>)}

      <PersonStammdaten key={`stamm-${p.id}`} sitz={sitz} m={m} p={p} akt={akt} onOffen={setStammOffen} />

      <PersonZugang key={`zugang-${p.id}`} sitz={sitz} p={p} />

      <UrlaubsfristenKarte key={p.id} sitz={sitz} m={m} p={p} akt={akt} onOffen={setFristenOffen} />

      <Lab style={{ marginBottom: 11 }}>Qualifikationen</Lab>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 22 }}>
        {(m.qualifikationen || []).map((q) => { const an = (p.qualifikationen || []).includes(q.id);
          /* aria-pressed: Umschalter sagen ihren Zustand, nicht nur über Farbe und Haken (WCAG 4.1.2). */
          return (<button key={q.id} type="button" aria-pressed={an} disabled={!editierbar} onClick={() => akt.toggleQual(p.id, q.id)} className="btn btn-sm"
            style={{ background: an ? `${q.farbe}1C` : C.bg, color: an ? lesbar(q.farbe, 5.5) : C.dimmer, fontWeight: 600 }}>
            {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{q.name}</button>); })}
      </div>

      {!editierbar && darfEinheit(sitz, einheitAm(p, st)) && Array.isArray(p.planungsregeln) && (
        <div className="karte" style={{ padding: 16, marginBottom: 22 }}>
          <EinsatzregelListe regeln={p.planungsregeln} />
        </div>)}

      {kannVerfuegbarkeitSehen && (
        <section aria-label="Verfügbarkeit" data-testid="personalakte-verfuegbarkeit" style={{ marginBottom: 22 }}>
          <Lab style={{ marginBottom: 11 }}>Verfügbarkeit</Lab>
          <Card style={{ padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
              <Pill size="sm" tone={!verfZusammen.eingeschraenkt ? "ok" : verfZusammen.frei < 8 ? "warn" : "neutral"}>
                {verfZusammen.eingeschraenkt ? `${verfZusammen.frei} von 21 frei` : "Uneingeschränkt"}
              </Pill>
              {kannVerfuegbarkeitBearbeiten && !!akt && typeof akt.setzeVerfuegbarkeit === "function" && (
                <Btn size="sm" onClick={() => setVerfOffen(true)}>Verfügbarkeit bearbeiten</Btn>
              )}
            </div>
            <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, ...NUM }}>
              {!verfZusammen.eingeschraenkt
                ? "Jederzeit einsetzbar — keine wöchentliche Einschränkung hinterlegt."
                : verfZusammen.gesperrt.length === 0
                  ? "Einschränkung aktiv, aktuell sind alle 21 Zeitfenster freigegeben."
                  : verfZusammen.frei === 0
                    ? "Alle 21 wöchentlichen Zeitfenster sind gesperrt."
                    : `Gesperrte Zeitfenster: ${verfZusammen.gesperrt.join(", ")}.`}
            </div>
            {verfZusammen.eingeschraenkt && verfZusammen.frei < 8 && (
              <div style={{ fontSize: 12.5, color: C.warn, marginTop: 8, lineHeight: 1.45 }}>
                Bei {verfZusammen.frei} freigegebenen Zeitfenstern ist eine Einplanung kaum möglich.
              </div>
            )}
            {!kannVerfuegbarkeitBearbeiten && (
              <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 8, lineHeight: 1.45 }}>
                {nurPruefzugang(sitz)
                  ? "Nur lesend (Prüfzugang)."
                  : "Nur lesend — änderbar durch die Person selbst, Planung oder Leitung."}
              </div>
            )}
          </Card>
        </section>
      )}

      {editierbar && (<>
        <Lab style={{ marginBottom: 11 }}>Beschäftigungsform</Lab>
        <div className="karte" style={{ padding: 16, marginBottom: 22 }}>
          <div style={{ display: "grid", gap: 13 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Wochenstunden" hint={`Vollzeit sind ${n1(m.einstellungen.sollWochenstunden)} h.`} fehler={wochenstundenFehler}>
                <Inp type="number" min={0} step="0.5" value={wochenstundenEntwurf !== null ? wochenstundenEntwurf : p.wochenstunden}
                  onChange={(e) => {
                    const roh = e.target.value;
                    setWochenstundenEntwurf(roh);
                    if (roh.trim() === "") return;
                    const wert = Number(roh);
                    if (Number.isFinite(wert) && wert >= 0) akt.setzePerson(p.id, "wochenstunden", wert);
                  }}
                  onBlur={() => { if (!wochenstundenFehler) setWochenstundenEntwurf(null); }} /></Field>
              <Field label="Verteilung">
                <Sel value={p.springer ? "springer" : (p.teilzeit && p.teilzeit.aktiv ? p.teilzeit.modus : "voll")}
                  onChange={(e) => akt.setzeBeschaeftigung(p.id, e.target.value)}>
                  <option value="voll">Volle Rotation</option>
                  <option value="quote">Teilzeit · anteilige Dienste</option>
                  <option value="wochentage">Teilzeit · feste Wochentage</option>
                  <option value="springer">Springerpool · keine Rotation</option>
                </Sel></Field>
            </div>
            {/* Das Modell ist optional. Fehlt es, leitet die Anwendung es aus der
                Verteilung ab (Voll- oder Teilzeit); hinterlegt wird nur, was von
                Regeln gebraucht wird — etwa Werkstudent. Nur mit staff.edit:
                Die Schichtverantwortung bekommt beide Felder nicht
                (RECHTEMATRIX.md ²³) und sieht oben nur die neutralen Einsatzregeln. */}
            {/* Datenreview PR #130 (2): Eintrittsdatum bearbeiten. Ein leeres Feld überschreibt kein bestehendes
                Datum, ein gültiges wird übernommen, ein ungültiges ist ein Fehler (eintrittUebernehmen). Ohne
                Eintritt ist die Person an keinem Tag im Dienst (kein Plan, kein Soll, keine Abrechnung). */}
            {!luecken(p).length && <div data-entwurf="" style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "end" }}>
              <Field label="Eintrittsdatum"
                hint={p.eintritt ? `Bisher ${fDatum(p.eintritt)}. Leer lassen ändert nichts.`
                  : "Eintritt fehlt: Die Person wird erst ab dem Eintrittsdatum geplant und abgerechnet."}>
                <Inp type="date" value={eintrittRoh} aria-invalid={eintrittFehler ? "true" : undefined}
                  onChange={(e) => { setEintrittRoh(e.target.value); setEintrittFehler(null); }} /></Field>
              <Btn onClick={() => {
                const r = eintrittUebernehmen(p, eintrittRoh);
                if (!r.ok) { setEintrittFehler(r.fehler); return; }
                akt.setzeEintritt(p.id, eintrittRoh);
              }}>Übernehmen</Btn>
            </div>}
            {eintrittFehler && <div role="alert" style={{ color: C.danger, fontSize: 13, fontWeight: 600 }}>{eintrittFehler}</div>}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Beschäftigungsmodell"
                hint={p.beschaeftigungsmodell ? "Regeln, die an dieses Modell gebunden sind, wirken auf diese Person."
                  : `Nicht angegeben — gilt als ${(BESCHAEFTIGUNGSMODELLE.find((x) => x.id === modellVon(p)) || {}).label}.`}>
                <Sel value={p.beschaeftigungsmodell || ""}
                  onChange={(e) => akt.setzePerson(p.id, "beschaeftigungsmodell", e.target.value || null)}>
                  <option value="">Nicht angegeben</option>
                  {BESCHAEFTIGUNGSMODELLE.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </Sel></Field>
              {(p.beschaeftigungsmodell === "minijob" || p.beschaeftigungsmodell === "midijob") && (
                <Field label="Zulässige Stunden je Monat"
                  hint="Aus der Verdienstgrenze und dem Stundenlohn zu berechnen. CENTRIC kennt keinen Lohn.">
                  <Inp type="number" step="0.5" value={p.stundenGrenzeMonat == null ? "" : p.stundenGrenzeMonat}
                    onChange={(e) => akt.setzePerson(p.id, "stundenGrenzeMonat", e.target.value === "" ? null : Number(e.target.value))} /></Field>)}
            </div>
            {/* --- Schutzvorschriften ---

                Ohne diese drei Angaben kann die Prüfung nicht wissen, dass
                ein Plan für diese Person unzulässig ist. Sie sind bewusst
                sparsam gehalten: Ein Geburtsdatum, zwei Merkmale — mehr
                braucht es nicht, und mehr gehört auch nicht erfasst. */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Geburtsdatum"
                hint="Nur für den Jugendarbeitsschutz. Bleibt leer, wenn nicht nötig.">
                <Inp type="date" value={p.geburtstag || ""}
                  onChange={(e) => akt.setzePerson(p.id, "geburtstag", e.target.value || null)} /></Field>
              <div style={{ display: "flex", flexDirection: "column", gap: 9, justifyContent: "center" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
                  <Schalter an={!!p.mutterschutz}
                    onChange={() => akt.setzePerson(p.id, "mutterschutz", !p.mutterschutz)} />
                  <span style={{ fontSize: 13.5 }}>Mutterschutz</span></label>
                <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer" }}>
                  <Schalter an={!!p.schwerbehindert}
                    onChange={() => akt.setzePerson(p.id, "schwerbehindert", !p.schwerbehindert)} />
                  <span style={{ fontSize: 13.5 }}>Schwerbehinderung</span></label>
              </div>
            </div>
            {(p.mutterschutz || p.schwerbehindert
              || (alterAm(p.geburtstag, heute()) !== null && alterAm(p.geburtstag, heute()) < 18)) && (
              <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55,
                background: C.accentLight, padding: "10px 13px", borderRadius: "var(--v4-r-klein)" }}>
                {alterAm(p.geburtstag, heute()) !== null && alterAm(p.geburtstag, heute()) < 18
                  && "Unter 18: keine Nachtarbeit, höchstens acht Stunden täglich (JArbSchG). "}
                {p.mutterschutz
                  && "Mutterschutz: Nacht- und Sonntagsarbeit nur mit Einwilligung und Genehmigung (MuSchG). "}
                {p.schwerbehindert
                  && "Schwerbehinderung: auf Verlangen von Mehrarbeit über acht Stunden freizustellen (§ 207 SGB IX). "}
                Die Prüfung meldet Verstöße unter „Schutzvorschriften".
              </div>)}
            {p.mutterschutz && <Einwilligungen p={p} akt={akt} entwurf={einw} setEntwurf={setEinw} />}
            {(darf(sitz, "staff.edit") || p.bereitschaftOptOut) && (
              <BereitschaftOptOutKarte p={p} akt={akt} darfBearbeiten={darf(sitz, "staff.edit")} />
            )}

            {p.teilzeit && p.teilzeit.aktiv && p.teilzeit.modus === "wochentage" && (
              <div>
                <Lab style={{ marginBottom: 8 }}>Arbeitstage</Lab>
                <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }} role="group" aria-label="Arbeitstage Teilzeit">
                  {DOW.map((wt, i) => {
                    const an = (p.teilzeit.wochentage || []).includes(i);
                    /* A11Y-1: Zustand für Vorlesesoftware (aria-pressed, 4.1.2) und nicht nur über die Fläche:
                       gewählt zeigt den Haken wie bei den Qualifikationen (1.4.1, 1.4.11). */
                    return <button key={i} onClick={() => akt.toggleWochentag(p.id, i)} className="btn btn-sm"
                      aria-pressed={an}
                      style={{ background: an ? C.lineSoft : C.bg,
                        color: an ? C.text : C.dimmer, fontWeight: 600, minWidth: 44 }}>
                      {an && <Icon n="haken" size={13} strokeWidth={2.4} />}{wt}</button>; })}
                </div>
              </div>)}
            {(() => { const prof = teilzeitProfil(m, p);
              return (
                <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
                  {p.springer
                    ? "Springer folgen keiner Schichtfolge. Sie werden gezielt eingeteilt und stehen in der Ersatzsuche ganz oben."
                    : prof.modell
                      ? `Eigenes Schichtmodell: ${prof.dienste} von ${prof.gesamt} Diensten je Modellzyklus.${prof.teilzeit && prof.modus !== "wochentage" ? " Die Teilzeit steckt im Modell; eine Quote dünnt es nicht zusätzlich aus." : ""}`
                      : prof.teilzeit
                      ? `Leistet ${prof.dienste} von ${prof.gesamt} Diensten je Zyklus — das entspricht ${Math.round(prof.quote * 100)} Prozent. Die Dienste werden gleichmäßig über den Zyklus verteilt.`
                      : "Volle Rotation nach der Schichtfolge der Einheit."}
                </div>); })()}
            {/* Entscheidung 2026-12-12 Nr. 1: Konfigurationsweg für Beschäftigte ohne feste Schichtfolge (nur staff.edit). */}
            {darf(sitz, "staff.edit") && <ArbeitszeitverteilungKarte m={m} p={p} akt={akt} jahr={jahr} />}
            {/* Entscheidung 2026-12-12 (19:00) Abschnitt 4: Teil-, Mindest- und Zusatzurlaub, nur Leitung (auch serverseitig). */}
            <UrlaubsanspruchKarte key={`${p.id}|${jahr}`} sitz={sitz} m={m} p={p} akt={akt} jahr={jahr} onOffen={setUrlaubOffen} />
          </div>
        </div>

        <Lab style={{ marginBottom: 11 }}>Stundenkonto über zwölf Monate</Lab>
        {zeigt && (() => { const h = pruefHinweis(m, ym, p.id); return h && (
          <Hinweisband ton="warn" titel={`${h.anzahl} Ist-Zeit${h.anzahl === 1 ? "" : "en"} zur Prüfung · ${h.monat}`} style={{ marginBottom: 14 }}>
            {h.faelle.map((f) => `${fKurz(f.datum)} (${pruefFallText(f.art, f.ohnePlan)})`).join(", ")}. Bestätigen unter Abrechnungsdaten · Stempelbefunde.
          </Hinweisband>); })()}
        {zeigt && (() => { const v = vormonateMitPruefung(m, ym, p.id); return v.length > 0 && (
          <Hinweisband ton="warn" titel="Vormonate mit offenen Prüffällen" style={{ marginBottom: 14 }}>
            {v.map((x) => `${x.monat} (${x.anzahl})`).join(", ")} — dort zählt im Stundenkonto vorläufig die Planzeit, soweit ein Dienst geplant ist.
          </Hinweisband>); })()}
        {zeigt && (() => { const pa = pauseAnwesenheitFaelle(m, ym); const eigene = pa ? pa.faelle.filter((f) => f.personId === p.id) : []; return eigene.length > 0 && (
          <Hinweisband ton="warn" titel={`${eigene.length} Ist-Zeit${eigene.length === 1 ? "" : "en"} mit zu langer Pause · ${pa.monat}`} style={{ marginBottom: 14 }}>
            <span data-hinweis="pause-anwesenheit">
              {eigene.map((f) => fKurz(f.datum)).join(", ")} ({PAUSE_ANWESENHEIT_TEXT}). Bitte prüfen und über die Korrektur berichtigen.
            </span>
          </Hinweisband>); })()}
        {zeigt && !istEigenePerson && !!akt && typeof akt.erinnereOffeneZeiten === "function" && (() => {
          const offen = offeneErfassung(m, p, addDays(d0, -1));
          if (!offen.length) return null;
          const letzte = letzteOffeneZeitenErinnerung(m, p.id);
          return (
            <Hinweisband ton="warn"
              titel={`${offen.length} vergangene ${offen.length === 1 ? "Schicht ohne Zeitbestätigung" : "Schichten ohne Zeitbestätigung"}`}
              aktion={<Btn size="sm" kind="quiet" disabled={!!(letzte && letzte.gesperrt)}
                onClick={() => akt.erinnereOffeneZeiten(p.id)}>Erinnern</Btn>}>
              {letzte
                ? `Die Zeitbestätigung durch die Person steht noch aus (zuletzt erinnert am ${fDatum(letzte.datum)}).`
                : "Die Zeitbestätigung durch die Person steht noch aus."}
            </Hinweisband>);
        })()}
        <UngeprueftHinweis m={m} ym={ym} personId={p.id} style={{ marginBottom: 14 }} />
      <Card style={{ padding: 22, marginBottom: 22 }}>
        {(() => {
          /* Hier stand kv.punkte[11].konto und kv.richtung — kontoVerlauf()
             liefert aber eine schlichte Liste, und deren Einträge heißen kto,
             nicht konto. Der Zugriff auf das nicht vorhandene punkte warf
             „Cannot read properties of undefined (reading '11')" und riss die
             gesamte Personalakte mit: Die Ansicht ist nie aufgegangen.

             Richtung und Trend werden jetzt aus der Liste gerechnet, statt
             sie von der Funktion zu erwarten. */
          const kv = kontoVerlauf(m, p, ym, 12);
          const g = m.einstellungen.ausgleichGrenze || 40;
          /* ANW-T01-1: Trend nur über Monate mit Konto im Jahr des letzten (ein Jahr kann mit Grenze oder Neustart beginnen, E-KONTO-3). */
          const kj = kontoVerlaufImJahr(kv);
          const letzter = kj.length ? kj[kj.length - 1].kto : 0;
          const erster = kj.length ? kj[0].kto : 0;
          const seit = kj.length ? `seit ${kj[0].label}` : "";
          const trend = Math.round((letzter - erster) * 10) / 10;
          /* Unterhalb von fünf Stunden über zwölf Monate ist das Rauschen,
             keine Entwicklung. */
          const richtung = Math.abs(trend) < 5 ? "stabil" : trend > 0 ? "steigend" : "fallend";
          return (<>
            <div style={{ display: "flex", gap: 22, marginBottom: 18, flexWrap: "wrap", alignItems: "baseline" }}>
              <div><Lab>Aktuell</Lab><div style={{ fontSize: 26, fontWeight: 650, ...NUM,
                color: Math.abs(letzter) > g ? C.warn : C.text }}>
                {sgn(letzter)} h</div></div>
              <div><Lab>Entwicklung</Lab><div style={{ fontSize: 15, fontWeight: 600, marginTop: 5,
                color: richtung === "stabil" ? C.ok : richtung === "steigend" ? C.warn : C.accent }}>
                {richtung === "stabil" ? "stabil" : richtung === "steigend"
                  ? `steigend, ${sgn(trend)} h ${seit}`
                  : `fallend, ${sgn(trend)} h ${seit}`}</div></div>
            </div>
            <LinienDiagramm daten={kv.map((x) => ({ label: x.label, y: x.kto }))}
              farbe={C.accent} einheit=" h" />
            <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 12, lineHeight: 1.5 }}>
              Das grüne Band ist der Bereich innerhalb der Ausgleichsgrenze von {n1(g)} h. Die Frage ist
              nicht der aktuelle Stand, sondern ob die Linie zurückläuft.
            </div>
            <KontoVerlaufTabelle sitz={sitz} m={m} p={p} ym={ym} akt={akt} />
            <ZeitnachweisKarte sitz={sitz} m={m} p={p} ym={ym} akt={akt} />
          </>);
        })()}
      </Card>

      <EinsatzAuswertungKarte sitz={sitz} personId={p.id} ym={ym} />
      <EinsatzNachweisKarte sitz={sitz} m={m} personId={p.id} />

      <Lab style={{ marginBottom: 11 }}>Notiz zur Planung</Lab>
      <Card style={{ padding: 18, marginBottom: 22 }}>
        <textarea className="inp" rows={2} value={p.notiz || ""} disabled={!editierbar}
          placeholder="z. B. neu im Nachtdienst, ab Mai reduziert, kann Stapler fahren"
          onChange={(e) => akt.setzePerson(p.id, "notiz", e.target.value)} />
        <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 9, lineHeight: 1.5 }}>
          Planungswissen, das sonst im Kopf bleibt. Sichtbar für alle mit Personalzugriff, nicht für
          die Person selbst.
        </div>
      </Card>

      <Lab style={{ marginBottom: 11 }}>Einsatzeinschränkungen</Lab>
        <div className="karte" style={{ padding: 16, marginBottom: 22 }}>
          <div style={{ display: "grid", gap: 12 }}>
            {[["keineNacht", "Keine Nachtdienste"], ["keinAlleindienst", "Darf nicht allein eingeteilt werden"]].map(([k, l]) => (
              <label key={k} style={{ display: "flex", alignItems: "center", gap: 11, cursor: "pointer" }}>
                <input type="checkbox" checked={!!(p.einschraenkungen || {})[k]}
                  onChange={(e) => akt.setzeEinschraenkung(p.id, k, e.target.checked)} />
                <span style={{ fontSize: 13.5 }}>{l}</span></label>))}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Höchstzahl Dienste je Woche" hint="Leer bedeutet keine Begrenzung.">
                <Inp type="number" min={0} value={(p.einschraenkungen || {}).maxDiensteWoche || ""}
                  onChange={(e) => akt.setzeEinschraenkung(p.id, "maxDiensteWoche", e.target.value ? Number(e.target.value) : null)} /></Field>
              {darf(sitz, "staff.edit") && <Field label="Wiedereingliederung bis" hint="Leer beendet die Stufenregelung.">
                <Inp type="date" value={((p.einschraenkungen || {}).wiedereingliederung || {}).bis || ""}
                  onChange={(e) => {
                    const alt = (p.einschraenkungen || {}).wiedereingliederung || {};
                    akt.setzeEinschraenkung(p.id, "wiedereingliederung", e.target.value
                      ? { von: alt.von || heute(), bis: e.target.value, maxStundenWoche: alt.maxStundenWoche ?? 20 }
                      : null);
                  }} /></Field>}
            </div>
            {(p.einschraenkungen || {}).maxDiensteWoche > 0 && (
              <label style={{ display: "flex", alignItems: "flex-start", gap: 11, cursor: "pointer" }}>
                <input type="checkbox" checked={(p.einschraenkungen || {}).maxDiensteWocheBetrieblich === true}
                  disabled={!darfHoechstzahlUeberschreiten(krankRolle(sitz))}
                  onChange={(e) => akt.setzeEinschraenkung(p.id, "maxDiensteWocheBetrieblich", e.target.checked)} />
                <span style={{ fontSize: 13.5, lineHeight: 1.45 }}>Rein betriebliche Höchstzahl: Die Leitung darf sie mit Begründung überschreiten.
                  <span style={{ display: "block", fontSize: 12.5, color: C.dimmer }}>Nicht ankreuzen, wenn sie aus Attest, Gesetz, Tarif- oder Arbeitsvertrag folgt. Ohne Haken sperrt sie. Ändern darf das nur die Leitung.</span></span>
              </label>)}
            {darf(sitz, "staff.edit") && (p.einschraenkungen || {}).wiedereingliederung && (
              <Field label="Zulässige Wochenstunden während der Wiedereingliederung">
                <Inp type="number" step="0.5" value={p.einschraenkungen.wiedereingliederung.maxStundenWoche}
                  onChange={(e) => akt.setzeEinschraenkung(p.id, "wiedereingliederung",
                    { ...p.einschraenkungen.wiedereingliederung, maxStundenWoche: Number(e.target.value) })} /></Field>)}
          </div>
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 12, lineHeight: 1.5 }}>
            Verstöße erscheinen in der Prüfung und in der Ersatzsuche werden betroffene Personen ausgeschlossen.
          </div>
        </div>
      </>)}

      <Lab style={{ marginBottom: 11 }}>Abwesenheiten</Lab>
      {(m.abwesenheiten || []).filter((a) => a.personId === p.id).length === 0 &&
        <div style={{ fontSize: 13, color: C.dimmer, marginBottom: 16 }}>Keine Einträge.</div>}
      {(m.abwesenheiten || []).filter((a) => a.personId === p.id).sort((a, b) => (a.von < b.von ? -1 : 1)).map((a) => {
        const meta = abwArt(a.art), z = url.zeilen.find((r) => r.id === a.id);
        return (<div key={a.id} className="karte" style={{ display: "flex", justifyContent: "space-between",
          alignItems: "center", padding: "11px 14px", marginBottom: 8 }}>
          <div style={{ fontSize: 13.5 }}>
            <span style={{ color: lesbar(meta.farbe), fontWeight: 600 }}>{meta.label}</span>
            <span style={{ color: C.dim, marginLeft: 11, ...NUM }}>{fDatum(a.von)} – {fDatum(a.bis)}</span>
            {z && z.tage > 0 && <span style={{ color: C.dimmer, marginLeft: 11, ...NUM }}>{z.tage} {z.tage === 1 ? "Urlaubstag" : "Urlaubstage"} {jahr}</span>}</div>
          {editierbar && <Btn size="sm" kind="danger" onClick={() => akt.loescheAbwesenheit(a.id)}>Löschen</Btn>}
        </div>); })}

      {editierbar && (<>
        <div style={{ paddingTop: 20, marginTop: 14, borderTop: `1px solid ${C.lineSoft}` }}>
          <Lab style={{ marginBottom: 13 }}>Abwesenheit eintragen</Lab>
          <div data-entwurf="" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 11, alignItems: "end" }}>
            <Field label="Art" hint={entgeltHinweis(abwArt(form.art)) || undefined}><Sel value={form.art} onChange={(e2) => setForm({ ...form, art: e2.target.value })}>
              {ABW.map((a) => <option key={a.id} value={a.id}>{a.label}{entgeltZusatz(a)}</option>)}</Sel></Field>
            <Field label="Von"><Inp type="date" value={form.von} onChange={(e2) => setForm({ ...form, von: e2.target.value })} /></Field>
            <Field label="Bis"><Inp type="date" value={form.bis} onChange={(e2) => setForm({ ...form, bis: e2.target.value })} /></Field>
            <Btn kind="primary" onClick={eintragen}>Eintragen</Btn>
          </div>
          {fehler && <Fehlerband style={{ marginTop: 11 }}>{fehler}</Fehlerband>}
          <OhneGutschriftHinweis sitz={sitz} m={m} p={p} art={form.art} von={form.von} />
        </div>
        <div style={{ paddingTop: 20, marginTop: 20, borderTop: `1px solid ${C.lineSoft}` }}>
          <Lab style={{ marginBottom: 13 }}>Versetzung und Austritt</Lab>
          <div data-entwurf="" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 11, alignItems: "end", marginBottom: 12 }}>
            <Field label={`Neue ${m.einheitLabel}`}
              hint={keineWeitereEinheit
                ? "Keine weitere Einheit vorhanden. Weitere Einheiten werden unter Betrieb angelegt."
                : undefined}>
              <Sel value={vers.einheitId} disabled={keineWeitereEinheit} onChange={(e2) => { setVers({ ...vers, einheitId: e2.target.value }); setVersFehler(null); }}>
              <option value="">— wählen —</option>
              {andereEinheiten.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel></Field>
            <Field label="Wirksam ab"><Inp type="date" value={ab} min={st !== d0 ? st : undefined} disabled={keineWeitereEinheit} onChange={(e2) => { setVers({ ...vers, ab: e2.target.value }); setVersFehler(null); }} /></Field>
            <Btn disabled={keineWeitereEinheit} onClick={() => {
              if (!vers.einheitId) return setVersFehler(`Bitte eine neue ${m.einheitLabel || "Einheit"} wählen.`);
              if (st !== d0 && ab < st) return setVersFehler(`Vor dem Eintritt am ${fDatum(st)} wirkt eine Versetzung nicht.`);
              setVersFehler(null);
              akt.versetze(p.id, vers.einheitId, ab);
              setVers({ einheitId: "", ab: "" });
            }}>Versetzen</Btn>
          </div>
          {versFehler && <Fehlerband style={{ marginBottom: 11 }}>{versFehler}</Fehlerband>}
          <div style={{ fontSize: 12.5, color: C.dimmer, marginBottom: 14, lineHeight: 1.45 }}>
            Vergangene Monate bleiben unverändert — die Zuordnung gilt erst ab dem Stichtag.</div>
          {(p.zugehoerigkeit || []).length > 1 && <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 14 }}>
            Verlauf: {(p.zugehoerigkeit || []).map((z) => `${fKurz(z.ab)} ${(m.einheiten.find((x) => x.id === z.einheitId) || {}).name || "?"}`).join(" → ")}</div>}
          {p.rolle === "leitung" && !["leitung", "kunde"].includes(krankRolle(sitz))
            ? <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>Den Austritt einer Organisationsleitung ändert nur eine Organisationsleitung.</div>
            : !p.austritt
            ? (!austrittOffen
              ? <Btn kind="danger" onClick={() => { setAustrittDatum(d0); setAustrittFehler(null); setAustrittOffen(true); }}>Austritt eintragen</Btn>
              : (
                <div data-austritt-form="" style={{ display: "grid", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
                    <Field label="Austritt zum">
                      <Inp type="date" value={austrittDatum} aria-invalid={austrittFehler ? "true" : undefined}
                        onChange={(e2) => { setAustrittDatum(e2.target.value); setAustrittFehler(null); }} />
                    </Field>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Btn kind="danger" onClick={austrittUebernehmen}>Übernehmen</Btn>
                      <Btn kind="quiet" onClick={() => { setAustrittOffen(false); setAustrittFehler(null); }}>Abbrechen</Btn>
                    </div>
                  </div>
                  {austrittFehler && <Fehlerband>{austrittFehler}</Fehlerband>}
                </div>
              ))
            : <Btn onClick={() => akt.setzeAustritt(p.id, null)}>Austritt zurücknehmen</Btn>}
          {!(p.rolle === "leitung" && !["leitung", "kunde"].includes(krankRolle(sitz))) && <div data-austritt-zugang=""
            style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45, marginTop: 6 }}>{austrittZugangText(p.austritt, heute(), p.rolle)}</div>}
          <Wiedereintritt sitz={sitz} m={m} p={p} akt={akt} />
        </div>
      </>)}
    </Sheet>
    {verfOffen && kannVerfuegbarkeitBearbeiten && (
      <Verfuegbarkeit sitz={sitz} akt={akt} personId={p.id} onClose={() => setVerfOffen(false)} />
    )}
  </>);
}
