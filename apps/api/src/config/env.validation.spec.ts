import { validateEnv } from './env.validation.js';

const valid = {
  DATABASE_URL: 'postgresql://sap:sap@localhost:5436/sap',
  JWT_SECRET: 'test-secret',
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
});
