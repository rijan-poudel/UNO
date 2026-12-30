import type { CapacitorConfig } from "@capacitor/cli";

// Native shell for the offline-bundled Next.js export in `out/`.
// Never point `server.url` at Vercel: release builds must launch from bundled assets.
const config: CapacitorConfig = {
  appId: "np.com.rijanpoudel.uno",
  appName: "UNO",
  webDir: "out",
  backgroundColor: "#154ab8",
  zoomEnabled: false,
  loggingBehavior: "debug",
  server: {
    hostname: "localhost",
    iosScheme: "capacitor",
    androidScheme: "https",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 500,
      launchAutoHide: true,
      launchFadeOutDuration: 220,
      backgroundColor: "#154ab8",
      androidSplashResourceName: "splash",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      overlaysWebView: true,
      style: "DARK",
      backgroundColor: "#154ab8",
    },
    SystemBars: {
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
      style: "DARK",
    },
  },
};

export default config;
