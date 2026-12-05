export interface AppConfig {
  database: {
    path: string;
    synchronize: boolean;
  };
  storage: {
    documentsDir: string;
  };
  mcp: {
    name: string;
    version: string;
    transport: 'stdio' | 'http';
    port: number;
  };
  ocr: {
    enabled: boolean;
    languages: string;
  };
  barcode: {
    outerEnabled: boolean;
  };
}

const toBoolean = (value: string | undefined, fallback: boolean): boolean =>
  value === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());

const toInteger = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const configuration = (): AppConfig => ({
  database: {
    path: process.env.DB_PATH ?? 'data/assets.sqlite',
    synchronize: toBoolean(process.env.DB_SYNCHRONIZE, true),
  },
  storage: {
    documentsDir: process.env.DOCUMENTS_DIR ?? 'data/documents',
  },
  mcp: {
    name: process.env.MCP_SERVER_NAME ?? 'provenance',
    version: process.env.MCP_SERVER_VERSION ?? '0.1.0',
    transport: process.env.MCP_TRANSPORT === 'http' ? 'http' : 'stdio',
    port: toInteger(process.env.PORT, 3000),
  },
  ocr: {
    enabled: toBoolean(process.env.OCR_ENABLED, true),
    languages: process.env.OCR_LANGUAGES ?? 'eng',
  },
  barcode: {
    outerEnabled: toBoolean(process.env.BARCODE_OUTER_ENABLED, true),
  },
});