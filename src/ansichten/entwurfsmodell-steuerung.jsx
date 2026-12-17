/* ==========================================================================
   FREIGABEMODELL MIT ENTWURF — KARTE FÜR DIE LEITUNG (WP-23 Option C, P18; A-4 Aktivierung je Betrieb, P18-11 Migration)

   Abschnitt in den Einstellungen (Verwaltung → Einstellungen). Sichtbar nur für die Leitung (org.edit und plan.publish), nie für den Betreiber.
   Schritte, jeder mit Antwort des Servers statt eigener Annahme:
     1  Mitbestimmungsnachweis erfassen (Art der Vertretung, Vereinbarungen oder Begründung, Hinweis gelesen). Wer und wann setzt der Server.
     2  Entwurfsmodell für diesen Betrieb einschalten: gebunden an den gesehenen Stand des Nachweises und an eine eigens genannte
        Rechtsgrundlage; Rückweg binnen 14 Tagen, solange keine spätere Version entstand.
     3  Migration: Trockenlauf (lesend), dann Bestätigung genau mit dem Gesehenen; Rückweg 14 Tage.
   Die Karte ersetzt weder eine rechtliche Prüfung noch eine Beteiligung der Vertretung (der Hinweis steht im Nachweis). Alle Rechte,
   die zweite Anmeldung (Authenticator) und die frische Anmeldung prüft der Server; hier steht nur der Bedienweg und der Text zur Absage.
   Texte nur als Text (React-Escaping), nichts Klickbares kleiner als 24 px, Zustände als Wort, nicht nur als Farbe.
   ========================================================================== */
import { useState } from "react";
import { Card, CardHead, Pill, Btn, Inp, Sel, Field } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { darf } from "../lib/berechtigung.js";
import { fDatum } from "../lib/datum.js";
import { VERTRETUNG_WAHL, VEREINBARUNG_WAHL, VEREINBARUNGEN_MAX, RUECKWEG_TAGE, NACHWEIS_HINWEIS, leereVereinbarung, nachweisFormularAus,
  entwurfsmodellLage, nachweisSpeichern, modellEinschalten, modellZuruecknehmen, migrationPruefen, migrationAusfuehren, migrationZuruecknehmen,
  monatText } from "../lib/entwurfsmodell-steuerung.js";

export const ENTWURFSMODELL_TEXTE = Object.freeze({
  titel: "Freigabemodell mit Entwurf",
  einfuehrung: "Mit dem Freigabemodell bleibt der veröffentlichte Dienstplan getrennt vom Entwurf: Änderungen laufen erst in den Entwurf und werden mit einer Prüfung veröffentlicht, Beschäftigte sehen nur den veröffentlichten Stand. Das Modell ist für jeden Betrieb zunächst aus. Einschalten kann es nur die Leitung, mit dem Mitbestimmungsnachweis und einer genannten Rechtsgrundlage.",
  aus: "aus", an: "an",
  schritt1: "1. Mitbestimmungsnachweis",
  schritt2: "2. Für diesen Betrieb einschalten",
  schritt3: "3. Migration des bestehenden Plans",
  nachweisStand: "Aktueller Nachweis", keinNachweis: "Noch kein Nachweis erfasst.",
  vertretung: "Welche Vertretung besteht?", keineGrund: "Begründung (mindestens 10 Zeichen)",
  vereinbarung: "Vereinbarung", art: "Art", bezeichnung: "Bezeichnung", datum: "Abgeschlossen am", gegenstand: "Gegenstand", fundstelle: "Fundstelle",
  hinzu: "Vereinbarung hinzufügen", weg: "Entfernen",
  gelesen: "Ich habe den Hinweis gelesen.", speichern: "Nachweis speichern",
  rechtsgrundlage: "Rechtsgrundlage (mindestens 10 Zeichen)",
  rechtsHinweis: "Nenne die Vereinbarung oder Rechtsgrundlage, auf der das Freigabemodell in diesem Betrieb gilt. Der Text wird mit Datum und Person im Verlauf festgehalten.",
  einschalten: "Für diesen Betrieb einschalten", zuruecknehmen: "Zurücknehmen",
  einschaltenFrage: "Das Freigabemodell für diesen Betrieb einschalten? Danach laufen Änderungen an veröffentlichten Monaten über den Entwurf.",
  zuruecknehmenFrage: "Das Freigabemodell für diesen Betrieb zurücknehmen? Verlauf, Versionen und Entwürfe bleiben erhalten.",
  seit: "eingeschaltet seit", von: "von", rechtsText: "Rechtsgrundlage",
  rueckwegHinweis: `Zurücknehmen geht binnen ${RUECKWEG_TAGE} Tagen und nur, solange noch keine spätere Version eines Monats entstanden ist.`,
  erstNachweis: "Zuerst den Nachweis erfassen.",
  pruefen: "Prüfen (Trockenlauf)", ausfuehren: "Migration ausführen", migrationRueck: "Migration zurücknehmen",
  migrationFrage: "Die Migration mit genau diesen Monaten ausführen?", migrationRueckFrage: "Die Migration zurücknehmen?",
  migrationHinweis: "Die Prüfung ändert nichts. Die Migration legt für die gezeigten Monate die erste veröffentlichte Version an, ohne Mitteilung an die Beschäftigten; sichtbare Pläne werden nie unsichtbar.",
  art_planfreigabe: "Betrieb mit Planfreigabe: je freigegebenem Monat eine Version.",
  art_ohne: "Betrieb ohne Planfreigabe: Monate ab dem laufenden bis zum Horizont; danach gilt die Freigabepflicht.",
  monate: "Monate", personen: "Personen", tage: "Tage mit Dienst",
  jenseits: "Hinweis: Für die folgenden Monate legt die Migration nichts an. Sie bleiben Entwurf und werden über den gewöhnlichen, geprüften Weg veröffentlicht:",
  migriertAm: "migriert am", zurueckAm: "zurückgenommen am",
  keinePlanung: "Die Planung sieht den Stand; schalten kann die Leitung.",
});

