import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { mkdir, stat, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { resolve, sep } from 'path';
import { Env } from '../config/env.validation.js';

@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(private config: ConfigService<Env, true>) {
    this.root = resolve(this.config.get('UPLOADS_DIR', { infer: true }));
  }

  private path(key: string): string {
    const path = resolve(this.root, key);
    if (!path.startsWith(this.root + sep))
      throw new Error('Invalid storage key');
    return path;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  async get(key: string) {
    const path = this.path(key);
    await stat(path).catch(() => {
      throw new NotFoundException();
    });
    return createReadStream(path);
  }

  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }
}
