import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

export const env = {
  isProd,
  get databaseUrl() {
    return required('DATABASE_URL');
  },
  get appUrl() {
    return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  },
  get secret() {
    const value = required('APP_SECRET');
    if (value.length < 32) throw new Error('APP_SECRET must be at least 32 characters.');
    return value;
  },
  get storageDriver(): 'local' | 's3' {
    return process.env.STORAGE_DRIVER === 's3' ? 's3' : 'local';
  },
  get localStorageDir() {
    return process.env.LOCAL_STORAGE_DIR || './storage';
  },
  get s3() {
    return {
      bucket: required('S3_BUCKET'),
      region: process.env.S3_REGION || 'ap-south-1',
      prefix: process.env.S3_PREFIX || '',
    };
  },
  /** Header the proxy in front of the app overwrites with the visitor's address: x-real-ip behind nginx, cf-connecting-ip behind Cloudflare. */
  get clientIpHeader() {
    return (process.env.CLIENT_IP_HEADER || 'x-real-ip').toLowerCase();
  },
  /** Tests point this at a stand-in. Everywhere else it is Anthropic's own address. */
  get aiUrl() {
    return process.env.AI_BASE_URL || 'https://api.anthropic.com';
  },
  get mailCatcherUrl() {
    return process.env.MAIL_CATCHER_URL || '';
  },
};
