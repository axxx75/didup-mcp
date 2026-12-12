#!/usr/bin/env node
/**
 * didup-mcp — server MCP per il registro elettronico Argo didUP.
 * Area Studenti e Famiglie, accesso con le credenziali dell'ALUNNO: e' l'unica utenza
 * che non richiede SPID/CIE, quindi l'unica che un server puo' usare senza un umano
 * che approvi un secondo fattore. Solo lettura. Trasporto: stdio.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { createClient, ArgoError } from "./argo.js";
import * as norm from "./normalize.js";

const env = {
  codiceScuola: process.env.CODICE_SCUOLA?.trim(),
  username: process.env.USERNAME?.trim(),
  password: process.env.PASSWORD,
};
if (!env.codiceScuola || !env.username || !env.password) {
  console.error(
    "didup-mcp: mancano CODICE_SCUOLA, USERNAME e PASSWORD dell'alunno.\n" +
      "Configurali nell'ambiente o nel blocco env del client MCP.\n" +
      "Servono credenziali studente (senza SPID/CIE): quelle con identita' digitale non sono automatizzabili.",
  );
  process.exit(1);
}

const argo = createClient(env);
const server = new McpServer({ name: "didup-mcp", version: "1.0.0" });

/** Risposta JSON leggibile; trasforma gli errori del portale in messaggi utili. */
const reply = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
async function run(fn) {
  try {
    return reply(await fn());
  } catch (e) {
    const message = e instanceof ArgoError ? e.message : (e?.message ?? String(e));
    return { isError: true, content: [{ type: "text", text: `Errore: ${message}` }] };
  }
}

const dataOpt = z.string().describe("Data in formato YYYY-MM-DD oppure GG/MM/AAAA");

/** Risolve "oggi", "domani", "lunedi", una data: sempre ISO. */
function risolviGiorno(valore) {
  const base = norm.oggi();
  const pulito = String(valore ?? "").trim().toLowerCase();
  if (!pulito || pulito === "oggi") return base;
  if (pulito === "domani") return norm.sposta(base, 1);
  if (pulito === "ieri") return norm.sposta(base, -1);
  const indice = norm.indiceGiorno(pulito);
  if (indice >= 0) {
    const oggiIndice = norm.giornoSettimana(base);
    const delta = (indice - oggiIndice + 7) % 7;
    return norm.sposta(base, delta);
  }
  const iso = norm.data(pulito);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new ArgoError(`Giorno non riconosciuto: "${valore}". Usa oggi, domani, un giorno della settimana o una data.`);
  }
  return iso;
}

const cacheOrario = new Map();
async function orarioGiorno(giorno) {
  const iso = risolviGiorno(giorno);
  if (cacheOrario.has(iso)) return cacheOrario.get(iso);
  const json = await argo.call("/famiglia/orario-giorno", { datGiorno: iso });
  const risultato = norm.orario(iso, json.data);
  if (cacheOrario.size > 40) cacheOrario.clear();
  cacheOrario.set(iso, risultato);
  return risultato;
}

// ---------------------------------------------------------------- anagrafica
server.registerTool(
  "profilo",
  {
    title: "Profilo",
    description:
      "Studente, scuola, classe, corso e anno scolastico. Con dettagli=true aggiunge codice fiscale, data di nascita, residenza e contatti.",
    inputSchema: { dettagli: z.boolean().optional().describe("Includi i dati di segreteria (anagrafica completa)") },
  },
  ({ dettagli }) =>
    run(async () => {
      const base = norm.profilo(await argo.profilo());
      if (!dettagli) return base;
      const esteso = norm.dettagliProfilo((await argo.call("/dettaglioprofilo", {})).data);
      return { ...base, segreteria: esteso };
    }),
);

