import test from "node:test";
import assert from "node:assert/strict";
import * as n from "../src/normalize.js";

test("data: normalizza ISO, ISO con ora e GG/MM/AAAA", () => {
  assert.equal(n.data("2026-12-11"), "2026-12-11");
  assert.equal(n.data("2026-12-11 23:59:59"), "2026-12-11");
  assert.equal(n.data("5/10/2026"), "2026-10-05");
  assert.equal(n.data(""), "");
});

test("indiceGiorno: accenti, abbreviazioni e spazzatura", () => {
  assert.equal(n.indiceGiorno("lunedì"), 1);
  assert.equal(n.indiceGiorno("ven"), 5);
  assert.equal(n.indiceGiorno("domenica"), 0);
  assert.equal(n.indiceGiorno("boh"), -1);
});

test("sposta: avanti e indietro sul cambio di mese", () => {
  assert.equal(n.sposta("2026-12-31", 1), "2027-01-01");
  assert.equal(n.sposta("2026-03-01", -1), "2026-02-28");
});

test("registro: compiti come lista di oggetti o stringhe, filtri e ordinamento", () => {
  const righe = [
    { datGiorno: "2026-12-10", materia: "MATEMATICA", docente: "Prof. Rossi ", ora: "4",
      attivita: "Espressioni con le frazioni", compiti: [{ compito: "Esercizi p. 42" }], isFirmato: "True" },
    { datGiorno: "2026-12-11", materia: "LINGUA INGLESE", attivita: "", compiti: ["Leggere p. 24"] },
    { datGiorno: "2026-12-09", materia: "STORIA", attivita: "La rivoluzione industriale", compiti: [] },
    { datGiorno: "2026-12-08", materia: "MATEMATICA", attivita: "", compiti: [] },
  ];
  const tutti = n.registro(righe, {});
  assert.equal(tutti.totale, 3, "le righe senza attività né compiti non contano");
  assert.equal(tutti.voci[0].data, "2026-12-11", "ordina dalla più recente");
  assert.equal(tutti.voci.every((v) => v.futuro === false || v.futuro === true), true);
  const conFuturo = n.registro(
    [{ ...righe[0], datGiorno: n.sposta(n.oggi(), 5), attivita: "Lezione programmata" }, { ...righe[0] }],
    {},
  );
  assert.equal(conFuturo.voci[0].futuro, false, "le voci future vanno in coda, non in testa");
  assert.equal(conFuturo.voci.at(-1).futuro, true);

  const compiti = n.registro(righe, { tipo: "compiti" });
  assert.equal(compiti.totale, 2);
  assert.deepEqual(compiti.voci.map((v) => v.compiti[0]), ["Leggere p. 24", "Esercizi p. 42"]);

  const mat = n.registro(righe, { materia: "matematica" });
  assert.equal(mat.totale, 1);
  assert.equal(mat.voci[0].docente, "Prof. Rossi", "trim del docente");

  const testo = n.registro(righe, { testo: "frazioni esercizi" });
  assert.equal(testo.totale, 1, "tutte le parole devono comparire nella stessa riga");

  const range = n.registro(righe, { dataDa: "2026-12-10", dataA: "2026-12-10" });
  assert.equal(range.totale, 1);
});

test("promemoria: default futuri, passati su richiesta", () => {
  const oggi = n.oggi();
  const voci = [
    { datGiorno: n.sposta(oggi, -3), desAnnotazioni: "Verifica vecchia", docente: "X" },
    { datGiorno: n.sposta(oggi, 2), desAnnotazioni: "Verifica di inglese", docente: "Prof.ssa Bianchi " },
  ];
  const futuri = n.promemoria(voci, {});
  assert.equal(futuri.totale, 1);
  assert.equal(futuri.voci[0].docente, "Prof.ssa Bianchi");
  assert.equal(n.promemoria(voci, { passati: true }).totale, 2);
});

