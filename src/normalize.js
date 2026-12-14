/**
 * Normalizzazione dei payload del portale in strutture compatte e stabili.
 * Funzioni pure: nessuna I/O, cosi' si possono testare senza credenziali.
 * Le date escono sempre in ISO (YYYY-MM-DD); il portale le mescola.
 */

const ISO = /^\d{4}-\d{2}-\d{2}/;

/** Normalizza una data del portale in YYYY-MM-DD (accetta ISO, ISO+ora, DD/MM/YYYY). */
export function data(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (ISO.test(raw)) return raw.slice(0, 10);
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return raw;
}

/** Oggi in ISO nel fuso Europe/Rome. */
export function oggi() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
}

/**
 * Primo settembre dell'anno scolastico che contiene `isoDate` (default oggi):
 * da settembre a dicembre e' l'anno in corso, da gennaio ad agosto il precedente.
 * 2026-12-14 -> 2026-09-01, 2027-03-10 -> 2026-09-01, 2027-09-01 -> 2027-09-01.
 */
export function inizioAnnoScolastico(isoDate = oggi()) {
  const [anno, mese] = String(isoDate).split("-").map(Number);
  return `${mese >= 9 ? anno : anno - 1}-09-01`;
}

/** Data ISO spostata di `giorni`. */
export function sposta(isoDate, giorni) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + giorni);
  return d.toISOString().slice(0, 10);
}

const GIORNI = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];

/** Indice del giorno (0=domenica) di una data ISO. */
export function giornoSettimana(isoDate) {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay();
}

/** "lunedi" -> 1. Accetta anche "lun", "lunedì". */
export function nomeGiorno(indice) {
  return GIORNI[indice] ?? "";
}

export function indiceGiorno(nome) {
  const pulito = String(nome ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!pulito) return -1;
  return GIORNI.findIndex((g) => g.startsWith(pulito.slice(0, 3)));
}

const testo = (v) => {
  if (v == null) return null;
  if (typeof v === "string") return v.replace(/\s+/g, " ").trim() || null;
  return testo(v.descrizione ?? v.desDenominazione ?? null);
};

/** Anagrafica studente e scuola. */
export function profilo(p) {
  return {
    studente: p?.alunno?.nominativo ?? null,
    nome: p?.alunno?.nome ?? null,
    cognome: p?.alunno?.cognome ?? null,
    maggiorenne: Boolean(p?.alunno?.maggiorenne),
    email: p?.alunno?.desEmail || null,
    scuola: testo(p?.scheda?.scuola),
    sede: testo(p?.scheda?.sede),
    classe: testo(p?.scheda?.classe),
    corso: testo(p?.scheda?.corso),
    // pk tecnica della scheda: serve a pagamenti e allegati
    pkScheda: p?.scheda?.pk ?? null,
    anno: p?.annoCorrente?.anno ?? p?.anno?.anno ?? null,
    inizioAnno: data(p?.annoCorrente?.dataInizio),
    fineAnno: data(p?.annoCorrente?.dataFine),
    periodo: p?.anno?.anno && p.anno.anno !== p?.annoCorrente?.anno ? p.anno.anno : null,
  };
}

/** Anagrafica estesa (indirizzo, contatti, codice fiscale). */
export function dettagliProfilo(d) {
  const a = d?.alunno ?? {};
  const u = d?.utente ?? {};
  return {
    studente: [a.cognome, a.nome].filter(Boolean).join(" ") || null,
    codiceFiscale: a.desCf || null,
    nascita: data(a.datNascita) || null,
    sesso: a.sesso || null,
    email: a.desEmail || null,
    telefono: a.desTelefono || null,
    cellulare: a.desCellulare || null,
    indirizzo: [a.desVia, a.desCap, a.desCitta, a.desProv].filter(Boolean).join(", ") || null,
    tipoUtente: u.flgUtente || null,
  };
}

const compitiDi = (riga) =>
  (Array.isArray(riga?.compiti) ? riga.compiti : [])
    .map((c) => (typeof c === "string" ? c : c?.compito))
    .filter(Boolean)
    .map((t) => String(t).trim())
    .filter(Boolean);

/**
 * Registro: attivita' svolte e compiti assegnati.
 * Filtri: tipo (attivita|compiti|tutti), materia, testo, dataDa, dataA, limit.
 */
