import { escapeHtml } from '../booking.js'
import { icon } from './art.js'
import { featurePrint, featureSample } from './feature-art.js'
import { featureGroups, type FeatureGroup } from './features.js'

const guides: Record<string, [string, string]> = {
  mcp: ['/docs/mcp', 'Set up MCP'],
  api: ['/docs/api', 'Read the API docs'],
  'inline-embed': ['/products/booking/website-embeds', 'See every embed'],
  looks: ['/products/booking/page-design', 'See all 20 designs'],
  'contract-automation': ['/products/contract-signing/nda-after-booking', 'See how it works'],
  'signing-certificate': ['/products/contract-signing/audit-trail', 'See what it records'],
  'on-your-mac': ['/products/note-taker/private-mac-transcription', 'See what goes online'],
  'in-person': ['/products/note-taker/in-person-meetings', 'Recording a room'],
}

function guide(id: string, linked: (path: string) => boolean) {
  const entry = guides[id]
  return entry && linked(entry[0]) ? `<a class="ft-guide" href="${entry[0]}">${entry[1]}${icon('arrow', 15)}</a>` : ''
}

function index(featureGroups: FeatureGroup[]) {
  return `<aside class="ft-side" aria-label="Find a feature">
    <div class="ft-search" hidden>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5" stroke-linecap="round"/>
      </svg>
      <input type="search" aria-label="Search features" placeholder="Search features" autocomplete="off" aria-controls="ft-list">
      <button type="button" aria-label="Clear search" hidden>${icon('close', 18)}</button>
    </div>
    <div class="ft-jump" hidden>
      <select aria-label="Jump to a category">
        <option value="">Categories</option>
        ${featureGroups.map(g => `<option value="${g.id}">${g.title}</option>`).join('')}
      </select>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <path d="M3 5h.5M9 5h12M3 12h.5M9 12h12M3 19h.5M9 19h12"/>
      </svg>
    </div>
    <nav aria-label="Feature categories" class="ft-nav">
      ${featureGroups.map(g => `<a href="#${g.id}">${featurePrint(g.print, 'nav')}${g.title}<span>${g.features.length}</span></a>`).join('')}
    </nav>
  </aside>`
}

export interface FeatureListOptions {
  groups?: FeatureGroup[]
  note?: string
  /** False for a page that isn't out yet, so nothing links to it. */
  linked?: (path: string) => boolean
}

/** Every feature of 1 product, server-rendered with all deep-link targets. */
export function featureList(opts: FeatureListOptions = {}): string {
  const { groups = featureGroups, note = 'Every plan includes all of them.', linked = () => true } = opts
  const count = groups.reduce((total, group) => total + group.features.length, 0)
  return `<section id="features" aria-labelledby="features-title">
      <div class="ft-mast">
        <div>
          <h2 id="features-title">All ${count} features</h2>
          <p>${note}</p>
          <button type="button" class="ft-expand" aria-controls="ft-list" hidden>Expand all</button>
        </div>
        <div class="ft-collection">
          ${groups.map(g => `<a href="#${g.id}" aria-label="${g.title}" data-caption="${g.title}">${featurePrint(g.print, 'mast')}</a>`).join('')}
        </div>
      </div>
      <div class="ft-body">
        ${index(groups)}
        <div id="ft-list">
          <div class="ft-results" role="status" aria-live="polite"></div>
          <button type="button" class="ft-reset" hidden>Show all features</button>
          ${groups.map((g, groupIndex) => `<section class="ft-chapter" id="${g.id}" aria-labelledby="group-${g.id}">
            <h2 id="group-${g.id}">${featurePrint(g.print, 'list')}${g.title}</h2>
            ${g.features.map((f, index) => `<article id="feature-${f.id}" data-feature="${f.id}">
              <details${index === 0 ? ' open' : ''}>
                <summary><h3>${escapeHtml(f.title)}</h3></summary>
                <div class="ft-description">
                  <div><p>${escapeHtml(f.copy)}</p>${guide(f.id, linked)}</div>
                  ${featureSample(f.id)}
                </div>
                <a class="ft-permalink" href="#feature-${f.id}" aria-label="Link to ${escapeHtml(f.title)}">${icon('link', 16)}</a>
              </details>
            </article>`).join('')}
            ${groupIndex < groups.length - 1 ? `<a class="ft-later" href="#${groups[groupIndex + 1]!.id}" hidden>Next · ${groups[groupIndex + 1]!.title}${icon('right', 18)}</a>` : ''}
          </section>`).join('')}
        </div>
      </div>
    </section>`
}
