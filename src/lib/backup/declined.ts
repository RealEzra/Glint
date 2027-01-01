/** The newest backup that the person didn't want back. Apart from ownBackups.ts, which needs all the stores. */
const DECLINED_KEY = "glint_backup_declined";

export const readDeclined = () => Number(localStorage.getItem(DECLINED_KEY)) || 0;
export function declineBackup(createdAt: number) {
  try {
    localStorage.setItem(DECLINED_KEY, String(createdAt));
  } catch {
    // Then it asks again next time
  }
}