export function registro(righe, filtri = {}) {
  const { tipo = "tutti", materia, testo, dataDa, dataA, limit = 60 } = filtri;
  const materie = String(materia ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const parole = String(testo ?? "").toLowerCase().split(/\s+/).filter(Boolean);

  const oggiIso = oggi();
  let out = (righe ?? []).map((r) => {
    const compiti = compitiDi(r);
    return {
      data: data(r.datGiorno),
      // lezione gia' registrata ma con data futura: il docente l'ha inserita in anticipo
      futuro: data(r.datGiorno) > oggiIso,
      ora: r.ora ? Number(r.ora) : null,
      materia: r.materia ?? "",
      docente: r.docente ? String(r.docente).trim() : "",
      attivita: String(r.attivita ?? "").trim() || null,
      compiti: compiti.length ? compiti : null,
      firmato: String(r.isFirmato) === "True" || r.isFirmato === true,
    };
  });

  if (tipo === "attivita") out = out.filter((r) => r.attivita);
  else if (tipo === "compiti") out = out.filter((r) => r.compiti);
  else out = out.filter((r) => r.attivita || r.compiti);

  if (dataDa) out = out.filter((r) => r.data >= data(dataDa));
  if (dataA) out = out.filter((r) => r.data <= data(dataA));
  if (materie.length) {
    out = out.filter((r) => materie.every((m) => r.materia.toLowerCase().includes(m)));
  }
  if (parole.length) {
    out = out.filter((r) => {
      const testoRiga = `${r.attivita ?? ""} ${(r.compiti ?? []).join(" ")}`.toLowerCase();
      return parole.every((p) => testoRiga.includes(p));
    });
  }
  // prima quelle reali (dalla piu' recente), poi quelle registrate in anticipo (dalla piu' vicina):
  // cosi' "le ultime lezioni" restituisce sempre una lezione gia' avvenuta.
  out.sort((a, b) => {
    if (a.futuro !== b.futuro) return a.futuro ? 1 : -1;
    return a.futuro
      ? a.data.localeCompare(b.data)
      : b.data.localeCompare(a.data) || (b.ora ?? 0) - (a.ora ?? 0);
  });
  return { totale: out.length, voci: out.slice(0, Math.max(1, limit)) };
}

/** Promemoria di classe: verifiche, interrogazioni, consegne. */
export function promemoria(voci, filtri = {}) {
  const { dataDa, dataA, passati = false, limit = 50 } = filtri;
  const oggiIso = oggi();
  let out = (voci ?? []).map((p) => ({
    data: data(p.datGiorno),
    inizio: p.oraInizio && p.oraInizio !== "00:00" ? p.oraInizio : null,
    fine: p.oraFine && p.oraFine !== "00:00" ? p.oraFine : null,
    docente: p.docente ? String(p.docente).trim() : "",
    testo: String(p.desAnnotazioni ?? "").replace(/\s+\n/g, "\n").trim(),
    visibile: String(p.flgVisibileFamiglia) === "S",
  }));
  if (dataDa) out = out.filter((p) => p.data >= data(dataDa));
  if (dataA) out = out.filter((p) => p.data <= data(dataA));
  if (!passati && !dataDa && !dataA) out = out.filter((p) => p.data >= oggiIso);
  out.sort((a, b) => a.data.localeCompare(b.data));
  return { totale: out.length, voci: out.slice(0, Math.max(1, limit)) };
}

/** Mappa pk -> nome materia, ricavata da listaMaterie. */
export function mappeMaterie(dati) {
  const byPk = new Map();
  for (const m of dati?.listaMaterie ?? []) {
    byPk.set(m.pk, m.materia);
    byPk.set(m.abbreviazione, m.materia);
  }
  // nelle risposte reali voti[].materia e' un oggetto, non una stringa
  const fromVoti = new Map();
  for (const v of dati?.voti ?? []) {
    const nome = typeof v.desMateria === "string" ? v.desMateria : typeof v.materia === "string" ? v.materia : null;
    if (v.pkMateria && nome) fromVoti.set(v.pkMateria, nome);
  }
  return { byPk, fromVoti };
}

function nomeMateria(mappa, voto) {
  if (voto.pkMateria) {
    const n = mappa.fromVoti.get(voto.pkMateria) ?? mappa.byPk.get(voto.pkMateria);
    if (n && typeof n === "string") return n;
  }
  return typeof voto.materia === "string" ? voto.materia : (voto.desMateria ?? "");
}

/** Voti con media di periodo e per materia. */
export function voti(dati, filtri = {}) {
  const { materia, limit = 40, periodo } = filtri;
  const mappa = mappeMaterie(dati);
  const periodi = dati?.listaPeriodi ?? [];
  const periodoAttivo =
    periodi.find((p) => p.codPeriodo === periodo) ??
    periodi.find((p) => oggi() >= data(p.dataInizio) && oggi() <= data(p.dataFine)) ??
    null;

  let out = (dati?.voti ?? []).map((v) => ({
    data: data(v.datGiorno || v.datEvento),
    materia: nomeMateria(mappa, v),
    voto: v.descrizioneVoto || v.valore || null,
    valore: v.valore != null && v.valore !== "" ? Number(String(v.valore).replace(",", ".")) : null,
    tipo: v.codTipo || null,
    commento: v.desCommento ? String(v.desCommento).trim() : null,
    docente: v.docente ? String(v.docente).trim() : "",
  }));
  if (materia) {
    const wanted = String(materia).toLowerCase();
    out = out.filter((v) => v.materia.toLowerCase().includes(wanted));
  }
  out.sort((a, b) => b.data.localeCompare(a.data));

  const medieMaterie = [];
  const fonteMedie = periodoAttivo?.codPeriodo
    ? (dati?.mediaPerPeriodo?.[periodoAttivo.codPeriodo]?.listaMaterie ?? {})
    : (dati?.mediaMaterie ?? {});
  for (const [pk, m] of Object.entries(fonteMedie)) {
    if (!m || !m.numVoti) continue;
    medieMaterie.push({
      materia: mappa.byPk.get(pk) ?? pk.slice(-8),
      media: m.mediaMateria ?? null,
      scritto: m.mediaScritta || null,
      orale: m.mediaOrale || null,
      voti: m.numVoti ?? 0,
    });
  }
  medieMaterie.sort((a, b) => String(a.materia).localeCompare(String(b.materia)));

  return {
    periodo: periodoAttivo ? { codice: periodoAttivo.codPeriodo, descrizione: periodoAttivo.descrizione } : null,
    mediaGenerale: periodoAttivo?.codPeriodo
      ? (dati?.mediaPerPeriodo?.[periodoAttivo.codPeriodo]?.mediaGenerale ?? dati?.mediaGenerale ?? null)
      : (dati?.mediaGenerale ?? null),
    totale: out.length,
    voti: out.slice(0, Math.max(1, limit)),
    medieMaterie,
  };
}

/** Pagella: voti di scrutinio per periodo. */
export function scrutinio(json) {
  const periodi = [];
  for (const blocco of json?.data?.votiScrutinio ?? []) {
    for (const p of blocco.periodi ?? []) {
      const materie = (p.materie ?? []).map((m) => ({
        materia: m.materia ?? m.desMateria ?? null,
        scritto: m.scritto ?? null,
        orale: m.orale ?? null,
        pratico: m.pratico ?? null,
        altro: m.altro ?? null,
        assenze: m.assenze ?? null,
        giudizio: m.giudizio ?? null,
      }));
      periodi.push({
        periodo: p.desDescrizione ?? null,
        scrutinioFinale: Boolean(p.scrutinioFinale),
        pubblicato: materie.length > 0,
        materie,
      });
    }
  }
  return { periodi };
}

const TIPI_EVENTO = {
  A: "assenza",
  R: "ritardo",
  U: "uscita",
  I: "ingresso",
  N: "nota",
};

/** Assenze, ritardi, uscite con stato delle giustificazioni. */
export function assenze(dati, filtri = {}) {
  const { dataDa, dataA, limit = 100 } = filtri;
  let eventi = (dati?.appello ?? []).map((a) => ({
    data: data(a.data || a.datEvento),
    tipo: TIPI_EVENTO[a.codEvento] ?? (a.nota ? String(a.nota).toLowerCase() : "evento"),
    giustificata: String(a.giustificata).toUpperCase() === "S",
    daGiustificare: String(a.daGiustificare) === "True",
    commento: a.commentoGiustificazione ? String(a.commentoGiustificazione).trim() : null,
    dataGiustificazione: a.dataGiustificazione ? data(a.dataGiustificazione) : null,
    docente: a.docente ? String(a.docente).trim() : "",
  }));
  if (dataDa) eventi = eventi.filter((e) => e.data >= data(dataDa));
  if (dataA) eventi = eventi.filter((e) => e.data <= data(dataA));
  eventi.sort((a, b) => b.data.localeCompare(a.data));
  const conta = (tipo) => eventi.filter((e) => e.tipo === tipo).length;
  return {
    riepilogo: {
      assenze: conta("assenza"),
      ritardi: conta("ritardo"),
      uscite: conta("uscita"),
      daGiustificare: eventi.filter((e) => e.daGiustificare && !e.giustificata).length,
    },
    totale: eventi.length,
    eventi: eventi.slice(0, Math.max(1, limit)),
  };
}

const TIPI_NOTA = { G: "generica", D: "disciplinare" };

/** Note disciplinari e generiche. */
export function note(dati, filtri = {}) {
  const { dataDa, dataA, categoria, limit = 50 } = filtri;
  let out = (dati?.noteDisciplinari ?? [])
    .filter((n) => String(n.isAnnullata ?? n.flgAnnullata ?? "false") !== "true" && String(n.flgAnnullata) !== "S")
    .map((n) => ({
      data: data(n.datNota || n.datEvento),
      ora: n.oraNota && n.oraNota !== "00:00" ? n.oraNota : null,
      categoria: TIPI_NOTA[n.flgTipo] ?? String(n.flgTipo ?? "").toLowerCase(),
      testo: String(n.desDescrizione ?? "").trim(),
      docente: n.docente ? String(n.docente).trim() : "",
    }));
  if (dataDa) out = out.filter((n) => n.data >= data(dataDa));
  if (dataA) out = out.filter((n) => n.data <= data(dataA));
  if (categoria) {
    const c = String(categoria).toLowerCase();
    out = out.filter((n) => n.categoria.includes(c));
  }
  out.sort((a, b) => b.data.localeCompare(a.data));
  return { totale: out.length, note: out.slice(0, Math.max(1, limit)) };
}

/** Circolari della bacheca, con allegati scaricabili. */
export function bacheca(voci, filtri = {}) {
  const { cerca, mese, limit = 15, viste = true } = filtri;
  const parole = String(cerca ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  let out = (voci ?? []).map((b) => ({
    data: data(b.data || b.datEvento),
    scadenza: b.dataScadenza ? data(b.dataScadenza) : null,
    autore: b.autore ?? null,
    categoria: b.categoria ?? null,
    oggetto: String(b.messaggio ?? "").replace(/\s+/g, " ").trim(),
    daVisionare: String(b.isPresaVisione) !== "true" && b.isPresaVisione !== true,
    allegati: (b.listaAllegati ?? [])
      .map((a) => ({
        nome: a.nomeFile ?? a.descrizioneFile ?? null,
        pk: a.pk ?? null,
      }))
      .filter((a) => a.pk),
    pk: b.pk,
  }));
  if (cerca) {
    out = out.filter((b) => {
      const testo = `${b.oggetto} ${b.categoria ?? ""} ${b.autore ?? ""}`.toLowerCase();
      return parole.every((p) => testo.includes(p));
    });
  }
  if (mese) {
    const mm = String(mese).match(/^(\d{1,2})\/(\d{4})$/);
    if (mm) {
      const prefisso = `${mm[2]}-${mm[1].padStart(2, "0")}`;
      out = out.filter((b) => b.data.startsWith(prefisso));
    }
  }
  out.sort((a, b) => b.data.localeCompare(a.data));
  const risultato = { totale: out.length, circolari: out.slice(0, Math.max(1, limit)) };
  if (!viste) risultato.nonVisionate = out.filter((b) => b.daVisionare).length;
  return risultato;
}

/** Orario di un giorno: {ora -> [slot]}. */
export function orario(giorno, dati) {
  const perOra = dati?.dati ?? {};
  const lezioni = [];
  const libere = [];
  for (const [numOra, slotList] of Object.entries(perOra)) {
    const ora = Number(numOra);
    const conMateria = (slotList ?? []).filter((s) => s.materia && String(s.materia).trim());
    if (!conMateria.length) {
      libere.push(ora);
      continue;
    }
    for (const s of conMateria) {
      lezioni.push({
        ora,
        materia: String(s.materia).trim(),
        docente: s.docente ? String(s.docente).trim() : null,
        sostegno: Boolean(s.desDenominazione && !s.materia),
      });
    }
  }
  lezioni.sort((a, b) => a.ora - b.ora);
  libere.sort((a, b) => a - b);
  return { giorno, ore: lezioni, oreLibere: libere };
}

/** Docenti della classe. */
export function docenti(dati) {
  return {
    docenti: (dati?.listaDocentiClasse ?? []).map((d) => ({
      docente: String(d.docente ?? "").trim(),
      materie: (d.materie ?? []).map((m) => String(m).trim()),
      email: d.desEmail || null,
    })),
  };
}

/** Disponibilita' e prenotazioni per i colloqui. */
export function ricevimento(payload, filtri = {}) {
  const { dataDa = oggi(), dataA = sposta(oggi(), 45), limit = 20 } = filtri;
  const disponibilita = [];
  for (const [giorno, slotList] of Object.entries(payload?.disponibilita ?? {})) {
    if (giorno < dataDa || giorno > dataA) continue;
    for (const s of slotList ?? []) {
      if (String(s.flgAttivo).toUpperCase() !== "S") continue;
      const doc = s.docente ?? {};
      disponibilita.push({
        data: giorno,
        inizio: s.oraInizio ?? null,
        fine: s.oraFine ?? null,
        docente: [doc.desCognome, doc.desNome].filter(Boolean).join(" ").trim() || null,
        materia: s.materia ?? null,
        posti: s.numMax ?? null,
        prenotati: s.numPrenotati ?? null,
      });
    }
  }
  disponibilita.sort((a, b) => a.data.localeCompare(b.data) || String(a.inizio).localeCompare(String(b.inizio)));
  const prenotazioni = (payload?.prenotazioni ?? []).map((p) => ({
    data: data(p.datDisponibilita ?? p.datPrenotazione),
    inizio: p.oraInizio ?? null,
    docente: [p.docente?.desCognome, p.docente?.desNome].filter(Boolean).join(" ").trim() || null,
    stato: p.stato ?? null,
  }));
  return {
    totaleDisponibilita: disponibilita.length,
    disponibilita: disponibilita.slice(0, Math.max(1, limit)),
    prenotazioni,
  };
}

/** Tasse e contributi con stato del pagamento. */
export function pagamenti(json) {
  const voci = (json?.data ?? []).map((t) => ({
    descrizione: t.descrizione ?? null,
    importo: t.importoTassa ?? null,
    pagato: t.importoPagato && t.importoPagato !== "null" ? t.importoPagato : null,
    scadenza: t.scadenza ? data(t.scadenza) : null,
    rata: t.rata || null,
    stato: t.stato ?? t.status ?? null,
    iuv: t.iuv || null,
  }));
  return {
    pagamentoOnline: Boolean(json?.isPagOnlineAttivo),
    daIncassare: voci.filter((v) => !v.pagato),
    totale: voci.length,
    voci,
  };
}

/** Iniziative e uscite (attivita' collegiali). */
export function iniziative(json) {
  const voci = [];
  for (const gruppo of json?.data ?? []) {
    for (const a of gruppo.attivitaCollegiali ?? []) {
      voci.push({
        data: data(a.datEvento ?? a.datGiorno ?? a.data),
        titolo: a.desAttivita ?? a.desAttivitaCollegiale ?? a.messaggio ?? null,
        tipo: a.desTipo ?? null,
        adesione: a.desAdesione ?? a.flgAdesione ?? null,
        scadenza: a.datScadenza ? data(a.datScadenza) : null,
        importo: a.importo ?? null,
      });
    }
  }
  return { totale: voci.length, iniziative: voci };
}

/** Mensa: eventualmente vuota. */
export function mensa(json) {
  if (json?.success === false) return { attiva: false, messaggio: json.message ?? null, giorni: [] };
  const giorni = [];
  for (const [giorno, pasti] of Object.entries(json?.data?.giorni ?? json?.data ?? {})) {
    if (!Array.isArray(pasti)) continue;
    giorni.push({ giorno, pasti: pasti.map((p) => p.desPiatto ?? p.descrizione ?? String(p)) });
  }
  return { attiva: giorni.length > 0, giorni };
}

/** Corsi di recupero. */
export function corsiRecupero(json) {
  const corsi = (json?.data?.corsiRecupero ?? []).map((c) => ({
    materia: c.materia ?? c.desMateria ?? null,
    periodo: c.desPeriodo ?? c.periodo ?? null,
    docente: c.docente ?? null,
    inizio: c.datInizio ? data(c.datInizio) : null,
    fine: c.datFine ? data(c.datFine) : null,
    orario: c.orario ?? null,
  }));
  return { totale: corsi.length, corsi };
}

/** Curriculum dello studente (GET /famiglia/curriculum-alunno): anni, esito, credito. */
export function curriculum(json) {
  const voci = (json?.data?.curriculum ?? []).map((c) => ({
    anno: c.anno ?? null,
    classe: typeof c.classe === "string" ? c.classe.replace(/\s+/g, " ").trim() : null,
    esito: c.esito ?? null,
    credito: c.credito ?? null,
    media: c.media ?? null,
    ordineScuola: c.ordineScuola ?? null,
    interruzione: Boolean(c.isInterruzioneFR),
  }));
  return { totale: voci.length, anni: voci };
}

/** Giudizi / riquadri (POST /famiglia/riquadri): quadro e giudizio sintetico. */
export function giudizi(json) {
  const voci = (json?.data ?? []).map((g) => ({
    quadro: String(g.quadro ?? g.desQuadro ?? "").replace(/\s+/g, " ").trim() || null,
    giudizio: String(g.giudizio ?? g.desGiudizio ?? "").replace(/\s+/g, " ").trim() || null,
  }));
  return { totale: voci.length, giudizi: voci };
}

/** Comunicazioni MIM (GET /famiglia-mim/modulo-comunicazioni). */
export function comunicazioniMim(json) {
  const modulo = json?.data?.moduloComunicazioni ?? {};
  const voci = (modulo.comunicazioni ?? []).map((c) => ({
    data: data(c.data ?? c.datComunicazione),
    oggetto: String(c.oggetto ?? c.desOggetto ?? c.titolo ?? "").replace(/\s+/g, " ").trim() || null,
    testo: c.testo ?? c.desTesto ?? null,
    allegati: (c.allegati ?? []).length,
  }));
  return { totale: voci.length, comunicazioni: voci };
}

/**
 * Bacheca dell'alunno (POST /famiglia/storicobachecaalunno): stesso formato e stessi
 * filtri delle circolari (cerca, mese, limit, viste).
 */
export function bachecaAlunno(json, filtri = {}) {
  return bacheca(json?.data?.bachecaAlunno ?? [], filtri);
}

/** File condivisi dalla scuola (dati.fileCondivisi della dashboard). */
export function condivisione(dati) {
  const blocco = dati?.fileCondivisi ?? {};
  const mappa = (voci) =>
    (voci ?? []).map((f) => ({
      nome: f.nomeFile ?? f.desNomeFile ?? f.descrizione ?? null,
      categoria: f.categoria ?? f.desCategoria ?? null,
      data: data(f.data ?? f.datEvento),
      mittente: f.mittente ?? f.autore ?? null,
      pk: f.pk ?? null,
      pkAllegato: f.pkAllegato ?? null,
    }));
  const file = mappa(blocco.listaFile);
  return {
    totale: file.length,
    file,
    scollegati: mappa(blocco.fileAlunniScollegati).length,
  };
}

/** Preautorizzazioni (uscite autonome): restituisce il messaggio del portale se non attive. */
export function preautorizzazioni(json) {
  const voci = (json?.data ?? []).map((p) => ({
    data: data(p.data ?? p.datEvento),
    ora: p.ora ?? null,
    motivo: p.motivo ?? p.desMotivo ?? null,
    accompagnatore: p.accompagnatore ?? null,
    stato: p.stato ?? p.desStato ?? null,
  }));
  return {
    attive: json?.success !== false,
    messaggio: json?.msg || null,
    totale: voci.length,
    preautorizzazioni: voci,
  };
}

/**
 * Novità (POST /dashboard/what): lo stato che il portale usa per il pallino di
 * aggiornamento. Non prende una data e non calcola differenze: `isModificato`
 * risulta true anche senza novità reali, il segnale buono è `mostraPallino`.
 */
export function novita(json) {
  const d = json?.data?.dati?.[0] ?? {};
  return {
    novitaDaVedere: Boolean(d.mostraPallino),
    schedaCambiata: Boolean(d.differenzaSchede),
    profiloStorico: Boolean(d.profiloStorico),
    serveNuovoLogin: Boolean(d.forceLogin),
    modificato: Boolean(d.isModificato),
    studente: d.alunno?.nominativo ?? null,
  };
}
