import { useEffect, useRef, useState } from "react";
import { supabase, supabaseSetupMessage } from "../services/supabaseClient.js";
import { SupabaseContext } from "./supabaseContext.js";

export function SupabaseProvider({ children }) {
  const currentUserIdRef = useRef(null);
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return undefined;
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user?.id ?? null;
      const userChanged = currentUserIdRef.current !== nextUserId;

      currentUserIdRef.current = nextUserId;
      setSession(nextSession);
      setAuthLoading(false);

      if (userChanged) {
        setProfile(null);
        setProfileError("");
        setProfileLoading(Boolean(nextUserId));
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;
    const userId = session?.user?.id;

    if (!userId || !supabase) {
      return () => {
        active = false;
      };
    }

    supabase
      .from("profiles")
      .select(
        "id, display_name, avatar_url, role, selected_charity_id, contribution_percentage",
      )
      .eq("id", userId)
      .single()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setProfileError(error.message);
        } else {
          setProfile(data);
        }
      })
      .catch((error) => {
        if (active)
          setProfileError(
            error.message || "Unable to load your account profile.",
          );
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  return (
    <SupabaseContext.Provider
      value={{
        client: supabase,
        isConfigured: Boolean(supabase),
        setupMessage: supabaseSetupMessage,
        session,
        user: session?.user ?? null,
        authLoading,
        profile,
        profileLoading,
        profileError,
      }}
    >
      {children}
    </SupabaseContext.Provider>
  );
}
