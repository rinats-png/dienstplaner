/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect, useMemo, useRef } from "react";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { between } from "../regelwerk.js";
import { C } from "../farben.js";
import { Leer, klickbar, Card, CardHead, Lab, Rubrik, Avatar, Btn, Seg, H1, Pill, Field, Inp } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { fKurz } from "../lib/datum.js";
import { sgnIst } from "../lib/format.js";
import { Urlaubsrunde } from "./urlaubsrunde.jsx";
import { abwArt, urlaubskonto, stundenkonto, darfEntscheiden, auslastung, genehmigungsStand, darfStufe } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { OhneGutschriftHinweis } from "./arbeitszeitverteilung.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { wochenKapazitaet, wochenQuote, abwesendText } from "../lib/planhilfen.js";
import { gegenseiteStand } from "../lib/tauschgesuche.js";
import { zeitText } from "../lib/format.js";
import { tauschKonflikte } from "../lib/tausch-konflikte.js";
import { abwesenheitHinweis } from "../lib/veraltet.js";
import { einteilungenImZeitraum } from "../lib/abwesenheit-einteilungen.js";
import { neuesVorgabenBudget } from "../../server/lib/vorgabenwirkung.mjs";
import { einsatzanfrageStand } from "../lib/einsatzanfrage.js";
import { Kapazitaetsvorschau } from "./kapazitaetsvorschau.jsx";
import { Antragsglas } from "../crystal15/Antragsglas.jsx";
import { useListenFenster, ListenFensterLeiste, LISTEN_SCHWELLE } from "../lib/listenfenster.js";


