/** Glint's four-pointed star, in a box of 24 by 24. */
export const STAR_PATH = "M12 0c.9 7.6 3.5 10.9 12 12-8.5 1.1-11.1 4.4-12 12-.9-7.6-3.5-10.9-12-12C8.5 10.9 11.1 7.6 12 0Z";

/** Whether stars fly out of the heart: it was just pressed for this song, and now the song is a favorite. */
export const heartShines = (pressedFor: string | null, song: string | undefined, saved: boolean) => saved && pressedFor !== null && pressedFor === song;
