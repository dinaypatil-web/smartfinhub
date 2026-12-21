import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { supabase } from '@/db/supabase';
import type { User } from '@supabase/supabase-js';
import type { Profile } from '@/types/types';
import { profileApi } from '@/db/api';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const userIdRef = useRef<string | null>(null);

  const setStableUser = useCallback((nextUser: User | null) => {
    setUser((prev) => {
      if (prev && nextUser && prev.id === nextUser.id && prev.email === nextUser.email) {
        userIdRef.current = prev.id;
        return prev;
      }
      userIdRef.current = nextUser?.id ?? null;
      return nextUser;
    });
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      try {
        const userProfile = await profileApi.getProfile(user.id);
        setProfile((prev) => {
          if (
            prev &&
            userProfile &&
            prev.id === userProfile.id &&
            prev.default_currency === userProfile.default_currency &&
            prev.default_country === userProfile.default_country &&
            prev.email === userProfile.email &&
            prev.phone === userProfile.phone
          ) {
            return prev;
          }
          return userProfile;
        });
      } catch (error) {
        console.error('Error fetching profile:', error);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setStableUser(session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setStableUser(session?.user ?? null);
      if (!session?.user) {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [setStableUser]);

  useEffect(() => {
    if (user?.id) {
      refreshProfile();
    }
  }, [user?.id, refreshProfile]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setStableUser(null);
    setProfile(null);
  }, [setStableUser]);

  const value = useMemo(
    () => ({ user, profile, loading, signOut, refreshProfile }),
    [user, profile, loading, signOut, refreshProfile]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
