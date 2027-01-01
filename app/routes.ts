import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("auth/hevy", "routes/auth.hevy.ts"),
  route("auth/callback", "routes/auth.callback.tsx"),
  route("auth/disconnect", "routes/auth.disconnect.ts"),
  // Signed-in pages share the app bar (navigation + sync status).
  layout("routes/app-layout.tsx", [
    route("dashboard", "routes/dashboard.tsx"),
    route("lift/:lift", "routes/lift.tsx"),
    route("blocks", "routes/blocks.tsx"),
    route("settings", "routes/settings.tsx"),
    route("sync", "routes/sync.tsx"),
  ]),
  route("onboarding", "routes/onboarding.tsx"),
  route("theme", "routes/theme.ts"),
  route("timezone", "routes/timezone.ts"),
  route("basis", "routes/basis.ts"),
  route("webhooks/hevy", "routes/webhooks.hevy.ts"),
  route("healthz", "routes/healthz.ts"),
  route("dev/hevy", "routes/dev.hevy.ts"),
  route("dev/lifts", "routes/dev.lifts.tsx"),
] satisfies RouteConfig;
