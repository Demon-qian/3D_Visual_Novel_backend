import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { manifestSchema, type StoryManifest } from './manifest';

export function getStoryContentDirectory(): string {
  return join(__dirname, '..', '..', '..', 'content', 'story');
}

export function loadStoryManifest(
  directory: string = getStoryContentDirectory(),
): StoryManifest {
  const raw = readFileSync(join(directory, 'manifest.json'), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  return manifestSchema.parse(parsed);
}
