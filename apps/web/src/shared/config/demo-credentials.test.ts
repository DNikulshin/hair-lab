import { describe, expect, it } from 'vitest';
import { readDemoCredentials } from './demo-credentials';

describe('readDemoCredentials', () => {
  it('на стенде с полной парой возвращает креды', () => {
    expect(
      readDemoCredentials({
        DEPLOY_ENV: 'staging',
        DEMO_STAFF_EMAIL: 'demo@example.invalid',
        DEMO_STAFF_PASSWORD: 'demo-password-1',
      }),
    ).toEqual({
      env: 'staging',
      email: 'demo@example.invalid',
      password: 'demo-password-1',
    });
  });

  it('на проде и локально подсказки нет, даже если пара задана', () => {
    expect(
      readDemoCredentials({
        DEMO_STAFF_EMAIL: 'demo@example.invalid',
        DEMO_STAFF_PASSWORD: 'demo-password-1',
      }),
    ).toBeNull();
    expect(
      readDemoCredentials({
        DEPLOY_ENV: 'production',
        DEMO_STAFF_EMAIL: 'demo@example.invalid',
        DEMO_STAFF_PASSWORD: 'demo-password-1',
      }),
    ).toBeNull();
  });

  it('неполная пара не показывается: половина вводит в заблуждение', () => {
    const env = { DEPLOY_ENV: 'staging' };
    expect(readDemoCredentials({ ...env, DEMO_STAFF_EMAIL: 'demo@example.invalid' })).toBeNull();
    expect(readDemoCredentials({ ...env, DEMO_STAFF_PASSWORD: 'demo-password-1' })).toBeNull();
  });

  it('мусорная почта и короткий пароль отклоняются', () => {
    const base = { DEPLOY_ENV: 'preprod', DEMO_STAFF_PASSWORD: 'demo-password-1' };
    expect(readDemoCredentials({ ...base, DEMO_STAFF_EMAIL: 'не-почта' })).toBeNull();
    expect(readDemoCredentials({ ...base, DEMO_STAFF_EMAIL: '' })).toBeNull();

    expect(
      readDemoCredentials({
        DEPLOY_ENV: 'preprod',
        DEMO_STAFF_EMAIL: 'demo@example.invalid',
        DEMO_STAFF_PASSWORD: 'короткий',
      }),
    ).toBeNull();
  });

  it('обрезает пробелы вокруг почты', () => {
    const creds = readDemoCredentials({
      DEPLOY_ENV: 'staging',
      DEMO_STAFF_EMAIL: '  demo@example.invalid  ',
      DEMO_STAFF_PASSWORD: 'demo-password-1',
    });
    expect(creds?.email).toBe('demo@example.invalid');
  });
});
