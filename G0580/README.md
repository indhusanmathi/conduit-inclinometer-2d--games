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

Run `window.__G0580_TEST__()` in the browser DevTools console to verify:
- Near miss (outside sprite bounds) does not grade.
- Valid action (within sprite bounds) grades the node.
- Held `Space` input does not double-credit.
