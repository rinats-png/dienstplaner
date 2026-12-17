/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { zeitText } from "../lib/format.js";
import { useState } from "react";
import { abwArt, darfEntscheiden, hindernisse, personTag } from "../lib/fachlogik.js";
import { einheitAm, imDienst } from "../../server/lib/fachpruefung.mjs";
import { addDays } from "../regelwerk.js";
import { neuesVorgabenBudget } from "../../server/lib/vorgabenwirkung.mjs";
import { heute, fLang, fKurz } from "../lib/datum.js";
import { H1, Btn, Card, CardHead, Pill, Leer, Lab, Field, Sel, Inp } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { Leitraster } from "../gestalt/ansichten.jsx";
import { C } from "../farben.js";
import { Zelle, Sheet } from "../ui/leisten.jsx";
import { useEntwurf } from "../ui/dialogfokus.js";
import { Icon } from "../gestalt/icons.jsx";
import { NUM } from "../ui/thema.js";
import { offeneGesuche, abwesendHinweis, anfragenAnMich, gegenseiteStand } from "../lib/tauschgesuche.js";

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
        const p = m.personen.find((x) => x.id === a.personId);
        const t = p ? personTag(m, p, a.von) : null;
        const da = t && map[t.dienstId];
        const mein = personTag(m, ich, a.von);
        const meinDa = map[mein.dienstId];
        const konflikt = da ? hindernisse(m, ich, a.von, da, { vorgabenBudget }) : [];
        const wer = p ? `${p.vorname} ${p.nachname}` : "Eine Kollegin oder ein Kollege";
        return (
          <div key={a.id} role="listitem" className="karte kachel-karte">
            <div className="kachel-karte-kopf">
              <Zelle da={da} size={40} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 640 }}>{fLang(a.von)}</div>
                <div style={{ fontSize: 12.5, color: C.dim, marginTop: 2 }}>{wer} bittet dich um einen Tausch</div>
              </div>
              <Pill size="sm" tone="warn">Antwort offen</Pill>
            </div>
            <div style={{ fontSize: 13.5 }}>
              Du übernimmst {da ? `${da.name} (${zeitText(da)})` : "einen freien Tag"}
              {" "}und gibst {meinDa ? `${meinDa.name} (${zeitText(meinDa)})` : "deinen freien Tag"} ab.
              {a.text && <div style={{ marginTop: 4 }}>„{a.text}"</div>}
            </div>
            {konflikt.length > 0 && (
              <div className="hinweisfeld warn"><Icon n="warnung" size={16} />
                <span>Der Dienst würde bei dir Vorgaben verletzen: {konflikt[0]}</span></div>)}
            {mein.abwesenheit && (
              <div className="hinweisfeld warn"><Icon n="warnung" size={16} />
                <span>{abwesendHinweis(abwArt(mein.abwesenheit.art).label)}</span></div>)}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn size={mobil ? undefined : "sm"} kind="primary" style={knopf} onClick={() => akt.tauschAntworten(a.id, true)}>Zustimmen</Btn>
              <Btn size={mobil ? undefined : "sm"} kind="quiet" style={knopf} onClick={() => akt.tauschAntworten(a.id, false)}>Ablehnen</Btn>
            </div>
          </div>);
      })}
    </div>);
}

/* ==========================================================================
   TAUSCHBÖRSE — offene Gesuche ohne festen Partner
   ========================================================================== */