// ------------------------------------------------------- attività e compiti
server.registerTool(
  "registro",
  {
    title: "Registro: attività svolte e compiti",
    description:
      "Righe del registro di classe con l'attività svolta a lezione e i compiti assegnati. " +
      "tipo=attivita per il programma svolto, tipo=compiti per i compiti, tipo=tutti per entrambi. " +
      "Filtri combinabili: materia, testo libero (tutte le parole devono comparire), intervallo date. " +
      "Le voci sono ordinate dalla più recente: per 'le ultime lezioni' o 'gli ultimi compiti' basta " +
      "leggere le prime righe. In coda, con futuro=true, ci sono le lezioni e i compiti che i docenti " +
      "hanno già registrato per una data successiva a oggi.",
    inputSchema: {
      tipo: z.enum(["tutti", "attivita", "compiti"]).optional().describe("Cosa restituire (default tutti)"),
      materia: z.string().optional().describe("Parte del nome della materia, es. 'matematica'"),
      testo: z.string().optional().describe("Parole da cercare in attività e compiti"),
      data_da: dataOpt.optional(),
      data_a: dataOpt.optional(),
      limit: z.number().int().min(1).max(500).optional().describe("Massimo righe (default 60)"),
    },
  },
  (args) =>
    run(async () => {
      const dati = await argo.dashboard();
      return norm.registro(dati.registro, {
        tipo: args.tipo ?? "tutti",
        materia: args.materia,
        testo: args.testo,
        dataDa: args.data_da,
        dataA: args.data_a,
        limit: args.limit ?? 60,
      });
    }),
);

server.registerTool(
  "diario",
  {
    title: "Diario del giorno",
    description:
      "Un giorno di scuola visto da tutte le fonti insieme: orario delle lezioni, attività svolte, " +
      "compiti assegnati e eventi di appello (assenze, ritardi, uscite) di quella data. " +
      "E' la vista 'Diario' del portale, ricomposta da più endpoint.",
    inputSchema: {
      giorno: z.string().optional().describe("oggi, domani, ieri, nome del giorno o data (default oggi)"),
    },
  },
  (args) =>
    run(async () => {
      const iso = risolviGiorno(args.giorno);
      const dati = await argo.dashboard();
      const giorno = { data: iso };

      // orario: endpoint per giorno, una chiamata sola
      try {
        const json = await argo.call("/famiglia/orario-giorno", { datGiorno: iso });
        giorno.ore = norm.orario(iso, json.data).ore;
      } catch (e) {
        giorno.ore = [];
        giorno.oreErrore = e.message;
      }

      const nelloStessoGiorno = (voci) =>
        (voci ?? []).filter((v) => norm.data(v.datGiorno) === iso);
      giorno.attivita = nelloStessoGiorno(dati.registro)
        .filter((r) => String(r.attivita ?? "").trim())
        .map((r) => ({ materia: r.materia, docente: r.docente ?? null, attivita: String(r.attivita).trim() }));
      giorno.compiti = nelloStessoGiorno(dati.registro)
        .filter((r) => (Array.isArray(r.compiti) ? r.compiti.length : String(r.compiti ?? "").trim()))
        .map((r) => ({
          materia: r.materia,
          compiti: (Array.isArray(r.compiti) ? r.compiti : [])
            .map((c) => (typeof c === "string" ? c : c?.compito)).filter(Boolean),
        }));
      giorno.eventi = norm.assenze(dati, { dataDa: iso, dataA: iso }).eventi;
      return giorno;
    }),
);

