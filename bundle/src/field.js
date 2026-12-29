import {bidFeatures} from './bid-features.js'
export const makeBidRow=(q,values,later)=>[...bidFeatures(q),...['lord','after','before','gap'].map(k=>Math.round(10000*values[k])),q.seat,q.grabTimes,+later]
