# Don't Wake the Chief: build plan

Time: Sun Dec 20, about 00:30 UTC. Deadline Mon Dec 21, 04:59 UTC. About 28 hours.
Every phase ends with a commit and push (jenzylove, noreply email, no AI co-author lines).

## 1. Look and feel

### Direction: "the building at 3am"
- One full screen side cutaway of an office tower at night, like a dollhouse with the front wall removed. Three floors, five rooms each, with an elevator shaft and stairwell. You see every guard at once, which matters because the game is about who hears what.
- Palette: deep ink navy walls (#0E1424), darker floors, warm sodium orange desk lamps (#FFB347), cold radio green for anything on air (#39FF88), alarm red only for contradictions and the Chief (#FF3B3B). Everything else is muted, so green and red carry the story.
- Light is the main effect. Rooms are dark, lamps cast soft cones, guard flashlights sweep. The Chief's office on floor 3 is dark until he wakes.
- Type: a condensed sans for the UI, and a monospace typewriter face for radio lines, like a police scanner printout.
- The title screen is full screen: the building at night, rain on the glass, the Chief's dark window at the top with "Z z z" drifting out, the name, and three cover cards. Play starts in one click.

### Characters
All are drawn in code as flat vector shapes (SVG rendered to PixiJS textures). There is no external art pipeline, and everything stays consistent and original.
- Guards are built from parts: body (3 builds), skin tone (6), cap or no cap, hair or moustache, a badge colour per floor, plus a walkie and a flashlight. The daily seed mixes the parts, so 30 guards look distinct.
- The 8 deep guards get one signature item each: a coffee mug, a crossword, headphones round the neck, a tiny dog photo on the desk, and so on. Their portraits appear in the talk panel.
- Player covers:
  - Night cleaner: overalls and a mop cart. The cart is a prop that hides you from a cone once.
  - Elevator tech: a toolbox, and can open the shaft.
  - New hire: lanyard and a coffee tray. Coffee is a prop that buys goodwill.
- The Chief is a big silhouette in a long coat behind a desk. Asleep, he slumps and Zs rise. Awake, his eyes catch the lamp light, and he stands and walks to the evidence board.

### Motion
- Guards: idle breathing, small head turns, a walk cycle with a body bob and leg swing, patrols along floor paths, and a pause to sip coffee or yawn.
- Noticing you: a "?" pops, the cone turns toward you, then a "!" pops and the guard walks over.
- Talking: a speech bubble above the guard, and the same line printed in the talk panel. Text streams in as the model answers. The ultra fast reply is visible, which is part of the pitch.
- Radio: when a guard transmits, green rings pulse from his walkie, and the line types out in the radio feed with a squelch sound. The receiving guards flash a small green dot.
- Getting sharp: the guard's eyes glow, a quick zoom pulse plays, and the model badge flips from open model to strong model.
- Lie map: nodes slide in as guards hear the claim, edges draw on, and a mutated version shows its changed words underlined. On a contradiction, the edge flashes red and shakes.
- The Chief's Z meter is the main tension meter. As building suspicion rises, his Zs speed up and get bigger. At 70 the Zs stop, there's a beat of silence, and his light snaps on.
- Wake sequence, about 3 seconds:
  1. The screen dims and the camera eases up to floor 3.
  2. The evidence board slides in.
  3. Radio lines fly onto the board as cards, and red string draws between the contradictions.
- Caught: lockdown shutters drop floor by floor, then the end card. Win: the vault door swings open, then the end card.
- Audio is made in the browser with WebAudio: radio static and squelch, footsteps, a low hum, the Chief's snore, and an alarm. There are no audio files to license. A mute toggle is included.

### Screen layout
- Centre: the building, about 65% of the width.
- Right: the radio feed (scanner printout) with a lie map tab.
- Top: 4:00 timer, cover badge, and the building suspicion bar with the Chief's Z meter.
- Bottom: talk panel with the guard's portrait, three quick line buttons, a type box (power move), props and the fake call button.
- Small corner widget: model badge and latency of the last line, plus a live cost bar (Nexus vs all strong model).

## 2. Tech
- Frontend: Vite and TypeScript. PixiJS v8 for the building, characters, light and motion. Plain DOM and CSS for the panels. SVG for the lie map and evidence board.
- Backend: Vercel serverless functions in TypeScript. They hold the Fireworks key, call Nexus (OpenAI compatible, https://api.fireworks.ai/inference/v1), and are rate limited per session.
- State:
  - World state is generated from the daily seed with a seeded RNG and is deterministic.
  - The game engine runs as pure TypeScript modules shared by client and server: suspicion, claim checks, radio mutation and graders.
  - The leaderboard lives in Vercel KV or Upstash Redis.
- Tests: Vitest for the engine, plus a script that runs the 50-lie test set and writes the results table.
- Deploy: Vercel CLI, at chief.jdollar.site.

## 3. Repo layout
```
chief/
  docs/            PRD.md, PRD-v1.md, BUILD-PLAN.md
  src/engine/      seed.ts world.ts claims.ts suspicion.ts radio.ts mutate.ts chief.ts grade.ts
  src/game/        scene.ts building.ts guard.ts player.ts light.ts fx.ts audio.ts
  src/ui/          title.ts talk.ts radio.ts liemap.ts board.ts hud.ts endcard.ts
  api/             guard.ts extract.ts chief.ts radio.ts leaderboard.ts
  scripts/         spike-auto.ts lie-test.ts cost-report.ts
  tests/
```

## 4. Phases (each one ends with a commit and push)

**P0. Setup and spikes, about 1.5 h**
- Create the repo (private until submission) and the Vite scaffold.
- Install the Nexus CLI and log in, so all build work runs through `nexus claude`.
- Spike S1: does Nexus Auto escalate, and does the served-model header come back?
- Spike S2: latency and the reliability of JSON claim extraction.
- Write the results into docs/SPIKES.md and decide between real escalation and the code fallback.

**P1. Engine, about 4 h**
- Seeded world: 3 floors, 15 rooms, 30 guards (8 deep), roster, shifts, vacations, badge rules, the vault code moment, and 2 rumor routes.
- Claim extraction call, then deterministic checks.
- Suspicion maths, radio queue, mutation rules, and the fake call log.
- Chief logic: wake triggers, building the board from contradictions, grading answers.
- Vitest coverage, plus the lie test set and the injection test set.

**P2. API, about 2 h**
- Endpoints for guard turns (model auto, reading the served model), claim extraction (fast open model) and the Chief (strong model by name).
- Telemetry on every call: model, latency, tokens, cost.
- Rate limits, and the key stays server-side.

**P3. Scene and characters, about 5 h**
- The building cutaway with lights.
- The guard parts system, plus walk, idle and patrol.
- Flashlight cones and line of sight.
- The player covers and props.
- The Chief and his office.

**P4. Panels, about 4 h**
- Talk panel with streaming text and quick lines.
- Radio feed.
- Lie map.
- HUD: timer, suspicion, Z meter, model badge, cost bar.
- Evidence board and the wake sequence.

**P5. Full loop and feel, about 3 h**
- Win and lose paths, the end card (PNG download and share link), and the daily seed leaderboard.
- Audio.
- The title screen.
- Tuning thresholds against the lie test set.

**P6. Proof, about 2 h**
- Run the lie test set and the cost report on the live link, and publish the tables in the README, misses included.
- Measure median latency.
- Release readiness audit, plus brutal judge against the acceptance tests in the PRD.

**P7. Ship, about 3 h**
- README (honesty box, claims you can check, Nexus routing explained).
- Deploy to chief.jdollar.site.
- Make the repo public.
- Video: you record in your own voice. I prepare the run script and the beat sheet, about 4 minutes, opening on the radio and the Chief.
- Screenshots of Nexus Usage and Savings, and the 180 character overview.
- Submit.

That is about 24.5 h of work, which leaves about 3 h of buffer before the deadline.

## 5. What I need from you
1. Sign in at nexus.fireworks.ai with the email you registered for the buildathon. Create an API key and paste it into C:\Users\LENOVO\secrets\fireworks.env as `FIREWORKS_API_KEY=...`. I will never print it.
2. Confirm your buildathon registration went through.
3. Tell me whether the teammate named in v1 is building the frontend. If not, I build everything.
4. Later: record the video in your own voice, and grab the Nexus Account ID plus the Usage and Savings screenshots.
