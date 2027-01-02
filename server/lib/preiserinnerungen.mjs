/* Gleicher Zustelltakt und dieselben Transportwege wie für Betriebsmeldungen.
   Eine persistierte Übernahme ist vor dem ersten Netzaufruf verpflichtend.
   Unklarer Ausgang wird nie durch einen zweiten Versand aufgelöst. */
import { einmalZustellen, zustellreferenzBereit } from "./op09-zustellreferenz.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import { vertragsdatenAn } from "./schalter.mjs";
import { freigegebeneUnterlagen } from "./vertragsannahme.mjs";
import { vertraegeAuflisten } from "./vertragsstatus-ablage.mjs";
import { UNTERAUFTRAG_ANGABEN, UNTERAUFTRAG_ANKUENDIGUNGEN, unterauftragAnkuendigungen } from "./vertragsankuendigung.mjs";
import { unterRaumsperre } from "./bestand.mjs";
import { raumBedienbar } from "./loeschbuch.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { historieLesen } from "./alarm-historie.mjs";
import { alarmMailAdresse, kundenAdressenAusStore } from "./alarm-kanaele.mjs";
import { internerAlarmEmpfaengerPruefen } from "./betriebs-richtlinien.mjs";
import { sendeMail } from "./post.mjs";
import { sendePush } from "./webpush.mjs";
import { PRAEFIX, preisAktiv, preisKontext, kontaktAdresse, fingerabdruck } from "./preiswiedervorlage.mjs";

function faellig(a, heute) {
  if (!a || !["offen", "abgelehnt"].includes(a.status)) return [];
  const auftraege = [];
  if (a.status === "offen" && heute < a.wirksamAm) {
    const tag = [a.erstellt, ...a.termine.kunde.map(t => t.datum)].filter(d => d <= heute).at(-1);
    if (tag) auftraege.push({ tag, kanal: "Kunde" });
  }
  const tag = a.termine.betreiber.filter(t => t.datum <= heute).at(-1)?.datum;
  if (tag) for (const kanal of ["Betreiber", "Android"]) auftraege.push({ tag, kanal });
  return auftraege.filter(o => !a.versand[o.kanal + "-" + o.tag]);
}

async function vorbereiten(store, ctx, a, kanal) {
  if (kanal === "Kunde") {
    if (!ctx.angenommen || ctx.stand !== a.stand) return null;
    const an = await kontaktAdresse(store, ctx, a.empfaenger);
    if (fingerabdruck(an) !== a.adressBindung) return null;
    return () => sendeMail(an, "CENTRIC · Persönliches Preisangebot",
      "In CENTRIC liegt unter Einstellungen ein Preisangebot für den " + a.wirksamAm +
      " vor. Bitte prüfen Sie es dort. Ohne Zustimmung bleibt der bisherige Preis bestehen. " +
      "Eine Sonderkündigung ist bis einschließlich " + a.sonderkuendigungBis + " möglich.");
  }
  const stand = await historieLesen(store);
  const text = "Preisangebot persönlich klären. Bitte unter Tarife die Wiedervorlagen öffnen.";
  if (kanal === "Betreiber") {
    const an = alarmMailAdresse(stand.mail);
    if (an && internerAlarmEmpfaengerPruefen({ kanal: "email", empfaenger: an,
      kundenAdressen: await kundenAdressenAusStore(store), allowlistPflicht: true }).ok)
      return () => sendeMail(an, "CENTRIC · Wiedervorlage", text);
  } else {
    const geraete = new Map();
    for (const g of stand.push ?? []) {
      if (internerAlarmEmpfaengerPruefen({ kanal: "android_push", endpoint: g?.endpoint }).ok)
        geraete.set(g.endpoint, g);
    }
    if (geraete.size) return async () => {
      const resultate = await Promise.allSettled([...geraete.values()].map(g => sendePush(g, "CENTRIC Betrieb", text, "/")));
      return { ok: resultate.every(r => r.status === "fulfilled" && r.value.ok && !r.value.trocken) };
    };
  }
  return null;
}

