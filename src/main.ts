import year from './data/year-2026.json'
import { HarbourChart } from './chart'
import { groupParcels, yearStats, type Year } from './lib/stats'
import { parseOrders } from './lib/parse'

const data = year as Year
const parcels = groupParcels(data.parcels)
const stats = yearStats(data.parcels)
const nf = new Intl.NumberFormat('en-GB')
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const milesEl = $('miles')
const plotting = $('plotting')
const cartouche = $('cartouche')
const title = $('title')
title.setAttribute('aria-label', `${nf.format(stats.miles)} miles of curtain poles and holdbacks, posted from my workshop in Whitstable in 2026.`)

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).has('still')

const chart = new HarbourChart({
  canvas: $<HTMLCanvasElement>('chart'),
  home: data.home,
  parcels,
  duration: 16,
  safeArea: () => {
    if (window.matchMedia('(max-width: 760px)').matches) return null
    const r = cartouche.getBoundingClientRect()
    return { left: r.left, bottom: 0, width: r.width, height: r.height }
  },
  onTick: ({ shown, current, date, miles, done }) => {
    if (done) {
      milesEl.textContent = nf.format(stats.miles)
      plotting.textContent = `${stats.parcels} parcels, ${stats.items} pieces, ${stats.countries.length} countries.`
      return
    }
    milesEl.textContent = nf.format(Math.round(miles))
    if (date) {
      const where = current ? `, to ${current.town}` : ''
      plotting.textContent = `${longDate(date)}${where}. Parcel ${shown.length} of ${stats.parcels}.`
    }
  },
})

if (reduced) chart.showFinished()
else chart.play()
$('replay').addEventListener('click', () => {
  reduced ? chart.showFinished() : chart.play()
})

// Notes on this chart: the year's facts, worked out from the parcels.
const f = stats.furthest!
const kinds = new Map<string, number>()
for (const l of data.parcels) kinds.set(l.kind, (kinds.get(l.kind) ?? 0) + l.quantity)
const ledger: [string, string][] = [
  ['Furthest', `${f.town}, ${regionName(f)} ${nf.format(Math.round(f.miles!))} miles away.`],
  ['Most made', [...kinds].map(([k, n]) => `${n} ${k}s`).join(' and ') + `, ${stats.poleMetres} metres of pole in all.`],
  ['Busiest day', `${longDate(stats.busiestDay!.date)}, ${stats.busiestDay!.parcels} parcels.`],
  ['Countries', stats.countries.map((c) => `${c} ${parcels.filter((p) => p.country === c).length}`).join(', ') + '.'],
]
$('ledger').innerHTML = ledger.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')

const months = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
const full = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const sound = $('soundings')
sound.setAttribute('aria-label', 'Parcels per month: ' + stats.byMonth.map((n, i) => `${full[i]} ${n}`).join(', '))
sound.innerHTML = stats.byMonth
  .map((n, i) => `<span class="month"><i>${n}</i><b>${months[i]}</b></span>`)
  .join('')

function regionName(p: { region: string; country: string }) {
  return p.country === 'United States' ? `${p.region},` : `${p.country},`
}
function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}

// Chart your own shop: read the file here and show exactly what is kept.
const input = $<HTMLInputElement>('file')
const drop = $('drop')
const result = $('result')
input.addEventListener('change', () => input.files?.[0] && readFile(input.files[0]))
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('over')
})
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  const file = e.dataTransfer?.files[0]
  if (file) readFile(file)
})

async function readFile(file: File) {
  if (file.size > 5_000_000) {
    result.innerHTML = `<p class="error">That file is over 5 MB. Export one year of orders and try again.</p>`
    return
  }
  try {
    const { parcels: rows, skipped } = parseOrders(await file.text())
    const head = rows.slice(0, 6)
    result.innerHTML = `
      <p><strong>${nf.format(rows.length)} order lines found.</strong>${skipped ? ` ${skipped} had no date or country and were left out.` : ''} This is everything that is kept:</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Town</th><th>County or state</th><th>Country</th><th>Item</th><th>Qty</th></tr></thead>
        <tbody>${head.map((r) => `<tr><td>${r.date}</td><td>${escapeHtml(r.town)}</td><td>${escapeHtml(r.region)}</td><td>${escapeHtml(r.country)}</td><td>${escapeHtml(r.item.slice(0, 48))}</td><td>${r.quantity}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="next">That is the whole of what would be kept. Plotting it as your own chart is the next step.</p>`
  } catch (e) {
    result.innerHTML = `<p class="error">${escapeHtml(e instanceof Error ? e.message : 'That file could not be read.')} Check it is the orders export, saved as CSV.</p>`
  }
}

if (import.meta.env.DEV) Object.assign(window, { __chart: chart })
