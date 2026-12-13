import React from "react";
import ReactDOM from "react-dom/client";
import { ClerkProvider } from "@clerk/clerk-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./styles/fonts.css";
import "./styles/theme.css";
import "./styles/global.css";
import { retryOnce } from "./api/retry";
import App from "./App";
import { OperatorProvider } from "./context/OperatorProvider";
import { AlertProvider } from "./context/AlertProvider";
import { normalizeHash } from "./routing/route";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: retryOnce,
      refetchOnWindowFocus: false,
    },
  },
});

// Publishable keys are public by design — they name the instance and authorize
// nothing — so this is build configuration rather than a secret.
const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

normalizeHash();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("index.html has no #root element");
const root = ReactDOM.createRoot(rootElement);

if (!clerkPublishableKey) {
  // ClerkProvider throws without a key, and its message says nothing about
  // which variable or where to get it. Fail legibly instead: this is the first
  // wall anyone hits on a fresh clone, and the backends' committed dev keypair
  // deliberately does not cover the browser — minting a session needs Clerk's
  // own SDK, so a Clerk development instance is required here.
  root.render(
    <div style={{ padding: "2rem", fontFamily: "monospace", color: "#ff9c00", background: "#000", minHeight: "100vh" }}>
      <h1>VITE_CLERK_PUBLISHABLE_KEY is not set</h1>
      <p>Set it in `.env.local` to a Clerk development instance&apos;s publishable key (`pk_test_…`).</p>
      <p>
        Publishable keys are public by design. See `meta/dev-keys/README.md` — the committed development keypair covers
        the backend services only; the browser needs a real Clerk instance to mint a session.
      </p>
    </div>
  );
} else {
  root.render(
    <React.StrictMode>
      <ClerkProvider publishableKey={clerkPublishableKey} afterSignOutUrl="/">
        <OperatorProvider>
          <QueryClientProvider client={queryClient}>
            <AlertProvider>
              {/* One credential: the Clerk session. It says who the operator is
                  and, forwarded through the backends to st-gateway, which queue
                  their traffic lands in. The game token never enters the browser
                  — st-gateway injects it (auth-design.md decision 5). */}
              <App />
            </AlertProvider>
          </QueryClientProvider>
        </OperatorProvider>
      </ClerkProvider>
    </React.StrictMode>
  );
}
