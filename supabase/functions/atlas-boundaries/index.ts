import { serveBoundaries } from './boundaries.mjs'

Deno.serve((request: Request) => serveBoundaries(request, Deno.env.get('ATLAS_VWORLD_KEY'),
  Deno.env.get('ATLAS_SITE_ORIGIN'), Deno.env.get('ATLAS_HOSTING_ORIGIN')))
