import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: process.env.SPORTIVA_ANDROID_APP_ID ?? "com.sportiva.arena",
  appName: "Sportiva",
  webDir: "dist",
  server: { cleartext: process.env.SPORTIVA_MOBILE_ALLOW_HTTP === "true" },
  plugins: {
    CapacitorHttp: { enabled: true },
    CapacitorCookies: { enabled: true },
    SplashScreen: { launchAutoHide: false, backgroundColor: "#0b573eff", androidScaleType: "CENTER_CROP" },
  },
};
export default config;
