import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import type { NextRequest } from 'next/server';
import { request as httpsRequest } from 'node:https';

class TestHeaders {
  private readonly values = new Map<string, string>();

  constructor(initial?: Record<string, string>) {
    for (const [name, value] of Object.entries(initial ?? {})) {
      this.set(name, value);
    }
  }

  set(name: string, value: string): void {
    this.values.set(name.toLowerCase(), value);
  }

  append(name: string, value: string): void {
    const key = name.toLowerCase();
    const existing = this.values.get(key);
    this.values.set(key, existing ? `${existing}, ${value}` : value);
  }

  get(name: string): string | null {
    return this.values.get(name.toLowerCase()) ?? null;
  }

  forEach(callback: (value: string, key: string) => void): void {
    for (const [key, value] of this.values) callback(value, key);
  }

  entries(): IterableIterator<[string, string]> {
    return this.values.entries();
  }
}

class TestResponse {
  readonly headers: TestHeaders;
  readonly status: number;

  constructor(
    _body: Uint8Array | string,
    init: { status: number; headers: TestHeaders | Record<string, string> },
  ) {
    this.status = init.status;
    this.headers =
      init.headers instanceof TestHeaders
        ? init.headers
        : new TestHeaders(init.headers);
  }
}

globalThis.Headers = TestHeaders as unknown as typeof Headers;
globalThis.Response = TestResponse as unknown as typeof Response;

const { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } =
  require('../app/api/v1/[...path]/route') as typeof import('../app/api/v1/[...path]/route');

jest.mock('node:https', () => ({
  ...jest.requireActual('node:https'),
  request: jest.fn(),
}));

const environmentKeys = [
  'NODE_ENV',
  'VERCEL_ENV',
  'VERCEL_TARGET_ENV',
  'SHOPCITY_DEPLOYMENT_ENV',
  'SHOPCITY_BACKEND_URL',
  'SHOPCITY_API_BASE_URL',
  'SHOPCITY_API_PROTECTION_BYPASS_TOKEN',
  'SHOPCITY_API_TRUSTED_ORIGIN',
  'SHOPCITY_BFF_SHARED_SECRET',
] as const;

const originalEnvironment = new Map(
  environmentKeys.map((key) => [key, process.env[key]]),
);
const testBypassToken = 'test-only-api-project-bypass-token';

function previewEnvironment(): void {
  process.env.NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'preview';
  process.env.VERCEL_TARGET_ENV = 'preview';
  process.env.SHOPCITY_DEPLOYMENT_ENV = 'preview';
  process.env.SHOPCITY_BACKEND_URL = 'https://api-preview.example';
  process.env.SHOPCITY_API_PROTECTION_BYPASS_TOKEN = testBypassToken;
  process.env.SHOPCITY_API_TRUSTED_ORIGIN = 'https://api-preview.example';
  for (const key of ['SHOPCITY_API_BASE_URL', 'SHOPCITY_BFF_SHARED_SECRET']) {
    delete process.env[key];
  }
}

function makeRequest(
  method: string,
  search = '',
  headers: Record<string, string> = {},
): NextRequest {
  return {
    nextUrl: { pathname: '/api/v1/reports/summary', search },
    method,
    headers: new TestHeaders(headers),
    arrayBuffer: async () => new Uint8Array().buffer,
  } as unknown as NextRequest;
}

function mockResponse(
  statusCode: number,
  responseHeaders: Record<string, string> = {},
): void {
  jest.mocked(httpsRequest).mockImplementation(((_url, options, callback) => {
    const backendRequest = new EventEmitter() as EventEmitter & {
      setTimeout: jest.Mock;
      write: jest.Mock;
      end: jest.Mock;
    };
    backendRequest.setTimeout = jest.fn();
    backendRequest.write = jest.fn();
    backendRequest.end = jest.fn(() => {
      const response = new EventEmitter() as EventEmitter & {
        statusCode: number;
        headers: Record<string, string | string[]>;
      };
      response.statusCode = statusCode;
      response.headers = responseHeaders;
      callback?.(response as unknown as IncomingMessage);
      response.emit('data', Buffer.from('{}'));
      response.emit('end');
    });
    return backendRequest as never;
  }) as never);
}

describe('protected Preview API proxy transport', () => {
  beforeEach(() => {
    previewEnvironment();
    jest.mocked(httpsRequest).mockReset();
  });

  afterAll(() => {
    for (const key of environmentKeys) {
      const value = originalEnvironment.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it.each([
    ['GET', GET],
    ['POST', POST],
    ['PUT', PUT],
    ['PATCH', PATCH],
    ['DELETE', DELETE],
    ['OPTIONS', OPTIONS],
    ['HEAD', HEAD],
  ])(
    'adds the server-only bypass on %s to the pinned API origin',
    async (_method, handler) => {
      let requestedUrl: URL | undefined;
      let forwardedHeaders: Record<string, string> | undefined;
      jest.mocked(httpsRequest).mockImplementation(((
        _url,
        options,
        callback,
      ) => {
        requestedUrl = _url instanceof URL ? _url : new URL(String(_url));
        forwardedHeaders = options?.headers as Record<string, string>;
        const backendRequest = new EventEmitter() as EventEmitter & {
          setTimeout: jest.Mock;
          write: jest.Mock;
          end: jest.Mock;
        };
        backendRequest.setTimeout = jest.fn();
        backendRequest.write = jest.fn();
        backendRequest.end = jest.fn(() => {
          const response = new EventEmitter() as EventEmitter & {
            statusCode: number;
            headers: Record<string, string | string[]>;
          };
          response.statusCode = 200;
          response.headers = {};
          callback?.(response as unknown as IncomingMessage);
          response.emit('data', Buffer.from('{}'));
          response.emit('end');
        });
        return backendRequest as never;
      }) as never);

      const response = await handler(
        makeRequest(_method, '', {
          'x-vercel-protection-bypass': 'browser-forged-value',
        }),
      );

      expect(response.status).toBe(200);
      expect(requestedUrl?.origin).toBe('https://api-preview.example');
      expect(forwardedHeaders?.['x-vercel-protection-bypass']).toBe(
        testBypassToken,
      );
    },
  );

  it('fails before opening a socket when Preview protection credentials are missing', async () => {
    delete process.env.SHOPCITY_API_PROTECTION_BYPASS_TOKEN;

    const response = await GET(makeRequest('GET'));

    expect(response.status).toBe(503);
    expect(jest.mocked(httpsRequest)).not.toHaveBeenCalled();
  });

  it('fails before opening a socket when the trusted API origin is inconsistent', async () => {
    process.env.SHOPCITY_API_TRUSTED_ORIGIN = 'https://another-api.example';

    const response = await GET(makeRequest('GET'));

    expect(response.status).toBe(503);
    expect(jest.mocked(httpsRequest)).not.toHaveBeenCalled();
  });

  it('rejects caller-supplied bypass headers and reserved query parameters', async () => {
    const response = await GET(
      makeRequest('GET', '?X-VERCEL-PROTECTION-BYPASS=forged', {
        'x-vercel-protection-bypass': 'forged-header',
      }),
    );

    expect(response.status).toBe(400);
    expect(jest.mocked(httpsRequest)).not.toHaveBeenCalled();
  });

  it('relays redirects without following them or forwarding the bypass elsewhere', async () => {
    mockResponse(307, { location: 'https://attacker.example/collect' });

    const response = await GET(makeRequest('GET'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://attacker.example/collect',
    );
    expect(jest.mocked(httpsRequest)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(httpsRequest).mock.calls[0]?.[0]).toMatchObject({
      hostname: 'api-preview.example',
    });
  });
});
