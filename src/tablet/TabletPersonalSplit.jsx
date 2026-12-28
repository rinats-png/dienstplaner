/* ==========================================================================
   TABLET-09 — Ref 04: Mitarbeiterverwaltung (Crystal 1.5 Master-Detail)
   Querformat: 2-Spalten Master-Detail mit Scroll-Erhalt der linken Liste.
   Hochformat: Liste -> Detail -> Zurück (44-px-Touch-Ziele).
   Crystal-Initialen-Avatare rein über Design-Tokens (--v4-akzent1..5).
   ========================================================================== */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CrystalKarte } from "../crystal15/CrystalFormen.jsx";
import { CentricIcon } from "../icons/index.js";
import { Btn, Inp, Pill, Seg, Sel, klickbar } from "../ui/bausteine.jsx";
import {
  ALLE_STANDORTE,
  abwArt,
  abwesenheitAm,
  einheitenAmStandort,
  kontoSichtbar,
  mehrereStandorte,
  nachweisLage,
  personAmStandort,
  stundenkonto,
  urlaubskonto,
} from "../lib/fachlogik.js";
import { fDatum, heute as heuteTag } from "../lib/datum.js";
import { n1, sgnIst } from "../lib/format.js";
import { darf } from "../lib/berechtigung.js";
import { RECHTE_GRUPPEN, rechteDerRolle, rollenName } from "../lib/rollen.js";
import { einheitAm, eintrittFehlt, imDienst } from "../../server/lib/fachpruefung.mjs";
import { kuenftigerBeginn } from "../../server/lib/beschaeftigung.mjs";
import { useListenFenster, LISTEN_SCHWELLE } from "../lib/listenfenster.js";
import "./tablet-kernansichten.css";

/** Erzeugt bis zu 2 Großbuchstaben-Initialen aus Vor- und Nachname. */
export function avatarInitialen(person) {
  if (!person) return "?";
  const v = String(person.vorname || "").trim();
  const n = String(person.nachname || "").trim();
  const init = `${v.charAt(0)}${n.charAt(0)}`.toUpperCase().trim();
  return init || "?";
}

/** Deterministischer Crystal-Avatar-Ton ("1".."5" → --v4-akzent1..5). */
export function avatarTonIndex(person) {
  const key = `${(person && person.id) || ""}|${(person && person.vorname) || ""} ${(person && person.nachname) || ""}`.trim();
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) % 997;
  return String((hash % 5) + 1);
}

/** Filtert Personen nach Standort, Team/Einheit, Status und Suchbegriff. */
export function filterPersonen(mandant, personen, {
  standortId = ALLE_STANDORTE,
  einheitId = "alle",
  statusFilter = "alle",
  suche = "",
  stichtag = "",
} = {}) {
  if (!Array.isArray(personen)) return [];
  const d0 = stichtag || heuteTag();
  const q = String(suche || "").trim().toLowerCase();

  return personen.filter((p) => {
    if (!p) return false;
    const kuenftig = !eintrittFehlt(p) && Boolean(kuenftigerBeginn(p, d0)) && !p.austritt && p.status !== "gesperrt";
    const refTag = kuenftig ? kuenftigerBeginn(p, d0) : d0;

    if (mandant && !personAmStandort(mandant, p, standortId, refTag)) return false;
    if (einheitId !== "alle" && einheitAm(p, refTag) !== einheitId) return false;

    if (statusFilter === "aktiv" && (!imDienst(p, d0) && !kuenftig)) return false;
    if (statusFilter === "aus" && !p.austritt) return false;
    if (statusFilter === "abwesend") {
      const abw = mandant ? abwesenheitAm(mandant, p.id, d0) : null;
      if (!abw) return false;
    }

    if (q) {
      const text = `${p.vorname || ""} ${p.nachname || ""} ${p.funktion || ""} ${p.personalnummer || ""}`.toLowerCase();
      if (!text.includes(q)) return false;
    }
    return true;
  });
}

