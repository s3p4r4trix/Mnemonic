# Mnemonic Architecture & Process Flows

This document maps Mnemonic's main runtime processes, service boundaries, storage keys, and Worker/D1 contracts across five modular diagrams.

## 1. System & Data Map

```mermaid
flowchart LR
  subgraph Client["Angular 22 SPA (GitHub Pages / PWA)"]
    App["App + GameComponent"]
    GS["GameService (gameState signal)"]
    Stats["StatsService"]
    Daily["DailyChallengeService"]
    Span["SpanTestService"]
    Brief["ModeBriefingService"]
    Audio["SoundService & HapticsService"]
    Perc["PercentileService (2.5 s fetch timeout)"]
    PWA["PwaInstallService & PwaUpdateService"]
  end

  subgraph Browser["Browser Storage & SW"]
    LS["localStorage (stats:v6, daily:v1, span-test, prefs)"]
    NGSW["@angular/service-worker (ngsw-config.json)"]
  end

  subgraph Edge["Cloudflare Worker (mnemonic-api)"]
    Worker["worker/src/worker.ts (/v1/runs, /v1/percentiles, /v1/health)"]
    D1[("D1 SQLite (mnemonic-db)")]
  end

  App --> GS
  App --> PWA
  GS --> Stats
  GS --> Daily
  GS --> Span
  GS --> Audio
  GS --> Perc
  App --> Brief
  Stats --> LS
  Daily --> LS
  Span --> LS
  Brief --> LS
  PWA --> NGSW
  Perc -->|"HTTPS JSON (CORS)"| Worker
  Worker --> D1
```

---

## 2. Core Round & Mode Lifecycle

`GameService` drives the board through the `GameState` signal (`idle`, `sequence`, `input`, `checking`, `round-cleared`, `span-missed`, `practice-review`, `over`).

```mermaid
flowchart TD
  Idle["idle (Setup: Mode, Speed, Decoys, Practice, Daily, Span Test)"] -->|"Start run"| Briefing{"First-time briefing needed?"}
  Briefing -->|"Yes"| Modal["ModeBriefingDialog (optional dismiss)"] --> Seq
  Briefing -->|"No"| Seq["sequence (Playback)"]

  Seq -->|"Classic / Reverse / Strict"| StepPlay["Lit/gap steps (+ interleaved Decoys if enabled) + full flash (unless Decoys/Span)"]
  Seq -->|"Dual-Feature"| BuildPlay["Build-up board: targets stay lit with symbols (Decoys flash only) + short full-board hold"]
  Seq -->|"Spatial Flash"| BurstPlay["Simultaneous flash burst (+ Decoys if enabled)"]
  StepPlay --> Input
  BuildPlay --> Input
  BurstPlay --> Input

  Input["input (Player taps tiles / 1-4 features)"] -->|"Replay (1) before 1st tap (ranked only)"| Replay["Reset streak, replay exact sequence, mark Replay Used"] --> Input
  Input -->|"Wrong tap in Strict Order or Span Test"| Check
  Input -->|"Selection count == sequence length"| Check["checking"]

  Check -->|"All targets matched"| Cleared["round-cleared (update score, streak, recallMsPerTile)"]
  Check -->|"Miss / wrong order / wrong feature"| MissBranch{"Active run kind?"}

  Cleared -->|"Practice"| PracRev["practice-review (Practice Same Level / Change)"] --> Idle
  Cleared -->|"Span Test"| SpanStep{"Round == 10?"}
  Cleared -->|"Ranked / Daily"| NextLvl["level + 1, +1 tile (every 2 levels past 8), grid grows when len > 60% of cells"] --> Seq

  MissBranch -->|"Practice"| PracRev
  MissBranch -->|"Span Test"| SpanMissed["span-missed (450 ms beat -> Round N dialog or End)"] --> SpanStep
  MissBranch -->|"Ranked / Daily"| Over["over (Game Over: Retry Level unranked / New Game / Share)"]

  SpanStep -->|"No (Rounds 1-9, 1-up then 2-up/1-down)"| Seq
  SpanStep -->|"Yes (Round 10)"| SpanDone["SpanTestService.recordTest() + Results dialog"] --> Idle

  Over -->|"Ranked / official Daily"| Persist["Persist local stats + fire-and-forget PercentileService"]
  Over -->|"New Game / Retry Level"| Idle
```

---

## 3. Daily Challenge & `?c=` Shareable Challenge Link Flow

