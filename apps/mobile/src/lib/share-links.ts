/**
 * Share links on the phone (Milestone 11a, slice 6). The web address comes from
 * EXPO_PUBLIC_WEB_URL (public, fixed at build time); without it, no link can be made, and the app
 * says so instead of showing a link that leads nowhere.
 */
export const shareWebUrl: string | null = process.env.EXPO_PUBLIC_WEB_URL?.trim() || null;

/**
 * The link a candidate shares. The token goes in the fragment, which browsers never send to a
 * server: it is a secret and must never be logged or sent anywhere else.
 */
export function shareUrl(webUrl: string, token: string): string {
  return `${webUrl.replace(/\/+$/, "")}/passport#${token}`;
}
