// Deterministic fallback for independent actions. Only the current local menu,
// this player's hand and already published actions are available here.
import { classify } from './model-moves.js';

const caps = { 1:3, 3:2, 7:3, 8:3, 10:4, 20:2, 22:2, 25:2, 37:1, 38:1, 42:3, 44:2, 47:5 };
const count = (h, r) => h.filter(c => c.rank === r).length;
const best = (rows, score) => rows.slice().sort((a, b) => score(b) - score(a))[0];
const without = (h, c) => h.filter(t => t.id !== c.id);
const face = c => !c.hidden && !c.disabled && Number.isInteger(c.rank) && c.rank >= 3 && c.rank <= 17;
function linked(h, r) {
  for (let start = Math.max(3, r - 4); start <= Math.min(r, 10); start++)
    if ([0,1,2,3,4].every(i => start + i === r || h.some(c => c.rank === start + i))) return true;
  return false;
}
function value(h, c) {
  const r = c.rank, n = count(h, r);
  return c.wildSkill || r >= 16 ? 100 : r + (r >= 14 ? 10 : 0)
    + (n >= 3 ? 55 : n === 2 ? 8 : n === 1 ? 4 : linked(h, r) ? 11 : 0);
}
function cost(h, c) {
  const rest = without(h,c);
  const n = count(h,c.rank);
  // Discard isolated low cards first, preserve existing groups and runs.
  return value(rest,c) + (n >= 3 ? 25 : n === 2 ? 12 : linked(rest,c.rank) ? 14 : 0);
}
function finish(h, previous) {
  return h.length > 0 && !!classify(h, previous);
}
function seats(s) {
  const self = s.seats.find(p => p.id === s.selfSeat);
  if (!self || s.seats.length !== 3 || s.seats.filter(p => p.role === 1).length !== 1
      || s.seats.filter(p => p.role === 3).length !== 2) return null;
  const ally = p => self.role === 3 && p.role === 3 && p.id !== self.id;
  const foes = s.seats.filter(p => p.role !== self.role && Number.isInteger(p.count) && p.count > 0)
    .sort((a,b) => a.count - b.count);
  return { self, mate:s.seats.find(ally), foes };
}

export function lifeTarget(s, allowed) {
  const table = seats(s);
  if (!table) return;
  const score = p => {
    if (!Number.isInteger(p.count) || p.count < 1 || p.count > 10 || !allowed.includes(p.id)) return 0;
    if (p.role !== table.self.role) return p.count < 5 ? (5 - p.count) * 3 + 1 + (p.count <= 2 ? 20 : 0) : 0;
    if (p.count <= 5) return 0;
    if (p.id === s.selfSeat && (!s.completeHand || finish(s.hand, null) || s.hand.some(c => count(s.hand,c.rank) >= 4) || (s.hand.some(c => c.rank === 16) && s.hand.some(c => c.rank === 17)))) return 0;
    return (p.count - 5) * 2 + (p.id === s.selfSeat ? 1 : 0);
  };
  const target = best(s.seats, score);
  if (score(target) > 0) return target.id;
}