test("voti: materia risolta da pkMateria e medie per materia", () => {
  const dati = {
    listaMaterie: [{ pk: "PK-MAT", materia: "MATEMATICA", abbreviazione: "MAT" }],
    listaPeriodi: [{ codPeriodo: "1T", descrizione: "PRIMO TRIMESTRE", dataInizio: "2026-09-14", dataFine: "2027-01-31" }],
    mediaGenerale: 7.5,
    mediaPerPeriodo: { "1T": { mediaGenerale: 7.5, listaMaterie: { "PK-MAT": { numVoti: 2, mediaMateria: 7.5, mediaScritta: 7, mediaOrale: 8 } } } },
    voti: [
      { datGiorno: "2026-10-15", pkMateria: "PK-MAT", materia: { pk: "PK-MAT" }, valore: "6.75", descrizioneVoto: "sei al sette", codTipo: "V", docente: "Prof. Rossi " },
    ],
  };
  const out = n.voti(dati, {});
  assert.equal(out.voti[0].materia, "MATEMATICA", "la materia arrivava come oggetto");
  assert.equal(out.voti[0].valore, 6.75);
  assert.equal(out.voti[0].docente, "Prof. Rossi");
  assert.equal(out.mediaGenerale, 7.5);
  assert.deepEqual(out.medieMaterie[0], { materia: "MATEMATICA", media: 7.5, scritto: 7, orale: 8, voti: 2 });
});

test("assenze: riepilogo per tipo e flag giustificazione", () => {
  const out = n.assenze(
    {
      appello: [
        { data: "2026-10-29", codEvento: "A", nota: "Assenza", giustificata: "S", daGiustificare: "True" },
        { data: "2026-11-03", codEvento: "R", nota: "Ritardo", giustificata: "N", daGiustificare: "True" },
      ],
    },
    {},
  );
  assert.deepEqual(out.riepilogo, { assenze: 1, ritardi: 1, uscite: 0, daGiustificare: 1 });
});

test("bacheca: filtri su testo e mese, allegati con uid", () => {
  const voci = [
    { data: "2026-12-11", categoria: "COMUNICAZIONE ALLE FAMIGLIE", messaggio: "Attivazione nucleo bullismo", listaAllegati: [{ url: "https://s3", path: "SG/X/1", pk: "PK-ALLEGATO", nomeFile: "Circolare 188.pdf" }] },
    { data: "2026-02-03", categoria: "SCIOPERO", messaggio: "Sciopero del 12 febbraio", listaAllegati: [] },
  ];
  const sciopero = n.bacheca(voci, { cerca: "sciopero" });
  assert.equal(sciopero.totale, 1);
  const mese = n.bacheca(voci, { mese: "12/2026" });
  assert.equal(mese.totale, 1);
  assert.equal(mese.circolari[0].allegati[0].pk, "PK-ALLEGATO");
  assert.equal(mese.circolari[0].allegati[0].nome, "Circolare 188.pdf");
});

test("orario: slot senza materia finiscono in oreLibere", () => {
  const out = n.orario("2026-12-12", {
    dati: { "1": [{ materia: "MATEMATICA", docente: "Prof. Rossi", numOra: 1, mostra: true }], "2": [{ materia: "", docente: "", mostra: false }] },
  });
  assert.equal(out.ore.length, 1);
  assert.deepEqual(out.oreLibere, [2]);
});

test("mensa e corsi: risposte vuote non fanno esplodere il normalizzatore", () => {
  assert.deepEqual(n.mensa({ success: false, message: "Nessuna informazione" }), {
    attiva: false,
    messaggio: "Nessuna informazione",
    giorni: [],
  });
  assert.deepEqual(n.corsiRecupero({ data: { corsiRecupero: [], periodi: [] } }), { totale: 0, corsi: [] });
});

test("curriculum: anni con esito e credito", () => {
  const out = n.curriculum({
    data: { curriculum: [{ anno: 2026, classe: "1A  INDIRIZZO", esito: null, credito: 0, media: "0.00" }] },
  });
  assert.equal(out.totale, 1);
  assert.equal(out.anni[0].classe, "1A INDIRIZZO", "spazi multipli compattati");
});

test("giudizi: quadro e giudizio, anche vuoto", () => {
  assert.deepEqual(n.giudizi({ data: [] }), { totale: 0, giudizi: [] });
  const out = n.giudizi({ data: [{ quadro: "COMPETENZE", giudizio: "Buono" }] });
  assert.deepEqual(out.giudizi[0], { quadro: "COMPETENZE", giudizio: "Buono" });
});

