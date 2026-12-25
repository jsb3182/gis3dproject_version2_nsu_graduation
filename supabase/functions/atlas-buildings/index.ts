import { serveBuildings } from './buildings.mjs'

Deno.serve((request: Request) =>
  serveBuildings(request, Deno.env.get('ATLAS_VWORLD_KEY'), Deno.env.get('ATLAS_SITE_ORIGIN'))
)
