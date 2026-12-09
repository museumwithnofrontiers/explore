import {
  mwnfLinks, offeredLanguages, sectionMeta, useDataPackage,
} from '@museumwnf/viewer-core'
import { TextPageView } from '@museumwnf/viewer-layout/views'
import SiteShell from './SiteShell.vue'
import ExploreHome from './views/ExploreHome.vue'
import ItinerariesPage from './views/ItinerariesPage.vue'
import ItineraryPage from './views/ItineraryPage.vue'
import MonumentPage from './views/MonumentPage.vue'
import PlacePage from './views/PlacePage.vue'
import SearchPage from './views/SearchPage.vue'
import SubItineraryPage from './views/SubItineraryPage.vue'
import ThemePage from './views/ThemePage.vue'
import { bannerImage, chrome } from './composables/chrome.js'
import { banner, collectionById, resolveLegacyPath, title } from './composables/explore.js'
import { QUERY_COLLECTIONS, queryCollectionId } from './composables/queryRefs.js'

// The whole declaration of Explore with MWNF. Before it mounts, the website
// reads nothing from its package but the manifest: the languages it offers,
// their labels and its name come from `manifest.site`, and every record is
// loaded by the route that reads it. Nothing else in `src/` imports
// `@inventory-data`.
//
// The package (@museumwnf/explore-data, inventory-app
// scripts/exporters/docs/explore-data-package.md) is Explore's collection tree:
// themes, countries with their territories and locations, and the monuments
// the locations hold. The pages are this website's own (src/views), made of
// viewer-layout's blocks; `composables/explore.js` holds the rules legacy
// applied, from the inventory-app analysis doc.

const { manifest } = useDataPackage()

// The languages the package declares for the site, kept where the items
// carry them: the ones a text may be read in, through its own "Read in".
// Legacy's interface was English only (inventory-app#2424), so the site
// itself is offered in English alone.
const contentLanguages = offeredLanguages()

// Every route names the section it belongs to and the entities its view
// reads. Every page shows the banner and the partnerships, which live on the
// collection tree's root, so every route reads the collections.
const meta = sectionMeta(['collections', 'languages'])

// ADR 009: a page names its record by reference (`<slug>-<short id>`; the
// router hands the view the full UUID). A place, a theme, an itinerary and a
// route are collections, named by their title; a monument is an item.
const COLLECTION_REF = { id: { entity: 'collections', name: 'title' } }
const MONUMENT_REF = { id: 'items' }

const back = { label: 'core.action.back', to: { name: 'home' } }
const textPage = (body) => ({ spec: { body, back } })

// The Explore root's title: legacy's dictionary word `explore_mwnf`.
const siteName = manifest.site?.names?.en ?? ''

