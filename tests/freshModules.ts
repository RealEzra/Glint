/**
 * All test files run in one process, and the stores keep the first player they make. A file that needs a player of its own
 * calls this before it imports them, and once more at the end, so the next file doesn't get its stand-ins.
 */
export function forgetModules() {
  for (const path of Object.keys(require.cache)) {
    if (/[\\/]src[\\/]/.test(path) && !/[\\/]node_modules[\\/]/.test(path)) delete require.cache[path];
  }
}