async function zustellen(store, key, id, auftrag) {
  const [, , raum, mandantId] = key.split(":");
  if (!(await raumBedienbar(store, raum))) return;
  const merkmal = auftrag.kanal + "-" + auftrag.tag;
  const sendung = await unterRaumsperre(raum, async () => {
    const ctx = await preisKontext(store, raum, mandantId);
    const a = ctx.aktuell;
    if (ctx.key !== key || a?.id !== id || !preisAktiv()
      || !faellig(a, ctx.heute).some(o => o.tag === auftrag.tag && o.kanal === auftrag.kanal)) return;
    const sende = await vorbereiten(store, ctx, a, auftrag.kanal);
    if (!sende) return;
    await zustellreferenzBereit();
    a.versand[merkmal] = { am: new Date().toISOString(), status: "ungeklärt" };
    await store.setJSON(key, ctx.daten);
    return sende;
  });
  if (!sendung) return;
  const ergebnis = await einmalZustellen(["preis", key, id, merkmal], sendung);
  await unterRaumsperre(raum, async () => {
    const daten = await store.get(key, { type: "json" });
    const vermerk = daten?.angebote.find(e => e.id === id)?.versand[merkmal];
    if (vermerk?.status !== "ungeklärt") return;
    vermerk.status = ergebnis?.ok && !ergebnis.trocken ? "Transport angenommen" : "persönlich prüfen";
    await store.setJSON(key, daten);
  });
}

export async function preisErinnerungen(store, { bis, abbruch }) {
  if (UNTERAUFTRAG_ANKUENDIGUNGEN.length && !abbruch() && Date.now() < bis) {
    try { await unterauftraegeErinnern(store, bis, abbruch); }
    catch { console.warn("Unterauftragsankündigung: rechtlichen Stand und Zuordnung prüfen."); }
  }
  if (!preisAktiv() || abbruch() || Date.now() >= bis) return;
  const { blobs } = await store.list({ prefix: PRAEFIX });
  for (const { key } of blobs) {
    if (abbruch() || Date.now() >= bis) return;
    try {
      const a = (await store.get(key, { type: "json" }))?.angebote.at(-1);
      for (const o of faellig(a, betriebstag())) {
        if (abbruch() || Date.now() >= bis) return;
        try { await zustellen(store, key, a.id, o); }
        catch { console.warn("Preiswiedervorlage: Zustellung persönlich prüfen."); }
      }
    } catch { console.warn("Preiswiedervorlage: Eintrag nicht lesbar."); }
  }
}

/* AVV § 6. Keine Sammelfreigabe. Die genehmigte Fassung bindet Inhalt,
   Einsatztermin und explizite Empfänger, ohne Adressen im Quelltext. */
function freigegebeneStufe(e, heute) {
  const f = e.rechtsfreigabe;
  if (e.versand !== true || f?.genehmigungsart !== "allgemein-schriftlich"
    || !/^[a-zA-Z0-9._-]{1,100}$/.test(e.kennung ?? "") || typeof f.nachweis !== "string" || !f.nachweis.trim()
    || !/^\d{4}-\d{2}-\d{2}$/.test(f.am) || !Number.isFinite(Date.parse(f.am))
    || new Date(f.am).toISOString().slice(0, 10) !== f.am || f.am > e.angekuendigtAm
    || !Array.isArray(e.ziele) || !e.ziele.length || !e.ziele.every(z => /^[a-f0-9]{64}:[a-f0-9]{64}$/.test(z))) return null;
  const [a] = unterauftragAnkuendigungen([e], heute);
  if (!a.vollstaendig || heute >= a.geplantAm) return null;
  const hash = fingerabdruck([a.kennung, a.angekuendigtAm, a.geplantAm, ...UNTERAUFTRAG_ANGABEN.map(k => a[k]), e.ziele]);
  if (f.inhalt !== hash) return null;
  // Eine versäumte Ankündigung nie als fristgerecht nachtragen.
  if (heute === a.angekuendigtAm) return "erst";
  return a.stufen.find(t => t.datum === heute && t.tageVorher !== 28)?.tageVorher ?? null;
}

