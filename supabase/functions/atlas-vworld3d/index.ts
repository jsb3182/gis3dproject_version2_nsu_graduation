import { atlasOrigin } from '../_shared/atlas-origin.mjs'
import { createService } from './bootstrap.mjs'

const bootstrap = createService()
Deno.serve((request: Request) =>
  bootstrap(request, Deno.env.get('ATLAS_VWORLD_KEY'),
    atlasOrigin(request, Deno.env.get('ATLAS_SITE_ORIGIN'), Deno.env.get('ATLAS_HOSTING_ORIGIN')))
)
