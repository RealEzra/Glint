/** The same cover from Spotify at 640 px, instead of 64 or 300. Other links stay as they are. */
export function largeSpotifyCover(url: string): string {
  return url.replace(/(\/image\/ab67616d0000)(4851|1e02)/, "$1b273");
}
