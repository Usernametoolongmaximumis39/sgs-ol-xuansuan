import { legalMoves, beats, classify } from './moves.js';
import { bySkill } from './generals.js';

const sameShape = new Set([1, 2, 30, 31, 32]);

// The public target for an unchallenged hidden hand in the corpus is the
// former type and score, attributed to the new seat. A failed bluff is a
// pass with a card return, which is resolved by the simulator.
function guhuo(hand, previous, distinctSuits, includeBluffs) {
  if (!previous?.type || !previous.cards?.length) return [];
  const n = previous.cards.length;
  if (n > hand.length) return [];
  const out = legalMoves(hand, previous, { distinctSuits })
    .filter(m => m.type === previous.type && m.cards.length === n)
    .map(m => ({ ...m, skill: 29 }));
  if (!includeBluffs) return out;
  const sorted = hand.slice().sort((a, b) => a.rank - b.rank);
  const cards = [];
  function choose(start, left) {
    if (!left) {
      const actual = classify(cards, previous);
      if (actual?.type !== previous.type) {
        out.push({ type: previous.type, score: previous.score,
          rank: previous.rank ?? previous.score % 10000, skill: 29, bluff: true, cards: cards.slice() });
      }
      return;
    }
    const seen = new Set();
    for (let i = start; i <= sorted.length - left; i++) {
      const card = sorted[i];
      const signature = card.rank + (card.wildSkill || card.wild ? 'w' : '');
      if (!distinctSuits && seen.has(signature)) continue;
      seen.add(signature);
      cards.push(card);
      choose(i + 1, left - 1);
      cards.pop();
    }
  }
  choose(0, n);
  return out;
}

// 连营 declares one missing rank. The fifth card belongs to the play, never
// to the hand. Local virtual IDs use the observed ending 02 where available.
function lianying(hand, previous, distinctSuits) {
  if (previous?.type && previous.type !== 1005) return [];
  const out = [];
  const groups = Array.from({ length: 15 }, () => []);
  for (const c of hand) {
    if (c.rank <= 14 && !c.wild && !c.wildSkill &&
        (distinctSuits || !groups[c.rank].length)) groups[c.rank].push(c);
  }
  for (let end = 7; end <= 14; end++) {
    const base = { type: 1005, rank: end, score: end, skill: 13 };
    if (!beats(base, previous)) continue;
    for (let missing = end - 4; missing <= end; missing++) {
      const partial = [];
      let id = 10000 + missing * 100 + 2;
      while (hand.some(c => c.id === id)) id++;
      const virtual = { id, rank: missing, suit: 1, virtual: true, dynamic: 13 };
      function add(r) {
        if (r < end - 4) {
          out.push({ ...base, cards: [...partial, virtual] });
        } else if (r === missing) {
          add(r - 1);
        } else {
          for (const c of groups[r]) {
            partial.push(c);
            add(r - 1);
            partial.pop();
          }
        }
      }
      add(end);
    }
  }
  return out;
}

// Only play-producing skills. The simulator owns counters, later movements,
// turn order, reveal and challenge resolution, and timing of passive effects.
export function specialMoves(skill, hand, previous = null, uses = 0,
    { distinctSuits = false, includeBluffs = true } = {}) {
  if (uses >= bySkill[skill]?.limit) return [];
  const opts = { distinctSuits };
  switch (skill) {
    case 5: // 铁骑 skips the ordinary response window.
    case 18: { // 遗计 can only return each physical card once.
      const pool = skill === 18 ? hand.filter(c => !c.yiji) : hand;
      return legalMoves(pool, previous, opts).filter(m => m.type).map(m => ({ ...m, skill }));
    }
    case 29:
      return guhuo(hand, previous, distinctSuits, includeBluffs);
    case 13:
      return lianying(hand, previous, distinctSuits);
    case 21: // 无双
    case 34: { // 双雄
      const type = skill === 21 ? 1 : 2;
      if (previous?.type && previous.type !== type) return [];
      const pool = hand.filter(c => c.rank < 14 && !c.wild && !c.wildSkill);
      // Only singletons or pairs are needed. A floor of zero avoids
      // discarding low cards which beat the target *after* the boost.
      const sources = legalMoves(pool, { type, score: 0 }, opts);
      const out = [];
      for (const source of sources) {
        if (source.type !== type) continue;
        const rank = Math.min(14, source.rank + (skill === 21 ? 8 : 6));
        const move = { type, rank, score: rank, skill,
          cards: source.cards.map(c => ({ ...c, sourceRank: c.rank, rank, dynamic: skill })) };
        if (beats(move, previous)) out.push(move);
      }
      return out;
    }
    case 24: // 奇谋 compares shape but ignores rank, including ties.
      if (!sameShape.has(previous?.type)) return [];
      return legalMoves(hand, { type: previous.type, score: 0 }, opts)
        .filter(m => m.type === previous.type)
        .map(m => ({ ...m, skill }));
    default:
      return [];
  }
}
