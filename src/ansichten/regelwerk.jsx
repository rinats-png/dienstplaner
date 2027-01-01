/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo, useRef, useState, useId, useEffect } from "react";
import { pad, dim_, ruhezeitWirksam, RUHEZEIT_GESETZ, RUHEZEIT_EINSTELLUNG_MAX } from "../regelwerk.js";
import { C } from "../farben.js";
import { Card, CardHead, Lab, Inp, Sel, Field, Feldfehler } from "../ui/bausteine.jsx";
import { ruhezeitBestandHinweis, ruhezeitEingabeFehler, ruhezeitEingabeWert } from "../lib/ruhezeit-hinweis.js";
import { MON, heute } from "../lib/datum.js";
import { zahl } from "../lib/format.js";
import { Sprung } from "../ui/leisten.jsx";
import { pruefen } from "../lib/fachlogik.js";
import { kleingruppeK, kleingruppeEingabe, KLEINGRUPPE_K, KLEINGRUPPE_K_MAX } from "../../server/lib/kleingruppe.mjs";
import { kontoGrenzen, kontoGrenzeHartFehler, KONTOGRENZE } from "../../server/lib/kontogrenzen.mjs";
import { feiertagsregelVon, FEIERTAGSREGEL_FELD } from "../../server/lib/monatssoll.mjs";
import { regelFeldBestandHinweis } from "../lib/planungsreife-konfig.js";
import "../crystal15/automatisierung-ui.css";


export const REGELFELDER = [
  ["ruhezeit", "Mindestruhezeit zwischen Diensten in Stunden", "strenger_ist_hoeher"],
  ["maxFolge", "Höchstzahl Dienste in Folge", "strenger_ist_niedriger"],
  ["maxNachtFolge", "Höchstzahl Nachtdienste in Folge", "strenger_ist_niedriger"],
  ["maxUrlaubJeEinheit", null, "strenger_ist_niedriger"],
  ["sollWochenstunden", "Vertragliche Wochenarbeitszeit", null],
];

/** Die Befundarten, die unmittelbar an einer Regelgrenze hängen. */
export const REGELBEFUNDE = ["ruhezeit", "folge", "nachtfolge", "urlaub"];

/* WP-22 (Review B zu #631, Betreiberentscheidung 2026-11-29): Die Mindestruhezeit nimmt nur 11 bis 24 h an (dieselbe Regel
   wie der Schreibweg des Servers). Eine ungültige Eingabe wird nicht übernommen, sondern am Feld erklärt. Eine gespeicherte
   Einstellung, die fehlt, ungültig ist oder unter 11 h liegt, wird nicht umgeschrieben, aber sichtbar gekennzeichnet
   (wirksam: 11 h). Kein Ausnahme-Schalter (docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md). */
export function RuhezeitFeld({ label, wert, setze }) {
  const [roh, setRoh] = useState(wert === undefined || wert === null ? "" : String(wert));
  const [beruehrt, setBeruehrt] = useState(false);
  /* Ändert sich der gespeicherte Wert von außen (Tarifvorlage, neu geladen), folgt das Feld — außer während einer
     eigenen, noch ungültigen Eingabe. */
  useEffect(() => {
    if (beruehrt && ruhezeitEingabeFehler(roh)) return;
    if (!beruehrt || ruhezeitEingabeWert(roh) !== wert) { setRoh(wert === undefined || wert === null ? "" : String(wert)); setBeruehrt(false); }
  }, [wert]);
  const fehlerId = useId(), hinweisId = useId();
  const fehler = beruehrt ? ruhezeitEingabeFehler(roh) : null;
  const hinweis = ruhezeitBestandHinweis(wert);
  return (
    <div id="regel-ruhezeit" className="p0-anker">
      <Field label={label} hint={`Erlaubt sind ${RUHEZEIT_GESETZ} bis ${RUHEZEIT_EINSTELLUNG_MAX} Stunden.`}>
        <Inp type="number" step="0.5" min={RUHEZEIT_GESETZ} max={RUHEZEIT_EINSTELLUNG_MAX} value={roh}
          aria-invalid={fehler ? "true" : undefined}
          aria-describedby={[fehler ? fehlerId : null, hinweis ? hinweisId : null].filter(Boolean).join(" ") || undefined}
          onChange={(e) => {
            const r = e.target.value;
            setRoh(r); setBeruehrt(true);
            if (!ruhezeitEingabeFehler(r)) setze(ruhezeitEingabeWert(r));
          }} />
      </Field>
      {fehler && <div id={fehlerId}><Feldfehler text={`${fehler} Nicht übernommen.`} /></div>}
      {hinweis && (
        <div id={hinweisId} role="status" style={{ fontSize: 13, color: C.warn, lineHeight: 1.5, marginTop: 8, maxWidth: 560 }}>
          <strong>{hinweis.titel}.</strong> {hinweis.text}
        </div>)}
    </div>);
}

