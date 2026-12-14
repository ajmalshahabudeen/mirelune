import AsyncStorage from '@react-native-async-storage/async-storage';
import { createJSONStorage, type PersistStorage } from 'zustand/middleware';
import { shallow } from 'zustand/shallow';

// Zustand calls setItem for every set(), including scan progress and player ticks.
// Compare the selected fields before JSON encoding, and keep frequent history edits
// separate from the much larger library snapshot.
export function changedStorage<T extends object>(separate: (keyof T)[] = []): PersistStorage<T> {
  const storage = createJSONStorage<Partial<T>>(() => AsyncStorage)!;
  let previous: Partial<T> | undefined;
  let previousHistory: Partial<T> | undefined;
  return {
    async getItem(name) {
      const [main, history] = await Promise.all([
        storage.getItem(name),
        separate.length ? storage.getItem(name + '-history') : null,
      ]);
      if (!main) return null;
      previous = main.state;
      previousHistory = history?.state;
      return { ...main, state: { ...main.state, ...history?.state } as T };
    },
    async setItem(name, { state, version }) {
      const main: Partial<T> = { ...state };
      const history: Partial<T> = {};
      for (const key of separate) {
        history[key] = state[key];
        delete main[key];
      }
      const writes = [];
      if (!shallow(previous, main)) {
        previous = main;
        writes.push(storage.setItem(name, { state: main, version }));
      }
      if (separate.length && !shallow(previousHistory, history)) {
        previousHistory = history;
        writes.push(storage.setItem(name + '-history', { state: history, version }));
      }
      try {
        await Promise.all(writes);
      } catch (error) {
        previous = previousHistory = undefined;
        throw error;
      }
    },
    async removeItem(name) {
      previous = previousHistory = undefined;
      await storage.removeItem(name);
      if (separate.length) await storage.removeItem(name + '-history');
    },
  };
}