```mermaid
flowchart TD
  Load["App.ngOnInit()"] --> Parse["parseChallengeFromSearch(location.search ?c=...)"]
  Parse -->|"Valid r.<mode>.<speed>.<decoys>.<score>.<level>.<span>"| ApplyR["Pre-select ranked mode, speed, Decoys + set activeChallenge"]
  Parse -->|"Valid d.<date>.<score>.<level>.<span>"| ApplyD["Set Daily Challenge target + activeChallenge"]
  Parse -->|"Missing or invalid"| Normal["Normal setup (no activeChallenge)"]

  ApplyR --> Banner["Show dismissible challenge banner"]
  ApplyD --> Banner
  Banner -->|"User changes mode/speed/Decoys or starts Practice/Span"| Clear["Clear activeChallenge"]

  DailyStart["Start Daily Challenge (Classic, Normal, todayKey)"] --> Seed["createSeededRng(YYYY-MM-DD)"]
  Seed --> PlayDaily["Play rounds until Game Over"]
  PlayDaily --> FirstAttempt{"DailyChallengeService.hasCompletedToday()?"}
  FirstAttempt -->|"No (1st attempt)"| Lock["Lock official score in mnemonic:daily:v1, update streak & 12-week heatmap"]
  FirstAttempt -->|"Yes (replay)"| Unranked["Play unranked (keep official locked result)"]

  Lock --> ShareCard["Game Over: Copy / Share Result + ?c= URL"]
  ApplyR --> PlayRanked["Play fresh random sequence"] --> Compare["Game Over: compare score vs target + counter-challenge ?c= button"]
```

---

## 4. Anonymized Percentiles & Worker Pipeline

Client (`PercentileService`) and edge API (`worker/src/worker.ts`, `mnemonic-api`) communicate with zero PII and fail silently offline.

```mermaid
flowchart TD
  RunEnd["Completed Ranked, official Daily, or 10-round Span Test"] --> ClientGate{"isConfigured() && mnemonic:percentiles-enabled?"}
  ClientGate -->|"No (localhost without override, or opted out)"| Skip["Skip network; local stats unaffected"]
  ClientGate -->|"Yes"| Post["POST /v1/runs (2.5 s AbortController timeout)"]

  Post --> Cors{"Origin allowed? (ALLOWED_ORIGINS)"}
  Cors -->|"No"| E403["403 FORBIDDEN_ORIGIN"]
  Cors -->|"Yes"| RL{"checkAndIncrementRateLimit (30 POST/hr, 60 GET/min)"}
  RL -->|"Exceeded"| E429["429 RATE_LIMITED + Retry-After"]
  RL -->|"OK"| Val["readJsonBodyLimited (<= 2048 B) + validateRunSubmission (score bounds per mode/level/decoys/speed & min elapsedMs)"]
  Val -->|"Invalid"| E4xx["400 / 413 / 422"]
  Val -->|"Valid"| DailyCap{"runKind == 'daily'?"}

  DailyCap -->|"Yes"| CheckDaily["daily_submissions (<= 5/day per hashed IP)"]
  DailyCap -->|"No"| WriteD1
  CheckDaily -->|"Cap reached"| SkipWrite["Skip bucket write; still return 200"]
  CheckDaily -->|"Accepted"| WriteD1["Upsert score_buckets (country from request.cf) + recordUsageMetrics (usage_visitors, usage_summary)"]

  WriteD1 --> Fetch["fetchBuckets() -> buildPercentileResponse()"]
  SkipWrite --> Fetch
  Fetch --> R200["200 JSON summary (30 s client cache for GET /v1/percentiles)"]
  R200 --> Threshold{"totalRuns >= 10?"}
  Threshold -->|"Yes"| ShowPct["Show Top X% & distribution histogram"]
  Threshold -->|"No"| ShowBase["Show baseline progress (< 10 runs)"]
```

---

## 5. PWA Install & Service Worker Update Lifecycle

`App.activeBanner` arbitrates a single banner slot so active gameplay is never interrupted.

```mermaid
flowchart TD
  StateCheck{"gameState() in ['idle', 'over']?"}
  StateCheck -->|"No (active round)"| Hide["activeBanner = null"]
  StateCheck -->|"Yes"| UpdateCheck{"PwaUpdateService.hasPendingUpdate()?"}

  UpdateCheck -->|"Yes (VERSION_READY or unrecoverable)"| ShowUpdate["Show pwa-update-banner (Reload -> activateUpdate + reload)"]
  UpdateCheck -->|"No"| InstallGate{"PwaInstallService.installAction() != 'none' AND not practice AND not idle-with-challenge?"}

  InstallGate -->|"prompt (beforeinstallprompt captured)"| ShowPrompt["Show pwa-install-banner (Install -> native prompt)"]
  InstallGate -->|"manual (mobile browser without prompt)"| ShowManual["Show pwa-install-banner (How to install -> Rules Install tab)"]
  InstallGate -->|"none (installed or mnemonic:install-dismissed)"| Hide

  Vis["document visibilitychange -> visible (>= 1 hr since last check) & online"] --> SwCheck["SwUpdate.checkForUpdate()"]
```
