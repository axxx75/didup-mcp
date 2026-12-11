# didup-mcp

Server [MCP](https://modelcontextprotocol.io) per il registro elettronico **Argo didUP**
(area *Studenti e Famiglie*). Permette a un assistente AI — Claude Desktop, VS Code, Cursor,
o un agente vocale — di leggere attività svolte, compiti, promemoria, voti, assenze, note,
bacheca, orario, docenti, colloqui e pagamenti.

- **Credenziali dell'alunno.** Il server è pensato per l'accesso con l'utenza **studente**
  (codice scuola + nome utente + password): è l'unica che si autentica senza **SPID/CIE**,
  quindi l'unica automatizzabile senza interazione umana. L'accesso con CIE/SPID **non** è
  supportato e non lo sarà: richiede un token su un secondo fattore che nessuno script può fornire.
- **Solo lettura**: nessuna scrittura (niente giustificazioni, adesioni o prenotazioni).
- **Nessun browser**: login OIDC + PKCE fatto in HTTP puro, ~1 s, zero dipendenze native.
- **Una dipendenza di rete sola** quando serve: la dashboard del portale viene letta una volta
  e riusata per 2 minuti, quindi la maggior parte dei tool risponde in pochi millisecondi.

## Requisiti

- Node.js 20 o superiore (usa `fetch` nativo, nessun browser da installare).
- Credenziali **dell'alunno** del portale didUP: codice scuola (formato `SS12345`),
  nome utente, password.

## Perché le credenziali dell'alunno

didUP permette due strade di accesso all'area *Studenti e Famiglie*:

| Utenza | Come si autentica | Automatizzabile |
|---|---|---|
| **Alunno** | codice scuola + nome utente + password | **sì** |
| Genitore | codice scuola + nome utente + password, oppure **SPID/CIE** | solo se la scuola lascia attive le credenziali semplici |

SPID e CIE richiedono un secondo fattore (app su telefono, carta e PIN): un server MCP non può
completarli, e non ha senso aggirarli. Con l'utenza **studente** il flusso è un form con tre
campi, quindi si può ricostruire in HTTP puro — è quello che fa `src/argo.js`.

Se usi un'utenza genitore senza SPID/CIE il server funziona ugualmente (l'API è la stessa);
se la scuola impone l'identità digitale ai genitori, l'unica utenza utilizzabile resta quella
dell'alunno.

## Installazione

```bash
git clone https://github.com/axxx75/didup-mcp.git
cd didup-mcp
npm install
```

Configurazione tramite variabili d'ambiente:

| Variabile | Obbligatoria | Descrizione |
|---|---|---|
| `CODICE_SCUOLA` | sì | Codice ministeriale della scuola, es. `SS12345` |
| `USERNAME` | sì | Nome utente **dell'alunno** |
| `PASSWORD` | sì | Password **dell'alunno** |

## Prova

Le credenziali si possono tenere in un `.env` nella radice del repo (è in `.gitignore`,
permessi `600`) e passare col flag nativo di Node, senza altre dipendenze:

```bash
cd didup-mcp
printf 'CODICE_SCUOLA=SS12345\nUSERNAME=nome.utente\nPASSWORD=password\n' > .env
chmod 600 .env
```

**1. Da terminale, tutti i tool** (stampa un estratto di ogni risposta):

```bash
node --env-file=.env test/smoke.js
```

**2. Un tool alla volta, con argomenti** (si comporta come una piccola CLI, output completo):

```bash
node --env-file=.env test/smoke.js profilo
node --env-file=.env test/smoke.js registro
node --env-file=.env test/smoke.js registro tipo=compiti materia=inglese limit=3
node --env-file=.env test/smoke.js orario giorno=domani
node --env-file=.env test/smoke.js bacheca cerca=sciopero
node --env-file=.env test/smoke.js voti materia=matematica
```

Gli argomenti sono `chiave=valore`, gli stessi dello schema del tool: numeri e booleani
(`true`/`false`) vengono convertiti da soli.

**3. Con l'interfaccia web ufficiale MCP Inspector**, per cliccare i tool e vedere
schemi e risposte:

```bash
npx @modelcontextprotocol/inspector node --env-file=.env src/index.js
```

