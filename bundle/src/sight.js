// Public memory for one information set, derived only from the log so far.
// A hidden transfer can invalidate knowledge. Never inspect its card payload.
// Raw physical ids are used only for matching cards, never fed to the network.
import { bySkill } from './generals.js'

function memory(t,seat) {
  const dead=new Int8Array(18), known=new Map()
  const played=[new Uint8Array(18),new Uint8Array(18),new Uint8Array(18)]
  const passes=[new Uint8Array(4),new Uint8Array(4),new Uint8Array(4)]
  const uses=[0,0,0], plays=[0,0,0], beaten=[0,0,0], last=[0,0,0]
  const counters=[0,0,0], skipped=[false,false,false]
  const log=[]
  function original(c,dir){
    if(c.id%100===0)dead[Math.floor(c.id/100)%100]+=dir
  }
  for(const c of t.bottom)known.set(c.id,[t.landlord,c.rank])
  let target=null,owner=-1,n=0
  for(const a of t.actions){
    const m=a.move, i=a.seat
    if(m){
      if(!m.type||m.bluff){
        if(target){
          const k=target.type===1?1:target.type===2?2:target.type>=30&&target.type<=32?3:0
          const p=passes[i]
          if(!skipped[i]&&target.skill!==29&&k)p[k]=Math.min(p[k]||18,target.rank)
          if(++n===2)target=null
        }
        skipped[i]=false
        log.push(i,0,0,0)
      }else{
        // A 被压牌 counter can also be reconstructed after an immediate
        // regain using the actual following lead. Only count observed plays.
        if(target&&owner!==i)beaten[owner]++
        plays[i]++
        last[i]=m.rank
        for(const c of m.cards){
          if(c.virtual)continue
          known.delete(c.id)
          original(c,1)
          played[i][c.sourceRank||c.rank]++
        }
        log.push(i,m.type,m.rank,m.cards.length)
        target=m.skill===5?null:m
        owner=i;n=0
      }
      continue
    }
    if(a.skill===43)target=null
    if(a.skill===12)skipped[a.targets[0]]=true
    if(a.skill!==100&&a.uses)uses[i]=a.uses
    if(a.skill===49&&a.revealed)for(const c of a.revealed)known.set(c.id,[a.targets[0],c.rank])
    if(a.updates)for(const u of a.updates){
      // Face changes can be private. Forget old ranks.
      for(const [id,[j]] of known)if(u.seat===j)known.delete(id)
    }
    for(const tr of a.transfers||[]){
      const {from,to,src,dst}=tr
      if(!tr.public&&from!==seat&&to!==seat){
        if(src===201)for(const [id,[j]] of known)if(j===from)known.delete(id)
        if(dst===201)counters[to]++
        continue
      }
      for(const c of tr.cards){
        known.delete(c.id)
        if(dst===201)known.set(c.id,[to,c.rank])
        if(src===201&&dst===103)original(c,1)
        if((src===204||src===103)&&dst===201)original(c,-1)
      }
    }
  }
  const visible=[new Uint8Array(18),new Uint8Array(18),new Uint8Array(18)]
  for(const [i,rank] of known.values())if(i!==seat)visible[i][rank]++
  return {dead,visible,played,passes,uses,plays,beaten,last,counters,skipped,log}
}

// The actor never receives an RNG, seed, initial deal, remaining stock,
// opponents' options, private updates or another seat's current cards.
export function sight(t) {
  const seat=t.active
  if(seat==null)throw Error('对局已结束')
  const s=t.status[seat]
  return {
    seat,landlord:t.landlord,counts:t.live.map(h=>h.length),
    hand:t.live[seat].map(c=>({...c})),previousSeat:t.previousSeat,
    previous:t.previous?{type:t.previous.type,rank:t.previous.rank,score:t.previous.score,
      size:t.previous.cards.length,skill:t.previous.skill}:null,
    next:t.next(seat),turn:t.turn,round:t.round,rate:t.rate,
    heroes:t.seats.map(p=>t.skills?p.skills[0]:0),
    forced:!!s.must,stashed:s.stashed.length,temporary:t.has(seat,10)?s.marked.slice():[],
    memory:memory(t,seat)
  }
}

export function usesLeft(skill,used=0) {
  if(!skill)return 0
  const cap=bySkill[skill]?.limit
  return cap==null?1:Math.max(0,cap-used)
}

export { memory as publicMemory }
