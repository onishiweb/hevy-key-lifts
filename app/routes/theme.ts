import { data, redirect } from "react-router";
import { isTheme, themeCookie } from "~/lib/theme";
import type { Route } from "./+types/theme";

// Save the theme choice (per device, in a cookie the server reads, so pages
// render in the right theme with no flash). Works without JS: redirects back.
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const theme = form.get("theme");
  if (!isTheme(theme)) return data({ ok: false }, { status: 400 });
  const headers = { "Set-Cookie": themeCookie(theme) };

  if (form.get("js") === "1") return data({ ok: true, theme }, { headers });
  // Only redirect back to our own pages.
  const back = String(form.get("redirectTo") ?? "/");
  return redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/", { headers });
}

export const loader = () => redirect("/");
