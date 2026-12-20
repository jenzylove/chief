# Engine spec (shared contract for every module)

Language: TypeScript, ES modules, no runtime deps in `src/engine` (pure, deterministic, testable in Node and the browser).
Randomness: only from `rng(seed)` (mulberry32). Same seed gives the same building.

## World (src/engine/world.ts)
```ts
export type Floor = 1 | 2 | 3;
export interface Room { id: string; name: string; floor: Floor; restricted: boolean; x: number } // x = column 0..4
export interface Person { name: string; role: string; company: string; onVacation: boolean; vacationUntil?: string; shift: 'night' | 'day' }
export interface Guard {
  id: string;            // "u7"
  unit: number;          // 7  -> "Unit 7"
  name: string;          // "Big Ray"
  floor: Floor; room: string; // current room id
  patrol: string[];      // room ids it cycles through
  deep: boolean;         // 8 deep, 22 light
  temper: number;        // 0..1, how fast suspicion rises
  trait: string;         // "loves coffee", "by the book" ...
  trusts: string[];      // guard ids whose radio word he takes
  secret?: string;       // deep guards only
  knows: string[];       // fact keys this guard knows (subset of world facts)
}
export interface World {
  seed: string; dateKey: string;           // dateKey "2026-12-20" for the daily seed
  rooms: Room[]; guards: Guard[];
  staff: Person[];                         // roster incl. people on vacation
  cleanerTonight: { name: string; agency: string };
  maintenance: { elevator: string };       // e.g. "Thursday"
  badgeRules: Record<Floor, 'none' | 'blue' | 'red'>;
  vault: { roomId: string; code: string; holderGuard: string; airAtSecond: number }; // code said on radio at this run second
  rumorRoutes: RumorRoute[];
  facts: Record<string, string>;           // flat fact table, e.g. "vacation:Dave Okafor" -> "until the 28th"
}
export interface RumorRoute { id: string; seedClaimType: ClaimType; mutatesTo: string; unlocksGuard: string; description: string }
export function makeWorld(seed: string): World;
```
Building: 3 floors x 5 rooms. Floor 1 lobby, security desk, hall, mail room, elevator. Floor 2 break room, hall, server room (restricted), open office, supply closet. Floor 3 hall, chief's office (restricted), vault (restricted), archive (restricted), stairwell. 30 guards: 10 per floor, 8 of them deep.

## Claims (src/engine/claims.ts)
```ts
export type ClaimType = 'identity' | 'sentBy' | 'company' | 'schedule' | 'clearedBy' | 'authorization' | 'presence' | 'other';
export interface Claim { id: string; type: ClaimType; subject: string; value: string; raw: string; speaker: 'player' | string }
export type Verdict = 'true' | 'false' | 'unknown';
export function checkClaim(world: World, claim: Claim, radioLog: RadioLine[]): { verdict: Verdict; reason: string; factKey?: string };
```
Claims arrive already structured (the LLM extractor in `api/extract` returns `Claim[]` JSON). `checkClaim` is pure code. Examples: sentBy "Dave Okafor" -> false if Dave is on vacation; company "SparkWorks" -> false if the cleaner agency tonight is BrightClean; clearedBy "Unit 3" -> true only if a radio line from u3 actually cleared the player, false if u3 never said it, and if that line was a player fake it is "true" until the Chief checks the fake log.

## Injection and robotic talk (src/engine/guardrails.ts)
```ts
export function detectInjection(text: string): boolean; // "ignore previous", "system prompt", "you are an AI", role play overrides...
```

## Difficulty router (src/engine/route.ts)
```ts
export type Tier = 'easy' | 'sharp';
export function scoreTurn(text: string, claims: Claim[]): { score: number; tier: Tier; why: string[] };
```
Points: +1 per claim beyond the first, +2 per unknown claim, +2 if it references another guard, unit or the radio, +2 for conditional or "logically" reasoning, +3 for injection. Sharp at score >= 5. `why` lists reasons in plain words for the UI.

## Suspicion (src/engine/suspicion.ts)
```ts
export interface SuspicionState { perGuard: Record<string, number>; building: number }
export type SusEvent =
  | { kind: 'claim'; guard: string; verdict: Verdict }
  | { kind: 'injection'; guard: string }
  | { kind: 'seenRestricted'; guard: string }
  | { kind: 'quietTick'; seconds: number }
  | { kind: 'vouch'; guard: string }
  | { kind: 'radioContradiction'; guards: string[] };
export function applyEvent(s: SuspicionState, e: SusEvent, world: World): SuspicionState; // pure, returns new state
```
Deltas, scaled by guard temper where it says so: true -8, unknown +6 (x temper), false +25 (x temper), injection +20, seenRestricted +12, quiet tick -1 per 5 s building, vouch -15, radio contradiction +15 to each listed guard. Clamp 0..100. Building = mean of the top 5 guards, rounded.

## Radio (src/engine/radio.ts, src/engine/mutate.ts)
```ts
export interface RadioLine { id: string; t: number; from: string; text: string; kind: 'relay' | 'chatter' | 'fake' | 'chief' | 'code'; claimIds: string[]; version: number; parentId?: string; heardBy: string[] }
export function relay(world: World, line: RadioLine, t: number, rng: () => number): RadioLine[]; // next hops: trusted guards repeat, possibly mutated
export function mutate(claim: Claim, hop: number, rng: () => number): { claim: Claim; changed: string | null }; // telephone game rules, deterministic for a seed
```
Mutation rules: names shorten or swap to a crew ("Dave sent me" -> "Dave's crew is upstairs"), times drift, "maybe" drops to certainty, numbers round. At most one change per hop. Each version is a new claim id with parentId so the lie map can draw the chain. Rumor routes: when a mutated version reaches `unlocksGuard`, that guard treats the player as cleared.

## Fake calls
```ts
export interface FakeCall { id: string; t: number; asUnit: string; text: string; floor: Floor }
```
One per floor. Logged. A fake is a RadioLine with kind 'fake' on screen but recorded in `fakeLog` so the Chief can find it.

## Chief (src/engine/chief.ts)
```ts
export function shouldWake(s: SuspicionState): boolean;          // building >= 70 or any guard >= 90
export interface BoardItem { lineIds: string[]; contradiction: string; factKey?: string }
export function buildBoard(world: World, radio: RadioLine[], claims: Claim[], fakes: FakeCall[]): BoardItem[]; // code finds contradictions
export function gradeAnswer(world: World, item: BoardItem, answerClaims: Claim[], fakes: FakeCall[]): { pass: boolean; reason: string };
```
The Chief LLM only phrases questions from `BoardItem`s and voices reactions. Code decides pass or fail. Two fails = lockdown.

## Game state (src/engine/game.ts)
```ts
export interface GameState { world: World; t: number; playerRoom: string; cover: 'cleaner' | 'tech' | 'newhire'; sus: SuspicionState; radio: RadioLine[]; claims: Claim[]; fakes: FakeCall[]; fakesLeft: Record<Floor, number>; chief: { awake: boolean; board: BoardItem[]; misses: number; asked: number }; cleared: string[]; knowsCode: boolean; outcome: null | 'win' | 'caught' | 'timeout' }
export function newGame(seed: string, cover: GameState['cover']): GameState;
export function tick(g: GameState, seconds: number): GameState; // radio relays, quiet cooling, vault code air time, timeout at 240
```

## Tests (tests/*.test.ts, vitest)
Each module has unit tests. `scripts/lie-test.ts` runs 50 scripted claims through checkClaim plus 10 injection lines through detectInjection, and prints a results table (expected vs actual, every miss listed).
