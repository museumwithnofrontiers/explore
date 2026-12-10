import { computed, reactive, watch } from 'vue'
import {
  entityRef, glossaryEntries, glossaryTermsFor, loadEntities, mdInline, mdStrip, queryValue, renderBlock, siblingSiteUrl,
  useDataPackage, useGlossaryPopup, useI18n, useSiteConfig,
} from '@museumwnf/viewer-core'
import newThemes from '../config/new-themes.json'
import legacyPaths from '../config/legacy-paths.json'

// Explore's records, read the one way every website reads them: lazily, each
// entity a shared ref that stays `null` until a route declaring it in
// `meta.entities` brings its chunk in. Nothing here imports `@inventory-data`.
//
// The package (@museumwnf/explore-data, inventory-app
// scripts/exporters/docs/explore-data-package.md) is one collection tree under
// the site root: the themes, the countries with their territories and
// locations, the itineraries. A location's members are the monuments, each
// standing for the Explore monument ids its membership keeps. The site
// records — banners, featured partnerships, the travel layer — are on the
// root, each scoped to the pages it shows on. The rules that read them are
// the analysis doc's (scripts/exporters/docs/explore-legacy-analysis.md).

const pkg = useDataPackage()

export const collections = entityRef('collections')
export const items = entityRef('items')
export const languageRecords = entityRef('languages')
export const partners = entityRef('partners')
const glossaryRecords = entityRef('glossary')

// ── Texts ────────────────────────────────────────────────────────────────
//
// A translation file is loaded once per language, and a page re-renders when
// it arrives: `loaded` is what a computed reading a text depends on.

const loaded = reactive(new Set())

export function loadTexts(entities, lang) {
  const codes = [...new Set([lang, 'en'])]
  return Promise.all(
    entities.flatMap((entity) =>
      codes.map(async (code) => {
        await pkg.loadTranslations(entity, code)
        loaded.add(`${entity}:${code}`)
      }),
    ),
  )
}

/** One record's own row in `lang`, nothing taken from English: legacy's monument texts. */
export function ownText(entity, id, lang) {
  loaded.has(`${entity}:${lang}`)
  // `pkg.tr` falls back to the whole English row by default: give the
  // language itself as the fallback, so a missing row stays missing.
  return pkg.tr(entity, id, lang, lang)
}

/**
 * One record's texts in `lang`, else its whole English row: the language
 * fallback is per record, never field by field (inventory principles).
 */
export function text(entity, id, lang) {
  loaded.has(`${entity}:${lang}`)
  loaded.has(`${entity}:en`)
  return pkg.tr(entity, id, lang, 'en')
}

/** A text's first `length` characters, as plain text: legacy cut its cards' and lists' texts so. */
// Legacy's texts reached its client as plain text, each line break written
// `<br/>` and a new line; its `truncate` cut that string at the last space
// before `chars` and added "...". The cut is taken here on that same form of
// the Markdown text, so it falls where legacy's fell (inventory-app#2424).
const LEGACY_BREAK = '<br/>\n'

/** `{ text, cut }`: the Markdown text cut as legacy cut it at `chars`, `cut` false when it fits. */
export function legacyCut(value, chars) {
  const markdown = String(value ?? '').replace(/\r\n/g, '\n').replace(/ {2,}\n/g, '\n').trim()
  const raw = markdown.split('\n').join(LEGACY_BREAK)
  if (raw.length <= chars) return { text: markdown, cut: false }
  const slice = `${raw.substring(0, raw.lastIndexOf(' ', chars))}...`
  return { text: slice.split(LEGACY_BREAK).join('\n'), cut: true }
}

/** The text as legacy printed it, its line breaks kept (`<br>`), inline Markdown rendered. */
export function legacyLines(markdown, options = {}) {
  return String(markdown ?? '').split('\n').map((line) => mdInline(line, options)).join('<br>\n')
}

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
/** Legacy's `subItineraryOrderRoman`: 1 → "I". */
export function roman(n) {
  let rest = n
  return ROMAN.reduce((out, [value, digits]) => {
    while (rest >= value) {
      out += digits
      rest -= value
    }
    return out
  }, '')
}

/** The languages among `codes` a collection has a description in: legacy's "Read in" list. */
export function describedLanguages(codes, id) {
  return codes.filter(
    (code) =>
      loaded.has(`collections:${code}`) &&
      String(pkg.translations('collections', code)[id]?.description ?? '').trim() !== '',
  )
}

/** The site's content languages, the collections' texts loading in each: what a "Read in" may offer. */
export function useContentLanguages() {
  const config = useSiteConfig()
  const codes = config.contentLanguages ?? config.languages ?? ['en']
  for (const code of codes) loadTexts(['collections'], code)
  return codes
}

/**
 * The collections a location's historical background reads, in legacy's
 * order (explore-api Location::getHistoricalBackground): the location's own
 * text, then the Travels locations whose introductions it names.
 */
export function backgroundSources(location) {
  if (location?.type !== 'location') return []
  return [location.id, ...relatedOf(location, 'historical_background').map((c) => c.id)]
}

export function excerpt(value, length) {
  const plain = mdStrip(value ?? '')
  return plain.length > length ? `${plain.slice(0, length).trimEnd()}...` : plain
}

/**
 * The site's languages a collection is translated in, for its "Read in"
 * buttons: every one of them is loaded, and a collection's page reads its
 * text in whichever the visitor picks.
 */
export function useCollectionLanguages(getCollection) {
  const config = useSiteConfig()
  const codes = config.contentLanguages ?? config.languages ?? ['en']
  for (const code of codes) loadTexts(['collections'], code)
  return computed(() => {
    const id = getCollection()?.id
    return codes.filter((code) => loaded.has(`collections:${code}`) && pkg.translations('collections', code)[id])
  })
}

