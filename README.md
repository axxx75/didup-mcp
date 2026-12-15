<p align="center">
  <img src="assets/diduplogo.png" alt="didUP" width="220">
</p>

<h1 align="center">didup-mcp</h1>

<p align="center">
  Server <a href="https://modelcontextprotocol.io">MCP</a> per il registro elettronico
  <strong>Argo didUP</strong> — area Studenti e Famiglie.<br>
  24 strumenti di sola lettura: compiti, attività svolte, promemoria, voti, assenze, note,
  orario, bacheca, circolari, colloqui, pagamenti e tutto il resto del portale.
</p>

<p align="center">
  <img alt="Node 20+" src="https://img.shields.io/badge/node-%E2%89%A520-3c873a">
  <img alt="licenza MIT" src="https://img.shields.io/badge/licenza-MIT-blue">
  <img alt="dipendenze" src="https://img.shields.io/badge/dipendenze-2-lightgrey">
  <img alt="solo lettura" src="https://img.shields.io/badge/sola%20lettura-sì-brightgreen">
</p>

---

## Perché esiste
Avevo bisogno di snellire il controllo del registro elettronico per integrarlo con un eventuale 
assistente AI. Avevo trovato un progetto qui su [GitHub](https://github.com/gabrielemidulla/argo-didup-mcp), ma non più funzionante né mantenuto: l'idea 
mi è piaciuta e ho pensato di riscriverlo in modo che il mio assistente potesse leggere il 
registro di famiglia. Questo server fa tre cose e nient'altro:

1. **fa il login** sul portale come farebbe una persona (form con codice scuola, utente e
   password), ricostruendo il flusso OIDC in HTTP puro **senza browser**;
2. **interroga le API** del portale nuovo (`didattica.portaleargo.it/famiglia/api`) e
   normalizza le risposte in JSON compatto con date ISO;
3. **espone 24 strumenti MCP** in sola lettura, uno per sezione del portale.

Nessun Chromium, nessun Puppeteer, nessun driver: solo `fetch` nativo e due dipendenze
(la SDK MCP e `zod`). Il login costa ~1,5 s, la dashboard viene messa in cache per 2 minuti,
quindi la maggior parte degli strumenti risponde in pochi millisecondi.

## Credenziali: serve un'utenza studente

Il server usa le credenziali dell'**alunno** (codice scuola + nome utente + password).
Non è una preferenza, è una necessità: è l'unica utenza che si autentica senza **SPID/CIE**.

| Utenza | Come si autentica | Automatizzabile |
|---|---|---|
| **Alunno** | codice scuola + nome utente + password | **sì** |
| Genitore | codice scuola + utente + password, oppure SPID/CIE | solo se la scuola lascia attive le credenziali semplici |

SPID e CIE richiedono un secondo fattore (app su telefono, carta e PIN): nessun server può
completarlo, e non ha senso aggirarlo. Con un'utenza genitore senza identità digitale il
server funziona ugualmente, perché l'API è la stessa.

## Requisiti

- Node.js 20 o superiore (`fetch` nativo; nessun browser da installare)
- Credenziali **dell'alunno**: codice scuola (`SS12345`), nome utente, password

## Installazione

```bash
git clone https://github.com/axxx75/didup-mcp.git
cd didup-mcp
npm install
```

Credenziali nel file `.env` **nella cartella del progetto** (già in `.gitignore`, permessi `600`):

```bash
cp .env.example .env     # poi compila CODICE_SCUOLA, USERNAME e PASSWORD
chmod 600 .env
```

Le credenziali si leggono **sempre e solo da questo file**, qualunque sia la cartella da cui
viene avviato il server: le variabili d'ambiente del sistema e il blocco `env` dei client MCP
vengono ignorati. È voluto: `USERNAME` esiste già come variabile di sistema su Windows (e su
molti desktop Linux) e con `node --env-file` avrebbe la precedenza sul file, facendo fare il
login con il nome dell'utente del PC. Se il file manca o è incompleto, il server si ferma
all'avvio dicendo quali campi mancano.

Il file accetta commenti (`#`), righe vuote, il prefisso `export` e valori tra apici: una
password con spazi o con ` #` va scritta tra virgolette doppie, es. `PASSWORD="ab #12"`.

| Variabile | Obbligatoria | Descrizione |
|---|---|---|
| `CODICE_SCUOLA` | sì | Codice ministeriale della scuola, es. `SS12345` |
| `USERNAME` | sì | Nome utente **dell'alunno** |
| `PASSWORD` | sì | Password **dell'alunno** |
| `ARGO_CLIENT_VERSION` | no | Versione dichiarata nell'header `argo-client-version` (default `4.3.1`). Alzala nel `.env` se il portale inizia a rifiutare le chiamate, senza toccare il codice |

### Nei client MCP

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "didup": {
      "command": "node",
      "args": ["/percorso/assoluto/didup-mcp/src/index.js"]
    }
  }
}
```

**VS Code / Cursor** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "didup": {
      "type": "stdio",
      "command": "node",
      "args": ["/percorso/assoluto/didup-mcp/src/index.js"]
    }
  }
}
```