/* Kleinster sinnvoller Wert je Zahlenfeld. */
export const REGEL_MIN = { maxFolge: 1, maxNachtFolge: 0, maxUrlaubJeEinheit: 0, sollWochenstunden: 1 };
/** Eingabe eines Zahlenfelds: null = nicht übernehmen (leer, keine Zahl, unter dem Kleinstwert). */
export const regelEingabeWert = (k, roh) => (String(roh).trim() !== "" && Number.isFinite(Number(roh)) && Number(roh) >= REGEL_MIN[k]
  ? Number(roh) : null);

/* Ein leeres Feld ist keine 0: Beim Überschreiben ging sonst sofort „0 Dienste in Folge“ in den Bestand, ebenso ein negativer Wert. */
export function RegelZahlFeld({ k, label, wert, setze }) {
  const [roh, setRoh] = useState(null);   // null: kein eigener Entwurf, das Feld zeigt den gespeicherten Wert
  const fehlerId = useId(), hinweisId = useId();
  const fehler = roh !== null && regelEingabeWert(k, roh) === null;
  const bestandHinweis = regelFeldBestandHinweis(k, wert);
  const ankerId = k === "maxFolge" || k === "maxNachtFolge" ? `regel-${k}` : undefined;
  return (
    <div id={ankerId} className={ankerId ? "p0-anker" : undefined}>
      <Field label={label}>
        <Inp type="number" step="0.5" min={REGEL_MIN[k]} value={roh ?? wert ?? ""}
          aria-invalid={fehler ? "true" : undefined}
          aria-describedby={[fehler ? fehlerId : null, bestandHinweis ? hinweisId : null].filter(Boolean).join(" ") || undefined}
          onBlur={() => { if (!fehler) setRoh(null); }}
          onChange={(e) => {
            const r = e.target.value, v = regelEingabeWert(k, r);
            setRoh(r);
            if (v !== null) setze(v);
          }} />
      </Field>
      {fehler && <div id={fehlerId}><Feldfehler text={`Bitte eine Zahl ab ${REGEL_MIN[k]} eingeben. Nicht übernommen.`} /></div>}
      {bestandHinweis && (
        <div id={hinweisId} role="status" className="p0-regel-hinweis">
          <strong>Planungsgrenze unvollständig oder ungültig.</strong> {bestandHinweis}
        </div>)}
    </div>);
}

/* W200 (Entscheidung 03.12.2026 A-6): „Mindestgruppe 5 als technischer Schutzwert (nicht als gesetzliche Grenze
   bezeichnen), je Betrieb erhöhbar“. Dieselbe Regel wie die Schreibprüfung (kleingruppe.mjs); eine ungültige Eingabe wird
   nicht übernommen, sondern am Feld erklärt. Leer: Vorgabe 5. Wirksam zeigt den Wert, mit dem gerechnet wird. */
