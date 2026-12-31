/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

declare module "pdfjs-dist/build/pdf.worker.min.mjs?url" {
  const workerUrl: string;
  export default workerUrl;
}

declare module "mammoth" {
  export interface MammothResult {
    value: string;
    messages: Array<{ type: string; message: string }>;
  }
  const mammoth: {
    extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<MammothResult>;
  };
  export function extractRawText(input: {
    arrayBuffer: ArrayBuffer;
  }): Promise<MammothResult>;
  export default mammoth;
}
