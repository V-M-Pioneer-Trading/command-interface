import { useEffect, useRef } from "react";
import { useSignIn, useSignUp, useUser } from "@clerk/clerk-react";
import { useAlerts } from "../../context/AlertContext";
import { useOperator, NO_CONTROL_SCOPE_REASON, SCOPE_FLEET_CONTROL } from "../../context/OperatorContext";
import { BandMenu } from "../common/BandMenu";
import "./OperatorBadge.css";
import { nonEmpty } from "../../utils/nonEmpty";
import { initials } from "./initials";

/**
 * What a rejected Clerk call carries. Clerk's own errors put the human-readable
 * text in `errors[0].message`; anything else is an ordinary `Error`. A rejection
 * is `unknown`, so this narrows it by hand instead of trusting an `any`.
 */
function clerkErrorMessage(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const { errors } = err as { errors?: { message?: string }[] };
  return nonEmpty(errors?.[0]?.message);
}

function errorMessage(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  return nonEmpty((err as { message?: string }).message);
}

/**
 * The band's operator block: "Log in" when signed out, the operator's initials (with a menu: email, Sign out) when
 * signed in. Still the only component that imports Clerk, next to `main.tsx` and `OperatorProvider`.
 *
 * Deliberately **headless** — no Clerk component appears on screen. The
 * instance offers Google only, so signing in is one button and a redirect:
 * there is no form to theme, no password field, and no fight with Clerk's
 * appearance API to make a hosted form look like LCARS. It also means no
 * "Secured by Clerk" badge, which is a paid feature that stops mattering when
 * nothing of Clerk's renders.
 */
export function OperatorBadge() {
  const { isLoaded, isSignedIn, signOut, can } = useOperator();
  const { signIn, isLoaded: signInLoaded } = useSignIn();
  const { signUp, setActive, isLoaded: signUpLoaded } = useSignUp();
  const { user } = useUser();
  const { pushAlert } = useAlerts();
  const transferAttempted = useRef(false);

  useEffect(() => {
    if (!signInLoaded || !signUpLoaded || isSignedIn || transferAttempted.current) return;
    // A brand-new Google account has no existing Clerk user for signIn to find.
    // Clerk marks that attempt "transferable" instead of erroring outright —
    // completing it means creating the account here, explicitly, through the
    // sign-up object. Without this the redirect just bounces back to this same
    // page with no session and no error, which is indistinguishable from a
    // silent failure.
    if (signIn.firstFactorVerification.status !== "transferable") return;

    transferAttempted.current = true;
    signUp
      .create({ transfer: true })
      .then((attempt) => {
        if (attempt.status === "complete") {
          return setActive({ session: attempt.createdSessionId });
        }
        // Anything other than "complete" means Clerk wants a step this headless
        // flow does not render. Saying so beats the redirect quietly landing
        // back here with no session and no explanation.
        throw new Error(`Sign-up needs another step (${String(attempt.status)})`);
      })
      .catch((err: unknown) => { pushAlert(clerkErrorMessage(err) ?? errorMessage(err) ?? "Sign-in failed"); });
  }, [signInLoaded, signUpLoaded, isSignedIn, signIn, signUp, setActive, pushAlert]);

  if (!isLoaded) return <span className="lcars-operator lcars-operator--loading">…</span>;

  if (!isSignedIn) {
    return (
      <button
        type="button"
        className="lcars-operator lcars-operator__login"
        title="Sign in to arm, pause, abort or retune the autopilot"
        onClick={() => {
          void signIn
            ?.authenticateWithRedirect({
              strategy: "oauth_google",
              redirectUrl: window.location.href,
              redirectUrlComplete: window.location.href,
            })
            .catch((err: unknown) => { pushAlert(clerkErrorMessage(err) ?? "Could not start sign-in"); });
        }}
      >
        Log in
      </button>
    );
  }

  const hasControl = can(SCOPE_FLEET_CONTROL);
  const email = nonEmpty(user?.primaryEmailAddress?.emailAddress);

  return (
    <BandMenu
      className="lcars-operator"
      triggerClassName="lcars-operator__trigger"
      title={email ?? "operator"}
      ariaLabel="Operator menu"
      trigger={initials(user?.fullName, email)}
    >
      {(close) => (
        <>
          <span className="lcars-operator__email">{email ?? "operator"}</span>
          {/* Signed in without the scope is a real state, not an error: the account exists but carries no
              fleet:control in its public_metadata. Saying so beats silently disabled controls with no explanation. */}
          {!hasControl && (
            <p className="lcars-operator__note">{NO_CONTROL_SCOPE_REASON}</p>
          )}
          <button
            type="button"
            className="lcars-operator__signout"
            onClick={() => {
              close();
              void signOut();
            }}
          >
            Sign out
          </button>
        </>
      )}
    </BandMenu>
  );
}
