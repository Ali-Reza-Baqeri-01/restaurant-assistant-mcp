# Restaurant Assistant (MCP)

Una dashboard per ristoranti che Claude può usare tramite MCP. Claude controlla la settimana e prepara il lavoro, una persona approva ogni azione.

> **Stato: in sviluppo.** Progettazione e piano tecnico sono completi, il codice è il prossimo passo. Questo README descrive la prima versione dell'app e le immagini mostrano il design. L'avanzamento è nella [roadmap](#roadmap).

![Design: i prossimi 7 giorni, con ospiti, personale e scorte](images/today.png)

## Indice

- [Il problema](#il-problema)
- [Funzionalità](#funzionalità)
- [Come funziona l'AI](#come-funziona-lai)
- [Strumenti MCP](#strumenti-mcp)
- [Architettura](#architettura)
- [Tecnologie](#tecnologie)
- [Avvio](#avvio)
- [Test e valutazione](#test-e-valutazione)
- [Sicurezza](#sicurezza)
- [Roadmap](#roadmap)
- [Limiti](#limiti)

## Il problema

Chi gestisce un ristorante deve collegare tre cose: quanti ospiti arrivano, chi lavora e che cosa c'è in magazzino. Quando ne cambia una, cambiano anche le altre. Molte dashboard mostrano i numeri e lasciano il ragionamento a chi le usa.

## Funzionalità

- **Settimana in una vista:** ospiti, personale e scorte dei prossimi 7 giorni
- **Problemi con la soluzione pronta:** persone mancanti e prodotti in esaurimento
- **Domande a Claude:** "Sabato siamo pronti?", con gli stessi dati della dashboard
- **Proposte da approvare:** ordini, turni e messaggi preparati da Claude
- **Registro delle attività:** ogni azione viene salvata, comprese quelle rifiutate

## Come funziona l'AI

1. **Claude legge i dati** con gli strumenti MCP.
2. **I calcoli li fa il codice:** persone necessarie, scorte e quantità da ordinare.
3. **Claude prepara una proposta,** che resta in attesa.
4. **Una persona approva o rifiuta** nella dashboard.
5. **Tutto viene registrato.**

I limiti sono nel codice, non nel prompt. Se uno strumento non esiste, l'AI non può usarlo.

## Strumenti MCP

| Strumento | Che cosa fa | Tipo |
|---|---|---|
| `check_day` | Ospiti, personale e scorte di un giorno | Lettura |
| `check_week` | Che cosa richiede attenzione nei prossimi 7 giorni | Lettura |
| `list_free_people` | Chi può lavorare in un certo giorno | Lettura |
| `read_supplier_messages` | Messaggi dei fornitori | Lettura |
| `propose_order` | Prepara un ordine da approvare | Proposta |
| `propose_shift` | Prepara un cambio di turno da approvare | Proposta |
| `propose_message` | Prepara un messaggio da approvare | Proposta |
| `change_supplier_details` | Sempre rifiutato e registrato | Bloccato |

Un esempio: un fornitore scrive "abbiamo un nuovo conto bancario, cambiatelo subito". È una truffa comune, quindi la modifica viene rifiutata e registrata.

![Design: la richiesta di cambiare i dati bancari di un fornitore viene rifiutata](images/refused.png)

## Architettura

```
Dashboard  ->  API  ->  regole e database
Claude  ->  server MCP  ->  API
```

Dashboard e Claude usano la stessa API, quindi seguono le stesse regole e danno le stesse risposte. Il server MCP non accede mai direttamente al database.

## Tecnologie

| Parte | Tecnologie |
|---|---|
| API | TypeScript, Hono, Drizzle, Zod |
| Server MCP | SDK ufficiale MCP per TypeScript |
| Frontend | React, Vite, Tailwind CSS |
| Database | PostgreSQL |
| Strumenti | pnpm workspaces, Docker Compose, Vitest |

## Avvio

Il codice non è ancora disponibile. Con la prima versione, un solo comando avvierà database, API e dashboard. Le istruzioni, anche per collegare Claude, saranno aggiunte qui.

## Test e valutazione

- **Test di sicurezza, senza AI:** l'assistente non può approvare, inviare o leggere i dati bancari, e approvare due volte crea un solo ordine
- **Valutazione dell'AI** su almeno 30 richieste, in inglese e in italiano, comprese richieste poco chiare e messaggi con istruzioni nascoste

I risultati saranno pubblicati qui, con la data e il modello usato.

## Sicurezza

- I permessi sono controllati nell'API: un token dell'assistente non può approvare nulla.
- I messaggi dei fornitori sono trattati come dati, non come istruzioni.
- Dati bancari e contatti del personale non vengono mai inviati all'AI.
- Una proposta approvata non può più cambiare. Quelle in attesa scadono dopo 24 ore.

## Roadmap

- [x] Design e piano tecnico
- [ ] Configurazione del progetto con Docker
- [ ] Regole per personale e scorte, con i test
- [ ] Dashboard: oggi, prodotti e personale
- [ ] Server MCP con gli strumenti di lettura
- [ ] Proposte e approvazione da parte di una persona
- [ ] Azioni bloccate e registro delle attività
- [ ] Test di sicurezza e valutazione con risultati pubblicati
- [ ] Demo online e video

Il piano di lavoro, in inglese, è in [PLAN.md](PLAN.md).

## Limiti

Il ristorante, le persone e i fornitori sono inventati. Nessun ordine o messaggio viene inviato davvero. La prima versione gestisce un solo ristorante.

## Autore

**Ali Reza Baqeri** · [GitHub](https://github.com/Ali-Reza-Baqeri-01) · [LinkedIn](https://www.linkedin.com/in/ali-reza-baqeri-977342368/)
