/**
 * Hybrid Authentication Context
 * 
 * Combines Auth0 (for social login) with Supabase (for database)
 * - Auth0 handles: Google Sign-in, Apple Sign-in, authentication tokens
 * - Supabase handles: Database operations, user profiles, RLS policies
 * - Encryption: Initializes client-side encryption key on login
 */

import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import { supabase } from '@/db/supabase';
import type { Profile } from '@/types/types';
import { profileApi } from '@/db/api';
import { useToast } from '@/hooks/use-toast';
import { isAuth0Configured } from '@/config/auth0';
import { useEncryption } from './EncryptionContext';

interface HybridAuthContextType {
  // User info
  user: any | null;
  profile: Profile | null;
  loading: boolean;
  
  // Auth0 methods
  loginWithGoogle: () => Promise<void>;
  loginWithApple: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  
  // Common methods
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  
  // Auth provider info
  authProvider: 'auth0' | 'supabase' | null;
}

const HybridAuthContext = createContext<HybridAuthContextType | undefined>(undefined);

export function HybridAuthProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const encryption = useEncryption();
  
  // Only use Auth0 hooks if Auth0 is configured
  const auth0Enabled = isAuth0Configured();
  const auth0Context = auth0Enabled ? useAuth0() : {
    user: null,
    isAuthenticated: false,
    isLoading: false,
    loginWithRedirect: async () => {},
    logout: async () => {},
    getAccessTokenSilently: async () => '',
  };
  
  const {
    user: auth0User,
    isAuthenticated: isAuth0Authenticated,
    isLoading: isAuth0Loading,
    loginWithRedirect,
    logout: auth0Logout,
  } = auth0Context;

  const [user, setUser] = useState<any | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authProvider, setAuthProvider] = useState<'auth0' | 'supabase' | null>(null);
  const [authSettled, setAuthSettled] = useState(false);

  const userRef = useRef<any | null>(null);
  const profileRef = useRef<Profile | null>(null);

  const setStableUser = useCallback((nextUser: any | null) => {
    setUser((prev: any | null) => {
      if (
        prev &&
        nextUser &&
        prev.id === nextUser.id &&
        prev.sub === nextUser.sub &&
        prev.email === nextUser.email &&
        prev.phone === nextUser.phone
      ) {
        userRef.current = prev;
        return prev;
      }
      userRef.current = nextUser;
      return nextUser;
    });
  }, []);

  const setStableProfile = useCallback((nextProfile: Profile | null) => {
    setProfile((prev: Profile | null) => {
      if (
        prev &&
        nextProfile &&
        prev.id === nextProfile.id &&
        prev.email === nextProfile.email &&
        prev.phone === nextProfile.phone &&
        prev.default_country === nextProfile.default_country &&
        prev.default_currency === nextProfile.default_currency &&
        prev.role === nextProfile.role &&
        prev.encryption_salt === nextProfile.encryption_salt
      ) {
        profileRef.current = prev;
        return prev;
      }
      profileRef.current = nextProfile;
      return nextProfile;
    });
  }, []);  // Sync Auth0 user with Supabase
  const syncAuth0UserWithSupabase = useCallback(async (auth0User: any) => {
    try {
      // Check if profile exists in Supabase
      const { data: existingProfile, error: fetchError } = await supabase
        .from('profiles')
        .select('*')
        .eq('email', auth0User.email)
        .maybeSingle();

      if (fetchError && fetchError.code !== 'PGRST116') {
        console.error('Error fetching profile:', fetchError);
        return;
      }

      if (!existingProfile) {
        // Create new profile for Auth0 user
        const { data: newProfile, error: insertError } = await supabase
          .from('profiles')
          .insert({
            email: auth0User.email,
            nickname: auth0User.name || auth0User.email?.split('@')[0],
            auth0_sub: auth0User.sub,
            default_country: 'US',
            default_currency: 'USD',
          })
          .select()
          .single();

        if (insertError) {
          console.error('Error creating profile:', insertError);
          toast({
            title: 'Error',
            description: 'Failed to create user profile',
            variant: 'destructive',
          });
          return;
        }

        setStableProfile(newProfile);
      } else {
        // Update auth0_sub if not set
        if (!existingProfile.auth0_sub) {
          await supabase
            .from('profiles')
            .update({ auth0_sub: auth0User.sub })
            .eq('id', existingProfile.id);
        }
        setStableProfile(existingProfile);
      }
    } catch (error) {
      console.error('Error syncing Auth0 user:', error);
    }
  }, [toast, setStableProfile]);

  // Refresh profile from Supabase
  const refreshProfile = useCallback(async () => {
    const activeUser = userRef.current || user;
    if (activeUser) {
      try {
        let userProfile: Profile | null = null;

        if (authProvider === 'auth0' && activeUser.email) {
          // For Auth0 users, fetch by email
          const { data } = await supabase
            .from('profiles')
            .select('*')
            .eq('email', activeUser.email)
            .maybeSingle();
          userProfile = data;
        } else if (authProvider === 'supabase' && activeUser.id) {
          // For Supabase users, fetch by ID
          userProfile = await profileApi.getProfile(activeUser.id);
        }

        setStableProfile(userProfile);
      } catch (error) {
        console.error('Error fetching profile:', error);
      }
    }
  }, [user, authProvider, setStableProfile]);

  // Auth0 login methods
  const loginWithGoogle = useCallback(async () => {
    try {
      await loginWithRedirect({
        authorizationParams: {
          connection: 'google-oauth2',
          prompt: 'select_account',
        },
      });
    } catch (error) {
      console.error('Google login error:', error);
      toast({
        title: 'Error',
        description: 'Failed to sign in with Google',
        variant: 'destructive',
      });
    }
  }, [loginWithRedirect, toast]);

  const loginWithApple = useCallback(async () => {
    try {
      await loginWithRedirect({
        authorizationParams: {
          connection: 'apple',
        },
      });
    } catch (error) {
      console.error('Apple login error:', error);
      toast({
        title: 'Error',
        description: 'Failed to sign in with Apple',
        variant: 'destructive',
      });
    }
  }, [loginWithRedirect, toast]);

  // Supabase email/password methods
  const loginWithEmail = useCallback(async (email: string, password: string) => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        // Check for specific error types
        if (error.message.includes('Email not confirmed')) {
          throw new Error('Please verify your email address before signing in. Check your inbox for the confirmation link.');
        }
        if (error.message.includes('Invalid login credentials')) {
          throw new Error('Invalid email or password. Please check your credentials and try again.');
        }
        throw error;
      }

      if (!data.user) {
        throw new Error('No user data returned');
      }

      // Check if email is confirmed
      if (!data.user.email_confirmed_at && data.user.confirmed_at === null) {
        throw new Error('Please verify your email address before signing in. Check your inbox for the confirmation link.');
      }

      setStableUser(data.user);
      setAuthProvider('supabase');
      setAuthSettled(true);
      
      // Load profile and initialize encryption
      const userProfile = await profileApi.getProfile(data.user.id);
      if (userProfile) {
        setStableProfile(userProfile);
        
        // Initialize encryption key if salt exists
        if (userProfile.encryption_salt) {
          try {
            await encryption.initializeKey(password, userProfile.encryption_salt);
          } catch (error) {
            console.error('Failed to initialize encryption:', error);
            toast({
              title: 'Warning',
              description: 'Failed to initialize encryption. Some data may not be accessible.',
              variant: 'destructive',
            });
          }
        }
      } else {
        throw new Error('Failed to load user profile');
      }
      
      toast({
        title: 'Success',
        description: 'Signed in successfully',
      });
    } catch (error: any) {
      console.error('Email login error:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to sign in',
        variant: 'destructive',
      });
      throw error;
    }
  }, [toast]);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/confirm-email`,
        },
      });

      if (error) throw error;

      // Check if email confirmation is required
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        toast({
          title: 'Account Already Exists',
          description: 'This email is already registered. Please login instead.',
          variant: 'destructive',
        });
        throw new Error('Email already registered');
      }

      // If user is created and confirmed immediately (email verification disabled)
      if (data.user && data.session) {
        // Check if profile exists
        const { data: existingProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', data.user.id)
          .maybeSingle();

        // If profile doesn't exist, create it
        if (!existingProfile) {
          // Check if this is the first user (should be admin)
          const { count } = await supabase
            .from('profiles')
            .select('*', { count: 'exact', head: true });

          const role = count === 0 ? 'admin' : 'user';

          await supabase
            .from('profiles')
            .insert({
              id: data.user.id,
              email: data.user.email,
              phone: data.user.phone,
              role: role,
            });
        }        // Load profile
        const profile = await profileApi.getProfile(data.user.id);
        setStableProfile(profile);
        setStableUser(data.user);
        setAuthProvider('supabase');
        setAuthSettled(true);

        toast({
          title: 'Success',
          description: 'Account created successfully! Redirecting to dashboard...',
        });

        // Navigate to dashboard
        setTimeout(() => {
          window.location.href = '/dashboard';
        }, 1000);
      } else {
        // Email verification is required
        toast({
          title: 'Success',
          description: 'Account created! Please check your email to verify your account.',
        });
      }
    } catch (error: any) {
      console.error('Email signup error:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to create account',
        variant: 'destructive',
      });
      throw error;
    }
  }, [toast]);

  // Sign out
  const signOut = useCallback(async () => {
    try {
      if (authProvider === 'auth0') {
        await auth0Logout({
          logoutParams: {
            returnTo: window.location.origin,
          },
        });
      } else if (authProvider === 'supabase') {
        await supabase.auth.signOut();
      }

      setStableUser(null);
      setStableProfile(null);
      setAuthProvider(null);
      
      // Clear encryption key from memory
      encryption.clearKey();
      
      toast({
        title: 'Signed out',
        description: 'You have been signed out successfully',
      });
    } catch (error) {
      console.error('Sign out error:', error);
      toast({
        title: 'Error',
        description: 'Failed to sign out',
        variant: 'destructive',
      });
    }
  }, [authProvider, auth0Logout, toast]);

  // Initialize authentication state
  useEffect(() => {
    const initAuth = async () => {
      try {
        // Check Auth0 first
        if (isAuth0Authenticated && auth0User) {
          setStableUser(auth0User);
          setAuthProvider('auth0');
          setLoading(false);
          setAuthSettled(true);
          
          // Sync with Supabase in background only if profile not already loaded for this user
          if (profileRef.current?.email !== auth0User.email) {
            syncAuth0UserWithSupabase(auth0User);
          }
          return;
        }

        // Check Supabase session
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setStableUser(session.user);
          setAuthProvider('supabase');
          setLoading(false);
          setAuthSettled(true);
          
          // Load profile in background only if not already loaded for this user
          if (profileRef.current?.id !== session.user.id) {
            profileApi.getProfile(session.user.id).then((userProfile) => {
              if (userProfile) {
                setStableProfile(userProfile);
              }
            });
          }
        } else {
          setLoading(false);
          setAuthSettled(true);
        }
      } catch (error) {
        console.error('Auth initialization error:', error);
        setLoading(false);
        setAuthSettled(true);
      }
    };

    if (!isAuth0Loading) {
      initAuth();
    }
  }, [isAuth0Authenticated, auth0User?.sub, isAuth0Loading, setStableUser, setStableProfile, syncAuth0UserWithSupabase]);

  // Listen to Supabase auth changes (preserve references on visibilitychange / token refresh)
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user && !isAuth0Authenticated) {
        const isSameSignedInUser = userRef.current?.id === session.user.id;
        setStableUser(session.user);
        setAuthProvider((prev) => (prev === 'supabase' ? prev : 'supabase'));
        setLoading(false);
        setAuthSettled(true);

        // Avoid redundant profile fetch on focus-triggered TOKEN_REFRESHED / SIGNED_IN when same user is already loaded
        const shouldFetchProfile =
          !isSameSignedInUser ||
          profileRef.current?.id !== session.user.id ||
          event === 'USER_UPDATED';

        if (shouldFetchProfile) {
          profileApi.getProfile(session.user.id).then((userProfile) => {
            if (userProfile) {
              setStableProfile(userProfile);
            }
          });
        }
      } else if (!session?.user && !isAuth0Authenticated && !isAuth0Loading) {
        setStableUser(null);
        setStableProfile(null);
        setAuthProvider(null);
        setLoading(false);
        setAuthSettled(true);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [isAuth0Authenticated, isAuth0Loading, setStableUser, setStableProfile]);

  const effectiveLoading = authSettled ? false : (loading || isAuth0Loading);

  const value: HybridAuthContextType = useMemo(() => ({
    user,
    profile,
    loading: effectiveLoading,
    loginWithGoogle,
    loginWithApple,
    loginWithEmail,
    signUpWithEmail,
    signOut,
    refreshProfile,
    authProvider,
  }), [
    user,
    profile,
    effectiveLoading,
    loginWithGoogle,
    loginWithApple,
    loginWithEmail,
    signUpWithEmail,
    signOut,
    refreshProfile,
    authProvider,
  ]);

  return (
    <HybridAuthContext.Provider value={value}>
      {children}
    </HybridAuthContext.Provider>
  );
}

export function useHybridAuth() {
  const context = useContext(HybridAuthContext);
  if (context === undefined) {
    throw new Error('useHybridAuth must be used within a HybridAuthProvider');
  }
  return context;
}
