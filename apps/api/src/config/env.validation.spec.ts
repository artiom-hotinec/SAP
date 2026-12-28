import { validateEnv } from './env.validation.js';

const valid = {
  DATABASE_URL: 'postgresql://sap:sap@localhost:5436/sap',
  JWT_SECRET: 'test-secret',
  TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('validateEnv', () => {
  it('accepts valid input and applies the defaults', () => {
    const env = validateEnv(valid);

    expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(env.JWT_SECRET).toBe(valid.JWT_SECRET);
    expect(env.PORT).toBe(3003);
    expect(env.UPLOADS_DIR).toBe('uploads');
  });

  it('keeps explicit PORT and UPLOADS_DIR values', () => {
    const env = validateEnv({ ...valid, PORT: '4000', UPLOADS_DIR: '/data' });

    expect(env.PORT).toBe(4000);
    expect(env.UPLOADS_DIR).toBe('/data');
  });

  it('throws a message naming DATABASE_URL when it is missing', () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { DATABASE_URL: _omit, ...config } = valid;

    expect(() => validateEnv(config)).toThrow(/DATABASE_URL/);
  });

  it('throws a message naming JWT_SECRET when it is missing', () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { JWT_SECRET: _omit, ...config } = valid;

    expect(() => validateEnv(config)).toThrow(/JWT_SECRET/);
  });

  it('treats an empty JWT_SECRET as missing', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: '' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('coerces PORT from a string to a number', () => {
    const env = validateEnv({ ...valid, PORT: '3010' });

    expect(env.PORT).toBe(3010);
    expect(typeof env.PORT).toBe('number');
  });

  it('throws a message naming PORT when it is not numeric', () => {
    expect(() => validateEnv({ ...valid, PORT: 'abc' })).toThrow(/PORT/);
  });

  it('defaults LOG_LEVEL to log', () => {
    expect(validateEnv(valid).LOG_LEVEL).toBe('log');
  });

  it.each(['error', 'warn', 'log', 'debug', 'verbose'])(
    'accepts LOG_LEVEL=%s',
    (level) => {
      expect(validateEnv({ ...valid, LOG_LEVEL: level }).LOG_LEVEL).toBe(level);
    },
  );

  it.each(['info', 'WARN', 'fatal', ''])(
    'throws a message naming LOG_LEVEL for the invalid value %j',
    (level) => {
      expect(() => validateEnv({ ...valid, LOG_LEVEL: level })).toThrow(
        /LOG_LEVEL/,
      );
    },
  );

  describe('two-factor', () => {
    it('accepts a base64 key of 32 bytes', () => {
      expect(validateEnv(valid).TOTP_ENCRYPTION_KEY).toBe(
        valid.TOTP_ENCRYPTION_KEY,
      );
    });

    it('throws a message naming TOTP_ENCRYPTION_KEY when it is missing', () => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { TOTP_ENCRYPTION_KEY: _omit, ...config } = valid;

      expect(() => validateEnv(config)).toThrow(/TOTP_ENCRYPTION_KEY/);
    });

    it('treats an empty TOTP_ENCRYPTION_KEY as missing', () => {
      expect(() => validateEnv({ ...valid, TOTP_ENCRYPTION_KEY: '' })).toThrow(
        /TOTP_ENCRYPTION_KEY/,
      );
    });

    it.each([16, 31, 33, 64])(
      'rejects a key that decodes to %i bytes',
      (size) => {
        const key = Buffer.alloc(size, 1).toString('base64');

        expect(() =>
          validateEnv({ ...valid, TOTP_ENCRYPTION_KEY: key }),
        ).toThrow(/TOTP_ENCRYPTION_KEY/);
      },
    );

    it('rejects a value that is not base64', () => {
      expect(() =>
        validateEnv({ ...valid, TOTP_ENCRYPTION_KEY: 'not base64!!' }),
      ).toThrow(/TOTP_ENCRYPTION_KEY/);
    });

    it('defaults TOTP_ISSUER to SAP', () => {
      expect(validateEnv(valid).TOTP_ISSUER).toBe('SAP');
    });

    it('keeps an explicit TOTP_ISSUER', () => {
      expect(validateEnv({ ...valid, TOTP_ISSUER: 'Acme' }).TOTP_ISSUER).toBe(
        'Acme',
      );
    });

    it('rejects an empty TOTP_ISSUER', () => {
      expect(() => validateEnv({ ...valid, TOTP_ISSUER: '' })).toThrow(
        /TOTP_ISSUER/,
      );
    });
  });

  describe('mail', () => {
    it('applies the Mailpit-friendly defaults', () => {
      const env = validateEnv(valid);

      expect(env.MAIL_HOST).toBe('localhost');
      expect(env.MAIL_PORT).toBe(1025);
      expect(env.MAIL_SECURE).toBe(false);
      expect(env.MAIL_FROM).toBe('SAP <no-reply@sap.local>');
      expect(env.WEB_URL).toBe('http://localhost:3000');
    });

    it('leaves MAIL_USER and MAIL_PASSWORD unset by default', () => {
      const env = validateEnv(valid);

      expect(env.MAIL_USER).toBeUndefined();
      expect(env.MAIL_PASSWORD).toBeUndefined();
    });

    it('keeps explicit mail values', () => {
      const env = validateEnv({
        ...valid,
        MAIL_HOST: 'smtp.example.com',
        MAIL_PORT: '465',
        MAIL_SECURE: 'true',
        MAIL_USER: 'mailer',
        MAIL_PASSWORD: 'pw',
        MAIL_FROM: 'No Reply <no-reply@example.com>',
        WEB_URL: 'https://app.example.com',
      });

      expect(env.MAIL_HOST).toBe('smtp.example.com');
      expect(env.MAIL_PORT).toBe(465);
      expect(env.MAIL_SECURE).toBe(true);
      expect(env.MAIL_USER).toBe('mailer');
      expect(env.MAIL_PASSWORD).toBe('pw');
      expect(env.MAIL_FROM).toBe('No Reply <no-reply@example.com>');
      expect(env.WEB_URL).toBe('https://app.example.com');
    });

    it('coerces MAIL_PORT from a string to a number', () => {
      const env = validateEnv({ ...valid, MAIL_PORT: '2525' });

      expect(env.MAIL_PORT).toBe(2525);
      expect(typeof env.MAIL_PORT).toBe('number');
    });

    it.each(['abc', '0', '65536', '-1', '25.5', ''])(
      'throws a message naming MAIL_PORT for the invalid value %j',
      (port) => {
        expect(() => validateEnv({ ...valid, MAIL_PORT: port })).toThrow(
          /MAIL_PORT/,
        );
      },
    );

    it.each([
      ['true', true],
      ['false', false],
    ])('parses MAIL_SECURE=%s as the boolean %s', (value, expected) => {
      expect(validateEnv({ ...valid, MAIL_SECURE: value }).MAIL_SECURE).toBe(
        expected,
      );
    });

    it.each(['yes', '1', '0', 'TRUE', ''])(
      'throws a message naming MAIL_SECURE for the invalid value %j',
      (value) => {
        expect(() => validateEnv({ ...valid, MAIL_SECURE: value })).toThrow(
          /MAIL_SECURE/,
        );
      },
    );
  });

  describe('rate limiting', () => {
    it('applies the defaults: throttling on, multiplier 1, no trusted proxy', () => {
      const env = validateEnv(valid);

      expect(env.THROTTLE_ENABLED).toBe(true);
      expect(env.THROTTLE_LIMIT_MULTIPLIER).toBe(1);
      expect(env.TRUST_PROXY_HOPS).toBe(0);
    });

    it('keeps explicit values', () => {
      const env = validateEnv({
        ...valid,
        THROTTLE_ENABLED: 'false',
        THROTTLE_LIMIT_MULTIPLIER: '2.5',
        TRUST_PROXY_HOPS: '1',
      });

      expect(env.THROTTLE_ENABLED).toBe(false);
      expect(env.THROTTLE_LIMIT_MULTIPLIER).toBe(2.5);
      expect(env.TRUST_PROXY_HOPS).toBe(1);
    });

    it('coerces the numbers from strings', () => {
      const env = validateEnv({
        ...valid,
        THROTTLE_LIMIT_MULTIPLIER: '3',
        TRUST_PROXY_HOPS: '2',
      });

      expect(typeof env.THROTTLE_LIMIT_MULTIPLIER).toBe('number');
      expect(typeof env.TRUST_PROXY_HOPS).toBe('number');
    });

    it.each([
      ['true', true],
      ['false', false],
    ])('parses THROTTLE_ENABLED=%s as the boolean %s', (value, expected) => {
      expect(
        validateEnv({ ...valid, THROTTLE_ENABLED: value }).THROTTLE_ENABLED,
      ).toBe(expected);
    });

    it.each(['yes', '1', '0', 'TRUE', ''])(
      'throws a message naming THROTTLE_ENABLED for the invalid value %j',
      (value) => {
        expect(() =>
          validateEnv({ ...valid, THROTTLE_ENABLED: value }),
        ).toThrow(/THROTTLE_ENABLED/);
      },
    );

    it.each(['abc', '0', '-1', '-0.5', ''])(
      'throws a message naming THROTTLE_LIMIT_MULTIPLIER for the invalid value %j',
      (value) => {
        expect(() =>
          validateEnv({ ...valid, THROTTLE_LIMIT_MULTIPLIER: value }),
        ).toThrow(/THROTTLE_LIMIT_MULTIPLIER/);
      },
    );

    it.each(['abc', '-1', '1.5', ''])(
      'throws a message naming TRUST_PROXY_HOPS for the invalid value %j',
      (value) => {
        expect(() =>
          validateEnv({ ...valid, TRUST_PROXY_HOPS: value }),
        ).toThrow(/TRUST_PROXY_HOPS/);
      },
    );

    it('accepts TRUST_PROXY_HOPS=0', () => {
      expect(
        validateEnv({ ...valid, TRUST_PROXY_HOPS: '0' }).TRUST_PROXY_HOPS,
      ).toBe(0);
    });
  });

  describe('session lifetimes', () => {
    it('applies the defaults', () => {
      const env = validateEnv(valid);

      expect(env.ACCESS_TOKEN_TTL_MINUTES).toBe(15);
      expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
      expect(env.REFRESH_FAMILY_MAX_DAYS).toBe(30);
    });

    it('coerces explicit string values to numbers', () => {
      const env = validateEnv({
        ...valid,
        ACCESS_TOKEN_TTL_MINUTES: '30',
        REFRESH_TOKEN_TTL_DAYS: '14',
        REFRESH_FAMILY_MAX_DAYS: '90',
      });

      expect(env.ACCESS_TOKEN_TTL_MINUTES).toBe(30);
      expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(14);
      expect(env.REFRESH_FAMILY_MAX_DAYS).toBe(90);
    });

    it.each([
      'ACCESS_TOKEN_TTL_MINUTES',
      'REFRESH_TOKEN_TTL_DAYS',
      'REFRESH_FAMILY_MAX_DAYS',
    ])('throws a message naming %s for an invalid value', (name) => {
      for (const value of ['0', '-1', '1.5', 'abc', '']) {
        expect(() => validateEnv({ ...valid, [name]: value })).toThrow(
          new RegExp(name),
        );
      }
    });

    it('throws when the family cap is shorter than one refresh token', () => {
      expect(() =>
        validateEnv({
          ...valid,
          REFRESH_TOKEN_TTL_DAYS: '10',
          REFRESH_FAMILY_MAX_DAYS: '5',
        }),
      ).toThrow(/REFRESH_FAMILY_MAX_DAYS: must be >= REFRESH_TOKEN_TTL_DAYS/);
    });

    it('accepts a family cap equal to the refresh token lifetime', () => {
      const env = validateEnv({
        ...valid,
        REFRESH_TOKEN_TTL_DAYS: '7',
        REFRESH_FAMILY_MAX_DAYS: '7',
      });

      expect(env.REFRESH_FAMILY_MAX_DAYS).toBe(7);
    });
  });

  describe('redis', () => {
    it('accepts a missing REDIS_URL and leaves it undefined', () => {
      expect(validateEnv(valid).REDIS_URL).toBeUndefined();
    });

    it.each(['', '   '])(
      'treats the blank REDIS_URL %j as not set',
      (value) => {
        expect(
          validateEnv({ ...valid, REDIS_URL: value }).REDIS_URL,
        ).toBeUndefined();
      },
    );

    it.each([
      'redis://localhost:6379',
      'redis://:secret@cache.internal:6380/2',
      'rediss://user:secret@redis.example.com:6379',
    ])('accepts the URL %s', (value) => {
      expect(validateEnv({ ...valid, REDIS_URL: value }).REDIS_URL).toBe(value);
    });

    it.each([
      'http://localhost:6379',
      'localhost:6379',
      'postgresql://sap:sap@localhost:5436/sap',
      'not a url',
    ])(
      'throws a message naming REDIS_URL for the invalid value %j',
      (value) => {
        expect(() => validateEnv({ ...valid, REDIS_URL: value })).toThrow(
          /REDIS_URL/,
        );
      },
    );

    it('defaults REDIS_KEY_PREFIX to sap:', () => {
      expect(validateEnv(valid).REDIS_KEY_PREFIX).toBe('sap:');
    });

    it('keeps an explicit REDIS_KEY_PREFIX', () => {
      const env = validateEnv({ ...valid, REDIS_KEY_PREFIX: 'staging:' });

      expect(env.REDIS_KEY_PREFIX).toBe('staging:');
    });
  });

  describe('stats cache', () => {
    it('defaults STATS_CACHE_TTL_SECONDS to 60', () => {
      expect(validateEnv(valid).STATS_CACHE_TTL_SECONDS).toBe(60);
    });

    it('accepts 0, which turns the cache off', () => {
      const env = validateEnv({ ...valid, STATS_CACHE_TTL_SECONDS: '0' });

      expect(env.STATS_CACHE_TTL_SECONDS).toBe(0);
    });

    it('coerces an explicit string value to a number', () => {
      const env = validateEnv({ ...valid, STATS_CACHE_TTL_SECONDS: '120' });

      expect(env.STATS_CACHE_TTL_SECONDS).toBe(120);
    });

    it.each(['-1', '1.5', 'abc', '', '  '])(
      'throws a message naming STATS_CACHE_TTL_SECONDS for the invalid value %j',
      (value) => {
        expect(() =>
          validateEnv({ ...valid, STATS_CACHE_TTL_SECONDS: value }),
        ).toThrow(/STATS_CACHE_TTL_SECONDS/);
      },
    );
  });
});
