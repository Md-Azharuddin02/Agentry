# Performance

Measured 2026-12-23 on local builds with a 350 ms API delay, like staging. Read this before trying another optimization.

| Dashboard                                                      | Before              | After               | Target      |
| -------------------------------------------------------------- | ------------------- | ------------------- | ----------- |
| Phone, throttled 4G and 4x slower CPU: LCP (median of 5 loads) | 2.05 s              | 1.33 s              | 2.5 s       |
| Phone, Lighthouse: LCP / CLS / score                           | 3.67 s / 0.218 / 76 | 2.30 s / 0.004 / 98 | 2.5 s / 0.1 |
| Desktop, Lighthouse: LCP / CLS / score                         | 1.91 s / 0.054 / 86 | 0.67 s / 0 / 100    | 2.5 s / 0.1 |
| First JavaScript (gzip)                                        | 114.9 KB            | 98.4 KB             |             |
| API requests on opening                                        | 7                   | 5                   |             |
| Opening a list again                                           | about 380 ms        | about 15 ms         |             |

| Idea                                                                   | Result                                                  | Verdict   |
| ---------------------------------------------------------------------- | ------------------------------------------------------- | --------- |
| Share requests, and keep lists between pages (`lib/requests.ts`)       | 380 ms → 15 ms when reopened                            | Kept      |
| One file per page                                                      | No gain in LCP; 25 files, some of 200 bytes             | Dropped   |
| One file for all other pages, loaded after the first (`pages/rest.ts`) | First JavaScript 14% smaller                            | Kept      |
| Ask who is signed in before the app's code arrives (`index.html`)      | LCP 1.67 s → 1.33 s                                     | Kept      |
| Preload the font                                                       | LCP 1.33 s → 1.48 s                                     | Dropped   |
| Show the dashboard once its warning and greeting are ready             | CLS 0.118 → 0.003                                       | Kept      |
| Memoize, virtualize or debounce the tables                             | Already 16 to 56 ms with 5,000 rows and a 4x slower CPU | Not tried |

`keep: true` in `useApi` is for lists only. Never use it for data that is copied into a form: saving an old copy would undo a teammate's change.
