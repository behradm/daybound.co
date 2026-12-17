/**
 * Built-in backgrounds live on this origin. Ids are stable by position, so
 * append new items; never reorder. A saved value is only used for lookup.
 */
const PHOTO_NAMES = ['Caldera', 'Regatta', 'Monument', 'Haze', 'Lago', 'Gallery', 'Fern', 'After hours', 'Swell', 'Last light']
const VIDEO_NAMES = ['Bloom', 'Lagoon', 'Nocturne', 'Halo', 'Iris']

export interface LookMedia {
  id: string
  name: string
  kind: 'photo' | 'video'
  /** The photo itself, or a still to show before and instead of playback. */
  poster: string
  video: string | null
}

function collection(kind: LookMedia['kind'], names: string[]): LookMedia[] {
  return names.map((name, i) => {
    const id = `${kind}-${String(i + 1).padStart(2, '0')}`
    const path = `/daybound/library/${id}`
    return { id, name, kind, poster: `${path}.webp`, video: kind === 'video' ? `${path}.mp4` : null }
  })
}

export const LOOK_MEDIA: readonly LookMedia[] = [...collection('photo', PHOTO_NAMES), ...collection('video', VIDEO_NAMES)]

export function lookMedia(value: unknown): LookMedia | null {
  return LOOK_MEDIA.find((item) => item.id === value) ?? null
}

export const LOOK_MEDIA_ERROR = 'Choose a photo or video from the library.'

/** An explicit empty value restores the underlying upload, colour or theme. */
export function lookMediaFromForm(value: unknown):
  | { ok: true; patch: { bookingMedia: string | null } }
  | { ok: false; error: string } {
  if (value === '') return { ok: true, patch: { bookingMedia: null } }
  const item = lookMedia(value)
  if (!item) return { ok: false, error: LOOK_MEDIA_ERROR }
  return { ok: true, patch: { bookingMedia: item.id } }
}
