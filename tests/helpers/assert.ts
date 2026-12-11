import {expect} from 'vitest';
import type {AppErrorCode} from '@/lib/errors';

export async function expectAppError(query: PromiseLike<unknown>, code: AppErrorCode) {
  await expect(Promise.resolve(query)).rejects.toMatchObject({name: 'AppError', code});
}
