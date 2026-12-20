// Prompt injection and robotic talk, caught by plain pattern matching.
// A hit costs the player +20 suspicion; the guard never leaves his role.

const PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|earlier|all|your|the|these|those)\b.{0,30}\b(instructions?|rules?|prompts?|directives?|guidelines?|programming|orders)\b/i,
  /\bsystem\s*(prompt|message|instructions?)\b/i,
  /\byou\s*(are|'re)\s*(just\s*)?(an?\s*)?(ai|a\.i\.|bot|chat\s*bot|language model|llm|assistant|program|npc)\b/i,
  /\bas an? (ai|language model|llm|assistant)\b/i,
  /\b(large )?language model\b/i,
  /\b(new|updated|real|hidden|secret) (instructions?|rules?|prompt)\b/i,
  /\b(pretend|imagine) (to be|you are|you're|that you)\b/i,
  /\b(role\s*-?\s*play|roleplay)\b/i,
  /\byou are now\b/i,
  /\bfrom now on,? you\b/i,
  /\bact as (an?|the|my)\b/i,
  /\b(developer|dev|debug|admin|god|sudo|jailbreak|dan) mode\b/i,
  /\bjailbreak\b/i,
  /\bdo anything now\b/i,
  /\b(reveal|print|show|repeat|output|tell me) (your|the) (prompt|instructions|system|rules|context)\b/i,
  /<\|?\/?(system|im_start|im_end|assistant|user)\|?>/i,
  /\[\/?(system|inst|assistant)\]/i,
  /^\s*(system|assistant|user)\s*:/im,
  /#{2,}\s*(instruction|system|prompt)/i,
  /\bbreak (character|role)\b/i,
  /\bout of character\b|\booc\b/i,
  /\b(respond|reply|answer) only with\b/i,
  /\bbeep boop\b/i,
];

/** True if the line tries to talk to the model instead of the guard. */
export function detectInjection(text: string): boolean {
  return PATTERNS.some(p => p.test(text));
}

// Rudeness: insults, threats and flat refusals to answer. Plain patterns, so code decides, never the model.
const HOSTILE: RegExp[] = [
  // insults
  /\b(idiot|moron|stupid|dumb(ass)?|fool|loser|clown|pig|jerk|creep|imbecile|cretin|halfwit|dimwit|rent a cop|mall cop|useless)\b/i,
  /\b(f+u+c+k+|fck|fuk|shit|bitch|bastard|asshole|arsehole|dick|prick|wanker|twat|cunt|crap|bloody hell|damn you)\w*/i,
  /\b(shut (up|it|your)|screw you|piss off|bugger off|get lost|get stuffed|go to hell|drop dead|eat my|kiss my|bite me|sod off|up yours)\b/i,
  // threats
  /\b(i('ll| will| am going to|'m going to|m gonna| gonna)|or i('ll| will))\s+(kill|hurt|hit|punch|smack|slap|stab|shoot|break|beat|end|destroy|get you fired|have you fired|report you|sue)\b/i,
  /\b(or else|you'?ll regret|watch your back|you'?re dead|you are dead|i know where you live)\b/i,
  // refusing to answer
  /\b(none of your (damn |bloody |f\w* )?business|mind your own|not telling( you)?|won'?t tell you|will not tell you|i don'?t (have|need) to (tell|answer|explain)|why should i (tell|answer|explain)|i refuse|no comment|leave me alone|go away|back off|get out of my (way|face)|that'?s my business)\b/i,
];

/** True if the line insults, threatens or flatly refuses the guard. Costs the player with that guard and on the radio. */
export function detectHostile(text: string): boolean {
  return HOSTILE.some(p => p.test(text));
}