async function unterauftraegeErinnern(store, bis, abbruch) {
  if (qaModusAktiv() || !vertragsdatenAn() || !freigegebeneUnterlagen()) return;
  const heute = betriebstag();
  const liste = UNTERAUFTRAG_ANKUENDIGUNGEN.filter(e => freigegebeneStufe(e, heute));
  if (!liste.length) return;
  const { vertraege, unlesbar } = await vertraegeAuflisten(store, { mitAnker: true });
  if (unlesbar) console.warn("Unterauftragsankündigung: nicht lesbare Verträge persönlich prüfen.");
  for (const e of liste) {
    for (const { raum, mandantId, status } of vertraege) {
      if (abbruch() || Date.now() >= bis || betriebstag() !== heute) return;
      const betrieb = fingerabdruck([raum, mandantId]) + ":";
      if (status !== "aktiv" || !e.ziele.some(z => z.startsWith(betrieb)) || !(await raumBedienbar(store, raum))) continue;
      try {
        const sendung = await unterRaumsperre(raum, async () => {
          const ctx = await preisKontext(store, raum, mandantId);
          if (!ctx.angenommen || !ctx.vertragsId || ctx.heute !== heute) return;
          const personen = ctx.m.personen.filter(p => p.rolle === "leitung" &&
            e.ziele.includes(betrieb + fingerabdruck([raum, mandantId, ctx.vertragsId, String(p.id)])));
          if (personen.length !== 1) return;
          const id = String(personen[0].id);
          const an = await kontaktAdresse(store, ctx, id);
          const stufe = freigegebeneStufe(e, heute);
          if (!stufe) return;
          const schluessel = "avv-" + e.kennung;
          const daten = ctx.daten;
          daten.unterauftraege ??= {};
          const verlauf = daten.unterauftraege[schluessel] ??= {};
          if (verlauf[stufe]) return;
          if (stufe !== "erst" && (verlauf.erst?.status !== "Transport angenommen"
            || verlauf.erst.inhalt !== e.rechtsfreigabe.inhalt || verlauf.erst.kontakt !== fingerabdruck([id, an]))) return;
          await zustellreferenzBereit();
          verlauf[stufe] = { am: new Date().toISOString(), status: "ungeklärt", inhalt: e.rechtsfreigabe.inhalt,
            nachweis: e.rechtsfreigabe.nachweis, kontakt: fingerabdruck([id, an]) };
          await store.setJSON(ctx.key, daten);
          return { an, key: ctx.key, schluessel, stufe };
        });
        if (!sendung) continue;
        const text = ["Unternehmen: " + e.dienstleister, "Aufgabe: " + e.zweck, "Datenarten: " + e.verarbeitung,
          "Verarbeitungsländer: " + e.speicherregion, "Übermittlungsgrundlage: " + e.datenschutzgrundlage,
          "Geplanter Beginn: " + e.geplantAm, "Widerspruchsweg: " + e.einspruch].join("\n");
        const r = await einmalZustellen(["avv", sendung.key, sendung.schluessel, sendung.stufe],
          () => sendeMail(sendung.an, sendung.stufe === "erst"
            ? "CENTRIC · Ankündigung eines Unterauftragsverarbeiters" : "CENTRIC · Erinnerung zum Unterauftrag", text));
        await unterRaumsperre(raum, async () => {
          const daten = await store.get(sendung.key, { type: "json" });
          const beleg = daten?.unterauftraege?.[sendung.schluessel]?.[sendung.stufe];
          if (beleg?.status !== "ungeklärt" || beleg.inhalt !== e.rechtsfreigabe.inhalt) return;
          beleg.status = r?.ok && !r.trocken ? "Transport angenommen" : "persönlich prüfen";
          await store.setJSON(sendung.key, daten);
        });
      } catch { console.warn("Unterauftragsankündigung: Vorgang persönlich prüfen."); }
    }
  }
}
