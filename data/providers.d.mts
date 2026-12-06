export const PROVIDERS: Array<{
  id: string;
  title: string;
  workspace: string;
  kind: string;
  category?: string;
  access: string;
  private: boolean;
  extent: string;
  source: string;
  url: string;
  attribution: string;
  license: string;
  restrictions: string;
}>;

export function providerById(id: string): (typeof PROVIDERS)[number] | undefined;