Apre una pagina locale: premi *Connect*, poi *List Tools* e lancia quello che ti serve.
**4. Nel tuo client AI** (Claude Desktop, VS Code, Cursor): usa il blocco JSON della
sezione successiva, con `args` che puntano al percorso assoluto di `src/index.js`.

## Snapshot per uso offline

Se l'assistente non deve chiamare il portale a ogni domanda (un agente vocale, un HUD, un
cron notturno), `src/snapshot.js` fa un solo login e scrive tutto in un file JSON leggibile
senza rete:

```bash
node --env-file=.env src/snapshot.js                        # -> data/argo.json
node --env-file=.env src/snapshot.js --out ~/hud/argo.json  # percorso a piacere
node --env-file=.env src/snapshot.js --giorni 30 --no-orario
node --env-file=.env src/snapshot.js --quiet                # solo il percorso del file, per gli script
```

Contiene **tutte** le sezioni: `profilo`, `compiti` e `attivita` degli ultimi `--giorni` giorni
(default 14), `promemoria` futuri, `voti` con medie, `scrutinio`, `assenze`, `note`, `docenti`,
`bacheca`, `ricevimento`, `pagamenti`, `iniziative`, `corsiRecupero`, `mensa` e `orario` dei
prossimi 7 giorni (escludibile con `--no-orario`). In testa c'è `conteggi` con il numero di voci
per sezione, comodo per un indicatore.

Costa ~4 secondi e una quindicina di chiamate. Ogni sezione è indipendente: se una non risponde
la cache resta valida e l'errore finisce su stderr. Il file viene scritto in modo atomico
(temporaneo + rename) e protetto da un lock, quindi può essere lanciato da un cron, da un
pulsante o da due processi insieme senza corrompere nulla. Permessi `600`: contiene dati
personali.

Lettura da altri programmi, senza chiamare il portale:

```bash
jq -r '.compiti[:3][] | "\(.data) \(.materia) — \(.compiti|join(" · "))"' data/argo.json
jq -r '.promemoria[] | "\(.data) \(.testo|gsub("\n";" "))"' data/argo.json
jq -r '.orario | to_entries | map(select(.value|length>0)) | sort_by(.key) | .[0] |
       "\(.key): " + ([.value[] | "\(.ora)^ \(.materia)"]|join(" · "))' data/argo.json
```