export function MindestgruppeFeld({ wert, setze }) {
  const [roh, setRoh] = useState(wert === undefined || wert === null ? "" : String(wert));
  const fehlerId = useId();
  const fehler = kleingruppeEingabe(roh).fehler;
  const wirksam = kleingruppeK({ einstellungen: { kleingruppeK: wert } });
  return (
    <div>
      <Field label="Mindestgruppe für Auswertungen (Personen)"
        hint={`Technischer Schutzwert: Gruppen unter dieser Größe werden in Auswertungen nicht einzeln gezeigt. Vorgabe ${KLEINGRUPPE_K}; je Betrieb nur erhöhen (bis ${KLEINGRUPPE_K_MAX}). Wirksam: ${wirksam}.`}>
        <Inp type="number" step="1" min={KLEINGRUPPE_K} max={KLEINGRUPPE_K_MAX} value={roh} placeholder={String(KLEINGRUPPE_K)}
          aria-invalid={fehler ? "true" : undefined} aria-describedby={fehler ? fehlerId : undefined}
          onChange={(e) => {
            const r = e.target.value;
            setRoh(r);
            const ein = kleingruppeEingabe(r);
            if (!ein.fehler) setze(ein.wert);
          }} />
      </Field>
      {fehler && <div id={fehlerId}><Feldfehler text={`${fehler} Nicht übernommen.`} /></div>}
    </div>);
}

/* Harte Grenze des Stundenkontos und Feiertagsregel des Solls (Betreiberentscheidung 15.12.2026). Dieselben Regeln wie der
   Schreibweg des Servers (server/lib/kontogrenzen.mjs, server/lib/monatssoll.mjs); eine ungültige Eingabe wird nicht übernommen,
   sondern am Feld erklärt. Leer bzw. „Standard“: nichts hinterlegt — es gilt das bisherige Verhalten. */
/** Eingabe der Warnschwelle (Ausgleichsgrenze): leer = Vorgabe 40 h (null), sonst positive Zahl bis hartMax; `fehler` bei ungültiger Eingabe. @param {string} roh */
export function kontoGrenzeWarnEingabe(roh) {
  const t = String(roh ?? "").trim().replace(",", ".");
  if (t === "") return { wert: null, fehler: null };
  const z = Number(t);
  return Number.isFinite(z) && z > 0 && z <= KONTOGRENZE.hartMax
    ? { wert: z, fehler: null }
    : { wert: undefined, fehler: `Ausgleichsgrenze des Stundenkontos: eine Zahl über 0 und höchstens ${KONTOGRENZE.hartMax} Stunden, oder leer.` };
}

/** Eingabe der harten Grenze: leer = keine (null), sonst die Zahl; `fehler` bei ungültiger Eingabe. @param {string} roh */
export function kontoGrenzeHartEingabe(roh) {
  const t = String(roh ?? "").trim().replace(",", ".");
  if (t === "") return { wert: null, fehler: null };
  const z = Number(t);
  const fehler = Number.isFinite(z) ? kontoGrenzeHartFehler(z) : `Bitte eine Zahl über 0 und höchstens ${KONTOGRENZE.hartMax} eingeben, oder das Feld leeren.`;
  return fehler ? { wert: undefined, fehler } : { wert: z, fehler: null };
}

export const FEIERTAG_DIENSTTAG_TEXT = Object.freeze({ "soll-entfaellt": "Soll entfällt (Standard)", "soll-bleibt": "Soll bleibt: gewöhnlicher Arbeitstag der Schichtfolge" });
export const FEIERTAG_FREI_TEXT = Object.freeze({ keine: "keine Wirkung (Standard)", minderung: "mindert das Soll um ein Tagessoll (nur Schichtfolge, Montag bis Samstag)" });

