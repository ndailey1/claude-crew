// The "running its own copy of Claude" banner. The reason a build gives when it isn't on macOS is
// normal there and nothing the user can act on, so it never shows a banner.
export const NOT_MAC_REASON = 'The installed-Claude check runs on macOS only.'

export const CLAUDE_BANNER_KEY = 'crew.claudeBannerDismissed'

// The reason to show in the banner, or null when there is nothing to tell the user.
export function bannerReason(reason: string | null): string | null {
  return reason && reason !== NOT_MAC_REASON ? reason : null
}

// Whether the banner shows: there is a reason worth showing, and it isn't the one the user
// dismissed. A different reason shows again.
export function showBanner(reason: string | null, dismissed: string | null): string | null {
  const r = bannerReason(reason)
  return r && r !== dismissed ? r : null
}