/** Sammelt echte Fristen einer Person (Nachweise, Vertrag, Urlaub, Probezeit). */
export function berechnePersonFristen(person, nachweisInfos, urlaub) {
  const fristen = [];
  if (Array.isArray(nachweisInfos)) {
    for (const item of nachweisInfos) {
      if (!item || !item.datum) continue;
      fristen.push({
        id: `nw-${item.id || item.name}-${item.datum}`,
        titel: item.name || "Qualifikationsnachweis",
        datum: item.datum,
        ton: item.abgelaufen ? "danger" : "warn",
        status: item.abgelaufen ? "Abgelaufen" : "Läuft bald ab",
      });
    }
  }
  if (person && person.probezeitBis) {
    fristen.push({ id: "probezeit", titel: "Probezeitende", datum: person.probezeitBis, ton: "info", status: "Frist" });
  }
  if (person && person.befristung) {
    fristen.push({ id: "befristung", titel: "Vertragsbefristung", datum: person.befristung, ton: "warn", status: "Vertrag" });
  }
  if (person && person.austritt) {
    fristen.push({ id: "austritt", titel: "Austrittsdatum", datum: person.austritt, ton: "danger", status: "Austritt" });
  }
  if (urlaub && typeof urlaub.verfall === "string" && urlaub.verfall) {
    fristen.push({ id: "urlaub-verfall", titel: "Urlaubsverfall", datum: urlaub.verfall, ton: "warn", status: "Urlaub" });
  }
  return fristen.sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
}

function qualStatusListe(mandant, person, nachweisMap) {
  const qualiMap = new Map(((mandant && mandant.qualifikationen) || []).map((q) => [String(q.id), q]));
  const ids = Array.isArray(person && person.qualifikationen)
    ? person.qualifikationen
    : (Array.isArray(person && person.quals) ? person.quals : []);
  return ids.map((qid) => {
    const meta = qualiMap.get(String(qid));
    const nw = nachweisMap.get(`${person.id}|${qid}`);
    return {
      id: String(qid),
      name: meta ? meta.name : String(qid),
      kurz: meta ? (meta.kurz || meta.name) : String(qid),
      ton: nw ? (nw.abgelaufen ? "danger" : "warn") : "ok",
      hinweis: nw ? `${nw.abgelaufen ? "Abgelaufen" : "Läuft ab"} ${fDatum(nw.datum)}` : "Gültig",
    };
  });
}

function rechteGruppenZusammenfassung(mandant, rolleId) {
  const matrix = mandant && mandant.matrix;
  const aktiveRechte = new Set(rechteDerRolle(matrix, rolleId));
  return RECHTE_GRUPPEN
    .map(([gruppe, eintraege]) => ({
      gruppe,
      anzahl: eintraege.filter(([key]) => aktiveRechte.has(key)).length,
      gesamt: eintraege.length,
    }))
    .filter((g) => g.anzahl > 0);
}

