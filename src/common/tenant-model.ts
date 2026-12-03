import { Connection, Model, Schema } from 'mongoose';

export function tenantModel<T = Record<string, unknown>>(
  connection: Connection,
  name: string,
  schema: Schema,
  collection?: string,
): Model<T> {
  const existing = connection.models[name] as Model<T> | undefined;
  if (existing) return existing;

  // Avoid triggering excessive TypeScript type instantiation in Mongoose's
  // generic model() overloads. Keep the public helper type generic instead.
  return connection.model(name, schema, collection) as unknown as Model<T>;
}
