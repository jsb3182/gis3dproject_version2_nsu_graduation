import { atlasOrigin } from '../_shared/atlas-origin.mjs'
import { serveTile } from './tile.mjs'

Deno.serve((request: Request) =>
  serveTile(request, Deno.env.get('ATLAS_VWORLD_KEY'),
    atlasOrigin(request, Deno.env.get('ATLAS_SITE_ORIGIN'), Deno.env.get('ATLAS_HOSTING_ORIGIN')))
)