/**
 * The glossary terms a text reaches, as legacy's DescriptionComponent marked
 * them in an itinerary's and a sub-itinerary's text: the terms the package
 * links the text to (its `glossary_ids`, the model's links), each with its
 * spellings in the language the text is read in. Returns the spelling list
 * the renderers take, and the popup legacy opened on a term. The route loads
 * the glossary's records (`meta.entities`); its texts load here, in the
 * language the text is read in.
 */
const glossaryById = computed(() => new Map((glossaryRecords.value ?? []).map((term) => [term.id, term])))
export function useTextGlossary(getGlossaryIds, getLanguage) {
  watch(getLanguage, (lang) => { if (lang) loadTexts(['glossary'], lang) }, { immediate: true })
  const terms = computed(() => {
    const lang = getLanguage()
    loaded.has(`glossary:${lang}`)
    return glossaryTermsFor({ glossary_ids: getGlossaryIds() ?? [] }, lang, {
      translations: pkg.translations,
      byId: glossaryById.value,
    })
  })
  const glossary = computed(() => glossaryEntries(terms.value))
  const { active, onClick, close } = useGlossaryPopup(terms)
  const activeHtml = computed(() => (active.value ? renderBlock(active.value.definition, { breaks: true }) : ''))
  return { glossary, active, onClick, close, activeHtml }
}

/** Loads the texts a page reads, in the site language and in English; `true` once both are in. */
export function useTexts(entities) {
  const { locale } = useI18n()
  watch(locale, (lang) => loadTexts(entities, lang), { immediate: true })
  return computed(() => entities.every((e) => loaded.has(`${e}:${locale.value}`) && loaded.has(`${e}:en`)))
}

// ── The tree ─────────────────────────────────────────────────────────────


export const tree = computed(() => {
  const list = collections.value ?? []
  const byId = new Map(list.map((c) => [c.id, c]))
  // The package lists siblings in their display order; the children keep it.
  const children = new Map()
  for (const collection of list) {
    if (!collection.parent_id || !byId.has(collection.parent_id)) continue
    if (!children.has(collection.parent_id)) children.set(collection.parent_id, [])
    children.get(collection.parent_id).push(collection)
  }
  const purpose = (p) => list.find((c) => c.purpose === p) ?? null
  return {
    byId,
    children,
    root: purpose('explore-root'),
    themesRoot: purpose('explore-themes-root'),
    countriesRoot: purpose('explore-countries-root'),
    itinerariesRoot: purpose('explore-itineraries-root'),
  }
})

export const childrenOf = (id) => tree.value.children.get(id) ?? []
export const collectionById = (id) => tree.value.byId.get(id) ?? null

/**
 * An Explore collection by the id legacy's addresses carried:
 * `exploreCollection('location', 337)`, through the site's fixed list of old
 * addresses (`config/legacy-paths.json`, frozen from explore-data 1.0.36; collection
 * ids are deterministic, so they survive re-imports), never a legacy key.
 */
export function exploreCollection(kind, id) {
  if (id == null) return null
  return collectionById(legacyPaths[kind]?.[String(id)]) ?? null
}

/** The six live themes, in legacy's order. */
export const themes = computed(() =>
  tree.value.themesRoot ? childrenOf(tree.value.themesRoot.id).filter((c) => c.type === 'theme') : [],
)

export const countries = computed(() =>
  tree.value.countriesRoot ? childrenOf(tree.value.countriesRoot.id) : [],
)

/** Explore's country collection for a country, by its ISO-3 id (`aut`). */
export function countryCollection(countryId) {
  return countries.value.find((c) => c.country_id === countryId) ?? null
}

/** The collections a collection links to, of one kind, by the package's `related` ids, in their order. */
export function relatedOf(collection, kind) {
  return (collection?.related?.[kind] ?? []).map((id) => collectionById(id)).filter(Boolean)
}

/**
 * A collection's name. A country is named as legacy named it, from the
 * countries' own names (`countries.json`), which Explore's country
 * collections do not always follow ("Türkiye", not "Turkey").
 */
export function title(collection, lang) {
  if (!collection) return ''
  if (collection.country_id && collection.parent_id === tree.value.countriesRoot?.id) {
    const name = text('countries', collection.country_id, lang).name
    if (name) return name.trim()
  }
  return text('collections', collection.id, lang).title || collection.internal_name
}

export const byTitle = (lang) => (a, b) => title(a, lang).localeCompare(title(b, lang), lang)

/** A place's level: a country, a territory (legacy's region) or a location. */
export function levelOf(collection) {
  if (collection?.type === 'region') return 'territory'
  if (collection?.type === 'location') return 'location'
  if (collection?.parent_id && collection.parent_id === tree.value.countriesRoot?.id) return 'country'
  return null
}

export function countryOf(collection) {
  let node = collection
  while (node && levelOf(node) !== 'country') node = collectionById(node.parent_id)
  return node
}

export function territoryOf(location) {
  const parent = collectionById(location?.parent_id)
  return parent?.type === 'region' ? parent : null
}

export function territoriesOf(country) {
  return childrenOf(country?.id).filter((c) => c.type === 'region')
}

/** Every location under a place: a country's own and its territories', or the location itself. */
export function locationsUnder(place) {
  if (!place) return []
  if (place.type === 'location') return [place]
  return childrenOf(place.id).flatMap((child) =>
    child.type === 'location' ? [child] : child.type === 'region' ? locationsUnder(child) : [],
  )
}

// ── Monuments ────────────────────────────────────────────────────────────
//
// A location's monuments come grouped in the package (`monuments`). Most are
// another database's record, some several records of one monument, some a
// complex with its parts; some are museums (`museum_ids`, partners). Legacy
// shows one of them as the monument and the others as its related content,
// by its API's rule (`monumentView`). Among the records, an Exhibition Trails
// (Travels) record comes first, then a Virtual Museum one, then Sharing
// History, then Explore's own.

