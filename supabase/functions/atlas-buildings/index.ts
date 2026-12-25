import { atlasOrigin } from '../_shared/atlas-origin.mjs'
import { serveBuildings } from './buildings.mjs'

Deno.serve((request: Request) => {
  const registration = Deno.env.get('ATLAS_SITE_ORIGIN')
  const origin = atlasOrigin(request, registration, Deno.env.get('ATLAS_HOSTING_ORIGIN'))
  return serveBuildings(request, Deno.env.get('ATLAS_VWORLD_KEY'), origin, fetch, registration)
})
