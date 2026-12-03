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
});