const SOURCES = ['trails', 'virtualMuseum', 'sharingHistory', 'explore']

/**
 * Where a record comes from, as legacy names it: `trails`, `virtualMuseum`,
 * `sharingHistory` or `explore`, the package's `source`, with its rank in
 * that order.
 */
export function sourceOf(item) {
  const source = SOURCES.includes(item?.source) ? item.source : 'explore'
  return { rank: SOURCES.indexOf(source), source }
}

export const itemById = computed(() => new Map((items.value ?? []).map((i) => [i.id, i])))

const detailsByParent = computed(() => {
  const map = new Map()
  for (const item of items.value ?? []) {
    if (item.type !== 'detail' || !item.parent_id) continue
    if (!map.has(item.parent_id)) map.set(item.parent_id, [])
    map.get(item.parent_id).push(item)
  }
  return map
})

/** A record's details, legacy's "Special Features": items of their own, each pointing at it. */
export function detailsOf(item) {
  return detailsByParent.value.get(item?.id) ?? []
}

const monumentCache = new WeakMap()

/**
 * A location's monuments, as the package groups them (`monuments`,
 * inventory-app pass 10 M2): `{ location, main, related, parts, museumIds,
 * position }`. `main` is the record the monument is addressed by (a complex's
 * own record, else its first by source), `related` its other records (the
 * records of one monument recorded several times), `parts` a complex's parts
 * (a whole's stops); `museumIds` the partners whose building it is.
 */
export function monumentsOf(location) {
  if (!location) return []
  const lookup = itemById.value
  const cached = monumentCache.get(location)
  if (cached?.lookup === lookup) return cached.monuments
  const records = (ids) => (ids ?? []).map((id) => lookup.get(id)).filter(Boolean)
  const monuments = (location.monuments ?? [])
    .map((entry) => ({
      location,
      main: lookup.get(entry.main),
      related: records(entry.related),
      parts: records(entry.parts),
      museumIds: entry.museum_ids ?? [],
      position: entry.position ?? null,
    }))
    .filter((m) => m.main)
  monumentCache.set(location, { lookup, monuments })
  return monuments
}

/** The ids of a monument's records: its main record, then its related ones. */
export function recordIds(monument) {
  return monument ? [monument.main.id, ...monument.related.map((r) => r.id)] : []
}

/**
 * The monument of a location that holds a record: the one it leads or is
 * related content of, else the complex it is a part of.
 */
export function monumentHolding(itemId, location) {
  const monuments = monumentsOf(location)
  return (
    monuments.find((m) => recordIds(m).includes(itemId)) ??
    monuments.find((m) => m.parts.some((p) => p.id === itemId)) ??
    null
  )
}

const partnerById = computed(() => new Map((partners.value ?? []).map((p) => [p.id, p])))

/** The museums a monument is, as partners, in legacy's order. */
export function museumsOf(monument) {
  return (monument?.museumIds ?? []).map((id) => partnerById.value.get(id)).filter(Boolean)
}

/**
 * What a monument's page shows, by legacy's rule (its API's
 * `MonumentResource`, the analysis doc's "Legacy's record for a monument"):
 * `{ lead, related }`, each entry `{ kind, record }` — `kind` `record` for an
 * item, `explore` for Explore's own text about a record, `museum` for a
 * partner. The lead is the first of:
 * 1. Explore's own text, when it has a description;
 * 2. the first museum the monument is;
 * 3. the first of its records, by source, then in legacy's order within it;
 * 4. Explore's own record, without a description.
 * The related content is then one museum at most and the other records.
 * Explore's own record is never related content.
 */
export function monumentView(monument) {
  if (!monument) return { lead: null, related: [] }
  const all = [monument.main, ...monument.related]
  // Within a source, legacy takes Travels and Virtual Museum records by
  // English title, and Sharing History records in their numbers' order (its
  // title sort reads a field that model doesn't have): their MWNF reference
  // (`MO 021`), its digits compared as numbers.
  const order = (record) =>
    sourceOf(record).source === 'sharingHistory'
      ? String(record.mwnf_reference ?? '').replace(/\d+/g, (digits) => digits.padStart(8, '0'))
      : mdStrip(text('items', record.id, 'en').name ?? '')
  const within = (a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)
  const records = all
    .filter((record) => sourceOf(record).source !== 'explore')
    .sort((a, b) => sourceOf(a).rank - sourceOf(b).rank || within(a, b))
  const native = all.find((record) => sourceOf(record).source === 'explore') ?? null
  // A complex's parts, and a whole's stops, follow its records (inventory-app pass 10 M2).
  const parts = (monument.parts ?? []).map((record) => ({ kind: 'record', record }))
  const museums = museumsOf(monument)
  const exploreDescription = native
    ? text('items', native.id, 'en').description
    : text('items', monument.main.id, 'en').explore?.description

  const entries = (list, kind) => list.map((record) => ({ kind, record }))
  if (exploreDescription) {
    const lead = native ? { kind: 'record', record: native } : { kind: 'explore', record: monument.main }
    return { lead, related: [...entries(museums.slice(0, 1), 'museum'), ...entries(records, 'record'), ...parts] }
  }
  if (museums.length > 0) {
    return {
      lead: { kind: 'museum', record: museums[0] },
      related: [...entries(museums.slice(1, 2), 'museum'), ...entries(records, 'record'), ...parts],
    }
  }
  if (records.length > 0) {
    return { lead: { kind: 'record', record: records[0] }, related: [...entries(records.slice(1), 'record'), ...parts] }
  }
  // A complex whose own record is Explore's, without a description, and whose
  // records are all its parts (monument 1747): legacy led with the first of
  // them, by the same rule as records (inventory-app pass 10 M2).
  const leadable = (monument.parts ?? [])
    .filter((record) => sourceOf(record).source !== 'explore')
    .sort((a, b) => sourceOf(a).rank - sourceOf(b).rank || within(a, b))
  if (leadable.length > 0) {
    return { lead: { kind: 'record', record: leadable[0] }, related: entries(leadable.slice(1), 'record') }
  }
  return { lead: native ? { kind: 'record', record: native } : null, related: parts }
}

