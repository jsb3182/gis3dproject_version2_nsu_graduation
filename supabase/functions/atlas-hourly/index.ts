import { hourlyAPI } from './api.mjs'
import { localMaps } from './maps.mjs'
import { indexSubcells } from './subcells.mjs'
import groups from './assets/subcells.json' with { type: 'json' }
import spatial from './assets/grid.json' with { type: 'json' }
import siting from './assets/siting.json' with { type: 'json' }
import residents from './assets/residents.json' with { type: 'json' }
import relief from './assets/relief.json' with { type: 'json' }
import roads from './assets/roads.json' with { type: 'json' }
import { createFeed } from './feed.mjs'

const grid = { ...spatial, subcells: indexSubcells(spatial, groups) }
const readFeed = createFeed(grid, Deno.env.get('ATLAS_HOURLY_PROVIDER'), Deno.env.get('ATLAS_HOURLY_API_KEY'))
const data = hourlyAPI(grid, roads, readFeed, Deno.env.get('ATLAS_HOSTING_ORIGIN'), siting, residents, relief)
const maps = localMaps(Deno.env.get('ATLAS_VWORLD_KEY'), Deno.env.get('ATLAS_SITE_ORIGIN'))
Deno.serve((request: Request) => maps(request) ?? data(request))