const T = ENTWURFSMODELL_TEXTE;
/* Funktion statt Konstante: C wird beim Umschalten auf Dunkel ausgetauscht (farben.js), ein Wert beim Laden bliebe hell. */
const rahmen = () => ({ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760, overflowWrap: "anywhere", display: "grid", gap: 18 });
const FELD = { width: "100%", maxWidth: 520 };
const text = (w) => (typeof w === "string" ? w : "");
const tag = (iso) => { try { return typeof iso === "string" && iso ? fDatum(iso.slice(0, 10)) : ""; } catch { return ""; } };
const wer = (m, id) => {
  const p = (m.personen || []).find((x) => String(x.id) === String(id));
  return p ? `${text(p.vorname)} ${text(p.nachname)}`.trim() : "";
};
const vertretungName = (id) => { const x = VERTRETUNG_WAHL.find(([k]) => k === id); return x ? x[1] : text(id); };
const bestaetigen = (frage) => typeof window === "undefined" || window.confirm(frage);

export function EntwurfsmodellSteuerung({ sitz, akt }) {
  const m = sitz && sitz.mandant;
  if (!m || !sitz.person || sitz.rolle === "betreiber" || sitz.demo === true) return null;
  const leitung = darf(sitz, "org.edit") && darf(sitz, "plan.publish");
  const planung = !leitung && sitz.person.rolle === "planer";
  if (!leitung && !planung) return null;
  return <Karte sitz={sitz} akt={akt} m={m} leitung={leitung} />;
}

