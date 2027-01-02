/** The line that starts Soloist by hand, for the terminal of this system. The key comes from a variable, so it isn't on the screen. */
export function startCommand({ program, deviceName, address, windows }: { program: string; deviceName: string; address: string; windows: boolean }): string {
  // Between single quotes, both leave everything as it is
  const quote = (text: string) => `'${text.replace(/'/g, windows ? "''" : "'\\''")}'`;
  const start = /^[\w./:\\-]+$/.test(program) ? program : `${windows ? "& " : ""}${quote(program)}`;
  const key = windows ? "$env:SOLOIST_API_KEY" : '"$SOLOIST_API_KEY"';
  return `${start} --device-name ${quote(deviceName)} --api-key ${key} --ws ${address}`;
}
