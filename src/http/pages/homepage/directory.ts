import { escapeHtml } from '../booking.js'
import { icon } from './art.js'
import { featurePrint } from './feature-art.js'
import { featureCount, featureGroups } from './features.js'

const guides: Record<string, [string, string]> = {
  mcp: ['/docs/mcp', 'Set up MCP'],
  api: ['/docs/api', 'Read the API docs'],
  'inline-embed': ['/products/booking/website-embeds', 'See every embed'],
  looks: ['/products/booking/page-design', 'See all 20 designs'],
}

function guide(id: string) {
  const entry = guides[id]
  return entry ? `<a class="ft-guide" href="${entry[0]}">${entry[1]}${icon('arrow', 15)}</a>` : ''
}

function index() {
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
      ${featureGroups.map(g => `<a href="#${g.id}">${g.title}<span>${g.features.length}</span></a>`).join('')}
    </nav>
  </aside>`
}

/** Every feature, server-rendered with all deep-link targets; part of /products/booking. */
export function featureList(): string {
  return `<section id="features" aria-labelledby="features-title">
      <div class="ft-mast">
        <div>
          <h2 id="features-title">All ${featureCount} features</h2>
          <p>Every plan includes all of them.</p>
        </div>
        <div class="ft-collection">
          ${featureGroups.map(g => `<a href="#${g.id}" aria-label="${g.title}" data-caption="${g.title}">${featurePrint(g.id, 'mast')}</a>`).join('')}
        </div>
      </div>
      <div class="ft-body">
        ${index()}
        <div id="ft-list">
          <div class="ft-results" role="status" aria-live="polite"></div>
          <button type="button" class="ft-reset" hidden>Show all features</button>
          ${featureGroups.map(g => `<section class="ft-chapter" id="${g.id}" aria-labelledby="group-${g.id}">
            <h2 id="group-${g.id}">${featurePrint(g.id, 'list')}${g.title}</h2>
            ${g.features.map(f => `<article id="feature-${f.id}" data-feature="${f.id}">
              <h3><a href="#feature-${f.id}">${escapeHtml(f.title)}${icon('link', 16)}</a></h3>
              <div><p>${escapeHtml(f.copy)}</p>${guide(f.id)}</div>
            </article>`).join('')}
          </section>`).join('')}
        </div>
      </div>
    </section>`
}
