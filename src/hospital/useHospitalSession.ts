/* Session + snapshot state for the hospital layer.
   The token lives in localStorage (hospital.token); the SERVER re-derives the
   role from the signed token on every request — this hook only mirrors it
   for display. Snapshot = public hospital data cached for directory views
   and the offline local engine. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getToken, hospitalApi, setToken } from './api';
import type { HospitalUser, Snapshot } from './types';

export function useHospitalSession() {
  const [user, setUser] = useState<HospitalUser | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [apiOnline, setApiOnline] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const snapshotRef = useRef<Snapshot | null>(null);
  snapshotRef.current = snapshot;
  const userRef = useRef<HospitalUser | null>(null);
  userRef.current = user;

  const refreshSnapshot = useCallback(async () => {
    try {
      const snap = await hospitalApi.snapshot();
      setSnapshot(snap);
      setApiOnline(true);
      return snap;
    } catch {
      setApiOnline(false);
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshSnapshot();
      if (getToken()) {
        try {
          const me = await hospitalApi.me();
          if (!cancelled) setUser(me.user);
        } catch {
          setToken(null);
          if (!cancelled) setUser(null);
        }
      }
      if (!cancelled) setSessionReady(true);
    })();
    return () => { cancelled = true; };
  }, [refreshSnapshot]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await hospitalApi.login(email, password);
    setToken(r.token);
    setUser(r.user);
    void refreshSnapshot();
    return r.user;
  }, [refreshSnapshot]);

  const logout = useCallback(async () => {
    await hospitalApi.logout();
    setToken(null);
    setUser(null);
  }, []);

  return { user, userRef, snapshot, snapshotRef, apiOnline, sessionReady, login, logout, refreshSnapshot, setUser };
}
