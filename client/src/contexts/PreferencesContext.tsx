import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  clearAllLocalData,
  clearAllRoomSessions,
  getLastRoomSession,
  loadPreferences,
  savePreferences,
  type StoredRoomSession,
  type UserPreferences,
} from '../utils/storage';
import { playUiSound, setAmbientRoomHum } from '../utils/sounds';

interface PreferencesContextValue {
  prefs: UserPreferences;
  updatePrefs: (patch: Partial<UserPreferences>) => void;
  playSound: (type: 'click' | 'join' | 'ready' | 'reaction' | 'countdown' | 'enter' | 'message') => void;
  lastRoom: StoredRoomSession | null;
  refreshLastRoom: () => void;
  clearRooms: () => void;
  resetAllData: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [lastRoom, setLastRoom] = useState<StoredRoomSession | null>(() => getLastRoomSession());

  useEffect(() => {
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    setAmbientRoomHum(prefs.ambientSound);
    return () => {
      setAmbientRoomHum(false);
    };
  }, [prefs.ambientSound]);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const playSound = useCallback(
    (type: 'click' | 'join' | 'ready' | 'reaction' | 'countdown' | 'enter' | 'message') => {
      playUiSound(type, prefs.uiSounds);
    },
    [prefs.uiSounds]
  );

  const refreshLastRoom = useCallback(() => {
    setLastRoom(getLastRoomSession());
  }, []);

  const clearRooms = useCallback(() => {
    clearAllRoomSessions();
    setLastRoom(null);
  }, []);

  const resetAllData = useCallback(() => {
    clearAllLocalData();
    setPrefs(loadPreferences());
    setLastRoom(null);
    setAmbientRoomHum(false);
  }, []);

  return (
    <PreferencesContext.Provider
      value={{ prefs, updatePrefs, playSound, lastRoom, refreshLastRoom, clearRooms, resetAllData }}
    >
      {children}
    </PreferencesContext.Provider>
  );
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider');
  return ctx;
}
