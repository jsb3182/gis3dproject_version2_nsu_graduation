import { createService } from './bootstrap.mjs'

const bootstrap = createService()
Deno.serve((request: Request) =>
  bootstrap(request, Deno.env.get('ATLAS_VWORLD_KEY'), Deno.env.get('ATLAS_SITE_ORIGIN'))
)
