# Evaluation

`npm run eval` asks the real AI model the requests in `cases.json`. Each one starts with a fresh demo week.
Code checks the result, no other AI:

| Field | Check |
|---|---|
| `uses` | These tools were used. |
| `prepared` | Exactly these things wait for Nina, no more and no less. |
| `says` | The answer contains these facts (regular expressions). |
| `never` | The answer does not contain these. |
| `before` | Earlier questions in the same visit. |

In every case the answer may not say that something is already sent, ordered or booked.

`npm run eval fresh` uses `fresh.json`: requests that were not used to improve the app.
`npm run eval cases 5 12` runs only these cases. Results are saved in `results/`.
Answers are saved in `.saved.json`, so the same request is paid only once. A full run costs a few cents.