/** Explore's name for a monument, which is how legacy lists it; the record's own name where Explore has none. */
export function monumentName(monument, lang) {
  for (const record of [monument.main, ...monument.related]) {
    const name = text('items', record.id, lang).explore?.name || text('items', record.id, 'en').explore?.name
    if (name) return name.trim()
  }
  return text('items', monument.main.id, lang).name || monument.main.internal_name
}

/**
 * A monument's position, as the package gives it: its main record's, else
 * its first related record's with one (legacy's own, the importer wrote it
 * onto the records).
 */
export function positionOf(monument) {
  const geo = monument?.position
  if (!geo) return null
  return { lat: Number(geo.latitude), lng: Number(geo.longitude), zoom: zoomOf(geo.map_zoom) }
}


/** A collection's own position: a country's, a territory's or a location's. */
export function placePosition(collection) {
  if (collection?.latitude == null || collection?.longitude == null) return null
  return { lat: Number(collection.latitude), lng: Number(collection.longitude), zoom: zoomOf(collection.map_zoom) }
}

function zoomOf(value) {
  return value == null || value === '' ? null : Number(value)
}

export function findMonument(itemId, locationId) {
  const candidates = locationId
    ? [collectionById(locationId)]
    : (collections.value ?? []).filter((c) => c.type === 'location' && c.items?.some((m) => m.id === itemId))
  for (const location of candidates) {
    const hit = monumentsOf(location).find((m) => m.main.id === itemId)
    if (hit) return hit
  }
  return null
}

// ── What a page shows ────────────────────────────────────────────────────
//
// A page is reached by theme or by country. By theme, a place shows what is in
// the theme; by country, what carries the filter chosen, when there is one.

export function themeItemIds(theme) {
  return theme ? new Set((theme.items ?? []).map((m) => m.id)) : null
}

function records(monument) {
  return [monument.main, ...monument.related]
}

export function filtersOf(monument) {
  return [...new Set(records(monument).flatMap((r) => r.filters ?? []))]
}

/** `{ theme, filter }` → a predicate over monuments. */
export function monumentFilter({ theme, filter } = {}) {
  const inTheme = themeItemIds(theme)
  return (monument) =>
    (!inTheme || records(monument).some((r) => inTheme.has(r.id))) &&
    (!filter || filtersOf(monument).includes(filter))
}

export function shownMonuments(location, context = {}) {
  return monumentsOf(location).filter(monumentFilter(context))
}

/** The locations a place shows; with no theme and no filter, every one of them. */
export function shownLocations(place, context = {}) {
  const locations = locationsUnder(place)
  if (!context.theme && !context.filter) return locations
  return locations.filter((l) => shownMonuments(l, context).length > 0)
}

export function shownTerritories(country, context = {}) {
  return territoriesOf(country).filter((t) => shownLocations(t, context).length > 0)
}

const allTerritories = () => (collections.value ?? []).filter((c) => c.type === 'region')
const itineraryTerritoryIds = (itinerary) => itinerary?.related?.territory ?? []

/**
 * The territories the selection panel lists, as legacy's explore-api answers
 * them (inventory-app#2424); the panel draws its Territories step only when
 * there are some.
 *   theme path      `/territories?t&c`: the country's territories (every one,
 *                   with no country) linked to the theme (`regionsthemes`, the
 *                   territory's `related.theme`);
 *   country path    `/territories?c&f`: the country's territories, with a
 *                   filter those holding a location of that kind;
 *   itinerary path  `/itineraries/territories?c&i`: the country's territories
 *                   that have itineraries (`explore_itineraries_rel_territory`,
 *                   the itinerary's `related.territory`), the itinerary's own when
 *                   one is chosen.
 */
export function panelTerritories({ mode, theme = null, country = null, filter = null, itinerary = null }) {
  const pool = country ? territoriesOf(country) : allTerritories()
  if (mode === 'theme') {
    if (!theme) return pool
    return pool.filter((t) => (t.related?.theme ?? []).includes(theme.id))
  }
  if (mode === 'itinerary') {
    // Legacy's explore_itineraries holds the sub-itineraries too, and they
    // carry most of the links; a chosen itinerary answers for its own and its
    // sub-itineraries' (legacy's fallback, its `regionId` list).
    const records = itinerary
      ? [itinerary, ...childrenOf(itinerary.id)]
      : itinerariesUnder(tree.value.itinerariesRoot)
    const linked = new Set(records.flatMap(itineraryTerritoryIds))
    return pool.filter((t) => linked.has(t.id))
  }
  if (!filter) return pool
  return pool.filter((t) => locationsUnder(t).some((l) => monumentsOf(l).some((m) => filtersOf(m).includes(filter))))
}

/** The countries a theme covers (its `countries`, by ISO-3 id). */
export function themeCountries(theme) {
  return (theme?.countries ?? []).map(countryCollection).filter(Boolean)
}

/** The theme's own text about a country, in `lang`, English where it has none. */
export function themeCountryText(theme, country, lang) {
  const texts = text('collections', theme?.id, 'en').extra?.country_texts ?? []
  const ofCountry = texts.filter((t) => t.countryCollectionId === country?.id)
  return (ofCountry.find((t) => t.langId === lang) ?? ofCountry.find((t) => t.langId === 'en'))?.text ?? ''
}