Nessun blocco `env`: le credenziali arrivano dal `.env` accanto al codice.

Le credenziali restano in locale: il server parla solo con `portaleargo.it`,
`auth.portaleargo.it` e `didattica.portaleargo.it`.

## Strumenti

Le date si passano come `YYYY-MM-DD` o `GG/MM/AAAA`. Per `orario` e `diario` si può usare
anche `oggi`, `domani`, `ieri` o il nome del giorno (`lunedi`, `venerdi`).

### Scuola, giorno per giorno

| Strumento | Cosa restituisce | Domanda tipica |
|---|---|---|
| `profilo` | studente, scuola, classe, corso, anno (`dettagli=true` per l'anagrafica di segreteria) | «che classe faccio?» |
| `orario` | orario di un giorno o di più giorni consecutivi, con le ore libere | «che materie ho domani?» |
| `registro` | attività svolte e compiti assegnati, con filtri materia/testo/date | «cosa abbiamo fatto di storia a novembre?» |
| `diario` | un giorno intero: orario, svolto, compiti ed eventi di appello | «cosa ho fatto ieri a scuola?» |
| `promemoria` | verifiche, interrogazioni, consegne inserite dai docenti | «quando ho la verifica di inglese?» |
| `assenze` | assenze, ritardi, uscite con stato della giustificazione e riepilogo | «quante assenze ho?» |
| `note` | note disciplinari e generiche, con autore e categoria | «ci sono note?» |
| `novita` | controllo leggero: c'è qualcosa da vedere? la scheda è cambiata? la sessione va rifatta? | «c'è roba nuova sul registro?» |

### Valutazioni

| Strumento | Cosa restituisce | Domanda tipica |
|---|---|---|
| `voti` | voti con tipo e commento, media generale e medie per materia (scritto/orale) | «come vado in matematica?» |
| `scrutinio` | pagella per periodo: scritto, orale, pratico, assenze | «com'è andato il trimestre?» |
| `giudizi` | giudizi sintetici per quadro, quando la scuola li pubblica | «hanno scritto giudizi su di me?» |
| `curriculum` | storico degli anni con classe, esito, credito e media | «che esito avevo l'anno scorso?» |

### Comunicazioni e documenti

| Strumento | Cosa restituisce | Domanda tipica |
|---|---|---|
| `bacheca` | circolari con autore, categoria, scadenza e allegati (`storico=true` per l'archivio) | «c'è qualche circolare sullo sciopero?» |
| `bacheca_alunno` | comunicazioni della bacheca personale dello studente (archivio completo; filtri `cerca`, `mese`, `limit`, default 15) | «ho comunicazioni mie?» |
| `allegato` | scarica il PDF di un allegato: link firmato + PDF come risorsa MCP (`application/pdf`, max 20 MB); `solo_link=true` per avere solo l'URL | «leggimi la circolare 188» |
| `condivisione` | documenti condivisi dalla scuola con la famiglia | «la scuola ha condiviso dei file?» |
| `comunicazioni_mim` | comunicazioni del Ministero indirizzate all'alunno | «ci sono comunicazioni del ministero?» |

### Servizi e rapporti con la scuola

| Strumento | Cosa restituisce | Domanda tipica |
|---|---|---|
| `docenti` | docenti della classe con materie ed email | «chi insegna inglese?» |
| `ricevimento` | disponibilità per i colloqui e prenotazioni già fatte | «quando posso parlare con la prof di italiano?» |
| `pagamenti` | tasse e contributi con importo, scadenza e stato | «cosa devo ancora pagare?» |
| `iniziative` | uscite, viaggi e attività collegiali proposte alla classe | «ci sono gite in programma?» |
| `preautorizzazioni` | uscite autonome autorizzate in anticipo | «ho una preautorizzazione per uscire prima?» |
| `corsi_recupero` | corsi di recupero attivati, con calendario | «ci sono corsi di recupero?» |
| `mensa` | pasti prenotati o disponibili, se il servizio è attivo | «cosa si mangia domani?» |

Molte sezioni possono essere **vuote**: dipendono dalla scuola. `giudizi`, `comunicazioni_mim`,
`preautorizzazioni`, `condivisione` e `mensa` rispondono con `totale: 0` (o `attive: false`)
quando la scuola non li usa. Non è un errore.

### Esempio di risposta

`registro` con `tipo=compiti`:

```json
{
  "totale": 103,
  "voci": [
    {
      "data": "2026-12-11",
      "futuro": false,
      "ora": 4,
      "materia": "LINGUA INGLESE",
      "docente": "Prof.ssa Bianchi",
      "attivita": "Correzione compiti. Present simple.",
      "compiti": ["Es 3-4 p 12. Studiare il present simple."],
      "firmato": true
    }
  ]
}
```

## Provare da terminale

```bash
node test/smoke.js                      # tutti i tool, un estratto di ognuno
node test/smoke.js registro             # un tool, risposta completa
node test/smoke.js registro tipo=compiti materia=inglese limit=3
node test/smoke.js orario giorno=domani
node test/smoke.js bacheca cerca=sciopero
```

Gli argomenti sono `chiave=valore`, gli stessi dello schema del tool; numeri e booleani
vengono convertiti da soli.

Con l'interfaccia web ufficiale:

```bash
npx @modelcontextprotocol/inspector node src/index.js
```

## Snapshot per uso offline

Se un altro programma (agente vocale, HUD, cron notturno) deve leggere i dati senza
chiamare il portale, `src/snapshot.js` fa un solo login e scrive tutto in un file JSON:

```bash
node src/snapshot.js                        # -> data/argo.json
node src/snapshot.js --out ~/hud/argo.json  # percorso a piacere
node src/snapshot.js --giorni 30 --no-orario
node src/snapshot.js --quiet                # solo il percorso, per gli script
```

Contiene profilo, compiti e attività degli ultimi `--giorni` giorni (default 14), promemoria
futuri, voti con medie, scrutinio, assenze, note, docenti, bacheca, ricevimento, pagamenti,
iniziative, corsi di recupero, mensa e orario dei prossimi 7 giorni.

Costa ~4 secondi e una quindicina di chiamate. Ogni sezione è indipendente: se una non
risponde la cache resta valida e l'errore finisce su stderr. Scrittura **atomica** (temporaneo
+ rename) e **lock** contro esecuzioni sovrapposte, quindi si può lanciare da cron, da un
pulsante o da due processi insieme. Permessi `600`: contiene dati personali.

Il lock (`<out>.lock`, contiene il PID) si **ripulisce da solo**: se il processo che lo teneva
non esiste più (kill -9, crash, spegnimento) o se il lock ha più di 10 minuti, viene rimosso
e l'esecuzione prosegue, segnalandolo su stderr anche con `--quiet`. Ctrl-C e `kill` normali
lo rilasciano subito. Se un'altra esecuzione è davvero in corso, lo snapshot esce con codice 0
senza aspettare: la cache esistente è ancora valida.

Lettura da altri programmi, senza toccare il portale:

```bash
jq -r '.compiti[:3][] | "\(.data) \(.materia) — \(.compiti|join(" · "))"' data/argo.json
jq -r '.promemoria[] | "\(.data) \(.testo|gsub("\n";" "))"' data/argo.json
jq -r '.orario | to_entries | map(select(.value|length>0)) | sort_by(.key) | .[0] |
       "\(.key): " + ([.value[] | "\(.ora)^ \(.materia)"]|join(" · "))' data/argo.json
```

## Come funziona

```
GET  /oauth2/auth (PKCE nostra)      -> pagina SSO
POST /auth/sso/login  (3 campi)      -> redirect, consenso, code
POST /oauth2/token    (code+verifier)-> access token OIDC
POST /famiglia/api/login             -> x-auth-token + codice ministeriale
POST /famiglia/api/...               -> JSON
```

La PKCE (`code_challenge` S256) è generata dal server e il cookie di sessione SSO è gestito a
mano: nessun browser, nessun driver.

### Endpoint usati

| Sezione | Endpoint |
|---|---|
| Profilo | `GET /profilo`, `POST /dettaglioprofilo` |
| Registro, promemoria, voti, note, assenze, bacheca, docenti, documenti condivisi | `POST /dashboard/dashboard` (una chiamata, cache 2 min; dati dal 1° settembre dell'anno scolastico in corso) |
| Novità (pallino di aggiornamento) | `POST /dashboard/what` |
| Pagella | `POST /famiglia/votiscrutinio` |
| Orario | `POST /famiglia/orario-giorno` (una chiamata per giorno) |
| Bacheca storica / bacheca alunno | `POST /famiglia/storicobacheca`, `/famiglia/storicobachecaalunno` |
| Allegati | `POST /famiglia/downloadallegatobacheca` → URL firmato |
| Curriculum | `GET /famiglia/curriculum-alunno` |
| Giudizi | `POST /famiglia/riquadri` |
| Comunicazioni MIM | `GET /famiglia-mim/modulo-comunicazioni` |
| Colloqui | `POST /ricevimento/load` |
| Pagamenti | `POST /pagamenti/listatassealunni` |
| Iniziative e verbali | `POST /attivita/lista` (dettaglio per id non implementato) |
| Preautorizzazioni | `POST /preautorizzazioni/listapreautorizzazioni` |
| Corsi di recupero | `POST /famiglia/corsirecupero` |
| Mensa | `POST /famiglia/mensa` |

## Sviluppo

```bash
npm test                 # test unitari (normalizzatori, .env, lock, risposte MCP), senza credenziali
node test/smoke.js       # end-to-end sui tool reali (serve il .env)
```

```
src/config.js     lettura del file .env (unica fonte delle credenziali)
src/argo.js       login OIDC/PKCE, sessione, chiamate API, cache
src/normalize.js  payload del portale -> strutture compatte (funzioni pure)
src/risposte.js   formato delle risposte MCP (JSON, errori, risorse binarie)
src/index.js      i 24 tool MCP e il trasporto stdio
src/snapshot.js   cache offline in un file JSON
src/lock.js       lock dello snapshot con pulizia dei lock orfani
test/             test unitari e smoke test
assets/           logo
```

Per aggiungere una sezione: una funzione pura in `normalize.js` (testabile senza credenziali),
un `registerTool` in `index.js`, una riga nella tabella degli endpoint qui sopra.

## Limiti

- **Sola lettura.** Il portale espone anche scritture (giustificare un'assenza, aderire a
  un'iniziativa, prenotare un colloquio, firmare un verbale): non sono implementate di
  proposito, non stanno dietro a un LLM.
- **Utenza studente.** Con credenziali che passano da CIE/SPID il login non è automatizzabile.
- **Verbali PCTO** (`/attivita/dettaglio-*`) richiedono identificativi interni che il portale
  non documenta: non implementati.
- L'automazione dell'accesso a un registro elettronico può essere in contrasto con i termini
  d'uso del gestore: usala sull'account di cui sei titolare e a tuo rischio.
- Il portale non è pensato come API pubblica: se Argo cambia il flusso SSO o gli endpoint,
  questo server va aggiornato.
- L'header `argo-client-version` dichiara la versione dell'app didUP. Il default (`4.3.1`) è
  quella osservata quando il client è stato scritto. **Oggi il portale non valida il valore**
  (verificato: `4.3.1`, `4.4.0` e perfino `9.9.9` si comportano allo stesso modo), quindi è
  un'etichetta: `ARGO_CLIENT_VERSION` serve a essere pronti se un giorno inizierà a
  controllarla, senza riscaricare l'app né toccare il codice.
- `novita` riporta i flag del portale così come sono: `isModificato` risulta true anche senza
  novità reali, il segnale affidabile è `novitaDaVedere` (`mostraPallino`).
- I dati letti sono dati personali, spesso di un minore: vedi [Disclaimer e privacy](#disclaimer-e-privacy-gdpr).

## Disclaimer e privacy (GDPR)

> **In breve:** progetto personale, non ufficiale, senza garanzie. Chi lo installa è l'unico
> responsabile di come usa le credenziali e i dati che legge. Queste note non sono una
> consulenza legale.

### Software non ufficiale e senza garanzie

- didup-mcp **non è affiliato, approvato o sponsorizzato da Argo Software S.r.l.** né da
  alcuna scuola. Usa interfacce del portale che non sono documentate come API pubbliche.
- È fornito **"così com'è"**, senza garanzie (vedi [LICENSE](LICENSE)). I dati possono essere
  incompleti, in ritardo o interpretati male (medie, giustificazioni, scadenze): **fa fede
  sempre il registro ufficiale**. Non prendere decisioni importanti solo sulla base di
  quello che risponde un assistente AI.
- L'accesso automatizzato può essere in contrasto con i termini d'uso del portale. Usalo
  **solo sull'account della tua famiglia**, con credenziali che hai il diritto di usare, e a
  tuo rischio. L'autore non risponde di blocchi dell'account, di danni o di usi impropri.

### Che dati tratta

Il server legge dati personali che riguardano soprattutto **uno studente, spesso minorenne**:
voti e giudizi, assenze, note disciplinari, anagrafica (con `profilo dettagli=true`: codice
fiscale, data di nascita, residenza, contatti), pagamenti.

Riguardano anche **altre persone**: nomi, email e commenti dei docenti, nomi di **altri
studenti** (per esempio nei promemoria delle interrogazioni), contenuto delle circolari.

Alcune informazioni possono rientrare tra le **categorie particolari** (art. 9 GDPR), per
esempio motivi di salute delle assenze, sostegno, PDP o BES. Trattale con particolare
cautela.

### Dove passano i dati

| Passaggio | Chi lo vede |
|---|---|
| Portale Argo → server | solo la tua macchina: il server parla solo con i domini `portaleargo.it` |
| Server → client MCP → **modello AI** | il fornitore del modello (Anthropic, OpenAI, …), secondo i **suoi** termini |
| Snapshot (`data/argo.json`), log, cronologia delle chat, backup | chiunque abbia accesso a quei file o a quelle copie |

L'autore di didup-mcp **non riceve nessun dato**: non c'è telemetria né un server centrale.

### Uso personale e familiare

Se un genitore lo usa per seguire il proprio figlio, si tratta in genere di un trattamento
«a carattere esclusivamente personale o domestico», escluso dal GDPR (art. 2, par. 2,
lett. c). L'esenzione **non vale per i fornitori dei servizi** che usi (il modello AI, il
cloud di backup), che restano soggetti al GDPR. Per restare in quel perimetro:

- **Usa un fornitore AI con condizioni adeguate**: controlla conservazione dei dati,
  esclusione dall'addestramento e trasferimenti fuori dall'UE. Preferisci piani business o
  API, che di norma non usano i dati per l'addestramento, oppure un modello locale.
- **Minimizza**: chiedi solo quello che ti serve, evita `profilo dettagli=true` e gli
  allegati se non sono necessari, non incollare in chat dati di altri studenti.
- **Proteggi i file**: `.env` e snapshot con permessi `600`, disco cifrato, niente commit.
  `data/` è nel `.gitignore`, ma verifica anche backup automatici, sincronizzazioni cloud e
  repository di dotfile che potrebbero copiare snapshot o cronologie delle chat.
- **Conserva il meno possibile**: cancella periodicamente snapshot, PDF generati e
  cronologie delle conversazioni che contengono dati scolastici.
- **Coinvolgi lo studente**: se è abbastanza grande, spiegagli cosa fa lo strumento. Le sue
  credenziali restano sue: non condividerle con altri.
- **Non ridiffondere**: voti, note e commenti dei docenti non vanno pubblicati né condivisi
  fuori dalla famiglia.

### Usi che escono dall'ambito domestico

Se lo usi per **più famiglie**, come servizio, in una scuola, un doposcuola o
un'associazione, **non sei più nell'esenzione domestica** e diventi titolare (o
responsabile) del trattamento. Servono almeno:

- una base giuridica e un'informativa (artt. 6, 13 e 14);
- tutele specifiche per i minori;
- un accordo di nomina con il fornitore AI (art. 28);
- una valutazione d'impatto (DPIA, art. 35), probabile dato che i dati riguardano minori;
- misure di sicurezza (art. 32) e un registro dei trattamenti.

In questi casi rivolgiti a un DPO o a un legale prima di iniziare.

### Segnalazioni

Se trovi un problema di sicurezza o dati personali finiti per errore nel repository, apri
una issue **senza riportare i dati** oppure contatta l'autore in privato: verranno rimossi.

## Licenza e marchi

Codice distribuito con licenza **MIT** — vedi [LICENSE](LICENSE).

`didUP`, `Argo` e i rispettivi loghi sono marchi di **Argo Software S.r.l.** Il logo in
`assets/` è usato solo per identificare il servizio di cui questo progetto è un client non
ufficiale: **questo progetto non è affiliato, approvato o sponsorizzato da Argo Software**.
