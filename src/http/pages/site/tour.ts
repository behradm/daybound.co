import { table } from './blocks.js'

/** Every stop works independently. Wide screens can pin the examples together. */
export function tour(...stops: string[]): string {
  return `<div class="st-tour">${stops.join('\n')}</div>`
}

export function stop(scene: string, title: string, ...content: string[]): string {
  return `<section class="st-stop">
    <div class="st-words"><h2>${title}</h2><div class="st-copy">${content.join('\n')}</div></div>
    <div class="st-plate">${scene}</div>
  </section>`
}

export function reference(...args: Parameters<typeof table>): string {
  return `<details class="st-reference"><summary>${args[0]}</summary>${table(...args)}</details>`
}
