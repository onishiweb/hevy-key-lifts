import { data, redirect } from "react-router";
import { basisCookie, isBasis } from "~/lib/basis";
import type { Route } from "./+types/basis";

// Save the estimated/actual choice (per device, in a cookie the server reads,
// so pages render on the right basis first time).
export async function action({ request }: Route.ActionArgs) {
  const basis = (await request.formData()).get("basis");
  if (!isBasis(basis)) return data({ ok: false }, { status: 400 });
  return data({ ok: true }, { headers: { "Set-Cookie": basisCookie(basis) } });
}

export const loader = () => redirect("/");
