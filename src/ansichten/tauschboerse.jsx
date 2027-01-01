/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { zeitText } from "../lib/format.js";
import { useMemo, useRef, useState } from "react";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import { abwArt, darfEntscheiden, hindernisse, personTag } from "../lib/fachlogik.js";
import { einheitAm, imDienst } from "../../server/lib/fachpruefung.mjs";
import { addDays } from "../regelwerk.js";
import { neuesVorgabenBudget } from "../../server/lib/vorgabenwirkung.mjs";
import { heute, fLang, fKurz, fDatum, zeitpunktText } from "../lib/datum.js";
import { H1, Btn, Card, CardHead, Pill, Leer, Lab, Field, Sel, Inp } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { Leitraster } from "../gestalt/ansichten.jsx";
import { C } from "../farben.js";
import { Zelle, Sheet } from "../ui/leisten.jsx";
import { useEntwurf } from "../ui/dialogfokus.js";
import { Icon } from "../gestalt/icons.jsx";
import { NUM } from "../ui/thema.js";
import { offeneGesuche, abwesendHinweis, anfragenAnMich, gegenseiteStand } from "../lib/tauschgesuche.js";
import { tauschVorwarnung } from "../lib/tausch-konflikte.js";

const formatErstellt = (w) => {
  const s = String(w ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fDatum(s);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return zeitpunktText(s);
  return s;
};

/* ==========================================================================
   TAUSCHANFRAGEN AN DICH — die gewählte Gegenseite eines Tauschs sagt zu oder ab
   (server/lib/tausch-gegenseite.mjs). Erst nach der Zusage entscheidet die Planung. Auch in der Telefonansicht (mobil.jsx).
   ========================================================================== */
export function TauschAnfragenAnDich({ sitz, akt, mobil = false }) {
  const vorgabenBudget = neuesVorgabenBudget();
  const m = sitz.mandant, ich = sitz.person;
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const liste = anfragenAnMich(m.anfragen, ich.id, heute());
  if (!liste.length) return null;
  const knopf = mobil ? { height: 46 } : undefined;   // Telefon: Touchhöhe; Radius der Schaltfläche bleibt der Standard (Radiusstufen-Pin v4-3b-zeit)
  return (
    <div className="kartenraster" role="list" aria-label={`Tauschanfragen an dich, ${liste.length} offen`}>
      {liste.map((a) => {
        const p = m.personen.find((x) => String(x.id) === String(a.personId));
        const t = p ? personTag(m, p, a.von) : null;
        const da = t && map[t.dienstId];
        const mein = personTag(m, ich, a.von);
        const meinDa = map[mein.dienstId];
        const konflikt = da ? hindernisse(m, ich, a.von, da, { vorgabenBudget }) : [];
        const wer = p ? `${p.vorname} ${p.nachname}` : "Eine Kollegin oder ein Kollege";
        return (
          <div key={a.id} role="listitem" className="karte kachel-karte" style={{ minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" }}>
            <div className="kachel-karte-kopf" style={{ flexWrap: "wrap" }}>
              <Zelle da={da} size={40} />
              <div style={{ flex: "1 1 180px", minWidth: 0, overflowWrap: "anywhere" }}>
                <div style={{ fontSize: 15, fontWeight: 640 }}>{fLang(a.von)}</div>
                <div style={{ fontSize: 12.5, color: C.dim, marginTop: 2 }}>{wer} bittet dich um einen Tausch</div>
              </div>
              <Pill size="sm" tone="warn">Antwort offen</Pill>
            </div>
            <div style={{ fontSize: 13.5, minWidth: 0, overflowWrap: "anywhere" }}>
              Du übernimmst {da ? `${da.name} (${zeitText(da)})` : "einen freien Tag"}
              {" "}und gibst {meinDa ? `${meinDa.name} (${zeitText(meinDa)})` : "deinen freien Tag"} ab.
              {a.text && <div style={{ marginTop: 4 }}>„{a.text}"</div>}
            </div>
            {konflikt.length > 0 && (
              <div className="hinweisfeld warn"><Icon n="warnung" size={16} />
                <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>Der Dienst würde bei dir Vorgaben verletzen: {konflikt[0]}</span></div>)}
            {mein.abwesenheit && (
              <div className="hinweisfeld warn"><Icon n="warnung" size={16} />
                <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{abwesendHinweis(abwArt(mein.abwesenheit.art).label)}</span></div>)}
            <TauschVorwarnung m={m} ich={ich} a={a} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn size={mobil ? undefined : "sm"} kind="primary" style={knopf} onClick={() => akt.tauschAntworten(a.id, true)}>Zustimmen</Btn>
              <Btn size={mobil ? undefined : "sm"} kind="quiet" style={knopf} onClick={() => akt.tauschAntworten(a.id, false)}>Ablehnen</Btn>
            </div>
          </div>);
      })}
    </div>);
}

/* ==========================================================================
   TAUSCH AM TELEFON (mobil.jsx, Mein Plan → Tag → „Tausch für diesen Tag suchen“)
   Wie am Rechner (Tauschbörse, Fenster „Tauschgesuch“) wählt die Person optional eine Gegenseite. Ohne Auswahl entsteht das offene
   Gesuch für alle (akt.tauschAusPlan); mit Auswahl derselbe Tauschantrag wie am Rechner (akt.stelleAntrag): Der Server prüft
   Rolle, Betrieb und Regelwerk, setzt die Antwort der Gegenseite auf „offen“ und benachrichtigt sie. Die Auswahl ist nur eine
   Anzeige — entschieden wird serverseitig.
   ========================================================================== */
const hatId = (x) => x !== undefined && x !== null && x !== "";
/** Personen, die als Gegenseite am Telefon zur Wahl stehen: dieselbe Auswahl wie am Rechner. */
export const tauschPartnerKandidaten = (m, ich, tag) => (m.personen || [])
  .filter((p) => String(p.id) !== String(ich.id) && imDienst(p, tag) && p.imSchichtdienst !== false)
  .sort((a, b) => `${a.nachname} ${a.vorname}`.localeCompare(`${b.nachname} ${b.vorname}`, "de"));
/** Sendet den Tausch für `datum`: ohne Gegenseite als offenes Gesuch, mit Gegenseite als Tauschantrag an sie. */
export function tauschSenden(akt, m, ich, datum, partnerId) {
  if (!hatId(partnerId)) return akt.tauschAusPlan(datum);
  return akt.stelleAntrag({ typ: "tausch", von: datum, bis: datum, dienstId: personTag(m, ich, datum).dienstId,
    partnerId, text: "", interessenten: [] });
}
const personName = (m, id) => { const p = (m.personen || []).find((x) => String(x.id) === String(id)); return p ? `${p.vorname} ${p.nachname}` : "der anderen Person"; };

/**
 * Vorwarnung vor der Zusage am Telefon: was nach dem Tausch gegen den Dienst spricht (Ruhezeit, Arbeitszeitgrenzen, Qualifikation,
 * Besetzung), je Seite des Tauschs — dieselbe Prüfung wie bei der Entscheidung der Planung (lib/tausch-konflikte.js). Reiner
 * Hinweis: nichts wird gesperrt; ein harter Befund verhindert nur die Genehmigung und wird serverseitig durchgesetzt.
 * @param {{ m: any, a: any, ich: any, oben?: number }} p `a`: Tauschantrag oder Gesuch (Person, Gegenseite, Tag); `oben`: Abstand nach oben
 */
export function TauschVorwarnung({ m, a, ich, oben = 0 }) {
  const r = tauschVorwarnung(m, a, ich.id, { vorgabenBudget: neuesVorgabenBudget() });
  if (!r || (!r.hinweise.length && !r.sperre)) return null;
  return (<div style={{ display: "grid", gap: 8, marginTop: oben }} role="status" aria-label="Vorwarnung zum Tausch">
    {r.sperre && <div className="hinweisfeld warn"><Icon n="warnung" size={16} />
      <span>Der Tausch kann so nicht genehmigt werden: {r.sperre}. Du kannst trotzdem anfragen; die Planung entscheidet.</span></div>}
    {r.hinweise.map((h) => (
      <div key={h.wer + h.dienst} className="hinweisfeld warn"><Icon n="warnung" size={16} />
        <span>{h.eigen ? "Du übernähmst" : `${h.wer} übernähme`} {h.dienst}: {h.texte.join(" · ")}</span></div>))}
  </div>);
}

/** Rückfrage vor dem Senden: Auswahl der Gegenseite, Text je nach Auswahl, „Senden“ und „Abbrechen“. */
export function TauschFrageTelefon({ sitz, akt, gewaehlt, setGewaehlt, abbrechenRef }) {
  const m = sitz.mandant, ich = sitz.person;
  const darfWaehlen = darf(sitz, "req.create") && ich.imSchichtdienst !== false;
  const kandidaten = darfWaehlen ? tauschPartnerKandidaten(m, ich, gewaehlt.datum) : [];
  const partnerId = kandidaten.some((p) => String(p.id) === String(gewaehlt.partnerId)) ? gewaehlt.partnerId : null;
  return (<>
    {hatId(partnerId)
      ? <div className="th-frage" role="alert">Tauschanfrage an {personName(m, partnerId)} senden? Nur diese Person (und die Planung) sieht deinen
        Namen und diesen Tag. Sie sagt zu oder ab; sagt sie zu, entscheidet danach die Planung. Du kannst die Anfrage zurücknehmen,
        solange sie offen ist.</div>
      : <div className="th-frage" role="alert">Tauschgesuch veröffentlichen? Es ist sofort sichtbar: Alle im Betrieb, auch
        aus anderen Bereichen, sowie Planung und Leitung sehen deinen Namen und diesen Tag. Du kannst es zurücknehmen,
        solange es offen ist.</div>}
    {kandidaten.length > 0 && (
      <Field label="Tauschpartner (optional)" hint="Ohne Auswahl sieht das Gesuch der ganze Betrieb.">
        <Sel value={hatId(partnerId) ? String(partnerId) : ""} style={{ minHeight: 46 }}
          onChange={(e) => setGewaehlt({ ...gewaehlt, partnerId: (kandidaten.find((p) => String(p.id) === e.target.value) || {}).id ?? null })}>
          <option value="">— offenes Gesuch für alle —</option>
          {kandidaten.map((p) => <option key={p.id} value={String(p.id)}>{p.nachname}, {p.vorname}</option>)}
        </Sel></Field>)}
    {hatId(partnerId) && <TauschVorwarnung m={m} ich={ich} a={{ typ: "tausch", personId: ich.id, partnerId, von: gewaehlt.datum }} />}
    <Btn kind="primary" className="th-aktion" onClick={() => { tauschSenden(akt, m, ich, gewaehlt.datum, partnerId); setGewaehlt(null); }}>
      {hatId(partnerId) ? "Anfrage senden" : "Jetzt veröffentlichen"}</Btn>
    <button type="button" ref={abbrechenRef} className="btn btn-quiet th-aktion"
      onClick={() => setGewaehlt({ datum: gewaehlt.datum, t: gewaehlt.t })}>Abbrechen</button>
  </>);
}

/** Stand des eigenen Tauschs für den Tag: offenes Gesuch in der Börse oder Anfrage an eine benannte Gegenseite. */
export function TauschStandTelefon({ m, gesuch, akt, fertig }) {
  const mitPartner = hatId(gesuch.partnerId);
  const stand = gesuch.partnerAntwort === "zugestimmt" ? "Sie oder er hat zugestimmt, die Planung entscheidet."
    : gesuch.partnerAntwort === "abgelehnt" ? "Sie oder er hat abgelehnt." : "Die Antwort steht noch aus.";
  return (<>
    <div className="th-frage">{mitPartner ? `Für diesen Tag hast du ${personName(m, gesuch.partnerId)} um einen Tausch gebeten. ${stand}`
      : "Für diesen Tag steht dein Tauschgesuch in der Tauschbörse."}</div>
    <Btn kind="quiet" className="th-aktion" onClick={() => { akt.zieheAntragZurueck(gesuch.id); fertig(); }}>
      {mitPartner ? "Tauschanfrage zurücknehmen" : "Tauschgesuch zurücknehmen"}</Btn>
  </>);
}

/* ==========================================================================
   TAUSCHBÖRSE — offene Gesuche ohne festen Partner
   ========================================================================== */
export function Tauschboerse({ sitz, akt }) {
  const vorgabenBudget = neuesVorgabenBudget();   // ein Vorgaben-Budget je Renderdurchlauf (Review #566), nicht je Eintrag
  const m = sitz.mandant;
  const ich = sitz.person;
  const map = useMemo(() => Object.fromEntries((m.dienstarten || []).map((d) => [d.id, d])), [m.dienstarten]);
  const personMap = useMemo(() => {
    const out = new Map();
    for (const x of m.personen || []) {
      if (!x) continue;
      const key = String(x.id);
      if (!out.has(key)) out.set(key, x);
    }
    return out;
  }, [m.personen]);
  const [neu, setNeu] = useState(false);
  const [f, setF, leeren] = useEntwurf({ datum: "", partnerId: "", text: "" });
  const [sendet, setSendet] = useState(false);
  const sendetRef = useRef(false);
  const [fehler, setFehler] = useState(null);
  const d0 = heute();
  const boerse = useMemo(() => offeneGesuche(m.anfragen, d0), [m.anfragen, d0]);
  /* Wer über Anträge der Einheit entscheiden darf, sieht auch deren
     Tauschvorgänge — nicht nur die eigenen (Entscheidung C7). Der Server
     filtert m.anfragen bereits je Rolle (server/lib/sicht.mjs: anfragen
     für Beschäftigte, schichtAnfragen für Schichtverantwortung, WEG für
     Betriebsrat); diese Funktion grenzt die Anzeige im Betrieb weiter auf
     eigene, an mich gerichtete und entscheidbare Vorgänge ein. */
  const { meine, fremde } = useMemo(() => {
    const imUmfang = (a) => {
      if (String(a.personId) === String(ich.id) || (a.partnerId && String(a.partnerId) === String(ich.id))) return true;
      const pp = personMap.get(String(a.personId));
      return !!pp && darfEntscheiden(sitz, einheitAm(pp, a.von));
    };
    const liste = (m.anfragen || []).filter((a) => a.typ === "tausch" && imUmfang(a))
      .sort((a, b) => (a.von < b.von ? 1 : a.von > b.von ? -1 : 0));
    return { meine: liste, fremde: liste.some((a) => String(a.personId) !== String(ich.id)) };
  }, [m.anfragen, personMap, sitz, ich.id]);
  const boerseFenster = useListenFenster(boerse.length, LISTEN_SCHWELLE, d0);
  const meineFenster = useListenFenster(meine.length, LISTEN_SCHWELLE, String(ich.id));
  const sichtbareBoerse = useMemo(() => boerse.slice(0, boerseFenster.zeigen), [boerse, boerseFenster.zeigen]);
  const sichtbareMeine = useMemo(() => meine.slice(0, meineFenster.zeigen), [meine, meineFenster.zeigen]);
  const eigeneDienste = useMemo(
    () => (neu ? Array.from({ length: 45 }, (_, i) => addDays(d0, i)).filter((d) => personTag(m, ich, d).dienstId) : []),
    [neu, m, ich, d0],
  );
  const partnerKandidaten = useMemo(
    () => (neu ? tauschPartnerKandidaten(m, ich, f.datum || heute()) : []),
    [neu, m, ich, f.datum, d0],
  );
  const schliessen = () => { if (sendetRef.current || sendet) return; setFehler(null); setNeu(false); };
  const einstellen = async () => {
    if (!f.datum || sendetRef.current || sendet) return;
    setFehler(null);
    const partnerId = partnerKandidaten.some((p) => String(p.id) === String(f.partnerId)) ? f.partnerId : null;
    sendetRef.current = true;
    setSendet(true);
    try {
      const r = await akt.stelleAntrag({ typ: "tausch", von: f.datum, bis: f.datum, dienstId: personTag(m, ich, f.datum).dienstId,
        partnerId, text: f.text, interessenten: [] });
      if (r && r.fehler) { setFehler(r.fehler); return; }
      leeren(); setNeu(false);
    } catch (e) {
      setFehler((e && e.message) || "Das Tauschgesuch konnte nicht eingestellt werden.");
    } finally {
      sendetRef.current = false;
      setSendet(false);
    }
  };

  return (
    <div style={{ minWidth: 0, maxWidth: "100%" }}>
      <H1 sub="Wer keinen festen Tauschpartner hat, stellt ein offenes Gesuch ein. Alle im Betrieb sehen es und können sich melden. Erst danach entscheidet die Planung."
        right={darf(sitz, "req.create") && ich.imSchichtdienst !== false &&
          <Btn kind="primary" className="mit-plus" onClick={() => setNeu(true)}>Gesuch einstellen</Btn>}>Tauschbörse</H1>

      <Leitraster seiteBreite={360}
        haupt={<>
      {/* Referenz 18: jedes offene Gesuch eine eigene Karte (Symbol, Dienst, Meldungen, Anmerkung, Konfliktfeld, Knöpfe). */}
      <TauschAnfragenAnDich sitz={sitz} akt={akt} />
      {boerse.length === 0
        ? <Card><Leer titel="Keine offenen Gesuche" text="Sobald jemand einen Dienst zum Tausch anbietet, erscheint er hier für alle sichtbar." /></Card>
        : <div className="kartenraster" role="list" aria-label={`Offene Gesuche, ${boerse.length} offen`}>
          {sichtbareBoerse.map((a) => {
            const p = personMap.get(String(a.personId));
            const t = p ? personTag(m, p, a.von) : null;
            const da = t && map[t.dienstId];
            const eigen = String(a.personId) === String(ich.id);
            const schonGemeldet = (a.interessenten || []).some((x) => String(x) === String(ich.id));
            const eigenerDienst = personTag(m, ich, a.von);
            /* Derselbe Dienst: es gäbe nichts zu tauschen (lib/veraltet.js) — dann keine Meldung anbieten. */
            const gleich = !!da && eigenerDienst.dienstId === da.id;
            return (
              <div key={a.id} role="listitem" className="karte kachel-karte" style={{ minWidth: 0, maxWidth: "100%", overflowWrap: "anywhere" }}>
                <div className="kachel-karte-kopf" style={{ flexWrap: "wrap" }}>
                  {da ? <Zelle da={da} size={40} /> : <span className="tausch-platzhalter gross" aria-hidden="true"><Icon n="tausch" size={18} /></span>}
                  <div style={{ flex: "1 1 180px", minWidth: 0, overflowWrap: "anywhere" }}>
                    <div style={{ fontSize: 15, fontWeight: 640 }}>
                      {fLang(a.von)}{da ? ` · ${da.name}` : ""}</div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 2 }}>
                      {p ? `${p.vorname} ${p.nachname}` : "?"} sucht Tausch
                      {da ? ` · ${zeitText(da)}` : ""}
                    </div>
                  </div>
                  <Pill size="sm" tone={(a.interessenten || []).length ? "accent" : "neutral"}>
                    {(a.interessenten || []).length ? `${a.interessenten.length} Meldung${a.interessenten.length > 1 ? "en" : ""}` : "neu"}</Pill>
                </div>
                <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  {a.text && <div style={{ fontSize: 13.5 }}>„{a.text}"</div>}
                  <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 4 }}>eingestellt {formatErstellt(a.erstellt)}</div>
                  {(a.interessenten || []).length > 0 && p && darfEntscheiden(sitz, einheitAm(p, a.von)) && (
                    <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 9 }}>
                      {a.interessenten.map((iid) => {
                        const ip = personMap.get(String(iid));
                        if (!ip) return null;
                        const konflikt = da ? hindernisse(m, ip, a.von, da, { vorgabenBudget }).length > 0 : false;
                        return (
                          <Btn key={iid} size="sm" kind={konflikt ? "danger" : "ok"}
                            title={konflikt ? "Einteilung würde Vorgaben verletzen" : "Tausch mit dieser Person bestätigen"}
                            aria-label={`Tausch mit ${ip.vorname} ${ip.nachname} bestätigen${konflikt ? " (Vorgabenkonflikt)" : ""}`}
                            onClick={() => akt.mitWarnung(m, { titel: "Tausch bestätigen",
                              eintraege: [...(t && t.dienstId ? [{ personId: iid, datum: a.von, dienstId: t.dienstId }] : []),
                                ...(() => { const t2 = personTag(m, ip, a.von);
                                  return t2 && t2.dienstId && m.dienstarten.some((x) => x.id === t2.dienstId)
                                    ? [{ personId: a.personId, datum: a.von, dienstId: t2.dienstId }] : []; })()],
                              knopf: "Tausch bestätigen", immerZeigen: false,
                              ausfuehren: (best) => akt.tauschZuteilen(a.id, iid, best) })}>
                            {konflikt ? <Icon n="warnung" size={14} /> : <Icon n="haken" size={14} />}{ip.vorname} {ip.nachname}
                          </Btn>);
                      })}
                    </div>)}
                </div>
                {!eigen && eigenerDienst.dienstId && (
                  <div className="hinweisfeld warn">
                    <Icon n="warnung" size={16} />
                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>Du hast an diesem Tag bereits {(map[eigenerDienst.dienstId] || {}).name} — {gleich
                      ? "denselben Dienst, es gibt nichts zu tauschen." : "bei einer Meldung würden die Dienste getauscht."}</span>
                  </div>)}
                {!eigen && ich.imSchichtdienst !== false && eigenerDienst.abwesenheit && (
                  <div className="hinweisfeld warn">
                    <Icon n="warnung" size={16} />
                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{abwesendHinweis(abwArt(eigenerDienst.abwesenheit.art).label)}</span>
                  </div>)}
                {!eigen && ich.imSchichtdienst !== false && !schonGemeldet && !gleich && (
                  <TauschVorwarnung m={m} ich={ich} a={{ ...a, partnerId: ich.id }} />)}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {eigen
                    ? <Btn size="sm" kind="quiet" onClick={() => akt.zieheAntragZurueck(a.id)}>Zurückziehen</Btn>
                    : ich.imSchichtdienst !== false && (
                      schonGemeldet
                        ? <Btn size="sm" kind="quiet" onClick={() => akt.tauschAbmelden(a.id)}>Meldung zurücknehmen</Btn>
                        : !gleich && <Btn size="sm" kind="primary" onClick={() => akt.tauschMelden(a.id)}>Ich übernehme</Btn>)}
                </div>
              </div>);
          })}
        </div>}
      <ListenFensterLeiste fenster={boerseFenster} gesamt={boerse.length} einheit="Gesuche" />

        </>}
        seite={<>
      {meine.length > 0 && (
        <Card style={{ minWidth: 0, maxWidth: "100%" }}>
          <CardHead right={fremde ? <Lab>Stand der Entscheidung</Lab> : undefined}>
            {fremde ? "Tauschvorgänge" : "Meine Tauschvorgänge"}</CardHead>
          <div className="zeilenkacheln">
          {sichtbareMeine.map((a) => {
            const wer = String(a.personId) === String(ich.id) ? null : personMap.get(String(a.personId));
            const partner = a.partnerId ? personMap.get(String(a.partnerId)) || null : null;
            const stand = gegenseiteStand(a, partner ? partner.nachname : "der Partner", String(a.partnerId) === String(ich.id));
            return (
              <div key={a.id} className="zeilenkachel">
                <div style={{ flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 620, ...NUM }}>
                    {fKurz(a.von)}{a.partnerId ? ` · mit ${String(a.partnerId) === String(ich.id) ? "dir" : (partner || {}).nachname}` : " · offenes Gesuch"}</div>
                  {wer && <div style={{ fontSize: 12.5, color: C.dim }}>{wer.vorname} {wer.nachname}</div>}
                  {stand && <div style={{ fontSize: 12.5, color: C.dim }}>{stand}</div>}
                  {a.antwort && <div style={{ fontSize: 12.5, color: C.dim }}>{a.antwort}</div>}
                </div>
                <Pill size="sm" tone={a.status === "offen" ? "warn" : a.status === "genehmigt" ? "ok" : "danger"}>{a.status}</Pill>
              </div>);
          })}
          </div>
          <ListenFensterLeiste fenster={meineFenster} gesamt={meine.length} einheit="Vorgänge" />
        </Card>)}

        </>} />

      <Sheet open={neu} onClose={schliessen} titel="Tauschgesuch einstellen" width={560}
        onVerwerfen={() => { leeren(); setFehler(null); setNeu(false); }}>
        <div style={{ display: "grid", gap: 15 }}>
          <Field label="Dienst, den du abgeben möchtest">
            <Sel value={f.datum} onChange={(e) => {
              const neuesDatum = e.target.value;
              const gueltig = f.partnerId && tauschPartnerKandidaten(m, ich, neuesDatum || heute())
                .some((p) => String(p.id) === String(f.partnerId));
              setFehler(null);
              setF({ ...f, datum: neuesDatum, partnerId: gueltig ? f.partnerId : "" });
            }}>
              <option value="">— wählen —</option>
              {eigeneDienste.map((d) => {
                const da = map[personTag(m, ich, d).dienstId];
                return <option key={d} value={d}>{fLang(d)} — {da ? da.name : ""}</option>; })}
            </Sel></Field>
          <Field label="Tauschpartner" hint="Ohne Auswahl wird das Gesuch für alle sichtbar eingestellt.">
            <Sel value={partnerKandidaten.some((p) => String(p.id) === String(f.partnerId)) ? f.partnerId : ""}
              onChange={(e) => { setFehler(null); setF({ ...f, partnerId: e.target.value }); }}>
              <option value="">— offenes Gesuch für alle —</option>
              {partnerKandidaten.map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname}</option>)}
            </Sel></Field>
          {f.datum && hatId(f.partnerId) && partnerKandidaten.some((p) => String(p.id) === String(f.partnerId)) && (
            <TauschVorwarnung m={m} ich={ich} a={{ typ: "tausch", personId: ich.id, partnerId: f.partnerId, von: f.datum }} />)}
          <Field label="Anmerkung"><Inp value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })}
            placeholder="z. B. Familienfeier, tausche gern gegen einen Spätdienst" /></Field>
          {fehler && <div role="alert" style={{ fontSize: 13, color: C.danger }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" disabled={sendet} onClick={schliessen}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!f.datum || sendet} onClick={einstellen}>{sendet ? "Wird eingestellt …" : "Einstellen"}</Btn>
          </div>
        </div>
      </Sheet>
    </div>);
}