export function TabletPersonalSplit({ sitz, ym, oeffnePerson, initialStandortId = ALLE_STANDORTE }) {
  const m = sitz && sitz.mandant;
  const d0 = heuteTag();
  const aktiverMonat = ym || d0.slice(0, 7);
  const jahr = Number(aktiverMonat.slice(0, 4)) || Number(d0.slice(0, 4));
  const darfKonten = Boolean(sitz) && darf(sitz, "account.view.all");

  const [standortId, setStandortId] = useState(initialStandortId);
  const [einheitId, setEinheitId] = useState("alle");
  const [statusFilter, setStatusFilter] = useState("alle");
  const [sucheRoh, setSucheRoh] = useState("");
  const [suche, setSuche] = useState("");
  const [auswahlId, setAuswahlId] = useState(null);
  const [mobileAnsicht, setMobileAnsicht] = useState("liste");

  const listeScrollRef = useRef(null);
  const scrollPosRef = useRef(0);

  useEffect(() => {
    setStandortId(initialStandortId);
  }, [initialStandortId]);

  useEffect(() => {
    const t = setTimeout(() => setSuche(sucheRoh), 150);
    return () => clearTimeout(t);
  }, [sucheRoh]);

  const einheiten = useMemo(() => (m ? einheitenAmStandort(m, standortId) : []), [m, standortId]);

  useEffect(() => {
    if (einheitId !== "alle" && !einheiten.some((e) => e.id === einheitId)) {
      setEinheitId("alle");
    }
  }, [einheiten, einheitId]);

  const einheitMap = useMemo(
    () => new Map(((m && m.einheiten) || []).map((e) => [String(e.id), e])),
    [m],
  );
  const standortMap = useMemo(
    () => new Map(((m && m.standorte) || []).map((s) => [String(s.id), s])),
    [m],
  );

  // Einmalige Nachweis-Analyse (O(1)-Lookup je Person & Qualifikation)
  const nachweisDaten = useMemo(() => {
    const jePerson = new Map();
    const jeQual = new Map();
    if (!m) return { jePerson, jeQual };
    const lage = nachweisLage(m);
    const eintragen = (arr, abgelaufen) => {
      for (const item of arr || []) {
        if (!item || !item.person || !item.qual) continue;
        const pid = String(item.person.id);
        const qid = String(item.qual.id);
        const datum = item.bis || item.ablauf || item.datum || "";
        const eintrag = { id: qid, name: item.qual.name || qid, datum, abgelaufen };
        const liste = jePerson.get(pid) || [];
        liste.push(eintrag);
        jePerson.set(pid, liste);
        jeQual.set(`${pid}|${qid}`, eintrag);
      }
    };
    eintragen(lage.abgelaufen, true);
    eintragen(lage.bald, false);
    return { jePerson, jeQual };
  }, [m]);

  const gelistete = useMemo(() => {
    if (!m || !Array.isArray(m.personen)) return [];
    return m.personen.filter((p) => {
      if (!p) return false;
      const kuenftig = !eintrittFehlt(p) && Boolean(kuenftigerBeginn(p, d0)) && !p.austritt && p.status !== "gesperrt";
      return imDienst(p, d0) || Boolean(p.austritt) || eintrittFehlt(p) || kuenftig;
    });
  }, [m, d0]);

  const gefiltert = useMemo(
    () => filterPersonen(m, gelistete, { standortId, einheitId, statusFilter, suche, stichtag: d0 }),
    [m, gelistete, standortId, einheitId, statusFilter, suche, d0],
  );

  const fenster = useListenFenster(gefiltert.length, LISTEN_SCHWELLE, `${standortId}|${einheitId}|${statusFilter}|${suche}`);
  const sichtbare = useMemo(() => gefiltert.slice(0, fenster.zeigen), [gefiltert, fenster.zeigen]);

  const aktivPerson = useMemo(() => {
    if (auswahlId) {
      const gefunden = gefiltert.find((p) => String(p.id) === String(auswahlId));
      if (gefunden) return gefunden;
    }
    return gefiltert[0] || null;
  }, [gefiltert, auswahlId]);

  const merkeScroll = useCallback(() => {
    if (listeScrollRef.current) {
      scrollPosRef.current = listeScrollRef.current.scrollTop;
    }
  }, []);

  const oeffneZeile = useCallback((personId) => {
    merkeScroll();
    setAuswahlId(personId);
    if (typeof oeffnePerson === "function") {
      oeffnePerson(personId);
    } else {
      setMobileAnsicht("detail");
    }
  }, [merkeScroll, oeffnePerson]);

  const zeigeDetailMobil = useCallback((personId) => {
    merkeScroll();
    setAuswahlId(personId);
    setMobileAnsicht("detail");
  }, [merkeScroll]);

  const zurueckZurListe = useCallback(() => {
    setMobileAnsicht("liste");
  }, []);

  // Scroll-Position nach Rückkehr aus dem Hochformat-Detail sauber wiederherstellen
  useEffect(() => {
    if (mobileAnsicht === "liste" && listeScrollRef.current) {
      listeScrollRef.current.scrollTop = scrollPosRef.current;
    }
  }, [mobileAnsicht]);

  if (!m) return null;

  const zeigeStandorte = mehrereStandorte(m);

  const renderDetail = (p) => {
    if (!p) {
      return (
        <div className="tps-detail-scroll">
          <p className="tk-leer">Keine Person entspricht den aktuellen Filterkriterien.</p>
        </div>
      );
    }

    const kuenftig = !eintrittFehlt(p) && Boolean(kuenftigerBeginn(p, d0)) && !p.austritt && p.status !== "gesperrt";
    const refTag = kuenftig ? kuenftigerBeginn(p, d0) : d0;
    const eh = einheitMap.get(String(einheitAm(p, refTag)));
    const st = eh && eh.standortId ? standortMap.get(String(eh.standortId)) : null;
    const abw = abwesenheitAm(m, p.id, d0);
    const kontoErlaubt = darfKonten && kontoSichtbar(sitz, p);
    const kto = kontoErlaubt ? stundenkonto(m, p, aktiverMonat) : null;
    const url = kontoErlaubt ? urlaubskonto(m, p, jahr) : null;
    const quals = qualStatusListe(m, p, nachweisDaten.jeQual);
    const fristen = berechnePersonFristen(p, nachweisDaten.jePerson.get(String(p.id)) || [], url);
    const rechteGruppen = rechteGruppenZusammenfassung(m, p.rolle);
    const arbeitstage = Array.isArray(p.arbeitstage) && p.arbeitstage.length > 0
      ? p.arbeitstage.join(", ")
      : "Nicht hinterlegt";

    return (
      <div className="tps-detail-scroll" aria-label={`Details für ${p.vorname} ${p.nachname}`}>
        <button type="button" className="btn btn-quiet tps-zurueck" onClick={zurueckZurListe}>
          <CentricIcon name="arrow-left" size={16} strokeWidth={1.7} /> Zurück zur Liste
        </button>

        <div className="tps-detail-kopf">
          <span
            className="tps-avatar tps-avatar--gross"
            data-ton={avatarTonIndex(p)}
            aria-hidden="true"
          >
            {avatarInitialen(p)}
          </span>
          <div className="tk-kopf-text">
            <h2 className="tps-detail-name">{p.vorname} {p.nachname}</h2>
            <p className="tps-detail-sub">
              {p.funktion || rollenName(m, p.rolle)}
              {eh ? ` · ${eh.name}` : ""}
              {st ? ` · ${st.name}` : ""}
            </p>
            <div className="tk-badge-zeile" style={{ marginTop: 8 }}>
              <Pill size="sm">{rollenName(m, p.rolle)}</Pill>
              {p.austritt ? (
                <Pill tone="danger" size="sm">Austritt {fDatum(p.austritt)}</Pill>
              ) : kuenftig ? (
                <Pill tone="info" size="sm">Eintritt {fDatum(refTag)}</Pill>
              ) : abw ? (
                <Pill tone="warn" size="sm">{abwArt(abw.art).label}</Pill>
              ) : (
                <Pill tone="ok" size="sm">Aktiv</Pill>
              )}
            </div>
          </div>
          {typeof oeffnePerson === "function" && (
            <Btn kind="quiet" size="sm" onClick={() => oeffnePerson(p.id)}>
              Akte öffnen
            </Btn>
          )}
        </div>

        <div className="tps-sektionen">
          {/* 1. Stammdaten */}
          <section className="tps-sektion" aria-label="Stammdaten">
            <h3 className="tps-sektion-titel">Stammdaten</h3>
            <dl className="tps-dl">
              <div className="tps-dl-zeile">
                <dt>Personalnummer</dt>
                <dd>{p.personalnummer || "–"}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Team / {m.einheitLabel || "Einheit"}</dt>
                <dd>{eh ? eh.name : "–"}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Standort</dt>
                <dd>{st ? st.name : "–"}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Eintritt</dt>
                <dd>{eintrittFehlt(p) ? "Fehlt" : fDatum(p.eintritt)}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Austritt</dt>
                <dd>{p.austritt ? fDatum(p.austritt) : "–"}</dd>
              </div>
            </dl>
          </section>

          {/* 2. Vertrag */}
          <section className="tps-sektion" aria-label="Vertrag">
            <h3 className="tps-sektion-titel">Vertrag</h3>
            <dl className="tps-dl">
              <div className="tps-dl-zeile">
                <dt>Wochenstunden</dt>
                <dd>{Number.isFinite(Number(p.wochenstunden)) ? `${n1(Number(p.wochenstunden))} h` : "–"}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Beschäftigungsmodell</dt>
                <dd>{p.modell || p.beschaeftigungsart || "Standard"}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Arbeitstage</dt>
                <dd>{arbeitstage}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Befristung</dt>
                <dd>{p.befristung ? fDatum(p.befristung) : "Unbefristet / offen"}</dd>
              </div>
            </dl>
          </section>

          {/* 3. Zeitkonto */}
          <section className="tps-sektion" aria-label="Zeitkonto">
            <h3 className="tps-sektion-titel">Zeitkonto ({aktiverMonat})</h3>
            {kontoErlaubt ? (
              <dl className="tps-dl">
                <div className="tps-dl-zeile">
                  <dt>Aktueller Saldo</dt>
                  <dd>{kto === null ? "–" : `${sgnIst(kto)} h`}</dd>
                </div>
                <div className="tps-dl-zeile">
                  <dt>Hinweis</dt>
                  <dd>{kto === null ? "Datenschutz / kein Ist" : (kto > 0 ? "Guthaben" : kto < 0 ? "Minusstunden" : "Ausgeglichen")}</dd>
                </div>
              </dl>
            ) : (
              <p className="tk-hinweis">Nicht sichtbar (fehlende Berechtigung oder Datenschutz).</p>
            )}
          </section>

          {/* 4. Resturlaub */}
          <section className="tps-sektion" aria-label="Resturlaub">
            <h3 className="tps-sektion-titel">Resturlaub ({jahr})</h3>
            {kontoErlaubt && url ? (
              url.beiLeitung ? (
                <p className="tk-hinweis">{url.vermerk || "Wird bei der Leitung geführt."}</p>
              ) : (
                <dl className="tps-dl">
                  <div className="tps-dl-zeile">
                    <dt>Rest / Anspruch</dt>
                    <dd>{n1(url.rest)} / {n1(url.anspruch)} Tage</dd>
                  </div>
                  <div className="tps-dl-zeile">
                    <dt>Genommen</dt>
                    <dd>{Number.isFinite(Number(url.genommen)) ? `${n1(url.genommen)} Tage` : "–"}</dd>
                  </div>
                  <div className="tps-dl-zeile">
                    <dt>Übertrag</dt>
                    <dd>{Number.isFinite(Number(url.uebertrag)) ? `${n1(url.uebertrag)} Tage` : "–"}</dd>
                  </div>
                </dl>
              )
            ) : (
              <p className="tk-hinweis">Nicht sichtbar (fehlende Berechtigung oder Datenschutz).</p>
            )}
          </section>

          {/* 5. Qualifikationen */}
          <section className="tps-sektion" aria-label="Qualifikationen">
            <h3 className="tps-sektion-titel">Qualifikationen ({quals.length})</h3>
            {quals.length === 0 ? (
              <p className="tk-hinweis">Keine Qualifikationen hinterlegt.</p>
            ) : (
              <div className="tps-chips">
                {quals.map((q) => (
                  <Pill key={q.id} tone={q.ton} size="sm" title={`${q.name}: ${q.hinweis}`}>
                    {q.kurz} · {q.hinweis}
                  </Pill>
                ))}
              </div>
            )}
          </section>

          {/* 6. Fristen */}
          <section className="tps-sektion" aria-label="Fristen">
            <h3 className="tps-sektion-titel">Fristen ({fristen.length})</h3>
            {fristen.length === 0 ? (
              <p className="tk-hinweis">Keine offenen Fristen oder ablaufenden Nachweise.</p>
            ) : (
              <dl className="tps-dl">
                {fristen.map((f) => (
                  <div key={f.id} className="tps-dl-zeile">
                    <dt>{f.titel}</dt>
                    <dd>
                      <Pill tone={f.ton} size="sm">{f.status} · {fDatum(f.datum)}</Pill>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {/* 7. Berechtigungen */}
          <section className="tps-sektion" aria-label="Berechtigungen">
            <h3 className="tps-sektion-titel">Berechtigungen</h3>
            <dl className="tps-dl">
              <div className="tps-dl-zeile">
                <dt>Rolle / Zugang</dt>
                <dd>{rollenName(m, p.rolle)}</dd>
              </div>
              <div className="tps-dl-zeile">
                <dt>Kontostatus</dt>
                <dd>{p.status === "gesperrt" ? "Gesperrt" : p.austritt ? "Beendet" : "Regulär"}</dd>
              </div>
            </dl>
            {rechteGruppen.length > 0 && (
              <div className="tps-chips">
                {rechteGruppen.map((g) => (
                  <Pill key={g.gruppe} size="sm">
                    {g.gruppe} ({g.anzahl}/{g.gesamt})
                  </Pill>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  };

  return (
    <section className="tk-ansicht" aria-label="Tablet Mitarbeiterverwaltung">
      <div className="tk-kopf">
        <div className="tk-kopf-text">
          <h2 className="tk-titel">Personal</h2>
          <p className="tk-unter">
            {gefiltert.length} von {gelistete.length} Mitarbeitenden angezeigt.
          </p>
        </div>
      </div>

      <div className="tps-split" data-ansicht={mobileAnsicht}>
        <CrystalKarte className="tps-master" aria-label="Mitarbeiterliste">
          <div className="tps-filter">
            <Inp
              type="search"
              value={sucheRoh}
              placeholder="Name, Funktion oder Nr. suchen"
              aria-label="Mitarbeitende suchen"
              onChange={(e) => setSucheRoh(e.target.value)}
            />
            <div className="tps-filter-reihe">
              <Sel
                aria-label="Team filtern"
                value={einheitId}
                onChange={(e) => setEinheitId(e.target.value)}
              >
                <option value="alle">Alle Teams</option>
                {einheiten.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </Sel>

              {zeigeStandorte && (
                <Sel
                  aria-label="Standort filtern"
                  value={standortId}
                  onChange={(e) => setStandortId(e.target.value)}
                >
                  <option value={ALLE_STANDORTE}>Alle Standorte</option>
                  {(m.standorte || []).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Sel>
              )}
            </div>

            <div className="seg-umbruch tps-status-seg">
              <Seg
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { id: "alle", label: "Alle" },
                  { id: "aktiv", label: "Aktiv" },
                  { id: "abwesend", label: "Abwesend" },
                  { id: "aus", label: "Ausgetreten" },
                ]}
              />
            </div>
          </div>

          <div
            ref={listeScrollRef}
            className="tps-liste-scroll"
            onScroll={merkeScroll}
          >
            {sichtbare.length === 0 ? (
              <p className="tk-leer">Keine Treffer.</p>
            ) : (
              <table className="tps-tabelle" aria-label="Personen">
                <thead className="nurLeser">
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col" className="tps-details-spalte">Vorschau</th>
                  </tr>
                </thead>
                <tbody>
                  {sichtbare.map((p) => {
                    const istAktiv = aktivPerson && String(aktivPerson.id) === String(p.id);
                    const kuenftig = !eintrittFehlt(p) && Boolean(kuenftigerBeginn(p, d0)) && !p.austritt && p.status !== "gesperrt";
                    const eh = einheitMap.get(String(einheitAm(p, kuenftig ? kuenftigerBeginn(p, d0) : d0)));
                    const rolleVoll = rollenName(m, p.rolle);
                    const funktionText = typeof p.funktion === "string" ? p.funktion.trim() : "";
                    const austrittText = p.austritt
                      ? (p.austritt < d0 ? "ausgetreten" : `Austritt ${fDatum(p.austritt)}`)
                      : "";
                    const zeilenUntertitel = [
                      funktionText || (!eh || p.austritt ? rolleVoll : ""),
                      eh ? eh.name : "",
                      austrittText,
                    ].filter(Boolean).join(" · ");
                    return (
                      <tr
                        key={p.id}
                        className={`row tps-row${istAktiv ? " tps-person--aktiv" : ""}${p.austritt ? " tps-person--aus" : ""}`}
                      >
                        <td
                          {...klickbar(() => oeffneZeile(p.id))}
                          className="tps-person"
                          onFocus={() => setAuswahlId(p.id)}
                          onMouseEnter={() => setAuswahlId(p.id)}
                        >
                          <span className="tps-person-inhalt">
                            <span className="tps-avatar" data-ton={avatarTonIndex(p)} aria-hidden="true">
                              {avatarInitialen(p)}
                            </span>
                            <span className="tps-person-text">
                              <b>{p.nachname}, {p.vorname}</b>
                              <small title={zeilenUntertitel}>{zeilenUntertitel}</small>
                            </span>
                            {p.austritt ? (
                              <Pill tone="danger" size="sm">Aus</Pill>
                            ) : (
                              <span className="tps-rolle" title={rolleVoll}>
                                <Pill size="sm">
                                  <span className="tps-rolle-text">{rolleVoll}</span>
                                </Pill>
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="tps-details-spalte">
                          <button
                            type="button"
                            className="btn btn-quiet btn-sm tps-details-knopf"
                            aria-label={`Vorschau ${p.vorname} ${p.nachname}`}
                            onClick={() => zeigeDetailMobil(p.id)}
                          >
                            Vorschau
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {gefiltert.length > sichtbare.length && (
            <div className="tps-liste-fuss" role="status" aria-live="polite">
              <span className="tk-hinweis">
                {sichtbare.length} von {gefiltert.length} Personen angezeigt
              </span>
              <Btn kind="quiet" size="sm" onClick={fenster.mehrZeigen}>
                Weitere anzeigen ({gefiltert.length - sichtbare.length} verbleibend)
              </Btn>
            </div>
          )}
        </CrystalKarte>

        <CrystalKarte className="tps-detail" aria-label="Mitarbeiterdetails">
          {renderDetail(aktivPerson)}
        </CrystalKarte>
      </div>
    </section>
  );
}
