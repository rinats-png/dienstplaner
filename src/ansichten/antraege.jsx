/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo, useState } from "react";
import { darf } from "../lib/berechtigung.js";
import { darfEntscheiden, abwArt } from "../lib/fachlogik.js";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { fLang, fKurz } from "../lib/datum.js";
import { H1, Seg, Card, Leer, Pill, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { between } from "../regelwerk.js";
import { personTag } from "../lib/fachlogik.js";
import { Urlaubsrunde } from "./urlaubsrunde.jsx";
import { Kapazitaetsvorschau } from "./kapazitaetsvorschau.jsx";
import { gegenseiteStand } from "../lib/tauschgesuche.js";
import { tauschKonflikte } from "../lib/tausch-konflikte.js";
import { neuesVorgabenBudget } from "../../server/lib/vorgabenwirkung.mjs";
import { Icon } from "../gestalt/icons.jsx";
import { zeitText } from "../lib/format.js";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";

/** Stand einer Einsatzanfrage der Planung („Wer kann einspringen?“) in Worten für die Planung. */
export const einsatzanfrageStand = (a, wer) => (a.status === "offen" ? `wartet auf Zusage von ${wer}`
  : a.status === "genehmigt" ? `${wer} hat zugesagt` : `${wer} hat nicht zugesagt${a.antwort ? ` (${a.antwort})` : ""}`);

/* ================================ ANTRÄGE ================================ */
export function Antraege({ sitz, akt }) {
  const m = sitz.mandant;
  const [reiter, setReiter] = useState("einzeln");
  const [f, setF] = useState("offen");
  const { dienstarten, map, personMap, einheitMap, alle, offenAnzahl } = useMemo(() => {
    const da = Array.isArray(m.dienstarten) ? m.dienstarten : [];
    const pe = Array.isArray(m.personen) ? m.personen : [];
    const eh = Array.isArray(m.einheiten) ? m.einheiten : [];
    const an = Array.isArray(m.anfragen) ? m.anfragen : [];
    const dMap = Object.fromEntries(da.map((d) => [d.id, d]));
    const pMap = new Map(pe.map((p) => [p.id, p]));
    const eMap = new Map(eh.map((e) => [e.id, e]));
    const darfAlle = darf(sitz, "req.approve.all");
    const gefiltert = an.filter((a) => {
      const p = a && pMap.get(a.personId);
      return p && (darfAlle || darfEntscheiden(sitz, einheitAm(p, a.von)));
    });
    let offen = 0;
    for (const a of gefiltert) if (a.status === "offen") offen += 1;
    return { dienstarten: da, map: dMap, personMap: pMap, einheitMap: eMap, alle: gefiltert, offenAnzahl: offen };
  }, [m, sitz]);
  const gezeigt = useMemo(
    () => alle.filter((a) => f === "alle" || a.status === f).sort((a, b) => ((a.erstellt || "") < (b.erstellt || "") ? 1 : -1)),
    [alle, f],
  );
  const fenster = useListenFenster(gezeigt.length, LISTEN_SCHWELLE, `${reiter}|${f}`);
  const sichtbare = useMemo(() => gezeigt.slice(0, fenster.zeigen), [gezeigt, fenster.zeigen]);
  const vorgabenBudget = useMemo(() => neuesVorgabenBudget(), [m, sichtbare]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <H1 sub="Urlaubsanträge und Tauschanfragen aus dem eigenen Zuständigkeitsbereich. Bei Genehmigung werden Abwesenheit beziehungsweise Tausch unmittelbar in den Plan übernommen."
        right={<Seg value={reiter} onChange={setReiter}
          options={[{ id: "einzeln", label: "Einzelanträge" }, { id: "runde", label: "Jahresurlaubsrunde" }]} />}>
        Anträge</H1>

      {reiter === "runde" ? <Urlaubsrunde sitz={sitz} akt={akt} /> : (<>
      {dienstarten.length > 0 && <Kapazitaetsvorschau sitz={sitz} />}
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
        <Seg value={f} onChange={setF} options={[
          { id: "offen", label: `Offen · ${offenAnzahl}` },
          { id: "genehmigt", label: "Genehmigt" }, { id: "abgelehnt", label: "Abgelehnt" }, { id: "alle", label: "Alle" }]} />
      </div>

      <Card>
        {gezeigt.length === 0
          ? <Leer titel="Nichts zu entscheiden" text="In dieser Ansicht liegen derzeit keine Vorgänge." />
          : sichtbare.map((a, i) => {
            const p = personMap.get(a.personId);
            const partner = a.partnerId ? personMap.get(a.partnerId) || null : null;
            const eh = einheitMap.get(einheitAm(p, a.von));
            const t = a.typ === "tausch" ? personTag(m, p, a.von) : null;
            const einsatz = a.typ === "einsatz";
            /* Vor der Entscheidung: was der Tausch für beide bedeutet (nur ein offener Antrag, dem die Gegenseite zugestimmt hat). */
            const konflikte = a.status === "offen" && a.typ === "tausch" && a.partnerAntwort !== "offen" && a.partnerAntwort !== "abgelehnt"
              ? tauschKonflikte(m, a, { vorgabenBudget }) : null;
            const edienst = einsatz ? map[a.dienstId] : null;
            return (
              <div key={a.id} className="row" style={{ display: "flex", gap: 16, padding: "17px 22px",
                borderBottom: i < sichtbare.length - 1 ? `1px solid ${C.lineSoft}` : "none", alignItems: "flex-start", flexWrap: "wrap" }}>
                <span style={{ width: 4, alignSelf: "stretch", borderRadius: "var(--v4-r-pille)", flexShrink: 0,
                  background: a.status === "offen" ? C.warn : a.status === "genehmigt" ? C.ok : C.danger }} />
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14.5, fontWeight: 600 }}>{p.vorname} {p.nachname}</span>
                    <Pill size="sm">{eh ? eh.name : "—"}</Pill>
                    <Pill size="sm" tone={a.typ === "tausch" || einsatz ? "violet" : "accent"}>
                      {a.typ === "tausch" ? "Tausch" : einsatz ? "Einspringen" : abwArt(a.art).label}</Pill>
                  </div>
                  <div style={{ fontSize: 13, color: C.dim, marginTop: 5, ...NUM }}>
                    {einsatz
                      ? `${fLang(a.von)} · ${edienst ? `${edienst.name} (${zeitText(edienst)})` : "Dienst"} · ${einsatzanfrageStand(a, p.nachname)}`
                      : a.typ === "tausch"
                      ? `${fLang(a.von)} · ${t && t.dienstId ? (map[t.dienstId] || {}).name : "kein Dienst"} · mit ${partner ? `${partner.vorname} ${partner.nachname}` : "unbekannt"}`
                      : `${fKurz(a.von)} bis ${fKurz(a.bis)} · ${between(a.von, a.bis) + 1} Kalendertage`}
                  </div>
                  {gegenseiteStand(a, partner ? partner.nachname : "die Gegenseite") &&
                    <div style={{ marginTop: 6 }}><Pill size="sm" tone={a.partnerAntwort === "zugestimmt" ? "ok" : a.partnerAntwort === "abgelehnt" ? "danger" : "warn"}>
                      {gegenseiteStand(a, partner ? partner.nachname : "die Gegenseite")}</Pill></div>}
                  {konflikte && konflikte.sperre && (
                    <div className="hinweisfeld warn" role="alert"><Icon n="warnung" size={16} />
                      <span>Der Tausch ist nicht möglich: {konflikte.sperre}.</span></div>)}
                  {konflikte && konflikte.hinweise.map((h) => (
                    <div key={h.wer} className="hinweisfeld warn"><Icon n="warnung" size={16} />
                      <span>{h.wer} übernähme {h.dienst}: {h.texte.join(" · ")}</span></div>))}
                  {a.text && <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 4 }}>„{a.text}"</div>}
                  <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 4 }}>gestellt {a.erstellt}</div>
                  {a.antwort && <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>Antwort: {a.antwort}</div>}
                </div>
                {a.status === "offen" && einsatz ? (
                  <Btn size="sm" kind="quiet" onClick={() => akt.einsatzanfrageZurueckziehen(a.id)}>Anfrage zurückziehen</Btn>
                ) : a.status === "offen" ? (
                  <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
                    <Btn size="sm" kind="ok" disabled={a.typ === "tausch" && !!a.partnerId && (a.partnerAntwort === "offen" || a.partnerAntwort === "abgelehnt" || !!(konflikte && konflikte.sperre))}
                      title={a.typ === "tausch" && a.partnerAntwort === "offen" ? "Erst nach der Zustimmung der Gegenseite" : konflikte && konflikte.sperre ? "Ein harter Schutzbefund sperrt den Tausch" : undefined}
                      onClick={() => akt.entscheideAntrag(a.id, true)}>Genehmigen</Btn>
                    <Btn size="sm" kind="danger" onClick={() => akt.entscheideAntrag(a.id, false)}>Ablehnen</Btn>
                  </div>
                ) : <Pill style={{ flexShrink: 0 }} tone={a.status === "genehmigt" ? "ok" : "danger"}>{a.status === "genehmigt" ? (einsatz ? "zugesagt" : "genehmigt") : (einsatz ? "nicht zugesagt" : "abgelehnt")}</Pill>}
              </div>);
          })}
        <ListenFensterLeiste fenster={fenster} gesamt={gezeigt.length} einheit="Anträge" />
      </Card>
      </>)}
    </div>);
}
