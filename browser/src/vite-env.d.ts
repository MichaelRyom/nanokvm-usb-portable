/// <reference types="vite/client" />
interface Navigator {
  serial?: Serial;
}

// App version injected at build time from package.json (see vite.config.ts).
declare const __APP_VERSION__: string;