test("comunicazioni MIM: struttura annidata, anche vuota", () => {
  assert.equal(n.comunicazioniMim({ data: { moduloComunicazioni: { comunicazioni: [] } } }).totale, 0);
  const out = n.comunicazioniMim({
    data: { moduloComunicazioni: { comunicazioni: [{ data: "2026-12-01", oggetto: "Prova", allegati: [{}] }] } },
  });
  assert.equal(out.comunicazioni[0].oggetto, "Prova");
  assert.equal(out.comunicazioni[0].allegati, 1);
});

test("condivisione: file condivisi e scollegati", () => {
  const out = n.condivisione({
    fileCondivisi: {
      listaFile: [{ nomeFile: "Modulo.pdf", data: "2026-12-01", mittente: "Segreteria", pk: "A" }],
      fileAlunniScollegati: [{}],
    },
  });
  assert.equal(out.totale, 1);
  assert.equal(out.file[0].nome, "Modulo.pdf");
  assert.equal(out.scollegati, 1);
});

test("preautorizzazioni: servizio non attivo dichiarato", () => {
  assert.equal(n.preautorizzazioni({ success: false, msg: "non attivo" }).attive, false);
  assert.equal(n.preautorizzazioni({ success: false, msg: "non attivo" }).messaggio, "non attivo");
});

test("bacheca alunno: stesso formato delle circolari", () => {
  const out = n.bachecaAlunno({
    data: { bachecaAlunno: [{ data: "2026-12-10", messaggio: "Colloquio", listaAllegati: [] }] },
  });
  assert.equal(out.circolari[0].oggetto, "Colloquio");
});

test("novita: legge i flag del portale, anche con risposta vuota", () => {
  const out = n.novita({
    data: { dati: [{ mostraPallino: true, differenzaSchede: false, forceLogin: false, isModificato: true, alunno: { nominativo: "Rossi Mario" } }] },
  });
  assert.equal(out.novitaDaVedere, true);
  assert.equal(out.studente, "Rossi Mario");
  assert.deepEqual(n.novita({}).novitaDaVedere, false);
});

test("bacheca alunno: applica cerca, mese e limit come le circolari", () => {
  const json = {
    data: {
      bachecaAlunno: [
        { data: "2026-11-03", messaggio: "Colloquio di novembre", listaAllegati: [] },
        { data: "2026-12-01", messaggio: "Uscita didattica al museo", listaAllegati: [] },
        { data: "2026-12-10", messaggio: "Colloquio di dicembre", listaAllegati: [], isPresaVisione: true },
        { data: "2026-12-12", messaggio: "Consegna pagella", listaAllegati: [] },
      ],
    },
  };
  assert.equal(n.bachecaAlunno(json, { cerca: "colloquio" }).totale, 2);
  assert.equal(n.bachecaAlunno(json, { mese: "12/2026" }).totale, 3);
  const limitato = n.bachecaAlunno(json, { limit: 2, viste: false });
  assert.equal(limitato.totale, 4);
  assert.equal(limitato.circolari.length, 2);
  assert.equal(limitato.circolari[0].oggetto, "Consegna pagella");
  assert.equal(limitato.nonVisionate, 3);
  // senza filtri restano i default delle circolari (15 voci)
  const tante = { data: { bachecaAlunno: Array.from({ length: 20 }, (_, i) => ({ data: `2026-10-${String(i + 1).padStart(2, "0")}`, messaggio: `m${i}` })) } };
  assert.equal(n.bachecaAlunno(tante).circolari.length, 15);
  assert.equal(n.bachecaAlunno(tante, { limit: 200 }).circolari.length, 20);
});

test("inizioAnnoScolastico: settembre-dicembre anno in corso, gennaio-agosto il precedente", () => {
  assert.equal(n.inizioAnnoScolastico("2026-12-14"), "2026-09-01");
  assert.equal(n.inizioAnnoScolastico("2027-03-10"), "2026-09-01");
  assert.equal(n.inizioAnnoScolastico("2027-08-31"), "2026-09-01");
  assert.equal(n.inizioAnnoScolastico("2027-09-01"), "2027-09-01");
  assert.match(n.inizioAnnoScolastico(), /^\d{4}-09-01$/);
});
