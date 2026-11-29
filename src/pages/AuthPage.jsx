import { useEffect, useState } from "react";
import { ArrowLeft, HeartHandshake, LoaderCircle } from "lucide-react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useSupabase } from "../hooks/useSupabase.js";
import { listActiveCharities } from "../services/charityService.js";

function AuthPage({ mode }) {
  const isSignup = mode === "signup";
  const { client, isConfigured, setupMessage, user, authLoading } =
    useSupabase();
  const navigate = useNavigate();
  const location = useLocation();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [charities, setCharities] = useState([]);
  const [charityLoading, setCharityLoading] = useState(isSignup);
  const [charityError, setCharityError] = useState("");
  const [selectedCharityId, setSelectedCharityId] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isSignup) return undefined;
    let active = true;
    listActiveCharities()
      .then((items) => {
        if (active) setCharities(items);
      })
      .catch((loadError) => {
        if (active)
          setCharityError(
            loadError.message || "Unable to load active charities.",
          );
      })
      .finally(() => {
        if (active) setCharityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isSignup]);

  if (authLoading) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center text-sm text-[#647169]">
        <LoaderCircle className="mr-2 animate-spin" size={18} />
        Checking your session…
      </div>
    );
  }

  if (user) {
    return <Navigate to={location.state?.from?.pathname || "/"} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setConfirmation("");

    if (!client) {
      setError(setupMessage);
      return;
    }
    if (isSignup && charityLoading) {
      setError("Please wait for the charity list to finish loading.");
      return;
    }
    if (isSignup && charityError) {
      setError(
        "The charity list could not be loaded. Please try again before creating your account.",
      );
      return;
    }
    if (isSignup && charities.length > 0 && !selectedCharityId) {
      setError("Choose a charity before creating your account.");
      return;
    }

    setSubmitting(true);
    try {
      if (isSignup) {
        const { data, error: signupError } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: displayName.trim(),
              selected_charity_id: selectedCharityId || null,
            },
          },
        });

        if (signupError) throw signupError;

        if (data.session) {
          navigate(location.state?.from?.pathname || "/");
        } else {
          setConfirmation(
            "Your account was created. Check your email for a confirmation link before signing in.",
          );
        }
      } else {
        const { error: loginError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (loginError) throw loginError;
        navigate(location.state?.from?.pathname || "/");
      }
    } catch (authError) {
      setError(authError.message || "Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-180px)] items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-[#e6ebe5] bg-white p-6 shadow-sm sm:p-9">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-[#647169] hover:text-[#145b3c]"
        >
          <ArrowLeft size={16} />
          Back to Digital Heroes
        </Link>

        <div className="mb-7 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-[#145b3c] text-white">
            <HeartHandshake size={23} />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#738078]">
              Digital Heroes
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">
              {isSignup ? "Create your account" : "Welcome back"}
            </h1>
          </div>
        </div>
        {!isSignup && (
          <nav
            aria-label="Login type"
            className="mb-6 grid grid-cols-2 rounded-xl bg-[#f1f4f0] p-1"
          >
            <Link
              aria-current="page"
              className="rounded-lg bg-white px-3 py-2.5 text-center text-sm font-semibold text-[#145b3c] shadow-sm"
              to="/login"
            >
              Member Login
            </Link>
            <Link
              className="rounded-lg px-3 py-2.5 text-center text-sm font-medium text-[#647169] transition hover:text-[#145b3c]"
              to="/admin/login"
            >
              Admin Login
            </Link>
          </nav>
        )}
        <p className="mb-6 text-sm leading-6 text-[#738078]">
          {isSignup
            ? "Join a community that brings golf and giving together."
            : "Sign in to continue to your player dashboard."}
        </p>

        {!isConfigured && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            {setupMessage}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}
        {confirmation && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            {confirmation}
          </div>
        )}
        {isSignup && charityError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            Charity choices could not be loaded. Please retry later.
          </div>
        )}

        <form className="space-y-4" onSubmit={handleSubmit}>
          {isSignup && (
            <label className="block text-sm font-medium text-[#34443a]">
              Full name
              <input
                autoComplete="name"
                className="mt-1.5 w-full rounded-lg border border-[#dce4dc] px-3 py-2.5 font-normal outline-none transition placeholder:text-[#9aa59d] focus:border-[#145b3c] focus:ring-2 focus:ring-[#145b3c]/15"
                maxLength={100}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Your name"
                required
                value={displayName}
              />
            </label>
          )}
          {isSignup && !charityError && charities.length > 0 && (
            <label className="block text-sm font-medium text-[#34443a]">
              Charity to support
              <select
                className="mt-1.5 w-full rounded-lg border border-[#dce4dc] bg-white px-3 py-2.5 font-normal outline-none transition focus:border-[#145b3c] focus:ring-2 focus:ring-[#145b3c]/15"
                disabled={charityLoading}
                onChange={(event) => setSelectedCharityId(event.target.value)}
                required
                value={selectedCharityId}
              >
                <option value="">Choose an active charity</option>
                {charities.map((charity) => (
                  <option key={charity.id} value={charity.id}>
                    {charity.name}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs font-normal text-[#738078]">
                You can adjust your contribution percentage after signing up.
              </span>
            </label>
          )}
          {isSignup &&
            !charityLoading &&
            !charityError &&
            charities.length === 0 && (
              <p
                className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                role="status"
              >
                No active charities are listed right now. You can choose one
                later from the directory.
              </p>
            )}
          <label className="block text-sm font-medium text-[#34443a]">
            Email address
            <input
              autoComplete="email"
              className="mt-1.5 w-full rounded-lg border border-[#dce4dc] px-3 py-2.5 font-normal outline-none transition placeholder:text-[#9aa59d] focus:border-[#145b3c] focus:ring-2 focus:ring-[#145b3c]/15"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
              type="email"
              value={email}
            />
          </label>
          <label className="block text-sm font-medium text-[#34443a]">
            Password
            <input
              autoComplete={isSignup ? "new-password" : "current-password"}
              className="mt-1.5 w-full rounded-lg border border-[#dce4dc] px-3 py-2.5 font-normal outline-none transition placeholder:text-[#9aa59d] focus:border-[#145b3c] focus:ring-2 focus:ring-[#145b3c]/15"
              minLength={6}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isSignup ? "At least 6 characters" : "Your password"}
              required
              type="password"
              value={password}
            />
          </label>

          {!isSignup && (
            <button
              type="button"
              className="text-sm font-medium text-[#145b3c] underline"
              onClick={async () => {
                setError("");
                setConfirmation("");

                if (!email.trim()) {
                  setError("Enter your email address first.");
                  return;
                }

                const { error } = await client.auth.resetPasswordForEmail(
                  email.trim(),
                  {
                    redirectTo: `${window.location.origin}/reset-password`,
                  },
                );

                if (error) {
                  setError(error.message);
                } else {
                  setConfirmation(
                    "Password reset email sent. Check your inbox.",
                  );
                }
              }}
            >
              Forgot password?
            </button>
          )}

          <button
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#145b3c] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#0e452d] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={
              submitting ||
              !isConfigured ||
              (isSignup && charityLoading) ||
              Boolean(charityError)
            }
            type="submit"
          >
            {submitting && <LoaderCircle className="animate-spin" size={17} />}
            {submitting
              ? "Please wait…"
              : isSignup
                ? "Create account"
                : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[#738078]">
          {isSignup ? "Already have an account?" : "New to Digital Heroes?"}{" "}
          <Link
            className="font-semibold text-[#145b3c] hover:text-[#0e452d]"
            to={isSignup ? "/login" : "/signup"}
            state={location.state}
          >
            {isSignup ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </section>
    </main>
  );
}

export default AuthPage;
