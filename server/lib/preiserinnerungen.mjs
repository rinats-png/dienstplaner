/* Gleicher Zustelltakt und dieselben Transportwege wie für Betriebsmeldungen.
   Eine persistierte Übernahme ist vor dem ersten Netzaufruf verpflichtend.
   Unklarer Ausgang wird nie durch einen zweiten Versand aufgelöst. */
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
    a.versand[merkmal] = { am: new Date().toISOString(), status: "ungeklärt" };
    await store.setJSON(key, ctx.daten);
    return sende;
  });
  if (!sendung) return;
  const ergebnis = await sendung();
  await unterRaumsperre(raum, async () => {
    const daten = await store.get(key, { type: "json" });
    const vermerk = daten?.angebote.find(e => e.id === id)?.versand[merkmal];
    if (vermerk?.status !== "ungeklärt") return;
    vermerk.status = ergebnis?.ok && !ergebnis.trocken ? "Transport angenommen" : "persönlich prüfen";
    await store.setJSON(key, daten);
  });
}

export async function preisErinnerungen(store, { bis, abbruch }) {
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
