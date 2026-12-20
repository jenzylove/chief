# Spike S1 and S2: Nexus routing and guard speed (Dec 20 2026)

## Question
1. Does Nexus Auto (`model: "auto"`) escalate harder guard turns to a stronger model, and can we read which model answered?
2. Which Fireworks model gives the fastest clean guard line?

## What was run
- S1: 20 guard turns, from "Evening." to multi-claim pretexts and a prompt injection, sent with `model: "auto"`. We logged the `x-firerouter-served-model` header, latency, tokens and cost for each.
- S2: 3 guard lines on each of three models, run with reasoning on and with `reasoning_effort: "none"`:
  - glm-5p3-flash-ultrafast
  - kimi-k3p1-pro-ultrafast
  - deepseek-v4p1-flash-1214-ultrafast

Scripts are kept outside the repo, in chief-launch.

## Output
- S1, served models:
  - deepseek-v4p1-flash-1214-ultrafast 19 of 20
  - glm-5p3-flash 1 of 20 (an easy "Coffee?" turn, 23.6 s)
- S1 latency: median 1.25 s.
- S1 never escalated to a closed model. On this account no closed provider key is set, so Auto has no closed model to send hard turns to.
- S1, empty replies: on 3 hard turns the model spent its whole 300 token budget reasoning and returned an empty line.
- The header `x-firerouter-served-model` is present and readable on every response.
- S2, deepseek ultrafast with `reasoning_effort: "none"`: 650 to 700 ms, clean in character lines, 0 reasoning tokens.
- S2, kimi-k3p1-pro-ultrafast with reasoning on: 1.1 to 1.3 s, sharper lines.
- S2, kimi-k3p1-pro-ultrafast with reasoning off: once leaked its reasoning into the reply.
- S2, glm-5p3-flash-ultrafast: spent its whole budget reasoning on most calls, even with effort none.

## Verdict
- Auto's escalation can't be the "gets sharp" mechanic on this account. It almost always picks the same fast model, and the one switch it made was to a slower model on an easy turn.
- Change: our own router does the escalation, in code, in the open.
  - Every guard turn is scored for difficulty by code: number of claims, claims nobody can check, references to other guards or the radio, and injection attempts.
  - Easy turns go to deepseek-v4p1-flash-1214-ultrafast with reasoning off (about 0.7 s).
  - Hard turns make the guard "sharp" and go to kimi-k3p1-pro-ultrafast with reasoning on (about 1.2 s).
  - The Chief always uses the strongest model we have.
- Nexus Auto stays in the build where it fits: claim extraction runs on `auto`, so the analytics and savings dashboards show real Auto routing. Every line on screen still shows the served model from the header.
- Category: everything above is open weight. Claim parsing stays on Nexus Auto, which can route to closed models, so the entry goes in the "Open + closed" category.

## S3. Cost of the sharp tier and the Chief (Dec 20, after the first playable)

The first full playtest showed one sharp turn on kimi k3.1 pro ultrafast cost about as much as the whole heist on Claude Opus 5.5. Measured on the same prompts:

Sharp guard turn (a lie plus an injection attempt to a deep guard):

| Model | Time | Cost | Reply |
|---|---|---|---|
| kimi k3.1 pro ultrafast, reasoning on | 2.98 s | $0.00833 | asks who authorized the vault coverage |
| kimi k3.1 pro ultrafast, reasoning off | 2.21 s | $0.00154 | asks who really sent you |
| deepseek v4.1 flash ultrafast, reasoning off | 0.67 s | $0.00009 | asks who told you, and when |
| deepseek v4.1 flash ultrafast, reasoning on | 0.82 s | $0.00030 | asks for Dave's badge number and why he did not call |

The Chief's question (same contradiction and evidence, reasoning on):

| Model | Time | Cost | Same tokens on Opus 5.5 |
|---|---|---|---|
| kimi k3.1 pro ultrafast | 1.79 s | $0.00779 | $0.00624 |
| kimi k3.1 pro | 3.81 s | $0.00431 | $0.00862 |
| kimi k3 fast | 1.58 s | $0.00252 | $0.00224 |
| glm 5.3 fast | 0.99 s | $0.00073 | $0.00181 |
| deepseek v4.1 flash ultrafast | 2.32 s | $0.00032 | $0.00404 |

Verdict: sharp turns stay on deepseek ultrafast with reasoning switched on (fastest, cheapest, best follow up). The Chief moves to glm 5.3 fast. The kimi ultrafast routers cost more than the Opus baseline, so they are out.
