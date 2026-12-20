# Build log

| When (UTC) | Commit | What now works |
|---|---|---|
| Dec 20 00:30 | docs | PRD v2 and plan written, repo created |
| Dec 20 01:30 | spikes | Fireworks key works; served model header readable; deepseek ultrafast guard line in about 0.7 s; Auto does not escalate on this account, so routing moves into code |
| Dec 20 02:00 | audio | Sound module (squelch, static, snore, alarm, sting) written by OpenCode running through Nexus Auto |
| Dec 20 02:15 | api | Model server: claim extraction on Nexus Auto, easy guards on deepseek ultrafast (about 1.1 s), sharp guards and the Chief on kimi k3.1 pro ultrafast (about 1.5 s); live smoke test passes |
| Dec 20 | engine | Engine in: seeded world of 30 guards, claim checks, suspicion, radio relay that changes the story hop by hop, rumor routes, Chief board and grading. 60 tests, lie test 50 of 50 (a self test: same author wrote the set and the checker). |
| Dec 20 | greybox | First playable in grey boxes: walk, talk, radio, lie map, fake calls, Chief evidence board, cost bar against Claude Opus 5.5. Full scripted run won in 140 s of game time. Added guard challenges (a guard walks in and wants an answer in 12 s) after the playtest showed 2 minutes of dead waiting. Model call time now costs game time. Sharp turns moved to deepseek ultrafast with reasoning on, Chief to glm 5.3 fast, after measuring kimi ultrafast above the Opus baseline (docs/spikes/nexus-routing.md S3). |
| Dec 20 16:00 | judge pass | Outside judge found the vault door softlock: only two story types counted each night, and the door guard asked for the wrong one. Now any cover story nobody can check counts (who sent you, who cleared you, which company), the door guard says plainly when he is not convinced, and the end card counts every hop. New door test on every seed. Rate limit per network address too. README, license, credits and AI disclosure added. |
| Dec 20 20:30 | audit fixes | Every guard and Chief line shows the model and reply time in faint type, radio lines show which model read your words or `code`. A guard who lets you through closes the talk instead of asking a question. The radio marks a line "changed" only when its words differ. The cover card clears when a talk opens. |
