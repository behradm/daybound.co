export type Product = 'booking' | 'signing' | 'notes'
export type LiveProducts = Record<Product, boolean>

/** What a page's body may depend on. `brand` is already HTML-escaped. */
export interface SiteContext {
  brand: string
  baseUrl: string
  /** Where "Start 14-day trial" leads. */
  trialPath: string
  live: LiveProducts
  /** A prompt between 2 sections: start a trial, or hear when the product is live. */
  banner: (title: string, text: string) => string
}

export interface SitePage {
  path: string
  /** The <title>, without the brand. */
  title: string
  description: string
  h1: string
  /** Plain text under the heading: the answer to what the reader asked. */
  lede: string
  /** The name used in menus and links. */
  label: string
  kind: 'product' | 'capability' | 'solution' | 'compare' | 'guide' | 'pricing'
  product: Product
  /** True for a page that goes out on its product's launch day. */
  withLaunch?: boolean
  /** Paths for "Read next". Waiting pages are left out. */
  related: string[]
  faq?: Array<[question: string, answer: string]>
  /** Where the facts about other companies were read, on CHECKED. */
  sources?: Array<[label: string, url: string]>
  /** Extra stylesheet or script files under /daybound/. */
  css?: string[]
  js?: string[]
  /** The searchable list of the product's features follows the body. */
  directory?: boolean
  body: (c: SiteContext) => string
  /** After the feature list and before the questions. */
  more?: (c: SiteContext) => string
  /** The prompt at the end of the page. */
  closing?: [title: string, text: string]
}
