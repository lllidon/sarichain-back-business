export function validateEnvironment(env: Record<string, unknown>): Record<string, unknown> {
  const nodeEnv = String(env.NODE_ENV ?? 'development');
  if (!['development', 'test', 'production'].includes(nodeEnv)) throw new Error('NODE_ENV must be development, test or production.');

  const port = Number(env.PORT ?? 3101);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be an integer between 1 and 65535.');

  const mongoUri = env.TENANT_MONGODB_URI;
  if (mongoUri !== undefined && (typeof mongoUri !== 'string' || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri))) {
    throw new Error('TENANT_MONGODB_URI must use the mongodb:// or mongodb+srv:// scheme.');
  }

  const coreApiUrl = env.CORE_API_URL;
  if (coreApiUrl !== undefined) {
    try { new URL(String(coreApiUrl)); }
    catch { throw new Error('CORE_API_URL must be a valid absolute URL.'); }
  }

  const provisioningToken = env.CORE_PROVISIONING_TOKEN;
  if (provisioningToken !== undefined && provisioningToken !== '' &&
      (typeof provisioningToken !== 'string' || Buffer.byteLength(provisioningToken) < 32)) {
    throw new Error('CORE_PROVISIONING_TOKEN must contain at least 32 bytes.');
  }

  return {
    ...env,
    NODE_ENV: nodeEnv,
    PORT: port,
    HOST: String(env.HOST ?? '0.0.0.0'),
    SWAGGER_ENABLED: String(env.SWAGGER_ENABLED ?? 'true'),
    TENANT_DEFAULT_CLUSTER_ID: String(env.TENANT_DEFAULT_CLUSTER_ID ?? 'default'),
  };
}
