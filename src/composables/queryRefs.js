import { resolveQueryRef } from '@museumwnf/viewer-core'

// The filters of an Explore address that name a collection (ADR 009, B3):
// the theme a place or a monument is explored by, the location it is seen
// from, the territory, the itinerary and the route it is reached through. The
// address carries each one's short id; viewer-core's `theme` already is one.
export const QUERY_COLLECTIONS = Object.freeze({
  location: ['collections'],
  territory: ['collections'],
  itinerary: ['collections'],
  route: ['collections'],
})

/** The full UUID of the collection a query filter names, or null. */
export function queryCollectionId(route, key) {
  const value = route?.query?.[key]
  if (typeof value !== 'string' || value === '') return null
  return resolveQueryRef(key, value, ['collections'])
}
