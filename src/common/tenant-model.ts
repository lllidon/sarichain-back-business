import { Connection, Model, Schema } from 'mongoose';

export function tenantModel<T = Record<string, unknown>>(
  connection: Connection,
  name: string,
  schema: Schema,
  collection?: string,
): Model<T> {
  const existing = connection.models[name] as Model<T> | undefined;
  return existing ?? connection.model<T>(name, schema, collection);
}