export function activeChoice(s, input, preview) {
  const k = input?.skill;
  if (!caps[k] || !preview || !s.completeHand || !s.adviceTurn || s.decision || s.pending ||
      input.requiredCardId || !s.skills.some(x => x.id === k && x.enabled && x.remaining !== 0)) return null;
  const table = seats(s);
  if (!table) return null;
  const { self, mate, foes } = table, h = s.hand, prev = input.previous;
  const history = s.history.filter(e => e.type === 'skill' && e.seat === self.id && e.skill === k);
  if (Math.max(input.uses, history.length) >= caps[k] || !foes.length || h.length >= 27 ||
      finish(h, prev) || (prev && mate && input.previousSeat === mate.id && mate.count <= 2 && k !== 44)) return null;
  const menu = preview(k);
  if (!menu || menu.key !== s.adviceTurn.key) return null;
  const { cards, targets, choices } = menu;
  const enemy = foes.find(p => targets.includes(p.id));
  const pick = (ids = [], target, option) => ({
    kind:'active', skill:k, ids, target, option, label:'发动' + (s.skills.find(x => x.id === k).label || k)
  });
  const cheap = list => best(list, c => (finish(without(h,c), prev) ? 200 : 0) - cost(h,c));
  const seen = new Set(history.flatMap(e => e.targets || []));
  switch (k) {
    case 42: {
      const score = c => {
        const next = [...h, { ...c, id:-1 }];
        if (finish(next, prev)) return 200;
        const n = count(h,c.rank);
        if (n === 1 && linked(h,c.rank)) return 0;
        if (n === 3) return 100 + c.rank;
        const beatsPair = prev?.type === 2 && c.rank > prev.rank && n === 1;
        const completesTriple = n === 2 && !linked(h,c.rank);
        return value(h,c) + (beatsPair ? 40 : 0) + (completesTriple ? 12 : 0);
      };
      const c = best(cards.filter(c => face(c) && !c.wildSkill && c.rank < 16), score);
      if (c && score(c) >= 15) return pick([c.id]);
      break;
    }
    case 44: {
      const id = lifeTarget(s, targets);
      if (id != null) return pick([], id);
      break;
    }
    case 1: {
      if (prev || h.length < 2) break;
      const target = mate ? (mate.count >= 5 ? mate : null) : enemy;
      if (!target || !targets.includes(target.id)) break;
      const c = cheap(cards.filter(c => face(c) && !c.wildSkill && c.rank <= (mate ? 15 : 11)));
      if (c && (finish(without(h,c), null) || (mate ? c.rank >= 13 && cost(h,c) < 30 : cost(h,c) <= 11)))
        return pick([c.id], target.id);
      break;
    }
    case 3: {
      const p = [...foes, mate].find(p => p && p.count >= 3 && targets.includes(p.id) && !seen.has(p.id));
      if (h.length >= 5 && p) return pick([], p.id);
      break;
    }
    case 7: {
      const c = best(cards.filter(face), c => -cost(h,c));
      if (!prev && h.length > 1 && c && cost(h,c) <= 10) return pick([c.id]);
      break;
    }
    case 8: {
      const left = new Set(h.slice(0,Math.ceil(h.length/2)).map(c => c.id));
      const c = cheap(cards.filter(c => face(c) && left.has(c.id) && !c.wildSkill));
      if (enemy?.count >= 6 && h.length > 1 && c && (cost(h,c) <= 13 || finish(without(h,c),prev)))
        return pick([c.id],enemy.id);
      break;
    }
    case 10:
      if (h.length <= 25 && (!prev || !mate || input.previousSeat !== mate.id)) return pick();
      break;
    case 20:
      if (prev && input.previousSeat === foes[0].id && foes[0].count <= 3 &&
          [1,2].includes(prev.type) && !h.some(c => c.rank > prev.rank && count(h,c.rank) >= prev.type)) return pick();
      break;
    case 22: {
      const p = foes.find(p => p.count > 1 && targets.includes(p.id) && !seen.has(p.id)
        && !p.skillStates?.some(x => x.id === 100022));
      if (p && p.count <= 9) return pick([], p.id);
      break;
    }
    case 25: {
      const ok = n => choices.some(t => t.id === n) && h.some(c => c.rank < 16 && count(h,c.rank) === n);
      if (prev?.type === 2 && ok(1) && h.some(c => c.rank > prev.rank && c.rank < 16 && count(h,c.rank) === 1))
        return pick([],undefined,1);
      if (h.length >= 5 && ok(2)) return pick([],undefined,2);
      if (h.length >= 5 && ok(1)) return pick([],undefined,1);
      break;
    }
    case 37:
      if (!prev && s.rate <= 2 && h.length >= 6 && foes[0].count >= 7 &&
          h.filter(c => c.rank >= 15).length >= 3 && h.some(c => count(h,c.rank) >= 4)) return pick();
      break;
    case 38: {
      // Swap with the next landlord only if it puts a short-handed teammate next.
      const lord = foes[0];
      if (mate && input.next === lord.id && mate.count <= 3 && lord.count <= 5 && targets.includes(lord.id))
        return pick([],lord.id);
      break;
    }
    case 47: {
      const give = cards.filter(c => c.choiceGroup === '手牌' && face(c) && !c.wildSkill);
      const take = cards.filter(c => c.choiceGroup === '权' && face(c));
      let gain = 4, plan = null;
      for (const c of give) for (const p of take) {
        const rest = without(h,c);
        const score = finish([...rest,p],prev) ? 200 : value(rest,p) - cost(h,c);
        if (score > gain) { gain = score; plan = pick([c.id,p.id]); }
      }
      return plan;
    }
  }
  return null;
}

