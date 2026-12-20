// The contract between the game controller (src/game/play.ts) and the renderer (src/ui/scene.ts).
// The controller owns every position and decision. The scene only draws what it is given.
//
// Building coordinates: the tower is 5 rooms wide and 3 floors tall.
//   x is in room widths, 0 to 5. Room with engine x index i spans [i, i + 1].
//   floor is 1 (ground), 2, 3 (top). Rooms come from g.world.rooms (id, name, floor, restricted, x).
//   Column 4 (x from 4 to 5) holds the elevator (floor 1), supply closet (floor 2) and stairwell (floor 3);
//   people change floors there, between x 4.3 and 4.9.
import type * as E from '../engine/index.ts';

export type Cover = 'cleaner' | 'tech' | 'newhire';
export type Floor = 1 | 2 | 3;

export interface Look {
  kind: 'guard' | 'player' | 'chief';
  skin: string;          // skin tone colour
  hair: string;          // hair colour (shows under the cap or on bare heads)
  body: string;          // main outfit colour
  trim: string;          // secondary colour: tie, stripe, apron, lanyard
  cap: 'beanie' | 'ball' | 'hardhat' | 'none';
  build: number;         // 0 slim to 1 heavy
  height: number;        // 0.92 to 1.08 multiplier
  cover?: Cover;         // player only: cleaner carries a cart, tech a toolbox, new hire a lanyard and folder
  deep?: boolean;        // guards with a full persona: shift supervisor (light grey suit, amber lanyard), a visible signature item
  woman?: boolean;       // guards: drawn as a woman (hair tied back, softer face, fitted jacket)
  outfit?: 'blazer' | 'polo' | 'fleece';  // guards: private security uniform variant
  hairdo?: number;       // guards: hairstyle index (men 0 to 4, women 0 to 2)
  beard?: boolean;       // guards: short beard
  item?: string;         // deep guards: their signature item in words (draw something simple that fits, or skip)
  tie?: boolean;         // guards in a blazer: a plain tie (false: open collar)
}

export type Pose = 'idle' | 'walk' | 'talk' | 'stop' | 'sleep' | 'alarm' | 'climb';

export interface ActorView {
  id: string;            // guard id like "u7", "you", or "chief"
  x: number;             // building x (see above)
  floor: Floor;
  facing: 1 | -1;
  pose: Pose;            // 'stop': one forearm out at chest height, palm to the player. 'climb': on the stairs/elevator
  look: Look;
  label: string;         // "YOU" for the player; guards show their first name (from name) only when nearest the player
  name: string;          // full display name for hover: "Unit 7, Big Ray"
  sus: number;           // 0 to 100, this guard's suspicion of the player
  cleared: boolean;      // he has cleared the player: small green check when he is near the player
  heardStory: boolean;   // the player's story has reached him on the radio (not drawn overhead; the dialogue says it)
  sharp: boolean;        // last turn was escalated to the sharp model: purple glow
  selected: boolean;     // the player is talking to him
  torch: boolean;        // he may shine a torch (wary, or in a staff only room). The scene lights at most one per floor.
  bag?: boolean;         // player only: a loot duffel over the shoulder (set after the vault is looted)
}

export type BubbleKind = 'talk' | 'reply' | 'sharp' | 'relay' | 'fake' | 'chief' | 'code' | 'bad' | 'chatter' | 'stop';

export interface BubbleView { who: string; text: string; kind: BubbleKind; age: number; life: number }
export interface TrailView { from: string; to: string; age: number; bad: boolean }   // a rumor hop between two actors, age in seconds, lasts 2.4 s
// the objective arrow. kind 'person': id is the guard, drawn above his head and name tag. 'place': the stairs or the exit.
// 'keypad': the vault keypad on the vault wall. No kind: drawn like a place.
export interface MarkerView { x: number; floor: Floor; label: string; kind?: 'person' | 'place' | 'keypad'; id?: string }
export interface HintView { x: number; floor: Floor; text: string }                   // "E  Talk to Rocco", drawn near the player

export interface ViewState {
  g: E.GameState;
  actors: ActorView[];                 // guards, the player ("you") and the Chief ("chief", in f3-chief)
  bubbles: BubbleView[];
  trails: TrailView[];
  marker: MarkerView | null;
  hint: HintView | null;
  focus: string;                       // actor id the camera follows (usually "you")
  overview: boolean;                   // true: show the whole building (title screen, or the player holds Tab)
  chiefCalm: number;                   // 1 fast asleep, 0 about to wake
  chiefAwake: boolean;
  vaultOpen: boolean;
  alarm: boolean;                      // red pulse across the building (Chief awake, wrong code, lockdown)
  t: number;                           // seconds since the scene started, for animation
  // Optional camera. span = how many floors of height fill the screen (smaller = closer).
  // With camera set, it overrides focus and overview: x in room widths (0 to 5), floor may be fractional.
  camera?: { x: number; floor: number; span: number } | null;
  span?: number;                       // follow camera zoom for normal play (default: fit the whole building width)
  letterbox?: number;                  // 0 to 1, cinema bars for the opening shot
  torches?: boolean;                   // false: no torch beams at all (opening film). Default true.
  ended?: boolean;                     // the run is over: no marker, hint, name tags or bubbles (the end screen sits on top)
}

export type SceneHit = { kind: 'actor'; id: string } | { kind: 'keypad' } | { kind: 'room'; id: string; x: number; floor: Floor } | null;

export interface SceneAPI {
  render(v: ViewState, dt: number): void;
  hit(mx: number, my: number): SceneHit;  // canvas CSS pixel coords
  resize(): void;
}

// src/ui/characters.ts must export:
//   drawCharacter(ctx, x, footY, heightPx, look: Look, pose: Pose, t: number, facing: 1 | -1): void
// used by the scene and by the character select screen.