export function Tauschboerse({ sitz, akt }) {
  const vorgabenBudget = neuesVorgabenBudget();   // ein Vorgaben-Budget je Renderdurchlauf (Review #566), nicht je Eintrag
  const m = sitz.mandant;
  const ich = sitz.person;
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const [neu, setNeu] = useState(false);
  const [f, setF, leeren] = useEntwurf({ datum: "", partnerId: "", text: "" });
  const boerse = offeneGesuche(m.anfragen, heute());
  /* Wer über Anträge der Einheit entscheiden darf, sieht auch deren
     Tauschvorgänge — nicht nur die eigenen (Entscheidung C7). Es ist eine
     Frage der Anzeige: m.anfragen liefert der Server allen Rollen ohnehin
     vollständig aus (bestandFuerRolle filtert Personen und Abwesenheiten,
     nicht die Anfragen), und die Anträge-Ansicht filtert genauso. Alle
     anderen sehen weiter nur ihre eigenen. */
  const imUmfang = (a) => {
    if (a.personId === ich.id || (a.partnerId && String(a.partnerId) === String(ich.id))) return true;
    const pp = m.personen.find((x) => x.id === a.personId);
    return !!pp && darfEntscheiden(sitz, einheitAm(pp, a.von));
  };
  const meine = m.anfragen.filter((a) => a.typ === "tausch" && imUmfang(a))
    .sort((a, b) => (a.von < b.von ? 1 : a.von > b.von ? -1 : 0));
  const fremde = meine.some((a) => a.personId !== ich.id);
  const eigeneDienste = Array.from({ length: 45 }, (_, i) => addDays(heute(), i))
    .filter((d) => personTag(m, ich, d).dienstId);

  return (
    <div>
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
          {boerse.map((a) => {
            const p = m.personen.find((x) => x.id === a.personId);
            const t = p ? personTag(m, p, a.von) : null;
            const da = t && map[t.dienstId];
            const eigen = a.personId === ich.id;
            const schonGemeldet = (a.interessenten || []).includes(ich.id);
            const eigenerDienst = personTag(m, ich, a.von);
            /* Derselbe Dienst: es gäbe nichts zu tauschen (lib/veraltet.js) — dann keine Meldung anbieten. */
            const gleich = !!da && eigenerDienst.dienstId === da.id;
            return (
              <div key={a.id} role="listitem" className="karte kachel-karte">
                <div className="kachel-karte-kopf">
                  <Zelle da={da} size={40} />
                  <div style={{ flex: 1, minWidth: 0 }}>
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
                <div style={{ minWidth: 0 }}>
                  {a.text && <div style={{ fontSize: 13.5 }}>„{a.text}"</div>}
                  <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 4 }}>eingestellt {a.erstellt}</div>
                  {(a.interessenten || []).length > 0 && darfEntscheiden(sitz, einheitAm(p, a.von)) && (
                    <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 9 }}>
                      {a.interessenten.map((iid) => {
                        const ip = m.personen.find((x) => x.id === iid);
                        if (!ip) return null;
                        const konflikt = da ? hindernisse(m, ip, a.von, da, { vorgabenBudget }).length > 0 : false;
                        return (
                          <Btn key={iid} size="sm" kind={konflikt ? "danger" : "ok"}
                            title={konflikt ? "Einteilung würde Vorgaben verletzen" : "Tausch mit dieser Person bestätigen"}
                            onClick={() => akt.mitWarnung(m, { titel: "Tausch bestätigen",
                              eintraege: [...(t && t.dienstId ? [{ personId: iid, datum: a.von, dienstId: t.dienstId }] : []),
                                ...(() => { const t2 = personTag(m, ip, a.von);
                                  return t2 && t2.dienstId && m.dienstarten.some((x) => x.id === t2.dienstId)
                                    ? [{ personId: a.personId, datum: a.von, dienstId: t2.dienstId }] : []; })()],
                              knopf: "Tausch bestätigen", immerZeigen: false,
                              ausfuehren: (best) => akt.tauschZuteilen(a.id, iid, best) })}>
                            {konflikt ? <Icon n="warnung" size={14} /> : <Icon n="haken" size={14} />}{ip.nachname}
                          </Btn>);
                      })}
                    </div>)}
                </div>
                {!eigen && eigenerDienst.dienstId && (
                  <div className="hinweisfeld warn">
                    <Icon n="warnung" size={16} />
                    <span>Du hast an diesem Tag bereits {(map[eigenerDienst.dienstId] || {}).name} — {gleich
                      ? "denselben Dienst, es gibt nichts zu tauschen." : "bei einer Meldung würden die Dienste getauscht."}</span>
                  </div>)}
                {!eigen && ich.imSchichtdienst !== false && eigenerDienst.abwesenheit && (
                  <div className="hinweisfeld warn">
                    <Icon n="warnung" size={16} />
                    <span>{abwesendHinweis(abwArt(eigenerDienst.abwesenheit.art).label)}</span>
                  </div>)}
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

        </>}
        seite={<>
      {meine.length > 0 && (
        <Card>
          <CardHead right={fremde ? <Lab>Stand der Entscheidung</Lab> : undefined}>
            {fremde ? "Tauschvorgänge" : "Meine Tauschvorgänge"}</CardHead>
          <div className="zeilenkacheln">
          {meine.map((a) => {
            const wer = a.personId === ich.id ? null : m.personen.find((x) => x.id === a.personId);
            const partner = a.partnerId ? m.personen.find((x) => x.id === a.partnerId) : null;
            const stand = gegenseiteStand(a, partner ? partner.nachname : "der Partner", String(a.partnerId) === String(ich.id));
            return (
              <div key={a.id} className="zeilenkachel">
                <div style={{ flex: 1, minWidth: 0 }}>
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
        </Card>)}

        </>} />

      <Sheet open={neu} onClose={() => setNeu(false)} titel="Tauschgesuch einstellen" width={560}
        onVerwerfen={() => { leeren(); setNeu(false); }}>
        <div style={{ display: "grid", gap: 15 }}>
          <Field label="Dienst, den du abgeben möchtest">
            <Sel value={f.datum} onChange={(e) => setF({ ...f, datum: e.target.value })}>
              <option value="">— wählen —</option>
              {eigeneDienste.map((d) => {
                const da = map[personTag(m, ich, d).dienstId];
                return <option key={d} value={d}>{fLang(d)} — {da ? da.name : ""}</option>; })}
            </Sel></Field>
          <Field label="Tauschpartner" hint="Ohne Auswahl wird das Gesuch für alle sichtbar eingestellt.">
            <Sel value={f.partnerId} onChange={(e) => setF({ ...f, partnerId: e.target.value })}>
              <option value="">— offenes Gesuch für alle —</option>
              {m.personen.filter((p) => p.id !== ich.id && imDienst(p, heute()) && p.imSchichtdienst !== false)
                .map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname}</option>)}
            </Sel></Field>
          <Field label="Anmerkung"><Inp value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })}
            placeholder="z. B. Familienfeier, tausche gern gegen einen Spätdienst" /></Field>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={() => setNeu(false)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!f.datum} onClick={() => {
              akt.stelleAntrag({ typ: "tausch", von: f.datum, bis: f.datum, dienstId: personTag(m, ich, f.datum).dienstId,
                partnerId: f.partnerId || null, text: f.text, interessenten: [] });
              setF({ datum: "", partnerId: "", text: "" }); setNeu(false); }}>Einstellen</Btn>
          </div>
        </div>
      </Sheet>
    </div>);
}
