import { RELEASES_URL, detectOs, orderedDownloads } from './downloads'

// Fills the download cards, system of the visitor first. Without JavaScript the page still has the
// plain "all downloads" link.
const list = document.getElementById('downloads')
if (list) {
  list.replaceChildren(
    ...orderedDownloads(detectOs(navigator.userAgent)).map((d, i) => {
      const a = document.createElement('a')
      a.className = i === 0 ? 'card primary' : 'card'
      a.href = RELEASES_URL
      const name = document.createElement('strong')
      name.textContent = `Download for ${d.label}`
      const files = document.createElement('span')
      files.textContent = d.files
      a.append(name, files)
      return a
    }),
  )
}
