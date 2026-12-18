import type { EventType, Team, User } from '../../core/domain/types.js'
import { tintedPreset } from '../../core/domain/art-tint.js'
import { backgroundImageUrl, lookOf } from '../../core/domain/booking-look.js'
import { lookMedia } from '../../core/domain/look-media.js'
import { lookArtCss, lookFont } from '../../core/domain/look-presets.js'
import { lookFontFaces } from '../look-render.js'
import { avatarHtml, escapeHtml, logoHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'

/**
 * A compact draft for the editor. Template content is inert until selected,
 * so only one owner's artwork and fonts load. Never autoplay a video here.
 */
export function eventPreview(user: User, teams: Team[], event?: EventType): string {
  const identity = (team: Team | null) => {
    const look = lookOf(team ?? user)
    const image = lookMedia(look?.media)?.poster ?? backgroundImageUrl(look?.backgroundImageKey)
    const preset = tintedPreset(look)
    const font = lookFont(look?.font) ?? lookFont(preset?.font)
    // Only catalogue values, checked colours and validated local URLs enter CSS.
    const art = image ? `.ev-art{background:url("${image}") center/cover}`
      : look?.background ? `.ev-art{background:${look.background}}`
      : preset ? `.ev-art{--k:${preset.art.tileK}px}` + lookArtCss(preset, '.ev-art')
      : ''
    const type = font ? lookFontFaces(font) +
      `.ev-event h2{font-family:${font.display};font-weight:${font.displayWeight};letter-spacing:${font.tracking}}` : ''
    const name = team ? (team.showName === false ? 'Your team' : team.name) : user.name.trim() || user.slug
    const key = event?.logoKey ?? (team ? look?.logoKey : null)
    const shape = event?.logoKey ? event.logoShape ?? 'circle' : team ? 'natural' : user.avatarShape ?? 'circle'
    const logo = key
      ? logoHtml({ key, shape: event?.logoKey ? event.logoShape : 'natural', name, size: 52, alt: '' })
      : avatarHtml({ key: team ? null : user.avatarKey, name, size: 52, alt: '' })
    return `<template data-preview-owner="${escapeHtml(team?.id ?? '')}" data-prefix="${escapeHtml(team?.slug ?? user.slug)}">
      <style>${art}${type}</style>
      <div class="ev-art" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="ev-host" data-shape="${escapeHtml(shape)}">${logo}<span>${escapeHtml(name)}</span></div>
    </template>`
  }

  return `<details class="ev-preview" open hidden>
    <summary>Event preview ${appIcon('next', 18)}</summary>
    ${identity(null)}
    ${teams.map(identity).join('')}
    <div class="ev-paper">
      <div data-identity></div>
      <div class="ev-event">
        <h2 data-title></h2>
        <div class="ev-info">
          <span>${appIcon('availability', 17)}<span data-length></span></span>
          <span>${appIcon('globe', 17)}<span data-location></span></span>
        </div>
        <p data-description></p>
      </div>
    </div>
  </details>`
}
