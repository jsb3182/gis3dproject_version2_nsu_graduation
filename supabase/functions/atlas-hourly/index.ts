import { hourlyAPI } from './api.mjs'
import { localMaps } from './maps.mjs'
import grid from './assets/grid.json' with { type: 'json' }
import roads from './assets/roads.json' with { type: 'json' }
import hours from './assets/hours.json' with { type: 'json' }

const data = hourlyAPI(grid, roads, hours)
const maps = localMaps(Deno.env.get('ATLAS_VWORLD_KEY'), Deno.env.get('ATLAS_SITE_ORIGIN'))
Deno.serve((request: Request) => maps(request) ?? data(request))
