/**
 * Voice lines: what a character says when they play, pass, win or lose.
 * Text lives in shared/voices.json (also read by the client for previews).
 * A line is either the character's signature line for the event or one from their mood's pool;
 * the mood also decides the emote shown with it (😌 calm, 💢 fiery, ✨ cheerful, 😭 gloomy…).
 */
'use strict';

const V = require('../shared/voices.json');

const MOODS = new Map(V.moods.map(m => [m.id, m]));
const MOOD_IDS = V.moods.map(m => m.id);

/** Which voice event a play triggers. `cardsLeft` is the hand size after the play. */
function eventForPlay(combo, cardsLeft) {
  if (cardsLeft === 1) return 'last_card';
  if (combo.type === 'five' && combo.cat >= 3) return 'bomb';          // four of a kind / straight flush
  if (combo.cards.some(c => c.r === 12)) return 'power';                // any 2
  return combo.type;                                                    // single | pair | triple | five
}

/** Which voice event a round result triggers for a loser. */
function eventForResult(result) {
  if (result.eliminated) return 'ko';
  if (result.multiplier >= 2) return 'big_loss';
  return 'lose_round';
}

/**
 * Pick a line. Signature lines win half the time when the character has one for this event.
 * `avoid` (the speaker's previous line) is skipped when there's an alternative.
 */
function speak(character, moodId, event, rng = Math.random, avoid = null) {
  const mood = MOODS.get(moodId) || MOODS.get(MOOD_IDS[0]);
  const fresh = list => (list.length > 1 ? list.filter(t => t !== avoid) : list);
  const signature = fresh((V.characters[character] || {})[event] || []);
  const moodLines = fresh(mood.lines[event] || []);
  const pool = signature.length && (rng() < 0.5 || !moodLines.length) ? signature : moodLines;
  return {
    text: pool[Math.floor(rng() * pool.length)] || '…',
    emote: mood.emotes[V.tone[event]] || '',
    event,
    mood: mood.id,
  };
}

/** Events that turn into a 'boast' line while the speaker is on a winning streak. */
const BOASTABLE = new Set(['single', 'pair', 'triple', 'five', 'bomb', 'power', 'last_card', 'trick_won']);

/** Lobby-safe description of the moods (no line pools). */
const MOOD_INFO = V.moods.map(({ id, name, emote, blurb }) => ({ id, name, emote, blurb }));

module.exports = { MOOD_IDS, MOOD_INFO, EVENTS: V.events, BOASTABLE, eventForPlay, eventForResult, speak };
