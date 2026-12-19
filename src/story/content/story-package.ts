import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  validateStoryPackageData,
  type StoryValidationIssue,
  type StoryValidationResult,
} from './story-validator';

export const STORY_CONTENT_FILES = {
  locations: 'locations.json',
  fragments: 'fragments.json',
  sceneLayouts: 'scene-layouts.json',
  storyNodes: 'story-nodes.json',
  storyChoices: 'story-choices.json',
} as const;

export async function validateStoryDirectory(
  directory: string,
): Promise<StoryValidationResult> {
  const issues: StoryValidationIssue[] = [];

  const readJson = async (fileName: string): Promise<unknown> => {
    try {
      const raw = await readFile(join(directory, fileName), 'utf8');
      return JSON.parse(raw) as unknown;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      issues.push({
        path: fileName,
        message: `读取或解析 JSON 失败：${reason}`,
      });
      return undefined;
    }
  };

  const manifestData = await readJson('manifest.json');
  const contentData: Record<string, unknown> = {};
  for (const [key, fileName] of Object.entries(STORY_CONTENT_FILES)) {
    contentData[key] = await readJson(fileName);
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return validateStoryPackageData(manifestData, contentData);
}