/** The languages the theme's text about a country is written in: that page's "Read in". */
export function themeCountryLanguages(theme, country) {
  const texts = text('collections', theme?.id, 'en').extra?.country_texts ?? []
  return [...new Set(texts.filter((t) => t.countryCollectionId === country?.id).map((t) => t.langId))]
}

/**
 * A country's picture, its flag on legacy's tiles. A theme also carries
 * pictures of its own per country (`thematiccycle_country_pictures`), which
 * legacy never showed: the one there is a test card.
 */
export function countryPicture(country) {
  return country?.images?.[0]?.url ?? null
}

/** A theme's pictures, without the country pictures it also carries. */
export function themePictures(theme) {
  return (theme?.images ?? []).filter((i) => !/ country picture$/.test(i.alt_text ?? ''))
}

/**
 * Whether the home page marks a theme "NEW". Which themes are new is this
 * website's own choice, not inventory data (Pascal, 2026-10-20): the themes
 * listed in src/config/new-themes.json, by their package id. It starts as
 * legacy's set, the six its API flagged `newStatus`.
 */
const newThemeIds = new Set(newThemes.themes.map((theme) => theme.id))

export function isNewTheme(theme) {
  return newThemeIds.has(theme.id)
}

// ── Itineraries ──────────────────────────────────────────────────────────
//
// Under the itineraries root: the thematic itineraries (legacy's kind 4),
// each with its sub-itineraries, and the routes a location links to (kinds
// 1 to 3, "explore", "also not to be missed", "to know more"). Each keeps its
// kind and its order among its siblings in `extra.explore_itinerary`; its
// English translation's `extra` lists its locations in legacy's order. A
// sub-itinerary's members are its monuments' Travels records, each keeping
// the Explore monument it stands for and the location legacy files it under.

// Siblings come in the package's order, which is legacy's (inventory-app pass 1, S6).
const itineraryKind = (collection) => collection?.extra?.explore_itinerary?.type ?? null

/** The thematic itineraries, in legacy's order. */
export const itineraries = computed(() =>
  tree.value.itinerariesRoot
    ? childrenOf(tree.value.itinerariesRoot.id).filter((c) => itineraryKind(c) === '4')
    : [],
)

/** The routes a location links to. */
export const routes = computed(() =>
  tree.value.itinerariesRoot
    ? childrenOf(tree.value.itinerariesRoot.id).filter((c) => ['1', '2', '3'].includes(itineraryKind(c)))
    : [],
)

/** A route's kind, as legacy names the group it lists it in: `explore`, `notToBeMissed` or `toKnowMore`. */
export function routeKind(route) {
  return { 1: 'explore', 2: 'notToBeMissed', 3: 'toKnowMore' }[itineraryKind(route)] ?? null
}

export function subItinerariesOf(itinerary) {
  return childrenOf(itinerary?.id).filter((c) => itineraryKind(c) === '4')
}

export function isSubItinerary(collection) {
  return itineraryKind(collection) === '4' && itineraryKind(collectionById(collection.parent_id)) === '4'
}

/** A sub-itinerary's or a route's locations, in their order. */
export function itineraryLocations(itinerary) {
  return relatedOf(itinerary, 'location')
}

/** Every itinerary, sub-itinerary and route under the itineraries root. */
function itinerariesUnder(root) {
  return childrenOf(root?.id).flatMap((child) => [child, ...itinerariesUnder(child)])
}

/**
 * The countries an itinerary covers, as legacy's API names them: a thematic
 * itinerary's own list, a sub-itinerary's `countries`.
 */
export function itineraryCountries(itinerary) {
  // A thematic itinerary's own list is an instance-file setting, shipped by
  // country collection id (inventory-app G3 for its model home); a
  // sub-itinerary's are its `countries`.
  const own = itinerary?.extra?.explore_itinerary?.country_ids ?? []
  const found = own.length
    ? own.map(collectionById)
    : (itinerary?.countries ?? []).map(countryCollection)
  return [...new Set(found.filter(Boolean))]
}

/** The countries with thematic itineraries, by name. */
export function countriesWithItineraries(lang) {
  const seen = new Map()
  for (const itinerary of itineraries.value) {
    for (const country of itineraryCountries(itinerary)) seen.set(country.id, country)
  }
  return [...seen.values()].sort(byTitle(lang))
}

export function itinerariesIn(country) {
  return itineraries.value.filter((i) => itineraryCountries(i).some((c) => c.id === country?.id))
}

/** The monument holding a record: in this location if it has one, else in the first location that does. */
function monumentOfRecord(itemId, location) {
  const inLocation = location ? monumentHolding(itemId, location) : null
  if (inLocation) return inLocation
  for (const candidate of (collections.value ?? []).filter((c) => c.type === 'location')) {
    const hit = monumentHolding(itemId, candidate)
    if (hit) return hit
  }
  return null
}

/**
 * A sub-itinerary's or a route's monuments, in its order: all of them, or
 * those standing in one of its locations (each stop's `location_collection_id`).
 */
export function itineraryMonuments(itinerary, location = null) {
  const members = [...(itinerary?.items ?? [])]
    .filter((m) => !location || m.location_collection_id === location.id)
    // The ranks are distinct within a location (inventory-app pass 8, D8):
    // the importer settled legacy's one tie, so no tie-break is needed here.
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
  const seen = new Set()
  const monuments = []
  for (const member of members) {
    const place = location ?? collectionById(member.location_collection_id)
    const monument = monumentOfRecord(member.id, place)
    const key = monument ? `${monument.location.id}|${monument.main.id}` : null
    if (monument && !seen.has(key)) {
      seen.add(key)
      monuments.push(monument)
    }
  }
  return monuments
}

/**
 * An itinerary's picture: a thematic itinerary's own; for a sub-itinerary,
 * none of its own, so, as legacy's API does, one of its first location's
 * monuments'.
 */
