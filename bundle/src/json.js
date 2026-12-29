import {readFileSync} from 'node:fs'
export const json=f=>JSON.parse(readFileSync(f))