export default {
  // The dataset package this website renders. Must match the alias in
  // vite.config.js and the dependency in package.json.
  datasetPackage: '@museumwnf/explore-data',

  siteName,

  // Where the site is deployed: a link to a legacy MWNF site that has a new
  // one goes to its sibling here (viewer-core's toNewSite, inventory-app#2482).
  site: { origin: 'https://museumwithnofrontiers.github.io/explore' },

  features: {
    // No generic entity pages: those routes expose the data package's shape
    // rather than the site's.
    entities: [],
  },

  languages: ['en'],
  contentLanguages,

  shell: SiteShell,

  // The menu is legacy's green bar, the three ways into the site; the
  // header's links are legacy's own pages. The footer is legacy's, the
  // website's own (components/ExploreFooter.vue).
  navigation: {
    links: [
      { section: 'themes', label: 'explore.nav.byTheme', to: { name: 'home', hash: '#explore-by-theme' } },
      { section: 'countries', label: 'explore.nav.byCountry', to: { name: 'home', hash: '#explore-by-country' } },
      {
        section: 'itineraries',
        label: 'explore.nav.byItinerary',
        to: { name: 'home', hash: '#explore-by-itinerary' },
      },
    ],
    headerLinks: [
      { label: 'explore.nav.whatsNew', to: { name: 'new' } },
      { label: 'core.nav.about', to: { name: 'about' } },
      { label: 'core.nav.credits', to: { name: 'credits' } },
      { label: 'explore.nav.getInvolved', to: { name: 'get-involved' } },
    ],
  },

  // Legacy's banner, on every page: one of the home banners drawn per visit,
  // from this repository's copies (composables/chrome.js), "Explore" and the
  // leitmotif over it, and what it shows as its caption.
  banner: {
    variant: 'strip',
    image: () => bannerImage(banner.value?.image) ?? '',
    title: 'explore.banner.title',
    subtitle: 'explore.home.leitmotif',
    caption: ({ locale }) => {
      const shown = banner.value
      if (!shown) return ''
      return {
        name: shown.name ?? '',
        // The banner's place, by the package's resolved ids (`targets`).
        location: title(collectionById(shown.targets?.location), locale),
        country: title(collectionById(shown.targets?.country), locale),
      }
    },
  },

  // The site's own chrome files (composables/chrome.js); the header mark is
  // legacy's Explore logo, linking home.
  chrome,
  brand: { logo: 'explorelogo_wide.png', alt: 'explore.identity.title' },

  links: mwnfLinks,

  // The route map. A record is addressed by its reference; the way it is
  // explored — the theme, the filter, the location a monument is seen
  // from — travels in the query, each record there by its short id
  // (`queryRefs`, read back with `queryCollectionId`).
  queryRefs: QUERY_COLLECTIONS,
  extraViews: [
    {
      path: '/',
      name: 'home',
      component: ExploreHome,
      meta: meta('home'),
    },
    {
      path: '/theme/:id',
      name: 'theme',
      component: ThemePage,
      props: true,
      meta: { ...meta('themes'), refs: COLLECTION_REF },
    },
    {
      path: '/country/:id',
      name: 'country',
      component: PlacePage,
      props: true,
      meta: { ...meta('explore', 'items'), refs: COLLECTION_REF },
    },
    {
      path: '/territory/:id',
      name: 'territory',
      component: PlacePage,
      props: true,
      meta: { ...meta('explore', 'items'), refs: COLLECTION_REF },
    },
    {
      path: '/location/:id',
      name: 'location',
      component: PlacePage,
      props: true,
      meta: { ...meta('explore', 'items'), refs: COLLECTION_REF },
    },
    {
      path: '/monument/:id',
      name: 'monument',
      component: MonumentPage,
      props: true,
      // The partners: the museums some monuments are, whose texts legacy shows.
      meta: { ...meta('explore', 'items', 'partners'), refs: MONUMENT_REF },
    },
    // The itineraries: a country's list, a thematic itinerary, a
    // sub-itinerary; and a location's routes, drawn as sub-itineraries are.
    {
      // Not `/itineraries/…`: that is legacy's address space, resolved below.
      path: '/country/:id/itineraries',
      name: 'itineraries',
      component: ItinerariesPage,
      // `?territory=`: legacy's itineraries of one territory (`/itineraries/c-…/tr-…`).
      props: (route) => ({ id: route.params.id, territory: queryCollectionId(route, 'territory') ?? '' }),
      meta: { ...meta('itineraries'), refs: COLLECTION_REF },
    },
    {
      path: '/itinerary/:id',
      name: 'itinerary',
      component: ItineraryPage,
      props: true,
      // The glossary: the terms legacy marked in an itinerary's text.
      meta: { ...meta('itineraries', 'items', 'glossary'), refs: COLLECTION_REF },
    },
    {
      path: '/sub-itinerary/:id',
      name: 'sub-itinerary',
      component: SubItineraryPage,
      props: (route) => ({ id: route.params.id, kind: 'sub-itinerary' }),
      meta: { ...meta('itineraries', 'items', 'glossary'), refs: COLLECTION_REF },
    },
    {
      path: '/route/:id',
      name: 'route',
      component: SubItineraryPage,
      props: (route) => ({ id: route.params.id, kind: 'route' }),
      meta: { ...meta('explore', 'items', 'glossary'), refs: COLLECTION_REF },
    },
    { path: '/about', name: 'about', component: TextPageView, props: textPage('explore.about.body'), meta: meta('about') },
    { path: '/credits', name: 'credits', component: TextPageView, props: textPage('explore.credits.body'), meta: meta('credits') },
    {
      path: '/get-involved',
      name: 'get-involved',
      component: TextPageView,
      props: textPage('explore.getInvolved.body'),
      meta: meta('get-involved'),
    },
    {
      path: '/important-information',
      name: 'important-information',
      component: TextPageView,
      props: textPage('explore.importantInformation.body'),
      meta: meta('important-information'),
    },
    { path: '/new', name: 'new', component: TextPageView, props: textPage('explore.whatsNew.body'), meta: meta('new') },
    {
      // Legacy's search results, `/search/mwnf?q=` or `/search/google?q=` (inventory-app#2424).
      path: '/search/:type(mwnf|google)',
      name: 'search',
      component: SearchPage,
      props: true,
      meta: meta('search', 'items'),
    },
  ],

  // Legacy's addresses — `/themes/t-1/c-es/l-337/m-557/lan-en`,
  // `/countries/c-es/l-337`, `/itineraries/c-pt/i-97/si-100` — each resolving
  // onto the page it names.
  legacyRoutes: [
    { path: '/themes/:path(.*)', resolve: (params) => resolveLegacyPath(params.path) },
    { path: '/countries/:path(.*)', resolve: (params) => resolveLegacyPath(params.path) },
    { path: '/itineraries/:path(.*)', resolve: (params) => resolveLegacyPath(params.path, 'itineraries') },
  ],
}
