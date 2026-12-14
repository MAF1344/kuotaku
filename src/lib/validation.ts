import {z} from 'zod';
import {AppError} from './errors';

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError('VALIDATION', z.prettifyError(result.error));
  }
  return result.data;
}
