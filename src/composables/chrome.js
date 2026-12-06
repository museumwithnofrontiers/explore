import { chromePicture } from '@museumwnf/viewer-layout'

// The website's chrome files (inventory-app#2233, decision D7): legacy
// Explore's own, kept in this repository under theme/assets/ rather than on
// the legacy media server. viewer-layout's map of them (README, "Site
// chrome"), keyed by the path after `theme/assets/`: the two logos at the
// root, and under `chrome/` every home banner, at the legacy path the package
// names (`explore/banners/homebanners/<n>.jpg`). A path with no file here
// shows nothing, never the legacy server's copy.
export const chrome = import.meta.glob('../../theme/assets/**/*.{jpg,jpeg,png,gif,svg}', {
  eager: true,
  query: '?url',
  import: 'default',
})

/** A home banner's picture, by the package's legacy path. */
export function bannerImage(path) {
  return chromePicture(chrome, path)
}

/**
 * A travel record's picture (a tour's, a book's cover), by the size and the
 * legacy path the package names (`travels/37/120.jpg`, `books/3/en/31/book/2.jpg`):
 * legacy's files, kept in this repository under theme/assets/chrome/<size>/
 * (inventory-app pass 8, D4). A path with no file here shows nothing, never
 * the legacy server's copy.
 */
export function travelPicture(path, size) {
  return typeof path === 'string' && path !== '' ? (chrome[`../../theme/assets/chrome/${size}/${path}`] ?? null) : null
}

// The featured partnerships' logos are this website's content, not inventory
// data (Pascal, 2026-10-20): legacy's files, kept in src/assets/partnerships/
// under the partnership's legacy id.
const partnershipLogos = import.meta.glob('../assets/partnerships/*.jpg', { eager: true, import: 'default' })

/** A featured partnership's logo, by its legacy id. */
export function partnershipLogo(id) {
  return partnershipLogos[`../assets/partnerships/${id}.jpg`] ?? null
}
