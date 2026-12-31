---
name: verify-and-deploy
description: >-
  Run the 6-gate verification pipeline (TypeScript check, AST React Rules-of-Hooks
  check, zero-warning ESLint, pure logic assertions, production Vite+PWA build,
  and security/terminology scan), perform a 4-aspect quality review, selectively
  commit and push to GitHub main, and confirm Vercel production deployment is READY.
  Use whenever finishing any code change in the INSURE-HUB repository before committing.
---

# Verify and Deploy Runbook (INSURE-HUB)

Always run all **6 gates** below in order before committing or pushing to `main`.

> **Windows Environment Note:** In this agent's PowerShell 5.1 shell, `.cmd` wrappers (`npm.cmd`, `npx.cmd`, `gh.cmd`) may fail with `cmd.exe ENOENT`. Always invoke `node.exe` and `git.exe` directly:
> ```powershell
> $nodeDir = Join-Path $env:LOCALAPPDATA 'Programs\nodejs'
> $node = Join-Path $nodeDir 'node.exe'
> $git = Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe'
> $env:Path = "$nodeDir;" + (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd') + ";$env:Path"
> ```

---

## Gate 1 — TypeScript Type Check
```powershell
& $node 'node_modules\typescript\bin\tsc' --noEmit
```
Must exit `0` with zero errors (`strict`, `noUnusedLocals`, `noUnusedParameters` enabled).

## Gate 2 — AST React Rules-of-Hooks Checker
```powershell
& $node '.agents\skills\verify-and-deploy\scripts\check-hooks.cjs'
```
Runs [check-hooks.cjs](./scripts/check-hooks.cjs) using the TypeScript compiler AST across all `src/**/*.tsx` files to catch hooks called inside conditions, loops, nested functions/callbacks, or after early `return` statements. Must exit `0`.

## Gate 3 — Zero-Warning ESLint
```powershell
& $node 'node_modules\eslint\bin\eslint.js' src --max-warnings=0
```
Must exit `0` with **0 errors and 0 warnings**. (For targeted checks during iteration, pass specific changed files instead of `src`.)

## Gate 4 — Pure Business Logic Assertions
```powershell
& $node '.agents\skills\verify-and-deploy\scripts\check-logic.cjs'
```
Runs [check-logic.cjs](./scripts/check-logic.cjs), bundling `src/lib/math.ts` and `src/lib/csvImport.ts` via esbuild and executing `node:assert/strict` checks covering:
- `calcStampAndVat` (0, exact, ceiling stamp, VAT 7%)
- `calcPayCompany` (normal, 0%, 20%, clamp >20%)
- `calcPaymentSummary` (unpaid, partial, paid, voided payment recalc, 0-baht edge case)
- `parsePolicyText` (insurer, cover, repair, Thai BE→CE dates, phone, amounts)
- `policiesToCsv` (UTF-8 BOM, quoting, status labels)
- `parseInsureHubCsv` with synthetic non-PII 40-col and 17-col fixtures (normalization, payment synthesis, `payco` fallback, renewal chain, auto-pair Auto+PRB, legacy attachment notes, empty CSV error).

Add new assertions in `check-logic.cjs` whenever modifying business calculations or parsers.

## Gate 5 — Production Build & PWA Integrity
```powershell
& $node 'node_modules\vite\bin\vite.js' build
```
Verify:
- Build exits `0`.
- `dist/sw.js` contains `skipWaiting`, `clientsClaim`, and `cleanupOutdatedCaches` — and does **NOT** precache `version.json`.
- `dist/version.json`, `dist/logo.jpg`, `dist/icon-192.png`, `dist/icon-512.png`, and `dist/manifest.webmanifest` exist.

## Gate 6 — Security Scan, 4-Aspect Review, Selective Git Push & Vercel READY

### 6a. PowerShell 5.1 Security & Terminology Scan
Never use `src\**\*.ts` globs in PowerShell 5.1 (top-level files get skipped). Always use `Get-ChildItem -Recurse`:
```powershell
Get-ChildItem -Path src,supabase,public -Recurse -Include *.ts,*.tsx,*.sql,*.json |
  Select-String -Pattern "service_role|sb_secret_|\balert\(|\bconfirm\(|\bprompt\(|auth\.role\(\)|SECURITY DEFINER"
```
Confirm zero unintended matches. (Comments explaining rules are fine if clearly reviewed; executable code matches must be fixed.)

Also verify `AGENTS.md` stays well under the 24,000-byte truncation limit:
```powershell
(Get-Item 'AGENTS.md').Length
```

### 6b. 4-Aspect Quality Review
Review every modified file across:
1. **Bugs / Logic Errors:** Edge cases, async race conditions, `finally` resetting `busy` / submit locks.
2. **Error Handling & Empty States:** Offline/Supabase error messages surfaced via toast (no silent catches), `null`/empty/`0`/division-by-zero guards.
3. **Performance & Security:** Image compression & PDPA watermark on ID cards, Signed URLs only, no secrets or customer PII in code/URLs/logs.
4. **Client–Server Data Integrity:** `savePolicy` preserves `prev_id`/`next_id`/`pair_id`/`renew_meta`, Soft Delete (`deleted_at`) preserved, PRB policy number masked in Billing Statement.

### 6c. Selective Git Commit & Push
```powershell
& $git status --short
```
- **NEVER run `git add .`** — explicitly list only the files you intentionally changed/created.
- Verify `.env.local`, `*.csv`, `*.backup.json`, and `dist/` do **NOT** appear as staged files.
- Commit with a clear conventional commit message (`feat:`, `fix:`, `chore:`) and push:
```powershell
& $git add <file1> <file2> ...
& $git commit -m "<type>: <summary>"
$env:GIT_TERMINAL_PROMPT = '0'
& $git push origin main
```

### 6d. Confirm Vercel Auto-Deploy `READY`
Use Vercel MCP tools (`list_deployments` with `projectId: "prj_qw0nbSaUlKNEBdoJy9w4KWBS2Xxs"`, `teamId: "team_pOZUMF8TYzQNZyUCkqy4BGTH"`, then `get_deployment` on the newest deployment matching the pushed commit SHA). If `BUILDING` or `INITIALIZING`, wait with `schedule` (`DurationSeconds: 15`) and re-check until `readyState === "READY"` on `https://insure-hub-eight.vercel.app`. If `ERROR`, inspect build logs via `list_deployment_events` (`builds: 1`).