export function KontoregelnFelder({ m, setze }) {
  const g = kontoGrenzen(m);
  const rohAusgleich = m && m.einstellungen && m.einstellungen.ausgleichGrenze !== undefined && m.einstellungen.ausgleichGrenze !== null
    ? m.einstellungen.ausgleichGrenze : null;
  const [rohWarn, setRohWarn] = useState(rohAusgleich !== null && g.warnHinterlegt ? String(g.warn) : "");
  const warnFehlerId = useId(), warnHinweisId = useId();
  const warnFehler = kontoGrenzeWarnEingabe(rohWarn).fehler;
  const warnUngueltigBestand = rohAusgleich !== null && !g.warnHinterlegt;
  useEffect(() => {
    if (kontoGrenzeWarnEingabe(rohWarn).fehler) return;
    const ziel = rohAusgleich !== null && g.warnHinterlegt ? String(g.warn) : "";
    if (kontoGrenzeWarnEingabe(rohWarn).wert !== (g.warnHinterlegt ? g.warn : null)) setRohWarn(ziel);
  }, [rohAusgleich, g.warn, g.warnHinterlegt]);
  const [roh, setRoh] = useState(g.hart === null ? "" : String(g.hart));
  const fehlerId = useId();
  const fehler = kontoGrenzeHartEingabe(roh).fehler;
  const regel = feiertagsregelVon(m);
  const regelSetzen = (k, v) => {
    const neu = { diensttag: regel.diensttag, freierTag: regel.freierTag, [k]: v };
    setze(FEIERTAGSREGEL_FELD, neu.diensttag === "soll-entfaellt" && neu.freierTag === "keine" ? null : neu);
  };
  return (<>
    <div id="regel-ausgleichGrenze" className="p0-anker">
      <Field label="Ausgleichsgrenze des Stundenkontos in Stunden"
        hint={`Warnschwelle in beide Richtungen (± Stunden) für Ausgleichshinweise, Zeitkonten und Abrechnungsdaten. Leer: Standard ${KONTOGRENZE.warnStandard} h. Wirksam: ± ${String(g.warn).replace(".", ",")} h.`}>
        <Inp type="number" step="0.5" min="0.5" max={KONTOGRENZE.hartMax} value={rohWarn} placeholder={String(KONTOGRENZE.warnStandard)}
          aria-invalid={warnFehler ? "true" : undefined}
          aria-describedby={[warnFehler ? warnFehlerId : null, warnUngueltigBestand ? warnHinweisId : null].filter(Boolean).join(" ") || undefined}
          onChange={(e) => {
            const r = e.target.value;
            setRohWarn(r);
            const ein = kontoGrenzeWarnEingabe(r);
            if (!ein.fehler) setze("ausgleichGrenze", ein.wert);
          }} />
      </Field>
      {warnFehler && <div id={warnFehlerId}><Feldfehler text={`${warnFehler} Nicht übernommen.`} /></div>}
      {warnUngueltigBestand && (
        <div id={warnHinweisId} role="status" className="p0-regel-hinweis">
          <strong>Warnschwelle ungültig.</strong> Gespeicherter Wert ist keine positive Stundenzahl — bis zur Korrektur wirkt der Standard ({KONTOGRENZE.warnStandard} h).
        </div>)}
    </div>
    <div>
      <Field label="Harte Grenze des Stundenkontos in Stunden"
        hint={`Leer: keine harte Grenze. Der Planvorschlag plant keine Mehrarbeit, die ein Konto am Monatsende darüber höbe; ein Konto darüber wird als Überschreitung gezeigt. Die Ausgleichsgrenze (${String(g.warn).replace(".", ",")} h) bleibt ein Hinweis ohne Sperre. Geleistete Arbeit wird immer gezählt.`}>
        <Inp type="number" step="0.5" min="0.5" max={KONTOGRENZE.hartMax} value={roh} placeholder="keine"
          aria-invalid={fehler ? "true" : undefined} aria-describedby={fehler ? fehlerId : undefined}
          onChange={(e) => {
            const r = e.target.value;
            setRoh(r);
            const ein = kontoGrenzeHartEingabe(r);
            if (!ein.fehler) setze("kontoGrenzeHart", ein.wert);
          }} />
      </Field>
      {fehler && <div id={fehlerId}><Feldfehler text={`${fehler} Nicht übernommen.`} /></div>}
    </div>
    <Field label="Feiertag an einem Arbeitstag der Schichtfolge oder Arbeitszeitverteilung"
      hint="Gilt für offene Monate; abgeschlossene Monate bleiben unverändert. Abwesenheit am Feiertag schreibt nie zusätzlich zum entfallenen Soll gut.">
      <Sel value={regel.diensttag} onChange={(e) => regelSetzen("diensttag", e.target.value)}>
        {Object.entries(FEIERTAG_DIENSTTAG_TEXT).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </Sel>
    </Field>
    <Field label="Feiertag an einem freien Tag der Schichtfolge">
      <Sel value={regel.freierTag} onChange={(e) => regelSetzen("freierTag", e.target.value)}>
        {Object.entries(FEIERTAG_FREI_TEXT).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </Sel>
    </Field>
  </>);
}

export function Regelwerk({ m, akt }) {
  const ym = heute().slice(0, 7);
  const [y, mo] = ym.split("-").map(Number);
  const von = `${ym}-01`, bis = `${ym}-${pad(dim_(y, mo - 1))}`;

  /* Der Ausgangsstand wird einmal festgehalten, beim Öffnen der Seite.
     Ihn bei jeder Änderung nachzuziehen hieße, dass der Vergleich immer
     null ergibt — dann zeigte die Anzeige nie etwas an. */
  const ausgang = useRef(m.einstellungen);
  /* Beim laufenden Stand auf dem Mandanten selbst prüfen, nicht auf einer
     Kopie: Die Zwischenergebnisse hängen am Objekt, und eine Kopie wirft
     sie alle weg. Nur der Vergleichsstand braucht eine. */
  const zaehle = (einst) => (einst === m.einstellungen
    ? pruefen(m, von, bis)
    : pruefen({ ...m, einstellungen: einst }, von, bis))
    .filter((b) => REGELBEFUNDE.includes(b.art)).length;

  const jetzt = useMemo(() => zaehle(m.einstellungen), [m, ym]);
  const vorher = useMemo(() => zaehle(ausgang.current), [m, ym]);

  /* Strenger geworden oder lockerer? Nicht an der Zahl der Befunde
     abzulesen, sondern an der Grenze selbst. */
  const richtung = REGELFELDER.reduce((acc, [k, , art]) => {
    if (!art || acc) return acc;
    /* Ruhezeit: verglichen wird die wirksame Grenze (nie unter 11 h) — gespeichert 10, eingetragen 11 ist keine Änderung. */
    const wert = (e) => (k === "ruhezeit" ? ruhezeitWirksam(e[k]) : Number(e[k]));
    const a = wert(ausgang.current), b = wert(m.einstellungen);
    if (a === b) return acc;
    const strenger = art === "strenger_ist_hoeher" ? b > a : b < a;
    return strenger ? "strenger" : "lockerer";
  }, null);

  return (
    <Card id="betrieb-regelwerk" className="p0-anker">
      <CardHead>Regelwerk</CardHead>
      <div style={{ padding: 22, display: "grid", gap: 14 }}>
        {REGELFELDER.map(([k, l]) => (k === "ruhezeit"
          ? <RuhezeitFeld key={k} label={l} wert={m.einstellungen[k]} setze={(v) => akt.setzeEinstellung(k, v)} />
          : <RegelZahlFeld key={k} k={k} label={l || `Gleichzeitige Urlaube je ${m.einheitLabel}`} wert={m.einstellungen[k]}
            setze={(v) => akt.setzeEinstellung(k, v)} />))}
        <MindestgruppeFeld wert={m.einstellungen.kleingruppeK} setze={(v) => akt.setzeEinstellung("kleingruppeK", v)} />
        <KontoregelnFelder m={m} setze={(k, v) => akt.setzeEinstellung(k, v)} />

        <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 16, marginTop: 2 }}>
          <Lab style={{ marginBottom: 9 }}>Was das für {MON[mo - 1]} bedeutet</Lab>
          {jetzt === vorher ? (
            <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>
              {jetzt === 0
                ? "Die Prüfung meldet keinen Verstoß gegen diese Grenzen."
                : `Die Prüfung meldet ${zahl(jetzt)} Befund${jetzt > 1 ? "e" : ""} zu Ruhezeit, Dienst- und Nachtfolgen.`}
            </div>
          ) : (<>
            <Sprung gross={false} vorher={zahl(vorher)} nachher={zahl(jetzt)}
              einheit={`Befund${jetzt === 1 ? "" : "e"}`}
              ton={richtung === "lockerer" ? "warn" : "ok"}
              differenz={`${jetzt > vorher ? "+" : "−"}${zahl(Math.abs(jetzt - vorher))}`} />
            <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55, marginTop: 10, maxWidth: 520 }}>
              {richtung === "lockerer"
                ? "Die Grenze ist gelockert. An den geplanten Diensten ändert das nichts — sie werden nur nicht mehr gemeldet."
                : "Die Grenze ist verschärft. Die zusätzlichen Befunde bestehen seit jeher; sie fielen bisher unter die alte Grenze."}
            </div>
          </>)}
        </div>
      </div>
    </Card>);
}