export function AntraegeGeteilt({ sitz, akt, startFilter = "offen" }) {
  const m = sitz.mandant;
  const [filter, setFilter] = useState(startFilter);
  const [gewaehlt, setGewaehlt] = useState([]);          // Kennungen für Sammelaktionen
  const [zeiger, setZeiger] = useState(0);               // Tastaturzeiger
  const [reiter, setReiter] = useState("einzeln");
  const [notizen, setNotizen] = useState({});            // Anmerkung an die antragstellende Person, je Antrag (freiwillig)
  const notizRef = useRef(notizen);
  notizRef.current = notizen;
  const liste = useRef(null);

  const { personMap, personStrMap, einheitMap, dienstMap, sichtbar } = useMemo(() => {
    const pers = Array.isArray(m.personen) ? m.personen : [];
    const eh = Array.isArray(m.einheiten) ? m.einheiten : [];
    const da = Array.isArray(m.dienstarten) ? m.dienstarten : [];
    const afr = Array.isArray(m.anfragen) ? m.anfragen : [];
    const pMap = new Map(pers.map((x) => [x.id, x]));
    const pStrMap = new Map(pers.map((x) => [String(x.id), x]));
    const eMap = new Map(eh.map((x) => [x.id, x]));
    const dMap = new Map(da.map((x) => [x.id, x]));
    const darfAlle = darf(sitz, "req.approve.all");
    /* Einsatzanfragen („Wer kann einspringen?“) stehen hier mit eigenem Stand und Rücknahme; entscheiden kann sie nur die angefragte Person. */
    const gefiltert = afr.filter((a) => {
      const p = a && pMap.get(a.personId);
      return p && (darfAlle || darfEntscheiden(sitz, einheitAm(p, a.von)));
    });
    return { personMap: pMap, personStrMap: pStrMap, einheitMap: eMap, dienstMap: dMap, sichtbar: gefiltert };
  }, [m, sitz]);
  const alle = useMemo(() => sichtbar
    .filter((a) => filter === "alle" ? true : a.status === filter)
    .sort((a, b) => ((a.von || "") < (b.von || "") ? -1 : 1)), [sichtbar, filter]);
  const fenster = useListenFenster(alle.length, LISTEN_SCHWELLE, `${reiter}|${filter}`);
  const sichtbare = useMemo(() => alle.slice(0, fenster.zeigen), [alle, fenster.zeigen]);

  const probe = useMemo(() => alle.filter((a) => gewaehlt.includes(a.id) && a.typ === "abwesenheit"),
    [alle, gewaehlt]);
  const wochen = useMemo(() => (Array.isArray(m.dienstarten) && m.dienstarten.length ? wochenKapazitaet(m, 8, probe) : []), [m, probe]);
  const aktueller = alle[zeiger];

  /* Der zweite Klick eines Doppelklicks trifft die nächste Stufe oder die nachgerückte Zeile: nicht entscheiden. */
  /* Die Anmerkung geht mit der Entscheidung an die Person (Mitteilung und „Antwort“ am Antrag); ohne Anmerkung bleibt der
     Aufruf wie bisher. */
  const entscheide = (id, ja) => {
    const t = String(notizRef.current[id] || "").trim();
    if (t) akt.entscheideAntrag(id, ja, t); else akt.entscheideAntrag(id, ja);
  };
  const entscheideRef = useRef(entscheide);
  entscheideRef.current = entscheide;
  const einmal = (ev, id, ja) => { if (ev) ev.stopPropagation(); if (!ev || !(ev.detail > 1)) entscheide(id, ja); };

  const tauschGesperrt = (a) => !!a && a.typ === "tausch"
    && ((!a.partnerId) || (a.partnerAntwort !== undefined && a.partnerAntwort !== "zugestimmt"));
  const konflikteMap = useMemo(() => {
    const vorgabenBudget = neuesVorgabenBudget();
    const map = new Map();
    for (const a of sichtbare) {
      if (a && a.status === "offen" && a.typ === "tausch" && !!a.partnerId
        && a.partnerAntwort !== "offen" && a.partnerAntwort !== "abgelehnt") {
        const k = tauschKonflikte(m, a, { vorgabenBudget });
        if (k) map.set(a.id, k);
      }
    }
    return map;
  }, [m, sichtbare]);
  const konfliktSperre = (a) => {
    if (!a) return false;
    if (konflikteMap.has(a.id)) return !!konflikteMap.get(a.id).sperre;
    if (a.status === "offen" && a.typ === "tausch" && !!a.partnerId
      && a.partnerAntwort !== "offen" && a.partnerAntwort !== "abgelehnt") {
      const k = tauschKonflikte(m, a);
      return !!(k && k.sperre);
    }
    return false;
  };
  const waehlbar = (a) => !!a && a.status === "offen" && a.typ !== "einsatz"
    && darfStufe(sitz, a, genehmigungsStand(m, a));

  /* --- Tastatur: J/K blättern, G genehmigen, A ablehnen, Leertaste wählt --- */
  useEffect(() => {
    const taste = (e) => {
      if (e.target && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable)) return;
      /* Strg+A, Cmd+G und gehaltene Tasten entscheiden nichts; hinter einem offenen Dialog auch kein Buchstabe. */
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setZeiger((z) => {
          const neu = Math.min(Math.max(0, alle.length - 1), z + 1);
          if (neu >= fenster.zeigen && fenster.hatMehr) fenster.mehrZeigen();
          return neu;
        });
      }
      else if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); setZeiger((z) => Math.max(0, z - 1)); }
      else if (k === "g" && aktueller && aktueller.status === "offen" && aktueller.typ !== "einsatz"
        && !tauschGesperrt(aktueller) && !konfliktSperre(aktueller)
        && darfStufe(sitz, aktueller, genehmigungsStand(m, aktueller))) { e.preventDefault();
        entscheideRef.current(aktueller.id, true); }
      else if (k === "a" && aktueller && aktueller.status === "offen" && aktueller.typ !== "einsatz"
        && darfStufe(sitz, aktueller, genehmigungsStand(m, aktueller))) { e.preventDefault(); entscheideRef.current(aktueller.id, false); }
      else if (e.key === " " && waehlbar(aktueller)
        && !(e.target && e.target.closest && e.target.closest("button, a[href]"))) { e.preventDefault();
        setGewaehlt((g) => g.includes(aktueller.id) ? g.filter((x) => x !== aktueller.id) : [...g, aktueller.id]); }
    };
    window.addEventListener("keydown", taste);
    return () => window.removeEventListener("keydown", taste);
  }, [alle, zeiger, aktueller, akt, m, sitz, konflikteMap]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setZeiger(0); setGewaehlt([]); }, [filter]);
  useEffect(() => {
    setZeiger((z) => (alle.length === 0 ? 0 : Math.min(z, alle.length - 1)));
    const ids = new Set(alle.map((a) => a.id));
    setGewaehlt((g) => (g.every((id) => ids.has(id)) ? g : g.filter((id) => ids.has(id))));
  }, [alle]);

  const offeneZahl = sichtbar.filter((a) => a.status === "offen").length;
  const betroffen = (a) => {
    if (a.typ !== "abwesenheit") return [];
    return wochen.filter((w) => a.von <= w.bis && a.bis >= w.von).map((w) => w.kw);
  };
  const markiert = aktueller ? betroffen(aktueller) : [];
  /* Offener markierter Antrag, der noch nicht angehakt ist: Probe zusätzlich mit ihm (nur für die Zahl in seinen Wochen). */
  const mitMarkiert = aktueller && aktueller.typ === "abwesenheit" && aktueller.status === "offen"
    && !probe.some((a) => a.id === aktueller.id) ? [...probe, aktueller] : null;

  return (
    <div>
      <H1 rubrik="Anliegen"
        sub="Erst die Anträge, daneben die Kapazität. Bei Auswahl eines Antrags werden die betroffenen Wochen hervorgehoben — so ist vor der Entscheidung sichtbar, was sie auslöst."
        right={<div className="seg-umbruch" style={{ display: "flex", gap: 10, flexWrap: "wrap", minWidth: 0 }}>
          <Seg value={reiter} onChange={setReiter}
            options={[{ id: "einzeln", label: "Einzelanträge" }, { id: "runde", label: "Jahresurlaubsrunde" }]} />
          {/* Krankmeldung ist kein Antrag — derselbe Weg wie im Lagebild, mit denselben Rechten. */}
          <Btn onClick={() => akt.oeffneKrankmeldung(null)}><Icon n="krank" size={15} />Krankmeldung erfassen</Btn></div>}>
        Anträge</H1>

      {reiter === "runde" ? <Urlaubsrunde sitz={sitz} akt={akt} /> : (<>
        {m && m.dienstarten && m.dienstarten.length > 0 && <Kapazitaetsvorschau sitz={sitz} />}
        {/* Zwei Spalten brauchen Platz. Bei 390 Pixeln blieb für die rechte
           Spalte ein Streifen von sechzig Pixeln übrig, und die linke wurde
           so schmal, dass der Untertitel Wort für Wort umbrach. Unterhalb
           von 900 Pixeln stehen sie deshalb untereinander. */}
        <div className="zweispaltig" style={{ display: "grid",
          gridTemplateColumns: "minmax(0,1.25fr) minmax(300px,1fr)", gap: 18,
          alignItems: "start" }}>

          {/* ------------------------- Liste ------------------------- */}
          {/* Crystal 1.5: Fläche mit der mitwandernden Aussparung samt Pfeil (reine Optik, src/crystal15/Antragsglas.jsx).
              Sie folgt nur der Auswahl (zeiger); Zeiger, Hover und Fokus wählen und entscheiden nichts. */}
          <Antragsglas liste={liste} aktiv={aktueller ? aktueller.id : null}>
          <Card style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px",
              borderBottom: `1px solid ${C.line}`, flexWrap: "wrap" }}>
              <div className="seg-umbruch"><Seg value={filter} onChange={setFilter} options={[
                { id: "offen", label: `Offen ${offeneZahl ? `· ${offeneZahl}` : ""}` },
                { id: "genehmigt", label: "Genehmigt" }, { id: "abgelehnt", label: "Abgelehnt" },
                { id: "alle", label: "Alle" }]} /></div>
              <div style={{ flex: 1 }} />
              {gewaehlt.length > 0 ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span role="status" style={{ fontSize: 12.5, color: C.dim, ...NUM }}>{gewaehlt.length} gewählt</span>
                  <Btn size="sm" kind="ok" onClick={() => {
                    let uebersprungen = 0;
                    let rueckfrageUebersprungen = 0;
                    for (const id of gewaehlt) {
                      const a = alle.find((x) => x.id === id);
                      if (!waehlbar(a) || tauschGesperrt(a) || konfliktSperre(a)) { uebersprungen += 1; continue; }
                      const letzteStufe = genehmigungsStand(m, { ...a, freigaben: [...(a.freigaben || []), {}] }).fertig;
                      if (a.typ === "abwesenheit" && letzteStufe
                        && (Boolean(abwesenheitHinweis(m, a)) || einteilungenImZeitraum(sitz, m, a.personId, a.von, a.bis).length > 0)) {
                        rueckfrageUebersprungen += 1;
                        continue;
                      }
                      entscheide(id, true);
                    }
                    if ((uebersprungen > 0 || rueckfrageUebersprungen > 0) && akt && typeof akt.melden === "function") {
                      const teile = [];
                      if (uebersprungen > 0) teile.push(`${uebersprungen} ${uebersprungen === 1 ? "Antrag wurde" : "Anträge wurden"} übersprungen (Tausch gesperrt, nicht zuständig oder bereits entschieden)`);
                      if (rueckfrageUebersprungen > 0) teile.push(`${rueckfrageUebersprungen} ${rueckfrageUebersprungen === 1 ? "Antrag erfordert" : "Anträge erfordern"} eine Rückfrage — bitte einzeln genehmigen`);
                      akt.melden(`${teile.join("; ")}.`);
                    }
                    setGewaehlt([]);
                  }}>
                    Alle genehmigen</Btn>
                  <Btn size="sm" kind="danger" onClick={() => {
                    gewaehlt.filter((id) => waehlbar(alle.find((x) => x.id === id))).forEach((id) => entscheide(id, false));
                    setGewaehlt([]);
                  }}>
                    Alle ablehnen</Btn>
                  <Btn size="sm" kind="quiet" onClick={() => setGewaehlt([])}>Auswahl leeren</Btn>
                </div>
              ) : alle.length > 0 ? (
                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 11.5, color: C.dim }}>
                  <span><kbd className="taste">J</kbd> <kbd className="taste">K</kbd> blättern</span>
                  <span><kbd className="taste">G</kbd> genehmigen</span>
                  <span><kbd className="taste">A</kbd> ablehnen</span>
                  <span><kbd className="taste">␣</kbd> wählen</span>
                </div>) : null}
            </div>

            <div ref={liste} data-c15-liste="" style={{ maxHeight: "calc(100vh - 260px)", overflowY: "auto" }}>
              {alle.length === 0
                ? <Leer titel="Keine Anträge" text="In dieser Kategorie liegt derzeit nichts vor." />
                : sichtbare.map((a, i) => {
                  const p = personMap.get(a.personId);
                  const e = p && einheitMap.get(einheitAm(p, a.von));
                  const anGewaehlt = gewaehlt.includes(a.id);
                  const amZeiger = i === zeiger;
                  const tage = a.von && a.bis ? between(a.von, a.bis) + 1 : 1;
                  const partner = a.typ === "tausch" && a.partnerId ? personStrMap.get(String(a.partnerId)) || null : null;
                  const gegenseite = gegenseiteStand(a, partner ? partner.nachname : "der Gegenseite");
                  const dienst = a.typ === "einsatz" ? dienstMap.get(a.dienstId) || null : null;
                  /* Ein Tausch mit benannter Gegenseite wird erst nach deren Zustimmung entschieden (Server und akt.entscheideAntrag sperren sonst). */
                  const wartetAufGegenseite = a.typ === "tausch" && !!a.partnerId && a.partnerAntwort !== undefined && a.partnerAntwort !== "zugestimmt";
                  const ohnePartner = a.typ === "tausch" && !a.partnerId;
                  const konflikte = konflikteMap.get(a.id) || null;
                  const gesperrtDurchKonflikt = !!(konflikte && konflikte.sperre);
                  const darfWaehlen = waehlbar(a);
                  return (
                    <div key={a.id} className="c15-antrag" data-c15-aktuell={amZeiger ? "ja" : "nein"} onClick={() => setZeiger(i)}
                      style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", flexWrap: "wrap",
                        borderBottom: `1px solid ${C.lineSoft}`, cursor: "pointer",
                        background: amZeiger ? C.accentLight : anGewaehlt ? C.bg : "transparent",
                        borderLeft: amZeiger ? `3px solid ${C.accent}` : "3px solid transparent" }}>
                      {!darfWaehlen ? <span style={{ width: 15, flexShrink: 0 }} aria-hidden="true" /> : <input type="checkbox" checked={anGewaehlt} aria-label={`${a.typ === "tausch" ? "Tausch" : abwArt(a.art).label} am ${fKurz(a.von)} von ${p ? `${p.nachname}, ${p.vorname}` : "unbekannt"} für Sammelentscheidung auswählen`} onClick={(ev) => ev.stopPropagation()}
                        onChange={(ev) => setGewaehlt(ev.target.checked
                          ? [...gewaehlt, a.id] : gewaehlt.filter((x) => x !== a.id))}
                        className="ziel-haken" style={{ width: 15, height: 15, flexShrink: 0, accentColor: C.accent }} />}
                      {/* P2-11a: Die Zeile ist kein Bedienelement mehr (nested-interactive, WCAG 4.1.2).
                          Der Mausklick auf die freie Fläche der Zeile bleibt; für Tastatur und
                          Vorlesen ist der Inhaltsbereich die eigene Schaltfläche, Kästchen und
                          Entscheidungsknöpfe stehen als Geschwister daneben, nicht als Kinder. */}
                      <div {...klickbar(() => setZeiger(i))} aria-current={amZeiger ? "true" : undefined}
                        style={{ flex: "1 1 180px", minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                          {p && <Avatar person={p} size="sm" style={{ width: 24, height: 24, fontSize: 10 }} />}
                          <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                            {p ? `${p.nachname}, ${p.vorname}` : "?"}</span>
                          {e && <span style={{ fontSize: 11.5, color: C.dim }}>{e.name}</span>}
                        </div>
                        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3, ...NUM }}>
                          {a.typ === "tausch" ? "Tausch" : a.typ === "einsatz" ? "Einspringen" : abwArt(a.art).label} ·
                          {" "}{fKurz(a.von)}{tage > 1 ? ` bis ${fKurz(a.bis)} · ${tage} Tage` : ""}
                          {a.typ === "tausch" && partner ? ` · mit ${partner.vorname} ${partner.nachname}` : ""}
                          {a.typ === "einsatz" ? ` · ${dienst ? `${dienst.name} (${zeitText(dienst)})` : "Dienst"} · ${einsatzanfrageStand(a, p ? p.nachname : "der Person")}` : ""}
                        </div>
                        {(gegenseite || (ohnePartner && a.status === "offen")) && <div style={{ marginTop: 4 }}><Pill size="sm" tone={gegenseite ? (a.partnerAntwort === "zugestimmt" ? "ok" : a.partnerAntwort === "abgelehnt" ? "danger" : "warn") : "warn"}>
                          {gegenseite || "noch kein Tauschpartner — in der Tauschbörse zuteilen"}</Pill></div>}
                        {a.text && <div style={{ fontSize: 12, color: C.dim, marginTop: 3,
                          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>„{a.text}"</div>}
                      </div>
                      {a.status === "offen" ? (() => {
                        if (a.typ === "einsatz") return (
                          <Btn size="sm" kind="quiet" onClick={(ev) => { ev.stopPropagation(); akt.einsatzanfrageZurueckziehen(a.id); }}>Anfrage zurückziehen</Btn>);
                        const st = genehmigungsStand(m, a);
                        const darfIch = darfStufe(sitz, a, st);
                        return (<>
                          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            {st.noetig > 1 && (
                              <Pill size="sm" tone={st.erteilt ? "accent" : "warn"}>
                                {!st.erteilt && <span aria-hidden="true" style={{ marginRight: 4 }}>◆</span>}Stufe {st.erteilt + 1} von {st.noetig}</Pill>)}
                            {darfIch ? (<>
                              <Btn size="sm" kind="ok" disabled={wartetAufGegenseite || ohnePartner || gesperrtDurchKonflikt}
                                title={ohnePartner ? "Erst in der Tauschbörse einen Tauschpartner zuteilen" : wartetAufGegenseite ? "Erst nach der Zustimmung der Gegenseite" : gesperrtDurchKonflikt ? "Ein harter Schutzbefund sperrt den Tausch" : undefined} onClick={(ev) => einmal(ev, a.id, true)}>
                                {st.noetig > 1 && st.offen > 1 ? "Mitzeichnen" : "Genehmigen"}</Btn>
                              <Btn size="sm" onClick={(ev) => einmal(ev, a.id, false)}>Ablehnen</Btn>
                            </>) : (
                              <span style={{ fontSize: 12, color: C.dim }}>wartet auf {st.naechste}</span>)}
                          </div>
                          {/* Anmerkung an die Person: erscheint beim markierten Antrag, über die volle Zeilenbreite (auch bei 390 px). */}
                          {darfIch && amZeiger && a.typ !== "einsatz" && (
                            <div style={{ flex: "1 1 100%", minWidth: 0 }} onClick={(ev) => ev.stopPropagation()}>
                              <Field label="Anmerkung an die Person (freiwillig)"
                                hint="Geht mit der Entscheidung als Mitteilung an die Person und steht an ihrem Antrag; bei der Ablehnung ist sie die Begründung.">
                                <Inp value={notizen[a.id] || ""} maxLength={300} placeholder="z. B. Vertretung nicht gesichert, bitte anderen Zeitraum wählen"
                                  onChange={(ev) => setNotizen((x) => ({ ...x, [a.id]: ev.target.value }))} />
                              </Field>
                            </div>)}
                        </>);
                      })() : <Pill size="sm" tone={a.status === "genehmigt" ? "ok" : "danger"}>
                        {a.typ === "einsatz" ? (a.status === "genehmigt" ? "zugesagt" : "nicht zugesagt") : a.status}</Pill>}
                      {konflikte && konflikte.sperre && (
                        <div className="hinweisfeld warn" role="alert" style={{ flex: "1 1 100%", marginTop: 2 }}><Icon n="warnung" size={16} />
                          <span>Der Tausch ist nicht möglich: {konflikte.sperre}.</span></div>)}
                      {konflikte && konflikte.hinweise.map((h) => (
                        <div key={h.personId ?? h.wer} className="hinweisfeld warn" style={{ flex: "1 1 100%", marginTop: 2 }}><Icon n="warnung" size={16} />
                          <span>{h.wer} übernähme {h.dienst}: {h.texte.join(" · ")}</span></div>))}
                      {a.status !== "offen" && (a.antwort || a.durch) && (
                        <div style={{ flex: "1 1 100%", fontSize: 12, color: C.dim, lineHeight: 1.5 }}>
                          {a.durch ? `Entschieden von ${a.durch}${a.entschieden ? ` am ${a.entschieden}` : ""}.` : ""}
                          {a.antwort ? ` Anmerkung: ${a.antwort}` : ""}</div>)}
                    </div>);
                })}
              {(alle.length > LISTEN_SCHWELLE || fenster.hatMehr) && (
                <ListenFensterLeiste fenster={fenster} gesamt={alle.length} einheit="Anträge" />)}
            </div>
          </Card>
          </Antragsglas>

          {/* --------------------- Kapazitätsraster -------------------- */}
          <div style={{ position: "sticky", top: 76 }}>
            <Card>
              <CardHead right={<Lab>acht Wochen</Lab>}>Kapazität</CardHead>
              <div style={{ padding: 16 }}>
                {wochen.map((w) => {
                  const hervor = markiert.includes(w.kw);
                  const farbe = w.stand === "kippt" ? C.danger : w.stand === "eng" ? C.warn : C.ok;
                  const flaeche = w.stand === "kippt" ? C.dangerLight : w.stand === "eng" ? C.warnLight : C.okLight;
                  return (
                    <div key={w.kw} style={{ display: "flex", alignItems: "center", gap: 12,
                      padding: "9px 11px", borderRadius: "var(--v4-r-klein)", marginBottom: 5,
                      background: hervor ? flaeche : "transparent",
                      outline: hervor ? `1.5px solid ${farbe}` : "none" }}>
                      <span style={{ fontSize: 12, color: C.dim, minWidth: 62, ...NUM }}>
                        ab {fKurz(w.von)}</span>
                      {/* Auslastungsbalken: die Beschriftung steht über der Spur, nie auf der Marke (Crystal 1.5: kein Überlagern von
                          Text und Strich); der Umbruch ist erlaubt, damit sie auch bei 320 px nicht überläuft. */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {/* Hervorgehobene Woche: zusätzlich der Wert MIT dem markierten Antrag — die Zahl davor
                            rechnet nur mit angehakten Anträgen und zeigte sonst „0 %“ in genau der Woche des Antrags. */}
                        <span style={{ display: "block", padding: "0 2px 4px", fontSize: 11.5, lineHeight: 1.3,
                          color: C.dim, overflowWrap: "anywhere", ...NUM }}>{abwesendText(w)} abwesend
                          {hervor && mitMarkiert && ` · mit Antrag ${abwesendText(wochenQuote(m, w.von, mitMarkiert))}`}</span>
                        <div style={{ height: 12, borderRadius: "var(--v4-r-klein)", background: C.bg,
                          position: "relative", overflow: "hidden" }}>
                          <div style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: `${Math.min(100, w.quote)}%`,
                            background: `${farbe}2E`, borderRight: w.quote > 0 || w.abwesend > 0 ? `2px solid ${farbe}` : "none",
                            transition: "width .25s" }} />
                        </div>
                      </div>
                      <span style={{ minWidth: 66, textAlign: "right", fontSize: 12, fontWeight: 600,
                        color: w.stand === "kippt" ? C.danger : w.stand === "eng" ? C.warn : C.dim, ...NUM }}>
                        {w.neu > 0 ? `+${w.neu} neu` : w.dann > 0 ? `${w.dann} ${w.dann === 1 ? "Befund" : "Befunde"}` : "frei"}</span>
                    </div>);
                })}
              </div>
              <div style={{ padding: "0 16px 16px", fontSize: 12, color: C.dim, lineHeight: 1.5 }}>
                {gewaehlt.length > 0
                  ? `Gerechnet mit ${probe.length} ausgewählten Anträgen. Rot bedeutet: diese Woche kippt erst dadurch.`
                  : aktueller
                    ? "Die hervorgehobenen Wochen betrifft der markierte Antrag."
                    : "Antrag auswählen, um die betroffenen Wochen zu sehen."}
              </div>
            </Card>

            {aktueller && (
              <Card style={{ marginTop: 14, padding: 16 }}>
                <Rubrik style={{ marginBottom: 9 }}>Markierter Antrag</Rubrik>
                {(() => {
                  const p = personMap.get(aktueller.personId);
                  if (!p) return null;
                  const vonStr = String(aktueller.von || "");
                  const jahr = Number(vonStr.slice(0, 4));
                  /* Antrag über den Jahreswechsel: Er belastet zwei Urlaubskonten — beide zeigen. */
                  const jahre = [...new Set([jahr, Number(String(aktueller.bis || vonStr).slice(0, 4))])].filter((j) => Number.isFinite(j) && j > 0);
                  return (<>
                    <div style={{ fontSize: 15, fontWeight: 650 }}>{p.vorname} {p.nachname}</div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3 }}>{p.funktion}</div>
                    <div style={{ display: "grid", gap: 6, marginTop: 12, fontSize: 12.5 }}>
                      {jahre.map((j) => { const uk = urlaubskonto(m, p, j); return (
                        <div key={j} style={{ display: "flex", justifyContent: "space-between" }}>
                          <span style={{ color: C.dim }}>Urlaub übrig{jahre.length > 1 ? ` ${j}` : ""}</span>
                          <span style={NUM}>{uk.beiLeitung ? uk.vermerk : uk.anspruch === null || uk.rest === null ? "nicht hinterlegt" : `${uk.rest} von ${uk.anspruch} Tagen`}</span></div>); })}
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: C.dim }}>Stundenkonto</span>
                        <span style={NUM}>{sgnIst(stundenkonto(m, p, vonStr.slice(0, 7)))} h</span></div>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: C.dim }}>Auslastung</span>
                        <span style={NUM}>{auslastung(m, p, vonStr.slice(0, 7)).pct} %</span></div>
                    </div>
                    {aktueller.typ === "abwesenheit" && <OhneGutschriftHinweis sitz={sitz} m={m} p={p} art={aktueller.art} von={aktueller.von} />}
                  </>);
                })()}
              </Card>)}
          </div>
        </div></>)}
    </div>);
}