export function itineraryPicture(itinerary) {
  const own = itinerary?.images?.[0]?.url
  if (own) return own
  const [first] = itineraryLocations(itinerary)
  const [monument] = first ? itineraryMonuments(itinerary, first) : []
  return monument?.main.images?.[0]?.url ?? null
}

/** The sub-itineraries a monument is on. */
export function itinerariesOf(monument) {
  if (!monument) return []
  const parents = itineraries.value.flatMap((itinerary) => subItinerariesOf(itinerary))
  const ids = new Set([...recordIds(monument), ...monument.parts.map((p) => p.id)])
  return parents.filter((sub) => (sub.items ?? []).some((m) => ids.has(m.id)))
}

export function itineraryLink(itinerary) {
  return { name: 'itinerary', params: { id: itinerary.id } }
}

export function subItineraryLink(sub, location = null) {
  return { name: 'sub-itinerary', params: { id: sub.id }, query: location ? { location: queryValue(location.id) } : {} }
}

export function routeLink(route) {
  return { name: 'route', params: { id: route.id } }
}

export function itinerariesLink(country, territory = null) {
  return { name: 'itineraries', params: { id: country.id }, query: territory ? { territory: territory.id } : {} }
}

/** The itineraries of a territory (`explore_itineraries_rel_territory`), among `list`. */
export function itinerariesOfTerritory(list, territory) {
  if (!territory) return list
  return list.filter((i) => [i, ...childrenOf(i.id)].some((r) => itineraryTerritoryIds(r).includes(territory.id)))
}

/**
 * Where a country's list of itineraries pins an itinerary: at the first
 * location of its first sub-itinerary (of the territory, when one is chosen),
 * as legacy's ItineraryCountryItineraryResource placed it.
 */
export function itineraryListPosition(itinerary, territory = null) {
  const sub = subItinerariesOf(itinerary).find((s) => !territory || itineraryTerritoryIds(s).includes(territory.id))
  return sub ? placePosition(itineraryLocations(sub)[0]) : null
}

// ── Site records ─────────────────────────────────────────────────────────

export const siteRecords = computed(() => tree.value.root?.extra ?? {})

/**
 * A value of a map keyed by language id, in `lang`, English where it has none:
 * the package keys a site record's texts by language id (`eng`), and the
 * site speaks codes (`en`).
 */
export function byLanguage(values, lang) {
  const id = (languageRecords.value ?? []).find((l) => l.code === lang)?.id
  return (id && values?.[id]) || values?.eng || null
}

export function recordTexts(record, lang) {
  return byLanguage(record?.texts, lang) ?? {}
}

const LEVELS = {
  theme: 'themes',
  country: 'countries',
  territory: 'territories',
  location: 'locations',
  monument: 'monuments',
  itinerary: 'itineraries',
}

/**
 * Whether a site record's scope names this page: its list for the page's
 * level holds the page's collection id (`scope_ids`). A monument is named by
 * the item that leads it (inventory-app pass 10 M2, G5): `id` is then the
 * ids of the monument's records, any of which the list may name.
 */
export function scoped(record, level, id) {
  if (level === 'monument') {
    const own = Array.isArray(id) ? id : [id]
    return (record?.scope_ids?.monuments ?? []).some((named) => own.includes(named))
  }
  return (record?.scope_ids?.[LEVELS[level]] ?? []).includes(id)
}

/**
 * The travel layer on one page. Monument pages show no Travel Book and no
 * Tour, whatever their scope (the analysis doc's "Site records"). A country
 * reached by a theme (`themeId`, its collection id) shows only the Travel Books
 * scoped to that theme too, as legacy's CountryResource asked for them
 * (`getBooksUsingCountryIds($country, $theme)`); its Tours stay the country's.
 */
export function travelFor(level, id, themeId = null) {
  const travel = siteRecords.value.explore_travel ?? {}
  const pick = (list) => (list ?? []).filter((r) => scoped(r, level, id))
  const byOrder = (a, b) => (a.order ?? a.id) - (b.order ?? b.id)
  const books = level === 'country' && themeId != null
    ? pick(travel.books).filter((r) => scoped(r, 'theme', themeId))
    : pick(travel.books)
  return {
    books: level === 'monument' ? [] : books,
    tours: level === 'monument' ? [] : pick(travel.tours),
    accommodations: pick(travel.accommodations).sort(byOrder),
    guidedVisits: pick(travel.guided_visits).sort(byOrder),
    usefulWebsites: pick(travel.useful_websites).sort(byOrder),
  }
}

/**
 * An itinerary's local team, as legacy's API gave it with every text of the
 * itinerary (ExploreItinerary::getDescription): its own, in the first language
 * that has one, else its parent itinerary's, the same way. English is read
 * first; `codes` are the other languages whose texts are loaded.
 */
export function localTeamOf(itinerary, codes = []) {
  const languages = [...new Set(['en', ...codes])]
  for (const record of [itinerary, collectionById(itinerary?.parent_id)]) {
    if (!record) continue
    for (const code of languages) {
      const team = ownText('collections', record.id, code).extra?.local_team
      if (team) return team
    }
  }
  return ''
}

/**
 * The records of the monuments an itinerary holds: its own and its
 * sub-itineraries' (legacy's `getMonumentsAsString`,
 * explore_itineraries_rel_monuments of the itinerary and of its children),
 * each stop with its monument's records and parts.
 */
export function itineraryMonumentIds(itinerary) {
  const ids = new Set()
  for (const record of [itinerary, ...childrenOf(itinerary?.id)]) {
    for (const member of record?.items ?? []) {
      ids.add(member.id)
      const monument = monumentOfRecord(member.id, collectionById(member.location_collection_id))
      for (const id of monument ? [...recordIds(monument), ...monument.parts.map((p) => p.id)] : []) ids.add(id)
    }
  }
  return ids
}

