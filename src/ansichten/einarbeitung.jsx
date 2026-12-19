/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo } from "react";
import { heute, fDatum, fKurz } from "../lib/datum.js";
import { addDays, between } from "../regelwerk.js";
import { H1, Btn, Card, Leer, Field, Sel, Inp, Avatar, Pill } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { UebersichtStil, Ring } from "../komponenten/uebersichten.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { Sheet } from "../ui/leisten.jsx";
import { useEntwurf } from "../ui/dialogfokus.js";
import { imDienst, einheitAm } from "../../server/lib/fachpruefung.mjs";
import { Hinweisband, Kennzahlen } from "../gestalt/ansichten.jsx";
import { mehrzahl } from "../lib/rollen.js";
import { einarbeitungLage } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";

/* ============================== EINARBEITUNG =========================== */
export function Einarbeitung({ sitz, akt }) {
  const m = sitz.mandant;
  const [neu, setNeu] = useState(false);
  const [f, setF, leeren] = useEntwurf(() => ({ personId: "", mentorId: "", von: heute(), bis: addDays(heute(), 56), ziel: "" }));
  const lage = useMemo(() => einarbeitungLage(m, heute(), addDays(heute(), 90)), [m]);
  const darfPflegen = darf(sitz, "staff.edit");
  const zeitraumFalsch = Boolean(f.von && f.bis && f.bis < f.von);

  return (
    <div>
      <H1 rubrik="Personal"
        sub="Neue Kräfte werden einer festen Begleitung zugeordnet. CENTRIC prüft für jeden Diensttag, ob beide tatsächlich zusammen eingeteilt sind."
        right={darfPflegen && <Btn kind="primary" className="mit-plus" onClick={() => setNeu(true)}>Einarbeitung anlegen</Btn>}>
        Einarbeitung</H1>

      {/* Referenz 26: Kennzahlreihe und je Einarbeitung eine Paarkarte (neue Kraft ⇄ Begleitung, Woche x von y, Ring der
          gemeinsamen Dienste, Zeilenkacheln für „gemeinsam geplant“ und getrennt eingeteilte Tage). Zahlen aus einarbeitungLage. */}
      {lage.length > 0 && (
        <Kennzahlen min={220} kacheln={[
          { label: "Laufende Einarbeitungen", wert: lage.length },
          { label: "Gemeinsame Dienste", wert: lage.reduce((s, e) => s + e.begleitet, 0),
            einheit: `/ ${lage.reduce((s, e) => s + e.tage, 0)}`, sub: "geplant im Zeitraum" },
          { label: "Konflikte", wert: lage.reduce((s, e) => s + e.allein.length, 0),
            ton: lage.some((e) => e.allein.length) ? "warn" : "ok", sub: "getrennt eingeteilt" }]} />)}

      {lage.length === 0
        ? <Card><Leer titel="Keine laufende Einarbeitung"
            text="Ordne einer neuen Kraft eine Begleitung zu — die App prüft dann, ob beide gemeinsam Dienst haben." /></Card>
        : <div className="kartenraster breit">
            <UebersichtStil />
            {lage.map((e) => {
              const wochen = Math.max(1, Math.ceil((between(e.von, e.bis) + 1) / 7));
              const woche = Math.min(wochen, Math.max(1, Math.ceil((between(e.von, heute()) + 1) / 7)));
              return (
              <div key={e.personId + e.von} className="karte kachel-karte">
                <div className="kachel-karte-kopf" style={{ flexWrap: "wrap" }}>
                  <Avatar person={e.person} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 640 }}>{e.person.vorname} {e.person.nachname}</div>
                    <div style={{ fontSize: 12.5, color: C.dim }}>neu im Team</div>
                  </div>
                  <span className="symbolfeld klein a1" aria-hidden="true"><Icon n="tausch" size={15} /></span>
                  {e.mentor ? <Avatar person={e.mentor} /> : null}
                  <div style={{ minWidth: 0, flex: "1 1 130px" }}>
                    <div style={{ fontSize: 15.5, fontWeight: 640 }}>{e.mentor ? `${e.mentor.vorname} ${e.mentor.nachname}` : "nicht zugeordnet"}</div>
                    <div style={{ fontSize: 12.5, color: C.dim }}>begleitet</div>
                  </div>
                  <Pill size="sm" tone="accent">Woche {woche} von {wochen}</Pill>
                </div>
                <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
                  <Ring anteil={e.tage ? e.begleitet / e.tage : 0} gross={`${e.begleitet}/${e.tage}`} klein="gemeinsam"
                    label={`${e.begleitet} von ${e.tage} Diensten gemeinsam`} />
                  <div style={{ flex: 1, minWidth: 220, display: "grid", gap: 8 }}>
                    {e.allein.length === 0
                      ? <div className="zeilenkachel"><span className="symbolfeld klein a1" aria-hidden="true"><Icon n="haken" size={15} /></span>
                          <div><div style={{ fontSize: 14, fontWeight: 640 }}>Gemeinsame Dienste geplant</div>
                            <div style={{ fontSize: 12.5, color: C.dim }}>CENTRIC prüft jeden Diensttag</div></div></div>
                      : <div className="zeilenkachel"><span className="symbolfeld klein warn" aria-hidden="true"><Icon n="warnung" size={15} /></span>
                          <div style={{ minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 640 }}>
                            {fKurz(e.allein[0])} getrennt eingeteilt</div>
                            <div style={{ fontSize: 12.5, color: C.dim }}>
                              {e.allein.length > 1 ? `und ${e.allein.length - 1} weitere: ${e.allein.slice(1, 5).map(fKurz).join(", ")}` : "neue Kraft ohne Begleitung im Dienst"}</div></div></div>}
                    <div style={{ fontSize: 12.5, color: C.dim, ...NUM }}>{fDatum(e.von)} bis {fDatum(e.bis)}{e.ziel ? ` · ${e.ziel}` : ""}</div>
                  </div>
                </div>
                {darfPflegen && <div><Btn size="sm" kind="danger"
                  onClick={() => akt.loescheEinarbeitung(e.personId, e.von)}>Beenden</Btn></div>}
              </div>); })}
          </div>}

      <Sheet open={neu} onClose={() => setNeu(false)} titel="Einarbeitung anlegen" width={560}
        onVerwerfen={() => { leeren(); setNeu(false); }}>
        <div style={{ display: "grid", gap: 16 }}>
          <Field label="Neue Kraft">
            <Sel value={f.personId} onChange={(e) => setF({ ...f, personId: e.target.value })}>
              <option value="">— wählen —</option>
              {m.personen.filter((p) => imDienst(p, heute()) && p.imSchichtdienst !== false)
                .map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname} · {p.funktion}</option>)}
            </Sel></Field>
          <Field label="Begleitung" hint="Sollte derselben Einheit angehören, sonst treffen sich beide selten im Dienst.">
            <Sel value={f.mentorId} onChange={(e) => setF({ ...f, mentorId: e.target.value })}>
              <option value="">— wählen —</option>
              {m.personen.filter((p) => imDienst(p, heute()) && p.imSchichtdienst !== false && p.id !== f.personId)
                .map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname} · {p.funktion}</option>)}
            </Sel></Field>
          {f.personId && f.mentorId && einheitAm(m.personen.find((p) => p.id === f.personId), heute())
            !== einheitAm(m.personen.find((p) => p.id === f.mentorId), heute()) && (
            <Hinweisband ton="warn" style={{ marginBottom: 0, boxShadow: "none" }}>
              Beide gehören verschiedenen {mehrzahl(m.einheitLabel)} an. Sie werden dadurch kaum gemeinsam Dienst haben.
            </Hinweisband>)}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 13 }}>
            <Field label="Von"><Inp type="date" value={f.von} onChange={(e) => setF({ ...f, von: e.target.value })} /></Field>
            <Field label="Bis"><Inp type="date" value={f.bis} onChange={(e) => setF({ ...f, bis: e.target.value })} /></Field>
          </div>
          {zeitraumFalsch && (
            <Hinweisband ton="warn" style={{ marginBottom: 0, boxShadow: "none" }}>
              Das Ende liegt vor dem Beginn. Bitte den Zeitraum richtig herum eintragen.
            </Hinweisband>)}
          <Field label="Ziel der Einarbeitung">
            <Inp value={f.ziel} onChange={(e) => setF({ ...f, ziel: e.target.value })}
              placeholder="z. B. selbstständiger Nachtdienst nach acht Wochen" /></Field>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={() => setNeu(false)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!f.personId || !f.mentorId || !f.von || !f.bis || zeitraumFalsch}
              onClick={() => { akt.neueEinarbeitung(f); setNeu(false);
                setF({ personId: "", mentorId: "", von: heute(), bis: addDays(heute(), 56), ziel: "" }); }}>
              Anlegen</Btn>
          </div>
        </div>
      </Sheet>
    </div>);
}
