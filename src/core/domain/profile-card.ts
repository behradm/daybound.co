/** Personal profile cards. Only these IDs can select a layout or photo frame. */
export const PROFILE_DESCRIPTION_MAX = 400
/** The longest name, job title or company a profile keeps. */
export const PROFILE_FIELD_MAX = 120
export const PROFILE_CARDS = ['studio', 'folio', 'editorial', 'portrait', 'minimal'] as const
export const AVATAR_SHAPES = ['circle', 'rounded', 'square', 'arch', 'portrait'] as const

export type ProfileCard = (typeof PROFILE_CARDS)[number]
export type AvatarShape = (typeof AVATAR_SHAPES)[number]

export const PROFILE_DEFAULTS = {
  profileDescription: null,
  profileCard: PROFILE_CARDS[0],
  avatarShape: AVATAR_SHAPES[0],
} as const

export interface ProfileCardFields {
  /** Plain text, kept separate from the event's description and welcome note. */
  profileDescription?: string | null
  profileCard?: ProfileCard
  avatarShape?: AvatarShape
}

/** Omitted fields are left alone, including posts from older clients. */
export function profileCardChanges(input: {
  profileDescription?: unknown
  profileCard?: unknown
  avatarShape?: unknown
}): { patch: ProfileCardFields; errors: Record<string, string> } {
  const patch: ProfileCardFields = {}
  const errors: Record<string, string> = {}
  if (input.profileDescription !== undefined) {
    if (typeof input.profileDescription !== 'string') {
      errors['profile_description'] = 'Enter a plain text description'
    } else {
      const description = input.profileDescription.replace(/\r\n?/g, '\n').trim()
      if (description.length > PROFILE_DESCRIPTION_MAX) {
        errors['profile_description'] = `Must be ${PROFILE_DESCRIPTION_MAX} characters or fewer`
      }
      patch.profileDescription = description || null
    }
  }
  if (input.profileCard !== undefined) {
    const card = PROFILE_CARDS.find((id) => id === input.profileCard)
    if (card) patch.profileCard = card
    else errors['profile_card'] = 'Choose a profile card'
  }
  if (input.avatarShape !== undefined) {
    const shape = AVATAR_SHAPES.find((id) => id === input.avatarShape)
    if (shape) patch.avatarShape = shape
    else errors['avatar_shape'] = 'Choose a photo shape'
  }
  return { patch, errors }
}
