/// <reference types="vite/client" />

interface AppBuildMeta {
  version: string;
  buildId: string;
  builtAt: string;
  summary: string;
  highlights: string[];
}

declare const __APP_BUILD__: AppBuildMeta;
