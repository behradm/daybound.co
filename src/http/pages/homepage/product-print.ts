import { icon } from './art.js'
import type { Product } from '../site/types.js'

/** Decorative prints, with the signing field in the editor's own colours. */
const artwork: Record<Product, string> = {
  booking: `<rect x="34" y="16" width="132" height="124" rx="18" fill="white"/>
    <path d="M58 14v15m84-15v15" stroke="#151512" stroke-width="7" stroke-linecap="round"/>
    <path d="M34 43h132" stroke="#e2e1de"/>
    <path d="M53 62h94M53 82h94M53 102h94M53 122h94" stroke="#d7d6d3" stroke-width="8" stroke-linecap="round" stroke-dasharray="0 15.6"/>
    <g class="st-tick"><circle cx="115" cy="82" r="16" fill="#141412"/>
    <path d="m108 82 5 5 9-10" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>`,
  signing: `<path d="M55 8h73l27 27v102q0 10-10 10H55q-10 0-10-10V18Q45 8 55 8" fill="white"/>
    <path d="M128 8v18q0 9 9 9h18" fill="#e2e1de"/>
    <path d="M62 34h36" stroke="#141412" stroke-width="7" stroke-linecap="round"/>
    <path d="M62 56h75M62 68h75M62 80h47" stroke="#dbdad7" stroke-width="4" stroke-linecap="round"/>
    <rect x="60" y="96" width="80" height="34" rx="4" stroke="#6943ed" fill="#efedff"/>
    <path class="st-script" d="M69 121c17-8 36-25 23-19s-19 31 1 14 0 15 13 0 1 11 13-1q4-3 11-2"
      fill="none" stroke="#151512" stroke-width="2.6" stroke-linecap="round" pathLength="1"/>`,
  notes: `<rect x="12" y="27" width="176" height="102" rx="19" fill="white"/>
    <g class="st-sound" stroke-linecap="round" stroke-width="5" stroke="#5d2af0">
      <path d="M30 65v6m28-22v38m28-26v14m28-18v22m28-33v44m28-26v8"/>
      <path d="M37 60v16m28-16v16m28-19v22m28-33v44m28-36v28"/>
      <path d="M44 56v24m28-11v-2m28-17v36m28-31v26m28-20v14"/>
      <path d="M51 46v44m28-28v12m28-27v42m28-29v16m28-17v18"/>
    </g>
    <path d="M32 108h136" stroke="#e2e1de" stroke-width="4" stroke-linecap="round"/>
    <path d="M32 108h57" stroke="#151512" stroke-width="4" stroke-linecap="round"/>
    <circle cx="89" cy="108" r="5" fill="#151512"/>`,
}

export function productPrint(product: Product): string {
  return `<span class="st-print st-${product}" aria-hidden="true">
    <svg viewBox="0 0 200 155">${artwork[product]}</svg>
    <span>${icon('arrow', 19)}</span>
  </span>`
}
