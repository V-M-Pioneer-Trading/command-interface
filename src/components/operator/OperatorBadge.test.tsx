import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AlertProvider } from "../../context/AlertProvider";
import { OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { OperatorBadge } from "./OperatorBadge";

// OperatorBadge is one of the three files allowed to import Clerk, so its test replaces Clerk's hooks.
const clerk = vi.hoisted(() => ({
  authenticateWithRedirect: vi.fn(),
  create: vi.fn(),
  setActive: vi.fn(),
  status: "idle",
  user: null as { fullName: string | null; primaryEmailAddress: { emailAddress: string } | null } | null,
}));

vi.mock("@clerk/clerk-react", () => ({
  useSignIn: () => ({
    isLoaded: true,
    signIn: {
      firstFactorVerification: { status: clerk.status },
      authenticateWithRedirect: clerk.authenticateWithRedirect,
    },
  }),
  useSignUp: () => ({ isLoaded: true, signUp: { create: clerk.create }, setActive: clerk.setActive }),
  useUser: () => ({ user: clerk.user }),
}));

const signOut = vi.fn(() => Promise.resolve());
const out: Operator = {
  isLoaded: true,
  isSignedIn: false,
  signOut,
  getToken: () => Promise.resolve(null),
  can: () => false,
};
const operator: Operator = { ...out, isSignedIn: true, can: (s) => s === SCOPE_FLEET_CONTROL };

const mount = (value: Operator) =>
  render(
    <AlertProvider>
      <OperatorContext.Provider value={value}>
        <OperatorBadge />
      </OperatorContext.Provider>
    </AlertProvider>,
  );

beforeEach(() => {
  clerk.status = "idle";
  clerk.user = { fullName: "Max Radomskyi", primaryEmailAddress: { emailAddress: "max@example.com" } };
  clerk.authenticateWithRedirect.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("OperatorBadge signed out", () => {
  it("reads Log in and starts the Google redirect, as before", () => {
    mount(out);
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(clerk.authenticateWithRedirect).toHaveBeenCalledWith({
      strategy: "oauth_google",
      redirectUrl: window.location.href,
      redirectUrlComplete: window.location.href,
    });
  });

  it("has no menu", () => {
    mount(out);
    expect(screen.getByRole("button", { name: "Log in" }).hasAttribute("aria-expanded")).toBe(false);
  });

  it("a brand-new Google account (a transferable sign-in) is turned into a sign-up, once", () => {
    clerk.status = "transferable";
    clerk.create.mockResolvedValue({ status: "complete", createdSessionId: "sess" });
    const { rerender } = mount(out);
    rerender(
      <AlertProvider>
        <OperatorContext.Provider value={out}>
          <OperatorBadge />
        </OperatorContext.Provider>
      </AlertProvider>,
    );
    expect(clerk.create).toHaveBeenCalledTimes(1);
    expect(clerk.create).toHaveBeenCalledWith({ transfer: true });
  });
});

describe("OperatorBadge signed in", () => {
  it("shows the initials and opens a menu with the email and Sign out", () => {
    mount(operator);
    const trigger = screen.getByRole("button", { name: "Operator menu" });
    expect(trigger.textContent).toBe("MR");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("max@example.com")).toBeTruthy();
    expect(screen.queryByText(/fleet:control/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("falls back to the email's letter, then OP", () => {
    clerk.user = { fullName: null, primaryEmailAddress: { emailAddress: "zed@example.com" } };
    mount(operator);
    expect(screen.getByRole("button", { name: "Operator menu" }).textContent).toBe("Z");
    cleanup();
    clerk.user = null;
    mount(operator);
    expect(screen.getByRole("button", { name: "Operator menu" }).textContent).toBe("OP");
  });

  it("says so in the menu when the account has no fleet:control scope", () => {
    mount({ ...operator, can: () => false });
    fireEvent.click(screen.getByRole("button", { name: "Operator menu" }));
    expect(screen.getByText("This account has no fleet:control scope. Controls are read-only.")).toBeTruthy();
  });
});
