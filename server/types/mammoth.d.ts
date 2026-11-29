declare module "mammoth" {
  export interface MammothConversionResult {
    value: string;
    messages: unknown[];
  }

  export function convertToHtml(input: {
    buffer?: Buffer;
    path?: string;
    arrayBuffer?: ArrayBuffer;
  }): Promise<MammothConversionResult>;

  const mammoth: {
    convertToHtml: typeof convertToHtml;
  };

  export default mammoth;
}
