# G0580 — Conduit Inclinometer

Single-screen 2D arcade game built with HTML5 Canvas (`960×540` logical resolution) and vanilla JavaScript.

## Level 1 Playthrough & Verification Log

| Step | Inputs | Expected / Observed Result |
| :--- | :--- | :--- |
| **Fresh Load & First Hint** | Open `G0580/index.html`, click **START RUN** | Controlled tutorial room starts (`SHADOW LAG: SAFE`, arcing surges inactive). First relay node displays `"ALIGN BOB & PRESS [SPACE] TO GRADE"`. |
| **Incorrect Action (Tipping Load)** | Hold `D` / `ArrowRight` without counter-balancing (`W`/`S` or pointer) | Plumb-bob angle exceeds `MAX_TILT` (`0.78 rad`); run terminates with `"RUN TERMINATED"` and reason `"Plumb-bob tipped past safe inclinometer threshold!"`. HUD freezes. |
| **Restart** | Press `R` or click **RETRY** / **RETRY RUN** | Clean reset to opening arrangement: `SCORE: 0000`, `GRADED: 0 / 6`, `PLUMB TILT: 0.0°`, `SHADOW LAG: SAFE`, first hint visible. |
| **Complete Winning Sequence** | Navigate switchbacks with `A`/`D` (`←`/`→`), counter-balance with `W`/`S` (`↑`/`↓`) or pointer, press `Space` at each of the 6 nodes | First hint clears after node 1; each node transitions `idle` → `selected` → `completed`. Grading all 6 nodes triggers `"LEVEL 1 COMPLETE"` with final score and `"All switchback relay nodes graded without tipping the plumb-bob!"`. |

## Console Interaction Test Helper

Run the following in the browser DevTools console:
- `window.__G0580_TEST__()` — near miss, valid action, and held `Space` (no double credit).
- `window.__G0580_TEST_L2__()` — Level 2 passive-grade block vs. active `Space` + tight tilt.
- `window.__G0580_TEST_HAZARD__()` — surge warning (`telegraph`), active strike, recovery window, and reset.
- `window.__G0580_TEST_L2_GOAL__()` — near win (7/8), valid clear (8/8), single result, and retry.
- `window.__G0580_TEST_MUTED__()` — muted run with visual equivalents.

## Controls & Winning Steps

- **Move along trench**: `A`/`D` or `←`/`→`
- **Counter-balance plumb-bob**: `W`/`S`, `↑`/`↓`, or pointer position on canvas
- **Grade relay node**: `Space` (Level 1 also allows aligned auto-grade; Level 2 requires `Space` + tight alignment)
- **Mute / Retry**: `SOUND: ON/OFF` button, `R` key or `RETRY` button

### Winning Steps
1. **Level 1 (Tutorial Room)**: Grade all 6 switchback relay nodes without tipping the plumb-bob past `MAX_TILT`, then click **NEXT LEVEL**.
2. **Level 2 (Dual-Target Split-Lane Challenge)**: Grade all 8 split-lane relay nodes under tighter tilt limits (`0.72×`) while avoiding the 3-second trailing shadow hazard and arcing plasma voltage surges.

## AI Assistance & Team Changes

- Built with AI assistance (Antigravity) across iterative milestones: project setup, `960×540` canvas layout, scene art, interactive objects, unified controls, Level 1 core rules, interaction tests, HUD, results/retry, Level 2 layout & advanced rules, hazard behaviour, difficulty tuning, Level 2 goal, motion feedback, Web Audio cues, and level flow.

## Open Issues

- Live browser playthrough and console test execution were not run in this environment (`chrome_devtools` MCP server, `python`, and `npx` unavailable). Verify manually by opening `G0580/index.html` in a browser.

| Check | Status | Notes |
| :--- | :--- | :--- |
| L1 → Next → L2 sequence | Unrun in live browser | `chrome_devtools`, `python`, and `npx` unavailable in environment; verified in code. |
| Keyboard (`WASD`/Arrows/`Space`/`R`) & Pointer (`mapPointerToCanvas`) | Unrun in live browser | Unified via `getEquivalentTiltInput()` and `applyInclinometerTrim()`. |
| Boundary cases (trench ends `10..trenchTotalLen-10`, `MAX_TILT`, sprite bounds) | Unrun in live browser | Clamped in `update(dt)` and `mapPointerToCanvas()`. |
| Failure states (tipping, 3s shadow hazard, voltage surge) | Unrun in live browser | Single-result guard in `endGame(reason)`. |
| Three consecutive restarts (`R` / **RETRY** / **PLAY AGAIN**) | Unrun in live browser | Single `requestAnimationFrame(loop)` at init; `resetGame()` clears transient state. |