/**
 * The Travel Books and Tours of an itinerary, a sub-itinerary or a route:
 * those scoped to any monument it holds, as legacy's ExploreItinerary did
 * (`getTravelBook`/`getTour` by monument ids), each once.
 */
export function travelForItinerary(itinerary) {
  const monuments = itineraryMonumentIds(itinerary)
  const travel = siteRecords.value.explore_travel ?? {}
  const pick = (list) => (list ?? []).filter((r) => (r.scope_ids?.monuments ?? []).some((id) => monuments.has(id)))
  return { books: pick(travel.books), tours: pick(travel.tours) }
}

/**
 * The featured partnerships a page shows: on the home page those marked for
 * it; elsewhere, those of the theme being explored and those scoped to the
 * page itself.
 */
export function partnershipsFor({ home = false, theme = null, level = null, id = null } = {}) {
  const all = siteRecords.value.explore_home?.featured_partnerships ?? []
  return all.filter(
    (p) =>
      (home && p.home) ||
      (theme && scoped(p, 'theme', theme.id)) ||
      (level && scoped(p, level, id)),
  )
}

/**
 * The featured partnerships under "Make Your Selection", as legacy's
 * SideNavigation gathered them (inventory-app#2424): those scoped to each step
 * of the path the panel shows — the theme, the country, the territory, the
 * itinerary, the location, in that order — each partnership once.
 */
export function pathPartnerships({ theme = null, country = null, territory = null, itinerary = null, location = null } = {}) {
  const all = siteRecords.value.explore_home?.featured_partnerships ?? []
  const steps = [
    ['theme', theme],
    ['country', country],
    ['territory', territory],
    ['itinerary', itinerary],
    ['location', location],
  ].filter(([, record]) => record)
  const seen = new Set()
  const out = []
  for (const [level, record] of steps) {
    for (const p of all.filter((x) => scoped(x, level, record.id))) {
      if (!seen.has(p.id)) out.push(p)
      seen.add(p.id)
    }
  }
  return out
}

// ── Search: legacy's "MWNF Database Search" ─────────────────────────────────

// explore-api's SearchController (inventory-app#2424) searched four tables,
// each record a result of its own: Explore's monuments, then the Virtual
// Museum's, Sharing History's and the Exhibition Trails' monuments that are
// tied to an Explore monument (`exploremonument_vm` and the like) — the very
// records this package holds. A record matched when its English text holds
// the term, and had to have a picture; the results ran by the number of times
// the term appears (compared as text, as legacy's sort did), then by name,
// twenty-four a page.
export const SEARCH_PAGE_SIZE = 24
// Legacy searched the four databases' monuments: a record of type monument,
// labelled by its source.
const SEARCH_ORIGINS = { explore: 'explore', virtualMuseum: 'virtual-museum', sharingHistory: 'sharing-history', trails: 'trails' }

function searchText(texts) {
  return Object.entries(texts ?? {})
    .filter(([key, value]) => key !== 'explore' && (typeof value === 'string' || Array.isArray(value)))
    .map(([, value]) => [value].flat().filter((v) => typeof v === 'string').join(' '))
    .join(' ')
    .toLowerCase()
}

/** Where each record is shown in Explore: its location and its monument there. */
const recordPlaces = computed(() => {
  const places = new Map()
  for (const location of (collections.value ?? []).filter((c) => c.type === 'location')) {
    for (const member of location.items ?? []) {
      if (!places.has(member.id)) places.set(member.id, location)
    }
  }
  return places
})

/**
 * Legacy's search results for `query`: `{ record, origin, name, location,
 * country, project, from, monument }`, sorted as legacy sorted them.
 */
export function searchRecords(query) {
  const term = String(query ?? '').trim().toLowerCase()
  if (!term) return []
  const english = pkg.translations('items', 'en')
  const manifest = pkg.manifest ?? {}
  const hits = []
  for (const record of items.value ?? []) {
    const origin = record.type === 'monument' ? SEARCH_ORIGINS[sourceOf(record).source] : undefined
    if (!origin || !(record.images?.length > 0)) continue
    const texts = english[record.id]
    const place = () => {
      const location = recordPlaces.value.get(record.id) ?? null
      const monument = location ? monumentsOf(location).find((m) => [m.main, ...m.related].some((r) => r.id === record.id)) ?? null : null
      return { location, country: location ? countryOf(location) : null, monument }
    }
    // Explore's own text about a record of another database (its `explore`
    // row) was a record of its own in legacy's search, an "Explore" result
    // beside the record's: legacy searched the Explore monuments' texts that
    // have a description.
    const own = texts?.explore
    if (origin !== 'explore' && String(own?.description ?? '').trim()) {
      const ownHaystack = searchText(own)
      const ownCount = ownHaystack.split(term).length - 1
      if (ownCount > 0) {
        hits.push({
          record,
          origin: 'explore',
          key: `${ownCount}-${ownHaystack}`,
          name: String(own.name ?? texts?.name ?? record.internal_name ?? '').trim(),
          date: '',
          project: '',
          ...place(),
        })
      }
    }
    const haystack = searchText(texts)
    const count = haystack.split(term).length - 1
    if (count === 0) continue
    // Legacy named an Explore record's project by the source word itself
    // (SearchPage); a trail record's project is its own, like any record's.
    const project = origin === 'explore' ? '' : (manifest.projects?.[record.project_id]?.name?.en ?? '')
    hits.push({
      record,
      origin,
      key: `${count}-${haystack}`,
      name: String(texts?.name ?? record.internal_name ?? '').trim(),
      date: String(texts?.dates ?? '').trim(),
      project,
      ...place(),
    })
  }
  return hits.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : a.name.toLowerCase().localeCompare(b.name.toLowerCase())))
}