// --------------------------------------------------------------- promemoria
server.registerTool(
  "promemoria",
  {
    title: "Promemoria di classe",
    description:
      "Verifiche, interrogazioni, consegne e avvisi inseriti dai docenti, con data e materia. " +
      "Default: da oggi in avanti. passati=true per includere anche quelli già passati.",
    inputSchema: {
      data_da: dataOpt.optional(),
      data_a: dataOpt.optional(),
      passati: z.boolean().optional().describe("Includi i promemoria con data passata"),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  (args) =>
    run(async () => {
      const dati = await argo.dashboard();
      return norm.promemoria(dati.promemoria, {
        dataDa: args.data_da,
        dataA: args.data_a,
        passati: args.passati ?? false,
        limit: args.limit ?? 50,
      });
    }),
);

// --------------------------------------------------------------------- voti
server.registerTool(
  "voti",
  {
    title: "Voti e medie",
    description:
      "Voti registrati (con tipo, commento e docente), media generale, medie per materia e periodo corrente.",
    inputSchema: {
      materia: z.string().optional().describe("Filtra per materia"),
      periodo: z.string().optional().describe("Codice periodo, es. 1T"),
      limit: z.number().int().min(1).max(500).optional().describe("Massimo voti (default 40)"),
    },
  },
  (args) =>
    run(async () => {
      const dati = await argo.dashboard();
      return norm.voti(dati, { materia: args.materia, periodo: args.periodo, limit: args.limit ?? 40 });
    }),
);

server.registerTool(
  "scrutinio",
  {
    title: "Pagella (voti di scrutinio)",
    description: "Voti di scrutinio per periodo con scritto, orale, pratico e assenze. Vuoto finché la scuola non pubblica la pagella.",
    inputSchema: {},
  },
  () => run(async () => norm.scrutinio(await argo.call("/famiglia/votiscrutinio", {}))),
);

// ---------------------------------------------------------------- assenze
server.registerTool(
  "assenze",
  {
    title: "Assenze, ritardi e uscite",
    description: "Eventi di appello con stato della giustificazione e riepilogo dei conteggi.",
    inputSchema: {
      data_da: dataOpt.optional(),
      data_a: dataOpt.optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
  },
  (args) =>
    run(async () => {
      const dati = await argo.dashboard();
      return norm.assenze(dati, { dataDa: args.data_da, dataA: args.data_a, limit: args.limit ?? 100 });
    }),
);

// ------------------------------------------------------------------- note
server.registerTool(
  "note",
  {
    title: "Note disciplinari",
    description: "Note inserite dai docenti: data, testo, categoria (generica o disciplinare) e autore.",
    inputSchema: {
      data_da: dataOpt.optional(),
      data_a: dataOpt.optional(),
      categoria: z.string().optional().describe("generica o disciplinare"),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  (args) =>
    run(async () => {
      const dati = await argo.dashboard();
      return norm.note(dati, {
        dataDa: args.data_da,
        dataA: args.data_a,
        categoria: args.categoria,
        limit: args.limit ?? 50,
      });
    }),
);

// ---------------------------------------------------------------- bacheca
server.registerTool(
  "bacheca",
  {
    title: "Bacheca: circolari e comunicazioni",
    description:
      "Circolari con autore, categoria, oggetto e allegati (uid da passare a 'allegato' per leggerne il PDF). " +
      "storico=true legge l'archivio completo invece delle comunicazioni recenti.",
    inputSchema: {
      cerca: z.string().optional().describe("Parole da cercare in oggetto, categoria e autore"),
      mese: z.string().optional().describe("Filtra per mese, formato MM/YYYY"),
      limit: z.number().int().min(1).max(200).optional(),
      storico: z.boolean().optional().describe("Archivio completo"),
    },
  },
  (args) =>
    run(async () => {
      const json = args.storico
        ? await argo.call("/famiglia/storicobacheca", {})
        : { data: { bacheca: (await argo.dashboard()).bacheca } };
      const pkScheda = (await argo.profilo())?.scheda?.pk ?? null;
      return {
        ...norm.bacheca(json?.data?.bacheca, {
          cerca: args.cerca,
          mese: args.mese,
          limit: args.limit ?? 15,
          viste: false,
        }),
        pkScheda,
      };
    }),
);

server.registerTool(
  "allegato",
  {
    title: "Allegato di una circolare",
    description:
      "Scarica un allegato della bacheca: restituisce il link firmato e, se non diversamente indicato, il PDF " +
      "come risorsa. Serve pkScheda (lo dà 'bacheca') e pk dell'allegato. solo_link=true evita di scaricare il PDF.",
    inputSchema: {
      pkScheda: z.string().describe("Valore pkScheda restituito da 'bacheca'"),
      pk: z.string().describe("pk dell'allegato (campo allegati[].pk)"),
      solo_link: z.boolean().optional().describe("Restituisci solo l'URL firmato, senza PDF"),
    },
  },
  (args) =>
    run(async () => {
      const res = await argo.raw("/famiglia/downloadallegatobacheca", {
        uid: args.pk,
        pkScheda: args.pkScheda,
      });
      const meta = await res.json().catch(() => null);
      const url = meta?.url;
      if (!res.ok || !url) throw new ArgoError(`Link dell'allegato non disponibile (HTTP ${res.status}).`);
      if (args.solo_link) return { url };

      const pdf = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!pdf.ok) throw new ArgoError(`Download del PDF fallito (HTTP ${pdf.status}).`);
      const buffer = Buffer.from(await pdf.arrayBuffer());
      if (buffer.subarray(0, 4).toString() !== "%PDF") {
        throw new ArgoError("L'allegato non è un PDF.");
      }
      if (buffer.length > 20 * 1024 * 1024) {
        throw new ArgoError(`PDF troppo grande (${(buffer.length / 1048576).toFixed(1)} MB, max 20).`);
      }
      return {
        content: [
          { type: "text", text: `Allegato: ${(buffer.length / 1024).toFixed(0)} KB\nURL firmato: ${url}` },
          {
            type: "resource",
            resource: {
              uri: `argo://allegato/${args.pk}`,
              mimeType: "application/pdf",
              blob: buffer.toString("base64"),
            },
          },
        ],
      };
    }),
);

// ------------------------------------------------------------------ orario
server.registerTool(
  "orario",
  {
    title: "Orario delle lezioni",
    description:
      "Orario di un giorno: 'oggi', 'domani', un giorno della settimana ('lunedi', 'venerdi') o una data. " +
      "Senza argomento restituisce da oggi al primo giorno di scuola disponibile della settimana.",
    inputSchema: {
      giorno: z.string().optional().describe("oggi, domani, nome del giorno o data"),
      giorni: z.number().int().min(1).max(7).optional().describe("Quanti giorni consecutivi caricare (default 1)"),
    },
  },
  (args) =>
    run(async () => {
      const quanti = args.giorni ?? 1;
      const primo = risolviGiorno(args.giorno);
      const giorni = [];
      for (let i = 0; i < quanti; i++) {
        const iso = norm.sposta(primo, i);
        try {
          giorni.push(await orarioGiorno(iso));
        } catch (e) {
          giorni.push({ giorno: iso, errore: e.message, ore: [] });
        }
      }
      return quanti === 1 ? giorni[0] : { giorni };
    }),
);

// ----------------------------------------------------------------- docenti
server.registerTool(
  "docenti",
  {
    title: "Docenti della classe",
    description: "Elenco dei docenti con le materie insegnate e l'email istituzionale.",
    inputSchema: {},
  },
  () => run(async () => norm.docenti(await argo.dashboard())),
);

// ------------------------------------------------------------- ricevimento
server.registerTool(
  "ricevimento",
  {
    title: "Colloqui con i docenti",
    description: "Disponibilità dei docenti per i colloqui e prenotazioni già effettuate. Default: prossimi 45 giorni.",
    inputSchema: {
      data_da: dataOpt.optional(),
      data_a: dataOpt.optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  (args) =>
    run(async () =>
      norm.ricevimento((await argo.call("/ricevimento/load", {})).data, {
        dataDa: args.data_da ? norm.data(args.data_da) : undefined,
        dataA: args.data_a ? norm.data(args.data_a) : undefined,
        limit: args.limit ?? 20,
      }),
    ),
);

// -------------------------------------------------------------- pagamenti
server.registerTool(
  "pagamenti",
  {
    title: "Tasse e contributi",
    description: "Tasse scolastiche con importo, scadenza e stato del pagamento.",
    inputSchema: {},
  },
  () =>
    run(async () => {
      const profilo = await argo.profilo();
      const pkScheda = profilo?.scheda?.pk;
      if (!pkScheda) throw new ArgoError("Scheda alunno non disponibile: pagamenti non accessibili.");
      return norm.pagamenti(await argo.call("/pagamenti/listatassealunni", { pkScheda }));
    }),
);

// ------------------------------------------------------------------ extra
server.registerTool(
  "iniziative",
  {
    title: "Iniziative, uscite e attività collegiali",
    description: "Attività collegiali proposte alla classe: uscite, viaggi, progetti, con adesione e scadenza.",
    inputSchema: {},
  },
  () => run(async () => norm.iniziative(await argo.call("/attivita/lista", {}))),
);

server.registerTool(
  "corsi_recupero",
  {
    title: "Corsi di recupero",
    description: "Corsi di recupero attivati per la classe, con materia, periodo e calendario.",
    inputSchema: {},
  },
  () => run(async () => norm.corsiRecupero(await argo.call("/famiglia/corsirecupero", {}))),
);

server.registerTool(
  "mensa",
  {
    title: "Mensa",
    description: "Pasti prenotati o disponibili, se il servizio mensa è attivo per la scuola.",
    inputSchema: {},
  },
  () =>
    run(async () => {
      // il portale risponde success=false quando la mensa non è attiva: non è un errore
      try {
        return norm.mensa(await argo.call("/famiglia/mensa", {}));
      } catch (e) {
        if (e instanceof ArgoError) return { attiva: false, messaggio: e.message, giorni: [] };
        throw e;
      }
    }),
);

server.registerTool(
  "novita",
  {
    title: "Ci sono novità?",
    description:
      "Controllo leggero (~200 ms, non scarica la dashboard): il portale dice se c'è qualcosa da " +
      "vedere, se la scheda dello studente è cambiata e se la sessione va rifatta. " +
      "Non prende una data e non elenca le novità: serve a decidere se vale la pena un refresh pieno.",
    inputSchema: {},
  },
  () => run(async () => norm.novita(await argo.call("/dashboard/what", {}))),
);

server.registerTool(
  "curriculum",
  {
    title: "Curriculum dello studente",
    description: "Storico degli anni scolastici con classe, esito, credito e media.",
    inputSchema: {},
  },
  () => run(async () => norm.curriculum(await argo.call("/famiglia/curriculum-alunno"))),
);

server.registerTool(
  "giudizi",
  {
    title: "Giudizi",
    description: "Giudizi sintetici per quadro (competenze, comportamento) quando la scuola li pubblica.",
    inputSchema: {},
  },
  () => run(async () => norm.giudizi(await argo.call("/famiglia/riquadri", {}))),
);

server.registerTool(
  "comunicazioni_mim",
  {
    title: "Comunicazioni MIM",
    description: "Comunicazioni del Ministero indirizzate all'alunno (modulo comunicazioni MIM).",
    inputSchema: {},
  },
  () => run(async () => norm.comunicazioniMim(await argo.call("/famiglia-mim/modulo-comunicazioni"))),
);

server.registerTool(
  "bacheca_alunno",
  {
    title: "Bacheca dell'alunno",
    description: "Comunicazioni della bacheca personale dello studente, con allegati. Archivio completo.",
    inputSchema: {
      cerca: z.string().optional().describe("Parole da cercare nell'oggetto"),
      mese: z.string().optional().describe("Filtra per mese, formato MM/YYYY"),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  (args) =>
    run(async () => {
      const pkScheda = (await argo.profilo())?.scheda?.pk;
      const json = await argo.call("/famiglia/storicobachecaalunno", { pkScheda });
      return { ...norm.bachecaAlunno(json), pkScheda };
    }),
);

server.registerTool(
  "condivisione",
  {
    title: "Documenti condivisi",
    description: "File che la scuola ha condiviso con la famiglia (modulo Condivisione).",
    inputSchema: {},
  },
  () => run(async () => norm.condivisione(await argo.dashboard())),
);

server.registerTool(
  "preautorizzazioni",
  {
    title: "Preautorizzazioni",
    description: "Uscite autonome autorizzate in anticipo. Se la scuola non usa il servizio lo dichiara.",
    inputSchema: {},
  },
  () =>
    run(async () => {
      // il portale risponde success=false quando il servizio non è attivo: non è un errore
      try {
        return norm.preautorizzazioni(await argo.call("/preautorizzazioni/listapreautorizzazioni", {}));
      } catch (e) {
        if (e instanceof ArgoError) {
          return { attive: false, messaggio: e.message, totale: 0, preautorizzazioni: [] };
        }
        throw e;
      }
    }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("didup-mcp pronto (stdio).");
