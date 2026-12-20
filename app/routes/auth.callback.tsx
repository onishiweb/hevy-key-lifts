import type { Route } from "./+types/auth.callback";

// OAuth redirect target registered with Hevy. The code exchange is built in
// agent task 3 (PLAN.md); for now this only confirms the route resolves.
export function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  return {
    hasCode: url.searchParams.has("code"),
    error: url.searchParams.get("error"),
  };
}

export default function AuthCallback({ loaderData }: Route.ComponentProps) {
  return (
    <main style={{ padding: "var(--space-8) var(--space-4)" }}>
      <h1>Hevy connection</h1>
      {loaderData.error ? (
        <p>Hevy returned an error: {loaderData.error}</p>
      ) : (
        <p>
          {loaderData.hasCode
            ? "Received an authorization code. Token exchange isn't wired up yet."
            : "No authorization code in this request."}
        </p>
      )}
    </main>
  );
}
