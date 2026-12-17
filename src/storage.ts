/** Browser storage that keeps working when the browser blocks it, just without remembering. */
function createStore(open: () => Storage) {
  const memory = new Map<string, string>();
  return {
    get(key: string): string | null {
      try {
        return open().getItem(key);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    set(key: string, value: string): void {
      memory.set(key, value);
      try {
        open().setItem(key, value);
      } catch {
        // Blocked or full: the copy in memory lasts until the page closes.
      }
    },
  };
}

export const tabStore = createStore(() => sessionStorage);
export const deviceStore = createStore(() => localStorage);