## Configurazione nei client MCP

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "didup": {
      "command": "node",
      "args": ["/percorso/assoluto/didup-mcp/src/index.js"],
      "env": {
        "CODICE_SCUOLA": "SS12345",
        "USERNAME": "nome.utente.alunno",
        "PASSWORD": "password"
      }
    }
  }
}
```

Le credenziali sono quelle dell'alunno: nessun token CIE da rinnovare, nessuna app da approvare.

**VS Code / Cursor** (`.vscode/mcp.json` o `mcp.json`):

```json
{
  "servers": {
    "didup": {
      "type": "stdio",
      "command": "node",
      "args": ["/percorso/assoluto/didup-mcp/src/index.js"],
      "env": {
        "CODICE_SCUOLA": "SS12345",
        "USERNAME": "nome.utente.alunno",
        "PASSWORD": "password"
      }
    }
  }
}
```

Le credenziali restano in locale: il server parla solo con `portaleargo.it` e
`didattica.portaleargo.it`, non invia nulla a terzi.

## Tool

| Tool | A cosa serve | Esempio di domanda |
|---|---|---|
| `profilo` | studente, scuola, classe, anno; `dettagli=true` per anagrafica di segreteria | «che classe faccio?» |
| `registro` | attività svolte e compiti assegnati, con filtri materia/testo/date | «cosa abbiamo fatto di storia a novembre?», «i compiti di matematica» |
| `promemoria` | verifiche, interrogazioni, consegne inserite dai docenti | «quando ho la verifica di inglese?» |
| `voti` | voti con tipo e commento, media generale e medie per materia | «come vado in matematica?» |
| `scrutinio` | pagella per periodo (scritto, orale, pratico, assenze) | «com'è andato il trimestre?» |
| `assenze` | assenze, ritardi, uscite con stato giustificazione | «quante assenze ho?» |
| `note` | note disciplinari e generiche | «ci sono note?» |
| `bacheca` | circolari con allegati (`storico=true` per l'archivio) | «c'è qualche circolare sullo sciopero?» |
| `allegato` | scarica il PDF di un allegato della bacheca | «leggimi la circolare 188» |
| `orario` | orario di un giorno o di più giorni | «cosa ho domani?» |
| `docenti` | docenti della classe con materie ed email | «chi insegna inglese?» |
| `ricevimento` | disponibilità per i colloqui e prenotazioni fatte | «quando posso parlare con la prof di italiano?» |
| `pagamenti` | tasse e contributi con scadenza e stato | «cosa devo ancora pagare?» |
| `iniziative` | uscite, viaggi e attività collegiali | «ci sono gite in programma?» |
| `corsi_recupero` | corsi di recupero attivati | «ci sono corsi di recupero?» |
| `mensa` | pasti, se il servizio è attivo | «cosa si mangia domani?» |

Le date si passano in `YYYY-MM-DD` o `GG/MM/AAAA`. Per `orario` si può usare anche
`oggi`, `domani` o il nome del giorno (`lunedi`, `venerdi`).

Esempio di risposta di `registro`:

```json
{
  "totale": 103,
  "voci": [
    {
      "data": "2026-12-18",
      "ora": 4,
      "materia": "LINGUA INGLESE",
      "docente": "C. NOME",
      "attivita": "Lettura p 30.",
      "compiti": ["Es 1 p 30."],
      "firmato": false
    }
  ]
}
```

## Come funziona

```
authorize (PKCE)  ->  form SSO (codice scuola/utente/password dell'alunno)  ->  consent
      ->  code  ->  POST /oauth2/token  ->  access token OIDC
      ->  POST /famiglia/api/login      ->  x-auth-token + codice ministeriale
      ->  POST /famiglia/api/...        ->  JSON
```

Il flusso OIDC è ricostruito in HTTP puro: la PKCE (`code_challenge` S256) è generata dal
server, il cookie di sessione SSO è gestito a mano. Non serve Chromium né un browser headless.

Mappa degli endpoint usati:

| Sezione | Endpoint |
|---|---|
| Profilo | `GET /profilo`, `POST /dettaglioprofilo` |
| Registro, promemoria, voti, note, assenze, bacheca, docenti | `POST /dashboard/dashboard` (una chiamata, cache 2 min) |
| Pagella | `POST /famiglia/votiscrutinio` |
| Bacheca storica | `POST /famiglia/storicobacheca` |
| Allegati | `POST /famiglia/downloadallegatobacheca` |
| Orario | `POST /famiglia/orario-giorno` (una chiamata per giorno) |
| Colloqui | `POST /ricevimento/load` |
| Pagamenti | `POST /pagamenti/listatassealunni` |
| Iniziative | `POST /attivita/lista` |
| Corsi di recupero | `POST /famiglia/corsirecupero` |
| Mensa | `POST /famiglia/mensa` |

## Sviluppo

```bash
npm test                      # test dei normalizzatori, nessuna credenziale richiesta
node test/smoke.js            # end-to-end sui tool reali (richiede credenziali)
```

```
src/argo.js       login OIDC/PKCE, sessione, chiamate API, cache
src/normalize.js  payload del portale -> strutture compatte (funzioni pure)
src/index.js      tool MCP e trasporto stdio
test/             test unitari e smoke test
```

## Note e limiti

- **Serve un'utenza studente.** Con credenziali che passano da CIE/SPID il login non è
  automatizzabile: il server si ferma al form, perché non può completare il secondo fattore.
- **Solo lettura.** Il portale espone anche scritture (giustificare un'assenza, aderire a
  un'iniziativa, prenotare un colloquio): non sono implementate di proposito.
- L'automazione dell'accesso a un registro elettronico può essere in contrasto con i termini
  d'uso del gestore: usala sull'account di cui sei titolare e a tuo rischio.
- Il portale non è pensato come API pubblica: se Argo cambia il flusso SSO o gli endpoint,
  questo server va aggiornato. La mappa degli endpoint è nella tabella qui sopra.
- I dati letti sono dati personali (anche di minori se l'account è di uno studente):
  restano sulla macchina dove gira il server, ma finiscono nel contesto del modello AI
  che interroga i tool. Valuta tu a chi affidarli.

## Licenza

MIT — vedi [LICENSE](LICENSE).