export function responseChoice(s, d, options, cancel) {
  const table = seats(s);
  if (!table) return cancel;
  const { self, mate } = table, h = s.hand, k = d.skill;
  const plays = (s.history || []).filter(e => e.type === 'play');
  const last = plays.at(-1), prior = plays.at(-2);
  const other = last?.seat === self.id ? prior : last;
  const actor = s.seats.find(p => p.id === other?.seat && p.id !== self.id);
  const enemy = actor && actor.role !== self.role;
  const yes = options.some(o => o.id === 1) ? {kind:'choose',id:1,label:'确认技能'} : cancel;
  if (d.mode === 'targets' && k === 44) {
    const id = lifeTarget(s,options.map(o => o.id));
    return id == null ? cancel : {kind:'target',id,label:'节命选人'};
  }
  if (d.mode === 'confirm') {
    if ([23,39,46].includes(k)) return enemy ? yes : cancel;
    if (k === 4) return actor && ((enemy && actor.count >= 6 && h.length >= 4)
      || (mate && actor.id === mate.id && actor.count >= 2 && actor.count <= 5)) ? yes : cancel;
    if (k === 27) {
      const low = h.filter(c => count(h,c.rank) === 1).sort((a,b) => a.rank-b.rank)[0];
      return low && (h.length <= 2 || !linked(h,low.rank) && low.rank < 15 || finish(without(h,low),null)) ? yes : cancel;
    }
    if (k === 29) return enemy && (actor.count <= 2 || last.count >= 4) ? yes : cancel;
    if (k === 17 || k === 26) {
      const candidates = (last?.cards || []).filter(c => face(c) && (k !== 26 || c.suit === 2));
      return candidates.length && candidates.every(c => value(h,c) >= 14 || count(h,c.rank) >= 2) ? yes : cancel;
    }
  }
  if (d.mode !== 'cards') return cancel;
  const cards = (d.cards || []).filter(c => face(c) && (!d.fromHand || h.some(t => t.id === c.id)));
  const take = ids => ({kind:'cards',ids,label:'技能选牌'});
  if (k === 16) {
    if (!enemy) return cancel;
    const ids = cards.filter(c => c.rank <= 11 && !c.wildSkill).sort((a,b) => a.rank-b.rank)
      .slice(0,d.max).map(c => c.id);
    return ids.length >= d.min ? take(ids) : cancel;
  }
  if ([3,15,17,26].includes(k)) {
    const score = c => value(h,c) + (count(h,c.rank) >= 2 ? 10 : 0);
    const c = best(cards,score);
    if (c && (score(c) >= 14 || k === 3 || !cancel)) return take([c.id]);
    if (!cancel && k === 3) {
      const opaque = d.cards?.find(c => c.hidden && !c.disabled);
      if (opaque) return take([opaque.id]);
    }
    return cancel;
  }
  return undefined;
}
