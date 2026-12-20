import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("auth/hevy", "routes/auth.hevy.ts"),
  route("auth/callback", "routes/auth.callback.tsx"),
  route("auth/disconnect", "routes/auth.disconnect.ts"),
  route("dashboard", "routes/dashboard.tsx"),
  route("lift/:lift", "routes/lift.tsx"),
  route("blocks", "routes/blocks.tsx"),
  route("settings", "routes/settings.tsx"),
  route("onboarding", "routes/onboarding.tsx"),
  route("sync", "routes/sync.tsx"),
  route("theme", "routes/theme.ts"),
  route("healthz", "routes/healthz.ts"),
  route("dev/hevy", "routes/dev.hevy.ts"),
  route("dev/lifts", "routes/dev.lifts.tsx"),
] satisfies RouteConfig;