/**
 * Where a result opens: Explore's own and the trails' records on Explore's
 * monument page, as legacy linked them; the others on their home site's item
 * page (the project's `home_site`), our sites standing in for legacy's.
 */
export function searchResultLink(hit) {
  if (hit.origin === 'explore' || hit.origin === 'trails') return hit.monument ? { to: monumentLink(hit.monument) } : null
  const home = pkg.manifest?.projects?.[hit.record.project_id]?.home_site
  return home ? { href: siblingSiteUrl(home, `/item/${hit.record.id}`) } : null
}

// One banner per visit, drawn from the active ones, as legacy drew one per request.
let bannerIndex = null

export const banner = computed(() => {
  const list = siteRecords.value.explore_home?.banners ?? []
  if (list.length === 0) return null
  bannerIndex ??= Math.floor(Math.random() * list.length)
  return list[bannerIndex % list.length]
})

// ── Routes ───────────────────────────────────────────────────────────────

const placeRoute = { country: 'country', territory: 'territory', location: 'location' }

/**
 * The page of a place, keeping the theme or the filter it is explored by,
 * and, for a location, the territory it was reached through: legacy's path
 * named the territory only when the visitor had chosen it (`…/tr-8/l-337`).
 */
export function placeLink(place, { theme = null, filter = null, territory = null } = {}) {
  const query = {}
  if (theme) query.theme = queryValue(theme.id)
  if (filter) query.filter = filter
  if (territory && levelOf(place) === 'location') query.territory = queryValue(territory.id)
  return { name: placeRoute[levelOf(place)], params: { id: place.id }, query }
}

export function themeLink(theme) {
  return { name: 'theme', params: { id: theme.id } }
}

/** A monument's page, keeping the theme, the territory, the sub-itinerary or the route it is explored by. */
export function monumentLink(monument, { theme = null, territory = null, sub = null, route = null } = {}) {
  // Each filter names its collection by short id (ADR 009, B3).
  const query = { location: queryValue(monument.location.id) }
  if (theme) query.theme = queryValue(theme.id)
  if (territory) query.territory = queryValue(territory.id)
  if (sub) query.itinerary = queryValue(sub.id)
  if (route) query.route = queryValue(route.id)
  return { name: 'monument', params: { id: monument.main.id }, query }
}

/** The territory an address names for a location (`?territory=`), when it is the location's own. */
export function pathTerritory(location, id) {
  const territory = territoryOf(location)
  return territory && typeof id === 'string' && territory.id === id ? territory : null
}

/**
 * Legacy's addresses: `/themes/t-1/c-es/tr-8/l-337/m-557/lan-en`,
 * `/countries/c-es/f-3/l-337/r-113/m-557` and
 * `/itineraries/c-pt/i-97/si-100/m-557`, each segment named by its prefix. The
 * deepest one names the page; the theme and the language travel along. A
 * filter's legacy id has no counterpart in the package, so it is dropped.
 */
export async function resolveLegacyPath(path, section = null) {
  await loadEntities(['collections', 'items', 'languages'])
  const parts = {}
  for (const segment of String(path ?? '').split('/')) {
    const match = /^(lan|tr|si|t|c|f|l|r|m|i)-(.+)$/.exec(segment)
    if (match) parts[match[1]] = match[2]
  }
  const theme = parts.t ? exploreCollection('thematiccycle', parts.t) : null
  const query = {}
  if (theme) query.theme = theme.id
  // The language a monument's texts are read in (MonumentPage `?lan=`).
  if (parts.lan) query.lan = parts.lan
  const sub = parts.si ? exploreCollection('itinerary', parts.si) : null
  const route = parts.r ? exploreCollection('itinerary', parts.r) : null
  const along = sub ?? route
  // An old monument number names the record that leads the monument (the
  // fixed list's `monument`, inventory-app pass 10 M2).
  const record = parts.m ? (legacyPaths.monument?.[parts.m] ?? null) : null
  if (record && along) {
    const places = [...new Set((along.items ?? []).map((m) => m.location_collection_id).filter(Boolean))]
    const monument = places.map((id) => monumentHolding(record, collectionById(id))).find(Boolean) ?? null
    if (monument) {
      const context = sub ? { itinerary: sub.id } : { route: route.id }
      return {
        name: 'monument',
        params: { id: monument.main.id },
        query: { ...query, location: monument.location.id, ...context },
      }
    }
  }
  if (sub) return { name: 'sub-itinerary', params: { id: sub.id }, query }
  if (route) return { name: 'route', params: { id: route.id }, query }
  const itinerary = parts.i ? exploreCollection('itinerary', parts.i) : null
  if (itinerary) return { name: 'itinerary', params: { id: itinerary.id }, query }
  if (section === 'itineraries' && parts.c) {
    const country = exploreCollection('country', parts.c)
    const territory = parts.tr ? exploreCollection('region', parts.tr) : null
    if (territory) query.territory = territory.id
    if (country) return { name: 'itineraries', params: { id: country.id }, query }
  }
  const location = parts.l ? exploreCollection('location', parts.l) : null
  // A location reached through its territory keeps it, in the panel and the trail.
  const throughTerritory = location && parts.tr ? pathTerritory(location, exploreCollection('region', parts.tr)?.id) : null
  if (throughTerritory) query.territory = throughTerritory.id
  if (record && location) {
    const monument = monumentHolding(record, location)
    if (monument) return { name: 'monument', params: { id: monument.main.id }, query: { ...query, location: location.id } }
  }
  const place = location
    ?? (parts.tr ? exploreCollection('region', parts.tr) : null)
    ?? (parts.c ? exploreCollection('country', parts.c) : null)
  if (place) return { name: placeRoute[levelOf(place)], params: { id: place.id }, query }
  if (theme) return { name: 'theme', params: { id: theme.id }, query: {} }
  return null
}
