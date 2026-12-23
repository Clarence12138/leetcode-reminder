/** chrome.storage.local 里的一个值：读取时总是经过 normalize，损坏或缺失都回到默认值。 */
export interface StoredValue<T> {
  readonly read: () => Promise<T>;
  readonly write: (value: T) => Promise<void>;
  readonly subscribe: (listener: (value: T) => void) => () => void;
}

export function createStoredValue<T>(key: string, normalize: (value: unknown) => T): StoredValue<T> {
  return {
    read: async () => normalize((await chromeStorage()?.local?.get(key))?.[key]),
    write: async (value) => { await chromeStorage()?.local?.set({ [key]: value }); },
    subscribe: (listener) => {
      const events = chromeStorage()?.onChanged;
      if (!events) return () => undefined;
      const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
        const change = area === 'local' ? changes[key] : undefined;
        if (change) listener(normalize(change.newValue));
      };
      events.addListener(onChanged);
      return () => events.removeListener(onChanged);
    },
  };
}

function chromeStorage(): Partial<typeof chrome.storage> | undefined {
  return (globalThis as { chrome?: Partial<typeof chrome> }).chrome?.storage;
}
