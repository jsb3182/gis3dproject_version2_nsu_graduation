import { serveTile } from './tile.mjs'

Deno.serve((request: Request) =>
  serveTile(request, Deno.env.get('ATLAS_VWORLD_KEY'), Deno.env.get('ATLAS_SITE_ORIGIN'))
)