function Karte({ sitz, akt, m, leitung }) {
  const lage = entwurfsmodellLage(m);
  const [meldung, setMeldung] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [form, setForm] = useState(() => nachweisFormularAus(lage.nachweis));
  const [rechts, setRechts] = useState("");
  const [plan, setPlan] = useState(null);
  /* Der Kontext wird nur in den Knopf-Handlern gebraucht; Aktionssätze ohne ihn (Einstellungen allein gerendert) bleiben darstellbar. */
  const k = typeof akt.entwurfKontext === "function" ? akt.entwurfKontext() : null;

  const lauf = async (f, nachher) => {
    setLaeuft(true); setMeldung("");
    try {
      const e = await f();
      setMeldung(e.text || "");
      if (nachher) nachher(e);
    } finally { setLaeuft(false); }
  };
  const feld = (name) => (ev) => setForm((f) => ({ ...f, [name]: ev.target.value }));
  const vereinbarung = (i, name) => (ev) => { const wert = ev.target.value; setForm((f) => ({ ...f, vereinbarungen: f.vereinbarungen.map((v, j) => (j === i ? { ...v, [name]: wert } : v)) })); };
  const keine = form.vertretung === "keine";

  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={lage.aktiv ? "ok" : undefined}>{lage.aktiv ? T.an : T.aus}</Pill>}>{T.titel}</CardHead>
      <div style={rahmen()}>
        <div>{T.einfuehrung}</div>
        {!leitung && <div role="status">{T.keinePlanung}</div>}
        {meldung && <div role="status" style={{ color: C.text, fontWeight: 600 }}>{meldung}</div>}

        <section aria-label={T.schritt1}>
          <h2 style={{ margin: "0 0 6px", color: C.text, fontSize: "inherit" }}>{T.schritt1}</h2>
          <div style={{ marginBottom: 8 }}>
            {lage.nachweis
              ? `${T.nachweisStand}: Stand ${lage.nachweis.stand}, ${vertretungName(lage.nachweis.vertretung)}, ${tag(lage.nachweis.am)}${wer(m, lage.nachweis.von) ? `, ${wer(m, lage.nachweis.von)}` : ""}`
              : T.keinNachweis}
          </div>
          {leitung && (
            <div style={{ display: "grid", gap: 12 }}>
              <div>{NACHWEIS_HINWEIS}</div>
              <Field label={T.vertretung}>
                <Sel value={form.vertretung} style={FELD} onChange={(ev) => setForm((f) => ({ ...f, vertretung: ev.target.value,
                  vereinbarungen: ev.target.value === "keine" ? [] : (f.vereinbarungen.length ? f.vereinbarungen : [leereVereinbarung()]) }))}>
                  {VERTRETUNG_WAHL.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </Sel>
              </Field>
              {keine ? (
                <Field label={T.keineGrund}>
                  <textarea className="inp" rows={3} style={FELD} value={form.keineVertretungGrund} maxLength={500} onChange={feld("keineVertretungGrund")} />
                </Field>
              ) : (
                <div style={{ display: "grid", gap: 14 }}>
                  {form.vereinbarungen.map((v, i) => (
                    <fieldset key={i} style={{ border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, display: "grid", gap: 10, margin: 0 }}>
                      <legend>{T.vereinbarung} {i + 1}</legend>
                      <Field label={T.art}>
                        <Sel value={v.art} style={FELD} onChange={vereinbarung(i, "art")}>
                          {VEREINBARUNG_WAHL.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                        </Sel>
                      </Field>
                      <Field label={T.bezeichnung}><Inp value={v.bezeichnung} maxLength={200} style={FELD} onChange={vereinbarung(i, "bezeichnung")} /></Field>
                      <Field label={T.datum}><Inp type="date" value={v.abgeschlossenAm} style={FELD} onChange={vereinbarung(i, "abgeschlossenAm")} /></Field>
                      <Field label={T.gegenstand}><Inp value={v.gegenstand} maxLength={500} style={FELD} onChange={vereinbarung(i, "gegenstand")} /></Field>
                      <Field label={T.fundstelle}><Inp value={v.fundstelle} maxLength={300} style={FELD} onChange={vereinbarung(i, "fundstelle")} /></Field>
                      {form.vereinbarungen.length > 1 && <div><Btn size="sm" kind="quiet" onClick={() => setForm((f) => ({ ...f, vereinbarungen: f.vereinbarungen.filter((_, j) => j !== i) }))}>{T.weg}</Btn></div>}
                    </fieldset>))}
                  {form.vereinbarungen.length < VEREINBARUNGEN_MAX && <div><Btn size="sm" onClick={() => setForm((f) => ({ ...f, vereinbarungen: [...f.vereinbarungen, leereVereinbarung()] }))}>{T.hinzu}</Btn></div>}
                </div>)}
              <label style={{ display: "flex", gap: 8, alignItems: "center", color: C.text }}>
                <input type="checkbox" checked={form.hinweisGelesen} onChange={(ev) => setForm((f) => ({ ...f, hinweisGelesen: ev.target.checked }))} />
                {T.gelesen}
              </label>
              <div><Btn kind="primary" disabled={laeuft} onClick={() => lauf(() => nachweisSpeichern(k, form), (e) => { if (e.ok) setForm((f) => ({ ...f, hinweisGelesen: false })); })}>{T.speichern}</Btn></div>
            </div>)}
        </section>

        <section aria-label={T.schritt2}>
          <h2 style={{ margin: "0 0 6px", color: C.text, fontSize: "inherit" }}>{T.schritt2}</h2>
          {lage.aktiv ? (
            <div style={{ display: "grid", gap: 8 }}>
              <div>{T.seit} {tag(lage.aktiviertAm)}{wer(m, m.einstellungen.entwurfsmodell.von) ? `, ${T.von} ${wer(m, m.einstellungen.entwurfsmodell.von)}` : ""}</div>
              {lage.rechtsgrundlage && <div>{T.rechtsText}: {lage.rechtsgrundlage}</div>}
              <div>{T.rueckwegHinweis}</div>
              {leitung && <div><Btn disabled={laeuft} onClick={() => { if (bestaetigen(T.zuruecknehmenFrage)) lauf(() => modellZuruecknehmen(k)); }}>{T.zuruecknehmen}</Btn></div>}
            </div>
          ) : leitung ? (
            <div style={{ display: "grid", gap: 12 }}>
              {!lage.nachweis && <div>{T.erstNachweis}</div>}
              <Field label={T.rechtsgrundlage} hint={T.rechtsHinweis}>
                <textarea className="inp" rows={3} style={FELD} value={rechts} maxLength={1000} onChange={(ev) => setRechts(ev.target.value)} />
              </Field>
              <div><Btn kind="primary" disabled={laeuft || !lage.nachweis} onClick={() => { if (bestaetigen(T.einschaltenFrage)) lauf(() => modellEinschalten(k, lage.nachweis.stand, rechts), (e) => { if (e.ok) setRechts(""); }); }}>{T.einschalten}</Btn></div>
            </div>
          ) : <div>{T.aus}</div>}
        </section>

        {lage.aktiv && (
          <section aria-label={T.schritt3}>
            <h2 style={{ margin: "0 0 6px", color: C.text, fontSize: "inherit" }}>{T.schritt3}</h2>
            <div style={{ marginBottom: 8 }}>{T.migrationHinweis}</div>
            {lage.migration && <div style={{ marginBottom: 8 }}>{T.migriertAm} {tag(lage.migration.am)}: {Array.isArray(lage.migration.monate) ? lage.migration.monate.map(monatText).join(", ") : ""}</div>}
            {lage.migrationZurueck && <div style={{ marginBottom: 8 }}>{T.zurueckAm} {tag(m.einstellungen.entwurfsmodell.migration.zurueckgenommen.am)}.</div>}
            {leitung && !lage.migration && (
              <div style={{ display: "grid", gap: 10 }}>
                <div><Btn disabled={laeuft} onClick={() => lauf(() => migrationPruefen(k), (e) => setPlan(e.ok ? e.daten : null))}>{T.pruefen}</Btn></div>
                {plan && <Trockenlauf plan={plan} />}
                {plan && !plan.sperre && Array.isArray(plan.monate) && (
                  <div><Btn kind="primary" disabled={laeuft} onClick={() => { if (bestaetigen(T.migrationFrage)) lauf(() => migrationAusfuehren(k, plan), (e) => { if (e.ok) setPlan(null); }); }}>{T.ausfuehren}</Btn></div>)}
              </div>)}
            {leitung && lage.migration && (
              <div><Btn disabled={laeuft} onClick={() => { if (bestaetigen(T.migrationRueckFrage)) lauf(() => migrationZuruecknehmen(k)); }}>{T.migrationRueck}</Btn></div>)}
          </section>)}
      </div>
    </Card>);
}

/** Anzeige des Trockenlaufs (nur Zahlen und Monate, keine Namen). */
export function Trockenlauf({ plan }) {
  const monate = Array.isArray(plan.monate) ? plan.monate : [];
  const hinweis = plan.hinweis && Array.isArray(plan.hinweis.monate) ? plan.hinweis.monate : [];
  return (
    <div role="group" aria-label={T.pruefen} className="karte" style={{ padding: "10px 14px", color: C.text }}>
      <div>{plan.art === "planfreigabe" ? T.art_planfreigabe : T.art_ohne}</div>
      {monate.length === 0 ? <div>{T.monate}: 0</div> : (
        <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
          {monate.map((z) => <li key={text(z.ym)}>{monatText(z.ym)}: {Number.isFinite(z.personen) ? z.personen : 0} {T.personen}, {Number.isFinite(z.tage) ? z.tage : 0} {T.tage}</li>)}
        </ul>)}
      {hinweis.length > 0 && <div>{T.jenseits} {hinweis.map(monatText).join(", ")}</div>}
    </div>);
}
